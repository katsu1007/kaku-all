/* 確認の流れ（採用フロー）— 読み取りの判定を「確定／類似／要確認」の3状態にそろえ、
 * 人の判断（採用・却下・種類の決定）を drawing.review に記録するための純粋関数群。
 * 設計：むぎ側の設計メモ（ADOPTION_DESIGN）（かつの決め 2026-11-28：
 * 確定の初期状態＝器具は自動採用・区画は1タップ、読み直しの引き継ぎ＝器具だけ指紋の
 * 完全一致、同じ署名のまとめ判断＝可・反対証拠は常時表示）。
 *
 * このモジュールは案件・画面を知らない。材料（辞書の表示判定・typefix・部屋判定・
 * 縮尺の検証状態）は project.js が ctx として渡し、ここは状態の写し・キューの並び・
 * 指紋の引き継ぎだけを行う。判断が無い時は、呼び出し側の数字が従来と1つも変わらない
 * ことが前提（判断ゼロ不変は project.js 側の作りとテストで守る）。 */

/* 3状態の表示名 */
export const RV_LABEL = { confirmed: '確定', near: '類似', check: '要確認' };
/* 状態の並び順（悪い方から）。キューと束ねの見出しで使う */
export const RV_ORDER = { check: 0, near: 1, confirmed: 2 };

/* 辞書のカテゴリ → 器具の種類（「種類を変える」の候補の先頭に出すためだけの対応。
 * 対応が無いカテゴリは候補に出ないだけで、全種類の一覧から選べる） */
export const CATEGORY_TYPE = {
  '洋式大便器': 'toilet', '和式便器': 'toilet', '小便器': 'urinal',
  '洗面器': 'counter', '手洗い': 'sink', '流し・SK': 'sink', '流し台': 'sink',
  '浴槽': 'bath', 'キッチン・洗濯設備': 'kitchen', '掃除流し': 'slop',
};

/* ---------- 状態の写し（§1.1） ---------- */

/* 器具1件の状態。材料 e:
 * { edited, mine, shape: 'jbowl'|'promote'|null, verdict: 'hit'|'near'|'unknown',
 *   shapeBased, tankBand, urinalShape, basinShape, context,
 *   tfShown: 表示種別を変えたか, tfConfirm: 種類は元のまま＋要確認の印か }
 * 人が直した物（edited）と自分の辞書（mine）は人の判断済みとして null（キューに出さない） */
export function fixtureState(e) {
  if (!e) return 'check';
  if (e.edited || e.mine) return null;
  let st;
  if (e.shape === 'jbowl' || e.shape === 'promote') st = 'confirmed';       // 形の裏付け（和式の鉢・昇格の二重キー）
  else if (e.tfShown) st = e.verdict === 'unknown' ? 'check' : 'near';      // 表示種別を変えた物は類似、辞書不明＋ルールだけは要確認
  else if (e.verdict === 'hit') st = (e.shapeBased || e.tankBand || e.urinalShape || e.basinShape || e.context) ? 'confirmed' : 'near';
  else if (e.verdict === 'near') st = 'near';
  else st = 'check';                                                        // 辞書が不明
  if (e.tfConfirm && st === 'confirmed') st = 'near';                       // 「要確認」の印が付いた物は確定にしない
  return st;
}

/* 区画1件の状態。材料 f: { judge: 'room'|'hold'|'out'|'unknown', why: [...] }
 * 部屋でない（out）は null（キューに出さない） */
export function faceState(f) {
  if (!f) return 'check';
  if (f.judge === 'room') {
    const why = f.why || [];
    return why.some(w => w === '名前' || w === '器具' || w === 'ドア') ? 'confirmed' : 'near';
  }
  if (f.judge === 'hold') return 'near';
  if (f.judge === 'unknown') return 'check';
  return null;
}

/* ---------- 判断の記録（§3.1） ---------- */

export function emptyReview() { return { fx: {}, furn: {}, faces: {}, zones: {} }; }
const sec = (review, name) => (review && review[name]) || {};
export function fxDecision(review, k) { return sec(review, 'fx')[k] || null; }
export function furnDecision(review, j) { return sec(review, 'furn')[j] || null; }
export function faceDecision(review, i) { return sec(review, 'faces')[String(i)] || null; }

/* 判断を書いた新しい review を返す（元の物は書き換えない） */
export function withFxDecision(review, k, rec) {
  const r = { ...emptyReview(), ...(review || {}) };
  const fx = { ...sec(r, 'fx') };
  if (rec) fx[k] = rec; else delete fx[k];
  return { ...r, fx };
}
export function withFurnDecision(review, j, rec) {
  const r = { ...emptyReview(), ...(review || {}) };
  const furn = { ...sec(r, 'furn') };
  if (rec) furn[j] = rec; else delete furn[j];
  return { ...r, furn };
}
export function withFaceDecision(review, i, rec) {
  const r = { ...emptyReview(), ...(review || {}) };
  const faces = { ...sec(r, 'faces') };
  if (rec) faces[String(i)] = rec; else delete faces[String(i)];
  return { ...r, faces };
}

/* 器具を配列から抜いた時に、判断の番号を詰め直す（判断は器具の並びの番号で持つので、
 * 抜いた所より後ろの判断が隣の器具にずれないようにする）。removed: 抜いた番号の集合。
 * 抜いた器具そのものの判断は消す */
export function shiftFxDecisions(review, removed) {
  if (!review || !review.fx || !removed || !removed.size) return review;
  const gone = [...removed].sort((a, b) => a - b);
  const fx = {};
  Object.entries(review.fx).forEach(([k, rec]) => {
    const i = +k; if (removed.has(i)) return;
    let n = 0; for (const g of gone) { if (g < i) n++; else break; }
    fx[i - n] = rec;
  });
  return { ...review, fx };
}

/* 却下された器具の番号の集合（数・部屋判定・縮尺の標本から外す時に使う） */
export function rejectedFxKeys(review) {
  const out = new Set();
  Object.entries(sec(review, 'fx')).forEach(([k, rec]) => { if (rec && rec.d === 'reject') out.add(+k); });
  return out;
}
/* 採用で決まった種類（無ければ null） */
export function adoptedFxType(review, k) {
  const rec = fxDecision(review, k);
  return rec && rec.d === 'adopt' ? (rec.t || null) : null;
}

/* ---------- 指紋と引き継ぎ（§3.2・決め2=A） ---------- */

/* 器具の指紋：外形（mmに丸め）＋元の種類＋出どころ。完全一致だけが引き継ぎの条件 */
export function fxFingerprint(x) {
  if (!x || !x.b || x.b.length < 4) return null;
  /* 新しい読み取り（試し）で表・表題欄の中の器具は種類を 'other' にして元を r2 に持つので、元の種類で取る */
  return [...x.b.map(v => Math.round(v * 1000)), x.r2 || x.t || '', x.src || ''].join('|');
}
/* 家具側の候補の指紋：外形＋辞書の1位カテゴリ */
export function furnFingerprint(c, category) {
  if (!c || !c.b || c.b.length < 4) return null;
  return [...c.b.map(v => Math.round(v * 1000)), category || ''].join('|');
}

/* 読み直しの引き継ぎ。古い判断（oldReview・材料は oldFx/oldFurnVerdicts）から、
 * 新しい読み取り（newFx / newFurnVerdicts）に指紋が完全一致した物だけを移す。
 * 同じ指紋がどちらかで2件以上ある時は、どれのことか決められないので引き継がない。
 * oldFurnVerdicts / newFurnVerdicts: [{ j, b, category }]（symList の家具側の材料）
 * 戻り値: { fx: {k: rec}, furn: {j: rec}, adoptFurn: [{ j, t, b }] }
 *   家具側の「採用」は、新しい器具として足す指示（adoptFurn）で返す。ただし新しい
 *   読み取りで既に器具として拾われていたら（昇格など）、器具側の判断として移す */
export function carryFixtureDecisions(oldReview, oldFx, oldFurnVerdicts, newFx, newFurnVerdicts) {
  const out = { fx: {}, furn: {}, adoptFurn: [] };
  if (!oldReview) return out;
  const group = (items, fpOf) => {
    const m = new Map();
    items.forEach((it, idx) => { const fp = fpOf(it, idx); if (!fp) return; if (!m.has(fp)) m.set(fp, []); m.get(fp).push(idx); });
    return m;
  };
  /* 器具側 */
  const oldFxByFp = group(oldFx || [], (x, k) => fxFingerprint(x));
  const newFxByFp = group(newFx || [], x => fxFingerprint(x));
  Object.entries(sec(oldReview, 'fx')).forEach(([k, rec]) => {
    if (!rec) return;
    const x = (oldFx || [])[+k]; if (!x) return;
    const fp = rec.fp || fxFingerprint(x); if (!fp) return;
    const olds = oldFxByFp.get(fp) || [];
    const news = newFxByFp.get(fp) || [];
    if (olds.length !== 1 || news.length !== 1) return;   // 複数候補は引き継がない
    out.fx[news[0]] = { ...rec };
  });
  /* 家具側（判断のキーはクラスタ番号 j で、材料の配列の添字とは限らない） */
  const oldFurnByFp = group(oldFurnVerdicts || [], v => furnFingerprint(v, v.category));
  const newFurnByFp = group(newFurnVerdicts || [], v => furnFingerprint(v, v.category));
  Object.entries(sec(oldReview, 'furn')).forEach(([j, rec]) => {
    if (!rec) return;
    const v = (oldFurnVerdicts || []).find(q => q.j === +j); if (!v) return;
    const fp = rec.fp || furnFingerprint(v, v.category); if (!fp) return;
    const olds = oldFurnByFp.get(fp) || [];
    const news = newFurnByFp.get(fp) || [];
    if (olds.length !== 1 || news.length !== 1) return;
    const nv = (newFurnVerdicts || [])[news[0]];
    if (rec.d === 'adopt') {
      /* 新しい読み取りで同じ外形の器具が既にあれば、器具側の判断として移す */
      const bb = nv.b.map(n => Math.round(n * 1000)).join(',');
      const sameFx = (newFx || []).findIndex(x => x && x.b && x.b.map(n => Math.round(n * 1000)).join(',') === bb);
      if (sameFx >= 0 && !out.fx[sameFx]) out.fx[sameFx] = { d: 'adopt', t: rec.t, at: rec.at };
      else { out.adoptFurn.push({ j: nv.j, t: rec.t, b: nv.b }); out.furn[nv.j] = { ...rec }; }
    } else {
      out.furn[nv.j] = { ...rec };
    }
  });
  return out;
}

/* ---------- 過去の判定（チェックパック）との照合 ---------- */

/* 家具側の過去判定の照合キー：外形（mmに丸め）だけ。辞書のカテゴリは「判定そのもの」
 * で、辞書が育つと変わってしまう（例：三井屋 U5〜U7 は判定当時「小便器」、今は水栓の
 * 特徴で「洗面器」と読まれる）ため、指紋（furnFingerprint）とは別に、物そのものを
 * 指すキーとして外形だけを使う。一致の安全は「両側とも一意」の条件で守る */
export function pastFurnKey(c) {
  if (!c || !c.b || c.b.length < 4) return null;
  return c.b.map(v => Math.round(v * 1000)).join('|');
}

/* 過去の判定（js/pastverdicts.js の一覧）と、今の読み取りの未判断の項目を照合する。
 * pastList: [{ kind: 'fx'|'furn', fp, d: 'adopt'|'reject', t?, ref }]
 *   fx の fp は fxFingerprint、furn の fp は pastFurnKey で作った物。
 * fxItems: [{ k, fp }]、furnItems: [{ j, key, b, category }]
 * 完全一致＋両側とも一意の時だけ決着させる。過去側で同じ指紋に違う判断が
 * 2つある物、今の読み取りで同じ指紋が2件ある物は、どれのことか決められないので
 * 自動にしない（読み直しの引き継ぎと同じ安全側の規律）。
 * 戻り値: { fx: {k: {d, t, ref}}, furn: {j: {d, ref}}, adoptFurn: [{j, t, b, ref, category}] } */
export function matchPastVerdicts(pastList, fxItems, furnItems) {
  const out = { fx: {}, furn: {}, adoptFurn: [] };
  const pastBy = (kind) => {
    const m = new Map();
    (pastList || []).filter(p => p && p.kind === kind && p.fp).forEach(p => {
      if (!m.has(p.fp)) { m.set(p.fp, p); return; }
      const q = m.get(p.fp);
      if (q && (q.d !== p.d || (q.t || null) !== (p.t || null))) m.set(p.fp, null);   // 判断が割れている指紋は使わない
    });
    return m;
  };
  const uniq = (items, keyOf) => {
    const m = new Map();
    (items || []).forEach(it => { const fp = keyOf(it); if (!fp) return; if (!m.has(fp)) m.set(fp, []); m.get(fp).push(it); });
    return m;
  };
  const pastFx = pastBy('fx'), pastFurn = pastBy('furn');
  const curFx = uniq(fxItems, it => it.fp), curFurn = uniq(furnItems, it => it.key);
  for (const [fp, p] of pastFx) {
    if (!p) continue;
    const cur = curFx.get(fp) || [];
    if (cur.length !== 1) continue;
    out.fx[cur[0].k] = { d: p.d, t: p.t || null, ref: p.ref || null };
  }
  for (const [fp, p] of pastFurn) {
    if (!p) continue;
    const cur = curFurn.get(fp) || [];
    if (cur.length !== 1) continue;
    const it = cur[0];
    if (p.d === 'adopt') out.adoptFurn.push({ j: it.j, t: p.t, b: it.b, ref: p.ref || null, category: it.category || null });
    else out.furn[it.j] = { d: 'reject', ref: p.ref || null };
  }
  return out;
}

/* ---------- 種類を変える候補（§2.2） ---------- */

/* 候補の並び：辞書の1位・2位の種類 → 接戦の時は洗面器・手洗い → 残りの全種類。
 * allTypes は呼び出し側（FIX_NAMES のキー）から渡す。'器具ではない' は却下として
 * 呼び出し側が別に置くので、ここには入れない */
export function typeCandidates(e, allTypes) {
  const out = [];
  const push = t => { if (t && !out.includes(t)) out.push(t); };
  if (e) {
    push(CATEGORY_TYPE[e.category]);
    push(CATEGORY_TYPE[e.second]);
    if (typeof e.score === 'number' && typeof e.secondScore === 'number' && e.secondScore > 0 && e.score - e.secondScore < 0.05) {
      push('counter'); push('sink');
    }
  }
  (allTypes || []).forEach(push);
  return out;
}

/* ---------- キューの組み立て（§2.1・§2.3） ---------- */

const r2 = v => (typeof v === 'number' && v > 0) ? Math.round(v * 100) / 100 : null;

/* 器具の「根拠」と「反対証拠」の文。材料は symList の表示判定＋typefix */
function fxReason(e, fixNames) {
  const nm = t => fixNames[t] || t;
  const parts = [];
  if (e.shape === 'jbowl') parts.push('和式の鉢の形で検出');
  else if (e.shape === 'promote') parts.push('形の判定が単独で確定し、便所・湯沸室の中にあります');
  else if (e.verdict === 'hit') parts.push(`辞書は「${e.category}」${e.score ? ` ${r2(e.score)}` : ''}で検出`);
  else if (e.verdict === 'near') parts.push(`辞書は「${e.category}」${e.score ? ` ${r2(e.score)}` : ''}で類似`);
  else parts.push('辞書では分かりませんでした');
  if (e.capped) parts.push('寸法だけで当てた物です');
  if (e.tfShown && e.shown && e.shown !== e.t) parts.push(`表示は${nm(e.shown)}に直しています${e.tfReason ? `（${e.tfReason}）` : ''}`);
  if (e.tfConfirm) parts.push(e.tfRule === 'basin-kind' && e.tfReason ? e.tfReason : '種類に「要確認」の印が付いています');
  return parts.join('。');
}
function fxCounter(e) {
  const parts = [];
  if (e.second) parts.push(`2位は「${e.second}」${e.secondScore ? ` ${r2(e.secondScore)}` : ''}`);
  if (typeof e.score === 'number' && typeof e.secondScore === 'number' && e.secondScore > 0 && e.score - e.secondScore < 0.05) parts.push('1位と2位が接戦です');
  if (e.sizeVeto) parts.push(`大きさが合わない印（${e.sizeVeto}）が付いています`);
  if (e.tfShown && e.category && CATEGORY_TYPE[e.category] && e.shown && CATEGORY_TYPE[e.category] !== e.shown) parts.push(`辞書の種類と表示の種類が食い違っています`);
  return parts.join('。');
}

/* 区画の「根拠」の文 */
function faceReason(f) {
  const why = (f.why || []).join('・');
  if (f.judge === 'room') return f.supp ? `補足区画：部屋らしい（${why || '根拠なし'}）` : `部屋らしい（${why || '根拠なし'}）`;
  if (f.judge === 'hold') return `保留（${why || '根拠なし'}）`;
  if (f.judge === 'unknown') return (f.why || []).includes('ラベル帯') ? '表のラベル帯かもしれません' : '部屋かどうか根拠がありません';
  return '';
}

/* ctx:
 * { fixtures: [{ k, b, t, shown, countable, ...fixtureState の材料, decision }],
 *   furn:     [{ j, b, category, score, second, secondScore, sizeVeto, decision }],
 *   faces:    [{ i, supp, judge, why, area, name, decision, off, inRoom }],
 *   fixNames: { type: 表示名 }, countableTypes: [明細に効く種類] }
 * 戻り値: { rows, remaining, done, tiers: { money, later }, counts: { fx, furn, face } }
 *   rows: [{ type:'item', item } | { type:'group', ... }]（並び順どおり）
 *   item: { kind, key, state, title, reason, counter, b, area, sig, decision, money }
 *   remaining: 未判断の件数（行数ではなく件数。束ねの中身も数える）
 *   done: 判断済みの一覧（取り消しのために出す） */
export function buildReviewQueue(ctx) {
  const fixNames = (ctx && ctx.fixNames) || {};
  const countable = new Set((ctx && ctx.countableTypes) || []);
  const items = [];
  const done = [];
  /* 器具 */
  for (const e of (ctx && ctx.fixtures) || []) {
    const st = fixtureState(e);
    if (e.decision) { done.push({ kind: 'fx', key: e.k, state: st, decision: e.decision, title: `器具 ${fixNames[e.decision.t || e.shown || e.t] || e.shown || e.t || ''}` }); continue; }
    if (!st) continue;
    if (st === 'confirmed') continue;   // 確定の器具は自動採用（決め1=B）。キューには出ない
    items.push({
      kind: 'fx', key: e.k, state: st, b: e.b || null, money: true,
      title: `器具 ${fixNames[e.shown || e.t] || e.shown || e.t || '不明'}`,
      reason: fxReason(e, fixNames), counter: fxCounter(e),
      countable: countable.has(e.shown || e.t),
      ask: e.tfRule === 'basin-kind' ? [['counter', '洗面台'], ['sink', '手洗器']] : null,   /* 洗面台か手洗器か、その場で選ぶ */
      sig: ['fx', st, e.shown || e.t || '', e.category || '', r2(e.score) || '', e.second || '', r2(e.secondScore) || '', e.sizeVeto || '', e.tfRule || '', e.capped ? 'cap' : ''].join('|'),
    });
  }
  /* 家具側の候補（辞書が衛生器具に当たった物だけが材料として渡ってくる） */
  for (const e of (ctx && ctx.furn) || []) {
    /* 疎な小記号の候補（js/sparsecand.js）は「要確認」止まり：状態も要確認にし、
     * 根拠は「閉じた輪郭と寸法だけ」と正直に書く（辞書の形判定はしていない） */
    const st = e.state === 'check' ? 'check' : 'near';
    if (e.decision) { done.push({ kind: 'furn', key: e.j, state: st, decision: e.decision, title: `家具の候補 ${e.category || ''}` }); continue; }
    items.push({
      kind: 'furn', key: e.j, state: st, b: e.b || null, money: true,
      title: `家具の中の候補 ${e.category || ''}`,
      reason: e.sparse ? '閉じた輪郭と寸法の帯だけで拾った候補です（辞書の形判定はしていません）' : fxReason({ verdict: 'near', ...e }, fixNames),
      counter: e.sparse ? '' : fxCounter(e),
      countable: countable.has(CATEGORY_TYPE[e.category]),
      sig: ['furn', st, e.category || '', r2(e.score) || '', e.second || '', r2(e.secondScore) || '', e.sizeVeto || '', e.sparse ? 'sparse' : ''].join('|'),
    });
  }
  /* 区画 */
  for (const f of (ctx && ctx.faces) || []) {
    if (f.decision) { done.push({ kind: 'face', key: f.i, state: faceState(f), decision: f.decision, title: f.name || `区画 ${f.i}` }); continue; }
    if (f.off || f.inRoom) continue;
    if (f.supp && f.judge !== 'room' && f.judge !== 'hold') continue;   // 補足は部屋らしい物だけ（不明な断片は数えない）
    const st = faceState(f);
    if (!st) continue;
    if (!f.supp && st === 'confirmed') continue;   // 確定の区画は今までどおりタップで部屋にする（キューに出さない）
    items.push({
      kind: 'face', key: f.i, state: st, b: f.b || null, area: f.area || 0, supp: !!f.supp, money: false,
      title: f.name || (f.supp ? `補足区画 ${f.i}` : `区画 ${f.i}`),
      reason: faceReason(f), counter: (f.why || []).includes('ラベル帯') ? '表の一部かもしれません' : '',
      sig: ['face', st, f.supp ? 'supp' : 'eng', f.judge || '', (f.why || []).join('+')].join('|'),
    });
  }
  /* 並び：器具（要確認→類似、明細に効く物から）→ 区画（要確認→類似→確定、広い物から） */
  /* 器具と家具側の候補は番号の体系が違うので、混ぜて並べると同じ署名の束ねが
   * 途中で切れる。状態の中で、器具を先に・候補を後に分けて並べる */
  const fxItems = items.filter(i => i.kind !== 'face')
    .sort((a, b) => (RV_ORDER[a.state] - RV_ORDER[b.state]) || ((a.kind === 'furn') - (b.kind === 'furn')) || (Number(b.countable) - Number(a.countable)) || (a.key - b.key));
  const faceItems = items.filter(i => i.kind === 'face')
    .sort((a, b) => (RV_ORDER[a.state] - RV_ORDER[b.state]) || ((b.area || 0) - (a.area || 0)));
  const ordered = [...fxItems, ...faceItems];
  /* 同じ署名の束ね（2件以上・隣り合った物だけ） */
  const rows = [];
  for (const it of ordered) {
    const last = rows[rows.length - 1];
    if (last && last.type === 'group' && last.sig === it.sig) { last.items.push(it); continue; }
    if (last && last.type === 'item' && last.item.sig === it.sig) { rows[rows.length - 1] = { type: 'group', sig: it.sig, kind: it.kind, state: it.state, title: it.title, reason: it.reason, counter: it.counter, items: [last.item, it] }; continue; }
    rows.push({ type: 'item', item: it });
  }
  return {
    rows,
    remaining: ordered.length,
    done,
    /* 金額への効き方での内訳（未判断の件数）：money は器具・家具側の候補
     * （採用・却下が明細の数を動かす）、later は区画（部屋にしない限り
     * 見積は動かないので後回しにできる）。並びは元々お金の効く順なので、
     * これは表示のグループ分けと件数の併記にだけ使う */
    tiers: { money: fxItems.length, later: faceItems.length },
    counts: {
      fx: fxItems.filter(i => i.kind === 'fx').length,
      furn: fxItems.filter(i => i.kind === 'furn').length,
      face: faceItems.length,
    },
  };
}
