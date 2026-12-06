/* 壁の線が無い境目で割れた区画をまとめる（かつ「線に沿ってなくてカクカク」・2026-12-01）。画面に触らない。
 *
 * 机・椅子の線と、すき間をふさぐ処理（RG.gap）で、壁の無い広い所が2つ以上の区画に割れることがある。その境目は線の無い所を
 * マス目でなぞるので、ガタガタになる（日本モウルドの事務室）。
 * となりどうしの区画の境目を 20cm おきに見て、境目を横切る図面の線が無い所（線の無い境目）が長く続く組をまとめる。
 * 線の無い境目は、続いた所が 1.2m 以上あること（短い開口がいくつも並ぶ境目は数えない）。2つの区画の間にドア（開口の一覧の扉）がある時はまとめない。
 * 広い所の中に浮いた 3㎡ 以下の切れ端は、まわりの6割以上が線の無い境目ならまとめる。
 * まとめない：線の無い境目が 2m 未満・境目の半分未満（浮いた切れ端は除く）、ドアの円弧のそば、違う部屋名、どちらにも便器（ブース）、
 * 階段（名前・文字）、広すぎる所（1つ 200㎡ 超・まとめて 500㎡ 超）、ほかの区画をいくつも囲む区画（図枠の内側）、手で囲んだ区画。
 * まとめた形は、区画をマスに塗って間のすき間（30cm まで）を埋め、外まわりをなぞって作る。広さは区画の合計。
 * 元の区画は split に覚えるので「細かい区画に分ける」で戻せる */

const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const polyA = P => { let s = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return Math.abs(s) / 2; };
const cross = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b); return d1 * d2 <= 0 && d3 * d4 <= 0 && !(d1 === 0 && d2 === 0); };
const STAIR = /階段|上り|下り|^UP$|^DN$/i;

/* 線の索引（1m のマス） */
function segIndex(segs) {
  const g = new Map();
  const add = (x, y, k) => { const key = x * 100003 + y; let a = g.get(key); if (!a) g.set(key, a = []); if (a[a.length - 1] !== k) a.push(k); };
  (segs || []).forEach((q, k) => { if (!q) return; const x0 = Math.floor(Math.min(q[0], q[2])), x1 = Math.floor(Math.max(q[0], q[2])), y0 = Math.floor(Math.min(q[1], q[3])), y1 = Math.floor(Math.max(q[1], q[3]));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= 16) { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) add(x, y, k); return; }
    /* 長い線は、線が通るマス（とそのとなり）だけに入れる */
    const L = Math.hypot(q[2] - q[0], q[3] - q[1]), n = Math.ceil(L / 0.25);
    for (let t = 0; t <= n; t++) { const x = q[0] + (q[2] - q[0]) * t / n, y = q[1] + (q[3] - q[1]) * t / n, cx = Math.floor(x), cy = Math.floor(y); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) add(cx + dx, cy + dy, k); } });
  return (p, q) => { const xa = Math.floor(Math.min(p[0], q[0])), xb = Math.floor(Math.max(p[0], q[0])), ya = Math.floor(Math.min(p[1], q[1])), yb = Math.floor(Math.max(p[1], q[1]));
    for (let x = xa; x <= xb; x++) for (let y = ya; y <= yb; y++) for (const k of g.get(x * 100003 + y) || []) { const s = segs[k]; if (!s) continue; if (cross(p, q, [s[0], s[1]], [s[2], s[3]])) return true; }
    return false; };
}

/* いくつかの形を1つにする：マスに塗って、ほかの形とのすき間（gap まで）を埋め、外まわりをなぞる */
export function polyUnion(polys, gap = 0.3) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  polys.forEach(P => P.forEach(p => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }));
  const span = Math.max(x1 - x0, y1 - y0); let cs = Math.max(0.03, span / 1200);
  x0 -= gap + cs * 2; y0 -= gap + cs * 2; x1 += gap + cs * 2; y1 += gap + cs * 2;
  const W = Math.ceil((x1 - x0) / cs), H = Math.ceil((y1 - y0) / cs);
  const lab = new Int16Array(W * H).fill(-1);
  polys.forEach((P, k) => { /* 横に切って塗る */
    for (let j = 0; j < H; j++) { const y = y0 + (j + 0.5) * cs, xs = [];
      for (let i = 0, m = P.length - 1; i < P.length; m = i++) { const a = P[i], b = P[m]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
      xs.sort((a, b) => a - b);
      for (let t = 0; t + 1 < xs.length; t += 2) { const i0 = Math.max(0, Math.ceil((xs[t] - x0) / cs - 0.5)), i1 = Math.min(W - 1, Math.floor((xs[t + 1] - x0) / cs - 0.5)); for (let i = i0; i <= i1; i++) lab[j * W + i] = k; } } });
  /* すき間を埋める：塗っていないマスの左右（上下）gap 以内に、違う形のマスがあれば塗る */
  const R = Math.max(1, Math.round(gap / cs)), fill = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { if (lab[j * W + i] >= 0) continue;
    let l = -1, r = -1, u = -1, d = -1, dl = 0, dr = 0, du = 0, dd = 0;
    for (let t = 1; t <= R && i - t >= 0; t++) if (lab[j * W + i - t] >= 0) { l = lab[j * W + i - t]; dl = t; break; }
    for (let t = 1; t <= R && i + t < W; t++) if (lab[j * W + i + t] >= 0) { r = lab[j * W + i + t]; dr = t; break; }
    for (let t = 1; t <= R && j - t >= 0; t++) if (lab[(j - t) * W + i] >= 0) { u = lab[(j - t) * W + i]; du = t; break; }
    for (let t = 1; t <= R && j + t < H; t++) if (lab[(j + t) * W + i] >= 0) { d = lab[(j + t) * W + i]; dd = t; break; }
    if ((l >= 0 && r >= 0 && l !== r && dl + dr <= R + 1) || (u >= 0 && d >= 0 && u !== d && du + dd <= R + 1)) fill[j * W + i] = 1; }
  const on = (i, j) => i >= 0 && j >= 0 && i < W && j < H && (lab[j * W + i] >= 0 || fill[j * W + i]);
  /* ふちの辺を集めて輪にする（左手に中） */
  const nxt = new Map(), key = (i, j) => i * 65536 + j;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { if (!on(i, j)) continue;
    if (!on(i, j - 1)) nxt.set(key(i, j), key(i + 1, j));
    if (!on(i + 1, j)) nxt.set(key(i + 1, j) + 0.5, key(i + 1, j + 1));
    if (!on(i, j + 1)) nxt.set(key(i + 1, j + 1) + 0.25, key(i, j + 1));
    if (!on(i - 1, j)) nxt.set(key(i, j + 1) + 0.75, key(i, j)); }
  /* 角で2本出る所があるので、点ごとの出る辺の一覧にする */
  const out = new Map(); nxt.forEach((b, a) => { const s = Math.floor(a); if (!out.has(s)) out.set(s, []); out.get(s).push(b); });
  /* 角で2本出る時は、内側へ曲がる方を選ぶ（角だけで接する所を1つの輪にしない） */
  const dirOf = (a, b) => [Math.floor(b / 65536) - Math.floor(a / 65536), (b % 65536) - (a % 65536)];
  const sArea = P => { let t = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) t += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return t / 2; };
  let best = null, bestA = 0; const used = new Set(), loops = [];
  for (const [s0, lst] of out) for (const b0 of lst) { const ek = s0 + ':' + b0; if (used.has(ek)) continue;
    const L = []; let s = s0, b = b0, guard = 0;
    while (guard++ < 4e6) { used.add(s + ':' + b); L.push(s); const din = dirOf(s, b); const prev = s; s = b;
      const cs2 = (out.get(s) || []).filter(x => !used.has(s + ':' + x)); if (!cs2.length) break;
      let c = cs2[0]; if (cs2.length > 1) { const tl = cs2.find(x => { const d = dirOf(s, x); return din[0] * d[1] - din[1] * d[0] > 0; }); if (tl !== undefined) c = tl; }
      b = c; if (s === s0 && b === b0) break; void prev; }
    const P = L.map(k => [x0 + Math.floor(k / 65536) * cs, y0 + (k % 65536) * cs]); const A = sArea(P); loops.push(A); if (Math.abs(A) > bestA) { bestA = Math.abs(A); best = P; } }
  if (!best) return null;
  /* 外まわりの輪が2つ以上（角だけで接する・離れた所がある）なら、1つの形では表せないのでまとめない */
  const sg = Math.sign(sArea(best));
  if (loops.some(A => Math.sign(A) === sg && Math.abs(A) < bestA && Math.abs(A) > Math.max(0.3, bestA * 0.02))) return null;
  /* 一直線に並ぶ点を間引く（ダグラス・ポーカー法、1マス） */
  const dp = (P, eps) => { if (P.length < 4) return P; const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1; const st = [[0, P.length - 1]];
    while (st.length) { const [a, b] = st.pop(); let m = -1, md = eps; const A = P[a], B = P[b], dx = B[0] - A[0], dy = B[1] - A[1], LL = Math.hypot(dx, dy) || 1e-9;
      for (let k = a + 1; k < b; k++) { const d = Math.abs((P[k][0] - A[0]) * dy - (P[k][1] - A[1]) * dx) / LL; if (d > md) { md = d; m = k; } }
      if (m >= 0) { keep[m] = 1; st.push([a, m], [m, b]); } }
    return P.filter((_, k) => keep[k]); };
  const half = Math.floor(best.length / 2), Q = dp(best.slice(0, half + 1), cs * 1.01).concat(dp(best.slice(half).concat([best[0]]), cs * 1.01).slice(1, -1));
  return Q.map(p => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
}

export function mergeOpen({ faces, open = {}, segs = [], doors = [], fixtures = [], texts = [], minOpen = 2, minShare = 0.5, minRun = 1.2, maxOne = 200, maxSum = 500, why = null }) {
  const F = (faces || []).filter(f => f && f.poly && f.poly.length >= 3 && f.area > 0);
  const bb = new Map(F.map(f => { let a = [1e9, 1e9, -1e9, -1e9]; f.poly.forEach(p => { a = [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])]; }); return [f, a]; }));
  const faceAt = (x, y, skip) => { let best = null; for (const f of F) { if (f === skip) continue; const b = bb.get(f); if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (pip(x, y, f.poly) && (!best || f.area < best.area)) best = f; } return best; };
  const inP = f => { const b = bb.get(f); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
  const wrapsN = g => { let k = 0; const b = bb.get(g); for (const f of F) { if (f === g || f.area >= g.area) continue; const q = f.poly[0]; if (q[0] < b[0] || q[0] > b[2] || q[1] < b[1] || q[1] > b[3]) continue; const c = inP(f); if (pip(c[0], c[1], g.poly) && ++k >= 2) return true; } return false; };
  const crosses = segIndex(segs);
  const toilets = (fixtures || []).filter(x => x && x.b && (x.t === 'toilet' || x.t === 'urinal')).map(x => [(x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2]);
  const stairTx = (texts || []).filter(t => t && STAIR.test(String(t.t || '').trim()));
  const DR = (doors || []).filter(d => d && d.c && +d.r > 0);
  const nearDoor = (x, y) => DR.some(d => Math.hypot(x - d.c[0], y - d.c[1]) <= +d.r + 0.25);
  const bad = new Set(F.filter(f => f.hand || wrapsN(f) || /階段/.test(String(f.name || '')) || stairTx.some(t => pip(t.x, t.y, f.poly))));
  const pair = new Map(), pk = (a, b) => a.i < b.i ? a.i + '|' + b.i : b.i + '|' + a.i;
  const step = 0.2;
  for (const f of F) { if (bad.has(f)) continue;
    const P = f.poly, cur = new Set();
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[j], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
      let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; const k = Math.max(1, Math.round(L / step));
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (pip(mx + nx * 0.02, my + ny * 0.02, P)) { nx = -nx; ny = -ny; }
      for (let s = 0; s < k; s++) { const t = (s + 0.5) / k, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        let hitE = null, hitOpen = false; const w = L / k;
        for (const o of [0.06, 0.12, 0.2, 0.3]) { const qx = x + nx * o, qy = y + ny * o, g = faceAt(qx, qy, f); if (!g) continue; if (bad.has(g)) break;
          const key = pk(f, g); let e = pair.get(key); if (!e) pair.set(key, e = { a: f.i < g.i ? f : g, b: f.i < g.i ? g : f, s: [0, 0], o: [0, 0], run: [0, 0], best: [0, 0] });
          const side = f === e.a ? 0 : 1; e.s[side] += w; hitE = e;
          if (!crosses([x - nx * 0.02, y - ny * 0.02], [qx + nx * 0.02, qy + ny * 0.02]) && !nearDoor(x, y)) { e.o[side] += w; hitOpen = true; } break; }
        /* 線の無い境目が続く長さ（途中に線・ほかの区画が入ると切る） */
        cur.forEach(e => { const side = f === e.a ? 0 : 1; if (e === hitE && hitOpen) { e.run[side] += w; e.best[side] = Math.max(e.best[side], e.run[side]); } else e.run[side] = 0; });
        if (hitE && hitOpen) cur.add(hitE); } } }
  /* まとめる組を決める */
  const parent = new Map(F.map(f => [f, f])), find = f => { while (parent.get(f) !== f) f = parent.get(f); return f; };
  const nameOf = f => String(f.name || '').trim(), hasWc = f => toilets.some(c => pip(c[0], c[1], f.poly));
  const groupInfo = new Map(F.map(f => [f, { names: new Set(nameOf(f) ? [nameOf(f)] : []), wc: hasWc(f) }]));
  const groups0 = r => F.filter(f => find(f) === r);
  /* 組ごとに、両方から見た長さの長い方を使う（大きい区画の形は穴を持たないので、中に浮いた切れ端は切れ端の側からしか見えない） */
  const cand = [...pair.values()].map(e => ({ ...e, sh: Math.max(...e.s), op: Math.max(...e.o), cont: Math.max(...e.best) })).sort((p, q) => q.op - p.op);
  /* 2つの区画の間にドア（開口の一覧の扉）がある時は、部屋と部屋の出入口なのでまとめない */
  const edgeDist = (x, y, P) => { let m = Infinity; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[j], b = P[i], dx = b[0] - a[0], dy = b[1] - a[1], LL = dx * dx + dy * dy; let t = LL ? ((x - a[0]) * dx + (y - a[1]) * dy) / LL : 0; t = Math.max(0, Math.min(1, t)); m = Math.min(m, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)); } return m; };
  const doorBetween = (f, g) => [[f, g], [g, f]].some(([p, q]) => (open[String(p.i)] || []).some(r => r && r.ty === 'd' && Array.isArray(r.a) && Array.isArray(r.b) && edgeDist((r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2, q.poly) <= 0.35));
  for (const e of cand) {
    const r = Math.round(e.op * 10) / 10, rr = e.sh ? Math.round(e.op / e.sh * 100) : 0;
    /* 広い所の中に浮いた小さい切れ端（3㎡ 以下）は、まわりの6割以上が線の無い境目ならまとめる */
    const sm = e.a.area <= e.b.area ? e.a : e.b, smPeri = +sm.peri || sm.poly.reduce((t, q, k, P) => t + Math.hypot(q[0] - P[(k + 1) % P.length][0], q[1] - P[(k + 1) % P.length][1]), 0);
    const island = sm.area <= 3 && smPeri > 0 && e.op >= smPeri * 0.6;
    if (!island && (e.op < minOpen || e.op < e.sh * minShare || e.cont < minRun)) { if (why && e.op >= 0.5) why.push({ a: e.a.i, b: e.b.i, r: 'short ' + r + 'm ' + rr + '%' }); continue; }
    if (doorBetween(e.a, e.b)) { if (why) why.push({ a: e.a.i, b: e.b.i, r: 'door' }); continue; }
    const A = find(e.a), B = find(e.b); if (A === B) continue;
    const ga = groupInfo.get(A), gb = groupInfo.get(B);
    const names = new Set([...ga.names, ...gb.names]);
    if (names.size >= 2) { if (why) why.push({ a: e.a.i, b: e.b.i, r: 'names ' + [...names].join('/') }); continue; }
    /* 広すぎる所（1つ 200㎡ 超・まとめて 500㎡ 超）はまとめない（土地の区画・図枠の内側など、部屋ではない広い所） */
    const sa = groups0(A), sb = groups0(B);
    if (Math.max(...sa.map(f => f.area), ...sb.map(f => f.area)) > maxOne || [...sa, ...sb].reduce((t, f) => t + f.area, 0) > maxSum) { if (why) why.push({ a: e.a.i, b: e.b.i, r: 'big' }); continue; }
    if (ga.wc && gb.wc) { if (why) why.push({ a: e.a.i, b: e.b.i, r: 'booth' }); continue; }
    parent.set(B, A); groupInfo.set(A, { names, wc: ga.wc || gb.wc });
    if (why) why.push({ a: e.a.i, b: e.b.i, r: 'merge ' + r + 'm ' + rr + '%' });
  }
  const groups = new Map(); F.forEach(f => { const r = find(f); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(f); });
  const groupOf = new Map(F.map(f => [f, groups.get(find(f)).length >= 2 ? null : f]));
  /* 柱のような四角：縦横の辺だけ・縦横比 1.5 まで・長い辺 1.2m まで */
  const columnLike = g => { const b = bb.get(g), w = b[2] - b[0], h = b[3] - b[1]; if (Math.max(w, h) > 1.2 || Math.max(w, h) > Math.min(w, h) * 1.5) return false;
    return g.poly.every((p, k, P) => { const q = P[(k + 1) % P.length]; return Math.abs(q[0] - p[0]) < 0.02 || Math.abs(q[1] - p[1]) < 0.02; }); };
  const linesInside = g => { const b = bb.get(g); let n = 0; for (const q of segs || []) { if (!q) continue; const mx = (q[0] + q[2]) / 2, my = (q[1] + q[3]) / 2; if (mx < b[0] || mx > b[2] || my < b[1] || my > b[3]) continue; if (pip(mx, my, g.poly) && pip(q[0], q[1], g.poly) && pip(q[2], q[3], g.poly) && ++n >= 2) return true; } return false; };
  let next = Math.max(-1, ...(faces || []).map(f => +f.i || 0)) + 1;
  const taken = new Set(), out = [], merged = [], split = {}, op = { ...open };
  for (const mem of groups.values()) { if (mem.length < 2) continue;
    const poly = polyUnion(mem.map(f => f.poly)); if (!poly || poly.length < 3) continue;
    /* まとめた形の中に浮いた小さい切れ端（机・椅子の間。1.5㎡ 以下・名前も便器も無い・中に線が無い・柱のような四角でない）も入れる */
    const memS = new Set(mem);
    F.forEach(g => { if (memS.has(g) || taken.has(g) || bad.has(g) || g.area > 1.5 || nameOf(g) || hasWc(g) || groupOf.get(g) !== g) return;
      if (!g.poly.every(p => pip(p[0], p[1], poly))) return;
      if (columnLike(g) || linesInside(g)) { if (why) why.push({ a: g.i, b: mem[0].i, r: 'island kept' }); return; }
      mem.push(g); memS.add(g); });
    const i = next++, keepOpen = {}, runs = [];
    mem.forEach(f => { taken.add(f); const k = String(f.i); if (op[k]) { keepOpen[k] = op[k]; runs.push(...op[k]); delete op[k]; } });
    /* 開口：まとめた区画どうしの境目の物（ドアも）は外す（形の外まわりから 30cm 以内の物だけ残す）。両方の区画にあった同じ開口は1つに */
    const near = (x, y) => { let m = Infinity; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) { const p = poly[b], q = poly[a], dx = q[0] - p[0], dy = q[1] - p[1], LL = dx * dx + dy * dy; let t = LL ? ((x - p[0]) * dx + (y - p[1]) * dy) / LL : 0; t = Math.max(0, Math.min(1, t)); m = Math.min(m, Math.hypot(x - p[0] - t * dx, y - p[1] - t * dy)); } return m; };
    const seen = new Set(), keep = runs.filter(r => { if (!Array.isArray(r.a) || !Array.isArray(r.b)) return true;
      const mx = (r.a[0] + r.b[0]) / 2, my = (r.a[1] + r.b[1]) / 2; if (near(mx, my) > 0.3) return false;
      const k = r.ty + Math.round(mx * 5) + ',' + Math.round(my * 5); if (seen.has(k)) return false; seen.add(k); return true; });
    if (keep.length) op[String(i)] = keep;
    let peri = 0; for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) peri += Math.hypot(poly[a][0] - poly[b][0], poly[a][1] - poly[b][1]);
    const ch = Math.max(...mem.map(f => +f.ch || 0));
    const nf = { i, name: mem.map(nameOf).find(Boolean) || '', area: Math.round(mem.reduce((s, f) => s + f.area, 0) * 100) / 100, peri: Math.round(peri * 1000) / 1000, poly, merged: mem.map(f => f.i), openMerged: true };
    if (ch > 0) nf.ch = ch;
    out.push(nf); merged.push({ i, from: mem.map(f => f.i) }); split[i] = { faces: mem, open: keepOpen };
  }
  if (!merged.length) return { faces, open, merged: [], split: {} };
  return { faces: (faces || []).filter(f => !taken.has(f)).concat(out), open: op, merged, split };
}
