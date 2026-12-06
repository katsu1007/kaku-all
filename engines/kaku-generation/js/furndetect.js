/* 家具（机・椅子など）の検出 — 図面の線から「形の集まり」を切り出して特徴を出す。
 * 器具の読み取り（js/legacy.js、衛生器具が対象）とは別に、線の集まりを端点の近さでつなぎ、
 * 外形・曲線の割合・閉じ具合・内側の線の本数を数える。判定（何であるか）は js/symdict.js が行い、
 * ここでは幾何の特徴だけを返す。壁のように図面全体につながる線は巨大な集まりになるので、
 * 大きさで候補から外れる。交点で交わるだけの線（机の上に乗る椅子など）はつながったと見ない
 * （端点同士の近さだけでつなぐ）ので、重なっていても別々の形として残る。 */

const TOL = 0.045;   /* 端点同士を「つながっている」と見る距離（m） */
const CELL = 0.05;   /* 空間グリッドの一辺（m） */
const SHORT_SEG = 0.08; /* これより短い線は「曲線の近似」と見る長さ（m）。円弧はエンジンが短い線の連なりで渡してくる */

const q3 = v => Math.round(v * 1000) / 1000;

/* segs: [[x1,y1,x2,y2], ...]（m）。fixtures: [{ b:[x0,y0,x1,y1] }]、doors: [{ c:[x,y], r }]。
 * 戻り値: [{ b, short, long, arcShare, closed, dividers, n, coreTiny, cornerArc, medRel }]
 * （short/long は mm、b は m。coreTiny は中央の微小線の本数＝水栓の小円の材料、sw.62。
 * cornerArc/medRel は大きさに依らない形の特徴、sw.70 の材料：
 * cornerArc＝外形の四隅（25%×25%）にある短い線の長さ割合（角の丸みの材料）、
 * medRel＝線の長さの中央値÷外形の長辺（線の粗さの材料）） */
/* かたまりの線のうち、ドアの部品（開く円弧の上・吊り元から半径方向に出る扉の板）に乗る長さの割合 */
function doorPartShare(segs, dr) {
  const r = +dr.r || 0.8, hx = dr.c[0], hy = dr.c[1];
  let all = 0, on = 0;
  for (const s of segs) {
    const L = Math.hypot(s[2] - s[0], s[3] - s[1]); all += L;
    const d0 = Math.hypot(s[0] - hx, s[1] - hy), d1 = Math.hypot(s[2] - hx, s[3] - hy);
    if (Math.abs(d0 - r) < 0.05 && Math.abs(d1 - r) < 0.05) { on += L; continue; }        // 円弧の上
    const cr = Math.abs((s[2] - s[0]) * (hy - s[1]) - (s[3] - s[1]) * (hx - s[0])) / (L || 1);   // 吊り元から線までの距離
    if (cr < 0.05 && Math.max(d0, d1) < r + 0.05) on += L;                                  // 吊り元を通る扉の板
  }
  return all > 0 ? on / all : 0;
}

export function detectFurniture(segs, fixtures = [], doors = []) {
  const S = (segs || []).filter(s => s && s.length >= 4 && (Math.abs(s[2] - s[0]) > 1e-9 || Math.abs(s[3] - s[1]) > 1e-9));
  const n = S.length;
  if (!n) return [];

  /* 端点の近さで線をつなぐ（union-find） */
  const par = new Int32Array(n);
  for (let i = 0; i < n; i++) par[i] = i;
  const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
  const ends = []; /* {x, y, seg, pair} pair=別の線の端点と近かった印 */
  const grid = new Map();
  const cellOf = (x, y) => Math.floor(x / CELL) + ':' + Math.floor(y / CELL);
  S.forEach((s, i) => {
    [[s[0], s[1]], [s[2], s[3]]].forEach(([x, y]) => {
      const e = { x, y, seg: i, pair: false };
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
        const arr = grid.get(gx + ':' + gy); if (!arr) continue;
        for (const o of arr) {
          const dx = o.x - x, dy = o.y - y;
          if (dx * dx + dy * dy <= TOL * TOL) { union(i, o.seg); e.pair = true; o.pair = true; }
        }
      }
      const k = cellOf(x, y);
      let arr = grid.get(k); if (!arr) { arr = []; grid.set(k, arr); }
      arr.push(e); ends.push(e);
    });
  });

  /* つながった集まりごとに特徴を出す */
  const comp = new Map();
  for (let i = 0; i < n; i++) { const r = find(i); let a = comp.get(r); if (!a) { a = []; comp.set(r, a); } a.push(i); }
  const pairOf = new Map(); /* seg -> [つながった端点数, 端点総数] */
  ends.forEach(e => { const a = pairOf.get(e.seg) || [0, 0]; a[1]++; if (e.pair) a[0]++; pairOf.set(e.seg, a); });

  /* 大きすぎる集まり（400本超、または家具の大きさを超える物）は、机の継ぎ目・壁の長い線で椅子や机がつながってしまった物。前は丸ごと捨てていた。
     1m 以上の長い線を外して、残りの線だけで端点の近さでつなぎ直し、分かれた小さい集まりを別の入れ物に足す（今までの候補は変えない） */
  const splitComps = [], longComps = [];   /* longComps：今までの分け直しの並びを変えないよう、後ろに足す */
  const tooBig = idxs => { if (idxs.length > 400) return true; if (idxs.length < 4) return false;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of idxs) { const s = S[i]; x0 = Math.min(x0, s[0], s[2]); x1 = Math.max(x1, s[0], s[2]); y0 = Math.min(y0, s[1], s[3]); y1 = Math.max(y1, s[1], s[3]); }
    return Math.min(x1 - x0, y1 - y0) > 2.0 || Math.max(x1 - x0, y1 - y0) > 7.2; };   /* 机と椅子がくっついて家具の大きさを超えた物も分け直す（工場の図面の長机のまわりの椅子） */
  /* 線の番号の並びを、端点の近さ（TOL）でつなぎ直してかたまりに分ける */
  const regroup = list => {
    if (list.length < 3) return [];
    const sp = new Map(list.map(i => [i, i]));
    const sf = a => { while (sp.get(a) !== a) { sp.set(a, sp.get(sp.get(a))); a = sp.get(a); } return a; };
    const g2 = new Map();
    for (const i of list) {
      const s = S[i];
      for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) {
        const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
        for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
          for (const [ox, oy, oi] of g2.get(gx + ':' + gy) || []) {
            if ((ox - x) ** 2 + (oy - y) ** 2 <= TOL * TOL) { const a = sf(i), b = sf(oi); if (a !== b) sp.set(a, b); }
          }
        }
        const k = cx + ':' + cy; let arr = g2.get(k); if (!arr) { arr = []; g2.set(k, arr); } arr.push([x, y, i]);
      }
    }
    const sub = new Map();
    for (const i of list) { const r = sf(i); let a = sub.get(r); if (!a) { a = []; sub.set(r, a); } a.push(i); }
    return [...sub.values()];
  };
  for (const idxs of comp.values()) {
    if (!tooBig(idxs)) continue;
    const keep = idxs.filter(i => Math.hypot(S[i][2] - S[i][0], S[i][3] - S[i][1]) < 1.0);
    for (const a of regroup(keep)) if (a.length >= 3 && a.length <= 400) splitComps.push(a);
    /* 外した長い線だけでできる形（椅子に囲まれた長机・テーブルの天板）も候補にする。
       壁まで入った大きい集まり（400本超）からは出さない（部屋の輪郭を机と見ないように） */
    if (idxs.length <= 400) {
      const longs = idxs.filter(i => Math.hypot(S[i][2] - S[i][0], S[i][3] - S[i][1]) >= 1.0);
      for (const a of regroup(longs)) if (a.length >= 3 && a.length <= 40) longComps.push(a);
    }
  }
  /* 人の絵などの細かい形にくっついた四角（人が向かう机の天板）：35cm 以上の直線 4 本が端どうしでつながって閉じた物を取り出す。
     家具の一覧には出さず（印 sub）、机と椅子の見分け（js/tableseat.js）だけが使う */
  const subComps = [];
  for (const idxs of comp.values()) {
    if (idxs.length < 200 || idxs.length > 600) continue;   /* 人の絵は線が多い（200 本以上）。椅子の座面の四角を拾わないように */
    /* 400 本を超える人の絵（机とくっついた物）は、そのままでは家具の候補にならないので、1人分の大きさならまるごと候補にする（印 person） */
    if (idxs.length > 400) { let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
      for (const i of idxs) { const q = S[i]; a0 = Math.min(a0, q[0], q[2]); a1 = Math.max(a1, q[0], q[2]); b0 = Math.min(b0, q[1], q[3]); b1 = Math.max(b1, q[1], q[3]); }
      const sw = Math.min(a1 - a0, b1 - b0), lw = Math.max(a1 - a0, b1 - b0);
      if (sw >= 0.33 && sw <= 0.9 && lw <= 1.2) subComps.push(Object.assign([...idxs], { person: true })); }
    const lg = idxs.filter(i => Math.hypot(S[i][2] - S[i][0], S[i][3] - S[i][1]) >= 0.35);
    for (const a of regroup(lg)) {
      if (a.length !== 4) continue;
      const ends = a.flatMap(i => [[S[i][0], S[i][1]], [S[i][2], S[i][3]]]);
      if (ends.every(([x, y], k) => ends.some(([u, v], m) => m !== k && Math.floor(m / 2) !== Math.floor(k / 2) && (u - x) ** 2 + (v - y) ** 2 <= TOL * TOL))) subComps.push(a);
    }
  }
  const cands = [], doorCands = [], splitCands = [], dupCands = [];
  const compList = [...comp.values(), ...[...splitComps, ...longComps].map(a => Object.assign(a, { split: true })), ...subComps.map(a => Object.assign(a, { split: true, sub: true }))];
  let capped = false; /* 今までどおり、候補が 800 に達したら普通の集まりは見ない */
  for (const idxs of compList) {
    if (capped && !idxs.split) continue;
    if (idxs.length < 3 || (idxs.length > 400 && !idxs.person)) continue;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, len = 0, shortLen = 0, paired = 0, endTotal = 0;
    const segLens = [];
    for (const i of idxs) {
      const s = S[i];
      x0 = Math.min(x0, s[0], s[2]); x1 = Math.max(x1, s[0], s[2]);
      y0 = Math.min(y0, s[1], s[3]); y1 = Math.max(y1, s[1], s[3]);
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]);
      len += L; if (L < SHORT_SEG) shortLen += L;
      segLens.push(L);
      const pr = pairOf.get(i); paired += pr[0]; endTotal += pr[1];
    }
    /* 角の丸み（cornerArc）：四隅の 25%×25% に中点がある短い線の長さ割合。
     * 小便器は壁側が直線・前縁だけが弧で四隅に短い線がほぼ無い（実測 12 件で平均 0.024・最大 0.084）のに、
     * 事務椅子は四隅とも丸く 0.26 前後になる（実測 225 件）。大きさに依らない形の特徴。
     * 線の粗さ（medRel）：中央値が長辺の半分を超える形は「数本の長い直線だけ」で、
     * 曲線を多数の短い線で近似する衛生器具の記号ではあり得ない（実測：小便器 0.008 前後、
     * 誤認された通り芯印などは 0.8〜1.0）。実測の記録は work/symdict/FEATURE_HUNT_2026-11-29.md */
    const w = x1 - x0, h = y1 - y0;
    let short = Math.min(w, h), long = Math.max(w, h), rot = 0, of = null;
    /* 斜めに置いた物（机・椅子）：向きをそろえてから大きさと形を測る（かつの方針「縮尺・回転を合わせて辞書と照らす」）。
       端点を 1° ずつ回して、外の四角がいちばん小さくなる向きを取る。縦横の向きより 6% 以上小さい時だけ使う */
    if (idxs.length <= 400 && w > 0 && h > 0 && len > 0 && shortLen / len <= 0.3) {   /* 丸みの多い形（椅子など）は回すと外の四角が小さく見えるので、直線でできた形（机・テーブル）だけ */
      let best = w * h, bf = null;
      for (let a = 1; a < 90; a++) {
        const t = a * Math.PI / 180, c = Math.cos(t), sn = Math.sin(t);
        let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
        for (const i of idxs) { const s = S[i];
          for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) { const u = x * c + y * sn, v = -x * sn + y * c; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; } }
        const ar = (u1 - u0) * (v1 - v0);
        if (ar < best) { best = ar; bf = { a, c, sn, u0, u1, v0, v1 }; }
      }
      /* 回した向きに沿う線（±3°）が長さの 8 割以上ある時だけ（斜めの壁と縦横の線が混ざった集まりを机と見ないように） */
      if (bf && best < w * h * 0.94) { let al = 0;
        for (const i of idxs) { const s = S[i], L = Math.hypot(s[2] - s[0], s[3] - s[1]); if (!L) continue;
          const d = ((Math.atan2(s[3] - s[1], s[2] - s[0]) * 180 / Math.PI - bf.a) % 90 + 90) % 90; if (d <= 3 || d >= 87) al += L; }
        if (al < len * 0.8) bf = null; }
      /* 回すと極端に細長くなる物（斜めの壁の2本線）は回さない（縦横の大きさのまま＝家具の大きさに入らない） */
      if (bf && best < w * h * 0.94) { const s2 = Math.min(bf.u1 - bf.u0, bf.v1 - bf.v0), l2 = Math.max(bf.u1 - bf.u0, bf.v1 - bf.v0);
        if (l2 <= s2 * 6) { of = bf; rot = bf.a; short = s2; long = l2; } }
    }
    /* 測る向きの座標（斜めの時は回した座標、縦横の時はそのまま）。0〜1 に直す */
    const toUV = of ? (x, y) => [((x * of.c + y * of.sn) - of.u0) / (of.u1 - of.u0), ((-x * of.sn + y * of.c) - of.v0) / (of.v1 - of.v0)]
                    : (x, y) => [(x - x0) / w, (y - y0) / h];
    /* 外まわりの線（rim）：外の四角の4辺の上（2cm 以内・平行）に乗る線の長さ ÷ 周り。四角の天板なら 1 前後（島の机のように中に仕切りがあっても） */
    let rimLen = 0;
    {
      const sw = of ? (of.u1 - of.u0) : w, sh = of ? (of.v1 - of.v0) : h;
      for (const i of idxs) { const s = S[i];
        const [ua, va] = toUV(s[0], s[1]), [ub, vb] = toUV(s[2], s[3]);
        const eu = 0.02 / (sw || 1), ev = 0.02 / (sh || 1);
        const onV = (Math.abs(ua) <= eu && Math.abs(ub) <= eu) || (Math.abs(ua - 1) <= eu && Math.abs(ub - 1) <= eu);
        const onH = (Math.abs(va) <= ev && Math.abs(vb) <= ev) || (Math.abs(va - 1) <= ev && Math.abs(vb - 1) <= ev);
        if (onV) rimLen += Math.abs(vb - va) * sh; else if (onH) rimLen += Math.abs(ub - ua) * sw; }
    }
    let cornerLen = 0;
    {
      let k = 0;
      for (const i of idxs) {
        const s = S[i], L = segLens[k++];
        if (L >= SHORT_SEG || !(w > 0) || !(h > 0)) continue;
        const [u, v] = toUV((s[0] + s[2]) / 2, (s[1] + s[3]) / 2);
        if ((u < 0.25 || u > 0.75) && (v < 0.25 || v > 0.75)) cornerLen += L;
      }
    }
    segLens.sort((a, b) => a - b);
    const medLen = segLens.length ? segLens[Math.floor(segLens.length / 2)] : 0;
    if (short < 0.28 || short > 2.0 || long < 0.28 || long > 7.2) continue;
    const pairRatio = endTotal ? paired / endTotal : 0;
    if (pairRatio < 0.5) continue; /* 端点が半分もつながっていない形は、ばらけた線の集まりと見る */
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    /* 器具として拾われている物はそちらに任せる（二重に出さない） */
    let dup = false;
    for (const f of fixtures || []) {
      if (!f || !f.b) continue;
      const fx0 = Math.min(f.b[0], f.b[2]) - 0.06, fx1 = Math.max(f.b[0], f.b[2]) + 0.06;
      const fy0 = Math.min(f.b[1], f.b[3]) - 0.06, fy1 = Math.max(f.b[1], f.b[3]) + 0.06;
      if (cx >= fx0 && cx <= fx1 && cy >= fy0 && cy <= fy1) { dup = true; break; }
      const ix = Math.max(0, Math.min(x1, fx1 - 0.06) - Math.max(x0, fx0 + 0.06)), iy = Math.max(0, Math.min(y1, fy1 - 0.06) - Math.max(y0, fy0 + 0.06));
      const area = w * h, iou = (ix * iy) / (area + (fx1 - fx0) * (fy1 - fy0) - ix * iy || 1);
      if (iou > 0.35) { dup = true; break; }
    }
    /* ドア（扉の線＋開く円弧）の近くは椅子などと間違えやすいので出さない。ただし、ブースの便器・SK も必ずドアのそばに
       あるので、ドアのそばでも、かたまりの線がドアの部品（開く円弧の上・吊り元から出る扉の板）でできていない物は残す
       （大天の図面で、ブースの洋便器・掃除流しを落としていた。かつが確かめた・2026-11-30） */
    let doorNear = false, doorSide = false;
    for (const dr of doors || []) {
      if (!dr || !dr.c) continue;
      const r = (+dr.r || 0.8) + 0.2;
      const near = Math.hypot(cx - dr.c[0], cy - dr.c[1]) < r || (dr.m && Math.hypot(cx - dr.m[0], cy - dr.m[1]) < r * 0.7);
      if (!near) continue;
      if (doorPartShare(idxs.map(i => S[i]), dr) >= 0.2) { doorNear = true; break; }
      doorSide = true;
    }
    if (doorNear) continue;
    /* ドアのそば（ドアの部品ではない）のかたまりは、前は出していなかった。今までの候補（並び・数・倍率の推定・一覧）を
       変えないよう、別の入れ物に分けて、いちばん後ろに「door」の印を付けて足す（器具への昇格だけが使う） */
    /* 器具と重なるかたまり：前は捨てていた。器具の方が「器具ではない」に直された時（椅子を便器・洗面台と拾っていた等）に
       家具として出せるよう、印（fxdup）を付けていちばん後ろに足す。家具の一覧には、重なる器具が「器具ではない」の時だけ出す（project.js の symList） */
    if (dup && dupCands.length >= 200) continue;
    const into = dup ? dupCands : idxs.split ? splitCands : doorSide ? doorCands : cands;
    into.push({
      b: [q3(x0), q3(y0), q3(x1), q3(y1)],
      short: Math.round(short * 1000), long: Math.round(long * 1000),
      arcShare: len > 0 ? Math.round(Math.min(1, shortLen / len) * 100) / 100 : 0,
      closed: pairRatio >= 0.75,
      pairRatio: Math.round(pairRatio * 100) / 100,
      dividers: 0, inner: 0, cross: false, n: idxs.length, members: new Set(idxs), rot, of, sub: !!idxs.sub,
      cornerArc: len > 0 ? Math.round((cornerLen / len) * 1000) / 1000 : 0,
      medRel: long > 0 ? Math.round((medLen / long) * 1000) / 1000 : 0,
      fill: Math.round(len / (2 * (short + long)) * 100) / 100,   /* 線の長さの合計 ÷ 外の四角の周り（四角の天板なら 1 前後） */
      rim: Math.round(Math.min(1, rimLen / (2 * (short + long))) * 100) / 100
    });
    if (!idxs.split && cands.length >= 800) capped = true;
    if (splitCands.length >= 300) break;
    if (doorSide && doorCands.length >= 200) doorCands.pop();
  }

  /* 内側の線（分割線・中心の十字など）を数える。候補の外形の中にすっぽり入る線だけを見る */
  /* 排水口の丸（SK）：真ん中に、1.5cm 未満の微小線でできた半径 1.5〜6cm の小さい丸がある物。微小線の真ん中を 20cm のマスに分けて覚える */
  const tinyG = new Map();
  for (const s of S) {
    if (Math.hypot(s[2] - s[0], s[3] - s[1]) >= 0.015) continue;
    const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2, k = Math.floor(mx / 0.2) + ':' + Math.floor(my / 0.2);
    let a = tinyG.get(k); if (!a) { a = []; tinyG.set(k, a); } a.push([mx, my]);
  }
  const drainOf = c => {
    const cx = (c.b[0] + c.b[2]) / 2, cy = (c.b[1] + c.b[3]) / 2, gx = Math.floor(cx / 0.2), gy = Math.floor(cy / 0.2);
    let n = 0;
    for (let i = gx - 1; i <= gx + 1; i++) for (let j = gy - 1; j <= gy + 1; j++) for (const [x, y] of tinyG.get(i + ':' + j) || []) {
      const r = Math.hypot(x - cx, y - cy); if (r >= 0.015 && r <= 0.06) n++;
    }
    return n;
  };
  /* 斜めの物の外の四角の4つの角（図面の座標・m） */
  const obox = o => [[o.u0, o.v0], [o.u1, o.v0], [o.u1, o.v1], [o.u0, o.v1]].map(([u, v]) => [q3(u * o.c - v * o.sn), q3(u * o.sn + v * o.c)]);
  const finish = cands => {
  if (cands.length) {
    const inset = 0.02;
    for (let i = 0; i < n; i++) {
      const s = S[i];
      const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
      for (const c of cands) {
        if (mx < c.b[0] || mx > c.b[2] || my < c.b[1] || my > c.b[3]) continue;
        if (c.of) { /* 斜めの物：回した座標で、外の四角の中にすっぽり入る線を数える（十字の印は縦横の物だけで見る） */
          const o = c.of, ins = (x, y) => { const u = x * o.c + y * o.sn, v = -x * o.sn + y * o.c; return u > o.u0 + inset && u < o.u1 - inset && v > o.v0 + inset && v < o.v1 - inset; };
          if (!(ins(s[0], s[1]) && ins(s[2], s[3]))) continue;
          if (c.members.has(i)) c.inner++; else c.dividers++;
          continue;
        }
        const inside = s[0] > c.b[0] + inset && s[0] < c.b[2] - inset && s[2] > c.b[0] + inset && s[2] < c.b[2] - inset &&
                       s[1] > c.b[1] + inset && s[1] < c.b[3] - inset && s[3] > c.b[1] + inset && s[3] < c.b[3] - inset;
        if (!inside) continue;
        /* 中心を通る十字（通り芯の丸印など）は家具ではない印。輪郭につながっている場合もあるので、集まりの中の線も見る */
        const ccx = (c.b[0] + c.b[2]) / 2, ccy = (c.b[1] + c.b[3]) / 2;
        const horiz = Math.abs(s[3] - s[1]) < 0.02 && Math.abs(my - ccy) < 0.05 && Math.abs(s[2] - s[0]) > (c.b[2] - c.b[0]) * 0.7;
        const vert = Math.abs(s[2] - s[0]) < 0.02 && Math.abs(mx - ccx) < 0.05 && Math.abs(s[3] - s[1]) > (c.b[3] - c.b[1]) * 0.7;
        if (horiz) c.crossH = true;
        if (vert) c.crossV = true;
        if (c.members.has(i)) { c.inner++; continue; }
        c.dividers++;
      }
    }
    for (const c of cands) {
      c.cross = !!(c.crossH && c.crossV);
      delete c.crossH; delete c.crossV;
      c.dividers = Math.min(99, c.dividers);
      /* 水栓の小円の材料（sw.62）：集まり自身の線のうち、短辺の2%以下の微小線で、
       * 外形の中央 50%×50% に中点がある物の本数。壁掛け洗面器の水栓は Ø55mm 級の
       * 小円が多数の微小線で描かれ、ボウルの中央に来る（トイレ改修の図面の洗面器3件で79本、
       * 同寸法帯の小便器・椅子は全件0本。~/workspace/kaku/work/correctness/
       * MITSUYA_BASIN_RESULTS.md）。判定は symdict 側（classifyCluster の水栓分岐）。 */
      const tinyMax = (c.short / 1000) * 0.02;
      const ccx = (c.b[0] + c.b[2]) / 2, ccy = (c.b[1] + c.b[3]) / 2;
      const hw = (c.b[2] - c.b[0]) * 0.25, hh = (c.b[3] - c.b[1]) * 0.25;
      const o = c.of;
      let ct = 0;
      for (const i of c.members) {
        const s = S[i];
        if (Math.hypot(s[2] - s[0], s[3] - s[1]) > tinyMax) continue;
        const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
        if (o) { const u = ((mx * o.c + my * o.sn) - o.u0) / (o.u1 - o.u0), v = ((-mx * o.sn + my * o.c) - o.v0) / (o.v1 - o.v0); if (Math.abs(u - 0.5) <= 0.25 && Math.abs(v - 0.5) <= 0.25) ct++; }
        else if (Math.abs(mx - ccx) <= hw && Math.abs(my - ccy) <= hh) ct++;
      }
      c.coreTiny = ct;
      delete c.members;
    }
  }

  /* 円だけの形（通り芯の丸印・丸い記号）は、内側に自分の線が無い・中心に十字がある場合は家具と見ない */
  return cands.filter(c => !(c.arcShare >= 0.85 && c.inner === 0) && !(c.cross && c.arcShare >= 0.6))
    .map(c => ({ b: c.b, short: c.short, long: c.long, arcShare: c.arcShare, closed: c.closed, dividers: c.dividers, n: c.n, coreTiny: c.coreTiny || 0, cornerArc: c.cornerArc || 0, medRel: c.medRel || 0, fill: c.fill, rim: c.rim, ...(c.sub ? { sub: true } : {}), ...(c.of ? { rot: c.rot, ob: obox(c.of) } : {}) }));
  };
  /* ドアのそばの候補は印（door）を付けて後ろに足す。今までの候補の並び・数は変えない */
  /* 排水口の数（drain）は、器具への昇格（SK）にだけ使う。8本以上の時だけ覚える（今までの候補の中身は変えない） */
  const withDrain = c => { const n = drainOf(c); return n >= 8 ? { ...c, drain: n } : c; };
  return [...finish(cands).slice(0, 500).map(withDrain), ...finish(splitCands).map(c => withDrain({ ...c, split: true })), ...finish(doorCands).map(c => withDrain({ ...c, door: true })), ...finish(dupCands).map(c => ({ ...c, fxdup: true }))];
}

/* 今までどおりの家具の候補（ドアのそばの物を除く）。器具への昇格以外は、こちらを使う */
export const baseFurn = fu => (fu || []).filter(c => !(c && (c.door || c.fxdup || c.sub)));
