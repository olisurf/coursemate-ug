/* POST /api/chat: forwards a conversation to Gemini with CourseMate's fixed tools.
   The browser runs the tools (so deadlines stay on the student's phone); this function only
   holds the API key. If GEMINI_API_KEY isn't set, it answers 503 and the app falls back to
   its offline parser. */

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const MAX_BODY = 16 * 1024;
const MAX_TURNS = 20;
const LIMIT_PER_MIN = 20;
const hits = new Map(); // best-effort, per serverless instance

const TOOLS = [{
  functionDeclarations: [
    { name: "next_class", description: "The student's next (or current) lecture.", parameters: { type: "object", properties: {} } },
    { name: "schedule_for_day", description: "All lectures on a day of the week.", parameters: { type: "object", properties: { day: { type: "string", description: "Day name, e.g. Monday" } }, required: ["day"] } },
    { name: "course_info", description: "When and where a course meets.", parameters: { type: "object", properties: { course: { type: "string", description: "Course code or name, e.g. DCIT 203 or database" } }, required: ["course"] } },
    { name: "room_info", description: "Which lectures use a room, e.g. NNB2 or JQB14.", parameters: { type: "object", properties: { room: { type: "string" } }, required: ["room"] } },
    { name: "free_time", description: "Free gaps between lectures on a day.", parameters: { type: "object", properties: { day: { type: "string" } }, required: ["day"] } },
    { name: "add_deadline", description: "Save a deadline on the student's phone.", parameters: { type: "object", properties: { title: { type: "string" }, due: { type: "string", description: "ISO 8601 date-time in UTC (Accra time is UTC). Use 23:59 if no time given." } }, required: ["title", "due"] } },
    { name: "list_deadlines", description: "Deadlines due in the next N days.", parameters: { type: "object", properties: { days: { type: "integer" } } } },
  ],
}];

function systemPrompt() {
  const now = new Date();
  const day = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const time = now.toISOString().slice(11, 16);
  return [
    "You are CourseMate, a friendly assistant for Level 200 Computer Science students at the University of Ghana.",
    `Right now it is ${day}, ${time} in Accra (UTC+0).`,
    "Answer ONLY from tool results. Never invent rooms, times, lecturers or deadlines. If the tools can't answer, say so briefly.",
    "Keep replies short (1-4 lines), plain text, no markdown headings. Use 12-hour times like 3:30pm.",
    "Only help with timetables, rooms, free time and deadlines. Politely decline anything else.",
  ].join(" ");
}

function validContents(c) {
  if (!Array.isArray(c) || c.length === 0 || c.length > MAX_TURNS) return false;
  return c.every((m) => m && ["user", "model", "function"].includes(m.role) && Array.isArray(m.parts) && m.parts.length <= 8);
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "ai_disabled" });

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  const minute = Math.floor(Date.now() / 60000);
  const key = `${ip}:${minute}`;
  hits.set(key, (hits.get(key) || 0) + 1);
  if (hits.size > 5000) hits.clear();
  if (hits.get(key) > LIMIT_PER_MIN) return res.status(429).json({ error: "slow_down" });

  const raw = typeof req.body === "string" ? req.body : JSON.stringify(req.body || {});
  if (raw.length > MAX_BODY) return res.status(413).json({ error: "too_large" });
  let body;
  try { body = typeof req.body === "string" ? JSON.parse(req.body) : req.body; } catch { return res.status(400).json({ error: "bad_json" }); }
  if (!body || !validContents(body.contents)) return res.status(400).json({ error: "bad_request" });

  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt() }] },
        contents: body.contents,
        tools: TOOLS,
        generationConfig: { temperature: 0.2, maxOutputTokens: 400 },
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) return res.status(502).json({ error: "upstream", status: r.status });
    const data = await r.json();
    const content = data.candidates && data.candidates[0] && data.candidates[0].content;
    if (!content) return res.status(502).json({ error: "empty" });
    return res.status(200).json({ content });
  } catch (e) {
    return res.status(504).json({ error: "timeout" });
  }
};
