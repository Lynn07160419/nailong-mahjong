export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
export const timing = Object.freeze({ quick: 140, standard: 240, settle: 360, easing: 'cubic-bezier(.22,1,.36,1)' });
const running = new WeakMap();
export function animate(element, keyframes, duration = timing.standard) {
  if (!element) return Promise.resolve();
  running.get(element)?.cancel();
  if (reducedMotion.matches) return Promise.resolve();
  const animation = element.animate(keyframes, { duration, easing: timing.easing });
  running.set(element, animation);
  return animation.finished.catch(() => {}).then(() => { if (running.get(element) === animation) running.delete(element); });
}
const dialogTokens = new WeakMap();
export const dialogSession = dialog => dialogTokens.get(dialog);
export function openDialog(dialog) {
  dialogTokens.set(dialog, Symbol());
  const previous = dialog.open ? getComputedStyle(dialog) : null;
  const from = previous ? { opacity: previous.opacity, transform: previous.transform } : null;
  if (!dialog.open) dialog.showModal();
  document.body.classList.add('dialog-open');
  document.dispatchEvent(new Event('tree-dialog-change'));
  const bottom = dialog.classList.contains('sheet-dialog');
  void animate(dialog, [from || { opacity: 0, transform: bottom ? 'translateY(36px)' : 'translateY(12px) scale(.97)' }, { opacity: 1, transform: 'none' }]);
}
export async function closeDialog(dialog) {
  if (!dialog.open) return;
  const token = Symbol(); dialogTokens.set(dialog, token);
  const style = getComputedStyle(dialog);
  await animate(dialog, [{ opacity: style.opacity, transform: style.transform }, { opacity: 0, transform: dialog.classList.contains('sheet-dialog') ? 'translateY(28px)' : 'translateY(8px) scale(.98)' }], timing.quick);
  if (dialogTokens.get(dialog) !== token) return;
  dialog.close();
  if (!document.querySelector('dialog[open]')) document.body.classList.remove('dialog-open');
  document.dispatchEvent(new Event('tree-dialog-change'));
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
  });
  reducedMotion.addEventListener('change', () => { document.querySelectorAll('body *').forEach(el => running.get(el)?.finish()); });
}
export function pulse(element) {
  void animate(element, [{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: .4 }, { transform: 'scale(1)' }], timing.standard);
}
