import { findMaterials, materialCatalog, materialsByCategory } from './material-catalog.js';
import { IntakeGate } from './intake-gate.js';

const MAX_FILES = 10;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_PREVIEW_ENTITIES = 18000;
const records = new Map();
const picker = document.querySelector('#file-picker');
const dropzone = document.querySelector('#dropzone');
const select = document.querySelector('#drawing-select');
const count = document.querySelector('#file-count');
const statusMessage = document.querySelector('#status-message');
const emptyState = document.querySelector('#empty-state');
const resultCard = document.querySelector('#result-card');
const clearButton = document.querySelector('#clear-button');
const defaultHeight = document.querySelector('#default-height');
let active3DCandidate = null;
let active3DRecordId = null;
const preview = document.querySelector('#drawing-preview');
const previewEmpty = document.querySelector('#preview-empty');
let selectedId = '';
let serial = 0;
const intakeGate = new IntakeGate();
let focusedSymbolId = '';
const symbolPanel = document.createElement('section');
symbolPanel.className = 'symbol-panel';
symbolPanel.setAttribute('aria-labelledby', 'symbol-panel-title');
symbolPanel.innerHTML = '<div class="symbol-panel-heading"><div><h4 id="symbol-panel-title">家具・設備の形状候補</h4><p>図形のかたまりを拾う試験表示です。品名の判定・見積への反映はしません。</p></div></div><div class="symbol-candidates" role="status" aria-live="polite"></div>';
document.querySelector('.area-panel').after(symbolPanel);

const fmtNumber = n => new Intl.NumberFormat('ja-JP').format(n);
const formatSize = bytes => bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function setStatus(text, kind = '') {
  statusMessage.textContent = text;
  statusMessage.className = `status-message ${kind}`.trim();
}

function updateControls() {
  count.textContent = `${records.size} / ${MAX_FILES}`;
  select.disabled = records.size === 0;
  clearButton.disabled = records.size === 0;
  if (records.size === 0) {
    select.replaceChildren(new Option('図面を追加してください', ''));
    selectedId = '';
    resultCard.hidden = true;
    emptyState.hidden = false;
    drawEmpty();
  } else {
    emptyState.hidden = true;
    resultCard.hidden = false;
  }
}

function isSupported(file) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  return extension === 'dxf' || extension === 'jww';
}

async function inspectFile(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  if (file.size === 0) throw new Error('ファイルが空です。');
  if (file.size > MAX_FILE_BYTES) throw new Error('25MBを超えるファイルはこの試作では扱えません。');
  if (extension !== 'dxf' && extension !== 'jww') throw new Error('DXFとJWW以外の形式には対応していません。');
  const buffer = await file.arrayBuffer();
  const id = `parse-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve, reject) => {
    const worker = new Worker('/src/reader-worker.js', { type: 'module' });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error('読み込みに時間がかかりすぎたため中断しました。ファイルを小さくしてお試しください。'));
    }, 90000);
    const finish = () => { clearTimeout(timer); worker.terminate(); };
    worker.onmessage = event => {
      finish();
      if (event.data?.id !== id) { reject(new Error('読み込み結果が一致しません。')); return; }
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data.result);
    };
    worker.onerror = () => { finish(); reject(new Error('図面解析を開始できませんでした。対応形式か確認してください。')); };
    worker.postMessage({ id, format: extension, buffer, size: file.size }, [buffer]);
  });
}
async function addFiles(fileList) {
  const incoming = [...fileList];
  if (!incoming.length) return;
  const ticket = intakeGate.reserve(records.size, MAX_FILES, incoming.length);
  if (ticket.acceptedCount <= 0) {
    setStatus(`上限は${MAX_FILES}図面です。不要な図面を削除してから追加してください。`, 'error');
    return;
  }
  const accepted = incoming.slice(0, ticket.acceptedCount);
  let added = 0, failed = ticket.rejectedCount;
  for (const file of accepted) {
    if (!intakeGate.consume(ticket.generation)) return;
    if (!isSupported(file)) {
      failed++;
      continue;
    }
    const id = `drawing-${++serial}`;
    const record = { id, name: file.name, size: file.size, state: 'loading', result: null, error: '', wallHeights: {}, workSelections: {} };
    records.set(id, record);
    refreshSelect(id);
    setStatus(`読み込み中：${file.name}`, 'loading');
    updateControls();
    try {
      record.result = await inspectFile(file);
      if (!intakeGate.isCurrent(ticket.generation) || !records.has(id)) return;
      record.state = 'ready';
      added++;
    } catch (error) {
      if (!intakeGate.isCurrent(ticket.generation) || !records.has(id)) return;
      record.state = 'error';
      record.error = error instanceof Error ? error.message : '読み込みに失敗しました。';
      failed++;
    }
    refreshSelect(selectedId || id);
    if (!selectedId) selectedId = id;
    renderSelected();
  }
  if (incoming.length > accepted.length) failed += incoming.length - accepted.length;
  updateControls();
  const message = `${added}件を読み込みました${failed ? `。${failed}件は未対応または読み込みできませんでした。` : '。'}`;
  setStatus(message, failed ? 'warning' : 'success');
}

function refreshSelect(preferId = selectedId) {
  const options = [...records.values()].map(item => {
    const marker = item.state === 'loading' ? '（読み込み中）' : item.state === 'error' ? '（読込失敗）' : '';
    return new Option(`${item.name}${marker}`, item.id);
  });
  select.replaceChildren(...options);
  if (preferId && records.has(preferId)) {
    select.value = preferId;
    selectedId = preferId;
  }
}

function renderSelected() {
  const record = records.get(selectedId);
  if (!record) return;
  emptyState.hidden = true;
  resultCard.hidden = false;
  document.querySelector('#result-name').textContent = record.name;
  document.querySelector('#result-format').textContent = record.result?.format ?? (record.name.split('.').pop().toUpperCase());
  const resultStatus = document.querySelector('#result-status');
  if (record.state === 'loading') resultStatus.textContent = '読み込み中';
  else if (record.state === 'error') resultStatus.textContent = '読み込み失敗';
  else if (record.result?.loadStatus === 'loaded') {
    const conversion = { complete: '図形変換完了', partial: '図形変換は一部', failed: '図形変換失敗', not_available: '図形変換なし' }[record.result.conversionStatus] ?? '図形変換状態不明';
    const candidate = { provisional: '候補は未分類', incomplete: '候補抽出は未完了', withheld: '候補は未評価', complete: '候補抽出済み' }[record.result.candidateStatus] ?? '候補状態不明';
    resultStatus.textContent = `ファイル読込成功 · ${conversion} · ${candidate}`;
  } else resultStatus.textContent = record.result.status;
  resultStatus.className = `result-status ${record.state}`;
  const metrics = document.querySelector('#metrics');
  metrics.replaceChildren();
  const metricItems = record.result ? [
    ['要素数', fmtNumber(record.result.entityCount), '件'],
    ['レイヤー', fmtNumber(record.result.layerCount), '個'],
    ['ファイル', formatSize(record.result.size), ''],
    ['プレビューできる図形', fmtNumber(record.result.geometryCount), '件']
  ] : [['ファイル', formatSize(record.size), ''], ['状態', '読込失敗', '']];
  for (const [label, value, suffix] of metricItems) {
    const item = document.createElement('div');
    item.className = 'metric';
    const name = document.createElement('span'); name.textContent = label;
    const valueNode = document.createElement('strong'); valueNode.textContent = value;
    const unit = document.createElement('small'); unit.textContent = suffix;
    item.append(name, valueNode, unit); metrics.append(item);
  }
  document.querySelector('#layer-count').textContent = record.result ? `${fmtNumber(record.result.layerCount)}レイヤー` : '詳細なし';
  renderDiagnostics(record);
  renderCounts(record);
  focusedSymbolId = '';
  drawPreview(record.result?.previewGeometry ?? [], record.result?.previewTexts ?? [], record.result?.symbolReview?.candidates ?? [], record.result?.previewBounds ?? null);
  renderAreas(record);
  renderSymbols(record);
}


function renderAreas(record) {
  if(active3DCandidate && active3DRecordId!==record.id){active3DCandidate=null;active3DRecordId=null;document.querySelector('#drawn-room-preview').hidden=true;document.querySelector('.room-model').hidden=false;document.querySelector('#room-preview-title').textContent='壁紙・床材を部屋に反映';document.querySelector('.sample-badge').textContent='見本の部屋';}
  const target = document.querySelector('#area-candidates'); target.replaceChildren();
  const candidates = record.result?.candidates ?? [];
  if(record.result?.boundarySearchIncomplete){const warning=document.createElement('p');warning.className='area-limit-warning';warning.textContent='線分の接続確認が未完了のため、線分から作る区画候補は表示を保留しました。閉じたポリライン候補がある場合のみ別に表示しています。';target.append(warning);}
  if (!candidates.length) {
    const p = document.createElement('p'); p.className='area-empty';
    p.textContent = record.result?.boundarySearchIncomplete ? '接続処理が未完了のため、線分由来の候補を確定表示していません。' : record.result?.unitsKnown ? '条件に合う候補はありません。家具らしい輪郭や小さい形などを除外しました。' : record.result?.format?.startsWith('JWW') ? 'JWWの図形は読み込みましたが、mm実寸と縮尺を確認できないため面積を計算していません。' : '図面単位・縮尺が確認できないため、面積を計算していません。'; target.append(p); return;
  }
  const stitchedCount=candidates.filter(c=>c.source==='stitched_line_loop').length;
  if(stitchedCount){const note=document.createElement('p');note.className='area-limit-warning';note.textContent=`${stitchedCount}件は線分の端点をつないで作った候補です。壁が途中で交差するだけの場所や欠落線は補えず、部屋として正しいか未確認です。`;target.append(note);}
  for (const c of candidates) {
    const height = record.wallHeights[c.index] ?? (Number(defaultHeight.value) || 2.4);
    const card=document.createElement('article'); card.className='area-card';
    const title=document.createElement('h5'); title.textContent=`確認候補 ${c.index} · レイヤー ${c.layer}`;
    const stats=document.createElement('p'); stats.textContent=`床 ${c.areaM2.toFixed(2)} m²　／　天井 ${c.areaM2.toFixed(2)} m²　／　壁 ${(c.perimeterM*height).toFixed(2)} m²`;
    const label=document.createElement('label'); label.textContent='この区画の壁高さ（m） ';
    const input=document.createElement('input'); input.type='number'; input.min='0.1'; input.step='0.1'; input.value=height; input.setAttribute('aria-label',`候補${c.index}の壁高さ`);
    input.addEventListener('input',()=>{ const value=Number(input.value); if(value>0){record.wallHeights[c.index]=value; if(active3DCandidate?.index===c.index) draw3DRoom(c,value); stats.textContent=`床 ${c.areaM2.toFixed(2)} m²　／　天井 ${c.areaM2.toFixed(2)} m²　／　壁 ${(c.perimeterM*value).toFixed(2)} m²`; const summary=card.querySelector('.work-summary'); if(summary) summary.textContent=describeSelectedWork(record.workSelections[c.index]??{},c,value); }});
    const score=document.createElement('small'); score.textContent=`形状上の目安 ${c.score}/100（正解率ではありません）`; const previewButton=document.createElement('button'); previewButton.type='button'; previewButton.className='apply-material'; previewButton.textContent='この区画を3D表示'; previewButton.addEventListener('click',()=>{active3DCandidate=c;active3DRecordId=record.id;draw3DRoom(c,record.wallHeights[c.index] ?? Number(input.value) ?? 2.4);}); label.append(input); card.append(title,stats,label,score,previewButton,buildWorkSelector(record,c)); target.append(card);
  }
  if(record.result?.truncated){ const warning=document.createElement('p'); warning.className='area-limit-warning'; warning.textContent=`表示上限により${record.result.omittedCount}件を省略しました。結果は全件ではありません。`; target.append(warning); }
  if(record.result?.excluded?.length){ const details=document.createElement('details'); const summary=document.createElement('summary'); summary.textContent=`除外した輪郭を見る（${record.result.excluded.length}件）`; const list=document.createElement('ul'); for(const x of record.result.excluded){const li=document.createElement('li');li.textContent=`${x.layer}：${x.reason}`;list.append(li);} details.append(summary,list);target.append(details); }
}
defaultHeight.addEventListener('input',()=>{const record=records.get(selectedId); if(record) renderAreas(record); if(active3DCandidate) draw3DRoom(active3DCandidate,Number(defaultHeight.value)||2.4);});

function buildWorkSelector(record,c){
 const fieldset=document.createElement('fieldset');fieldset.className='work-selector';
 const legend=document.createElement('legend');legend.textContent='この区画の工事内容';fieldset.append(legend);
 const tasks=[['floor-remove','既存床材を撤去'],['floor-install','新しい床材を施工'],['wall-remove','既存壁紙を撤去'],['wall-install','新しい壁紙を施工'],['ceiling-remove','既存天井仕上げを撤去'],['ceiling-install','新しい天井仕上げを施工']];
 const state=record.workSelections[c.index]??(record.workSelections[c.index]={});
 for(const [key,text] of tasks){const label=document.createElement('label');const box=document.createElement('input');box.type='checkbox';box.checked=Boolean(state[key]);box.addEventListener('change',()=>{state[key]=box.checked;summary.textContent=describeSelectedWork(state,c);});label.append(box,document.createTextNode(text));fieldset.append(label);}
 const summary=document.createElement('p');summary.className='work-summary';summary.textContent=describeSelectedWork(state,c,record.wallHeights[c.index]??(Number(defaultHeight.value)||2.4));fieldset.append(summary);return fieldset;
}
function describeSelectedWork(state,c,height=Number(defaultHeight.value)||2.4){
 const floor=Number(c.areaM2).toFixed(2),wall=(Number(c.perimeterM)*height).toFixed(2),items=[];
 if(state['floor-remove'])items.push(`床撤去 ${floor} m²`);if(state['floor-install'])items.push(`床施工 ${floor} m²（${document.querySelector('#preview-floor-material').value}）`);
 if(state['wall-remove'])items.push(`壁紙撤去 ${wall} m²`);if(state['wall-install'])items.push(`壁紙施工 ${wall} m²（${document.querySelector('#preview-wall-material').value}）`);
 if(state['ceiling-remove'])items.push(`天井撤去 ${floor} m²`);if(state['ceiling-install'])items.push(`天井施工 ${floor} m²`);
 return items.length?`選択内容：${items.join(' ／ ')}`:'工事内容は未選択です。';
}

function renderDiagnostics(record) {
  const list = document.querySelector('#diagnostics');
  list.replaceChildren();
  const messages = record.error ? [record.error] : [...(record.result?.diagnostics ?? []), '候補の読み込み確認であり、部屋・器具の認識精度や数量の正確さを示すものではありません。'];
  for (const message of messages) {
    const li = document.createElement('li');
    li.textContent = message;
    list.append(li);
  }
}

function renderCounts(record) {
  const target = document.querySelector('#entity-counts');
  target.replaceChildren();
  const counts = record.result?.counts ?? {};
  const keys = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  if (!keys.length) {
    const p = document.createElement('p'); p.textContent = record.error || '件数はありません。'; target.append(p); return;
  }
  for (const key of keys) {
    const row = document.createElement('div'); row.className = 'entity-count-row';
    const type = document.createElement('span'); type.textContent = key;
    const total = document.createElement('b'); total.textContent = fmtNumber(counts[key]);
    row.append(type, total); target.append(row);
  }
}

function renderSymbols(record) {
  const target = symbolPanel.querySelector('.symbol-candidates');
  target.replaceChildren();
  const scan = record.result?.symbolReview;
  if (record.state === 'loading') {
    const p = document.createElement('p'); p.className = 'symbol-empty'; p.textContent = '図面の読み込み後に形状候補を確認します。'; target.append(p); return;
  }
  if (record.state === 'error') {
    const p = document.createElement('p'); p.className = 'symbol-empty'; p.textContent = '図面を読み込めなかったため、家具・設備候補は確認できません。'; target.append(p); return;
  }
  if (!scan || scan.status === 'withheld') {
    const p = document.createElement('p'); p.className = 'symbol-empty';
    p.textContent = scan?.reason?.startsWith('jww')
      ? '未評価：JWWの縮尺確認とブロック内部の展開が必要です。候補0件という意味ではありません。'
      : '未評価：図面の単位が確認できないため、候補抽出を止めました。候補0件という意味ではありません。';
    target.append(p); return;
  }
  if (scan.status === 'incomplete') {
    const p = document.createElement('p'); p.className = 'symbol-warning';
    p.textContent = scan.reason === 'line_limit'
      ? `抽出未完了：入力線分が上限を超えています。全${fmtNumber(scan.sourceLineCount)}本を判定していません。`
      : scan.reason === 'unsupported_lines'
        ? `抽出未完了：座標不正・傾斜線など対象外の線分${fmtNumber(scan.unsupportedLineCount)}本があります。表示候補は全図面を網羅しません。`
        : '抽出未完了：処理上限に達したため、一部の図形を確認できていません。候補数は未確定です。';
    target.append(p);
  }
  if (scan.source === 'jww_expanded_dxf_lines') {
    const note = document.createElement('p'); note.className = 'symbol-warning';
    const scaleNote = scan.scaleDenominator
      ? `図面内の1:${scan.scaleDenominator}表記を候補の大きさ判定だけに仮使用（実寸未確認。面積・見積には不使用）。`
      : '縮尺表記がないか複数のため、候補の寸法は未確認（面積・見積には不使用）。';
    note.textContent = `JWWをブロック展開して形状候補を抽出しています。${scaleNote}幅の条件で形を絞り、短い線分${fmtNumber(scan.excludedShortLineCount ?? 0)}本を除外しました。細かい形を見落とす場合があります。候補は未分類で、正解ラベルではありません。`;
    target.append(note);
  }
  if (scan.excludedFrameCandidateCount) {
    const note = document.createElement('p'); note.className = 'symbol-warning';
    note.textContent = `図面全体の外枠と重なる形状${fmtNumber(scan.excludedFrameCandidateCount)}件は、家具・設備の候補から外しました。`;
    target.append(note);
  }
  if (scan.excludedDenseRegionCandidateCount) {
    const note = document.createElement('p'); note.className = 'symbol-warning';
    note.textContent = `内側に線が密集する図面領域らしい形状${fmtNumber(scan.excludedDenseRegionCandidateCount)}件は、器具候補から外しました。`;
    target.append(note);
  }
  if (!scan.candidates.length) {
    const p = document.createElement('p'); p.className = 'symbol-empty';
    p.textContent = scan.source === 'jww_expanded_dxf_lines'
      ? 'この条件では家具・設備らしい形状を候補として残せませんでした。候補0件は、図面に家具・設備がないことや、見落としがないことを意味しません。'
      : 'この条件では形状候補が出ませんでした。ブロック参照や別形式の要素は対象外の場合があります。';
    target.append(p); return;
  }
  const note = document.createElement('p'); note.className = 'symbol-warning';
  note.textContent = scan.source === 'jww_expanded_dxf_lines'
    ? '未分類の形状候補です。家具・設備かどうかは未確認で、見積には反映しません。赤枠を押すと図面上で拡大します。'
    : 'DXFの申告単位を仮に使った未分類候補です。縮尺未確認のため、寸法・候補数は暫定です。赤枠を押すと図面上で拡大します。';
  target.append(note);
  const displayCandidates = scan.candidates.slice(0, 100);
  if (scan.candidates.length > displayCandidates.length) {
    const cap = document.createElement('p'); cap.className = 'symbol-warning';
    cap.textContent = `画面表示上限のため、抽出済み候補${fmtNumber(scan.candidates.length - displayCandidates.length)}件は一覧に出していません。`;
    target.append(cap);
  }
  for (const candidate of displayCandidates) {
    const card = document.createElement('article'); card.className = 'symbol-card';
    const title = document.createElement('h5'); title.textContent = `形状候補 ${candidate.id.replace('shape-', '')}`;
    const stats = document.createElement('p'); stats.textContent = `寸法目安 ${candidate.shortMm} × ${candidate.longMm} mm · 線 ${candidate.lineCount}本`;
    const evidence = document.createElement('small'); evidence.textContent = candidate.reviewFlags?.includes('possible_sheet_border') ? `用紙枠の可能性あり · 未分類／家具設備か未確認` : `${candidate.similarSizeCount > 1 ? `近い寸法の形が${candidate.similarSizeCount}件` : `接続の目安 ${Math.round(candidate.endpointJoinRatio * 100)}%`} · 未分類／正解未確認`;
    const button = document.createElement('button'); button.type = 'button'; button.className = 'symbol-focus-button'; button.textContent = '図面で見る';
    button.setAttribute('aria-label', `形状候補 ${candidate.id.replace('shape-', '')} を図面で見る`);
    button.addEventListener('click', () => {
      focusedSymbolId = candidate.id;
      drawPreview(record.result?.previewGeometry ?? [], record.result?.previewTexts ?? [], scan.candidates, record.result?.previewBounds ?? null);
    });
    card.append(title, stats, evidence, button); target.append(card);
  }
}

function pointList(entity) {
  if (entity.type === 'LINE' && entity.start && entity.end) return [entity.start, entity.end];
  if (entity.type === 'CIRCLE' && entity.center && Number.isFinite(entity.radius)) {
    return Array.from({ length: 32 }, (_, i) => { const angle = i * Math.PI * 2 / 32; return { x: entity.center.x + Math.cos(angle) * entity.radius, y: entity.center.y + Math.sin(angle) * entity.radius }; });
  }
  if (entity.type === 'ARC' && entity.center && Number.isFinite(entity.radius)) {
    const start = (entity.startAngle ?? 0) * Math.PI / 180;
    let sweep = Number.isFinite(entity.sweepAngle) ? entity.sweepAngle * Math.PI / 180 : ((entity.endAngle ?? 360) * Math.PI / 180) - start;
    if (!Number.isFinite(entity.sweepAngle) && sweep <= 0) sweep += Math.PI * 2;
    const steps = Math.max(2, Math.min(64, Math.ceil(Math.abs(sweep) / (Math.PI / 12))));
    const minor = entity.radius * Math.max(0, Math.min(1, entity.flatness ?? 1));
    const rotation = entity.rotationAngle ?? 0, cosine = Math.cos(rotation), sine = Math.sin(rotation);
    return Array.from({ length: steps + 1 }, (_, i) => { const angle = start + sweep * i / steps, x = entity.radius * Math.cos(angle), y = minor * Math.sin(angle); return { x: entity.center.x + x * cosine - y * sine, y: entity.center.y + x * sine + y * cosine }; });
  }
  if (entity.type === 'SOLID' && Array.isArray(entity.points)) return entity.points;
  if (entity.type === 'LWPOLYLINE' && Array.isArray(entity.points)) return entity.points.filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
  if ((entity.type === 'line' || entity.type === 'LINE' || entity.type === 'sen') && entity.start && entity.end) return [entity.start, entity.end];
  return [];
}

function drawEmpty() {
  const ctx = preview.getContext('2d');
  preview.width = 1; preview.height = 1;
  if (ctx) ctx.clearRect(0, 0, 1, 1);
}

function drawPreview(entities, texts = [], symbols = [], previewBounds = null) {
  const rect = preview.getBoundingClientRect();
  const width = Math.max(300, rect.width || 640), height = Math.max(260, Math.min(560, width * 0.62));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  preview.width = Math.round(width * dpr); preview.height = Math.round(height * dpr);
  preview.style.height = `${height}px`;
  const ctx = preview.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, width, height);
  const geometry = entities.slice(0, MAX_PREVIEW_ENTITIES);
  const paths = geometry.map(entity => ({ entity, points: pointList(entity) })).filter(item => item.points.length >= 2);
  const allPoints = paths.flatMap(path => path.points).filter(point => Number.isFinite(point.x) && Number.isFinite(point.y));
  for (const label of texts) if (Number.isFinite(label.x) && Number.isFinite(label.y)) allPoints.push({x:label.x,y:label.y});
  for (const candidate of symbols) if (candidate.bbox) allPoints.push({x:candidate.bbox.minX,y:candidate.bbox.minY},{x:candidate.bbox.maxX,y:candidate.bbox.maxY});
  if (previewBounds && [previewBounds.minX, previewBounds.minY, previewBounds.maxX, previewBounds.maxY].every(Number.isFinite)) {
    allPoints.push({x:previewBounds.minX,y:previewBounds.minY},{x:previewBounds.maxX,y:previewBounds.maxY});
  }
  if (!allPoints.length) {
    previewEmpty.hidden = false;
    document.querySelector('#preview-caption').textContent = '線を描けません';
    return;
  }
  previewEmpty.hidden = true;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const point of allPoints) {
    minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
  }
  const focused = symbols.find(candidate => candidate.id === focusedSymbolId);
  if (focused?.bbox) {
    const cx = (focused.bbox.minX + focused.bbox.maxX) / 2, cy = (focused.bbox.minY + focused.bbox.maxY) / 2;
    const spanX = Math.max(focused.bbox.maxX - focused.bbox.minX, 1), spanY = Math.max(focused.bbox.maxY - focused.bbox.minY, 1);
    minX = cx - spanX * 3; maxX = cx + spanX * 3; minY = cy - spanY * 3; maxY = cy + spanY * 3;
  }
  const spanX = Math.max(maxX - minX, 1), spanY = Math.max(maxY - minY, 1);
  const margin = 22, scale = Math.min((width - margin * 2) / spanX, (height - margin * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2, offsetY = (height - spanY * scale) / 2;
  ctx.strokeStyle = '#b8f2d1'; ctx.lineWidth = 1.4; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  for (const path of paths) {
    path.points.forEach((point, index) => {
      const x = offsetX + (point.x - minX) * scale;
      const y = height - offsetY - (point.y - minY) * scale;
      if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    if (path.entity.closed || path.entity.type === 'CIRCLE' || path.entity.type === 'SOLID') ctx.closePath();
  }
  ctx.stroke();
  let drawnTexts=0;
  for(const label of texts){
    if(!Number.isFinite(label.x)||!Number.isFinite(label.y)||typeof label.text!=='string')continue;
    const x=offsetX+(label.x-minX)*scale,y=height-offsetY-(label.y-minY)*scale;
    ctx.fillStyle='#ffe08a';ctx.font=`${Math.max(6,Math.min(18,(label.height||8)*scale))}px system-ui,sans-serif`;
    ctx.fillText(label.text.slice(0,512),x,y);drawnTexts++;
  }
  for(const candidate of symbols){
    const b=candidate.bbox;if(!b)continue;
    const x=offsetX+(b.minX-minX)*scale,y=height-offsetY-(b.maxY-minY)*scale;
    const w=Math.max(2,(b.maxX-b.minX)*scale),h=Math.max(2,(b.maxY-b.minY)*scale);
    const active=candidate.id===focusedSymbolId;ctx.strokeStyle=active?'#ffdd55':'#ff786e';ctx.lineWidth=active?2.5:1.5;ctx.setLineDash(active?[]:[4,3]);ctx.strokeRect(x,y,w,h);ctx.setLineDash([]);
    ctx.fillStyle=active?'#ffdd55':'#ff786e';ctx.font='bold 11px system-ui,sans-serif';ctx.fillText(candidate.id.slice(-3),x+2,y+12);
  }
  document.querySelector('#preview-caption').textContent = `${fmtNumber(paths.length)}要素を表示${geometry.length > MAX_PREVIEW_ENTITIES ? `（簡易表示の上限 ${fmtNumber(MAX_PREVIEW_ENTITIES)}件）` : ''}`;
  if(drawnTexts)document.querySelector('#preview-caption').textContent+=`・文字${fmtNumber(drawnTexts)}件`;
}

picker.addEventListener('change', event => {
  addFiles(event.target.files);
  picker.value = '';
});
select.addEventListener('change', () => { selectedId = select.value; renderSelected(); });
clearButton.addEventListener('click', () => { intakeGate.clear(); records.clear(); selectedId = ''; updateControls(); setStatus('図面を削除しました。ファイルはサイトへ送信されていません。'); });
for (const eventName of ['dragenter', 'dragover']) dropzone.addEventListener(eventName, event => { event.preventDefault(); dropzone.classList.add('dragging'); });
for (const eventName of ['dragleave', 'drop']) dropzone.addEventListener(eventName, event => { event.preventDefault(); dropzone.classList.remove('dragging'); });
dropzone.addEventListener('drop', event => addFiles(event.dataTransfer.files));
window.addEventListener('resize', () => { const record = records.get(selectedId); if (record) { drawPreview(record.result?.previewGeometry ?? [],record.result?.previewTexts ?? [],record.result?.symbolReview?.candidates ?? [],record.result?.previewBounds ?? null); renderAreas(record); } });
updateControls();
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}


const materialForm=document.querySelector('#material-search-form');
materialForm.addEventListener('submit',event=>{
  event.preventDefault();
  const q=document.querySelector('#material-query').value;
  const target=document.querySelector('#material-results'); target.replaceChildren();
  const matches=findMaterials(q);
  if(!String(q).normalize('NFKC').trim()){const p=document.createElement('p');p.textContent='品番または商品名を入力してください。';target.append(p);return;}
  if(!matches.length){const p=document.createElement('p');p.textContent='登録済みカタログでは見つかりませんでした。下の公式サイトで品番を検索してください。';const a=document.createElement('a');a.href='https://www.sangetsu.co.jp/product/';a.target='_blank';a.rel='noopener noreferrer';a.textContent='サンゲツ公式 商品検索へ';target.append(p,a);return;}
  for(const item of matches){const card=document.createElement('article');card.className='material-result';const title=document.createElement('h3');title.textContent=`${item.sku} · ${item.category}`;const name=document.createElement('p');name.textContent=item.name;const note=document.createElement('p');note.textContent=`${item.catalog}／${item.note}`;const apply=document.createElement('button');apply.type='button';apply.className='apply-material';apply.textContent='この商品を部屋に反映';apply.addEventListener('click',()=>applyMaterial(item));const link=document.createElement('a');link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='メーカー公式の商品情報を見る';card.append(title,name,note,apply,link);target.append(card);}
});

function applyMaterial(item){
 const isWall=item.category==='壁紙';
 const select=document.querySelector(isWall?'#preview-wall-material':'#preview-floor-material');
 if(![...select.options].some(o=>o.value===item.sku))return;
 select.value=item.sku;select.dispatchEvent(new Event('change'));
 document.querySelector('.room-preview-panel').scrollIntoView({behavior:'smooth',block:'center'});
}
function updateRoomMaterialPreview(){
 const wall=document.querySelector('#preview-wall-material'),floor=document.querySelector('#preview-floor-material');
 document.querySelector('#preview-wall-label').textContent=`壁紙：${wall.value}`;
 document.querySelector('#preview-floor-label').textContent=`床材：${floor.value}`;
 document.querySelectorAll('.material-wall').forEach(el=>el.dataset.sku=wall.value);
 document.querySelector('.material-floor').dataset.sku=floor.value;
 applySampleFinish(document.querySelectorAll('.material-wall'),materialCatalog.find(item=>item.sku===wall.value));
 applySampleFinish([document.querySelector('.material-floor')],materialCatalog.find(item=>item.sku===floor.value));
}
function applySampleFinish(elements,item){
 const palette=item?.preview;if(!palette)return;
 const base=palette.base??'#e8e1d8',line=palette.line??'#aaa094';
 let image='none',size='auto';
 if(palette.pattern==='mosaic'){
  image=`linear-gradient(45deg,transparent 46%,${line} 47%,${line} 52%,transparent 53%),linear-gradient(-45deg,transparent 46%,${line} 47%,${line} 52%,transparent 53%)`;
  size='24px 24px';
 }else if(palette.pattern==='plaster'){
  image=`repeating-linear-gradient(175deg,transparent 0 10px,${line}33 11px,transparent 13px)`;
  size='32px 32px';
 }else{
  image=`radial-gradient(${line} 0.7px,transparent 0.9px),linear-gradient(140deg,${base},${line}33)`;
  size='6px 6px,100% 100%';
 }
 for(const element of elements){if(!element)continue;element.style.backgroundColor=base;element.style.backgroundImage=image;element.style.backgroundSize=size;}
}
function refreshDrawnMaterialPreview(){
 const record=records.get(active3DRecordId);
 if(record&&active3DCandidate)draw3DRoom(active3DCandidate,record.wallHeights[active3DCandidate.index]??(Number(defaultHeight.value)||2.4));
}
document.querySelector('#preview-wall-material').addEventListener('change',()=>{updateRoomMaterialPreview();const r=records.get(selectedId);if(r)renderAreas(r);refreshDrawnMaterialPreview();});
document.querySelector('#preview-floor-material').addEventListener('change',()=>{updateRoomMaterialPreview();const r=records.get(selectedId);if(r)renderAreas(r);refreshDrawnMaterialPreview();});
function populateMaterialSelects(){
 for(const [category,selector] of [['壁紙','#preview-wall-material'],['床材','#preview-floor-material']]){
  const control=document.querySelector(selector),items=materialsByCategory(category);
  const options=items.map(item=>new Option(`${item.sku} · ${item.name}`,item.sku));
  control.replaceChildren(...options);
  if(items.length)control.value=items[0].sku;
 }
}
populateMaterialSelects();
updateRoomMaterialPreview();

function draw3DRoom(candidate,heightMeters=2.4){
 const canvas=document.querySelector('#drawn-room-preview'),sample=document.querySelector('.room-model'),stage=document.querySelector('.room-stage');
 if(!candidate?.pointsM?.length||!(heightMeters>0)) return;
 sample.hidden=true;canvas.hidden=false;canvas.width=Math.max(300,stage.clientWidth*2);canvas.height=stage.clientHeight*2;canvas.style.width='100%';canvas.style.height='100%';
 const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height,pts=candidate.pointsM;
 const iso=p=>({x:(p.x-p.y)*0.7071,y:(p.x+p.y)*0.4082});const flat=pts.map(iso);
 const minX=Math.min(...flat.map(p=>p.x)),maxX=Math.max(...flat.map(p=>p.x)),minY=Math.min(...flat.map(p=>p.y)),maxY=Math.max(...flat.map(p=>p.y));
 const scale=Math.min((w-100)/(maxX-minX||1),(h-100)/((maxY-minY)+heightMeters||1));const cx=w/2,base=h*.75;
 const project=(p,z=0)=>{const q=iso(p);return{x:cx+(q.x-(minX+maxX)/2)*scale,y:base+(q.y-(minY+maxY)/2)*scale-z*scale};};
 ctx.fillStyle='#edf3ef';ctx.fillRect(0,0,w,h);
 const wallSku=document.querySelector('#preview-wall-material').value,floorSku=document.querySelector('#preview-floor-material').value;
 const wallPattern=ctx.createPattern(makeTexture('#e5ded4','#bfb4a6',wallSku,'wall'), 'repeat');
 const floorPattern=ctx.createPattern(makeTexture('#b99776','#8a684a',floorSku,'floor'), 'repeat');
 for(let i=0;i<pts.length;i++){
  const a=pts[i],b=pts[(i+1)%pts.length],face=[project(a),project(b),project(b,heightMeters),project(a,heightMeters)];
  ctx.beginPath();face.forEach((p,j)=>j?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fillStyle=wallPattern;ctx.fill();ctx.strokeStyle='#536359';ctx.lineWidth=2;ctx.stroke();
 }
 const floor=pts.map(p=>project(p));ctx.beginPath();floor.forEach((p,j)=>j?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fillStyle=floorPattern;ctx.fill();ctx.strokeStyle='#45574d';ctx.lineWidth=3;ctx.stroke();
 ctx.fillStyle='rgba(255,255,255,.92)';ctx.fillRect(14,h-58,Math.min(w-28,430),44);ctx.fillStyle='#21332a';ctx.font='bold 20px system-ui,sans-serif';ctx.fillText(`壁紙 ${wallSku}　／　床材 ${floorSku}`,24,h-29);
 document.querySelector('#room-preview-title').textContent=`図面の区画候補 ${candidate.index} を立体表示`;
 document.querySelector('.sample-badge').textContent='区画候補（簡易表示）';
}
function makeTexture(bg,line,sku,kind){
 const material=materialCatalog.find(item=>item.sku===sku),palette=material?.preview??{},pattern=palette.pattern??(kind==='floor'?'mosaic':'stone');
 const c=document.createElement('canvas'),size=pattern==='mosaic'?48:32;c.width=c.height=size;const x=c.getContext('2d');x.fillStyle=palette.base??bg;x.fillRect(0,0,size,size);x.strokeStyle=palette.line??line;x.globalAlpha=.55;x.lineWidth=1;
 if(pattern==='mosaic'){const tile=12;for(let y=0;y<size;y+=tile)for(let px=0;px<size;px+=tile){x.fillStyle=((px/tile+y/tile)%2)?(palette.line??'#84664d'):(palette.base??'#b99776');x.fillRect(px+1,y+1,tile-2,tile-2);}x.strokeStyle=palette.line??'#84664d';x.strokeRect(0,0,size,size);}
 else if(pattern==='plaster'){x.globalAlpha=.16;x.fillStyle=palette.line??line;for(let py=5;py<size;py+=11)for(let px=(py%2?3:8);px<size;px+=13)x.fillRect(px,py,4,1);x.strokeStyle=palette.line??line;x.globalAlpha=.3;x.beginPath();x.moveTo(0,24);x.lineTo(32,22);x.moveTo(0,8);x.lineTo(32,10);x.stroke();}
 else{x.globalAlpha=.18;x.fillStyle=palette.line??line;for(let py=3;py<size;py+=7)for(let px=(py%2?3:7);px<size;px+=9)x.fillRect(px,py,1.5,1.5);x.strokeStyle=palette.line??line;x.globalAlpha=.25;x.beginPath();for(let py=9;py<size;py+=16){x.moveTo(0,py);x.lineTo(size,py-2);}x.stroke();}
 return c;
}
