import test from 'node:test';
import assert from 'node:assert/strict';
import { createTurnGesture } from './turn-gesture.js';

test('轻点和小幅手抖不旋转，斜向未明确前不抢手势', () => {
  const gesture = createTurnGesture(100, 200, 390, true);
  assert.deepEqual(gesture.move(104, 203, .2), { intent: 'pending', angle: .2 });
  assert.deepEqual(gesture.move(110, 210, .2), { intent: 'pending', angle: .2 });
  assert.equal(gesture.move(120, 211, .2).intent, 'turn');
});

test('先纵向滚动后横向移动也不抢回树旋转', () => {
  const gesture = createTurnGesture(100, 200, 390, true);
  assert.deepEqual(gesture.move(103, 218, -.3), { intent: 'scroll', angle: -.3 });
  assert.deepEqual(gesture.move(200, 225, -.3), { intent: 'scroll', angle: -.3 });
});

test('旋转方向锁定后手指上下偏移不会中断跟手', () => {
  const gesture = createTurnGesture(100, 200, 390, true);
  const first = gesture.move(120, 202, 0);
  const next = gesture.move(130, 240, first.angle);
  assert.equal(next.intent, 'turn');
  assert.ok(next.angle > first.angle);
});

test('两侧拖过边界后立即反拖都能响应，无多余回程', () => {
  for (const direction of [-1, 1]) {
    const gesture = createTurnGesture(100, 200, 390, true);
    const edge = gesture.move(100 + direction * 1000, 200, 0);
    assert.equal(edge.angle, direction * .6);
    assert.equal(gesture.move(100 + direction * 1500, 200, edge.angle).angle, edge.angle);
    const reversed = gesture.move(100 + direction * 1490, 200, edge.angle);
    assert.ok(Math.abs(reversed.angle) < .6);
    assert.ok(Math.abs(reversed.angle) > .5);
  }
});

test('不同手机宽度的相同比例滑动得到相同旋转幅度', () => {
  const small = createTurnGesture(0, 0, 320, true).move(80, 0, 0);
  const large = createTurnGesture(0, 0, 430, true).move(107.5, 0, 0);
  assert.ok(Math.abs(small.angle - large.angle) < 1e-10);
});

test('鼠标仍可从空白区直接拖动，接续当前角度', () => {
  const gesture = createTurnGesture(100, 200, 560, false);
  const next = gesture.move(140, 250, -.2);
  assert.equal(next.intent, 'turn');
  assert.ok(Math.abs(next.angle - (-.1)) < 1e-10);
});
