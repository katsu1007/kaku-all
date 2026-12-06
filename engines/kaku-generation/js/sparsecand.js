/* 疎な小記号の候補化（Manus吸収・第1弾、2026-12-06）
 * --------------------------------------------------------------------
 * 現況図のように疎に描かれた小記号は、家具検出（js/furndetect.js）の候補形成を
 * すり抜ける。日本モウルド（sample4・上側シート＝現況図）で村中さんが確認した
 * 2件が実例で、落ち方は2通りあった（実測：work/manuscmp/probe_sparse*.mjs）：
 *   - 洗面台 490×500（SYM-00035）：輪郭が破線（plan.dsegs）で描かれていて、
 *     実線プール（plan.segs）に輪郭そのものが無い。
 *   - 流し台 505×1200（SYM-00033）：輪郭は実線だが、底辺が長いカウンター線の
 *     一区間と共有され、角の端点一致で周りの線と1つの巨大な成分（1011本）に
 *     合体し、家具検出の「400本超は捨てる」上限で丸ごと落ちる。
 * どちらも「閉じた輪郭」は線プール（実線＋破線）の中に実在する。そこで、
 * 線を長さで絞って輪郭化（js/polygonize.js）し、閉じた輪のうち寸法の帯に
 * 入る物だけを、家具側の候補として足す。対象は村中さん確認済みの2パターン
 * （洗面台 490×500 級・流し台 505×1200 級）に絞る。
 *
 * 判定は要確認止まり：辞書の形判定はせず、js/symdict.js の classifyCluster が
 * sparse の印を見て「類似・洗面器／流し台（上限つき）」を返す。確認リストでは
 * 状態も「要確認」に落とす（js/review.js）。自動決着（過去の判定・型の伝播）の
 * 対象からも外してある（js/project.js）。採用するかどうかは人が決める。
 *
 * 誤爆を抑える材料：
 *   - 閉じた輪であること（輪郭化で面になっている）
 *   - 外形が帯に入り、面の面積が外形面積の9割以上（同じ外形の変な形を落とす）
 *   - 輪の内側に線が1本以上ある（空の四角＝柱・表のセルを落とす）
 *   - 既にある器具・家具候補と重なる物は出さない（二重に数えない）
 * 座標はメートル、寸法は mm。scale は辞書判定と同じ寸法の自動補正（実寸＝raw/scale）。
 */

import { polygonizeFaces } from './polygonize.js';

const MAX_SEG = 2.2;      /* 輪郭化に使う線の長さ上限（m）。壁の長線を材料にしない */
const FILL_MIN = 0.9;     /* 面の面積 ÷ 外形の面積の下限 */
const VERT_MAX = 16;      /* 輪の頂点数の上限（角＋辺の上の結節点だけの四角形に絞る） */
const AREA_MIN = 0.15, AREA_MAX = 0.85;   /* 面積（㎡）の sanity 帯 */
/* 寸法の帯（mm・実寸）。実測：洗面台 490×502、流し台 505×1200 */
const BANDS = [
  { kind: 'basin', short: [450, 545], long: [450, 575], ratioMax: 1.3 },
  { kind: 'sink', short: [460, 555], long: [1080, 1320], ratioMin: 1.9 },
];

const q3 = v => Math.round(v * 1000) / 1000;
const shoe = P => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += (P[j][0] + P[i][0]) * (P[j][1] - P[i][1]); return a / 2; };

/* 仕切り線で割れた面を、帯の外形に収まる範囲でだけ貼り合わせる。
 * 洗面台の仕切り線のように、記号の内側の線が輪郭の辺から辺まで届くと、
 * 輪郭化では記号が2つの面に割れる（実測：490×500 が 420×500＋70×500 に）。
 * 辺を共有する面同士を、外形が帯の上限（長辺1.33m・短辺0.56m・面積0.85㎡）
 * を超えない範囲で union-find で寄せ、寄せた組を1つの輪として扱う。
 * 部屋のように大きな面の連なりは上限ですぐ止まる */
const MERGE_LONG = 1.33, MERGE_SHORT = 0.56;
function mergeFaces(faces) {
  const n = faces.length;
  const par = new Int32Array(n); for (let i = 0; i < n; i++) par[i] = i;
  const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const boxOf = f => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of f.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    return [x0, y0, x1, y1];
  };
  const gross = f => f.area + ((f.holes || []).reduce((t, H) => t + Math.abs(shoe(H)), 0));
  const groups = new Map();
  faces.forEach((f, i) => groups.set(i, { b: boxOf(f), area: gross(f), verts: f.poly.length, members: 1 }));
  const edgeMap = new Map();
  faces.forEach((f, i) => {
    const P = f.poly;
    for (let k = 0; k < P.length; k++) {
      const a = P[k], b = P[(k + 1) % P.length];
      const ka = `${Math.round(a[0] * 1000)},${Math.round(a[1] * 1000)}`, kb = `${Math.round(b[0] * 1000)},${Math.round(b[1] * 1000)}`;
      const key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
      let arr = edgeMap.get(key); if (!arr) { arr = []; edgeMap.set(key, arr); }
      arr.push(i);
    }
  });
  for (const arr of edgeMap.values()) {
    for (let x = 0; x < arr.length; x++) for (let y = x + 1; y < arr.length; y++) {
      let ra = find(arr[x]), rb = find(arr[y]);
      if (ra === rb) continue;
      const ga = groups.get(ra), gb = groups.get(rb);
      const b = [Math.min(ga.b[0], gb.b[0]), Math.min(ga.b[1], gb.b[1]), Math.max(ga.b[2], gb.b[2]), Math.max(ga.b[3], gb.b[3])];
      const w = b[2] - b[0], h = b[3] - b[1], area = ga.area + gb.area;
      if (Math.max(w, h) > MERGE_LONG || Math.min(w, h) > MERGE_SHORT || area > AREA_MAX) continue;
      par[rb] = ra;
      groups.set(ra, { b, area, verts: ga.verts + gb.verts, members: ga.members + gb.members });
      groups.delete(rb);
    }
  }
  return [...groups.values()];
}

/* segs / dsegs: [[x1,y1,x2,y2], ...]（m）。fixtures / furn: [{ b }]（既にある物）。
 * 戻り値: 家具クラスタと同じ形の候補 [{ b, short, long, arcShare, closed, dividers, n, coreTiny, cornerArc, medRel, sparse }] */
export function detectSparseCandidates({ segs = [], dsegs = [], fixtures = [], furn = [], scale = 1 } = {}) {
  const sc = (typeof scale === 'number' && Number.isFinite(scale) && scale > 0) ? scale : 1;
  const all = [...(segs || []), ...(dsegs || [])].filter(s => s && s.length >= 4 && (Math.abs(s[2] - s[0]) > 1e-9 || Math.abs(s[3] - s[1]) > 1e-9));
  if (!all.length) return [];
  const pool = all.filter(s => Math.hypot(s[2] - s[0], s[3] - s[1]) <= MAX_SEG);
  if (!pool.length) return [];

  let faces = [];
  try { faces = polygonizeFaces(pool) || []; } catch (e) { return []; }
  /* 輪の候補：面そのもの＋仕切りで割れた面の寄せ集め。単独の面を先に、
   * 小さい組から先に評価する（本物の輪郭が寄せ集めに吸われて消えないように） */
  const rings = mergeFaces(faces).sort((a, b2) => (a.members - b2.members) || (a.area - b2.area));

  /* 既にある物との重なり（家具検出の二重チェックと同じ物差し：中心が箱の中、
   * または IoU 0.35 超） */
  const boxes = [...(fixtures || []), ...(furn || [])].filter(x => x && x.b && x.b.length >= 4).map(x => x.b);
  const dupOf = (b) => {
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, area = (b[2] - b[0]) * (b[3] - b[1]);
    for (const o of boxes) {
      const ox0 = Math.min(o[0], o[2]) - 0.06, ox1 = Math.max(o[0], o[2]) + 0.06;
      const oy0 = Math.min(o[1], o[3]) - 0.06, oy1 = Math.max(o[1], o[3]) + 0.06;
      if (cx >= ox0 && cx <= ox1 && cy >= oy0 && cy <= oy1) return true;
      const ix = Math.max(0, Math.min(b[2], ox1 - 0.06) - Math.max(b[0], ox0 + 0.06));
      const iy = Math.max(0, Math.min(b[3], oy1 - 0.06) - Math.max(b[1], oy0 + 0.06));
      const oa = (Math.max(o[0], o[2]) - Math.min(o[0], o[2])) * (Math.max(o[1], o[3]) - Math.min(o[1], o[3]));
      const iou = (ix * iy) / (area + oa - ix * iy || 1);
      if (iou > 0.35) return true;
    }
    return false;
  };

  const out = [];
  for (const f of rings) {
    if (!f || f.verts < 4 || f.verts > VERT_MAX) continue;
    if (!(f.area >= AREA_MIN && f.area <= AREA_MAX)) continue;
    const [x0, y0, x1, y1] = f.b;
    const w = x1 - x0, h = y1 - y0;
    if (!(w > 0) || !(h > 0)) continue;
    if (f.area < FILL_MIN * w * h) continue;   /* 外形だけ同じ変な形は落とす */
    const shortMm = Math.round(Math.min(w, h) * 1000), longMm = Math.round(Math.max(w, h) * 1000);
    const eShort = shortMm / sc, eLong = longMm / sc, ratio = longMm / Math.max(1, shortMm);
    const band = BANDS.find(bd => eShort >= bd.short[0] && eShort <= bd.short[1] && eLong >= bd.long[0] && eLong <= bd.long[1]
      && (bd.ratioMax == null || ratio <= bd.ratioMax) && (bd.ratioMin == null || ratio >= bd.ratioMin));
    if (!band) continue;
    const b = [q3(x0), q3(y0), q3(x1), q3(y1)];
    if (dupOf(b)) continue;
    /* 内側の線と形の材料：外形（±3cm）に収まる線を見る。輪郭そのもの（辺に
     * 重なる線）は内側に数えない。内側の線が1本も無い四角は、柱・表のセルと
     * 見て出さない */
    let inner = 0, n = 0, len = 0, shortLen = 0;
    for (const s of all) {
      const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
      if (mx < x0 - 0.03 || mx > x1 + 0.03 || my < y0 - 0.03 || my > y1 + 0.03) continue;
      const inX = Math.max(s[0], s[2]) <= x1 + 0.03 && Math.min(s[0], s[2]) >= x0 - 0.03;
      const inY = Math.max(s[1], s[3]) <= y1 + 0.03 && Math.min(s[1], s[3]) >= y0 - 0.03;
      if (!inX || !inY) continue;
      n++;
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]);
      len += L; if (L < 0.08) shortLen += L;
      const onEdge = (Math.abs(s[1] - s[3]) < 0.002 && (Math.abs(s[1] - y0) < 0.005 || Math.abs(s[1] - y1) < 0.005))
        || (Math.abs(s[0] - s[2]) < 0.002 && (Math.abs(s[0] - x0) < 0.005 || Math.abs(s[0] - x1) < 0.005));
      const midIn = mx > x0 + 0.004 && mx < x1 - 0.004 && my > y0 + 0.004 && my < y1 - 0.004;
      if (!onEdge && midIn) inner++;
    }
    if (inner < 1) continue;
    out.push({
      b, short: shortMm, long: longMm,
      arcShare: len > 0 ? Math.round(Math.min(1, shortLen / len) * 100) / 100 : 0,
      closed: true, dividers: inner, n, coreTiny: 0, cornerArc: 0, medRel: 0,
      sparse: band.kind,
    });
    boxes.push(b);   /* 採った候補同士でも重ねない */
  }
  out.sort((a, b2) => (a.sparse < b2.sparse ? -1 : a.sparse > b2.sparse ? 1 : 0) || (a.b[1] - b2.b[1]) || (a.b[0] - b2.b[0]));
  return out;
}
