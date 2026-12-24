import { useEffect, useSyncExternalStore } from 'react';

// One in-memory copy of both sheet tabs, shared by every page. It lives at
// module level, so it survives client-side navigation: switching tabs paints
// from here straight away instead of downloading the sheet again.

// Opening a page with a copy older than this refreshes it in the background.
const MAX_AGE_MS = 60 * 1000;

const INITIAL = {
  rawPrint: [],
  rawTesla: [],
  // undefined = not read yet, null = could not be read
  summaryRows: undefined,
  // True during any request, including background ones. Pages that want a
  // placeholder should also check that there is nothing to show yet.
  loading: true,
  error: null,
  syncedAt: null,
  // The last answer came from the service worker's offline copy.
  stale: false,
};

let state = INITIAL;
const listeners = new Set();

// Only the newest run may write its result; bumping this abandons older ones.
let run = 0;
let inflight = null;
let pendingWrites = 0;
let summaryFor = null;

function set(patch) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

async function fetchTab(query, failure) {
  const res = await fetch(`/api/sheet?tab=${query}`);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || failure);
  return { body, cached: res.headers.get('x-from-cache') === '1' };
}

// Joins a request already under way, unless `force` is set - after a write, an
// answer that was requested before the write is no use.
export function refresh({ force = false } = {}) {
  // The last pending write refreshes when it lands. Reading now could put the
  // old value back over an edit that is still being saved.
  if (pendingWrites) return Promise.resolve();
  if (inflight && !force) return inflight;

  run += 1;
  const id = run;
  set({ loading: true, error: null });

  inflight = (async () => {
    try {
      const [p, t] = await Promise.all([
        fetchTab('print', 'Failed to load prints'),
        fetchTab('tesla', 'Failed to load chargers'),
      ]);
      if (id !== run) return;

      const first = !state.syncedAt;
      const stale = p.cached || t.cached;
      const next = { stale };
      // What is in memory is never older than the offline copy, and may hold an
      // edit made since, so the offline copy only ever fills an empty store.
      if (first || !p.cached) next.rawPrint = p.body;
      if (first || !t.cached) next.rawTesla = t.body;
      if (first || !stale) next.syncedAt = new Date();
      set(next);
    } catch (e) {
      if (id === run) set({ error: e.message });
    } finally {
      if (id === run) {
        inflight = null;
        set({ loading: false });
      }
    }
  })();
  return inflight;
}

// Only Stats needs the summary tab, so it is read on request, once per sync.
export async function loadSummary() {
  const at = state.syncedAt;
  if (!at || summaryFor === at) return;
  summaryFor = at;
  try {
    const { body } = await fetchTab('printSummary&raw=1', 'Failed to load the summary');
    set({ summaryRows: body.rows });
  } catch (e) {
    if (!state.summaryRows) set({ summaryRows: null });
  }
}

const TABS = {
  print: { key: 'rawPrint', idColumn: 'Order ID' },
  charger: { key: 'rawTesla', idColumn: 'Item ID' },
};

function patchRow(kind, id, patch) {
  const { key, idColumn } = TABS[kind];
  set({ [key]: state[key].map((r) => (r[idColumn] === id ? { ...r, ...patch } : r)) });
}

// Shows a change immediately, runs `send` to save it, and undoes just that
// change if it throws. Either way it then re-reads the sheet, which picks up
// anything the script filled in on its side, such as profit and sale date.
async function write(apply, undo, send) {
  pendingWrites += 1;
  run += 1; // abandon any read that started before this edit
  inflight = null;
  set({ loading: false });
  apply();

  try {
    await send();
  } catch (e) {
    undo();
    throw e;
  } finally {
    pendingWrites -= 1;
    if (!pendingWrites) refresh({ force: true });
  }
}

export function saveRow(kind, id, patch, send) {
  const { key, idColumn } = TABS[kind];
  const before = state[key].find((r) => r[idColumn] === id) || {};
  const original = Object.fromEntries(Object.keys(patch).map((c) => [c, before[c]]));
  return write(
    () => patchRow(kind, id, patch),
    () => patchRow(kind, id, original),
    send
  );
}

export function removeRow(kind, id, send) {
  const { key, idColumn } = TABS[kind];
  const index = state[key].findIndex((r) => r[idColumn] === id);
  const row = state[key][index];
  return write(
    () => set({ [key]: state[key].filter((r) => r !== row) }),
    () => row && set({ [key]: [...state[key].slice(0, index), row, ...state[key].slice(index)] }),
    send
  );
}

function onReturn() {
  if (document.visibilityState === 'visible') refresh();
}

function subscribe(listener) {
  if (!listeners.size) {
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('online', onReturn);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('online', onReturn);
    }
  };
}

export function useSheetData() {
  const data = useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL
  );

  useEffect(() => {
    const { syncedAt, stale } = state;
    if (!syncedAt || stale || Date.now() - syncedAt.getTime() > MAX_AGE_MS) refresh();
  }, []);

  return data;
}
