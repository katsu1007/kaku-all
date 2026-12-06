import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addRoomOutlines, checkDxfLines, compareFloorReadings, confirmedRoomName, graphRoomAt, linesInSheet, recoverMissingDoorRooms, repairOfficeFaces, roomLabelsForRegistration, straightenDoorThresholds, trimImportedDoorSweeps, withoutContainedFurniture } from '../js/geometry-check.js';
import { dxf, jww } from '../js/cad.js';
import { faceInteriorPoint } from '../js/drawing.js';
import { pip } from '../js/lighting.js';

const polygon = [[0,0],[4,0],[4,2],[2,2],[2,4],[0,4]];
const closed = polygon.map((p,i) => [...p,...polygon[(i+1)%polygon.length]]);

test('graph rescue reads a concave room and refuses an open or out-of-scope boundary', () => {
  const result = graphRoomAt(closed, 1, 1);
  assert.equal(result.candidate.area, 12);
  assert.equal(result.candidate.points.length, 6);
  assert.equal(graphRoomAt(closed.slice(1), 1, 1).candidate, null);
  assert.equal(graphRoomAt(closed, 3, 3).candidate, null);
  assert.equal(graphRoomAt(closed, 1, 1, [0,0,3,4]).candidate, null);
});

test('DXF preserves original geometry and verifies a separate room layer on re-read', () => {
  const G = { lines: [[0.0001234,0,1,0,0]], texts: [{s:'検証\n室',x:1,y:1,h:2,layer:2}] };
  assert.equal(addRoomOutlines(G, [{i:7, poly:polygon}], [{faces:[7,7]}]), 6);
  assert.equal(G.lines[0][0], 0.0001234);
  const bytes = dxf(G), checked = checkDxfLines(bytes,G.lines);
  assert.equal(checked.count,7);
  assert.equal(checked.ok,true);
  assert.equal(checkDxfLines(bytes,G.lines.slice(1)).ok,false);
  assert.match(new TextDecoder('shift_jis').decode(bytes), /検証 室/);
});

test('the graph receives no lines whose endpoints cross the selected plan boundary', () => {
  const near = [[0,0,2,0],[2,0,2,2],[2,2,0,2],[0,2,0,0]];
  const crossing = [[1,-3,1,4],[2,1,5,1]];
  assert.deepEqual(linesInSheet([...near, ...crossing], [0,0,2,2]), near);
  assert.equal(graphRoomAt(near, 0.5, 1).candidate.area, 4);
});

test('a 20 mm collinear discontinuity is traceable and a doorway is not closed', () => {
  const withGap = gap => [[0,0,2,0],[2+gap,0,4,0],[4,0,4,3],[4,3,0,3],[0,3,0,0]];
  const result = graphRoomAt(withGap(0.02),1,1);
  assert.equal(result.candidate.area,12);
  assert.equal(result.joins.length,1);
  assert.equal(result.inputLines.length,5);
  assert.equal(graphRoomAt(withGap(0.8),1,1).candidate,null);
  assert.equal(graphRoomAt(withGap(0.8),1,1).joins.length,0);
});

test('a recognized door swing is replaced by its threshold and retains an opening', () => {
  const arc = Array.from({length:9}, (_,i) => {
    const angle = Math.PI / 2 * (1-i/8);
    return [0.8*Math.cos(angle),0.8*Math.sin(angle)];
  });
  const room = [[0,0],...arc,[3,0],[3,3],[-1,3],[-1,0]];
  const door = {c:[0,0],m:[Math.sqrt(0.32),Math.sqrt(0.32)],r:0.8};
  const result = straightenDoorThresholds(room,[door]);
  assert.equal(result.runs.length,1);
  assert.equal(result.runs[0].len,0.8);
  assert.equal(result.points.length,6);
  assert.ok(result.points.some(([x,y])=>x===-1&&y===0));
  assert.deepEqual(straightenDoorThresholds(room,[{...door,m:[-1,-1]}]).points,room);
});

test('office recovery requires wall support and preserves conflicting or registered faces', () => {
  const rect = (i, x, y, a, b) => ({ i, area: (a - x) * (b - y), peri: 2 * (a - x + b - y),
    poly: [[x, y], [a, y], [a, b], [x, b]] });
  const fragments = Array.from({ length: 5 }, (_, i) => rect(i, i + 1, 2, i + 1.75, 3));
  const candidate = rect(10, 0, 0, 8, 5);
  const plan = { faces: fragments, segs: candidate.poly.map((p, i) => [...p, ...candidate.poly[(i + 1) % 4]]) };
  const alternate = { faces: [candidate] };
  const sheets = [{ box: [-1, -1, 9, 6], kind: 'plan' }];
  const texts = [{ x: 1.25, y: 2.5, t: '事務室' }, { x: 2, y: 1, t: 'デスク' }, { x: 4, y: 4, t: '書棚' }];
  const recover = (input, protect = [], labels = texts) => repairOfficeFaces(input, alternate, sheets, labels, new Set(protect));
  assert.deepEqual(recover(plan).faces.map(face => [face.i, face.area]), [[0, 40]]);
  assert.equal(recover(plan, [1]), plan);
  assert.equal(recover(plan, [], [...texts, { x: 4, y: 4, t: 'PS' }]), plan);
  const crossing = { ...plan, faces: [...fragments, rect(20, 7, 1, 9, 3)] };
  assert.equal(recover(crossing), crossing);
  const unsupported = { ...plan, segs: plan.segs.slice(0, 2) };
  assert.equal(recover(unsupported), unsupported);
});

test('office recovery uses the corresponding existing floor only when the target walls support it', () => {
  const rect = (i, x, y, width, height) => ({ i, area: width * height, peri: 2 * (width + height),
    poly: [[x,y], [x+width,y], [x+width,y+height], [x,y+height]] });
  const source = rect(10, 10, 0, 8, 5);
  const target = rect(11, 0, 0, 8, 5);
  const fragments = Array.from({ length: 5 }, (_, i) => rect(i, i + 1, 2, 0.75, 1));
  const segs = target.poly.map((p, i) => [...p, ...target.poly[(i + 1) % 4]]);
  const plan = { faces: fragments, segs };
  const labels = [{ t: '事務室', x: 11.5, y: 2.5 }, { t: '事務室', x: 1.5, y: 2.5 },
    { t: '机テーブル', x: 3, y: 2.5 }, { t: '椅子', x: 4, y: 2.5 }];
  const sheets = [{ title: '1階現況', kind: 'now', box: [9,-1,19,6] },
    { title: '1階改修', kind: 'plan', box: [-1,-1,9,6] }];
  const recover = (d, floors) => repairOfficeFaces(d, { faces: [source] }, floors, labels, new Set());
  assert.deepEqual(recover(plan, sheets).faces.map(f => [f.i, f.area]), [[0, 40]]);
  assert.equal(recover(plan, [sheets[0], { ...sheets[1], title: '2階改修' }]), plan);
  const changedWall = { ...plan, segs: segs.slice(0, 2) };
  assert.equal(recover(changedWall, sheets), changedWall);
});

test('a contained furniture face is already part of the office area', () => {
  const rect = (i, x, y, w, h) => ({ i, area: w * h, peri: 2 * (w + h),
    poly: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
  const room = rect(15, 0, 0, 12, 10), booth = rect(21, 2, 2, 2, 2);
  const toilet = rect(22, 7, 2, 2, 2), neighbor = rect(23, 12, 1, 4, 6);
  const plan = { faces: [room, booth, toilet, neighbor],
    segs: room.poly.map((p, i) => [...p, ...room.poly[(i + 1) % 4]]) };
  const sheets = [{ box: [-1, -1, 17, 11] }];
  const labels = [{ t: '事務スペース', x: 5, y: 6 }, { t: '接客ブース', x: 2.5, y: 1.7 },
    { t: '書棚', x: 7.8, y: 3 }, { t: 'トイレ', x: 8, y: 3.5 }];
  const clean = (input = plan, protect = [], openings = {}, fixtures = []) =>
    withoutContainedFurniture(input, sheets, labels, new Set(protect), openings, fixtures);
  assert.deepEqual(clean().faces, [room, toilet, neighbor]);
  assert.equal(clean(plan, [21]), plan);
  assert.equal(clean(plan, [], { 21: [{ ty: 'd' }] }), plan);
  assert.equal(clean(plan, [], {}, [{ t: 'sink', b: [2, 2, 3, 3] }]), plan);
  const incompleteWall = { ...plan, segs: plan.segs.slice(0, 3) };
  assert.equal(clean(incompleteWall), incompleteWall);
});

test('office recovery from a blank spot asks for review of a shaft at the boundary', () => {
  const rect = (i, x, y, w, h) => ({ i, area: w * h, peri: 2 * (w + h),
    poly: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
  const candidate = rect(10, 0, 0, 8, 5);
  const fragments = Array.from({ length: 5 }, (_, i) => rect(i, i + 1, 1, 0.75, 1));
  const plan = { faces: fragments, segs: candidate.poly.map((p, i) => [...p, ...candidate.poly[(i + 1) % 4]]) };
  const labels = [{ t: '事務スペース', x: 4, y: 3 }, { t: 'デスク', x: 2, y: 1 },
    { t: '椅子', x: 3, y: 2 }, { t: 'PS', x: 4, y: 4.85 }];
  const recover = (useLabels, reviewAt, protectedIds = new Set()) => repairOfficeFaces(plan, { faces: [candidate] },
    [{ box: [-1, -1, 9, 6] }], useLabels, protectedIds, {}, { reviewAt });
  assert.equal(recover(labels), plan);
  assert.deepEqual(recover(labels, [4, 3]).faces.map(f => [f.area, f.officeBoundaryLabels]), [[40, ['PS']]]);
  assert.equal(recover(labels, [4, 3], new Set([2])), plan);
  assert.equal(recover([...labels, { t: '倉庫', x: 5, y: 2 }], [4, 3]), plan);
  assert.equal(recover(labels, [4, 5.5]), plan);
});

test('both floor readings recover the same furniture footprint while leaving stair treads separate', () => {
  const original = { i: 12, area: 45, poly: [[0,0],[2,0],[2,1],[5,1],[5,0],[9,0],[9,3],[7,3],[7,6],[0,6]] };
  const alternative = { i: 6, area: 54, poly: [[0,0],[9,0],[9,6],[0,6]] };
  const outline = [original, alternative].flatMap(({ poly }) => poly.map((p, i) => [...p, ...poly[(i + 1) % poly.length]]));
  const treads = Array.from({ length: 7 }, (_, i) => [7, 3.25 + i * 0.27, 9, 3.25 + i * 0.27]);
  const labels = [{ t: '受付スペース', x: 4, y: 3 }, { t: 'パンフレットスタンド', x: 3, y: 0.3 }];
  const compare = (chosen, segs = [...outline, ...treads], text = labels, extra = []) =>
    compareFloorReadings(chosen, { faces: [original, ...extra] }, { faces: [alternative] }, segs, text, [-1,-1,10,7]);
  for (const face of [original, alternative]) {
    const r = compare(face);
    assert.equal(r.area, 48);
    assert.equal(r.automatic, true);
    assert.equal(r.perim, 30);
    assert.equal(r.stairs[0].area, 6);
    assert.equal(r.furniture[0].area, 3);
    assert.equal(pip(8, 4, r.points), false);
    assert.equal(pip(4, 0.5, r.points), true);
  }
  assert.equal(compare(original, outline), null);
  assert.equal(compare(original, undefined, [...labels, { t: 'PS', x: 3, y: 0.5 }]), null);
  const separate = { i: 30, area: 1, poly: [[3,0],[4,0],[4,1],[3,1]] };
  assert.equal(compare(original, undefined, labels, [separate]), null);
  const uncertain = { ...original, area: 42.9, poly: [...original.poly, [0,4],[0.7,4],[0.7,1],[0,1]] };
  const uncertainEdges = uncertain.poly.map((p, i) => [...p, ...uncertain.poly[(i + 1) % uncertain.poly.length]]);
  const review = compareFloorReadings(uncertain, { faces: [uncertain] }, { faces: [alternative] },
    [...outline, ...treads, ...uncertainEdges], labels, [-1,-1,10,7]);
  assert.equal(review.automatic, false);
  assert.ok(review.other.some(patch => patch.area > 2));
});

test('large JWW exports retain the later class references and the room boundary layer', () => {
  const engine = readFileSync(new URL('../js/kaku-engine.html', import.meta.url), 'utf8');
  const source = engine.slice(engine.indexOf('function jwwRead(buf)'), engine.indexOf('function jwwGeom(buf)'));
  const read = new Function(`${source}; return jwwRead;`)();
  for (const count of [32765, 65534]) {
    const lines = Array.from({ length: count }, (_, i) => [0, i * 0.001, 2, i * 0.001, i ? 0 : 3]);
    const texts = ['受付スペース', '44.24㎡'].map((s, i) => ({ s, x: 0, y: i, h: 3, layer: 2 }));
    const file = read(jww({ lines, texts }, 50).buffer);
    assert.equal(file.items.length, count + texts.length);
    assert.equal(file.lay[0][file.items[0].lay], '区画輪郭');
    assert.equal(file.items[0].x2 * file.scale[0] / 1000, 2);
    assert.deepEqual(file.items.slice(-texts.length).map(t => [t.t, t.s]), texts.map(t => ['moji', t.s]));
  }
});

test('automatic room registration needs both readers, a room label, and wall support', () => {
  const face = { i: 1, area: 12, poly: [[0,0],[4,0],[4,3],[0,3]] };
  const same = { ...face, i: 2, poly: [[0.02,0],[4,0],[4,3],[0.02,3]] };
  const partial = { ...same, poly: [[0,0],[4,0],[4,3],[2,3],[2,2],[0,2]] };
  const segs = face.poly.map((p, i) => [...p, ...face.poly[(i + 1) % face.poly.length]]);
  const labels = roomLabelsForRegistration([{ t: '会議室', x: 2, y: 1 }, { t: '受付カウンター', x: 3, y: 1 }]);
  assert.equal(confirmedRoomName(face, same, segs, labels), '会議室');
  assert.equal(confirmedRoomName(face, partial, segs, labels), '');
  assert.equal(confirmedRoomName(face, same, segs.slice(0, 3), labels), '');
  assert.equal(confirmedRoomName(face, same, segs, []), '');
});

test('the label anchor of a concave zone falls inside the selectable polygon', () => {
  const corridor = [[0,0], [5,0], [5,5], [4,5], [4,1], [1,1], [1,5], [0,5]];
  const center = corridor.reduce(([x,y], [a,b]) => [x+a/8, y+b/8], [0,0]);
  assert.equal(pip(...center, corridor), false);
  assert.equal(pip(...faceInteriorPoint(corridor), corridor), true);
});

test('an office fragmented by furniture can be registered with a CAD-supported shaft recess', () => {
  const rect = (i, x, y, w, h) => ({ i, area: w * h, peri: 2 * (w + h),
    poly: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
  const candidate = rect(10, 0, 0, 8, 5);
  const fragments = Array.from({ length: 5 }, (_, i) => rect(i, i + 1, 1, 0.75, 1));
  const walls = candidate.poly.map((p, i) => [...p, ...candidate.poly[(i + 1) % 4]]);
  const shaft = [[3.6, 4.6, 4.4, 4.6], [3.6, 4.6, 3.6, 5], [4.4, 4.6, 4.4, 5]];
  const plan = { faces: fragments, segs: [...walls, ...shaft] };
  const labels = [{ t: '事務スペース', x: 4, y: 3 }, { t: 'デスク', x: 2, y: 1 },
    { t: '椅子', x: 3, y: 2 }, { t: 'PS', x: 4, y: 4.8 }];
  const recover = (input, protectedIds = []) => repairOfficeFaces(input, { faces: [candidate] },
    [{ box: [-1, -1, 9, 6] }], labels, new Set(protectedIds));
  const result = recover(plan);
  assert.equal(result.faces.length, 1);
  const [face] = result.faces;
  assert.ok(Math.abs(face.area - 39.68) < 1e-9);
  assert.ok(Math.abs(face.officeShaftArea - 0.32) < 1e-9);
  assert.equal(face.officeSource, 10);
  assert.equal(face.name, '事務スペース');
  assert.ok(!pip(4, 4.8, face.poly) && pip(4, 4.55, face.poly) && pip(4.45, 4.8, face.poly));
  assert.equal(recover(plan, [2]), plan);
  const incomplete = { ...plan, segs: plan.segs.slice(0, -1) };
  assert.equal(recover(incomplete), incomplete);
});

test('a confirmed door sweep loses only its arc and retains the other room openings', () => {
  const r = 0.8, mid = Math.SQRT1_2 * r;
  const arc = Array.from({ length: 9 }, (_, i) => {
    const a = (8 - i) * Math.PI / 16;
    return [2 + r * Math.cos(a), r * Math.sin(a)];
  });
  const jambs = [[0, 0, 2, 0], [2.8, 0, 4, 0]];
  const walls = [[4, 0, 4, -3], [4, -3, 0, -3], [0, -3, 0, 0]];
  const openLeaf = [2, 0, 2, 0.8];
  for (const transform of [([x, y]) => [x, y], ([x, y]) => [-y, x], ([x, y]) => [-x, y]]) {
    const outline = [[0, 0], [2, 0], ...arc, [4, 0], [4, -3], [0, -3]].map(transform);
    const face = { i: 1, area: 12.5, cx: 2, cy: -1, poly: outline };
    const plan = { faces: [face], segs: [...jambs, ...walls, openLeaf]
      .map(line => [...transform(line.slice(0, 2)), ...transform(line.slice(2))]) };
    const doors = [{ c: transform([2, 0]), m: transform([2 + mid, mid]), r }];
    const originalRun = { ty: 'd', len: 0.75, a: transform([0, -1]), b: transform([0, -1.75]), n: transform([-1, 0]) };
    const open = { 1: [originalRun] };
    const scope = { box: [-6, -6, 6, 6], kind: 'plan' };
    const trim = (p = plan, sheets = [scope], protectedIds = []) =>
      trimImportedDoorSweeps(p, sheets, [], doors, open, new Set(protectedIds));
    const [repaired] = trim().faces;
    assert.ok(Math.abs(repaired.area - 12) < 1e-9);
    assert.equal(repaired.peri, 14);
    assert.equal(repaired.recoveredOpen.length, 2);
    assert.deepEqual(repaired.recoveredOpen[0], originalRun);
    assert.equal(repaired.recoveredOpen[1].len, 0.8);
    assert.ok(!pip(...transform([2.4, 0.3]), repaired.poly));
    assert.ok(pip(...transform([2.4, -0.3]), repaired.poly));
    const unresolved = { ...plan, segs: plan.segs.slice(0, -1) };
    assert.equal(trim(unresolved), unresolved);
    assert.equal(trim(plan, [scope, { ...scope }]), plan);
    assert.equal(trim(plan, [scope], [1]), plan);
    const done = trim();
    assert.equal(trim(done), done);
  }
});

test('import recovers a connected floor when two readings agree around several doors', () => {
  const r = 0.7, diagonal = r * Math.SQRT1_2;
  const hinges = [1, 2.5, 4];
  const doors = hinges.map(x => ({ c: [x, 0], m: [x + diagonal, diagonal], r }));
  const rect = (i, x, y, w, h) => ({ i, area: w * h, cx: x + w / 2, cy: y + h / 2,
    poly: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
  const rooms = [rect(1, 1, 2, 1, 1), rect(2, 3, 1, 1.5, 0.8), rect(3, 6.2, 1, 0.5, 1)];
  const base = [[0,0,1,0], [1.7,0,2.5,0], [3.2,0,4,0], [4.7,0,6,0],
    [6,0,6,4], [6,4,0,4], [0,4,0,0], ...hinges.map(x => [x, 0, x, r])];
  const notch = (w, h) => [[2,4,2,4-h], [2,4-h,2+w,4-h], [2+w,4-h,2+w,4]];
  const plan = { faces: rooms, segs: [...base, ...notch(0.15, 0.45)] };
  const sheet = { box: [-1,-1,8,6], kind: 'plan' };
  const alternate = { faces: [rect(10, 0, 0, 6, 4)], open: { 10: hinges.map(x =>
    ({ ty: 'd', len: r, a: [x, 0], b: [x + r, 0], n: [0, -1] })) } };
  const recover = (p = plan, alternative = alternate, lock = [], scopes = [sheet]) =>
    recoverMissingDoorRooms(p, alternative, scopes, [], doors, new Set(lock));
  const result = recover();
  assert.deepEqual(result.faces.map(f => f.i), [2, 3]);
  const [floor, exterior] = result.faces;
  assert.equal(exterior, rooms[2]);
  assert.ok(Math.abs(floor.area - 23.9325) < 1e-8);
  assert.ok(pip(1, 1, floor.poly));
  assert.ok(!pip(2.07, 3.7, floor.poly));
  assert.deepEqual(floor.recoveredOpen.map(r => r.len), [0.7, 0.7, 0.7]);
  assert.equal(recover(result), result);
  assert.equal(recover(plan, alternate, [1]), plan);
  assert.equal(recover(plan, alternate, [], [sheet, { ...sheet }]), plan);
  const crosses = { ...plan, faces: [...rooms, rect(6, 5.3, 1, 1.2, 1)] };
  assert.equal(recover(crosses), crosses);
  const displacedDoor = { ...alternate, open: { 10: alternate.open[10].map((run, i) => i === 0
    ? { ...run, a: [7, 4], b: [7.7, 4] } : run) } };
  assert.equal(recover(plan, displacedDoor), plan);
  const largeDisagreement = { ...plan, segs: [...base, ...notch(0.15, 1.02)] };
  assert.equal(recover(largeDisagreement), largeDisagreement);
});

test('grouped CAD faces remove shared edges and keep both faces of drawn partitions', async () => {
  const { groupGeom } = await import('../js/drawing.js');
  const { roomOpeningCandidates } = await import('../js/legacy.js');
  const f = { i: 1, area: 4, peri: 8, poly: [[0,0], [2,0], [2,2], [0,2]],
    recoveredOpen: [{ ty: 'd', len: 0.8, a: [2,0.6], b: [2,1.4], n: [1,0] }] };
  const moved = gap => ({ i: 2, area: 4, peri: 8, poly: [[2+gap,0], [4+gap,0], [4+gap,2], [2+gap,2]], recoveredOpen: [] });
  const faces = [f, moved(0)];
  assert.deepEqual(groupGeom(faces), { area: 8, perim: 12, walls: [6,6] });
  assert.deepEqual(roomOpeningCandidates([1,2], { faces }, {}), []);
  const partition = [f, moved(0.04)];
  assert.deepEqual(groupGeom(partition).walls, [8,8]);
  assert.equal(roomOpeningCandidates([1,2], { faces: partition }, {})[0].faceId, 1);
});

test('an enclosed door-adjacent zone is promoted only within the corresponding plan', async () => {
  const { recoverAdjacentDoorZones } = await import('../js/geometry-check.js');
  const r = 0.6, corner = r * Math.SQRT1_2;
  const leaf = { c: [1, 3], m: [1 + corner, 3 + corner], r };
  const guide = {
    i: 1, no: 1, area: 12, poly: [[0,0],[4,0],[4,3],[0,3]], recoveredOpen: [
      { ty: 'd', len: r, a: [1,3], b: [1.6,3], n: [0,1] },
      { ty: 'd', len: r, a: [0,0.6], b: [0,1.2], n: [-1,0] }
    ]
  };
  const plan = { faces: [guide], segs: [[0,3,1,3],[1.6,3,2,3],[2,3,2,4.3],[2,4.3,0,4.3],[0,4.3,0,3],[1,3,1,3.6]] };
  const sheet = { box: [-1,-1,6,6], kind: 'plan' };
  const result = recoverAdjacentDoorZones(plan, [sheet], [], [leaf], [{ i: 50 }]);
  assert.equal(result.faces.length, 2);
  assert.equal(result.faces[1].i, 51);
  assert.ok(Math.abs(result.faces[1].area - 2.6) < 1e-8);
  assert.equal(recoverAdjacentDoorZones(result, [sheet], [], [leaf]), result);
  assert.equal(recoverAdjacentDoorZones(plan, [sheet, { box: [-1,3.1,6,6], kind: 'table' }], [], [leaf]), plan);
});

test('an overstated CAD floor count uses the closed outline when the walls support it', async () => {
  const { correctSupportedFloorAreas } = await import('../js/geometry-check.js');
  const face = { i: 1, area: 11, peri: 12, poly: [[0,0], [4,0], [4,2], [0,2]] };
  const plan = { faces: [face], segs: [[0,0,4,0], [4,0,4,2], [4,2,0,2], [0,2,0,0]] };
  const read = (input = plan, analysis = {}, texts = [], protect = []) =>
    correctSupportedFloorAreas(input, analysis, texts, new Set(protect));
  const result = read();
  assert.equal(result.faces[0].area, 8);
  assert.equal(result.faces[0].areaFromOutline, true);
  assert.equal(result.faces[0].peri, 12);
  assert.equal(result.faces[0].poly, face.poly);
  assert.equal(read(result), result);
  assert.equal(read(plan, {}, [], [1]), plan);
  assert.equal(read(plan, { marks: { 1: { type: 'frame' } } }), plan);
  assert.equal(read(plan, { sheets: [{ box: [-1,-1,2,3] }, { box: [2,-1,5,3] }] }), plan);
  const noWall = { ...plan, segs: [[0,-0.2,0,0.3], [4,-0.2,4,0.3], ...plan.segs.slice(1)] };
  assert.equal(read(noWall), noWall);
  const dimension = { ...noWall, segs: [...noWall.segs, plan.segs[0]] };
  assert.equal(read(dimension, {}, [{ t: '4000', x: 2, y: 0.1 }]), dimension);
});
