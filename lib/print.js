import { monthKey, monthsIn, num, parseDate } from './data';

// `id` is the exact text the sheet's Delivery dropdown accepts.
export const DELIVERY_OPTIONS = [
  { id: 'Montreal', label: 'Montreal' },
  { id: 'Ottawa', label: 'Ottawa' },
  { id: 'Delivery (Extra $)', label: 'Delivery' },
  { id: 'Etsy', label: 'Etsy' },
];

export function statusKind(status) {
  const s = String(status || '').toLowerCase();
  if (s.includes('cancel') || s.includes('refund') || s.includes('fail')) return 'cancelled';
  if (s.includes('complete') || s.includes('done') || s.includes('shipped')) return 'completed';
  if (s.includes('need') || s.includes('queue') || s.includes('progress')) return 'queued';
  return 'inflight';
}

export function normalize(rows) {
  return rows
    .map((r) => ({
      id: r['Order ID'] || '',
      date: parseDate(r['Order Date']),
      dateText: r['Order Date'] || '',
      customer: r.Customer || '',
      item: r['Item / Model'] || 'Untitled',
      qty: num(r.Qty),
      hrs: num(r['Print Hrs']),
      materialCost: num(r['Material Cost']),
      otherCost: num(r['Other Costs']),
      cost: num(r['Total Cost']),
      sale: num(r['Sale Price']),
      profit: num(r.Profit),
      status: r.Status || '',
      kind: statusKind(r.Status),
      platform: r.Platform || '',
      delivery: r.Delivery || '',
      notes: r.Notes || '',
    }))
    .filter((o) => o.id || o.item !== 'Untitled')
    .sort((a, b) => (a.date && b.date ? a.date - b.date : 0));
}

function median(values) {
  if (!values.length) return 0;
  const v = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

// The summary tab keeps its figures as label/value pairs rather than columns, so
// pull one out by its label. Reading the sheet's own computed cell means it stays
// right when more filament gets bought.
export function lookupMetric(rows, label) {
  if (!Array.isArray(rows)) return null;
  const want = label.trim().toLowerCase();
  for (const row of rows) {
    for (let i = 0; i < row.length - 1; i += 1) {
      if (String(row[i] || '').trim().toLowerCase() === want) {
        const v = num(row[i + 1]);
        if (v) return v;
      }
    }
  }
  return null;
}

export function summarize(orders) {
  const done = orders.filter((o) => o.kind === 'completed');
  const open = orders.filter((o) => o.kind === 'queued' || o.kind === 'inflight');
  const gross = done.reduce((s, o) => s + o.sale, 0);
  const net = done.reduce((s, o) => s + o.profit, 0);
  const hours = orders.reduce((s, o) => s + o.hrs, 0);
  const doneHours = done.reduce((s, o) => s + o.hrs, 0);

  // What a typical job earns per hour of printer time. The median rather than the
  // mean: one 30-hour job would otherwise drag the whole picture down.
  const rateOf = (o) => (o.profit || o.sale - o.cost) / o.hrs;
  const medianRate = median(done.filter((o) => o.hrs > 0).map(rateOf));
  // Queued work that would earn less per printer hour than a typical past job -
  // profit is blank until an order closes, so fall back to sale minus cost.
  const under = open.filter((o) => o.hrs > 0 && rateOf(o) < medianRate);

  // Customers who came back at least once - the cheapest revenue in the sheet.
  const perCustomer = new Map();
  for (const o of orders) {
    const k = o.customer.trim().toLowerCase();
    if (k) perCustomer.set(k, (perCustomer.get(k) || 0) + 1);
  }
  const repeat = Array.from(perCustomer.values()).filter((n) => n > 1).length;

  return {
    gross,
    net,
    cogs: gross - net,
    margin: gross ? (net / gross) * 100 : 0,
    count: orders.length,
    completed: done.length,
    pipeline: open.length,
    // What the open orders are worth if they all land.
    pipelineValue: open.reduce((s, o) => s + o.sale, 0),
    cancelled: orders.filter((o) => o.kind === 'cancelled').length,
    cancelRate: orders.length ? (orders.filter((o) => o.kind === 'cancelled').length / orders.length) * 100 : 0,
    hours,
    // Printer time already promised to orders that haven't shipped.
    queuedHours: open.reduce((s, o) => s + o.hrs, 0),
    avgOrder: done.length ? gross / done.length : 0,
    profitPerHour: doneHours ? net / doneHours : 0,
    medianRate,
    underCount: under.length,
    underValue: under.reduce((s, o) => s + o.sale, 0),
    underHours: under.reduce((s, o) => s + o.hrs, 0),
    customers: perCustomer.size,
    repeat,
  };
}

// Revenue split into the profit that stayed and the cost that didn't, by month.
export function monthlyStack(orders, bounds) {
  const done = orders.filter((o) => o.kind === 'completed' && o.date);
  const byMonth = new Map();
  for (const o of done) {
    const k = monthKey(o.date);
    const cur = byMonth.get(k) || { profit: 0, cost: 0 };
    cur.profit += o.profit;
    cur.cost += o.sale - o.profit;
    byMonth.set(k, cur);
  }
  return monthsIn(bounds).map((d) => {
    const v = byMonth.get(monthKey(d)) || { profit: 0, cost: 0 };
    return { date: d, segments: [v.profit, v.cost] };
  });
}

export function itemKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

// Every item made before, with its orders newest first. Cancelled orders are
// left out, and so are orders for several at once when there is a single to go
// by: their hours and price are for the whole batch.
export function itemHistory(orders) {
  const byItem = new Map();
  for (const o of orders) {
    const key = itemKey(o.item);
    if (!key || o.item === 'Untitled' || o.kind === 'cancelled') continue;
    if (!byItem.has(key)) byItem.set(key, []);
    byItem.get(key).unshift(o); // orders arrive oldest first
  }
  return Array.from(byItem, ([key, all]) => {
    const singles = all.filter((o) => o.qty <= 1);
    const past = singles.length ? singles : all;
    const priced = past.filter((o) => o.sale > 0);
    const prices = priced.map((o) => o.sale);
    return {
      key,
      name: all[0].item.trim(),
      count: all.length,
      past,
      priced,
      lastPrice: prices[0] || 0,
      min: prices.length ? Math.min(...prices) : 0,
      max: prices.length ? Math.max(...prices) : 0,
    };
  });
}

// Items whose name contains every word typed so far, names that start with the
// text first, then the ones made most often.
export function matchItems(history, text, limit = 5) {
  const typed = itemKey(text);
  if (typed.length < 2) return [];
  const words = typed.split(' ');
  return history
    .filter((h) => words.every((w) => h.key.includes(w)))
    .sort((a, b) => b.key.startsWith(typed) - a.key.startsWith(typed) || b.count - a.count)
    .slice(0, limit);
}

// The order to copy numbers from. Etsy orders carry fees and a higher price, so
// stay on the same side of that line when the item has been sold on both.
export function lastLike(entry, delivery) {
  const etsy = delivery === 'Etsy';
  const pool = entry.priced.length ? entry.priced : entry.past;
  return pool.find((o) => (o.delivery === 'Etsy') === etsy) || pool[0];
}

// Lower case and without accents, so "helene" finds "Hélène".
function searchable(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Orders at any stage where every word typed appears in the item, customer, ID
// or notes. Open orders first, then newest first.
export function searchOrders(orders, text) {
  const words = searchable(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const isOpen = (o) => o.kind === 'queued' || o.kind === 'inflight';
  return orders
    .filter((o) => {
      const all = searchable([o.item, o.customer, o.id, o.notes].join(' '));
      return words.every((w) => all.includes(w));
    })
    .sort((a, b) => isOpen(b) - isOpen(a) || (b.date || 0) - (a.date || 0));
}

// The queue screen's tabs. "Printed" and "Waiting for Pickup" share a
// bucket because both are the same real-world state for the owner: something
// sitting on a shelf that needs a hand-off, not a printer.
export function queueBucket(status) {
  if (status === 'Need to Print') return 'toPrint';
  if (status === 'Printed' || status === 'Waiting for Pickup') return 'pickup';
  if (status === 'Completed') return 'done';
  if (status === 'Cancelled') return 'cancelled';
  return null;
}

export function pipelineBars(orders) {
  const order = ['Need to Print', 'Printed', 'Waiting for Pickup', 'Completed', 'Cancelled'];
  const counts = new Map();
  for (const o of orders) {
    if (!o.status) continue;
    const cur = counts.get(o.status) || { label: o.status, value: 0, kind: o.kind, sub: 0 };
    cur.value += 1;
    cur.sub += o.sale;
    counts.set(o.status, cur);
  }
  return Array.from(counts.values()).sort(
    (a, b) => order.indexOf(a.label) - order.indexOf(b.label) || b.value - a.value
  );
}
