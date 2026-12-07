import { TYPES, COLORS, treePoint, BASE_PATH } from './shared.js';
import { icon, ornamentArt, treeArt } from './art.js';
import { reducedMotion, timing, animate, openDialog, closeDialog, bindDialogs, pulse, dialogSession } from './motion.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const stage = $('#tree-stage'), mobile = matchMedia('(max-width: 900px)');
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
let nickname = storage.get('name', ''), snow = storage.get('snow', !reducedMotion.matches), lights = storage.get('lights', true);
let appearance = storage.get('appearance', 'dark');
let events, connectTimer, connecting = false, pageHidden = false;
let audioContext, musicTimer, musicOn = false, melodyIndex = 0, musicGeneration = 0;
let undoStack = storage.get('undo', []).filter(entry => entry.at > Date.now() - 86400000), undoBusy = false;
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
  if (!Number.isInteger(next.revision) || next.revision <= state.revision) return;
  state = { revision: next.revision, ornaments: next.ornaments }; ready = true;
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
  let success = false;
  try {
    const response = await fetch(BASE_PATH + 'api/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: AbortSignal.timeout(15000) });
    const result = await response.json(); if (!response.ok) throw new Error(result.error || '没有保存成功，请再试一次');
    acceptState(result); success = true; return result;
  } catch (error) {
    const message = ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name) ? '连接中断，点重试继续保存' : error.message;
    updateConnection('暂未保存，请重试', true); throw new Error(message);
  } finally { pending--; if (success && !pending) saved(); }
}
async function connect() {
  if (connecting || pageHidden) return; connecting = true; clearTimeout(connectTimer);
  try {
    const response = await fetch(BASE_PATH + 'api/tree', { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(); acceptState(await response.json()); updateConnection();
    events?.close(); events = new EventSource(BASE_PATH + 'api/events');
    events.addEventListener('tree', event => { try { acceptState(JSON.parse(event.data)); } catch {} });
    events.onopen = () => { if (!pending) updateConnection(); };
    events.onerror = () => { if (!pageHidden) updateConnection('正在重新连接…', true); };
  } catch { updateConnection('正在重新连接…', true); connectTimer = setTimeout(connect, 3000); }
  finally { connecting = false; }
}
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
      el.addEventListener('pointerdown', event => { if (getItem(item.id)?.mine) startDrag(event, { kind: 'move', id: item.id }); });
      el.addEventListener('keydown', event => {
        const current = getItem(item.id); if (!current?.mine || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) || event.altKey || event.metaKey || event.ctrlKey) return;
        event.preventDefault(); const step = event.shiftKey ? 4 : 1.5;
        queueEdit(item.id, treePoint(current.x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0), current.y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0)));
      });
      container.append(el);
    }
    const signature = `${item.type}:${item.color}:${Boolean(item.message)}`;
    if (el.dataset.art !== signature) { el.innerHTML = `<span class="ornament-visual">${ornamentArt(item.type, item.color)}</span>${item.message ? `<span class="note-dot">${icon('mail')}</span>` : ''}`; el.dataset.art = signature; }
    el.dataset.type = item.type; el.dataset.mine = String(item.mine); el.style.setProperty('--size', item.size); el.style.setProperty('--rotation', item.rotation + 'deg');
    if (!stage.classList.contains('has-3d')) { el.style.left = item.x + '%'; el.style.top = item.y + '%'; }
    el.setAttribute('aria-label', `${item.name}的${TYPES[item.type].name}${item.message ? '：' + item.message : ''}${item.mine ? '，你的挂件' : ''}`);
  }
  scene3d?.sync([...starters, ...state.ornaments]);
  for (const [id, patch] of previews) scene3d?.preview(id, patch);
}
function rememberUndo(label, data) { undoStack.push({ label, data, at: Date.now() }); undoStack = undoStack.slice(-20); syncUndo(); }
function syncUndo() { storage.set('undo', undoStack); $('#undo-last').hidden = !undoStack.length; $('#undo-last').disabled = undoBusy; }
async function undo() {
  if (undoBusy || !undoStack.length) return; undoBusy = true; syncUndo(); const entry = undoStack.at(-1);
  try { await action(entry.data); undoStack = undoStack.filter(item => item !== entry); toast('已撤回' + entry.label); }
  catch (error) { toast(error.message, '重试', undo); }
  finally { undoBusy = false; syncUndo(); }
}
$('#undo-last').addEventListener('click', undo);
function preview(id, patch) {
  const item = rawItem(id); if (!item) return;
  previews.set(id, { ...previews.get(id), ...patch }); scene3d?.preview(id, previews.get(id));
  const el = $(`[data-ornament-id="${id}"]`), value = getItem(id);
  if (el) { el.style.setProperty('--size', value.size); el.style.setProperty('--rotation', value.rotation + 'deg'); if (!stage.classList.contains('has-3d')) { el.style.left = value.x + '%'; el.style.top = value.y + '%'; } }
}
function queueEdit(id, patch) {
  if (!rawItem(id)?.mine) return;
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
    editJobs.delete(id); previews.delete(id); scene3d?.preview(id, null); renderTree(); $('#adjust-status').textContent = '已保存';
  } catch (error) {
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
  try { await action({ action: 'heart', id, liked: desired }); job.running = false; if (job.desired !== desired) return sendHeart(id); heartJobs.delete(id); updateHearts(id); }
  catch (error) {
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
  if (button?.disabled) return; if (button) button.disabled = true;
  if (button) { button.dataset.busy = 'true'; button.querySelector('.item-name').textContent = '正在挂好…'; }
  const workshopSession = dialogSession($('#workshop-dialog'));
  try {
    const result = await action(payload);
    if (mobile.matches && dialogSession($('#workshop-dialog')) === workshopSession) await closeDialog($('#workshop-dialog'));
    const id = result.receipt.id; rememberUndo('挂上', { action: 'remove', id }); highlight(id);
    toast('挂好啦，点它也能写祝福', '撤回', undo);
  } catch (error) { toast(error.message, '重试', () => addDecoration(payload, button)); }
  finally { if (button) { delete button.dataset.busy; button.querySelector('.item-name').textContent = TYPES[payload.type].name; } syncAvailability(); }
}
function capacity() { return state.ornaments.filter(item => item.mine).length >= 30 ? 'mine' : state.ornaments.length >= 160 ? 'all' : null; }
function syncAvailability() {
  const limit = capacity(), label = limit === 'mine' ? '我的挂件' : limit ? '读祝福' : '写祝福';
  $('.section-hint').textContent = limit === 'mine' ? '你已挂了30份可爱，可以在「我的挂件」里调整。' : limit ? '这棵树挂满了，点树上的挂件读祝福。' : '点一个，奶蛙帮你挂到空位。';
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
  if (!getItem(id)?.mine) return; await closeDialog($('#detail-dialog')); placement = { id }; stage.classList.add('is-placing'); document.body.classList.add('is-adjusting');
  adjustVersion++; $('#adjust-tray').inert = false; $('#adjust-tray').hidden = false; $('#adjust-status').textContent = ''; $('#cancel-placement').hidden = false; $('#stage-tip').textContent = '拖动挂件，或点树枝换位置';
  $('#mobile-primary').innerHTML = icon('check') + '<span>完成调整</span>'; syncAdjust(); smoothScroll(stage); stage.focus({ preventScroll: true }); highlight(id);
  void animate($('#adjust-tray'), [{ opacity: 0, translate: '0 12px' }, { opacity: 1, translate: '0 0' }]);
}
function finishAdjust() {
  if (placement) { const job = editJobs.get(placement.id); if (job) { clearTimeout(job.timer); flushEdit(placement.id); } }
  placement = null; stage.classList.remove('is-placing'); document.body.classList.remove('is-adjusting'); $('#placement-preview').hidden = true; $('#cancel-placement').hidden = true;
  const version = ++adjustVersion, tray = $('#adjust-tray'); tray.inert = true;
  if (!tray.hidden) animate(tray, [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 10px' }], timing.quick).then(() => { if (version === adjustVersion) tray.hidden = true; });
  $('#stage-tip').textContent = '点一颗挂件，拆开一份心意'; $('#mobile-primary').innerHTML = icon('mail') + '<span>写祝福</span>';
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
  if (event.button !== 0 || !ready || drag) return;
  drag = { ...data, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, startAngle: scene3d?.angle || 0, moved: false, source: event.currentTarget, previous: data.id ? { ...getItem(data.id) } : null };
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
  if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 7) return;
  drag.moved = true;
  if (drag.kind === 'orbit') { scene3d.angle = drag.startAngle + (event.clientX - drag.startX) / 280; return; }
  const point = dragPoint(event, drag); drag.point = point;
  if (drag.kind === 'move') { if (point) preview(drag.id, point); return; }
  if (!ghost) { ghost = document.createElement('div'); ghost.className = 'drag-ghost'; ghost.innerHTML = ornamentArt(drag.type, color); document.body.append(ghost); }
  ghost.style.left = event.clientX + 'px'; ghost.style.top = event.clientY + 'px';
});
function finishDrag(event, cancelled = false) {
  if (!drag || event.pointerId !== drag.pointerId) return; const current = drag; drag = null;
  if (current.source.hasPointerCapture(event.pointerId)) current.source.releasePointerCapture(event.pointerId);
  ghost?.remove(); ghost = null; if (!current.moved) return;
  suppressClickUntil = Date.now() + 350; if (current.kind === 'orbit') return;
  const point = !cancelled && dragPoint(event, current);
  if (current.kind === 'move') {
    if (point) { queueEdit(current.id, point); syncAdjust(); }
    else { if (current.priorPreview) previews.set(current.id, current.priorPreview); else previews.delete(current.id); scene3d?.preview(current.id, null); renderTree(); }
  } else if (point) addDecoration(addPayload(current.type, point));
}
document.addEventListener('pointerup', event => finishDrag(event)); document.addEventListener('pointercancel', event => finishDrag(event, true));
stage.addEventListener('pointerdown', event => { if (scene3d && !placement && !event.target.closest('button')) startDrag(event, { kind: 'orbit' }); });
$('#view-left').addEventListener('click', () => scene3d?.turnBy(-.2)); $('#view-right').addEventListener('click', () => scene3d?.turnBy(.2));

const draftKey = () => 'draft-' + (editing || 'new');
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
    nickname = name; storage.set('name', name); storage.set(key, null);
    if (editId) rememberUndo('修改', { action: 'edit', id, name: previous.name, message: previous.message }); else rememberUndo('祝福', { action: 'remove', id });
    const sameWindow = token === composeToken && dialogSession($('#compose-dialog')) === windowSession;
    if (sameWindow) { await closeDialog($('#compose-dialog')); editing = null; }
    renderMessages(sameWindow); highlight(id); toast(editId ? '祝福已更新' : '祝福挂好啦', '撤回', undo);
  } catch (error) { if (token === composeToken) $('#form-error').textContent = error.message; if (!$('#compose-dialog').open) toast('祝福未保存，草稿还在', '继续写', () => openCompose(editId ? getItem(editId) : null)); }
  finally { submitting = false; $('#submit-wish').disabled = false; $('#wish-name').readOnly = false; $('#wish-message').readOnly = false; $('#submit-wish').innerHTML = icon(editId ? 'check' : 'plus') + `<span>${editId ? '保存修改' : '挂上祝福'}</span>`; }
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
  $('#owner-controls').hidden = !item.mine;
}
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
    if (!rawItem(id)) removed();
    else { if (activeDetail === id) $('#detail-error').textContent = error.message; toast(error.message, '重试', () => removeOrnament(id)); }
  } finally { removing.delete(id); button.disabled = false; }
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
  renderPalette();
}
mobile.addEventListener('change', layout);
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
  scene3d?.setTheme(theme); $$('[data-theme-choice]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.themeChoice === theme))); storage.set('theme', theme);
}
$$('[data-theme-choice]').forEach(button => button.addEventListener('click', () => setTheme(button.dataset.themeChoice)));
function applyAtmosphere() {
  document.body.classList.toggle('snow-paused', !snow); document.body.classList.toggle('lights-off', !lights);
  $('#snow-button').setAttribute('aria-pressed', String(snow)); $('#lights-button').setAttribute('aria-pressed', String(lights)); scene3d?.setAtmosphere(snow && !document.querySelector('dialog[open]'), lights);
}
document.addEventListener('tree-dialog-change', applyAtmosphere);
$('#snow-button').addEventListener('click', () => { snow = !snow; storage.set('snow', snow); applyAtmosphere(); });
$('#lights-button').addEventListener('click', () => { lights = !lights; storage.set('lights', lights); applyAtmosphere(); });
function applyAppearance() {
  document.body.dataset.appearance = appearance; $('#appearance-button').setAttribute('aria-pressed', String(appearance === 'light'));
  $('#appearance-button').lastElementChild.textContent = appearance === 'light' ? '夜间' : '日间'; $('#appearance-button').setAttribute('aria-label', '切换到' + (appearance === 'light' ? '夜间' : '日间'));
  scene3d?.setAppearance?.(appearance); document.querySelector('meta[name="theme-color"]').content = appearance === 'light' ? '#eaf2f0' : '#101e2c'; storage.set('appearance', appearance);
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
let shareUrl = new URL(BASE_PATH, location.origin).href;
const shareReady = fetch(BASE_PATH + 'api/share', { signal: AbortSignal.timeout(5000) }).then(response => response.ok ? response.json() : null).then(data => { if (data?.url) shareUrl = data.url; }).catch(() => {});
$('#share-button').addEventListener('click', async () => {
  await shareReady;
  if (mobile.matches && navigator.share) { try { await navigator.share({ title: '奶蛙的圣诞树', text: '把想说的话，挂在星光里。', url: shareUrl }); return; } catch (error) { if (error.name === 'AbortError') return; } }
  $('#share-url').value = shareUrl; $('#share-status').textContent = ''; $('#copy-link').textContent = '复制邀请链接';
  const privateAddress = /^https?:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(shareUrl);
  $('#share-description').textContent = privateAddress ? '把地址发给同一 Wi-Fi 的朋友，一起装饰这棵树。' : '把地址发给朋友，一起装饰同一棵树。'; openDialog($('#share-dialog'));
});
$('#copy-link').addEventListener('click', async () => {
  try { if (navigator.clipboard) await navigator.clipboard.writeText(shareUrl); else { $('#share-url').focus(); $('#share-url').select(); if (!document.execCommand('copy')) throw new Error(); } $('#share-status').textContent = '链接已复制'; $('#copy-link').textContent = '已复制，再复制一次'; }
  catch { $('#share-url').focus(); $('#share-url').select(); $('#share-status').textContent = '长按地址或按 Ctrl / Command + C 复制。'; }
});
layout(); setTheme(storage.get('theme', 'forest')); applyAppearance(); applyAtmosphere(); syncUndo(); renderTree(); renderMessages(); connect();
import('./scene3d.js').then(({ createTreeScene }) => {
  scene3d = createTreeScene(stage); scene3d.setTheme(document.body.dataset.theme); scene3d.setAppearance?.(appearance); applyAtmosphere(); scene3d.sync([...starters, ...state.ornaments]);
  reducedMotion.addEventListener('change', applyAtmosphere);
}).catch(error => { console.warn('3D 场景暂不可用，已使用插画模式。', error.message); $('.view-controls').hidden = true; });
