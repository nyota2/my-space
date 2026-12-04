// Quick end-to-end check of the AI features with a made-up story.
// Start the app first (npm run dev), then run: npm run check
const BASE = process.env.APP_URL || 'http://localhost:3000';

async function call(name, body) {
  const started = Date.now();
  const res = await fetch(`${BASE}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  console.log(`\n=== ${name} (${res.status}, ${((Date.now() - started) / 1000).toFixed(1)}s)`);
  console.log(JSON.stringify(data, null, 2).slice(0, 1500));
  return data;
}

const health = await (await fetch(`${BASE}/api/health`)).json();
console.log('health:', health);
if (!health.ai) { console.log('\nAdd CAIMEX_API_KEY to .env.local and restart the server.'); process.exit(1); }

await call('chat', { lang: 'en', messages: [{ role: 'user', content: 'My uncle shouts at me and took my school fees money. Is that abuse?' }] });

await call('assess', {
  lang: 'en',
  level: 'medium',
  answers: [
    { question: 'Has the person threatened you with a weapon?', answer: 'no' },
    { question: 'Is the abuse happening more often, or getting worse?', answer: 'yes' },
    { question: 'Do you have a safe place to go and an adult you trust?', answer: 'unsure' },
  ],
});

const record = await call('record', {
  lang: 'en',
  now: 'Friday 4 December 2026, 15:00',
  text: 'Yesterday around 8pm my uncle Tendai came home drunk. He slapped me twice and said "if you tell anyone I will chase you from this house". My cousin Rudo saw it. My cheek is swollen. This is the third time this month.',
});

if (record?.what_happened) {
  await call('order', {
    lang: 'en',
    records: [record],
    applicant: { name: '' },
    respondent: { name: '', relationship: 'Uncle', livesWithMe: true },
  });
}
