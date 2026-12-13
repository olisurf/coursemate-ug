# CourseMate UG

**A timetable and deadline assistant for University of Ghana students.** Ask "What's next?", "What do I have on Friday?", "Where is DCIT 203?" or "When am I free on Thursday?", or just type a deadline ("DCIT 211 assignment due Friday 5pm") and it's saved, listed and exportable to your calendar with reminders.

Live: [coursemate-ug.vercel.app](https://coursemate-ug.vercel.app)

## How it works

CourseMate is a small **tool-using agent**. Every answer comes from one of seven tools that read the timetable or the student's deadlines:

| Tool | Answers |
|---|---|
| `next_class` | the current or next lecture, with a countdown |
| `schedule_for_day` | every lecture on a day |
| `course_info` | when and where a course meets (by code, number or nickname: "database", "logic", "203") |
| `room_info` | which lectures use a room, e.g. NNB2 |
| `free_time` | gaps of 45+ minutes between lectures |
| `add_deadline` | saves a deadline, understanding "Friday 5pm", "25 Nov", "tomorrow" and "next week" |
| `list_deadlines` | what's due in the next N days |

Something has to decide which tool to call:

- **Offline mode (default):** a built-in intent parser picks the tool. It works with no internet and no AI.
- **AI mode (optional):** Gemini chooses the tool through function calling. The serverless function `api/chat.js` holds the API key and fixed tool definitions, but **the tools themselves run in the browser**, so deadlines never leave the phone. The model is told to answer only from tool results, so it can't invent rooms or times. If AI is unavailable, the app falls back to offline mode automatically.

Deadlines live in the browser's local storage. "Add to calendar" exports an `.ics` file with reminders a day and three hours before each one.

**Safety on the AI route:** request size and turn limits, a per-IP rate limit, a 15-second timeout, a fixed system prompt and tool list the browser can't change, and a cap on output length.

## Data

`web/data/timetable.json` holds Level 200 BSc Computer Science lectures for Semester 1, 2026/27 (MATH 223 Group 3). Rooms and times can change, so treat it as a guide and check Sakai.

## Run it

```bash
npm test                     # 10 tests (node:test), no install needed
cd web && python -m http.server 8000
```

To turn on AI mode on Vercel, set `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`, default `gemini-2.5-flash`) in the project's environment variables.

## Next

- More levels and programmes, with a programme picker
- Push notifications for upcoming lectures

---

Built by [Prince Theophilus Sarfo](https://olisurf.github.io).
