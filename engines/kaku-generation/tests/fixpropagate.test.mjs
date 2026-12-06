/* 型の伝播（js/fixpropagate.js）のテスト：輪郭距離の約束（回転・鏡像・縮尺に
 * 依らない／違う形は遠い）と、伝播の規律（しきい値・マージン・競合専用・
 * 自分自身は伝播しない）。実図面での検証は work/symdict の測定で行う。
 * 設計：~/workspace/kaku/work/symdict/URINAL_TEMPLATE_SPIKE_2026-12-01.md */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outlinePoints, outlineDistance, signatureOf, planPropagation, PROP_DIST_MAX, PROP_MARGIN } from '../js/fixpropagate.js';
import { createShapeIndex } from '../js/fixshape.js';

/* 楕円の輪（閉じた曲線を短い線の連なりで） */
const ellipse = (cx, cy, a, b, steps = 40) => {
  const s = [];
  let px = cx + a, py = cy;
  for (let k = 1; k <= steps; k++) {
    const t = 2 * Math.PI * k / steps, nx = cx + a * Math.cos(t), ny = cy + b * Math.sin(t);
    s.push([px, py, nx, ny]); px = nx; py = ny;
  }
  return s;
};
/* 小便器ふうの輪郭：楕円＋背面の直線 */
const urinalSegs = (cx = 0, cy = 0, sc = 1) => [
  ...ellipse(cx, cy, 0.185 * sc, 0.25 * sc),
  [cx - 0.185 * sc, cy, cx + 0.185 * sc, cy],
];
/* 椅子ふうの輪郭：四角＋背もたれの線 */
const chairSegs = (cx = 0, cy = 0, sc = 1) => {
  const w = 0.45 * sc, h = 0.45 * sc;
  return [
    [cx - w / 2, cy - h / 2, cx + w / 2, cy - h / 2], [cx + w / 2, cy - h / 2, cx + w / 2, cy + h / 2],
    [cx + w / 2, cy + h / 2, cx - w / 2, cy + h / 2], [cx - w / 2, cy + h / 2, cx - w / 2, cy - h / 2],
    [cx - w / 2, cy + h / 2 - 0.06 * sc, cx + w / 2, cy + h / 2 - 0.06 * sc],
  ];
};
const xform = (segs, deg = 0, mir = 1, tx = 0, ty = 0) => {
  const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  return segs.map(([x0, y0, x1, y1]) => {
    const f = (x, y) => { const mx = x * mir; return [mx * ca - y * sa + tx, mx * sa + y * ca + ty]; };
    const p = f(x0, y0), q = f(x1, y1);
    return [p[0], p[1], q[0], q[1]];
  });
};
const P = segs => outlinePoints(segs);

/* ---------- 輪郭の点群と距離 ---------- */

test('点群：線が足りない物は測れない', () => {
  assert.equal(outlinePoints(null), null);
  assert.equal(outlinePoints([]), null);
  assert.equal(outlinePoints([[0, 0, 0.05, 0]]), null);   // 点が12未満
  assert.ok(P(urinalSegs()).length >= 12);
});

test('距離：同じ形は回転・移動・縮尺が違ってもほぼ0', () => {
  const base = P(urinalSegs());
  assert.ok(outlineDistance(base, P(xform(urinalSegs(), 37, 1, 3, -2))) < 0.01);
  /* 縮尺違いは、点を割る刻みが絶対寸法（10mm）なので標本の密度が変わり、
   * 回転だけの時より少し大きく出る（スパイクの物差しでも同じ）。それでも
   * 伝播のしきい値（0.03）の半分以下 */
  assert.ok(outlineDistance(base, P(urinalSegs(5, 5, 1.6))) < 0.02);
  assert.ok(outlineDistance(base, P(xform(urinalSegs(), 180))) < 0.01);
});

test('距離：鏡像の形は鏡像で当たる', () => {
  const asym = [...ellipse(0, 0, 0.2, 0.3), [0, 0, 0.28, 0.1]];   // 右下にだけ突起のある非対称形
  const base = P(asym);
  assert.ok(outlineDistance(base, P(xform(asym, 0, -1))) < 0.01);   // 鏡像した物とは当たる
  assert.ok(outlineDistance(base, P(xform(asym, 25, -1, 1, 1))) < 0.01);
});

test('距離：違う形はしきい値より遠い', () => {
  const d = outlineDistance(P(urinalSegs()), P(chairSegs()));
  assert.ok(d > PROP_DIST_MAX, `小便器と椅子が近すぎる: ${d}`);
  assert.ok(d > 0.05);
});

test('署名：同じ形の回転ではほぼ同じ、違う形では離れる', () => {
  const s0 = signatureOf(P(urinalSegs()));
  const s1 = signatureOf(P(xform(urinalSegs(), 90)));
  const s2 = signatureOf(P(chairSegs()));
  const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  assert.ok(dist(s0, s1) < dist(s0, s2));
});

/* ---------- 伝播の規律 ---------- */

const srcU = { id: 'fx0', type: 'urinal', pts: P(urinalSegs()), adoptable: true };
const srcB = { id: 'fx1', type: 'counter', pts: P(ellipse(0, 0, 0.3, 0.24)), adoptable: true };
const srcChair = { id: 'furn0', type: 'furn:椅子', pts: P(chairSegs()), adoptable: false };

test('伝播：確定した小便器の回転した複製が小便器に決まる', () => {
  const plan = planPropagation({ sources: [srcU, srcB, srcChair], targets: [{ id: 'fx9', pts: P(xform(urinalSegs(), 53, 1, 2, 2)) }] });
  assert.equal(plan.length, 1);
  assert.equal(plan[0].id, 'fx9');
  assert.equal(plan[0].type, 'urinal');
  assert.equal(plan[0].srcId, 'fx0');
  assert.ok(plan[0].dist <= PROP_DIST_MAX);
});

test('伝播：競合（家具の確定）の複製は伝播で決まらない', () => {
  const plan = planPropagation({ sources: [srcU, srcB, srcChair], targets: [{ id: 'furn9', pts: P(xform(chairSegs(), 90)) }] });
  assert.equal(plan.length, 0);   // 椅子の型は競合専用。器具の種類にはならない
});

test('伝播：どの型にも近くない物は決まらない', () => {
  const plan = planPropagation({ sources: [srcU, srcB, srcChair], targets: [{ id: 'fx8', pts: P(ellipse(0, 0, 0.9, 0.85)) }] });
  assert.equal(plan.length, 0);
});

test('伝播：2つの種類が同じ距離で並ぶ時は決めない（マージン）', () => {
  const same = P(urinalSegs());
  const plan = planPropagation({
    sources: [
      { id: 'fx0', type: 'urinal', pts: same, adoptable: true },
      { id: 'fx1', type: 'counter', pts: same, adoptable: true },
    ],
    targets: [{ id: 'fx9', pts: same }],
  });
  assert.equal(plan.length, 0);   // dist 0 でも second 0 では比が立たない
  assert.ok(PROP_MARGIN < 1);
});

test('伝播：自分の型には伝播しない', () => {
  const plan = planPropagation({ sources: [srcU], targets: [{ id: 'fx0', pts: srcU.pts }] });
  assert.equal(plan.length, 0);
});

test('伝播：伝播元が無ければ何も決まらない', () => {
  assert.deepEqual(planPropagation({ sources: [], targets: [{ id: 'x', pts: P(urinalSegs()) }] }), []);
  assert.deepEqual(planPropagation({ sources: [srcChair], targets: [{ id: 'x', pts: P(chairSegs()) }] }), []);
});

/* ---------- 輪郭の取り出し（fixshape.outlineFor） ---------- */

test('outlineFor：受理した集まりの線が返る。線が無ければ null', () => {
  const rect = [[0, 0, 0.4, 0], [0.4, 0, 0.4, 0.5], [0.4, 0.5, 0, 0.5], [0, 0.5, 0, 0]];
  const idx = createShapeIndex(rect);
  const ol = idx.outlineFor([0, 0, 0.4, 0.5]);
  assert.ok(Array.isArray(ol) && ol.length === 4);
  assert.equal(idx.outlineFor([5, 5, 5.4, 5.5]), null);
  /* featuresFor の結果は従来どおり（受理の共有で壊れていないこと） */
  const f = idx.featuresFor([0, 0, 0.4, 0.5]);
  assert.ok(f && f.short === 400 && f.long === 500 && f.closed === true);
});
