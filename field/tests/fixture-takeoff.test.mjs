import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureTakeoff, fixtureBowlSpec } from '../js/fixture-takeoff.js';

test('one wash counter is one estimate unit and bowl count is its specification', () => {
  const fixtures = [
    { t: 'washCounter', bowls: 2, b: [1, 1, 2, 2] },
    { t: 'washCounter', bowls: 3, b: [3, 1, 4, 2] },
    { t: 'washBasin', b: [5, 1, 6, 2] },
    { t: 'washCounter', bowls: 2, b: [12, 1, 14, 2] },
    { t: 'washCounter', bowls: 2, b: [9, 1, 11, 2] }
  ];
  const sheets = [{ box: [0, 0, 10, 5], use: true }, { box: [10, 0, 20, 5], use: false }];
  const rows = fixtureTakeoff(fixtures, sheets);
  assert.deepEqual(rows.map(row => [row.type, row.qty, fixtureBowlSpec(row)]),
    [['washCounter', 1, '2ボウル'], ['washCounter', 1, '3ボウル'], ['washBasin', 1, '']]);
  assert.equal(fixtureTakeoff(fixtures, [])[0].qty, 3);
});

test('an unconfirmed bowl count keeps the counter quantity and marks its specification', () => {
  const [row] = fixtureTakeoff([{ t: 'washCounter', bowls: 1.5 }], []);
  assert.equal(row.qty, 1);
  assert.equal(fixtureBowlSpec(row), 'ボウル数要確認');
});

test('symbols inside verified title blocks do not enter the fixture estimate', () => {
  const fixtures = [
    { t: 'washBasin', b: [1, 1, 2, 2] },
    { t: 'counter', b: [1, 7, 2, 8] }
  ];
  const sheets = [{ box: [0, 0, 10, 10], use: true }];
  const regions = [{ type: 'title', box: [0, 6, 10, 10] }];
  assert.deepEqual(fixtureTakeoff(fixtures, sheets, regions).map(row => [row.type, row.qty]), [['washBasin', 1]]);
});
