import { parseDxfText } from '/readers/dxf/dxf-core.js';
import { collectJwwDocument } from '/readers/jww/ezjww-adapter.js';
import { classifyRoomBoundaryCandidates } from '/readers/dxf/room-boundary-candidates.js';
import { stitchWallLineLoops } from '/readers/dxf/stitch-wall-lines.js';
import { dxfMetersPerUnit, extractSymbolShapeCandidates } from '/readers/dxf/symbol-clusters.js';

const MAX_PREVIEW_ENTITIES = 18000;
let jwwWasmPromise;

async function parseJww(buffer, size) {
  jwwWasmPromise ??= import('/vendor/ezjww/ezjww_wasm.js').then(async wasm => {
    await wasm.default({ module_or_path: new URL('/vendor/ezjww/ezjww_wasm_bg.wasm', self.location.href) });
    return wasm;
  });
  const wasm = await jwwWasmPromise;
  const bytes = new Uint8Array(buffer);
  const document = wasm.readDocument(bytes);
  let convertedDocument = null;
  let conversionError = null;
  try {
    // ezjww's shipped WASM binding accepts positional arguments, not an options object.
    convertedDocument = wasm.readDxfDocument(bytes, true, 32);
  } catch {
    conversionError = 'conversion_failed';
  }
  return collectJwwDocument(document, size, convertedDocument, conversionError);
}

function decodeDxf(buffer) {
  const bytes = new Uint8Array(buffer);
  const head = new TextDecoder('ascii').decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  const match = head.match(/\$DWGCODEPAGE[\r\n]+[^\r\n]*[\r\n]+([^\r\n]+)/i);
  const codePage = match?.[1]?.trim().toUpperCase() ?? '';
  const encoding = /932|ANSI_932|CP932|SHIFT_JIS/.test(codePage) ? 'shift_jis' : 'utf-8';
  return { text: new TextDecoder(encoding, { fatal: false }).decode(buffer), encoding };
}

function parseDxf(buffer, size) {
  const decoded = decodeDxf(buffer);
  if (decoded.text.includes('\u0000')) throw new Error('バイナリ形式のDXFです。ASCII DXFのみ対応しています。');
  const document = parseDxfText(decoded.text);
  const entities = document.entities ?? [];
  const geometry = entities.filter(entity => ['LINE', 'ARC', 'CIRCLE', 'LWPOLYLINE'].includes(entity.type));
  const stitched = stitchWallLineLoops(entities);
  const boundaries = classifyRoomBoundaryCandidates([...entities, ...stitched.loops], document.header?.unitsCode);
  const metersPerUnit = dxfMetersPerUnit(document.header?.unitsCode);
  const symbolReview = extractSymbolShapeCandidates(entities, metersPerUnit);
  const diagnostics = [];
  if (stitched.segmentCount) diagnostics.push(`直線${stitched.segmentCount.toLocaleString('ja-JP')}本を端点接続して閉じた形を探索しました。交差点や壁の欠落は補っていません。`);
  if (stitched.incomplete) diagnostics.push('線分接続の上限に達したか走査が未完了です。全図面の結果ではありません。');
  if (![1,2,4,5,6].includes(document.header?.unitsCode)) diagnostics.push('図面単位（INSUNITS）が未設定または未対応のため、面積は計算しません。');
  if ([1,2,4,5,6].includes(document.header?.unitsCode)) diagnostics.push('単位はDXFの申告値です。実寸と合うか必ず確認してください。');
  if (document.unsupported?.length) diagnostics.push(`未対応の要素が ${document.unsupported.length.toLocaleString('ja-JP')} 件あります。`);
  if (document.rawOnly?.length) diagnostics.push(`形だけ読み込んだ要素が ${document.rawOnly.length.toLocaleString('ja-JP')} 件あります。`);
  if (symbolReview.status === 'provisional') diagnostics.push(`家具・設備の形状候補を${symbolReview.candidates.length.toLocaleString('ja-JP')}件表示します。DXFの申告単位を仮使用し、正解ラベルではありません。`);
  if (symbolReview.status === 'withheld') diagnostics.push('家具・設備候補は未抽出です。DXFの単位が未設定または未対応のため、縮尺を確認してください。');
  if (symbolReview.status === 'incomplete') diagnostics.push(`家具・設備候補の抽出は上限に達し未完了です。${symbolReview.omittedCount.toLocaleString('ja-JP')}件以上を確認できていません。`);
  const insertCount = Number(document.counts?.INSERT ?? 0);
  if (insertCount > 0) diagnostics.push(`ブロック参照${insertCount.toLocaleString('ja-JP')}件は家具・設備候補に含めていません。ブロック内部の図形は未展開です。`);
  if (!entities.length) diagnostics.push('図面要素が見つかりません。');
  return {
    format: 'DXF ASCII', entityCount: entities.length, geometryCount: geometry.length,
    previewGeometry: geometry.slice(0, MAX_PREVIEW_ENTITIES), counts: document.counts ?? {},
    ...boundaries,
    symbolReview,
    boundarySearchIncomplete: stitched.incomplete,
    layerCount: document.layers?.length ?? 0, unit: document.header?.unitsCode ?? null,
    encoding: decoded.encoding, size, diagnostics,
    status: '読み込み完了（意味の判定は未確認）'
  };
}

async function handleMessage(event) {
  const { id, format, buffer, size } = event.data ?? {};
  try {
    if (!(buffer instanceof ArrayBuffer)) throw new Error('選択ファイルのデータを取得できません。');
    let result;
    if (format === 'dxf') result = parseDxf(buffer, size);
    else if (format === 'jww') result = await parseJww(buffer, size);
    else throw new Error('DXFとJWW以外の形式には対応していません。');
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : '読み込みに失敗しました。' });
  }
}

self.addEventListener('message', event => { void handleMessage(event); });
