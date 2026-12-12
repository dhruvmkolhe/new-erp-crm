import { useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { Link } from 'react-router-dom';
import {
  Building2,
  KeyRound,
  Palette,
  ScrollText,
  ShieldCheck,
  Users,
  Coins,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '../components/PageHeader';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Badge } from '../components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { Switch } from '../components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { useSettings } from '../contexts/SettingsContext';
import { useTheme, ACCENT_PRESETS } from '../contexts/ThemeContext';
import { useLicense } from '../contexts/LicenseContext';
import { useAuth } from '../contexts/AuthContext';
import { useApiResource } from '../lib/useResource';
import { api } from '../lib/api';
import { usePermission } from '../lib/usePermission';
import { CURRENCIES, formatDateTime, initials } from '../lib/utils';
import { ROLE_LABELS, type Role } from '../lib/rbac';

type UserRow = {
  id: number;
  email: string;
  name: string;
  role: string;
  title: string;
  active: boolean;
  created_at: string;
};

type AuditRow = {
  id: number;
  module: string;
  entity: string;
  entity_id: number;
  action: string;
  user_email: string;
  details: Record<string, unknown>;
  created_at: string;
};

const profileSchema = z.object({
  company_name: z.string().min(2, 'Enter a company name'),
  legal_name: z.string().min(2, 'Enter the legal entity name'),
  tax_id: z.string().min(4, 'Enter a tax registration number'),
  email: z.string().email('Enter a valid email address'),
  phone: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  country: z.string().optional(),
  currency: z.string().min(3, 'Select a currency'),
  currency_symbol: z.string().min(1, 'Enter a currency symbol'),
  fiscal_year_start: z.string().optional(),
  timezone: z.string().optional(),
});

export default function Settings() {
  const { settings, refresh } = useSettings();
  const { accent, setAccent } = useTheme();
  const { license } = useLicense();
  const { user } = useAuth();
  const { writable: canManage } = usePermission('settings.manage');
  const { writable: canAudit } = usePermission('settings.audit');
  const { writable: canUsers } = usePermission('users.manage');

  const [form, setForm] = useState({
    company_name: '',
    legal_name: '',
    tax_id: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    country: '',
    currency: 'USD',
    currency_symbol: '₹',
    fiscal_year_start: '04-01',
    timezone: 'Asia/Kolkata',
  });
  const [manufacturing, setManufacturing] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const users = useApiResource<UserRow[]>('/api/system', { resource: 'users' });
  const audit = useApiResource<AuditRow[]>('/api/system', { resource: 'audit', limit: 150 });

  useEffect(() => {
    if (!settings) return;
    setForm({
      company_name: settings.company_name ?? '',
      legal_name: settings.legal_name ?? '',
      tax_id: settings.tax_id ?? '',
      email: settings.email ?? '',
      phone: settings.phone ?? '',
      address: settings.address ?? '',
      city: settings.city ?? '',
      country: settings.country ?? '',
      currency: settings.currency ?? 'USD',
      currency_symbol: settings.currency_symbol ?? '₹',
      fiscal_year_start: settings.fiscal_year_start ?? '04-01',
      timezone: settings.timezone ?? 'Asia/Kolkata',
    });
    setManufacturing(settings.manufacturing_enabled !== false);
  }, [settings]);

  const set = (key: string, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const saveProfile = async () => {
    const parsed = profileSchema.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      parsed.error.issues.forEach((issue) => {
        const key = issue.path.join('.') || '_';
        if (!next[key]) next[key] = issue.message;
      });
      setErrors(next);
      toast.error('Please correct the highlighted fields');
      return;
    }
    setSaving(true);
    try {
      await api('/api/system', { method: 'POST', params: { resource: 'settings' }, body: form });
      await refresh();
      toast.success('Company profile updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save settings');
    } finally {
      setSaving(false);
    }
  };

  const toggleManufacturing = async (value: boolean) => {
    setManufacturing(value);
    try {
      await api('/api/system', {
        method: 'POST',
        params: { resource: 'settings' },
        body: { manufacturing_enabled: value },
      });
      await refresh();
      toast.success(value ? 'Manufacturing module enabled' : 'Manufacturing module disabled');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update modules');
    }
  };

  const changeRole = async (row: UserRow, role: string) => {
    try {
      await api('/api/system', { method: 'PUT', params: { resource: 'user' }, body: { id: row.id, role } });
      toast.success(`${row.name} is now ${ROLE_LABELS[role as Role]}`);
      users.reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to change role');
    }
  };

  const auditColumns: DataTableColumn<AuditRow>[] = [
    { key: 'created_at', header: 'When', render: (r) => formatDateTime(r.created_at) },
    { key: 'module', header: 'Module', render: (r) => <Badge variant="muted" className="capitalize">{r.module}</Badge> },
    { key: 'entity', header: 'Entity', render: (r) => <span className="capitalize">{r.entity.replace(/_/g, ' ')}</span> },
    {
      key: 'action',
      header: 'Action',
      render: (r) => (
        <Badge variant={r.action === 'DELETED' ? 'destructive' : r.action.includes('POST') || r.action.includes('ACTIVAT') ? 'success' : 'info'}>
          {r.action.replace(/_/g, ' ')}
        </Badge>
      ),
    },
    { key: 'user_email', header: 'User', render: (r) => <span className="text-xs">{r.user_email}</span> },
    {
      key: 'details',
      header: 'Details',
      sortable: false,
      render: (r) => (
        <span className="text-xs text-muted-foreground">
          {Object.entries(r.details ?? {})
            .map(([k, v]) => `${k}: ${String(v)}`)
            .join(' · ') || '—'}
        </span>
      ),
    },
  ];

  const userColumns: DataTableColumn<UserRow>[] = [
    {
      key: 'name',
      header: 'User',
      render: (r) => (
        <div className="flex min-w-[220px] items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary">
            {initials(r.name)}
          </span>
          <div>
            <p className="font-medium">{r.name}</p>
            <p className="text-xs text-muted-foreground">{r.email}</p>
          </div>
        </div>
      ),
    },
    { key: 'title', header: 'Title' },
    {
      key: 'role',
      header: 'Role',
      render: (r) =>
        canUsers ? (
          <Select value={r.role} onValueChange={(v) => changeRole(r, v)}>
            <SelectTrigger className="h-8 w-[180px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(ROLE_LABELS) as Role[]).map((role) => (
                <SelectItem key={role} value={role}>
                  {ROLE_LABELS[role]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Badge variant="info">{ROLE_LABELS[r.role as Role] ?? r.role}</Badge>
        ),
    },
    { key: 'active', header: 'Status', render: (r) => (r.active ? <Badge variant="success">Active</Badge> : <Badge variant="muted">Disabled</Badge>) },
  ];

  const currencyOptions = useMemo(() => CURRENCIES, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        description="Company profile, localisation, white-labelling, role assignment, licensing and the audit trail."
      />

      <Tabs defaultValue="profile">
        <TabsList className="flex-wrap">
          <TabsTrigger value="profile">
            <Building2 className="mr-1.5 h-4 w-4" /> Company
          </TabsTrigger>
          <TabsTrigger value="localisation">
            <Coins className="mr-1.5 h-4 w-4" /> Localisation
          </TabsTrigger>
          <TabsTrigger value="appearance">
            <Palette className="mr-1.5 h-4 w-4" /> Appearance
          </TabsTrigger>
          <TabsTrigger value="users">
            <Users className="mr-1.5 h-4 w-4" /> Users &amp; roles
          </TabsTrigger>
          <TabsTrigger value="licence">
            <KeyRound className="mr-1.5 h-4 w-4" /> Licence
          </TabsTrigger>
          <TabsTrigger value="audit">
            <ScrollText className="mr-1.5 h-4 w-4" /> Audit log
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <Card>
            <CardHeader>
              <CardTitle>Company profile</CardTitle>
              <CardDescription>
                Appears on invoices, statements and reports across every module.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Trading name" name="company_name" value={form.company_name} onChange={set} error={errors.company_name} disabled={!canManage} />
                <Field label="Legal entity" name="legal_name" value={form.legal_name} onChange={set} error={errors.legal_name} disabled={!canManage} />
                <Field label="GSTIN" name="tax_id" value={form.tax_id} onChange={set} error={errors.tax_id} disabled={!canManage} />
                <Field label="Email" name="email" value={form.email} onChange={set} error={errors.email} disabled={!canManage} />
                <Field label="Phone" name="phone" value={form.phone} onChange={set} error={errors.phone} disabled={!canManage} />
                <Field label="City" name="city" value={form.city} onChange={set} error={errors.city} disabled={!canManage} />
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="address">Registered address</Label>
                  <Input
                    id="address"
                    value={form.address}
                    onChange={(e) => set('address', e.target.value)}
                    disabled={!canManage}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="country">Country</Label>
                  <Input id="country" value={form.country} onChange={(e) => set('country', e.target.value)} disabled={!canManage} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="fiscal">Fiscal year starts (dd-mm)</Label>
                  <Input
                    id="fiscal"
                    value={form.fiscal_year_start}
                    placeholder="04-01"
                    onChange={(e) => set('fiscal_year_start', e.target.value)}
                    disabled={!canManage}
                  />
                  <p className="text-xs text-muted-foreground">Indian fiscal year runs 1 April to 31 March.</p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border px-4 py-3">
                <div>
                  <p className="text-sm font-medium">Manufacturing module</p>
                  <p className="text-xs text-muted-foreground">
                    Show bills of materials and work orders in navigation and reporting.
                  </p>
                </div>
                <Switch checked={manufacturing} onCheckedChange={toggleManufacturing} disabled={!canManage} />
              </div>

              <div className="flex justify-end">
                <Button onClick={saveProfile} disabled={!canManage || saving}>
                  {saving && <Loader2 className="animate-spin" />}
                  Save company profile
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="localisation">
          <Card>
            <CardHeader>
              <CardTitle>Multi-currency &amp; localisation</CardTitle>
              <CardDescription>
                The base currency drives every report; documents retain the currency they were raised in.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label>Base currency</Label>
                  <Select value={form.currency} onValueChange={(v) => set('currency', v)} disabled={!canManage}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {currencyOptions.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Base currency for statutory reports and GST returns (INR for Indian filing).
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="symbol">Symbol</Label>
                  <Input id="symbol" value={form.currency_symbol} onChange={(e) => set('currency_symbol', e.target.value)} disabled={!canManage} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="tz">Timezone</Label>
                  <Input id="tz" value={form.timezone} onChange={(e) => set('timezone', e.target.value)} disabled={!canManage} />
                </div>
              </div>
              <div className="rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground">
                Invoices and quotations store their own currency code, so multi-currency documents remain accurate when
                the base currency changes.
              </div>
              <div className="flex justify-end">
                <Button onClick={saveProfile} disabled={!canManage || saving}>
                  {saving && <Loader2 className="animate-spin" />}
                  Save localisation
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="appearance">
          <Card>
            <CardHeader>
              <CardTitle>White-label accent</CardTitle>
              <CardDescription>
                Choose the single accent colour used across buttons, charts, focus rings and active navigation.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {ACCENT_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    onClick={() => setAccent(preset.value)}
                    className={`flex items-center gap-2 rounded-lg border p-3 text-left text-sm transition-colors ${
                      accent.toLowerCase() === preset.value.toLowerCase()
                        ? 'border-primary ring-1 ring-primary/40'
                        : 'hover:bg-accent/60'
                    }`}
                  >
                    <span
                      className="h-5 w-5 shrink-0 rounded-full"
                      style={{ backgroundColor: preset.value }}
                    />
                    <span className="truncate">{preset.name}</span>
                  </button>
                ))}
              </div>
              <div className="flex items-end gap-3">
                <div className="space-y-2">
                  <Label htmlFor="custom">Custom accent</Label>
                  <Input
                    id="custom"
                    type="color"
                    value={accent}
                    onChange={(e) => setAccent(e.target.value)}
                    className="h-9 w-20 p-1"
                  />
                </div>
                <p className="pb-2 text-sm text-muted-foreground">
                  Current accent <span className="font-mono text-foreground">{accent}</span>
                </p>
              </div>
              <div className="rounded-lg border p-4">
                <p className="mb-3 text-sm font-medium">Preview</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button>Primary action</Button>
                  <Button variant="outline">Outline</Button>
                  <Button variant="secondary">Secondary</Button>
                  <Button variant="destructive">Destructive</Button>
                  <Badge>Badge</Badge>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="users">
          <Card>
            <CardHeader>
              <CardTitle>Users &amp; roles</CardTitle>
              <CardDescription>
                Role-based access control — each role is gated per module with granular permissions.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!canUsers ? (
                <div className="rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
                  Only administrators can view and assign user roles.
                </div>
              ) : (
                <DataTable
                  columns={userColumns}
                  data={users.data ?? []}
                  loading={users.loading}
                  searchKeys={['name', 'email', 'title', 'role']}
                  searchPlaceholder="Search users…"
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="licence">
          <Card>
            <CardHeader>
              <CardTitle>Perpetual licence</CardTitle>
              <CardDescription>
                One-time licence. No subscription, no renewal, no recurring billing.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-start gap-3 rounded-lg border p-4">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-success" />
                <div className="flex-1">
                  <p className="font-medium">
                    {license?.activated ? 'Licence active' : 'Licence not activated — read-only mode'}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {license?.license
                      ? `Licensed to ${license.license.company_name} · ${license.license.seats} seats · expiry never`
                      : 'Activate a licence to unlock write access across all modules.'}
                  </p>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link to="/activate">Manage licence</Link>
                </Button>
              </div>
              <dl className="grid gap-4 sm:grid-cols-3">
                <div>
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">Licensed to</dt>
                  <dd className="mt-1 font-medium">{license?.license?.company_name ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">Seats</dt>
                  <dd className="mt-1 font-medium tabular">{license?.license?.seats ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wide text-muted-foreground">Expiry</dt>
                  <dd className="mt-1 font-medium">Never</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audit">
          <Card>
            <CardHeader>
              <CardTitle>Audit log</CardTitle>
              <CardDescription>
                Every create, update, delete and workflow action performed in this installation.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!canAudit ? (
                <div className="rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
                  Your role cannot view the audit trail. Administrators and accountants have access.
                </div>
              ) : (
                <DataTable
                  columns={auditColumns}
                  data={audit.data ?? []}
                  loading={audit.loading}
                  searchKeys={['module', 'entity', 'action', 'user_email']}
                  searchPlaceholder="Search the audit trail…"
                  pageSize={15}
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <p className="text-xs text-muted-foreground">
        Signed in as {user?.email}. Settings changes are recorded in the audit log.
      </p>
    </div>
  );
}

function Field({
  label,
  name,
  value,
  onChange,
  error,
  disabled,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (key: string, value: string) => void;
  error?: string;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} value={value} onChange={(e) => onChange(name, e.target.value)} disabled={disabled} />
      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
