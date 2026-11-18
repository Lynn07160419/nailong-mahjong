import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Majiang from '@kobalab/majiang-core';
import {RiichiGame} from '../server/riichi.mjs';
import {SichuanGame,scoreSichuan,sichuanWaits} from '../server/sichuan.mjs';
import {RoomStore} from '../server/rooms.mjs';
import {compactCodes} from '../game/tiles.js';
const hand=text=>compactCodes(text).map((code,i)=>({id:`test-${i}-${code}`,code}));
const command=(g,seat,choice,more={})=>g.action(seat,{decision:g.decisionKey,choice,...more});
function scFixture(){const g=new SichuanGame();g.phase='playing';g.turn=0;g.players.forEach(p=>{p.missing='s';p.hand=hand('m123456789p1234');p.canKong=true;p.drawnId=null;});return g;}

test('四川七对可把四张算两对；根、清一色和三番封顶',()=>{
 const r=scoreSichuan(compactCodes('m11112233445566'),[],'s');assert(r);assert(r.yaku.some(y=>y.name==='七对'));assert(r.yaku.some(y=>y.name==='根 × 1'));assert.equal(r.base,8);
 assert.equal(scoreSichuan(compactCodes('m123456789p123s11'),[],'s'),null);
 assert.equal(scoreSichuan(compactCodes('m11111234567899'),[],'s'),null);
 assert.equal(scoreSichuan(compactCodes('m123456789p12355'),[],'s').base,1);
});
test('换三张同花色验证、守恒、同时交换并保密定缺',()=>{
 const g=new SichuanGame(),before=g.players.flatMap(p=>p.hand.map(t=>t.id)).sort();
 for(let i=0;i<4;i++){
  const p=g.players[i],s=['m','p','s'].find(s=>p.hand.filter(t=>t.code[0]===s).length>=3);
  const chosen=p.hand.filter(t=>t.code[0]===s).slice(0,3).map(t=>t.id);
  assert.throws(()=>command(g,i,'exchange',{tiles:[chosen[0],chosen[0],chosen[0]]}));
  command(g,i,'exchange',{tiles:chosen});
 }
 assert.equal(g.phase,'dingque');assert.deepEqual(g.players.flatMap(p=>p.hand.map(t=>t.id)).sort(),before);
 command(g,0,'missing:m');assert.equal(g.view(1).players[0].missing,null);assert.equal(g.view(0).players[0].missing,'m');
 for(let i=1;i<4;i++)command(g,i,'missing:s');assert.equal(g.phase,'playing');
 assert.equal(g.players[g.dealer].hand.length,14);
});
test('四川强制定缺、不可吃、伪造出牌和过时操作被拒绝',()=>{
 const g=scFixture();g.players[0].hand=hand('m123456789p123s11');
 assert(g.options(0).filter(o=>o.kind==='discard').every(o=>o.tile[0]==='s'));
 assert(!g.options(0).some(o=>o.kind==='win'||o.kind==='chi'));
 assert.throws(()=>command(g,1,'discard:not-owned'));
 assert.throws(()=>g.action(0,{decision:'old',choice:g.options(0)[0].id}));
});
test('一炮多响与胡后退出后续付款',()=>{
 const g=scFixture();g.players[0].hand=hand('p5');
 g.players[1].hand=hand('m123456789p1235');g.players[2].hand=hand('m123456789p1235');
 g.players[3].hand=hand('m124578p1245789');
 command(g,0,`discard:${g.players[0].hand[0].id}`);assert.equal(g.phase,'reaction');
 command(g,1,'ron');command(g,2,'ron');
 assert.equal(g.winners.length,2);assert.equal(g.players[1].won,true);assert.equal(g.players[2].won,true);
 assert.equal(g.turn,3);assert.equal(g.scores[0],-2);assert.equal(g.scores[1],1);assert.equal(g.scores[2],1);
 const before=[...g.scores];g.payKong(3,'concealed');assert.equal(g.scores[1],before[1]);assert.equal(g.scores[2],before[2]);
});
test('加杠先抢杠；被抢时保留原碰、不付杠分',()=>{
 const g=scFixture();g.players[0].melds=[{kind:'pong',tiles:['p5','p5','p5'],from:2}];g.players[0].hand=hand('m123456789p5');
 g.players[1].hand=hand('m123456789p1235');g.players[2].hand=hand('m124578p1245789');g.players[3].hand=hand('m124578p1245789');
 command(g,0,'added:0');assert.equal(g.phase,'reaction');assert.equal(g.kongPayments.length,0);
 command(g,1,'ron');assert.equal(g.players[0].melds[0].kind,'pong');assert.equal(g.players[0].melds[0].tiles.length,3);assert.equal(g.kongPayments.length,0);assert.equal(g.winners[0].fan,1);
});
test('过手胡放弃同番后禁胡、摸牌后恢复；无补牌不能杠',()=>{
 const g=scFixture();g.players[1].hand=hand('m123456789p1235');g.players[1].passedHuFan=0;
 g.players[2].hand=hand('m124578p1255789'); // A pending pong keeps this check before the next draw.
 g.offerResponses('discard',{id:'test-p5',code:'p5'});
 assert.equal(g.phase,'reaction');
 assert(!g.options(1).some(o=>o.kind==='win'));
 g.draw(1);assert.equal(g.players[1].passedHuFan,-1);
 g.wall=[];g.turn=0;g.phase='playing';g.players[0].hand=hand('m1111p1234567891');
 assert(!g.options(0).some(o=>o.kind==='kong'));
});
test('流局查花猪、查大叫、未听退杠分；第三家胡结束不退杠',()=>{
 const g=scFixture();g.players[0].hand=hand('m124578p1245789');g.players[1].hand=hand('m123456789p1235');
 g.players[2].hand=hand('m123456789p123s1');g.players[3].won=true;
 g.payKong(0,'concealed');const record=g.kongPayments[0];g.endRound('流局',true);
 assert(record.refunded);assert(g.summary.details.some(d=>d.reason==='查花猪'));assert(g.summary.details.some(d=>d.reason==='查大叫'));
 assert.equal(g.scores.reduce((a,b)=>a+b,0),0);
 const other=scFixture();other.payKong(0,'concealed');other.endRound('三家胡牌',false);assert.equal(other.kongPayments[0].refunded,false);
});
test('听牌检查不允许第五枚牌',()=>{
 const p={hand:hand('m1111p234567899'),melds:[],missing:'s'};
 assert(!sichuanWaits(p).some(w=>w.code==='m1'));
});
test('日麻无役不可荣和、门清自摸有役、振听拒绝荣和',()=>{
 const rules=Majiang.rule({'赤牌':{m:0,p:0,s:0}}),p=Majiang.Shoupai.fromString('m123456p789s11z55');
 assert.equal(Majiang.Game.allow_hule(rules,p,'s1+',0,1,false,true),false);
 const q=Majiang.Shoupai.fromString('m123456p789s111z5');
 assert.equal(Majiang.Game.allow_hule(rules,q,'z5+',0,1,false,true),false);
 assert.equal(Majiang.Game.allow_hule(rules,q.clone().zimo('z5'),null,0,1,false),true);
 assert.equal(Majiang.Game.allow_hule(rules,q,'z5+',0,1,true,false),false);
});
test('日麻暗牌隔离、禁止越权与立直供托、重建存档保留状态',()=>{
 const g=new RiichiGame(),turn=g.game._model.player_id[g.game._model.lunban];
 for(let seat=0;seat<4;seat++){const v=g.view(seat);assert(v.players[seat].hand);for(const p of v.players)if(p.seat!==seat)assert.equal(p.hand,null);}
 assert.throws(()=>command(g,(turn+1)%4,g.options(turn)[0].id));
 const restored=new RiichiGame({saved:g.export()});assert.deepEqual(restored.view(turn),g.view(turn));
 const model=g.game._model;model.shoupai[model.lunban]=Majiang.Shoupai.fromString('m123456p123789z11');
 const riichi=g.options(turn).find(o=>o.kind==='riichi');assert(riichi);command(g,turn,riichi.id);
 for(let i=0;i<4;i++)if(g.options(i).some(o=>o.id==='pass'))command(g,i,'pass');
 assert.equal(model.defen[turn],24000);assert.equal(model.lizhibang,1);
});

test('两套规则完整对局可结束，分数守恒、状态可恢复',()=>{
 for(const [C,settings] of [[RiichiGame,{length:'east'}],[SichuanGame,{rounds:4}]]){
  let g=new C(settings),steps=0;
  while(g.phase!=='finished'&&steps++<3500){
   g.timeout();
   if(steps%47===0){const saved=g.export();g=new C({saved});}
   if(C===SichuanGame)assert.equal(g.scores.reduce((a,b)=>a+b,0),0);
  }
  assert.equal(g.phase,'finished',`${C.name} stuck after ${steps} steps`);
  if(C===RiichiGame)assert.equal(g.game._model.defen.reduce((a,b)=>a+b,0),100000);
 }
});
test('房间满员/准备/房主限制、持久化重连、全离线暂停',()=>{
 const dir=mkdtempSync(join(tmpdir(),'nai-rooms-'));let now=1000;
 try{
  const store=new RoomStore({dataDir:dir,now:()=>now});const host=store.create('甲','sichuan');const code=host.room.code;
  const joined=[host,...['乙','丙','丁'].map(n=>store.join(code,n))];
  assert.throws(()=>store.join(code,'第五人'));assert.throws(()=>store.command(code,0,{type:'start'}));
  for(let i=0;i<4;i++)store.command(code,i,{type:'ready',ready:true});
  assert.throws(()=>store.command(code,1,{type:'start'}));store.command(code,0,{type:'start'});
  assert(!JSON.stringify(store.public(host.room,1)).includes(host.token));
  for(let i=0;i<4;i++)store.disconnect(code,i);assert.equal(host.room.deadline,null);
  now+=100000;assert.equal(store.tick().length,0);
  const restored=new RoomStore({dataDir:dir,now:()=>now});const resumed=restored.resume(code,joined[1].token);assert.equal(resumed.seat,1);assert(resumed.room.deadline>now);
  assert.deepEqual(resumed.room.engine.players[1].hand,host.room.engine.players[1].hand);
  assert.throws(()=>restored.resume(code,'invalid'));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
