// 図種ゲート（js/viewkind.js）：平面ではない図の見分け。期待値はむぎの設計メモ（docs/from-muse-2026-11-28.md の 2）の決まりから書いた
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kindFromTexts, kindFromLayers, viewKinds, nonPlanAt } from '../js/viewkind.js';

test('電気の図・天井伏図・立面・断面は平面ではない', () => {
  for (const s of ['LIGHTING_PLAN', '09 REFLECTED CEILING PLAN (RCP)', 'NORTH ELEVATION', 'CROSS SECTION A', '1階 天井伏図', '電気設備図', '照明配置図', '立面図'])
    assert.equal((kindFromTexts([s]) || {}).kind, 'nonplan', s);
});
test('平面図・部屋名・断面の印だけは止めない', () => {
  for (const s of ['1F FLOOR PLAN', '平面図', '事務室', 'SECTION A-A', 'SECTION B', '照明器具は別途', '電気設備工事は別途'])
    assert.equal(kindFromTexts([s]), null, s);
});
test('詳細図：水回りなら止めない・階段や構造なら止める', () => {
  assert.equal(kindFromTexts(['07 WET AREA DETAIL (Bath / WC / Wash)', 'BATHTUB', 'WC']), null);
  assert.equal(kindFromTexts(['08 STAIR DETAIL', 'riser 180']).kind, 'nonplan');
  assert.equal(kindFromTexts(['DETAIL 1']), null);
});
test('レイヤー：電気・天井が3割以上かつ10本以上', () => {
  assert.equal(kindFromLayers([...Array(15).fill('LIGHT'), ...Array(5).fill('WALL')]).kind, 'nonplan');
  assert.equal(kindFromLayers([...Array(3).fill('LIGHT'), ...Array(30).fill('WALL')]), null);
  assert.equal(kindFromLayers(Array(9).fill('LIGHT')), null);
  assert.equal(kindFromLayers([...Array(20).fill('A-WALL'), ...Array(10).fill('コンセント')]), null);
});
test('図の範囲ごと：図が無い時は図面全体、平面ではない範囲の中だけ止める', () => {
  const d1 = { src2: { texts: [{ t: 'LIGHTING_PLAN', x: 0, y: 0 }] }, plan: { segs: [] } };
  assert.ok(nonPlanAt(d1, 5, 5));
  const d2 = { analysis: { sheets: [{ box: [0, 0, 10, 10], name: '1階平面図' }, { box: [20, 0, 30, 10], name: '天井伏図' }] }, src2: { texts: [] }, plan: { segs: [] } };
  assert.deepEqual(viewKinds(d2).map(v => v.kind), ['plan', 'nonplan']);
  assert.equal(nonPlanAt(d2, 5, 5), null);
  assert.ok(nonPlanAt(d2, 25, 5));
  assert.equal(nonPlanAt(d2, 15, 5), null);
});
