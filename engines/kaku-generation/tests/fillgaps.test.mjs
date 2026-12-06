// 今の区画が無い所を試しの区画で補う（js/facemerge.js の fillGaps）
import assert from 'node:assert/strict';
import { fillGaps } from '../js/facemerge.js';
let n = 0;
const t = (name, f) => { f(); n++; console.log('ok', name); };
const sq = (x0, y0, x1, y1, i) => ({ i, area: (x1 - x0) * (y1 - y0), peri: 2 * (x1 - x0 + y1 - y0), poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });

t('まわりに今の区画が無い所のブースは補う', () => {
  const r = fillGaps({ faces: [sq(30, 30, 40, 40, 0)], v2faces: [sq(0, 0, 1, 1.2, 0)] });
  assert.equal(r.added.length, 1); assert.equal(r.faces.length, 2); assert.equal(r.faces[1].filled, true);
});
t('今の区画が覆っている所は補わない', () => {
  const r = fillGaps({ faces: [sq(0, 0, 1, 1.2, 0)], v2faces: [sq(0, 0, 1, 1.2, 0)] });
  assert.equal(r.added.length, 0);
});
t('まわりが今の区画で埋まっている穴（エレベーターなど）は補わない', () => {
  const faces = [sq(-3, -3, 4, 0, 0), sq(-3, 1.2, 4, 4, 1), sq(-3, 0, 0, 1.2, 2), sq(1, 0, 4, 1.2, 3)];
  assert.equal(fillGaps({ faces, v2faces: [sq(0, 0, 1, 1.2, 0)] }).added.length, 0);
});
t('細い帯・小さすぎる切れ端・EV の文字がある所は補わない', () => {
  assert.equal(fillGaps({ faces: [], v2faces: [sq(0, 0, 3, 0.5, 0)] }).added.length, 0);
  assert.equal(fillGaps({ faces: [], v2faces: [sq(0, 0, 0.8, 0.8, 0)] }).added.length, 0);
  assert.equal(fillGaps({ faces: [], v2faces: [sq(0, 0, 2, 2, 0)], texts: [{ t: 'EV', x: 1, y: 1 }] }).added.length, 0);
});
t('表・表題欄の中は補わない', () => {
  assert.equal(fillGaps({ faces: [], v2faces: [sq(0, 0, 1, 1.2, 0)], skipBoxes: [[-1, -1, 2, 2]] }).added.length, 0);
});
console.log(`# pass ${n}`);
