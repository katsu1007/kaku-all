/*
 * 器具のタイプ補正（表示だけの層）
 * --------------------------------------------------------------------
 * 旧エンジン（old/index.html の KF_build）は器具の種類を外形の箱の大きさだけで
 * 決めるので、机を浴槽と言ったり、小便器の列を便器と言ったりする。
 * ここでは保存してある器具データ（x.t）には一切触らず、辞書（symdict）の
 * 形判定と、寸法の参照基準（国交省標準図・メーカー実測。根拠は
 * ~/workspace/kaku/work/symbol-webref/REFERENCE.md と TOILET_JWW.md）と、
 * 図面の中の文脈（近くの文字・同じ大きさの繰り返し）を突き合わせて、
 * 「画面に出す種類」だけを直す。直す時は理由を必ず付ける。
 * 根拠が片方向にそろわない物は勝手に変えず、要確認の印だけを付ける。
 * 文脈（浴室が図面にあるか等）は「格下げ」にだけ使い、格上げには使わない。
 * sw.46（証拠の格付けの徹底。FIVE_DRAWING_REREVIEW.md）：作る側の変換は、
 * 寸法・文字の近さ・文脈といった状況証拠だけでは行わず、線そのものの裏付け
 * （タンク帯・ボウル面・槽の内形）を必須にした。ルール3（浴槽への変換）は
 * 状況証拠だけが根拠だったため変換を停止し、要確認マークのみに落とした。
 * 見積への入り方は今まで通り（明細ダイアログで人が決める）。ここが変えるのは
 * ダイアログと一覧に何と出るかだけ。
 *
 * correctFixtureTypes(fixtures, { verdicts, texts, zoneNames, scale, faces, segs, colSegs })
 *   fixtures: [{ t, b:[x0,y0,x1,y1]（m）, edited? }]（edited は利用者が直した印。
 *             利用者の直しがある器具は補正しない）
 *   verdicts: fixtures と同じ並びの辞書判定（classifyBox の戻り。null 可）
 *   texts:    [{ t, c:[x,y] }] か [{ t, x, y }]（図面の文字。位置は m）
 *   zoneNames: ゾーン名の配列（浴室文脈の判定に使う）
 *   scale:    symscale の倍率（実寸 = 測った値 ÷ scale）
 *   faces:    polygonizeFaces（js/polygonize.js）の面 [{ poly, area }]（任意。
 *             ルール6「ボウル数」の材料。無い時はルール6は発火しない）
 *   colSegs:  図面の線（任意）。ルール9「柱は器具ではない」・ルール10「机は器具ではない」の材料。渡した時だけ働く。
 *             器具の howLock（線の形で決めた器具・壁側などだけ直した器具）は、ルール9・10だけ見る（ルール10は線の形で決めた器具 how には掛けない）
 *   segs:     図面の線 [[x1,y1,x2,y2], ...]（m、任意。ルール7「タンク帯」の材料。
 *             線が足りない器具は「判定不能」としてルール7は発火しない）
 * 戻り: fixtures と同じ並びで、補正なしは null、ありは
 *   { shown, rule, reason, confirm }
 *   shown: 表示する種類（'toilet' 等）。confirm のみの時は null（種類は元のまま）
 *   confirm: true の時は「要確認」の印だけ（種類は変えていない）
 */

import { wrapsMany } from './sheets.js';

/* 参照基準の寸法帯（mm、描画実測ベース。REFERENCE.md / TOILET_JWW.md） */
const BASIN_ASK_LONG = 400;    /* 手洗器のうち、洗面台かどうかを人に聞く大きさ（長い辺 mm。ルール18） */
const TOILET_LONG = [690, 820];   /* 洋式大便器の描画長さ（実測 690〜785、余裕込み） */
const TOILET_SHORT_MAX = 510;     /* 幅はリモコン付きで 496 まで */
const URINAL_SHORT = [330, 460];  /* 小便器の幅（実測 335〜460） */
/* 浴槽の帯（REFERENCE の公表寸法：UB 幅800〜900・在来 700〜750、長さは小型 850 級〜UB 1,750）。
 * sw.46 以降、この帯は浴槽への変換には使わず「要確認マーク」の範囲としてだけ使う
 * （ルール3 の停止。経緯は BATH_RULE_REVIEW.md） */
const BATH_SHORT = [640, 980];
const BATH_LONG = [830, 1800];

const WET_TEXT = /トイレ|便所|洗面|浴室|脱衣/;
/* 便器がありそうな部屋の文字（ルール11）。英語の図面の WC・toilet なども */
const ROOM_WET_TEXT = /トイレ|便所|洗面|浴室|脱衣|化粧室|ＷＣ|WC|toilet|restroom|lavatory/i;
/* 器具ではない物の名前（ルール14）。図面の中で器具の箱の中に書いてある時だけ使う */
const OBJ_TEXT = /冷蔵|^冷$|ダスト|ゴミ|ごみ|ハンガー|書棚|本棚|^WR$|ロッカー|TEL台|電話台|コピー|複合機|傘立|下駄箱|靴箱|自販機|自動販売機|^P\.?S$|パイプスペース|竪樋|縦樋/;
/* 「収納」「棚」はカウンターの下の収納に書くことがあるので入れない。PS・竪樋：提案図の図面で、パイプスペース（竪樋の囲い）を洗面台と数えていた（2026-11-30） */
/* 水まわりの器具の名前（ルール14 で、これがあれば外さない） */
const FIX_NAME_TEXT = /便器|洗面|手洗|流し|^SK$|浴|シンク|水栓/;
/* ルール17（部屋の外の器具）・ルール16（植木）を掛ける器具の種類 */
const OUTSIDE_TYPES = new Set(['toilet', 'counter', 'sink']);
const LEAF_TYPES = new Set(['counter', 'sink']);
/* ルール14 を掛ける器具の種類（判定保留・器具ではない物には掛けない） */
const LABEL_TYPES = new Set(['toilet', 'urinal', 'counter', 'sink', 'slop', 'trough', 'bath', 'kitchen']);
/* 流し・洗面台がありそうな部屋の文字（ルール13） */
const KITCHEN_WET_TEXT = /トイレ|便所|洗面|浴室|脱衣|化粧室|ＷＣ|WC|給湯|湯沸|厨房|キッチン|toilet|restroom|lavatory|kitchen|pantry/i;
/* 浴室の文脈：浴・風呂・バス・シャワーに加えて、浴槽が付き物の部屋（ホテルの客室「ツイン」など・ユニットバス。脱衣室だけは浴室の文脈にしない＝むぎのテストの決まり）。
 * 正解付きの hotel_twin（文字は「ツイン 1201」だけ）で、本物の浴槽4つを「器具ではない物」に落としていたため（kaku_generation・2026-11-22） */
const BATH_TEXT = /浴|風呂|バス|シャワー|ＵＢ|\bUB\b|ユニット|ツイン|シングル|ダブル|客室|宿泊|ホテル/;

/* 図面に浴室・風呂の文脈があるか（文字とゾーン名だけを見る） */
export function hasBathContext(texts = [], zoneNames = []) {
  if ((texts || []).some(x => x && BATH_TEXT.test(String(x.t || '')))) return true;
  return (zoneNames || []).some(n => BATH_TEXT.test(String(n || '')));
}

const ctr = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/* ===== 幾何チェック（sw.45） =====
 * 寸法だけでは決着しない2件（三井屋 F3・F12）のために、線そのものを見る。
 * 実線での目視確認が前提（~/workspace/kaku/work/correctness/geomcheck/VERDICTS.md）：
 * 洗面カウンターは同寸法のボウル面が2枚並び、真の浴槽は槽の面が1枚だけ。
 * 洋式大便器は壁側にタンクの帯（幅いっぱいの直線）があり、小便器には無い。 */

/* 箱の中にある「ボウル面」の数を数える。同寸法（±15%）の面のグループの最大値。
 * ボウル面の条件：短辺 280〜680mm・長辺 300〜800mm・面積 0.10㎡ 以上。
 * 面が取れない図面（faces が無い）では 0 を返し、ルールは発火しない */
export function countBowls(b, faces) {
  if (!b || !faces || !faces.length) return 0;
  const x0 = Math.min(b[0], b[2]) + 0.01, x1 = Math.max(b[0], b[2]) - 0.01;
  const y0 = Math.min(b[1], b[3]) + 0.01, y1 = Math.max(b[1], b[3]) - 0.01;
  const cands = [];
  for (const f of faces) {
    if (!f || !f.poly || f.poly.length < 3 || !(f.area >= 0.10)) continue;
    let fx0 = Infinity, fy0 = Infinity, fx1 = -Infinity, fy1 = -Infinity, cx = 0, cy = 0;
    for (const p of f.poly) { fx0 = Math.min(fx0, p[0]); fx1 = Math.max(fx1, p[0]); fy0 = Math.min(fy0, p[1]); fy1 = Math.max(fy1, p[1]); cx += p[0]; cy += p[1]; }
    cx /= f.poly.length; cy /= f.poly.length;
    if (cx <= x0 || cx >= x1 || cy <= y0 || cy >= y1) continue;
    const w = (fx1 - fx0) * 1000, h = (fy1 - fy0) * 1000;
    const short = Math.min(w, h), long = Math.max(w, h);
    if (short < 280 || short > 680 || long < 300 || long > 800) continue;
    cands.push({ short, long });
  }
  let best = 0;
  for (const s of cands) {
    const asp = s.long / s.short;
    const n = cands.filter(o => Math.abs(o.short - s.short) <= s.short * 0.15 && Math.abs(o.long - s.long) <= s.long * 0.15
      && Math.abs(o.long / o.short - asp) <= asp * 0.15).length;
    if (n > best) best = n;
  }
  return best;
}

/* 箱の中に「槽（シンク）らしい内形」があるか（sw.46、ルール4 の歯止め）。
 * 条件：面の重心が箱の中にあり、四辺とも 30mm 以上内側に収まる閉じた面で、
 * 短辺 280〜700mm・長辺 300〜1,000mm・面積 0.08㎡ 以上。
 * 実測（大天工業）：流し台 F5/F6 には 500×500 の槽の面が内側にあり true、
 * 机10件は外形そのものの面か、辺に接する仕切り面しか無く false だった。
 * 輪郭に接する面（外形そのもの・パネル仕切り）は槽ではないので数えない。
 * 面が無い図面では false を返す（呼び出し側で「面が無い」こと自体は別に見る） */
export function hasBasinFace(b, faces) {
  if (!b || !faces || !faces.length) return false;
  const x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]);
  const y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]);
  for (const f of faces) {
    if (!f || !f.poly || f.poly.length < 3 || !(f.area >= 0.08)) continue;
    let fx0 = Infinity, fy0 = Infinity, fx1 = -Infinity, fy1 = -Infinity, cx = 0, cy = 0;
    for (const p of f.poly) { fx0 = Math.min(fx0, p[0]); fx1 = Math.max(fx1, p[0]); fy0 = Math.min(fy0, p[1]); fy1 = Math.max(fy1, p[1]); cx += p[0]; cy += p[1]; }
    cx /= f.poly.length; cy /= f.poly.length;
    if (cx <= x0 || cx >= x1 || cy <= y0 || cy >= y1) continue;
    const w = (fx1 - fx0) * 1000, h = (fy1 - fy0) * 1000;
    const short = Math.min(w, h), long = Math.max(w, h);
    if (short < 280 || short > 700 || long < 300 || long > 1000) continue;
    if (fx0 - x0 < 0.03 || x1 - fx1 < 0.03 || fy0 - y0 < 0.03 || y1 - fy1 < 0.03) continue;
    return true;
  }
  return false;
}

/* 壁側の「タンク帯」があるか：4辺それぞれについて、辺から 30〜380mm 内側にある
 * 「辺に平行な直線」の被覆率を見て、どこかの辺で 62% 以上なら帯ありとする。
 * 実測（geomcheck）：便器4件は 0.74 以上、小便器3件は 0.30 以下。
 * 箱の中の線が少なすぎる時は null（判定不能。ルールは発火させない）。
 * sw.46 の実測修正：帯の証拠は「この器具の線」だけに限る。箱の範囲から 250mm 超
 * はみ出す線（壁・通り芯など図面全体の線）は数えず、被覆は箱の範囲で切り取って測る。
 * 三井屋 F17（小便器）では 2,700mm の通り線が箱を横切り、未修正では被覆率が
 * 7.7 倍に膨らんで「帯あり」と誤った。実測では本物のタンク帯は、箱の中に収まる
 * 線だけで 0.74 以上の被覆が取れる（F6・F7・F9・F11 で確認） */
export function hasTankBand(b, segs) {
  if (!b || !segs || !segs.length) return null;
  const x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]);
  const y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]);
  const W = x1 - x0, H = y1 - y0;
  const inside = [];
  for (const s of segs) {
    if (!s || s.length < 4) continue;
    const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
    if (mx >= x0 - 0.01 && mx <= x1 + 0.01 && my >= y0 - 0.01 && my <= y1 + 0.01) inside.push(s);
  }
  if (inside.length < 6) return null;
  for (let side = 0; side < 4; side++) {
    const horiz = side < 2;
    const L = horiz ? W : H;
    if (!(L > 0)) continue;
    const lo = horiz ? x0 : y0, hi = horiz ? x1 : y1;
    const edge = side === 0 ? y0 : side === 1 ? y1 : side === 2 ? x0 : x1;
    const sgn = (side === 0 || side === 2) ? 1 : -1;
    const clusters = new Map();
    for (const s of inside) {
      const dx = s[2] - s[0], dy = s[3] - s[1];
      const len = Math.hypot(dx, dy);
      if (len < 0.05) continue;
      if (horiz ? Math.abs(dy) > len * 0.18 : Math.abs(dx) > len * 0.18) continue;
      const mid = horiz ? (s[1] + s[3]) / 2 : (s[0] + s[2]) / 2;
      const d = (mid - edge) * sgn;
      if (d < 0.03 || d > 0.38) continue;
      const a0 = horiz ? Math.min(s[0], s[2]) : Math.min(s[1], s[3]);
      const a1 = horiz ? Math.max(s[0], s[2]) : Math.max(s[1], s[3]);
      if (lo - a0 > 0.25 || a1 - hi > 0.25) continue;   /* 図面全体の線は帯の証拠にしない */
      const c0 = Math.max(a0, lo), c1 = Math.min(a1, hi);
      if (c1 <= c0) continue;
      const k = Math.round(d / 0.02);
      if (!clusters.has(k)) clusters.set(k, []);
      clusters.get(k).push([c0, c1]);
    }
    for (const ivs of clusters.values()) {
      ivs.sort((p, q) => p[0] - q[0]);
      let cov = 0, cs = null, ce = null;
      for (const [a0, a1] of ivs) {
        if (cs === null) { cs = a0; ce = a1; }
        else if (a0 <= ce + 0.02) { ce = Math.max(ce, a1); }
        else { cov += ce - cs; cs = a0; ce = a1; }
      }
      if (cs !== null) cov += ce - cs;
      if (cov / L >= 0.62) return true;
    }
  }
  return false;
}

/* 「四角に十字」の柱があるか（かつが図面と写真で確かめた・2026-11-29）：
 * 箱の中に、まん中あたり（長さの2割以内）で直角に交わる縦と横の線（25〜90cm・長さの差15%以内）があり、
 * その十字の4つの先がそれぞれ四角の辺（十字と直角の線・十字の長さの7割以上）に付いている物。
 * 柱の四角が箱の大半を占める時だけ（十字の長さが箱の長い辺の4割以上）。大きいカウンター・流しの箱の中に
 * 柱が入っているだけの時は、器具そのものなので外さない。外壁のデザイン柱の半円が一緒に入った箱はよい。
 * f は図面の縮尺の係数（寸法は f 倍で測る）。線が無い時は false（判定しない） */
export function hasColumnCross(b, segs, f = 1) {
  if (!b || !segs || !segs.length) return false;
  const m = 0.05 * f, x0 = Math.min(b[0], b[2]) - m, x1 = Math.max(b[0], b[2]) + m, y0 = Math.min(b[1], b[3]) - m, y1 = Math.max(b[1], b[3]) + m;
  const maxSide = Math.max(Math.abs(b[2] - b[0]), Math.abs(b[3] - b[1]));
  const ax = 0.005 * f, tol = 0.03 * f, lo = 0.25 * f, hi = 0.9 * f;
  const inB = s => Math.min(s[0], s[2]) >= x0 && Math.max(s[0], s[2]) <= x1 && Math.min(s[1], s[3]) >= y0 && Math.max(s[1], s[3]) <= y1;
  /* 十字の候補は箱の中に収まる線だけ。四角の辺は、壁の長い線と一辺を共有する柱もあるので、箱に掛かる線を箱で切って使う */
  let H = [], V = [], EH = [], EV = [];
  for (const s of segs) { if (!s || s.length < 4) continue; const dx = Math.abs(s[2] - s[0]), dy = Math.abs(s[3] - s[1]);
    if (dy <= ax && dx > 0) { const y = (s[1] + s[3]) / 2, a = Math.max(Math.min(s[0], s[2]), x0), z = Math.min(Math.max(s[0], s[2]), x1); if (y < y0 || y > y1 || z <= a) continue; EH.push([a, z, y]); if (inB(s)) H.push([a, z, y]); }
    else if (dx <= ax && dy > 0) { const x = (s[0] + s[2]) / 2, a = Math.max(Math.min(s[1], s[3]), y0), z = Math.min(Math.max(s[1], s[3]), y1); if (x < x0 || x > x1 || z <= a) continue; EV.push([a, z, x]); if (inB(s)) V.push([a, z, x]); } }
  /* 同じ直線の上（3mm 以内）で 1cm 以内に続く・重なる線は1本につなぐ（十字の線がまん中で2本に分かれて描いてある図面がある） */
  const join = L => { L.sort((p, q) => p[2] - q[2]); const out = [];
    for (let i = 0; i < L.length;) { let j = i; while (j + 1 < L.length && L[j + 1][2] - L[i][2] <= 0.003 * f) j++;
      const G = L.slice(i, j + 1).sort((p, q) => p[0] - q[0]); let r = G[0].slice();
      for (let k = 1; k < G.length; k++) { const q = G[k]; if (q[0] <= r[1] + 0.01 * f) r[1] = Math.max(r[1], q[1]); else { out.push(r); r = q.slice(); } }
      out.push(r); i = j + 1; }
    return out; };
  H = join(H); V = join(V); EH = join(EH); EV = join(EV);
  const edge = (L, at, a, z) => L.some(q => Math.abs(q[2] - at) <= tol && Math.min(q[1], z) - Math.max(q[0], a) >= (z - a) * 0.7);
  for (const h of H) { const lh = h[1] - h[0]; if (lh < lo || lh > hi || lh < maxSide * 0.4) continue; const mx = (h[0] + h[1]) / 2;
    for (const v of V) { const lv = v[1] - v[0]; if (lv < lo || lv > hi || lv < maxSide * 0.4 || Math.abs(lv - lh) > Math.max(lh, lv) * 0.15) continue; const my = (v[0] + v[1]) / 2;
      if (Math.abs(v[2] - mx) > lh * 0.2 || Math.abs(h[2] - my) > lv * 0.2) continue;
      if (v[2] < h[0] || v[2] > h[1] || h[2] < v[0] || h[2] > v[1]) continue;
      if (!(edge(EH, v[0], h[0], h[1]) && edge(EH, v[1], h[0], h[1]) && edge(EV, h[0], v[0], v[1]) && edge(EV, h[1], v[0], v[1]))) continue;
      /* 四角の中に曲線（斜めの短い線＝鉢の丸み・排水口の丸）が3本以上あれば、中心線を引いた四角い鉢なので柱ではない */
      const sx0 = h[0] + 0.01 * f, sx1 = h[1] - 0.01 * f, sy0 = v[0] + 0.01 * f, sy1 = v[1] - 0.01 * f; let cv = 0;
      for (const q of segs) { if (!q || q.length < 4) continue; const dx = Math.abs(q[2] - q[0]), dy = Math.abs(q[3] - q[1]); if (dx <= ax || dy <= ax) continue;
        if (Math.min(q[0], q[2]) >= sx0 && Math.max(q[0], q[2]) <= sx1 && Math.min(q[1], q[3]) >= sy0 && Math.max(q[1], q[3]) <= sy1 && ++cv >= 3) break; }
      if (cv < 3) return true; } }
  return false;
}

/* 柱の見分けを図面ごとに速くする：縦横の線（1m 以下）だけを 1m のマス目に分けて覚え、器具の箱のまわりの線だけを渡す。
 * 同じ線の配列なら作り直さない */
const colCache = new WeakMap();
/* 植木の見分け（ルール16）：器具の箱の中の斜めの線どうしが、何か所で交わっているか。
   植木の葉は短い斜めの線が四方に重なって描かれ、交わりが何十〜何百か所になる。本物の器具の曲線（鉢や便座のふち）は
   ほとんど交わらない（実図面5枚＋正解付き28枚で、器具と数える物は多くても5か所）。斜めの線を 1m のマス目に分けて覚える */
const leafCache = new WeakMap();
/* SK の排水口の丸（ルール19）：器具の真ん中から半径 1.5〜6cm に、2cm 未満の微小線がいくつあるか。微小線を 20cm のマスに分けて覚える */
const drainCache = new WeakMap();
export function drainCounter(segs, f = 1) {
  if (!segs || !segs.length) return () => null;
  const cell = 0.2 * f;   // マスの大きさも縮尺の係数に合わせる（探す半径が係数で大きくなるので）
  let g = drainCache.get(segs); if (g && g.f !== f) g = null;
  if (!g) {
    g = new Map(); g.f = f;
    for (const s of segs) {
      if (Math.hypot(s[2] - s[0], s[3] - s[1]) >= 0.02 * f) continue;
      const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2, k = Math.floor(mx / cell) + ':' + Math.floor(my / cell);
      let a = g.get(k); if (!a) { a = []; g.set(k, a); } a.push([mx, my]);
    }
    drainCache.set(segs, g);
  }
  return c => {
    const gx = Math.floor(c[0] / cell), gy = Math.floor(c[1] / cell); let n = 0;
    for (let i = gx - 1; i <= gx + 1; i++) for (let j = gy - 1; j <= gy + 1; j++) for (const [x, y] of g.get(i + ':' + j) || []) {
      const r = Math.hypot(x - c[0], y - c[1]); if (r >= 0.015 * f && r <= 0.06 * f) n++;
    }
    return n;
  };
}

export function leafCrossings(segs, f = 1) {
  if (!segs || !segs.length) return () => 0;
  let c = leafCache.get(segs);
  if (!c || c.f !== f) {
    const cell = 1 * f, grid = new Map(), ax = 0.005 * f;
    segs.forEach(s => { if (!s || s.length < 4) return; const dx = Math.abs(s[2] - s[0]), dy = Math.abs(s[3] - s[1]); if (dx <= ax || dy <= ax || Math.hypot(dx, dy) > 1.5 * f) return;
      const k = Math.floor((s[0] + s[2]) / 2 / cell) + ',' + Math.floor((s[1] + s[3]) / 2 / cell); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(s); });
    c = { f, cell, grid }; leafCache.set(segs, c);
  }
  const X = (p, q) => { const d1 = (q[2] - q[0]) * (p[1] - q[1]) - (q[3] - q[1]) * (p[0] - q[0]), d2 = (q[2] - q[0]) * (p[3] - q[1]) - (q[3] - q[1]) * (p[2] - q[0]),
    d3 = (p[2] - p[0]) * (q[1] - p[1]) - (p[3] - p[1]) * (q[0] - p[0]), d4 = (p[2] - p[0]) * (q[3] - p[1]) - (p[3] - p[1]) * (q[2] - p[0]); return d1 * d2 < 0 && d3 * d4 < 0; };
  return (b, cap = 60) => { if (!b) return 0; const m = 0.02 * f, x0 = Math.min(b[0], b[2]) - m, x1 = Math.max(b[0], b[2]) + m, y0 = Math.min(b[1], b[3]) - m, y1 = Math.max(b[1], b[3]) + m;
    const L = [];
    for (let i = Math.floor(x0 / c.cell) - 1; i <= Math.floor(x1 / c.cell) + 1; i++) for (let j = Math.floor(y0 / c.cell) - 1; j <= Math.floor(y1 / c.cell) + 1; j++)
      (c.grid.get(i + ',' + j) || []).forEach(s => { if (Math.min(s[0], s[2]) >= x0 && Math.max(s[0], s[2]) <= x1 && Math.min(s[1], s[3]) >= y0 && Math.max(s[1], s[3]) <= y1) L.push(s); });
    let n = 0; for (let i = 0; i < L.length && n < cap; i++) for (let j = i + 1; j < L.length && n < cap; j++) if (X(L[i], L[j])) n++;
    return n; };
}

export function columnChecker(segs, f = 1) {
  if (!segs || !segs.length) return () => false;
  let c = colCache.get(segs);
  if (!c || c.f !== f) {
    const cell = 1 * f, grid = new Map(), ax = 0.005 * f;
    /* 縦横の線を、通るマスごとに覚える（長い壁の線も、柱の四角の辺になる事がある） */
    segs.forEach(s => { if (!s || s.length < 4) return; const dx = Math.abs(s[2] - s[0]), dy = Math.abs(s[3] - s[1]); if (!(dx <= ax || dy <= ax)) return;
      const i0 = Math.floor(Math.min(s[0], s[2]) / cell), i1 = Math.floor(Math.max(s[0], s[2]) / cell), j0 = Math.floor(Math.min(s[1], s[3]) / cell), j1 = Math.floor(Math.max(s[1], s[3]) / cell);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) return;   // 400m を超える線（図枠など）は使わない
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = i + ',' + j; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(s); } });
    c = { f, cell, grid }; colCache.set(segs, c);
  }
  return b => { if (!b) return false; const cx0 = Math.floor((Math.min(b[0], b[2]) - 0.1 * f) / c.cell) - 1, cx1 = Math.floor((Math.max(b[0], b[2]) + 0.1 * f) / c.cell) + 1,
    cy0 = Math.floor((Math.min(b[1], b[3]) - 0.1 * f) / c.cell) - 1, cy1 = Math.floor((Math.max(b[1], b[3]) + 0.1 * f) / c.cell) + 1, near = [];
    const seen = new Set();
    for (let i = cx0; i <= cx1; i++) for (let j = cy0; j <= cy1; j++) { const a = c.grid.get(i + ',' + j); if (a) for (const q of a) if (!seen.has(q)) { seen.add(q); near.push(q); } }
    return hasColumnCross(b, near, f); };
}

/* 引き出し（ワゴン）・すのこの印：箱の中に、箱の幅いっぱい（8割以上）に渡る平行な線が 5 本以上、間かく 15cm 以下で並ぶ物。
 * 江南の受付の机の下の引き出し（かつ：器具ではない）。洗面台・流しの鉢は曲線なので当たらない */
export function drawerChecker(segs, f = 1) {
  if (!segs || !segs.length) return () => false;
  const cell = 1 * f, grid = new Map(), ax = 0.005 * f;
  segs.forEach(s => { if (!s || s.length < 4) return; const dx = Math.abs(s[2] - s[0]), dy = Math.abs(s[3] - s[1]); if (!(dx <= ax || dy <= ax) || Math.max(dx, dy) > 3 * f) return;
    const i = Math.floor((s[0] + s[2]) / 2 / cell), j = Math.floor((s[1] + s[3]) / 2 / cell), k = i + ',' + j; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(s); });
  return b => { if (!b) return false; const x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]), y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]), e = 0.01 * f;
    const hz = [], vt = [];
    for (let i = Math.floor(x0 / cell) - 1; i <= Math.floor(x1 / cell) + 1; i++) for (let j = Math.floor(y0 / cell) - 1; j <= Math.floor(y1 / cell) + 1; j++) for (const s of grid.get(i + ',' + j) || []) {
      if (Math.min(s[0], s[2]) < x0 - e || Math.max(s[0], s[2]) > x1 + e || Math.min(s[1], s[3]) < y0 - e || Math.max(s[1], s[3]) > y1 + e) continue;
      if (Math.abs(s[1] - s[3]) <= ax && Math.abs(s[2] - s[0]) >= (x1 - x0) * 0.8) hz.push(s[1]);
      else if (Math.abs(s[0] - s[2]) <= ax && Math.abs(s[3] - s[1]) >= (y1 - y0) * 0.8) vt.push(s[0]); }
    const rows = v => { const u = [...new Set(v.map(t => Math.round(t / (0.005 * f))))].sort((p, q) => p - q).map(t => t * 0.005 * f); if (u.length < 5) return false;
      const g = u.slice(1).map((t, k) => t - u[k]).sort((p, q) => p - q); return g[Math.floor(g.length / 2)] <= 0.15 * f; };
    return rows(hz) || rows(vt); };
}

/* 器具の箱のまわり（箱の外 5〜60cm の帯）にある「曲線のかけら」（縦横でない 15cm 以下の短い線）の数を、上下左右の4つの帯ごとに数える。
 * 机のまわりに置いた椅子は曲線で描くので、向かい合う両側に曲線がたくさん出る。壁ぎわの洗面台・流しは片側が壁。
 * ほかの器具の箱（others）の中の曲線は数えない（並んだ洗面台どうしの鉢を椅子と見ないため） */
const curveCache = new WeakMap();
function curveIndex(segs, f) {
  let c = curveCache.get(segs);
  if (!c || c.f !== f) {
    const cell = 0.5 * f, grid = new Map(), ax = 0.005 * f;
    for (const s of segs) { if (!s || s.length < 4) continue; const dx = Math.abs(s[2] - s[0]), dy = Math.abs(s[3] - s[1]);
      if (dx <= ax || dy <= ax || Math.hypot(dx, dy) > 0.15 * f) continue;
      const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2, k = Math.floor(mx / cell) + ',' + Math.floor(my / cell); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push([mx, my]); }
    c = { f, cell, grid }; curveCache.set(segs, c);
  }
  return c;
}
export function sideCurves(b, segs, f = 1, others = []) {
  const out = [0, 0, 0, 0];   // 下・上・左・右
  if (!b || !segs || !segs.length) return out;
  const x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]), y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]), g0 = 0.05 * f, g1 = 0.6 * f, ax = 0.005 * f;
  const C = curveIndex(segs, f), i0 = Math.floor((x0 - g1) / C.cell), i1 = Math.floor((x1 + g1) / C.cell), j0 = Math.floor((y0 - g1) / C.cell), j1 = Math.floor((y1 + g1) / C.cell);
  const inOther = (mx, my) => others.some(o => o && o !== b && mx >= Math.min(o[0], o[2]) - ax && mx <= Math.max(o[0], o[2]) + ax && my >= Math.min(o[1], o[3]) - ax && my <= Math.max(o[1], o[3]) + ax);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = C.grid.get(i + ',' + j); if (!a) continue;
    for (const [mx, my] of a) { let side = -1;
      if (mx >= x0 && mx <= x1) { if (my < y0 - g0 && my >= y0 - g1) side = 0; else if (my > y1 + g0 && my <= y1 + g1) side = 1; }
      else if (my >= y0 && my <= y1) { if (mx < x0 - g0 && mx >= x0 - g1) side = 2; else if (mx > x1 + g0 && mx <= x1 + g1) side = 3; }
      if (side >= 0 && !inOther(mx, my)) out[side]++; } }
  return out;
}
/* 机・テーブルか（向かい合う両側の曲線がそれぞれ10本以上）。boxes は図面の器具の箱の並び（k 番目は自分なので外す） */
export function tableChecker(segs, f = 1, boxes = []) {
  if (!segs || !segs.length) return () => false;
  const g = 0.65 * f;
  return (b, k) => { if (!b) return false; const x0 = Math.min(b[0], b[2]) - g, x1 = Math.max(b[0], b[2]) + g, y0 = Math.min(b[1], b[3]) - g, y1 = Math.max(b[1], b[3]) + g;
    /* 帯に掛かるほかの器具の箱だけを渡す（点ごとに全部の箱を見ない） */
    const near = boxes.filter((o, j) => o && j !== k && Math.max(o[0], o[2]) >= x0 && Math.min(o[0], o[2]) <= x1 && Math.max(o[1], o[3]) >= y0 && Math.min(o[1], o[3]) <= y1);
    const sc = sideCurves(b, segs, f, near); return Math.max(Math.min(sc[0], sc[1]), Math.min(sc[2], sc[3])) >= 10; };
}

/* 柱のルール（ルール9）を掛ける種類：便器・洗面台・流し・ステンレス流し・キッチン・浴槽（小便器・SK・判定保留・器具ではない物には掛けない） */
/* 机・テーブルのルール（ルール10）を掛ける種類：洗面台・流しだけ（便器・小便器・浴槽・キッチンには掛けない） */
export const TABLE_TYPES = new Set(['counter', 'sink']);   // キッチンは掛けない（アイランドキッチンのまわりに椅子を描く事がある）
export const COLUMN_TYPES = new Set(['toilet', 'counter', 'sink', 'trough', 'kitchen', 'bath']);   // SK は掛けない（四角い鉢に十字の目皿を描く事がある）

export function correctFixtureTypes(fixtures = [], { verdicts = [], texts = [], zoneNames = [], scale = 1, faces = null, segs = null, colSegs = null, roomFaces = null, words = null, bowlKnown = false } = {}) {
  const f = Number(scale) > 0 ? Number(scale) : 1;
  const F = (fixtures || []).map((x, i) => {
    if (!x || !x.b) return null;
    const w = Math.abs(x.b[2] - x.b[0]) * 1000 / f, h = Math.abs(x.b[3] - x.b[1]) * 1000 / f;
    return { i, t: x.t, b: x.b, edited: !!x.edited, howLock: !!x.howLock, how: !!x.how, bowl: !!(x.sf && x.sf.innerClosed), c: ctr(x.b), short: Math.min(w, h), long: Math.max(w, h), v: verdicts[i] || null };
  });
  /* 幾何（ボウル数・タンク帯・槽の内形）は要る器具だけ遅延計算する。
   * hasFaces は「面が取れている図面か」の印（ルール4 が、面が無い時に
   * 形を確認できない物として扱い分けるために使う） */
  const geomCache = new Map();
  const geomOf = a => {
    if (!geomCache.has(a.i)) {
      let g = null;
      try { g = { bowls: countBowls(a.b, faces), tank: hasTankBand(a.b, segs), basin: hasBasinFace(a.b, faces), hasFaces: !!(faces && faces.length) }; } catch (e) { g = null; }
      geomCache.set(a.i, g);
    }
    return geomCache.get(a.i);
  };
  const live = F.filter(Boolean);
  const isColumn = columnChecker(colSegs, f);   // 柱・机のルールは colSegs を渡された時だけ（segs だけの呼び出しでは今まで通り）
  const leafX = leafCrossings(colSegs, f);
  const drainN = drainCounter(colSegs, f);   // SK の排水口（ルール19）も colSegs を渡された時だけ       // 植木（ルール16）も colSegs を渡された時だけ
  const isTable = tableChecker(colSegs, f, F.map(o => o && o.b));
  const isDrawer = drawerChecker(colSegs, f);   // 引き出し（ルール20）も colSegs を渡された時だけ
  const bathCtx = hasBathContext(texts, zoneNames);
  const txt = (texts || []).filter(x => x && (x.c || (isFinite(x.x) && isFinite(x.y))))
    .map(x => ({ t: x.t, c: x.c || [x.x, x.y] }));
  /* 同じ大きさ（±30mm）の器具が図面にいくつあるか */
  const sameSize = a => live.filter(o => Math.abs(o.short - a.short) <= 30 && Math.abs(o.long - a.long) <= 30).length;
  /* 横か縦にそろって並ぶ同じ大きさの相方の数（中心の片軸が 0.15m 以内でそろい、2.5m 以内） */
  const rowMates = a => live.filter(o => o !== a && Math.abs(o.short - a.short) <= 30 && Math.abs(o.long - a.long) <= 30
    && (Math.abs(o.c[1] - a.c[1]) <= 0.15 || Math.abs(o.c[0] - a.c[0]) <= 0.15) && dist(o.c, a.c) <= 2.5).length;
  /* 器具の中心を含む、いちばん小さい区画（ルール11 用。roomFaces＝読み取りの区画） */
  const pipIn = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const p = P[i], q = P[j]; if ((p[1] > y) !== (q[1] > y) && x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0]) c = !c; } return c; };
  const faceAt = c => { let best = null; for (const f of roomFaces || []) { if (!f || !f.poly || f.poly.length < 3 || !(f.area > 0)) continue; if ((!best || f.area < best.area) && pipIn(c[0], c[1], f.poly)) best = f; } return best; };
  /* つないだ言葉（1字ずつの部屋名をつないだ物）の中の水まわり（ルール17） */
  const wtx = (words || []).filter(x => x && isFinite(x.x) && isFinite(x.y) && KITCHEN_WET_TEXT.test(String(x.t || ''))).map(x => [x.x, x.y]);
  const nearWord = (a, r) => wtx.some(c => dist(a.c, c) <= r);
  const nearText = (a, re, r) => { let best = null; for (const x of txt) { if (!re.test(String(x.t || ''))) continue; const d = dist(a.c, x.c); if (d <= r && (!best || d < best.d)) best = { t: String(x.t), d }; } return best; };

  const out = F.map(a => {
    if (!a || (a.edited && !a.howLock)) return null;   /* 利用者が直した器具は、その判断を優先する */
    /* ルール9 柱は器具ではない：箱の中に「四角に十字」（柱の印）がある洗面台・流し・便器・SK。
       江南の図面で、柱と外壁のデザイン柱（半円）を洗面台・流し・便器と数えていた（かつが図面と写真で確かめた・2026-11-29）。
       線の形で決めた器具（howLock）にも効かせる（柱の線を器具の形と見ていたため）。ほかのルールは howLock には掛けない */
    /* 線の形で決めた器具（how）でない物（エンジンが拾った器具。壁側だけ直した物も）を外す時は、要確認の印も付ける（黙って外さない）。
       タンクの帯では守れない（柱の十字そのものが辺に平行な帯に見える） */
    if (COLUMN_TYPES.has(a.t) && isColumn(a.b)) return { shown: 'other', rule: 'column', confirm: !a.how,
      reason: '四角に十字の柱の印があるため、器具ではない物として表示' };
    /* ルール10 机・テーブルは器具ではない：洗面台・流し・キッチンと言われた箱の、向かい合う両側（上下か左右）の外に、
       椅子の曲線のかけらがそれぞれ10本以上ある物（ほかの器具の箱の中の曲線は数えない）。江南の机と椅子のテーブル・工場の人の座った机を
       洗面台と数えていた（かつが確かめた・2026-11-29）。壁ぎわの洗面台・流しは片側が壁なので当たらない。
       線の形で決めた器具（how）には掛けない（鉢の形の証拠がある）。壁側・向きだけを直した器具には掛ける */
    if (!a.how && TABLE_TYPES.has(a.t) && isTable(a.b, a.i)) return { shown: 'other', rule: 'table', confirm: true,
        reason: '向かい合う両側に椅子のような曲線が並んでいるため、机・テーブルとして器具ではない物として表示' };
    if (a.edited) return null;
    /* ルール20 引き出し（ワゴン）は器具ではない：箱いっぱいに渡る平行な線が細かく並ぶ物（江南の受付の机の下・かつ：器具ではない・2026-12-06）。
       前は「部屋の外」の決まり（ルール17）でたまたま外れていたが、家具の下の床をまとめると部屋の中になって残った */
    if (!a.how && TABLE_TYPES.has(a.t) && isDrawer(a.b)) return { shown: 'other', rule: 'drawer', confirm: true,
      reason: '箱いっぱいに平行な線が細かく並んでいる（引き出し・すのこの形）ため、器具ではない物として表示' };
    /* ルール16 植木は器具ではない：箱の中の斜めの線どうしの交わりが 40 か所以上（葉っぱの重なり）。提案図の図面で、
       プランターの植木と机の上の鉢植えを洗面台と数えていた（かつが確かめた・Codex の調べ・2026-11-30）。
       線の形で決めた器具（how）・手で直した器具には掛けない */
    if (!a.how && LEAF_TYPES.has(a.t) && leafX(a.b) >= 40) return { shown: 'other', rule: 'plant', confirm: true,
      reason: '箱の中で斜めの線がたくさん交わっている（植木の葉・マークなどの形）ため、器具ではない物として表示' };
    /* ルール14 図面に名前が書いてある物は器具ではない：箱の中（10cm 広げた所）に「冷蔵庫」「ダストボックス」「コートハンガー」
       「書棚」「WR」などの文字があり、水まわりの器具の名前が無い物（本社改修の図面で、冷蔵庫とダストボックス・コートハンガー・
       書棚を浴槽・手洗い・洗面台と数えていた・かつが確かめた 2026-11-30）。線の形で決めた器具（how）は触らない */
    if (!a.how && LABEL_TYPES.has(a.t)) {
      const m = 0.1 * f, nm = x => String(x.t || '').normalize('NFKC').trim();   // 全角の「ＷＲ」なども読む
      const inBox = re => txt.find(x => re.test(nm(x)) && x.c[0] >= Math.min(a.b[0], a.b[2]) - m && x.c[0] <= Math.max(a.b[0], a.b[2]) + m && x.c[1] >= Math.min(a.b[1], a.b[3]) - m && x.c[1] <= Math.max(a.b[1], a.b[3]) + m);
      const lab = inBox(OBJ_TEXT);
      if (lab && !inBox(FIX_NAME_TEXT)) return { shown: 'other', rule: 'labelled-object', confirm: true,
        reason: `箱の中に「${nm(lab)}」の文字があるため、器具ではない物として表示` };
    }

    const v = a.v, vHit = v && v.verdict === 'hit', vCat = v && v.category;

    /* ルール1 小便器の列：便器と言われたが長さが便器の帯に無く、小便器の幅で
       同じ大きさが並んでいる。辞書が形を別の器具（便器・洗面器など）と読んで
       いる物は触らない（証拠が一方向にそろわないため。要確認の印に回る）。
       発火するのは、辞書が無言か、小便器と読んでいる時だけ。
       sw.46 の格上げ：寸法と列だけでは変換せず、線を見て「タンク帯が無い」こと
       （卵形ボウルの器具にはタンクの帯が無い）までそろった時だけ変換する。
       線が無い・判定できない図面では変換せず、末尾の要確認マークに回る */
    if (a.t === 'toilet' && a.long < TOILET_LONG[0] && a.short >= URINAL_SHORT[0] && a.short <= URINAL_SHORT[1]
      && rowMates(a) >= 1 && (!v || v.verdict === 'unknown' || vCat === '小便器')) {
      const g = geomOf(a);
      if (g && g.tank === false) {
        return { shown: 'urinal', rule: 'urinal-row', confirm: false,
          reason: `便器の長さの帯（${TOILET_LONG[0]}〜${TOILET_LONG[1]}mm）に無い ${Math.round(a.long)}mm で、幅は小便器の帯。同じ大きさが並んでいる列で、線を見てもタンクの帯が無いので小便器と表示` };
      }
    }

    /* ルール2 個室の便器：洗面台・キッチンと言われた箱が、トイレの文字の近くで
       同じ大きさを繰り返す個室の単位になっている（タンク＋手洗いが1つの箱に
       収まって辞書には台所や椅子に見える形）。辞書が洗面器・流しと言い切る物と、
       机と言い切る物は対象にしない。
       sw.46 の格上げ：材料が寸法＋文字の近さだけ（ルール3 と同種の構造）だったため、
       変換には線の裏付けを必須にした。壁側にタンクの帯がある時だけ便器に変換し、
       帯が確認できない・線が無い図面では、個室の単位らしいことだけを理由に
       要確認マークを付ける。実測では三井屋の対象6件（F6〜F11）すべてに
       タンクの帯があった（FIVE_DRAWING_REREVIEW §4、実線測定） */
    if ((a.t === 'counter' || a.t === 'kitchen') && vHit && (vCat === 'キッチン・洗濯設備' || vCat === '椅子')
      && a.long <= 850 && a.short <= 700 && sameSize(a) >= 2) {
      const wet = nearText(a, WET_TEXT, 2.5);
      if (wet) {
        const g = geomOf(a);
        if (g && g.tank === true) return { shown: 'toilet', rule: 'booth-toilet', confirm: false,
          reason: `「${wet.t}」の近くで同じ大きさ（${Math.round(a.short)}×${Math.round(a.long)}mm）が繰り返される個室の単位で、線を見ても壁側にタンクの帯があるため便器と表示（辞書の形判定は${vCat}）` };
        return { shown: null, rule: 'booth-toilet', confirm: true,
          reason: `「${wet.t}」の近くで同じ大きさ（${Math.round(a.short)}×${Math.round(a.long)}mm）が繰り返される個室の単位らしいが、線からタンクの帯の裏付けが取れないため、便器とは決めず要確認` };
      }
    }

    /* ルール7 タンク帯の無い小便器：洗面台・キッチンと言われた箱を辞書が便器・
       小便器と読み、線を見ても壁側にタンクの帯が無い（洋式大便器なら必ずある）。
       帯の有無が判定できない図面・器具では発火しない。個室の便器（ルール2）が
       先に決める物はそちらが優先 */
    if ((a.t === 'counter' || a.t === 'kitchen') && v && (vCat === '洋式大便器' || vCat === '小便器')
      && a.short <= 700 && a.long <= 880) {
      const g = geomOf(a);
      if (g && g.tank === false) {
        /* 部屋名の文字は部屋の中央に置かれるため、列の端の器具では 2.5m を
           わずかに超える（三井屋 F12 は「男子トイレ」まで 2.58m）。このルールは
           形と帯の証拠がそろった物だけが対象なので、半径は 3.0m に取る */
        const wet = nearText(a, WET_TEXT, 3.0);
        if (wet) return { shown: 'urinal', rule: 'urinal-notank', confirm: false,
          reason: `辞書は${vCat}と読み、線を見ても壁側にタンクの帯が無いため小便器と表示（「${wet.t}」の近く）` };
      }
    }

    /* ルール8 植栽のプランターは小便器ではない：エンジンが小便器と言った箱が、
       ほぼ正方形（長辺が短辺の 1.15 倍まで）で、同じ大きさの小便器が中心間隔
       0.6m 以内の連なりで4個以上の帯になっている物。本物の小便器は奥行きが
       幅よりはっきり長く（実測 344×503・380×620 など）、並ぶ時も中心間隔は
       0.75m 以上ある。プランターは幅と奥行きがほぼ同じで、帯として接して並ぶ
       （江南 F21〜F28：335×353 が8個、中心間隔 0.41〜0.49m・すき間 0.07〜0.16m。
       村中さんが植栽と目視確定済み）。
       辞書の寸法判定はこの形を小便器と読む（生判定は hit 0.93、表示では僅差で
       類似に落ちる）が、寸法だけでは植栽と分かれないので、帯の構造を根拠にする。
       水まわりの文字が近くにある物は触らない（本物の小便器の列を落とさない）。
       近くに「植栽」の文字がある時も同じ扱いにする（図面が自分で名付けている。
       こちらは並びの条件なしで落とす） */
    if (a.t === 'urinal') {
      const pl = nearText(a, /植栽/, 1.5);
      if (pl && !(vHit && vCat !== '小便器')) return { shown: 'other', rule: 'planter-not-urinal', confirm: false,
        reason: `近くに「${pl.t}」の文字があるため、小便器ではなく、器具ではない物として表示` };
      if (a.long <= a.short * 1.15 && !nearText(a, WET_TEXT, 2.5)) {
        /* 同じ大きさの小便器どうしを、そろった並び＋中心間隔 0.6m 以内でつないだ帯 */
        const kin = live.filter(o => o.t === 'urinal'
          && Math.abs(o.short - a.short) <= 30 && Math.abs(o.long - a.long) <= 30
          && (Math.abs(o.c[1] - a.c[1]) <= 0.15 || Math.abs(o.c[0] - a.c[0]) <= 0.15));
        const band = new Set([a]); let grew = true;
        while (grew) { grew = false; for (const o of kin) { if (band.has(o)) continue; for (const m of band) { if (dist(o.c, m.c) <= 0.6) { band.add(o); grew = true; break; } } } }
        if (band.size >= 4) return { shown: 'other', rule: 'planter-not-urinal', confirm: false,
          reason: `ほぼ正方形（${Math.round(a.short)}×${Math.round(a.long)}mm）の同じ大きさが、接して${band.size}個並ぶ帯で、水まわりの文字も近くに無いため、小便器ではなく植栽のプランターなど器具ではない物として表示` };
      }
    }

    /* ルール3 浴槽（sw.46 で変換を停止し、要確認マークのみ）：寸法が浴槽の帯に
       入り、排水口の文字がそばにある物。かつては浴槽に変換していたが、その根拠は
       「合体した箱の寸法」と「近くの文字」だけで、どちらも器具そのものを指して
       いなかった。実際に発火した2件（三井屋 F1・F5）は和式便器で、近くの
       「排水口」は部屋の床排水だった（村中さんの確認。BATH_RULE_REVIEW.md）。
       書き換え仕様（輪郭実測ベースの bath-outline）は、本物の浴槽のある図面が
       来て正例で検証できるまで凍結する。ここでは疑いがあることだけを示す。
       ルール7（形の裏付けのある変換）より後に置き、形で決まる物を邪魔しない */
    if ((a.t === 'counter' || a.t === 'kitchen') && a.short >= BATH_SHORT[0] && a.short <= BATH_SHORT[1]
      && a.long >= BATH_LONG[0] && a.long <= BATH_LONG[1]
      && !(vHit && (vCat === '洗面器' || vCat === '流し・SK'))) {
      const drain = nearText(a, /排水口/, 1.5);
      if (drain) return { shown: null, rule: 'bath-drain', confirm: true,
        reason: `寸法（${Math.round(a.short)}×${Math.round(a.long)}mm）が浴槽の帯に入り、近くに「排水口」の文字があるが、寸法と文字の近さだけでは浴槽とは決めない（近くの排水口は床排水のことがある）ため要確認` };
    }

    /* ルール4 机は浴槽ではない：辞書が机と言い切り、図面に浴室の文脈が無い。
       浴室のある図面では自動で変えず、要確認だけ付ける */
    if (a.t === 'bath' && vHit && vCat === '机・デスク') {
      if (bathCtx) return { shown: null, rule: 'desk-not-bath', confirm: true,
        reason: `辞書は机・デスクと判定したが、図面に浴室の文脈があるため自動では変えず要確認` };
      /* sw.46 の歯止め：辞書の「机」は寸法だけの判定で、実在の流し台も机と
         読むことがある（大天工業 F5/F6 を「器具ではない物」に落とした実例。
         FIVE_DRAWING_REREVIEW §2.2）。箱の中に槽らしい内形（閉じた面）が
         あれば器具ではないとは決めず、面が取れない図面でも形を確認できない
         物は落とさない。どちらも要確認止まりにする */
      const g = geomOf(a);
      if (!g || !g.hasFaces) return { shown: null, rule: 'desk-not-bath', confirm: true,
        reason: `辞書は机・デスクと判定したが、形（槽の有無）を確認する材料が無いため自動では変えず要確認` };
      if (g.basin) return { shown: null, rule: 'desk-not-bath', confirm: true,
        reason: `辞書は机・デスクと判定したが、箱の中に槽らしい内形があるため、器具ではないとは決めず要確認` };
      return { shown: 'other', rule: 'desk-not-bath', confirm: false,
        reason: `辞書が机・デスクと判定し、箱の中に槽らしい内形も無く、この図面に浴室・風呂の文脈が無いため、器具ではない物として表示` };
    }

    /* ルール6 ボウルが2個ある洗面カウンター：浴槽と言われた箱の中に、同寸法の
       ボウル面が2枚以上並んでいる（真の浴槽は槽の面が1枚だけ。実線で確認済み）。
       辞書が浴槽と言い切る物は触らない */
    if (a.t === 'bath' && !(vHit && vCat === '浴槽')) {
      const g = geomOf(a);
      if (g && g.bowls >= 2) return { shown: 'counter', rule: 'bath-bowls', confirm: false,
        reason: `箱の中に同じ大きさのボウル（洗面器）が${g.bowls}個並んでいるため洗面台と表示（浴槽は槽が1つだけ）` };
    }

    /* ルール11 便所の外の短い便器は便器ではない：便器と言われたが洋式大便器より短く（長さが帯の下）、
       まわり 4m に便所・洗面などの文字が無く、入っている区画（いちばん小さい物）が 12㎡ より広い物。
       日本モウルドの図面で、事務所の机のまわりの椅子10個と、観音開きの防火扉の小さい方の扉4つを便器と数えていた
       （かつが確かめた・2026-11-30）。本物の便器は、便所の文字の近くか、ブースの小さい区画（1〜8㎡）の中にあった
       （正解付き図面28枚の短い便器 30個すべて）。区画が取れていない所・辞書が便器と言い切る物は触らない。要確認の印も付ける */
    if (a.t === 'toilet' && a.long < TOILET_LONG[0] && roomFaces && !(vHit && (vCat === '洋式大便器' || vCat === '和式便器'))
      && !nearText(a, ROOM_WET_TEXT, 4)) {
      const rf = faceAt(a.c), area = rf ? rf.area / (f * f) : 0;
      /* 区画そのものの名前が水まわり・区画が 40㎡ を超える（ブースが区画になっていない便所かもしれない）時は、文字を 8m まで見る */
      if (rf && area > 12 && !ROOM_WET_TEXT.test(String(rf.name || '')) && !(area > 40 && nearText(a, ROOM_WET_TEXT, 8))) return { shown: 'other', rule: 'not-toilet-room', confirm: true,
        reason: `洋式便器より短い（${Math.round(a.short)}×${Math.round(a.long)}mm）うえ、まわりに便所の文字が無く、広い区画（${Math.round(area)}㎡）の中にあるため、椅子や扉など器具ではない物として表示` };
    }

    /* ルール19 排水口の無い SK は器具ではない：SK と言われたが、真ん中に排水口の丸（微小線）が無く、まわり 4m に水まわり・給湯の
       文字が無く、入っている区画（いちばん小さい物）が 12㎡ より広いか区画が無い物（大天の図面で、事務所の机の前の椅子を SK と数えていた。
       かつが確かめた・2026-11-30）。線の形で決めた器具（how）・手で直した器具には掛けない。要確認の印を付ける */
    if (a.t === 'slop' && !a.how && roomFaces && !nearText(a, KITCHEN_WET_TEXT, 4)) {
      const dn = drainN(a.c);
      const rf = faceAt(a.c), area = rf ? rf.area / (f * f) : 0;
      if (dn != null && dn < 8 && (!rf || (area > 12 && !KITCHEN_WET_TEXT.test(String(rf.name || ''))))) return { shown: 'other', rule: 'no-drain-slop', confirm: true,
        reason: `SK（掃除流し）の形だが、真ん中に排水口が無く、まわりに水まわりの文字も無い${rf ? `広い区画（${Math.round(area)}㎡）の中` : '部屋の区画の外'}にあるため、椅子など器具ではない物として表示` };
    }

    /* ルール13 階段の中の物は器具ではない：洗面台・流し・ステンレス流しと言われた箱のそば（1.5m）に「階段」「UP」「DN」の文字があり、
       まわり 4m に水まわり（便所・洗面・給湯・厨房など）の文字が無い物（日本モウルドの階段室で、腰壁と上り下りの矢印を洗面台と数えていた・かつが確かめた 2026-11-30）。
       線の形で決めた器具（how）は触らない */
    if (!a.how && (a.t === 'counter' || a.t === 'sink' || a.t === 'trough')) {
      const st = nearText(a, /階段|^\s*(UP|DN|ＵＰ|ＤＮ)\s*$/i, 1.5);
      if (st && !nearText(a, KITCHEN_WET_TEXT, 4)) return { shown: 'other', rule: 'stairs', confirm: true,
        reason: `そばに「${st.t}」の文字があり、水まわりの文字が無いため、階段の腰壁や矢印として器具ではない物として表示` };
    }

    /* ルール12 電気温水器の付いた洗面台：SK・手洗いと言われた箱のそば（1.2m）に「電気温水器」の文字がある物は洗面台
       （給湯室の小さい洗面台の下に電気温水器を置く。かつの決め・2026-11-30。日本モウルドの給湯室の2つ）。給湯室・湯沸室の文字が 3m 以内にある時だけ */
    if ((a.t === 'slop' || a.t === 'sink') && !(vHit && vCat === '浴槽')) {
      const eh = nearText(a, /電気温水器/, 1.2);
      /* 掃除用具室の SK のそばにも電気温水器はあるので、給湯室・湯沸室の文字が近い時だけ。要確認の印も付ける */
      if (eh && nearText(a, /給湯|湯沸/, 3)) return { shown: 'counter', rule: 'water-heater-basin', confirm: true,
        reason: `そばに「${eh.t}」の文字があるため、電気温水器の付いた洗面台と表示` };
    }

    /* ルール17 部屋の外の器具：便器・洗面台・流しと言われたが、入っている区画（いちばん小さい物）がほかの区画をいくつも囲む区画
       （建物の外まわり・図枠の内側）で、まわり 4m に水まわりの文字が無い物（給湯・湯沸・電気温水器も無い物）。提案図の図面で、
       ベンチ・外壁の飾り柱・壁ぎわの四角・机を便器・洗面台・手洗いと数えていた（かつが確かめた・Codex の調べ・2026-11-30）。
       本物の器具は、囲む区画の中でも便所・洗面の文字が 2m ほどの所にあった（正解のある図面 33 枚）。
       洗面台・流しで中に鉢の閉じた輪がある物は守る（工場の、ビニルカーテンの中の洗面台は文字が無かった）。
       洗面台・流しは、形の特徴を覚えていない前の版の図面（bowlKnown でない）には掛けない（鉢の輪で守れないため）。
       部屋名が1字ずつの図面もあるので、文字をつないだ言葉（words）でも水まわりを探す。
       線の形で決めた器具（how）・手で直した器具には掛けない。理由の細かいほかのルールを先に見る（これは最後）。要確認の印を付ける */
    if (!a.how && OUTSIDE_TYPES.has(a.t) && (a.t === 'toilet' || (bowlKnown && !a.bowl)) && roomFaces
      && !nearText(a, KITCHEN_WET_TEXT, 4) && !nearText(a, /温水器/, 4) && !nearWord(a, 4)) {
      const rf = faceAt(a.c);
      if (rf && wrapsMany(rf, roomFaces)) return { shown: 'other', rule: 'outside-room', confirm: true,
        reason: 'ほかの部屋を囲む区画（建物の外まわりなど）の中にあり、まわりに便所・洗面の文字が無いため、器具ではない物として表示' };
    }

    /* ルール18 洗面台か手洗器か（印だけ）：手洗器と拾った物のうち、長い辺 40cm 以上の物は、図面の形だけでは
       洗面台と手洗器を分けられない（正解付き図面に、同じくらいの大きさの手洗器も洗面台もある。Codex の調べ・2026-11-30）。
       種類は変えず、確認のリストで人が選べるように「要確認」の印だけ付ける（かつ「うん」・2026-11-30） */
    if (a.t === 'sink' && !a.how && a.long >= BASIN_ASK_LONG) return { shown: null, rule: 'basin-kind', confirm: true,
      reason: '洗面台か手洗器か、図面の形だけでは決められません' };

    /* 印だけ：便器と言われたが寸法が便器の帯の外。列の条件がそろわない物は
       勝手に変えず、要確認として残す */
    if (a.t === 'toilet' && (a.long < TOILET_LONG[0] || a.long > TOILET_LONG[1] || a.short > TOILET_SHORT_MAX)) {
      return { shown: null, rule: 'toilet-size', confirm: true,
        reason: `便器の寸法帯（長さ${TOILET_LONG[0]}〜${TOILET_LONG[1]}mm・幅${TOILET_SHORT_MAX}mmまで）の外（${Math.round(a.short)}×${Math.round(a.long)}mm）なので要確認` };
    }

    return null;
  });
  /* ルール10 の続き：机の島。机と見た箱（rule 'table'）と同じ大きさ（±30mm）の洗面台・流しが、
     縦か横にそろって（中心の片軸が 0.15m 以内）1.5m 以内に並ぶ物も机とする（椅子が片側にしか無い机。
     日本モウルドで、4つの机のうち両側に椅子がある2つだけ外れていた・かつが確かめた 2026-11-30）。1回だけ広げる */
  const tables = F.filter((a, i) => a && out[i] && out[i].rule === 'table');
  if (tables.length) F.forEach((a, i) => {
    if (!a || out[i] || (a.edited && !a.howLock) || a.how || !TABLE_TYPES.has(a.t)) return;
    /* 辞書が洗面器・流しと言い切る物と、水まわりの文字の近くの物は広げない（本物の洗面台を巻き込まない） */
    const v = a.v; if (v && v.verdict === 'hit' && (v.category === '洗面器' || v.category === '流し・SK' || v.category === '手洗い')) return;
    if (nearText(a, KITCHEN_WET_TEXT, 2.5)) return;
    const m = tables.find(o => Math.abs(o.short - a.short) <= 30 && Math.abs(o.long - a.long) <= 30
      && (Math.abs(o.c[1] - a.c[1]) <= 0.15 || Math.abs(o.c[0] - a.c[0]) <= 0.15) && dist(o.c, a.c) <= 1.5);
    if (m) out[i] = { shown: 'other', rule: 'table', confirm: true,
      reason: '向かい合う両側に椅子のある机と同じ大きさで並んでいるため、机の島の一部として器具ではない物として表示' };
  });
  /* ルール15 机のまわりの椅子：机と見た箱（ルール4 の机・ルール10 の机）から 40cm 以内に並ぶ、洗面台・SK・手洗いと言われた
     小さい箱（短い辺 75cm 以下）で、まわり 3m に水まわり・給湯の文字が無い物は椅子（本社改修の図面の楕円の机のまわり・かつが確かめた 2026-11-30） */
  const desks = F.filter((a, i) => a && out[i] && out[i].shown === 'other' && (out[i].rule === 'desk-not-bath' || out[i].rule === 'table'));
  const gap = (p, q) => Math.max(0, Math.min(p[0], p[2]) - Math.max(q[0], q[2]), Math.min(q[0], q[2]) - Math.max(p[0], p[2]), Math.min(p[1], p[3]) - Math.max(q[1], q[3]), Math.min(q[1], q[3]) - Math.max(p[1], p[3]));
  /* 椅子の大きさ（短い辺 30〜75cm・長い辺 80cm まで）で、同じ机のそばに2つ以上ある時だけ（洗面台1つを椅子にしない）。
     手で直した器具・線の形で決めた器具には掛けない。距離は縮尺の係数の分だけ広げて見る */
  if (desks.length) {
    const cand = new Map();
    F.forEach((a, i) => {
      if (!a || out[i] || a.how || a.edited || !(a.t === 'counter' || a.t === 'slop' || a.t === 'sink')) return;
      if (a.short < 300 || a.short > 750 || a.long > 800 || nearText(a, KITCHEN_WET_TEXT, 3 * f)) return;
      const d = desks.find(o => o !== a && gap(o.b, a.b) <= 0.4 * f); if (!d) return;
      if (!cand.has(d)) cand.set(d, []); cand.get(d).push(i);
    });
    cand.forEach(list => { if (list.length >= 2) list.forEach(i => { out[i] = { shown: 'other', rule: 'chair-by-table', confirm: true, reason: '机のすぐそばに並ぶ椅子の大きさの箱で、まわりに水まわりの文字が無いため、椅子として器具ではない物として表示' }; }); });
  }
  return out;
}
