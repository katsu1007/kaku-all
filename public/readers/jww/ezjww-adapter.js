import { extractSymbolShapeCandidates } from '../dxf/symbol-clusters.js';

const MAX_PREVIEW_ENTITIES = 18_000;
const MAX_PREVIEW_TEXTS = 4_000;
const MAX_CONVERTED_ENTITIES = 150_000;
const MAX_CANDIDATE_LINES = 40_000;
const MAX_ENDPOINT_CHECKS = 1_000_000;
const MIN_CANDIDATE_LINE_MM = 5;
const JWW_ENDPOINT_TOLERANCE_M = 0.001;
const JWW_MIN_SYMBOL_SPAN_M = 0.08;
const CIRCLE_SEGMENTS = 12;
const MAX_LAYOUT_OCCUPANCY_SEGMENTS = 50;
const PREVIEW_TYPES = new Set(['LINE', 'ARC', 'CIRCLE', 'CIRCLE_SOLID', 'SOLID', 'FILLED_POLYGON', 'LWPOLYLINE']);

function isFiniteNumbers(values) {
  return values.every(Number.isFinite);
}

function layerNameFor(entity, header) {
  const base = entity.base ?? {};
  const groupIndex = base.layer_group;
  const layerIndex = base.layer;
  const group = header?.layer_groups?.[groupIndex];
  const layer = group?.layers?.[layerIndex];
  const names = [group?.name, layer?.name].filter(value => typeof value === 'string' && value.trim());
  return names.length ? names.join(' / ') : `${groupIndex ?? 0}-${layerIndex ?? 0}`;
}

function toNativePreviewEntity(entity, header) {
  const type = String(entity.type ?? '').toUpperCase();
  const layer = layerNameFor(entity, header);
  if (type === 'LINE') {
    if (!isFiniteNumbers([entity.start_x, entity.start_y, entity.end_x, entity.end_y])) return null;
    return { type: 'LINE', layer, start: { x: entity.start_x, y: entity.start_y }, end: { x: entity.end_x, y: entity.end_y } };
  }
  if (type === 'ARC' || type === 'CIRCLE' || type === 'CIRCLE_SOLID') {
    const cx = entity.center_x, cy = entity.center_y, radius = entity.radius;
    if (!isFiniteNumbers([cx, cy, radius]) || radius < 0) return null;
    const fullCircle = type === 'CIRCLE' || entity.is_full_circle === true;
    if (fullCircle) return { type: 'CIRCLE', layer, center: { x: cx, y: cy }, radius, closed: true };
    if (!isFiniteNumbers([entity.start_angle, entity.arc_angle])) return null;
    return {
      type: 'ARC', layer, center: { x: cx, y: cy }, radius,
      startAngle: entity.start_angle * 180 / Math.PI,
      sweepAngle: entity.arc_angle * 180 / Math.PI,
      flatness: Number.isFinite(entity.flatness) ? entity.flatness : 1,
      rotationAngle: Number.isFinite(entity.tilt_angle) ? entity.tilt_angle : 0
    };
  }
  if (type === 'SOLID') {
    const points = [1, 2, 3, 4].map(index => ({ x: entity[`point${index}_x`], y: entity[`point${index}_y`] }));
    if (points.some(point => !isFiniteNumbers([point.x, point.y]))) return null;
    return { type: 'SOLID', layer, points, closed: true };
  }
  return null;
}

function toConvertedPreviewEntity(entity) {
  const type = String(entity.type ?? '').toUpperCase();
  const layer = typeof entity.layer === 'string' ? entity.layer : '0';
  if (type === 'LINE') {
    if (!isFiniteNumbers([entity.x1, entity.y1, entity.x2, entity.y2])) return null;
    return { type: 'LINE', layer, start: { x: entity.x1, y: entity.y1 }, end: { x: entity.x2, y: entity.y2 } };
  }
  if (type === 'CIRCLE' || type === 'CIRCLE_SOLID') {
    if (!isFiniteNumbers([entity.center_x, entity.center_y, entity.radius]) || entity.radius < 0) return null;
    return { type: 'CIRCLE', layer, center: { x: entity.center_x, y: entity.center_y }, radius: entity.radius, closed: true };
  }
  if (type === 'ARC') {
    if (!isFiniteNumbers([entity.center_x, entity.center_y, entity.radius, entity.start_angle, entity.end_angle]) || entity.radius < 0) return null;
    return { type: 'ARC', layer, center: { x: entity.center_x, y: entity.center_y }, radius: entity.radius, startAngle: entity.start_angle, endAngle: entity.end_angle };
  }
  if (type === 'SOLID') {
    const points = [1, 2, 3, 4].map(index => ({ x: entity[`x${index}`], y: entity[`y${index}`] }));
    if (points.some(point => !isFiniteNumbers([point.x, point.y]))) return null;
    return { type: 'SOLID', layer, points, closed: true };
  }
  if (type === 'FILLED_POLYGON' && Array.isArray(entity.points)) {
    const points = entity.points.map(point => Array.isArray(point) ? { x: point[0], y: point[1] } : point);
    if (points.length < 3 || points.some(point => !isFiniteNumbers([point?.x, point?.y]))) return null;
    return { type: 'SOLID', layer, points, closed: true };
  }
  if (type === 'LWPOLYLINE' && Array.isArray(entity.points)) {
    const points = entity.points.map(point => ({ x: point.x, y: point.y }));
    if (points.length < 2 || points.some(point => !isFiniteNumbers([point.x, point.y]))) return null;
    return { type: 'LWPOLYLINE', layer, points, closed: Boolean(entity.closed) };
  }
  return null;
}

function evenlySample(items, limit) {
  if (items.length <= limit) return items;
  const selected = [];
  const step = items.length / limit;
  for (let index = 0; index < limit; index++) selected.push(items[Math.floor(index * step)]);
  return selected;
}

function getLineBounds(lines) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const line of lines) {
    bounds.minX = Math.min(bounds.minX, line.start.x, line.end.x);
    bounds.minY = Math.min(bounds.minY, line.start.y, line.end.y);
    bounds.maxX = Math.max(bounds.maxX, line.start.x, line.end.x);
    bounds.maxY = Math.max(bounds.maxY, line.start.y, line.end.y);
  }
  return Number.isFinite(bounds.minX) ? bounds : null;
}

function boundsOfConvertedEntities(entities) {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const add = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
  };
  for (const entity of entities) {
    const type = String(entity.type ?? '').toUpperCase();
    if (type === 'LINE') { add(entity.x1, entity.y1); add(entity.x2, entity.y2); }
    else if (type === 'CIRCLE' || type === 'CIRCLE_SOLID' || type === 'ARC') {
      const x = entity.center_x, y = entity.center_y, r = entity.radius;
      if (isFiniteNumbers([x, y, r]) && r >= 0) { add(x - r, y - r); add(x + r, y + r); }
    } else if (type === 'SOLID') {
      for (let index = 1; index <= 4; index++) add(entity[`x${index}`], entity[`y${index}`]);
    } else if (type === 'FILLED_POLYGON' && Array.isArray(entity.points)) {
      for (const point of entity.points) add(Array.isArray(point) ? point[0] : point?.x, Array.isArray(point) ? point[1] : point?.y);
    } else if (type === 'LWPOLYLINE' && Array.isArray(entity.points)) {
      for (const point of entity.points) add(point?.x, point?.y);
    } else if (type === 'TEXT') add(entity.x, entity.y);
  }
  return Number.isFinite(bounds.minX) ? bounds : null;
}

function isLikelySheetBorder(candidate, scaleDenominator = 1) {
  const short = candidate.shortMm / scaleDenominator, long = candidate.longMm / scaleDenominator;
  return candidate.lineCount <= 30 && short >= 260 && short <= 310 && long >= 385 && long <= 435;
}

function addSimilarSizeCounts(candidates) {
  return candidates.map(candidate => {
    const matches = candidates.filter(other => {
      const widths = [candidate.shortMm, other.shortMm], lengths = [candidate.longMm, other.longMm];
      return Math.abs(widths[0] - widths[1]) / Math.max(...widths) <= 0.06
        && Math.abs(lengths[0] - lengths[1]) / Math.max(...lengths) <= 0.06;
    }).length;
    return { ...candidate, similarSizeCount: matches };
  });
}

function inferJwwScaleDenominator(entities) {
  const values = new Set();
  for (const entity of entities ?? []) {
    if (String(entity.type ?? '').toUpperCase() !== 'TEXT' || typeof entity.content !== 'string') continue;
    for (const match of entity.content.matchAll(/(?<!\d)1\s*[:／/]\s*(\d{2,3})(?!\d)/g)) {
      const value = Number(match[1]);
      if (value >= 10 && value <= 500) values.add(value);
    }
  }
  return values.size === 1 ? [...values][0] : null;
}

function isWholeDrawingFrame(candidate, bounds) {
  if (!bounds) return false;
  const drawingWidth = bounds.maxX - bounds.minX, drawingHeight = bounds.maxY - bounds.minY;
  const candidateWidth = candidate.bbox.maxX - candidate.bbox.minX;
  const candidateHeight = candidate.bbox.maxY - candidate.bbox.minY;
  if (!(drawingWidth > 0 && drawingHeight > 0)) return false;
  return candidateWidth / drawingWidth >= 0.92 && candidateHeight / drawingHeight >= 0.92;
}

function buildExpandedSymbolReview(converted, conversionComplete, scaleDenominator = null) {
  if (!converted || !Array.isArray(converted.entities)) {
    return { status: 'withheld', reason: 'jww_conversion_unavailable', candidates: [], excludedFrameCandidateCount: 0, omittedCandidateCount: null };
  }
  const unitScale = scaleDenominator ?? 1;
  const minSourceLineMm = MIN_CANDIDATE_LINE_MM / unitScale;
  const allLines = converted.entities.filter(entity => String(entity.type ?? '').toUpperCase() === 'LINE');
  const malformedLineCount = allLines.filter(entity => !isFiniteNumbers([entity.x1, entity.y1, entity.x2, entity.y2])).length;
  const validLines = allLines
    .filter(entity => isFiniteNumbers([entity.x1, entity.y1, entity.x2, entity.y2]))
    .map(entity => ({
      type: 'LINE',
      layer: typeof entity.layer === 'string' ? entity.layer : '0',
      start: { x: entity.x1, y: entity.y1 },
      end: { x: entity.x2, y: entity.y2 }
    }));
  const candidateLines = validLines.filter(line => Math.hypot(line.end.x - line.start.x, line.end.y - line.start.y) >= minSourceLineMm);
  const acceptedSourceLineCount = candidateLines.length;
  // Circles commonly carry fixture details. Approximate them with a fixed, bounded
  // polygon; the result remains an unclassified review candidate, never a label.
  const circleEntities = converted.entities.filter(entity => String(entity.type ?? '').toUpperCase() === 'CIRCLE'
    && isFiniteNumbers([entity.center_x, entity.center_y, entity.radius]) && entity.radius > 0);
  for (const circle of circleEntities) {
    const points = Array.from({ length: CIRCLE_SEGMENTS }, (_, i) => ({
      x: circle.center_x + circle.radius * Math.cos(2 * Math.PI * i / CIRCLE_SEGMENTS),
      y: circle.center_y + circle.radius * Math.sin(2 * Math.PI * i / CIRCLE_SEGMENTS)
    }));
    for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
      const start = points[i], end = points[(i + 1) % CIRCLE_SEGMENTS];
      if (Math.hypot(end.x - start.x, end.y - start.y) >= minSourceLineMm) candidateLines.push({ type: 'LINE', layer: circle.layer ?? '0', start, end });
    }
  }
  const solidEntities = converted.entities.filter(entity => String(entity.type ?? '').toUpperCase() === 'SOLID');
  for (const solid of solidEntities) {
    const points = [1, 2, 3, 4].map(index => ({ x: solid[`x${index}`], y: solid[`y${index}`] }));
    if (points.some(point => !isFiniteNumbers([point.x, point.y]))) continue;
    for (let i = 0; i < points.length; i++) {
      const start = points[i], end = points[(i + 1) % points.length];
      if (Math.hypot(end.x - start.x, end.y - start.y) >= minSourceLineMm) candidateLines.push({ type: 'LINE', layer: solid.layer ?? '0', start, end });
    }
  }
  const base = extractSymbolShapeCandidates(candidateLines, 0.001 * unitScale, {
    maxLines: MAX_CANDIDATE_LINES,
    maxEndpointChecks: MAX_ENDPOINT_CHECKS,
    endpointToleranceM: JWW_ENDPOINT_TOLERANCE_M,
    minSpanM: JWW_MIN_SYMBOL_SPAN_M
  });
  const drawingBounds = getLineBounds(validLines);
  const candidates = [];
  let excludedFrameCandidateCount = 0;
  let excludedDenseRegionCandidateCount = 0;
  for (const candidate of base.candidates) {
    if (isWholeDrawingFrame(candidate, drawingBounds)) {
      excludedFrameCandidateCount++;
      continue;
    }
    const box = candidate.bbox;
    const containedSegmentCount = candidateLines.reduce((count, line) => {
      const x = (line.start.x + line.end.x) / 2, y = (line.start.y + line.end.y) / 2;
      return count + Number(x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY);
    }, 0);
    if (containedSegmentCount > MAX_LAYOUT_OCCUPANCY_SEGMENTS) {
      excludedDenseRegionCandidateCount++;
      continue;
    }
    candidates.push({ ...candidate, containedSegmentCount, source: 'jww_expanded_dxf_lines', reviewFlags: isLikelySheetBorder(candidate, unitScale) ? ['possible_sheet_border'] : [] });
  }
  const unsupportedCount = malformedLineCount + Number(converted.unsupported_entities?.length ?? 0)
    + (converted.entities.some(entity => String(entity.type ?? '').toUpperCase() === 'INSERT') ? 1 : 0)
    + (Array.isArray(converted.blocks) ? converted.blocks.length : 0);
  const incomplete = !conversionComplete || unsupportedCount > 0 || base.status === 'incomplete';
  return {
    ...base,
    status: incomplete ? 'incomplete' : 'provisional',
    reason: !conversionComplete ? 'conversion_incomplete' : malformedLineCount ? 'invalid_lines' : base.reason,
    candidates: addSimilarSizeCounts(candidates),
    source: 'jww_expanded_dxf_lines',
    sourceLineCount: allLines.length,
    acceptedLineCount: acceptedSourceLineCount,
    excludedShortLineCount: allLines.length - malformedLineCount - acceptedSourceLineCount,
    malformedLineCount,
    unsupportedEntityCount: Number(converted.unsupported_entities?.length ?? 0),
    excludedFrameCandidateCount,
    excludedDenseRegionCandidateCount,
    maxLayoutOccupancySegments: MAX_LAYOUT_OCCUPANCY_SEGMENTS,
    scaleDenominator,
    scaleSource: scaleDenominator ? 'drawing_text_hypothesis' : null,
    minCandidateSourceLineMm: minSourceLineMm,
    physicalMinCandidateLineMm: MIN_CANDIDATE_LINE_MM,
    minCandidateLineMm: MIN_CANDIDATE_LINE_MM,
    minCandidateSpanMm: JWW_MIN_SYMBOL_SPAN_M * 1000,
    endpointToleranceMm: JWW_ENDPOINT_TOLERANCE_M * 1000,
    approximatedCircleCount: circleEntities.length,
    convertedSolidCount: solidEntities.length,
    circleSegmentsPerCircle: CIRCLE_SEGMENTS,
    limits: { ...base.limits, maxLines: MAX_CANDIDATE_LINES, maxEndpointChecks: MAX_ENDPOINT_CHECKS }
  };
}

function nativeResult(document, size, conversionError) {
  const rawEntities = document.entities;
  const sourceCounts = document.entity_counts ?? rawEntities.reduce((counts, entity) => {
    const type = String(entity.type ?? 'UNKNOWN').toUpperCase();
    counts[type] = (counts[type] ?? 0) + 1;
    return counts;
  }, {});
  const usedLayers = new Set(rawEntities.map(entity => `${entity.base?.layer_group ?? 0}:${entity.base?.layer ?? 0}`));
  const previewEntities = rawEntities
    .filter(entity => PREVIEW_TYPES.has(String(entity.type ?? '').toUpperCase()))
    .map(entity => toNativePreviewEntity(entity, document.header))
    .filter(Boolean);
  const displayed = evenlySample(previewEntities, MAX_PREVIEW_ENTITIES);
  const allTexts = rawEntities.filter(entity => String(entity.type ?? '').toUpperCase() === 'TEXT')
    .filter(entity => Number.isFinite(entity.start_x) && Number.isFinite(entity.start_y) && typeof entity.content === 'string' && entity.content.length > 0)
    .map(entity => ({ type: 'TEXT', layer: layerNameFor(entity, document.header), text: entity.content.slice(0, 512), x: entity.start_x, y: entity.start_y, height: Number.isFinite(entity.size_y) && entity.size_y > 0 ? entity.size_y : 0 }));
  const previewTexts = evenlySample(allTexts, MAX_PREVIEW_TEXTS);
  const diagnostics = (document.diagnostics ?? [])
    .filter(item => item?.severity !== 'info' && item?.message)
    .map(item => String(item.message));
  diagnostics.push('JWWの基本図形は読み込みましたが、ブロックを含むDXF変換は使えませんでした。面積・家具設備候補は未評価です。');
  if (conversionError) diagnostics.push('ブロック展開を含む変換に失敗しました。基本図形だけを表示しており、読み込み結果は一部です。');
  const blockReferenceCount = Number(sourceCounts.BLOCK ?? sourceCounts.blockReference ?? 0);
  if (blockReferenceCount > 0 || (document.block_defs?.length ?? 0) > 0) diagnostics.push('ブロック参照または定義があります。基本図形プレビューでは内部を展開していません。');
  if (previewEntities.length > MAX_PREVIEW_ENTITIES) diagnostics.push(`簡易プレビュー上限により図形${(previewEntities.length - MAX_PREVIEW_ENTITIES).toLocaleString('ja-JP')}件を省略しています。`);
  if (allTexts.length) diagnostics.push(`文字ラベル${allTexts.length.toLocaleString('ja-JP')}件を位置に合わせて表示します。書体・縦書き・装飾は簡易表示です。`);
  if (allTexts.length > MAX_PREVIEW_TEXTS) diagnostics.push(`文字ラベルの表示上限により${(allTexts.length - MAX_PREVIEW_TEXTS).toLocaleString('ja-JP')}件を省略しています。`);
  if ((document.images?.length ?? 0) > 0) diagnostics.push('埋め込み画像は読み取りましたが、線のプレビューには表示していません。');
  const validation = document.validation ?? {};
  if (validation.has_unresolved) diagnostics.push('未解決のブロック参照があります。プレビューは部分表示です。');
  return {
    format: `JWW v${document.header?.version ?? '不明'}（ezjww）`,
    loadStatus: 'loaded',
    conversionStatus: conversionError ? 'failed' : 'not_available',
    candidateStatus: 'withheld',
    entityCount: rawEntities.length,
    sourceEntityCount: rawEntities.length,
    geometryCount: previewEntities.length,
    previewGeometry: displayed,
    previewTexts,
    previewBounds: null,
    candidates: [],
    symbolReview: buildExpandedSymbolReview(null, false),
    unitsKnown: false,
    boundarySearchIncomplete: false,
    truncated: previewEntities.length > MAX_PREVIEW_ENTITIES,
    omittedCount: Math.max(0, previewEntities.length - displayed.length),
    counts: sourceCounts,
    layerCount: usedLayers.size,
    unit: null,
    size,
    diagnostics,
    status: '基本図形を読み込みました（候補抽出は未完了）',
    parserDiagnostics: (document.diagnostics ?? []).length,
    unsupportedEntityTypes: document.unsupported_entities ?? []
  };
}

/**
 * Adapt ezjww's source document and optional block-expanded DXF result to the
 * app's local preview contract. DXF conversion coordinates are millimetres;
 * areas remain disabled until their real-world scale is independently checked.
 */
export function collectJwwDocument(document, size, convertedDocument = null, conversionError = null) {
  if (!document || typeof document !== 'object' || !Array.isArray(document.entities)) {
    throw new TypeError('JWWパーサーから図形一覧を取得できませんでした。');
  }
  if (!convertedDocument || !Array.isArray(convertedDocument.entities)) return nativeResult(document, size, conversionError);

  const entities = convertedDocument.entities;
  const sourceCounts = entities.reduce((counts, entity) => {
    const type = String(entity.type ?? 'UNKNOWN').toUpperCase();
    counts[type] = (counts[type] ?? 0) + 1;
    return counts;
  }, {});
  const usedLayers = new Set(entities.map(entity => typeof entity.layer === 'string' ? entity.layer : '0'));
  const previewEntities = entities
    .filter(entity => PREVIEW_TYPES.has(String(entity.type ?? '').toUpperCase()))
    .map(toConvertedPreviewEntity)
    .filter(Boolean);
  const previewTextsAll = entities.filter(entity => String(entity.type ?? '').toUpperCase() === 'TEXT')
    .filter(entity => Number.isFinite(entity.x) && Number.isFinite(entity.y) && typeof entity.content === 'string' && entity.content.length > 0)
    .map(entity => ({ type: 'TEXT', layer: typeof entity.layer === 'string' ? entity.layer : '0', text: entity.content.slice(0, 512), x: entity.x, y: entity.y, height: Number.isFinite(entity.height) ? entity.height : 0 }));
  const previewGeometry = evenlySample(previewEntities, MAX_PREVIEW_ENTITIES);
  const previewTexts = evenlySample(previewTextsAll, MAX_PREVIEW_TEXTS);
  const conversionComplete = entities.length <= MAX_CONVERTED_ENTITIES
    && !(convertedDocument.unsupported_entities?.length)
    && !(convertedDocument.blocks?.length)
    && !entities.some(entity => String(entity.type ?? '').toUpperCase() === 'INSERT')
    && !document.validation?.has_unresolved;
  const scaleDenominator = inferJwwScaleDenominator(entities);
  const symbolReview = buildExpandedSymbolReview(convertedDocument, conversionComplete, scaleDenominator);
  const diagnostics = (document.diagnostics ?? [])
    .filter(item => item?.severity !== 'info' && item?.message)
    .map(item => String(item.message));
  diagnostics.push('JWWをezjwwでDXF変換し、図面内のブロックを展開してプレビューと形状候補に使いました。');
  diagnostics.push('DXF変換座標はmm単位です。図面の実寸との一致は未確認のため、面積・見積には使っていません。');
  if (scaleDenominator) {
    diagnostics.push(`図面内の縮尺表記1:${scaleDenominator}を、家具・設備候補の大きさ判定だけに仮適用しました。実際の縮尺は未確認で、面積・見積には使っていません。`);
    diagnostics.push(`候補探索では図面座標上${symbolReview.minCandidateSourceLineMm.toLocaleString('ja-JP')}mm以上の線を使用し、短い線分${symbolReview.excludedShortLineCount.toLocaleString('ja-JP')}本を除外しています。候補は未分類で、細部の見落としがあります。`);
  } else {
    diagnostics.push(`縮尺表記がないか複数あるため仮適用できません。家具・設備候補は図面座標上5mm以上の線分と円の近似線（形状の最小幅80mm）から作った未分類の形です。1mm以内の端点だけを接続します。短い線分${symbolReview.excludedShortLineCount.toLocaleString('ja-JP')}本は候補探索から除外され、細部の見落としがあります。`);
  }
  if (symbolReview.excludedFrameCandidateCount) diagnostics.push(`図面全体の外枠に重なる形状${symbolReview.excludedFrameCandidateCount.toLocaleString('ja-JP')}件は家具・設備候補から除外しました。外枠判定は候補の意味を確定するものではありません。`);
  if (symbolReview.excludedDenseRegionCandidateCount) diagnostics.push(`候補枠の内側に51本以上の線がある密集形状${symbolReview.excludedDenseRegionCandidateCount.toLocaleString('ja-JP')}件は、図面領域の可能性が高いため器具候補から除外しました。`);
  if (symbolReview.candidates.length) diagnostics.push(`家具・設備の未分類形状候補を${symbolReview.candidates.length.toLocaleString('ja-JP')}件表示します。正解ラベルではなく、人の確認が必要です。`);
  if (!symbolReview.candidates.length) diagnostics.push('今回の条件では家具・設備の形状候補を残せませんでした。候補0件は、図面に家具・設備がないことを意味しません。');
  if (entities.length > MAX_CONVERTED_ENTITIES) diagnostics.push(`展開後要素が上限${MAX_CONVERTED_ENTITIES.toLocaleString('ja-JP')}件を超えたため、家具・設備候補の抽出は未完了です。`);
  if (previewEntities.length > MAX_PREVIEW_ENTITIES) diagnostics.push(`簡易プレビュー上限により図形${(previewEntities.length - MAX_PREVIEW_ENTITIES).toLocaleString('ja-JP')}件を省略しました。表示は全図形ではありません。`);
  if (previewTextsAll.length) diagnostics.push(`文字ラベル${previewTextsAll.length.toLocaleString('ja-JP')}件を位置に合わせて表示します。書体・縦書き・装飾は簡易表示です。`);
  if (previewTextsAll.length > MAX_PREVIEW_TEXTS) diagnostics.push(`文字ラベルの表示上限により${(previewTextsAll.length - MAX_PREVIEW_TEXTS).toLocaleString('ja-JP')}件を省略しています。`);
  if ((document.images?.length ?? 0) > 0) diagnostics.push('埋め込み画像は読み取りましたが、線のプレビューには表示していません。');
  const unrenderedTypes = Object.entries(sourceCounts).filter(([type]) => !['LINE', 'ARC', 'CIRCLE', 'CIRCLE_SOLID', 'SOLID', 'FILLED_POLYGON', 'LWPOLYLINE', 'TEXT'].includes(type));
  if (unrenderedTypes.length) diagnostics.push('一部の読み込み要素は種類別件数に表示し、プレビューには描画していません。');
  if (document.validation?.has_unresolved) diagnostics.push('未解決のブロック参照があります。変換後の候補は一部です。');

  return {
    format: `JWW v${document.header?.version ?? '不明'}（ezjww・ブロック展開）`,
    loadStatus: 'loaded',
    conversionStatus: conversionComplete ? 'complete' : 'partial',
    candidateStatus: symbolReview.status,
    entityCount: entities.length,
    sourceEntityCount: document.entities.length,
    geometryCount: previewEntities.length,
    previewGeometry,
    previewTexts,
    previewBounds: boundsOfConvertedEntities(entities),
    candidates: [],
    symbolReview,
    unitsKnown: false,
    boundarySearchIncomplete: false,
    truncated: previewEntities.length > MAX_PREVIEW_ENTITIES || entities.length > MAX_CONVERTED_ENTITIES,
    omittedCount: Math.max(0, previewEntities.length - previewGeometry.length),
    counts: sourceCounts,
    layerCount: usedLayers.size,
    unit: 'mm（変換座標）',
    size,
    diagnostics,
    status: symbolReview.status === 'incomplete' ? '図形を読み込みました（候補抽出は未完了）' : '図形を読み込みました（候補は未分類）',
    parserDiagnostics: (document.diagnostics ?? []).length,
    unsupportedEntityTypes: convertedDocument.unsupported_entities ?? []
  };
}
