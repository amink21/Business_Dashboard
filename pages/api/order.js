// Server-side proxy to the Apps Script write endpoint.
//
// The script URL and its token stay on the server and never reach the browser.
// If they were in client code, anyone who opened the site could read them out of
// the bundle and write to the sheet directly.

import { callScript } from '../../lib/appsScript';
import { DELIVERY_OPTIONS } from '../../lib/print';

const ALLOWED_STATUSES = [
  'Need to Print',
  'Printed',
  'Waiting for Pickup',
  'Completed',
  'Cancelled',
];

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST.' });
  }

  const url = process.env.APPS_SCRIPT_URL;
  const token = process.env.APPS_SCRIPT_TOKEN;
  if (!url || !token) {
    return res.status(500).json({
      error:
        'Writing is not configured. Set APPS_SCRIPT_URL and APPS_SCRIPT_TOKEN, then redeploy.',
    });
  }

  // Optional shared PIN. Unset means the endpoint is open to anyone who finds
  // it - fine on a private URL, not fine on a public one.
  const pin = process.env.DASHBOARD_PIN;
  if (pin && req.headers['x-dashboard-pin'] !== pin) {
    return res.status(401).json({ error: 'Wrong PIN.' });
  }

  const body = req.body || {};

  if (body.action === 'create') {
    const item = typeof body.item === 'string' ? body.item.trim() : '';
    const hours = Number(body.hours);
    const price = Number(body.price);
    if (!item) return res.status(400).json({ error: 'Missing item name.' });
    if (!Number.isFinite(hours) || hours <= 0) {
      return res.status(400).json({ error: 'Print hours must be a positive number.' });
    }
    if (!Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ error: 'Price must be a positive number.' });
    }
    const customer = typeof body.customer === 'string' ? body.customer.trim() : '';
    const materialCost = Number.isFinite(Number(body.materialCost)) ? Number(body.materialCost) : 0;
    const otherCost = Number.isFinite(Number(body.otherCost)) ? Number(body.otherCost) : 0;
    const delivery = typeof body.delivery === 'string' ? body.delivery : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';

    const created = await callScript(url, {
      action: 'createOrder',
      token,
      item,
      customer,
      hours,
      materialCost,
      otherCost,
      salePrice: price,
      delivery,
      notes,
    });
    return res.status(created.status).json(created.body);
  }

  if (body.action === 'edit') {
    const item = typeof body.item === 'string' ? body.item.trim() : '';
    if (!body.orderId) return res.status(400).json({ error: 'Missing orderId.' });
    if (!item) return res.status(400).json({ error: 'Missing item name.' });

    const given = body.changes && typeof body.changes === 'object' ? body.changes : {};
    const changes = {};
    for (const k of ['item', 'customer', 'notes']) {
      if (typeof given[k] === 'string') changes[k] = given[k].trim();
    }
    if (changes.item === '') return res.status(400).json({ error: 'Item name can’t be empty.' });
    for (const k of ['hours', 'materialCost', 'otherCost']) {
      if (given[k] === undefined) continue;
      const n = Number(given[k]);
      if (!Number.isFinite(n) || n < 0 || (k === 'hours' && n === 0)) {
        return res.status(400).json({
          error: k === 'hours' ? 'Print hours must be a positive number.' : 'Costs must be zero or more.',
        });
      }
      changes[k] = n;
    }
    if (given.delivery !== undefined) {
      if (!DELIVERY_OPTIONS.some((d) => d.id === given.delivery)) {
        return res.status(400).json({ error: 'Pick a delivery option from the list.' });
      }
      changes.delivery = given.delivery;
    }
    if (!Object.keys(changes).length) return res.status(400).json({ error: 'Nothing to update.' });

    const edited = await callScript(url, { action: 'editOrder', token, orderId: body.orderId, item, changes });
    return res.status(edited.status).json(edited.body);
  }

  if (body.action === 'delete') {
    const item = typeof body.item === 'string' ? body.item.trim() : '';
    if (!body.orderId) return res.status(400).json({ error: 'Missing orderId.' });
    if (!item) return res.status(400).json({ error: 'Missing item name.' });

    const removed = await callScript(url, { action: 'deleteOrder', token, orderId: body.orderId, item });
    return res.status(removed.status).json(removed.body);
  }

  // Status and/or sale price - at least one, either, or both. Editing just the
  // price (no status) is exactly what the Queue screen's price editor sends.
  const { orderId, status, salePrice } = body;
  if (!orderId) return res.status(400).json({ error: 'Missing orderId.' });
  if (status !== undefined && !ALLOWED_STATUSES.includes(status)) {
    return res.status(400).json({ error: `Status must be one of: ${ALLOWED_STATUSES.join(', ')}` });
  }
  let price;
  if (salePrice !== undefined) {
    price = Number(salePrice);
    if (!Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ error: 'Price must be a positive number.' });
    }
  }
  if (status === undefined && price === undefined) {
    return res.status(400).json({ error: 'Nothing to update.' });
  }

  const result = await callScript(url, { action: 'updateOrder', token, orderId, status, salePrice: price });
  return res.status(result.status).json(result.body);
}
