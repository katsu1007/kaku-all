import test from 'node:test';
import assert from 'node:assert/strict';
import { alignPoints, drawingFloor, rollLayouts } from '../js/field-tools.js';

test('roll layout compares both directions and includes trim on each cut', () => {
  const [long, short] = rollLayouts(3.6, 4, 1.8, .05);
  assert.deepEqual(long, { strips: 2, seams: 1, cut: 4.1, total: 8.2 });
  assert.equal(short.strips, 3);
  assert.equal(short.seams, 2);
  assert.ok(Math.abs(short.total - 11.1) < 1e-9);
  assert.deepEqual(rollLayouts(3, 4, 0, 0), []);
});

test('two PDF anchors solve scale, rotation, and position', () => {
  const matrix = alignPoints([[1, 2], [11, 2]], [[30, 25], [30, 45]]);
  assert.deepEqual(matrix, [0, 2, -2, 0, 34, 23]);
  assert.equal(alignPoints([[1, 2], [1, 2]], [[30, 25], [30, 45]]), null);
});

test('floor labels distinguish basements, floors, and unnamed plans', () => {
  assert.equal(drawingFloor('地下１階 平面図'), -1);
  assert.equal(drawingFloor('2F 平面図'), 2);
  assert.equal(drawingFloor('プラン⑤'), null);
});
