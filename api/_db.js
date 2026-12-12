/* ============================================================================
 * Vertex ERP — active database client.
 *
 * Uses MongoDB by default (MONGO_URI / MONGO_DB from environment or .env,
 * falling back to mongodb://127.0.0.1:27017 / vertex_erp when Supabase
 * credentials are not configured).
 * The route files import from here, so switching engines needs no code change.
 * ==========================================================================*/
import fs from 'node:fs';
import path from 'node:path';

function loadDotEnv() {
  for (const file of ['.env', '.env.local']) {
    const full = path.resolve(process.cwd(), file);
    if (!fs.existsSync(full)) continue;
    for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

loadDotEnv();

const hasSupabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
if (!process.env.MONGO_URI && !hasSupabase) {
  process.env.MONGO_URI = 'mongodb://127.0.0.1:27017';
}
if (!process.env.MONGO_DB) {
  process.env.MONGO_DB = 'vertex_erp';
}

export const isMongo = Boolean(process.env.MONGO_URI);

let client;
if (isMongo) {
  const mod = await import('./_mongo.js');
  client = mod.default;
} else {
  const mod = await import('./db-client.js');
  client = mod.default;
}

export default client;
