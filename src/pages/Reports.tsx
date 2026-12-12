import { useMemo, useState } from 'react';
import {
  BarChart3,
  Boxes,
  Download,
  FileSpreadsheet,
  PackageSearch,
  Printer,
  Receipt,
  ScrollText,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../components/PageHeader';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Skeleton } from '../components/ui/skeleton';
import { api } from '../lib/api';
import { useApiResource } from '../lib/useResource';
import { usePermission } from '../lib/usePermission';
import { useSettings } from '../contexts/SettingsContext';
import { downloadCSV, downloadSpreadsheet, formatCurrency, formatNumber } from '../lib/utils';

type ReportData = {
  columns: { key: string; label: string; align?: 'left' | 'right' | 'center' }[];
  rows: Record<string, unknown>[];
};

const REPORTS = [
  {
    key: 'sales_summary',
    name: 'Sales summary',
    description: 'Monthly billed, collected and outstanding revenue.',
    category: 'Sales',
    icon: BarChart3,
  },
  {
    key: 'product_sales',
    name: 'Product performance',
    description: 'Units sold and revenue contribution per SKU.',
    category: 'Sales',
    icon: ShoppingCart,
  },
  {
    key: 'customer_ledger',
    name: 'Customer ledger',
    description: 'Billed, paid and outstanding balances per customer.',
    category: 'Sales',
    icon: Users,
  },
  {
    key: 'tax_summary',
    name: 'Tax summary (GST)',
    description: 'Taxable value and output tax per invoice.',
    category: 'Accounting',
    icon: Receipt,
  },
  {
    key: 'purchase_summary',
    name: 'Purchase summary',
    description: 'Monthly supplier spend, input tax and invoice counts.',
    category: 'Purchasing',
    icon: Truck,
  },
  {
    key: 'vendor_ledger',
    name: 'Vendor ledger',
    description: 'Billed, paid and outstanding payables per vendor.',
    category: 'Purchasing',
    icon: Wallet,
  },
  {
    key: 'inventory_valuation',
    name: 'Inventory valuation',
    description: 'On-hand quantity and stock value at cost.',
    category: 'Inventory',
    icon: Boxes,
  },
  {
    key: 'low_stock',
    name: 'Low stock report',
    description: 'Every SKU below its reorder level with shortages.',
    category: 'Inventory',
    icon: PackageSearch,
  },
  {
    key: 'stock_ledger',
    name: 'Stock movement ledger',
    description: 'Every stock in, out and transfer with references.',
    category: 'Inventory',
    icon: ScrollText,
  },
  {
    key: 'payroll_cost',
    name: 'Payroll cost',
    description: 'Gross, deductions and net pay per employee.',
    category: 'HR',
    icon: Users,
  },
];

export default function Reports() {
  const { settings } = useSettings();
  const { canExport } = { canExport: usePermission('reports.export').writable };
  const [selected, setSelected] = useState(REPORTS[0].key);
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const currency = settings?.currency ?? 'USD';

  const active = useMemo(() => REPORTS.find((r) => r.key === selected)!, [selected]);

  const load = async (key: string) => {
    setSelected(key);
    setLoading(true);
    try {
      const result = await api<ReportData>('/api/system', { params: { resource: 'reports', report: key } });
      setData(result);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to build the report');
    } finally {
      setLoading(false);
    }
  };

  const columns: DataTableColumn<Record<string, unknown>>[] = useMemo(() => {
    if (!data) return [];
    return data.columns.map((col) => ({
      key: col.key,
      header: col.label,
      align: col.align,
      render: (row: Record<string, unknown>) => {
        const value = row[col.key];
        if (typeof value === 'number') {
          return (
            <span className="tabular">
              {col.label.toLowerCase().match(/value|total|amount|revenue|spend|billed|paid|outstanding|cost|tax|pay|balance|subtotal|net|gross|deduction|allowance|hra|basic/)
                ? formatCurrency(value, currency)
                : formatNumber(value, 2)}
            </span>
          );
        }
        return String(value ?? '—');
      },
    }));
  }, [data, currency]);

  const exportCsv = () => {
    if (!data) return;
    downloadCSV(`vertex-${active.key}-${new Date().toISOString().slice(0, 10)}`, data.rows);
  };
  const exportExcel = () => {
    if (!data) return;
    downloadSpreadsheet(`vertex-${active.key}-${new Date().toISOString().slice(0, 10)}`, data.rows, active.name);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports"
        description="Exportable operational and statutory reports for every module — CSV, Excel and print-to-PDF."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={!canExport || !data} onClick={exportCsv}>
              <Download /> CSV
            </Button>
            <Button variant="outline" size="sm" disabled={!canExport || !data} onClick={exportExcel}>
              <FileSpreadsheet /> Excel
            </Button>
            <Button variant="outline" size="sm" disabled={!data} onClick={() => window.print()}>
              <Printer /> PDF
            </Button>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {REPORTS.map((report) => (
          <button
            key={report.key}
            onClick={() => load(report.key)}
            className={`rounded-lg border p-4 text-left transition-colors ${
              selected === report.key
                ? 'border-primary bg-primary/5 ring-1 ring-primary/40'
                : 'bg-card hover:bg-accent/60'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <report.icon className="h-4 w-4 text-primary" />
              {selected === report.key && <Badge variant="default">Active</Badge>}
            </div>
            <p className="mt-2 text-sm font-medium">{report.name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{report.description}</p>
          </button>
        ))}
      </div>

      <Card className="print-page">
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-2 p-5">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : (
            <DataTable
              columns={columns}
              data={data?.rows ?? []}
              loading={false}
              searchable
              searchPlaceholder="Search within the report…"
              pageSize={25}
              emptyTitle="No data for this report"
              emptyDescription="Post transactions in the related module and the report will populate automatically."
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
