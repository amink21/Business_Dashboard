import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { fmtDate, fmtMoney } from './data';

// Loaded only when a report is asked for - the PDF library is bigger than the
// rest of the app put together.

const MARGIN = 44;
const INK = [24, 24, 27];
const MUTED = [110, 110, 118];
const LINE = [222, 222, 227];
const TOP_ITEMS = 20;

const money = (v) => fmtMoney(v, true);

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
  let y = MARGIN + 14;

  doc.setProperties({ title: `Hustle Desk ${report.year} sales report` });

  function text(value, { size = 9.5, bold = false, color = MUTED, gap = 4 } = {}) {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    for (const line of doc.splitTextToSize(value, inner)) {
      if (y > height - MARGIN - 20) {
        doc.addPage();
        y = MARGIN + 14;
      }
      doc.text(line, MARGIN, y);
      y += size * 1.35;
    }
    y += gap;
  }

  function heading(value) {
    // Keep a heading with at least the first few rows under it.
    if (y > height - MARGIN - 110) {
      doc.addPage();
      y = MARGIN;
    }
    y += 14;
    text(value, { size: 13, bold: true, color: INK, gap: 2 });
  }

  // `left` columns hold text; the rest are amounts, lined up on the right.
  function table({ head, body, foot, left = 1, widths = {} }) {
    const columnStyles = {};
    const columns = (body[0] || foot[0]).length;
    for (let i = 0; i < columns; i += 1) {
      columnStyles[i] = { halign: i < left ? 'left' : 'right', ...(widths[i] ? { cellWidth: widths[i] } : {}) };
    }
    autoTable(doc, {
      head,
      body,
      foot,
      startY: y,
      margin: { left: MARGIN, right: MARGIN, top: MARGIN, bottom: MARGIN + 12 },
      theme: 'plain',
      showFoot: 'lastPage',
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 8.5, cellPadding: { top: 4, bottom: 4, left: 5, right: 5 }, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.5 } },
      headStyles: { fontStyle: 'bold', textColor: MUTED, fillColor: [246, 246, 248] },
      footStyles: { fontStyle: 'bold', textColor: INK, fillColor: [246, 246, 248] },
      columnStyles,
      // Column alignment only reaches body cells on its own.
      didParseCell: ({ cell, column, section }) => {
        if (section !== 'body' && cell.colSpan === 1) cell.styles.halign = column.index < left ? 'left' : 'right';
      },
    });
    y = doc.lastAutoTable.finalY + 8;
  }

  const { totals } = report;
  const amounts = (t) => [money(t.sales), money(t.cost), money(t.profit)];

  text(`${report.year} sales report`, { size: 22, bold: true, color: INK, gap: 0 });
  text(
    `3D printing and Tesla chargers, ${report.toDate ? `January 1 to ${fmtLong(report.created)} (year to date)` : `January 1 to December 31, ${report.year}`}`,
    { size: 10.5 }
  );

  heading('Summary');
  table({
    head: [['', 'Sold', 'Sales', 'Costs', 'Profit']],
    body: [
      ['3D printing', totals.prints.count, ...amounts(totals.prints)],
      ['Tesla chargers', totals.chargers.count, ...amounts(totals.chargers)],
    ],
    foot: [['Total', totals.both.count, ...amounts(totals.both)]],
  });

  heading('By month');
  table({
    head: [
      [
        { content: '', colSpan: 1 },
        { content: '3D printing', colSpan: 3, styles: { halign: 'center' } },
        { content: 'Tesla chargers', colSpan: 3, styles: { halign: 'center' } },
        { content: 'Both', colSpan: 2, styles: { halign: 'center' } },
      ],
      ['Month', 'Sales', 'Costs', 'Profit', 'Sales', 'Costs', 'Profit', 'Sales', 'Profit'],
    ],
    body: report.months.map((m) => [
      m.date.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' }),
      ...amounts(m.prints),
      ...amounts(m.chargers),
      money(m.both.sales),
      money(m.both.profit),
    ]),
    foot: [['Total', ...amounts(totals.prints), ...amounts(totals.chargers), money(totals.both.sales), money(totals.both.profit)]],
  });

  heading('What these numbers include');
  const notes = [
    'Only finished sales count: completed prints and sold chargers. Open and cancelled orders are left out.',
    'Prints are listed by order date, because the sheet does not record when they were completed. Chargers are listed by sale date.',
    'Costs are the material and other costs entered on each print, and the purchase price of each charger sold.',
    'Not deducted: anything not entered on those rows, such as gas, selling fees, equipment, or chargers bought but not sold yet. Sales tax is not separated out.',
  ];
  if (equipment) {
    notes.push(`Your sheet also lists ${money(equipment)} spent on equipment and filament overall. It has no dates, so it is not deducted here.`);
  }
  if (report.leftOut.length) {
    notes.push(
      `Not counted because something is missing in the sheet: ${report.leftOut
        .map((r) => `${plain(r.id)} ${plain(r.name)} (${r.why})`)
        .join('; ')}.`
    );
  }
  notes.forEach((n) => text(`-  ${n}`, { gap: 2 }));

  const breakdown = (rows) => rows.map((r) => [plain(r.name), r.count, ...amounts(r)]);
  const head = (name) => [[name, 'Sold', 'Sales', 'Costs', 'Profit']];

  if (report.byProduct.length) {
    heading('Chargers by product');
    table({ head: head('Product'), body: breakdown(report.byProduct) });
  }
  if (report.byPlatform.length) {
    heading('Prints by platform');
    table({ head: head('Platform'), body: breakdown(report.byPlatform) });
  }
  if (report.byItem.length) {
    heading('Prints by item');
    const rest = report.byItem.slice(TOP_ITEMS);
    const body = breakdown(report.byItem.slice(0, TOP_ITEMS));
    if (rest.length) {
      const sum = (k) => rest.reduce((s, r) => s + r[k], 0);
      body.push([`${rest.length} other item${rest.length === 1 ? '' : 's'}`, sum('count'), money(sum('sales')), money(sum('cost')), money(sum('profit'))]);
    }
    table({ head: head('Item'), body });
  }

  const list = (title, rows, t) => {
    if (!rows.length) return;
    heading(title);
    table({
      head: [['Date', 'ID', 'Item', 'Sales', 'Costs', 'Profit']],
      body: rows.map((r) => [fmtDate(r.date), plain(r.id), plain(r.name), money(r.sales), money(r.cost), money(r.sales - r.cost)]),
      foot: [['Total', '', `${t.count} sold`, ...amounts(t)]],
      left: 3,
      widths: { 0: 50, 1: 56 },
    });
  };
  list('Every print sold', report.prints, totals.prints);
  list('Every charger sold', report.chargers, totals.chargers);

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(`Hustle Desk ${report.year} report, created ${fmtLong(report.created)}`, MARGIN, height - 26);
    doc.text(`Page ${p} of ${pages}`, width - MARGIN, height - 26, { align: 'right' });
  }

  return { blob: doc.output('blob'), pages };
}

// `created` is a local moment, unlike the sheet's UTC dates.
function fmtLong(d) {
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}
