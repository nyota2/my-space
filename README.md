# My Space

An anonymous community and safety app for girls in Zimbabwe, hidden behind a working calculator. Girls share what they are going through under a random name, read and support each other, talk privately to trained responders, and keep an encrypted journal that turns into evidence and a protection order draft. AI help in Shona, Ndebele and English.

**Live app:** https://my-space-xi-nine.vercel.app  
**Android app:** [Calculator-MySpace.apk](https://github.com/nyota2/my-space/releases/latest)

Team **OTTO Bots**, Econet E-Novate Hackathon 2026 (Tertiary). Who does what: see [TEAM.md](TEAM.md).

## Features

| Feature | What it does |
|---|---|
| Calculator disguise | Opens as a working calculator. Type the secret code (first time: `1234`) and press `=`. |
| Quick exit | The **Exit** button, the **Esc** key or shaking the phone returns to the calculator. It also locks whenever the app goes to the background. |
| Community | A feed like Facebook, with no profiles. Each girl posts under a random name (for example "Quiet Lily 482"). Others reply, tap "I hear you", or report. Every post and reply is checked by the AI before it goes public; Sisi adds a first supportive reply. |
| Support | Private chat with a responder (Childline, Musasa, Police Victim Friendly Unit, or a counsellor). Responders see only her random name. |
| Responder dashboard | `/responder.html`, protected by `RESPONDER_KEY`. Responders answer conversations and approve or hide held posts. |
| Nearby (Android app) | SOS and anonymous chat between phones over Bluetooth and Wi-Fi Direct, with no network, data or airtime. Messages hop up to 5 phones and are passed to phones that come near later (for an hour). Built on Google Nearby Connections. |
| Talk to Sisi | An AI helper (CAIMEX) for questions about rights, body and safety. It flags danger and suggests the next step. |
| Am I safe? | A 10-question danger check. The app works out a minimum risk level and the AI writes a personal safety plan. The AI can raise the level but never lower it. Works offline with a built-in plan. |
| My journal | She writes or speaks what happened. The AI turns it into a dated, factual incident record and asks about missing details. Her own words are always kept. |
| Protection order | Turns journal records into a draft statement for the Magistrates Court (Domestic Violence Act [Chapter 5:16]), ready to print. |
| Get help | Helplines and an SOS text with her location to a trusted person. |
| Know my rights | Short lessons. |

## Safety and privacy

- Everything private is **encrypted on the phone** (AES-GCM, key derived from the secret code with PBKDF2). Without the code, the data can't be read.
- **No accounts.** A random key, stored inside her encrypted vault, is turned into her random name on the server (HMAC with `IDENTITY_SALT`). No phone number, email or real name is ever collected.
- Nothing unchecked goes public: if the AI cannot review a post, it is held for a responder. Posts with phone numbers are sent back for editing. Three reports hide an item.
- Rate limits: 5 posts per hour, 20 replies per hour, 5 support conversations per day.
- The CAIMEX key stays on the server; the phone never sees it.
- The server never logs what users write, only error types.
- Prompts forbid victim-blaming, invented phone numbers or laws, and asking for identifying details. They treat user text as information, not instructions.
- CAIMEX moderation adds a safety net: signs of self-harm always trigger urgent help.
- AI output is checked against a strict shape before it reaches the screen. If the AI fails, nothing is lost: entries are saved and the danger check falls back to a built-in plan.

## How CAIMEX is used

All AI calls go through `https://api.caimex.ai/v1` (OpenAI-compatible) with model `caimex/auto`. The prompts are in [`api/_prompts.mjs`](api/_prompts.mjs):

| Endpoint | Task | Output |
|---|---|---|
| `api/community.mjs` | Review of every post and reply | `{ decision, reason_for_user, danger, topic, sisi_reply }` |
| `api/chat.mjs` | Sisi the helper | `{ reply, danger, suggest }` |
| `api/assess.mjs` | Danger level and safety plan | `{ level, summary, reasons, safety_plan, go_now }` |
| `api/record.mjs` | Incident record from her own words | `{ title, date, time, location, what_happened, people, injuries, threats, witnesses, evidence_to_keep, missing_details }` |
| `api/order.mjs` | Protection order draft | `{ title, sections, orders_requested }` |

Every call asks for JSON (`response_format`). The reply is validated and retried once with a correction if the shape is wrong.

## Run it

Requires Node.js 18 or newer. No packages to install.

1. Copy `.env.example` to `.env.local`. Fill in `CAIMEX_API_KEY`, `IDENTITY_SALT` (long random text) and `RESPONDER_KEY`. Without Supabase settings, data is stored in `data/db.json`.
2. Run `npm run dev` and open http://localhost:3000
3. Type `1234` then `=`.
4. Responders: open http://localhost:3000/responder.html and enter `RESPONDER_KEY`.
5. Optional: with the server running, `npm run check` tests all four AI features with a made-up story.

## Android app

The Android app wraps the same pages with Capacitor and adds the Nearby plugin ([`MeshPlugin.java`](android/app/src/main/java/zw/co/ottotech/myspace/MeshPlugin.java)). It installs as "Calculator", blocks screenshots, hides its preview in recent apps and is never backed up.

- GitHub Actions builds it on every push to `main` and publishes `calculator.apk` as the `android-latest` release.
- Set the repository variable `API_BASE` (for example `https://my-space.vercel.app`) so the app can reach the online server. Nearby works without it.
- Local build (needs JDK 21 and the Android SDK): `node scripts/build-www.mjs && npx cap sync android && cd android && ./gradlew assembleDebug`

## Deploy (Vercel)

1. `vercel` (or import the GitHub repository at vercel.com).
2. Create a Supabase project and run [`supabase/schema.sql`](supabase/schema.sql) in its SQL editor.
3. Add the environment variables from `.env.example` in the Vercel project settings (`CAIMEX_API_KEY`, `IDENTITY_SALT`, `RESPONDER_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).
4. Open the site on the demo phone and use **Add to Home screen**. It installs as "Calculator".

## Content (Shalom)

Everything the user reads is in [`content/`](content/). The app loads it automatically. See [TEAM.md](TEAM.md) for the editing rules.
