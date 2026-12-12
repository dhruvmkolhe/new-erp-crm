import { useMemo, useState } from 'react';
import { z } from 'zod';
import { FileSpreadsheet, Trash2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { DocumentDialog } from '../../components/DocumentDialog';
import { EntityDialog } from '../../components/EntityDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/button';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatCurrency, formatDate, todayISO } from '../../lib/utils';

type VendorBill = {
  id: number;
  bill_no: string;
  vendor_id: number;
  po_id: number | null;
  bill_date: string;
  due_date: string;
  status: string;
  subtotal: number;
  tax: number;
  total: number;
  paid: number;
  category: string;
  notes: string;
  vendors?: { name: string; code: string };
};

type Vendor = { id: number; name: string; code: string };
type Product = { id: number; sku: string; name: string; price: number; cost: number; tax_rate: number };

const schema = z.object({
  vendor_id: z.string().min(1, 'Select a vendor'),
  bill_date: z.string().min(1, 'Select a bill date'),
  due_date: z.string().optional(),
  category: z.string().optional(),
  notes: z.string().optional(),
});

const paymentSchema = z.object({
  amount: z.coerce.number().min(0.01, 'Enter an amount greater than zero'),
  method: z.string().optional(),
  payment_date: z.string().optional(),
});

export default function Bills() {
  const { data, loading, reload } = useApiResource<VendorBill[]>('/api/purchase', { resource: 'vendor_bills' });
  const vendors = useApiResource<Vendor[]>('/api/purchase', { resource: 'vendors' });
  const products = useApiResource<Product[]>('/api/catalog', { resource: 'products' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('purchase.manage');
  const [open, setOpen] = useState(false);
  const [paymentFor, setPaymentFor] = useState<VendorBill | null>(null);
  const [deleting, setDeleting] = useState<VendorBill | null>(null);

  const vendorOptions = useMemo(
    () => (vendors.data ?? []).map((v) => ({ value: String(v.id), label: `${v.code} — ${v.name}` })),
    [vendors.data],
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
      params: { resource: 'vendor_bill' },
      body: {
        vendor_id: Number(header.vendor_id),
        bill_date: header.bill_date,
        due_date: header.due_date || null,
        category: header.category || 'Inventory',
        status: 'received',
        notes: header.notes || '',
        items: items.map((i) => ({
          product_id: Number(i.product_id),
          qty: Number(i.qty),
          rate: Number(i.rate || 0),
          tax_rate: Number(i.tax_rate || 0),
        })),
      },
    });
    toast.success('Vendor bill posted to the ledger');
    setOpen(false);
    reload();
  };

  const recordPayment = async (values: Record<string, unknown>) => {
    if (!paymentFor) return;
    await api('/api/purchase', {
      method: 'POST',
      params: { resource: 'payment' },
      body: {
        bill_id: paymentFor.id,
        amount: Number(values.amount),
        method: values.method,
        payment_date: values.payment_date || todayISO(),
      },
    });
    toast.success('Payment posted against the vendor bill');
    setPaymentFor(null);
    reload();
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/purchase', { method: 'DELETE', params: { resource: 'vendor_bills' }, body: { id: deleting.id } });
      toast.success('Vendor bill deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete vendor bill');
    }
  };

  const columns: DataTableColumn<VendorBill>[] = [
    { key: 'bill_no', header: 'Bill', render: (r) => <span className="font-mono text-xs">{r.bill_no}</span> },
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
    { key: 'bill_date', header: 'Dated', render: (r) => formatDate(r.bill_date) },
    { key: 'due_date', header: 'Due', render: (r) => formatDate(r.due_date) },
    { key: 'category', header: 'Category' },
    { key: 'total', header: 'Total', align: 'right', render: (r) => formatCurrency(r.total, settings?.currency) },
    { key: 'paid', header: 'Paid', align: 'right', render: (r) => formatCurrency(r.paid, settings?.currency) },
    {
      key: 'balance',
      header: 'Outstanding',
      align: 'right',
      value: (r) => Number(r.total) - Number(r.paid),
      render: (r) => (
        <span className={Number(r.total) - Number(r.paid) > 0 ? 'font-semibold text-warning' : ''}>
          {formatCurrency(Number(r.total) - Number(r.paid), settings?.currency)}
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
            variant="outline"
            size="sm"
            disabled={!writable || r.status === 'paid'}
            onClick={() => setPaymentFor(r)}
          >
            <Wallet /> Pay
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete bill">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Vendor bills"
        description="Supplier invoices booked to cost of goods sold and accounts payable."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <FileSpreadsheet /> New bill
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['bill_no', 'vendor', 'category']}
        searchPlaceholder="Search bills…"
        filters={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'received', label: 'Received' },
              { value: 'partial', label: 'Part paid' },
              { value: 'paid', label: 'Paid' },
              { value: 'overdue', label: 'Overdue' },
            ],
          },
        ]}
      />

      <DocumentDialog
        open={open}
        onOpenChange={setOpen}
        title="New vendor bill"
        description="Book a supplier invoice. The ledger is updated with a debit to cost and a credit to payables."
        headerFields={[
          { name: 'vendor_id', label: 'Vendor', type: 'select', required: true, options: vendorOptions },
          { name: 'bill_date', label: 'Bill date', type: 'date', required: true },
          { name: 'due_date', label: 'Due date', type: 'date' },
          {
            name: 'category',
            label: 'Expense category',
            type: 'select',
            options: ['Inventory', 'Services', 'Logistics', 'Utilities', 'Software', 'Maintenance'].map((c) => ({
              value: c,
              label: c,
            })),
          },
          { name: 'notes', label: 'Notes', type: 'textarea', colSpan: 2 },
        ]}
        headerSchema={schema}
        initial={{
          vendor_id: '',
          bill_date: todayISO(),
          due_date: '',
          category: 'Inventory',
          notes: '',
        }}
        products={docProducts}
        onSubmit={submit}
        submitLabel="Post bill"
        wide
      />

      <EntityDialog
        open={Boolean(paymentFor)}
        onOpenChange={(v) => !v && setPaymentFor(null)}
        title={`Pay ${paymentFor?.bill_no ?? ''}`}
        description="Payments debit accounts payable and credit cash."
        fields={[
          { name: 'amount', label: 'Amount', type: 'number', required: true, min: 0.01, step: 0.01 },
          {
            name: 'method',
            label: 'Method',
            type: 'select',
            options: [
              { value: 'bank_transfer', label: 'Bank transfer' },
              { value: 'cheque', label: 'Cheque' },
              { value: 'card', label: 'Card' },
              { value: 'cash', label: 'Cash' },
            ],
          },
          { name: 'payment_date', label: 'Payment date', type: 'date' },
        ]}
        schema={paymentSchema}
        initial={{
          amount: String(paymentFor ? Number(paymentFor.total) - Number(paymentFor.paid) : 0),
          method: 'bank_transfer',
          payment_date: todayISO(),
        }}
        onSubmit={recordPayment}
        submitLabel="Post payment"
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.bill_no}?`}
        confirmLabel="Delete bill"
        destructive
        onConfirm={remove}
      />
    </div>
  );
}
