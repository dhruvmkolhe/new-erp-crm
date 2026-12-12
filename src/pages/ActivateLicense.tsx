import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Boxes,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import { api } from '../lib/api';
import { useLicense } from '../contexts/LicenseContext';
import { useAuth } from '../contexts/AuthContext';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { toast } from 'sonner';

export default function ActivateLicense() {
  const { license, loading, refresh } = useLicense();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [genBusy, setGenBusy] = useState(false);
  const [genCompany, setGenCompany] = useState('Vertex Demo Industries');
  const [genSeats, setGenSeats] = useState('25');

  useEffect(() => {
    if (!loading && license?.activated) {
      /* keep the user on the activation screen to review the licence */
    }
  }, [loading, license]);

  const activate = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api('/api/license', {
        method: 'POST',
        body: { key: key.trim(), activated_by: user?.email ?? 'administrator' },
        auth: false,
      });
      await refresh();
      toast.success('Perpetual licence activated — write access restored.');
      setKey('');
      navigate('/');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The licence key could not be validated.';
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const generate = async () => {
    setGenBusy(true);
    try {
      const result = await api<{ key: string }>('/api/license', {
        params: { resource: 'generate', company: genCompany, seats: Number(genSeats) || 1 },
      });
      setKey(result.key);
      toast.success('Signed licence key generated — sign it into the activation field.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to generate a key');
    } finally {
      setGenBusy(false);
    }
  };

  const deactivate = async () => {
    setBusy(true);
    try {
      await api('/api/license', { method: 'POST', body: { deactivate: true } });
      await refresh();
      toast.warning('Licence removed — the system is now locked to read-only mode.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to deactivate');
    } finally {
      setBusy(false);
    }
  };

  const activated = license?.activated;

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[1fr_1.1fr]">
      <div className="relative hidden overflow-hidden border-r bg-slate-950 p-10 text-slate-100 lg:flex lg:flex-col lg:justify-between">
        <div className="absolute inset-0 opacity-[0.07] [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:28px_28px]" />
        <div className="relative flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Boxes className="h-5 w-5" />
          </div>
          <div>
            <p className="text-base font-semibold tracking-tight">Vertex ERP</p>
            <p className="text-xs text-slate-400">Licence management</p>
          </div>
        </div>

        <div className="relative max-w-md space-y-6">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            A perpetual licence, not a subscription.
          </h1>
          <p className="text-sm leading-relaxed text-slate-400">
            Vertex ERP is sold once. Your licence key is validated offline against a signed
            HMAC-SHA256 token, stored AES-256-GCM encrypted in the database, and never phones home.
            Expiry is <span className="text-slate-200">never</span>.
          </p>
          <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-900/60 p-4 text-sm">
            <p className="flex items-center gap-2 text-slate-200">
              <ShieldCheck className="h-4 w-4 text-primary" /> Signed offline licence token
            </p>
            <p className="flex items-center gap-2 text-slate-200">
              <Lock className="h-4 w-4 text-primary" /> AES-256-GCM encrypted at rest
            </p>
            <p className="flex items-center gap-2 text-slate-200">
              <Sparkles className="h-4 w-4 text-primary" /> Unlimited upgrades, no renewal invoices
            </p>
          </div>
        </div>

        <p className="relative text-xs text-slate-500">Vertex Software · Self-hosted enterprise suite</p>
      </div>

      <div className="flex items-center justify-center p-6 md:p-10">
        <div className="w-full max-w-lg space-y-6">
          <div className="lg:hidden">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Boxes className="h-5 w-5" />
              </div>
              <p className="text-base font-semibold tracking-tight">Vertex ERP</p>
            </div>
          </div>

          <Card>
            <CardContent className="p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight">Activate your licence</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Paste the licence key issued by Vertex Software to unlock write access.
                  </p>
                </div>
                {loading ? (
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                ) : activated ? (
                  <Badge variant="success">
                    <CheckCircle2 className="mr-1 h-3 w-3" />
                    Activated
                  </Badge>
                ) : (
                  <Badge variant="warning">
                    <TriangleAlert className="mr-1 h-3 w-3" />
                    Read-only
                  </Badge>
                )}
              </div>

              {activated && license?.license && (
                <dl className="mt-5 grid grid-cols-2 gap-3 rounded-lg border bg-muted/30 p-4 text-sm">
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-muted-foreground">Licensed to</dt>
                    <dd className="mt-0.5 font-medium">{license.license.company_name}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-muted-foreground">Seats</dt>
                    <dd className="mt-0.5 font-medium tabular">{license.license.seats}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-muted-foreground">Expiry</dt>
                    <dd className="mt-0.5 font-medium">Never</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-muted-foreground">Installed</dt>
                    <dd className="mt-0.5 font-medium">
                      {license.license.installed_at
                        ? new Date(license.license.installed_at).toLocaleDateString('en-GB')
                        : '—'}
                    </dd>
                  </div>
                </dl>
              )}

              <div className="mt-5 space-y-2">
                <Label htmlFor="license-key">Licence key</Label>
                <TextareaKey value={key} onChange={setKey} />
                {error && (
                  <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {error}
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <Button onClick={activate} disabled={busy || !key.trim()} className="flex-1">
                  {busy ? <Loader2 className="animate-spin" /> : <KeyRound />}
                  Validate &amp; activate
                </Button>
                <Button variant="outline" onClick={() => navigate('/')} className="flex-1">
                  {activated ? 'Back to workspace' : 'Continue in read-only mode'}
                </Button>
              </div>

              {activated && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-3 text-destructive hover:text-destructive"
                  onClick={deactivate}
                  disabled={busy}
                >
                  Deactivate licence (locks the system)
                </Button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Administrator · issue a licence
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_110px_auto]">
                <Input
                  value={genCompany}
                  onChange={(e) => setGenCompany(e.target.value)}
                  placeholder="Company name"
                />
                <Input
                  type="number"
                  value={genSeats}
                  onChange={(e) => setGenSeats(e.target.value)}
                  placeholder="Seats"
                />
                <Button variant="secondary" onClick={generate} disabled={genBusy}>
                  {genBusy ? <Loader2 className="animate-spin" /> : null}
                  Generate
                </Button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Generates a signed, offline licence token with expiry set to never.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function TextareaKey({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <textarea
      id="license-key"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={4}
      spellCheck={false}
      placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCIsImxpYyI6InZlcnRleC1lcnAifQ.eyJsaWMiOiJ2ZXJ0ZXgtZXJwIn0.…"
      className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 font-mono text-xs shadow-sm placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
    />
  );
}
