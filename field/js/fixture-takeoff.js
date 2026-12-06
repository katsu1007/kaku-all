export function bowlCount(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

// A fixture record is one physical unit. Bowls describe the counter and
// separate specifications, so two different counters can have different prices.
export function fixtureTakeoff(fixtures, sheets) {
  const byKey = new Map();
  for (const fixture of fixtures) {
    if (sheets.length) {
      const { b } = fixture;
      if (b?.length !== 4 || !b.every(Number.isFinite)) continue;
      const matches = sheets.filter(({ box }) => b[0] >= box[0] && b[1] >= box[1] &&
        b[2] <= box[2] && b[3] <= box[3]);
      if (matches.length !== 1 || !matches[0].use) continue;
    }
    const type = fixture.t;
    const bowls = type === 'washCounter' ? bowlCount(fixture.bowls) : null;
    const key = type === 'washCounter' ? `${type}:${bowls ?? 'unknown'}` : type;
    if (!byKey.has(key)) byKey.set(key, { key, type, bowls, qty: 0, fixtures: [] });
    const row = byKey.get(key);
    row.qty++;
    row.fixtures.push(fixture);
  }
  return [...byKey.values()];
}

export function fixtureBowlSpec({ type, bowls }) {
  if (type !== 'washCounter') return '';
  return bowls == null ? 'ボウル数要確認' : `${bowls}ボウル`;
}
