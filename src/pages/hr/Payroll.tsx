import { useMemo, useState } from 'react';
import { z } from 'zod';
import { Calculator, Download, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { EntityDialog } from '../../components/EntityDialog';
import { Button } from '../../components/ui/button';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { downloadCSV, formatCurrency, formatNumber } from '../../lib/utils';

type Slip = {
  id: number;
  employee_id: number;
  period: string;
  basic: number;
  hra: number;
  allowances: number;
  deductions: number;
  tax: number;
  net: number;
  status: string;
  paid_on: string | null;
  employees?: { name: string; code: string; department: string; designation: string };
};

const schema = z.object({
  period: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Use the format YYYY-MM, for example 2026-12'),
});

export default function Payroll() {
  const { data, loading, reload } = useApiResource<Slip[]>('/api/hr', { resource: 'payroll_slips' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('hr.payroll');
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));

  const totals = useMemo(() => {
    const rows = data ?? [];
    return {
      employees: rows.length,
      gross: rows.reduce((acc, r) => acc + Number(r.basic) + Number(r.hra) + Number(r.allowances), 0),
      deductions: rows.reduce((acc, r) => acc + Number(r.deductions) + Number(r.tax), 0),
      net: rows.reduce((acc, r) => acc + Number(r.net), 0),
    };
  }, [data]);

  const generate = async (values: Record<string, unknown>) => {
    const result = await api<{ period: string; employees: number; total: number }>('/api/hr', {
      method: 'POST',
      params: { resource: 'generate_payroll' },
      body: { period: values.period },
    });
    toast.success(`Payroll generated for ${result.employees} employees`);
    setOpen(false);
    reload();
  };

  const markPaid = async (slip: Slip) => {
    try {
      await api('/api/hr', {
        method: 'PUT',
        params: { resource: 'payroll_slips' },
        body: { id: slip.id, status: 'paid', paid_on: new Date().toISOString().slice(0, 10) },
      });
      toast.success('Salary slip marked as paid');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update slip');
    }
  };

  const exportCsv = () => {
    downloadCSV(
      `vertex-payroll-${new Date().toISOString().slice(0, 10)}`,
      (data ?? []).map((r) => ({
        Code: r.employees?.code,
        Employee: r.employees?.name,
        Department: r.employees?.department,
        Period: r.period,
        Basic: r.basic,
        HRA: r.hra,
        Allowances: r.allowances,
        Deductions: r.deductions,
        Tax: r.tax,
        'Net Pay': r.net,
        Status: r.status,
      })),
    );
  };

  const columns: DataTableColumn<Slip>[] = [
    { key: 'period', header: 'Period', render: (r) => <span className="font-mono text-xs">{r.period}</span> },
    {
      key: 'employee',
      header: 'Employee',
      value: (r) => r.employees?.name,
      render: (r) => (
        <div className="min-w-[180px]">
          <p className="font-medium">{r.employees?.name}</p>
          <p className="text-xs text-muted-foreground">
            {r.employees?.code} · {r.employees?.department}
          </p>
        </div>
      ),
    },
    { key: 'basic', header: 'Basic', align: 'right', render: (r) => formatCurrency(r.basic, settings?.currency) },
    { key: 'hra', header: 'HRA', align: 'right', render: (r) => formatCurrency(r.hra, settings?.currency) },
    {
      key: 'allowances',
      header: 'Allowances',
      align: 'right',
      render: (r) => formatCurrency(r.allowances, settings?.currency),
    },
    {
      key: 'deductions',
      header: 'Deductions',
      align: 'right',
      render: (r) => formatCurrency(Number(r.deductions) + Number(r.tax), settings?.currency),
    },
    {
      key: 'net',
      header: 'Net pay',
      align: 'right',
      render: (r) => (
        <span className="font-semibold">{formatCurrency(r.net, settings?.currency)}</span>
      ),
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      sortable: false,
      render: (r) =>
        r.status !== 'paid' ? (
          <Button variant="outline" size="sm" disabled={!writable} onClick={() => markPaid(r)}>
            <Wallet /> Mark paid
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Payroll"
        description="Monthly salary slips with statutory deductions, cost summary and export."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={exportCsv}>
              <Download /> CSV
            </Button>
            <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
              <Calculator /> Generate payroll
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-4">
        {[
          { label: 'Slips', value: formatNumber(totals.employees) },
          { label: 'Gross pay', value: formatCurrency(totals.gross, settings?.currency) },
          { label: 'Deductions', value: formatCurrency(totals.deductions, settings?.currency) },
          { label: 'Net pay', value: formatCurrency(totals.net, settings?.currency) },
        ].map((item) => (
          <div key={item.label} className="rounded-lg border bg-card px-4 py-3 shadow-sm">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {item.label}
            </p>
            <p className="mt-1 text-xl font-semibold tabular">{loading ? '—' : item.value}</p>
          </div>
        ))}
      </div>

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['employee', 'period']}
        searchPlaceholder="Search salary slips…"
        filters={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'pending', label: 'Pending' },
              { value: 'paid', label: 'Paid' },
            ],
          },
        ]}
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title="Generate payroll"
        description="Creates salary slips for every active employee for the selected period."
        fields={[
          {
            name: 'period',
            label: 'Payroll period',
            type: 'text',
            required: true,
            hint: 'Format YYYY-MM, for example 2026-12',
          },
        ]}
        schema={schema}
        initial={{ period }}
        onSubmit={generate}
        submitLabel="Generate payroll"
      />
    </div>
  );
}
