import { dimensionBands } from './dimensions.js';

/* 1つの図枠の中に、今の図と改修の案が段になって並ぶ図面（例：左の縦の文字「現況図」「プラン③」「プラン⑤」）を段ごとの図に分ける。
 *   見出し：図枠の中（表・表題欄の外）の短い文字で、現況図・既存図・改修前／後・計画図・プラン○・○案 の形の物
 *   見出しは図枠の左の端（幅の1割以内）にある物だけ（仕上表の中の「改修後」などを見出しにしない）
 *   見出しが縦に2つ以上並ぶ（x が 1m 以内でそろい、y が 1m 以上離れる）時だけ分ける
 *   段の境目：上と下の見出しの間で、図の幅の6割以上ある横の長い線のうち一番上（段の見出しの帯の上の線）。無ければまん中
 *   出力：[{ box, title, kind, alt }]（alt：プラン③・A案のように、同じ所の案がいくつもある物） */
const BAND_LABEL = /^(現況図?|既存図?|改修前図?|改修後図?|計画図?|改修図|プラン\s*[①-⑳0-9０-９A-Za-zＡ-Ｚ]*|[A-ZＡ-Ｚ]案|案\s*[①-⑳0-9０-９A-Za-zＡ-Ｚ]+)$/;
export function splitBands(fb, texts = [], segs = [], skip = [], faces = []) {
  const inBox = (x, y, b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
  const L = texts.map(t => ({ ...t, s: String(t.t).replace(/[\s\u3000]+/g, '') }))
    .filter(t => inBox(t.x, t.y, fb) && t.x <= fb[0] + (fb[2] - fb[0]) * 0.1 && !skip.some(b => inBox(t.x, t.y, b)) && BAND_LABEL.test(t.s));
  if (L.length < 2) return null;
  /* いちばん多くそろう縦の列 */
  let col = [];
  L.forEach(a => { const c = L.filter(b => Math.abs(b.x - a.x) <= 1); if (c.length > col.length) col = c; });
  col = col.sort((p, q) => q.y - p.y).filter((t, k, A) => !k || A[k - 1].y - t.y >= 1);
  if (col.length < 2) return null;
  const w = fb[2] - fb[0];
  const longH = segs.filter(s => Math.abs(s[1] - s[3]) < 0.01 && Math.abs(s[0] - s[2]) >= w * 0.36 && Math.min(s[0], s[2]) <= col[0].x + 2);
  const spans = faces.filter(f => !f.hand && f.poly?.length >= 3).map(f => {
    const ys = f.poly.map(point => point[1]);
    return { lo: Math.min(...ys), hi: Math.max(...ys), area: f.area };
  }).filter(f => f.area >= 0.6);
  const dims = dimensionBands(segs, texts);
  const cuts = [];
  for (let k = 0; k + 1 < col.length; k++) {
    const hi = col[k].y, lo = col[k + 1].y;
    const candidates = longH.filter(line => line[1] < hi - 0.05 && line[1] > lo + 0.05);
    const score = line => {
      const y = line[1], length = Math.abs(line[2] - line[0]);
      const crossed = spans.filter(f => f.lo < y - 0.15 && f.hi > y + 0.15 && f.hi - f.lo < hi - lo).length;
      const throughDimensions = dims.some(d => d.lo + 0.05 < y && d.hi - 0.05 > y);
      return length / w - Math.min(crossed, 4) * 0.3 - (throughDimensions ? 0.6 : 0);
    };
    candidates.sort((a, b) => score(b) - score(a) || b[1] - a[1]);
    cuts.push(candidates.length ? candidates[0][1] : (hi + lo) / 2);
  }
  const kindOf = (t) => /現況|既存|改修前/.test(t) ? 'now' : 'plan';
  return col.map((t, k) => ({ box: [fb[0], k + 1 < col.length ? cuts[k] : fb[1], fb[2], k ? cuts[k - 1] : fb[3]], title: t.s, kind: kindOf(t.s), alt: /プラン\s*\S|案/.test(t.s) }));
}
export function linesInSheet(lines, box) {
  if (!box) return lines;
  const within = (x, y) => x >= box[0] - 0.001 && x <= box[2] + 0.001 &&
    y >= box[1] - 0.001 && y <= box[3] + 0.001;
  return lines.filter(([x1, y1, x2, y2]) => within(x1, y1) && within(x2, y2));
}

export const pointInSheet = ([x, y], [left, bottom, right, top], inset = 0) =>
  x > left + inset && x < right - inset && y > bottom + inset && y < top - inset;

export function roomEvidenceInSheet({ box }, sheets, lines, texts, doors) {
  const other = sheets.filter(sheet => sheet.box !== box).map(sheet => sheet.box);
  const owns = point => pointInSheet(point, box, 0.001) && !other.some(bounds => pointInSheet(point, bounds, -0.001));
  return {
    lines: lines.filter(([x, y, a, b]) => owns([x, y]) && owns([a, b]) && !other.some(([l, btm, r, t]) =>
      Math.max(x, a) >= l && Math.min(x, a) <= r && Math.max(y, b) >= btm && Math.min(y, b) <= t)),
    texts: texts.filter(({ x, y }) => owns([x, y])),
    doors: doors.filter(({ c, m, r }) => c && m && [c, m].every(owns) &&
      pointInSheet([c[0] - r, c[1] - r], box, 0.001) && pointInSheet([c[0] + r, c[1] + r], box, 0.001))
  };
}
