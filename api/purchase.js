import supabase from './_db.js';
import {
  cors,
  readBody,
  pick,
  guard,
  licenseGuard,
  logAudit,
  list,
  insertRow,
  updateRow,
  deleteRow,
  adjustStock,
  nextDocNo,
  num,
  insertRows,
  rowsById,
} from './_lib.js';
import { postJournal, ensureAccount } from './_lib.js';

const RESOURCES = {
  vendors: {
    table: 'vendors',
    fields: ['code', 'name', 'email', 'phone', 'address', 'city', 'country', 'tax_id', 'terms', 'rating', 'opening_balance', 'status'],
    perm: 'purchase.manage',
  },
  purchase_orders: {
    table: 'purchase_orders',
    fields: ['vendor_id', 'order_date', 'expected_date', 'status', 'subtotal', 'tax', 'total', 'warehouse_id', 'notes'],
    perm: 'purchase.manage',
  },
  vendor_bills: {
    table: 'vendor_bills',
    fields: ['vendor_id', 'po_id', 'bill_date', 'due_date', 'status', 'subtotal', 'tax', 'total', 'paid', 'category', 'notes'],
    perm: 'purchase.manage',
  },
};

const TABLE_OF = {
  vendors: 'vendors',
  purchase_orders: 'purchase_orders',
  vendor_bills: 'vendor_bills',
};

function computeTotals(items) {
  let subtotal = 0;
  let tax = 0;
  items.forEach((item) => {
    const amount = num(item.qty) * num(item.rate);
    subtotal += amount;
    tax += (amount * num(item.tax_rate)) / 100;
  });
  return {
    subtotal: Number(subtotal.toFixed(2)),
    tax: Number(tax.toFixed(2)),
    total: Number((subtotal + tax).toFixed(2)),
  };
}

export default async function handler(req, res) {
  if (cors(req, res)) return;

  try {
    const payload = readBody(req);
    const resource = String(req.query.resource || '');

    /* ------------------------------------------------------------ READ */
    if (req.method === 'GET') {
      if (resource === 'vendors') {
        const vendors = await list('vendors', { order: 'name' });
        const bills = await list('vendor_bills');
        return res.status(200).json(
          vendors.map((v) => {
            const rows = bills.filter((b) => b.vendor_id === v.id && b.status !== 'cancelled');
            const billed = rows.reduce((acc, b) => acc + num(b.total), 0);
            const paid = rows.reduce((acc, b) => acc + num(b.paid), 0);
            return {
              ...v,
              billed: Number(billed.toFixed(2)),
              paid: Number(paid.toFixed(2)),
              outstanding: Number((billed - paid).toFixed(2)),
            };
          }),
        );
      }
      if (resource === 'purchase_orders') {
        return res.status(200).json(
          await list('purchase_orders', {
            select: '*, vendors(name, code), warehouses(name, code)',
            order: 'id',
            ascending: false,
          }),
        );
      }
      if (resource === 'po_items') {
        return res.status(200).json(
          await list('po_items', { select: '*, products(sku,name)', filters: { po_id: Number(req.query.po_id) } }),
        );
      }
      if (resource === 'grns') {
        return res.status(200).json(
          await list('grns', {
            select: '*, vendors(name, code), purchase_orders(po_no), warehouses(name, code)',
            order: 'id',
            ascending: false,
          }),
        );
      }
      if (resource === 'grn_items') {
        return res.status(200).json(
          await list('grn_items', { select: '*, products(sku,name)', filters: { grn_id: Number(req.query.grn_id) } }),
        );
      }
      if (resource === 'vendor_bills') {
        return res.status(200).json(
          await list('vendor_bills', {
            select: '*, vendors(name, code)',
            order: 'id',
            ascending: false,
          }),
        );
      }
      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    /* ---------------------------------------------------------- CREATE */
    if (req.method === 'POST') {

      if (resource === 'purchase_order') {
        const ctx = await guard(req, res, 'purchase.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const items = (payload.items || []).map((i) => ({
          product_id: Number(i.product_id),
          qty: num(i.qty),
          received_qty: 0,
          rate: num(i.rate),
          tax_rate: num(i.tax_rate),
          amount: Number((num(i.qty) * num(i.rate)).toFixed(2)),
        }));
        if (!payload.vendor_id || items.length === 0) {
          return res.status(400).json({ error: 'A vendor and at least one line item are required.' });
        }
        const totals = computeTotals(items);
        const poNo = await nextDocNo('purchase_orders', 'po_no', 'PO');
        const row = await insertRow('purchase_orders', {
          po_no: poNo,
          vendor_id: Number(payload.vendor_id),
          order_date: payload.order_date || new Date().toISOString().slice(0, 10),
          expected_date: payload.expected_date || null,
          status: payload.status || 'draft',
          subtotal: totals.subtotal,
          tax: totals.tax,
          total: totals.total,
          warehouse_id: payload.warehouse_id ? Number(payload.warehouse_id) : null,
          notes: payload.notes || '',
          created_at: new Date().toISOString(),
        });
        await insertRows('po_items', items.map((item) => ({ po_id: row.id, ...item })));
        await logAudit({
          module: 'purchase',
          entity: 'purchase_order',
          action: 'CREATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { po_no: poNo, total: totals.total },
        });
        return res.status(201).json(row);
      }

      if (resource === 'grn') {
        const ctx = await guard(req, res, 'inventory.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const items = (payload.items || []).map((i) => ({
          product_id: Number(i.product_id),
          qty_received: num(i.qty_received),
          rate: num(i.rate),
          batch_no: i.batch_no || '',
          mfg_date: i.mfg_date || null,
          expiry_date: i.expiry_date || null,
        }));
        if (!payload.po_id || !payload.warehouse_id || items.length === 0) {
          return res.status(400).json({ error: 'Purchase order, warehouse and line items are required.' });
        }
        const poRows = await list('purchase_orders', { filters: { id: Number(payload.po_id) }, limit: 1 });
        const po = poRows[0];
        const grnNo = await nextDocNo('grns', 'grn_no', 'GRN');
        const row = await insertRow('grns', {
          grn_no: grnNo,
          po_id: Number(payload.po_id),
          vendor_id: po?.vendor_id || null,
          warehouse_id: Number(payload.warehouse_id),
          receipt_date: payload.receipt_date || new Date().toISOString().slice(0, 10),
          status: payload.status || 'received',
          notes: payload.notes || '',
          created_at: new Date().toISOString(),
        });
        const poItems = await list('po_items', { filters: { po_id: Number(payload.po_id) } });
        // Batched: grn_items + stock_moves in 2 inserts, products in 1 query,
        // one aggregated adjustStock per product (was ~4 round-trips/line).
        const productById = await rowsById('products', items.map((i) => i.product_id));
        const qtyByProduct = new Map();
        for (const item of items) {
          qtyByProduct.set(item.product_id, (qtyByProduct.get(item.product_id) || 0) + num(item.qty_received));
        }
        const now = new Date().toISOString();
        const receivedByPoItem = new Map();
        await insertRows('grn_items', items.map((item) => ({ grn_id: row.id, ...item })));
        await Promise.all([
          ...[...qtyByProduct.entries()].map(([pid, qty]) =>
            adjustStock(pid, Number(payload.warehouse_id), qty),
          ),
          insertRows(
            'stock_moves',
            items.map((item) => ({
              product_id: item.product_id,
              warehouse_id: Number(payload.warehouse_id),
              qty: item.qty_received,
              move_type: 'in',
              ref: grnNo,
              note: `Receipt against ${po?.po_no ?? 'PO'}`,
              batch_no: item.batch_no,
              serial_no: '',
              unit_cost: num(item.rate, num(productById.get(item.product_id)?.cost)),
              created_at: now,
            })),
          ),
        ]);
        for (const item of items) {
          const match = poItems.find((p) => p.product_id === item.product_id);
          if (match) {
            receivedByPoItem.set(match.id, (receivedByPoItem.get(match.id) || num(match.received_qty)) + num(item.qty_received));
          }
        }
        await Promise.all(
          [...receivedByPoItem.entries()].map(([id, received_qty]) => updateRow('po_items', id, { received_qty })),
        );
        const fullyReceived = poItems.every((p) => num(p.received_qty) >= num(p.qty));
        await updateRow('purchase_orders', po.id, { status: fullyReceived ? 'received' : 'partial' });
        await logAudit({
          module: 'purchase',
          entity: 'goods_receipt',
          action: 'CREATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { grn_no: grnNo, po_no: po?.po_no },
        });
        return res.status(201).json(row);
      }

      if (resource === 'vendor_bill') {
        const ctx = await guard(req, res, 'purchase.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const items = (payload.items || []).map((i) => ({
          product_id: Number(i.product_id),
          qty: num(i.qty),
          rate: num(i.rate),
          tax_rate: num(i.tax_rate),
          amount: Number((num(i.qty) * num(i.rate)).toFixed(2)),
        }));
        if (!payload.vendor_id || items.length === 0) {
          return res.status(400).json({ error: 'A vendor and at least one line item are required.' });
        }
        const totals = computeTotals(items);
        const billNo = await nextDocNo('vendor_bills', 'bill_no', 'BILL');
        const row = await insertRow('vendor_bills', {
          bill_no: billNo,
          vendor_id: Number(payload.vendor_id),
          po_id: payload.po_id ? Number(payload.po_id) : null,
          bill_date: payload.bill_date || new Date().toISOString().slice(0, 10),
          due_date: payload.due_date || null,
          status: payload.status || 'received',
          subtotal: totals.subtotal,
          tax: totals.tax,
          total: totals.total,
          paid: num(payload.paid),
          category: payload.category || 'Inventory',
          notes: payload.notes || '',
          created_at: new Date().toISOString(),
        });
        const [expense, payable, taxAccount] = await Promise.all([
          ensureAccount('5000', 'Cost of Goods Sold', 'expense'),
          ensureAccount('2000', 'Accounts Payable', 'liability'),
          ensureAccount('2200', 'Tax Payable', 'liability'),
        ]);
        await postJournal({
          entry_date: payload.bill_date || new Date().toISOString().slice(0, 10),
          description: `Vendor bill ${billNo}`,
          reference: billNo,
          source: 'bill',
          created_by: ctx.user.email,
          status: 'posted',
          lines: [
            { account_id: expense.id, debit: totals.subtotal, credit: 0, description: 'Purchase expense' },
            ...(totals.tax > 0
              ? [{ account_id: taxAccount.id, debit: totals.tax, credit: 0, description: 'Input tax' }]
              : []),
            { account_id: payable.id, debit: 0, credit: totals.total, description: 'Vendor payable' },
          ],
        });
        await logAudit({
          module: 'purchase',
          entity: 'vendor_bill',
          action: 'CREATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { bill_no: billNo, total: totals.total },
        });
        return res.status(201).json(row);
      }

      if (resource === 'payment') {
        const ctx = await guard(req, res, 'purchase.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const bills = await list('vendor_bills', { filters: { id: Number(payload.bill_id) }, limit: 1 });
        if (!bills[0]) return res.status(404).json({ error: 'Bill not found.' });
        const bill = bills[0];
        const amount = num(payload.amount, num(bill.total) - num(bill.paid));
        if (amount <= 0) return res.status(400).json({ error: 'Enter a payment amount greater than zero.' });
        const newPaid = num(bill.paid) + amount;
        const row = await updateRow('vendor_bills', bill.id, {
          paid: newPaid,
          status: newPaid >= num(bill.total) - 0.01 ? 'paid' : 'partial',
        });
        const [bank, payable] = await Promise.all([
          ensureAccount('1000', 'Cash and Bank', 'asset'),
          ensureAccount('2000', 'Accounts Payable', 'liability'),
        ]);
        await postJournal({
          entry_date: payload.payment_date || new Date().toISOString().slice(0, 10),
          description: `Payment to vendor for ${bill.bill_no}`,
          reference: bill.bill_no,
          source: 'bill_payment',
          created_by: ctx.user.email,
          status: 'posted',
          lines: [
            { account_id: payable.id, debit: amount, credit: 0, description: 'Settlement' },
            { account_id: bank.id, debit: 0, credit: amount, description: 'Bank outflow' },
          ],
        });
        await logAudit({
          module: 'purchase',
          entity: 'vendor_bill',
          action: 'PAYMENT_RECORDED',
          entityId: bill.id,
          userEmail: ctx.user.email,
          details: { bill_no: bill.bill_no, amount },
        });
        return res.status(200).json(row);
      }

      const config = RESOURCES[resource];
      if (!config) return res.status(400).json({ error: `Unknown resource "${resource}"` });
      const ctx = await guard(req, res, config.perm);
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const data = pick(payload, config.fields);
      data.created_at = new Date().toISOString();
      const row = await insertRow(TABLE_OF[resource], data);
      await logAudit({
        module: 'purchase',
        entity: resource,
        action: 'CREATED',
        entityId: row.id,
        userEmail: ctx.user.email,
        details: { name: row.name },
      });
      return res.status(201).json(row);
    }

    /* ---------------------------------------------------------- UPDATE */
    if (req.method === 'PUT') {
      const config = RESOURCES[resource];
      if (!config) return res.status(400).json({ error: `Unknown resource "${resource}"` });
      const ctx = await guard(req, res, config.perm);
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const { id, ...rest } = payload;
      if (!id) return res.status(400).json({ error: 'id is required.' });
      const row = await updateRow(TABLE_OF[resource], id, pick(rest, config.fields));
      await logAudit({
        module: 'purchase',
        entity: resource,
        action: 'UPDATED',
        entityId: id,
        userEmail: ctx.user.email,
        details: { fields: Object.keys(pick(rest, config.fields)) },
      });
      return res.status(200).json(row);
    }

    /* ---------------------------------------------------------- DELETE */
    if (req.method === 'DELETE') {
      const config = RESOURCES[resource];
      if (!config) return res.status(400).json({ error: `Unknown resource "${resource}"` });
      const ctx = await guard(req, res, config.perm);
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const { id } = payload;
      try {
        await deleteRow(TABLE_OF[resource], id);
      } catch {
        return res.status(409).json({ error: 'This record is referenced by other documents and cannot be deleted.' });
      }
      await logAudit({
        module: 'purchase',
        entity: resource,
        action: 'DELETED',
        entityId: id,
        userEmail: ctx.user.email,
        details: {},
      });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[purchase] error', err);
    return res.status(500).json({ error: err.message });
  }
}
