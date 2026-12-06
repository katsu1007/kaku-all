import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deskQty, labelRoles, isTableTop, isSeat, isPerson } from '../js/tableseat.js';

test('deskQty：つながった天板の品番の幅の合計が長い辺と合えば台数にする', () => {
  const top = { b: [0, 0, 6.05, 1.2], long: 6050, short: 1200 };
  const t = (s, x) => ({ t: s, x, y: 0.6 });
  assert.equal(deskQty(top, [t('T2412', 1), t('T2412', 3.4), t('T1212', 5.4)]), 3);
  assert.equal(deskQty(top, [t('T2412', 1)]), 1);                       // 1つだけなら1台
  assert.equal(deskQty(top, [t('T1212', 1), t('T1212', 3)]), 1);        // 幅が合わない
  assert.equal(deskQty(top, [t('T2412', 1), t('T2412', 9)]), 1);        // 外の品番は数えない
});

test('labelRoles：凡例の枠・壁の切れ端は外す、ロッカーの札はロッカー', () => {
  const box = (b, o = {}) => ({ b, short: 1000, long: 3000, ...o });
  const C = [box([0, 0, 5, 1]), box([10, 0, 13, 1], { split: true, rim: 0.1 }), box([20, 0, 23, 1]), box([30, 0, 33, 1], { split: true, rim: 0.9 })];
  const r = labelRoles(C, [{ t: '既設からの変更', x: 2, y: 0.5 }, { t: '4L', x: 21, y: 0.5 }]);
  assert.deepEqual(r, ['drop', 'drop', 'locker', null]);
});

test('天板・椅子・人の形の見分け', () => {
  assert.ok(isTableTop({ b: [0, 0, 2.4, 1.2], arcShare: 0, n: 4, short: 1200, long: 2400, rim: 1 }));
  assert.ok(!isTableTop({ b: [0, 0, 2.4, 1.2], arcShare: 0, n: 4, short: 1200, long: 2400, rim: 0.2 }));
  assert.ok(isSeat({ b: [0, 0, 0.5, 0.45], arcShare: 0.6, short: 450, long: 500, n: 30 }));
  assert.ok(isPerson({ n: 260, long: 600 }));
  assert.ok(!isPerson({ n: 40, long: 600 }));
});

test('人が座った椅子：机までくっついた人の絵も椅子、中の机は机', async () => {
  const { tableSeats } = await import('../js/tableseat.js');
  const desk = { b: [0, 0, 0.74, 0.6], arcShare: 0, n: 4, short: 600, long: 740, rim: 1 };
  const person = { b: [0, 0, 0.74, 1.03], arcShare: 0.7, n: 260, short: 740, long: 1030 };
  assert.deepEqual(tableSeats([desk, person]), ['desk', 'person']);
});
