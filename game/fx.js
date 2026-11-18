// Visual effects layered above the table: confetti, call splashes, floating scores, emote bubbles.
import {toLocal,viewSize} from './viewport.js';
const calm=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
let layer=null,canvas=null,g=null,particles=[],running=false;
function root(){
  if(!layer){layer=document.createElement('div');layer.id='fx-layer';layer.setAttribute('aria-hidden','true');document.body.append(layer);}
  return layer;
}
function stage(){
  if(!canvas){canvas=document.createElement('canvas');canvas.id='fx-canvas';canvas.setAttribute('aria-hidden','true');document.body.append(canvas);g=canvas.getContext('2d');}
  const ratio=Math.min(devicePixelRatio||1,2),{w,h}=viewSize();
  if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);}
  g.setTransform(ratio,0,0,ratio,0,0);
}
function frame(){
  const {w,h}=viewSize();
  g.clearRect(0,0,w,h);
  particles=particles.filter(p=>p.life>0&&p.y<h+40);
  for(const p of particles){
    p.vy+=p.gravity;p.vx*=.99;p.x+=p.vx;p.y+=p.vy;p.spin+=p.turn;p.life--;
    g.save();g.translate(p.x,p.y);g.rotate(p.spin);g.globalAlpha=Math.min(1,p.life/24);g.fillStyle=p.color;
    if(p.shape==='dot'){g.beginPath();g.arc(0,0,p.size/2,0,Math.PI*2);g.fill();}
    else g.fillRect(-p.size/2,-p.size/4,p.size,p.size/2*(.6+Math.abs(Math.sin(p.spin*2))));
    g.restore();
  }
  if(particles.length)requestAnimationFrame(frame);else{running=false;g.clearRect(0,0,w,h);}
}
function emit(list){if(calm())return;stage();particles.push(...list);if(particles.length>420)particles=particles.slice(-420);if(!running){running=true;requestAnimationFrame(frame);}}
const COLORS=['#ffd84d','#ff8a3d','#ff5d5d','#4fc3f7','#7ddc7a','#fff3b0','#c69cff'];
const pick=list=>list[Math.floor(Math.random()*list.length)];
export function confetti(amount=150){
  const {w,h}=viewSize();
  emit(Array.from({length:amount},(_,i)=>({x:w*(i%2?.12:.88)+Math.random()*60-30,y:h*.72,vx:(i%2?1:-1)*(3+Math.random()*9),vy:-(9+Math.random()*11),gravity:.32,size:7+Math.random()*8,color:pick(COLORS),spin:Math.random()*6,turn:(Math.random()-.5)*.4,life:150+Math.random()*60,shape:Math.random()<.25?'dot':'paper'})));
}
export function burst(x,y,amount=26,colors=COLORS){
  emit(Array.from({length:amount},()=>{const a=Math.random()*Math.PI*2,v=3+Math.random()*7;return {x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-2,gravity:.22,size:5+Math.random()*6,color:pick(colors),spin:Math.random()*6,turn:(Math.random()-.5)*.5,life:36+Math.random()*26,shape:'dot'};}));
}
// Rectangles arrive in screen coordinates; the page itself may be rotated a quarter turn.
const centre=rect=>{const r=toLocal(rect),{w,h}=viewSize();return r?{x:r.left+r.width/2,y:r.top+r.height/2}:{x:w/2,y:h/2};};
function place(el,rect,life){
  const c=centre(rect),{w,h}=viewSize();el.style.left=Math.max(60,Math.min(w-60,c.x))+'px';el.style.top=Math.max(50,Math.min(h-50,c.y))+'px';
  root().append(el);setTimeout(()=>el.remove(),life);return c;
}
// The big 碰 / 杠 / 胡 stamp over the calling player's side of the table.
export function splash(text,kind,rect){
  const el=document.createElement('div');el.className='call-splash';el.dataset.kind=kind;
  const label=document.createElement('b');label.textContent=text;el.append(document.createElement('i'),label);
  const c=place(el,rect,1500);
  burst(c.x,c.y,kind==='win'?46:20,kind==='win'?COLORS:['#fff3b0','#ffd84d','#ffffff']);
}
export function floatScore(amount,rect){
  const el=document.createElement('div');el.className='float-score '+(amount>0?'gain':'loss');el.textContent=(amount>0?'+':'')+amount;
  place(el,rect,1600);
}
export function bubble(icon,text,rect){
  const el=document.createElement('div');el.className='emote-bubble';
  const face=document.createElement('span'),label=document.createElement('em');face.textContent=icon;label.textContent=text;el.append(face,label);
  place(el,rect,2600);
}
// FLIP: the element is already in its final place; start it visually at `from` and let it glide home.
export function flyFrom(el,from,{spin=0,duration=300}={}){
  if(!el||!from||calm()||!el.animate)return;
  const to=toLocal(el.getBoundingClientRect());from=toLocal(from);if(!to.width)return;
  const dx=from.left+from.width/2-(to.left+to.width/2),dy=from.top+from.height/2-(to.top+to.height/2),scale=Math.max(.6,Math.min(2.4,from.width/to.width));
  el.animate([{transform:`translate(${dx}px,${dy}px) scale(${scale}) rotate(${spin}deg)`,opacity:.9,zIndex:30},{transform:`translate(${dx*.25}px,${dy*.25-14}px) scale(${1+(scale-1)*.3}) rotate(${spin*.2}deg)`,opacity:1,offset:.7,zIndex:30},{transform:'none',opacity:1,zIndex:30}],{duration,easing:'cubic-bezier(.2,.8,.3,1)'});
}
export function shake(el){if(!el||calm()||!el.animate)return;el.animate([{transform:'translate(0,0)'},{transform:'translate(-5px,2px)'},{transform:'translate(5px,-2px)'},{transform:'translate(-3px,1px)'},{transform:'translate(0,0)'}],{duration:280});}
