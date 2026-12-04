// Responder dashboard API: trained responders answer support chats and check held posts.
// Protected by RESPONDER_KEY. Responders never see who a girl is, only her random name.
import crypto from 'node:crypto';
import { handler, str, bad, AppError } from './_lib.mjs';
import { store } from './_store.mjs';
import { newId, now } from './_identity.mjs';

function checkKey(key) {
  const real = process.env.RESPONDER_KEY || '';
  if (!real) throw new AppError('responder_not_configured', 503);
  const a = Buffer.from(String(key || ''));
  const b = Buffer.from(real);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new AppError('unauthorised', 401);
}

const actions = {
  async cases() {
    const rows = await store.list('cases', { order: 'last_at.desc', limit: 100 });
    return { cases: rows.map((c) => ({ id: c.id, alias: c.alias, org: c.org, status: c.status, created_at: c.created_at, last_at: c.last_at, last_from: c.last_from, unread: c.unread_responder || 0 })) };
  },

  async case(body) {
    const c = await store.get('cases', str(body.id, 60));
    if (!c) throw new AppError('not_found', 404);
    const msgs = await store.list('messages', { where: { case_id: c.id }, order: 'created_at.asc', limit: 500 });
    if (c.unread_responder) await store.update('cases', c.id, { unread_responder: 0 });
    return {
      case: { id: c.id, alias: c.alias, org: c.org, status: c.status, created_at: c.created_at },
      messages: msgs.map((m) => ({ id: m.id, from: m.sender, body: m.body, created_at: m.created_at })),
    };
  },

  async reply(body) {
    const c = await store.get('cases', str(body.id, 60));
    if (!c) throw new AppError('not_found', 404);
    const text = str(body.body, 2000);
    if (!text) throw bad();
    const t = now();
    await store.insert('messages', { id: newId(), case_id: c.id, sender: 'responder', body: text, created_at: t });
    await store.update('cases', c.id, { last_at: t, last_from: 'responder', unread_user: (c.unread_user || 0) + 1 });
    return { ok: true };
  },

  async close(body) {
    const c = await store.get('cases', str(body.id, 60));
    if (!c) throw new AppError('not_found', 404);
    await store.update('cases', c.id, { status: c.status === 'closed' ? 'open' : 'closed' });
    return { ok: true };
  },

  async queue() {
    const posts = await store.list('posts', { where: { status: 'pending' }, limit: 100 });
    const replies = await store.list('replies', { where: { status: 'pending' }, limit: 100 });
    const urgent = await store.list('posts', { where: { status: 'visible', danger: 'urgent' }, limit: 30 });
    const shape = (type) => (x) => ({ type, id: x.id, alias: x.alias, body: x.body, danger: x.danger, reports: x.report_count || 0, created_at: x.created_at });
    return { pending: [...posts.map(shape('post')), ...replies.map(shape('reply'))], urgent: urgent.map(shape('post')) };
  },

  async decide(body) {
    const table = body.type === 'reply' ? 'replies' : 'posts';
    const item = await store.get(table, str(body.id, 60));
    if (!item) throw new AppError('not_found', 404);
    const approve = body.decision === 'approve';
    await store.update(table, item.id, { status: approve ? 'visible' : 'hidden', report_count: 0 });
    if (table === 'replies' && approve && item.status !== 'visible') {
      const post = await store.get('posts', item.post_id);
      if (post) await store.update('posts', post.id, { reply_count: (post.reply_count || 0) + 1 });
    }
    return { ok: true };
  },
};

export default handler(async (body) => {
  checkKey(body.responder_key);
  const fn = actions[body.action];
  if (!fn) throw bad();
  return fn(body);
});
