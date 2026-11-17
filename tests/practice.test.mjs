import test from 'node:test';
import assert from 'node:assert/strict';
import Majiang from '@kobalab/majiang-core';
import {Practice,exercises} from '../game/practice.js';

function completeCommon(p){
  p.select(0);assert.equal(p.done,false);assert(p.feedback);assert.equal(p.next(),false);
  p.select(1);assert.equal(p.done,true);assert(p.next());
  for(const i of [0,3,4])p.select(i);p.submit('confirm');assert.equal(p.done,false);
  p.reset();for(const i of [0,1,2])p.select(i);p.submit('confirm');assert.equal(p.done,true);assert(p.next());
}
test('川麻练习必须实际选牌完成；错花色不能换牌，缺门未清不能跳过',()=>{
  const p=new Practice();assert.equal(p.go(4),false);completeCommon(p);
  for(const i of [0,1,3])p.select(i);p.submit('confirm');assert.equal(p.done,false);
  p.select(3);p.select(2);p.submit('confirm');assert.equal(p.done,true);p.next();
  p.submit('p');assert.equal(p.done,false);p.submit('m');p.next();
  p.select(1);p.submit('confirm');assert.equal(p.done,false);p.select(0);p.submit('confirm');assert.equal(p.discarded,'m9');p.next();
  p.submit('chi');assert.equal(p.done,false);p.submit('pong');p.next();p.submit('tsumo');
  assert.equal(p.completed.size,7);assert.equal(p.next(),false);
  const hand=p.lesson.hand;assert.equal(hand.length,14);assert(!hand.some(c=>c[0]==='s'));
  assert.equal(Majiang.Util.xiangting(new Majiang.Shoupai(hand)),-1);
});
test('日麻先选合法字牌才能立直；默听与错误操作不冒充完成练习',()=>{
  const p=new Practice('riichi');completeCommon(p);
  p.select(0);p.submit('riichi');assert.equal(p.done,false);
  p.select(13);p.submit('silent');assert.equal(p.done,false);p.submit('riichi');
  assert.equal(p.done,true);assert.equal(p.waitingTile,'东风');p.next();
  for(const [wrong,right] of [['pong','chi'],['dora','dragon'],['ron','pass'],['discard','tsumo']]){
    p.submit(wrong);assert.equal(p.done,false);p.submit(right);assert.equal(p.done,true);p.next();
  }
  assert.equal(p.completed.size,7);
  assert.equal(Majiang.Util.xiangting(new Majiang.Shoupai(p.lesson.hand)),-1);
  const riichi=exercises.riichi.find(x=>x.id==='riichi');
  for(const code of riichi.eligible){const hand=[...riichi.hand];hand.splice(hand.indexOf(code),1);assert.equal(Majiang.Util.xiangting(new Majiang.Shoupai(hand)),0);}
});
