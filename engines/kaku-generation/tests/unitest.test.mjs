/* 単位の推定（sw.69）のテスト。実行：node --test tests/
 * エンジン（js/kaku-engine.html）の rgEstimateUnit / rgUnitAnchors は、HTML から
 * 該当部分のソースを取り出してそのまま評価する（コピーを作ると二重管理になるため）。
 * 合わせて、アプリ側の受け渡し（dxf-dims の unitCoef、symscale の unitest 状態）も見る。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { extractDxfDims } from '../js/dxf-dims.js';
import { scaleCheck } from '../js/symscale.js';

/* ===== エンジンの推定（ソースを取り出して評価） ===== */
const html = fs.readFileSync(new URL('../js/kaku-engine.html', import.meta.url), 'utf8');
const normSrc = html.slice(html.indexOf('function norm(s){'), html.indexOf('/* ---- 図面から部屋を拾う ---- */'));
const estSrc = html.slice(html.indexOf('const RG_UFS='), html.indexOf('/* 床の目地・ハッチ'));
assert.ok(normSrc.length > 50 && estSrc.length > 500, 'エンジンから推定のソースを取り出せる');
const { rgEstimateUnit } = new Function(normSrc + '\n' + estSrc + '\nreturn { rgEstimateUnit, rgUnitAnchors };')();

const seg = (ly, x1, y1, x2, y2) => [ly, x1, y1, x2, y2, 7, undefined];
const room = (W, H) => [seg('A-WALL', 0, 0, W, 0), seg('A-WALL', W, 0, W, H), seg('A-WALL', W, H, 0, H), seg('A-WALL', 0, H, 0, 0)];
const doorArc = r => ({ cx: 0, cy: 0, r, sweep: 90, layer: 'A-DOOR' });
const doorLeaf = L => seg('A-DOOR', 0, 0, L, 0);

test('単位推定：m と書きながら cm の数字の図面は cm と推定する（ドア円弧＋扉の線が根拠）', () => {
  const segs = [...room(1100, 700), doorLeaf(90), doorLeaf(90), doorLeaf(90), doorLeaf(90), doorLeaf(90)];
  const arcs = [doorArc(80), doorArc(80), doorArc(70), doorArc(60), doorArc(80)];
  const est = rgEstimateUnit(segs, [], arcs, [], 'm', 1, 'm');
  assert.ok(est, '推定が返る');
  assert.equal(est.to, 'cm');
  assert.equal(est.from, 'm');
  assert.equal(est.coef, 0.01);
  assert.equal(est.n, 10);           /* 円弧5＋扉5 */
  assert.equal(est.kinds.door, 10);
});

test('単位推定：単位が書いていない DXF で今の読みが m の時、係数の基準は mm（1000倍ずれない）', () => {
  /* 宣言単位なし（declaredUnit=''）で m と読めた図面。cm への推定の係数は
   * win.M（0.01）/ base（mm 基準 0.001）＝ 10。base が m（1）だと 0.01 になる（kaku_generation で直した所） */
  const segs = [...room(1100, 700), doorLeaf(90), doorLeaf(90), doorLeaf(90), doorLeaf(90), doorLeaf(90)];
  const arcs = [doorArc(80), doorArc(80), doorArc(70), doorArc(60), doorArc(80)];
  const est = rgEstimateUnit(segs, [], arcs, [], 'm', 1, '');
  assert.ok(est, '推定が返る');
  assert.equal(est.to, 'cm');
  assert.equal(est.coef, 10);
  /* 宣言単位あり（m）の時は今まで通り */
  assert.equal(rgEstimateUnit(segs, [], arcs, [], 'm', 1, 'm').coef, 0.01);
});

test('単位推定：証拠が割れている図面は推定しない（cm の円と dm のドアが競合）', () => {
  const segs = [...room(600, 450)];
  const arcs = [doorArc(8), doorArc(8), doorArc(8), doorArc(8)];        /* dm でだけ 0.8m */
  const circs = Array.from({ length: 5 }, () => ({ cx: 0, cy: 0, r: 12 })); /* cm でだけ直径240mm */
  const est = rgEstimateUnit(segs, [], arcs, circs, 'm', 1, 'm');
  assert.equal(est, null);
});

test('単位推定：証拠が弱い図面は推定しない（ドア円弧2件だけ）', () => {
  const segs = [...room(1100, 700)];
  const est = rgEstimateUnit(segs, [], [doorArc(80), doorArc(80)], [], 'm', 1, 'm');
  assert.equal(est, null);
});

test('単位推定：今の読みで現実の大きさの図面には手を出さない', () => {
  const segs = [...room(11, 7), doorLeaf(0.9), doorLeaf(0.9), doorLeaf(0.9)];
  const arcs = [doorArc(0.8), doorArc(0.8), doorArc(0.8), doorArc(0.8), doorArc(0.8)];
  assert.equal(rgEstimateUnit(segs, [], arcs, [], 'm', 1, 'm'), null);
  /* cm で正しく読めている図面も同じ */
  const segs2 = [...room(1100, 700), doorLeaf(90), doorLeaf(90), doorLeaf(90)];
  assert.equal(rgEstimateUnit(segs2, [], [doorArc(80), doorArc(80), doorArc(80)], [], 'cm', 1, 'cm'), null);
});

test('単位推定：mm と書きながら m の数字の図面は m と推定する（小さすぎる方向）', () => {
  const segs = [...room(11, 7)];
  const arcs = [doorArc(0.8), doorArc(0.8), doorArc(0.9), doorArc(0.8), doorArc(0.8)];
  const est = rgEstimateUnit(segs, [], arcs, [], 'mm', 1, 'mm');
  assert.ok(est, '推定が返る');
  assert.equal(est.to, 'm');
  assert.equal(est.coef, 1000);
});

test('単位推定：円だけの証拠は6件以上そろわないと信じない', () => {
  const segs = [...room(800, 500)];
  const circs5 = Array.from({ length: 5 }, () => ({ cx: 0, cy: 0, r: 12 }));
  assert.equal(rgEstimateUnit(segs, [], [], circs5, 'm', 1, 'm'), null);
  const circs6 = Array.from({ length: 6 }, () => ({ cx: 0, cy: 0, r: 12 }));
  const est = rgEstimateUnit(segs, [], [], circs6, 'm', 1, 'm');
  assert.ok(est && est.to === 'cm' && est.kinds.circ === 6);
});

/* ===== dxf-dims：unitCoef で寸法も同じ物さしにそろえる ===== */
const DXF = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'DIMENSION', '8', 'A-DIM', '70', '0', '10', '0', '20', '0', '13', '0', '23', '0', '14', '100', '24', '0',
  '0', 'ENDSEC', '0', 'EOF'].join('\n');

test('寸法：unitCoef が無い時は今まで通り（宣言 m → 100 単位は 100000mm）', () => {
  const dims = extractDxfDims(DXF);
  assert.equal(dims.length, 1);
  assert.equal(dims[0].value, 100000);
  assert.equal(dims[0].p2.x, 100000);
});

test('寸法：unitCoef 0.01 を掛けると値も定義点も実寸にそろう', () => {
  const dims = extractDxfDims(DXF, { unitCoef: 0.01 });
  assert.equal(dims.length, 1);
  assert.equal(dims[0].value, 1000);
  assert.equal(dims[0].p2.x, 1000);
});

/* ===== symscale：unitest 状態 ===== */
const UE = { coef: 0.01, n: 18, from: 'm', to: 'cm', kinds: { door: 0, win: 0, circ: 18, dim: 0 } };

test('検証：単位を推定で補正した図面は unitest（係数1・根拠の件数つき）', () => {
  const d = { plan: { faces: [] }, dims: [], fixtures: [], furn: [], unitEst: UE };
  const sc = scaleCheck(d);
  assert.equal(sc.state, 'unitest');
  assert.equal(sc.coef, 1);
  assert.equal(sc.autoCoef, 1);
  assert.equal(sc.autoSource, 'unitest');
  assert.equal(sc.n, 18);
  assert.equal(sc.unitEst.from, 'm');
  assert.equal(sc.unitEst.to, 'cm');
});

test('検証：unitest より手入力が優先される（直し方が残る）', () => {
  const d = { plan: { faces: [] }, dims: [], fixtures: [], furn: [], unitEst: UE, scaleUser: 50 };
  const sc = scaleCheck(d);
  assert.equal(sc.state, 'manual');
  assert.equal(sc.coef, 50);
});

test('検証：unitest は寸法の verified より先に出る（補正した理由が伝わる）', () => {
  const d = { plan: { faces: [] }, dims: [{}], dimCheck: { n: 3, median: 1, outliers: [] }, fixtures: [], furn: [], unitEst: UE };
  const sc = scaleCheck(d);
  assert.equal(sc.state, 'unitest');
});

test('検証：unitEst が無い図面の判定は今まで通り', () => {
  const d = { plan: { faces: [] }, dims: [], fixtures: [], furn: [] };
  assert.equal(scaleCheck(d).state, 'unverified');
});
