import {tileImage,tileName,SUITS,sortCodes} from './tiles.js';
import {openLearning} from './learn.js';
import {tileOption,HandOrder,winningGroups} from './hand.js';
import {newCalls} from './notices.js';
import {setupViewport,sync as syncViewport,isPhone,canFullscreen,isFullscreen,enterFullscreen,exitFullscreen,prefersUpright,setUpright,localDelta,isStandalone} from './viewport.js';
import {doraFromIndicator} from './labels.js';
import {MODES} from './modes.js';
import {openPatterns} from './mcr-guide.js';
import {rulesHTML} from './rules.js';
import {sfx,say,prefs,toggle,setScene,unlockAudio} from './audio.js';
import {confetti,splash,floatScore,bubble,flyFrom,shake} from './fx.js';
import {observeRivers} from './table-layout.js';
import {BOT_LEVELS,DEFAULT_BOT_LEVEL,isBotLevel} from './bot-levels.js';
import {openReplay,closeReplay,updateReplayContext} from './replay-view.js';

const BASE=new URL('../',import.meta.url);
const $=s=>document.querySelector(s),app=$('#app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const img=(code,cls='')=>`<img class="${cls}" src="${tileImage(code)}" alt="${esc(tileName(code))}" draggable="false">`;
const CHARACTERS=['naiwa','naigou','naiji','naidan'];
const character=(seat,cls='')=>`<img class="${cls}" src="${new URL(`assets/ui/${CHARACTERS[seat%4]}.webp`,BASE).pathname}" alt="" aria-hidden="true" draggable="false">`;
const POS=['bottom','right','top','left'];
const EMOTES=[['😆','哈哈哈'],['😭','别胡了'],['😡','快点啦'],['👍','打得好'],['🙏','求放过'],['🥱','等到花谢'],['😱','这都行'],['🎉','手气真好'],['💰','谢谢老板'],['🤔','让我想想'],['🥚','奶蛋保佑'],['❤️','奶友一生'],['🤩','真神了'],['🙃','我服了']];
// history label → [splash colour, sound, recorded voice call]
const CALLS={'吃':['chi','chi','chi'],'碰':['pong','pong','pong'],'杠':['kong','kong','kong'],'暗杠':['kong','kong','kong'],'加杠':['kong','kong','kong'],'立直':['riichi','riichi','riichi'],'胡':['win','hu','hu'],'荣和':['win','hu','hu'],'自摸':['win','hu','zimo']};
const ICONS={
  book:'<path d="M12 6v14M12 6C8.5 3.5 5 4 3 5v14c3.5-1.5 6.5-1 9 1 2.5-2 5.5-2.5 9-1V5c-2-1-5.5-1.5-9 1Z"/>',
  arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="3"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  swap:'<path d="M4 8h15l-4-4m5 12H5l4 4"/>',sort:'<path d="M4 6h16M4 12h11M4 18h6"/>',
  music:'<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  sound:'<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',smile:'<circle cx="12" cy="12" r="9"/><path d="M8 14.5c1 1.5 2.5 2 4 2s3-.5 4-2M9 9.5v.5m6-.5v.5"/>',
  robot:'<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9 13v1m6-1v1M2.5 13v2m19-2v2"/>',
  rules:'<path d="M6 3h9l4 4v14H6Z"/><path d="M9 11h7M9 15h7M9 7h3"/>',tiles:'<rect x="3" y="5" width="8" height="14" rx="2"/><rect x="13" y="5" width="8" height="14" rx="2"/>'
};
const icon=name=>`<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
const logo=`<img class="logo" src="${new URL('assets/ui/naidan.webp',BASE).pathname}" alt="" aria-hidden="true">`;

let room=null,socket,connected=false,reconnectTimer,stopped=false,requestCounter=0,busy=false,clockOffset=0;
let selected=new Set(),lastDecision=null,arranging=false,moveTile=null,handRound=null,callCursor=null,callRoom=null;
let resultEnter=false,lobbyShown=null,resultReady=true,resultTimer=null,lastTapRect=null,deadlineSpan=60000,deadlineSeen=null,lastTick=null,emoteOpen=false;
let resultTab='score',reviewSeat=null;
const handOrder=new HandOrder(),pending=new Map();
let homeMode='sichuan';
const homeLengths={sichuan:'4',riichi:'hanchan',mcr:'4'};
let homeBotLevel=localStorage.getItem('nai-bot-level');
if(!isBotLevel(homeBotLevel))homeBotLevel=DEFAULT_BOT_LEVEL;
let tileHints=localStorage.getItem('nai-tile-hints')==='on';
let session;try{session=JSON.parse(sessionStorage.getItem('nai-session'));}catch{}
const inviteCode=new URL(location.href).searchParams.get('room');
if(inviteCode&&session?.code!==inviteCode)session=null;

function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('visible'),3200);}
function banner(message=''){const b=$('#connection-banner');b.hidden=!message;b.textContent=message;}
function sheet(html){$('#rules-content').innerHTML=html;const d=$('#rules-dialog');if(!d.open)d.showModal();}

// ---- Connection -------------------------------------------------------
function connect(){
  clearTimeout(reconnectTimer);if(stopped)return;
  const url=new URL('ws',BASE);url.protocol=location.protocol==='https:'?'wss:':'ws:';
  socket=new WebSocket(url);
  socket.addEventListener('open',()=>{connected=true;banner();if(session)send({type:'resume',...session}).catch(error=>{session=null;sessionStorage.removeItem('nai-session');room=null;render();toast(error.message);});});
  socket.addEventListener('message',event=>{
    const m=JSON.parse(event.data);
    if(m.type==='session'){session={code:m.code,token:m.token};sessionStorage.setItem('nai-session',JSON.stringify(session));}
    if(m.type==='state')onState(m.room);
    if(m.type==='emote')showEmote(m.seat,m.id);
    if(m.type==='ack'){pending.get(m.requestId)?.resolve(m);pending.delete(m.requestId);}
    if(m.type==='error'){if(pending.has(m.requestId)){pending.get(m.requestId).reject(new Error(m.message));pending.delete(m.requestId);}else toast(m.message);}
    if(m.type==='left'){session=null;sessionStorage.removeItem('nai-session');room=null;closeReplay();history.replaceState(null,'',BASE.pathname);render();}
    if(m.type==='replaced'){stopped=true;session=null;sessionStorage.removeItem('nai-session');closeReplay();banner(m.message);}
  });
  socket.addEventListener('close',()=>{
    connected=false;for(const p of pending.values())p.reject(new Error('连接中断，正在重连'));pending.clear();busy=false;
    if(!stopped){banner('正在重连… 座位和手牌为你保留');reconnectTimer=setTimeout(connect,1800);}
  });
  socket.addEventListener('error',()=>{});
}
async function send(data){
  if(!connected)throw new Error('正在连接牌桌，请稍等');
  const requestId=++requestCounter;
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(requestId);reject(new Error('请求超时，请检查网络'));},12000);pending.set(requestId,{resolve:result=>{clearTimeout(timer);resolve(result);},reject:e=>{clearTimeout(timer);reject(e);}});socket.send(JSON.stringify({...data,requestId}));});
}
async function command(data){if(busy)return false;busy=true;try{await send(data);return true;}catch(error){toast(error.message);sfx('error');return false;}finally{busy=false;}}

// ---- Seats and small helpers ------------------------------------------
const order=()=>room.game?.seatOrder||[0,1,2,3];
const seatAt=offset=>{const o=order();return o[(o.indexOf(room.you)+offset)%4];};
const posOf=seat=>{const o=order();return POS[(o.indexOf(seat)-o.indexOf(room.you)+4)%4];};
const zoneRect=seat=>document.querySelector(`[data-zone="${seat}"]`)?.getBoundingClientRect()||null;
const unit=()=>room.mode==='riichi'?'点':'分';
const signed=n=>(n>0?'+':'')+Number(n).toLocaleString();
const roundKey=r=>r?.game?`${r.code}:${r.game.round}:${r.game.dealer}:${r.game.honba||0}`:null;
const myOptions=()=>room?.game?.options||[];
const settingsLine=()=>room.mode==='mcr'?`${room.settings.rounds} 盘`:room.mode==='sichuan'?`${room.settings.rounds} 局`:room.settings.length==='east'?'东风战':'东南半庄';

// ---- State changes drive every animation and sound ---------------------
function onState(next){
  const before=room?.code===next.code?room:null,pg=before?.game||null,g=next.game,fx={discards:[],scores:[],calls:[]};
  if(before&&!g&&before.settings.botLevel!==next.settings.botLevel&&next.you!==next.host)toast(`房主把机器人难度改为${BOT_LEVELS[next.settings.botLevel].label}，请重新准备`);
  if(g?.decision!==lastDecision){selected.clear();moveTile=null;lastDecision=g?.decision;fx.fresh=true;}
  const key=roundKey(next),sameRound=pg&&roundKey(before)===key;
  if(!g?.summary||!pg?.summary||!sameRound||g.phase!==pg.phase){resultTab='score';reviewSeat=null;}
  if(key!==handRound){handOrder.reset();arranging=false;handRound=key;if(g&&g.phase!=='finished'&&!g.summary)fx.deal=true;}
  if(g?.players[next.you].won||g?.summary){arranging=false;moveTile=null;}
  // Where things are on screen right now, before the table is redrawn.
  const sources=new Map();
  if(g&&sameRound)for(const p of g.players){
    if(p.river.length>pg.players[p.seat].river.length){
      fx.discards.push(p.seat);
      sources.set(p.seat,p.seat===next.you?(lastTapRect||$('.rail')?.getBoundingClientRect()):document.querySelector(`[data-zone="${p.seat}"] .opp-hand`)?.getBoundingClientRect());
    }
    if(next.mode==='sichuan'&&!g.summary&&p.score!==pg.players[p.seat].score)fx.scores.push([p.seat,p.score-pg.players[p.seat].score]);
  }
  lastTapRect=null;
  if(g){
    if(callRoom!==next.code){callRoom=next.code;callCursor=null;}
    const result=newCalls(g.history||[],callCursor);callCursor=result.cursor;fx.calls=result.calls;
    const me=g.players[next.you],drawn=me.hand?.find(t=>t.drawn);
    if(drawn&&sameRound&&(pg.players[next.you].hand?.length||0)<me.hand.length)fx.draw=drawn.id;
    if(pg&&pg.phase==='exchange'&&g.phase==='dingque')fx.received=true;
    const acting=g.options.some(o=>o.kind!=='continue');
    if(fx.fresh&&acting&&!next.players[next.you].auto&&(g.phase!=='playing'||g.turn===next.you))fx.myTurn=true;
    if(g.summary&&!(pg?.summary)){
      // Let the winning call land before the score sheet slides in.
      resultReady=!before;clearTimeout(resultTimer);
      if(before)resultTimer=setTimeout(()=>{resultReady=true;resultEnter=true;render();celebrate();},fx.calls.some(c=>CALLS[c.call]?.[0]==='win')?1350:600);
    }
    if(!g.summary)resultReady=true;
  }else{callRoom=null;if(before&&next.players.filter(Boolean).length>before.players.filter(Boolean).length)sfx('join');}
  room=next;clockOffset=room.serverTime-Date.now();
  if(room.deadline!==deadlineSeen){deadlineSeen=room.deadline;if(room.deadline)deadlineSpan=Math.max(1000,room.deadline-room.serverTime);}
  render(fx);
  updateReplayContext({holding:Boolean(room.players[room.you]?.reviewing),live:Boolean(g&&!['settlement','finished'].includes(g.phase))});
  if(!g||document.hidden)return;
  if(fx.deal)sfx('deal');
  for(const seat of fx.discards){
    const tile=document.querySelector(`[data-river="${seat}"] .rtile:last-child`);
    flyFrom(tile,sources.get(seat),{spin:seat===room.you?-8:10});sfx(seat===room.you?'discard':'discardFar');
  }
  if(fx.draw&&!fx.deal)sfx('draw');
  if(fx.received){sfx('swap');toast(`换三张完成，和${g.exchangeDirection===2?'对家':g.exchangeDirection===1?'下家':'上家'}交换，带金边的是新到的牌`);}
  for(const call of fx.calls){
    if(call.call==='补花'){sfx('flower');continue;}
    const [kind,sound,line]=CALLS[call.call]||['pong','pong',null];
    splash(call.call,kind,zoneRect(call.seat));sfx(sound);say(line);
    if(kind==='win')shake($('.felt'));
  }
  for(const [seat,amount] of fx.scores)floatScore(amount,zoneRect(seat));
  if(fx.scores.length)sfx('coin');
  if(fx.myTurn&&!fx.calls.length&&!fx.deal)sfx('turn');
}
function celebrate(){
  const g=room?.game,r=g?.summary;if(!r||document.hidden)return;
  if(g.phase==='finished'){const best=Math.max(...g.players.map(p=>p.score));if(g.players[room.you].score===best){confetti(220);sfx('win');}else sfx('lose');return;}
  const delta=r.deltas[room.you];
  if(r.winners?.includes(room.you)||delta>0){confetti(r.winners?.includes(room.you)?200:90);sfx('win');}
  else if(delta<0)sfx('lose');else sfx('drawn');
}
function showEmote(seat,id){
  const item=EMOTES[id];if(!item||!room||document.hidden)return;
  bubble(item[0],item[1],zoneRect(seat));sfx('pop');
}

// ---- Shared chrome -----------------------------------------------------
const soundButtons=()=>`<button class="round-btn" data-ui="music" aria-pressed="${prefs.music}" aria-label="背景音乐" title="背景音乐">${icon('music')}</button><button class="round-btn" data-ui="sfx" aria-pressed="${prefs.sfx}" aria-label="音效" title="音效">${icon('sound')}</button>`;
const brand=()=>`<a class="brand" href="${BASE.pathname}" aria-label="奶家麻将">${logo}<span class="brand-name">奶家麻将</span></a>`;
function topbar(){
  return `<header class="bar">${brand()}<nav class="bar-nav"><button class="pill-btn" data-ui="learn" aria-label="新手教程">${icon('book')}<span>新手教程</span></button><button class="pill-btn" data-ui="rules" aria-label="房规">${icon('rules')}<span>房规</span></button><a class="pill-btn" href="${new URL('catalog.html',BASE).pathname}" target="_blank" rel="noopener">${icon('tiles')}<span>整副牌面</span></a>${soundButtons()}</nav></header>`;
}
const scenery=()=>`<div class="scenery" aria-hidden="true"><i class="blob b1"></i><i class="blob b2"></i><i class="blob b3"></i>${['p1','s1','z7','m1','z1','p5'].map((c,i)=>`<span class="drift d${i+1}">${img(c)}</span>`).join('')}</div>`;

// ---- Home --------------------------------------------------------------
function renderHome(){
  const name=localStorage.getItem('nai-nickname')||'';
  app.innerHTML=`${scenery()}${topbar()}<main class="home">
  <section class="hero"><h1 class="title" aria-label="奶家麻将">${[...'奶家麻将'].map((c,i)=>`<span style="--i:${i}">${c}</span>`).join('')}</h1><p class="slogan">奶友，来一桌！</p>
    <div class="parade" aria-hidden="true">${[0,1,2,3].map(i=>`<span class="pal p${i}" style="--i:${i}">${character(i)}</span>`).join('')}</div>
    <ul class="perks"><li>1–4 人同桌</li><li>机器人补位</li><li>三套规则</li><li>自动算分</li></ul></section>
  <section class="entry" aria-label="创建或加入房间">
    <label class="field"><span>怎么称呼你？</span><input id="nickname" maxlength="16" autocomplete="nickname" placeholder="输入你的昵称" value="${esc(name)}"></label>
    <div class="modes" role="group" aria-label="选择规则">${Object.entries(MODES).map(([id,mode])=>`<button class="mode mode-${id}" data-mode="${id}" aria-pressed="${homeMode===id}"><i>${mode.symbol}</i><b>${mode.label}</b><small>${mode.description}</small></button>`).join('')}</div>
    <div class="lengths game-lengths" role="group" aria-label="${MODES[homeMode].lengthLabel}">${lengthsMarkup()}</div>
    <div class="bot-choice">${botLevelMarkup(homeBotLevel,true)}</div>
    <button class="button primary big" data-ui="create">开一桌 ${icon('arrow')}</button>
    <div class="or"><span>朋友已经开好桌？</span></div>
    <div class="join"><input id="join-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" aria-label="六位房间号" placeholder="6 位房间号" value="${esc(inviteCode||'')}"><button class="button secondary" data-ui="join">加入</button></div>
  </section></main>`;
}

const lengthsMarkup=()=>`<span>${MODES[homeMode].lengthLabel}</span>${MODES[homeMode].lengths.map(([value,label])=>`<button data-length="${value}" aria-pressed="${homeLengths[homeMode]===value}">${label}</button>`).join('')}`;
function botLevelMarkup(level,editable){
  const selected=BOT_LEVELS[level]||BOT_LEVELS[DEFAULT_BOT_LEVEL];
  return editable?`<div class="lengths bot-levels" role="group" aria-label="机器人难度"><span>机器人难度</span>${Object.entries(BOT_LEVELS).map(([key,item])=>`<button data-bot-level="${key}" aria-label="${item.label}难度机器人" aria-pressed="${level===key}">${item.label}</button>`).join('')}</div>`:`<b class="bot-level-label">机器人难度：${selected.label}</b>`;
}
function refreshChoices(){
  for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',b.dataset.mode===homeMode);
  const box=$('.game-lengths');box.setAttribute('aria-label',MODES[homeMode].lengthLabel);box.innerHTML=lengthsMarkup();
}

// ---- Lobby -------------------------------------------------------------
function renderLobby(){
  const count=room.players.filter(Boolean).length,me=room.players[room.you],host=room.you===room.host,empty=4-count;
  const othersReady=room.players.every((p,i)=>!p||i===room.host||(p.online&&p.ready));
  const enter=lobbyShown!==room.code;lobbyShown=room.code;
  app.innerHTML=`${scenery()}${topbar()}<main class="lobby ${enter?'enter':''}">
  <div class="lobby-head"><p class="mode-chip mode-${room.mode}"><i>${MODES[room.mode].symbol}</i><span>${MODES[room.mode].label}</span><small>${settingsLine()}</small></p><h1>${count===4?(othersReady?'奶友到齐，开打！':'等待奶友准备'):'准备开桌'}</h1>
    <div class="invite"><span>房间号</span><strong>${[...room.code].map(c=>`<i>${c}</i>`).join('')}</strong><button class="button secondary" data-ui="copy-code">${icon('copy')}复制号码</button><button class="button secondary" data-ui="copy-link">邀请链接</button></div></div>
  <div class="lobby-table"><div class="lobby-felt"><b>${count}<small>/4</small></b><span>${empty?'已入座':'全部入座'}</span></div>
    ${room.players.map((p,i)=>{const pos=POS[(i-room.you+4)%4];return `<${p?'div':'button'} class="seat seat-${pos} ${p?'taken':'free'} ${i===room.you?'mine':''} ${p&&(p.ready||i===room.host)?'ready':''}" ${p?'':`data-seat="${i}" aria-label="坐到 ${i+1} 号位"`}><span class="seat-face">${p?character(i):'<i class="plus">+</i>'}${p&&(p.ready||i===room.host)?'<i class="tick">✓</i>':''}</span><b>${p?esc(p.name):'坐这里'}</b><small>${p?`${i===room.host?'房主':!p.online?'暂时离线':p.ready?'已准备':'还没准备'}${i===room.you?'（你）':''}`:'空座'}</small></${p?'div':'button'}>`;}).join('')}
  </div>
  <div class="lobby-controls"><div class="bot-choice">${botLevelMarkup(room.settings.botLevel,host)}</div>
  <div class="lobby-ctl">${host?`<button class="button primary big" data-ui="start" ${othersReady?'':'disabled'}>${empty?'机器人补位，开局':'开始对局'} ${icon('arrow')}</button>`:`<button class="button ${me.ready?'secondary':'primary'} big" data-ui="ready">${me.ready?'取消准备':'我准备好了'}</button>`}<button class="text-button" data-ui="leave">离开房间</button></div></div>
  <p class="hint">${host?(othersReady?'':'等其他奶友准备。'):(me.ready?'已准备，等房主开局。':'准备好后请点“我准备好了”。')} 点击空座可以换位置。</p></main>`;
}

// ---- Table -------------------------------------------------------------
function chip(p){
  const g=room.game,m=room.players[p.seat],tags=[];
  if(p.seat===g.dealer)tags.push('<i class="tag dealer">庄</i>');
  if(p.riichi)tags.push('<i class="tag riichi">立直</i>');
  if(p.missing)tags.push(`<i class="tag miss">缺${SUITS[p.missing]}</i>`);else if(p.chosen)tags.push('<i class="tag ok">已选</i>');
  if(p.won&&room.mode==='sichuan')tags.push(`<i class="tag won">第${p.winOrder||1}胡</i>`);
  if(m.auto)tags.push('<i class="tag auto">托管</i>');
  if(!m.online)tags.push('<i class="tag off">离线</i>');
  if(p.flowers?.length)tags.push(`<button class="tag flower" data-flower-seat="${p.seat}" aria-label="查看${esc(m.name)}的花牌">花 ${p.flowers.length}</button>`);
  return `<div class="chip ${g.turn===p.seat&&!g.summary?'is-turn':''} ${p.won?'is-won':''}"><span class="face">${character(p.seat)}<i class="wind">${p.wind}</i></span><span class="who"><b>${esc(m.name)}${p.seat===room.you?'<small>你</small>':''}</b><span class="score">${p.score.toLocaleString()}<small>${unit()}</small></span></span><span class="tags">${tags.join('')}</span></div>`;
}
const meldsMarkup=p=>p.melds.length?`<div class="melds">${p.melds.map(m=>`<span class="meld ${m.concealed?'concealed':''}" title="${m.concealed?'暗杠':m.kind==='kong'?'杠':'副露'}">${m.tiles.map((code,i)=>img(m.concealed&&(i===0||i===m.tiles.length-1)?'_':code)).join('')}</span>`).join('')}</div>`:'';
function winGroups(p){
  if(room.mode==='mcr'&&p.winningGroups)return p.winningGroups.map(g=>({...g,tiles:g.tiles.map(code=>({code}))}));
  const yaku=p.winYaku?.length?p.winYaku:room.game.summary?.yaku||[];
  return winningGroups(p.hand,{sevenPairs:yaku.some(y=>/七[对対]/.test(y.name)),allTriplets:yaku.some(y=>/对对胡|対々和/.test(y.name))});
}
const groupedHand=p=>winGroups(p).map(g=>`<span class="group" title="${g.kind}">${g.tiles.map(t=>img(t.code)).join('')}</span>`).join('');
function opponent(seat){
  const p=room.game.players[seat],pos=posOf(seat);
  const winning=!p.hand&&p.winningTile;
  const tiles=p.hand?(p.won?groupedHand(p):p.hand.map(t=>img(t.code)).join('')):Array.from({length:p.handCount-(winning?1:0)},()=>img('_')).join('');
  return `<section class="opp opp-${pos}" data-zone="${seat}" aria-label="${esc(room.players[seat].name)}的牌">${chip(p)}<div class="opp-tiles"><div class="opp-hand ${p.hand?'shown':'hidden'}">${tiles}</div>${winning?`<span class="won-discard" title="胡牌张：${tileName(winning.code)}" aria-label="胡牌张：${tileName(winning.code)}">${img(winning.code)}</span>`:''}${meldsMarkup(p)}</div></section>`;
}
function river(seat){
  const p=room.game.players[seat],pos=posOf(seat),last=room.game.lastDiscard;
  return `<div class="river r-${pos}" data-position="${pos}" data-river="${seat}" aria-label="${esc(room.players[seat].name)}的弃牌，共 ${p.river.length} 张">${p.river.map((t,i)=>`<span class="rtile ${t.called?'called':''} ${t.riichi?'declared':''} ${t.last||(last?.seat===seat&&i===p.river.length-1&&!t.called)?'latest':''}" title="${tileName(t.code)}${t.called?'（已被吃碰杠）':''}${t.riichi?'（立直宣告牌）':''}">${img(t.code)}</span>`).join('')}</div>`;
}
function compass(){
  const g=room.game;
  return `<div class="compass ${g.summary?'':'turn-'+(g.turn===null||g.turn===undefined?'none':posOf(g.turn))}">${[0,1,2,3].map(o=>{const p=g.players[seatAt(o)];return `<i class="cw cw-${POS[o]}">${p.wind}</i>`;}).join('')}<div class="core"><span class="clock"><b class="turn-clock">–</b></span></div><small class="remain">余 <b>${g.remaining}</b> 张</small></div>`;
}
function hudMiddle(){
  const g=room.game;
  if(room.mode==='riichi')return `<div class="hud-mid"><span class="dora"><small>宝牌</small>${g.dora.map(c=>img(doraFromIndicator(c))).join('')}</span><span class="dora dim"><small>指示牌</small>${g.dora.map(c=>img(c)).join('')}</span><span class="sticks">${g.honba} 本场　${g.riichiSticks} 立直棒</span><button class="q" data-ui="dora-help" aria-label="宝牌怎么算">?</button></div>`;
  if(room.mode==='mcr')return `<div class="hud-mid">${g.waitDetails?.length?g.waitDetails.map(w=>`<span class="wait ${w.ron?'ron':w.selfDraw?'self':'short'}">${img(w.code)}<small>${w.ron?`可点和 ${w.ronPoints}分`:w.selfDraw?'仅可自摸':'未满 8 分'}</small></span>`).join(''):'<span class="sticks">不算花牌，满 8 分才能胡</span>'}<button class="q wide" data-ui="patterns">番种</button></div>`;
  return `<div class="hud-mid"></div>`;
}
function promptText(){
  const g=room.game,me=g.players[room.you],options=g.options,member=room.players[room.you];
  if(g.fault)return esc(g.fault);
  if(member.auto&&!g.summary)return '机器人正在替你打牌';
  if(g.phase==='buhua')return options.length?'起手补花，选补花或暂时保留':'等其他奶友补花';
  if(arranging)return moveTile?'再点一张牌，交换这两张的位置':'点两张手牌交换位置';
  if(g.phase==='exchange')return options.length?`选三张同花色牌交换 <b>${selected.size}/3</b>`:'已选好，等其他奶友换牌';
  if(g.phase==='dingque')return options.length?'选择这一局的缺门花色':'已定缺，等其他奶友选择';
  if(g.phase==='settlement')return '本局结束';
  if(g.phase==='finished')return '这桌打完了';
  if(me.won)return '你已胡牌，其他人继续打，本局结束后一起算分';
  const win=options.find(o=>o.kind==='win');
  if(win)return g.phase==='reaction'?'这张牌可以胡，选择胡牌或跳过':'可以自摸胡牌';
  if(g.phase==='waiting')return '等待下一步';
  if(g.phase==='reaction')return options.length?(g.pendingKong?`${esc(room.players[g.pendingKong.seat].name)}加杠${tileName(g.pendingKong.tile)}，要抢杠胡吗？`:'这张牌，你要吗？'):'等待下一步';
  if(g.turn===room.you){
    const tile=me.hand.find(t=>selected.has(t.id));
    if(tileOption(options,tile,'riichi'))return `已选${tileName(tile.code)}，立直还是默听？`;
    if(tile)return `已选${tileName(tile.code)}，再点一次打出`;
    return options.some(o=>o.kind==='riichi')?'亮着的牌可以立直，先选牌':'轮到你了，点一张牌，再点一次打出';
  }
  return `等 ${esc(room.players[g.turn]?.name||'奶友')} 出牌`;
}
function handMarkup(me,fx){
  if(me.won)return `<div class="hand won">${groupedHand(me)}</div>`;
  const g=room.game,options=g.options,exchange=g.phase==='exchange'&&options.length,auto=room.players[room.you].auto;
  const hasRiichi=options.some(o=>o.kind==='riichi')&&!arranging,discarding=options.some(o=>o.kind==='discard');
  return `<div class="hand ${fx.deal?'dealing':''}">${handOrder.reconcile(me.hand||[]).map((t,i)=>{
    const option=tileOption(options,t),canRiichi=Boolean(tileOption(options,t,'riichi'));
    const selectable=!auto&&(arranging||exchange||Boolean(option)),sel=arranging?moveTile===t.id:selected.has(t.id);
    const cls=['htile',sel&&'sel',sel&&fx.lift===t.id&&'lift',t.drawn&&'drawn',t.drawn&&fx.draw===t.id&&'draw-in',t.received&&'received',t.received&&fx.received&&'pop-in',me.missing===t.code[0]&&'missing',selectable&&'can',discarding&&!option&&!arranging&&'dim',hasRiichi&&canRiichi&&'riichi-ok',hasRiichi&&!canRiichi&&'dim'].filter(Boolean).join(' ');
    return `<button class="${cls}" style="--i:${i}" data-hand="${esc(t.id)}" ${selectable?'':'disabled'} aria-pressed="${sel}" aria-label="${tileName(t.code)}${t.drawn?'，刚摸的牌':''}${hasRiichi&&canRiichi?'，可立直':''}">${img(t.code)}${tileHints?`<span class="name">${tileName(t.code)}</span>`:''}${exchange&&sel?'<span class="mark">✓</span>':''}${me.missing===t.code[0]?'<span class="mark miss">缺</span>':''}</button>`;
  }).join('')}</div>`;
}
function actionButtons(fx){
  const g=room.game,opts=g.options,me=g.players[room.you];
  if(room.players[room.you].auto&&!g.summary)return '<button class="call kind-pass" data-ui="auto">取消托管</button>';
  if(arranging)return '<button class="call kind-win" data-ui="arrange">完成理牌</button>';
  let html='';
  if(g.phase==='dingque'&&opts.length){
    const size=s=>me.hand.filter(t=>t.code[0]===s).length,best=opts.toSorted((a,b)=>size(a.suit)-size(b.suit))[0];
    html=opts.map(o=>`<button class="call kind-miss ${o===best?'best':''}" data-choice="${esc(o.id)}">${img(o.suit+'5')}<b>${o.label}</b><small>手里 ${size(o.suit)} 张${o===best?'，推荐':''}</small></button>`).join('');
  }else{
    if(g.phase==='exchange'&&opts.length)html+='<button class="call kind-pass" data-ui="pick-exchange">帮我选</button>';
    html+=opts.filter(o=>!['discard','riichi','continue'].includes(o.kind)).map(o=>`<button class="call kind-${o.kind}" data-choice="${esc(o.id)}" ${o.kind==='exchange'&&selected.size!==3?'disabled':''}>${o.meld?`<span class="call-meld">${o.meld.map(c=>img(c)).join('')}</span>`:''}<b>${esc(o.label)}</b></button>`).join('');
    const tile=me.hand?.find(t=>selected.has(t.id));
    if(tileOption(opts,tile,'riichi'))html+='<button class="call kind-riichi" data-ui="declare-riichi"><b>立直</b></button><button class="call kind-pong" data-ui="discard"><b>默听打出</b></button>';
    else if(tileOption(opts,tile))html+='<button class="call kind-discard" data-ui="discard"><b>打出</b></button>';
  }
  return fx.fresh?html.replaceAll('class="call ','class="call pop '):html;
}
function renderGame(fx){
  const g=room.game,me=g.players[room.you],member=room.players[room.you],acting=g.options.some(o=>o.kind!=='continue')&&!member.auto;
  app.innerHTML=`<main class="table-page rule-${room.mode} ${acting?'my-move':''}">
  <header class="hud"><a class="brand" href="${BASE.pathname}" aria-label="奶家麻将">${logo}</a><div class="hud-round"><b>${MODES[room.mode].label}</b><span>${g.round}</span></div>${hudMiddle()}<nav class="hud-nav"><button class="pill-btn code-btn" data-ui="copy-code" title="复制房间号"><small>房间</small><b>${room.code}</b></button>${soundButtons()}<button class="round-btn" data-ui="menu" aria-label="打开牌桌菜单">${icon('menu')}</button></nav></header>
  <div class="felt">${opponent(seatAt(2))}${opponent(seatAt(3))}${opponent(seatAt(1))}
    <div class="middle">${river(seatAt(2))}${river(seatAt(3))}${river(seatAt(1))}${river(room.you)}${compass()}</div>
    <i class="anchor-me" data-zone="${room.you}"></i></div>
  <section class="dock" aria-label="你的手牌和操作">
    <div class="dock-top"><div class="myseat">${chip(me)}<button class="round-btn" data-ui="emote" aria-label="发表情" aria-expanded="${emoteOpen}">${icon('smile')}</button><button class="round-btn ${member.auto?'on':''}" data-ui="auto" aria-pressed="${member.auto}" aria-label="托管" title="托管：让机器人帮你打">${icon('robot')}</button></div><div class="say"><p class="prompt">${promptText()}</p><span class="waits">${g.waits?.length?`<small>听牌</small>${g.waits.map(c=>img(c)).join('')}${g.furiten?'<em>振听，只能自摸</em>':''}`:me.missing&&me.hand?.some(t=>t.code[0]===me.missing)?`<small>请先打完${SUITS[me.missing]}子</small>`:''}</span></div><div class="calls">${actionButtons(fx)}</div></div>
    <div class="rail ${arranging?'arranging':''} ${tileHints?'named':''}">${handMarkup(me,fx)}${meldsMarkup(me)}</div>
    <div class="dock-foot">${!me.won&&!g.summary?`<button class="text-button" data-ui="arrange" aria-pressed="${arranging}">${icon('swap')}${arranging?'完成理牌':'手动理牌'}</button><button class="text-button" data-ui="sort">${icon('sort')}自动理牌</button>`:''}<button class="text-button" data-ui="hints" aria-pressed="${tileHints}">牌名提示：${tileHints?'开':'关'}</button></div>
    ${emoteOpen?`<div class="emotes ${fx.emote?'pop':''}" role="menu" aria-label="表情">${EMOTES.map(([face,text],i)=>`<button data-emote="${i}" role="menuitem"><span>${face}</span><small>${text}</small></button>`).join('')}</div>`:''}
  </section></main>${g.summary&&resultReady?resultMarkup():''}`;
  resultEnter=false;updateClock();
}

// ---- Settlement --------------------------------------------------------
function settlementHands(){
  const g=room.game;
  if(!['settlement','finished'].includes(g.phase))return '';
  const players=g.players.filter(p=>Array.isArray(p.hand));
  if(!players.length)return '<p>这局没有可查看的手牌。</p>';
  const selected=players.find(p=>p.seat===reviewSeat)||players.find(p=>p.seat!==room.you)||players[0];
  const hand=selected.won?`<div class="review-groups">${groupedHand(selected)}</div>`:`<div class="review-concealed">${selected.hand.toSorted((a,b)=>sortCodes(a.code,b.code)).map(t=>img(t.code)).join('')}</div>`;
  const status=[selected.won?(selected.winOrder?`第 ${selected.winOrder} 个胡牌`:'已胡牌'):'本局未胡',selected.riichi?'已立直':'',selected.missing?`定缺${SUITS[selected.missing]}`:''].filter(Boolean).join('，');
  return `<section class="settlement-hands" aria-label="四家手牌"><div class="review-players" role="group" aria-label="选择玩家">${players.map(p=>`<button class="button secondary" data-review-seat="${p.seat}" aria-pressed="${p.seat===selected.seat}" aria-label="查看${esc(room.players[p.seat].name)}${p.seat===room.you?'（你）':''}的手牌">${character(p.seat)}<span>${esc(room.players[p.seat].name)}${p.seat===room.you?'（你）':''}</span></button>`).join('')}</div>
  <p class="review-status">${g.phase==='finished'?'最后一局，':''}${status}</p><div class="review-rack" aria-label="${esc(room.players[selected.seat].name)}的结算手牌">${hand}</div>
  ${selected.melds.length?`<div class="review-melds" aria-label="吃碰杠">${selected.melds.map(m=>`<figure><div>${m.tiles.map(c=>img(c)).join('')}</div><figcaption>${m.concealed?'暗杠':m.tiles.length===4?(m.added?'加杠':'明杠'):new Set(m.tiles).size===1?'碰':'吃'}</figcaption></figure>`).join('')}</div>`:''}
  ${selected.flowers?.length?`<div class="review-flowers"><span>花牌</span>${selected.flowers.map(c=>img(c)).join('')}</div>`:''}</section>`;
}
function scoreExplanation(r){
  const g=room.game;
  const hands=(r.winners||[]).map(seat=>{const p=g.players[seat];return p.hand?`<div class="win-hand"><span class="win-who">${character(seat)}<b>${esc(room.players[seat].name)}</b></span><div class="win-tiles">${groupedHand(p)}${p.melds.map(m=>`<span class="group open">${m.tiles.map(c=>img(c)).join('')}</span>`).join('')}</div></div>`:'';}).join('');
  let text='';
  if(r.scoring?.kind==='mcr'){const s=r.scoring;text=`胡牌张：${tileName(s.winningTile)}。非花牌番种 ${s.qualifyingPoints} 分，花牌 ${s.flowerPoints} 分，总计 ${s.totalFanPoints} 分。${s.from===null?`自摸：三家各付 8 ＋ ${s.totalFanPoints} = ${8+s.totalFanPoints} 分。`:`点和：点炮者付 ${8+s.totalFanPoints} 分，另两家各付 8 分。`}`;}
  else if(r.scoring){const s=r.scoring;text=`${s.dealer?'庄家':'闲家'}${s.from===null?'自摸':'荣和'}，${s.yakuman?`${s.yakuman} 倍役满`:`${s.fan} 番 ${s.fu} 符`}，和牌点数 ${s.points.toLocaleString()} 点。${s.honba?`另计 ${s.honba} 本场。`:''}${s.sticks?`收取 ${s.sticks} 根立直棒。`:''}`;}
  else if(room.mode==='sichuan'&&r.wins?.length)text=r.wins.map(w=>`${esc(room.players[w.seat].name)}：${w.yaku.map(y=>y.name).join('＋')}，${w.fan} 番${w.fan>3?'（按 3 番封顶）':''}，${w.from===null?`自摸每家付 ${w.payment}`:`${esc(room.players[w.from].name)}点炮付 ${w.payment}`}，收入 ${w.total} 分。`).join('<br>');
  else text=room.mode==='mcr'?'本盘流局，四家分数不变。':room.mode==='riichi'?'这局流局，听牌和没听牌之间的付款已算好，下面是四家的点数变化。':'这一局没有人胡牌，杠分、查花猪、查大叫和退杠分都已计入。';
  return `${hands}<p class="explain">${text}</p>`;
}
function resultMarkup(){
  const g=room.game,r=g.summary,finished=g.phase==='finished',mine=r.deltas?.[room.you]||0;
  const best=Math.max(...g.players.map(p=>p.score)),champion=finished&&g.players[room.you].score===best;
  const mood=finished?(champion?'win':'calm'):r.winners?.includes(room.you)||mine>0?'win':mine<0?'lose':'calm';
  const title=finished?(champion?'你是这桌的奶王！':'这桌打完了'):r.winners?.includes(room.you)?`${esc(r.title)}，胡啦！`:esc(r.title);
  const rows=g.players.toSorted((a,b)=>finished?b.score-a.score:a.seat-b.seat).map((p,i)=>`<li class="${p.seat===room.you?'mine':''}" style="--i:${i}">${finished?`<i class="rank r${i+1}">${i+1}</i>`:''}<span class="row-face">${character(p.seat)}</span><b>${esc(room.players[p.seat].name)}${p.seat===room.you?'<small>你</small>':''}</b><strong>${p.score.toLocaleString()}</strong>${finished?'':`<em class="${r.deltas[p.seat]>0?'gain':r.deltas[p.seat]<0?'loss':''}">${signed(r.deltas[p.seat])}</em>`}</li>`).join('');
  const ready=r.ready?.filter(Boolean).length||0;
  const reviewers=room.players.filter(p=>p?.online&&p.reviewing);
  return `<div class="result-scrim ${resultEnter?'enter':''}"><section class="result mood-${mood}" role="dialog" aria-modal="true" aria-labelledby="result-title"><div class="ribbon"><h2 id="result-title">${title}</h2></div><p class="result-detail">${finished?`${MODES[room.mode].label}，最终排名`:esc(r.detail)}${!finished&&mine?`，你 <b class="${mine>0?'gain':'loss'}">${signed(mine)}</b> ${unit()}`:''}</p>
  <div class="result-tabs" role="group" aria-label="结算内容"><button class="button secondary" data-result-tab="score" aria-pressed="${resultTab==='score'}">计分结果</button><button class="button secondary" data-result-tab="hands" aria-pressed="${resultTab==='hands'}">四家手牌</button>${g.replay?.current?'<button class="button secondary" data-ui="replay">完整复盘</button>':''}</div>
  <div class="result-body">${resultTab==='hands'?settlementHands():`${!finished?scoreExplanation(r):''}${r.yaku?.length?`<div class="yaku">${r.yaku.map(y=>`<span>${esc(y.name)}<b>${esc(y.fan)}${typeof y.fan==='number'?(room.mode==='mcr'?'分':'番'):''}</b></span>`).join('')}</div>`:''}${r.ura?.length?`<div class="ura"><small>里宝牌指示</small>${r.ura.map(c=>img(c)).join('')}</div>`:''}
  <ol class="scores">${rows}</ol>${g.advice?`<aside class="round-advice" aria-label="本局打牌建议"><small>${finished?'最后一局的小建议':'这局的小建议'}</small><h3>${esc(g.advice.title)}</h3><p>${esc(g.advice.text)}</p></aside>`:''}${!finished&&r.details?.length?`<details class="details"><summary>查看每一笔计分</summary>${r.details.map(d=>`<p>${esc(room.players[d.from].name)} → ${esc(room.players[d.to].name)}，${esc(d.reason)} <b>${d.amount}</b> 分</p>`).join('')}</details>`:''}`}</div>
  <div class="result-actions">${finished?`${room.you===room.host?'<button class="button primary big" data-ui="rematch">再开一场</button>':'<span class="waiting">等房主再开一场…</span>'}<button class="text-button" data-ui="leave">离开房间</button>`:`${g.options.some(o=>o.kind==='continue')?'<button class="button primary big" data-choice="continue">下一局</button>':'<span class="waiting">已准备，等其他奶友…</span>'}<small class="ready-count">${reviewers.length?`${reviewers.map(p=>esc(p.name)).join('、')}正在看复盘`:`${ready}/4 已准备，<span class="turn-clock">–</span> 秒后自动继续`}</small><button class="text-button" data-ui="leave">退出对局</button>`}</div></section></div>`;
}

// ---- Render loop -------------------------------------------------------
function render(fx={}){
  const root=document.documentElement;
  root.classList.toggle('in-game',Boolean(room?.game));root.classList.toggle('in-lobby',Boolean(room&&!room.game));
  setScene(room?.game?'table':'home',room?.mode);
  syncViewport(Boolean(room?.game));
  if(!room||room.game)lobbyShown=null;
  if(!room)renderHome();else if(!room.game){emoteOpen=false;renderLobby();}else renderGame(fx);
  observeRivers($('.middle'));
}
function updateClock(){
  if(!room?.deadline){for(const el of document.querySelectorAll('.turn-clock')){el.textContent='–';el.classList.remove('urgent');}$('.clock')?.style.setProperty('--p','0');return;}
  const left=room.deadline-Date.now()-clockOffset,seconds=Math.max(0,Math.ceil(left/1000));
  for(const el of document.querySelectorAll('.turn-clock')){el.textContent=seconds;el.classList.toggle('urgent',seconds<=10);}
  const ring=$('.clock');if(ring)ring.style.setProperty('--p',Math.max(0,Math.min(1,left/deadlineSpan)).toFixed(3));
  const mine=room.game&&!room.game.summary&&!room.players[room.you].auto&&myOptions().length;
  if(mine&&seconds<=5&&seconds>0&&seconds!==lastTick){lastTick=seconds;sfx('tick');}
}
async function copy(text,message='已复制，发给奶友就能入座'){
  try{await navigator.clipboard.writeText(text);}catch{const input=document.createElement('textarea');input.value=text;document.body.append(input);input.select();document.execCommand('copy');input.remove();}
  toast(message);
}

// ---- Dialogs -----------------------------------------------------------
function showGameMenu(){
  let dialog=$('#table-menu');
  if(!dialog){dialog=document.createElement('dialog');dialog.id='table-menu';dialog.setAttribute('aria-labelledby','table-menu-title');document.body.append(dialog);}
  const sw=(ui,label,on)=>`<button class="switch" data-ui="${ui}" role="switch" aria-checked="${on}"><span>${label}</span><i></i></button>`;
  dialog.innerHTML=`<div class="menu-head"><h2 id="table-menu-title">牌桌菜单</h2><button class="pill-btn code-btn" data-ui="copy-code"><small>房间</small><b>${room.code}</b>${icon('copy')}</button><button class="dialog-x" data-ui="close-menu" aria-label="关闭牌桌菜单">×</button></div>
  <div class="menu-switches">${sw('music','背景音乐',prefs.music)}${sw('sfx','音效',prefs.sfx)}${sw('voice','语音报牌',prefs.voice)}${sw('hints','牌名提示',tileHints)}${sw('auto','托管',room.players[room.you].auto)}${room.mode==='mcr'?sw('autoflower','自动补花',room.game.autoFlowers):''}${canFullscreen()?sw('fullscreen','全屏',isFullscreen()):''}${isPhone()?sw('upright','竖屏布局',prefersUpright()):''}</div>${isPhone()&&!canFullscreen()&&!isStandalone()?'<p class="menu-tip">想要全屏：点浏览器的分享按钮，选「添加到主屏幕」，从桌面图标打开就是全屏。</p>':''}
  <div class="menu-list"><button data-ui="history">本局记录和计分</button>${room.game.replay?`<button data-ui="replay">${room.game.replay.current?'完整复盘':'上一局完整复盘'}</button>`:''}${document.documentElement.classList.contains('short')&&!room.game.players[room.you].won&&!room.game.summary?`<button data-ui="arrange">${arranging?'完成理牌':'手动理牌'}</button><button data-ui="sort">自动理牌</button>`:''}<button data-ui="learn">新手教程</button><button data-ui="rules">玩法规则</button>${room.mode==='mcr'?'<button data-ui="patterns">国标番种查询</button>':''}<button data-ui="copy-link">复制邀请链接</button><button class="danger" data-ui="leave">退出对局</button></div>`;
  if(!dialog.open)dialog.showModal();
}
async function requestLeave(){
  if(!room||busy)return;
  const active=room.game&&room.game.phase!=='finished';
  const humans=room.players.filter((p,i)=>p&&!p.bot&&i!==room.you).length;
  if(!active||!humans){await command({type:'leave'});return;}
  let dialog=$('#leave-dialog');
  if(!dialog){dialog=document.createElement('dialog');dialog.id='leave-dialog';dialog.setAttribute('aria-labelledby','leave-title');document.body.append(dialog);dialog.addEventListener('cancel',event=>event.preventDefault());}
  if(dialog.open)return;
  const code=room.code;
  dialog.innerHTML=`<h2 id="leave-title">让机器人接着打？</h2><p>桌上还有 ${humans} 位真人。确认退出后，机器人会用你的手牌和分数接着打。</p><p class="leave-error" role="alert"></p><div class="leave-actions"><button class="button secondary" data-exit-cancel autofocus>继续打牌</button><button class="button primary" data-exit-confirm>确认退出，交给机器人</button></div>`;
  dialog.querySelector('[data-exit-cancel]').onclick=()=>dialog.close();
  dialog.querySelector('[data-exit-confirm]').onclick=async()=>{
    if(busy)return;
    if(!room||room.code!==code){dialog.close();return;}
    const buttons=dialog.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);busy=true;
    try{await send({type:'leave',confirmed:true});dialog.close();}
    catch(error){dialog.querySelector('.leave-error').textContent=error.message;}
    finally{busy=false;buttons.forEach(b=>b.disabled=false);}
  };
  dialog.showModal();
}
async function discardSelected(riichi=false){
  const g=room.game,me=g.players[room.you],t=me.hand.find(t=>selected.has(t.id));if(!t)return;
  const opt=tileOption(g.options,t,riichi?'riichi':'discard');if(!opt)return;
  lastTapRect=document.querySelector(`[data-hand="${CSS.escape(t.id)}"]`)?.getBoundingClientRect()||null;
  await command({type:'action',decision:g.decision,choice:opt.id});
}
function pickExchange(){
  const hand=room.game.players[room.you].hand,size=s=>hand.filter(t=>t.code[0]===s).length;
  const suit=['m','p','s'].filter(s=>size(s)>=3).toSorted((a,b)=>size(a)-size(b))[0];
  // Keep pairs and neighbours where possible: give away the loneliest three tiles of the shortest suit.
  const tiles=hand.filter(t=>t.code[0]===suit),lonely=t=>tiles.filter(o=>o!==t&&Math.abs(o.code[1]-t.code[1])<=1).length;
  selected=new Set(tiles.toSorted((a,b)=>lonely(a)-lonely(b)).slice(0,3).map(t=>t.id));sfx('select');render();
}

// ---- Input -------------------------------------------------------------
document.addEventListener('click',async event=>{
  const target=event.target;
  const flowerButton=target.closest('[data-flower-seat]');if(flowerButton){const p=room.game.players[Number(flowerButton.dataset.flowerSeat)];sheet(`<h2 id="rules-title">${esc(room.players[p.seat].name)}的花牌</h2><p>已补 ${p.flowers.length} 张。非花牌番种满 8 分后，花牌每张加 1 分。</p><div class="flower-gallery">${p.flowers.map(c=>`<figure>${img(c)}<figcaption>${tileName(c)}</figcaption></figure>`).join('')}</div>`);return;}
  const rulesMode=target.closest('[data-rules-mode]');if(rulesMode){sheet(rulesHTML(rulesMode.dataset.rulesMode));return;}
  const mode=target.closest('[data-mode]');if(mode){homeMode=mode.dataset.mode;sfx('ui');refreshChoices();return;}
  const length=target.closest('[data-length]');if(length){homeLengths[homeMode]=length.dataset.length;sfx('ui');refreshChoices();return;}
  const level=target.closest('[data-bot-level]');if(level){
    const value=level.dataset.botLevel;sfx('ui');
    if(room)await command({type:'bot-level',level:value});
    else{homeBotLevel=value;localStorage.setItem('nai-bot-level',value);$('.bot-choice').innerHTML=botLevelMarkup(value,true);}
    return;
  }
  const emote=target.closest('[data-emote]');if(emote){emoteOpen=false;render();await command({type:'emote',id:Number(emote.dataset.emote)});return;}
  if(emoteOpen&&!target.closest('[data-ui="emote"]')){emoteOpen=false;render();}
  const hand=target.closest('[data-hand]');if(hand&&Date.now()-suppressClick<400)return;
  if(hand&&!hand.disabled){
    const id=hand.dataset.hand,g=room.game,me=g.players[room.you];
    if(arranging){if(moveTile&&moveTile!==id){handOrder.swap(moveTile,id);moveTile=null;sfx('draw');}else{moveTile=moveTile===id?null:id;sfx('select');}render({lift:id});return;}
    if(g.phase==='exchange'){
      if(selected.has(id))selected.delete(id);else{
        if(selected.size===3){toast('每次换三张');return;}
        const code=me.hand.find(t=>t.id===id).code;
        if(selected.size&&me.hand.find(t=>selected.has(t.id)).code[0]!==code[0]){toast('请选择同一花色的三张牌');sfx('error');return;}selected.add(id);
      }
      sfx('select');render({lift:id});return;
    }
    if(selected.has(id)){if(!tileOption(g.options,me.hand.find(t=>t.id===id),'riichi'))await discardSelected();}else{selected.clear();selected.add(id);sfx('select');render({lift:id});}
    return;
  }
  const resultControl=target.closest('[data-result-tab],[data-review-seat]');
  if(resultControl&&room?.game?.summary&&['settlement','finished'].includes(room.game.phase)){
    if(resultControl.dataset.resultTab)resultTab=resultControl.dataset.resultTab==='hands'?'hands':'score';
    if(resultControl.hasAttribute('data-review-seat'))reviewSeat=Number(resultControl.dataset.reviewSeat);
    const focus=resultControl.dataset.resultTab?`[data-result-tab="${resultTab}"]`:`[data-review-seat="${reviewSeat}"]`;
    sfx('ui');render();$(focus)?.focus({preventScroll:true});return;
  }
  const seat=target.closest('[data-seat]');if(seat){sfx('ui');await command({type:'seat',seat:Number(seat.dataset.seat)});return;}
  const action=target.closest('[data-choice]');if(action&&!action.disabled){const choice=action.dataset.choice;sfx('ui');await command({type:'action',decision:room.game.decision,choice,...(choice==='exchange'?{tiles:[...selected]}:{})});return;}
  const control=target.closest('[data-ui]');if(!control||control.disabled)return;
  const ui=control.dataset.ui,inMenu=Boolean(control.closest('#table-menu'));
  if(ui==='menu'){sfx('ui');showGameMenu();return;}
  if(['music','sfx','voice'].includes(ui)){const on=toggle(ui);for(const b of document.querySelectorAll(`.round-btn[data-ui="${ui}"]`))b.setAttribute('aria-pressed',on);if(inMenu)showGameMenu();return;}
  if(ui==='hints'){tileHints=!tileHints;localStorage.setItem('nai-tile-hints',tileHints?'on':'off');sfx('ui');if(inMenu)showGameMenu();render();return;}
  if(ui==='auto'){const on=!room.players[room.you].auto;sfx('ui');if(await command({type:'auto',enabled:on}))toast(on?'已开启托管，机器人帮你打':'已取消托管，轮到你自己打');if(inMenu&&$('#table-menu')?.open)showGameMenu();return;}
  if(ui==='fullscreen'){if(isFullscreen())await exitFullscreen();else if(!await enterFullscreen())toast('这个浏览器不支持全屏，可以添加到主屏幕后打开');if(inMenu&&$('#table-menu')?.open)showGameMenu();return;}
  if(ui==='upright'){setUpright(!prefersUpright());if(inMenu&&$('#table-menu')?.open)showGameMenu();render();return;}
  if(ui==='autoflower'){await command({type:'autoflower',enabled:!room.game.autoFlowers});if(inMenu&&$('#table-menu')?.open)showGameMenu();return;}
  if($('#table-menu')?.open)$('#table-menu').close();
  sfx('ui');
  if(ui==='replay'){
    if(busy||!room?.game?.replay)return;
    const code=room.code,id=room.game.replay.id;busy=true;
    try{
      const result=await send({type:'replay',id});
      if(room?.code!==code)return;
      openReplay(result.replay,{holding:Boolean(room.players[room.you].reviewing),live:!['settlement','finished'].includes(room.game.phase),onClose:()=>{
        if(room?.code===code&&connected&&!stopped)send({type:'replay-close'}).catch(error=>toast(error.message));
        document.querySelector('[data-ui="replay"]')?.focus({preventScroll:true});
      }});
    }catch(error){toast(error.message);}finally{busy=false;}
    return;
  }
  if(ui==='emote'){emoteOpen=!emoteOpen;render({emote:true});return;}
  if(ui==='dora-help'){sheet('<h2 id="rules-title">宝牌怎么看？</h2><p>牌桌上方直接显示当前宝牌。手里每有一张宝牌，胡牌时就多算一番。宝牌本身不算役，至少还要有一个役才能胡。</p><p>宝牌是指示牌的下一张：九后面是一，北后面是东，中后面是白。开杠后增加的宝牌也会显示。里宝牌只在立直胡牌后揭开，算进结算。</p>');return;}
  if(ui==='create'||ui==='join'){
    const nickname=$('#nickname').value.trim();if(!nickname){$('#nickname').focus();toast('先填一下昵称');return;}
    localStorage.setItem('nai-nickname',nickname);
    if(ui==='create')await command({type:'create',nickname,mode:homeMode,settings:{length:homeLengths[homeMode],rounds:Number(homeLengths[homeMode]),botLevel:homeBotLevel}});
    else{const code=$('#join-code').value.trim();if(!/^\d{6}$/.test(code)){toast('房间号是六位数字');return;}await command({type:'join',nickname,code});}
  }
  if(ui==='ready')await command({type:'ready',ready:!room.players[room.you].ready});
  if(['start','rematch'].includes(ui))await command({type:ui});
  if(ui==='leave')await requestLeave();
  if(ui==='copy-code')await copy(room.code);
  if(ui==='copy-link'){const url=new URL(BASE);url.searchParams.set('room',room.code);await copy(url.href);}
  if(ui==='patterns'){if($('#rules-dialog').open)$('#rules-dialog').close();openPatterns();}
  if(ui==='rules')sheet(rulesHTML(room?.mode||homeMode));
  if(ui==='history'){const g=room.game;sheet(`<h2 id="rules-title">本局记录和计分</h2>${g.payments?.length?`<details class="details" open><summary>每笔分数</summary>${g.payments.map(p=>`<p>${esc(room.players[p.from].name)} → ${esc(room.players[p.to].name)}，${esc(p.reason)} <b>${p.amount}</b> 分</p>`).join('')}</details>`:''}<ol class="history-list">${g.history.toReversed().map(h=>`<li>${h.seat!==null?`<b>${esc(room.players[h.seat].name)}</b> `:''}${esc(h.text)}</li>`).join('')}</ol>`);}
  if(ui==='learn')openLearning(room?.mode||homeMode,{returnLabel:room?.game?'返回对局':room?'返回房间':'去开桌',liveGame:Boolean(room?.game&&room.game.phase!=='finished')});
  if(ui==='declare-riichi')await discardSelected(true);
  if(ui==='arrange'){arranging=!arranging;moveTile=null;selected.clear();render();}
  if(ui==='sort'){handOrder.sort(room.game.players[room.you].hand);arranging=false;moveTile=null;selected.clear();render();}
  if(ui==='pick-exchange')pickExchange();
  if(ui==='discard')await discardSelected();
});
// Touch shortcut: flick a tile upwards to discard it straight away.
let flick=null,suppressClick=0;
document.addEventListener('pointerdown',event=>{const tile=event.target.closest?.('[data-hand]');flick=tile&&!tile.disabled?{id:tile.dataset.hand,x:event.clientX,y:event.clientY,size:tile.getBoundingClientRect()}:null;},{passive:true});
document.addEventListener('pointerup',async event=>{
  if(!flick||!room?.game||arranging)return;
  const start=flick;flick=null;
  const {dx,dy}=localDelta(event.clientX-start.x,event.clientY-start.y),reach=Math.max(start.size.width,start.size.height)*.45;
  if(dy>-reach||Math.abs(dx)>Math.abs(dy))return;
  const g=room.game,tile=g.players[room.you].hand?.find(t=>t.id===start.id);
  if(!tile||!tileOption(g.options,tile)||tileOption(g.options,tile,'riichi'))return;
  selected.clear();selected.add(tile.id);suppressClick=Date.now();await discardSelected();
},{passive:true});
$('#rules-dialog').addEventListener('click',event=>{if(event.target.closest('[data-ui="close-rules"]'))$('#rules-dialog').close();});
app.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target.id==='join-code')app.querySelector('[data-ui="join"]').click();if(event.key==='Enter'&&event.target.id==='nickname')app.querySelector('[data-ui="create"]').click();});
setInterval(updateClock,250);
unlockAudio();setupViewport();render();connect();
