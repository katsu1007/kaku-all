import { buildPlanarGraph, signedPolygonArea } from '../../original/planar-geometry.js';
import { pip } from '../lighting.js';
import { faceInteriorPoint } from '../drawing.js';
import { roomRegistrationSheet } from '../takeoff-assist.js';
import { outlineOfCells, simpleRing } from './room-boundaries.js';

const equipmentNames = { counter: '洗面台下', washCounter: '洗面台下', washBasin: '洗面台下', sink: '洗面台下', slop: 'SK下' };
const round = n => Math.round(n * 1000) / 1000;
const graphLine = ([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 });

function edgeCoverage(lines, axis, at, start, end, tolerance) {
  const spans = [];
  for (const line of lines) {
    const side = 1 - axis;
    if (Math.abs(line[side] - at) > tolerance || Math.abs(line[2 + side] - at) > tolerance) continue;
    const lo = Math.max(start, Math.min(line[axis], line[2 + axis]));
    const hi = Math.min(end, Math.max(line[axis], line[2 + axis]));
    if (hi > lo) spans.push([lo, hi]);
  }
  let last = start, sum = 0;
  spans.sort((a, b) => a[0] - b[0]);
  for (const [a, b] of spans) {
    sum += Math.max(0, b - Math.max(last, a));
    last = Math.max(last, b);
  }
  return sum / (end - start);
}

function basinShape(lines, [left, bottom, right, top], margin = 0.018) {
  const inside = (x, y) => x > left + margin && x < right - margin && y > bottom + margin && y < top - margin;
  const inner = lines.filter(([x, y, a, b]) => inside(x, y) && inside(a, b));
  if (inner.length > 350) return '';
  for (const face of buildPlanarGraph(inner.map(graphLine), { snapTolerance: 0.004 }).faces) {
    if (face.area < 0.065 || face.area > 0.33) continue;
    const xs = face.points.map(p => p.x), ys = face.points.map(p => p.y);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    const fill = face.area / (w * h);
    if (Math.min(w, h) >= 0.2 && Math.max(w, h) <= 0.68 && fill >= 0.76) {
      return fill < 0.84 && Math.abs(w - h) < 0.035 ? 'round' : 'basin';
    }
  }
  return '';
}

const rectangle = ([left, bottom, right, top]) => [[left, bottom], [right, bottom], [right, top], [left, top]];
const boundsOf = poly => {
  const xs = poly.map(([x]) => x), ys = poly.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const meets = ([a, b, c, d], [x, y, u, v]) => a < u && c > x && b < v && d > y;
const outline = poly => poly.map((point, i) => graphLine([...point, ...poly[(i + 1) % poly.length]]));
const toiletLabel = ({ t }) => /^(?:(?:女子|男子|女性|男性|共用))?(?:トイレ|便所|手洗い?)$/
  .test(String(t ?? '').normalize('NFKC').replace(/\s/g, ''));

// Check the interior as well as the centre. A counter that already covers
// selectable floor must not add a second quantity.
function overlapsFloor([left, bottom, right, top], faces) {
  const sample = (a, b) => {
    const pad = Math.min(0.004, (b - a) / 10), n = Math.ceil((b - a) / 0.02);
    return Array.from({ length: n + 1 }, (_, i) => a + pad + (b - a - 2 * pad) * i / n);
  };
  const xs = sample(left, right), ys = sample(bottom, top);
  return faces.some(face => meets([left, bottom, right, top], boundsOf(face.poly)) &&
    xs.some(x => ys.some(y => pip(x, y, face.poly))));
}

function equipmentRecesses(plan, faces, sheets, texts) {
  const normalized = texts.map(text => ({ ...text, label: String(text.t ?? '').normalize('NFKC').replace(/\s/g, '') }));
  const labels = texts.filter(toiletLabel);
  if (!labels.length) return [];
  const closets = normalized.filter(({ label }) => /^(?:清掃|掃除)(?:用)?(?:道具|用具)(?:入れ|収納|庫)$/.test(label));
  const lines = [...plan.segs, ...(plan.dsegs || [])], candidates = [];
  for (const face of faces) {
    const doors = (face.recoveredOpen || []).filter(run => run.ty === 'd');
    if (face.hand || face.floorOnly || face.officeFrame || face.area < 1 || face.area > 45) continue;
    const verifiedRoom = doors.length >= 2 && face.area >= 3;
    const box = boundsOf(face.poly), scope = roomRegistrationSheet(face, sheets);
    if (sheets.length && !scope) continue;
    // Room names can be printed just above the wall, or on the title band
    // immediately above the view on a sheet with multiple renovation plans.
    const identified = labels.some(({ x, y }) => (
      verifiedRoom ? (x > box[0] - .25 && x < box[2] + .25 && y > box[1] - .8 && y < box[3] + 1.6) :
      pip(x, y, face.poly) || (face.area <= 3.25 && x > box[0] - 1.2 && x < box[2] + 1.2 &&
      y > box[1] - 1.35 && y < box[3] + 1.35)
    ) && (!scope || (x >= scope.box[0] - .12 && x <= scope.box[2] + .12 &&
      y > scope.box[1] - .16 && y < scope.box[3] + .18)));
    if (!identified) continue;
    const reach = verifiedRoom ? .78 : 1.04;
    const local = lines.filter(([x, y, a, b]) => Math.max(x, a) >= box[0] - .80 &&
      Math.min(x, a) <= box[2] + .80 && Math.max(y, b) >= box[1] - .80 && Math.min(y, b) <= box[3] + .80);
    for (const axis of [0, 1]) for (const sign of [1, -1]) {
      const toLocal = p => [p[axis], sign * p[1 - axis]];
      const toWorld = ([x, y]) => axis === 0 ? [x, y * sign] : [y * sign, x];
      const outline = face.poly.map(toLocal);
      const frontLines = outline.map((p, i) => [...p, ...outline[(i + 1) % outline.length]]);
      const [left, floorEdge, right] = boundsOf(outline);
      const thresholds = doors.flatMap(run => run.a?.length === 2 && run.b?.length === 2
        ? [[...toLocal(run.a), ...toLocal(run.b)]] : []);
      const strip = local.map(line => [...toLocal(line.slice(0, 2)), ...toLocal(line.slice(2, 4))])
        .filter(([, y, , b]) => Math.max(y, b) >= floorEdge - reach && Math.min(y, b) <= floorEdge + reach);
      const horizontal = strip.filter(([x, y, a, b]) => Math.abs(y - b) <= .006 &&
        Math.min(a, x) < right && Math.max(a, x) > left);
      const backs = [...new Set([floorEdge, ...horizontal.filter(([x, y, a]) =>
        y < floorEdge - .023 && y >= floorEdge - reach && Math.abs(x - a) >= .45).map(([, y]) => y)])];
      if (backs.length > 24) continue;
      for (const back of backs) {
        const returns = [...new Set(strip.filter(([x, y, a, b]) => Math.abs(x - a) <= .005 &&
          x >= left - .045 && x <= right + .045 && Math.min(y, b) <= back + .038 && Math.max(y, b) >= back + .20)
          .map(([x]) => x))].sort((a, b) => a - b);
        const fronts = [...new Set([...horizontal, ...thresholds].filter(([x, y, a, b]) => Math.abs(y - b) <= .006 &&
          y - back >= .20 && y - back <= reach && Math.abs(x - a) >= .10).map(([, y]) => y))];
        if (returns.length > 55 || fronts.length > 80) continue;
        for (const lo of returns) for (const hi of returns) {
          const width = hi - lo;
          if (width < (verifiedRoom ? .52 : .40) || width > 2.25 || edgeCoverage(strip, 0, back, lo, hi, .016) < .85) continue;
          for (const front of fronts) {
            const depth = front - back;
            if (edgeCoverage(frontLines, 0, front, lo, hi, .055) < .79 ||
                [lo, hi].some(at => edgeCoverage(strip, 1, at, back, front, .018) < .82)) continue;
            const poly = rectangle([lo, back, hi, front]).map(toWorld), b = boundsOf(poly);
            if ((scope && roomRegistrationSheet({ poly }, sheets) !== scope) || overlapsFloor(b, faces)) continue;
            const frontCoverage = edgeCoverage(strip, 0, front, lo, hi, .024);
            let name;
            const basin = depth >= .38 && frontCoverage >= .76 ? basinShape(local, b, -.024) : '';
            if (basin) name = basin === 'round' ? '設備下' : '洗面台下';
            else if (verifiedRoom && depth <= .36 && frontCoverage >= .87 && shelfDividers(returns, strip, lo, hi, back, front)) name = '棚下';
            else if (verifiedRoom && width <= 1.45 && depth >= .40 && closets.some(({ x, y }) => pip(x, y, rectangle(b))) &&
                edgeCoverage(thresholds, 0, front, lo, hi, .012) >= .55 &&
                edgeCoverage([...strip, ...thresholds], 0, front, lo, hi, .024) >= .82) name = '清掃道具入れ';
            if (name) candidates.push({ b, parent: face.i, area: width * depth, name });
          }
        }
      }
    }
  }
  const same = (a, b) => a.b.every((value, i) => Math.abs(value - b.b[i]) <= .061);
  const distinct = [];
  // Use the full footprint of shallow shelving. In deeper recesses, choose
  // the inner wall face when the CAD draws both sides of the same partition.
  const preference = candidate => candidate.name === '棚下' ? -candidate.area : candidate.area;
  for (const candidate of candidates.sort((a, b) => preference(a) - preference(b))) {
    if (!distinct.some(other => same(candidate, other))) distinct.push(candidate);
  }
  // Prefer the complete recess, rather than individual equipment partitions.
  // Partially overlapping outlines without a single enclosure are ambiguous.
  const encompassing = (a, b) => a.b.every((v, i) => i < 2 ? v <= b.b[i] + .005 : v >= b.b[i] - .005);
  const outer = distinct.filter(a => !distinct.some(b => b !== a && encompassing(b, a)));
  return outer.filter(a => !outer.some(b => b !== a && meets(a.b, b.b)));
}

function shelfDividers(positions, lines, left, right, back, front) {
  const internal = positions.filter(x => x > left + .09 && x < right - .09 &&
    edgeCoverage(lines, 1, x, back, front, .011) >= .80);
  if (internal.length < 3) return false;
  const edges = [left, ...internal, right];
  const widths = edges.slice(1).map((value, i) => value - edges[i]);
  const min = Math.min(...widths);
  return min >= .11 && Math.max(...widths) - min <= .055;
}

// Retain only the part of a real fixture footprint that has no picked floor.
// The usual correction here is the narrow difference between CAD coordinates
// and the raster boundary, so a large conflict vetoes the addition.
function uncoveredFootprint(poly, existing) {
  const box = boundsOf(poly), area = Math.abs(signedPolygonArea(poly));
  const nearby = existing.filter(face => meets(box, boundsOf(face.poly)));
  if (!nearby.length) return { poly, area };
  const graph = buildPlanarGraph([...outline(poly), ...nearby.flatMap(face => outline(face.poly))], { snapTolerance: .001 });
  const interior = cell => faceInteriorPoint(cell.points.map(({ x, y }) => [x, y]));
  const cells = graph.faces.filter(cell => cell.points.every(({ x, y }) => x >= box[0] - .002 && x <= box[2] + .002 &&
    y >= box[1] - .002 && y <= box[3] + .002) && pip(...interior(cell), poly));
  if (Math.abs(cells.reduce((sum, cell) => sum + cell.area, 0) - area) > .007) return null;
  const available = cells.filter(cell => !nearby.some(face => pip(...interior(cell), face.poly)));
  const leftover = available.reduce((sum, cell) => sum + cell.area, 0);
  if (leftover < area * .85) return null;
  const rim = outlineOfCells(graph, available);
  const points = rim && simpleRing(rim);
  if (!points || Math.abs(Math.abs(signedPolygonArea(points)) - leftover) > .005) return null;
  return { poly: points, area: leftover };
}

function attachedSymbols(plan, faces, sheets, texts) {
  const labels = texts.filter(toiletLabel);
  if (!labels.length) return [];
  const added = [], group = [...plan.segs, ...(plan.dsegs || [])];
  for (const face of faces) {
    if (face.floorOnly || face.hand || face.officeFrame || face.area < 1 || face.area > 14) continue;
    const [left, bottom, right, top] = boundsOf(face.poly);
    const scope = roomRegistrationSheet(face, sheets);
    if (sheets.length && !scope) continue;
    if (!labels.some(({ x, y }) => x > left - 1.3 && x < right + 1.3 && y > bottom - 1.62 && y < top + 1.62 &&
      (!scope || (x >= scope.box[0] && x <= scope.box[2] && y >= scope.box[1] && y <= scope.box[3])))) continue;
    const inLocal = (x, y) => x >= left - .12 && x <= right + .12 && y >= bottom - .12 && y <= top + .12;
    const lines = group.filter(([x, y, a, b]) => inLocal(x, y) && inLocal(a, b));
    if (lines.length < 20 || lines.length > 1100) continue;
    const symbols = buildPlanarGraph(lines.map(graphLine), { snapTolerance: .004 }).faces
      .filter(cell => cell.area >= .001 && cell.area <= .39)
      .flatMap(cell => {
        const poly = simpleRing(cell.points.map(({ x, y }) => [x, y]));
        if (!poly) return [];
        const b = boundsOf(poly), [x, y, a, c] = b;
        return [{ b, poly, area: cell.area, w: a - x, h: c - y, x: (x + a) / 2, y: (y + c) / 2 }];
      });
    for (const s of symbols) {
      if (s.area < .068 || pip(s.x, s.y, face.poly) ||
          (scope && roomRegistrationSheet({ poly: s.poly }, sheets) !== scope)) continue;
      const drain = symbols.some(d => d.area >= .001 && d.area <= .014 && d.w >= .032 && d.w < .13 &&
        Math.abs(d.w - d.h) < .018 && Math.hypot(d.x - s.x, d.y - s.y) < Math.min(s.w, s.h) * .32 &&
        pip(d.x, d.y, s.poly));
      const wash = drain && Math.min(s.w, s.h) >= .26 && Math.max(s.w, s.h) <= .66 &&
        s.area >= s.w * s.h * .84;
      const urinal = [false, true].some(vertical => {
        const axisWidth = vertical ? s.h : s.w, depth = vertical ? s.w : s.h;
        if (axisWidth < .42 || axisWidth > .5 || depth < .25 || depth > .33 || s.area < .1 || s.area > .14) return false;
        const inner = symbols.filter(d => {
          const w = vertical ? d.h : d.w, h = vertical ? d.w : d.h;
          const across = vertical ? Math.abs(d.y - s.y) : Math.abs(d.x - s.x);
          const offset = vertical ? d.x - s.x : d.y - s.y;
          return d.area >= .009 && d.area <= .037 && w >= .235 && w <= .34 && h >= .13 && h <= .205 &&
            across <= .035 && Math.abs(offset) >= .12 && Math.abs(offset) <= .21;
        });
        return inner.some(a => inner.some(b => a.area < .019 && b.area > .021 &&
          Math.hypot(a.x - b.x, a.y - b.y) < .06));
      });
      if (!wash && !urinal) continue;
      const touches = outline(face.poly).some(({ x1, y1, x2, y2 }) => {
        const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
        if (!l2) return false;
        return s.poly.some(([x, y]) => {
          const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l2));
          return Math.hypot(x - x1 - t * dx, y - y1 - t * dy) <= .065;
        });
      });
      if (!touches) continue;
      const picked = uncoveredFootprint(s.poly, [...faces, ...added]);
      if (picked) added.push({ ...picked, parent: face.i, name: wash ? '洗面台下' : '小便器下' });
    }
  }
  return added;
}

export function addFixtureFloorZones(plan, analysis, fixtures, reserved = [], texts = []) {
  if (!plan.segs?.length) return plan;
  const sheets = analysis?.sheets || [];
  const faces = plan.faces.filter(face => face.poly?.length >= 3 && analysis?.marks?.[face.i]?.s !== 'out' && analysis?.marks?.[face.i]?.type !== 'frame');
  const added = [];
  let id = Math.max(-1, ...[...plan.faces, ...reserved].map(face => face.i));
  let no = Math.max(0, ...plan.faces.map(face => Number(face.no) || 0));
  for (const fixture of fixtures) {
    const name = equipmentNames[fixture.t];
    if (!name || fixture.b?.length !== 4 || !fixture.b.every(Number.isFinite)) continue;
    const [left, bottom, right, top] = fixture.b;
    const w = right - left, h = top - bottom;
    if (Math.min(w, h) < 0.25 || Math.max(w, h) > 2 || w * h < 0.09) continue;
    const poly = rectangle(fixture.b);
    const scope = roomRegistrationSheet({ poly }, sheets);
    if (sheets.length && !scope) continue;
    const cx = (left + right) / 2, cy = (bottom + top) / 2;
    const edge = [[0, bottom, left, right], [0, top, left, right], [1, left, bottom, top], [1, right, bottom, top]];
    const local = plan.segs.filter(([x, y, a, b]) => Math.max(x, a) >= left - 0.05 && Math.min(x, a) <= right + 0.05 &&
      Math.max(y, b) >= bottom - 0.05 && Math.min(y, b) <= top + 0.05);
    if (edge.some(args => edgeCoverage(local, ...args, 0.025) < 0.68) ||
        (fixture.t !== 'slop' && !basinShape(local, fixture.b))) continue;

    const nearby = [...faces, ...added].filter(face => face.poly.some(([x, y], i) => {
      const [a, b] = face.poly[(i + 1) % face.poly.length];
      return Math.max(x, a) >= left - 0.16 && Math.min(x, a) <= right + 0.16 &&
        Math.max(y, b) >= bottom - 0.16 && Math.min(y, b) <= top + 0.16;
    }) || pip(cx, cy, face.poly));
    if (overlapsFloor(fixture.b, nearby)) continue;

    // A bowl symbol and its cabinet must sit alongside a floor in the same
    // plan. A loose symbol in a legend provides no floor evidence.
    const attached = nearby.some(face => !face.floorOnly && !face.hand && !face.officeFrame && face.area >= 3 &&
      face.area <= 180 && (!scope || roomRegistrationSheet(face, sheets) === scope) && edge.some(([axis, at, start, end]) => {
        const front = face.poly.map((p, i) => [...p, ...face.poly[(i + 1) % face.poly.length]]);
        return edgeCoverage(front, axis, at, start, end, 0.145) >= 0.72;
      }));
    if (!attached) continue;
    added.push({ i: ++id, no: ++no, name, area: round(w * h), peri: 0, ch: 0, cx, cy, poly, floorOnly: true });
  }
  for (const { b, parent, area, name } of equipmentRecesses(plan, [...faces, ...added], sheets, texts)) {
    const [left, bottom, right, top] = b;
    added.push({ i: ++id, no: ++no, name, area: round(area), peri: 0, ch: 0,
      cx: (left + right) / 2, cy: (bottom + top) / 2, poly: rectangle(b), floorOnly: true, floorParent: parent });
  }
  for (const { poly, area, parent, name } of attachedSymbols(plan, [...faces, ...added], sheets, texts)) {
    const [cx, cy] = faceInteriorPoint(poly);
    added.push({ i: ++id, no: ++no, name, area: round(area), peri: 0, ch: 0, cx, cy, poly, floorOnly: true, floorParent: parent });
  }
  if (!added.length) return plan;
  const parents = new Set(added.filter(face => face.floorParent != null).map(face => face.floorParent));
  const corrected = plan.faces.map(face => {
    if (!parents.has(face.i)) return face;
    const area = Math.abs(signedPolygonArea(face.poly));
    // The raster total can already include disconnected patches outside its
    // saved polygon. Use the measured polygon before adding footprints and
    // keep the previously measured ceiling independently.
    return face.area > area + .02 ? { ...face, area, areaFromOutline: true, ceilingArea: face.ceilingArea ?? face.area } : face;
  });
  return { ...plan, faces: [...corrected, ...added] };
}

export function withFixtureFloor(ids, faces, off = {}) {
  const selected = new Set(ids);
  for (const face of faces) {
    if (face.floorOnly && face.floorParent != null && selected.has(face.floorParent) && !off?.[face.i]) selected.add(face.i);
  }
  return [...selected];
}
