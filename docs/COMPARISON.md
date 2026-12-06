# KAKU 系リポジトリの比較（2026-12-06 時点）

比べるための控え。各リポジトリの中身を実際に取り出して照らした結果（文書だけからではない）。
お客さんの図面・図面の中身はここに書かない。

## 比べた版

| リポジトリ | 版（main） | js/ のファイル数 | 位置づけ |
|---|---|---|---|
| kaku-estimate | 50db1e6 | 31 | 本体（本番の見積もり）。変更しない約束 |
| kaku_generation | aa98c63 | 65 | 本体を履歴ごと写した試し場。読み取り・区画・器具・家具の改良の本線 |
| muse_kaku | 4f47382（sw.85） | 60 | kaku_generation の 3022ead から分かれたむぎ（Muse）の版。辞書・カタログなど |
| kaku-all | 1a4e51b | — | 図面を読み込んで候補を見るだけの別のアプリ（見積もりなし） |

## できること

○＝ある、△＝一部、×＝ない

| 機能 | kaku-estimate | kaku_generation | muse_kaku | kaku-all |
|---|---|---|---|---|
| 案件（①現場〜⑤書類）・見積もり・単価・書類 | ○ | ○ | ○ | × |
| DXF / JWW の読み込み | ○ | ○ | ○ | ○（JWW は ezjww） |
| 区画（部屋）を作る | ○（前の読み取り） | ○＋改良（家具で割れた区画のまとめ・外の帯の見分け・図の分け方・形を線に沿わせる 等） | ○＋一部 | △（DXF の候補だけ。JWW は面積を出さない） |
| 器具の見分け（便器・洗面台など） | ○（前の読み取りだけ） | ○＋救済・辞書・種類の直し（柱・机・植木などを外す） | ○＋辞書・救済 | ×（名前の無い候補だけ） |
| 机・椅子の数え方 | × | ○（机の品番からの台数・人の絵・1人がけ） | △ | × |
| 正解の図面との比べ（区画・器具） | × | ○ | × | × |
| 3D・照明・配線・電気 | ○ | ○ | ○ | × |
| 品番 | × | ○（品目に品番を複数・東リの床 22シリーズ・メーカーのページを開く） | ○（品番カタログ 2,699件：サンゲツ・東リ） | △（サンゲツ 8品番） |
| 垂れ壁 | × | △（手で入れる） | ○（注記から自動） | × |
| 簡易フローの画面 | × | × | ○ | × |
| PWA・保存（IndexedDB） | ○ | ○（保存の名前を分けてある） | ○（同） | △（メモリだけ） |
| iPhone アプリ（IPA） | ○ | ○（別の bundle ID） | — | × |

## ファイルの違い

- kaku_generation にあって本体に無い：answercmp・board・doorpair・dxf-dims・eleccount・facemerge・facerepair・finpreset・fixpromote・fixpropagate・fixrescue・fixshape・furndetect・furnmerge・hinban・lineroles・openings・openmerge・outside・polygonize・polysnap・provenance・review・roomjudge・sheets・sparsecand・symdict・symscale・tableseat・textdict・textstitch・typefix・viewkind・zones（＋ reader2/）
- kaku_generation にだけある（むぎに無い）：answercmp・facemerge・furnmerge・lineroles・openmerge・outside・polysnap・sheets・tableseat・viewkind
- むぎにだけある（kaku_generation に無い）：hangwall（垂れ壁の自動）・hinbancat / hinbancat-data（品番カタログ）・simple（簡易フロー）・pastverdicts（過去の判定の自動決着。正解を中に持つ形なので kaku_generation には入れていない）
- 読み取りの部品（old/index.html）は、kaku_generation もむぎも 2026-11-23 から「精度が上がる時は触る」に変えた。どちらも中身が本体と違う

## kaku-all の中身

- `public/readers/dxf/`：DXF（ASCII）の読み込み、線をつないで閉じた面を候補にする、家具・設備の名前の無い候補
- `public/readers/jww/`：ezjww（WASM）で JWW を読む。縮尺の文字が1つだけの時に候補の大きさに使う。面積は出さない
- `public/vendor/ezjww/`：ezjww の WASM。ソースの版 e048f972（0.5.0 相当）。npm の公式は 0.7.13
- `public/src/material-catalog.js`：サンゲツの壁紙5・床材3
- テスト `npm test`（2026-12-06 に全部通るのを確かめた）

## 取り込むなら（kaku_generation へ）

1. むぎの品番カタログ（2,699件）
2. むぎの垂れ壁の自動（手で入れる垂れ壁と数え方を合わせてから）
3. ezjww で JWW を読む所（今の読み取りで読めない JWW の保険。入れるなら npm の公式 0.7.13、ライセンスの全文を表示）
4. むぎの簡易フローの画面は、画面を変える予定があるので今は入れない
