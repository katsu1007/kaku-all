import test from 'node:test';
import assert from 'node:assert/strict';
import { roomGeom } from '../js/calc.js';
import { dimensionFaceMarks, fixtureLabelAt, furnitureComparisonAt, multiSheetFaceMarks, openingReview, roomAtUnpickedPoint, roomRegistrationSheet, roomRegistrationSheetGroups } from '../js/takeoff-assist.js';

test('room rescue accepts connected sides and leaves gaps and wall taps unresolved', () => {
  const sides = [[0, 0, 2, 0], [2.02, 0, 4, 0], [4, 0, 4, 3], [4, 3, 0, 3], [0, 3, 0, 0]];
  assert.deepEqual(roomAtUnpickedPoint(sides, 2, 1), [[0, 0], [4, 0], [4, 3], [0, 3]]);
  assert.equal(roomAtUnpickedPoint(sides.slice(1), 2, 1), null);
  assert.equal(roomAtUnpickedPoint(sides, 0, 1), null);
});

test('fixture hints require one explicit nearby annotation without an existing fixture', () => {
  const labels = [{ t: '小便器', x: 1, y: 2 }, { t: 'トイレ', x: 1, y: 2 }];
  assert.deepEqual(fixtureLabelAt(labels, [], 1, 2), { type: 'urinal', name: '小便器' });
  assert.equal(fixtureLabelAt(labels, [{ b: [0.9, 1.9, 1.1, 2.1] }], 1, 2), null);
  assert.equal(fixtureLabelAt([...labels, { t: '手洗器', x: 1.2, y: 2 }], [], 1, 2), null);
});

test('opening review preserves existing estimates and confirmed doors on opt-out', () => {
  const room = { shape: 'free', area: 20, perim: 20, h: 3, qty: 1, doors: 2,
    openRuns: [{ ty: 'd', len: 1 }, { ty: 'g', len: 6 }] };
  assert.deepEqual(openingReview(room), { count: 1, width: 6, suspicious: true });
  assert.equal(roomGeom(room).wall, 40);
  assert.equal(roomGeom({ ...room, doorlessOpenOff: true }).wall, 58);
  const gapsOnly = { ...room, openRuns: [room.openRuns[1]], doorlessOpenOff: true };
  assert.equal(roomGeom(gapsOnly).wall, 60);
  assert.equal(roomGeom(gapsOnly).openAuto, null);
});

test('three drawing frames exclude full frames, between-sheet and cross-sheet faces', () => {
  const face = (i, x0, y0, x1, y1, hand = false) =>
    ({ i, hand, poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
  const sheets = [0, 12, 24].map(x => ({ box: [x, 0, x + 10, 8] }));
  const faces = [face(1, 2, 2, 5, 5), face(2, 0, 0, 10, 8),
    face(3, 10.5, 1, 11.5, 5), face(4, 9, 1, 14, 5),
    face(5, 13, 2, 16, 5), face(6, 25, 2, 29, 5), face(7, 11, 1, 12, 5, true)];
  assert.deepEqual(Object.keys(multiSheetFaceMarks(faces, sheets)), ['2', '3', '4']);
  assert.deepEqual(multiSheetFaceMarks(faces, sheets.slice(0, 1)), {});
});

test('dimension review protects narrow faces with room, fixture or door evidence', () => {
  const face = { i: 12, area: 1, poly: [[0, 0], [0.5, 0], [0.5, 2], [0, 2]] };
  const labels = [{ t: '1,382', x: 0.2, y: 1.5 }];
  assert.equal(dimensionFaceMarks([face], labels)[12].type, 'dimension');
  assert.deepEqual(dimensionFaceMarks([face], []), {});
  assert.deepEqual(dimensionFaceMarks([{ ...face, name: 'PS' }], labels), {});
  assert.deepEqual(dimensionFaceMarks([face], labels, [{ t: 'toilet', b: [0, 0, 0.4, 0.5] }]), {});
  assert.deepEqual(dimensionFaceMarks([face], labels, [], [{ c: [0.4, 0.1] }]), {});
});

test('active plan wins in an overlapping border and mixed faces remain reviewable', () => {
  const face = (i, x0, x1) => ({ i, cx: (x0 + x1) / 2, cy: 3,
    poly: [[x0, 2], [x1, 2], [x1, 4], [x0, 4]] });
  const sheets = [{ box: [0, 0, 12, 8], use: false, title: 'プラン③' },
    { box: [9, 0, 21, 8], use: true, title: 'プラン⑤' }];
  const marks = multiSheetFaceMarks([face(1, 9.5, 11), face(2, 4, 6), face(3, 8, 10), face(4, 7, 17)], sheets);
  assert.equal(marks[1], undefined);
  assert.equal(marks[2].type, 'sheet');
  assert.equal(marks[3].type, 'sheet-overlap');
  assert.equal(marks[4].type, 'sheet-boundary');
});

test('a slightly misplaced sheet boundary leaves a room selectable for review', () => {
  const face = { i: 16, cx: 5, cy: 5, poly: [[3,3],[10.3,3],[10.3,7],[3,7]] };
  const marks = multiSheetFaceMarks([face], [{ box: [0,0,10,10], use: true }, { box: [10,0,20,10], use: false }]);
  assert.equal(marks[16].type, 'sheet-overlap');
  assert.equal(marks[16].s, 'hold');
});

test('room registration groups alternate drawings and keeps separate floors and tables apart', () => {
  const sheets = [
    { key: 'a', title: '1階ロビー（1つ目）', sourceTitle: '1階ロビー', box: [0,0,10,10] },
    { key: 'b', title: '1階ロビー（2つ目）', sourceTitle: '１階ロビー', box: [10,0,20,10] },
    { key: 'c', title: '2階ロビー', box: [20,0,30,10] },
    { key: 'd', title: 'プラン③', alt: true, box: [0,11,10,20] },
    { key: 'e', title: 'プラン⑤', alt: true, box: [10,11,20,20] },
    { key: 'f', title: '仕上表', kind: 'table', box: [20,11,30,20] }
  ];
  assert.deepEqual(roomRegistrationSheetGroups(sheets), [['a', 'b'], ['c'], ['d', 'e']]);
  assert.equal(roomRegistrationSheet({ poly: [[11,1],[12,1],[12,2],[11,2]] }, sheets), sheets[1]);
  assert.equal(roomRegistrationSheet({ poly: [[9,1],[11,1],[11,2],[9,2]] }, sheets), null);
  assert.equal(roomRegistrationSheet({ poly: [[22,12],[23,12],[23,13],[22,13]] }, sheets), null);
});

test('a verified vertical dimension excludes a strip while keeping a named room', () => {
  const face = { i: 12, area: 1.5, poly: [[0, 0], [0.75, 0], [0.75, 2], [0, 2]] };
  const label = { t: '1,382', x: 0.22, y: 1 };
  const axis = [0.25, 0.3, 0.25, 1.682];
  const extensions = [[0.1, 0.3, 0.25, 0.3], [0.1, 1.682, 0.25, 1.682]];
  assert.equal(dimensionFaceMarks([face], [label], [], [], [axis, ...extensions])[12].type, 'dimension-line');
  assert.deepEqual(dimensionFaceMarks([face], [label], [], [], [axis, extensions[0]]), {});
  assert.deepEqual(dimensionFaceMarks([{ ...face, name: 'PS' }], [label], [], [], [axis, ...extensions]), {});
});


test('furniture comparison identifies covered and crossing fragments within the same sheet', () => {
  const rect = (i, a, b, c, d) => ({ i, area: (c - a) * (d - b), poly: [[a,b], [c,b], [c,d], [a,d]] });
  const covered = rect(1, 1, 1, 2, 2);
  const crossing = rect(2, 2, 2, 4, 4);
  const candidate = rect(3, 0, 0, 3, 3);
  const otherSheet = rect(4, 0.9, 0.9, 1.8, 6);
  const result = furnitureComparisonAt([covered, crossing], { faces: [candidate, otherSheet] }, 1.5, 1.5, [0,0,5,5]);
  assert.equal(result.candidate, candidate);
  assert.equal(result.original, covered);
  assert.deepEqual(result.covered, [covered]);
  assert.deepEqual(result.crossing, [crossing]);
  assert.equal(furnitureComparisonAt([], { faces: [otherSheet] }, 1.5, 1.5, [0,0,5,5]), null);
});

test('unlabelled dimension chains outside verified paired walls exclude only the exterior strips', () => {
  const rect = (i, x, y, a, b) => ({ i, area: (a - x) * (b - y), poly: [[x,y], [a,y], [a,b], [x,b]] });
  const outside = rect(1, 0, 0, 12, 1.3);
  const inset = rect(2, 1, 0.4, 2, 1.3);
  const inside = rect(3, 0, 1.52, 12, 3);
  const occupied = rect(4, 0, -2.1, 12, -0.4);
  const chain = Array.from({ length: 4 }, (_, i) => [3*i, 0, 3*i+3, 0]);
  const ticks = Array.from({ length: 5 }, (_, i) => [3*i, 0, 3*i, 0.4]);
  const wall = [[0, 1.3, 12, 1.3], [0, 1.52, 12, 1.52]];
  const segs = [...chain, ...ticks, ...wall];
  const classify = (faces, segments = segs) => Object.keys(dimensionFaceMarks(faces, [], [], [], segments));
  assert.deepEqual(classify([outside, inset, inside]), ['1', '2']);
  assert.deepEqual(classify([inset, inside]), []);
  assert.deepEqual(classify([outside, inside, occupied]), []);
  assert.deepEqual(classify([outside, inside], [...chain, ...wall]), []);
  assert.deepEqual(classify([outside, inside], [...chain, ...ticks, wall[0]]), []);
  assert.deepEqual(classify([{ ...outside, name: '通路' }, inside]), []);
});

test('horizontal dimensions match their length even if a different number is nearby', () => {
  const face = { i: 9, area: 0.7, poly: [[0,0], [2,0], [2,0.35], [0,0.35]] };
  const texts = [{ t: '40', x: 0.9, y: 0.22 }, { t: '1,500', x: 0.8, y: 0.23 }];
  const segments = [[0.25,0.16,1.75,0.16], [0.25,0.08,0.25,0.3], [1.75,0.08,1.75,0.3]];
  assert.equal(dimensionFaceMarks([face], texts, [], [], segments)[9].type, 'dimension-line');
  assert.equal(dimensionFaceMarks([face], texts, [], [{ c: [0.8, 0.2] }], segments)[9], undefined);
});

test('a chained dimension between two verified rows excludes the full band', () => {
  const face = { i: 31, area: 3.6, poly: [[0,0], [12,0], [12,.3], [0,.3]] };
  const segments = [[0,0,12,0], [0,.3,4,.3], [4,.3,8,.3], [8,.3,12,.3],
    ...[0,4,8,12].map(x => [x,-.14,x,.45])];
  const labels = [2,6,10].map(x => ({ t: '4,000', x, y: .23 })).concat({ t: '12,000', x: 6, y: -.07 });
  assert.match(dimensionFaceMarks([face], labels, [], [], segments)[31].why, /囲まれ/);
  assert.equal(dimensionFaceMarks([face], labels, [], [{ c: [6,.13] }], segments)[31], undefined);
});

test('a seat and storage schedule is excluded without treating a room beside it as a table', () => {
  const table = { i: 33, area: 1.8, poly: [[18,6], [21,6], [21,6.6], [18,6.6]] };
  const room = { ...table, i: 34, poly: table.poly.map(([x, y]) => [x - 5, y]) };
  const labels = [
    { t: '■席　数', x: 18.04, y: 10.8 },
    { t: '■ 収 納 量（レイアウト）', x: 18.06, y: 8.4 },
    { t: '収納量　合計', x: 18.1, y: 6.2 },
    { t: '8名で換算', x: 19.8, y: 6.1 },
  ];
  const sheets = [{ kind: 'plan', box: [0, 0, 22, 12] }];
  assert.equal(dimensionFaceMarks([table, room], labels, [], [], [], sheets)[33].type, 'schedule');
  assert.equal(dimensionFaceMarks([table, room], labels, [], [], [], sheets)[34], undefined);
  assert.equal(dimensionFaceMarks([table], labels, [], [{ c: [19, 6.3] }], [], sheets)[33], undefined);
  assert.equal(dimensionFaceMarks([table], labels.slice(1), [], [], [], sheets)[33], undefined);
});

test('verified outer dimensions locate the exterior under rotation and reflection', () => {
  const rect = (i, x, y, a, b) => ({ i, area: (a - x) * (b - y), poly: [[x,y], [a,y], [a,b], [x,b]] });
  const belowAxis = rect(1, 2, -1.5, 4, -0.5);
  const nearWall = rect(2, 4, 0.65, 6, 1.2);
  const withinWall = rect(3, 0, 1.52, 12, 4.5);
  const crossesWall = { ...rect(4, 7, 0.7, 8.8, 2.6), name: '作業室' };
  const above = rect(5, 2, 4.6, 5, 5.8);
  const floorFaces = [belowAxis, nearWall, withinWall, crossesWall, above];
  const chain = Array.from({ length: 4 }, (_, i) => [3*i, 0, 3*i+3, 0]);
  const ticks = Array.from({ length: 5 }, (_, i) => [3*i, 0, 3*i, 0.4]);
  const lines = [...chain, ...ticks, [0,1.3,12,1.3], [0,1.52,12,1.52]];
  const labels = chain.map(([a,,b]) => ({ t: '3,000', x: (a + b) / 2, y: -0.12 }));
  const turns = [
    ['下', (x,y) => [x,y]], ['右', (x,y) => [-y,x]], ['上', (x,y) => [-x,-y]],
    ['左', (x,y) => [y,-x]], ['上', (x,y) => [x,-y]], ['下', (x,y) => [-x,y]],
  ];
  for (const [side, turn] of turns) {
    const Fs = floorFaces.map(face => ({ ...face, poly: face.poly.map(p => turn(...p)) }));
    const Ts = labels.map(({ t, x, y }) => { const p = turn(x,y); return { t, x: p[0], y: p[1] }; });
    const Ss = lines.map(([x,y,a,b]) => [...turn(x,y), ...turn(a,b)]);
    const marks = dimensionFaceMarks(Fs, Ts, [], [], Ss);
    assert.deepEqual(Object.keys(marks), ['1', '2', '4'], side);
    assert.deepEqual([marks[1].s, marks[1].side, marks[2].s, marks[2].side, marks[4].s, marks[4].side],
      ['out', side, 'out', side, 'hold', side]);
  }
  assert.deepEqual(dimensionFaceMarks(floorFaces, [], [], [], lines), {});
  assert.deepEqual(dimensionFaceMarks(floorFaces, labels, [], [], lines.slice(0, -1)), {});
  const protectedMarks = dimensionFaceMarks(floorFaces, [...labels, { t: 'PS', x: 3, y: -1 }],
    [{ t: 'sink', b: [4.8, 0.7, 5.3, 1.1] }], [], lines);
  assert.deepEqual(Object.keys(protectedMarks), ['4']);
  const sheets = [{ box: [-1,-3,13,6] }, { box: [-1,0,13,6] }];
  assert.deepEqual(dimensionFaceMarks(floorFaces, labels, [], [], lines, sheets), {});
  const part = { box: [1,-2,4.5,-0.2] };
  assert.deepEqual(Object.keys(dimensionFaceMarks(floorFaces, labels, [], [], lines, [sheets[0], part])), ['2', '4']);
  assert.deepEqual(dimensionFaceMarks(floorFaces, labels, [], [], lines, [{ ...sheets[0], kind: 'table' }]), {});
});
