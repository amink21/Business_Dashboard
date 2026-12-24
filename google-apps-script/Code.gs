/**
 * Write endpoint for the Hustle Desk dashboard.
 *
 * Paste this over everything in Code.gs, set TOKEN below, then deploy:
 *   Deploy -> New deployment -> Web app
 *   Execute as: Me
 *   Who has access: Anyone
 * Copy the /exec URL into APPS_SCRIPT_URL in the site's environment.
 *
 * "Anyone" is required because the site's server calls this without a Google
 * login. TOKEN is what actually protects it, so treat that string like a
 * password: it is the only thing standing between the open internet and your
 * sheet. Change it from the default before deploying.
 *
 * Every redeploy makes a NEW /exec URL unless you choose "Manage deployments"
 * and edit the existing one. Editing keeps the URL stable.
 *
 * Editing this file is not enough on its own: the web app serves the last
 * DEPLOYED version, so after changing TOKEN you must deploy again (Manage
 * deployments -> edit -> Version: New version) or the old token stays live.
 */

const SHEET_ID = '1EYbvKH3QeEaMUcD2BQgAmtbQH_tvPIfgVMUxuoQIKA8';
const ORDERS_TAB = '3D Print Orders';
const TESLA_TAB = 'Tesla Inventory';
// Letters and digits only. A $ in the token gets expanded away by .env parsing
// on the site's side, and a # can start a comment - either silently produces a
// token mismatch that looks like a deployment problem.
const TOKEN = 'change-me-to-a-long-random-alphanumeric-string';

// Only these can be written into the Status column.
const ALLOWED_STATUSES = [
  'Need to Print',
  'Printed',
  'Waiting for Pickup',
  'Completed',
  'Cancelled',
];

const DELIVERY_OPTIONS = ['Montreal', 'Ottawa', 'Delivery (Extra $)', 'Etsy'];

const TESLA_STATUSES = ['Available', 'Pending Pickup', 'Sold'];

function doGet(e) {
  return handle(e);
}

function doPost(e) {
  return handle(e);
}

function handle(e) {
  try {
    const p = readParams(e);

    if (p.token !== TOKEN) {
      return json({ error: 'Unauthorized' });
    }

    switch (p.action) {
      case 'ping':
        return json({
          ok: true,
          tab: ORDERS_TAB,
          statuses: ALLOWED_STATUSES,
          teslaTab: TESLA_TAB,
          teslaStatuses: TESLA_STATUSES,
        });
      case 'updateStatus':
        // Kept for older deployments; updateOrder is the same write plus an
        // optional price.
        return json(updateOrder({ orderId: p.orderId, status: p.status }));
      case 'updateOrder':
        return json(updateOrder(p));
      case 'createOrder':
        return json(createOrder(p));
      case 'editOrder':
        return json(editOrder(p));
      case 'deleteOrder':
        return json(deleteOrder(p));
      case 'updateTeslaItem':
        return json(updateTeslaItem(p));
      case 'createTeslaItems':
        return json(createTeslaItems(p));
      default:
        return json({ error: 'Unknown action: ' + (p.action || '(none)') });
    }
  } catch (err) {
    return json({ error: String((err && err.message) || err) });
  }
}

// Accepts params from the query string or from a JSON body, so it works whether
// the caller POSTs JSON or just appends ?action=... to the URL.
function readParams(e) {
  const out = {};
  if (e && e.parameter) {
    Object.keys(e.parameter).forEach(function (k) {
      out[k] = e.parameter[k];
    });
  }
  if (e && e.postData && e.postData.contents) {
    try {
      const body = JSON.parse(e.postData.contents);
      Object.keys(body).forEach(function (k) {
        out[k] = body[k];
      });
    } catch (err) {
      // not JSON - the query string is all we have
    }
  }
  return out;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

// The tab opens with a merged title banner, so the header row is the first row
// with more than one filled cell - the same rule the site's reader uses.
function findHeaderRow(values) {
  for (let i = 0; i < values.length; i += 1) {
    const filled = values[i].filter(function (c) {
      return String(c).trim() !== '';
    });
    if (filled.length >= 2) return i;
  }
  return -1;
}

// Order ID, Item ID, profit and so on are formulas filled in a limited number of
// rows ahead. When a new entry gets within SPARE_ROWS of the last one, this
// copies them (with the dropdowns and formatting) another EXTEND_ROWS down.
// Cells that already hold something are never written over.
const SPARE_ROWS = 25;
const EXTEND_ROWS = 100;

function extendFormulas(sheet, idCol, lastNeededRow) {
  if (idCol === undefined) return 0;

  const maxRows = sheet.getMaxRows();
  const ids = sheet.getRange(1, idCol + 1, maxRows, 1).getFormulas();
  let last = 0;
  for (let i = 0; i < ids.length; i += 1) {
    if (ids[i][0] !== '') last = i + 1;
  }
  if (!last || last - lastNeededRow >= SPARE_ROWS) return 0;

  const end = Math.max(last, lastNeededRow) + EXTEND_ROWS;
  if (end > maxRows) sheet.insertRowsAfter(maxRows, end - maxRows);

  const width = sheet.getLastColumn();
  const count = end - last;
  const template = sheet.getRange(last, 1, 1, width);
  const target = sheet.getRange(last + 1, 1, count, width);
  const formulas = template.getFormulas()[0];
  const existing = target.getValues();

  template.copyTo(target, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  template.copyTo(target, SpreadsheetApp.CopyPasteType.PASTE_DATA_VALIDATION, false);

  formulas.forEach(function (formula, c) {
    if (formula === '') return;
    const source = sheet.getRange(last, c + 1);
    // One copy per run of empty cells - normally a single run, the whole column.
    let start = 0;
    for (let i = 0; i <= count; i += 1) {
      if (i < count && existing[i][c] === '') continue;
      if (i > start) {
        source.copyTo(
          sheet.getRange(last + 1 + start, c + 1, i - start, 1),
          SpreadsheetApp.CopyPasteType.PASTE_FORMULA,
          false
        );
      }
      start = i + 1;
    }
  });
  return count;
}

function columnMap(headerRow) {
  const map = {};
  headerRow.forEach(function (h, i) {
    const name = String(h).trim();
    if (name) map[name] = i;
  });
  return map;
}

// Status and/or Sale Price on one print order - either can be omitted, but not
// both. Splitting them into separate actions would mean two round trips (and
// two lock waits) for the common case of "mark it sold at this price", which
// is exactly the moment two edits most want to land together.
function updateOrder(p) {
  const orderId = p.orderId;
  if (!orderId) return { error: 'Missing orderId' };

  const hasStatus = p.status !== undefined && p.status !== '';
  const hasPrice = p.salePrice !== undefined && p.salePrice !== '' && p.salePrice !== null;
  if (!hasStatus && !hasPrice) return { error: 'Nothing to update' };
  if (hasStatus && ALLOWED_STATUSES.indexOf(p.status) === -1) {
    return { error: 'Status must be one of: ' + ALLOWED_STATUSES.join(', ') };
  }
  const price = hasPrice ? toNumber(p.salePrice) : null;
  if (hasPrice && !(price > 0)) return { error: 'salePrice must be a positive number' };

  // Two people editing the same order at once would otherwise interleave
  // reads and writes on the same row.
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(ORDERS_TAB);
    if (!sheet) return { error: 'Tab "' + ORDERS_TAB + '" not found' };

    const range = sheet.getDataRange();
    const values = range.getValues();
    const headerIdx = findHeaderRow(values);
    if (headerIdx === -1) return { error: 'Could not find a header row' };

    const cols = columnMap(values[headerIdx]);
    if (cols['Order ID'] === undefined) {
      return { error: 'Sheet is missing an "Order ID" column' };
    }

    let rowIdx = -1;
    for (let i = headerIdx + 1; i < values.length; i += 1) {
      if (String(values[i][cols['Order ID']]).trim() === String(orderId).trim()) {
        rowIdx = i;
        break;
      }
    }
    if (rowIdx === -1) return { error: 'No order with id ' + orderId };

    const sheetRow = rowIdx + 1; // getValues is 0-based, the sheet is 1-based

    if (hasPrice) {
      if (cols['Sale Price'] === undefined) return { error: 'Sheet is missing a "Sale Price" column' };
      sheet.getRange(sheetRow, cols['Sale Price'] + 1).setValue(price);
      values[rowIdx][cols['Sale Price']] = price; // so fillMoneyIfNeeded below sees the new price
    }
    if (hasStatus) {
      if (cols.Status === undefined) return { error: 'Sheet is missing a "Status" column' };
      sheet.getRange(sheetRow, cols.Status + 1).setValue(p.status);
    }

    const filled = hasStatus ? fillMoneyIfNeeded(sheet, sheetRow, cols, values[rowIdx], p.status) : [];

    SpreadsheetApp.flush();

    return {
      ok: true,
      orderId: orderId,
      status: hasStatus ? p.status : undefined,
      salePrice: hasPrice ? price : undefined,
      row: sheetRow,
      filled: filled,
    };
  } finally {
    lock.releaseLock();
  }
}

// Appends a new row from the Quote screen's "Add to queue" - always as a fresh
// "Need to Print" job, landing right after the last real order rather than at
// getLastRow(). Order ID and Total Cost are formulas the sheet already has
// filled in hundreds of rows ahead (so dropdowns and validation are ready
// before they're needed), which makes those cells look like "data" to
// getLastRow() even though no order lives there yet - and writing a full row
// over one of them would blank out the formula, not just add a value. So
// this finds the row by an unambiguous, never-a-formula column (Item / Model)
// and sets only the specific cells a quote actually provides, leaving Order
// ID, Total Cost, Profit, Margin %, and every dropdown's validation untouched.
function createOrder(p) {
  const item = String(p.item || '').trim();
  if (!item) return { error: 'Missing item' };
  const hours = toNumber(p.hours);
  if (!hours) return { error: 'Missing hours' };
  const sale = toNumber(p.salePrice);
  if (!sale) return { error: 'Missing salePrice' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(ORDERS_TAB);
    if (!sheet) return { error: 'Tab "' + ORDERS_TAB + '" not found' };

    const range = sheet.getDataRange();
    const values = range.getValues();
    const headerIdx = findHeaderRow(values);
    if (headerIdx === -1) return { error: 'Could not find a header row' };

    const cols = columnMap(values[headerIdx]);
    if (cols['Item / Model'] === undefined) {
      return { error: 'Sheet is missing an "Item / Model" column' };
    }

    let lastRealIdx = headerIdx;
    for (let i = headerIdx + 1; i < values.length; i += 1) {
      if (String(values[i][cols['Item / Model']] || '').trim() !== '') lastRealIdx = i;
    }
    extendFormulas(sheet, cols['Order ID'], lastRealIdx + 2);
    const targetRow = lastRealIdx + 2; // 0-based values index -> 1-based sheet row, then the next row down

    const set = function (name, value) {
      if (cols[name] === undefined) return;
      sheet.getRange(targetRow, cols[name] + 1).setValue(value);
    };

    set('Order Date', Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
    set('Customer', String(p.customer || '').trim());
    set('Item / Model', item);
    set('Qty', 1);
    set('Print Hrs', hours);
    set('Material Cost', toNumber(p.materialCost));
    set('Other Costs', toNumber(p.otherCost));
    set('Sale Price', sale);
    set('Status', 'Need to Print');
    // Etsy is both where the order came from and how it ships.
    set('Platform', p.delivery === 'Etsy' ? 'Etsy' : 'Facebook');
    if (p.delivery) set('Delivery', String(p.delivery));
    if (p.notes) set('Notes', String(p.notes).trim());

    SpreadsheetApp.flush();

    // Order ID is a formula keyed off this row's Order Date, so it only has a
    // value once that's set - read it back now rather than reconstruct it.
    const orderId =
      cols['Order ID'] !== undefined ? String(sheet.getRange(targetRow, cols['Order ID'] + 1).getValue() || '') : '';

    return { ok: true, orderId: orderId, row: targetRow };
  } finally {
    lock.releaseLock();
  }
}

// Finds an order by ID and checks it is still the item the site was showing. IDs
// follow the row number, so if rows were moved by hand since the page loaded the
// same ID can belong to a different order. Expects display values.
function findOrder(values, headerIdx, cols, orderId, item) {
  for (let i = headerIdx + 1; i < values.length; i += 1) {
    if (String(values[i][cols['Order ID']]).trim() !== orderId) continue;
    // The site shows a blank item as "Untitled".
    const found = String(values[i][cols['Item / Model']]).trim() || 'Untitled';
    if (found !== item) {
      return { error: orderId + ' is now "' + found + '" in the sheet, so nothing was changed. Refresh and try again.' };
    }
    return { rowIdx: i };
  }
  return { error: 'No order with id ' + orderId };
}

// Sheets reads text starting with = or + as a formula, so a note like
// "+1 514..." would turn into a number or an error. A leading ' keeps it text.
function asText(v) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  return /^[=+]/.test(s) ? "'" + s : s;
}

// Corrects the typed-in details of one print order. `changes` holds only the
// fields being changed. Everything is checked before the first cell is written,
// so a rejected edit never leaves an order half changed.
function editOrder(p) {
  const orderId = String(p.orderId || '').trim();
  if (!orderId) return { error: 'Missing orderId' };
  const item = String(p.item || '').trim();
  if (!item) return { error: 'Missing item' };
  const changes = p.changes || {};
  const has = function (k) {
    return changes[k] !== undefined && changes[k] !== null;
  };

  const writes = {};
  if (has('item')) {
    if (!String(changes.item).trim()) return { error: 'Item name cannot be empty' };
    writes['Item / Model'] = asText(changes.item);
  }
  if (has('customer')) writes.Customer = asText(changes.customer);
  if (has('notes')) writes.Notes = asText(changes.notes);
  if (has('hours')) {
    const hours = Number(changes.hours);
    if (!(hours > 0)) return { error: 'hours must be a positive number' };
    writes['Print Hrs'] = hours;
  }
  const costs = { materialCost: 'Material Cost', otherCost: 'Other Costs' };
  for (const k in costs) {
    if (!has(k)) continue;
    const cost = Number(changes[k]);
    if (!(cost >= 0)) return { error: k + ' must be zero or more' };
    writes[costs[k]] = cost;
  }
  if (has('delivery')) {
    if (DELIVERY_OPTIONS.indexOf(changes.delivery) === -1) {
      return { error: 'Delivery must be one of: ' + DELIVERY_OPTIONS.join(', ') };
    }
    writes.Delivery = changes.delivery;
  }
  if (!Object.keys(writes).length) return { error: 'Nothing to update' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(ORDERS_TAB);
    if (!sheet) return { error: 'Tab "' + ORDERS_TAB + '" not found' };

    const values = sheet.getDataRange().getDisplayValues();
    const headerIdx = findHeaderRow(values);
    if (headerIdx === -1) return { error: 'Could not find a header row' };

    const cols = columnMap(values[headerIdx]);
    if (cols['Order ID'] === undefined || cols['Item / Model'] === undefined) {
      return { error: 'Sheet is missing an "Order ID" or "Item / Model" column' };
    }

    const match = findOrder(values, headerIdx, cols, orderId, item);
    if (match.error) return match;

    // Same pairing createOrder uses: Etsy is both the platform and the delivery.
    if (writes.Delivery && cols.Platform !== undefined) {
      const platform = String(values[match.rowIdx][cols.Platform]).trim();
      if (writes.Delivery === 'Etsy') writes.Platform = 'Etsy';
      else if (platform === 'Etsy') writes.Platform = 'Facebook';
    }

    const sheetRow = match.rowIdx + 1;
    const formulas = sheet.getRange(sheetRow, 1, 1, values[headerIdx].length).getFormulas()[0];
    const names = Object.keys(writes);
    for (let i = 0; i < names.length; i += 1) {
      const c = cols[names[i]];
      if (c === undefined) return { error: 'Sheet is missing a "' + names[i] + '" column' };
      if (formulas[c] !== '') {
        return { error: names[i] + ' is a formula on ' + orderId + ', so nothing was changed. Edit it in the sheet.' };
      }
    }
    names.forEach(function (name) {
      sheet.getRange(sheetRow, cols[name] + 1).setValue(writes[name]);
    });

    SpreadsheetApp.flush();

    return { ok: true, orderId: orderId, row: sheetRow, changed: names };
  } finally {
    lock.releaseLock();
  }
}

// Removes one print order by emptying its row, never by deleting the row.
// Order ID is a formula built from the row number, so deleting a row would
// silently renumber every order below it. Emptying the typed-in cells makes the
// ID go blank on its own and leaves formulas, dropdowns and every other order
// exactly as they were.
//
// The item name has to match as well as the ID: this can't be undone from the
// site, so if rows were moved by hand since the page loaded, refuse.
function deleteOrder(p) {
  const orderId = String(p.orderId || '').trim();
  if (!orderId) return { error: 'Missing orderId' };
  const item = String(p.item || '').trim();
  if (!item) return { error: 'Missing item' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(ORDERS_TAB);
    if (!sheet) return { error: 'Tab "' + ORDERS_TAB + '" not found' };

    // Display values, because that is the text the site was given.
    const values = sheet.getDataRange().getDisplayValues();
    const headerIdx = findHeaderRow(values);
    if (headerIdx === -1) return { error: 'Could not find a header row' };

    const cols = columnMap(values[headerIdx]);
    if (cols['Order ID'] === undefined || cols['Item / Model'] === undefined) {
      return { error: 'Sheet is missing an "Order ID" or "Item / Model" column' };
    }

    const match = findOrder(values, headerIdx, cols, orderId, item);
    if (match.error) return match;

    const sheetRow = match.rowIdx + 1;
    const formulas = sheet.getRange(sheetRow, 1, 1, values[headerIdx].length).getFormulas()[0];
    Object.keys(cols).forEach(function (name) {
      const c = cols[name];
      if (formulas[c] === '') sheet.getRange(sheetRow, c + 1).clearContent();
    });

    SpreadsheetApp.flush();

    return { ok: true, orderId: orderId, row: sheetRow };
  } finally {
    lock.releaseLock();
  }
}

// Status and/or Sale Price on one charger. Marking a unit "Sold" without a
// price would strand the row the same way updateOrder would for a print
// order, so both are accepted in one call for the same reason.
function updateTeslaItem(p) {
  const itemId = p.itemId;
  if (!itemId) return { error: 'Missing itemId' };

  const hasStatus = p.status !== undefined && p.status !== '';
  const hasPrice = p.salePrice !== undefined && p.salePrice !== '' && p.salePrice !== null;
  if (!hasStatus && !hasPrice) return { error: 'Nothing to update' };
  if (hasStatus && TESLA_STATUSES.indexOf(p.status) === -1) {
    return { error: 'Status must be one of: ' + TESLA_STATUSES.join(', ') };
  }
  const price = hasPrice ? toNumber(p.salePrice) : null;
  if (hasPrice && !(price > 0)) return { error: 'salePrice must be a positive number' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TESLA_TAB);
    if (!sheet) return { error: 'Tab "' + TESLA_TAB + '" not found' };

    const range = sheet.getDataRange();
    const values = range.getValues();
    const headerIdx = findHeaderRow(values);
    if (headerIdx === -1) return { error: 'Could not find a header row' };

    const cols = columnMap(values[headerIdx]);
    if (cols['Item ID'] === undefined) {
      return { error: 'Sheet is missing an "Item ID" column' };
    }

    let rowIdx = -1;
    for (let i = headerIdx + 1; i < values.length; i += 1) {
      if (String(values[i][cols['Item ID']]).trim() === String(itemId).trim()) {
        rowIdx = i;
        break;
      }
    }
    if (rowIdx === -1) return { error: 'No item with id ' + itemId };

    const sheetRow = rowIdx + 1;

    if (hasPrice) {
      if (cols['Sale Price'] === undefined) return { error: 'Sheet is missing a "Sale Price" column' };
      sheet.getRange(sheetRow, cols['Sale Price'] + 1).setValue(price);
      values[rowIdx][cols['Sale Price']] = price;
    }
    if (hasStatus) {
      if (cols.Status === undefined) return { error: 'Sheet is missing a "Status" column' };
      sheet.getRange(sheetRow, cols.Status + 1).setValue(p.status);

      // Selling stamps the sale date the same way buying stamped the purchase
      // date - the sheet reads a sold unit's timeline by that column, so
      // "Sold" without one would make the sale invisible to every date-ranged
      // figure on the site.
      if (p.status === 'Sold' && cols['Sale Date'] !== undefined) {
        if (String(values[rowIdx][cols['Sale Date']]).trim() === '') {
          sheet
            .getRange(sheetRow, cols['Sale Date'] + 1)
            .setValue(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'));
        }
      }
    }

    const filled = hasStatus
      ? fillTeslaProfitIfNeeded(sheet, sheetRow, cols, values[rowIdx], p.status)
      : [];

    SpreadsheetApp.flush();

    return {
      ok: true,
      itemId: itemId,
      status: hasStatus ? p.status : undefined,
      salePrice: hasPrice ? price : undefined,
      row: sheetRow,
      filled: filled,
    };
  } finally {
    lock.releaseLock();
  }
}

// Appends N identical rows from the Restock screen - one tap for a whole
// batch instead of filling the same product/supplier/price in by hand N
// times. Same insertion logic as createOrder: find the row by the one column
// that's never a formula (Product Type), so getLastRow() can't be fooled by
// the Item ID formula pre-filled many rows ahead, and never stomp that
// formula or the Status/Supplier dropdowns already sitting on those rows.
function createTeslaItems(p) {
  const product = String(p.product || '').trim();
  if (!product) return { error: 'Missing product' };
  const price = toNumber(p.purchasePrice);
  if (!(price > 0)) return { error: 'purchasePrice must be a positive number' };
  const qty = Math.round(toNumber(p.quantity));
  if (!(qty > 0) || qty > 100) return { error: 'quantity must be between 1 and 100' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    const sheet = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TESLA_TAB);
    if (!sheet) return { error: 'Tab "' + TESLA_TAB + '" not found' };

    const range = sheet.getDataRange();
    const values = range.getValues();
    const headerIdx = findHeaderRow(values);
    if (headerIdx === -1) return { error: 'Could not find a header row' };

    const cols = columnMap(values[headerIdx]);
    if (cols['Product Type'] === undefined) {
      return { error: 'Sheet is missing a "Product Type" column' };
    }

    let lastRealIdx = headerIdx;
    for (let i = headerIdx + 1; i < values.length; i += 1) {
      if (String(values[i][cols['Product Type']] || '').trim() !== '') lastRealIdx = i;
    }

    const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    const supplier = String(p.supplier || '').trim();
    extendFormulas(sheet, cols['Item ID'], lastRealIdx + 1 + qty);

    for (let n = 0; n < qty; n += 1) {
      const targetRow = lastRealIdx + 2 + n;
      const set = function (name, value) {
        if (cols[name] === undefined) return;
        sheet.getRange(targetRow, cols[name] + 1).setValue(value);
      };
      set('Purchase Date', today);
      set('Product Type', product);
      set('Supplier', supplier);
      set('Purchase Price', price);
      set('Status', 'Available');
    }

    SpreadsheetApp.flush();

    // Item ID is a formula keyed off each row's Purchase Date, so it only has
    // a value once that's set - read the batch back now rather than guess it.
    const itemIds = [];
    if (cols['Item ID'] !== undefined) {
      for (let n = 0; n < qty; n += 1) {
        const targetRow = lastRealIdx + 2 + n;
        itemIds.push(String(sheet.getRange(targetRow, cols['Item ID'] + 1).getValue() || ''));
      }
    }

    return { ok: true, count: qty, itemIds: itemIds };
  } finally {
    lock.releaseLock();
  }
}

// Tesla's version of fillMoneyIfNeeded: profit is Sale Price minus Purchase
// Price, filled only once a unit is actually sold and only when the cell is
// genuinely empty and holds no formula.
function fillTeslaProfitIfNeeded(sheet, sheetRow, cols, rowValues, status) {
  if (status !== 'Sold') return [];
  if (cols.Profit === undefined) return [];

  const sale = toNumber(rowValues[cols['Sale Price']]);
  const buy = toNumber(rowValues[cols['Purchase Price']]);
  if (!sale) return [];

  const profitCell = sheet.getRange(sheetRow, cols.Profit + 1);
  if (String(rowValues[cols.Profit]).trim() === '' && profitCell.getFormula() === '') {
    profitCell.setValue(sale - buy);
    return ['Profit'];
  }
  return [];
}

/**
 * Profit and Margin are blank until an order closes. On completion, fill them -
 * but only when the cell is genuinely empty AND holds no formula. If the sheet
 * already computes those columns, writing a literal would silently destroy the
 * formula, so this leaves them alone and lets the sheet do its job.
 */
function fillMoneyIfNeeded(sheet, sheetRow, cols, rowValues, status) {
  if (status !== 'Completed') return [];
  if (cols.Profit === undefined) return [];

  const sale = toNumber(rowValues[cols['Sale Price']]);
  const cost = toNumber(rowValues[cols['Total Cost']]);
  if (!sale) return [];

  const filled = [];

  const profitCell = sheet.getRange(sheetRow, cols.Profit + 1);
  if (String(rowValues[cols.Profit]).trim() === '' && profitCell.getFormula() === '') {
    profitCell.setValue(sale - cost);
    filled.push('Profit');
  }

  if (cols['Margin %'] !== undefined) {
    const marginCell = sheet.getRange(sheetRow, cols['Margin %'] + 1);
    if (String(rowValues[cols['Margin %']]).trim() === '' && marginCell.getFormula() === '') {
      marginCell.setValue(((sale - cost) / sale) * 100 / 100);
      marginCell.setNumberFormat('0.0%');
      filled.push('Margin %');
    }
  }

  return filled;
}

function toNumber(v) {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v).replace(/[^0-9.-]/g, ''));
  return isNaN(n) ? 0 : n;
}
