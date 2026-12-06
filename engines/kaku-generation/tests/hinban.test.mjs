/* 品番の通り道（js/hinban.js）：マスターの品番→明細の行→3Dの表示。
 * 大事なのは「品番を写してよいのは仕上げ材だけ」「行の品番がマスターより優先」「無い時は ''（＝品番未設定）」。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CODE_CATS, normCodes, codesOfItem, codeOfItem, lineCodeFor, lineCodeIs, finCode } from '../js/hinban.js';

test('マスター項目の品番：前後の空白を取り、無ければ空', () => {
  assert.equal(codeOfItem({ code: ' SP-2801 ' }), 'SP-2801');
  assert.equal(codeOfItem({ code: '' }), '');
  assert.equal(codeOfItem({}), '');
  assert.equal(codeOfItem(null), '');
  assert.equal(codeOfItem(undefined), '');
});

test('行に写してよい品番：材料で仕上げの区分（床・壁・天井・巾木）だけ', () => {
  for (const cat of CODE_CATS) assert.equal(lineCodeFor({ kind: 'mat', cat, code: 'X1' }), 'X1', cat);
  /* 手間・下地・解体などは写さない（品番の欄を出せる行の決まり＝hasCode と同じ） */
  assert.equal(lineCodeFor({ kind: 'labor', cat: 'floor', code: 'X1' }), '');
  assert.equal(lineCodeFor({ kind: 'mat', cat: 'board', code: 'X1' }), '');
  assert.equal(lineCodeFor({ kind: 'mat', cat: 'demoF', code: 'X1' }), '');
  assert.equal(lineCodeFor({ kind: 'mat', cat: 'custom', code: 'X1' }), '');
  assert.equal(lineCodeFor({ kind: 'mat', cat: 'floor' }), '');
  assert.equal(lineCodeFor(null), '');
});

test('品番の保存値を配列にそろえる：文字列は1件、配列は中身、空白と重なりは落とす', () => {
  assert.deepEqual(normCodes('SP-2801'), ['SP-2801']);
  assert.deepEqual(normCodes(' SP-2801 '), ['SP-2801']);
  assert.deepEqual(normCodes(['SP-2801', ' SP-2802 ', '', 'SP-2801']), ['SP-2801', 'SP-2802']);
  assert.deepEqual(normCodes(''), []);
  assert.deepEqual(normCodes([]), []);
  assert.deepEqual(normCodes(null), []);
  assert.deepEqual(normCodes(undefined), []);
});

test('項目の品番の一覧：codes（複数）と code（昔の形）の両方を見て、代表は先頭', () => {
  assert.deepEqual(codesOfItem({ codes: ['SP-2801', 'SP-2802'] }), ['SP-2801', 'SP-2802']);
  assert.deepEqual(codesOfItem({ code: 'SP-2801' }), ['SP-2801']);
  /* sw.81 のデータ（codeOverrides の文字列・品目の code）は1件としてそのまま読める */
  assert.deepEqual(codesOfItem({ codes: 'SP-2801' }), ['SP-2801']);
  assert.deepEqual(codesOfItem({ codes: ['SP-2802'], code: 'SP-2801' }), ['SP-2802', 'SP-2801']);
  assert.deepEqual(codesOfItem({ codes: ['SP-2801'], code: 'SP-2801' }), ['SP-2801']);
  assert.deepEqual(codesOfItem({}), []);
  assert.deepEqual(codesOfItem(null), []);
  assert.equal(codeOfItem({ codes: ['SP-2801', 'SP-2802'] }), 'SP-2801');
});

test('行に写す品番：選んだ品番があればそれ（空は「なし」）、無ければマスターの先頭', () => {
  const it = { kind: 'mat', cat: 'wall', codes: ['SP-2801', 'SP-2802'] };
  assert.equal(lineCodeFor(it), 'SP-2801');
  assert.equal(lineCodeFor(it, 'SP-2802'), 'SP-2802');
  assert.equal(lineCodeFor(it, ' RE-55001 '), 'RE-55001');
  assert.equal(lineCodeFor(it, ''), '');
  /* 品番を持てない区分・材料でない物は、選んでも写さない */
  assert.equal(lineCodeFor({ kind: 'mat', cat: 'board', codes: ['X1'] }, 'X1'), '');
  assert.equal(lineCodeFor({ kind: 'labor', cat: 'wall', codes: ['X1'] }, 'X1'), '');
});

test('行の品番の照合：選んだ品番が無い時は見ない、ある時は行の code と比べる', () => {
  assert.equal(lineCodeIs({ code: 'SP-2801' }, undefined), true);
  assert.equal(lineCodeIs({ code: 'SP-2801' }, null), true);
  assert.equal(lineCodeIs({}, undefined), true);
  assert.equal(lineCodeIs({ code: 'SP-2801' }, 'SP-2801'), true);
  assert.equal(lineCodeIs({ code: ' SP-2801 ' }, 'SP-2801'), true);
  assert.equal(lineCodeIs({ code: 'SP-2801' }, 'SP-2802'), false);
  assert.equal(lineCodeIs({}, ''), true);
  assert.equal(lineCodeIs({ code: 'SP-2801' }, ''), false);
});

test('3Dに出す品番：行の品番が優先、無ければマスター、どちらも無ければ空（品番未設定）', () => {
  assert.equal(finCode({ code: 'RE-55001' }, { code: 'SP-2801' }), 'RE-55001');
  assert.equal(finCode({ code: '  ' }, { code: 'SP-2801' }), 'SP-2801');
  assert.equal(finCode({}, { code: 'SP-2801' }), 'SP-2801');
  assert.equal(finCode(null, { code: 'SP-2801' }), 'SP-2801');
  assert.equal(finCode({ code: '' }, { code: '' }), '');
  assert.equal(finCode(null, null), '');
  assert.equal(finCode(undefined, undefined), '');
  /* マスターに複数ある時は先頭が予備（行に選んだ品番が入っていればそちらが優先） */
  assert.equal(finCode({}, { codes: ['SP-2801', 'SP-2802'] }), 'SP-2801');
  assert.equal(finCode({ code: 'SP-2802' }, { codes: ['SP-2801', 'SP-2802'] }), 'SP-2802');
});
