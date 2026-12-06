import { overlapArea } from './polygonize.js';
/* 家具で割れた区画をまとめる（かつ「家具を図面から一旦外して、壁の線でどこまでが区画か分かるように」・2026-11-23）
 *
 * 今の読み取りは、机・椅子・棚の線も壁と見て床を細かく割る。新しい読み取り（試し）の区画探し（drawing.v2 の元）は、
 * 家具の線（1本線・6m未満の線のかたまり）を外して壁の線だけで区画を作る。
 * ここでは、試しの区画1つの中に今の区画が2つ以上すっぽり入っている所だけ、今の区画をその1つに置き換える（今の区画の数字は、それ以外は変えない）。
 * 試しで消えた区画（更衣室など）は今の区画のまま残る。
 *
 * まとめない所（壁を家具と見間違えた疑いがある所。分からない物はまとめない）：
 *  - 中に入る今の区画に、違う部屋名が2つ以上ある
 *  - 中に入る今の区画の2つ以上に便器・小便器がある（トイレのブース）
 *  - 試しの区画の中に、幅 55cm 以上のドアがある（ちょうつがいが中ほど、または扉の開く所が両方とも中ほど＝中の間仕切りのドア）
 *  - 階段（名前・中の文字が階段・上り・下り・UP・DN、または踏み面の列が広い所に飲み込まれる。むぎの設計）
 *  - 試しの区画の形が、中に入らないほかの区画（1㎡以上。階段・EV など）にかぶっている
 *  - 試しの区画が輪の形（外まわりの広さが区画の広さの 1.25 倍より大きい＝中に穴がある）
 *  - 中に入る今の区画の広さの合計が、試しの区画の35%に満たない・1.05 倍を超える（机の多い事務所は、今の区画が机の下を抜くので半分くらいになる・大天）
 * まとめた区画は split に元の区画と開口を覚えるので、「分ける」で元に戻せる */

const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const segD = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((x - a[0]) * dx + (y - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); };
const edgeD = (x, y, P) => { let m = Infinity; for (let i = 0, j = P.length - 1; i < P.length; j = i++) m = Math.min(m, segD(x, y, P[j], P[i])); return m; };
const polyA = P => { let s = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return Math.abs(s) / 2; };
/* 形の中に必ず入る点（L字は真ん中が外に出るので、横の線で切った一番広い所のまん中） */
export const inPt = (P) => { let ya = Infinity, yb = -Infinity; P.forEach(q => { ya = Math.min(ya, q[1]); yb = Math.max(yb, q[1]); }); let best = null, bw = -1;
  for (let t = 1; t < 8; t++) { const y = ya + (yb - ya) * t / 8, xs = []; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
    xs.sort((u, v) => u - v); for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > bw) { bw = xs[k + 1] - xs[k]; best = [(xs[k] + xs[k + 1]) / 2, y]; } }
  return best || [P[0][0], P[0][1]]; };

/* 区画の中の間仕切りのドアか。ちょうつがい c が区画の中ほど（ふちから 30cm より内）にあれば中のドア。
 * そうでない時は、円弧のまん中 m から両端（90°の扉なら ±45°）を出し、ちょうつがいと端の中点（扉の開く所か、開いた扉の所）のどちらかが、
 * 区画のふちから 20cm より内にあって、しかも中に入る今の区画の2つのふち（壁の両側）から 20cm 以内なら中のドア。
 * 幅 55cm 未満の円弧（椅子など）は見ない */
/* 線の端の位置の表（線の配列ごとに1回だけ作る）。near(x, y)：(x, y) から 5cm 以内に端がある線（10cm のマスで、まわり9マスを見る。重なりなし・元の順番） */
const END_IX = new WeakMap();
const endIndex = segs => {
  let ix = END_IX.get(segs); if (ix) return ix;
  const G = new Map(), C = 0.1, key = (x, y) => Math.floor(x / C) * 1e6 + Math.floor(y / C);
  segs.forEach((q, k) => { if (!q) return; for (const [x, y] of [[q[0], q[1]], [q[2], q[3]]]) { const kk = key(x, y); let a = G.get(kk); if (!a) G.set(kk, a = []); if (a[a.length - 1] !== k) a.push(k); } });
  ix = { near: (x, y) => { const gx = Math.floor(x / C), gy = Math.floor(y / C), got = new Set();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) (G.get((gx + i) * 1e6 + gy + j) || []).forEach(k => got.add(k));
    return [...got].sort((a, b) => a - b).map(k => segs[k]); } };
  END_IX.set(segs, ix); return ix;
};
const innerDoor = (d, P, mem, segs) => {
  if (!d || !d.c || !((+d.r || 0) >= 0.55)) return false;
  const c = d.c, inn = (x, y, g) => pip(x, y, P) && edgeD(x, y, P) > g;
  if (inn(c[0], c[1], 0.3)) return true;
  if (!d.m) return false;
  const vx = d.m[0] - c[0], vy = d.m[1] - c[1], k = Math.SQRT1_2;
  const e1 = [c[0] + (vx * k - vy * k), c[1] + (vx * k + vy * k)], e2 = [c[0] + (vx * k + vy * k), c[1] + (-vx * k + vy * k)];
  /* 扉の板の線（ちょうつがいから円弧の端までの線）がある方は開いた扉の所。もう片方が壁の開口（扉の開く所）なので、そちらだけ見る（大天の会議室：部屋の外まわりの壁の両開きの扉で、開いた板の所を中の間仕切りと見ていた） */
  /* 速さのため：線の端の位置の表（10cm のマス）で、ちょうつがい c の 5cm 以内に端がある線だけ調べる（結果は全部の線を見るのと同じ） */
  const near = segs ? endIndex(segs).near(c[0], c[1]) : [];
  const leaf = e => near.some(q => { const a = [q[0], q[1]], b = [q[2], q[3]], dd = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]);
    return (dd(a, c) <= 0.05 && dd(b, e) <= 0.1) || (dd(b, c) <= 0.05 && dd(a, e) <= 0.1); });
  let E = [e1, e2]; if (segs) { const l1 = leaf(e1), l2 = leaf(e2); if (l1 !== l2) E = [l1 ? e2 : e1]; }
  return E.some(e => { const x = (c[0] + e[0]) / 2, y = (c[1] + e[1]) / 2;
    return inn(x, y, 0.2) && mem.filter(f => edgeD(x, y, f.poly) <= 0.2).length >= 2; });
};

/* 階段の踏み面の列を探す（むぎの実測と設計・docs/from-muse-2026-11-23b.md）。
 * 長さ 0.55〜1.8m の線で、向きがそろい（3.5°以内）、長さ方向に短い方の 70% 以上重なり、間隔 18〜33cm（ばらつき 3.5cm 以内）で5本以上並ぶ物（4本だと、窓ぎわの縦の線・棚の線で誤って見つけたため・くらちゃん。4本の階段は名前・文字で止める）。
 * 重なりの条件が、机・棚の列（同じ間隔でも長さ方向にずれて並ぶ）と分ける決め手。さらに両端が 10cm 以内でそろうこと（机の木目で誤って見つけたため・くらちゃん）。返す物：[{ cx, cy, area（列の箱の広さ）, n }] */
export function treadRows(segs) {
  const C = [];
  (segs || []).forEach(s => { if (!s || s.length < 4) return; const dx = s[2] - s[0], dy = s[3] - s[1], L = Math.hypot(dx, dy); if (L < 0.55 || L > 1.8) return;
    let a = Math.atan2(dy, dx); if (a < 0) a += Math.PI; if (a >= Math.PI) a -= Math.PI;
    C.push({ s, L, a }); });
  if (C.length < 4) return [];
  const B = new Map(), bw = 3.5 * Math.PI / 180, nb = Math.ceil(Math.PI / bw);
  C.forEach((c, k) => { const b = Math.floor(c.a / bw) % nb; (B.get(b) || B.set(b, []).get(b)).push(k); });
  const rows = [], used = new Set();
  for (const [b, ks] of B) {
    const pool = [...ks, ...(B.get((b + 1) % nb) || [])];
    if (pool.length < 4) continue;
    const a0 = C[ks[0]].a, ux = Math.cos(a0), uy = Math.sin(a0), nx = -uy, ny = ux;
    const P = pool.filter(k => Math.abs(((C[k].a - a0 + Math.PI * 1.5) % Math.PI) - Math.PI / 2) <= bw).map(k => { const s = C[k].s, t1 = s[0] * ux + s[1] * uy, t2 = s[2] * ux + s[3] * uy;
      return { k, p: ((s[0] + s[2]) / 2) * nx + ((s[1] + s[3]) / 2) * ny, t0: Math.min(t1, t2), t1: Math.max(t1, t2) }; }).sort((x, y) => x.p - y.p);
    /* 踏み面は同じ幅の階段の中なので、両端がそろう（10cm 以内。机の木目・棚の線は端がばらばら） */
    const ov = (x, y) => (Math.min(x.t1, y.t1) - Math.max(x.t0, y.t0)) >= 0.7 * Math.min(x.t1 - x.t0, y.t1 - y.t0) && Math.abs(x.t0 - y.t0) <= 0.1 && Math.abs(x.t1 - y.t1) <= 0.1;
    for (let i = 0; i < P.length; i++) {
      if (used.has(P[i].k)) continue;
      const ch = [P[i]];
      for (;;) { const last = ch[ch.length - 1]; let best = null;
        for (let j = i + 1; j < P.length && P[j].p <= last.p + 0.33; j++) { const q = P[j]; if (q.p < last.p + 0.18 || used.has(q.k) || !ov(last, q)) continue;
          const want = ch.length > 1 ? (ch[ch.length - 1].p - ch[0].p) / (ch.length - 1) : null;
          if (want != null && Math.abs((q.p - last.p) - want) > 0.035) continue;
          if (!best || Math.abs(q.p - last.p - (want || 0.25)) < Math.abs(best.p - last.p - (want || 0.25))) best = q; }
        if (!best) break; ch.push(best); }
      if (ch.length < 5) continue;
      const gaps = ch.slice(1).map((q, m) => q.p - ch[m].p), g = gaps.reduce((t, v) => t + v, 0) / gaps.length;
      if (Math.max(...gaps.map(v => Math.abs(v - g))) > 0.035) continue;
      ch.forEach(q => used.add(q.k));
      const t0 = Math.min(...ch.map(q => q.t0)), t1 = Math.max(...ch.map(q => q.t1)), pc = (ch[0].p + ch[ch.length - 1].p) / 2, tc = (t0 + t1) / 2;
      rows.push({ cx: tc * ux + pc * nx, cy: tc * uy + pc * ny, area: (t1 - t0) * (ch[ch.length - 1].p - ch[0].p), n: ch.length });
    }
  }
  return rows;
}
const STAIR = /階段|上り|下り|^UP$|^DN$/i;

/* f1（今の区画）が f2（試しの区画）の中にすっぽり入るか */
const inside = (f1, f2) => {
  if (!f1.poly || f1.poly.length < 3 || !(f1.area > 0) || f1.area > f2.area * 1.02) return false;
  const q = inPt(f1.poly); if (!pip(q[0], q[1], f2.poly)) return false;
  let ok = 0; f1.poly.forEach(v => { if (pip(v[0], v[1], f2.poly) || edgeD(v[0], v[1], f2.poly) <= 0.15) ok++; });
  return ok >= f1.poly.length * 0.9;
};

/* faces・open：今の読み取りの区画と開口。v2faces・v2open：試しの区画と開口。
 * 返す物：{ faces, open, merged: [{ i, from: [元の区画の i] }], split: { 新しい i: { faces: [元の区画], open: { i: 開口 } } } } */
export function mergeSplitFaces({ faces, open = {}, v2faces = [], v2open = {}, fixtures = [], doors = [], segs = null, texts = [], why = null }) {
  const no = (f2, r) => { if (why) why.push({ i: f2.i, area: Math.round(f2.area * 10) / 10, r }); };
  const treads = segs ? treadRows(segs) : [];
  const stairTx = (texts || []).filter(t => t && STAIR.test(String(t.t || '').trim()));
  const F = (faces || []).filter(f => f && f.poly && f.poly.length >= 3);
  let next = Math.max(-1, ...(faces || []).map(f => +f.i || 0)) + 1;
  const taken = new Set(), out = [], merged = [], split = {}, op = { ...open };
  const toilets = (fixtures || []).filter(x => x && x.b && (x.t === 'toilet' || x.t === 'urinal')).map(x => [(x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2]);
  const sorted = [...(v2faces || [])].filter(f => f && f.poly && f.poly.length >= 3 && f.area > 0).sort((a, b) => b.area - a.area);
  for (const f2 of sorted) {
    if (polyA(f2.poly) > f2.area * 1.25) { no(f2, 'ring'); continue; }
    const mem = F.filter(f1 => !taken.has(f1.i) && !f1.hand && inside(f1, f2));
    if (mem.length < 2) { if (mem.length) no(f2, 'one'); continue; }
    /* 試しの区画の形が、中に入らないほかの区画（階段・EV など）までかぶっている時はまとめない */
    const memS = new Set(mem.map(f => f.i));
    if (F.some(g => !memS.has(g.i) && g.area >= 1 && g.area < f2.area && (() => { const q = inPt(g.poly); return pip(q[0], q[1], f2.poly) && edgeD(q[0], q[1], f2.poly) > 0.2; })())) { no(f2, 'cover'); continue; }
    const sum = mem.reduce((s, f) => s + f.area, 0);
    if (sum < f2.area * 0.35 || sum > f2.area * 1.05) { no(f2, 'sum ' + Math.round(sum / f2.area * 100)); continue; }
    const names = new Set(mem.map(f => String(f.name || '').trim()).filter(Boolean));
    if (names.size >= 2) { no(f2, 'names ' + [...names].join('/')); continue; }
    if (mem.filter(f => toilets.some(c => pip(c[0], c[1], f.poly))).length >= 2) { no(f2, 'booth'); continue; }
    if ((doors || []).some(d => innerDoor(d, f2.poly, mem, segs))) { no(f2, 'door'); continue; }
    /* 階段：区画の名前・中の文字が「階段・上り・下り・UP・DN」、または踏み面の列が試しの区画の中にあって区画の4割未満（広い所に飲み込まれる）の時はまとめない */
    if (mem.some(f => /階段/.test(String(f.name || ''))) || stairTx.some(t => pip(t.x, t.y, f2.poly))) { no(f2, 'stairtext'); continue; }
    if (treads.some(r => pip(r.cx, r.cy, f2.poly) && r.area < f2.area * 0.4)) { no(f2, 'tread'); continue; }
    const i = next++, keepOpen = {};
    mem.forEach(f => { taken.add(f.i); const k = String(f.i); if (op[k]) { keepOpen[k] = op[k]; delete op[k]; } });
    const big = [...mem].sort((a, b) => b.area - a.area)[0];
    const area = f2.area;
    const nf = { i, name: [...names][0] || f2.name || '', area, peri: f2.peri, ch: Math.max(...mem.map(f => +f.ch || 0), +f2.ch || 0), poly: f2.poly.map(p => [p[0], p[1]]), merged: mem.map(f => f.i) };
    if (big && big.name && !nf.name) nf.name = big.name;
    /* 開口：試しの開口（扉の無い開口が周りの3割以上なら、ドアだけ。形が壁に沿っていない時に引きすぎないため） */
    const r2 = (v2open || {})[String(f2.i)] || [], g = r2.filter(r => r.ty !== 'd').reduce((t, r) => t + (+r.len || 0), 0);
    const runs = g >= (+f2.peri || 0) * 0.3 ? r2.filter(r => r.ty === 'd') : r2;
    if (runs.length) op[String(i)] = runs;
    out.push(nf); merged.push({ i, from: mem.map(f => f.i) });
    split[i] = { faces: mem, open: keepOpen };
  }
  if (!merged.length) return { faces, open, merged: [], split: {} };
  return { faces: (faces || []).filter(f => !taken.has(f.i)).concat(out), open: op, merged, split };
}

/* まとめた区画を元の区画に戻す（plan は新しい入れ物を返す） */
export function splitMerged(plan, open, i) {
  const s = plan && plan.split && plan.split[i]; if (!s) return null;
  let no = Math.max(0, ...plan.faces.map(f => +f.no || 0));
  const back = s.faces.map(f => { const n = { ...f, no: ++no }; let x = 0, y = 0; n.poly.forEach(q => { x += q[0]; y += q[1]; }); n.cx = Math.round(x / n.poly.length * 1000) / 1000; n.cy = Math.round(y / n.poly.length * 1000) / 1000; return n; });
  const faces = plan.faces.filter(f => f.i !== i).concat(back);
  const op = { ...(open || {}) }; delete op[String(i)]; Object.assign(op, s.open || {});
  const split = { ...plan.split }; delete split[i];
  return { plan: { ...plan, faces, split }, open: op };
}

/* 部屋の中の小さい箱（ロッカー・自販機・棚・柱の囲みなど）を、まわりの部屋の区画に入れる（かつ「区画は壁で囲まれた大きな所」・2026-11-24）。
 * 箱：広さ 2.5㎡ 以下・短い辺 75cm 以下（シャワー・便所のブースは 80cm 以上なので入れない）・中に×が無い（パイプスペース）・外の四角にほぼいっぱい（85%以上）・名前なし・中に便器なし・まわり 30cm にドアなし（ブースを守る）。
 * 箱のふちの 15・30・45cm 外の点を見て（区画のふちは線から少し離れるので）、ほかの箱に当たった点は数えず、当たった区画のうちいちばん多い区画が 6割以上・2番目が 25%以下（壁の向こうに当たる点があるため）で、その区画が箱の4倍以上の広さ、当たった点が4割以上ならその区画に入れる。隣どうしの箱（自販機が2台並ぶ等）はどちらも同じ区画へ。
 * 広さは足す・形と周りは入れる先のまま。元の区画は split に覚えるので「細かい区画に分ける」で戻せる */
export function absorbBoxes({ faces, open = {}, fixtures = [], doors = [], segs = [], why = null }) {
  const F = (faces || []).filter(f => f && f.poly && f.poly.length >= 3);
  const bb = new Map(F.map(f => { let a = [1e9, 1e9, -1e9, -1e9]; f.poly.forEach(p => { a = [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])]; }); return [f, a]; }));
  const faceAt = (x, y, skip) => { let best = null; for (const f of F) { if (f === skip) continue; const b = bb.get(f); if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (pip(x, y, f.poly) && (!best || f.area < best.area)) best = f; } return best; };
  const toilets = (fixtures || []).filter(x => x && x.b && (x.t === 'toilet' || x.t === 'urinal')).map(x => [(x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2]);
  const dims = P => { let best = null; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-6) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; P.forEach(p => { const u = p[0] * ux + p[1] * uy, v = -p[0] * uy + p[1] * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); });
    const w = u1 - u0, h = v1 - v0; if (!best || w * h < best[0]) best = [w * h, Math.min(w, h), Math.max(w, h)]; } return best; };
  const no = (f, r) => { if (why) why.push({ i: f.i, area: Math.round(f.area * 100) / 100, r }); };
  const isBox = f => { if (!(f.area > 0.15 && f.area <= 2.5) || f.hand || String(f.name || '').trim()) return false; const d = dims(f.poly); return !!d && d[1] <= 0.75 && polyA(f.poly) / d[0] >= 0.85; };
  /* 中に×（対角線が2本交わる）がある箱はパイプスペース・吹き抜けなので入れない */
  const crossX = f => { const b = bb.get(f), dg = Math.hypot(b[2] - b[0], b[3] - b[1]), L = (segs || []).filter(q => Math.min(q[0], q[2]) >= b[0] - 0.05 && Math.max(q[0], q[2]) <= b[2] + 0.05 && Math.min(q[1], q[3]) >= b[1] - 0.05 && Math.max(q[1], q[3]) <= b[3] + 0.05 && Math.hypot(q[2] - q[0], q[3] - q[1]) >= dg * 0.6);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], c = L[j], d1 = (c[0] - a[0]) * (a[3] - a[1]) - (c[1] - a[1]) * (a[2] - a[0]), d2 = (c[2] - a[0]) * (a[3] - a[1]) - (c[3] - a[1]) * (a[2] - a[0]), d3 = (a[0] - c[0]) * (c[3] - c[1]) - (a[1] - c[1]) * (c[2] - c[0]), d4 = (a[2] - c[0]) * (c[3] - c[1]) - (a[3] - c[1]) * (c[2] - c[0]); if (d1 * d2 < 0 && d3 * d4 < 0) return true; } return false; };
  const boxSet = new Set(F.filter(isBox));
  /* ほかの区画を2つ以上中に含む区画（図枠の内側・建物の外まわり）は入れる先にしない */
  const pts = F.map(f => [f, inPt(f.poly)]);
  const wraps = g => { let k = 0; for (const [f, q] of pts) { if (f === g || f.area >= g.area || f.area < 1 || boxSet.has(f)) continue; const b = bb.get(g); if (q[0] < b[0] || q[0] > b[2] || q[1] < b[1] || q[1] > b[3]) continue; if (pip(q[0], q[1], g.poly) && ++k >= 2) return true; } return false; };
  const into = new Map(), hostOf = new Map(), later = [];
  for (const f of F) {
    if (!boxSet.has(f)) continue;
    if (toilets.some(c => pip(c[0], c[1], f.poly))) { no(f, 'toilet'); continue; }
    if (crossX(f)) { no(f, 'x'); continue; }
    if ((doors || []).some(o => o && o.c && (+o.r || 0) >= 0.5 && (pip(o.c[0], o.c[1], f.poly) || edgeD(o.c[0], o.c[1], f.poly) <= 0.3))) { no(f, 'door'); continue; }
    const hits = new Map(), sides = new Map(), nbBox = new Set(); let n = 0, h = 0, ei = 0;
    for (let i = 0, j = f.poly.length - 1; i < f.poly.length; j = i++) { const a = f.poly[j], b = f.poly[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.05) continue;
      const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L, k = Math.max(1, Math.round(L / 0.25)); ei++;
      for (let s = 0; s < k; s++) { const t = (s + 0.5) / k, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        const sg = pip(x + nx * 0.05, y + ny * 0.05, f.poly) ? -1 : 1; let g = null;
        for (const o of [0.15, 0.3, 0.45]) { g = faceAt(x + sg * nx * o, y + sg * ny * o, f); if (g) break; }
        /* となりの箱・小さい区画（並んだ自販機など）に当たる点は数えない */
        n++; if (g && !boxSet.has(g) && g.area >= 2.5) { h++; hits.set(g, (hits.get(g) || 0) + 1); if (!sides.has(g)) sides.set(g, new Set()); sides.get(g).add(ei); } else if (g) { n--; if (boxSet.has(g)) nbBox.add(g); } } }
    if (!n || h < n * 0.4) { no(f, 'few ' + h + '/' + n); continue; }
    /* 壁にぴったり付いた箱は、壁の向こうの部屋にも1辺だけ当たる。2辺以上から当たる区画があれば、1辺だけの区画は数えない */
    const multi = [...hits].filter(([g]) => sides.get(g).size >= 2), use = multi.length ? multi : [...hits], hu = use.reduce((a, [, c]) => a + c, 0);
    let host = null, hc = 0; use.forEach(([g, c]) => { if (c > hc) { hc = c; host = g; } });
    /* いちばん多い区画が 6割以上で、2番目が 25%以下なら入れる */
    const second = Math.max(0, ...use.filter(([g]) => g !== host).map(([, c]) => c));
    if (!host || hc < hu * 0.6 || second > hu * 0.25 || host.area < f.area * 4 || host.hand || wraps(host)) { later.push([f, hits, nbBox]); no(f, "host"); continue; }
    if (!into.has(host)) into.set(host, []); into.get(host).push(f); hostOf.set(f, host);
  }
  /* 決まらなかった箱：となりの箱が入った区画が、この箱にも当たっていれば、同じ区画に入れる（並んだ自販機の端の1台など） */
  for (let it = 0; it < 3; it++) { let ch = false;
    later.forEach(e => { const [f, hits, nbBox] = e; if (hostOf.has(f)) return; for (const b of nbBox) { const H = hostOf.get(b); if (H && hits.has(H)) { into.get(H).push(f); hostOf.set(f, H); ch = true; break; } } });
    if (!ch) break; }
  if (!into.size) return { faces, open, merged: [], split: {} };
  let next = Math.max(-1, ...(faces || []).map(f => +f.i || 0)) + 1;
  const taken = new Set(), out = [], merged = [], split = {}, op = { ...open };
  into.forEach((bx, host) => {
    const mem = [host, ...bx], i = next++, keepOpen = {};
    mem.forEach(f => { taken.add(f); const k = String(f.i); if (op[k]) { keepOpen[k] = op[k]; delete op[k]; } });
    if (keepOpen[String(host.i)]) op[String(i)] = keepOpen[String(host.i)];
    const nf = { ...host, i, area: Math.round((host.area + bx.reduce((s, f) => s + f.area, 0)) * 100) / 100, poly: host.poly.map(p => [p[0], p[1]]), merged: mem.map(f => f.i), boxes: bx.length };
    out.push(nf); merged.push({ i, from: mem.map(f => f.i) }); split[i] = { faces: mem, open: keepOpen };
  });
  return { faces: (faces || []).filter(f => !taken.has(f)).concat(out), open: op, merged, split };
}

/* 今の区画が無い所を、試しの区画で補う（三井屋の便所など、今の読み取りで区画にならなかった所）。
 * 今の区画は変えない。試しの区画のうち、中の点のほとんどが今のどの区画（ほかの区画をいくつも囲む図枠の内側は除く）にも入らない物だけ足す。
 * 輪の形（形の広さが区画の広さよりずっと大きい）・ほかの試しの区画をいくつも囲む物・小さすぎる物は足さない */
const NOFILL_TX = /^(EV|E\.V|ELV|PS|P\.S|EPS|DS)$|エレベーター|昇降機|パイプスペース|階段|吹抜/;
export function fillGaps({ faces, open = {}, v2faces = [], v2open = {}, texts = [], toilets = [], minArea = 0.9, minShort = 0.8, minFill = 0.65, ring = 1.5, ringMax = 0.3, skipBoxes = [], why = null }) {
  const no = (f2, r) => { if (why) why.push({ i: f2.i, area: Math.round(f2.area * 10) / 10, r }); };
  const F = (faces || []).filter(f => f && f.poly && f.poly.length >= 3);
  const wraps = (f, all) => { let n = 0, a = 0; for (const o of all) { if (o === f || !o.poly || !(o.area < f.area)) continue; const q = inPt(o.poly); if (pip(q[0], q[1], f.poly)) { n++; a += +o.area || 0; } } return n >= 4 || (n >= 2 && a >= f.area * 0.5); };
  const cur = F.filter(f => !wraps(f, F));
  const V = (v2faces || []).filter(f => f && f.poly && f.poly.length >= 3 && f.area > 0);
  let next = Math.max(-1, ...(faces || []).map(f => +f.i || 0)) + 1;
  const out = [], added = [], op = { ...open };
  for (const f2 of V) {
    if (f2.area < minArea) continue;
    if (polyA(f2.poly) > f2.area * 1.25) { no(f2, 'ring'); continue; }
    if (wraps(f2, V)) { no(f2, 'wraps'); continue; }
    { const q = inPt(f2.poly); if ((skipBoxes || []).some(b => q[0] >= Math.min(b[0], b[2]) && q[0] <= Math.max(b[0], b[2]) && q[1] >= Math.min(b[1], b[3]) && q[1] <= Math.max(b[1], b[3]))) { no(f2, 'table'); continue; } }
    const xs = f2.poly.map(p => p[0]), ys = f2.poly.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), st = Math.max(0.05, Math.sqrt(f2.area) / 8);
    /* 細い帯（壁の中・見出しの帯）・机の天板のような細長い物・ぎざぎざの切れ端は足さない */
    if (Math.min(x1 - x0, y1 - y0) < minShort) { no(f2, 'thin'); continue; }
    /* 便器・小便器が1つだけ入る 3.5㎡ までの区画はトイレのブース。ブースの前が少し付いた L字でも足す（形の決まりを 45% までゆるめる） */
    const booth = f2.area <= 3.5 && (toilets || []).filter(c => pip(c[0], c[1], f2.poly)).length === 1;
    if (f2.area < (x1 - x0) * (y1 - y0) * (booth ? Math.min(minFill, 0.45) : minFill)) { no(f2, 'ragged'); continue; }
    let n = 0, hit = 0;
    for (let x = x0 + st / 2; x < x1; x += st) for (let y = y0 + st / 2; y < y1; y += st) {
      if (!pip(x, y, f2.poly) || edgeD(x, y, f2.poly) < 0.05) continue;
      n++; if (cur.some(f => pip(x, y, f.poly))) hit++;
    }
    if (n < 4) { no(f2, 'few'); continue; }
    if (hit > n * 0.1) { no(f2, 'covered ' + Math.round(hit / n * 100)); continue; }
    /* まわり（ring m）も今の区画がほとんど無い所だけ補う（今の読み取りがまとめて取りこぼした所。三井屋の便所）。
       まわりが今の区画で埋まっている所の穴（エレベーター・壁ぎわの細い所・机の間）は補わない */
    let rn = 0, rh = 0; const rs = Math.max(0.15, (x1 - x0 + y1 - y0 + 4 * ring) / 40);
    for (let x = x0 - ring; x <= x1 + ring; x += rs) for (let y = y0 - ring; y <= y1 + ring; y += rs) {
      if (pip(x, y, f2.poly) || edgeD(x, y, f2.poly) < 0.1) continue;
      rn++; if (cur.some(f => pip(x, y, f.poly))) rh++;
    }
    /* ブース（上の booth）は、まわりが区画で埋まっていても部屋として補う
       （日本モウルドの1階プランの左の便所のブース2つが、どの区画にも入らずタップで選べなかった・かつ・2026-12-01） */
    if (!booth && rn && rh > rn * ringMax) { no(f2, 'surrounded ' + Math.round(rh / rn * 100)); continue; }
    /* エレベーター・パイプスペース・階段の文字がある所は補わない */
    if ((texts || []).some(t => t && NOFILL_TX.test(String(t.t || '').normalize('NFKC').trim()) && pip(t.x, t.y, f2.poly))) { no(f2, 'evps'); continue; }
    const i = next++;
    out.push({ i, name: f2.name || '', area: f2.area, peri: f2.peri, ch: +f2.ch || 0, poly: f2.poly.map(p => [p[0], p[1]]), filled: true });
    const r2 = (v2open || {})[String(f2.i)] || [], g = r2.filter(r => r.ty !== 'd').reduce((t, r) => t + (+r.len || 0), 0);
    const runs = g >= (+f2.peri || 0) * 0.3 ? r2.filter(r => r.ty === 'd') : r2;
    if (runs.length) op[String(i)] = runs;
    added.push(i);
  }
  if (!added.length) return { faces, open, added: [] };
  return { faces: (faces || []).concat(out), open: op, added };
}

/* 補足区画（js/polygonize.js の supplementFaces）を区画として足す（kaku_generation・2026-12-01）。
 * 三井屋の便所の通路の床は、ブースの仕切り・前板の線で閉じていて今の読み取りでは区画にならないが、補足区画では取れていた
 * （むぎの実測 docs/from-muse-2026-12-01e.md）。補足区画は根拠（器具・ドア・部屋名）があり、今の区画とほとんど重ならない物。
 * 足す物：広さ 1㎡ 以上・おおよその幅（広さ×2÷周り）25cm 以上（壁の2本線の間の細い帯を外す）・器具の箱で 6割以上埋まらない（キッチン台・浴槽そのものを外す）。
 * 輪の穴（中にある今の区画の崩れた切れ端）は、その区画が輪の外まわりの中にすっぽり入り、穴の広さと合う（±10%）時だけ一緒にまとめる（split に覚えて「分ける」で戻せる）。
 * 合わない穴がある輪・まとめない今の区画（外まわりの 2% より多く）にかぶる輪は足さない。名前の違う区画が2つ以上入る時も足さない */
export function promoteSupp({ faces, open = {}, split: split0 = {}, polyFaces = [], fixtures = [], minArea = 1, minWidth = 0.25, fxMax = 0.6, overMax = 0.02 }) {
  const F = (faces || []).filter(f => f && f.poly && f.poly.length >= 3);
  const rect = b => { const x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]), y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]); return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; };
  const bbOf = P => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of P) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; } return [x0, y0, x1, y1]; };
  const hit = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  const fxR = (fixtures || []).filter(x => x && x.b && x.t !== 'other').map(x => { const P = rect(x.b); return { P, bb: bbOf(P) }; });
  const FB = new Map(F.map(f => [f.i, bbOf(f.poly)]));
  const peri = P => { let s = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) s += Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]); return s; };
  /* 番号は、今の区画と「分ける」で戻る区画（split）の両方より大きくする（同じ番号が2つできないように） */
  const all = [...(faces || []), ...Object.values(split0 || {}).flatMap(v => (v && v.faces) || [])];
  let next = Math.max(-1, ...all.map(f => +f.i || 0)) + 1, no = Math.max(0, ...all.map(f => +f.no || 0)) + 1;
  const taken = new Set(), out = [], used = [], split = {}, op = { ...open };
  for (const pf of [...(polyFaces || [])].filter(f => f && f.poly && f.poly.length >= 3).sort((a, b) => b.area - a.area)) {
    if (!(pf.area >= minArea) || !(pf.peri > 0) || 2 * pf.area / pf.peri < minWidth) continue;
    const outer = polyA(pf.poly), ring = { poly: pf.poly, area: outer }, pb = bbOf(pf.poly);
    const mem = outer > pf.area * 1.02 ? F.filter(f => !taken.has(f.i) && inside(f, ring)) : [];
    const memA = mem.reduce((s, f) => s + (+f.area || 0), 0);
    if (outer > pf.area * 1.02 && Math.abs(outer - pf.area - memA) > outer * 0.1) continue;
    const memS = new Set(mem.map(f => f.i));
    if (F.some(g => !memS.has(g.i) && !taken.has(g.i) && hit(FB.get(g.i), pb) && overlapArea(g.poly, pf.poly) > outer * overMax)) continue;
    if (out.some(o => hit(bbOf(o.poly), pb) && overlapArea(o.poly, pf.poly) > outer * overMax)) continue;
    if (fxR.reduce((s, R) => s + (hit(R.bb, pb) ? overlapArea(R.P, pf.poly) : 0), 0) > outer * fxMax) continue;
    const names = new Set([pf.name, ...mem.map(f => f.name)].map(n => String(n || '').trim()).filter(Boolean));
    if (names.size >= 2) continue;
    const i = next++, keepOpen = {};
    mem.forEach(f => { taken.add(f.i); const k = String(f.i); if (op[k]) { keepOpen[k] = op[k]; delete op[k]; } });
    const nf = { i, no: no++, name: [...names][0] || '', area: mem.length ? Math.min(outer, pf.area + memA) : pf.area, peri: Math.round(peri(pf.poly) * 100) / 100, ch: Math.max(+pf.ch || 0, ...mem.map(f => +f.ch || 0)), poly: pf.poly.map(q => [q[0], q[1]]), cx: pf.cx, cy: pf.cy, supp: true, filled: true };
    if (mem.length) { nf.merged = mem.map(f => f.i); split[i] = { faces: mem, open: keepOpen }; }
    out.push(nf); used.push(pf);
  }
  if (!out.length) return { faces, open, added: [], used: [], split: {} };
  return { faces: (faces || []).filter(f => !taken.has(f.i)).concat(out), open: op, added: out.map(f => f.i), used, split };
}
