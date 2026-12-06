/* 補足区画を区画として足す（js/facemerge.js の promoteSupp）の決まりのテスト。形は決まりを確かめるための四角だけ */
import test from 'node:test';
import assert from 'node:assert/strict';
import { promoteSupp } from '../js/facemerge.js';

const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const face = (i, P, extra = {}) => { const a = Math.abs((P[2][0] - P[0][0]) * (P[2][1] - P[0][1])); return { i, area: a, peri: 2 * (Math.abs(P[2][0] - P[0][0]) + Math.abs(P[2][1] - P[0][1])), poly: P, ...extra }; };

test('今の区画と重ならない 1㎡ 以上の補足区画は区画として足す', () => {
  const faces = [face(0, sq(0, 0, 3, 3))];
  const pf = face('p1', sq(3, 0, 5, 3));
  const r = promoteSupp({ faces, polyFaces: [pf] });
  assert.equal(r.added.length, 1);
  assert.equal(r.faces.length, 2);
  assert.ok(r.faces.find(f => f.supp && f.filled));
});

test('細い帯（幅 25cm 未満）・器具の箱でほとんど埋まる物・小さい物は足さない', () => {
  const faces = [face(0, sq(0, 0, 3, 3))];
  const thin = face('p1', sq(3, 0, 3.2, 8));
  const tub = face('p2', sq(10, 0, 11.6, 0.8));
  const small = face('p3', sq(20, 0, 20.8, 0.8));
  const r = promoteSupp({ faces, polyFaces: [thin, tub, small], fixtures: [{ b: [10, 0, 11.6, 0.8], t: 'bath' }] });
  assert.equal(r.added.length, 0);
});

test('輪の穴にすっぽり入る今の区画は、一緒にまとめて split に覚える', () => {
  const inner = face(5, sq(1, 1, 2, 2), { name: '' });
  const faces = [inner];
  const pf = { ...face('p1', sq(0, 0, 4, 3)), area: 12 - 1 };   // 外まわり 12㎡、穴 1㎡（今の区画 5）
  const r = promoteSupp({ faces, polyFaces: [pf] });
  assert.equal(r.added.length, 1);
  const nf = r.faces.find(f => f.supp);
  assert.equal(nf.area, 12);
  assert.deepEqual(nf.merged, [5]);
  assert.ok(r.split[nf.i]);
  assert.ok(!r.faces.some(f => f.i === 5));
});

test('今の区画に 2% より多くかぶる補足区画は足さない', () => {
  const faces = [face(0, sq(0, 0, 3, 3))];
  const pf = face('p1', sq(2, 0, 5, 3));
  assert.equal(promoteSupp({ faces, polyFaces: [pf] }).added.length, 0);
});

test('番号は「分ける」で戻る区画（split）の番号ともぶつからない', () => {
  const faces = [face(0, sq(0, 0, 3, 3))];
  const r = promoteSupp({ faces, split: { 0: { faces: [face(9, sq(0, 0, 1, 1))] } }, polyFaces: [face('p1', sq(3, 0, 5, 3))] });
  assert.equal(r.added[0], 10);
});
