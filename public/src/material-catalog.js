export const materialCatalog = [
  {
    sku: 'SP2501', category: '壁紙', name: 'あんしんシリーズ・石目調', catalog: '25-27 SP',
    note: '石目調のベース品番。正確な色・柄の縮尺は公式商品情報とサンプルでご確認ください。',
    url: 'https://www.sangetsu.co.jp/product/detail/SP2501/',
    preview: { pattern: 'stone', base: '#e9e2d8', line: '#b7aa9a' }
  },
  {
    sku: 'SP2502', category: '壁紙', name: 'あんしんシリーズ・グレー系石目調', catalog: '25-27 SP',
    note: 'SP2501の別色。動きのある塗り跡とグレーカラーの石目調。',
    url: 'https://www.sangetsu.co.jp/product/detail/SP2502/',
    preview: { pattern: 'stone', base: '#d2d0cd', line: '#8d8b89' }
  },
  {
    sku: 'SP2503', category: '壁紙', name: 'あんしんシリーズ・オフホワイト塗り調', catalog: '25-27 SP',
    note: 'マットな素材感のあるテクスチャーが特長のオフホワイト塗り調。',
    url: 'https://www.sangetsu.co.jp/product/detail/SP2503/',
    preview: { pattern: 'plaster', base: '#f2f0eb', line: '#c9c5bd' }
  },
  {
    sku: 'SP2505', category: '壁紙', name: 'あんしんシリーズ・ベーシック石目調', catalog: '25-27 SP',
    note: 'マットな質感にこだわったベーシックな石目調。',
    url: 'https://www.sangetsu.co.jp/product/detail/SP2505/',
    preview: { pattern: 'stone', base: '#ded9d1', line: '#aaa094' }
  },
  {
    sku: 'SP2506', category: '壁紙', name: 'あんしんシリーズ・温かみのある石目調', catalog: '25-27 SP',
    note: 'SP2505の別色。温かみのあるベーシックな石目調。',
    url: 'https://www.sangetsu.co.jp/product/detail/SP2506/',
    preview: { pattern: 'stone', base: '#e5dac8', line: '#b5a58e' }
  },
  {
    sku: 'HM-17043', category: '床材', name: '住宅用クッションフロア／STONE・モザイク', catalog: '24-27 HOME FLOOR COMPACT',
    note: 'パールインキで部分的に光沢を加えたモザイクタイル柄。格子約1.8cm角。',
    url: 'https://www.sangetsu.co.jp/product/detail/HM17043/',
    preview: { pattern: 'mosaic', base: '#b99776', line: '#84664d' }
  },
  {
    sku: 'HM-17044', category: '床材', name: '住宅用クッションフロア／STONE・モザイク', catalog: '24-27 HOME FLOOR COMPACT',
    note: 'パールインキで部分的に光沢を加えたモザイクタイル柄。格子約1.8cm角。',
    url: 'https://www.sangetsu.co.jp/product/detail/HM17044/',
    preview: { pattern: 'mosaic', base: '#b99776', line: '#84664d' }
  },
  {
    sku: 'HM-17045', category: '床材', name: '住宅用クッションフロア／STONE・モザイク', catalog: '24-27 HOME FLOOR COMPACT',
    note: 'パールインキで部分的に光沢を加えたモザイクタイル柄。格子約1.8cm角。',
    url: 'https://www.sangetsu.co.jp/product/detail/HM17045/',
    preview: { pattern: 'mosaic', base: '#b99776', line: '#84664d' }
  }
];

export function normalizeMaterialQuery(value) {
  return String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/[\s-]+/g, '');
}

export function findMaterials(query, items = materialCatalog) {
  const normalized = normalizeMaterialQuery(query);
  if (!normalized) return [];
  return items.filter(item => [item.sku, item.name, item.category]
    .some(value => normalizeMaterialQuery(value).includes(normalized)));
}

export function materialsByCategory(category, items = materialCatalog) {
  return items.filter(item => item.category === category);
}
