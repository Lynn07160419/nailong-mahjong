import test from 'node:test';
import assert from 'node:assert/strict';
import Majiang from '@kobalab/majiang-core';
import {RiichiGame} from '../server/riichi.mjs';
import {SichuanGame} from '../server/sichuan.mjs';
import {McrGame} from '../server/mcr.mjs';
import {compactCodes} from '../game/tiles.js';

const act=(g,seat,choice)=>g.action(seat,{decision:g.decisionKey,choice});
function riichiFixture(){
  const g=new RiichiGame({length:'east'}),core=g.game,m=core._model;
  m.player_id=[2,0,3,1];m.lunban=0;core._status='zimo';core._reply=[];core._diyizimo=false;
  m.shoupai=['m123456p123s789z12','m123p456s789z7772','m258p258s258z1145','m147p147s147z2266'].map(s=>Majiang.Shoupai.fromString(s));
  return g;
}
function assertVisible(g){
  for(let viewer=0;viewer<4;viewer++){
    const v=g.view(viewer);assert(['settlement','finished'].includes(v.phase));
    for(const p of v.players){assert(p.revealed);assert(Array.isArray(p.hand));assert.equal(p.handCount,p.hand.length);assert(p.hand.every(t=>t.code!=='_'));}
  }
}
function assertHidden(g){
  for(let viewer=0;viewer<4;viewer++)for(const p of g.view(viewer).players)if(p.seat!==viewer&&!p.won){assert.equal(p.hand,null);assert(!p.revealed);}
}
function finishRon(g){
  const dealer=g.game._model.player_id[0],winner=g.game._model.player_id[1];
  const discard=g.options(dealer).find(o=>o.kind==='discard'&&o.tile.startsWith('z2'));assert(discard);act(g,dealer,discard.id);
  assert(g.options(winner).some(o=>o.id==='ron'));act(g,winner,'ron');
  while(g.phase==='reaction'){const other=[0,1,2,3].find(s=>g.options(s).length);assert.notEqual(other,undefined);act(g,other,'pass');}
  return winner;
}

test('日麻结算向四家公开全部手牌，只有真正和牌的人标为已胡，下一局重新隐藏',()=>{
  const g=riichiFixture();assertHidden(g);const winner=finishRon(g);assertVisible(g);
  for(let viewer=0;viewer<4;viewer++){
    const v=g.view(viewer);assert.deepEqual(v.players.filter(p=>p.won).map(p=>p.seat),[winner]);
    assert.equal(v.players[winner].hand.length,14);assert.equal(v.players[winner].hand.filter(t=>t.code==='z2').length,2);
    assert(v.players[winner].winYaku.length);assert(v.players.filter(p=>p.seat!==winner).every(p=>p.hand.length===13));
  }
  const restored=new RiichiGame({saved:g.export()});assertVisible(restored);
  for(let seat=0;seat<4;seat++)act(restored,seat,'continue');
  assert.equal(restored.phase,'playing');assertHidden(restored);assert(restored.view(0).players.every(p=>!p.won));
});

test('日麻流局包含没听牌者；最终排名仍保留荣和张和每人的手牌',()=>{
  const draw=riichiFixture();draw.game.pingju('九種九牌');assertVisible(draw);
  assert(draw.view(0).players.every(p=>!p.won));
  const g=riichiFixture();g.game._max_jushu=-1;const winner=finishRon(g);
  const hands=g.view(0).players.map(p=>p.hand.map(t=>t.code));
  for(let seat=0;seat<4;seat++)act(g,seat,'continue');
  assert.equal(g.phase,'finished');assertVisible(g);
  assert.deepEqual(g.view(3).players.map(p=>p.hand.map(t=>t.code)),hands);
  assert(g.view(3).players[winner].won);assert.equal(g.view(3).players[winner].hand.length,14);
  assertVisible(new RiichiGame({saved:g.export()}));
});

test('日麻多家荣和在后续结算中也保留先前胡家的完整手牌',()=>{
  const g=riichiFixture(),m=g.game._model;
  m.shoupai[2]=Majiang.Shoupai.fromString('m456p123s456z6662');
  const dealer=m.player_id[0],a=m.player_id[1],b=m.player_id[2];
  const discard=g.options(dealer).find(o=>o.kind==='discard'&&o.tile.startsWith('z2'));act(g,dealer,discard.id);
  act(g,a,'ron');act(g,b,'ron');
  if(g.phase==='reaction')for(const seat of [0,1,2,3])if(g.options(seat).some(o=>o.id==='pass'))act(g,seat,'pass');
  assert.equal(g.phase,'settlement');
  for(let seat=0;seat<4;seat++)act(g,seat,'continue');
  assert.equal(g.phase,'settlement');assertVisible(g);
  const players=g.view(dealer).players;
  assert.deepEqual(players.filter(p=>p.won).map(p=>p.seat).sort(),[a,b].sort());
  for(const seat of [a,b]){assert.equal(players[seat].hand.length,14);assert.equal(players[seat].hand.filter(t=>t.code==='z2').length,2);}
});

test('川麻未结束前不公开未胡玩家的手牌，局末、最终结算和恢复后均可查看',()=>{
  const g=new SichuanGame({rounds:4});assertHidden(g);
  const expected=g.players.map(p=>p.hand.map(t=>t.code).sort());g.endRound('流局',false);assertVisible(g);
  for(const p of g.view(2).players)assert.deepEqual(p.hand.map(t=>t.code).sort(),expected[p.seat]);
  assertVisible(new SichuanGame({saved:g.export()}));g.phase='finished';assertVisible(g);
});

test('国标结算公开暗杠和花牌；开始下一盘后其他人的暗牌再次隐藏',()=>{
  const g=new McrGame({rounds:4}),p=g.players[1];
  p.hand=compactCodes('m123p456s789z2').map((code,i)=>({code,id:'test-'+i}));
  p.melds=[{kind:'kong',tiles:['z7','z7','z7','z7'],concealed:true,ids:[],from:1}];p.flowers=[{code:'f1',id:'flower'}];
  assertHidden(g);assert.deepEqual(g.view(0).players[1].melds[0].tiles,['_','_','_','_']);g.endDraw();assertVisible(g);
  const v=g.view(0).players[1];assert.equal(v.hand.length,10);assert.deepEqual(v.melds[0].tiles,['z7','z7','z7','z7']);assert.deepEqual(v.flowers,['f1']);
  const restored=new McrGame({saved:g.export()});assertVisible(restored);
  for(let seat=0;seat<4;seat++)act(restored,seat,'continue');assertHidden(restored);
});
