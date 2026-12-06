/* 家具クラスタ→器具への昇格（js/fixpromote.js）：便所・湯沸室の中で、辞書の形判定が
 * 単独で確定した便器・小便器だけを器具に上げる。洗面器の誤読（三井屋・大天の実測例）
 * を上げないことが要点 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promoteFixtures } from '../js/fixpromote.js';

/* 便所（0〜3m の正方形の面）と事務室（6〜9m）の2面だけの図面 */
const faces = [
  { i: 0, poly: [[0, 0], [3, 0], [3, 3], [0, 3]] },
  { i: 1, poly: [[6, 0], [9, 0], [9, 3], [6, 3]] },
];
const zones = [
  { name: '便所', faces: [0] },
  { name: '事務室', faces: [1] },
];
/* 小便器のクラスタ（420×460mm、中心は便所の中） */
const urinal = (cx = 1.5, cy = 1.5, extra = {}) => ({ b: [cx - 0.21, cy - 0.23, cx + 0.21, cy + 0.23], arcShare: 0.33, ...extra });
const hit = (category = '小便器', extra = {}) => ({ verdict: 'hit', category, score: 0.985, secondScore: 0.932, ...extra });
const run = (clusters, verdicts, over = {}) => promoteFixtures({ clusters, verdicts, zones, faces, fixtures: [], ...over });

test('便所の中の小便器（形が単独で確定）は器具に上がる', () => {
  const out = run([urinal()], [hit()]);
  assert.equal(out.length, 1);
  assert.equal(out[0].t, 'urinal');
  assert.equal(out[0].j, 0);
});

test('女子便所の中の洋式大便器は toilet に上がる', () => {
  const toilet = { b: [1.32, 1.17, 1.68, 1.83], arcShare: 0.64 };
  const out = run([toilet], [hit('洋式大便器', { score: 0.919 })], { zones: [{ name: '女子便所', faces: [0] }, { name: '事務室', faces: [1] }] });
  assert.equal(out.length, 1);
  assert.equal(out[0].t, 'toilet');
});

test('湯沸室も対象（名前の一致）', () => {
  const out = run([urinal()], [hit()], { zones: [{ name: '湯沸室', faces: [0] }, { name: '事務室', faces: [1] }] });
  assert.equal(out.length, 1);
});

test('素の判定が「類似」止まり（三井屋の洗面器の実測形：差0.003＋寸法の安全弁）は上げない', () => {
  const basin = { b: [1.3, 1.25, 1.7, 1.75], arcShare: 0.38 };
  const v = { verdict: 'near', category: '小便器', score: 0.977, secondScore: 0.974, sizeVeto: 'urinal-size' };
  assert.equal(run([basin], [v]).length, 0);
});

test('寸法の安全弁が付いた確定は上げない', () => {
  assert.equal(run([urinal()], [hit('小便器', { sizeVeto: 'urinal-size' })]).length, 0);
});

test('自分の辞書の判定は上げない', () => {
  assert.equal(run([urinal()], [hit('小便器', { mine: true, score: 1 })]).length, 0);
});

test('洗面器など対象外のカテゴリは上げない', () => {
  assert.equal(run([urinal()], [hit('洗面器')]).length, 0);
  assert.equal(run([urinal()], [hit('机・デスク')]).length, 0);
});

test('円だけの輪郭（ボウルだけの抽出、arcShare=1）は上げない', () => {
  assert.equal(run([urinal(1.5, 1.5, { arcShare: 1 })], [hit()]).length, 0);
  assert.equal(run([urinal(1.5, 1.5, { arcShare: null })], [hit()]).length, 0);
});

test('事務室の中の小便器型は上げない（部屋の裏付けが無い）', () => {
  assert.equal(run([urinal(7.5, 1.5)], [hit()]).length, 0);
});

test('壁掛けで面の外（0.2m）でも、便所の面が一番近ければ上がる', () => {
  const out = run([urinal(-0.2, 1.5)], [hit()]);
  assert.equal(out.length, 1);
});

test('他の名前付きゾーンの方が近い時は上げない', () => {
  /* 便所の面まで0.2m、事務室の面まで0.1mの位置（2面の間の帯） */
  const near = [
    { i: 0, poly: [[0, 0], [3, 0], [3, 3], [0, 3]] },
    { i: 1, poly: [[3.3, 0], [6.3, 0], [6.3, 3], [3.3, 3]] },
  ];
  const out = promoteFixtures({ clusters: [urinal(3.2, 1.5)], verdicts: [hit()], zones, faces: near, fixtures: [] });
  assert.equal(out.length, 0);
});

test('便所・湯沸室の名前のゾーンが無い図面では何も上がらない', () => {
  const out = run([urinal()], [hit()], { zones: [{ name: '女子トイレ', faces: [0] }, { name: '事務室', faces: [1] }] });
  assert.equal(out.length, 0);
});

test('既にある器具の箱の中のクラスタは上げない（二重に数えない）', () => {
  const out = run([urinal()], [hit()], { fixtures: [{ b: [1, 1, 2, 2], t: 'counter' }] });
  assert.equal(out.length, 0);
});

test('複数の候補がそれぞれ上がり、番号（j）が保たれる', () => {
  const desk = { b: [6.8, 1.2, 7.6, 1.8], arcShare: 0.05 };
  const out = run([desk, urinal(), urinal(2.2, 1.5)], [hit('机・デスク'), hit(), hit()]);
  assert.deepEqual(out.map(o => o.j), [1, 2]);
});

/* ---- sw.61：洗面器（ボウルだけの円） ---- */
/* 462×462 の円だけのクラスタ（中心は便所の中） */
const bowl = (cx = 1.5, cy = 1.5, extra = {}) => ({ b: [cx - 0.231, cy - 0.231, cx + 0.231, cy + 0.231], arcShare: 1, closed: true, ...extra });
const bowlVerdict = (extra = {}) => ({ verdict: 'near', category: '小便器', score: 0.962, secondScore: 0.953, sizeVeto: 'urinal-size', ...extra });

test('便所の中のボウルだけの円（462mm・類似＋安全弁）は洗面器に上がる', () => {
  const out = run([bowl()], [bowlVerdict()]);
  assert.equal(out.length, 1);
  assert.equal(out[0].t, 'counter');
  assert.equal(out[0].category, '洗面器');
});

test('通り芯の丸印（600×600）は、同じ判定でも大きさの帯で外れる', () => {
  const bubble = { b: [1.2, 1.2, 1.8, 1.8], arcShare: 1, closed: true };
  assert.equal(run([bubble], [bowlVerdict()]).length, 0);
});

test('円でも短辺407mm（帯の外・三井屋型）は上がらない', () => {
  const m = { b: [1.3, 1.25, 1.707, 1.75], arcShare: 1, closed: true };
  assert.equal(run([m], [bowlVerdict()]).length, 0);
});

test('洗面器：寸法の安全弁が無い類似は上げない', () => {
  assert.equal(run([bowl()], [bowlVerdict({ sizeVeto: null })]).length, 0);
});

test('洗面器：便所の外（事務室の中）の円は上がらない', () => {
  assert.equal(run([bowl(7.5, 1.5)], [bowlVerdict()]).length, 0);
});

/* ---- sw.61：流し台（読めない双子） ---- */
/* 445×707・円弧0.14・閉・判定不明 */
const sinkC = (cx, cy) => ({ b: [cx - 0.2225, cy - 0.3535, cx + 0.2225, cy + 0.3535], arcShare: 0.14, closed: true });
const unknown = () => ({ verdict: 'unknown', category: null, score: 0 });
const yuFaces = [
  { i: 0, poly: [[0, 0], [3, 0], [3, 3], [0, 3]] },
  { i: 1, poly: [[6, 0], [9, 0], [9, 3], [6, 3]] },
];
const yuZones = [{ name: '湯沸室', faces: [0] }, { name: '事務室', faces: [1] }];

test('流し台：湯沸室の面のそばの双子だけが上がる（相方は裏付けなし）', () => {
  const out = promoteFixtures({ clusters: [sinkC(1.5, 1.5), sinkC(7.5, 1.5)], verdicts: [unknown(), unknown()], zones: yuZones, faces: yuFaces, fixtures: [] });
  assert.equal(out.length, 1);
  assert.equal(out[0].j, 0);
  assert.equal(out[0].t, 'sink');
  assert.equal(out[0].category, '流し台');
});

test('流し台：面が取れていなくても湯沸室の文字が近ければ上がる', () => {
  const texts = [{ t: '湯沸室', x: 7.5, y: 2.2 }];
  const out = promoteFixtures({ clusters: [sinkC(1.5, 1.5), sinkC(7.5, 1.5)], verdicts: [unknown(), unknown()], zones: yuZones, faces: yuFaces, fixtures: [], texts });
  assert.equal(out.length, 2);
});

test('流し台：双子がいなければ上がらない', () => {
  const out = promoteFixtures({ clusters: [sinkC(1.5, 1.5)], verdicts: [unknown()], zones: yuZones, faces: yuFaces, fixtures: [] });
  assert.equal(out.length, 0);
});

test('流し台：判定が不明でない同型は上がらない', () => {
  const out = promoteFixtures({ clusters: [sinkC(1.5, 1.5), sinkC(1.5, 2.2)], verdicts: [bowlVerdict(), bowlVerdict()], zones: yuZones, faces: yuFaces, fixtures: [] });
  assert.equal(out.length, 0);
});

test('大きな不明クラスタ（洗面化粧台の合体 1316×1684）は上がらない', () => {
  const big = { b: [0.8, 0.6, 2.116, 2.284], arcShare: 0.36, closed: true };
  assert.equal(run([big], [unknown()]).length, 0);
});

/* ---- sw.66：洗面器（水栓付き壁掛け） ---- */
/* 女子トイレ（0〜3m の面）と事務所（10〜13m）の2面。トイレ改修の図面の実測配置：
 * 洗面器の中心は女子トイレの面から 0.52〜0.64m、事務所までは 8m 以上 */
const fbFaces = [
  { i: 0, poly: [[0, 0], [3, 0], [3, 3], [0, 3]] },
  { i: 1, poly: [[10, 0], [13, 0], [13, 3], [10, 3]] },
];
const fbZones = [{ name: '女子トイレ', faces: [0] }, { name: '事務所', faces: [1] }];
/* 407×500・円弧0.38・閉。中心は面の左 0.6m（面まで 0.6m） */
const faucetBasin = (cx = -0.6, cy = 1.5) => ({ b: [cx - 0.2035, cy - 0.25, cx + 0.2035, cy + 0.25], arcShare: 0.38, closed: true });
const faucetVerdict = (extra = {}) => ({ verdict: 'hit', category: '洗面器', score: 0.938, faucet: true, ...extra });
const runFb = (clusters, verdicts, over = {}) => promoteFixtures({ clusters, verdicts, zones: fbZones, faces: fbFaces, fixtures: [], ...over });

test('水栓付き洗面器（女子トイレの面から0.6m）は counter に上がる', () => {
  const out = runFb([faucetBasin()], [faucetVerdict()]);
  assert.equal(out.length, 1);
  assert.equal(out[0].t, 'counter');
  assert.equal(out[0].category, '洗面器');
});

test('水栓の印が無い素の確定・洗面器は上がらない（本社改修の図面 U147 の実測形）', () => {
  const v = { verdict: 'hit', category: '洗面器', score: 0.953 };
  assert.equal(runFb([faucetBasin()], [v]).length, 0);
});

test('水栓付きでも面から0.8m（上限0.7の外）は上がらない', () => {
  assert.equal(runFb([faucetBasin(-0.8)], [faucetVerdict()]).length, 0);
});

test('水栓付きでも他の名前付きゾーンの面の方が近ければ上がらない', () => {
  const near = [
    { i: 0, poly: [[0, 0], [3, 0], [3, 3], [0, 3]] },
    { i: 1, poly: [[3.4, 0], [6.4, 0], [6.4, 3], [3.4, 3]] },
  ];
  /* 中心 (3.25, 1.5)：女子トイレまで 0.25m、事務所まで 0.15m */
  const out = promoteFixtures({ clusters: [faucetBasin(3.25)], verdicts: [faucetVerdict()], zones: fbZones, faces: near, fixtures: [] });
  assert.equal(out.length, 0);
});

test('トイレ・洗面の名前のゾーンが無い図面では水栓付きでも上がらない', () => {
  const out = runFb([faucetBasin()], [faucetVerdict()], { zones: [{ name: '事務室', faces: [0] }, { name: '事務所', faces: [1] }] });
  assert.equal(out.length, 0);
});

test('水栓の印があっても「類似」に落とされた判定（素の四角ガード）は上げない', () => {
  const v = faucetVerdict({ verdict: 'near', capped: true, rawVerdict: 'hit' });
  assert.equal(runFb([faucetBasin()], [v]).length, 0);
});

test('便所の名前のゾーンでも水栓付き洗面器は上がる（鍵の名前は広げた範囲）', () => {
  const out = run([faucetBasin(1.5, 1.5)], [faucetVerdict()]);
  assert.equal(out.length, 1);
  assert.equal(out[0].t, 'counter');
});

/* ---- SK（真ん中に排水口の丸）・流し台の写し（2026-11-30） ---- */
const skC = (cx, cy, drain = 36) => ({ b: [cx - 0.235, cy - 0.252, cx + 0.235, cy + 0.252], arcShare: 0.08, closed: true, drain });
const chairV = () => ({ verdict: 'near', category: '椅子', score: 0.98 });

test('SK：真ん中に排水口の丸がある角の丸い四角は、部屋の名前が無くても SK に上がる', () => {
  const out = promoteFixtures({ clusters: [skC(20, 20)], verdicts: [chairV()], zones: [], faces: [], fixtures: [] });
  assert.equal(out.length, 1); assert.equal(out[0].t, 'slop');
});

test('SK：排水口の丸が無い同じ大きさの物（椅子）は上げない', () => {
  assert.equal(promoteFixtures({ clusters: [skC(20, 20, 0)], verdicts: [chairV()], zones: [], faces: [], fixtures: [] }).length, 0);
});

test('流し台の写し：湯沸室で上げた流し台と同じ形は、部屋の外でも流し台に上がる（事務室の中は上げない）', () => {
  const c = (cx, cy) => ({ ...sinkC(cx, cy), n: 44 });
  const out = promoteFixtures({ clusters: [c(1.5, 1.5), c(7.5, 1.5), c(30, 30)], verdicts: [unknown(), unknown(), unknown()], zones: yuZones, faces: yuFaces, fixtures: [] });
  assert.deepEqual(out.map(o => o.j).sort(), [0, 2]);
});

/* ---- kaku_generation からの移植（2026-12-01）：先に上げた箱も taken に入れる ---- */
test('水栓付き洗面器：同じ洗面器の重なったクラスタは二重に上がらない', () => {
  /* ボウル＋水栓の2つのクラスタ（中心が 5cm だけずれた同じ洗面器） */
  const out = runFb([faucetBasin(-0.6, 1.5), faucetBasin(-0.55, 1.5)], [faucetVerdict(), faucetVerdict()]);
  assert.equal(out.length, 1);
  assert.equal(out[0].j, 0);
});

test('既にある器具の中心がクラスタの箱の中にある物も上げない（逆向きの数え直し）', () => {
  const big = { b: [1.0, 1.0, 2.0, 2.0], arcShare: 0.33 };
  const out = run([big], [hit()], { fixtures: [{ b: [1.1, 1.1, 1.3, 1.3], t: 'counter' }] });
  assert.equal(out.length, 0);
});
