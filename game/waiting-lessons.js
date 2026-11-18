import {compactCodes} from './tiles.js';

const common=[
  {id:'wait-two-sides',title:'先把已经成组的牌放一边',hand:'m111444777p2355',candidates:['p2','p4','p3','p1','p5'],answers:['p1','p4'],
    instruction:'听牌，就是再来一张合适的牌就能胡。把下面能胡的牌都选出来，别漏选。',
    hint:'三个一万、三个四万、三个七万已经成组，还有一对五筒。看看剩下的二筒、三筒能接哪两张。',
    success:'一筒能凑成一二三筒，四筒能凑成二三四筒。两头都能接，叫“两面听”。'},
  {id:'wait-edge',title:'一和二，只有一头能接',hand:'m111444777p1255',candidates:['p1','p4','p3','p2'],answers:['p3'],
    instruction:'这次剩下的是一筒、二筒。下面哪张能把整手牌补齐？',
    hint:'没有零筒。一筒、二筒要凑顺子，只能往三筒那头接。',success:'只听三筒，补成一二三筒。这叫“边张听”。八九只能等七，也是一样的道理。'},
  {id:'wait-middle',title:'中间空了一格，就等中间那张',hand:'m111444777p2455',candidates:['p5','p2','p1','p3','p4'],answers:['p3'],
    instruction:'二筒、四筒中间空了一格。哪张牌能让这手牌凑齐？',
    hint:'二筒和四筒不连续，中间还缺三筒。',success:'只听三筒，补成二三四筒。这叫“坎张听”，也就是等中间那张。'},
  {id:'wait-pair',title:'四组已经够了，还差一对',hand:'m111444777p2348',candidates:['p5','p8','p2','p7'],answers:['p8'],
    instruction:'先数一数：四组牌已经有了。最后这张八筒，还需要谁来和它配对？',
    hint:'顺子和刻子已经够四组，不用再找第五组。现在缺的是一对。',success:'只听八筒。再来一张八筒就凑成一对，这叫“单钓”。'},
  {id:'wait-two-pairs',title:'有两对时，两边都可能胡',hand:'m111444777p2288',candidates:['p1','p8','p3','p2','p7'],answers:['p2','p8'],
    instruction:'现在有两对：二筒和八筒。哪几张能让其中一对变成刻子，另一对留作对子？',
    hint:'再来二筒，是三个二筒加一对八筒；再来八筒，也试着这样分一分。',success:'二筒、八筒都能胡。一边变成刻子，另一边当对子，叫“双碰听”。'},
  {id:'wait-seven-pairs',title:'七对不按四组加一对来数',hand:'m11335577p22448',candidates:['p2','p7','p8','p4','m7'],answers:['p8'],
    instruction:'这手已经有六对，八筒还单着。哪张牌能把它凑成七对？',
    hint:'先一对一对数，不用给这手牌硬凑顺子。',success:'再来八筒就是七对，也能胡。看听牌时，除了四组加一对，也别忘了七对这样的牌型。'},
  {id:'wait-three-sides',title:'顺子连在一起，不只听两头',hand:'m111444p2345567',anchor:true,candidates:['p1','p2','p3','p4','p5','p6','p7','p8','p9'],answers:['p2','p5','p8'],
    instruction:'先放好两组三张一样的牌，再看二三四五五六七筒。别急着认定哪三张是顺子，试试换一种分法，把能胡的牌都选出来。',
    hint:'五筒既可以留作对子，也可以拆开凑顺子。试着让二筒或五筒当对子，再看看另一边缺什么。',
    success:'二筒、五筒、八筒都能胡。对子不是固定的，顺子也可以重新搭配。点一下每个答案，看看同一手牌怎样换一种分法。',
    explanations:{p2:'二二筒作对子，剩下三四五、五六七两组顺子。',p5:'五五筒作对子，剩下二三四、五六七两组顺子。',p8:'五五筒作对子，剩下二三四、六七八两组顺子。'}},
  {id:'wait-four-sides',title:'三个一样的，也不一定要当刻子',hand:'m111444p2223345',anchor:true,candidates:['p1','p2','p3','p4','p5','p6','p7','p8','p9'],answers:['p1','p3','p4','p6'],
    instruction:'现在是二二二三三四五筒。要是把三个二筒绑在一起，就会漏掉一些答案。试着拆开它们，找齐能胡的牌。',
    hint:'保留二二二这个刻子时，可以等三筒、六筒。再试着只留两个二筒作对子，第三个拿去凑顺子。',
    success:'一筒、三筒、四筒、六筒都能胡，一共四种。三个二筒可以作刻子，也可以拆成一对，再拿一张去凑顺子。',
    explanations:{p1:'把二二筒留作对子，一二三筒、三四五筒各成一组。',p3:'二二二筒作刻子，三三筒作对子，剩下三四五筒作顺子。',p4:'二二筒作对子，二三四筒、三四五筒各成一组。',p6:'二二二筒作刻子，三三筒作对子，四五六筒作顺子。'}},
  {id:'wait-five-sides',title:'这次，试着找齐五种听牌',hand:'m111444p2223456',anchor:true,candidates:['p1','p2','p3','p4','p5','p6','p7','p8','p9'],answers:['p1','p3','p4','p6','p7'],
    instruction:'二二二三四五六筒，只差一张就能胡。先把二筒当刻子看一遍，再当对子看一遍；三四五六也别只认一种分法。',
    hint:'二二二作刻子时，三四五六可以等两头配对；二二作对子时，剩下的二三四五六可以重新分成顺子。',
    success:'一、三、四、六、七筒都能胡。认听牌时，多问一句：这组刻子能不能拆？对子能不能换？这样才不容易漏听。',
    explanations:{p1:'二二筒作对子，另一个二筒和一三凑顺子，再留四五六。',p3:'二二二筒作刻子，三三筒作对子，四五六筒作顺子。',p4:'二二筒作对子，剩下二三四、四五六两组顺子。',p6:'二二二筒作刻子，六六筒作对子，三四五筒作顺子。',p7:'二二筒作对子，剩下二三四、五六七两组顺子。'}},
  {id:'wait-five-transfer',title:'换一手牌，自己再找一次',hand:'m111444p3334567',anchor:true,candidates:['p1','p2','p3','p4','p5','p6','p7','p8','p9'],answers:['p2','p4','p5','p7','p8'],
    instruction:'这回不提示有几种。三三三四五六七筒，哪些牌进来能胡？每试一张，都检查整手能不能分成四组加一对。',
    hint:'别把上一题的数字直接搬过来。三筒可以作刻子，也可以作对子；剩下的顺子跟着重新分。',
    success:'二、四、五、七、八筒都能胡。多面听不是背几个数字，而是换着分组，检查每一种可能。',
    explanations:{p2:'三三筒作对子，二三四筒、五六七筒各成一组。',p4:'三三三筒作刻子，四四筒作对子，五六七筒作顺子。',p5:'三三筒作对子，三四五筒、五六七筒各成一组。',p7:'三三三筒作刻子，七七筒作对子，四五六筒作顺子。',p8:'三三筒作对子，三四五筒、六七八筒各成一组。'}},
  {id:'wait-not-ready',title:'看着快齐了，也可能还没听',kind:'choice',hand:'m111444777p1258',choices:[['p3','三筒'],['p5','五筒'],['none','还没听牌']],answer:'none',
    instruction:'下面三组万子已经齐了，但筒子是一、二、五、八。现在听什么？',
    hint:'加一张三筒虽然能凑一二三，五筒和八筒却还配不成一对。',success:'还没听牌。不能只看一处补好了，还要检查整手是不是四组加一对。'}
];
const checks={
  sichuan:{id:'wait-rule-missing',title:'缺门没打完，还不能算听牌',hand:'m111444777p2355',missing:'p',choices:[['yes','听一筒、四筒'],['no','还没听，先打完筒子']],answer:'no',
    instruction:'这次改成定缺筒。虽然一筒、四筒能把牌型补齐，现在能胡吗？',hint:'定缺的那一门不能留在胡牌的手牌里。',success:'还不能胡。川麻要先打完缺门，再看剩下的牌听什么。'},
  riichi:{id:'wait-rule-furiten',title:'听这张，不一定能胡别人打的',hand:'m111444777p2355',river:['p1'],choices:[['ron','能胡四筒'],['self','不能胡别人，仍可自摸']],answer:'self',
    instruction:'你听一筒、四筒，但自己打过一筒。别人现在打四筒，能胡吗？',hint:'自己打过的牌只要包含一张听牌，就会振听，不是只禁胡打过的那一张。',success:'不能胡别人打的四筒，但自己摸到一筒或四筒仍能胡。这就是振听，所以认出听牌后，也要看一眼自己打过什么。'},
  mcr:{id:'wait-rule-points',title:'牌型能补齐，还要看够不够八分',hand:'m123456p123s45z22',choices:[['yes','补齐就能胡'],['no','还要看是否够八分']],answer:'no',
    instruction:'三条或六条能把这手牌补齐。国标里，是不是拿到其中一张就一定能胡？',hint:'花牌不能用来凑起胡的八分，牌型齐了也要检查番种分。',success:'还要看是否够八分。这手普通摸牌、接别人打牌时都不够，不能只看形状。实战里，系统会区分能胡的牌和还差分的牌。'}
};

export const waitingExercises=Object.fromEntries(Object.keys(checks).map(mode=>[mode,
  [...common.slice(0,6),common.find(l=>l.id==='wait-not-ready'),...common.slice(6).filter(l=>l.id!=='wait-not-ready'),checks[mode]].map(lesson=>({
    kind:'waits',confirm:'选好了',missing:mode==='sichuan'?'s':undefined,
    ...lesson,...(lesson.choices?{kind:'choice'}:{}),hand:compactCodes(lesson.anchor&&mode!=='sichuan'?lesson.hand.replace('m111444','z555666'):lesson.hand)
  }))
]));

export function waitingChapters(mode){
  const lessons=waitingExercises[mode],middle=lessons.findIndex(l=>l.id==='wait-three-sides'),high=lessons.findIndex(l=>l.id==='wait-five-sides');
  return [{title:'初级：认出基本听牌',start:0,end:middle},{title:'进阶：换组合找听牌',start:middle,end:high},{title:'高级：多面听与实战检查',start:high,end:lessons.length}];
}
