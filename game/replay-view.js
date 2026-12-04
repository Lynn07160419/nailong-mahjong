import {tileImage,tileName,SUITS} from './tiles.js';
import {replayStateAt} from './replay.js';
import {doraFromIndicator} from './labels.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tile=(code,cls='',extra='')=>`<img class="${cls}" src="${tileImage(code)}" alt="${esc(tileName(code))}${esc(extra)}" title="${esc(tileName(code))}${esc(extra)}" draggable="false">`;
const who=(replay,seat)=>replay.names?.[seat]||`${replay.initial.players[seat]?.wind||''}家`;
const characters=['naiwa','naigou','naiji','naidan'];

export function replayStepText(replay,step){
  if(!step)return '开局，看看四家的起手牌';
  const name=step.seat==null?'':who(replay,step.seat),nameTile=step.tile?tileName(step.tile):'';
  if(step.type==='draw')return `${name}${step.source==='kong'?'杠后补到':step.source==='flower'?'补花摸到':'摸到'}${nameTile}`;
  if(step.type==='discard')return `${name}${step.riichi?'立直，':''}打出${nameTile}${step.drawn?'（刚摸到的牌）':''}`;
  if(step.type==='response')return `${name}${step.choice==='过'?'选择跳过':`选择${step.choice}`}`;
  if(step.type==='exchange-choice')return `${name}选好换出的三张牌`;
  if(step.type==='exchange')return `换三张完成，交给${step.direction===2?'对家':step.direction===1?'下家':'上家'}`;
  if(step.type==='missing')return `${name}定缺${SUITS[step.suit]}`;
  if(step.type==='kong-offer')return `${name}准备加杠${nameTile}`;
  if(step.type==='kong')return `${name}${{concealed:'暗杠',added:'加杠',open:'明杠'}[step.kind]||'杠'}${step.tiles?.[0]?tileName(step.tiles[0]):''}`;
  if(['pong','chi'].includes(step.type))return `${name}${step.type==='pong'?'碰':'吃'}了${who(replay,step.from)}的牌`;
  if(step.type==='win')return `${name}${step.from===null?'自摸':step.robKong?'抢杠胡了':'胡了'}${nameTile}`;
  if(step.type==='flower')return `${name}亮出${nameTile}，准备补花`;
  if(step.type==='keep-flowers')return `${name}暂不补花`;
  if(step.type==='dora')return '翻开新的宝牌指示牌';
  return step.text||'本局结束';
}

let dialog,replay,index=0,focusSeat=0,timer=null,onClose=null;
export const replayIsOpen=()=>Boolean(dialog?.open);
export const closeReplay=()=>{if(dialog?.open)dialog.close();};
function stop(){clearInterval(timer);timer=null;}

function playerHTML(player,step){
  const active=step?.seat===player.seat;
  const flags=[player.riichi?'已立直':'',player.missing?`缺${SUITS[player.missing]}`:'',player.won?'已胡':''].filter(Boolean).join('，');
  const avatar=new URL(`../assets/ui/${characters[player.seat]}.webp`,import.meta.url).pathname;
  return `<section class="replay-player ${active?'acting':''} ${player.seat===focusSeat?'focused':''}" aria-label="${esc(who(replay,player.seat))}的牌">
    <header><img src="${avatar}" alt=""><h3>${esc(who(replay,player.seat))}${player.seat===replay.you?'<small>你</small>':''}</h3><span>${player.wind}家</span><b>${player.score.toLocaleString()}${replay.mode==='riichi'?'点':'分'}</b>${flags?`<small>${flags}</small>`:''}</header>
    <div class="replay-rack"><div class="replay-hand" aria-label="手牌">${player.hand.map((code,i)=>tile(code,i===player.drawn?'drawn':'')).join('')}</div>${player.melds.map(m=>`<figure class="replay-meld"><div>${m.tiles.map(c=>tile(c)).join('')}</div><figcaption>${m.concealed?'暗杠':m.tiles.length===4?(m.added?'加杠':'明杠'):new Set(m.tiles).size===1?'碰':'吃'}</figcaption></figure>`).join('')}${player.flowers.length?`<figure class="replay-meld"><div>${player.flowers.map(c=>tile(c)).join('')}</div><figcaption>花牌</figcaption></figure>`:''}</div>
    <div class="replay-river" aria-label="打出的牌"><span>已打</span>${player.river.length?player.river.map((t,i)=>tile(t.code,`${t.called?'called ':''}${t.riichi?'declared ':''}${active&&step.type==='discard'&&i===player.river.length-1?'latest':''}`,t.called?'，已被取走':'')).join(''):'<small>还没出牌</small>'}</div>
  </section>`;
}
function detailHTML(step){
  if(!step)return `<p>庄家是${esc(who(replay,replay.initial.dealer))}。用下面的按钮，一步步看这局怎么打。</p>`;
  if(step.type==='exchange')return `<div class="replay-exchanges">${step.exchanges.map(e=>`<div><b>${esc(who(replay,e.seat))}</b><span>换出</span>${e.outgoing.map(c=>tile(c)).join('')}<span>收到</span>${e.incoming.map(c=>tile(c)).join('')}</div>`).join('')}</div>`;
  const codes=step.tiles||[step.tile].filter(Boolean);
  const detail=step.type==='response'?`面对${who(replay,step.from)}的${tileName(step.tile)}，可以${[...new Set(step.available)].join('、')}。`:step.type==='win'?`${step.from===null?'自己摸到的。':`${who(replay,step.from)}${step.robKong?'加杠时被抢胡':'打出的牌'}。`}${step.detail||''}`:step.detail||'';
  return `${codes.length?`<div class="replay-event-tiles">${codes.map(c=>tile(c)).join('')}</div>`:''}${detail?`<p>${esc(detail)}</p>`:''}`;
}
function renderStep({follow=true}={}){
  const state=replayStateAt(replay,index),step=replay.steps[index-1];
  if(follow&&step?.seat!=null)focusSeat=step.seat;
  dialog.querySelector('.replay-board').innerHTML=`<div class="replay-seat-tabs" role="group" aria-label="看谁的手牌">${state.players.map(p=>`<button class="button secondary" data-replay-seat="${p.seat}" aria-pressed="${p.seat===focusSeat}">${p.wind}家${p.seat===replay.you?'（你）':''}</button>`).join('')}</div>${state.players.map(p=>playerHTML(p,step)).join('')}`;
  dialog.querySelector('.replay-event').innerHTML=`<h3>${esc(replayStepText(replay,step))}</h3>${detailHTML(step)}`;
  dialog.querySelector('.replay-remaining').innerHTML=`余 ${state.remaining} 张${state.dora.length?`<span>宝牌</span>${state.dora.map(c=>tile(doraFromIndicator(c))).join('')}`:''}`;
  dialog.querySelector('[data-replay-range]').value=index;
  dialog.querySelector('[data-replay-range]').setAttribute('aria-valuetext',`第 ${index} 步，${replayStepText(replay,step)}`);
  dialog.querySelector('.replay-progress').textContent=`${index} / ${replay.steps.length} 步`;
  dialog.querySelector('[data-replay-control="prev"]').disabled=index===0;
  dialog.querySelector('[data-replay-control="next"]').disabled=index===replay.steps.length;
  if(index===replay.steps.length)stop();
  dialog.querySelector('[data-replay-control="play"]').textContent=timer?'暂停':'播放';
  dialog.querySelector('[data-replay-control="play"]').setAttribute('aria-pressed',Boolean(timer));
  dialog.querySelectorAll('[data-replay-step]').forEach(b=>b.setAttribute('aria-current',Number(b.dataset.replayStep)===index?'step':'false'));
  dialog.querySelector(`[data-replay-step="${index}"]`)?.scrollIntoView({block:'nearest'});
}
function go(next){stop();index=Math.max(0,Math.min(replay.steps.length,next));renderStep();}
function play(){
  if(timer){stop();renderStep({follow:false});return;}
  if(index===replay.steps.length)index=0;
  timer=setInterval(()=>{if(!document.hidden){index++;renderStep();}},1400);renderStep();
}

export function updateReplayContext({holding=false,live=false}={}){
  if(!dialog?.open)return;
  const note=dialog.querySelector('.replay-context');
  note.textContent=holding?'看完关闭复盘，再开始下一局。':live?'对局还在进行，看完记得回牌桌。':'';
  note.hidden=!note.textContent;
}

export function openReplay(data,options={}){
  stop();replay=data;index=0;focusSeat=data.you;onClose=options.onClose;
  if(!dialog){
    dialog=document.createElement('dialog');dialog.id='replay-dialog';dialog.setAttribute('aria-labelledby','replay-title');document.body.append(dialog);
    dialog.addEventListener('close',()=>{stop();const callback=onClose;onClose=null;callback?.();});
    dialog.addEventListener('click',event=>{
      const button=event.target.closest('button');if(!button)return;
      if(button.hasAttribute('data-replay-close')){dialog.close();return;}
      if(button.hasAttribute('data-replay-step')){go(Number(button.dataset.replayStep));return;}
      if(button.hasAttribute('data-replay-seat')){focusSeat=Number(button.dataset.replaySeat);renderStep({follow:false});dialog.querySelector(`[data-replay-seat="${focusSeat}"]`)?.focus();return;}
      const control=button.dataset.replayControl;
      if(control==='play')play();else if(control==='prev')go(index-1);else if(control==='next')go(index+1);else if(control==='start')go(0);else if(control==='end')go(replay.steps.length);
    });
    dialog.addEventListener('input',event=>{if(event.target.hasAttribute('data-replay-range'))go(Number(event.target.value));});
    dialog.addEventListener('keydown',event=>{
      if(event.target.matches('input,button'))return;
      if(event.key==='ArrowLeft'){event.preventDefault();go(index-1);}else if(event.key==='ArrowRight'){event.preventDefault();go(index+1);}
    });
  }
  dialog.innerHTML=`<header class="replay-header"><div><h2 id="replay-title">完整复盘</h2><p>${esc(data.round)}<span>${esc(data.result)}</span></p></div><div class="replay-remaining"></div><button class="dialog-x" data-replay-close aria-label="关闭复盘" autofocus>×</button></header>
    <p class="replay-context" hidden></p><div class="replay-layout"><div class="replay-board"></div><aside class="replay-sidebar"><div class="replay-event" aria-live="polite"></div><nav class="replay-timeline" aria-label="这局的全部操作"><button data-replay-step="0"><small>0</small><span>开局发牌</span></button>${data.steps.map((s,i)=>`<button data-replay-step="${i+1}"><small>${i+1}</small><span>${esc(replayStepText(data,s))}</span></button>`).join('')}</nav></aside></div>
    <footer class="replay-footer"><div class="replay-scrubber"><input type="range" min="0" max="${data.steps.length}" value="0" step="1" data-replay-range aria-label="复盘进度"><output class="replay-progress"></output></div><div class="replay-controls"><button class="button secondary" data-replay-control="start">开局</button><button class="button secondary" data-replay-control="prev">上一步</button><button class="button primary" data-replay-control="play" aria-pressed="false">播放</button><button class="button secondary" data-replay-control="next">下一步</button><button class="button secondary" data-replay-control="end">结局</button></div></footer>`;
  if(!dialog.open)dialog.showModal();renderStep();updateReplayContext(options);
}
