import { useMemo, useState } from 'react';
import { z } from 'zod';
import { FileSignature, ShoppingCart, Trash2 } from 'lucide-react';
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

type Quotation = {
  id: number;
  quote_no: string;
  customer_id: number;
  issue_date: string;
  valid_until: string;
  status: string;
  subtotal: number;
  tax: number;
  total: number;
  currency: string;
  owner: string;
  notes: string;
  customers?: { name: string; code: string };
};

type Customer = { id: number; name: string; code: string };
type Product = { id: number; sku: string; name: string; price: number; cost: number; tax_rate: number };

const schema = z.object({
  customer_id: z.string().min(1, 'Select a customer'),
  issue_date: z.string().min(1, 'Select an issue date'),
  valid_until: z.string().optional(),
  currency: z.string().optional(),
  notes: z.string().optional(),
});

export default function Quotations() {
  const { data, loading, reload } = useApiResource<Quotation[]>('/api/sales', { resource: 'quotations' });
  const customers = useApiResource<Customer[]>('/api/sales', { resource: 'customers' });
  const products = useApiResource<Product[]>('/api/catalog', { resource: 'products' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('sales.manage');
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<Quotation | null>(null);

  const customerOptions = useMemo(
    () => (customers.data ?? []).map((c) => ({ value: String(c.id), label: `${c.code} — ${c.name}` })),
    [customers.data],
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
      params: { resource: 'quotation' },
      body: {
        customer_id: Number(header.customer_id),
        issue_date: header.issue_date,
        valid_until: header.valid_until || null,
        currency: header.currency || settings?.currency || 'USD',
        notes: header.notes || '',
        items: items.map((i) => ({
          product_id: Number(i.product_id),
          qty: Number(i.qty),
          rate: Number(i.rate || 0),
          tax_rate: Number(i.tax_rate || 0),
        })),
      },
    });
    toast.success('Quotation issued');
    setOpen(false);
    reload();
  };

  const convert = async (quotation: Quotation) => {
    try {
      await api('/api/sales', {
        method: 'POST',
        params: { resource: 'sales_order' },
        body: { customer_id: quotation.customer_id, quotation_id: quotation.id, status: 'confirmed' },
      });
      toast.success('Quotation converted to a sales order');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to convert quotation');
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/sales', { method: 'DELETE', params: { resource: 'quotations' }, body: { id: deleting.id } });
      toast.success('Quotation deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete quotation');
    }
  };

  const columns: DataTableColumn<Quotation>[] = [
    { key: 'quote_no', header: 'Quotation', render: (r) => <span className="font-mono text-xs">{r.quote_no}</span> },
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
    { key: 'issue_date', header: 'Issued', render: (r) => formatDate(r.issue_date) },
    { key: 'valid_until', header: 'Valid until', render: (r) => formatDate(r.valid_until) },
    { key: 'total', header: 'Value', align: 'right', render: (r) => formatCurrency(r.total, settings?.currency) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'owner', header: 'Owner' },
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
            disabled={!writable || r.status === 'ordered'}
            onClick={() => convert(r)}
          >
            <ShoppingCart /> Convert
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete quotation">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quotations"
        description="Formal price offers that convert into confirmed sales orders."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <FileSignature /> New quotation
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['quote_no', 'customer', 'owner']}
        searchPlaceholder="Search quotations…"
        filters={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'draft', label: 'Draft' },
              { value: 'sent', label: 'Sent' },
              { value: 'accepted', label: 'Accepted' },
              { value: 'ordered', label: 'Ordered' },
              { value: 'rejected', label: 'Rejected' },
            ],
          },
        ]}
      />

      <DocumentDialog
        open={open}
        onOpenChange={setOpen}
        title="New quotation"
        description="Issue a priced offer to a customer."
        headerFields={[
          { name: 'customer_id', label: 'Customer', type: 'select', required: true, options: customerOptions },
          { name: 'issue_date', label: 'Issue date', type: 'date', required: true },
          { name: 'valid_until', label: 'Valid until', type: 'date' },
          { name: 'currency', label: 'Currency', type: 'text', placeholder: settings?.currency ?? 'USD' },
          { name: 'notes', label: 'Notes', type: 'textarea', colSpan: 2 },
        ]}
        headerSchema={schema}
        initial={{
          customer_id: '',
          issue_date: todayISO(),
          valid_until: '',
          currency: settings?.currency ?? 'USD',
          notes: '',
        }}
        products={docProducts}
        onSubmit={submit}
        submitLabel="Issue quotation"
        wide
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.quote_no}?`}
        confirmLabel="Delete quotation"
        destructive
        onConfirm={remove}
      />
    </div>
  );
}
