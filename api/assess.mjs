import { handler, chatJSON, str, list, pickLang, bad } from './_lib.mjs';
import { assessPrompt } from './_prompts.mjs';

const RANK = { low: 0, medium: 1, high: 2 };
const ANSWERS = ['yes', 'no', 'unsure'];

export default handler(async (body) => {
  const lang = pickLang(body.lang);
  const floor = RANK[body.level] != null ? body.level : 'low';
  const answers = (Array.isArray(body.answers) ? body.answers : [])
    .slice(0, 20)
    .map((a) => ({ question: str(a?.question, 300), answer: ANSWERS.includes(a?.answer) ? a.answer : 'unsure' }))
    .filter((a) => a.question);
  if (!answers.length) throw bad();

  const user = `Minimum risk level worked out by the app: ${floor}

Her answers:
${answers.map((a, i) => `${i + 1}. ${a.question} Answer: ${a.answer}`).join('\n')}`;

  const { data } = await chatJSON(
    { messages: [{ role: 'system', content: assessPrompt(lang) }, { role: 'user', content: user }], temperature: 0.2, maxTokens: 3500 },
    (o) => {
      let level = RANK[o.level] != null ? o.level : floor;
      if (RANK[level] < RANK[floor]) level = floor; // the AI can raise the level, never lower it
      const plan = (Array.isArray(o.safety_plan) ? o.safety_plan : [])
        .map((s) => ({ title: str(s?.title, 120), detail: str(s?.detail, 500) }))
        .filter((s) => s.title || s.detail)
        .slice(0, 7);
      if (!plan.length) throw new Error('Missing safety plan');
      return {
        level,
        summary: str(o.summary, 700),
        reasons: list(o.reasons, 4, 200),
        safety_plan: plan,
        go_now: level === 'high' || o.go_now === true,
      };
    },
  );
  return data;
});
