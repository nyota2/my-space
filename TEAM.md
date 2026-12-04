# My Space: who does what

Team OTTO Bots, Econet E-Novate Hackathon 2026 (Tertiary).
Devpost deadline: **Tuesday 8 December 2026, 2:00 PM**. We submit by 10:00 AM.

| Area | Owner |
|---|---|
| App screens, community feed, support chat, responder dashboard | Bismark |
| Calculator disguise, encryption, SOS, Android app and Nearby (Bluetooth) | Bismark |
| CAIMEX connection and AI prompts (`api/`) | Bismark |
| Everything in `content/` (what the user reads) | Shalom |
| Test stories and testing | Shalom |
| Seed posts for the demo feed, playing the responder in the demo | Shalom |
| Devpost write-up, slides, backup video, pitch | Shalom |
| Deploying online, demo phone set-up | Bismark |

---

## Shalom's tasks

All your files are in the `content` folder. The app reads them automatically, so no coding is needed.

**How to edit:** open the file on GitHub, click the pencil icon, make your change and click **Commit changes**. Your name appears on every change you make.

**JSON rules (so the app doesn't break):**
- Only change the text **inside the quotes** on the right-hand side.
- Never delete a quote mark `"`, a comma `,` or a bracket `{ } [ ]`.
- Don't change the names on the left (keys), for example `"home.title"`.
- If a value is left empty (`""`), the app shows the English.
- After editing, paste the whole file into https://jsonlint.com to check it.

### Friday 4 December
1. **`content/helplines.json`:** call or check the official website for **every** number. Fill in `phone`, set `verified` to `true`, and write how you checked it in `checked`. Replace the "Free legal help" entry with a real organisation.
2. **`content/danger-questions.json`:** read the 10 questions. Change any wording that a 15-year-old wouldn't understand, then add Shona (`sn`) and Ndebele (`nd`). Do the same for `fallbackPlan`.

### Saturday 5 December
3. **`content/strings.json`:** translate every English line into Shona (`sn`) and Ndebele (`nd`). Keep `{name}` exactly as it is.
4. **`content/rights.json`:** check each lesson against a trusted source and write the source in `sources`. Improve the wording, add translations, and add 2 or 3 new lessons (for example "Early marriage is illegal" or "Getting medical help after rape"). Confirm the protection order steps (`orderSteps`) and whether applying costs anything.
5. **Demo feed:** write 8 to 10 short, realistic posts (made-up, no real names, places or schools) and 2 or 3 kind replies for each, across the topics Home, School, Relationships, Online and Body and health. We post them before the demo so the feed is not empty.
6. **Test stories:** write 5 made-up stories (made-up names, no real people), 5 to 8 sentences each. Cover abuse at home, at school, online threats to share photos, pressure to marry early, and one low-risk question. Save them as `test-stories.md`.

### Sunday 6 December
7. **Testing:** use each test story in the app: the community feed (post, reply, "I hear you", report), Support chat, Talk to Sisi, the danger check, the journal and the protection order. Open `/responder.html` on a laptop (Bismark gives you the responder key privately) and answer the Support chats and approve held posts. List anything confusing, wrong or broken, with screenshots, under **Issues** on GitHub.

### Monday 7 December
8. **Devpost write-up:** use the headings Inspiration / What it does / How we built it / Challenges / What we learned / What's next / Who did what. Say who faces the problem, how they handle it today and what My Space helps them do. Credit CAIMEX and every tool we used.
9. **Slides (5):** Problem, Solution, Demo flow, Safety, Impact and next steps.
10. **Backup demo video (2 to 3 minutes),** in case the live demo fails.

### Tuesday 8 December
11. Rehearse the pitch twice with Bismark before the Expo.

---

## Demo script (3 minutes)

1. **(20 seconds)** "Tariro is 17. Her uncle checks her phone…" Show the calculator.
2. **(40 seconds)** Type the code, then `=`. The community feed opens: girls sharing under random names. Tariro posts her story; Sisi replies at once and another girl replies.
3. **(40 seconds)** Support tab: she messages Musasa. Shalom, on the responder dashboard, replies live.
4. **(40 seconds)** Journal: speak an entry, show the dated record, then the protection order draft.
5. **(20 seconds)** More, then Am I safe?: the high-risk result and safety plan.
6. **(20 seconds)** Nearby: turn on airplane mode on two phones (Bluetooth on). Send SOS from one; the other buzzes and shows it with the location.
7. **(10 seconds)** Tap Exit: it's a calculator again.
8. **(10 seconds)** "My Space: nobody knows who you are, but you are never alone."
