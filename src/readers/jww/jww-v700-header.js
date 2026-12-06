import { BinaryCursor } from './binary-cursor.js';

const SIGNATURE = new TextEncoder().encode('JwwData.');
const VALID_SHEET_CODES = new Set([0, 1, 2, 3, 4, 8, 9, 10, 11, 12, 13, 14]);

export class JwwHeaderParseError extends Error {
  constructor(code, message, offset) {
    super(message);
    this.name = 'JwwHeaderParseError';
    this.code = code;
    this.offset = offset;
  }
}

function toBytes(input) {
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new TypeError('JWW input must be an ArrayBuffer or an ArrayBuffer view');
}

function field(cursor, label, value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new JwwHeaderParseError(
      'JWW_HEADER_INVALID_FIELD',
      `Invalid JWW v700 header field: ${label}.`,
      cursor.offset
    );
  }
  return value;
}

function finiteDouble(cursor, label) {
  const value = cursor.readFloat64LE();
  if (!Number.isFinite(value)) {
    throw new JwwHeaderParseError('JWW_HEADER_INVALID_FIELD', `Invalid JWW v700 header field: ${label}.`, cursor.offset - 8);
  }
  return value;
}

/**
 * Read the documented fixed prefix through layer/group-name byte boundaries
 * for Jw_cad internal version 700. This does not parse drawing records.
 */
export function parseJwwV700HeaderPrefix(input, options = {}) {
  const bytes = toBytes(input);
  if (bytes.byteLength < SIGNATURE.byteLength) {
    throw new JwwHeaderParseError('JWW_HEADER_TRUNCATED', 'JWW signature is truncated.', 0);
  }
  for (let i = 0; i < SIGNATURE.length; i++) {
    if (bytes[i] !== SIGNATURE[i]) {
      throw new JwwHeaderParseError('JWW_HEADER_INVALID_SIGNATURE', 'Input does not have the JWW signature.', i);
    }
  }

  const cursor = new BinaryCursor(bytes.subarray(SIGNATURE.length));
  const internalVersion = cursor.readUint32LE();
  if (internalVersion !== 700) {
    throw new JwwHeaderParseError(
      'JWW_HEADER_UNSUPPORTED_VERSION',
      `Fixed-prefix parser supports JWW internal version 700 only; detected ${internalVersion}.`,
      SIGNATURE.length
    );
  }

  const maxStringCharacters = options.maxStringCharacters ?? 1_000_000;
  const memo = cursor.readMfcStringBytes({ maxCharacters: maxStringCharacters });
  const drawingSizeCode = cursor.readUint32LE();
  if (!VALID_SHEET_CODES.has(drawingSizeCode)) {
    throw new JwwHeaderParseError('JWW_HEADER_INVALID_FIELD', 'Invalid JWW v700 drawing size code.', SIGNATURE.length + cursor.offset - 4);
  }

  const writeLayerGroup = field(cursor, 'writeLayerGroup', cursor.readUint32LE(), 0, 15);
  const layerGroups = [];
  for (let groupIndex = 0; groupIndex < 16; groupIndex++) {
    const state = field(cursor, `layerGroups[${groupIndex}].state`, cursor.readUint32LE(), 0, 3);
    const writeLayer = field(cursor, `layerGroups[${groupIndex}].writeLayer`, cursor.readUint32LE(), 0, 15);
    const scaleDenominator = finiteDouble(cursor, `layerGroups[${groupIndex}].scale`);
    if (scaleDenominator <= 0) {
      throw new JwwHeaderParseError('JWW_HEADER_INVALID_FIELD', `Invalid JWW v700 layer group ${groupIndex} scale.`, SIGNATURE.length + cursor.offset - 8);
    }
    const protection = field(cursor, `layerGroups[${groupIndex}].protection`, cursor.readUint32LE(), 0, 2);
    const layers = [];
    for (let layerIndex = 0; layerIndex < 16; layerIndex++) {
      layers.push({
        state: field(cursor, `layerGroups[${groupIndex}].layers[${layerIndex}].state`, cursor.readUint32LE(), 0, 3),
        protection: field(cursor, `layerGroups[${groupIndex}].layers[${layerIndex}].protection`, cursor.readUint32LE(), 0, 2)
      });
    }
    layerGroups.push({ groupIndex, state, writeLayer, scaleDenominator, protection, layers });
  }

  // Fourteen reserved DWORDs, five dimension-setting DWORDs, one reserved DWORD,
  // then the signed display-width value stored as a DWORD bit pattern.
  cursor.skip(14 * 4);
  const dimensionSettings = Array.from({ length: 5 }, () => cursor.readUint32LE());
  cursor.skip(4);
  const lineDisplayWidth = cursor.readInt32LE();

  const printerOrigin = { x: finiteDouble(cursor, 'printerOriginX'), y: finiteDouble(cursor, 'printerOriginY') };
  const printerScale = finiteDouble(cursor, 'printerScale');
  const printerSetting = cursor.readUint32LE();
  const gridMode = cursor.readUint32LE();
  const gridMinimumDisplaySpacing = finiteDouble(cursor, 'gridMinimumDisplaySpacing');
  const gridSpacing = { x: finiteDouble(cursor, 'gridSpacingX'), y: finiteDouble(cursor, 'gridSpacingY') };
  const gridOrigin = { x: finiteDouble(cursor, 'gridOriginX'), y: finiteDouble(cursor, 'gridOriginY') };

  const layerNamesRaw = [];
  for (let groupIndex = 0; groupIndex < 16; groupIndex++) {
    for (let layerIndex = 0; layerIndex < 16; layerIndex++) {
      const value = cursor.readMfcStringBytes({ maxCharacters: maxStringCharacters });
      layerNamesRaw.push({ groupIndex, layerIndex, ...value });
    }
  }
  const layerGroupNamesRaw = Array.from({ length: 16 }, (_, groupIndex) => ({
    groupIndex,
    ...cursor.readMfcStringBytes({ maxCharacters: maxStringCharacters })
  }));

  const sunStudy = {
    measurementHeight: finiteDouble(cursor, 'sunStudyMeasurementHeight'),
    latitude: finiteDouble(cursor, 'sunStudyLatitude'),
    measureHours9To15: cursor.readUint32LE(),
    wallMeasurementHeight: finiteDouble(cursor, 'sunStudyWallMeasurementHeight')
  };
  const skyDiagram = {
    measurementHeight: finiteDouble(cursor, 'skyDiagramMeasurementHeight'),
    diameter: finiteDouble(cursor, 'skyDiagramDiameter')
  };
  const calculationUnit25D = cursor.readUint32LE();
  const savedView = {
    scale: finiteDouble(cursor, 'savedViewScale'),
    origin: { x: finiteDouble(cursor, 'savedViewOriginX'), y: finiteDouble(cursor, 'savedViewOriginY') }
  };
  const rangeMemory = {
    scale: finiteDouble(cursor, 'rangeMemoryScale'),
    origin: { x: finiteDouble(cursor, 'rangeMemoryOriginX'), y: finiteDouble(cursor, 'rangeMemoryOriginY') }
  };
  const zoomJumpStates = Array.from({ length: 8 }, (_, index) => ({
    scale: finiteDouble(cursor, `zoomJumpStates[${index}].scale`),
    origin: {
      x: finiteDouble(cursor, `zoomJumpStates[${index}].originX`),
      y: finiteDouble(cursor, `zoomJumpStates[${index}].originY`)
    },
    layerGroupCode: cursor.readUint32LE()
  }));
  const textDrawingState = {
    leadingDummyValues: Array.from({ length: 3 }, (_, index) => finiteDouble(cursor, `textDrawingState.leadingDummyValues[${index}]`)),
    dummyWord: cursor.readUint32LE(),
    trailingDummyValues: Array.from({ length: 2 }, (_, index) => finiteDouble(cursor, `textDrawingState.trailingDummyValues[${index}]`)),
    backgroundMarginExpansion: finiteDouble(cursor, 'textDrawingState.backgroundMarginExpansion'),
    modeFlags: cursor.readUint32LE()
  };
  const doubleLineSpacingValues = Array.from({ length: 10 }, (_, index) => finiteDouble(cursor, `doubleLineSpacingValues[${index}]`));
  const doubleLineEndExtension = finiteDouble(cursor, 'doubleLineEndExtension');
  const screenPenStyles = Array.from({ length: 10 }, (_, index) => ({
    colorCode: cursor.readUint32LE(),
    widthCode: cursor.readUint32LE()
  }));
  const printerPenStyles = Array.from({ length: 10 }, (_, index) => ({
    colorCode: cursor.readUint32LE(),
    widthCode: cursor.readUint32LE(),
    realPointRadius: finiteDouble(cursor, `printerPenStyles[${index}].realPointRadius`)
  }));
  const specialLinePatterns = Array.from({ length: 8 }, () => ({
    patternCode: cursor.readUint32LE(),
    unitDots: cursor.readUint32LE(),
    screenPitch: cursor.readUint32LE(),
    printerPitch: cursor.readUint32LE()
  }));
  const randomLinePatterns = Array.from({ length: 5 }, () => ({
    patternCode: cursor.readUint32LE(),
    screenAmplitude: cursor.readUint32LE(),
    screenPitch: cursor.readUint32LE(),
    printerAmplitude: cursor.readUint32LE(),
    printerPitch: cursor.readUint32LE()
  }));
  const extendedLinePatterns = Array.from({ length: 4 }, () => ({
    patternCode: cursor.readUint32LE(),
    unitDots: cursor.readUint32LE(),
    screenPitch: cursor.readUint32LE(),
    printerPitch: cursor.readUint32LE()
  }));
  const pointDrawingSettings = {
    screenRealPointMode: cursor.readUint32LE(),
    printerRealPointMode: cursor.readUint32LE(),
    bitmapSolidFirstDrawMode: cursor.readUint32LE(),
    reverseDrawMode: cursor.readUint32LE(),
    reverseSearchMode: cursor.readUint32LE(),
    colorPrintMode: cursor.readUint32LE(),
    layerOrderPrintMode: cursor.readUint32LE(),
    colorOrderPrintMode: cursor.readUint32LE(),
    continuousPrinterOutputMode: cursor.readUint32LE(),
    commonLayerGrayOutputMode: cursor.readUint32LE(),
    displayOnlyLayerPrintAndDpiCode: cursor.readUint32LE(),
    drawingTimeCode: cursor.readUint32LE()
  };
  const eyeViewpointFlags = cursor.readUint32LE();
  const eyeHorizontalAngleCodes = Array.from({ length: 3 }, () => cursor.readUint32LE());
  const viewpointSettings = {
    perspectiveEyeHeight: finiteDouble(cursor, 'perspectiveEyeHeight'),
    perspectiveEyeDistance: finiteDouble(cursor, 'perspectiveEyeDistance'),
    birdEyeHeight: finiteDouble(cursor, 'birdEyeHeight'),
    birdEyeDistance: finiteDouble(cursor, 'birdEyeDistance'),
    isometricVerticalAngle: finiteDouble(cursor, 'isometricVerticalAngle')
  };
  const lastLineLengthSetting = finiteDouble(cursor, 'lastLineLengthSetting');
  const lastRectangleSize = {
    x: finiteDouble(cursor, 'lastRectangleWidth'),
    y: finiteDouble(cursor, 'lastRectangleHeight')
  };
  const lastCircleRadius = finiteDouble(cursor, 'lastCircleRadius');
  const solidColorSettings = {
    modeCode: cursor.readUint32LE(),
    defaultRgb: cursor.readUint32LE()
  };
  const sxfScreenPenStyles = Array.from({ length: 257 }, () => ({
    colorCode: cursor.readUint32LE(),
    widthCode: cursor.readUint32LE()
  }));
  const sxfPrinterPenStyles = Array.from({ length: 257 }, (_, index) => ({
    colorNameRaw: cursor.readMfcStringBytes({ maxCharacters: maxStringCharacters }),
    colorCode: cursor.readUint32LE(),
    widthCode: cursor.readUint32LE(),
    realPointRadius: finiteDouble(cursor, `sxfPrinterPenStyles[${index}].realPointRadius`)
  }));
  const sxfLinePatternCodes = Array.from({ length: 33 }, () => ({
    patternCode: cursor.readUint32LE(),
    unitDots: cursor.readUint32LE(),
    screenPitch: cursor.readUint32LE(),
    printerPitch: cursor.readUint32LE()
  }));
  const sxfLinePatternDefinitions = Array.from({ length: 33 }, (_, index) => ({
    nameRaw: cursor.readMfcStringBytes({ maxCharacters: maxStringCharacters }),
    segmentCount: cursor.readUint32LE(),
    pitches: Array.from({ length: 10 }, (_, segmentIndex) => finiteDouble(cursor, `sxfLinePatternDefinitions[${index}].pitches[${segmentIndex}]`))
  }));
  const textStyles = Array.from({ length: 10 }, (_, index) => ({
    width: finiteDouble(cursor, `textStyles[${index}].width`),
    height: finiteDouble(cursor, `textStyles[${index}].height`),
    spacing: finiteDouble(cursor, `textStyles[${index}].spacing`),
    colorCode: cursor.readUint32LE()
  }));
  const writingTextSettings = {
    width: finiteDouble(cursor, 'writingTextSettings.width'),
    height: finiteDouble(cursor, 'writingTextSettings.height'),
    spacing: finiteDouble(cursor, 'writingTextSettings.spacing'),
    colorCode: cursor.readUint32LE(),
    styleCode: cursor.readUint32LE()
  };
  const textArrangementSettings = {
    lineSpacing: finiteDouble(cursor, 'textArrangementSettings.lineSpacing'),
    characterCountSetting: finiteDouble(cursor, 'textArrangementSettings.characterCountSetting')
  };
  const textBaselineOffsetEnabledCode = cursor.readUint32LE();
  const textBaselineOffsetX = Array.from({ length: 3 }, (_, index) => finiteDouble(cursor, `textBaselineOffsetX[${index}]`));
  const textBaselineOffsetY = Array.from({ length: 3 }, (_, index) => finiteDouble(cursor, `textBaselineOffsetY[${index}]`));

  return {
    format: 'JWW',
    internalVersion,
    drawingSizeCode,
    memoCharacterCount: memo.characterCount,
    memoCharacterWidth: memo.characterWidth,
    writeLayerGroup,
    layerGroups,
    dimensionSettings,
    lineDisplayWidth,
    printerOrigin,
    printerScale,
    printerSetting,
    gridMode,
    gridMinimumDisplaySpacing,
    gridSpacing,
    gridOrigin,
    layerNamesRaw,
    layerGroupNamesRaw,
    sunStudy,
    skyDiagram,
    calculationUnit25D,
    savedView,
    rangeMemory,
    zoomJumpStates,
    textDrawingState,
    doubleLineSpacingValues,
    doubleLineEndExtension,
    screenPenStyles,
    printerPenStyles,
    specialLinePatterns,
    randomLinePatterns,
    extendedLinePatterns,
    pointDrawingSettings,
    eyeViewpointFlags,
    eyeHorizontalAngleCodes,
    viewpointSettings,
    lastLineLengthSetting,
    lastRectangleSize,
    lastCircleRadius,
    solidColorSettings,
    sxfScreenPenStyles,
    sxfPrinterPenStyles,
    sxfLinePatternCodes,
    sxfLinePatternDefinitions,
    textStyles,
    writingTextSettings,
    textArrangementSettings,
    textBaselineOffsetEnabledCode,
    textBaselineOffsetX,
    textBaselineOffsetY,
    bytesConsumed: SIGNATURE.length + cursor.offset,
    nextField: 'drawingDataListMfcSerialization',
    scope: 'header_prefix_before_drawing_data_list_only_not_a_decoded_drawing'
  };
}
