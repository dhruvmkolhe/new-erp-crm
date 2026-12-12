/* ============================================================================
 * Vertex ERP — MongoDB migration backup exporter
 *
 * Dumps every Postgres table into MongoDB-ready documents (one collection per
 * table), preserving primary keys as `_id`, and emits:
 *   backup/mongo/<table>.json      array form   (mongorestore --jsonArray)
 *   backup/mongo/<table>.ndjson    one doc/line (mongorestore --file)
 *   backup/mongo/manifest.json     counts, column types, checksums
 *
 * Usage:  node scripts/export-mongo-backup.mjs [outputDir]
 * ==========================================================================*/
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  fs
    .readFileSync('.env', 'utf8')
    .split('\n')
    .filter((l) => l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')];
    }),
);

const db = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  { auth: { persistSession: false } },
);

const OUT = path.resolve(process.argv[2] || 'backup/mongo');
const PAGE = 1000;

/* ------------------------------------------- source schema (from schema.sql) */
const SCHEMA_SQL = fs.existsSync('schema/schema.sql') ? fs.readFileSync('schema/schema.sql', 'utf8') : '';

const TABLES = [
  'company_settings', 'licenses', 'app_users', 'warehouses', 'products', 'stock_levels',
  'stock_moves', 'customers', 'vendors', 'leads', 'quotations', 'quotation_items',
  'sales_orders', 'sales_order_items', 'invoices', 'invoice_items', 'purchase_orders',
  'po_items', 'grns', 'grn_items', 'vendor_bills', 'accounts', 'journal_entries',
  'journal_lines', 'employees', 'attendance', 'leave_requests', 'payroll_slips',
  'boms', 'bom_items', 'work_orders', 'audit_log',
];

function parseSchema(sql) {
  const map = {};
  const re = /create table if not exists (\w+)\s*\(([\s\S]*?)\);/gi;
  let m;
  while ((m = re.exec(sql))) {
    const table = m[1];
    const cols = {};
    m[2]
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
      .forEach((col) => {
        const name = col.split(/\s+/)[0].replace(/,$/, '');
        const type = (col.match(/\b(serial|bigint|integer|int|numeric|decimal|real|double precision|text|varchar\(\d+\)|boolean|date|timestamptz|timestamp|jsonb|uuid)\b/i) || [])[1];
        const ref = (col.match(/references (\w+)\((\w+)\)/i) || [])[1];
        if (name) cols[name] = { type: (type || 'text').toLowerCase(), references: ref || null };
      });
    map[table] = cols;
  }
  return map;
}

const SCHEMA = parseSchema(SCHEMA_SQL);

/* ------------------------------------------------------------- conversion */
const NUMERIC = new Set(['numeric', 'decimal', 'real', 'double precision', 'money']);
const INTEGER = new Set(['serial', 'bigint', 'integer', 'int', 'smallint']);
const DATE_TYPES = new Set(['date', 'timestamptz', 'timestamp']);
const BOOL = new Set(['boolean', 'bool']);

function coerce(value, column) {
  if (value === null || value === undefined) return null;
  const type = column?.type;
  if (NUMERIC.has(type)) {
    const n = Number(value);
    return Number.isFinite(n) ? n : value;
  }
  if (INTEGER.has(type)) {
    const n = Number(value);
    return Number.isFinite(n) ? n : value;
  }
  if (BOOL.has(type)) return value === true || value === 'true';
  if (DATE_TYPES.has(type)) return String(value);
  return value;
}

function convertRow(row, columns) {
  const doc = { _id: row.id };
  Object.entries(row).forEach(([key, value]) => {
    if (key === 'id') return;
    doc[key] = coerce(value, columns?.[key]);
  });
  return doc;
}

async function fetchAll(table) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from(table).select('*').range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const manifest = {
    product: 'Vertex ERP',
    source: 'PostgreSQL (Supabase)',
    target: 'MongoDB',
    generated_at: new Date().toISOString(),
    source_url: env.NEXT_PUBLIC_SUPABASE_URL,
    id_strategy: '_id = original Postgres primary key (numeric)',
    date_strategy: 'timestamptz/date kept as ISO-8601 strings on export; converted to BSON Date on restore',
    numeric_strategy: 'numeric/integer columns converted to BSON Double/Int32 on restore',
    collections: {},
  };

  let total = 0;
  for (const table of TABLES) {
    const rows = await fetchAll(table);
    const columns = SCHEMA[table] || null;
    const docs = rows.map((row) => convertRow(row, columns));

    const jsonPath = path.join(OUT, `${table}.json`);
    const ndjsonPath = path.join(OUT, `${table}.ndjson`);
    fs.writeFileSync(jsonPath, JSON.stringify(docs, null, 2));
    fs.writeFileSync(ndjsonPath, docs.map((d) => JSON.stringify(d)).join('\n') + '\n');

    manifest.collections[table] = {
      documents: docs.length,
      array_file: path.basename(jsonPath),
      ndjson_file: path.basename(ndjsonPath),
      sha256_json: sha256(jsonPath),
      columns: columns
        ? Object.entries(columns).map(([name, c]) => ({
            name,
            postgres_type: c.type,
            references: c.references ? `${c.references}.id` : null,
          }))
        : null,
    };
    total += docs.length;
    process.stdout.write(`  ${table.padEnd(20)} ${String(docs.length).padStart(5)} docs\n`);
  }

  manifest.total_documents = total;
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log(`\nBackup written to ${OUT}`);
  console.log(`  ${TABLES.length} collections · ${total} documents`);
  console.log('  manifest.json holds per-collection counts, Postgres types and checksums.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
