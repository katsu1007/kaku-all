import { verifiedDimensionLines } from './dimensions.js';

export const wallLineKey = ([x, y, a, b]) => x < a || (x === a && y <= b)
  ? [x, y, a, b].join(',') : [a, b, x, y].join(',');
const mm = value => Math.round(value * 1000) / 1000;

function parallelTracks({ a: [x, y], b: [a, b] }, lines) {
  const width = Math.hypot(a - x, b - y);
  if (width < 0.15) return { length: width, tracks: [] };
  const ux = (a - x) / width, uy = (b - y) / width;
  const tracks = [];
  for (const [x1, y1, x2, y2] of lines) {
    const dx = x2 - x1, dy = y2 - y1, length = Math.hypot(dx, dy);
    if (length < 0.1 || Math.abs(dx * uy - dy * ux) > length * 0.095) continue;
    const p = (x1 - x) * ux + (y1 - y) * uy, q = (x2 - x) * ux + (y2 - y) * uy;
    const start = Math.min(p, q), end = Math.max(p, q);
    if (start > width + 0.4 || end < -0.4) continue;
    const d1 = (y1 - y) * ux - (x1 - x) * uy, d2 = (y2 - y) * ux - (x2 - x) * uy;
    if (Math.min(Math.abs(d1), Math.abs(d2)) > 0.37 || Math.abs(d1 - d2) > 0.05) continue;
    const at = (d1 + d2) / 2;
    if (Math.abs(at) > 0.37) continue;
    const existing = tracks.find(track => Math.abs(track.at - at) < 0.01);
    if (existing) existing.intervals.push([start, end]);
    else tracks.push({ at, intervals: [[start, end]] });
  }
  for (const track of tracks) {
    track.intervals.sort((a, b) => a[0] - b[0]);
    const spans = [];
    for (const span of track.intervals) {
      const previous = spans.at(-1);
      if (previous && span[0] <= previous[1] + 0.028) previous[1] = Math.max(previous[1], span[1]);
      else spans.push(span);
    }
    track.intervals = spans;
  }
  return { length: width, tracks };
}

function openingType(run, lines) {
  const { length, tracks } = parallelTracks(run, lines);
  if (length < 0.15) return 'unresolved';
  const edge = Math.min(0.16, length * 0.14);
  const continuous = tracks.filter(track => track.intervals.some(([a, b]) => a <= edge && b >= length - edge));
  const paired = (list, reachesBoundary) => list.some((t, i) => list.slice(i + 1).some(u => {
    const separation = Math.abs(t.at - u.at);
    return separation >= 0.018 && separation <= 0.32 &&
      Math.min(Math.abs(t.at), Math.abs(u.at)) <= reachesBoundary;
  }));
  if (paired(continuous, 0.33)) return 'bounded';
  // A real gap needs two wall outlines on both sides. Mid-span lines and
  // short returns near furniture are insufficient evidence for a deduction.
  const bank = Math.min(0.12, length * 0.22);
  const ends = tracks.filter(({ intervals }) => intervals.some(([a, b]) =>
    a <= -0.25 && b >= -0.15 && b <= bank) && intervals.some(([a, b]) =>
    a >= length - bank && a <= length + 0.15 && b >= length + 0.25) &&
    !intervals.some(([a, b]) => Math.min(length - bank, b) - Math.max(bank, a) > 0.08));
  return paired(ends, 0.12) && !continuous.some(track => Math.abs(track.at) <= 0.12) ? 'gap' : 'unresolved';
}

function sameDoorTracks(runs, doors) {
  const byDoor = new Map();
  for (const [i, run] of runs.entries()) {
    if (run.ty !== 'd' || run.recovered || !run.a || !run.b) continue;
    const [x, y] = run.a, dx = run.b[0] - x, dy = run.b[1] - y, length = Math.hypot(dx, dy);
    if (length < 0.2) continue;
    const axis = Math.abs(dx) >= Math.abs(dy) ? 0 : 1, side = 1 - axis;
    if (Math.abs(run.b[side] - run.a[side]) > length * 0.1) continue;
    const options = doors.flatMap(door => {
      const { c, m, r } = door;
      if (!c || !m || !(r >= 0.45 && r <= 1.4) || Math.abs(Math.hypot(m[0] - c[0], m[1] - c[1]) - r) > 0.04 ||
          Math.abs(Math.abs(m[0] - c[0]) - Math.abs(m[1] - c[1])) > 0.05 ||
          Math.max(Math.abs(run.a[side] - c[side]), Math.abs(run.b[side] - c[side])) > 0.15) return [];
      const sign = Math.sign(m[axis] - c[axis]);
      const ends = [run.a, run.b].map(p => (p[axis] - c[axis]) * sign).sort((a, b) => a - b);
      const lo = Math.max(0, ends[0]), hi = Math.min(r, ends[1]);
      return hi - lo >= length * 0.82 ? [{ door, lo, hi }] : [];
    });
    if (options.length !== 1) continue;
    const { door, lo, hi } = options[0];
    const matched = byDoor.get(door) || [];
    matched.push({ i, lo, hi });
    byDoor.set(door, matched);
  }
  const adjusted = new Map();
  for (const [door, parts] of byDoor) {
    if (parts.length < 2) continue;
    parts.sort((a, b) => a.lo - b.lo);
    let covered = 0, end = 0;
    for (const { lo, hi } of parts) { covered += Math.max(0, hi - Math.max(lo, end)); end = Math.max(end, hi); }
    if (covered < door.r * 0.78) continue;
    adjusted.set(parts[0].i, mm(door.r));
    for (const { i } of parts.slice(1)) adjusted.set(i, 0);
  }
  return adjusted;
}

export function verifyWallOpenings(runs, segments, texts, doors) {
  const unknown = [], backed = [];
  const gaps = runs.filter(run => run.ty === 'g' && run.a && run.b);
  const local = gaps.length ? segments.filter(([x, y, a, b]) => gaps.some(run => {
    const [u, v] = run.a, [s, t] = run.b;
    return Math.max(x, a) >= Math.min(u, s) - 0.6 && Math.min(x, a) <= Math.max(u, s) + 0.6 &&
      Math.max(y, b) >= Math.min(v, t) - 0.6 && Math.min(y, b) <= Math.max(v, t) + 0.6;
  })) : [];
  const dimensions = new Set(verifiedDimensionLines(local, texts).map(wallLineKey));
  const lines = local.filter(line => !dimensions.has(wallLineKey(line)));
  const adjusted = sameDoorTracks(runs, doors);
  const accepted = runs.flatMap((run, i) => {
    const len = adjusted.get(i) ?? run.len;
    if (!(len > 0)) return [];
    if (run.ty !== 'g' || !run.a || !run.b) return [{ ty: run.ty, len, faceId: run.faceId }];
    const type = openingType(run, lines);
    if (type === 'gap') return [{ ty: 'g', len, faceId: run.faceId }];
    (type === 'bounded' ? backed : unknown).push(len);
    return [];
  });
  return {
    openRuns: accepted.map(({ ty, len }) => ({ ty, len })), accepted,
    review: { backed: backed.length, backedWidth: mm(backed.reduce((a, b) => a + b, 0)),
      unresolved: unknown.length, unresolvedWidth: mm(unknown.reduce((a, b) => a + b, 0)),
      joinedDoors: [...adjusted.values()].filter(len => !len).length }
  };
}

// A CAD export can contain coincident copies or a full line and its shorter
// component strokes. Count the union along each wall face exactly once.
export function measuredWallLength(lines) {
  const tracks = [];
  for (const [x, y, a, b] of lines) {
    const length = Math.hypot(a - x, b - y);
    if (!(length > 0)) continue;
    const track = tracks.find(t => Math.abs((x - t.x) * t.uy - (y - t.y) * t.ux) <= 0.001 &&
      Math.abs((a - t.x) * t.uy - (b - t.y) * t.ux) <= 0.001 &&
      Math.abs((a - x) * t.uy - (b - y) * t.ux) <= length * 0.001);
    if (!track) {
      tracks.push({ x, y, ux: (a - x) / length, uy: (b - y) / length, spans: [[0, length]] });
      continue;
    }
    const project = (px, py) => (px - track.x) * track.ux + (py - track.y) * track.uy;
    track.spans.push([project(x, y), project(a, b)].sort((p, q) => p - q));
  }
  return tracks.reduce((sum, { spans }) => {
    let end = -Infinity;
    for (const [a, b] of spans.sort((p, q) => p[0] - q[0])) {
      sum += Math.max(0, b - Math.max(end, a));
      end = Math.max(end, b);
    }
    return sum;
  }, 0);
}
