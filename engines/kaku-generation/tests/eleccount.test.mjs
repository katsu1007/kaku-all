/* 電気の拾い（js/eleccount.js）の単体テスト。
 * 形は実測（z3/09 天井伏図・dxf_10/08 電気設備図。2026-11-29 の収集＋スパイク）をもとに
 * m 単位で再現した物と、スパイクで記録した失敗形（bbox が角で触れる記号の合体）の否定例。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countElectrical } from '../js/eleccount.js';

const circle = (cx, cy, r, layer) => {
  const o = [];
  for (let i = 0; i < 36; i++) {
    const a1 = i * Math.PI / 18, a2 = (i + 1) * Math.PI / 18;
    o.push([layer, cx + r * Math.cos(a1), cy + r * Math.sin(a1), cx + r * Math.cos(a2), cy + r * Math.sin(a2)]);
  }
  return o;
};
const cross = (cx, cy, len, layer) => [
  [layer, cx - len / 2, cy, cx + len / 2, cy],
  [layer, cx, cy - len / 2, cx, cy + len / 2],
];
const rect = (cx, cy, w, h, layer) => {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  return [[layer, x0, y0, x1, y0], [layer, x1, y0, x1, y1], [layer, x1, y1, x0, y1], [layer, x0, y1, x0, y0]];
};
const sheet = (title, box = [0, 0, 10, 10]) => [{ box, title, kind: '' }];

test('天井伏図：円＋十字は照明、正方形＋十字は照明器具、素円＋SD文字は感知器', () => {
  const segs = [
    ...circle(2, 2, 0.12, 'A-ELEC'), ...cross(2, 2, 0.16, 'A-ELEC'),
    ...circle(5, 2, 0.12, 'A-ELEC'), ...cross(5, 2, 0.16, 'A-ELEC'),
    ...rect(3.5, 5, 0.36, 0.36, 'A-FIXT'), ...cross(3.5, 5, 0.24, 'A-FIXT'),
    ...circle(7, 5, 0.08, 'A-ELEC'),
  ];
  const texts = [{ t: 'SD', x: 7.07, y: 5 }];
  const r = countElectrical({ lyrSegs: segs, texts, sheets: sheet('天井伏図'), allSegs: segs.map(s => s.slice(1)) });
  assert.equal(r.active, true);
  assert.deepEqual(r.counts, { light: 2, fixlight: 1, sensor: 1 });
  const sd = r.items.find(i => i.kind === 'sensor');
  assert.equal(sd.ev.text, 'SD');
  assert.equal(sd.layer, 'A-ELEC');
  assert.equal(r.items.find(i => i.kind === 'light').ev.shape, 'circle+cross');
});

test('電気設備図（シート無し・題の文字）：照明・コンセント・スイッチを数える', () => {
  const segs = [
    ...circle(2, 2, 0.18, 'LIGHT'), ...cross(2, 2, 0.24, 'LIGHT'),
    ...rect(1, 5, 0.18, 0.18, 'POWER'), ...rect(4, 5, 0.18, 0.18, 'POWER'),
    ...circle(6, 2, 0.1, 'SWITCH'), ...circle(8, 2, 0.1, 'SWITCH'),
  ];
  const texts = [{ t: 'LIGHTING_PLAN', x: 5, y: 9 }, { t: 'S', x: 6.15, y: 2 }, { t: 'S', x: 8.15, y: 2 }];
  const r = countElectrical({ lyrSegs: segs, texts, sheets: [], allSegs: segs.map(s => s.slice(1)) });
  assert.deepEqual(r.counts, { light: 1, outlet: 2, switch: 2 });
});

test('題が無くても、電気レイヤーが本数で過半数なら発火する', () => {
  const segs = [...circle(2, 2, 0.12, 'A-ELEC'), ...cross(2, 2, 0.16, 'A-ELEC')];
  const r = countElectrical({ lyrSegs: segs, texts: [], sheets: [], allSegs: segs.map(s => s.slice(1)) });
  assert.deepEqual(r.counts, { light: 1 });
  assert.equal(r.regions[0].why, '電気レイヤーが過半数');
});

test('ふつうの平面図では何もしない（電気レイヤーが少数・題も無い）', () => {
  const segs = [...circle(2, 2, 0.12, 'A-ELEC'), ...cross(2, 2, 0.16, 'A-ELEC')];
  const walls = [];
  for (let i = 0; i < 200; i++) walls.push([0.1 * i, 0, 0.1 * i, 8]);
  const r = countElectrical({ lyrSegs: segs, texts: [{ t: '事務室', x: 3, y: 3 }], sheets: sheet('1階平面図', [0, 0, 20, 10]), allSegs: [...segs.map(s => s.slice(1)), ...walls] });
  assert.equal(r.active, false);
  assert.deepEqual(r.items, []);
  assert.deepEqual(r.counts, {});
});

test('電気の図らしいが電気レイヤーが特定できない時は unable（決め打ちしない）', () => {
  const r = countElectrical({ lyrSegs: [], texts: [], sheets: sheet('照明配置図'), allSegs: [] });
  assert.equal(r.active, false);
  assert.equal(r.unable, true);
  assert.match(r.why, /レイヤーが特定できず/);
  /* unable でも、電気の図の面は regions に残る（場所へ飛べるように。kaku_generation で直した所） */
  assert.equal(r.regions.length, 1);
  assert.equal(r.regions[0].title, '照明配置図');
  assert.equal(r.regions[0].cx, 5);
  assert.equal(r.regions[0].cy, 5);
});

test('unable の時、電気の図でない面は regions に入らない', () => {
  const sheets = [{ box: [0, 0, 10, 10], title: '照明配置図', kind: '' }, { box: [20, 0, 30, 10], title: '平面図', kind: '' }];
  const r = countElectrical({ lyrSegs: [], texts: [], sheets, allSegs: [] });
  assert.equal(r.unable, true);
  assert.equal(r.regions.length, 1);
  assert.equal(r.regions[0].title, '照明配置図');
});

test('bbox が角で触れるだけの2記号は合体しない（スパイクの失敗形）', () => {
  /* 照明（中心 0,0・r=0.12）と感知器（中心 0.2,0.2・r=0.08）：bbox は (0.12,0.12) で触れる */
  const segs = [
    ...circle(0, 0, 0.12, 'A-ELEC'), ...cross(0, 0, 0.16, 'A-ELEC'),
    ...circle(0.2, 0.2, 0.08, 'A-ELEC'),
  ];
  const texts = [{ t: 'SD', x: 0.267, y: 0.2 }];
  const r = countElectrical({ lyrSegs: segs, texts, sheets: sheet('REFLECTED CEILING PLAN'), allSegs: segs.map(s => s.slice(1)) });
  assert.deepEqual(r.counts, { light: 1, sensor: 1 });
});

test('添字テキストは 0.2m 以内の最近傍だけ（0.25m 先の S は拾わない）', () => {
  const far = countElectrical({ lyrSegs: circle(2, 2, 0.1, 'A-ELEC'), texts: [{ t: 'S', x: 2.25, y: 2 }], sheets: sheet('天井伏図'), allSegs: [] });
  assert.deepEqual(far.counts, { unknown: 1 });
  const near = countElectrical({ lyrSegs: circle(2, 2, 0.1, 'A-ELEC'), texts: [{ t: 'S', x: 2.15, y: 2 }], sheets: sheet('天井伏図'), allSegs: [] });
  assert.deepEqual(near.counts, { switch: 1 });
});

test('素円の種別：SWITCH レイヤーならスイッチ、電気レイヤーだけでは種別未定', () => {
  const sw = countElectrical({ lyrSegs: circle(2, 2, 0.1, 'SWITCH'), texts: [], sheets: sheet('電気設備図'), allSegs: [] });
  assert.deepEqual(sw.counts, { switch: 1 });
  const un = countElectrical({ lyrSegs: circle(2, 2, 0.1, 'A-ELEC'), texts: [], sheets: sheet('電気設備図'), allSegs: [] });
  assert.deepEqual(un.counts, { unknown: 1 });
  assert.equal(un.items[0].label, '電気記号（種別未定）');
});

test('十字が半分ずつ（中心から4本）描かれていても照明になる', () => {
  const halves = [
    ['A-ELEC', 2, 2, 2.08, 2], ['A-ELEC', 2, 2, 1.92, 2], ['A-ELEC', 2, 2, 2, 2.08], ['A-ELEC', 2, 2, 2, 1.92],
  ];
  const segs = [...circle(2, 2, 0.12, 'A-ELEC'), ...halves];
  const r = countElectrical({ lyrSegs: segs, texts: [], sheets: sheet('天井伏図'), allSegs: [] });
  assert.deepEqual(r.counts, { light: 1 });
});

test('線が1本付いただけの素円は照明にしない', () => {
  const segs = [...circle(2, 2, 0.12, 'A-ELEC'), ['A-ELEC', 1.92, 2, 2.08, 2]];
  const r = countElectrical({ lyrSegs: segs, texts: [], sheets: sheet('天井伏図'), allSegs: [] });
  assert.deepEqual(r.counts, { unknown: 1 });
});

test('誘導灯：長方形＋EXIT文字。コンセント：POWER の正方形（文字なし）', () => {
  const segs = [...rect(2, 2, 0.3, 0.2, 'A-ELEC'), ...rect(5, 2, 0.18, 0.18, 'POWER')];
  const texts = [{ t: 'EXIT', x: 2.14, y: 2 }];
  const r = countElectrical({ lyrSegs: segs, texts, sheets: sheet('電気設備図'), allSegs: [] });
  assert.deepEqual(r.counts, { exit: 1, outlet: 1 });
});
