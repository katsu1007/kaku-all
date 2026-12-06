import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const app = await readFile(new URL('../public/src/main.js', import.meta.url), 'utf8');
const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const worker = await readFile(new URL('../public/src/reader-worker.js', import.meta.url), 'utf8');
const jwwAdapter = await readFile(new URL('../public/readers/jww/ezjww-adapter.js', import.meta.url), 'utf8');
const symbolClusters = await readFile(new URL('../public/readers/dxf/symbol-clusters.js', import.meta.url), 'utf8');

test('UI allows multiple JWW and DXF files and selecting from a list', () => {
  assert.match(html, /type="file"[^>]*multiple/);
  assert.match(html, /accept="\.dxf,\.jww/);
  assert.match(html, /id="drawing-select"/);
  assert.match(app, /MAX_FILES = 10/);
});

test('browser keeps file contents local and caps individual files', () => {
  assert.match(app, /MAX_FILE_BYTES = 25 \* 1024 \* 1024/);
  assert.match(app, /new IntakeGate\(\)/);
  assert.match(app, /intakeGate\.reserve\(records\.size, MAX_FILES, incoming\.length\)/);
  assert.match(app, /intakeGate\.clear\(\)/);
  assert.match(sw, /\/src\/intake-gate\.js/);
  assert.match(app, /file\.arrayBuffer\(\)/);
  assert.doesNotMatch(app, /fetch\(|XMLHttpRequest|sendBeacon/);
  assert.match(html, /ファイルはこの端末から外へ送られません/);
});

test('JWW support is explicitly limited and app warns against accuracy claims', () => {
  assert.match(worker, /ezjww_wasm\.js/);
  assert.match(worker, /wasm\.readDocument\(bytes\)/);
  assert.match(worker, /wasm\.readDxfDocument\(bytes, true, 32\)/);
  assert.match(worker, /collectJwwDocument/);
  assert.doesNotMatch(worker, /parseJwwV700FileSubset/);
  assert.match(html, /JWWはezjwwを使い/);
  assert.match(html, /見積数量の正確さは保証しません/);
  assert.match(worker, /classifyRoomBoundaryCandidates/);
  assert.match(html, /area-candidates/);
  assert.match(app, /record\.result\?\.previewTexts \?\? \[\]/);
  assert.match(app, /ctx\.fillText\(label\.text\.slice\(0,512\),x,y\)/);
  assert.match(jwwAdapter, /MIN_CANDIDATE_LINE_MM = 5/);
  assert.match(jwwAdapter, /jww_expanded_dxf_lines/);
  assert.match(jwwAdapter, /面積・見積には使っていません/);
  assert.match(jwwAdapter, /extractSymbolShapeCandidates/);
});

test('JWW reports file reading separately from unclassified fixture-candidate review', () => {
  assert.match(jwwAdapter, /loadStatus: 'loaded'/);
  assert.match(jwwAdapter, /conversionStatus: conversionComplete \? 'complete' : 'partial'/);
  assert.match(jwwAdapter, /candidateStatus: symbolReview\.status/);
  assert.match(app, /ファイル読込成功 · \$\{conversion\} · \$\{candidate\}/);
  assert.match(jwwAdapter, /inferJwwScaleDenominator/);
  assert.match(jwwAdapter, /scaleSource: scaleDenominator \? 'drawing_text_hypothesis' : null/);
});

test('offline worker pre-caches reader modules', () => {
  assert.match(sw, /\/readers\/dxf\/dxf-core\.js/);
  assert.match(sw, /\/readers\/jww\/ezjww-adapter\.js/);
  assert.match(sw, /\/vendor\/ezjww\/ezjww_wasm\.js/);
  assert.match(sw, /\/vendor\/ezjww\/ezjww_wasm_bg\.wasm/);
  assert.match(sw, /\/src\/reader-worker\.js/);
  assert.match(sw, /room-boundary-candidates\.js/);
  assert.match(sw, /stitch-wall-lines\.js/);
  assert.match(worker, /stitchWallLineLoops/);
  assert.match(worker, /交差点や壁の欠落は補っていません/);
  assert.match(worker, /boundarySearchIncomplete/);
  assert.match(app, /線分の接続確認が未完了のため/);
  assert.match(app, /new Worker\(/);
  assert.match(worker, /parseDxfText/);
  assert.match(worker, /extractSymbolShapeCandidates/);
  assert.match(app, /家具・設備の形状候補/);
  assert.match(symbolClusters, /candidate_not_ground_truth/);
  assert.match(sw, /symbol-clusters\.js/);
});

test('3D-like boundary preview applies selected product codes and states its limits', () => {
  assert.match(app, /makeTexture\('#e5ded4','#bfb4a6',wallSku,'wall'\)/);
  assert.match(app, /makeTexture\('#b99776','#8a684a',floorSku,'floor'\)/);
  assert.match(app, /壁紙 \$\{wallSku\}　／　床材 \$\{floorSku\}/);
  assert.match(app, /applySampleFinish\(document\.querySelectorAll\('\.material-wall'\)/);
  assert.match(app, /palette\.pattern==='mosaic'/);
  assert.match(app, /palette\.base\?\?'#b99776'/);
  assert.match(html, /壁厚・ドアや窓などの開口は再現しません/);
});

test('room-specific wall height is used in the selected work quantity summary', () => {
  assert.match(app, /describeSelectedWork\(record\.workSelections\[c\.index\].*?,c,value\)/);
  assert.match(app, /function describeSelectedWork\(state,c,height=/);
  assert.match(app, /Number\(c\.perimeterM\)\*height/);
});
