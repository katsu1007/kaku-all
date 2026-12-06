import { verifiedDimensionLines } from './dimensions.js';

// Keep the CAD coordinates and original line identity through classification.
const key = ([x, y, a, b]) => x < a || (x === a && y <= b)
  ? [x, y, a, b].join(',') : [a, b, x, y].join(',');

function doorwayParts(lines, { c, m, r }) {
  if (!c || !m || !(r >= 0.45 && r <= 1.4)) return null;
  const [cx, cy] = c, dx = m[0] - cx, dy = m[1] - cy;
  if (Math.abs(Math.hypot(dx, dy) - r) > 0.035 || Math.abs(Math.abs(dx) - Math.abs(dy)) > 0.035) return null;
  const x = Math.sign(dx), y = Math.sign(dy), reach = r + 0.09;
  const local = lines.filter(([a, b, d, e]) => Math.min(a, d) < cx + reach && Math.max(a, d) > cx - reach &&
    Math.min(b, e) < cy + reach && Math.max(b, e) > cy - reach);
  const choices = [[x, 0], [0, y]].flatMap(([u, v]) => {
    const project = ([x, y]) => [(x - cx) * u + (y - cy) * v, (y - cy) * u - (x - cx) * v];
    const ends = local.flatMap(line => {
      const a = line.slice(0, 2), b = line.slice(2, 4), pa = project(a), pb = project(b);
      return [{ point: a, p: pa, q: pb, line }, { point: b, p: pb, q: pa, line }];
    });
    const leaves = ends.filter(({ p: [along, off], q: [next, side] }) => Math.abs(along) < 0.05 &&
      Math.abs(off) < 0.06 && Math.abs(next - along) < 0.017 &&
      Math.abs(Math.abs(side - off) - r) < 0.05 && side * (y * u - x * v) > 0);
    if (!leaves.length) return [];
    const atHinge = ends.filter(({ p: [along, off], q: [next, side] }) => Math.abs(along) < 0.087 &&
      Math.abs(off) < 0.065 && next < along - 0.035 && Math.abs(off - side) < 0.012);
    const atLatch = ends.filter(({ p: [along, off], q: [next, side] }) => Math.abs(along - r) < 0.087 &&
      Math.abs(off) < 0.065 && next > along + 0.035 && Math.abs(off - side) < 0.012);
    const pairs = atHinge.flatMap(a => atLatch.filter(b => Math.abs(a.p[1] - b.p[1]) < 0.012)
      .map(b => ({ threshold: [...a.point, ...b.point], jambs: [a.line, b.line] })));
    return pairs.length ? [{ leaves, pairs }] : [];
  });
  return choices.length === 1 ? choices[0] : null;
}

export function classifyRoomLines(lines, texts, doors = []) {
  const dimensions = new Set(verifiedDimensionLines(lines, texts).map(key));
  const walls = lines.filter(line => !dimensions.has(key(line)));
  const leaves = new Set(), jambs = new Set(), thresholds = new Map();
  for (const door of doors) {
    const parts = doorwayParts(walls, door);
    if (!parts) continue;
    for (const { line } of parts.leaves) leaves.add(line);
    for (const pair of parts.pairs) {
      thresholds.set(key(pair.threshold), { line: pair.threshold, door });
      for (const line of pair.jambs) jambs.add(line);
    }
  }
  // A leaf is excluded only when both jambs agree on the closed position.
  const boundary = walls.filter(line => !leaves.has(line) || jambs.has(line))
    .map(line => ({ line, length: Math.hypot(line[2] - line[0], line[3] - line[1]), jamb: jambs.has(line) }));
  return { boundary, thresholds: [...thresholds.values()], dimensions: lines.length - walls.length };
}
