import {tileImage,tileName,SUITS} from './tiles.js';
import {openLearning} from './learn.js';
import {tileOption,HandOrder,winningGroups} from './hand.js';
import {createNotices} from './notices.js';
import {setupOrientation} from './orientation.js';
import {doraFromIndicator} from './labels.js';
import {MODES} from './modes.js';
import {openPatterns} from './mcr-guide.js';
const BASE=new URL('../',import.meta.url);
const $=s=>document.querySelector(s),app=$('#app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const img=(code,cls='')=>`<img class="${cls}" src="${tileImage(code)}" alt="${esc(tileName(code))}" draggable="false">`;
const modeName=mode=>MODES[mode].label;
const characters=['naiwa','naigou','naiji','naidan'];
const character=(seat,cls='')=>`<img class="${cls}" src="${new URL(`assets/ui/${characters[seat%4]}.webp`,BASE).pathname}" alt="" aria-hidden="true" draggable="false">`;
const icon=name=>`<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${({book:'<path d="M12 5v15M12 5C8 2 4 3 2 4v15c4-2 7-1 10 1 3-2 6-3 10-1V4c-2-1-6-2-10 1Z"/>',arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',swap:'<path d="M4 7h16l-4-4m4 14H4l4 4"/>',sort:'<path d="M4 6h16M4 12h12M4 18h8"/>'})[name]||''}</svg>`;
let room=null,socket,connected=false,reconnectTimer,stopped=false,requestCounter=0,busy=false,selected=new Set(),lastDecision=null,clockOffset=0;
let arranging=false,moveTile=null,handRound=null;
const handOrder=new HandOrder(),notifyCalls=createNotices();
const pending=new Map();
let homeMode='sichuan';
const homeLengths={sichuan:'4',riichi:'hanchan',mcr:'4'};
let tileHints=localStorage.getItem('nai-tile-hints')==='on';
let session;try{session=JSON.parse(sessionStorage.getItem('nai-session'));}catch{}
const inviteCode=new URL(location.href).searchParams.get('room');
if(inviteCode&&session?.code!==inviteCode)session=null;
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').classList.remove('visible'),3500);}
function banner(message=''){const b=$('#connection-banner');b.hidden=!message;b.textContent=message;}
function connect(){
  clearTimeout(reconnectTimer);if(stopped)return;
  const url=new URL('ws',BASE);url.protocol=location.protocol==='https:'?'wss:':'ws:';
  socket=new WebSocket(url);
  socket.addEventListener('open',()=>{connected=true;banner();if(session)send({type:'resume',...session}).catch(error=>{session=null;sessionStorage.removeItem('nai-session');room=null;render();toast(error.message);});});
  socket.addEventListener('message',event=>{
    const m=JSON.parse(event.data);
    if(m.type==='session'){session={code:m.code,token:m.token};sessionStorage.setItem('nai-session',JSON.stringify(session));}
    if(m.type==='state'){
      const decision=m.room.game?.decision;
      if(decision!==lastDecision){selected.clear();moveTile=null;lastDecision=decision;}
      const g=m.room.game,round=g?`${m.room.code}:${g.round}:${g.dealer}:${g.honba||0}`:null;
      if(round!==handRound){handOrder.reset();arranging=false;handRound=round;}
      if(g?.players[m.room.you].won||g?.summary){arranging=false;moveTile=null;}
      room=m.room;clockOffset=room.serverTime-Date.now();notifyCalls(room);render();
    }
    if(m.type==='ack'){pending.get(m.requestId)?.resolve();pending.delete(m.requestId);}
    if(m.type==='error'){if(pending.has(m.requestId)){pending.get(m.requestId).reject(new Error(m.message));pending.delete(m.requestId);}else toast(m.message);}
    if(m.type==='left'){session=null;sessionStorage.removeItem('nai-session');room=null;history.replaceState(null,'',BASE.pathname);render();}
    if(m.type==='replaced'){stopped=true;session=null;sessionStorage.removeItem('nai-session');banner(m.message);}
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
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(requestId);reject(new Error('请求超时，请检查网络'));},12000);pending.set(requestId,{resolve:()=>{clearTimeout(timer);resolve();},reject:e=>{clearTimeout(timer);reject(e);}});socket.send(JSON.stringify({...data,requestId}));});
}
async function command(data){if(busy)return;busy=true;try{await send(data);}catch(error){toast(error.message);}finally{busy=false;}}
const lobbyHeader=()=>`<header class="topbar"><a class="brand" href="${BASE.pathname}"><span class="eye-logo"><i></i></span><span>奶龙麻将<span class="brand-en">NAI MAHJONG CLUB</span></span></a><nav>${room?`<button class="room-code text-button" data-ui="copy-code" title="复制房间号"><span>房间</span><b>${room.code}</b>${icon('copy')}</button><button data-ui="copy-link" class="text-button">邀请奶友 ↗</button>`:`<a href="${new URL('catalog.html',BASE).pathname}" target="_blank" rel="noopener">认识这副牌 ↗</a>`}<button class="text-button landscape-control" data-ui="landscape">横屏 / 全屏</button><button class="text-button nav-learn" data-ui="learn">${icon('book')}新手教程</button><button class="text-button" data-ui="rules">房规</button></nav></header>`;
const header=()=>room?.game?`<header class="topbar"><a class="brand" href="${BASE.pathname}"><span class="eye-logo"><i></i></span><span>奶龙麻将</span></a><span class="header-round">${modeName(room.mode)} · ${room.game.round}</span><span class="compact-hud">余牌 ${room.game.remaining}<span class="turn-clock">60</span></span><nav><button class="room-code text-button" data-ui="copy-code" title="复制房间号"><span>房间</span><b>${room.code}</b>${icon('copy')}</button><button class="table-menu-button" data-ui="menu" aria-label="打开牌桌菜单">☰ 菜单</button></nav></header>`:lobbyHeader();

function renderHome(){
  const name=localStorage.getItem('nai-nickname')||'';
  app.innerHTML=`${header()}<main class="home"><section class="home-intro"><h1>奶友，<br>来一<span class="gold-word">桌。</span></h1><p class="home-sub">一个人练练手，四个人打个痛快。<br>熟悉的麻将，有点抽象的牌友。</p><div class="home-art" aria-label="奶龙麻将牌面"><div class="art-halo"></div><span class="art-orbit" aria-hidden="true"></span><div class="art-tile a">${img('s1')}</div><div class="art-tile b">${img('z7')}</div><div class="art-tile c">${img('m1')}</div>${character(3,'hero-mascot')}<span class="art-caption">好牌，慢慢摸。</span></div><div class="home-features"><span>1–4 人同桌</span><span>机器人补位</span><span>自动计分</span></div></section>
    <section class="entry" aria-label="创建或加入房间"><div class="entry-heading"><span class="entry-number">01</span><div><p class="eyebrow">先坐下，再摸牌</p><h2>今天，想打哪一种？</h2></div></div><button class="tutorial-entry" data-ui="learn">${icon('book')}<span><strong>新手？跟着打一手</strong><small>点牌练习，学会再开桌</small></span>${icon('arrow')}</button><label class="field-label" for="nickname">奶友怎么称呼？</label><input id="nickname" maxlength="16" autocomplete="nickname" placeholder="输入你的昵称" value="${esc(name)}">
    <div class="mode-tabs" role="group" aria-label="选择规则">${Object.entries(MODES).map(([id,mode])=>`<button data-mode="${id}" aria-pressed="${homeMode===id}" class="${homeMode===id?'active':''}"><i class="mode-symbol">${mode.symbol}</i><span>${mode.label}<small>${mode.description}</small></span><i class="mode-check" aria-hidden="true">✓</i></button>`).join('')}</div>
    <div class="room-settings"><span id="length-label">${MODES[homeMode].lengthLabel}</span><div class="length-options" role="group" aria-labelledby="length-label">${MODES[homeMode].lengths.map(([value,label])=>`<button data-length="${value}" aria-pressed="${homeLengths[homeMode]===value}">${label}</button>`).join('')}</div></div>
    <button class="button primary create-button" data-ui="create">创建房间 ${icon('arrow')}</button><p class="entry-note">一个人也能开局，空座自动补上机器人。</p><div class="or-line"><span>朋友已经开好桌？</span></div><div class="join-row"><input id="join-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" aria-label="六位房间号" placeholder="输入 6 位房间号" value="${esc(inviteCode||'')}"><button class="button secondary" data-ui="join">加入房间</button></div></section></main><footer class="home-footer"><span>奶龙麻将 <i>NAI MAHJONG CLUB</i></span><span>日本立直 / 四川血战 / 国标麻将</span><a href="${new URL('catalog.html',BASE).pathname}">整副牌面 ↗</a></footer>`;
}
function renderLobby(){
  const count=room.players.filter(Boolean).length,me=room.players[room.you];
  const allReady=room.players.filter(Boolean).every(p=>p.online&&p.ready),empty=4-count;
  app.innerHTML=`${header()}<main class="lobby"><div class="lobby-top"><div class="lobby-heading"><p class="eyebrow">这一桌，有你的位置</p><h1>${count===4?'奶家人，到齐了。':count===1?'一个人，也能开桌。':'好位置，等奶友。'}</h1><p>${modeName(room.mode)} · ${room.mode==='mcr'?`${room.settings.rounds} 盘 · 八分起和 · 带花牌`:room.mode==='sichuan'?`${room.settings.rounds} 局 · 换三张 · 定缺`:room.settings.length==='east'?'东风战 · 无赤宝牌':'半庄东南战 · 无赤宝牌'}</p></div><div class="invite-line"><span>房间号</span><strong>${room.code}</strong><div><button class="text-button" data-ui="copy-code">${icon('copy')}复制号码</button><button class="text-button" data-ui="copy-link">邀请奶友 ↗</button></div></div></div>
  <div class="lobby-seats"><div class="lobby-felt" aria-hidden="true"></div><div class="lobby-center"><span class="eye-logo"><i></i></span><strong>${count}<small> / 4</small></strong><span>位奶友已入座</span><em>${empty?'空座由机器人陪你玩':'四位奶友，一桌好运'}</em></div>${room.players.map((p,i)=>`<${p?'section':'button'} class="lobby-seat seat-${i} ${p?'occupied':''} ${i===room.you?'is-you':''} ${p?.ready?'is-ready':''}" ${p?'':`data-seat="${i}" aria-label="坐到 ${i+1} 号位"`}><span class="lobby-avatar">${character(i)}<span class="seat-number">${i+1}</span>${p?.ready?'<span class="ready-check">✓</span>':''}</span><span class="seat-name">${p?esc(p.name):'坐这里'}${i===room.you?' <small>你</small>':''}</span><span class="seat-detail">${p?`${i===room.host?'房主 · ':''}${!p.online?'暂时离线':p.ready?'已准备':'等待准备'}`:'空座 · 开局自动补位'}</span></${p?'section':'button'}>`).join('')}</div>
  <div class="lobby-controls"><button class="button ${me.ready?'secondary':'primary'}" data-ui="ready">${me.ready?'取消准备':'我准备好了'}</button>${room.you===room.host?`<button class="button primary start-button" data-ui="start" ${allReady?'':'disabled'}>${empty?'机器人补位开局':'开始对局'} ${icon('arrow')}</button>`:''}<button class="text-button" data-ui="leave">离开房间</button></div>
  <p class="lobby-note">${allReady?empty?`已准备好，开局将补入 ${empty} 位机器人。`:'全员准备完毕，房主可以开局。':'入座后点击准备，房主就能开局。'}<span>点击空座换位置 · 换座后需重新准备 · 庄家随机决定</span></p></main>`;
}
function playerMeta(p,position){
  const member=room.players[p.seat];
  return `<div class="player-meta ${room.game.turn===p.seat?'current':''} ${p.won?'has-won':''}"><span class="player-avatar">${character(p.seat)}<span class="wind-chip">${p.wind}</span></span><div><b>${esc(member.name)}${p.seat===room.you?'<small> 你</small>':''}</b><span class="player-score">${p.score.toLocaleString()}${room.mode==='riichi'?' 点':' 分'}${p.flowers?` <button class="flower-count" data-flower-seat="${p.seat}" aria-label="查看${esc(member.name)}的花牌">✿ ${p.flowers.length}</button>`:''}${p.riichi?' · 立直':''}${p.won?` · ${p.winOrder?`第${p.winOrder}个胡`:'已和牌'}`:''}</span></div><span class="seat-status">${!member.online?'离线':p.missing?`缺${SUITS[p.missing]}`:p.chosen?'已选 ✓':''}</span></div>`;
}
function melds(p){return `<div class="melds">${p.melds.map(m=>`<div class="meld ${m.concealed?'concealed':''}" title="${m.concealed?'暗杠':m.kind==='kong'?'杠':'副露'}">${m.tiles.map((code,i)=>img(m.concealed&&(i===0||i===m.tiles.length-1)?'_':code)).join('')}</div>`).join('')}</div>`;}
function opponent(p,position){return `<section class="opponent seat-${position}" aria-label="${esc(room.players[p.seat].name)}的牌">${playerMeta(p,position)}<div class="opponent-cards ${p.melds.length?'has-melds':''}"><div class="opponent-hand ${p.revealed?'revealed':''}">${p.hand?(p.won?groupedHand(p):p.hand.map(t=>img(t.code)).join('')):Array.from({length:p.handCount},()=>img('_')).join('')}</div>${!p.revealed?`<span class="hand-count">${p.handCount} 张</span>`:''}${melds(p)}</div></section>`;}
function river(p,position){return `<div class="river river-${position}" data-river="${p.seat}" tabindex="${p.river.length?0:-1}" aria-label="${esc(room.players[p.seat].name)}的弃牌，共 ${p.river.length} 张"><div class="river-grid">${p.river.map(t=>`<div class="river-tile ${t.called?'called':''} ${t.riichi?'riichi-tile':''} ${t.last?'last-discard':''}" title="${tileName(t.code)}${t.called?'（已被吃碰杠）':''}${t.riichi?'（立直宣告牌）':''}">${img(t.code)}${t.riichi?'<span class="discard-riichi">立</span>':''}</div>`).join('')}</div></div>`;}
function doraMarkup(g){return `<div class="dora-current"><strong>当前宝牌</strong>${g.dora.map(c=>`<span class="dora-pair">${img(doraFromIndicator(c))}<b>${tileName(doraFromIndicator(c))}</b></span>`).join('')}</div><div class="dora-indicators"><span>指示牌</span>${g.dora.map(c=>img(c)).join('')}</div><button class="text-button" data-ui="dora-help" aria-label="宝牌怎么算">?</button>`;}
function mcrWaitMarkup(g){
  if(!g.waitDetails?.length)return '<span class="mcr-wait-note">国标 · 非花牌番种满 8 分起和</span><button class="text-button" data-ui="patterns">番种查询 ↗</button>';
  return g.waitDetails.map(w=>`<span class="mcr-wait-tile">${img(w.code)}<span>${w.ron?`可点和 · ${w.ronPoints}分`:w.selfDraw?'仅可自摸':'牌型齐，未满8分'}</span></span>`).join('');
}
function prompt(){
  const g=room.game,me=g.players[room.you],options=g.options;
  if(g.fault)return esc(g.fault);
  if(g.phase==='buhua')return g.options.length?'起手补花 · 选补花或暂时保留':'等其他奶友补花';
  if(arranging)return moveTile?'再点一张牌，交换这两张的位置':'手动理牌 · 点两张手牌交换位置';
  if(g.phase==='exchange')return options.length?`换三张 · 选同一花色的三张牌 <b>${selected.size} / 3</b>`:'已选好，等其他奶友换牌';
  if(g.phase==='dingque')return options.length?'定缺 · 选择这一局要打缺的花色':'已定缺，等其他奶友选择';
  if(g.phase==='settlement')return '本局已结束，看看谁胡得最开心';
  if(g.phase==='finished')return '这一桌，打完啦';
  if(me.won)return '已经胡啦，看看奶友们继续血战';
  if(g.phase==='reaction')return options.length?(g.pendingKong?`${esc(room.players[g.pendingKong.seat].name)}加杠${tileName(g.pendingKong.tile)}，要抢杠和吗？`:'这张牌，你要吗？'):'等待其他奶友响应';
  if(g.turn===room.you){
    const tile=me.hand.find(t=>selected.has(t.id));
    if(tileOption(options,tile,'riichi'))return `已选${tileName(tile.code)} · 选择立直或默听打出`;
    if(tile)return `已选${tileName(tile.code)} · 再点一次，或点「打出」`;
    return options.some(o=>o.kind==='riichi')?'金边牌可立直 · 先选牌，再选立直或默听':'轮到你了 · 点选手牌，再点一次打出';
  }
  return `等 ${esc(room.players[g.turn]?.name||'奶友')} 出牌`;
}
function winGroups(p){
  if(room.mode==='mcr'&&p.winningGroups)return p.winningGroups.map(g=>({...g,tiles:g.tiles.map(code=>({code}))}));
  const yaku=p.winYaku||room.game.summary?.yaku||[];
  return winningGroups(p.hand,{sevenPairs:yaku.some(y=>/七[对対]/.test(y.name)),allTriplets:yaku.some(y=>/对对胡|対々和/.test(y.name))});
}
function groupedHand(p){return winGroups(p).map(g=>`<span class="winning-group" title="${g.kind}">${g.tiles.map(t=>img(t.code)).join('')}<small>${g.kind}</small></span>`).join('');}
function handMarkup(me){
  if(me.won)return `<div class="won-hand-groups">${groupedHand(me)}</div>`;
  const g=room.game,options=g.options,exchange=g.phase==='exchange'&&options.length;
  const hasRiichi=options.some(o=>o.kind==='riichi')&&!arranging;
  return handOrder.reconcile(me.hand||[]).map(t=>{
    const option=tileOption(options,t),canRiichi=Boolean(tileOption(options,t,'riichi'));
    const selectable=arranging||exchange||Boolean(option),sel=arranging?moveTile===t.id:selected.has(t.id);
    return `<button class="hand-tile ${sel?'selected':''} ${t.drawn?'drawn':''} ${t.received?'received':''} ${me.missing===t.code[0]?'missing-suit':''} ${selectable?'selectable':''} ${hasRiichi?(canRiichi?'riichi-eligible':'riichi-muted'):''}" data-hand="${esc(t.id)}" ${selectable?'':'disabled'} aria-label="${tileName(t.code)}${t.drawn?'，刚摸的牌':''}${hasRiichi&&canRiichi?'，可立直':''}" aria-pressed="${sel}" title="${tileName(t.code)}${hasRiichi&&canRiichi?' · 可立直':''}">${img(t.code)}<span class="face-name">${tileName(t.code)}</span>${hasRiichi&&!canRiichi?'<span class="tile-mask" aria-hidden="true"></span>':''}${hasRiichi&&canRiichi?'<span class="riichi-badge">立直</span>':''}${tileHints?`<span class="hand-tile-name">${tileName(t.code)}</span>`:''}${exchange&&sel?`<span class="selection-mark">✓</span>`:''}</button>`;
  }).join('');
}
function actionButtons(){
  const g=room.game,opts=g.options;
  if(arranging)return '<button class="button gold" data-ui="arrange">完成理牌</button>';
  const items=opts.filter(o=>!['discard','riichi','continue'].includes(o.kind));
  let html=items.map(o=>`<button class="button ${o.kind==='win'?'gold':o.kind==='pass'?'quiet':'secondary'}" data-choice="${esc(o.id)}" ${o.kind==='exchange'&&selected.size!==3?'disabled':''}>${o.meld?`<span class="action-meld">${o.meld.map(c=>img(c)).join('')}</span>`:''}${o.label}</button>`).join('');
  const tile=g.players[room.you].hand?.find(t=>selected.has(t.id));
  if(tileOption(opts,tile,'riichi'))html+='<button class="button gold" data-ui="declare-riichi">立直打出</button><button class="button secondary" data-ui="discard">默听打出</button>';
  else if(tileOption(opts,tile))html+='<button class="button gold" data-ui="discard">打出</button>';
  return html;
}
function renderGame(){
  const g=room.game,me=g.players[room.you];
  const order=g.seatOrder||[0,1,2,3];
  const seat=offset=>g.players[order[(order.indexOf(room.you)+offset)%4]];
  const scroll=new Map([...app.querySelectorAll('[data-river]')].map(el=>[el.dataset.river,{top:el.scrollTop,bottom:el.scrollHeight-el.clientHeight-el.scrollTop<5}]));
  app.innerHTML=`${header()}<main class="game-page mode-${room.mode}"><div class="game-topline" aria-label="${room.mode==='mcr'?'国标听牌与番种':'本局宝牌'}">${room.mode==='riichi'?doraMarkup(g):room.mode==='mcr'?mcrWaitMarkup(g):''}</div><div class="mahjong-table">
+    ${opponent(seat(2),'top')}${opponent(seat(3),'left')}${opponent(seat(1),'right')}<section class="table-self">${playerMeta(me,'bottom')}</section>
+    <div class="table-center"><strong>${g.phase==='exchange'?'换三张':g.phase==='dingque'?'定缺':g.round}</strong><span class="wall-count">余牌 <b>${g.remaining}</b></span>${room.mode==='riichi'?`<span class="sticks">${g.honba} 本场 · ${g.riichiSticks} 根立直棒</span>`:`<span class="sticks">${room.mode==='mcr'?'八分起和':'血战到底'}</span>`}<span class="turn-clock">60</span></div>
+    ${river(me,'bottom')}${river(seat(1),'right')}${river(seat(2),'top')}${river(seat(3),'left')}
+    <div class="table-grain"></div>
+    </div><section class="hand-area" aria-label="你的手牌和操作"><div class="action-line"><div class="self-meta">${playerMeta(me,'bottom')}</div><p class="turn-prompt">${prompt()}</p><div class="game-actions">${actionButtons()}</div></div><div class="hand-rail ${arranging?'arranging':''} ${g.options.some(o=>o.kind==='riichi')&&!arranging?'riichi-choices':''} ${tileHints?'with-names':''}">${me.melds.length?`<div class="self-melds">${melds(me)}</div>`:''}${handMarkup(me)}</div><div class="hand-footer">${!me.won&&!g.summary?`<div class="hand-tools"><button class="text-button" data-ui="arrange" aria-pressed="${arranging}">${icon('swap')}${arranging?'完成理牌':'手动理牌'}</button><button class="text-button" data-ui="sort">${icon('sort')}自动理牌</button></div>`:''}<button class="text-button hint-toggle" data-ui="hints" aria-pressed="${tileHints}">牌名提示：${tileHints?'开':'关'}</button><span>${g.waits?.length?`听牌：${g.waits.map(tileName).join('、')}${g.furiten?' · 振听，只能自摸':''}`:me.missing?`定缺${SUITS[me.missing]} · 有缺门牌时须先打缺门`:''}</span></div></section></main>${g.summary?resultMarkup():''}`.replace(/^\+/gm,'');
  for(const el of app.querySelectorAll('[data-river]')){const previous=scroll.get(el.dataset.river);el.scrollTop=!previous||previous.bottom?el.scrollHeight:previous.top;}
  updateClock();
}
function showGameMenu(){
  let dialog=$('#table-menu');
  if(!dialog){dialog=document.createElement('dialog');dialog.id='table-menu';dialog.setAttribute('aria-labelledby','table-menu-title');document.body.append(dialog);}
  dialog.innerHTML=`<div class="menu-heading"><h2 id="table-menu-title">牌桌菜单</h2><button class="dialog-x" data-ui="close-menu" aria-label="关闭牌桌菜单">×</button></div><div class="menu-actions"><button data-ui="learn">新手互动教程</button><button data-ui="history">对局记录与计分</button><button data-ui="copy-link">复制邀请链接</button><button data-ui="landscape">横屏 / 全屏</button><button data-ui="rules">玩法规则</button><button data-ui="arrange">${arranging?'完成理牌':'手动理牌'}</button><button data-ui="sort">自动理牌</button><button data-ui="hints">牌名提示：${tileHints?'开':'关'}</button>${room.mode==='mcr'?`<button data-ui="patterns">国标番种查询</button><button data-ui="autoflower">自动补花：${room.game.autoFlowers?'开':'关'}</button>`:''}<button data-ui="leave">退出对局</button></div>`;
  dialog.showModal();
}
function paymentMarkup(payments,title){
  return `<details class="score-breakdown"><summary>${title}</summary><ol>${payments.map(p=>`<li><span>${esc(room.players[p.from].name)} → ${esc(room.players[p.to].name)}</span><b>${p.amount} 分</b><small>${esc(p.reason)}</small></li>`).join('')}</ol></details>`;
}
function scoreExplanation(r){
  const g=room.game;
  const hands=(r.winners||[]).map(seat=>{const p=g.players[seat];return p.hand?`<div class="winning-hand"><span>${esc(room.players[seat].name)}的胡牌</span><div>${groupedHand(p)}${p.melds.map(m=>`<i class="winning-meld">${m.tiles.map(c=>img(c)).join('')}</i>`).join('')}</div></div>`:'';}).join('');
  let text='';
  if(r.scoring?.kind==='mcr'){const s=r.scoring;text=`胡牌张：${tileName(s.winningTile)}。非花牌番种 ${s.qualifyingPoints} 分，花牌 ${s.flowerPoints} 分，总计 ${s.totalFanPoints} 分。${s.from===null?`自摸：三家各付 8 ＋ ${s.totalFanPoints} = ${8+s.totalFanPoints} 分。`:`点和：点炮者付 ${8+s.totalFanPoints} 分，另两家各付 8 分。`}`;}
  else if(r.scoring){const s=r.scoring;text=`${s.dealer?'庄家':'闲家'}${s.from===null?'自摸':'荣和'}，${s.yakuman?`${s.yakuman} 倍役满`:`${s.fan} 番 ${s.fu} 符`}，和牌点数 ${s.points.toLocaleString()} 点。${s.honba?`另计 ${s.honba} 本场。`:''}${s.sticks?`收取 ${s.sticks} 根立直棒。`:''}下方显示各家的实际增减。`;}
  else if(room.mode==='sichuan'&&r.wins?.length)text=r.wins.map(w=>`${esc(room.players[w.seat].name)}：${w.fan} 番${w.fan>3?'（按 3 番封顶）':''} → 底分 ${w.base}，${w.from===null?`自摸每家付 ${w.payment}`:`点炮者付 ${w.payment}`}，胡牌收入 ${w.total} 分。`).join('<br>');
  else text=room.mode==='mcr'?'本盘流局，四家分数不变。':room.mode==='riichi'?'流局的听牌罚符或流局满贯由系统结算，下方显示各家点数变化。':'胡牌、杠分、查花猪、查大叫和退杠分均已自动计入。';
  return `<div class="auto-score"><span class="eyebrow">自动结算</span><p>${text}</p><strong>你${room.mode==='sichuan'?'本局':'本次'} ${r.deltas[room.you]>=0?'+':''}${r.deltas[room.you].toLocaleString()} ${room.mode==='riichi'?'点':'分'}</strong></div>${hands}`;
}
function resultMarkup(){
  const g=room.game,r=g.summary,finished=g.phase==='finished';
  return `<div class="result-scrim"><section class="result-panel" role="dialog" aria-modal="true" aria-labelledby="result-title"><div class="result-heading"><div><p class="eyebrow">${finished?'这一桌，打得漂亮':'本局结算'}</p><h2 id="result-title">${esc(r.title)}</h2><p class="result-detail">${esc(r.detail)}</p></div>${character(finished?1:3,'result-mascot')}</div>${!finished?scoreExplanation(r):''}${r.yaku?.length?`<div class="yaku-list">${r.yaku.map(y=>`<span>${esc(y.name)} <b>${esc(y.fan)}${typeof y.fan==='number'?(room.mode==='mcr'?'分':'番'):''}</b></span>`).join('')}</div>`:''}${r.wins?.length?`<p class="win-recap">${r.wins.map(w=>`${esc(room.players[w.seat].name)}：${w.yaku.map(y=>y.name).join('＋')}（${w.fan}番）`).join('<br>')}</p>`:''}<div class="score-list">${g.players.toSorted((a,b)=>finished?b.score-a.score:a.seat-b.seat).map((p,i)=>`<div><span>${finished?`<i>${i+1}</i>`:''}${esc(room.players[p.seat].name)}${p.seat===room.you?' <small>你</small>':''}</span><strong>${p.score.toLocaleString()}</strong><em class="${r.deltas[p.seat]>=0?'gain':'loss'}">${r.deltas[p.seat]>0?'+':''}${r.deltas[p.seat]}</em></div>`).join('')}</div>${r.ura?.length?`<div class="ura-list">里宝牌指示 ${r.ura.map(c=>img(c)).join('')}</div>`:''}${r.details?.length?`<details class="settlement-details"><summary>查看计分明细</summary>${r.details.map(d=>`<p>${esc(room.players[d.from].name)} → ${esc(room.players[d.to].name)} · ${d.reason} ${d.amount} 分</p>`).join('')}</details>`:''}<div class="result-actions">${finished?`${room.you===room.host?'<button class="button primary" data-ui="rematch">再开一场 →</button>':'<span>等房主再开一场</span>'}<button class="text-button" data-ui="leave">离开房间</button>`:`${g.options.some(o=>o.kind==='continue')?'<button class="button primary" data-choice="continue">准备继续 →</button>':'<span>已准备，等其他奶友…</span>'}<small>${r.ready?.filter(Boolean).length||0} / 4 已准备</small><button class="text-button" data-ui="leave">退出对局</button>`}</div></section></div>`;
}
function render(){document.documentElement.classList.toggle('in-game',Boolean(room?.game));document.documentElement.classList.toggle('in-lobby',Boolean(room&&!room.game));if(!room)renderHome();else if(!room.game)renderLobby();else renderGame();}
function updateClock(){if(!room?.deadline)return;for(const el of document.querySelectorAll('.turn-clock')){const seconds=Math.max(0,Math.ceil((room.deadline-Date.now()-clockOffset)/1000));el.textContent=seconds;el.classList.toggle('urgent',seconds<=10);el.title=room.game.phase==='reaction'?'超时自动过；可胡时自动胡':'超时自动操作，断线不会卡住全桌';}}
async function copy(text){try{await navigator.clipboard.writeText(text);toast('已复制，发给奶友就能入座');}catch{const input=document.createElement('textarea');input.value=text;document.body.append(input);input.select();document.execCommand('copy');input.remove();toast('已复制');}}
async function requestLeave(){
  if(!room||busy)return;
  const active=room.game&&room.game.phase!=='finished';
  const humans=room.players.filter((p,i)=>p&&!p.bot&&i!==room.you).length;
  if(!active||!humans){await command({type:'leave'});return;}
  const code=room.code;
  let dialog=$('#leave-dialog');
  if(!dialog){
    dialog=document.createElement('dialog');dialog.id='leave-dialog';dialog.setAttribute('aria-labelledby','leave-title');document.body.append(dialog);
    dialog.addEventListener('cancel',event=>event.preventDefault());
  }
  if(dialog.open)return;
  dialog.innerHTML=`<p class="eyebrow">退出对局</p><h2 id="leave-title">让机器人接着打？</h2><p>桌上还有 ${humans} 位真人。确认退出后，机器人会接替你的手牌和分数继续对局，你将返回大厅。</p><p class="leave-error" role="alert"></p><div class="leave-actions"><button class="button secondary" data-exit-cancel autofocus>继续打牌</button><button class="button primary" data-exit-confirm>确认退出，交给机器人</button></div>`;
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
function showRules(){
  $('#rules-content').innerHTML=`<p class="eyebrow">HOUSE RULES</p><h2 id="rules-title">这桌，怎么打？</h2><p class="rules-lead">所有操作和结算按下面这套房规进行。</p><h3>四川血战到底</h3><ul><li>108 张万、筒、条。先选同花色三张同步交换，再定缺；有缺门牌时必须先打完。</li><li>可以碰、明杠、暗杠和加杠，不能吃。胡牌后退出本局后续摸打和付款；三家胡或摸完牌结束。一炮可以多响。</li><li>平胡 0 番，对对胡 1 番，清一色 2 番，七对 2 番，每根 1 番，金钩钓另加 1 番；杠上花、杠上炮、抢杠胡、海底各加 1 番。不开天胡、地胡、将对、带幺九、门清、中张。</li><li>3 番封顶：基础分 1 / 2 / 4 / 8；自摸每个未胡对手多付 1 分。直杠放杠者付 2，暗杠未胡对手各付 2，加杠各付 1。</li><li>只可抢加杠。杠后点炮触发呼叫转移。过手胡：下次自己摸牌前，不可胡同番或更低番。</li><li>流局时仅未胡者查花猪和查大叫：花猪向已清缺者各付 8；其余未听者向听牌者按最大结构番赔付。未听及花猪退未转移的已收杠分；三家胡结束不查叫、不退杠。</li></ul><h3>四人日本立直</h3><ul><li>136 张，无花牌、无赤宝牌。25000 点起，支持东风战或东南半庄，不打延长战。</li><li>有役才能和；支持吃碰杠、立直、一发、门清自摸、抢杠、杠上开花、宝牌、里宝牌、杠宝牌，按番和符计点。牌面的“黑一色”对应传统绿一色。</li><li>振听不能荣和；立直后原则上摸切，仅允许不改变听牌的暗杠。双响有效，三响流局；四风连打、四家立直、四杠及九种九牌按规则流局。</li><li>庄家和牌或听牌连庄，荒牌未听罚符共 3000 点；含本场和立直棒，允许流局满贯。击飞结束，末局庄家首位达 30000 点可结束。</li></ul><h3>国标麻将</h3><ul><li>144 张，含八张花牌。非花牌番种满 8 分才能胡，达到门槛后每张花牌另加 1 分。使用 WMO 2014 规则。</li><li>可以吃上家、碰、杠、胡。胡优先于碰杠，碰杠优先于吃；多人同时胡时，按出牌者下家起的行牌顺序取一人。无立直、宝牌、振听。</li><li>自摸：三家各付底分 8 ＋ 番种分；点和：点炮者付底分 8 ＋ 番种分，另两家各付 8。无庄家倍率、无连庄、无单独杠钱，流局不收付分数。</li><li>默认自动补花，可在牌桌菜单关闭。补花成胡计自摸；杠后补到花，再补花成胡不算杠上开花。16 盘模式按规则换圈、换位。</li></ul><button class="text-button" data-ui="patterns">查看 81 番种 →</button><h3>朋友房</h3><p>支持 1–4 位真人，已入座玩家准备后由房主开局，空位自动补入机器人。机器人会自动换牌、定缺、摸打、鸣牌和胡牌；全部真人离线时暂停，再开一场会腾出机器人座位供朋友加入。出牌 60 秒，响应 15 秒，结算 90 秒；超时自动摸切或过，有合法胡牌则自动胡。刷新或短暂断线可以重连；全员离线时暂停计时，房间保留 24 小时。</p><p class="rule-sources">规则参考：<a href="https://www.ttbz.org.cn/Home/PdfFileStreamGet/c3QsMTEyODcw" target="_blank" rel="noopener">四川麻将团体标准</a> · <a href="https://github.com/kobalab/majiang-core" target="_blank" rel="noopener">立直规则核心</a>。本页列明的选择为本房间统一约定。</p>`;
  $('#rules-dialog').showModal();
}
async function discardSelected(riichi=false){
  const g=room.game,me=g.players[room.you],t=me.hand.find(t=>selected.has(t.id));if(!t)return;
  const opt=tileOption(g.options,t,riichi?'riichi':'discard');
  if(opt)await command({type:'action',decision:g.decision,choice:opt.id});
}
document.addEventListener('click',async event=>{
  const flowerButton=event.target.closest('[data-flower-seat]');if(flowerButton){const p=room.game.players[Number(flowerButton.dataset.flowerSeat)];$('#rules-content').innerHTML=`<h2 id="rules-title">${esc(room.players[p.seat].name)}的花牌</h2><p>已补 ${p.flowers.length} 张。非花牌番种满 8 分后，花牌每张加 1 分。</p><div class="flower-gallery">${p.flowers.map(c=>`<figure>${img(c)}<figcaption>${tileName(c)}</figcaption></figure>`).join('')}</div>`;$('#rules-dialog').showModal();return;}
  const mode=event.target.closest('[data-mode]');if(mode){const name=$('#nickname').value;localStorage.setItem('nai-nickname',name);homeMode=mode.dataset.mode;render();return;}
  const length=event.target.closest('[data-length]');if(length){localStorage.setItem('nai-nickname',$('#nickname').value);homeLengths[homeMode]=length.dataset.length;render();return;}
  const hand=event.target.closest('[data-hand]');if(hand&&!hand.disabled){
    const id=hand.dataset.hand,g=room.game,me=g.players[room.you];
    if(arranging){if(moveTile&&moveTile!==id){handOrder.swap(moveTile,id);moveTile=null;}else moveTile=moveTile===id?null:id;render();return;}
    if(g.phase==='exchange'){
      if(selected.has(id))selected.delete(id);else{
        if(selected.size===3){toast('每次换三张');return;}
        const code=me.hand.find(t=>t.id===id).code;
        if(selected.size&&me.hand.find(t=>selected.has(t.id)).code[0]!==code[0]){toast('请选择同一花色的三张牌');return;}selected.add(id);
      }
      render();return;
    }
    if(selected.has(id)){if(!tileOption(g.options,me.hand.find(t=>t.id===id),'riichi'))await discardSelected();}else{selected.clear();selected.add(id);render();}return;
  }
  const seat=event.target.closest('[data-seat]');if(seat){await command({type:'seat',seat:Number(seat.dataset.seat)});return;}
  const action=event.target.closest('[data-choice]');if(action&&!action.disabled){const choice=action.dataset.choice;await command({type:'action',decision:room.game.decision,choice,...(choice==='exchange'?{tiles:[...selected]}:{})});return;}
  const control=event.target.closest('[data-ui]');if(!control||control.disabled)return;
  const ui=control.dataset.ui;
  if(ui==='menu'){showGameMenu();return;}
  if($('#table-menu')?.open)$('#table-menu').close();
  if(ui==='dora-help'){$('#rules-content').innerHTML='<h2 id="rules-title">宝牌怎么看？</h2><p>牌桌上方直接显示当前宝牌。手中每有一张宝牌，和牌时多算一番；宝牌本身不算役，仍需要至少一个役才能和。</p><p>指示牌的下一张才是宝牌：九接一，北接东，中接白。杠后新增的指示牌会同步显示。里宝牌只在立直和牌后揭示，计入结算。</p>';$('#rules-dialog').showModal();return;}
  if(ui==='create'||ui==='join'){
    const nickname=$('#nickname').value.trim();if(!nickname){$('#nickname').focus();toast('先告诉奶友怎么称呼你');return;}
    localStorage.setItem('nai-nickname',nickname);
    if(ui==='create')await command({type:'create',nickname,mode:homeMode,settings:{length:homeLengths[homeMode],rounds:Number(homeLengths[homeMode])}});
    else{const code=$('#join-code').value.trim();if(!/^\d{6}$/.test(code)){toast('房间号是六位数字');return;}await command({type:'join',nickname,code});}
  }
  if(ui==='ready')await command({type:'ready',ready:!room.players[room.you].ready});
  if(['start','rematch'].includes(ui))await command({type:ui});
  if(ui==='leave')await requestLeave();
  if(ui==='copy-code')await copy(room.code);
  if(ui==='copy-link'){const url=new URL(BASE);url.searchParams.set('room',room.code);await copy(url.href);}
  if(ui==='autoflower')await command({type:'autoflower',enabled:!room.game.autoFlowers});
  if(ui==='patterns'){ $('#rules-dialog').close();openPatterns(); }
  if(ui==='rules')showRules();
  if(ui==='history'){const g=room.game;$('#rules-content').innerHTML=`<h2 id="rules-title">本局动态与计分</h2>${g.payments?.length?paymentMarkup(g.payments,'自动计分明细'):''}<ol class="history-list">${g.history.toReversed().map(h=>`<li>${h.seat!==null?esc(room.players[h.seat].name)+' · ':''}${esc(h.text)}</li>`).join('')}</ol>`;$('#rules-dialog').showModal();}
  if(ui==='learn')openLearning(room?.mode||homeMode);
  if(ui==='hints'){tileHints=!tileHints;localStorage.setItem('nai-tile-hints',tileHints?'on':'off');render();}
  if(ui==='declare-riichi')await discardSelected(true);
  if(ui==='arrange'){arranging=!arranging;moveTile=null;selected.clear();render();}
  if(ui==='sort'){handOrder.sort(room.game.players[room.you].hand);arranging=false;moveTile=null;selected.clear();render();}
  if(ui==='discard')await discardSelected();
});
$('#rules-dialog').addEventListener('click',event=>{if(event.target.closest('[data-ui="close-rules"]'))$('#rules-dialog').close();});
app.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target.id==='join-code')app.querySelector('[data-ui="join"]').click();});
setInterval(updateClock,500);
render();setupOrientation();connect();
