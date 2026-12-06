/* ドア円弧のペア化（親子ドア・両開き）。
 *
 * 読み取り（旧KAKU）のドア検出は半径 0.45〜1.25m の円弧だけを拾うため、親子ドアの
 * 小さい扉（375〜400mm）は doorList に入らず、openScan は大きい扉だけを「片開き」と
 * して数える（事務所棟の図面実測：親子4件が 800mm の片開きとして読まれ、開口が
 * 約400mm 小さく引かれていた。記録 work/symdict/OYAKO_SAMPLE4_2026-11-30.md）。
 * ここでは半径 0.30〜1.45m・開き角 65〜115° の円弧（js/legacy.js が読み取りの
 * ついでに集める）をペア化し、openScan のドアランをペア全幅に広げる。
 *
 * ペアの条件（実測で確定した5ペアは全て誤差0mm、落ちた近接例＝WCブースの
 * 600+600 は端点が全く合わず除外できた）：
 *  - 中心間距離 ≒ r1+r2（誤差 0.15m 以内）
 *  - 円弧どうしの端点のどれかが 0.15m 以内にある（必須。中心の条件だけでは
 *    ブース扉の並びが両開きに化ける）
 * 半径比 1.22 以上を「親子（oyako）」、未満を「両開き（double）」とする。
 * 開口幅は中心間距離（＝ r1+r2 と実測で一致）。
 *
 * ランの拡大は openScan の実ランにだけ行う（ランが無い所に開口は作らない）：
 *  - ランは面の辺の上にあり、円弧中心の軸から最大 0.3m ずれる（openScan 自身の
 *    ドアと辺の結び付けと同じ距離まで許す）
 *  - ペアの区間内にある 'g'（扉の無い開口）ランは、ドアの一部として吸収・切り取りする
 *    （小さい扉の分が 'g' として全高で引かれているのを、ドアの高さに直す）
 *  - 2本に分かれた 'd' ラン（両開き）は1本にまとめる
 *  - 既に全幅が 'd' で覆われているペア・'d' の被覆が弱いペアは触らない
 *
 * 注意（実測）: 「広げた両端が面ポリゴンの辺の内側に収まること」を条件にすると
 * 正しい拡大まで落ちる。面の辺はドア枠の折り返し位置で終わることが多く、
 * 事務所棟の図面では11件中9件が辺の届かない所まで広げるのが正しかった。
 * ランの中点はペア中心（壁の上）で動かず、帰属判定は中点で行うため、
 * 端点が辺を越えても数量・帰属には影響しない。辺クランプは入れないこと */

const TOL = 0.15;        /* ペア条件の誤差（m） */
const PERP = 0.32;       /* ランと円弧中心の軸の距離の上限（m） */
const PAR = 0.98;        /* ランと軸の平行の判定（|cos|） */
const INSIDE = 0.08;     /* 'd' ランが区間内に収まる許容（m） */
const FULL = 0.12;       /* 全幅とみなす被覆の不足分（m） */
const q3 = v => Math.round(v * 1000) / 1000;
const dPt = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/* 円弧の重複を取り除く（DXF では同じ円弧が複数回出ることがある） */
function dedupeArcs(arcs) {
  const seen = new Map();
  for (const a of arcs || []) {
    if (!a || !a.c || !(a.r > 0) || !a.a || !a.b) continue;
    const k = [a.c[0], a.c[1], a.r, a.a[0], a.a[1], a.b[0], a.b[1]].map(v => Math.round(v * 1000)).join(',');
    if (!seen.has(k)) seen.set(k, a);
  }
  return [...seen.values()];
}

/* 円弧リスト → ペアのリスト [{kind:'oyako'|'double', big, small, w, mid}]
 * big/small は元の円弧（{c, r, a, b}）。w は中心間距離（m、mm 丸め） */
export function pairDoorArcs(arcs) {
  const list = dedupeArcs(arcs);
  const cand = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const A = list[i], B = list[j];
    const dist = dPt(A.c, B.c);
    const err = Math.abs(dist - (A.r + B.r));
    if (err > TOL) continue;
    let em = Infinity;
    for (const p of [A.a, A.b]) for (const q of [B.a, B.b]) em = Math.min(em, dPt(p, q));
    if (em > TOL) continue;
    cand.push({ i, j, err, em });
  }
  cand.sort((x, y) => x.err - y.err || x.em - y.em);
  const used = new Set(), pairs = [];
  for (const c of cand) {
    if (used.has(c.i) || used.has(c.j)) continue;
    used.add(c.i); used.add(c.j);
    const A = list[c.i], B = list[c.j];
    const big = A.r >= B.r ? A : B, small = A.r >= B.r ? B : A;
    pairs.push({
      kind: big.r / small.r >= 1.22 ? 'oyako' : 'double',
      big, small,
      w: q3(dPt(A.c, B.c)),
      mid: [q3((A.c[0] + B.c[0]) / 2), q3((A.c[1] + B.c[1]) / 2)],
    });
  }
  return pairs;
}

/* ペアの軸（big の中心 → small の中心）に対するランの射影情報。
 * ランが軸と平行で近くにあれば {lo, hi, perp}（lo/hi は軸上の位置、big 中心が 0） */
function axisProj(run, c1, u, dist) {
  const a = run.a, b = run.b;
  if (!a || !b) return null;
  const L = dPt(a, b); if (!(L > 0)) return null;
  const dir = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  if (Math.abs(dir[0] * u[0] + dir[1] * u[1]) < PAR) return null;
  const perp = p => Math.abs((p[0] - c1[0]) * -u[1] + (p[1] - c1[1]) * u[0]);
  if (Math.max(perp(a), perp(b)) > PERP) return null;
  const t = p => (p[0] - c1[0]) * u[0] + (p[1] - c1[1]) * u[1];
  const ta = t(a), tb = t(b);
  return { lo: Math.min(ta, tb), hi: Math.max(ta, tb), ta, tb };
}

/* open（面ごとのラン）の中で、ペアの区間が 'd' ランにどれだけ覆われているか（最大の面で） */
export function pairSpanCoverage(open, pair) {
  const c1 = pair.big.c, c2 = pair.small.c;
  const dist = dPt(c1, c2); if (!(dist > 0)) return 0;
  const u = [(c2[0] - c1[0]) / dist, (c2[1] - c1[1]) / dist];
  let best = 0;
  Object.values(open || {}).forEach(rs => {
    const ivs = [];
    (rs || []).forEach(r => {
      if (r.ty !== 'd') return;
      const pr = axisProj(r, c1, u, dist);
      if (pr) ivs.push([Math.max(pr.lo, 0), Math.min(pr.hi, dist)]);
    });
    ivs.sort((x, y) => x[0] - y[0]);
    let cov = 0, cur = null;
    for (const iv of ivs) { if (iv[1] <= iv[0]) continue; if (cur && iv[0] <= cur[1]) cur[1] = Math.max(cur[1], iv[1]); else { if (cur) cov += cur[1] - cur[0]; cur = [...iv]; } }
    if (cur) cov += cur[1] - cur[0];
    if (cov > best) best = cov;
  });
  return best;
}

/* openScan のドアランを、ペアの全幅に広げる。
 * open: { [faceIdx]: [{ty, len, a, b, n}] }
 * 戻り値：{ open（新しいオブジェクト。入力は書き換えない）, widened: [{fi, kind, w, before, absorbed, trimmed}] } */
export function widenDoorRuns(open, pairs) {
  const out = {};
  Object.entries(open || {}).forEach(([k, rs]) => { out[k] = (rs || []).map(r => ({ ...r, a: r.a && [...r.a], b: r.b && [...r.b], n: r.n && [...r.n] })); });
  const widened = [];
  if (!pairs || !pairs.length) return { open: out, widened };

  for (const [fi, rs] of Object.entries(out)) {
    for (const P of pairs) {
      const c1 = P.big.c, c2 = P.small.c;
      const dist = dPt(c1, c2); if (!(dist > 0)) continue;
      const u = [(c2[0] - c1[0]) / dist, (c2[1] - c1[1]) / dist];
      /* この面のランから、ペアの軸に乗る物を集める */
      const cand = [];
      rs.forEach((r, ri) => {
        if (r.pair) return;
        const pr = axisProj(r, c1, u, dist);
        if (!pr) return;
        const overlap = Math.min(pr.hi, dist) - Math.max(pr.lo, 0);
        if (overlap < 0.05) return;
        cand.push({ r, ri, ...pr, overlap });
      });
      if (!cand.length) continue;
      const dCand = cand.filter(c => c.r.ty === 'd');
      if (!dCand.length) continue; /* ドアランが無ければ作らない（候補止まりは openings.js の担当） */
      /* 'd' ランが区間からはみ出す物は、別のドアのランとみて触らない */
      if (dCand.some(c => c.lo < -INSIDE || c.hi > dist + INSIDE)) continue;
      /* 'g' ランが区間全体を覆ってはみ出す物は、素通しの開口かもしれないので触らない */
      if (cand.some(c => c.r.ty !== 'd' && c.lo < -INSIDE && c.hi > dist + INSIDE)) continue;
      /* 'd' の被覆（区間内の合計） */
      const ivs = dCand.map(c => [Math.max(c.lo, 0), Math.min(c.hi, dist)]).sort((x, y) => x[0] - y[0]);
      let cov = 0, cur = null;
      for (const iv of ivs) { if (iv[1] <= iv[0]) continue; if (cur && iv[0] <= cur[1]) cur[1] = Math.max(cur[1], iv[1]); else { if (cur) cov += cur[1] - cur[0]; cur = [...iv]; } }
      if (cur) cov += cur[1] - cur[0];
      if (cov >= dist - FULL) continue; /* 既に全幅がドアとして引かれている */
      if (cov < 0.3) continue;          /* 根拠が弱い（破片だけ） */
      const base = dCand.reduce((m, c) => (c.overlap > m.overlap ? c : m), dCand[0]);

      /* base を区間全体へ広げた時の両端（base 自身の線の近くで、軸方向に動かした位置） */
      const r = base.r;
      const na = [r.a[0] + u[0] * (0 - base.ta), r.a[1] + u[1] * (0 - base.ta)];
      const nb = [r.b[0] + u[0] * (dist - base.tb), r.b[1] + u[1] * (dist - base.tb)];

      /* 吸収・切り取りと、base の拡大 */
      const before = { d: dCand.map(c => c.r.len), g: cand.filter(c => c.r.ty !== 'd').map(c => c.r.len) };
      const drop = new Set();
      let trimmed = 0;
      for (const c of cand) {
        if (c === base) continue;
        const inLo = c.lo >= -INSIDE, inHi = c.hi <= dist + INSIDE;
        if (inLo && inHi) { drop.add(c.ri); continue; } /* 区間内は吸収 */
        if (!inLo && !inHi) continue; /* 両側にはみ出す物は上で除外済みのはず（保険） */
        /* 片側にはみ出す 'g' は、区間の外側だけ残す：区間の内側にある端点を境界へ動かす */
        const r = c.r;
        const tgt = !inLo ? 0 : dist;
        const moveA = !inLo ? (c.ta >= c.tb) : (c.ta <= c.tb); /* 内側の端点＝lo 側が外なら t が大きい方、hi 側が外なら小さい方 */
        const p = moveA ? r.a : r.b, tP = moveA ? c.ta : c.tb;
        const np = [p[0] + u[0] * (tgt - tP), p[1] + u[1] * (tgt - tP)];
        if (moveA) r.a = np; else r.b = np;
        r.len = Math.round(dPt(r.a, r.b) * 100) / 100;
        if (r.len < 0.05) drop.add(c.ri); else trimmed++;
      }
      /* base を区間全体へ：端点を軸の t=0 / t=dist の位置へ（base 自身の線の上で動かす）。
       * na / nb / r は上で計算済み */
      r.a = [q3(na[0]), q3(na[1])]; r.b = [q3(nb[0]), q3(nb[1])];
      r.len = Math.round(dist * 100) / 100;
      r.pair = P.kind;
      if (drop.size) { const keep = rs.filter((_, ri) => !drop.has(ri)); rs.length = 0; rs.push(...keep); }
      widened.push({ fi: +fi, kind: P.kind, w: r.len, before, absorbed: drop.size, trimmed });
    }
  }
  return { open: out, widened };
}
