import {tileImage,tileName,compactCodes} from './tiles.js';
import {Practice} from './practice.js';
import {mcrLessons,openPatterns} from './mcr-guide.js';
import {MODES} from './modes.js';

let mode='sichuan',tab='practice',suit='p',step=0,question=0,answered=null;
const practices={sichuan:new Practice('sichuan'),riichi:new Practice('riichi'),mcr:new Practice('mcr')};
const pictures=codes=>`<div class="learn-example">${codes.map(c=>`<figure><img src="${tileImage(c)}" alt="${tileName(c)}"><figcaption>${tileName(c)}</figcaption></figure>`).join('')}</div>`;
const group=text=>`<div class="learn-group">${compactCodes(text).map(c=>`<img src="${tileImage(c)}" alt="${tileName(c)}">`).join('')}</div>`;
const quiz=[
  {code:'p1',choices:['一筒','一条','一万'],answer:'一筒',why:'一只圆眼睛就是一筒，也叫一饼。筒子用圆点的数量认牌。'},
  {code:'s1',choices:['红中','一条','一筒'],answer:'一条',why:'这只奶鸡对应一条，和传统麻将的一条用鸟类图案一样。'},
  {code:'m3',choices:['三条','三筒','三万'],answer:'三万',why:'奶狗代表“万”，上方的“三”决定它是三万。'},
  {code:'z7',choices:['东风','发财','红中'],answer:'红中',why:'立正的奶娃是红中。日麻和国标有这张字牌，川麻不使用字牌。'},
  {code:'z1',choices:['西风','东风','南风'],answer:'东风',why:'朝画面右侧伸手的是东风；朝画面左侧伸手的是西风。'}
];
const commonGoal={title:'先记住：四组牌，加一对',body:'常见胡牌由四组“顺子或刻子”，再加一对相同牌组成。顺子是同花色连续三张，例如一二三万；刻子是三张一样的牌。七对等特殊牌型另算。川麻还要先打完缺门，日麻还要有役，国标要求非花牌番种至少八分。',example:`<div class="learn-groups">${['m123','m777','p456','p789','p22'].map(group).join('')}</div><p class="learn-caption">顺子 ＋ 刻子 ＋ 顺子 ＋ 顺子 ＋ 一对</p>`};
const entry={title:'先和机器人开一桌',body:'填昵称、选规则、创建房间，再点“我准备好了”和“机器人补位开局”。一个人会补三位机器人；朋友输入房间号也能一起玩。每轮摸一张，再打出一张；点选手牌后，再点一次或按“打出”。',example:pictures(['m3','p5','s8'])};
const lessons={
  mcr:mcrLessons.map(l=>({...l,example:''})),
  sichuan:[commonGoal,entry,
    {title:'换三张：同花色，交出三张',body:'开局先从手里选三张同花色牌，按“确认换三张”。全桌选好后统一交换，方向由这一局随机决定。尽量保留成组的牌；换来的牌会暂时高亮。',example:pictures(['p2','p6','p9'])},
    {title:'定缺：选一门，这局要打完',body:'在万、筒、条中选一门定缺。通常选手里最少、最难成组的一门。有缺门牌时必须先打缺门；不能碰杠缺门，手里还留着缺门也不能胡。定缺一经确认，本局不能改。',example:pictures(['m1','m5','m9'])},
    {title:'可以碰杠，胡了还要继续血战',body:'两张相同牌可碰别人打出的第三张；四张可在合法时杠，杠后补牌。川麻不能吃。别人点炮可以胡，自己摸到叫自摸。胡牌后你退出本局摸打与后续付款，其他人继续，直到三家胡或摸完牌。',example:`<div class="learn-groups">${group('p555')}${group('s8888')}</div><p class="learn-caption">碰：三张相同　｜　杠：四张相同</p>`},
    {title:'分数已经算好，看看为什么加减',body:'点胡牌即可，番数和付款由系统判断。对局中的“本局自动计分”可展开查看谁付给谁；局末会列出每位胡家的番型、底分、胡牌收入，以及杠分、查叫和退杠记录。',example:'<p class="learn-score-example">2 番自摸 → 底分 4 ＋ 自摸加底 1<br><strong>每位未胡对手付 5 分</strong></p>'}
  ],
  riichi:[commonGoal,entry,
    {title:'日麻还要有“役”，才能和牌',body:'凑齐牌型还不够，至少要有一个役。新手可以先不吃不碰，保持门清；可以立直的弃牌会显示金边。先选一张金边牌，再选“立直打出”或“默听打出”。成功和牌时立直算役。门清自摸、断幺九、役牌也都是常见的役。',example:'<dl class="learn-terms"><dt>立直</dt><dd>门清听牌后宣告，先交 1000 点立直棒。</dd><dt>断幺九</dt><dd>整副和牌只用 2–8 的数牌。</dd><dt>役牌</dt><dd>白、发、中，或自己的风、场风，凑成刻子或杠。</dd></dl>'},
    {title:'吃碰杠：先想清楚会不会失去役',body:'吃只能接上家打出的牌，凑同花色顺子；碰可以接任何一家，凑刻子；杠凑四张并补牌。吃、碰或明杠会破坏门清，通常不能再立直。可用操作由系统高亮，无效操作不会出现。',example:`<div class="learn-groups">${group('m345')}${group('z777')}${group('s2222')}</div><p class="learn-caption">吃成顺子　｜　碰成刻子　｜　杠成四张</p>`},
    {title:'听牌、荣和、自摸与振听',body:'再来一张就能和，叫听牌，手牌下方会提示等待的牌。接别人弃牌和叫荣和，自己摸到叫自摸。如果自己的弃牌里有当前听牌中的一张，就会振听，不能荣和，但仍能自摸。放过和牌也可能暂时振听；立直后放过则本局不能再荣和。',example:pictures(['p5'])},
    {title:'系统算番符，你看结算就好',body:'役和宝牌决定番数，牌的结构决定符数，再结合庄闲、自摸或荣和算点。宝牌只加番，本身不是役。结算会显示和牌手牌、役名、番符、和牌点数和四家增减，本场和立直棒也会自动计入。',example:'<p class="learn-score-example">闲家 3 番 40 符荣和 · 0 本场<br><strong>点炮者支付 5200 点</strong><small>没有立直棒时，和牌者收取 5200 点。</small></p>'}
  ]
};

function tilesContent(){
  const codes=suit==='f'?Array.from({length:8},(_,i)=>'f'+(i+1)):suit==='z'?Array.from({length:7},(_,i)=>'z'+(i+1)):Array.from({length:9},(_,i)=>suit+(i+1));
  const notes={f:'八张花牌各一张，只在国标使用。补出后另计花分，不放进顺子或刻子。',m:'上方数字 + 奶狗，就是几万。数字决定张数，奶狗代表万字花色。',p:'圆眼睛代表筒子，也叫饼。数圆点认牌；九筒中心的奶蛋也算一个点。',s:'奶鸡是一条；其余按奶鼠竹节的根数认条子。二、三、四、六、八条为黑色，配合黑色发财对应“黑一色”。',z:'东：向右伸手；西：向左伸手；南：捧腹弯腰笑；北：仰头笑；中：立正奶娃。白、发按下图记。这七种字牌用于日麻和国标。'};
  return `<p class="learn-lead">牌面换了奶家人的样子，牌名和玩法仍然一样。数牌和字牌每种四张，花牌每种一张。</p><div class="learn-suits" role="group" aria-label="牌面花色">${Object.entries({m:'万子',p:'筒子',s:'条子',z:'字牌',f:'花牌'}).map(([s,label])=>`<button data-learn-suit="${s}" aria-pressed="${s===suit}">${label}</button>`).join('')}</div><p class="learn-note">${notes[suit]}</p><div class="tile-dictionary">${codes.map(c=>`<figure><img src="${tileImage(c)}" alt="${tileName(c)}"><figcaption><strong>${tileName(c)}</strong><small>${c[0]==='p'?tileName(c).replace('筒','饼'):c[0]==='s'?'也叫“索”':c[0]==='z'?'日麻 / 国标字牌':c[0]==='f'?'国标花牌':'数字＋奶狗'}</small></figcaption></figure>`).join('')}</div><div class="learn-bottom"><span>每张牌左上角都标有牌名；局内还可以开启手牌下方的牌名提示。</span><button class="button secondary" data-learn-tab="quiz">认牌小测 →</button></div>`;
}
function lessonContent(){
  const item=lessons[mode][step];
  return `<div class="lesson-progress" aria-label="教程进度">${lessons[mode].map((x,i)=>`<button data-learn-step="${i}" aria-label="第 ${i+1} 步：${x.title}" aria-current="${i===step?'step':'false'}">${i+1}</button>`).join('')}</div><p class="eyebrow">STEP ${step+1} / ${lessons[mode].length}</p><h3 class="lesson-title">${item.title}</h3><p class="learn-lead">${item.body}</p>${item.example}<div class="learn-bottom"><button class="text-button" data-learn-step="${Math.max(0,step-1)}" ${step===0?'disabled':''}>← 上一步</button>${step<lessons[mode].length-1?`<button class="button primary" data-learn-step="${step+1}">下一步 →</button>`:'<button class="button primary" data-learn-close>学会了，去开桌 →</button>'}</div>`;
}
function scoreContent(){
  if(mode==='mcr')return '<p class="learn-lead">先检查非花牌番种是否满8分，再加花牌，每张1分。</p><table class="learn-table"><thead><tr><th>方式</th><th>三家付款</th><th>例：番种共10分</th></tr></thead><tbody><tr><td>自摸</td><td>三家各付8＋番种分</td><td>18×3＝54</td></tr><tr><td>点和</td><td>点炮者付8＋番种分，另两家各付8</td><td>18＋8＋8＝34</td></tr></tbody></table><p>庄家没有倍率，杠不单独收钱，流局不收付分数。无番和是独立番种，不能把任意不足八分的手牌凑成八分。</p><button class="button secondary" data-learn-patterns>查询81番种</button>';
  return mode==='sichuan'?`<p class="learn-lead">每次胡牌、杠牌和局末查叫都会自动算分，无需手工报分。以本桌房规为准。</p><table class="learn-table"><thead><tr><th>番数</th><th>底分 / 点炮付款</th><th>自摸每家付</th></tr></thead><tbody>${[0,1,2,3].map(n=>`<tr><td>${n===3?'3 番及以上':n+' 番'}</td><td>${2**n}</td><td>${2**n+1}</td></tr>`).join('')}</tbody></table><dl class="learn-terms"><dt>常见番型</dt><dd>平胡 0；对对胡 1；清一色 2；七对 2；每根加 1；金钩钓另加 1。总计 3 番封顶。</dd><dt>谁来付款</dt><dd>点炮者独付；自摸由其他未胡玩家各付底分 + 1。已胡玩家不再参与之后的付款。</dd><dt>杠牌</dt><dd>明杠：放杠者付 2；暗杠：未胡对手各付 2；加杠：未胡对手各付 1。</dd><dt>流局</dt><dd>还留缺门牌要查花猪；未听牌者向听牌者赔查大叫；未听与花猪退回未转移的杠收入。三家胡结束时不查叫、不退杠。</dd></dl><p class="learn-note">例：2 番自摸，若还有三位未胡对手，你收 5 × 3 = 15 分；若只剩一位，则收 5 分。</p>`:
  `<p class="learn-lead">有役才能和。系统先检查役，再算番符、庄闲付款、本场和立直棒。你只需按“荣和”或“自摸”。</p><dl class="learn-terms"><dt>番</dt><dd>役与宝牌的加成。宝牌本身不能让无役的手牌和牌。</dd><dt>符</dt><dd>依据刻子、杠、对子、等待形状和和牌方式计算。通常进位到 10 符；七对固定 25 符，平和自摸为 20 符。</dd><dt>封顶</dt><dd>达到满贯后按满贯、跳满、倍满、三倍满、役满等等级算点。</dd><dt>自摸和荣和</dt><dd>荣和通常由点炮者支付；自摸由其余三家分担，庄家与闲家的付款不同。特殊包牌责任也由规则核心处理。</dd></dl><table class="learn-table"><caption>3 番 40 符 · 0 本场 · 无立直棒示例</caption><thead><tr><th>和牌方式</th><th>谁支付多少</th></tr></thead><tbody><tr><td>闲家荣和</td><td>点炮者付 5200</td></tr><tr><td>庄家荣和</td><td>点炮者付 7700</td></tr><tr><td>闲家自摸</td><td>庄家付 2600，另两家各付 1300</td></tr><tr><td>庄家自摸</td><td>每家付 2600，共 7800</td></tr></tbody></table><p class="learn-note">结算页的四家增减才是本次实际入账。立直交出的 1000 点先放在桌上，本场和立直棒也会影响最后收取的点数。</p>`;
}
function quizContent(){
  if(question===quiz.length)return `<div class="quiz-complete"><h3>五张牌，都认识啦。</h3><p>随时回来查牌，也可以开一桌机器人练习。</p><button class="button primary" data-learn-close>去开桌 →</button><button class="text-button" data-quiz-restart>再认一次</button></div>`;
  const q=quiz[question],correct=answered===q.answer;
  return `<p class="eyebrow">认牌练习 ${question+1} / ${quiz.length}</p><h3 class="lesson-title">这张是什么牌？</h3><div class="quiz-card"><img class="quiz-tile" src="${tileImage(q.code)}" alt="待辨认的麻将牌"><span class="quiz-cover" aria-hidden="true"></span></div><p class="quiz-tip">先遮住角标，试着看图认牌。</p><div class="quiz-choices">${q.choices.map(name=>`<button class="button ${answered===name?(correct?'primary':'secondary'):'secondary'}" data-quiz-answer="${name}" ${correct?'disabled':''}>${name}</button>`).join('')}</div><div class="quiz-feedback" role="status">${answered?correct?`答对了！${q.why}`:'还差一点，再看看图案和数字。':''}</div>${correct?'<button class="button primary" data-quiz-next>继续 →</button>':''}`;
}
function practiceContent(){
  const p=practices[mode],lesson=p.lesson,selected=[...p.selected],last=p.step===p.lessons.length-1;
  const unlocked=p.lessons.findIndex((_,i)=>!p.completed.has(i));
  const actionable=lesson.kind!=='choice'&&!p.done;
  const cards=lesson.hand.map((code,i)=>{
    const changed=p.done&&lesson.kind==='exchange'&&p.selected.has(i);
    const face=changed?lesson.incoming[selected.indexOf(i)]:code;
    const discarded=p.done&&['discard','riichi'].includes(lesson.kind)&&p.selected.has(i);
    const eligible=lesson.eligible?.includes(code)&&!p.done;
    return `<button class="practice-tile ${p.selected.has(i)?'selected':''} ${eligible?'eligible':''} ${changed?'received':''} ${discarded?'discarded':''}" data-practice-tile="${i}" aria-label="${tileName(face)}${eligible?'，可立直':''}${changed?'，换入':''}" aria-pressed="${p.selected.has(i)}" ${actionable?'':'disabled'}><img src="${tileImage(face)}" alt="" draggable="false">${eligible?'<span>立直</span>':''}${changed?'<span>换入</span>':''}</button>`;
  }).join('');
  let actions='';
  if(!p.done){
    if(lesson.kind==='choice')actions=lesson.choices.map(([value,label])=>`<button class="button secondary" data-practice-action="${value}">${label}</button>`).join('');
    else if(lesson.kind==='riichi'&&lesson.eligible.includes(lesson.hand[selected[0]]))actions='<button class="button gold" data-practice-action="riichi">立直打出</button><button class="button secondary" data-practice-action="silent">默听打出</button>';
    else if(lesson.confirm)actions=`<button class="button primary" data-practice-action="confirm" ${p.selected.size===lesson.count?'':'disabled'}>${lesson.confirm}${lesson.count>1?` · ${p.selected.size}/${lesson.count}`:''}</button>`;
  }
  const result=p.done?(lesson.meld?`<div class="practice-result"><span>完成的副露</span>${group(lesson.meld[0][0]+lesson.meld.map(c=>c[1]).join(''))}</div>`:p.discarded?`<div class="practice-result"><span>已打出${p.waitingTile?` · 等待${p.waitingTile}`:''}</span><img src="${tileImage(p.discarded)}" alt="${tileName(p.discarded)}"></div>`:lesson.kind==='sequence'?`<div class="practice-result"><span>你的第一组顺子</span><div class="learn-group">${selected.map(i=>`<img src="${tileImage(lesson.hand[i])}" alt="${tileName(lesson.hand[i])}">`).join('')}</div></div>`:''):'';
  return `<div class="practice-progress"><span>已完成 ${p.completed.size} / ${p.lessons.length}</span><div role="group" aria-label="练习进度">${p.lessons.map((l,i)=>`<button data-practice-step="${i}" aria-label="练习 ${i+1}：${l.title}" aria-current="${i===p.step?'step':'false'}" ${unlocked>=0&&i>unlocked?'disabled':''}>${p.completed.has(i)?'✓':i+1}</button>`).join('')}</div><button class="text-button" data-practice-reset>重做这一步</button></div><div class="practice-heading"><p class="eyebrow">练习 ${p.step+1} · ${MODES[mode].label}</p><h3 class="lesson-title">${lesson.title}</h3><p class="learn-lead">${lesson.instruction}</p></div><div class="practice-scene">${lesson.river?`<div class="practice-offer"><span>你之前打过</span>${pictures(lesson.river)}</div>`:''}${lesson.offered?`<div class="practice-offer"><span>${lesson.id==='chi'?'上家':'别人'}刚打出</span><img src="${tileImage(lesson.offered)}" alt="${tileName(lesson.offered)}"></div>`:''}<div class="practice-hand ${lesson.hand.length>9?'long-hand':''}" role="group" aria-label="练习手牌">${cards}</div>${result}<div class="practice-actions">${actions}</div></div><div class="practice-feedback ${p.correct?'correct':''}" role="status" aria-live="polite">${p.feedback?`<strong>${p.correct?'✓ 做对了':'再试试'}</strong><span>${p.feedback}</span>`:'<span>点一点牌或操作按钮，马上试试。</span>'}</div><div class="learn-bottom"><span>${last&&p.done?'这一套练完了，随时回来复习。':'每一步都是独立练习，可以放心尝试。'}</span>${last&&p.done?'<button class="button primary" data-learn-close>学会了，去开桌 →</button>':`<button class="button primary" data-practice-next ${p.done?'':'disabled'}>下一步 →</button>`}</div>`;
}
function render(resetScroll=false){
  const dialog=document.querySelector('#learn-dialog');
  const scroll=resetScroll?0:dialog.querySelector('.learn-scroll')?.scrollTop||0;
  const focused=document.activeElement;
  const focusKey=focused?.tagName==='BUTTON'?[...focused.attributes].find(a=>a.name.startsWith('data-')):null;
  dialog.innerHTML=`<header class="learn-header"><div><p class="eyebrow">新手互动教程</p><h2 id="learn-title">跟着打一手。</h2></div><button class="dialog-x" data-learn-close aria-label="关闭新手教程" autofocus>×</button></header><div class="learn-scroll"><div class="learn-tabs" role="group" aria-label="教程内容">${Object.entries({practice:'动手练习',tiles:'认识牌面',steps:'规则速读',score:'自动计分',quiz:'认牌小测'}).map(([id,label])=>`<button data-learn-tab="${id}" aria-pressed="${id===tab}">${label}</button>`).join('')}</div>${['practice','steps','score'].includes(tab)?`<div class="learn-modes" role="group" aria-label="教程规则"><button data-learn-mode="sichuan" aria-pressed="${mode==='sichuan'}">四川血战</button><button data-learn-mode="riichi" aria-pressed="${mode==='riichi'}">日本立直</button><button data-learn-mode="mcr" aria-pressed="${mode==='mcr'}">国标麻将</button></div>`:''}<section class="learn-body">${tab==='practice'?practiceContent():tab==='tiles'?tilesContent():tab==='steps'?lessonContent():tab==='score'?scoreContent():quizContent()}</section><p class="learn-footnote">${mode==='mcr'?'规则参考 <a href="https://mahjongclublausanne.ch/wp-content/uploads/2024/03/Greenbook2021_Chinese-EN.pdf" target="_blank" rel="noopener">WMO《麻将竞赛规则》2014版</a>。':mode==='riichi'?'日麻入门参考 <a href="https://mahjongsoul.com/startguide/assets/jantama_startguide.pdf" target="_blank" rel="noopener">雀魂官方指南</a>。':'四川血战采用本站房规，可在牌桌菜单中查看。'}</p></div>`;
  dialog.querySelector('.learn-scroll').scrollTop=scroll;
  if(focusKey&&!resetScroll)dialog.querySelector(`[${focusKey.name}="${CSS.escape(focusKey.value)}"]`)?.focus({preventScroll:true});
}
export function openLearning(selectedMode='sichuan'){
  mode=Object.hasOwn(MODES,selectedMode)?selectedMode:'sichuan';tab='practice';
  let dialog=document.querySelector('#learn-dialog');
  if(!dialog){
    dialog=document.createElement('dialog');dialog.id='learn-dialog';dialog.setAttribute('aria-labelledby','learn-title');document.body.append(dialog);
    dialog.addEventListener('click',event=>{
      const b=event.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-learn-patterns')){openPatterns();return;}
      if(b.hasAttribute('data-learn-close')){dialog.close();return;}
      if(b.dataset.learnTab)tab=b.dataset.learnTab;
      if(b.dataset.learnSuit)suit=b.dataset.learnSuit;
      if(b.dataset.learnMode){mode=b.dataset.learnMode;step=0;}
      if(b.hasAttribute('data-learn-step'))step=Number(b.dataset.learnStep);
      if(b.dataset.quizAnswer)answered=b.dataset.quizAnswer;
      if(b.hasAttribute('data-quiz-next')){question++;answered=null;}
      if(b.hasAttribute('data-quiz-restart')){question=0;answered=null;}
      const p=practices[mode];
      if(b.hasAttribute('data-practice-tile'))p.select(Number(b.dataset.practiceTile));
      if(b.hasAttribute('data-practice-action'))p.submit(b.dataset.practiceAction);
      if(b.hasAttribute('data-practice-next'))p.next();
      if(b.hasAttribute('data-practice-step'))p.go(Number(b.dataset.practiceStep));
      if(b.hasAttribute('data-practice-reset'))p.reset();
      render(['data-learn-tab','data-learn-mode','data-learn-step','data-practice-next','data-practice-step'].some(a=>b.hasAttribute(a)));
    });
  }
  render(true);if(!dialog.open)dialog.showModal();
}
