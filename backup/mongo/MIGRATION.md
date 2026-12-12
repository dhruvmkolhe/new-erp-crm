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

## Running the ERP on MongoDB — already implemented

The migration is **already implemented in this codebase** — you only have to point the environment at
your MongoDB instance.

| File | Role |
| --- | --- |
| `api/_mongo.js` | MongoDB adapter that speaks the same chainable query API as the Supabase client: `select('*')`, `select('*, customers(name,code)')` relation joins, `eq/in/gte/lte/gt/lt/like`, `order`, `limit/range`, `insert/update/delete`, `single/maybeSingle`, `select('*', { count:'exact', head:true })` |
| `api/_schema.js` | Auto-generated relation map (embed → foreign key) and Postgres column types used for coercion |
| `api/_db.js` | **Engine switch** — `MONGO_URI` set ⇒ MongoDB, otherwise the hosted Postgres |
| `api/_lib.js` | Shared helpers now import the active client; auth falls back to local JWT verification when GoTrue is absent |

All nine route files import the client from `api/_db.js`, so **no route or React component changed**.

### Switch the installation over

```bash
# 1. import the backup
MONGO_URI="mongodb://127.0.0.1:27017" MONGO_DB=vertex_erp node scripts/mongo-restore.mjs --drop

# 2. point the API at MongoDB and restart
export MONGO_URI="mongodb://127.0.0.1:27017"
export MONGO_DB=vertex_erp
export AUTH_JWT_SECRET="<the secret your identity provider signs tokens with>"   # optional, HS256
```

### Verification (already green)

`node scripts/verify-mongo.mjs` boots a throw-away MongoDB, imports the backup and drives the **real
route handlers** against it — 20/20 checks pass:

```
PASS  GET /api/catalog?resource=products          200 array(50)
PASS  GET /api/catalog?resource=stock (embeds)    200 array(117)
PASS  GET /api/sales?resource=invoices (embeds)   200 array(24)
PASS  GET /api/purchase?resource=grns (2 embeds)  200 array(7)
PASS  GET /api/accounting?resource=financials     200 object
PASS  GET /api/system?resource=dashboard          200 object
PASS  GET /api/system?resource=reports            200 object
PASS  POST /api/sales?resource=quotation          201 object
PASS  POST /api/sales?resource=sales_order        201 object
PASS  POST /api/sales?resource=invoice            201 object
PASS  POST /api/catalog?resource=transfer         201 object
… 20/20 checks passed on MongoDB.
```

The script accepts an existing instance too: `MONGO_URI=mongodb://127.0.0.1:27017 node scripts/verify-mongo.mjs`
(add `npm i -D mongodb-memory-server` if you want it to boot its own).

### Notes

* **Authentication** — with MongoDB there is no GoTrue, so `api/_lib.js` verifies the bearer token
  locally (HS256 when `AUTH_JWT_SECRET` is set, otherwise decode-only). Point it at your identity
  provider's secret, or keep GoTrue and have it issue tokens as before.
* **Indexes** — the restore script creates the unique business keys (SKU, codes, invoice numbers …);
  the adapter maps the `id` column onto `_id`, so foreign keys stay valid.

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
