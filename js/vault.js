// Everything private (journal, chats, contact, settings) is stored encrypted on the phone.
// The key comes from the secret code, so without the code the data cannot be read.
const STORE = 'calc.memory';
export const DEFAULT_CODE = '1234';
const enc = new TextEncoder();
const dec = new TextDecoder();

let key = null;
let salt = null;
let data = null;

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(code, saltBytes) {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: 150000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function empty() {
  return { v: 1, records: [], chat: [], assessments: [], contact: null, settings: { lang: 'en' } };
}

async function save() {
  if (!key) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(data)));
  localStorage.setItem(STORE, JSON.stringify({ s: b64(salt), i: b64(iv), c: b64(ct) }));
}

export async function unlock(code) {
  const raw = localStorage.getItem(STORE);
  if (!raw) {
    if (code !== DEFAULT_CODE) return false;
    salt = crypto.getRandomValues(new Uint8Array(16));
    key = await deriveKey(code, salt);
    data = empty();
    await save();
    return true;
  }
  try {
    const { s, i, c } = JSON.parse(raw);
    const k = await deriveKey(code, unb64(s));
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(i) }, k, unb64(c));
    key = k;
    salt = unb64(s);
    data = { ...empty(), ...JSON.parse(dec.decode(plain)) };
    return true;
  } catch {
    return false;
  }
}

export const isOpen = () => data !== null;
export const get = () => data;

export function lock() {
  key = null;
  salt = null;
  data = null;
}

export async function update(fn) {
  if (!data) return false;
  fn(data);
  await save();
  return true;
}

export async function changeCode(code) {
  if (!data) return false;
  salt = crypto.getRandomValues(new Uint8Array(16));
  key = await deriveKey(code, salt);
  await save();
  return true;
}

export function wipe() {
  localStorage.removeItem(STORE);
  lock();
}
