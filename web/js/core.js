/* CourseMate core: timetable tools, deadline store logic, date parsing and the offline intent parser.
   Pure functions (no DOM) so they run in the browser and in Node tests. */
(function (root) {
  "use strict";

  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const DAY_RE = /\b(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(day|nesday|rsday|urday)?\b/i;
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

  const pad = (n) => String(n).padStart(2, "0");
  const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
  function fmtTime(hhmm) {
    const [h, m] = hhmm.split(":").map(Number);
    const ap = h >= 12 ? "pm" : "am";
    const h12 = h % 12 || 12;
    return m ? `${h12}:${pad(m)}${ap}` : `${h12}${ap}`;
  }
  const dayIndex = (word) => {
    const k = word.toLowerCase().slice(0, 3);
    return ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(k);
  };

  /* "now" in Accra (UTC+0, no daylight saving), as plain parts */
  function accraNow(date = new Date()) {
    return { y: date.getUTCFullYear(), mo: date.getUTCMonth(), d: date.getUTCDate(), day: date.getUTCDay(),
      min: date.getUTCHours() * 60 + date.getUTCMinutes(), date };
  }
  const addDays = (date, n) => new Date(date.getTime() + n * 864e5);

  /* ---------------- course lookup ---------------- */
  function findCourse(text, tt) {
    const t = " " + text.toLowerCase().replace(/[^a-z0-9 ]+/g, " ") + " ";
    const codes = Object.keys(tt.courses);
    for (const code of codes) {
      const plain = code.toLowerCase();
      if (t.includes(" " + plain + " ") || t.includes(" " + plain.replace(" ", "") + " ")) return code;
    }
    for (const code of codes) {
      for (const a of tt.courses[code].aliases) if (t.includes(" " + a + " ")) return code;
    }
    return null;
  }

  /* ---------------- timetable tools ---------------- */
  const lectureView = (l, tt) => ({
    course: l.course, title: tt.courses[l.course].title, day: DAYS[l.day],
    start: l.start, end: l.end, room: l.room,
    text: `${l.course} ${tt.courses[l.course].title !== l.course ? "(" + tt.courses[l.course].title + ") " : ""}${fmtTime(l.start)}–${fmtTime(l.end)} in ${l.room}`,
  });

  function scheduleForDay(day, tt) {
    return tt.lectures.filter((l) => l.day === day).sort((a, b) => toMin(a.start) - toMin(b.start)).map((l) => lectureView(l, tt));
  }

  function nextClass(tt, now = accraNow()) {
    for (let k = 0; k < 8; k++) {
      const day = (now.day + k) % 7;
      const items = tt.lectures.filter((l) => l.day === day).sort((a, b) => toMin(a.start) - toMin(b.start));
      for (const l of items) {
        if (k === 0 && toMin(l.end) <= now.min) continue;
        const ongoing = k === 0 && toMin(l.start) <= now.min;
        return { ...lectureView(l, tt), ongoing, inDays: k, startsInMin: k === 0 && !ongoing ? toMin(l.start) - now.min : null };
      }
    }
    return null;
  }

  function courseInfo(code, tt) {
    return { code, title: tt.courses[code].title,
      lectures: tt.lectures.filter((l) => l.course === code).sort((a, b) => a.day - b.day || toMin(a.start) - toMin(b.start)).map((l) => lectureView(l, tt)) };
  }

  function roomInfo(room, tt) {
    const r = room.toUpperCase().replace(/\s+/g, "");
    return tt.lectures.filter((l) => l.room.toUpperCase() === r).map((l) => lectureView(l, tt));
  }

  function freeTime(day, tt, from = "07:00", to = "19:30") {
    const busy = tt.lectures.filter((l) => l.day === day).map((l) => [toMin(l.start), toMin(l.end)]).sort((a, b) => a[0] - b[0]);
    const gaps = [];
    let cur = toMin(from);
    for (const [s, e] of busy) { if (s - cur >= 45) gaps.push([cur, s]); cur = Math.max(cur, e); }
    if (toMin(to) - cur >= 45) gaps.push([cur, toMin(to)]);
    const f = (m) => fmtTime(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
    return gaps.map(([a, b]) => `${f(a)}–${f(b)}`);
  }

  /* ---------------- dates for deadlines ---------------- */
  function parseWhen(text, now = accraNow()) {
    const t = text.toLowerCase();
    let base = null;
    if (/\btoday|tonight\b/.test(t)) base = now.date;
    else if (/\btomorrow\b/.test(t)) base = addDays(now.date, 1);
    else if (/\bnext week\b/.test(t)) base = addDays(now.date, 7);
    let m;
    if (!base && (m = t.match(/\b(\d{4})-(\d{2})-(\d{2})\b/))) base = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (!base && (m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/))) base = mkDate(+m[1], MONTHS.indexOf(m[2]), now);
    if (!base && (m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/))) base = mkDate(+m[2], MONTHS.indexOf(m[1]), now);
    if (!base && (m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) base = mkDate(+m[1], +m[2] - 1, now, m[3]);
    if (!base && (m = t.match(DAY_RE))) {
      const target = dayIndex(m[1]);
      let diff = (target - now.day + 7) % 7;
      if (diff === 0 && !/\btoday\b/.test(t)) diff = 7;
      base = addDays(now.date, diff);
    }
    if (!base) return null;
    let h = 23, mi = 59;
    if ((m = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/))) { h = (+m[1] % 12) + (m[3] === "pm" ? 12 : 0); mi = +(m[2] || 0); }
    else if ((m = t.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/))) { h = +m[1]; mi = +m[2]; }
    else if (/\bnoon|midday\b/.test(t)) { h = 12; mi = 0; }
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), h, mi));
    return d.toISOString();
  }
  function mkDate(day, month, now, year) {
    let y = year ? (+year < 100 ? 2000 + +year : +year) : now.y;
    let d = new Date(Date.UTC(y, month, day));
    if (!year && d.getTime() < Date.UTC(now.y, now.mo, now.d)) d = new Date(Date.UTC(y + 1, month, day));
    return d;
  }

  function fmtDue(iso) {
    const d = new Date(iso);
    const hh = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
    const time = hh === "23:59" ? "end of day" : fmtTime(hh);
    return `${DAYS[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()][0].toUpperCase() + MONTHS[d.getUTCMonth()].slice(1)}, ${time}`;
  }

  function deadlinesWithin(list, days, now = accraNow()) {
    const start = now.date.getTime() - 60e3, end = now.date.getTime() + days * 864e5;
    return list.filter((d) => { const t = Date.parse(d.due); return t >= start && t <= end; }).sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
  }

  function toICS(list) {
    const stamp = (iso) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const esc = (s) => s.replace(/([,;\\])/g, "\\$1").replace(/\n/g, "\\n");
    const ev = list.map((d) => [
      "BEGIN:VEVENT", `UID:${d.id}@coursemate`, `DTSTAMP:${stamp(new Date().toISOString())}`,
      `DTSTART:${stamp(d.due)}`, `DTEND:${stamp(new Date(Date.parse(d.due) + 30 * 60e3).toISOString())}`,
      `SUMMARY:${esc("Due: " + d.title)}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(d.title)}`, "TRIGGER:-P1D", "END:VALARM",
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(d.title)}`, "TRIGGER:-PT3H", "END:VALARM",
      "END:VEVENT"].join("\r\n"));
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CourseMate//EN", ...ev, "END:VCALENDAR"].join("\r\n");
  }

  /* ---------------- tools (shared by the offline parser and the AI agent) ---------------- */
  function runTool(name, args, ctx) {
    const { tt, store, now = accraNow() } = ctx;
    switch (name) {
      case "next_class": return nextClass(tt, now) || { none: true };
      case "schedule_for_day": {
        const day = typeof args.day === "number" ? args.day : dayIndex(String(args.day || DAYS[now.day]));
        return { day: DAYS[day], lectures: scheduleForDay(day, tt) };
      }
      case "course_info": {
        const code = findCourse(String(args.course || ""), tt);
        return code ? courseInfo(code, tt) : { error: "unknown course", known: Object.keys(tt.courses) };
      }
      case "room_info": return { room: String(args.room || "").toUpperCase(), lectures: roomInfo(String(args.room || ""), tt) };
      case "free_time": {
        const day = typeof args.day === "number" ? args.day : dayIndex(String(args.day || DAYS[now.day]));
        return { day: DAYS[day], free: freeTime(day, tt) };
      }
      case "add_deadline": {
        const due = args.due && !isNaN(Date.parse(args.due)) ? new Date(args.due).toISOString() : parseWhen(String(args.when || ""), now);
        if (!due || !args.title) return { error: "need a title and a date" };
        const item = { id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, title: String(args.title).slice(0, 140), due };
        store.add(item);
        return { added: item, due_text: fmtDue(due) };
      }
      case "list_deadlines": {
        const days = Math.min(Math.max(+args.days || 7, 1), 120);
        return { days, deadlines: deadlinesWithin(store.all(), days, now).map((d) => ({ ...d, due_text: fmtDue(d.due) })) };
      }
      default: return { error: "unknown tool" };
    }
  }

  /* ---------------- offline intent parser ---------------- */
  function parseIntent(text, tt, now = accraNow()) {
    const t = text.toLowerCase().trim();
    const course = findCourse(t, tt);
    const roomM = t.match(/\b(nnb\s?\d|jqb\s?\d{1,2}|n\s?\d\b|math\s?0\d|fcosr\s?\d)/i);
    const dayWord = t.match(DAY_RE);
    const dayFrom = () => (/\btomorrow\b/.test(t) ? (now.day + 1) % 7 : dayWord ? dayIndex(dayWord[1]) : now.day);

    const isQuestion = /^(what|which|show|list|when|is|are|do|any)\b/.test(t) || /\?\s*$/.test(t);
    if (!isQuestion && /\b(add|remind|deadline|due)\b/.test(t) && parseWhen(t, now)) {
      const title = text.replace(/^(please\s+)?(add( a)?( deadline)?:?|remind me( to| about| that)?|deadline:?)\s*/i, "")
        .replace(/\s*\b(is )?(due|on|by|at)\b.*$/i, "").trim() || (course ? `${course} work` : "Deadline");
      return { tool: "add_deadline", args: { title: title.charAt(0).toUpperCase() + title.slice(1), when: text } };
    }
    if (/\b(what'?s due|whats due|due this|due next|deadlines?|assignments?|anything due|due soon)\b/.test(t)) {
      return { tool: "list_deadlines", args: { days: /\bmonth\b/.test(t) ? 31 : /\bnext week\b/.test(t) ? 14 : 7 } };
    }
    if (/\bfree\b/.test(t)) return { tool: "free_time", args: { day: dayFrom() } };
    if (roomM && !course) return { tool: "room_info", args: { room: roomM[1].replace(/\s+/g, "") } };
    if (course) return { tool: "course_info", args: { course } };
    if (/\b(next|now|right now|currently|coming up|after this)\b/.test(t)) return { tool: "next_class", args: {} };
    if (/\btoday|tomorrow|tonight\b/.test(t) || dayWord) return { tool: "schedule_for_day", args: { day: dayFrom() } };
    if (/\b(week|timetable|schedule)\b/.test(t)) return { tool: "schedule_for_day", args: { day: "week" } };
    return { tool: "help", args: {} };
  }

  /* turn a tool result into a reply (used offline, and to show tool results) */
  function describe(tool, res, tt) {
    const list = (arr) => arr.map((x) => "• " + x).join("\n");
    switch (tool) {
      case "next_class": {
        if (res.none) return "No more lectures this week.";
        if (res.ongoing) return `You're in ${res.text} right now.`;
        if (res.inDays === 0) return `Next up: ${res.text}, starting in ${res.startsInMin >= 60 ? Math.floor(res.startsInMin / 60) + "h " + (res.startsInMin % 60) + "m" : res.startsInMin + " min"}.`;
        return `Next class: ${res.day}, ${res.text}.`;
      }
      case "schedule_for_day":
        return res.lectures.length ? `${res.day}:\n${list(res.lectures.map((l) => l.text))}` : `No lectures on ${res.day}.`;
      case "course_info":
        if (res.error) return `I don't know that course. Try one of: ${res.known.join(", ")}.`;
        return `${res.code}${res.title !== res.code ? " " + res.title : ""}:\n${list(res.lectures.map((l) => `${l.day}, ${fmtTime(l.start)}–${fmtTime(l.end)} in ${l.room}`))}`;
      case "room_info":
        return res.lectures.length ? `${res.room} is used for:\n${list(res.lectures.map((l) => `${l.course} on ${l.day}, ${fmtTime(l.start)}–${fmtTime(l.end)}`))}` : `I don't have any lectures in ${res.room}.`;
      case "free_time":
        return res.free.length ? `Free on ${res.day} (between 7am and 7:30pm):\n${list(res.free)}` : `No free gaps on ${res.day} between lectures.`;
      case "add_deadline":
        return res.error ? "Tell me what's due and when, e.g. \"DCIT 211 assignment due Friday 5pm\"." : `Added: ${res.added.title}, due ${res.due_text}.`;
      case "list_deadlines":
        return res.deadlines.length ? `Due in the next ${res.days} days:\n${list(res.deadlines.map((d) => `${d.title}: ${d.due_text}`))}` : `Nothing due in the next ${res.days} days. Add one with "DCIT 211 assignment due Friday 5pm".`;
      default:
        return "I can tell you your next class, a day's timetable, when and where a course meets, your free time, and keep your deadlines. Try \"What's next?\", \"Friday\", \"Where is DCIT 203?\" or \"MATH 223 quiz due Tuesday 3pm\".";
    }
  }

  function answerOffline(text, ctx) {
    const intent = parseIntent(text, ctx.tt, ctx.now);
    if (intent.tool === "schedule_for_day" && intent.args.day === "week") {
      const lines = [1, 2, 3, 4, 5].map((d) => describe("schedule_for_day", runTool("schedule_for_day", { day: d }, ctx), ctx.tt));
      return { tool: "schedule_for_day", reply: lines.join("\n\n") };
    }
    if (intent.tool === "help") return { tool: "help", reply: describe("help") };
    const res = runTool(intent.tool, intent.args, ctx);
    return { tool: intent.tool, result: res, reply: describe(intent.tool, res, ctx.tt) };
  }

  function memoryStore(initial = []) {
    const items = initial.slice();
    return { add: (d) => items.push(d), all: () => items.slice(), remove: (id) => { const i = items.findIndex((x) => x.id === id); if (i >= 0) items.splice(i, 1); } };
  }

  const api = { DAYS, accraNow, findCourse, scheduleForDay, nextClass, courseInfo, roomInfo, freeTime, parseWhen, fmtDue, fmtTime,
    deadlinesWithin, toICS, runTool, parseIntent, describe, answerOffline, memoryStore };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CourseMate = api;
})(typeof window !== "undefined" ? window : globalThis);
