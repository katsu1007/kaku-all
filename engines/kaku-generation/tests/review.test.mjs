/* 確認の流れ（js/review.js）のテスト：状態の写し・キューの組み立てと並び・
 * 指紋の引き継ぎ（複数候補は引き継がない）・まとめ判断の材料・却下の記録。
 * 設計：むぎ側の設計メモ（ADOPTION_DESIGN） */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fixtureState, faceState, buildReviewQueue, typeCandidates,
  fxFingerprint, furnFingerprint, carryFixtureDecisions,
  withFxDecision, withFurnDecision, withFaceDecision,
  rejectedFxKeys, adoptedFxType, fxDecision, emptyReview, shiftFxDecisions,
  pastFurnKey, matchPastVerdicts,
} from '../js/review.js';

const FN = { toilet: '便器', urinal: '小便器', counter: '洗面台', sink: '手洗器・流し', bath: '浴槽', kitchen: 'キッチン', other: '器具ではない' };
const COUNTABLE = ['toilet', 'urinal', 'counter', 'sink', 'slop', 'trough', 'bath', 'kitchen'];

/* ---------- 状態の写し：器具 ---------- */
test('器具の状態：形の裏付けは確定、寸法だけは類似、辞書不明＋ルールだけは要確認', () => {
  assert.equal(fixtureState({ verdict: 'hit', shape: 'jbowl' }), 'confirmed');
  assert.equal(fixtureState({ verdict: 'hit', shape: 'promote' }), 'confirmed');
  assert.equal(fixtureState({ verdict: 'hit', shapeBased: true }), 'confirmed');
  assert.equal(fixtureState({ verdict: 'hit', tankBand: true }), 'confirmed');
  assert.equal(fixtureState({ verdict: 'hit', context: 'chair' }), 'confirmed');
  assert.equal(fixtureState({ verdict: 'hit' }), 'near');                       // 寸法だけの検出
  assert.equal(fixtureState({ verdict: 'near' }), 'near');
  assert.equal(fixtureState({ verdict: 'unknown' }), 'check');
  assert.equal(fixtureState({ verdict: 'unknown', tfShown: true }), 'check');  // ルールだけで種別が付いた物
  assert.equal(fixtureState({ verdict: 'near', tfShown: true }), 'near');       // 表示種別を変えた物
  assert.equal(fixtureState({ verdict: 'hit', shapeBased: true, tfConfirm: true }), 'near');  // 要確認の印は確定にしない
  assert.equal(fixtureState({ verdict: 'hit', edited: true }), null);           // 人が直した物は出さない
  assert.equal(fixtureState({ verdict: 'hit', mine: true }), null);             // 自分の辞書も判断済み扱い
});

/* ---------- 状態の写し：区画 ---------- */
test('区画の状態：直接の根拠は確定、ゾーンだけ・保留は類似、根拠なしは要確認', () => {
  assert.equal(faceState({ judge: 'room', why: ['名前'] }), 'confirmed');
  assert.equal(faceState({ judge: 'room', why: ['器具', 'ドア'] }), 'confirmed');
  assert.equal(faceState({ judge: 'room', why: ['ゾーン'] }), 'near');
  assert.equal(faceState({ judge: 'hold', why: ['ゾーン'] }), 'near');
  assert.equal(faceState({ judge: 'unknown', why: [] }), 'check');
  assert.equal(faceState({ judge: 'unknown', why: ['ラベル帯'] }), 'check');
  assert.equal(faceState({ judge: 'out', why: [] }), null);
});

/* ---------- キューの組み立て ---------- */
const fxE = (k, over = {}) => ({ k, b: [k, 0, k + 1, 1], t: 'counter', shown: 'counter', verdict: 'near', category: '机・デスク', score: 0.95, ...over });
const faceE = (i, over = {}) => ({ i, supp: false, judge: 'unknown', why: [], area: 5, name: '', ...over });

test('キュー：確定の器具と確定のエンジン区画は出ない。補足の確定は出る', () => {
  const q = buildReviewQueue({
    fixNames: FN, countableTypes: COUNTABLE,
    fixtures: [fxE(0, { verdict: 'hit', shape: 'jbowl' }), fxE(1)],
    faces: [faceE(1, { judge: 'room', why: ['名前'] }), faceE(2, { judge: 'room', why: ['器具'], supp: true, area: 3 })],
    furn: [],
  });
  assert.equal(q.remaining, 2);
  assert.equal(q.counts.fx, 1);
  assert.equal(q.counts.face, 1);
});

test('キュー：並びは器具（要確認→類似・明細に効く物から）→区画（状態順・広い順）', () => {
  const q = buildReviewQueue({
    fixNames: FN, countableTypes: COUNTABLE,
    fixtures: [
      fxE(5, { verdict: 'near', shown: 'other', t: 'other' }),                  // 類似・明細に効かない
      fxE(3, { verdict: 'unknown', shown: 'urinal', t: 'toilet', tfShown: true }), // 要確認
      fxE(4, { verdict: 'near', shown: 'toilet' }),                              // 類似・明細に効く
    ],
    faces: [
      faceE(10, { judge: 'room', why: ['ゾーン'], area: 2 }),                    // 類似・狭い
      faceE(11, { judge: 'unknown', why: [], area: 1 }),                         // 要確認
      faceE(12, { judge: 'room', why: ['ゾーン'], area: 9 }),                    // 類似・広い
    ],
    furn: [],
  });
  const flat = q.rows.flatMap(r => r.type === 'item' ? [r.item] : r.items);
  assert.deepEqual(flat.map(i => [i.kind, i.key]), [['fx', 3], ['fx', 4], ['fx', 5], ['face', 11], ['face', 12], ['face', 10]]);
});

test('キュー：同じ署名は束ねる。反対証拠（接戦・大きさの印）は見出しに残る', () => {
  const booth = k => fxE(k, { shown: 'toilet', category: 'キッチン・洗濯設備', score: 0.98, tfShown: true, tfRule: 'booth-toilet' });
  const q = buildReviewQueue({
    fixNames: FN, countableTypes: COUNTABLE,
    fixtures: [booth(7), booth(8), booth(9), fxE(10, { category: '小便器', score: 0.977, second: '洋式大便器', secondScore: 0.974, sizeVeto: 'urinal-size' })],
    faces: [], furn: [],
  });
  assert.equal(q.remaining, 4);
  const g = q.rows.find(r => r.type === 'group');
  assert.ok(g && g.items.length === 3);
  const single = q.rows.find(r => r.type === 'item');
  assert.match(single.item.counter, /接戦/);
  assert.match(single.item.counter, /urinal-size/);
});

test('キュー：器具と家具側の候補は混ぜて並べない（束ねが途中で切れない）', () => {
  const booth = k => fxE(k, { shown: 'toilet', category: 'キッチン・洗濯設備', score: 0.98, tfShown: true, tfRule: 'booth-toilet' });
  const q = buildReviewQueue({
    fixNames: FN, countableTypes: COUNTABLE,
    fixtures: [booth(7), booth(8), booth(9)],
    faces: [],
    furn: [{ j: 7, b: [0, 0, 1, 1], category: '小便器', score: 0.97, second: '洋式大便器', secondScore: 0.96 }],
  });
  const g = q.rows.find(r => r.type === 'group');
  assert.ok(g && g.items.length === 3 && g.kind === 'fx', 'ブース便器3件が1つの束ねになる');
});

test('キュー：判断済みは残数から外れ、done に出る（取り消し用）', () => {
  const q = buildReviewQueue({
    fixNames: FN, countableTypes: COUNTABLE,
    fixtures: [fxE(1, { decision: { d: 'adopt', t: 'toilet', at: 1 } }), fxE(2)],
    faces: [faceE(3, { judge: 'room', why: ['ゾーン'], decision: { d: 'reject', at: 1 } })],
    furn: [{ j: 5, b: [0, 0, 1, 1], category: '小便器', score: 0.97, decision: { d: 'reject', at: 1 } }],
  });
  assert.equal(q.remaining, 1);
  assert.equal(q.done.length, 3);
});

/* ---------- 種類の候補 ---------- */
test('種類の候補：辞書の1位・2位が先、接戦では洗面器・手洗いも上位に', () => {
  const c = typeCandidates({ category: '小便器', second: '洋式大便器', score: 0.977, secondScore: 0.974 }, ['toilet', 'urinal', 'counter', 'sink', 'bath']);
  assert.deepEqual(c.slice(0, 4), ['urinal', 'toilet', 'counter', 'sink']);
  const c2 = typeCandidates({ category: '浴槽', score: 0.98 }, ['toilet', 'urinal', 'counter', 'sink', 'bath']);
  assert.equal(c2[0], 'bath');
});

/* ---------- 指紋と引き継ぎ ---------- */
test('指紋：mmに丸めた外形＋種類＋出どころ。座標が同じなら一致する', () => {
  const a = { b: [1.0004, 2, 3, 4], t: 'toilet', src: 'rescue' };
  const b = { b: [1.0001, 2, 3, 4], t: 'toilet', src: 'rescue' };
  assert.equal(fxFingerprint(a), fxFingerprint(b));
  assert.notEqual(fxFingerprint(a), fxFingerprint({ ...b, t: 'urinal' }));
  assert.equal(fxFingerprint({ t: 'toilet' }), null);
});

test('引き継ぎ：指紋が完全一致した器具の判断だけが移る', () => {
  const oldFx = [{ b: [0, 0, 1, 1], t: 'counter' }, { b: [5, 5, 6, 6], t: 'toilet' }];
  const review = withFxDecision(withFxDecision(emptyReview(), 0, { d: 'adopt', t: 'toilet', at: 1 }), 1, { d: 'reject', at: 2 });
  const newFx = [{ b: [9, 9, 9.5, 9.5], t: 'urinal' }, { b: [0, 0, 1, 1], t: 'counter' }, { b: [5, 5, 6, 6], t: 'toilet' }];
  const c = carryFixtureDecisions(review, oldFx, [], newFx, []);
  assert.equal(c.fx[1].t, 'toilet');
  assert.equal(c.fx[2].d, 'reject');
  assert.equal(Object.keys(c.fx).length, 2);
});

test('引き継ぎ：同じ指紋が新しい側に2件あれば、どれか決められないので移さない', () => {
  const oldFx = [{ b: [0, 0, 1, 1], t: 'counter' }];
  const review = withFxDecision(emptyReview(), 0, { d: 'adopt', t: 'toilet', at: 1 });
  const newFx = [{ b: [0, 0, 1, 1], t: 'counter' }, { b: [0, 0, 1, 1], t: 'counter' }];
  const c = carryFixtureDecisions(review, oldFx, [], newFx, []);
  assert.deepEqual(c.fx, {});
});

test('引き継ぎ：家具側の採用は器具として足す指示になり、却下は候補の判断として移る', () => {
  const oldV = [{ j: 5, b: [0, 0, 0.4, 0.5], category: '小便器' }, { j: 6, b: [3, 3, 3.4, 3.5], category: '小便器' }];
  let review = withFurnDecision(emptyReview(), 5, { d: 'adopt', t: 'counter', at: 1 });
  review = withFurnDecision(review, 6, { d: 'reject', at: 2 });
  const newV = [{ j: 9, b: [0, 0, 0.4, 0.5], category: '小便器' }, { j: 10, b: [3, 3, 3.4, 3.5], category: '小便器' }];
  const c = carryFixtureDecisions(review, [], oldV, [], newV);
  assert.deepEqual(c.adoptFurn, [{ j: 9, t: 'counter', b: [0, 0, 0.4, 0.5] }]);
  assert.equal(c.furn[10].d, 'reject');
});

/* ---------- 判断の記録 ---------- */
test('判断の記録：却下の集合と採用の種類が取れる。元は書き換えない', () => {
  const r0 = emptyReview();
  const r1 = withFxDecision(r0, 3, { d: 'reject', at: 1 });
  const r2 = withFxDecision(r1, 4, { d: 'adopt', t: 'urinal', at: 2 });
  assert.deepEqual([...rejectedFxKeys(r2)], [3]);
  assert.equal(adoptedFxType(r2, 4), 'urinal');
  assert.equal(adoptedFxType(r2, 3), null);
  assert.equal(fxDecision(r0, 3), null);
  const r3 = withFxDecision(r2, 3, null);
  assert.deepEqual([...rejectedFxKeys(r3)], []);
  const r4 = withFaceDecision(r3, 'p2', { d: 'adopt', at: 3 });
  assert.equal(r4.faces.p2.d, 'adopt');
});

/* ---------- 器具を消した時の番号の詰め直し（こちらで足した） ---------- */
test('器具を消すと、後ろの判断が隣にずれない', () => {
  const R = { fx: { 1: { d: 'reject' }, 2: { d: 'adopt', t: 'toilet' }, 5: { d: 'reject' } }, furn: {}, faces: {}, zones: {} };
  const R2 = shiftFxDecisions(R, new Set([2]));
  assert.deepEqual(Object.keys(R2.fx).sort(), ['1', '4']);
  assert.equal(R2.fx[4].d, 'reject');
  const R3 = shiftFxDecisions(R, new Set([0, 3]));
  assert.deepEqual(R3.fx, { 0: { d: 'reject' }, 1: { d: 'adopt', t: 'toilet' }, 3: { d: 'reject' } });
  assert.equal(shiftFxDecisions(null, new Set([1])), null);
});

test('家具側の採用は、読み直しで器具を足す指示と一緒に判断も残す', () => {
  const b = [0, 0, 0.4, 0.5];
  const old = { fx: {}, furn: { 3: { d: 'adopt', t: 'counter', at: 1 } } };
  const out = carryFixtureDecisions(old, [], [{ j: 3, b, category: '洗面器' }], [], [{ j: 7, b, category: '洗面器' }]);
  assert.equal(out.adoptFurn.length, 1);
  assert.equal(out.furn[7].d, 'adopt');
});

/* ---------- 金額への効き方（実装1：直結する物を先に聞く） ---------- */
test('キュー：器具と家具側の候補は金額に直結、区画は後回し可。内訳が返る', () => {
  const q = buildReviewQueue({
    fixNames: FN, countableTypes: COUNTABLE,
    fixtures: [fxE(1), fxE(2, { verdict: 'unknown', shown: 'urinal' })],
    faces: [faceE(3), faceE(4, { judge: 'room', why: ['ゾーン'] })],
    furn: [{ j: 5, b: [0, 0, 1, 1], category: '小便器', score: 0.97 }],
  });
  assert.equal(q.tiers.money, 3);
  assert.equal(q.tiers.later, 2);
  const flat = q.rows.flatMap(r => r.type === 'item' ? [r.item] : r.items);
  assert.deepEqual(flat.map(i => i.money), [true, true, true, false, false]);
});

/* ---------- 過去の判定（チェックパック）との照合（実装2） ---------- */
test('過去判定のキー：家具側は外形だけで、辞書カテゴリの変化に左右されない', () => {
  const c = { b: [1.0004, 2, 3, 4] };
  assert.equal(pastFurnKey(c), '1000|2000|3000|4000');
  assert.equal(pastFurnKey({}), null);
});

test('過去判定：器具は指紋の完全一致だけが決着する（採用・却下）', () => {
  const fpA = fxFingerprint({ b: [0, 0, 1, 1], t: 'counter', src: 'rescue' });
  const fpB = fxFingerprint({ b: [5, 5, 6, 6], t: 'toilet', src: 'engine' });
  const past = [
    { kind: 'fx', fp: fpA, d: 'adopt', t: 'toilet', ref: 'sample5-F6' },
    { kind: 'fx', fp: fpB, d: 'reject', ref: 'sample5-F0' },
    { kind: 'fx', fp: 'no-such', d: 'adopt', t: 'toilet', ref: 'x' },
  ];
  const m = matchPastVerdicts(past, [{ k: 3, fp: fpA }, { k: 4, fp: fpB }, { k: 5, fp: 'other' }], []);
  assert.deepEqual(m.fx[3], { d: 'adopt', t: 'toilet', ref: 'sample5-F6' });
  assert.deepEqual(m.fx[4], { d: 'reject', t: null, ref: 'sample5-F0' });
  assert.equal(m.fx[5], undefined);
});

test('過去判定：同じ指紋が今の読み取りに2件あれば自動にしない。過去側で判断が割れても自動にしない', () => {
  const fp = fxFingerprint({ b: [0, 0, 1, 1], t: 'counter', src: 'rescue' });
  const dup = matchPastVerdicts([{ kind: 'fx', fp, d: 'adopt', t: 'toilet', ref: 'a' }], [{ k: 1, fp }, { k: 2, fp }], []);
  assert.deepEqual(dup.fx, {});
  const conflict = matchPastVerdicts([
    { kind: 'fx', fp, d: 'adopt', t: 'toilet', ref: 'a' },
    { kind: 'fx', fp, d: 'reject', ref: 'b' },
  ], [{ k: 1, fp }], []);
  assert.deepEqual(conflict.fx, {});
});

test('過去判定：家具側の採用は器具として足す指示に、却下は候補の却下になる', () => {
  const key = pastFurnKey({ b: [0, 0, 0.5, 0.4] });
  const past = [
    { kind: 'furn', fp: key, d: 'adopt', t: 'counter', ref: 'sample5-U5' },
    { kind: 'furn', fp: pastFurnKey({ b: [9, 9, 9.3, 11.5] }), d: 'reject', ref: 'チェックパック6 #9' },
  ];
  const m = matchPastVerdicts(past, [], [
    { j: 5, key, b: [0, 0, 0.5, 0.4], category: '洗面器' },
    { j: 8, key: pastFurnKey({ b: [9, 9, 9.3, 11.5] }), b: [9, 9, 9.3, 11.5], category: 'アコーディオンドア' },
  ]);
  assert.deepEqual(m.adoptFurn, [{ j: 5, t: 'counter', b: [0, 0, 0.5, 0.4], ref: 'sample5-U5', category: '洗面器' }]);
  assert.deepEqual(m.furn[8], { d: 'reject', ref: 'チェックパック6 #9' });
});

test('過去判定：器具と家具側でキーの形が違えば混ざらない', () => {
  const fpFx = fxFingerprint({ b: [0, 0, 1, 1], t: 'counter', src: 'rescue' });
  const m = matchPastVerdicts([{ kind: 'furn', fp: fpFx, d: 'reject', ref: 'x' }], [{ k: 1, fp: fpFx }], []);
  assert.deepEqual(m.fx, {});
  assert.deepEqual(m.furn, {});
});
