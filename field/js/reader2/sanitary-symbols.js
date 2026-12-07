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

function roundBowls(graph) {
  return graph.faces.flatMap(({ points, area }) => {
    if (!between(area, .11, .23) || points.length < 16) return [];
    const b = bounds(points.map(p => [p.x, p.y]));
    const w = b[2] - b[0], h = b[3] - b[1];
    const [x, y] = center(b);
    if (!between(w, .40, .54) || Math.abs(w - h) > .026 ||
        !between(area / (w * h), .74, .81) ||
        points.some(p => Math.abs(Math.hypot(p.x - x, p.y - y) - w / 2) > .015)) return [];
    return [{ b, x, y, w }];
  });
}

function bowlsInCounter(box, bowls) {
  const axis = box[2] - box[0] > box[3] - box[1] ? 0 : 1;
  const across = 1 - axis;
  const { w, h } = axisShape(box, across);
  const mid = center(box)[across];
  if (!between(w, .75, 2.25) || !between(h, .50, .78)) return 0;
  const nested = bowls.filter(({ b }) => b[0] >= box[0] + .01 && b[1] >= box[1] + .01 &&
    b[2] <= box[2] - .01 && b[3] <= box[3] - .01)
    .map(bowl => ({ ...bowl, along: axis ? bowl.y : bowl.x, depth: axis ? bowl.x : bowl.y }))
    .sort((a, b) => a.along - b.along);
  if (!nested.length || nested.length > 3 || nested.some(bowl => Math.abs(bowl.depth - mid) > .065)) return 0;
  if (nested.slice(1).some((bowl, i) => !between(bowl.along - nested[i].along, .49, .88) ||
      Math.abs(bowl.depth - nested[i].depth) > .04 || Math.abs(bowl.w - nested[i].w) > .035)) return 0;
  const rowMid = (nested[0].along + nested.at(-1).along) / 2;
  return Math.abs(rowMid - center(box)[axis]) <= .09 ? nested.length : 0;
}

function onOutline(point, poly) {
  return poly.some(([x, y], i) => {
    const [a, b] = poly[(i + 1) % poly.length];
    const dx = a - x, dy = b - y, run = dx * dx + dy * dy;
    if (!run) return false;
    const at = Math.max(0, Math.min(1, ((point[0] - x) * dx + (point[1] - y) * dy) / run));
    return Math.hypot(point[0] - x - at * dx, point[1] - y - at * dy) <= .012;
  });
}

export function recoverRoundWashCounters(plan, analysis, texts, existing = []) {
  const labels = texts.filter(label => toiletText(label.t));
  if (!labels.length || !analysis?.sheets?.length || !plan.segs?.length) return existing;
  const lines = [...plan.segs, ...(plan.dsegs || [])];
  const byId = new Map(plan.faces.map(face => [face.i, face]));
  const found = [];
  for (const face of plan.faces) {
    const recess = face.floorOnly && face.name === '設備下' && face.poly?.length === 4;
    if (!recess && !face.toiletCommon) continue;
    const parent = recess ? byId.get(face.floorParent) : face;
    if (!parent || parent.hand || analysis.marks?.[parent.i]?.s) continue;
    const sheet = roomRegistrationSheet(face, analysis.sheets);
    const parentBox = bounds(parent.poly);
    if (!sheet || roomRegistrationSheet(parent, analysis.sheets) !== sheet ||
        !labels.some(({ x, y }) => inside(sheet.box, x, y) && inside(parentBox, x, y, 1.35))) continue;
    const box = bounds(face.poly);
    const graph = localGraph(lines, box, .07);
    if (!graph) continue;
    const bowls = roundBowls(graph);
    if (!bowls.length) continue;
    const tops = recess ? [box] : graph.faces.flatMap(cell => {
      if (cell.points.length !== 4) return [];
      const poly = cell.points.map(p => [p.x, p.y]), b = bounds(poly);
      if (cell.area < boxArea(b) * .985 || !pip(...center(b), face.poly) ||
          !poly.every(point => onOutline(point, face.poly))) return [];
      return [b];
    });
    for (const b of tops) {
      const count = bowlsInCounter(b, bowls);
      if (!count || [...existing, ...found].some(f => duplicates(b, f.b))) continue;
      found.push({ t: 'washCounter', b, bowls: count, source: 'sanitary-counter-geometry' });
    }
  }
  return found.length ? [...existing, ...found] : existing;
}
