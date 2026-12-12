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
  num,
} from './_lib.js';

const SETTINGS_FIELDS = [
  'company_name',
  'legal_name',
  'tax_id',
  'email',
  'phone',
  'address',
  'city',
  'country',
  'currency',
  'currency_symbol',
  'accent_color',
  'fiscal_year_start',
  'manufacturing_enabled',
  'inventory_method',
  'timezone',
];

const DEFAULT_SETTINGS = {
  company_name: 'Vertex Industries',
  legal_name: 'Vertex Industries Ltd',
  tax_id: 'GSTIN-29ABCDE1234F1Z5',
  email: 'accounts@vertexindustries.example',
  phone: '+91 80 4000 1200',
  address: 'Plot 14, Industrial Estate Phase II',
  city: 'Bengaluru',
  country: 'India',
  currency: 'USD',
  currency_symbol: '$',
  accent_color: '#2563eb',
  fiscal_year_start: '04-01',
  manufacturing_enabled: true,
  inventory_method: 'weighted_avg',
  timezone: 'Asia/Kolkata',
};

function dateKey(value) {
  if (!value) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

function monthKey(value) {
  return dateKey(value).slice(0, 7);
}

function formatLocalDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function lastMonths(count) {
  const out = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

function weekStartStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(y, m - 1, d);
  const offset = (dt.getDay() + 6) % 7; // Monday = 0
  dt.setDate(dt.getDate() - offset);
  return formatLocalDate(dt);
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortDayLabel(dateStr) {
  const [, m, d] = dateStr.split('-').map(Number);
  return `${SHORT_MONTHS[(m || 1) - 1]} ${String(d).padStart(2, '0')}`;
}

function buildTrendSeries(liveInvoices, liveBills, granularity, periodCount) {
  const now = new Date();

  // Single pass: bucket each row once. (Previously every period re-filtered
  // and re-reduced both arrays — O(periods × rows) — and weekly mode
  // re-parsed a Date per row per week.)
  let periods;
  let keyOf;
  let labelOf;
  if (granularity === 'yearly') {
    periods = [];
    for (let i = 4; i >= 0; i -= 1) periods.push(String(now.getFullYear() - i));
    keyOf = (d) => dateKey(d).slice(0, 4);
    labelOf = (p) => p;
  } else if (granularity === 'weekly') {
    const count = Math.min(Math.max(Number(periodCount) || 8, 1), 24);
    const currentWeekStart = weekStartStr(formatLocalDate(now));
    const [cy, cm, cd] = currentWeekStart.split('-').map(Number);
    periods = [];
    for (let i = count - 1; i >= 0; i -= 1) {
      periods.push(formatLocalDate(new Date(cy, cm - 1, cd - i * 7)));
    }
    keyOf = (d) => weekStartStr(dateKey(d));
    labelOf = (p) => `Wk ${shortDayLabel(p)}`;
  } else if (granularity === 'daily') {
    const count = periodCount >= 12 ? 30 : 10;
    periods = [];
    for (let i = count - 1; i >= 0; i -= 1) {
      periods.push(formatLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
    }
    keyOf = (d) => dateKey(d);
    labelOf = (p) => shortDayLabel(p);
  } else {
    periods = lastMonths(periodCount);
    keyOf = (d) => monthKey(d);
    labelOf = (p) => p;
  }

  const buckets = new Map(periods.map((p) => [p, { revenue: 0, expense: 0 }]));
  for (const inv of liveInvoices) {
    const b = buckets.get(keyOf(inv.invoice_date));
    if (b) b.revenue += num(inv.total);
  }
  for (const bill of liveBills) {
    const b = buckets.get(keyOf(bill.bill_date));
    if (b) b.expense += num(bill.total);
  }
  return periods.map((p) => {
    const b = buckets.get(p);
    return {
      month: labelOf(p),
      revenue: Number(b.revenue.toFixed(2)),
      expense: Number(b.expense.toFixed(2)),
    };
  });
}

async function loadDashboard(monthCount = 8, granularity = 'monthly') {
  const [invoices, bills, products, levels, customers, orders, slips, employees, invoiceItems] = await Promise.all([
    list('invoices'),
    list('vendor_bills'),
    list('products'),
    list('stock_levels'),
    list('customers'),
    list('sales_orders'),
    list('payroll_slips'),
    list('employees'),
    list('invoice_items'),
  ]);

  const months = lastMonths(8);
  const nowMonth = months[months.length - 1];
  const prevMonth = months[months.length - 2];

  const valid = (rows) => rows.filter((r) => r.status !== 'cancelled' && r.status !== 'void');
  const liveInvoices = valid(invoices);
  const liveBills = valid(bills);

  const monthBuckets = new Map(months.map((m) => [m, { month: m, revenue: 0, expense: 0 }]));
  for (const i of liveInvoices) {
    const b = monthBuckets.get(monthKey(i.invoice_date));
    if (b) b.revenue += num(i.total);
  }
  for (const b of liveBills) {
    const bucket = monthBuckets.get(monthKey(b.bill_date));
    if (bucket) bucket.expense += num(b.total);
  }
  const revenueByMonth = [...monthBuckets.values()].map((b) => ({
    month: b.month,
    revenue: Number(b.revenue.toFixed(2)),
    expense: Number(b.expense.toFixed(2)),
  }));

  const trendSeries = buildTrendSeries(liveInvoices, liveBills, granularity, monthCount);

  const byMonth = new Map(revenueByMonth.map((m) => [m.month, m]));
  const revenueMonth = byMonth.get(nowMonth)?.revenue ?? 0;
  const revenuePrev = byMonth.get(prevMonth)?.revenue ?? 0;
  const expenseMonth = byMonth.get(nowMonth)?.expense ?? 0;

  const stockByProduct = {};
  levels.forEach((l) => {
    stockByProduct[l.product_id] = (stockByProduct[l.product_id] || 0) + num(l.quantity);
  });
  const productMap = Object.fromEntries(products.map((p) => [p.id, p]));

  const inventoryValue = levels.reduce((acc, l) => acc + num(l.quantity) * num(productMap[l.product_id]?.cost), 0);
  const invoiceMap = Object.fromEntries(invoices.map((i) => [i.id, i]));
  const cogs = invoiceItems.reduce((acc, item) => {
    const invoice = invoiceMap[item.invoice_id];
    if (!invoice || monthKey(invoice.invoice_date) !== nowMonth) return acc;
    const product = productMap[item.product_id];
    return acc + num(item.qty) * num(product?.cost);
  }, 0);
  const grossProfit = revenueMonth - cogs;

  const receivables = liveInvoices.reduce((acc, i) => acc + (num(i.total) - num(i.paid)), 0);
  const payables = liveBills.reduce((acc, b) => acc + (num(b.total) - num(b.paid)), 0);

  const lowStock = products
    .map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      on_hand: num(stockByProduct[p.id]),
      reorder_level: num(p.reorder_level),
      shortage: Number((num(p.reorder_level) - num(stockByProduct[p.id])).toFixed(2)),
    }))
    .filter((p) => p.on_hand < p.reorder_level)
    .sort((a, b) => a.on_hand - b.on_hand);

  const customerMap = Object.fromEntries(customers.map((c) => [c.id, c]));
  const topCustomers = Object.entries(
    liveInvoices.reduce((acc, i) => {
      acc[i.customer_id] = (acc[i.customer_id] || 0) + num(i.total);
      return acc;
    }, {}),
  )
    .map(([id, total]) => ({
      id: Number(id),
      name: customerMap[Number(id)]?.name ?? 'Unknown',
      revenue: Number(total.toFixed(2)),
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  const openOrders = orders.filter((o) => !['invoiced', 'closed', 'cancelled'].includes(o.status));

  return {
    kpis: {
      revenue_month: revenueMonth,
      revenue_prev: revenuePrev,
      revenue_trend: revenuePrev > 0 ? ((revenueMonth - revenuePrev) / revenuePrev) * 100 : 0,
      expense_month: expenseMonth,
      gross_profit: Number(grossProfit.toFixed(2)),
      gross_margin: revenueMonth > 0 ? (grossProfit / revenueMonth) * 100 : 0,
      receivables: Number(receivables.toFixed(2)),
      payables: Number(payables.toFixed(2)),
      inventory_value: Number(inventoryValue.toFixed(2)),
      open_orders: openOrders.length,
      open_order_value: Number(openOrders.reduce((acc, o) => acc + num(o.total), 0).toFixed(2)),
      low_stock_count: lowStock.length,
      headcount: employees.filter((e) => e.status === 'active').length,
      payroll_cost: Number(slips.reduce((acc, s) => acc + num(s.net), 0).toFixed(2)),
      customer_count: customers.length,
      product_count: products.length,
    },
    trend: trendSeries,
    low_stock: lowStock.slice(0, 8),
    top_customers: topCustomers,
    pipeline: {
      leads: 0,
      quotations: 0,
      orders: openOrders.length,
      invoices: liveInvoices.length,
    },
  };
}

async function buildReport(report) {
  switch (report) {
    case 'sales_summary': {
      const invoices = (await list('invoices')).filter((i) => i.status !== 'cancelled');
      const byMonth = new Map();
      for (const i of invoices) {
        const m = monthKey(i.invoice_date);
        let b = byMonth.get(m);
        if (!b) byMonth.set(m, (b = { month: m, invoices: 0, subtotal: 0, tax: 0, total: 0, collected: 0 }));
        b.invoices += 1;
        b.subtotal += num(i.subtotal);
        b.tax += num(i.tax);
        b.total += num(i.total);
        b.collected += num(i.paid);
      }
      const months = [...byMonth.keys()].sort();
      return {
        columns: [
          { key: 'month', label: 'Month' },
          { key: 'invoices', label: 'Invoices', align: 'right' },
          { key: 'subtotal', label: 'Taxable Value', align: 'right' },
          { key: 'tax', label: 'Tax', align: 'right' },
          { key: 'total', label: 'Revenue', align: 'right' },
          { key: 'collected', label: 'Collected', align: 'right' },
          { key: 'outstanding', label: 'Outstanding', align: 'right' },
        ],
        rows: months.map((m) => {
          const b = byMonth.get(m);
          return {
            month: m,
            invoices: b.invoices,
            subtotal: Number(b.subtotal.toFixed(2)),
            tax: Number(b.tax.toFixed(2)),
            total: Number(b.total.toFixed(2)),
            collected: Number(b.collected.toFixed(2)),
            outstanding: Number((b.total - b.collected).toFixed(2)),
          };
        }),
      };
    }
    case 'product_sales': {
      const [items, products] = await Promise.all([list('invoice_items'), list('products')]);
      const productById = new Map(products.map((p) => [p.id, p]));
      const map = {};
      items.forEach((i) => {
        if (!map[i.product_id]) map[i.product_id] = { qty: 0, revenue: 0 };
        map[i.product_id].qty += num(i.qty);
        map[i.product_id].revenue += num(i.amount);
      });
      return {
        columns: [
          { key: 'sku', label: 'SKU' },
          { key: 'name', label: 'Product' },
          { key: 'qty', label: 'Units Sold', align: 'right' },
          { key: 'revenue', label: 'Revenue', align: 'right' },
        ],
        rows: Object.entries(map)
          .map(([id, v]) => {
            const product = productById.get(Number(id));
            return {
              sku: product?.sku ?? '—',
              name: product?.name ?? 'Unknown product',
              qty: Number(v.qty.toFixed(2)),
              revenue: Number(v.revenue.toFixed(2)),
            };
          })
          .sort((a, b) => b.revenue - a.revenue),
      };
    }
    case 'customer_ledger': {
      const [customers, invoiceRows] = await Promise.all([list('customers'), list('invoices')]);
      const invoices = invoiceRows.filter((i) => i.status !== 'cancelled');
      const byCustomer = new Map();
      for (const i of invoices) {
        let b = byCustomer.get(i.customer_id);
        if (!b) byCustomer.set(i.customer_id, (b = { count: 0, billed: 0, paid: 0 }));
        b.count += 1;
        b.billed += num(i.total);
        b.paid += num(i.paid);
      }
      return {
        columns: [
          { key: 'code', label: 'Code' },
          { key: 'name', label: 'Customer' },
          { key: 'invoices', label: 'Invoices', align: 'right' },
          { key: 'billed', label: 'Billed', align: 'right' },
          { key: 'paid', label: 'Paid', align: 'right' },
          { key: 'outstanding', label: 'Outstanding', align: 'right' },
        ],
        rows: customers.map((c) => {
          const b = byCustomer.get(c.id) || { count: 0, billed: 0, paid: 0 };
          return {
            code: c.code,
            name: c.name,
            invoices: b.count,
            billed: Number(b.billed.toFixed(2)),
            paid: Number(b.paid.toFixed(2)),
            outstanding: Number((b.billed - b.paid).toFixed(2)),
          };
        }),
      };
    }
    case 'vendor_ledger': {
      const [vendors, billRows] = await Promise.all([list('vendors'), list('vendor_bills')]);
      const bills = billRows.filter((b) => b.status !== 'cancelled');
      const byVendor = new Map();
      for (const b of bills) {
        let agg = byVendor.get(b.vendor_id);
        if (!agg) byVendor.set(b.vendor_id, (agg = { count: 0, billed: 0, paid: 0 }));
        agg.count += 1;
        agg.billed += num(b.total);
        agg.paid += num(b.paid);
      }
      return {
        columns: [
          { key: 'code', label: 'Code' },
          { key: 'name', label: 'Vendor' },
          { key: 'bills', label: 'Bills', align: 'right' },
          { key: 'billed', label: 'Billed', align: 'right' },
          { key: 'paid', label: 'Paid', align: 'right' },
          { key: 'outstanding', label: 'Outstanding', align: 'right' },
        ],
        rows: vendors.map((v) => {
          const agg = byVendor.get(v.id) || { count: 0, billed: 0, paid: 0 };
          return {
            code: v.code,
            name: v.name,
            bills: agg.count,
            billed: Number(agg.billed.toFixed(2)),
            paid: Number(agg.paid.toFixed(2)),
            outstanding: Number((agg.billed - agg.paid).toFixed(2)),
          };
        }),
      };
    }
    case 'inventory_valuation': {
      const [products, levels] = await Promise.all([list('products'), list('stock_levels')]);
      const stock = {};
      levels.forEach((l) => {
        stock[l.product_id] = (stock[l.product_id] || 0) + num(l.quantity);
      });
      return {
        columns: [
          { key: 'sku', label: 'SKU' },
          { key: 'name', label: 'Product' },
          { key: 'category', label: 'Category' },
          { key: 'on_hand', label: 'On Hand', align: 'right' },
          { key: 'cost', label: 'Unit Cost', align: 'right' },
          { key: 'value', label: 'Stock Value', align: 'right' },
        ],
        rows: products.map((p) => ({
          sku: p.sku,
          name: p.name,
          category: p.category,
          on_hand: num(stock[p.id]),
          cost: Number(num(p.cost).toFixed(2)),
          value: Number((num(stock[p.id]) * num(p.cost)).toFixed(2)),
        })),
      };
    }
    case 'low_stock': {
      const [products, levels] = await Promise.all([list('products'), list('stock_levels')]);
      const stock = {};
      levels.forEach((l) => {
        stock[l.product_id] = (stock[l.product_id] || 0) + num(l.quantity);
      });
      return {
        columns: [
          { key: 'sku', label: 'SKU' },
          { key: 'name', label: 'Product' },
          { key: 'category', label: 'Category' },
          { key: 'on_hand', label: 'On Hand', align: 'right' },
          { key: 'reorder_level', label: 'Reorder Level', align: 'right' },
          { key: 'shortage', label: 'Shortage', align: 'right' },
        ],
        rows: products
          .map((p) => ({
            sku: p.sku,
            name: p.name,
            category: p.category,
            on_hand: num(stock[p.id]),
            reorder_level: num(p.reorder_level),
            shortage: Number((num(p.reorder_level) - num(stock[p.id])).toFixed(2)),
          }))
          .filter((r) => r.on_hand < r.reorder_level),
      };
    }
    case 'tax_summary': {
      const [invoiceRows, customers, items, settingsRows] = await Promise.all([
        list('invoices'),
        list('customers'),
        list('invoice_items', { select: '*, products(category)' }),
        list('company_settings', { limit: 1 }),
      ]);
      const invoices = invoiceRows.filter((i) => i.status !== 'cancelled');
      const settings = settingsRows[0];
      const customerById = new Map(customers.map((c) => [c.id, c]));
      const itemsByInvoice = new Map();
      for (const it of items) {
        const arr = itemsByInvoice.get(it.invoice_id);
        if (arr) arr.push(it);
        else itemsByInvoice.set(it.invoice_id, [it]);
      }
      const companyState = String(settings?.tax_id ?? '').replace(/^GSTIN[-\s]*/i, '').slice(0, 2) || '36';
      const hsnByCategory = {
        Electronics: '8517', Components: '8483', Safety: '3926', Packaging: '4823', Consumables: '3403',
        Machinery: '8479', Tools: '8205', Chemicals: '3407', Logistics: '8428', Electrical: '8536',
      };
      return {
        columns: [
          { key: 'invoice_no', label: 'Invoice' },
          { key: 'date', label: 'Date' },
          { key: 'customer', label: 'Customer' },
          { key: 'place', label: 'Place of Supply' },
          { key: 'hsn', label: 'HSN/SAC' },
          { key: 'taxable', label: 'Taxable Value', align: 'right' },
          { key: 'cgst', label: 'CGST', align: 'right' },
          { key: 'sgst', label: 'SGST', align: 'right' },
          { key: 'igst', label: 'IGST', align: 'right' },
          { key: 'total', label: 'Invoice Total', align: 'right' },
        ],
        rows: invoices.map((i) => {
          const customer = customerById.get(i.customer_id);
          const customerState = String(customer?.tax_id ?? '').replace(/^GSTIN[-\s]*/i, '').slice(0, 2);
          const intraState = !customerState || customerState === companyState;
          const lines = itemsByInvoice.get(i.id) || [];
          const taxable = lines.reduce((acc, it) => acc + num(it.amount), 0);
          const tax = lines.reduce((acc, it) => acc + (num(it.amount) * num(it.tax_rate)) / 100, 0);
          const hsn = Array.from(
            new Set(lines.map((it) => hsnByCategory[it.products?.category] ?? '9965')),
          ).join(', ');
          return {
            invoice_no: i.invoice_no,
            date: i.invoice_date,
            customer: customer?.name ?? '—',
            place: customerState
              ? `${({ '29': 'Karnataka', '33': 'Tamil Nadu', '36': 'Telangana', '27': 'Maharashtra', '32': 'Kerala', '07': 'Delhi', '09': 'Uttar Pradesh', '24': 'Gujarat', '23': 'Madhya Pradesh', '19': 'West Bengal', '08': 'Rajasthan', '10': 'Bihar', '06': 'Haryana', '03': 'Punjab', '05': 'Uttarakhand', '21': 'Odisha', '22': 'Chhattisgarh', '20': 'Jharkhand', '18': 'Assam', '17': 'Meghalaya', '02': 'Himachal Pradesh' })[customerState] ?? customerState} (${customerState})`
              : '—',
            hsn: hsn || '—',
            taxable: Number(taxable.toFixed(2)),
            cgst: Number((intraState ? tax / 2 : 0).toFixed(2)),
            sgst: Number((intraState ? tax / 2 : 0).toFixed(2)),
            igst: Number((intraState ? 0 : tax).toFixed(2)),
            total: Number(num(i.total).toFixed(2)),
          };
        }),
      };
    }
    case 'payroll_cost': {
      const [slips, employees] = await Promise.all([list('payroll_slips'), list('employees')]);
      const employeeById = new Map(employees.map((e) => [e.id, e]));
      return {
        columns: [
          { key: 'code', label: 'Code' },
          { key: 'name', label: 'Employee' },
          { key: 'department', label: 'Department' },
          { key: 'period', label: 'Period' },
          { key: 'basic', label: 'Basic', align: 'right' },
          { key: 'hra', label: 'HRA', align: 'right' },
          { key: 'allowances', label: 'Allowances', align: 'right' },
          { key: 'deductions', label: 'Deductions', align: 'right' },
          { key: 'tax', label: 'Tax', align: 'right' },
          { key: 'net', label: 'Net Pay', align: 'right' },
        ],
        rows: slips.map((s) => {
          const employee = employeeById.get(s.employee_id);
          return {
            code: employee?.code ?? '—',
            name: employee?.name ?? '—',
            department: employee?.department ?? '—',
            period: s.period,
            basic: Number(num(s.basic).toFixed(2)),
            hra: Number(num(s.hra).toFixed(2)),
            allowances: Number(num(s.allowances).toFixed(2)),
            deductions: Number(num(s.deductions).toFixed(2)),
            tax: Number(num(s.tax).toFixed(2)),
            net: Number(num(s.net).toFixed(2)),
          };
        }),
      };
    }
    case 'purchase_summary': {
      const bills = (await list('vendor_bills')).filter((b) => b.status !== 'cancelled');
      const byMonth = new Map();
      for (const b of bills) {
        const m = monthKey(b.bill_date);
        let agg = byMonth.get(m);
        if (!agg) byMonth.set(m, (agg = { bills: 0, subtotal: 0, tax: 0, total: 0 }));
        agg.bills += 1;
        agg.subtotal += num(b.subtotal);
        agg.tax += num(b.tax);
        agg.total += num(b.total);
      }
      const months = [...byMonth.keys()].sort();
      return {
        columns: [
          { key: 'month', label: 'Month' },
          { key: 'bills', label: 'Bills', align: 'right' },
          { key: 'subtotal', label: 'Net Value', align: 'right' },
          { key: 'tax', label: 'Input Tax', align: 'right' },
          { key: 'total', label: 'Spend', align: 'right' },
        ],
        rows: months.map((m) => {
          const agg = byMonth.get(m);
          return {
            month: m,
            bills: agg.bills,
            subtotal: Number(agg.subtotal.toFixed(2)),
            tax: Number(agg.tax.toFixed(2)),
            total: Number(agg.total.toFixed(2)),
          };
        }),
      };
    }
    case 'stock_ledger': {
      const [moves, products, warehouses] = await Promise.all([
        list('stock_moves', { order: 'id', ascending: false, limit: 500 }),
        list('products'),
        list('warehouses'),
      ]);
      const productById = new Map(products.map((p) => [p.id, p]));
      const warehouseById = new Map(warehouses.map((w) => [w.id, w]));
      return {
        columns: [
          { key: 'date', label: 'Date' },
          { key: 'ref', label: 'Reference' },
          { key: 'type', label: 'Type' },
          { key: 'product', label: 'Product' },
          { key: 'warehouse', label: 'Warehouse' },
          { key: 'qty', label: 'Quantity', align: 'right' },
          { key: 'cost', label: 'Unit Cost', align: 'right' },
        ],
        rows: moves.map((m) => ({
          date: String(m.created_at ?? '').slice(0, 10),
          ref: m.ref ?? '—',
          type: m.move_type,
          product: productById.get(m.product_id)?.name ?? '—',
          warehouse: warehouseById.get(m.warehouse_id)?.name ?? '—',
          qty: Number(num(m.qty).toFixed(2)),
          cost: Number(num(m.unit_cost).toFixed(2)),
        })),
      };
    }
    default:
      return null;
  }
}

export default async function handler(req, res) {
  if (cors(req, res)) return;

  try {
    const resource = String(req.query.resource || '');

    if (req.method === 'GET') {
      if (resource === 'settings') {
        const rows = await list('company_settings', { limit: 1 });
        if (!rows.length) {
          const created = await insertRow('company_settings', { ...DEFAULT_SETTINGS, created_at: new Date().toISOString() });
          return res.status(200).json(created);
        }
        return res.status(200).json(rows[0]);
      }

      if (resource === 'profile') {
        const email = String(req.query.email || '').toLowerCase();
        if (!email) return res.status(400).json({ error: 'email is required.' });
        const rows = await list('app_users', { filters: { email }, limit: 1 });
        if (rows[0]) return res.status(200).json(rows[0]);
        const { count } = await supabase.from('app_users').select('*', { count: 'exact', head: true });
        const role = (count || 0) === 0 ? 'admin' : 'accountant';
        const created = await insertRow('app_users', {
          email,
          name: email.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          role,
          title: role === 'admin' ? 'Administrator' : 'Accountant',
          active: true,
          created_at: new Date().toISOString(),
        });
        return res.status(200).json(created);
      }

      if (resource === 'users') {
        const ctx = await guard(req, res, 'users.manage');
        if (!ctx) return;
        return res.status(200).json(await list('app_users', { order: 'name' }));
      }

      if (resource === 'audit') {
        const ctx = await guard(req, res, 'settings.audit');
        if (!ctx) return;
        return res.status(200).json(
          await list('audit_log', { order: 'id', ascending: false, limit: Number(req.query.limit || 200) }),
        );
      }

      if (resource === 'dashboard') {
        const ctx = await guard(req, res, 'dashboard.view');
        if (!ctx) return;
        const monthCount = Math.min(Math.max(Number(req.query.months) || 8, 1), 24);
        const rawGranularity = String(req.query.granularity || 'monthly').toLowerCase();
        const granularity = ['yearly', 'monthly', 'weekly', 'daily'].includes(rawGranularity)
          ? rawGranularity
          : 'monthly';
        const [dashboard, activity] = await Promise.all([
          loadDashboard(monthCount, granularity),
          list('audit_log', { order: 'id', ascending: false, limit: 12 }),
        ]);
        return res.status(200).json({ ...dashboard, activity });
      }

      if (resource === 'reports') {
        const ctx = await guard(req, res, 'reports.view');
        if (!ctx) return;
        const report = String(req.query.report || '');
        const data = await buildReport(report);
        if (!data) return res.status(404).json({ error: `Unknown report "${report}"` });
        return res.status(200).json(data);
      }

      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    if (req.method === 'POST') {
      const payload = readBody(req);

      if (resource === 'settings') {
        const ctx = await guard(req, res, 'settings.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const data = pick(payload, SETTINGS_FIELDS);
        const rows = await list('company_settings', { limit: 1 });
        let row;
        if (rows.length) {
          row = await updateRow('company_settings', rows[0].id, { ...data, updated_at: new Date().toISOString() });
        } else {
          row = await insertRow('company_settings', { ...DEFAULT_SETTINGS, ...data, created_at: new Date().toISOString() });
        }
        await logAudit({
          module: 'settings',
          entity: 'company_settings',
          action: 'UPDATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { fields: Object.keys(data) },
        });
        return res.status(200).json(row);
      }

      if (resource === 'user') {
        const ctx = await guard(req, res, 'users.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const email = String(payload.email || '').toLowerCase().trim();
        if (!email || !payload.role) return res.status(400).json({ error: 'Email and role are required.' });
        const existing = await list('app_users', { filters: { email }, limit: 1 });
        if (existing[0]) {
          const row = await updateRow('app_users', existing[0].id, {
            name: payload.name || existing[0].name,
            role: payload.role,
            title: payload.title ?? existing[0].title,
            active: payload.active ?? existing[0].active,
          });
          await logAudit({
            module: 'settings',
            entity: 'user',
            action: 'UPDATED',
            entityId: row.id,
            userEmail: ctx.user.email,
            details: { email, role: payload.role },
          });
          return res.status(200).json(row);
        }
        const row = await insertRow('app_users', {
          email,
          name: payload.name || email.split('@')[0],
          role: payload.role,
          title: payload.title || '',
          active: payload.active ?? true,
          created_at: new Date().toISOString(),
        });
        await logAudit({
          module: 'settings',
          entity: 'user',
          action: 'CREATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { email, role: payload.role },
        });
        return res.status(201).json(row);
      }

      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    if (req.method === 'PUT') {
      const payload = readBody(req);
      if (resource === 'user') {
        const ctx = await guard(req, res, 'users.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const { id, ...rest } = payload;
        const row = await updateRow('app_users', id, pick(rest, ['name', 'role', 'title', 'active']));
        await logAudit({
          module: 'settings',
          entity: 'user',
          action: 'UPDATED',
          entityId: id,
          userEmail: ctx.user.email,
          details: { role: row.role },
        });
        return res.status(200).json(row);
      }
      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[system] error', err);
    return res.status(500).json({ error: err.message });
  }
}
