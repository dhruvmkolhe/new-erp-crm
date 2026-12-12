/* ============================================================================
 * Vertex ERP — MongoDB restore (companion to export-mongo-backup.mjs)
 *
 *   npm i mongodb
 *   MONGO_URI="mongodb://localhost:27017" MONGO_DB=vertex_erp node scripts/mongo-restore.mjs
 *
 * Options:
 *   --drop        drop each collection before importing (clean slate)
 *   --dir=path    directory holding the exported json files (default backup/mongo)
 * ==========================================================================*/
import fs from 'node:fs';
import path from 'node:path';

let MongoClient;
try {
  ({ MongoClient } = await import('mongodb'));
} catch {
  console.error('The mongodb driver is required:  npm i mongodb');
  process.exit(1);
}

const args = process.argv.slice(2);
const DIR = path.resolve((args.find((a) => a.startsWith('--dir=')) || '').slice(6) || 'backup/mongo');
const DROP = args.includes('--drop');
const URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017';
const DB_NAME = process.env.MONGO_DB || 'vertex_erp';

const MANIFEST = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8'));

/* Natural keys that must stay unique after the migration. */
const INDEXES = {
  products: [{ keys: { sku: 1 }, options: { unique: true, name: 'sku_unique' } }, { keys: { name: 'text', sku: 'text' }, options: { name: 'product_text' } }],
  customers: [{ keys: { code: 1 }, options: { unique: true, name: 'code_unique' } }],
  vendors: [{ keys: { code: 1 }, options: { unique: true, name: 'code_unique' } }],
  warehouses: [{ keys: { code: 1 }, options: { unique: true, name: 'code_unique' } }],
  accounts: [{ keys: { code: 1 }, options: { unique: true, name: 'code_unique' } }],
  app_users: [{ keys: { email: 1 }, options: { unique: true, name: 'email_unique' } }],
  invoices: [{ keys: { invoice_no: 1 }, options: { unique: true, name: 'invoice_no_unique' } }],
  quotations: [{ keys: { quote_no: 1 }, options: { unique: true, name: 'quote_no_unique' } }],
  sales_orders: [{ keys: { order_no: 1 }, options: { unique: true, name: 'order_no_unique' } }],
  purchase_orders: [{ keys: { po_no: 1 }, options: { unique: true, name: 'po_no_unique' } }],
  grns: [{ keys: { grn_no: 1 }, options: { unique: true, name: 'grn_no_unique' } }],
  vendor_bills: [{ keys: { bill_no: 1 }, options: { unique: true, name: 'bill_no_unique' } }],
  journal_entries: [{ keys: { journal_no: 1 }, options: { unique: true, name: 'journal_no_unique' } }],
  payroll_slips: [{ keys: { employee_id: 1, period: 1 }, options: { name: 'employee_period' } }],
  boms: [{ keys: { code: 1 }, options: { unique: true, name: 'code_unique' } }],
  work_orders: [{ keys: { wo_no: 1 }, options: { unique: true, name: 'wo_no_unique' } }],
  stock_levels: [{ keys: { product_id: 1, warehouse_id: 1 }, options: { unique: true, name: 'product_warehouse_unique' } }],
};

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

async function main() {
  const client = new MongoClient(URI);
  await client.connect();
  const db = client.db(DB_NAME);
  console.log(`Connected to ${URI} · database "${DB_NAME}"`);

  let imported = 0;
  for (const [collection, meta] of Object.entries(MANIFEST.collections)) {
    const file = path.join(DIR, meta.array_file);
    const docs = JSON.parse(fs.readFileSync(file, 'utf8')).map((d) => toBson(d, meta.columns));

    if (DROP) {
      await db.collection(collection).drop().catch(() => {});
    }

    if (docs.length) {
      const ops = docs.map((d) => ({
        replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true },
      }));
      const result = await db.collection(collection).bulkWrite(ops, { ordered: false });
      imported += docs.length;
      console.log(
        `  ${collection.padEnd(20)} ${String(docs.length).padStart(5)} docs  ` +
          `(upserted ${result.upsertedCount ?? 0}, modified ${result.modifiedCount ?? 0})`,
      );
    } else {
      console.log(`  ${collection.padEnd(20)}     0 docs`);
    }

    for (const index of INDEXES[collection] || []) {
      await db.collection(collection).createIndex(index.keys, index.options);
    }
  }

  const stats = await db.command({ ping: 1 });
  console.log(`\nImport complete — ${imported} documents across ${Object.keys(MANIFEST.collections).length} collections.`);
  console.log(`Server ping: ${stats.ok ? 'ok' : 'failed'}`);
  console.log('\nNext: point the ERP API at MongoDB (see MIGRATION.md) and verify counts:');
  console.log('  db.getCollectionNames() / db.getCollectionInfos()');
  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
