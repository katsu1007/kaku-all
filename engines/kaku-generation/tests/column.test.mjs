// 柱の印（四角に十字）の見分け：js/typefix.js の hasColumnCross
import assert from 'node:assert/strict';
import { hasColumnCross, columnChecker, correctFixtureTypes, sideCurves } from '../js/typefix.js';

const sq = (x, y, a) => [[x, y, x + a, y], [x + a, y, x + a, y + a], [x + a, y + a, x, y + a], [x, y + a, x, y]];
const cross = (x, y, a) => [[x, y + a / 2, x + a, y + a / 2], [x + a / 2, y, x + a / 2, y + a]];
let n = 0;
const t = (name, f) => { f(); n++; console.log('ok', name); };

t('四角に十字は柱', () => assert.equal(hasColumnCross([0, 0, .5, .5], [...sq(0, 0, .5), ...cross(0, 0, .5)]), true));
t('十字の線がまん中で2本に分かれていても柱', () => assert.equal(hasColumnCross([0, 0, .5, .5], [...sq(0, 0, .5), [0, .25, .25, .25], [.25, .25, .5, .25], [.25, 0, .25, .25], [.25, .25, .25, .5]]), true));
t('箱が柱の四角を含んでいれば柱（下に半円が付いた箱）', () => assert.equal(hasColumnCross([0, -.3, .5, .5], [...sq(0, 0, .5), ...cross(0, 0, .5)]), true));
t('十字の無い四角は柱ではない', () => assert.equal(hasColumnCross([0, 0, .5, .5], sq(0, 0, .5)), false));
t('横線1本だけ（タンクの線）は柱ではない', () => assert.equal(hasColumnCross([0, 0, .5, .7], [...sq(0, 0, .5), [0, .15, .5, .15]]), false));
t('十字の先が四角の辺に付いていなければ柱ではない', () => assert.equal(hasColumnCross([0, 0, .6, .6], [[.05, .3, .55, .3], [.3, .05, .3, .55]]), false));
t('小さすぎる十字（25cm 未満）は柱ではない', () => assert.equal(hasColumnCross([0, 0, .2, .2], [...sq(0, 0, .2), ...cross(0, 0, .2)]), false));
t('線が無い時は false', () => assert.equal(hasColumnCross([0, 0, .5, .5], []), false));
t('大きいカウンターの箱の中に柱があるだけなら外さない', () => assert.equal(hasColumnCross([0, 0, 3.6, .7], [...sq(1, .1, .5), ...cross(1, .1, .5)]), false));
t('縮尺の係数の分だけ大きく描いた柱も柱', () => assert.equal(hasColumnCross([0, 0, 1, 1], [...sq(0, 0, 1), ...cross(0, 0, 1)], 2), true));
t('まん中で分かれた線が左右逆の順でも1本につなぐ', () => assert.equal(hasColumnCross([0, 0, .5, .5], [...sq(0, 0, .5), [.25, .251, .5, .251], [0, .25, .25, .25], [.25, .25, .25, .5], [.25, 0, .25, .25]]), true));
t('マス目で引く見分けも同じ答え', () => { const S = [...sq(5, 5, .5), ...cross(5, 5, .5), [0, 0, 40, 0]]; const c = columnChecker(S); assert.equal(c([5, 5, 5.5, 5.5]), true); assert.equal(c([0, 0, .5, .5]), false); });
t('ルール9：線を colSegs で渡した時だけ柱を器具ではないにする', () => {
  const S = [...sq(0, 0, .5), ...cross(0, 0, .5)], F = [{ t: 'counter', b: [0, 0, .5, .5] }];
  assert.equal((correctFixtureTypes(F, { colSegs: S })[0] || {}).rule, 'column');
  assert.equal(correctFixtureTypes(F, { segs: S })[0], null);
});
t('ルール9：種類を手で直した器具は触らない・線の形で決めた器具（howLock）には効く', () => {
  const S = [...sq(0, 0, .5), ...cross(0, 0, .5)];
  assert.equal(correctFixtureTypes([{ t: 'counter', b: [0, 0, .5, .5], edited: true }], { colSegs: S })[0], null);
  assert.equal((correctFixtureTypes([{ t: 'counter', b: [0, 0, .5, .5], edited: true, howLock: true }], { colSegs: S })[0] || {}).rule, 'column');
});
t('ルール9：小便器には掛けない', () => assert.equal(correctFixtureTypes([{ t: 'urinal', b: [0, 0, .5, .5] }], { colSegs: [...sq(0, 0, .5), ...cross(0, 0, .5)] })[0], null));
t('壁の長い線と一辺を共有する柱も柱', () => assert.equal(hasColumnCross([0, 0, .5, .5], [[-3, 0, 4, 0], [.5, 0, .5, .5], [.5, .5, 0, .5], [0, .5, 0, 0], ...cross(0, 0, .5)]), true));
t('マス目で引く見分けでも、壁の長い線と一辺を共有する柱は柱', () => { const c = columnChecker([[-3, 0, 4, 0], [.5, 0, .5, .5], [.5, .5, 0, .5], [0, .5, 0, 0], ...cross(0, 0, .5)]); assert.equal(c([0, 0, .5, .5]), true); });
t('SK には掛けない', () => assert.equal(correctFixtureTypes([{ t: 'slop', b: [0, 0, .5, .5] }], { colSegs: [...sq(0, 0, .5), ...cross(0, 0, .5)] })[0], null));
t('中心線を引いた四角い鉢（中に曲線がある）は柱ではない', () => { const arc = Array.from({ length: 8 }, (_, k) => { const a = k * Math.PI / 4, b = (k + 1) * Math.PI / 4; return [.25 + .15 * Math.cos(a), .25 + .15 * Math.sin(a), .25 + .15 * Math.cos(b), .25 + .15 * Math.sin(b)]; });
  assert.equal(hasColumnCross([0, 0, .5, .5], [...sq(0, 0, .5), ...cross(0, 0, .5), ...arc]), false); });
const arcs = (cx, cy, r, n = 12) => Array.from({ length: n }, (_, k) => { const a = k * 2 * Math.PI / n, b = (k + 1) * 2 * Math.PI / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a), cx + r * Math.cos(b), cy + r * Math.sin(b)]; });
t('ルール10：向かい合う両側に椅子の曲線がある洗面台は机', () => {
  const S = [...sq(0, 0, .8), ...arcs(.4, -.3, .2), ...arcs(.4, 1.1, .2)];
  assert.equal((correctFixtureTypes([{ t: 'counter', b: [0, 0, .8, .8] }], { colSegs: S })[0] || {}).rule, 'table');
});
t('ルール10：片側だけの曲線（壁ぎわ）は机ではない', () => assert.equal(correctFixtureTypes([{ t: 'counter', b: [0, 0, .8, .8] }], { colSegs: [...sq(0, 0, .8), ...arcs(.4, -.3, .2)] })[0], null));
t('ルール10：となりの器具の中の曲線は数えない', () => {
  const S = [...sq(0, 0, .5), ...arcs(-.35, .25, .2), ...arcs(.85, .25, .2)];
  const F = [{ t: 'counter', b: [0, 0, .5, .5] }, { t: 'counter', b: [-.6, 0, -.1, .5] }, { t: 'counter', b: [.6, 0, 1.1, .5] }];
  assert.equal(correctFixtureTypes(F, { colSegs: S })[0], null);
});
t('ルール10：線の形で決めた器具（how）には掛けない', () => assert.notEqual((correctFixtureTypes([{ t: 'counter', b: [0, 0, .8, .8], edited: true, howLock: true, how: 'bowls' }], { colSegs: [...sq(0, 0, .8), ...arcs(.4, -.3, .2), ...arcs(.4, 1.1, .2)] })[0] || {}).rule, 'table'));
t('ルール10：便器には掛けない', () => assert.notEqual((correctFixtureTypes([{ t: 'toilet', b: [0, 0, .8, .8] }], { colSegs: [...arcs(.4, -.3, .2), ...arcs(.4, 1.1, .2)] })[0] || {}).rule, 'table'));
t('曲線のかけらの数え方', () => { const sc = sideCurves([0, 0, .8, .8], arcs(.4, -.3, .2)); assert.ok(sc[0] >= 10); assert.deepEqual(sc.slice(1), [0, 0, 0]); });
t('ルール10：壁側だけ直した机（howLock・how なし）にも掛ける', () => assert.equal((correctFixtureTypes([{ t: 'counter', b: [0, 0, .8, .8], edited: true, howLock: true }], { colSegs: [...sq(0, 0, .8), ...arcs(.4, -.3, .2), ...arcs(.4, 1.1, .2)] })[0] || {}).rule, 'table'));
t('ルール10：キッチンには掛けない', () => assert.notEqual((correctFixtureTypes([{ t: 'kitchen', b: [0, 0, .8, .8] }], { colSegs: [...sq(0, 0, .8), ...arcs(.4, -.3, .2), ...arcs(.4, 1.1, .2)] })[0] || {}).rule, 'table'));
console.log(`column: ${n} 件 通過`);
