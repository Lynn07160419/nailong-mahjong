export function setupOrientation(){
  const root=document.documentElement;
  const gate=document.createElement('div');gate.id='orientation-gate';
  gate.innerHTML='<div class="rotate-phone" aria-hidden="true">↻</div><h2>横过来，打得更顺手</h2><p>横屏能放大手牌，避免点错。</p><button class="button primary" data-landscape>进入横屏</button><p class="orientation-help">也可以直接把手机横过来</p><button class="text-button" data-portrait>暂时竖屏查看</button>';
  gate.setAttribute('role','dialog');gate.setAttribute('aria-label','横屏打麻将');document.body.append(gate);
  let dismissed=false;
  const compact=()=>Math.min(innerWidth,innerHeight)<=600&&Math.max(innerWidth,innerHeight)<=1100;
  function update(){
    const phone=compact(),portrait=innerHeight>innerWidth;
    root.classList.toggle('phone-landscape',phone&&!portrait);
    root.classList.toggle('phone-portrait',phone&&portrait);
    const blocked=phone&&portrait&&!dismissed;
    root.classList.toggle('orientation-blocked',blocked);
    document.querySelector('#app').inert=blocked;
    gate.hidden=!blocked;
    if(!portrait)dismissed=false;
  }
  async function enter(){
    try{if(!document.fullscreenElement&&root.requestFullscreen)await root.requestFullscreen();}catch{}
    try{if(screen.orientation?.lock)await screen.orientation.lock('landscape');}catch{}
    update();
    if(innerHeight>innerWidth)gate.querySelector('.orientation-help').textContent='请关闭手机的旋转锁定，再把手机横过来。';
  }
  gate.querySelector('[data-landscape]').addEventListener('click',enter);
  gate.querySelector('[data-portrait]').addEventListener('click',()=>{dismissed=true;update();});
  document.addEventListener('click',e=>{if(e.target.closest('[data-ui="landscape"]'))enter();});
  addEventListener('resize',update);screen.orientation?.addEventListener('change',update);document.addEventListener('fullscreenchange',update);
  update();
  // Installed/fullscreen browsers can accept this without an additional gesture.
  if(compact()&&screen.orientation?.lock)screen.orientation.lock('landscape').catch(()=>{});
}
