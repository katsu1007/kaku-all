import { BinaryCursor } from './binary-cursor.js';

const SUPPORTED_CLASS_NAMES = new Set([
  'CDataSen',
  'CDataEnko',
  'CDataTen',
  'CDataMoji',
  'CDataSolid',
  'CDataBlock'
]);
const DEFAULT_LIMITS = Object.freeze({
  maxListEntries: 200_000,
  maxSerializedObjects: 500_000,
  maxCStringCharacters: 1_000_000,
  maxRuntimeClassNameBytes: 128
});

export class JwwDataListParseError extends Error {
  constructor(code, message, offset) {
    super(message);
    this.name = 'JwwDataListParseError';
    this.code = code;
    this.offset = offset;
  }
}

function asBytes(input) {
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  throw new TypeError('JWW input must be an ArrayBuffer or an ArrayBuffer view');
}

function validLimit(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer`);
  }
  return value;
}

function translateBinaryError(error, absoluteOffset) {
  if (error?.code === 'CAD_BINARY_TRUNCATED') {
    return new JwwDataListParseError(
      'JWW_LIST_TRUNCATED',
      'JWW drawing data list ended before the declared data was complete.',
      absoluteOffset + error.offset
    );
  }
  return error;
}

/**
 * Parse only the documented, bounded CData subset in the JWW v700 top-level
 * drawing list. The caller supplies the exact list start (normally header.bytesConsumed).
 * Unknown classes and malformed records fail closed; this does not parse the
 * block-definition list or claim complete JWW document support.
 */
export function parseJwwV700DrawingDataList(input, options = {}) {
  const bytes = asBytes(input);
  const startOffset = options.startOffset ?? 0;
  if (!Number.isSafeInteger(startOffset) || startOffset < 0 || startOffset > bytes.length) {
    throw new RangeError('startOffset must be a safe byte offset within the input');
  }
  const limits = {
    maxListEntries: validLimit(options.maxListEntries ?? DEFAULT_LIMITS.maxListEntries, 'maxListEntries'),
    maxSerializedObjects: validLimit(options.maxSerializedObjects ?? DEFAULT_LIMITS.maxSerializedObjects, 'maxSerializedObjects'),
    maxCStringCharacters: validLimit(options.maxCStringCharacters ?? DEFAULT_LIMITS.maxCStringCharacters, 'maxCStringCharacters'),
    maxRuntimeClassNameBytes: validLimit(options.maxRuntimeClassNameBytes ?? DEFAULT_LIMITS.maxRuntimeClassNameBytes, 'maxRuntimeClassNameBytes')
  };
  const cursor = new BinaryCursor(bytes.subarray(startOffset));
  const absoluteOffset = () => startOffset + cursor.offset;
  const requireFinite = (label) => {
    const fieldOffset = absoluteOffset();
    let value;
    try {
      value = cursor.readFloat64LE();
    } catch (error) {
      throw translateBinaryError(error, startOffset);
    }
    if (!Number.isFinite(value)) {
      throw new JwwDataListParseError('JWW_LIST_INVALID_FIELD', `Non-finite ${label} in JWW drawing record.`, fieldOffset);
    }
    return value;
  };
  const requirePayloadBytes = (length, label) => {
    try {
      return cursor.readBytes(length);
    } catch (error) {
      throw translateBinaryError(error, startOffset);
    }
  };
  const readU8 = () => {
    try { return cursor.readUint8(); } catch (error) { throw translateBinaryError(error, startOffset); }
  };
  const readU16 = () => {
    try { return cursor.readUint16LE(); } catch (error) { throw translateBinaryError(error, startOffset); }
  };
  const readU32 = () => {
    try { return cursor.readUint32LE(); } catch (error) { throw translateBinaryError(error, startOffset); }
  };
  const readCount = () => {
    const first = readU16();
    if (first !== 0xffff) return first;
    const extended = readU32();
    if (extended === 0xffffffff) {
      throw new JwwDataListParseError('JWW_LIST_COUNT_UNSUPPORTED', '64-bit MFC collection counts are not supported by this bounded reader.', absoluteOffset() - 4);
    }
    return extended;
  };

  let listCount;
  try {
    listCount = readCount();
  } catch (error) {
    throw error;
  }
  if (listCount > limits.maxListEntries) {
    throw new JwwDataListParseError('JWW_LIST_LIMIT_EXCEEDED', 'JWW drawing list exceeds the configured entry limit.', startOffset);
  }

  const mfcState = options.mfcState ?? {
    nextPid: 1,
    classByPid: new Map(),
    objectByPid: new Map()
  };
  if (!Number.isSafeInteger(mfcState.nextPid) || mfcState.nextPid < 1 || !(mfcState.classByPid instanceof Map) || !(mfcState.objectByPid instanceof Map)) {
    throw new TypeError('mfcState must contain a positive nextPid and classByPid/objectByPid maps');
  }
  const classByPid = mfcState.classByPid;
  const objectByPid = mfcState.objectByPid;
  const entityIndexByPid = new Map();
  const entities = [];
  const items = [];
  const readPointerTag = () => {
    const tagOffset = absoluteOffset();
    const word = readU16();
    if (word === 0x7fff) return { tag: readU32(), extended: true, tagOffset };
    return { tag: word, extended: false, tagOffset };
  };
  const readClassDescriptor = () => {
    const schema = readU16();
    const nameLengthOffset = absoluteOffset();
    const nameLength = readU16();
    if (nameLength === 0 || nameLength > limits.maxRuntimeClassNameBytes) {
      throw new JwwDataListParseError('JWW_LIST_INVALID_CLASS', 'Invalid MFC runtime class name length.', nameLengthOffset);
    }
    const rawName = requirePayloadBytes(nameLength, 'class name');
    for (const byte of rawName) {
      if (byte < 0x20 || byte > 0x7e) {
        throw new JwwDataListParseError('JWW_LIST_INVALID_CLASS', 'MFC runtime class name is not printable ASCII.', absoluteOffset() - nameLength);
      }
    }
    let name = '';
    for (const byte of rawName) name += String.fromCharCode(byte);
    if (!SUPPORTED_CLASS_NAMES.has(name)) {
      throw new JwwDataListParseError('JWW_LIST_UNSUPPORTED_CLASS', 'JWW drawing list contains an unsupported runtime class.', absoluteOffset() - nameLength);
    }
    if (mfcState.nextPid > limits.maxSerializedObjects) {
      throw new JwwDataListParseError('JWW_LIST_LIMIT_EXCEEDED', 'MFC object map exceeds the configured limit.', absoluteOffset());
    }
    const classPid = mfcState.nextPid++;
    classByPid.set(classPid, { name, schema });
    return { classPid, classInfo: { name, schema } };
  };
  const readBase = () => ({
    curveGroup: readU32(),
    penStyle: readU8(),
    penColor: readU16(),
    penWidth: readU16(),
    layer: readU16(),
    layerGroup: readU16(),
    attributeFlags: readU16()
  });
  const readDouble = (label) => requireFinite(label);
  const readCString = () => {
    const origin = absoluteOffset();
    try {
      const value = cursor.readMfcStringBytes({ maxCharacters: limits.maxCStringCharacters });
      return { characterCount: value.characterCount, characterWidth: value.characterWidth, bytes: value.bytes };
    } catch (error) {
      if (error instanceof RangeError) {
        throw new JwwDataListParseError('JWW_LIST_LIMIT_EXCEEDED', 'JWW CString exceeds the configured safe size limit.', origin);
      }
      throw translateBinaryError(error, origin);
    }
  };
  const parseEntity = (classInfo) => {
    const common = readBase();
    switch (classInfo.name) {
      case 'CDataSen':
        return { type: 'line', ...common, start: { x: readDouble('line start X'), y: readDouble('line start Y') }, end: { x: readDouble('line end X'), y: readDouble('line end Y') } };
      case 'CDataEnko':
        return {
          type: 'arc', ...common,
          center: { x: readDouble('arc center X'), y: readDouble('arc center Y') },
          radius: readDouble('arc radius'), startAngle: readDouble('arc start angle'),
          sweepAngle: readDouble('arc sweep angle'), rotationAngle: readDouble('arc rotation'),
          flatteningRatio: readDouble('arc flattening ratio'), fullCircleFlag: readU32()
        };
      case 'CDataTen': {
        const point = { type: 'point', ...common, position: { x: readDouble('point X'), y: readDouble('point Y') }, temporaryPointFlag: readU32() };
        if (common.penStyle === 100) {
          point.pointCode = readU32();
          point.rotationAngle = readDouble('point rotation angle');
          point.displayScale = readDouble('point display scale');
        }
        return point;
      }
      case 'CDataMoji': {
        const text = {
          type: 'text', ...common,
          start: { x: readDouble('text start X'), y: readDouble('text start Y') },
          end: { x: readDouble('text end X'), y: readDouble('text end Y') },
          styleCode: readU32(),
          sizeX: readDouble('text width'), sizeY: readDouble('text height'),
          spacing: readDouble('text spacing'), angle: readDouble('text angle'),
          fontNameRaw: readCString(), textRaw: readCString()
        };
        return text;
      }
      case 'CDataSolid': {
        const solid = {
          type: 'solid', ...common,
          p1: { x: readDouble('solid point 1 X'), y: readDouble('solid point 1 Y') },
          p4: { x: readDouble('solid point 4 X'), y: readDouble('solid point 4 Y') },
          p2: { x: readDouble('solid point 2 X'), y: readDouble('solid point 2 Y') },
          p3: { x: readDouble('solid point 3 X'), y: readDouble('solid point 3 Y') }
        };
        if (common.penColor === 10) solid.customRgb = readU32();
        return solid;
      }
      case 'CDataBlock':
        return {
          type: 'blockReference', ...common,
          basePoint: { x: readDouble('block base X'), y: readDouble('block base Y') },
          scaleX: readDouble('block scale X'), scaleY: readDouble('block scale Y'),
          rotation: readDouble('block rotation'), definitionNumber: readU32()
        };
      default:
        throw new JwwDataListParseError('JWW_LIST_UNSUPPORTED_CLASS', 'JWW drawing list contains an unsupported runtime class.', absoluteOffset());
    }
  };

  for (let itemIndex = 0; itemIndex < listCount; itemIndex++) {
    const { tag, extended, tagOffset } = readPointerTag();
    if (tag === 0) {
      items.push({ itemIndex, entityIndex: null });
      continue;
    }

    let classInfo;
    if (!extended && tag === 0xffff) {
      classInfo = readClassDescriptor().classInfo;
    } else if (extended ? (tag & 0x80000000) !== 0 : (tag & 0x8000) !== 0) {
      const classPid = extended ? (tag & 0x7fffffff) : (tag & 0x7fff);
      classInfo = classByPid.get(classPid);
      if (!classInfo) {
        throw new JwwDataListParseError('JWW_LIST_INVALID_REFERENCE', 'MFC class reference does not resolve to a preceding class descriptor.', tagOffset);
      }
    } else {
      let entityIndex = entityIndexByPid.get(tag);
      const referencedEntity = objectByPid.get(tag);
      if (!referencedEntity) {
        throw new JwwDataListParseError('JWW_LIST_INVALID_REFERENCE', 'MFC object reference does not resolve to a preceding drawing object.', tagOffset);
      }
      if (entityIndex === undefined) {
        entityIndex = entities.length;
        entities.push(referencedEntity);
        entityIndexByPid.set(tag, entityIndex);
      }
      items.push({ itemIndex, entityIndex });
      continue;
    }

    if (!SUPPORTED_CLASS_NAMES.has(classInfo.name)) {
      throw new JwwDataListParseError('JWW_LIST_UNSUPPORTED_CLASS', 'JWW drawing list contains an unsupported runtime class.', tagOffset);
    }
    if (mfcState.nextPid > limits.maxSerializedObjects) {
      throw new JwwDataListParseError('JWW_LIST_LIMIT_EXCEEDED', 'MFC object map exceeds the configured limit.', tagOffset);
    }
    const objectPid = mfcState.nextPid++;
    const entityIndex = entities.length;
    const serializedEntity = { objectPid, schema: classInfo.schema };
    objectByPid.set(objectPid, serializedEntity);
    entities.push(serializedEntity);
    entityIndexByPid.set(objectPid, entityIndex);
    Object.assign(serializedEntity, parseEntity(classInfo));
    items.push({ itemIndex, entityIndex });
  }

  return {
    format: 'JWW',
    internalVersion: 700,
    listType: 'drawingData',
    declaredItemCount: listCount,
    items,
    entities,
    archiveState: mfcState,
    bytesConsumed: absoluteOffset(),
    nextOffset: absoluteOffset(),
    nextField: 'blockDefinitionDataListMfcSerialization',
    scope: 'top_level_drawing_data_list_supported_cdata_classes_only'
  };
}
