// Nearby: phones talk to each other directly over Bluetooth and Wi-Fi Direct, with no network or data.
// Works only in the Android app (native plugin "Mesh"). Each message hops from phone to phone
// (up to 5 hops) and is passed on to phones that come near later, for up to an hour.
// Messages are kept in memory for this session only and are never saved.
const Cap = window.Capacitor;
const HOPS = 5;
let plugin = null;
let running = false;
let peers = 0;
let handles = null;
const listeners = new Set();
const seen = new Set();
export const messages = [];

export const isNative = () => Boolean(Cap?.isNativePlatform?.());
export const supported = () => isNative() && Boolean(Cap?.isPluginAvailable?.('Mesh'));
export const state = () => ({ running, peers });

export function on(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = (type, data) => listeners.forEach((fn) => { try { fn(type, data); } catch { /* keep going */ } });

const getPlugin = () => (plugin ||= Cap.registerPlugin('Mesh'));
const clean = (v, max) => (typeof v === 'string' ? v : '').slice(0, max).trim();
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function remember(msg) {
  seen.add(msg.id);
  messages.push(msg);
  if (messages.length > 200) messages.shift();
  emit('message', msg);
}

// Everything from other phones is untrusted: check the shape and limit the sizes.
function accept(raw) {
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  if (!m || typeof m.id !== 'string' || seen.has(m.id)) return;
  if (m.type !== 'sos' && m.type !== 'msg') return;
  const body = clean(m.body, 500);
  if (!body) return;
  const lat = num(m.lat);
  const lng = num(m.lng);
  const ok = lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  remember({
    id: clean(m.id, 64), type: m.type, alias: clean(m.alias, 40) || '?', body,
    ts: Math.min(num(m.ts) || Date.now(), Date.now()), lat: ok ? lat : null, lng: ok ? lng : null, mine: false,
  });
  if (m.type === 'sos') navigator.vibrate?.([500, 200, 500, 200, 500]);
}

// alert: the words for the phone notification if an SOS arrives while the app is in the background.
export async function start({ alert = '' } = {}) {
  if (!supported() || running) return state();
  const p = getPlugin();
  if (!handles) {
    handles = await Promise.all([
      p.addListener('message', (e) => accept(e?.data)),
      p.addListener('peers', (e) => { peers = Number(e?.count) || 0; emit('state'); }),
      p.addListener('error', (e) => emit('error', String(e?.message || ''))),
    ]);
  }
  // A random name for this session only. It is never her alias or anything about her.
  const name = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');
  await p.start({ name, alert });
  running = true;
  // Nearby may still be running from before she exited: pick up how many phones are connected.
  try { peers = Number((await p.status())?.peers) || 0; } catch { peers = 0; }
  emit('state');
  return state();
}

// On exit: clear everything she could see, but keep passing other girls' messages on.
export function hide() {
  messages.length = 0;
  emit('state');
}

export async function stop() {
  messages.length = 0;
  seen.clear();
  if (!running) return;
  running = false;
  peers = 0;
  emit('state');
  try { await getPlugin().stop(); } catch { /* already stopped */ }
}

export async function send({ type, alias, body, lat = null, lng = null }) {
  const msg = { v: 1, id: crypto.randomUUID(), type, alias: clean(alias, 40), body: clean(body, 500), ts: Date.now(), ttl: HOPS, lat, lng };
  remember({ ...msg, mine: true });
  await getPlugin().send({ data: JSON.stringify(msg) });
}
