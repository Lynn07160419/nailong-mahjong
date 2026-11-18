import test from 'node:test';
import assert from 'node:assert/strict';
import Majiang from '@kobalab/majiang-core';
import {Practice} from '../game/practice.js';
import {scoringExercises} from '../game/scoring-lessons.js';
import {scoreSichuan} from '../server/sichuan.mjs';
import {mcrPayments} from '../server/mcr-score.mjs';
import {RIICHI_RULE} from '../server/riichi.mjs';
import {compactCodes} from '../game/tiles.js';

const answer=(mode,id)=>scoringExercises[mode].find(lesson=>lesson.id===id).answer;

test('算分可直接选学；答错不能前进，完成后不改变基础课进度',()=>{
  for(const [mode,lessons] of Object.entries(scoringExercises)){
    const basic=new Practice(mode),elective=new Practice(mode,lessons);
    assert(elective.go(0));
    for(let step=0;step<lessons.length;step++){
      const lesson=elective.lesson;
      assert.equal(elective.step,step);assert.equal(elective.next(),false);
      elective.submit(lesson.choices.find(([value])=>value!==lesson.answer)[0]);
      assert(!elective.done);assert(elective.feedback);assert.equal(elective.next(),false);
      elective.submit(lesson.answer);assert(elective.done);assert(elective.correct);
      assert.equal(elective.next(),step<lessons.length-1);
    }
    assert.equal(elective.completed.size,lessons.length);
    assert.equal(basic.step,0);assert.equal(basic.completed.size,0);assert(!basic.done);
    assert(elective.go(0));assert(!elective.done);assert.equal(elective.completed.size,lessons.length);
  }
});

test('川麻算分示例与实际计分一致',()=>{
  const hand=compactCodes('m111p22233355'),melds=[{tiles:compactCodes('p8888')}];
  const ron=scoreSichuan(hand,melds,'s'),tsumo=scoreSichuan(hand,melds,'s',{selfDraw:true});
  assert.equal(answer('sichuan','fan'),String(ron.fan));
  assert.equal(answer('sichuan','base'),String(ron.payment));
  assert.equal(answer('sichuan','self-draw'),String(tsumo.payment*2));
});

test('日麻选学的番、符、庄闲支付和本场示例与引擎一致',()=>{
  const hand=Majiang.Shoupai.fromString('m999p123s34567z55');
  const score=(selfDraw,extra={})=>Majiang.Util.hule(selfDraw?hand.clone().zimo('s8'):hand,selfDraw?null:'s8+',Majiang.Util.hule_param({rule:RIICHI_RULE,lizhi:1,yifa:!selfDraw,baopai:['p9'],...extra}));
  const ron=score(false),tsumo=score(true),bonus=score(false,{changbang:2,lizhibang:1});
  assert.equal(ron.fanshu,3);assert.equal(answer('riichi','fu'),String(ron.fu));
  assert.equal(answer('riichi','ron'),String(ron.defen));
  assert.equal(answer('riichi','tsumo'),`${-tsumo.fenpei[0]}-${-tsumo.fenpei[2]}`);
  assert.equal(answer('riichi','bonus'),String(bonus.fenpei[1]));
  assert.equal(answer('riichi','han'),String(score(true,{baopai:['z7']}).fanshu));
});

test('国标自摸和点和示例与实际支付一致',()=>{
  const total=Number(answer('mcr','flowers'));
  assert.equal(answer('mcr','self-draw'),String(mcrPayments(0,null,total).reduce((sum,p)=>sum+p.amount,0)));
  assert.equal(answer('mcr','discard'),String(mcrPayments(0,1,total).reduce((sum,p)=>sum+p.amount,0)));
});
