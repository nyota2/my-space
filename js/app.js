import * as vault from './vault.js';
import { Calculator } from './calculator.js';
import { api, friendlyError } from './api.js';

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

const calcEl = $('#calc');
const appEl = $('#app');
const view = $('#view');
const content = {};
let lang = 'en';
let busy = false;
let keepOpen = false;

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

// ---------- open, exit and lock ----------
const calc = new Calculator(calcEl, async (code) => {
  const ok = await vault.unlock(code);
  if (ok) openApp();
  return ok;
});

function openApp() {
  lang = vault.get().settings?.lang || 'en';
  document.documentElement.lang = lang === 'en' ? 'en' : lang;
  $('#homeBtn').textContent = 'My Space';
  $('#exitBtn').textContent = t('exit');
  calcEl.hidden = true;
  appEl.hidden = false;
  document.body.classList.add('in-app');
  document.querySelector('meta[name="theme-color"]').content = '#6b3fa0';
  go('home');
}

function quickExit() {
  stopDictation();
  vault.lock();
  busy = false;
  view.innerHTML = '';
  appEl.hidden = true;
  calcEl.hidden = false;
  document.body.classList.remove('in-app');
  document.querySelector('meta[name="theme-color"]').content = '#1c1c1e';
  calc.reset();
  window.scrollTo(0, 0);
}

$('#exitBtn').addEventListener('click', quickExit);
$('#homeBtn').addEventListener('click', () => go('home'));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !appEl.hidden) quickExit(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && !appEl.hidden && !keepOpen) quickExit(); });
window.addEventListener('beforeprint', () => { keepOpen = true; });
window.addEventListener('afterprint', () => { setTimeout(() => { keepOpen = false; }, 500); });

let lastShake = 0;
window.addEventListener('devicemotion', (e) => {
  if (appEl.hidden) return;
  const a = e.accelerationIncludingGravity;
  if (!a || a.x == null) return;
  const g = Math.hypot(a.x, a.y, a.z);
  if (g > 28) {
    const now = Date.now();
    if (now - lastShake < 900) quickExit();
    lastShake = now;
  }
});

// ---------- navigation ----------
const screens = { home, talk, check, journal, entry, record, order, help, learn, settings };

function go(name, arg) {
  if (!vault.isOpen()) return quickExit();
  stopDictation();
  (screens[name] || home)(arg);
  window.scrollTo(0, 0);
  view.focus({ preventScroll: true });
}

view.addEventListener('click', (e) => {
  const el = e.target.closest('[data-go]');
  if (el) { e.preventDefault(); go(el.dataset.go, el.dataset.arg); }
});

const back = (to = 'home') => `<button type="button" class="back" data-go="${to}">← ${T('back')}</button>`;
const spinner = (msg) => `<div class="loading" role="status"><span class="spin" aria-hidden="true"></span>${esc(msg)}</div>`;
const notice = (msg, kind = '') => `<div class="notice ${kind}" role="alert">${esc(msg)}</div>`;
const stillOpen = () => vault.isOpen() && !appEl.hidden;

// ---------- home ----------
function home() {
  const tiles = [['talk', '💬'], ['check', '🛡️'], ['journal', '📓'], ['order', '⚖️'], ['help', '📞'], ['learn', '📚']];
  view.innerHTML = `
    <h1 class="hello">${T('home.title')}</h1>
    <p class="muted">${T('home.subtitle')}</p>
    <div class="tiles">
      ${tiles.map(([k, icon]) => `
        <button type="button" class="tile tile-${k}" data-go="${k}">
          <span class="tile-icon" aria-hidden="true">${icon}</span>
          <span class="tile-title">${T(`home.${k}`)}</span>
          <span class="tile-sub">${T(`home.${k}.sub`)}</span>
        </button>`).join('')}
    </div>
    <button type="button" class="link" data-go="settings">⚙️ ${T('home.settings')}</button>`;
}

// ---------- talk to Sisi ----------
const SUGGEST_TO = { danger_check: 'check', journal: 'journal', order: 'order', help: 'help', learn: 'learn' };

function talk() {
  view.innerHTML = `
    ${back()}
    <h1>${T('talk.title')}</h1>
    <p class="muted small">${T('talk.privacy')}</p>
    <div id="msgs" class="msgs" aria-live="polite"></div>
    <div id="talkErr"></div>
    <form id="talkForm" class="composer">
      <textarea id="talkInput" rows="2" maxlength="1500" placeholder="${T('talk.placeholder')}" required></textarea>
      <button class="btn primary" type="submit">${T('talk.send')}</button>
    </form>
    <button type="button" class="link danger-link" id="clearChat">${T('talk.clear')}</button>`;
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
      const history = vault.get().chat.slice(-12).map(({ role, content: c }) => ({ role, content: c }));
      const res = await api('chat', { messages: history, lang });
      if (!stillOpen()) return;
      await vault.update((v) => v.chat.push({ role: 'assistant', content: res.reply, danger: res.danger, suggest: res.suggest }));
    } catch (err) {
      if (!stillOpen()) return;
      $('#talkErr').innerHTML = notice(friendlyError(err, t), 'warn');
    } finally {
      busy = false;
    }
    if (stillOpen()) renderMsgs();
  });

  $('#clearChat').addEventListener('click', async () => {
    await vault.update((v) => { v.chat = []; });
    renderMsgs();
  });
}

function renderMsgs(thinking = false) {
  const box = $('#msgs');
  if (!box) return;
  const chat = vault.get().chat;
  const hello = `<div class="msg assistant">${T('talk.hello')}</div>`;
  box.innerHTML = hello + chat.map((m) => {
    if (m.role === 'user') return `<div class="msg user">${esc(m.content)}</div>`;
    const urgent = m.danger === 'urgent' ? `<div class="urgent">${T('talk.urgent')} <a class="btn small danger" href="tel:116">116</a></div>` : '';
    const sug = (m.suggest || []).filter((s) => SUGGEST_TO[s])
      .map((s) => `<button type="button" class="chip" data-go="${SUGGEST_TO[s]}">${T(`suggest.${s}`)}</button>`).join('');
    return `<div class="msg assistant">${esc(m.content)}${urgent}${sug ? `<div class="chips">${sug}</div>` : ''}</div>`;
  }).join('') + (thinking ? `<div class="msg assistant typing">${T('talk.thinking')}</div>` : '');
  box.scrollTop = box.scrollHeight;
  box.lastElementChild?.scrollIntoView({ block: 'end', behavior: 'smooth' });
}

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

function check() {
  const qs = content['danger-questions']?.questions || [];
  view.innerHTML = `
    ${back()}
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
      <button class="btn primary big" type="submit">${T('check.submit')}</button>
    </form>`;

  $('#checkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const fd = new FormData(e.target);
    const answers = Object.fromEntries(qs.map((q) => [q.id, fd.get(q.id)]));
    const local = scoreLocal(qs, answers);
    view.innerHTML = `${back()}${spinner(t('check.loading'))}`;
    busy = true;
    let result;
    try {
      result = await api('assess', {
        lang,
        level: local,
        answers: qs.map((q) => ({ question: q.text.en, answer: answers[q.id] })),
      });
      if (RANK[result.level] < RANK[local]) result.level = local;
    } catch (err) {
      result = {
        level: local,
        summary: t('check.offline'),
        reasons: [],
        safety_plan: (content['danger-questions']?.fallbackPlan || []).map((s) => ({ title: tx(s.title), detail: tx(s.detail) })),
        go_now: local === 'high',
        offline: true,
      };
    } finally {
      busy = false;
    }
    if (!stillOpen()) return;
    await vault.update((v) => { v.assessments.push({ at: new Date().toISOString(), level: result.level }); v.assessments = v.assessments.slice(-20); });
    checkResult(result);
  });
}

function checkResult(r) {
  view.innerHTML = `
    ${back()}
    <div class="level level-${esc(r.level)}">${T(`level.${r.level}`)}</div>
    ${r.go_now ? `<div class="urgent big-urgent">${T('check.goNow')} <a class="btn danger" href="tel:116">116</a> <button type="button" class="btn" data-go="help">${T('home.help')}</button></div>` : ''}
    ${r.summary ? `<p class="lead">${esc(r.summary)}</p>` : ''}
    ${r.reasons?.length ? `<h2>${T('check.reasons')}</h2><ul>${r.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <h2>${T('check.plan')}</h2>
    <ol class="plan">${r.safety_plan.map((s) => `<li><strong>${esc(s.title)}</strong><span>${esc(s.detail)}</span></li>`).join('')}</ol>
    <div class="row-actions">
      <button type="button" class="btn primary" data-go="journal">${T('home.journal')}</button>
      <button type="button" class="btn" data-go="talk">${T('home.talk')}</button>
      <button type="button" class="btn" data-go="check">${T('check.again')}</button>
    </div>`;
}

// ---------- journal ----------
function journal() {
  const recs = [...vault.get().records].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  view.innerHTML = `
    ${back()}
    <h1>${T('journal.title')}</h1>
    <p class="muted">${T('journal.intro')}</p>
    <button type="button" class="btn primary big" data-go="entry">✍️ ${T('journal.new')}</button>
    <ul class="list">
      ${recs.length ? recs.map((r) => `
        <li><button type="button" class="row" data-go="record" data-arg="${esc(r.id)}">
          <strong>${esc(r.record?.title || t('journal.untitled'))}</strong>
          <span class="muted small">${esc(fmtDate(r.createdAt))}${r.record ? '' : ` · ${T('journal.notOrganised')}`}</span>
        </button></li>`).join('') : `<li class="muted">${T('journal.empty')}</li>`}
    </ul>`;
}

function entry() {
  view.innerHTML = `
    ${back('journal')}
    <h1>${T('entry.title')}</h1>
    <p class="muted">${T('entry.intro')}</p>
    <form id="entryForm">
      <textarea id="entryText" rows="9" maxlength="6000" placeholder="${T('entry.placeholder')}"></textarea>
      ${dictationSupported() ? `<button type="button" class="btn" id="mic">🎤 ${T('entry.speak')}</button>` : ''}
      <div id="entryMsg"></div>
      <button class="btn primary big" type="submit">${T('entry.organise')}</button>
      <button type="button" class="btn" id="saveRaw">${T('entry.saveRaw')}</button>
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
}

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
  if (stillOpen()) record(id, error);
}

const FIELDS = ['date', 'time', 'location', 'what_happened', 'injuries', 'threats', 'witnesses'];
const FIELD_LABEL = { what_happened: 'record.what' };

function record(id, error) {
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
      ${rec.missing_details?.length ? `<div class="card"><h2>${T('record.missing')}</h2><ul>${rec.missing_details.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="muted small">${T('record.missingHint')}</p></div>` : ''}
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
    $('#delNo').addEventListener('click', () => record(id));
  });
}

// ---------- protection order ----------
const RELATIONSHIPS = ['father', 'stepfather', 'mother', 'uncle', 'brother', 'cousin', 'boyfriend', 'husband', 'other_relative', 'other'];

function order() {
  const recs = vault.get().records.filter((r) => r.record);
  if (!recs.length) {
    view.innerHTML = `${back()}<h1>${T('order.title')}</h1><p class="muted">${T('order.intro')}</p>
      ${notice(t('order.needRecords'))}<button type="button" class="btn primary" data-go="journal">${T('home.journal')}</button>`;
    return;
  }
  view.innerHTML = `
    ${back()}
    <h1>${T('order.title')}</h1>
    <p class="muted">${T('order.intro')}</p>
    <form id="orderForm">
      <fieldset class="q"><legend>${T('order.pick')}</legend>
        ${recs.map((r) => `<label class="check"><input type="checkbox" name="rec" value="${esc(r.id)}" checked>
          <span>${esc(r.record.title)} <span class="muted small">(${esc(r.record.date)})</span></span></label>`).join('')}
      </fieldset>
      <label class="field">${T('order.yourName')} <span class="muted small">(${T('optional')})</span><input name="me" maxlength="100" autocomplete="off"></label>
      <label class="field">${T('order.relationship')}
        <select name="rel">${RELATIONSHIPS.map((k) => `<option value="${k}">${T(`rel.${k}`)}</option>`).join('')}</select></label>
      <label class="field">${T('order.theirName')} <span class="muted small">(${T('optional')})</span><input name="them" maxlength="100" autocomplete="off"></label>
      <label class="check"><input type="checkbox" name="lives"><span>${T('order.livesWithMe')}</span></label>
      <div id="orderMsg"></div>
      <button class="btn primary big" type="submit">${T('order.make')}</button>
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
    view.innerHTML = `${back()}${spinner(t('order.loading'))}`;
    busy = true;
    let doc = null;
    let error = null;
    try {
      doc = await api('order', body, 90000);
    } catch (err) {
      error = friendlyError(err, t);
    } finally {
      busy = false;
    }
    if (!stillOpen()) return;
    if (doc) return orderView(doc);
    order();
    $('#orderMsg').innerHTML = notice(error, 'warn');
  });
}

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
    <button type="button" class="btn primary big" id="printBtn">🖨️ ${T('order.print')}</button>`;
  $('#printBtn').addEventListener('click', () => { keepOpen = true; window.print(); });
}

// ---------- get help ----------
function help() {
  const c = vault.get().contact;
  const services = content.helplines?.services || [];
  view.innerHTML = `
    ${back()}
    <h1>${T('help.title')}</h1>
    ${notice(t('help.now'), 'urgent')}
    ${c?.phone
      ? `<button type="button" class="btn danger big" id="sosBtn">🆘 ${T('help.sos', { name: c.name || c.phone })}</button>`
      : `<button type="button" class="btn big" data-go="settings">➕ ${T('help.sosSetup')}</button>`}
    <div id="sosMsg"></div>
    <ul class="services">
      ${services.map((s) => `
        <li class="card service">
          <div><strong>${esc(s.name)}</strong> ${s.free ? `<span class="badge">${T('help.free')}</span>` : ''}
          <p class="small">${esc(tx(s.what))}</p></div>
          ${s.phone ? `<a class="btn primary" href="tel:${esc(s.phone.replace(/\s+/g, ''))}">📞 ${T('help.call')} ${esc(s.phone)}</a>` : `<span class="muted small">${T('help.verifying')}</span>`}
        </li>`).join('')}
    </ul>`;
  $('#sosBtn')?.addEventListener('click', sendSOS);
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
    window.location.href = `sms:${c.phone.replace(/\s+/g, '')}?body=${encodeURIComponent(msg)}`;
  };
  if (!navigator.geolocation) return send(null);
  navigator.geolocation.getCurrentPosition(send, () => send(null), { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 });
}

// ---------- learn ----------
function learn() {
  const topics = content.rights?.topics || [];
  view.innerHTML = `
    ${back()}
    <h1>${T('learn.title')}</h1>
    <p class="muted">${T('learn.intro')}</p>
    ${topics.map((tp) => `<details class="card lesson"><summary>${esc(tx(tp.title))}</summary><p>${esc(tx(tp.body))}</p></details>`).join('')}
    <button type="button" class="btn" data-go="talk">💬 ${T('home.talk')}</button>`;
}

// ---------- settings ----------
function settings() {
  const d = vault.get();
  view.innerHTML = `
    ${back()}
    <h1>${T('settings.title')}</h1>

    <form id="langForm" class="card">
      <label class="field">${T('settings.language')}
        <select name="lang">
          <option value="en" ${lang === 'en' ? 'selected' : ''}>English</option>
          <option value="sn" ${lang === 'sn' ? 'selected' : ''}>chiShona</option>
          <option value="nd" ${lang === 'nd' ? 'selected' : ''}>isiNdebele</option>
        </select></label>
    </form>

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
    settings();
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
    $('#wipeNo').addEventListener('click', settings);
  });
}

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
  recognizer.onerror = (e) => {
    if (e.error === 'language-not-supported' && recognizer) { recognizer.lang = 'en-ZW'; }
  };
  recognizer.onend = () => {
    recognizer = null;
    if (btn.isConnected) btn.textContent = `🎤 ${t('entry.speak')}`;
  };
  try {
    recognizer.start();
    btn.textContent = `⏹ ${t('entry.stop')}`;
  } catch {
    recognizer = null;
  }
}

function stopDictation() {
  if (recognizer) { try { recognizer.stop(); } catch { /* already stopped */ } recognizer = null; }
}

// ---------- start ----------
loadContent();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
