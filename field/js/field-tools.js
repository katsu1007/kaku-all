import { esc, fmt, modal, yen } from './ui.js';
import { pdfImage } from './sketchui.js';

export const WALL_SET = [
  { label: '既存クロス撤去', item: 'w-dW-cloth', kind: 'labor' },
  { label: '下地処理', kind: 'labor', optional: true },
  { label: 'クロス材料', item: 'wl-cloth', kind: 'mat' },
  { label: 'クロス施工', item: 'w-fCloth', kind: 'labor' }
];

export function rollLayouts(width, depth, roll, allowance) {
  if (![width, depth, roll].every(value => Number.isFinite(value) && value > 0) ||
      !Number.isFinite(allowance) || allowance < 0) return [];
  return [[width, depth], [depth, width]].map(([across, along]) => {
    const strips = Math.max(1, Math.ceil(across / roll - 1e-9));
    const cut = along + 2 * allowance;
    return { strips, seams: strips - 1, cut, total: strips * cut };
  });
}

export function openRollLayout(room) {
  const m = modal({
    title: 'ロール床材の割付',
    body: `<div class="field-inputs">
      <label class="f">部屋の幅 (m)<input class="in" type="number" min="0.001" step="0.001" name="width" value="${esc(room?.w || '')}"></label>
      <label class="f">部屋の奥行 (m)<input class="in" type="number" min="0.001" step="0.001" name="depth" value="${esc(room?.d || '')}"></label>
      <label class="f">材料の幅 (m)<input class="in" type="number" min="0.001" step="0.001" name="roll" value="1.82"></label>
      <label class="f">端部の余裕・片側 (mm)<input class="in" type="number" min="0" step="1" name="margin" value="50"></label>
    </div><p class="small muted">矩形1室の概算。柄合わせと端材の再利用は含みません。</p><div data-roll-result aria-live="polite"></div>`,
    foot: '<button class="btn" data-close>閉じる</button>'
  });
  const value = name => m.el.querySelector(`[name="${name}"]`).valueAsNumber;
  const draw = () => {
    const rows = rollLayouts(value('width'), value('depth'), value('roll'), value('margin') / 1000);
    m.el.querySelector('[data-roll-result]').innerHTML = rows.length
      ? `<table class="sum"><tbody>${rows.map((r, i) => `<tr><td>${i ? '幅方向に貼る' : '奥行方向に貼る'}<br><small>${r.strips}列 × ${fmt(r.cut, 3)}m ・ 継ぎ目 ${r.seams}本</small></td><td><b>${fmt(r.total, 3)} m</b></td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">部屋と材料の寸法を入力すると、必要な発注長さが出ます。</p>';
  };
  m.el.addEventListener('input', draw);
  draw();
}

export function openWallSet(project, items, { makeLine, quantity, apply }) {
  const choices = WALL_SET.map((row, index) => {
    const options = items.filter(item => item.unit === '㎡' && item.kind === row.kind);
    return `<label class="f">${row.label}<select class="in" data-set-item="${index}">
      <option value="">${row.optional ? '追加しない' : '品目を選ぶ'}</option>
      ${options.map(item => `<option value="${esc(item.id)}" ${item.id === row.item ? 'selected' : ''}>${esc(item.name)} · ${yen(item.price)}/㎡</option>`).join('')}
    </select></label>`;
  });
  const m = modal({
    title: '工事セット · 壁クロス貼替', wide: true,
    body: `<fieldset class="field-room-list"><legend>対象の部屋</legend>${project.rooms.map(room =>
      `<label><input type="checkbox" data-set-room value="${esc(room.id)}" ${project.rooms.length === 1 ? 'checked' : ''}> ${esc(room.name || '部屋')}</label>`).join('') || '<p>先に部屋を登録してください。</p>'}</fieldset>
      <div class="field-inputs">${choices.join('')}</div><div data-set-result aria-live="polite"></div>`,
    foot: '<button class="btn" data-close>閉じる</button><button class="btn primary" data-set-add disabled>明細を追加</button>'
  });
  const button = m.el.querySelector('[data-set-add]');
  const result = m.el.querySelector('[data-set-result]');
  const build = () => {
    const rooms = [...m.el.querySelectorAll('[data-set-room]:checked')].map(input => input.value);
    const selects = [...m.el.querySelectorAll('[data-set-item]')];
    const selected = selects.map(input => items.find(item => item.id === input.value));
    const missing = selected.some((item, i) => !item && !WALL_SET[i].optional);
    const rows = selected.filter(Boolean).map(item => makeLine(item, rooms));
    const codes = rows.map(row => row.itemId);
    const duplicate = new Set(codes).size !== codes.length || project.lines.some(row => codes.includes(row.itemId) &&
      row.basis?.measure === 'wall' && (row.basis.rooms === 'all' || (Array.isArray(row.basis.rooms) ? row.basis.rooms.some(id => rooms.includes(id)) : true)));
    button.disabled = !rooms.length || missing || duplicate;
    if (duplicate) result.textContent = '対象の部屋に同じ品目が含まれています。部屋か品目を変更してください。';
    else if (!rooms.length || missing) result.textContent = '部屋と必須品目を選んでください。';
    else result.innerHTML = `<table class="sum"><tbody>${rows.map(row =>
      `<tr><td>${esc(row.name)}</td><td>${fmt(quantity(row), 3)} ㎡</td></tr>`).join('')}</tbody></table>`;
    return rows;
  };
  m.el.addEventListener('change', build);
  button.onclick = () => {
    const rows = build();
    if (button.disabled) return;
    apply(rows);
    m.close();
  };
  build();
}

export function alignPoints(source, target) {
  const [a, b] = source, [c, d] = target;
  const x = b[0] - a[0], y = b[1] - a[1];
  const u = d[0] - c[0], v = d[1] - c[1];
  const norm = x * x + y * y;
  if (norm < 1 || u * u + v * v < 1) return null;
  const real = (u * x + v * y) / norm, imag = (v * x - u * y) / norm;
  return [real, imag, -imag, real, c[0] - real * a[0] + imag * a[1], c[1] - imag * a[0] - real * a[1]];
}

export function openPdfCompare() {
  const m = modal({
    title: '改訂図の比較', wide: true,
    body: `<p class="small muted">2つのPDFを選び、各図面で同じ2点を同じ順でタップすると、位置・傾き・縮尺が合います。</p>
      <div class="field-inputs">${['旧図', '改訂図'].map((label, i) => `<section>
        <label class="f">${label}<input class="in" type="file" accept="application/pdf,.pdf" data-pdf="${i}"></label>
        <label class="f">ページ<input class="in" type="number" min="1" value="1" data-page="${i}" disabled></label>
        <canvas class="pdf-sheet" hidden data-sheet="${i}" aria-label="${label}の基準点を選択"></canvas>
      </section>`).join('')}</div>
      <div class="row"><button class="btn sm" data-pdf-reset>基準点を消す</button>
      <label class="row small">改訂図の濃さ<input type="range" min="0" max="1" step=".05" value=".55" data-pdf-opacity></label></div>
      <p class="small" data-pdf-status aria-live="polite"></p><canvas class="pdf-sheet" data-pdf-output hidden aria-label="旧図と改訂図の重ね合わせ"></canvas>`,
    foot: '<button class="btn" data-close>閉じる</button>'
  });
  const find = selector => m.el.querySelector(selector);
  const files = [0, 1].map(i => find(`[data-pdf="${i}"]`));
  const pages = [0, 1].map(i => find(`[data-page="${i}"]`));
  const sheets = [0, 1].map(i => find(`[data-sheet="${i}"]`));
  const images = [null, null], anchors = [[], []], jobs = [0, 0];
  const output = find('[data-pdf-output]'), status = find('[data-pdf-status]');
  function draw() {
    sheets.forEach((sheet, i) => {
      const img = images[i];
      sheet.hidden = !img;
      if (!img) return;
      sheet.width = img.naturalWidth;
      sheet.height = img.naturalHeight;
      const cx = sheet.getContext('2d');
      cx.drawImage(img, 0, 0);
      anchors[i].forEach(([x, y], index) => {
        cx.fillStyle = '#006859';
        cx.beginPath(); cx.arc(x, y, 14, 0, Math.PI * 2); cx.fill();
        cx.font = '18px sans-serif'; cx.fillStyle = '#fff'; cx.fillText(String(index + 1), x - 5, y + 6);
      });
    });
    const [old, revised] = images;
    output.hidden = !(old && revised);
    if (!old || !revised) { status.textContent = '比較する2つのPDFを選択してください。'; return; }
    const aligned = anchors.every(points => points.length === 2);
    const matrix = aligned ? alignPoints(anchors[1], anchors[0]) : null;
    status.textContent = matrix ? '基準点2組で位置合わせ済み。濃さを変えると変更箇所を見比べられます。'
      : aligned ? '基準点どうしが近すぎます。点を消して選び直してください。'
      : `仮の重ね合わせ · 基準点 旧図 ${anchors[0].length}/2、改訂図 ${anchors[1].length}/2`;
    output.width = old.naturalWidth;
    output.height = old.naturalHeight;
    const cx = output.getContext('2d');
    cx.drawImage(old, 0, 0);
    cx.globalAlpha = Number(find('[data-pdf-opacity]').value);
    cx.globalCompositeOperation = 'multiply';
    cx.setTransform(...(matrix || [old.naturalWidth / revised.naturalWidth, 0, 0, old.naturalWidth / revised.naturalWidth, 0, 0]));
    cx.drawImage(revised, 0, 0);
  }
  async function load(i) {
    const job = ++jobs[i];
    const file = files[i].files[0];
    images[i] = null;
    anchors[i] = [];
    draw();
    if (!file) { pages[i].disabled = true; return; }
    status.textContent = 'PDFを読み込んでいます…';
    try {
      const page = await pdfImage(file, Math.max(1, Math.trunc(pages[i].valueAsNumber) || 1));
      const image = new Image();
      image.src = page.src;
      await image.decode();
      if (jobs[i] !== job || !m.el.isConnected) return;
      pages[i].max = page.pages;
      pages[i].value = Math.min(page.pages, Math.max(1, Math.trunc(pages[i].valueAsNumber) || 1));
      pages[i].disabled = false;
      images[i] = image;
      draw();
    } catch (error) {
      if (jobs[i] === job) status.textContent = `PDFを読み込めませんでした。 ${error.message}`;
    }
  }
  files.forEach((input, i) => {
    input.onchange = () => { pages[i].value = 1; load(i); };
    pages[i].onchange = () => load(i);
    sheets[i].onclick = event => {
      const box = sheets[i].getBoundingClientRect();
      if (anchors[i].length === 2) anchors[i] = [];
      anchors[i].push([(event.clientX - box.left) * sheets[i].width / box.width,
        (event.clientY - box.top) * sheets[i].height / box.height]);
      draw();
    };
  });
  find('[data-pdf-reset]').onclick = () => { anchors[0] = []; anchors[1] = []; draw(); };
  find('[data-pdf-opacity]').oninput = draw;
  draw();
}

export function drawingFloor(title) {
  const match = String(title || '').normalize('NFKC').match(/(?:地下\s*(\d+)\s*階|\bB\s*(\d+)\s*F\b|(\d+)\s*(?:階|F\b))/i);
  return match ? (match[1] || match[2] ? -Number(match[1] || match[2]) : Number(match[3])) : null;
}

export function openSheetCompare(sheets, segments, filterLines) {
  const list = sheets.filter(sheet => sheet.kind !== 'table');
  if (list.length < 2) return;
  const m = modal({ title: '図の壁線を比較', wide: true,
    body: `<div class="field-inputs">${['基準図', '比較図'].map((name, i) =>
      `<section><label class="f">${name}<select class="in" data-plan="${i}">${list.map((s, n) =>
        `<option value="${n}" ${n === i ? 'selected' : ''}>${esc(s.title || '図 ' + (n + 1))}</option>`).join('')}</select></label>
        <canvas class="pdf-sheet" data-sheet="${i}" aria-label="${name}の基準点"></canvas></section>`).join('')}</div>
      <label class="row small"><input type="checkbox" data-same-floor>同じ階・同じ範囲の図です</label>
      <p class="small muted">柱の角など、両方の図で動かない点を同じ順に2点ずつタップしてください。</p>
      <p class="small" data-compare-status aria-live="polite"></p>
      <canvas class="pdf-sheet" data-compare-output hidden aria-label="図の重ね合わせ"></canvas>`,
    foot: '<button class="btn" data-close>閉じる</button>' });
  const find = selector => m.el.querySelector(selector);
  const picks = [0,1].map(i => find(`[data-plan="${i}"]`));
  const canvas = [0,1].map(i => find(`[data-sheet="${i}"]`));
  const points = [[], []], layers = [null, null];
  const confirmed = find('[data-same-floor]'), output = find('[data-compare-output]');
  const status = find('[data-compare-status]');
  function drawLines(ctx, layer, color) {
    ctx.beginPath();
    for (const [a, b, c, d] of layer) { ctx.moveTo(a, b); ctx.lineTo(c, d); }
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  function load(i) {
    const box = list[Number(picks[i].value)].box;
    const k = 760 / Math.max(0.001, box[2] - box[0], box[3] - box[1]);
    canvas[i].width = Math.max(1, Math.round((box[2] - box[0]) * k));
    canvas[i].height = Math.max(1, Math.round((box[3] - box[1]) * k));
    layers[i] = filterLines(segments, box).map(([a,b,c,d]) =>
      [(a-box[0])*k, (box[3]-b)*k, (c-box[0])*k, (box[3]-d)*k]);
  }
  function draw() {
    canvas.forEach((c, i) => {
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, c.width, c.height);
      drawLines(ctx, layers[i], i ? '#ac2b40' : '#185b87');
      points[i].forEach(([x, y], n) => {
        ctx.fillStyle = '#155746';
        ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill();
        ctx.font = '12px sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(String(n + 1), x - 3, y + 4);
      });
    });
    output.hidden = true;
    const floors = picks.map(p => drawingFloor(list[Number(p.value)].title));
    if (picks[0].value === picks[1].value) { status.textContent = '異なる図を選んでください。'; return; }
    if (floors.every(f => f !== null) && floors[0] !== floors[1]) { status.textContent = '図名に異なる階が記載されています。'; return; }
    if (!confirmed.checked || points.some(p => p.length < 2)) {
      status.textContent = `基準点 ${points[0].length}/2・比較点 ${points[1].length}/2`; return;
    }
    const matrix = alignPoints(points[1], points[0]);
    if (!matrix) { status.textContent = '基準点が近すぎます。選び直してください。'; return; }
    output.width = canvas[0].width; output.height = canvas[0].height;
    const ctx = output.getContext('2d');
    drawLines(ctx, layers[0], '#185b87');
    ctx.setTransform(...matrix);
    drawLines(ctx, layers[1], '#ac2b40');
    output.hidden = false;
    status.textContent = '青が基準図、赤が比較図です。';
  }
  picks.forEach((pick, i) => { pick.onchange = () => { points.forEach(p => { p.length = 0; }); confirmed.checked = false; load(i); draw(); }; });
  canvas.forEach((c, i) => { c.onclick = event => {
    const box = c.getBoundingClientRect();
    if (points[i].length === 2) points[i].length = 0;
    points[i].push([(event.clientX - box.left) * c.width / box.width, (event.clientY - box.top) * c.height / box.height]);
    draw();
  }; });
  confirmed.onchange = draw;
  load(0); load(1); draw();
}

export function showTakeoffTrace({ x, y, layers, joins = [], existing, candidate, summary, accept,
  acceptLabel = '候補を追加', existingLabel, patches = [], legend,
  title = '拾い直しの根拠', layerLabels = ['読めた線', '対象図の線', '区画エンジンに渡した線'] }) {
  const labels = layerLabels;
  let stage = labels.length - 1;
  return new Promise(resolve => {
    const m = modal({
      title, wide: true,
      body: `<p class="small">${esc(summary)}</p>${labels.length > 1 ? `<div class="seg" aria-label="表示する線">
        ${labels.map((label, i) => `<button type="button" data-trace-stage="${i}">${label}</button>`).join('')}
        </div>` : ''}<canvas class="pdf-sheet" width="640" height="460" data-trace-map aria-label="拾い直しの根拠図"></canvas>
        <p class="small muted">${esc(legend || `青：元の区画　緑：候補の輪郭${joins.length ? '　橙：補った継ぎ目・敷居' : ''}　十字：タップした位置`)}</p>`,
      foot: `<button class="btn" data-close>閉じる</button>${existingLabel ? `<button class="btn" data-trace-existing>${esc(existingLabel)}</button>` : ''}${accept ? `<button class="btn primary" data-trace-accept>${esc(acceptLabel)}</button>` : ''}`,
      onClose: () => resolve(false)
    });
    const canvas = m.el.querySelector('[data-trace-map]'), ctx = canvas.getContext('2d');
    const buttons = [...m.el.querySelectorAll('[data-trace-stage]')];
    const radius = candidate?.length
      ? Math.max(2, ...candidate.map(([a,b]) => Math.max(Math.abs(a-x),Math.abs(b-y)))) * 1.15
      : 5;
    const k = 210 / radius, toX = v => 320+(v-x)*k, toY = v => 230-(v-y)*k;
    const outline = (points, color, fill = false) => {
      if (!points?.length) return;
      ctx.beginPath();
      points.forEach(([a,b],i) => i ? ctx.lineTo(toX(a),toY(b)) : ctx.moveTo(toX(a),toY(b)));
      ctx.closePath();
      if (fill) { ctx.fillStyle = color; ctx.fill(); }
      else { ctx.lineWidth = 3; ctx.strokeStyle = color; ctx.stroke(); }
    };
    const draw = () => {
      buttons.forEach((button, i) => { button.classList.toggle('on', stage === i); button.setAttribute('aria-pressed', String(stage === i)); });
      ctx.clearRect(0,0,640,460);
      patches.forEach(({ poly, color }) => outline(poly, color, true));
      ctx.beginPath();
      for (const [a,b,c,d] of layers[stage]) {
        if (Math.max(a,c)<x-radius*1.55 || Math.min(a,c)>x+radius*1.55 ||
            Math.max(b,d)<y-radius*1.15 || Math.min(b,d)>y+radius*1.15) continue;
        ctx.moveTo(toX(a),toY(b)); ctx.lineTo(toX(c),toY(d));
      }
      ctx.strokeStyle = '#596575'; ctx.lineWidth = 1; ctx.stroke();
      if (Array.isArray(existing?.[0]?.[0])) existing.forEach(points => outline(points, '#175a98'));
      else outline(existing, '#175a98');
      outline(candidate, '#087950');
      if (stage === labels.length - 1 && joins.length) {
        ctx.beginPath();
        for (const {x1,y1,x2,y2} of joins) {
          ctx.moveTo(toX(x1),toY(y1)); ctx.lineTo(toX(x2),toY(y2));
          ctx.moveTo(toX(x2) + 4,toY(y2)); ctx.arc(toX(x2),toY(y2),4,0,Math.PI*2);
        }
        ctx.strokeStyle = '#bd4c00'; ctx.lineWidth = 3; ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(313,230); ctx.lineTo(327,230);
      ctx.moveTo(320,223); ctx.lineTo(320,237);
      ctx.strokeStyle = '#1b1e25'; ctx.lineWidth = 2; ctx.stroke();
    };
    buttons.forEach((button, i) => { button.onclick = () => { stage = i; draw(); }; });
    const add = m.el.querySelector('[data-trace-accept]');
    if (add) add.onclick = () => { resolve(true); m.close(); };
    const keep = m.el.querySelector('[data-trace-existing]');
    if (keep) keep.onclick = () => { resolve('existing'); m.close(); };
    draw();
  });
}
