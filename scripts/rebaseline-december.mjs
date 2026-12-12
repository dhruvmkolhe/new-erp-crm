/* ============================================================================
 * Vertex ERP — Re-baseline all dataset dates to start from December 01, 2026
 * (spanning 2026-12-01 through 2026-12-10).
 *
 * Updates BOTH the live MongoDB `vertex_erp` database AND `backup/mongo/`
 * (JSON, NDJSON, combined backup, and manifest.json checksums/counts).
 * ==========================================================================*/
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MongoClient } from 'mongodb';
import { TYPES } from '../api/_schema.js';

const URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017';
const DB_NAME = process.env.MONGO_DB || 'vertex_erp';
const BACKUP_DIR = path.resolve('backup/mongo');

function pad(n) {
  return String(n).padStart(2, '0');
}

function clampDay(day, min = 1, max = 10) {
  return Math.max(min, Math.min(max, day));
}

function spreadDay(index, total, min = 1, max = 10) {
  if (total <= 1) return min;
  const span = max - min + 1;
  return min + Math.min(span - 1, Math.floor((index * span) / total));
}

function decDateStr(day) {
  const d = clampDay(day, 1, 31);
  return `2026-12-${pad(d)}`;
}

function addDaysStr(dateStr, days) {
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function decIso(day, hour = 9, minute = 30, second = 0) {
  const d = clampDay(day, 1, 10);
  // Convert IST local timestamp into UTC and cap at 2026-12-09T18:35:00Z (2026-12-10 00:05 IST)
  const dt = new Date(Date.UTC(2026, 11, d, hour % 24, minute % 60, second % 60) - 5.5 * 3600 * 1000);
  const maxNow = new Date('2026-12-09T18:35:00.000Z');
  return (dt > maxNow ? maxNow : dt).toISOString();
}

function toBson(doc, types) {
  const out = {};
  for (const [key, value] of Object.entries(doc)) {
    const type = types?.[key];
    if (value === null || value === undefined) {
      out[key] = null;
      continue;
    }
    if (type === 'timestamptz' || type === 'timestamp') {
      const d = new Date(value);
      out[key] = Number.isNaN(d.getTime()) ? value : d;
      continue;
    }
    if (type === 'date') {
      const d = new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`);
      out[key] = Number.isNaN(d.getTime()) ? value : d;
      continue;
    }
    if (type === 'numeric' || type === 'decimal') {
      const n = Number(value);
      out[key] = Number.isFinite(n) ? n : value;
      continue;
    }
    out[key] = value;
  }
  return out;
}

function serializeForBackup(doc, types) {
  const out = {};
  for (const [key, value] of Object.entries(doc)) {
    const type = types?.[key];
    if (value instanceof Date) {
      out[key] = type === 'date' ? value.toISOString().slice(0, 10) : value.toISOString();
    } else {
      out[key] = value;
    }
  }
  return out;
}

async function main() {
  const client = new MongoClient(URI);
  await client.connect();
  const db = client.db(DB_NAME);

  const manifestPath = path.join(BACKUP_DIR, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const data = {};
  for (const col of Object.keys(manifest.collections)) {
    const docs = await db.collection(col).find({}).sort({ _id: 1 }).toArray();
    data[col] = docs.map((d) => serializeForBackup(d, TYPES[col]));
  }

  /* 1. Setup & master data: Dec 01, 2026 */
  for (const row of data.company_settings) {
    row.created_at = decIso(1, 4, 30, 0);
    row.updated_at = decIso(10, 10, 0, 0);
  }
  for (const row of data.licenses) {
    row.issued_at = decIso(1, 4, 30, 0);
    row.installed_at = decIso(1, 4, 35, 0);
  }
  for (const col of ['app_users', 'warehouses', 'products', 'customers', 'vendors', 'accounts', 'boms']) {
    data[col].forEach((row, i) => {
      row.created_at = decIso(1, 5 + Math.floor(i / 20), (i * 3) % 60, 0);
    });
  }
  data.stock_levels.forEach((row, i) => {
    const day = spreadDay(i, data.stock_levels.length, 1, 10);
    row.updated_at = decIso(day, 11, (i * 7) % 60, 0);
  });

  /* 2. Employees & HR */
  data.employees.forEach((row, i) => {
    const joinDay = spreadDay(i, data.employees.length, 1, 5);
    row.date_joined = decDateStr(joinDay);
    row.created_at = decIso(joinDay, 6, (i * 5) % 60, 0);
  });

  // Attendance: keep 2026-12-01..2026-12-10
  data.attendance = data.attendance
    .filter((row) => String(row.work_date).slice(0, 10) >= '2026-12-01')
    .map((row) => ({ ...row, work_date: String(row.work_date).slice(0, 10) }));
  if (!data.attendance.some((r) => r.work_date === '2026-12-10')) {
    let nextAttId = Math.max(0, ...data.attendance.map((r) => Number(r._id) || 0)) + 1;
    const dec09Rows = data.attendance.filter((r) => r.work_date === '2026-12-09');
    for (const r of dec09Rows) {
      data.attendance.push({ ...r, _id: nextAttId++, work_date: '2026-12-10' });
    }
  }

  // Leave requests: Dec 01..Dec 10
  data.leave_requests.forEach((row, i) => {
    const appliedDay = spreadDay(i, data.leave_requests.length, 1, 8);
    const startDay = clampDay(appliedDay + 1, 2, 10);
    const days = Math.max(1, Number(row.days || 1));
    row.applied_on = decDateStr(appliedDay);
    row.start_date = decDateStr(startDay);
    row.end_date = addDaysStr(row.start_date, days - 1);
  });

  // Payroll slips: keep one payroll run for 2026-12
  data.payroll_slips = data.payroll_slips
    .filter((row) => row.period === '2026-12' || row.period === '2026-11')
    .map((row, i) => ({
      ...row,
      period: '2026-12',
      paid_on: '2026-12-10',
      created_at: decIso(10, 8, i % 60, 0),
    }));

  /* 3. CRM & Sales: leads -> quotations -> sales_orders -> invoices */
  data.leads.forEach((row, i) => {
    const day = spreadDay(i, data.leads.length, 1, 10);
    row.created_at = decIso(day, 9 + (i % 8), (i * 11) % 60, 0);
  });

  const quoteById = new Map();
  const sortedQuotes = [...data.quotations].sort((a, b) => String(a.quote_no).localeCompare(String(b.quote_no)));
  sortedQuotes.forEach((row, i) => {
    const day = spreadDay(i, sortedQuotes.length, 1, 8);
    row.issue_date = decDateStr(day);
    row.valid_until = addDaysStr(row.issue_date, 15 + (i % 10));
    row.created_at = decIso(day, 9 + (i % 6), (i * 7) % 60, 0);
    quoteById.set(row._id, { day, row });
  });

  const orderById = new Map();
  const sortedOrders = [...data.sales_orders].sort((a, b) => String(a.order_no).localeCompare(String(b.order_no)));
  sortedOrders.forEach((row, i) => {
    const linkedQuote = row.quotation_id ? quoteById.get(row.quotation_id) : null;
    let day = spreadDay(i, sortedOrders.length, 1, 9);
    if (linkedQuote && day < linkedQuote.day) day = linkedQuote.day;
    row.order_date = decDateStr(day);
    row.delivery_date = addDaysStr(row.order_date, 4 + (i % 8));
    row.created_at = decIso(day, 10 + (i % 6), (i * 9) % 60, 0);
    orderById.set(row._id, { day, row });
  });

  const invoiceByNo = new Map();
  const sortedInvoices = [...data.invoices].sort((a, b) => String(a.invoice_no).localeCompare(String(b.invoice_no)));
  const regularInvoices = sortedInvoices.filter((r) => r.status !== 'overdue');
  const regularInvDay = new Map(regularInvoices.map((r, idx) => [r._id, spreadDay(idx, regularInvoices.length, 1, 10)]));
  sortedInvoices.forEach((row, i) => {
    const linkedOrder = row.sales_order_id ? orderById.get(row.sales_order_id) : null;
    let day;
    if (row.status === 'overdue') {
      day = clampDay(1 + (i % 3), 1, 3);
      if (linkedOrder && linkedOrder.day > day) {
        linkedOrder.day = day;
        linkedOrder.row.order_date = decDateStr(day);
        linkedOrder.row.created_at = decIso(day, 9, 15, 0);
        if (linkedOrder.row.quotation_id && quoteById.has(linkedOrder.row.quotation_id)) {
          const q = quoteById.get(linkedOrder.row.quotation_id);
          if (q.day > day) {
            q.day = day;
            q.row.issue_date = decDateStr(day);
            q.row.created_at = decIso(day, 8, 30, 0);
          }
        }
      }
      row.invoice_date = decDateStr(day);
      row.due_date = addDaysStr(row.invoice_date, 3 + (i % 2));
    } else {
      day = regularInvDay.get(row._id) ?? 1;
      if (linkedOrder && linkedOrder.day > day) {
        linkedOrder.day = day;
        linkedOrder.row.order_date = decDateStr(day);
        linkedOrder.row.created_at = decIso(day, 9, 15, 0);
      }
      row.invoice_date = decDateStr(day);
      row.due_date = addDaysStr(row.invoice_date, 14 + (i % 15));
    }
    row.created_at = decIso(day, 11 + (i % 6), (i * 5) % 60, 0);
    invoiceByNo.set(row.invoice_no, { day, row });
  });

  /* 4. Purchasing: purchase_orders -> grns / vendor_bills */
  const poById = new Map();
  const sortedPOs = [...data.purchase_orders].sort((a, b) => String(a.po_no).localeCompare(String(b.po_no)));
  sortedPOs.forEach((row, i) => {
    const day = spreadDay(i, sortedPOs.length, 1, 8);
    row.order_date = decDateStr(day);
    row.expected_date = addDaysStr(row.order_date, 5 + (i % 8));
    row.created_at = decIso(day, 8 + (i % 6), (i * 7) % 60, 0);
    poById.set(row._id, { day, row });
  });

  const billByNo = new Map();
  const sortedBills = [...data.vendor_bills].sort((a, b) => String(a.bill_no).localeCompare(String(b.bill_no)));
  const regularBills = sortedBills.filter((r) => r.status !== 'overdue');
  const regularBillDay = new Map(regularBills.map((r, idx) => [r._id, spreadDay(idx, regularBills.length, 1, 10)]));
  sortedBills.forEach((row, i) => {
    const linkedPo = row.po_id ? poById.get(row.po_id) : null;
    let day;
    if (row.status === 'overdue') {
      day = clampDay(1 + (i % 3), 1, 3);
      if (linkedPo && linkedPo.day > day) {
        linkedPo.day = day;
        linkedPo.row.order_date = decDateStr(day);
        linkedPo.row.created_at = decIso(day, 8, 15, 0);
      }
      row.bill_date = decDateStr(day);
      row.due_date = addDaysStr(row.bill_date, 3 + (i % 2));
    } else {
      day = regularBillDay.get(row._id) ?? 1;
      if (linkedPo && linkedPo.day > day) {
        linkedPo.day = day;
        linkedPo.row.order_date = decDateStr(day);
        linkedPo.row.created_at = decIso(day, 8, 15, 0);
      }
      row.bill_date = decDateStr(day);
      row.due_date = addDaysStr(row.bill_date, 15 + (i % 15));
    }
    row.created_at = decIso(day, 12 + (i % 6), (i * 5) % 60, 0);
    billByNo.set(row.bill_no, { day, row });
  });

  const grnDayById = new Map();
  const sortedGrns = [...data.grns].sort((a, b) => String(a.grn_no).localeCompare(String(b.grn_no)));
  sortedGrns.forEach((row, i) => {
    const linkedPo = row.po_id ? poById.get(row.po_id) : null;
    let day = spreadDay(i, sortedGrns.length, 2, 10);
    if (linkedPo && day < linkedPo.day) day = linkedPo.day;
    row.receipt_date = decDateStr(day);
    row.created_at = decIso(day, 14 + (i % 4), (i * 11) % 60, 0);
    grnDayById.set(row._id, day);
  });

  data.grn_items.forEach((row, i) => {
    const recDay = grnDayById.get(row.grn_id) || 5;
    const mfgDay = clampDay(1 + (i % recDay), 1, recDay);
    row.mfg_date = decDateStr(mfgDay);
    row.expiry_date = `2027-${pad(6 + (i % 7))}-${pad(10 + (i % 18))}`;
  });

  /* 5. Stock moves */
  data.stock_moves.forEach((row, i) => {
    const day = spreadDay(i, data.stock_moves.length, 1, 10);
    row.created_at = decIso(day, 9 + (i % 9), (i * 3) % 60, 0);
  });

  /* 6. Accounting: journal_entries */
  data.journal_entries.forEach((row, i) => {
    const ref = String(row.reference || '');
    let day = spreadDay(i, data.journal_entries.length, 1, 10);
    if (invoiceByNo.has(ref)) day = invoiceByNo.get(ref).day;
    else if (billByNo.has(ref)) day = billByNo.get(ref).day;
    else if (ref === 'PAYROLL-2026-12') day = 10;
    else if (ref === 'DEP-2026-12') day = 5;
    else if (ref === 'RENT-2026-12') day = 2;
    else if (ref === 'INT-2026-Q4') day = 4;
    else if (ref === 'DRAFT-RECLASS') day = 8;

    row.entry_date = decDateStr(day);
    row.created_at = decIso(day, 15 + (i % 4), (i * 7) % 60, 0);
    row.posted_at = row.status === 'posted' ? decIso(day, 16 + (i % 4), (i * 7) % 60, 0) : null;
  });

  /* 7. Manufacturing: work_orders */
  data.work_orders.forEach((row, i) => {
    const startDay = spreadDay(i, data.work_orders.length, 1, 8);
    row.planned_start = decDateStr(startDay);
    row.planned_end = addDaysStr(row.planned_start, 4 + (i % 8));
    row.created_at = decIso(startDay, 8, (i * 13) % 60, 0);
    if (row.actual_start) row.actual_start = decIso(startDay, 9, (i * 13) % 60, 0);
    if (row.actual_end) row.actual_end = decIso(clampDay(startDay + 2, 1, 10), 17, 0, 0);
  });

  /* 8. Audit log */
  data.audit_log.forEach((row, i) => {
    const day = spreadDay(i, data.audit_log.length, 1, 10);
    row.created_at = decIso(day, 8 + (i % 11), (i * 7) % 60, 0);
    if (row.details && typeof row.details === 'object' && row.details.note) {
      row.details = {
        ...row.details,
        note: 'Activity recorded since system launch on December 01, 2026.',
      };
    }
  });

  /* Write updated collections to MongoDB + backup/mongo */
  let totalDocs = 0;
  const combined = {};

  for (const [col, meta] of Object.entries(manifest.collections)) {
    const docs = data[col] || [];
    const types = TYPES[col] || {};

    // Replace collection in MongoDB
    await db.collection(col).deleteMany({});
    if (docs.length) {
      await db.collection(col).insertMany(docs.map((d) => toBson(d, types)), { ordered: false });
    }

    // Update backup files
    const jsonText = JSON.stringify(docs, null, 2);
    const ndjsonText = docs.map((d) => JSON.stringify(d)).join('\n') + (docs.length ? '\n' : '');
    fs.writeFileSync(path.join(BACKUP_DIR, meta.array_file), jsonText, 'utf8');
    fs.writeFileSync(path.join(BACKUP_DIR, meta.ndjson_file), ndjsonText, 'utf8');

    meta.count = docs.length;
    meta.sha256_json = crypto.createHash('sha256').update(jsonText).digest('hex');
    meta.sha256_ndjson = crypto.createHash('sha256').update(ndjsonText).digest('hex');
    combined[col] = docs;
    totalDocs += docs.length;
    console.log(`  ${col.padEnd(20)} ${String(docs.length).padStart(4)} docs updated`);
  }

  manifest.generated_at = new Date().toISOString();
  manifest.total_documents = totalDocs;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  fs.writeFileSync(
    path.join(BACKUP_DIR, 'vertex-erp-mongodb-backup.json'),
    JSON.stringify(combined, null, 2),
    'utf8',
  );

  console.log(`\nRe-baseline complete — ${totalDocs} documents updated across ${Object.keys(manifest.collections).length} collections (starting 2026-12-01).`);
  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
