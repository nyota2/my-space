// Shared storage for the community feed and support chats.
// Production: Supabase (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).
// Development: a local JSON file (data/db.json), so the app runs with no setup.
import fs from 'node:fs/promises';
import path from 'node:path';
import { AppError } from './_lib.mjs';

const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
export const usingSupabase = Boolean(SB_URL && SB_KEY);

// ---------- Supabase (PostgREST) ----------
async function sb(method, pathAndQuery, body) {
  const res = await fetch(`${SB_URL}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: SB_KEY,
      authorization: `Bearer ${SB_KEY}`,
      'content-type': 'application/json',
      prefer: 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    console.error('[store]', res.status, text.slice(0, 200));
    throw new AppError('store_error', 502);
  }
  return text ? JSON.parse(text) : null;
}

function sbFilters({ where = {}, before, after, since } = {}) {
  const q = [];
  for (const [k, v] of Object.entries(where)) {
    if (Array.isArray(v)) q.push(`${k}=in.(${v.map(encodeURIComponent).join(',')})`);
    else q.push(`${k}=eq.${encodeURIComponent(v)}`);
  }
  if (before) q.push(`created_at=lt.${encodeURIComponent(before)}`);
  if (after) q.push(`created_at=gt.${encodeURIComponent(after)}`);
  if (since) q.push(`created_at=gte.${encodeURIComponent(since)}`);
  return q;
}

const supabase = {
  async insert(table, row) { return (await sb('POST', table, row))[0]; },
  async get(table, id) { return (await sb('GET', `${table}?id=eq.${encodeURIComponent(id)}&limit=1`))[0] || null; },
  async update(table, id, patch) { return (await sb('PATCH', `${table}?id=eq.${encodeURIComponent(id)}`, patch))[0] || null; },
  async remove(table, id) { await sb('DELETE', `${table}?id=eq.${encodeURIComponent(id)}`); },
  async list(table, opts = {}) {
    const q = sbFilters(opts);
    q.push(`order=${opts.order || 'created_at.desc'}`);
    q.push(`limit=${opts.limit || 50}`);
    return sb('GET', `${table}?${q.join('&')}`);
  },
  async count(table, opts = {}) {
    const rows = await sb('GET', `${table}?select=id&${sbFilters(opts).join('&')}`);
    return rows.length;
  },
};

// ---------- local JSON file ----------
const FILE = process.env.VERCEL ? '/tmp/my-space-db.json' : path.join(process.cwd(), 'data', 'db.json');
let cache = null;
let writing = Promise.resolve();

async function load() {
  if (cache) return cache;
  try { cache = JSON.parse(await fs.readFile(FILE, 'utf8')); } catch { cache = {}; }
  return cache;
}
async function persist() {
  writing = writing.then(async () => {
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(FILE, JSON.stringify(cache));
  });
  return writing;
}
function match(row, { where = {}, before, after, since } = {}) {
  for (const [k, v] of Object.entries(where)) {
    if (Array.isArray(v) ? !v.includes(row[k]) : row[k] !== v) return false;
  }
  if (before && !(row.created_at < before)) return false;
  if (after && !(row.created_at > after)) return false;
  if (since && !(row.created_at >= since)) return false;
  return true;
}

const local = {
  async insert(table, row) { const db = await load(); (db[table] ||= []).push(row); await persist(); return row; },
  async get(table, id) { const db = await load(); return (db[table] || []).find((r) => r.id === id) || null; },
  async update(table, id, patch) {
    const db = await load();
    const row = (db[table] || []).find((r) => r.id === id);
    if (!row) return null;
    Object.assign(row, patch);
    await persist();
    return row;
  },
  async remove(table, id) { const db = await load(); db[table] = (db[table] || []).filter((r) => r.id !== id); await persist(); },
  async list(table, opts = {}) {
    const db = await load();
    const [field, dir] = (opts.order || 'created_at.desc').split('.');
    return (db[table] || [])
      .filter((r) => match(r, opts))
      .sort((a, b) => (dir === 'asc' ? 1 : -1) * String(a[field]).localeCompare(String(b[field])))
      .slice(0, opts.limit || 50);
  },
  async count(table, opts = {}) { const db = await load(); return (db[table] || []).filter((r) => match(r, opts)).length; },
};

export const store = usingSupabase ? supabase : local;
