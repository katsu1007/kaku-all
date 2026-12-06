import assert from 'node:assert/strict';
import test from 'node:test';
import { curtainZones, separateCurtainFaces } from '../js/reader2/curtain-zones.js';

const rectangle = (left, bottom, right, top) => [[left, bottom], [right, bottom], [right, top], [left, top]];
const boundary = poly => poly.map((p, i) => [...p, ...poly[(i + 1) % poly.length]]);
const face = (i, left, bottom, right, top) => ({
  i, no: i + 1, poly: rectangle(left, bottom, right, top), area: (right - left) * (top - bottom),
  peri: (right - left + top - bottom) * 2, cx: (left + right) / 2, cy: (bottom + top) / 2
});
const marks = x => [{ t: 'ﾋﾞﾆﾙｶｰﾃﾝ内', x, y: 2.4 }, { t: '工事対象外', x, y: 2 }];
const lines = [0, 8, 16].flatMap(x => boundary(rectangle(x, 0, x + 4, 4)));
const details = [0, 8, 16].flatMap(x => [[x, 0, x + 4, 4], [x, 4, x + 4, 0]]);
const texts = [...marks(1.5), ...marks(9.5), { t: '工事対象外', x: 17.5, y: 2 }];

test('only explicitly labelled crossed enclosures become curtain zones', () => {
  const sheets = [{ box: [-1, -1, 13, 5], kind: 'plan' }, { box: [15, -1, 21, 5], kind: 'table' }];
  assert.deepEqual(curtainZones(lines, details, texts, sheets).map(zone => [zone.box, zone.area]), [
    [[0, 0, 4, 4], 16], [[8, 0, 12, 4], 16]
  ]);
  assert.deepEqual(curtainZones(lines, details.filter((_, i) => i % 2 === 0), texts, sheets), []);
  assert.deepEqual(curtainZones([], details, texts, sheets), []);
  assert.deepEqual(curtainZones(lines, details, texts, [{ box: [-1, -1, 30, 5], kind: 'table' }]), []);
});

test('curtain faces exclude covered and crossed geometry without assigning the curtain wall area', () => {
  const zones = curtainZones(lines, details, texts);
  const original = { faces: [
    face(0, 1, 1, 2, 3), face(1, 7, 1, 10, 3), face(2, 18, 1, 19, 3),
    face(3, 9, 1, 10, 3), face(4, -1, -1, 5, 5),
  ] };
  const next = separateCurtainFaces(original, zones, new Set([3]), [{ i: 30 }]);
  assert.equal(next.faces[0].curtainCovered, true);
  assert.equal(next.faces[1].curtainCut, true);
  assert.equal(next.faces[1].area, 2);
  assert.equal(next.faces[1].peri, 4);
  assert.equal(next.faces[2], original.faces[2]);
  assert.equal(next.faces[3], original.faces[3]);
  assert.equal(next.faces[4].curtainOverlap, true);
  assert.deepEqual(next.faces.filter(f => f.curtainZone).map(f => [f.i, f.area, f.peri]), [[31, 16, 0], [32, 16, 0]]);
  assert.equal(separateCurtainFaces(next, zones), next);
});
