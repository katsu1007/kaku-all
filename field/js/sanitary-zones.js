import { buildPlanarGraph } from '../original/planar-geometry.js';

const between = (n, a, b) => n >= a && n <= b;
const contains = ([l, b, r, t], [x, y], pad = 0) => between(x, l - pad, r + pad) && between(y, b - pad, t + pad);
const middle = ([l, b, r, t]) => [(l + r) / 2, (b + t) / 2];
const area = ([l, b, r, t]) => (r - l) * (t - b);
const overlaps = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const round = n => Math.round(n * 1000) / 1000;
const normalize = t => String(t ?? '').normalize('NFKC').replace(/\s+/g, '');
const roomLabel = /^(?:男子|女子|男性|女性|共用)(?:トイレ|便所)$/;

function horizontalCoverage(lines, start, end, at) {
  const intervals = lines.filter(line => Math.abs(line.at - at) < .023 && line.to > start && line.from < end)
    .map(({ from, to }) => [Math.max(start, from), Math.min(end, to)]).sort(([a], [b]) => a - b);
  let frontier = start, covered = 0;
  for (const [a, b] of intervals) {
    covered += Math.max(0, b - Math.max(a, frontier));
    frontier = Math.max(frontier, b);
  }
  return covered / (end - start);
}

function axisLines(lines, side) {
  const along = 1 - side, runs = new Map();
  for (const line of lines) {
    const [fixed1, fixed2] = [line[side], line[side + 2]];
    if (Math.abs(fixed1 - fixed2) > .004) continue;
    const at = round((fixed1 + fixed2) / 2), from = Math.min(line[along], line[along + 2]), to = Math.max(line[along], line[along + 2]);
    if (to - from < .15) continue;
    runs.set([at, from, to].join(','), { at, from, to });
  }
  return [...runs.values()];
}

function roomBounds(vertical, horizontal) {
  const sides = vertical.filter(run => between(run.to - run.from, 1.7, 5.5));
  const rooms = [];
  for (const a of sides) for (const b of sides) {
    if (!between(b.at - a.at, 2.3, 9) || Math.abs(a.from - b.from) > .025 || Math.abs(a.to - b.to) > .025) continue;
    const [x, y, u, v] = [a.at, Math.max(a.from, b.from), b.at, Math.min(a.to, b.to)];
    if ([y, v].some(at => horizontalCoverage(horizontal, x, u, at) < .64)) continue;
    // Both sides of the room must be backed by a second wall face.
    if (![a, b].every((edge, i) => sides.some(wall => between((edge.at - wall.at) * (i ? -1 : 1), .08, .4) &&
      wall.from < edge.from - .075 && wall.to > edge.to + .075))) continue;
    rooms.push([x, y, u, v]);
  }
  return rooms;
}

function subzoneAtDoor(room, door, vertical, inward) {
  const [hx, hy] = door.c, [mx, my] = door.m, swing = Math.sign(my - hy) * inward;
  if (!swing || !between(door.r, .43, .82) || Math.abs(hx - mx) < .25 ||
    Math.min(Math.abs(hy - room[1]), Math.abs(hy - room[3])) < .18) return null;
  const toward = swing > 0 ? room[3] : room[1], from = Math.min(toward, hy), to = Math.max(toward, hy);
  if (!between(to - from, inward > 0 ? .83 : .45, inward > 0 ? 1.65 : 1.1)) return null;
  const sides = [room[0], room[2], ...vertical.filter(line => line.from <= from + .065 && line.to >= to - .055).map(line => line.at)]
    .filter(x => between(x, room[0], room[2])).sort((a, b) => a - b);
  const swingSide = Math.sign(mx - hx), way = swingSide * door.r;
  const left = [...sides].reverse().find(x => x <= Math.min(hx, hx + way) + .025);
  const right = sides.find(x => x >= Math.max(hx, hx + way) - .025);
  if (left == null || right == null || !between(right - left, .68, 1.7) ||
      Math.min(Math.abs(hx - left), Math.abs(hx - right)) > .47 ||
      !between(mx, left, right)) return null;
  return [left, from, right, to];
}

const isWashing = ({ t }) => ['washBasin', 'washCounter', 'slop'].includes(t);

function fixtureLoops(lines, box) {
  const local = lines.filter(([x, y, a, b]) => contains(box, [x, y]) && contains(box, [a, b]) && Math.hypot(x - a, y - b) < .66);
  if (!local.length || local.length > 4200) return [];
  const graph = buildPlanarGraph(local.map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 })), { snapTolerance: .004 });
  return graph.faces.filter(face => between(face.area, .006, .26)).map(({ points, area }) => {
    const xs = points.map(point => point.x), ys = points.map(point => point.y);
    const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    return { b, area, points: points.length, w: b[2] - b[0], h: b[3] - b[1], mid: middle(b) };
  });
}

function toiletMark(lines, [l, b, r, t]) {
  const loops = fixtureLoops(lines, [l + .015, b + .02, r - .015, t - .02]);
  const bowl = loops.filter(loop => between(loop.area, .12, .17) &&
    between(Math.min(loop.w, loop.h), .34, .42) && between(Math.max(loop.w, loop.h), .41, .51) && loop.points >= 55);
  if (bowl.length === 1) return { t: 'toilet', b: bowl[0].b };
  const narrow = loops.filter(loop => between(loop.area, .066, .101) && between(Math.min(loop.w, loop.h), .18, .24) &&
    between(Math.max(loop.w, loop.h), .40, .51) && loop.points >= 11);
  if (narrow.length !== 1) return null;
  const [rim] = narrow;
  if (rim.points < 40) return { t: 'toilet', b: rim.b };
  // For a complex toilet symbol, require a nested wall/tank outline.
  return loops.some(loop => loop !== rim && between(loop.area, .04, .062) &&
    Math.hypot(loop.mid[0] - rim.mid[0], loop.mid[1] - rim.mid[1]) < .032 &&
    loop.w < rim.w && loop.h < rim.h) ? { t: 'toilet', b: rim.b } : null;
}

function urinalMarks(lines, [l, b, r, t], subzones, fixtures) {
  const loops = fixtureLoops(lines, [l + .025, b + .045, r - .025, Math.min(t, b + .72)]);
  const marks = [];
  for (const loop of loops) {
    if (subzones.some(zone => contains(zone.box, loop.mid)) || fixtures.some(fixture => contains(fixture.b, loop.mid, .055))) continue;
    const modern = between(loop.area, .025, .042) && between(loop.w, .18, .25) && between(loop.h, .17, .25) &&
      loops.some(other => between(other.area, .012, .023) && between(other.w, .26, .34) &&
        Math.hypot(other.mid[0] - loop.mid[0], other.mid[1] - loop.mid[1]) < .07);
    const older = between(loop.area, .041, .059) && between(loop.w, .33, .43) && between(loop.h, .17, .24) &&
      loops.some(other => between(other.area, .045, .082) && between(other.w, .28, .43) &&
        Math.abs(other.mid[0] - loop.mid[0]) < .023 && between(other.mid[1] - loop.mid[1], .075, .17));
    if ((modern || older) && !marks.some(mark => contains(mark.b, loop.mid))) marks.push({ t: 'urinal', b: loop.b });
  }
  return marks;
}

// Geometry for the drawing overlay. Existing takeoff faces keep their own
// identifiers, and these bounds are never used to compute billable floor area.
export function sanitaryZones(plan, sheets, texts, doors = [], fixtures = []) {
  if (!sheets?.length || !plan?.segs?.length || !fixtures.some(isWashing)) return [];
  const labels = texts.flatMap(text => roomLabel.test(normalize(text.t)) ? [{ ...text, name: normalize(text.t) }] : []);
  const rooms = [];
  for (const sheet of sheets) {
    if (sheet.kind === 'table') continue;
    const relevant = labels.filter(label => contains(sheet.box, [label.x, label.y], .18));
    if (!relevant.length) continue;
    const washing = fixtures.filter(fixture => isWashing(fixture) && fixture.b?.length === 4 && contains(sheet.box, middle(fixture.b)));
    if (!washing.length) continue;
    const local = plan.segs.filter(([x, y, a, b]) => contains(sheet.box, [x, y], .005) && contains(sheet.box, [a, b], .005));
    const vertical = axisLines(local, 0), horizontal = axisLines(local, 1);
    const bounds = roomBounds(vertical, horizontal);
    for (const room of bounds) {
      const distance = label => Math.min(Math.abs(label.y - room[1]), Math.abs(label.y - room[3]));
      const choices = relevant.filter(label => between(label.x, room[0], room[2]) && distance(label) < 1.25)
        .sort((a, b) => distance(a) - distance(b));
      const [label, other] = choices;
      if (!label || (other && distance(other) - distance(label) < .035) ||
          !washing.some(fixture => contains(room, middle(fixture.b))) || rooms.some(other => overlaps(other.box, room))) continue;
      const localDoors = doors.filter(({ c, m }) => c && m && contains(room, c, .035) && contains(room, m));
      const subzones = [];
      for (const door of localDoors) {
        const booth = subzoneAtDoor(room, door, vertical, 1);
        if (booth && !washing.some(fixture => contains(booth, middle(fixture.b))) &&
            !subzones.some(other => overlaps(other.box, booth))) subzones.push({ kind: 'booth', box: booth });
        const service = subzoneAtDoor(room, door, vertical, -1);
        if (service && !subzones.some(other => overlaps(other.box, service))) {
          const hasSlop = washing.some(fixture => fixture.t === 'slop' && contains(service, middle(fixture.b)));
          const hasStorage = texts.some(text => /^(?:清掃|掃除)(?:道具|用具)(?:入れ|収納)$/.test(normalize(text.t)) &&
            contains(service, [text.x, text.y]));
          if (hasSlop || hasStorage) subzones.push({ kind: 'service', name: hasSlop ? 'SK区画' : '収納', box: service });
        }
      }
      if (!subzones.some(zone => zone.kind === 'booth') || subzones.reduce((sum, zone) => sum + area(zone.box), 0) > area(room) * .8) continue;
      const marked = fixtures.filter(fixture => fixture.b?.length === 4 && contains(room, middle(fixture.b)));
      const marks = subzones.filter(zone => zone.kind === 'booth')
        .filter(zone => !marked.some(fixture => fixture.t === 'toilet' && contains(zone.box, middle(fixture.b))))
        .map(zone => toiletMark(local, zone.box)).filter(Boolean);
      marks.push(...urinalMarks(local, room, subzones, marked));
      const heights = new Set(texts.filter(text => between(text.x, room[0], room[2]) && Math.abs(text.y - label.y) < .16)
        .flatMap(text => /^CH[:=≒≈]*([12]\d{3}|[34]\d{3})(?:mm)?$/i.exec(normalize(text.t))?.slice(1) || []));
      const ch = heights.size === 1 ? Number([...heights][0]) / 1000 : 0;
      rooms.push({ name: label.name, tone: /^(?:男子|男性)/.test(label.name) ? 'men' :
        /^(?:女子|女性)/.test(label.name) ? 'women' : 'shared', box: room, subzones, marks, ch });
    }
  }
  return rooms;
}
