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

export default async function handler(req, res) {
  if (cors(req, res)) return;

  try {
    const payload = readBody(req);
    const resource = String(req.query.resource || '');

    if (req.method === 'GET') {
      if (resource === 'boms') {
        const boms = await list('boms', { select: '*, products(sku,name,uom)', order: 'id' });
        const items = await list('bom_items', { select: '*, products(sku,name,uom,cost)' });
        return res.status(200).json(
          boms.map((b) => ({
            ...b,
            items: items.filter((i) => i.bom_id === b.id),
            component_count: items.filter((i) => i.bom_id === b.id).length,
            material_cost: items
              .filter((i) => i.bom_id === b.id)
              .reduce((acc, i) => acc + num(i.qty) * num(i.unit_cost) * (1 + num(i.scrap_pct) / 100), 0),
          })),
        );
      }
      if (resource === 'work_orders') {
        return res.status(200).json(
          await list('work_orders', {
            select: '*, boms(code,name), products(sku,name,uom), warehouses(name, code)',
            order: 'id',
            ascending: false,
          }),
        );
      }
      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    if (req.method === 'POST') {

      if (resource === 'bom') {
        const ctx = await guard(req, res, 'manufacturing.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const items = (payload.items || []).map((i) => ({
          product_id: Number(i.product_id),
          qty: num(i.qty),
          unit_cost: num(i.unit_cost),
          scrap_pct: num(i.scrap_pct),
        }));
        if (!payload.product_id || items.length === 0) {
          return res.status(400).json({ error: 'A finished product and at least one component are required.' });
        }
        const row = await insertRow('boms', {
          code: payload.code || `BOM-${Date.now().toString().slice(-5)}`,
          name: payload.name,
          product_id: Number(payload.product_id),
          output_qty: num(payload.output_qty, 1),
          version: payload.version || '1.0',
          status: payload.status || 'active',
          created_at: new Date().toISOString(),
        });
        await insertRows('bom_items', items.map((item) => ({ bom_id: row.id, ...item })));
        await logAudit({
          module: 'manufacturing',
          entity: 'bom',
          action: 'CREATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { code: row.code, components: items.length },
        });
        return res.status(201).json(row);
      }

      if (resource === 'work_order') {
        const ctx = await guard(req, res, 'manufacturing.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const boms = await list('boms', { filters: { id: Number(payload.bom_id) }, limit: 1 });
        if (!boms[0]) return res.status(400).json({ error: 'Select a bill of materials.' });
        const qty = num(payload.qty, 1);
        if (qty <= 0) return res.status(400).json({ error: 'Quantity must be greater than zero.' });
        const woNo = await nextDocNo('work_orders', 'wo_no', 'WO');
        const row = await insertRow('work_orders', {
          wo_no: woNo,
          bom_id: Number(payload.bom_id),
          product_id: boms[0].product_id,
          warehouse_id: payload.warehouse_id ? Number(payload.warehouse_id) : null,
          qty,
          produced_qty: 0,
          status: 'planned',
          planned_start: payload.planned_start || null,
          planned_end: payload.planned_end || null,
          created_at: new Date().toISOString(),
        });
        await logAudit({
          module: 'manufacturing',
          entity: 'work_order',
          action: 'CREATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { wo_no: woNo, qty },
        });
        return res.status(201).json(row);
      }

      if (resource === 'produce') {
        const ctx = await guard(req, res, 'manufacturing.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const orders = await list('work_orders', { filters: { id: Number(payload.work_order_id) }, limit: 1 });
        const order = orders[0];
        if (!order) return res.status(404).json({ error: 'Work order not found.' });
        const qty = num(payload.qty);
        if (qty <= 0) return res.status(400).json({ error: 'Enter a production quantity greater than zero.' });
        const warehouseId = Number(payload.warehouse_id || order.warehouse_id);
        if (!warehouseId) return res.status(400).json({ error: 'A warehouse is required to post production.' });

        const bomItems = await list('bom_items', { filters: { bom_id: order.bom_id } });
        const multiplier = qty / num(order.qty, 1);
        // One product preload (was one list() per BOM line) + aggregated
        // consumption per component + one batched stock_moves insert.
        const productById = await rowsById('products', [order.product_id, ...bomItems.map((i) => i.product_id)]);
        const product = [productById.get(order.product_id)].filter(Boolean);
        const consumed = [];
        const requiredByProduct = new Map();
        for (const item of bomItems) {
          const required = num(item.qty) * multiplier * (1 + num(item.scrap_pct) / 100);
          requiredByProduct.set(item.product_id, (requiredByProduct.get(item.product_id) || 0) + required);
          consumed.push({ product_id: item.product_id, qty: Number(required.toFixed(2)) });
        }
        const now = new Date().toISOString();
        await Promise.all([
          ...[...requiredByProduct.entries()].map(([pid, required]) =>
            adjustStock(pid, warehouseId, -required),
          ),
          adjustStock(order.product_id, warehouseId, qty),
        ]);
        await insertRows('stock_moves', [
          ...bomItems.map((item) => {
            const required = num(item.qty) * multiplier * (1 + num(item.scrap_pct) / 100);
            return {
              product_id: item.product_id,
              warehouse_id: warehouseId,
              qty: Number(required.toFixed(2)),
              move_type: 'out',
              ref: order.wo_no,
              note: `Component consumption for ${order.wo_no}`,
              unit_cost: num(item.unit_cost, num(productById.get(item.product_id)?.cost)),
              created_at: now,
            };
          }),
          {
            product_id: order.product_id,
            warehouse_id: warehouseId,
            qty,
            move_type: 'in',
            ref: order.wo_no,
            note: `Production output for ${order.wo_no}`,
            unit_cost: num(product[0]?.cost),
            created_at: now,
          },
        ]);

        const produced = num(order.produced_qty) + qty;
        const row = await updateRow('work_orders', order.id, {
          produced_qty: produced,
          status: produced >= num(order.qty) ? 'completed' : 'in_progress',
          actual_start: order.actual_start || new Date().toISOString(),
          actual_end: produced >= num(order.qty) ? new Date().toISOString() : null,
        });
        await logAudit({
          module: 'manufacturing',
          entity: 'work_order',
          action: 'PRODUCED',
          entityId: order.id,
          userEmail: ctx.user.email,
          details: { wo_no: order.wo_no, qty, consumed },
        });
        return res.status(200).json(row);
      }

      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    if (req.method === 'PUT') {
      const ctx = await guard(req, res, 'manufacturing.manage');
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const { id, ...rest } = payload;
      if (!id) return res.status(400).json({ error: 'id is required.' });
      const data = pick(rest, ['code', 'name', 'product_id', 'output_qty', 'version', 'status', 'qty', 'planned_start', 'planned_end', 'warehouse_id']);
      const table = resource === 'boms' ? 'boms' : 'work_orders';
      const row = await updateRow(table, id, data);
      await logAudit({
        module: 'manufacturing',
        entity: resource,
        action: 'UPDATED',
        entityId: id,
        userEmail: ctx.user.email,
        details: { fields: Object.keys(data) },
      });
      return res.status(200).json(row);
    }

    if (req.method === 'DELETE') {
      const ctx = await guard(req, res, 'manufacturing.manage');
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const { id } = payload;
      if (resource === 'boms') await supabase.from('bom_items').delete().eq('bom_id', Number(id));
      try {
        await deleteRow(resource === 'boms' ? 'boms' : 'work_orders', id);
      } catch {
        return res.status(409).json({ error: 'This record is referenced elsewhere and cannot be deleted.' });
      }
      await logAudit({
        module: 'manufacturing',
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
    console.error('[manufacturing] error', err);
    return res.status(500).json({ error: err.message });
  }
}
