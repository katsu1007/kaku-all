/* 建物の外の区画を見分ける（かつ「外も区画になってるのやめたい。外周の線を繋げて残りは図枠外の認識にしたい」・2026-12-03）。画面に触らない。
 * 図枠の内側のような大きい区画（300㎡ 超で、中に 10㎡ 以上の区画を3つ以上囲む）がある図面だけ見る（その区画自体は返さない。
 * もともとタップ・全部選ぶから外してある）。
 * 外の帯：区画のふちから外へまっすぐ進み、越える線が1本以下のまま、区画の無い所が 3m 続けば「外に開いている」。
 *   まわりの2割以上が外に開いている区画を外とする（外壁は2本線なので、部屋からは線を2本越える）。
 *   外と見た区画に線1本だけをはさんで まわりの4割以上が接する区画も外（となりの帯へ広げる）。
 * 名前・器具・ドア・部屋名の文字のある区画、200㎡ を超える区画、手で囲んだ区画は外にしない。
 * 壁を1本線で描く図面（2本線が3割未満）ではしない。
 * 返す物：外と見た区画の i の配列 */
const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const cross = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b); return d1 * d2 <= 0 && d3 * d4 <= 0 && !(d1 === 0 && d2 === 0); };

const perOf = P => { let s = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]); return s || 1e9; };

export function outsideFaces({ faces = [], segs = [], texts = [], fixtures = [], doors = [], why = null } = {}) {
  const F = faces.filter(f => f && Number.isInteger(f.i) && f.poly && f.poly.length >= 3 && f.area > 0);
  if (F.length < 3) return [];
  const bb = new Map(F.map(f => { let a = [1e9, 1e9, -1e9, -1e9]; f.poly.forEach(p => { a = [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])]; }); return [f, a]; }));
  const inBox = (q, b) => q[0] >= b[0] && q[1] >= b[1] && q[2] <= b[2] && q[3] <= b[3];
  /* ① 図枠の内側 */
  const wrap = new Set(F.filter(f => f.area > 300 && F.filter(h => h !== f && h.area >= 10 && inBox(bb.get(h), bb.get(f))).length >= 3));
  const out = new Set();
  if (!wrap.size) return [];
  /* 線の索引（1m のマス・線が通るマスだけ） */
  const g = new Map(), add = (x, y, k) => { const key = x * 100003 + y; let a = g.get(key); if (!a) g.set(key, a = []); if (a[a.length - 1] !== k) a.push(k); };
  segs.forEach((q, k) => { if (!q) return; const L = Math.hypot(q[2] - q[0], q[3] - q[1]), n = Math.max(1, Math.ceil(L / 0.1));
    for (let t = 0; t <= n; t++) { const x = Math.floor(q[0] + (q[2] - q[0]) * t / n), y = Math.floor(q[1] + (q[3] - q[1]) * t / n); add(x, y, k); } });
  const crossN = (p, q) => { const seen = new Set(); let n = 0; const xa = Math.floor(Math.min(p[0], q[0])), xb = Math.floor(Math.max(p[0], q[0])), ya = Math.floor(Math.min(p[1], q[1])), yb = Math.floor(Math.max(p[1], q[1]));
    for (let x = xa; x <= xb; x++) for (let y = ya; y <= yb; y++) for (const k of g.get(x * 100003 + y) || []) { if (seen.has(k)) continue; seen.add(k); const s = segs[k]; if (cross(p, q, [s[0], s[1]], [s[2], s[3]])) n++; } return n; };
  /* 2本線の図面か（2本線の長さが3割以上） */
  let pl = 0, tl = 0;
  const step = Math.max(1, Math.floor(segs.length / 4000));
  for (let i = 0; i < segs.length; i += step) { const s = segs[i]; if (!s) continue; const L = Math.hypot(s[2] - s[0], s[3] - s[1]); if (L < 0.3) continue; tl += L;
    const ux = (s[2] - s[0]) / L, uy = (s[3] - s[1]) / L, mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
    let hit = false; for (const d of [0.08, 0.12, 0.18, 0.25, 0.35]) { for (const sg of [1, -1]) { if (crossN([mx, my], [mx - uy * d * sg, my + ux * d * sg]) >= 1) { hit = true; break; } } if (hit) break; }
    if (hit) pl += L; }
  if (!tl || pl < tl * 0.3) return [];
  const faceAt = (x, y, skip) => { let best = null; for (const f of F) { if (f === skip) continue; const b = bb.get(f); if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (pip(x, y, f.poly) && (!best || f.area < best.area)) best = f; } return best; };
  const fx = (fixtures || []).filter(x => x && x.b && x.t !== 'other').map(x => [(x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2]);
  const DR = (doors || []).filter(d => d && d.c);
  const ROOMTX = /室|所|庫|ホール|廊下|便所|トイレ|WC|洗面|湯沸|給湯|倉|ロッカ|更衣|事務|会議|応接|休憩|ロビー|玄関|風除|階段/;
  /* 区画の索引（2m のマス） */
  const fg = new Map();
  F.forEach(f => { if (wrap.has(f)) return; const b = bb.get(f); for (let x = Math.floor(b[0] / 2); x <= Math.floor(b[2] / 2); x++) for (let y = Math.floor(b[1] / 2); y <= Math.floor(b[3] / 2); y++) { const k = x * 100003 + y; let a = fg.get(k); if (!a) fg.set(k, a = []); a.push(f); } });
  const inFace = (x, y, skip) => { for (const f of fg.get(Math.floor(x / 2) * 100003 + Math.floor(y / 2)) || []) { if (f === skip) continue; const b = bb.get(f); if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (pip(x, y, f.poly)) return true; } return false; };
  /* 区画の外へまっすぐ進んで、区画の無い所が 3m 続く所まで、越える線が1本以下なら「外に開いている」 */
  const inWrap = (x, y) => { for (const w of wrap) { const b = bb.get(w); if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && pip(x, y, w.poly)) return true; } return false; };
  const openOut = (x, y, nx, ny, self) => { let lines = 0, free = 0, px = x, py = y;
    for (let o = 0.05; o <= 40; o += 0.1) { const qx = x + nx * o, qy = y + ny * o; lines += crossN([px, py], [qx, qy]); px = qx; py = qy;
      /* 図枠の内側の区画から出た（図枠の線まで、ほかの区画に入らずに来た）＝建物の外。建物と図枠の間が 3m 無い図面（日本モウルドの右の帯） */
      if (free >= 0.5 && !inFace(qx, qy, null) && !inWrap(qx, qy)) return true;
      if (lines > 1) return false;
      if (inFace(qx, qy, null)) { if (o > 0.6 || !pip(qx, qy, self.poly)) free = 0; if (!pip(qx, qy, self.poly)) return false; } else if ((free += 0.1) >= 3) return true; }
    return false; };
  const cand = [];
  for (const f of F) {
    if (wrap.has(f) || f.area > 200 || f.hand) continue;
    if (String(f.name || '').trim()) continue;
    if (fx.some(c => pip(c[0], c[1], f.poly)) || DR.some(d => pip(d.c[0], d.c[1], f.poly))) continue;
    if ((texts || []).some(t => t && ROOMTX.test(String(t.t || '')) && pip(t.x, t.y, f.poly))) continue;
    cand.push(f);
    const P = f.poly; let tot = 0, thin = 0;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[j], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
      let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (pip(mx + nx * 0.02, my + ny * 0.02, P)) { nx = -nx; ny = -ny; }
      const k = Math.max(1, Math.round(L / 0.5));
      for (let s = 0; s < k; s++) { const t = (s + 0.5) / k, w = L / k; tot += w; if (openOut(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, nx, ny, f)) thin += w; } }
    if (tot && thin >= tot * 0.2) { out.add(f); if (why) why.push({ i: f.i, area: Math.round(f.area * 100) / 100, thin: Math.round(thin / tot * 100) }); }
  }
  /* 外と見た区画に、線1本だけをはさんで まわりの4割以上が接する区画も外（となりの帯へ広げる。3回まで） */
  const faceAtP = (x, y, skip) => { let best = null; for (const h of fg.get(Math.floor(x / 2) * 100003 + Math.floor(y / 2)) || []) { if (h === skip) continue; const b = bb.get(h); if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (pip(x, y, h.poly) && (!best || h.area < best.area)) best = h; } return best; };
  for (let it = 0; it < 3; it++) { let grew = false;
    for (const f of cand) { if (out.has(f)) continue; const P = f.poly; let tot = 0, adj = 0;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[j], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
        let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (pip(mx + nx * 0.02, my + ny * 0.02, P)) { nx = -nx; ny = -ny; }
        const k = Math.max(1, Math.round(L / 0.5));
        for (let s = 0; s < k; s++) { const t = (s + 0.5) / k, w = L / k, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; tot += w;
          for (let o = 0.04; o <= 0.12; o += 0.04) { const h = faceAtP(x + nx * o, y + ny * o, f); if (!h) continue; if (out.has(h) && crossN([x - nx * 0.02, y - ny * 0.02], [x + nx * o, y + ny * o]) <= 1) adj += w; break; } } }
      if (tot && adj >= tot * 0.4) { out.add(f); grew = true; if (why) why.push({ i: f.i, area: Math.round(f.area * 100) / 100, adj: Math.round(adj / tot * 100) }); } }
    if (!grew) break; }
  /* 外の帯にはさまれた小さいかたまり（建物の外の階段・踊り場。かつ「区画ではない」・2026-12-06）：
   * まだ外と見ていない候補の区画を、線1本以下をはさんで接するものどうしでまとめ、まとまりの外まわりから外へ 3m まで進む。
   * 線1本以下で外の区画・区画の無い所に出る所がまわりの半分以上、部屋（外でない区画）に当たる所が3割以下で、
   * 合計 30㎡ 以下なら、まとまりごと外とする */
  const rest = cand.filter(f => !out.has(f)), inRest = new Set(rest), comp = new Map();
  const nbr = (f, x, y, nx, ny) => { for (let o = 0.04; o <= 0.12; o += 0.04) { const h = faceAtP(x + nx * o, y + ny * o, f); if (h) return crossN([x - nx * 0.02, y - ny * 0.02], [x + nx * o, y + ny * o]) <= 1 ? h : null; } return null; };
  const edges = f => { const r = [], P = f.poly; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[j], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
      let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (pip(mx + nx * 0.02, my + ny * 0.02, P)) { nx = -nx; ny = -ny; }
      const k = Math.max(1, Math.round(L / 0.3)); for (let s = 0; s < k; s++) { const t = (s + 0.5) / k; r.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, nx, ny, L / k]); } } return r; };
  rest.forEach(f => { if (comp.has(f)) return; const g = [f]; comp.set(f, g);
    for (let q = 0; q < g.length; q++) for (const [x, y, nx, ny] of edges(g[q])) { const h = nbr(g[q], x, y, nx, ny); if (h && inRest.has(h) && !comp.has(h)) { comp.set(h, g); g.push(h); } } });
  for (let it = 0; it < 4; it++) { let grew = false;
  for (const g of new Set(comp.values())) {
    if (out.has(g[0])) continue;
    if (g.reduce((s, f) => s + f.area, 0) > 30) continue;
    const mine = new Set(g); let tot = 0, outw = 0, inw = 0;
    for (const f of g) for (const [x, y, nx, ny, w] of edges(f)) {
      const h0 = nbr(f, x, y, nx, ny); if (h0 && mine.has(h0)) continue;
      tot += w; let lines = 0, px = x, py = y, free = 0, res = null;
      for (let o = 0.05; o <= 3; o += 0.1) { const qx = x + nx * o, qy = y + ny * o; lines += crossN([px, py], [qx, qy]); px = qx; py = qy;
        if (lines > 2) break;
        const h = faceAtP(qx, qy, null); if (h && (mine.has(h) || inRest.has(h))) { free = 0; continue; }
        if (h && !wrap.has(h)) { res = out.has(h) ? 'o' : lines <= 1 ? 'i' : null; break; }
        if ((free += 0.1) >= 1) { res = 'o'; break; } }
      if (res === 'o') outw += w; else if (res === 'i') inw += w; }
    if (tot && ((outw >= tot * 0.5 && inw <= tot * 0.3) || (outw >= tot * 0.4 && inw <= tot * 0.05))) { g.forEach(f => { out.add(f); inRest.delete(f); if (why) why.push({ i: f.i, area: Math.round(f.area * 100) / 100, grp: Math.round(outw / tot * 100) }); }); grew = true; }
  }
  if (!grew) break; }
  return [...out].map(f => f.i);
}
