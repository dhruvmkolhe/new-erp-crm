/* Vertex ERP — Indian localisation: INR base currency, lakh/crore pricing, GST state codes. */
import fs from 'node:fs';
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

const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
  auth: { persistSession: false },
});

const FACTOR = 83; // ₹ per unit — restates the demo ledger into a realistic Indian rupee scale
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

async function scale(table, columns, where = {}) {
  const { data: rows, error } = await db.from(table).select('*');
  if (error) throw error;
  let updated = 0;
  for (const row of rows) {
    if (where.id && row.id !== where.id) continue;
    const patch = {};
    columns.forEach((c) => {
      const value = Number(row[c]);
      if (Number.isFinite(value) && value !== 0) patch[c] = round2(value * FACTOR);
    });
    if (!Object.keys(patch).length) continue;
    const { error: updErr } = await db.from(table).update(patch).eq('id', row.id);
    if (updErr) throw updErr;
    updated += 1;
  }
  console.log(`  ${table}: ${updated} rows restated`);
}

console.log('Restating the demo ledger into Indian rupees…');
await scale('products', ['price', 'cost']);
await scale('stock_moves', ['unit_cost']);
await scale('invoice_items', ['rate', 'amount']);
await scale('invoices', ['subtotal', 'tax', 'total', 'paid']);
await scale('quotation_items', ['rate', 'amount']);
await scale('quotations', ['subtotal', 'tax', 'total']);
await scale('sales_order_items', ['rate', 'amount']);
await scale('sales_orders', ['subtotal', 'tax', 'total']);
await scale('po_items', ['rate', 'amount']);
await scale('purchase_orders', ['subtotal', 'tax', 'total']);
await scale('grn_items', ['rate']);
await scale('vendor_bills', ['subtotal', 'tax', 'total', 'paid']);
await scale('journal_lines', ['debit', 'credit']);

console.log('Setting INR base currency and Telangana GSTIN…');
await db
  .from('company_settings')
  .update({
    currency: 'INR',
    currency_symbol: '₹',
    tax_id: '36ABCDE1234F1Z5',
    country: 'India',
    city: 'Hyderabad',
    state: 'Telangana',
  })
  .eq('id', 1);

console.log('Aligning customer GSTINs to their place of supply…');
const STATE_BY_CITY = {
  Chennai: '33',
  Bengaluru: '29',
  Hyderabad: '36',
  Mumbai: '27',
  Pune: '27',
  Nashik: '27',
  'Delhi NCR': '07',
  Ahmedabad: '24',
  Surat: '24',
  Bhubaneswar: '21',
  Coimbatore: '33',
};
const { data: customers } = await db.from('customers').select('*');
for (const c of customers) {
  const code = STATE_BY_CITY[c.city];
  if (!code) continue;
  const gstin = `${code}ABCDE${String(1000 + c.id).padStart(4, '0')}F1Z${c.id % 10}`;
  await db.from('customers').update({ tax_id: gstin, state: undefined }).eq('id', c.id);
}

console.log('Aligning vendor GSTINs…');
const { data: vendors } = await db.from('vendors').select('*');
for (const v of vendors) {
  const code = { Pune: '27', Chennai: '33', Ahmedabad: '24', Coimbatore: '33', Hyderabad: '36' }[v.city] ?? '27';
  await db.from('vendors').update({ tax_id: `${code}FGHIK${String(2000 + v.id).padStart(4, '0')}L1Z${v.id % 10}` }).eq('id', v.id);
}

console.log('Done.');
