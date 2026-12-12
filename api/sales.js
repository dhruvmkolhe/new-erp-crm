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
  customers: {
    table: 'customers',
    fields: ['code', 'name', 'email', 'phone', 'city', 'country', 'tax_id', 'credit_limit', 'opening_balance', 'segment', 'owner', 'status'],
    perm: 'sales.manage',
  },
  leads: {
    table: 'leads',
    fields: ['name', 'company', 'email', 'phone', 'source', 'stage', 'value', 'owner', 'notes'],
    perm: 'sales.manage',
  },
  quotations: {
    table: 'quotations',
    fields: ['customer_id', 'issue_date', 'valid_until', 'status', 'subtotal', 'tax', 'total', 'currency', 'owner', 'notes'],
    perm: 'sales.manage',
  },
  sales_orders: {
    table: 'sales_orders',
    fields: ['customer_id', 'quotation_id', 'order_date', 'delivery_date', 'status', 'subtotal', 'tax', 'total', 'warehouse_id', 'owner', 'notes'],
    perm: 'sales.order',
  },
  invoices: {
    table: 'invoices',
    fields: ['customer_id', 'sales_order_id', 'invoice_date', 'due_date', 'status', 'subtotal', 'tax', 'total', 'paid', 'method', 'currency', 'notes'],
    perm: 'sales.invoice',
  },
};

const TABLE_OF = {
  customers: 'customers',
  leads: 'leads',
  quotations: 'quotations',
  sales_orders: 'sales_orders',
  invoices: 'invoices',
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
      if (resource === 'customers') {
        const customers = await list('customers', { order: 'name' });
        const invoices = await list('invoices');
        return res.status(200).json(
          customers.map((c) => {
            const rows = invoices.filter((i) => i.customer_id === c.id && i.status !== 'cancelled');
            const billed = rows.reduce((acc, i) => acc + num(i.total), 0);
            const paid = rows.reduce((acc, i) => acc + num(i.paid), 0);
            return {
              ...c,
              billed: Number(billed.toFixed(2)),
              paid: Number(paid.toFixed(2)),
              outstanding: Number((billed - paid).toFixed(2)),
            };
          }),
        );
      }
      if (resource === 'customer_ledger') {
        const customerId = Number(req.query.customer_id);
        const customer = await list('customers', { filters: { id: customerId }, limit: 1 });
        const invoices = await list('invoices', {
          filters: { customer_id: customerId },
          order: 'invoice_date',
        });
        let running = num(customer[0]?.opening_balance);
        const ledger = invoices.map((inv) => {
          running += num(inv.total) - num(inv.paid);
          return {
            ...inv,
            running_balance: Number(running.toFixed(2)),
            outstanding: Number((num(inv.total) - num(inv.paid)).toFixed(2)),
          };
        });
        return res.status(200).json({ customer: customer[0] || null, ledger });
      }
      if (resource === 'leads') return res.status(200).json(await list('leads', { order: 'id', ascending: false }));
      if (resource === 'quotations') {
        return res.status(200).json(
          await list('quotations', { select: '*, customers(name, code)', order: 'id', ascending: false }),
        );
      }
      if (resource === 'quotation_items') {
        return res.status(200).json(
          await list('quotation_items', { select: '*, products(sku,name)', filters: { quotation_id: Number(req.query.quotation_id) } }),
        );
      }
      if (resource === 'sales_orders') {
        return res.status(200).json(
          await list('sales_orders', {
            select: '*, customers(name, code), warehouses(name, code)',
            order: 'id',
            ascending: false,
          }),
        );
      }
      if (resource === 'sales_order_items') {
        return res.status(200).json(
          await list('sales_order_items', { select: '*, products(sku,name)', filters: { order_id: Number(req.query.order_id) } }),
        );
      }
      if (resource === 'invoices') {
        return res.status(200).json(
          await list('invoices', {
            select: '*, customers(name, code, email, tax_id)',
            order: 'id',
            ascending: false,
          }),
        );
      }
      if (resource === 'invoice_detail') {
        const invoiceId = Number(req.query.invoice_id);
        const invoices = await list('invoices', { filters: { id: invoiceId }, limit: 1 });
        const items = await list('invoice_items', { select: '*, products(sku,name,category)', filters: { invoice_id: invoiceId } });
        const customer = invoices[0] ? await list('customers', { filters: { id: invoices[0].customer_id }, limit: 1 }) : [];
        return res.status(200).json({ invoice: invoices[0] || null, items, customer: customer[0] || null });
      }
      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    /* ---------------------------------------------------------- CREATE */
    if (req.method === 'POST') {

      if (resource === 'quotation') {
        const ctx = await guard(req, res, 'sales.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const items = (payload.items || []).map((i) => ({
          product_id: Number(i.product_id),
          qty: num(i.qty),
          rate: num(i.rate),
          tax_rate: num(i.tax_rate),
          amount: Number((num(i.qty) * num(i.rate)).toFixed(2)),
        }));
        if (!payload.customer_id || items.length === 0) {
          return res.status(400).json({ error: 'A customer and at least one line item are required.' });
        }
        const totals = computeTotals(items);
        const quoteNo = await nextDocNo('quotations', 'quote_no', 'QUO');
        const row = await insertRow('quotations', {
          quote_no: quoteNo,
          customer_id: Number(payload.customer_id),
          issue_date: payload.issue_date || new Date().toISOString().slice(0, 10),
          valid_until: payload.valid_until || null,
          status: payload.status || 'draft',
          subtotal: totals.subtotal,
          tax: totals.tax,
          total: totals.total,
          currency: payload.currency || 'USD',
          owner: payload.owner || ctx.user.email,
          notes: payload.notes || '',
          created_at: new Date().toISOString(),
        });
        await insertRows('quotation_items', items.map((item) => ({ quotation_id: row.id, ...item })));
        await logAudit({
          module: 'sales',
          entity: 'quotation',
          action: 'CREATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { quote_no: quoteNo, total: totals.total },
        });
        return res.status(201).json(row);
      }

      if (resource === 'sales_order') {
        const ctx = await guard(req, res, 'sales.order');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        let items = payload.items || [];
        let quotationId = payload.quotation_id ? Number(payload.quotation_id) : null;
        if (quotationId && items.length === 0) {
          const qItems = await list('quotation_items', { filters: { quotation_id: quotationId } });
          items = qItems.map((i) => ({
            product_id: i.product_id,
            qty: num(i.qty),
            rate: num(i.rate),
            tax_rate: num(i.tax_rate),
          }));
        }
        if (!payload.customer_id || items.length === 0) {
          return res.status(400).json({ error: 'A customer and at least one line item are required.' });
        }
        const totals = computeTotals(items);
        const orderNo = await nextDocNo('sales_orders', 'order_no', 'SO');
        const row = await insertRow('sales_orders', {
          order_no: orderNo,
          customer_id: Number(payload.customer_id),
          quotation_id: quotationId,
          order_date: payload.order_date || new Date().toISOString().slice(0, 10),
          delivery_date: payload.delivery_date || null,
          status: payload.status || 'confirmed',
          subtotal: totals.subtotal,
          tax: totals.tax,
          total: totals.total,
          warehouse_id: payload.warehouse_id ? Number(payload.warehouse_id) : null,
          owner: payload.owner || ctx.user.email,
          notes: payload.notes || '',
          created_at: new Date().toISOString(),
        });
        await insertRows(
          'sales_order_items',
          items.map((item) => ({
            order_id: row.id,
            product_id: Number(item.product_id),
            qty: num(item.qty),
            rate: num(item.rate),
            tax_rate: num(item.tax_rate),
            amount: Number((num(item.qty) * num(item.rate)).toFixed(2)),
            delivered_qty: 0,
          })),
        );
        if (quotationId) {
          await updateRow('quotations', quotationId, { status: 'ordered' });
        }
        await logAudit({
          module: 'sales',
          entity: 'sales_order',
          action: 'CREATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { order_no: orderNo, total: totals.total },
        });
        return res.status(201).json(row);
      }

      if (resource === 'invoice') {
        const ctx = await guard(req, res, 'sales.invoice');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        let items = payload.items || [];
        let orderId = payload.sales_order_id ? Number(payload.sales_order_id) : null;
        let warehouseId = payload.warehouse_id ? Number(payload.warehouse_id) : null;
        if (orderId && items.length === 0) {
          const oItems = await list('sales_order_items', { filters: { order_id: orderId } });
          items = oItems.map((i) => ({
            product_id: i.product_id,
            description: '',
            qty: num(i.qty) - num(i.delivered_qty),
            rate: num(i.rate),
            tax_rate: num(i.tax_rate),
          }));
          const orders = await list('sales_orders', { filters: { id: orderId }, limit: 1 });
          if (orders[0]) {
            warehouseId = warehouseId || orders[0].warehouse_id;
            if (!payload.customer_id) payload.customer_id = orders[0].customer_id;
          }
        }
        if (!payload.customer_id || items.length === 0) {
          return res.status(400).json({ error: 'A customer and at least one line item are required.' });
        }
        const totals = computeTotals(items);
        const invoiceNo = await nextDocNo('invoices', 'invoice_no', 'INV');
        const row = await insertRow('invoices', {
          invoice_no: invoiceNo,
          customer_id: Number(payload.customer_id),
          sales_order_id: orderId,
          invoice_date: payload.invoice_date || new Date().toISOString().slice(0, 10),
          due_date: payload.due_date || null,
          status: payload.status || 'sent',
          subtotal: totals.subtotal,
          tax: totals.tax,
          total: totals.total,
          paid: num(payload.paid),
          method: payload.method || 'bank_transfer',
          currency: payload.currency || 'USD',
          notes: payload.notes || '',
          created_at: new Date().toISOString(),
        });
        await insertRows(
          'invoice_items',
          items.map((item) => ({
            invoice_id: row.id,
            product_id: item.product_id ? Number(item.product_id) : null,
            description: item.description || '',
            qty: num(item.qty),
            rate: num(item.rate),
            tax_rate: num(item.tax_rate),
            amount: Number((num(item.qty) * num(item.rate)).toFixed(2)),
          })),
        );
        if (orderId) {
          const oItems = await list('sales_order_items', { filters: { order_id: orderId } });
          await Promise.all([
            ...oItems.map((oi) => updateRow('sales_order_items', oi.id, { delivered_qty: num(oi.qty) })),
            updateRow('sales_orders', orderId, { status: 'invoiced' }),
          ]);
          if (warehouseId) {
            // One product lookup (was one list() per line), one aggregated
            // stock adjustment per product (was one read-modify-write per
            // line — parallelising those naively would race on repeats).
            const productById = await rowsById('products', items.map((i) => Number(i.product_id)));
            const qtyByProduct = new Map();
            for (const item of items) {
              if (!item.product_id) continue;
              const pid = Number(item.product_id);
              qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + num(item.qty));
            }
            await Promise.all(
              [...qtyByProduct.entries()].map(([pid, qty]) => adjustStock(pid, warehouseId, -qty)),
            );
            const now = new Date().toISOString();
            await insertRows(
              'stock_moves',
              items
                .filter((item) => item.product_id)
                .map((item) => ({
                  product_id: Number(item.product_id),
                  warehouse_id: warehouseId,
                  qty: num(item.qty),
                  move_type: 'out',
                  ref: invoiceNo,
                  note: `Invoice ${invoiceNo}`,
                  unit_cost: num(productById.get(Number(item.product_id))?.cost),
                  created_at: now,
                })),
            );
          }
        }
        const [ar, revenue, taxAccount] = await Promise.all([
          ensureAccount('1100', 'Accounts Receivable', 'asset'),
          ensureAccount('4000', 'Sales Revenue', 'income'),
          ensureAccount('2200', 'Tax Payable', 'liability'),
        ]);
        await postJournal({
          entry_date: payload.invoice_date || new Date().toISOString().slice(0, 10),
          description: `Customer invoice ${invoiceNo}`,
          reference: invoiceNo,
          source: 'invoice',
          created_by: ctx.user.email,
          status: 'posted',
          lines: [
            { account_id: ar.id, debit: totals.total, credit: 0, description: 'Receivable' },
            { account_id: revenue.id, debit: 0, credit: totals.subtotal, description: 'Revenue' },
            ...(totals.tax > 0
              ? [{ account_id: taxAccount.id, debit: 0, credit: totals.tax, description: 'Output tax' }]
              : []),
          ],
        });
        await logAudit({
          module: 'sales',
          entity: 'invoice',
          action: 'CREATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { invoice_no: invoiceNo, total: totals.total },
        });
        return res.status(201).json(row);
      }

      if (resource === 'payment') {
        const ctx = await guard(req, res, 'sales.invoice');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const invoices = await list('invoices', { filters: { id: Number(payload.invoice_id) }, limit: 1 });
        if (!invoices[0]) return res.status(404).json({ error: 'Invoice not found.' });
        const invoice = invoices[0];
        const amount = num(payload.amount, num(invoice.total) - num(invoice.paid));
        if (amount <= 0) return res.status(400).json({ error: 'Enter a payment amount greater than zero.' });
        const newPaid = num(invoice.paid) + amount;
        const row = await updateRow('invoices', invoice.id, {
          paid: newPaid,
          status: newPaid >= num(invoice.total) - 0.01 ? 'paid' : 'partial',
          method: payload.method || invoice.method,
        });
        const bank = await ensureAccount('1000', 'Cash and Bank', 'asset');
        const ar = await ensureAccount('1100', 'Accounts Receivable', 'asset');
        await postJournal({
          entry_date: payload.payment_date || new Date().toISOString().slice(0, 10),
          description: `Payment against ${invoice.invoice_no}`,
          reference: invoice.invoice_no,
          source: 'payment',
          created_by: ctx.user.email,
          status: 'posted',
          lines: [
            { account_id: bank.id, debit: amount, credit: 0, description: 'Bank receipt' },
            { account_id: ar.id, debit: 0, credit: amount, description: 'Settlement' },
          ],
        });
        await logAudit({
          module: 'sales',
          entity: 'invoice',
          action: 'PAYMENT_RECORDED',
          entityId: invoice.id,
          userEmail: ctx.user.email,
          details: { invoice_no: invoice.invoice_no, amount },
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
        module: 'sales',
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
        module: 'sales',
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
      const children = {
        quotations: 'quotation_items',
        sales_orders: 'sales_order_items',
        invoices: 'invoice_items',
      }[resource];
      if (children) {
        await supabase.from(children).delete().eq(`${resource === 'quotations' ? 'quotation' : resource === 'sales_orders' ? 'order' : 'invoice'}_id`, id);
      }
      try {
        await deleteRow(TABLE_OF[resource], id);
      } catch {
        return res.status(409).json({ error: 'This record is referenced by other documents and cannot be deleted.' });
      }
      await logAudit({
        module: 'sales',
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
    console.error('[sales] error', err);
    return res.status(500).json({ error: err.message });
  }
}
