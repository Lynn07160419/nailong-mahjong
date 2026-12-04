import { randomInt } from 'node:crypto';
import { sortCodes, tileName, WINDS } from '../game/tiles.js';
import {startReplay,recordReplay,finishReplay,tableReplayState} from './replay.mjs';
const SUITS=['m','p','s'];
const CODES=SUITS.flatMap(s=>Array.from({length:9},(_,i)=>s+(i+1)));
const clone=x=>JSON.parse(JSON.stringify(x));
const count=tiles=>{const c=Object.fromEntries(CODES.map(p=>[p,0]));for(const t of tiles)c[typeof t==='string'?t:t.code]++;return c;};
const sum=a=>a.reduce((s,n)=>s+n,0);
// Older room saves have no kind field. Their win entries use this exact prefix.
const isWinPayment=p=>p.kind==='win'||/^(自摸|点炮)，\d+ 番/.test(p.reason);

function completeGroups(c,left) {
  if(left===0)return Object.values(c).every(n=>n===0);
  const p=CODES.find(p=>c[p]>0); if(!p)return false;
  if(c[p]>=3){c[p]-=3;const ok=completeGroups(c,left-1);c[p]+=3;if(ok)return true;}
  const n=+p[1],s=p[0];
  if(n<=7&&c[s+(n+1)]&&c[s+(n+2)]) {
    c[p]--;c[s+(n+1)]--;c[s+(n+2)]--;
    const ok=completeGroups(c,left-1);
    c[p]++;c[s+(n+1)]++;c[s+(n+2)]++;if(ok)return true;
  }
  return false;
}

// Sichuan's seven pairs accepts a four-of-a-kind as two pairs. This is
// deliberately independent of the riichi seven-pairs evaluator.
export function scoreSichuan(hand,melds=[],missing=null,context={}) {
  const codes=hand.map(t=>typeof t==='string'?t:t.code);
  const all=[...codes,...melds.flatMap(m=>m.tiles)];
  if(all.some(p=>!CODES.includes(p)||p[0]===missing))return null;
  const c=count(codes),total=count(all);
  if(Object.values(total).some(n=>n>4)||codes.length!==14-melds.length*3)return null;
  const seven=melds.length===0 && Object.values(c).every(n=>n%2===0);
  let normal=false,triplets=false;
  for(const p of CODES)if(c[p]>=2){
    c[p]-=2;
    if(completeGroups(c,4-melds.length))normal=true;
    if(Object.values(c).every(n=>n%3===0))triplets=true;
    c[p]+=2;
  }
  if(!normal&&!seven)return null;
  const common=[];
  if(new Set(all.map(p=>p[0])).size===1)common.push({name:'清一色',fan:2});
  const roots=Object.values(total).filter(n=>n===4).length;
  if(roots)common.push({name:`根 × ${roots}`,fan:roots});
  let patterns=normal?[...(triplets?[{name:'对对胡',fan:1}]:[]),...(melds.length===4?[{name:'金钩钓',fan:1}]:[])]:[];
  if(seven&&2>=sum(patterns.map(x=>x.fan)))patterns=[{name:'七对',fan:2}];
  const yaku=[...patterns,...common];
  if(context.afterKong)yaku.push({name:context.selfDraw?'杠上开花':'杠上炮',fan:1});
  if(context.robKong)yaku.push({name:'抢杠胡',fan:1});
  if(context.lastTile)yaku.push({name:context.selfDraw?'海底自摸':'海底炮',fan:1});
  if(!yaku.length)yaku.push({name:'平胡',fan:0});
  const fan=sum(yaku.map(y=>y.fan)),base=2**Math.min(fan,3);
  return {fan,base,payment:base+(context.selfDraw?1:0),yaku};
}

export function sichuanWaits(player) {
  if(player.hand.some(t=>t.code[0]===player.missing))return [];
  const held=count([...player.hand.map(t=>t.code),...player.melds.flatMap(m=>m.tiles)]);
  return CODES.filter(code=>held[code]<4).map(code=>({code,score:scoreSichuan([...player.hand,code],player.melds,player.missing)})).filter(x=>x.score);
}

export class SichuanGame {
  constructor({rounds=4,saved}={}) {
    if(saved){Object.assign(this,clone(saved));return;}
    this.rounds=rounds;this.round=0;this.dealer=randomInt(4);this.scores=[0,0,0,0];this.epoch=0;this.history=[];
    this.startRound();
  }
  get decisionKey(){return `sc:${this.epoch}`;}
  get roundKey(){return `sc:${this.round}`;}
  export(){return clone(this);}
  record(event){recordReplay(this,event,tableReplayState(this,'sichuan'));}
  log(seat,text,call=null){this.historySequence=(this.historySequence||0)+1;this.history.push({id:this.historySequence,seat,text,call});this.history=this.history.slice(-24);}
  setPhase(phase){this.phase=phase;this.epoch++;}
  startRound(){
    this.round++;
    this.wall=CODES.flatMap(code=>Array.from({length:4},(_,i)=>({id:`${code}-${i}`,code})));
    for(let i=this.wall.length-1;i>0;i--){const j=randomInt(i+1);[this.wall[i],this.wall[j]]=[this.wall[j],this.wall[i]];}
    this.players=Array.from({length:4},(_,seat)=>({seat,hand:[],river:[],melds:[],missing:null,exchange:null,won:false,winOrder:null,passedHuFan:-1,drawnId:null,canKong:false,kongChain:[]}));
    for(let r=0;r<13;r++)for(let i=0;i<4;i++)this.players[(this.dealer+i)%4].hand.push(this.wall.pop());
    const tile=this.wall.pop();this.players[this.dealer].hand.push(tile);this.players[this.dealer].drawnId=tile.id;this.players[this.dealer].canKong=true;
    this.turn=this.dealer;this.exchangeDirection=randomInt(1,4);this.winners=[];this.kongPayments=[];this.roundEvents=[];this.roundStart=[...this.scores];this.lastDiscard=null;this.response=null;this.summary=null;this.nextDealer=null;
    this.payments=[];this.paymentsComplete=true;
    this.setPhase('exchange');this.log(null,`第 ${this.round} 局，选择同一花色的三张牌`);
    startReplay(this,{id:this.roundKey,mode:'sichuan',round:`第 ${this.round} 局`},tableReplayState(this,'sichuan'));
  }
  active(){return this.players.filter(p=>!p.won).map(p=>p.seat);}
  nextActive(seat){for(let n=1;n<=4;n++){const next=(seat+n)%4;if(!this.players[next].won)return next;}return seat;}
  context(selfDraw=false){return {selfDraw,afterKong:this.players[this.turn].kongChain.length>0,lastTile:this.wall.length===0,robKong:this.response?.kind==='robKong'};}
  winScore(seat,code=null,context={}){
    const p=this.players[seat];return scoreSichuan(code?[...p.hand,code]:p.hand,p.melds,p.missing,context);
  }
  options(seat){
    const p=this.players[seat];if(this.phase==='finished')return [];
    if(this.phase==='settlement')return this.summary.ready[seat]?[]:[{id:'continue',kind:'continue',label:'准备下一局'}];
    if(p.won)return [];
    if(this.phase==='exchange')return p.exchange?[]:[{id:'exchange',kind:'exchange',label:'确认换三张'}];
    if(this.phase==='dingque')return p.missing?[]:SUITS.map(s=>({id:`missing:${s}`,kind:'missing',suit:s,label:`缺${{m:'万',p:'筒',s:'条'}[s]}`}));
    if(this.phase==='reaction')return this.response.choices[seat]&&!this.response.replies[seat]?clone(this.response.choices[seat]):[];
    if(this.phase!=='playing'||this.turn!==seat)return [];
    const mustDiscard=p.hand.some(t=>t.code[0]===p.missing);
    const out=p.hand.filter(t=>!mustDiscard||t.code[0]===p.missing).map(t=>({id:`discard:${t.id}`,kind:'discard',tile:t.code,tileId:t.id,label:`打${tileName(t.code)}`}));
    if(this.winScore(seat,null,this.context(true)))out.push({id:'tsumo',kind:'win',label:'自摸'});
    if(p.canKong&&this.wall.length){
      const c=count(p.hand);
      for(const code of CODES)if(code[0]!==p.missing&&c[code]===4)out.push({id:`concealed:${code}`,kind:'kong',label:'暗杠',meld:Array(4).fill(code)});
      p.melds.forEach((m,i)=>{if(m.kind==='pong'&&c[m.tiles[0]]&&m.tiles[0][0]!==p.missing)out.push({id:`added:${i}`,kind:'kong',label:'加杠',meld:Array(4).fill(m.tiles[0])});});
    }
    return out;
  }
  action(seat,a){
    if(a.decision!==this.decisionKey)throw new Error('牌局已更新，请重新选择');
    const option=this.options(seat).find(o=>o.id===a.choice);if(!option)throw new Error('当前不能执行这个操作');
    const p=this.players[seat];
    if(this.phase==='exchange'){
      if(!Array.isArray(a.tiles)||a.tiles.length!==3||new Set(a.tiles).size!==3)throw new Error('请选择三张不同的手牌');
      const chosen=a.tiles.map(id=>p.hand.find(t=>t.id===id));
      if(chosen.some(t=>!t)||new Set(chosen.map(t=>t.code[0])).size!==1)throw new Error('换出的三张牌必须是同一花色');
      p.exchange=[...a.tiles];
      this.record({type:'exchange-choice',seat,tiles:chosen.map(t=>t.code)});
      if(this.players.every(p=>p.exchange)){
        const outgoing=this.players.map(p=>p.hand.filter(t=>p.exchange.includes(t.id)));
        for(const q of this.players)q.hand=q.hand.filter(t=>!q.exchange.includes(t.id));
        for(let i=0;i<4;i++)this.players[(i+this.exchangeDirection)%4].hand.push(...outgoing[i]);
        for(const q of this.players){q.drawnId=null;q.received=outgoing[(q.seat-this.exchangeDirection+4)%4].map(t=>t.id);}
        this.setPhase('dingque');this.log(null,`换三张完成，${this.exchangeDirection===2?'对家':this.exchangeDirection===1?'下家':'上家'}交换`);
        this.record({type:'exchange',seat:null,direction:this.exchangeDirection,exchanges:this.players.map(p=>({seat:p.seat,to:(p.seat+this.exchangeDirection)%4,outgoing:outgoing[p.seat].map(t=>t.code),incoming:outgoing[(p.seat-this.exchangeDirection+4)%4].map(t=>t.code)}))});
      }
      return;
    }
    if(this.phase==='dingque'){
      p.missing=a.choice.split(':')[1];
      this.record({type:'missing',seat,suit:p.missing});
      if(this.players.every(q=>q.missing)){this.setPhase('playing');this.log(null,'定缺完成，庄家先出牌');}
      return;
    }
    if(this.phase==='settlement'){
      this.summary.ready[seat]=true;
      if(this.summary.ready.every(Boolean)){
        if(this.round>=this.rounds){this.setPhase('finished');this.summary.title='对局结束';}
        else{this.dealer=this.nextDealer??this.dealer;this.startRound();}
      }
      return;
    }
    if(this.phase==='reaction'){
      this.record({type:'response',seat,choice:option.label,tile:this.response.tile.code,from:this.response.from,available:this.response.choices[seat].filter(o=>o.kind!=='pass').map(o=>o.label)});
      this.response.replies[seat]=a.choice;
      const offered=this.response.choices[seat].find(o=>o.kind==='win');
      if(offered&&a.choice!=='ron')p.passedHuFan=Math.max(p.passedHuFan,offered.fan);
      if(Object.keys(this.response.choices).every(s=>this.response.replies[s]))this.resolveResponses();
      return;
    }
    if(a.choice==='tsumo')return this.finishWin([seat],null,null,this.context(true));
    if(a.choice.startsWith('discard:')){
      const i=p.hand.findIndex(t=>t.id===option.tileId),tile=p.hand.splice(i,1)[0];
      const drawn=tile.id===p.drawnId;
      p.drawnId=null;p.canKong=false;
      p.river.push({code:tile.code,id:tile.id,called:false});this.lastDiscard={seat,code:tile.code,id:tile.id};
      this.log(seat,`打出${tileName(tile.code)}`);
      this.record({type:'discard',seat,tile:tile.code,drawn});
      return this.offerResponses('discard',tile);
    }
    if(a.choice.startsWith('concealed:')){
      const code=a.choice.split(':')[1];p.hand=p.hand.filter(t=>t.code!==code);
      p.melds.push({kind:'kong',tiles:Array(4).fill(code),concealed:true,from:seat});
      this.payKong(seat,'concealed',null,code);return this.draw(seat,true);
    }
    if(a.choice.startsWith('added:')){
      const index=Number(a.choice.split(':')[1]),code=p.melds[index].tiles[0];
      const tile=p.hand.find(t=>t.code===code);
      this.record({type:'kong-offer',seat,tile:code});
      return this.offerResponses('robKong',tile,index);
    }
  }
  offerResponses(kind,tile,meldIndex=null){
    const choices={};
    for(const seat of this.active()){
      if(seat===this.turn)continue;
      const p=this.players[seat],out=[];
      const ctx={...this.context(false),robKong:kind==='robKong',afterKong:kind==='discard'&&this.players[this.turn].kongChain.length>0};
      const score=this.winScore(seat,tile.code,ctx);
      if(score&&score.fan>p.passedHuFan)out.push({id:'ron',kind:'win',label:kind==='robKong'?'抢杠胡':'胡',fan:score.fan});
      if(kind==='discard'&&tile.code[0]!==p.missing&&this.wall.length){
        const n=p.hand.filter(t=>t.code===tile.code).length;
        if(n>=3)out.push({id:'openKong',kind:'kong',label:'杠',meld:Array(4).fill(tile.code)});
        if(n>=2)out.push({id:'pong',kind:'pong',label:'碰',meld:Array(3).fill(tile.code)});
      }
      if(out.length)choices[seat]=[...out,{id:'pass',kind:'pass',label:'过'}];
    }
    this.response={kind,tile,meldIndex,from:this.turn,choices,replies:{}};
    this.setPhase('reaction');
    if(!Object.keys(choices).length)this.resolveResponses();
  }
  resolveResponses(){
    const r=this.response,from=r.from;
    const winners=Object.keys(r.replies).map(Number).filter(i=>r.replies[i]==='ron').sort((a,b)=>(a-from+4)%4-(b-from+4)%4);
    if(winners.length){
      const context={...this.context(false),robKong:r.kind==='robKong',afterKong:r.kind==='discard'&&this.players[from].kongChain.length>0};
      if(r.kind==='robKong')this.players[from].hand=this.players[from].hand.filter(t=>t.id!==r.tile.id);
      else this.players[from].river.at(-1).called=true;
      return this.finishWin(winners,from,r.tile,context);
    }
    if(r.kind==='robKong'){
      const p=this.players[from];p.hand=p.hand.filter(t=>t.id!==r.tile.id);
      p.melds[r.meldIndex]={...p.melds[r.meldIndex],kind:'kong',tiles:Array(4).fill(r.tile.code),added:true};
      this.response=null;this.payKong(from,'added',null,r.tile.code);return this.draw(from,true);
    }
    for(let i=1;i<4;i++){
      const seat=(from+i)%4,reply=r.replies[seat];
      if(reply!=='pong'&&reply!=='openKong')continue;
      const p=this.players[seat],n=reply==='pong'?2:3;
      for(let j=0;j<n;j++)p.hand.splice(p.hand.findIndex(t=>t.code===r.tile.code),1);
      p.melds.push({kind:reply==='pong'?'pong':'kong',tiles:Array(n+1).fill(r.tile.code),concealed:false,from});
      this.players[from].river.at(-1).called=true;
      this.players[from].kongChain=[];
      this.turn=seat;this.response=null;p.canKong=false;p.drawnId=null;p.kongChain=[];
      if(reply==='pong'){this.log(seat,`碰${tileName(r.tile.code)}`,'碰');this.record({type:'pong',seat,from,tiles:Array(3).fill(r.tile.code)});}
      if(reply==='openKong'){this.payKong(seat,'open',from,r.tile.code);return this.draw(seat,true);}
      return this.setPhase('playing');
    }
    this.players[from].kongChain=[];this.response=null;this.draw(this.nextActive(from));
  }
  transfer(from,to,amount,reason='计分',kind=null){this.scores[from]-=amount;this.scores[to]+=amount;(this.payments??=[]).push({from,to,amount,reason,...(kind?{kind}:{})});}
  payKong(seat,kind,from=null,code=null){
    const payers=kind==='open'?[from]:this.active().filter(i=>i!==seat),amount=kind==='added'?1:2;
    const record={seat,kind,payments:payers.map(from=>({from,to:seat,amount})),refunded:false,transferred:false};
    for(const p of record.payments)this.transfer(p.from,p.to,p.amount,{open:'明杠',concealed:'暗杠',added:'加杠'}[kind]);
    this.kongPayments.push(record);this.players[seat].kongChain.push(this.kongPayments.length-1);
    this.log(seat,`${{open:'明杠',concealed:'暗杠',added:'加杠'}[kind]}，收入 ${payers.length*amount} 分`,{open:'杠',concealed:'暗杠',added:'加杠'}[kind]);
    this.record({type:'kong',seat,from,kind,tiles:code?Array(4).fill(code):[]});
  }
  draw(seat,afterKong=false){
    if(!this.wall.length)return this.endRound('牌墙已摸完',true);
    const p=this.players[seat],tile=afterKong?this.wall.shift():this.wall.pop();
    p.hand.push(tile);p.drawnId=tile.id;p.passedHuFan=-1;p.canKong=true;
    if(!afterKong)p.kongChain=[];
    this.turn=seat;this.response=null;this.setPhase('playing');
    this.record({type:'draw',seat,tile:tile.code,source:afterKong?'kong':'normal'});
  }
  finishWin(winners,from,tile,context){
    const active=this.active();
    if(this.nextDealer===null)this.nextDealer=winners.length>1?from:winners[0];
    for(const seat of winners){
      const p=this.players[seat],score=this.winScore(seat,tile?.code,context);
      if(!score)throw new Error('不能胡牌');
      const payers=from===null?active.filter(i=>i!==seat):[from];
      for(const payer of payers)this.transfer(payer,seat,score.payment,`${from===null?'自摸':'点炮'}，${score.fan} 番${score.fan>3?'（3 番封顶）':''}`,'win');
      const winningTile=tile?.code||p.hand.find(t=>t.id===p.drawnId)?.code;
      if(tile)p.hand.push({...tile,id:`won-${seat}-${tile.id}`});
      p.won=true;p.winOrder=this.winners.length+1;p.drawnId=null;
      const win={seat,from,...score,total:score.payment*payers.length};
      this.winners.push(win);this.roundEvents.push({text:`${from===null?'自摸':'胡牌'}，${score.fan} 番`,seat,amount:win.total});
      this.log(seat,from===null?'自摸':'胡牌',from===null?'自摸':'胡');
      this.record({type:'win',seat,from,tile:winningTile||p.hand.at(-1)?.code,robKong:Boolean(context.robKong),detail:`${score.fan} 番，收入 ${win.total} 分`});
    }
    if(from!==null&&context.afterKong){
      const chain=this.players[from].kongChain.map(i=>this.kongPayments[i]).filter(r=>!r.transferred&&!r.refunded);
      const total=sum(chain.flatMap(r=>r.payments.map(p=>p.amount)));
      if(total){const per=Math.ceil(total/winners.length);for(const seat of winners)this.transfer(from,seat,per,'呼叫转移');for(const r of chain)r.transferred=true;this.log(from,`呼叫转移，向胡家转付 ${per*winners.length} 分`);}
    }
    this.players[this.turn].kongChain=[];this.response=null;
    if(this.winners.length>=3)return this.endRound('三家胡牌，血战结束',false);
    // Discard winners are ordered from the discarder in turn order, so a
    // multiple win continues after the last winner, regardless of reply timing.
    this.draw(this.nextActive(winners.at(-1)));
  }
  endRound(title,exhausted){
    const details=[];
    if(exhausted){
      const active=this.active(),pigs=active.filter(i=>this.players[i].hand.some(t=>t.code[0]===this.players[i].missing));
      const clean=active.filter(i=>!pigs.includes(i)),waits=Object.fromEntries(clean.map(i=>[i,sichuanWaits(this.players[i])]));
      for(const pig of pigs)for(const recipient of clean){this.transfer(pig,recipient,8,'查花猪');details.push({from:pig,to:recipient,amount:8,reason:'查花猪'});}
      const ready=clean.filter(i=>waits[i].length),notReady=clean.filter(i=>!waits[i].length);
      for(const from of notReady)for(const to of ready){const amount=Math.max(...waits[to].map(w=>w.score.base));this.transfer(from,to,amount,'查大叫');details.push({from,to,amount,reason:'查大叫'});}
      for(const r of this.kongPayments){
        if(r.refunded||r.transferred||!([...pigs,...notReady].includes(r.seat)))continue;
        for(const p of r.payments){this.transfer(p.to,p.from,p.amount,'退杠分');details.push({from:p.to,to:p.from,amount:p.amount,reason:'退杠分'});}r.refunded=true;
      }
      this.log(null,`流局结算：${pigs.length} 家花猪，${ready.length} 家听牌`);
    }
    this.summary={title,detail:`第 ${this.round} / ${this.rounds} 局`,deltas:this.scores.map((n,i)=>n-this.roundStart[i]),winners:this.winners.map(w=>w.seat),wins:clone(this.winners),details:clone(this.paymentsComplete?this.payments:details),ready:[false,false,false,false],yaku:[]};
    this.setPhase('settlement');
    this.record({type:'end',seat:null,text:title});finishReplay(this,title);
  }
  timeout(){
    const decision=this.decisionKey;
    for(let seat=0;seat<4;seat++){
      if(this.decisionKey!==decision)break;
      const options=this.options(seat);if(!options.length)continue;
      const p=this.players[seat];
      if(this.phase==='exchange'){
        // Give away the shortest suit that still has three tiles, never the player's longest one.
        const size=s=>p.hand.filter(t=>t.code[0]===s).length,suit=SUITS.filter(s=>size(s)>=3).toSorted((a,b)=>size(a)-size(b))[0];
        this.action(seat,{decision,choice:'exchange',tiles:p.hand.filter(t=>t.code[0]===suit).slice(0,3).map(t=>t.id)});
      }else if(this.phase==='dingque'){
        const suit=SUITS.toSorted((a,b)=>p.hand.filter(t=>t.code[0]===a).length-p.hand.filter(t=>t.code[0]===b).length)[0];
        this.action(seat,{decision,choice:`missing:${suit}`});
      }else{
        const choice=options.find(o=>o.kind==='win')||options.find(o=>o.kind==='pass')||options.filter(o=>o.kind==='discard').find(o=>o.tileId===p.drawnId)||options.filter(o=>o.kind==='discard').at(-1)||options[0];
        this.action(seat,{decision,choice:choice.id});
      }
    }
  }
  view(seat){
    const revealAll=['settlement','finished'].includes(this.phase);
    // The private ledger records who owed whom at the time of each win.
    // Win payments only enter the public balance and history at round end.
    const scores=[...this.scores],payments=this.payments||[];
    if(!revealAll)for(const p of payments.filter(isWinPayment)){scores[p.from]+=p.amount;scores[p.to]-=p.amount;}
    const players=this.players.map(p=>{
      const ordered=[...p.hand].sort((a,b)=>sortCodes(a.code,b.code));
      const drawn=ordered.findIndex(t=>t.id===p.drawnId);if(drawn>=0)ordered.push(...ordered.splice(drawn,1));
      const win=this.winners.find(w=>w.seat===p.seat),prefix=`won-${p.seat}-`;
      const discard=win&&win.from!==null?p.hand.find(t=>t.id.startsWith(prefix)):null;
      return {seat:p.seat,wind:WINDS[(p.seat-this.dealer+4)%4],score:scores[p.seat],won:p.won,winOrder:p.winOrder,revealed:revealAll,
        winningTile:discard?{code:discard.code,id:discard.id.slice(prefix.length)}:null,
        winYaku:p.seat===seat||revealAll?win?.yaku||[]:[],missing:this.phase==='dingque'&&p.seat!==seat?null:p.missing,chosen:this.phase==='exchange'?Boolean(p.exchange):this.phase==='dingque'?Boolean(p.missing):false,
        handCount:p.hand.length,hand:p.seat===seat||revealAll?ordered.map(t=>({...t,drawn:t.id===p.drawnId,received:this.phase==='dingque'&&p.received?.includes(t.id)})):null,
        melds:p.melds,river:p.river.map((r,i)=>({...r,last:this.lastDiscard?.seat===p.seat&&i===p.river.length-1&&this.phase==='reaction'}))};
    });
    let waits=[];
    if(['playing','reaction'].includes(this.phase)&&!this.players[seat].won&&this.players[seat].hand.length%3===1)waits=sichuanWaits(this.players[seat]).map(w=>w.code);
    return {mode:'sichuan',phase:this.phase,decision:this.decisionKey,round:`第 ${this.round} / ${this.rounds} 局`,turn:this.turn,dealer:this.dealer,remaining:this.wall.length,
      dora:[],players,options:this.options(seat),waits,lastDiscard:this.lastDiscard,summary:this.summary,
      history:this.history.map(h=>!revealAll&&['胡','自摸'].includes(h.call)?{...h,text:h.call==='胡'?'胡牌':'自摸'}:{...h}),
      payments:clone(revealAll?payments:payments.filter(p=>!isWinPayment(p))),exchangeDirection:this.phase==='exchange'?null:this.exchangeDirection};
  }
}
