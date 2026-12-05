// Shared helpers for the API functions. Files starting with "_" are not routes.
const BASE_URL = (process.env.CAIMEX_BASE_URL || 'https://api.caimex.ai/v1').replace(/\/+$/, '');
export const model = () => process.env.CAIMEX_MODEL || 'caimex/auto';

export class AppError extends Error {
  constructor(code, status = 500, message = code) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function post(pathname, body, timeoutMs = 45000) {
  const key = process.env.CAIMEX_API_KEY;
  if (!key) throw new AppError('ai_not_configured', 503);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(BASE_URL + pathname, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    if (!res.ok) {
      const err = new AppError(res.status === 429 ? 'ai_busy' : 'ai_error', res.status === 429 ? 429 : 502,
        data?.error?.message || `CAIMEX returned ${res.status}`);
      err.upstream = res.status;
      throw err;
    }
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new AppError('ai_timeout', 504);
    if (e instanceof AppError) throw e;
    throw new AppError('ai_unreachable', 502, e.message);
  } finally {
    clearTimeout(timer);
  }
}

export async function chat({ messages, json = false, temperature = 0.3, maxTokens = 2500, timeoutMs = 45000 }) {
  const body = { model: model(), messages, temperature, max_tokens: maxTokens };
  if (json) body.response_format = { type: 'json_object' };
  let data;
  try {
    data = await post('/chat/completions', body, timeoutMs);
  } catch (e) {
    // Some models do not accept response_format; the prompt still asks for JSON.
    if (json && e.upstream === 400) {
      delete body.response_format;
      data = await post('/chat/completions', body, timeoutMs);
    } else throw e;
  }
  let text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    // Reasoning models sometimes use the whole budget thinking. Try once more.
    data = await post('/chat/completions', body, timeoutMs);
    text = data?.choices?.[0]?.message?.content;
  }
  if (typeof text !== 'string' || !text.trim()) throw new AppError('ai_empty', 502);
  return { text, model: data.model || body.model };
}

export function parseJSON(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('No JSON object in reply');
  return JSON.parse(t.slice(a, b + 1));
}

// Ask for JSON, check its shape, and retry once with a correction if it is wrong.
export async function chatJSON(opts, validate) {
  let messages = opts.messages;
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { text, model: used } = await chat({ ...opts, messages, json: true });
    try {
      const obj = parseJSON(text);
      return { data: validate ? validate(obj) : obj, model: used };
    } catch (e) {
      lastError = e;
      messages = [...opts.messages,
        { role: 'assistant', content: text },
        { role: 'user', content: 'Your reply was not a valid JSON object in the required shape. Reply again with only the JSON object.' }];
    }
  }
  throw new AppError('ai_bad_output', 502, lastError?.message);
}

// CAIMEX moderation (free). Best effort: never blocks the main answer.
export async function moderate(input) {
  try {
    const d = await post('/moderations', { input }, 8000);
    const r = d?.results?.[0];
    if (!r) return null;
    const cats = r.categories || {};
    return { flagged: !!r.flagged, categories: Object.keys(cats).filter((k) => cats[k]) };
  } catch {
    return null;
  }
}

const APP_ORIGINS = ['https://localhost', 'capacitor://localhost', 'http://localhost'];

export function handler(fn) {
  return async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    // The Android app runs from https://localhost and calls this API across origins.
    const origin = req.headers?.origin;
    if (APP_ORIGINS.includes(origin)) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type');
      res.setHeader('access-control-max-age', '86400');
      res.setHeader('vary', 'origin');
    }
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    try {
      const out = await fn(body || {});
      return res.status(200).json(out);
    } catch (e) {
      const status = e instanceof AppError ? e.status : 500;
      // Log the error type only, never what the user wrote.
      if (status >= 500) console.error('[my-space]', e.code || 'server_error', e.message);
      return res.status(status).json({ error: e.code || 'server_error' });
    }
  };
}

export const str = (v, max = 500) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max).trim();
export const list = (v, n = 6, max = 300) => (Array.isArray(v) ? v : []).map((x) => str(x, max)).filter(Boolean).slice(0, n);

export const LANGS = { en: 'English', sn: 'Shona (chiShona)', nd: 'Ndebele (isiNdebele)' };
export const pickLang = (v) => (LANGS[v] ? v : 'en');
export const bad = () => new AppError('bad_request', 400);

// Words that mean she may hurt herself or be in danger right now (English, Shona, Ndebele).
export const URGENT_WORDS = /\b(kill (my ?self|me)|suicid\w*|want(ed)? to die|end (my life|it all)|no reason to live|better off without me|(if|when) i (disappear(ed)?|was gone|died)|nobody would (miss|notice)|can'?t go on|zvekuzviuraya|kuzviuraya|ndoda kufa|ngifuna ukufa|ukuzibulala)\b/i;
