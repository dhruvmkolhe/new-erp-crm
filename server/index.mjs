import dns from 'node:dns';
dns.setServers(['8.8.8.8', '1.1.1.1']);
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import db, { isMongo } from '../api/_db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');
const JWT_SECRET = process.env.AUTH_JWT_SECRET || 'vertex-erp-local-jwt-secret';
if (!process.env.AUTH_JWT_SECRET && isMongo) {
  process.env.AUTH_JWT_SECRET = JWT_SECRET;
}

/* NOTE: the previous per-GET Redis lookup here was read-never-write (pure
 * latency, plus a hard failure when Redis was down) and its key ignored the
 * caller's identity, so it could serve one user's payload to another.
 * Response caching now lives in api/_lib.js cachedQuery(), which is
 * mutation-invalidated and degrades gracefully. */

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signJwt(payload) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyJwtToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${parts[0]}.${parts[1]}`).digest('base64url');
  const a = Buffer.from(expected);
  const b = Buffer.from(parts[2]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

function buildAuthSession(userRow) {
  const now = Math.floor(Date.now() / 1000);
  const expiresIn = 86400;
  const accessToken = signJwt({
    sub: String(userRow.id),
    email: userRow.email,
    role: userRow.role,
    aud: 'authenticated',
    iat: now,
    exp: now + expiresIn,
  });
  const refreshToken = signJwt({
    sub: String(userRow.id),
    email: userRow.email,
    type: 'refresh',
    iat: now,
    exp: now + expiresIn * 7,
  });
  return {
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: expiresIn,
    expires_at: now + expiresIn,
    refresh_token: refreshToken,
    user: {
      id: String(userRow.id),
      aud: 'authenticated',
      role: 'authenticated',
      email: userRow.email,
      email_confirmed_at: userRow.created_at || new Date().toISOString(),
      user_metadata: { name: userRow.name, role: userRow.role },
      app_metadata: { provider: 'email', providers: ['email'] },
      created_at: userRow.created_at || new Date().toISOString(),
    },
  };
}

const localPasswords = new Map();

const handlers = {
  license: (await import('../api/license.js')).default,
  catalog: (await import('../api/catalog.js')).default,
  sales: (await import('../api/sales.js')).default,
  purchase: (await import('../api/purchase.js')).default,
  accounting: (await import('../api/accounting.js')).default,
  hr: (await import('../api/hr.js')).default,
  manufacturing: (await import('../api/manufacturing.js')).default,
  system: (await import('../api/system.js')).default,
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function makeRes(res) {
  const api = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      api.headers[k] = v;
      res.setHeader(k, v);
      return api;
    },
    status(code) {
      api.statusCode = code;
      res.statusCode = code;
      return api;
    },
    json(payload) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(payload));
      return api;
    },
    end(payload) {
      res.end(payload);
      return api;
    },
  };
  return api;
}

function withCache(res, ttl = 300) {
  res.setHeader('Cache-Control', `public, max-age=${ttl}, stale-while-revalidate=${ttl * 2}`);
  return;
}

const MAX_BODY_BYTES = 1024 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        // Unbounded bodies are a memory-exhaustion vector under load.
        req.destroy();
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.xml', '.txt']);

async function serveStatic(req, res, url) {
  const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  let filePath = path.join(DIST, path.normalize(requested).replace(/^(\.\.[/\\])+/, ''));
  let stat;
  try {
    stat = await fs.promises.stat(filePath);
    if (stat.isDirectory()) throw new Error('dir');
  } catch {
    filePath = path.join(DIST, 'index.html');
    stat = await fs.promises.stat(filePath);
  }
  const ext = path.extname(filePath).toLowerCase();
  const isHashedAsset = filePath.includes(`${path.sep}assets${path.sep}`);
  const etag = `"${stat.size}-${Math.floor(stat.mtimeMs).toString(36)}"`;
  res.setHeader('ETag', etag);
  // Hashed /assets/* are immutable; the SPA shell must revalidate.
  res.setHeader(
    'Cache-Control',
    isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
  );
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304);
    res.end();
    return;
  }
  const wantsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '') && COMPRESSIBLE.has(ext) && stat.size > 1024;
  // All headers must be set BEFORE writeHead (setHeader afterwards throws).
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  if (wantsGzip) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
  }
  res.writeHead(200);
  const source = fs.createReadStream(filePath);
  try {
    if (wantsGzip) {
      await pipeline(source, zlib.createGzip({ level: 6 }), res);
    } else {
      await pipeline(source, res);
    }
  } catch {
    res.destroy();
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'ok', service: 'vertex-erp' }));
  }

  if (isMongo && url.pathname.startsWith('/auth/v1/')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, apikey, x-client-info, x-supabase-api-version');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    const route = url.pathname.replace(/^\/auth\/v1\//, '');
    let body = {};
    try {
      body = req.method === 'GET' || req.method === 'HEAD' ? {} : await readBody(req);
    } catch (err) {
      res.writeHead(err.statusCode || 400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: err.message }));
    }

    if (route === 'token' && req.method === 'POST') {
      const grantType = url.searchParams.get('grant_type');
      if (grantType === 'password') {
        const email = String(body.email || '').toLowerCase().trim();
        const password = String(body.password || '');
        const { data: userRow } = await db.from('app_users').select('*').eq('email', email).maybeSingle();
        const expectedPassword = localPasswords.get(email) || 'password123';
        if (!userRow || !userRow.active || password !== expectedPassword) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid login credentials' }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(buildAuthSession(userRow)));
      }
      if (grantType === 'refresh_token') {
        const payload = verifyJwtToken(body.refresh_token);
        if (!payload?.email) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid refresh token' }));
        }
        const { data: userRow } = await db.from('app_users').select('*').eq('email', payload.email).maybeSingle();
        if (!userRow || !userRow.active) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'User inactive' }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(buildAuthSession(userRow)));
      }
    }

    if (route === 'signup' && req.method === 'POST') {
      const email = String(body.email || '').toLowerCase().trim();
      const password = String(body.password || '');
      if (!email || password.length < 6) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'validation_failed', error_description: 'Valid email and password (6+ chars) required' }));
      }
      const { data: existing } = await db.from('app_users').select('*').eq('email', email).maybeSingle();
      if (existing) {
        res.writeHead(422, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'user_already_exists', error_description: 'User already registered' }));
      }
      const { count } = await db.from('app_users').select('*', { count: 'exact', head: true });
      const role = (count || 0) === 0 ? 'admin' : 'accountant';
      const { data: created } = await db
        .from('app_users')
        .insert({
          email,
          name: email.split('@')[0].replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          role,
          title: role === 'admin' ? 'Administrator' : 'Accountant',
          active: true,
          created_at: new Date().toISOString(),
        })
        .select()
        .single();
      localPasswords.set(email, password);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(buildAuthSession(created)));
    }

    if (route === 'user' && req.method === 'GET') {
      const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const payload = verifyJwtToken(token);
      if (!payload?.email) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'unauthorized', error_description: 'Invalid or expired token' }));
      }
      const { data: userRow } = await db.from('app_users').select('*').eq('email', payload.email).maybeSingle();
      if (!userRow) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'user_not_found' }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(buildAuthSession(userRow).user));
    }

    if (route === 'logout' && req.method === 'POST') {
      res.writeHead(204);
      return res.end();
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: `Unsupported auth route ${route}` }));
  }

  if (url.pathname.startsWith('/api/')) {
    const name = url.pathname.replace(/^\/api\//, '').replace(/\.js$/, '').split('/')[0];
    const handler = handlers[name];
    if (!handler) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: `Unknown API route ${name}` }));
    }
    const query = Object.fromEntries(url.searchParams.entries());
    let body = {};
    try {
      body = req.method === 'GET' || req.method === 'HEAD' ? {} : await readBody(req);
    } catch (err) {
      res.writeHead(err.statusCode || 400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: err.message }));
    }
    const shimReq = Object.assign(req, { query, body });
    const shimRes = makeRes(res);
    try {
      await handler(shimReq, shimRes);
    } catch (err) {
      console.error('[api]', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    }
    return;
  }

  await serveStatic(req, res, url);
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

const PORT = process.env.PORT || 8080;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Vertex ERP listening on http://0.0.0.0:${PORT}`);
});
