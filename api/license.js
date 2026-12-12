import supabase from './_db.js';
import {
  cors,
  readBody,
  guard,
  licenseGuard,
  logAudit,
  getLicenseState,
  invalidateLicenseState,
  verifyLicenseKey,
  encryptLicense,
  signLicensePayload,
  LICENSE_SECRET,
} from './_lib.js';
import crypto from 'node:crypto';

function preview(licenseKey) {
  const parts = String(licenseKey).split('.');
  if (parts.length !== 3) return '••••••••';
  return `${parts[0].slice(0, 10)}…${parts[2].slice(-8)}`;
}

export default async function handler(req, res) {
  if (cors(req, res)) return;

  try {
    if (req.method === 'GET') {
      const resource = String(req.query.resource || 'status');

      if (resource === 'generate') {
        const ctx = await guard(req, res, 'settings.license');
        if (!ctx) return;
        const company = String(req.query.company || 'Vertex Demo Industries');
        const seats = Number(req.query.seats || 25);
        const payload = {
          lic: 'vertex-erp',
          v: 1,
          product: 'vertex-erp',
          company,
          seats,
          exp: null,
          perpetual: true,
          iat: Math.floor(Date.now() / 1000),
        };
        const key = signLicensePayload(payload);
        return res.status(200).json({ key, payload });
      }

      const state = await getLicenseState();
      return res.status(200).json(state);
    }

    if (req.method === 'POST') {
      const payload = readBody(req);

      if (payload.deactivate) {
        const ctx = await guard(req, res, 'settings.license');
        if (!ctx) return;
        await supabase.from('licenses').delete().gte('id', 0);
        invalidateLicenseState();
        await logAudit({
          module: 'licensing',
          entity: 'license',
          action: 'DEACTIVATED',
          userEmail: ctx.user.email,
          details: { note: 'License removed — system locked to read-only mode' },
        });
        const state = await getLicenseState();
        return res.status(200).json(state);
      }

      const key = String(payload.key || '').trim();
      if (!key) return res.status(400).json({ error: 'A license key is required.' });

      const check = verifyLicenseKey(key);
      if (!check.valid) {
        await logAudit({
          module: 'licensing',
          entity: 'license',
          action: 'ACTIVATION_FAILED',
          userEmail: 'anonymous',
          details: { reason: check.error },
        });
        return res.status(400).json({ error: check.error, code: 'INVALID_LICENSE' });
      }

      const lic = check.payload;
      const salt = crypto.randomBytes(16).toString('hex');
      const stored = encryptLicense(
        { ...lic, raw_key: key },
        salt,
      );
      const company = String(lic.company || payload.company_name || 'Licensed Company');
      const seats = Number(lic.seats || 1);
      const expiry = lic.exp ? new Date(Number(lic.exp) * 1000).toISOString() : null;

      const { data: existing } = await supabase.from('licenses').select('id').order('id', { ascending: false }).limit(1).maybeSingle();
      const record = {
        encrypted_key: stored,
        company_name: company,
        seats,
        expiry,
        issued_at: lic.iat ? new Date(Number(lic.iat) * 1000).toISOString() : new Date().toISOString(),
        installed_at: new Date().toISOString(),
        activated_by: payload.activated_by || 'administrator',
        status: 'active',
        instance_salt: salt,
      };

      if (existing) {
        await supabase.from('licenses').update(record).eq('id', existing.id);
      } else {
        await supabase.from('licenses').insert(record);
      }
      invalidateLicenseState();

      await logAudit({
        module: 'licensing',
        entity: 'license',
        action: 'ACTIVATED',
        userEmail: payload.activated_by || 'administrator',
        details: { company, seats, perpetual: true },
      });

      const state = await getLicenseState();
      return res.status(200).json({ ...state, key_preview: preview(key) });
    }

    if (req.method === 'DELETE') {
      const ctx = await guard(req, res, 'settings.license');
      if (!ctx) return;
      await supabase.from('licenses').delete().gte('id', 0);
      invalidateLicenseState();
      await logAudit({
        module: 'licensing',
        entity: 'license',
        action: 'DEACTIVATED',
        userEmail: ctx.user.email,
        details: {},
      });
      const state = await getLicenseState();
      return res.status(200).json(state);
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[license] error', err);
    return res.status(500).json({ error: err.message });
  }
}
