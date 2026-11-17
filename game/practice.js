import {compactCodes,tileName} from './tiles.js';
import {mcrExercises} from './mcr-guide.js';

const common=[
  {id:'recognize',title:'先和三筒打个招呼',instruction:'点一下三筒。圆眼睛是筒子，数一数有几个。',hand:['m3','p3','s3','s1'],kind:'recognize',target:'p3',success:'对啦，三只圆眼睛就是三筒。奶狗是万子，奶鼠竹节是条子，奶鸡是一条。'},
  {id:'sequence',title:'亲手凑一组顺子',instruction:'选出同一花色、数字连续的三张牌，再确认。',hand:compactCodes('m123p25s8'),kind:'sequence',count:3,confirm:'组成顺子',success:'一二三万组成一组顺子。常见胡牌需要四组顺子或刻子，再加一对；七对等特殊牌型另算。'}
];
export const exercises={
  mcr:mcrExercises,
  sichuan:[...common,
    {id:'exchange',title:'换三张，选同一门',instruction:'从这副手牌选三张同花色牌，交给另一家。选中的牌可以再点一下取消。',hand:compactCodes('m149p23456s23456'),kind:'exchange',count:3,confirm:'确认换三张',incoming:compactCodes('p789'),success:'三张同花色，交换成功！亮起来的是换入的牌。实战中等四家选好，再按这一局的交换方向一起换。'},
    {id:'missing',title:'给这副牌定个缺',instruction:'这手牌万子最少。试着选择万子作为缺门。',hand:compactCodes('m19p123456s23456'),kind:'choice',choices:[['m','缺万'],['p','缺筒'],['s','缺条']],answer:'m',hint:'这手牌只有两张万子，先练习定缺万。定缺后要把万子全部打完。',success:'已定缺万。本局有万子时必须先打万子，不能碰杠万子，留着万子也不能胡。'},
    {id:'discard',title:'有缺门，先把它打出去',instruction:'你已经定缺万。摸牌后还有一张九万，选中它，再点“打出”。',hand:compactCodes('m9p234567s2345678'),kind:'discard',target:'m9',count:1,confirm:'打出',success:'九万打出，缺门清空。之后每轮摸一张、打出一张，往能成组的牌靠拢。'},
    {id:'pong',title:'别人打出五筒，怎么接？',instruction:'新场景：你手里有两张五筒，对家刚打出一张五筒。试着把它们组成刻子。',hand:compactCodes('p55'),offered:'p5',kind:'choice',choices:[['pong','碰'],['chi','吃'],['kong','杠']],answer:'pong',meld:compactCodes('p555'),hint:'两张五筒加上别人打出的五筒，正好可以碰。川麻不能吃；杠要凑齐四张。',success:'碰成五筒刻子，接下来还要打出一张手牌。川麻可以碰、杠，不能吃。'},
    {id:'win',title:'摸到最后一张，胡了！',instruction:'新场景：已定缺条，手中没有条子。最后一张五筒是自己摸到的，四组牌加一对已齐，点“自摸”。',hand:compactCodes('m123p45678923455'),kind:'choice',choices:[['tsumo','自摸'],['pass','过']],answer:'tsumo',hint:'这副牌已经凑齐四组顺子和一对五筒，可以自摸胡牌。',success:'自摸成功！系统自动结算。血战中你停止本局摸打和后续付款，其他人继续打；三家胡或牌摸完后结束。'}
  ],
  riichi:[...common,
    {id:'riichi',title:'先选牌，再宣告立直',instruction:'这是门清手牌。点一张金边牌，再点“立直打出”。只有选对弃牌，立直按钮才出现。',hand:compactCodes('m123p456s234678z12'),kind:'riichi',eligible:['z1','z2'],count:1,success:'立直成功，交出 1000 点立直棒，等待和牌！实战中也可以选“默听打出”，继续保持普通听牌。'},
    {id:'chi',title:'上家出五万，接成顺子',instruction:'新场景：你还没有立直，手里有三万、四万，上家打出五万。选一个操作。',hand:compactCodes('m34'),offered:'m5',kind:'choice',choices:[['chi','吃'],['pong','碰'],['kong','杠']],answer:'chi',meld:compactCodes('m345'),hint:'三、四、五万可以组成顺子，所以选吃。吃只能接上家；碰要凑三张相同牌。',success:'吃成三四五万。吃、碰、明杠会破坏门清，不能再立直；开口前先想好用什么役和牌。'},
    {id:'yaku',title:'有宝牌，就能和吗？',instruction:'日麻必须至少有一个役。下面哪一项可以单独提供一个役？',hand:compactCodes('z777'),kind:'choice',choices:[['dora','只有宝牌'],['dragon','红中刻子'],['shape','只要牌型齐']],answer:'dragon',hint:'宝牌只加番，不算役。白、发、中组成刻子或杠，可以获得役牌。',success:'红中刻子是“役牌”，即使吃碰后也能提供役。宝牌只加番，不能让无役手牌和牌。'},
    {id:'furiten',title:'振听时，先放过这张',instruction:'你正在等三筒或六筒，但自己以前打过三筒。别人现在打出六筒，该怎么做？',hand:compactCodes('p45'),offered:'p6',river:compactCodes('p3'),kind:'choice',choices:[['ron','荣和'],['pass','过，等自己摸牌']],answer:'pass',hint:'自己的弃牌中有当前等待的牌，就处于振听。即使别人打出另一张等待牌，也不能荣和。',success:'这次要过。振听时不能荣和，但仍然可以自摸；系统会检查振听，不会显示非法和牌操作。'},
    {id:'win',title:'门清自摸，完成这一手',instruction:'新场景：你没有吃碰，最后一张东风由自己摸到。手牌已齐，选择自摸。',hand:compactCodes('m123p456s234678z11'),kind:'choice',choices:[['tsumo','自摸'],['discard','继续打牌']],answer:'tsumo',hint:'门清状态下自己摸到和牌张，可以用“门前清自摸和”这个役和牌。',success:'自摸成功！结算会列出役、番符和四家增减，庄闲、本场与立直棒都会自动计入。'}
  ]
};

export class Practice {
  constructor(mode='sichuan'){this.mode=Object.hasOwn(exercises,mode)?mode:'sichuan';this.step=0;this.completed=new Set();this.reset();}
  get lessons(){return exercises[this.mode];}
  get lesson(){const lesson=this.lessons[this.step];return lesson.stages?{...lesson,...lesson.stages[this.stage]}:lesson;}
  reset(){this.stage=0;this.selected=new Set();this.done=false;this.feedback='';this.correct=false;this.discarded=null;}
  select(index){
    const lesson=this.lesson;
    if(this.done||!Number.isInteger(index)||!lesson.hand[index]||lesson.kind==='choice')return;
    this.feedback='';this.correct=false;
    if(lesson.kind==='recognize'){this.selected=new Set([index]);return this.submit('recognize');}
    if(this.selected.has(index)){this.selected.delete(index);return;}
    if(lesson.count===1)this.selected.clear();
    if(this.selected.size===lesson.count){this.feedback=`已经选了 ${lesson.count} 张，点一下已选的牌可以取消。`;return;}
    this.selected.add(index);
  }
  submit(action){
    if(this.done)return;
    const lesson=this.lesson,tiles=[...this.selected].map(i=>lesson.hand[i]);
    let valid=false,hint='再试一次。';
    if(lesson.kind==='recognize'){valid=tiles[0]===lesson.target;hint=`这一步找的是${tileName(lesson.target)}，看看牌面和左上角名称。`;}
    if(lesson.kind==='sequence'){
      const values=tiles.map(t=>+t[1]).sort((a,b)=>a-b);
      valid=tiles.length===3&&tiles.every(t=>t[0]===tiles[0][0]&&t[0]!=='z')&&values[1]===values[0]+1&&values[2]===values[1]+1;
      hint='顺子要同花色、三个连续数字。试试一万、二万、三万。';
    }
    if(lesson.kind==='exchange'){valid=tiles.length===3&&tiles.every(t=>t[0]===tiles[0][0]);hint='换三张必须是同一花色的三张牌，不能把万、筒、条混在一起。';}
    if(lesson.kind==='discard'){valid=tiles.length===1&&tiles[0]===lesson.target;hint=`请先打出${tileName(lesson.target)}。`;}
    if(lesson.kind==='riichi'){
      valid=tiles.length===1&&lesson.eligible.includes(tiles[0])&&action==='riichi';
      hint=action==='silent'?'这是默听，会保留普通听牌。这一步练习立直，请再点“立直打出”。':'先选一张有金边的字牌，打出后才能听牌并立直。';
    }
    if(lesson.kind==='choice'){valid=action===lesson.answer;hint=lesson.hint;}
    this.correct=valid;this.feedback=valid?lesson.success:hint;
    if(valid&&lesson.stages&&this.stage<lesson.stages.length-1){this.stage++;this.selected.clear();return;}
    if(valid){this.done=true;this.completed.add(this.step);if(['discard','riichi'].includes(lesson.kind))this.discarded=tiles[0];}
  }
  go(index){
    const unlocked=this.lessons.findIndex((_,i)=>!this.completed.has(i));
    if(!Number.isInteger(index)||index<0||index>=this.lessons.length||(unlocked>=0&&index>unlocked))return false;
    this.step=index;this.reset();return true;
  }
  next(){return this.done&&this.go(this.step+1);}
  get waitingTile(){return this.lesson.kind==='riichi'&&this.discarded?tileName(this.discarded==='z1'?'z2':'z1'):null;}
}
