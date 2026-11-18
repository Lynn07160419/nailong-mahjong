import {sortCodes} from './tiles.js';
import {waitingShapes} from './waiting-shapes.js';
import {WAIT_CODES,structuralWaits,waitingGroupVariants} from './waiting-solver.js';

export const waitingLevels={beginner:{label:'初级',min:1,max:2},intermediate:{label:'中级',min:3,max:4},advanced:{label:'高级',min:5,max:9}};
const suits=['m','p','s'],suitNames={m:'万',p:'筒',s:'条'};
const pick=(items,rng)=>items[Math.min(items.length-1,Math.max(0,Math.floor(rng()*items.length)))];
const shuffle=(items,rng)=>{
  const out=[...items];for(let i=out.length-1;i>0;i--){const j=Math.min(i,Math.max(0,Math.floor(rng()*(i+1))));[out[i],out[j]]=[out[j],out[i]];}return out;
};
export const waitOptions=mode=>({quadPairs:mode==='sichuan',allowOrphans:mode!=='sichuan'});
const signature=hand=>hand.toSorted(sortCodes).join('');
function anchors(count,suit,rng){
  const out=[];
  for(let i=0;i<count;i++){
    // Choosing from all currently legal melds also bounds degenerate RNG input.
    const melds=[...Array.from({length:9},(_,n)=>[suit+(n+1),suit+(n+1),suit+(n+1)]),...Array.from({length:7},(_,n)=>[1,2,3].map(d=>suit+(n+d)))];
    const available=melds.filter(m=>[...new Set(m)].every(c=>out.filter(t=>t===c).length+m.filter(t=>t===c).length<=4));
    out.push(...pick(available,rng));
  }
  return out;
}

function lessonFor(hand,mode,{level,core,special=null}={}){
  hand=hand.toSorted(sortCodes);
  const answers=structuralWaits(hand,waitOptions(mode));
  const target=core?.[0]||hand[0][0],missing=mode==='sichuan'?suits.find(s=>!hand.some(c=>c[0]===s)):null;
  return {kind:'waits',hand,answers,level,core,special,signature:signature(hand),missing,
    candidates:special==='orphans'?[...WAIT_CODES]:WAIT_CODES.filter(c=>c[0]===target),
    title:'这手牌，能听哪些？',
    instruction:'换个对子，把剩下的牌重新分组。',
    context:mode==='sichuan'?`已定缺${suitNames[missing]}，缺门已打完`:mode==='riichi'?'没有吃碰，按自己摸到来练':'没有吃碰，这手的胡牌都够 8 分',
  };
}

export function createRandomWaitingQuestion({mode='sichuan',level='beginner',targetWaits=null,rng=Math.random,recent=[],recentCores=[]}={}){
  if(!waitingLevels[level]||!['sichuan','riichi','mcr'].includes(mode))throw new Error('没有这个练习');
  if(targetWaits!==null&&(level!=='advanced'||![5,6,7,8,9].includes(targetWaits)))throw new Error('没有这个面数');
  const pool=waitingShapes[level],buckets=targetWaits?[targetWaits]:shuffle(Object.keys(pool),rng);
  // Search a shuffled starting point, with a deterministic bounded fallback.
  // A hand is never repeated immediately, even with a constant random source.
  for(let pass=0;pass<3;pass++)for(const bucket of buckets){
    const shapes=pool[bucket],start=Math.floor(Math.max(0,Math.min(.999999,rng()))*shapes.length);
    for(let i=0;i<shapes.length;i++){
      const digits=shapes[(start+i)%shapes.length];
      if(pass===0&&recentCores.includes(digits))continue;
      for(const target of shuffle(suits,rng)){
        const other=pick(suits.filter(s=>s!==target),rng);
        const core=[...digits].map(n=>target+n);
        const count=(13-core.length)/3;
        const fixed=mode==='mcr'&&count>=2?['z5','z5','z5','z6','z6','z6',...anchors(count-2,other,rng)]:anchors(count,other,rng);
        const question=lessonFor([...core,...fixed],mode,{level,core:target+digits});
        const range=waitingLevels[level];
        if(question.answers.length<range.min||question.answers.length>range.max||targetWaits&&question.answers.length!==targetWaits)continue;
        if(recent.slice(pass<2?-120:-1).includes(question.signature))continue;
        return question;
      }
    }
  }
  throw new Error('这组题暂时出完了，换个难度再试。');
}

export class RandomWaitingPractice{
  constructor(mode='sichuan',{rng=Math.random}={}){
    this.mode=mode;this.rng=rng;this.level='beginner';this.targetWaits=null;this.recent=[];this.recentCores=[];this.number=0;this.solved=0;this.next();
  }
  reset(){this.selected=new Set();this.done=false;this.correct=false;this.feedback='';this.attempted=false;this.previewWait=null;this.variantIndex=0;this._variants=null;}
  next(){
    this.lesson=createRandomWaitingQuestion({mode:this.mode,level:this.level,targetWaits:this.targetWaits,rng:this.rng,recent:this.recent,recentCores:this.recentCores});
    this.recent.push(this.lesson.signature);this.recent=this.recent.slice(-120);
    this.recentCores.push(this.lesson.core.slice(1));this.recentCores=this.recentCores.slice(-20);
    this.number++;this.reset();
    this.tileOrder=this.lesson.hand.map((_,i)=>i);
    this.answerOrder=shuffle(this.lesson.candidates.map((_,i)=>i),this.rng);
  }
  setLevel(level){if(!waitingLevels[level])return;this.level=level;this.targetWaits=null;this.next();}
  challenge(count){
    if(count===13){
      if(this.mode==='sichuan')return;
      this.level='advanced';this.targetWaits=null;
      this.lesson=lessonFor(WAIT_CODES.filter(c=>c[0]==='z'||/[19]/.test(c[1])),this.mode,{level:'advanced',special:'orphans'});
      this.number++;this.reset();this.tileOrder=this.lesson.hand.map((_,i)=>i);this.answerOrder=this.lesson.candidates.map((_,i)=>i);return;
    }
    if(![5,6,7,8,9].includes(count))return;
    this.level='advanced';this.targetWaits=count;this.next();
  }
  select(index){if(this.done||!Number.isInteger(index)||!this.lesson.candidates[index])return;this.selected.has(index)?this.selected.delete(index):this.selected.add(index);this.feedback='';}
  submit(){
    if(this.done||!this.selected.size)return;
    this.attempted=true;
    const chosen=[...this.selected].map(i=>this.lesson.candidates[i]);
    const extra=chosen.filter(c=>!this.lesson.answers.includes(c)).length,missed=this.lesson.answers.filter(c=>!chosen.includes(c)).length;
    if(extra||missed){this.feedback=[extra?`选中的牌里，有 ${extra} 种还不能胡。`:'',missed?`还漏了 ${missed} 种。`:'','试着换一对将牌，剩下的重新分组。'].join('');return;}
    this.correct=true;this.solved++;this.reveal();
  }
  reveal(){
    if(this.done||!this.attempted)return;
    this.done=true;this.previewWait=this.lesson.answers[0];this.variantIndex=0;
    this.feedback=`${this.correct?'找齐了！':'一起看看：'}这手听 ${this.lesson.answers.length} 种牌。点牌名，可以看各自怎么胡。`;
  }
  preview(code){if(!this.done||!this.lesson.answers.includes(code))return;this.previewWait=code;this.variantIndex=0;}
  get variants(){
    const code=this.previewWait||this.lesson.answers[0];
    if(this._variants?.code!==code)this._variants={code,groups:waitingGroupVariants([...this.lesson.hand.map((c,i)=>({code:c,id:'hand-'+i})),{code,id:'waiting-answer'}],waitOptions(this.mode))};
    return this._variants.groups;
  }
  changeVariant(delta){if(this.done)this.variantIndex=(this.variantIndex+delta+this.variants.length)%this.variants.length;}
}
