import { itemKey } from './print';

// The year-end report's numbers, worked out from the same rows the pages use.
// Kept apart from the PDF drawing in reportPdf.js.

const cents = (v) => Math.round(v * 100) / 100;

function total(rows) {
  const sales = cents(rows.reduce((s, r) => s + r.sales, 0));
  const cost = cents(rows.reduce((s, r) => s + r.cost, 0));
  return { count: rows.length, sales, cost, profit: cents(sales - cost) };
}

// Finished sales only, in one shape for both businesses. A print is dated by its
// order date, because the sheet has no completion date.
function sales(orders, items) {
  const prints = orders
    .filter((o) => o.kind === 'completed')
    .map((o) => ({ id: o.id, name: o.item, group: o.platform || 'Not set', date: o.date, sales: o.sale, cost: o.cost }));
  const chargers = items
    .filter((i) => i.kind === 'completed')
    .map((i) => ({ id: i.id, name: i.product, group: i.supplier, date: i.sold, sales: i.sale, cost: i.buy }));
  return { prints, chargers };
}

export function reportYears(orders, items) {
  const { prints, chargers } = sales(orders, items);
  const years = new Set([...prints, ...chargers].filter((r) => r.date).map((r) => r.date.getUTCFullYear()));
  return Array.from(years).sort((a, b) => b - a);
}

function groupBy(rows, keyOf, nameOf) {
  const groups = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return Array.from(groups.values(), (g) => ({ name: nameOf(g[g.length - 1]), ...total(g) })).sort(
    (a, b) => b.profit - a.profit
  );
}

export function buildReport(orders, items, year, today = new Date()) {
  const all = sales(orders, items);
  const leftOut = [];

  // A sale with no price or no date can't be counted, so it is named in the
  // report instead of quietly skewing the totals.
  const pick = (rows, dateName) =>
    rows
      .filter((r) => {
        if (r.date && r.date.getUTCFullYear() !== year) return false;
        const missing = [!r.date && dateName, !(r.sales > 0) && 'sale price'].filter(Boolean);
        if (missing.length) leftOut.push({ id: r.id, name: r.name, why: `no ${missing.join(' or ')}` });
        return !missing.length;
      })
      .sort((a, b) => a.date - b.date);

  const prints = pick(all.prints, 'order date');
  const chargers = pick(all.chargers, 'sale date');

  const toDate = year === today.getFullYear();
  const months = Array.from({ length: toDate ? today.getMonth() + 1 : 12 }, (_, m) => {
    const inMonth = (r) => r.date.getUTCMonth() === m;
    return {
      date: new Date(Date.UTC(year, m, 1)),
      prints: total(prints.filter(inMonth)),
      chargers: total(chargers.filter(inMonth)),
      both: total([...prints, ...chargers].filter(inMonth)),
    };
  });

  return {
    year,
    toDate,
    created: today,
    totals: { prints: total(prints), chargers: total(chargers), both: total([...prints, ...chargers]) },
    months,
    byPlatform: groupBy(prints, (r) => r.group, (r) => r.group),
    byItem: groupBy(prints, (r) => itemKey(r.name), (r) => r.name.trim()),
    byProduct: groupBy(chargers, (r) => r.name, (r) => r.name),
    prints,
    chargers,
    leftOut,
  };
}
