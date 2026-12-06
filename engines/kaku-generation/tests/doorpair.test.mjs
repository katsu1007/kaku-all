/* ドア円弧のペア化（js/doorpair.js）と、開口検出への受け渡し（js/openings.js）の単体テスト。
 * 形は事務所棟の図面（sample4）の実測：親子ドア 800+375〜400（開口1,175〜1,200）、
 * 両開き 795+795（開口1,590）、WCブースの 600+600（ペアにしない近接例）。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pairDoorArcs, widenDoorRuns, pairSpanCoverage } from '../js/doorpair.js';
import { detectOpenings } from '../js/openings.js';

/* 縦の開口（中心が y 軸上）に付いた円弧。会合点 M で端点が一致する形 */
const arcY = (cy, r, meet) => ({ c: [0, cy], r, a: meet, b: [r, cy] });
const oyakoArcs = () => {
  const M = [0, 0.8];
  return [arcY(0, 0.8, M), { c: [0, 1.175], r: 0.375, a: M, b: [-0.375, 1.175] }];
};

test('親子ドア：800+375 で端点が合えばペア（oyako・幅1.175）', () => {
  const pairs = pairDoorArcs(oyakoArcs());
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].kind, 'oyako');
  assert.equal(pairs[0].w, 1.175);
  assert.equal(pairs[0].big.r, 0.8);
  assert.equal(pairs[0].small.r, 0.375);
});

test('両開き：795+795 はペア（double・幅1.59）', () => {
  const M = [0, 0.795];
  const pairs = pairDoorArcs([arcY(0, 0.795, M), { c: [0, 1.59], r: 0.795, a: M, b: [-0.795, 1.59] }]);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].kind, 'double');
  assert.equal(pairs[0].w, 1.59);
});

test('WCブースの600+600：中心間距離の誤差が上限ちょうどでも、端点が合わなければペアにしない', () => {
  /* 実測の落ちた近接例：中心 (0,0) と (0,1.05)、r は共に 0.6（誤差 0.15）。
   * 端点は一番近い所でも 0.78m 離れている（実図面では最短 1.05m） */
  const pairs = pairDoorArcs([
    { c: [0, 0], r: 0.6, a: [0, 0.6], b: [0.6, 0] },
    { c: [0, 1.05], r: 0.6, a: [-0.6, 1.05], b: [0, 1.65] },
  ]);
  assert.equal(pairs.length, 0);
});

test('中心間距離が合っても端点が合わなければペアにしない', () => {
  const pairs = pairDoorArcs([
    { c: [0, 0], r: 0.8, a: [0, 0.8], b: [0.8, 0] },
    { c: [0, 1.2], r: 0.4, a: [0.4, 1.2], b: [0, 1.6] },
  ]);
  assert.equal(pairs.length, 0);
});

test('同じ円弧の重複は1つに数える', () => {
  const [a1, a2] = oyakoArcs();
  const pairs = pairDoorArcs([a1, a2, { ...a1 }, { ...a2 }]);
  assert.equal(pairs.length, 1);
});

test('1つの円弧は1つのペアにだけ使う', () => {
  const M = [0, 0.8];
  const pairs = pairDoorArcs([
    arcY(0, 0.8, M),
    { c: [0, 1.175], r: 0.375, a: M, b: [-0.375, 1.175] },
    { c: [0, 1.2], r: 0.4, a: M, b: [0.4, 1.2] },
  ]);
  assert.equal(pairs.length, 1);
});

/* ---- ランの拡大 ---- */
const run = (ty, a, b) => ({ ty, len: Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 100) / 100, a, b, n: [1, 0] });

test('親子ドアの拡大：片開き0.8のランが全幅1.18になり、はみ出す g は外側だけ残る', () => {
  const pairs = pairDoorArcs(oyakoArcs());
  const open = { 0: [run('d', [0, 0], [0, 0.8]), run('g', [0, 0.8], [0, 1.3])] };
  const { open: out, widened } = widenDoorRuns(open, pairs);
  assert.equal(widened.length, 1);
  assert.equal(widened[0].kind, 'oyako');
  const d = out[0].find(r => r.ty === 'd');
  assert.equal(d.len, 1.18); /* 中心間距離 1.175 を cm 丸め */
  assert.deepEqual(d.a, [0, 0]);
  assert.deepEqual(d.b, [0, 1.175]);
  assert.equal(d.pair, 'oyako');
  const g = out[0].find(r => r.ty === 'g');
  assert.equal(g.len, 0.13); /* 1.175〜1.3 の分だけ残る */
  /* 入力は書き換えない */
  assert.equal(open[0][0].len, 0.8);
});

test('親子ドアの拡大：区間内の g は吸収される', () => {
  const pairs = pairDoorArcs(oyakoArcs());
  const open = { 0: [run('d', [0, 0], [0, 0.8]), run('g', [0, 0.8], [0, 1.17])] };
  const { open: out, widened } = widenDoorRuns(open, pairs);
  assert.equal(widened.length, 1);
  assert.equal(widened[0].absorbed, 1);
  assert.equal(out[0].length, 1);
  assert.equal(out[0][0].len, 1.18);
});

test('両開きの拡大：2本に分かれた d ランを1本（1.59）にまとめる', () => {
  const M = [0, 0.795];
  const pairs = pairDoorArcs([arcY(0, 0.795, M), { c: [0, 1.59], r: 0.795, a: M, b: [-0.795, 1.59] }]);
  const open = { 0: [run('d', [0, 0], [0, 0.7]), run('d', [0, 0.89], [0, 1.59])] };
  const { open: out, widened } = widenDoorRuns(open, pairs);
  assert.equal(widened.length, 1);
  assert.equal(out[0].length, 1);
  assert.equal(out[0][0].len, 1.59);
  assert.equal(out[0][0].pair, 'double');
});

test('既に全幅の d ランがあるペアは触らない', () => {
  const pairs = pairDoorArcs(oyakoArcs());
  const open = { 0: [run('d', [0, 0], [0, 1.175])] };
  const { open: out, widened } = widenDoorRuns(open, pairs);
  assert.equal(widened.length, 0);
  assert.equal(out[0][0].len, 1.18);
  assert.equal(out[0][0].pair, undefined);
});

test('ドアランが無い所には開口を作らない', () => {
  const pairs = pairDoorArcs(oyakoArcs());
  const open = { 0: [run('g', [0, 0], [0, 1.0])] };
  const { open: out, widened } = widenDoorRuns(open, pairs);
  assert.equal(widened.length, 0);
  assert.equal(out[0].length, 1);
});

test('面の辺が短くても広げる（辺クランプは入れない：実測で正しい拡大が落ちたため）', () => {
  /* 事務所棟の図面実測：面の辺はドア枠の折り返しで終わり、開口全幅を覆わないことが多い。
   * ランの中点（帰属判定に使う位置）はペア中心で動かないので、辺の長さは条件にしない */
  const pairs = pairDoorArcs(oyakoArcs());
  const open = { 0: [run('d', [0, 0], [0, 0.8])] };
  const { open: out, widened } = widenDoorRuns(open, pairs);
  assert.equal(widened.length, 1);
  assert.equal(out[0][0].len, 1.18);
});

test('pairSpanCoverage：広げたランで全幅が覆われる', () => {
  const pairs = pairDoorArcs(oyakoArcs());
  assert.equal(pairSpanCoverage({ 0: [run('d', [0, 0], [0, 0.8])] }, pairs[0]), 0.8);
  assert.ok(pairSpanCoverage({ 0: [run('d', [0, 0], [0, 1.175])] }, pairs[0]) >= 1.175 - 0.001);
});

/* ---- openings.js への受け渡し ---- */
const rect = (i, x0, y0, x1, y1) => ({ i, poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
const pairScene = () => {
  /* x=0 の辺を共有する2面。ペアは big (0,0.2) r0.8 + small (0,1.4) r0.4（幅1.2） */
  const segs = [[0, 0, 0, 3], [-2, 0, 0, 0], [0, 0, 2, 0], [-2, 3, 0, 3], [0, 3, 2, 3], [-2, 0, -2, 3], [2, 0, 2, 3]];
  const faces = [rect(0, -2, 0, 0, 3), rect(1, 0, 0, 2, 3)];
  const M = [0, 1.0];
  const pairs = pairDoorArcs([
    { c: [0, 0.2], r: 0.8, a: M, b: [0.8, 0.2] },
    { c: [0, 1.4], r: 0.4, a: M, b: [-0.4, 1.4] },
  ]);
  const doors = [{ c: [0, 0.2], m: [0.57, 0.77], r: 0.8 }];
  return { segs, faces, pairs, doors };
};

test('開口候補：ランに乗っていないペアは、全幅のドア候補が1件だけ出る', () => {
  const { segs, faces, pairs, doors } = pairScene();
  assert.equal(pairs.length, 1);
  const { candidates } = detectOpenings({ segs, faces, open: {}, doors, pairs });
  const pc = candidates.filter(c => c.ev === 'arc-pair');
  assert.equal(pc.length, 1);
  assert.equal(pc[0].kind, 'door');
  assert.equal(pc[0].len, 1.2);
  assert.equal(candidates.filter(c => c.ev === 'arc').length, 0); /* 扉単体の候補は出ない */
});

test('開口候補：全幅のランで引かれているペアは候補に出ない', () => {
  const { segs, faces, pairs, doors } = pairScene();
  const open = { 0: [{ ty: 'd', len: 1.2, a: [0, 0.2], b: [0, 1.4], n: [1, 0], pair: 'oyako' }] };
  const { candidates } = detectOpenings({ segs, faces, open, doors, pairs });
  assert.equal(candidates.filter(c => c.ev === 'arc-pair' || c.ev === 'arc').length, 0);
});

test('開口候補：ペアを渡さなければ従来通り（扉単体の候補）', () => {
  const { segs, faces, doors } = pairScene();
  const { candidates } = detectOpenings({ segs, faces, open: {}, doors });
  const ac = candidates.filter(c => c.ev === 'arc');
  assert.equal(ac.length, 1);
  assert.equal(ac[0].len, 0.8);
});
