# Vertex ERP

**Self-hosted, perpetual-licence Enterprise Resource Planning.**
One-time licence. No subscription, no per-seat billing, no recurring invoice.

Vertex ERP covers inventory & warehousing, sales & CRM, purchasing, double-entry accounting,
HR & payroll, manufacturing, reporting and administration — with role-based access control,
a full audit trail and an offline-validated licence key.

---

## Stack

| Layer | Technology |
| --- | --- |
| UI | React 19 + TypeScript + Vite, shadcn-style component system on Radix primitives |
| Styling | Tailwind CSS v4 with CSS-variable design tokens (light / dark / system) |
| Charts | Recharts (theme-aware — colours resolve from CSS variables) |
| Validation | Zod on every form, client and server side |
| Feedback | Sonner toasts, skeleton loaders, dialogs and data tables |
| Data | PostgreSQL (Supabase) through the Supabase JS client — no ORM, no raw SQL |
| API | Vercel serverless functions in `/api`, shared helpers in `/api/_lib.js` |
| Auth | Supabase email/password + Google sign-in, RBAC enforced server-side |

---

## Modules

| Module | What it does |
| --- | --- |
| **Dashboard** | KPI cards, revenue vs expense trend, customer concentration, low-stock alerts, live audit feed |
| **Inventory & Warehouse** | Multi-warehouse balances, stock movements, batch/serial traceability, stock transfers, FIFO and weighted-average valuation |
| **Sales & CRM** | Leads pipeline, quotations → sales orders → invoices, customer ledger with running balances |
| **Purchasing** | Vendors, purchase orders → goods receipt notes (GRN) → vendor bills, payment settlement |
| **Accounting** | Chart of accounts, double-entry journals with debit/credit validation, posting, auto P&L and balance sheet, trial balance, GST/tax handling |
| **HR & Payroll** | Employee records, attendance register, leave approvals, monthly salary slips |
| **Manufacturing** *(toggleable)* | Bills of materials with scrap allowance, work orders, production posting that consumes components and stocks output |
| **Reports** | 10 exportable reports (CSV, Excel, print-to-PDF) per module |
| **Settings** | Company profile, multi-currency, white-label accent colour, user roles, licence management, audit log |

---

## Roles & permissions

| Role | Scope |
| --- | --- |
| **Administrator** | Everything, including licence, users and audit trail |
| **Manager** | Inventory, sales, purchasing, manufacturing, reporting |
| **Accountant** | Ledger, journals, posting, statutory reports, audit read |
| **Warehouse Staff** | Stock control, goods receiving, batch/serial traceability |
| **Sales Representative** | Pipeline, quotations, orders, invoices |

Permissions are enforced on the server (`api/_lib.js` → `guard()`), so hiding a button is never the
only protection.

### Demo accounts (password `password123`)

`admin@vertexerp.com` · `manager@vertexerp.com` · `accountant@vertexerp.com` ·
`warehouse@vertexerp.com` · `sales@vertexerp.com`

---

## Perpetual licensing

* The licence key is a signed **JWT-style token** (`header.payload.signature`) with an
  **HMAC-SHA256** signature, issued offline.
* The payload carries `company`, `seats`, `exp: null` — **expiry is never** — plus an issue timestamp.
* Keys are stored **AES-256-GCM encrypted** in the `licenses` table with a per-instance salt.
* Signature verification is constant-time. A key that does not match is rejected.
* **With no valid licence the whole system locks to read-only mode**: every write is rejected with
  `LICENSE_REQUIRED` and the UI shows a persistent read-only banner.

Administrators can issue a licence for another company from **Settings → Licence** or
`/activate`, and can deactivate the current licence to prove the lock behaviour.

---

## White-labelling

Slate/zinc enterprise base with exactly one accent colour. Pick a preset (or a custom hex) in
**Settings → Appearance** — it drives buttons, charts, focus rings, active navigation and the
generated licence screen in both light and dark themes. Everything else resolves from CSS
variables, so **light, dark and system** modes all work on every page, modal, table, chart and toast.

---

## Running it

```bash
npm install
npm run dev          # local development
npm run build        # production build
```

Seed a fresh installation with realistic demo data (50 products, 20 customers, 10 vendors,
6 warehouses, 24 employees, invoices, bills, journals, payroll, BOMs and work orders):

```bash
node scripts/seed.mjs         # master data + ledger
node scripts/seed-topup.mjs   # recent-period activity for the trend charts
```

---

## On-premise deployment (Docker Compose)

```bash
docker compose up -d
# → http://localhost:8080
```

`docker-compose.yml` brings up the app container, **PostgreSQL 16**, PostgREST and GoTrue.
`schema/schema.sql` is applied automatically on first boot of the database, and
`server/index.mjs` serves the compiled SPA plus the `/api` routes from the same container —
no external services required, no licence server, no phone-home.

---

## Project layout

```
api/            Vercel serverless functions (one file per domain) + _lib.js shared helpers
src/components/ UI kit, layout shell, data table, document dialogs
src/pages/      One folder per module
src/contexts/   Theme, auth, licence and company-settings providers
src/lib/        API client, RBAC matrix, formatting and export helpers
scripts/        Demo-data seeders
schema/         PostgreSQL DDL for on-premise installs
```

---

## MongoDB: the ERP now runs on it too

The API layer is engine-agnostic — `api/_db.js` picks MongoDB when `MONGO_URI` is set, otherwise the
hosted Postgres. The MongoDB adapter (`api/_mongo.js`) speaks the same chainable query API the routes
already use, including relation joins (`select('*, customers(name,code)')`), so **no route or React
component changed**.

```bash
MONGO_URI="mongodb://127.0.0.1:27017" MONGO_DB=vertex_erp node scripts/mongo-restore.mjs --drop
MONGO_URI="mongodb://127.0.0.1:27017" node scripts/verify-mongo.mjs   # 20/20 checks on real MongoDB
```

`scripts/verify-mongo.mjs` boots MongoDB, imports the backup and drives the real route handlers
against it — reads, embeds, financials, reports, audits and the full write workflows.

## MongoDB migration backup

The complete Postgres dataset is exported in MongoDB-ready form under `backup/mongo/` and is also
served statically from the deployed app at `/backup/mongo/`:

* **32 collections · 1,342 documents** — one collection per table, `_id` = original Postgres primary key
* `<collection>.json` (array) and `<collection>.ndjson` (one doc per line) for `mongorestore`
* `vertex-erp-mongodb-backup.json` — single combined file for all collections
* `manifest.json` — per-collection counts, Postgres column types, FK references and SHA-256 checksums
* `MIGRATION.md` — type mapping, index list, the API-layer changes needed to run the ERP on MongoDB, and a verification checklist

Regenerate at any time (safe to run immediately before cut-over):

```bash
node scripts/export-mongo-backup.mjs              # writes backup/mongo/
npm i mongodb
MONGO_URI="mongodb://localhost:27017" MONGO_DB=vertex_erp node scripts/mongo-restore.mjs --drop
```
