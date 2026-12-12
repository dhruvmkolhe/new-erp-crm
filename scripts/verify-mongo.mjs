/* ============================================================================
 * Vertex ERP — end-to-end verification of the MongoDB migration.
 *
 * Boots a throw-away MongoDB instance, imports the backup, then drives the
 * REAL API route handlers against it (same code paths the deployed app uses).
 *
 *   node scripts/verify-mongo.mjs                 # needs: npm i -D mongodb-memory-server
 *   MONGO_URI=mongodb://127.0.0.1:27017 node scripts/verify-mongo.mjs
 * ==========================================================================*/
import fs from 'node:fs';
import path from 'node:path';
import { MongoClient } from 'mongodb';

const BACKUP = 'backup/mongo';
const manifest = JSON.parse(fs.readFileSync(path.join(BACKUP, 'manifest.json'), 'utf8'));

function toBson(doc, columns) {
  const out = {};
  Object.entries(doc).forEach(([key, value]) => {
    const type = columns?.find((c) => c.name === key)?.postgres_type;
    if (value === null || value === undefined) {
      out[key] = null;
      return;
    }
    if (type === 'timestamptz' || type === 'timestamp') {
      const d = new Date(value);
      out[key] = Number.isNaN(d.getTime()) ? value : d;
      return;
    }
    if (type === 'date') {
      const d = new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`);
      out[key] = Number.isNaN(d.getTime()) ? value : d;
      return;
    }
    if (type === 'numeric' || type === 'decimal') {
      const n = Number(value);
      out[key] = Number.isFinite(n) ? n : value;
      return;
    }
    if (type === 'jsonb') {
      try {
        out[key] = typeof value === 'string' ? JSON.parse(value) : value;
      } catch {
        out[key] = value;
      }
      return;
    }
    out[key] = value;
  });
  return out;
}

function mockRes() {
  const res = {
    statusCode: 200,
    payload: null,
    setHeader() {},
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.payload = payload;
      return res;
    },
    end() {
      return res;
    },
  };
  return res;
}

async function call(handler, { method = 'GET', query = {}, body = {}, token }) {
  const req = { method, query, body, headers: token ? { authorization: `Bearer ${token}` } : {} };
  const res = mockRes();
  await handler(req, res);
  return res;
}

const run = async () => {
  let mongod = null;
  let uri = process.env.MONGO_URI;
  if (!uri) {
    console.log('Booting throw-away MongoDB…');
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongod = await MongoMemoryServer.create({ instance: { dbName: 'vertex_erp' } });
    uri = mongod.getUri();
    console.log(`  ${uri}`);
  } else {
    console.log(`Using existing MongoDB at ${uri}`);
  }
  process.env.MONGO_URI = uri;
  const dbName = process.env.MONGO_DB || 'vertex_erp';
  process.env.MONGO_DB = dbName;

  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);

  console.log(`Importing the backup into "${dbName}"…`);
  for (const [collection, meta] of Object.entries(manifest.collections)) {
    await db.collection(collection).drop().catch(() => {});
    const docs = JSON.parse(fs.readFileSync(path.join(BACKUP, meta.array_file), 'utf8')).map((d) =>
      toBson(d, meta.columns),
    );
    if (docs.length) await db.collection(collection).insertMany(docs, { ordered: false });
  }
  const total = await db.listCollections().toArray();
  let imported = 0;
  for (const c of total) imported += await db.collection(c.name).countDocuments({});
  console.log(`  ${total.length} collections · ${imported} documents`);

  /* The route modules read MONGO_URI at import time — import them now. */
  const routes = {
    catalog: (await import('../api/catalog.js')).default,
    sales: (await import('../api/sales.js')).default,
    purchase: (await import('../api/purchase.js')).default,
    accounting: (await import('../api/accounting.js')).default,
    hr: (await import('../api/hr.js')).default,
    manufacturing: (await import('../api/manufacturing.js')).default,
    system: (await import('../api/system.js')).default,
    license: (await import('../api/license.js')).default,
  };

  /* A signed session token for the admin user (Mongo mode verifies locally). */
  const secret = 'verify-secret';
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ email: 'admin@vertexerp.com', role: 'admin', exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString('base64url');
  const { createHmac } = await import('node:crypto');
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  const token = `${header}.${payload}.${signature}`;
  process.env.AUTH_JWT_SECRET = secret;

  const checks = [];
  const check = async (label, fn) => {
    try {
      const res = await fn();
      const ok = res.statusCode < 400;
      const size = Array.isArray(res.payload) ? `array(${res.payload.length})` : 'object';
      checks.push({ label, ok, detail: `${res.statusCode} ${size}` });
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(38)} ${res.statusCode} ${size}`);
      return res;
    } catch (err) {
      checks.push({ label, ok: false, detail: err.message });
      console.log(`FAIL  ${label.padEnd(38)} ${err.message}`);
      return null;
    }
  };

  console.log('\nRead endpoints:');
  await check('GET /api/catalog?resource=products', () =>
    call(routes.catalog, { query: { resource: 'products' }, token }));
  await check('GET /api/catalog?resource=stock (embeds)', () =>
    call(routes.catalog, { query: { resource: 'stock' }, token }));
  await check('GET /api/catalog?resource=valuation', () =>
    call(routes.catalog, { query: { resource: 'valuation' }, token }));
  await check('GET /api/sales?resource=invoices (embeds)', () =>
    call(routes.sales, { query: { resource: 'invoices' }, token }));
  await check('GET /api/sales?resource=quotations', () =>
    call(routes.sales, { query: { resource: 'quotations' }, token }));
  await check('GET /api/purchase?resource=grns (2 embeds)', () =>
    call(routes.purchase, { query: { resource: 'grns' }, token }));
  await check('GET /api/accounting?resource=financials', () =>
    call(routes.accounting, { query: { resource: 'financials' }, token }));
  await check('GET /api/hr?resource=employees', () =>
    call(routes.hr, { query: { resource: 'employees' }, token }));
  await check('GET /api/manufacturing?resource=boms (embeds)', () =>
    call(routes.manufacturing, { query: { resource: 'boms' }, token }));
  await check('GET /api/system?resource=dashboard', () =>
    call(routes.system, { query: { resource: 'dashboard' }, token }));
  await check('GET /api/system?resource=audit', () =>
    call(routes.system, { query: { resource: 'audit' }, token }));
  await check('GET /api/system?resource=reports&report=sales_summary', () =>
    call(routes.system, { query: { resource: 'reports', report: 'sales_summary' }, token }));
  await check('GET /api/license', () => call(routes.license, { token }));

  console.log('\nWrite workflows:');
  const products = await call(routes.catalog, { query: { resource: 'products' }, token });
  const customers = await call(routes.sales, { query: { resource: 'customers' }, token });
  const p1 = products.payload[0];
  const c1 = customers.payload[0];
  const warehouses = await call(routes.catalog, { query: { resource: 'warehouses' }, token });
  const WH = warehouses.payload[0].id;
  const WH2 = warehouses.payload[1].id;

  const created = await check('POST /api/catalog?resource=products', () =>
    call(routes.catalog, {
      method: 'POST',
      query: { resource: 'products' },
      body: { sku: 'VERIFY-1', name: 'Verification SKU', category: 'Tools', uom: 'pcs', price: 10, cost: 5, tax_rate: 18, reorder_level: 2, valuation_method: 'fifo' },
      token,
    }));
  await check('PUT /api/catalog?resource=products', async () => {
    const r = await call(routes.catalog, { method: 'PUT', query: { resource: 'products' }, body: { id: created.payload.id, price: 20 }, token });
    if (!r.payload || r.payload.price !== 20) throw new Error(`Expected updated price 20, got ${JSON.stringify(r.payload)}`);
    return r;
  });
  await check('DELETE /api/catalog?resource=products', () =>
    call(routes.catalog, { method: 'DELETE', query: { resource: 'products' }, body: { id: created.payload.id }, token }));

  const quote = await check('POST /api/sales?resource=quotation', () =>
    call(routes.sales, {
      method: 'POST',
      query: { resource: 'quotation' },
      body: {
        customer_id: c1.id,
        issue_date: '2026-12-09',
        currency: 'INR',
        items: [{ product_id: p1.id, qty: 3, rate: p1.price, tax_rate: p1.tax_rate }],
      },
      token,
    }));
  const order = await check('POST /api/sales?resource=sales_order', () =>
    call(routes.sales, {
      method: 'POST',
      query: { resource: 'sales_order' },
      body: { customer_id: c1.id, quotation_id: quote.payload.id, warehouse_id: WH, items: [{ product_id: p1.id, qty: 2, rate: p1.price, tax_rate: p1.tax_rate }] },
      token,
    }));
  await check('POST /api/sales?resource=invoice', () =>
    call(routes.sales, { method: 'POST', query: { resource: 'invoice' }, body: { sales_order_id: order.payload.id }, token }));
  await check('POST /api/catalog?resource=transfer', () =>
    call(routes.catalog, { method: 'POST', query: { resource: 'transfer' }, body: { product_id: p1.id, warehouse_id: WH, to_warehouse_id: WH2, qty: 1 }, token }));

  console.log('\nAudit trail written during the run:');
  const audit = await call(routes.system, { query: { resource: 'audit', limit: 5 }, token });
  audit.payload.slice(0, 5).forEach((a) => console.log(`  ${a.module.padEnd(14)} ${a.action.padEnd(18)} ${a.entity}`));

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed on MongoDB.`);
  await client.close();
  if (mongod) await mongod.stop();
  if (failed.length) {
    console.log('Failed:', failed.map((f) => f.label).join(', '));
    process.exit(1);
  }
  process.exit(0);
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
