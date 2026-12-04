// A replay contains the dealt hands and only the changes made by each action.
// The wall and unplayed future tiles never enter this format.
const copy=value=>structuredClone(value);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function replayChanges(before,after){
  const changes=[];
  function visit(a,b,path){
    if(same(a,b))return;
    if(Array.isArray(a)&&Array.isArray(b)){
      let start=0,end=0;
      while(start<a.length&&start<b.length&&same(a[start],b[start]))start++;
      while(end<a.length-start&&end<b.length-start&&same(a[a.length-end-1],b[b.length-end-1]))end++;
      changes.push({path,at:start,remove:a.length-start-end,add:copy(b.slice(start,b.length-end))});
    }else if(a&&b&&typeof a==='object'&&typeof b==='object'){
      for(const key of Object.keys(b))visit(a[key],b[key],[...path,key]);
    }else changes.push({path,value:copy(b)});
  }
  // Diff each seat separately so a draw does not duplicate all four hands.
  for(const key of Object.keys(after)){
    if(key==='players')after.players.forEach((player,seat)=>visit(before.players[seat],player,['players',seat]));
    else visit(before[key],after[key],[key]);
  }
  return changes;
}

export function applyReplayChanges(state,changes){
  for(const change of changes){
    const path=[...change.path],key=path.pop();let target=state;
    for(const part of path)target=target[part];
    if('at' in change)target[key].splice(change.at,change.remove,...copy(change.add));
    else target[key]=copy(change.value);
  }
  return state;
}

export function replayStateAt(replay,index){
  const state=copy(replay.initial);
  for(const step of replay.steps.slice(0,Math.max(0,Math.min(index,replay.steps.length))))applyReplayChanges(state,step.changes);
  return state;
}
