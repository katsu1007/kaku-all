import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureTakeoff } from "../js/fixture-takeoff.js";
import { recoverRoundWashCounters, recoverSanitarySymbols } from '../js/reader2/sanitary-symbols.js';

const ring = ([x, y, a, b]) => [[x,y],[a,y],[a,b],[x,b]];
const outline = poly => poly.map((p, i) => [...p, ...poly[(i + 1) % poly.length]]);
const roundFront = Array.from({ length: 19 }, (_, i) => {
  const a = Math.PI * i / 18;
  return [.5 + .18 * Math.cos(a), .80 - .27 * Math.sin(a)];
});
const toilet = [[.38,1.18],[.62,1.18], ...roundFront];
const booth = { i: 1, area: 1.5, poly: ring([0,0,1,1.5]) };
const door = { ty: 'd', len: .65, a: [.13,0], b: [.78,0] };
const sheets = [{ box: [-1,-1,3,4], kind: 'plan' }];
const labels = [{ t: '女子便所', x: 1.35, y: 1.4 }];
const plan = segs => ({ segs: [...outline(booth.poly), ...segs], faces: [booth] });

test('a toilet with an intact or divided outline is counted once, including on rotated plans', () => {
  for (const turn of [false, true]) {
    const transform = ([x, y]) => turn ? [y, x] : [x, y];
    const face = { ...booth, poly: booth.poly.map(transform) };
    const open = { 1: [{ ...door, a: transform(door.a), b: transform(door.b) }] };
    const poly = toilet.map(transform);
    for (const divided of [false, true]) {
      const crossbar = divided ? [[...poly[2], ...poly.at(-1)]] : [];
      const drawing = { faces: [face], segs: [...outline(face.poly), ...outline(poly), ...crossbar] };
      const fixtures = recoverSanitarySymbols(drawing, { sheets }, labels, open);
      assert.deepEqual(fixtures.map(f => f.t), ['toilet'], JSON.stringify({ turn, divided }));
      assert.equal(recoverSanitarySymbols(drawing, { sheets }, labels, open, fixtures), fixtures);
    }
  }
});

test('a wash basin, office chair without toilet evidence, or mark in another plan yields no new fixture', () => {
  const open = { 1: [door] };
  const basin = plan(outline(ring([.29,.55,.71,1.03])));
  assert.deepEqual(recoverSanitarySymbols(basin, { sheets }, labels, open), []);
  const chair = plan(outline(toilet));
  assert.deepEqual(recoverSanitarySymbols(chair, { sheets }, [{ t: '事務室', x: .5, y: 1.4 }], open), []);
  assert.deepEqual(recoverSanitarySymbols(chair, { sheets }, labels, {}), []);
  assert.deepEqual(recoverSanitarySymbols(chair, { sheets: [...sheets, { ...sheets[0] }] }, labels, open), []);
});

test('a shared counter with two round bowls counts as one fixture after its floor is merged', () => {
  const merged = { i: 10, toiletCommon: true, poly: [[0,0],[1.6,0],[1.6,2],[0,2],[0,.60]] };
  const counter = outline(ring([0,0,1.6,.60]));
  const circle = (x, y, radius) => outline(Array.from({ length: 36 }, (_, i) => {
    const angle = i * Math.PI / 18;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  }));
  const context = { sheets: [{ ...sheets[0], use: true }] };
  const lines = [...outline(merged.poly), ...counter, ...circle(.45,.30,.23), ...circle(1.15,.30,.23)];
  const diagram = { faces: [merged], segs: lines };
  const fixtures = recoverRoundWashCounters(diagram, context, labels);
  assert.deepEqual(fixtureTakeoff(fixtures, context.sheets).map(({ type, bowls, qty }) => [type, bowls, qty]),
    [['washCounter', 2, 1]]);
  assert.equal(recoverRoundWashCounters(diagram, context, labels, fixtures), fixtures);
  assert.deepEqual(recoverRoundWashCounters(diagram, context, [{ ...labels[0], t: '打合室' }]), []);
  const divided = { ...diagram, segs: [...lines, [.8,0,.8,.6]] };
  assert.deepEqual(recoverRoundWashCounters(divided, context, labels), []);
});
