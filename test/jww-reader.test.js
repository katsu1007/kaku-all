import test from 'node:test';
import assert from 'node:assert/strict';
import { parseJwwV700FileSubset } from '../public/readers/jww/jww-v700-file-subset.js';
import { parseJwwV700HeaderPrefix } from '../public/readers/jww/jww-v700-header.js';

const u16 = value => [value & 0xff, (value >>> 8) & 0xff];
const u32 = value => [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
function u64(value) {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigInt64(0, value, true);
  return [...bytes];
}
function f64(value) {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value, true);
  return [...bytes];
}
const lineWidthEndBytes = 8 + 4 + 1 + 4 + 4 + (16 * (4 + 4 + 8 + 4 + 16 * 8)) + 14 * 4 + 5 * 4 + 4 + 4;
const layerNamesStartBytes = lineWidthEndBytes + 72;
const fixedPrefixBytes = layerNamesStartBytes + 256 + 16 + 11281;
function makeHeader() {
  const bytes = new Uint8Array(fixedPrefixBytes);
  bytes.set(new TextEncoder().encode('JwwData.'), 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 700, true);
  bytes[12] = 0;
  view.setUint32(13, 0, true);
  let groupOffset = 21;
  for (let group = 0; group < 16; group++) {
    view.setFloat64(groupOffset + 8, 1, true);
    groupOffset += 4 + 4 + 8 + 4 + (16 * 8);
  }
  return [...bytes.subarray(0, parseJwwV700HeaderPrefix(bytes).bytesConsumed)];
}
function makeEntityRecord(className, payload) {
  const name = new TextEncoder().encode(className);
  return [...u16(0xffff), ...u16(1), ...u16(name.length), ...name, ...payload];
}
function makeBlockDefinition({ number = 7, nestedItems = [] } = {}) {
  const className = new TextEncoder().encode('CDataList');
  const classDescriptor = [...u16(0xffff), ...u16(1), ...u16(className.length), ...className];
  const common = [...u32(0), 0, ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u16(0)];
  return [
    ...classDescriptor,
    ...common,
    ...u32(number), ...u32(1),
    ...u32(0x8000000a), ...u64(123n),
    1, 0x42,
    ...u16(nestedItems.length), ...nestedItems.flat()
  ];
}
function validSubset({ blockCount, blockDefinitions = [], imageCount = 0, extra = [], blockReference = false } = {}) {
  const header = makeHeader();
  const base = [...u32(0), 0, ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u16(0)];
  const records = [makeEntityRecord('CDataSen', [...base, ...[1, 2, 3, 4].map(f64).flat()])];
  if (blockReference) {
    records.push(makeEntityRecord('CDataBlock', [...base, ...[1, 2, 1, 1, 0].map(f64).flat(), ...u32(7)]));
  }
  const blockListBytes = blockCount === undefined
    ? [...u16(blockDefinitions.length), ...blockDefinitions.flat()]
    : [...u16(blockCount), ...blockDefinitions.flat()];
  return new Uint8Array([
    ...header, ...u16(records.length), ...records.flat(),
    ...blockListBytes, ...u32(imageCount), ...extra
  ]);
}

test('composes header, drawing list, empty block list and zero-image trailer through exact EOF', () => {
  const bytes = validSubset();
  const result = parseJwwV700FileSubset(bytes);
  assert.equal(result.internalVersion, 700);
  assert.equal(result.drawingDataList.declaredItemCount, 1);
  assert.equal(result.drawingDataList.entities[0].type, 'line');
  assert.equal(result.blockDefinitionCount, 0);
  assert.equal(result.bundledImageCount, 0);
  assert.equal(result.bytesConsumed, bytes.length);
  assert.equal(result.nextOffset, bytes.length);
  assert.equal(result.scope, 'jww_v700_subset_supported_top_level_and_block_records_no_bundled_images');
});

test('parses a CDataList definition and a nested entity using shared archive class IDs', () => {
  const nestedBase = [...u32(0), 0, ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u16(0)];
  const nestedLine = [...u16(0x8001), ...nestedBase, ...[5, 6, 7, 8].map(f64).flat()];
  const bytes = validSubset({ blockDefinitions: [makeBlockDefinition({ nestedItems: [nestedLine] })], blockReference: true });
  const result = parseJwwV700FileSubset(bytes);
  assert.equal(result.blockDefinitionCount, 1);
  assert.equal(result.blockDefinitionList.definitions.length, 1);
  const definition = result.blockDefinitionList.definitions[0];
  assert.equal(definition.type, 'blockDefinition');
  assert.equal(definition.number, 7);
  assert.equal(definition.createdAt.encoding, 'marker32-time64');
  assert.equal(definition.createdAt.unixSeconds, 123n);
  assert.deepEqual([...definition.nameRaw.bytes], [0x42]);
  assert.equal(definition.dataList.declaredItemCount, 1);
  assert.equal(definition.dataList.entities[0].type, 'line');
  assert.deepEqual(definition.dataList.entities[0].start, { x: 5, y: 6 });
  assert.equal(result.drawingDataList.entities[1].definitionNumber, 7);
});

test('rejects malformed non-empty block lists and bundled images', () => {
  assert.throws(() => parseJwwV700FileSubset(validSubset({ blockCount: 1 })));
  assert.throws(() => parseJwwV700FileSubset(validSubset({ imageCount: 1 })), error => error.code === 'JWW_SUBSET_UNSUPPORTED_IMAGES');
});

test('rejects a block reference when the block-definition list is empty', () => {
  assert.throws(() => parseJwwV700FileSubset(validSubset({ blockReference: true })), error => error.code === 'JWW_SUBSET_UNRESOLVED_BLOCK_REFERENCE');
});

test('rejects an unresolved block reference inside a parsed block definition', () => {
  const base = [...u32(0), 0, ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u16(0)];
  const blockRef = makeEntityRecord('CDataBlock', [...base, ...[1, 2, 1, 1, 0].map(f64).flat(), ...u32(88)]);
  assert.throws(
    () => parseJwwV700FileSubset(validSubset({ blockDefinitions: [makeBlockDefinition({ nestedItems: [blockRef] })] })),
    error => error.code === 'JWW_SUBSET_UNRESOLVED_BLOCK_REFERENCE'
  );
});

test('rejects truncated and unexplained trailer bytes', () => {
  const complete = validSubset();
  assert.throws(() => parseJwwV700FileSubset(complete.subarray(0, complete.length - 1)), error => error.code === 'JWW_SUBSET_TRUNCATED');
  assert.throws(() => parseJwwV700FileSubset(validSubset({ extra: [0] })), error => error.code === 'JWW_SUBSET_TRAILING_BYTES');
});

test('handles ArrayBuffer views with a nonzero backing-buffer offset', () => {
  const bytes = validSubset();
  const backing = new Uint8Array([0xaa, ...bytes, 0xbb]);
  const result = parseJwwV700FileSubset(backing.subarray(1, backing.length - 1));
  assert.equal(result.nextOffset, bytes.length);
});
