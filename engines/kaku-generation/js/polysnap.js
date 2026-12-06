/* 区画の形を壁の線に沿わせる（かつ「線に沿ってなくてカクカク」・2026-12-01）。画面に触らない。
 *
 * 区画の形は、図面をマス目で塗ったふちをなぞって点を間引いた物なので、マスの大きさ（4〜5cm）の分だけ
 * 壁の線からずれ、間引きで角が斜めに落ちる。ここでは、ほぼ縦・横の辺をまっすぐにそろえ、近くの壁の線
 * （同じ向き・10cm 以内・辺の長さの半分以上重なる）に吸い付けてから、角を作り直す。
 * 図面の向き（傾いた図面）は、長い線の向きの多い方から決める（dominantAngle）。
 * 間引きで落ちた角（斜めの辺）は、縦横の2本のうち図面の線に乗る方に戻す。
 * 次の時は元の形のまま：戻せない斜めの辺がある（斜めの壁・曲がった壁）、直した形の広さが元から 6% 以上ずれる、
 * 辺が交差する、点が4つ未満 */

const rot = (p, c, s) => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c];
const unrot = (p, c, s) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
const area = P => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return Math.abs(a) / 2; };
const perim = P => { let s = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]); return s; };
const segX = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b); return d1 * d2 < -1e-12 && d3 * d4 < -1e-12; };
const selfX = P => { const n = P.length; for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; if (segX(P[i], P[(i + 1) % n], P[j], P[(j + 1) % n])) return true; } return false; };

/* 図面の向き：1m 以上の線の向き（90°で折り返す）を長さで重み付けして、いちばん多い角度（ラジアン、-45°〜45°） */
export function dominantAngle(segs) {
  const bins = new Float64Array(90), all = [];
  for (const q of segs || []) { if (!q) continue; const dx = q[2] - q[0], dy = q[3] - q[1], L = Math.hypot(dx, dy); if (L < 1) continue;
    let a = Math.atan2(dy, dx) * 180 / Math.PI; a = ((a % 90) + 90) % 90; bins[Math.round(a) % 90] += L; all.push([a, L]); }
  let best = 0; for (let i = 1; i < 90; i++) if (bins[i] > bins[best]) best = i;
  /* いちばん多い角度の ±1° の線の向きを、長さで重み付けしてならす */
  let sw = 0, sa = 0;
  for (const [a, L] of all) { let d = a - best; if (d > 45) d -= 90; if (d < -45) d += 90; if (Math.abs(d) <= 1) { sw += L; sa += d * L; } }
  let deg = best + (sw ? sa / sw : 0);
  if (deg > 45) deg -= 90;
  return deg * Math.PI / 180;
}

/* 線の索引（回した座標で、縦・横の線だけ。1m のマス） */
export function lineIndex(segs, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), H = [], V = [], gH = new Map(), gV = new Map();
  for (const q of segs || []) { if (!q) continue; const a = rot([q[0], q[1]], c, s), b = rot([q[2], q[3]], c, s), dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 0.1) continue;
    if (Math.abs(dy) <= L * 0.035) { const it = { c: (a[1] + b[1]) / 2, lo: Math.min(a[0], b[0]), hi: Math.max(a[0], b[0]) }; const k = Math.floor(it.c); H.push(it); if (!gH.has(k)) gH.set(k, []); gH.get(k).push(it); }
    else if (Math.abs(dx) <= L * 0.035) { const it = { c: (a[0] + b[0]) / 2, lo: Math.min(a[1], b[1]), hi: Math.max(a[1], b[1]) }; const k = Math.floor(it.c); V.push(it); if (!gV.has(k)) gV.set(k, []); gV.get(k).push(it); } }
  const near = (g, v) => [...(g.get(Math.floor(v) - 1) || []), ...(g.get(Math.floor(v)) || []), ...(g.get(Math.floor(v) + 1) || [])];
  return { c, s, nearH: v => near(gH, v), nearV: v => near(gV, v) };
}

/* 1つの形を直す。ix は lineIndex の結果。tol：吸い付ける距離（m） */
export function snapPoly(P, ix, { tol = 0.1, maxDiff = 0.06, why } = {}) {
  const no = r => { if (why) why.push(r); return P; };
  if (!P || P.length < 4) return P;
  const { c, s } = ix;
  const R = P.map(p => rot(p, c, s));
  /* 辺を 縦・横・斜め に分ける */
  const sup = (o, pos, lo, hi) => { const span = hi - lo; if (span < 0.02) return true;
    for (const L of (o === 'H' ? ix.nearH(pos) : ix.nearV(pos))) if (Math.abs(L.c - pos) <= tol * 1.2 && Math.min(L.hi, hi) - Math.max(L.lo, lo) >= span * 0.6) return true; return false; };
  const n = R.length, E = [];
  const push = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 1e-9) return;
    E.push({ a, b, L, o: Math.abs(dy) <= Math.abs(dx) * 0.18 ? 'H' : Math.abs(dx) <= Math.abs(dy) * 0.18 ? 'V' : 'D' }); };
  for (let i = 0; i < n; i++) push(R[i], R[(i + 1) % n]);
  /* 斜めの辺（間引きで角が落ちた所）は、縦横の2本に戻す。角の場所は、2本とも図面の線に乗る方。
     どちらも乗らない時は、25cm 未満の短い物だけ前の辺の向きから決める。それ以外の斜めの辺（本当の斜めの壁）は残す */
  const E2 = [];
  for (let k = 0; k < E.length; k++) { const e = E[k]; if (e.o !== 'D') { E2.push(e); continue; }
    const [a, b] = [e.a, e.b];
    const c1 = [b[0], a[1]], c2 = [a[0], b[1]];
    const s1 = sup('H', a[1], Math.min(a[0], b[0]), Math.max(a[0], b[0])) && sup('V', b[0], Math.min(a[1], b[1]), Math.max(a[1], b[1]));
    const s2 = sup('V', a[0], Math.min(a[1], b[1]), Math.max(a[1], b[1])) && sup('H', b[1], Math.min(a[0], b[0]), Math.max(a[0], b[0]));
    let c = s1 && !s2 ? c1 : s2 && !s1 ? c2 : null;
    if (!c && e.L < 0.25) { const pv = E2.length ? E2[E2.length - 1].o : 'H'; c = pv === 'V' ? c2 : c1; }
    if (!c && s1 && s2) c = c1;
    if (!c) { E2.push(e); continue; }
    for (const [p, q] of [[a, c], [c, b]]) { const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy); if (L > 1e-9) E2.push({ a: p, b: q, L, o: Math.abs(dy) < Math.abs(dx) ? 'H' : 'V' }); } }
  if (E2.some(e => e.o === 'D')) return no('diag ' + E2.filter(e => e.o === 'D').map(e => e.L.toFixed(2)).join(','));
  E.length = 0; E.push(...E2);
  /* 同じ向きが続く辺を1本にまとめる（長さで重み付けした位置）。間の短い段（12cm 未満）もまとめる */
  const runs = [];
  for (const e of E) {
    const pos = e.o === 'H' ? (e.a[1] + e.b[1]) / 2 : (e.a[0] + e.b[0]) / 2;
    const lo = e.o === 'H' ? Math.min(e.a[0], e.b[0]) : Math.min(e.a[1], e.b[1]), hi = e.o === 'H' ? Math.max(e.a[0], e.b[0]) : Math.max(e.a[1], e.b[1]);
    const last = runs[runs.length - 1];
    if (last && last.o === e.o) { last.w += e.L; last.sum += pos * e.L; last.lo = Math.min(last.lo, lo); last.hi = Math.max(last.hi, hi); }
    else runs.push({ o: e.o, w: e.L, sum: pos * e.L, lo, hi });
  }
  if (runs.length > 1 && runs[0].o === runs[runs.length - 1].o) { const f = runs.pop(); runs[0].w += f.w; runs[0].sum += f.sum; runs[0].lo = Math.min(runs[0].lo, f.lo); runs[0].hi = Math.max(runs[0].hi, f.hi); }
  runs.forEach(r => { r.pos = r.sum / r.w; });
  /* 短い段（前後が同じ向きで、間の辺が 12cm 未満）を消して前後をまとめる。4cm 以上の幅で 30cm 以上深い切れ込み（建具の枠のすき間など）は残す */
  let changed = true;
  while (changed && runs.length > 4) { changed = false;
    for (let i = 0; i < runs.length; i++) { const r = runs[i], p = runs[(i - 1 + runs.length) % runs.length], q = runs[(i + 1) % runs.length];
      if (r.w < 0.12 && p.o === q.o && p !== q && Math.abs(p.pos - q.pos) < 0.12 && (r.w < 0.04 || Math.min(p.w, q.w) < 0.3)) {
        const m = { o: p.o, w: p.w + q.w, pos: (p.pos * p.w + q.pos * q.w) / (p.w + q.w), lo: Math.min(p.lo, q.lo), hi: Math.max(p.hi, q.hi) };
        const ip = (i - 1 + runs.length) % runs.length, iq = (i + 1) % runs.length;
        const keep = runs.filter((_, k) => k !== ip && k !== i && k !== iq); keep.splice(Math.min(ip, iq === 0 ? ip : ip), 0, m);
        runs.length = 0; runs.push(...keep); changed = true; break; } } }
  /* 縦横が交互になっていない所（同じ向きが続く）は直せないので元のまま */
  for (let i = 0; i < runs.length; i++) if (runs[i].o === runs[(i + 1) % runs.length].o) return no('alt');
  if (runs.length < 4) return no('few');
  /* 近くの壁の線に吸い付ける：同じ向き・tol 以内・辺の長さの半分以上重なる線のうち、いちばん近い物 */
  for (const r of runs) {
    const cand = r.o === 'H' ? ix.nearH(r.pos) : ix.nearV(r.pos), span = r.hi - r.lo;
    let best = null, bd = tol;
    for (const L of cand) { const d = Math.abs(L.c - r.pos); if (d > bd) continue; const ov = Math.min(L.hi, r.hi) - Math.max(L.lo, r.lo); if (ov < span * 0.5) continue; best = L; bd = d; }
    if (best) r.pos = best.c;
  }
  /* 角を作り直す（縦と横の交わり） */
  const Q = [];
  for (let i = 0; i < runs.length; i++) { const a = runs[i], b = runs[(i + 1) % runs.length];
    Q.push(a.o === 'H' ? [b.pos, a.pos] : [a.pos, b.pos]); }
  const A0 = area(R), A1 = area(Q);
  if (!(A1 > 0) || Math.abs(A1 - A0) > A0 * maxDiff) return no('area ' + (A1 / A0).toFixed(3));
  if (selfX(Q)) return no('cross');
  return Q.map(p => unrot(p, c, s)).map(p => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
}

/* 区画の並びをまとめて直す。形と周りの長さ（peri）を入れ替えた新しい区画を返す（広さ area は変えない＝マス目で数えた値のまま） */
export function snapFaces(faces, segs, opt = {}) {
  const ix = lineIndex(segs, dominantAngle(segs));
  let n = 0;
  const out = (faces || []).map(f => {
    if (!f || !f.poly || f.poly.length < 4 || f.hand || f.supp) return f; /* 手で囲んだ区画・線から輪で作った区画（補足区画）は、もう線に沿っているので触らない */
    const P = snapPoly(f.poly, ix, opt); if (P === f.poly) return f;
    n++; return { ...f, poly: P, peri: Math.round(perim(P) * 1000) / 1000 };
  });
  return { faces: out, n };
}
export { perim as polyPerim };
