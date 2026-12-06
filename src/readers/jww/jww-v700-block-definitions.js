import { BinaryCursor, BinaryReadError } from './binary-cursor.js';
import { readMfcCTime } from './mfc-ctime.js';
import { parseJwwV700DrawingDataList } from './jww-v700-data-list.js';

const KNOWN_CLASS_NAMES = new Set([
  'CDataList', 'CDataSen', 'CDataEnko', 'CDataTen', 'CDataMoji', 'CDataSolid', 'CDataBlock'
]);
const DEFAULT_LIMITS = Object.freeze({
  maxBlockDefinitions: 50_000,
  maxSerializedObjects: 500_000,
  maxCStringCharacters: 1_000_000,
  maxRuntimeClassNameBytes: 128,
  maxListEntries: 200_000
});

export class JwwBlockDefinitionParseError extends Error {
  constructor(code, message, offset) {
    super(message);
    this.name = 'JwwBlockDefinitionParseError';
    this.code = code;
    this.offset = offset;
  }
}

function asBytes(input) {
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new TypeError('JWW input must be an ArrayBuffer or an ArrayBuffer view');
}

function validLimit(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative safe integer`);
  return value;
}

function translateReadError(error, absoluteOffset) {
  if (error instanceof BinaryReadError) {
    return new JwwBlockDefinitionParseError(
      'JWW_BLOCKS_TRUNCATED',
      'JWW block-definition data ended before the declared fields were complete.',
      absoluteOffset + error.offset
    );
  }
  return error;
}

/**
 * Parse the CDataList pointer list and each definition's embedded CData list.
 * This parser shares the caller's MFC PID maps with the preceding drawing list.
 */
export function parseJwwV700BlockDefinitionList(input, options = {}) {
  const bytes = asBytes(input);
  const startOffset = options.startOffset ?? 0;
  if (!Number.isSafeInteger(startOffset) || startOffset < 0 || startOffset > bytes.length) {
    throw new RangeError('startOffset must be a safe byte offset within the input');
  }
  const limits = {
    maxBlockDefinitions: validLimit(options.maxBlockDefinitions ?? DEFAULT_LIMITS.maxBlockDefinitions, 'maxBlockDefinitions'),
    maxSerializedObjects: validLimit(options.maxSerializedObjects ?? DEFAULT_LIMITS.maxSerializedObjects, 'maxSerializedObjects'),
    maxCStringCharacters: validLimit(options.maxCStringCharacters ?? DEFAULT_LIMITS.maxCStringCharacters, 'maxCStringCharacters'),
    maxRuntimeClassNameBytes: validLimit(options.maxRuntimeClassNameBytes ?? DEFAULT_LIMITS.maxRuntimeClassNameBytes, 'maxRuntimeClassNameBytes'),
    maxListEntries: validLimit(options.maxListEntries ?? DEFAULT_LIMITS.maxListEntries, 'maxListEntries')
  };
  const mfcState = options.mfcState;
  if (!mfcState || !Number.isSafeInteger(mfcState.nextPid) || mfcState.nextPid < 1 || !(mfcState.classByPid instanceof Map) || !(mfcState.objectByPid instanceof Map)) {
    throw new TypeError('mfcState from the preceding JWW drawing-list parse is required');
  }
  const cursor = new BinaryCursor(bytes.subarray(startOffset));
  const absoluteOffset = () => startOffset + cursor.offset;
  const readU16 = () => { try { return cursor.readUint16LE(); } catch (error) { throw translateReadError(error, startOffset); } };
  const readU32 = () => { try { return cursor.readUint32LE(); } catch (error) { throw translateReadError(error, startOffset); } };
  const readBytes = length => { try { return cursor.readBytes(length); } catch (error) { throw translateReadError(error, startOffset); } };
  const readCount = () => {
    const short = readU16();
    if (short !== 0xffff) return short;
    const extended = readU32();
    if (extended !== 0xffffffff) return extended;
    throw new JwwBlockDefinitionParseError(
      'JWW_BLOCKS_COUNT_UNSUPPORTED',
      '64-bit MFC block-definition counts are not supported by this bounded reader.',
      absoluteOffset() - 4
    );
  };
  const readTag = () => {
    const tagOffset = absoluteOffset();
    const word = readU16();
    if (word === 0x7fff) return { tag: readU32(), extended: true, tagOffset };
    return { tag: word, extended: false, tagOffset };
  };
  const readClass = () => {
    const schema = readU16();
    const lengthOffset = absoluteOffset();
    const nameLength = readU16();
    if (nameLength === 0 || nameLength > limits.maxRuntimeClassNameBytes) {
      throw new JwwBlockDefinitionParseError('JWW_BLOCKS_INVALID_CLASS', 'Invalid MFC runtime class name length.', lengthOffset);
    }
    const nameBytes = readBytes(nameLength);
    let name = '';
    for (const byte of nameBytes) {
      if (byte < 0x20 || byte > 0x7e) {
        throw new JwwBlockDefinitionParseError('JWW_BLOCKS_INVALID_CLASS', 'MFC runtime class name is not printable ASCII.', absoluteOffset() - nameLength);
      }
      name += String.fromCharCode(byte);
    }
    if (!KNOWN_CLASS_NAMES.has(name)) {
      throw new JwwBlockDefinitionParseError('JWW_BLOCKS_UNSUPPORTED_CLASS', 'Block definition contains an unsupported runtime class.', absoluteOffset() - nameLength);
    }
    if (mfcState.nextPid > limits.maxSerializedObjects) {
      throw new JwwBlockDefinitionParseError('JWW_BLOCKS_LIMIT_EXCEEDED', 'MFC object map exceeds the configured limit.', absoluteOffset());
    }
    const classPid = mfcState.nextPid++;
    const classInfo = { name, schema };
    mfcState.classByPid.set(classPid, classInfo);
    return classInfo;
  };
  const readCString = () => {
    const fieldOffset = absoluteOffset();
    try {
      const value = cursor.readMfcStringBytes({ maxCharacters: limits.maxCStringCharacters });
      return { characterCount: value.characterCount, characterWidth: value.characterWidth, bytes: value.bytes };
    } catch (error) {
      if (error instanceof RangeError) {
        throw new JwwBlockDefinitionParseError('JWW_BLOCKS_LIMIT_EXCEEDED', 'Block name exceeds the configured safe CString limit.', fieldOffset);
      }
      throw translateReadError(error, startOffset);
    }
  };
  const readBase = () => ({
    curveGroup: readU32(),
    penStyle: (() => { try { return cursor.readUint8(); } catch (error) { throw translateReadError(error, startOffset); } })(),
    penColor: readU16(),
    penWidth: readU16(),
    layer: readU16(),
    layerGroup: readU16(),
    attributeFlags: readU16()
  });

  const definitionCount = readCount();
  if (definitionCount > limits.maxBlockDefinitions) {
    throw new JwwBlockDefinitionParseError('JWW_BLOCKS_LIMIT_EXCEEDED', 'Block-definition list exceeds the configured limit.', startOffset);
  }
  const definitions = [];
  const readDefinitionListItem = itemIndex => {
    const { tag, extended, tagOffset } = readTag();
    if (tag === 0) return null;
    let classInfo;
    if (!extended && tag === 0xffff) {
      classInfo = readClass();
    } else if (extended ? (tag & 0x80000000) !== 0 : (tag & 0x8000) !== 0) {
      const classPid = extended ? (tag & 0x7fffffff) : (tag & 0x7fff);
      classInfo = mfcState.classByPid.get(classPid);
      if (!classInfo) {
        throw new JwwBlockDefinitionParseError('JWW_BLOCKS_INVALID_REFERENCE', 'MFC class reference does not resolve to a preceding class descriptor.', tagOffset);
      }
    } else {
      const prior = mfcState.objectByPid.get(tag);
      if (!prior || prior.type !== 'blockDefinition') {
        throw new JwwBlockDefinitionParseError('JWW_BLOCKS_INVALID_REFERENCE', 'MFC object reference does not resolve to a preceding block definition.', tagOffset);
      }
      return prior;
    }
    if (classInfo.name !== 'CDataList') {
      throw new JwwBlockDefinitionParseError('JWW_BLOCKS_UNSUPPORTED_CLASS', 'Block-definition list item is not a CDataList object.', tagOffset);
    }
    if (mfcState.nextPid > limits.maxSerializedObjects) {
      throw new JwwBlockDefinitionParseError('JWW_BLOCKS_LIMIT_EXCEEDED', 'MFC object map exceeds the configured limit.', tagOffset);
    }
    const definition = {
      type: 'blockDefinition',
      objectPid: mfcState.nextPid++,
      schema: classInfo.schema,
      itemIndex
    };
    mfcState.objectByPid.set(definition.objectPid, definition);
    const base = readBase();
    Object.assign(definition, base);
    definition.number = readU32();
    definition.referredFlag = readU32();
    try {
      definition.createdAt = readMfcCTime(cursor);
    } catch (error) {
      throw translateReadError(error, startOffset);
    }
    definition.nameRaw = readCString();
    const nested = parseJwwV700DrawingDataList(bytes, {
      startOffset: absoluteOffset(),
      maxListEntries: limits.maxListEntries,
      maxSerializedObjects: limits.maxSerializedObjects,
      maxCStringCharacters: limits.maxCStringCharacters,
      maxRuntimeClassNameBytes: limits.maxRuntimeClassNameBytes,
      mfcState
    });
    const childByteCount = nested.nextOffset - absoluteOffset();
    try {
      cursor.skip(childByteCount);
    } catch (error) {
      throw translateReadError(error, startOffset);
    }
    definition.dataList = nested;
    return definition;
  };

  for (let itemIndex = 0; itemIndex < definitionCount; itemIndex++) {
    const definition = readDefinitionListItem(itemIndex);
    if (definition) definitions.push(definition);
  }
  return {
    format: 'JWW',
    internalVersion: 700,
    declaredDefinitionCount: definitionCount,
    definitions,
    archiveState: mfcState,
    bytesConsumed: absoluteOffset(),
    nextOffset: absoluteOffset(),
    scope: 'jww_v700_cdata_list_definitions_supported_nested_cdata_records'
  };
}
