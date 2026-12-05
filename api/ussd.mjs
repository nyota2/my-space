// USSD service for basic phones with no data or smartphone.
// Works with the usual USSD gateway format: the gateway posts sessionId, serviceCode, phoneNumber and
// text (everything the user typed in this session, joined by "*"), and we answer with plain text that
// starts with "CON " (wait for more input) or "END " (close the session).
// Nothing is stored and the phone number is never read, logged or saved: every screen is rebuilt from "text".
import fs from 'node:fs';
import path from 'node:path';
import { chat, parseJSON, URGENT_WORDS } from './_lib.mjs';
import { helperPrompt } from './_prompts.mjs';

const read = (name) => {
  try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'content', name), 'utf8')); } catch { return {}; }
};
const RIGHTS = (read('rights.json').topics || []);
const QUESTIONS = (read('danger-questions.json').questions || []);
const CHECK = ['weapon', 'choke', 'kill', 'sexual', 'self_harm', 'worse']
  .map((id) => QUESTIONS.find((q) => q.id === id))
  .filter(Boolean);

const LANG = { 1: 'en', 2: 'sn', 3: 'nd' };
const MAX = 178;
const PER = 3; // rights topics per screen // most phones show about 182 characters on one USSD screen

const S = {
  en: {
    main: 'My Space. You are not alone.\n1 I need help now\n2 Am I safe?\n3 Ask Sisi\n4 Know my rights\n5 Helplines',
    helpNow: 'If you are in danger now, go to a safe person or place. Call Childline free on 116, any time. At any police station, ask for the Victim Friendly Unit.',
    ask: 'Ask Sisi anything. She believes you and will never ask your name.\nType your question:',
    busy: 'Sisi could not answer right now. Please call Childline free on 116. You are not alone.',
    crisis: 'Your life matters. Please call Childline free on 116 now, or go to someone you trust. You do not have to carry this alone.',
    yes: '1 Yes', no: '2 No',
    high: 'You may be in serious danger. Get to a safe person or place now. Call Childline free on 116, or go to a police station and ask for the Victim Friendly Unit.',
    medium: 'There are warning signs. Tell one adult you trust, keep 116 in mind, and know where you could go if things get worse.',
    low: 'Thank you for checking. If anything changes or you feel unsafe, dial again or call Childline free on 116.',
    rights: 'Know my rights', more: 'More', back: 'Back', again: 'Ask again', menu: 'Menu',
    lines: 'Childline 116 (free, 24 hours)\nGBV line 575 (free)\nPolice 995. At any station, ask for the Victim Friendly Unit.\nMore numbers in the My Space app.',
    invalid: 'Please choose a number from the list.',
  },
  sn: {
    main: 'My Space. Hausi wega.\n1 Ndinoda rubatsiro izvozvi\n2 Ndakachengeteka here?\n3 Bvunza Sisi\n4 Kodzero dzangu\n5 Nhamba dzerubatsiro',
    helpNow: 'Kana uri munjodzi izvozvi, enda kumunhu kana kunzvimbo yakachengeteka. Fonera Childline pa 116 mahara, chero nguva. Pachiteshi chemapurisa, bvunza Victim Friendly Unit.',
    ask: 'Bvunza Sisi chero chii. Anokutenda uye haazombokubvunza zita rako.\nNyora mubvunzo wako:',
    busy: 'Sisi haana kukwanisa kupindura izvozvi. Fonera Childline pa 116 mahara. Hausi wega.',
    crisis: 'Upenyu hwako hwakakosha. Fonera Childline pa 116 mahara izvozvi, kana enda kumunhu waunovimba naye. Haufaniri kutakura izvi uri wega.',
    yes: '1 Hongu', no: '2 Kwete',
    high: 'Unogona kunge uri munjodzi huru. Enda kumunhu kana kunzvimbo yakachengeteka izvozvi. Fonera Childline pa 116 mahara, kana enda kumapurisa ubvunze Victim Friendly Unit.',
    medium: 'Pane zviratidzo zvekuti uchenjere. Udza munhu mukuru waunovimba naye, rangarira 116, uye ziva kwaungaenda kana zvikawedzera.',
    low: 'Ndatenda nekuongorora. Kana zvikachinja kana ukanzwa usina kuchengeteka, fonera zvakare kana kufonera Childline pa 116 mahara.',
    rights: 'Kodzero dzangu', more: 'Zvimwe', back: 'Dzokera', again: 'Bvunza zvakare', menu: 'Menyu',
    lines: 'Childline 116 (mahara, maawa 24)\nMhirizhonga yechikadzi 575 (mahara)\nMapurisa 995. Pachiteshi, bvunza Victim Friendly Unit.\nDzimwe nhamba dziri muapp ye My Space.',
    invalid: 'Sarudza nhamba iri parunyorwa.',
  },
  nd: {
    main: 'My Space. Awuwedwa.\n1 Ngidinga usizo khathesi\n2 Ngiphephile yini?\n3 Buza uSisi\n4 Amalungelo ami\n5 Izinombolo zosizo',
    helpNow: 'Nxa usengozini khathesi, hamba kumuntu loba endaweni ephephileyo. Fonela iChildline ku-116 mahala, nini lanini. Esiteshini samapholisa, cela i-Victim Friendly Unit.',
    ask: 'Buza uSisi loba yini. Uyakukholwa njalo kasoze akubuze ibizo lakho.\nBhala umbuzo wakho:',
    busy: 'USisi kakhonanga ukuphendula khathesi. Fonela iChildline ku-116 mahala. Awuwedwa.',
    crisis: 'Impilo yakho iqakathekile. Fonela iChildline ku-116 mahala khathesi, loba uye kumuntu omthembayo. Akumelanga uthwale lokhu uwedwa.',
    yes: '1 Yebo', no: '2 Hatshi',
    high: 'Ungaba sengozini enkulu. Hamba kumuntu loba endaweni ephephileyo khathesi. Fonela iChildline ku-116 mahala, loba uye emapholiseni ucele i-Victim Friendly Unit.',
    medium: 'Kukhona izibonakaliso zokuqaphela. Tshela umuntu omdala omthembayo, khumbula u-116, njalo wazi lapho ongaya khona nxa izinto zisiba zimbi.',
    low: 'Siyabonga ngokuhlola. Nxa kuguquka loba uzwa ungaphephanga, phinda ufonele loba ufonele iChildline ku-116 mahala.',
    rights: 'Amalungelo ami', more: 'Okunye', back: 'Emuva', again: 'Buza futhi', menu: 'Imenyu',
    lines: 'Childline 116 (mahala, amahora angu-24)\nUdlakela lobulili 575 (mahala)\nAmapholisa 995. Esiteshini, cela i-Victim Friendly Unit.\nEzinye izinombolo ziku-app ye-My Space.',
    invalid: 'Khetha inombolo esohlwini.',
  },
};

const short = (s, n) => (s.length <= n ? s : `${s.slice(0, s.lastIndexOf(' ', n - 3))}...`);
const tx = (o, lang) => (o && (o[lang] || o.en)) || '';

// Split long text into screens, breaking between words.
function pages(text, size) {
  const out = [];
  let rest = text.trim();
  while (rest.length > size) {
    let cut = rest.lastIndexOf(' ', size);
    if (cut < size / 2) cut = size;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

// Walk through everything typed so far and work out which screen she is on.
function walk(inputs) {
  let st = { screen: 'lang' };
  const history = [];
  for (const raw of inputs) {
    const v = raw.trim();
    if (v === '0' && history.length && st.screen !== 'answer') { st = history.pop(); continue; }
    history.push(st);
    const s = st.screen;
    if (s === 'lang') st = LANG[v] ? { screen: 'main', lang: LANG[v] } : { ...st, bad: true };
    else if (s === 'main') {
      const next = { 1: 'helpNow', 2: 'check', 3: 'ask', 4: 'rights', 5: 'lines' }[v];
      st = next ? { screen: next, lang: st.lang, q: 0, yes: [], page: 0 } : { ...st, bad: true };
    } else if (s === 'check') {
      if (v !== '1' && v !== '2') { st = { ...st, bad: true }; continue; }
      const yes = v === '1' ? [...st.yes, CHECK[st.q].id] : st.yes;
      st = st.q + 1 < CHECK.length ? { ...st, q: st.q + 1, yes, bad: false } : { screen: 'result', lang: st.lang, yes };
    } else if (s === 'ask') st = v ? { screen: 'answer', lang: st.lang, question: v.slice(0, 300) } : st;
    else if (s === 'answer') st = v === '1' ? { screen: 'ask', lang: st.lang } : { screen: 'main', lang: st.lang };
    else if (s === 'rights') {
      const n = Number(v);
      if (v === '9' && (st.page + 1) * PER < RIGHTS.length) st = { ...st, page: st.page + 1, bad: false };
      else if (n >= 1 && n <= PER && RIGHTS[st.page * PER + n - 1]) st = { screen: 'lesson', lang: st.lang, topic: st.page * PER + n - 1, part: 0 };
      else st = { ...st, bad: true };
    } else if (s === 'lesson') st = v === '1' ? { ...st, part: st.part + 1 } : st;
    else st = { screen: 'main', lang: st.lang };
  }
  return st;
}

async function askSisi(question, lang) {
  const t = S[lang];
  if (URGENT_WORDS.test(question)) return t.crisis;
  try {
    const { text } = await chat({
      messages: [
        { role: 'system', content: `${helperPrompt(lang)}\n\nShe is using a basic phone over USSD, so your whole answer must be plain text, at most 2 short sentences and under 140 characters. No lists, no markdown, no links. Do not mention app features she cannot see; if she needs a person, mention Childline 116.` },
        { role: 'user', content: question },
      ],
      temperature: 0.3,
      maxTokens: 1500,
      timeoutMs: 15000,
    });
    let reply = text;
    try {
      const o = parseJSON(text);
      if (o && typeof o === 'object') reply = String(o.reply || o.message || o.answer || '');
    } catch { /* plain text answer */ }
    // Basic phones show plain characters only, so swap typographic dashes and quotes for simple ones.
    const clean = reply.replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[*_#`>]/g, '').replace(/\s+/g, ' ').trim();
    if (!clean) return t.busy;
    if (clean.length <= 150) return clean;
    const cut = clean.slice(0, 150);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    return end > 60 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}...`;
  } catch {
    return t.busy;
  }
}

async function screen(st) {
  const lang = st.lang || 'en';
  const t = S[lang];
  const warn = st.bad ? `${t.invalid}\n` : '';
  switch (st.screen) {
    case 'lang':
      return `CON ${warn}My Space\n1 English\n2 chiShona\n3 isiNdebele`;
    case 'main':
      return `CON ${warn}${t.main}`;
    case 'helpNow':
      return `END ${t.helpNow}`;
    case 'lines':
      return `END ${t.lines}`;
    case 'check': {
      const q = CHECK[st.q];
      return `CON ${warn}${st.q + 1}/${CHECK.length} ${tx(q.text, lang)}\n${t.yes}\n${t.no}`;
    }
    case 'result': {
      const red = st.yes.some((id) => CHECK.find((q) => q.id === id)?.redFlag);
      return `END ${red ? t.high : st.yes.length ? t.medium : t.low}`;
    }
    case 'ask':
      return `CON ${t.ask}`;
    case 'answer':
      return `CON ${await askSisi(st.question, lang)}\n1 ${t.again}\n0 ${t.menu}`;
    case 'rights': {
      const list = RIGHTS.slice(st.page * PER, st.page * PER + PER)
        .map((r, i) => `${i + 1} ${short(tx(r.title, lang), 44)}`)
        .join('\n');
      const more = (st.page + 1) * PER < RIGHTS.length ? `\n9 ${t.more}` : '';
      return `CON ${warn}${list}${more}\n0 ${t.back}`;
    }
    case 'lesson': {
      const parts = pages(tx(RIGHTS[st.topic].body, lang), 140);
      const part = Math.min(st.part, parts.length - 1);
      const more = part + 1 < parts.length ? `\n1 ${t.more}` : '';
      return `CON ${parts[part]}${more}\n0 ${t.back}`;
    }
    default:
      return `CON ${t.main}`;
  }
}

export async function ussd(text) {
  const inputs = typeof text === 'string' && text.length ? text.split('*') : [];
  const reply = await screen(walk(inputs.slice(0, 40)));
  return reply.length > MAX + 4 ? `${reply.slice(0, MAX)}...` : reply;
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  if (req.method !== 'POST') return res.status(405).send('END Method not allowed');
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = Object.fromEntries(new URLSearchParams(body)); }
  }
  // Only "text" is used. sessionId and phoneNumber are ignored on purpose.
  const text = typeof body?.text === 'string' ? body.text.slice(0, 1000) : '';
  try {
    return res.status(200).send(await ussd(text));
  } catch {
    return res.status(200).send(`END ${S.en.busy}`);
  }
}
