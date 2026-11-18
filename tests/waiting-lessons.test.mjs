import test from 'node:test';
import assert from 'node:assert/strict';
import Majiang from '@kobalab/majiang-core';
import {Practice} from '../game/practice.js';
import {waitingExercises,waitingChapters} from '../game/waiting-lessons.js';
import {winningGroups} from '../game/hand.js';
import {scoreSichuan} from '../server/sichuan.mjs';
import {evaluateMcr,MCR_CODES} from '../server/mcr-score.mjs';
import {RIICHI_RULE} from '../server/riichi.mjs';

test('听牌选学：漏选、多选都不能过关；完成后不改变基础课程进度',()=>{
  for(const [mode,lessons] of Object.entries(waitingExercises)){
    const basic=new Practice(mode),p=new Practice(mode,lessons);
    assert(!p.go(1));
    for(const lesson of lessons){
      assert.equal(p.lesson.id,lesson.id);assert.equal(lesson.hand.length,13);assert(!p.next());
      if(lesson.kind==='waits'){
        if(lesson.answers.length>1){
          p.select(lesson.candidates.indexOf(lesson.answers[0]));p.submit('confirm');
          assert(!p.done);assert(p.feedback);assert(!p.next());p.reset();
        }
        lesson.candidates.forEach((_,i)=>p.select(i));p.submit('confirm');
        assert(!p.done);assert(!p.next());p.reset();
        lesson.answers.forEach(c=>p.select(lesson.candidates.indexOf(c)));p.submit('confirm');
      }else{
        p.submit(lesson.choices.find(([key])=>key!==lesson.answer)[0]);assert(!p.done);
        p.submit(lesson.answer);
      }
      assert(p.correct);assert(p.done);p.next();
    }
    assert.equal(p.completed.size,lessons.length);assert.equal(basic.completed.size,0);
    assert(p.go(0));assert(!p.done);assert.equal(p.previewWait,null);
  }
});

test('候选牌打散且选择时不乱跳，重做不重复排列，也不预选答案',()=>{
  const p=new Practice('sichuan',waitingExercises.sichuan);
  for(let attempt=0;attempt<12;attempt++){
    const order=[...p.answerOrder],positions=order.flatMap((idx,i)=>p.lesson.answers.includes(p.lesson.candidates[idx])?[i]:[]);
    assert.equal(p.selected.size,0);assert(positions.at(-1)-positions[0]+1>positions.length);
    p.select(order[0]);assert.deepEqual(p.answerOrder,order);
    p.previewWait='p4';p.reset();assert.equal(p.previewWait,null);assert.notDeepEqual(p.answerOrder,order);
  }
});

test('基础和多面听练习与三套实际胡牌引擎相符，答案没有遗漏',()=>{
  for(const [mode,lessons] of Object.entries(waitingExercises))for(const lesson of lessons.filter(l=>l.kind==='waits')){
    const candidates=MCR_CODES.filter(c=>lesson.hand.filter(t=>t===c).length<4&&(mode!=='sichuan'||c[0]!=='z'));
    const wins=candidates.filter(code=>{
      if(mode==='sichuan')return scoreSichuan([...lesson.hand,code],[],lesson.missing);
      if(mode==='mcr')return evaluateMcr({concealed:lesson.hand,winningTile:code,wallRemaining:30}).legal;
      return Majiang.Util.hule(new Majiang.Shoupai(lesson.hand),code+'+',Majiang.Util.hule_param({rule:RIICHI_RULE}))?.defen>0;
    });
    assert.deepEqual(wins.toSorted(),lesson.answers.toSorted(),mode+' '+lesson.id);
    assert(lesson.answers.every(code=>lesson.candidates.includes(code)));
    for(const code of lesson.answers){
      const tiles=[...lesson.hand.map((c,i)=>({code:c,id:'hand-'+i})),{code,id:'added'}],groups=winningGroups(tiles);
      assert.equal(groups.flatMap(g=>g.tiles).length,14);
      assert.equal(groups.flatMap(g=>g.tiles).filter(t=>t.id==='added').length,1);
      assert(groups.every(g=>['顺子','刻子','将牌','对子'].includes(g.kind)));
      assert.equal(groups.length,lesson.id==='wait-seven-pairs'?7:5);
    }
  }
});

test('听牌选学从初级到进阶再到高级；多面听候选不把答案摆成一块',()=>{
  for(const [mode,lessons] of Object.entries(waitingExercises)){
    const p=new Practice(mode,lessons),chapters=waitingChapters(mode),chapter=chapters[1];
    assert.equal(chapters.length,3);assert.equal(chapters[0].start,0);assert.equal(chapters.at(-1).end,lessons.length);
    assert.equal(chapters[0].end,chapters[1].start);assert.equal(chapters[1].end,chapters[2].start);
    assert(!p.go(chapter.start));
    for(let i=0;i<chapter.start;i++)p.completed.add(i);
    assert(p.go(chapter.start));
    for(const count of [3,4,5,5]){
      const lesson=p.lesson,order=[...p.answerOrder],positions=order.flatMap((idx,i)=>lesson.answers.includes(lesson.candidates[idx])?[i]:[]);
      assert.equal(lesson.answers.length,count);assert(positions.at(-1)-positions[0]+1>count);
      assert.equal(Object.keys(lesson.explanations).length,count);
      lesson.answers.forEach(c=>p.select(lesson.candidates.indexOf(c)));p.submit('confirm');assert(p.done);
      assert(p.next());
    }
    assert.equal(p.completed.size,chapter.start+4);
    assert(p.go(chapter.start));assert(!p.done);
  }
});

test('未听牌、缺门未清与国标不够八分，不误教成已经能胡',()=>{
  const notReady=waitingExercises.riichi.find(l=>l.id==='wait-not-ready');
  assert(Majiang.Util.xiangting(new Majiang.Shoupai(notReady.hand))>0);
  const missing=waitingExercises.sichuan.at(-1);
  for(const code of ['p1','p4'])assert(!scoreSichuan([...missing.hand,code],[],missing.missing));
  const mcr=waitingExercises.mcr.at(-1);
  for(const winningTile of ['s3','s6'])for(const selfDraw of [false,true]){
    const score=evaluateMcr({concealed:mcr.hand,winningTile,selfDraw,wallRemaining:30});
    assert(score.complete);assert(!score.legal);assert(score.qualifyingPoints<8);
  }
});
