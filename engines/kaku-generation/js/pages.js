/* 単価マスター・設定・使い方・初めての案内・見本の案件 */
import { state, registerView, setTop, go, saveSettings, saveKV, masterItems, categories, newProject, applyTheme, reload, render, APP_VERSION, APP_DATE, opts, flush } from './app.js';
import { MEASURES, KINDS, DEFAULTS } from './calc.js';
import * as store from './store.js';
import * as sync from './sync.js';
import { BUILTIN_ITEMS } from './master-data.js';
import { loadPreset, clearPreset, describePreset } from './finpreset.js';
import { icon, esc, yen, toast, modal, ask, share, matchItem, $ } from './ui.js';
import { codesOfItem, normCodes } from './hinban.js';
import { EST_NOTE_DEFAULT } from './docs.js';

/* ---------- 単価マスター ---------- */
registerView('master', async el => {
  setTop('単価マスター');
  let cat = state.masterCat || 'all', q = '', onlyChanged = false;
  el.innerHTML = `
    <div class="lead">${icon('info')}<span>見積もりで「一覧から選ぶ」に出る品目と単価です。単価を変えると、<b>これから足す行</b>に使われます（今までの案件の金額は変わりません）。材料の単価は定価で入れて、仕入れは「設定」の掛け率で合わせます。材料に<b>品番</b>を入れておくと（色・柄違いで複数入れられます）、部屋の仕上げを選んだ時に明細の行へ写り、3Dでも品番が出ます。</span></div>
    <div class="row" style="margin-bottom:12px">
      <div class="unitwrap" style="flex:1;min-width:220px"><input class="in" id="mq" type="search" placeholder="品目で探す（例：HIVP 20、エルボ 50）" enterkeyhint="search"><span>${icon('search')}</span></div>
      <label class="row small muted" style="gap:6px"><input type="checkbox" id="mc" style="width:20px;height:20px">変えた単価だけ</label>
      <button class="btn primary" id="madd">${icon('plus')}品目を足す</button>
      <button class="btn" id="mexp">${icon('down')}CSVで書き出す</button>
      <label class="btn" style="cursor:pointer">${icon('up')}CSVで取り込む<input type="file" id="mimp" accept=".csv,text/csv" hidden></label>
    </div>
    <div class="catchips" id="mcat"></div>
    <div class="card" style="padding:6px 8px"><div class="tablewrap"><table class="list"><thead><tr><th>品目・規格</th><th class="hide-m">区分・数え方</th><th>単位</th><th class="r">単価（円）</th><th></th></tr></thead><tbody id="mbody"></tbody></table></div></div>`;
  /* 品番の保存：組み込み品目は codeOverrides（配列で持つ。読む時は文字列でもよい）、自分の品目は項目の codes と code（先頭）に持つ */
  const saveCodes = async (id, raw) => {
    const list = normCodes(raw);
    const cu = state.customItems.find(x => x.id === id);
    if (cu) { if (list.length) { cu.codes = list; cu.code = list[0]; } else { delete cu.codes; delete cu.code; } await saveKV('customItems', state.customItems); }
    else { if (list.length) state.codeOverrides[id] = list; else delete state.codeOverrides[id]; await saveKV('codeOverrides', state.codeOverrides); }
    toast(list.length ? '品番を覚えました' : '品番を消しました');
  };
  const gatherCodes = tr => [...tr.querySelectorAll('[data-code-at]')].map(x => x.value);
  const codeCell = i => {
    const cs = codesOfItem(i);
    const row = (c, ix) => `<span style="display:flex;gap:4px;align-items:center"><input class="in" data-code-at="${ix}" value="${esc(c)}" placeholder="品番・色" aria-label="品番・色" autocapitalize="characters" autocomplete="off" style="flex:1;min-width:0;min-height:36px;font-size:13px;border-color:var(--accent)"><button class="btn sm ghost" data-code-del="${ix}" title="この品番を消す" style="min-height:36px;padding:0 10px">×</button></span>`;
    return `<div data-codes style="margin-top:4px;display:grid;gap:4px;max-width:280px">${cs.map(row).join('')}<button class="btn sm ghost" data-code-add style="justify-self:start">＋ 品番を足す</button></div>`;
  };
  const draw = () => {
    $('#mcat').innerHTML = [['all', 'すべて'], ...categories()].map(([k, n]) => `<button data-c="${k}" class="${cat === k ? 'on' : ''}">${esc(n)}</button>`).join('');
    const qq = q.trim().toLowerCase();
    const list = masterItems().filter(i => (cat === 'all' || (i.custom ? 'custom' : i.cat) === cat) && (!onlyChanged || i.changed || i.custom) && matchItem(i, qq));
    $('#mbody').innerHTML = list.slice(0, 400).map(i => `<tr data-id="${esc(i.id)}">
      <td><b>${esc(i.name)}</b><div class="small muted">${esc(i.spec || '')}</div>${codeCell(i)}</td>
      <td class="hide-m small muted">${KINDS[i.kind] || ''}・${MEASURES[i.measure] ? MEASURES[i.measure].label : ''}</td>
      <td>${esc(i.unit)}</td>
      <td class="r"><input class="in num" style="width:120px;min-height:40px;${i.changed ? 'border-color:var(--accent)' : ''}" type="number" inputmode="numeric" data-price value="${esc(i.price)}"></td>
      <td class="r">${i.changed ? `<button class="btn sm ghost" data-reset title="最初の単価 ${yen((BUILTIN_ITEMS.find(b => b.id === i.id) || {}).price)} に戻す">戻す</button>` : ''}${i.custom ? `<button class="iconbtn" data-delc title="この品目を消す">${icon('trash')}</button>` : ''}</td></tr>`).join('') +
      (list.length > 400 ? `<tr><td colspan="5" class="muted small">ほか ${list.length - 400} 件。名前で探すと絞れます。</td></tr>` : '') +
      (!list.length ? `<tr><td colspan="5" class="empty">見つかりません</td></tr>` : '');
  };
  el.addEventListener('click', async e => {
    const c = e.target.closest('[data-c]'); if (c) { cat = state.masterCat = c.dataset.c; draw(); return; }
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const id = tr.dataset.id;
    if (e.target.closest('[data-code-add]')) {
      /* 空の品番欄を1つ足すだけ（保存は入力が変わった時にまとめて行う） */
      const box = tr.querySelector('[data-codes]'), n = box.querySelectorAll('[data-code-at]').length;
      const span = document.createElement('span');
      span.style.cssText = 'display:flex;gap:4px;align-items:center';
      span.innerHTML = `<input class="in" data-code-at="${n}" placeholder="品番・色" aria-label="品番・色" autocapitalize="characters" autocomplete="off" style="flex:1;min-width:0;min-height:36px;font-size:13px"><button class="btn sm ghost" data-code-del="${n}" title="この品番を消す" style="min-height:36px;padding:0 10px">×</button>`;
      box.insertBefore(span, box.querySelector('[data-code-add]'));
      span.querySelector('input').focus();
      return;
    }
    const cdel = e.target.closest('[data-code-del]');
    if (cdel) { cdel.closest('span').remove(); await saveCodes(id, gatherCodes(tr)); draw(); return; }
    if (e.target.closest('[data-reset]')) { delete state.priceOverrides[id]; await saveKV('priceOverrides', state.priceOverrides); draw(); toast('最初の単価に戻しました'); }
    if (e.target.closest('[data-delc]')) {
      if (!(await ask('品目を消しますか？', '自分で足した品目を消します。今までの案件の行は消えません。', { ok: '消す', danger: true }))) return;
      state.customItems = state.customItems.filter(x => x.id !== id); await saveKV('customItems', state.customItems); draw();
    }
  });
  el.addEventListener('change', async e => {
    if (e.target.matches('[data-code-at]')) {
      const tr = e.target.closest('tr'); if (!tr) return;
      await saveCodes(tr.dataset.id, gatherCodes(tr));
      draw();
      return;
    }
    if (!e.target.matches('[data-price]')) return;
    const id = e.target.closest('tr').dataset.id, v = e.target.value === '' ? 0 : Number(e.target.value);
    const cu = state.customItems.find(x => x.id === id);
    if (cu) { cu.price = v; await saveKV('customItems', state.customItems); }
    else {
      const b = BUILTIN_ITEMS.find(x => x.id === id);
      if (b && b.price === v) delete state.priceOverrides[id]; else state.priceOverrides[id] = v;
      await saveKV('priceOverrides', state.priceOverrides);
    }
    toast('単価を変えました'); draw();
  });
  $('#mq').oninput = e => { q = e.target.value; draw(); };
  $('#mc').onchange = e => { onlyChanged = e.target.checked; draw(); };
  $('#madd').onclick = () => addItemDialog(draw);
  $('#mexp').onclick = async () => {
    const qv = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const rows = [['id', '品目', '規格', '品番', '単位', '単価', '区分', '数え方'], ...masterItems().map(i => [i.id, i.name, i.spec, codesOfItem(i).join(' / '), i.unit, i.price, KINDS[i.kind] || '', MEASURES[i.measure] ? MEASURES[i.measure].label : ''])];
    await share(new Blob(['﻿' + rows.map(r => r.map(qv).join(',')).join('\r\n')], { type: 'text/csv' }), 'KAKU_単価マスター.csv');
  };
  $('#mimp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const n = await importMasterCsv(await f.text()); toast(`${n} 件の単価を取り込みました`); draw(); }
    catch (err) { toast(err.message, { bad: true }); }
    e.target.value = '';
  };
  draw();
});

function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
async function importMasterCsv(text) {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('CSVが空です。');
  const h = rows[0].map(x => x.trim());
  const ix = k => h.indexOf(k);
  if (ix('品目') < 0 || ix('単価') < 0) throw new Error('1行目に「品目」「単価」の見出しが必要です（書き出したCSVの形で）。');
  const kindOf = s => Object.keys(KINDS).find(k => KINDS[k] === s) || 'mat';
  const measOf = s => Object.keys(MEASURES).find(k => MEASURES[k].label === s) || 'manual';
  let n = 0, codeTouched = false;
  for (const r of rows.slice(1)) {
    const price = Number(String(r[ix('単価')] || '').replace(/[,¥円\s]/g, ''));
    if (!Number.isFinite(price)) continue;
    const id = ix('id') >= 0 ? (r[ix('id')] || '').trim() : '';
    /* 品番は複数あれば「 / 」区切りで入っている（書き出しの形）。空白つきの区切りでだけ分けるので、品番の中の「/」は壊さない */
    const codes = ix('品番') >= 0 ? normCodes(String(r[ix('品番')] || '').split(' / ')) : [];
    const b = id && BUILTIN_ITEMS.find(x => x.id === id);
    if (b) { if (b.price !== price) state.priceOverrides[id] = price; else delete state.priceOverrides[id]; if (codes.length) { state.codeOverrides[id] = codes.length === 1 ? codes[0] : codes; codeTouched = true; } n++; continue; }
    const cu = id && state.customItems.find(x => x.id === id);
    const item = { id: cu ? cu.id : store.uid('c'), cat: 'custom', name: (r[ix('品目')] || '').trim(), spec: ix('規格') >= 0 ? r[ix('規格')] || '' : '', unit: ix('単位') >= 0 ? r[ix('単位')] || '式' : '式', price, kind: ix('区分') >= 0 ? kindOf(r[ix('区分')]) : 'mat', measure: ix('数え方') >= 0 ? measOf(r[ix('数え方')]) : 'manual', sheet: 0, ...(codes.length ? { code: codes[0], codes } : {}) };
    if (!item.name) continue;
    if (cu) Object.assign(cu, item); else state.customItems.push(item);
    n++;
  }
  await saveKV('priceOverrides', state.priceOverrides);
  if (codeTouched) await saveKV('codeOverrides', state.codeOverrides);
  await saveKV('customItems', state.customItems);
  return n;
}

function addItemDialog(after) {
  const m = modal({
    title: '品目を足す',
    body: `<div class="grid g2">
      <label class="f">品目の名前<input class="in" id="n_name" placeholder="例：ダウンライト φ100"></label>
      <label class="f">規格<input class="in" id="n_spec" placeholder="例：厚み・サイズなど"></label>
      <label class="f">品番・色<input class="in" id="n_code" placeholder="例：SP-2801" autocapitalize="characters"></label>
      <label class="f">単位<input class="in" id="n_unit" value="個"></label>
      <label class="f">単価（円）<span class="hint">材料は定価（税抜）</span><input class="in num" id="n_price" type="number" inputmode="numeric"></label>
      <label class="f">区分<select class="in" id="n_kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="f">数え方<select class="in" id="n_meas">${Object.entries(MEASURES).map(([k, v]) => `<option value="${k}" ${k === 'manual' ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label></div>`,
    foot: `<button class="btn" data-close>やめる</button><button class="btn primary" id="n_ok">足す</button>`
  });
  $('#n_ok', m.el).onclick = async () => {
    const name = $('#n_name', m.el).value.trim();
    if (!name) { toast('品目の名前を入れてください', { bad: true }); return; }
    const code = $('#n_code', m.el).value.trim();
    state.customItems.push({ id: store.uid('c'), cat: 'custom', name, spec: $('#n_spec', m.el).value.trim(), ...(code ? { code, codes: [code] } : {}), unit: $('#n_unit', m.el).value.trim() || '式', price: Number($('#n_price', m.el).value) || 0, kind: $('#n_kind', m.el).value, measure: $('#n_meas', m.el).value, sheet: 0 });
    await saveKV('customItems', state.customItems);
    m.close(); after(); toast('品目を足しました');
  };
}

/* ---------- 設定 ---------- */
registerView('settings', async el => {
  setTop('設定');
  const s = state.settings, c = state.company;
  const presetRows = describePreset(loadPreset(), masterItems());
  const cf = (k, l, ph = '') => `<label class="f">${l}<input class="in" data-c="${k}" value="${esc(c[k] || '')}" placeholder="${esc(ph)}"></label>`;
  const sf = (k, l, unit, hint = '') => `<label class="f">${l}${hint ? `<span class="hint">${hint}</span>` : ''}<div class="unitwrap"><input class="in num" type="number" inputmode="decimal" step="any" data-s="${k}" value="${esc(s[k] ?? '')}" placeholder="${esc(DEFAULTS[k] ?? '')}"><span>${unit}</span></div></label>`;
  el.innerHTML = `
    <div class="grid" style="gap:14px">
    <div class="card"><h2>表示</h2><div class="sub">外で画面が見にくい時は「明るい」にしてください。</div>
      <div class="seg"><button data-theme-set="dark" class="${s.theme !== 'light' ? 'on' : ''}">${icon('moon').replace('<svg', '<svg style="width:16px;height:16px;vertical-align:-3px"')} 暗い</button><button data-theme-set="light" class="${s.theme === 'light' ? 'on' : ''}">${icon('sun').replace('<svg', '<svg style="width:16px;height:16px;vertical-align:-3px"')} 明るい</button></div></div>
    <div class="card"><h2>会社情報・振込先</h2><div class="sub">見積書・請求書に載ります。空欄の項目は載りません。</div>
      <div class="grid g2">${cf('name', '会社名')}${cf('person', 'あなたの名前（担当者）')}${cf('zip', '郵便番号')}${cf('address', '住所')}${cf('tel', '電話')}${cf('fax', 'FAX')}${cf('email', 'メール')}${cf('regNo', '適格請求書の登録番号', 'T1234567890123')}
      <label class="f" style="grid-column:1/-1">振込先<input class="in" data-c="bank" value="${esc(c.bank || '')}" placeholder="例：瀬戸信用金庫 ○○支店 普通 1234567 カ）○○"></label>
      <label class="f" style="grid-column:1/-1">請求書の一言<input class="in" data-c="payNote" value="${esc(c.payNote || '')}" placeholder="例：恐れ入りますが振込手数料はご負担ください。"></label>
      <div class="f" style="grid-column:1/-1"><label class="f" style="margin:0">ロゴ<span class="hint">見積書・請求書の会社名の上に載ります（PNG・JPEG）</span></label>
        <div class="logoset"><div class="lprev">${c.logo ? `<img src="${esc(c.logo)}" alt="ロゴ">` : 'ロゴなし'}</div>
        <label class="btn" style="cursor:pointer">${icon('up')}${c.logo ? '画像を変える' : '画像を選ぶ'}<input type="file" id="logoIn" accept="image/png,image/jpeg,image/webp" hidden></label>
        ${c.logo ? `<button class="btn ghost" id="logoOff">${icon('trash')}外す</button>` : ''}</div></div>
      <label class="f" style="grid-column:1/-1">見積書の注意書き<span class="hint">見積書のいちばん下に毎回載ります。空にすると標準の文に戻ります</span>
        <textarea class="in" data-c="estNote" rows="3" placeholder="${esc(EST_NOTE_DEFAULT)}">${esc(c.estNote || '')}</textarea></label>
      <label class="row" style="grid-column:1/-1;gap:8px;cursor:pointer"><input type="checkbox" id="estNoteOn" style="width:20px;height:20px" ${c.estNoteOff ? '' : 'checked'}>見積書に注意書きを載せる</label></div></div>
    <div class="card"><h2>計算の決まり</h2><div class="sub">空欄なら薄い字の数字を使います。変えると全部の案件の数量・金額が変わります。</div>
      <div class="grid g4">${sf('matRate', '材料の掛け率', '%', '定価の何%で仕入れるか')}${sf('laborRate', '手間の原価率', '%', '手間の単価の何%が原価か')}${sf('loss', '材料のロス率', '%')}${sf('taxRate', '消費税', '%')}
      ${sf('ceilH', '天井高の標準', 'm')}${sf('doorArea', 'ドア1か所の面積', '㎡')}${sf('doorW', 'ドアの幅', 'm', '巾木から引く')}${sf('winArea', '窓1か所の面積', '㎡', '寸法を入れない時')}
      ${sf('overheadPct', '新しい案件の諸経費', '%')}${sf('profitPct', '新しい案件の利益', '%')}</div></div>
    <div class="card"><h2>標準の仕上げ</h2><div class="sub">部屋を作った時に、最初から入れておく自社の標準の仕上げです。部屋の仕上げを決める画面で「この仕上げを標準にする」を押すと覚えます。覚えていない時は、今まで通り空から決めます。既にある部屋の仕上げは変わりません。</div>
      ${presetRows.length ? `<p class="small" style="margin:0 0 8px">${presetRows.map(r => `${esc(r.label)}：${esc(r.name)}`).join('<br>')}</p><div class="row"><button class="btn" id="finPresetClear">標準を消す</button></div>` : '<p class="small muted" style="margin-bottom:0">まだ保存されていません。</p>'}</div>
    <div class="card"><h2>バックアップ</h2><div class="sub">案件・単価・設定をまとめて1つのファイルにします。機種変更の時や、念のため週に1回くらい書き出してください。${s.lastBackup ? `前回：${new Date(s.lastBackup).toLocaleDateString('ja-JP')}` : 'まだ書き出していません。'}</div>
      <div class="row"><button class="btn primary" id="bexp">${icon('down')}バックアップを書き出す</button>
      <label class="btn" style="cursor:pointer">${icon('up')}バックアップから戻す<input type="file" id="bimp" accept=".json,application/json" hidden></label></div>
      <p class="small muted" style="margin-bottom:0">前のKAKUで書き出したバックアップも読み込めます。保存の状態：${state.persisted ? '<span class="pill ok">端末に消されにくい保存</span>' : '<span class="pill warn" style="white-space:normal">ブラウザが容量不足の時に消すことがあります。バックアップを取ってください</span>'}</p></div>
    <div class="card" id="syncCard"><h2>保存先フォルダ（会社の OneDrive・Googleドライブなど）</h2>${syncCardHtml()}</div>
    <div class="card"><h2>そのほか</h2>
      <div class="row"><button class="btn" id="intro">${icon('help')}最初の案内をもう一度見る</button><button class="btn" id="sample">${icon('spark')}見本の案件を入れる</button><a class="btn" href="./old/index.html">${icon('layers')}前のKAKUを開く</a><button class="btn" id="reold">${icon('up')}前のKAKUの案件を取り込み直す</button></div>
      <p class="small muted">前のKAKU（図面・照明・3D）で作ったり直したりした案件を、こちらに取り込みます。前のKAKUから来た案件は上書きされます。</p>
      <p class="small muted" style="margin-bottom:0" data-build>KAKU ${APP_VERSION}（${APP_DATE}）</p></div>
    </div>`;
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-theme-set]');
    if (t) { s.theme = t.dataset.themeSet; applyTheme(); saveSettings(); render(); }
  });
  el.addEventListener('change', async e => {
    if (e.target.dataset.c) { c[e.target.dataset.c] = e.target.value.trim(); await saveKV('company', c); toast('会社情報を保存しました'); }
    if (e.target.dataset.s) {
      const k = e.target.dataset.s, v = e.target.value;
      if (v === '') delete s[k]; else s[k] = Number(v);
      await saveSettings(); toast('保存しました');
    }
  });
  const fpc = $('#finPresetClear'); if (fpc) fpc.onclick = () => { clearPreset(); toast('標準の仕上げを消しました'); render(); };
  $('#bexp').onclick = async () => { if (await backupNow()) render(); };
  /* ロゴ：画像を小さくしてから会社情報に入れる（見積書・請求書の会社名の上に載る） */
  $('#logoIn').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { c.logo = await shrinkLogo(f); await saveKV('company', c); toast('ロゴを保存しました'); render(); }
    catch (err) { toast(err.message, { bad: true }); }
  };
  const lo = $('#logoOff'); if (lo) lo.onclick = async () => { delete c.logo; await saveKV('company', c); toast('ロゴを外しました'); render(); };
  $('#estNoteOn').onchange = async e => { if (e.target.checked) delete c.estNoteOff; else c.estNoteOff = true; await saveKV('company', c); toast(e.target.checked ? '見積書に注意書きを載せます' : '見積書に注意書きを載せません'); };
  $('#bimp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      const mode = obj && Array.isArray(obj.projects) && state.projects.length && await ask('今の案件をどうしますか？', '「足す」：今の案件は残して、バックアップの案件を足します（同じ案件は上書き）。\n「入れ替える」：今の案件を全部消して、バックアップの中身にします。', { ok: '入れ替える', cancel: '足す', danger: true }) ? 'replace' : 'merge';
      const n = await store.importAll(obj, mode);
      await reload(); applyTheme();
      toast(`${n} 件の案件を読み込みました`);
      render();
    } catch (err) { toast(err.message.startsWith('Unexpected') ? 'ファイルを読めませんでした。KAKUのバックアップか確かめてください。' : err.message, { bad: true }); }
    e.target.value = '';
  };
  $('#reold').onclick = async () => {
    if (!(await ask('取り込み直しますか？', '前のKAKUから来た案件は、前のKAKUの内容で上書きされます（こちらで直した所は戻ります）。', { ok: '取り込む' }))) return;
    try { const n = await store.reimportOld(); await reload(); toast(`${n} 件の案件を取り込みました`); }
    catch (err) { toast(err.message, { bad: true }); }
  };
  bindSync(el, render);
  $('#intro').onclick = showIntro;
  $('#sample').onclick = addSample;
});

/* ---------- 使い方 ---------- */
registerView('help', async el => {
  setTop('使い方');
  el.innerHTML = `<div class="grid" style="gap:14px;max-width:860px">
    <div class="card"><h2>見積もりの流れ</h2><div class="sub">案件を開くと、上に ①〜⑤ の順番が出ます。左から順に進めれば見積書までできます。</div>
      <div class="intro">
        <div class="st"><span class="n">1</span><div><b>現場</b><span>お客様の名前と現場の住所を入れます。</span></div></div>
        <div class="st"><span class="n">2</span><div><b>部屋</b><span>部屋ごとに幅と奥行（m）、天井高、ドアと窓の数を入れます。床・壁・天井の面積が自動で出ます。</span></div></div>
        <div class="st"><span class="n">3</span><div><b>工事</b><span>「一覧から選ぶ」で品目を選びます。床・壁・天井の品目は数量が自動で入ります。材料はロス込み、石膏ボードは枚数に切り上げます。</span></div></div>
        <div class="st"><span class="n">4</span><div><b>確認</b><span>別の方法で計算し直して、合わない所や単価の抜けを出します。工事の入れ忘れも探します。諸経費・利益・値引きもここで入れます。</span></div></div>
        <div class="st"><span class="n">5</span><div><b>書類</b><span>見積書・請求書・内訳書を印刷やPDFで出します。Excel にも書き出せます。見積書を出すたびに版が残り、前の版と比べられます。</span></div></div>
      </div></div>
    <div class="card"><h2>はじめにお読みください</h2><div class="sub">最初に起動した時に出した注意書きです。</div>${NOTICE_HTML}</div>
    <div class="card"><h2>オープンソースのライセンス</h2><div class="sub">KAKU は、次のオープンソースの部品を使っています。それぞれの著作権の表示と許諾の条件は、ボタンで見られます。</div>
      <div class="row"><button class="btn sm" data-lic="./vendor/pdfjs/LICENSE" data-lic-name="PDF.js（PDF を読む。Apache License 2.0）">PDF.js</button><button class="btn sm" data-lic="./vendor/three/LICENSE" data-lic-name="three.js（3D の表示。MIT License）">three.js</button></div></div>
    <div class="card"><h2>よくある質問</h2>
      <p><b>PDFにするには？</b><br><span class="muted">見積書を出すと印刷の画面が出ます。iPhone は印刷の画面で共有ボタン →「ファイルに保存」。パソコンは送信先を「PDFに保存」にしてください。</span></p>
      <p><b>図面を読み込むには？</b><br><span class="muted">案件の「②部屋」で「図面を選ぶ」を押して、JWW・DXF・PDFを選んでください。区画をタップして「1部屋にする」で部屋になります。図面の上の「器具を直す」「壁の解体」「カッター」「照明・配線」「測る」で拾い、「3Dで見る」で確かめられます。</span></p>
      <p><b>間違えて消した・変えた時は？</b><br><span class="muted">案件を開いている時、画面の上の矢印（↶）で1つ前に戻せます。部屋・仕上げ・工事の行・図面に置いた物のどれでも戻せます。戻しすぎた時は右向きの矢印（↷）でやり直せます。戻せるのはアプリを開いている間だけで、閉じると控えは消えます。</span></p>
      <p><b>工事の入れ忘れを見つけるには？</b><br><span class="muted">「④確認」の「入れ忘れのチェック」に、解体があるのに処分が無い・図面に器具があるのに見積もりに無い・天井高を入れていない、などが出ます。金額は変わりません。その案件で要らない物は「要らない」で一覧から外せます。</span></p>
      <p><b>数量がどこから出たか見るには？</b><br><span class="muted">「③工事」の行の「数量の根拠・確認」を押すと、部屋ごとの内訳とロスの足し方が出ます。確かめたら「確認済みにする」で印を付けられます。印を付けた後で数量か単価が変わると、「確認の後で変わりました」と出ます。</span></p>
      <p><b>クロスや長尺シートの品番を入れるには？</b><br><span class="muted">「③工事」の仕上げ材の行に「品番・色」の欄があります。打った品番は見積書・内訳書・Excel の規格の後ろに載ります。値段は品目（シリーズ）で決まるので、色を変える時は品番を打ち直すだけで、単価はそのままです。行の「サンゲツで品番を見る」「東リで品番を見る」を押すと、メーカーのサイトのその品番のページが別の画面で開きます（品番が空の時はカタログが開きます）。東リの長尺シート・クッションフロアは「一覧から選ぶ」にシリーズごとの定価で入っています。</span></p>
      <p><b>壁の面積からドアと窓はどう引かれますか？</b><br><span class="muted">「部屋を足す」で作った部屋は、ドア1か所・窓1か所（1か所 1.6㎡）から始まります。無い部屋は 0 に直してください。窓を寸法（幅×高さ）で入れた部屋は、その面積だけを引いて、窓の数は使いません。図面から作った部屋は、図面で見つけたドアと開口を引きます。</span></p>
      <p><b>廃材処分はどう数えますか？</b><br><span class="muted">解体の品目を入れると、廃材処分の行が自動で付きます。解体した面積に厚み（品目の名前の「厚○」mm、無ければ 1㎡あたり 0.05m³）を掛けた量です。コンクリートガラ・石膏ボード・木くずなど、種類ごとに行が分かれます。要らない時は行を消してください（消した種類は入れ直しません）。</span></p>
      <p><b>現場に持って行く紙はありますか？</b><br><span class="muted">「⑤書類」の「現場調査のチェックリスト」で印刷できます。全体で確かめること、部屋ごとの寸法と天井高（入れていない部屋は「要実測」）、図面で数えた器具の数を書き込む欄が付きます。金額は載りません。</span></p>
      <p><b>トイレのブースのように同じ区画がたくさんある時は？</b><br><span class="muted">図面で1つタップして「同じ大きさの区画も選ぶ」を押すと、同じ広さ・同じ周りの長さの区画がまとめて選ばれます。</span></p>
      <p><b>図面で、部屋が区画として出てこない時は？</b><br><span class="muted">壁の線でぐるっと囲まれていない部屋（広い事務室、廊下とつながった部屋など）は、区画として拾えません。図面の「測る」で「続けて測る」に印を付けて、部屋の角を順番にタップしてください。囲んだ広さが出るので、「この形を区画にする」を押すと区画が1つ足されて、そのまま部屋にできます。線の端や交点に吸い付くので、だいたいの所をタップすれば合います。</span></p>
      <p><b>図面の枠や表が、部屋の区画になってしまう時は？</b><br><span class="muted">JWW・DXF を読み込んだ図面の札に「新しい読み取り（試し）：図枠・表を部屋にしない」があります。印を付けると、図面の枠や表（罫線）の中の区画が灰色になり、「まだ部屋にしていない区画を全部選ぶ」に入らなくなります。決めきれない区画は点線で出ます。タップすると理由が出て、部屋にしたい時はそのまま選べます。1文字ずつ離して書いてある部屋名（「事 務 室」など）は言葉につないで、部屋にする時の名前に使います。表題欄や表の中の「器具」（会社のマークの見間違い）は器具の数から外します。印を外せば今まで通りです。</span></p>
      <p><b>スマホで図面を編集しにくい時は？</b><br><span class="muted">図面の上の「図面を画面いっぱいにして編集する」を押すと、図面が画面いっぱいになります（パソコンでは図面の右上の四角の印）。上の道具の列（部屋を作る・照明・配線・測る など）は横にずらして選べます。左はしの「戻る」で元の画面に戻ります。スマホを横にすると、図面が左・ボタンが右に並び、左のメニューも細くなって広く使えます。</span></p>
      <p><b>案件をほかの人や別の端末に渡すには？</b><br><span class="muted">「⑤書類」の「この案件をファイルで渡す」で、案件1つを KAKU のファイル（.kaku.json）にして、LINE やメールなどで送れます。受け取った人は、ホームの「ファイルから案件を開く」で開けます。同じ案件がもうある時は、上書きするか別の案件として入れるかを選べます。</span></p>
      <p><b>データはどこに保存されますか？</b><br><span class="muted">この端末の中です。別の端末とは共有されません。設定 → バックアップで書き出して、別の端末で「戻す」と移せます。</span></p>
      <p style="margin-bottom:0"><b>数量が思ったより多い</b><br><span class="muted">材料はロス率（最初は10%）を足して切り上げています。行の「くわしく」で行ごとに、設定で全体のロス率を変えられます。</span></p></div>
  </div>`;
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-lic]'); if (!b) return;
    let text = '';
    try { const r = await fetch(b.dataset.lic); if (!r.ok) throw new Error(String(r.status)); text = await r.text(); } catch (err) { text = 'ライセンスの文を読み込めませんでした（' + err.message + '）。'; }
    modal({ title: b.dataset.licName, wide: true, body: `<pre style="white-space:pre-wrap;font-size:12px;line-height:1.5;margin:0;max-height:60vh;overflow:auto">${esc(text)}</pre>`, foot: '<button class="btn primary" data-close>閉じる</button>' });
  });
});


/* ---------- はじめにお読みください（最初の1回。確認しないと進めない） ---------- */
/* バックアップを書き出す（設定とホームのボタンから）。書き出せたら true */
export async function backupNow() {
  try {
    const data = await store.exportAll();
    const d = new Date();
    await share(new Blob([JSON.stringify(data)], { type: 'application/json' }), `KAKU_バックアップ_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`);
    state.settings.lastBackup = Date.now(); await saveSettings();
    toast(`${data.projects.length} 件の案件を書き出しました`);
    return true;
  } catch (err) { toast(err.message, { bad: true }); return false; }
}
/* ロゴの画像を、横 600px・縦 200px までに縮めて data URL にする（会社情報に入れるので小さく） */
async function shrinkLogo(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('PNG か JPEG の画像を選んでください。');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('画像を読めませんでした。')); i.src = url; });
    const k = Math.min(1, 600 / img.naturalWidth, 200 / img.naturalHeight);
    const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(img, 0, 0, w, h);
    const out = file.type === 'image/jpeg' ? cv.toDataURL('image/jpeg', 0.9) : cv.toDataURL('image/png');
    if (out.length > 400000) throw new Error('画像が大きすぎます。もう少し小さい画像を選んでください。');
    return out;
  } finally { URL.revokeObjectURL(url); }
}
export const NOTICE_HTML = `<ul style="margin:0;padding-left:1.2em;display:grid;gap:10px">
  <li><b>KAKU の数量と金額は概算です。</b>部屋の寸法・図面の読み取り・ロス率・単価の目安から計算しているため、実際の数量や金額と違うことがあります。</li>
  <li><b>見積書を出す前に、数量・単価・金額を必ずご自身で確かめてください。</b>「④確認」の検算は計算の間違いや入れ忘れを見つけるためのもので、現場に合っているかまでは確かめられません。</li>
  <li><b>単価は目安です。</b>仕入れ値・地域・時期によって変わります。「単価マスター」と「設定」の掛け率で、会社に合わせてください。</li>
  <li><b>最終的な見積もりの判断は、ご自身でお願いします。</b>KAKU の計算結果をそのまま使ったことで生じた損害について、責任を負いかねます。</li>
  <li>データはこの端末の中に保存されます。消えた時に備えて、ときどき「設定 → バックアップ」で書き出してください。</li>
</ul>`;
export function showNotice(after) {
  const m = modal({
    title: 'はじめにお読みください', closable: false,
    body: NOTICE_HTML + `<label class="row" style="margin-top:16px;gap:10px;font-weight:700;cursor:pointer"><input type="checkbox" id="nt_ok" style="width:24px;height:24px">内容を確認しました</label>`,
    foot: `<button class="btn primary" id="nt_go" disabled>使い始める</button>`
  });
  const cb = $('#nt_ok', m.el), go2 = $('#nt_go', m.el);
  cb.onchange = () => { go2.disabled = !cb.checked; };
  go2.onclick = () => { state.settings.noticeSeen = Date.now(); saveSettings(); m.close(); after && after(); };
}

/* ---------- 初めての案内 ---------- */
export function showIntro() {
  const m = modal({
    title: 'KAKU へようこそ',
    body: `<p style="margin-top:0">見積もりは <b>5つの順番</b> で進みます。案件を開くと画面の上に出るので、左から順に進めてください。</p>
      <div class="intro">
        <div class="st"><span class="n">1</span><div><b>現場とお客様を入れる</b><span>名前と住所だけでOK</span></div></div>
        <div class="st"><span class="n">2</span><div><b>部屋の寸法を入れる</b><span>床・壁・天井の面積が自動で出ます</span></div></div>
        <div class="st"><span class="n">3</span><div><b>工事を一覧から選ぶ</b><span>数量は部屋から自動。材料はロス込み</span></div></div>
        <div class="st"><span class="n">4</span><div><b>確認する</b><span>計算をもう一度確かめて、間違いを知らせます</span></div></div>
        <div class="st"><span class="n">5</span><div><b>見積書を出す</b><span>印刷・PDF・Excel</span></div></div>
      </div>
      <p class="small muted">前のKAKUの案件は引き継いであります。図面は「②部屋」で読み込めます。照明・器具・3Dも、図面の画面で使えます。</p>`,
    foot: `<button class="btn" id="i_sample">${icon('spark')}見本の案件で試す</button><button class="btn primary" id="i_go">自分の案件を始める</button>`,
    onClose: () => { if (!state.settings.introSeen) { state.settings.introSeen = true; saveSettings(); } }
  });
  $('#i_sample', m.el).onclick = () => { m.close(); addSample(); };
  $('#i_go', m.el).onclick = () => { m.close(); const p = newProject(); go('#/p/' + encodeURIComponent(p.id) + '/1'); };
}

/* 見本の案件（「見本」と分かる名前にする。品目と単価は単価マスターから） */
export function addSample() {
  const items = masterItems();
  const it = id => items.find(i => i.id === id);
  const rooms = [
    { id: store.uid('r'), name: '事務室', shape: 'rect', w: 7.2, d: 5.4, h: 2.6, qty: 1, doors: 1, winCount: 0, windows: [{ w: 1690, h: 1800, n: 2 }] },
    { id: store.uid('r'), name: '会議室', shape: 'rect', w: 3.6, d: 3.6, h: 2.6, qty: 1, doors: 1, winCount: 1, windows: [] },
    { id: store.uid('r'), name: '廊下（L字）', shape: 'free', area: 9.5, perim: 16.2, h: 2.4, qty: 1, doors: 2, winCount: 0, windows: [] }
  ];
  const L = (id, extra = {}) => {
    const i = it(id); if (!i) return null;
    const auto = i.measure && i.measure !== 'manual';
    return { id: store.uid('l'), itemId: i.id, name: i.name, spec: i.spec || '', unit: i.unit, kind: i.kind, price: i.price || '', cost: '', loss: '', sheet: i.sheet || 0, cat: i.cat, qty: auto ? '' : 1, basis: auto ? { measure: i.measure, rooms: 'all' } : null, ...extra };
  };
  const office = [rooms[0].id, rooms[1].id];
  const lines = [
    { id: store.uid('l'), name: '養生・清掃', spec: '', unit: '式', kind: 'other', qty: 1, price: 30000, cost: '', loss: '', sheet: 0, basis: null, cat: '' },
    L('w-dW-cloth'), L('w-dF-tc', { basis: { measure: 'floor', rooms: office } }),
    L('wl-cloth'), L('c-cloth'),
    L('f-tc', { basis: { measure: 'floor', rooms: office } }), L('f-ls', { basis: { measure: 'floor', rooms: [rooms[2].id] } }),
    L('t-hsoft'), L('w-haba'),
    L('e-dl100', { qty: 14 }), L('w-eDL', { qty: 14 }),
    L('w-waste', { qty: 1 })
  ].filter(Boolean);
  const p = newProject({ name: '見本：事務所の内装改修', customer: '見本商事株式会社', address: '愛知県瀬戸市（見本）', rooms, lines, overheadPct: 5, profitPct: 0, memo: '操作を試すための見本です。自由に変えたり消したりしてください。' });
  go('#/p/' + encodeURIComponent(p.id) + '/2');
  toast('見本の案件を入れました');
}
void opts;

/* ---------- 保存先フォルダ ---------- */
function syncCardHtml() {
  const m = sync.mode();
  if (m === 'share') return `<div class="sub">案件を、会社の OneDrive・Googleドライブ・iCloud などに置けます。案件1つにつき、KAKUが読む「.kaku.json」と、iPhoneでもそのまま開いて見られる「.xlsx」（明細）の2つです。</div>
    <div class="row"><button class="btn primary" id="syShare">${icon('down')}共有メニューで保存（全部の案件）</button>
    <label class="btn" style="cursor:pointer">${icon('up')}ファイルから読み込む<input type="file" id="syFiles" accept=".json,application/json" multiple hidden></label></div>
    <p class="small muted" style="margin-bottom:0">保存：共有メニューの「"ファイル"に保存」で、OneDrive などのフォルダを選んでください。読み込み：同じフォルダの「.kaku.json」を選んでください（まとめて選べます）。新しい方に合わせ、両方で直した案件だけ、どちらにするか聞きます。この画面（Safari）では自動で保存されません。iPhoneアプリかパソコンの Chrome・Edge なら、フォルダに自動で保存できます。</p>`;
  return `<div class="sub">フォルダを1回選ぶと、保存のたびにそこへ自動で書きます。案件1つにつき、KAKUが読む「.kaku.json」と、そのまま開いて見られる「.xlsx」（明細）の2つです。単価・会社情報も「_KAKU_会社の設定」に入れて、会社で同じ単価を使えます。</div>
    <div class="row" style="align-items:center"><span class="pill info" id="syName">確かめています…</span>
    <button class="btn" id="syPick">${icon('layers')}フォルダを選ぶ</button><button class="btn primary" id="syNow">${icon('up')}フォルダと揃える</button></div>
    <p class="small muted" style="margin-bottom:0">「フォルダと揃える」で、ほかの人や別の端末が書いた案件を読み込みます。新しい方に合わせ、両方で直した案件だけ、どちらにするか聞きます。この端末で消した案件は、フォルダから戻しません。${m === 'fs' ? 'パソコンでは OneDrive・Googleドライブのフォルダ（パソコンの中に同期されている所）を選んでください。' : 'iPhoneの「ファイル」に出てくる所（OneDrive・Googleドライブ・iCloud・Dropbox など）を選べます。'}</p>`;
}
function bindSync(el, render) {
  const nameEl = $('#syName');
  if (nameEl) sync.folderName().then(n => { nameEl.textContent = n ? `保存先：${n}` : 'まだ選んでいません'; nameEl.className = 'pill ' + (n ? 'ok' : 'warn'); });
  const after = async r => {
    await reload(); render();
    const msg = [`読み込み ${r.pulled.length} 件`, r.pushed != null && sync.mode() !== 'share' ? `書き出し ${r.pushed} 件` : '', r.company === 'pull' ? '会社の設定を読み込み' : '', r.kept ? `この端末で消した ${r.kept} 件は戻していません` : ''].filter(Boolean).join('・');
    toast(msg || '揃っています', { ms: 5000 });
  };
  const pick = $('#syPick'); if (pick) pick.onclick = async () => {
    try { const n = await sync.pickFolder(); if (n) { toast(`保存先を「${n}」にしました。続けて「フォルダと揃える」を押してください`, { ms: 5000 }); render(); } }
    catch (e) { if (e && e.name === 'AbortError') return; toast('フォルダを選べませんでした：' + (e.message || e), { bad: true }); }
  };
  const now = $('#syNow'); if (now) now.onclick = async () => {
    if (!(await sync.folderName())) { toast('先に「フォルダを選ぶ」で保存先を選んでください', { bad: true }); return; }
    try { await flush(); after(await sync.syncNow(state.projects, opts())); }
    catch (e) { toast('揃えられませんでした：' + (e.message || e), { bad: true, ms: 6000 }); }
  };
  const sh = $('#syShare'); if (sh) sh.onclick = async () => {
    try { await flush(); const n = await sync.shareFiles(state.projects, opts()); toast(`${n} 個のファイルを渡しました`); }
    catch (e) { if (e && e.name === 'AbortError') return; toast('保存できませんでした：' + (e.message || e), { bad: true }); }
  };
  const fi = $('#syFiles'); if (fi) fi.onchange = async e => {
    const files = await Promise.all([...e.target.files].map(async f => ({ name: f.name, text: await f.text() })));
    e.target.value = '';
    try { await flush(); after(await sync.syncNow(state.projects, opts(), files)); }
    catch (err) { toast('読み込めませんでした：' + (err.message || err), { bad: true }); }
  };
}
