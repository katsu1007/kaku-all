const LIMITS = Object.freeze({
  maxLines: 12_000,
  maxEndpointChecks: 250_000,
  maxCandidates: 500,
  endpointToleranceM: 0.045,
  minSpanM: 0.28,
  maxShortSpanM: 2.0,
  maxLongSpanM: 7.2,
  minSegments: 3,
  maxSegmentsPerComponent: 400,
  shortSegmentM: 0.08
});

const DXF_METERS_PER_UNIT = new Map([
  [1, 0.0254], [2, 0.3048], [3, 1609.344], [4, 0.001], [5, 0.01], [6, 1]
]);

export function dxfMetersPerUnit(unitsCode) {
  return DXF_METERS_PER_UNIT.get(Number(unitsCode)) ?? null;
}

const validPoint = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.z === undefined || Number.isFinite(p.z));
const keyOf = (x, y, cell) => `${Math.floor(x / cell)}:${Math.floor(y / cell)}`;

/**
 * Find connected line-shape groups for human review only. DXF INSUNITS is a
 * declared unit, not proof of the drawing's real scale. This function uses it
 * provisionally to apply physical size gates and never emits semantic labels.
 */
export function extractSymbolShapeCandidates(entities, metersPerCadUnit, options = {}) {
  const limits = { ...LIMITS, ...options };
  if (!(Number.isFinite(metersPerCadUnit) && metersPerCadUnit > 0)) {
    return { status: 'withheld', reason: 'scale_unavailable', candidates: [], sourceLineCount: 0, omittedCandidateCount: null, limits };
  }
  const allLines = (entities ?? []).filter(entity => entity?.type === 'LINE');
  if (allLines.length > limits.maxLines) {
    return { status: 'incomplete', reason: 'line_limit', candidates: [], sourceLineCount: allLines.length, omittedLineCount: allLines.length - limits.maxLines, omittedCandidateCount: null, limits };
  }
  const lines = [];
  let unsupportedLineCount = 0;
  for (const entity of allLines) {
    if (!validPoint(entity.start) || !validPoint(entity.end)
      || Math.abs(entity.start.x - entity.end.x) + Math.abs(entity.start.y - entity.end.y) <= 1e-12
      || (entity.start.z ?? 0) !== (entity.end.z ?? 0)) {
      unsupportedLineCount++;
      continue;
    }
    lines.push(entity);
  }
  if (!lines.length) return {
    status: unsupportedLineCount ? 'incomplete' : 'complete',
    reason: unsupportedLineCount ? 'unsupported_lines' : null,
    candidates: [], sourceLineCount: allLines.length, acceptedLineCount: 0, unsupportedLineCount, limits
  };

  const parent = Int32Array.from({ length: lines.length }, (_, i) => i);
  const rank = new Uint8Array(lines.length);
  const find = value => {
    let root = value;
    while (parent[root] !== root) root = parent[root];
    while (parent[value] !== value) { const next = parent[value]; parent[value] = root; value = next; }
    return root;
  };
  const union = (a, b) => {
    let ra = find(a), rb = find(b);
    if (ra === rb) return;
    if (rank[ra] < rank[rb]) [ra, rb] = [rb, ra];
    parent[rb] = ra;
    if (rank[ra] === rank[rb]) rank[ra]++;
  };
  const paired = lines.map(() => [false, false]);
  const endpointGrid = new Map();
  const cell = limits.endpointToleranceM;
  let checks = 0;
  let incomplete = false;

  outer: for (let i = 0; i < lines.length; i++) {
    const points = [lines[i].start, lines[i].end];
    for (let endpointIndex = 0; endpointIndex < 2; endpointIndex++) {
      const point = points[endpointIndex];
      const x = point.x * metersPerCadUnit, y = point.y * metersPerCadUnit, z = (point.z ?? 0) * metersPerCadUnit;
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell), gz = Math.floor(z / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const bucket = endpointGrid.get(`${gx + dx}:${gy + dy}:${gz + dz}`) ?? [];
        for (const other of bucket) {
          if (++checks > limits.maxEndpointChecks) { incomplete = true; break outer; }
          if (other.lineIndex === i) continue;
          const distance = Math.hypot(other.x - x, other.y - y, other.z - z);
          if (distance > cell) continue;
          union(i, other.lineIndex);
          paired[i][endpointIndex] = true;
          paired[other.lineIndex][other.endpointIndex] = true;
        }
      }
      const key = `${keyOf(x, y, cell)}:${gz}`;
      if (!endpointGrid.has(key)) endpointGrid.set(key, []);
      endpointGrid.get(key).push({ x, y, z, lineIndex: i, endpointIndex });
    }
  }
  if (incomplete) return { status: 'incomplete', reason: 'endpoint_check_limit', candidates: [], sourceLineCount: allLines.length, acceptedLineCount: lines.length, unsupportedLineCount, omittedLineCount: null, omittedCandidateCount: null, limits, endpointChecks: checks };

  const components = new Map();
  for (let i = 0; i < lines.length; i++) {
    const root = find(i);
    if (!components.has(root)) components.set(root, []);
    components.get(root).push(i);
  }
  const candidates = [];
  let rejectedComponents = 0;
  for (const memberIds of components.values()) {
    if (memberIds.length < limits.minSegments || memberIds.length > limits.maxSegmentsPerComponent) continue;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let totalLength = 0, shortLength = 0, pairedEnds = 0;
    for (const i of memberIds) {
      const line = lines[i];
      const x1 = line.start.x * metersPerCadUnit, y1 = line.start.y * metersPerCadUnit;
      const x2 = line.end.x * metersPerCadUnit, y2 = line.end.y * metersPerCadUnit;
      minX = Math.min(minX, x1, x2); maxX = Math.max(maxX, x1, x2);
      minY = Math.min(minY, y1, y2); maxY = Math.max(maxY, y1, y2);
      const length = Math.hypot(x2 - x1, y2 - y1);
      totalLength += length;
      if (length < limits.shortSegmentM) shortLength += length;
      pairedEnds += Number(paired[i][0]) + Number(paired[i][1]);
    }
    const width = maxX - minX, height = maxY - minY;
    const shortM = Math.min(width, height), longM = Math.max(width, height);
    const pairRatio = pairedEnds / (memberIds.length * 2);
    if (!(shortM >= limits.minSpanM && shortM <= limits.maxShortSpanM && longM <= limits.maxLongSpanM && pairRatio >= 0.5)) {
      rejectedComponents++;
      continue;
    }
    candidates.push({
      id: `shape-${String(candidates.length + 1).padStart(3, '0')}`,
      status: 'candidate_not_ground_truth',
      classLabel: null,
      bbox: { minX: minX / metersPerCadUnit, minY: minY / metersPerCadUnit, maxX: maxX / metersPerCadUnit, maxY: maxY / metersPerCadUnit },
      shortMm: Math.round(shortM * 1000), longMm: Math.round(longM * 1000),
      lineCount: memberIds.length,
      endpointJoinRatio: Math.round(pairRatio * 100) / 100,
      shortSegmentShare: totalLength ? Math.round(shortLength / totalLength * 100) / 100 : 0,
      source: 'modelspace_lines'
    });
    if (candidates.length >= limits.maxCandidates) break;
  }
  const capped = candidates.length >= limits.maxCandidates;
  return {
    status: capped || unsupportedLineCount ? 'incomplete' : 'provisional',
    reason: capped ? 'candidate_limit' : unsupportedLineCount ? 'unsupported_lines' : null,
    candidates,
    sourceLineCount: allLines.length,
    acceptedLineCount: lines.length,
    unsupportedLineCount,
    omittedLineCount: 0,
    omittedCandidateCount: capped ? null : 0,
    rejectedComponents,
    endpointChecks: checks,
    limits
  };
}
