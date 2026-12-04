// Private support conversations between a girl (anonymous) and trained responders.
import { handler, str, bad, AppError } from './_lib.mjs';
import { store } from './_store.mjs';
import { identify, newId, now } from './_identity.mjs';

export const ORGS = ['childline', 'musasa', 'vfu', 'counsellor'];

const caseOut = (c) => ({ id: c.id, org: c.org, status: c.status, created_at: c.created_at, last_at: c.last_at, last_from: c.last_from, unread: c.unread_user || 0 });
const msgOut = (m) => ({ id: m.id, from: m.sender, body: m.body, created_at: m.created_at });

async function ownCase(hash, id) {
  const c = await store.get('cases', str(id, 60));
  if (!c || c.author !== hash) throw new AppError('not_found', 404);
  return c;
}

const actions = {
  async list(body) {
    const { hash } = identify(body.key);
    const rows = await store.list('cases', { where: { author: hash }, order: 'last_at.desc', limit: 30 });
    return { cases: rows.map(caseOut) };
  },

  async open(body) {
    const { hash, alias } = identify(body.key);
    const org = ORGS.includes(body.org) ? body.org : 'counsellor';
    const text = str(body.body, 2000);
    if (text.length < 2) throw bad();
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    if ((await store.count('cases', { where: { author: hash }, since })) >= 5) throw new AppError('too_many', 429);
    const t = now();
    const c = { id: newId(), author: hash, alias, org, status: 'open', created_at: t, last_at: t, last_from: 'user', unread_user: 0, unread_responder: 1 };
    await store.insert('cases', c);
    await store.insert('messages', { id: newId(), case_id: c.id, sender: 'user', body: text, created_at: t });
    return { case: caseOut(c) };
  },

  async get(body) {
    const { hash } = identify(body.key);
    const c = await ownCase(hash, body.id);
    const msgs = await store.list('messages', { where: { case_id: c.id }, order: 'created_at.asc', limit: 500 });
    if (c.unread_user) await store.update('cases', c.id, { unread_user: 0 });
    return { case: caseOut({ ...c, unread_user: 0 }), messages: msgs.map(msgOut) };
  },

  async send(body) {
    const { hash } = identify(body.key);
    const c = await ownCase(hash, body.id);
    const text = str(body.body, 2000);
    if (!text) throw bad();
    const t = now();
    const m = { id: newId(), case_id: c.id, sender: 'user', body: text, created_at: t };
    await store.insert('messages', m);
    await store.update('cases', c.id, { last_at: t, last_from: 'user', status: 'open', unread_responder: (c.unread_responder || 0) + 1 });
    return { message: msgOut(m) };
  },
};

export default handler(async (body) => {
  const fn = actions[body.action];
  if (!fn) throw bad();
  return fn(body);
});
