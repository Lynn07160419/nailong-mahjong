import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {RoomStore} from '../server/rooms.mjs';
import {SichuanGame} from '../server/sichuan.mjs';
import {compactCodes,WINDS} from '../game/tiles.js';
import {analyzeDecision,recordDecision,syncRoundReview,adviceFor} from '../server/coach.mjs';
import {defenseContext} from '../server/bot-evaluation.mjs';
const hand=text=>compactCodes(text).map((code,i)=>({code,id:`tile-${i}`}));
function setup(g=new SichuanGame()){
  g.phase='playing';g.turn=0;g.wall.length=40;g.players.forEach(p=>p.missing='s');g.players[0].hand=hand('m124578p11223349');return g;
}
const discard=(v,code)=>v.options.find(o=>o.kind==='discard'&&o.tile.slice(0,2)===code).id;
function publicScenario(mode='riichi',codes='m124578p124578z12'){
  return {mode,phase:'playing',remaining:30,dora:[],round:'东 1 局',roundWind:0,
    players:WINDS.map((wind,seat)=>({seat,wind,hand:seat===0?hand(codes):null,melds:[],river:[],flowers:[],missing:mode==='sichuan'?'s':null,riichi:false})),
    options:[...new Set(compactCodes(codes))].map(code=>({id:'discard:'+code,kind:'discard',tile:code}))};
}
const melds=(...groups)=>groups.map(group=>({tiles:compactCodes(group)}));
const river=(...codes)=>codes.map(code=>({code}));

test('按当时手牌指出具体选择：先打孤立九筒，保留一二万搭配；不改输入',()=>{
  const v=setup().view(0),before=JSON.stringify(v),result=analyzeDecision(v,0,discard(v,'m1'));
  assert.equal(result.tip.id,'keep-connected');assert.equal(result.tip.evidence.played,'m1');assert.equal(result.tip.evidence.suggested,'p9');
  assert.match(result.tip.text,/第 1 次/);assert.match(result.tip.text,/一万/);assert.match(result.tip.text,/九筒/);assert.match(result.tip.text,/二万/);
  assert.equal(JSON.stringify(v),before);
  assert.equal(analyzeDecision(v,0,discard(v,'p9')).tip.id,'keep-good-choice');
});

test('不把强制打缺门、立直后摸切当失误；错误选项不进入复盘',()=>{
  const v=setup().view(0);v.players[0].missing='m';assert.equal(analyzeDecision(v,0,discard(v,'m1')).tip,null);
  v.players[0].missing='s';v.players[0].riichi=true;assert.equal(analyzeDecision(v,0,discard(v,'m1')).tip,null);
  assert.equal(analyzeDecision(v,0,'forged'),null);
});

test('防守建议只针对已公开立直的一家，不将安全牌说成对所有人都安全',()=>{
  const codes=compactCodes('m124578p124578z12');
  const v={mode:'riichi',phase:'playing',remaining:30,dora:[],round:'东 1 局',players:WINDS.map((wind,seat)=>({seat,wind,hand:seat===0?hand('m124578p124578z12'):null,melds:[],river:seat===1?[{code:'z1'}]:[],riichi:seat===1})),options:codes.map(c=>({id:'discard:'+c,kind:'discard',tile:c}))};
  const result=analyzeDecision(v,0,'discard:m1');assert.equal(result.tip.id,'defend-riichi');assert.equal(result.tip.evidence.suggested,'z1');assert.match(result.tip.text,/南家已经立直/);assert.match(result.tip.text,/防住这一家/);
});

test('川麻结合定缺与亮出的三组牌，指出对这一家安全的实际替代牌',()=>{
  const v=publicScenario('sichuan','m124578p12457899'),p=v.players[1];p.missing='p';p.melds=melds('m333','m666','m999');
  const before=JSON.stringify(v),result=analyzeDecision(v,0,'discard:m5');
  assert.equal(result.tip.id,'defend-missing');assert(result.tip.evidence.suggested.startsWith('p'));
  assert.match(result.tip.text,/定缺筒/);assert.match(result.tip.text,/先防住这一家/);assert.equal(JSON.stringify(v),before);
});

test('日麻未立直与国标同样会提醒防守，依据公开副露和见过的字牌',()=>{
  for(const mode of ['riichi','mcr']){
    const v=publicScenario(mode);v.players[1].melds=melds('m333','p333','s333');v.players[1].river=river('z1','z1');
    const result=analyzeDecision(v,0,'discard:m5');
    assert.equal(result.tip.id,'defend-open');assert.equal(result.tip.evidence.suggested,'z1');
    assert.match(result.tip.text,/可能快听牌/);assert.match(result.tip.text,/3 张东风/);assert.doesNotMatch(result.tip.text,/已经听牌|绝对安全/);
  }
});

test('同一花色的公开副露与牌尾危险，分别给出有依据的提醒',()=>{
  const v=publicScenario(),p=v.players[1];p.melds=melds('m333','m666');p.river=river('p3','p6','s4');
  const flush=analyzeDecision(v,0,'discard:m5').tip;
  assert.equal(flush.id,'defend-flush');assert.match(flush.text,/可能在做清一色/);assert.notEqual(flush.evidence.suggested[0],'m');
  p.melds=[];p.river=river('z1','z1','s1','s2','s3','s4');v.remaining=8;
  const late=analyzeDecision(v,0,'discard:m5').tip;
  assert.equal(late.id,'defend-late');assert.match(late.text,/只剩 8 张/);assert.equal(late.evidence.suggested,'z1');
});

test('安全依据不跨规则套用，四张数牌露面也不能排除被吃成顺子胡牌',()=>{
  const v=publicScenario();v.players[1].riichi=true;v.players[1].river=river('p1');
  let risk=defenseContext(v,0),other=risk.opponents[0];assert.equal(risk.against(other,'p1'),0);
  v.players[1].riichi=false;v.players[1].melds=melds('m333','p333','s333');
  risk=defenseContext(v,0);assert(risk.against(risk.opponents[0],'p1')>0);
  v.mode='mcr';v.players[1].riichi=true;v.players[1].missing='p';
  risk=defenseContext(v,0);assert(risk.against(risk.opponents[0],'p1')>0);
  v.players[1].river=river('m5','m5','m5');
  risk=defenseContext(v,0);assert.equal(risk.seen.m5,4);assert(risk.total('m5')>0);
  v.players[1].won=true;assert.equal(defenseContext(v,0).total('m5'),0);
});

test('被碰的河牌不重复计算，看不到的手牌与暗杠不参与风险判断',()=>{
  const v=publicScenario();v.players[1].melds=melds('p333');v.players[2].river=[{code:'p3',called:true}];
  v.players[2].melds=[{tiles:['_','_','_','_'],concealed:true}];
  const original=defenseContext(v,0);assert.equal(original.table.p3,3);assert.equal(original.seen._,undefined);
  v.players[1].hand=hand('m1234567');assert.equal(defenseContext(v,0).total('m5'),original.total('m5'));
});

test('不为了防守拆掉已经能保住的听牌，也不把另一家的明显危险牌当替代',()=>{
  const ready=publicScenario('riichi','m111444777p2355z1');ready.players[1].riichi=true;ready.players[1].river=river('m1');
  assert(!analyzeDecision(ready,0,'discard:z1').tip?.id.startsWith('defend-'));
  const v=publicScenario();v.players[1].riichi=true;v.players[1].river=river('z1');
  v.players[2].riichi=true;v.players[2].river=river('m1');
  const result=analyzeDecision(v,0,'discard:m1');
  assert(!result.tip?.id.startsWith('defend-'));
});

test('每局只留一条有依据的建议，托管操作不会冒充玩家表现',()=>{
  const room={engine:setup()},review=syncRoundReview(room),v=room.engine.view(0);
  recordDecision(review,0,analyzeDecision(v,0,discard(v,'p9')));recordDecision(review,0,analyzeDecision(v,0,discard(v,'m1')));
  assert.equal(review.seats[0].discards,2);assert.equal(review.seats[0].tip.id,'keep-connected');
  assert.equal(adviceFor(room,1).title,'下局试试先找孤张');assert.doesNotMatch(adviceFor(room,1).text,/你第 \d+ 次/);
  room.engine.startRound();syncRoundReview(room);assert.equal(room.review.seats[0].discards,0);assert.equal(room.review.seats[0].tip,null);
});

test('只有结算才向本人返回建议，其他玩家看不到；重连保留，下一局清空',()=>{
  const dir=mkdtempSync(join(tmpdir(),'nai-coach-'));let store=new RoomStore({dataDir:dir});
  try{
    const host=store.create('复盘玩家','sichuan'),room=host.room;store.join(room.code,'其他玩家');store.command(room.code,1,{type:'ready',ready:true});store.command(room.code,0,{type:'start'});
    setup(room.engine);store.mark(room);const v=room.engine.view(0),choice=discard(v,'m1');
    assert.equal(store.public(room,0).game.advice,undefined);
    assert.throws(()=>store.command(room.code,0,{type:'action',decision:'stale',choice}));assert.equal(room.review.seats[0].discards,0);
    store.command(room.code,0,{type:'action',decision:v.decision,choice});assert.equal(room.review.seats[0].discards,1);
    room.engine.endRound('测试流局',false);store.mark(room);
    const tip=store.public(room,0).game.advice;assert.match(tip.text,/九筒还单着/);
    assert(!JSON.stringify(store.public(room,1).game.advice).includes('九筒'));assert.equal(store.public(room,0).review,undefined);
    store.close();store=new RoomStore({dataDir:dir});const resumed=store.resume(room.code,host.token).room;
    assert.deepEqual(store.public(resumed,0).game.advice,tip);
    resumed.engine.startRound();store.mark(resumed);assert.equal(resumed.review.seats[0].tip,null);assert.equal(store.public(resumed,0).game.advice,undefined);
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
