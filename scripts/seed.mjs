/* Vertex ERP — demo data seeder (self-hosted installation bootstrap) */
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  fs
    .readFileSync('.env', 'utf8')
    .split('\n')
    .filter((l) => l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [
        l.slice(0, i).trim(),
        l
          .slice(i + 1)
          .trim()
          .replace(/^['"]|['"]$/g, ''),
      ];
    }),
);

const url = env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const LICENSE_SECRET = process.env.VERTEX_LICENSE_SECRET || 'vertex-erp-offline-license-v1';

const db = createClient(url, serviceKey, { auth: { persistSession: false } });

/* ------------------------------------------------------------ utilities */
let seed = 20261208;
function rnd() {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
}
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const money = (min, max, step = 10) => Math.round((min + rnd() * (max - min)) / step) * step;

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}
function dayOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return isoDate(d);
}
function monthDay(monthsBack, day) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - monthsBack, day);
  return isoDate(d);
}
const b64url = (buf) =>
  Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlDecode = (str) =>
  Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

function signLicensePayload(payload) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', lic: 'vertex-erp' }));
  const bodyEncoded = b64url(JSON.stringify(payload));
  const signature = b64url(
    crypto.createHmac('sha256', LICENSE_SECRET).update(`${header}.${bodyEncoded}`).digest(),
  );
  return `${header}.${bodyEncoded}.${signature}`;
}
function encryptLicense(payload, salt) {
  const key = crypto.createHash('sha256').update(`${LICENSE_SECRET}:${salt}`).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

async function wipe() {
  const tables = [
    'audit_log',
    'work_orders',
    'bom_items',
    'boms',
    'payroll_slips',
    'leave_requests',
    'attendance',
    'journal_lines',
    'journal_entries',
    'vendor_bills',
    'grn_items',
    'grns',
    'po_items',
    'purchase_orders',
    'invoice_items',
    'invoices',
    'sales_order_items',
    'sales_orders',
    'quotation_items',
    'quotations',
    'leads',
    'customers',
    'vendors',
    'stock_moves',
    'stock_levels',
    'products',
    'warehouses',
    'employees',
    'accounts',
    'app_users',
    'licenses',
    'company_settings',
  ];
  for (const t of tables) {
    const { error } = await db.from(t).delete().gte('id', 0);
    if (error) console.error(`wipe ${t}:`, error.message);
  }
}

async function insert(table, rows) {
  if (!rows.length) return [];
  const { data, error } = await db.from(table).insert(rows).select();
  if (error) {
    console.error(`insert ${table}:`, error.message);
    process.exit(1);
  }
  return data;
}

/* --------------------------------------------------------------- master */
const WAREHOUSES = [
  { code: 'WH-HYD', name: 'Hyderabad Central', location: 'Plot 14, Industrial Estate Phase II, Hyderabad', manager: 'Ravi Kulkarni', phone: '+91 40 4567 1200', capacity: 42000 },
  { code: 'WH-BLR', name: 'Bengaluru South', location: 'Plot 9, Hoskere Industrial Layout, Bengaluru', manager: 'Anitha Rao', phone: '+91 80 4567 3400', capacity: 28000 },
  { code: 'WH-MUM', name: 'Mumbai West', location: 'Unit 21, Andheri Industrial Estate, Mumbai', manager: 'Suresh Menon', phone: '+91 22 4567 5600', capacity: 22000 },
  { code: 'WH-PUN', name: 'Pune East', location: 'Gat No 214, MIDC Chakan, Pune', manager: 'Deepak Joshi', phone: '+91 20 4567 7800', capacity: 18000 },
  { code: 'WH-CHN', name: 'Chennai Port', location: '19, Peripheral Business Road, Chennai', manager: 'Lakshmi Iyer', phone: '+91 44 4567 9100', capacity: 16000 },
  { code: 'WH-DEL', name: 'Delhi NCR Hub', location: 'Sector 58, Noida Industrial Area, Delhi NCR', manager: 'Rohit Verma', phone: '+91 120 4567 2300', capacity: 24000 },
];

const CATEGORIES = [
  ['Electronics', 'Industrial control boards, sensors and PLC modules', 'pcs'],
  ['Components', 'Bearings, gears, belts and precision machined parts', 'pcs'],
  ['Safety', 'PPE, guards and emergency stop equipment', 'pcs'],
  ['Packaging', 'Cartons, stretch film, pallets and labels', 'pcs'],
  ['Consumables', 'Cutting fluids, adhesives, filters and lubricants', 'ltr'],
  ['Machinery', 'CNC spindles, presses and conveyors', 'unit'],
  ['Tools', 'Torque wrenches, calipers, tooling and consumable tooling', 'set'],
  ['Chemicals', 'Industrial solvents, coatings and cleaning agents', 'kg'],
  ['Logistics', 'Pallet racking, trolleys and material handling', 'unit'],
  ['Electrical', 'Switchgear, cabling, contactors and enclosures', 'pcs'],
];

const PRODUCT_PREFIX = [
  ['ELC', 'Electronics'],
  ['CMP', 'Components'],
  ['SAF', 'Safety'],
  ['PKG', 'Packaging'],
  ['CSM', 'Consumables'],
  ['MC', 'Machinery'],
  ['TL', 'Tools'],
  ['CHM', 'Chemicals'],
  ['LOG', 'Logistics'],
  ['ELE', 'Electrical'],
];
const NOUNS = [
  'Control Relay', 'Photoelectric Sensor', 'Linear Actuator', 'Ball Bearing Set', 'Timing Belt',
  'Safety Guard Panel', 'Cut-resistant Glove', 'Reinforced Carton', 'Stretch Film Roll', 'Steel Pallet',
  'Hydraulic Oil', 'Coolant Concentrate', 'Air Filter Cartridge', 'Spindle Assembly', 'Hydraulic Press',
  'Torque Wrench', 'Digital Caliper', 'Carbide Insert', 'Industrial Solvent', 'Anti-Rust Coating',
  'Pallet Racking Bay', 'Hand Trolley', 'Conveyor Roller', 'Circuit Breaker', 'Contactor Coil',
  'Silicone Gasket', 'Pneumatic Fitting', 'Servo Motor', 'Frequency Converter', 'Proximity Switch',
];

const CUSTOMERS = [
  ['Northwind Manufacturing', 'Chennai'], ['Sterling Automotive', 'Pune'], ['Harbour Freight Co', 'Mumbai'],
  ['Blue Ridge Systems', 'Bengaluru'], ['Orion Components', 'Hyderabad'], ['Pinnacle Aerospace', 'Bengaluru'],
  ['Vertex Civil Works', 'Delhi NCR'], ['Summit Textiles', 'Surat'], ['Crestline Pharma', 'Hyderabad'],
  ['Dynamo Energy', 'Ahmedabad'], ['Ironclad Mining', 'Bhubaneswar'], ['Meridian Foods', 'Nashik'],
  ['Quantum Robotics', 'Bengaluru'], ['Silverline Retail', 'Delhi NCR'], ['Blue Ocean Logistics', 'Chennai'],
  ['Helios Infrastructure', 'Hyderabad'], ['Redwood Packaging', 'Surat'], ['Nimbus Software', 'Pune'],
  ['Keystone Chemicals', 'Gujarat'], ['Atlas Machining', 'Coimbatore'],
];

const VENDORS = [
  ['Global Components Pvt Ltd', 'Net 30', 4.6], ['Precision Metals & Alloys', 'Net 45', 4.2],
  ['SafeGuard Industrial Supplies', 'Net 30', 4.4], ['PackRight Logistics Pvt Ltd', 'Net 15', 4.1],
  ['Lubricant Technologies', 'Net 30', 3.9], ['HeavyMach Systems', 'Net 60', 4.5],
  ['ToolCraft Engineers', 'Net 30', 4.3], ['ChemCore Industries', 'Net 30', 3.8],
  ['Material Handling Co', 'Net 45', 4.0], ['ElectroTech Distributors', 'Net 15', 4.2],
];

const EMPLOYEES = [
  ['Ananya Sharma', 'Finance', 'Financial Controller'], ['Vikram Singh', 'Operations', 'Plant Manager'],
  ['Divya Nair', 'Finance', 'Senior Accountant'], ['Arjun Mehta', 'Sales', 'Regional Sales Manager'],
  ['Meera Krishnan', 'Procurement', 'Procurement Lead'], ['Rohit Bansal', 'Warehouse', 'Warehouse Supervisor'],
  ['Sneha Patil', 'Engineering', 'Production Engineer'], ['Karan Malhotra', 'Sales', 'Account Executive'],
  ['Pooja Reddy', 'HR', 'HR Business Partner'], ['Aditya Desai', 'Quality', 'Quality Manager'],
  ['Nisha Pillai', 'Warehouse', 'Inventory Controller'], ['Manish Gupta', 'Engineering', 'Maintenance Lead'],
  ['Priya Menon', 'Finance', 'Accounts Payable'], ['Rajesh Pillai', 'Procurement', 'Buyer'],
  ['Aisha Fernandes', 'Sales', 'Account Executive'], ['Gaurav Tiwari', 'Operations', 'Logistics Coordinator'],
  ['Fatima Sheikh', 'HR', 'Recruiter'], ['Harpreet Singh', 'Quality', 'QA Inspector'],
  ['Lakshmi Prasad', 'Finance', 'Tax Analyst'], ['Sanjay Bose', 'Engineering', 'Process Engineer'],
  ['Tara Fernandes', 'Warehouse', 'Store Keeper'], ['Yash Choudhary', 'Sales', 'Inside Sales'],
  ['Zoya Khan', 'Engineering', 'Design Engineer'], ['Amit Rathore', 'Operations', 'Shift Supervisor'],
];

const ACCOUNT_CHART = [
  ['1000', 'Cash and Bank', 'asset', 'Current Assets'], ['1010', 'Petty Cash', 'asset', 'Current Assets'],
  ['1100', 'Accounts Receivable', 'asset', 'Current Assets'], ['1200', 'Inventory', 'asset', 'Current Assets'],
  ['1210', 'Raw Material Stock', 'asset', 'Current Assets'], ['1300', 'Work In Progress', 'asset', 'Current Assets'],
  ['1400', 'Prepaid Expenses', 'asset', 'Current Assets'], ['1500', 'Fixed Assets', 'asset', 'Non Current Assets'],
  ['1590', 'Accumulated Depreciation', 'asset', 'Non Current Assets'], ['2000', 'Accounts Payable', 'liability', 'Current Liabilities'],
  ['2100', 'Accrued Expenses', 'liability', 'Current Liabilities'], ['2200', 'Tax Payable', 'liability', 'Current Liabilities'],
  ['2300', 'Salaries Payable', 'liability', 'Current Liabilities'], ['2400', 'Loans Payable', 'liability', 'Non Current Liabilities'],
  ['3000', 'Share Capital', 'equity', 'Equity'], ['3100', 'Retained Earnings', 'equity', 'Equity'],
  ['3200', 'Current Year Earnings', 'equity', 'Equity'], ['4000', 'Sales Revenue', 'income', 'Operating Income'],
  ['4010', 'Service Revenue', 'income', 'Operating Income'], ['4100', 'Other Income', 'income', 'Other Income'],
  ['5000', 'Cost of Goods Sold', 'expense', 'Operating Expenses'], ['5100', 'Purchase Consumables', 'expense', 'Operating Expenses'],
  ['5200', 'Freight & Logistics', 'expense', 'Operating Expenses'], ['5300', 'Warehouse Rent', 'expense', 'Operating Expenses'],
  ['5400', 'Utilities', 'expense', 'Operating Expenses'], ['5500', 'Salaries & Wages', 'expense', 'Personnel'],
  ['5510', 'Payroll Taxes', 'expense', 'Personnel'], ['5520', 'Employee Benefits', 'expense', 'Personnel'],
  ['5600', 'Marketing & Sales', 'expense', 'Selling Expenses'], ['5610', 'Travel & Conveyance', 'expense', 'Selling Expenses'],
  ['5700', 'Professional Fees', 'expense', 'Administrative'], ['5710', 'Office & IT', 'expense', 'Administrative'],
  ['5720', 'Insurance', 'expense', 'Administrative'], ['5730', 'Repairs & Maintenance', 'expense', 'Administrative'],
  ['5800', 'Depreciation', 'expense', 'Non Cash Expenses'], ['5900', 'Interest Expense', 'expense', 'Finance Costs'],
  ['4000-D', 'Sales Discounts', 'expense', 'Operating Expenses'], ['4100-D', 'Returns & Allowances', 'expense', 'Operating Expenses'],
];

const now = new Date();
const CURRENT_YEAR = now.getFullYear();

async function main() {
  console.log('Wiping existing demo data…');
  await wipe();

  console.log('Seeding company settings…');
  await insert('company_settings', [
    {
      company_name: 'Vertex Industries',
      legal_name: 'Vertex Industries Private Limited',
      tax_id: 'GSTIN-29ABCDE1234F1Z5',
      email: 'accounts@vertexindustries.example',
      phone: '+91 80 4000 1200',
      address: 'Plot 14, Industrial Estate Phase II',
      city: 'Hyderabad',
      country: 'India',
      currency: 'INR',
      currency_symbol: '₹',
      accent_color: '#2563eb',
      fiscal_year_start: '04-01',
      manufacturing_enabled: true,
      inventory_method: 'weighted_avg',
      timezone: 'Asia/Kolkata',
      created_at: new Date().toISOString(),
    },
  ]);

  console.log('Signing perpetual licence…');
  const licensePayload = {
    lic: 'vertex-erp',
    v: 1,
    product: 'vertex-erp',
    company: 'Vertex Industries Private Limited',
    seats: 25,
    exp: null,
    perpetual: true,
    iat: Math.floor(Date.now() / 1000),
  };
  const rawKey = signLicensePayload(licensePayload);
  const salt = crypto.randomBytes(16).toString('hex');
  await insert('licenses', [
    {
      encrypted_key: encryptLicense({ ...licensePayload, raw_key: rawKey }, salt),
      company_name: 'Vertex Industries Private Limited',
      seats: 25,
      expiry: null,
      issued_at: new Date(licensePayload.iat * 1000).toISOString(),
      installed_at: new Date().toISOString(),
      activated_by: 'admin@vertexerp.com',
      status: 'active',
      instance_salt: salt,
    },
  ]);

  console.log('Seeding users…');
  await insert('app_users', [
    { email: 'admin@vertexerp.com', name: 'Ananya Sharma', role: 'admin', title: 'Administrator', active: true },
    { email: 'manager@vertexerp.com', name: 'Vikram Singh', role: 'manager', title: 'Plant Manager', active: true },
    { email: 'accountant@vertexerp.com', name: 'Divya Nair', role: 'accountant', title: 'Senior Accountant', active: true },
    { email: 'warehouse@vertexerp.com', name: 'Rohit Bansal', role: 'warehouse', title: 'Warehouse Supervisor', active: true },
    { email: 'sales@vertexerp.com', name: 'Arjun Mehta', role: 'sales', title: 'Regional Sales Manager', active: true },
  ]);

  console.log('Seeding chart of accounts…');
  const accounts = await insert(
    'accounts',
    ACCOUNT_CHART.map(([code, name, type, group]) => ({
      code,
      name,
      type,
      group_name: group,
      is_system: true,
      active: true,
      created_at: new Date().toISOString(),
    })),
  );
  const accByCode = Object.fromEntries(accounts.map((a) => [a.code, a.id]));

  console.log('Seeding warehouses…');
  const warehouses = await insert(
    'warehouses',
    WAREHOUSES.map((w) => ({ ...w, active: true, created_at: new Date().toISOString() })),
  );

  console.log('Seeding products…');
  const productRows = [];
  for (let i = 0; i < 50; i += 1) {
    const [prefix, category] = PRODUCT_PREFIX[i % PRODUCT_PREFIX.length];
    const noun = NOUNS[i % NOUNS.length];
    const cat = CATEGORIES.find((c) => c[0] === category);
    const cost = money(12, 480, 2);
    const price = Math.round(cost * (1.28 + rnd() * 0.55));
    productRows.push({
      sku: `${prefix}-${String(1001 + i)}`,
      name: `${noun} ${['Pro', 'Max', 'Series X', 'HD', 'XL', 'Lite'][i % 6]}`,
      description: `${noun} supplied for ${category.toLowerCase()} operations across the Vertex plants.`,
      category,
      uom: cat?.[2] ?? 'pcs',
      price,
      cost,
      tax_rate: [18, 18, 18, 5, 12][i % 5],
      reorder_level: between(15, 120),
      valuation_method: i % 3 === 0 ? 'fifo' : 'weighted_avg',
      barcode: `890${String(1000000 + i * 7919).slice(0, 7)}`,
      track_batch: i % 4 === 0,
      track_serial: i % 6 === 0,
      weight: Number((rnd() * 24 + 0.2).toFixed(2)),
      active: true,
      created_at: new Date().toISOString(),
    });
  }
  const products = await insert('products', productRows);

  console.log('Seeding stock levels & movements…');
  const stockRows = [];
  const moveRows = [];
  products.forEach((p, index) => {
    const count = index % 3 === 0 ? 3 : 2;
    const chosen = [];
    for (let i = 0; i < count; i += 1) {
      const w = warehouses[(index + i) % warehouses.length];
      if (!chosen.includes(w.id)) chosen.push(w.id);
    }
    chosen.forEach((wid, i) => {
      const qty = between(0, 260);
      stockRows.push({
        product_id: p.id,
        warehouse_id: wid,
        quantity: qty,
        reserved: between(0, 12),
        updated_at: new Date().toISOString(),
      });
      moveRows.push({
        product_id: p.id,
        warehouse_id: wid,
        to_warehouse_id: null,
        qty,
        move_type: 'in',
        ref: `GRN-${CURRENT_YEAR}-${String(100 + i).padStart(5, '0')}`,
        note: 'Opening stock receipt',
        batch_no: p.track_batch ? `B${CURRENT_YEAR}${String(index).padStart(3, '0')}` : '',
        serial_no: p.track_serial ? `SN${String(90000 + index * 13)}` : '',
        unit_cost: Number(p.cost),
        created_at: new Date(Date.now() - between(20, 120) * 86400000).toISOString(),
      });
    });
  });
  await insert('stock_levels', stockRows);
  await insert('stock_moves', moveRows);

  console.log('Seeding customers & vendors…');
  const customers = await insert(
    'customers',
    CUSTOMERS.map(([name, city], i) => ({
      code: `C-${String(1001 + i)}`,
      name,
      email: `accounts@${name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 14)}.example`,
      phone: `+91 ${between(70, 99)} ${between(4000, 9999)} ${between(1000, 9999)}`,
      city,
      country: 'India',
      tax_id: `29ABCDE${String(1000 + i)}F1Z${i % 10}`,
      credit_limit: money(50000, 900000, 5000),
      opening_balance: 0,
      segment: ['Key account', 'Standard', 'Channel', 'OEM'][i % 4],
      owner: 'Arjun Mehta',
      status: i === 17 ? 'on_hold' : 'active',
      created_at: new Date().toISOString(),
    })),
  );
  const vendors = await insert(
    'vendors',
    VENDORS.map(([name, terms, rating], i) => ({
      code: `V-${String(2001 + i)}`,
      name,
      email: `sales@${name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 14)}.example`,
      phone: `+91 ${between(70, 99)} ${between(4000, 9999)} ${between(1000, 9999)}`,
      address: `${between(1, 220)} Industrial Estate Road`,
      city: ['Pune', 'Chennai', 'Ahmedabad', 'Coimbatore', 'Hyderabad'][i % 5],
      country: 'India',
      tax_id: `24FGHIK${String(2000 + i)}L1Z${i % 10}`,
      terms,
      rating,
      opening_balance: 0,
      status: 'active',
      created_at: new Date().toISOString(),
    })),
  );

  console.log('Seeding leads…');
  const LEAD_STAGES = ['new', 'qualified', 'proposed', 'negotiation', 'won', 'lost'];
  const leadRows = [];
  for (let i = 0; i < 14; i += 1) {
    const c = CUSTOMERS[i % CUSTOMERS.length];
    leadRows.push({
      name: ['Rhea Kapoor', 'Ishaan Bhatt', 'Tara Menon', 'Nikhil Rao', 'Aditi Jain', 'Varun Ghosh'][i % 6],
      company: `${c[0]} ${['Expansion', 'Renewal', 'Pilot', 'Group', 'Division'][i % 5]}`,
      email: `buyer${i}@example.com`,
      phone: `+91 98${between(10000000, 99999999)}`,
      source: ['Website', 'Referral', 'Trade show', 'Outbound', 'Partner', 'Campaign'][i % 6],
      stage: LEAD_STAGES[i % LEAD_STAGES.length],
      value: money(40000, 1400000, 5000),
      owner: 'Arjun Mehta',
      notes: 'Follow up on technical documentation and lead times.',
      created_at: new Date(Date.now() - between(2, 60) * 86400000).toISOString(),
    });
  }
  await insert('leads', leadRows);

  console.log('Seeding sales pipeline…');
  const quotations = [];
  const quotationItems = [];
  for (let i = 0; i < 9; i += 1) {
    const customer = customers[i % customers.length];
    const items = [];
    for (let j = 0; j < between(2, 4); j += 1) {
      const product = products[(i * 5 + j * 7) % products.length];
      const qty = between(4, 60);
      const rate = Number(product.price) * (1 + rnd() * 0.08);
      items.push({
        product_id: product.id,
        qty,
        rate: Number(rate.toFixed(2)),
        tax_rate: Number(product.tax_rate),
        amount: Number((qty * rate).toFixed(2)),
      });
    }
    const subtotal = items.reduce((a, it) => a + it.amount, 0);
    const tax = items.reduce((a, it) => a + (it.amount * it.tax_rate) / 100, 0);
    const q = {
      quote_no: `QUO-${CURRENT_YEAR}-${String(i + 1).padStart(5, '0')}`,
      customer_id: customer.id,
      issue_date: monthDay(between(0, 3), between(1, 26)),
      valid_until: monthDay(0, between(1, 26)),
      status: ['sent', 'accepted', 'ordered', 'draft'][i % 4],
      subtotal: Number(subtotal.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      total: Number((subtotal + tax).toFixed(2)),
      currency: 'INR',
      owner: 'Arjun Mehta',
      notes: 'Includes standard warranty and delivery.',
      created_at: new Date().toISOString(),
    };
    const [row] = await insert('quotations', [q]);
    quotations.push(row);
    for (const it of items) await insert('quotation_items', [{ quotation_id: row.id, ...it }]);
  }

  const salesOrders = [];
  for (let i = 0; i < 11; i += 1) {
    const customer = customers[(i * 3) % customers.length];
    const items = [];
    for (let j = 0; j < between(2, 4); j += 1) {
      const product = products[(i * 11 + j * 5) % products.length];
      const qty = between(6, 90);
      const rate = Number(product.price);
      items.push({
        product_id: product.id,
        qty,
        rate,
        tax_rate: Number(product.tax_rate),
        amount: Number((qty * rate).toFixed(2)),
        delivered_qty: 0,
      });
    }
    const subtotal = items.reduce((a, it) => a + it.amount, 0);
    const tax = items.reduce((a, it) => a + (it.amount * it.tax_rate) / 100, 0);
    const o = {
      order_no: `SO-${CURRENT_YEAR}-${String(i + 1).padStart(5, '0')}`,
      customer_id: customer.id,
      quotation_id: quotations[i % quotations.length]?.id ?? null,
      order_date: monthDay(between(0, 3), between(1, 26)),
      delivery_date: monthDay(0, between(1, 26)),
      status: ['confirmed', 'in_progress', 'invoiced', 'closed'][i % 4],
      subtotal: Number(subtotal.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      total: Number((subtotal + tax).toFixed(2)),
      warehouse_id: warehouses[i % warehouses.length].id,
      owner: 'Arjun Mehta',
      notes: '',
      created_at: new Date().toISOString(),
    };
    const [row] = await insert('sales_orders', [o]);
    salesOrders.push(row);
    for (const it of items) await insert('sales_order_items', [{ order_id: row.id, ...it }]);
  }

  const invoices = [];
  for (let i = 0; i < 14; i += 1) {
    const customer = customers[(i * 2) % customers.length];
    const monthsBack = between(0, 7);
    const items = [];
    for (let j = 0; j < between(2, 4); j += 1) {
      const product = products[(i * 13 + j * 3) % products.length];
      const qty = between(5, 70);
      const rate = Number(product.price);
      items.push({
        product_id: product.id,
        description: product.name,
        qty,
        rate,
        tax_rate: Number(product.tax_rate),
        amount: Number((qty * rate).toFixed(2)),
      });
    }
    const subtotal = items.reduce((a, it) => a + it.amount, 0);
    const tax = items.reduce((a, it) => a + (it.amount * it.tax_rate) / 100, 0);
    const total = subtotal + tax;
    const status = ['paid', 'paid', 'sent', 'partial', 'overdue', 'draft'][i % 6];
    const paid = status === 'paid' ? total : status === 'partial' ? Number((total * 0.4).toFixed(2)) : 0;
    const inv = {
      invoice_no: `INV-${CURRENT_YEAR}-${String(i + 1).padStart(5, '0')}`,
      customer_id: customer.id,
      sales_order_id: salesOrders[i % salesOrders.length]?.id ?? null,
      invoice_date: monthDay(monthsBack, between(1, 26)),
      due_date: monthDay(Math.max(0, monthsBack - 1), between(1, 26)),
      status,
      subtotal: Number(subtotal.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      total: Number(total.toFixed(2)),
      paid,
      method: ['bank_transfer', 'card', 'cheque'][i % 3],
      currency: 'INR',
      notes: '',
      created_at: new Date().toISOString(),
    };
    const [row] = await insert('invoices', [inv]);
    invoices.push(row);
    for (const it of items) await insert('invoice_items', [{ invoice_id: row.id, ...it }]);
  }

  console.log('Seeding purchasing cycle…');
  const purchaseOrders = [];
  for (let i = 0; i < 9; i += 1) {
    const vendor = vendors[(i * 3) % vendors.length];
    const items = [];
    for (let j = 0; j < between(2, 4); j += 1) {
      const product = products[(i * 17 + j * 9) % products.length];
      const qty = between(20, 220);
      const rate = Number((Number(product.cost) * (0.92 + rnd() * 0.12)).toFixed(2));
      items.push({
        product_id: product.id,
        qty,
        received_qty: i % 3 === 0 ? qty : i % 3 === 1 ? Math.round(qty * 0.6) : 0,
        rate,
        tax_rate: Number(product.tax_rate),
        amount: Number((qty * rate).toFixed(2)),
      });
    }
    const subtotal = items.reduce((a, it) => a + it.amount, 0);
    const tax = items.reduce((a, it) => a + (it.amount * it.tax_rate) / 100, 0);
    const o = {
      po_no: `PO-${CURRENT_YEAR}-${String(i + 1).padStart(5, '0')}`,
      vendor_id: vendor.id,
      order_date: monthDay(between(0, 4), between(1, 26)),
      expected_date: monthDay(0, between(1, 26)),
      status: ['sent', 'partial', 'received', 'draft'][i % 4],
      subtotal: Number(subtotal.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      total: Number((subtotal + tax).toFixed(2)),
      warehouse_id: warehouses[i % warehouses.length].id,
      notes: '',
      created_at: new Date().toISOString(),
    };
    const [row] = await insert('purchase_orders', [o]);
    purchaseOrders.push(row);
    for (const it of items) await insert('po_items', [{ po_id: row.id, ...it }]);
  }

  for (let i = 0; i < 7; i += 1) {
    const po = purchaseOrders[i % purchaseOrders.length];
    const poItems = await db.from('po_items').select('*').eq('po_id', po.id);
    const items = (poItems.data ?? []).slice(0, 3).map((it) => ({
      product_id: it.product_id,
      qty_received: it.received_qty || it.qty,
      rate: it.rate,
      batch_no: `B${CURRENT_YEAR}${String(200 + i)}`,
      mfg_date: monthDay(between(1, 3), between(1, 26)),
      expiry_date: monthDay(-between(4, 12), between(1, 26)),
    }));
    if (!items.length) continue;
    const grn = {
      grn_no: `GRN-${CURRENT_YEAR}-${String(i + 1).padStart(5, '0')}`,
      po_id: po.id,
      vendor_id: po.vendor_id,
      warehouse_id: po.warehouse_id,
      receipt_date: monthDay(between(0, 2), between(1, 26)),
      status: 'received',
      notes: 'Received in good condition.',
      created_at: new Date().toISOString(),
    };
    const [row] = await insert('grns', [grn]);
    for (const it of items) await insert('grn_items', [{ grn_id: row.id, ...it }]);
  }

  for (let i = 0; i < 11; i += 1) {
    const vendor = vendors[(i * 5) % vendors.length];
    const items = [];
    for (let j = 0; j < between(1, 3); j += 1) {
      const product = products[(i * 19 + j * 11) % products.length];
      const qty = between(10, 180);
      const rate = Number((Number(product.cost) * (0.95 + rnd() * 0.1)).toFixed(2));
      items.push({
        product_id: product.id,
        qty,
        rate,
        tax_rate: Number(product.tax_rate),
        amount: Number((qty * rate).toFixed(2)),
      });
    }
    const subtotal = items.reduce((a, it) => a + it.amount, 0);
    const tax = items.reduce((a, it) => a + (it.amount * it.tax_rate) / 100, 0);
    const total = subtotal + tax;
    const status = ['paid', 'received', 'partial', 'overdue'][i % 4];
    const paid = status === 'paid' ? total : status === 'partial' ? Number((total * 0.5).toFixed(2)) : 0;
    const bill = {
      bill_no: `BILL-${CURRENT_YEAR}-${String(i + 1).padStart(5, '0')}`,
      vendor_id: vendor.id,
      po_id: purchaseOrders[i % purchaseOrders.length]?.id ?? null,
      bill_date: monthDay(between(0, 5), between(1, 26)),
      due_date: monthDay(0, between(1, 26)),
      status,
      subtotal: Number(subtotal.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      total: Number(total.toFixed(2)),
      paid,
      category: ['Inventory', 'Services', 'Logistics', 'Utilities', 'Software', 'Maintenance'][i % 6],
      notes: '',
      created_at: new Date().toISOString(),
    };
    await insert('vendor_bills', [bill]);
  }

  console.log('Seeding employees, attendance, leave & payroll…');
  const employees = await insert(
    'employees',
    EMPLOYEES.map(([name, department, designation], i) => ({
      code: `EMP-${String(100 + i)}`,
      name,
      email: `${name.toLowerCase().replace(/[^a-z]/g, '.')}@vertexindustries.example`,
      phone: `+91 9${between(100000000, 999999999)}`,
      department,
      designation,
      date_joined: monthDay(between(6, 48), between(1, 27)),
      salary: money(360000, 2400000, 1000),
      status: i === 21 ? 'on_leave' : 'active',
      manager: 'Vikram Singh',
      address: `${between(1, 90)} Lake View Road`,
      gender: i % 3 === 0 ? 'female' : i % 3 === 1 ? 'male' : 'unspecified',
      created_at: new Date().toISOString(),
    })),
  );

  const attendanceRows = [];
  for (let d = 0; d < 12; d += 1) {
    employees.forEach((e, idx) => {
      const roll = rnd();
      const status =
        roll > 0.86 ? 'absent' : roll > 0.78 ? 'late' : roll > 0.72 ? 'half_day' : roll > 0.66 ? 'on_leave' : 'present';
      const inH = status === 'present' ? between(8, 10) : status === 'late' ? between(10, 11) : null;
      attendanceRows.push({
        employee_id: e.id,
        work_date: dayOffset(-d),
        status,
        check_in: inH ? `0${inH}:${String(between(0, 59)).padStart(2, '0')}` : null,
        check_out: inH ? `1${between(7, 9)}:${String(between(0, 59)).padStart(2, '0')}` : null,
        hours: status === 'present' ? 8 + Number((rnd() * 1.2).toFixed(1)) : status === 'half_day' ? 4 : 0,
        notes: status === 'on_leave' ? 'Approved leave' : '',
      });
      if (idx > 60) return;
    });
  }
  await insert('attendance', attendanceRows);

  await insert(
    'leave_requests',
    Array.from({ length: 16 }, (_, i) => {
      const employee = employees[i % employees.length];
      const start = dayOffset(-between(2, 70));
      const days = between(1, 6);
      return {
        employee_id: employee.id,
        leave_type: ['annual', 'sick', 'casual', 'unpaid', 'compensatory'][i % 5],
        start_date: start,
        end_date: dayOffset(-between(2, 70) + days),
        days,
        status: ['approved', 'approved', 'pending', 'rejected'][i % 4],
        reason: ['Family function', 'Medical appointment', 'Personal work', 'Vacation', 'Child care'][i % 5],
        applied_on: dayOffset(-between(3, 75)),
      };
    }),
  );

  const payrollRows = [];
  ['2026-10', '2026-11'].forEach((period) => {
    employees.forEach((e) => {
      const monthly = Number(e.salary) / 12;
      const basic = Number(monthly.toFixed(2));
      const hra = Number((basic * 0.4).toFixed(2));
      const allowances = Number((basic * 0.1).toFixed(2));
      const deductions = Number((basic * 0.05).toFixed(2));
      const tax = Number((basic * 0.08).toFixed(2));
      const net = Number((basic + hra + allowances - deductions - tax).toFixed(2));
      payrollRows.push({
        employee_id: e.id,
        period,
        basic,
        hra,
        allowances,
        deductions,
        tax,
        net,
        status: period === '2026-11' ? 'pending' : 'paid',
        paid_on: period === '2026-10' ? monthDay(1, 28) : null,
        created_at: new Date().toISOString(),
      });
    });
  });
  await insert('payroll_slips', payrollRows);

  console.log('Seeding manufacturing…');
  const boms = [];
  for (let i = 0; i < 6; i += 1) {
    const finished = products[(i * 23) % products.length];
    const items = [];
    for (let j = 0; j < between(2, 4); j += 1) {
      const component = products[(i * 31 + j * 17) % products.length];
      if (component.id === finished.id) continue;
      items.push({
        product_id: component.id,
        qty: between(1, 8),
        unit_cost: Number(component.cost),
        scrap_pct: between(0, 4),
      });
    }
    const bom = {
      code: `BOM-${String(100 + i)}`,
      name: `${finished.name} assembly`,
      product_id: finished.id,
      output_qty: 1,
      version: `${1 + (i % 3)}.0`,
      status: 'active',
      created_at: new Date().toISOString(),
    };
    const [row] = await insert('boms', [bom]);
    boms.push(row);
    for (const it of items) await insert('bom_items', [{ bom_id: row.id, ...it }]);
  }

  await insert(
    'work_orders',
    Array.from({ length: 8 }, (_, i) => {
      const bom = boms[i % boms.length];
      const qty = between(10, 120);
      const produced = i % 3 === 0 ? qty : i % 3 === 1 ? Math.round(qty * 0.55) : 0;
      return {
        wo_no: `WO-${CURRENT_YEAR}-${String(i + 1).padStart(5, '0')}`,
        bom_id: bom.id,
        product_id: bom.product_id,
        warehouse_id: warehouses[i % warehouses.length].id,
        qty,
        produced_qty: produced,
        status: produced >= qty ? 'completed' : produced > 0 ? 'in_progress' : 'planned',
        planned_start: monthDay(between(0, 2), between(1, 26)),
        planned_end: monthDay(0, between(1, 26)),
        actual_start: produced > 0 ? new Date().toISOString() : null,
        actual_end: produced >= qty ? new Date().toISOString() : null,
        created_at: new Date().toISOString(),
      };
    }),
  );

  console.log('Posting ledger journals…');
  const journalRows = [];
  const journalLineRows = [];
  let journalCounter = 0;
  const addJournal = (entryDate, description, reference, lines, status = 'posted', source = 'manual') => {
    journalCounter += 1;
    const id = `J${journalCounter}`;
    journalRows.push({
      journal_no: `JE-${CURRENT_YEAR}-${String(journalCounter).padStart(5, '0')}`,
      entry_date: entryDate,
      description,
      reference,
      status,
      source,
      created_by: 'accountant@vertexerp.com',
      created_at: new Date().toISOString(),
      posted_at: status === 'posted' ? new Date().toISOString() : null,
    });
    journalLineRows.push({ ref: id, lines });
  };

  invoices.forEach((inv, i) => {
    const monthBack = monthsBetween(inv.invoice_date);
    addJournal(
      inv.invoice_date,
      `Customer invoice ${inv.invoice_no}`,
      inv.invoice_no,
      [
        { account_id: accByCode['1100'], debit: Number(inv.total), credit: 0, description: 'Receivable' },
        { account_id: accByCode['4000'], debit: 0, credit: Number(inv.subtotal), description: 'Revenue' },
        { account_id: accByCode['2200'], debit: 0, credit: Number(inv.tax), description: 'Output tax' },
      ],
      'posted',
      'invoice',
    );
    if (Number(inv.paid) > 0) {
      addJournal(
        inv.invoice_date,
        `Payment against ${inv.invoice_no}`,
        inv.invoice_no,
        [
          { account_id: accByCode['1000'], debit: Number(inv.paid), credit: 0, description: 'Bank receipt' },
          { account_id: accByCode['1100'], debit: 0, credit: Number(inv.paid), description: 'Settlement' },
        ],
        'posted',
        'payment',
      );
    }
  });

  const bills = await db.from('vendor_bills').select('*');
  (bills.data ?? []).forEach((bill) => {
    addJournal(
      bill.bill_date,
      `Vendor bill ${bill.bill_no}`,
      bill.bill_no,
      [
        { account_id: accByCode['5000'], debit: Number(bill.subtotal), credit: 0, description: 'Cost of goods sold' },
        { account_id: accByCode['2200'], debit: Number(bill.tax), credit: 0, description: 'Input tax' },
        { account_id: accByCode['2000'], debit: 0, credit: Number(bill.total), description: 'Vendor payable' },
      ],
      'posted',
      'bill',
    );
  });

  addJournal(
    dayOffset(-3),
    'Monthly payroll accrual',
    'PAYROLL-2026-12',
    [
      { account_id: accByCode['5500'], debit: 245000, credit: 0, description: 'Salaries & wages' },
      { account_id: accByCode['2300'], debit: 0, credit: 245000, description: 'Salaries payable' },
    ],
    'posted',
    'payroll',
  );
  addJournal(
    dayOffset(-6),
    'Depreciation — plant and machinery',
    'DEP-2026-12',
    [
      { account_id: accByCode['5800'], debit: 48200, credit: 0, description: 'Depreciation expense' },
      { account_id: accByCode['1590'], debit: 0, credit: 48200, description: 'Accumulated depreciation' },
    ],
    'posted',
    'manual',
  );
  addJournal(
    dayOffset(-9),
    'Warehouse rent provision',
    'RENT-2026-12',
    [
      { account_id: accByCode['5300'], debit: 96500, credit: 0, description: 'Warehouse rent' },
      { account_id: accByCode['2100'], debit: 0, credit: 96500, description: 'Accrued expenses' },
    ],
    'posted',
    'manual',
  );
  addJournal(
    dayOffset(-12),
    'Interest on term loan',
    'INT-2026-Q4',
    [
      { account_id: accByCode['5900'], debit: 21400, credit: 0, description: 'Interest expense' },
      { account_id: accByCode['2400'], debit: 0, credit: 21400, description: 'Loan payable' },
    ],
    'posted',
    'manual',
  );
  addJournal(
    dayOffset(-1),
    'Draft reclassification of intercompany balance',
    'DRAFT-RECLASS',
    [
      { account_id: accByCode['1400'], debit: 12500, credit: 0, description: 'Prepaid expenses' },
      { account_id: accByCode['2100'], debit: 0, credit: 12500, description: 'Accrued expenses' },
    ],
    'draft',
    'manual',
  );

  const journalRowsWithMeta = journalRows.map((row, idx) => ({ ...row, _lines: journalLineRows[idx].lines, _ref: journalLineRows[idx].ref }));
  for (const entry of journalRowsWithMeta) {
    const { _lines, _ref, ...rest } = entry;
    const [inserted] = await insert('journal_entries', [rest]);
    for (const line of _lines) {
      await insert('journal_lines', [{ journal_id: inserted.id, ...line }]);
    }
  }

  console.log('Writing audit trail…');
  const auditRows = [];
  const modules = ['sales', 'inventory', 'purchase', 'accounting', 'hr', 'manufacturing', 'settings', 'licensing'];
  const entities = ['invoice', 'sales_order', 'quotation', 'product', 'stock_transfer', 'purchase_order', 'journal_entry', 'employee', 'payroll', 'work_order', 'company_settings', 'license'];
  for (let i = 0; i < 40; i += 1) {
    auditRows.push({
      module: pick(modules),
      entity: pick(entities),
      entity_id: between(1, 60),
      action: pick(['CREATED', 'UPDATED', 'DELETED', 'POSTED', 'PAYMENT_RECORDED', 'PRODUCED', 'GENERATED', 'ACTIVATED']),
      user_email: pick([
        'admin@vertexerp.com',
        'manager@vertexerp.com',
        'accountant@vertexerp.com',
        'warehouse@vertexerp.com',
        'sales@vertexerp.com',
      ]),
      details: { source: 'seed', note: 'Historical activity from the migrated production system.' },
      created_at: new Date(Date.now() - between(1, 45) * 3600000).toISOString(),
    });
  }
  await insert('audit_log', auditRows);

  console.log('\nSeed complete.');
  console.log(`  products: ${products.length}, customers: ${customers.length}, vendors: ${vendors.length}`);
  console.log(`  invoices: ${invoices.length}, journals: ${journalRows.length}, employees: ${employees.length}`);
  console.log(`  licence key (for reference): ${rawKey}`);
}

function monthsBetween(dateStr) {
  const d = new Date(dateStr);
  const diff = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
  return diff;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
