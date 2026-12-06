import { BinaryCursor, BinaryReadError } from './binary-cursor.js';
import { parseJwwV700HeaderPrefix } from './jww-v700-header.js';
import { parseJwwV700DrawingDataList } from './jww-v700-data-list.js';
import { parseJwwV700BlockDefinitionList } from './jww-v700-block-definitions.js';

export class JwwV700SubsetParseError extends Error {
  constructor(code, message, offset) {
    super(message);
    this.name = 'JwwV700SubsetParseError';
    this.code = code;
    this.offset = offset;
  }
}

function asBytes(input) {
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new TypeError('JWW input must be an ArrayBuffer or an ArrayBuffer view');
}

/**
 * Read an intentionally narrow JWW v700 subset through EOF. Supported block
 * definitions are parsed; bundled images and unknown record classes are rejected.
 */
export function parseJwwV700FileSubset(input, options = {}) {
  const bytes = asBytes(input);
  const header = parseJwwV700HeaderPrefix(bytes, options.headerOptions);
  const drawingDataList = parseJwwV700DrawingDataList(bytes, {
    ...options.listOptions,
    startOffset: header.bytesConsumed
  });
  const trailerStart = drawingDataList.nextOffset;
  const blockDefinitionList = parseJwwV700BlockDefinitionList(bytes, {
    ...options.blockListOptions,
    startOffset: trailerStart,
    mfcState: drawingDataList.archiveState
  });
  const definitionsByNumber = new Map();
  for (const definition of blockDefinitionList.definitions) {
    if (definitionsByNumber.has(definition.number)) {
      throw new JwwV700SubsetParseError('JWW_SUBSET_DUPLICATE_BLOCK_NUMBER', 'JWW block definitions contain duplicate numbers.', trailerStart);
    }
    definitionsByNumber.set(definition.number, definition);
  }
  const allEntityLists = [drawingDataList, ...blockDefinitionList.definitions.map(definition => definition.dataList)];
  for (const dataList of allEntityLists) {
    for (const entity of dataList.entities) {
      if (entity.type === 'blockReference' && !definitionsByNumber.has(entity.definitionNumber)) {
        throw new JwwV700SubsetParseError(
          'JWW_SUBSET_UNRESOLVED_BLOCK_REFERENCE',
          'A JWW block reference does not resolve to a parsed definition.',
          trailerStart
        );
      }
    }
  }

  let bundledImageCount;
  const imageStart = blockDefinitionList.nextOffset;
  const cursor = new BinaryCursor(bytes.subarray(imageStart));
  try {
    bundledImageCount = cursor.readUint32LE();
  } catch (error) {
    if (error instanceof BinaryReadError) {
      throw new JwwV700SubsetParseError(
        'JWW_SUBSET_TRUNCATED',
        'JWW bundled-image count is truncated.',
        imageStart + error.offset
      );
    }
    throw error;
  }
  if (bundledImageCount !== 0) {
    throw new JwwV700SubsetParseError(
      'JWW_SUBSET_UNSUPPORTED_IMAGES',
      'This bounded JWW reader accepts files without bundled images only.',
      imageStart
    );
  }
  if (cursor.remaining !== 0) {
    throw new JwwV700SubsetParseError(
      'JWW_SUBSET_TRAILING_BYTES',
      'Unexpected bytes remain after the supported JWW v700 subset.',
      imageStart + cursor.offset
    );
  }

  return {
    format: 'JWW',
    internalVersion: 700,
    header,
    drawingDataList,
    blockDefinitionList,
    blockDefinitionCount: blockDefinitionList.declaredDefinitionCount,
    bundledImageCount,
    bytesConsumed: bytes.byteLength,
    nextOffset: bytes.byteLength,
    scope: 'jww_v700_subset_supported_top_level_and_block_records_no_bundled_images'
  };
}
