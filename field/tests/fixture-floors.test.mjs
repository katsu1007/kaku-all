import test from 'node:test';
import assert from 'node:assert/strict';
import { addFixtureFloorZones, withFixtureFloor } from '../js/reader2/fixture-floors.js';
import { groupGeom } from '../js/drawing.js';
import { roomGeom, zoneSurfaceRows } from '../js/calc.js';

const ring = ([x, y, a, b]) => [[x,y],[a,y],[a,b],[x,b]];
const outline = poly => poly.map((p,i) => [...p,...poly[(i+1)%poly.length]]);
const floor = { i: 1, no: 1, area: 8, peri: 12, poly: ring([0,0,4,2]) };
const wash = { t: 'counter', b: [1,2,2,2.55] };
const slop = { t: 'slop', b: [2.5,2,3,2.4] };
const washLines = outline(ring(wash.b));
const bowl = outline(ring([1.08,2.08,1.48,2.4]));
const framed = { i: 5, no: 5, area: 36, peri: 24, poly: ring([-1,-1,5,5]) };
const sheet = { box: [-1,-1,5,5], kind: 'plan' };

test('verified equipment under-floor zones stay in a single plan and do not cover existing floor', () => {
  const analysis = { sheets: [sheet], marks: { 5: { s: 'hold', type: 'frame' } } };
  const plan = { faces: [floor, framed], segs: [...outline(floor.poly), ...washLines, ...bowl, ...outline(ring(slop.b))] };
  const result = addFixtureFloorZones(plan, analysis, [wash, slop], [{ i: 40 }]);
  assert.deepEqual(result.faces.slice(2).map(f => [f.i, f.name, f.area, f.peri, f.floorOnly]),
    [[41, '洗面台下', 0.55, 0, true], [42, 'SK下', 0.2, 0, true]]);
  assert.equal(addFixtureFloorZones(result, analysis, [wash, slop]), result);
  const alreadyCovered = { ...plan, faces: [{ ...floor, poly: ring([0,0,4,3]) }] };
  assert.equal(addFixtureFloorZones(alreadyCovered, analysis, [wash, slop]), alreadyCovered);
  assert.equal(addFixtureFloorZones(plan, { ...analysis, sheets: [sheet, { ...sheet }] }, [wash, slop]), plan);
  const noBowl = { ...plan, segs: [...outline(floor.poly), ...washLines] };
  assert.equal(addFixtureFloorZones(noBowl, analysis, [wash]), noBowl);
  const furniture = { ...wash, t: 'desk' };
  assert.equal(addFixtureFloorZones(plan, analysis, [furniture]), plan);
});

test('equipment adds floor area to the estimate without consuming exposed wall or counting extra ceiling', () => {
  const equipment = { i: 3, no: 3, area: 0.55, peri: 0, poly: ring(wash.b), floorOnly: true };
  assert.deepEqual(groupGeom([floor, equipment]), { area: 8.55, perim: 12, walls: [12, 0] });
  const room = { shape: 'free', area: 8.55, perim: 12, takeoffZones: [{ ...floor, perim: floor.peri }, { ...equipment, perim: equipment.peri }] };
  const qty = roomGeom(room);
  assert.deepEqual([qty.floor, qty.wall, qty.ceil], [8.55, 28.8, 8]);
  assert.deepEqual(zoneSurfaceRows(room).map(({ floor, wall, ceil }) => [floor, wall, ceil]),
    [[8, 28.8, 8], [0.55, 0, 0]]);
  const standalone = roomGeom({ shape: 'free', area: 0.55, perim: 0, takeoffZones: [equipment] });
  assert.deepEqual([standalone.floor, standalone.wall, standalone.ceil], [0.55, 0, 0]);
  const precision = [
    { ...floor, area: 7.6883 },
    ...[0.496, 0.58, 0.91].map(area => ({ ...equipment, area }))
  ];
  const revised = { shape: 'free', area: 9.67, perim: 12, takeoffZones: precision };
  assert.equal(roomGeom(revised).ceil, 7.69);
  assert.equal(roomGeom({ ...revised, area: 10.02, holes: { area: .35 } }).ceil, 8.04);
  assert.equal(roomGeom({ ...revised, area: 10.02, noHoles: true, holes: { area: .35 } }).ceil, 8.034);
});

test('a basin in a sanitary floor recess is recovered without a detected fixture and is counted with its room', () => {
  const notch = [[0,0],[1,0],[1,.55],[2.4,.55],[2.4,0],[4,0],[4,3],[0,3]];
  const lobby = { ...floor, area: 11.23, poly: notch, recoveredOpen: [{ ty: 'd' }, { ty: 'd' }] };
  const outlineLines = [...outline(notch), ...outline(ring([0,0,4,3]))];
  const basin = outline(ring([1.4,.1,1.9,.44]));
  const plan = { faces: [lobby], segs: [...outlineLines, ...basin] };
  const labels = [{ t: '女子トイレ', x: .9, y: 3.28 }];
  const analysis = { sheets: [{ box: [-1,-1,5,4], kind: 'plan' }], marks: {} };
  const result = addFixtureFloorZones(plan, analysis, [], [], labels);
  const added = result.faces[1];
  assert.deepEqual([added?.area, added?.peri, added?.floorOnly, added?.floorParent], [.77, 0, true, 1]);
  assert.deepEqual(withFixtureFloor([1, 1, added.i], result.faces), [1, added.i]);
  assert.deepEqual(withFixtureFloor([1], result.faces, { [added.i]: true }), [1]);
  assert.deepEqual(withFixtureFloor([], result.faces), []);
  assert.equal(addFixtureFloorZones(result, analysis, [], [], labels), result);
  assert.equal(addFixtureFloorZones(plan, analysis, [], [], []), plan);
  const noBasin = { ...plan, segs: outlineLines };
  assert.equal(addFixtureFloorZones(noBasin, analysis, [], [], labels), noBasin);
});

test('wall-side shelving, a wash recess beyond the current floor and a labelled cleaning closet add only their enclosed floor', () => {
  const parent = { ...floor, area: 12, peri: 14, poly: ring([0,0,4,3]), recoveredOpen: [
    { ty: 'd', a: [2.1,3], b: [2.7,3] }, { ty: 'd', a: [0,1], b: [0,1.7] }
  ] };
  const shelf = outline(ring([.48,-.255,1.20,0]));
  const divisions = [.66,.84,1.02].map(x => [x,-.245,x,0]);
  const wash = outline(ring([2,-.55,3,0]));
  const bowl = outline(ring([2.25,-.45,2.75,-.12]));
  const closet = outline(ring([2,3,2.8,3.6]));
  const plan = { faces: [parent], segs: [...outline(parent.poly), ...shelf, ...wash, ...bowl, ...closet], dsegs: divisions };
  const labels = [{ t: '男子トイレ', x: 1, y: 2.6 }, { t: '清掃道具入れ', x: 2.35, y: 3.27 }];
  const parentAndFloor = addFixtureFloorZones(plan, {}, [], [], labels);
  const expected = [['棚下', .184], ['洗面台下', .55], ['清掃道具入れ', .48]];
  assert.deepEqual(expected, expected.map(([name]) => {
    const face = parentAndFloor.faces.find(f => f.name === name);
    assert.equal(face?.floorParent, parent.i);
    return [name, face?.area];
  }));
  assert.deepEqual(withFixtureFloor([1], parentAndFloor.faces), parentAndFloor.faces.map(f => f.i));
  assert.equal(addFixtureFloorZones(parentAndFloor, {}, [], [], labels), parentAndFloor);
  const weaker = addFixtureFloorZones({ ...plan, dsegs: [] }, {}, [], [], labels.slice(0, 1));
  assert.deepEqual(weaker.faces.slice(1).map(f => f.name), ['洗面台下']);
});

test('a compact wash symbol adds its floor once when the former raster area extends past the saved outline', () => {
  const notch = [[0,0],[1,0],[1,.55],[1.6,.55],[1.6,0],[4,0],[4,2],[0,2]];
  const sink = outline(ring([1.06,.092,1.54,.532]));
  const drain = outline(Array.from({ length: 18 }, (_, i) => [
    1.3 + .03 * Math.cos(i * Math.PI / 9), .32 + .03 * Math.sin(i * Math.PI / 9)
  ]));
  const parent = { ...floor, poly: notch, area: 8 };
  const plan = { faces: [parent], segs: [...outline(notch), ...sink, ...drain] };
  const labels = [{ t: '女子便所', x: 2.2, y: 1 }];
  const picked = addFixtureFloorZones(plan, {}, [], [], labels);
  const [room, under] = picked.faces;
  assert.deepEqual([under?.name, under?.area, under?.floorParent], ['洗面台下', .211, 1]);
  assert.equal(room.ceilingArea, 8);
  assert.ok(Math.abs(room.area - 7.67) < .00001);
  const geo = groupGeom(picked.faces);
  const model = { shape: 'free', area: geo.area, perim: geo.perim,
    takeoffZones: picked.faces.map((face, i) => ({ ...face, perim: geo.walls[i] })) };
  assert.deepEqual([roomGeom(model).floor, roomGeom(model).ceil], [7.88, 8]);
  assert.deepEqual(zoneSurfaceRows(model).slice(0, 2).map(row => row.ceil), [8, 0]);
  assert.equal(addFixtureFloorZones(picked, {}, [], [], labels), picked);
});
