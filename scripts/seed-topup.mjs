/* Vertex ERP — adds recent-period activity so the dashboard trend is fully populated. */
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

const now = new Date();
const YEAR = now.getFullYear();
const MONTH = now.getMonth() + 1;
const monthDate = (monthsBack, day) => {
  const d = new Date(now.getFullYear(), now.getMonth() - monthsBack, day);
  return d.toISOString().slice(0, 10);
};

async function insert(table, rows) {
  const { data, error } = await db.from(table).insert(rows).select();
  if (error) {
    console.error(table, error.message);
    process.exit(1);
  }
  return data;
}

const { data: accounts } = await db.from('accounts').select('*');
const acc = Object.fromEntries(accounts.map((a) => [a.code, a.id]));
const { data: products } = await db.from('products').select('*');
const { data: customers } = await db.from('customers').select('*');
const { data: vendors } = await db.from('vendors').select('*');

let journalCounter = (await db.from('journal_entries').select('id')).data.length;

async function journal(entryDate, description, reference, lines, source) {
  journalCounter += 1;
  const [entry] = await insert('journal_entries', [
    {
      journal_no: `JE-${YEAR}-${String(journalCounter).padStart(5, '0')}`,
      entry_date: entryDate,
      description,
      reference,
      status: 'posted',
      source,
      created_by: 'accountant@vertexerp.com',
      created_at: new Date().toISOString(),
      posted_at: new Date().toISOString(),
    },
  ]);
  for (const line of lines) {
    await insert('journal_lines', [{ journal_id: entry.id, ...line }]);
  }
}

/* ---------------------------------------------------------- invoices */
const invoicePlan = [
  { monthsBack: 0, day: 3, customer: 2, items: 3 },
  { monthsBack: 0, day: 6, customer: 5, items: 2 },
  { monthsBack: 0, day: 7, customer: 8, items: 3 },
  { monthsBack: 1, day: 12, customer: 11, items: 3 },
  { monthsBack: 2, day: 18, customer: 14, items: 2 },
  { monthsBack: 3, day: 9, customer: 17, items: 3 },
  { monthsBack: 4, day: 14, customer: 3, items: 2 },
  { monthsBack: 5, day: 21, customer: 6, items: 3 },
  { monthsBack: 6, day: 11, customer: 9, items: 2 },
  { monthsBack: 7, day: 19, customer: 12, items: 3 },
];

const { data: existingInvoices } = await db.from('invoices').select('id');
let invoiceNo = existingInvoices.length;

for (const plan of invoicePlan) {
  const customer = customers[plan.customer % customers.length];
  const lines = [];
  for (let i = 0; i < plan.items; i += 1) {
    const product = products[(plan.customer * 7 + i * 13 + plan.monthsBack) % products.length];
    const qty = 8 + ((plan.customer + i * 5) % 45);
    const rate = Number(product.price);
    lines.push({
      product_id: product.id,
      description: product.name,
      qty,
      rate,
      tax_rate: Number(product.tax_rate),
      amount: Number((qty * rate).toFixed(2)),
    });
  }
  const subtotal = lines.reduce((a, l) => a + l.amount, 0);
  const tax = lines.reduce((a, l) => a + (l.amount * l.tax_rate) / 100, 0);
  const total = subtotal + tax;
  invoiceNo += 1;
  const invoiceDate = monthDate(plan.monthsBack, plan.day);
  const status = plan.monthsBack === 0 ? 'sent' : 'paid';
  const paid = status === 'paid' ? total : 0;
  const [invoice] = await insert('invoices', [
    {
      invoice_no: `INV-${YEAR}-${String(invoiceNo).padStart(5, '0')}`,
      customer_id: customer.id,
      sales_order_id: null,
      invoice_date: invoiceDate,
      due_date: monthDate(Math.max(0, plan.monthsBack - 1), plan.day),
      status,
      subtotal: Number(subtotal.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      total: Number(total.toFixed(2)),
      paid,
      method: 'bank_transfer',
      currency: 'INR',
      notes: '',
      created_at: new Date().toISOString(),
    },
  ]);
  for (const line of lines) await insert('invoice_items', [{ invoice_id: invoice.id, ...line }]);
  await journal(
    invoiceDate,
    `Customer invoice ${invoice.invoice_no}`,
    invoice.invoice_no,
    [
      { account_id: acc['1100'], debit: Number(total.toFixed(2)), credit: 0, description: 'Receivable' },
      { account_id: acc['4000'], debit: 0, credit: Number(subtotal.toFixed(2)), description: 'Revenue' },
      { account_id: acc['2200'], debit: 0, credit: Number(tax.toFixed(2)), description: 'Output tax' },
    ],
    'invoice',
  );
  if (paid > 0) {
    await journal(
      invoiceDate,
      `Payment against ${invoice.invoice_no}`,
      invoice.invoice_no,
      [
        { account_id: acc['1000'], debit: Number(paid.toFixed(2)), credit: 0, description: 'Bank receipt' },
        { account_id: acc['1100'], debit: 0, credit: Number(paid.toFixed(2)), description: 'Settlement' },
      ],
      'payment',
    );
  }
}

/* ------------------------------------------------------------- bills */
const billPlan = [
  { monthsBack: 0, day: 2, vendor: 1, items: 3 },
  { monthsBack: 0, day: 6, vendor: 4, items: 2 },
  { monthsBack: 1, day: 15, vendor: 6, items: 3 },
  { monthsBack: 2, day: 8, vendor: 8, items: 2 },
  { monthsBack: 3, day: 17, vendor: 2, items: 3 },
  { monthsBack: 4, day: 5, vendor: 9, items: 2 },
  { monthsBack: 5, day: 11, vendor: 3, items: 3 },
  { monthsBack: 6, day: 19, vendor: 5, items: 2 },
  { monthsBack: 7, day: 8, vendor: 7, items: 3 },
];

const { data: existingBills } = await db.from('vendor_bills').select('id');
let billNo = existingBills.length;

for (const plan of billPlan) {
  const vendor = vendors[plan.vendor % vendors.length];
  const lines = [];
  for (let i = 0; i < plan.items; i += 1) {
    const product = products[(plan.vendor * 11 + i * 17 + plan.monthsBack) % products.length];
    const qty = 25 + ((plan.vendor + i * 9) % 120);
    const rate = Number((Number(product.cost) * 0.98).toFixed(2));
    lines.push({
      product_id: product.id,
      qty,
      rate,
      tax_rate: Number(product.tax_rate),
      amount: Number((qty * rate).toFixed(2)),
    });
  }
  const subtotal = lines.reduce((a, l) => a + l.amount, 0);
  const tax = lines.reduce((a, l) => a + (l.amount * l.tax_rate) / 100, 0);
  const total = subtotal + tax;
  billNo += 1;
  const billDate = monthDate(plan.monthsBack, plan.day);
  const status = plan.monthsBack === 0 ? 'received' : 'paid';
  const paid = status === 'paid' ? total : 0;
  const [bill] = await insert('vendor_bills', [
    {
      bill_no: `BILL-${YEAR}-${String(billNo).padStart(5, '0')}`,
      vendor_id: vendor.id,
      po_id: null,
      bill_date: billDate,
      due_date: monthDate(Math.max(0, plan.monthsBack - 1), plan.day),
      status,
      subtotal: Number(subtotal.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      total: Number(total.toFixed(2)),
      paid,
      category: ['Inventory', 'Services', 'Logistics', 'Utilities'][plan.monthsBack % 4],
      notes: '',
      created_at: new Date().toISOString(),
    },
  ]);
  await journal(
    billDate,
    `Vendor bill ${bill.bill_no}`,
    bill.bill_no,
    [
      { account_id: acc['5000'], debit: Number(subtotal.toFixed(2)), credit: 0, description: 'Cost of goods sold' },
      { account_id: acc['2200'], debit: Number(tax.toFixed(2)), credit: 0, description: 'Input tax' },
      { account_id: acc['2000'], debit: 0, credit: Number(total.toFixed(2)), description: 'Vendor payable' },
    ],
    'bill',
  );
  if (paid > 0) {
    await journal(
      billDate,
      `Payment to vendor for ${bill.bill_no}`,
      bill.bill_no,
      [
        { account_id: acc['2000'], debit: Number(paid.toFixed(2)), credit: 0, description: 'Settlement' },
        { account_id: acc['1000'], debit: 0, credit: Number(paid.toFixed(2)), description: 'Bank outflow' },
      ],
      'bill_payment',
    );
  }
}

console.log('Top-up complete: invoices + bills + journals added for the last 8 months.');
