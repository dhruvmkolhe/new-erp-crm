import { useMemo, useState } from 'react';
import { z } from 'zod';
import { Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { EntityDialog } from '../../components/EntityDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import { useApiResource } from '../../lib/useResource';
import { api } from '../../lib/api';
import { usePermission } from '../../lib/usePermission';
import { useSettings } from '../../contexts/SettingsContext';
import { formatCurrency, formatDate, titleCase } from '../../lib/utils';

type Lead = {
  id: number;
  name: string;
  company: string;
  email: string;
  phone: string;
  source: string;
  stage: string;
  value: number;
  owner: string;
  notes: string;
  created_at?: string;
};

const STAGES = ['new', 'qualified', 'proposed', 'negotiation', 'won', 'lost'];

const schema = z.object({
  name: z.string().min(2, 'Enter a contact name'),
  company: z.string().min(2, 'Enter a company name'),
  email: z.string().email('Enter a valid email address'),
  phone: z.string().optional(),
  source: z.string().optional(),
  stage: z.enum(['new', 'qualified', 'proposed', 'negotiation', 'won', 'lost']),
  value: z.coerce.number().min(0, 'Value cannot be negative'),
  owner: z.string().optional(),
  notes: z.string().optional(),
});

const empty = {
  name: '',
  company: '',
  email: '',
  phone: '',
  source: 'Website',
  stage: 'new',
  value: '0',
  owner: '',
  notes: '',
};

export default function Leads() {
  const { data, loading, reload } = useApiResource<Lead[]>('/api/sales', { resource: 'leads' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('sales.manage');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Lead | null>(null);
  const [deleting, setDeleting] = useState<Lead | null>(null);

  const pipeline = useMemo(() => {
    const stages = STAGES.map((stage) => {
      const rows = (data ?? []).filter((l) => l.stage === stage);
      return {
        stage,
        count: rows.length,
        value: rows.reduce((acc, l) => acc + Number(l.value || 0), 0),
      };
    });
    const open = stages.filter((s) => !['won', 'lost'].includes(s.stage));
    return {
      stages,
      openCount: open.reduce((acc, s) => acc + s.count, 0),
      openValue: open.reduce((acc, s) => acc + s.value, 0),
    };
  }, [data]);

  const submit = async (values: Record<string, unknown>) => {
    const payload = { ...values, value: Number(values.value) };
    if (editing) {
      await api('/api/sales', { method: 'PUT', params: { resource: 'leads' }, body: { id: editing.id, ...payload } });
      toast.success('Lead updated');
    } else {
      await api('/api/sales', { method: 'POST', params: { resource: 'leads' }, body: payload });
      toast.success('Lead created');
    }
    setOpen(false);
    reload();
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/sales', { method: 'DELETE', params: { resource: 'leads' }, body: { id: deleting.id } });
      toast.success('Lead deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete lead');
    }
  };

  const changeStage = async (lead: Lead, stage: string) => {
    try {
      await api('/api/sales', { method: 'PUT', params: { resource: 'leads' }, body: { id: lead.id, stage } });
      toast.success(`${lead.company} moved to ${titleCase(stage)}`);
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update stage');
    }
  };

  const columns: DataTableColumn<Lead>[] = [
    {
      key: 'name',
      header: 'Contact',
      render: (r) => (
        <div className="min-w-[190px]">
          <p className="font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">{r.email}</p>
        </div>
      ),
    },
    { key: 'company', header: 'Company' },
    { key: 'source', header: 'Source' },
    {
      key: 'stage',
      header: 'Stage',
      render: (r) => (
        <Select value={r.stage} onValueChange={(v) => changeStage(r, v)} disabled={!writable}>
          <SelectTrigger className="h-7 w-[140px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STAGES.map((stage) => (
              <SelectItem key={stage} value={stage}>
                {titleCase(stage)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ),
    },
    {
      key: 'value',
      header: 'Value',
      align: 'right',
      render: (r) => formatCurrency(r.value, settings?.currency),
    },
    { key: 'owner', header: 'Owner' },
    { key: 'created_at', header: 'Created', render: (r) => formatDate(r.created_at) },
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
            aria-label="Edit lead"
          >
            <Pencil />
          </Button>
          <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete lead">
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Leads"
        description="Opportunity pipeline from first contact through to a won or lost deal."
        actions={
          <Button
            disabled={!writable}
            title={reason ?? undefined}
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus /> New lead
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        {pipeline.stages.map((stage) => (
          <Card key={stage.stage}>
            <CardContent className="p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {titleCase(stage.stage)}
              </p>
              <p className="mt-1 text-xl font-semibold tabular">{stage.count}</p>
              <p className="text-xs text-muted-foreground tabular">
                {formatCurrency(stage.value, settings?.currency)}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['name', 'company', 'email', 'owner']}
        searchPlaceholder="Search leads…"
        filters={[
          {
            key: 'stage',
            label: 'Stage',
            options: STAGES.map((s) => ({ value: s, label: titleCase(s) })),
          },
          {
            key: 'source',
            label: 'Source',
            options: Array.from(new Set((data ?? []).map((l) => l.source).filter(Boolean))).map((s) => ({
              value: s,
              label: s,
            })),
          },
        ]}
      />

      <EntityDialog
        open={open}
        onOpenChange={setOpen}
        title={editing ? 'Edit lead' : 'New lead'}
        fields={[
          { name: 'name', label: 'Contact name', type: 'text', required: true },
          { name: 'company', label: 'Company', type: 'text', required: true },
          { name: 'email', label: 'Email', type: 'text', required: true },
          { name: 'phone', label: 'Phone', type: 'text' },
          {
            name: 'source',
            label: 'Source',
            type: 'select',
            options: ['Website', 'Referral', 'Trade show', 'Outbound', 'Partner', 'Campaign'].map((s) => ({
              value: s,
              label: s,
            })),
          },
          {
            name: 'stage',
            label: 'Stage',
            type: 'select',
            required: true,
            options: STAGES.map((s) => ({ value: s, label: titleCase(s) })),
          },
          { name: 'value', label: 'Deal value', type: 'number', required: true, min: 0, step: 0.01 },
          { name: 'owner', label: 'Owner', type: 'text' },
          { name: 'notes', label: 'Notes', type: 'textarea', colSpan: 2 },
        ]}
        schema={schema}
        initial={
          editing
            ? {
                name: editing.name,
                company: editing.company,
                email: editing.email,
                phone: editing.phone ?? '',
                source: editing.source ?? '',
                stage: editing.stage,
                value: String(editing.value ?? 0),
                owner: editing.owner ?? '',
                notes: editing.notes ?? '',
              }
            : empty
        }
        onSubmit={submit}
        submitLabel={editing ? 'Save changes' : 'Create lead'}
        wide
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(v) => !v && setDeleting(null)}
        title={`Delete lead for ${deleting?.company}?`}
        confirmLabel="Delete lead"
        destructive
        onConfirm={remove}
      />

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Target className="h-3.5 w-3.5" />
        {pipeline.openCount} open opportunities worth{' '}
        <span className="font-medium text-foreground tabular">
          {formatCurrency(pipeline.openValue, settings?.currency)}
        </span>
        <Badge variant="muted">pipeline</Badge>
      </div>
    </div>
  );
}
