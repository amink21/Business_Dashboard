import Head from 'next/head';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';
import AppShell from '../components/AppShell';
import ChargerCard from '../components/ChargerCard';
import Icon from '../components/Icon';
import IconButton from '../components/IconButton';
import QueueCard from '../components/QueueCard';
import SegmentedTabs from '../components/SegmentedTabs';
import Skeleton from '../components/Skeleton';
import { fmtMoney } from '../lib/data';
import { openCount } from '../lib/home';
import { normalize as normalizePrint, queueBucket, searchOrders } from '../lib/print';
import { removeRow, saveRow, useSheetData } from '../lib/sheetStore';
import { normalize as normalizeTesla, teslaBucket } from '../lib/tesla';

const HUSTLES = [
  { id: 'prints', label: 'Prints' },
  { id: 'chargers', label: 'Chargers' },
];

const PRINT_TABS = [
  { id: 'toPrint', label: 'To print' },
  { id: 'pickup', label: 'Pickup' },
  { id: 'done', label: 'Done' },
  { id: 'cancelled', label: 'Cancelled' },
];
const CHARGER_TABS = [
  { id: 'available', label: 'Available' },
  { id: 'pending', label: 'Pending' },
  { id: 'sold', label: 'Sold' },
];

const PRINT_SUMMARY = {
  toPrint: (list) => ({
    left: `${list.reduce((s, o) => s + o.hrs, 0).toFixed(0)} h of printing queued`,
    right: fmtMoney(list.reduce((s, o) => s + o.sale, 0), true),
  }),
  pickup: (list) => ({
    left: `${list.length} waiting for pickup`,
    right: fmtMoney(list.reduce((s, o) => s + o.sale, 0), true),
  }),
  done: (list) => ({
    left: `${list.length} completed`,
    right: fmtMoney(list.reduce((s, o) => s + o.sale, 0), true),
  }),
  cancelled: (list) => ({
    left: `${list.length} cancelled`,
    right: fmtMoney(list.reduce((s, o) => s + o.sale, 0), true),
  }),
};
const CHARGER_SUMMARY = {
  available: (list) => ({
    left: `${list.length} in stock`,
    right: fmtMoney(list.reduce((s, i) => s + i.buy, 0), true),
  }),
  pending: (list) => ({
    left: `${list.length} pending pickup`,
    right: fmtMoney(list.reduce((s, i) => s + (i.sale || i.buy), 0), true),
  }),
  sold: (list) => ({
    left: `${list.length} sold`,
    right: fmtMoney(list.reduce((s, i) => s + i.sale, 0), true),
  }),
};

export default function Queue() {
  const router = useRouter();
  const { rawPrint, rawTesla, loading, error } = useSheetData();
  const [writeError, setWriteError] = useState(null);

  const [hustle, setHustle] = useState('prints');
  const [printTab, setPrintTab] = useState('toPrint');
  const [chargerTab, setChargerTab] = useState('available');
  const [productFilter, setProductFilter] = useState('all');
  const [expanded, setExpanded] = useState(null);
  const [savingKey, setSavingKey] = useState(null);
  const [search, setSearch] = useState('');
  // A short "it worked" message. An object, so the same text twice in a row
  // still restarts the timer.
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const orders = useMemo(() => normalizePrint(rawPrint), [rawPrint]);
  const items = useMemo(() => normalizeTesla(rawTesla), [rawTesla]);

  const printBuckets = useMemo(() => {
    const out = { toPrint: [], pickup: [], done: [], cancelled: [] };
    for (const o of orders) {
      const b = queueBucket(o.status);
      if (b) out[b].push(o);
    }
    out.toPrint.sort((a, b) => (a.date && b.date ? a.date - b.date : 0));
    out.pickup.sort((a, b) => (a.date && b.date ? a.date - b.date : 0));
    out.done.sort((a, b) => (a.date && b.date ? b.date - a.date : 0));
    out.cancelled.sort((a, b) => (a.date && b.date ? b.date - a.date : 0));
    return out;
  }, [orders]);

  const chargerBuckets = useMemo(() => {
    const out = { available: [], pending: [], sold: [] };
    for (const i of items) {
      const b = teslaBucket(i.status);
      if (b) out[b].push(i);
    }
    out.available.sort((a, b) => (a.date && b.date ? a.date - b.date : 0));
    out.pending.sort((a, b) => (a.date && b.date ? a.date - b.date : 0));
    out.sold.sort((a, b) => (a.date && b.date ? b.date - a.date : 0));
    return out;
  }, [items]);

  const open = useMemo(() => openCount(orders, items), [orders, items]);
  const openValue =
    printBuckets.toPrint.reduce((s, o) => s + o.sale, 0) +
    printBuckets.pickup.reduce((s, o) => s + o.sale, 0) +
    chargerBuckets.available.reduce((s, i) => s + i.buy, 0) +
    chargerBuckets.pending.reduce((s, i) => s + (i.sale || i.buy), 0);

  // Searching looks through every stage at once, so it replaces the tabs.
  const searching = search.trim() !== '';
  const found = useMemo(() => searchOrders(orders, search), [orders, search]);
  const printList = searching ? found : printBuckets[printTab];
  const chargerList = chargerBuckets[chargerTab];
  const printSummary = searching
    ? {
        left: `${found.length} order${found.length === 1 ? '' : 's'} found`,
        right: fmtMoney(found.reduce((s, o) => s + o.sale, 0), true),
      }
    : PRINT_SUMMARY[printTab](printList);

  // Which products actually show up in the current status bucket, and how
  // many of each - so the chip row only ever offers filters that do
  // something, and never strands you on an empty list with no visible reason.
  const chargerProductCounts = useMemo(() => {
    const map = new Map();
    for (const i of chargerList) map.set(i.product, (map.get(i.product) || 0) + 1);
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([product, count]) => ({ product, count }));
  }, [chargerList]);

  const chargerListFiltered = useMemo(
    () => (productFilter === 'all' ? chargerList : chargerList.filter((i) => i.product === productFilter)),
    [chargerList, productFilter]
  );
  const chargerSummary = CHARGER_SUMMARY[chargerTab](chargerListFiltered);

  function switchHustle(next) {
    setHustle(next);
    setExpanded(null);
  }

  function switchChargerTab(next) {
    setChargerTab(next);
    setProductFilter('all');
  }

  // Both hustles write through the same shape - POST, PIN retry on 401 - just
  // to a different endpoint. The store handles the optimistic update and
  // rollback; `run` is whichever of its writes this is. Resolves to the error
  // message, or null if it saved.
  async function sendWrite(kind, idValue, body, run) {
    const url = kind === 'print' ? '/api/order' : '/api/tesla';

    const post = (pin) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(pin ? { 'x-dashboard-pin': pin } : {}),
        },
        body: JSON.stringify(body),
      });

    async function send() {
      let stored = null;
      try {
        stored = window.localStorage.getItem('dashboardPin');
      } catch (err) {
        stored = null;
      }

      let res = await post(stored);
      if (res.status === 401) {
        const entered = window.prompt('PIN required to change orders');
        if (!entered) throw new Error('Cancelled.');
        try {
          window.localStorage.setItem('dashboardPin', entered);
        } catch (err) {
          /* private mode - it just asks again next time */
        }
        res = await post(entered);
      }

      const resBody = await res.json();
      if (!res.ok) throw new Error(resBody.error || 'Could not save.');
    }

    setSavingKey(idValue);
    setWriteError(null);
    try {
      await run(send);
      return null;
    } catch (e) {
      return e.message;
    } finally {
      setSavingKey(null);
    }
  }

  async function saveWrite(kind, idValue, body) {
    const patch = {
      ...(body.status !== undefined ? { Status: body.status } : {}),
      ...(body.salePrice !== undefined ? { 'Sale Price': body.salePrice } : {}),
    };
    const failed = await sendWrite(kind, idValue, body, (send) => saveRow(kind, idValue, patch, send));
    if (failed) setWriteError(failed);
    return failed;
  }

  async function removeOrder(o) {
    setExpanded(null);
    const failed = await sendWrite('print', o.id, { action: 'delete', orderId: o.id, item: o.item }, (send) =>
      removeRow('print', o.id, send)
    );
    if (failed) setWriteError(failed);
    else setNotice({ text: `${o.item} was removed.` });
  }

  async function cancelOrder(o) {
    setExpanded(null);
    const failed = await saveWrite('print', o.id, { orderId: o.id, status: 'Cancelled' });
    if (!failed) setNotice({ text: `${o.item} was marked cancelled.` });
  }

  // The edit form shows its own error, next to what was typed.
  async function editOrder(o, changes) {
    const patch = {};
    if (changes.item !== undefined) patch['Item / Model'] = changes.item;
    if (changes.customer !== undefined) patch.Customer = changes.customer;
    if (changes.notes !== undefined) patch.Notes = changes.notes;
    if (changes.hours !== undefined) patch['Print Hrs'] = changes.hours;
    if (changes.materialCost !== undefined) patch['Material Cost'] = changes.materialCost;
    if (changes.otherCost !== undefined) patch['Other Costs'] = changes.otherCost;
    if (changes.delivery !== undefined) patch.Delivery = changes.delivery;
    const failed = await sendWrite('print', o.id, { action: 'edit', orderId: o.id, item: o.item, changes }, (send) =>
      saveRow('print', o.id, patch, send)
    );
    if (!failed) setNotice({ text: `${changes.item || o.item} was updated.` });
    return failed;
  }

  return (
    <>
      <Head>
        <title>Queue — Hustle Desk</title>
      </Head>

      <AppShell
        kicker={`${open} OPEN · ${fmtMoney(openValue)}`}
        title="Queue"
        queueBadge={open}
        actions={
          <IconButton
            name="plus"
            label={hustle === 'prints' ? 'Add a job from a quote' : 'Log new charger stock'}
            onClick={() => router.push(hustle === 'prints' ? '/quote' : '/quote?tab=chargers')}
          />
        }
      >
        {error && <div className="error">{error}</div>}
        {writeError && (
          <div className="error">
            {writeError}{' '}
            <button type="button" className="dismiss" onClick={() => setWriteError(null)}>
              Dismiss
            </button>
          </div>
        )}

        <div className="hustleWrap">
          <SegmentedTabs options={HUSTLES} value={hustle} onChange={switchHustle} ariaLabel="Hustle" />
        </div>

        {hustle === 'prints' ? (
          <>
            <div className="search">
              <input
                type="text"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                aria-label="Search orders"
                placeholder="Search all orders by item or customer"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button type="button" className="clear" aria-label="Clear search" onClick={() => setSearch('')}>
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>

            {!searching && (
              <SegmentedTabs
                options={PRINT_TABS.map((t) => ({ ...t, count: printBuckets[t.id].length }))}
                value={printTab}
                onChange={setPrintTab}
                ariaLabel="Print queue stage"
              />
            )}

            <div className="summary">
              <span>{printSummary.left}</span>
              <span className="sVal">{printSummary.right}</span>
            </div>

            {loading && !rawPrint.length ? (
              <Skeleton rows={3} />
            ) : printList.length ? (
              <ul className="list">
                {printList.map((o) => (
                  <QueueCard
                    key={o.id || `${o.item}-${o.date?.getTime()}`}
                    order={o}
                    expanded={expanded === o.id}
                    onToggle={() => setExpanded((cur) => (cur === o.id ? null : o.id))}
                    onAdvance={(status) => saveWrite('print', o.id, { orderId: o.id, status })}
                    onEditPrice={(price) => saveWrite('print', o.id, { orderId: o.id, salePrice: price })}
                    onEdit={(changes) => editOrder(o, changes)}
                    onCancel={() => cancelOrder(o)}
                    onRemove={() => removeOrder(o)}
                    showStatus={searching}
                    saving={savingKey === o.id}
                  />
                ))}
              </ul>
            ) : (
              <div className="empty">Nothing here.</div>
            )}
          </>
        ) : (
          <>
            <SegmentedTabs
              options={CHARGER_TABS.map((t) => ({ ...t, count: chargerBuckets[t.id].length }))}
              value={chargerTab}
              onChange={switchChargerTab}
              ariaLabel="Charger queue stage"
            />

            {chargerProductCounts.length > 0 && (
              <div className="chips">
                <button
                  type="button"
                  className={`chip ${productFilter === 'all' ? 'on' : ''}`}
                  onClick={() => setProductFilter('all')}
                >
                  All
                  <span className="chipCount">{chargerList.length}</span>
                </button>
                {chargerProductCounts.map(({ product, count }) => (
                  <button
                    key={product}
                    type="button"
                    className={`chip ${productFilter === product ? 'on' : ''}`}
                    onClick={() => setProductFilter(product)}
                  >
                    {product}
                    <span className="chipCount">{count}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="summary">
              <span>{chargerSummary.left}</span>
              <span className="sVal">{chargerSummary.right}</span>
            </div>

            {loading && !rawTesla.length ? (
              <Skeleton rows={3} />
            ) : chargerListFiltered.length ? (
              <ul className="list">
                {chargerListFiltered.map((i) => (
                  <ChargerCard
                    key={i.id}
                    item={i}
                    expanded={expanded === i.id}
                    onToggle={() => setExpanded((cur) => (cur === i.id ? null : i.id))}
                    onAdvance={(status) => saveWrite('charger', i.id, { itemId: i.id, status })}
                    onEditPrice={(price) => saveWrite('charger', i.id, { itemId: i.id, salePrice: price })}
                    saving={savingKey === i.id}
                  />
                ))}
              </ul>
            ) : (
              <div className="empty">Nothing here.</div>
            )}
          </>
        )}
        {notice && (
          <div className="notice" role="status">
            {notice.text}
          </div>
        )}
      </AppShell>

      <style jsx>{`
        .search {
          position: relative;
          margin-bottom: 10px;
        }
        .search input {
          width: 100%;
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: 10px;
          color: var(--ink);
          font-size: 16px;
          padding: 10px 44px 10px 13px;
        }
        .search input::placeholder {
          color: var(--ink-2);
          font-size: 14px;
        }
        .clear {
          position: absolute;
          top: 0;
          right: 0;
          bottom: 0;
          width: 44px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: none;
          border: none;
          color: var(--ink-2);
        }
        .notice {
          position: fixed;
          left: 16px;
          right: 16px;
          bottom: calc(86px + env(safe-area-inset-bottom, 0px));
          z-index: 30;
          max-width: 420px;
          margin: 0 auto;
          background: var(--surface-3);
          border: 1px solid var(--accent);
          border-radius: 12px;
          color: var(--ink);
          font-size: 13.5px;
          font-weight: 600;
          text-align: center;
          padding: 12px 14px;
        }
        .error {
          background: rgba(208, 59, 59, 0.12);
          border: 1px solid rgba(208, 59, 59, 0.35);
          color: var(--critical);
          font-size: 12.5px;
          border-radius: 9px;
          padding: 10px 12px;
          margin-bottom: 12px;
        }
        .dismiss {
          background: none;
          border: none;
          color: inherit;
          text-decoration: underline;
          font-size: 12px;
          padding: 0 2px;
        }
        .hustleWrap {
          margin-top: 6px;
          margin-bottom: 10px;
        }
        .chips {
          display: flex;
          gap: 6px;
          overflow-x: auto;
          padding: 10px 2px 2px;
        }
        .chip {
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          background: var(--surface);
          border: 1px solid var(--line);
          color: var(--ink-2);
          font-size: 11.5px;
          font-weight: 600;
          padding: 6px 11px;
          border-radius: 999px;
          white-space: nowrap;
          transition: transform 120ms ease;
        }
        .chip:active {
          transform: scale(0.95);
        }
        .chip.on {
          background: var(--chargers-wash);
          border-color: var(--chargers);
          color: var(--chargers);
        }
        .chipCount {
          font-variant-numeric: tabular-nums;
          opacity: 0.75;
        }
        .summary {
          display: flex;
          justify-content: space-between;
          font-size: 12.5px;
          color: var(--muted);
          padding: 14px 2px 10px;
        }
        .sVal {
          color: var(--ink-2);
          font-weight: 650;
          font-variant-numeric: tabular-nums;
        }
        .list {
          list-style: none;
          margin: 0;
          padding: 0;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .empty {
          text-align: center;
          color: var(--muted);
          font-size: 13px;
          padding: 40px 0;
        }
      `}</style>
    </>
  );
}
