// Responder dashboard: answer support conversations and review held posts.
// The key is kept only for this browser tab (sessionStorage).
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (alias) => String(alias || '?').split(' ').slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const ORGS = { childline: 'Childline Zimbabwe', musasa: 'Musasa', vfu: 'Police Victim Friendly Unit', counsellor: 'Counsellor' };

let key = sessionStorage.getItem('responder.key') || '';
let currentCase = null;
let poll = null;

function when(iso) {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

async function call(action, extra = {}) {
  const res = await fetch('/api/responder', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, responder_key: key, ...extra }),
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401) { signOut('That key is not correct.'); throw new Error('unauthorised'); }
  if (!res.ok) throw new Error(data.error || 'server_error');
  return data;
}

function signOut(msg) {
  key = '';
  sessionStorage.removeItem('responder.key');
  clearInterval(poll);
  $('#dash').hidden = true;
  $('#signOut').hidden = true;
  $('#login').hidden = false;
  $('#loginErr').hidden = !msg;
  $('#loginErr').textContent = msg || '';
}

async function start() {
  try {
    await loadCases();
  } catch (e) {
    if (e.message === 'responder_not_configured') signOut('RESPONDER_KEY is not set on the server.');
    return;
  }
  $('#login').hidden = true;
  $('#dash').hidden = false;
  $('#signOut').hidden = false;
  loadQueue().catch(() => {});
  clearInterval(poll);
  poll = setInterval(() => {
    loadCases().catch(() => {});
    loadQueue().catch(() => {});
    if (currentCase) openCase(currentCase, true).catch(() => {});
  }, 8000);
}

// ---------- conversations ----------
async function loadCases() {
  const { cases } = await call('cases');
  const unread = cases.filter((c) => c.unread && c.status !== 'closed').length;
  $('#casesBadge').textContent = unread ? `(${unread})` : '';
  $('#caseList').innerHTML = cases.length ? cases.map((c) => `
    <button class="case-item ${c.id === currentCase ? 'on' : ''} ${c.status === 'closed' ? 'closed' : ''}" data-id="${esc(c.id)}" type="button">
      <span class="avatar small">${esc(initials(c.alias))}</span>
      <span class="meta">
        <strong>${esc(c.alias)}</strong>
        <span class="muted small">${esc(ORGS[c.org] || c.org)} · ${esc(when(c.last_at))}${c.status === 'closed' ? ' · Closed' : ''}</span>
      </span>
      ${c.unread ? `<span class="badge-dot">${c.unread}</span>` : ''}
    </button>`).join('') : '<p class="empty">No conversations yet.</p>';
}

async function openCase(id, quiet = false) {
  currentCase = id;
  const { case: c, messages } = await call('case', { id });
  const view = $('#caseView');
  const draft = view.querySelector('textarea')?.value || '';
  const list = view.querySelector('.msgs');
  const atBottom = !list || list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  view.innerHTML = `
    <div class="case-head">
      <div class="who"><span class="avatar small">${esc(initials(c.alias))}</span>
        <div><strong>${esc(c.alias)}</strong><br><span class="muted small">${esc(ORGS[c.org] || c.org)} · started ${esc(when(c.created_at))}</span></div>
      </div>
      <button class="btn" id="toggleClose" type="button">${c.status === 'closed' ? 'Reopen' : 'Close'}</button>
    </div>
    <div class="msgs">${messages.map((m) => `
      <div class="msg ${m.from === 'responder' ? 'responder' : 'user'}">${esc(m.body)}<span class="msg-time">${esc(when(m.created_at))}</span></div>`).join('')}
    </div>
    <form class="chat-form" id="replyForm">
      <textarea rows="2" maxlength="2000" placeholder="Write a reply" required></textarea>
      <button class="btn primary" type="submit">Send</button>
    </form>`;
  view.querySelector('textarea').value = draft;
  const msgs = view.querySelector('.msgs');
  if (atBottom || !quiet) msgs.scrollTop = msgs.scrollHeight;
  if (!quiet) { view.querySelector('textarea').focus(); loadCases().catch(() => {}); }
  document.querySelectorAll('.case-item').forEach((b) => b.classList.toggle('on', b.dataset.id === id));
}

$('#caseList').addEventListener('click', (e) => {
  const b = e.target.closest('.case-item');
  if (b) openCase(b.dataset.id).catch(() => {});
});

$('#caseView').addEventListener('submit', async (e) => {
  e.preventDefault();
  const ta = e.target.querySelector('textarea');
  const text = ta.value.trim();
  if (!text || !currentCase) return;
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  try {
    await call('reply', { id: currentCase, body: text });
    ta.value = '';
    await openCase(currentCase);
  } catch { /* shown on next poll */ } finally { btn.disabled = false; }
});

$('#caseView').addEventListener('click', async (e) => {
  if (e.target.id !== 'toggleClose' || !currentCase) return;
  await call('close', { id: currentCase });
  await openCase(currentCase, true);
  await loadCases();
});

$('#caseView').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && e.target.tagName === 'TEXTAREA') {
    e.preventDefault();
    e.target.form.requestSubmit();
  }
});

// ---------- moderation ----------
const dangerTag = (d) => (d && d !== 'none' ? `<span class="danger-tag ${esc(d)}">${d === 'urgent' ? 'Urgent' : 'Concern'}</span>` : '');

function modItem(x, buttons) {
  return `
    <article class="post mod-item">
      <div class="post-head"><span class="avatar small">${esc(initials(x.alias))}</span>
        <div class="post-meta"><strong>${esc(x.alias)}${dangerTag(x.danger)}</strong>
          <span class="muted small">${x.type === 'reply' ? 'Reply' : 'Post'} · ${esc(when(x.created_at))}${x.reports ? ` · ${x.reports} reports` : ''}</span></div>
      </div>
      <p class="post-body">${esc(x.body)}</p>
      <div class="row-actions">${buttons.map(([d, label, cls]) => `<button class="btn ${cls}" data-type="${x.type}" data-id="${esc(x.id)}" data-decision="${d}" type="button">${label}</button>`).join('')}</div>
    </article>`;
}

async function loadQueue() {
  const { pending, urgent } = await call('queue');
  $('#queueBadge').textContent = pending.length ? `(${pending.length})` : '';
  $('#pendingList').innerHTML = pending.length
    ? pending.map((x) => modItem(x, [['approve', 'Approve', 'primary'], ['hide', 'Hide', '']])).join('')
    : '<p class="empty">Nothing waiting.</p>';
  $('#urgentList').innerHTML = urgent.length
    ? urgent.map((x) => modItem(x, [['hide', 'Hide', '']])).join('')
    : '<p class="empty">No urgent posts.</p>';
}

$('#pane-queue').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-decision]');
  if (!b) return;
  b.disabled = true;
  try { await call('decide', { type: b.dataset.type, id: b.dataset.id, decision: b.dataset.decision }); } catch { /* ignore */ }
  await loadQueue();
});

// ---------- frame ----------
document.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('on', x === b));
  $('#pane-cases').hidden = b.dataset.pane !== 'cases';
  $('#pane-queue').hidden = b.dataset.pane !== 'queue';
}));

$('#login').addEventListener('submit', (e) => {
  e.preventDefault();
  key = $('#key').value;
  sessionStorage.setItem('responder.key', key);
  $('#key').value = '';
  start();
});

$('#signOut').addEventListener('click', () => signOut());

if (key) start();
