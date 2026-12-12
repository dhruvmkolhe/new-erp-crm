import {
  LayoutDashboard,
  Package,
  Warehouse,
  ArrowLeftRight,
  Users,
  Target,
  FileSignature,
  ShoppingCart,
  Receipt,
  Truck,
  ClipboardList,
  PackageCheck,
  FileSpreadsheet,
  BookOpen,
  NotebookPen,
  PieChart,
  IdCard,
  CalendarCheck,
  CalendarOff,
  Wallet,
  Boxes,
  Cog,
  FileBarChart,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from './rbac';

export type NavItem = {
  label: string;
  to: string;
  icon: LucideIcon;
  permission: Permission;
  keywords?: string;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ label: 'Dashboard', to: '/', icon: LayoutDashboard, permission: 'dashboard.view', keywords: 'kpi home' }],
  },
  {
    label: 'Inventory & Warehouse',
    items: [
      { label: 'Products', to: '/inventory/products', icon: Package, permission: 'inventory.view', keywords: 'sku catalogue' },
      { label: 'Warehouses', to: '/inventory/warehouses', icon: Warehouse, permission: 'inventory.view' },
      { label: 'Stock & Transfers', to: '/inventory/stock', icon: ArrowLeftRight, permission: 'inventory.view', keywords: 'batch serial fifo' },
    ],
  },
  {
    label: 'Sales & CRM',
    items: [
      { label: 'Customers', to: '/sales/customers', icon: Users, permission: 'sales.view' },
      { label: 'Leads', to: '/sales/leads', icon: Target, permission: 'sales.view', keywords: 'pipeline opportunity' },
      { label: 'Quotations', to: '/sales/quotations', icon: FileSignature, permission: 'sales.view' },
      { label: 'Sales Orders', to: '/sales/orders', icon: ShoppingCart, permission: 'sales.view' },
      { label: 'Invoices', to: '/sales/invoices', icon: Receipt, permission: 'sales.view' },
    ],
  },
  {
    label: 'Purchasing',
    items: [
      { label: 'Vendors', to: '/purchase/vendors', icon: Truck, permission: 'purchase.view' },
      { label: 'Purchase Orders', to: '/purchase/orders', icon: ClipboardList, permission: 'purchase.view' },
      { label: 'Goods Receipts', to: '/purchase/receipts', icon: PackageCheck, permission: 'purchase.view', keywords: 'grn' },
      { label: 'Vendor Bills', to: '/purchase/bills', icon: FileSpreadsheet, permission: 'purchase.view' },
    ],
  },
  {
    label: 'Accounting',
    items: [
      { label: 'Chart of Accounts', to: '/accounting/accounts', icon: BookOpen, permission: 'accounting.view' },
      { label: 'Journal Entries', to: '/accounting/journals', icon: NotebookPen, permission: 'accounting.view' },
      { label: 'Financial Statements', to: '/accounting/financials', icon: PieChart, permission: 'accounting.view', keywords: 'p&l balance sheet' },
    ],
  },
  {
    label: 'HR & Payroll',
    items: [
      { label: 'Employees', to: '/hr/employees', icon: IdCard, permission: 'hr.view' },
      { label: 'Attendance', to: '/hr/attendance', icon: CalendarCheck, permission: 'hr.view' },
      { label: 'Leave Management', to: '/hr/leave', icon: CalendarOff, permission: 'hr.view' },
      { label: 'Payroll', to: '/hr/payroll', icon: Wallet, permission: 'hr.view' },
    ],
  },
  {
    label: 'Manufacturing',
    items: [
      { label: 'Bill of Materials', to: '/manufacturing/boms', icon: Boxes, permission: 'manufacturing.view', keywords: 'bom recipe' },
      { label: 'Work Orders', to: '/manufacturing/work-orders', icon: Cog, permission: 'manufacturing.view' },
    ],
  },
  {
    label: 'Analysis',
    items: [{ label: 'Reports', to: '/reports', icon: FileBarChart, permission: 'reports.view', keywords: 'export pdf excel' }],
  },
  {
    label: 'Administration',
    items: [{ label: 'Settings', to: '/settings', icon: Settings, permission: 'settings.view' }],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export function findNavItem(pathname: string): NavItem | undefined {
  const sorted = [...ALL_NAV_ITEMS].sort((a, b) => b.to.length - a.to.length);
  return sorted.find((item) => (item.to === '/' ? pathname === '/' : pathname.startsWith(item.to)));
}
