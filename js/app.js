import * as vault from './vault.js';
import { Calculator } from './calculator.js';
import { api, friendlyError } from './api.js';
import { icon } from './icons.js';
import * as mesh from './mesh.js';
import { URGENT_RE, offlineReply } from './sisi-offline.js';

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');

const calcEl = $('#calc');
const appEl = $('#app');
const view = $('#view');
const tabsEl = $('#tabs');
const content = {};
let lang = 'en';
let busy = false;
let keepOpen = false;
let timer = null;
let currentTab = 'community';

// ---------- content and language ----------
async function loadContent() {
  const names = ['strings', 'danger-questions', 'helplines', 'rights'];
  await Promise.all(names.map(async (n) => {
    try { content[n] = await (await fetch(`content/${n}.json`, { cache: 'no-cache' })).json(); }
    catch { content[n] = {}; }
  }));
}

function t(key, vars) {
  let s = content.strings?.[lang]?.[key] || content.strings?.en?.[key] || key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}
const tx = (obj) => (obj == null ? '' : typeof obj === 'string' ? obj : obj[lang] || obj.en || '');
const T = (key, vars) => esc(t(key, vars));

function fmtDate(iso) {
  try { return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return iso; }
}
function ago(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return t('time.now');
  if (s < 3600) return t('time.min', { n: Math.floor(s / 60) });
  if (s < 86400) return t('time.hour', { n: Math.floor(s / 3600) });
  if (s < 604800) return t('time.day', { n: Math.floor(s / 86400) });
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
const initials = (alias) => alias.split(' ').slice(0, 2).map((w) => w[0]).join('');
const hue = (alias) => [...String(alias)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 6;
const avatar = (alias, cls = '') => `<span class="avatar av-${hue(alias)} ${cls}" aria-hidden="true">${esc(initials(alias))}</span>`;

// ---------- open, exit and lock ----------
const calc = new Calculator(calcEl, async (code) => {
  const ok = await vault.unlock(code);
  if (ok) await openApp();
  return ok;
});

async function openApp() {
  const d = vault.get();
  if (!d.identity?.key) await vault.update((v) => { v.identity = { key: randomKey(), alias: '' }; });
  lang = d.settings?.lang || 'en';
  document.documentElement.lang = lang;
  $('#exitBtn').textContent = t('exit');
  calcEl.hidden = true;
  appEl.hidden = false;
  document.body.classList.add('in-app');
  document.querySelector('meta[name="theme-color"]').content = '#ffffff';
  renderTabs();
  if (mesh.supported()) {
    try {
      if (!vault.get().meshKeys) { const k = await mesh.newKeys(); await vault.update((v) => { v.meshKeys = k; }); }
      await mesh.setKeys(vault.get().meshKeys);
    } catch { /* private chat unavailable on this phone */ }
    mesh.restore(vault.get().mesh);
    saveMesh(); // keep anything that arrived while My Space was closed
  }
  if (!d.settings?.welcomed) welcome(0);
  else go('community');
  if (missedSos) { showMeshAlert(missedSos); missedSos = null; }
  if (mesh.supported() && d.settings?.meshOff !== true && d.settings?.welcomed) startMesh().then(paintNearbyFeed);
  syncSisi();
}

// ---------- first-time welcome ----------
const WELCOME = [['welcome.1', 'heart'], ['welcome.2', 'lock'], ['welcome.3', 'support']];
const STEPS = WELCOME.length + 2;
const dots = (step) => `<div class="dots" aria-hidden="true">${Array.from({ length: STEPS }, (_, i) => `<span class="${i === step ? 'on' : ''}"></span>`).join('')}</div>`;

async function welcome(step) {
  if (!vault.isOpen()) return;
  tabsEl.hidden = true;
  document.body.classList.add('welcome-mode');
  window.scrollTo(0, 0);
  if (step < WELCOME.length) {
    const [key, ic] = WELCOME[step];
    view.innerHTML = `
      <section class="welcome">
        <div class="welcome-ico">${icon(ic, 38)}</div>
        <h1>${T(`${key}.title`)}</h1>
        <p class="lead">${T(`${key}.body`)}</p>
        ${dots(step)}
        <button type="button" class="btn primary wide" id="wNext">${T('welcome.next')}</button>
      </section>`;
    $('#wNext').addEventListener('click', () => welcome(step + 1));
    return;
  }
  if (step === WELCOME.length) {
    view.innerHTML = `
      <section class="welcome">
        <p class="welcome-kicker">${T('welcome.nameIntro')}</p>
        <div class="reveal" id="reveal">${spinner('')}</div>
        <p class="lead">${T('welcome.nameBody')}</p>
        ${dots(step)}
        <button type="button" class="btn primary wide" id="wNext">${T('welcome.next')}</button>
      </section>`;
    $('#wNext').addEventListener('click', () => welcome(step + 1));
    let alias = ident().alias;
    if (!alias) {
      const me = await community({ action: 'me' }).catch(() => null);
      if (me?.alias && vault.isOpen()) { alias = me.alias; await vault.update((v) => { v.identity.alias = alias; }); }
    }
    if ($('#reveal')) $('#reveal').innerHTML = alias ? `${avatar(alias, 'big')}<strong>${esc(alias)}</strong>` : `<strong>${T('welcome.nameOffline')}</strong>`;
    return;
  }
  view.innerHTML = `
    <section class="welcome">
      <div class="welcome-ico">${icon('lock', 38)}</div>
      <h1>${T('welcome.codeTitle')}</h1>
      <p class="lead">${T('welcome.codeBody')}</p>
      <form id="wCode" class="welcome-form">
        <input name="a" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off" placeholder="${T('settings.newCode')}" required>
        <input name="b" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off" placeholder="${T('settings.repeatCode')}" required>
        <div id="wMsg"></div>
        <button type="submit" class="btn primary wide">${T('welcome.codeSave')}</button>
      </form>
      <button type="button" class="link" id="wLater">${T('welcome.codeLater')}</button>
      ${dots(step)}
    </section>`;
  const finish = async () => {
    await vault.update((v) => { v.settings.welcomed = true; });
    tabsEl.hidden = false;
    document.body.classList.remove('welcome-mode');
    go('community');
    if (mesh.supported()) startMesh().then(paintNearbyFeed);
  };
  $('#wLater').addEventListener('click', finish);
  $('#wCode').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const a = String(fd.get('a'));
    const b = String(fd.get('b'));
    if (a !== b || !/^\d{4,8}$/.test(a)) { $('#wMsg').innerHTML = notice(t('settings.codeMismatch'), 'warn'); return; }
    if (/^(\d)\1+$/.test(a) || '0123456789'.includes(a) || '9876543210'.includes(a)) { $('#wMsg').innerHTML = notice(t('welcome.codeWeak'), 'warn'); return; }
    await vault.changeCode(a);
    finish();
  });
}

function quickExit() {
  stopTimer();
  stopDictation();
  // Her screen is cleared either way. If she chose it, her phone keeps passing other girls' SOS on.
  if (mesh.state().running && vault.get()?.settings?.meshStay !== false) mesh.hide();
  else mesh.stop();
  $('#meshAlert')?.remove();
  if (vault.isOpen() && mesh.supported()) vault.update((v) => { v.mesh = mesh.snapshot(); });
  vault.lock();
  busy = false;
  view.innerHTML = '';
  tabsEl.hidden = false;
  document.body.classList.remove('welcome-mode');
  appEl.hidden = true;
  calcEl.hidden = false;
  document.body.classList.remove('in-app');
  document.querySelector('meta[name="theme-color"]').content = '#000000';
  calc.reset();
  window.scrollTo(0, 0);
}

$('#exitBtn').addEventListener('click', quickExit);
$('#homeBtn').addEventListener('click', () => go('community'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !appEl.hidden) quickExit(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && !appEl.hidden && !keepOpen) quickExit(); });
window.addEventListener('beforeprint', () => { keepOpen = true; });
window.addEventListener('afterprint', () => { setTimeout(() => { keepOpen = false; }, 500); });

let lastShake = 0;
window.addEventListener('devicemotion', (e) => {
  if (appEl.hidden) return;
  const a = e.accelerationIncludingGravity;
  if (!a || a.x == null) return;
  if (Math.hypot(a.x, a.y, a.z) > 28) {
    const n = Date.now();
    if (n - lastShake < 900) quickExit();
    lastShake = n;
  }
});

// ---------- navigation ----------
const TABS = ['community', 'journal', 'support', 'more'];
const TAB_OF = {
  community: 'community', compose: 'community', post: 'community',
  journal: 'journal', entry: 'journal', record: 'journal',
  support: 'support', newcase: 'support', conversation: 'support', sisi: 'support',
  more: 'more', nearby: 'more', check: 'more', order: 'more', help: 'more', learn: 'more', settings: 'more',
};

function renderTabs() {
  tabsEl.innerHTML = TABS.map((k) => `
    <button type="button" class="tab ${k === currentTab ? 'active' : ''}" data-tab="${k}" aria-current="${k === currentTab ? 'page' : 'false'}">
      ${icon(k)}<span>${T(`tab.${k}`)}</span>
    </button>`).join('');
}
tabsEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (b) go(b.dataset.tab);
});

const screens = {};
function go(name, arg, fromBack = false) {
  if (!vault.isOpen()) return quickExit();
  stopTimer();
  stopDictation();
  const tab = TAB_OF[name] || 'community';
  if (tab !== currentTab) { currentTab = tab; renderTabs(); }
  (screens[name] || screens.community)(arg);
  window.scrollTo(0, 0);
  view.focus({ preventScroll: true });
  if (!fromBack) history.pushState({ s: name, a: arg ?? null }, '');
}

// The phone's Back button goes back one screen. On the first screen it stays in My Space
// (closing the app would lock it); she leaves with Exit.
window.addEventListener('popstate', (e) => {
  if (!vault.isOpen() || appEl.hidden) return;
  const st = e.state;
  if (st?.s) go(st.s, st.a ?? undefined, true);
  else { go('community', undefined, true); history.pushState({ s: 'community', a: null }, ''); }
});

view.addEventListener('click', (e) => {
  const el = e.target.closest('[data-go]');
  if (el) { e.preventDefault(); go(el.dataset.go, el.dataset.arg); }
});

function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

const back = (to) => `<button type="button" class="back" data-go="${to}">${icon('back', 18)}${T('back')}</button>`;
const spinner = (msg) => `<div class="loading" role="status"><span class="spin" aria-hidden="true"></span>${esc(msg)}</div>`;
const notice = (msg, kind = '') => `<div class="notice ${kind}" role="alert">${esc(msg)}</div>`;
const stillOpen = () => vault.isOpen() && !appEl.hidden;
const ident = () => vault.get().identity;

async function community(body) {
  return api('community', { ...body, key: ident().key, lang });
}
async function support(body) {
  return api('support', { ...body, key: ident().key, lang });
}

const urgentBox = () => `
  <div class="urgent">
    <strong>${T('urgent.title')}</strong>
    <p>${T('urgent.body')}</p>
    <div class="row-actions">
      <a class="btn danger" href="tel:116">${icon('phone', 18)} ${T('urgent.call')}</a>
      <button type="button" class="btn" data-go="newcase">${icon('support', 18)} ${T('urgent.chat')}</button>
    </div>
  </div>`;

// =====================================================================
// COMMUNITY
// =====================================================================
const TOPICS = ['home', 'school', 'relationships', 'online', 'health', 'other'];
let feedTopic = '';

screens.community = async () => {
  const me = ident();
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  view.innerHTML = `
    <section class="hero">
      <p class="hero-kicker">${icon('heart', 15)} ${T('hero.kicker')}</p>
      <p class="hero-text">${T(`affirm.${(day % 7) + 1}`)}</p>
    </section>
    <button type="button" class="composer-card" data-go="compose">
      ${avatar(me.alias || '··')}
      <span class="composer-prompt">${T('feed.prompt')}</span>
      <span class="composer-plus">${icon('plus', 20)}</span>
    </button>
    <p class="muted small anon-note">${icon('lock', 14)} ${me.alias ? T('feed.youAre', { alias: me.alias }) : T('feed.anon')}</p>
    <div class="topics" role="tablist">
      <button type="button" class="topic ${feedTopic === '' ? 'on' : ''}" data-topic="">${T('topic.all')}</button>
      ${TOPICS.map((k) => `<button type="button" class="topic ${feedTopic === k ? 'on' : ''}" data-topic="${k}">${T(`topic.${k}`)}</button>`).join('')}
    </div>
    <div id="nearbyFeed"></div>
    <div id="flash">${flash}</div>
    <div id="feed">${spinner(t('feed.loading'))}</div>`;
  flash = '';
  serverPosts = (vault.get()?.feedCache || []).filter((p) => !feedTopic || p.topic === feedTopic);
  serverNext = null;
  paintNearbyFeed();
  renderFeed(true);

  view.querySelectorAll('[data-topic]').forEach((b) => b.addEventListener('click', () => { feedTopic = b.dataset.topic; screens.community(); }));
  await loadFeed();
};

let flash = '';
const PHONE_RE = /\+?\d[\d\s-]{7,}\d/;

// One feed: posts from the internet (or saved on the phone from last time) together with posts
// that came over Bluetooth. Same post from both is shown once.
let serverPosts = [];
let serverNext = null;
let feedLoading = false;

function nearbyCard(m) {
  const me = meshAlias();
  const heard = mesh.heardBy(m.id, me);
  const n = mesh.hearCount(m.id);
  return `
    <article class="post">
      <header class="post-head">
        ${avatar(m.alias)}
        <div class="post-meta">
          <strong>${esc(m.alias)}${m.mine ? ` <span class="you">${T('feed.you')}</span>` : ''}</strong>
          <span class="muted small">${esc(ago(new Date(m.ts).toISOString()))} · ${T(`topic.${m.topic}`)}</span>
        </div>
      </header>
      <p class="post-body">${esc(m.body)}</p>
      <footer class="post-actions">
        <button type="button" class="act hear ${heard ? 'on' : ''}" data-nhear="${esc(m.id)}" ${m.mine ? 'disabled' : ''}>${icon('heart', 18)}<span>${T('feed.hear')}</span><b>${n || ''}</b></button>
        ${!m.mine && m.from && m.from !== mesh.myAddress() ? `<button type="button" class="act" data-go="dm" data-arg="${esc(m.from)}">${icon('send', 18)}<span>${T('dm.message')}</span></button>` : ''}
      </footer>
    </article>`;
}

function renderFeed(loading = false) {
  const box = $('#feed');
  if (!box) return;
  const norm = (x) => String(x || '').replace(/\s+/g, ' ').trim();
  const onServer = new Set(serverPosts.map((p) => norm(p.body)));
  const ids = new Set(serverPosts.map((p) => p.id));
  // The same post can arrive twice (straight from her phone, and later as the internet copy): show it once,
  // preferring the original so others can still message her.
  const near = [];
  if (mesh.supported()) {
    const all = mesh.posts().filter((m) => !feedTopic || m.topic === feedTopic);
    for (const m of [...all.filter((x) => !x.srv), ...all.filter((x) => x.srv)]) {
      const key = norm(m.body);
      if (ids.has(m.srv) || onServer.has(key)) continue;
      onServer.add(key);
      near.push(m);
    }
  }
  const items = [
    ...serverPosts.map((p) => ({ ts: new Date(p.created_at).getTime(), html: postCard(p) })),
    ...near.map((m) => ({ ts: m.ts, html: nearbyCard(m) })),
  ].sort((x, y) => y.ts - x.ts);
  const more = serverNext ? `<button type="button" class="btn wide" id="moreBtn">${T('feed.more')}</button>` : '';
  box.innerHTML = items.length ? items.map((x) => x.html).join('') + more : (loading ? spinner(t('feed.loading')) : `<div class="empty">${T('feed.empty')}</div>`);
  $('#moreBtn')?.addEventListener('click', () => loadFeed(serverNext));
  bindPostActions(box);
  box.querySelectorAll('[data-nhear]').forEach((btn) => btn.addEventListener('click', async () => {
    if (btn.disabled || btn.classList.contains('on')) return;
    try {
      await mesh.hear(btn.dataset.nhear, meshAlias());
      navigator.vibrate?.(15);
    } catch { /* not connected: it still counts here */ }
    renderFeed();
  }));
}

function paintNearbyFeed() {
  const box = $('#nearbyFeed');
  if (!box || !mesh.supported()) return;
  const { running, peers } = mesh.state();
  const status = running
    ? `<span class="dot ${peers ? 'on' : 'wait'}"></span> ${peers ? T('nearby.statusPeers', { n: peers }) : T('nearby.statusSearching')}`
    : `<span class="dot"></span> ${T('nearby.statusOff')} <button type="button" class="btn small-btn" id="btOn">${T('nearby.turnOn')}</button>`;
  const unread = mesh.unreadCount();
  box.innerHTML = `
    <div class="bt-bar">${icon('nearby', 16)} ${status}
      <button type="button" class="btn small-btn" data-go="dms">${T('dm.title')}${unread ? ` <span class="badge-dot">${unread}</span>` : ''}</button></div>
    ${!running && lastMeshError ? meshErrorHtml(lastMeshError) : ''}`;
  $('#btOn')?.addEventListener('click', async () => {
    await vault.update((v) => { v.settings.meshOff = false; });
    await startMesh();
    paintNearbyFeed();
  });
}

// Post over Bluetooth (no internet). Basic checks happen on the phone, because the AI check
// needs the internet; the post goes through the full AI check when the phone is next online.
async function postNearby(text, topic) {
  if (PHONE_RE.test(text)) return { error: t('compose.revise.phone') };
  await startMesh();
  await mesh.send({ type: 'post', alias: meshAlias(), body: text, topic });
  if (URGENT_RE.test(text)) flash = urgentBox();
  return { ok: true };
}

// Online again: her own Bluetooth posts go up to the internet (through the AI check),
// and the newest internet posts are passed to phones nearby that have no internet.
let syncing = false;
async function syncMesh(posts) {
  if (!mesh.supported() || syncing || !vault.isOpen()) return;
  syncing = true;
  try {
    if (posts?.length && mesh.state().running) mesh.share(posts.slice(0, 25));
    for (const m of mesh.posts().filter((x) => x.mine && !x.uploaded && !x.rejected).reverse()) {
      try {
        const r = await community({ action: 'create', body: m.body, topic: m.topic });
        if (r.result === 'revise') m.rejected = true;
        else m.uploaded = r.id || true;
        saveMesh();
      } catch (err) {
        if (err?.code === 'offline' || err?.code === 'timeout') break;
        if (err?.code !== 'too_many') m.rejected = true;
        break;
      }
    }
  } finally {
    syncing = false;
  }
}
window.addEventListener('online', () => { if (vault.isOpen()) { syncMesh(); syncSisi(); if ($('#feed')) loadFeed(); } });

async function loadFeed(before) {
  if (feedLoading) return;
  feedLoading = true;
  try {
    const res = await community({ action: 'feed', topic: feedTopic || undefined, before });
    if (!stillOpen() || !$('#feed')) return;
    if (!ident().alias) {
      const me = await community({ action: 'me' }).catch(() => null);
      if (me?.alias) {
        await vault.update((v) => { v.identity.alias = me.alias; });
        $('.anon-note').innerHTML = `${icon('lock', 14)} ${T('feed.youAre', { alias: me.alias })}`;
        $('.composer-card .avatar').textContent = initials(me.alias);
      }
    }
    if (!before && !feedTopic) vault.update((v) => { v.feedCache = res.posts.slice(0, 40); });
    serverPosts = before ? [...serverPosts, ...res.posts] : res.posts;
    serverNext = res.next || null;
    renderFeed();
    if (!before) syncMesh(res.posts).then(() => { if ($('#feed')) renderFeed(); });
  } catch (err) {
    // No internet: keep showing what the phone already has. Only real problems are mentioned.
    if (!$('#feed')) return;
    renderFeed();
    if (err?.code !== 'offline' && err?.code !== 'timeout' && !serverPosts.length && !mesh.posts().length) {
      $('#feed').innerHTML = notice(friendlyError(err, t), 'warn') + `<button type="button" class="btn" data-go="community">${icon('refresh', 18)} ${T('feed.retry')}</button>`;
    }
  } finally {
    feedLoading = false;
  }
}

function postCard(p, full = false) {
  const pending = p.status === 'pending';
  return `
    <article class="post ${pending ? 'pending' : ''}" data-id="${esc(p.id)}">
      <header class="post-head">
        ${avatar(p.alias)}
        <div class="post-meta">
          <strong>${esc(p.alias)}${p.mine ? ` <span class="you">${T('feed.you')}</span>` : ''}</strong>
          <span class="muted small">${esc(ago(p.created_at))} · ${T(`topic.${p.topic}`)}</span>
        </div>
      </header>
      ${pending ? `<p class="pending-note">${T('feed.pending')}</p>` : ''}
      <p class="post-body ${full ? '' : 'clamp'}">${esc(p.body)}</p>
      ${pending ? '' : `
      <footer class="post-actions">
        <button type="button" class="act hear ${p.heard ? 'on' : ''}" data-hear="${esc(p.id)}">${icon('heart', 18)}<span>${T('feed.hear')}</span><b>${p.hear_count || ''}</b></button>
        ${full ? '' : `<button type="button" class="act" data-go="post" data-arg="${esc(p.id)}">${icon('reply', 18)}<span>${T('feed.replies')}</span><b>${p.reply_count || ''}</b></button>`}
      </footer>`}
    </article>`;
}

function bindPostActions(root) {
  root.querySelectorAll('[data-hear]').forEach((b) => b.addEventListener('click', async () => {
    if (b.disabled) return;
    b.disabled = true;
    try {
      const r = await community({ action: 'hear', post_id: b.dataset.hear });
      b.classList.toggle('on', r.heard);
      b.querySelector('b').textContent = r.hear_count || '';
      if (r.heard) {
        b.classList.remove('pop');
        void b.offsetWidth;
        b.classList.add('pop');
        navigator.vibrate?.(15);
      }
    } catch { /* ignore */ }
    b.disabled = false;
  }));
}

screens.compose = () => {
  view.innerHTML = `
    ${back('community')}
    <h1>${T('compose.title')}</h1>
    <p class="muted">${T('compose.intro')}</p>
    <form id="composeForm" class="card">
      <textarea id="composeText" rows="7" maxlength="2000" placeholder="${T('compose.placeholder')}"></textarea>
      <label class="field">${T('compose.topic')}
        <select name="topic">${TOPICS.map((k) => `<option value="${k}">${T(`topic.${k}`)}</option>`).join('')}</select>
      </label>
      <p class="hint">${icon('lock', 14)} ${T('compose.rules')}</p>
      <div id="composeMsg"></div>
      <button class="btn primary wide" type="submit">${T('compose.post')}</button>
    </form>`;

  $('#composeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const text = $('#composeText').value.trim();
    const msg = $('#composeMsg');
    if (text.length < 10) { msg.innerHTML = notice(t('entry.tooShort'), 'warn'); return; }
    const btn = e.submitter || $('#composeForm button[type=submit]');
    btn.disabled = true;
    msg.innerHTML = spinner(t('compose.checking'));
    busy = true;
    const topic = new FormData(e.target).get('topic');
    const viaBt = async () => {
      const b = await postNearby(text, topic);
      if (b.error) msg.innerHTML = notice(b.error, 'warn');
      else go('community');
    };
    try {
      if (!navigator.onLine && mesh.supported()) { await viaBt(); return; }
      const r = await community({ action: 'create', body: text, topic });
      if (!stillOpen()) return;
      if (r.result !== 'revise' && r.result !== 'held' && r.danger !== 'urgent' && mesh.state().running) {
        mesh.send({ type: 'post', alias: meshAlias(), body: text, topic }).catch(() => {});
      }
      if (r.result === 'revise') {
        msg.innerHTML = notice(r.reason || t(`compose.revise.${r.reason_code}`) || t('compose.revise.identifying'), 'warn');
      } else {
        go('post', r.id);
        $('#postMsg')?.insertAdjacentHTML('beforeend', `<div class="brave">${icon('heart', 20)}<span>${T('compose.brave')}</span></div>`);
        if (r.result === 'held') $('#postMsg')?.insertAdjacentHTML('beforeend', notice(r.reason_code === 'unchecked' ? t('compose.held.unchecked') : (r.reason || t('compose.held')), 'info'));
        if (r.danger === 'urgent') $('#postMsg')?.insertAdjacentHTML('beforeend', urgentBox());
      }
    } catch (err) {
      if (err?.code === 'offline' && mesh.supported()) { await viaBt(); return; }
      msg.innerHTML = notice(err.code === 'too_many' ? t('error.tooMany') : friendlyError(err, t), 'warn');
    } finally {
      busy = false;
      btn.disabled = false;
    }
  });
};

screens.post = async (id) => {
  view.innerHTML = `${back('community')}<div id="postMsg"></div><div id="postBox">${spinner(t('feed.loading'))}</div>`;
  try {
    const r = await community({ action: 'post', id });
    if (!stillOpen() || !$('#postBox')) return;
    const p = { ...r.post, heard: r.heard };
    $('#postBox').innerHTML = `
      ${postCard(p, true)}
      ${p.sisi_reply ? `
        <div class="reply sisi">
          <span class="avatar sisi-av" aria-hidden="true">S</span>
          <div><strong>Sisi <span class="tag">${T('feed.aiHelper')}</span></strong><p>${esc(p.sisi_reply)}</p>
          <div class="row-actions"><button type="button" class="chip" data-go="journal">${T('suggest.journal')}</button><button type="button" class="chip" data-go="newcase">${T('urgent.chat')}</button></div></div>
        </div>` : ''}
      <h2 class="section-title">${T('feed.repliesTitle')} (${r.replies.length})</h2>
      <div class="replies">
        ${r.replies.map((x) => `
          <div class="reply" data-reply="${esc(x.id)}">
            ${avatar(x.alias, 'small')}
            <div><strong>${esc(x.alias)}${x.mine ? ` <span class="you">${T('feed.you')}</span>` : ''}</strong> <span class="muted small">${esc(ago(x.created_at))}</span>
              <p>${esc(x.body)}</p>
              ${x.mine ? '' : `<button type="button" class="link small" data-report="reply" data-id="${esc(x.id)}">${T('report.link')}</button>`}
            </div>
          </div>`).join('') || `<p class="muted">${T('feed.noReplies')}</p>`}
      </div>
      ${p.status === 'visible' ? `
      <form id="replyForm" class="reply-form">
        <textarea id="replyText" rows="2" maxlength="1000" placeholder="${T('feed.replyPlaceholder')}"></textarea>
        <button class="btn primary" type="submit" aria-label="${T('feed.reply')}">${icon('send', 18)}</button>
      </form>
      <div id="replyMsg"></div>` : ''}
      <div class="post-foot">
        ${p.mine
          ? `<button type="button" class="link danger-link" id="delPost">${T('feed.delete')}</button>`
          : `<button type="button" class="link small" data-report="post" data-id="${esc(p.id)}">${icon('flag', 14)} ${T('report.link')}</button>`}
      </div>
      <div id="reportBox"></div>`;
    bindPostActions($('#postBox'));
    bindReports(id);

    $('#delPost')?.addEventListener('click', async () => {
      await community({ action: 'remove', type: 'post', id }).catch(() => {});
      go('community');
    });

    $('#replyForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const text = $('#replyText').value.trim();
      if (text.length < 2) return;
      const msg = $('#replyMsg');
      msg.innerHTML = spinner(t('compose.checking'));
      busy = true;
      try {
        const res = await community({ action: 'reply', post_id: id, body: text });
        if (!stillOpen()) return;
        if (res.result === 'revise') { msg.innerHTML = notice(res.reason || t('compose.revise.identifying'), 'warn'); return; }
        $('#replyText').value = '';
        if (res.result === 'held') { msg.innerHTML = notice(t('compose.held'), 'info'); return; }
        screens.post(id);
      } catch (err) {
        msg.innerHTML = notice(err.code === 'too_many' ? t('error.tooMany') : friendlyError(err, t), 'warn');
      } finally {
        busy = false;
      }
    });
  } catch (err) {
    if ($('#postBox')) $('#postBox').innerHTML = notice(friendlyError(err, t), 'warn');
  }
};

function bindReports(postId) {
  view.querySelectorAll('[data-report]').forEach((b) => b.addEventListener('click', () => {
    const box = $('#reportBox');
    box.innerHTML = `
      <div class="card">
        <strong>${T('report.title')}</strong>
        <div class="row-actions">
          ${['hurtful', 'identifying', 'unsafe', 'spam'].map((r) => `<button type="button" class="chip" data-reason="${r}">${T(`report.${r}`)}</button>`).join('')}
        </div>
      </div>`;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    box.querySelectorAll('[data-reason]').forEach((x) => x.addEventListener('click', async () => {
      await community({ action: 'report', type: b.dataset.report, id: b.dataset.id, reason: x.dataset.reason }).catch(() => {});
      box.innerHTML = notice(t('report.thanks'), 'ok');
    }));
  }));
}

// =====================================================================
// SISI (AI helper)
// =====================================================================
const SUGGEST_TO = { danger_check: 'check', journal: 'journal', order: 'order', help: 'help', learn: 'learn' };

screens.sisi = () => {
  view.innerHTML = `
    ${back('support')}
    <div class="page-head">
      <span class="avatar sisi-av" aria-hidden="true">S</span>
      <div><h1>Sisi</h1><p class="muted small">${T('talk.privacy')}</p></div>
    </div>
    <div id="msgs" class="msgs" aria-live="polite"></div>
    <div id="talkErr"></div>
    <form id="talkForm" class="chat-form">
      <textarea id="talkInput" rows="1" maxlength="1500" placeholder="${T('talk.placeholder')}"></textarea>
      <button class="btn primary" type="submit" aria-label="${T('talk.send')}">${icon('send', 18)}</button>
    </form>
    <button type="button" class="link danger-link small" id="clearChat">${T('talk.clear')}</button>`;
  renderMsgs();

  $('#talkInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#talkForm').requestSubmit(); }
  });
  $('#talkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const input = $('#talkInput');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    $('#talkErr').innerHTML = '';
    await vault.update((v) => { v.chat.push({ role: 'user', content: text }); v.chat = v.chat.slice(-40); });
    busy = true;
    renderMsgs(true);
    try {
      const res = await api('chat', { messages: sisiHistory(), lang });
      if (!stillOpen()) return;
      await vault.update((v) => v.chat.push({ role: 'assistant', content: res.reply, danger: res.danger, suggest: res.suggest }));
    } catch (err) {
      if (!stillOpen()) return;
      if (err?.code === 'offline' || err?.code === 'timeout') {
        // No internet: Sisi answers from the phone, and the full Sisi answers later.
        await new Promise((r) => setTimeout(r, 900));
        const r = offlineReply(text, lang);
        await vault.update((v) => { v.chat.push({ role: 'assistant', content: r.reply, danger: r.danger, suggest: r.suggest, offline: true }); v.sisiPending = true; });
      } else {
        $('#talkErr').innerHTML = notice(friendlyError(err, t), 'warn');
      }
    } finally {
      busy = false;
    }
    if (stillOpen() && $('#msgs')) renderMsgs();
  });
  $('#clearChat').addEventListener('click', async () => { await vault.update((v) => { v.chat = []; v.sisiPending = false; }); renderMsgs(); });
  syncSisi();
};

// What the full Sisi sees: the conversation without the answers given offline.
const sisiHistory = () => vault.get().chat.filter((m) => !m.offline).slice(-12).map(({ role, content: c }) => ({ role, content: c }));

// Back online: the full Sisi answers what she asked while offline.
let sisiSyncing = false;
async function syncSisi() {
  if (sisiSyncing || !vault.isOpen() || !vault.get().sisiPending || !navigator.onLine) return;
  sisiSyncing = true;
  try {
    const history = sisiHistory();
    if (history.at(-1)?.role !== 'user') { await vault.update((v) => { v.sisiPending = false; }); return; }
    const res = await api('chat', { messages: history, lang });
    if (!vault.isOpen()) return;
    await vault.update((v) => { v.chat.push({ role: 'assistant', content: res.reply, danger: res.danger, suggest: res.suggest, late: true }); v.chat = v.chat.slice(-40); v.sisiPending = false; });
    if (stillOpen() && $('#msgs') && !busy) renderMsgs();
  } catch { /* try again next time she is online */ } finally {
    sisiSyncing = false;
  }
}

function renderMsgs(thinking = false) {
  const box = $('#msgs');
  if (!box) return;
  const chat = vault.get().chat;
  box.innerHTML = `<div class="msg assistant">${T('talk.hello')}</div>` + chat.map((m) => {
    if (m.role === 'user') return `<div class="msg user">${esc(m.content)}</div>`;
    const sug = (m.suggest || []).filter((s) => SUGGEST_TO[s])
      .map((s) => `<button type="button" class="chip" data-go="${SUGGEST_TO[s]}">${T(`suggest.${s}`)}</button>`).join('');
    return `<div class="msg assistant">${m.late ? `<span class="msg-tag">${T('talk.late')}</span>` : ''}${esc(m.content)}${m.danger === 'urgent' ? urgentBox() : ''}${sug ? `<div class="chips">${sug}</div>` : ''}${m.offline ? `<span class="msg-note">${T('talk.offline')}</span>` : ''}</div>`;
  }).join('') + (thinking ? `<div class="msg assistant typing">${T('talk.thinking')}</div>` : '');
  box.lastElementChild?.scrollIntoView({ block: 'end', behavior: 'smooth' });
}

// =====================================================================
// JOURNAL
// =====================================================================
screens.journal = () => {
  const recs = [...vault.get().records].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  view.innerHTML = `
    <h1>${T('journal.title')}</h1>
    <p class="muted">${T('journal.intro')}</p>
    <button type="button" class="btn primary wide" data-go="entry">${icon('plus', 18)} ${T('journal.new')}</button>
    <ul class="list">
      ${recs.length ? recs.map((r) => `
        <li><button type="button" class="row" data-go="record" data-arg="${esc(r.id)}">
          <span><strong>${esc(r.record?.title || t('journal.untitled'))}</strong>
          <span class="muted small">${esc(fmtDate(r.createdAt))}${r.record ? '' : ` · ${T('journal.notOrganised')}`}</span></span>
          ${icon('chevron', 18)}
        </button></li>`).join('') : `<li class="empty">${T('journal.empty')}</li>`}
    </ul>
    <button type="button" class="link" data-go="order">${icon('gavel', 16)} ${T('home.order')}</button>`;
};

screens.entry = () => {
  view.innerHTML = `
    ${back('journal')}
    <h1>${T('entry.title')}</h1>
    <p class="muted">${T('entry.intro')}</p>
    <form id="entryForm" class="card">
      <textarea id="entryText" rows="9" maxlength="6000" placeholder="${T('entry.placeholder')}"></textarea>
      ${dictationSupported() ? `<button type="button" class="btn" id="mic">${icon('mic', 18)} <span>${T('entry.speak')}</span></button>` : ''}
      <div id="entryMsg"></div>
      <button class="btn primary wide" type="submit">${T('entry.organise')}</button>
      <button type="button" class="btn wide" id="saveRaw">${T('entry.saveRaw')}</button>
    </form>`;
  const box = $('#entryText');
  $('#mic')?.addEventListener('click', (e) => toggleDictation(box, e.currentTarget));

  const save = async (organise) => {
    if (busy) return;
    const text = box.value.trim();
    if (text.length < 10) { $('#entryMsg').innerHTML = notice(t('entry.tooShort'), 'warn'); return; }
    stopDictation();
    const rec = { id: uid(), createdAt: new Date().toISOString(), original: text, record: null };
    await vault.update((v) => v.records.push(rec));
    if (!organise) return go('record', rec.id);
    await organiseRecord(rec.id);
  };
  $('#entryForm').addEventListener('submit', (e) => { e.preventDefault(); save(true); });
  $('#saveRaw').addEventListener('click', () => save(false));
};

async function organiseRecord(id) {
  const rec = vault.get().records.find((r) => r.id === id);
  if (!rec) return go('journal');
  view.innerHTML = `${back('journal')}${spinner(t('entry.loading'))}`;
  busy = true;
  let error = null;
  try {
    const now = new Date().toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const result = await api('record', { text: rec.original, lang, now });
    if (!stillOpen()) return;
    await vault.update((v) => {
      const r = v.records.find((x) => x.id === id);
      if (r) { r.record = result; r.organisedAt = new Date().toISOString(); }
    });
  } catch (err) {
    error = friendlyError(err, t);
  } finally {
    busy = false;
  }
  if (stillOpen()) screens.record(id, error);
}

const FIELDS = ['date', 'time', 'location', 'what_happened', 'injuries', 'threats', 'witnesses'];
const FIELD_LABEL = { what_happened: 'record.what' };

screens.record = (id, error) => {
  const r = vault.get().records.find((x) => x.id === id);
  if (!r) return go('journal');
  const rec = r.record;
  view.innerHTML = `
    ${back('journal')}
    ${error ? notice(`${error} ${t('entry.savedRaw')}`, 'warn') : ''}
    <h1>${esc(rec?.title || t('journal.untitled'))}</h1>
    <p class="muted small">${T('record.written')}: ${esc(fmtDate(r.createdAt))}</p>
    ${rec ? `
      <dl class="record">
        ${FIELDS.map((f) => `<dt>${T(FIELD_LABEL[f] || `record.${f}`)}</dt><dd class="pre">${esc(rec[f])}</dd>`).join('')}
        ${rec.people?.length ? `<dt>${T('record.people')}</dt><dd><ul>${rec.people.map((p) => `<li><strong>${esc(p.role)}</strong>${p.description ? `: ${esc(p.description)}` : ''}</li>`).join('')}</ul></dd>` : ''}
        ${rec.evidence_to_keep?.length ? `<dt>${T('record.evidence')}</dt><dd><ul>${rec.evidence_to_keep.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></dd>` : ''}
      </dl>
      ${rec.missing_details?.length ? `<div class="card soft"><h2>${T('record.missing')}</h2><ul>${rec.missing_details.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="muted small">${T('record.missingHint')}</p></div>` : ''}
    ` : `${notice(t('record.notOrganised'))}<button type="button" class="btn primary" id="organise">${T('record.organise')}</button>`}
    <details class="card"><summary>${T('record.original')}</summary><p class="pre">${esc(r.original)}</p></details>
    <form id="moreForm" class="card">
      <textarea id="moreText" rows="3" maxlength="3000" placeholder="${T('record.addPlaceholder')}"></textarea>
      <button class="btn" type="submit">${T('record.update')}</button>
    </form>
    <div id="delBox"><button type="button" class="link danger-link" id="del">${T('record.delete')}</button></div>`;

  $('#organise')?.addEventListener('click', () => organiseRecord(id));
  $('#moreForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const more = $('#moreText').value.trim();
    if (!more) return;
    await vault.update((v) => {
      const x = v.records.find((y) => y.id === id);
      if (x) x.original += `\n\nAdded on ${fmtDate(new Date().toISOString())}: ${more}`;
    });
    organiseRecord(id);
  });
  $('#del').addEventListener('click', () => {
    $('#delBox').innerHTML = `<p>${T('record.deleteConfirm')}</p>
      <button type="button" class="btn danger" id="delYes">${T('record.deleteYes')}</button>
      <button type="button" class="btn" id="delNo">${T('settings.cancel')}</button>`;
    $('#delYes').addEventListener('click', async () => {
      await vault.update((v) => { v.records = v.records.filter((x) => x.id !== id); });
      go('journal');
    });
    $('#delNo').addEventListener('click', () => screens.record(id));
  });
};

// =====================================================================
// SUPPORT (chat with trained responders)
// =====================================================================
const ORGS = ['childline', 'musasa', 'vfu', 'counsellor'];

screens.support = async () => {
  view.innerHTML = `
    <h1>${T('support.title')}</h1>
    <button type="button" class="menu-item sisi-card" data-go="sisi">
      <span class="avatar sisi-av" aria-hidden="true">S</span>
      <span class="menu-text"><strong>${T('support.sisiTitle')}</strong><span class="muted small">${T('support.sisiSub')}</span></span>
      ${icon('chevron', 18)}
    </button>
    <h2 class="section-title">${T('support.people')}</h2>
    <p class="muted small">${T('support.intro')}</p>
    <button type="button" class="btn primary wide" data-go="newcase">${icon('plus', 18)} ${T('support.new')}</button>
    <div id="cases">${spinner(t('feed.loading'))}</div>
    <div class="card soft small">${icon('phone', 16)} ${T('support.emergency')} <a href="tel:116"><strong>116</strong></a></div>`;
  try {
    const r = await support({ action: 'list' });
    if (!stillOpen() || !$('#cases')) return;
    $('#cases').innerHTML = r.cases.length ? `<ul class="list">${r.cases.map((c) => `
      <li><button type="button" class="row" data-go="conversation" data-arg="${esc(c.id)}">
        <span><strong>${T(`org.${c.org}`)}</strong>
        <span class="muted small">${esc(ago(c.last_at))} · ${c.status === 'closed' ? T('support.closed') : c.last_from === 'responder' ? T('support.replied') : T('support.waiting')}</span></span>
        ${c.unread ? `<span class="badge-dot">${c.unread}</span>` : icon('chevron', 18)}
      </button></li>`).join('')}</ul>` : `<div class="empty">${T('support.empty')}</div>`;
  } catch (err) {
    if ($('#cases')) $('#cases').innerHTML = notice(friendlyError(err, t), 'warn');
  }
};

screens.newcase = () => {
  view.innerHTML = `
    ${back('support')}
    <h1>${T('support.new')}</h1>
    <p class="muted">${T('support.newIntro')}</p>
    <form id="caseForm" class="card">
      <fieldset class="orgs"><legend>${T('support.who')}</legend>
        ${ORGS.map((o, i) => `
          <label class="org"><input type="radio" name="org" value="${o}" ${i === 3 ? 'checked' : ''}>
            <span><strong>${T(`org.${o}`)}</strong><small>${T(`org.${o}.sub`)}</small></span></label>`).join('')}
      </fieldset>
      <textarea id="caseText" rows="5" maxlength="2000" placeholder="${T('support.placeholder')}"></textarea>
      <p class="hint">${icon('lock', 14)} ${T('support.anon')}</p>
      <div id="caseMsg"></div>
      <button class="btn primary wide" type="submit">${T('support.send')}</button>
    </form>`;
  $('#caseForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const text = $('#caseText').value.trim();
    if (text.length < 2) return;
    busy = true;
    try {
      const r = await support({ action: 'open', org: new FormData(e.target).get('org'), body: text });
      if (stillOpen()) go('conversation', r.case.id);
    } catch (err) {
      $('#caseMsg').innerHTML = notice(err.code === 'too_many' ? t('error.tooMany') : friendlyError(err, t), 'warn');
    } finally {
      busy = false;
    }
  });
};

screens.conversation = async (id) => {
  view.innerHTML = `
    ${back('support')}
    <div id="convHead"></div>
    <div id="thread" class="msgs" aria-live="polite">${spinner(t('feed.loading'))}</div>
    <form id="convForm" class="chat-form">
      <textarea id="convText" rows="1" maxlength="2000" placeholder="${T('talk.placeholder')}"></textarea>
      <button class="btn primary" type="submit" aria-label="${T('talk.send')}">${icon('send', 18)}</button>
    </form>
    <p class="muted small">${T('support.anon')}</p>`;

  let count = -1;
  const load = async () => {
    try {
      const r = await support({ action: 'get', id });
      if (!stillOpen() || !$('#thread')) return;
      $('#convHead').innerHTML = `<h1>${T(`org.${r.case.org}`)}</h1><p class="muted small">${r.case.status === 'closed' ? T('support.closed') : T('support.live')}</p>`;
      if (r.messages.length === count) return;
      count = r.messages.length;
      const waiting = r.messages.at(-1)?.from === 'user' ? `<div class="msg system">${T('support.waitingLong')}</div>` : '';
      $('#thread').innerHTML = r.messages.map((m) =>
        `<div class="msg ${m.from === 'user' ? 'user' : 'assistant'}">${m.from === 'responder' ? `<span class="msg-from">${T('support.responder')}</span>` : ''}${esc(m.body)}<span class="msg-time">${esc(ago(m.created_at))}</span></div>`,
      ).join('') + waiting;
      $('#thread').lastElementChild?.scrollIntoView({ block: 'end' });
    } catch (err) {
      if ($('#thread') && count < 0) $('#thread').innerHTML = notice(friendlyError(err, t), 'warn');
    }
  };
  await load();
  timer = setInterval(load, 5000);

  $('#convText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#convForm').requestSubmit(); }
  });
  $('#convForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#convText');
    const text = input.value.trim();
    if (!text || busy) return;
    busy = true;
    try {
      await support({ action: 'send', id, body: text });
      input.value = '';
      count = -1;
      await load();
    } catch (err) {
      $('#thread').insertAdjacentHTML('beforeend', notice(friendlyError(err, t), 'warn'));
    } finally {
      busy = false;
    }
  });
};

// =====================================================================
// MORE
// =====================================================================
screens.more = () => {
  const items = [
    ['check', 'shield', 'home.check', 'home.check.sub'],
    ['order', 'gavel', 'home.order', 'home.order.sub'],
    ['help', 'phone', 'home.help', 'home.help.sub'],
    ['nearby', 'nearby', 'home.nearby', 'home.nearby.sub'],
    ['learn', 'book', 'home.learn', 'home.learn.sub'],
    ['settings', 'settings', 'home.settings', 'settings.sub'],
  ];
  view.innerHTML = `
    <h1>${T('tab.more')}</h1>
    <ul class="menu">
      ${items.map(([go_, ic, title, sub]) => `
        <li><button type="button" class="menu-item" data-go="${go_}">
          <span class="menu-ico">${icon(ic)}</span>
          <span class="menu-text"><strong>${T(title)}</strong><span class="muted small">${T(sub)}</span></span>
          ${icon('chevron', 18)}
        </button></li>`).join('')}
    </ul>
    <button type="button" class="btn danger wide" id="exit2">${T('exit')}</button>`;
  $('#exit2').addEventListener('click', quickExit);
};

// ---------- danger check ----------
const RANK = { low: 0, medium: 1, high: 2 };

function scoreLocal(questions, answers) {
  const limits = content['danger-questions']?.levels || { high: 8, medium: 4 };
  let score = 0;
  let red = false;
  for (const q of questions) {
    const a = answers[q.id];
    const risky = q.riskIf || 'yes';
    if (a === risky) { score += q.weight || 1; if (q.redFlag) red = true; }
    else if (a === 'unsure') score += (q.weight || 1) / 2;
  }
  return red || score >= limits.high ? 'high' : score >= limits.medium ? 'medium' : 'low';
}

screens.check = () => {
  const qs = content['danger-questions']?.questions || [];
  view.innerHTML = `
    ${back('more')}
    <h1>${T('check.title')}</h1>
    <p class="muted">${T('check.intro')}</p>
    <form id="checkForm">
      ${qs.map((q, i) => `
        <fieldset class="q">
          <legend>${i + 1}. ${esc(tx(q.text))}</legend>
          <div class="choices">
            ${['yes', 'no', 'unsure'].map((a) => `
              <label class="choice"><input type="radio" name="${esc(q.id)}" value="${a}" required><span>${T(`answer.${a}`)}</span></label>`).join('')}
          </div>
        </fieldset>`).join('')}
      <button class="btn primary wide" type="submit">${T('check.submit')}</button>
    </form>`;

  $('#checkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.target);
    const answers = Object.fromEntries(qs.map((q) => [q.id, fd.get(q.id)]));
    const local = scoreLocal(qs, answers);
    view.innerHTML = `${back('more')}${spinner(t('check.loading'))}`;
    busy = true;
    let result;
    try {
      result = await api('assess', { lang, level: local, answers: qs.map((q) => ({ question: q.text.en, answer: answers[q.id] })) });
      if (RANK[result.level] < RANK[local]) result.level = local;
    } catch {
      result = {
        level: local,
        summary: t('check.offline'),
        reasons: [],
        safety_plan: (content['danger-questions']?.fallbackPlan || []).map((s) => ({ title: tx(s.title), detail: tx(s.detail) })),
        go_now: local === 'high',
      };
    } finally {
      busy = false;
    }
    if (!stillOpen()) return;
    await vault.update((v) => { v.assessments.push({ at: new Date().toISOString(), level: result.level }); v.assessments = v.assessments.slice(-20); });
    checkResult(result);
  });
};

function checkResult(r) {
  view.innerHTML = `
    ${back('more')}
    <div class="level level-${esc(r.level)}">${T(`level.${r.level}`)}</div>
    ${r.go_now ? urgentBox() : ''}
    ${r.summary ? `<p class="lead">${esc(r.summary)}</p>` : ''}
    ${r.reasons?.length ? `<h2>${T('check.reasons')}</h2><ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <h2>${T('check.plan')}</h2>
    <ol class="plan">${r.safety_plan.map((s) => `<li><strong>${esc(s.title)}</strong><span>${esc(s.detail)}</span></li>`).join('')}</ol>
    <div class="row-actions">
      <button type="button" class="btn primary" data-go="journal">${T('home.journal')}</button>
      <button type="button" class="btn" data-go="newcase">${T('urgent.chat')}</button>
      <button type="button" class="btn" data-go="check">${T('check.again')}</button>
    </div>`;
}

// ---------- protection order ----------
const RELATIONSHIPS = ['father', 'stepfather', 'mother', 'uncle', 'brother', 'cousin', 'boyfriend', 'husband', 'other_relative', 'other'];

screens.order = () => {
  const recs = vault.get().records.filter((r) => r.record);
  if (!recs.length) {
    view.innerHTML = `${back('more')}<h1>${T('order.title')}</h1><p class="muted">${T('order.intro')}</p>
      ${notice(t('order.needRecords'))}<button type="button" class="btn primary" data-go="journal">${T('home.journal')}</button>`;
    return;
  }
  view.innerHTML = `
    ${back('more')}
    <h1>${T('order.title')}</h1>
    <p class="muted">${T('order.intro')}</p>
    <form id="orderForm" class="card">
      <fieldset class="q plain"><legend>${T('order.pick')}</legend>
        ${recs.map((r) => `<label class="check"><input type="checkbox" name="rec" value="${esc(r.id)}" checked>
          <span>${esc(r.record.title)} <span class="muted small">(${esc(r.record.date)})</span></span></label>`).join('')}
      </fieldset>
      <label class="field">${T('order.yourName')} <span class="muted small">(${T('optional')})</span><input name="me" maxlength="100" autocomplete="off"></label>
      <label class="field">${T('order.relationship')}
        <select name="rel">${RELATIONSHIPS.map((k) => `<option value="${k}">${T(`rel.${k}`)}</option>`).join('')}</select></label>
      <label class="field">${T('order.theirName')} <span class="muted small">(${T('optional')})</span><input name="them" maxlength="100" autocomplete="off"></label>
      <label class="check"><input type="checkbox" name="lives"><span>${T('order.livesWithMe')}</span></label>
      <div id="orderMsg"></div>
      <button class="btn primary wide" type="submit">${T('order.make')}</button>
    </form>`;

  $('#orderForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.target);
    const ids = fd.getAll('rec');
    if (!ids.length) return;
    const chosen = recs.filter((r) => ids.includes(r.id)).map((r) => r.record);
    const rel = fd.get('rel');
    const body = {
      lang,
      records: chosen,
      applicant: { name: String(fd.get('me') || '').trim() },
      respondent: { name: String(fd.get('them') || '').trim(), relationship: content.strings?.en?.[`rel.${rel}`] || rel, livesWithMe: fd.get('lives') === 'on' },
    };
    view.innerHTML = `${back('more')}${spinner(t('order.loading'))}`;
    busy = true;
    let doc = null;
    let error = null;
    try { doc = await api('order', body, 90000); } catch (err) { error = friendlyError(err, t); } finally { busy = false; }
    if (!stillOpen()) return;
    if (doc) return orderView(doc);
    screens.order();
    $('#orderMsg').innerHTML = notice(error, 'warn');
  });
};

function orderView(doc) {
  const rights = content.rights || {};
  view.innerHTML = `
    ${back('order')}
    <article class="doc" id="doc">
      <h1>${esc(doc.title)}</h1>
      ${doc.sections.map((s) => `<h2>${esc(s.heading)}</h2><p class="pre">${esc(s.body)}</p>`).join('')}
      ${doc.orders_requested?.length ? `<h2>${T('order.requested')}</h2><ol>${doc.orders_requested.map((o) => `<li>${esc(o)}</li>`).join('')}</ol>` : ''}
    </article>
    <div class="card">
      <h2>${T('order.next')}</h2>
      <ol>${(rights.orderSteps || []).map((s) => `<li>${esc(tx(s))}</li>`).join('')}</ol>
      <p class="muted small">${esc(tx(rights.orderDisclaimer))}</p>
    </div>
    <button type="button" class="btn primary wide" id="printBtn">${icon('print', 18)} ${T('order.print')}</button>`;
  $('#printBtn').addEventListener('click', () => { keepOpen = true; window.print(); });
}

// ---------- get help ----------
screens.help = () => {
  const c = vault.get().contact;
  const services = content.helplines?.services || [];
  view.innerHTML = `
    ${back('more')}
    <h1>${T('help.title')}</h1>
    ${notice(t('help.now'), 'urgent-note')}
    ${c?.phone
      ? `<button type="button" class="btn danger wide" id="sosBtn">${icon('alert', 18)} ${T('help.sos', { name: c.name || c.phone })}</button>`
      : `<button type="button" class="btn wide" data-go="settings">${icon('plus', 18)} ${T('help.sosSetup')}</button>`}
    <div id="sosMsg"></div>
    <button type="button" class="btn primary wide" data-go="newcase">${icon('support', 18)} ${T('urgent.chat')}</button>
    <button type="button" class="btn wide" data-go="nearby">${icon('nearby', 18)} ${T('help.nearby')}</button>
    <ul class="services">
      ${services.map((s) => `
        <li class="card service">
          <div><strong>${esc(s.name)}</strong> ${s.free ? `<span class="badge">${T('help.free')}</span>` : ''}
          <p class="small">${esc(tx(s.what))}</p></div>
          <div class="phones">${(s.phones || []).map(phoneLink).join('')}</div>
          ${(s.phones || []).some((p) => !p.confirmed) ? `<p class="muted small">* ${T('help.unconfirmed')}</p>` : ''}
        </li>`).join('')}
    </ul>`;
  $('#sosBtn')?.addEventListener('click', sendSOS);
};

// One button per number. WhatsApp numbers open a chat; the rest dial.
function phoneLink(p) {
  const digits = p.n.replace(/[^\d+]/g, '');
  const intl = digits.startsWith('+') ? digits.slice(1) : digits.replace(/^0/, '263');
  const href = p.kind === 'whatsapp' ? `https://wa.me/${intl}` : `tel:${digits}`;
  const net = T(`help.net.${p.net}`);
  return `<a class="btn ${p.confirmed ? 'primary' : ''} phone-btn" href="${esc(href)}" ${p.kind === 'whatsapp' ? 'target="_blank" rel="noopener"' : ''}>
    ${icon('phone', 16)} <span><b>${esc(p.n.replace(/^[+]263 ?/, '0'))}</b><small>${esc(net)}${p.confirmed ? '' : ' *'}</small></span></a>`;
}

function sendSOS() {
  const c = vault.get().contact;
  if (!c?.phone) return;
  const msgBox = $('#sosMsg');
  msgBox.innerHTML = spinner(t('sos.locating'));
  const send = (pos) => {
    let msg = t('sos.message');
    if (pos) msg += ` ${t('sos.location')} https://maps.google.com/?q=${pos.coords.latitude.toFixed(5)},${pos.coords.longitude.toFixed(5)}`;
    msgBox.innerHTML = '';
    keepOpen = true;
    window.location.href = `sms:${c.phone.replace(/\s+/g, '')}?body=${encodeURIComponent(msg)}`;
    setTimeout(() => { keepOpen = false; }, 3000);
  };
  if (!navigator.geolocation) return send(null);
  navigator.geolocation.getCurrentPosition(send, () => send(null), { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 });
}

// ---------- nearby (Bluetooth, no network) ----------
const meshAlias = () => ident()?.alias || `${t('nearby.friend')} ${(parseInt(String(ident()?.key || '0').slice(0, 6), 16) % 900) + 100}`;

function meshMsg(m) {
  const where = m.lat != null
    ? `<p class="small"><a href="https://maps.google.com/?q=${m.lat.toFixed(5)},${m.lng.toFixed(5)}" target="_blank" rel="noopener">${T('nearby.location')}: ${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}</a></p>`
    : '';
  return `<div class="mesh-msg ${m.type === 'sos' ? 'sos' : ''}">
      <div class="post-head">${avatar(m.alias, 'small')}
        <div class="post-meta"><strong>${esc(m.alias)}${m.mine ? ` <span class="you">${T('feed.you')}</span>` : ''}</strong>
        <span class="muted small">${m.type === 'sos' ? '<b class="sos-tag">SOS</b> · ' : ''}${esc(ago(m.ts))}</span></div>
      </div>
      <p class="post-body">${esc(m.body)}</p>${where}
    </div>`;
}

function paintNearby() {
  if (!$('#meshState')) return;
  const { running, peers } = mesh.state();
  $('#meshDot').className = `dot ${running ? (peers ? 'on' : 'wait') : ''}`;
  $('#meshState').textContent = !running ? t('nearby.statusOff') : peers ? t('nearby.statusPeers', { n: peers }) : t('nearby.statusSearching');
  $('#meshToggle').textContent = running ? t('nearby.turnOff') : t('nearby.turnOn');
  $('#meshToggle').className = `btn ${running ? '' : 'primary'}`;
  $('#meshList').innerHTML = mesh.chat().length ? mesh.chat().map(meshMsg).join('') : `<div class="empty">${T('nearby.empty')}</div>`;
}

function showMeshAlert(m) {
  if (appEl.hidden || $('#meshList')) return;
  $('#meshAlert')?.remove();
  appEl.insertAdjacentHTML('afterbegin', `
    <div id="meshAlert" class="mesh-alert" role="alert">${icon('alert', 20)}
      <span>${T('nearby.sosFrom', { name: m.alias })}</span>
      <button type="button" class="btn" id="meshAlertOpen">${T('nearby.open')}</button>
    </div>`);
  $('#meshAlertOpen').addEventListener('click', () => { $('#meshAlert')?.remove(); go('nearby'); });
}

let missedSos = null;
let saveTimer = null;
function saveMesh() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (vault.isOpen()) vault.update((v) => { v.mesh = mesh.snapshot(); }); }, 800);
}
mesh.on((type, data) => {
  if (type === 'message' && data.type === 'sos' && !data.mine) {
    if (appEl.hidden) missedSos = data;
    else showMeshAlert(data);
  }
  if (type === 'state' || type === 'dm') paintNearbyFeed();
  if ((type === 'hear' || (type === 'message' && data.type === 'post')) && $('#feed')) renderFeed();
  if (type === 'hear' || type === 'dm' || type === 'people' || (type === 'message' && data.type === 'post')) saveMesh();
  if (type === 'dm' && $('#dmThread')?.dataset.addr === data) paintDm(data);
  // A new private message while she is not looking: a plain notification that says nothing about My Space.
  if (type === 'dm' && mesh.unreadCount() > 0 && (document.hidden || appEl.hidden)) mesh.notify(t('dm.notify', { n: mesh.unreadCount() }));
  if ((type === 'dm' || type === 'people' || type === 'state') && $('#dmList')) paintDms();
  if (type === 'error' && $('#meshErr')) $('#meshErr').innerHTML = notice(meshError(data), 'warn');
  paintNearby();
});

let lastMeshError = null;
// Same as meshError, plus a one-tap button when the fix is in the phone's Settings.
function meshErrorHtml(err) {
  const msg = String(err?.message || err || '');
  const settings = /permission_(approximate|blocked)/.test(msg);
  return notice(meshError(err), 'warn') + (settings ? `<button type="button" class="btn primary" data-open-settings>${T('nearby.openSettings')}</button>` : '');
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-open-settings]')) { keepOpen = true; mesh.openSettings(); setTimeout(() => { keepOpen = false; }, 1500); }
  const share = e.target.closest('[data-share-app]');
  if (share) {
    keepOpen = true;
    mesh.shareApp().catch(() => {}).finally(() => setTimeout(() => { keepOpen = false; }, 1500));
  }
});

function meshError(err) {
  const msg = String(err?.message || err || '');
  if (/permission_approximate/.test(msg)) return t('nearby.precise');
  if (/permission_blocked/.test(msg)) return t('nearby.blocked');
  if (/permission|nearby_error_803[0-9]/i.test(msg)) return t('nearby.denied');
  if (/bluetooth_off/.test(msg)) return t('nearby.btOff');
  if (/location_off/.test(msg)) return t('nearby.locOff');
  if (/8007/.test(msg)) return t('nearby.radio');
  return t('nearby.error', { msg });
}

async function startMesh() {
  if (mesh.state().running) return true;
  keepOpen = true; // the permission pop-up must not lock the app
  try {
    await mesh.start({ alert: t('nearby.notify'), alias: meshAlias() });
    lastMeshError = null;
    return true;
  } catch (err) {
    lastMeshError = err;
    if ($('#meshErr')) $('#meshErr').innerHTML = meshErrorHtml(err);
    paintNearbyFeed();
    if ($('#dmList')) paintDms();
    return false;
  } finally {
    setTimeout(() => { keepOpen = false; }, 1000);
  }
}

function currentPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    keepOpen = true;
    const done = (p) => { setTimeout(() => { keepOpen = false; }, 1000); resolve(p); };
    navigator.geolocation.getCurrentPosition(done, () => {
      navigator.geolocation.getCurrentPosition(done, () => done(null), { enableHighAccuracy: false, timeout: 6000, maximumAge: 600000 });
    }, { enableHighAccuracy: true, timeout: 7000, maximumAge: 120000 });
  });
}

screens.nearby = () => {
  if (!mesh.supported()) {
    view.innerHTML = `${back('more')}<h1>${T('nearby.title')}</h1><p class="lead">${T('nearby.intro')}</p>${notice(t('nearby.appOnly'), 'info')}`;
    return;
  }
  view.innerHTML = `
    ${back('more')}
    <h1>${T('nearby.title')}</h1>
    <p class="muted">${T('nearby.intro')}</p>
    <div class="card mesh-status">
      <span class="dot" id="meshDot" aria-hidden="true"></span>
      <span id="meshState" class="mesh-state" aria-live="polite"></span>
      <button type="button" class="btn" id="meshToggle"></button>
    </div>
    <div id="meshErr"></div>
    <label class="check"><input type="checkbox" id="meshStay" ${vault.get()?.settings?.meshStay !== false ? 'checked' : ''}> <span>${T('nearby.stay')}<small class="muted">${T('nearby.stayHint')}</small></span></label>
    <div class="card sos-card">
      <button type="button" class="btn danger wide" id="meshSos">${icon('alert', 18)} ${T('nearby.sos')}</button>
      <p class="muted small">${T('nearby.sosHint')}</p>
      <div id="sosNote"></div>
    </div>
    <h2>${T('nearby.chat')}</h2>
    <p class="hint">${icon('lock', 14)} ${T('nearby.anon', { name: meshAlias() })}</p>
    <div id="meshList" class="mesh-list" aria-live="polite"></div>
    <form id="meshForm" class="chat-form">
      <textarea id="meshText" rows="1" maxlength="500" placeholder="${T('nearby.placeholder')}"></textarea>
      <button class="btn primary" type="submit" aria-label="${T('talk.send')}">${icon('send', 18)}</button>
    </form>
    ${shareCard()}`;
  paintNearby();

  $('#meshStay').addEventListener('change', async (e) => {
    const on = e.target.checked;
    await vault.update((v) => { v.settings.meshStay = on; });
  });

  $('#meshToggle').addEventListener('click', async () => {
    $('#meshErr').innerHTML = '';
    const off = mesh.state().running;
    await vault.update((v) => { v.settings.meshOff = off; });
    if (off) await mesh.stop();
    else await startMesh();
    paintNearby();
  });

  $('#meshSos').addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    $('#meshErr').innerHTML = '';
    $('#sosNote').innerHTML = spinner(t('sos.locating'));
    try {
      if (!(await startMesh())) { $('#sosNote').innerHTML = ''; return; }
      const pos = await currentPosition();
      await mesh.send({
        type: 'sos', alias: meshAlias(), body: t('nearby.sosBody'),
        lat: pos ? Number(pos.coords.latitude.toFixed(5)) : null, lng: pos ? Number(pos.coords.longitude.toFixed(5)) : null,
      });
      const live = mesh.state().peers > 0;
      if ($('#sosNote')) $('#sosNote').innerHTML = notice(live ? t('nearby.sosSent') : t('nearby.sosQueued'), live ? 'ok' : 'info');
    } catch (err) {
      if ($('#sosNote')) $('#sosNote').innerHTML = notice(meshError(err), 'warn');
    } finally {
      busy = false;
    }
  });

  $('#meshText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#meshForm').requestSubmit(); }
  });
  $('#meshForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#meshText');
    const text = input.value.trim();
    if (!text) return;
    if (!(await startMesh())) return;
    input.value = '';
    try { await mesh.send({ type: 'msg', alias: meshAlias(), body: text }); } catch (err) {
      $('#meshErr').innerHTML = meshErrorHtml(err);
    }
  });
};

// ---------- private chats over Bluetooth ----------
function paintDms() {
  const list = $('#dmList');
  if (!list) return;
  const convos = mesh.conversations();
  const known = new Set(convos.map((c) => c.addr));
  const near = mesh.nearbyPeople().filter((p) => !known.has(p.addr));
  const { running, peers } = mesh.state();
  list.innerHTML = `
    <div class="bt-bar">${icon('nearby', 16)} <span class="dot ${running ? (peers ? 'on' : 'wait') : ''}"></span>
      ${running ? (peers ? T('nearby.statusPeers', { n: peers }) : T('nearby.statusSearching')) : T('nearby.statusOff')}</div>
    ${!running && lastMeshError ? meshErrorHtml(lastMeshError) : ''}
    <button type="button" class="row" data-go="sisi">
      ${avatar('Sisi')}
      <span class="menu-text"><strong>Sisi</strong><span class="muted small">${T('support.sisiSub')}</span></span>
    </button>
    ${convos.length ? convos.map((c) => `
      <button type="button" class="row" data-go="dm" data-arg="${esc(c.addr)}">
        ${avatar(c.alias)}
        <span class="menu-text"><strong>${esc(c.alias)}</strong><span class="muted small">${c.last.mine ? `${T('feed.you')}: ` : ''}${esc(c.last.body.slice(0, 60))}</span></span>
        ${c.unread ? `<span class="badge-dot">${c.unread}</span>` : `<span class="muted small">${esc(ago(new Date(c.last.ts).toISOString()))}</span>`}
      </button>`).join('') : ''}
    <h2>${T('dm.people')}</h2>
    ${near.length ? near.map((p) => `
      <button type="button" class="row" data-go="dm" data-arg="${esc(p.addr)}">
        ${avatar(p.alias)}
        <span class="menu-text"><strong>${esc(p.alias)}</strong><span class="muted small">${esc(ago(new Date(p.ts).toISOString()))}</span></span>
        <span class="btn small-btn">${T('dm.message')}</span>
      </button>`).join('') : `<p class="muted small">${T('dm.none')}</p>`}
    ${shareCard()}`;
}

const shareCard = () => `
  <div class="card share-card">
    <strong>${T('share.title')}</strong>
    <p class="muted small">${T('share.hint')}</p>
    <button type="button" class="btn wide" data-share-app>${icon('send', 18)} ${T('share.button')}</button>
  </div>`;

screens.dms = () => {
  if (!mesh.supported()) {
    view.innerHTML = `${back('community')}<h1>${T('dm.title')}</h1>${notice(t('nearby.appOnly'), 'info')}`;
    return;
  }
  view.innerHTML = `
    ${back('community')}
    <h1>${T('dm.title')}</h1>
    <p class="muted">${T('dm.intro')}</p>
    <div id="dmList" class="list"></div>`;
  paintDms();
  if (!mesh.state().running && vault.get().settings?.meshOff !== true) startMesh();
};

function dmBubble(m) {
  const status = m.mine ? ` · ${m.delivered ? T('dm.delivered') : T('dm.onItsWay')}` : '';
  return `<div class="bubble ${m.mine ? 'me' : 'them'}"><p>${esc(m.body)}</p><span class="muted small">${esc(ago(new Date(m.ts).toISOString()))}${status}</span></div>`;
}

function paintDm(addr) {
  const box = $('#dmThread');
  if (!box) return;
  const c = mesh.conversation(addr);
  box.innerHTML = c?.msgs.length ? c.msgs.map(dmBubble).join('') : `<div class="empty">${T('dm.start', { name: c?.alias || '' })}</div>`;
  box.scrollTop = box.scrollHeight;
  window.scrollTo(0, document.body.scrollHeight);
  mesh.markRead(addr);
}

screens.dm = (addr) => {
  const c = mesh.conversation(addr);
  if (!c) { go('dms'); return; }
  view.innerHTML = `
    ${back('dms')}
    <div class="dm-head">${avatar(c.alias)}<h1>${esc(c.alias)}</h1></div>
    <p class="hint">${icon('lock', 14)} ${T('dm.lock', { name: c.alias })}</p>
    <div id="dmThread" class="thread" data-addr="${esc(addr)}"></div>
    <div id="dmErr"></div>
    <form id="dmForm" class="chat-form">
      <textarea id="dmText" rows="1" maxlength="1000" placeholder="${T('dm.placeholder')}"></textarea>
      <button class="btn primary" type="submit" aria-label="${T('talk.send')}">${icon('send', 18)}</button>
    </form>`;
  paintDm(addr);
  $('#dmText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#dmForm').requestSubmit(); }
  });
  $('#dmForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = $('#dmText').value.trim();
    if (!text) return;
    $('#dmErr').innerHTML = '';
    if (!mesh.state().running) await startMesh();
    try {
      await mesh.sendDm(addr, text, meshAlias());
      $('#dmText').value = '';
      paintDm(addr);
    } catch (err) {
      $('#dmErr').innerHTML = meshErrorHtml(err);
    }
  });
};

// ---------- learn ----------
screens.learn = () => {
  const topics = content.rights?.topics || [];
  view.innerHTML = `
    ${back('more')}
    <h1>${T('learn.title')}</h1>
    <p class="muted">${T('learn.intro')}</p>
    ${topics.map((tp) => `<details class="card lesson"><summary>${esc(tx(tp.title))}</summary><p>${esc(tx(tp.body))}</p></details>`).join('')}
    <button type="button" class="btn" data-go="sisi">${icon('sisi', 18)} ${T('learn.ask')}</button>`;
};

// ---------- settings ----------
screens.settings = () => {
  const d = vault.get();
  view.innerHTML = `
    ${back('more')}
    <h1>${T('settings.title')}</h1>

    <form id="langForm" class="card">
      <label class="field">${T('settings.language')}
        <select name="lang">
          <option value="en" ${lang === 'en' ? 'selected' : ''}>English</option>
          <option value="sn" ${lang === 'sn' ? 'selected' : ''}>chiShona</option>
          <option value="nd" ${lang === 'nd' ? 'selected' : ''}>isiNdebele</option>
        </select></label>
    </form>

    <div class="card">
      <h2>${T('settings.identity')}</h2>
      <p>${avatar(d.identity?.alias || '··', 'small')} <strong>${esc(d.identity?.alias || '')}</strong></p>
      <p class="muted small">${T('settings.identityHint')}</p>
      <div id="idBox"><button type="button" class="btn" id="newId">${T('settings.newIdentity')}</button></div>
    </div>

    <form id="contactForm" class="card">
      <h2>${T('settings.contact')}</h2>
      <label class="field">${T('settings.contactName')}<input name="name" maxlength="60" autocomplete="off" value="${esc(d.contact?.name || '')}"></label>
      <label class="field">${T('settings.contactPhone')}<input name="phone" type="tel" maxlength="20" autocomplete="off" value="${esc(d.contact?.phone || '')}"></label>
      <button class="btn primary" type="submit">${T('settings.save')}</button>
      <div class="msg-slot"></div>
    </form>

    <form id="codeForm" class="card">
      <h2>${T('settings.code')}</h2>
      <p class="muted small">${T('settings.codeHint')}</p>
      <label class="field">${T('settings.newCode')}<input name="a" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off" required></label>
      <label class="field">${T('settings.repeatCode')}<input name="b" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="off" required></label>
      <button class="btn primary" type="submit">${T('settings.save')}</button>
      <div class="msg-slot"></div>
    </form>

    <p class="muted small">${T('settings.exitTip')}</p>

    <div class="card" id="wipeBox"><button type="button" class="btn danger" id="wipe">${T('settings.wipe')}</button></div>`;

  $('#langForm select').addEventListener('change', async (e) => {
    lang = e.target.value;
    await vault.update((v) => { v.settings.lang = lang; });
    document.documentElement.lang = lang;
    $('#exitBtn').textContent = t('exit');
    renderTabs();
    screens.settings();
  });

  $('#newId').addEventListener('click', () => {
    $('#idBox').innerHTML = `<p class="small">${T('settings.newIdentityConfirm')}</p>
      <button type="button" class="btn primary" id="idYes">${T('settings.newIdentity')}</button>
      <button type="button" class="btn" id="idNo">${T('settings.cancel')}</button>`;
    $('#idYes').addEventListener('click', async () => {
      await vault.update((v) => { v.identity = { key: randomKey(), alias: '' }; });
      const me = await community({ action: 'me' }).catch(() => null);
      if (me?.alias) await vault.update((v) => { v.identity.alias = me.alias; });
      screens.settings();
    });
    $('#idNo').addEventListener('click', screens.settings);
  });

  $('#contactForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const phone = String(fd.get('phone')).trim();
    const name = String(fd.get('name')).trim();
    await vault.update((v) => { v.contact = phone ? { name, phone } : null; });
    $('.msg-slot', e.target).innerHTML = notice(t('settings.saved'), 'ok');
  });

  $('#codeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const a = String(fd.get('a'));
    const b = String(fd.get('b'));
    const slot = $('.msg-slot', e.target);
    if (a !== b || !/^\d{4,8}$/.test(a)) { slot.innerHTML = notice(t('settings.codeMismatch'), 'warn'); return; }
    await vault.changeCode(a);
    e.target.reset();
    slot.innerHTML = notice(t('settings.codeChanged'), 'ok');
  });

  $('#wipe').addEventListener('click', () => {
    $('#wipeBox').innerHTML = `<p>${T('settings.wipeConfirm')}</p>
      <button type="button" class="btn danger" id="wipeYes">${T('settings.wipeYes')}</button>
      <button type="button" class="btn" id="wipeNo">${T('settings.cancel')}</button>`;
    $('#wipeYes').addEventListener('click', () => { vault.wipe(); quickExit(); });
    $('#wipeNo').addEventListener('click', screens.settings);
  });
};

// ---------- voice typing ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognizer = null;
const dictationSupported = () => Boolean(SR);

function toggleDictation(box, btn) {
  if (recognizer) { stopDictation(); return; }
  recognizer = new SR();
  recognizer.lang = lang === 'sn' ? 'sn-ZW' : 'en-ZW';
  recognizer.continuous = true;
  recognizer.interimResults = false;
  recognizer.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) box.value += (box.value && !box.value.endsWith(' ') ? ' ' : '') + e.results[i][0].transcript.trim();
    }
  };
  recognizer.onerror = (e) => { if (e.error === 'language-not-supported' && recognizer) recognizer.lang = 'en-ZW'; };
  recognizer.onend = () => {
    recognizer = null;
    if (btn.isConnected) btn.querySelector('span').textContent = t('entry.speak');
  };
  try {
    recognizer.start();
    btn.querySelector('span').textContent = t('entry.stop');
  } catch {
    recognizer = null;
  }
}

function stopDictation() {
  if (recognizer) { try { recognizer.stop(); } catch { /* already stopped */ } recognizer = null; }
}

// ---------- start ----------
loadContent();
if ('serviceWorker' in navigator && location.protocol === 'https:' && !mesh.isNative()) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
