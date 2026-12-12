import { useMemo, useState } from 'react';
import { z } from 'zod';
import { Receipt, ShoppingCart, Trash2 } from 'lucide-react';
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

type SalesOrder = {
  id: number;
  order_no: string;
  customer_id: number;
  quotation_id: number | null;
  order_date: string;
  delivery_date: string;
  status: string;
  subtotal: number;
  tax: number;
  total: number;
  warehouse_id: number | null;
  owner: string;
  notes: string;
  customers?: { name: string; code: string };
  warehouses?: { name: string; code: string } | null;
};

type Customer = { id: number; name: string; code: string };
type Warehouse = { id: number; name: string; code: string };
type Product = { id: number; sku: string; name: string; price: number; cost: number; tax_rate: number };

const schema = z.object({
  customer_id: z.string().min(1, 'Select a customer'),
  warehouse_id: z.string().min(1, 'Select the fulfilling warehouse'),
  order_date: z.string().min(1, 'Select an order date'),
  delivery_date: z.string().optional(),
  notes: z.string().optional(),
});

export default function Orders() {
  const { data, loading, reload } = useApiResource<SalesOrder[]>('/api/sales', { resource: 'sales_orders' });
  const customers = useApiResource<Customer[]>('/api/sales', { resource: 'customers' });
  const warehouses = useApiResource<Warehouse[]>('/api/catalog', { resource: 'warehouses' });
  const products = useApiResource<Product[]>('/api/catalog', { resource: 'products' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('sales.order');
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<SalesOrder | null>(null);

  const customerOptions = useMemo(
    () => (customers.data ?? []).map((c) => ({ value: String(c.id), label: `${c.code} — ${c.name}` })),
    [customers.data],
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
    await api('/api/sales', {
      method: 'POST',
      params: { resource: 'sales_order' },
      body: {
        customer_id: Number(header.customer_id),
        warehouse_id: Number(header.warehouse_id),
        order_date: header.order_date,
        delivery_date: header.delivery_date || null,
        status: 'confirmed',
        notes: header.notes || '',
        items: items.map((i) => ({
          product_id: Number(i.product_id),
          qty: Number(i.qty),
          rate: Number(i.rate || 0),
          tax_rate: Number(i.tax_rate || 0),
        })),
      },
    });
    toast.success('Sales order confirmed');
    setOpen(false);
    reload();
  };

  const createInvoice = async (order: SalesOrder) => {
    try {
      await api('/api/sales', {
        method: 'POST',
        params: { resource: 'invoice' },
        body: { sales_order_id: order.id, status: 'sent', warehouse_id: order.warehouse_id },
      });
      toast.success('Invoice raised from order');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to raise invoice');
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/sales', { method: 'DELETE', params: { resource: 'sales_orders' }, body: { id: deleting.id } });
      toast.success('Sales order deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete order');
    }
  };

  const columns: DataTableColumn<SalesOrder>[] = [
    { key: 'order_no', header: 'Order', render: (r) => <span className="font-mono text-xs">{r.order_no}</span> },
    {
      key: 'customer',
      header: 'Customer',
      value: (r) => r.customers?.name,
      render: (r) => (
        <div className="min-w-[170px]">
          <p className="font-medium">{r.customers?.name}</p>
          <p className="text-xs text-muted-foreground">{r.customers?.code}</p>
        </div>
      ),
    },
    { key: 'order_date', header: 'Ordered', render: (r) => formatDate(r.order_date) },
    { key: 'delivery_date', header: 'Delivery', render: (r) => formatDate(r.delivery_date) },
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
          <Button
            variant="outline"
            size="sm"
            disabled={!writable || r.status === 'invoiced'}
            onClick={() => createInvoice(r)}
          >
            <Receipt /> Invoice
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete order">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales orders"
        description="Confirmed customer orders awaiting dispatch and invoicing."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <ShoppingCart /> New order
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['order_no', 'customer']}
        searchPlaceholder="Search orders…"
        filters={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'confirmed', label: 'Confirmed' },
              { value: 'in_progress', label: 'In progress' },
              { value: 'invoiced', label: 'Invoiced' },
              { value: 'closed', label: 'Closed' },
            ],
          },
        ]}
      />

      <DocumentDialog
        open={open}
        onOpenChange={setOpen}
        title="New sales order"
        description="Confirm a customer order and reserve stock from a warehouse."
        headerFields={[
          { name: 'customer_id', label: 'Customer', type: 'select', required: true, options: customerOptions },
          { name: 'warehouse_id', label: 'Fulfilling warehouse', type: 'select', required: true, options: warehouseOptions },
          { name: 'order_date', label: 'Order date', type: 'date', required: true },
          { name: 'delivery_date', label: 'Delivery date', type: 'date' },
          { name: 'notes', label: 'Notes', type: 'textarea', colSpan: 2 },
        ]}
        headerSchema={schema}
        initial={{
          customer_id: '',
          warehouse_id: '',
          order_date: todayISO(),
          delivery_date: '',
          notes: '',
        }}
        products={docProducts}
        onSubmit={submit}
        submitLabel="Confirm order"
        wide
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.order_no}?`}
        confirmLabel="Delete order"
        destructive
        onConfirm={remove}
      />
    </div>
  );
}
