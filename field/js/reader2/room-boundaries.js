import { buildPlanarGraph, signedPolygonArea } from '../../original/planar-geometry.js';
import { pip } from '../lighting.js';
import { faceInteriorPoint } from '../drawing.js';

const graphLine = ([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 });

export function outlineOfCells(graph, cells) {
  const boundary = new Set();
  for (const cell of cells) for (const id of cell.edgeIds) {
    if (boundary.has(id)) boundary.delete(id);
    else boundary.add(id);
  }
  const adjacent = new Map();
  for (const { id, a, b } of graph.edges) if (boundary.has(id)) {
    for (const [from, to] of [[a, b], [b, a]]) {
      if (!adjacent.has(from)) adjacent.set(from, []);
      adjacent.get(from).push(to);
    }
  }
  if (!adjacent.size || [...adjacent.values()].some(links => links.length !== 2)) return null;
  const start = adjacent.keys().next().value;
  const points = [];
  let current = start, previous = -1;
  do {
    const { x, y } = graph.nodes[current];
    points.push([x, y]);
    const next = adjacent.get(current).find(id => id !== previous);
    previous = current;
    current = next;
  } while (current !== start && points.length < boundary.size);
  return current === start && points.length === boundary.size ? points : null;
}

// Select a continuous three-sided enclosure with both sides reaching the exterior.
// A fully internal shaft or two competing enclosures leave the room unresolved.
export function cutShaftAtWall(polygon, lines, { x, y }) {
  if (!pip(x, y, polygon)) return null;
  const local = lines.filter(([a, b, c, d]) => Math.max(a, c) >= x - 1.5 && Math.min(a, c) <= x + 1.5 &&
    Math.max(b, d) >= y - 1.5 && Math.min(b, d) <= y + 1.5);
  const matches = [];
  for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const project = ([a, b]) => [(a - x) * ux + (b - y) * uy, (b - y) * ux - (a - x) * uy];
    const world = ([a, b]) => [x + a * ux - b * uy, y + a * uy + b * ux];
    const strokes = local.map(([a, b, c, d]) => [project([a, b]), project([c, d])]);
    for (const [[a, b], [c, d]] of strokes) {
      const left = Math.min(a, c), right = Math.max(a, c), bottom = (b + d) / 2;
      if (Math.abs(b - d) > 0.008 || bottom > -0.06 || bottom < -0.75 ||
          left > -0.055 || right < 0.055 || right - left < 0.25 || right - left > 1.35) continue;
      const side = at => strokes.flatMap(([[a, b], [c, d]]) => {
        if (Math.abs(a - at) > 0.014 || Math.abs(c - at) > 0.014 ||
            Math.abs(Math.min(b, d) - bottom) > 0.017 || Math.max(b, d) < 0.038) return [];
        return [Math.max(b, d)];
      });
      for (const topLeft of side(left)) for (const topRight of side(right)) {
        if (Math.abs(topLeft - topRight) > 0.07) continue;
        const top = Math.max(topLeft, topRight) + 0.085;
        const inside = p => pip(...world(p), polygon);
        if (!(inside([left + 0.06, bottom - 0.06]) && inside([right - 0.06, bottom - 0.06])) ||
            [left, (left + right) / 2, right].some(at => inside([at, top]))) continue;
        matches.push([[left, bottom], [right, bottom], [right, top], [left, top]].map(world));
      }
    }
  }
  const distinct = matches.filter((candidate, i) => !matches.slice(0, i).some(other =>
    candidate.every(([a, b], k) => Math.hypot(a - other[k][0], b - other[k][1]) < 0.04)));
  if (distinct.length !== 1) return null;
  const [shaft] = distinct;
  const toLines = ring => ring.map((point, i) => graphLine([...point, ...ring[(i + 1) % ring.length]]));
  const graph = buildPlanarGraph([...toLines(polygon), ...toLines(shaft)], { snapTolerance: 0.001 });
  const insideRoom = graph.faces.filter(cell => {
    const ring = cell.points.map(({ x, y }) => [x, y]);
    return pip(...faceInteriorPoint(ring), polygon);
  });
  const kept = insideRoom.filter(cell => !pip(...faceInteriorPoint(cell.points.map(({ x, y }) => [x, y])), shaft));
  const points = outlineOfCells(graph, kept);
  if (!points || pip(x, y, points)) return null;
  const area = Math.abs(signedPolygonArea(points));
  const removed = Math.abs(signedPolygonArea(polygon)) - area;
  if (removed < 0.035 || removed > Math.min(1.4, area * 0.05)) return null;
  return { points, area, removed };
}

export function simpleRing(polygon) {
  const points = [], index = new Map(), rings = [];
  for (const point of [...polygon, polygon[0]]) {
    const key = point.join(',');
    const previous = index.get(key);
    if (previous == null) {
      index.set(key, points.length);
      points.push(point);
      continue;
    }
    const loop = points.slice(previous);
    if (Math.abs(signedPolygonArea(loop)) > 0.000001) rings.push(loop);
    for (const vertex of points.splice(previous + 1)) index.delete(vertex.join(','));
  }
  return rings.length === 1 ? rings[0] : null;
}

function sweepAtThreshold(polygon, { line: [x, y, a, b], door: { c, m, r } }) {
  const length = Math.hypot(a - x, b - y);
  const ux = (a - x) / length, uy = (b - y) / length;
  const side = Math.sign((m[1] - c[1]) * ux - (m[0] - c[0]) * uy);
  const normal = [-uy * side, ux * side];
  if (!side) return null;
  const ends = [[x, y], [a, b]].map(([px, py]) => polygon.flatMap(([vx, vy], i) =>
    Math.hypot(px - vx, py - vy) <= 0.012 ? [i] : []));
  if (ends.some(indices => indices.length !== 1)) return null;
  for (const from of [0, 1]) {
    const start = ends[from][0], end = ends[1 - from][0];
    const count = (end - start + polygon.length) % polygon.length;
    if (count < 7 || count > 80 || count >= polygon.length - 2) continue;
    const path = Array.from({ length: count - 1 }, (_, i) => polygon[(start + i + 1) % polygon.length]);
    const local = path.map(([px, py]) => {
      const dx = px - c[0], dy = py - c[1];
      return { along: dx * ux + dy * uy, across: dx * normal[0] + dy * normal[1], radius: Math.hypot(dx, dy) };
    });
    if (local.some(p => p.along < -0.055 || p.across < -0.055 || p.radius > r + 0.055)) continue;
    const arc = local.filter(p => Math.abs(p.radius - r) <= 0.025);
    const angles = arc.map(p => Math.atan2(p.across, p.along));
    if (arc.length < 5 || Math.max(...angles) - Math.min(...angles) < Math.PI * 0.38 ||
        !arc.some(p => Math.abs(p.across - p.along) <= 0.14 * r)) continue;
    const points = Array.from({ length: polygon.length - count + 1 }, (_, i) => polygon[(end + i) % polygon.length]);
    const removed = Math.abs(signedPolygonArea(polygon)) - Math.abs(signedPolygonArea(points));
    if (removed < 0.6 * r * r || removed > 0.96 * r * r) continue;
    const center = [(x + a) / 2, (y + b) / 2];
    const outside = center.map((value, i) => value + 0.035 * normal[i]);
    const inside = center.map((value, i) => value - 0.035 * normal[i]);
    if (!pip(...inside, points) || pip(...outside, points) || !pip(...outside, polygon)) continue;
    const closed = buildPlanarGraph(points.map((point, i) => graphLine([...point, ...points[(i + 1) % points.length]])));
    if (closed.faces.length !== 1 || closed.faces[0].points.length !== points.length) continue;
    return { points, removed, run: { ty: 'd', len: Math.round(length * 1000) / 1000, a: [x, y], b: [a, b], n: normal } };
  }
  return null;
}

export function cutDoorSweeps(polygon, thresholds) {
  let points = polygon;
  const runs = [];
  const byDoor = new Map();
  for (const threshold of thresholds) {
    const options = byDoor.get(threshold.door) || [];
    options.push(threshold);
    byDoor.set(threshold.door, options);
  }
  for (const options of byDoor.values()) {
    const cuts = options.map(threshold => sweepAtThreshold(points, threshold)).filter(Boolean);
    const cut = cuts.sort((a, b) => b.removed - a.removed)[0];
    if (!cut) continue;
    points = cut.points;
    runs.push(cut.run);
  }
  return runs.length ? { points, runs, area: Math.abs(signedPolygonArea(points)) } : null;
}

const matchingDoor = (a, b) => Math.hypot(a.a[0] - b.a[0], a.a[1] - b.a[1]) <= 0.025 &&
  Math.hypot(a.b[0] - b.b[0], a.b[1] - b.b[1]) <= 0.025 && a.n[0] * b.n[0] + a.n[1] * b.n[1] > 0.98;

// Only narrow CAD slivers can differ. Rebuild the common polygon from
// the intersection after the two readings agree on the door locations.
function commonDoorRoom(fine, coarse) {
  const outlines = [fine.points, coarse.points];
  const graph = buildPlanarGraph(outlines.flatMap(ring =>
    ring.map((point, i) => graphLine([...point, ...ring[(i + 1) % ring.length]]))), { snapTolerance: 0.001 });
  const shared = [];
  let difference = 0;
  for (const cell of graph.faces) {
    const ring = cell.points.map(p => [p.x, p.y]);
    const at = faceInteriorPoint(ring);
    const matches = outlines.filter(outline => pip(...at, outline)).length;
    if (matches === 2) { shared.push(cell); continue; }
    if (matches === 0) continue;
    const x = ring.map(p => p[0]), y = ring.map(p => p[1]);
    if (cell.area > 0.11 || Math.min(Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)) > 0.18) return null;
    difference += cell.area;
  }
  if (!difference || difference > Math.min(0.19, fine.area * 0.03)) return null;
  const points = outlineOfCells(graph, shared);
  if (!points) return null;
  const area = Math.abs(signedPolygonArea(points));
  if (area > Math.min(fine.area, coarse.area) + 0.005 ||
      Math.abs(fine.area + coarse.area - 2 * area - difference) > 0.005) return null;
  return { ...fine, points, area };
}

export function roomFromThresholds({ boundary, thresholds }, x, y, box) {
  if (!thresholds.length) return null;
  const radius = 10;
  const nearby = ([a, b, c, d]) => Math.max(a, c) > x - radius && Math.min(a, c) < x + radius &&
    Math.max(b, d) > y - radius && Math.min(b, d) < y + radius;
  const doors = thresholds.map(({ line }) => line).filter(nearby);
  if (!doors.length) return null;
  const build = minimum => {
    const walls = boundary.filter(({ length, jamb, line }) => (jamb || length >= minimum) && nearby(line));
    if (walls.length > 2800) return null;
    const inputLines = [...walls.map(({ line }) => graphLine(line)), ...doors.map((line, i) =>
      ({ ...graphLine(line), semanticRole: 'threshold', sourceId: i }))];
    const graph = buildPlanarGraph(inputLines, { snapTolerance: 0.012 });
    const containing = graph.faces.filter(face => face.area >= 0.6 && face.area <= 160)
      .map(face => ({ face, ring: face.points.map(p => [p.x, p.y]) }))
      .filter(({ ring }) => pip(x, y, ring))
      .sort((a, b) => a.face.area - b.face.area)[0];
    if (!containing) return null;
    const { face, ring } = containing, points = simpleRing(ring);
    if (!points || !points.every(([x, y]) => x > box[0] + 0.03 && x < box[2] - 0.03 && y > box[1] + 0.03 && y < box[3] - 0.03)) return null;
    const runs = [];
    for (const id of new Set(face.sourceRecords.filter(record => record.semanticRole === 'threshold').map(record => +record.sourceId))) {
      const [x, y, a, b] = doors[id], len = Math.hypot(a - x, b - y);
      const dx = (b - y) / len, dy = -(a - x) / len;
      // The full threshold must separate the room from the other side.
      const sides = [0.2, 0.5, 0.8].map(t => {
        const at = (sign) => pip(x + (a - x) * t + sign * dx * 0.025, y + (b - y) * t + sign * dy * 0.025, points);
        return Number(at(-1)) - Number(at(1));
      });
      if (!sides[0] || !sides.every(side => side === sides[0])) continue;
      const n = [dx * sides[0], dy * sides[0]];
      if (!runs.some(run => Math.hypot(run.a[0] - x, run.a[1] - y) < 0.12 &&
          Math.hypot(run.b[0] - a, run.b[1] - b) < 0.12)) runs.push({ ty: 'd', len: Math.round(len * 1000) / 1000, a: [x, y], b: [a, b], n });
    }
    return runs.length ? { area: Math.abs(signedPolygonArea(points)), points, runs, local: walls.length,
      inputLines, faces: graph.faces.length } : null;
  };
  const fine = build(0.13), coarse = build(0.25);
  if (!fine || !coarse || Math.abs(fine.area - coarse.area) > Math.min(0.2, fine.area * 0.035)) return null;
  const touchesRing = ([x, y], ring) => ring.some(([a, b], i) => {
    const [c, d] = ring[(i + 1) % ring.length], dx = c - a, dy = d - b;
    const t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - a - dx * t, y - b - dy * t) <= 0.035;
  });
  const confirmedDoors = fine.runs.length === coarse.runs.length &&
    fine.runs.every(run => coarse.runs.filter(other => matchingDoor(run, other)).length === 1) ? fine.runs.length : 0;
  if (fine.points.every(p => touchesRing(p, coarse.points)) && coarse.points.every(p => touchesRing(p, fine.points))) {
    return { ...fine, confirmedDoors };
  }
  if (confirmedDoors < 3) return null;
  const shared = commonDoorRoom(fine, coarse);
  return shared ? { ...shared, confirmedDoors } : null;
}
