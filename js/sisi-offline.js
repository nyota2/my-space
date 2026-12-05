// Sisi without internet: caring answers stored on the phone, chosen by what the girl writes about.
// Each answer gives the next safe step and a helpline (phone calls work without data).
// When the phone is back online, the full Sisi answers the same chat with a fuller reply.

// Words that mean she may hurt herself (English, Shona, Ndebele).
export const URGENT_RE = /\b(kill (my ?self|me)|suicid\w*|want(ed)? to die|end (my life|it all)|no reason to live|better off without me|(if|when) i (disappear(ed)?|was gone|died)|nobody would (miss|notice)|can'?t go on|zvekuzviuraya|kuzviuraya|ndoda kufa|ngifuna ukufa|ukuzibulala)\b/i;

const SELF_HARM = {
  danger: 'urgent',
  suggest: ['help'],
  reply: {
    en: "I'm really glad you told me. You matter, and you don't have to carry this alone. Please call Childline free on 116 now, or go to someone you trust and stay with them. If you are in danger right now, call the police on 995.",
    sn: 'Ndafara chaizvo kuti wandiudza. Unokosha, uye hausi woga mune izvi. Ndapota fonera Childline mahara pa116 izvozvi, kana kuti enda kumunhu waunovimba naye ugare naye. Kana uri munjodzi izvozvi, fonera mapurisa pa995.',
    nd: 'Ngithokoze kakhulu ukuthi ungitshelile. Uqakatheke, futhi awuwedwa kulokhu. Ngicela ufonele i-Childline mahala ku-116 khathesi, kumbe uye kumuntu omethembayo uhlale laye. Nxa usengozini khathesi, fonela amapholisa ku-995.',
  },
};

const TOPICS = [
  {
    id: 'sexual',
    re: /\b(rape[ds]?|raping|molest\w*|sexual\w*|touch(ed|es|ing)? me|forced me|forces me|made me sleep|sleep with (him|me)|chibharo|kubatwa chibharo|akandibata|dlwengul\w*|wangibamba)\b/i,
    danger: 'urgent',
    suggest: ['help', 'journal'],
    reply: {
      en: 'Thank you for telling me. What happened is not your fault. If it happened in the last 3 days, go to a clinic or hospital as soon as you can: they can give medicine that stops HIV and pregnancy, and it works best early. Call Childline free on 116, or the police Victim Friendly Unit on 995. You can take a person you trust with you.',
      sn: 'Ndatenda nekundiudza. Zvakaitika hazvisi mhosva yako. Kana zvaitika mumazuva matatu apfuura, enda kukiriniki kana kuchipatara nokukurumidza: vanogona kukupa mushonga unodzivirira HIV nepamuviri. Fonera Childline mahara pa116, kana Victim Friendly Unit yemapurisa pa995. Unogona kuenda nemunhu waunovimba naye.',
      nd: 'Ngiyabonga ngokungitshela. Okwenzakeleyo akusiso isiphoso sakho. Nxa kwenzakale ezinsukwini ezintathu ezedlulileyo, hamba emtholampilo loba esibhedlela masinyane: bangakupha umuthi ovikela i-HIV lokuthatha isisu. Fonela i-Childline mahala ku-116, loba i-Victim Friendly Unit yamapholisa ku-995. Ungahamba lomuntu omethembayo.',
    },
  },
  {
    id: 'marriage',
    re: /\b(marry|marri(ed|age)|husband|lobola|roora|kuroorwa|kuroora|murume wangu|ukwenda|ukwendiswa|umendo)\b/i,
    danger: 'concern',
    suggest: ['order', 'learn'],
    reply: {
      en: "No one can force you to marry. In Zimbabwe, marriage under 18 is against the law, even if lobola was paid or your family agreed. Tell an adult you trust, or call Childline free on 116 or the police Victim Friendly Unit on 995. My Space can help you prepare a protection order.",
      sn: 'Hapana anogona kukumanikidza kuroorwa. MuZimbabwe, kuroorwa usati wasvitsa makore 18 kunopesana nemutemo, kunyangwe roora rabviswa kana mhuri yako yabvuma. Udza munhu mukuru waunovimba naye, kana fonera Childline mahara pa116 kana Victim Friendly Unit pa995. My Space inogona kukubatsira kugadzirira protection order.',
      nd: 'Kakho ongakubamba ngamandla ukuthi wende. EZimbabwe, ukwenda ungakafiki iminyaka eyi-18 kuphambene lomthetho, lanxa ilobola selikhutshiwe loba imuli yakho ivumile. Tshela umuntu omdala omethembayo, kumbe ufonele i-Childline mahala ku-116 loba i-Victim Friendly Unit ku-995. I-My Space ingakusiza ukulungisa i-protection order.',
    },
  },
  {
    id: 'online',
    re: /\b(nudes?|photos?|pictures?|pics?|videos?|whatsapp|facebook|tiktok|instagram|online|blackmail\w*|post (it|them|my)|send (him|them) money|mifananidzo|izithombe)\b/i,
    danger: 'concern',
    suggest: ['journal', 'help'],
    reply: {
      en: "That is not okay, and it is not your fault. Don't send more pictures or money, even if they threaten you. Take screenshots of the messages and keep them, then block them. Tell an adult you trust, or call Childline free on 116. Sharing someone's private pictures is a crime.",
      sn: 'Izvi hazvina kunaka, uye hazvisi mhosva yako. Usatumira mimwe mifananidzo kana mari, kunyangwe vakakutyisidzira. Tora ma-screenshot emameseji uye uachengete, wobva wavavhara (block). Udza munhu mukuru waunovimba naye, kana fonera Childline mahara pa116. Kugovera mifananidzo yemumwe yakavanzika imhosva.',
      nd: 'Lokhu akulunganga, futhi akusiso isiphoso sakho. Ungathumeli ezinye izithombe loba imali, lanxa bekwesabisa. Thatha ama-screenshot emilayezo uwagcine, ubusubavimba (block). Tshela umuntu omdala omethembayo, kumbe ufonele i-Childline mahala ku-116. Ukwabelana ngezithombe zomunye eziyimfihlo kulicala.',
    },
  },
  {
    id: 'violence',
    re: /\b(beat(s|en|ing)?|hit(s|ting)? me|hurt(s|ing)? me|slap\w*|kick(s|ed)? me|abus\w*|violen\w*|threaten\w*|scared of (him|her|my)|kurohwa|anondirova|akandirova|kundirova|uyangitshaya|wangitshaya|ukutshaywa)\b/i,
    danger: 'concern',
    suggest: ['danger_check', 'journal'],
    reply: {
      en: "I'm so sorry someone is hurting you. It is not your fault, and you don't deserve it. If you are in danger right now, go to a neighbour, a relative or a teacher you trust, or call Childline free on 116 or the GBV line on 575. Calls work without internet. When you feel safe, write down what happened in your Journal: it can help you later.",
      sn: 'Ndine urombo kuti pane munhu ari kukukuvadza. Hazvisi mhosva yako, uye haukodzeri izvi. Kana uri munjodzi izvozvi, enda kumuvakidzani, hama kana mudzidzisi waunovimba naye, kana kufonera Childline mahara pa116 kana GBV line pa575. Kufona hakudi internet. Kana wava wakachengeteka, nyora zvakaitika muJournal yako.',
      nd: 'Ngiyaxolisa ukuthi kukhona umuntu okulimazayo. Akusiso isiphoso sakho, futhi akufanelanga lokhu. Nxa usengozini khathesi, hamba kumakhelwane, isihlobo loba umfundisi omethembayo, kumbe ufonele i-Childline mahala ku-116 loba i-GBV line ku-575. Ukufona akudingi i-internet. Nxa usuphephile, bhala okwenzakeleyo kuJournal yakho.',
    },
  },
  {
    id: 'school',
    re: /\b(school|teachers?|bull(y|ied|ying)|classmates?|exams?|tease[ds]?|chikoro|mudzidzisi|isikolo|umfundisi|abafundisi)\b/i,
    danger: 'none',
    suggest: ['journal', 'learn'],
    reply: {
      en: 'That sounds hard. You deserve to feel safe at school. If you can, tell a teacher or school head you trust, and write down in your Journal what happened and when. If a teacher is the one hurting you, call Childline free on 116.',
      sn: 'Izvo zvinonzwisa kurwadza. Unokodzera kunzwa wakachengeteka kuchikoro. Kana uchikwanisa, udza mudzidzisi kana mukuru wechikoro waunovimba naye, uye nyora muJournal zvakaitika nezuva racho. Kana mudzidzisi ari iye ari kukukuvadza, fonera Childline mahara pa116.',
      nd: 'Lokho kuzwakala kunzima. Kufanele uzizwe uphephile esikolo. Nxa ungenelisa, tshela umfundisi loba inhloko yesikolo omethembayo, ubhale kuJournal okwenzakeleyo lelanga. Nxa kungumfundisi okulimazayo, fonela i-Childline mahala ku-116.',
    },
  },
  {
    id: 'body',
    re: /\b(pregnan\w*|periods?|pads?|menstrua\w*|contracepti\w*|hiv|clinic|mimba|nhumbu|pamuviri|kuenda kumwedzi|isisu|ukhulelwe|esikhathini)\b/i,
    danger: 'none',
    suggest: ['help', 'learn'],
    reply: {
      en: 'You can ask me anything, there is no shame. A clinic nurse can help you privately with periods, pregnancy and your health, and many youth-friendly clinics are free. If someone forced you, call Childline free on 116.',
      sn: 'Unogona kundibvunza chero chinhu, hapana kunyara. Mukoti wekiriniki anogona kukubatsira pakavanzika nezvekuenda kumwedzi, pamuviri neutano hwako. Kana pane akakumanikidza, fonera Childline mahara pa116.',
      nd: 'Ungangibuza loba yini, akulanhloni. Umongikazi womtholampilo angakusiza ngasese ngokuya esikhathini, ukuthatha isisu lempilo yakho. Nxa kukhona okubambe ngamandla, fonela i-Childline mahala ku-116.',
    },
  },
  {
    id: 'feelings',
    re: /\b(sad|lonely|alone|cry\w*|cried|scared|afraid|anxious|anxiety|stress\w*|worried|depress\w*|upset|hopeless|tired of|ndakasuruvara|ndoga|kuchema|ndinotya|ndakatya|ngidabukile|ngedwa|ngiyesaba|ukukhala)\b/i,
    danger: 'none',
    suggest: ['journal'],
    reply: {
      en: "I'm here with you. Let's breathe together: breathe in slowly for 4, hold for 4, breathe out for 6. Do it three times. Then, if you want, tell me what is making you feel this way. You can also write it in your Journal; nobody can read it but you.",
      sn: 'Ndiri pano newe. Ngatifemei pamwe chete: fema zvishoma nezvishoma uchiverenga kusvika 4, mira kusvika 4, wobva wabudisa mweya kusvika 6. Ita katatu. Wozondiudza, kana uchida, zviri kukunzwisa saizvozvo. Unogonawo kuzvinyora muJournal yako; hapana mumwe anogona kuiverenga.',
      nd: 'Ngilapha lawe. Asiphefumule ndawonye: phefumula kancane ubala kuze kube ngu-4, ume kuze kube ngu-4, ubusukhupha umoya kuze kube ngu-6. Kwenze kathathu. Ubusungitshela, nxa ufuna, okwenza uzizwe kanje. Ungakubhala futhi kuJournal yakho; kakho omunye ongayibala.',
    },
  },
  {
    id: 'thanks',
    re: /\b(thank\w*|ndatenda|maita basa|ngiyabonga|siyabonga)\b/i,
    danger: 'none',
    suggest: [],
    reply: {
      en: "You're welcome. I'm always here, even without internet. Take care of yourself.",
      sn: 'Hapana dambudziko. Ndiri pano nguva dzose, kunyangwe pasina internet. Uzvichengete.',
      nd: 'Kulungile. Ngihlala ngilapha, lanxa kungela-internet. Uzinakekele.',
    },
  },
  {
    id: 'hello',
    re: /^\s*(hi+|hello|hey|good (morning|afternoon|evening)|mhoro\w*|makadii|wakadii|sawubona|salibonani|unjani)\b/i,
    danger: 'none',
    suggest: [],
    reply: {
      en: "Hi, I'm here. There is no internet right now, but I can still listen and help. What's on your mind?",
      sn: 'Mhoro, ndiri pano. Hatina internet izvozvi, asi ndichiri kukwanisa kukuteerera nekukubatsira. Uri kufungei?',
      nd: 'Sawubona, ngilapha. Akula-internet khathesi, kodwa ngisengakulalela ngikusize. Ucabangani?',
    },
  },
];

const ANYTHING_ELSE = {
  danger: 'none',
  suggest: ['danger_check', 'journal'],
  reply: {
    en: 'Thank you for telling me. I am listening, and what you feel matters. If you are in danger, call Childline free on 116. Calls work without internet. You can also check how safe you are, or write down what happened in your Journal.',
    sn: 'Ndatenda nekundiudza. Ndiri kukuteerera, uye zvaunonzwa zvinokosha. Kana uri munjodzi, fonera Childline mahara pa116. Kufona hakudi internet. Unogonawo kuongorora kuti wakachengeteka sei, kana kunyora zvakaitika muJournal yako.',
    nd: 'Ngiyabonga ngokungitshela. Ngiyakulalela, futhi lokho okuzwayo kuqakathekile. Nxa usengozini, fonela i-Childline mahala ku-116. Ukufona akudingi i-internet. Ungahlola futhi ukuthi uphephe kangakanani, loba ubhale okwenzakeleyo kuJournal yakho.',
  },
};

export function offlineReply(text, lang = 'en') {
  const topic = URGENT_RE.test(text) ? SELF_HARM : TOPICS.find((x) => x.re.test(text)) || ANYTHING_ELSE;
  return { reply: topic.reply[lang] || topic.reply.en, danger: topic.danger, suggest: topic.suggest, topic: topic.id || (topic === SELF_HARM ? 'self_harm' : 'other') };
}
