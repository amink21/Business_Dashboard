import { fmtDate, fmtMoney } from '../lib/data';

const SHOWN = 5;

// Sits under the Item box on the Quote form: matching items to tap while
// typing, then what that item has sold for once the name matches one.
export default function PastItems({ suggestions, match, filledFrom, onPick }) {
  if (!suggestions.length && !match) return null;

  return (
    <div className="past">
      {suggestions.length > 0 && (
        <ul aria-label="Items you have made before">
          {suggestions.map((s) => (
            <li key={s.key}>
              <button type="button" onClick={() => onPick(s)}>
                <span className="name">{s.name}</span>
                <span className="meta">
                  {s.count}× · last {fmtMoney(s.lastPrice, true)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {match && match.priced.length > 0 && (
        <div className="history">
          {filledFrom && (
            <p className="filled" role="status">
              Filled in from your {[filledFrom.date && fmtDate(filledFrom.date), filledFrom.delivery].filter(Boolean).join(' ')} order.
            </p>
          )}
          <div className="line head">
            <span>
              {match.count} past order{match.count === 1 ? '' : 's'}
            </span>
            <span>
              {match.min === match.max
                ? fmtMoney(match.min, true)
                : `${fmtMoney(match.min, true)} – ${fmtMoney(match.max, true)}`}
            </span>
          </div>
          {match.priced.slice(0, SHOWN).map((o, i) => (
            <div className="line" key={o.id || i}>
              <span>{[o.date && fmtDate(o.date), o.delivery].filter(Boolean).join(' · ') || 'No date'}</span>
              <span>{fmtMoney(o.sale, true)}</span>
            </div>
          ))}
        </div>
      )}

      <style jsx>{`
        .past {
          padding: 6px 0 12px;
          border-bottom: 1px solid var(--line);
        }
        ul {
          list-style: none;
          margin: 0;
          padding: 0;
        }
        button {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          min-height: 44px;
          padding: 0 12px;
          margin: 4px 0;
          background: var(--surface-2);
          border: 1px solid var(--line);
          border-radius: 10px;
          color: var(--ink);
          font-size: 13.5px;
          text-align: left;
        }
        .name {
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-weight: 600;
        }
        .meta {
          flex-shrink: 0;
          font-size: 12px;
          color: var(--muted);
          font-variant-numeric: tabular-nums;
        }
        .history {
          padding-top: 6px;
          font-size: 12.5px;
          color: var(--muted);
          font-variant-numeric: tabular-nums;
        }
        .filled {
          margin: 0 0 8px;
          color: var(--accent);
        }
        .line {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          padding: 3px 0;
        }
        .head {
          color: var(--ink);
          font-weight: 600;
        }
      `}</style>
    </div>
  );
}
