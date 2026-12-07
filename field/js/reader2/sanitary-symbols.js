import { buildPlanarGraph } from '../../original/planar-geometry.js';
import { pip } from '../lighting.js';
import { roomRegistrationSheet } from '../takeoff-assist.js';
import { outlineOfCells, simpleRing } from './room-boundaries.js';

const between = (n, low, high) => n >= low && n <= high;
const center = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const bounds = points => {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const inside = (b, x, y, m = 0) =>
  between(x, b[0] - m, b[2] + m) && between(y, b[1] - m, b[3] + m);
const toiletText = t => /^(?:男子|女子|男性|女性|共用)?(?:便所|トイレ)$/
  .test(String(t ?? '').normalize('NFKC').replace(/\s+/g, ''));
const areaOverlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
  Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const boxArea = b => (b[2] - b[0]) * (b[3] - b[1]);
const duplicates = (a, b) => b?.length === 4 && boxArea(b) > 0 &&
  areaOverlap(a, b) >= Math.min(boxArea(a), boxArea(b)) * .55;

function localGraph(lines, box, margin) {
  const local = lines.filter(([x, y, a, b]) => inside(box, x, y, margin) && inside(box, a, b, margin));
  if (local.length < 20 || local.length > 1600) return null;
  return buildPlanarGraph(local.map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 })), { snapTolerance: .004 });
}

function axisShape(box, axis) {
  const across = 1 - axis;
  return { w: box[across + 2] - box[across], h: box[axis + 2] - box[axis], mid: center(box)[across] };
}

// Tank and seat can be one closed outline or two cells split by the rim.
function toiletProfile(poly, box, axis) {
  const { w, h, mid } = axisShape(box, axis), across = 1 - axis;
  const validEnd = sign => {
    const back = box[sign === 1 ? axis : axis + 2];
    const slice = part => {
      const y = back + sign * h * part;
      const hits = [];
      for (const [index, a] of poly.entries()) {
        const b = poly[(index + 1) % poly.length];
        if ((a[axis] > y) !== (b[axis] > y)) {
          hits.push(a[across] + (b[across] - a[across]) * (y - a[axis]) / (b[axis] - a[axis]));
        }
      }
      if (hits.length < 2 || hits.length % 2) return 0;
      const left = Math.min(...hits), right = Math.max(...hits);
      if (Math.abs((left + right) / 2 - mid) > .025) return 0;
      return (right - left) / w;
    };
    return between(slice(.025), .51, .78) && slice(.48) >= .89 && between(slice(.94), .35, .70);
  };
  return validEnd(1) || validEnd(-1);
}

function boothSymbol(graph, face, door) {
  const cells = graph.faces.filter(cell => between(cell.area, .041, .27)).map(cell => ({
    cell, poly: cell.points.map(({ x, y }) => [x, y]),
  })).map(s => ({ ...s, b: bounds(s.poly) }));
  const found = [];
  for (const axis of [0, 1]) {
    const pieces = cells.filter(s => between(axisShape(s.b, axis).w, .30, .44));
    const candidates = pieces.filter(s => s.cell.area >= .135);
    for (const [i, a] of pieces.entries()) {
      for (const b of pieces.slice(i + 1)) {
        const u = axisShape(a.b, axis), v = axisShape(b.b, axis);
        if (Math.abs(u.mid - v.mid) > .019 || Math.abs(u.w - v.w) > .025 ||
            !between(u.h, .25, .51) || !between(v.h, .25, .51)) continue;
        const rim = outlineOfCells(graph, [a.cell, b.cell]);
        const poly = rim && simpleRing(rim);
        if (poly) candidates.push({ poly, b: bounds(poly), cell: { area: a.cell.area + b.cell.area } });
      }
    }
    for (const { poly, b, cell } of candidates) {
      const { w, h } = axisShape(b, axis);
      if (!between(h, .53, .81) || !between(cell.area / (w * h), .65, .90) ||
          !poly.every(([x, y]) => pip(x, y, face.poly)) ||
          Math.hypot(...center(b).map((value, i) => value - (door.a[i] + door.b[i]) / 2)) < .52 ||
          !toiletProfile(poly, b, axis)) continue;
      if (!found.some(other => duplicates(b, other))) found.push(b);
    }
  }
  return found.length === 1 ? found[0] : null;
}

// The back plate and two nested bowl curves must share one axis. A circle
// on a countertop or in a legend has neither this outline nor these offsets.
export function urinalSymbol(base, symbols) {
  return [false, true].some(vertical => {
    const width = vertical ? base.h : base.w, depth = vertical ? base.w : base.h;
    if (!between(width, .42, .50) || !between(depth, .25, .33) || !between(base.area, .10, .14)) return false;
    const inner = symbols.filter(s => {
      const w = vertical ? s.h : s.w, h = vertical ? s.w : s.h;
      const across = vertical ? base.y - s.y : base.x - s.x;
      const offset = vertical ? base.x - s.x : base.y - s.y;
      return between(s.area, .009, .037) && between(w, .235, .34) && between(h, .13, .205) &&
        Math.abs(across) <= .035 && between(Math.abs(offset), .12, .21);
    });
    return inner.some(a => a.area < .019 && inner.some(b => b.area > .021 &&
      Math.hypot(a.x - b.x, a.y - b.y) < .06));
  });
}

export function recoverSanitarySymbols(plan, analysis, texts, open, existing = []) {
  const labels = texts.filter(label => toiletText(label.t));
  if (!labels.length || !analysis?.sheets?.length || !plan.segs?.length) return existing;
  const lines = [...plan.segs, ...(plan.dsegs || [])];
  const found = [];
  const floorUnderUrinals = new Map();
  for (const face of plan.faces) {
    if (!face.floorOnly || face.name !== '小便器下' || face.floorParent == null) continue;
    if (!floorUnderUrinals.has(face.floorParent)) floorUnderUrinals.set(face.floorParent, []);
    floorUnderUrinals.get(face.floorParent).push(bounds(face.poly));
  }
  const add = (t, b) => {
    if ([...existing, ...found].some(f => duplicates(b, f.b))) return;
    found.push({ t, b, source: 'sanitary-symbol-geometry' });
  };
  for (const face of plan.faces) {
    if (face.floorOnly || face.sanitaryPart || face.hand || face.poly?.length < 3 ||
        !between(face.area, .65, 18) || analysis.marks?.[face.i]?.s === 'out') continue;
    const sheet = roomRegistrationSheet(face, analysis.sheets);
    const box = bounds(face.poly);
    if (!sheet || !labels.some(({ x, y }) => inside(sheet.box, x, y) && inside(box, x, y, 2.35))) continue;
    const openings = face.recoveredOpen || open[face.i] || [];
    const doors = openings.filter(o => o.ty === 'd' && o.len >= .48);
    if (doors.length === 1 && doors[0].len <= .90 && face.area <= 3.2 &&
        Math.min(box[2] - box[0], box[3] - box[1]) <= 1.6) {
      const graph = localGraph(lines, box, .03);
      const bowl = graph && boothSymbol(graph, face, doors[0]);
      if (bowl) add('toilet', bowl);
    }

    if (!face.toiletCommon && !labels.some(({ x, y }) => pip(x, y, face.poly) || inside(box, x, y, 1.3))) continue;
    const graph = localGraph(lines, box, .13);
    if (!graph) continue;
    const symbols = graph.faces.filter(s => between(s.area, .009, .14)).map(s => {
      const b = bounds(s.points.map(p => [p.x, p.y])), [x, y] = center(b);
      return { b, x, y, w: b[2] - b[0], h: b[3] - b[1], area: s.area };
    });
    for (const s of symbols) {
      const attached = floorUnderUrinals.get(face.i)?.some(b => duplicates(s.b, b));
      if ((attached || pip(s.x, s.y, face.poly)) && urinalSymbol(s, symbols)) add('urinal', s.b);
    }
  }
  return found.length ? [...existing, ...found] : existing;
}
