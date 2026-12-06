/* 開口の検出（第2段）— 旧エンジンの openScan が拾えない開口を、図面の線そのものから探す。
 *
 * openScan（old/index.html の KX_openScan）は「区画の辺を歩いて、ドア円弧の閉位置と、
 * 壁の線が無い区間を見る」ため、次の形は構造的に拾えない：
 *  - 壁の線の上に重ねて描かれた開口（間仕切りの内部開口。壁は切れていない）
 *  - 窓（壁の線＋両側の平行線で描かれる。壁は切れていない）
 *  - 円弧の無いドア（羽根線だけ、または壁の切れ目＋羽根線）
 *  - 区画が取れていない壁の切れ目
 * ここでは線の形だけから候補を作り、証拠の強さで2段に分ける：
 *  - 控除ラン（runs）：面の辺に乗り、両側に区画がある内壁の「重ね開口」だけ。
 *    drawing.open に足して従来どおり roomOpenRuns → calc で引く（ty 'g'＝扉の無い開口）。
 *    切れ目は控除に使わない（面の辺の切れ目は openScan の担当で、ここで新たに
 *    見つかる分は拾えなかった理由が曖昧なため）。
 *  - 候補（candidates）：窓（外壁の辺だけ）・羽根線だけのドア・面の辺の切れ目・
 *    円弧だけのドア。いずれも「面の辺に乗る物」だけに限る（面の内側の線は家具・
 *    器具・仕上げの線がいくらでも候補の形を作るため、実図面の実測で除外した）。
 *    数量には触らず、要確認リストに出すためだけに返す。
 * 誤検出がそのまま見積を壊すので、再現率より精度を優先する（迷ったら候補に落とす）。
 *
 * 入力：{ segs: [[x1,y1,x2,y2]...]（m・図面座標）, faces: [{i, poly}], open: openScan の結果,
 *         doors: [{c:[x,y], m:[x,y], r}]（読み取りが見つけたドア円弧）,
 *         pairs: [{kind, w, big:{c,r}, small:{c,r}}]（js/doorpair.js のペア。任意） }
 * 出力：{ runs: { [faceIdx]: [{ty, len, a, b, n, src:'open2', ev}] },
 *         candidates: [{ kind:'window'|'door'|'gap'|'overlay', len, a, b, cx, cy, ev, why }] } */
import { pairSpanCoverage } from './doorpair.js';

const TAU = Math.PI * 2;
const dPt = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const q3 = v => Math.round(v * 1000) / 1000;

/* 線の索引：1m 格子で近傍の線だけを引けるようにする（数万本でも実用速度にするため） */
function segIndex(segs) {
  const cells = new Map();
  const items = [];
  segs.forEach((s, i) => {
    if (!s || s.length < 4) return;
    const a = [s[0], s[1]], b = [s[2], s[3]];
    const len = dPt(a, b);
    if (!(len >= 0.03)) return;
    const it = { i, a, b, len, ux: (b[0] - a[0]) / len, uy: (b[1] - a[1]) / len };
    items.push(it);
    const x0 = Math.floor(Math.min(a[0], b[0])), x1 = Math.floor(Math.max(a[0], b[0]));
    const y0 = Math.floor(Math.min(a[1], b[1])), y1 = Math.floor(Math.max(a[1], b[1]));
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = x * 4194304 + y, v = cells.get(k);
      if (v) v.push(it); else cells.set(k, [it]);
    }
  });
  /* 速さのため：マスの鍵を数にし（±200万 m までぶつからない）、重なりは印（stamp）で除く（並び順は前の Set と同じ・2026-12-01） */
  let stamp = 0;
  const near = (x0, y0, x1, y1) => {
    const out = [], s0 = ++stamp;
    for (let x = Math.floor(x0); x <= Math.floor(x1); x++) for (let y = Math.floor(y0); y <= Math.floor(y1); y++) {
      const v = cells.get(x * 4194304 + y);
      if (v) for (const it of v) if (it._s !== s0) { it._s = s0; out.push(it); }
    }
    return out;
  };
  return { items, near };
}

/* 点と線の距離と、線の方向への射影（線の始点を 0 とした位置） */
function proj(it, p) {
  const t = (p[0] - it.a[0]) * it.ux + (p[1] - it.a[1]) * it.uy;
  const d = Math.abs((p[0] - it.a[0]) * -it.uy + (p[1] - it.a[1]) * it.ux);
  return { t, d };
}
const angDiff = (p, q) => Math.abs(p.ux * q.ux + p.uy * q.uy); /* 1＝平行、0＝直角（向きの符号は無視） */

/* 直線（点 p・方向 u）の上で、segs の被覆区間を返す：[lo, hi] のリスト（p を 0 とした射影）。
 * tol：その直線とみなす垂直距離と向きの許容 */
function lineCoverage(idx, p, ux, uy, tol = 0.03, angTol = 0.999) {
  const ref = { ux, uy };
  const cand = idx.near(p[0] - 4, p[1] - 4, p[0] + 4, p[1] + 4);
  const ivs = [];
  for (const it of cand) {
    if (angDiff(it, ref) < angTol) continue;
    const pa = proj({ a: p, ux, uy }, it.a), pb = proj({ a: p, ux, uy }, it.b);
    if (Math.max(pa.d, pb.d) > tol) continue;
    ivs.push([Math.min(pa.t, pb.t), Math.max(pa.t, pb.t), it]);
  }
  ivs.sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const iv of ivs) {
    const last = merged[merged.length - 1];
    if (last && iv[0] <= last[1] + 0.02) { if (iv[1] > last[1]) last[1] = iv[1]; last[2].push(iv[2]); }
    else merged.push([iv[0], iv[1], [iv[2]]]);
  }
  return merged;
}

/* 区間 [lo,hi] が被覆区間の並びにどれだけ含まれるか（割合）と、両端の外への伸び */
function coverInfo(merged, lo, hi) {
  for (const [a, b] of merged) {
    if (a <= lo + 0.02 && b >= hi - 0.02) return { inside: true, extL: lo - a, extR: b - hi };
  }
  let cov = 0;
  for (const [a, b] of merged) cov += Math.max(0, Math.min(b, hi) - Math.max(a, lo));
  return { inside: false, frac: cov / Math.max(hi - lo, 1e-9) };
}

/* 検出区間どうしの重なり（同じ直線の上でのみ意味があるので、呼び出し側で直線をそろえる） */
const spanOverlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

export function detectOpenings({ segs = [], faces = [], open = {}, doors = [], pairs = [] } = {}) {
  const idx = segIndex(segs);
  const runs = {};
  const candidates = [];
  const faceList = (faces || []).filter(f => f && f.poly && f.poly.length >= 3);

  /* 既存の openScan ラン（面ごと・区間）を、重複排除と被覆判定に使う */
  const existRuns = [];
  Object.entries(open || {}).forEach(([fi, rs]) => (rs || []).forEach(r => {
    if (r && r.a && r.b) existRuns.push({ fi: +fi, ty: r.ty, a: r.a, b: r.b, len: r.len || dPt(r.a, r.b) });
  }));
  const overlapsExist = (a, b, frac = 0.5) => existRuns.some(r => {
    const L = dPt(a, b); if (!(L > 0)) return false;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    const pa = proj({ a, ux, uy }, r.a), pb = proj({ a, ux, uy }, r.b);
    if (Math.max(pa.d, pb.d) > 0.06) return false;
    return spanOverlap(0, L, Math.min(pa.t, pb.t), Math.max(pa.t, pb.t)) >= L * frac;
  });

  /* 区間 [a,b] が乗る面の辺を探す（辺の外向き法線つき）。openScan と同じ法線の決め方 */
  const faceEdgesFor = (a, b) => {
    const L = dPt(a, b); if (!(L > 0)) return [];
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    const out = [];
    for (const f of faceList) {
      let ar = 0;
      for (let k = 0; k < f.poly.length; k++) { const A = f.poly[k], B = f.poly[(k + 1) % f.poly.length]; ar += A[0] * B[1] - B[0] * A[1]; }
      for (let k = 0; k < f.poly.length; k++) {
        const A = f.poly[k], B = f.poly[(k + 1) % f.poly.length];
        const el = dPt(A, B); if (el < L * 0.5) continue;
        const eu = [(B[0] - A[0]) / el, (B[1] - A[1]) / el];
        if (Math.abs(eu[0] * ux + eu[1] * uy) < 0.995) continue;
        const pa = proj({ a: A, ux: eu[0], uy: eu[1] }, a), pb = proj({ a: A, ux: eu[0], uy: eu[1] }, b);
        if (Math.max(pa.d, pb.d) > 0.06) continue;
        const ov = spanOverlap(0, el, Math.min(pa.t, pb.t), Math.max(pa.t, pb.t));
        if (ov < L * 0.8) continue;
        const n = ar > 0 ? [eu[1], -eu[0]] : [-eu[1], eu[0]];
        out.push({ fi: f.i, n });
        break;
      }
    }
    return out;
  };

  /* ---------- 窓：壁の線の両側に平行線が対で乗り、真ん中に壁の線がある ---------- */
  const windowSpans = []; /* {a, b, len}（候補。控除には使わない） */
  {
    const seen = new Set();
    for (const A of idx.items) {
      if (A.len < 0.6) continue;
      const mid = [(A.a[0] + A.b[0]) / 2, (A.a[1] + A.b[1]) / 2];
      const near = idx.near(mid[0] - A.len / 2 - 0.4, mid[1] - A.len / 2 - 0.4, mid[0] + A.len / 2 + 0.4, mid[1] + A.len / 2 + 0.4);
      for (const B of near) {
        if (B.i <= A.i || angDiff(A, B) < 0.999) continue;
        /* A と B の中線：B の中点の A の線からの符号付き距離 */
        const bm = [(B.a[0] + B.b[0]) / 2, (B.a[1] + B.b[1]) / 2];
        const off = (bm[0] - A.a[0]) * -A.uy + (bm[1] - A.a[1]) * A.ux;
        const sep = Math.abs(off);
        if (sep < 0.08 || sep > 0.60) continue;
        /* A を片側の線とみなし、反対側（-off 方向）に相方がいるかは A/B の組で一度だけ見る：
         * 中線は A から off/2 の所。窓の区間は A と B の射影の重なり */
        const pa = proj(A, B.a), pb = proj(A, B.b);
        const lo = Math.max(0, Math.min(pa.t, pb.t)), hi = Math.min(A.len, Math.max(pa.t, pb.t));
        const span = hi - lo;
        if (span < 0.9 || span > 3.0 || span < 0.85 * Math.min(A.len, B.len)) continue;
        /* 中線の上に壁の線があるか（中線上で区間が 9 割以上覆われているか） */
        const cm = [A.a[0] + A.ux * lo + -A.uy * off / 2, A.a[1] + A.uy * lo + A.ux * off / 2];
        const cov = lineCoverage(idx, cm, A.ux, A.uy, 0.03);
        const ci = coverInfo(cov, 0, span);
        if (!ci.inside && !(ci.frac >= 0.9)) continue;
        const a = [cm[0], cm[1]], b = [cm[0] + A.ux * span, cm[1] + A.uy * span];
        const key = [q3(a[0]), q3(a[1]), q3(b[0]), q3(b[1])].join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        windowSpans.push({ a, b, len: span });
      }
    }
  }
  const onWindow = (a, b) => {
    const L = dPt(a, b); if (!(L > 0)) return null;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    for (const w of windowSpans) {
      const pa = proj({ a, ux, uy }, w.a), pb = proj({ a, ux, uy }, w.b);
      if (Math.max(pa.d, pb.d) > 0.06) continue;
      if (spanOverlap(0, L, Math.min(pa.t, pb.t), Math.max(pa.t, pb.t)) >= L * 0.5) return w;
    }
    return null;
  };

  /* ---------- 重ね開口：壁の線の上に、端点が素通り（何も付いていない）短い線が重なる ---------- */
  const overlaySpans = [];
  for (const S of idx.items) {
    if (S.len < 0.30 || S.len > 3.0) continue;
    /* 端点に直角・斜めの線が付いている物は家具や枠の縁（開口の印ではない） */
    const bare = p => !idx.near(p[0] - 0.03, p[1] - 0.03, p[0] + 0.03, p[1] + 0.03)
      .some(t => t.i !== S.i && angDiff(t, S) < 0.94 && (dPt(t.a, p) < 0.03 || dPt(t.b, p) < 0.03 || proj(t, p).d < 0.03 && proj(t, p).t > -0.03 && proj(t, p).t < t.len + 0.03));
    if (!bare(S.a) || !bare(S.b)) continue;
    const cov = lineCoverage(idx, S.a, S.ux, S.uy, 0.02);
    /* 自分自身を除いた被覆で、区間がすっぽり入り、両端の外へ 0.10m 以上伸びていること */
    const others = cov.filter(([, , its]) => !(its.length === 1 && its[0].i === S.i));
    const ci = coverInfo(others.map(([x, y]) => [x, y]), 0, S.len);
    if (!ci.inside || ci.extL < 0.10 || ci.extR < 0.10) continue;
    overlaySpans.push({ a: S.a, b: S.b, len: S.len });
  }

  /* ---------- 切れ目：同じ直線の上で向かい合う線の端どうしの間（0.3〜3m）が空いている ---------- */
  const gapSpans = [];
  {
    const seen = new Set();
    for (const S of idx.items) {
      if (S.len < 0.30) continue;
      for (const end of [0, 1]) {
        const P = end ? S.b : S.a;
        const dirx = end ? S.ux : -S.ux, diry = end ? S.uy : -S.uy;
        /* P から dir 方向に伸ばした先で、同じ直線の線の端が向かい合うか */
        const cand = idx.near(P[0] - 3.1, P[1] - 3.1, P[0] + 3.1, P[1] + 3.1);
        for (const T of cand) {
          if (T.i === S.i || angDiff(T, S) < 0.998) continue;
          for (const q of [T.a, T.b]) {
            const dx = q[0] - P[0], dy = q[1] - P[1];
            const along = dx * dirx + dy * diry, perp = Math.abs(dx * -diry + dy * dirx);
            if (along < 0.30 || along > 3.0 || perp > 0.03) continue;
            if (T.len < 0.30) continue;
            /* 相手の線が、その端から先へ続いている（端の先が行き止まりでない） */
            const far = (q === T.a) ? T.b : T.a;
            const fdx = far[0] - q[0], fdy = far[1] - q[1];
            if (fdx * dirx + fdy * diry < 0.25) continue;
            /* 区間の中が空いているか（端の接触は除き、横切る線・重なる線が無い） */
            const mx = P[0] + dirx * along / 2, my = P[1] + diry * along / 2;
            const blocked = idx.near(mx - along / 2, my - along / 2, mx + along / 2, my + along / 2)
              .some(t => {
                if (t.i === S.i || t.i === T.i) return false;
                const pa = proj({ a: P, ux: dirx, uy: diry }, t.a), pb = proj({ a: P, ux: dirx, uy: diry }, t.b);
                const lo = Math.min(pa.t, pb.t), hi = Math.max(pa.t, pb.t);
                if (spanOverlap(lo, hi, 0.02, along - 0.02) <= 0) return false;
                return Math.min(pa.d, pb.d) < 0.05 || (pa.d < 0.05) !== (pb.d < 0.05);
              });
            if (blocked) continue;
            /* その直線全体の被覆が 1.8m 以上（壁らしい長さがある） */
            const cov = lineCoverage(idx, P, dirx, diry, 0.03);
            const total = cov.reduce((s, [x, y]) => s + (y - x), 0);
            if (total < 1.8) continue;
            /* すぐ横（0.35m 以内）の平行線が区間を覆っている物は、記号や二重線の
             * 片側の途切れ（開口ではない） */
            const parCover = idx.near(P[0] - along / 2 - 0.4, P[1] - along / 2 - 0.4, P[0] + along / 2 + 0.4, P[1] + along / 2 + 0.4)
              .some(t => {
                if (t.i === S.i || t.i === T.i || angDiff(t, { ux: dirx, uy: diry }) < 0.998) return false;
                const pa = proj({ a: P, ux: dirx, uy: diry }, t.a), pb = proj({ a: P, ux: dirx, uy: diry }, t.b);
                const off = (pa.d + pb.d) / 2;
                if (off < 0.04 || off > 0.35 || Math.abs(pa.d - pb.d) > 0.03) return false;
                return spanOverlap(Math.min(pa.t, pb.t), Math.max(pa.t, pb.t), 0, along) >= along * 0.9;
              });
            if (parCover) continue;
            const a = [P[0], P[1]], b = [q[0], q[1]];
            const key = [q3(Math.min(a[0], b[0])), q3(Math.min(a[1], b[1])), q3(Math.max(a[0], b[0])), q3(Math.max(a[1], b[1]))].join(',');
            if (seen.has(key)) continue;
            seen.add(key);
            gapSpans.push({ a, b, len: along });
          }
        }
      }
    }
  }

  /* ---------- 羽根線だけのドア：壁の線に直角に付いた短い線（先端が自由） ---------- */
  const leafSpans = [];
  for (const S of idx.items) {
    if (S.len < 0.55 || S.len > 1.35) continue;
    for (const end of [0, 1]) {
      const P = end ? S.b : S.a, Q = end ? S.a : S.b;
      /* 先端 Q に何も付いていないこと */
      const tipFree = !idx.near(Q[0] - 0.05, Q[1] - 0.05, Q[0] + 0.05, Q[1] + 0.05)
        .some(t => t.i !== S.i && (dPt(t.a, Q) < 0.05 || dPt(t.b, Q) < 0.05 || proj(t, Q).d < 0.03));
      if (!tipFree) continue;
      /* 根元 P が壁の線の上にあり、その線が P の両側へ 0.3m 以上続くこと */
      const hosts = idx.near(P[0] - 0.05, P[1] - 0.05, P[0] + 0.05, P[1] + 0.05)
        .filter(t => t.i !== S.i && proj(t, P).d < 0.03 && proj(t, P).t > -0.03 && proj(t, P).t < t.len + 0.03);
      const host = hosts.find(t => angDiff(t, S) <= 0.42); /* 壁と羽根は直角付近（65°〜115°） */
      if (!host) continue;
      /* 壁の線が根元の片側へ 0.3m 以上続くこと（もう片側は、ドアの切れ目そのもの
       * のこともあるので、続いていなくてもよい） */
      const cov = lineCoverage(idx, P, host.ux, host.uy, 0.03);
      const hostIv = cov.find(([x, y]) => x <= 0.01 && y >= -0.01);
      if (!hostIv || (0 - hostIv[0] < 0.30 && hostIv[1] - 0 < 0.30)) continue;
      /* 先端の先（同じ直線の上）に別の線がある物は、切れ目のある壁・間仕切り
       * そのもの（羽根線ではない） */
      const beyond = idx.near(Q[0] - 3.1, Q[1] - 3.1, Q[0] + 3.1, Q[1] + 3.1).some(t => {
        if (t.i === S.i || angDiff(t, S) < 0.998) return false;
        const pa = proj(S, t.a), pb = proj(S, t.b);
        if (Math.max(pa.d, pb.d) > 0.03) return false;
        const lo = Math.min(pa.t, pb.t), hi = Math.max(pa.t, pb.t);
        const tipT = end ? 0 : S.len, outDir = end ? -1 : 1;
        return outDir > 0 ? (lo > tipT + 0.25 && lo < tipT + 3.05) : (hi < tipT - 0.25 && hi > tipT - 3.05);
      });
      if (beyond) continue;
      /* 円弧のあるドアは openScan の担当（根元が円弧の中心と重なる物は除く） */
      if ((doors || []).some(d => d.c && dPt(d.c, P) < 0.12)) continue;
      leafSpans.push({ a: P, b: Q, len: S.len, host: [host.ux, host.uy] });
    }
  }
  /* 同じ壁に 3 本以上並ぶ羽根らしき線は、ブースの仕切りなどの並びとみて落とす */
  const leafKept = leafSpans.filter(L => {
    const same = leafSpans.filter(M => M !== L && Math.abs(M.host[0] * L.host[0] + M.host[1] * L.host[1]) > 0.98
      && Math.abs((M.a[0] - L.a[0]) * -L.host[1] + (M.a[1] - L.a[1]) * L.host[0]) < 0.06
      && Math.abs((M.a[0] - L.a[0]) * L.host[0] + (M.a[1] - L.a[1]) * L.host[1]) < 2.0);
    return same.length < 2;
  });

  /* ---------- 振り分け ---------- */
  const pushRun = (fi, n, ty, a, b, len, ev) => {
    (runs[fi] = runs[fi] || []).push({ ty, len: q3(len), a: [q3(a[0]), q3(a[1])], b: [q3(b[0]), q3(b[1])], n, src: 'open2', ev });
  };
  /* 候補は「面の辺に乗る物」だけに限る。面の内側の線（家具・器具・仕上げの線）は
   * 実図面では候補の形をいくらでも作るため、辺に乗らない物は出さない。
   * 窓はさらに「面が片側にだけある辺（外壁）」に限る：両側に面がある辺の平行線対は、
   * 実図面では机やカウンターの縁の方が圧倒的に多い（実測で確認） */
  const pushCand = (kind, a, b, len, ev, why) => {
    const nf = faceEdgesFor(a, b).length;
    if (kind === 'window' ? nf !== 1 : nf < 1) return;
    candidates.push({ kind, len: q3(len), a: [q3(a[0]), q3(a[1])], b: [q3(b[0]), q3(b[1])], cx: q3((a[0] + b[0]) / 2), cy: q3((a[1] + b[1]) / 2), ev, why });
  };
  const runSpans = [];
  const noteRun = (a, b) => runSpans.push([a, b]);

  /* 重ね開口：窓の対があれば窓の候補、内壁（両側に面）なら控除ラン。
   * 片側だけ面がある物は出さない：実図面では床の段差・仕上げの境界線が
   * 同じ形を作り、開口よりそちらの方が多い（実測で確認） */
  for (const o of overlaySpans) {
    if (onWindow(o.a, o.b)) continue; /* 窓として下で出す */
    if (overlapsExist(o.a, o.b)) continue;
    const fes = faceEdgesFor(o.a, o.b);
    if (fes.length >= 2) { fes.forEach(({ fi, n }) => pushRun(fi, n, 'g', o.a, o.b, o.len, 'overlay')); noteRun(o.a, o.b); }
  }

  /* 切れ目：控除には使わない（面の辺の切れ目は openScan の担当。ここで見つかるのは
   * openScan が拾えなかった分だけで、理由が曖昧なため候補止まりにする）。
   * 羽根線が端に付けばドア扱い。窓の対があれば窓の候補 */
  const usedLeaf = new Set();
  for (const g of gapSpans) {
    const leaf = leafKept.find((L, li) => !usedLeaf.has(li) && (dPt(L.a, g.a) < 0.05 || dPt(L.a, g.b) < 0.05));
    if (leaf) usedLeaf.add(leafKept.indexOf(leaf));
    if (onWindow(g.a, g.b)) { pushCand('window', g.a, g.b, g.len, 'gap+pair', '壁の切れ目の両側に平行線があります（窓の可能性）'); continue; }
    if (overlapsExist(g.a, g.b)) continue;
    pushCand(leaf ? 'door' : 'gap', g.a, g.b, g.len, leaf ? 'gap+leaf' : 'gap', leaf ? '壁の切れ目と羽根線があります（ドアの可能性）' : '壁の線に切れ目があります（開口の可能性）');
  }

  /* 羽根線（切れ目と組にならなかった物） */
  leafKept.forEach((L, li) => {
    if (usedLeaf.has(li)) return;
    /* 羽根の根元から、壁の線に沿って羽根の長さぶんがドアの区間 */
    const a = L.a, b = [L.a[0] + L.host[0] * L.len, L.a[1] + L.host[1] * L.len];
    const b2 = [L.a[0] - L.host[0] * L.len, L.a[1] - L.host[1] * L.len];
    /* 壁の被覆が続く側を選ぶ */
    const covP = coverInfo(lineCoverage(idx, a, L.host[0], L.host[1], 0.03), 0, L.len);
    const covM = coverInfo(lineCoverage(idx, a, -L.host[0], -L.host[1], 0.03), 0, L.len);
    const bb = (covM.inside || (covM.frac || 0) > (covP.frac || 0)) && !covP.inside ? b2 : b;
    if (overlapsExist(a, bb)) return;
    pushCand('door', a, bb, L.len, 'leaf', '壁から直角に出た羽根線があります（ドアの可能性）');
  });

  /* 窓（対だけ先に拾った物。重ね開口と重なる物は1件にまとめる） */
  for (const w of windowSpans) {
    const dup = candidates.some(c => c.kind === 'window' && dPt([c.cx, c.cy], [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2]) < 0.1)
      || runSpans.some(([a, b]) => { const L = dPt(a, b); const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L; const pa = proj({ a, ux, uy }, w.a), pb = proj({ a, ux, uy }, w.b); return Math.max(pa.d, pb.d) <= 0.06 && spanOverlap(0, L, Math.min(pa.t, pb.t), Math.max(pa.t, pb.t)) >= L * 0.5; });
    if (dup) continue;
    if (overlapsExist(w.a, w.b)) continue;
    pushCand('window', w.a, w.b, w.len, 'pair', '壁の線の両側に平行線の対があります（窓の可能性）');
  }

  /* 円弧のドアで、openScan のドアランに乗っていない物。
   * 被覆の判定は「中心（吊元）がドアランの線分の近くにあるか」で見る
   * （閉じた扉の区間は吊元から始まるため、中点との距離では拾い漏れる） */
  const dPtSeg = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    let t = L2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
  };
  const pairUsed = new Set();
  for (const d of doors || []) {
    if (!d || !d.c) continue;
    /* ペア（親子・両開き）の扉は、単体ではなくペア全幅で扱う：全幅が既に
     * ドアランで引かれていれば何も出さず、引かれていなければ全幅の候補を1件出す */
    const P = (pairs || []).find(p => p && p.big && p.small && (dPt(d.c, p.big.c) < 0.05 || dPt(d.c, p.small.c) < 0.05));
    if (P) {
      if (!pairUsed.has(P)) {
        pairUsed.add(P);
        if (pairSpanCoverage(open || {}, P) < P.w - 0.12) {
          const mid = [(P.big.c[0] + P.small.c[0]) / 2, (P.big.c[1] + P.small.c[1]) / 2];
          const ax = [P.small.c[0] - P.big.c[0], P.small.c[1] - P.big.c[1]];
          const al = Math.hypot(ax[0], ax[1]);
          if (al > 0) {
            const au = [ax[0] / al, ax[1] / al];
            const near = idx.near(mid[0] - 0.3, mid[1] - 0.3, mid[0] + 0.3, mid[1] + 0.3)
              .filter(t => Math.abs(t.ux * au[0] + t.uy * au[1]) > 0.98 && proj(t, mid).d < 0.3)
              .sort((x, y) => proj(x, mid).d - proj(y, mid).d)[0];
            if (near) {
              const pr = p => { const t = proj(near, p).t; return [near.a[0] + near.ux * t, near.a[1] + near.uy * t]; };
              pushCand('door', pr(P.big.c), pr(P.small.c), P.w, 'arc-pair', P.kind === 'oyako' ? '親子ドアの円弧のペアがありますが、開口として数えられていません' : '両開きドアの円弧のペアがありますが、開口として数えられていません');
            }
          }
        }
      }
      continue;
    }
    if (!(d.r >= 0.45 && d.r <= 1.25)) continue;
    const covered = existRuns.some(r => r.ty === 'd' && dPtSeg(d.c, r.a, r.b) < 0.30);
    if (covered) continue;
    /* 中心に一番近い壁の線に沿って、半径ぶんを区間とする */
    const near = idx.near(d.c[0] - 0.3, d.c[1] - 0.3, d.c[0] + 0.3, d.c[1] + 0.3)
      .filter(t => proj(t, d.c).d < 0.3).sort((x, y) => proj(x, d.c).d - proj(y, d.c).d)[0];
    if (!near) continue;
    const t0 = proj(near, d.c).t;
    const foot = [near.a[0] + near.ux * t0, near.a[1] + near.uy * t0];
    const covP = coverInfo(lineCoverage(idx, foot, near.ux, near.uy, 0.03), 0, d.r);
    const b = (covP.inside || (covP.frac || 0) >= 0.5) ? [foot[0] + near.ux * d.r, foot[1] + near.uy * d.r] : [foot[0] - near.ux * d.r, foot[1] - near.uy * d.r];
    if (overlapsExist(foot, b)) continue;
    pushCand('door', foot, b, d.r, 'arc', 'ドアの円弧がありますが、開口として数えられていません');
  }

  /* 候補どうしの重複（同じ区間を二重に出さない）：中心が近く長さが近い物は先勝ち */
  const kept = [];
  for (const c of candidates) {
    if (kept.some(k => Math.abs(k.cx - c.cx) < 0.1 && Math.abs(k.cy - c.cy) < 0.1 && Math.abs(k.len - c.len) < 0.15)) continue;
    kept.push(c);
  }
  return { runs, candidates: kept };
}
