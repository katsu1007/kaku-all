/* =====================================================================
 * 文の辞書（テキスト照合の辞書）ドラフト — 2026-11-24 むぎ
 *
 * 記号の辞書（js/symdict.js＝形の特徴で引く）とは対になる、もう1つの辞書。
 * 村中さんの方針（2026-11-24）：辞書は「文（文字）」と「記号（形）」に分け、
 * 読み取り処理が扱いやすい構成にする。ゆくゆくは全世界向け販売のため、
 * 英語の部屋名・ラベルも文の辞書の対象に入れる。
 *
 * 設計：
 *  - 全エントリに dict:'text' と kind を付け、機械的に判別できるようにする。
 *    kind: 'room'  部屋名（部屋判定・ゾーン名の根拠）
 *          'item'  器具・設備のラベル（平面の器具そばの文字、機器表の行名）
 *          'sheet' 図の種類（平面図／立面図／断面図…。図の分け・種別判定用）
 *          'note'  注記（仕上げ・天井高など。部屋名にしない物）
 *          'fitting' 建具・シャフト・設備のラベル（2026-11-30 新設。部屋の種にしない：
 *                    PS・EV のような略号が部屋名としてゾーンを増やさないため）
 *  - 照合は2方式：
 *    terms    単語リスト。英語は「単語境界」で照合する（部分文字列で拾わない）。
 *             部屋名は原則「文字全体がその単語（列）＋末尾の数字まで」で一致した時だけ
 *             （例：BEDROOM / BED ROOM / BEDROOM 1 / EXAM 2）。
 *             品番（MODEL_RE）や寸法と衝突させないため、classify の順序では
 *             title/dim/model の後、item/room の位置で引く想定。
 *    pattern  正規表現（日本語側の既存の言い回しはこちら。〜室で終わる等）
 *  - canonical は日本語の標準名。英語だけの図面でも見積の部屋名は日本語に寄せる。
 *  - 日本語の部屋名は現行 reader2/text.js の classify + frame.js の ROOMISH_RE が
 *    既に担っている。本ドラフトはそれを「辞書の形」に写し、英語を足したもの。
 *    実装時は classify の中からこの辞書を引く形に寄せる（順序と打ち消し規則は現行維持）。
 * ===================================================================== */

export const TEXT_DICT = [
  /* ---------- 部屋名（日本語）: 現行 ROOMISH_RE / classify の写し ---------- */
  { dict: 'text', kind: 'room', lang: 'ja', canonical: '（日本語部屋名）',
    pattern: '室|便所|トイレ|WC|ＷＣ|廊下|ホール|ロビー|玄関|階段|倉庫|物入|厨房|食堂|事務|受付|更衣|ロッカー|浴|洗面|脱衣|機械|スペース|ブース|店舗|売場|居間|台所|和室|洋室|LDK|ＬＤＫ|キッチン|リビング',
    notes: '現行 frame.js ROOMISH_RE そのまま（長さ16文字以内・表題欄キーワードの打ち消しは classify 側の規則を維持）' },

  /* ---------- 部屋名（英語）: 2026-11-24 追加。実測の出どころ付き ---------- */
  { dict: 'text', kind: 'room', lang: 'en', canonical: '寝室', terms: ['BEDROOM', 'BED ROOM', 'MASTER BEDROOM', 'MAIN BEDROOM'], abbr: ['BED'], notes: 'AIテスト図面 dxf_complex/01 の実測ラベル BEDROOM。abbr の BED は数字と一緒の時だけ（BED1・BED 1。z3/01 の実測ラベル）。単独の BED はベッドの家具ラベルと区別できないので拾わない。M-BEDROOM の M- は照合側で落とす' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: 'リビング', terms: ['LIVING', 'LIVING ROOM', 'FAMILY ROOM'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: 'LDK', terms: ['LDK', 'LIVING DINING KITCHEN', 'LIVING DINING', 'LIVING DINING ROOM'], notes: 'AIテスト図面の実測ラベル LDK（日本式の略称なので英語図面でも出る）' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: 'ダイニング', terms: ['DINING', 'DINING ROOM', 'DK'], notes: 'DK は全体一致の時だけ（品番と衝突させない）' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: 'キッチン', terms: ['KITCHEN'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '浴室', terms: ['BATH', 'BATHROOM', 'BATH ROOM', 'MASTER BATH', 'MAIN BATH', 'ENSUITE', 'EN SUITE'], notes: 'AIテスト図面の実測ラベル BATH。ENSUITE は寝室付属の浴室（英・豪の図面で頻出）' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '洗面所', terms: ['WASHROOM', 'WASH ROOM', 'VANITY'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: 'トイレ', terms: ['WC', 'TOILET', 'RESTROOM', 'REST ROOM', 'HALF BATH'], notes: 'AIテスト図面の実測ラベル WC。WC は日本語側 ROOMISH_RE にも既にある。HALF BATH は米式の「便器＋洗面だけの部屋」' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '手洗い', terms: ['POWDER ROOM'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: 'シャワー室', terms: ['SHOWER ROOM'], notes: 'SHOWER 単独は器具ラベル（item）側' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '診察室', terms: ['EXAM', 'EXAMINATION', 'CONSULTATION', 'CONSULTING'], notes: 'AIテスト図面 clinic の実測ラベル EXAM' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '処置室', terms: ['TREATMENT', 'TREATMENT ROOM'], notes: 'z3/10 clinic の実測ラベル TREATMENT（2026-11-29）' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: 'レントゲン室', terms: ['X-RAY', 'XRAY', 'X-RAY ROOM'], notes: 'z3/10 clinic の実測ラベル X-RAY（2026-11-29）' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: 'スタッフ室', terms: ['STAFF', 'STAFF ROOM'], notes: 'z3/10 clinic の実測ラベル STAFF（2026-11-29）。STAFF ONLY のような2語は全体一致しないので拾わない' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '客室', terms: ['GUEST ROOM', 'GUESTROOM'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '待合室', terms: ['WAITING', 'WAITING ROOM'], notes: 'クリニック・医院の図面で頻出' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '受付', terms: ['RECEPTION'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '事務室', terms: ['OFFICE'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '会議室', terms: ['MEETING', 'MEETING ROOM', 'CONFERENCE', 'CONFERENCE ROOM'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '収納', terms: ['STORAGE', 'CLOSET', 'STORE ROOM', 'PANTRY', 'WALK-IN CLOSET'], notes: 'PANTRY は食品庫＝収納寄り。単独の STORE は店・動詞と区別できないので入れない（dxf_10/09 の実測ラベル。2026-11-29 判断）' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '玄関', terms: ['ENTRANCE', 'ENTRY', 'FOYER'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '廊下', terms: ['CORRIDOR', 'HALLWAY', 'HALL'], notes: 'HALL は全体一致の時だけ（人名・社名と衝突させない）' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '階段', terms: ['STAIRS', 'STAIRCASE', 'STAIR'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: 'エレベーター', terms: ['ELEVATOR', 'LIFT'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '更衣室', terms: ['LOCKER ROOM', 'CHANGING ROOM', 'DRESSING ROOM'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '機械室', terms: ['MECHANICAL', 'MACHINE ROOM', 'MECHANICAL ROOM'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: 'ランドリー', terms: ['LAUNDRY', 'LAUNDRY ROOM', 'UTILITY', 'UTILITY ROOM'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '書斎', terms: ['STUDY', 'STUDY ROOM', 'DEN'], notes: '' },
  { dict: 'text', kind: 'room', lang: 'en', canonical: '子供室', terms: ['KIDS ROOM', 'CHILD ROOM', 'NURSERY'], notes: '' },

  /* ---------- 器具ラベル（英語）: 平面の器具そば・詳細図のラベル ---------- */
  { dict: 'text', kind: 'item', lang: 'en', canonical: '洋式大便器', terms: ['WC'], notes: 'AIテスト図面 dxf_complex/07 水回り詳細の実測ラベル。部屋名の WC と重なる。統合時の優先順位：単独の文字は部屋名（room）を優先し、item の WC は詳細図・機器表の文脈でのみ使う（現行 classify で WC は既に部屋名扱いのため、item 側で奪わない）' },
  { dict: 'text', kind: 'item', lang: 'en', canonical: '洗面器', terms: ['BASIN', 'WASHBASIN', 'WASH BASIN'], notes: '同上 BASIN' },
  { dict: 'text', kind: 'item', lang: 'en', canonical: '浴槽', terms: ['BATHTUB', 'BATH TUB', 'TUB'], notes: '同上 BATHTUB' },
  { dict: 'text', kind: 'item', lang: 'en', canonical: 'シャワー', terms: ['SHOWER'], notes: '同上 SHOWER' },
  { dict: 'text', kind: 'item', lang: 'en', canonical: '小便器', terms: ['URINAL'], notes: '' },
  { dict: 'text', kind: 'item', lang: 'en', canonical: '流し・SK', terms: ['SINK', 'SK'], notes: 'SK は日本語側 ITEM_RE にもある' },
  { dict: 'text', kind: 'item', lang: 'en', canonical: '床排水口', terms: ['FD', 'FLOOR DRAIN'], notes: '同上 FD。記号側の新カテゴリ「床排水口」と対' },

  /* ---------- 器具ラベル（日本語）: 記号側の新カテゴリと対になる追加分 ---------- */
  { dict: 'text', kind: 'item', lang: 'ja', canonical: '床排水口', terms: ['床排水口', '排水口'], notes: '現行 ITEM_RE に無い。記号側の新カテゴリ「床排水口」と対。ただし「排水口」は床排水とは限らない文脈もあるので item 止まり（器具の確定には使わない）' },
  { dict: 'text', kind: 'item', lang: 'ja', canonical: '点検口', terms: ['点検口', '改め口'], notes: '平面表示記号の「改め口」と対' },
  { dict: 'text', kind: 'item', lang: 'ja', canonical: '洗濯機', terms: ['洗濯機', '洗濯パン', '防水パン'], notes: '記号側の新カテゴリ「洗濯機」と対' },
  { dict: 'text', kind: 'item', lang: 'ja', canonical: '電気温水器', terms: ['電気温水器', '温水器'], notes: '温水器は現行 ITEM_RE にもある。記号側の新カテゴリ「電気温水器」と対' },
  { dict: 'text', kind: 'item', lang: 'ja', canonical: '自販機', terms: ['自販機', '自動販売機'], notes: '記号側の新カテゴリ「自販機」と対' },

  /* ---------- 図の種類（sheet）: 立面・断面の見分け用 ---------- */
  { dict: 'text', kind: 'sheet', lang: 'ja', canonical: '立面図', terms: ['立面図'], notes: '現行 SHEET_WORD（reader2/text.js）にもある' },
  { dict: 'text', kind: 'sheet', lang: 'ja', canonical: '断面図', terms: ['断面図'], notes: '同上' },
  { dict: 'text', kind: 'sheet', lang: 'en', canonical: '立面図', terms: ['ELEVATION'], notes: 'AIテスト図面の立面・断面が平面として読まれる問題への手がかり（Claude の aitests メモ §3c）' },
  { dict: 'text', kind: 'sheet', lang: 'en', canonical: '断面図', terms: ['SECTION'], notes: '同上' },
  { dict: 'text', kind: 'sheet', lang: 'en', canonical: '平面図', terms: ['PLAN', 'FLOOR PLAN'], notes: '' },
  { dict: 'text', kind: 'sheet', lang: 'en', canonical: '天井伏図', terms: ['RCP', 'REFLECTED CEILING PLAN'], notes: '' },
  { dict: 'text', kind: 'sheet', lang: 'en', canonical: '詳細図', terms: ['DETAIL'], notes: '' },

  /* ---------- 建具・防火・空間ラベル（2026-11-30 web収集より。出典：国交省「建築工事設計図書作成基準」別表ほか） ----------
   * 照合は matchJaTerms の全体一致が基本（部分文字列では拾わない）。
   * 1文字だけの語（特・防・不・H・P）は単独では照合しない（同じゾーン内の扉候補と
   * 組み合わせる将来の文脈判定の材料として語だけ残す。かつの単漢字ルール）。 */
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: '防火設備', terms: ['防火戸', '特定防火設備', '防火設備', '不燃戸', '常時閉鎖式', '随時閉鎖式', '常閉', '甲種防火戸', '乙種防火戸'],
    notes: '防火戸の形は通常ドアと同一のため、文字側だけが手がかり。特／防の1文字は別エントリで扱い、同じゾーン内の扉候補と組み合わせた時のみ使う（1文字だけの照合はしない）。甲種・乙種は2000年法改正前の旧称で既存建物の図面・特記に残る' },
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: '防火種別（建具符号の添字）', terms: ['特', '防', '不', '[特]', '(防)', '[防]', '(特)'],
    notes: '建具符号の円の右上に添える防火種別。特＝特定防火設備、防＝防火設備。[]＝常時閉鎖式、()＝随時閉鎖式。遮煙ありは末尾「2」。単独の1文字では拾わず、建具符号の円＋略号とセットでのみ使う。凡例との照合が前提' },
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: '建具略号', terms: ['WD', 'SD', 'LD', 'SSD', 'AD', 'PD', 'WW', 'SW', 'SSW', 'AW', 'PW', 'SS', 'LS', 'OHD', 'H', 'P', 'WG', 'SG', 'AG'],
    notes: '建具符号の円の下段の略号。SS＝防火シャッター。AD は「アルミ製戸」と他義に使われる例があり多義のため、凡例との照合が前提。全体一致でのみ照合し、部分文字列では拾わない。1文字（H・P）は単独照合しない' },
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: '建具金物', terms: ['DC', 'FH', 'HC', 'LH', 'PH'],
    notes: 'DC＝ドアクローザー（常時閉鎖式防火戸は自閉装置付きが前提）、FH＝フロアヒンジ、HC＝ヒンジクローザー。防火戸の傍記として補助' },
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: 'FIX窓', terms: ['FIX', 'はめ殺し', 'はめごろし', 'はめころし'],
    notes: '形は「特徴の不在」のみで平面では他窓と区別できないため、文字側が本体。FIX は全体一致でのみ' },
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: 'すべり出し窓', terms: ['縦滑出', 'タテスベリ', '横滑出', 'ヨコスベリ', 'すべり出し'],
    notes: '平面では他窓と同形。文字側が本体（詳細図の点線三角は補助）' },
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: 'シャフト', terms: ['PS', 'DS', 'EPS', 'DW'],
    notes: 'PS＝パイプスペース、DS＝ダクトスペース、EPS＝電気配線室、DW＝小荷物専用昇降機。room にはしない（小矩形のラベル止まり）。PS は EPS の部分文字列になるため全体一致が必須' },
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: 'メーターボックス', terms: ['MB', 'メーターボックス'],
    notes: '玄関脇の薄い箱＋MB の文字。室名略号の一種として' },
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: '引戸・折戸の文言', terms: ['引違', '引違い', '片引', '片引き', '両引', '両引き', '引込', '戸袋', '折戸', '折りたたみ', 'アコーディオン', '両開', '両開き', '観音開き', '親子'],
    notes: '形（円弧なし＋平行線／ジグザグ）と併用して種別を決める。文言だけでは確定にしない' },
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: 'エレベーター', terms: ['EV', 'ELV', 'エレベーター'],
    notes: 'かつの決め（2026-11-30）：EVは部屋にせずラベル止まり。ドラフト案の kind room から fitting に変更して組み込み。英語の ELEVATOR / LIFT は既存どおり room のまま' },
  { dict: 'text', kind: 'note', lang: 'ja', canonical: '吹抜け', terms: ['吹抜', '吹抜け', '上部吹抜け', 'VOID'],
    notes: '部屋にしない。「床として数えない範囲」の手がかり。形（×入り矩形）は EV・点検口と同族のため文字併用が前提' },
  { dict: 'text', kind: 'fitting', lang: 'ja', canonical: 'スロープ', terms: ['スロープ'],
    notes: '勾配の分数表記（1/12 等）が補助。部屋にしない' },
];

/* 英語の単語境界照合：正規化（全角→半角・大文字化）した文字を単語に割り、
 * terms の単語列と「全体一致（＋末尾の数字1つまで許容）」で比べる。
 * 部分文字列では拾わない（BATH が他の単語の中にあっても当たらない）。
 * 実図面の表記ゆれとして、次も同じ土俵で比べる（2026-11-29、z3 実測から）：
 *   ・詰めた数字：BEDROOM1 / BED1 のように単語と数字がくっついた形は割り直す
 *   ・略号（abbr）：BED のような略号は、数字と一緒の時だけ（BED1・BED 1）。
 *     単独の略号は家具ラベル等と区別できないので当てない
 *   ・W.C. のように1文字ずつ区切られた形は、つないでから比べる
 *   ・M-BEDROOM の M-（マスターの略）は、先頭の M を落として比べる
 *   ・複数形：TOILETS / MEETING ROOMS のように末尾の S は、まずそのまま比べて
 *     外れた時だけ S を落として比べ直す（STAIRS のような S 終わりの単語自体が
 *     terms にあれば、そちらが先に当たる） */
const normEn = s => String(s || '').replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).toUpperCase();
const tokensOf = s => normEn(s).split(/[^A-Z0-9]+/).filter(Boolean);
/* 単語列どうしの照合本体：terms の単語列が先頭から一致し、残りは数字1つまで。
 * abbr は「略号＋数字1つ」の形の時だけ当てる（allowAbbr の候補だけ） */
function matchTokens(tk, entries, allowAbbr) {
  for (const e of entries) {
    for (const term of e.terms || []) {
      const tt = tokensOf(term);
      if (tk.length < tt.length || tk.length > tt.length + 1) continue;
      if (!tt.every((w, i) => tk[i] === w)) continue;
      if (tk.length === tt.length + 1 && !/^\d+$/.test(tk[tk.length - 1])) continue;
      return e;
    }
    if (allowAbbr) {
      for (const ab of e.abbr || []) {
        const at = tokensOf(ab);
        if (tk.length === at.length + 1 && at.every((w, i) => tk[i] === w) && /^\d+$/.test(tk[tk.length - 1])) return e;
      }
    }
  }
  return null;
}
export function matchEnTerms(text, entries) {
  const tk = tokensOf(text);
  if (!tk.length || tk.length > 5) return null;
  const cands = [{ t: tk, abbr: true }];
  /* 詰めた数字（BEDROOM1・BED1・EXAM2）：1語だけの文字は割り直した形も候補にする */
  if (tk.length === 1) {
    const m = /^([A-Z]+)(\d+)$/.exec(tk[0]);
    if (m) cands.push({ t: [m[1], m[2]], abbr: true });
  }
  /* W.C. のように1文字ずつの形は、つないだ形も候補にする */
  if (tk.length >= 2 && tk.every(w => w.length === 1)) cands.push({ t: [tk.join('')], abbr: false });
  /* M-BEDROOM：先頭の M は落とした形も候補にする */
  if (tk.length >= 2 && tk[0] === 'M') cands.push({ t: tk.slice(1), abbr: false });
  for (const c of cands) { const hit = matchTokens(c.t, entries, c.abbr); if (hit) return hit; }
  /* 複数形：末尾の S を落とした形で比べ直す（そのままの形で当たらなかった時だけ） */
  for (const c of cands) {
    const last = c.t[c.t.length - 1];
    if (last.length > 3 && last.endsWith('S') && !last.endsWith('SS')) {
      const hit = matchTokens([...c.t.slice(0, -1), last.slice(0, -1)], entries, false);
      if (hit) return hit;
    }
  }
  return null;
}
export function roomNameEn(text) {
  return matchEnTerms(text, TEXT_DICT.filter(e => e.kind === 'room' && e.lang === 'en'));
}
export function itemLabelEn(text) {
  return matchEnTerms(text, TEXT_DICT.filter(e => e.kind === 'item' && e.lang === 'en'));
}
export function sheetKindEn(text) {
  return matchEnTerms(text, TEXT_DICT.filter(e => e.kind === 'sheet' && e.lang === 'en'));
}

/* 日本語ラベルの全体一致照合（建具・防火・空間ラベル用。英語の matchEnTerms と対）。
 * 正規化は NFKC（全角英字・括弧→半角）＋空白圧縮＋英字大文字化。
 * 全体一致のみ：PS が EPS の部分文字列として当たるような拾い方はしない。
 * 1文字だけの語（特・防・不・H・P）は単独では照合しない（誤爆源になるため。
 * 文脈と組み合わせる将来の判定の材料として辞書には残してある）。 */
const normJaLabel = s => String(s || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toUpperCase();
export function matchJaTerms(text, entries) {
  const n = normJaLabel(text);
  if (!n) return null;
  for (const e of entries || []) {
    for (const term of e.terms || []) {
      if ([...term].length <= 1) continue;
      if (normJaLabel(term) === n) return e;
    }
  }
  return null;
}
export function fittingLabelJa(text) {
  return matchJaTerms(text, TEXT_DICT.filter(e => e.kind === 'fitting' && e.lang === 'ja'));
}
export function noteLabelJa(text) {
  return matchJaTerms(text, TEXT_DICT.filter(e => e.kind === 'note' && e.lang === 'ja'));
}
