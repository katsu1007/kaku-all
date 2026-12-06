import { buildPlanarGraph, signedPolygonArea } from '../../original/planar-geometry.js';
import { faceInteriorPoint } from '../drawing.js';
import { pip } from '../lighting.js';
import { outlineOfCells, simpleRing } from './room-boundaries.js';

const bounds = points => {
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const contains = (box, x, y, pad = 0) => x >= box[0] - pad && x <= box[2] + pad &&
  y >= box[1] - pad && y <= box[3] + pad;
const intersects = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const inside = (point, poly) => pip(...point, poly);
const edges = poly => poly.map(([x1, y1], i) => {
  const [x2, y2] = poly[(i + 1) % poly.length];
  return { x1, y1, x2, y2 };
});
const eps = 0.008;

function edgeCoverage(lines, axis, start, end, position, tolerance = eps) {
  const side = 1 - axis;
  const spans = lines.flatMap(line => {
    if (Math.abs(line[side] - position) > tolerance || Math.abs(line[side + 2] - position) > tolerance ||
        Math.abs(line[side] - line[side + 2]) > eps) return [];
    const lo = Math.max(start, Math.min(line[axis], line[axis + 2]));
    const hi = Math.min(end, Math.max(line[axis], line[axis + 2]));
    return hi > lo ? [[lo, hi]] : [];
  }).sort((a, b) => a[0] - b[0]);
  let last = start, covered = 0;
  for (const [lo, hi] of spans) {
    covered += Math.max(0, hi - Math.max(last, lo));
    last = Math.max(last, hi);
  }
  return covered / (end - start);
}

function boundaryBox(box, lines) {
  const positions = box.map((at, i) => {
    const side = i % 2, axis = 1 - side;
    const start = box[axis], end = box[axis + 2];
    const coverage = position => edgeCoverage(lines, axis, start, end, position);
    const existing = coverage(at);
    if (existing >= 0.72) return at;
    const near = edgeCoverage(lines, axis, start, end, at, 0.055);
    if (near >= 0.72 && i % 2 === 1) return at;
    const candidates = [...new Set(lines.filter(line => Math.abs(line[side] - line[side + 2]) <= eps &&
      Math.abs(line[side] - at) <= 0.32 && (i < 2 ? line[side] < at : line[side] > at))
      .map(line => line[side]))]
      .map(position => ({ position, support: coverage(position) }))
      .filter(candidate => candidate.support >= 0.72 && candidate.support >= existing + 0.09)
      .sort((a, b) => Math.abs(a.position - at) - Math.abs(b.position - at));
    return candidates[0]?.position ?? (existing >= 0.52 || near >= 0.65 ? at : null);
  });
  return positions.every(Number.isFinite) ? positions : null;
}

// Remove a rectangular corner only where the inset path and both of its
// connections to the envelope are drawn, and the outer corner is open.
function insetCorner(box, index, lines) {
  const x = box[index === 0 || index === 3 ? 0 : 2], y = box[index < 2 ? 1 : 3];
  const dx = index === 0 || index === 3 ? 1 : -1, dy = index < 2 ? 1 : -1;
  const local = lines.filter(line => line.every((value, i) => Math.abs(value - (i % 2 ? y : x)) <= 1.5));
  const coverage = (axis, a, b, at) => edgeCoverage(lines, axis, Math.min(a, b), Math.max(a, b), at);
  const candidates = [];
  for (const [a, b, c, d] of local) {
    const h = (b + d) / 2;
    if (Math.abs(b - d) > eps || (h - y) * dy < 0.11 || (h - y) * dy > 0.9) continue;
    if (Math.min(Math.abs(a - x), Math.abs(c - x)) > eps) continue;
    const v = Math.abs(a - x) <= eps ? c : a;
    if ((v - x) * dx < 0.11 || (v - x) * dx > 0.9) continue;
    if (coverage(1, y, h, v) < 0.92 || coverage(0, v, v + dx * 0.18, y) < 0.88 ||
        coverage(1, h, h + dy * 0.18, x) < 0.88 ||
        coverage(0, x + dx * 0.045, v - dx * 0.045, y) > 0.38 ||
        coverage(1, y + dy * 0.045, h - dy * 0.045, x) > 0.38) continue;
    if (!candidates.some(([ex, ey]) => Math.hypot(ex - v, ey - h) <= eps * 2)) candidates.push([v, h]);
  }
  if (candidates.length !== 1) return [[x, y]];
  const [[v, h]] = candidates, route = [[x, h], [v, h], [v, y]];
  return index % 2 ? route.reverse() : route;
}

function crossedBox(positive, negative, label, exclusion) {
  const a = bounds([positive.slice(0, 2), positive.slice(2, 4)]);
  const b = bounds([negative.slice(0, 2), negative.slice(2, 4)]);
  const w = Math.max(a[2], b[2]) - Math.min(a[0], b[0]);
  const h = Math.max(a[3], b[3]) - Math.min(a[1], b[1]);
  if (a.some((number, i) => Math.abs(number - b[i]) > Math.min(1.0, (i % 2 ? h : w) * 0.2))) return null;
  const box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  const [x, y, c, d] = positive, [e, f, g, k] = negative;
  const cross = (u, v, q, r) => u * r - v * q;
  const divisor = cross(c - x, d - y, g - e, k - f);
  const t = cross(e - x, f - y, g - e, k - f) / divisor;
  const u = cross(e - x, f - y, c - x, d - y) / divisor;
  return t >= 0.2 && t <= 0.8 && u >= 0.2 && u <= 0.8 &&
    contains(box, label.x, label.y, -0.15) && contains(box, exclusion.x, exclusion.y, -0.15) ? box : null;
}

export function curtainZones(lines, detailLines, texts, sheets = []) {
  const normalized = texts.map(text => ({ ...text, label: String(text.t ?? '').normalize('NFKC').replace(/\s/g, '') }));
  const exclusions = normalized.filter(text => /^(?:施工|工事)対象外$/.test(text.label));
  if (!exclusions.length) return [];
  const labels = normalized.filter(text => /^ビニ(?:ー)?ルカーテン内(?:部)?$/.test(text.label));
  const seen = new Set(), zones = [];
  const original = [...lines, ...detailLines];
  const diagonal = original.filter(([x, y, a, b]) => {
    if (Math.min(Math.abs(x - a), Math.abs(y - b)) < 0.9 || Math.hypot(x - a, y - b) > 35) return false;
    const key = (x < a ? [x, y, a, b] : [a, b, x, y]).join(',');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  for (const exclusion of exclusions) {
    const nearby = labels.filter(label => Math.hypot(label.x - exclusion.x, label.y - exclusion.y) <= 1.1);
    if (nearby.length !== 1) continue;
    const [label] = nearby;
    const local = diagonal.filter(line => contains(bounds([line.slice(0, 2), line.slice(2, 4)]), exclusion.x, exclusion.y));
    const goesUp = line => (line[2] - line[0]) * (line[3] - line[1]) > 0;
    const positive = local.filter(goesUp), negative = local.filter(line => !goesUp(line));
    if (positive.length * negative.length > 120) continue;
    const matches = new Map();
    for (const a of positive) for (const b of negative) {
      const box = crossedBox(a, b, label, exclusion);
      if (!box) continue;
      const segmentBox = [box[0] - 0.34, box[1] - 0.34, box[2] + 0.34, box[3] + 0.34];
      const support = original.filter(line => intersects(segmentBox, bounds([line.slice(0, 2), line.slice(2, 4)])));
      const boundary = boundaryBox(box, support);
      if (!boundary) continue;
      const matching = sheets.filter(sheet => sheet.kind !== 'table' &&
        contains(sheet.box, boundary[0], boundary[1]) && contains(sheet.box, boundary[2], boundary[3]));
      if (sheets.length && matching.length !== 1) continue;
      if (!matches.has(boundary.join(','))) matches.set(boundary.join(','), { boundary, support });
    }
    if (matches.size !== 1) continue;
    const [{ boundary, support }] = matches.values();
    const poly = [0, 1, 2, 3].flatMap(index => insetCorner(boundary, index, support));
    if (zones.some(zone => intersects(zone.box, boundary)) || !inside([label.x, label.y], poly) ||
        !inside([exclusion.x, exclusion.y], poly)) continue;
    zones.push({ box: boundary, poly, area: Math.abs(signedPolygonArea(poly)) });
  }
  return zones.sort((a, b) => b.box[3] - a.box[3] || a.box[0] - b.box[0]);
}

function clipFace(face, zones) {
  const poly = face.poly, box = bounds(poly);
  const nearby = zones.filter(zone => intersects(box, zone.box));
  if (!nearby.length) return face;
  const inCurtain = p => nearby.some(zone => inside(p, zone.poly));
  const graph = buildPlanarGraph([...edges(poly), ...nearby.flatMap(zone => edges(zone.poly))], { snapTolerance: 0.001 });
  const pointOf = cell => faceInteriorPoint(cell.points.map(({ x, y }) => [x, y]));
  const present = graph.faces.filter(cell => cell.points.every(({ x, y }) => contains(box, x, y, 0.002)) &&
    inside(pointOf(cell), poly));
  const kept = present.filter(cell => !inCurtain(pointOf(cell)));
  const removed = present.filter(cell => !kept.includes(cell)).reduce((sum, cell) => sum + cell.area, 0);
  const originalArea = Math.abs(signedPolygonArea(poly));
  if (removed < Math.min(0.2, originalArea * 0.08)) return face;
  if (Math.abs(present.reduce((sum, cell) => sum + cell.area, 0) - originalArea) > 0.035) {
    return { ...face, curtainOverlap: true };
  }
  if (removed >= originalArea - 0.015) return { ...face, curtainCovered: true };
  const outline = outlineOfCells(graph, kept) ||
    (kept.length === 1 ? simpleRing(kept[0].points.map(({ x, y }) => [x, y])) : null);
  if (!outline || Math.abs(Math.abs(signedPolygonArea(outline)) + removed - originalArea) > 0.035) {
    return { ...face, curtainOverlap: true };
  }
  // Keep original room edges, excluding the new curtain edge from wall area.
  const original = edges(poly);
  const perim = edges(outline).reduce((sum, { x1, y1, x2, y2 }) => {
    const dx = x2 - x1, dy = y2 - y1, length = Math.hypot(dx, dy);
    if (!length) return sum;
    const onOriginal = original.some(segment => {
      const on = (x, y) => Math.abs((x - x1) * dy - (y - y1) * dx) <= length * 0.002;
      const t = (x, y) => ((x - x1) * dx + (y - y1) * dy) / (length * length);
      if (!on(segment.x1, segment.y1) || !on(segment.x2, segment.y2)) return false;
      const a = t(segment.x1, segment.y1), b = t(segment.x2, segment.y2);
      return Math.min(a, b) <= 0.002 && Math.max(a, b) >= 0.998;
    });
    return sum + (onOriginal ? length : 0);
  }, 0);
  const [cx, cy] = faceInteriorPoint(outline);
  return { ...face, poly: outline, area: Math.abs(signedPolygonArea(outline)), peri: face.floorOnly ? 0 : perim,
    areaFromOutline: true, cx, cy, curtainCut: true };
}

export function separateCurtainFaces(plan, zones, protectedIds = new Set(), reserved = []) {
  if (!zones.length || plan.faces.some(face => face.curtainZone)) return plan;
  let id = Math.max(-1, ...[...plan.faces, ...reserved].map(face => face.i));
  let no = Math.max(0, ...plan.faces.map(face => Number(face.no) || 0));
  const faces = plan.faces.map(face => protectedIds.has(face.i) || face.hand || face.officeFrame ||
    !(face.poly?.length >= 3) || face.area > 260 ? face : clipFace(face, zones));
  for (const { poly, area } of zones) {
    const [cx, cy] = faceInteriorPoint(poly);
    faces.push({ i: ++id, no: ++no, cx, cy, poly, area, ch: 0, peri: 0,
      name: 'ビニルカーテン内', curtainZone: true });
  }
  return { ...plan, faces };
}
