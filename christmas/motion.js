export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
// One motion language for the whole page; the same values live as CSS custom properties in styles.css :root.
// tap: press and hover in. quick: every exit and small swaps. standard: enters. settle: big surfaces and moves.
export const duration = Object.freeze({ tap: 90, quick: 140, standard: 240, settle: 360 });
export const easing = Object.freeze({
  out: 'cubic-bezier(.22,1,.36,1)', // enter, move, settle: starts fast, lands softly
  in: 'cubic-bezier(.4,0,1,1)', // exit only: accelerates away
  inOut: 'cubic-bezier(.65,0,.35,1)', // whole-surface crossfades
  spring: 'linear(0,.062,.205,.379,.551,.702,.824,.915,.978,1.017,1.038,1.045,1.045,1.039,1.032,1.024,1.016,1.01,1.005,1.002,1)', // ~4% overshoot
});
export const timing = Object.freeze({ ...duration, easing: easing.out });

// element -> [{ props, animation }]. A new animation replaces only the ones that move the same properties,
// and starts from wherever those properties are right now, so an interrupted animation continues instead of jumping.
const running = new WeakMap();
const propsOf = keyframes => new Set(keyframes.flatMap(Object.keys).filter(key => !['offset', 'easing', 'composite'].includes(key)));
export function animate(element, keyframes, options = duration.standard) {
  if (!element) return Promise.resolve();
  const settings = typeof options === 'number' ? { duration: options } : { ...options };
  let frames = keyframes.map(frame => ({ ...frame }));
  const props = propsOf(frames), list = running.get(element) || [];
  const overlapping = list.filter(entry => [...entry.props].some(prop => props.has(prop)));
  if (overlapping.length && frames.length > 1 && settings.continue !== false) {
    const style = getComputedStyle(element);
    for (const prop of props) if (prop in frames[0] && overlapping.some(entry => entry.props.has(prop))) frames[0][prop] = style[prop];
  }
  for (const entry of overlapping) entry.animation.cancel();
  const rest = list.filter(entry => !overlapping.includes(entry));
  if (reducedMotion.matches) {
    // Reduce Motion keeps the dissolve that explains what happened, and drops travel and scale.
    if (!props.has('opacity')) { running.set(element, rest); return Promise.resolve(); }
    frames = frames.map(frame => ({ opacity: frame.opacity ?? 1, ...(frame.offset != null && { offset: frame.offset }) }));
    settings.duration = Math.min(settings.duration ?? duration.quick, duration.quick); settings.easing = 'linear';
  }
  const animation = element.animate(frames, { duration: settings.duration ?? duration.standard, easing: settings.easing ?? easing.out, delay: settings.delay ?? 0, ...(settings.pseudoElement && { pseudoElement: settings.pseudoElement }) });
  const entry = { props: propsOf(frames), animation }; rest.push(entry); running.set(element, rest);
  return animation.finished.catch(() => {}).then(() => { const now = running.get(element); if (now) running.set(element, now.filter(item => item !== entry)); });
}
const resting = { translate: '0 0', scale: '1', rotate: '0deg', transform: 'none', filter: 'none' };
const restOf = from => Object.fromEntries(Object.keys(from).map(key => [key, resting[key] ?? '']));
// Things arriving decelerate in from where they come from; things leaving accelerate away, faster.
export const enter = (element, from = {}, options = {}) => animate(element, [{ opacity: 0, ...from }, { opacity: 1, ...restOf(from) }], { duration: duration.standard, easing: easing.out, ...options });
export const exit = (element, to = {}, options = {}) => animate(element, [{ opacity: 1, ...restOf(to) }, { opacity: 0, ...to }], { duration: duration.quick, easing: easing.in, ...options });
// A press that worked: the thing itself swells once and settles.
export function pop(element, amount = 1.18) {
  return animate(element, [{ scale: '1', easing: easing.out }, { scale: String(amount), offset: .35, easing: easing.inOut }, { scale: '1' }], { duration: duration.standard, easing: 'linear', continue: false });
}
export const pulse = pop;
// Numbers roll: the new value slides in from below when it grows, from above when it shrinks.
export function rollNumber(element, value) {
  if (!element) return; const next = String(value), previous = element.textContent; if (previous === next) return;
  element.textContent = next; if (!previous || !element.getClientRects().length) return;
  const direction = Number(next) < Number(previous) ? -1 : 1;
  animate(element, [{ opacity: 0, translate: `0 ${direction * .45}em` }, { opacity: 1, translate: '0 0' }], duration.standard);
}
// New words fade in where the old ones were (button labels, status lines), instead of snapping.
export function swapText(element, text, { html = false } = {}) {
  if (!element) return; if ((html ? element.innerHTML : element.textContent) === text) return;
  if (html) element.innerHTML = text; else element.textContent = text;
  if (element.getClientRects().length) animate(element, [{ opacity: .25 }, { opacity: 1 }], duration.quick);
}
const morphTokens = new WeakMap();
// A container whose content changes height glides to its new height instead of jumping.
export function morphHeight(element, mutate) {
  if (!element || !element.getClientRects().length) { mutate(); return; }
  // Start from the height on screen now (even mid-glide), but measure the target without any glide applied.
  const from = element.offsetHeight;
  cancelProp(element, 'height');
  mutate(); const to = element.offsetHeight;
  if (reducedMotion.matches || Math.abs(to - from) < 2) return;
  // Only the latest glide may tidy up afterwards; an interrupted one must not undo the one that replaced it.
  const token = Symbol(); morphTokens.set(element, token); element.style.overflow = 'clip';
  animate(element, [{ height: from + 'px' }, { height: to + 'px' }], { duration: duration.settle, continue: false }).then(() => { if (morphTokens.get(element) === token) element.style.overflow = ''; });
}
// "Not like that": the control that refused shakes once, like a head shake.
export const shake = element => animate(element, [{ translate: '0 0' }, { translate: '-6px 0' }, { translate: '5px 0' }, { translate: '-3px 0' }, { translate: '0 0' }], { duration: duration.settle, continue: false });
// Lists: items already there slide to their new place, new ones fade up, so nothing teleports.
const cancelProp = (element, prop) => { for (const entry of running.get(element) || []) if (entry.props.has(prop)) entry.animation.cancel(); };
export function flipList(container, mutate) {
  const before = new Map([...container.children].map(element => [element, element.getBoundingClientRect()])); mutate();
  if (reducedMotion.matches || !container.getClientRects().length) return;
  // Measure where each card really sits now (without a slide still in flight), then slide it from where it appeared.
  for (const element of container.children) if (before.has(element)) cancelProp(element, 'translate');
  for (const element of container.children) {
    const was = before.get(element);
    if (!was) { if (element.getClientRects().length) enter(element, { scale: '.97' }); continue; }
    const now = element.getBoundingClientRect(), dx = was.left - now.left, dy = was.top - now.top;
    // The measured offset already includes any slide still in flight, so this one starts exactly where the card is.
    if (Math.abs(dx) + Math.abs(dy) > .5) animate(element, [{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: duration.settle, continue: false });
  }
}
// Whole-surface changes (day/night, flavour) crossfade the page once instead of every colour fading on its own clock.
export function viewTransition(update) {
  if (!document.startViewTransition || document.hidden) { update(); return; }
  document.documentElement.classList.add('vt-surface');
  document.startViewTransition(update).finished.finally(() => document.documentElement.classList.remove('vt-surface'));
}

const dialogTokens = new WeakMap();
export const dialogSession = dialog => dialogTokens.get(dialog);
const isSheet = dialog => dialog.classList.contains('sheet-dialog');
export function openDialog(dialog) {
  dialogTokens.set(dialog, Symbol()); dialog.classList.remove('is-closing');
  if (!dialog.open) dialog.showModal();
  document.body.classList.add('dialog-open');
  document.dispatchEvent(new Event('tree-dialog-change'));
  // Sheets rise from the bottom edge they belong to; paper dialogs settle in from just below.
  const frames = reducedMotion.matches ? [{ opacity: 0 }, { opacity: 1 }]
    : isSheet(dialog) ? [{ transform: 'translateY(100%)' }, { transform: 'none' }]
    : [{ opacity: 0, transform: 'translateY(8px) scale(.97)' }, { opacity: 1, transform: 'none' }];
  return animate(dialog, frames, { duration: isSheet(dialog) ? duration.settle : duration.standard })
    .then(() => { if (dialog.open && !dialog.classList.contains('is-closing')) document.dispatchEvent(new CustomEvent('tree-dialog-opened', { detail: dialog })); });
}
export async function closeDialog(dialog) {
  if (!dialog.open) return;
  const token = Symbol(); dialogTokens.set(dialog, token);
  dialog.classList.add('is-closing'); document.dispatchEvent(new CustomEvent('tree-dialog-closing', { detail: dialog }));
  const frames = reducedMotion.matches ? [{ opacity: 1 }, { opacity: 0 }]
    : isSheet(dialog) ? [{ transform: getComputedStyle(dialog).transform }, { transform: 'translateY(100%)' }] // a pulled sheet leaves from under the finger
    : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(4px) scale(.98)' }];
  dialog.style.transform = '';
  await animate(dialog, frames, { duration: isSheet(dialog) ? duration.standard : duration.quick, easing: easing.in });
  if (dialogTokens.get(dialog) !== token) return;
  dialog.close(); dialog.classList.remove('is-closing'); dialog.style.transform = '';
  if (!document.querySelector('dialog[open]')) document.body.classList.remove('dialog-open');
  document.dispatchEvent(new Event('tree-dialog-change'));
}
// Sheets can be pulled down by their handle: they follow the finger, and either leave or spring back.
function bindSheetDrag(dialog) {
  const grab = dialog.querySelector('.sheet-grabber'); if (!grab) return; let drag = null;
  grab.addEventListener('pointerdown', event => {
    if (event.button !== 0 || dialog.classList.contains('is-closing')) return;
    // Catch the sheet where it is, even mid-rise: stop its animation and continue from that height under the finger.
    const matrix = new DOMMatrixReadOnly(getComputedStyle(dialog).transform), offset = matrix.m42 || 0;
    cancelProp(dialog, 'transform'); dialog.style.transform = offset ? `translateY(${offset}px)` : '';
    drag = { id: event.pointerId, y: event.clientY - offset, height: dialog.offsetHeight, samples: [[event.timeStamp, event.clientY]] }; grab.setPointerCapture(event.pointerId);
  });
  grab.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return; const dy = event.clientY - drag.y;
    dialog.style.transform = `translateY(${dy > 0 ? dy : -10 * (1 - Math.exp(dy / 60))}px)`;
    drag.samples.push([event.timeStamp, event.clientY]); if (drag.samples.length > 5) drag.samples.shift();
  });
  const end = event => {
    if (!drag || event.pointerId !== drag.id) return; const { y, height, samples } = drag; drag = null;
    const dy = Math.max(0, event.clientY - y), velocity = (event.clientY - samples[0][1]) / Math.max(1, event.timeStamp - samples[0][0]);
    if (dy > height * .3 || velocity > .5) { closeDialog(dialog); return; }
    const from = dialog.style.transform; dialog.style.transform = '';
    if (from) animate(dialog, [{ transform: from }, { transform: 'none' }], { duration: duration.standard, easing: easing.spring, continue: false });
  };
  grab.addEventListener('pointerup', end); grab.addEventListener('pointercancel', end);
}
export function bindDialogs() {
  document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => closeDialog(button.closest('dialog'))));
  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(dialog); });
    let backdrop = false;
    const outside = event => { const r = dialog.getBoundingClientRect(); return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom; };
    dialog.addEventListener('pointerdown', event => { backdrop = event.target === dialog && outside(event); });
    dialog.addEventListener('click', event => { if (backdrop && event.target === dialog && outside(event)) closeDialog(dialog); backdrop = false; });
    dialog.addEventListener('close', () => { if (!document.querySelector('dialog[open]')) document.body.classList.remove('dialog-open'); });
    if (isSheet(dialog)) bindSheetDrag(dialog);
  });
  const cssDriven = animation => (globalThis.CSSAnimation && animation instanceof CSSAnimation) || (globalThis.CSSTransition && animation instanceof CSSTransition);
  reducedMotion.addEventListener('change', () => { for (const animation of document.getAnimations()) if (!cssDriven(animation)) animation.finish(); });
}
// Segmented controls: one thumb slides to the chosen option instead of the highlight jumping.
// It follows aria-pressed by itself, so click handlers stay unchanged.
export function bindSegmented(group) {
  const thumb = document.createElement('span'); thumb.className = 'segmented-thumb'; thumb.setAttribute('aria-hidden', 'true');
  group.prepend(thumb); group.classList.add('has-thumb');
  const place = () => {
    const chosen = group.querySelector('button[aria-pressed="true"]');
    if (!chosen || !chosen.offsetWidth) { thumb.style.opacity = '0'; return; }
    thumb.style.opacity = '1'; thumb.style.width = chosen.offsetWidth + 'px'; thumb.style.translate = chosen.offsetLeft + 'px 0';
  };
  place(); requestAnimationFrame(() => requestAnimationFrame(() => group.classList.add('is-ready')));
  new MutationObserver(place).observe(group, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  new ResizeObserver(place).observe(group);
}
