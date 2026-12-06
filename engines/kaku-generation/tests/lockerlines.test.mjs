/* ロッカーの列の線（js/lineroles.js の lockerLines）の決まりのテスト。期待値は決まりから手で書いた */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockerLines } from '../js/lineroles.js';

test('前の面から同じ間かくで仕切りが並ぶ列は、前の面と仕切りを外す（後ろの壁は残す）', () => {
  const segs = [[0, 0, 4, 0], [0, 0.5, 4, 0.5], [0, -0.15, 4, -0.15]];   // 0：後ろの壁（2本線）、1：前の面
  for (let x = 0; x <= 4.001; x += 0.5) segs.push([x, 0.5, x, 0]);  // 仕切り 50cm おき
  const r = new Set(lockerLines(segs));
  assert.ok(r.has(1) && !r.has(0));
  assert.ok(r.size >= 8);
});

test('仕切りの間かくがばらばら・2本だけの時は外さない', () => {
  const segs = [[0, 0, 4, 0], [0, 0.5, 4, 0.5], [0, 0.5, 0, 0], [1.7, 0.5, 1.7, 0], [4, 0.5, 4, 0]];
  assert.equal(lockerLines(segs).length, 0);
});

test('水まわりの器具の箱にかかる列（ブース）は外さない', () => {
  const segs = [[0, 0, 4, 0], [0, 0.5, 4, 0.5]];
  for (let x = 0; x <= 4.001; x += 0.5) segs.push([x, 0.5, x, 0]);
  assert.equal(lockerLines(segs, () => true, { keepBoxes: [[1, 0.1, 1.4, 0.4]] }).length, 0);
});
