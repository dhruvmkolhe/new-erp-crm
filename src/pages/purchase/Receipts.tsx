import { useEffect, useMemo, useState } from 'react';
import { Loader2, PackageCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Button } from '../../components/ui/button';
import { StatusBadge } from '../../components/StatusBadge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Skeleton } from '../../components/ui/skeleton';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatDate, formatNumber, todayISO } from '../../lib/utils';

type Grn = {
  id: number;
  grn_no: string;
  po_id: number;
  vendor_id: number;
  warehouse_id: number;
  receipt_date: string;
  status: string;
  notes: string;
  vendors?: { name: string; code: string };
  purchase_orders?: { po_no: string };
  warehouses?: { name: string; code: string };
};

type PoItem = {
  id: number;
  po_id: number;
  product_id: number;
  qty: number;
  received_qty: number;
  rate: number;
  amount: number;
  products?: { sku: string; name: string };
};

type ReceiveLine = { product_id: number; sku: string; name: string; ordered: number; received: number; rate: number; qty_received: string; batch_no: string; expiry_date: string };

export default function Receipts() {
  const { data, loading, reload } = useApiResource<Grn[]>('/api/purchase', { resource: 'grns' });
  const orders = useApiResource<
    { id: number; po_no: string; status: string; total: number; vendors?: { name: string } }[]
  >('/api/purchase', { resource: 'purchase_orders' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('inventory.manage');
  const [open, setOpen] = useState(false);
  const [poId, setPoId] = useState('');
  const [lines, setLines] = useState<ReceiveLine[]>([]);
  const [loadingLines, setLoadingLines] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receiptDate, setReceiptDate] = useState(todayISO());
  const [deleting, setDeleting] = useState<Grn | null>(null);

  const openOrders = useMemo(
    () => (orders.data ?? []).filter((o) => !['received', 'closed', 'cancelled'].includes(o.status)),
    [orders.data],
  );

  useEffect(() => {
    if (!poId) {
      setLines([]);
      return;
    }
    let cancelled = false;
    setLoadingLines(true);
    api<PoItem[]>('/api/purchase', { params: { resource: 'po_items', po_id: poId } })
      .then((items) => {
        if (cancelled) return;
        setLines(
          items.map((i) => ({
            product_id: i.product_id,
            sku: i.products?.sku ?? '',
            name: i.products?.name ?? '',
            ordered: Number(i.qty),
            received: Number(i.received_qty),
            rate: Number(i.rate),
            qty_received: String(Math.max(Number(i.qty) - Number(i.received_qty), 0)),
            batch_no: '',
            expiry_date: '',
          })),
        );
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Unable to load PO lines'))
      .finally(() => !cancelled && setLoadingLines(false));
    return () => {
      cancelled = true;
    };
  }, [poId]);

  const submitReceipt = async () => {
    const items = lines
      .filter((l) => Number(l.qty_received) > 0)
      .map((l) => ({
        product_id: l.product_id,
        qty_received: Number(l.qty_received),
        rate: l.rate,
        batch_no: l.batch_no,
        expiry_date: l.expiry_date || null,
      }));
    if (!poId || items.length === 0) {
      toast.error('Enter a received quantity on at least one line.');
      return;
    }
    setSubmitting(true);
    try {
      await api('/api/purchase', {
        method: 'POST',
        params: { resource: 'grn' },
        body: { po_id: Number(poId), receipt_date: receiptDate, status: 'received', items },
      });
      toast.success('Goods receipt posted — stock updated');
      setOpen(false);
      setPoId('');
      setLines([]);
      reload();
      orders.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to post goods receipt');
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/purchase', { method: 'DELETE', params: { resource: 'grns' }, body: { id: deleting.id } });
      toast.success('Goods receipt deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete goods receipt');
    }
  };

  const columns: DataTableColumn<Grn>[] = [
    { key: 'grn_no', header: 'GRN', render: (r) => <span className="font-mono text-xs">{r.grn_no}</span> },
    {
      key: 'po',
      header: 'Against PO',
      value: (r) => r.purchase_orders?.po_no,
      render: (r) => <span className="font-mono text-xs">{r.purchase_orders?.po_no}</span>,
    },
    { key: 'vendor', header: 'Vendor', value: (r) => r.vendors?.name, render: (r) => r.vendors?.name },
    {
      key: 'warehouse',
      header: 'Warehouse',
      value: (r) => r.warehouses?.name,
      render: (r) => r.warehouses?.code ?? '—',
    },
    { key: 'receipt_date', header: 'Received', render: (r) => formatDate(r.receipt_date) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      sortable: false,
      render: (r) => (
        <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete receipt">
          <Trash2 className="text-destructive" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Goods receipts"
        description="Receive supplier deliveries, capture batch numbers and push stock into the warehouse."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <PackageCheck /> Receive goods
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['grn_no', 'vendor', 'warehouse']}
        searchPlaceholder="Search receipts…"
        emptyTitle="No goods receipts yet"
        emptyDescription="Receive a delivery against an open purchase order to create the first receipt."
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Receive goods</DialogTitle>
            <DialogDescription>
              Pick a purchase order, confirm the quantities received and capture batch details.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Purchase order</Label>
              <Select value={poId} onValueChange={setPoId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select an open purchase order" />
                </SelectTrigger>
                <SelectContent>
                  {openOrders.map((o) => (
                    <SelectItem key={o.id} value={String(o.id)}>
                      {o.po_no} — {o.vendors?.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Receipt date</Label>
              <Input type="date" value={receiptDate} onChange={(e) => setReceiptDate(e.target.value)} />
            </div>
          </div>

          <div className="max-h-[320px] overflow-auto scrollbar-thin rounded-md border">
            {loadingLines ? (
              <div className="space-y-2 p-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            ) : lines.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                Select a purchase order to load its lines.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead className="text-right">Ordered</TableHead>
                    <TableHead className="text-right">Received</TableHead>
                    <TableHead className="w-40">Batch</TableHead>
                    <TableHead className="w-36">Expiry</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((line, index) => (
                    <TableRow key={line.product_id}>
                      <TableCell>
                        <p className="font-medium">{line.name}</p>
                        <p className="text-xs text-muted-foreground">{line.sku}</p>
                      </TableCell>
                      <TableCell className="text-right tabular">{formatNumber(line.ordered)}</TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          min={0}
                          step="1"
                          value={line.qty_received}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) => (i === index ? { ...l, qty_received: e.target.value } : l)),
                            )
                          }
                          className="ml-auto h-8 w-24 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          value={line.batch_no}
                          placeholder="BATCH-01"
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) => (i === index ? { ...l, batch_no: e.target.value } : l)),
                            )
                          }
                          className="h-8"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="date"
                          value={line.expiry_date}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) => (i === index ? { ...l, expiry_date: e.target.value } : l)),
                            )
                          }
                          className="h-8"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={submitReceipt} disabled={submitting || !poId}>
              {submitting && <Loader2 className="animate-spin" />}
              Post receipt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleting)} onOpenChange={(v) => !v && setDeleting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {deleting?.grn_no}?</DialogTitle>
            <DialogDescription>
              Stock received under this document will need to be reversed manually.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                if (!deleting) return;
                try {
                  await api('/api/purchase', {
                    method: 'DELETE',
                    params: { resource: 'grns' },
                    body: { id: deleting.id },
                  });
                  toast.success('Goods receipt deleted');
                  reload();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Unable to delete receipt');
                }
              }}
            >
              Delete receipt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="text-xs text-muted-foreground">
        Receiving into {settings?.company_name ?? 'your warehouse'} — every receipt is written to the audit log.
      </p>
    </div>
  );
}
