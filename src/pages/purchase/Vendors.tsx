import { useState } from 'react';
import { z } from 'zod';
import { Pencil, Plus, Star, Trash2, Truck } from 'lucide-react';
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
import { formatCurrency, formatNumber } from '../../lib/utils';

type Vendor = {
  id: number;
  code: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  tax_id: string;
  terms: string;
  rating: number;
  opening_balance: number;
  status: string;
  billed: number;
  paid: number;
  outstanding: number;
};

const schema = z.object({
  code: z.string().min(2, 'Enter a vendor code'),
  name: z.string().min(2, 'Enter a vendor name'),
  email: z.string().email('Enter a valid email address'),
  phone: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  country: z.string().optional(),
  tax_id: z.string().optional(),
  terms: z.string().optional(),
  rating: z.coerce.number().min(0).max(5, 'Rating must be between 0 and 5'),
  opening_balance: z.coerce.number().optional(),
  status: z.string().optional(),
});

const empty = {
  code: '',
  name: '',
  email: '',
  phone: '',
  address: '',
  city: '',
  country: '',
  tax_id: '',
  terms: 'Net 30',
  rating: '4',
  opening_balance: '0',
  status: 'active',
};

export default function Vendors() {
  const { data, loading, reload } = useApiResource<Vendor[]>('/api/purchase', { resource: 'vendors' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('purchase.manage');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [deleting, setDeleting] = useState<Vendor | null>(null);

  const fields = [
    { name: 'code', label: 'Code', type: 'text' as const, required: true, placeholder: 'V-1001' },
    { name: 'name', label: 'Vendor name', type: 'text' as const, required: true, colSpan: 2 as const },
    { name: 'email', label: 'Email', type: 'text' as const, required: true },
    { name: 'phone', label: 'Phone', type: 'text' as const },
    { name: 'address', label: 'Address', type: 'text' as const, colSpan: 2 as const },
    { name: 'city', label: 'City', type: 'text' as const },
    { name: 'country', label: 'Country', type: 'text' as const },
    { name: 'tax_id', label: 'Tax ID', type: 'text' as const },
    {
      name: 'terms',
      label: 'Payment terms',
      type: 'select' as const,
      options: ['Net 15', 'Net 30', 'Net 45', 'Net 60', 'On delivery'].map((t) => ({ value: t, label: t })),
    },
    { name: 'rating', label: 'Rating (0-5)', type: 'number' as const, required: true, min: 0, max: 5, step: 0.1 },
    { name: 'opening_balance', label: 'Opening balance', type: 'number' as const, step: 0.01 },
    {
      name: 'status',
      label: 'Status',
      type: 'select' as const,
      options: [
        { value: 'active', label: 'Active' },
        { value: 'inactive', label: 'Inactive' },
        { value: 'blocked', label: 'Blocked' },
      ],
    },
  ];

  const submit = async (values: Record<string, unknown>) => {
    const payload = { ...values, rating: Number(values.rating), opening_balance: Number(values.opening_balance ?? 0) };
    if (editing) {
      await api('/api/purchase', { method: 'PUT', params: { resource: 'vendors' }, body: { id: editing.id, ...payload } });
      toast.success('Vendor updated');
    } else {
      await api('/api/purchase', { method: 'POST', params: { resource: 'vendors' }, body: payload });
      toast.success('Vendor created');
    }
    setOpen(false);
    reload();
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/purchase', { method: 'DELETE', params: { resource: 'vendors' }, body: { id: deleting.id } });
      toast.success('Vendor deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete vendor');
    }
  };

  const columns: DataTableColumn<Vendor>[] = [
    { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    {
      key: 'name',
      header: 'Vendor',
      render: (r) => (
        <div className="min-w-[200px]">
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">{r.email}</p>
        </div>
      ),
    },
    { key: 'city', header: 'Location' },
    { key: 'terms', header: 'Terms' },
    {
      key: 'rating',
      header: 'Rating',
      align: 'right',
      render: (r) => (
        <span className="inline-flex items-center gap-1">
          <Star className="h-3.5 w-3.5 fill-primary text-primary" />
          {formatNumber(r.rating, 1)}
        </span>
      ),
    },
    { key: 'billed', header: 'Billed', align: 'right', render: (r) => formatCurrency(r.billed, settings?.currency) },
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
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={!writable}
            onClick={() => {
              setEditing(r);
              setOpen(true);
            }}
            aria-label="Edit vendor"
          >
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete vendor">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Vendors"
        description="Supplier master with payment terms, performance ratings and payable balances."
        actions={
          <Button
            disabled={!writable}
            title={reason ?? undefined}
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus /> New vendor
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['code', 'name', 'email', 'city']}
        searchPlaceholder="Search vendors…"
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? 'Edit vendor' : 'New vendor'}
        fields={fields}
        schema={schema}
        initial={
          editing
            ? {
                code: editing.code,
                name: editing.name,
                email: editing.email,
                phone: editing.phone ?? '',
                address: '',
                city: editing.city ?? '',
                country: editing.country ?? '',
                tax_id: editing.tax_id ?? '',
                terms: editing.terms ?? 'Net 30',
                rating: String(editing.rating ?? 4),
                opening_balance: String(editing.opening_balance ?? 0),
                status: editing.status ?? 'active',
              }
            : empty
        }
        onSubmit={submit}
        submitLabel={editing ? 'Save changes' : 'Create vendor'}
        wide
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description="Vendors referenced by purchase orders or bills cannot be deleted."
        confirmLabel="Delete vendor"
        destructive
        onConfirm={remove}
      />

      {!writable && (
        <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-2 text-sm text-warning">
          <Truck className="h-4 w-4" />
          {reason ?? 'Read-only access.'}
        </div>
      )}
    </div>
  );
}
