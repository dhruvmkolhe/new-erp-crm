import { useMemo, useState } from 'react';
import { z } from 'zod';
import { CalendarCheck, CheckCheck, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { EntityDialog } from '../../components/EntityDialog';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { formatDate, formatNumber, todayISO } from '../../lib/utils';

type Attendance = {
  id: number;
  employee_id: number;
  work_date: string;
  status: string;
  check_in: string;
  check_out: string;
  hours: number;
  notes: string;
  employees?: { name: string; code: string; department: string };
};

type Employee = { id: number; name: string; code: string; department: string };

const schema = z.object({
  employee_id: z.string().min(1, 'Select an employee'),
  work_date: z.string().min(1, 'Select a date'),
  status: z.enum(['present', 'absent', 'late', 'half_day', 'on_leave', 'holiday']),
  check_in: z.string().optional(),
  check_out: z.string().optional(),
  hours: z.coerce.number().min(0).max(24, 'Hours must be between 0 and 24'),
  notes: z.string().optional(),
});

export default function Attendance() {
  const { data, loading, reload } = useApiResource<Attendance[]>('/api/hr', { resource: 'attendance' });
  const employees = useApiResource<Employee[]>('/api/hr', { resource: 'employees' });
  const { writable, reason } = usePermission('hr.manage');
  const [open, setOpen] = useState(false);

  const employeeOptions = useMemo(
    () => (employees.data ?? []).map((e) => ({ value: String(e.id), label: `${e.code} — ${e.name}` })),
    [employees.data],
  );

  const summary = useMemo(() => {
    const rows = data ?? [];
    return {
      total: rows.length,
      present: rows.filter((r) => r.status === 'present').length,
      absent: rows.filter((r) => r.status === 'absent').length,
      leave: rows.filter((r) => r.status === 'on_leave').length,
      hours: rows.reduce((acc, r) => acc + Number(r.hours || 0), 0),
    };
  }, [data]);

  const submit = async (values: Record<string, unknown>) => {
    await api('/api/hr', {
      method: 'POST',
      params: { resource: 'attendance' },
      body: {
        employee_id: Number(values.employee_id),
        work_date: values.work_date,
        status: values.status,
        check_in: values.check_in || null,
        check_out: values.check_out || null,
        hours: Number(values.hours),
        notes: values.notes || '',
      },
    });
    toast.success('Attendance marked');
    setOpen(false);
    reload();
  };

  const columns: DataTableColumn<Attendance>[] = [
    { key: 'work_date', header: 'Date', render: (r) => formatDate(r.work_date) },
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
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'check_in', header: 'In', render: (r) => r.check_in || '—' },
    { key: 'check_out', header: 'Out', render: (r) => r.check_out || '—' },
    { key: 'hours', header: 'Hours', align: 'right', render: (r) => formatNumber(r.hours, 1) },
    { key: 'notes', header: 'Notes' },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Attendance"
        description="Daily attendance register with working hours, lateness and leave capture."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <Plus /> Mark attendance
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: 'Records', value: summary.total },
          { label: 'Present', value: summary.present },
          { label: 'Absent', value: summary.absent },
          { label: 'On leave', value: summary.leave },
          { label: 'Hours logged', value: formatNumber(summary.hours, 1) },
        ].map((item) => (
          <Card key={item.label}>
            <CardContent className="p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {item.label}
              </p>
              <p className="mt-1 text-xl font-semibold tabular">{loading ? '—' : item.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['employee', 'status', 'notes']}
        searchPlaceholder="Search attendance…"
        filters={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'present', label: 'Present' },
              { value: 'absent', label: 'Absent' },
              { value: 'late', label: 'Late' },
              { value: 'half_day', label: 'Half day' },
              { value: 'on_leave', label: 'On leave' },
            ],
          },
        ]}
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title="Mark attendance"
        fields={[
          { name: 'employee_id', label: 'Employee', type: 'select', required: true, options: employeeOptions },
          { name: 'work_date', label: 'Date', type: 'date', required: true },
          {
            name: 'status',
            label: 'Status',
            type: 'select',
            required: true,
            options: [
              { value: 'present', label: 'Present' },
              { value: 'absent', label: 'Absent' },
              { value: 'late', label: 'Late' },
              { value: 'half_day', label: 'Half day' },
              { value: 'on_leave', label: 'On leave' },
              { value: 'holiday', label: 'Holiday' },
            ],
          },
          { name: 'check_in', label: 'Check in', type: 'text', placeholder: '09:15' },
          { name: 'check_out', label: 'Check out', type: 'text', placeholder: '18:30' },
          { name: 'hours', label: 'Hours worked', type: 'number', required: true, min: 0, max: 24, step: 0.5 },
          { name: 'notes', label: 'Notes', type: 'textarea', colSpan: 2 },
        ]}
        schema={schema}
        initial={{
          employee_id: '',
          work_date: todayISO(),
          status: 'present',
          check_in: '09:00',
          check_out: '18:00',
          hours: '8',
          notes: '',
        }}
        onSubmit={submit}
        submitLabel="Mark attendance"
        wide
      />

      {!writable && (
        <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-2 text-sm text-warning">
          <CheckCheck className="h-4 w-4" />
          {reason ?? 'Read-only access.'}
        </div>
      )}
    </div>
  );
}
