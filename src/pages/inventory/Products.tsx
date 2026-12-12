import { useMemo, useState } from 'react';
import { z } from 'zod';
import { Package, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { EntityDialog } from '../../components/EntityDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatCurrency, formatNumber } from '../../lib/utils';

type Product = {
  id: number;
  sku: string;
  name: string;
  description: string;
  category: string;
  uom: string;
  price: number;
  cost: number;
  tax_rate: number;
  reorder_level: number;
  valuation_method: string;
  barcode: string;
  track_batch: boolean;
  track_serial: boolean;
  weight: number;
  active: boolean;
  stock_on_hand: number;
  stock_value: number;
  below_reorder: boolean;
};

const schema = z.object({
  sku: z.string().min(2, 'Enter a SKU'),
  name: z.string().min(2, 'Enter a product name'),
  description: z.string().optional(),
  category: z.string().min(1, 'Enter a category'),
  uom: z.string().min(1, 'Enter a unit of measure'),
  price: z.coerce.number().min(0, 'Price cannot be negative'),
  cost: z.coerce.number().min(0, 'Cost cannot be negative'),
  tax_rate: z.coerce.number().min(0, 'Tax cannot be negative'),
  reorder_level: z.coerce.number().min(0, 'Reorder level cannot be negative'),
  valuation_method: z.enum(['fifo', 'weighted_avg']),
  barcode: z.string().optional(),
  track_batch: z.boolean().optional(),
  track_serial: z.boolean().optional(),
  weight: z.coerce.number().optional(),
  active: z.boolean().optional(),
});

const empty = {
  sku: '',
  name: '',
  description: '',
  category: '',
  uom: 'pcs',
  price: '0',
  cost: '0',
  tax_rate: '18',
  reorder_level: '10',
  valuation_method: 'weighted_avg',
  barcode: '',
  track_batch: false,
  track_serial: false,
  weight: '0',
  active: true,
};

export default function Products() {
  const { data, loading, reload } = useApiResource<Product[]>('/api/catalog', { resource: 'products' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('inventory.manage');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState<Product | null>(null);

  const categories = useMemo(
    () => Array.from(new Set((data ?? []).map((p) => p.category).filter(Boolean))).sort(),
    [data],
  );

  const fields = [
    { name: 'sku', label: 'SKU', type: 'text' as const, required: true, placeholder: 'VX-1001' },
    { name: 'name', label: 'Product name', type: 'text' as const, required: true, colSpan: 2 as const },
    {
      name: 'category',
      label: 'Category',
      type: 'select' as const,
      required: true,
      options: categories.map((c) => ({ value: c, label: c })),
    },
    { name: 'uom', label: 'Unit of measure', type: 'text' as const, required: true, placeholder: 'pcs / kg' },
    { name: 'price', label: 'Selling price', type: 'number' as const, required: true, step: 0.01, min: 0 },
    { name: 'cost', label: 'Unit cost', type: 'number' as const, required: true, step: 0.01, min: 0 },
    { name: 'tax_rate', label: 'Tax rate %', type: 'number' as const, required: true, step: 0.01, min: 0 },
    { name: 'reorder_level', label: 'Reorder level', type: 'number' as const, required: true, min: 0 },
    {
      name: 'valuation_method',
      label: 'Valuation method',
      type: 'select' as const,
      required: true,
      options: [
        { value: 'weighted_avg', label: 'Weighted average' },
        { value: 'fifo', label: 'FIFO' },
      ],
    },
    { name: 'barcode', label: 'Barcode', type: 'text' as const },
    { name: 'weight', label: 'Weight (kg)', type: 'number' as const, step: 0.01, min: 0 },
    { name: 'track_batch', label: 'Batch tracked', type: 'switch' as const, colSpan: 2 as const },
    { name: 'track_serial', label: 'Serial tracked', type: 'switch' as const, colSpan: 2 as const },
    { name: 'description', label: 'Description', type: 'textarea' as const, colSpan: 2 as const },
  ];

  const submit = async (values: Record<string, unknown>) => {
    const payload = {
      ...values,
      price: Number(values.price),
      cost: Number(values.cost),
      tax_rate: Number(values.tax_rate),
      reorder_level: Number(values.reorder_level),
      weight: Number(values.weight),
    };
    if (editing) {
      await api('/api/catalog', { method: 'PUT', params: { resource: 'products' }, body: { id: editing.id, ...payload } });
      toast.success('Product updated');
    } else {
      await api('/api/catalog', { method: 'POST', params: { resource: 'products' }, body: payload });
      toast.success('Product created');
    }
    setOpen(false);
    reload();
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/catalog', { method: 'DELETE', params: { resource: 'products' }, body: { id: deleting.id } });
      toast.success('Product deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete product');
    }
  };

  const columns: DataTableColumn<Product>[] = [
    { key: 'sku', header: 'SKU', render: (r) => <span className="font-mono text-xs">{r.sku}</span> },
    {
      key: 'name',
      header: 'Product',
      render: (r) => (
        <div className="min-w-[220px]">
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">{r.category}</p>
        </div>
      ),
    },
    { key: 'uom', header: 'UoM' },
    { key: 'price', header: 'Price', align: 'right', render: (r) => formatCurrency(r.price, settings?.currency) },
    { key: 'cost', header: 'Cost', align: 'right', render: (r) => formatCurrency(r.cost, settings?.currency) },
    {
      key: 'stock_on_hand',
      header: 'On hand',
      align: 'right',
      render: (r) => (
        <span className={r.below_reorder ? 'font-semibold text-warning' : ''}>{formatNumber(r.stock_on_hand)}</span>
      ),
    },
    {
      key: 'reorder_level',
      header: 'Reorder',
      align: 'right',
      render: (r) => formatNumber(r.reorder_level),
    },
    {
      key: 'valuation_method',
      header: 'Valuation',
      render: (r) => (
        <Badge variant="muted">{r.valuation_method === 'fifo' ? 'FIFO' : 'Weighted avg'}</Badge>
      ),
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
            aria-label="Edit product"
          >
            <Pencil />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={!writable}
            onClick={() => setDeleting(r)}
            aria-label="Delete product"
          >
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Products"
        description="Master catalogue of sellable and stockable items with pricing, tax and valuation policy."
        actions={
          <Button
            disabled={!writable}
            title={reason ?? undefined}
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus /> New product
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['sku', 'name', 'category']}
        searchPlaceholder="Search SKU, name or category…"
        filters={[
          {
            key: 'category',
            label: 'Category',
            options: categories.map((c) => ({ value: c, label: c })),
          },
          {
            key: 'active',
            label: 'Status',
            options: [
              { value: 'true', label: 'Active' },
              { value: 'false', label: 'Inactive' },
            ],
          },
        ]}
        emptyTitle="No products yet"
        emptyDescription="Create your first product to start tracking stock and pricing."
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? 'Edit product' : 'New product'}
        description={editing ? `Updating ${editing.sku}` : 'Add an item to the product master.'}
        fields={fields}
        schema={schema}
        initial={
          editing
            ? {
                sku: editing.sku,
                name: editing.name,
                description: editing.description ?? '',
                category: editing.category,
                uom: editing.uom,
                price: String(editing.price),
                cost: String(editing.cost),
                tax_rate: String(editing.tax_rate),
                reorder_level: String(editing.reorder_level),
                valuation_method: editing.valuation_method,
                barcode: editing.barcode ?? '',
                track_batch: editing.track_batch,
                track_serial: editing.track_serial,
                weight: String(editing.weight ?? 0),
                active: editing.active,
              }
            : empty
        }
        onSubmit={submit}
        submitLabel={editing ? 'Save changes' : 'Create product'}
        wide
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.sku}?`}
        description="Products referenced by stock, invoices or bills cannot be deleted. This action is written to the audit log."
        confirmLabel="Delete product"
        destructive
        onConfirm={remove}
      />

      {!writable && (
        <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-2 text-sm text-warning">
          <Package className="h-4 w-4" />
          {reason ?? 'Read-only access.'}
        </div>
      )}
    </div>
  );
}
