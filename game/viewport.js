// Phone-first viewport handling.
// Most players are on phones, often inside in-app browsers that never rotate. At the table we therefore
// draw in landscape no matter how the phone is held: if the real viewport is upright, the whole page is
// rotated a quarter turn with CSS and every size comes from --vw / --vh, which are swapped to match.
const root=document.documentElement;
let inGame=false,asked=false;
export const isPhone=()=>Math.min(innerWidth,innerHeight)<=600&&Math.max(innerWidth,innerHeight)<=1100;
export const isRotated=()=>root.classList.contains('rotated');
export const viewSize=()=>isRotated()?{w:innerHeight,h:innerWidth}:{w:innerWidth,h:innerHeight};
// Screen rectangle (getBoundingClientRect) → coordinates inside the rotated page.
export function toLocal(rect){
  if(!rect||!isRotated())return rect;
  return {left:rect.top,top:innerWidth-rect.right,width:rect.height,height:rect.width};
}
export const localDelta=(dx,dy)=>isRotated()?{dx:dy,dy:-dx}:{dx,dy};
export const prefersUpright=()=>{try{return localStorage.getItem('nai-upright')==='on';}catch{return false;}};
export function setUpright(on){try{localStorage.setItem('nai-upright',on?'on':'off');}catch{}sync();}
export function sync(game=inGame){
  if(inGame&&!game)asked=false;
  inGame=game;
  const phone=isPhone(),upright=innerHeight>innerWidth,rotated=phone&&upright&&inGame&&!prefersUpright();
  root.classList.toggle('rotated',rotated);
  const w=rotated?innerHeight:innerWidth,h=rotated?innerWidth:innerHeight;
  root.style.setProperty('--vw',w/100+'px');root.style.setProperty('--vh',h/100+'px');
  root.classList.toggle('phone',phone);
  // Shallow desktop windows need the same compact table chrome as phones;
  // otherwise the separate header and hand controls squeeze the discards.
  root.classList.toggle('short',h<=560||(inGame&&h<=640));
  root.classList.toggle('tall-phone',phone&&upright&&!rotated);
}
export const canFullscreen=()=>Boolean(root.requestFullscreen||root.webkitRequestFullscreen);
export const isFullscreen=()=>Boolean(document.fullscreenElement||document.webkitFullscreenElement);
export const isStandalone=()=>matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches||navigator.standalone===true;
export async function enterFullscreen(){
  try{if(!isFullscreen()){if(root.requestFullscreen)await root.requestFullscreen({navigationUI:'hide'});else if(root.webkitRequestFullscreen)await root.webkitRequestFullscreen();}}catch{}
  try{await screen.orientation?.lock?.('landscape');}catch{}
  sync();return isFullscreen();
}
export async function exitFullscreen(){
  try{screen.orientation?.unlock?.();}catch{}
  try{if(document.exitFullscreen)await document.exitFullscreen();else if(document.webkitExitFullscreen)await document.webkitExitFullscreen();}catch{}
  sync();
}
export function setupViewport(){
  const update=()=>sync();
  addEventListener('resize',update);addEventListener('orientationchange',update);
  screen.orientation?.addEventListener?.('change',update);window.visualViewport?.addEventListener('resize',update);
  for(const type of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(type,update);
  // The first tap at the table on a phone asks the browser for fullscreen landscape (works on Android;
  // iPhone has no such API, there the rotated layout and "add to home screen" cover it).
  document.addEventListener('click',()=>{if(inGame&&isPhone()&&!asked&&!isStandalone()&&canFullscreen()){asked=true;enterFullscreen();}},true);
  sync(false);
}
