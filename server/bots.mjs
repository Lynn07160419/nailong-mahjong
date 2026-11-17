import Majiang from '@kobalab/majiang-core';
import {WINDS} from '../game/tiles.js';

const SUITS=['m','p','s'];
const frequencies=codes=>{const out={};for(const code of codes)out[code]=(out[code]||0)+1;return out;};
const remove=(codes,tiles)=>{const rest=[...codes];for(const tile of tiles){const at=rest.indexOf(tile);if(at<0)return null;rest.splice(at,1);}return rest;};
const shape=codes=>{
  const counts=frequencies(codes);
  return codes.reduce((score,c)=>score+(counts[c]>1?2:0)+(c[0]==='z'?0:[-2,-1,1,2].reduce((n,d)=>n+(counts[c[0]+(+c[1]+d)]||0)/(Math.abs(d)),0)),0);
};

function distance(hand,mode){
  if(mode==='riichi')return Majiang.Util.xiangting(hand);
  const counts=SUITS.flatMap(s=>hand._bingpai[s].slice(1));
  const pairs=counts.reduce((sum,n)=>sum+Math.floor(n/2),0),singles=counts.filter(n=>n%2).length;
  const sevenPairs=hand._fulou.length?Infinity:13-2*pairs-Math.min(7-pairs,singles);
  return Math.min(Majiang.Util.xiangting_yiban(hand),sevenPairs);
}

function evaluator(view,me){
  // Only the same private view sent to this seat is available to the bot.
  // Count public tiles once: called discards are already in exposed melds.
  const seen=frequencies([
    ...me.hand.map(t=>t.code),...view.dora,
    ...view.players.flatMap(p=>[
      ...p.river.filter(t=>!t.called).map(t=>t.code),...p.melds.flatMap(m=>m.tiles),
      ...(p.seat!==me.seat&&p.revealed&&p.hand?p.hand.map(t=>t.code):[])
    ])
  ]);
  const cache=new Map();
  return (codes,melds=me.melds)=>{
    const kept=codes.filter(c=>c[0]!==me.missing);
    const key=kept.toSorted().join('')+'|'+melds.length;
    if(cache.has(key))return cache.get(key);
    const hand=new Majiang.Shoupai(kept);
    hand._fulou=melds.map(m=>m.tiles[0][0]+m.tiles.map(c=>c[1]).join('')+(m.concealed?'':'-'));
    const shanten=distance(hand,view.mode);
    const useful=Majiang.Util.tingpai(hand,h=>distance(h,view.mode))||[];
    const available=useful.filter(c=>c[0]!==me.missing).reduce((n,c)=>n+Math.max(0,4-(seen[c]||0)),0);
    const result={shanten,value:-shanten*10000+available*100+shape(kept)};
    cache.set(key,result);return result;
  };
}

function afterMeld(view,me,option){
  const codes=me.hand.map(t=>t.code),melds=me.melds.map(m=>({...m,tiles:[...m.tiles]}));
  let consumed=[...option.meld];
  if(view.phase==='reaction'){
    const at=consumed.indexOf(view.lastDiscard?.code);if(at<0)return null;
    consumed.splice(at,1);
  }else{
    const existing=melds.findIndex(m=>m.tiles.length===3&&m.tiles.every(c=>c===consumed[0]));
    if(existing>=0){consumed=[consumed[0]];melds.splice(existing,1);}
  }
  const hand=remove(codes,consumed);if(!hand)return null;
  melds.push({tiles:option.meld,concealed:view.phase!=='reaction'&&consumed.length===4});
  return {hand,melds};
}

function openYaku(view,me,codes,melds){
  const all=[...codes,...melds.flatMap(m=>m.tiles)];
  if(all.every(c=>c[0]!=='z'&&+c[1]>1&&+c[1]<9))return true;
  const honors=new Set(['z5','z6','z7','z'+(WINDS.indexOf(me.wind)+1),'z'+(WINDS.indexOf(view.round[0])+1)]);
  return melds.some(m=>m.tiles.length>=3&&honors.has(m.tiles[0])&&m.tiles.every(c=>c===m.tiles[0]));
}

/** Returns an engine action from a seat's private view, without hidden game state. */
export function chooseBotAction(view,seat){
  const options=view.options;if(!options.length)return null;
  const action=option=>({decision:view.decision,choice:option.id});
  const immediate=options.find(o=>o.kind==='win')||options.find(o=>o.kind==='continue');
  if(immediate)return action(immediate);
  const me=view.players[seat],codes=me.hand.map(t=>t.code);
  if(view.phase==='exchange'){
    const candidates=SUITS.map(s=>me.hand.filter(t=>t.code[0]===s)).filter(a=>a.length>=3);
    candidates.sort((a,b)=>a.length-b.length||shape(a.map(t=>t.code))-shape(b.map(t=>t.code)));
    const suit=candidates[0];
    const outgoing=suit.map(tile=>({tile,score:shape(remove(codes,[tile.code]))})).sort((a,b)=>b.score-a.score).slice(0,3);
    return {...action(options[0]),tiles:outgoing.map(x=>x.tile.id)};
  }
  if(view.phase==='dingque'){
    const weakest=options.toSorted((a,b)=>{
      const ca=codes.filter(c=>c[0]===a.suit),cb=codes.filter(c=>c[0]===b.suit);
      return ca.length-cb.length||shape(ca)-shape(cb);
    })[0];
    return action(weakest);
  }
  const evaluate=evaluator(view,me);
  const discards=options.filter(o=>o.kind==='discard');
  const ranked=list=>list.map(o=>({option:o,...evaluate(remove(codes,[o.tile.slice(0,2)]))})).sort((a,b)=>b.value-a.value);
  const bestDiscard=ranked(discards)[0];
  const baseline=bestDiscard||evaluate(codes);
  const calls=[];
  for(const option of options.filter(o=>['chi','pong','kong'].includes(o.kind))){
    const next=afterMeld(view,me,option);if(!next)continue;
    if(view.mode==='riichi'&&!next.melds.every(m=>m.concealed)&&!openYaku(view,me,next.hand,next.melds))continue;
    const result=option.kind==='kong'?evaluate(next.hand,next.melds):
      [...new Set(next.hand)].map(c=>evaluate(remove(next.hand,[c]),next.melds)).sort((a,b)=>b.value-a.value)[0];
    if(result&&(result.shanten<baseline.shanten||(option.kind==='kong'&&result.shanten<=baseline.shanten)))calls.push({option,...result});
  }
  if(calls.length)return action(calls.sort((a,b)=>b.value-a.value)[0].option);
  const riichi=ranked(options.filter(o=>o.kind==='riichi'))[0];
  if(riichi)return action(riichi.option);
  if(bestDiscard)return action(bestDiscard.option);
  return action(options.find(o=>o.kind==='pass')||options[0]);
}
