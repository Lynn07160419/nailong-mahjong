import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Majiang from '@kobalab/majiang-core';
import {RiichiGame} from '../server/riichi.mjs';
import {SichuanGame} from '../server/sichuan.mjs';
import {McrGame} from '../server/mcr.mjs';
import {RoomStore} from '../server/rooms.mjs';
import {completedReplay,startReplay,tableReplayState} from '../server/replay.mjs';
import {replayStateAt,applyReplayChanges} from '../game/replay.js';
import {compactCodes} from '../game/tiles.js';

const engines={riichi:RiichiGame,sichuan:SichuanGame,mcr:McrGame};
const act=(g,seat,choice,more={})=>g.action(seat,{decision:g.decisionKey,choice,...more});
let serial=0;
const hand=codes=>(typeof codes==='string'?compactCodes(codes):codes).map(code=>({code,id:`replay-fixture-${serial++}`}));
function settle(g){
  let n=0;
  while(!['settlement','finished'].includes(g.phase)&&n++<1200){
    if(['exchange','dingque'].includes(g.phase)){g.timeout();continue;}
    const seat=[0,1,2,3].find(s=>g.options(s).length),options=g.options(seat);
    const option=options.find(o=>o.kind==='pass')||options.find(o=>o.kind==='flower')||options.filter(o=>o.kind==='discard').at(-1)||options[0];
    act(g,seat,option.id);
  }
  assert.equal(g.phase,'settlement');
}
function restartFixture(g,mode){startReplay(g,{id:g.roundKey,mode,round:'测试牌局'},tableReplayState(g,mode));}
function assertFinal(replay,view){
  const final=replayStateAt(replay,replay.steps.length);
  for(const p of view.players){
    assert.deepEqual(final.players[p.seat].hand.toSorted(),p.hand.map(t=>t.code).toSorted());
    assert.deepEqual(final.players[p.seat].melds.map(m=>m.tiles),p.melds.map(m=>m.tiles));
    assert.deepEqual(final.players[p.seat].river.map(t=>t.code),p.river.map(t=>t.code));
    assert.equal(final.players[p.seat].score,p.score);
  }
}

for(const [mode,Engine] of Object.entries(engines))test(`${mode}: 完整牌谱从发牌到结算，逐步摸牌可还原，恢复存档不丢记录`,()=>{
  const g=new Engine({rounds:4,length:'east'});assert.equal(completedReplay(g),null);
  settle(g);const replay=completedReplay(g);assert(replay?.complete);assert(replay.steps.length>40);
  assert.equal(replay.lastState,undefined);assert.equal(replay.wall,undefined);
  assertFinal(replay,g.view(0));
  let state=structuredClone(replay.initial),draws=0;
  for(const step of replay.steps){
    const before=structuredClone(state);applyReplayChanges(state,step.changes);
    if(step.type==='draw'){
      draws++;const held=state.players[step.seat].hand,prior=[...before.players[step.seat].hand,step.tile];
      assert.match(step.tile,/^[mpszf][1-9]$/);
      assert.deepEqual(held.toSorted(),prior.toSorted(),'摸牌步骤准确增加这一张');
      assert.equal(state.remaining,before.remaining-1);
    }
    if(step.type==='discard'){
      const prior=[...before.players[step.seat].hand];const at=prior.indexOf(step.tile);assert(at>=0);prior.splice(at,1);
      assert.deepEqual(state.players[step.seat].hand.toSorted(),prior.toSorted());
      assert.equal(state.players[step.seat].river.at(-1).code,step.tile);
    }
  }
  assert(draws>20);assert(Buffer.byteLength(JSON.stringify(replay))<180000,'按变化保存，不为每步复制整张牌桌');
  const restored=new Engine({saved:g.export()});assert.deepEqual(completedReplay(restored),replay);
  if(mode==='riichi'){
    const canonical=g.game._paipu.log.at(-1).flatMap(e=>e.zimo||e.gangzimo?[e.zimo?.p||e.gangzimo.p]:[]);
    assert.deepEqual(replay.steps.filter(s=>s.type==='draw').map(s=>s.tile),canonical,'非东家摸牌也使用未打码的引擎牌谱');
  }
  const originalID=replay.id;
  for(let i=0;i<4;i++)act(restored,i,'continue');
  assert.notEqual(restored.roundKey,originalID);assert.deepEqual(completedReplay(restored,originalID),replay);
  assert.equal(completedReplay(restored,restored.roundKey),null);
});

test('川麻复盘包含每家换出的牌、收到的牌和定缺',()=>{
  const g=new SichuanGame(),before=g.players.map(p=>p.hand.map(t=>t.code));
  while(g.phase==='exchange')g.timeout();
  const exchange=g.replay.steps.find(s=>s.type==='exchange');assert.equal(exchange.exchanges.length,4);
  assert.equal(g.replay.steps.filter(s=>s.type==='exchange-choice').length,4);
  for(const e of exchange.exchanges){
    const expected=[...before[e.seat]];for(const code of e.outgoing)expected.splice(expected.indexOf(code),1);expected.push(...e.incoming);
    assert.deepEqual(g.players[e.seat].hand.map(t=>t.code).toSorted(),expected.toSorted());
    assert.deepEqual(e.outgoing,exchange.exchanges[e.to].incoming);
  }
  g.timeout();assert.equal(g.replay.steps.filter(s=>s.type==='missing').length,4);
  assert.equal(completedReplay(g),null);
});

test('川麻抢杠、胡后继续摸牌和提前胡家的手牌只在全局结束后可读',()=>{
  const g=new SichuanGame();g.setPhase('playing');g.turn=0;
  for(const p of g.players){p.missing='s';p.hand=hand('m124578p1245789');p.canKong=true;}
  g.players[0].melds=[{kind:'pong',tiles:['p5','p5','p5'],from:2}];g.players[0].hand=hand('m123456789p5');
  g.players[1].hand=hand('m123456789p1235');restartFixture(g,'sichuan');
  act(g,0,'added:0');act(g,1,'ron');assert.equal(g.turn,2);assert.equal(completedReplay(g),null);
  g.endRound('测试结束',false);const replay=completedReplay(g);
  assert(replay.steps.some(s=>s.type==='kong-offer'&&s.tile==='p5'));
  assert(replay.steps.some(s=>s.type==='win'&&s.seat===1&&s.from===0&&s.robKong&&s.tile==='p5'));
  assert(replay.steps.some(s=>s.type==='draw'&&s.seat===2));
  assert(!replay.steps.some(s=>s.type==='kong'));assertFinal(replay,g.view(0));
});

test('国标复盘逐张保存连续补花，吃碰竞争同时保留选择和实际执行结果',()=>{
  const g=new McrGame();g.tableOrder=[0,1,2,3];g.dealer=0;g.turn=0;g.setPhase('playing');
  for(const p of g.players)Object.assign(p,{hand:hand('m13579p2468s1357'),river:[],melds:[],flowers:[],drawnId:null,drawSource:null});
  g.wall=hand(['f3','m2','f4']);restartFixture(g,'mcr');g.draw(0);
  assert.deepEqual(g.replay.steps.filter(s=>s.type==='draw').map(s=>s.tile),['f3','f4','m2']);
  assert.deepEqual(g.replay.steps.filter(s=>s.type==='flower').map(s=>s.tile),['f3','f4']);
  g.endDraw();assertFinal(completedReplay(g),g.view(0));
  const h=new McrGame();h.tableOrder=[0,1,2,3];h.turn=0;h.setPhase('playing');
  for(const p of h.players)Object.assign(p,{hand:hand('m13579p2468s1357'),river:[],melds:[],flowers:[],drawnId:null,drawSource:null});
  h.players[0].hand=hand('m5');h.players[1].hand=hand('m34p13579s2468z12');h.players[2].hand=hand('m55p13579s2468z12');
  restartFixture(h,'mcr');act(h,0,'discard:'+h.players[0].hand[0].id);act(h,1,'chi:3');act(h,2,'pong');h.endDraw();
  const replay=completedReplay(h);assert(replay.steps.some(s=>s.type==='response'&&s.seat===1&&s.choice==='吃'));
  assert(replay.steps.some(s=>s.type==='pong'&&s.seat===2));assert(!replay.steps.some(s=>s.type==='chi'));assertFinal(replay,h.view(0));
});

test('日麻复盘记录立直、暗杠、岭上摸牌和新宝牌，不混淆玩家编号与风位',()=>{
  const g=new RiichiGame({length:'east'}),core=g.game,m=core._model;
  m.player_id=[2,0,3,1];m.lunban=0;core._status='zimo';core._reply=[];core._diyizimo=false;
  m.shoupai=['m1111p123456s789z1','m258p258s258z1123','m258p258s258z1123','m258p258s258z1123'].map(s=>Majiang.Shoupai.fromString(s));
  startReplay(core,{id:g.roundKey,mode:'riichi',round:'东一局'},core.replayState());
  const kong=g.options(2).find(o=>o.kind==='kong');assert(kong);act(g,2,kong.id);
  const steps=core.replay.steps;assert(steps.some(s=>s.type==='kong'&&s.seat===2&&s.kind==='concealed'));
  assert(steps.some(s=>s.type==='draw'&&s.seat===2&&s.source==='kong'));assert(steps.some(s=>s.type==='dora'));
  m.shoupai[0]=Majiang.Shoupai.fromString('m123456p123789z11');
  const riichi=g.options(2).find(o=>o.kind==='riichi');assert(riichi);act(g,2,riichi.id);
  assert(core.replay.steps.some(s=>s.type==='discard'&&s.seat===2&&s.riichi));
});

test('日麻一炮双响结算完两家后才开放完整复盘，胡牌张和两笔得分均可还原',()=>{
  const g=new RiichiGame({length:'east'}),core=g.game,m=core._model;
  m.player_id=[2,0,3,1];m.lunban=0;core._status='zimo';core._reply=[];core._diyizimo=false;
  m.shoupai=['m123456p123s789z12','m123p456s789z7772','m456p123s456z6662','m147p147s147z2266'].map(s=>Majiang.Shoupai.fromString(s));
  startReplay(core,{id:g.roundKey,mode:'riichi',round:'东一局'},core.replayState());
  const discard=g.options(2).find(o=>o.kind==='discard'&&o.tile.startsWith('z2'));
  act(g,2,discard.id);act(g,0,'ron');act(g,3,'ron');
  if(g.phase==='reaction')for(const seat of [0,1,2,3])if(g.options(seat).some(o=>o.id==='pass'))act(g,seat,'pass');
  assert.equal(g.phase,'settlement');assert.equal(completedReplay(g),null);
  for(let seat=0;seat<4;seat++)act(g,seat,'continue');
  const replay=completedReplay(g);assert(replay);assertFinal(replay,g.view(0));
  assert.deepEqual(replay.steps.filter(s=>s.type==='win').map(s=>[s.seat,s.from,s.tile]),[[0,2,'z2'],[3,2,'z2']]);
  const final=replayStateAt(replay,replay.steps.length);
  for(const seat of [0,3]){assert.equal(final.players[seat].hand.length,14);assert(final.players[seat].won);}
  const restored=new RiichiGame({saved:g.export()});assert.deepEqual(completedReplay(restored),replay);
});

test('复盘在房间内按需读取，结算时暂停自动继续，关闭和断线能解除等待',()=>{
  let now=100000;const store=new RoomStore({dataDir:null,now:()=>now,botThinkMs:1});
  try{
    const {room}=store.create('复盘玩家','sichuan');const peer=store.join(room.code,'同桌玩家');
    store.command(room.code,peer.seat,{type:'ready',ready:true});store.command(room.code,0,{type:'start'});
    assert.equal(store.public(room,0).game.replay,null);
    assert.throws(()=>store.getReplay(room.code,0,room.engine.roundKey),/还没打完/);
    settle(room.engine);store.mark(room);const savedRound=room.engine.roundKey;
    const replay=store.getReplay(room.code,0,savedRound);assert(replay.complete);assert.equal(room.deadline,null);
    const publicJSON=JSON.stringify(store.public(room,peer.seat));assert(!publicJSON.includes('"initial"'));assert(!publicJSON.includes('"changes"'));assert(!publicJSON.includes('"lastState"'));
    room.players[0].auto=true;now+=200000;store.tick();assert.equal(room.engine.phase,'settlement');assert.equal(room.engine.summary.ready[0],false);
    assert.throws(()=>store.command(room.code,0,{type:'action',decision:room.engine.decisionKey,choice:'continue'}),/关闭复盘/);
    store.command(room.code,0,{type:'replay-close'});assert(room.deadline>now);
    store.getReplay(room.code,0,savedRound);store.disconnect(room.code,0);assert.equal(room.players[0].reviewing,false);assert(room.deadline>now);
  }finally{store.close();}
});

test('重连保留完整牌谱，上一局可查但新一局暗牌不可查；旧存档从下一局起记录',()=>{
  const dir=mkdtempSync(join(tmpdir(),'nai-replay-'));let store=new RoomStore({dataDir:dir});
  try{
    const {room,token}=store.create('保存复盘','sichuan');store.command(room.code,0,{type:'start'});settle(room.engine);store.mark(room);
    const id=room.engine.roundKey,expected=store.getReplay(room.code,0,id);store.close();store=new RoomStore({dataDir:dir});
    const resumed=store.resume(room.code,token).room;assert.equal(resumed.players[0].reviewing,false);
    assert.deepEqual(store.getReplay(room.code,0,id),expected);store.command(room.code,0,{type:'replay-close'});
    for(let s=0;s<4;s++)act(resumed.engine,s,'continue');store.mark(resumed);
    assert.deepEqual(store.getReplay(room.code,0,id),expected);assert.equal(resumed.players[0].reviewing,false);
    assert.throws(()=>store.getReplay(room.code,0,resumed.engine.roundKey));
    assert.equal(store.public(resumed,0).game.players[1].hand,null);
    const old=resumed.engine.export();delete old.replay;delete old.previousReplay;const restored=new SichuanGame({saved:old});restored.endRound('旧牌局',false);
    assert.equal(completedReplay(restored),null);for(let s=0;s<4;s++)act(restored,s,'continue');assert(restored.replay);assert.equal(completedReplay(restored),null);
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
