import { buildPlanarGraph, signedPolygonArea } from '../original/planar-geometry.js';
import { faceInteriorPoint } from './drawing.js';
import { pip } from './lighting.js';
import { outlineOfCells } from './reader2/room-boundaries.js';

const rectangle = ([l, b, r, t]) => [[l, b], [r, b], [r, t], [l, t]];
const inside = ([l, b, r, t], x, y, margin = 0) => x >= l - margin && x <= r + margin && y >= b - margin && y <= t + margin;
const at = ([l, b, r, t]) => [(l + r) / 2, (b + t) / 2];
const area = ([l, b, r, t]) => (r - l) * (t - b);
const intersects = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const polyBounds = poly => [Math.min(...poly.map(p => p[0])), Math.min(...poly.map(p => p[1])),
  Math.max(...poly.map(p => p[0])), Math.max(...poly.map(p => p[1]))];

function partitionStrips(room, zones, segments) {
  const strips = [];
  for (const [index, a] of zones.entries()) for (const b of zones.slice(index + 1)) {
    const [left, right] = [a.box, b.box].sort((x, y) => x[0] - y[0]);
    const gap = right[0] - left[2];
    if (gap < .015 || gap > .09) continue;
    const low = Math.max(left[1], right[1]), high = Math.min(left[3], right[3]);
    if (high - low < .4 || (Math.abs(low - room[1]) > .005 && Math.abs(high - room[3]) > .005)) continue;
    const wall = [left[2], right[0]].every(x => segments.some(([a, b, c, d]) => Math.abs(x - a) < .006 &&
      Math.abs(x - c) < .006 && Math.min(b, d) <= low + .045 && Math.max(b, d) >= high - .045));
    if (wall) strips.push([left[2], low, right[0], high]);
  }
  return strips;
}

function zoneOpeningRuns(poly, doors) {
  const result = [];
  for (const { c, m, r } of doors) {
    const [hx, hy] = c, dx = Math.sign(m[0] - hx);
    if (!dx || Math.abs(m[1] - hy) < .2 || r < .45 || r > .9) continue;
    const end = hx + dx * r, mid = (hx + end) / 2;
    const candidates = poly.flatMap(([x, y], i) => {
      const [a, b] = poly[(i + 1) % poly.length];
      if (Math.abs(y - b) > .004 || Math.abs(y - hy) > .016 ||
          Math.min(x, a) > Math.min(hx, end) + .025 || Math.max(x, a) < Math.max(hx, end) - .025) return [];
      const side = Number(pip(mid, y - .025, poly)) - Number(pip(mid, y + .025, poly));
      return side ? [{ ty: 'd', len: r, a: [hx, y], b: [end, y], n: [0, side] }] : [];
    });
    if (candidates.length === 1) result.push(candidates[0]);
  }
  return result;
}

function roomParts(room, plan, doors) {
  const { box, subzones } = room;
  if (!subzones.length || subzones.some((zone, i) => subzones.slice(i + 1).some(other => intersects(zone.box, other.box)))) return null;
  const strips = partitionStrips(box, subzones, plan.segs);
  const cuts = [...subzones.map(zone => zone.box), ...strips];
  const rings = [box, ...cuts].map(rectangle);
  const graph = buildPlanarGraph(rings.flatMap(poly => poly.map(([x1, y1], i) => {
    const [x2, y2] = poly[(i + 1) % poly.length];
    return { x1, y1, x2, y2 };
  })), { snapTolerance: .001 });
  const cells = graph.faces.filter(cell => {
    const points = cell.points.map(p => [p.x, p.y]);
    const [x, y] = faceInteriorPoint(points);
    return inside(box, x, y) && !cuts.some(cut => inside(cut, x, y));
  });
  const common = outlineOfCells(graph, cells);
  const expectedArea = area(box) - cuts.reduce((sum, cut) => sum + area(cut), 0);
  if (!common || expectedArea < 1 || Math.abs(Math.abs(signedPolygonArea(common)) - expectedArea) > .015) return null;
  const ordered = subzones.slice().sort((a, b) => a.box[0] - b.box[0] || b.box[3] - a.box[3]);
  const boothEnds = ordered.filter(zone => zone.kind === 'booth');
  const parts = [{ kind: 'common', name: room.name + ' 共用床', poly: common },
    ...ordered.map(zone => ({ kind: zone.kind, poly: rectangle(zone.box), name: zone.kind === 'booth'
      ? `${room.name} 個室${boothEnds.indexOf(zone) + 1}`
      : `${room.name} ${zone.name || '設備区画'}` }))];
  return parts.map(({ name, kind, poly }) => {
    const [cx, cy] = faceInteriorPoint(poly);
    return { name, autoRoomName: name, sanitaryPart: kind, sanitaryTone: room.tone, poly, cx, cy,
      ch: room.ch || 0, areaFromOutline: true, area: Math.abs(signedPolygonArea(poly)),
      peri: poly.reduce((sum, [x, y], i) => {
        const [a, b] = poly[(i + 1) % poly.length];
        return sum + Math.hypot(a - x, b - y);
      }, 0), recoveredOpen: zoneOpeningRuns(poly, doors) };
  });
}

function overlapsRoom(face, box) {
  const bounds = polyBounds(face.poly);
  if (!intersects(bounds, box)) return false;
  const [l, b, r, t] = box;
  const step = .035;
  let hits = 0;
  for (let x = Math.max(l, bounds[0]) + step / 2; x < Math.min(r, bounds[2]); x += step) {
    for (let y = Math.max(b, bounds[1]) + step / 2; y < Math.min(t, bounds[3]); y += step) {
      if (pip(x, y, face.poly) && ++hits >= 8) return true;
    }
  }
  return false;
}

export function registerSanitaryTakeoff(plan, rooms, analysis, originalFixtures, doors, protectedIds = new Set(), reserved = []) {
  if (!rooms.length) return { plan, fixtures: originalFixtures };
  let faces = plan.faces, fixtures = originalFixtures;
  let id = Math.max(-1, ...[...faces, ...reserved].map(face => face.i));
  let no = Math.max(0, ...faces.map(face => Number(face.no) || 0));
  for (const room of rooms) {
    const { box } = room;
    const containedFixtures = fixtures.filter(f => f.b?.length === 4 && inside(box, ...at(f.b)));
    if (!room.subzones.filter(zone => zone.kind === 'booth').every(zone => [...room.marks, ...containedFixtures]
      .some(f => f.t === 'toilet' && inside(zone.box, ...at(f.b))))) continue;
    const fragments = faces.filter(face => face.poly?.length >= 3 &&
      !(analysis?.marks?.[face.i]?.type === 'frame' && !protectedIds.has(face.i)) && overlapsRoom(face, box));
    if (fragments.some(face => face.hand || face.sanitaryPart || face.curtainZone || protectedIds.has(face.i) ||
      !face.poly.every(([x, y]) => inside(box, x, y, .035)))) continue;
    const retired = new Set(fragments.map(face => face.i));
    if (faces.some(face => retired.has(face.floorParent) && !retired.has(face.i))) continue;
    const parts = roomParts(room, plan, doors.filter(door => inside(box, ...door.c, .04)));
    if (!parts || !parts[0].recoveredOpen.length ||
      parts.some(part => part.sanitaryPart === 'booth' && part.recoveredOpen.length !== 1)) continue;
    faces = [...faces.filter(face => !retired.has(face.i)), ...parts.map(part => ({ ...part, i: ++id, no: ++no }))];
    fixtures = [...fixtures, ...room.marks.filter(mark => !containedFixtures.some(f => inside(mark.b, ...at(f.b), .12) ||
      inside(f.b, ...at(mark.b), .12))).map(mark => ({ ...mark, source: 'sanitary-room-geometry' }))];
  }
  return { plan: faces === plan.faces ? plan : { ...plan, faces }, fixtures };
}
