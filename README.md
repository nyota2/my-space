# My Space

A safety app for girls in Zimbabwe that looks like a calculator. It gives private AI help in Shona, Ndebele and English, and helps survivors turn what happened into evidence and a protection order draft.

Team **OTTO Bots**, Econet E-Novate Hackathon 2026 (Tertiary). Who does what: see [TEAM.md](TEAM.md).

## Features

| Feature | What it does |
|---|---|
| Calculator disguise | Opens as a working calculator. Type the secret code (first time: `1234`) and press `=`. |
| Quick exit | The **Exit** button, the **Esc** key or shaking the phone returns to the calculator. It also locks whenever the app goes to the background. |
| Talk to Sisi | An AI helper (CAIMEX) for questions about rights, body and safety. It flags danger and suggests the next step. |
| Am I safe? | A 10-question danger check. The app works out a minimum risk level and the AI writes a personal safety plan. The AI can raise the level but never lower it. Works offline with a built-in plan. |
| My journal | She writes or speaks what happened. The AI turns it into a dated, factual incident record and asks about missing details. Her own words are always kept. |
| Protection order | Turns journal records into a draft statement for the Magistrates Court (Domestic Violence Act [Chapter 5:16]), ready to print. |
| Get help | Helplines and an SOS text with her location to a trusted person. |
| Know my rights | Short lessons. |

## Safety and privacy

- Everything private is **encrypted on the phone** (AES-GCM, key derived from the secret code with PBKDF2). Without the code, the data can't be read.
- The CAIMEX key stays on the server; the phone never sees it.
- The server never logs what users write, only error types.
- Prompts forbid victim-blaming, invented phone numbers or laws, and asking for identifying details. They treat user text as information, not instructions.
- CAIMEX moderation adds a safety net: signs of self-harm always trigger urgent help.
- AI output is checked against a strict shape before it reaches the screen. If the AI fails, nothing is lost: entries are saved and the danger check falls back to a built-in plan.

## How CAIMEX is used

All AI calls go through `https://api.caimex.ai/v1` (OpenAI-compatible) with model `caimex/auto`. The prompts are in [`api/_prompts.mjs`](api/_prompts.mjs):

| Endpoint | Task | Output |
|---|---|---|
| `api/chat.mjs` | Sisi the helper | `{ reply, danger, suggest }` |
| `api/assess.mjs` | Danger level and safety plan | `{ level, summary, reasons, safety_plan, go_now }` |
| `api/record.mjs` | Incident record from her own words | `{ title, date, time, location, what_happened, people, injuries, threats, witnesses, evidence_to_keep, missing_details }` |
| `api/order.mjs` | Protection order draft | `{ title, sections, orders_requested }` |

Every call asks for JSON (`response_format`). The reply is validated and retried once with a correction if the shape is wrong.

## Run it

Requires Node.js 18 or newer. No packages to install.

1. Copy `.env.example` to `.env.local` and paste your CAIMEX API key.
2. Run `npm run dev` and open http://localhost:3000
3. Type `1234` then `=`.
4. Optional: with the server running, `npm run check` tests all four AI features with a made-up story.

## Deploy (Vercel)

1. `vercel` (or import the GitHub repository at vercel.com).
2. Add the environment variable `CAIMEX_API_KEY` in the project settings.
3. Open the site on the demo phone and use **Add to Home screen**. It installs as "Calculator".

## Content (Shalom)

Everything the user reads is in [`content/`](content/). The app loads it automatically. See [TEAM.md](TEAM.md) for the editing rules.
