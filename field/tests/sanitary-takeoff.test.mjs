import assert from 'node:assert/strict';
import test from 'node:test';
import { registerSanitaryTakeoff } from '../js/sanitary-takeoff.js';
import { pip } from '../js/lighting.js';

test('sanitary takeoff subtracts partitions, retains door openings, and preserves user work', () => {
  const room = {
    name: '男子トイレ', tone: 'men', ch: 2.4,
    box: [0, 0, 4, 2.5],
    subzones: [
      { kind: 'booth', box: [0, 1.5, 1, 2.5] },
      { kind: 'booth', box: [1.04, 1.5, 2.04, 2.5] }
    ],
    marks: [
      { t: 'toilet', b: [.3, 1.8, .65, 2.15] },
      { t: 'toilet', b: [1.3, 1.8, 1.65, 2.15] }
    ]
  };
  const fragment = { i: 0, no: 1, poly: [[1, .2], [2, .2], [2, 1.2], [1, 1.2]], area: 1 };
  const plan = { segs: [[1, 1.5, 1, 2.5], [1.04, 1.5, 1.04, 2.5]], faces: [fragment] };
  const doors = [.2, .2, 1.24].map((x, i) => {
    const y = i === 0 ? 0 : 1.5;
    return { c: [x, y], m: [x + .424, y + .424], r: .6 };
  });
  const result = registerSanitaryTakeoff(plan, [room], {}, [], doors);
  assert.deepEqual(result.plan.faces.map(f => [f.sanitaryPart, +f.area.toFixed(2), f.recoveredOpen.length]),
    [['common', 7.96, 3], ['booth', 1, 1], ['booth', 1, 1]]);
  assert.equal(result.fixtures.length, 2);
  assert.equal(result.plan.faces.some(face => pip(1.02, 2, face.poly)), false);
  assert.equal(registerSanitaryTakeoff(result.plan, [room], {}, result.fixtures, doors).plan, result.plan);
  const protectedIds = new Set([0]);
  assert.equal(registerSanitaryTakeoff(plan, [room], {}, [], doors, protectedIds).plan, plan);
});
