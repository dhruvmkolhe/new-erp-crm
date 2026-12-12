import { useMemo, useState } from 'react';
import { z } from 'zod';
import { ClipboardList, PackageCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { DocumentDialog } from '../../components/DocumentDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/button';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatCurrency, formatDate, todayISO } from '../../lib/utils';

type PurchaseOrder = {
  id: number;
  po_no: string;
  vendor_id: number;
  order_date: string;
  expected_date: string;
  status: string;
  subtotal: number;
  tax: number;
  total: number;
  warehouse_id: number | null;
  notes: string;
  vendors?: { name: string; code: string };
  warehouses?: { name: string; code: string } | null;
};

type Vendor = { id: number; name: string; code: string };
type Warehouse = { id: number; name: string; code: string };
type Product = { id: number; sku: string; name: string; price: number; cost: number; tax_rate: number };

const schema = z.object({
  vendor_id: z.string().min(1, 'Select a vendor'),
  warehouse_id: z.string().min(1, 'Select a receiving warehouse'),
  order_date: z.string().min(1, 'Select an order date'),
  expected_date: z.string().optional(),
  notes: z.string().optional(),
});

export default function PurchaseOrders() {
  const { data, loading, reload } = useApiResource<PurchaseOrder[]>('/api/purchase', {
    resource: 'purchase_orders',
  });
  const vendors = useApiResource<Vendor[]>('/api/purchase', { resource: 'vendors' });
  const warehouses = useApiResource<Warehouse[]>('/api/catalog', { resource: 'warehouses' });
  const products = useApiResource<Product[]>('/api/catalog', { resource: 'products' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('purchase.manage');
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<PurchaseOrder | null>(null);

  const vendorOptions = useMemo(
    () => (vendors.data ?? []).map((v) => ({ value: String(v.id), label: `${v.code} — ${v.name}` })),
    [vendors.data],
  );
  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((w) => ({ value: String(w.id), label: `${w.code} — ${w.name}` })),
    [warehouses.data],
  );
  const docProducts = useMemo(
    () =>
      (products.data ?? []).map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        price: Number(p.price),
        cost: Number(p.cost),
        tax_rate: Number(p.tax_rate),
      })),
    [products.data],
  );

  const submit = async ({ header, items }: { header: Record<string, unknown>; items: any[] }) => {
    await api('/api/purchase', {
      method: 'POST',
      params: { resource: 'purchase_order' },
      body: {
        vendor_id: Number(header.vendor_id),
        warehouse_id: Number(header.warehouse_id),
        order_date: header.order_date,
        expected_date: header.expected_date || null,
        status: 'sent',
        notes: header.notes || '',
        items: items.map((i) => ({
          product_id: Number(i.product_id),
          qty: Number(i.qty),
          rate: Number(i.rate || 0),
          tax_rate: Number(i.tax_rate || 0),
        })),
      },
    });
    toast.success('Purchase order raised');
    setOpen(false);
    reload();
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/purchase', {
        method: 'DELETE',
        params: { resource: 'purchase_orders' },
        body: { id: deleting.id },
      });
      toast.success('Purchase order deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete purchase order');
    }
  };

  const columns: DataTableColumn<PurchaseOrder>[] = [
    { key: 'po_no', header: 'PO', render: (r) => <span className="font-mono text-xs">{r.po_no}</span> },
    {
      key: 'vendor',
      header: 'Vendor',
      value: (r) => r.vendors?.name,
      render: (r) => (
        <div className="min-w-[170px]">
          <p className="font-medium">{r.vendors?.name}</p>
          <p className="text-xs text-muted-foreground">{r.vendors?.code}</p>
        </div>
      ),
    },
    { key: 'order_date', header: 'Ordered', render: (r) => formatDate(r.order_date) },
    { key: 'expected_date', header: 'Expected', render: (r) => formatDate(r.expected_date) },
    {
      key: 'warehouse',
      header: 'Warehouse',
      value: (r) => r.warehouses?.name,
      render: (r) => r.warehouses?.code ?? '—',
    },
    { key: 'total', header: 'Value', align: 'right', render: (r) => formatCurrency(r.total, settings?.currency) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      sortable: false,
      render: (r) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="icon-sm" asChild>
            <a href="/purchase/receipts" aria-label="Receive goods">
              <PackageCheck />
            </a>
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete PO">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase orders"
        description="Committed supplier orders that flow into goods receipts and vendor bills."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <ClipboardList /> New purchase order
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['po_no', 'vendor', 'warehouse']}
        searchPlaceholder="Search purchase orders…"
        filters={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'draft', label: 'Draft' },
              { value: 'sent', label: 'Sent' },
              { value: 'partial', label: 'Part received' },
              { value: 'received', label: 'Received' },
              { value: 'closed', label: 'Closed' },
            ],
          },
        ]}
      />

      <DocumentDialog
        open={open}
        onOpenChange={setOpen}
        title="New purchase order"
        description="Raise an order with a vendor and the lines you intend to buy."
        headerFields={[
          { name: 'vendor_id', label: 'Vendor', type: 'select', required: true, options: vendorOptions },
          {
            name: 'warehouse_id',
            label: 'Receiving warehouse',
            type: 'select',
            required: true,
            options: warehouseOptions,
          },
          { name: 'order_date', label: 'Order date', type: 'date', required: true },
          { name: 'expected_date', label: 'Expected date', type: 'date' },
          { name: 'notes', label: 'Notes', type: 'textarea', colSpan: 2 },
        ]}
        headerSchema={schema}
        initial={{
          vendor_id: '',
          warehouse_id: '',
          order_date: todayISO(),
          expected_date: '',
          notes: '',
        }}
        products={docProducts}
        onSubmit={submit}
        submitLabel="Raise purchase order"
        wide
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.po_no}?`}
        confirmLabel="Delete purchase order"
        destructive
        onConfirm={remove}
      />
    </div>
  );
}
