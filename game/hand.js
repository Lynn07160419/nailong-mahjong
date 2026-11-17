import {sortCodes} from './tiles.js';

// A drawn tile has a different discard command from another copy of that tile.
export function tileOption(options,tile,kind='discard') {
  if(!tile)return null;
  return options.find(o=>o.kind===kind&&(o.tileId?o.tileId===tile.id:o.tile===tile.discard))||null;
}

export class HandOrder {
  constructor(){this.reset();}
  reset(){this.tiles=[];this.manual=false;this.signature='';}
  reconcile(hand){
    const signature=JSON.stringify(hand.map(t=>[t.id,t.code,Boolean(t.drawn)]));
    if(signature===this.signature){this.tiles=this.tiles.map(old=>hand.find(t=>t.id===old.id));return this.tiles;}
    if(!this.manual)this.tiles=[...hand];
    else {
      const remaining=[...hand],ordered=[];
      for(const old of this.tiles){
        let index=remaining.findIndex(t=>t.id===old.id&&t.code===old.code&&Boolean(t.drawn)===Boolean(old.drawn));
        if(index<0)index=remaining.findIndex(t=>t.code===old.code&&!t.drawn);
        if(index>=0)ordered.push(...remaining.splice(index,1));
      }
      this.tiles=[...ordered,...remaining];
    }
    this.signature=signature;return this.tiles;
  }
  swap(a,b){
    const i=this.tiles.findIndex(t=>t.id===a),j=this.tiles.findIndex(t=>t.id===b);
    if(i<0||j<0)return false;
    [this.tiles[i],this.tiles[j]]=[this.tiles[j],this.tiles[i]];this.manual=true;return true;
  }
  sort(hand){this.manual=false;this.signature='';return this.reconcile(hand);}
}

// Presentation only: form legal concealed groups; scoring stays in the server engines.
export function winningGroups(hand,{sevenPairs=false,allTriplets=false}={}) {
  const tiles=[...(hand||[])].sort((a,b)=>sortCodes(a.code,b.code));
  const counts=new Map();for(const t of tiles)counts.set(t.code,(counts.get(t.code)||0)+1);
  const pairs=tiles.length===14&&[...counts.values()].every(n=>n%2===0);
  if(sevenPairs&&pairs)return Array.from({length:7},(_,i)=>({kind:'对子',tiles:tiles.slice(i*2,i*2+2)}));
  const groupRest=(remaining)=>{
    if(!remaining.length)return [];
    const first=remaining[0],code=first.code,n=Number(code[1]);
    const candidates=[];
    if(remaining.filter(t=>t.code===code).length>=3)candidates.push([code,code,code]);
    if(!allTriplets&&code[0]!=='z'&&n<=7)candidates.push([code,code[0]+(n+1),code[0]+(n+2)]);
    for(const codes of candidates){
      const rest=[...remaining],group=[];
      for(const c of codes){const i=rest.findIndex(t=>t.code===c);if(i<0)break;group.push(...rest.splice(i,1));}
      if(group.length!==3)continue;
      const tail=groupRest(rest);if(tail)return [{kind:codes[0]===codes[1]?'刻子':'顺子',tiles:group},...tail];
    }
    return null;
  };
  for(const [code,n] of counts){
    if(n<2)continue;
    const rest=[...tiles],pair=[];for(let i=0;i<2;i++)pair.push(...rest.splice(rest.findIndex(t=>t.code===code),1));
    const groups=groupRest(rest);if(groups)return [...groups,{kind:'将牌',tiles:pair}];
  }
  if(pairs)return Array.from({length:7},(_,i)=>({kind:'对子',tiles:tiles.slice(i*2,i*2+2)}));
  // Thirteen orphans: sorted terminal/honor singles followed by the pair.
  const terminals=tiles.length===14&&counts.size===13&&tiles.every(t=>t.code[0]==='z'||/[19]/.test(t.code[1]));
  if(terminals){const pairCode=[...counts].find(([,n])=>n===2)?.[0];return [{kind:'幺九牌',tiles:tiles.filter(t=>t.code!==pairCode)},{kind:'将牌',tiles:tiles.filter(t=>t.code===pairCode)}];}
  return [{kind:'手牌',tiles}];
}
