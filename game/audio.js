// Everything is synthesised with WebAudio: no audio files, no network requests.
// The sound set is deliberately silly: springs, slide whistles, clown horns, kazoos, a sad trombone.
// The background tune is an original eight-bar oom-pah loop written for this game.
const store=(key,fallback)=>{try{return localStorage.getItem(key)??fallback;}catch{return fallback;}};
export const prefs={music:store('nai-music','on')==='on',sfx:store('nai-sfx','on')==='on',voice:store('nai-voice','on')==='on'};
let ctx=null,master,musicBus,sfxBus,noiseBuffer,timer=null,step=0,nextTime=0,scene='home',loops=0,tock=false;

function ensure(){
  if(!ctx){
    const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return null;
    ctx=new AC();
    const limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-14;limiter.ratio.value=6;limiter.connect(ctx.destination);
    master=ctx.createGain();master.gain.value=.9;master.connect(limiter);
    musicBus=ctx.createGain();musicBus.gain.value=0;musicBus.connect(master);
    sfxBus=ctx.createGain();sfxBus.gain.value=1;sfxBus.connect(master);
    noiseBuffer=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);
    const data=noiseBuffer.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
  }
  if(ctx.state==='suspended')ctx.resume().catch(()=>{});
  return ctx;
}
// One voice: oscillator → optional filter → envelope. `wobble` adds vibrato, `to` glides the pitch.
function voice({f,to,type='sine',at=0,dur=.12,vol=.2,attack=.005,wobble=0,rate=7,filter=null,q=4,sweep=null,bus=sfxBus,hold=false}){
  const t=ctx.currentTime+at,o=ctx.createOscillator(),g=ctx.createGain();
  o.type=type;o.frequency.setValueAtTime(f,t);if(to)o.frequency.exponentialRampToValueAtTime(to,t+dur);
  if(wobble){const lfo=ctx.createOscillator(),depth=ctx.createGain();lfo.frequency.value=rate;depth.gain.value=f*wobble;lfo.connect(depth).connect(o.frequency);lfo.start(t);lfo.stop(t+dur+.05);}
  g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(vol,t+attack);
  if(hold)g.gain.setValueAtTime(vol,t+dur*.75);
  g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  let node=o;
  if(filter){const bq=ctx.createBiquadFilter();bq.type=filter[0];bq.frequency.setValueAtTime(filter[1],t);bq.Q.value=q;if(sweep)bq.frequency.exponentialRampToValueAtTime(sweep,t+dur);node=o.connect(bq);}
  node.connect(g).connect(bus);o.start(t);o.stop(t+dur+.05);
}
function noise({at=0,dur=.05,vol=.3,f=2000,q=1.2,type='bandpass',bus=sfxBus}){
  const t=ctx.currentTime+at,src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),g=ctx.createGain();
  src.buffer=noiseBuffer;src.loop=true;filter.type=type;filter.frequency.value=f;filter.Q.value=q;
  g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  src.connect(filter).connect(g).connect(bus);src.start(t,Math.random()*.5);src.stop(t+dur+.03);
}
// The cartoon instrument box.
const clack=(at=0,vol=1)=>{noise({at,dur:.03,vol:.42*vol,f:2600,q:1.6});voice({f:1700,to:900,type:'triangle',at,dur:.03,vol:.14*vol});};
const bonk=(at=0,vol=1)=>{voice({f:520,to:140,at,dur:.09,vol:.34*vol});voice({f:900,type:'triangle',at,dur:.03,vol:.1*vol});};
const boing=(at=0,f=220,vol=.26)=>voice({f,to:f*2.4,at,dur:.34,vol,wobble:.22,rate:19});
const whistle=(at,f,to,dur=.3,vol=.16)=>voice({f,to,at,dur,vol,wobble:.012,rate:9,hold:true});
const honk=(at=0,f=330,vol=.16)=>{for(const d of [1,1.06])voice({f:f*d,type:'square',at,dur:.13,vol,filter:['lowpass',1400],hold:true});};
const quack=(at=0,vol=.2)=>voice({f:760,to:420,type:'sawtooth',at,dur:.1,vol,filter:['bandpass',1300],q:6,attack:.01});
const kazoo=(list,{at=0,gap=.13,dur=.16,vol=.15}={})=>list.forEach((f,i)=>f&&voice({f,type:'sawtooth',at:at+i*gap,dur:i===list.length-1?dur*2.6:dur,vol,wobble:.02,rate:6.5,filter:['bandpass',1500],q:2.2,hold:true}));
const tuba=(at,f,dur=.2,vol=.26,bus=sfxBus)=>voice({f,type:'sawtooth',at,dur,vol,filter:['lowpass',340],q:3,bus,hold:true});
const raspberry=(at=0,dur=.22)=>{voice({f:78,to:52,type:'sawtooth',at,dur,vol:.28,wobble:.5,rate:34,filter:['lowpass',700]});noise({at,dur,vol:.07,f:400,q:.7});};
const xylo=(list,{at=0,gap=.07,vol=.16}={})=>list.forEach((f,i)=>{voice({f,type:'triangle',at:at+i*gap,dur:.16,vol});voice({f:f*3,at:at+i*gap,dur:.05,vol:vol*.3});});

const SOUNDS={
  ui(){voice({f:300,to:760,dur:.07,vol:.16});},
  select(){voice({f:520,to:1040,dur:.06,vol:.14});},
  draw(){voice({f:700,to:1300,type:'triangle',dur:.06,vol:.11});noise({dur:.02,vol:.14,f:4200,type:'highpass'});},
  discard(){clack();bonk(.005);},
  discardFar(){clack(0,.5);bonk(.005,.42);},
  deal(){xylo([392,440,494,523,587,659,740,784,880,988,1047],{gap:.05,vol:.13});boing(.58,180,.2);},
  chi(){for(const at of [0,.16])voice({f:150,to:110,type:'sawtooth',at,dur:.13,vol:.24,filter:['lowpass',300],q:8,sweep:1800});quack(.34);},
  pong(){clack();boing(.02,200);boing(.24,300);},
  kong(){whistle(0,280,1500,.36);honk(.4,330);honk(.58,415,.2);tuba(.4,82,.3,.3);},
  flower(){whistle(0,900,1800,.16,.1);xylo([1568,2093],{at:.14,vol:.1});},
  riichi(){tuba(0,98,.16);tuba(.2,98,.16);tuba(.4,147,.5,.34);kazoo([294,294,440],{gap:.2,dur:.14,vol:.14});noise({at:.4,dur:.5,vol:.08,f:6000,type:'highpass'});},
  hu(){kazoo([392,523,659,784,0,659,784],{gap:.1,dur:.11,vol:.19});tuba(0,98,.2);tuba(.3,131,.5,.3);quack(.95);quack(1.08,.24);boing(.72,260,.18);},
  win(){kazoo([523,523,523,659,784,659,784,1047],{gap:.14,dur:.15,vol:.18});for(let i=0;i<4;i++)tuba(i*.28,i%2?98:131,.2,.26);for(let i=0;i<9;i++)noise({at:1.2+i*.07+Math.random()*.03,dur:.05,vol:.1,f:1800+Math.random()*1500,q:.8});quack(1.3);quack(1.45,.24);},
  lose(){[311,294,277].forEach((f,i)=>voice({f,type:'sawtooth',at:i*.34,dur:.3,vol:.2,filter:['lowpass',500],q:6,sweep:1300,hold:true}));voice({f:262,to:196,type:'sawtooth',at:1.02,dur:.95,vol:.22,wobble:.03,rate:5.5,filter:['lowpass',500],q:6,sweep:1100,hold:true});},
  drawn(){whistle(0,900,220,.5);raspberry(.52,.2);},
  turn(){voice({f:784,dur:.16,vol:.16,type:'triangle'});voice({f:622,at:.17,dur:.26,vol:.16,type:'triangle'});},
  tick(){tock=!tock;voice({f:tock?950:700,type:'square',dur:.04,vol:.2,filter:['bandpass',1200]});},
  pop(){voice({f:300,to:1100,dur:.07,vol:.24});quack(.08,.14);},
  coin(){xylo([1319,1760],{gap:.06,vol:.12});boing(.1,500,.1);},
  swap(){for(let i=0;i<3;i++)noise({at:i*.1,dur:.09,vol:.14,f:1000+i*600,q:.8});boing(.3,240,.2);},
  join(){whistle(0,400,900,.16,.12);voice({f:1047,at:.18,dur:.25,vol:.14,type:'triangle'});},
  error(){raspberry(0,.24);}
};
export function sfx(name){if(!prefs.sfx||document.hidden||!ensure())return;try{SOUNDS[name]?.();}catch{}}

// Voice calls use the browser's speech engine. Each mascot gets its own silly register and a pool of lines.
const LINES={
  chi:['吃！','嗷呜，吃掉','这张我吃了，谢谢款待'],pong:['碰！','碰碰碰','诶嘿，这张归我'],kong:['杠！','杠一个，嘿嘿','四个一样的，了不起吧'],
  riichi:['立直！','我要认真了哦'],hu:['胡啦！','哈哈哈哈胡了','不好意思，又胡了'],zimo:['自摸！','自己摸到的，哈哈哈','摸到啦摸到啦']
};
const REGISTERS=[[.55,.85],[1.5,1.25],[2,1.35],[.8,.7]];
export function say(kind,seat=0){
  if(!prefs.voice||document.hidden||!('speechSynthesis' in window))return;
  try{
    const lines=LINES[kind];if(!lines)return;
    const voices=speechSynthesis.getVoices(),chosen=voices.find(v=>/zh[-_]CN/i.test(v.lang))||voices.find(v=>/^zh/i.test(v.lang));
    if(!chosen)return;
    const u=new SpeechSynthesisUtterance(lines[Math.floor(Math.random()*lines.length)]),[pitch,rate]=REGISTERS[seat%4];
    u.voice=chosen;u.lang=chosen.lang;u.pitch=pitch;u.rate=rate;u.volume=.95;
    speechSynthesis.cancel();speechSynthesis.speak(u);
  }catch{}
}

// ---- Background music: tuba oom-pah, xylophone tune, a random gag at the end of each pass ----
const N={G3:196,A3:220,B3:246.94,C4:261.63,D4:293.66,E4:329.63,F4:349.23,G4:392,A4:440,B4:493.88,C5:523.25,D5:587.33,E5:659.25,F5:698.46,G5:783.99,A5:880,C6:1046.5};
// Eight bars, eight eighth-notes each. '-' holds, '.' rests.
const LEAD=[
  'E5 G5 A5 G5 E5 D5 C5 -','A4 C5 E5 D5 C5 A4 C5 -','A4 C5 D5 C5 A4 . C5 D5','D5 E5 G5 E5 D5 B4 G4 -',
  'E5 G5 C6 A5 G5 E5 G5 -','A5 G5 E5 C5 D5 E5 A4 -','D5 F5 A5 F5 D5 F5 E5 D5','G4 B4 D5 G5 - D5 G5 .'
].flatMap(bar=>bar.split(' '));
const CHORDS=[[65.41,'C4 E4 G4'],[55,'A3 C4 E4'],[87.31,'F4 A4 C5'],[98,'G3 B3 D4'],[65.41,'C4 E4 G4'],[55,'A3 C4 E4'],[73.42,'D4 F4 A4'],[98,'G3 B3 D4']];
const BPM={home:104,table:112};
const at=t=>t-ctx.currentTime;
function scheduleStep(i,t,beat){
  const bar=Math.floor(i/8),pos=i%8,[root,chord]=CHORDS[bar],swing=pos%2?beat*.16:0,when=at(t+swing);
  // The tune sits out every third pass so the loop can breathe.
  const note=LEAD[i];
  if(loops%3!==2&&note!=='-'&&note!=='.'){voice({f:N[note],type:'triangle',at:when,dur:.22,vol:.2,bus:musicBus});voice({f:N[note]*3,at:when,dur:.06,vol:.05,bus:musicBus});}
  if(pos===0)tuba(when,root,beat*1.2,.34,musicBus);
  if(pos===4)tuba(when,root*1.5,beat*1.2,.3,musicBus);
  if(pos===2||pos===6)for(const n of chord.split(' '))voice({f:N[n],type:'square',at:when,dur:beat*.55,vol:.03,filter:['lowpass',1500],bus:musicBus});
  noise({at:when,dur:.04,vol:pos%2?.014:.03,f:7000,type:'highpass',bus:musicBus});
  if(pos===2||pos===6)voice({f:pos===2?820:640,type:'square',at:when,dur:.04,vol:.035,filter:['bandpass',1000],bus:musicBus});
  if(i===62){const gag=loops%4;
    if(gag===0)voice({f:200,to:480,at:when,dur:.3,vol:.14,wobble:.22,rate:19,bus:musicBus});
    if(gag===1)voice({f:500,to:1300,at:when,dur:.28,vol:.1,hold:true,bus:musicBus});
    if(gag===2)for(const d of [0,.12])voice({f:760,to:420,type:'sawtooth',at:when+d,dur:.1,vol:.11,filter:['bandpass',1300],q:6,bus:musicBus});
  }
}
function pump(){
  if(!ctx||!prefs.music||document.hidden)return;
  const beat=60/BPM[scene]/2;
  if(nextTime<ctx.currentTime)nextTime=ctx.currentTime+.06;
  while(nextTime<ctx.currentTime+.35){scheduleStep(step,nextTime,beat);nextTime+=beat;step=(step+1)%64;if(step===0)loops++;}
}
function level(){
  if(!ctx)return;
  const target=prefs.music&&!document.hidden?(scene==='home'?.5:.24):0;
  musicBus.gain.cancelScheduledValues(ctx.currentTime);musicBus.gain.setTargetAtTime(target,ctx.currentTime,.25);
}
export function startMusic(){
  if(!prefs.music||!ensure())return;
  if(!timer){timer=setInterval(pump,90);pump();}
  level();
}
export function setScene(name){scene=name==='home'?'home':'table';level();}
export function toggle(kind){
  prefs[kind]=!prefs[kind];try{localStorage.setItem('nai-'+kind,prefs[kind]?'on':'off');}catch{}
  if(kind==='music'){if(prefs.music)startMusic();else level();}
  if(kind==='voice'&&!prefs.voice)try{speechSynthesis.cancel();}catch{}
  if(kind==='sfx'&&prefs.sfx)sfx('pop');
  return prefs[kind];
}
// Browsers only allow sound after a gesture; the first tap anywhere unlocks it.
export function unlockAudio(){
  const unlock=()=>{if(ensure())startMusic();};
  for(const type of ['pointerdown','keydown'])addEventListener(type,unlock,{passive:true});
  document.addEventListener('visibilitychange',()=>{level();if(!document.hidden&&ctx)nextTime=0;});
  try{speechSynthesis.getVoices();}catch{}
}
