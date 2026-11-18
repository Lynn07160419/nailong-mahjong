import test from 'node:test';
import assert from 'node:assert/strict';
import {SichuanGame} from '../server/sichuan.mjs';
import {compactCodes} from '../game/tiles.js';
import {createHandEvaluator} from '../server/bots.mjs';

const act=(g,seat,choice)=>g.action(seat,{decision:g.decisionKey,choice});
function fixture({winners=[2],selfDraw=false,robKong=false}={}){
  const g=new SichuanGame();let id=0;
  const hand=text=>compactCodes(text).map(code=>({code,id:`privacy-${id++}`}));
  g.phase='playing';g.turn=0;g.history=[];g.scores=[10,20,30,40];g.roundStart=[...g.scores];
  g.players.forEach(p=>{p.hand=hand('m124789p124789s1');p.missing='s';p.melds=[];p.drawnId=null;p.kongChain=[];});
  g.players[0].hand=hand('m114478p22356899');
  for(const seat of winners)g.players[seat].hand=hand('m123456789p1235');
  if(selfDraw){g.players[0].hand=hand('m123456789p12355');g.players[0].drawnId=g.players[0].hand.at(-1).id;}
  if(robKong){g.players[0].hand=hand('m123456789p5');g.players[0].melds=[{kind:'pong',tiles:['p5','p5','p5'],from:1}];g.players[0].canKong=true;}
  g.wall=hand('m6789');return g;
}
function ron(g,seats=[2]){
  act(g,0,`discard:${g.players[0].hand.find(t=>t.code==='p5').id}`);
  for(const seat of seats)act(g,seat,'ron');
}
function assertPrivate(g){
  for(let viewer=0;viewer<4;viewer++){
    const v=g.view(viewer);assert.equal(v.summary,null);
    for(const p of v.players)if(p.seat!==viewer){assert.equal(p.hand,null);assert.equal(p.revealed,false);assert.deepEqual(p.winYaku,[]);}
    assert(v.history.filter(h=>['胡','自摸'].includes(h.call)).every(h=>['胡牌','自摸'].includes(h.text)));
    assert(v.payments.every(p=>!['win'].includes(p.kind)&&!p.reason.startsWith('点炮，')&&!p.reason.startsWith('自摸，')));
  }
}
const balances=g=>g.view(0).players.map(p=>p.score);

test('川麻先胡仍扣牌，只公开点炮胡的那张牌；胡牌分和番型等局末再显示',()=>{
  const g=fixture();ron(g);assertPrivate(g);
  assert.deepEqual(balances(g),[10,20,30,40]);assert.equal(g.view(1).players[2].winningTile.code,'p5');
  assert.equal(g.view(2).players[2].hand.length,14);assert(g.view(2).players[2].winYaku.length);
  assert.equal(g.players[2].won,true);assert.equal(g.turn,3);
  const stored=g.export();for(let viewer=0;viewer<4;viewer++)g.view(viewer);assert.deepEqual(g.export(),stored);
  g.endRound('本局结束',false);
  for(let viewer=0;viewer<4;viewer++){
    const v=g.view(viewer);assert(v.players.every(p=>p.revealed&&p.hand));assert(v.players[2].winYaku.length);
    assert.deepEqual(v.players.map(p=>p.score),[9,20,31,40]);assert.equal(v.summary.details.filter(p=>p.kind==='win').length,1);
  }
  assert.deepEqual(g.summary.deltas,[-1,0,1,0]);
});

test('川麻自摸不公开手牌或自摸张，结算时按胡牌当时的未胡者付款',()=>{
  const g=fixture({selfDraw:true});act(g,0,'tsumo');assertPrivate(g);
  assert.equal(g.view(1).players[0].winningTile,null);assert.deepEqual(balances(g),[10,20,30,40]);
  g.payKong(1,'concealed');assert.deepEqual(balances(g),[10,24,28,38]);
  g.players[2].won=true;g.endRound('本局结束',false);
  assert.deepEqual(balances(g),[16,22,26,36]);assert.equal(g.view(1).payments.filter(p=>p.kind==='win').length,3);
  assert.equal(g.scores.reduce((a,b)=>a+b),100);
});

test('川麻一炮双响只在结算公布两笔胡牌分，机器人不会重复计算同一张胡牌张',()=>{
  const g=fixture({winners:[1,2]});ron(g,[2,1]);assertPrivate(g);assert.deepEqual(balances(g),[10,20,30,40]);
  const v=g.view(3),single=structuredClone(v);single.players[2].winningTile=null;
  assert.deepEqual(v.players[1].winningTile,v.players[2].winningTile);
  const hand=compactCodes('m123456789p1235');
  assert.deepEqual(createHandEvaluator(v,v.players[3])(hand),createHandEvaluator(single,single.players[3])(hand));
  g.endRound('本局结束',false);assert.deepEqual(balances(g),[8,21,31,40]);
  assert.equal(g.summary.details.filter(p=>p.kind==='win').length,2);
});

test('川麻抢杠胡同样保密手牌和番数，原先碰出的牌仍然公开',()=>{
  const g=fixture({robKong:true});act(g,0,'added:0');act(g,2,'ron');assertPrivate(g);
  const v=g.view(1);assert.equal(v.players[2].winningTile.code,'p5');assert.deepEqual(v.players[0].melds[0].tiles,['p5','p5','p5']);
  assert.deepEqual(balances(g),[10,20,30,40]);g.endRound('本局结束',false);assert.deepEqual(balances(g),[8,20,32,40]);
});

test('川麻杠分仍即时显示，胡牌账目经过恢复及流局退杠后只结算一次',()=>{
  let g=fixture();g.payKong(1,'concealed');assert.deepEqual(balances(g),[8,26,28,38]);
  ron(g);const saved=g.export();g=new SichuanGame({saved});assertPrivate(g);assert.deepEqual(balances(g),[8,26,28,38]);
  g.endRound('牌墙已摸完',true);assert(g.kongPayments[0].refunded);
  const end=balances(g);assert.equal(end.reduce((a,b)=>a+b),100);assert.equal(g.summary.details.filter(p=>p.kind==='win').length,1);
  g=new SichuanGame({saved:g.export()});assert.deepEqual(balances(g),end);
  for(let seat=0;seat<4;seat++)act(g,seat,'continue');assert.deepEqual(balances(g),end);assert.deepEqual(g.view(0).payments,[]);
});

test('川麻旧存档未标记的胡牌账目也延后公开，刷新不重算，历史不泄露番数',()=>{
  const g=fixture();ron(g);const saved=g.export();
  for(const p of saved.payments)delete p.kind;
  saved.history=saved.history.map(h=>h.call==='胡'?{...h,text:'胡牌，0 番，收入 1 分'}:h);
  const restored=new SichuanGame({saved});assertPrivate(restored);assert.deepEqual(balances(restored),[10,20,30,40]);
  restored.endRound('本局结束',false);assert.deepEqual(balances(restored),[9,20,31,40]);assert.equal(restored.summary.details.length,1);
});
