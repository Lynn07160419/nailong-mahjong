import test from 'node:test';
import assert from 'node:assert/strict';
import Majiang from '@kobalab/majiang-core';
import {Practice,exercises,courseChapters} from '../game/practice.js';

function completeCommon(p){
  p.select(0);assert.equal(p.done,false);assert(p.feedback);assert.equal(p.next(),false);
  p.select(1);assert.equal(p.done,true);assert(p.next());
  for(const i of [0,3,4])p.select(i);p.submit('confirm');assert.equal(p.done,false);
  p.reset();for(const i of [0,1,2])p.select(i);p.submit('confirm');assert.equal(p.done,true);assert(p.next());
  for(const i of [0,1,3])p.select(i);p.submit('confirm');assert.equal(p.stage,0);assert(!p.done);
  p.reset();for(const i of [0,1,2])p.select(i);p.submit('confirm');assert.equal(p.stage,1);assert(!p.done);
  p.select(0);p.select(2);p.submit('confirm');assert(!p.done);
  p.select(2);p.select(1);p.submit('confirm');assert(p.done);p.next();
  p.submit('three');assert(!p.done);p.submit('four');assert(p.done);p.next();
}
function completeRound(p,discard){
  assert.equal(p.lesson.id,'round');assert.equal(p.lesson.hand.length,13);
  p.submit('draw');assert.equal(p.stage,1);assert.equal(p.lesson.hand.length,14);assert(!p.done);
  p.select(0);p.submit('confirm');assert.equal(p.stage,1);
  p.select(p.lesson.hand.indexOf(discard));p.submit('confirm');assert.equal(p.stage,2);assert.equal(p.lesson.hand.length,13);
  p.submit('draw');assert.equal(p.stage,3);assert.equal(p.lesson.hand.length,14);
  p.submit('pass');assert(!p.done);p.submit('tsumo');assert(p.done);assert.equal(p.next(),false);
  assert.equal(Majiang.Util.xiangting(new Majiang.Shoupai(p.lesson.hand)),-1);
}
test('川麻课程：组牌、换牌、定缺、碰杠，到实际摸打胡牌',()=>{
  const p=new Practice();assert.equal(p.go(4),false);completeCommon(p);
  for(const i of [0,1,3])p.select(i);p.submit('confirm');assert.equal(p.done,false);
  p.select(3);p.select(2);p.submit('confirm');assert.equal(p.done,true);p.next();
  p.submit('p');assert.equal(p.done,false);p.submit('m');p.next();
  p.select(1);p.submit('confirm');assert.equal(p.done,false);p.select(0);p.submit('confirm');assert.equal(p.discarded,'m9');p.next();
  p.submit('chi');assert.equal(p.done,false);p.submit('pong');p.next();
  p.submit('pass');assert(!p.done);p.submit('kong');p.next();completeRound(p,'m9');
  assert.equal(p.completed.size,p.lessons.length);assert(!p.lesson.hand.some(c=>c[0]==='s'));
});
test('日麻课程：有役、合法弃牌立直、宝牌和振听，再独立摸打',()=>{
  const p=new Practice('riichi');completeCommon(p);
  p.submit('pong');assert(!p.done);p.submit('chi');p.next();
  p.submit('dora');assert(!p.done);p.submit('dragon');p.next();
  p.select(0);p.submit('riichi');assert.equal(p.done,false);
  p.select(13);p.submit('silent');assert.equal(p.done,false);p.submit('riichi');
  assert.equal(p.done,true);assert.equal(p.waitingTile,'东风');p.next();
  p.submit('no');assert(!p.done);p.submit('yes');p.next();
  p.submit('ron');assert(!p.done);p.submit('pass');p.next();completeRound(p,'z2');
  assert.equal(p.completed.size,p.lessons.length);
  const riichi=exercises.riichi.find(x=>x.id==='riichi');
  for(const code of riichi.eligible){const hand=[...riichi.hand];hand.splice(hand.indexOf(code),1);assert.equal(Majiang.Util.xiangting(new Majiang.Shoupai(hand)),0);}
});
test('三种玩法的课程覆盖全部练习，最后一课包含完整摸打过程',()=>{
  for(const mode of Object.keys(exercises)){
    const chapters=courseChapters(mode),p=new Practice(mode);
    assert.equal(chapters.length,3);assert.equal(chapters[0].start,0);
    for(let i=1;i<chapters.length;i++)assert.equal(chapters[i].start,chapters[i-1].end);
    assert.equal(chapters.at(-1).end,p.lessons.length);
    assert.equal(p.lessons.at(-1).id,'round');assert.equal(p.lessons.at(-1).stages.length,4);
  }
});

test('选牌练习打散答案，选牌时位置稳定，重做后重新排布',()=>{
  const shown=p=>p.tileOrder.map(i=>p.lesson.hand[i]);
  const mixed=(p,targets)=>{
    const hand=shown(p),positions=hand.flatMap((code,i)=>targets.includes(code)?[i]:[]);
    assert.deepEqual([...hand].sort(),[...p.lesson.hand].sort());
    assert(positions.at(-1)-positions[0]+1>positions.length,'答案应穿插在干扰牌之间');
  };
  for(const mode of Object.keys(exercises)){
    const p=new Practice(mode),initial=[...p.tileOrder];
    assert.notEqual(shown(p)[0],p.lesson.target);
    p.select(p.tileOrder.find(i=>p.lesson.hand[i]!==p.lesson.target));
    assert(!p.done);assert.deepEqual(p.tileOrder,initial);
    p.select(p.tileOrder.find(i=>p.lesson.hand[i]===p.lesson.target));
    assert(p.done);p.next();
    mixed(p,['m1','m2','m3']);
    for(let attempt=0;attempt<12;attempt++){
      const previous=shown(p);p.reset();mixed(p,['m1','m2','m3']);
      assert.notDeepEqual(shown(p),previous);
    }
    const order=[...p.tileOrder];
    for(const i of order.filter(i=>p.lesson.target.includes(p.lesson.hand[i])))p.select(i);
    assert.deepEqual(p.tileOrder,order);p.submit('confirm');assert(p.done);p.next();
    mixed(p,['p5']);
    for(const i of p.tileOrder.filter(i=>p.lesson.hand[i]==='p5'))p.select(i);
    p.submit('confirm');assert.equal(p.stage,1);mixed(p,['s8']);
    for(const i of p.tileOrder.filter(i=>p.lesson.hand[i]==='s8'))p.select(i);
    p.submit('confirm');assert(p.done);
  }
});

test('完整摸打练习仍按实际手牌排序，摸到的牌留在右侧',()=>{
  for(const mode of ['sichuan','riichi']){
    const p=new Practice(mode),last=p.lessons.length-1;
    for(let i=0;i<last;i++)p.completed.add(i);
    assert(p.go(last));p.submit('draw');
    assert.deepEqual(p.tileOrder,p.lesson.hand.map((_,i)=>i));
    assert.equal(p.lesson.hand[p.tileOrder.at(-1)],p.lesson.drawn);
  }
});
