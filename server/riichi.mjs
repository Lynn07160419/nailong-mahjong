import Majiang from '@kobalab/majiang-core';
import {chineseLabel} from '../game/labels.js';
import { randomInt } from 'node:crypto';
import { compactCodes, meldCodes, tileName, WINDS } from '../game/tiles.js';
import {startReplay,recordReplay,finishReplay} from './replay.mjs';

export const RIICHI_RULE = Majiang.rule({ '赤牌': {m:0,p:0,s:0}, '場数':2, '延長戦方式':0 });
const clone = value => JSON.parse(JSON.stringify(value));

// Keep all rule decisions inside the upstream engine. Its asynchronous player
// callbacks are replaced with an explicit, serializable request/response boundary.
class NetworkGame extends Majiang.Game {
  constructor(rule) {
    super([], undefined, rule, '奶家麻将，四人立直');
    this._sync = true;
    this.epoch = 0;
    this.history = [];
    this.message = null;
  }
  replayState(result=null){
    const m=this._model,wins=(this._paipu.log.at(-1)||[]).flatMap(e=>e.hule?[e.hule]:[]);
    return {turn:m.lunban<0?null:m.player_id[m.lunban],dealer:m.player_id[0],remaining:m.shan.paishu,dora:[...m.shan.baopai],players:Array.from({length:4},(_,seat)=>{
      const l=m.player_id.indexOf(seat),p=m.shoupai[l],win=wins.findLast(w=>w.l===l),hand=compactCodes(win?.shoupai||p.toString());
      const drawn=p._zimo?.length===2&&!win?hand.length-1:null;
      const melds=p._fulou.map(s=>({kind:meldCodes(s).length===4?'kong':'meld',tiles:meldCodes(s),concealed:!/[+=-]/.test(s),added:/[+=-]\d$/.test(s),from:/[+=-]/.test(s)?m.player_id[(l+'_+=-'.indexOf(s.match(/[+=-]/)[0]))%4]:null}));
      // A robbed added kong remains a pong; the fourth tile belongs to the winner.
      if(this._hule_option==='qianggang'&&wins.some(w=>w.baojia===l)){
        const meld=melds.findLast(m=>m.added);if(meld){meld.tiles.pop();meld.kind='meld';meld.added=false;}
      }
      return {seat,wind:WINDS[l],hand,drawn,melds,river:m.he[l]._pai.map(c=>({code:c.slice(0,2),called:/[+=-]$/.test(c),riichi:c.includes('*')})),flowers:[],score:m.defen[seat]+(result?.fenpei?.[l]||0),missing:null,won:Boolean(win),riichi:Boolean(p.lizhi)};
    })};
  }
  add_paipu(paipu){
    super.add_paipu(paipu);
    const type=Object.keys(paipu)[0],item=paipu[type],m=this._model;
    if(type==='qipai'){
      startReplay(this,{id:`jp:${this._paipu.log.length}`,mode:'riichi',round:`${WINDS[m.zhuangfeng]} ${m.jushu+1} 局${m.changbang?`，${m.changbang} 本场`:''}`},this.replayState());return;
    }
    const seat=item.l===undefined?null:m.player_id[item.l];let event;
    if(['zimo','gangzimo'].includes(type))event={type:'draw',seat,tile:item.p.slice(0,2),source:type==='gangzimo'?'kong':'normal'};
    if(type==='dapai')event={type:'discard',seat,tile:item.p.slice(0,2),drawn:item.p.includes('_'),riichi:item.p.includes('*')};
    if(type==='fulou'){
      const tiles=meldCodes(item.m),kind=tiles.length===4?'kong':new Set(tiles).size===1?'pong':'chi';
      event={type:kind,seat,tiles,kind:'open',from:m.player_id[(item.l+'_+=-'.indexOf(item.m.match(/[+=-]/)[0]))%4]};
    }
    if(type==='gang')event={type:'kong',seat,tiles:meldCodes(item.m),kind:/[+=-]/.test(item.m)?'added':'concealed'};
    if(type==='kaigang')event={type:'dora',seat:null,tile:item.baopai};
    if(type==='hule')event={type:'win',seat,from:item.baojia===null?null:m.player_id[item.baojia],tile:compactCodes(item.shoupai).at(-1),robKong:this._hule_option==='qianggang',detail:item.damanguan?`${item.damanguan} 倍役满，${item.defen} 点`:`${item.fanshu} 番 ${item.fu||0} 符，${item.defen} 点`};
    if(type==='pingju')event={type:'end',seat:null,text:chineseLabel(item.name)};
    if(event)recordReplay(this,event,this.replayState(['hule','pingju'].includes(type)?item:null));
    if(type==='pingju'||(type==='hule'&&!this._hule.length))finishReplay(this,type==='hule'?(item.baojia===null?'自摸':'荣和'):chineseLabel(item.name));
  }
  call_players(type, messages) {
    this._status = type;
    this._reply = [];
    this.message = messages[0];
    this.epoch++;
    const item = messages[0][type];
    const seat = item?.l === undefined ? null : this._model.player_id[item.l];
    const meld=type==='fulou'?meldCodes(item.m):[];
    const call=type==='fulou'?(meld.length===4?'杠':new Set(meld).size===1?'碰':'吃'):type==='gang'?(/^[mpsz]\d{4}$/.test(item.m)?'暗杠':'加杠'):type==='hule'?(item.baojia===null?'自摸':'荣和'):type==='dapai'&&item.p.endsWith('*')?'立直':null;
    const labels = {qipai:'新一局开始',dapai:'打出',fulou:call,gang:call,hule:call,pingju:'流局'};
    if (labels[type]) {
      this.historySequence=(this.historySequence||0)+1;
      this.history.push({id:this.historySequence,seat,call,text: type==='dapai' ? `${item.p.endsWith('*')?'立直，':''}打出${tileName(item.p)}` : labels[type]});
      this.history = this.history.slice(-24);
    }
  }
  notify_players() {}
  qipai(shan) {
    if (!shan) {
      shan = new Majiang.Shan(this._rule);
      for (let i=shan._pai.length-1;i>0;i--) { const j=randomInt(i+1); [shan._pai[i],shan._pai[j]]=[shan._pai[j],shan._pai[i]]; }
      shan._baopai = [shan._pai[4]];
      shan._fubaopai = this._rule['裏ドラあり'] ? [shan._pai[9]] : null;
    }
    super.qipai(shan);
  }
}

export class RiichiGame {
  constructor({names=['东家','南家','西家','北家'],length='hanchan',saved}={}) {
    this.game = new NetworkGame(Majiang.rule({...RIICHI_RULE, '場数':length==='east'?1:2}));
    if (saved) {
      Object.assign(this.game, saved);
      const m=this.game._model;
      m.shoupai=m.shoupai.map(p=>Object.assign(new Majiang.Shoupai(),p));
      m.he=m.he.map(p=>Object.assign(new Majiang.He(),p));
      if(m.shan)m.shan=Object.assign(Object.create(Majiang.Shan.prototype),m.shan);
    } else {
      this.game._model.player=names;
      this.game.kaiju(randomInt(4));
      this.pump();
    }
  }
  get decisionKey() { return `jp:${this.game.epoch}`; }
  get roundKey() { return `jp:${this.game._paipu.log.length}`; }
  get phase() {
    const s=this.game._status;
    return s==='jieju'?'finished':['hule','pingju'].includes(s)?'settlement':['dapai','gang'].includes(s)?'reaction':'playing';
  }
  export() {
    return clone(Object.fromEntries(Object.entries(this.game).filter(([k,v])=>!['_players','_callback','_view','_stop','_timeout_id','_handler'].includes(k)&&typeof v!=='function')));
  }
  options(seat) {
    const g=this.game,m=g._model,l=m.player_id.indexOf(seat),turn=m.lunban,s=g._status;
    if(g._reply[seat] || s==='jieju') return [];
    if(['hule','pingju'].includes(s))return [{id:'continue',kind:'continue',label:'准备下一局',reply:{}}];
    if(['zimo','gangzimo'].includes(s) && l===turn) {
      const out=g.get_dapai().map(p=>({id:`discard:${p}`,kind:'discard',tile:p,label:`打${tileName(p)}`,reply:{dapai:p}}));
      if(g.allow_hule())out.push({id:'tsumo',kind:'win',label:'自摸',reply:{hule:true}});
      for(const p of g.allow_lizhi()||[])out.push({id:`riichi:${p}`,kind:'riichi',tile:p,label:`立直，打${tileName(p)}`,reply:{dapai:p+'*'}});
      for(const meld of g.get_gang_mianzi()||[])out.push({id:`kan:${meld}`,kind:'kong',meld:meldCodes(meld),label:/^\w\d{4}$/.test(meld)?'暗杠':'加杠',reply:{gang:meld}});
      if(g.allow_pingju())out.push({id:'abort',kind:'abort',label:'九种九牌',reply:{daopai:true}});
      return out;
    }
    if(s==='fulou' && l===turn && !g._gang)return g.get_dapai().map(p=>({id:`discard:${p}`,kind:'discard',tile:p,label:`打${tileName(p)}`,reply:{dapai:p}}));
    if((s==='dapai'||s==='gang') && l!==turn) {
      const out=[];
      const concealedKan=s==='gang' && /^[mpsz]\d{4}$/.test(g._gang);
      if(!concealedKan && g.allow_hule(l))out.push({id:'ron',kind:'win',label:s==='gang'?'抢杠和':'荣和',reply:{hule:true}});
      if(s==='dapai') {
        for(const meld of g.get_gang_mianzi(l)||[])out.push({id:`kan:${meld}`,kind:'kong',meld:meldCodes(meld),label:'杠',reply:{fulou:meld}});
        for(const meld of g.get_peng_mianzi(l)||[])out.push({id:`pon:${meld}`,kind:'pong',meld:meldCodes(meld),label:'碰',reply:{fulou:meld}});
        for(const meld of g.get_chi_mianzi(l)||[])out.push({id:`chi:${meld}`,kind:'chi',meld:meldCodes(meld),label:'吃',reply:{fulou:meld}});
      }
      if(out.length)out.push({id:'pass',kind:'pass',label:'过',reply:{}});
      return out;
    }
    return [];
  }
  pump() {
    for(let guard=0;guard<32;guard++) {
      if(this.phase==='finished')return;
      const g=this.game;
      for(let i=0;i<4;i++)if(!g._reply[i] && this.options(i).length===0)g._reply[i]={};
      if(g._reply.filter(Boolean).length<4)return;
      g.next();
    }
    throw new Error('日麻状态未能推进');
  }
  action(seat,action) {
    if(action.decision!==this.decisionKey)throw new Error('牌局已更新，请重新选择');
    const option=this.options(seat).find(o=>o.id===action.choice);
    if(!option)throw new Error('当前不能执行这个操作');
    this.recordResponse(seat,option);
    this.game._reply[seat]=option.reply;
    this.pump();
  }
  recordResponse(seat,option){
    if(this.phase!=='reaction'||!option)return;
    const g=this.game,m=g._model;
    recordReplay(g,{type:'response',seat,choice:option.label,tile:g._status==='gang'?g._gang[0]+g._gang.at(-1):g._dapai.slice(0,2),from:m.player_id[m.lunban],available:this.options(seat).filter(o=>o.kind!=='pass').map(o=>o.label)},g.replayState());
  }
  timeout() {
    const g=this.game;
    for(let i=0;i<4;i++) {
      if(g._reply[i])continue;
      const options=this.options(i);
      const option=options.find(o=>o.kind==='win')||options.find(o=>o.kind==='pass')||options.filter(o=>o.kind==='discard').at(-1)||options[0];
      this.recordResponse(i,option);
      g._reply[i]=option?.reply||{};
    }
    this.pump();
  }
  view(seat) {
    const g=this.game,m=g._model,phase=this.phase;
    const result=g.message?.hule || g.message?.pingju;
    const settled=['settlement','finished'].includes(phase);
    // The last round log preserves ron tiles and earlier winners in a multiple
    // ron result, including after the final ranking replaces the score message.
    const wins=settled?(g._paipu.log.at(-1)||[]).flatMap(event=>event.hule?[event.hule]:[]):[];
    const options=this.options(seat).map(({reply,...o})=>o);
    const players=Array.from({length:4},(_,id)=>{
      const l=m.player_id.indexOf(id),p=m.shoupai[l];
      const win=wins.findLast(h=>h.l===l)||(phase==='settlement'&&g.message.hule?.l===l?result:null);
      const codes=compactCodes(win?.shoupai||p?.toString()||'');
      const revealed=settled;
      const hasDraw=Boolean(p?._zimo && p._zimo.length===2);
      return {seat:id,wind:WINDS[l],score:m.defen[id]+(phase==='settlement'?(result?.fenpei[l]||0):0),riichi:Boolean(p?.lizhi),won:Boolean(win),revealed,
        winYaku:(win?.hupai||[]).map(y=>({name:chineseLabel(y.name),fan:y.fanshu})),
        handCount:codes.length,hand:id===seat||revealed?codes.map((code,i)=>({id:`${i}:${code}`,code,discard:code+(hasDraw&&i===codes.length-1?'_':''),drawn:hasDraw&&i===codes.length-1})):null,
        melds:(p?._fulou||[]).map(s=>({notation:s,kind:s.match(/\d/g).length===4?'kong':'meld',tiles:meldCodes(s),concealed:!/[+=-]/.test(s)})),
        river:(m.he[l]?._pai||[]).map((code,i)=>({code:code.slice(0,2),riichi:code.includes('*'),called:/[+=-]$/.test(code),last:l===m.lunban&&i===m.he[l]._pai.length-1&&g._status==='dapai'}))};
    });
    let summary=null;
    if(phase==='settlement') {
      const h=g.message.hule;
      summary={title:h?(h.baojia===null?'自摸':'荣和'):chineseLabel(result.name),detail:h?`${h.damanguan?`${h.damanguan} 倍役满`:`${h.fanshu} 番 ${h.fu||0} 符`}，${h.defen} 点`:'本局结算',
        winners:h?[m.player_id[h.l]]:[],yaku:(h?.hupai||[]).map(y=>({name:chineseLabel(y.name),fan:y.fanshu})),
        deltas:Array.from({length:4},(_,id)=>result.fenpei[m.player_id.indexOf(id)]),ura:h?.fubaopai||[],ready:g._reply.map(Boolean),
        scoring:h?{winner:m.player_id[h.l],from:h.baojia===null?null:m.player_id[h.baojia],dealer:h.l===0,fan:h.fanshu,fu:h.fu,yakuman:h.damanguan||0,points:h.defen,honba:m.changbang,sticks:m.lizhibang}:null};
    }
    if(phase==='finished')summary={title:'对局结束',detail:'最终排名',rank:g._paipu.rank,points:g._paipu.point,deltas:[0,0,0,0],winners:[],yaku:[]};
    const own=m.shoupai[m.player_id.indexOf(seat)];
    let waits=[];
    if(own && !own._zimo && Majiang.Util.xiangting(own)===0)waits=Majiang.Util.tingpai(own);
    return {mode:'riichi',phase,decision:this.decisionKey,round:`${WINDS[m.zhuangfeng]} ${m.jushu+1} 局`,honba:m.changbang,riichiSticks:m.lizhibang,
      turn:m.lunban<0?null:m.player_id[m.lunban],dealer:m.player_id[0],remaining:m.shan?.paishu||0,dora:m.shan?.baopai||[],
      lastDiscard:g._status==='dapai'?{seat:m.player_id[m.lunban],code:g._dapai.slice(0,2)}:null,
      players,options,waits,furiten:own?g._neng_rong[m.player_id.indexOf(seat)]===false:false,summary,history:g.history};
  }
}
