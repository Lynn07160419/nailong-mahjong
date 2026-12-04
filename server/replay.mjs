import {replayChanges} from '../game/replay.js';
import {sortCodes,WINDS} from '../game/tiles.js';

const copy=value=>structuredClone(value);
const owner=engine=>engine.game||engine;
const publicRecord=record=>{
  const {lastState,...data}=record;
  return copy(data);
};

export function startReplay(target,{id,mode,round},state){
  if(target.replay?.complete)target.previousReplay=publicRecord(target.replay);
  target.replay={version:1,id,mode,round,complete:false,initial:copy(state),steps:[],lastState:copy(state)};
}
export function recordReplay(target,event,state){
  const record=target.replay;if(!record)return;
  record.steps.push({...copy(event),changes:replayChanges(record.lastState,state)});
  record.lastState=copy(state);
}
export function finishReplay(target,title){
  if(!target.replay)return;
  target.replay.complete=true;target.replay.result=title;
  // Keep this round during the next deal, rather than retaining every match in RAM.
  target.previousReplay=null;
}
export function completedReplay(engine,id){
  if(!engine)return null;
  const target=owner(engine),record=[target.replay,target.previousReplay].find(r=>r?.complete&&(!id||r.id===id));
  return record?publicRecord(record):null;
}
export function replayInfo(engine){
  if(!engine)return null;
  const target=owner(engine),record=target.replay?.complete?target.replay:target.previousReplay;
  return record?.complete?{id:record.id,round:record.round,steps:record.steps.length,current:record===target.replay}:null;
}

export function tableReplayState(game,mode){
  return {turn:game.turn,dealer:game.dealer,remaining:game.wall.length,dora:[],players:game.players.map(p=>{
    const tiles=p.hand.toSorted((a,b)=>sortCodes(a.code,b.code));
    const drawn=tiles.findIndex(t=>t.id===p.drawnId);if(drawn>=0)tiles.push(...tiles.splice(drawn,1));
    return {seat:p.seat,wind:WINDS[mode==='mcr'?game.wind(p.seat):(p.seat-game.dealer+4)%4],
      hand:tiles.map(t=>t.code),drawn:drawn>=0?tiles.length-1:null,
      melds:p.melds.map(m=>({kind:m.kind||'meld',tiles:[...m.tiles],concealed:Boolean(m.concealed),added:Boolean(m.added),from:m.from??null})),
      river:p.river.map(t=>({code:t.code,called:Boolean(t.called),riichi:false})),flowers:(p.flowers||[]).map(t=>t.code),
      score:game.scores[p.seat],missing:p.missing||null,won:Boolean(p.won||game.summary?.winners?.includes(p.seat)),riichi:false};
  })};
}
