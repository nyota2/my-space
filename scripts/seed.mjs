// Adds sample stories to the community feed for demos. Run: node scripts/seed.mjs
// The stories are made up. Remove them before real launch (status "hidden" or delete the rows).
import fs from 'node:fs';
import crypto from 'node:crypto';

for (const file of ['.env.local', '.env']) {
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const { store } = await import('../api/_store.mjs');
const { identify } = await import('../api/_identity.mjs');

const person = () => identify(crypto.randomBytes(32).toString('hex'));
const at = (hoursAgo) => new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString();

const STORIES = [
  {
    topic: 'home', hours: 2, hears: 14,
    body: 'Every time my father drinks, the house goes silent and we all wait to see who he will shout at. Tonight it was my mother again. I put my little brother to sleep and pretended I could not hear. I am 16 and I am so tired of being scared in my own home.',
    sisi: 'Thank you for trusting us with this. Living in fear at home is exhausting, and protecting your brother shows how strong you are, but you should not have to carry this alone. Write down what happens in your journal, with dates, and think of one adult you trust. If you or your mother are in danger, Support in this app can connect you to Musasa, or you can call Childline free on 116.',
    replies: [
      'I know that silence. You are not alone. My aunt helped us when I finally told her. Is there someone like that for you?',
      'You are a good big sister. Please also look after yourself.',
    ],
  },
  {
    topic: 'online', hours: 5, hears: 22,
    body: 'A boy I met online says he will share my pictures with my school group if I do not send more. I sent one picture months ago because I trusted him. I cannot sleep. I am so ashamed.',
    sisi: 'This is not your fault. What he is doing is called sextortion and it is a crime. Do not send anything more and do not pay him. Keep screenshots of his messages as evidence, then block and report his account. Please talk to a responder in Support or call Childline on 116, they help with exactly this, and you will not be judged.',
    replies: [
      'This happened to my friend. She told a teacher and the police Victim Friendly Unit helped. He stopped. Please do not stay quiet.',
      'The shame belongs to him, not you.',
    ],
  },
  {
    topic: 'school', hours: 9, hears: 9,
    body: 'A teacher keeps asking me to stay after class to "help him mark books". He stands too close and says things about my body. Other girls say he does it to them too. Who do I even tell when it is a teacher?',
    sisi: 'What you are describing is not okay, and the fact that other girls have the same experience matters. You can tell the head teacher, a female teacher you trust, or a parent. You can also report it confidentially through Childline on 116. Avoid being alone with him, and write down dates and what he said in your journal.',
    replies: ['Go with the other girls together. They cannot ignore all of you.'],
  },
  {
    topic: 'relationships', hours: 20, hears: 17,
    body: 'My boyfriend checks my phone every day and gets angry when I talk to my friends. He says it is because he loves me. Is this normal?',
    sisi: 'Love does not look like control. Checking your phone, cutting you off from friends and getting angry are warning signs of an unhealthy relationship. You deserve someone who trusts you. Talk to someone you trust about how you feel, and if he ever threatens or hurts you, reach out through Support.',
    replies: [
      'My ex did the same. It got worse, not better. Trust your feeling that something is wrong.',
      'No, it is not normal. Real love gives you freedom.',
    ],
  },
  {
    topic: 'home', hours: 30, hears: 11,
    body: 'Babamunini vangu vari kuda kuti ndiroorwe nemumwe murume mukuru nekuti mari yechikoro yapera. Ndine makore 15. Ndinoda kupedzisa chikoro.',
    sisi: 'Ndinokunzwa, uye zvaunoda zvakakosha. Kuroorwa usati wasvitsa makore 18 hazvibvumirwe nemutemo muZimbabwe. Taura nemudzidzisi waunovimba naye kana kufona Childline pa 116 mahara. Unogonawo kuvhura Support muapp ino kuti utaure nemunhu anokubatsira.',
    replies: ['Usarega chikoro. Pane vanhu vanobatsira nemari yechikoro, bvunza kuchikoro kwako.'],
  },
  {
    topic: 'health', hours: 46, hears: 8,
    body: 'I missed my period and I am scared to go to the clinic in case someone sees me and tells my mother. I do not know what to do.',
    sisi: 'It makes sense to feel scared. Clinics must keep your visit private, and nurses see girls with the same worry every day. A missed period can have many causes, so a test will help you know for sure. If someone forced you, please reach out through Support so a responder can help you get care quickly.',
    replies: ['Go with a friend. The nurse at our clinic was kind to me.'],
  },
  {
    topic: 'other', hours: 70, hears: 31,
    body: 'Six months ago I posted here because my stepfather was hurting me. I told my aunt and now I live with her. I am back in school. I just wanted to say to anyone reading: it can get better. Telling someone was the hardest and best thing I ever did.',
    sisi: 'Thank you for coming back to share this. Your story will give hope to girls who are where you were. We are so glad you are safe and back in school.',
    replies: [
      'This made me cry. Thank you for sharing.',
      'I needed to read this today.',
      'So proud of you.',
    ],
  },
];

let posts = 0;
for (const s of STORIES) {
  const author = person();
  const id = crypto.randomUUID();
  const replies = s.replies.map((body, i) => {
    const who = person();
    return { id: crypto.randomUUID(), post_id: id, author: who.hash, alias: who.alias, body, status: 'visible', danger: 'none', report_count: 0, created_at: at(s.hours - 0.5 - i * 0.7) };
  });
  await store.insert('posts', {
    id, author: author.hash, alias: author.alias, body: s.body, topic: s.topic, status: 'visible',
    danger: 'none', sisi_reply: s.sisi, reply_count: replies.length, hear_count: s.hears, report_count: 0, created_at: at(s.hours),
  });
  for (const r of replies) await store.insert('replies', r);
  posts++;
}
console.log(`Added ${posts} sample stories.`);
