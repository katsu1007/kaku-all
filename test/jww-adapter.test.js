import test from 'node:test';
import assert from 'node:assert/strict';
import { collectJwwDocument } from '../public/readers/jww/ezjww-adapter.js';

const base = { layer_group: 0, layer: 0 };
function sampleDocument(version = 230) {
  return {
    header: { version, layer_groups: [{ name: 'group', layers: [{ name: 'wall' }] }] },
    entities: [
      { type: 'LINE', base, start_x: 0, start_y: 0, end_x: 1000, end_y: 0 },
      { type: 'ARC', base, center_x: 200, center_y: 100, radius: 50, start_angle: 0, arc_angle: Math.PI, flatness: 1, tilt_angle: 0 },
      { type: 'CIRCLE', base, center_x: 400, center_y: 100, radius: 25, is_full_circle: true },
      { type: 'SOLID', base, point1_x: 0, point1_y: 0, point2_x: 1, point2_y: 0, point3_x: 1, point3_y: 1, point4_x: 0, point4_y: 1 },
      { type: 'TEXT', base, content: 'text', start_x: 1, start_y: 2, end_x: 3, end_y: 2 }
    ],
    entity_counts: { LINE: 1, ARC: 1, CIRCLE: 1, SOLID: 1, TEXT: 1 },
    block_defs: [], images: [], diagnostics: [],
    validation: { has_unresolved: false, total_references: 0 }
  };
}

function convertedRectangle({ minX = 1000, minY = 1000, width = 500, height = 700, withContext = true } = {}) {
  const entities = [
    { type: 'LINE', layer: 'furniture', x1: minX, y1: minY, x2: minX + width, y2: minY },
    { type: 'LINE', layer: 'furniture', x1: minX + width, y1: minY, x2: minX + width, y2: minY + height },
    { type: 'LINE', layer: 'furniture', x1: minX + width, y1: minY + height, x2: minX, y2: minY + height },
    { type: 'LINE', layer: 'furniture', x1: minX, y1: minY + height, x2: minX, y2: minY },
    { type: 'LINE', layer: 'wall', x1: -1000, y1: 0, x2: 4000, y2: 0 },
    { type: 'LINE', layer: 'detail', x1: 200, y1: 10, x2: 210, y2: 10 },
    { type: 'TEXT', layer: 'label', x: 1200, y: 1200, height: 15, content: 'label' },
    { type: 'CIRCLE', layer: 'fixture', center_x: 3000, center_y: 500, radius: 20 },
    { type: 'POINT', layer: 'marker', x: 0, y: 0 }
  ];
  if (!withContext) return { entities: entities.slice(0, 4), blocks: [], unsupported_entities: [] };
  return { entities, blocks: [], unsupported_entities: [] };
}

test('adapts native v230 geometry when block-expanded conversion is unavailable without claiming verified scale', () => {
  const result = collectJwwDocument(sampleDocument(230), 1024);
  assert.equal(result.format, 'JWW v230（ezjww）');
  assert.equal(result.entityCount, 5);
  assert.equal(result.geometryCount, 4);
  assert.equal(result.previewTexts.length, 1);
  assert.equal(result.previewTexts[0].text, 'text');
  assert.equal(result.layerCount, 1);
  assert.equal(result.parserDiagnostics, 0);
  assert.equal(result.previewGeometry[1].sweepAngle, 180);
  assert.deepEqual(result.candidates, []);
  assert.equal(result.symbolReview.status, 'withheld');
  assert.equal(result.unitsKnown, false);
  assert.equal(result.loadStatus, 'loaded');
  assert.equal(result.conversionStatus, 'not_available');
  assert.equal(result.candidateStatus, 'withheld');
  assert.equal(result.size, 1024);
});

test('uses expanded DXF geometry for preview and emits only unclassified review candidates', () => {
  const result = collectJwwDocument(sampleDocument(), 4096, convertedRectangle());
  assert.equal(result.entityCount, 9);
  assert.equal(result.sourceEntityCount, 5);
  assert.equal(result.geometryCount, 7);
  assert.equal(result.previewGeometry.length, 7);
  assert.equal(result.previewTexts[0].text, 'label');
  assert.equal(result.layerCount, 6);
  assert.equal(result.unitsKnown, false);
  assert.equal(result.unit, 'mm（変換座標）');
  assert.equal(result.symbolReview.status, 'provisional');
  assert.equal(result.loadStatus, 'loaded');
  assert.equal(result.conversionStatus, 'complete');
  assert.equal(result.candidateStatus, 'provisional');
  assert.equal(result.symbolReview.sourceLineCount, 6);
  assert.equal(result.symbolReview.acceptedLineCount, 6);
  assert.equal(result.symbolReview.approximatedCircleCount, 1);
  assert.equal(result.symbolReview.excludedShortLineCount, 0);
  assert.equal(result.symbolReview.candidates.length, 1);
  assert.equal(result.symbolReview.candidates[0].shortMm, 500);
  assert.equal(result.symbolReview.candidates[0].longMm, 700);
  assert.equal(result.symbolReview.candidates[0].status, 'candidate_not_ground_truth');
  assert.equal(result.symbolReview.candidates[0].classLabel, null);
  assert.equal(result.symbolReview.candidates[0].source, 'jww_expanded_dxf_lines');
  assert.ok(result.diagnostics.some(message => message.includes('5mm以上')));
  assert.ok(result.diagnostics.some(message => message.includes('未分類')));
});


test('adds filled SOLID outlines to review without assigning a fixture label', () => {
  const converted = convertedRectangle();
  converted.entities.push({ type: 'SOLID', layer: 'fixture', x1: 5000, y1: 5000, x2: 5100, y2: 5000, x3: 5100, y3: 5150, x4: 5000, y4: 5150 });
  const result = collectJwwDocument(sampleDocument(), 4096, converted);
  assert.equal(result.symbolReview.convertedSolidCount, 1);
  assert.ok(result.symbolReview.candidates.some(candidate => candidate.shortMm === 100 && candidate.longMm === 150));
  assert.ok(result.symbolReview.candidates.every(candidate => candidate.classLabel === null));
});

test('suppresses a component that spans the entire drawing as a likely sheet frame', () => {
  const result = collectJwwDocument(sampleDocument(), 4096, convertedRectangle({ withContext: false, minX: 0, minY: 0 }));
  assert.equal(result.symbolReview.status, 'provisional');
  assert.equal(result.symbolReview.candidates.length, 0);
  assert.equal(result.symbolReview.excludedFrameCandidateCount, 1);
  assert.ok(result.diagnostics.some(message => message.includes('外枠')));
  assert.ok(result.diagnostics.some(message => message.includes('候補0件は')));
});

test('suppresses a large rectangle that encloses a dense drawing region', () => {
  const converted = convertedRectangle({ withContext: true, minX: 0, minY: 0, width: 500, height: 700 });
  for (let i = 0; i < 51; i++) {
    const x = 20 + (i % 30) * 2, y = 20 + Math.floor(i / 30) * 5;
    converted.entities.push({ type: 'LINE', layer: 'detail', x1: x, y1: y, x2: x + 5, y2: y });
  }
  const result = collectJwwDocument(sampleDocument(), 4096, converted);
  assert.equal(result.symbolReview.maxLayoutOccupancySegments, 50);
  assert.equal(result.symbolReview.excludedDenseRegionCandidateCount, 1);
  assert.equal(result.symbolReview.candidates.length, 0);
  assert.ok(result.diagnostics.some(message => message.includes('図面領域')));
});

test('retains a 100mm-wide JWW shape as an unclassified review candidate', () => {
  const result = collectJwwDocument(sampleDocument(), 4096, convertedRectangle({ width: 100, height: 150 }));
  assert.equal(result.symbolReview.minCandidateSpanMm, 80);
  assert.ok(result.symbolReview.candidates.some(candidate => candidate.shortMm === 100 && candidate.longMm === 150));
  assert.ok(result.symbolReview.candidates.every(candidate => candidate.classLabel === null));
  assert.ok(result.symbolReview.candidates.some(candidate => candidate.similarSizeCount >= 1));
});

test('uses a single 1:100 annotation only for review-size filtering of paper-space geometry', () => {
  const converted = convertedRectangle({ width: 5, height: 7 });
  converted.entities = converted.entities.slice(0, 4);
  converted.entities.push({ type: 'LINE', layer: 'wall', x1: -1000, y1: 0, x2: 4000, y2: 0 });
  converted.entities.push({ type: 'TEXT', layer: 'note', x: 0, y: 0, content: '縮尺 1:100' });
  const result = collectJwwDocument(sampleDocument(), 4096, converted);
  assert.equal(result.unitsKnown, false);
  assert.equal(result.symbolReview.scaleDenominator, 100);
  assert.equal(result.symbolReview.scaleSource, 'drawing_text_hypothesis');
  assert.equal(result.loadStatus, 'loaded');
  assert.equal(result.conversionStatus, 'complete');
  assert.equal(result.candidateStatus, result.symbolReview.status);
  assert.equal(result.symbolReview.minCandidateSourceLineMm, 0.05);
  assert.ok(result.symbolReview.candidates.some(candidate => candidate.shortMm === 500 && candidate.longMm === 700));
  assert.ok(result.diagnostics.some(message => message.includes('候補の大きさ判定だけ')));
  assert.ok(result.diagnostics.some(message => message.includes('面積・見積には使っていません')));
});

test('does not apply a guessed scale when drawing text contains conflicting scale annotations', () => {
  const converted = convertedRectangle({ width: 5, height: 7 });
  converted.entities = converted.entities.slice(0, 4);
  converted.entities.push({ type: 'LINE', layer: 'wall', x1: -1000, y1: 0, x2: 4000, y2: 0 });
  converted.entities.push({ type: 'TEXT', layer: 'note', x: 0, y: 0, content: '1:50' });
  converted.entities.push({ type: 'TEXT', layer: 'note', x: 10, y: 0, content: '1:100' });
  const result = collectJwwDocument(sampleDocument(), 4096, converted);
  assert.equal(result.unitsKnown, false);
  assert.equal(result.symbolReview.scaleDenominator, null);
  assert.equal(result.symbolReview.scaleSource, null);
  assert.equal(result.symbolReview.candidates.some(candidate => candidate.shortMm === 5 && candidate.longMm === 7), false);
  assert.ok(result.diagnostics.some(message => message.includes('縮尺表記がないか複数')));
});

test('preserves source diagnostics and warns about blocks and embedded images when conversion is unavailable', () => {
  const document = sampleDocument(700);
  document.entity_counts.BLOCK = 1;
  document.block_defs = [{ number: 1, entities: [] }];
  document.images = [{ name: 'embedded' }];
  document.diagnostics = [{ severity: 'warning', message: 'source warning' }];
  const result = collectJwwDocument(document, 2048);
  assert.match(result.format, /v700/);
  assert.ok(result.diagnostics.includes('source warning'));
  assert.ok(result.diagnostics.some(message => message.includes('ブロック')));
  assert.ok(result.diagnostics.some(message => message.includes('埋め込み画像')));
});

test('drops invalid native coordinates and marks geometry truncation', () => {
  const document = sampleDocument();
  document.entities[0].start_x = Number.NaN;
  document.entities = [
    ...document.entities,
    ...Array.from({ length: 18_001 }, (_, i) => ({ type: 'LINE', base, start_x: i, start_y: 0, end_x: i + 1, end_y: 0 }))
  ];
  const result = collectJwwDocument(document, 4096);
  assert.equal(result.previewGeometry.length, 18_000);
  assert.equal(result.truncated, true);
  assert.equal(result.unitsKnown, false);
  assert.ok(result.diagnostics.some(message => message.includes('省略')));
});
