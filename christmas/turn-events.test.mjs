import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createTurnGesture } from './turn-gesture.js';

// Run the actual application handlers with a small event/capture fixture. This
// checks input arbitration without a GPU or replacing it with another algorithm.
const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const handlers = source.slice(source.indexOf('function startDrag('), source.indexOf('const draftKey ='));
const ornamentStart = source.indexOf("el.addEventListener('pointerdown', event => {");
const ornamentHandler = source.slice(ornamentStart, source.indexOf("el.addEventListener('keydown'", ornamentStart));
class Target {
  listeners = new Map(); classes = new Set(); captured = new Set();
  constructor(button = false, ornament = false) {
    this.button = button; this.ornament = ornament;
    this.classList = { add: c => this.classes.add(c), remove: c => this.classes.delete(c), contains: c => this.classes.has(c) };
  }
  addEventListener(type, listener, capture = false) { const entries = this.listeners.get(type) || []; entries.push({ listener, capture }); this.listeners.set(type, entries); }
  setPointerCapture(id) { this.captured.add(id); }
  hasPointerCapture(id) { return this.captured.has(id); }
  releasePointerCapture(id) { this.captured.delete(id); }
  closest() { return this.button ? this : null; }
  matches() { return this.ornament; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 390, height: 604 }; }
}
function setup() {
  const document = new Target(), window = new Target(), stage = new Target(), ornament = new Target(true, true), outside = new Target();
  stage.classes.add('has-3d');
  const item = { id: 'own', x: 50, y: 50, canArrange: true };
  const context = vm.createContext({
    document, window, stage, el: ornament, item, createTurnGesture, Date, Math, Set,
    ready: true, drag: null, placement: null, multiTouch: false, touchPointers: new Set(), turnClickPointer: null,
    mobile: { matches: true }, ghost: null, previews: new Map(), suppressClickUntil: 0, edits: [],
    scene3d: { angle: 0, turnBy() {}, project: p => p, preview() {} },
    getItem: () => item, screenPoint: e => ({ x: e.clientX, y: e.clientY }),
    preview() {}, renderTree() {}, syncAdjust() {},
    queueEdit(...args) { context.edits.push(args); },
    $: selector => selector === 'dialog[open]' ? (context.dialogOpen ? {} : null) : new Target(),
  });
  vm.runInContext(handlers + '\n' + ornamentHandler, context);
  function fire(type, overrides = {}, target = ornament) {
    const event = { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: 100, clientY: 200, detail: 1, target,
      preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...overrides };
    const invoke = (node, capture) => {
      event.currentTarget = node;
      for (const entry of node.listeners.get(type) || []) if (entry.capture === capture && !event.stopped) entry.listener(event);
    };
    if (target === window || target === document) { invoke(target, false); return event; }
    invoke(document, true);
    if (target === stage || target === ornament) invoke(stage, true);
    if (target !== stage) invoke(target, false);
    if (target === stage || target === ornament) invoke(stage, false);
    invoke(document, false);
    return event;
  }
  return { context, fire, stage, ornament, document, window, outside };
}

test('触摸轻点挂件不提前捕获，正常点击不会被吞掉', () => {
  const { context: c, fire, stage } = setup();
  fire('pointerdown'); assert.equal(c.drag.kind, 'orbit'); assert.equal(stage.hasPointerCapture(1), false);
  fire('pointerup'); assert.equal(c.drag, null); assert.equal(fire('click').prevented, undefined);
});

test('从自己的挂件横滑转树不写位置，拖后立刻轻点仍有效', () => {
  const { context: c, fire, stage } = setup();
  fire('pointerdown'); fire('pointermove', { clientX: 180 });
  assert.ok(c.scene3d.angle > 0); assert.ok(stage.hasPointerCapture(1));
  fire('pointerup', {}, stage); assert.equal(fire('click', {}, stage).prevented, true);
  assert.equal(c.edits.length, 0);
  fire('pointerdown'); fire('pointerup'); assert.equal(fire('click').prevented, undefined);
});

test('纵向手势不捕获、不转树，也不误开挂件', () => {
  const { context: c, fire, stage } = setup();
  fire('pointerdown'); fire('pointermove', { clientX: 102, clientY: 225 });
  assert.equal(c.drag, null); assert.equal(c.scene3d.angle, 0); assert.equal(stage.hasPointerCapture(1), false);
  assert.equal(fire('click').prevented, true);
});

test('第二指落在树外也取消旋转，全部抬起后才恢复', () => {
  const { context: c, fire, stage, outside } = setup();
  fire('pointerdown'); fire('pointermove', { clientX: 160 }); const angle = c.scene3d.angle;
  fire('pointerdown', { pointerId: 2, isPrimary: false }, outside);
  assert.equal(c.drag, null); assert.equal(stage.hasPointerCapture(1), false);
  fire('pointermove', { clientX: 210 }); assert.equal(c.scene3d.angle, angle);
  fire('pointerup'); assert.equal(c.multiTouch, true);
  fire('pointerup', { pointerId: 2, isPrimary: false }, outside); assert.equal(c.multiTouch, false);
  fire('pointerdown', { pointerId: 3 }); assert.equal(c.drag.kind, 'orbit');
});

test('取消、失去捕获、失焦、后台和弹窗都释放旋转状态', () => {
  for (const reason of ['pointercancel', 'lostpointercapture', 'blur', 'visibilitychange', 'tree-dialog-change']) {
    const { context: c, fire, stage, document, window } = setup();
    fire('pointerdown'); fire('pointermove', { clientX: 160 }); const angle = c.scene3d.angle;
    if (reason === 'visibilitychange') document.hidden = true;
    if (reason === 'tree-dialog-change') c.dialogOpen = true;
    fire(reason, {}, reason === 'blur' ? window : reason === 'pointercancel' || reason === 'lostpointercapture' ? stage : document);
    assert.equal(c.drag, null, reason); assert.equal(stage.hasPointerCapture(1), false, reason);
    assert.equal(stage.classList.contains('is-turning'), false, reason); assert.equal(c.scene3d.angle, angle);
  }
});

test('电脑窄窗口的鼠标仍直接移动挂件；触摸只在调整选中项时移动', () => {
  const mouse = setup(); mouse.fire('pointerdown', { pointerType: 'mouse' }); assert.equal(mouse.context.drag.kind, 'move');
  const touch = setup(); touch.context.placement = { id: 'own' }; touch.fire('pointerdown'); assert.equal(touch.context.drag.kind, 'move');
  const other = setup(); other.context.placement = { id: 'different' }; other.fire('pointerdown'); assert.equal(other.context.drag, null);
});

test('拖动拦截不影响键盘触发的点击', () => {
  const { context: c, fire, stage } = setup();
  fire('pointerdown'); fire('pointermove', { clientX: 160 }); fire('pointerup', {}, stage);
  assert.equal(c.turnClickPointer, 1); assert.equal(fire('click', { detail: 0 }).prevented, undefined);
});
