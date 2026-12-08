import { TYPES, COLORS, treePoint, BASE_PATH } from './shared.js';
import { icon, ornamentArt, treeArt } from './art.js';
import { reducedMotion, timing, duration, easing, animate, enter, exit, pop, rollNumber, swapText, morphHeight, shake, flipList, viewTransition, openDialog, closeDialog, bindDialogs, dialogSession, bindSegmented } from './motion.js';
import { createPersonalExperience } from './personal.js';
import { createSnowfall } from './snow.js';
import { createTurnGesture } from './turn-gesture.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const stage = $('#tree-stage'), mobile = matchMedia('(max-width: 900px)');
// An empty or repeated ?tree= is a broken link: ask the server for it as-is so it is reported as not found,
// instead of quietly opening some other tree.
const pageURL = new URL(location.href), landing = !pageURL.searchParams.has('tree'), treeParams = pageURL.searchParams.getAll('tree');
const treeId = landing ? 'shared' : treeParams.length === 1 ? treeParams[0] : '';
const treeAPI = path => BASE_PATH + 'api/' + path + '?tree=' + encodeURIComponent(treeId);
let personal, queuedNavigation = null, connectionEpoch = 0, themeJob = null, decorating = 0;
const scopedKey = kind => `${kind}:${treeId}:${personal?.session.viewerKey || 'loading'}`;
const storage = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem('naiwa-christmas-' + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem('naiwa-christmas-' + key, JSON.stringify(value)); } catch {} },
};
// The only preset on a new tree is 奶蛙's welcome letter; everything else on it is the tree's own decor.
const starters = [
  { id: 'welcome', type: 'nai', x: 50, y: 26, size: 1.12, rotation: -8, message: '愿你有热乎乎的冬天，和一直在身边的人。\n圣诞快乐，今天也要好好吃饭！' },
].map(item => ({ color: 'red', name: '奶蛙', message: '', hearts: 0, liked: false, mine: false, welcome: true, ...item }));
let state = { revision: -1, ornaments: [] }, ready = false, pending = 0, scene3d = null;
let category = 'family', color = 'red', filter = 'all', visibleMessages = 9, messageIds = [], messageFilter = '';
let activeDetail = null, editing = null, composeType = 'nai', composeToken = 0, submitting = false, draftRequest = null;
let placement = null, drag = null, ghost = null, suppressClickUntil = 0, toastTimer, toastToken, toastCallback, speechTimer, speechToken, connectionTimer, adjustVersion = 0;
const touchPointers = new Set();
const finePointer = matchMedia('(pointer: fine)').matches;
const stageTip = () => finePointer ? '点信封读祝福 · 拖动转一转' : '点信封读祝福';
let multiTouch = false, turnClickPointer = null;
let nickname = '', snow = storage.get('snow', !reducedMotion.matches), lights = storage.get('lights', true);
let appearance = storage.get('appearance', 'dark');
let events, connectTimer, connecting = false, pageHidden = false;
let audioContext, musicTimer, musicOn = false, melodyIndex = 0, musicGeneration = 0;
let undoBusy = false;
const editJobs = new Map(), heartJobs = new Map(), heartVersions = new Map(), previews = new Map(), removing = new Set();
const themeNames = { forest: '抹茶奶油', pink: '草莓奶油', blue: '蓝莓奶油' };
const uniqueId = () => crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const rawItem = id => state.ornaments.find(item => item.id === id) || starters.find(item => item.id === id);
function getItem(id) {
  const original = rawItem(id); if (!original) return null;
  const item = { ...original, ...previews.get(id) }, heart = heartJobs.get(id);
  if (heart) { item.hearts = Math.max(0, item.hearts + Number(heart.desired) - Number(item.liked)); item.liked = heart.desired; }
  return item;
}
const allItems = () => [...starters, ...state.ornaments].map(item => getItem(item.id));
// One rule for everything on the tree: with words it is a wish (an envelope you can read and heart),
// without words it is a decoration (only to look at). Only its owner or the tree owner can manage it.
const isWish = item => Boolean(item?.message);
const canManage = item => Boolean(item && (item.mine || item.canArrange || item.canRemove));
const escapeText = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const textNode = (tag, cls, text) => { const node = document.createElement(tag); node.className = cls; node.textContent = text; return node; };
const smoothScroll = element => element.scrollIntoView({ behavior: reducedMotion.matches ? 'instant' : 'smooth', block: 'center' });
$$('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
$('#tree-art').innerHTML = treeArt(); bindDialogs(); $$('.segmented').forEach(bindSegmented);
const snowfall = createSnowfall(stage);

// The toast lives in the top-most settled window (a modal covers everything else), never inside one that is
// still moving, which would carry it along. It rises in, swaps its words in place, and waits while you reach for it.
let toastLeaving = false;
const toastHost = (except = null) => $$('dialog[open]:not(.is-closing)').filter(dialog => dialog !== except).at(-1) || document.body;
const settled = host => host === document.body || !host.getAnimations().some(animation => animation.playState === 'running' && !(globalThis.CSSTransition && animation instanceof CSSTransition));
function placeToast(host) { const el = $('#toast'); if (el.parentElement !== host) host.append(el); }
document.addEventListener('tree-dialog-closing', event => { if (event.detail.contains($('#toast'))) placeToast(toastHost(event.detail)); });
document.addEventListener('tree-dialog-opened', () => { const host = toastHost(); if (!$('#toast').hidden && settled(host)) placeToast(host); });
function toast(message, label = '', callback = null) {
  const token = toastToken = Symbol(); toastCallback = callback;
  const el = $('#toast'), replacing = !el.hidden && !toastLeaving; toastLeaving = false;
  const host = toastHost(); placeToast(settled(host) ? host : document.body);
  $('#toast-message').textContent = message; $('#toast-action').textContent = label; $('#toast-action').hidden = !label; el.hidden = false;
  if (replacing) { animate(el, [{ scale: '.97' }, { scale: '1' }], duration.quick); animate($('#toast-message'), [{ opacity: .2 }, { opacity: 1 }], duration.quick); }
  else enter(el, { translate: '0 12px' });
  armToast(token, label ? 7000 : 3500);
}
function armToast(token, delay) {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(async () => { if (toastToken !== token) return; toastLeaving = true; await exit($('#toast'), { translate: '0 6px' }); if (toastToken === token && toastLeaving) { $('#toast').hidden = true; toastLeaving = false; } }, delay);
}
$('#toast-action').addEventListener('click', () => toastCallback?.());
for (const type of ['pointerenter', 'focusin']) $('#toast').addEventListener(type, () => { if (!toastLeaving) clearTimeout(toastTimer); });
for (const type of ['pointerleave', 'focusout']) $('#toast').addEventListener(type, () => { if (!$('#toast').hidden && !toastLeaving) armToast(toastToken, 2000); });
$$('dialog').forEach(dialog => dialog.addEventListener('close', () => { if (dialog.contains($('#toast'))) placeToast(toastHost()); }));
function burst(x, y) {
  if (reducedMotion.matches) return;
  for (let i = 0; i < 8; i++) {
    const bit = document.createElement('i'); bit.className = 'burst-particle';
    bit.style.cssText = `left:${x}px;top:${y}px;--particle:${['#efcd91', '#f1e6c8', '#a2cabc'][i % 3]}`;
    document.body.append(bit); const angle = i / 8 * Math.PI * 2, distance = 24 + Math.random() * 22;
    animate(bit, [{ opacity: .9, transform: 'translate(0,0) scale(1)' }, { opacity: 0, transform: `translate(${Math.cos(angle) * distance}px,${Math.sin(angle) * distance}px) scale(.2)` }], { duration: duration.settle, easing: easing.out }).then(() => bit.remove());
  }
}
// Points at one ornament: in 3D it swings on its thread (a new one already pops and sparkles in the scene);
// the flat illustration gets a ring, and a little burst only when something was just added.
function highlight(id, { celebrate = false } = {}) {
  const node = $(`[data-ornament-id="${id}"]`), item = getItem(id); if (!node || !item) return;
  if (scene3d && stage.classList.contains('has-3d')) { scene3d.nudge(id); return; }
  node.classList.add('is-highlighted'); clearTimeout(node.highlightTimer); node.highlightTimer = setTimeout(() => node.classList.remove('is-highlighted'), 1600);
  if (celebrate) { const box = stage.getBoundingClientRect(); burst(box.left + box.width * item.x / 100, box.top + box.height * item.y / 100); }
}
function updateConnection(message = '', error = false) {
  clearTimeout(connectionTimer); swapText($('#connection-state'), message); $('#connection-state').dataset.status = error ? 'error' : 'normal';
}
// Every action answers where it happened (a toast, a heart, the tree itself), so the line under the tree stays
// quiet: it only speaks when saving is slow, or when the connection itself is the problem.
let slowTimer;
function saved() { if (pending) return; clearTimeout(slowTimer); if ($('#connection-state').textContent === '正在保存…') updateConnection(); }
// One count, said once in each place it is useful: the summary (which opens the list), the list title and the dock.
function renderSummary(count) {
  const summary = $('.summary-text'); $('#open-wishes').disabled = !count;
  if (!count) { swapText(summary, '还没有祝福，等第一封'); return; }
  if (!$('#ornament-count')) swapText(summary, '已经收到 <strong id="ornament-count"></strong> 封祝福<span class="summary-arrow" aria-hidden="true">↓</span>', { html: true });
  setCount('#ornament-count', count);
}
function setCount(selector, value) { rollNumber($(selector), value); }
function acceptState(next) {
  if (next.tree && next.tree.id !== treeId) return;
  const sameIdentity = !next.viewerKey || next.viewerKey === personal?.session.viewerKey;
  if (!Number.isInteger(next.revision) || (sameIdentity && next.revision <= state.revision)) return;
  // The front page invites you to plant your own tree, so it shows only 奶蛙's welcome letter, not strangers' wishes.
  state = landing ? { ...next, ornaments: [] } : next; ready = true; personal?.update(next); settleBoot();
  if (!landing && state.tree?.theme && !themeJob) setTheme(state.tree.theme);
  renderTree(); renderMessages();
  renderSummary(state.ornaments.filter(isWish).length);
  const count = state.ornaments.filter(item => item.message).length; $('#message-count').hidden = !count; setCount('#message-count', count || ''); setCount('#dock-count', count || '');
  syncAvailability();
  if (activeDetail) {
    const item = getItem(activeDetail);
    if (item) renderDetail(item); else { const removedId = activeDetail; closeDialog($('#detail-dialog')); if (!removing.has(removedId)) toast('它刚刚被取下了'); }
  }
  if (placement && !rawItem(placement.id)) finishAdjust();
}
async function action(data) {
  if (!ready) throw new Error('还在连接，请稍等一下');
  if (!navigator.onLine) throw Object.assign(new Error('网络断了，连上网再试'), { name: 'OfflineError' });
  pending++; clearTimeout(slowTimer); slowTimer = setTimeout(() => { if (pending) updateConnection('正在保存…'); }, 700);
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
    const message = ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name) ? '网络不太稳，没保存上' : error.message;
    throw Object.assign(new Error(message), { name: error.name === 'OfflineError' || error.name === 'TypeError' ? 'OfflineError' : error.name });
  } finally { pending--; if (!pending) { clearTimeout(slowTimer); saved(); } continueNavigation(); }
}
async function connect() {
  if (connecting || pageHidden) return; connecting = true; clearTimeout(connectTimer); const epoch = ++connectionEpoch;
  try {
    const response = await fetch(treeAPI('tree'), { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    const result = await response.json(); if (epoch !== connectionEpoch) return;
    if (!response.ok) { if (response.status === 404 || response.status === 400) { ready = false; state = { ...state, missing: true }; document.body.dataset.missing = 'true'; personal.render(); updateConnection(); syncAvailability(); return; } throw new Error(); }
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
window.addEventListener('online', () => { updateConnection(); if (!events || events.readyState !== EventSource.OPEN) connect(); });

// Decorations crowd each other on a small screen, so their tap areas overlap. A tap opens the one whose
// centre is nearest the finger (envelopes win a close call), not whichever happens to be stacked on top.
function nearestOrnament(event, fallback) {
  if (!event.detail || !stage.classList.contains('has-3d')) return fallback;
  const x = event.clientX, y = event.clientY; let best = fallback, bestScore = Infinity;
  for (const button of $('#ornaments').children) {
    if (button.dataset.facing === 'back') continue;
    const r = button.getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
    const score = Math.hypot(x - (r.left + r.right) / 2, y - (r.top + r.bottom) / 2) - (button.dataset.kind === 'wish' ? 8 : 0);
    if (score < bestScore) { bestScore = score; best = button.dataset.ornamentId; }
  }
  return best;
}
function renderTree() {
  const container = $('#ornaments'), items = allItems(), ids = new Set(items.map(item => item.id));
  for (const el of [...container.children]) if (!ids.has(el.dataset.ornamentId)) { if (document.activeElement === el) stage.focus({ preventScroll: true }); el.remove(); }
  for (const item of items) {
    let el = $(`[data-ornament-id="${item.id}"]`);
    if (!el) {
      el = document.createElement('button'); el.className = 'ornament'; el.type = 'button'; el.dataset.ornamentId = item.id;
      el.addEventListener('click', event => { event.stopPropagation(); if (Date.now() < suppressClickUntil) return; if (placement) { if (item.id !== placement.id) moveTo(getItem(item.id)); return; } openDetail(nearestOrnament(event, item.id)); });
      el.addEventListener('pointerdown', event => {
        if (getItem(item.id)?.canArrange && (placement ? placement.id === item.id : event.pointerType !== 'touch')) startDrag(event, { kind: 'move', id: item.id });
      });
      el.addEventListener('keydown', event => {
        const current = getItem(item.id); if (!current?.canArrange || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || event.altKey || event.metaKey || event.ctrlKey) return;
        event.preventDefault(); const step = event.shiftKey ? 4 : 1.5;
        queueEdit(item.id, treePoint(current.x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0), current.y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0)), { glide: true });
      });
      container.append(el);
    }
    const signature = `${item.type}:${item.color}:${Boolean(item.message)}`;
    if (el.dataset.art !== signature) { el.innerHTML = `<span class="ornament-visual">${ornamentArt(item.type, item.color)}</span>${item.message ? `<span class="note-dot">${icon('mail')}</span>` : ''}`; el.dataset.art = signature; }
    el.dataset.type = item.type; el.dataset.mine = String(item.canArrange); el.dataset.kind = isWish(item) ? 'wish' : 'decor'; el.dataset.open = String(isWish(item) || canManage(item)); el.style.setProperty('--size', item.size); el.style.setProperty('--rotation', item.rotation + 'deg');
    el.toggleAttribute('data-adjusting', placement?.id === item.id);
    if (!stage.classList.contains('has-3d')) { el.style.left = item.x + '%'; el.style.top = item.y + '%'; }
    el.setAttribute('aria-label', isWish(item) ? `${item.name}的祝福：${item.message}` : `${item.name}挂的装饰：${TYPES[item.type].name}${item.mine ? '，你挂的' : ''}`);
  }
  scene3d?.sync([...starters, ...state.ornaments]);
  for (const [id, patch] of previews) scene3d?.preview(id, patch);
}
// Undo belongs to the toast of the action it reverses, and only that action: it can never reach back
// to something older, and it disappears with the toast.
const undoable = (done, data) => ({ done, data, used: false });
async function undo(entry) {
  if (undoBusy || !entry || entry.used) return; undoBusy = true;
  try { await action(entry.data); entry.used = true; toast(entry.done); }
  catch (error) { if (error.name !== 'IdentityChangedError') toast(error.message, '重试', () => undo(entry)); }
  finally { undoBusy = false; continueNavigation(); }
}
function preview(id, patch, { glide = false } = {}) {
  const item = rawItem(id); if (!item) return;
  previews.set(id, { ...previews.get(id), ...patch }); scene3d?.preview(id, previews.get(id), { immediate: !glide });
  const el = $(`[data-ornament-id="${id}"]`), value = getItem(id);
  if (el) { el.style.setProperty('--size', value.size); el.style.setProperty('--rotation', value.rotation + 'deg'); if (!stage.classList.contains('has-3d')) { el.style.left = value.x + '%'; el.style.top = value.y + '%'; } }
}
function queueEdit(id, patch, { glide = false } = {}) {
  if (!rawItem(id)?.canArrange) return;
  let job = editJobs.get(id);
  if (!job) { job = { before: { ...rawItem(id) }, patch: {}, whole: {}, running: false, timer: null }; editJobs.set(id, job); }
  Object.assign(job.patch, patch); Object.assign(job.whole, patch); preview(id, patch, { glide });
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
    editJobs.delete(id); previews.delete(id); scene3d?.preview(id, null); renderTree(); $('#adjust-status').textContent = '已保存'; continueNavigation();
  } catch (error) {
    if (error.name === 'IdentityChangedError') { if (editJobs.get(id) === job) { clearTimeout(job.timer); editJobs.delete(id); previews.delete(id); scene3d?.preview(id, null); renderTree(); } continueNavigation(); return; }
    const retry = { ...job.whole, ...job.patch }; editJobs.delete(id); previews.delete(id); scene3d?.preview(id, null); renderTree();
    const current = rawItem(id), changed = current && Object.keys(job.whole).filter(key => current[key] !== job.before[key]);
    $('#adjust-status').textContent = '这次调整未保存'; syncAdjust(); toast(error.message, '重试', () => queueEdit(id, retry));
  }
}
function toggleHeart(id) {
  const item = getItem(id); if (!item || item.welcome || !isWish(item)) return;
  heartVersions.set(id, (heartVersions.get(id) || 0) + 1);
  let job = heartJobs.get(id); if (job) job.desired = !item.liked; else { job = { desired: !item.liked, running: false }; heartJobs.set(id, job); }
  updateHearts(id, { celebrate: job.desired }); sendHeart(id);
}
// Only the tap that gives a heart makes it swell; taking it back, or the server confirming, just updates quietly.
function updateHearts(id, { celebrate = false } = {}) {
  if (activeDetail === id) renderDetail(getItem(id)); renderMessages();
  if (celebrate) { pop($(`[data-message-heart="${id}"] .icon`)); if (activeDetail === id) pop($('#detail-heart .icon')); }
}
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
  for (let i = 0; i < 100; i++) { const y = 27 + Math.random() * 52, width = 5 + (y - 18) * .38, p = treePoint(50 + (Math.random() * 2 - 1) * width, y); if (p.y > 68 && Math.abs(p.x - 50) > 14) continue; const nearest = Math.min(...items.map(item => Math.hypot((p.x - item.x) * .875, p.y - item.y))); if (nearest > distance) { best = p; distance = nearest; } }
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
  // The tile keeps its name; a small spinner shows it is on its way. On phones the sheet steps aside at once,
  // so the decoration is seen arriving on the tree instead of popping in behind the sheet.
  if (button) button.dataset.busy = 'true';
  if (mobile.matches && $('#workshop-dialog').open) void closeDialog($('#workshop-dialog'));
  try {
    const result = await action(payload);
    const id = result.receipt.id; highlight(id, { celebrate: true });
    const entry = undoable('装饰已取下', { action: 'remove', id }); toast('装饰挂好啦', '撤回', () => undo(entry));
  } catch (error) { if (error.name !== 'IdentityChangedError') toast(error.message, '重试', () => addDecoration(payload, button)); }
  finally { decorating--; if (button) delete button.dataset.busy; syncAvailability(); continueNavigation(); }
}
function capacity() { return state.ornaments.filter(item => item.mine).length >= 30 ? 'mine' : state.ornaments.length >= 160 ? 'all' : null; }
const ownerView = () => !landing && Boolean(state.tree?.isOwner);
// The main button means one thing on each kind of page; limits are explained when they are reached, not by renaming it.
function primaryAction() { if (landing || state.missing) personal.ownTree(); else if (ownerView()) personal.invite(); else openCompose(); }
function syncAvailability() {
  const limit = capacity(), owner = ownerView(), home = landing || state.missing;
  const label = home ? (personal?.session.user ? '回到我的树' : '拥有我的树') : owner ? '邀请朋友' : '写祝福', primaryIcon = home ? 'spark' : owner ? 'share' : 'mail';
  $('.section-hint').textContent = limit === 'mine' ? '你已经挂了 30 个，取下一个再挂吧' : limit ? '这棵树挂满啦' : '点一下就挂上树，不带文字';
  $$('#palette button').forEach(button => { button.disabled = !ready || Boolean(limit) || Boolean(button.dataset.busy); });
  const html = icon(primaryIcon) + `<span>${label}</span>`;
  $$('[data-write]').forEach(button => { if (button.dataset.label !== label) { button.dataset.label = label; swapText(button, html, { html: true }); } });
  if ($('#mobile-primary').dataset.label !== label) { $('#mobile-primary').dataset.label = label; swapText($('#mobile-primary'), html, { html: true }); }
}
function renderPalette() {
  const container = $('#palette'); container.replaceChildren();
  for (const [type, item] of Object.entries(TYPES).filter(([, entry]) => entry.group === category)) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'palette-item'; button.dataset.type = type; button.setAttribute('aria-label', '挂上' + item.name);
    button.innerHTML = `<span class="item-art">${ornamentArt(type, color)}</span><span class="item-name">${item.name}</span>`;
    button.addEventListener('click', () => { if (Date.now() >= suppressClickUntil) addDecoration(addPayload(type, freePoint()), button); });
    if (!mobile.matches) button.addEventListener('pointerdown', event => startDrag(event, { kind: 'add', type })); container.append(button);
  }
  $('#color-row').hidden = category === 'family';
  syncAvailability();
}
// The "新" badge only means something until the tab has been seen once.
if (storage.get('friends-seen', false)) $('.new-badge')?.remove();
const categoryOrder = ['family', 'holiday', 'friends'];
$$('[data-category]').forEach(button => button.addEventListener('click', () => {
  if (category === button.dataset.category) return;
  const direction = Math.sign(categoryOrder.indexOf(button.dataset.category) - categoryOrder.indexOf(category)); category = button.dataset.category;
  if (category === 'friends') { storage.set('friends-seen', true); $('.new-badge')?.remove(); }
  $$('[data-category]').forEach(el => el.setAttribute('aria-pressed', String(el === button)));
  morphHeight($('#workshop'), renderPalette);
  enter($('#palette'), { translate: `${direction * 10}px 0` }, { duration: duration.standard });
}));
const colorLabels = { red: '莓果红', gold: '奶油金', pink: '草莓粉', blue: '冬日蓝' };
$('#ornament-colors').innerHTML = COLORS.map((entry, i) => `<button aria-label="${colorLabels[entry]}" data-color="${entry}" aria-pressed="${entry === color}" style="--swatch:${['#ba484b', '#e5b64d', '#d995a3', '#658e9b'][i]}"></button>`).join('');
$$('[data-color]').forEach(button => button.addEventListener('click', () => { if (color === button.dataset.color) return; color = button.dataset.color; $$('[data-color]').forEach(el => el.setAttribute('aria-pressed', String(el === button))); renderPalette(); for (const art of $$('#palette .item-art')) animate(art, [{ opacity: .3 }, { opacity: 1 }], duration.quick); }));

function syncAdjust() { const item = placement && getItem(placement.id); if (!item) return; $('#size-control').value = item.size; $('#rotation-control').value = item.rotation; $('#size-value').textContent = Math.round(item.size * 100) + '%'; $('#rotation-value').textContent = item.rotation + '°'; }
async function startAdjust(id) {
  if (!getItem(id)?.canArrange) return; await closeDialog($('#detail-dialog')); placement = { id }; stage.classList.add('is-placing'); document.body.classList.add('is-adjusting');
  $$('.ornament[data-adjusting]').forEach(el => el.removeAttribute('data-adjusting')); $(`[data-ornament-id="${id}"]`)?.setAttribute('data-adjusting', '');
  // The tray is the one place to finish: its own 完成 button, Esc, or tapping 完成 again. Nothing else is renamed.
  adjustVersion++; $('#adjust-tray').inert = false; $('#adjust-tray').hidden = false; $('#adjust-status').textContent = '';
  syncAdjust(); smoothScroll(stage); stage.focus({ preventScroll: true }); highlight(id);
  enter($('#adjust-tray'), { translate: '0 12px' });
}
function finishAdjust() {
  if (placement) { const job = editJobs.get(placement.id); if (job) { clearTimeout(job.timer); flushEdit(placement.id); } }
  placement = null; stage.classList.remove('is-placing'); document.body.classList.remove('is-adjusting'); $('#placement-preview').hidden = true;
  $$('.ornament[data-adjusting]').forEach(el => el.removeAttribute('data-adjusting'));
  const version = ++adjustVersion, tray = $('#adjust-tray'); tray.inert = true;
  if (!tray.hidden) exit(tray, { translate: '0 10px' }).then(() => { if (version === adjustVersion) tray.hidden = true; });
  syncAvailability();
}
function moveTo(point) { if (!placement || !point) return; queueEdit(placement.id, treePoint(point.x, point.y), { glide: true }); }
$('#finish-adjust').addEventListener('click', finishAdjust);
$('#mobile-primary').addEventListener('click', primaryAction);
for (const [selector, property] of [['#size-control', 'size'], ['#rotation-control', 'rotation']]) $(selector).addEventListener('input', event => { if (!placement) return; queueEdit(placement.id, { [property]: Number(event.target.value) }); syncAdjust(); });
stage.addEventListener('click', event => { if (Date.now() < suppressClickUntil || !placement || event.target.closest('button')) return; const point = screenPoint(event); if (point) moveTo(point); });
stage.addEventListener('keydown', event => { if (event.target === stage && placement && ['Enter', ' '].includes(event.key)) { event.preventDefault(); moveTo(freePoint()); } });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && placement) finishAdjust(); });
function startDrag(event, data) {
  if (event.button !== 0 || event.isPrimary === false || !ready || drag || multiTouch) return;
  drag = { ...data, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false, source: data.kind === 'orbit' ? stage : event.currentTarget, previous: data.id ? { ...getItem(data.id) } : null };
  if (data.kind === 'orbit') {
    scene3d?.hold?.();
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
    drag.moved = true; scene3d.angle = next.angle;
    (drag.samples ||= []).push([event.timeStamp, scene3d.angle]); while (drag.samples.length > 2 && event.timeStamp - drag.samples[0][0] > 80) drag.samples.shift();
    return;
  }
  if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 7) return;
  drag.moved = true;
  const point = dragPoint(event, drag); drag.point = point;
  if (drag.kind === 'move') { if (point) preview(drag.id, point); return; }
  if (!ghost) {
    ghost = document.createElement('div'); ghost.className = 'drag-ghost'; ghost.innerHTML = ornamentArt(drag.type, color); document.body.append(ghost);
    const art = drag.source.querySelector?.('.item-art')?.getBoundingClientRect(); drag.home = art ? [art.left + art.width / 2, art.top + art.height / 2] : [event.clientX, event.clientY];
    animate(ghost, [{ scale: '.85', opacity: .6 }, { scale: '1.08', opacity: 1 }], { duration: duration.quick, continue: false });
  }
  ghost.style.translate = `${event.clientX}px ${event.clientY}px`;
});
function finishDrag(event, cancelled = false) {
  if (!drag || event.pointerId !== drag.pointerId) return; const current = drag; drag = null;
  stage.classList.remove('is-turning');
  if (current.source.hasPointerCapture(event.pointerId)) current.source.releasePointerCapture(event.pointerId);
  if (ghost) {
    // Dropped on the tree: it melts into the spot where the real one will pop in. Dropped elsewhere: it flies home.
    const leaving = ghost, landed = !cancelled && current.kind === 'add' && dragPoint(event, current); ghost = null;
    if (landed) animate(leaving, [{ opacity: 1, scale: '1.08' }, { opacity: 0, scale: '.7' }], { duration: duration.quick, easing: easing.in, continue: false }).then(() => leaving.remove());
    else { const [x, y] = current.home || [0, 0]; animate(leaving, [{ translate: leaving.style.translate, scale: '1.08', opacity: 1 }, { translate: `${x}px ${y}px`, scale: '.85', opacity: 0 }], { duration: duration.standard, continue: false }).then(() => leaving.remove()); }
  }
  if (current.kind === 'orbit') {
    if (current.moved || cancelled) turnClickPointer = current.pointerId;
    // Let a flick coast: the release speed comes from the last 80 ms of the drag.
    const samples = current.samples || [], first = samples[0], last = samples.at(-1);
    const velocity = !cancelled && first && last && last[0] - first[0] > 8 && event.timeStamp - last[0] < 60 ? (last[1] - first[1]) / ((last[0] - first[0]) / 1000) : 0;
    if (current.moved) scene3d?.release?.(Math.abs(velocity) < .05 ? 0 : velocity);
    return;
  }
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
  storage.set(draftKey(), draft); showDraftStatus(draft.message ? '草稿已保存' : '');
}
// The draft note only appears when it says something: a draft was brought back, or the words are being kept.
function showDraftStatus(text) { const el = $('#draft-status'); if (!text) { el.hidden = true; return; } const appearing = el.hidden; el.hidden = false; swapText(el, text); if (appearing) enter(el, { translate: '0 4px' }); }
// Busy buttons keep their width while their words change, so nothing around them moves.
function setButton(button, html, busy) { if (busy) button.style.minWidth = button.offsetWidth + 'px'; else button.style.minWidth = ''; button.classList.toggle('is-busy', busy); swapText(button, html, { html: true }); }
// Errors appear where the problem is: the line glides open, and the field that needs attention shakes once.
function formError(form, line, message, field = null) { morphHeight(form, () => { line.textContent = message; }); if (message && field) { shake(field); field.focus(); } }
function renderCharacters() {
  $('#form-characters').innerHTML = ['nai', 'stand', 'dog', 'chick', 'egg', 'penguin', 'pudding', 'heart'].map(type => `<button type="button" data-character="${type}" aria-label="${TYPES[type].name}" aria-pressed="${type === composeType}">${ornamentArt(type, color)}</button>`).join('');
  $$('[data-character]').forEach(button => button.addEventListener('click', () => { if (submitting) return; composeType = button.dataset.character; $$('[data-character]').forEach(el => el.setAttribute('aria-pressed', String(el === button))); pop(button, 1.08); saveDraft(); }));
  $('#form-characters').hidden = Boolean(editing);
}
async function openCompose(item = null) {
  if (landing && !item) return personal.ownTree();
  if (!item && capacity()) { const mine = capacity() === 'mine'; toast(mine ? '你已经挂了 30 个，取下一个再写吧' : '这棵树挂满啦', mine ? '我的挂件' : '看祝福', () => openMessages(mine ? 'mine' : 'all')); return; }
  if (submitting) { toast('正在挂好这份祝福…'); return; }
  finishAdjust(); composeToken++; editing = item?.id || null;
  const draft = storage.get(draftKey(), null), useDraft = draft && draft.at > Date.now() - 604800000;
  composeType = item?.type || (useDraft && TYPES[draft.type] ? draft.type : 'nai'); draftRequest = useDraft && draft.requestId || uniqueId();
  $('#compose-title').textContent = item ? (isWish(item) ? '编辑祝福' : '给它写一句话') : '写祝福';
  $('#compose-dialog .dialog-subtitle').textContent = item ? '写好后它会带上信封，变成一封祝福。' : '选一个奶家小伙伴，帮你把信挂到树上。';
  $('#compose-dialog .dialog-subtitle').hidden = Boolean(item && isWish(item));
  $('#submit-wish').innerHTML = submitLabel(item);
  $('#wish-name').value = useDraft ? draft.name : item?.name || nickname;
  $('#wish-message').value = useDraft ? draft.message : item?.message || '';
  $('#wish-name').readOnly = false; $('#wish-message').readOnly = false;
  $('#char-count').textContent = `${$('#wish-message').value.length} / 160`; $('#form-error').textContent = '';
  $('#draft-status').hidden = true; if (useDraft && draft.message) showDraftStatus('上次写到这里，接着写吧');
  renderCharacters(); openDialog($('#compose-dialog')); $('#compose-title').focus({ preventScroll: true });
}
const submitLabel = item => item && isWish(item) ? icon('check') + '<span>保存修改</span>' : icon('plus') + '<span>挂上祝福</span>';
$$('[data-write]').forEach(button => button.addEventListener('click', primaryAction));
for (const selector of ['#wish-name', '#wish-message']) $(selector).addEventListener('input', () => { $('#char-count').textContent = `${$('#wish-message').value.length} / 160`; saveDraft(); });
$('#wish-form').addEventListener('submit', async event => {
  event.preventDefault(); if (submitting) return;
  const name = $('#wish-name').value.trim() || '圣诞小伙伴', message = $('#wish-message').value.trim();
  if (!message) { formError($('#wish-form'), $('#form-error'), '写一句祝福，再挂到树上吧。', $('#wish-message')); return; }
  saveDraft(); const token = composeToken, windowSession = dialogSession($('#compose-dialog')), key = draftKey(), editId = editing, previous = editId && { ...rawItem(editId) };
  const payload = editId ? { action: 'edit', id: editId, name, message } : addPayload(composeType, freePoint(), message, name, draftRequest);
  const editingItem = editId && getItem(editId);
  submitting = true; $('#submit-wish').disabled = true; $('#wish-name').readOnly = true; $('#wish-message').readOnly = true; if ($('#form-error').textContent) formError($('#wish-form'), $('#form-error'), '');
  setButton($('#submit-wish'), `<span class="spinner" aria-hidden="true"></span><span>${editingItem && isWish(editingItem) ? '正在保存…' : '正在挂上…'}</span>`, true);
  try {
    let result = await action(payload); const id = result.receipt.id;
    if (!editId) {
      const stored = result.ornaments.find(item => item.id === id);
      if (!stored) {
        draftRequest = uniqueId(); saveDraft();
        throw new Error('它已经被取下了，点「挂上祝福」重新挂上');
      }
      // A previous request may have committed even if its response never arrived.
      // Keep that ornament, and persist any words/character changed after the failure.
      if (['name', 'message', 'type', 'color'].some(key => stored[key] !== payload[key])) {
        result = await action({ action: 'edit', id, name, message, type: payload.type, color: payload.color });
      }
    }
    nickname = name; storage.set(scopedKey('name'), name); if (name !== '圣诞小伙伴') storage.set('signature', name); storage.set(key, null);
    const entry = editId ? undoable('已改回原来的样子', { action: 'edit', id, name: previous.name, message: previous.message }) : undoable('祝福已取下', { action: 'remove', id });
    const sameWindow = token === composeToken && dialogSession($('#compose-dialog')) === windowSession;
    if (sameWindow) { await closeDialog($('#compose-dialog')); editing = null; }
    renderMessages(sameWindow); highlight(id, { celebrate: !editId }); toast(editId ? (previous.message ? '祝福改好了' : '祝福挂好啦') : '祝福挂好啦', '撤回', () => undo(entry));
  } catch (error) {
    if (error.name !== 'IdentityChangedError') {
      const message = error.name === 'OfflineError' ? '网络断了，草稿已保存。连上网再点「挂上祝福」。' : error.message;
      if (token === composeToken && $('#compose-dialog').open) formError($('#wish-form'), $('#form-error'), message, $('#submit-wish'));
      if (!$('#compose-dialog').open) toast('祝福没挂上，草稿还在', '继续写', () => openCompose(editId ? getItem(editId) : null));
    }
  } finally { submitting = false; $('#submit-wish').disabled = false; $('#wish-name').readOnly = false; $('#wish-message').readOnly = false; setButton($('#submit-wish'), submitLabel(editId && getItem(editId)), false); continueNavigation(); }
});
function openDetail(id) {
  const item = getItem(id); if (!item) return;
  if (!isWish(item) && !canManage(item)) {
    // Someone else's decoration: nothing to read, so it just swings and says whose it is.
    scene3d?.nudge(id); const el = $(`[data-ornament-id="${id}"]`);
    const p = scene3d && stage.classList.contains('has-3d') ? scene3d.project(item) : item;
    if (el && p) bubble(`${item.name}挂的${TYPES[item.type].name}`, { x: p.x, y: p.y - 3 });
    return;
  }
  activeDetail = id; $('#detail-error').textContent = ''; renderDetail(item); openDialog($('#detail-dialog')); $('#detail-title').focus({ preventScroll: true });
}
function renderDetail(item) {
  if (!item) return;
  const art = $('#detail-art'), sig = item.type + item.color;
  if (art.dataset.art !== sig) { art.innerHTML = ornamentArt(item.type, item.color); art.dataset.art = sig; }
  const wish = isWish(item);
  $('#detail-title').textContent = item.welcome ? '奶蛙的欢迎信' : wish ? (item.mine ? '你的祝福' : `${item.name}的祝福`) : `${item.mine ? '你' : item.name}挂的${TYPES[item.type].name}`;
  $('#detail-message').textContent = wish ? item.message : item.mine ? '这是一个装饰。写一句话，它就会带上信封，变成一封祝福。' : `${item.name}挂的装饰。你可以调整位置，或取下。`;
  $('#detail-message').classList.toggle('is-note', !wish);
  $('#detail-date').textContent = item.createdAt ? new Date(item.createdAt).toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Merry Christmas';
  const heart = $('#detail-heart'); heart.hidden = Boolean(item.welcome) || !wish || (item.mine && !item.hearts); heart.setAttribute('aria-pressed', String(item.liked));
  heart.disabled = Boolean(item.mine); heart.setAttribute('aria-label', item.mine ? `收到 ${item.hearts} 颗爱心` : item.liked ? '收回爱心' : '送爱心');
  if (!heart.querySelector('.heart-label')) heart.innerHTML = icon('heart') + '<span class="heart-label"></span><span class="count"></span>';
  swapText(heart.querySelector('.heart-label'), item.mine ? '收到爱心' : item.liked ? '已送爱心' : '送爱心');
  const hearts = heart.querySelector('.count'); hearts.hidden = !item.hearts; rollNumber(hearts, item.hearts || '');
  $('#owner-controls').hidden = !item.mine && !item.canArrange && !item.canRemove;
  $('#edit-wish').hidden = !item.mine; $('#move-ornament').hidden = !item.canArrange; $('#remove-ornament').hidden = !item.canRemove;
  $('#edit-wish').innerHTML = icon('edit') + (wish ? '编辑祝福' : '写一句话');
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
  const removed = () => { const entry = undoable('已挂回去', { action: 'restore', id }); toast('已取下', '撤回', () => undo(entry)); };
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
// A card keeps the same slight tilt for life, so inserting a new card never flips everyone else's.
const tiltOf = id => [-.6, .5, 0][[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 3] + 'deg';
function renderMessages(force = false) {
  const all = state.ornaments.filter(item => filter === 'mine' ? item.mine : item.message).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const allIds = all.map(item => item.id), sameFilter = messageFilter === filter, additions = allIds.filter(id => !messageIds.includes(id));
  const visible = messagesVisible(), defer = sameFilter && messageIds.length && visible && !force && additions.length;
  if (!defer) { messageIds = allIds; if (!$('#new-messages').hidden) exit($('#new-messages'), { translate: '0 -8px' }).then(() => { if (messageIds === allIds) $('#new-messages').hidden = true; }); }
  else { messageIds = messageIds.filter(id => allIds.includes(id)); if ($('#new-messages').hidden) { $('#new-messages').hidden = false; enter($('#new-messages'), { translate: '0 -8px' }); } }
  messageFilter = filter;
  const chosen = messageIds.slice(0, visibleMessages), ids = new Set(chosen), container = $('#messages');
  const update = () => {
    for (const el of [...container.children]) {
      if (ids.has(el.dataset.messageId) || el.classList.contains('is-leaving')) continue;
      if (visible && el.dataset.messageId && !reducedMotion.matches) leaveCard(container, el); else el.remove();
    }
    for (const id of chosen) {
      const item = getItem(id); if (!item) continue;
      let article = container.querySelector(`[data-message-id="${id}"]`);
      if (!article) {
        article = document.createElement('article'); article.className = 'message'; article.dataset.messageId = id; article.style.setProperty('--tilt', tiltOf(id));
        const button = document.createElement('button'); button.className = 'message-open'; button.addEventListener('click', () => openDetail(id));
        const heart = document.createElement('button'); heart.className = 'message-heart'; heart.dataset.messageHeart = id; heart.addEventListener('click', () => toggleHeart(id));
        article.append(button, heart);
      }
      const button = article.firstElementChild, signature = [item.name, item.type, item.color, item.message, item.mine].join('|');
      if (button.dataset.content !== signature) {
        const date = new Date(item.createdAt).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
        button.innerHTML = `<span class="message-top"><span class="message-avatar">${ornamentArt(item.type, item.color)}</span><span class="message-name">${item.mine ? '我' : escapeText(item.name)}</span><span class="message-date">${date}</span></span>`;
        button.append(textNode('p', 'message-copy', item.message || `一个${TYPES[item.type].name}装饰，点开可以写一句话`)); button.dataset.content = signature;
      }
      // Hearts: you can give one to anyone else's wish; on your own you only see what you received.
      const heart = article.lastElementChild, own = item.mine;
      heart.hidden = !isWish(item) || (own && !item.hearts); heart.disabled = own; heart.setAttribute('aria-pressed', String(item.liked));
      heart.setAttribute('aria-label', own ? `收到 ${item.hearts} 颗爱心` : `${item.liked ? '收回' : '送给'}${item.name}的爱心`);
      if (!heart.querySelector('.count')) heart.innerHTML = icon('heart') + '<span class="count"></span>';
      rollNumber(heart.querySelector('.count'), item.hearts || '送爱心');
      const index = chosen.indexOf(id), live = [...container.children].filter(el => !el.classList.contains('is-leaving'));
      if (live[index] !== article) container.insertBefore(article, live[index] || null);
    }
    let empty = container.querySelector('.empty-messages');
    if (chosen.length) empty?.remove();
    else {
      const owner = ownerView() && filter === 'all';
      const words = filter === 'mine' ? ['你的小挂件，就从这里开始。', '去挂装饰'] : owner ? ['还没有人写祝福，把树发给朋友吧。', '邀请朋友'] : ['第一封祝福，留给你。', '写祝福'];
      if (!empty) { empty = document.createElement('div'); empty.className = 'empty-messages'; container.append(empty); }
      if (empty.dataset.words !== words.join()) {
        empty.dataset.words = words.join();
        empty.innerHTML = `<img src="${BASE_PATH}assets/ui/christmas/egg.webp" alt="" width="55" height="55"><div><p>${words[0]}</p><button class="text-button">${words[1]}</button></div>`;
        empty.querySelector('button').addEventListener('click', async () => {
          if (filter === 'mine') { await closeDialog($('#messages-dialog')); openWorkshop(); } else if (ownerView()) personal.invite(); else openCompose();
        });
      }
    }
  };
  if (visible) flipList(container, update); else update();
  $('.message-filters').hidden = !state.ornaments.length; $('#more-messages').hidden = messageIds.length <= visibleMessages;
}
// A card that leaves fades where it stood while the others close the gap.
function leaveCard(container, card) {
  const box = card.getBoundingClientRect(), parent = container.getBoundingClientRect();
  card.classList.add('is-leaving'); card.inert = true; delete card.dataset.messageId;
  Object.assign(card.style, { position: 'absolute', left: box.left - parent.left + 'px', top: box.top - parent.top + 'px', width: box.width + 'px', margin: 0 });
  exit(card, { scale: '.96' }).then(() => card.remove());
}
$$('[data-filter]').forEach(button => button.addEventListener('click', () => { if (filter === button.dataset.filter) return; filter = button.dataset.filter; visibleMessages = 9; $$('[data-filter]').forEach(el => el.setAttribute('aria-pressed', String(el === button))); renderMessages(true); }));
$('#more-messages').addEventListener('click', () => { visibleMessages += 9; renderMessages(true); });
$('#new-messages').addEventListener('click', () => { renderMessages(true); if (mobile.matches) $('#messages-dialog').scrollTo({ top: 0, behavior: reducedMotion.matches ? 'instant' : 'smooth' }); });
function layout() {
  for (const [element, host, sheet, dialog] of [['workshop', 'workshop-host', 'workshop-sheet-body', 'workshop-dialog'], ['messages-section', 'messages-host', 'messages-sheet-body', 'messages-dialog']]) {
    if (!mobile.matches && $('#' + dialog).open) closeDialog($('#' + dialog));
    $('#' + (mobile.matches ? sheet : host)).append($('#' + element));
  }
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
$('#open-wishes').addEventListener('click', () => openMessages('all'));

function setTheme(theme) {
  if (!Object.hasOwn(themeNames, theme)) theme = 'forest'; document.body.dataset.theme = theme; if (!landing && state.tree) storage.set('theme:' + treeId, theme);
  scene3d?.setTheme(theme); $$('[data-theme-choice]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.themeChoice === theme)));
}
function chooseTheme(theme) {
  if (landing) { setTheme(theme); storage.set('preview-theme', theme); return; }
  if (!state.tree?.isOwner || document.body.dataset.theme === theme && !themeJob) return;
  viewTransition(() => setTheme(theme));
  if (themeJob) { themeJob.desired = theme; return; }
  themeJob = { desired: theme, before: state.tree.theme }; void saveTheme();
}
async function saveTheme() {
  const job = themeJob, desired = job.desired;
  try {
    await action({ action: 'settings', theme: desired });
    if (job.desired !== desired) return saveTheme();
    themeJob = null; setTheme(state.tree.theme);
    continueNavigation();
  } catch (error) { if (error.name === 'IdentityChangedError') { if (themeJob === job) { themeJob = null; setTheme(state.tree?.theme || job.before); } continueNavigation(); return; } const latest = job.desired; themeJob = null; setTheme(state.tree?.theme || job.before); toast(error.message, '重试', () => chooseTheme(latest)); }
}
$$('[data-theme-choice]').forEach(button => button.addEventListener('click', () => chooseTheme(button.dataset.themeChoice)));
function applyAtmosphere() {
  document.body.classList.toggle('snow-paused', !snow); document.body.classList.toggle('lights-off', !lights);
  $('#snow-button').setAttribute('aria-pressed', String(snow)); $('#lights-button').setAttribute('aria-pressed', String(lights));
  snowfall.setEnabled(snow && !document.querySelector('dialog[open]:not(#workshop-dialog)'));
  scene3d?.setLights(lights);
}
document.addEventListener('tree-dialog-change', applyAtmosphere);
// Icon switches say what they just did, in words, right beside the finger: phones have no hover tooltip.
let hintTimer, hintToken;
function toolHint(button, text) {
  const hint = $('#tool-hint'), token = hintToken = Symbol(); clearTimeout(hintTimer); const appearing = hint.hidden;
  hint.textContent = text; hint.style.top = button.offsetTop + button.offsetHeight / 2 + 'px'; hint.hidden = false;
  // The hint is centred with translate(0, -50%), so its slide keeps that -50%.
  if (appearing) animate(hint, [{ opacity: 0, translate: '6px -50%' }, { opacity: 1, translate: '0 -50%' }], duration.standard); else animate(hint, [{ opacity: .4 }, { opacity: 1 }], duration.quick);
  hintTimer = setTimeout(() => animate(hint, [{ opacity: 1, translate: '0 -50%' }, { opacity: 0, translate: '4px -50%' }], { duration: duration.quick, easing: easing.in }).then(() => { if (hintToken === token) hint.hidden = true; }), 1200);
}
$('#snow-button').addEventListener('click', event => { snow = !snow; storage.set('snow', snow); applyAtmosphere(); toolHint(event.currentTarget, snow ? '飘雪 开' : '飘雪 关'); });
$('#lights-button').addEventListener('click', event => { lights = !lights; storage.set('lights', lights); applyAtmosphere(); toolHint(event.currentTarget, lights ? '彩灯 开' : '彩灯 关'); });
function applyAppearance() {
  document.body.dataset.appearance = appearance; $('#appearance-button').setAttribute('aria-pressed', String(appearance === 'light'));
  scene3d?.setAppearance?.(appearance); document.querySelector('meta[name="theme-color"]').content = appearance === 'light' ? '#eaf2f0' : '#101e2c'; storage.set('appearance', appearance);
  snowfall.setAppearance(appearance);
}
$('#appearance-button').addEventListener('click', event => { appearance = appearance === 'light' ? 'dark' : 'light'; viewTransition(applyAppearance); toolHint(event.currentTarget, appearance === 'light' ? '白天' : '夜晚'); });
function playNote(midi, length = .35) {
  if (!audioContext || audioContext.state !== 'running') return; const start = audioContext.currentTime, oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
  oscillator.type = 'sine'; oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12); gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(.045, start + .02); gain.gain.exponentialRampToValueAtTime(.001, start + length);
  oscillator.connect(gain); gain.connect(audioContext.destination); oscillator.start(start); oscillator.stop(start + length + .03); oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
}
const melody = [76,76,76,0,76,76,76,0,76,79,72,74,76,0,0,0,77,77,77,77,77,76,76,76,76,74,74,76,74,0,79,0];
async function toggleMusic() {
  const desired = musicOn = !musicOn, token = ++musicGeneration;
  clearInterval(musicTimer); musicTimer = null;
  const renderMusic = () => { $('#music-button').setAttribute('aria-pressed', String(musicOn)); };
  renderMusic(); if (desired) pop($('#music-button .icon'));
  try {
    if (!desired) { await audioContext?.suspend(); return; }
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)(); await audioContext.resume();
    if (token !== musicGeneration) return;
    musicTimer = setInterval(() => { if (document.hidden) return; const midi = melody[melodyIndex++ % melody.length]; if (midi) playNote(midi); }, 370); playNote(76);
  } catch {
    if (token === musicGeneration) { musicOn = false; renderMusic(); toast('音乐暂时无法播放，请再点一次'); }
  }
}
$('#music-button').addEventListener('click', event => { toggleMusic(); toolHint(event.currentTarget, musicOn ? '音乐 开' : '音乐 关'); });
document.addEventListener('visibilitychange', () => { if (musicOn) { if (document.hidden) audioContext?.suspend(); else audioContext?.resume().catch(() => {}); } });
// Playful layer: every character on the stage has its own little personality.
let bubbleTimer, bubbleToken, starTaps = 0, starTapTimer, idleTimer, sleeping = false, edgeJokeAt = 0, lastLine = '';
const pick = lines => { const choices = lines.filter(line => line !== lastLine); lastLine = choices[Math.floor(Math.random() * choices.length)] || lines[0]; return lastLine; };
function restartClass(element, cls, duration) {
  element.classList.remove(cls); void element.offsetWidth; element.classList.add(cls);
  clearTimeout(element[cls]); element[cls] = setTimeout(() => element.classList.remove(cls), duration);
}
function daysToChristmas() {
  const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let target = new Date(now.getFullYear(), 11, 25); if (today > target) target = new Date(now.getFullYear() + 1, 11, 25);
  return Math.round((target - today) / 86400000);
}
// Speech bubbles grow from their tail. A new line at the same spot just changes the words; at a new spot the
// old bubble leaves first, then the new one arrives where it belongs.
function speak(el, text, point, life, session) {
  const left = Math.min(86, Math.max(14, point.x)), top = Math.max(8, point.y);
  const same = !el.hidden && Math.hypot(parseFloat(el.style.left) - left, parseFloat(el.style.top) - top) < 3;
  const show = () => {
    if (session.token !== session.current()) return;
    el.textContent = text; el.style.left = left + '%'; el.style.top = top + '%'; el.hidden = false;
    if (same) animate(el, [{ opacity: .4 }, { opacity: 1 }], duration.quick);
    else animate(el, [{ opacity: 0, scale: '.85' }, { opacity: 1, scale: '1' }], { duration: duration.standard, easing: easing.spring });
  };
  if (!el.hidden && !same) exit(el, {}, { duration: duration.tap }).then(show); else show();
  return setTimeout(async () => { if (session.token !== session.current()) return; await exit(el, { scale: '.92' }); if (session.token === session.current()) el.hidden = true; }, life);
}
function mascotSay(text) {
  const point = at('naiwa'); if (!point) return;
  clearTimeout(speechTimer); const token = speechToken = Symbol();
  speechTimer = speak($('#mascot-speech'), text, point, 2800, { token, current: () => speechToken });
}
// A bubble that floats above any character, in percent of the stage.
function bubble(text, point) {
  if (!point) return; clearTimeout(bubbleTimer); const token = bubbleToken = Symbol();
  bubbleTimer = speak($('#scene-bubble'), text, point, 2600, { token, current: () => bubbleToken });
}
const at = name => scene3d?.screenOf(name);
function elementPoint(element) { const box = stage.getBoundingClientRect(), r = element.getBoundingClientRect(); return { x: (r.left + r.width / 2 - box.left) / box.width * 100, y: (r.top - box.top) / box.height * 100 }; }
function mascotLines() {
  const days = daysToChristmas(), hour = new Date().getHours();
  const lines = ['圣诞快乐，抱一个！', '今天也要吃饱饱！', '你的心意，奶蛙收到啦。', '别推我，我在扶树！', '我数过了，树上有 155 颗灯。'];
  if (days === 0) lines.push('圣诞快乐！！今天全世界都是奶油味的！'); else if (days <= 40) lines.push(`离圣诞还有 ${days} 天，先挂着！`);
  if (hour < 5) lines.push('这么晚还在挂心意，TA 一定很重要吧。');
  if (state.ornaments.length >= 60) lines.push('树要被你们挂弯啦！');
  return lines;
}
function wake() {
  const was = sleeping; sleeping = false; stage.classList.remove('is-sleeping'); scene3d?.sleep('naiwa', false); clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if ($('dialog[open]') || reducedMotion.matches || document.hidden || !scene3d) return wake();
    sleeping = true; stage.classList.add('is-sleeping'); scene3d.sleep('naiwa', true);
    const point = at('naiwa'), z = $('.sleep-z'); if (point) { z.style.left = point.x + 4 + '%'; z.style.top = point.y + 4 + '%'; }
  }, 45000);
  return was;
}
for (const type of ['pointerdown', 'keydown', 'wheel']) addEventListener(type, event => { if (sleeping && event.target.closest?.('#mascot')) return; if (sleeping || type !== 'wheel') wake(); }, { passive: true });
// The invisible anchor buttons sit over the standees for keyboard users; pointer clicks go to whatever is really under the pointer.
// Every standee on the snow has one, so the keyboard can play with all of them, not only 奶蛙 and 奶狗.
for (const [id, fallback] of [['#mascot', 'naiwa'], ['#mascot-dog', 'dog'], ['#anchor-cat', 'cat'], ['#anchor-mouse', 'mouse'], ['#anchor-chick', 'chick'], ['#anchor-egg', 'egg'], ['#anchor-star', 'star'], ['#anchor-cloud', 'cloud'], ['#anchor-pudding', 'pudding'], ['#anchor-penguin', 'penguin']]) $(id).addEventListener('click', event => playCreature((event.detail && scene3d?.hit(event.clientX, event.clientY)) || fallback));
const creatureLines = {
  penguin: ['啾！别挠我痒痒', '刹不住车啦——', '我是奶泡做的，别对着我吹气', '围巾是奶蛙织的，好看吧'],
  cloud: ['下点亮晶晶给你～', '我是奶盖，不是棉花糖！', '阿嚏——是奶茶味的雪', '嘘，我在给树打光'],
  pudding: ['被你发现啦！', '又被抓到了……再抓一次我就认输', '认输认输！送你一场流星雨', '布丁会抖，但不会怕！', '明天再来抓我～'],
  dog: ['汪！差一点就咬到尾巴了！', '尾巴是谁的？我要抓住它！', '汪汪……世界在转……'],
  cat: ['喵……别吵，我在晒灯', '我是奶猫，不是奶黄包', '再摸就要收费了，一条小鱼干'],
  mouse: ['吱！钻雪里躲一下', '吱吱，我只是来偷块棉花糖', '看不见我看不见我'],
  chick: ['咯咯哒！', '咯咯哒——奶蛋是我下的吗？', '我站得高，看得见礼物里装的啥'],
  egg: ['别推，我会滚！', '我是奶蛋，不是汤圆', '晃晕了……蛋黄都要匀了'],
};
// Each poke turns 奶蛙 around into another pose, with a line to match it.
const poseLines = { east: '来，抱一个！', south: '哈哈哈，笑弯了腰', west: '握个手吧～', north: '笑到停不下来' };
function playCreature(name) {
  if (!scene3d) return;
  wake();
  if (name === 'naiwa') {
    const pose = scene3d.poke('naiwa'); if (typeof pose !== 'string') return;
    setTimeout(() => mascotSay(poseLines[pose]), 250);
    return;
  }
  if (name === 'star') {
    starTaps++; clearTimeout(starTapTimer); starTapTimer = setTimeout(() => { starTaps = 0; }, 1800);
    if (scene3d.partying) { scene3d.poke('star'); bubble('派对还没结束呢！', at('star')); return; }
    if (starTaps >= 3) {
      starTaps = 0; scene3d.party(9); restartClass(document.body, 'is-party', 9000);
      bubble('派对模式，启动！', at('star')); setTimeout(() => mascotSay('哇！是谁把星星惹毛了！'), 900); return;
    }
    scene3d.poke('star'); bubble(starTaps === 1 ? '哎呀，好痒……' : '别、别戳了！再戳我就要——', at('star')); return;
  }
  if (name === 'pudding') {
    const point = at('pudding'), hits = scene3d.poke('pudding'); if (typeof hits !== 'number') return;
    const lines = creatureLines.pudding;
    bubble(hits <= 3 ? lines[hits - 1] : pick(lines.slice(3)), point);
    if (hits === 3) setTimeout(() => { scene3d.meteorShower(7); mascotSay('快许愿！流星雨！'); }, 700);
    return;
  }
  if (!scene3d.poke(name)) return;
  const point = at(name);
  if (name === 'cat' && !lights) { bubble('关灯了？正好睡觉，喵', point); return; }
  bubble(pick(creatureLines[name]), point);
}
stage.addEventListener('click', event => {
  if (placement || Date.now() < suppressClickUntil || event.target.closest('button') || !scene3d) return;
  const name = scene3d.hit(event.clientX, event.clientY); if (name) { wake(); playCreature(name); }
});
stage.addEventListener('pointermove', event => {
  if (!finePointer || !scene3d || drag) return;
  stage.classList.toggle('is-over-friend', Boolean(scene3d.hit(event.clientX, event.clientY)));
});
// The tree only turns so far: its back was never decorated.
function edgeJoke() { if (Date.now() - edgeJokeAt < 25000) return; edgeJokeAt = Date.now(); mascotSay('转到头啦，往回转转～'); }
document.addEventListener('pointermove', () => { if (drag?.kind === 'orbit' && drag.moved && Math.abs(scene3d?.angle ?? 0) >= .599) edgeJoke(); });
for (const id of ['#view-left', '#view-right']) $(id).addEventListener('click', () => { if (Math.abs(scene3d?.angle ?? 0) >= .55) edgeJoke(); });
wake();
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
          if (!/^naiwa-christmas-(draft|name):/.test(fullKey)) continue;
          const oldKey = fullKey.slice('naiwa-christmas-'.length), marker = ':' + previous.viewerKey, at = oldKey.indexOf(marker);
          if (at < 0 || !['', ':'].includes(oldKey.slice(at + marker.length, at + marker.length + 1))) continue;
          const newKey = oldKey.slice(0, at) + ':' + next.viewerKey + oldKey.slice(at + marker.length), oldValue = storage.get(oldKey, null), savedValue = storage.get(newKey, null);
          if (oldValue && (!savedValue || oldValue.at > savedValue.at)) storage.set(newKey, oldValue);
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
    placement = null; stage.classList.remove('is-placing'); document.body.classList.remove('is-adjusting'); $('#adjust-tray').hidden = true; $('#adjust-tray').inert = true;
    nickname = storage.get(`name:${treeId}:${next.viewerKey}`, null) || storage.get('signature', '') || (next.user?.name && next.user.name !== '圣诞小伙伴' ? next.user.name : '');
  },
  onAuthStart: () => { events?.close(); connectionEpoch++; connecting = false; clearTimeout(connectTimer); },
  onAuthenticated: restartConnection,
  onSettled: success => { if (success === false) queuedNavigation = null; continueNavigation(); },
});
if (landing) document.body.dataset.landing = 'true';
// If the 3D tree is slow to arrive, the illustration shows first and later crossfades into it; never a blank stage.
const artTimer = setTimeout(() => stage.classList.add('show-art'), 1200);
stage.addEventListener('scene-ready', () => clearTimeout(artTimer), { once: true });
let booted = false;
const settleBoot = () => { if (booted) return; booted = true; requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('is-booting'))); };
setTimeout(settleBoot, 1500);
layout(); setTheme(landing ? storage.get('preview-theme', 'forest') : document.body.dataset.theme || 'forest'); applyAppearance(); applyAtmosphere(); renderTree(); renderMessages(); personal.render();
async function boot() {
  try { const session = await personal.load(); if (landing && session.treeId) return navigate(personal.treeURL(session.treeId), true); await connect(); }
  catch { updateConnection('正在重新连接…', true); connectTimer = setTimeout(boot, 3000); }
}
boot();
import('./scene3d.js').then(({ createTreeScene }) => {
  scene3d = createTreeScene(stage); scene3d.bindAnchor('naiwa', $('#mascot')); scene3d.bindAnchor('dog', $('#mascot-dog')); for (const name of ['cat', 'mouse', 'chick', 'egg', 'star', 'cloud', 'pudding', 'penguin']) scene3d.bindAnchor(name, $('#anchor-' + name)); scene3d.setTheme(document.body.dataset.theme); scene3d.setAppearance?.(appearance); applyAtmosphere(); scene3d.sync([...starters, ...state.ornaments]);
  swapText($('#stage-tip'), stageTip());
  if (!storage.get('friends-hint', false)) setTimeout(() => { if (!$('dialog[open]')) { mascotSay('雪地上的我们都能戳哦～'); storage.set('friends-hint', true); } }, 5200);
  reducedMotion.addEventListener('change', applyAtmosphere);
}).catch(error => { console.warn('3D 场景暂不可用，已使用插画模式。', error.message); clearTimeout(artTimer); stage.classList.add('no-3d'); $('.view-controls').hidden = true; });
