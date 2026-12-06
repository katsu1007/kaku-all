/* 開口の検出（第2段・js/openings.js）の単体テスト。
 * 形は dxf_10 の実測（06 の重ね開口・05 の窓とドア・01 の羽根線）を m 単位で再現した物と、
 * 実図面で誤検出した形（机の縁・両側に面がある平行線対）の否定例。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectOpenings } from '../js/openings.js';

const rect = (i, x0, y0, x1, y1) => ({ i, poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });

test('重ね開口（壁の上に重ねた線）が内壁の両側の面に控除ランになる', () => {
  /* 06 の形：間仕切り x=3・x=6、外周 9x6、開口は間仕切りの上に重ねた 0.9m の線 */
  const segs = [
    [0, 0, 9, 0], [9, 0, 9, 6], [9, 6, 0, 6], [0, 6, 0, 0],
    [3, 0, 3, 6], [6, 0, 6, 6],
    [3, 2.5, 3, 3.4], [6, 1.2, 6, 2.1],
  ];
  const faces = [rect(0, 0, 0, 3, 6), rect(1, 3, 0, 6, 6), rect(2, 6, 0, 9, 6)];
  const { runs, candidates } = detectOpenings({ segs, faces, open: {}, doors: [] });
  assert.equal(Object.keys(runs).length, 3); /* 面0・1（x=3の両側）と面1・2（x=6の両側）→ 面0,1,2 */
  assert.equal(runs[0].length, 1);
  assert.equal(runs[0][0].ty, 'g');
  assert.equal(runs[0][0].ev, 'overlay');
  assert.equal(runs[0][0].len, 0.9);
  assert.equal(runs[2].length, 1);
  assert.equal(candidates.length, 0);
});

test('既に openScan が持っている区間は二重に出さない', () => {
  const segs = [[0, 0, 9, 0], [9, 0, 9, 6], [9, 6, 0, 6], [0, 6, 0, 0], [3, 0, 3, 6], [3, 2.5, 3, 3.4]];
  const faces = [rect(0, 0, 0, 3, 6), rect(1, 3, 0, 9, 6)];
  const open = { 0: [{ ty: 'g', len: 0.9, a: [3, 2.5], b: [3, 3.4], n: [1, 0] }] };
  const { runs, candidates } = detectOpenings({ segs, faces, open, doors: [] });
  assert.deepEqual(runs, {});
  assert.equal(candidates.length, 0);
});

test('窓（壁の両側の平行線対＋真ん中の壁線）は外壁の辺で候補になり、控除にはならない', () => {
  /* 05 の窓の形：上壁 y=5 の上に重ね線、両側 ±0.12 に平行線。部屋は下側だけ */
  const segs = [
    [0, 0, 8, 0], [8, 0, 8, 5], [8, 5, 0, 5], [0, 5, 0, 0],
    [0.7, 5, 2.2, 5], [0.7, 4.88, 2.2, 4.88], [0.7, 5.12, 2.2, 5.12],
  ];
  const faces = [rect(0, 0, 0, 8, 5)];
  const { runs, candidates } = detectOpenings({ segs, faces, open: {}, doors: [] });
  assert.deepEqual(runs, {});
  const w = candidates.filter(c => c.kind === 'window');
  assert.equal(w.length, 1);
  assert.equal(w[0].len, 1.5);
});

test('両側に面がある辺の平行線対は窓にしない（机・カウンターの縁の形）', () => {
  const segs = [
    [0, 0, 6, 0], [6, 0, 6, 4], [6, 4, 0, 4], [0, 4, 0, 0], [3, 0, 3, 4],
    [1, 3, 1, 1], [1.6, 3, 1.6, 1], [1.3, 3, 1.3, 1], /* 間仕切り x=3 ではなく部屋の中の対 */
    [0.7, 2, 2.2, 2], [0.7, 1.88, 2.2, 1.88], [0.7, 2.12, 2.2, 2.12], /* 部屋の中の机の縁の対 */
  ];
  const faces = [rect(0, 0, 0, 3, 4), rect(1, 3, 0, 6, 4)];
  const { candidates } = detectOpenings({ segs, faces, open: {}, doors: [] });
  assert.equal(candidates.filter(c => c.kind === 'window').length, 0);
});

test('羽根線だけのドア（壁の継ぎ目から直角に出た線）は候補になる', () => {
  /* 01 の形：下壁が x=3.2 で継がれ、そこから 0.8m の羽根線。切れ目は無い */
  const segs = [
    [0, 0, 3.2, 0], [3.2, 0, 4, 0], [4, 0, 4, 3], [4, 3, 0, 3], [0, 3, 0, 0],
    [3.2, 0, 3.2, 0.8],
  ];
  const faces = [rect(0, 0, 0, 4, 3)];
  const { runs, candidates } = detectOpenings({ segs, faces, open: {}, doors: [] });
  assert.deepEqual(runs, {});
  const d = candidates.filter(c => c.kind === 'door');
  assert.equal(d.length, 1);
  assert.equal(d[0].ev, 'leaf');
  assert.equal(d[0].len, 0.8);
});

test('切れ目＋羽根線のドアは候補（控除にはしない）', () => {
  /* 05 のドアの形：下壁に 0.9m の切れ目、吊元に羽根線。面がある場合 */
  const segs = [
    [0, 0, 1, 0], [1.9, 0, 8, 0], [8, 0, 8, 5], [8, 5, 0, 5], [0, 5, 0, 0],
    [1, 0, 1, 0.9],
  ];
  const faces = [rect(0, 0, 0, 8, 5)];
  const { runs, candidates } = detectOpenings({ segs, faces, open: {}, doors: [] });
  assert.deepEqual(runs, {});
  const d = candidates.filter(c => c.kind === 'door' && c.ev === 'gap+leaf');
  assert.equal(d.length, 1);
  assert.equal(d[0].len, 0.9);
});

test('円弧のドアが openScan のランに無い時だけ候補になる', () => {
  const segs = [[0, 0, 4, 0], [4, 0, 4, 3], [4, 3, 0, 3], [0, 3, 0, 0]];
  const faces = [rect(0, 0, 0, 4, 3)];
  const doors = [{ c: [1, 0], m: [1, 0.9], r: 0.9 }];
  const a = detectOpenings({ segs, faces, open: {}, doors });
  assert.equal(a.candidates.filter(c => c.kind === 'door' && c.ev === 'arc').length, 1);
  const open = { 0: [{ ty: 'd', len: 0.9, a: [1, 0], b: [1.9, 0], n: [0, 1] }] };
  const b = detectOpenings({ segs, faces, open, doors });
  assert.equal(b.candidates.filter(c => c.ev === 'arc').length, 0);
});

test('面の内側の家具の縁（重なる線）は何も出さない', () => {
  /* 実図面の誤検出の形：長い机の前縁が、同じ直線の他の線に覆われて伸びている */
  const segs = [
    [0, 0, 10, 0], [10, 0, 10, 7], [10, 7, 0, 7], [0, 7, 0, 0],
    [2, 3, 5, 3], [4, 3, 8, 3], [2, 3.6, 8, 3.6], /* 机の縁（面の内側） */
  ];
  const faces = [rect(0, 0, 0, 10, 7)];
  const { runs, candidates } = detectOpenings({ segs, faces, open: {}, doors: [] });
  assert.deepEqual(runs, {});
  assert.equal(candidates.length, 0);
});

test('入力が空でも落ちない', () => {
  assert.deepEqual(detectOpenings({}), { runs: {}, candidates: [] });
  assert.deepEqual(detectOpenings({ segs: [], faces: [], open: {}, doors: [] }), { runs: {}, candidates: [] });
});
