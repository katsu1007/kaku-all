import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDxfText } from '../public/readers/dxf/dxf-core.js';

function line(x1, y1, x2, y2) {
  return ['0', 'LINE', '8', 'WALL', '10', x1, '20', y1, '11', x2, '21', y2].join('\n');
}

test('ASCII DXF loads entities, layers, and drawing-unit warning', () => {
  const source = ['0', 'SECTION', '2', 'ENTITIES', line(0, 0, 1000, 0), line(1000, 0, 1000, 800), '0', 'ENDSEC', '0', 'EOF'].join('\n');
  const result = parseDxfText(source);
  assert.equal(result.entities.length, 2);
  assert.equal(result.counts.LINE, 2);
  assert.ok(result.diagnostics.some(item => item.code === 'UNITS_UNSPECIFIED'));
});

test('non-DXF text rejects safely', () => {
  assert.throws(() => parseDxfText('not a drawing'), /Malformed DXF/);
});
