import { buildPlanarGraph, signedPolygonArea } from '../../original/planar-geometry.js';
import { faceInteriorPoint } from '../drawing.js';
import { pip } from '../lighting.js';
import { roomRegistrationSheet } from '../takeoff-assist.js';
import { outlineOfCells, simpleRing } from './room-boundaries.js';
import { ROOMISH_RE } from './frame.js';

const contains = (polygon, { x, y }) => pip(x, y, polygon);
const labelText = text => String(text.t ?? '').normalize('NFKC').replace(/\s/g, '');
const inBounds = ([x, y], [a, b, c, d]) => x >= a && x <= c && y >= b && y <= d;

function localWallGraph(lines, box) {
  const [left, bottom, right, top] = box;
  const walls = lines.flatMap(([x, y, a, b]) => {
    if (Math.abs(x - a) < .003 && x >= left && x <= right && Math.abs(y - b) > .015) {
      const y1 = Math.max(bottom, Math.min(y, b)), y2 = Math.min(top, Math.max(y, b));
      if (y2 > y1) return [{ x1: x, x2: x, y1, y2 }];
    }
    if (Math.abs(y - b) < .003 && y >= bottom && y <= top && Math.abs(x - a) > .015) {
      const x1 = Math.max(left, Math.min(x, a)), x2 = Math.min(right, Math.max(x, a));
      if (x2 > x1) return [{ x1, x2, y1: y, y2: y }];
    }
    return [];
  });
  return walls.length <= 1800 ? buildPlanarGraph(walls, { snapTolerance: .003 }) : null;
}

function sharedEdges(a, b, graph) {
  const shared = new Set(a.edgeIds.filter(id => b.edgeIds.includes(id)));
  return graph.edges.filter(edge => shared.has(edge.id)).map(({ a, b }) => [graph.nodes[a], graph.nodes[b]]);
}

// Check the coverage on the original polygon as well as the centre. This
// stops a centre just across a wall from retiring a neighbouring zone.
function capturedFraction(face, polygon) {
  const xs = face.poly.map(p => p[0]), ys = face.poly.map(p => p[1]);
  const a = Math.min(...xs), b = Math.min(...ys), width = Math.max(...xs) - a, height = Math.max(...ys) - b;
  let inside = 0, covered = 0;
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
    const x = a + width * (i + .5) / 12, y = b + height * (j + .5) / 12;
    if (!pip(x, y, face.poly)) continue;
    inside++;
    if (pip(x, y, polygon)) covered++;
  }
  return covered / (inside || 1);
}

function rimOpenings(poly, doors, oldRuns) {
  return doors.flatMap(({ c, m, r }) => {
    const dx = Math.sign(m[0] - c[0]), dy = Math.sign(m[1] - c[1]);
    const matches = poly.flatMap(([x, y], i) => {
      const [a, b] = poly[(i + 1) % poly.length], horizontal = Math.abs(y - b) < .003;
      const along = horizontal ? 0 : 1, perpendicular = 1 - along;
      const sign = horizontal ? dx : dy, fixed = horizontal ? y : x;
      if (!sign || Math.abs(c[perpendicular] - fixed) > .07) return [];
      const lo = Math.min(horizontal ? x : y, horizontal ? a : b);
      const hi = Math.max(horizontal ? x : y, horizontal ? a : b);
      const end = c[along] + sign * r;
      if (Math.min(c[along], end) < lo - .018 || Math.max(c[along], end) > hi + .018) return [];
      const point = t => horizontal ? [t, fixed] : [fixed, t];
      const p = point(c[along]), q = point(end), mid = point((c[along] + end) / 2);
      const test = side => pip(mid[0] + (horizontal ? 0 : side * .025), mid[1] + (horizontal ? side * .025 : 0), poly);
      const side = Number(test(-1)) - Number(test(1));
      return side ? [{ ty: 'd', len: r, a: p, b: q, n: horizontal ? [0, side] : [side, 0] }] : [];
    });
    if (matches.length <= 1) return matches;
    // A drawn leaf can sit on an edge too. Prefer the closed direction
    // supported by the previous opening analysis when both axes fit.
    const backed = matches.filter(run => oldRuns.some(old => old.ty === 'd' && old.a && old.b && old.n &&
      Math.abs(old.n[0] * run.n[0] + old.n[1] * run.n[1]) > .98 &&
      Math.hypot(old.a[0] + old.b[0] - run.a[0] - run.b[0], old.a[1] + old.b[1] - run.a[1] - run.b[1]) <= .16));
    return backed.length === 1 ? backed : [];
  });
}

function mergePolygon(poly) {
  return poly.filter(([x, y], i) => {
    const [a, b] = poly[(i + poly.length - 1) % poly.length];
    const [c, d] = poly[(i + 1) % poly.length];
    return Math.abs((x - a) * (d - y) - (y - b) * (c - x)) > .00001;
  });
}

// A common toilet floor can be cut by a wash counter, urinal fixture lines
// and booth work annotations. Require all three types of evidence before
// removing the old faces. Reject a competing room label or a separate booth
// with a door swing in the area of the work annotation.
export function recoverToiletCommonFloor(plan, analysis, texts, doors, open = {}, protectedIds = new Set()) {
  const sheets = analysis?.sheets || [];
  if (!sheets.length || !plan.faces.some(face => face.floorOnly && face.floorParent != null && face.name === '小便器下')) return plan;
  let faces = plan.faces;
  for (const label of texts.filter(t => /^(?:男子|男性)?(?:便所|トイレ)$/.test(labelText(t)))) {
    const { x, y } = label;
    const seed = faces.find(face => !face.floorOnly && !face.toiletCommon && face.area >= 1.5 && face.area <= 7 &&
      !analysis.marks?.[face.i]?.s && contains(face.poly, label));
    const sheet = seed && roomRegistrationSheet(seed, sheets);
    if (!sheet || seed.hand || protectedIds.has(seed.i)) continue;
    const box = [Math.max(x - 3.35, sheet.box[0]), Math.max(y - 3.35, sheet.box[1]),
      Math.min(x + 3.35, sheet.box[2]), Math.min(y + 3.35, sheet.box[3])];
    const localText = texts.filter(t => inBounds([t.x, t.y], box));
    const localDoors = doors.filter(door => inBounds(door.c, box));
    if (!localDoors.length) continue;

    const graph = localWallGraph(plan.segs, box);
    if (!graph) continue;
    const cells = graph.faces.filter(cell => cell.area >= .25 && cell.area <= 18).flatMap(cell => {
      const poly = simpleRing(cell.points.map(p => [p.x, p.y]));
      return poly && poly.every(([x, y]) => x > box[0] + .08 && x < box[2] - .08 &&
        y > box[1] + .08 && y < box[3] - .08) ? [{ ...cell, poly }] : [];
    });
    const mains = cells.filter(cell => contains(cell.poly, label) && capturedFraction(seed, cell.poly) >= .96);
    if (mains.length !== 1) continue;
    const [main] = mains;
    const localFaces = faces.filter(face => inBounds([face.cx, face.cy], box) && roomRegistrationSheet(face, sheets) === sheet);
    if (!localFaces.some(face => face !== seed && !face.floorOnly && face.area >= 1.5 &&
      capturedFraction(face, main.poly) >= .96)) continue;
    const adjoining = cells.filter(cell => cell !== main && cell.area <= 2.15)
      .map(cell => ({ cell, edges: sharedEdges(main, cell, graph) }))
      .filter(({ edges }) => edges.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0) >= .65);
    const footprints = (cell, housing, name) => localFaces.filter(face => face.floorOnly && name.test(face.name) &&
      localFaces.some(parent => parent.i === face.floorParent && capturedFraction(parent, housing.poly) >= .95) &&
      capturedFraction(face, cell.poly) >= .95);
    const urinals = adjoining.filter(({ cell }) => footprints(cell, cell, /^小便器下$/).length >= 2);
    const counters = adjoining.filter(({ cell }) => footprints(cell, main, /^(?:洗面台|設備)下$/).length >= 1);
    const booths = adjoining.filter(({ cell, edges }) => cell.area <= 1.4 &&
      edges.some(([a, b]) => Math.abs(a.x - b.x) >= .5) && edges.some(([a, b]) => Math.abs(a.y - b.y) >= .5) &&
      localText.some(t => labelText(t) === 'トイレブース' && contains(cell.poly, t)) &&
      localText.some(t => /^(?:交換|取替|取り替え)$/.test(labelText(t)) && contains(cell.poly, t)) &&
      !localDoors.some(door => pip(...door.m, cell.poly)));
    if ([urinals, counters, booths].some(group => group.length !== 1)) continue;
    const picked = [main, urinals[0].cell, counters[0].cell, booths[0].cell];
    if (new Set(picked).size !== picked.length) continue;
    // The source graph can carry dangling door leaves and symbol strokes.
    // Rebuild from the closed rings so they cannot create branches in the rim.
    const union = buildPlanarGraph(picked.flatMap(({ poly }) => poly.map(([x1, y1], i) => {
      const [x2, y2] = poly[(i + 1) % poly.length];
      return { x1, y1, x2, y2 };
    })), { snapTolerance: .003 });
    const included = union.faces.filter(cell => {
      const at = faceInteriorPoint(cell.points.map(({ x, y }) => [x, y]));
      return picked.some(({ poly }) => pip(...at, poly));
    });
    const rim = outlineOfCells(union, included);
    if (!rim) continue;
    const poly = mergePolygon(rim), area = Math.abs(signedPolygonArea(poly));
    if (Math.abs(area - picked.reduce((sum, cell) => sum + cell.area, 0)) > .008 ||
      roomRegistrationSheet({ poly }, sheets) !== sheet ||
      localText.some(t => t !== label && ROOMISH_RE.test(labelText(t)) && labelText(t) !== 'トイレブース' &&
        contains(poly, t))) continue;

    const retiring = new Set();
    let conflict = false;
    for (const face of localFaces) {
      const fraction = capturedFraction(face, poly);
      if (fraction < .03) continue;
      if (fraction < .95 || face.hand || face.curtainZone || face.curtainCut || face.curtainOverlap ||
          protectedIds.has(face.i) || analysis.marks?.[face.i]?.s) conflict = true;
      retiring.add(face.i);
    }
    if (conflict || !retiring.has(seed.i) || faces.some(face => face.floorParent != null &&
      retiring.has(face.floorParent) && !retiring.has(face.i))) continue;
    const recoveredOpen = rimOpenings(poly, localDoors, localFaces.flatMap(face => face.recoveredOpen || open[face.i] || []));
    if (!recoveredOpen.length) continue;
    const peri = poly.reduce((sum, [x, y], i) => {
      const [a, b] = poly[(i + 1) % poly.length];
      return sum + Math.hypot(a - x, b - y);
    }, 0);
    const [cx, cy] = faceInteriorPoint(poly);
    const corrected = { ...seed, name: labelText(label), poly, area, peri, cx, cy, recoveredOpen,
      areaFromOutline: true, toiletCommon: true };
    faces = faces.filter(face => face === seed || !retiring.has(face.i)).map(face => face === seed ? corrected : face);
  }
  return faces === plan.faces ? plan : { ...plan, faces };
}
