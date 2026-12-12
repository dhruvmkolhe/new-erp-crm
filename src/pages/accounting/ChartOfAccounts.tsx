import { useMemo, useState } from 'react';
import { z } from 'zod';
import { BookOpen, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { EntityDialog } from '../../components/EntityDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatCurrency, titleCase } from '../../lib/utils';

type Account = {
  id: number;
  code: string;
  name: string;
  type: string;
  group_name: string;
  is_system: boolean;
  active: boolean;
  debit: number;
  credit: number;
  balance: number;
};

const schema = z.object({
  code: z.string().min(2, 'Enter an account code'),
  name: z.string().min(2, 'Enter an account name'),
  type: z.enum(['asset', 'liability', 'equity', 'income', 'expense']),
  group_name: z.string().optional(),
  active: z.boolean().optional(),
});

const empty = { code: '', name: '', type: 'asset', group_name: '', active: true };

export default function ChartOfAccounts() {
  const { data, loading, reload } = useApiResource<Account[]>('/api/accounting', { resource: 'accounts' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('accounting.manage');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);

  const groups = useMemo(() => Array.from(new Set((data ?? []).map((a) => a.type))).sort(), [data]);

  const submit = async (values: Record<string, unknown>) => {
    if (editing) {
      await api('/api/accounting', {
        method: 'PUT',
        params: { resource: 'account' },
        body: { id: editing.id, ...values },
      });
      toast.success('Account updated');
    } else {
      await api('/api/accounting', { method: 'POST', params: { resource: 'account' }, body: values });
      toast.success('Account created');
    }
    setOpen(false);
    reload();
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/accounting', { method: 'DELETE', params: { resource: 'account' }, body: { id: deleting.id } });
      toast.success('Account deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete account');
    }
  };

  const columns: DataTableColumn<Account>[] = [
    { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'name', header: 'Account', render: (r) => <span className="font-medium">{r.name}</span> },
    {
      key: 'type',
      header: 'Type',
      render: (r) => (
        <Badge
          variant={
            r.type === 'asset'
              ? 'info'
              : r.type === 'liability'
                ? 'warning'
                : r.type === 'income'
                  ? 'success'
                  : r.type === 'expense'
                    ? 'destructive'
                    : 'muted'
          }
        >
          {titleCase(r.type)}
        </Badge>
      ),
    },
    { key: 'group_name', header: 'Group' },
    { key: 'debit', header: 'Debits', align: 'right', render: (r) => formatCurrency(r.debit, settings?.currency) },
    { key: 'credit', header: 'Credits', align: 'right', render: (r) => formatCurrency(r.credit, settings?.currency) },
    {
      key: 'balance',
      header: 'Balance',
      align: 'right',
      render: (r) => (
        <span className="font-medium">
          {formatCurrency(r.balance, settings?.currency)}
        </span>
      ),
    },
    { key: 'active', header: 'Status', render: (r) => (r.active ? <Badge variant="success">Active</Badge> : <Badge variant="muted">Inactive</Badge>) },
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
            aria-label="Edit account"
          >
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete account">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Chart of accounts"
        description="Structured double-entry account hierarchy with live balances from posted journals."
        actions={
          <Button
            disabled={!writable}
            title={reason ?? undefined}
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus /> New account
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['code', 'name', 'group_name']}
        searchPlaceholder="Search accounts…"
        filters={[
          {
            key: 'type',
            label: 'Type',
            options: groups.map((g) => ({ value: g, label: titleCase(g) })),
          },
        ]}
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? 'Edit account' : 'New account'}
        fields={[
          { name: 'code', label: 'Code', type: 'text', required: true, placeholder: '1200' },
          { name: 'name', label: 'Account name', type: 'text', required: true, colSpan: 2 },
          {
            name: 'type',
            label: 'Type',
            type: 'select',
            required: true,
            options: [
              { value: 'asset', label: 'Asset' },
              { value: 'liability', label: 'Liability' },
              { value: 'equity', label: 'Equity' },
              { value: 'income', label: 'Income' },
              { value: 'expense', label: 'Expense' },
            ],
          },
          { name: 'group_name', label: 'Group', type: 'text', placeholder: 'Current assets' },
          { name: 'active', label: 'Active', type: 'switch' },
        ]}
        schema={schema}
        initial={
          editing
            ? {
                code: editing.code,
                name: editing.name,
                type: editing.type,
                group_name: editing.group_name ?? '',
                active: editing.active,
              }
            : empty
        }
        onSubmit={submit}
        submitLabel={editing ? 'Save changes' : 'Create account'}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete account ${deleting?.code}?`}
        description="Accounts referenced by journal lines cannot be deleted."
        confirmLabel="Delete account"
        destructive
        onConfirm={remove}
      />

      {!writable && (
        <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-2 text-sm text-warning">
          <BookOpen className="h-4 w-4" />
          {reason ?? 'Read-only access.'}
        </div>
      )}
    </div>
  );
}
