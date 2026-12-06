/* 電気の拾い（第1版）— 電気の図だと分かった面の中だけで、電気レイヤーの記号を数える。
 *
 * 前提（実測・2026-11-29 の収集とスパイクで確認した線引き）：
 *  - 配線器具の記号は実寸ではなく定寸（schematic）。寸法の帯は緩い sanity にしか使わず、
 *    見分けの主軸は「レイヤー名＋内側の構造（十字の有無）＋近くの添字テキスト」。
 *  - 平面図でこの形を数えてはいけない（円＋十字 Ø360 は小便器と誤確定した実績がある）。
 *    だから対象は「電気の図と判定できた面」だけ：図の題（照明配置図・電気設備図・
 *    天井伏図・RCP・LIGHTING・ELECTRICAL など）か、その面の中で電気レイヤーの線が
 *    本数で過半数を占める時に限る。ふつうの平面図では何もしない（no-op）。
 *  - 数え方は円アンカー方式（スパイク方式B）：近接クラスタは記号同士が触れる配置で
 *    合体して落ちる実績があるので、円・閉じた四角を核にして、十字などの線を
 *    中心の近さでぶら下げる。bbox が角で触れるだけの記号は混ざらない。
 *  - テキストは種別の補助だけ（必須にするとラベル無しの記号が全部落ちる）。
 *    最近傍・0.2m 以内の時だけ使う。
 *  - 弱い形（素の円・素の四角）は電気レイヤーの中でだけ意味を持つ。種別が決まら
 *    なければ「種別未定」のまま出す（決め打ちしない）。
 * 結果は drawing.elec に覚え、確認リストに出すだけ。明細には自動で入れない。
 *
 * 入力：{ lyrStats: [{layer, n, len, box}]（全レイヤーの本数・長さ・外形）,
 *         lyrSegs: [[layer, x1, y1, x2, y2]...]（電気系レイヤーの線だけ・m・図面座標）,
 *         texts: [{t, x, y}], sheets: [{box, title, kind}]（解析の図。無ければ全体を1面）,
 *         allSegs: [[x1,y1,x2,y2]...]（面の線の本数の分母。無ければ lyrStats の合計で代用） }
 * 出力：{ active, unable, why, regions: [{title, why, cx, cy}],
 *         items: [{kind, label, cx, cy, layer, ev: {shape, text}}], counts: {kind: n} } */

export const ELEC_LAYER_RE = /ELEC|LITE|LIGHT|POWR|POWER|SWITCH|FIXT|ALRM|FIRE|電気|照明|電源|感知|防災|スイッチ|コンセント/i;
const SWITCH_LAYER_RE = /SWITCH|スイッチ/i;
const SENSOR_LAYER_RE = /FIRE|ALRM|感知|防災/i;
const POWER_LAYER_RE = /POWER|POWR|コンセント/i;
/* 図の題：シートの題（表題欄から読んだ物）は緩く、図面の中の浮いた文字は
 * 注記（「照明は別途」など）と混ざるので「〜図」の形など厳しめに見る */
const TITLE_LOOSE_RE = /照明|電気|天井伏|RCP|REFLECTED[\s_]*CEILING|LIGHTING|ELECTRICAL/i;
const TITLE_STRICT_RE = /照明.*図|電気.*図|天井伏|REFLECTED[\s_]*CEILING|LIGHTING[\s_]*PLAN|ELECTRICAL[\s_]*PLAN|RCP/i;

export const ELEC_KIND_LABEL = {
  light: '照明', fixlight: '照明器具', outlet: 'コンセント', switch: 'スイッチ',
  sensor: '感知器', exit: '誘導灯', unknown: '電気記号（種別未定）',
};
const KIND_ORDER = ['light', 'fixlight', 'outlet', 'switch', 'sensor', 'exit', 'unknown'];

const q3 = v => Math.round(v * 1000) / 1000;
const dPt = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);

/* ---------- 線の連結（端点の近さでまとめる。スパイク方式Bの核） ---------- */
function components(segs, tol = 0.01) {
  const n = segs.length, par = Array.from({ length: n }, (_, i) => i);
  const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const grid = new Map();
  const cell = tol;
  segs.forEach((s, i) => {
    for (const [x, y] of [[s[1], s[2]], [s[3], s[4]]]) {
      const kx = Math.round(x / cell), ky = Math.round(y / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const v = grid.get((kx + dx) + ',' + (ky + dy));
        if (v) for (const j of v) { const rj = find(j); if (rj !== find(i)) par[rj] = find(i); }
      }
      const k = kx + ',' + ky, v = grid.get(k);
      if (v) v.push(i); else grid.set(k, [i]);
    }
  });
  const out = new Map();
  segs.forEach((s, i) => { const r = find(i); if (!out.has(r)) out.set(r, []); out.get(r).push(i); });
  return [...out.values()].map(idxs => idxs.map(i => segs[i]));
}

/* まとまりの形の材料：外形・中心・頂点（端点を mm 単位に丸めた物）と次数 */
function compInfo(comp) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const verts = new Map();
  const vkey = (x, y) => Math.round(x * 1000) + ',' + Math.round(y * 1000);
  comp.forEach(s => {
    x0 = Math.min(x0, s[1], s[3]); y0 = Math.min(y0, s[2], s[4]);
    x1 = Math.max(x1, s[1], s[3]); y1 = Math.max(y1, s[2], s[4]);
    for (const [x, y] of [[s[1], s[2]], [s[3], s[4]]]) {
      const k = vkey(x, y), v = verts.get(k);
      if (v) v.d++; else verts.set(k, { x, y, d: 1 });
    }
  });
  return { segs: comp, box: [x0, y0, x1, y1], w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, verts };
}

/* 閉じた輪かどうか（全頂点の次数が2で、線が1つの輪になっている）＋角の数。
 * 辺の途中で分かれた線は、なす角がほぼ0の頂点を落として数える */
function loopInfo(info) {
  const vs = [...info.verts.values()];
  if (vs.some(v => v.d !== 2)) return null;
  /* 頂点を線でつないで歩く */
  const adj = new Map();
  const vkey = (x, y) => Math.round(x * 1000) + ',' + Math.round(y * 1000);
  info.segs.forEach(s => {
    const a = vkey(s[1], s[2]), b = vkey(s[3], s[4]);
    if (!adj.has(a)) adj.set(a, []); if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(b); adj.get(b).push(a);
  });
  const start = vkey(info.segs[0][1], info.segs[0][2]);
  const order = [start]; let prev = null, cur = start;
  for (let guard = 0; guard < vs.length + 2; guard++) {
    const nx = (adj.get(cur) || []).find(k => k !== prev);
    if (nx == null) break;
    prev = cur; cur = nx;
    if (cur === start) break;
    order.push(cur);
  }
  if (cur !== start || order.length !== vs.length) return null; /* 1つの輪になっていない */
  const pts = order.map(k => info.verts.get(k));
  /* まっすぐな頂点を落として角だけ残す */
  const corners = pts.filter((p, i) => {
    const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
    const v1 = [p.x - a.x, p.y - a.y], v2 = [b.x - p.x, b.y - p.y];
    const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
    if (!(l1 > 0 && l2 > 0)) return true;
    return Math.abs(v1[0] * v2[1] - v1[1] * v2[0]) / (l1 * l2) > 0.05;
  });
  return { corners: corners.length, pts };
}

/* 円の輪か：短い線が多く、頂点が中心からほぼ同じ距離にあり、全周を覆う */
function circleInfo(info, loop) {
  const D = Math.max(info.w, info.h);
  if (!(D > 0) || info.segs.length < 8) return null;
  if (Math.abs(info.w - info.h) > 0.2 * D) return null;
  /* 長い線（十字など）は輪の材料から外して判定する */
  const loopSegs = info.segs.filter(s => dPt(s[1], s[2], s[3], s[4]) <= 0.3 * D);
  if (loopSegs.length < 8) return null;
  const sub = compInfo(loopSegs);
  const vs = [...sub.verts.values()];
  const cx = sub.cx, cy = sub.cy;
  const rs = vs.map(v => Math.hypot(v.x - cx, v.y - cy));
  const mean = rs.reduce((a, b) => a + b, 0) / rs.length;
  if (!(mean > 0)) return null;
  const sd = Math.sqrt(rs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / rs.length);
  if (sd / mean > 0.15) return null;
  const angs = vs.map(v => Math.atan2(v.y - cy, v.x - cx)).sort((a, b) => a - b);
  let maxGap = 0;
  for (let i = 0; i < angs.length; i++) {
    const gap = (i + 1 < angs.length ? angs[i + 1] : angs[0] + Math.PI * 2) - angs[i];
    if (gap > maxGap) maxGap = gap;
  }
  if (maxGap > 2.2) return null;
  return { r: mean, cx, cy };
}

/* ぶら下がった線の中に「十字」があるか：方向の軸が2本直交し、それぞれ中心を
 * またいで D の 55% 以上に伸びている（半分ずつ描かれた十字も数える） */
function hasCross(segList, cx, cy, D) {
  const axes = [];
  for (const s of segList) {
    const len = dPt(s[1], s[2], s[3], s[4]);
    if (len < 0.15 * D) continue;
    /* 中心から線（の直線）までの距離が遠い物は十字ではない（四角の辺など） */
    const ux = (s[3] - s[1]) / len, uy = (s[4] - s[2]) / len;
    const off = Math.abs((cx - s[1]) * -uy + (cy - s[2]) * ux);
    if (off > 0.2 * D) continue;
    const t = (cx - s[1]) * ux + (cy - s[2]) * uy;
    if (t < -0.1 * len || t > 1.1 * len) continue;
    let ang = Math.atan2(s[4] - s[2], s[3] - s[1]) % Math.PI; if (ang < 0) ang += Math.PI;
    let ax = axes.find(a => Math.abs(a.ang - ang) < 0.44 || Math.PI - Math.abs(a.ang - ang) < 0.44);
    if (!ax) { ax = { ang, pts: [] }; axes.push(ax); }
    ax.pts.push([s[1], s[2]], [s[3], s[4]]);
  }
  const spans = axes.map(a => {
    const ux = Math.cos(a.ang), uy = Math.sin(a.ang);
    const ts = a.pts.map(p => (p[0] - cx) * ux + (p[1] - cy) * uy);
    return { ang: a.ang, span: Math.max(...ts) - Math.min(...ts) };
  }).filter(a => a.span >= 0.55 * D);
  for (let i = 0; i < spans.length; i++) for (let j = i + 1; j < spans.length; j++) {
    let d = Math.abs(spans[i].ang - spans[j].ang); d = Math.min(d, Math.PI - d);
    if (d >= 0.96 && d <= 2.18) return true;
  }
  return false;
}

const TEXT_KIND = [
  { kind: 'sensor', re: /^(SD|S\.D\.)|感知|煙|熱感/i },
  { kind: 'exit', re: /EXIT|誘導/i },
  { kind: 'switch', re: /^S[0-9]?$|^Ｓ|スイッチ/i },
];

/* 1つの面の中で数える */
function countInRegion({ segs, texts }) {
  const comps = components(segs).map(compInfo);
  const anchors = [], lines = [];
  for (const c of comps) {
    const D = Math.max(c.w, c.h);
    if (!(D >= 0.06 && D <= 1.2)) { lines.push(c); continue; }
    const loop = loopInfo(c);
    if (loop && loop.corners === 4) { anchors.push({ ...c, shape: 'rect', D }); continue; }
    const circ = circleInfo(c, loop);
    if (circ) { anchors.push({ ...c, shape: 'circle', D, cx: circ.cx, cy: circ.cy }); continue; }
    lines.push(c);
  }
  /* 線のまとまりを核にぶら下げる（中心が近く、外形が核の中にほぼ入る物だけ） */
  const attached = new Map(); /* anchor index → seg list */
  for (const L of lines) {
    let best = -1, bd = Infinity;
    anchors.forEach((a, ai) => {
      const d = dPt(L.cx, L.cy, a.cx, a.cy);
      if (d < 0.35 * a.D && d < bd && Math.max(L.w, L.h) <= 1.25 * a.D
        && L.box[0] >= a.box[0] - 0.3 * a.D && L.box[2] <= a.box[2] + 0.3 * a.D
        && L.box[1] >= a.box[1] - 0.3 * a.D && L.box[3] <= a.box[3] + 0.3 * a.D) { best = ai; bd = d; }
    });
    if (best >= 0) { if (!attached.has(best)) attached.set(best, []); attached.get(best).push(...L.segs); }
  }
  const items = [];
  anchors.forEach((a, ai) => {
    const layer = a.segs[0][0] || '';
    /* 核自身の中にある長い線（十字が輪にくっついて描かれた場合）も十字の材料にする */
    const inner = a.segs.filter(s => dPt(s[1], s[2], s[3], s[4]) > 0.3 * a.D);
    const cross = hasCross([...(attached.get(ai) || []), ...inner], a.cx, a.cy, a.D);
    /* 一番近いテキスト（0.2m 以内・最近傍だけ） */
    let nearText = null, nd = 0.2;
    for (const t of texts) { const d = dPt(t.x, t.y, a.cx, a.cy); if (d <= nd) { nd = d; nearText = t.t; } }
    const textKind = nearText ? (TEXT_KIND.find(x => x.re.test(String(nearText).trim())) || {}).kind || null : null;
    let kind = 'unknown', shape = a.shape;
    if (a.shape === 'circle' && cross) { kind = 'light'; shape = 'circle+cross'; }
    else if (a.shape === 'rect' && cross) { kind = 'fixlight'; shape = 'square+cross'; }
    else if (a.shape === 'circle') {
      if (textKind === 'sensor' || textKind === 'switch') kind = textKind;
      else if (SWITCH_LAYER_RE.test(layer)) kind = 'switch';
      else if (SENSOR_LAYER_RE.test(layer)) kind = 'sensor';
    } else { /* rect・十字なし */
      const aspect = Math.max(a.w, a.h) / Math.max(Math.min(a.w, a.h), 1e-9);
      if (textKind === 'exit') kind = 'exit';
      else if (POWER_LAYER_RE.test(layer) && aspect <= 1.45) kind = 'outlet';
    }
    items.push({ kind, label: ELEC_KIND_LABEL[kind], cx: q3(a.cx), cy: q3(a.cy), layer, ev: { shape, text: nearText || null } });
  });
  return items;
}

export function countElectrical({ lyrStats = [], lyrSegs = [], texts = [], sheets = [], allSegs = [], allCount = 0 } = {}) {
  const inBox = (x, y, b, m = 0) => x >= b[0] - m && x <= b[2] + m && y >= b[1] - m && y <= b[3] + m;
  /* 面：解析の図があればその枠、無ければ全体を1面にする */
  let regions = (sheets || []).filter(s => s && s.box).map(s => ({ box: s.box, title: s.title || '', kind: s.kind || '' }));
  if (!regions.length) {
    const pool = allSegs.length ? allSegs : lyrSegs;
    if (!pool.length && !texts.length) return { active: false, unable: false, why: '', regions: [], items: [], counts: {} };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pool.forEach(s => { const a = s.length === 5 ? 1 : 0; x0 = Math.min(x0, s[a], s[a + 2]); y0 = Math.min(y0, s[a + 1], s[a + 3]); x1 = Math.max(x1, s[a], s[a + 2]); y1 = Math.max(y1, s[a + 1], s[a + 3]); });
    texts.forEach(t => { x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.y); x1 = Math.max(x1, t.x); y1 = Math.max(y1, t.y); });
    regions = [{ box: [x0, y0, x1, y1], title: '', kind: '' }];
  }
  const totStats = (lyrStats || []).reduce((s, x) => s + (x.n || 0), 0);
  const elecStats = (lyrStats || []).filter(x => ELEC_LAYER_RE.test(x.layer || '')).reduce((s, x) => s + (x.n || 0), 0);
  const items = [], activeRegions = [], titleOnly = [];   // titleOnly：題は電気の図だが数える線が無い面（数えられない時に場所へ飛べるように）
  let anyTitle = false, anyElecSegs = false;
  for (const r of regions) {
    const rTexts = texts.filter(t => inBox(t.x, t.y, r.box, 0.5));
    const titleHit = TITLE_LOOSE_RE.test(r.title || '') || rTexts.some(t => TITLE_STRICT_RE.test(t.t || ''));
    if (titleHit) anyTitle = true;
    /* 枠の縁にかかる記号が半分にならないよう、線の振り分けは少し広げて取る
     * （記号そのものの二重数えは、最後に中心の近さで取り除く） */
    const rSegs = lyrSegs.filter(s => inBox((s[1] + s[3]) / 2, (s[2] + s[4]) / 2, r.box, 0.3));
    if (rSegs.length) anyElecSegs = true;
    /* 電気レイヤーの本数の割合（面の中）。分母が取れない時は全体の統計で代用 */
    let share = null;
    if (allSegs.length) {
      const all = allSegs.filter(s => inBox((s[0] + s[2]) / 2, (s[1] + s[3]) / 2, r.box)).length;
      if (all > 0) share = rSegs.length / all;
    } else if (regions.length === 1 && totStats > 0) share = elecStats / totStats;
    const dominant = share != null && share >= 0.5 && rSegs.length >= 20;
    if (!titleHit && !dominant) continue;
    if (!rSegs.length) { titleOnly.push({ title: r.title || '', why: '図の題', cx: q3((r.box[0] + r.box[2]) / 2), cy: q3((r.box[1] + r.box[3]) / 2) }); continue; } /* 電気の図らしいが、数える線が無い面は下で unable 扱い */
    activeRegions.push({ title: r.title || '', why: titleHit ? '図の題' : '電気レイヤーが過半数', cx: q3((r.box[0] + r.box[2]) / 2), cy: q3((r.box[1] + r.box[3]) / 2) });
    items.push(...countInRegion({ segs: rSegs, texts: rTexts }));
  }
  /* 面の縁で広げて取った記号が、隣の面でも数えられることがあるので、
   * 同じ種類で中心が重なる物は1件にする */
  const dedup = [];
  for (const it of items) {
    if (dedup.some(q => q.kind === it.kind && Math.abs(q.cx - it.cx) < 0.05 && Math.abs(q.cy - it.cy) < 0.05)) continue;
    dedup.push(it);
  }
  const counts = {};
  dedup.forEach(it => { counts[it.kind] = (counts[it.kind] || 0) + 1; });
  const sorted = KIND_ORDER.flatMap(k => dedup.filter(i => i.kind === k));
  const unable = !sorted.length && anyTitle && !anyElecSegs;
  return {
    active: sorted.length > 0 || activeRegions.length > 0,
    unable,
    why: unable ? '電気の図のようですが、電気のレイヤーが特定できず数えられませんでした' : '',
    regions: unable ? titleOnly : activeRegions, items: sorted, counts,
  };
}
