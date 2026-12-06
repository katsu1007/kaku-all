import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyRoomBoundaryCandidates } from '../public/readers/dxf/room-boundary-candidates.js';
import { stitchWallLineLoops } from '../public/readers/dxf/stitch-wall-lines.js';
const poly=(layer,points,closed=true)=>({type:'LWPOLYLINE',layer,points:points.map(([x,y])=>({x,y,bulge:0})),closed});
const square=(layer,x,y,size)=>poly(layer,[[x,y],[x+size,y],[x+size,y+size],[x,y+size]]);
test('keeps a closed room-sized wall-layer outline as review-only candidate',()=>{const r=classifyRoomBoundaryCandidates([square('A-WALL',0,0,5000)],4);assert.equal(r.candidates.length,1);assert.equal(r.candidates[0].areaM2,25);assert.equal(r.candidates[0].status,'candidate_not_ground_truth');});
test('excludes explicitly furniture-named closed outlines with a reason',()=>{const r=classifyRoomBoundaryCandidates([square('家具',0,0,4000)],4);assert.equal(r.candidates.length,0);assert.match(r.excluded[0].reason,/家具/);});
test('excludes small furniture-like closed outlines',()=>{const r=classifyRoomBoundaryCandidates([square('0',0,0,1000)],4);assert.equal(r.candidates.length,0);assert.match(r.excluded[0].reason,/面積/);});
test('excludes very narrow room-shaped outlines for manual review',()=>{const r=classifyRoomBoundaryCandidates([poly('0',[[0,0],[20000,0],[20000,1000],[0,1000]])],4);assert.equal(r.candidates.length,0);assert.match(r.excluded[0].reason,/細長/);});
test('refuses area when INSUNITS is absent or unsupported',()=>{const r=classifyRoomBoundaryCandidates([square('A-WALL',0,0,5000)],0);assert.deepEqual(r.candidates,[]);assert.equal(r.unitsKnown,false);});
test('does not mistake an open polyline for a closed room boundary',()=>{const r=classifyRoomBoundaryCandidates([poly('A-WALL',[[0,0],[5000,0],[5000,5000]],false)],4);assert.equal(r.candidates.length,0);});

test('rejects a self-crossing outline instead of using its algebraic area',()=>{const r=classifyRoomBoundaryCandidates([poly('A-WALL',[[0,0],[5000,5000],[0,5000],[5000,0]])],4);assert.equal(r.candidates.length,0);assert.match(r.excluded[0].reason,/交差/);});

test('joins four separate LINE entities with small endpoint gaps into one review candidate',()=>{
  const line=(x1,y1,x2,y2)=>({type:'LINE',layer:'A-WALL',start:{x:x1,y:y1},end:{x:x2,y:y2}});
  const input=[line(0,0,5000,0),line(5000.001,0,5000,5000),line(5000,5000,0,5000),line(0,5000,0,0)];
  const joined=stitchWallLineLoops(input);
  assert.equal(joined.loops.length,1);
  const result=classifyRoomBoundaryCandidates(joined.loops,4);
  assert.equal(result.candidates.length,1);
  assert.ok(Math.abs(result.candidates[0].areaM2-25)<0.001);
  assert.equal(result.candidates[0].source,'stitched_line_loop');
  assert.equal(result.candidates[0].status,'candidate_not_ground_truth');
});

test('traces the two bounded faces formed by touching wall-line loops',()=>{
  const line=(x1,y1,x2,y2)=>({type:'LINE',layer:'partition',start:{x:x1,y:y1},end:{x:x2,y:y2}});
  const input=[line(0,0,5000,0),line(5000,0,5000,5000),line(5000,5000,0,5000),line(0,5000,0,0),line(5000,0,10000,0),line(10000,0,10000,5000),line(10000,5000,5000,5000)];
  const joined=stitchWallLineLoops(input);
  assert.equal(joined.loops.length,2);
  assert.deepEqual(joined.loops.map(loop=>loop.points.length),[4,4]);
});

test('splits continuous wall lines where a partition terminates on them',()=>{
  const line=(x1,y1,x2,y2)=>({type:'LINE',layer:'partition',start:{x:x1,y:y1},end:{x:x2,y:y2}});
  const joined=stitchWallLineLoops([line(0,0,10000,0),line(10000,0,10000,5000),line(10000,5000,0,5000),line(0,5000,0,0),line(5000,0,5000,5000)]);
  assert.equal(joined.loops.length,2);
  const areas=joined.loops.map(loop=>Math.abs(loop.points.reduce((sum,p,i)=>{const q=loop.points[(i+1)%loop.points.length];return sum+p.x*q.y-q.x*p.y;},0)/2));
  assert.ok(areas.every(area=>Math.abs(area-25_000_000)<100));
});

test('keeps coincident XY outlines on distinct constant-Z planes separate',()=>{
  const line=(x1,y1,x2,y2,z)=>({type:'LINE',layer:'wall',start:{x:x1,y:y1,z},end:{x:x2,y:y2,z}});
  const oneFloor=[line(0,0,5000,0,0),line(5000,0,5000,5000,0),line(5000,5000,0,5000,0),line(0,5000,0,0,0)];
  const otherFloor=oneFloor.map(edge=>line(edge.start.x,edge.start.y,edge.end.x,edge.end.y,3000));
  const result=stitchWallLineLoops([...oneFloor,...otherFloor]);
  assert.equal(result.incomplete,false);
  assert.equal(result.loops.length,2);
});

test('does not flatten even a very small sloped 3D line into a 2D room boundary',()=>{
  const line=(x1,y1,x2,y2,z1=0,z2=z1)=>({type:'LINE',layer:'wall',start:{x:x1,y:y1,z:z1},end:{x:x2,y:y2,z:z2}});
  const result=stitchWallLineLoops([line(0,0,5000,0,0,1e-9),line(5000,0,5000,5000),line(5000,5000,0,5000),line(0,5000,0,0)]);
  assert.equal(result.incomplete,true);
  assert.deepEqual(result.loops,[]);
});

test('does not infer a room from an open line chain or furniture layer',()=>{
  const line=(x1,y1,x2,y2,layer='0')=>({type:'LINE',layer,start:{x:x1,y:y1},end:{x:x2,y:y2}});
  assert.equal(stitchWallLineLoops([line(0,0,5000,0),line(5000,0,5000,5000),line(5000,5000,0,5000)]).loops.length,0);
  assert.equal(stitchWallLineLoops([line(0,0,5000,0,'furniture'),line(5000,0,5000,5000,'furniture'),line(5000,5000,0,5000,'furniture'),line(0,5000,0,0,'furniture')]).loops.length,0);
});

test('returns an empty result for no lines and marks invalid geometry as incomplete',()=>{
  assert.deepEqual(stitchWallLineLoops([]).loops,[]);
  const lines=[{type:'LINE',layer:'wall',start:{x:0,y:0},end:{x:5000,y:0}},{type:'LINE',layer:'wall',start:{x:5000,y:0},end:{x:5000,y:5000}},{type:'LINE',layer:'wall',start:{x:5000,y:5000},end:{x:0,y:5000}},{type:'LINE',layer:'wall',start:{x:0,y:5000},end:{x:0,y:0}},{type:'LINE',layer:'wall',start:{x:NaN,y:0},end:{x:1,y:1}}];
  const result=stitchWallLineLoops(lines);
  assert.equal(result.incomplete,true);
  assert.deepEqual(result.loops,[]);
});
