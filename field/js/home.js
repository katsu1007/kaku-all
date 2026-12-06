/* ホームと案件一覧 */
import { state, registerView, setTop, go, newProject, opts, render, touch, removeProject, restoreProject, removeProjects, restoreProjects } from './app.js';
import { duplicate } from './project.js';
import { totals, check } from './calc.js';
import { printEstimates } from './docs.js';
import { icon, esc, yen, pct, when, toast, modal, ask, $ } from './ui.js';
import { showIntro, showNotice } from './pages.js';

export const STATUS = { draft: ['見積中', 'acc'], sent: ['提出済', 'info'], won: ['受注', 'ok'], lost: ['失注', ''] };

function summary(p) {
  const t = totals(p, opts());
  const c = check(p, opts());
  return { t, errors: c.filter(x => x.level === 'error').length, warns: c.filter(x => x.level === 'warn').length };
}

function rowsHtml(list, selected) {
  if (!list.length) return '';
  return list.map(p => {
    const s = summary(p);
    const [lab, cls] = STATUS[p.status] || STATUS.draft;
    const g = Math.max(0, Math.min(100, s.t.grossPct));
    return `<tr class="click" data-open="${esc(p.id)}"${selected?.has(p.id) ? ' data-selected' : ''}>
      ${selected ? `<td class="field-batch-check"><input type="checkbox" aria-label="${esc(p.name || '名前のない案件')}を選択" data-pick-project ${selected.has(p.id) ? 'checked' : ''}></td>` : ''}
      <td class="pname"><b>${esc(p.name || '名前のない案件')}</b><small>${esc(p.customer || 'お客様 未入力')}${p.address ? '・' + esc(p.address) : ''}</small></td>
      <td class="r money"><b>${yen(s.t.grand)}</b><small class="show-m small muted">${s.t.net > 0 ? '粗利 ' + pct(s.t.grossPct) : ''}</small></td>
      <td class="hide-m"><div class="row" style="gap:8px;flex-wrap:nowrap"><div class="bar" style="width:70px"><i style="width:${g}%;${s.t.grossPct < 15 ? 'background:var(--warn)' : ''}"></i></div><span class="small num">${s.t.net > 0 ? pct(s.t.grossPct) : '—'}</span></div></td>
      <td><span class="pill ${cls}">${lab}</span>${s.errors ? ` <span class="pill bad" title="確認が必要な所">要確認 ${s.errors}</span>` : ''}</td>
      <td class="hide-m small muted">${when(p.updatedAt)}</td>
    </tr>`;
  }).join('');
}
const table = (list, selected) => `<div class="tablewrap"><table class="list cards${selected ? ' field-batch-list' : ''}">
  <thead><tr>${selected ? '<th>選択</th>' : ''}<th>案件・お客様</th><th class="r">金額（税込）</th><th class="hide-m">粗利率</th><th>状態</th><th class="hide-m">更新</th></tr></thead>
  <tbody>${rowsHtml(list, selected)}</tbody></table></div>`;

/* 案件の行：タップで開く。長押し（パソコンは右クリック）で 開く・複製・状態を変える・削除 */
function bindOpen(el) {
  el.querySelectorAll('[data-open]').forEach(tr => {
    let t = null, longed = false, sx = 0, sy = 0;
    const id = tr.dataset.open;
    tr.addEventListener('pointerdown', e => { longed = false; sx = e.clientX; sy = e.clientY; clearTimeout(t); t = setTimeout(() => { longed = true; if (navigator.vibrate) navigator.vibrate(15); rowMenu(id); }, 500); });
    tr.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) clearTimeout(t); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(k => tr.addEventListener(k, () => clearTimeout(t)));
    tr.addEventListener('contextmenu', e => { e.preventDefault(); clearTimeout(t); if (!longed) rowMenu(id); longed = true; });
    tr.onclick = () => { if (longed) { longed = false; return; } go('#/p/' + encodeURIComponent(id) + '/1'); };
  });
}
function rowMenu(id) {
  const p = state.projects.find(x => x.id === id); if (!p) return;
  const m = modal({ title: p.name || '名前のない案件', body: `<div class="grid" style="gap:8px">
    <button class="btn" data-m="open">${icon('next')}開く</button>
    <button class="btn" data-m="dup">${icon('copy')}複製する</button>
    <label class="f">状態<select class="in" data-m-status>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${(p.status || 'draft') === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
    <button class="btn danger" data-m="del">${icon('trash')}この案件を削除する</button></div>` });
  m.el.querySelector('[data-m-status]').onchange = e => { p.status = e.target.value; touch(p); m.el.remove(); render(); toast(`「${STATUS[p.status][0]}」にしました`); };
  m.el.querySelectorAll('[data-m]').forEach(b => b.onclick = async () => {
    const a = b.dataset.m; m.el.remove();
    if (a === 'open') go('#/p/' + encodeURIComponent(id) + '/1');
    if (a === 'dup') duplicate(p);
    if (a === 'del') { await removeProject(p); render(); toast(`「${p.name || '名前のない案件'}」を削除しました`, { action: '元に戻す', ms: 6000, onAction: async () => { await restoreProject(p); render(); } }); }
  });
}

async function create() {
  const p = newProject();
  go('#/p/' + encodeURIComponent(p.id) + '/1');
}

registerView('home', async el => {
  setTop('ホーム');
  const ps = state.projects;
  const open = ps.filter(p => p.status === 'draft' || p.status === 'sent' || !p.status);
  const sums = ps.map(p => ({ p, ...summary(p) }));
  const openSum = sums.filter(x => open.includes(x.p)).reduce((s, x) => s + x.t.grand, 0);
  const withNet = sums.filter(x => x.t.net > 0);
  const avgGross = withNet.length ? withNet.reduce((s, x) => s + x.t.grossPct, 0) / withNet.length : 0;
  const errs = sums.reduce((s, x) => s + x.errors, 0);
  const thisMonth = ps.filter(p => new Date(p.createdAt).getMonth() === new Date().getMonth() && new Date(p.createdAt).getFullYear() === new Date().getFullYear()).length;
  const last = ps[0];
  const feed = ps.flatMap(p => [
    { t: p.updatedAt, txt: `「${p.name || '名前のない案件'}」を更新`, id: p.id },
    ...(p.history || []).map(hh => ({ t: hh.at, txt: `「${p.name}」の見積書 第${hh.no}版を出しました（${yen(hh.grand)}）`, id: p.id }))
  ]).filter(x => x.t).sort((a, b) => b.t - a.t).slice(0, 7);

  el.innerHTML = `
    <section class="field-hero" aria-labelledby="field-home-title">
      <div class="field-hero-copy">
        <h2 id="field-home-title">図面から見積もり</h2>
        <p>JWW・DXF・PDFを読み込んで、数量を拾えます。</p>
        <div class="field-home-actions">
          <button class="btn primary big" id="aDwg">${icon('layers')}図面から拾う</button>
          <button class="btn big field-secondary" id="newBtn">${icon('plus')}新しい見積もり</button>
        </div>
      </div>
      <div class="field-hero-drawing" aria-hidden="true">
        <div class="field-blueprint">
          <i class="bp-rooms"></i><i class="bp-room"></i><i class="bp-door"></i>
          <i class="bp-dim-x"></i><i class="bp-dim-y"></i>
        </div>
      </div>
    </section>
    ${last ? `<button class="field-recent" id="aLast">${icon('folder')}
      <span><small>前回の案件を開く</small><strong>${esc(last.name || '名前のない案件')}</strong></span>${icon('next')}</button>` : ''}
    <div class="kpis">
      <button class="kpi link" data-kpi="open"><div class="k">見積中・提出済の合計</div><div class="v money">${yen(openSum)}</div><div class="s">税込・${open.length} 件 ・ 一覧を見る ›</div></button>
      <button class="kpi link" data-kpi="all"><div class="k">案件</div><div class="v num">${ps.length}<span class="small muted"> 件</span></div><div class="s">今月 ${thisMonth} 件 ・ 一覧を見る ›</div></button>
      <button class="kpi link" data-kpi="gross"><div class="k">平均の粗利率</div><div class="v num" style="color:${avgGross < 15 && withNet.length ? 'var(--warn)' : 'var(--ok)'}">${withNet.length ? pct(avgGross) : '—'}</div><div class="s">粗利率の低い順に見る ›</div></button>
      <button class="kpi link" data-kpi="err"><div class="k">確認が必要な所</div><div class="v num" style="color:${errs ? 'var(--bad)' : 'var(--ok)'}">${errs}</div><div class="s">${errs ? `${sums.filter(x => x.errors).length} 件の案件 ・ 見る ›` : '問題ありません'}</div></button>
    </div>
    <div class="homegrid">
      <section class="card field-home-projects">
        <div class="field-section-head"><h2>最近の案件</h2><a class="btn sm ghost" href="#/projects">案件一覧 ${icon('next')}</a></div>
        ${ps.length ? table(ps.slice(0, 8)) : `<div class="empty field-home-empty"><b>案件はまだありません</b><button class="btn sm" id="sampleBtn">見本の案件で試す</button></div>`}
      </section>
      <div class="card">
        <h2>最近の動き</h2><div class="sub">更新と見積書の発行</div>
        <div class="feed">${feed.length ? feed.map(f => `<div><time>${when(f.t)}</time><span>${esc(f.txt)}</span></div>`).join('') : '<span class="muted small">まだありません</span>'}</div>
      </div>
    </div>`;
  $('#newBtn').onclick = create;
  $('#aDwg').onclick = () => { const p = newProject(); go('#/p/' + encodeURIComponent(p.id) + '/2'); };
  el.querySelectorAll('[data-kpi]').forEach(b => b.onclick = () => {
    const k = b.dataset.kpi;
    /* 確認が必要な案件が1件だけなら、その案件の「④確認」へ直接 */
    if (k === 'err') {
      const bad = sums.filter(x => x.errors);
      if (bad.length === 1) { go('#/p/' + encodeURIComponent(bad[0].p.id) + '/4'); return; }
    }
    state.listFilter = { q: '', status: k === 'open' ? 'open' : k === 'err' ? 'err' : 'all', sort: k === 'gross' ? 'gross' : 'new' };
    go('#/projects');
  });
  if (last) $('#aLast').onclick = () => go('#/p/' + encodeURIComponent(last.id) + '/1');
  const sb = $('#sampleBtn'); if (sb) sb.onclick = async () => { const { addSample } = await import('./pages.js'); addSample(); };
  bindOpen(el);
  if (!state.settings.noticeSeen) showNotice(() => { if (!state.settings.introSeen) showIntro(); });
  else if (!state.settings.introSeen) showIntro();
});

registerView('projects', async el => {
  setTop('案件');
  const st = state.listFilter || (state.listFilter = { q: '', status: 'all', sort: 'new' });
  const selected = new Set();
  let selecting = false, busy = false, shown = [], ordered = [];
  const updateSelection = () => {
    const inView = shown.filter(p => selected.has(p.id)).length;
    const hiddenCount = selected.size - inView;
    $('#batchCount').textContent = `${selected.size} 件選択${hiddenCount ? `（うち非表示 ${hiddenCount} 件）` : ''}`;
    const all = $('#batchAll');
    all.disabled = busy || !shown.length;
    all.checked = shown.length > 0 && inView === shown.length;
    all.indeterminate = inView > 0 && inView < shown.length;
    $('#batchPdf').disabled = $('#batchDelete').disabled = busy || !selected.size;
    $('#batchDone').disabled = busy;
    plist.querySelectorAll('[data-pick-project]').forEach(input => {
      const row = input.closest('tr');
      input.disabled = busy;
      input.checked = selected.has(row.dataset.open);
      row.toggleAttribute('data-selected', input.checked);
    });
  };
  const draw = () => {
    const q = st.q.trim().toLowerCase();
    const stOk = p => st.status === 'all' ? true
      : st.status === 'open' ? ['draft', 'sent'].includes(p.status || 'draft')
        : st.status === 'err' ? check(p, opts()).some(c => c.level === 'error')
          : (p.status || 'draft') === st.status;
    ordered = [...state.projects];
    if (st.sort === 'old') ordered.sort((a, b) => a.updatedAt - b.updatedAt);
    if (st.sort === 'name') ordered.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ja'));
    if (st.sort === 'amt') ordered.sort((a, b) => totals(b, opts()).grand - totals(a, opts()).grand);
    if (st.sort === 'gross') ordered.sort((a, b) => { const ta = totals(a, opts()), tb = totals(b, opts()); return (ta.net > 0 ? ta.grossPct : 999) - (tb.net > 0 ? tb.grossPct : 999); });
    shown = ordered.filter(p => stOk(p) &&
      (!q || [p.name, p.customer, p.address, p.number].join(' ').toLowerCase().includes(q)));
    plist.innerHTML = (st.status !== 'all' || st.sort !== 'new' ? `<div class="row small muted" style="padding:6px 10px">${{ open: '見積中・提出済の案件', err: '確認が必要な所がある案件', draft: '見積中の案件', sent: '提出済の案件', won: '受注の案件', lost: '失注の案件' }[st.status] || 'すべての案件'}${st.sort === 'gross' ? '（粗利率が低い順）' : ''}：${shown.length} 件<span class="spacer"></span><button class="btn sm ghost" id="clr">条件を外す</button></div>` : '') +
      (shown.length ? table(shown, selecting ? selected : null) : `<div class="empty"><b>${state.projects.length ? '当てはまる案件がありません' : 'まだ案件がありません'}</b></div>`);
    const c = $('#clr'); if (c) c.onclick = () => { st.status = 'all'; st.sort = 'new'; $('#fs').value = 'all'; $('#so').value = 'new'; draw(); };
    $('#batchModeBtn').hidden = selecting || !state.projects.length;
    $('#batchBar').hidden = !selecting;
    if (selecting) updateSelection();
    else bindOpen(plist);
  };
  el.innerHTML = `
    <div class="row field-project-filter">
      <div class="unitwrap" style="flex:1;min-width:220px"><input class="in" id="q" type="search" aria-label="案件を検索" placeholder="案件名・お客様・住所・番号で探す" value="${esc(st.q)}" enterkeyhint="search"><span>${icon('search')}</span></div>
      <select class="in" id="fs" aria-label="案件の状態" style="width:auto"><option value="all">すべての状態</option><option value="open" ${st.status === 'open' ? 'selected' : ''}>見積中・提出済</option>${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}" ${st.status === k ? 'selected' : ''}>${l}</option>`).join('')}<option value="err" ${st.status === 'err' ? 'selected' : ''}>確認が必要な案件</option></select>
      <select class="in" id="so" aria-label="案件の並び順" style="width:auto"><option value="new">更新が新しい順</option><option value="old" ${st.sort === 'old' ? 'selected' : ''}>更新が古い順</option><option value="name" ${st.sort === 'name' ? 'selected' : ''}>案件名の順</option><option value="amt" ${st.sort === 'amt' ? 'selected' : ''}>金額が高い順</option><option value="gross" ${st.sort === 'gross' ? 'selected' : ''}>粗利率が低い順</option></select>
      <button class="btn primary" id="newBtn">${icon('plus')}新しい見積もり</button>
      <button class="btn" id="batchModeBtn">${icon('checkc')}案件を選択</button>
    </div>
    <div class="card field-batch-bar" id="batchBar" role="group" aria-label="選んだ案件の操作" hidden>
      <div class="row field-batch-top">
        <label class="field-batch-all"><input type="checkbox" id="batchAll">表示中をすべて選択</label>
        <button class="btn sm ghost" id="batchDone">選択を終了</button>
      </div>
      <div class="row field-batch-actions">
        <span role="status" id="batchCount"></span>
        <button class="btn primary" id="batchPdf">${icon('print')}まとめてPDF</button>
        <button class="btn danger" id="batchDelete">${icon('trash')}一括削除</button>
      </div>
    </div>
    <div class="card field-project-list" id="plist"></div>`;
  const plist = $('#plist');
  const finishSelection = () => {
    selecting = false;
    selected.clear();
    draw();
    (state.projects.length ? $('#batchModeBtn') : $('#newBtn')).focus();
  };
  const toggleProject = input => {
    const id = input.closest('tr').dataset.open;
    if (input.checked) selected.add(id);
    else selected.delete(id);
    updateSelection();
  };
  $('#q').oninput = e => { st.q = e.target.value; draw(); };
  $('#fs').onchange = e => { st.status = e.target.value; draw(); };
  $('#so').onchange = e => { st.sort = e.target.value; draw(); };
  $('#newBtn').onclick = create;
  $('#batchModeBtn').onclick = () => { selecting = true; draw(); $('#batchDone').focus(); };
  $('#batchDone').onclick = finishSelection;
  $('#batchAll').onchange = e => {
    for (const p of shown) {
      if (e.target.checked) selected.add(p.id);
      else selected.delete(p.id);
    }
    updateSelection();
  };
  plist.onchange = e => { if (e.target.matches('[data-pick-project]')) toggleProject(e.target); };
  plist.onclick = e => {
    if (!selecting || busy || e.target.matches('[data-pick-project]')) return;
    const input = e.target.closest('[data-open]')?.querySelector('[data-pick-project]');
    if (input) input.click();
  };
  $('#batchPdf').onclick = async () => {
    busy = true;
    updateSelection();
    try { await printEstimates(ordered.filter(p => selected.has(p.id))); }
    catch (e) { toast(`PDFを出力できませんでした。${e.message}`, { bad: true }); }
    finally { busy = false; if (plist.isConnected) updateSelection(); }
  };
  $('#batchDelete').onclick = async () => {
    const projects = ordered.filter(p => selected.has(p.id));
    const names = projects.slice(0, 5).map(p => `・${p.name || '名前のない案件'}`);
    if (projects.length > names.length) names.push(`ほか ${projects.length - names.length} 件`);
    busy = true;
    updateSelection();
    try {
      if (!(await ask(`${projects.length} 件の案件を削除しますか？`, names.join('\n'), { ok: '削除する', danger: true }))) return;
      await removeProjects(projects);
      if (plist.isConnected) finishSelection();
      toast(`${projects.length} 件の案件を削除しました`, {
        action: '元に戻す', ms: 10000,
        onAction: async () => {
          try { await restoreProjects(projects); if (state.route.name === 'projects') render(); toast(`${projects.length} 件の案件を戻しました`); }
          catch (e) { toast(`案件を戻せませんでした。${e.message}`, { bad: true }); }
        }
      });
    } catch (e) { toast(`案件を削除できませんでした。${e.message}`, { bad: true }); }
    finally { busy = false; if (plist.isConnected && selecting) { updateSelection(); $('#batchDelete').focus(); } }
  };
  draw();
});
