import Majiang from '@kobalab/majiang-core';
import Player from '@kobalab/majiang-ai';
import {WINDS} from '../game/tiles.js';

const rule=Majiang.rule({'赤牌':{m:0,p:0,s:0}});
const BUDGET=Symbol('search budget');
class BoundedPlayer extends Player {
  eval_shoupai(...args){
    if(++this.nodes>12000||performance.now()>this.until)throw BUDGET;
    return super.eval_shoupai(...args);
  }
}
const notation=m=>m.notation||m.tiles[0][0]+m.tiles.map(c=>c[1]).join('')+(m.concealed?'':'-');

/** Reconstruct only this player's private view. No wall or opponents' hands enter AI search. */
export function chooseRiichiOption(view,seat){
  const me=view.players[seat],wind=WINDS.indexOf(me.wind),ai=new BoundedPlayer();
  const players=[...view.players].sort((a,b)=>WINDS.indexOf(a.wind)-WINDS.indexOf(b.wind));
  const hand=new Majiang.Shoupai(me.hand.map(t=>t.code));hand._fulou=me.melds.map(notation);hand._lizhi=me.riichi;
  hand._zimo=me.hand.find(t=>t.drawn)?.code||(me.hand.length%3===2?me.hand.at(-1).code:null);
  ai.kaiju({id:wind,rule,qijia:0,player:players.map(p=>p.wind)});
  ai.qipai({zhuangfeng:WINDS.indexOf(view.round[0]),jushu:0,changbang:view.honba,lizhibang:view.riichiSticks,
    defen:players.map(p=>p.score),baopai:view.dora[0],shoupai:players.map(p=>p.seat===seat?hand.toString():'_'.repeat(p.handCount))});
  ai._model.shoupai[wind]=hand;
  ai._model.lunban=WINDS.indexOf(view.players[view.turn]?.wind);
  ai._model.shan.paishu=view.remaining;ai._model.shan.baopai=[...view.dora];
  ai._n_gang=players.flatMap(p=>p.melds).filter(m=>m.tiles.length===4).length;
  ai._diyizimo=me.river.length===0;ai._neng_rong=!view.furiten;
  const seen={};
  for(const c of [...me.hand.map(t=>t.code),...view.dora,...players.flatMap(p=>[
    ...p.river.filter(t=>!t.called).map(t=>t.code),...p.melds.flatMap(m=>m.tiles),
    ...(p.seat!==seat&&p.revealed&&p.hand?p.hand.map(t=>t.code):[])
  ])])seen[c]=(seen[c]||0)+1;
  for(const suit of ['m','p','s','z'])for(let n=1;n<ai._suanpai._paishu[suit].length;n++)ai._suanpai._paishu[suit][n]=Math.max(0,4-(seen[suit+n]||0));
  ai._suanpai._n_zimo=view.remaining;ai._suanpai._baopai=[...view.dora];
  players.forEach((p,l)=>{
    ai._model.shoupai[l]._lizhi=p.riichi;
    if(l!==wind)ai._model.shoupai[l]._fulou=p.melds.map(notation);
    ai._suanpai._dapai[l]=Object.fromEntries(p.river.map(t=>[t.code,true]));
    ai._suanpai._lizhi[l]=p.riichi;
    ai._model.he[l]=new Majiang.He();
    for(const tile of p.river)ai._model.he[l].dapai(tile.code+(tile.riichi?'*':''));
  });
  // Keep the synchronous server responsive even on unusually wide searches.
  ai.nodes=0;ai.until=performance.now()+70;
  try{
    if(view.phase==='reaction'){
      const pass=view.options.find(o=>o.kind==='pass');
      if(!view.lastDiscard)return pass;
      const meld=ai.select_fulou({l:ai._model.lunban,p:view.lastDiscard.code});
      return view.options.find(o=>['chi','pong','kong'].includes(o.kind)&&o.id.slice(o.id.indexOf(':')+1)===meld)||pass;
    }
    if(view.options.some(o=>o.kind==='kong')){
      const meld=ai.select_gang(),choice=view.options.find(o=>o.kind==='kong'&&o.id.slice(4)===meld);
      if(choice)return choice;
    }
    const discard=ai.select_dapai();
    if(discard){
      const kind=discard.endsWith('*')?'riichi':'discard',tile=discard.replace(/\*$/,'');
      return view.options.find(o=>o.kind===kind&&o.tile===tile)||view.options.find(o=>o.kind==='discard'&&o.tile===tile);
    }
  }catch(error){if(error!==BUDGET)throw error;}
  return null;
}
