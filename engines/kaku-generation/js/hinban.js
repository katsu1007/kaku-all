/* 品番（メーカー品番・色）の通り道。
 * 単価マスターの品目が品番を持ち、部屋の仕上げを選んで明細の行が作られる時に行の code へ写り、
 * 3Dでは行の品番（無ければマスターの品番）を出す。ここは画面に触らない純粋な関数だけ。
 * 品番は利用者が入れた物だけを使う。実在メーカーの品番らしい文字列を勝手に作ることはしない。
 * 品番は1品目に複数持てる（同じ材料でも色・柄で品番が違うため）。保存の形は、文字列
 * （1つだけの時の昔の形）でも配列でもよく、読む時に normCodes で配列にそろえる。
 * 昔のデータ（codeOverrides の文字列・品目の code）は、そのまま1件の品番として読める。 */

/* 品番・色の欄を出せる材料の区分（calc.js の hasCode と同じ決まり：仕上げ材だけ） */
export const CODE_CATS = ['floor', 'wall', 'ceil', 'trim'];

/* 品番の保存値を配列にそろえる：文字列は1件、配列はその中身。前後の空白を取り、空と重なりは落とす */
export const normCodes = v => {
  const arr = Array.isArray(v) ? v : (v == null ? [] : [v]);
  const out = [];
  arr.forEach(x => { const s = String(x == null ? '' : x).trim(); if (s && !out.includes(s)) out.push(s); });
  return out;
};

/* マスター項目の品番の一覧（項目の codes と、昔ながらの code の両方を見る） */
export const codesOfItem = it => {
  if (!it) return [];
  const out = normCodes(it.codes);
  normCodes(it.code).forEach(c => { if (!out.includes(c)) out.push(c); });
  return out;
};

/* マスター項目の代表の品番（先頭。無ければ ''） */
export const codeOfItem = it => codesOfItem(it)[0] || '';

/* 明細の行に写してよい品番：材料で、品番の欄を出せる区分の品目だけ。それ以外は ''（写さない）。
 * chosen が渡されたら「仕上げを選ぶ場で選んだ品番」を使う（'' は「品番なし」を選んだ意味）。
 * 渡されなければマスターの先頭の品番（sw.81 までの動き） */
export const lineCodeFor = (it, chosen) => {
  if (!(it && it.kind === 'mat' && CODE_CATS.includes(it.cat))) return '';
  return chosen != null ? String(chosen).trim() : codeOfItem(it);
};

/* 行の品番が「選んだ品番」と同じか（applyFin が行を探す時の決まり）。
 * chosen が無い（undefined/null）時は品番を見ない＝今までの探し方 */
export const lineCodeIs = (line, chosen) => chosen == null || String((line && line.code) || '').trim() === String(chosen).trim();

/* 3Dに出す品番：行に入っている品番が優先、無ければマスター項目の品番。どちらも無ければ ''（＝品番未設定） */
export const finCode = (line, item) => String((line && line.code) || '').trim() || codeOfItem(item);
