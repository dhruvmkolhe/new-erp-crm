import crypto from 'node:crypto';
import { createClient } from 'redis';
import supabase from './_db.js';

let redisClient = null;
let redisPromise = null;
let redisDownUntil = 0;

/** Cache is an optimisation, never a hard dependency: any Redis failure
 * degrades to direct DB reads instead of 500s, with a cooldown so a dead
 * Redis does not add a connect attempt to every request. */
async function getRedis() {
  if (redisClient?.isOpen) return redisClient;
  if (Date.now() < redisDownUntil) return null;
  if (!redisPromise) {
    redisPromise = (async () => {
      const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
      const client = createClient({
        url: redisUrl,
        socket: { connectTimeout: 2000, reconnectStrategy: false },
      });
      client.on('error', () => {
        redisDownUntil = Date.now() + 30000;
      });
      await client.connect();
      redisClient = client;
      return client;
    })().catch(() => {
      redisDownUntil = Date.now() + 30000;
      return null;
    }).finally(() => {
      redisPromise = null;
    });
  }
  return redisPromise;
}

export const LICENSE_SECRET = process.env.VERTEX_LICENSE_SECRET || 'vertex-erp-offline-license-v1';

/* ------------------------------------------------------------------ CORS */
export function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

export function readBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
}

export function pick(source, fields) {
  const out = {};
  fields.forEach((f) => {
    if (source[f] !== undefined) out[f] = source[f];
  });
  return out;
}

export function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/* --------------------------------------------------------------- RBAC */
export const ROLE_PERMISSIONS = {
  admin: ['*'],
  manager: [
    'dashboard.view', 'inventory.view', 'inventory.manage', 'inventory.transfer',
    'sales.view', 'sales.manage', 'sales.order', 'sales.invoice',
    'purchase.view', 'purchase.manage', 'accounting.view', 'hr.view',
    'manufacturing.view', 'manufacturing.manage', 'reports.view', 'reports.export', 'settings.view',
  ],
  accountant: [
    'dashboard.view', 'inventory.view', 'sales.view', 'purchase.view',
    'accounting.view', 'accounting.manage', 'accounting.post', 'hr.view',
    'manufacturing.view', 'reports.view', 'reports.export', 'settings.view', 'settings.audit',
  ],
  warehouse: [
    'dashboard.view', 'inventory.view', 'inventory.manage', 'inventory.transfer',
    'purchase.view', 'manufacturing.view', 'manufacturing.manage', 'reports.view', 'settings.view',
  ],
  sales: [
    'dashboard.view', 'inventory.view', 'sales.view', 'sales.manage',
    'sales.order', 'sales.invoice', 'reports.view', 'settings.view',
  ],
};

export function can(role, permission) {
  const list = ROLE_PERMISSIONS[role];
  if (!list) return false;
  return list.includes('*') || list.includes(permission);
}

/* --------------------------------------------------------------- AUTH */
/** Decode a JWT payload without verifying the signature (MongoDB mode fallback). */
function decodeJwtPayload(token) {
  try {
    const part = token.split('.')[1];
    return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

/** Verify an HS256 JWT when a shared secret is configured. */
function verifyJwt(token) {
  const secret = process.env.AUTH_JWT_SECRET;
  if (!secret) return true;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest('base64url');
  const a = Buffer.from(expected);
  const b = Buffer.from(parts[2]);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* guard() runs on every API call; without this each request pays a
 * getUser() network round-trip + a profile SELECT. Cache token→profile
 * briefly (bounded), keyed by token hash — never the raw token. */
const profileCache = new Map();
const PROFILE_CACHE_TTL_MS = 60000;
const PROFILE_CACHE_MAX = 512;

function profileCacheGet(token) {
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const hit = profileCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > PROFILE_CACHE_TTL_MS) {
    profileCache.delete(key);
    return null;
  }
  return hit.value;
}

function profileCacheSet(token, value) {
  if (profileCache.size >= PROFILE_CACHE_MAX) profileCache.clear();
  const key = crypto.createHash('sha256').update(token).digest('hex');
  profileCache.set(key, { value, at: Date.now() });
}

export async function getProfile(req) {
  const header = req.headers.authorization || '';
  const token = header.replace('Bearer ', '').trim();
  if (!token) return null;

  const cached = profileCacheGet(token);
  if (cached) return cached;

  let email = null;
  // Local HS256 verification first when a shared secret is configured
  // (MongoDB mode) — avoids a guaranteed-throwing getUser() round-trip.
  // Falls through to getUser() when local verification does not apply.
  if (process.env.AUTH_JWT_SECRET && verifyJwt(token)) {
    const payload = decodeJwtPayload(token);
    email = (payload?.email || '').toLowerCase();
  }
  if (!email) {
    try {
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data?.user) return null;
      email = (data.user.email || '').toLowerCase();
    } catch {
      if (!verifyJwt(token)) return null;
      const payload = decodeJwtPayload(token);
      email = (payload?.email || '').toLowerCase();
      if (!email) return null;
    }
  }

  const { data: existing } = await supabase
    .from('app_users')
    .select('id,email,name,role,title,active,created_at')
    .eq('email', email)
    .maybeSingle();
  if (existing) {
    const result = { user: { email }, profile: existing };
    profileCacheSet(token, result);
    return result;
  }
  const { count } = await supabase.from('app_users').select('*', { count: 'exact', head: true });
  const role = (count || 0) === 0 ? 'admin' : 'accountant';
  const { data: created } = await supabase
    .from('app_users')
    .insert({
      email,
      name: email.split('@')[0],
      role,
      title: role === 'admin' ? 'Administrator' : 'Accountant',
      active: true,
    })
    .select()
    .single();
  const result = { user: { email }, profile: created || { email, name: email, role, active: true } };
  profileCacheSet(token, result);
  return result;
}

export async function guard(req, res, permission) {
  const ctx = await getProfile(req);
  if (!ctx) {
    res.status(401).json({ error: 'You must be signed in to perform this action.' });
    return null;
  }
  if (permission && !can(ctx.profile.role, permission)) {
    res.status(403).json({
      error: `Your role (${ctx.profile.role}) is not permitted to ${permission.replace('.', ' ')}.`,
      code: 'FORBIDDEN',
    });
    return null;
  }
  return ctx;
}

/* ------------------------------------------------------------- AUDIT */
export async function logAudit({ module, entity, entityId, action, userEmail, details }) {
  try {
    await supabase.from('audit_log').insert({
      module,
      entity,
      entity_id: entityId ?? null,
      action,
      user_email: userEmail || 'system',
      details: details || {},
      created_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[audit] write failed', err?.message);
  }
}

/* --------------------------------------------------------- LICENSE */
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlDecode = (str) => Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

export function signLicensePayload(payload) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT', lic: 'vertex-erp' }));
  const bodyEncoded = b64url(JSON.stringify(payload));
  const signature = b64url(
    crypto.createHmac('sha256', LICENSE_SECRET).update(`${header}.${bodyEncoded}`).digest(),
  );
  return `${header}.${bodyEncoded}.${signature}`;
}

export function verifyLicenseKey(key) {
  if (typeof key !== 'string' || key.trim().length < 20) {
    return { valid: false, error: 'The license key is malformed.' };
  }
  const parts = key.trim().split('.');
  if (parts.length !== 3) return { valid: false, error: 'The license key is malformed.' };
  const [header, payloadPart, signature] = parts;
  const expected = b64url(
    crypto.createHmac('sha256', LICENSE_SECRET).update(`${header}.${payloadPart}`).digest(),
  );
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, error: 'The license signature does not match. The key was not issued by Vertex Software.' };
  }
  let payload;
  try {
    payload = JSON.parse(b64urlDecode(payloadPart));
  } catch {
    return { valid: false, error: 'The license key payload could not be decoded.' };
  }
  if (payload.lic && payload.lic !== 'vertex-erp') {
    return { valid: false, error: 'This key is not a Vertex ERP license.' };
  }
  if (payload.exp !== null && payload.exp !== undefined && Number(payload.exp) * 1000 < Date.now()) {
    return { valid: false, error: 'This license expired on ' + new Date(Number(payload.exp) * 1000).toDateString() + '.', payload };
  }
  return { valid: true, payload };
}

export function encryptLicense(payload, salt) {
  const key = crypto.createHash('sha256').update(`${LICENSE_SECRET}:${salt}`).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptLicense(blob, salt) {
  try {
    const [ivPart, tagPart, dataPart] = String(blob).split('.');
    const key = crypto.createHash('sha256').update(`${LICENSE_SECRET}:${salt}`).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivPart, 'base64'));
    decipher.setAuthTag(Buffer.from(tagPart, 'base64'));
    const plain = Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64')), decipher.final()]);
    return JSON.parse(plain.toString('utf8'));
  } catch {
    return null;
  }
}

let licenseStateCache = null;
let licenseStateCacheAt = 0;
const LICENSE_CACHE_TTL_MS = 30000;

/** Called by license activate/deactivate so the lock flips immediately
 * instead of serving the old state until process restart. */
export function invalidateLicenseState() {
  licenseStateCache = null;
  licenseStateCacheAt = 0;
}

export async function getLicenseState() {
  if (licenseStateCache && Date.now() - licenseStateCacheAt < LICENSE_CACHE_TTL_MS) {
    return licenseStateCache;
  }
  licenseStateCacheAt = Date.now();
  const { data: row, error } = await supabase
    .from('licenses')
    .select('*')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!row) {
    licenseStateCache = { activated: false, status: 'missing', read_only: true, license: null };
    return licenseStateCache;
  }
  const payload = decryptLicense(row.encrypted_key, row.instance_salt);
  if (!payload) {
    licenseStateCache = {
      activated: false,
      status: 'invalid',
      read_only: true,
      license: {
        company_name: row.company_name,
        seats: row.seats,
        expiry: row.expiry,
        issued_at: row.issued_at,
        installed_at: row.installed_at,
        activated_by: row.activated_by,
        key_preview: previewKey(row.encrypted_key),
        perpetual: true,
      },
    };
    return licenseStateCache;
  }
  const check = verifyLicenseKey(payload.raw_key || '');
  licenseStateCache = {
    activated: true,
    status: 'active',
    read_only: false,
    license: {
      company_name: row.company_name,
      seats: row.seats,
      expiry: row.expiry ?? 'Never',
      issued_at: row.issued_at,
      installed_at: row.installed_at,
      activated_by: row.activated_by,
      key_preview: previewKey(row.encrypted_key),
      perpetual: true,
    },
  };
  return licenseStateCache;
}

function previewKey(blob) {
  if (!blob) return null;
  return `••••••••${String(blob).slice(-6)}`;
}

export async function licenseGuard(res) {
  const state = await getLicenseState();
  if (!state.activated) {
    res.status(403).json({
      error:
        'A valid perpetual license is required to modify data. Vertex ERP is currently locked to read-only mode.',
      code: 'LICENSE_REQUIRED',
    });
    return false;
  }
  return true;
}

/* ------------------------------------------------------- DB HELPERS */
export async function list(table, opts = {}) {
  let q = supabase.from(table).select(opts.select || '*');
  Object.entries(opts.filters || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value)) q = q.in(key, value);
    else q = q.eq(key, value);
  });
  if (opts.order) q = q.order(opts.order, { ascending: opts.ascending ?? true });
  if (opts.limit) q = q.limit(opts.limit);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

export async function insertRow(table, payload) {
  const { data, error } = await supabase.from(table).insert(payload).select().single();
  if (error) throw error;
  return data;
}

/** One round-trip for N rows (vs. N serial inserts). Returns inserted rows. */
export async function insertRows(table, payloads) {
  if (!payloads?.length) return [];
  const { data, error } = await supabase.from(table).insert(payloads).select();
  if (error) throw error;
  return data || [];
}

/** One `id IN (...)` query → Map(id → row). Replaces per-item list() N+1s. */
export async function rowsById(table, ids, select = '*') {
  const unique = [...new Set((ids || []).filter((v) => v !== null && v !== undefined))];
  if (!unique.length) return new Map();
  const rows = await list(table, { select, filters: { id: unique } });
  return new Map(rows.map((r) => [r.id, r]));
}

export async function updateRow(table, id, payload) {
  const { data, error } = await supabase.from(table).update(payload).eq('id', id).select().single();
  if (error) throw error;
  return data;
}

export async function deleteRow(table, id) {
  const { error } = await supabase.from(table).delete().eq('id', id);
  if (error) throw error;
  return { ok: true };
}

export async function nextDocNo(table, column, prefix) {
  const year = new Date().getFullYear();
  // Zero-padded suffixes sort lexicographically within a year, so the
  // latest row is the max — one indexed row instead of a full-table scan
  // of every document ever issued with this prefix.
  const { data } = await supabase
    .from(table)
    .select(column)
    .like(column, `${prefix}-${year}-%`)
    .order(column, { ascending: false })
    .limit(1);
  const match = String(data?.[0]?.[column] || '').match(/(\d+)$/);
  const max = match ? Number(match[1]) : 0;
  return `${prefix}-${year}-${String(max + 1).padStart(5, '0')}`;
}

export async function ensureAccount(code, name, type) {
  const existing = await list('accounts', { filters: { code }, limit: 1 });
  if (existing[0]) return existing[0];
  const created = await insertRow('accounts', {
    code,
    name,
    type,
    group_name: type.charAt(0).toUpperCase() + type.slice(1),
    is_system: true,
    active: true,
    created_at: new Date().toISOString(),
  });
  return created;
}

export async function postJournal({ entry_date, description, reference, source, created_by, status, lines }) {
  const journalNo = await nextDocNo('journal_entries', 'journal_no', 'JE');
  const entry = await insertRow('journal_entries', {
    journal_no: journalNo,
    entry_date: entry_date || new Date().toISOString().slice(0, 10),
    description: description || '',
    reference: reference || '',
    status: status || 'draft',
    source: source || 'manual',
    created_by: created_by || 'system',
    created_at: new Date().toISOString(),
    posted_at: status === 'posted' ? new Date().toISOString() : null,
  });
  if (lines?.length) {
    await insertRows(
      'journal_lines',
      lines.map((line) => ({
        journal_id: entry.id,
        account_id: Number(line.account_id),
        debit: num(line.debit),
        credit: num(line.credit),
        description: line.description || '',
        partner: line.partner || '',
      })),
    );
  }
  return entry;
}

export async function adjustStock(productId, warehouseId, delta) {
  const { data: existing } = await supabase
    .from('stock_levels')
    .select('id,quantity')
    .eq('product_id', productId)
    .eq('warehouse_id', warehouseId)
    .maybeSingle();
  const now = new Date().toISOString();
  if (existing) {
    const { data, error } = await supabase
      .from('stock_levels')
      .update({ quantity: num(existing.quantity) + delta, updated_at: now })
      .eq('id', existing.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }
  const { data, error } = await supabase
    .from('stock_levels')
    .insert({ product_id: productId, warehouse_id: warehouseId, quantity: delta, reserved: 0, updated_at: now })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export function sum(rows, field) {
  return rows.reduce((acc, row) => acc + num(row[field]), 0);
}

const inflightQueries = new Map();

export async function cachedQuery(key, fetchFn, ttl = 300) {
  const redis = await getRedis().catch(() => null);
  if (redis) {
    try {
      const cached = await redis.get(key);
      if (cached) return JSON.parse(cached);
    } catch {
      /* fall through to DB */
    }
  }
  // Stampede guard: N concurrent misses share one DB computation.
  let pending = inflightQueries.get(key);
  if (!pending) {
    pending = (async () => {
      const result = await fetchFn();
      if (redis) {
        try {
          await redis.set(key, JSON.stringify(result), 'EX', ttl);
        } catch {
          /* cache write is best-effort */
        }
      }
      return result;
    })().finally(() => inflightQueries.delete(key));
    inflightQueries.set(key, pending);
  }
  return pending;
}

/** Drop cached keys after a mutation — otherwise catalog reads stay stale
 * for their full TTL (up to 15 min for valuation). Best-effort. */
export async function invalidateCacheKeys(...keys) {
  const redis = await getRedis().catch(() => null);
  if (!redis || !keys.length) return;
  try {
    await redis.del(keys);
  } catch {
    /* ignore */
  }
}

export function makeCacheKey(prefix, ...args) {
  const hash = args.map((a) => JSON.stringify(a)).filter((s) => s !== '{}').join(':');
  return `${prefix}:${hash}`;
}
