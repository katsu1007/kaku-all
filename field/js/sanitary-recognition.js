import { buildPlanarGraph } from '../original/planar-geometry.js';

const median = (a, b) => (a + b) / 2;
const between = (x, lo, hi) => x >= lo && x <= hi;
const size = ([a, b, c, d]) => (c - a) * (d - b);
const areaOverlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
  Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const overlaps = (a, b) => a?.length === 4 && b?.length === 4 &&
  areaOverlap(a, b) > Math.min(size(a), size(b)) * .55;
const canReplace = (previous, next) => !previous.edited && !previous.added &&
  (next.t === 'washCounter' || next.t === 'washBasin') && ['counter', 'sink', 'unknown'].includes(previous.t);

function axisRuns(lines, axis) {
  const perpendicular = 1 - axis, rows = new Map();
  for (const line of lines) {
    if (Math.abs(line[perpendicular] - line[perpendicular + 2]) > .003) continue;
    const from = Math.min(line[axis], line[axis + 2]), to = Math.max(line[axis], line[axis + 2]);
    if (to - from < .014) continue;
    const at = Math.round(median(line[perpendicular], line[perpendicular + 2]) * 1000) / 1000;
    if (!rows.has(at)) rows.set(at, []);
    rows.get(at).push({ at, from, to });
  }
  const merged = [];
  for (const pieces of rows.values()) {
    let active = null;
    for (const run of pieces.sort((a, b) => a.from - b.from || a.to - b.to)) {
      if (active && run.from <= active.to + .004) active.to = Math.max(active.to, run.to);
      else { active = { ...run }; merged.push(active); }
    }
  }
  return merged;
}

const extent = (run, low, high) => Math.max(0, Math.min(run.to, high) - Math.max(run.from, low));
function localBox(axis, left, bottom, right, top) {
  return axis === 0 ? [left, bottom, right, top] : [bottom, left, top, right];
}

function rectangularBowls(across, depth) {
  const found = [];
  for (const inner of across) {
    if (!between(inner.to - inner.from, .385, .485)) continue;
    const back = across.filter(run => between(run.to - run.from, .47, .61) &&
      Math.abs(median(run.from, run.to) - median(inner.from, inner.to)) < .018 &&
      between(Math.abs(run.at - inner.at), .22, .40));
    if (back.length !== 1) continue;
    const [edge] = back, sign = Math.sign(inner.at - edge.at);
    const front = edge.at + sign * .425, lower = Math.min(edge.at, front), upper = Math.max(edge.at, front);
    if (![edge.from, edge.to].every(end => depth.some(run => Math.abs(run.at - end) < .008 &&
      extent(run, lower, upper) >= .31))) continue;
    const nested = across.some(run => between(run.to - run.from, .46, .55) &&
      Math.abs(median(run.from, run.to) - median(edge.from, edge.to)) <= .022 &&
      between((front - run.at) * sign, -.025, .07));
    if (!nested) continue;
    found.push({ left: edge.from, right: edge.to, lower, upper, front, sign });
  }
  return found.sort((a, b) => a.left - b.left).filter((a, i, all) =>
    !all.slice(0, i).some(b => Math.abs(a.left - b.left) < .06 && Math.abs(a.front - b.front) < .06));
}

function connectedCounters(bowls, across, axis) {
  const counters = [];
  const links = bowls.map(a => bowls.filter(b => a !== b && between(b.left - a.right, .07, .65) &&
    Math.abs(a.front - b.front) < .025 && a.sign === b.sign &&
    Math.abs(a.right - a.left - (b.right - b.left)) < .075 &&
    across.some(run => Math.abs(run.at - median(a.front, b.front)) < .047 &&
      run.from <= a.right + .018 && run.to >= b.left - .018 &&
      run.from >= a.left - .2 && run.to <= b.right + .2)));
  const incoming = new Set(links.filter(group => group.length === 1).flat());
  for (const [i, first] of bowls.entries()) {
    if (incoming.has(first) || links[i].length !== 1) continue;
    const group = [first];
    while (links[bowls.indexOf(group.at(-1))].length === 1) {
      const [next] = links[bowls.indexOf(group.at(-1))];
      if (links.filter(row => row.includes(next)).length !== 1) break;
      group.push(next);
    }
    if (group.length < 2) continue;
    counters.push({ t: 'washCounter', bowls: group.length,
      b: localBox(axis, first.left, Math.min(...group.map(b => b.lower)), group.at(-1).right, Math.max(...group.map(b => b.upper))) });
  }
  return counters;
}

function roundedBasins(across, depth, axis, lines) {
  const found = [];
  for (const rim of across) {
    if (!between(rim.to - rim.from, .41, .48)) continue;
    const mid = median(rim.from, rim.to);
    for (const sign of [-1, 1]) {
      const inner = across.filter(run => between(sign * (run.at - rim.at), .011, .020) &&
        Math.abs(median(run.from, run.to) - mid) < .009 &&
        between(rim.to - rim.from - (run.to - run.from), .025, .060));
      if (inner.length !== 1) continue;
      const back = { at: rim.at - sign * .015, from: rim.from - .025, to: rim.to + .025 };
      if (!across.some(run => Math.abs(run.at - back.at) < .005 && extent(run, back.from, back.to) >= .46)) continue;
      if (![back.from, back.to].every(edge => depth.some(run => Math.abs(run.at - edge) < .007 &&
        extent(run, Math.min(back.at, back.at + sign * .235), Math.max(back.at, back.at + sign * .235)) > .20))) continue;
      const arcs = [0, 0];
      for (const line of lines) {
        const span = Math.abs(line[axis] - line[axis + 2]);
        const side = 1 - axis, rise = Math.abs(line[side] - line[side + 2]);
        if (span < .002 || rise < .002 || Math.hypot(span, rise) > .10) continue;
        const x = median(line[axis], line[axis + 2]), y = sign * (median(line[side], line[side + 2]) - back.at);
        if (between(x, back.from - .006, back.to + .006) && between(y, .25, .46)) arcs[Number(x > mid)]++;
      }
      if (arcs.some(count => count < 8)) continue;
      const front = back.at + sign * .46;
      found.push({ t: 'washBasin', b: localBox(axis, back.from, Math.min(back.at, front), back.to, Math.max(back.at, front)) });
    }
  }
  return found;
}

function slopSinks(across, axis, lines) {
  const found = [];
  for (const back of across) {
    if (!between(back.to - back.from, .52, .64)) continue;
    const mid = median(back.from, back.to);
    const lips = across.filter(run => between(run.to - run.from, .26, .39) &&
      Math.abs(median(run.from, run.to) - mid) < .012 && between(Math.abs(run.at - back.at), .36, .50));
    if (!lips.length) continue;
    const lr = new Set(lips.map(run => Math.sign(run.at - back.at)));
    if (lr.size !== 1) continue;
    const [sign] = lr, front = back.at + sign * .48;
    const bounds = localBox(axis, back.from - .01, Math.min(back.at, front), back.to + .01, Math.max(back.at, front));
    const inside = (x, y) => between(x, bounds[0], bounds[2]) && between(y, bounds[1], bounds[3]);
    const local = lines.filter(([a, b, c, d]) => inside(a, b) && inside(c, d));
    if (local.length < 35 || local.length > 500) continue;
    const graph = buildPlanarGraph(local.map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 })), { snapTolerance: .003 });
    const drain = graph.faces.some(({ area, points }) => {
      if (!between(area, .004, .012) || points.length < 13) return false;
      const width = points.map(p => axis === 0 ? p.x : p.y), height = points.map(p => axis === 0 ? p.y : p.x);
      const a = Math.min(...width), b = Math.max(...width), c = Math.min(...height), d = Math.max(...height);
      const diameter = b - a;
      return between(diameter, .07, .13) && Math.abs(d - c - diameter) < .014 &&
        Math.abs(median(a, b) - mid) < .022 && between(sign * (median(c, d) - back.at), .15, .31);
    });
    if (drain) found.push({ t: 'slop', b: bounds });
  }
  return found;
}

export function recognizeSanitaryFixtures(plan, sheets = [], texts = [], existing = []) {
  if (!plan?.segs?.length || !sheets.length) return [];
  const labels = texts.filter(({ t }) => /^(?:男子|女子|男性|女性|共用)?(?:トイレ|便所)$/.test(String(t ?? '').normalize('NFKC').replace(/\s/g, '')));
  if (!labels.length) return [];
  const source = [...plan.segs, ...(plan.dsegs || [])];
  const found = [];
  for (const sheet of sheets) {
    const [l, b, r, t] = sheet.box;
    if (sheet.kind === 'table' || !labels.some(label => between(label.x, l, r) && between(label.y, b - .18, t + .18))) continue;
    const lines = source.filter(([a, b1, c, d]) => [a, c].every(x => between(x, l, r)) && [b1, d].every(y => between(y, b, t)));
    if (lines.length > 45000) continue;
    for (const axis of [0, 1]) {
      const across = axisRuns(lines, axis), depth = axisRuns(lines, 1 - axis);
      found.push(...connectedCounters(rectangularBowls(across, depth), across, axis));
      found.push(...roundedBasins(across, depth, axis, lines), ...slopSinks(across, axis, lines));
    }
  }
  return found.filter((fixture, i) => !found.slice(0, i).some(other => overlaps(other.b, fixture.b)) &&
    !existing.some(other => overlaps(other.b, fixture.b) && !canReplace(other, fixture)))
    .map(fixture => ({ ...fixture, source: 'sanitary-geometry' }));
}

export function recoverSanitaryFixtures(plan, sheets, texts, existing = []) {
  const found = recognizeSanitaryFixtures(plan, sheets, texts, existing);
  if (!found.length) return existing;
  const kept = existing.filter(previous => !found.some(fixture =>
    canReplace(previous, fixture) && overlaps(previous.b, fixture.b)));
  return [...kept, ...found];
}
