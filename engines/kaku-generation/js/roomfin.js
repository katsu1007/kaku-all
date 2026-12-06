/* 部屋の仕上げを決める（②部屋で区画を選んで部屋にした直後や、部屋のカードから開く）。
 * 床・壁・天井・巾木ごとに 解体／下地／仕上げ を1つずつ選ぶと、③工事の行に入る。
 * 同じ品目の行が既にあればその行の部屋にこの部屋を足す（行を増やさない）。違う品目に変えた時は、前の行からこの部屋を外す。 */
import { masterItems } from './app.js';
import { uid } from './store.js';
import { lineCodeFor, lineCodeIs, codesOfItem, CODE_CATS } from './hinban.js';
import { modal, esc, yen, toast } from './ui.js';
import { loadPreset, savePreset, clearPreset, presetFinFor, mergeInitial, isEmptyFin } from './finpreset.js';

export const SLOTS = [
  { k: 'fD', part: '床', role: '解体', measure: 'floor', cats: ['demoF'] },
  { k: 'fB', part: '床', role: '下地', measure: 'floor', cats: ['fbase', 'insul'] },
  { k: 'fF', part: '床', role: '仕上げ', measure: 'floor', cats: ['floor'] },
  { k: 'wD', part: '壁', role: '解体', measure: 'wall', cats: ['demoW'] },
  { k: 'wD2', part: '壁', role: '下の層も解体', measure: 'wall', cats: ['demoW'], layer: 2 },
  { k: 'wL', part: '壁', role: '下地（軽量）', measure: 'wall', cats: ['work'], only: /^w-lgs[WP]$/ },
  { k: 'wB', part: '壁', role: '下地（ボード）', measure: 'wall', cats: ['board'] },
  { k: 'wF', part: '壁', role: '仕上げ', measure: 'wall', cats: ['wall'] },
  { k: 'cD', part: '天井', role: '解体', measure: 'ceil', cats: ['demoC'] },
  { k: 'cL', part: '天井', role: '下地（軽量）', measure: 'ceil', cats: ['work'], only: /^w-lgsC$/ },
  { k: 'cF', part: '天井', role: '仕上げ', measure: 'ceil', cats: ['ceil'] },
  /* 天井と壁の取り合い：廻り縁・天井見切り縁（部屋の周りの長さで数える。かつ「天井と壁の所に使う見切り材の項目がない」・2026-11-25） */
  { k: 'cM', part: '天井', role: '廻り縁・見切り縁', measure: 'perim', cats: ['trim', 'mikiri'], only: /^(t-m|k-ceil$)/ },
  { k: 'bF', part: '巾木', role: '', measure: 'base', cats: ['trim'], only: /^t-h/ }
];
/* 枠の行：「＋足す」で入れた行（extra）は枠に入れない（同じボードを2枚目として足した時に、枠を変えると消えないように） */
const inSlot = (l, s) => !l.extra && l.basis && l.basis.measure === s.measure && (s.only ? s.only.test(l.itemId || '') : s.cats.includes(l.cat)) && (l.layer || 1) === (s.layer || 1);
/* 枠で選べる品目 */
export const slotItems = (s, M) => M.filter(i => s.only ? s.only.test(i.id) : (i.measure === s.measure && s.cats.includes(i.cat)));
const hasRoom = (l, id) => l.basis.rooms === 'all' || (Array.isArray(l.basis.rooms) && l.basis.rooms.includes(id));

/* 今その部屋に入っている品目（枠ごと） */
export function currentFin(p, roomId) {
  const o = {};
  SLOTS.forEach(s => { const l = p.lines.find(l => inSlot(l, s) && hasRoom(l, roomId)); o[s.k] = l ? l.itemId || '' : ''; });
  return o;
}

/* 今その部屋に入っている品番（枠ごと。その枠で部屋が属している行の code） */
export function currentFinCodes(p, roomId) {
  const o = {};
  SLOTS.forEach(s => { const l = p.lines.find(l => inSlot(l, s) && hasRoom(l, roomId)); o[s.k] = l ? String(l.code || '').trim() : ''; });
  return o;
}

/* 品番を選べる枠か（仕上げ材の区分＝床・壁・天井・巾木の仕上げだけ。解体・下地は品番を持たない） */
export const codeSlot = s => s.cats.some(c => CODE_CATS.includes(c));

/* 1つの枠（slot）に品目を入れる・外す（rooms：部屋idの配列。want：品目id、空ならその枠から外す。
 * chosen：選んだ品番。渡した時は「同じ品目でも品番が違えば別の行」、渡さない時は今まで通り品目だけで行を探す） */
export function applySlot(p, rooms, k, want, chosen) {
  const s = SLOTS.find(x => x.k === k); if (!s) return;
  const all = p.rooms.map(r => r.id), M = masterItems();
  want = want || '';
  const match = l => l.itemId === want && lineCodeIs(l, chosen);
  p.lines.filter(l => inSlot(l, s)).forEach(l => {
    if (want && match(l)) return;
    if (l.basis.rooms === 'all') { if (rooms.some(id => all.includes(id))) l.basis.rooms = all.filter(id => !rooms.includes(id)); }
    else l.basis.rooms = l.basis.rooms.filter(id => !rooms.includes(id));
  });
  if (want) {
    let l = p.lines.find(l => inSlot(l, s) && match(l));
    if (l) { if (l.basis.rooms !== 'all') l.basis.rooms = [...new Set([...l.basis.rooms, ...rooms])]; }
    else {
      const it = M.find(i => i.id === want); if (!it) return;
      /* 品番は新しく作る行にだけ写す（今ある行の品番は触らない）。選んだ品番があればそれを、無ければマスターの先頭の品番 */
      const code = lineCodeFor(it, chosen);
      p.lines.push({ id: uid('l'), itemId: it.id, name: it.name, spec: [it.spec, s.layer > 1 ? '（下の層）' : ''].filter(Boolean).join(' '), unit: it.unit, kind: it.kind || 'mat', price: it.price || '', cost: '', loss: '', sheet: it.sheet || 0, cat: it.cat, qty: '', basis: { measure: s.measure, rooms: [...rooms] }, ...(code ? { code } : {}), ...(s.layer > 1 ? { layer: s.layer } : {}) });
    }
  }
  /* 部屋が1つも無くなった枠の行は消す（この画面で作った・部屋を外しただけの行） */
  p.lines = p.lines.filter(l => !(inSlot(l, s) && Array.isArray(l.basis.rooms) && !l.basis.rooms.length));
}

/* 選んだ品目を入れる（rooms：部屋idの配列。fin：枠ごとの品目id、空ならその枠は外す） */
export function applyFin(p, rooms, fin, codes) { SLOTS.forEach(s => applySlot(p, rooms, s.k, fin[s.k] || '', codes ? codes[s.k] : undefined)); }

/* 枠の外の品目（「＋項目を追加」で入れた物）：部屋の面積・長さで数える行に部屋を足す・外す */
export const inAnySlot = l => SLOTS.some(s => inSlot(l, s));
export function addRoomsToItem(p, rooms, itemId, measure) {
  const it0 = masterItems().find(i => i.id === itemId); if (!it0) return null;
  const it = measure ? { ...it0, measure } : it0; if (!it.measure || it.measure === 'manual') return null;   // measure：品目の数え方を変える時（その他＝部屋の数 'count'）
  let l = p.lines.find(l => l.itemId === itemId && l.basis && l.basis.measure === it.measure && l.extra && !l.layer);
  if (l) { if (l.basis.rooms !== 'all') l.basis.rooms = [...new Set([...l.basis.rooms, ...rooms])]; }
  else { l = { id: uid('l'), itemId: it.id, name: it.name, spec: it.spec || '', unit: it.unit, kind: it.kind || 'mat', price: it.price || '', cost: '', loss: '', sheet: it.sheet || 0, cat: it.cat, qty: '', basis: { measure: it.measure, rooms: [...rooms] }, extra: true }; p.lines.push(l); }
  return l;
}
export function removeRoomsFromLine(p, rooms, lineId) {
  const l = p.lines.find(x => x.id === lineId); if (!l || !l.basis) return;
  const all = p.rooms.map(r => r.id);
  if (l.basis.rooms === 'all') l.basis.rooms = all.filter(id => !rooms.includes(id)); else l.basis.rooms = l.basis.rooms.filter(id => !rooms.includes(id));
  if (Array.isArray(l.basis.rooms) && !l.basis.rooms.length) p.lines = p.lines.filter(x => x !== l);
}

let lastFin = null, lastCodes = null;
export function openRoomFin(p, rooms, { title, onDone, usePreset } = {}) {
  const M = masterItems();
  /* 自社の標準の仕上げ（プリセット）：新しい部屋の時だけ、空の枠の初期値として入れる。今入っている物は上書きしない */
  const preset = loadPreset(), pFin = presetFinFor(preset, M);
  let first = currentFin(p, rooms[0]);
  let fromPreset = false;
  if (usePreset && pFin) { const before = first; first = mergeInitial(first, pFin); fromPreset = SLOTS.some(s => first[s.k] && !before[s.k]); }
  const opts = s => slotItems(s, M);
  const row = s => {
    const lab = `<label class="f">${s.role || '品目'}<select class="in" data-slot="${s.k}"><option value="">${/解体/.test(s.role) ? '解体しない' : 'なし'}</option>${opts(s).map(i => `<option value="${esc(i.id)}" ${first[s.k] === i.id ? 'selected' : ''}>${esc(i.name)}${i.spec ? ' ' + esc(i.spec) : ''}（${yen(i.price)}/${esc(i.unit)}）</option>`).join('')}</select></label>`;
    /* 仕上げの枠には品番の選択も出す（材料を選ぶと下に出る） */
    return codeSlot(s) ? `<div>${lab}<div data-codebox="${s.k}"></div></div>` : lab;
  };
  const parts = ['床', '壁', '天井', '巾木'];
  const names = rooms.map(id => (p.rooms.find(r => r.id === id) || {}).name).filter(Boolean);
  const m = modal({
    title: title || '部屋の仕上げを決める', wide: true,
    body: `<p class="small muted" style="margin-top:0">${esc(names.slice(0, 4).join('・'))}${names.length > 4 ? ` ほか${names.length - 4}部屋` : ''}。選んだ物は③工事に入り、数量は部屋の面積・長さから自動で出ます。仕上げの材料は、品番（色・柄）も選べます。</p>
      ${lastFin ? `<button class="btn sm" data-same style="margin-bottom:8px">前の部屋と同じにする</button>` : ''}
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">${pFin ? `<button class="btn sm" data-preset-use>標準の仕上げを入れる</button>` : ''}<button class="btn sm" data-preset-save>${preset ? 'この仕上げで標準を上書き' : 'この仕上げを標準にする'}</button>${preset ? `<button class="btn sm ghost danger" data-preset-clear>標準を消す</button>` : ''}</div>
      ${fromPreset ? `<p class="small muted" style="margin-top:0">自社の「標準の仕上げ」を入れてあります。そのまま変えられます。</p>` : ''}
      ${parts.map(pt => `<div style="margin-bottom:10px"><b>${pt}</b><div class="grid g3" style="margin-top:4px">${SLOTS.filter(s => s.part === pt).map(row).join('')}</div></div>`).join('')}`,
    foot: `<button class="btn" data-later>あとで決める</button><button class="btn primary" data-ok>決定</button>`
  });
  const get = () => { const o = {}; m.el.querySelectorAll('[data-slot]').forEach(e => { o[e.dataset.slot] = e.value; }); return o; };
  /* 品番の選択（枠ごと）：pick＝マスターに登録された品番から選んだ物、free＝この部屋だけの入力（入力があれば優先） */
  const curCodes = currentFinCodes(p, rooms[0]);
  const codeSel = {};
  const paintCode = k => {
    const box = m.el.querySelector(`[data-codebox="${k}"]`); if (!box) return;
    const sel = m.el.querySelector(`[data-slot="${k}"]`);
    const it = sel ? M.find(i => i.id === sel.value) : null;
    if (!it || !lineCodeFor(it, 'x')) { box.innerHTML = ''; return; }
    const reg = codesOfItem(it), cs = codeSel[k] || { pick: '', free: '' };
    box.innerHTML = `<div style="margin-top:2px">
      ${reg.length ? `<div class="row" style="gap:4px;flex-wrap:wrap">${reg.map(c => `<button type="button" class="btn sm ${!cs.free && cs.pick === c ? 'primary' : 'ghost'}" data-code-pick="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      <input class="in" data-code-free value="${esc(cs.free)}" placeholder="品番を入力（この部屋だけ）" aria-label="品番（この部屋だけ）" autocapitalize="characters" autocomplete="off" style="margin-top:4px;min-height:38px;font-size:13px">
      <div class="small muted" style="margin-top:2px">${reg.length ? '品番はボタンで選べます。下に入力すると、この部屋だけその品番になります（マスターには足しません）。' : 'この材料に品番は登録されていません。下に入力すると、この部屋だけその品番になります（マスターには足しません）。'}</div></div>`;
    const inp = box.querySelector('[data-code-free]');
    inp.oninput = () => { cs.free = inp.value; box.querySelectorAll('[data-code-pick]').forEach(b => { b.className = 'btn sm ghost'; }); };
    box.querySelectorAll('[data-code-pick]').forEach(b => { b.onclick = () => { cs.pick = b.dataset.codePick; cs.free = ''; paintCode(k); }; });
  };
  const setCodeSel = (k, codeStr) => {
    const sel = m.el.querySelector(`[data-slot="${k}"]`);
    const it = sel ? M.find(i => i.id === sel.value) : null;
    const reg = it ? codesOfItem(it) : [];
    let pick = '', free = '';
    const c = String(codeStr || '').trim();
    if (c) { if (reg.includes(c)) pick = c; else free = c; }
    else if (reg.length) pick = reg[0];
    codeSel[k] = { pick, free };
    paintCode(k);
  };
  const refreshCodes = fromLast => { SLOTS.filter(codeSlot).forEach(s => { const sel = m.el.querySelector(`[data-slot="${s.k}"]`); setCodeSel(s.k, fromLast && lastCodes ? (lastCodes[s.k] || '') : (sel && sel.value === first[s.k] ? curCodes[s.k] : '')); }); };
  SLOTS.filter(codeSlot).forEach(s => setCodeSel(s.k, curCodes[s.k]));
  m.el.querySelectorAll('[data-slot]').forEach(sel => sel.addEventListener('change', () => { const k = sel.dataset.slot; if (m.el.querySelector(`[data-codebox="${k}"]`)) setCodeSel(k, sel.value === first[k] ? curCodes[k] : ''); }));
  /* 品番を持てない品目（材料でない物）は品番を渡さない＝今まで通り品目だけで行を探す */
  const getCodes = () => { const o = {}; SLOTS.filter(codeSlot).forEach(s => { const sel = m.el.querySelector(`[data-slot="${s.k}"]`); const it = sel ? M.find(i => i.id === sel.value) : null; const cs = codeSel[s.k]; o[s.k] = it && lineCodeFor(it, 'x') ? (cs ? (String(cs.free || '').trim() || cs.pick || '') : '') : undefined; }); return o; };
  const same = m.el.querySelector('[data-same]');
  if (same) same.onclick = () => { m.el.querySelectorAll('[data-slot]').forEach(e => { e.value = lastFin[e.dataset.slot] || ''; }); refreshCodes(true); toast('前の部屋と同じにしました。決定で入ります'); };
  const pUse = m.el.querySelector('[data-preset-use]');
  if (pUse) pUse.onclick = () => { const f = presetFinFor(loadPreset(), M); if (!f) { toast('標準の仕上げがありません', { bad: true }); return; } m.el.querySelectorAll('[data-slot]').forEach(e => { e.value = f[e.dataset.slot] || ''; }); refreshCodes(false); toast('標準の仕上げを入れました。決定で入ります'); };
  const pSave = m.el.querySelector('[data-preset-save]');
  if (pSave) pSave.onclick = () => {
    const fin = get();
    if (isEmptyFin(fin)) { toast('何も選ばれていないので、標準にはできません', { bad: true }); return; }
    if (savePreset(fin)) { toast('標準の仕上げにしました。次に部屋を作る時から、最初から入ります'); pSave.textContent = 'この仕上げで標準を上書き'; }
    else toast('標準を保存できませんでした', { bad: true });
  };
  const pClear = m.el.querySelector('[data-preset-clear]');
  if (pClear) pClear.onclick = () => { clearPreset(); toast('標準の仕上げを消しました'); pClear.remove(); if (pUse) pUse.remove(); pSave.textContent = 'この仕上げを標準にする'; };
  m.el.querySelector('[data-later]').onclick = () => m.close();
  m.el.querySelector('[data-ok]').onclick = () => {
    const fin = get(), codes = getCodes(); lastFin = fin; lastCodes = codes; applyFin(p, rooms, fin, codes); m.el.remove();
    const n = Object.values(fin).filter(Boolean).length;
    toast(n ? `仕上げを ${n} つ決めました（③工事に入りました）` : '仕上げを外しました');
    onDone && onDone();
  };
}
