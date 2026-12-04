import {randomInt} from 'node:crypto';
import {MCR_CODES,MCR_RULE_SET,MCR_VERSION,evaluateMcr,mcrDistance,mcrPayments} from './mcr-score.mjs';
import {sortCodes,tileName,WINDS} from '../game/tiles.js';
import {startReplay,recordReplay,finishReplay,tableReplayState} from './replay.mjs';
const copy=x=>structuredClone(x),isFlower=t=>(typeof t==='string'?t:t.code)[0]==='f';
const circleOrders=[[0,1,2,3],[1,0,3,2],[2,3,1,0],[3,2,0,1]];
export class McrGame {
  #cache=new Map();
  constructor({rounds=4,saved}={}){
    if(saved){if(saved.ruleSetId!==MCR_RULE_SET||saved.engineVersion!==1||saved.coreVersion!==MCR_VERSION.artifactSha256)throw new Error('不支持的国标房间版本');Object.assign(this,copy(saved));return;}
    this.ruleSetId=MCR_RULE_SET;this.engineVersion=1;this.coreVersion=MCR_VERSION.artifactSha256;
    this.rounds=rounds===16?16:4;this.round=0;this.epoch=0;this.scores=[0,0,0,0];this.history=[];this.historySequence=0;
    const start=randomInt(4);this.initialOrder=Array.from({length:4},(_,i)=>(start+i)%4);this.autoFlowers=[true,true,true,true];this.startRound();
  }
  get decisionKey(){return `mcr:${this.epoch}`;}
  get roundKey(){return `mcr:${this.round}`;}
  export(){return copy({...this});}
  record(event){recordReplay(this,event,tableReplayState(this,'mcr'));}
  setPhase(phase){this.phase=phase;this.epoch++;this.#cache.clear();}
  log(seat,text,call=null){this.history.push({id:++this.historySequence,seat,text,call});this.history=this.history.slice(-30);}
  next(seat){return this.tableOrder[(this.tableOrder.indexOf(seat)+1)%4];}
  wind(seat){return (this.tableOrder.indexOf(seat)-(this.round-1)%4+4)%4;}
  pause(error){this.fault={message:error.message,stack:error.stack,time:new Date().toISOString()};this.setPhase('paused');}
  startRound(){
    this.round++;this.roundWind=Math.floor((this.round-1)/4);this.tableOrder=circleOrders[this.roundWind].map(i=>this.initialOrder[i]);
    this.dealer=this.tableOrder[(this.round-1)%4];this.turn=this.dealer;this.roundStart=[...this.scores];
    this.wall=[...MCR_CODES.flatMap(code=>Array.from({length:4},(_,i)=>({code,id:`${this.round}:${code}:${i}`}))),...Array.from({length:8},(_,i)=>({code:'f'+(i+1),id:`${this.round}:f${i+1}`}))];
    for(let i=this.wall.length-1;i>0;i--){const j=randomInt(i+1);[this.wall[i],this.wall[j]]=[this.wall[j],this.wall[i]];}
    this.players=Array.from({length:4},(_,seat)=>({seat,hand:[],river:[],melds:[],flowers:[],drawnId:null,drawSource:null,winningGroups:null}));
    for(let n=0;n<13;n++)for(let i=0;i<4;i++)this.players[this.tableOrder[(this.tableOrder.indexOf(this.dealer)+i)%4]].hand.push(this.wall.shift());
    const extra=this.wall.shift();this.players[this.dealer].hand.push(extra);this.players[this.dealer].drawnId=extra.id;this.players[this.dealer].drawSource='initial';
    this.lastDiscard=null;this.response=null;this.summary=null;this.initialFlowerIndex=0;
    this.initialFlowerOrder=Array.from({length:4},(_,i)=>this.tableOrder[(this.tableOrder.indexOf(this.dealer)+i)%4]);
    startReplay(this,{id:this.roundKey,mode:'mcr',round:`${WINDS[this.roundWind]}风圈，第 ${this.round} 盘`},tableReplayState(this,'mcr'));
    this.log(null,`${WINDS[this.roundWind]}风圈，第 ${this.round} / ${this.rounds} 盘`);this.processInitialFlowers();
  }
  replaceFlower(seat,id){
    const p=this.players[seat],at=p.hand.findIndex(t=>t.id===id&&isFlower(t));if(at<0)throw new Error('请选择手中的花牌');
    const flower=p.hand.splice(at,1)[0];p.flowers.push(flower);this.log(seat,`补${tileName(flower.code)}`,'补花');
    this.record({type:'flower',seat,tile:flower.code});
    if(!this.wall.length){this.endDraw();return false;}
    const tile=this.wall.pop();p.hand.push(tile);p.drawnId=tile.id;p.drawSource='flower';this.#cache.clear();this.record({type:'draw',seat,tile:tile.code,source:'flower'});return true;
  }
  replaceAllFlowers(seat){
    for(let guard=0;guard<9;guard++){
      const flower=this.players[seat].hand.find(isFlower);if(!flower)return true;
      if(!this.replaceFlower(seat,flower.id))return false;
    }
    throw new Error('补花次数异常');
  }
  processInitialFlowers(){
    while(this.initialFlowerIndex<4){
      const seat=this.initialFlowerOrder[this.initialFlowerIndex];this.turn=seat;
      if(this.players[seat].hand.some(isFlower)&&!this.autoFlowers[seat]){this.setPhase('buhua');return;}
      if(!this.replaceAllFlowers(seat))return;
      if(seat!==this.dealer){this.players[seat].drawnId=null;this.players[seat].drawSource=null;}
      this.initialFlowerIndex++;
    }
    this.turn=this.dealer;this.setPhase('playing');
  }
  setAutoFlowers(seat,enabled){
    this.autoFlowers[seat]=Boolean(enabled);
    if(enabled&&this.turn===seat){
      if(this.phase==='buhua')return this.processInitialFlowers();
      if(this.phase==='playing'&&this.players[seat].hand.some(isFlower)){if(this.replaceAllFlowers(seat))this.setPhase('playing');}
    }
  }
  publicBefore(id){return this.players.flatMap(p=>[...p.river.filter(t=>!t.called&&t.id!==id).map(t=>t.code),...p.melds.filter(m=>!m.concealed).flatMap(m=>m.tiles)]);}
  assess(seat,tile=null,robKong=false){
    const p=this.players[seat],selfDraw=tile===null,winning=tile||p.hand.find(t=>t.id===p.drawnId);
    if(!winning||isFlower(winning)||p.hand.some(isFlower))return {legal:false,complete:false};
    const key=`win:${seat}:${winning.id}:${selfDraw}:${robKong}`;if(this.#cache.has(key))return this.#cache.get(key);
    const concealed=p.hand.filter(t=>!selfDraw||t.id!==winning.id).map(t=>t.code);
    const score=evaluateMcr({concealed,melds:p.melds,winningTile:winning.code,seatWind:this.wind(seat),roundWind:this.roundWind,selfDraw,drawSource:p.drawSource,publicBeforeWin:this.publicBefore(winning.id),wallRemaining:this.wall.length,flowers:p.flowers.length,robKong});
    this.#cache.set(key,score);return score;
  }
  options(seat){
    const p=this.players[seat];if(['finished','paused'].includes(this.phase))return [];
    if(this.phase==='settlement')return this.summary.ready[seat]?[]:[{id:'continue',kind:'continue',label:'准备下一盘'}];
    if(this.phase==='reaction')return this.response.choices[seat]&&!this.response.replies[seat]?copy(this.response.choices[seat]):[];
    if(seat!==this.turn)return [];
    const flowers=p.hand.filter(isFlower).map(t=>({id:'flower:'+t.id,kind:'flower',tileId:t.id,tile:t.code,label:`补${tileName(t.code)}`}));
    if(this.phase==='buhua')return [...flowers,{id:'keepFlowers',kind:'keepFlowers',label:'暂不补花'}];
    const out=p.hand.map(t=>({id:'discard:'+t.id,kind:'discard',tile:t.code,tileId:t.id,label:`打${tileName(t.code)}`}));
    out.push(...flowers);
    if(p.drawnId&&this.assess(seat).legal)out.push({id:'tsumo',kind:'win',label:'自摸'});
    if(p.drawnId&&this.wall.length&&!p.hand.some(isFlower)){
      const counts={};for(const t of p.hand)counts[t.code]=(counts[t.code]||0)+1;
      for(const code of MCR_CODES)if(counts[code]===4)out.push({id:'concealed:'+code,kind:'kong',meld:Array(4).fill(code),label:'暗杠'});
      p.melds.forEach((m,i)=>{if(m.kind==='pong'&&counts[m.tiles[0]])out.push({id:'added:'+i,kind:'kong',meld:Array(4).fill(m.tiles[0]),label:'加杠'});});
    }
    return out;
  }
  draw(seat,source='normal'){
    if(!this.wall.length)return this.endDraw();
    this.turn=seat;const p=this.players[seat],tile=source==='normal'?this.wall.shift():this.wall.pop();
    p.hand.push(tile);p.drawnId=tile.id;p.drawSource=source;
    this.record({type:'draw',seat,tile:tile.code,source});
    if(this.autoFlowers[seat]&&!this.replaceAllFlowers(seat))return;
    this.setPhase('playing');
  }
  action(seat,a){
    if(a.decision!==this.decisionKey)throw new Error('牌局已更新，请重新选择');
    const option=this.options(seat).find(o=>o.id===a.choice);if(!option)throw new Error('当前不能执行这个操作');
    const p=this.players[seat];
    if(this.phase==='settlement'){
      this.summary.ready[seat]=true;
      if(this.summary.ready.every(Boolean)){
        if(this.round===this.rounds){this.setPhase('finished');this.summary={...this.summary,title:'国标对局结束',detail:`完成 ${this.rounds} 盘`,deltas:[0,0,0,0],winners:[],yaku:[],scoring:null};}
        else this.startRound();
      }return;
    }
    if(this.phase==='reaction'){this.recordResponse(seat,option);this.response.replies[seat]=option.id;if(Object.keys(this.response.choices).every(s=>this.response.replies[s]))this.resolveResponses();return;}
    if(option.kind==='flower'){
      const initial=this.phase==='buhua';if(!this.replaceFlower(seat,option.tileId))return;
      if(initial){if(!p.hand.some(isFlower)){if(seat!==this.dealer){p.drawnId=null;p.drawSource=null;}this.initialFlowerIndex++;}this.processInitialFlowers();}
      else {if(this.autoFlowers[seat]&&!this.replaceAllFlowers(seat))return;this.setPhase('playing');}return;
    }
    if(option.kind==='keepFlowers'){this.record({type:'keep-flowers',seat});if(seat!==this.dealer){p.drawnId=null;p.drawSource=null;}this.initialFlowerIndex++;this.processInitialFlowers();return;}
    if(option.id==='tsumo')return this.finishWin(seat,null,null);
    if(option.kind==='discard'){
      const drawn=option.tileId===p.drawnId;
      const tile=p.hand.splice(p.hand.findIndex(t=>t.id===option.tileId),1)[0];p.drawnId=null;p.drawSource=null;
      p.river.push({...tile,called:false});this.lastDiscard={...tile,seat};this.log(seat,`打出${tileName(tile.code)}`);this.#cache.clear();
      this.record({type:'discard',seat,tile:tile.code,drawn});
      return this.offerResponses('discard',tile);
    }
    if(option.id.startsWith('concealed:')){
      const code=option.meld[0],tiles=p.hand.filter(t=>t.code===code);p.hand=p.hand.filter(t=>t.code!==code);
      p.melds.push({kind:'kong',tiles:tiles.map(t=>t.code),ids:tiles.map(t=>t.id),concealed:true,from:seat});this.log(seat,'暗杠','暗杠');this.record({type:'kong',seat,kind:'concealed',tiles:tiles.map(t=>t.code)});return this.draw(seat,'kong');
    }
    if(option.id.startsWith('added:')){
      const index=Number(option.id.split(':')[1]),tile=p.hand.find(t=>t.code===p.melds[index].tiles[0]);this.record({type:'kong-offer',seat,tile:tile.code});return this.offerResponses('robKong',tile,index);
    }
  }
  recordResponse(seat,option){this.record({type:'response',seat,choice:option.label,tile:this.response.tile.code,from:this.response.from,available:this.response.choices[seat].filter(o=>o.kind!=='pass').map(o=>o.label)});}
  offerResponses(kind,tile,meldIndex=null){
    this.#cache.clear();const choices={};
    if(!isFlower(tile))for(let seat=this.next(this.turn);seat!==this.turn;seat=this.next(seat)){
      const p=this.players[seat],out=[];
      if(this.assess(seat,tile,kind==='robKong').legal)out.push({id:'ron',kind:'win',label:kind==='robKong'?'抢杠和':'胡'});
      if(kind==='discard'&&this.wall.length){
        const held=p.hand.filter(t=>t.code===tile.code).length;
        if(held>=3)out.push({id:'openKong',kind:'kong',label:'杠',meld:Array(4).fill(tile.code)});
        if(held>=2)out.push({id:'pong',kind:'pong',label:'碰',meld:Array(3).fill(tile.code)});
        if(seat===this.next(this.turn)&&tile.code[0]!=='z'){
          const s=tile.code[0],n=+tile.code[1];
          for(let low=Math.max(1,n-2);low<=Math.min(7,n);low++){
            const meld=[s+low,s+(low+1),s+(low+2)],needed=[...meld];needed.splice(needed.indexOf(tile.code),1);
            if(needed.every(c=>p.hand.some(t=>t.code===c)))out.push({id:'chi:'+low,kind:'chi',label:'吃',meld});
          }
        }
      }
      if(out.length)choices[seat]=[...out,{id:'pass',kind:'pass',label:'过'}];
    }
    this.response={kind,tile:copy(tile),meldIndex,from:this.turn,choices,replies:{}};this.setPhase('reaction');
    if(!Object.keys(choices).length)this.resolveResponses();
  }
  resolveResponses(){
    const r=this.response,order=Array.from({length:3},(_,i)=>this.tableOrder[(this.tableOrder.indexOf(r.from)+i+1)%4]);
    const winner=order.find(s=>r.replies[s]==='ron');if(winner!==undefined)return this.finishWin(winner,r.from,r.tile,r.kind==='robKong');
    if(r.kind==='robKong'){
      const p=this.players[r.from],m=p.melds[r.meldIndex];p.hand.splice(p.hand.findIndex(t=>t.id===r.tile.id),1);m.kind='kong';m.tiles.push(r.tile.code);m.ids.push(r.tile.id);m.added=true;
      this.log(r.from,'加杠','加杠');this.record({type:'kong',seat:r.from,kind:'added',tiles:[...m.tiles]});return this.draw(r.from,'kong');
    }
    const caller=order.find(s=>['pong','openKong'].includes(r.replies[s]))??order.find(s=>r.replies[s]?.startsWith('chi:'));
    if(caller===undefined)return this.draw(this.next(r.from));
    const option=r.choices[caller].find(o=>o.id===r.replies[caller]),p=this.players[caller],needed=[...option.meld];needed.splice(needed.indexOf(r.tile.code),1);
    const held=needed.map(code=>p.hand.splice(p.hand.findIndex(t=>t.code===code),1)[0]);
    this.players[r.from].river.find(t=>t.id===r.tile.id).called=true;
    p.melds.push({kind:option.kind,tiles:option.meld,ids:[...held.map(t=>t.id),r.tile.id],concealed:false,from:r.from});p.drawnId=null;p.drawSource=null;this.turn=caller;
    this.log(caller,option.label,option.label);this.record({type:option.kind,seat:caller,from:r.from,kind:'open',tiles:[...option.meld]});if(option.kind==='kong')this.draw(caller,'kong');else this.setPhase('playing');
  }
  finishWin(seat,from,tile,robKong=false){
    const p=this.players[seat],score=this.assess(seat,tile,robKong);if(!score.legal)throw new Error('未达到国标八分起和');
    const winning=tile||p.hand.find(t=>t.id===p.drawnId);
    if(tile){if(robKong)this.players[from].hand.splice(this.players[from].hand.findIndex(t=>t.id===tile.id),1);else this.players[from].river.find(t=>t.id===tile.id).called=true;p.hand.push(copy(tile));}
    p.winningGroups=score.winningGroups;
    const payments=mcrPayments(seat,from,score.totalFanPoints),deltas=[0,0,0,0];for(const pay of payments){deltas[pay.from]-=pay.amount;deltas[pay.to]+=pay.amount;}
    this.scores=this.scores.map((n,i)=>n+deltas[i]);
    this.summary={mode:'mcr',title:from===null?'国标自摸':'国标点和',detail:`番种 ${score.qualifyingPoints} 分 ＋ 花牌 ${score.flowerPoints} 分`,winners:[seat],deltas,ready:[false,false,false,false],yaku:score.patterns.map(p=>({name:p.name,fan:p.total,count:p.count})),details:payments,scoring:{kind:'mcr',winner:seat,from,winningTile:winning.code,...score}};
    this.log(seat,`${from===null?'自摸':'胡牌'}，番种共 ${score.totalFanPoints} 分`,from===null?'自摸':'胡');this.setPhase('settlement');
    this.record({type:'win',seat,from,tile:winning.code,robKong,detail:`番种共 ${score.totalFanPoints} 分`});finishReplay(this,this.summary.title);
  }
  endDraw(){this.summary={mode:'mcr',title:'牌墙摸完，流局',detail:`第 ${this.round} / ${this.rounds} 盘，本盘不收付分数`,winners:[],deltas:[0,0,0,0],ready:[false,false,false,false],yaku:[],details:[]};this.setPhase('settlement');this.record({type:'end',seat:null,text:this.summary.title});finishReplay(this,this.summary.title);}
  timeout(){
    if(this.phase==='paused'||this.phase==='finished')return;
    if(this.phase==='settlement'){for(const seat of [0,1,2,3]){if(this.phase!=='settlement')break;if(!this.summary.ready[seat])this.action(seat,{decision:this.decisionKey,choice:'continue'});}return;}
    if(this.phase==='reaction'){for(const [seat,opts] of Object.entries(this.response.choices))if(!this.response.replies[seat]){const option=opts.find(o=>o.kind==='win')||opts.find(o=>o.kind==='pass');this.recordResponse(Number(seat),option);this.response.replies[seat]=option.id;}return this.resolveResponses();}
    const p=this.players[this.turn],options=this.options(this.turn),choice=options.find(o=>o.kind==='win')||options.find(o=>o.kind==='flower')||options.find(o=>o.kind==='discard'&&o.tileId===p.drawnId)||options.find(o=>o.kind==='discard')||options[0];
    if(choice)this.action(this.turn,{decision:this.decisionKey,choice:choice.id});
  }
  waits(seat){
    const key='wait:'+seat;if(this.#cache.has(key))return this.#cache.get(key);
    const p=this.players[seat],codes=p.hand.map(t=>t.code),result=[];
    if(codes.length+p.melds.length*3===13&&!codes.some(isFlower)&&mcrDistance(codes,p.melds).shanten===0){
      const all=[...codes,...p.melds.flatMap(m=>m.tiles)];
      for(const code of MCR_CODES){if(all.filter(c=>c===code).length>=4)continue;
        const args={concealed:codes,melds:p.melds,winningTile:code,seatWind:this.wind(seat),roundWind:this.roundWind,flowers:p.flowers.length,publicBeforeWin:this.publicBefore(null),wallRemaining:1};
        const ron=evaluateMcr(args),self=evaluateMcr({...args,selfDraw:true});if(ron.complete||self.complete)result.push({code,ron:ron.legal,selfDraw:self.legal,ronPoints:ron.qualifyingPoints||0,selfPoints:self.qualifyingPoints||0});
      }
    }
    this.#cache.set(key,result);return result;
  }
  view(seat){
    const settled=['settlement','finished'].includes(this.phase),winner=this.summary?.winners?.[0];
    const players=this.players.map(p=>{
      const revealed=settled;return {seat:p.seat,wind:WINDS[this.wind(p.seat)],score:this.scores[p.seat],handCount:p.hand.length,won:winner===p.seat,revealed,riichi:false,
        hand:p.seat===seat||revealed?p.hand.toSorted((a,b)=>sortCodes(a.code,b.code)).map(t=>({...t,drawn:t.id===p.drawnId})):null,
        melds:p.melds.map(m=>({...m,ids:undefined,tiles:m.concealed&&p.seat!==seat&&!revealed?Array(4).fill('_'):[...m.tiles]})),river:copy(p.river),flowers:p.flowers.map(t=>t.code),winningGroups:revealed?p.winningGroups:null};
    });
    const waitDetails=['playing','reaction'].includes(this.phase)?this.waits(seat):[];
    return {mode:'mcr',ruleSetId:this.ruleSetId,phase:this.phase,decision:this.decisionKey,round:`${WINDS[this.roundWind]}风圈，${this.round}/${this.rounds} 盘`,roundWind:this.roundWind,seatOrder:[...this.tableOrder],dealer:this.dealer,turn:this.turn,remaining:this.wall.length,dora:[],players,options:this.options(seat),lastDiscard:this.phase==='reaction'&&this.response.kind==='discard'?copy(this.lastDiscard):null,pendingKong:this.phase==='reaction'&&this.response.kind==='robKong'?{seat:this.response.from,tile:this.response.tile.code}:null,summary:copy(this.summary),waits:waitDetails.filter(w=>w.ron||w.selfDraw).map(w=>w.code),waitDetails,autoFlowers:this.autoFlowers[seat],history:copy(this.history),fault:this.fault?'计分异常，本房间已暂停，牌局已保留':null};
  }
}
