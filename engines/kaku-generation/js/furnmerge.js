/* 家具で割れた区画をまとめる（かつ「部屋を色つけてみよう」・2026-12-06。日本モウルド2階のラウンジ）。画面に触らない。
 *
 * ラウンジのような壁の無い広い所は、机・椅子・ソファ・人の絵の線で床がいくつもの区画に割れ、家具の下はどの区画にも入らない
 * （区画どうしが接していないので js/openmerge.js の「線の無い境目」ではまとまらない）。
 * 家具の線のかたまり（js/furndetect.js の候補）の外の四角の中を、家具ではない線（壁）を越えずにマス目でたどり、
 * 同じ家具の下でつながる区画をまとめる。家具の下のマス（どの区画にも入らない所）は床として広さに足す。
 * まとめない：便器・小便器・SK・浴槽にかかる家具（ブースの仕切りとくっつくため）、違う部屋名、どちらにも便器、階段、
 * ほかの区画をいくつも囲む区画（図枠の内側）・手で囲んだ区画・200㎡ を超える区画、まとめて 500㎡ 超。
 * 元の区画は split に覚えるので「細かい区画に分ける」で戻せる */
import { polyUnion } from './openmerge.js';

const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const STAIR = /階段|上り|下り|^UP$|^DN$/i;
const WET = new Set(['toilet', 'urinal', 'slop', 'bath']);

export function mergeByFurniture({ faces, open = {}, segs = [], clusters = [], fixtures = [], texts = [], cs = 0.05, maxOne = 200, maxSum = 500 }) {
  const F = (faces || []).filter(f => f && f.poly && f.poly.length >= 3 && f.area > 0);
  const none = { faces, open, merged: [], split: {} };
  if (!F.length) return none;
  const bbOf = P => { let a = [1e9, 1e9, -1e9, -1e9]; P.forEach(p => { a = [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])]; }); return a; };
  const bb = new Map(F.map(f => [f, bbOf(f.poly)]));
  const cOf = f => { const b = bb.get(f); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
  const wraps = g => { let k = 0; for (const f of F) { if (f === g || f.area >= g.area) continue; const c = cOf(f); if (pip(c[0], c[1], g.poly) && ++k >= 2) return true; } return false; };
  const stairTx = (texts || []).filter(t => t && STAIR.test(String(t.t || '').trim()));
  const bad = new Set(F.filter(f => f.hand || f.area > maxOne || /階段/.test(String(f.name || '')) || stairTx.some(t => pip(t.x, t.y, f.poly)) || wraps(f)));
  const big = new Set(F.filter(f => f.area > maxOne || wraps(f)));
  const wetB = (fixtures || []).filter(x => x && x.b && WET.has(x.t)).map(x => [Math.min(x.b[0], x.b[2]), Math.min(x.b[1], x.b[3]), Math.max(x.b[0], x.b[2]), Math.max(x.b[1], x.b[3])]);
  const toilets = (fixtures || []).filter(x => x && x.b && (x.t === 'toilet' || x.t === 'urinal')).map(x => [(x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2]);
  const ov = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const boxes = (clusters || []).filter(x => x && x.b && !x.door && !wetB.some(w => ov(w, x.b))).map(x => x.b);
  if (!boxes.length) return none;
  /* 家具の線：両端が家具の外の四角（2cm の余裕）の中にある線。それ以外は壁としてマスに描く */
  const inB = (b, x, y) => x >= b[0] - 0.02 && x <= b[2] + 0.02 && y >= b[1] - 0.02 && y <= b[3] + 0.02;
  /* 家具ごとに、四角の中（すぐ外 1マスまで）をたどる */
  const linkSets = [];   // [{ faces:Set<face>, cells:[[gx,gy]] }]
  for (const B of boxes) {
    const x0 = B[0] - cs * 2, y0 = B[1] - cs * 2, W = Math.ceil((B[2] - B[0]) / cs) + 5, H = Math.ceil((B[3] - B[1]) / cs) + 5;
    if (W * H > 400000) continue;
    const wall = new Uint8Array(W * H);
    for (const s of segs || []) { if (!s) continue;
      if (Math.max(s[0], s[2]) < x0 || Math.min(s[0], s[2]) > x0 + W * cs || Math.max(s[1], s[3]) < y0 || Math.min(s[1], s[3]) > y0 + H * cs) continue;
      if (boxes.some(b => inB(b, s[0], s[1]) && inB(b, s[2], s[3]))) continue;
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]), n = Math.max(1, Math.ceil(L / (cs * 0.5)));
      for (let t = 0; t <= n; t++) { const gx = Math.floor((s[0] + (s[2] - s[0]) * t / n - x0) / cs), gy = Math.floor((s[1] + (s[3] - s[1]) * t / n - y0) / cs); if (gx >= 0 && gy >= 0 && gx < W && gy < H) wall[gy * W + gx] = 1; } }
    /* マスごとの区画（いちばん小さい区画） */
    const near = F.filter(f => !big.has(f) && ov(bb.get(f), [x0, y0, x0 + W * cs, y0 + H * cs]));   // 図枠の内側などの大きい区画のマスは空いたマスとして見る
    const lab = new Int32Array(W * H).fill(-1);
    for (let gy = 0; gy < H; gy++) for (let gx = 0; gx < W; gx++) { const x = x0 + (gx + 0.5) * cs, y = y0 + (gy + 0.5) * cs; let best = -1, ba = Infinity;
      near.forEach((f, k) => { if (f.area < ba) { const b = bb.get(f); if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && pip(x, y, f.poly)) { best = k; ba = f.area; } } }); lab[gy * W + gx] = best; }
    /* 四角の中の空いたマス（壁でない・区画でない）を、つながりごとに見る。隣の区画を集める */
    const seen = new Uint8Array(W * H);
    const insideBox = (gx, gy) => gx >= 1 && gy >= 1 && gx < W - 1 && gy < H - 1;
    for (let s0 = 0; s0 < W * H; s0++) {
      if (seen[s0] || wall[s0] || lab[s0] >= 0 || !insideBox(s0 % W, Math.floor(s0 / W))) continue;
      const st = [s0], cells = [], fs = new Set(); seen[s0] = 1;
      while (st.length) { const c = st.pop(), gx = c % W, gy = (c - gx) / W; cells.push([gx, gy]);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = gx + dx, ny = gy + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const k = ny * W + nx;
          if (wall[k]) continue; if (lab[k] >= 0) { fs.add(near[lab[k]]); continue; }
          if (seen[k] || !insideBox(nx, ny)) continue; seen[k] = 1; st.push(k); } }
      if (fs.size >= 1) linkSets.push({ faces: fs, cells: cells.map(([gx, gy]) => [x0 + gx * cs, y0 + gy * cs]) });
    }
  }
  /* 家具の形そのものが区画になった所（机の島の天板が閉じて区画になる）：家具の四角の中にすっぽり入る区画 */
  const furnFace = new Set(F.filter(f => { if (bad.has(f)) return false; const b = bb.get(f); return boxes.some(B => b[0] >= B[0] - 0.05 && b[1] >= B[1] - 0.05 && b[2] <= B[2] + 0.05 && b[3] <= B[3] + 0.05); }));
  if (!linkSets.length && !furnFace.size) return none;
  /* まとめる組：家具の下でつながる区画どうし */
  const parent = new Map(F.map(f => [f, f])), find = f => { while (parent.get(f) !== f) f = parent.get(f); return f; };
  const nameOf = f => String(f.name || '').trim(), hasWc = f => toilets.some(c => pip(c[0], c[1], f.poly));
  const info = new Map(F.map(f => [f, { names: new Set(nameOf(f) ? [nameOf(f)] : []), wc: hasWc(f), area: f.area }]));
  for (const L of linkSets) { const fs = [...L.faces].filter(f => !bad.has(f)); if (fs.length < 2 || fs.length !== L.faces.size) continue;
    for (let k = 1; k < fs.length; k++) { const A = find(fs[0]), B = find(fs[k]); if (A === B) continue;
      const ga = info.get(A), gb = info.get(B), names = new Set([...ga.names, ...gb.names]);
      if (names.size >= 2 || (ga.wc && gb.wc) || ga.area + gb.area > maxSum) continue;
      parent.set(B, A); info.set(A, { names, wc: ga.wc || gb.wc, area: ga.area + gb.area }); } }
  /* 家具の形の区画だけでできた組（机の島）は、外の四角のすぐ外（10cm の帯）のマスの6割以上が同じ区画なら、その部屋に入れる
     （広い事務室でも。手で囲んだ区画・600㎡ を超える区画・部屋の名前がぶつかる時は入れない。壁ぎわの家具は壁の向こうを数えない程度の帯） */
  { const g0 = new Map(); F.forEach(f => { const r = find(f); if (!g0.has(r)) g0.set(r, []); g0.get(r).push(f); });
    for (const mem of g0.values()) { if (!mem.every(f => furnFace.has(f))) continue;
      const B = mem.map(f => bb.get(f)).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
      const memS = new Set(mem), cnt = new Map(); let n = 0;
      for (let x = B[0] - 0.1; x <= B[2] + 0.1; x += cs) for (let y = B[1] - 0.1; y <= B[3] + 0.1; y += cs) {
        if (x > B[0] - 0.02 && x < B[2] + 0.02 && y > B[1] - 0.02 && y < B[3] + 0.02) continue;
        let best = null; for (const f of F) { if (memS.has(f)) continue; const b = bb.get(f); if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if ((!best || f.area < best.area) && pip(x, y, f.poly)) best = f; }
        n++; if (best) cnt.set(best, (cnt.get(best) || 0) + 1); }
      let top = null, tn = 0; cnt.forEach((v, f) => { if (v > tn) { tn = v; top = f; } });
      if (!top || tn < n * 0.6 || top.hand || top.area > 600 || (furnFace.has(top))) continue;
      const A = find(top), Bm = find(mem[0]); if (A === Bm) continue;
      const ga = info.get(A), gb = info.get(Bm), names = new Set([...ga.names, ...gb.names]); if (names.size >= 2 || (ga.wc && gb.wc)) continue;
      parent.set(Bm, A); info.set(A, { names, wc: ga.wc || gb.wc, area: ga.area + gb.area }); } }
  const groups = new Map(); F.forEach(f => { const r = find(f); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(f); });
  /* 家具の下の床（どの家具の四角にも入る同じマスは1回だけ） */
  let next = Math.max(-1, ...(faces || []).map(f => +f.i || 0)) + 1;
  const taken = new Set(), out = [], merged = [], split = {}, op = { ...open };
  for (const mem of groups.values()) { if (mem.length < 2) continue;
    const memS = new Set(mem), cellSet = new Map();
    linkSets.forEach(L => { if (![...L.faces].every(f => memS.has(f))) return; L.cells.forEach(([x, y]) => cellSet.set(Math.round(x / cs) + ':' + Math.round(y / cs), [x, y])); });
    const rects = [...cellSet.values()].map(([x, y]) => [[x, y], [x + cs, y], [x + cs, y + cs], [x, y + cs]]);
    const poly = polyUnion([...mem.map(f => f.poly), ...rects], 0.15); if (!poly || poly.length < 3) continue;
    const i = next++, keepOpen = {}, runs = [];
    mem.forEach(f => { taken.add(f); const k = String(f.i); if (op[k]) { keepOpen[k] = op[k]; runs.push(...op[k]); delete op[k]; } });
    const nearE = (x, y) => { let m = Infinity; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) { const p = poly[b], q = poly[a], dx = q[0] - p[0], dy = q[1] - p[1], LL = dx * dx + dy * dy; let t = LL ? ((x - p[0]) * dx + (y - p[1]) * dy) / LL : 0; t = Math.max(0, Math.min(1, t)); m = Math.min(m, Math.hypot(x - p[0] - t * dx, y - p[1] - t * dy)); } return m; };
    const seenR = new Set(), keep = runs.filter(r => { if (!Array.isArray(r.a) || !Array.isArray(r.b)) return true; const mx = (r.a[0] + r.b[0]) / 2, my = (r.a[1] + r.b[1]) / 2; if (nearE(mx, my) > 0.3) return false; const k = r.ty + Math.round(mx * 5) + ',' + Math.round(my * 5); if (seenR.has(k)) return false; seenR.add(k); return true; });
    if (keep.length) op[String(i)] = keep;
    let peri = 0; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) peri += Math.hypot(poly[a][0] - poly[b][0], poly[a][1] - poly[b][1]);
    const under = cellSet.size * cs * cs, ch = Math.max(...mem.map(f => +f.ch || 0));
    /* 広さは、まとめた形の広さから中のほかの区画を引いた分を超えない（元の区画の広さに、中の机の島などがもう入っている事がある） */
    const polyA = P => { let a = 0; for (let k = 0, j = P.length - 1; k < P.length; j = k++) a += (P[j][0] + P[k][0]) * (P[j][1] - P[k][1]); return Math.abs(a) / 2; };
    const others = F.filter(g => !memS.has(g) && !big.has(g) && (c => pip(c[0], c[1], poly))(cOf(g))).reduce((t, g) => t + g.area, 0);
    const cap = polyA(poly) - others;
    let area = mem.reduce((t, f) => t + f.area, 0) + under; if (cap > 0 && area > cap) area = Math.max(cap, Math.max(...mem.map(f => f.area)));
    const nf = { i, name: mem.map(nameOf).find(Boolean) || '', area: Math.round(area * 100) / 100, peri: Math.round(peri * 1000) / 1000, poly, merged: mem.map(f => f.i), furnMerged: true, under: Math.round(under * 100) / 100 };
    if (ch > 0) nf.ch = ch;
    out.push(nf); merged.push({ i, from: mem.map(f => f.i) }); split[i] = { faces: mem, open: keepOpen };
  }
  if (!merged.length) return none;
  return { faces: (faces || []).filter(f => !taken.has(f)).concat(out), open: op, merged, split };
}
