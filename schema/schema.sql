-- Vertex ERP — PostgreSQL schema (self-hosted install)
create table if not exists company_settings (
  id serial primary key, company_name text, legal_name text, tax_id text, email text,
  phone text, address text, city text, country text, currency text default 'USD',
  currency_symbol text default '$', accent_color text default '#2563eb',
  fiscal_year_start text, manufacturing_enabled boolean default true,
  inventory_method text default 'weighted_avg', timezone text,
  created_at timestamptz default now(), updated_at timestamptz
);

create table if not exists licenses (
  id serial primary key, encrypted_key text, company_name text, seats integer, expiry text,
  issued_at text, installed_at timestamptz, activated_by text, status text, instance_salt text
);

create table if not exists app_users (
  id serial primary key, email text, name text, role text default 'accountant', title text,
  active boolean default true, created_at timestamptz default now()
);

create table if not exists warehouses (
  id serial primary key, code text, name text, location text, manager text, phone text,
  capacity integer, active boolean default true, created_at timestamptz default now()
);

create table if not exists products (
  id serial primary key, sku text, name text, description text, category text, uom text,
  price numeric default 0, cost numeric default 0, tax_rate numeric default 18,
  reorder_level numeric default 10, valuation_method text default 'weighted_avg', barcode text,
  track_batch boolean default false, track_serial boolean default false, weight numeric,
  active boolean default true, created_at timestamptz default now()
);

create table if not exists stock_levels (
  id serial primary key, product_id integer references products(id) on delete cascade,
  warehouse_id integer references warehouses(id) on delete cascade,
  quantity numeric default 0, reserved numeric default 0, updated_at timestamptz
);

create table if not exists stock_moves (
  id serial primary key, product_id integer references products(id) on delete cascade,
  warehouse_id integer references warehouses(id) on delete cascade,
  to_warehouse_id integer references warehouses(id) on delete set null,
  qty numeric, move_type text, ref text, note text, batch_no text, serial_no text,
  unit_cost numeric, created_at timestamptz default now()
);

create table if not exists customers (
  id serial primary key, code text, name text, email text, phone text, city text, country text,
  tax_id text, credit_limit numeric default 0, opening_balance numeric default 0,
  segment text, owner text, status text default 'active', created_at timestamptz default now()
);

create table if not exists vendors (
  id serial primary key, code text, name text, email text, phone text, address text, city text,
  country text, tax_id text, terms text, rating numeric default 4,
  opening_balance numeric default 0, status text default 'active', created_at timestamptz default now()
);

create table if not exists leads (
  id serial primary key, name text, company text, email text, phone text, source text,
  stage text default 'new', value numeric default 0, owner text, notes text,
  created_at timestamptz default now()
);

create table if not exists quotations (
  id serial primary key, quote_no text, customer_id integer references customers(id),
  issue_date date, valid_until date, status text default 'draft', subtotal numeric default 0,
  tax numeric default 0, total numeric default 0, currency text default 'USD', owner text,
  notes text, created_at timestamptz default now()
);

create table if not exists quotation_items (
  id serial primary key, quotation_id integer references quotations(id) on delete cascade,
  product_id integer references products(id), qty numeric, rate numeric, tax_rate numeric, amount numeric
);

create table if not exists sales_orders (
  id serial primary key, order_no text, customer_id integer references customers(id),
  quotation_id integer references quotations(id), order_date date, delivery_date date,
  status text default 'draft', subtotal numeric default 0, tax numeric default 0, total numeric default 0,
  warehouse_id integer references warehouses(id), owner text, notes text, created_at timestamptz default now()
);

create table if not exists sales_order_items (
  id serial primary key, order_id integer references sales_orders(id) on delete cascade,
  product_id integer references products(id), qty numeric, rate numeric, tax_rate numeric,
  amount numeric, delivered_qty numeric default 0
);

create table if not exists invoices (
  id serial primary key, invoice_no text, customer_id integer references customers(id),
  sales_order_id integer references sales_orders(id), invoice_date date, due_date date,
  status text default 'draft', subtotal numeric default 0, tax numeric default 0, total numeric default 0,
  paid numeric default 0, method text, currency text default 'USD', notes text,
  created_at timestamptz default now()
);

create table if not exists invoice_items (
  id serial primary key, invoice_id integer references invoices(id) on delete cascade,
  product_id integer references products(id), description text, qty numeric, rate numeric,
  tax_rate numeric, amount numeric
);

create table if not exists purchase_orders (
  id serial primary key, po_no text, vendor_id integer references vendors(id), order_date date,
  expected_date date, status text default 'draft', subtotal numeric default 0, tax numeric default 0,
  total numeric default 0, warehouse_id integer references warehouses(id), notes text,
  created_at timestamptz default now()
);

create table if not exists po_items (
  id serial primary key, po_id integer references purchase_orders(id) on delete cascade,
  product_id integer references products(id), qty numeric, received_qty numeric default 0,
  rate numeric, tax_rate numeric, amount numeric
);

create table if not exists grns (
  id serial primary key, grn_no text, po_id integer references purchase_orders(id),
  vendor_id integer references vendors(id), warehouse_id integer references warehouses(id),
  receipt_date date, status text default 'received', notes text, created_at timestamptz default now()
);

create table if not exists grn_items (
  id serial primary key, grn_id integer references grns(id) on delete cascade,
  product_id integer references products(id), qty_received numeric, rate numeric,
  batch_no text, mfg_date date, expiry_date date
);

create table if not exists vendor_bills (
  id serial primary key, bill_no text, vendor_id integer references vendors(id),
  po_id integer references purchase_orders(id), bill_date date, due_date date,
  status text default 'received', subtotal numeric default 0, tax numeric default 0,
  total numeric default 0, paid numeric default 0, category text, notes text,
  created_at timestamptz default now()
);

create table if not exists accounts (
  id serial primary key, code text, name text, type text, group_name text,
  is_system boolean default false, active boolean default true, created_at timestamptz default now()
);

create table if not exists journal_entries (
  id serial primary key, journal_no text, entry_date date, description text, reference text,
  status text default 'draft', source text, created_by text, created_at timestamptz default now(),
  posted_at timestamptz
);

create table if not exists journal_lines (
  id serial primary key, journal_id integer references journal_entries(id) on delete cascade,
  account_id integer references accounts(id), debit numeric default 0, credit numeric default 0,
  description text, partner text
);

create table if not exists employees (
  id serial primary key, code text, name text, email text, phone text, department text,
  designation text, date_joined date, salary numeric default 0, status text default 'active',
  manager text, address text, gender text, created_at timestamptz default now()
);

create table if not exists attendance (
  id serial primary key, employee_id integer references employees(id) on delete cascade,
  work_date date, status text default 'present', check_in text, check_out text,
  hours numeric default 0, notes text
);

create table if not exists leave_requests (
  id serial primary key, employee_id integer references employees(id) on delete cascade,
  leave_type text, start_date date, end_date date, days numeric default 0,
  status text default 'pending', reason text, applied_on date
);

create table if not exists payroll_slips (
  id serial primary key, employee_id integer references employees(id) on delete cascade,
  period text, basic numeric default 0, hra numeric default 0, allowances numeric default 0,
  deductions numeric default 0, tax numeric default 0, net numeric default 0,
  status text default 'pending', paid_on date, created_at timestamptz default now()
);

create table if not exists boms (
  id serial primary key, code text, name text, product_id integer references products(id),
  output_qty numeric default 1, version text, status text default 'active',
  created_at timestamptz default now()
);

create table if not exists bom_items (
  id serial primary key, bom_id integer references boms(id) on delete cascade,
  product_id integer references products(id), qty numeric, unit_cost numeric, scrap_pct numeric default 0
);

create table if not exists work_orders (
  id serial primary key, wo_no text, bom_id integer references boms(id),
  product_id integer references products(id), warehouse_id integer references warehouses(id),
  qty numeric default 0, produced_qty numeric default 0, status text default 'planned',
  planned_start date, planned_end date, actual_start timestamptz, actual_end timestamptz,
  created_at timestamptz default now()
);

create table if not exists audit_log (
  id serial primary key, module text, entity text, entity_id integer, action text,
  user_email text, details jsonb, created_at timestamptz default now()
);
