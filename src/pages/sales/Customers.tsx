import { useState } from 'react';
import { z } from 'zod';
import { BookOpen, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { EntityDialog } from '../../components/EntityDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/button';
import { StatusBadge } from '../../components/StatusBadge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Skeleton } from '../../components/ui/skeleton';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatCurrency, formatDate } from '../../lib/utils';

type Customer = {
  id: number;
  code: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  tax_id: string;
  credit_limit: number;
  opening_balance: number;
  segment: string;
  owner: string;
  status: string;
  billed: number;
  paid: number;
  outstanding: number;
};

type LedgerRow = {
  id: number;
  invoice_no: string;
  invoice_date: string;
  due_date: string;
  status: string;
  total: number;
  paid: number;
  outstanding: number;
  running_balance: number;
};

const schema = z.object({
  code: z.string().min(2, 'Enter a customer code'),
  name: z.string().min(2, 'Enter a customer name'),
  email: z.string().email('Enter a valid email address'),
  phone: z.string().optional(),
  city: z.string().optional(),
  country: z.string().optional(),
  tax_id: z.string().optional(),
  credit_limit: z.coerce.number().min(0, 'Credit limit cannot be negative'),
  opening_balance: z.coerce.number().optional(),
  segment: z.string().optional(),
  owner: z.string().optional(),
  status: z.string().optional(),
});

const empty = {
  code: '',
  name: '',
  email: '',
  phone: '',
  city: '',
  country: '',
  tax_id: '',
  credit_limit: '0',
  opening_balance: '0',
  segment: 'Standard',
  owner: '',
  status: 'active',
};

export default function Customers() {
  const { data, loading, reload } = useApiResource<Customer[]>('/api/sales', { resource: 'customers' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('sales.manage');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState<Customer | null>(null);
  const [ledgerFor, setLedgerFor] = useState<Customer | null>(null);
  const [ledger, setLedger] = useState<LedgerRow[] | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const fields = [
    { name: 'code', label: 'Code', type: 'text' as const, required: true, placeholder: 'C-1001' },
    { name: 'name', label: 'Customer name', type: 'text' as const, required: true, colSpan: 2 as const },
    { name: 'email', label: 'Email', type: 'text' as const, required: true },
    { name: 'phone', label: 'Phone', type: 'text' as const },
    { name: 'city', label: 'City', type: 'text' as const },
    { name: 'country', label: 'Country', type: 'text' as const },
    { name: 'tax_id', label: 'Tax ID', type: 'text' as const },
    { name: 'segment', label: 'Segment', type: 'text' as const },
    {
      name: 'credit_limit',
      label: 'Credit limit',
      type: 'number' as const,
      required: true,
      min: 0,
      step: 0.01,
    },
    { name: 'opening_balance', label: 'Opening balance', type: 'number' as const, step: 0.01 },
    {
      name: 'status',
      label: 'Status',
      type: 'select' as const,
      options: [
        { value: 'active', label: 'Active' },
        { value: 'inactive', label: 'Inactive' },
        { value: 'on_hold', label: 'On hold' },
      ],
    },
    { name: 'owner', label: 'Account owner', type: 'text' as const },
  ];

  const submit = async (values: Record<string, unknown>) => {
    const payload = {
      ...values,
      credit_limit: Number(values.credit_limit),
      opening_balance: Number(values.opening_balance ?? 0),
    };
    if (editing) {
      await api('/api/sales', { method: 'PUT', params: { resource: 'customers' }, body: { id: editing.id, ...payload } });
      toast.success('Customer updated');
    } else {
      await api('/api/sales', { method: 'POST', params: { resource: 'customers' }, body: payload });
      toast.success('Customer created');
    }
    setOpen(false);
    reload();
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/sales', { method: 'DELETE', params: { resource: 'customers' }, body: { id: deleting.id } });
      toast.success('Customer deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete customer');
    }
  };

  const openLedger = async (customer: Customer) => {
    setLedgerFor(customer);
    setLedgerLoading(true);
    setLedger(null);
    try {
      const result = await api<{ ledger: LedgerRow[] }>('/api/sales', {
        params: { resource: 'customer_ledger', customer_id: customer.id },
      });
      setLedger(result.ledger);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load ledger');
    } finally {
      setLedgerLoading(false);
    }
  };

  const columns: DataTableColumn<Customer>[] = [
    { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    {
      key: 'name',
      header: 'Customer',
      render: (r) => (
        <div className="min-w-[200px]">
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">{r.email}</p>
        </div>
      ),
    },
    { key: 'city', header: 'City' },
    { key: 'segment', header: 'Segment', render: (r) => <span className="capitalize">{r.segment}</span> },
    {
      key: 'billed',
      header: 'Billed',
      align: 'right',
      render: (r) => formatCurrency(r.billed, settings?.currency),
    },
    {
      key: 'paid',
      header: 'Paid',
      align: 'right',
      render: (r) => formatCurrency(r.paid, settings?.currency),
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      render: (r) => (
        <span className={Number(r.outstanding) > 0 ? 'font-semibold text-warning' : ''}>
          {formatCurrency(r.outstanding, settings?.currency)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      sortable: false,
      render: (r) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="icon-sm" onClick={() => openLedger(r)} aria-label="View ledger">
            <BookOpen />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={!writable}
            onClick={() => {
              setEditing(r);
              setOpen(true);
            }}
            aria-label="Edit customer"
          >
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete customer">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        description="Customer master with credit limits, outstanding balances and a running ledger."
        actions={
          <Button
            disabled={!writable}
            title={reason ?? undefined}
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus /> New customer
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['code', 'name', 'email', 'city']}
        searchPlaceholder="Search customers…"
        filters={[
          {
            key: 'segment',
            label: 'Segment',
            options: Array.from(new Set((data ?? []).map((c) => c.segment).filter(Boolean))).map((s) => ({
              value: s,
              label: s,
            })),
          },
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Inactive' },
              { value: 'on_hold', label: 'On hold' },
            ],
          },
        ]}
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? 'Edit customer' : 'New customer'}
        fields={fields}
        schema={schema}
        initial={
          editing
            ? {
                code: editing.code,
                name: editing.name,
                email: editing.email,
                phone: editing.phone ?? '',
                city: editing.city ?? '',
                country: editing.country ?? '',
                tax_id: editing.tax_id ?? '',
                segment: editing.segment ?? '',
                credit_limit: String(editing.credit_limit ?? 0),
                opening_balance: String(editing.opening_balance ?? 0),
                status: editing.status ?? 'active',
                owner: editing.owner ?? '',
              }
            : empty
        }
        onSubmit={submit}
        submitLabel={editing ? 'Save changes' : 'Create customer'}
        wide
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description="Customers with invoices cannot be deleted. This action is written to the audit log."
        confirmLabel="Delete customer"
        destructive
        onConfirm={remove}
      />

      <Dialog open={Boolean(ledgerFor)} onOpenChange={(v) => !v && setLedgerFor(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Customer ledger — {ledgerFor?.name}</DialogTitle>
            <DialogDescription>
              Running balance of every invoice raised for this account.
            </DialogDescription>
          </DialogHeader>
          {ledgerLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : (
            <div className="max-h-[420px] overflow-auto scrollbar-thin rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Paid</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(ledger ?? []).map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono text-xs">{row.invoice_no}</TableCell>
                      <TableCell>{formatDate(row.invoice_date)}</TableCell>
                      <TableCell>
                        <StatusBadge status={row.status} />
                      </TableCell>
                      <TableCell className="text-right tabular">{formatCurrency(row.total, settings?.currency)}</TableCell>
                      <TableCell className="text-right tabular">{formatCurrency(row.paid, settings?.currency)}</TableCell>
                      <TableCell className="text-right tabular font-medium">
                        {formatCurrency(row.running_balance, settings?.currency)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {(ledger ?? []).length === 0 && (
                    <TableRow>
                      <TableCell colSpan={6} className="h-32 text-center text-sm text-muted-foreground">
                        No invoices have been raised for this customer.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {!writable && (
        <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-2 text-sm text-warning">
          <Users className="h-4 w-4" />
          {reason ?? 'Read-only access.'}
        </div>
      )}
    </div>
  );
}
