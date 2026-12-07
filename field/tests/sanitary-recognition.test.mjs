import test from 'node:test';
import assert from 'node:assert/strict';
import { recoverSanitaryFixtures } from '../js/sanitary-recognition.js';

const bowl = x => [
  [x, 0, x + .55, 0], [x, 0, x, .45], [x + .55, 0, x + .55, .45],
  [x + .055, .32, x + .495, .32], [x + .025, .425, x + .525, .425]
];
const bridge = [.55, .42, .85, .42];
const sheet = { box: [-2, -2, 2, 2], kind: 'plan' };
const labels = [{ t: '男子トイレ', x: 0, y: 1 }];
const segs = [...bowl(0), ...bowl(.85), bridge];

test('connected bowls are one wash counter in horizontal and reflected vertical orientations', () => {
  for (const lines of [segs, segs.map(([x, y, a, b]) => [-y, x, -b, a])]) {
    const plan = { segs: lines };
    const results = recoverSanitaryFixtures(plan, [sheet], labels);
    assert.equal(results.length, 1);
    assert.equal(results[0].t, 'washCounter');
    assert.equal(results[0].bowls, 2);
    assert.equal(recoverSanitaryFixtures(plan, [sheet], labels, results), results);
  }
  assert.deepEqual(recoverSanitaryFixtures({ segs: segs.slice(0, -1) }, [sheet], labels), []);
});

test('known geometry replaces a generic candidate, while a user correction takes precedence', () => {
  const plan = { segs };
  const previous = { t: 'counter', b: [0, 0, 1.4, .45] };
  const [result] = recoverSanitaryFixtures(plan, [sheet], labels, [previous]);
  assert.equal(result.t, 'washCounter');
  const edited = [{ ...previous, edited: true }];
  assert.equal(recoverSanitaryFixtures(plan, [sheet], labels, edited), edited);
});
