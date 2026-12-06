/* 建具・防火の辞書組み込み（2026-11-30、DICT_INCORP_DRAFT）のテスト。
 * 文字側：kind 'fitting' の全体一致（PS が EPS の部分文字列で誤爆しない・1文字は単独照合しない）、
 * EV が部屋（room）にならないこと。形側：新カテゴリ7件はすべて要確認止まり（capNear）で、
 * 寸法だけの経路（classifyBox）では発火しないこと。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { TEXT_DICT, fittingLabelJa, noteLabelJa } from '../js/textdict.js';
import { classify } from '../js/reader2/text.js';
import { classifySymbol, classifyCluster, classifyBox, SYM_DICT } from '../js/symdict.js';

/* ---------- 文字側 ---------- */

test('fitting の全体一致：PS・EPS・DS はシャフト、EV はエレベーター', () => {
  assert.equal(fittingLabelJa('PS')?.canonical, 'シャフト');
  assert.equal(fittingLabelJa('EPS')?.canonical, 'シャフト');
  assert.equal(fittingLabelJa('DS')?.canonical, 'シャフト');
  assert.equal(fittingLabelJa('EV')?.canonical, 'エレベーター');
  assert.equal(fittingLabelJa('ELV')?.canonical, 'エレベーター');
  assert.equal(fittingLabelJa('MB')?.canonical, 'メーターボックス');
  assert.equal(fittingLabelJa('FIX')?.canonical, 'FIX窓');
  assert.equal(fittingLabelJa('AD')?.canonical, '建具略号');
  assert.equal(fittingLabelJa('SS')?.canonical, '建具略号');
  assert.equal(fittingLabelJa('防火戸')?.canonical, '防火設備');
  assert.equal(fittingLabelJa('常時閉鎖式')?.canonical, '防火設備');
  assert.equal(fittingLabelJa('スロープ')?.canonical, 'スロープ');
});

test('部分文字列では拾わない（PS は EPS の中にあるだけでは当たらない・前後に文字が付くと外れる）', () => {
  /* EPS が当たるのは EPS 自体の全体一致であって、PS の部分一致ではないことの確認：
   * PS を含む別の文字列は、どの語とも全体一致しないので null */
  assert.equal(fittingLabelJa('PS室'), null);
  assert.equal(fittingLabelJa('XPS'), null);
  assert.equal(fittingLabelJa('EVホール'), null);
  assert.equal(fittingLabelJa('FIX窓'), null); /* 'FIX' 単独の時だけ。'FIX窓' という canonical 名そのものは語に無い */
});

test('1文字だけの語は単独で照合しない（特・防・不・H・P）', () => {
  for (const s of ['特', '防', '不', 'H', 'P']) assert.equal(fittingLabelJa(s), null, s);
  /* 括弧付きの2文字以上は照合する */
  assert.equal(fittingLabelJa('[特]')?.canonical, '防火種別（建具符号の添字）');
  assert.equal(fittingLabelJa('(防)')?.canonical, '防火種別（建具符号の添字）');
  assert.equal(fittingLabelJa('（防）')?.canonical, '防火種別（建具符号の添字）'); /* 全角括弧は NFKC で寄せる */
});

test('正規化：全角英字・前後の空白は寄せて当てる', () => {
  assert.equal(fittingLabelJa('ＥＶ')?.canonical, 'エレベーター');
  assert.equal(fittingLabelJa(' PS ')?.canonical, 'シャフト');
});

test('classify：EV・PS・建具略号は fitting で、部屋（room）にならない', () => {
  for (const s of ['EV', 'ELV', 'エレベーター', 'PS', 'EPS', 'DS', 'MB', 'FIX', 'AD', 'AW', '防火戸', 'スロープ', '片引き', '戸袋'])
    assert.equal(classify(s), 'fitting', s);
});

test('classify：従来の分類は奪わない（部屋名・器具名・WC）', () => {
  assert.equal(classify('事務室'), 'room');
  assert.equal(classify('WC'), 'room');
  assert.equal(classify('洗面器'), 'item'); /* ITEM_RE の「洗面」で従来どおり item */
  assert.equal(classify('ELEVATOR'), 'room'); /* 英語の EV 部屋名は従来どおり room（roomNameEn） */
});

test('吹抜けは note 側（fitting ではない）', () => {
  assert.equal(noteLabelJa('吹抜け')?.canonical, '吹抜け');
  assert.equal(noteLabelJa('吹抜')?.canonical, '吹抜け');
  assert.equal(fittingLabelJa('吹抜け'), null);
  assert.equal(classify('吹抜け'), 'other'); /* classify の戻り値は従来どおり（note は辞書記録＋将来の文脈用） */
});

test('TEXT_DICT に fitting が12件中11件＋note の吹抜けが入っている', () => {
  const ja = TEXT_DICT.filter(e => e.lang === 'ja' && (e.kind === 'fitting' || e.kind === 'note'));
  assert.equal(ja.filter(e => e.kind === 'fitting').length, 11);
  assert.ok(ja.some(e => e.kind === 'note' && e.canonical === '吹抜け'));
  const ev = TEXT_DICT.find(e => e.canonical === 'エレベーター' && e.lang === 'ja');
  assert.equal(ev.kind, 'fitting'); /* かつの決め：EV は room にしない */
});

/* ---------- 形側 ---------- */

const NEW_CATS = ['折戸', 'アコーディオンドア', '引き戸系', 'エレベーター', '吹抜け', 'スロープ', '防火シャッター'];

test('形の辞書：新カテゴリ7件はすべて capNear（要確認止まり）の宣言がある', () => {
  for (const c of NEW_CATS) {
    const e = SYM_DICT.find(x => x.category === c);
    assert.ok(e, c);
    assert.equal(e.capNear, true, c);
  }
});

test('折戸のジグザグ特徴は「要確認：折戸」止まり（確定にならない）', () => {
  const r = classifySymbol({ short: 300, long: 900, arcShare: 0.05, closed: false, innerClosed: null, dividers: 0, medRel: 0.4, n: 8 });
  assert.equal(r.result, '要確認');
  assert.equal(r.category, '折戸');
  assert.equal(r.capNear, true);
});

test('アコーディオンドアの細かいジグザグ特徴は「要確認」止まり', () => {
  const r = classifySymbol({ short: 200, long: 2400, arcShare: 0.05, closed: false, innerClosed: null, dividers: 0, medRel: 0.1, n: 24 });
  assert.equal(r.result, '要確認');
  assert.equal(r.category, 'アコーディオンドア');
});

test('引き戸系の平行線特徴は「要確認」止まり', () => {
  const r = classifySymbol({ short: 300, long: 1800, arcShare: 0.02, closed: false, innerClosed: null, dividers: 0, medRel: 0.9, n: 6 });
  assert.equal(r.result, '要確認');
  assert.equal(r.category, '引き戸系');
});

test('×入り矩形（EV級）は「要確認」止まりで、エレベーターか吹抜けのどちらかになる', () => {
  const r = classifySymbol({ short: 1800, long: 2000, arcShare: 0.02, closed: true, innerClosed: null, dividers: 0, medRel: 1.1, n: 12 });
  assert.equal(r.result, '要確認');
  assert.ok(['エレベーター', '吹抜け'].includes(r.category), r.category);
});

test('スロープの矢印特徴は「要確認」止まり', () => {
  /* medRel 0.78：吹抜け・EV の×帯（0.85〜）より下に置き、矢印だけの形にする */
  const r = classifySymbol({ short: 1200, long: 3000, arcShare: 0.05, closed: true, innerClosed: null, dividers: 0, medRel: 0.78, n: 10 });
  assert.equal(r.result, '要確認');
  assert.equal(r.category, 'スロープ');
});

test('素の矩形（机の輪郭だけ）は×入り矩形・スロープにならない', () => {
  /* 実測の落とし穴：机の輪郭だけのクラスタは medRel が 1.0 になり、×の帯に重なる。
   * 線の本数（×＝対角線2本・矢印が加わって n≧6）で分けていることの確認。
   * 特徴は furndetect の実測値（1400×5400 のベンチデスク輪郭、n=4・medRel=1） */
  const f = { short: 1400, long: 5400, arcShare: 0, closed: true, innerClosed: null, dividers: 6, medRel: 1, n: 4 };
  const r = classifySymbol(f);
  assert.ok(!['エレベーター', '吹抜け', 'スロープ'].includes(r.category), r.category);
  const c = classifyCluster({ b: [0, 0, 5.4, 1.4], ...f, cornerArc: 0, coreTiny: 0 });
  assert.ok(!['エレベーター', '吹抜け', 'スロープ'].includes(c.category), c.category);
});

test('クラスタ経由でも新カテゴリは near 止まり（hit にならない・文脈昇格もしない）', () => {
  const r = classifyCluster({ b: [0, 0, 0.9, 0.3], short: 300, long: 900, arcShare: 0.05, closed: false, dividers: 0, medRel: 0.4, n: 8, cornerArc: 0, coreTiny: 0 });
  assert.equal(r.verdict, 'near');
  assert.equal(r.category, '折戸');
  /* 机の支持がある文脈（ctx）でも、椅子・衛生以外は昇格しない */
  const r2 = classifyCluster({ b: [0, 0, 0.9, 0.3], short: 300, long: 900, arcShare: 0.05, closed: false, dividers: 0, medRel: 0.4, n: 8, cornerArc: 0, coreTiny: 0 },
    [], { deskNear: true, repeat: 3, zoneName: '事務室', wet: false });
  assert.equal(r2.verdict, 'near');
});

test('寸法だけの経路（classifyBox）では新カテゴリは発火しない', () => {
  /* 既存カテゴリの寸法ヒット（例：3000×1200 の机・デスク）は従来どおりでよい。
   * ここで見るのは、新カテゴリが寸法だけでは絶対に出てこないこと */
  for (const b of [[0, 0, 0.9, 0.3], [0, 0, 2.0, 1.8], [0, 0, 3.0, 1.2], [0, 0, 1.8, 0.15]]) {
    const r = classifyBox(b);
    assert.ok(!NEW_CATS.includes(r.category), JSON.stringify(b) + ' -> ' + r.category);
  }
});

test('特徴が無い入力（medRel・n が null）では新カテゴリは発火しない', () => {
  const r = classifySymbol({ short: 300, long: 900, arcShare: 0.05, closed: false, innerClosed: null, dividers: 0 });
  assert.ok(!NEW_CATS.includes(r.category), r.category);
});
