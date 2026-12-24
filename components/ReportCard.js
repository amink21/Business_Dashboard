import { useMemo, useState } from 'react';
import Card from './Card';
import { fmtMoney } from '../lib/data';
import { buildReport, reportYears } from '../lib/report';

// Phones get the share sheet (save to Files, email it, print it); computers get
// a normal download, which is also the fallback if sharing isn't allowed.
async function deliver(blob, name) {
  const file = new File([blob], name, { type: 'application/pdf' });
  const touch = window.matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (err) {
      if (err.name === 'AbortError') return 'closed';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
  return 'downloaded';
}

export default function ReportCard({ orders, items, equipment }) {
  const years = useMemo(() => reportYears(orders, items), [orders, items]);
  const [picked, setPicked] = useState(null);
  const year = picked || years[0];
  const report = useMemo(() => (year ? buildReport(orders, items, year) : null), [orders, items, year]);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  if (!report) return null;

  async function create() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const { drawReport, reportFileName } = await import('../lib/reportPdf');
      const name = reportFileName(report);
      const { blob, pages } = drawReport(report, { equipment });
      const how = await deliver(blob, name);
      if (how === 'downloaded') setMessage(`Downloaded ${name} (${pages} pages).`);
      if (how === 'shared') setMessage(`Your ${year} report is ready (${pages} pages).`);
    } catch (err) {
      setError('Could not create the PDF. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const { sales, profit } = report.totals.both;

  return (
    <Card title="Year-end report" note="both businesses">
      <div className="top">
        <div>
          <div className="profit">{fmtMoney(profit, true)} profit</div>
          <div className="sub">
            on {fmtMoney(sales, true)} in sales, {year}
            {report.toDate ? ' so far' : ''}
          </div>
        </div>
        {years.length > 1 && (
          <select aria-label="Report year" value={year} onChange={(e) => setPicked(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        )}
      </div>

      <button type="button" className="create" onClick={create} disabled={busy}>
        {busy ? 'Creating…' : `Create ${year} PDF`}
      </button>

      {report.leftOut.length > 0 && (
        <p className="note">
          {report.leftOut.length} sale{report.leftOut.length === 1 ? ' isn’t' : 's aren’t'} counted because a price or
          date is missing: {report.leftOut.map((r) => r.id || r.name).join(', ')}.
        </p>
      )}
      {message && (
        <p className="ok" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}

      <style jsx>{`
        .top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .profit {
          font-size: 17px;
          font-weight: 700;
          color: var(--ink);
          font-variant-numeric: tabular-nums;
        }
        .sub {
          font-size: 12.5px;
          color: var(--ink-2);
          margin-top: 2px;
          font-variant-numeric: tabular-nums;
        }
        select {
          background: var(--surface-2);
          border: 1px solid var(--line);
          border-radius: 10px;
          color: var(--ink);
          font-family: inherit;
          font-size: 16px;
          padding: 8px 10px;
        }
        .create {
          width: 100%;
          margin-top: 14px;
          min-height: 46px;
          border: none;
          border-radius: 12px;
          background: var(--ink);
          color: #0a0a0b;
          font-size: 14px;
          font-weight: 650;
          transition: transform 120ms ease;
        }
        .create:active:not(:disabled) {
          transform: scale(0.97);
        }
        .create:disabled {
          opacity: 0.5;
        }
        p {
          font-size: 12.5px;
          line-height: 1.4;
          margin: 10px 0 0;
        }
        .note {
          color: var(--ink-2);
        }
        .ok {
          color: var(--accent);
        }
        .bad {
          color: var(--critical);
        }
      `}</style>
    </Card>
  );
}
