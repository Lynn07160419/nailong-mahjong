import test from 'node:test';
import assert from 'node:assert/strict';
import {SichuanGame} from '../server/sichuan.mjs';
import {compactCodes} from '../game/tiles.js';

const act=(g,seat,choice)=>g.action(seat,{decision:g.decisionKey,choice});
function fixture({from=0,winners=[2],alreadyWon=[],selfDraw=false,robKong=false}={}){
  const g=new SichuanGame();
  let id=0;
  const hand=text=>compactCodes(text).map(code=>({code,id:`turn-${id++}`}));
  g.phase='playing';g.turn=from;g.winners=alreadyWon.map(seat=>({seat}));
  g.players.forEach(p=>{
    p.hand=hand('m124789p124789s1');p.missing='s';p.won=alreadyWon.includes(p.seat);
    p.drawnId=null;p.canKong=true;p.kongChain=[];p.melds=[];
  });
  for(const seat of winners)g.players[seat].hand=hand('m123456789p1235');
  if(selfDraw)g.players[from].hand=hand('m123456789p12355');
  else if(robKong){
    g.players[from].hand=hand('m123456789p5');
    g.players[from].melds=[{kind:'pong',tiles:['p5','p5','p5'],from:(from+1)%4}];
  }else g.players[from].hand=hand('m114478p22356899');
  g.wall=hand('m678');
  return g;
}
function discard(g){const p=g.players[g.turn],tile=p.hand.find(t=>t.code==='p5');act(g,g.turn,`discard:${tile.id}`);}
function assertDraw(g,seat,tile,counts){
  assert.equal(g.phase,'playing');assert.equal(g.turn,seat);
  assert.equal(g.players[seat].drawnId,tile.id);
  assert.equal(g.wall.length,2);
  assert.deepEqual(g.players.map(p=>p.hand.length),counts);
  for(let viewer=0;viewer<4;viewer++){
    assert.equal(g.view(viewer).turn,seat);
    if(viewer!==seat)assert.equal(g.options(viewer).length,0);
  }
}

test('川麻单家点炮胡：四个方位均从胡牌者的下家摸牌，不从点炮者接着轮',()=>{
  for(let from=0;from<4;from++)for(let offset=1;offset<4;offset++){
    const winner=(from+offset)%4,next=(winner+1)%4,g=fixture({from,winners:[winner]});
    discard(g);const tile=g.wall.at(-1),counts=g.players.map(p=>p.hand.length);
    counts[winner]++;counts[next]++;act(g,winner,'ron');assertDraw(g,next,tile,counts);
    assert.equal(g.players[winner].won,true);
  }
});

test('川麻胡家下家已胡时跳过它；恢复待响应存档后也遵循相同顺序',()=>{
  let g=fixture({from:0,winners:[2],alreadyWon:[3]});discard(g);
  g=new SichuanGame({saved:g.export()});const tile=g.wall.at(-1);
  act(g,2,'ron');assertDraw(g,0,tile,[14,13,14,13]);
  assert.equal(g.players[3].drawnId,null);
  assert.deepEqual(new SichuanGame({saved:g.export()}).view(0),g.view(0));
});

test('川麻自摸从胡家下家继续，跳过已经胡牌的人',()=>{
  for(let from=0;from<4;from++){
    const next=(from+1)%4,g=fixture({from,winners:[from],selfDraw:true}),tile=g.wall.at(-1);
    const counts=g.players.map(p=>p.hand.length);counts[next]++;
    act(g,from,'tsumo');assertDraw(g,next,tile,counts);
  }
  const g=fixture({from:2,winners:[2],alreadyWon:[3],selfDraw:true}),tile=g.wall.at(-1);
  act(g,2,'tsumo');assertDraw(g,0,tile,[14,13,14,13]);
});

test('川麻抢杠胡由胡家下家摸牌，加杠者不补牌',()=>{
  for(const alreadyWon of [[],[3]]){
    const g=fixture({from:0,winners:[2],alreadyWon,robKong:true}),tile=g.wall.at(-1);
    act(g,0,'added:0');act(g,2,'ron');
    assertDraw(g,alreadyWon.length?0:3,tile,alreadyWon.length?[10,13,14,13]:[9,13,14,14]);
    assert.equal(g.players[0].melds[0].kind,'pong');assert.equal(g.kongPayments.length,0);
  }
});

test('川麻一炮双响按行牌方向最后一位胡家的下家继续，与点击先后无关',()=>{
  for(const [from,winners,next] of [[0,[1,3],0],[2,[3,1],2],[0,[1,2],3]]){
    for(const replies of [winners,[...winners].reverse()]){
      const g=fixture({from,winners});discard(g);const tile=g.wall.at(-1),counts=g.players.map(p=>p.hand.length);
      for(const seat of winners)counts[seat]++;counts[next]++;
      for(const seat of replies)act(g,seat,'ron');
      assertDraw(g,next,tile,counts);assert.deepEqual(g.winners.map(w=>w.seat),winners);
    }
  }
});

test('川麻第三家胡或牌墙已空，直接结算，不多摸一张',()=>{
  const g=fixture({from:0,winners:[2],alreadyWon:[1,3]});discard(g);
  const wall=g.wall.map(t=>t.id);act(g,2,'ron');
  assert.equal(g.phase,'settlement');assert.deepEqual(g.wall.map(t=>t.id),wall);
  const exhausted=fixture();exhausted.wall=[];discard(exhausted);act(exhausted,2,'ron');
  assert.equal(exhausted.phase,'settlement');assert.equal(exhausted.wall.length,0);
});

test('川麻超时自动胡同样从胡家下家摸牌；选择过则沿原出牌顺序',()=>{
  const g=fixture();discard(g);g.timeout();assert.equal(g.players[2].won,true);assert.equal(g.turn,3);
  const passed=fixture();discard(passed);act(passed,2,'pass');assert.equal(passed.turn,1);assert.equal(passed.players[2].won,false);
});
