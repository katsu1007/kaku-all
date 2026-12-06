/* 線の役割を自動で決める（図面の「属性変更」を自動で）。画面に触らない。
 * かつ「什器を別扱いできないと販売できない」「読み込みに少し時間がかかってもいいから自動で属性を変えられるといい」（2026-11-24）。
 * 考え方（かつがくれた調査メモの Tang et al. の手順を、この図面の作りに合わせて）：
 *   1. 壁の候補：平行な2本線で、間が 6〜40cm・重なりが 40cm 以上（壁の厚みの2本線）
 *   2. 壁の候補でない線を、端が相手の線に 3cm 以内で付くかでつないで、かたまりにする（壁の線ではつながない＝壁にくっついた机も壁から離れる）
 *   3. かたまりのうち、差し渡し 6m 未満で、外接する四角を 10cm のマスで見て線が通るマスの割合（占有率）が高い物を家具とする
 *      （机・椅子・長いす・棚・ロッカーは線がぎっしり。トイレのブースの仕切り・ガラスの間仕切りは線がまばら）
 *   細長い物（短い辺 45cm 以下・長い辺 1.5m 以上）は壁の切れ端・窓・建具枠なので家具にしない
 * 入力 segs：[[x1,y1,x2,y2,まとまりの番号], …]（m）、use(i)：その線を区画探しに使っているか
 * 出力：家具と見た線の番号の配列 */
export function furnitureLines(segs, use = () => true, opt = {}) {
  const OCC = opt.occ ?? 0.50, SPAN = opt.span ?? 6, CS = 1;
  const N = segs.length, L = new Float64Array(N), ok = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const s = segs[i]; L[i] = Math.hypot(s[2] - s[0], s[3] - s[1]); ok[i] = use(i) && L[i] > 0.005 ? 1 : 0; }
  /* 線の外枠のマス目（1m） */
  const grid = new Map(), put = (k, gx, gy) => { const key = gx * 100003 + gy; let v = grid.get(key); if (!v) grid.set(key, v = []); v.push(k); };
  for (let i = 0; i < N; i++) { if (!ok[i]) continue; const s = segs[i];
    const a = Math.floor((Math.min(s[0], s[2]) - 0.45) / CS), b = Math.floor((Math.max(s[0], s[2]) + 0.45) / CS), c = Math.floor((Math.min(s[1], s[3]) - 0.45) / CS), d = Math.floor((Math.max(s[1], s[3]) + 0.45) / CS);
    if ((b - a + 1) * (d - c + 1) > 900) continue; for (let gx = a; gx <= b; gx++) for (let gy = c; gy <= d; gy++) put(i, gx, gy); }
  const near = i => { const s = segs[i], out = new Set(), a = Math.floor(Math.min(s[0], s[2]) / CS), b = Math.floor(Math.max(s[0], s[2]) / CS), c = Math.floor(Math.min(s[1], s[3]) / CS), d = Math.floor(Math.max(s[1], s[3]) / CS);
    if ((b - a + 1) * (d - c + 1) > 900) return out; for (let gx = a; gx <= b; gx++) for (let gy = c; gy <= d; gy++) { const v = grid.get(gx * 100003 + gy); if (v) v.forEach(j => out.add(j)); } return out; };
  /* 1. 壁の候補（どちらの線も 90cm 以上。机の引き出し・棚板の短い平行な線を壁と見ないため） */
  const wall = new Uint8Array(N);
  for (let i = 0; i < N; i++) { if (!ok[i] || L[i] < 0.9) continue; const s = segs[i], ux = (s[2] - s[0]) / L[i], uy = (s[3] - s[1]) / L[i];
    for (const j of near(i)) { if (j === i || !ok[j] || L[j] < 0.9) continue; const t = segs[j];
      if (Math.abs(ux * (t[3] - t[1]) - uy * (t[2] - t[0])) / L[j] > 0.03) continue;
      const dd = Math.abs((t[0] - s[0]) * uy - (t[1] - s[1]) * ux); if (dd < 0.06 || dd > 0.40) continue;
      const t1 = (t[0] - s[0]) * ux + (t[1] - s[1]) * uy, t2 = (t[2] - s[0]) * ux + (t[3] - s[1]) * uy;
      if (Math.min(L[i], Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)) >= 0.4) { wall[i] = 1; wall[j] = 1; break; } } }
  /* 1b. 間仕切り：壁の候補に両端が付いている線（3cm 以内）は壁と同じに扱う。薄い2本線（軽い間仕切り・ガラス）や1本線の仕切りも、
   *     壁と壁の間を区切っていれば残す（机・棚は壁から浮いているか、片方しか付いていない）。付いた線からさらに広げる（4回まで） */
  const segD0 = (x, y, t) => { const dx = t[2] - t[0], dy = t[3] - t[1], l2 = dx * dx + dy * dy; let u = l2 ? ((x - t[0]) * dx + (y - t[1]) * dy) / l2 : 0; u = Math.max(0, Math.min(1, u)); return Math.hypot(x - t[0] - u * dx, y - t[1] - u * dy); };
  const touchW = (x, y, i) => { for (const j of near(i)) { if (j === i || !wall[j]) continue; if (segD0(x, y, segs[j]) <= 0.03) return true; } return false; };
  for (let it = 0; it < 4; it++) { let ch = false;
    for (let i = 0; i < N; i++) { if (!ok[i] || wall[i] || L[i] < 0.3) continue; const s = segs[i];
      if (touchW(s[0], s[1], i) && touchW(s[2], s[3], i)) { wall[i] = 2; ch = true; } }
    if (!ch) break; }
  /* 2. 壁の候補でない線のかたまり */
  const par = new Int32Array(N); for (let i = 0; i < N; i++) par[i] = i;
  const fd = k => { while (par[k] !== k) { par[k] = par[par[k]]; k = par[k]; } return k; };
  const segD = (x, y, t) => { const dx = t[2] - t[0], dy = t[3] - t[1], l2 = dx * dx + dy * dy; let u = l2 ? ((x - t[0]) * dx + (y - t[1]) * dy) / l2 : 0; u = Math.max(0, Math.min(1, u)); return Math.hypot(x - t[0] - u * dx, y - t[1] - u * dy); };
  for (let i = 0; i < N; i++) { if (!ok[i] || wall[i]) continue; const s = segs[i];
    for (const j of near(i)) { if (j === i || !ok[j] || wall[j]) continue; const t = segs[j];
      if (segD(s[0], s[1], t) <= 0.03 || segD(s[2], s[3], t) <= 0.03 || segD(t[0], t[1], s) <= 0.03 || segD(t[2], t[3], s) <= 0.03) { const a = fd(i), b = fd(j); if (a !== b) par[a] = b; } } }
  const G = new Map(); for (let i = 0; i < N; i++) { if (!ok[i] || wall[i]) continue; const r = fd(i); let v = G.get(r); if (!v) G.set(r, v = []); v.push(i); }
  /* 3. 家具のかたまり */
  const out = [];
  G.forEach(ids => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    ids.forEach(i => { const s = segs[i]; x0 = Math.min(x0, s[0], s[2]); y0 = Math.min(y0, s[1], s[3]); x1 = Math.max(x1, s[0], s[2]); y1 = Math.max(y1, s[1], s[3]); });
    const w = x1 - x0, h = y1 - y0, lo = Math.min(w, h), hi = Math.max(w, h);
    if (hi >= SPAN || hi < 0.25) return;
    if (lo <= 0.45 && hi >= 1.5) return;                       // 細長い物（壁の切れ端・窓・建具枠・ブースの仕切り1枚）
    /* 2本の別々の壁の線の間をつなぐかたまり（扉・引き戸・建具枠・間仕切り）は残す。付く所が 50cm 以上離れた別の壁の線 2本以上（机は1本の壁に寄せるだけ） */
    { const hits = []; ids.forEach(i => { const t = segs[i]; [[t[0], t[1]], [t[2], t[3]]].forEach(([x, y]) => { for (const j of near(i)) { if (j === i || !wall[j]) continue; if (segD0(x, y, segs[j]) <= 0.03) { hits.push([j, x, y]); break; } } }); });
      if (hits.some((a, k) => hits.some((b, m) => m > k && a[0] !== b[0] && Math.hypot(a[1] - b[1], a[2] - b[2]) >= 0.5))) return; }
    /* 壁に付いた線の少ない小さいかたまり（6本以下）は袖壁・小便器の仕切り・壁の端の小口（机は椅子や引き出しの線が多い） */
    if (ids.length <= 6 && ids.some(i => { const t = segs[i]; return touchW(t[0], t[1], i) || touchW(t[2], t[3], i); })) return;
    /* 水まわりの器具（便器・小便器・洗面台など）のそば 50cm にかかるかたまりは外さない（トイレのブースの仕切り・器具そのもの） */
    if ((opt.keepBoxes || []).some(b => b[0] - 0.5 <= x1 && b[2] + 0.5 >= x0 && b[1] - 0.5 <= y1 && b[3] + 0.5 >= y0)) return;
    const C = 0.1, nx = Math.max(1, Math.ceil(w / C)), ny = Math.max(1, Math.ceil(h / C)), hit = new Uint8Array(nx * ny);
    ids.forEach(i => { const s = segs[i], n = Math.max(1, Math.ceil(L[i] / (C / 2)));
      for (let k = 0; k <= n; k++) { const x = s[0] + (s[2] - s[0]) * k / n, y = s[1] + (s[3] - s[1]) * k / n;
        const cx = Math.min(nx - 1, Math.max(0, Math.floor((x - x0) / C))), cy = Math.min(ny - 1, Math.max(0, Math.floor((y - y0) / C))); hit[cy * nx + cx] = 1; } });
    let c = 0; for (let k = 0; k < hit.length; k++) c += hit[k];
    if (c / hit.length >= OCC) ids.forEach(i => out.push(i));
  });
  return out;
}

/* ロッカー・棚の列の線（かつ「基本的にはやり替えるで拾って。やらないなら区画ではないボタン」・2026-12-02）。
 * 壁にくっついたロッカーの列は、上の家具の見分けでは壁の一部に見えて外れず、更衣室が箱と通路の区画に細かく割れる。
 * 線の形で見つける（レイヤーは見ない＝同じレイヤーの仕切りの壁を巻き込まない）：
 *   前の面＝縦か横の線（1〜12m）。その線から同じ側へ直角に出る短い線（仕切り。30〜110cm・端が前の面に 3cm 以内）が
 *   3本以上、そろった奥行（ばらつき 5cm 以内）で、間かく 28〜70cm（中央の値・ばらつき 4割以内）で並ぶ物。
 *   外すのは前の面と仕切り。後ろの面（壁＝平行な2本線の片方）は残す。水まわりの器具の箱にかかる列（ブース・流し台）は外さない
 * 入力 segs：[[x1,y1,x2,y2,…], …]（m）、use(i)：区画探しに使っている線か。出力：外す線の番号 */
export function lockerLines(segs, use = () => true, opt = {}) {
  const N = segs.length, out = new Set(), keep = opt.keepBoxes || [];
  const H = [], V = [];
  for (let i = 0; i < N; i++) { if (!use(i)) continue; const s = segs[i], dx = Math.abs(s[2] - s[0]), dy = Math.abs(s[3] - s[1]);
    if (dy <= 0.01 && dx >= 0.05) H.push(i); else if (dx <= 0.01 && dy >= 0.05) V.push(i); }
  /* 端の位置の表（10cm のマス） */
  const ends = new Map(), ek = (x, y) => Math.floor(x / 0.1) * 100003 + Math.floor(y / 0.1);
  const addEnd = (i, x, y) => { const k = ek(x, y); let a = ends.get(k); if (!a) ends.set(k, a = []); a.push([i, x, y]); };
  for (const i of [...H, ...V]) { const s = segs[i]; addEnd(i, s[0], s[1]); addEnd(i, s[2], s[3]); }
  const endsNear = (x, y) => { const r = []; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const a = ends.get(ek(x + dx * 0.1, y + dy * 0.1)); if (a) r.push(...a); } return r; };
  const scan = (fronts, horiz) => {
    for (const f of fronts) { const s = segs[f], len = horiz ? Math.abs(s[2] - s[0]) : Math.abs(s[3] - s[1]); if (len < 1 || len > 12) continue;
      const c = horiz ? s[1] : s[0], lo = Math.min(horiz ? s[0] : s[1], horiz ? s[2] : s[3]), hi = Math.max(horiz ? s[0] : s[1], horiz ? s[2] : s[3]);
      /* 前の面の上の点に端がある、直角の短い線（仕切り） */
      const side = { 1: [], '-1': [] }, seen = new Set();
      for (let t = lo; t <= hi + 1e-9; t += 0.08) { const p = horiz ? [t, c] : [c, t];
        for (const [j, x, y] of endsNear(p[0], p[1])) { if (j === f || seen.has(j)) continue; const q = segs[j];
          const perp = horiz ? Math.abs(q[2] - q[0]) <= 0.01 : Math.abs(q[3] - q[1]) <= 0.01; if (!perp) continue;
          const at = horiz ? x : y, off = horiz ? y - c : x - c; if (Math.abs(off) > 0.03 || at < lo - 0.03 || at > hi + 0.03) continue;
          const other = horiz ? (Math.abs(q[1] - y) < 1e-6 ? q[3] : q[1]) : (Math.abs(q[0] - x) < 1e-6 ? q[2] : q[0]);
          const d = other - c, ad = Math.abs(d); if (ad < 0.3 || ad > 1.1) continue;
          seen.add(j); side[d > 0 ? 1 : -1].push([j, at, ad]); } }
      for (const sd of [1, -1]) { const D = side[sd]; if (D.length < 3) continue;
        const deps = D.map(d => d[2]).sort((a, b) => a - b), md = deps[deps.length >> 1], sel = D.filter(d => Math.abs(d[2] - md) <= 0.05);
        if (sel.length < 3) continue;
        const pos = [...new Set(sel.map(d => Math.round(d[1] * 100)))].sort((a, b) => a - b), gaps = pos.slice(1).map((v, k) => (v - pos[k]) / 100);
        if (gaps.length < 2) continue;
        const gm = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1];
        if (gm < 0.28 || gm > 0.7 || gaps.filter(g => Math.abs(g - gm) <= gm * 0.4).length < gaps.length * 0.7) continue;
        /* 列の範囲（前の面と奥行の間） */
        const a0 = Math.min(...sel.map(d => d[1])), a1 = Math.max(...sel.map(d => d[1])), b0 = Math.min(c, c + sd * md), b1 = Math.max(c, c + sd * md);
        const box = horiz ? [a0, b0, a1, b1] : [b0, a0, b1, a1];
        if (keep.some(b => b[0] - 0.3 <= box[2] && b[2] + 0.3 >= box[0] && b[1] - 0.3 <= box[3] && b[3] + 0.3 >= box[1])) continue;
        /* 前の面が壁の2本線の片方（6〜40cm 離れて平行な線が半分以上重なる）なら、それは後ろの壁なので残す */
        const pairLine = (horiz ? H : V).some(k => { if (k === f) return false; const q = segs[k], cc = horiz ? q[1] : q[0], d = Math.abs(cc - c); if (d < 0.06 || d > 0.4) return false;
          const l0 = Math.min(horiz ? q[0] : q[1], horiz ? q[2] : q[3]), l1 = Math.max(horiz ? q[0] : q[1], horiz ? q[2] : q[3]); return Math.min(l1, hi) - Math.max(l0, lo) >= (hi - lo) * 0.5; });
        if (!pairLine) out.add(f); sel.forEach(d => out.add(d[0])); } } };
  scan(H, true); scan(V, false);
  return [...out];
}
