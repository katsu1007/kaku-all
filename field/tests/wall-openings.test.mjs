import test from 'node:test';
import assert from 'node:assert/strict';
import { check, netQty, roomGeom } from '../js/calc.js';
import { measuredWallLength, verifyWallOpenings } from '../js/reader2/wall-openings.js';

test('wall analysis checks continuous lines and true openings after rotation and reflection', () => {
  const run = { ty: 'g', len: 1, a: [1, 0], b: [2, 0] };
  const wall = [[0, 0, 3, 0], [0, 0.12, 3, 0.12]];
  const opening = [[0, 0, 1, 0], [2, 0, 3, 0], [0, 0.12, 1, 0.12], [2, 0.12, 3, 0.12]];
  for (const transform of [([x, y]) => [x, y], ([x, y]) => [-y, x], ([x, y]) => [-x, y]]) {
    const line = ([x, y, a, b]) => [...transform([x, y]), ...transform([a, b])];
    const read = lines => verifyWallOpenings([{ ...run, a: transform(run.a), b: transform(run.b) }], lines.map(line), [], []);
    assert.equal(read(wall).review.backedWidth, 1);
    assert.deepEqual(read(wall).openRuns, []);
    assert.deepEqual(read(opening).openRuns, [{ ty: 'g', len: 1 }]);
    const result = read([[1.1, 0.1, 1.9, 0.1]]);
    assert.equal(result.review.unresolvedWidth, 1);
    assert.deepEqual(result.openRuns, []);
  }
});

test('a proven dimension stroke cannot turn an opening into a wall', () => {
  const run = { ty: 'g', len: 1, a: [1, 0], b: [2, 0] };
  const jambs = [[0,0,1,0], [2,0,3,0], [0,0.12,1,0.12], [2,0.12,3,0.12]];
  const dimensions = [[1,0.25,2,0.25],[1,0.23,1,0.45],[2,0.23,2,0.45]];
  const texts = [{t:'1000',x:1.5,y:0.38}];
  assert.deepEqual(verifyWallOpenings([run], [...jambs, ...dimensions], texts, []).openRuns, [{ ty: 'g', len: 1 }]);
});

test('a split door is counted once when its parts cover one unique CAD arc', () => {
  const q = 0.8 * Math.SQRT1_2;
  const door = { c: [0, 0], m: [q, q], r: 0.8 };
  const parts = [{ ty: 'd', len: 0.5, a: [0, 0.09], b: [0.5, 0.09] },
    { ty: 'd', len: 0.3, a: [0.51, -0.04], b: [0.8, -0.04] }];
  const result = verifyWallOpenings(parts, [], [], [door]);
  assert.deepEqual(result.openRuns, [{ ty: 'd', len: 0.8 }]);
  assert.equal(result.review.joinedDoors, 1);
  assert.equal(verifyWallOpenings(parts, [], [], [door, { ...door }]).openRuns.length, 2);
  assert.equal(verifyWallOpenings([parts[1], parts[1]], [], [], [door]).openRuns.length, 2);
});

test('wall lengths count overlapping strokes once and keep the other face', () => {
  const lines = [[0,0,4,0],[2,0,0,0],[3,0,5,0],[4,0,0,0],[0,0.06,5,0.06],[5,0,5,2]];
  assert.equal(measuredWallLength(lines), 12);
  assert.equal(measuredWallLength(lines.map(([x,y,a,b])=>[-y,x,-b,a])), 12);
  assert.equal(measuredWallLength([]), 0);
});

test('unresolved deductions are shown in estimate checks and verified openings drive net quantity', () => {
  const room = { id:'r1', name:'事務室', shape:'free', qty:1, perim:20, area:24, h:2.4,
    openRuns:[{ ty:'d', len:0.8 }], wallOpeningReview:{ unresolved:1, unresolvedWidth:0.9 } };
  const line = { name:'壁クロス', cat:'wall', unit:'㎡', price:1200, basis:{measure:'wall', rooms:['r1']} };
  assert.equal(roomGeom(room).wall, 46.4);
  assert.equal(roomGeom(room).base, 19.2);
  assert.equal(netQty(line, [room]), 46.4);
  assert.ok(check({rooms:[room], lines:[line]}).some(issue => issue.roomId === 'r1' && issue.msg.includes('控除を保留')));
  assert.ok(!check({rooms:[{ ...room, openOff:true }], lines:[line]}).some(issue => issue.msg.includes('控除を保留')));
});
