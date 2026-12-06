/* 机・テーブルを「まわりの椅子」で見分ける（工場の図面2階：斜めの小さい机・椅子に囲まれた長机・丸椅子の斜めのテーブル。かつ・2026-12-06）
 *
 * 辞書は外形の大きさで照らすので、線4本だけの四角（天板）は「素の四角」として外れたり、収納・シャワーに化けたりする。
 * 置かれ方で決める：
 *   天板＝直線だけ（丸み 1 割以下）の、線 4〜80 本で、外の四角の周りの 70% 以上に線がある形。向きをそろえた大きさで短い辺 40cm〜2.5m・長い辺 60cm 以上
 *   座る物＝丸みの多い（4 割以上）椅子の大きさの形（向きをそろえた短い辺 33〜70cm。丸テーブル 80cm は外す・長い辺 1.1m まで）
 *   天板のふちから 45cm 以内に座る物が 1 つ以上あり、水まわりの器具が 1m 以内に無ければ、天板は机、座る物は椅子
 *   座る物のうち、線が 240 本以上（200 本以上で長い辺 65cm 以上）の物は人の絵（人が座った椅子）なので、椅子に数えない
 * 戻り値：clusters と同じ並びの配列（'desk' | 'chair' | 'person' | null）。画面に触らない */
const polyOf = x => x.ob || [[x.b[0], x.b[1]], [x.b[2], x.b[1]], [x.b[2], x.b[3]], [x.b[0], x.b[3]]];
const inPoly = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const segD = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy; let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
const polyD = (x, y, P) => { if (inPoly(x, y, P)) return 0; let d = Infinity; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; d = Math.min(d, segD(x, y, a[0], a[1], b[0], b[1])); } return d; };
const boxD = (a, b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));

export function isTableTop(x) {
  return !!(x && x.b && !x.door && (x.arcShare || 0) <= 0.1 && x.n >= 4 && x.n <= 80 && x.short >= 400 && x.short <= 2500 && x.long >= 600 && x.rim >= 0.7);   /* 外の四角の周りが線でほぼ閉じている形（島の机は中に仕切りがあってもよい。壁の切れ端の組み合わせは外れる） */
}
export function isSeat(x) {
  return !!(x && x.b && !x.door && (x.arcShare || 0) >= 0.4 && x.short >= 330 && x.short <= 700 && x.long <= 1100 && x.n >= 20);
}
export const isPerson = x => x.n >= 240 || (x.n >= 200 && x.long >= 650);

/* wetBoxes：水まわりの器具（便器・洗面台など、「器具ではない」にされた物は除く）の外の四角 */
/* 外の四角 a が b をすっぽり含む（2cm の余裕） */
const holds = (a, b) => a[0] <= b[0] + 0.02 && a[1] <= b[1] + 0.02 && a[2] >= b[2] - 0.02 && a[3] >= b[3] - 0.02;
/* 人が座った椅子の絵（線が多い・曲線が多い・1人分の大きさ） */
export function isSeatedPerson(x) {
  return !!(x && x.b && !x.door && isPerson(x) && (x.arcShare || 0) >= 0.5 && x.short >= 330 && x.short <= 900 && x.long <= 1200);
}
/* 1人がけのソファ・ラウンジチェア：ほぼ正方形 75〜100cm・曲線が半分くらい・線が多い・外の四角に線が少ない（四角い物ではない） */
export function isArmchair(x) {
  return !!(x && x.b && !x.door && x.closed && x.short >= 750 && x.short <= 1000 && x.long <= x.short * 1.2
    && (x.arcShare || 0) >= 0.45 && (x.arcShare || 0) <= 0.8 && x.n >= 80 && (x.rim == null || x.rim <= 0.3));
}
export function tableSeats(clusters, wetBoxes = []) {
  const out = new Array((clusters || []).length).fill(null);
  if (!clusters || !clusters.length) return out;
  const tops = [], seats = [];
  clusters.forEach((x, j) => { if (isTableTop(x)) tops.push(j); else if (isSeat(x) || isSeatedPerson(x)) seats.push(j); });
  if (!tops.length || !seats.length) return out;
  const iou = (a, b) => { const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])), I = ix * iy;
    return I / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - I || 1); };
  const done = [];
  for (const t of tops) {
    const T = clusters[t], P = polyOf(T);
    if (done.some(o => iou(o, T.b) > 0.8)) continue;   /* 同じ天板が2つの集まりに出た時は1つだけ */
    /* 中に椅子くらいの大きさ（40cm 以上）の物が入っている四角は天板ではない（壁の切れ端が囲んだ所・ソファの置き場） */
    if (clusters.some((o, k) => k !== t && o && o.b && o.long >= 400 && !(iou(o.b, T.b) > 0.8) && !holds(o.b, T.b) && inPoly((o.b[0] + o.b[2]) / 2, (o.b[1] + o.b[3]) / 2, P))) continue;
    if (wetBoxes.some(w => w && boxD(T.b, w) <= 1.0)) continue;
    const mine = [];
    for (const s of seats) {
      const S = clusters[s], cx = (S.b[0] + S.b[2]) / 2, cy = (S.b[1] + S.b[3]) / 2;
      if (boxD(T.b, S.b) > 0.45) continue;
      if (isPerson(S) && holds(S.b, T.b)) { mine.push(s); continue; }   /* 人の絵が机までくっついて1つの形になった物（人が座った椅子と机） */
      if (inPoly(cx, cy, P)) continue;   /* 天板の上に乗る物（中の小物）は座る物ではない */
      if (polyD(cx, cy, P) <= 0.45 + Math.min(S.short, S.long) / 2000) mine.push(s);
    }
    if (!mine.length) continue;
    out[t] = 'desk'; done.push(T.b);
    for (const s of mine) if (out[s] !== 'desk') out[s] = isPerson(clusters[s]) ? 'person' : 'chair';   /* 人が座った椅子（person）も椅子に数える（project.js） */
  }
  return out;
}

/* 文字で決まる家具：外の四角の中に「4L」（○人用ロッカー）・ロッカーの文字がある物はロッカー（更衣室の 4L の列を机・ベッドと見ていた） */
const LOCKER_RE = /^\d+\s*L$|ロッカー|LOCKER/i;
/* 高さの書き込み（H1100・H=1800）がある細長い物は、低い間仕切り・棚（机に見間違えていた）。家具の一覧から外す（'drop'） */
const HEIGHT_RE = /^H\s*=?\s*\d{3,4}$/i;
/* 凡例・変更の注記の枠（「既設からの変更」「凡例」など）は家具ではない */
const NOTE_RE = /凡例|既設|新設|撤去|変更|LEGEND/i;
export function labelRoles(clusters, texts = []) {
  const out = new Array((clusters || []).length).fill(null);
  const txt = t => String(t.t != null ? t.t : (t.s || '')).trim();
  const lk = (texts || []).filter(t => t && LOCKER_RE.test(txt(t))), hs = (texts || []).filter(t => t && HEIGHT_RE.test(txt(t)));
  const nt = (texts || []).filter(t => t && NOTE_RE.test(txt(t)));
  const inside = (t, b, e = 0) => +t.x >= b[0] - e && +t.x <= b[2] + e && +t.y >= b[1] - e && +t.y <= b[3] + e;
  (clusters || []).forEach((x, j) => {
    if (!x || !x.b || x.door) return;
    if (x.sparse) { if (lk.some(t => inside(t, x.b))) out[j] = 'locker'; }   /* 疎な小記号の候補は、ロッカーの札がある時だけ決める（ほかは要確認のまま） */
    /* 長い線から分け直した直線のかたまり（壁・ドアの切れ端が混ざる）で、外まわりの四角に線が少ない物は家具ではない（丸い椅子は外さない） */
    else if (x.split && x.rim != null && x.rim < 0.7 && (x.arcShare || 0) <= 0.3) out[j] = 'drop';
    else if (nt.some(t => inside(t, x.b))) out[j] = 'drop';
    else if (lk.some(t => inside(t, x.b))) out[j] = 'locker';
    else if (x.short <= 700 && x.long >= 2.5 * x.short && hs.some(t => inside(t, x.b, 0.05))) out[j] = 'drop';
  });
  return out;
}

/* 机の品番（T2412＝幅2400×奥行1200 など）がつながった天板の中にいくつもある時は、その数を机の台数にする。
 * 品番の幅の合計が天板の長い辺と合う（すき間を見て 85〜115%）時だけ。合わなければ1台 */
const DESK_CODE = /^T\s*(\d{2})(\d{2})$/i;
export function deskQty(x, texts = []) {
  if (!x || !x.b || !x.long) return 1;
  const b = x.b, ws = [];
  for (const t of texts || []) {
    const m = t && DESK_CODE.exec(String(t.t != null ? t.t : (t.s || '')).trim());
    if (m && +t.x >= b[0] && +t.x <= b[2] && +t.y >= b[1] && +t.y <= b[3]) ws.push(+m[1] * 100);
  }
  if (ws.length < 2) return 1;
  const sum = ws.reduce((a, v) => a + v, 0);
  return sum >= x.long * 0.85 && sum <= x.long * 1.15 ? ws.length : 1;
}

/* 区画をまとめる時に使う家具（js/furnmerge.js）：天板と座面の組（机・椅子・人の座った椅子）、1人がけの椅子、
 * 辞書（classify に classifyCluster を渡す）で椅子・ソファと確定した物、外まわりに線が乗る机（分け直したかたまりでない物）。
 * 窓枠・ドアまわり・壁の切れ端のかたまりは入れない（建物の外とつながるため） */
export function roomFurniture(clusters, classify = null) {
  const C = (clusters || []).map(x => (x && x.b && !x.door && !x.sparse) ? x : null);
  const roles = tableSeats(C, []);
  return C.filter((x, j) => { if (!x) return false; if (roles[j] || isArmchair(x)) return true;
    if (!classify || x.sub || x.split) return false; let v = null; try { v = classify(x); } catch (e) { return false; }
    return !!v && v.verdict === 'hit' && (v.category === '椅子' || v.category === 'ソファ' || (v.category === '机・デスク' && (x.rim || 0) >= 0.7)); });
}

/* 名前の無い広い区画に、机が4台以上・椅子が4脚以上あれば「事務所」と見る（かつ「事務所にしといて」・2026-12-06。日本モウルドの2階の大部屋）。
 * 名前を付ける時の最後の候補（図面の部屋名の文字・区画の名前が先）。便器・浴槽などがある区画は見ない。
 * 戻り値：{ 区画の i: '事務所' } */
export function officeGuess(faces, clusters, fixtures = [], texts = []) {
  const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const C = (clusters || []).map(x => (x && x.b && !x.door && !x.sparse) ? x : null), roles = tableSeats(C, []);
  const ctr = x => [(x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2];
  const desks = [], seats = [];
  C.forEach((x, j) => { if (!x) return; if (roles[j] === 'desk') { desks.push([ctr(x), deskQty(x, texts) || 1]); } else if (roles[j]) seats.push(ctr(x)); });
  /* 椅子を便器と拾った物（机・椅子のかたまりと重なる器具）は水まわりに数えない */
  const furnB = C.filter((x, j) => x && roles[j]).map(x => x.b), inB = (c, b) => c[0] >= b[0] - 0.05 && c[0] <= b[2] + 0.05 && c[1] >= b[1] - 0.05 && c[1] <= b[3] + 0.05;
  const wet = (fixtures || []).filter(x => x && x.b && /^(toilet|urinal|slop|bath)$/.test(x.t)).map(ctr).filter(c => !furnB.some(b => inB(c, b)));
  const out = {};
  for (const f of faces || []) { if (!f || !f.poly || f.area < 20 || f.area > 300 || (String(f.name || '').trim() && !/(カウンター|テーブル|デスク|ソファー?|ベンチ|ロッカー|キャビネット|ワゴン|チェア|机|椅子)$/.test(String(f.name).trim())) || f.hand) continue;
    if (wet.some(c => pip(c[0], c[1], f.poly))) continue;
    const d = desks.reduce((s, [c, n]) => s + (pip(c[0], c[1], f.poly) ? n : 0), 0), ch = seats.filter(c => pip(c[0], c[1], f.poly)).length;
    if (d >= 4 && ch >= 4) out[f.i] = '事務所'; }
  return out;
}
