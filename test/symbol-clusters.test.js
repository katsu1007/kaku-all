import test from 'node:test';
import assert from 'node:assert/strict';
import { dxfMetersPerUnit, extractSymbolShapeCandidates } from '../public/readers/dxf/symbol-clusters.js';

const line = (x1, y1, x2, y2, z1 = 0, z2 = 0) => ({ type: 'LINE', start: { x: x1, y: y1, z: z1 }, end: { x: x2, y: y2, z: z2 } });
const box = (x, y, w, h) => [line(x,y,x+w,y), line(x+w,y,x+w,y+h), line(x+w,y+h,x,y+h), line(x,y+h,x,y)];

test('maps only supported DXF unit declarations to meters', () => {
  assert.equal(dxfMetersPerUnit(4), 0.001);
  assert.equal(dxfMetersPerUnit(6), 1);
  assert.equal(dxfMetersPerUnit(0), null);
  assert.equal(dxfMetersPerUnit(99), null);
});

test('extracts connected furniture-sized geometry as unclassified review candidates', () => {
  const result = extractSymbolShapeCandidates(box(0, 0, 1200, 600), 0.001);
  assert.equal(result.status, 'provisional');
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].shortMm, 600);
  assert.equal(result.candidates[0].longMm, 1200);
  assert.equal(result.candidates[0].status, 'candidate_not_ground_truth');
  assert.equal(result.candidates[0].classLabel, null);
  assert.equal(result.candidates[0].lineCount, 4);
});

test('does not produce semantic or area-ready labels from a shape', () => {
  const result = extractSymbolShapeCandidates(box(0, 0, 1200, 600), 0.001);
  assert.equal('category' in result.candidates[0], false);
  assert.equal('pointsM' in result.candidates[0], false);
});

test('withholds extraction when scale is missing or invalid', () => {
  for (const scale of [null, 0, -1, Number.NaN]) {
    const result = extractSymbolShapeCandidates(box(0, 0, 1200, 600), scale);
    assert.equal(result.status, 'withheld');
    assert.equal(result.candidates.length, 0);
  }
});

test('rejects huge wall-like and too-small components instead of treating them as fixtures', () => {
  assert.equal(extractSymbolShapeCandidates(box(0, 0, 8000, 3000), 0.001).candidates.length, 0);
  assert.equal(extractSymbolShapeCandidates(box(0, 0, 200, 150), 0.001).candidates.length, 0);
});

test('does not connect independent lines merely because one line has two endpoints', () => {
  const result = extractSymbolShapeCandidates([line(0,0,1200,0)], 0.001);
  assert.equal(result.candidates.length, 0);
});

test('does not silently accept a scan that contains non-planar lines', () => {
  const lines = [...box(0, 0, 1200, 600), line(200,200,1000,200,0,1)];
  const result = extractSymbolShapeCandidates(lines, 0.001);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.acceptedLineCount, 4);
  assert.equal(result.unsupportedLineCount, 1);
  assert.equal(result.status, 'incomplete');
  assert.equal(result.reason, 'unsupported_lines');
});

test('keeps coincident plan shapes at different elevations as separate candidates', () => {
  const lower = box(0, 0, 1200, 600);
  const upper = box(0, 0, 1200, 600).map(entity => ({
    ...entity,
    start: { ...entity.start, z: 100 },
    end: { ...entity.end, z: 100 }
  }));
  const result = extractSymbolShapeCandidates([...lower, ...upper], 0.001);
  assert.equal(result.status, 'provisional');
  assert.equal(result.candidates.length, 2);
  assert.deepEqual(result.candidates.map(candidate => candidate.lineCount), [4, 4]);
});

test('marks malformed line geometry incomplete rather than hiding the skipped line', () => {
  const lines = [...box(0, 0, 1200, 600), line(Number.NaN, 0, 100, 100)];
  const result = extractSymbolShapeCandidates(lines, 0.001);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.unsupportedLineCount, 1);
  assert.equal(result.status, 'incomplete');
  assert.equal(result.reason, 'unsupported_lines');
});

test('reports incomplete rather than partial output after input line cap', () => {
  const result = extractSymbolShapeCandidates(Array.from({ length: 5 }, (_, i) => line(i,0,i+1,1)), 0.001, { maxLines: 4 });
  assert.equal(result.status, 'incomplete');
  assert.equal(result.reason, 'line_limit');
  assert.equal(result.candidates.length, 0);
  assert.equal(result.omittedLineCount, 1);
});

test('reports incomplete rather than partial output after endpoint comparison cap', () => {
  const dense = [...box(0,0,1200,600), ...box(0,0,1200,600)];
  const result = extractSymbolShapeCandidates(dense, 0.001, { maxEndpointChecks: 1 });
  assert.equal(result.status, 'incomplete');
  assert.equal(result.reason, 'endpoint_check_limit');
  assert.equal(result.candidates.length, 0);
});
