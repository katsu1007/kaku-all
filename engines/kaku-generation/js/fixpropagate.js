/* 型の伝播 — 確定した器具と「同じブロックの複製」を、輪郭の照合で拾う層。
 *
 * 村中さんの案（2026-12-01）「正解のシンボルと図面のシンボルを縮尺と360°回転を
 * 合わせて判定させる」を、スパイク（~/workspace/kaku/work/symdict/
 * URINAL_TEMPLATE_SPIKE_2026-12-01.md）で測って残った使い道だけを実装した物。
 * スパイクの結論：
 *   - 同一ブロックの複製（回転・鏡像・縮尺違い）は距離 0.015 以下で当たり、
 *     他のカテゴリの型は 0.079 までしか近づかない。椅子225件からの誤爆 0。
 *   - 型の家族を跨いだ一般化はできない（家族を丸ごと外すと再現 0/12）。
 *     だから第一判定の置き換えには使わず、「1件確定したら、その複製へ
 *     伝播させる」層としてだけ使う。
 *
 * 伝播の規律（スパイクの分離 0.015 vs 0.079 から決めた）：
 *   - 輪郭距離（正規化した点群の対称 chamfer、回転＋鏡像の最良）が
 *     PROP_DIST_MAX = 0.03 以下。
 *   - 他のカテゴリの型への最良距離の PROP_MARGIN = 0.6 倍以下
 *     （双子なら相手は 0.079 以上なので比は 0.19 以下で通る。混同ペアの
 *     実測比 0.92＝大天の小便器 vs 椅子の型は通らない。スパイクで
 *     洗面器→小便器の誤爆が消えたマージン 0.9 より厳しくしてある）。
 *   - 型は「辞書の形証拠で確定した器具」と「人が判定した器具」だけ。
 *     家具クラスタの確定は競合（マージンの相手）には使うが、伝播元には
 *     しない（昇格には部屋の文脈が要るという fixpromote の規律を崩さない）。
 *
 * このモジュールは純粋関数だけ（案件・画面を知らない）。輪郭の取り出しは
 * js/fixshape.js の outlineFor（受理した集まり＝本体の線）、配線と記録は
 * js/project.js の applyTemplatePropagation。 */

/* 伝播と認める輪郭距離の上限（スパイク：双子 0.015 以下、他は 0.079 以上） */
export const PROP_DIST_MAX = 0.03;
/* 他カテゴリの最良距離に対する比の上限（根拠は上の注記） */
export const PROP_MARGIN = 0.6;

const MAX_POINTS = 200;    /* スパイクと同じ点数の上限 */
const COARSE_POINTS = 64;  /* 粗い回転探索で使う点数（速度のため） */
const SAMPLE_STEP = 0.01;  /* 線を点に割る刻み（m、スパイクと同じ10mm） */
const MIN_POINTS = 12;     /* これ未満は形として測れない（スパイクと同じ） */
const REFINE_GATE = 0.055; /* 粗い距離がこれ以下なら細かく測り直す */

/* 線の集まり → 正規化した点群 [[x,y], ...]（重心を原点に、RMS半径で割る。
 * 縦横比は保存する＝スパイクと同じ）。測れなければ null */
export function outlinePoints(segs) {
  if (!segs || !segs.length) return null;
  let pts = [];
  for (const s of segs) {
    if (!s || s.length < 4) continue;
    const L = Math.hypot(s[2] - s[0], s[3] - s[1]);
    const n = Math.max(1, Math.floor(L / SAMPLE_STEP));
    for (let k = 0; k <= n; k++) { const t = k / n; pts.push([s[0] + (s[2] - s[0]) * t, s[1] + (s[3] - s[1]) * t]); }
  }
  if (pts.length > MAX_POINTS) {
    const slim = [];
    for (let i = 0; i < MAX_POINTS; i++) slim.push(pts[Math.floor(i * (pts.length - 1) / (MAX_POINTS - 1))]);
    pts = slim;
  }
  if (pts.length < MIN_POINTS) return null;
  let cx = 0, cy = 0;
  pts.forEach(p => { cx += p[0]; cy += p[1]; });
  cx /= pts.length; cy /= pts.length;
  let ms = 0;
  const q = pts.map(p => { const x = p[0] - cx, y = p[1] - cy; ms += x * x + y * y; return [x, y]; });
  ms /= pts.length;
  if (!(ms > 0)) return null;
  const rms = Math.sqrt(ms);
  return q.map(p => [p[0] / rms, p[1] / rms]);
}

/* 回転不変の署名（候補の絞り込み専用。判定には使わない）：
 * 半径のヒストグラム（16区間・重み1.5）＋主軸まわりの角度ヒストグラム
 * （18区間）。スパイクの signature と同じ作り */
export function signatureOf(pts) {
  if (!pts || !pts.length) return null;
  const rh = new Array(16).fill(0);
  pts.forEach(p => {
    const r = Math.hypot(p[0], p[1]);
    let b = Math.floor(r / 2.2 * 16); if (b < 0) b = 0; if (b > 15) b = 15;
    rh[b]++;
  });
  let sxx = 0, syy = 0, sxy = 0;
  pts.forEach(p => { sxx += p[0] * p[0]; syy += p[1] * p[1]; sxy += p[0] * p[1]; });
  sxx /= pts.length; syy /= pts.length; sxy /= pts.length;
  /* 対称2×2行列の最大固有ベクトル（閉形式） */
  const tr = sxx + syy, det = sxx * syy - sxy * sxy;
  const disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
  const lam = tr / 2 + disc;
  let ax, ay;
  if (Math.abs(sxy) > 1e-12) { ax = sxy; ay = lam - sxx; }
  else if (sxx >= syy) { ax = 1; ay = 0; } else { ax = 0; ay = 1; }
  const al = Math.hypot(ax, ay) || 1; ax /= al; ay /= al;
  const ah = new Array(18).fill(0);
  pts.forEach(p => {
    const proj = p[0] * ax + p[1] * ay, perp = p[0] * -ay + p[1] * ax;
    let b = Math.floor((Math.atan2(perp, proj) + Math.PI) / (2 * Math.PI) * 18); if (b < 0) b = 0; if (b > 17) b = 17;
    ah[b]++;
  });
  const n = pts.length;
  return [...rh.map(v => v / n * 1.5), ...ah.map(v => v / n)];
}

const sigDist = (a, b) => {
  if (!a || !b) return Infinity;
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s);
};

/* 点群を回転（＋鏡像）した物を作る。スパイクの rot と同じ（x を反転してから回す） */
function rotPts(P, deg, mirror) {
  const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  return P.map(p => { const x = p[0] * mirror, y = p[1]; return [x * ca - y * sa, x * sa + y * ca]; });
}

/* 対称 chamfer（平均）。スパイクと同じ定義 */
function chamfer(P, Q) {
  const m = P.length, n = Q.length;
  const dminP = new Float64Array(m).fill(Infinity);
  const dminQ = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < m; i++) {
    const px = P[i][0], py = P[i][1];
    for (let j = 0; j < n; j++) {
      const dx = px - Q[j][0], dy = py - Q[j][1];
      const d2 = dx * dx + dy * dy;
      if (d2 < dminP[i]) dminP[i] = d2;
      if (d2 < dminQ[j]) dminQ[j] = d2;
    }
  }
  let sP = 0, sQ = 0;
  for (let i = 0; i < m; i++) sP += Math.sqrt(dminP[i]);
  for (let j = 0; j < n; j++) sQ += Math.sqrt(dminQ[j]);
  return 0.5 * (sP / m + sQ / n);
}

const subPts = (P, cap) => {
  if (P.length <= cap) return P;
  const out = [];
  for (let i = 0; i < cap; i++) out.push(P[Math.floor(i * (P.length - 1) / (cap - 1))]);
  return out;
};

/* 2つの正規化点群の輪郭距離：回転10°刻み＋鏡像で粗く探し、上位2候補を
 * ±10°／2.5°刻みで精密化する（スパイクの best_dist_raw と同じ手順）。
 * 粗い段は点数を絞って速くし、粗い最良が REFINE_GATE 以下の時だけ
 * 全点で測り直す（双子は粗くても 0.015 付近に来るので取りこぼさない） */
export function outlineDistance(Pa, Pb) {
  if (!Pa || !Pb) return Infinity;
  const ca = subPts(Pa, COARSE_POINTS), cb = subPts(Pb, COARSE_POINTS);
  const cand = [];
  for (const m of [1, -1]) {
    for (let deg = 0; deg < 360; deg += 10) cand.push([chamfer(rotPts(ca, deg, m), cb), deg, m]);
  }
  cand.sort((a, b) => a[0] - b[0]);
  let best = cand[0][0];
  if (best > REFINE_GATE) return best;
  best = Infinity;
  for (const [, deg0, m] of cand.slice(0, 2)) {
    for (let dd = -10; dd <= 10.01; dd += 2.5) {
      const d = chamfer(rotPts(Pa, deg0 + dd, m), Pb);
      if (d < best) best = d;
    }
  }
  return best;
}

/* 伝播の計画を立てる（純粋関数）。
 * sources: [{ id, type, pts, adoptable }] — adoptable=false は競合専用（家具の確定）。
 *   伝播元になれるのは adoptable=true の物だけ。type は器具の種類
 *   （'urinal' 等）。競合の type は種類と衝突しない名前（'furn:椅子' 等）を
 *   呼び出し側が付ける。
 * targets: [{ id, pts }]
 * 戻り値: [{ id, type, srcId, dist, second }]（dist・second は記録用に丸めた物。
 *   second は他のカテゴリへの最良距離、相手が無ければ null）
 * 同じ id の相手は測らない（自分の型に自分を伝播させない） */
export function planPropagation({ sources = [], targets = [] } = {}) {
  const out = [];
  const src = (sources || []).filter(s => s && s.pts);
  if (!src.length) return out;
  const byType = new Map();
  src.forEach(s => { if (!byType.has(s.type)) byType.set(s.type, []); byType.get(s.type).push(s); });
  const sigCache = new Map();
  const sigOf = o => { if (!sigCache.has(o)) sigCache.set(o, signatureOf(o.pts)); return sigCache.get(o); };
  for (const t of targets || []) {
    if (!t || !t.pts) continue;
    const tSig = sigOf(t);
    /* カテゴリごとに、署名の近い順に2件まで実測する（スパイクの事前絞りと同じ役目） */
    const bestByType = new Map();
    for (const [type, group] of byType) {
      const near = group.filter(s => s.id !== t.id)
        .sort((a, b) => sigDist(tSig, sigOf(a)) - sigDist(tSig, sigOf(b))).slice(0, 2);
      for (const s of near) {
        const d = outlineDistance(t.pts, s.pts);
        const cur = bestByType.get(type);
        if (!cur || d < cur.dist) bestByType.set(type, { dist: d, srcId: s.id, adoptable: !!s.adoptable });
      }
    }
    let win = null, second = Infinity;
    for (const [type, r] of bestByType) {
      if (r.adoptable && (!win || r.dist < win.dist)) win = { type, ...r };
    }
    if (!win) continue;
    for (const [type, r] of bestByType) {
      if (type !== win.type && r.dist < second) second = r.dist;
    }
    if (!(win.dist <= PROP_DIST_MAX)) continue;
    /* マージンは厳密な不等号で見る：同点（比が立たない）時は決めない */
    if (second !== Infinity && !(win.dist < PROP_MARGIN * second)) continue;
    out.push({ id: t.id, type: win.type, srcId: win.srcId, dist: Math.round(win.dist * 10000) / 10000, second: second === Infinity ? null : Math.round(second * 10000) / 10000 });
  }
  return out;
}
