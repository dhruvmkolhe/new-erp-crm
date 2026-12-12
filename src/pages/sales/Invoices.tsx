import { useMemo, useState } from 'react';
import { z } from 'zod';
import { Eye, Receipt, Trash2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { DocumentDialog } from '../../components/DocumentDialog';
import { EntityDialog } from '../../components/EntityDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/button';
import { StatusBadge } from '../../components/StatusBadge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import {
  amountInWords,
  computeGst,
  formatCurrency,
  formatDate,
  formatDateLong,
  gstinStateCode,
  hsnFor,
  INDIAN_STATES,
  placeOfSupply,
  todayISO,
} from '../../lib/utils';

type Invoice = {
  id: number;
  invoice_no: string;
  customer_id: number;
  sales_order_id: number | null;
  invoice_date: string;
  due_date: string;
  status: string;
  subtotal: number;
  tax: number;
  total: number;
  paid: number;
  method: string;
  currency: string;
  notes: string;
  customers?: { name: string; code: string; email: string; tax_id?: string | null };
};

type InvoiceItem = {
  id: number;
  description: string;
  qty: number;
  rate: number;
  tax_rate: number;
  amount: number;
  products?: { sku: string; name: string; category?: string };
};

type Customer = { id: number; name: string; code: string; tax_id?: string | null };
type Warehouse = { id: number; name: string; code: string };
type Product = { id: number; sku: string; name: string; price: number; cost: number; tax_rate: number };

const schema = z.object({
  customer_id: z.string().min(1, 'Select a customer'),
  warehouse_id: z.string().optional(),
  invoice_date: z.string().min(1, 'Select an invoice date'),
  due_date: z.string().optional(),
  notes: z.string().optional(),
});

const paymentSchema = z.object({
  amount: z.coerce.number().min(0.01, 'Enter an amount greater than zero'),
  method: z.string().optional(),
  payment_date: z.string().optional(),
});

export default function Invoices() {
  const { data, loading, reload } = useApiResource<Invoice[]>('/api/sales', { resource: 'invoices' });
  const customers = useApiResource<Customer[]>('/api/sales', { resource: 'customers' });
  const warehouses = useApiResource<Warehouse[]>('/api/catalog', { resource: 'warehouses' });
  const products = useApiResource<Product[]>('/api/catalog', { resource: 'products' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('sales.invoice');
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<Invoice | null>(null);
  const [paymentFor, setPaymentFor] = useState<Invoice | null>(null);
  const [detail, setDetail] = useState<{ invoice: Invoice; items: InvoiceItem[] } | null>(null);

  const currency = settings?.currency ?? 'INR';
  const companyState = gstinStateCode(settings?.tax_id) ?? '36';
  const customerOptions = useMemo(
    () =>
      (customers.data ?? []).map((c) => ({
        value: String(c.id),
        label: `${c.code} — ${c.name}${c.tax_id ? ` (${placeOfSupply(c.tax_id)?.name ?? ''})` : ''}`,
      })),
    [customers.data],
  );

  const gst = useMemo(
    () => computeGst(detail?.items ?? [], detail?.invoice?.customers?.tax_id ?? null, companyState),
    [detail, companyState],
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
      params: { resource: 'invoice' },
      body: {
        customer_id: Number(header.customer_id),
        warehouse_id: header.warehouse_id ? Number(header.warehouse_id) : null,
        invoice_date: header.invoice_date,
        due_date: header.due_date || null,
        status: 'sent',
        notes: header.notes || '',
        items: items.map((i) => ({
          product_id: Number(i.product_id),
          description: i.description ?? '',
          qty: Number(i.qty),
          rate: Number(i.rate || 0),
          tax_rate: Number(i.tax_rate || 0),
        })),
      },
    });
    toast.success('Invoice issued and posted to the ledger');
    setOpen(false);
    reload();
  };

  const recordPayment = async (values: Record<string, unknown>) => {
    if (!paymentFor) return;
    await api('/api/sales', {
      method: 'POST',
      params: { resource: 'payment' },
      body: {
        invoice_id: paymentFor.id,
        amount: Number(values.amount),
        method: values.method,
        payment_date: values.payment_date || todayISO(),
      },
    });
    toast.success('Payment recorded against the ledger');
    setPaymentFor(null);
    reload();
  };

  const openDetail = async (invoice: Invoice) => {
    try {
      const result = await api<{ invoice: Invoice; items: InvoiceItem[] }>('/api/sales', {
        params: { resource: 'invoice_detail', invoice_id: invoice.id },
      });
      setDetail(result);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load invoice');
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/sales', { method: 'DELETE', params: { resource: 'invoices' }, body: { id: deleting.id } });
      toast.success('Invoice deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete invoice');
    }
  };

  const columns: DataTableColumn<Invoice>[] = [
    { key: 'invoice_no', header: 'Invoice', render: (r) => <span className="font-mono text-xs">{r.invoice_no}</span> },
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
    { key: 'invoice_date', header: 'Issued', render: (r) => formatDate(r.invoice_date) },
    { key: 'due_date', header: 'Due', render: (r) => formatDate(r.due_date) },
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
          <Button variant="ghost" size="icon-sm" onClick={() => openDetail(r)} aria-label="View invoice">
            <Eye />
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!writable || r.status === 'paid'}
            onClick={() => setPaymentFor(r)}
          >
            <Wallet /> Pay
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete invoice">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Invoices"
        description="Customer invoices with automated double-entry posting and payment settlement."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <Receipt /> New invoice
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['invoice_no', 'customer']}
        searchPlaceholder="Search invoices…"
        filters={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'draft', label: 'Draft' },
              { value: 'sent', label: 'Sent' },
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
        title="New invoice"
        description="Raise a customer invoice. Stock is dispatched and the ledger is updated automatically."
        headerFields={[
          { name: 'customer_id', label: 'Customer', type: 'select', required: true, options: customerOptions },
          { name: 'warehouse_id', label: 'Dispatch warehouse', type: 'select', options: warehouseOptions },
          { name: 'invoice_date', label: 'Invoice date', type: 'date', required: true },
          { name: 'due_date', label: 'Due date', type: 'date' },
          { name: 'notes', label: 'Notes', type: 'textarea', colSpan: 2 },
        ]}
        headerSchema={schema}
        initial={{
          customer_id: '',
          warehouse_id: '',
          invoice_date: todayISO(),
          due_date: '',
          notes: '',
        }}
        products={docProducts}
        onSubmit={submit}
        submitLabel="Issue invoice"
        wide
      />

      <EntityDialog
        open={Boolean(paymentFor)}
        onOpenChange={(v) => !v && setPaymentFor(null)}
        title={`Record payment — ${paymentFor?.invoice_no ?? ''}`}
        description="Payments post a debit to bank and a credit to accounts receivable."
        fields={[
          {
            name: 'amount',
            label: 'Amount received',
            type: 'number',
            required: true,
            min: 0.01,
            step: 0.01,
          },
          {
            name: 'method',
            label: 'Method',
            type: 'select',
            options: [
              { value: 'bank_transfer', label: 'Bank transfer' },
              { value: 'card', label: 'Card' },
              { value: 'cheque', label: 'Cheque' },
              { value: 'cash', label: 'Cash' },
            ],
          },
          { name: 'payment_date', label: 'Payment date', type: 'date' },
        ]}
        schema={paymentSchema}
        initial={{
          amount: String(
            paymentFor ? Number(paymentFor.total) - Number(paymentFor.paid) : 0,
          ),
          method: 'bank_transfer',
          payment_date: todayISO(),
        }}
        onSubmit={recordPayment}
        submitLabel="Post payment"
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.invoice_no}?`}
        description="Deleting an invoice removes its ledger posting. This cannot be undone."
        confirmLabel="Delete invoice"
        destructive
        onConfirm={remove}
      />

      <Dialog open={Boolean(detail)} onOpenChange={(v) => !v && setDetail(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Invoice {detail?.invoice.invoice_no}</DialogTitle>
            <DialogDescription>
              {detail?.invoice.customers?.name} · issued {formatDate(detail?.invoice.invoice_date)} · due{' '}
              {formatDate(detail?.invoice.due_date)}
            </DialogDescription>
          </DialogHeader>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>HSN/SAC</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Rate</TableHead>
                  <TableHead className="text-right">GST %</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(detail?.items ?? []).map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <p className="font-medium">{item.products?.name ?? item.description}</p>
                      <p className="text-xs text-muted-foreground">{item.products?.sku}</p>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{hsnFor(item.products?.category)}</TableCell>
                    <TableCell className="text-right tabular">{item.qty}</TableCell>
                    <TableCell className="text-right tabular">{formatCurrency(item.rate, settings?.currency)}</TableCell>
                    <TableCell className="text-right tabular">{item.tax_rate}%</TableCell>
                    <TableCell className="text-right tabular">{formatCurrency(item.amount, settings?.currency)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <dl className="ml-auto w-80 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Taxable value</dt>
              <dd className="tabular">{formatCurrency(gst.taxable, settings?.currency)}</dd>
            </div>
            {gst.intraState ? (
              <>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">CGST</dt>
                  <dd className="tabular">{formatCurrency(gst.cgst, settings?.currency)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">SGST</dt>
                  <dd className="tabular">{formatCurrency(gst.sgst, settings?.currency)}</dd>
                </div>
              </>
            ) : (
              <div className="flex justify-between">
                <dt className="text-muted-foreground">IGST</dt>
                <dd className="tabular">{formatCurrency(gst.igst, settings?.currency)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t pt-1 text-base font-semibold">
              <dt>Invoice total</dt>
              <dd className="tabular">{formatCurrency(detail?.invoice.total, settings?.currency)}</dd>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <dt>Amount in words</dt>
              <dd className="text-right">{amountInWords(Number(detail?.invoice.total ?? 0))}</dd>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <dt>Place of supply</dt>
              <dd className="text-right">
                {gst.state ?? 'Telangana'} ({gstinStateCode(detail?.invoice.customers?.tax_id) ?? '36'})
              </dd>
            </div>
          </dl>
        </DialogContent>
      </Dialog>
    </div>
  );
}
