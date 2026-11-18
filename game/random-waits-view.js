import {tileImage,tileName} from './tiles.js';
import {waitingLevels} from './random-waits.js';

export function randomWaitingContent(p){
  const lesson=p.lesson,orphans=lesson.special==='orphans';
  const title=orphans?'十三幺，能听哪几种？':p.targetWaits?`${p.targetWaits} 面听，找齐了吗？`:lesson.title;
  const instructions=p.level==='beginner'?'先找已经成组的牌，再看剩下的缺哪张。':lesson.instruction;
  const levels=`<div class="random-levels" role="group" aria-label="随机练习难度">${Object.entries(waitingLevels).map(([id,l])=>`<button class="button secondary" data-random-level="${id}" aria-pressed="${p.level===id}">${l.label}</button>`).join('')}</div>`;
  const challenges=p.level==='advanced'?`<div class="random-challenges" role="group" aria-label="按听牌面数练习"><span>按面数练</span><button class="text-button" data-random-level="advanced" aria-pressed="${!p.targetWaits&&!orphans}">随机</button>${[5,6,7,8,9,...(p.mode!=='sichuan'?[13]:[])].map(n=>`<button class="text-button" data-random-challenge="${n}" aria-pressed="${n===13?orphans:p.targetWaits===n}">${n} 面</button>`).join('')}</div>`:'';
  const hand=`<div class="practice-hand long-hand" role="group" aria-label="随机练习手牌">${lesson.hand.map(c=>`<img class="practice-tile" src="${tileImage(c)}" alt="${tileName(c)}">`).join('')}</div>`;
  const choice=(index)=>`<button class="practice-tile ${p.selected.has(index)?'selected':''}" data-random-tile="${index}" aria-label="选择${tileName(lesson.candidates[index])}" aria-pressed="${p.selected.has(index)}"><img src="${tileImage(lesson.candidates[index])}" alt=""></button>`;
  const choices=orphans?`<div class="wait-candidates orphan-candidates" role="group" aria-label="听牌选项">${[...'mpsz'].map(s=>`<div>${p.answerOrder.filter(i=>lesson.candidates[i][0]===s).map(choice).join('')}</div>`).join('')}</div>`:`<div class="wait-candidates" role="group" aria-label="听牌选项">${p.answerOrder.map(choice).join('')}</div>`;
  let content='';
  if(p.done){
    const variants=p.variants,groups=variants[p.variantIndex],addedGroup=groups.find(g=>g.tiles.some(t=>t.id==='waiting-answer'));
    const explanation=orphans?'十三种幺九牌各有一张，任意一种再来一张，就凑出一对。它不按“四组加一对”来分。':`金边是补进来的${tileName(p.previewWait)}，这次用它凑成${['将牌','对子'].includes(addedGroup.kind)?'一对':addedGroup.kind}。${variants.length>1?'换一种拆法，看看这张牌还能放在哪儿。':''}`;
    content=`<div class="wait-preview" role="group" aria-label="查看胡牌分组"><span>补进哪张：</span>${lesson.answers.map(c=>`<button class="button secondary" data-random-preview="${c}" aria-pressed="${p.previewWait===c}">${tileName(c)}</button>`).join('')}</div>
    ${variants.length>1?`<div class="wait-variants"><button class="button secondary" data-random-variant="-1" aria-label="上一种拆法">←</button><span>拆法 ${p.variantIndex+1} / ${variants.length}</span><button class="button secondary" data-random-variant="1" aria-label="下一种拆法">→</button></div>`:''}
    <div class="learn-groups practice-groups">${groups.map(g=>`<div><div class="learn-group">${g.tiles.map(t=>`<img class="${t.id==='waiting-answer'?'wait-added':''}" src="${tileImage(t.code)}" alt="${tileName(t.code)}${t.id==='waiting-answer'?'，补上的牌':''}">`).join('')}</div><small>${g.kind==='将牌'?'一对':g.kind}</small></div>`).join('')}</div><p class="wait-explanation">${explanation}</p>`;
  }else content=`${hand}<p class="wait-prompt">选出所有能胡的牌</p>${choices}<div class="practice-actions"><button class="button primary" data-random-submit ${p.selected.size?'':'disabled'}>选好了</button></div>`;
  return `<div class="random-toolbar">${levels}<span class="random-progress">第 ${p.number} 手${p.solved?`，已答对 ${p.solved} 手`:''}</span></div>${challenges}
  <div class="practice-heading"><img src="assets/ui/naidan.webp" alt=""><div><h3 class="lesson-title">${title}</h3><p class="learn-lead">${orphans?'看看这手特别的牌。万、筒、条和字牌都要检查。':instructions}</p></div></div>
  <div class="practice-scene waiting-scene random-waiting-scene"><p class="wait-context">${lesson.context}${p.done?'':'，手里有 13 张牌'}</p>${content}</div>
  <div class="practice-feedback ${p.correct?'correct':''}" role="status" aria-live="polite">${p.feedback&&!p.done?`<span>${p.feedback}</span>`:''}</div>`;
}

export function randomWaitingFooter(p){
  return `<footer class="practice-footer">${p.attempted&&!p.done?'<button class="text-button" data-random-reveal>看看答案</button>':`<span class="random-footer-note" role="status" aria-live="polite">${p.done?`${p.correct?'找齐了':'答案已展开'}，这手听 ${p.lesson.answers.length} 种。`:'点一下选中，再点一下取消'}</span>`}<button class="button primary" data-random-next>${p.lesson.special==='orphans'?'回到随机练习':'换一手'} →</button></footer>`;
}
