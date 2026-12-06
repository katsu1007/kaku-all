/* 図の種類（平面か、それ以外か）を図の範囲ごとに決める「図種ゲート」（むぎの設計 docs/from-muse-2026-11-28.md の 2）。
 * 立面・断面・天井伏・電気設備の図では、形の辞書で器具・家具を「確定」させない（照明の丸＋十字を小便器と見る等のため）。
 * 部屋・区画・面積・寸法・文字の読み・ドアには効かない。画面に触らない純粋な部品（tests/viewkind.test.mjs）。
 *
 * 範囲：解析の図（analysis.sheets の box）ごと。図が無い図面は図面全体を1つの範囲とする。
 * 決め方（どれかに当たれば「平面ではない」。当たらなければ止めない＝平面として扱う）：
 *  (1) 範囲の中の文字に、図の種類の語（ELEVATION・SECTION・RCP・REFLECTED CEILING・LIGHTING・ELECTRICAL、
 *      立面図・断面図・天井伏図・展開図・照明（配置）図・電気設備図）。英語は単語の切れ目で見る（_ や - も切れ目）。
 *      「SECTION A-A」のような断面の印だけの文字は数えない
 *  (2) DETAIL・詳細図は、階段・構造の語がある時だけ止める。水回りの語があれば平面側（水回りの詳細図には本物の器具がある）
 *  (3) 範囲の中の線のレイヤーのうち、電気・天井のレイヤーが3割以上かつ10本以上 */

const NP_EN = /\b(ELEVATIONS?|SECTIONS?|RCP|REFLECTED\s+CEILING|LIGHTING|ELECTRICAL)\b/;
const NP_JA = /立面図|断面図|天井伏図?|展開図|照明(配置|計画|設備)?図|電気設備図|電灯(配置)?図/;
const SECTION_MARK = /^\s*SECTIONS? [A-Z0-9]{1,2}( [A-Z0-9]{1,2})?\s*$/;   // 正規化（_・- は空白）の後で見る
const DETAIL = /\bDETAILS?\b|詳細図/;
const DETAIL_STOP = /\b(STAIRS?|STAIRCASE|STRUCTURE|STRUCTURAL|FOOTINGS?|FOUNDATION)\b|階段|構造|基礎/;
const WET = /\b(WET|BATH|BATHROOM|WC|TOILET|WASH|SHOWER|LAVATORY|RESTROOM)\b|浴|便所|トイレ|洗面|水回り|水廻り|湯沸/;
const ELEC_LAYER = /(^|[\s_\-.])(E|ELEC|ELECTRICAL|LIGHT|LIGHTING|LTG|POWER|SWITCH|CLG|CEIL|CEILING|RCP)([\s_\-.]|$)|電気|照明|電灯|天井/i;

const norm = s => String(s || '').toUpperCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();
const inBox = (b, x, y) => !b || (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);

/* 文字の並びから、その範囲の種類の手がかりを決める（ゲートの (1)(2)） */
export function kindFromTexts(texts) {
  const T = (texts || []).map(t => norm(t && t.t != null ? t.t : t)).filter(Boolean);
  const all = T.join(' / ');
  const hit = T.find(s => s.length >= 3 && !SECTION_MARK.test(s) && (NP_EN.test(s) || NP_JA.test(s)));
  if (hit) return { kind: 'nonplan', why: `図の種類の文字「${hit.slice(0, 40)}」` };
  if (T.some(s => DETAIL.test(s)) && DETAIL_STOP.test(all) && !WET.test(all)) return { kind: 'nonplan', why: '詳細図（階段・構造）' };
  return null;
}

/* レイヤーの手がかり（ゲートの (3)）：names＝範囲の中の線のレイヤー名の並び */
export function kindFromLayers(names) {
  const n = (names || []).length; if (n < 10) return null;
  const e = names.filter(s => ELEC_LAYER.test(String(s || ''))).length;
  return e >= 10 && e / n >= 0.3 ? { kind: 'nonplan', why: `電気・天井のレイヤーが ${Math.round(e / n * 100)}%` } : null;
}

/* 図面（drawing）の範囲ごとの種類：[{ box|null, kind:'plan'|'nonplan', why }] */
const cache = new WeakMap();
export function viewKinds(d) {
  if (!d) return [];
  const a = d.analysis || null, src = d.src2 || null, plan = d.plan || null;
  const c = cache.get(d); if (c && c.a === a && c.src === src && c.plan === plan) return c.list;
  const sheets = ((a && a.sheets) || []).filter(s => s && s.box);
  const regions = sheets.length ? sheets.map(s => ({ box: s.box, title: s.name || '' })) : [{ box: null, title: '' }];
  const texts = (src && src.texts) || [];
  const segs = (plan && plan.segs) || [], gk = (plan && plan.gk) || [], sg = (plan && plan.sg) || [];
  const layerOf = k => String(gk[sg[k]] || '').split('|')[0];
  const list = regions.map(r => {
    const T = texts.filter(t => inBox(r.box, t.x, t.y));
    const byText = kindFromTexts([r.title, ...T]);
    if (byText) return { box: r.box, ...byText };
    const names = [];
    if (sg.length === segs.length) segs.forEach((s, k) => { if (inBox(r.box, (s[0] + s[2]) / 2, (s[1] + s[3]) / 2)) names.push(layerOf(k)); });
    const byLayer = kindFromLayers(names);
    return byLayer ? { box: r.box, ...byLayer } : { box: r.box, kind: 'plan', why: '' };
  });
  cache.set(d, { a, src, plan, list });
  return list;
}

/* 点が「平面ではない」範囲に入るか（入れば、その範囲の理由を返す） */
export function nonPlanAt(d, x, y) {
  const V = viewKinds(d).filter(v => v.kind === 'nonplan'); if (!V.length) return null;
  const v = V.find(v => inBox(v.box, x, y));
  return v ? v.why : null;
}
