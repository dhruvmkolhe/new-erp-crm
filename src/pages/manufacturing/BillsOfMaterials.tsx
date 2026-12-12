import { useMemo, useState } from 'react';
import { z } from 'zod';
import { Boxes, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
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
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatCurrency, formatNumber } from '../../lib/utils';

type BomItem = {
  id: number;
  product_id: number;
  qty: number;
  unit_cost: number;
  scrap_pct: number;
  products?: { sku: string; name: string; uom: string; cost: number };
};

type Bom = {
  id: number;
  code: string;
  name: string;
  product_id: number;
  output_qty: number;
  version: string;
  status: string;
  items: BomItem[];
  component_count: number;
  material_cost: number;
  products?: { sku: string; name: string; uom: string };
};

type Product = { id: number; sku: string; name: string; price: number; cost: number; tax_rate: number };

type ComponentRow = { product_id: string; qty: string; unit_cost: string; scrap_pct: string };

export default function BillsOfMaterials() {
  const { data, loading, reload } = useApiResource<Bom[]>('/api/manufacturing', { resource: 'boms' });
  const products = useApiResource<Product[]>('/api/catalog', { resource: 'products' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('manufacturing.manage');
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<Bom | null>(null);
  const [header, setHeader] = useState({ code: '', name: '', product_id: '', output_qty: '1', version: '1.0' });
  const [components, setComponents] = useState<ComponentRow[]>([{ product_id: '', qty: '1', unit_cost: '0', scrap_pct: '0' }]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const productOptions = useMemo(
    () => (products.data ?? []).map((p) => ({ value: String(p.id), label: `${p.sku} — ${p.name}` })),
    [products.data],
  );
  const productMap = useMemo(
    () => Object.fromEntries((products.data ?? []).map((p) => [String(p.id), p])),
    [products.data],
  );

  const setComponent = (index: number, patch: Partial<ComponentRow>) =>
    setComponents((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  const materialCost = useMemo(
    () =>
      components.reduce(
        (acc, c) =>
          acc +
          (Number(c.qty) || 0) *
            (Number(c.unit_cost) || 0) *
            (1 + (Number(c.scrap_pct) || 0) / 100),
        0,
      ),
    [components],
  );

  const submit = async () => {
    setFormError(null);
    if (!header.name.trim() || !header.product_id) {
      setFormError('A BOM name and finished product are required.');
      return;
    }
    const items = components
      .filter((c) => c.product_id)
      .map((c) => ({
        product_id: Number(c.product_id),
        qty: Number(c.qty) || 0,
        unit_cost: Number(c.unit_cost) || 0,
        scrap_pct: Number(c.scrap_pct) || 0,
      }));
    if (items.length === 0) {
      setFormError('Add at least one component.');
      return;
    }
    setSubmitting(true);
    try {
      await api('/api/manufacturing', {
        method: 'POST',
        params: { resource: 'bom' },
        body: {
          code: header.code || `BOM-${Date.now().toString().slice(-5)}`,
          name: header.name,
          product_id: Number(header.product_id),
          output_qty: Number(header.output_qty) || 1,
          version: header.version,
          items,
        },
      });
      toast.success('Bill of materials created');
      setOpen(false);
      setHeader({ code: '', name: '', product_id: '', output_qty: '1', version: '1.0' });
      setComponents([{ product_id: '', qty: '1', unit_cost: '0', scrap_pct: '0' }]);
      reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create BOM');
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/manufacturing', { method: 'DELETE', params: { resource: 'boms' }, body: { id: deleting.id } });
      toast.success('Bill of materials deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete BOM');
    }
  };

  const columns: DataTableColumn<Bom>[] = [
    { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    {
      key: 'name',
      header: 'Bill of materials',
      render: (r) => (
        <div className="min-w-[210px]">
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">
            Produces {r.products?.sku} — {r.products?.name}
          </p>
        </div>
      ),
    },
    { key: 'version', header: 'Version' },
    { key: 'output_qty', header: 'Output', align: 'right', render: (r) => formatNumber(r.output_qty) },
    { key: 'component_count', header: 'Components', align: 'right', render: (r) => formatNumber(r.component_count) },
    {
      key: 'material_cost',
      header: 'Material cost',
      align: 'right',
      render: (r) => formatCurrency(r.material_cost, settings?.currency),
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      sortable: false,
      render: (r) => (
        <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete BOM">
          <Trash2 className="text-destructive" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bill of materials"
        description="Production recipes linking finished goods to components, scrap allowance and material cost."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <Plus /> New BOM
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['code', 'name']}
        searchPlaceholder="Search bills of materials…"
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>New bill of materials</DialogTitle>
            <DialogDescription>Define the finished product and the components required to build it.</DialogDescription>
          </DialogHeader>

          {formError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {formError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-2 sm:col-span-1">
              <Label>Code</Label>
              <Input
                value={header.code}
                placeholder="BOM-001"
                onChange={(e) => setHeader((h) => ({ ...h, code: e.target.value }))}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Name</Label>
              <Input
                value={header.name}
                placeholder="Standard server assembly"
                onChange={(e) => setHeader((h) => ({ ...h, name: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label>Output qty</Label>
              <Input
                type="number"
                min={1}
                value={header.output_qty}
                onChange={(e) => setHeader((h) => ({ ...h, output_qty: e.target.value }))}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Finished product</Label>
              <Select value={header.product_id} onValueChange={(v) => setHeader((h) => ({ ...h, product_id: v }))}>
                <SelectTrigger>
                  <SelectValue placeholder="Select product" />
                </SelectTrigger>
                <SelectContent>
                  {productOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Version</Label>
              <Input
                value={header.version}
                onChange={(e) => setHeader((h) => ({ ...h, version: e.target.value }))}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Components</Label>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setComponents((prev) => [...prev, { product_id: '', qty: '1', unit_cost: '0', scrap_pct: '0' }])
                }
              >
                <Plus /> Add component
              </Button>
            </div>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Component</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Unit cost</TableHead>
                    <TableHead className="text-right">Scrap %</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {components.map((component, index) => (
                    <TableRow key={index}>
                      <TableCell>
                        <Select
                          value={component.product_id}
                          onValueChange={(v) => {
                            const product = productMap[v];
                            setComponent(index, {
                              product_id: v,
                              unit_cost: component.unit_cost === '0' && product ? String(product.cost) : component.unit_cost,
                            });
                          }}
                        >
                          <SelectTrigger className="h-8 min-w-[220px]">
                            <SelectValue placeholder="Select component" />
                          </SelectTrigger>
                          <SelectContent>
                            {productOptions.map((o) => (
                              <SelectItem key={o.value} value={o.value}>
                                {o.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={component.qty}
                          onChange={(e) => setComponent(index, { qty: e.target.value })}
                          className="h-8 w-20 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={component.unit_cost}
                          onChange={(e) => setComponent(index, { unit_cost: e.target.value })}
                          className="h-8 w-24 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min={0}
                          step="0.1"
                          value={component.scrap_pct}
                          onChange={(e) => setComponent(index, { scrap_pct: e.target.value })}
                          className="h-8 w-20 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={components.length <= 1}
                          onClick={() => setComponents((prev) => prev.filter((_, i) => i !== index))}
                          aria-label="Remove component"
                        >
                          <Trash2 className="text-destructive" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="flex justify-end">
              <p className="text-sm">
                <span className="text-muted-foreground">Material cost per unit: </span>
                <span className="font-semibold tabular">{formatCurrency(materialCost, settings?.currency)}</span>
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" />}
              Create BOM
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete ${deleting?.code}?`}
        description="BOMs referenced by work orders cannot be deleted."
        confirmLabel="Delete BOM"
        destructive
        onConfirm={remove}
      />

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Boxes className="h-3.5 w-3.5" />
        Manufacturing is a toggleable module — switch it off in Settings to hide it from navigation.
        <Badge variant="muted">{data?.length ?? 0} BOMs</Badge>
      </div>
    </div>
  );
}
