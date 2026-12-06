/* 疎な小記号の候補化（js/sparsecand.js）：閉じた輪郭＋寸法の帯だけで拾い、
 * 判定は要確認止まり。実例は日本モウルド現況図の洗面台 490×500（破線で描かれ
 * 実線プールに無い）と流し台 505×1200（底辺が長い線の一区間を共有し、家具検出の
 * 成分では巨大な塊に合体する）。記録：work/manuscmp/ABSORB2_2026-12-06.md */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectSparseCandidates } from '../js/sparsecand.js';
import { classifyCluster } from '../js/symdict.js';
import { buildReviewQueue } from '../js/review.js';

/* 洗面台 490×500：破線（dsegs）だけで描かれた閉じた四角＋仕切り線1本 */
const basinDsegs = [
  [0, 0, 0.49, 0], [0, 0.5, 0, 0], [0, 0.5, 0.49, 0.5], [0.49, 0.5, 0.49, 0],
  [0.42, 0, 0.42, 0.5],
];
/* 流し台 505×1200：底辺は長い線（1.855m）の一区間。右辺は2本に分かれ、
 * 内側に小さい線（シンクの内形）がある */
const sinkSegs = [
  [0, 0, 0, 1.2], [0, 1.2, 0.505, 1.2],
  [0.505, 0, 0.505, 0.42], [0.505, 0.42, 0.505, 1.2],
  [-0.5, 0, 1.355, 0],
  [0.495, 0.42, 0.495, 0.44],
];

test('破線で描かれた洗面台 490×500 が候補になる（実線プールに輪郭が無い形）', () => {
  const out = detectSparseCandidates({ segs: [], dsegs: basinDsegs });
  assert.equal(out.length, 1);
  assert.equal(out[0].sparse, 'basin');
  assert.deepEqual(out[0].b, [0, 0, 0.49, 0.5]);
  assert.equal(out[0].short, 490);
  assert.equal(out[0].long, 500);
  assert.equal(out[0].closed, true);
});

test('長い線と底辺を共有する流し台 505×1200 が候補になる（成分では合体する形）', () => {
  const out = detectSparseCandidates({ segs: sinkSegs, dsegs: [] });
  assert.equal(out.length, 1);
  assert.equal(out[0].sparse, 'sink');
  assert.deepEqual(out[0].b, [0, 0, 0.505, 1.2]);
  assert.equal(out[0].short, 505);
  assert.equal(out[0].long, 1200);
});

test('内側の線が無い四角（柱・表のセル）は候補にならない', () => {
  const sq = [[0, 0, 0.5, 0], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0, 0.5], [0, 0.5, 0, 0]];
  assert.equal(detectSparseCandidates({ segs: sq }).length, 0);
});

test('帯の外の大きさ（1000×1000）は内側の線があっても候補にならない', () => {
  const sq = [[0, 0, 1, 0], [1, 0, 1, 1], [1, 1, 0, 1], [0, 1, 0, 0], [0.5, 0, 0.5, 1]];
  assert.equal(detectSparseCandidates({ segs: sq }).length, 0);
});

test('既にある器具と重なる輪郭は候補にならない（二重に数えない）', () => {
  const out = detectSparseCandidates({ segs: [], dsegs: basinDsegs, fixtures: [{ b: [0, 0, 0.49, 0.5] }] });
  assert.equal(out.length, 0);
});

test('既にある家具候補と重なる輪郭も候補にならない', () => {
  const out = detectSparseCandidates({ segs: sinkSegs, furn: [{ b: [0, 0, 0.505, 1.2] }] });
  assert.equal(out.length, 0);
});

test('輪郭化の材料から外れる長い線（2.2m超）だけが底辺の時は閉じない（絞りの範囲）', () => {
  const segs = sinkSegs.map(s => (s[0] === -0.5 ? [-1.5, 0, 1.6, 0] : s));
  assert.equal(detectSparseCandidates({ segs }).length, 0);
});

test('辞書判定：sparse の印がある候補は確定にせず、カテゴリだけ類似で出す', () => {
  const c = { b: [0, 0, 0.49, 0.5], short: 490, long: 500, arcShare: 0, closed: true, dividers: 1, n: 5, sparse: 'basin' };
  const r = classifyCluster(c, []);
  assert.equal(r.verdict, 'near');
  assert.equal(r.category, '洗面器');
  assert.equal(r.sparse, 'basin');
  const s = classifyCluster({ ...c, short: 505, long: 1200, sparse: 'sink' }, []);
  assert.equal(s.verdict, 'near');
  assert.equal(s.category, '流し台');
  /* 文脈があっても確定に上げない */
  const withCtx = classifyCluster(c, [], { wet: false, desk: true, rep: true, office: true, anchor: true }, 1, false);
  assert.equal(withCtx.verdict, 'near');
  assert.equal(withCtx.category, '洗面器');
});

test('確認リスト：sparse の候補は「要確認」の状態で出て、通常の家具候補は「類似」のまま', () => {
  const q = buildReviewQueue({
    fixtures: [],
    furn: [
      { j: 0, b: [0, 0, 0.49, 0.5], category: '洗面器', score: 0, second: null, secondScore: 0, sizeVeto: null, sparse: 'basin', state: 'check', decision: null },
      { j: 1, b: [2, 2, 2.4, 2.5], category: '小便器', score: 0.93, second: '椅子', secondScore: 0.9, sizeVeto: null, decision: null },
    ],
    faces: [], fixNames: {}, countableTypes: [],
  });
  const items = q.rows.map(r => r.item || r.items[0]);
  const sp = items.find(i => i.key === 0), nm = items.find(i => i.key === 1);
  assert.equal(sp.state, 'check');
  assert.match(sp.reason, /閉じた輪郭と寸法/);
  assert.equal(nm.state, 'near');
});
