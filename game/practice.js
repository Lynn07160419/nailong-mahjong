import {compactCodes,tileName} from './tiles.js';
import {mcrExercises} from './mcr-guide.js';

const common=[
  {id:'recognize',title:'认一认万、筒、条',instruction:'下面哪张是三筒？筒子画的是圆眼睛，数一数就知道。',hand:['m3','p3','s3','s1'],kind:'recognize',target:'p3',success:'对，三只眼睛是三筒。奶狗代表万子，奶鼠竹节代表条子，奶鸡是一条。'},
  {id:'sequence',title:'三个连续数字，凑成顺子',instruction:'选出一万、二万、三万，再点“组成顺子”。顺子要同一种花色，数字连续。',hand:compactCodes('m123p25s8'),target:compactCodes('m123'),kind:'sequence',count:3,confirm:'组成顺子',success:'一二三万就是一组顺子。二三四、三四五也可以，但不能混用不同花色。'},
  {id:'matching',title:'相同的牌，怎么成组？',kind:'triplet',hand:compactCodes('p555m5s5'),stages:[
    {instruction:'选出三张五筒。三张完全一样的牌，叫刻子。',kind:'triplet',hand:compactCodes('p555m5s5'),count:3,confirm:'组成刻子',success:'三张五筒组成刻子。接着看看对子。'},
    {instruction:'这次选出两张八条。两张完全一样的牌，叫对子。',kind:'pair',hand:compactCodes('s88p8m8'),count:2,confirm:'组成对子',success:'两张八条是一对。记住：三张一样叫刻子，两张一样叫对子。'}
  ]},
  {id:'shape',title:'怎样才算把牌凑齐？',instruction:'看看下面这手牌：三组顺子、一组刻子，再加一对。普通胡牌要凑成什么样？',hand:compactCodes('m123777p45678922'),groups:['m123','m777','p456','p789','p22'],kind:'choice',choices:[['four','四组牌，加一对'],['three','三组牌，加两对']],answer:'four',hint:'把牌分开数一数：一二三万、三个七万、四五六筒、七八九筒，还有一对二筒。',success:'普通胡牌就是四组顺子或刻子，再加一对。七对等特殊牌型另算；接下来学你选的玩法，还有哪些胡牌条件。'}
];
const roundLesson=(mode)=>{
  const sc=mode==='sichuan',base=sc?'m123456p2227779':'m123p456s234678z1',extra=sc?'m9':'z2',winning=sc?'p9':'z1';
  return {id:'round',title:'从摸牌到胡牌，自己试一手',kind:'choice',hand:compactCodes(base),stages:[
    {kind:'choice',hand:compactCodes(base),instruction:sc?'你已经定缺条，手里也没有条子。现在有 13 张牌，轮到你摸牌。':'你没有吃碰，现在有 13 张牌。轮到你摸牌。',choices:[['draw','摸一张']],answer:'draw',success:`摸到${tileName(extra)}，现在有 14 张牌。`},
    {kind:'discard',hand:[...compactCodes(base),extra],drawn:extra,target:extra,count:1,confirm:'打出',instruction:`刚摸到的${tileName(extra)}放在最右边。它没和其他牌搭上，点选它，再点“打出”。`,success:`打出${tileName(extra)}，手里回到 13 张。现在就等${tileName(winning)}了。`},
    {kind:'choice',hand:compactCodes(base),instruction:`其他三家打完，又轮到你。只差一张${tileName(winning)}就能凑齐，继续摸牌。`,choices:[['draw','摸一张']],answer:'draw',success:`摸到${tileName(winning)}，可以自摸！`},
    {kind:'choice',hand:[...compactCodes(base),winning],drawn:winning,instruction:sc?'九筒摸到了！四组牌加一对，缺门也已经打完。点“自摸”胡牌。':'东风摸到了！四组顺子加一对，而且一直没有吃碰，可以用“门清自摸”这个役胡牌。',choices:[['tsumo','自摸'],['pass','跳过']],answer:'tsumo',hint:'这手牌已经满足胡牌条件。最后一张是自己摸到的，所以选“自摸”。',success:sc?'胡了！你的手牌先保密，不再摸打，也不参与后面的付分。从你的下家继续，跳过已经胡的人。等三家胡牌或牌摸完，再一起亮牌、结算胡牌分。':'胡了！结算会显示役名、番符和每个人的分数变化。你可以先和机器人打一桌，不用自己算点数。'}
  ]};
};
export const exercises={
  mcr:[...common,...mcrExercises],
  sichuan:[...common,
    {id:'exchange',title:'先选三张，换给别人',instruction:'开局要换三张。选三张同花色的牌，再点“确认换三张”。再点一次可以取消选中。',hand:compactCodes('m149p23456s23456'),kind:'exchange',count:3,confirm:'确认换三张',incoming:compactCodes('p789'),success:'换好了，亮起来的是收到的牌。实战要等四家都选好，再按这一局的方向一起交换。'},
    {id:'missing',title:'选一门，这局把它打完',instruction:'万、筒、条要选一门定缺。这手牌只有两张万子，试试“缺万”。',hand:compactCodes('m19p123456s23456'),kind:'choice',choices:[['m','缺万'],['p','缺筒'],['s','缺条']],answer:'m',hint:'这次练习选万子，它只有两张。定缺后，这一门的牌要全部打完。',success:'定缺万。本局只要手里有万子，就必须先打万子，不能碰杠万子，也不能留着万子胡牌。'},
    {id:'discard',title:'先打完缺门的牌',instruction:'已经定缺万，手里还剩一张九万。选中它，再点“打出”。',hand:compactCodes('m9p234567s2345678'),kind:'discard',target:'m9',count:1,confirm:'打出',success:'九万打出了，手里没有缺门牌了。接下来每轮摸一张、打一张，尽量留下能成组的牌。'},
    {id:'pong',title:'别人打出五筒，可以碰',instruction:'你有两张五筒，别人刚打出第三张。选“碰”，把它们凑成刻子。',hand:compactCodes('p55'),offered:'p5',kind:'choice',choices:[['pong','碰'],['chi','吃'],['kong','杠']],answer:'pong',meld:compactCodes('p555'),hint:'两张加上别人打出的一张，正好三张，可以碰。川麻不能吃。',success:'碰好后还要打出一张手牌。能碰时也可以跳过，保留原来的牌组。'},
    {id:'kong',title:'四张一样，可以杠',instruction:'这次手里有三张八条，别人打出第四张。试试“杠”。',hand:compactCodes('s888'),offered:'s8',kind:'choice',choices:[['kong','杠'],['pass','跳过']],answer:'kong',meld:compactCodes('s8888'),hint:'三张八条加上别人这张，正好四张，可以杠。',success:'杠后补摸一张，再决定打哪张。杠也可以跳过；川麻的杠分会自动计算。'},
    roundLesson('sichuan')
  ],
  riichi:[...common,
    {id:'chi',title:'上家的牌，可以吃成顺子',instruction:'你有三万、四万，上家打出五万。选“吃”，凑成三四五万。',hand:compactCodes('m34'),offered:'m5',kind:'choice',choices:[['chi','吃'],['pong','碰'],['pass','跳过']],answer:'chi',meld:compactCodes('m345'),hint:'吃只能接上家的牌，而且要组成同花色的顺子。',success:'吃好了。吃、碰、明杠以后就不能立直；如果想保留门清，也可以跳过。碰要三张相同，杠要四张相同，杠后会补牌。'},
    {id:'yaku',title:'日麻要有“役”才能胡',instruction:'“役”是符合特定条件的牌型或胡牌方式。下面哪一种能算役？',hand:compactCodes('z777'),kind:'choice',choices:[['dora','只有宝牌'],['dragon','三张红中'],['shape','只把牌凑齐']],answer:'dragon',hint:'三张红中组成刻子，是“役牌”。宝牌只加番，不能代替役。',success:'三张红中是役牌，吃碰后也算。三张白板、三张发财，以及自己的风和场风，也可以算役牌。'},
    {id:'riichi',title:'先选好打哪张，再立直',instruction:'这手牌没有吃碰。金边牌打出去就能听牌：选一张，再点“立直打出”。',hand:compactCodes('m123p456s234678z12'),kind:'riichi',eligible:['z1','z2'],count:1,success:'立直了，先交 1000 点。之后通常只能打出刚摸的牌，等胡牌；立直本身就是一个役。'},
    {id:'dora',title:'宝牌加分，但不能代替役',instruction:'牌桌上方会直接显示宝牌。即使手里有宝牌，还需要至少一个役才能胡吗？',hand:compactCodes('p5'),kind:'choice',choices:[['yes','需要，宝牌只加番'],['no','不需要']],answer:'yes',hint:'先有役，才能胡。宝牌只在胡牌时增加番数。',success:'对，有役才能胡。手里每张宝牌再加一番；里宝牌要等立直胡牌后才会揭开。'},
    {id:'furiten',title:'自己打过的听牌，会造成振听',instruction:'你在等三筒或六筒，但自己打过三筒。别人现在打出六筒，能胡吗？',hand:compactCodes('p45'),offered:'p6',river:compactCodes('p3'),kind:'choice',choices:[['ron','荣和'],['pass','跳过，等自己摸']],answer:'pass',hint:'自己打过三筒，就不能胡别人打出的三筒或六筒。这叫振听。',success:'这次要跳过。振听时不能胡别人的牌，但仍能自摸。放过能胡的牌，也会造成振听。'},
    roundLesson('riichi')
  ]
};
export function courseChapters(mode){
  const list=exercises[mode]||exercises.sichuan;
  return [
    {title:'认识牌和胡牌',description:'万筒条、顺子刻子、四组加一对',start:0,end:common.length},
    {title:mode==='riichi'?'日麻怎么打':mode==='mcr'?'国标怎么打':'四川血战怎么打',description:mode==='riichi'?'吃牌、有役、立直、宝牌和振听':mode==='mcr'?'补花、吃牌、八分起胡和算分':'换三张、定缺，再试试碰和杠',start:common.length,end:list.length-1},
    {title:'自己试打一手',description:'摸一张，打一张，一直试到胡牌',start:list.length-1,end:list.length}
  ];
}

// Small selection exercises mix the answer into the distractors. Full practice
// hands retain their playing order, including the drawn tile on the right.
function exerciseTileOrder(lesson,previous){
  const natural=lesson.hand.map((_,i)=>i);
  if(!['recognize','sequence','triplet','pair'].includes(lesson.kind)||natural.length>6)return natural;
  const targets=new Set(lesson.target?[lesson.target].flat():lesson.hand.filter(code=>lesson.hand.filter(c=>c===code).length>=lesson.count));
  const signature=order=>order.map(i=>lesson.hand[i]).join(',');
  const old=signature(previous||natural),candidates=new Map();
  // At most six tiles: enumerate distinct visible arrangements, so an answer
  // group never forms one ready-made block and a reset cannot repeat the layout.
  const arrange=(order,remaining)=>{
    if(remaining.length){for(const i of remaining)arrange([...order,i],remaining.filter(j=>j!==i));return;}
    const key=signature(order);if(key===old)return;
    const positions=order.flatMap((i,p)=>targets.has(lesson.hand[i])?[p]:[]);
    if(positions.length===1&&positions[0]===0)return;
    if(positions.length>1&&positions.at(-1)-positions[0]+1===positions.length)return;
    candidates.set(key,order);
  };
  arrange([],natural);
  const choices=[...candidates.values()];
  return choices[Math.floor(Math.random()*choices.length)]||natural;
}

export class Practice {
  constructor(mode='sichuan',lessons=null){this.mode=Object.hasOwn(exercises,mode)?mode:'sichuan';this.lessonSet=lessons;this.step=0;this.completed=new Set();this.reset();}
  get lessons(){return this.lessonSet||exercises[this.mode];}
  get lesson(){const lesson=this.lessons[this.step];return lesson.stages?{...lesson,...lesson.stages[this.stage]}:lesson;}
  get tileOrder(){
    const key=`${this.step}:${this.stage}`,previous=this.tileLayout;
    if(previous?.key!==key||previous.revision!==this.layoutRevision)this.tileLayout={key,revision:this.layoutRevision,order:exerciseTileOrder(this.lesson,previous?.key===key?previous.order:null)};
    return this.tileLayout.order;
  }
  get answerOrder(){
    const key=`${this.step}:${this.stage}`,previous=this.answerLayout;
    if(previous?.key!==key||previous.revision!==this.layoutRevision){
      const lesson=this.lesson,old=previous?.key===key?previous.order:null;
      let order=exerciseTileOrder({kind:'sequence',hand:lesson.candidates,target:lesson.answers},old);
      if(order.length>6)for(let attempt=0;attempt<32;attempt++){
        order=lesson.candidates.map((_,i)=>i);
        for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
        const answerPositions=order.flatMap((idx,i)=>lesson.answers.includes(lesson.candidates[idx])?[i]:[]);
        if(order.join(',')!==old?.join(',')&&answerPositions.at(-1)-answerPositions[0]+1>answerPositions.length)break;
      }
      this.answerLayout={key,revision:this.layoutRevision,order};
    }
    return this.answerLayout.order;
  }
  reset(){this.stage=0;this.layoutRevision=(this.layoutRevision||0)+1;this.selected=new Set();this.done=false;this.feedback='';this.correct=false;this.discarded=null;this.previewWait=null;}
  select(index){
    const lesson=this.lesson;
    const pool=lesson.kind==='waits'?lesson.candidates:lesson.hand;
    if(this.done||!Number.isInteger(index)||!pool[index]||lesson.kind==='choice')return;
    this.feedback='';this.correct=false;
    if(lesson.kind==='recognize'){this.selected=new Set([index]);return this.submit('recognize');}
    if(this.selected.has(index)){this.selected.delete(index);return;}
    if(lesson.count===1)this.selected.clear();
    if(this.selected.size===lesson.count){this.feedback=`已经选了 ${lesson.count} 张，点一下已选的牌可以取消。`;return;}
    this.selected.add(index);
  }
  submit(action){
    if(this.done)return;
    const lesson=this.lesson,tiles=[...this.selected].map(i=>(lesson.kind==='waits'?lesson.candidates:lesson.hand)[i]);
    let valid=false,hint='再试一次。';
    if(lesson.kind==='recognize'){valid=tiles[0]===lesson.target;hint=`这一步找的是${tileName(lesson.target)}，看看牌面和左上角名称。`;}
    if(lesson.kind==='sequence'){
      const values=tiles.map(t=>+t[1]).sort((a,b)=>a-b);
      valid=tiles.length===3&&tiles.every(t=>t[0]===tiles[0][0]&&t[0]!=='z')&&values[1]===values[0]+1&&values[2]===values[1]+1;
      hint='顺子要同花色、数字连续。试试一万、二万、三万。';
    }
    if(['triplet','pair'].includes(lesson.kind)){valid=tiles.length===lesson.count&&tiles.every(t=>t===tiles[0]);hint=`选出 ${lesson.count} 张完全相同的牌，数字和花色都要一样。`;}
    if(lesson.kind==='exchange'){valid=tiles.length===3&&tiles.every(t=>t[0]===tiles[0][0]);hint='换三张必须是同一花色的三张牌，不能把万、筒、条混在一起。';}
    if(lesson.kind==='discard'){valid=tiles.length===1&&tiles[0]===lesson.target;hint=`请先打出${tileName(lesson.target)}。`;}
    if(lesson.kind==='riichi'){
      valid=tiles.length===1&&lesson.eligible.includes(tiles[0])&&action==='riichi';
      hint=action==='silent'?'默听就是不宣告立直。这一步先练习立直，请点“立直打出”。':'先选一张金边牌，打出后就能听牌并立直。';
    }
    if(lesson.kind==='choice'){valid=action===lesson.answer;hint=lesson.hint;}
    if(lesson.kind==='waits'){
      valid=tiles.length===lesson.answers.length&&lesson.answers.every(code=>tiles.includes(code));
      hint=lesson.hint;
    }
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
