import test from 'node:test';
import assert from 'node:assert/strict';
import Majiang from '@kobalab/majiang-core';
import {RandomWaitingPractice,waitingLevels,waitOptions} from '../game/random-waits.js';
import {WAIT_CODES,structuralWaits,winningCodeGroups,waitingGroupVariants} from '../game/waiting-solver.js';
import {waitingShapes} from '../game/waiting-shapes.js';
import {scoreSichuan} from '../server/sichuan.mjs';
import {evaluateMcr} from '../server/mcr-score.mjs';
import {RIICHI_RULE} from '../server/riichi.mjs';

const seeded=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
function engineWaits(lesson,mode){
  return WAIT_CODES.filter(c=>lesson.hand.filter(t=>t===c).length<4&&(mode!=='sichuan'||c[0]!=='z')).filter(code=>{
    if(mode==='sichuan')return scoreSichuan([...lesson.hand,code],[],lesson.missing);
    if(mode==='mcr')return evaluateMcr({concealed:lesson.hand,winningTile:code,wallRemaining:30}).legal;
    const hand=new Majiang.Shoupai(lesson.hand);hand.zimo(code);
    return Majiang.Util.hule(hand,null,Majiang.Util.hule_param({rule:RIICHI_RULE}))?.defen>0;
  });
}
function checkGroups(lesson,mode){
  for(const code of lesson.answers){
    const tiles=[...lesson.hand.map((code,i)=>({code,id:String(i)})),{code,id:'waiting-answer'}];
    const variants=waitingGroupVariants(tiles,waitOptions(mode)),seen=new Set();
    assert(variants.length);
    for(const groups of variants){
      assert.deepEqual(groups.flatMap(g=>g.tiles).map(t=>t.id).sort(),tiles.map(t=>t.id).sort());
      const key=groups.map(g=>g.tiles.map(t=>t.code+(t.id==='waiting-answer'?'*':'')).join('')).sort().join('|');
      assert(!seen.has(key),key);seen.add(key);
      const special=groups.some(g=>g.kind==='幺九牌');
      if(!special){
        assert([5,7].includes(groups.length));
        for(const g of groups){const codes=g.tiles.map(t=>t.code);
          if(g.kind==='顺子')assert.deepEqual(codes,[0,1,2].map(d=>codes[0][0]+(Number(codes[0][1])+d)));
          else assert.equal(new Set(codes).size,1);
        }
      }
    }
  }
}

test('随机听牌按三级持续换牌，与三套实际胡牌引擎逐张核对',()=>{
  for(const mode of ['sichuan','riichi','mcr'])for(const level of Object.keys(waitingLevels)){
    const p=new RandomWaitingPractice(mode,{rng:seeded(9876)});p.setLevel(level);
    const seen=new Set(),cores=new Set();
    for(let i=0;i<35;i++){
      const lesson=p.lesson;assert.equal(lesson.hand.length,13);
      assert(!seen.has(lesson.signature));seen.add(lesson.signature);cores.add(lesson.core.slice(1));
      assert(lesson.answers.length>=waitingLevels[level].min&&lesson.answers.length<=waitingLevels[level].max);
      assert.deepEqual(lesson.answers,engineWaits(lesson,mode),mode+' '+lesson.signature);
      assert(lesson.answers.every(c=>lesson.candidates.includes(c)));
      checkGroups(lesson,mode);p.next();
    }
    assert(cores.size>=20,mode+' '+level+' should change the shape, not just its suit');
  }
});

test('五至九面听每一种都可单独出题，十三面按玩法开放',()=>{
  for(const mode of ['sichuan','riichi','mcr']){
    const p=new RandomWaitingPractice(mode,{rng:seeded(712)});
    for(const n of [5,6,7,8,9]){
      p.challenge(n);const first=p.lesson.signature;
      assert.equal(p.lesson.answers.length,n);assert.deepEqual(p.lesson.answers,engineWaits(p.lesson,mode));checkGroups(p.lesson,mode);
      p.next();assert.equal(p.lesson.answers.length,n);assert.notEqual(p.lesson.signature,first);
    }
    const previous=p.lesson;p.challenge(13);
    if(mode==='sichuan'){assert.equal(p.lesson,previous);continue;}
    assert.equal(p.lesson.answers.length,13);assert.equal(p.lesson.candidates.length,34);
    assert.deepEqual(p.lesson.answers,engineWaits(p.lesson,mode));checkGroups(p.lesson,mode);
    p.next();assert.notEqual(p.lesson.special,'orphans');assert.equal(p.selected.size,0);
  }
});

test('答案漏选或多选不能算对，揭晓、拆法切换和换题互不串状态',()=>{
  const p=new RandomWaitingPractice('riichi',{rng:seeded(99)});p.challenge(6);
  p.reveal();assert(!p.done);
  const order=[...p.answerOrder],first=p.lesson.answers[0];p.select(p.lesson.candidates.indexOf(first));p.submit();
  assert(!p.done);assert(p.attempted);assert.match(p.feedback,/漏/);assert.deepEqual(p.answerOrder,order);
  p.reveal();assert(p.done);assert(!p.correct);assert.equal(p.solved,0);
  p.preview(p.lesson.answers.at(-1));assert.equal(p.variantIndex,0);p.changeVariant(1);assert(p.variantIndex<p.variants.length);
  p.next();assert(!p.done);assert.equal(p.previewWait,null);assert.equal(p.variantIndex,0);assert.equal(p.selected.size,0);assert.equal(p.feedback,'');
  p.lesson.answers.forEach(c=>p.select(p.lesson.candidates.indexOf(c)));p.submit();assert(p.correct);assert.equal(p.solved,1);p.submit();assert.equal(p.solved,1);
  p.next();p.lesson.candidates.forEach((_,i)=>p.select(i));p.submit();assert(!p.done);assert.match(p.feedback,/不能胡/);
  p.setLevel('beginner');assert.equal(p.targetWaits,null);assert(p.lesson.answers.length<=2);
});

test('拆法枚举兼顾顺刻转换、和牌张位置、七对与十三幺，排除第五张',()=>{
  const codes=[...'11122233344455'].map(n=>'m'+n);
  const groups=winningCodeGroups(codes);assert(groups.length>1);
  assert(groups.some(g=>g.filter(x=>x[0]===x[1]&&x.length===3).length===4));
  assert(groups.some(g=>g.some(x=>x.length===3&&x[0]!==x[1])));
  const quads=[...'11112233445566'].map(n=>'m'+n);
  assert(winningCodeGroups(quads,{quadPairs:true}).some(g=>g.length===7));
  assert(!winningCodeGroups(quads,{quadPairs:false}).some(g=>g.length===7));
  assert.equal(winningCodeGroups([...Array(5).fill('m1'),...Array(9).fill('p2')]).length,0);
  const hand=[...'1111222333444'].map(n=>'m'+n);assert(!structuralWaits(hand).includes('m1'));
});

test('随机源固定也不会卡死或连续出同一手；题型库覆盖五到九面',()=>{
  for(const mode of ['sichuan','riichi','mcr']){
    const p=new RandomWaitingPractice(mode,{rng:()=>0});
    for(const level of Object.keys(waitingLevels)){
      p.setLevel(level);for(let i=0;i<24;i++){const old=p.lesson.signature;p.next();assert.notEqual(p.lesson.signature,old);}
    }
    p.challenge(9);for(let i=0;i<8;i++){const old=p.lesson.signature;p.next();assert.notEqual(p.lesson.signature,old);assert.equal(p.lesson.answers.length,9);}
  }
  assert.deepEqual(Object.keys(waitingShapes.advanced),['5','6','7','8','9']);
  assert(Object.values(waitingShapes.advanced).flat().length>1800);
});
