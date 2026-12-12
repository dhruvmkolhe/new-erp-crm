import { useMemo, useState } from 'react';
import { Loader2, NotebookPen, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../../components/PageHeader';
import { DataTable, type DataTableColumn } from '../../components/DataTable';
import { Button } from '../../components/ui/button';
import { StatusBadge } from '../../components/StatusBadge';
import { Badge } from '../../components/ui/badge';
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
import { formatCurrency, formatDate, todayISO } from '../../lib/utils';

type JournalLine = {
  id: number;
  account_id: number;
  debit: number;
  credit: number;
  description: string;
  partner: string;
  account_code: string;
  account_name: string;
};

type Journal = {
  id: number;
  journal_no: string;
  entry_date: string;
  description: string;
  reference: string;
  status: string;
  source: string;
  created_by: string;
  created_at: string;
  lines: JournalLine[];
  total_debit: number;
};

type Account = { id: number; code: string; name: string; type: string };

type DraftLine = {
  account_id: string;
  debit: string;
  credit: string;
  description: string;
};

const emptyLine: DraftLine = { account_id: '', debit: '', credit: '', description: '' };

export default function Journals() {
  const { data, loading, reload } = useApiResource<Journal[]>('/api/accounting', { resource: 'journal_entries' });
  const accounts = useApiResource<Account[]>('/api/accounting', { resource: 'accounts' });
  const { settings } = useSettings();
  const { writable, reason } = usePermission('accounting.manage');
  const canPost = usePermission('accounting.post').writable;
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>([{ ...emptyLine }, { ...emptyLine }]);
  const [header, setHeader] = useState({ entry_date: todayISO(), description: '', reference: '' });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Journal | null>(null);

  const accountOptions = useMemo(
    () => (accounts.data ?? []).map((a) => ({ value: String(a.id), label: `${a.code} — ${a.name}` })),
    [accounts.data],
  );

  const totals = useMemo(() => {
    const debit = lines.reduce((acc, l) => acc + (Number(l.debit) || 0), 0);
    const credit = lines.reduce((acc, l) => acc + (Number(l.credit) || 0), 0);
    return { debit, credit, difference: debit - credit };
  }, [lines]);

  const setLine = (index: number, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  const submit = async () => {
    setFormError(null);
    if (!header.description.trim()) {
      setFormError('Describe the journal entry.');
      return;
    }
    const payloadLines = lines
      .filter((l) => l.account_id && (Number(l.debit) || Number(l.credit)))
      .map((l) => ({
        account_id: Number(l.account_id),
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        description: l.description || '',
      }));
    if (payloadLines.length < 2) {
      setFormError('A journal entry needs at least two lines.');
      return;
    }
    if (Math.abs(totals.difference) > 0.01) {
      setFormError(
        `Entry is not balanced. Debits ${totals.debit.toFixed(2)} vs credits ${totals.credit.toFixed(2)}.`,
      );
      return;
    }
    setSubmitting(true);
    try {
      await api('/api/accounting', {
        method: 'POST',
        params: { resource: 'journal' },
        body: { ...header, source: 'manual', lines: payloadLines },
      });
      toast.success('Journal entry created as draft');
      setOpen(false);
      setLines([{ ...emptyLine }, { ...emptyLine }]);
      setHeader({ entry_date: todayISO(), description: '', reference: '' });
      reload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create the journal entry');
    } finally {
      setSubmitting(false);
    }
  };

  const post = async (journal: Journal) => {
    try {
      await api('/api/accounting', { method: 'POST', params: { resource: 'post' }, body: { id: journal.id } });
      toast.success(`${journal.journal_no} posted to the ledger`);
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to post entry');
    }
  };

  const remove = async () => {
    if (!deleting) return;
    try {
      await api('/api/accounting', { method: 'DELETE', params: { resource: 'journal' }, body: { id: deleting.id } });
      toast.success('Journal entry deleted');
      reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete entry');
    }
  };

  const columns: DataTableColumn<Journal>[] = [
    { key: 'journal_no', header: 'Entry', render: (r) => <span className="font-mono text-xs">{r.journal_no}</span> },
    { key: 'entry_date', header: 'Date', render: (r) => formatDate(r.entry_date) },
    {
      key: 'description',
      header: 'Description',
      render: (r) => (
        <div className="min-w-[240px]">
          <p className="font-medium">{r.description}</p>
          <p className="text-xs text-muted-foreground">
            {r.lines.map((l) => l.account_code).filter(Boolean).join(' · ')}
          </p>
        </div>
      ),
    },
    { key: 'source', header: 'Source', render: (r) => <Badge variant="muted" className="capitalize">{r.source}</Badge> },
    {
      key: 'total_debit',
      header: 'Amount',
      align: 'right',
      render: (r) => formatCurrency(r.total_debit, settings?.currency),
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'created_by', header: 'By', render: (r) => <span className="text-xs">{r.created_by}</span> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      sortable: false,
      render: (r) => (
        <div className="flex justify-end gap-1">
          {r.status === 'draft' && (
            <Button variant="outline" size="sm" disabled={!canPost} onClick={() => post(r)}>
              <Send /> Post
            </Button>
          )}
          {r.status === 'draft' && (
            <Button variant="ghost" size="icon-sm" disabled={!writable} onClick={() => setDeleting(r)} aria-label="Delete entry">
              <Trash2 className="text-destructive" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Journal entries"
        description="Double-entry journal with debit/credit validation and controlled posting to the ledger."
        actions={
          <Button disabled={!writable} title={reason ?? undefined} onClick={() => setOpen(true)}>
            <NotebookPen /> New journal entry
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={data ?? []}
        loading={loading}
        searchKeys={['journal_no', 'description', 'reference', 'created_by']}
        searchPlaceholder="Search journal entries…"
        filters={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { value: 'draft', label: 'Draft' },
              { value: 'posted', label: 'Posted' },
            ],
          },
          {
            key: 'source',
            label: 'Source',
            options: [
              { value: 'manual', label: 'Manual' },
              { value: 'invoice', label: 'Invoice' },
              { value: 'payment', label: 'Payment' },
              { value: 'bill', label: 'Bill' },
            ],
          },
        ]}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>New journal entry</DialogTitle>
            <DialogDescription>
              Debits must equal credits. The entry is saved as a draft and posted by an accountant.
            </DialogDescription>
          </DialogHeader>

          {formError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {formError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label>Entry date</Label>
              <Input
                type="date"
                value={header.entry_date}
                onChange={(e) => setHeader((h) => ({ ...h, entry_date: e.target.value }))}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Description</Label>
              <Input
                value={header.description}
                placeholder="Month-end depreciation run"
                onChange={(e) => setHeader((h) => ({ ...h, description: e.target.value }))}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Lines</Label>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLines((prev) => [...prev, { ...emptyLine }])}
              >
                Add line
              </Button>
            </div>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead className="text-right">Debit (Dr)</TableHead>
                    <TableHead className="text-right">Credit (Cr)</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((line, index) => (
                    <TableRow key={index}>
                      <TableCell>
                        <Select value={line.account_id} onValueChange={(v) => setLine(index, { account_id: v })}>
                          <SelectTrigger className="h-8 min-w-[220px]">
                            <SelectValue placeholder="Select account" />
                          </SelectTrigger>
                          <SelectContent>
                            {accountOptions.map((o) => (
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
                          step="0.01"
                          value={line.debit}
                          onChange={(e) => setLine(index, { debit: e.target.value, credit: '' })}
                          className="h-8 w-28 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          step="0.01"
                          value={line.credit}
                          onChange={(e) => setLine(index, { credit: e.target.value, debit: '' })}
                          className="h-8 w-28 text-right"
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          value={line.description}
                          onChange={(e) => setLine(index, { description: e.target.value })}
                          className="h-8"
                        />
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={lines.length <= 2}
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                          aria-label="Remove line"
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
              <dl className="w-64 space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Total debits (Dr)</dt>
                  <dd className="tabular">{formatCurrency(totals.debit, settings?.currency)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Total credits (Cr)</dt>
                  <dd className="tabular">{formatCurrency(totals.credit, settings?.currency)}</dd>
                </div>
                <div className="flex justify-between border-t pt-1 font-semibold">
                  <dt>Difference</dt>
                  <dd className={Math.abs(totals.difference) > 0.01 ? 'text-destructive tabular' : 'text-success tabular'}>
                    {formatCurrency(totals.difference, settings?.currency)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" />}
              Save draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(deleting)} onOpenChange={(v) => !v && setDeleting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {deleting?.journal_no}?</DialogTitle>
            <DialogDescription>Only draft entries can be deleted. Posted entries must be reversed.</DialogDescription>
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
                  await api('/api/accounting', {
                    method: 'DELETE',
                    params: { resource: 'journal' },
                    body: { id: deleting.id },
                  });
                  toast.success('Journal entry deleted');
                  reload();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Unable to delete entry');
                }
              }}
            >
              Delete entry
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
