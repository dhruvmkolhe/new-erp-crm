export type Role = 'admin' | 'manager' | 'accountant' | 'warehouse' | 'sales';

export type Permission =
  | 'dashboard.view'
  | 'inventory.view'
  | 'inventory.manage'
  | 'inventory.transfer'
  | 'sales.view'
  | 'sales.manage'
  | 'sales.order'
  | 'sales.invoice'
  | 'purchase.view'
  | 'purchase.manage'
  | 'accounting.view'
  | 'accounting.manage'
  | 'accounting.post'
  | 'hr.view'
  | 'hr.manage'
  | 'hr.payroll'
  | 'manufacturing.view'
  | 'manufacturing.manage'
  | 'reports.view'
  | 'reports.export'
  | 'settings.view'
  | 'settings.manage'
  | 'settings.license'
  | 'settings.audit'
  | 'users.manage';

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  manager: 'Manager',
  accountant: 'Accountant',
  warehouse: 'Warehouse Staff',
  sales: 'Sales Representative',
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: 'Full system access including licensing, settings and audit trail.',
  manager: 'Runs daily operations across inventory, sales and purchasing.',
  accountant: 'Owns the ledger, journals, statutory reports and period close.',
  warehouse: 'Stock control, goods receipting, batch and serial traceability.',
  sales: 'Pipeline, quotations, orders, invoices and customer relationships.',
};

const ALL: Permission[] = [
  'dashboard.view',
  'inventory.view',
  'inventory.manage',
  'inventory.transfer',
  'sales.view',
  'sales.manage',
  'sales.order',
  'sales.invoice',
  'purchase.view',
  'purchase.manage',
  'accounting.view',
  'accounting.manage',
  'accounting.post',
  'hr.view',
  'hr.manage',
  'hr.payroll',
  'manufacturing.view',
  'manufacturing.manage',
  'reports.view',
  'reports.export',
  'settings.view',
  'settings.manage',
  'settings.license',
  'settings.audit',
  'users.manage',
];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: ALL,
  manager: [
    'dashboard.view',
    'inventory.view',
    'inventory.manage',
    'inventory.transfer',
    'sales.view',
    'sales.manage',
    'sales.order',
    'sales.invoice',
    'purchase.view',
    'purchase.manage',
    'accounting.view',
    'hr.view',
    'manufacturing.view',
    'manufacturing.manage',
    'reports.view',
    'reports.export',
    'settings.view',
  ],
  accountant: [
    'dashboard.view',
    'inventory.view',
    'sales.view',
    'purchase.view',
    'accounting.view',
    'accounting.manage',
    'accounting.post',
    'hr.view',
    'manufacturing.view',
    'reports.view',
    'reports.export',
    'settings.view',
    'settings.audit',
  ],
  warehouse: [
    'dashboard.view',
    'inventory.view',
    'inventory.manage',
    'inventory.transfer',
    'purchase.view',
    'manufacturing.view',
    'manufacturing.manage',
    'reports.view',
    'settings.view',
  ],
  sales: [
    'dashboard.view',
    'inventory.view',
    'sales.view',
    'sales.manage',
    'sales.order',
    'sales.invoice',
    'reports.view',
    'settings.view',
  ],
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && value in ROLE_PERMISSIONS;
}

export function can(role: string | null | undefined, permission: Permission): boolean {
  if (!role || !isRole(role)) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function canAny(role: string | null | undefined, permissions: Permission[]): boolean {
  return permissions.some((p) => can(role, p));
}
