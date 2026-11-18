import {sortCodes} from './tiles.js';

export const WAIT_CODES=[...'mps'].flatMap(s=>Array.from({length:9},(_,i)=>s+(i+1))).concat(Array.from({length:7},(_,i)=>'z'+(i+1)));
const orphans=WAIT_CODES.filter(c=>c[0]==='z'||/[19]/.test(c[1]));

// Enumerate shapes, not scores. The practice generator supplies the rule context.
export function winningCodeGroups(hand,{quadPairs=false,allowOrphans=true}={}){
  if(!hand.length||hand.length%3!==2||hand.length>14||hand.some(c=>!WAIT_CODES.includes(c)))return [];
  const counts=new Map();for(const code of hand)counts.set(code,(counts.get(code)||0)+1);
  if([...counts.values()].some(n=>n>4))return [];
  const codes=[...counts.keys()].sort(sortCodes),results=[],seen=new Set();
  const keep=groups=>{
    const key=groups.map(g=>g.join('')).sort().join('|');
    if(!seen.has(key)){seen.add(key);results.push(groups);}
  };
  const melds=(groups,pair)=>{
    const code=codes.find(c=>counts.get(c)>0);
    if(!code){keep([...groups,pair]);return;}
    const n=counts.get(code),rank=Number(code[1]);
    if(n>=3){counts.set(code,n-3);melds([...groups,[code,code,code]],pair);counts.set(code,n);}
    if(code[0]!=='z'&&rank<=7){
      const run=[code,code[0]+(rank+1),code[0]+(rank+2)];
      if(run.every(c=>counts.get(c)>0)){
        run.forEach(c=>counts.set(c,counts.get(c)-1));melds([...groups,run],pair);
        run.forEach(c=>counts.set(c,counts.get(c)+1));
      }
    }
  };
  for(const code of codes){const n=counts.get(code);if(n>=2){counts.set(code,n-2);melds([],[code,code]);counts.set(code,n);}}
  if(hand.length===14&&[...counts.values()].every(n=>quadPairs?n%2===0:n===2)){
    keep(codes.flatMap(c=>Array.from({length:counts.get(c)/2},()=>[c,c])));
  }
  if(allowOrphans&&hand.length===14&&counts.size===13&&orphans.every(c=>counts.has(c))){
    const pair=codes.find(c=>counts.get(c)===2);
    keep([orphans.filter(c=>c!==pair),[pair,pair]]);
  }
  return results;
}

export function structuralWaits(hand,options={}){
  return WAIT_CODES.filter(c=>hand.filter(t=>t===c).length<4&&winningCodeGroups([...hand,c],options).length);
}

export function waitingGroupVariants(hand,{focusId='waiting-answer',...options}={}){
  const focused=hand.find(t=>t.id===focusId),results=[];
  for(const groups of winningCodeGroups(hand.map(t=>t.code),options)){
    const destinations=focused?groups.flatMap((g,i)=>g.includes(focused.code)?[i]:[]):[-1],seen=new Set();
    for(const target of destinations){
      const key=target<0?'none':groups[target].join('');if(seen.has(key))continue;seen.add(key);
      const rest=hand.filter(t=>t!==focused);
      results.push(groups.map((g,i)=>{
        let placed=false;
        const tiles=g.map(code=>{
          if(i===target&&!placed&&code===focused.code){placed=true;return focused;}
          return rest.splice(rest.findIndex(t=>t.code===code),1)[0];
        });
        return {kind:g.length>3?'幺九牌':g.length===2?(groups.length===7?'对子':'将牌'):g[0]===g[1]?'刻子':'顺子',tiles};
      }));
    }
  }
  return results;
}
