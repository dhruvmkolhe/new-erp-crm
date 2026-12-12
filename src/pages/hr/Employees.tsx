import { useMemo, useState } from 'react';
import { z } from 'zod';
import { IdCard, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { EntityDialog } from '../../components/EntityDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/button';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatCurrency, formatDate, formatNumber } from '../../lib/utils';

type Employee = {
  id: number;
  code: string;
  name: string;
  email: string;
  phone: string;
  department: string;
  designation: string;
  date_joined: string;
  salary: number;
  status: string;
  manager: string;
  address: string;
  gender: string;
  attendance_days: number;
  present_days: number;
  last_net: number;
  last_period: string | null;
};

const schema = z.object({
  code: z.string().min(2, 'Enter an employee code'),
  name: z.string().min(2, 'Enter a name'),
  email: z.string().email('Enter a valid email address'),
  phone: z.string().optional(),
  department: z.string().min(1, 'Enter a department'),
  designation: z.string().min(1, 'Enter a designation'),
  date_joined: z.string().min(1, 'Select a joining date'),
  salary: z.coerce.number().min(0, 'Salary cannot be negative'),
  manager: z.string().optional(),
  address: z.string().optional(),
  gender: z.string().optional(),
  status: z.string().optional(),
});

const empty = {
  code: '',
  name: '',
  email: '',
  phone: '',
  department: '',
  designation: '',
  date_joined: new Date().toISOString().slice(0, 10),
  salary: '0',
  manager: '',
  address: '',
  gender: 'unspecified',
  status: 'active',
};

export default function Employees() {
  const { data, loading, reload } = useApiResource<Employee[]>('/api/hr', { resource: 'employees' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('hr.manage');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [deleting, setDeleting] = useState<Employee | null>(null);

  const departments = useMemo(
    () => Array.from(new Set((data ?? []).map((e) => e.department).filter(Boolean))).sort(),
    [data],
  );

  const submit = async (values: Record<string, unknown>) => {
    const payload = { ...values, salary: Number(values.salary) };
    if (editing) {
      await api('/api/hr', { method: 'PUT', params: { resource: 'employees' }, body: { id: editing.id, ...payload } });
      toast.success('Employee record updated');
    } else {
      await api('/api/hr', { method: 'POST', params: { resource: 'employees' }, body: payload });
      toast.success('Employee added');
    }
    setOpen(false);
    reload();
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/hr', { method: 'DELETE', params: { resource: 'employees' }, body: { id: deleting.id } });
      toast.success('Employee deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete employee');
    }
  };

  const columns: DataTableColumn<Employee>[] = [
    { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    {
      key: 'name',
      header: 'Employee',
      render: (r) => (
        <div className="min-w-[190px]">
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">{r.email}</p>
        </div>
      ),
    },
    { key: 'department', header: 'Department' },
    { key: 'designation', header: 'Designation' },
    { key: 'date_joined', header: 'Joined', render: (r) => formatDate(r.date_joined) },
    {
      key: 'salary',
      header: 'Annual salary',
      align: 'right',
      render: (r) => formatCurrency(r.salary, settings?.currency),
    },
    {
      key: 'attendance_days',
      header: 'Attendance',
      align: 'right',
      render: (r) => `${formatNumber(r.present_days)} / ${formatNumber(r.attendance_days)}`,
    },
    {
      key: 'last_net',
      header: 'Last net pay',
      align: 'right',
      render: (r) => formatCurrency(r.last_net, settings?.currency),
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      sortable: false,
      render: (r) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={!writable}
            onClick={() => {
              setEditing(r);
              setOpen(true);
            }}
            aria-label="Edit employee"
          >
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete employee">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Employees"
        description="Employee master with department, designation, compensation and attendance snapshot."
        actions={
          <Button
            disabled={!writable}
            title={reason ?? undefined}
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus /> New employee
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['code', 'name', 'email', 'department', 'designation']}
        searchPlaceholder="Search employees…"
        filters={[
          {
            key: 'department',
            label: 'Department',
            options: departments.map((d) => ({ value: d, label: d })),
          },
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'active', label: 'Active' },
              { value: 'on_leave', label: 'On leave' },
              { value: 'inactive', label: 'Inactive' },
            ],
          },
        ]}
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? 'Edit employee' : 'New employee'}
        fields={[
          { name: 'code', label: 'Employee code', type: 'text', required: true, placeholder: 'EMP-001' },
          { name: 'name', label: 'Full name', type: 'text', required: true },
          { name: 'email', label: 'Email', type: 'text', required: true },
          { name: 'phone', label: 'Phone', type: 'text' },
          { name: 'department', label: 'Department', type: 'text', required: true },
          { name: 'designation', label: 'Designation', type: 'text', required: true },
          { name: 'date_joined', label: 'Joining date', type: 'date', required: true },
          { name: 'salary', label: 'Annual salary', type: 'number', required: true, min: 0, step: 0.01 },
          {
            name: 'gender',
            label: 'Gender',
            type: 'select',
            options: [
              { value: 'unspecified', label: 'Unspecified' },
              { value: 'female', label: 'Female' },
              { value: 'male', label: 'Male' },
            ],
          },
          { name: 'manager', label: 'Reports to', type: 'text' },
          {
            name: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'active', label: 'Active' },
              { value: 'on_leave', label: 'On leave' },
              { value: 'inactive', label: 'Inactive' },
            ],
          },
          { name: 'address', label: 'Address', type: 'textarea', colSpan: 2 },
        ]}
        schema={schema}
        initial={
          editing
            ? {
                code: editing.code,
                name: editing.name,
                email: editing.email,
                phone: editing.phone ?? '',
                department: editing.department,
                designation: editing.designation,
                date_joined: editing.date_joined ?? '',
                salary: String(editing.salary ?? 0),
                manager: editing.manager ?? '',
                address: editing.address ?? '',
                gender: editing.gender ?? 'unspecified',
                status: editing.status ?? 'active',
              }
            : empty
        }
        onSubmit={submit}
        submitLabel={editing ? 'Save changes' : 'Add employee'}
        wide
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description="Employees with attendance, payroll or leave records cannot be deleted."
        confirmLabel="Delete employee"
        destructive
        onConfirm={remove}
      />

      {!writable && (
        <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-2 text-sm text-warning">
          <IdCard className="h-4 w-4" />
          {reason ?? 'Read-only access.'}
        </div>
      )}
    </div>
  );
}
