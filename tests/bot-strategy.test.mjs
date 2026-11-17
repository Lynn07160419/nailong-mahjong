import test from 'node:test';
import assert from 'node:assert/strict';
import Majiang from '@kobalab/majiang-core';
import {compactCodes} from '../game/tiles.js';
import {chooseBotAction} from '../server/bots.mjs';
import {SichuanGame} from '../server/sichuan.mjs';
import {RiichiGame} from '../server/riichi.mjs';
const hand=text=>compactCodes(text).map((code,i)=>({code,id:`fixture-${i}`}));
function sc(text,discard,remaining=45){
  const g=new SichuanGame();g.phase='playing';g.turn=0;g.wall.length=remaining;
  g.players.forEach(p=>{p.missing='s';p.hand=hand('m124578p1245789');p.canKong=true;});
  g.players[discard?1:0].hand=hand(text);
  if(discard){g.players[0].river.push({code:discard,id:'offered',called:false});g.lastDiscard={seat:0,code:discard};g.offerResponses('discard',{code:discard,id:'offered'});}
  return {g,seat:discard?1:0};
}
function jp(text,discard){
  const g=new RiichiGame(),m=g.game._model;m.player_id=[0,1,2,3];m.lunban=0;
  m.shoupai=m.shoupai.map(()=>Majiang.Shoupai.fromString('m258p258s258z1123'));
  m.shoupai[0]=Majiang.Shoupai.fromString('m246p246s246z1234').zimo(discard);
  m.shoupai[1]=Majiang.Shoupai.fromString(text);m.shan._baopai=['s9'];
  g.game._status='zimo';g.game._reply=[];
  g.action(0,{decision:g.decisionKey,choice:`discard:${discard}_`});return {g,seat:1};
}
function decide({g,seat}){
  const view=g.view(seat),before=JSON.stringify(view),result=chooseBotAction(view,seat);
  assert(view.options.some(o=>o.id===result.choice));assert.equal(JSON.stringify(view),before);
  assert(view.players.filter(p=>p.seat!==seat&&!p.revealed).every(p=>p.hand===null));
  g.action(seat,result);return result.choice;
}
test('川麻放弃破坏五对的碰牌、破坏七对方向的暗杠',()=>{
  assert.equal(decide(sc('m1122446688p135','m1')),'pass');
  assert.match(decide(sc('m111124p22334455')),/^discard:/);
});
test('川麻会碰进有效听牌、会做有收益的杠；临近流局未听时放弃杠',()=>{
  assert.equal(decide(sc('m99234p23456889','m9')),'pong');
  assert.equal(decide(sc('m1111p1234567892')),'concealed:m1');
  assert.equal(decide(sc('m1112457p124589','m1',4)),'pass');
});
test('日麻放弃无役开门和破坏门清的杠；会碰役牌进入听牌',()=>{
  assert.equal(decide(jp('m112244p6688s135','m1')),'pass');
  assert.equal(decide(jp('m111234567p2345','m1')),'pass');
  assert.equal(decide(jp('m234p456s23889z55','z5')),'pon:z555-');
});
test('日麻 AI 完整东风场：只用私有视图，动作合法、存档恢复后继续且点数守恒',()=>{
  let g=new RiichiGame({length:'east'}),steps=0,calls=0,passes=0;
  while(g.phase!=='finished'&&steps++<3000){
    const seat=[0,1,2,3].find(s=>g.options(s).length);assert.notEqual(seat,undefined);
    const view=g.view(seat),action=chooseBotAction(view,seat);
    const option=view.options.find(o=>o.id===action.choice);assert(option);
    if(['chi','pong','kong'].includes(option.kind))calls++;
    if(option.kind==='pass')passes++;
    g.action(seat,action);
    if(steps%57===0)g=new RiichiGame({saved:g.export()});
  }
  assert.equal(g.phase,'finished');assert.equal(g.game._model.defen.reduce((a,b)=>a+b,0),100000);
  console.log(`AI match: ${steps} decisions, ${calls} calls, ${passes} passes`);
});
