import {tileImage,tileName,compactCodes} from './tiles.js';
import {Practice,courseChapters} from './practice.js';
import {winningGroups} from './hand.js';
import {mcrLessons,openPatterns} from './mcr-guide.js';
import {MODES} from './modes.js';
import {scoringExercises,scoringTopics} from './scoring-lessons.js';
import {waitingExercises,waitingChapters} from './waiting-lessons.js';
import {RandomWaitingPractice} from './random-waits.js';
import {randomWaitingContent,randomWaitingFooter} from './random-waits-view.js';

let learningContext={returnLabel:'去开桌',liveGame:false};
const returnButton=()=>`<button class="button primary" data-learn-close>${learningContext.returnLabel} →</button>`;
let mode='sichuan',tab='course',suit='p',question=0,answered=null,referenceReturn='course';
const practices={sichuan:new Practice('sichuan'),riichi:new Practice('riichi'),mcr:new Practice('mcr')};
const scoringPractices=Object.fromEntries(Object.entries(scoringExercises).map(([id,list])=>[id,new Practice(id,list)]));
const waitingPractices=Object.fromEntries(Object.entries(waitingExercises).map(([id,list])=>[id,new Practice(id,list)]));
const randomPractices={};
const randomPractice=()=>randomPractices[mode]??=(new RandomWaitingPractice(mode));
const activePractice=()=>tab==='waits'?waitingPractices[mode]:practices[mode];
try{
  const saved=JSON.parse(localStorage.getItem('nai-learning-v2')||'{}');
  for(const [id,p] of Object.entries(practices)){
    const ids=Array.isArray(saved[id])?saved[id]:[];
    for(let i=0;i<p.lessons.length&&ids.includes(p.lessons[i].id);i++)p.completed.add(i);
    p.step=Math.min(p.completed.size,p.lessons.length-1);
  }
}catch{}
try{
  const saved=JSON.parse(localStorage.getItem('nai-scoring-v1')||'{}');
  for(const [id,p] of Object.entries(scoringPractices)){
    const ids=Array.isArray(saved[id])?saved[id]:[];
    for(let i=0;i<p.lessons.length&&ids.includes(p.lessons[i].id);i++)p.completed.add(i);
  }
}catch{}
try{
  const saved=JSON.parse(localStorage.getItem('nai-waiting-v1')||'{}');
  for(const [id,p] of Object.entries(waitingPractices)){
    const ids=Array.isArray(saved[id])?saved[id]:[];
    for(let i=0;i<p.lessons.length;i++)if(ids.includes(p.lessons[i].id))p.completed.add(i);
  }
}catch{}
function saveProgress(){
  for(let i=0;i<courseChapters(mode)[0].end;i++){
    if(Object.values(practices).some(p=>p.completed.has(i)))for(const p of Object.values(practices))p.completed.add(i);
  }
  try{localStorage.setItem('nai-learning-v2',JSON.stringify(Object.fromEntries(Object.entries(practices).map(([id,p])=>[id,[...p.completed].map(i=>p.lessons[i].id)]))));}catch{}
  try{localStorage.setItem('nai-scoring-v1',JSON.stringify(Object.fromEntries(Object.entries(scoringPractices).map(([id,p])=>[id,[...p.completed].map(i=>p.lessons[i].id)]))));}catch{}
  try{localStorage.setItem('nai-waiting-v1',JSON.stringify(Object.fromEntries(Object.entries(waitingPractices).map(([id,p])=>[id,[...p.completed].map(i=>p.lessons[i].id)]))));}catch{}
}
const modePicker=()=>`<div class="learn-modes" role="group" aria-label="选择教程玩法">${Object.entries(MODES).map(([id,m])=>`<button data-learn-mode="${id}" aria-pressed="${id===mode}">${m.label}</button>`).join('')}</div>`;
function courseContent(){
  const p=practices[mode],next=p.lessons.findIndex((_,i)=>!p.completed.has(i)),complete=next===-1;
  const scoring=scoringPractices[mode],learned=scoring.completed.size,scoreComplete=learned===scoring.lessons.length;
  const waiting=waitingPractices[mode],waitLearned=waiting.completed.size,waitComplete=waitLearned===waiting.lessons.length;
  return `<div class="course-intro"><img src="assets/ui/naidan.webp" alt="奶蛋"><div><h3>${complete?'学完了，去试一桌吧。':'第一次打？从这里开始。'}</h3><p>先认牌，再学规则，最后自己试打一手。</p></div></div>
  ${modePicker()}
  <div class="course-start"><p>${complete?'这套练习已经完成，下面可以重新练。':next>0?`接下来学“${p.lessons[next].title}”。`:'跟着奶蛋点选牌面，选错了也可以再试。'}</p>${complete?returnButton():`<button class="button primary" data-course-start>${next>0?'继续学习':'开始学习'} →</button>`}</div>
  <ol class="course-chapters">${courseChapters(mode).map((c,i)=>{
    const count=Array.from({length:c.end-c.start},(_,j)=>c.start+j).filter(j=>p.completed.has(j)).length,done=count===c.end-c.start,locked=!complete&&next<c.start;
    return `<li class="${done?'chapter-done':locked?'chapter-locked':'chapter-current'}"><span class="chapter-number ${done?'done':''}">${done?'✓':String(i+1).padStart(2,'0')}</span><span class="chapter-copy"><strong>${c.title}</strong><small>${c.description}</small></span>${done?`<button class="text-button" data-course-chapter="${i}">重温本课</button>`:`<span class="chapter-status">${locked?'尚未开始':count?`已学 ${count} / ${c.end-c.start} 步`:'从这里开始'}</span>`}</li>`;
  }).join('')}<li class="chapter-optional"><span class="chapter-number optional">选学</span><span class="chapter-copy"><strong>看出自己听哪张</strong><small>从一两种听牌练起，再学多面听和换组合${waitLearned?`，已学 ${waitLearned} / ${waiting.lessons.length} 步`:''}</small></span><span class="chapter-actions"><button class="text-button" data-waits-start>${waitComplete?'重练听牌':waitLearned?'继续练听牌':'跟着学'} →</button><button class="text-button" data-random-start>随机练习 →</button></span></li><li class="chapter-optional"><span class="chapter-number optional">选学</span><span class="chapter-copy"><strong>怎么算分</strong><small>${scoringTopics[mode]}${learned?`，${scoreComplete?'已学完':`已学 ${learned} / ${scoring.lessons.length} 步`}`:''}</small></span><button class="text-button" data-score-start>${scoreComplete?'重温算分':learned?'继续学算分':'去学算分'} →</button></li></ol>
  <div class="course-reference"><span>随时查一查</span><button class="text-button" data-learn-tab="tiles">认识牌面</button><button class="text-button" data-learn-tab="steps">玩法说明</button></div>`;
}

const pictures=codes=>`<div class="learn-example">${codes.map(c=>`<figure><img src="${tileImage(c)}" alt="${tileName(c)}"><figcaption>${tileName(c)}</figcaption></figure>`).join('')}</div>`;
const group=text=>`<div class="learn-group">${compactCodes(text).map(c=>`<img src="${tileImage(c)}" alt="${tileName(c)}">`).join('')}</div>`;
const quiz=[
  {code:'p1',choices:['一筒','一条','一万'],answer:'一筒',why:'一只圆眼睛就是一筒，也叫一饼。筒子用圆点的数量认牌。'},
  {code:'s1',choices:['红中','一条','一筒'],answer:'一条',why:'一条也叫“幺鸡”，所以这张用奶鸡表示。'},
  {code:'m3',choices:['三条','三筒','三万'],answer:'三万',why:'“万”和“汪”谐音，奶狗就代表万子。头上的“三”，告诉你这是三万。'},
  {code:'z7',choices:['东风','发财','红中'],answer:'红中',why:'立正就是“中”，所以这只奶娃是红中。日麻和国标有这张牌，川麻不用字牌。'},
  {code:'z1',choices:['西风','东风','南风'],answer:'东风',why:'左西右东，往右伸手就是东风；往左伸手才是西风。'}
];
const commonGoal={title:'先记住：四组牌，加一对',body:'通常要凑齐四组顺子或刻子，再加一对。顺子是同花色的三个连续数字，比如一二三万；刻子是三张一样的牌。七对等特殊牌型另算。川麻还得打完缺门，日麻要有役，国标则要在不算花牌时凑够 8 分。',example:`<div class="learn-groups">${['m123','m777','p456','p789','p22'].map(group).join('')}</div><p class="learn-caption">顺子 ＋ 刻子 ＋ 顺子 ＋ 顺子 ＋ 一对</p>`};
const entry={title:'先和机器人开一桌',body:'填好昵称、选好玩法，点“开一桌”。你是房主时，可以直接开始；进朋友的房间，要先点“我准备好了”，等房主开局。不足四人会补上机器人。轮到你时摸一张、打一张：点选手牌，再点一次或按“打出”。',example:pictures(['m3','p5','s8'])};
const lessons={
  mcr:mcrLessons.map(l=>({...l,example:''})),
  sichuan:[commonGoal,entry,
    {title:'开局先换三张',body:'选三张同花色的手牌，点“确认换三张”。等四家都选好，就按这一局随机选定的方向交换。尽量留下已经成组的牌；换进来的牌会暂时亮起。',example:pictures(['p2','p6','p9'])},
    {title:'定缺后，先把这一门打完',body:'从万、筒、条里选一门定缺，这局不能改。一般选张数少、难成组的一门。手里只要还有缺门牌，就得先打它，不能碰杠这一门，也不能留着它胡牌。',example:pictures(['m1','m5','m9'])},
    {title:'你胡了，其他人继续打',body:'手里两张一样的牌，加上别人打出的第三张，可以碰；凑齐四张，满足条件时可以杠，杠后补一张。川麻不能吃。胡别人的牌叫点炮胡，自己摸到叫自摸。胡了以后，你不再摸打，也不再参与后面的付分。手牌先扣着，本局结束后再一起亮牌。从你的下家继续，已经胡过的人直接跳过，直到三家胡牌或牌摸完。',example:`<div class="learn-groups">${group('p555')}${group('s8888')}</div><p class="learn-caption">碰：三张相同　｜　杠：四张相同</p>`},
    {title:'在哪里看分数',body:'胡牌分等这局打完再一起结算，期间不公布番数。杠分先记在桌上，也能在菜单的“本局记录和计分”里查到。结算时再看各家的手牌、番型、胡牌收入，以及查叫和退杠记录。',example:'<p class="learn-score-example">2 番自摸 → 底分 4 ＋ 自摸加底 1<br><strong>每位未胡对手付 5 分</strong></p>'}
  ],
  riichi:[commonGoal,entry,
    {title:'有“役”才能胡牌',body:'凑齐牌还不够，至少要有一个“役”。新手可以先不吃不碰，保持门清。手牌出现金边时，选中它，再点“立直打出”或“默听打出”；立直本身就是一个役。门清自摸、断幺九、役牌也都是常见的役。',example:'<dl class="learn-terms"><dt>立直</dt><dd>没有吃碰明杠，打出一张后能听牌时，可以宣告立直，先交 1000 点。还需满足剩余牌数等条件，能立直时会出现按钮。</dd><dt>断幺九</dt><dd>整手牌只用 2–8 的万、筒、条。</dd><dt>役牌</dt><dd>白、发、中，或自己的风、当前场风，凑成刻子或杠。</dd></dl>'},
    {title:'吃碰之前，先想想用什么役胡牌',body:'吃只能接上家的牌，凑成同花色顺子。碰可以接任何一家的牌，凑成刻子。杠要四张一样，杠后补牌。吃、碰或明杠以后就不能立直，要另找一个役。能做的操作会出现按钮，不想接就点“过”。',example:`<div class="learn-groups">${group('m345')}${group('z777')}${group('s2222')}</div><p class="learn-caption">吃成顺子　｜　碰成刻子　｜　杠成四张</p>`},
    {title:'听牌、荣和、自摸与振听',body:'再来一张就能胡，叫听牌，手牌下方会显示正在等的牌。胡别人打出的牌叫“荣和”，自己摸到叫“自摸”。如果自己打过正在等的任何一张牌，就会振听：不能荣和，但还能自摸。放过一次胡牌也可能暂时振听；立直后放过，这局就不能再荣和。',example:pictures(['p5'])},
    {title:'结算里，番和符是什么意思',body:'役和宝牌算成“番”，牌的组合算成“符”，再根据庄家还是闲家、自摸还是荣和来算点数。宝牌只加番，本身不是役。结算会列出胡牌手牌、役名、番符、点数和四家增减，本场数和立直棒也会一起算。',example:'<p class="learn-score-example">闲家 3 番 40 符荣和，0 本场<br><strong>点炮者支付 5200 点</strong><small>没有立直棒时，和牌者收取 5200 点。</small></p>'}
  ]
};

function tilesContent(){
  const codes=suit==='f'?Array.from({length:8},(_,i)=>'f'+(i+1)):suit==='z'?Array.from({length:7},(_,i)=>'z'+(i+1)):Array.from({length:9},(_,i)=>suit+(i+1));
  const notes={f:'只有国标用花牌，共八种，每种一张。摸到后补牌，不用它来凑顺子或刻子；胡牌时另算花分。',m:'“万”和“汪”谐音，所以用奶狗代表万子。几万？看它头上的数字。',p:'圆眼睛是筒子，也叫饼。几个圆点就是几筒；五筒和九筒中间的奶蛋，也算一个点。',s:'一条也叫“幺鸡”，所以用奶鸡表示；其他条子数奶鼠竹节的根数。二、三、四、六、八条和发财都是黑色，可以凑成“黑一色”。',z:'记住“上北下南，左西右东”：仰头笑是北，弯腰笑是南；往左伸手是西，往右伸手是东。立正站好，就是中。白、发看下图认。这七种字牌在日麻和国标里使用。'};
  return `<p class="learn-lead">图案换成了奶家人，牌名和玩法没变。数牌和字牌每种四张，花牌每种一张。</p><div class="learn-suits" role="group" aria-label="牌面花色">${Object.entries({m:'万子',p:'筒子',s:'条子',z:'字牌',f:'花牌'}).map(([s,label])=>`<button data-learn-suit="${s}" aria-pressed="${s===suit}">${label}</button>`).join('')}</div><p class="learn-note">${notes[suit]}</p><div class="tile-dictionary">${codes.map(c=>`<figure><img src="${tileImage(c)}" alt="${tileName(c)}"><figcaption><strong>${tileName(c)}</strong><small>${c[0]==='p'?tileName(c).replace('筒','饼'):c[0]==='s'?'也叫“索”':c[0]==='z'?'日麻、国标使用':c[0]==='f'?'国标花牌':'数字＋奶狗'}</small></figcaption></figure>`).join('')}</div><div class="learn-bottom"><span>每张牌左上角都标有牌名；局内还可以开启手牌下方的牌名提示。</span><button class="button secondary" data-learn-tab="quiz">认牌小测 →</button></div>`;
}
function lessonContent(){
  return `<h3 class="reference-title">玩法说明</h3>${modePicker()}<div class="lesson-reference">${lessons[mode].map((item,i)=>`<details ${i===0?'open':''}><summary>${item.title}</summary><p class="learn-lead">${item.body}</p>${item.example}</details>`).join('')}</div>`;
}
function riichiCalculationTables(){
  return `<table class="learn-table"><caption>常见加符：幺九牌指一、九和字牌</caption><thead><tr><th>项目</th><th>加多少符</th></tr></thead><tbody><tr><td>底符</td><td>20</td></tr><tr><td>门清荣和 / 自摸</td><td>10 / 2</td></tr><tr><td>二至八的明刻 / 暗刻</td><td>2 / 4</td></tr><tr><td>幺九牌的明刻 / 暗刻</td><td>4 / 8</td></tr><tr><td>二至八的明杠 / 暗杠</td><td>8 / 16</td></tr><tr><td>幺九牌的明杠 / 暗杠</td><td>16 / 32</td></tr><tr><td>白发中、场风或自风的对子</td><td>2，场风与自风相同时为 4</td></tr><tr><td>边张、嵌张或单骑听牌</td><td>2</td></tr></tbody></table><p>加完后向上凑到 10 的倍数。七对固定 25 符；平和自摸固定 20 符；吃碰后的 20 符牌型按 30 符算。荣和张补成的刻子，算符时按明刻处理。</p><table class="learn-table"><caption>封顶后的底点，再按庄闲和胡牌方式计算支付</caption><thead><tr><th>条件</th><th>底点</th></tr></thead><tbody><tr><td>5 番，或 4 番及以下算出的底点达到 2000（满贯）</td><td>2000</td></tr><tr><td>6–7 番（跳满）</td><td>3000</td></tr><tr><td>8–10 番（倍满）</td><td>4000</td></tr><tr><td>11–12 番（三倍满）</td><td>6000</td></tr><tr><td>13 番及以上（累计役满）</td><td>8000</td></tr></tbody></table><p>单倍役满的底点也是 8000。多倍役满按成立的倍数计算。</p>`;
}
function scoreContent(){
  if(mode==='mcr')return '<p class="learn-lead">先不算花牌，凑够 8 分才能胡。达到 8 分后，每张花牌再加 1 分。</p><table class="learn-table"><thead><tr><th>方式</th><th>谁来付分</th><th>例：牌型和花牌共 10 分</th></tr></thead><tbody><tr><td>自摸</td><td>三家各付8＋番种分</td><td>18×3＝54</td></tr><tr><td>点和</td><td>点炮者付8＋番种分，另两家各付8</td><td>18＋8＋8＝34</td></tr></tbody></table><p>庄家不加倍，杠牌不单独给分，流局时四家的分数都不变。“无番和”是一个单独的番种，不是所有不足 8 分的牌都能拿它补足。</p><button class="button secondary" data-learn-patterns>查看 81 番种</button>';
  return mode==='sichuan'?`<p class="learn-lead">胡牌分在本局结束时一起结算，杠分先记，查叫和退杠在流局时处理。系统会算好每一笔，不用自己报分。</p><table class="learn-table"><thead><tr><th>番数</th><th>底分（点炮付）</th><th>自摸每家付</th></tr></thead><tbody>${[0,1,2,3].map(n=>`<tr><td>${n===3?'3 番及以上':n+' 番'}</td><td>${2**n}</td><td>${2**n+1}</td></tr>`).join('')}</tbody></table><dl class="learn-terms"><dt>常见番型</dt><dd>平胡 0 番，对对胡 1 番，清一色 2 番，七对 2 番。每根加 1 番，金钩钓另加 1 番，最多按 3 番算。</dd><dt>谁来付款</dt><dd>点炮时，由打出这张牌的人付分；自摸时，其他还没胡的人各付底分加 1。已经胡过的人不再付分。</dd><dt>杠牌</dt><dd>用别人打出的牌明杠，由出牌的人付 2 分。暗杠，其他还没胡的人各付 2 分；加杠，各付 1 分。</dd><dt>流局</dt><dd>牌摸完后，还留着缺门牌的人要付“花猪”分；其余没听牌的人向听牌的人付“查大叫”分。花猪和没听牌的人还得退回收到、且没转走的杠分。三家胡牌结束时不查叫，也不退杠。</dd></dl><p class="learn-note">例：2 番自摸，若还有三位未胡对手，你收 5 × 3 = 15 分；若只剩一位，则收 5 分。</p>`:
  `<p class="learn-lead">满足胡牌条件后，点“荣和”或“自摸”，系统会自动算分。</p><dl class="learn-terms"><dt>番</dt><dd>役和宝牌能增加番数。至少要有一个役才能胡，宝牌不能代替役。</dd><dt>符</dt><dd>根据刻子、杠、对子、听哪张牌，以及怎么胡来算。通常向上凑整到 10 的倍数；七对固定 25 符，平和自摸是 20 符。</dd><dt>封顶</dt><dd>达到满贯后按满贯、跳满、倍满、三倍满、役满等等级算点。</dd><dt>自摸和荣和</dt><dd>荣和通常由点炮的人付分；自摸由其他三家分担，庄家和闲家付的点数不同。遇到包牌，系统也会算清楚该谁付。</dd></dl>${riichiCalculationTables()}<table class="learn-table"><caption>3 番 40 符，0 本场，无立直棒示例</caption><thead><tr><th>和牌方式</th><th>谁支付多少</th></tr></thead><tbody><tr><td>闲家荣和</td><td>点炮者付 5200</td></tr><tr><td>庄家荣和</td><td>点炮者付 7700</td></tr><tr><td>闲家自摸</td><td>庄家付 2600，另两家各付 1300</td></tr><tr><td>庄家自摸</td><td>每家付 2600，共 7800</td></tr></tbody></table><p class="learn-note">实际得分看结算页的四家增减。立直时交出的 1000 点先放在桌上，结算还会加上本场数和立直棒。</p>`;
}
function scoringContent(){
  const p=scoringPractices[mode],lesson=p.lesson;
  return `<div class="practice-progress"><span>算分选学</span><span>第 ${p.step+1} / ${p.lessons.length} 步</span></div>
    <progress class="course-progress" value="${p.completed.size}" max="${p.lessons.length}" aria-label="已完成的算分步骤"></progress>
    <div class="practice-heading"><img src="assets/ui/naidan.webp" alt=""><div><h3 class="lesson-title">${lesson.title}</h3><p class="learn-lead">${lesson.intro}</p></div></div>
    <section class="scoring-question" aria-label="算一算"><h4>${lesson.instruction}</h4><div class="scoring-choices">${lesson.choices.map(([value,label])=>`<button class="button ${p.done&&value===lesson.answer?'primary':'secondary'}" data-score-answer="${value}" ${p.done?'disabled':''}>${label}</button>`).join('')}</div>
    <div class="practice-feedback ${p.correct?'correct':''}" role="status" aria-live="polite">${p.feedback?`<strong>${p.correct?'✓':'再试试'}</strong><span>${p.feedback}</span>`:''}</div></section>
    <details class="scoring-reference"><summary>查看计分说明</summary>${scoreContent()}</details>`;
}
function scoringFooter(){
  const p=scoringPractices[mode],last=p.step===p.lessons.length-1;
  return `<footer class="practice-footer"><button class="text-button" data-learn-tab="${referenceReturn}">稍后再学</button><button class="button primary" data-score-next ${p.done?'':'disabled'}>${last?'完成选学':'下一步'} →</button></footer>`;
}
function quizContent(){
  if(question===quiz.length)return `<div class="quiz-complete"><h3>这五张牌，你都认对了。</h3><p>随时可以回来查牌或重新练习。</p>${returnButton()}<button class="text-button" data-quiz-restart>再认一次</button></div>`;
  const q=quiz[question],correct=answered===q.answer;
  return `<p class="eyebrow">认牌练习 ${question+1} / ${quiz.length}</p><h3 class="lesson-title">这张是什么牌？</h3><div class="quiz-card"><img class="quiz-tile" src="${tileImage(q.code)}" alt="待辨认的麻将牌"><span class="quiz-cover" aria-hidden="true"></span></div><p class="quiz-tip">先遮住角标，试着看图认牌。</p><div class="quiz-choices">${q.choices.map(name=>`<button class="button ${answered===name?(correct?'primary':'secondary'):'secondary'}" data-quiz-answer="${name}" ${correct?'disabled':''}>${name}</button>`).join('')}</div><div class="quiz-feedback" role="status">${answered?correct?`答对了！${q.why}`:'没选对，再看看图案和数字。':''}</div>${correct?'<button class="button primary" data-quiz-next>继续 →</button>':''}`;
}
function practiceContent(){
  const p=activePractice(),lesson=p.lesson,selected=[...p.selected];
  const chapter=(tab==='waits'?waitingChapters(mode):courseChapters(mode)).find(c=>p.step>=c.start&&p.step<c.end);
  const actionable=!['choice','waits'].includes(lesson.kind)&&!p.done;
  const won=p.done&&lesson.id==='round';
  const waitingAnswer=lesson.kind==='waits'&&p.done?(p.previewWait||lesson.answers[0]):null;
  const grouped=waitingAnswer?winningGroups([...lesson.hand.map((code,i)=>({id:'learn-'+i,code})),{id:'waiting-answer',code:waitingAnswer}]):won?winningGroups(lesson.hand.map((code,i)=>({id:'learn-'+i,code}))):null;
  const shownGroups=grouped?grouped.map(g=>({kind:g.kind==='将牌'?'一对':g.kind,codes:g.tiles.map(t=>t.code),added:g.tiles.map(t=>t.id==='waiting-answer')})):lesson.groups?.map(g=>({kind:g.length===3?'一对':new Set(g.slice(1)).size===1?'刻子':'顺子',codes:compactCodes(g)}));
  const cards=p.tileOrder.map(i=>{
    const code=lesson.hand[i];
    const changed=p.done&&lesson.kind==='exchange'&&p.selected.has(i);
    const face=changed?lesson.incoming[selected.indexOf(i)]:code;
    const discarded=p.done&&['discard','riichi'].includes(lesson.kind)&&p.selected.has(i);
    const eligible=lesson.eligible?.includes(code)&&!p.done;
    const drawn=lesson.drawn&&i===lesson.hand.length-1;
    const picked=lesson.kind!=='waits'&&p.selected.has(i);
    return `<button class="practice-tile ${picked?'selected':''} ${eligible?'eligible':''} ${lesson.kind==='riichi'&&!eligible&&!p.done?'muted':''} ${changed?'received':''} ${discarded?'discarded':''} ${drawn?'just-drawn':''}" data-practice-tile="${i}" aria-label="${tileName(face)}${eligible?'，可立直':''}${changed?'，换入':''}${drawn?'，刚摸到':''}" aria-pressed="${picked}" ${actionable?'':'disabled'}><img src="${tileImage(face)}" alt="" draggable="false">${eligible?'<span>可立直</span>':''}${changed?'<span>换入</span>':''}${drawn?'<span>摸到</span>':''}</button>`;
  }).join('');
  let actions='';
  if(!p.done){
    if(lesson.kind==='choice')actions=lesson.choices.map(([value,label])=>`<button class="button ${lesson.choices.length===1?'primary':'secondary'}" data-practice-action="${value}">${label}</button>`).join('');
    else if(lesson.kind==='waits')actions=`<button class="button primary" data-practice-action="confirm" ${p.selected.size?'':'disabled'}>选好了</button>`;
    else if(lesson.kind==='riichi'&&lesson.eligible.includes(lesson.hand[selected[0]]))actions='<button class="button gold" data-practice-action="riichi">立直打出</button><button class="button secondary" data-practice-action="silent">默听打出</button>';
    else if(lesson.confirm)actions=`<button class="button primary" data-practice-action="confirm" ${p.selected.size===lesson.count?'':'disabled'}>${lesson.confirm}${lesson.count>1?`（${p.selected.size}/${lesson.count}）`:''}</button>`;
  }
  const result=p.done?(lesson.meld?`<div class="practice-result"><span>${lesson.meld.length===4?'杠成四张':'组成一组'}</span>${group(lesson.meld[0][0]+lesson.meld.map(c=>c[1]).join(''))}</div>`:p.discarded?`<div class="practice-result"><span>已打出${p.waitingTile?`，听${p.waitingTile}`:''}</span><img src="${tileImage(p.discarded)}" alt="${tileName(p.discarded)}"></div>`:''):'';
  const waitChoices=lesson.kind==='waits'&&!p.done?`<p class="wait-prompt">从这里选出所有能胡的牌</p><div class="wait-candidates" role="group" aria-label="听牌选项">${p.answerOrder.map(i=>`<button class="practice-tile ${p.selected.has(i)?'selected':''}" data-wait-tile="${i}" aria-label="选择${tileName(lesson.candidates[i])}" aria-pressed="${p.selected.has(i)}"><img src="${tileImage(lesson.candidates[i])}" alt=""></button>`).join('')}</div>`:'';
  const waitPreview=waitingAnswer?`<div class="wait-preview" role="group" aria-label="查看胡牌分组"><span>换一张，看怎么分：</span>${lesson.answers.map(c=>`<button class="button secondary" data-wait-preview="${c}" aria-pressed="${waitingAnswer===c}">${tileName(c)}</button>`).join('')}</div>`:'';
  return `<div class="practice-progress"><span>${chapter.title}</span><span>${chapter.end-chapter.start===1&&lesson.stages?`第 ${p.stage+1} / ${lesson.stages.length} 步`:`第 ${p.step-chapter.start+1} / ${chapter.end-chapter.start} 步${lesson.stages?`，动作 ${p.stage+1}/${lesson.stages.length}`:''}`}</span></div>
  <progress class="course-progress" value="${p.completed.size}" max="${p.lessons.length}" aria-label="已完成的教程步骤"></progress>
  <div class="practice-heading"><img src="assets/ui/naidan.webp" alt=""><div><h3 class="lesson-title">${won?'胡了，这手牌完成了！':lesson.title}</h3><p class="learn-lead">${won?'四组牌加一对，分开来就看清楚了。':lesson.instruction}</p></div></div>
  <div class="practice-scene ${tab==='waits'?'waiting-scene':''}">${tab==='waits'?`<p class="wait-context">${lesson.missing?`已定缺${{m:'万',p:'筒',s:'条'}[lesson.missing]}`:'这手没有吃碰'}${!waitingAnswer?'，手里有 13 张牌':''}</p>`:''}${waitPreview}${lesson.river?`<div class="practice-offer"><span>你之前打过</span>${pictures(lesson.river)}</div>`:''}${lesson.offered&&!(p.done&&lesson.meld)?`<div class="practice-offer"><span>${lesson.id==='chi'?'上家':'别人'}刚打出</span><img src="${tileImage(lesson.offered)}" alt="${tileName(lesson.offered)}"></div>`:''}${p.done&&lesson.meld?'':shownGroups?`<div class="learn-groups practice-groups">${shownGroups.map(g=>`<div><div class="learn-group">${g.codes.map((c,i)=>`<img class="${g.added?.[i]?'wait-added':''}" src="${tileImage(c)}" alt="${tileName(c)}${g.added?.[i]?'，补上的牌':''}">`).join('')}</div><small>${g.kind}</small></div>`).join('')}</div>`:`<div class="practice-hand ${lesson.hand.length>9?'long-hand':''}" role="group" aria-label="练习手牌">${cards}</div>`}${waitingAnswer&&lesson.explanations?`<p class="wait-explanation">${lesson.explanations[waitingAnswer]}</p>`:''}${result}${waitChoices}<div class="practice-actions">${actions}</div></div>
  <div class="practice-feedback ${p.correct?'correct':''}" role="status" aria-live="polite">${p.feedback?`<strong>${p.correct?'✓':'再试试'}</strong><span>${p.feedback}</span>`:''}</div>
  `;
}
function practiceFooter(){
  const p=activePractice(),chapter=(tab==='waits'?waitingChapters(mode):courseChapters(mode)).find(c=>p.step>=c.start&&p.step<c.end);
  return `<footer class="practice-footer"><button class="text-button" data-practice-reset>重做这一步</button>${p.step===p.lessons.length-1&&p.done?`<div class="practice-next"><button class="button secondary" ${tab==='waits'?'data-random-start':'data-score-start'}>${tab==='waits'?'随机练习':'选学算分'}</button>${returnButton()}</div>`:`<button class="button primary" data-practice-next ${p.done?'':'disabled'}>${p.step===p.lessons.length-1?'完成练习':p.step+1===chapter.end?'下一课':'下一步'} →</button>`}</footer>`;
}
function render(resetScroll=false){
  const dialog=document.querySelector('#learn-dialog');
  dialog.classList.toggle('learning-waits',['waits','random-waits'].includes(tab));
  dialog.classList.toggle('learning-random',tab==='random-waits');
  dialog.classList.toggle('learning-answer',tab==='random-waits'&&randomPractice().done);
  const scroll=resetScroll?0:dialog.querySelector('.learn-scroll')?.scrollTop||0;
  const focused=document.activeElement;
  const focusKey=focused?.tagName==='BUTTON'?[...focused.attributes].find(a=>a.name.startsWith('data-')):null;
  const references={tiles:()=>`<h3 class="reference-title">认识牌面</h3>${tilesContent()}`,steps:lessonContent,score:scoringContent,quiz:quizContent};
  const inPractice=['practice','waits','random-waits'].includes(tab),returnTo=!inPractice&&['practice','waits','random-waits'].includes(referenceReturn)?referenceReturn:'course';
  const content=tab==='course'?courseContent():tab==='random-waits'?randomWaitingContent(randomPractice()):inPractice?practiceContent():references[tab]();
  dialog.innerHTML=`<header class="learn-header"><div><h2 id="learn-title">跟奶蛋学打牌</h2>${learningContext.liveGame?'<p class="learn-live-note" role="status">对局还在计时。看完点右上角，回去继续打。</p>':''}</div><button class="dialog-x" data-learn-close aria-label="关闭新手教程" autofocus>×</button></header><div class="learn-scroll">${tab!=='course'?`<nav class="course-back"><button class="text-button" data-learn-tab="${returnTo}">← ${returnTo==='course'?'教程目录':'返回练习'}</button><span>${inPractice||tab==='score'?MODES[mode].label:'随时查阅'}</span>${inPractice?'<button class="text-button" data-learn-tab="tiles">查牌面</button>':''}</nav>`:''}<section class="learn-body">${content}</section></div>${tab==='random-waits'?randomWaitingFooter(randomPractice()):inPractice?practiceFooter():tab==='score'?scoringFooter():''}`;
  dialog.querySelector('.learn-scroll').scrollTop=scroll;
  if(focusKey&&!resetScroll)dialog.querySelector(`[${focusKey.name}="${CSS.escape(focusKey.value)}"]`)?.focus({preventScroll:true});
}
export function openLearning(selectedMode='sichuan',context={}){
  learningContext={returnLabel:'去开桌',liveGame:false,...context};
  mode=Object.hasOwn(MODES,selectedMode)?selectedMode:'sichuan';tab='course';
  let dialog=document.querySelector('#learn-dialog');
  if(!dialog){
    dialog=document.createElement('dialog');dialog.id='learn-dialog';dialog.setAttribute('aria-labelledby','learn-title');document.body.append(dialog);
    dialog.addEventListener('click',event=>{
      const b=event.target.closest('button');if(!b||b.disabled)return;
      if(b.hasAttribute('data-learn-patterns')){openPatterns();return;}
      if(b.hasAttribute('data-learn-close')){dialog.close();return;}
      if(b.dataset.learnTab){if(['course','practice','waits','random-waits'].includes(tab))referenceReturn=tab;tab=b.dataset.learnTab;}
      if(b.dataset.learnSuit)suit=b.dataset.learnSuit;
      if(b.dataset.learnMode)mode=b.dataset.learnMode;
      if(b.dataset.quizAnswer)answered=b.dataset.quizAnswer;
      if(b.hasAttribute('data-quiz-next')&&answered===quiz[question]?.answer){question++;answered=null;}
      if(b.hasAttribute('data-quiz-restart')){question=0;answered=null;}
      if(b.hasAttribute('data-waits-start')){const waits=waitingPractices[mode],next=waits.lessons.findIndex((_,i)=>!waits.completed.has(i));waits.go(next<0?0:next);referenceReturn='course';tab='waits';}
      if(b.hasAttribute('data-random-start')){referenceReturn='course';tab='random-waits';randomPractice();}
      if(tab==='random-waits'){
        const random=randomPractice();
        if(b.dataset.randomLevel)random.setLevel(b.dataset.randomLevel);
        if(b.dataset.randomChallenge)random.challenge(Number(b.dataset.randomChallenge));
        if(b.hasAttribute('data-random-tile'))random.select(Number(b.dataset.randomTile));
        if(b.hasAttribute('data-random-submit'))random.submit();
        if(b.hasAttribute('data-random-reveal'))random.reveal();
        if(b.hasAttribute('data-random-next'))random.next();
        if(b.dataset.randomPreview)random.preview(b.dataset.randomPreview);
        if(b.dataset.randomVariant)random.changeVariant(Number(b.dataset.randomVariant));
      }
      const p=activePractice();
      if(b.hasAttribute('data-course-start')){const next=p.lessons.findIndex((_,i)=>!p.completed.has(i));p.go(next<0?0:next);tab='practice';}
      if(b.hasAttribute('data-course-chapter')){const c=courseChapters(mode)[Number(b.dataset.courseChapter)];const next=p.lessons.findIndex((_,i)=>i>=c.start&&i<c.end&&!p.completed.has(i));if(p.go(next<0?c.start:next))tab='practice';}
      if(b.hasAttribute('data-practice-tile'))p.select(Number(b.dataset.practiceTile));
      if(b.hasAttribute('data-wait-tile'))p.select(Number(b.dataset.waitTile));
      if(b.hasAttribute('data-practice-action'))p.submit(b.dataset.practiceAction);
      if(b.hasAttribute('data-practice-next'))p.next();
      if(b.hasAttribute('data-practice-reset'))p.reset();
      if(b.hasAttribute('data-wait-preview')&&p.done&&p.lesson.answers?.includes(b.dataset.waitPreview))p.previewWait=b.dataset.waitPreview;
      if(b.hasAttribute('data-score-start')){const score=scoringPractices[mode],next=score.lessons.findIndex((_,i)=>!score.completed.has(i));referenceReturn=['practice','waits','random-waits'].includes(tab)?tab:'course';score.go(next<0?0:next);tab='score';}
      if(b.dataset.scoreAnswer)scoringPractices[mode].submit(b.dataset.scoreAnswer);
      if(b.hasAttribute('data-score-next')){const score=scoringPractices[mode];if(score.done){if(score.step===score.lessons.length-1)tab=referenceReturn;else score.next();}}
      saveProgress();
      render(['data-learn-tab','data-learn-mode','data-course-start','data-course-chapter','data-practice-next','data-score-start','data-score-next','data-waits-start','data-random-start','data-random-level','data-random-challenge','data-random-next','data-random-reveal'].some(a=>b.hasAttribute(a))||(b.hasAttribute('data-random-submit')&&randomPractice().done));
    });
  }
  render(true);if(!dialog.open)dialog.showModal();
}
