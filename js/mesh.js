// Nearby: phones talk to each other directly over Bluetooth and Wi-Fi Direct, with no network or data.
// Works only in the Android app (native plugin "Mesh"). Each message hops from phone to phone
// (up to 12 hops, so it can cross a whole village) and is passed on to phones that come near later, for up to an hour.
//
// Message types:
//   post  community post        hear  "I hear you" on a post     sos  emergency alert
//   msg   open nearby chat      hi    "I am here" (so others can message her)
//   dm    private message, end-to-end encrypted: phones in between pass it on but cannot read it
//   ack   "your private message arrived"
// Posts and private chats are saved in her encrypted vault by the app (see snapshot/restore).
const Cap = window.Capacitor;
const HOPS = 12;
const TOPICS = ['home', 'school', 'relationships', 'online', 'health', 'other'];
let plugin = null;
let running = false;
let peers = 0;
let handles = null;
const listeners = new Set();
const seen = new Set();
export const messages = []; // posts, open chat and SOS
const hearsBy = new Map(); // post id -> random names that tapped "I hear you"
const people = new Map(); // address -> { alias, pk, ts }: phones she can message
const dms = new Map(); // address -> { alias, pk, msgs: [{ id, mine, body, ts, delivered }] }
const sharedKeys = new Map();
let me = null; // { addr, pk, priv }

export const isNative = () => Boolean(Cap?.isNativePlatform?.());
export const supported = () => isNative() && Boolean(Cap?.isPluginAvailable?.('Mesh'));
export const state = () => ({ running, peers });
export const myAddress = () => me?.addr || '';

export const posts = () => messages.filter((m) => m.type === 'post').slice().reverse();
export const chat = () => messages.filter((m) => m.type === 'sos' || m.type === 'msg');
export const hearCount = (id) => hearsBy.get(id)?.size || 0;
export const heardBy = (id, alias) => Boolean(hearsBy.get(id)?.has(alias));
export const nearbyPeople = () => [...people.entries()]
  .filter(([a, p]) => a !== me?.addr && Date.now() - p.ts < 14 * 86400e3)
  .map(([addr, p]) => ({ addr, alias: p.alias, ts: p.ts }))
  .sort((a, b) => b.ts - a.ts);
export const conversations = () => [...dms.entries()]
  .map(([addr, c]) => ({ addr, alias: c.alias, last: c.msgs[c.msgs.length - 1], unread: c.unread || 0 }))
  .filter((c) => c.last)
  .sort((a, b) => b.last.ts - a.last.ts);
export const conversation = (addr) => dms.get(addr) || (people.has(addr) ? { alias: people.get(addr).alias, msgs: [] } : null);
export const unreadCount = () => [...dms.values()].reduce((n, c) => n + (c.unread || 0), 0);
export function markRead(addr) { const c = dms.get(addr); if (c?.unread) { c.unread = 0; emit('dm', addr); } }

export function on(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = (type, data) => listeners.forEach((fn) => { try { fn(type, data); } catch { /* keep going */ } });

const getPlugin = () => (plugin ||= Cap.registerPlugin('Mesh'));
const clean = (v, max) => (typeof v === 'string' ? v : '').slice(0, max).trim();
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const b64 = (buf) => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };

// The address is a hash of the public key, so nobody can pretend to be someone else's address.
async function addressOf(pkB64) {
  return hex(await crypto.subtle.digest('SHA-256', unb64(pkB64))).slice(0, 20);
}

// Her private-message keys live in her vault. Make them once, then load them every time she opens the app.
export async function newKeys() {
  const kp = await crypto.subtle.generateKey(ECDH, true, ['deriveKey']);
  return { priv: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: await crypto.subtle.exportKey('jwk', kp.publicKey) };
}
export async function setKeys(keys) {
  const priv = await crypto.subtle.importKey('jwk', keys.priv, ECDH, false, ['deriveKey']);
  const pubKey = await crypto.subtle.importKey('jwk', keys.pub, ECDH, true, []);
  const pk = b64(await crypto.subtle.exportKey('raw', pubKey));
  me = { priv, pk, addr: await addressOf(pk) };
}

async function keyFor(addr, pk) {
  if (sharedKeys.has(addr)) return sharedKeys.get(addr);
  const theirs = await crypto.subtle.importKey('raw', unb64(pk), ECDH, false, []);
  const k = await crypto.subtle.deriveKey({ name: 'ECDH', public: theirs }, me.priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  sharedKeys.set(addr, k);
  return k;
}

function remember(msg) {
  seen.add(msg.id);
  messages.push(msg);
  const max = 300;
  if (messages.length > max) messages.splice(messages.findIndex((m) => m.type !== 'post') >= 0 ? messages.findIndex((m) => m.type !== 'post') : 0, 1);
  emit('message', msg);
}

function addHear(ref, alias) {
  if (!hearsBy.has(ref)) hearsBy.set(ref, new Set());
  hearsBy.get(ref).add(alias);
  if (hearsBy.size > 500) hearsBy.delete(hearsBy.keys().next().value);
  emit('hear', ref);
}

function thread(addr, alias, pk) {
  if (!dms.has(addr)) dms.set(addr, { alias, pk, msgs: [], unread: 0 });
  const c = dms.get(addr);
  if (alias) c.alias = alias;
  if (pk) c.pk = pk;
  return c;
}

// Learn who sent something, so she can message them back. Checks the address really belongs to the key.
async function learn(m) {
  const pk = clean(m.pk, 120);
  const from = clean(m.from, 40);
  if (!pk || !from || from === me?.addr) return null;
  if ((await addressOf(pk).catch(() => '')) !== from) return null;
  people.set(from, { alias: clean(m.alias, 40) || '?', pk, ts: Date.now() });
  if (people.size > 300) people.delete(people.keys().next().value);
  emit('people');
  return from;
}

// Everything from other phones is untrusted: check the shape and limit the sizes.
async function accept(raw) {
  let m;
  try { m = JSON.parse(raw); } catch { return; }
  if (!m || typeof m.id !== 'string' || seen.has(m.id)) return;
  if (!['sos', 'msg', 'post', 'hear', 'hi', 'dm', 'ack'].includes(m.type)) return;
  seen.add(m.id);
  const from = await learn(m);

  if (m.type === 'hi') return;
  if (m.type === 'hear') {
    const ref = clean(m.ref, 64);
    if (ref) addHear(ref, clean(m.alias, 40) || '?');
    return;
  }
  if (m.type === 'ack') {
    if (!me || m.to !== me.addr) return;
    const c = dms.get(clean(m.from, 40));
    const msg = c?.msgs.find((x) => x.id === m.ref);
    if (msg && !msg.delivered) { msg.delivered = true; emit('dm', m.from); }
    return;
  }
  if (m.type === 'dm') {
    if (!me || m.to !== me.addr || !from) return; // not for her: the phone only passes it on
    try {
      const k = await keyFor(from, people.get(from).pk);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(m.iv) }, k, unb64(m.ct));
      const body = clean(new TextDecoder().decode(plain), 1000);
      if (!body) return;
      const c = thread(from, clean(m.alias, 40), people.get(from).pk);
      c.msgs.push({ id: m.id, mine: false, body, ts: Math.min(num(m.ts) || Date.now(), Date.now()) });
      if (c.msgs.length > 200) c.msgs.shift();
      c.unread = (c.unread || 0) + 1;
      navigator.vibrate?.([120, 80, 120]);
      emit('dm', from);
      // Tell the sender it arrived.
      out({ type: 'ack', to: from, ref: m.id });
    } catch { /* could not decrypt: ignore */ }
    return;
  }

  const body = clean(m.body, m.type === 'post' ? 1500 : 500);
  if (!body) return;
  const lat = num(m.lat);
  const lng = num(m.lng);
  const ok = lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  remember({
    id: clean(m.id, 64), type: m.type, alias: clean(m.alias, 40) || '?', body, from: from || '', srv: clean(m.srv, 64) || undefined,
    topic: TOPICS.includes(m.topic) ? m.topic : 'other',
    ts: Math.min(num(m.ts) || Date.now(), Date.now()), lat: ok ? lat : null, lng: ok ? lng : null, mine: false,
  });
  if (m.type === 'sos') navigator.vibrate?.([500, 200, 500, 200, 500]);
}

let myAlias = '';
// Send any message. Her address and public key go with it so others can write back privately.
async function out(fields, ttl = HOPS) {
  const msg = { v: 2, id: crypto.randomUUID(), ts: Date.now(), ttl, alias: myAlias, ...fields };
  if (me) { msg.from = me.addr; msg.pk = me.pk; }
  seen.add(msg.id);
  await getPlugin().send({ data: JSON.stringify(msg) });
  return msg;
}

// alert: the words for the phone notification if an SOS arrives while the app is in the background.
export async function start({ alert = '', alias = '' } = {}) {
  if (alias) myAlias = clean(alias, 40);
  if (!supported() || running) return state();
  const p = getPlugin();
  if (!handles) {
    handles = await Promise.all([
      p.addListener('message', (e) => { accept(e?.data); }),
      p.addListener('peers', (e) => {
        const n = Number(e?.count) || 0;
        if (n > peers) { out({ type: 'hi' }, 3).catch(() => {}); resendPending(); } // a new phone came near
        peers = n;
        emit('state');
      }),
      p.addListener('error', (e) => emit('error', String(e?.message || ''))),
    ]);
  }
  // A random name for this session only. It is never her alias or anything about her.
  const name = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');
  await p.start({ name, alert });
  running = true;
  // Nearby may still be running from before she exited: pick up how many phones are connected.
  try { peers = Number((await p.status())?.peers) || 0; } catch { peers = 0; }
  out({ type: 'hi' }, 3).catch(() => {});
  resendPending();
  emit('state');
  return state();
}

// On exit: open chat and SOS are cleared from memory. Posts and private chats stay
// (they are saved in her locked vault anyway), so messages that arrive while she is away are kept.
export function hide() {
  const keep = messages.filter((m) => m.type === 'post');
  messages.length = 0;
  messages.push(...keep);
  emit('state');
}

export async function stop() {
  hide();
  if (!running) return;
  running = false;
  peers = 0;
  emit('state');
  try { await getPlugin().stop(); } catch { /* already stopped */ }
}

export async function send({ type, alias, body, topic, lat = null, lng = null }) {
  if (alias) myAlias = clean(alias, 40);
  const fields = { type, body: clean(body, type === 'post' ? 1500 : 500), lat, lng };
  if (type === 'post') fields.topic = TOPICS.includes(topic) ? topic : 'other';
  const msg = await out(fields);
  remember({ ...msg, alias: myAlias, mine: true });
  return msg.id;
}

// A phone with internet passes the newest internet posts (already checked by the AI) to phones nearby
// with no internet. Every phone uses the same id for the same post, so it spreads only once.
export function share(list) {
  for (const p of list) {
    const id = `srv-${p.id}`;
    if (seen.has(id) || !p.body) continue;
    seen.add(id);
    const msg = { v: 2, id, ttl: HOPS, type: 'post', srv: String(p.id), alias: clean(p.alias, 40), body: clean(p.body, 1500), topic: TOPICS.includes(p.topic) ? p.topic : 'other', ts: Date.parse(p.created_at) || Date.now() };
    getPlugin().send({ data: JSON.stringify(msg) }).catch(() => {});
  }
}

// "I hear you" on a post that came over Bluetooth. Once per post.
export async function hear(ref, alias) {
  if (heardBy(ref, alias)) return;
  addHear(ref, alias);
  await out({ type: 'hear', ref: clean(ref, 64) });
}

// Private message to one person. Encrypted so only they can read it.
export async function sendDm(addr, body, alias) {
  if (alias) myAlias = clean(alias, 40);
  const c = conversation(addr);
  const pk = c?.pk || people.get(addr)?.pk;
  if (!me || !pk) throw new Error('unknown_person');
  const text = clean(body, 1000);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(addr, pk), new TextEncoder().encode(text));
  const t = thread(addr, c.alias, pk);
  const id = crypto.randomUUID();
  const msg = { v: 2, id, ts: Date.now(), ttl: HOPS, alias: myAlias, type: 'dm', to: addr, from: me.addr, pk: me.pk, iv: b64(iv), ct: b64(ct) };
  const wire = JSON.stringify(msg);
  t.msgs.push({ id, mine: true, body: text, ts: Date.now(), delivered: false, wire });
  emit('dm', addr);
  seen.add(id);
  await getPlugin().send({ data: wire });
}

// Private messages not delivered yet are sent again whenever a new phone comes near (for 3 days),
// so they keep travelling until they reach her.
function resendPending() {
  const since = Date.now() - 3 * 86400e3;
  for (const c of dms.values()) {
    for (const x of c.msgs) {
      if (x.mine && !x.delivered && x.wire && x.ts > since) getPlugin().send({ data: x.wire }).catch(() => {});
    }
  }
}

export const openSettings = () => getPlugin().openSettings().catch(() => {});
export const shareApp = () => getPlugin().shareApp();
// Shows a notification only if the app is in the background.
export const notify = (text) => getPlugin().notifyUser({ text }).catch(() => {});

// What the app saves in her vault, and loads again when she opens My Space.
export function snapshot() {
  const week = Date.now() - 14 * 86400e3;
  const ps = messages.filter((m) => m.type === 'post' && m.ts > week).slice(-150);
  const hears = {};
  for (const p of ps) if (hearsBy.has(p.id)) hears[p.id] = [...hearsBy.get(p.id)].slice(0, 200);
  const chats = {};
  for (const [addr, c] of [...dms.entries()].slice(-60)) chats[addr] = { alias: c.alias, pk: c.pk, unread: c.unread || 0, msgs: c.msgs.slice(-150) };
  const known = Object.fromEntries([...people.entries()].filter(([, p]) => p.ts > week).slice(-80));
  return { posts: ps, hears, chats, people: known };
}

export function restore(saved) {
  if (!saved) return;
  for (const p of saved.posts || []) if (!seen.has(p.id)) { seen.add(p.id); messages.push(p); }
  messages.sort((a, b) => a.ts - b.ts);
  for (const [id, names] of Object.entries(saved.hears || {})) names.forEach((n) => { if (!hearsBy.has(id)) hearsBy.set(id, new Set()); hearsBy.get(id).add(n); });
  for (const [addr, p] of Object.entries(saved.people || {})) if (!people.has(addr) && p?.pk) people.set(addr, p);
  for (const [addr, c] of Object.entries(saved.chats || {})) {
    const t = thread(addr, c.alias, c.pk);
    const have = new Set(t.msgs.map((m) => m.id));
    for (const m of c.msgs || []) if (!have.has(m.id)) { t.msgs.push(m); seen.add(m.id); }
    t.msgs.sort((a, b) => a.ts - b.ts);
    t.unread = Math.max(t.unread || 0, c.unread || 0);
    if (c.pk && !people.has(addr)) people.set(addr, { alias: c.alias, pk: c.pk, ts: 0 });
  }
  emit('state');
}
