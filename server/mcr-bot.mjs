import {mcrDistance,evaluateMcr,MCR_CODES} from './mcr-score.mjs';
import {WINDS} from '../game/tiles.js';
import {handShape,discardDanger} from './bot-evaluation.mjs';
const counts=tiles=>{const c={};for(const t of tiles)c[t]=(c[t]||0)+1;return c;};
const remove=(tiles,code)=>{const out=[...tiles],i=out.indexOf(code);if(i<0)return null;out.splice(i,1);return out;};
function potential(codes,melds){
  const all=[...codes,...melds.flatMap(m=>m.tiles)],n=counts(all),closed=melds.every(m=>m.concealed);
  if(!melds.length&&Object.values(n).filter(x=>x>=2).length>=4)return 24;
  const suits=new Set(all.filter(c=>c[0]!=='z').map(c=>c[0]));
  let value=closed?4:0;
  if(suits.size===1)value+=all.some(c=>c[0]==='z')?6:24;
  if(all.every(c=>c[0]!=='z'&&+c[1]>1&&+c[1]<9))value+=2;
  if(['z5','z6','z7'].some(c=>n[c]>=2))value+=2;
  if(Object.values(n).filter(x=>x>=2).length>=4)value+=6;
  for(const s of ['m','p','s'])if(Array.from({length:9},(_,i)=>s+(i+1)).filter(c=>n[c]).length>=7)value=Math.max(value,16);
  for(let low=1;low<=7;low++)if(['m','p','s'].flatMap(s=>[s+low,s+(low+1),s+(low+2)]).filter(c=>n[c]).length>=7)value=Math.max(value,8);
  return value;
}
export function createMcrEvaluator(view,seat,level='high'){
  const me=view.players[seat],codes=me.hand.map(t=>t.code);
  const publicTiles=view.players.flatMap(p=>[...p.river.filter(t=>!t.called).map(t=>t.code),...p.melds.flatMap(m=>m.tiles.filter(c=>c!=='_'))]);
  const seen=counts([...codes,...publicTiles]);
  // Our own concealed kong is known to us, unlike opponents' concealed kongs.
  for(const m of me.melds.filter(m=>m.concealed))for(const c of m.tiles)if(!publicTiles.includes(c))seen[c]=(seen[c]||0)+1;
  const cache=new Map();
  return function evaluate(hand,melds=me.melds){
    const key=hand.toSorted().join('')+'|'+melds.map(m=>m.tiles.join('')+!!m.concealed).join(',');if(cache.has(key))return cache.get(key);
    const d=mcrDistance(hand,melds),estimate=potential(hand,melds);
    const available=d.useful.reduce((n,c)=>n+Math.max(0,4-(seen[c]||0)),0);let legalWaits=0,expected=0;
    if(d.shanten===0)for(const code of d.useful){
      if([...hand,...melds.flatMap(m=>m.tiles)].filter(c=>c===code).length>=4)continue;
      const common={concealed:hand,melds,winningTile:code,seatWind:WINDS.indexOf(me.wind),roundWind:view.roundWind,flowers:me.flowers.length,publicBeforeWin:publicTiles,wallRemaining:1};
      const ron=evaluateMcr(common),self=evaluateMcr({...common,selfDraw:true}),copies=Math.max(0,4-(seen[code]||0));
      if(ron.legal||self.legal){legalWaits+=copies;expected+=copies*((ron.legal?ron.totalFanPoints:0)+(self.legal?self.totalFanPoints:0))/2;}
    }
    const effective=d.shanten+(d.shanten===0&&!legalWaits?1:0);
    const value=level==='low'?handShape(hand)+melds.length*8:
      -effective*10000+available*80+legalWaits*180+(level==='high'?expected*4+estimate*4:0);
    const result={shanten:d.shanten,available,legalWaits,estimate,value};cache.set(key,result);return result;
  };
}
/** Bounded search over the same private/public data available to the human seat. */
export function chooseMcrAction(view,seat,{budgetMs=45,level='high'}={}){
  const action=o=>({decision:view.decision,choice:o.id}),options=view.options;
  if(!options.length)return null;
  const immediate=options.find(o=>o.kind==='win')||options.find(o=>o.kind==='continue')||options.find(o=>o.kind==='flower');
  if(immediate)return action(immediate);
  const me=view.players[seat],codes=me.hand.map(t=>t.code),until=performance.now()+budgetMs;
  const evaluate=createMcrEvaluator(view,seat,level);
  let best=null;
  const discards=options.filter(o=>o.kind==='discard');
  for(const o of discards){
    const rest=remove(codes,o.tile),result=evaluate(rest),value=result.value-(level==='high'?discardDanger(view,seat,o.tile)*90:0);
    if(!best||value>best.value)best={option:o,...result,value};
    if(performance.now()>until)break;
  }
  const baseline=best||evaluate(codes);
  for(const o of options.filter(o=>['chi','pong','kong'].includes(o.kind))){
    if(performance.now()>until)break;
    let rest=[...codes],melds=me.melds.map(m=>({...m,tiles:[...m.tiles]})),consume=[...o.meld],concealed=false;
    if(view.phase==='reaction'){const at=consume.indexOf(view.lastDiscard?.code);if(at<0)continue;consume.splice(at,1);}
    else{const old=melds.findIndex(m=>m.tiles.length===3&&m.tiles.every(c=>c===consume[0]));if(old>=0){consume=[consume[0]];melds.splice(old,1);}else concealed=true;}
    for(const c of consume){rest=remove(rest,c);if(!rest)break;}if(!rest)continue;
    melds.push({tiles:o.meld,concealed});
    let result;
    if(o.kind==='kong')result=evaluate(rest,melds);
    else for(const c of new Set(rest)){const next=evaluate(remove(rest,c),melds);if(!result||next.value>result.value)result=next;if(performance.now()>until)break;}
    if(!result)continue;
    if(o.kind==='kong'){
      if(result.shanten>baseline.shanten||result.available<baseline.available||result.legalWaits<baseline.legalWaits||view.remaining<6&&result.shanten>0)continue;
    }else if(result.shanten>=baseline.shanten||result.shanten===0&&!result.legalWaits||result.shanten>0&&result.estimate<8)continue;
    if(result.value>baseline.value+30||o.kind==='kong'&&result.value>=baseline.value)return action(o);
  }
  if(best)return action(best.option);
  return action(options.find(o=>o.kind==='pass')||options[0]);
}
