// 便所の外の短い便器・電気温水器の洗面台・階段・机の島（js/typefix.js のルール11〜13・ルール10 の続き）
import assert from 'node:assert/strict';
import { correctFixtureTypes } from '../js/typefix.js';

let n = 0;
const t = (name, f) => { f(); n++; console.log('ok', name); };
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const face = (x0, y0, x1, y1) => ({ poly: rect(x0, y0, x1, y1), area: (x1 - x0) * (y1 - y0) });
const chair = (x, y) => ({ t: 'toilet', b: [x, y, x + .345, y + .57] });

t('広い部屋の短い便器（椅子）は器具ではない', () => {
  const m = correctFixtureTypes([chair(2, 2)], { roomFaces: [face(0, 0, 10, 10)] });
  assert.equal(m[0].shown, 'other'); assert.equal(m[0].rule, 'not-toilet-room'); assert.equal(m[0].confirm, true);
});
t('便所の文字が近くにあれば短い便器でも触らない', () => {
  const m = correctFixtureTypes([chair(2, 2)], { roomFaces: [face(0, 0, 10, 10)], texts: [{ t: '男子便所', x: 3, y: 3 }] });
  assert.notEqual(m[0] && m[0].rule, 'not-toilet-room');
});
t('ブースの小さい区画の中の短い便器は触らない', () => {
  const m = correctFixtureTypes([chair(.2, .2)], { roomFaces: [face(0, 0, 1, 1.5), face(-5, -5, 20, 20)] });
  assert.notEqual(m[0] && m[0].rule, 'not-toilet-room');
});
t('区画を渡されない時は今まで通り', () => {
  const m = correctFixtureTypes([chair(2, 2)], {});
  assert.notEqual(m[0] && m[0].rule, 'not-toilet-room');
});
t('長さが洋式便器の帯の便器は触らない', () => {
  const m = correctFixtureTypes([{ t: 'toilet', b: [2, 2, 2.45, 2.75] }], { roomFaces: [face(0, 0, 10, 10)] });
  assert.equal(m[0], null);
});
t('給湯室の電気温水器の文字のそばの SK は洗面台', () => {
  const m = correctFixtureTypes([{ t: 'slop', b: [1, 1, 1.5, 1.4] }], { texts: [{ t: '*電気温水器', x: .6, y: 1.2 }, { t: '給湯室', x: 1.3, y: 2.3 }] });
  assert.equal(m[0].shown, 'counter'); assert.equal(m[0].rule, 'water-heater-basin');
});
t('電気温水器の文字が遠ければ触らない', () => {
  const m = correctFixtureTypes([{ t: 'slop', b: [1, 1, 1.5, 1.4] }], { texts: [{ t: '電気温水器', x: 5, y: 5 }] });
  assert.notEqual(m[0] && m[0].rule, 'water-heater-basin');
});
t('掃除用具室の電気温水器（給湯室の文字なし）の SK は触らない', () => {
  const m = correctFixtureTypes([{ t: 'slop', b: [1, 1, 1.8, 1.52] }], { texts: [{ t: '電気温水器', x: .6, y: 1.2 }] });
  assert.notEqual(m[0] && m[0].rule, 'water-heater-basin');
});
t('広い区画でも 8m 以内に便所の文字があれば短い便器は触らない', () => {
  const m = correctFixtureTypes([chair(2, 2)], { roomFaces: [face(0, 0, 10, 10)], texts: [{ t: 'トイレ', x: 8, y: 6 }] });
  assert.notEqual(m[0] && m[0].rule, 'not-toilet-room');
});
t('全角の ＵＰ も階段の矢印', () => {
  const m = correctFixtureTypes([{ t: 'counter', b: [0, 0, 3, .47] }], { texts: [{ t: 'ＵＰ', x: 1.5, y: .8 }] });
  assert.equal(m[0] && m[0].rule, 'stairs');
});
t('階段の文字のそばの洗面台は器具ではない', () => {
  const m = correctFixtureTypes([{ t: 'counter', b: [0, 0, 3, .47] }], { texts: [{ t: '階段室', x: 1.5, y: 1 }] });
  assert.equal(m[0].shown, 'other'); assert.equal(m[0].rule, 'stairs');
});
t('階段の文字があっても水まわりの文字が近ければ触らない', () => {
  const m = correctFixtureTypes([{ t: 'counter', b: [0, 0, 1.2, .6] }], { texts: [{ t: '階段', x: .5, y: 1 }, { t: '給湯室', x: 1, y: 2 }] });
  assert.notEqual(m[0] && m[0].rule, 'stairs');
});
t('線の形で決めた器具は階段の文字でも触らない', () => {
  const m = correctFixtureTypes([{ t: 'counter', how: 'basin', b: [0, 0, 1.2, .6] }], { texts: [{ t: '階段', x: .5, y: 1 }] });
  assert.notEqual(m[0] && m[0].rule, 'stairs');
});

t('箱の中に「冷蔵庫」の文字がある浴槽は器具ではない', () => {
  const m = correctFixtureTypes([{ t: 'bath', b: [0, 0, .8, 1.7] }], { texts: [{ t: '冷蔵庫', x: .4, y: .5 }] });
  assert.equal(m[0].shown, 'other'); assert.equal(m[0].rule, 'labelled-object');
});
t('箱の中に器具の名前もある時は外さない', () => {
  const m = correctFixtureTypes([{ t: 'counter', b: [0, 0, 1.8, .6] }], { texts: [{ t: 'ロッカー', x: .3, y: .3 }, { t: '洗面カウンター', x: 1, y: .3 }] });
  assert.notEqual(m[0] && m[0].rule, 'labelled-object');
});
t('文字が箱の外なら外さない', () => {
  const m = correctFixtureTypes([{ t: 'sink', b: [0, 0, .4, .4] }], { texts: [{ t: 'コートハンガー', x: 1, y: 1 }] });
  assert.notEqual(m[0] && m[0].rule, 'labelled-object');
});
t('机のすぐそばの小さい洗面台は椅子', () => {
  const desk = { t: 'counter', b: [0, 0, .8, 1.6] };
  const chairs = [{ t: 'counter', b: [.1, 1.75, .7, 2.35] }, { t: 'counter', b: [.1, -.75, .7, -.15] }];
  // 机（ルール10）：左右の外 5〜60cm に椅子の曲線のかけらを10本ずつ
  const segs = []; for (let k = 0; k < 10; k++) { segs.push([-.4, .2 + k * .1, -.33, .26 + k * .1]); segs.push([1.2, .2 + k * .1, 1.27, .26 + k * .1]); }
  const m = correctFixtureTypes([desk, ...chairs], { colSegs: segs });
  assert.equal(m[0] && m[0].rule, 'table');
  assert.equal(m[1] && m[1].rule, 'chair-by-table'); assert.equal(m[2] && m[2].rule, 'chair-by-table');
});
t('机が無ければ椅子にしない', () => {
  const m = correctFixtureTypes([{ t: 'counter', b: [0, 0, .6, .6] }], {});
  assert.notEqual(m[0] && m[0].rule, 'chair-by-table');
});
// ルール17：ほかの区画をいくつも囲む区画（建物の外まわり）の中の器具
const outer = () => [face(0, 0, 30, 30), face(1, 1, 3, 3), face(4, 1, 6, 3), face(7, 1, 9, 3), face(10, 1, 12, 3)];
const bench = { t: 'toilet', b: [20, 20, 20.4, 20.78] };
t('建物の外まわりの区画の中で便所の文字が無い便器は器具ではない', () => {
  const m = correctFixtureTypes([bench], { roomFaces: outer() });
  assert.equal(m[0].shown, 'other'); assert.equal(m[0].rule, 'outside-room'); assert.equal(m[0].confirm, true);
});
t('便所の文字が近ければ外まわりの区画でも触らない', () => {
  const m = correctFixtureTypes([bench], { roomFaces: outer(), texts: [{ t: 'WC', x: 21, y: 20.5 }] });
  assert.notEqual(m[0] && m[0].rule, 'outside-room');
});
t('鉢の輪がある洗面台は外まわりの区画でも触らない', () => {
  const m = correctFixtureTypes([{ t: 'counter', b: [20, 20, 21, 20.55], sf: { innerClosed: true } }], { roomFaces: outer(), bowlKnown: true });
  assert.notEqual(m[0] && m[0].rule, 'outside-room');
});
t('鉢の輪が無い洗面台は外まわりの区画では器具ではない（形を覚えている図面だけ）', () => {
  const cnt = { t: 'counter', b: [20, 20, 20.6, 20.7] };
  assert.equal(correctFixtureTypes([cnt], { roomFaces: outer(), bowlKnown: true })[0].rule, 'outside-room');
  assert.notEqual((correctFixtureTypes([cnt], { roomFaces: outer() })[0] || {}).rule, 'outside-room');
});
t('1字ずつの部屋名をつないだ言葉が近ければ触らない', () => {
  const m = correctFixtureTypes([bench], { roomFaces: outer(), texts: [{ t: '便', x: 21, y: 20.5 }, { t: '所', x: 21.3, y: 20.5 }], words: [{ t: '便所', x: 21, y: 20.5 }] });
  assert.notEqual(m[0] && m[0].rule, 'outside-room');
});
t('線の形で決めた器具には掛けない', () => {
  const m = correctFixtureTypes([{ ...bench, how: 'detail' }], { roomFaces: outer() });
  assert.notEqual(m[0] && m[0].rule, 'outside-room');
});
t('ふつうの部屋の区画の中は触らない', () => {
  const m = correctFixtureTypes([{ ...bench, b: [1.5, 1.5, 1.9, 2.28] }], { roomFaces: outer() });
  assert.notEqual(m[0] && m[0].rule, 'outside-room');
});
// ルール16：植木（斜めの線の交わり）
t('斜めの線がたくさん交わる箱は植木', () => {
  const segs = []; for (let k = 0; k < 9; k++) { segs.push([.05 * k, 0, .05 * k + .4, .4]); segs.push([.05 * k + .4, 0, .05 * k, .4]); }
  const m = correctFixtureTypes([{ t: 'counter', b: [0, 0, .85, .45] }], { colSegs: segs });
  assert.equal(m[0] && m[0].rule, 'plant');
});
t('交わりが少なければ植木にしない', () => {
  const m = correctFixtureTypes([{ t: 'counter', b: [0, 0, .85, .45] }], { colSegs: [[0, 0, .4, .4], [.4, 0, 0, .4]] });
  assert.notEqual(m[0] && m[0].rule, 'plant');
});
t('箱の中に PS の文字がある洗面台はパイプスペース', () => {
  const m = correctFixtureTypes([{ t: 'counter', b: [0, 0, 1.8, .55] }], { texts: [{ t: 'PS', x: .9, y: .3 }] });
  assert.equal(m[0] && m[0].rule, 'labelled-object');
});
t('PS を含む品番などは外さない', () => {
  const m = correctFixtureTypes([{ t: 'counter', b: [0, 0, 1.8, .55] }], { texts: [{ t: 'PS-750', x: .9, y: .3 }] });
  assert.notEqual(m[0] && m[0].rule, 'labelled-object');
});
t('40cm 以上の手洗器は洗面台か手洗器かを聞く（種類は変えない）', () => {
  const m = correctFixtureTypes([{ t: 'sink', b: [0, 0, .6, .48] }], {});
  assert.equal(m[0].rule, 'basin-kind'); assert.equal(m[0].shown, null); assert.equal(m[0].confirm, true);
});
t('小さい手洗器・線の形で決めた器具は聞かない', () => {
  assert.equal(correctFixtureTypes([{ t: 'sink', b: [0, 0, .35, .27] }], {})[0], null);
  assert.equal(correctFixtureTypes([{ t: 'sink', b: [0, 0, .6, .48], how: 'basin' }], {})[0], null);
});
// ルール19：排水口の無い SK
const drainSegs = (cx, cy) => { const a = []; for (let k = 0; k < 24; k++) { const t = k / 24 * 2 * Math.PI, u = (k + 1) / 24 * 2 * Math.PI; a.push([cx + .03 * Math.cos(t), cy + .03 * Math.sin(t), cx + .03 * Math.cos(u), cy + .03 * Math.sin(u)]); } return a; };
const skBox = { t: 'slop', b: [20, 20, 20.49, 20.45] };
t('排水口の無い SK が区画の外・水まわりの文字の無い所にあれば器具ではない', () => {
  const m = correctFixtureTypes([skBox], { roomFaces: [face(0, 0, 5, 5)], colSegs: [[0, 0, 1, 0]] });
  assert.equal(m[0] && m[0].rule, 'no-drain-slop');
});
t('真ん中に排水口の丸がある SK は触らない', () => {
  const m = correctFixtureTypes([skBox], { roomFaces: [face(0, 0, 5, 5)], colSegs: drainSegs(20.245, 20.225) });
  assert.notEqual(m[0] && m[0].rule, 'no-drain-slop');
});
t('掃除用具室などの文字が近い SK は触らない', () => {
  const m = correctFixtureTypes([skBox], { roomFaces: [face(0, 0, 5, 5)], colSegs: [[0, 0, 1, 0]], texts: [{ t: '便所', x: 21, y: 21 }] });
  assert.notEqual(m[0] && m[0].rule, 'no-drain-slop');
});
console.log(`# pass ${n}`);
