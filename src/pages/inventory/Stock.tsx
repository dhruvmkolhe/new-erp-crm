import { useMemo, useState } from 'react';
import { z } from 'zod';
import { ArrowLeftRight, Boxes, Layers, Package, ScanLine, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { EntityDialog } from '../../components/EntityDialog';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Card, CardContent } from '../../components/ui/card';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatCurrency, formatDate, formatNumber, titleCase } from '../../lib/utils';

type StockLevel = {
  id: number;
  product_id: number;
  warehouse_id: number;
  quantity: number;
  reserved: number;
  products?: { sku: string; name: string; category: string; uom: string; reorder_level: number; cost: number };
  warehouses?: { code: string; name: string };
};

type Move = {
  id: number;
  product_id: number;
  warehouse_id: number;
  to_warehouse_id: number | null;
  qty: number;
  move_type: string;
  ref: string;
  note: string;
  batch_no: string;
  serial_no: string;
  unit_cost: number;
  created_at: string;
  products?: { sku: string; name: string };
  warehouses?: { code: string; name: string };
};

type Valuation = {
  product_id: number;
  sku: string;
  name: string;
  method: string;
  on_hand: number;
  unit_cost: number;
  stock_value: number;
  potential_value: number;
};

type ProductOption = { id: number; sku: string; name: string; price: number; cost: number; tax_rate: number };
type WarehouseOption = { id: number; code: string; name: string };

const transferSchema = z.object({
  product_id: z.string().min(1, 'Select a product'),
  warehouse_id: z.string().min(1, 'Select the source warehouse'),
  to_warehouse_id: z.string().min(1, 'Select a destination warehouse'),
  qty: z.coerce.number().min(1, 'Quantity must be greater than zero'),
  ref: z.string().optional(),
  note: z.string().optional(),
});

const adjustSchema = z.object({
  product_id: z.string().min(1, 'Select a product'),
  warehouse_id: z.string().min(1, 'Select a warehouse'),
  direction: z.enum(['in', 'out']),
  qty: z.coerce.number().min(1, 'Quantity must be greater than zero'),
  unit_cost: z.coerce.number().min(0),
  ref: z.string().optional(),
  note: z.string().optional(),
});

export default function Stock() {
  const { settings } = useSettings();
  const { writable, reason } = usePermission('inventory.manage');
  const { writable: canTransfer } = usePermission('inventory.transfer');
  const currency = settings?.currency ?? 'USD';

  // Only the Balances tab (and dialogs, once opened) fetch eagerly. The other
  // four tabs previously fired 4 extra requests + full-table scans on mount
  // even if never opened.
  const [activeTab, setActiveTab] = useState('levels');
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set(['levels']));
  const [transferOpen, setTransferOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const dialogsUsed = transferOpen || adjustOpen;

  const stock = useApiResource<StockLevel[]>('/api/catalog', { resource: 'stock' });
  const moves = useApiResource<Move[]>(visitedTabs.has('moves') ? '/api/catalog' : null, { resource: 'moves' });
  const batches = useApiResource<Move[]>(visitedTabs.has('batches') ? '/api/catalog' : null, { resource: 'batches' });
  const serials = useApiResource<Move[]>(visitedTabs.has('serials') ? '/api/catalog' : null, { resource: 'serials' });
  const valuation = useApiResource<Valuation[]>(visitedTabs.has('valuation') ? '/api/catalog' : null, { resource: 'valuation' });
  const products = useApiResource<ProductOption[]>(dialogsUsed ? '/api/catalog' : null, { resource: 'products' });
  const warehouses = useApiResource<WarehouseOption[]>(dialogsUsed ? '/api/catalog' : null, { resource: 'warehouses' });

  const onTabChange = (value: string) => {
    setActiveTab(value);
    setVisitedTabs((prev) => {
      if (prev.has(value)) return prev;
      const next = new Set(prev);
      next.add(value);
      return next;
    });
  };

  const productOptions = useMemo(
    () => (products.data ?? []).map((p) => ({ value: String(p.id), label: `${p.sku} — ${p.name}` })),
    [products.data],
  );
  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((w) => ({ value: String(w.id), label: `${w.code} — ${w.name}` })),
    [warehouses.data],
  );

  const reloadAll = () => {
    stock.reload();
    moves.reload();
    valuation.reload();
  };

  const submitTransfer = async (values: Record<string, unknown>) => {
    await api('/api/catalog', {
      method: 'POST',
      params: { resource: 'transfer' },
      body: {
        product_id: Number(values.product_id),
        warehouse_id: Number(values.warehouse_id),
        to_warehouse_id: Number(values.to_warehouse_id),
        qty: Number(values.qty),
        ref: values.ref,
        note: values.note,
      },
    });
    toast.success('Stock transfer posted');
    setTransferOpen(false);
    reloadAll();
  };

  const submitAdjustment = async (values: Record<string, unknown>) => {
    await api('/api/catalog', {
      method: 'POST',
      params: { resource: 'adjustment' },
      body: {
        product_id: Number(values.product_id),
        warehouse_id: Number(values.warehouse_id),
        direction: values.direction,
        qty: Number(values.qty),
        unit_cost: Number(values.unit_cost),
        ref: values.ref,
        note: values.note,
      },
    });
    toast.success('Stock adjustment posted');
    setAdjustOpen(false);
    reloadAll();
  };

  const stockColumns: DataTableColumn<StockLevel>[] = [
    { key: 'sku', header: 'SKU', value: (r) => r.products?.sku, render: (r) => <span className="font-mono text-xs">{r.products?.sku}</span> },
    {
      key: 'product',
      header: 'Product',
      value: (r) => r.products?.name,
      render: (r) => (
        <div className="min-w-[200px]">
          <p className="font-medium">{r.products?.name}</p>
          <p className="text-xs text-muted-foreground">{r.products?.category}</p>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'Warehouse',
      value: (r) => r.warehouses?.name,
      render: (r) => (
        <span>
          <span className="font-mono text-xs">{r.warehouses?.code}</span>{' '}
          <span className="text-muted-foreground">{r.warehouses?.name}</span>
        </span>
      ),
    },
    {
      key: 'quantity',
      header: 'On hand',
      align: 'right',
      render: (r) => (
        <span className={Number(r.quantity) < Number(r.products?.reorder_level ?? 0) ? 'font-semibold text-warning' : ''}>
          {formatNumber(r.quantity)} {r.products?.uom}
        </span>
      ),
    },
    { key: 'reserved', header: 'Reserved', align: 'right', render: (r) => formatNumber(r.reserved) },
    {
      key: 'value',
      header: 'Value',
      align: 'right',
      value: (r) => Number(r.quantity) * Number(r.products?.cost ?? 0),
      render: (r) => formatCurrency(Number(r.quantity) * Number(r.products?.cost ?? 0), currency),
    },
  ];

  const moveColumns: DataTableColumn<Move>[] = [
    { key: 'created_at', header: 'Date', render: (r) => formatDate(r.created_at) },
    { key: 'ref', header: 'Reference', render: (r) => <span className="font-mono text-xs">{r.ref || '—'}</span> },
    {
      key: 'move_type',
      header: 'Type',
      render: (r) => (
        <Badge variant={r.move_type === 'in' ? 'success' : r.move_type === 'out' ? 'destructive' : 'info'}>
          {titleCase(r.move_type)}
        </Badge>
      ),
    },
    { key: 'product', header: 'Product', value: (r) => r.products?.name, render: (r) => r.products?.name },
    { key: 'warehouse', header: 'Warehouse', value: (r) => r.warehouses?.name, render: (r) => r.warehouses?.name },
    {
      key: 'qty',
      header: 'Quantity',
      align: 'right',
      render: (r) => (
        <span className={r.move_type === 'out' ? 'text-destructive' : r.move_type === 'in' ? 'text-success' : ''}>
          {r.move_type === 'out' ? '-' : '+'}
          {formatNumber(r.qty)}
        </span>
      ),
    },
    { key: 'unit_cost', header: 'Unit cost', align: 'right', render: (r) => formatCurrency(r.unit_cost, currency) },
    { key: 'note', header: 'Note' },
  ];

  const valuationColumns: DataTableColumn<Valuation>[] = [
    { key: 'sku', header: 'SKU', render: (r) => <span className="font-mono text-xs">{r.sku}</span> },
    { key: 'name', header: 'Product' },
    { key: 'method', header: 'Method', render: (r) => <Badge variant="muted">{r.method}</Badge> },
    { key: 'on_hand', header: 'On hand', align: 'right', render: (r) => formatNumber(r.on_hand) },
    { key: 'unit_cost', header: 'Valued cost', align: 'right', render: (r) => formatCurrency(r.unit_cost, currency) },
    { key: 'stock_value', header: 'Stock value', align: 'right', render: (r) => formatCurrency(r.stock_value, currency) },
  ];

  const batchColumns: DataTableColumn<Move>[] = [
    { key: 'batch_no', header: 'Batch', render: (r) => <span className="font-mono text-xs">{r.batch_no}</span> },
    { key: 'product', header: 'Product', value: (r) => r.products?.name, render: (r) => r.products?.name },
    { key: 'warehouse', header: 'Warehouse', value: (r) => r.warehouses?.name, render: (r) => r.warehouses?.name },
    { key: 'qty', header: 'Quantity', align: 'right', render: (r) => formatNumber(r.qty) },
    { key: 'created_at', header: 'Received', render: (r) => formatDate(r.created_at) },
    { key: 'ref', header: 'Reference', render: (r) => <span className="font-mono text-xs">{r.ref}</span> },
  ];

  const serialColumns: DataTableColumn<Move>[] = [
    { key: 'serial_no', header: 'Serial', render: (r) => <span className="font-mono text-xs">{r.serial_no}</span> },
    { key: 'product', header: 'Product', value: (r) => r.products?.name, render: (r) => r.products?.name },
    { key: 'warehouse', header: 'Location', value: (r) => r.warehouses?.name, render: (r) => r.warehouses?.name },
    { key: 'move_type', header: 'Last movement', render: (r) => <Badge variant="muted">{titleCase(r.move_type)}</Badge> },
    { key: 'created_at', header: 'Date', render: (r) => formatDate(r.created_at) },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stock & transfers"
        description="Live balances by warehouse, full movement history, batch/serial traceability and valuation."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!writable} title={reason ?? undefined} onClick={() => setAdjustOpen(true)}>
              <SlidersHorizontal /> Adjust
            </Button>
            <Button disabled={!canTransfer} onClick={() => setTransferOpen(true)}>
              <ArrowLeftRight /> Transfer stock
            </Button>
          </div>
        }
      />

      <Tabs value={activeTab} onValueChange={onTabChange}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="levels">
            <Boxes className="mr-1.5 h-4 w-4" /> Balances
          </TabsTrigger>
          <TabsTrigger value="moves">
            <Package className="mr-1.5 h-4 w-4" /> Movements
          </TabsTrigger>
          <TabsTrigger value="batches">
            <Layers className="mr-1.5 h-4 w-4" /> Batches
          </TabsTrigger>
          <TabsTrigger value="serials">
            <ScanLine className="mr-1.5 h-4 w-4" /> Serials
          </TabsTrigger>
          <TabsTrigger value="valuation">
            <SlidersHorizontal className="mr-1.5 h-4 w-4" /> Valuation
          </TabsTrigger>
        </TabsList>

        <TabsContent value="levels">
          <DataTable
            columns={stockColumns}
            data={stock.data ?? []}
            loading={stock.loading}
            searchKeys={['sku', 'product', 'warehouse']}
            searchPlaceholder="Search SKU, product or warehouse…"
          />
        </TabsContent>
        <TabsContent value="moves">
          <DataTable
            columns={moveColumns}
            data={moves.data ?? []}
            loading={moves.loading}
            searchKeys={['ref', 'product', 'warehouse', 'note']}
            searchPlaceholder="Search reference, product or note…"
            filters={[
              {
                key: 'move_type',
                label: 'Movement',
                options: [
                  { value: 'in', label: 'Stock in' },
                  { value: 'out', label: 'Stock out' },
                  { value: 'transfer', label: 'Transfer' },
                ],
              },
            ]}
          />
        </TabsContent>
        <TabsContent value="batches">
          <DataTable
            columns={batchColumns}
            data={batches.data ?? []}
            loading={batches.loading}
            searchKeys={['batch_no', 'product', 'ref']}
            searchPlaceholder="Search batch number…"
            emptyTitle="No batch-tracked movements"
            emptyDescription="Batches appear here when goods are received against a purchase order."
          />
        </TabsContent>
        <TabsContent value="serials">
          <DataTable
            columns={serialColumns}
            data={serials.data ?? []}
            loading={serials.loading}
            searchKeys={['serial_no', 'product']}
            searchPlaceholder="Search serial number…"
            emptyTitle="No serial-tracked movements"
            emptyDescription="Serial numbers appear here once tracked stock is received."
          />
        </TabsContent>
        <TabsContent value="valuation">
          <Card>
            <CardContent className="p-0">
              <DataTable
                columns={valuationColumns}
                data={valuation.data ?? []}
                loading={valuation.loading}
                searchKeys={['sku', 'name']}
                searchPlaceholder="Search SKU or product…"
              />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <EntityDialog
        open={transferOpen}
        onOpenChange={setTransferOpen}
        title="Transfer stock"
        description="Move stock between warehouses. The source balance is reduced and the destination increased."
        fields={[
          { name: 'product_id', label: 'Product', type: 'select', required: true, options: productOptions },
          { name: 'warehouse_id', label: 'From warehouse', type: 'select', required: true, options: warehouseOptions },
          {
            name: 'to_warehouse_id',
            label: 'To warehouse',
            type: 'select',
            required: true,
            options: warehouseOptions,
          },
          { name: 'qty', label: 'Quantity', type: 'number', required: true, min: 1 },
          { name: 'ref', label: 'Reference', type: 'text', placeholder: 'TRF-001' },
          { name: 'note', label: 'Note', type: 'textarea', colSpan: 2 },
        ]}
        schema={transferSchema}
        initial={{ product_id: '', warehouse_id: '', to_warehouse_id: '', qty: '1', ref: '', note: '' }}
        onSubmit={submitTransfer}
        submitLabel="Post transfer"
        wide
      />

      <EntityDialog
        open={adjustOpen}
        onOpenChange={setAdjustOpen}
        title="Stock adjustment"
        description="Record a cycle count variance, damage write-off or opening balance."
        fields={[
          { name: 'product_id', label: 'Product', type: 'select', required: true, options: productOptions },
          { name: 'warehouse_id', label: 'Warehouse', type: 'select', required: true, options: warehouseOptions },
          {
            name: 'direction',
            label: 'Direction',
            type: 'select',
            required: true,
            options: [
              { value: 'in', label: 'Stock in (increase)' },
              { value: 'out', label: 'Stock out (decrease)' },
            ],
          },
          { name: 'qty', label: 'Quantity', type: 'number', required: true, min: 1 },
          { name: 'unit_cost', label: 'Unit cost', type: 'number', required: true, min: 0, step: 0.01 },
          { name: 'ref', label: 'Reference', type: 'text', placeholder: 'ADJ-001' },
          { name: 'note', label: 'Reason', type: 'textarea', colSpan: 2 },
        ]}
        schema={adjustSchema}
        initial={{
          product_id: '',
          warehouse_id: '',
          direction: 'in',
          qty: '1',
          unit_cost: '0',
          ref: '',
          note: '',
        }}
        onSubmit={submitAdjustment}
        submitLabel="Post adjustment"
        wide
      />
    </div>
  );
}
