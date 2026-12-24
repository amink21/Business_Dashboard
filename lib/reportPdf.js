import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { fmtMoney } from './data';

// Loaded only when a report is asked for - the PDF library is bigger than the
// rest of the app put together.

const MARGIN = 44;
const GAP = 12;

const INK = [24, 24, 27];
const TEXT = [82, 82, 91];
const MUTED = [113, 113, 122];
const LINE = [228, 228, 231];
const CARD = [247, 247, 249];

// The app's charger blue and print purple, on white. The blue is deeper than on
// screen: at the app's own shade the two look alike to a colorblind reader.
const CHARGERS = { fill: [29, 95, 214], wash: [237, 243, 253] };
const PRINTS = { fill: [181, 123, 242], wash: [246, 240, 254] };
const PROFIT_WASH = [230, 247, 241];

const TOP_ITEMS = 8;

const money = (v) => fmtMoney(v, true);
const percent = (part, whole) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : '-');
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
const monthName = (d, month = 'long') => d.toLocaleDateString('en-US', { month, timeZone: 'UTC' });

// The built-in PDF fonts only cover Latin letters; anything else (emoji, for
// one) would print as garbage.
function plain(text) {
  return String(text || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function reportFileName(report) {
  return `hustle-desk-${report.year}-report.pdf`;
}

export function drawReport(report, { equipment } = {}) {
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const inner = width - MARGIN * 2;
  const { totals } = report;

  doc.setProperties({ title: `Hustle Desk ${report.year} year-end report` });

  // ------------------------------------------------------------ building blocks

  function write(value, x, y, { size = 9, bold = false, color = TEXT, align = 'left' } = {}) {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    doc.text(value, x, y, { align });
  }

  function measure(value, size, bold) {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    return doc.getTextWidth(value);
  }

  function shorten(value, max, size, bold) {
    if (measure(value, size, bold) <= max) return value;
    let cut = value;
    while (cut.length > 1 && measure(`${cut}...`, size, bold) > max) cut = cut.slice(0, -1);
    return `${cut.trim()}...`;
  }

  // Amounts are never cut short, so a very large one shrinks to fit instead.
  function amount(value, x, y, max, size) {
    let s = size;
    while (s > 8 && measure(value, s, true) > max) s -= 0.5;
    write(value, x, y, { size: s, bold: true, color: INK });
  }

  function card(x, y, w, h, fill) {
    doc.setFillColor(...fill);
    doc.roundedRect(x, y, w, h, 8, 8, 'F');
  }

  function swatch(x, y, fill) {
    doc.setFillColor(...fill);
    doc.roundedRect(x, y - 7, 8, 8, 2, 2, 'F');
  }

  function heading(value, x, y) {
    write(value, x, y, { size: 12.5, bold: true, color: INK });
  }

  // A bar with its far end rounded and its base square. `end` is the rounded side.
  function bar(x, y, w, h, fill, end) {
    if (w <= 0 || h <= 0) return;
    doc.setFillColor(...fill);
    const r = Math.min(3, w / 2, h / 2);
    if (!end || r < 1) {
      doc.rect(x, y, w, h, 'F');
      return;
    }
    doc.roundedRect(x, y, w, h, r, r, 'F');
    if (end === 'top') doc.rect(x, y + r, w, h - r, 'F');
    if (end === 'bottom') doc.rect(x, y, w, h - r, 'F');
    if (end === 'right') doc.rect(x, y, w - r, h, 'F');
  }

  // ---------------------------------------------------------------- page 1

  let y = MARGIN + 16;
  write(`${report.year} year-end report`, MARGIN, y, { size: 24, bold: true, color: INK });
  y += 19;
  write(
    `Tesla chargers and 3D printing, ${
      report.toDate ? `January 1 to ${fmtLong(report.created)}` : `January 1 to December 31, ${report.year}`
    }`,
    MARGIN,
    y,
    { size: 10.5 }
  );
  y += 22;

  const kpis = [
    { label: 'Profit', value: money(totals.both.profit), sub: 'sales minus costs', fill: PROFIT_WASH },
    { label: 'Sales', value: money(totals.both.sales), sub: plural(totals.both.count, 'item') + ' sold' },
    { label: 'Costs', value: money(totals.both.cost), sub: 'stock and materials' },
    { label: 'Profit margin', value: percent(totals.both.profit, totals.both.sales), sub: 'of every dollar sold' },
  ];
  const kpiW = (inner - GAP * 3) / 4;
  kpis.forEach((k, i) => {
    const x = MARGIN + i * (kpiW + GAP);
    card(x, y, kpiW, 74, k.fill || CARD);
    write(k.label, x + 12, y + 20, { size: 9 });
    amount(k.value, x + 12, y + 43, kpiW - 24, 18);
    write(k.sub, x + 12, y + 60, { size: 8, color: MUTED });
  });
  y += 74 + GAP;

  const halfW = (inner - GAP) / 2;
  [
    { name: 'Tesla chargers', t: totals.chargers, tone: CHARGERS },
    { name: '3D printing', t: totals.prints, tone: PRINTS },
  ].forEach(({ name, t, tone }, i) => {
    const x = MARGIN + i * (halfW + GAP);
    card(x, y, halfW, 104, tone.wash);
    swatch(x + 14, y + 22, tone.fill);
    write(name, x + 28, y + 22, { size: 10.5, bold: true, color: INK });
    // A share only means something when neither business lost money.
    if (totals.both.profit > 0 && totals.chargers.profit >= 0 && totals.prints.profit >= 0) {
      write(`${percent(t.profit, totals.both.profit)} of profit`, x + halfW - 14, y + 22, { size: 8.5, align: 'right' });
    }
    amount(money(t.profit), x + 14, y + 51, halfW - 28 - 40, 20);
    write('profit', x + 14 + measure(money(t.profit), 20, true) + 6, y + 51, { size: 9 });
    const facts = [
      ['Sold', t.count.toLocaleString('en-US')],
      ['Sales', money(t.sales)],
      ['Costs', money(t.cost)],
      ['Margin', percent(t.profit, t.sales)],
    ];
    const starts = [0, 42, 116, 190];
    facts.forEach(([label, value], f) => {
      write(label, x + 14 + starts[f], y + 74, { size: 8 });
      write(value, x + 14 + starts[f], y + 88, { size: 9.5, bold: true, color: INK });
    });
  });
  y += 104 + 32;

  // Profit by month, both businesses stacked. A month that lost money hangs
  // below the baseline.
  heading('Profit by month', MARGIN, y);
  let lx = width - MARGIN;
  for (const [name, tone] of [
    ['3D printing', PRINTS],
    ['Tesla chargers', CHARGERS],
  ]) {
    lx -= measure(name, 9, false);
    write(name, lx, y);
    lx -= 13;
    swatch(lx, y, tone.fill);
    lx -= 16;
  }
  y += 16;

  const plotH = 244;
  const plotTop = y + 14;
  const up = report.months.map((m) => Math.max(m.chargers.profit, 0) + Math.max(m.prints.profit, 0));
  const down = report.months.map((m) => Math.min(m.chargers.profit, 0) + Math.min(m.prints.profit, 0));
  const most = Math.max(...up, 0);
  const least = Math.min(...down, 0);
  const scale = plotH / (most - least || 1);
  const base = plotTop + most * scale;
  const slot = inner / report.months.length;
  const colW = Math.min(24, slot * 0.6);

  report.months.forEach((m, i) => {
    const cx = MARGIN + slot * (i + 0.5);
    const x = cx - colW / 2;
    const parts = [
      { v: m.chargers.profit, fill: CHARGERS.fill },
      { v: m.prints.profit, fill: PRINTS.fill },
    ];
    for (const sign of [1, -1]) {
      const stack = parts.filter((p) => p.v * sign > 0);
      let edge = base;
      stack.forEach((p, n) => {
        const h = Math.abs(p.v) * scale;
        const gap = n > 0 ? Math.min(2, h / 2) : 0;
        const end = n === stack.length - 1 ? (sign > 0 ? 'top' : 'bottom') : null;
        bar(x, sign > 0 ? edge - h : edge + gap, colW, h - gap, p.fill, end);
        edge -= sign * h;
      });
    }
    if (m.both.count) {
      write(fmtMoney(m.both.profit), cx, base - up[i] * scale - 5, { size: 8, bold: true, color: INK, align: 'center' });
    }
    write(monthName(m.date, 'short'), cx, plotTop + plotH + 15, { size: 8.5, align: 'center' });
  });
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.75);
  doc.line(MARGIN, base, width - MARGIN, base);
  y = plotTop + plotH + 15 + 24;

  const best = report.months.reduce((b, m) => (!b || m.both.profit > b.both.profit ? m : b), null);
  const topCharger = report.byProduct[0];
  const topItem = report.byItem[0];
  const highlights = [
    best && best.both.count && { label: 'Best month', name: monthName(best.date), sub: `${money(best.both.profit)} profit` },
    topCharger && { label: 'Top charger', name: plain(topCharger.name), sub: `${topCharger.count} sold, ${money(topCharger.profit)} profit` },
    topItem && { label: 'Top print', name: plain(topItem.name), sub: `${topItem.count} sold, ${money(topItem.profit)} profit` },
  ].filter(Boolean);
  const hiW = (inner - GAP * (highlights.length - 1)) / highlights.length;
  highlights.forEach((h, i) => {
    const x = MARGIN + i * (hiW + GAP);
    card(x, y, hiW, 66, CARD);
    write(h.label, x + 12, y + 18, { size: 8.5 });
    write(shorten(h.name, hiW - 24, 11.5, true), x + 12, y + 36, { size: 11.5, bold: true, color: INK });
    write(shorten(h.sub, hiW - 24, 8.5), x + 12, y + 52, { size: 8.5 });
  });

  // ---------------------------------------------------------------- page 2

  doc.addPage();
  y = MARGIN + 10;
  heading('Month by month', MARGIN, y);

  const amounts = (t) => [money(t.sales), money(t.cost), money(t.profit)];
  const group = (content, colSpan, fillColor) => ({ content, colSpan, styles: { halign: 'center', fillColor, textColor: INK } });
  autoTable(doc, {
    head: [
      [group('', 1, [255, 255, 255]), group('Tesla chargers', 3, CHARGERS.wash), group('3D printing', 3, PRINTS.wash), group('Both', 2, PROFIT_WASH)],
      ['', 'Sales', 'Costs', 'Profit', 'Sales', 'Costs', 'Profit', 'Sales', 'Profit'],
    ],
    body: report.months.map((m) => [
      monthName(m.date),
      ...amounts(m.chargers),
      ...amounts(m.prints),
      money(m.both.sales),
      money(m.both.profit),
    ]),
    foot: [['Total', ...amounts(totals.chargers), ...amounts(totals.prints), money(totals.both.sales), money(totals.both.profit)]],
    startY: y + 10,
    margin: { left: MARGIN, right: MARGIN },
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: { top: 4.2, bottom: 4.2, left: 4, right: 4 }, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.5 } },
    headStyles: { fontStyle: 'bold', textColor: MUTED },
    footStyles: { fontStyle: 'bold', textColor: INK, fillColor: CARD },
    didParseCell: ({ cell, column, section, row }) => {
      if (section === 'head' && row.index === 0) return;
      cell.styles.halign = column.index === 0 ? 'left' : 'right';
      // A month with nothing sold steps back instead of shouting $0.00.
      if (section === 'body' && column.index > 0 && cell.raw === '$0.00') cell.styles.textColor = [161, 161, 170];
    },
  });
  y = doc.lastAutoTable.finalY + 34;

  // Ranked bars: name and profit on one line, the bar underneath.
  function ranking(title, rows, tone, x, top) {
    heading(title, x, top);
    write('by profit', x + measure(title, 12.5, true) + 6, top, { size: 8.5, color: MUTED });
    const max = Math.max(...rows.map((r) => r.profit), 0) || 1;
    let ry = top + 20;
    for (const r of rows) {
      const value = money(r.profit);
      const valueW = measure(value, 9, true);
      const sold = `${r.count} sold`;
      const soldW = measure(sold, 8);
      const name = shorten(plain(r.name), halfW - valueW - soldW - 20, 9);
      write(name, x, ry, { color: INK });
      write(sold, x + measure(name, 9) + 6, ry, { size: 8, color: MUTED });
      write(value, x + halfW, ry, { bold: true, color: INK, align: 'right' });
      bar(x, ry + 5, halfW * Math.max(r.profit / max, 0), 6, tone.fill, 'right');
      ry += 25;
    }
    return ry;
  }

  const right = MARGIN + halfW + GAP;
  const columnTop = y;
  let leftEnd = columnTop;
  let rightEnd = columnTop;
  if (report.byItem.length) {
    leftEnd = ranking('Top prints', report.byItem.slice(0, TOP_ITEMS), PRINTS, MARGIN, columnTop);
  }
  if (report.byProduct.length) {
    rightEnd = ranking('Chargers', report.byProduct.slice(0, 5), CHARGERS, right, columnTop) + 14;
  }
  if (report.byPlatform.length) {
    rightEnd = ranking('Where prints sold', report.byPlatform.slice(0, 3), PRINTS, right, rightEnd);
  }
  y = Math.max(leftEnd, rightEnd) + 8;

  const notes = [
    'Counts completed prints (by order date) and sold chargers (by sale date). Costs are what is entered on each sale, plus what each sold charger cost to buy.',
    `Not deducted: gas, selling fees or anything else not entered on a sale, and chargers not sold yet. Sales tax is not separated out.${
      equipment ? ` Equipment and filament (${money(equipment)} in total) is not deducted either, because the sheet has no dates for it.` : ''
    }`,
  ];
  if (report.leftOut.length) {
    const named = report.leftOut.slice(0, 5).map((r) => `${plain(r.id)} (${r.why})`);
    const more = report.leftOut.length - named.length;
    notes.push(`Not counted, because something is missing in the sheet: ${named.join(', ')}${more ? ` and ${more} more` : ''}.`);
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const lines = notes.map((n) => doc.splitTextToSize(n, inner));
  const notesH = 20 + lines.reduce((s, l) => s + l.length * 10.5 + 3, 0);
  if (y + notesH > height - 40) {
    doc.addPage();
    y = MARGIN + 10;
  }
  write('About these numbers', MARGIN, y + 8, { size: 9, bold: true, color: INK });
  y += 22;
  for (const l of lines) {
    write(l, MARGIN, y, { size: 8, color: MUTED });
    y += l.length * 10.5 + 3;
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    write(`Hustle Desk, created ${fmtLong(report.created)}`, MARGIN, height - 24, { size: 8, color: MUTED });
    write(`${p} of ${pages}`, width - MARGIN, height - 24, { size: 8, color: MUTED, align: 'right' });
  }

  return { blob: doc.output('blob'), pages };
}

// `created` is a local moment, unlike the sheet's UTC dates.
function fmtLong(d) {
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}
