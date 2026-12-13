const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../web/js/core.js");

const tt = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "web", "data", "timetable.json"), "utf8"));
// Wednesday 18 Nov 2026, 10:00 in Accra (UTC+0)
const WED10 = C.accraNow(new Date(Date.UTC(2026, 10, 18, 10, 0)));
const ctx = (store = C.memoryStore()) => ({ tt, store, now: WED10 });

test("finds courses by code, short number and nickname", () => {
  assert.equal(C.findCourse("when is DCIT 203", tt), "DCIT 203");
  assert.equal(C.findCourse("dcit203 room?", tt), "DCIT 203");
  assert.equal(C.findCourse("where is database class", tt), "DCIT 211");
  assert.equal(C.findCourse("calculus", tt), "MATH 223");
  assert.equal(C.findCourse("hello there", tt), null);
});

test("next class on Wednesday morning is DCIT 203 at 3:30pm", () => {
  const n = C.nextClass(tt, WED10);
  assert.equal(n.course, "DCIT 203");
  assert.equal(n.room, "NNB3");
  assert.equal(n.inDays, 0);
  assert.equal(n.startsInMin, 330);
});

test("an ongoing lecture is reported as ongoing", () => {
  const n = C.nextClass(tt, C.accraNow(new Date(Date.UTC(2026, 10, 18, 16, 0))));
  assert.equal(n.course, "DCIT 203");
  assert.equal(n.ongoing, true);
});

test("after Friday's last lecture, the next class is Monday", () => {
  const n = C.nextClass(tt, C.accraNow(new Date(Date.UTC(2026, 10, 20, 20, 0))));
  assert.equal(n.day, "Monday");
  assert.equal(n.course, "DCIT 201");
  assert.equal(n.inDays, 3);
});

test("Friday has four lectures in time order", () => {
  assert.deepEqual(C.scheduleForDay(5, tt).map((l) => l.course), ["MATH 223", "DCIT 211", "DCIT 201", "DCIT 207"]);
});

test("free time skips lecture slots", () => {
  assert.deepEqual(C.freeTime(4, tt), ["9:20am–3:30pm", "4:20pm–7:30pm"]);
});

test("parses deadline dates in many forms", () => {
  assert.equal(C.parseWhen("due Friday 5pm", WED10), "2026-11-20T17:00:00.000Z");
  assert.equal(C.parseWhen("tomorrow", WED10), "2026-11-19T23:59:00.000Z");
  assert.equal(C.parseWhen("due 25 Nov at 11:30", WED10), "2026-11-25T11:30:00.000Z");
  assert.equal(C.parseWhen("Dec 3rd 9am", WED10), "2026-12-03T09:00:00.000Z");
  assert.equal(C.parseWhen("next Wednesday", WED10), "2026-11-25T23:59:00.000Z");
  assert.equal(C.parseWhen("no date here", WED10), null);
});

test("understands common questions", () => {
  const i = (q) => C.parseIntent(q, tt, WED10).tool;
  assert.equal(i("what's my next class?"), "next_class");
  assert.equal(i("what do I have on Friday"), "schedule_for_day");
  assert.equal(i("tomorrow"), "schedule_for_day");
  assert.equal(i("where is DCIT 207?"), "course_info");
  assert.equal(i("what's in NNB2"), "room_info");
  assert.equal(i("when am I free on Thursday"), "free_time");
  assert.equal(i("DCIT 211 assignment due Friday 5pm"), "add_deadline");
  assert.equal(i("remind me MATH 223 quiz on Tuesday"), "add_deadline");
  assert.equal(i("what's due this week"), "list_deadlines");
  assert.equal(i("MATH 223 quiz due 25 Nov 3pm"), "add_deadline");
  assert.equal(i("is anything due tomorrow?"), "list_deadlines");
  assert.equal(i("hi"), "help");
});

test("adds a deadline, lists it, and exports it as a calendar file", () => {
  const store = C.memoryStore();
  const a = C.answerOffline("DCIT 211 assignment due Friday 5pm", ctx(store));
  assert.match(a.reply, /Added: DCIT 211 assignment, due Fri 20 Nov, 5pm/);
  const l = C.answerOffline("what's due this week", ctx(store));
  assert.match(l.reply, /DCIT 211 assignment: Fri 20 Nov, 5pm/);
  const ics = C.toICS(store.all());
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /DTSTART:20261120T170000Z/);
  assert.match(ics, /TRIGGER:-P1D/);
});

test("tool errors are friendly, not crashes", () => {
  assert.match(C.describe("course_info", C.runTool("course_info", { course: "chem 101" }, ctx()), tt), /don't know that course/);
  assert.equal(C.runTool("add_deadline", { title: "x", when: "whenever" }, ctx()).error, "need a title and a date");
  assert.equal(C.runTool("delete_everything", {}, ctx()).error, "unknown tool");
});
