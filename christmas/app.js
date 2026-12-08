import { TYPES, COLORS, treePoint, BASE_PATH } from './shared.js';
import { icon, ornamentArt, treeArt } from './art.js';
import { reducedMotion, timing, animate, openDialog, closeDialog, bindDialogs, pulse, dialogSession } from './motion.js';
import { createPersonalExperience } from './personal.js';
import { createSnowfall } from './snow.js';
import { createTurnGesture } from './turn-gesture.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const stage = $('#tree-stage'), mobile = matchMedia('(max-width: 900px)');
const pageURL = new URL(location.href), landing = !pageURL.searchParams.has('tree'), treeId = pageURL.searchParams.get('tree') || 'shared';
const treeAPI = path => BASE_PATH + 'api/' + path + '?tree=' + encodeURIComponent(treeId);
let personal, queuedNavigation = null, connectionEpoch = 0, themeJob = null, decorating = 0;
const scopedKey = kind => `${kind}:${treeId}:${personal?.session.viewerKey || 'loading'}`;
const storage = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem('naiwa-christmas-' + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem('naiwa-christmas-' + key, JSON.stringify(value)); } catch {} },
};
const starters = [
  { id: 'welcome', type: 'nai', x: 50, y: 26, size: 1.12, rotation: -8, message: '愿你有热乎乎的冬天，和一直在身边的人。\n圣诞快乐，今天也要好好吃饭！' },
  { id: 'starter-bow', type: 'bow', x: 35, y: 45, size: .85, rotation: -12 },
  { id: 'starter-egg', type: 'egg', x: 65, y: 49, size: .9, rotation: 8 },
  { id: 'starter-bauble', type: 'bauble', x: 45, y: 58, size: .8, rotation: 0 },
  { id: 'starter-candy', type: 'candy', x: 70, y: 73, size: .9, rotation: 15 },
  { id: 'starter-chick', type: 'chick', x: 27, y: 76, size: 1, rotation: -7 },
].map(item => ({ color: 'red', name: '奶蛙', message: '', hearts: 0, liked: false, mine: false, welcome: true, ...item }));
let state = { revision: -1, ornaments: [] }, ready = false, pending = 0, scene3d = null;
let category = 'family', color = 'red', filter = 'all', visibleMessages = 9, messageIds = [], messageFilter = '';
let activeDetail = null, editing = null, composeType = 'nai', composeToken = 0, submitting = false, draftRequest = null;
let placement = null, drag = null, ghost = null, suppressClickUntil = 0, toastTimer, toastToken, toastCallback, speechTimer, speechToken, connectionTimer, adjustVersion = 0;
const touchPointers = new Set();
let multiTouch = false, turnClickPointer = null;
let nickname = '', snow = storage.get('snow', !reducedMotion.matches), lights = storage.get('lights', true);
let appearance = storage.get('appearance', 'dark');
let events, connectTimer, connecting = false, pageHidden = false;
let audioContext, musicTimer, musicOn = false, melodyIndex = 0, musicGeneration = 0;
let undoStack = [], undoBusy = false;
const editJobs = new Map(), heartJobs = new Map(), heartVersions = new Map(), previews = new Map(), removing = new Set();
const themeNames = { forest: '圣诞松绿', pink: '莓莓粉雪', blue: '蓝色冬日' };
const uniqueId = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const rawItem = id => state.ornaments.find(item => item.id === id) || starters.find(item => item.id === id);
function getItem(id) {
  const original = rawItem(id); if (!original) return null;
  const item = { ...original, ...previews.get(id) }, heart = heartJobs.get(id);
  if (heart) { item.hearts = Math.max(0, item.hearts + Number(heart.desired) - Number(item.liked)); item.liked = heart.desired; }
  return item;
}
const allItems = () => [...starters, ...state.ornaments].map(item => getItem(item.id));
const escapeText = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const textNode = (tag, cls, text) => { const node = document.createElement(tag); node.className = cls; node.textContent = text; return node; };
const smoothScroll = element => element.scrollIntoView({ behavior: reducedMotion.matches ? 'instant' : 'smooth', block: 'center' });
$$('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
$('#tree-art').innerHTML = treeArt(); bindDialogs();
const snowfall = createSnowfall(stage);

function toast(message, label = '', callback = null) {
  clearTimeout(toastTimer); const token = toastToken = Symbol(); toastCallback = callback;
  $('#toast-message').textContent = message; $('#toast-action').textContent = label; $('#toast-action').hidden = !label;
  const el = $('#toast'), wasHidden = el.hidden; el.hidden = false;
  ($$('dialog[open]').at(-1) || document.body).append(el);
  void animate(el, [{ opacity: wasHidden ? 0 : getComputedStyle(el).opacity, translate: wasHidden ? '0 8px' : '0 0' }, { opacity: 1, translate: '0 0' }]);
  toastTimer = setTimeout(async () => { await animate(el, [{ opacity: 1 }, { opacity: 0 }], timing.quick); if (toastToken === token) el.hidden = true; }, label ? 7000 : 3500);
}
$('#toast-action').addEventListener('click', () => toastCallback?.());
$$('dialog').forEach(dialog => dialog.addEventListener('close', () => { if (dialog.contains($('#toast'))) ($$('dialog[open]').at(-1) || document.body).append($('#toast')); }));
function burst(x, y) {
  if (reducedMotion.matches) return;
  for (let i = 0; i < 8; i++) {
    const bit = document.createElement('i'); bit.className = 'burst-particle';
    bit.style.cssText = `left:${x}px;top:${y}px;--particle:${['#efcd91', '#f1e6c8', '#a2cabc'][i % 3]}`;
    document.body.append(bit); const angle = i / 8 * Math.PI * 2, distance = 24 + Math.random() * 22;
    animate(bit, [{ opacity: .9, transform: 'translate(0,0) scale(1)' }, { opacity: 0, transform: `translate(${Math.cos(angle) * distance}px,${Math.sin(angle) * distance}px) scale(.2)` }], 460).then(() => bit.remove());
  }
}
function highlight(id) {
  const node = $(`[data-ornament-id="${id}"]`), item = getItem(id); if (!node || !item) return;
  node.classList.add('is-highlighted'); setTimeout(() => node.classList.remove('is-highlighted'), 1600);
  const box = stage.getBoundingClientRect(), p = scene3d && stage.classList.contains('has-3d') ? scene3d.project(item) : item;
  burst(box.left + box.width * p.x / 100, box.top + box.height * p.y / 100);
}
function updateConnection(message = '', error = false) {
  clearTimeout(connectionTimer); $('#connection-state').textContent = message; $('#connection-state').dataset.status = error ? 'error' : 'normal';
}
function saved() { if (pending) return; updateConnection('已保存'); connectionTimer = setTimeout(() => updateConnection(), 1400); }
function setCount(selector, value) { const el = $(selector); if (el.textContent === String(value)) return; el.textContent = value; void animate(el, [{ opacity: .4 }, { opacity: 1 }], timing.quick); }
function acceptState(next) {
  if (next.tree && next.tree.id !== treeId) return;
  const sameIdentity = !next.viewerKey || next.viewerKey === personal?.session.viewerKey;
  if (!Number.isInteger(next.revision) || (sameIdentity && next.revision <= state.revision)) return;
  state = next; ready = true; personal?.update(next);
  if (!landing && state.tree?.theme && !themeJob) setTheme(state.tree.theme);
  renderTree(); renderMessages();
  setCount('#ornament-count', state.ornaments.length + starters.length);
  const count = state.ornaments.filter(item => item.message).length; setCount('#message-count', count); setCount('#dock-count', count || '');
  syncAvailability();
  if (activeDetail) {
    const item = getItem(activeDetail);
    if (item) renderDetail(item); else { const removedId = activeDetail; closeDialog($('#detail-dialog')); if (!removing.has(removedId)) toast('这份挂件已被取下'); }
  }
  if (placement && !rawItem(placement.id)) finishAdjust();
}
async function action(data) {
  if (!ready) throw new Error('小屋正在连接，请稍后再试');
  pending++; updateConnection('正在保存…');
  let success = false; const viewer = personal?.session.viewerKey;
  const identityError = () => Object.assign(new Error('账号已切换，请在当前账号继续操作'), { name: 'IdentityChangedError' });
  try {
    const response = await fetch(treeAPI('action'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Tree-Viewer': viewer }, body: JSON.stringify(data), signal: AbortSignal.timeout(15000) });
    if (viewer !== personal?.session.viewerKey) throw identityError();
    const result = await response.json();
    if (result.code === 'IDENTITY_CHANGED') { acceptState(result); throw identityError(); }
    if (viewer !== personal?.session.viewerKey || (result.viewerKey && result.viewerKey !== viewer)) throw identityError();
    if (!response.ok) throw new Error(result.error || '没有保存成功，请再试一次');
    acceptState(result); success = true; return result;
  } catch (error) {
    if (viewer !== personal?.session.viewerKey || error.name === 'IdentityChangedError') { restartConnection(); throw identityError(); }
    queuedNavigation = null;
    const message = ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name) ? '连接中断，点重试继续保存' : error.message;
    updateConnection('暂未保存，请重试', true); throw new Error(message);
  } finally { pending--; if (success && !pending) saved(); continueNavigation(); }
}
async function connect() {
  if (connecting || pageHidden) return; connecting = true; clearTimeout(connectTimer); const epoch = ++connectionEpoch;
  try {
    const response = await fetch(treeAPI('tree'), { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    const result = await response.json(); if (epoch !== connectionEpoch) return;
    if (!response.ok) { if (response.status === 404 || response.status === 400) { ready = false; $('#tree-title').textContent = '没有找到这棵树'; $('.intro-copy').textContent = '请朋友重新发一次邀请链接，或回到自己的树。'; updateConnection(result.error, true); syncAvailability(); return; } throw new Error(); }
    acceptState(result); updateConnection();
    events?.close(); events = new EventSource(treeAPI('events'));
    events.addEventListener('tree', event => { if (epoch !== connectionEpoch) return; try { acceptState(JSON.parse(event.data)); } catch {} });
    events.onopen = () => { if (epoch === connectionEpoch && !pending) updateConnection(); };
    events.onerror = () => { if (epoch === connectionEpoch && !pageHidden) updateConnection('正在重新连接…', true); };
  } catch { if (epoch === connectionEpoch) { updateConnection('正在重新连接…', true); connectTimer = setTimeout(connect, 3000); } }
  finally { if (epoch === connectionEpoch) connecting = false; }
}
function restartConnection() { connectionEpoch++; connecting = false; events?.close(); state.revision = -1; return connect(); }
function busySaving() { return pending || submitting || undoBusy || decorating || editJobs.size || heartJobs.size || removing.size || themeJob || personal?.busy; }
function navigate(url, replace = false) {
  if (busySaving()) { queuedNavigation = { url, replace }; toast('正在保存，完成后带你过去'); return; }
  if ($('#compose-dialog').open) saveDraft();
  if (replace) location.replace(url); else location.assign(url);
}
function continueNavigation() { if (!queuedNavigation || busySaving()) return; const next = queuedNavigation; queuedNavigation = null; navigate(next.url, next.replace); }
$('.brand').addEventListener('click', event => { event.preventDefault(); navigate(new URL(BASE_PATH, location.origin).href); });
window.addEventListener('pagehide', () => { pageHidden = true; events?.close(); clearTimeout(connectTimer); });
window.addEventListener('pageshow', event => { pageHidden = false; if (event.persisted) connect(); });
window.addEventListener('online', () => { if (!events || events.readyState !== EventSource.OPEN) connect(); });

function renderTree() {
  const container = $('#ornaments'), items = allItems(), ids = new Set(items.map(item => item.id));
  for (const el of [...container.children]) if (!ids.has(el.dataset.ornamentId)) { if (document.activeElement === el) stage.focus({ preventScroll: true }); el.remove(); }
  for (const item of items) {
    let el = $(`[data-ornament-id="${item.id}"]`);
    if (!el) {
      el = document.createElement('button'); el.className = 'ornament'; el.type = 'button'; el.dataset.ornamentId = item.id;
      el.addEventListener('click', event => { event.stopPropagation(); if (Date.now() < suppressClickUntil) return; if (placement) { if (item.id !== placement.id) moveTo(getItem(item.id)); return; } openDetail(item.id); });
      el.addEventListener('pointerdown', event => {
        if (getItem(item.id)?.canArrange && (placement ? placement.id === item.id : event.pointerType !== 'touch')) startDrag(event, { kind: 'move', id: item.id });
      });
      el.addEventListener('keydown', event => {
        const current = getItem(item.id); if (!current?.canArrange || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || event.altKey || event.metaKey || event.ctrlKey) return;
        event.preventDefault(); const step = event.shiftKey ? 4 : 1.5;
        queueEdit(item.id, treePoint(current.x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0), current.y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0)));
      });
      container.append(el);
    }
    const signature = `${item.type}:${item.color}:${Boolean(item.message)}`;
    if (el.dataset.art !== signature) { el.innerHTML = `<span class="ornament-visual">${ornamentArt(item.type, item.color)}</span>${item.message ? `<span class="note-dot">${icon('mail')}</span>` : ''}`; el.dataset.art = signature; }
    el.dataset.type = item.type; el.dataset.mine = String(item.canArrange); el.style.setProperty('--size', item.size); el.style.setProperty('--rotation', item.rotation + 'deg');
    el.toggleAttribute('data-adjusting', placement?.id === item.id);
    if (!stage.classList.contains('has-3d')) { el.style.left = item.x + '%'; el.style.top = item.y + '%'; }
    el.setAttribute('aria-label', `${item.name}的${TYPES[item.type].name}${item.message ? '：' + item.message : ''}${item.mine ? '，你的挂件' : ''}`);
  }
  scene3d?.sync([...starters, ...state.ornaments]);
  for (const [id, patch] of previews) scene3d?.preview(id, patch);
}
function rememberUndo(label, data) { undoStack.push({ label, data, at: Date.now() }); undoStack = undoStack.slice(-20); syncUndo(); }
function syncUndo() { storage.set(scopedKey('undo'), undoStack); $('#undo-last').hidden = !undoStack.length; $('#undo-last').disabled = undoBusy; }
async function undo() {
  if (undoBusy || !undoStack.length) return; undoBusy = true; syncUndo(); const entry = undoStack.at(-1);
  try { await action(entry.data); undoStack = undoStack.filter(item => item !== entry); toast('已撤回' + entry.label); }
  catch (error) { if (error.name !== 'IdentityChangedError') toast(error.message, '重试', undo); }
  finally { undoBusy = false; syncUndo(); continueNavigation(); }
}
$('#undo-last').addEventListener('click', undo);
function preview(id, patch) {
  const item = rawItem(id); if (!item) return;
  previews.set(id, { ...previews.get(id), ...patch }); scene3d?.preview(id, previews.get(id));
  const el = $(`[data-ornament-id="${id}"]`), value = getItem(id);
  if (el) { el.style.setProperty('--size', value.size); el.style.setProperty('--rotation', value.rotation + 'deg'); if (!stage.classList.contains('has-3d')) { el.style.left = value.x + '%'; el.style.top = value.y + '%'; } }
}
function queueEdit(id, patch) {
  if (!rawItem(id)?.canArrange) return;
  let job = editJobs.get(id);
  if (!job) { job = { before: { ...rawItem(id) }, patch: {}, whole: {}, running: false, timer: null }; editJobs.set(id, job); }
  Object.assign(job.patch, patch); Object.assign(job.whole, patch); preview(id, patch);
  $('#adjust-status').textContent = '正在保存…'; clearTimeout(job.timer); job.timer = setTimeout(() => flushEdit(id), 160);
}
async function flushEdit(id) {
  const job = editJobs.get(id); if (!job || job.running) return;
  if (!Object.keys(job.patch).length) return;
  job.running = true; const patch = job.patch; job.patch = {};
  try {
    await action({ action: 'edit', id, ...patch }); job.running = false;
    if (Object.keys(job.patch).length) return flushEdit(id);
    const previous = Object.fromEntries(Object.keys(job.whole).map(key => [key, job.before[key]]));
    if (Object.keys(previous).some(key => previous[key] !== job.whole[key])) rememberUndo('调整', { action: 'edit', id, ...previous });
    editJobs.delete(id); previews.delete(id); scene3d?.preview(id, null); renderTree(); $('#adjust-status').textContent = '已保存'; continueNavigation();
  } catch (error) {
    if (error.name === 'IdentityChangedError') { if (editJobs.get(id) === job) { clearTimeout(job.timer); editJobs.delete(id); previews.delete(id); scene3d?.preview(id, null); renderTree(); } continueNavigation(); return; }
    const retry = { ...job.whole, ...job.patch }; editJobs.delete(id); previews.delete(id); scene3d?.preview(id, null); renderTree();
    const current = rawItem(id), changed = current && Object.keys(job.whole).filter(key => current[key] !== job.before[key]);
    if (changed?.length) rememberUndo('调整', { action: 'edit', id, ...Object.fromEntries(changed.map(key => [key, job.before[key]])) });
    $('#adjust-status').textContent = '这次调整未保存'; syncAdjust(); toast(error.message, '重试', () => queueEdit(id, retry));
  }
}
function toggleHeart(id) {
  const item = getItem(id); if (!item || item.welcome) return;
  heartVersions.set(id, (heartVersions.get(id) || 0) + 1);
  let job = heartJobs.get(id); if (job) job.desired = !item.liked; else { job = { desired: !item.liked, running: false }; heartJobs.set(id, job); }
  updateHearts(id); sendHeart(id);
}
function updateHearts(id) { if (activeDetail === id) renderDetail(getItem(id)); renderMessages(); pulse($(`[data-message-heart="${id}"] .icon`)); if (activeDetail === id) pulse($('#detail-heart .icon')); }
async function sendHeart(id) {
  const job = heartJobs.get(id); if (!job || job.running) return;
  const desired = job.desired; job.running = true;
  try { await action({ action: 'heart', id, liked: desired }); job.running = false; if (job.desired !== desired) return sendHeart(id); heartJobs.delete(id); updateHearts(id); continueNavigation(); }
  catch (error) {
    if (error.name === 'IdentityChangedError') { if (heartJobs.get(id) === job) heartJobs.delete(id); updateHearts(id); continueNavigation(); return; }
    const latest = job.desired, version = heartVersions.get(id);
    heartJobs.delete(id); updateHearts(id);
    toast(error.message, '重试', () => {
      if (heartJobs.has(id) || heartVersions.get(id) !== version) return;
      heartJobs.set(id, { desired: latest, running: false }); updateHearts(id); sendHeart(id);
    });
  }
}

function freePoint() {
  const items = allItems(); let best = { x: 50, y: 40 }, distance = -1;
  for (let i = 0; i < 100; i++) { const y = 27 + Math.random() * 52, width = 5 + (y - 18) * .38, p = treePoint(50 + (Math.random() * 2 - 1) * width, y); const nearest = Math.min(...items.map(item => Math.hypot((p.x - item.x) * .875, p.y - item.y))); if (nearest > distance) { best = p; distance = nearest; } }
  return best;
}
function screenPoint(event, hint = null) {
  if (scene3d && stage.classList.contains('has-3d')) return scene3d.pick(event.clientX, event.clientY, hint);
  const r = stage.getBoundingClientRect(), x = (event.clientX - r.left) / r.width * 100, y = (event.clientY - r.top) / r.height * 100;
  if (x < 6 || x > 94 || y < 12 || y > 86) return null; return treePoint(x, y);
}
function addPayload(type, point, message = '', name = nickname || '圣诞小伙伴', requestId = uniqueId()) { return { action: 'add', requestId, type, color, ...point, message, name, size: 1, rotation: Math.round(Math.random() * 14 - 7) }; }
async function addDecoration(payload, button = null) {
  if (landing) return personal.ownTree();
  if (button?.disabled) return; if (button) button.disabled = true;
  decorating++;
  if (button) { button.dataset.busy = 'true'; button.querySelector('.item-name').textContent = '正在挂好…'; }
  const workshopSession = dialogSession($('#workshop-dialog'));
  try {
    const result = await action(payload);
    if (mobile.matches && dialogSession($('#workshop-dialog')) === workshopSession) await closeDialog($('#workshop-dialog'));
    const id = result.receipt.id; rememberUndo('挂上', { action: 'remove', id }); highlight(id);
    toast('挂好啦，点它也能写祝福', '撤回', undo);
  } catch (error) { if (error.name !== 'IdentityChangedError') toast(error.message, '重试', () => addDecoration(payload, button)); }
  finally { decorating--; if (button) { delete button.dataset.busy; button.querySelector('.item-name').textContent = TYPES[payload.type].name; } syncAvailability(); continueNavigation(); }
}
function capacity() { return state.ornaments.filter(item => item.mine).length >= 30 ? 'mine' : state.ornaments.length >= 160 ? 'all' : null; }
function syncAvailability() {
  const limit = capacity(), label = landing ? (personal?.session.user ? '回到我的树' : '拥有我的树') : limit === 'mine' ? '我的挂件' : limit ? '读祝福' : '写祝福';
  $('.section-hint').textContent = landing ? '喜欢哪一个？种下自己的树，就能挂上去。' : limit === 'mine' ? '你已挂了30份可爱，可以在「我的挂件」里调整。' : limit ? '这棵树挂满了，点树上的挂件读祝福。' : '点一个，奶蛙帮你挂到空位。';
  $$('#palette button').forEach(button => { button.disabled = !ready || Boolean(limit) || Boolean(button.dataset.busy); });
  $$('[data-write]').forEach(button => { button.innerHTML = icon('mail') + label; });
  if (!placement) $('#mobile-primary').innerHTML = icon('mail') + `<span>${label}</span>`;
}
function renderPalette() {
  const container = $('#palette'); container.replaceChildren();
  for (const [type, item] of Object.entries(TYPES).filter(([, entry]) => entry.group === category)) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'palette-item'; button.dataset.type = type; button.setAttribute('aria-label', '挂上' + item.name);
    button.innerHTML = `<span class="item-art">${ornamentArt(type, color)}</span><span class="item-name">${item.name}</span>`;
    button.addEventListener('click', () => { if (Date.now() >= suppressClickUntil) addDecoration(addPayload(type, freePoint()), button); });
    if (!mobile.matches) button.addEventListener('pointerdown', event => startDrag(event, { kind: 'add', type })); container.append(button);
  }
  $('#color-row').hidden = category !== 'holiday';
  syncAvailability();
}
$$('[data-category]').forEach(button => button.addEventListener('click', () => { if (category === button.dataset.category) return; category = button.dataset.category; $$('[data-category]').forEach(el => el.setAttribute('aria-pressed', String(el === button))); renderPalette(); void animate($('#palette'), [{ opacity: .2 }, { opacity: 1 }], timing.quick); }));
const colorLabels = { red: '莓果红', gold: '奶油金', pink: '草莓粉', blue: '冬日蓝' };
$('#ornament-colors').innerHTML = COLORS.map((entry, i) => `<button aria-label="${colorLabels[entry]}" data-color="${entry}" aria-pressed="${entry === color}" style="--swatch:${['#ba484b', '#e5b64d', '#d995a3', '#658e9b'][i]}"></button>`).join('');
$$('[data-color]').forEach(button => button.addEventListener('click', () => { color = button.dataset.color; $$('[data-color]').forEach(el => el.setAttribute('aria-pressed', String(el === button))); renderPalette(); }));

function syncAdjust() { const item = placement && getItem(placement.id); if (!item) return; $('#size-control').value = item.size; $('#rotation-control').value = item.rotation; $('#size-value').textContent = Math.round(item.size * 100) + '%'; $('#rotation-value').textContent = item.rotation + '°'; }
async function startAdjust(id) {
  if (!getItem(id)?.canArrange) return; await closeDialog($('#detail-dialog')); placement = { id }; stage.classList.add('is-placing'); document.body.classList.add('is-adjusting');
  $$('.ornament[data-adjusting]').forEach(el => el.removeAttribute('data-adjusting')); $(`[data-ornament-id="${id}"]`)?.setAttribute('data-adjusting', '');
  adjustVersion++; $('#adjust-tray').inert = false; $('#adjust-tray').hidden = false; $('#adjust-status').textContent = ''; $('#cancel-placement').hidden = false; $('#stage-tip').textContent = '拖动挂件，或点树枝换位置';
  $('#mobile-primary').innerHTML = icon('check') + '<span>完成调整</span>'; syncAdjust(); smoothScroll(stage); stage.focus({ preventScroll: true }); highlight(id);
  void animate($('#adjust-tray'), [{ opacity: 0, translate: '0 12px' }, { opacity: 1, translate: '0 0' }]);
}
function finishAdjust() {
  if (placement) { const job = editJobs.get(placement.id); if (job) { clearTimeout(job.timer); flushEdit(placement.id); } }
  placement = null; stage.classList.remove('is-placing'); document.body.classList.remove('is-adjusting'); $('#placement-preview').hidden = true; $('#cancel-placement').hidden = true;
  $$('.ornament[data-adjusting]').forEach(el => el.removeAttribute('data-adjusting'));
  const version = ++adjustVersion, tray = $('#adjust-tray'); tray.inert = true;
  if (!tray.hidden) animate(tray, [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 10px' }], timing.quick).then(() => { if (version === adjustVersion) tray.hidden = true; });
  $('#stage-tip').textContent = scene3d ? '左右滑动转树 · 轻点挂件读祝福' : '点一颗挂件，拆开一份心意'; $('#mobile-primary').innerHTML = icon('mail') + '<span>写祝福</span>';
  syncAvailability();
}
function moveTo(point) { if (!placement || !point) return; queueEdit(placement.id, treePoint(point.x, point.y)); highlight(placement.id); }
$('#finish-adjust').addEventListener('click', finishAdjust); $('#cancel-placement').addEventListener('click', finishAdjust);
$('#mobile-primary').addEventListener('click', () => placement ? finishAdjust() : openCompose());
for (const [selector, property] of [['#size-control', 'size'], ['#rotation-control', 'rotation']]) $(selector).addEventListener('input', event => { if (!placement) return; queueEdit(placement.id, { [property]: Number(event.target.value) }); syncAdjust(); });
stage.addEventListener('click', event => { if (Date.now() < suppressClickUntil || !placement || event.target.closest('button')) return; const point = screenPoint(event); if (point) moveTo(point); });
stage.addEventListener('keydown', event => { if (event.target === stage && placement && ['Enter', ' '].includes(event.key)) { event.preventDefault(); moveTo(freePoint()); } });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && placement) finishAdjust(); });
function startDrag(event, data) {
  if (event.button !== 0 || event.isPrimary === false || !ready || drag || multiTouch) return;
  drag = { ...data, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false, source: data.kind === 'orbit' ? stage : event.currentTarget, previous: data.id ? { ...getItem(data.id) } : null };
  if (data.kind === 'orbit') {
    drag.turn = createTurnGesture(event.clientX, event.clientY, stage.getBoundingClientRect().width, event.pointerType === 'touch');
    return; // A tap must still reach the original ornament; capture only after direction lock.
  }
  if (data.kind === 'move') {
    const box = stage.getBoundingClientRect(), point = scene3d && stage.classList.contains('has-3d') ? scene3d.project(drag.previous) : drag.previous;
    drag.offsetX = event.clientX - (box.left + box.width * point.x / 100);
    drag.offsetY = event.clientY - (box.top + box.height * point.y / 100);
    drag.priorPreview = previews.has(data.id) ? { ...previews.get(data.id) } : null;
  }
  drag.source.setPointerCapture(event.pointerId);
}
function dragPoint(event, current) {
  return current.kind === 'move' ? screenPoint({ clientX: event.clientX - current.offsetX, clientY: event.clientY - current.offsetY }, getItem(current.id)) : screenPoint(event);
}
document.addEventListener('pointermove', event => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  if (drag.kind === 'orbit') {
    if (!stage.classList.contains('has-3d')) { cancelDrag(); return; }
    const next = drag.turn.move(event.clientX, event.clientY, scene3d.angle);
    if (next.intent === 'scroll') { cancelDrag(); return; }
    if (next.intent !== 'turn') return;
    if (!drag.moved) { drag.source.setPointerCapture(event.pointerId); stage.classList.add('is-turning'); }
    drag.moved = true; scene3d.angle = next.angle; return;
  }
  if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 7) return;
  drag.moved = true;
  const point = dragPoint(event, drag); drag.point = point;
  if (drag.kind === 'move') { if (point) preview(drag.id, point); return; }
  if (!ghost) { ghost = document.createElement('div'); ghost.className = 'drag-ghost'; ghost.innerHTML = ornamentArt(drag.type, color); document.body.append(ghost); }
  ghost.style.left = event.clientX + 'px'; ghost.style.top = event.clientY + 'px';
});
function finishDrag(event, cancelled = false) {
  if (!drag || event.pointerId !== drag.pointerId) return; const current = drag; drag = null;
  stage.classList.remove('is-turning');
  if (current.source.hasPointerCapture(event.pointerId)) current.source.releasePointerCapture(event.pointerId);
  ghost?.remove(); ghost = null;
  if (current.kind === 'orbit') { if (current.moved || cancelled) turnClickPointer = current.pointerId; return; }
  if (!current.moved) return;
  suppressClickUntil = Date.now() + 350;
  const point = !cancelled && dragPoint(event, current);
  if (current.kind === 'move') {
    if (point) { queueEdit(current.id, point); syncAdjust(); }
    else { if (current.priorPreview) previews.set(current.id, current.priorPreview); else previews.delete(current.id); scene3d?.preview(current.id, null); renderTree(); }
  } else if (point) addDecoration(addPayload(current.type, point));
}
function cancelDrag() { if (drag) finishDrag({ pointerId: drag.pointerId }, true); }
function resetPointers() { cancelDrag(); touchPointers.clear(); multiTouch = false; }
document.addEventListener('pointerdown', event => {
  turnClickPointer = null;
  if (event.pointerType !== 'touch') return;
  touchPointers.add(event.pointerId);
  if (touchPointers.size > 1) { multiTouch = true; cancelDrag(); }
}, true);
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, event => {
  touchPointers.delete(event.pointerId); if (!touchPointers.size) multiTouch = false;
}, true);
stage.addEventListener('click', event => {
  if (event.detail === 0 || turnClickPointer == null || (event.pointerId != null && event.pointerId !== turnClickPointer)) return;
  turnClickPointer = null; event.preventDefault(); event.stopImmediatePropagation();
}, true);
document.addEventListener('pointerup', event => finishDrag(event)); document.addEventListener('pointercancel', event => finishDrag(event, true));
document.addEventListener('lostpointercapture', event => { if (drag?.source === event.target && event.pointerId === drag.pointerId) cancelDrag(); });
window.addEventListener('blur', resetPointers); window.addEventListener('pagehide', resetPointers);
document.addEventListener('visibilitychange', () => { if (document.hidden) resetPointers(); });
document.addEventListener('tree-dialog-change', () => { if ($('dialog[open]')) resetPointers(); });
stage.addEventListener('pointerdown', event => {
  const button = event.target.closest('button'), touchBrowsing = event.pointerType === 'touch';
  if (stage.classList.contains('has-3d') && !placement && (!button || touchBrowsing && button.matches('.ornament'))) startDrag(event, { kind: 'orbit' });
});
$('#view-left').addEventListener('click', () => scene3d?.turnBy(-.2)); $('#view-right').addEventListener('click', () => scene3d?.turnBy(.2));

const draftKey = () => scopedKey('draft') + ':' + (editing || 'new');
function saveDraft() {
  const draft = { name: $('#wish-name').value, message: $('#wish-message').value, type: composeType, requestId: draftRequest, at: Date.now() };
  storage.set(draftKey(), draft); $('#draft-status').textContent = draft.message ? '草稿已保留，收起后也可以接着写。' : '写到一半也没关系，下次打开接着写。';
}
function renderCharacters() {
  $('#form-characters').innerHTML = ['nai', 'stand', 'dog', 'chick', 'egg', 'heart'].map(type => `<button type="button" data-character="${type}" aria-label="${TYPES[type].name}" aria-pressed="${type === composeType}">${ornamentArt(type, color)}</button>`).join('');
  $$('[data-character]').forEach(button => button.addEventListener('click', () => { if (submitting) return; composeType = button.dataset.character; $$('[data-character]').forEach(el => el.setAttribute('aria-pressed', String(el === button))); pulse(button); saveDraft(); }));
  $('#form-characters').hidden = Boolean(editing);
}
async function openCompose(item = null) {
  if (landing && !item) return personal.ownTree();
  if (!item && capacity()) { openMessages(capacity()); return; }
  if (submitting) { toast('正在挂好这份祝福…'); return; }
  finishAdjust(); composeToken++; editing = item?.id || null;
  const draft = storage.get(draftKey(), null), useDraft = draft && draft.at > Date.now() - 604800000;
  composeType = item?.type || (useDraft && TYPES[draft.type] ? draft.type : 'nai'); draftRequest = useDraft && draft.requestId || uniqueId();
  $('#compose-title').textContent = item ? '编辑这份祝福' : '把心意挂在树上';
  $('#compose-dialog .dialog-subtitle').hidden = Boolean(item);
  $('#submit-wish').innerHTML = icon(item ? 'check' : 'plus') + `<span>${item ? '保存修改' : '挂上祝福'}</span>`;
  $('#wish-name').value = useDraft ? draft.name : item?.name || nickname;
  $('#wish-message').value = useDraft ? draft.message : item?.message || '';
  $('#wish-name').readOnly = false; $('#wish-message').readOnly = false;
  $('#char-count').textContent = `${$('#wish-message').value.length} / 160`; $('#form-error').textContent = '';
  $('#draft-status').textContent = useDraft && draft.message ? '上次写到这里，接着说吧。' : '写到一半也没关系，下次打开接着写。';
  renderCharacters(); openDialog($('#compose-dialog')); $('#compose-title').focus({ preventScroll: true });
}
$$('[data-write]').forEach(button => button.addEventListener('click', () => openCompose()));
for (const selector of ['#wish-name', '#wish-message']) $(selector).addEventListener('input', () => { $('#char-count').textContent = `${$('#wish-message').value.length} / 160`; saveDraft(); });
$('#wish-form').addEventListener('submit', async event => {
  event.preventDefault(); if (submitting) return;
  const name = $('#wish-name').value.trim() || '圣诞小伙伴', message = $('#wish-message').value.trim();
  if (!message) { $('#form-error').textContent = '写一句祝福，再挂到树上吧。'; $('#wish-message').focus(); return; }
  saveDraft(); const token = composeToken, windowSession = dialogSession($('#compose-dialog')), key = draftKey(), editId = editing, previous = editId && { ...rawItem(editId) };
  const payload = editId ? { action: 'edit', id: editId, name, message } : addPayload(composeType, freePoint(), message, name, draftRequest);
  submitting = true; $('#submit-wish').disabled = true; $('#wish-name').readOnly = true; $('#wish-message').readOnly = true; $('#form-error').textContent = '';
  $('#submit-wish').innerHTML = icon('spark') + `<span>${editId ? '正在保存…' : '正在挂好…'}</span>`;
  try {
    let result = await action(payload); const id = result.receipt.id;
    if (!editId) {
      const stored = result.ornaments.find(item => item.id === id);
      if (!stored) {
        draftRequest = uniqueId(); saveDraft();
        throw new Error('这份挂件已取下，点「挂上祝福」重新挂好');
      }
      // A previous request may have committed even if its response never arrived.
      // Keep that ornament, and persist any words/character changed after the failure.
      if (['name', 'message', 'type', 'color'].some(key => stored[key] !== payload[key])) {
        result = await action({ action: 'edit', id, name, message, type: payload.type, color: payload.color });
      }
    }
    nickname = name; storage.set(scopedKey('name'), name); storage.set(key, null);
    if (editId) rememberUndo('修改', { action: 'edit', id, name: previous.name, message: previous.message }); else rememberUndo('祝福', { action: 'remove', id });
    const sameWindow = token === composeToken && dialogSession($('#compose-dialog')) === windowSession;
    if (sameWindow) { await closeDialog($('#compose-dialog')); editing = null; }
    renderMessages(sameWindow); highlight(id); toast(editId ? '祝福已更新' : '祝福挂好啦', '撤回', undo);
  } catch (error) { if (error.name !== 'IdentityChangedError') { if (token === composeToken) $('#form-error').textContent = error.message; if (!$('#compose-dialog').open) toast('祝福未保存，草稿还在', '继续写', () => openCompose(editId ? getItem(editId) : null)); } }
  finally { submitting = false; $('#submit-wish').disabled = false; $('#wish-name').readOnly = false; $('#wish-message').readOnly = false; $('#submit-wish').innerHTML = icon(editId ? 'check' : 'plus') + `<span>${editId ? '保存修改' : '挂上祝福'}</span>`; continueNavigation(); }
});
function openDetail(id) {
  const item = getItem(id); if (!item) return;
  activeDetail = id; $('#detail-error').textContent = ''; renderDetail(item); openDialog($('#detail-dialog')); $('#detail-title').focus({ preventScroll: true }); highlight(id);
}
function renderDetail(item) {
  if (!item) return;
  const art = $('#detail-art'), sig = item.type + item.color;
  if (art.dataset.art !== sig) { art.innerHTML = ornamentArt(item.type, item.color); art.dataset.art = sig; }
  $('#detail-title').textContent = item.welcome ? '奶蛙留给你的小纸条' : `${item.name}的${item.message ? '圣诞心意' : TYPES[item.type].name}`;
  $('#detail-message').textContent = item.message || (item.mine ? '你挂上了一份可爱，也可以再写一句祝福。' : item.welcome ? '奶蛙先挂了一点可爱，等你一起来装饰。' : '有人把一份可爱，留在了这里。');
  $('#detail-date').textContent = item.createdAt ? new Date(item.createdAt).toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Merry Christmas';
  const heart = $('#detail-heart'); heart.hidden = Boolean(item.welcome); heart.setAttribute('aria-pressed', String(item.liked));
  heart.innerHTML = icon('heart') + `<span>${item.liked ? '收回爱心' : '送爱心'}${item.hearts ? ' · ' + item.hearts : ''}</span>`;
  $('#owner-controls').hidden = !item.mine && !item.canArrange && !item.canRemove;
  $('#edit-wish').hidden = !item.mine; $('#move-ornament').hidden = !item.canArrange; $('#remove-ornament').hidden = !item.canRemove;
  const visit = $('#visit-author'); visit.hidden = !item.authorTreeId || item.authorTreeId === treeId;
  if (!visit.hidden) { visit.href = personal.treeURL(item.authorTreeId); visit.textContent = item.mine ? '回我的树看看' : '去 TA 的树，回赠一句祝福'; }
}
$('#visit-author').addEventListener('click', event => { event.preventDefault(); navigate(event.currentTarget.href); });
$('#detail-dialog').addEventListener('close', () => { activeDetail = null; });
$('#detail-heart').addEventListener('click', () => toggleHeart(activeDetail));
$('#edit-wish').addEventListener('click', async () => { const item = getItem(activeDetail); await closeDialog($('#detail-dialog')); openCompose(item); });
$('#move-ornament').addEventListener('click', async () => { const id = activeDetail; if ($('#messages-dialog').open) await closeDialog($('#messages-dialog')); startAdjust(id); });
async function removeOrnament(id) {
  const button = $('#remove-ornament'), windowSession = dialogSession($('#detail-dialog'));
  if (!id || removing.has(id)) return; removing.add(id); button.disabled = true;
  const removed = () => { rememberUndo('取下', { action: 'restore', id }); toast('已取下，可以撤回', '撤回', undo); };
  try {
    await action({ action: 'remove', id });
    if (activeDetail === id && dialogSession($('#detail-dialog')) === windowSession) await closeDialog($('#detail-dialog'));
    removed();
  } catch (error) {
    if (error.name === 'IdentityChangedError') return;
    if (!rawItem(id)) removed();
    else { if (activeDetail === id) $('#detail-error').textContent = error.message; toast(error.message, '重试', () => removeOrnament(id)); }
  } finally { removing.delete(id); button.disabled = false; continueNavigation(); }
}
$('#remove-ornament').addEventListener('click', () => removeOrnament(activeDetail));
function messagesVisible() { if (mobile.matches) return $('#messages-dialog').open; const r = $('#messages-section').getBoundingClientRect(); return r.top < innerHeight - 60 && r.bottom > 60; }
function renderMessages(force = false) {
  const all = state.ornaments.filter(item => filter === 'mine' ? item.mine : item.message).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const allIds = all.map(item => item.id), sameFilter = messageFilter === filter, additions = allIds.filter(id => !messageIds.includes(id));
  const defer = sameFilter && messageIds.length && messagesVisible() && !force && additions.length;
  if (!defer) { messageIds = allIds; $('#new-messages').hidden = true; }
  else { messageIds = messageIds.filter(id => allIds.includes(id)); $('#new-messages').hidden = false; }
  messageFilter = filter;
  const chosen = messageIds.slice(0, visibleMessages), ids = new Set(chosen), container = $('#messages');
  for (const el of [...container.children]) if (!ids.has(el.dataset.messageId)) el.remove();
  for (const id of chosen) {
    const item = getItem(id); if (!item) continue;
    let article = container.querySelector(`[data-message-id="${id}"]`);
    if (!article) {
      article = document.createElement('article'); article.className = 'message'; article.dataset.messageId = id;
      const button = document.createElement('button'); button.className = 'message-open'; button.addEventListener('click', () => openDetail(id));
      const heart = document.createElement('button'); heart.className = 'message-heart'; heart.dataset.messageHeart = id; heart.addEventListener('click', () => toggleHeart(id));
      article.append(button, heart);
    }
    const button = article.firstElementChild, signature = [item.name, item.type, item.color, item.message, item.mine].join('|');
    if (button.dataset.content !== signature) {
      const date = new Date(item.createdAt).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
      button.innerHTML = `<span class="message-top"><span class="message-avatar">${ornamentArt(item.type, item.color)}</span><span class="message-name">${escapeText(item.name)}${item.mine ? '（我）' : ''}</span><span class="message-date">${date}</span></span>`;
      button.append(textNode('p', 'message-copy', item.message || `挂上了${TYPES[item.type].name}，点开可以写祝福。`)); button.dataset.content = signature;
    }
    const heart = article.lastElementChild;
    heart.setAttribute('aria-label', `${item.liked ? '收回' : '送给'}${item.name}的爱心`); heart.setAttribute('aria-pressed', String(item.liked));
    const heartSignature = `${item.liked}:${item.hearts}`; if (heart.dataset.content !== heartSignature) { heart.innerHTML = icon('heart') + `<span>${item.hearts || '送爱心'}</span>`; heart.dataset.content = heartSignature; }
    const index = chosen.indexOf(id); if (container.children[index] !== article) container.insertBefore(article, container.children[index] || null);
  }
  if (!chosen.length) {
    let empty = container.querySelector('.empty-messages'); if (!empty) { empty = document.createElement('div'); empty.className = 'empty-messages'; empty.innerHTML = `<img src="${BASE_PATH}assets/ui/naidan.webp" alt="" width="55" height="55"><div><p>${filter === 'mine' ? '你的小挂件，就从这里开始。' : '第一句祝福，留给你。'}</p><button class="text-button">${filter === 'mine' ? '去装饰' : '写祝福'}</button></div>`; empty.querySelector('button').addEventListener('click', async () => { if (filter === 'mine') { await closeDialog($('#messages-dialog')); openWorkshop(); } else openCompose(); }); container.append(empty); }
  }
  $('.message-filters').hidden = !state.ornaments.length; $('#more-messages').hidden = messageIds.length <= visibleMessages;
}
$$('[data-filter]').forEach(button => button.addEventListener('click', () => { if (filter === button.dataset.filter) return; filter = button.dataset.filter; visibleMessages = 9; $$('[data-filter]').forEach(el => el.setAttribute('aria-pressed', String(el === button))); renderMessages(true); void animate($('#messages'), [{ opacity: .2 }, { opacity: 1 }], timing.quick); }));
$('#more-messages').addEventListener('click', () => { visibleMessages += 9; renderMessages(true); });
$('#new-messages').addEventListener('click', () => { renderMessages(true); if (mobile.matches) $('#messages-dialog').scrollTo({ top: 0, behavior: reducedMotion.matches ? 'instant' : 'smooth' }); });
function layout() {
  for (const [element, host, sheet, dialog] of [['workshop', 'workshop-host', 'workshop-sheet-body', 'workshop-dialog'], ['messages-section', 'messages-host', 'messages-sheet-body', 'messages-dialog']]) {
    if (!mobile.matches && $('#' + dialog).open) closeDialog($('#' + dialog));
    $('#' + (mobile.matches ? sheet : host)).append($('#' + element));
  }
  const music = $('#music-button');
  if (mobile.matches) $('.scene-tools').append(music); else $('.site-header nav').insertBefore(music, $('#share-button'));
  renderPalette();
}
mobile.addEventListener('change', layout);
new ResizeObserver(([entry]) => { stage.style.setProperty('--intro-height', Math.ceil(entry.contentRect.height) + 'px'); }).observe($('.introduction'));
function openWorkshop() { finishAdjust(); if (mobile.matches) openDialog($('#workshop-dialog')); else { smoothScroll($('#workshop')); $('#palette button')?.focus({ preventScroll: true }); } }
$$('[data-decorate]').forEach(button => button.addEventListener('click', openWorkshop));
function openMessages(mode = filter) {
  finishAdjust(); filter = mode;
  $$('[data-filter]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.filter === filter)));
  renderMessages(true);
  if (mobile.matches) openDialog($('#messages-dialog')); else smoothScroll($('#messages-section'));
}
$('#open-messages').addEventListener('click', () => openMessages());
$('#help-button').addEventListener('click', () => openDialog($('#help-dialog')));

function setTheme(theme) {
  if (!Object.hasOwn(themeNames, theme)) theme = 'forest'; document.body.dataset.theme = theme; $('#theme-name').textContent = themeNames[theme];
  scene3d?.setTheme(theme); $$('[data-theme-choice]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.themeChoice === theme)));
}
function chooseTheme(theme) {
  if (landing) { setTheme(theme); storage.set('preview-theme', theme); return; }
  if (!state.tree?.isOwner) return;
  setTheme(theme);
  if (themeJob) { themeJob.desired = theme; return; }
  themeJob = { desired: theme, before: state.tree.theme }; void saveTheme();
}
async function saveTheme() {
  const job = themeJob, desired = job.desired;
  try {
    await action({ action: 'settings', theme: desired });
    if (job.desired !== desired) return saveTheme();
    themeJob = null; setTheme(state.tree.theme);
    if (job.before !== desired) rememberUndo('配色', { action: 'settings', theme: job.before });
    continueNavigation();
  } catch (error) { if (error.name === 'IdentityChangedError') { if (themeJob === job) { themeJob = null; setTheme(state.tree?.theme || job.before); } continueNavigation(); return; } const latest = job.desired; themeJob = null; setTheme(state.tree?.theme || job.before); toast(error.message, '重试', () => chooseTheme(latest)); }
}
$$('[data-theme-choice]').forEach(button => button.addEventListener('click', () => chooseTheme(button.dataset.themeChoice)));
function applyAtmosphere() {
  document.body.classList.toggle('snow-paused', !snow); document.body.classList.toggle('lights-off', !lights);
  $('#snow-button').setAttribute('aria-pressed', String(snow)); $('#lights-button').setAttribute('aria-pressed', String(lights));
  $('#snow-state').textContent = snow ? '已开' : '已关';
  snowfall.setEnabled(snow && !document.querySelector('dialog[open]:not(#workshop-dialog)'));
  scene3d?.setLights(lights);
}
document.addEventListener('tree-dialog-change', applyAtmosphere);
$('#snow-button').addEventListener('click', () => { snow = !snow; storage.set('snow', snow); applyAtmosphere(); });
$('#lights-button').addEventListener('click', () => { lights = !lights; storage.set('lights', lights); applyAtmosphere(); });
function applyAppearance() {
  document.body.dataset.appearance = appearance; $('#appearance-button').setAttribute('aria-pressed', String(appearance === 'light'));
  $('#appearance-button').lastElementChild.textContent = appearance === 'light' ? '夜间' : '日间'; $('#appearance-button').setAttribute('aria-label', '切换到' + (appearance === 'light' ? '夜间' : '日间'));
  scene3d?.setAppearance?.(appearance); document.querySelector('meta[name="theme-color"]').content = appearance === 'light' ? '#eaf2f0' : '#101e2c'; storage.set('appearance', appearance);
  snowfall.setAppearance(appearance);
}
$('#appearance-button').addEventListener('click', () => { appearance = appearance === 'light' ? 'dark' : 'light'; applyAppearance(); });
function playNote(midi, length = .35) {
  if (!audioContext || audioContext.state !== 'running') return; const start = audioContext.currentTime, oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
  oscillator.type = 'sine'; oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12); gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(.045, start + .02); gain.gain.exponentialRampToValueAtTime(.001, start + length);
  oscillator.connect(gain); gain.connect(audioContext.destination); oscillator.start(start); oscillator.stop(start + length + .03); oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
}
const melody = [76,76,76,0,76,76,76,0,76,79,72,74,76,0,0,0,77,77,77,77,77,76,76,76,76,74,74,76,74,0,79,0];
async function toggleMusic() {
  const desired = musicOn = !musicOn, token = ++musicGeneration;
  clearInterval(musicTimer); musicTimer = null;
  const renderMusic = () => { $('#music-button').setAttribute('aria-pressed', String(musicOn)); $('#music-button').setAttribute('aria-label', musicOn ? '关闭音乐' : '播放音乐'); };
  renderMusic(); pulse($('#music-button .icon'));
  try {
    if (!desired) { await audioContext?.suspend(); return; }
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)(); await audioContext.resume();
    if (token !== musicGeneration) return;
    musicTimer = setInterval(() => { if (document.hidden) return; const midi = melody[melodyIndex++ % melody.length]; if (midi) playNote(midi); }, 370); playNote(76);
  } catch {
    if (token === musicGeneration) { musicOn = false; renderMusic(); toast('音乐暂时无法播放，请再点一次'); }
  }
}
$('#music-button').addEventListener('click', toggleMusic);
document.addEventListener('visibilitychange', () => { if (musicOn) { if (document.hidden) audioContext?.suspend(); else audioContext?.resume().catch(() => {}); } });
$('#mascot').addEventListener('click', event => {
  clearTimeout(speechTimer); const token = speechToken = Symbol(); const lines = ['圣诞快乐，抱一个！', '今天也要吃饱饱！', '你的心意，奶蛙收到啦。']; const el = $('#mascot-speech');
  el.textContent = lines[Math.floor(Math.random() * lines.length)]; el.hidden = false; void animate(el, [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }]);
  burst(event.clientX, event.clientY); speechTimer = setTimeout(async () => { await animate(el, [{ opacity: 1 }, { opacity: 0 }], timing.quick); if (speechToken === token) el.hidden = true; }, 2600);
});
personal = createPersonalExperience({
  treeId, landing, getState: () => state, navigate, toast,
  canChangeAccount: () => { if (!busySaving()) return true; toast('正在保存，马上就好'); return false; },
  settings: data => action({ action: 'settings', ...data }),
  onIdentity(next, previous, { controlled }) {
    if (previous.viewerKey !== 'loading' && $('#compose-dialog').open) {
      storage.set(`draft:${treeId}:${previous.viewerKey}:${editing || 'new'}`, { name: $('#wish-name').value, message: $('#wish-message').value, type: composeType, requestId: draftRequest, at: Date.now() });
    }
    if (!previous.user && next.user && previous.viewerKey !== 'loading') {
      try {
        for (const fullKey of Object.keys(localStorage)) {
          if (!/^naiwa-christmas-(draft|undo|name):/.test(fullKey)) continue;
          const oldKey = fullKey.slice('naiwa-christmas-'.length), marker = ':' + previous.viewerKey, at = oldKey.indexOf(marker);
          if (at < 0 || !['', ':'].includes(oldKey.slice(at + marker.length, at + marker.length + 1))) continue;
          const newKey = oldKey.slice(0, at) + ':' + next.viewerKey + oldKey.slice(at + marker.length), oldValue = storage.get(oldKey, null), savedValue = storage.get(newKey, null);
          if (oldKey.startsWith('undo:')) {
            const seen = new Set(), merged = [...(savedValue || []), ...(oldValue || [])].filter(entry => { const id = JSON.stringify(entry); if (seen.has(id)) return false; seen.add(id); return true; }).sort((a, b) => a.at - b.at).slice(-20); storage.set(newKey, merged);
          } else if (oldValue && (!savedValue || oldValue.at > savedValue.at)) storage.set(newKey, oldValue);
        }
      } catch {}
    } else if (previous.viewerKey !== 'loading') {
      composeToken++; editing = null; draftRequest = null; $('#wish-name').value = ''; $('#wish-message').value = '';
      if ($('#compose-dialog').open) void closeDialog($('#compose-dialog'));
    }
    if (!controlled) queuedNavigation = null;
    clearTimeout(toastTimer); toastToken = Symbol(); toastCallback = null; $('#toast').hidden = true;
    resetPointers();
    ghost?.remove(); ghost = null; suppressClickUntil = Date.now() + 350; $('#placement-preview').hidden = true;
    for (const id of previews.keys()) scene3d?.preview(id, null);
    for (const job of editJobs.values()) clearTimeout(job.timer); editJobs.clear(); heartJobs.clear(); heartVersions.clear(); previews.clear(); themeJob = null;
    placement = null; stage.classList.remove('is-placing'); document.body.classList.remove('is-adjusting'); $('#adjust-tray').hidden = true; $('#adjust-tray').inert = true; $('#cancel-placement').hidden = true;
    nickname = storage.get(`name:${treeId}:${next.viewerKey}`, next.user?.name || '');
    undoStack = storage.get(`undo:${treeId}:${next.viewerKey}`, []).filter(entry => entry.at > Date.now() - 86400000); syncUndo();
  },
  onAuthStart: () => { events?.close(); connectionEpoch++; connecting = false; clearTimeout(connectTimer); },
  onAuthenticated: restartConnection,
  onSettled: success => { if (success === false) queuedNavigation = null; continueNavigation(); },
});
layout(); setTheme(landing ? storage.get('preview-theme', 'forest') : 'forest'); applyAppearance(); applyAtmosphere(); renderTree(); renderMessages(); personal.render();
async function boot() {
  try { const session = await personal.load(); if (landing && session.treeId) return navigate(personal.treeURL(session.treeId), true); await connect(); }
  catch { updateConnection('正在重新连接…', true); connectTimer = setTimeout(boot, 3000); }
}
boot();
import('./scene3d.js').then(({ createTreeScene }) => {
  scene3d = createTreeScene(stage); scene3d.setTheme(document.body.dataset.theme); scene3d.setAppearance?.(appearance); applyAtmosphere(); scene3d.sync([...starters, ...state.ornaments]);
  $('#stage-tip').textContent = '左右滑动转树 · 轻点挂件读祝福';
  reducedMotion.addEventListener('change', applyAtmosphere);
}).catch(error => { console.warn('3D 场景暂不可用，已使用插画模式。', error.message); $('.view-controls').hidden = true; });
