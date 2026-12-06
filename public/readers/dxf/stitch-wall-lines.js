const FURNITURE_LAYER = /furn|furniture|desk|chair|table|shelf|cabinet|fixture|家具|机|椅子|棚|什器|備品/i;
const MAX_SEGMENTS = 20_000;
const MAX_CANDIDATES = 500;
const MAX_PAIR_CHECKS = 250_000;
const MAX_INDEX_ENTRIES = 1_000_000;
const GRID_SIZE = 32;

function signedArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

function simplify(points, tolerance) {
  let result = points, changed = true;
  while (changed && result.length > 3) {
    changed = false;
    const next = [];
    for (let i = 0; i < result.length; i++) {
      const a = result[(i - 1 + result.length) % result.length];
      const b = result[i], c = result[(i + 1) % result.length];
      const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      const scale = Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y);
      if (Math.abs(cross) <= tolerance * scale) changed = true;
      else next.push(b);
    }
    if (next.length < 3) break;
    result = next;
  }
  return result;
}

function intersection(a, b, c, d, tolerance) {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) <= tolerance * Math.max(Math.hypot(rx, ry), Math.hypot(sx, sy))) return null;
  const qx = c.x - a.x, qy = c.y - a.y;
  const t = (qx * sy - qy * sx) / denominator;
  const u = (qx * ry - qy * rx) / denominator;
  const epsA = tolerance / Math.max(Math.hypot(rx, ry), tolerance);
  const epsB = tolerance / Math.max(Math.hypot(sx, sy), tolerance);
  if (t < -epsA || t > 1 + epsA || u < -epsB || u > 1 + epsB) return null;
  const boundedT = Math.max(0, Math.min(1, t));
  return { t: boundedT, u: Math.max(0, Math.min(1, u)), point: { x: a.x + boundedT * rx, y: a.y + boundedT * ry } };
}

/**
 * Join nearby LINE endpoints and split lines where they meet/cross, then trace faces.
 * This is review-only and does not prove a face is a room or infer missing walls.
 */
export function stitchWallLineLoops(entities) {
  const input = (entities ?? []).filter(entity => entity.type === 'LINE');
  const nonFurniture = input.filter(entity => !FURNITURE_LAYER.test(String(entity.layer ?? '')));
  const valid = nonFurniture.filter(entity => entity.start && entity.end &&
    [entity.start.x, entity.start.y, entity.end.x, entity.end.y].every(Number.isFinite) &&
    [entity.start.z, entity.end.z].every(z => z === undefined || Number.isFinite(z)));
  let segments = valid.slice(0, MAX_SEGMENTS);
  let incomplete = nonFurniture.length > MAX_SEGMENTS || valid.length < nonFurniture.length;
  if (segments.length < 3) return { loops: [], incomplete, segmentCount: segments.length, tolerance: null };

  const xs = [], ys = [];
  for (const entity of segments) { xs.push(entity.start.x, entity.end.x); ys.push(entity.start.y, entity.end.y); }
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const diagonal = Math.hypot(maxX - minX, maxY - minY);
  const tolerance = Math.max(diagonal * 1e-6, 1e-8);
  const planarSegments = segments.filter(line => (line.start.z ?? 0) === (line.end.z ?? 0));
  if (planarSegments.length < segments.length) incomplete = true;
  segments = planarSegments;
  if (segments.length < 3) return { loops: [], incomplete, segmentCount: segments.length, tolerance };
  const splitParams = segments.map(() => [0, 1]);
  const buckets = new Map();
  const cellSizeX = Math.max((maxX - minX) / GRID_SIZE, tolerance * 2);
  const cellSizeY = Math.max((maxY - minY) / GRID_SIZE, tolerance * 2);
  const cellKey = (x, y) => `${x},${y}`;
  let indexEntries = 0, pairChecks = 0;
  const checkedPairs = new Set();
  outer: for (let i = 0; i < segments.length; i++) {
    const line = segments[i];
    const x0 = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor((Math.min(line.start.x, line.end.x) - minX) / cellSizeX)));
    const x1 = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor((Math.max(line.start.x, line.end.x) - minX) / cellSizeX)));
    const y0 = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor((Math.min(line.start.y, line.end.y) - minY) / cellSizeY)));
    const y1 = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor((Math.max(line.start.y, line.end.y) - minY) / cellSizeY)));
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const key = cellKey(gx, gy);
      const bucket = buckets.get(key) ?? [];
      for (const j of bucket) {
        const pairKey = `${j}:${i}`;
        if (checkedPairs.has(pairKey)) continue;
        checkedPairs.add(pairKey);
        if (++pairChecks > MAX_PAIR_CHECKS) { incomplete = true; break outer; }
        const hit = intersection(segments[j].start, segments[j].end, line.start, line.end, tolerance);
        if (hit) { splitParams[j].push(hit.t); splitParams[i].push(hit.u); }
      }
      if (++indexEntries > MAX_INDEX_ENTRIES) { incomplete = true; break outer; }
      bucket.push(i); buckets.set(key, bucket);
    }
  }

  const nodes = [], endpointGrid = new Map(), edges = [];
  const endpointKey = (x, y) => `${x},${y}`;
  function nodeFor(point, z = 0) {
    const gx = Math.floor(point.x / tolerance), gy = Math.floor(point.y / tolerance);
    let best = -1, bestDistance = tolerance * tolerance;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const id of endpointGrid.get(endpointKey(gx + dx, gy + dy)) ?? []) {
        const node = nodes[id], distance = (node.x - point.x) ** 2 + (node.y - point.y) ** 2;
        if (node.z !== z) continue;
        if (distance <= bestDistance) { best = id; bestDistance = distance; }
      }
    }
    if (best >= 0) return best;
    const id = nodes.length;
    nodes.push({ x: point.x, y: point.y, z });
    const key = endpointKey(gx, gy);
    if (!endpointGrid.has(key)) endpointGrid.set(key, []);
    endpointGrid.get(key).push(id);
    return id;
  }

  for (let i = 0; i < segments.length; i++) {
    const line = segments[i], dx = line.end.x - line.start.x, dy = line.end.y - line.start.y;
    const length = Math.hypot(dx, dy), epsilon = tolerance / Math.max(length, tolerance);
    const sorted = splitParams[i].sort((a, b) => a - b), params = [];
    for (const t of sorted) if (!params.length || t - params[params.length - 1] > epsilon) params.push(t);
    for (let p = 0; p < params.length - 1; p++) {
      const t0 = params[p], t1 = params[p + 1];
      if (t1 - t0 <= epsilon) continue;
      const z0 = line.start.z ?? 0, dz = (line.end.z ?? 0) - z0;
      const a = nodeFor({ x: line.start.x + dx * t0, y: line.start.y + dy * t0 }, z0 + dz * t0);
      const b = nodeFor({ x: line.start.x + dx * t1, y: line.start.y + dy * t1 }, z0 + dz * t1);
      if (a !== b) edges.push({ a, b, layer: String(line.layer ?? '0') });
    }
  }

  const adjacency = nodes.map(() => []);
  edges.forEach((edge, id) => {
    adjacency[edge.a].push({ to: edge.b, edge: id });
    adjacency[edge.b].push({ to: edge.a, edge: id });
  });
  for (let id = 0; id < adjacency.length; id++) {
    adjacency[id].sort((a, b) =>
      Math.atan2(nodes[a.to].y - nodes[id].y, nodes[a.to].x - nodes[id].x) -
      Math.atan2(nodes[b.to].y - nodes[id].y, nodes[b.to].x - nodes[id].x));
  }

  const visited = new Set(), loops = [];
  let steps = 0;
  const stepLimit = Math.min(2 * edges.length + 1, 100_000);
  const directedKey = (a, b) => `${a}:${b}`;
  for (let edgeId = 0; edgeId < edges.length && loops.length < MAX_CANDIDATES; edgeId++) {
    for (const [startA, startB] of [[edges[edgeId].a, edges[edgeId].b], [edges[edgeId].b, edges[edgeId].a]]) {
      if (visited.has(directedKey(startA, startB))) continue;
      let a = startA, b = startB, closed = false;
      const ring = [], local = new Set();
      while (steps++ < stepLimit) {
        const key = directedKey(a, b);
        if (local.has(key)) break;
        local.add(key); visited.add(key); ring.push(a);
        const outgoing = adjacency[b], reverse = outgoing.findIndex(item => item.to === a);
        if (reverse < 0 || outgoing.length < 2) break;
        const next = outgoing[(reverse - 1 + outgoing.length) % outgoing.length].to;
        a = b; b = next;
        if (a === startA && b === startB) { closed = true; break; }
      }
      if (!closed || ring.length < 3) continue;
      const points = simplify(ring.map(id => nodes[id]), tolerance);
      if (points.length < 3 || signedArea(points) <= tolerance * tolerance) continue;
      const layerVotes = new Map();
      for (let i = 0; i < ring.length; i++) {
        const from = ring[i], to = ring[(i + 1) % ring.length];
        const arc = adjacency[from].find(item => item.to === to);
        const layer = edges[arc?.edge]?.layer ?? '0';
        layerVotes.set(layer, (layerVotes.get(layer) ?? 0) + 1);
      }
      const layer = [...layerVotes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '0';
      loops.push({ type: 'LWPOLYLINE', layer, closed: true, source: 'stitched_line_loop',
        points: points.map(point => ({ x: point.x, y: point.y, bulge: 0 })) });
    }
  }
  if (steps >= stepLimit || loops.length >= MAX_CANDIDATES) incomplete = true;
  return { loops: incomplete ? [] : loops, incomplete, segmentCount: segments.length, tolerance, pairChecks };
}
