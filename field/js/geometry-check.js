import { buildPlanarGraph } from '../original/planar-geometry.js';
import { dimensionBands, verifiedDimensionLines } from './reader2/dimensions.js';
import { linesInSheet, roomEvidenceInSheet } from './reader2/sheets.js';
import { classifyRoomLines } from './reader2/room-lines.js';
import { cutDoorSweeps, cutShaftAtWall, outlineOfCells, roomFromThresholds } from './reader2/room-boundaries.js';
export { linesInSheet } from './reader2/sheets.js';
import { pip } from './lighting.js';
import { joinTexts } from './reader2/text.js';
import { faceInteriorPoint } from './drawing.js';

function inside(x, y, points) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function shortWallJoins(lines) {
  const endpoints = new Map();
  for (const {x1,y1,x2,y2} of lines) {
    const len = Math.hypot(x2-x1,y2-y1);
    if (len < 0.15) continue;
    for (const edge of [[x1,y1,(x1-x2)/len,(y1-y2)/len],[x2,y2,(x2-x1)/len,(y2-y1)/len]]) {
      const key = edge.slice(0,2).map(v => Math.round(v*1000)).join(',');
      if (!endpoints.has(key)) endpoints.set(key, []);
      endpoints.get(key).push(edge);
    }
  }
  const free = [...endpoints.values()].filter(group => group.length === 1).map(group => group[0])
    .sort((a,b) => a[0]-b[0]);
  const matches = free.map(() => []);
  for (let i = 0; i < free.length; i++) {
    const [x,y,ux,uy] = free[i];
    for (let j = i+1; j < free.length && free[j][0]-x <= 0.03; j++) {
      const [a,b,vx,vy] = free[j], dx = a-x, dy = b-y, d = Math.hypot(dx,dy);
      if (d < 0.006 || d > 0.03 || (ux*dx+uy*dy)/d < 0.97 || (vx*dx+vy*dy)/d > -0.97) continue;
      matches[i].push(j); matches[j].push(i);
    }
  }
  return free.flatMap(([x1,y1], i) => {
    const [j] = matches[i];
    return matches[i].length === 1 && j > i && matches[j].length === 1
      ? [{ x1, y1, x2: free[j][0], y2: free[j][1], sourceId: 'wall-join:'+i }] : [];
  });
}

export function graphRoomAt(segs, x, y, sheet = null) {
  const radius = 10;
  const box = sheet || [x - radius, y - radius, x + radius, y + radius];
  const lines = [];
  let rejected = 0;
  for (const segment of segs) {
    const [x1, y1, x2, y2] = segment;
    if (![x1, y1, x2, y2].every(Number.isFinite) || Math.hypot(x2 - x1, y2 - y1) < 0.015) {
      rejected++;
      continue;
    }
    if (Math.max(x1, x2) < Math.max(box[0], x - radius) || Math.min(x1, x2) > Math.min(box[2], x + radius) ||
        Math.max(y1, y2) < Math.max(box[1], y - radius) || Math.min(y1, y2) > Math.min(box[3], y + radius)) continue;
    lines.push({ x1, y1, x2, y2 });
  }
  const counts = { input: segs.length, local: lines.length, rejected, inputLines: lines };
  if (lines.length > 1800) return { ...counts, limited: true, candidate: null };
  const build = input => buildPlanarGraph(input, { snapTolerance: 0.01 });
  let graph = build(lines);
  const pick = faces => faces.filter(face => face.area >= 0.6 && face.area <= 160 &&
    face.edgeIds.length === face.points.length &&
    face.points.every(p => p.x >= box[0] - 0.03 && p.x <= box[2] + 0.03 &&
      p.y >= box[1] - 0.03 && p.y <= box[3] + 0.03 &&
      Math.abs(p.x - x) < radius && Math.abs(p.y - y) < radius) && inside(x, y, face.points))
    .sort((a, b) => a.area - b.area)[0];
  let candidate = pick(graph.faces);
  let joins = [];
  if (!candidate) {
    const possible = shortWallJoins(lines);
    if (possible.length) {
      const repaired = build([...lines, ...possible]), next = pick(repaired.faces);
      if (next) {
        const sources = new Set(next.sourceRecords.map(record => record.sourceId));
        joins = possible.filter(line => sources.has(line.sourceId));
        if (joins.length) { graph = repaired; candidate = next; }
      }
    }
  }
  return { ...counts, faces: graph.faces.length, joins, candidate: candidate
    ? { area: candidate.area, points: candidate.points.map(p => [p.x, p.y]) } : null };
}

export function addRoomOutlines(geometry, faces, rooms) {
  const byId = new Map(faces.map(face => [face.i, face]));
  const emitted = new Set();
  let count = 0;
  for (const room of rooms) {
    for (const id of room.faces || []) {
      if (emitted.has(id)) continue;
      const poly = byId.get(id)?.poly;
      if (!poly || poly.length < 3 || !poly.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1]))) continue;
      emitted.add(id);
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        if (a[0] === b[0] && a[1] === b[1]) continue;
        geometry.lines.push([a[0], a[1], b[0], b[1], 3]);
        count++;
      }
    }
  }
  return count;
}

export function checkDxfLines(bytes, expected) {
  const rows = new TextDecoder('shift_jis').decode(bytes).split(/\r?\n/);
  const layers = ['WALL', 'DIM', 'ROOM', 'ROOM_BOUNDARY'];
  let fields = null, index = 0, maxError = 0, layerMismatch = 0;
  function finish() {
    if (!fields) return;
    const line = expected[index++];
    if (line) {
      if (fields.get(8) !== layers[line[4] || 0]) layerMismatch++;
      for (const [i, code] of [10, 20, 11, 21].entries()) {
        const actual = fields.get(code);
        maxError = Math.max(maxError, actual ? Math.abs(Number(actual) / 1000 - line[i]) : Infinity);
      }
    }
    fields = null;
  }
  for (let i = 0; i + 1 < rows.length; i += 2) {
    const code = Number(rows[i].trim()), value = rows[i + 1].trim();
    if (code === 0) {
      finish();
      if (value === 'LINE') fields = new Map();
    } else if (fields) fields.set(code, value);
  }
  finish();
  return { count: index, maxError, ok: index === expected.length && !layerMismatch && maxError <= 0.000001 };
}

const signedArea = points => points.reduce((sum, a, i) => {
  const b = points[(i + 1) % points.length];
  return sum + a[0] * b[1] - b[0] * a[1];
}, 0) / 2;

export function straightenDoorThresholds(points, doors) {
  let polygon = points;
  const runs = [];
  for (const { c, m, r } of doors) {
    if (!c || !m || !(r >= 0.45 && r <= 1.4) || Math.abs(Math.hypot(m[0]-c[0],m[1]-c[1])-r) > 0.06) continue;
    const distance = p => Math.hypot(p[0]-c[0],p[1]-c[1]);
    const choices = [];
    for (const step of [1,-1]) {
      const ring = step > 0 ? polygon : [...polygon].reverse();
      const sign = Math.sign(signedArea(ring));
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        if (distance(a) > 0.035) continue;
        let leaf = null, mid = false, arcPoints = 0;
        for (let n = 1; n < Math.min(40,ring.length-2); n++) {
          const b = ring[(i+n)%ring.length], radius = distance(b);
          if (radius > r+0.04) break;
          if (Math.abs(radius-r) > 0.035) {
            if (leaf) break;
            continue;
          }
          arcPoints++;
          if (Math.hypot(b[0]-m[0],b[1]-m[1]) <= r*0.24) mid = true;
          const dx = b[0]-a[0], dy = b[1]-a[1], len = Math.hypot(dx,dy);
          if (Math.min(Math.abs(dx),Math.abs(dy)) > 0.035 || !len) continue;
          if (!leaf) { leaf = [dx/len,dy/len]; continue; }
          if (!mid || arcPoints < 5 || Math.abs((dx*leaf[0]+dy*leaf[1])/len) > 0.2) continue;
          const replacement = [a, ...Array.from({length:ring.length-n}, (_, k) => ring[(i+n+k)%ring.length])];
          const gain = Math.abs(signedArea(replacement))-Math.abs(signedArea(ring));
          if (gain < r*r*0.5 || gain > r*r) continue;
          choices.push({ points: step > 0 ? replacement : replacement.reverse(),
            run: { ty:'d',len:Math.round(len*1000)/1000,a,b,n:[sign*dy/len,-sign*dx/len] }, gain, error: distance(a) + Math.abs(radius-r) });
          break;
        }
      }
    }
    // If both ring directions find the same chord, retain just one of them.
    choices.sort((a,b) => a.error-b.error || b.gain-a.gain);
    if (!choices.length || choices.some(other => Math.hypot(other.run.b[0]-choices[0].run.b[0],other.run.b[1]-choices[0].run.b[1]) > 0.05)) continue;
    polygon = choices[0].points;
    runs.push(choices[0].run);
  }
  return { points: polygon, runs };
}

export function detailGroups(raw) {
  const stats = raw.groups.map(() => ({ count:0, short:0, length:0 }));
  for (const [x1,y1,x2,y2,i] of raw.segs) {
    const info = stats[i];
    if (!info || !raw.groups[i].on) continue;
    const len = Math.hypot(x2-x1,y2-y1);
    info.count++; info.length += len;
    if (len < 0.15) info.short++;
  }
  const fine = new Set(stats.flatMap((s,i) => s.count >= 200 && s.short/s.count >= 0.995 && s.length/s.count < 0.04 ? [i] : []));
  return raw.segs.filter(line => fine.has(line[4])).map(line => line.slice(0,4));
}


export function repairImportedFaces(plan, sheets, source, doors, protectedIds) {
  if (!source?.detailSegs?.length || !doors.length || !plan.segs?.length) return plan;
  const key = line => line.slice(0, 4).join(',');
  const detail = new Set(source.detailSegs.map(key));
  const faces = [...plan.faces];
  let remaining = 24;
  let changed = false;
  for (const { box, kind } of sheets) {
    if (kind === 'table') continue;
    const within = ([x, y]) => x > box[0] && x < box[2] && y > box[1] && y < box[3];
    const scoped = linesInSheet(plan.segs, box);
    const coarse = scoped.filter(line => !detail.has(key(line)));
    if (coarse.length === scoped.length) continue;
    const dimensions = new Set(dimensionBands(scoped, source.texts || []).flatMap(band => band.line ? [key(band.line)] : []));
    const walls = coarse.filter(line => !dimensions.has(key(line)));
    for (let i = 0; i < faces.length && remaining > 0; i++) {
      const face = faces[i];
      if (face.hand || face.recoveredOpen || protectedIds.has(face.i) ||
          !(face.area >= 0.6 && face.area <= 40) || !face.poly.every(within) ||
          !pip(face.cx, face.cy, face.poly)) continue;
      const nearbyDoors = doors.filter(door => door.c && within(door.c) &&
        Math.hypot(door.c[0] - face.cx, door.c[1] - face.cy) <= 2.3);
      if (!nearbyDoors.length) continue;
      remaining--;
      const { candidate } = graphRoomAt(walls, face.cx, face.cy, box);
      if (!candidate) continue;
      const { points, runs } = straightenDoorThresholds(candidate.points, nearbyDoors);
      const area = Math.abs(signedArea(points));
      if (!runs.length || area <= face.area * 1.15 || area > face.area * 2.25 ||
          !points.every(within) || !face.poly.every(([x, y]) => pip(x, y, points)) ||
          faces.some(other => other.i !== face.i && pip(other.cx, other.cy, points))) continue;
      const peri = points.reduce((sum, [x, y], j) => {
        const [a, b] = points[(j + 1) % points.length];
        return sum + Math.hypot(x - a, y - b);
      }, 0);
      faces[i] = { ...face, poly: points, area, peri, recoveredOpen: runs };
      changed = true;
    }
  }
  return changed ? { ...plan, faces } : plan;
}

export function trimImportedDoorSweeps(plan, sheets, texts, doors, open, protectedIds) {
  if (!doors.length || !plan.segs?.length) return plan;
  const usable = plan.faces.filter(face => !face.hand && !face.faceReview && !face.officeRecovered &&
    !protectedIds.has(face.i) && face.area >= 0.6 && face.poly?.length >= 8);
  if (!usable.length) return plan;
  const bySheet = new Map();
  for (const face of usable) {
    const bounds = faceBounds(face.poly);
    if (!doors.some(({ c }) => c && c[0] >= bounds[0] - 0.08 && c[0] <= bounds[2] + 0.08 &&
        c[1] >= bounds[1] - 0.08 && c[1] <= bounds[3] + 0.08)) continue;
    const matches = sheets.filter(({ box }) => withinSheet(bounds, box));
    if (matches.length !== 1 || matches[0].kind === 'table') continue;
    const faces = bySheet.get(matches[0]) || [];
    faces.push(face);
    bySheet.set(matches[0], faces);
  }
  const revised = new Map();
  for (const [sheet, faces] of bySheet) {
    const evidence = roomEvidenceInSheet(sheet, sheets, plan.segs, texts, doors);
    if (!evidence.doors.length) continue;
    const { thresholds } = classifyRoomLines(evidence.lines, evidence.texts, evidence.doors);
    if (!thresholds.length) continue;
    for (const face of faces) {
      const update = cutDoorSweeps(face.poly, thresholds);
      if (!update) continue;
      const { points, area, runs } = update;
      const centerOf = run => [(run.a[0] + run.b[0]) / 2, (run.a[1] + run.b[1]) / 2];
      const previous = (face.recoveredOpen || open?.[face.i] || []).filter(run => {
        if (!run.a || !run.b || !run.n) return false;
        const [x, y] = centerOf(run);
        if (runs.some(next => {
          const [a, b] = centerOf(next);
          return Math.hypot(x - a, y - b) < 0.14;
        })) return false;
        const [dx, dy] = run.n;
        return pip(x - dx * 0.085, y - dy * 0.085, points) && !pip(x + dx * 0.085, y + dy * 0.085, points);
      });
      const peri = points.reduce((sum, [x, y], i) => {
        const [a, b] = points[(i + 1) % points.length];
        return sum + Math.hypot(x - a, y - b);
      }, 0);
      const [cx, cy] = pip(face.cx, face.cy, points) ? [face.cx, face.cy] : faceInteriorPoint(points);
      revised.set(face.i, { ...face, poly: points, area, peri, cx, cy, recoveredOpen: [...previous, ...runs] });
    }
  }
  return revised.size ? { ...plan, faces: plan.faces.map(face => revised.get(face.i) || face) } : plan;
}

function faceBounds(points) {
  return points.reduce(([left, bottom, right, top], [x, y]) =>
    [Math.min(left, x), Math.min(bottom, y), Math.max(right, x), Math.max(top, y)],
  [Infinity, Infinity, -Infinity, -Infinity]);
}

function overlapCoverage(original, box, candidate) {
  const [left, bottom, right, top] = box;
  const step = Math.max(0.075, (right - left) / 180, (top - bottom) / 180);
  let shared = 0, total = 0;
  for (let x = left + step / 2; x < right; x += step) {
    for (let y = bottom + step / 2; y < top; y += step) {
      if (!pip(x, y, original)) continue;
      total++;
      if (pip(x, y, candidate)) shared++;
    }
  }
  return { area: shared * step * step, fraction: total ? shared / total : 0 };
}

export function recoverMissingDoorRooms(plan, alternate, sheets, texts, doors, protectedIds) {
  if (!alternate?.faces?.length || !doors.length || !plan.segs?.length) return plan;
  const evidenceBySheet = new Map();
  let faces = plan.faces;
  for (const reference of alternate.faces) {
    const referenceDoors = (alternate.open?.[reference.i] || []).filter(run => run.ty === 'd' && run.a && run.b);
    if (referenceDoors.length < 3 || reference.hand || reference.officeRecovered || reference.faceReview ||
        !(reference.area >= 3 && reference.area <= 32) || !reference.poly?.length ||
        alternate.analysis?.marks?.[reference.i]) continue;
    const referenceBox = faceBounds(reference.poly);
    const matches = sheets.filter(({ box }) => withinSheet(referenceBox, box));
    if (matches.length !== 1 || matches[0].kind === 'table') continue;
    const [sheet] = matches;
    const fragmentsInReference = faces.filter(face => !face.hand && !face.recoveredOpen && !face.name && !protectedIds.has(face.i) &&
      face.poly?.length >= 3 && face.area >= 0.45 && face.area < reference.area * 0.3 &&
      pip(face.cx, face.cy, reference.poly));
    if (fragmentsInReference.length < 2) continue;
    if (!evidenceBySheet.has(sheet)) {
      const evidence = roomEvidenceInSheet(sheet, sheets, plan.segs, texts, doors);
      evidenceBySheet.set(sheet, classifyRoomLines(evidence.lines, evidence.texts, evidence.doors));
    }
    const candidate = roomFromThresholds(evidenceBySheet.get(sheet), ...faceInteriorPoint(reference.poly), sheet.box);
    if (!candidate || candidate.confirmedDoors < 3 || candidate.area < reference.area * 0.55) continue;
    const bounds = faceBounds(candidate.points);
    if (overlapCoverage(candidate.points, bounds, reference.poly).fraction < 0.97) continue;
    if (candidate.runs.filter(run => referenceDoors.some(other => {
      const x = (run.a[0] + run.b[0] - other.a[0] - other.b[0]) / 2;
      const y = (run.a[1] + run.b[1] - other.a[1] - other.b[1]) / 2;
      return Math.hypot(x, y) < 0.1 && Math.abs(run.len - other.len) < 0.08;
    })).length < 3) continue;

    // Every overlapping face must be an untouched fragment entirely inside
    // the recovered floor. A neighboring room or existing edit vetoes the merge.
    const fragments = new Set();
    let areas = 0, conflict = false;
    for (const face of faces) {
      if (!face.poly || face.poly.length < 3) continue;
      const box = faceBounds(face.poly);
      if (box[0] >= bounds[2] || box[1] >= bounds[3] || box[2] <= bounds[0] || box[3] <= bounds[1]) continue;
      const overlap = overlapCoverage(face.poly, box, candidate.points);
      if (overlap.area < 0.065) continue;
      if (!fragmentsInReference.includes(face) || overlap.fraction < 0.975 ||
          !face.poly.every(point => pip(...point, candidate.points) || nearOutline(point, candidate.points, 0.02))) {
        conflict = true;
        break;
      }
      areas += overlap.area;
      fragments.add(face);
    }
    if (conflict || fragments.size < 2 || areas > candidate.area * 0.65) continue;
    const anchor = [...fragments].sort((a, b) => b.area - a.area)[0];
    const { points, area, runs } = candidate;
    const [cx, cy] = faceInteriorPoint(points);
    const peri = points.reduce((sum, [x, y], i) => {
      const [a, b] = points[(i + 1) % points.length];
      return sum + Math.hypot(x - a, y - b);
    }, 0);
    const recovered = { ...anchor, poly: points, cx, cy, area, peri, recoveredOpen: runs };
    faces = faces.filter(face => !fragments.has(face) || face === anchor).map(face => face === anchor ? recovered : face);
  }
  return faces === plan.faces ? plan : { ...plan, faces };
}

// Find individual enclosed spaces next to an already reconstructed passage.
export function recoverAdjacentDoorZones(plan, sheets, texts, doors, reserved = []) {
  if (!doors.length || !plan.segs?.length) return plan;
  const evidenceBySheet = new Map();
  const added = [];
  let id = Math.max(-1, ...[...plan.faces, ...reserved].map(face => face.i));
  let no = Math.max(0, ...plan.faces.map(face => Number(face.no) || 0));
  for (const face of plan.faces) {
    const openings = face.recoveredOpen?.filter(run => run.ty === 'd' && run.a && run.b && run.n);
    if (!openings || openings.length < 2 || face.hand || face.officeRecovered || face.faceReview || face.area > 32) continue;
    const matches = sheets.filter(sheet => withinSheet(faceBounds(face.poly), sheet.box));
    if (matches.length !== 1 || matches[0].kind === 'table') continue;
    const [sheet] = matches;
    if (!evidenceBySheet.has(sheet)) {
      const evidence = roomEvidenceInSheet(sheet, sheets, plan.segs, texts, doors);
      evidenceBySheet.set(sheet, classifyRoomLines(evidence.lines, evidence.texts, evidence.doors));
    }
    for (const opening of openings) {
      if (opening.len > 0.85) continue;
      const mx = (opening.a[0] + opening.b[0]) / 2, my = (opening.a[1] + opening.b[1]) / 2;
      const x = mx + 0.3 * opening.n[0], y = my + 0.3 * opening.n[1];
      const room = roomFromThresholds(evidenceBySheet.get(sheet), x, y, sheet.box);
      if (!room || room.confirmedDoors !== 1 || room.area < 0.7 || room.area > 3.2 || room.area > face.area * 0.42) continue;
      const [threshold] = room.runs;
      const tx = (threshold.a[0] + threshold.b[0]) / 2, ty = (threshold.a[1] + threshold.b[1]) / 2;
      if (Math.hypot(mx - tx, my - ty) > 0.11 || Math.abs(threshold.len - opening.len) > 0.035 ||
          threshold.n[0] * opening.n[0] + threshold.n[1] * opening.n[1] > -0.98) continue;
      const bounds = faceBounds(room.points);
      if ([...plan.faces, ...added].some(other => {
        if (!other.poly?.length) return false;
        const box = faceBounds(other.poly);
        if (box[0] >= bounds[2] || box[1] >= bounds[3] || box[2] <= bounds[0] || box[3] <= bounds[1]) return false;
        return overlapCoverage(room.points, bounds, other.poly).area > 0.035 ||
          pip(...faceInteriorPoint(room.points), other.poly);
      })) continue;
      const [cx, cy] = faceInteriorPoint(room.points);
      const peri = room.points.reduce((sum, point, index) => {
        const next = room.points[(index + 1) % room.points.length];
        return sum + Math.hypot(point[0] - next[0], point[1] - next[1]);
      }, 0);
      added.push({ i: ++id, no: ++no, cx, cy, poly: room.points, area: room.area, peri, recoveredOpen: room.runs });
    }
  }
  return added.length ? { ...plan, faces: [...plan.faces, ...added] } : plan;
}

function perimeterSupport(points, segments, [left, bottom, right, top], precise = false) {
  const tolerance = precise ? 0.055 : 0.08;
  const endTolerance = precise ? 0.025 : tolerance;
  const angleTolerance = precise ? 0.035 : 0.18;
  const minimum = precise ? 0.08 : 0.2;
  const step = precise ? 0.05 : 0.2;
  const lines = segments.flatMap(([x, y, a, b]) => {
    if (Math.max(x, a) < left - tolerance || Math.min(x, a) > right + tolerance ||
        Math.max(y, b) < bottom - tolerance || Math.min(y, b) > top + tolerance) return [];
    const length = Math.hypot(a - x, b - y);
    return length >= minimum ? [{ x, y, length, ux: (a - x) / length, uy: (b - y) / length }] : [];
  });
  let supported = 0, total = 0;
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i], [a, b] = points[(i + 1) % points.length];
    const length = Math.hypot(a - x, b - y);
    if (!length) continue;
    const ux = (a - x) / length, uy = (b - y) / length;
    const n = Math.ceil(length / step), span = length / n;
    total += length;
    for (let j = 0; j < n; j++) {
      const px = x + ux * (j + 0.5) * span, py = y + uy * (j + 0.5) * span;
      if (lines.some(line => {
        if (Math.abs(line.ux * uy - line.uy * ux) > angleTolerance) return false;
        const dx = px - line.x, dy = py - line.y, along = dx * line.ux + dy * line.uy;
        return along >= -endTolerance && along <= line.length + endTolerance &&
          Math.abs(dx * line.uy - dy * line.ux) <= tolerance;
      })) supported += span;
    }
  }
  return total ? supported / total : 0;
}

const withinSheet = (inner, outer) => inner[0] > outer[0] && inner[1] > outer[1] &&
  inner[2] < outer[2] && inner[3] < outer[3];

export function correctSupportedFloorAreas(plan, analysis, texts, protectedIds) {
  if (!plan.segs?.length) return plan;
  const sheets = analysis?.sheets || [];
  const lineKey = ([x, y, a, b]) => x < a || (x === a && y <= b)
    ? [x, y, a, b].join(',') : [a, b, x, y].join(',');
  const evidence = new Map();
  let changed = false;
  const faces = plan.faces.map(face => {
    if (face.hand || face.recoveredOpen || face.faceReview || face.officeRecovered || face.autoRoomName ||
        face.officeFrame || protectedIds.has(face.i) || analysis?.marks?.[face.i] ||
        !(face.area >= 2 && face.area <= 180) || !face.poly?.length || face.poly.length > 120) return face;
    const area = Math.abs(signedArea(face.poly));
    if (area < face.area * 0.65 || face.area - area < Math.max(0.5, face.area * 0.15)) return face;
    const bounds = faceBounds(face.poly);
    const scopes = sheets.filter(sheet => withinSheet(bounds, sheet.box));
    if ((sheets.length > 0 && scopes.length !== 1) || scopes[0]?.kind === 'table') return face;
    const sheet = scopes[0];
    if (!evidence.has(sheet)) {
      const input = sheet ? roomEvidenceInSheet(sheet, sheets, plan.segs, texts, []) : { lines: plan.segs, texts };
      const dimension = new Set(verifiedDimensionLines(input.lines, input.texts).map(lineKey));
      evidence.set(sheet, input.lines.filter(line => !dimension.has(lineKey(line))));
    }
    const outline = face.poly.map(([x1, y1], i) => {
      const [x2, y2] = face.poly[(i + 1) % face.poly.length];
      return { x1, y1, x2, y2 };
    });
    const graph = buildPlanarGraph(outline);
    if (graph.faces.length !== 1 || graph.faces[0].points.length !== outline.length ||
        perimeterSupport(face.poly, evidence.get(sheet), bounds, true) < 0.9) return face;
    changed = true;
    return { ...face, area, areaFromOutline: true };
  });
  return changed ? { ...plan, faces } : plan;
}

function sameFloorOfficeCandidates(candidates, sheets, office) {
  const floor = sheet => {
    const match = String(sheet.title || '').normalize('NFKC').match(/^(地下)?\s*(\d+)\s*階/);
    return match ? Number(match[2]) * (match[1] ? -1 : 1) : null;
  };
  const options = [];
  for (const source of sheets.filter(sheet => sheet.kind === 'now' && floor(sheet) !== null)) {
    const targets = sheets.filter(sheet => sheet.kind === 'plan' && floor(sheet) === floor(source) &&
      Math.abs(sheet.box[2] - sheet.box[0] - (source.box[2] - source.box[0])) <= 0.12 &&
      Math.abs(sheet.box[3] - sheet.box[1] - (source.box[3] - source.box[1])) <= 0.12);
    if (targets.length !== 1) continue;
    const target = targets[0], dx = target.box[0] - source.box[0], dy = target.box[1] - source.box[1];
    for (const face of candidates) {
      if (!withinSheet(faceBounds(face.poly), source.box)) continue;
      const label = office.filter(text => pip(text.x, text.y, face.poly));
      if (label.length !== 1) continue;
      const poly = face.poly.map(([x, y]) => [x + dx, y + dy]);
      const targetLabels = office.filter(text => pip(text.x, text.y, poly));
      if (targetLabels.length === 1 && targetLabels[0].t === label[0].t)
        options.push({ ...face, poly, target });
    }
  }
  return options;
}

function nearOutline([x, y], points, tolerance = 0.18) {
  return points.some(([a, b], i) => {
    const [c, d] = points[(i + 1) % points.length], dx = c - a, dy = d - b;
    const fraction = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - a - dx * fraction, y - b - dy * fraction) <= tolerance;
  });
}

function targetDoorRuns(open, outline) {
  const doors = [];
  for (const run of Object.values(open || {}).flat()) {
    if (run.ty !== 'd' || !run.n || !nearOutline(run.a, outline) || !nearOutline(run.b, outline)) continue;
    const x = (run.a[0] + run.b[0]) / 2, y = (run.a[1] + run.b[1]) / 2;
    const dx = run.n[0] * 0.25, dy = run.n[1] * 0.25;
    if (!pip(x - dx, y - dy, outline) || pip(x + dx, y + dy, outline)) continue;
    if (doors.some(other => Math.hypot(x - (other.a[0] + other.b[0]) / 2,
        y - (other.a[1] + other.b[1]) / 2) < 0.25)) continue;
    doors.push(run);
  }
  return doors;
}

function hasStairTreads(patch, segments) {
  for (const vertical of [false, true]) {
    const rows = new Map();
    for (const segment of segments) {
      const [x, y, a, b] = vertical ? [segment[1], segment[0], segment[3], segment[2]] : segment;
      const width = Math.abs(a - x), at = (y + b) / 2;
      if (width < 0.7 || width > 2.4 || Math.abs(y - b) > 0.015) continue;
      const point = vertical ? [at, (x + a) / 2] : [(x + a) / 2, at];
      if (!pip(...point, patch)) continue;
      const key = [Math.min(x, a), Math.max(x, a)].map(value => Math.round(value / 0.04)).join(',');
      if (!rows.has(key)) rows.set(key, new Set());
      rows.get(key).add(at);
    }
    for (const values of rows.values()) {
      const positions = [...values].sort((a, b) => a - b);
      // The front and back line of each nosing can appear as a 30mm pair.
      const distinct = positions.filter((position, i) => !i || position - positions[i - 1] >= 0.07);
      let count = 1, pitch = 0;
      for (let i = 1; i < distinct.length; i++) {
        const gap = distinct[i] - distinct[i - 1];
        if (gap < 0.175 || gap > 0.35) { count = 1; pitch = 0; continue; }
        count = count > 1 && Math.abs(gap - pitch) <= 0.025 ? count + 1 : 2;
        pitch = gap;
        if (count >= 5) return true;
      }
    }
  }
  return false;
}

const FLOOR_ROOM_NAME = /^(?:受付(?:室|スペース)?|待合(?:室|スペース)?|ロビー|事務(?:所|室|スペース))$/;
const floorReadingLabel = ({ t }) => FLOOR_ROOM_NAME.test(t.normalize('NFKC').trim());

export function roomLabelsForRegistration(texts) {
  return joinTexts(texts).texts.map(label => ({ ...label, t: label.t.normalize('NFKC').trim() })).filter(({ t }) =>
    FLOOR_ROOM_NAME.test(t) || /^(?:大会議室|小会議室|会議室|応接室|休憩室|更衣室|給湯室|食堂|倉庫|作業室|書庫|玄関|廊下|(?:男女|男子|女子|多目的)?(?:トイレ|便所))$/.test(t));
}

// Recover a clearly named room when one reading found its enclosure and the
// other only supplied interior fragments. The CAD supplies the final corners.
export function recoverRectangularRooms(plan, alternate, analysis, texts, doors, protectedIds = new Set()) {
  if (!alternate?.faces?.length || !plan.segs?.length || !doors.length) return plan;
  const sheets = analysis?.sheets || [];
  const labels = joinTexts(texts).texts.filter(({ t }) => /^(?:[大小]?会議室|応接室|打合せ室)(?:[A-Z0-9]+)?$/
    .test(t.normalize('NFKC').replace(/\s/g, '')));
  let faces = plan.faces;
  for (const label of labels) {
    const references = alternate.faces.filter(face => face.area >= 8 && face.area <= 65 && !face.hand &&
      face.poly?.length >= 4 && !alternate.analysis?.marks?.[face.i] && insideFace(face, label));
    if (references.length !== 1 || faces.some(face => face.recoveredRectangle && insideFace(face, label))) continue;
    const [reference] = references, rough = faceBounds(reference.poly);
    const scopes = sheets.filter(sheet => sheet.kind !== 'table' && withinSheet(rough, sheet.box));
    if (scopes.length !== 1 || reference.area < (rough[2] - rough[0]) * (rough[3] - rough[1]) * 0.88) continue;
    const lines = linesInSheet(plan.segs, scopes[0].box).filter(([x, y, a, b]) => Math.max(x, a) >= rough[0] - 0.25 &&
      Math.min(x, a) <= rough[2] + 0.25 && Math.max(y, b) >= rough[1] - 0.25 && Math.min(y, b) <= rough[3] + 0.25);
    const horizontal = lines.filter(([x, y, a, b]) => Math.abs(y - b) <= 0.004 && Math.abs(x - a) >= 2 &&
      Math.abs(Math.min(x, a) - rough[0]) <= 0.16 && Math.abs(Math.max(x, a) - rough[2]) <= 0.16);
    const options = new Map();
    for (const [x, y, a] of horizontal) for (const [u, v, w] of horizontal) {
      if (Math.abs(y - rough[1]) > 0.15 || Math.abs(v - rough[3]) > 0.15 || v - y < 2 ||
          Math.abs(Math.min(x, a) - Math.min(u, w)) > 0.012 || Math.abs(Math.max(x, a) - Math.max(u, w)) > 0.012) continue;
      const left = Math.min(x, a), right = Math.max(x, a), box = [left, y, right, v];
      const poly = [[left, y], [right, y], [right, v], [left, v]];
      if (!pip(label.x, label.y, poly) || overlapCoverage(poly, box, reference.poly).fraction < 0.94 ||
          overlapCoverage(reference.poly, rough, poly).fraction < 0.94) continue;
      const vertical = lines.filter(([x, y, a, b]) => Math.abs(x - a) <= 0.005 && Math.abs(y - b) >= 0.35 &&
        [left, right].some(at => Math.abs(x - at) <= 0.082));
      const runs = targetDoorRuns({ [reference.i]: alternate.open?.[reference.i] || [] }, poly).filter(run =>
        doors.some(({ c, m, r }) => c && m && Math.abs(r - run.len) <= 0.08 && pip(...m, poly) &&
          [run.a, run.b].some(([x, y]) => Math.hypot(c[0] - x, c[1] - y) <= 0.14)));
      if (runs.length !== 1) continue;
      const [run] = runs;
      // Include the confirmed door threshold in the side's coverage.
      const doorSide = [left, right].find(at => Math.abs(run.a[0] - at) <= 0.14 && Math.abs(run.b[0] - at) <= 0.14);
      if (doorSide == null) continue;
      const support = [...vertical, [doorSide, run.a[1], doorSide, run.b[1]]];
      if ([left, right].some(at => perimeterSupport([[at, y], [at, v]], support, box) < 0.92)) continue;
      const n = doorSide === left ? [-1, 0] : [1, 0];
      options.set(box.join(','), { poly, box, runs: [{ ...run, n, a: [doorSide, run.a[1]], b: [doorSide, run.b[1]] }] });
    }
    if (options.size !== 1) continue;
    const [{ poly, box, runs }] = options.values();
    const area = Math.abs(signedArea(poly));
    const fragments = new Set();
    let conflict = false;
    for (const face of faces) {
      if (!face.poly || face.poly.length < 3) continue;
      const bounds = faceBounds(face.poly);
      if (bounds[0] >= box[2] || bounds[2] <= box[0] || bounds[1] >= box[3] || bounds[3] <= box[1]) continue;
      if (analysis?.marks?.[face.i]?.type === 'frame' && face.area > area * 8 && !protectedIds.has(face.i)) continue;
      const overlap = overlapCoverage(face.poly, bounds, poly);
      if (overlap.area < 0.055) continue;
      if (protectedIds.has(face.i) || face.hand || face.name || face.floorOnly || face.recoveredOpen || face.curtainZone ||
          analysis?.marks?.[face.i] || face.area > area * 0.28 || overlap.fraction < 0.92 ||
          !face.poly.every(point => pip(...point, poly) || nearOutline(point, poly, 0.08))) { conflict = true; break; }
      fragments.add(face);
    }
    if (conflict || fragments.size < 2) continue;
    const fragmentIds = new Set([...fragments].map(face => face.i));
    if (faces.some(face => fragmentIds.has(face.floorParent))) continue;
    const [anchor] = [...fragments].sort((a, b) => b.area - a.area);
    const [cx, cy] = faceInteriorPoint(poly), peri = 2 * (box[2] - box[0] + box[3] - box[1]);
    const room = { ...anchor, name: label.t, autoRoomName: label.t, poly, area, peri, cx, cy, ch: reference.ch || anchor.ch,
      areaFromOutline: true, recoveredRectangle: true, recoveredOpen: runs };
    faces = faces.filter(face => !fragments.has(face) || face === anchor).map(face => face === anchor ? room : face);
  }
  return faces === plan.faces ? plan : { ...plan, faces };
}

export function confirmedRoomName(original, alternate, segments, labels) {
  if (!original?.poly?.length || !alternate?.poly?.length || original.hand || alternate.hand ||
      !Number.isFinite(original.area) || !Number.isFinite(alternate.area) || original.area < 2 || original.area > 160) return '';
  const box = faceBounds(original.poly), otherBox = faceBounds(alternate.poly);
  if (Math.min(box[2] - box[0], box[3] - box[1]) < 0.85 || box.some((value, i) => Math.abs(value - otherBox[i]) > 0.14)) return '';
  const area = Math.abs(signedArea(original.poly));
  if (Math.abs(original.area - area) > Math.max(0.12, area * 0.04) || Math.abs(original.area - alternate.area) > area * 0.035) return '';
  const names = new Set(labels.filter(label => insideFace(original, label) && insideFace(alternate, label)).map(label => label.t));
  if (names.size !== 1 || overlapCoverage(original.poly, box, alternate.poly).fraction < 0.97 ||
      overlapCoverage(alternate.poly, otherBox, original.poly).fraction < 0.97 || perimeterSupport(original.poly, segments, box) < 0.9) return '';
  return names.values().next().value;
}

export function floorReadingFaces(faces, texts) {
  const labels = joinTexts(texts).texts.filter(floorReadingLabel);
  return faces.filter(face => !face.hand && !face.recoveredOpen && face.poly?.length >= 3 &&
    face.area >= 12 && face.area <= 160 && labels.some(label => insideFace(face, label)));
}

export function compareFloorReadings(selected, standard, alternate, segments, texts, scope) {
  if (!scope || !selected?.poly?.length || selected.hand || selected.recoveredOpen || !texts?.length) return null;
  const labels = joinTexts(texts).texts.map(text => ({ ...text, t: text.t.normalize('NFKC').trim() }));
  const room = labels.filter(floorReadingLabel)
    .filter(text => insideFace(selected, text));
  if (room.length !== 1) return null;
  const candidates = variant => variant.faces.filter(face => !face.hand && !face.recoveredOpen && face.poly?.length >= 3 &&
    face.area >= 12 && face.area <= 160 && withinSheet(faceBounds(face.poly), scope) && insideFace(face, room[0]) &&
    variant.analysis?.marks?.[face.i]?.s !== 'out');
  const originals = candidates(standard), alternatives = candidates(alternate);
  if (originals.length !== 1 || alternatives.length !== 1) return null;
  const [original] = originals, [alternative] = alternatives;
  if ((original !== selected && alternative !== selected) || alternative.area - original.area < 2 || alternative.area > original.area * 1.35) return null;

  const rings = [original.poly, alternative.poly];
  const graph = buildPlanarGraph(rings.flatMap(polygon => polygon.map(([x1, y1], i) => {
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    return { x1, y1, x2, y2 };
  })), { snapTolerance: 0.001 });
  const furnitureText = labels.filter(({ t }) => /受付カウンター|パンフレットスタンド|書棚|椅子|イス|デスク|収納棚|キャビネット/.test(t));
  const structuralText = labels.filter(({ t }) => /^(?:PS|EPS|DS|EV|階段(?:室)?|トイレ|機械室|倉庫)$/i.test(t));
  const kept = [], furniture = [], stairs = [], other = [];
  let shared = 0;
  for (const cell of graph.faces) {
    const poly = cell.points.map(({ x, y }) => [x, y]);
    const point = faceInteriorPoint(poly);
    const inStandard = pip(...point, original.poly), inAlternate = pip(...point, alternative.poly);
    if (inStandard) {
      kept.push(cell);
      if (inAlternate) shared += cell.area;
      continue;
    }
    if (!inAlternate || cell.area < 0.15) continue;
    if (hasStairTreads(poly, segments)) { stairs.push({ poly, area: cell.area }); continue; }
    const near = ({ x, y }) => pip(x, y, poly) || nearOutline([x, y], poly, 0.18);
    if (cell.area <= 5 && furnitureText.some(near) && !structuralText.some(near)) {
      kept.push(cell); furniture.push({ poly, area: cell.area });
    } else other.push({ poly, area: cell.area });
  }
  if (shared < Math.abs(signedArea(original.poly)) * 0.9 || !stairs.length || !furniture.length) return null;
  const points = outlineOfCells(graph, kept);
  if (!points) return null;
  const support = perimeterSupport(points, segments, faceBounds(points));
  if (support < 0.85) return null;
  // Reject changes that would absorb another separately detected room in either reading.
  for (const [variant, source] of [[standard, original], [alternate, alternative]]) {
    for (const face of variant.faces) {
      if (face === source || !face.poly?.length || face.area >= source.area || face.area < 0.3) continue;
      const box = faceBounds(face.poly);
      if (!withinSheet(box, scope)) continue;
      const [x, y] = faceInteriorPoint(face.poly);
      if (pip(x, y, points) && !pip(x, y, source.poly)) return null;
    }
  }
  const area = Math.abs(signedArea(points));
  const perim = points.reduce((sum, [x, y], i) => {
    const [a, b] = points[(i + 1) % points.length];
    return sum + Math.hypot(x - a, y - b);
  }, 0);
  const unresolvedArea = other.reduce((sum, patch) => sum + patch.area, 0);
  const automatic = support >= 0.88 && unresolvedArea <= Math.min(1.6, area * 0.04);
  return { original, alternative, room: room[0], points, area, perim, furniture, stairs, other,
    automatic, openings: targetDoorRuns({ 0: alternate.open?.[alternative.i] || [] }, points) };
}

function officeLabels(texts) {
  const labels = joinTexts(texts).texts.map(text => ({ ...text, t: text.t.normalize('NFKC').trim() }));
  return {
    office: labels.filter(({ t }) => /^(?:事務(?:所|室|スペース)?|オフィス|.+課[・･]事務)$/.test(t)),
    furnishing: labels.filter(({ t }) => /^(?:書棚|複合機|[ィイ]ス|椅子|受付カウンター|接客ブース|Interlink-R|T\d{3,4}|.*(?:デスク|テーブル|キャビネット|デスクパネル))$/.test(t)),
    enclosedRoom: labels.filter(({ t }) => /^(?:PS|EPS|DS|EV|階段(?:室)?|トイレ|[男女]子トイレ|機械室|倉庫)$/i.test(t))
  };
}

const insideFace = (face, { x, y }) => pip(x, y, face.poly);

export function withoutContainedFurniture(plan, sheets, texts, protectedIds, openings, fixtures) {
  if (!texts?.length || !sheets.length) return plan;
  const { office, furnishing, enclosedRoom } = officeLabels(texts);
  const furnitureNames = furnishing.filter(text => !/^T\d/.test(text.t));
  if (!office.length || !furnitureNames.length) return plan;
  const removed = new Set();
  for (const outer of plan.faces) {
    if (outer.area < 12 || outer.area > 160 || outer.hand || !outer.poly?.length ||
        !office.some(text => insideFace(outer, text))) continue;
    const box = faceBounds(outer.poly);
    const matching = sheets.filter(sheet => sheet.kind !== 'table' && withinSheet(box, sheet.box));
    if (matching.length !== 1 || perimeterSupport(outer.poly, plan.segs || [], box) < 0.9) continue;
    for (const inner of plan.faces) {
      if (inner === outer || inner.hand || inner.name || protectedIds.has(inner.i) ||
          !inner.poly?.length || inner.area > 10 || inner.area > outer.area * 0.2 ||
          (openings?.[inner.i] || []).some(run => run.ty === 'd')) continue;
      const bounds = faceBounds(inner.poly);
      if (!withinSheet(bounds, box) || !inner.poly.every(([x, y]) => pip(x, y, outer.poly))) continue;
      if (enclosedRoom.some(text => insideFace(inner, text) || nearOutline([text.x, text.y], inner.poly, 0.12)) ||
          (fixtures || []).some(fixture => fixture.t !== 'other' && fixture.b?.length === 4 && pip(
            (fixture.b[0] + fixture.b[2]) / 2, (fixture.b[1] + fixture.b[3]) / 2, inner.poly))) continue;
      if (!furnitureNames.some(text => insideFace(inner, text) || nearOutline([text.x, text.y], inner.poly, 0.45))) continue;
      if (overlapCoverage(inner.poly, bounds, outer.poly).fraction === 1) removed.add(inner.i);
    }
  }
  // Outer already includes these polygons. Adding their area would count the same floor twice.
  return removed.size ? { ...plan, faces: plan.faces.filter(face => !removed.has(face.i)) } : plan;
}

export function repairOfficeFaces(plan, alternate, sheets, texts, protectedIds, marks = {}, { reviewAt } = {}) {
  if (!alternate?.faces?.length || !texts?.length || !sheets.length) return plan;
  const { office, furnishing, enclosedRoom } = officeLabels(texts);
  if (!office.length) return plan;
  const candidates = alternate.faces.filter(face => face.area >= 12 && face.area <= 160 &&
    face.poly?.length >= 3 && alternate.analysis?.marks?.[face.i]?.s !== 'out' &&
    (!reviewAt || pip(...reviewAt, face.poly)));
  const transferred = reviewAt ? [] : sameFloorOfficeCandidates(candidates, sheets, office);
  let faces = plan.faces;
  for (const source of [...transferred, ...candidates]) {
    let candidate = source;
    const roomLabel = office.find(text => insideFace(candidate, text));
    const structures = enclosedRoom.filter(text => insideFace(candidate, text));
    if (!roomLabel || furnishing.filter(text => insideFace(candidate, text)).length < 2) continue;
    const bounds = faceBounds(candidate.poly);
    const scoped = sheets.filter(sheet => withinSheet(bounds, sheet.box));
    if (scoped.length !== 1 || scoped[0].kind === 'table' || (candidate.target && scoped[0] !== candidate.target)) continue;
    let removedShaft = 0;
    if (structures.length) {
      if (candidate.target) continue;
      if (structures.some(text => !/^(?:PS|EPS|DS)$/i.test(text.t))) continue;
      const evidence = roomEvidenceInSheet(scoped[0], sheets, plan.segs || [], texts, []);
      const { boundary } = classifyRoomLines(evidence.lines, evidence.texts);
      const wallLines = boundary.map(({ line }) => line);
      let points = candidate.poly, area = Math.abs(signedArea(points));
      for (const label of structures) {
        const cut = cutShaftAtWall(points, wallLines, label);
        if (!cut) break;
        points = cut.points;
        area = cut.area;
        removedShaft += cut.removed;
      }
      if (structures.some(text => pip(text.x, text.y, points))) {
        if (!reviewAt || structures.some(text => !nearOutline([text.x, text.y], candidate.poly, 0.22))) continue;
        removedShaft = 0;
      } else {
        const peri = points.reduce((sum, [x, y], i) => {
          const [a, b] = points[(i + 1) % points.length];
          return sum + Math.hypot(x - a, y - b);
        }, 0);
        candidate = { ...candidate, poly: points, area, peri };
      }
    }
    const support = perimeterSupport(candidate.poly, plan.segs || [], bounds);
    if (support < (reviewAt || removedShaft ? 0.9 : candidate.target ? 0.89 : 0.82)) continue;

    const fragments = [], frames = new Set();
    let conflict = false;
    for (const face of faces) {
      if (!face.poly?.length) continue;
      const box = faceBounds(face.poly);
      if (box[0] >= bounds[2] || box[1] >= bounds[3] || box[2] <= bounds[0] || box[3] <= bounds[1]) continue;
      const sheetBox = scoped[0].box;
      const sheetArea = (sheetBox[2] - sheetBox[0]) * (sheetBox[3] - sheetBox[1]);
      if (!face.hand && !protectedIds.has(face.i) && marks[face.i]?.type === 'frame' &&
          face.area >= sheetArea * 0.8 && candidate.poly.every(([x, y]) => pip(x, y, face.poly))) {
        frames.add(face.i);
        continue;
      }
      const overlap = overlapCoverage(face.poly, box, candidate.poly);
      if (overlap.area < 0.1) continue;
      const rasterEdge = candidate.target && face.area <= 3 && overlap.fraction >= 0.92 &&
        overlap.area * (1 / overlap.fraction - 1) <= 0.15;
      if ((!rasterEdge && overlap.fraction < 0.985) || face.area > candidate.area * 0.35 || face.hand ||
          face.recoveredOpen || (face.name && face.name.trim() !== roomLabel.t) ||
          protectedIds.has(face.i) || !withinSheet(box, scoped[0].box)) {
        conflict = true;
        break;
      }
      fragments.push(face);
    }
    if (conflict || fragments.length < 5 || fragments.filter(face => face.area <= 5).length < 4) continue;
    const anchor = fragments.find(face => insideFace(face, roomLabel)) ||
      (reviewAt || (!candidate.target && removedShaft && support >= 0.93)
        ? fragments.reduce((a, b) => a.area > b.area ? a : b) : null);
    if (!anchor) continue;
    const runs = candidate.target ? targetDoorRuns(alternate.open, candidate.poly) : alternate.open?.[candidate.i] || [];
    const gaps = runs.filter(run => run.ty !== 'd').reduce((total, run) => total + run.len, 0);
    const openings = gaps > candidate.peri * 0.3 ? runs.filter(run => run.ty === 'd') : runs;
    const replaced = new Set(fragments.map(face => face.i));
    faces = faces.filter(face => !replaced.has(face.i) || face === anchor).map(face =>
      face === anchor ? { ...face, poly: candidate.poly, area: candidate.area, peri: candidate.peri,
        cx: roomLabel.x, cy: roomLabel.y, name: roomLabel.t, recoveredOpen: openings, officeRecovered: true,
        ...(removedShaft ? { officeShaftArea: removedShaft, officeSource: source.i, faceReview: `${anchor.i}/${source.i}` } : {}),
        ...(structures.length && !removedShaft ? { officeBoundaryLabels: [...new Set(structures.map(text => text.t))] } : {})
      } : frames.has(face.i) ? { ...face, officeFrame: true } : face);
  }
  return faces === plan.faces ? plan : { ...plan, faces };
}
