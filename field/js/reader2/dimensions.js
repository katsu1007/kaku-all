// 寸法値が近く、両端にほぼ直交する補助線がある横寸法だけを使う。
export function dimensionBands(segs, texts) {
  const numbers = texts.filter(t => /^(?:\d{2,5}|\d{1,2},\d{3})(?:mm)?$/i.test(String(t.t).normalize('NFKC').trim()));
  if (!numbers.length) return [];
  const byY = new Map();
  for (const t of numbers) {
    if (!Number.isFinite(t.y) || !Number.isFinite(t.x)) continue;
    const key = Math.floor(t.y / 0.3);
    if (!byY.has(key)) byY.set(key, []);
    byY.get(key).push(t);
  }
  const vertical = new Map();
  const cell = x => Math.floor(x / 0.1);
  for (const [x1, y1, x2, y2] of segs) {
    const len = Math.abs(y1 - y2);
    if (Math.abs(x1 - x2) > 0.03 || len < 0.08 || len > 2.5) continue;
    const key = cell((x1 + x2) / 2);
    if (!vertical.has(key)) vertical.set(key, []);
    vertical.get(key).push([Math.min(y1, y2), Math.max(y1, y2), (x1 + x2) / 2]);
  }
  const out = [];
  for (const [x1, y, x2, y2] of segs) {
    const left = Math.min(x1, x2), right = Math.max(x1, x2);
    if (Math.abs(y - y2) > 0.03 || right - left < 0.3 || right - left > 35) continue;
    const near = [-1, 0, 1].flatMap(k => byY.get(Math.floor(y / 0.3) + k) || []);
    const labels = near.filter(t => Math.abs(t.x - (left + right) / 2) <= (right - left) * 0.25 + 0.1 && Math.abs(t.y - y) <= 0.3);
    if (!labels.length) continue;
    const ends = [left, right].map(x => [-1, 0, 1].flatMap(k => vertical.get(cell(x) + k) || [])
      .filter(([lo, hi, at]) => Math.abs(at - x) <= 0.08 && y >= lo - 0.06 && y <= hi + 0.06));
    if (ends.every(end => end.length)) {
      const tips = ends.flatMap(end => end.flatMap(([lo, hi]) => [lo, hi]));
      const matches = labels.some(label => {
        const mm = Number(String(label.t).normalize('NFKC').trim().replace(/,|mm$/gi, ''));
        return Math.abs(mm / 1000 - (right - left)) <= 0.03;
      });
      out.push({ lo: Math.min(y, ...tips), hi: Math.max(y, ...tips), line: matches ? [x1, y, x2, y2] : null });
    }
  }
  return out;
}

export function verifiedDimensionLines(segments, texts) {
  return [
    ...dimensionBands(segments, texts).flatMap(band => band.line ? [band.line] : []),
    ...dimensionBands(segments.map(([x, y, a, b]) => [y, x, b, a]),
      texts.map(label => ({ ...label, x: label.y, y: label.x })))
      .flatMap(({ line }) => line ? [[line[1], line[0], line[3], line[2]]] : [])
  ];
}

