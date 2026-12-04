// Talks to our own server (/api/...), which talks to CAIMEX. The key never reaches the phone.
// Inside the Android app the pages are local, so API calls go to the online server.
const BASE = window.Capacitor?.isNativePlatform?.() ? (window.MY_SPACE_API || '') : '';

export async function api(name, body, timeoutMs = 60000) {
  if (!navigator.onLine) throw { code: 'offline' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}/api/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    let data = {};
    try { data = await res.json(); } catch { /* empty body */ }
    if (!res.ok) throw { code: data.error || 'server_error' };
    return data;
  } catch (e) {
    if (e?.name === 'AbortError') throw { code: 'timeout' };
    if (e?.code) throw e;
    throw { code: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

const MESSAGES = {
  offline: 'error.offline',
  timeout: 'error.timeout',
  ai_timeout: 'error.timeout',
  ai_busy: 'error.busy',
  ai_not_configured: 'error.setup',
};

export function friendlyError(err, t) {
  return t(MESSAGES[err?.code] || 'error.general');
}
