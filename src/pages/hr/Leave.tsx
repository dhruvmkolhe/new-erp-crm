import { useMemo, useState } from 'react';
import { z } from 'zod';
import { CalendarOff, Check, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { EntityDialog } from '../../components/EntityDialog';
import { Button } from '../../components/ui/button';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { formatDate, formatNumber, todayISO } from '../../lib/utils';

type Leave = {
  id: number;
  employee_id: number;
  leave_type: string;
  start_date: string;
  end_date: string;
  days: number;
  status: string;
  reason: string;
  applied_on: string;
  employees?: { name: string; code: string; department: string };
};

type Employee = { id: number; name: string; code: string };

const schema = z.object({
  employee_id: z.string().min(1, 'Select an employee'),
  leave_type: z.enum(['annual', 'sick', 'casual', 'unpaid', 'maternity', 'compensatory']),
  start_date: z.string().min(1, 'Select a start date'),
  end_date: z.string().min(1, 'Select an end date'),
  days: z.coerce.number().min(0.5, 'Enter the number of days'),
  reason: z.string().optional(),
});

export default function Leave() {
  const { data, loading, reload } = useApiResource<Leave[]>('/api/hr', { resource: 'leave_requests' });
  const employees = useApiResource<Employee[]>('/api/hr', { resource: 'employees' });
  const { writable, reason } = usePermission('hr.manage');
  const [open, setOpen] = useState(false);

  const employeeOptions = useMemo(
    () => (employees.data ?? []).map((e) => ({ value: String(e.id), label: `${e.code} — ${e.name}` })),
    [employees.data],
  );

  const stats = useMemo(() => {
    const rows = data ?? [];
    return {
      pending: rows.filter((r) => r.status === 'pending').length,
      approved: rows.filter((r) => r.status === 'approved').length,
      days: rows.filter((r) => r.status === 'approved').reduce((acc, r) => acc + Number(r.days || 0), 0),
    };
  }, [data]);

  const submit = async (values: Record<string, unknown>) => {
    await api('/api/hr', {
      method: 'POST',
      params: { resource: 'leave_requests' },
      body: {
        employee_id: Number(values.employee_id),
        leave_type: values.leave_type,
        start_date: values.start_date,
        end_date: values.end_date,
        days: Number(values.days),
        reason: values.reason || '',
        applied_on: todayISO(),
        status: 'pending',
      },
    });
    toast.success('Leave request submitted');
    setOpen(false);
    reload();
  };

  const decide = async (leave: Leave, status: 'approved' | 'rejected') => {
    try {
      await api('/api/hr', {
        method: 'PUT',
        params: { resource: 'leave_requests' },
        body: { id: leave.id, status },
      });
      toast.success(`Leave ${status}`);
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update request');
    }
  };

  const columns: DataTableColumn<Leave>[] = [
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
    { key: 'leave_type', header: 'Type', render: (r) => <span className="capitalize">{r.leave_type}</span> },
    { key: 'start_date', header: 'From', render: (r) => formatDate(r.start_date) },
    { key: 'end_date', header: 'To', render: (r) => formatDate(r.end_date) },
    { key: 'days', header: 'Days', align: 'right', render: (r) => formatNumber(r.days, 1) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'reason', header: 'Reason' },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      sortable: false,
      render: (r) =>
        r.status === 'pending' ? (
          <div className="flex justify-end gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              disabled={!writable}
              onClick={() => decide(r, 'approved')}
              aria-label="Approve leave"
            >
              <Check className="text-success" />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              disabled={!writable}
              onClick={() => decide(r, 'rejected')}
              aria-label="Reject leave"
            >
              <X className="text-destructive" />
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Leave management"
        description="Leave requests with approval workflow and leave liability tracking."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <Plus /> New request
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Pending approval', value: stats.pending },
          { label: 'Approved requests', value: stats.approved },
          { label: 'Approved days', value: formatNumber(stats.days, 1) },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-lg border bg-card px-4 py-3 shadow-sm"
          >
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
        searchKeys={['employee', 'leave_type', 'reason']}
        searchPlaceholder="Search leave requests…"
        filters={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'pending', label: 'Pending' },
              { value: 'approved', label: 'Approved' },
              { value: 'rejected', label: 'Rejected' },
            ],
          },
          {
            key: 'leave_type',
            label: 'Type',
            options: ['annual', 'sick', 'casual', 'unpaid', 'maternity', 'compensatory'].map((t) => ({
              value: t,
              label: t.charAt(0).toUpperCase() + t.slice(1),
            })),
          },
        ]}
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title="New leave request"
        fields={[
          { name: 'employee_id', label: 'Employee', type: 'select', required: true, options: employeeOptions },
          {
            name: 'leave_type',
            label: 'Leave type',
            type: 'select',
            required: true,
            options: ['annual', 'sick', 'casual', 'unpaid', 'maternity', 'compensatory'].map((t) => ({
              value: t,
              label: t.charAt(0).toUpperCase() + t.slice(1),
            })),
          },
          { name: 'start_date', label: 'From', type: 'date', required: true },
          { name: 'end_date', label: 'To', type: 'date', required: true },
          { name: 'days', label: 'Number of days', type: 'number', required: true, min: 0.5, step: 0.5 },
          { name: 'reason', label: 'Reason', type: 'textarea', colSpan: 2 },
        ]}
        schema={schema}
        initial={{
          employee_id: '',
          leave_type: 'annual',
          start_date: todayISO(),
          end_date: todayISO(),
          days: '1',
          reason: '',
        }}
        onSubmit={submit}
        submitLabel="Submit request"
        wide
      />

      {!writable && (
        <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-2 text-sm text-warning">
          <CalendarOff className="h-4 w-4" />
          {reason ?? 'Read-only access.'}
        </div>
      )}
    </div>
  );
}
