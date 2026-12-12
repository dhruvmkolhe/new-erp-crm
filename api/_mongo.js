/* ============================================================================
 * Vertex ERP — MongoDB adapter exposing the same chainable API the ERP routes
 * already speak (a PostgREST/Supabase-style query builder).
 *
 * This is what makes the MongoDB migration a drop-in: `api/_db.js` hands the
 * routes either the Supabase client or this adapter, and every route file
 * keeps working unchanged.
 *
 *   select('*')                     → all fields
 *   select('*, customers(name,code)')→ relation join (resolved via _schema.js)
 *   eq / in / gte / lte / gt / lt    → filters
 *   order(col, { ascending })       → sort
 *   limit / range                   → paging
 *   insert / update / delete        → mutations (insert returns _id as `id`)
 *   single / maybeSingle            → single-row result
 *   select('*', { count:'exact', head:true }) → row count
 * ==========================================================================*/
import { MongoClient } from 'mongodb';
import { RELATIONS, TYPES } from './_schema.js';

const DB_NAME = process.env.MONGO_DB || 'vertex_erp';

let clientPromise = null;
let dbRef = null;
let indexesPromise = null;

async function getDb() {
  if (dbRef) return dbRef;
  if (!clientPromise) {
    const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017';
    const client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 8000,
      maxPoolSize: Number(process.env.MONGO_POOL_SIZE || 20),
      minPoolSize: 2,
    });
    clientPromise = client.connect();
  }
  const client = await clientPromise;
  dbRef = client.db(process.env.MONGO_DB || DB_NAME);

  // Index builds must not block the first request (cold start paid ~25
  // sequential createIndex round-trips). Build in parallel, in background;
  // queries still work unindexed in the meantime.
  if (!indexesPromise) {
    indexesPromise = createIndexes(dbRef).catch((err) => {
      console.error('[mongo] index creation failed', err?.message);
    });
  }

  return dbRef;
}

async function createIndexes(db) {
  const ensureIndex = async (collection, key, opts) => {
    try {
      await collection.createIndex(key, opts);
    } catch (err) {
      if (err?.code !== 85 && err?.code !== 86 && err?.code !== 11000) throw err;
    }
  };
  const specs = {
    app_users: [[{ email: 1 }, { unique: true }], [{ id: 1 }]],
    products: [[{ sku: 1 }, { unique: true }], [{ name: 1 }], [{ active: 1 }]],
    stock_levels: [[{ product_id: 1 }], [{ warehouse_id: 1 }], [{ product_id: 1, warehouse_id: 1 }], [{ active: 1 }]],
    stock_moves: [[{ product_id: 1 }], [{ warehouse_id: 1 }], [{ move_type: 1 }], [{ created_at: -1 }], [{ product_id: 1, created_at: -1 }]],
    invoices: [[{ customer_id: 1 }], [{ id: 1 }, { unique: true }], [{ status: 1 }]],
    sales_orders: [[{ customer_id: 1 }], [{ id: 1 }, { unique: true }], [{ status: 1 }]],
    quotations: [[{ customer_id: 1 }], [{ id: 1 }, { unique: true }], [{ status: 1 }]],
    invoice_items: [[{ invoice_id: 1 }], [{ product_id: 1 }]],
    sales_order_items: [[{ order_id: 1 }], [{ product_id: 1 }]],
    audit_log: [[{ entity_id: 1 }], [{ module: 1, created_at: -1 }]],
  };
  await Promise.all(
    Object.entries(specs).flatMap(([col, indexes]) =>
      indexes.map(([key, opts]) => ensureIndex(db.collection(col), key, opts)),
    ),
  );
}

/* ------------------------------------------------------------- utilities */
function parseSelect(spec) {
  const fields = [];
  const embeds = [];
  const text = String(spec || '*');
  const re = /([A-Za-z_][\w]*)\s*\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(text))) {
    embeds.push({
      relation: m[1],
      columns: m[2]
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
    });
  }
  text
    .replace(re, ' ')
    .split(',')
    .map((c) => c.trim())
    .filter((c) => c && c !== '*')
    .forEach((c) => fields.push(c));
  return { all: fields.length === 0, fields, embeds };
}

function mongoField(col) {
  return col === 'id' ? '_id' : col;
}

function coerceFilterVal(col, val, types) {
  if (col === 'id' && typeof val === 'string' && /^\d+$/.test(val)) {
    return Number(val);
  }
  const type = types?.[col];
  if ((type === 'integer' || type === 'serial' || type === 'bigint') && typeof val === 'string' && /^-?\d+$/.test(val)) {
    return Number(val);
  }
  return val;
}

function buildFilter(filters, types) {
  const filter = {};
  filters.forEach(({ col, op, val }) => {
    if (val === undefined) return;
    const field = mongoField(col);
    const v = Array.isArray(val) ? val.map((item) => coerceFilterVal(col, item, types)) : coerceFilterVal(col, val, types);
    if (op === 'eq') filter[field] = v;
    else if (op === 'in') filter[field] = { $in: v };
    else if (op === 'gte') filter[field] = { $gte: v };
    else if (op === 'lte') filter[field] = { $lte: v };
    else if (op === 'gt') filter[field] = { $gt: v };
    else if (op === 'lt') filter[field] = { $lt: v };
    else if (op === 'regex') filter[field] = v;
  });
  return filter;
}

function coerceValue(value, type) {
  if (value === null || value === undefined) return value;
  if (type === 'numeric' || type === 'decimal') {
    const n = Number(value);
    return Number.isFinite(n) ? n : value;
  }
  if (type === 'integer' || type === 'serial' || type === 'bigint') {
    const n = Number(value);
    return Number.isFinite(n) ? n : value;
  }
  if (type === 'boolean') return value === true || value === 'true';
  return value;
}

function formatOutValue(value, type) {
  if (value instanceof Date) {
    const iso = value.toISOString();
    return type === 'date' ? iso.slice(0, 10) : iso;
  }
  return value;
}

function formatDocDates(doc, types) {
  if (!doc) return doc;
  const out = { ...doc };
  Object.keys(out).forEach((key) => {
    if (out[key] instanceof Date) {
      out[key] = formatOutValue(out[key], types?.[key]);
    }
  });
  return out;
}

function shapeDoc(doc, parsed, types) {
  if (!doc) return doc;
  const out = formatDocDates(doc, types);
  out.id = doc._id;
  if (!parsed.all) {
    Object.keys(out).forEach((key) => {
      if (key !== '_id' && key !== 'id' && !parsed.fields.includes(key)) delete out[key];
    });
  }
  return out;
}

/* ---------------------------------------------------------------- builder */
class MongoQuery {
  constructor(table) {
    this.table = table;
    this.filters = [];
    this.op = 'select';
    this.payload = null;
    this.spec = '*';
    this.head = false;
    this.exact = false;
    this.maybe = false;
    this.orderCol = null;
    this.orderDir = 1;
    this.limitN = null;
    this.skipN = 0;
  }

  select(spec = '*', opts = {}) {
    this.spec = spec;
    if (opts && opts.count && opts.head) this.head = true;
    return this;
  }

  eq(col, val) {
    this.filters.push({ col, op: 'eq', val });
    return this;
  }

  /** SQL LIKE (%, _) translated to a Mongo regex filter. */
  like(col, pattern) {
    const source = String(pattern)
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/%/g, '.*')
      .replace(/_/g, '.');
    this.filters.push({ col: mongoField(col), op: 'regex', val: new RegExp(`^${source}$`) });
    return this;
  }

  in(col, vals) {
    this.filters.push({ col, op: 'in', val: vals });
    return this;
  }

  gte(col, val) {
    this.filters.push({ col, op: 'gte', val });
    return this;
  }

  lte(col, val) {
    this.filters.push({ col, op: 'lte', val });
    return this;
  }

  gt(col, val) {
    this.filters.push({ col, op: 'gt', val });
    return this;
  }

  lt(col, val) {
    this.filters.push({ col, op: 'lt', val });
    return this;
  }

  order(col, opts = {}) {
    this.orderCol = mongoField(col);
    this.orderDir = opts && opts.ascending === false ? -1 : 1;
    return this;
  }

  limit(n) {
    this.limitN = n;
    return this;
  }

  range(from, to) {
    this.skipN = from;
    this.limitN = to - from + 1;
    return this;
  }

  insert(payload) {
    this.op = 'insert';
    this.payload = payload;
    return this;
  }

  update(payload) {
    this.op = 'update';
    this.payload = payload;
    return this;
  }

  delete() {
    this.op = 'delete';
    return this;
  }

  single() {
    this.exact = true;
    this.limitN = this.limitN ?? 1;
    return this;
  }

  maybeSingle() {
    this.exact = true;
    this.maybe = true;
    this.limitN = this.limitN ?? 1;
    return this;
  }

  async run() {
    const db = await getDb();
    const collection = db.collection(this.table);
    const types = TYPES[this.table] || {};
    const filter = buildFilter(this.filters, types);

    if (this.op === 'insert') {
      const rows = Array.isArray(this.payload) ? this.payload : [this.payload];
      // One atomic $inc allocates a contiguous ID block; rows with explicit
      // ids skip it. (Previously: one max-scan query per row, and two
      // concurrent inserts could read the same max and collide.)
      const autoCount = rows.filter((r) => r.id === undefined || r.id === null).length;
      const autoIds = autoCount ? await allocateIds(db, this.table, collection, autoCount) : [];
      let autoIdx = 0;
      const prepared = [];
      for (const row of rows) {
        const doc = { ...row };
        if (doc.id !== undefined && doc.id !== null) {
          doc._id = doc.id;
          delete doc.id;
        } else {
          doc._id = autoIds[autoIdx++];
        }
        Object.keys(doc).forEach((key) => {
          if (key === '_id') return;
          doc[key] = coerceValue(doc[key], types[key]);
        });
        prepared.push(doc);
      }
      if (prepared.length) await collection.insertMany(prepared, { ordered: false });
      const data = prepared.map((d) => ({ ...formatDocDates(d, types), id: d._id }));
      return { data: Array.isArray(this.payload) ? data : data[0], error: null };
    }

    if (this.op === 'update') {
      const patch = { ...this.payload };
      delete patch.id;
      delete patch._id;
      Object.keys(patch).forEach((key) => {
        patch[key] = coerceValue(patch[key], types[key]);
      });
      const updated = await collection.findOneAndUpdate(filter, { $set: patch }, {
        returnDocument: 'after',
      });
      const rawDoc = updated && updated._id !== undefined ? updated : updated?.value || null;
      const doc = rawDoc ? { ...formatDocDates(rawDoc, types), id: rawDoc._id } : null;
      return { data: doc, error: null };
    }

    if (this.op === 'delete') {
      const result = await collection.deleteMany(filter);
      return { data: result, error: null, count: result.deletedCount };
    }

    /* select */
    const parsed = parseSelect(this.spec);

    if (this.head) {
      const count = await collection.countDocuments(filter);
      return { data: null, count, error: null };
    }

    let cursor = collection.find(filter);
    if (this.orderCol) cursor = cursor.sort({ [this.orderCol]: this.orderDir });
    if (this.skipN) cursor = cursor.skip(this.skipN);
    if (this.limitN !== null) cursor = cursor.limit(this.limitN);
    let docs = await cursor.toArray();

    if (parsed.embeds.length) {
      const relation = RELATIONS[this.table] || {};
      for (const embed of parsed.embeds) {
        const localKey = relation[embed.relation];
        if (!localKey) continue;
        const ids = [...new Set(docs.map((d) => d[localKey]).filter((v) => v !== null && v !== undefined))];
        if (!ids.length) {
          docs = docs.map((d) => ({ ...d, [embed.relation]: null }));
          continue;
        }
        const related = await db.collection(embed.relation).find({ _id: { $in: ids } }).toArray();
        const byId = Object.fromEntries(related.map((r) => [r._id, r]));
        const relTypes = TYPES[embed.relation] || {};
        docs = docs.map((d) => {
          const src = byId[d[localKey]];
          if (!src) return { ...d, [embed.relation]: null };
          const picked = { id: src._id };
          embed.columns.forEach((col) => {
            picked[col] = formatOutValue(src[col] ?? null, relTypes[col]);
          });
          return { ...d, [embed.relation]: picked };
        });
      }
    }

    docs = docs.map((d) => shapeDoc(d, parsed, types));

    if (this.exact) {
      if (!docs.length) {
        return this.maybe
          ? { data: null, error: null }
          : { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } };
      }
      return { data: docs[0], error: null };
    }
    return { data: docs, error: null };
  }

  then(resolve, reject) {
    return this.run().then(resolve, reject);
  }
}

/** Atomically allocate `n` contiguous numeric ids for a collection via a
 * counter document. Seeded once from the current max _id ($setOnInsert, so
 * concurrent first-time seeders cannot double-seed), then $inc is atomic. */
async function allocateIds(db, table, collection, n) {
  const counters = db.collection('__counters');
  const existing = await counters.findOne({ _id: table });
  if (!existing) {
    const last = await collection.find({}, { sort: { _id: -1 }, limit: 1 }).toArray();
    const max = last.length ? Number(last[0]._id) || 0 : 0;
    await counters.updateOne({ _id: table }, { $setOnInsert: { seq: max } }, { upsert: true });
  }
  const updated = await counters.findOneAndUpdate(
    { _id: table },
    { $inc: { seq: n } },
    { returnDocument: 'after' },
  );
  const after = updated?.seq ?? updated?.value?.seq;
  const start = after - n + 1;
  return Array.from({ length: n }, (_, i) => start + i);
}

export function createMongoClient() {
  return {
    from(table) {
      return new MongoQuery(table);
    },
    auth: {
      getUser: async () => {
        throw new Error('Supabase Auth is not available in MongoDB mode — verify the JWT in api/_lib.js');
      },
    },
  };
}

export { getDb };
export default createMongoClient();
