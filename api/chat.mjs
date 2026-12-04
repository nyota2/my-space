import { handler, chatJSON, moderate, str, pickLang, bad } from './_lib.mjs';
import { helperPrompt } from './_prompts.mjs';

const DANGER = ['none', 'concern', 'urgent'];
const SUGGEST = ['danger_check', 'journal', 'order', 'help', 'learn'];

export default handler(async (body) => {
  const lang = pickLang(body.lang);
  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .slice(-12)
    .map((m) => ({ role: m.role, content: str(m.content, 2000) }))
    .filter((m) => m.content);
  if (!messages.length || messages.at(-1).role !== 'user') throw bad();

  const [mod, { data }] = await Promise.all([
    moderate(messages.at(-1).content),
    chatJSON(
      { messages: [{ role: 'system', content: helperPrompt(lang) }, ...messages], temperature: 0.4, maxTokens: 2500 },
      (o) => {
        const reply = str(o.reply, 3000);
        if (!reply) throw new Error('Missing reply');
        return {
          reply,
          danger: DANGER.includes(o.danger) ? o.danger : 'none',
          suggest: (Array.isArray(o.suggest) ? o.suggest : []).filter((s) => SUGGEST.includes(s)),
        };
      },
    ),
  ]);

  // Safety net: if moderation sees self-harm, always show urgent help.
  if (mod?.flagged && mod.categories.some((c) => /self[-_/ ]?harm/i.test(c))) {
    data.danger = 'urgent';
    if (!data.suggest.includes('help')) data.suggest.unshift('help');
  }
  data.suggest = [...new Set(data.suggest)].slice(0, 2);
  return data;
});
