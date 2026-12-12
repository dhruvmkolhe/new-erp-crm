# Vertex ERP → MongoDB migration pack

This folder is a **complete, verified backup of the live Vertex ERP PostgreSQL database**, exported in
MongoDB-native form so the ERP can be moved to MongoDB (or MongoDB Atlas) without a hand-written ETL job.

| | |
| --- | --- |
| Source | PostgreSQL (Supabase project `erkofuykhxvvyvrsznas`) |
| Target | MongoDB 6+ / MongoDB Atlas |
| Collections | **32** (one per Postgres table) |
| Documents | **1,342** |
| Exported | `backup/mongo/manifest.json` → `generated_at` |

---

## Files

| File | Use |
| --- | --- |
| `manifest.json` | Per-collection document counts, Postgres column types, FK references and SHA-256 checksums |
| `<collection>.json` | Array of documents — `mongorestore --jsonArray` |
| `<collection>.ndjson` | One document per line — `mongorestore --file` |
| `vertex-erp-mongodb-backup.json` | Single combined file, `{ "<collection>": [ … ] }` for convenience |

Each document keeps the Postgres primary key as **`_id`** (numeric), so every foreign key
(`product_id`, `customer_id`, `journal_id`, …) stays valid as-is.

---

## Restore

### Option A — mongorestore (no code)

```bash
cd backup/mongo
for f in *.ndjson; do
  collection="${f%.ndjson}"
  mongorestore --uri "$MONGO_URI" --db vertex_erp --collection "$collection" --file "$f"
done
```

### Option B — the bundled Node restore script (recommended)

It converts types properly (`numeric` → BSON number, `timestamptz` → `Date`, `jsonb` → embedded
document), upserts on `_id`, and creates the unique/business indexes:

```bash
npm i mongodb
MONGO_URI="mongodb://localhost:27017" MONGO_DB=vertex_erp node scripts/mongo-restore.mjs
MONGO_URI="mongodb://localhost:27017" MONGO_DB=vertex_erp node scripts/mongo-restore.mjs --drop   # clean slate
```

---

## Type mapping applied

| Postgres | MongoDB BSON | Notes |
| --- | --- | --- |
| `serial` / `integer` | `Int32` | `_id` stays the original PK so FKs remain valid |
| `numeric` / `decimal` | `Double` | money fields — switch to `Decimal128` if you need exact paise |
| `text` / `varchar` | `String` | |
| `boolean` | `Bool` | |
| `date` | `Date` (UTC midnight) | |
| `timestamptz` | `Date` | audit trail, created_at, posted_at |
| `jsonb` | embedded document | `audit_log.details` |

## Indexes created by the restore script

`products.sku`, `customers.code`, `vendors.code`, `warehouses.code`, `accounts.code`,
`app_users.email`, `invoices.invoice_no`, `quotations.quote_no`, `sales_orders.order_no`,
`purchase_orders.po_no`, `grns.grn_no`, `vendor_bills.bill_no`, `journal_entries.journal_no`,
`boms.code`, `work_orders.wo_no` — all unique; plus `stock_levels` unique on
`{product_id, warehouse_id}`, `payroll_slips` on `{employee_id, period}` and a text index on
`products.name/sku`.

---

## Changing the ERP API layer to MongoDB

The React front end never talks to the database directly — it only calls `/api/*`. So the migration
touches **the API layer only**; no component changes are required.

1. **`api/_lib.js`** — replace the Supabase helpers with a Mongo client:

   ```js
   import { MongoClient } from 'mongodb';
   const client = new MongoClient(process.env.MONGO_URI);
   export const db = client.db(process.env.MONGO_DB || 'vertex_erp');
   export const list    = (c, f = {}, o = {}) => db.collection(c).find(f, o).toArray();
   export const insertRow = (c, p) => db.collection(c).insertOne(p).then(r => ({ ...p, id: r.insertedId }));
   export const updateRow = (c, id, p) => db.collection(c).findOneAndUpdate({ _id: id }, { $set: p }, { returnDocument: 'after' });
   export const deleteRow = (c, id) => db.collection(c).deleteOne({ _id: id });
   ```

2. **The eight route files** (`api/catalog.js`, `sales.js`, `purchase.js`, `accounting.js`, `hr.js`,
   `manufacturing.js`, `system.js`, `license.js`) — swap the query-builder calls for the helpers above.
   The `resource=` dispatch, permission gates, audit logging and JSON response shapes stay identical, so
   the front end keeps working untouched.

3. **PostgREST-style embeds** (e.g. `products(sku,name)`) become a `$lookup` aggregation or a
   second query with `$in` on the foreign key.

4. **Authentication** — Supabase Auth (GoTrue) currently issues the JWTs the API verifies.
   Either keep GoTrue and point it at the Mongo-backed `app_users` collection, or move to MongoDB
   Atlas Authentication and swap `supabase.auth.getUser(token)` for the Atlas equivalent. The
   `app_users` collection already holds `email`, `name`, `role` and `active` for all five demo roles.

---

## Verification checklist after the import

```js
db.getCollectionInfos().forEach(c => print(`${c.name}: ${db.getCollection(c.name).countDocuments({})}`));
```

Compare every count against `manifest.json` → `collections.<name>.documents`. Then smoke-test:

* dashboard KPIs (`/api/system?resource=dashboard`) — trend, low-stock, payables
* an invoice detail (`/api/sales?resource=invoice_detail`) — line items and GST split
* the financial statements (`/api/accounting?resource=financials`) — P&L, balance sheet, trial balance
* the audit log (`/api/system?resource=audit`) — every CRUD action from the Postgres era

---

## Re-exporting after new Postgres activity

```bash
node scripts/export-mongo-backup.mjs          # writes backup/mongo/
node scripts/export-mongo-backup.mjs /tmp/x   # or any other directory
```

The exporter is incremental-safe: it re-reads every table, regenerates the checksums and updates
`manifest.json`, so you can run it immediately before cutting over to MongoDB.
