import { useState } from 'react';
import { z } from 'zod';
import { Pencil, Plus, Trash2, Warehouse } from 'lucide-react';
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

type WarehouseRow = {
  id: number;
  code: string;
  name: string;
  location: string;
  manager: string;
  phone: string;
  capacity: number;
  active: boolean;
  sku_count: number;
  units_on_hand: number;
  stock_value: number;
};

const schema = z.object({
  code: z.string().min(2, 'Enter a warehouse code'),
  name: z.string().min(2, 'Enter a warehouse name'),
  location: z.string().optional(),
  manager: z.string().optional(),
  phone: z.string().optional(),
  capacity: z.coerce.number().min(0, 'Capacity cannot be negative'),
  active: z.boolean().optional(),
});

const empty = { code: '', name: '', location: '', manager: '', phone: '', capacity: '1000', active: true };

export default function Warehouses() {
  const { data, loading, reload } = useApiResource<WarehouseRow[]>('/api/catalog', { resource: 'warehouses' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('inventory.manage');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<WarehouseRow | null>(null);
  const [deleting, setDeleting] = useState<WarehouseRow | null>(null);

  const fields = [
    { name: 'code', label: 'Code', type: 'text' as const, required: true, placeholder: 'WH-HYD' },
    { name: 'name', label: 'Warehouse name', type: 'text' as const, required: true, colSpan: 2 as const },
    { name: 'location', label: 'Location', type: 'text' as const, colSpan: 2 as const },
    { name: 'manager', label: 'Manager', type: 'text' as const },
    { name: 'phone', label: 'Phone', type: 'text' as const },
    { name: 'capacity', label: 'Capacity (units)', type: 'number' as const, required: true, min: 0 },
    { name: 'active', label: 'Operational', type: 'switch' as const },
  ];

  const submit = async (values: Record<string, unknown>) => {
    const payload = { ...values, capacity: Number(values.capacity) };
    if (editing) {
      await api('/api/catalog', { method: 'PUT', params: { resource: 'warehouses' }, body: { id: editing.id, ...payload } });
      toast.success('Warehouse updated');
    } else {
      await api('/api/catalog', { method: 'POST', params: { resource: 'warehouses' }, body: payload });
      toast.success('Warehouse created');
    }
    setOpen(false);
    reload();
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/catalog', { method: 'DELETE', params: { resource: 'warehouses' }, body: { id: deleting.id } });
      toast.success('Warehouse deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete warehouse');
    }
  };

  const columns: DataTableColumn<WarehouseRow>[] = [
    { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    {
      key: 'name',
      header: 'Warehouse',
      render: (r) => (
        <div className="min-w-[200px]">
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">{r.location}</p>
        </div>
      ),
    },
    { key: 'manager', header: 'Manager' },
    { key: 'sku_count', header: 'SKUs', align: 'right', render: (r) => formatNumber(r.sku_count) },
    { key: 'units_on_hand', header: 'Units', align: 'right', render: (r) => formatNumber(r.units_on_hand) },
    {
      key: 'stock_value',
      header: 'Stock value',
      align: 'right',
      render: (r) => formatCurrency(r.stock_value, settings?.currency),
    },
    { key: 'active', header: 'Status', render: (r) => <StatusBadge status={r.active ? 'active' : 'inactive'} /> },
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
            aria-label="Edit warehouse"
          >
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete warehouse">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Warehouses"
        description="Physical storage locations that hold independent stock balances and receive goods."
        actions={
          <Button
            disabled={!writable}
            title={reason ?? undefined}
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus /> New warehouse
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['code', 'name', 'location', 'manager']}
        searchPlaceholder="Search warehouses…"
        emptyTitle="No warehouses configured"
        emptyDescription="Add a warehouse to begin tracking stock locations."
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? 'Edit warehouse' : 'New warehouse'}
        fields={fields}
        schema={schema}
        initial={
          editing
            ? {
                code: editing.code,
                name: editing.name,
                location: editing.location ?? '',
                manager: editing.manager ?? '',
                phone: editing.phone ?? '',
                capacity: String(editing.capacity ?? 0),
                active: editing.active,
              }
            : empty
        }
        onSubmit={submit}
        submitLabel={editing ? 'Save changes' : 'Create warehouse'}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.name}?`}
        description="Warehouses holding stock or linked to documents cannot be deleted."
        confirmLabel="Delete warehouse"
        destructive
        onConfirm={remove}
      />

      {!writable && (
        <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-2 text-sm text-warning">
          <Warehouse className="h-4 w-4" />
          {reason ?? 'Read-only access.'}
        </div>
      )}
    </div>
  );
}
