(() => {
  const C = window.CourseMate;
  const $ = (s) => document.querySelector(s);
  const log = $("#log"), q = $("#q"), modeEl = $("#mode");
  const KEY = "coursemate-deadlines-v1";
  let tt = null, aiAvailable = null;

  /* deadline store (this phone only) */
  const store = {
    _read() { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } },
    _write(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } },
    all() { return this._read(); },
    add(d) { const v = this._read(); v.push(d); this._write(v); renderDeadlines(); },
    remove(id) { this._write(this._read().filter((d) => d.id !== id)); renderDeadlines(); },
  };
  const ctx = () => ({ tt, store, now: C.accraNow() });

  /* ---------------- rendering ---------------- */
  function say(text, who, via) {
    const el = document.createElement("div");
    el.className = "msg " + who;
    el.textContent = text;
    if (via) { const v = document.createElement("span"); v.className = "via"; v.textContent = via; el.append(v); }
    log.append(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
  const dur = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? (m % 60) + "m" : ""}`.trim() : `${m} min`);

  function renderNext() {
    const now = C.accraNow();
    const n = C.nextClass(tt, now);
    const card = $("#nextCard");
    if (!n) {
      $("#nextCode").textContent = "No more lectures this week";
      $("#nextTitle").textContent = "Enjoy the weekend.";
      ["#ntDay", "#ntClock", "#ntAmpm", "#countdown", "#range", "#then"].forEach((s) => ($(s).textContent = ""));
      $("#roomChip").hidden = true; $("#progress").hidden = true;
      return;
    }
    const [h, m] = n.start.split(":").map(Number);
    card.classList.toggle("live", n.ongoing);
    $("#ntDay").textContent = n.ongoing ? "Now" : n.inDays === 0 ? "Today" : n.inDays === 1 ? "Tomorrow" : n.day.slice(0, 3);
    $("#ntClock").textContent = `${h % 12 || 12}:${String(m).padStart(2, "0")}`;
    $("#ntAmpm").textContent = h >= 12 ? "PM" : "AM";
    $("#nextLabelText").textContent = n.ongoing ? "In progress" : "Next class";
    $("#nextCode").textContent = n.course;
    $("#nextTitle").textContent = n.title !== n.course ? n.title : "";
    $("#roomChip").hidden = false;
    $("#roomText").textContent = n.room;
    $("#range").textContent = `${C.fmtTime(n.start)} – ${C.fmtTime(n.end)}`;

    if (n.ongoing) {
      const total = toMin(n.end) - toMin(n.start), done = now.min - toMin(n.start);
      $("#countdown").textContent = `${dur(toMin(n.end) - now.min)} left`;
      $("#progress").hidden = false;
      $("#progressBar").style.width = `${Math.min(100, Math.max(2, (done / total) * 100))}%`;
    } else {
      $("#progress").hidden = true;
      $("#countdown").textContent = n.inDays === 0 ? `in ${dur(n.startsInMin)}` : n.inDays === 1 ? "tomorrow" : `in ${n.inDays} days`;
    }

    // the class after this one, on the same day
    const day = (now.day + n.inDays) % 7;
    const after = C.scheduleForDay(day, tt).find((l) => toMin(l.start) >= toMin(n.end));
    $("#then").innerHTML = after ? `Then <b>${after.course}</b> at ${C.fmtTime(after.start)} in <b>${after.room}</b>` : "Last lecture of the day";
  }

  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  function renderHeader() {
    const now = C.accraNow();
    const h = Math.floor(now.min / 60), m = now.min % 60;
    $("#greetHi").textContent = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    $("#greetDate").textContent = `${C.DAYS[now.day]}, ${now.d} ${MONTHS[now.mo]}`;
    $("#clock").innerHTML = `${h % 12 || 12}:${String(m).padStart(2, "0")}<small>${h >= 12 ? "PM" : "AM"}</small>`;
  }

  function renderStrip() {
    const now = C.accraNow();
    // Monday of this week (on weekends, show the coming week)
    const offset = now.day === 0 ? 1 : now.day === 6 ? 2 : 1 - now.day;
    const strip = $("#weekstrip");
    strip.innerHTML = "";
    for (let d = 1; d <= 5; d++) {
      const date = new Date(now.date.getTime() + (offset + d - 1) * 864e5);
      const n = C.scheduleForDay(d, tt).length;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "wday" + (d === now.day ? " today" : "") + (offset <= 0 && d < now.day ? " past" : "");
      b.setAttribute("aria-label", `${C.DAYS[d]}: ${n} lecture${n === 1 ? "" : "s"}`);
      b.innerHTML = `<span class="dn">${C.DAYS[d].slice(0, 3)}</span><span class="dd">${date.getUTCDate()}</span><span class="dots">${"<i></i>".repeat(Math.min(n, 4))}</span>`;
      b.addEventListener("click", () => handle(C.DAYS[d]));
      strip.append(b);
    }
  }

  function renderWeek() {
    const today = C.accraNow().day;
    $("#week").innerHTML = [1, 2, 3, 4, 5].map((d) => {
      const items = C.scheduleForDay(d, tt);
      return `<div class="day${d === today ? " today" : ""}"><div class="dname">${C.DAYS[d]}</div><div class="slots">${
        items.map((l) => `<div class="slot"><time>${C.fmtTime(l.start)}–${C.fmtTime(l.end)}</time><b>${l.course}</b><span class="room">${l.room}</span></div>`).join("") || '<div class="slot">No lectures</div>'
      }</div></div>`;
    }).join("");
    $("#ttNote").textContent = `${tt.name}. ${tt.note}`;
  }

  function renderDeadlines() {
    const list = store.all().sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
    const ul = $("#dlList");
    if (!list.length) { ul.innerHTML = '<li class="empty">No deadlines yet. Type one in the chat, like "DCIT 211 assignment due Friday 5pm".</li>'; return; }
    const soon = Date.now() + 2 * 864e5;
    ul.innerHTML = "";
    for (const d of list) {
      const li = document.createElement("li");
      if (Date.parse(d.due) < soon) li.className = "soon";
      const text = document.createElement("div");
      const b = document.createElement("b"); b.textContent = d.title;
      const s = document.createElement("span"); s.textContent = C.fmtDue(d.due);
      text.append(b, s);
      const x = document.createElement("button");
      x.className = "x"; x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", "Remove " + d.title);
      x.addEventListener("click", () => store.remove(d.id));
      li.append(text, x);
      ul.append(li);
    }
  }

  /* ---------------- answering ---------------- */
  async function askAI(text) {
    const contents = [{ role: "user", parts: [{ text }] }];
    for (let step = 0; step < 4; step++) {
      const r = await fetch("api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents }) });
      if (r.status === 503 || r.status === 404) { aiAvailable = false; throw new Error("ai off"); }
      if (!r.ok) throw new Error("ai error " + r.status);
      const { content } = await r.json();
      contents.push(content);
      const calls = (content.parts || []).filter((p) => p.functionCall);
      if (!calls.length) {
        const reply = (content.parts || []).map((p) => p.text || "").join("").trim();
        if (!reply) throw new Error("empty");
        return reply;
      }
      contents.push({ role: "user", parts: calls.map((p) => ({ functionResponse: { name: p.functionCall.name, response: { result: C.runTool(p.functionCall.name, p.functionCall.args || {}, ctx()) } } })) });
    }
    throw new Error("too many steps");
  }

  async function handle(text) {
    text = text.trim();
    if (!text) return;
    say(text, "user");
    q.value = "";
    if (aiAvailable !== false) {
      const t = say("Thinking...", "bot typing");
      try {
        const reply = await askAI(text);
        t.remove();
        say(reply, "bot", "AI · answered from your timetable");
        setMode(true);
        renderNext();
        return;
      } catch { t.remove(); setMode(false); }
    }
    const a = C.answerOffline(text, ctx());
    say(a.reply, "bot");
  }

  function setMode(ai) {
    document.getElementById("modeText").textContent = ai ? "AI on" : "Offline";
    modeEl.classList.toggle("ai", ai);
    modeEl.title = ai ? "Gemini picks the right tool; answers come only from your timetable" : "Answers from a built-in parser. Works without internet.";
  }

  function exportICS() {
    const list = store.all();
    if (!list.length) { say("You have no deadlines to export yet.", "bot"); return; }
    const blob = new Blob([C.toICS(list)], { type: "text/calendar" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "coursemate-deadlines.ics";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ---------------- start ---------------- */
  fetch("data/timetable.json").then((r) => r.json()).then((data) => {
    tt = data;
    renderHeader(); renderStrip(); renderNext(); renderWeek(); renderDeadlines();
    say("Hi! Ask me about your lectures, rooms and free time, or tell me a deadline and I'll keep it for you.", "bot");
    setInterval(() => { renderHeader(); renderNext(); }, 15000);
  });

  $("#ask").addEventListener("submit", (e) => { e.preventDefault(); if (tt) handle(q.value); });
  $("#chips").addEventListener("click", (e) => { if (e.target.tagName === "BUTTON" && tt) handle(e.target.textContent); });
  $("#exportBtn").addEventListener("click", exportICS);
})();
