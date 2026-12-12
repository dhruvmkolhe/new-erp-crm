import { useMemo, useState } from 'react';
import { z } from 'zod';
import { Cog, Factory, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { EntityDialog } from '../../components/EntityDialog';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { StatusBadge } from '../../components/StatusBadge';
import { Progress } from '../../components/ui/progress';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatDate, formatNumber, todayISO } from '../../lib/utils';

type WorkOrder = {
  id: number;
  wo_no: string;
  bom_id: number;
  product_id: number;
  warehouse_id: number | null;
  qty: number;
  produced_qty: number;
  status: string;
  planned_start: string;
  planned_end: string;
  boms?: { code: string; name: string };
  products?: { sku: string; name: string; uom: string };
  warehouses?: { name: string; code: string } | null;
};

type Bom = { id: number; code: string; name: string; product_id: number };
type Warehouse = { id: number; code: string; name: string };

const schema = z.object({
  bom_id: z.string().min(1, 'Select a bill of materials'),
  warehouse_id: z.string().min(1, 'Select a production warehouse'),
  qty: z.coerce.number().min(1, 'Quantity must be greater than zero'),
  planned_start: z.string().optional(),
  planned_end: z.string().optional(),
});

const produceSchema = z.object({
  qty: z.coerce.number().min(1, 'Enter a quantity greater than zero'),
  warehouse_id: z.string().optional(),
});

export default function WorkOrders() {
  const { data, loading, reload } = useApiResource<WorkOrder[]>('/api/manufacturing', { resource: 'work_orders' });
  const boms = useApiResource<Bom[]>('/api/manufacturing', { resource: 'boms' });
  const warehouses = useApiResource<Warehouse[]>('/api/catalog', { resource: 'warehouses' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('manufacturing.manage');
  const [open, setOpen] = useState(false);
  const [produceFor, setProduceFor] = useState<WorkOrder | null>(null);

  const bomOptions = useMemo(
    () => (boms.data ?? []).map((b) => ({ value: String(b.id), label: `${b.code} — ${b.name}` })),
    [boms.data],
  );
  const warehouseOptions = useMemo(
    () => (warehouses.data ?? []).map((w) => ({ value: String(w.id), label: `${w.code} — ${w.name}` })),
    [warehouses.data],
  );

  const submit = async (values: Record<string, unknown>) => {
    await api('/api/manufacturing', {
      method: 'POST',
      params: { resource: 'work_order' },
      body: {
        bom_id: Number(values.bom_id),
        warehouse_id: Number(values.warehouse_id),
        qty: Number(values.qty),
        planned_start: values.planned_start || null,
        planned_end: values.planned_end || null,
      },
    });
    toast.success('Work order released to the floor');
    setOpen(false);
    reload();
  };

  const postProduction = async (values: Record<string, unknown>) => {
    if (!produceFor) return;
    await api('/api/manufacturing', {
      method: 'POST',
      params: { resource: 'produce' },
      body: {
        work_order_id: produceFor.id,
        qty: Number(values.qty),
        warehouse_id: values.warehouse_id ? Number(values.warehouse_id) : produceFor.warehouse_id,
      },
    });
    toast.success('Production posted — components consumed and output stocked');
    setProduceFor(null);
    reload();
  };

  const columns: DataTableColumn<WorkOrder>[] = [
    { key: 'wo_no', header: 'Work order', render: (r) => <span className="font-mono text-xs">{r.wo_no}</span> },
    {
      key: 'product',
      header: 'Product',
      value: (r) => r.products?.name,
      render: (r) => (
        <div className="min-w-[190px]">
          <p className="font-medium">{r.products?.name}</p>
          <p className="text-xs text-muted-foreground">
            {r.products?.sku} · {r.boms?.code}
          </p>
        </div>
      ),
    },
    { key: 'qty', header: 'Planned', align: 'right', render: (r) => formatNumber(r.qty) },
    { key: 'produced_qty', header: 'Produced', align: 'right', render: (r) => formatNumber(r.produced_qty) },
    {
      key: 'progress',
      header: 'Progress',
      sortable: false,
      render: (r) => {
        const pct = Number(r.qty) > 0 ? Math.min(100, (Number(r.produced_qty) / Number(r.qty)) * 100) : 0;
        return (
          <div className="flex min-w-[130px] items-center gap-2">
            <Progress value={pct} className="h-1.5 flex-1" />
            <span className="text-xs tabular text-muted-foreground">{pct.toFixed(0)}%</span>
          </div>
        );
      },
    },
    { key: 'planned_start', header: 'Planned start', render: (r) => formatDate(r.planned_start) },
    { key: 'planned_end', header: 'Planned end', render: (r) => formatDate(r.planned_end) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      sortable: false,
      render: (r) => (
        <Button
          variant="outline"
          size="sm"
          disabled={!writable || r.status === 'completed'}
          onClick={() => setProduceFor(r)}
        >
          <Factory /> Produce
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Work orders"
        description="Production orders that consume components and post finished goods into stock."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <Plus /> New work order
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['wo_no', 'product']}
        searchPlaceholder="Search work orders…"
        filters={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'planned', label: 'Planned' },
              { value: 'in_progress', label: 'In progress' },
              { value: 'completed', label: 'Completed' },
            ],
          },
        ]}
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title="New work order"
        description="Release a production order against a bill of materials."
        fields={[
          { name: 'bom_id', label: 'Bill of materials', type: 'select', required: true, options: bomOptions },
          { name: 'warehouse_id', label: 'Production warehouse', type: 'select', required: true, options: warehouseOptions },
          { name: 'qty', label: 'Quantity', type: 'number', required: true, min: 1 },
          { name: 'planned_start', label: 'Planned start', type: 'date' },
          { name: 'planned_end', label: 'Planned end', type: 'date' },
        ]}
        schema={schema}
        initial={{
          bom_id: '',
          warehouse_id: '',
          qty: '1',
          planned_start: todayISO(),
          planned_end: '',
        }}
        onSubmit={submit}
        submitLabel="Create work order"
        wide
      />

      <EntityDialog
        open={Boolean(produceFor)}
        onOpenChange={(v) => !v && setProduceFor(null)}
        title={`Post production — ${produceFor?.wo_no ?? ''}`}
        description="Components are deducted and the finished quantity is added to warehouse stock."
        fields={[
          { name: 'qty', label: 'Quantity produced', type: 'number', required: true, min: 1 },
          {
            name: 'warehouse_id',
            label: 'Warehouse',
            type: 'select',
            options: warehouseOptions,
            hint: 'Defaults to the work order warehouse',
          },
        ]}
        schema={produceSchema}
        initial={{
          qty: String(produceFor ? Number(produceFor.qty) - Number(produceFor.produced_qty) : 1),
          warehouse_id: produceFor?.warehouse_id ? String(produceFor.warehouse_id) : '',
        }}
        onSubmit={postProduction}
        submitLabel="Post production"
      />

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Cog className="h-3.5 w-3.5" />
        Producing against {settings?.company_name ?? 'your plant'} stock — every movement is audited.
        <Badge variant="muted">{(data ?? []).length} orders</Badge>
      </div>
    </div>
  );
}
