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
  num,
  sum,
  cachedQuery,
  makeCacheKey,
  invalidateCacheKeys,
} from './_lib.js';

const CATALOG_KEYS = ['prod:all', 'wh:all', 'stock:all', 'moves:all', 'batches:all', 'serials:all', 'valuation:all'];

const FIELDS = {
  products: ['sku', 'name', 'description', 'category', 'uom', 'price', 'cost', 'tax_rate', 'reorder_level', 'valuation_method', 'barcode', 'track_batch', 'track_serial', 'weight', 'active'],
  warehouses: ['code', 'name', 'location', 'manager', 'phone', 'capacity', 'active'],
};

export default async function handler(req, res) {
  if (cors(req, res)) return;

  try {
    const payload = readBody(req);
    const resource = String(req.query.resource || '');

    /* ------------------------------------------------------------ READ */
    if (req.method === 'GET') {
      if (resource === 'products') {
        const products = await cachedQuery(makeCacheKey('prod:all'), async () => {
          const [data, levels] = await Promise.all([
            list('products', { order: 'name' }),
            list('stock_levels'),
          ]);
          const byProduct = {};
          levels.forEach((l) => {
            byProduct[l.product_id] = (byProduct[l.product_id] || 0) + num(l.quantity);
          });
          return data.map((p) => ({
            ...p,
            stock_on_hand: num(byProduct[p.id]),
            stock_value: num(byProduct[p.id]) * num(p.cost),
            below_reorder: num(byProduct[p.id]) < num(p.reorder_level),
          }));
        }, 600);
        return res.status(200).json(products);
      }

      if (resource === 'warehouses') {
        const warehouses = await cachedQuery(makeCacheKey('wh:all'), async () => {
          const [data, levels, products] = await Promise.all([
            list('warehouses', { order: 'name' }),
            list('stock_levels'),
            list('products'),
          ]);
          const costByProduct = new Map(products.map((p) => [p.id, num(p.cost)]));
          const byWarehouse = new Map();
          for (const l of levels) {
            let agg = byWarehouse.get(l.warehouse_id);
            if (!agg) byWarehouse.set(l.warehouse_id, (agg = { count: 0, units: 0, value: 0 }));
            agg.count += 1;
            agg.units += num(l.quantity);
            agg.value += num(l.quantity) * (costByProduct.get(l.product_id) ?? 0);
          }
          return data.map((w) => {
            const agg = byWarehouse.get(w.id) || { count: 0, units: 0, value: 0 };
            return { ...w, sku_count: agg.count, units_on_hand: agg.units, stock_value: agg.value };
          });
        }, 600);
        return res.status(200).json(warehouses);
      }

      if (resource === 'stock') {
        const rows = await cachedQuery(makeCacheKey('stock:all'), async () => {
          return await list('stock_levels', {
            select: '*, products(sku,name,category,uom,reorder_level,valuation_method,cost,price), warehouses(code,name)',
            order: 'id',
          });
        }, 600);
        return res.status(200).json(rows);
      }

      if (resource === 'moves') {
        const rows = await cachedQuery(makeCacheKey('moves:all'), async () => {
          return await list('stock_moves', {
            select: '*, products(sku,name), warehouses(code,name)',
            order: 'id',
            ascending: false,
            limit: 300,
          });
        }, 300);
        return res.status(200).json(rows);
      }

      if (resource === 'batches') {
        const rows = await cachedQuery(makeCacheKey('batches:all'), async () => {
          const data = await list('stock_moves', {
            select: '*, products(sku,name), warehouses(code,name)',
            order: 'id', ascending: false, limit: 400,
          });
          return data
            .filter((r) => r.batch_no)
            .map((r) => ({
              ...r,
              product_name: r.products?.name,
              sku: r.products?.sku,
              warehouse_code: r.warehouses?.code,
            }));
        }, 300);
        return res.status(200).json(rows);
      }

      if (resource === 'serials') {
        const rows = await cachedQuery(makeCacheKey('serials:all'), async () => {
          const data = await list('stock_moves', {
            select: '*, products(sku,name), warehouses(code,name)',
            order: 'id', ascending: false, limit: 400,
          });
          return data
            .filter((r) => r.serial_no)
            .map((r) => ({
              ...r,
              product_name: r.products?.name,
              sku: r.products?.sku,
              warehouse_code: r.warehouses?.code,
            }));
        }, 300);
        return res.status(200).json(rows);
      }

      if (resource === 'valuation') {
        const valuation = await cachedQuery(makeCacheKey('valuation:all'), async () => {
          const [products, levels, moves] = await Promise.all([
            list('products', { order: 'name' }),
            list('stock_levels'),
            list('stock_moves', { order: 'id', ascending: true }),
          ]);
          // Group once — previously every product re-filtered levels and the
          // entire move history (O(products × (levels + moves))).
          const onHandByProduct = new Map();
          for (const l of levels) {
            onHandByProduct.set(l.product_id, (onHandByProduct.get(l.product_id) || 0) + num(l.quantity));
          }
          const movesByProduct = new Map();
          for (const m of moves) {
            const arr = movesByProduct.get(m.product_id);
            if (arr) arr.push(m);
            else movesByProduct.set(m.product_id, [m]);
          }
          return products.map((product) => {
            const onHand = onHandByProduct.get(product.id) || 0;
            const productMoves = movesByProduct.get(product.id) || [];
            const inbound = productMoves.filter((m) => m.move_type === 'in');
            const outboundQty = productMoves
              .filter((m) => m.move_type === 'out')
              .reduce((acc, m) => acc + num(m.qty), 0);
            let remaining = outboundQty;
            let fifoValue = 0;
            let fifoUnits = 0;
            const layers = inbound.map((m) => ({ qty: num(m.qty), cost: num(m.unit_cost), date: m.created_at }));
            layers.forEach((layer) => {
              if (remaining <= 0) return;
              const take = Math.min(layer.qty, remaining);
              fifoValue += take * layer.cost;
              fifoUnits += take;
              remaining -= take;
            });
            const residualValue = layers.reduce((acc, layer) => acc + layer.qty * layer.cost, 0) - fifoValue;
            const fifoRate = onHand > 0 ? residualValue / onHand : 0;
            const totalInQty = inbound.reduce((acc, m) => acc + num(m.qty), 0);
            const totalInValue = inbound.reduce((acc, m) => acc + num(m.qty) * num(m.unit_cost), 0);
            const avgRate = totalInQty > 0 ? totalInValue / totalInQty : num(product.cost);
            const method = (product.valuation_method || 'weighted_avg').toLowerCase();
            const rate = method === 'fifo' ? fifoRate : avgRate;
            return {
              product_id: product.id,
              sku: product.sku,
              name: product.name,
              method: method === 'fifo' ? 'FIFO' : 'Weighted Average',
              on_hand: onHand,
              unit_cost: rate,
              stock_value: onHand * rate,
              potential_value: onHand * num(product.cost),
            };
          });
        }, 900);
        return res.status(200).json(valuation);
      }

      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    /* ---------------------------------------------------------- CREATE */
    if (req.method === 'POST') {

      if (resource === 'transfer' || resource === 'adjustment') {
        const ctx = await guard(req, res, resource === 'transfer' ? 'inventory.transfer' : 'inventory.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;

        const productId = Number(payload.product_id);
        const warehouseId = Number(payload.warehouse_id);
        const qty = num(payload.qty);
        if (!productId || !warehouseId || qty <= 0) {
          return res.status(400).json({ error: 'Product, warehouse and a positive quantity are required.' });
        }
        const { data: product } = await supabase.from('products').select('*').eq('id', productId).maybeSingle();
        if (!product) return res.status(404).json({ error: 'Product not found.' });

        if (resource === 'transfer') {
          const toWarehouseId = Number(payload.to_warehouse_id);
          if (!toWarehouseId || toWarehouseId === warehouseId) {
            return res.status(400).json({ error: 'Select a different destination warehouse.' });
          }
          const { data: level } = await supabase
            .from('stock_levels')
            .select('*')
            .eq('product_id', productId)
            .eq('warehouse_id', warehouseId)
            .maybeSingle();
          if (!level || num(level.quantity) < qty) {
            return res.status(400).json({ error: 'Insufficient stock at the source warehouse.' });
          }
          await adjustStock(productId, warehouseId, -qty);
          await adjustStock(productId, toWarehouseId, qty);
          const ref = payload.ref || `TRF-${Date.now().toString().slice(-6)}`;
          await insertRow('stock_moves', {
            product_id: productId,
            warehouse_id: warehouseId,
            to_warehouse_id: toWarehouseId,
            qty,
            move_type: 'transfer',
            ref,
            note: payload.note || '',
            batch_no: payload.batch_no || '',
            serial_no: payload.serial_no || '',
            unit_cost: num(product.cost),
            created_at: new Date().toISOString(),
          });
          await logAudit({
            module: 'inventory',
            entity: 'stock_transfer',
            action: 'CREATED',
            entityId: productId,
            userEmail: ctx.user.email,
            details: { product: product.sku, qty, warehouseId, toWarehouseId },
          });
          await invalidateCacheKeys(...CATALOG_KEYS);
          return res.status(201).json({ ok: true, ref });
        }

        const direction = payload.direction === 'in' ? 'in' : 'out';
        await adjustStock(productId, warehouseId, direction === 'in' ? qty : -qty);
        const ref = payload.ref || `ADJ-${Date.now().toString().slice(-6)}`;
        await insertRow('stock_moves', {
          product_id: productId,
          warehouse_id: warehouseId,
          to_warehouse_id: null,
          qty,
          move_type: direction,
          ref,
          note: payload.note || '',
          batch_no: payload.batch_no || '',
          serial_no: payload.serial_no || '',
          unit_cost: num(payload.unit_cost, num(product.cost)),
          created_at: new Date().toISOString(),
        });
        await logAudit({
          module: 'inventory',
          entity: 'stock_adjustment',
          action: direction === 'in' ? 'STOCK_IN' : 'STOCK_OUT',
          entityId: productId,
          userEmail: ctx.user.email,
          details: { product: product.sku, qty },
        });
        return res.status(201).json({ ok: true, ref });
      }

      const config = FIELDS[resource];
      if (!config) return res.status(400).json({ error: `Unknown resource "${resource}"` });
      const ctx = await guard(req, res, 'inventory.manage');
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const data = pick(payload, config);
      if (resource === 'products' && !data.sku) return res.status(400).json({ error: 'SKU is required.' });
      if (resource === 'warehouses' && !data.name) return res.status(400).json({ error: 'Warehouse name is required.' });
      data.created_at = new Date().toISOString();
      const row = await insertRow(resource === 'products' ? 'products' : 'warehouses', data);
      await invalidateCacheKeys(...CATALOG_KEYS);
      await logAudit({
        module: 'inventory',
        entity: resource,
        action: 'CREATED',
        entityId: row.id,
        userEmail: ctx.user.email,
        details: { name: row.name, sku: row.sku },
      });
      return res.status(201).json(row);
    }

    /* ---------------------------------------------------------- UPDATE */
    if (req.method === 'PUT') {
      const config = FIELDS[resource];
      if (!config) return res.status(400).json({ error: `Unknown resource "${resource}"` });
      const ctx = await guard(req, res, 'inventory.manage');
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const { id, ...rest } = payload;
      if (!id) return res.status(400).json({ error: 'id is required.' });
      const row = await updateRow(resource === 'products' ? 'products' : 'warehouses', id, pick(rest, config));
      await invalidateCacheKeys(...CATALOG_KEYS);
      await logAudit({
        module: 'inventory',
        entity: resource,
        action: 'UPDATED',
        entityId: id,
        userEmail: ctx.user.email,
        details: { fields: Object.keys(pick(rest, config)) },
      });
      return res.status(200).json(row);
    }

    /* ---------------------------------------------------------- DELETE */
    if (req.method === 'DELETE') {
      const config = FIELDS[resource];
      if (!config) return res.status(400).json({ error: `Unknown resource "${resource}"` });
      const ctx = await guard(req, res, 'inventory.manage');
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const { id } = payload;
      try {
        await deleteRow(resource === 'products' ? 'products' : 'warehouses', id);
      } catch (err) {
        return res.status(409).json({ error: 'This record is referenced by other documents and cannot be deleted.' });
      }
      await logAudit({
        module: 'inventory',
        entity: resource,
        action: 'DELETED',
        entityId: id,
        userEmail: ctx.user.email,
        details: {},
      });
      await invalidateCacheKeys(...CATALOG_KEYS);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[catalog] error', err);
    return res.status(500).json({ error: err.message });
  }
}