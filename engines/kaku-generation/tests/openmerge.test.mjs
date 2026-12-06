/* 線の無い境目の区画をまとめる（js/openmerge.js）・形を線に沿わせる（js/polysnap.js）の決まりのテスト。
 * 期待値は決まりから手で書いた（図面の正解ではない） */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeOpen, polyUnion } from '../js/openmerge.js';
import { snapFaces, snapPoly, lineIndex } from '../js/polysnap.js';

const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const box = (x0, y0, x1, y1) => [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];

test('線の無い境目が長い2つの区画はまとめる', () => {
  const faces = [{ i: 0, area: 15.6, poly: sq(0, 0, 3.98, 4) }, { i: 1, area: 15.6, poly: sq(4.02, 0, 8, 4) }];
  const r = mergeOpen({ faces, segs: box(-0.05, -0.05, 8.05, 4.05) });
  assert.equal(r.merged.length, 1);
  const f = r.faces.find(x => x.openMerged);
  assert.deepEqual(f.merged, [0, 1]);
  assert.ok(Math.abs(f.area - 31.2) < 0.01);
  assert.ok(Math.abs(f.peri - 24) < 0.4, 'peri ' + f.peri);
  assert.ok(r.split[f.i]);
});

test('境目に壁の線があればまとめない', () => {
  const faces = [{ i: 0, area: 15.6, poly: sq(0, 0, 3.95, 4) }, { i: 1, area: 15.6, poly: sq(4.05, 0, 8, 4) }];
  const r = mergeOpen({ faces, segs: [...box(-0.05, -0.05, 8.05, 4.05), [4, -0.05, 4, 4.05]] });
  assert.equal(r.merged.length, 0);
});

test('違う部屋名・どちらにも便器がある時はまとめない', () => {
  const faces = [{ i: 0, area: 15.6, name: '事務室', poly: sq(0, 0, 3.98, 4) }, { i: 1, area: 15.6, name: '会議室', poly: sq(4.02, 0, 8, 4) }];
  assert.equal(mergeOpen({ faces, segs: [] }).merged.length, 0);
  const f2 = [{ i: 0, area: 15.6, poly: sq(0, 0, 3.98, 4) }, { i: 1, area: 15.6, poly: sq(4.02, 0, 8, 4) }];
  const fx = [{ t: 'toilet', b: [1, 1, 1.5, 1.7] }, { t: 'toilet', b: [5, 1, 5.5, 1.7] }];
  assert.equal(mergeOpen({ faces: f2, segs: [], fixtures: fx }).merged.length, 0);
});

test('つながりが短い（2m 未満）時はまとめない', () => {
  const faces = [{ i: 0, area: 16, poly: sq(0, 0, 3.98, 4) }, { i: 1, area: 4, poly: sq(4.02, 0, 6, 1.5) }];
  assert.equal(mergeOpen({ faces, segs: [] }).merged.length, 0);
});

test('polyUnion：すき間を埋めて外まわりを1つにする', () => {
  const P = polyUnion([sq(0, 0, 2, 2), sq(2.1, 0, 4, 2)]);
  let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]);
  assert.ok(Math.abs(Math.abs(a) / 2 - 8) < 0.3);
});

test('形を線に沿わせる：マス目の段をならして、近くの線に吸い付ける', () => {
  const segs = box(0, 0, 4, 3);
  const P = [[0.03, 0.03], [3.97, 0.03], [3.97, 1.5], [3.95, 1.5], [3.95, 2.97], [0.03, 2.97]];
  const ix = lineIndex(segs, 0);
  const Q = snapPoly(P, ix);
  assert.equal(Q.length, 4);
  Q.forEach(p => assert.ok([0, 4].includes(p[0]) && [0, 3].includes(p[1]), JSON.stringify(Q)));
});

test('形を線に沿わせる：間引きで落ちた角は、線に乗る方の直角に戻す', () => {
  const segs = box(0, 0, 4, 3);
  const P = [[0.02, 0.02], [3.98, 0.02], [3.98, 2.5], [3.5, 2.98], [0.02, 2.98]];
  const Q = snapPoly(P, lineIndex(segs, 0));
  assert.equal(Q.length, 4);
  assert.ok(Q.some(p => p[0] === 4 && p[1] === 3));
});

test('形を線に沿わせる：斜めの壁・補足区画・手で囲んだ区画は触らない', () => {
  const segs = [[0, 0, 4, 0], [4, 0, 2, 3], [2, 3, 0, 0]];
  const tri = [[0.05, 0.03], [3.93, 0.03], [2, 2.9]];
  const f = [{ i: 0, area: 5.6, poly: [...tri, [0.04, 0.02]] }, { i: 1, area: 12, supp: true, poly: sq(0.03, 0.03, 3.97, 2.97) }, { i: 2, area: 12, hand: true, poly: sq(0.03, 0.03, 3.97, 2.97) }];
  const r = snapFaces(f, [...segs, ...box(0, 0, 4, 3)]);
  assert.equal(r.n, 0);
});

test('形を線に沿わせる：建具の枠のすき間（幅 4cm 以上・深さ 30cm 以上）は残す', () => {
  const segs = box(0, 0, 4, 3);
  const P = [[0, 0], [1, 0], [1, 0.6], [1.06, 0.6], [1.06, 0], [4, 0], [4, 3], [0, 3]];
  const Q = snapPoly(P, lineIndex(segs, 0));
  assert.equal(Q.length, 8);
});

test('広い所の中に浮いた小さい切れ端（まわりに線が無い）はまとめる', () => {
  const faces = [{ i: 0, area: 97.75, poly: sq(0, 0, 10, 10) }, { i: 1, area: 0.81, poly: sq(4, 4, 4.9, 4.9) }];
  const r = mergeOpen({ faces, segs: box(-0.05, -0.05, 10.05, 10.05) });
  assert.equal(r.merged.length, 1);
});

test('まとめた区画どうしの境目の開口は外し、外まわりの開口は1つだけ残す', () => {
  const faces = [{ i: 0, area: 15.6, poly: sq(0, 0, 3.98, 4) }, { i: 1, area: 15.6, poly: sq(4.02, 0, 8, 4) }];
  const door = { ty: 'd', len: 0.9, a: [1, 0], b: [1.9, 0] }, inner = { ty: 'g', len: 0.9, a: [4, 3], b: [4, 3.9] };
  const r = mergeOpen({ faces, open: { 0: [door, inner], 1: [inner] }, segs: box(-0.05, -0.05, 8.05, 4.05) });
  const f = r.faces.find(x => x.openMerged);
  assert.equal(r.open[String(f.i)].length, 1);
});

test('2つの区画の間にドアがある時はまとめない', () => {
  const faces = [{ i: 0, area: 15.6, poly: sq(0, 0, 3.98, 4) }, { i: 1, area: 15.6, poly: sq(4.02, 0, 8, 4) }];
  const r = mergeOpen({ faces, open: { 0: [{ ty: 'd', len: 0.9, a: [4, 3], b: [4, 3.9] }] }, segs: box(-0.05, -0.05, 8.05, 4.05) });
  assert.equal(r.merged.length, 0);
});

test('短い開口がいくつも並ぶ境目（続いた所が 1.2m 未満）はまとめない', () => {
  const faces = [{ i: 0, area: 15.6, poly: sq(0, 0, 3.98, 4) }, { i: 1, area: 15.6, poly: sq(4.02, 0, 8, 4) }];
  const wall = []; for (let y = 0; y < 4; y += 1) wall.push([4, y + 0.8, 4, y + 1.0]);
  assert.equal(mergeOpen({ faces, segs: [...box(-0.05, -0.05, 8.05, 4.05), ...wall] }).merged.length, 0);
});

test('polyUnion：角だけで接する形は1つにしない', () => {
  assert.equal(polyUnion([sq(0, 0, 2, 2), sq(2.5, 2.5, 4, 4)], 0.1), null);
});
