import { useState } from 'react';
import NumberField from './NumberField';
import { DELIVERY_OPTIONS } from '../lib/print';

const FIELDS = ['item', 'customer', 'hours', 'materialCost', 'otherCost', 'delivery', 'notes'];

// Corrects an order's details. onSave gets only the fields that changed and
// resolves to an error message, or null once the sheet has them - so a failed
// save keeps the form open with everything still typed in.
export default function OrderEditor({ order, onSave, onClose }) {
  const [start] = useState({
    item: order.item,
    customer: order.customer,
    hours: order.hrs,
    materialCost: order.materialCost,
    otherCost: order.otherCost,
    delivery: order.delivery,
    notes: order.notes,
  });
  const [form, setForm] = useState(start);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const text = (k) => ({ type: 'text', value: form[k], onChange: (e) => set(k)(e.target.value), autoComplete: 'off' });
  // A delivery that isn't on the list (or is blank) can stay as it is.
  const listed = DELIVERY_OPTIONS.some((d) => d.id === start.delivery);

  async function save(e) {
    e.preventDefault();
    if (saving) return;
    const changes = {};
    for (const k of FIELDS) {
      const v = typeof form[k] === 'string' ? form[k].trim() : form[k];
      if (v !== start[k]) changes[k] = v;
    }
    if (!Object.keys(changes).length) {
      onClose();
      return;
    }
    setSaving(true);
    setError(null);
    const failed = await onSave(changes);
    if (failed) {
      setError(failed);
      setSaving(false);
    } else {
      onClose();
    }
  }

  return (
    <form onSubmit={save} aria-label={`Edit ${order.id}`}>
      <label>
        <span>Item</span>
        <input {...text('item')} />
      </label>
      <label>
        <span>Customer</span>
        <input {...text('customer')} placeholder="optional" />
      </label>
      <label>
        <span>Print time</span>
        <NumberField value={form.hours} onChange={set('hours')} suffix="h" />
      </label>
      <label>
        <span>Material cost</span>
        <NumberField value={form.materialCost} onChange={set('materialCost')} prefix="$" />
      </label>
      <label>
        <span>Other cost</span>
        <NumberField value={form.otherCost} onChange={set('otherCost')} prefix="$" />
      </label>
      <label>
        <span>Delivery</span>
        <select value={form.delivery} onChange={(e) => set('delivery')(e.target.value)}>
          {!listed && <option value={start.delivery}>{start.delivery || 'Not set'}</option>}
          {DELIVERY_OPTIONS.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Notes</span>
        <input {...text('notes')} placeholder="optional" />
      </label>

      {error && (
        <p role="alert">
          {error}
        </p>
      )}

      <div className="buttons">
        <button type="button" className="ghost" onClick={onClose} disabled={saving}>
          Discard
        </button>
        <button type="submit" className="solid" disabled={saving || !form.item.trim() || !(form.hours > 0)}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>

      <style jsx>{`
        label {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          min-height: 48px;
          padding: 5px 0;
          font-size: 13px;
          color: var(--ink-2);
          border-bottom: 1px solid var(--line);
        }
        label > span:first-child {
          flex-shrink: 0;
        }
        input,
        select {
          flex: 1;
          min-width: 0;
          background: none;
          border: none;
          color: var(--ink);
          font-family: inherit;
          font-size: 16px;
          text-align: right;
          padding: 8px 0;
        }
        select {
          flex: 0 1 auto;
          background: var(--surface-2);
          border: 1px solid var(--line);
          border-radius: 10px;
          padding: 8px 10px;
          text-align: left;
        }
        input::placeholder {
          color: var(--muted);
        }
        p {
          margin: 10px 0 0;
          font-size: 12.5px;
          line-height: 1.4;
          color: var(--critical);
        }
        .buttons {
          display: flex;
          gap: 8px;
          margin-top: 12px;
        }
        button {
          flex: 1;
          min-height: 40px;
          border-radius: 9px;
          font-size: 12.5px;
          font-weight: 650;
        }
        .ghost {
          background: var(--surface-2);
          border: 1px solid var(--line);
          color: var(--ink-2);
        }
        .solid {
          background: var(--ink);
          border: none;
          color: #0a0a0b;
        }
        button:disabled {
          opacity: 0.5;
        }
      `}</style>
    </form>
  );
}
