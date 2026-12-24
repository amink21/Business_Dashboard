import { useState } from 'react';

// A comma counts as a decimal point: phones set to French show one on the
// number pad instead of a dot. Returns null for anything that isn't a number.
function clean(text) {
  const t = text.replace(/,/g, '.').replace(/[^\d.]/g, '');
  return /^\d*\.?\d*$/.test(t) ? t : null;
}

// A number you type. While it is being edited the raw text is kept here, so
// half-typed values like "7." or an empty box aren't rewritten mid-keystroke;
// the parent only ever sees a number, with empty counting as 0.
export default function NumberField({ value, onChange, prefix, suffix, whole = false }) {
  const [draft, setDraft] = useState(null);

  function edit(e) {
    const text = clean(e.target.value);
    if (text === null || (whole && text.includes('.'))) return;
    setDraft(text);
    onChange(Number(text) || 0);
  }

  // A draft that no longer matches means the parent changed the value itself,
  // for example by resetting the form.
  const shown = draft !== null && (Number(draft) || 0) === value ? draft : String(value);

  return (
    <span className="field">
      {prefix && <span className="unit">{prefix}</span>}
      <input
        type="text"
        inputMode={whole ? 'numeric' : 'decimal'}
        autoComplete="off"
        placeholder="0"
        value={shown}
        onChange={edit}
        // Select what's there, so typing replaces it instead of adding to it.
        onFocus={(e) => e.target.select()}
        onBlur={() => setDraft(null)}
      />
      {suffix && <span className="unit">{suffix}</span>}

      <style jsx>{`
        .field {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          width: 112px;
          background: var(--surface-2);
          border: 1px solid var(--line);
          border-radius: 10px;
          padding: 0 12px;
        }
        .field:focus-within {
          border-color: var(--accent);
        }
        input {
          flex: 1;
          min-width: 0;
          width: 100%;
          background: none;
          border: none;
          outline: none;
          color: var(--ink);
          font-size: 16px;
          font-weight: 650;
          text-align: right;
          padding: 9px 0;
          font-variant-numeric: tabular-nums;
        }
        input::placeholder {
          color: var(--muted);
        }
        .unit {
          font-size: 13px;
          font-weight: 550;
          color: var(--muted);
        }
      `}</style>
    </span>
  );
}
