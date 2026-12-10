
/* ============================================================
   Echo's own books (13.74): Gemini costs and thinking, scan accuracy,
   training data — kept apart from the CAG · PTCA scanner's pages.
   And the menu shared with the CAG · PTCA scanner.
   ============================================================ */
S.books = { costs: { period: "7d", perDay: 25 }, acc: { period: "365d" }, train: {} };

/* ---------- the menu: the same one as the CAG · PTCA pages ---------- */
const NAV_ICON = {
  back: "M15 18l-6-6 6-6",
  echo: "M12 3L4.5 16.5A15 15 0 0 0 19.5 16.5ZM8.6 13a6 6 0 0 0 6.8 0M10.5 9.6a3 3 0 0 0 3 0",   // an echo image: the ultrasound sector, apex at the top
  up: "M12 16V4M6 10l6-6 6 6M4 20h16",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  cost: "M4 20V11M10 20V5M16 20v-6M21 20H3",
  acc: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  train: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17l9 5 9-5",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  cath: "M4 13h4l2 3h4l2-3h4M4 13l2-8h12l2 8v6H4z",
};
function navSvg(k, size) {
  return '<svg width="' + (size || 20) + '" height="' + (size || 20) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + NAV_ICON[k] + '"/></svg>';
}
function navItems() {
  const s = S.step, toCheck = ((S.home.cases || []).filter(function (c) { return c.status === "scanned"; })).length;
  const out = [
    { k: "echo", t: "Echo scans", s: "Echo", on: s === "home" || (s === "review" && S.cur && S.cur.source === "scan"), go: "goHome()", n: toCheck, main: true },
    { k: "up", t: "Upload echo sheets", s: "Upload", on: s === "upload", go: "openUpload()", main: true },
    { k: "list", t: "Echo reports", s: "Reports", on: s === "reports" || (s === "review" && S.cur && S.cur.source !== "scan"), go: "openReports()", main: true },
    { k: "cath", t: "CAG · PTCA scanner", s: "CAG·PTCA", href: "index.html", main: true },
  ];
  if (S.cfg.editKey) {
    out.push({ k: "cost", t: "Echo costs & thinking", s: "Costs", on: s === "costs", go: "openCosts()" });
    out.push({ k: "acc", t: "Echo scan accuracy", s: "Accuracy", on: s === "accuracy", go: "openAccuracy()" });
    out.push({ k: "train", t: "Echo training data", s: "Training", on: s === "training", go: "openTraining()" });
  }
  out.push({ k: "gear", t: "Settings", s: "Settings", on: s === "settings" || s === "log", go: "go('settings')" });
  return out;
}
function navHtml() {
  const items = navItems();
  const one = function (x, cls, label) {
    const badge = x.n ? '<span class="nb">' + x.n + "</span>" : "";
    if (x.href) return '<a class="' + cls + '" href="' + esc(x.href) + '">' + navSvg(x.k) + "<span>" + esc(label) + "</span></a>";
    return '<button type="button" class="' + cls + (x.on ? " on" : "") + '" ' + (x.on ? 'aria-current="page" ' : "") + 'onclick="S.navMore=false;' + x.go + '">' + navSvg(x.k) + "<span>" + esc(label) + "</span>" + badge + "</button>";
  };
  const st = S.home.status;
  const foot = '<div class="navfoot">' + (st ? '<span><span class="dot' + (st.scheduled ? "" : " off") + '"></span> Echo scanner ' + (st.scheduled ? "on" : "off") +
    (st.last && st.last.at ? " · last run " + esc(niceInstant(st.last.at)) : "") + "</span>" : "") + (S.cfg.userName ? "<span>" + esc(S.cfg.userName) + "</span>" : "") + "<span>App v" + APP_VERSION + "</span></div>";
  const cath = items.filter(function (x) { return x.href; }), echo = items.filter(function (x) { return !x.href; });
  const main = items.filter(function (x) { return x.main; }), rest = items.filter(function (x) { return !x.main; });
  const moreOn = rest.some(function (x) { return x.on; });
  return '<div class="navbrand"><b>CAG · PTCA · Echo</b><span>Cardiology · LTMGH, Sion</span></div>' +
    cath.map(function (x) { return one(x, "navi navpc", x.t); }).join("") +
    '<div class="navsec navpc">Echo</div>' + echo.map(function (x) { return one(x, "navi navpc", x.t); }).join("") + foot +
    main.map(function (x) { return one(x, "navph", x.s); }).join("") +
    '<button type="button" class="navph' + (moreOn || S.navMore ? " on" : "") + '" aria-expanded="' + !!S.navMore + '" onclick="event.stopPropagation();S.navMore=!S.navMore;navPaint()">' + navSvg("more") + "<span>More</span></button>" +
    (S.navMore ? '<div class="navmore">' + rest.map(function (x) { return one(x, "navi", x.t); }).join("") + "</div>" : "");
}
function navPaint() {
  const on = !!S.cfg.sheetUrl;
  document.body.classList.toggle("hasnav", on);
  let el = document.getElementById("appnav");
  if (!on) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement("nav"); el.id = "appnav"; el.setAttribute("aria-label", "Pages"); document.body.appendChild(el); }
  el.innerHTML = navHtml();
}
document.addEventListener("click", function (e) {
  if (S.navMore && !(e.target.closest && e.target.closest("#appnav"))) { S.navMore = false; navPaint(); }
});

/* ---------- accuracy of one saved report: the scan against what was saved ---------- */
function accOf(scanned, R, readBy) {
  const norm = function (v) { v = v == null ? "" : String(v); return v === UNREAD_IN ? "" : v.replace(/\s+/g, " ").trim(); };
  const same = function (a, b) { return a.toLowerCase() === b.toLowerCase(); };
  let fields = 0, wrong = 0, missed = 0;
  const changes = [], before = {};
  REG_KEYS.forEach(function (k) {
    const f = FIELD[k]; if (!f) return;
    const a = norm(scanned[k]), b = norm(R[k]);
    before[f.h] = a;
    if (!a && !b) return;
    fields++;
    if (a && same(a, b)) return;
    if (!a) missed++; else wrong++;
    if (changes.length < 80) changes.push({ k: k, h: f.h, from: a.slice(0, 200), to: b.slice(0, 200) });
  });
  return { fields: fields, wrong: wrong, missed: missed, changes: changes, scanned: before, readBy: readBy || {}, app: APP_VERSION };
}

/* ---------- shared bits ---------- */
const BOOK_PERIODS = [["24h", "Last 24 h", 1], ["7d", "7 days", 7], ["31d", "31 days", 31], ["365d", "1 year", 365]];
const THINK_WORD = { minimal: "Minimal", low: "Low", medium: "Medium", high: "High", auto: "Model's own", none: "None (refused)" };
function bookSince(p) { const d = (BOOK_PERIODS.filter(function (x) { return x[0] === p; })[0] || BOOK_PERIODS[1])[2]; return new Date(Date.now() - d * 86400000 + 330 * 60000).toISOString().replace("T", " ").slice(0, 19); }
function bookWord(p) { return ((BOOK_PERIODS.filter(function (x) { return x[0] === p; })[0]) || BOOK_PERIODS[1])[1].toLowerCase(); }
function kTok(n) { n = Number(n) || 0; return n >= 1e6 ? (n / 1e6).toFixed(2) + " M" : n >= 1000 ? (n / 1000).toFixed(1) + " k" : String(Math.round(n)); }
function rs(n) { return n == null || !isFinite(n) ? "—" : "₹" + (n >= 100 ? Math.round(n).toLocaleString("en-IN") : n.toFixed(2)); }
function pct(a, b) { return b ? (Math.round(a * 1000 / b) / 10) + "%" : "—"; }
function periodChips(book, fn) {
  return '<div class="btns">' + BOOK_PERIODS.map(function (x) { return '<button type="button" class="b sm' + (S.books[book].period === x[0] ? " on" : "") + '" onclick="S.books.' + book + ".period='" + x[0] + "';render()\">" + x[1] + "</button>"; }).join("") +
    '<button class="b sm" onclick="' + fn + '(true)" ' + (S.books[book].busy ? "disabled" : "") + ">" + (S.books[book].busy ? "Loading…" : "Refresh") + "</button></div>";
}
function bookOpen(step, load) { if (!leaveOk()) return; S.cur = null; S.step = step; render(); load(false); try { window.scrollTo(0, 0); } catch (e) {} }

/* ---------- costs and thinking ---------- */
function openCosts() { bookOpen("costs", loadCosts); }
async function loadCosts(force) {
  const C = S.books.costs;
  if (C.busy || (!force && C.rows && Date.now() - C.at < 60000)) return;
  C.busy = true; C.err = ""; render();
  try { const j = await sheetApi("echoCostList", { days: 365 }, 45000); Object.assign(C, { rows: j.rows, cases: j.cases, prices: j.prices, think: j.think, keyShared: j.keyShared, at: Date.now() }); }
  catch (e) { C.err = String(e.message || e); }
  C.busy = false; render();
}
function priceOf(P, model) { const m = (P && P.models) || {}; return m[model] || m["*"] || null; }
function rowRs(P, r) { const p = priceOf(P, r.model); return p ? (r.in * p.in + (r.answer + r.thinking) * p.out) / 1e6 * (r.route === "half" ? (Number(P.half) || 0.5) : 1) : 0; }
async function queueSet(on) {
  try { const j = await sheetApi("echoQueueSet", { on: !!on }); if (S.home.status) S.home.status.queue = j.queue; flash("ok", on ? "Automatic runs will use Google’s half-price queue." : "Every page will be read at once, at the full price."); }
  catch (e) { flash("err", "Could not change it: " + (e.message || e)); }
  render();
}
function viewCosts() {
  const C = S.books.costs, since = bookSince(C.period);
  let h = '<div class="card books"><h2>Echo costs &amp; thinking</h2><p class="hint">Every request the echo scanner sent to Gemini, with Google’s own token count. Kept apart from the CAG · PTCA scanner’s costs (its own tab, <b>Echo costs</b>, its own key and its own thinking level).</p>' +
    periodChips("costs", "loadCosts");
  if (C.err) h += '<div class="warn err">' + esc(C.err) + "</div>";
  if (C.keyShared) h += '<div class="warn">Echo is still using the CAG · PTCA scanner’s Gemini key, so its requests count against that key’s limits and bill. Add <b>ECHO_GEMINI_KEY</b> (a key from a Google Cloud project of its own) in the script properties to separate them.</div>';
  h += thinkHtml();
  if (!C.rows) return h + (C.busy ? '<p class="hint">Loading…</p>' : "") + "</div>";
  const rows = C.rows.filter(function (r) { return r.t >= since; }), cases = (C.cases || []).filter(function (c) { return c.t >= since; });
  let tot = 0, tin = 0, tout = 0, tth = 0, half = 0;
  rows.forEach(function (r) { tot += rowRs(C.prices, r); tin += r.in; tout += r.answer; tth += r.thinking; if (r.route === "half") half++; });
  const per = cases.length ? tot / cases.length : null;
  h += '<div class="tiles4"><div><b>' + rs(tot) + "</b><span>" + esc(bookWord(C.period)) + " · " + rows.length + " requests</span></div>" +
    "<div><b>" + cases.length + "</b><span>echoes scanned</span></div>" +
    "<div><b>" + rs(per) + "</b><span>per echo (front + back)</span></div>" +
    "<div><b>" + pct(half, rows.length) + "</b><span>of pages read in Google’s half-price queue</span></div>" +
    "<div><b>" + kTok(tout + tth) + "</b><span>tokens out (" + kTok(tth) + " thinking) · " + kTok(tin) + " in</span></div></div>";
  // by model and thinking
  const g = {};
  rows.forEach(function (r) { const k = r.model + "|" + r.think + "|" + r.route; const x = g[k] = g[k] || { model: r.model, think: r.think, route: r.route, n: 0, ok: 0, in: 0, ans: 0, th: 0, rs: 0 }; x.n++; if (r.res === "read") x.ok++; x.in += r.in; x.ans += r.answer; x.th += r.thinking; x.rs += rowRs(C.prices, r); });
  const gl = Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.n - a.n; });
  h += '<h3>Per page, by model, thinking and route</h3><div class="tblwrap"><table class="tbl"><tr><th>Model</th><th>Thinking</th><th>Route</th><th>Requests</th><th>Tokens in</th><th>Answer</th><th>Thinking</th><th>Per page</th><th>Total</th></tr>' +
    (gl.length ? gl.map(function (x) { return "<tr><td>" + esc(modelShort(x.model)) + "</td><td>" + esc(THINK_WORD[x.think] || x.think || "—") + "</td><td>" + (x.route === "half" ? "Half-price queue" : "Read at once") + "</td><td>" + x.n + (x.ok < x.n ? ' <span class="hint">(' + (x.n - x.ok) + " failed)</span>" : "") + "</td><td>" + kTok(x.in / x.n) + "</td><td>" + kTok(x.ans / x.n) + "</td><td>" + kTok(x.th / x.n) + "</td><td>" + rs(x.rs / x.n) + "</td><td>" + rs(x.rs) + "</td></tr>"; }).join("")
      : '<tr><td colspan="9" class="hint">No requests in ' + esc(bookWord(C.period)) + ".</td></tr>") + "</table></div>";
  // what it would cost
  const perEcho = per != null ? per : null;
  h += '<h3>What it comes to</h3><div class="row" style="align-items:flex-end"><label class="fld" style="flex:0 1 160px"><span>Echoes a day</span><input type="number" min="1" max="500" value="' + esc(C.perDay) + '" oninput="S.books.costs.perDay=Number(this.value)||0;document.getElementById(\'costProj\').innerHTML=costProjHtml()"></label></div>' +
    '<p class="hint" id="costProj">' + costProjHtml(perEcho) + "</p>";
  h += pricesHtml(rows);
  return h + "</div>";
}
function costProjHtml(perEcho) {
  const C = S.books.costs;
  if (perEcho == null) {
    const since = bookSince(C.period), rows = (C.rows || []).filter(function (r) { return r.t >= since; }), cases = (C.cases || []).filter(function (c) { return c.t >= since; });
    perEcho = cases.length ? rows.reduce(function (a, r) { return a + rowRs(C.prices, r); }, 0) / cases.length : null;
  }
  if (perEcho == null) return "Once some echoes have been scanned, this shows what a day, a month and a year of them cost at that rate.";
  const d = Number(C.perDay) || 0;
  return "At " + rs(perEcho) + " an echo: <b>" + rs(perEcho * d) + "</b> a day, <b>" + rs(perEcho * d * 30) + "</b> a month, <b>" + rs(perEcho * d * 365) + "</b> a year for " + d + " echoes a day.";
}
function thinkHtml() {
  const C = S.books.costs, T = C.think, cur = T ? T.level : "low";
  const btn = function (k) { return '<button type="button" class="b sm' + (cur === k ? " on" : "") + '" onclick="echoThinkSet(\'' + k + '\')" ' + (C.thinkBusy || !T || !S.cfg.editKey ? "disabled" : "") + ">" + THINK_WORD[k] + "</button>"; };
  return '<div class="thinkbox"><h3>Thinking (echo only)</h3><p class="hint">How long Gemini reasons before it answers. Thinking is billed as output, so it is most of the cost at the higher levels. <b>Low</b> is the default. If the accuracy page shows readings coming back wrong, try a higher level here. It applies from the next page read, on the sheet and on every phone, and does not change the CAG · PTCA scanner’s setting.</p>' +
    '<div class="btns">' + ["minimal", "low", "medium", "high", "auto"].map(btn).join("") + "</div>" +
    '<p class="hint">Now: <b>' + esc(THINK_WORD[cur] || cur) + "</b>" + (T && T.at ? " · set " + esc(String(T.at).slice(0, 16)) + (T.by ? " by " + esc(T.by) : "") : T ? " · the default" : " · loading…") +
    (T && T.refused && T.refused.length ? " · sent without it (the model refuses the setting): " + esc(T.refused.join(", ")) : "") + ". Compare levels on the <a href=\"#\" onclick=\"openAccuracy();return false\">accuracy page</a>.</p></div>";
}
async function echoThinkSet(level) {
  const C = S.books.costs;
  C.thinkBusy = true; render();
  try { const j = await sheetApi("echoThinkSet", { level: level, by: S.cfg.userName || "" }); C.think = j.think; flash("ok", j.said); }
  catch (e) { flash("err", "Could not change the thinking level: " + (e.message || e)); }
  C.thinkBusy = false; render();
}
function pricesHtml(rows) {
  const C = S.books.costs, P = C.prices || { models: {} };
  const E = C.edit = C.edit || { models: JSON.parse(JSON.stringify(P.models || {})) };
  const keys = ["*"];
  rows.forEach(function (r) { if (r.model && keys.indexOf(r.model) < 0) keys.push(r.model); });
  Object.keys(E.models).forEach(function (m) { if (keys.indexOf(m) < 0) keys.push(m); });
  return '<h3>Prices</h3><p class="hint">₹ per million tokens. Until echo has a bill of its own these are the CAG · PTCA scanner’s rates from the Google bill of 17–20 Nov 2026 (Gemini 3.8 Flash). Thinking is billed as output. A page read in Google’s half-price queue costs ' + Math.round((Number(P.half) || 0.5) * 100) + '% of these.</p>' +
    '<div class="tblwrap"><table class="tbl"><tr><th>Model</th><th>₹ / M in</th><th>₹ / M out</th></tr>' +
    keys.map(function (m) { const x = E.models[m] || {}; return "<tr><td>" + (m === "*" ? "Any other model" : esc(modelShort(m))) + '</td><td><input type="number" min="0" step="0.01" value="' + (x.in != null ? esc(x.in) : "") + '" oninput="priceEdit(\'' + arg(m) + "','in',this.value)\" " + (S.cfg.editKey ? "" : "disabled") + '></td><td><input type="number" min="0" step="0.01" value="' + (x.out != null ? esc(x.out) : "") + '" oninput="priceEdit(\'' + arg(m) + "','out',this.value)\" " + (S.cfg.editKey ? "" : "disabled") + "></td></tr>"; }).join("") +
    '</table></div><div class="btns"><button class="b sm primary" onclick="pricesSave()" ' + (S.cfg.editKey ? "" : "disabled") + ">Save prices</button></div>" + (P.at ? '<p class="hint">Last set ' + esc(String(P.at).slice(0, 16)) + (P.by ? " by " + esc(P.by) : "") + ".</p>" : "");
}
function priceEdit(m, k, v) { const E = S.books.costs.edit; E.models[m] = E.models[m] || {}; E.models[m][k] = v === "" ? null : Number(v); }
async function pricesSave() {
  const E = S.books.costs.edit, models = {};
  Object.keys(E.models).forEach(function (m) { const x = E.models[m]; if (x && (Number(x.in) || Number(x.out))) models[m] = { in: Number(x.in) || 0, out: Number(x.out) || 0 }; });
  try { const r = await sheetApi("echoCostPricesSet", { prices: { models: models }, by: S.cfg.userName || "" }); S.books.costs.prices = r.prices; S.books.costs.edit = null; flash("ok", "Echo prices saved."); render(); }
  catch (e) { flash("err", "Could not save the prices: " + (e.message || e)); }
}

/* ---------- accuracy ---------- */
function openAccuracy() { bookOpen("accuracy", loadAccuracy); }
async function loadAccuracy(force) {
  const A = S.books.acc;
  if (A.busy || (!force && A.rows && Date.now() - A.at < 60000)) return;
  A.busy = true; A.err = ""; render();
  try { const j = await sheetApi("echoAccList", { days: 800 }, 45000); A.rows = j.rows; A.at = Date.now(); }
  catch (e) { A.err = String(e.message || e); }
  A.busy = false; render();
}
function viewAccuracy() {
  const A = S.books.acc, since = bookSince(A.period);
  let h = '<div class="card books"><h2>Echo scan accuracy</h2><p class="hint">Each saved echo report is compared with what the scanner read. <b>Wrong</b>: a value the scanner read that the resident changed or deleted. <b>Missed</b>: a value the scanner left blank that the resident filled in. Counted over the fields filled in either version. Each report is credited to the model and thinking level that read it, and saving a report again updates its own count.</p>' +
    periodChips("acc", "loadAccuracy");
  if (A.err) h += '<div class="warn err">' + esc(A.err) + "</div>";
  if (!A.rows) return h + (A.busy ? '<p class="hint">Loading…</p>' : "") + "</div>";
  const rows = A.rows.filter(function (r) { return r.t >= since; });
  let n = 0, w = 0, m = 0;
  rows.forEach(function (r) { n += r.fields; w += r.wrong; m += r.missed; });
  const clean = rows.filter(function (r) { return !r.wrong && !r.missed; }).length;
  h += '<div class="tiles4"><div><b>' + rows.length + "</b><span>reports checked and saved</span></div><div><b>" + pct(w + m, n) + "</b><span>of " + n + " fields changed by the resident</span></div>" +
    "<div><b>" + pct(w, n) + " · " + pct(m, n) + "</b><span>wrong · missed</span></div><div><b>" + pct(clean, rows.length) + "</b><span>saved with no change at all</span></div></div>";
  const g = {};
  rows.forEach(function (r) { const k = r.models + "|" + r.think + "|" + r.route; const x = g[k] = g[k] || { models: r.models, think: r.think, route: r.route, cases: 0, n: 0, w: 0, m: 0 }; x.cases++; x.n += r.fields; x.w += r.wrong; x.m += r.missed; });
  h += '<h3>By model, thinking and route</h3><div class="tblwrap"><table class="tbl"><tr><th>Read by</th><th>Thinking</th><th>Route</th><th>Reports</th><th>Changed</th><th>Wrong</th><th>Missed</th></tr>' +
    (Object.keys(g).length ? Object.keys(g).map(function (k) { const x = g[k]; return "<tr><td>" + esc(String(x.models).split(", ").map(modelShort).join(", ") || "—") + "</td><td>" + esc(THINK_WORD[x.think] || x.think || "—") + "</td><td>" + (x.route === "half" ? "Half-price queue" : x.route === "direct" ? "Read at once" : "—") + "</td><td>" + x.cases + "</td><td><b>" + pct(x.w + x.m, x.n) + "</b></td><td>" + pct(x.w, x.n) + "</td><td>" + pct(x.m, x.n) + "</td></tr>"; }).join("")
      : '<tr><td colspan="7" class="hint">No saved scanned reports in ' + esc(bookWord(A.period)) + ".</td></tr>") + "</table></div>";
  const fx = {};
  rows.forEach(function (r) { (r.changes || []).forEach(function (c) { const x = fx[c.h] = fx[c.h] || { h: c.h, w: 0, m: 0, eg: null }; if (c.from) x.w++; else x.m++; if (!x.eg && c.from) x.eg = c; }); });
  const fl = Object.keys(fx).map(function (k) { return fx[k]; }).sort(function (a, b) { return (b.w + b.m) - (a.w + a.m); }).slice(0, 15);
  h += '<h3>Fields corrected most</h3><div class="tblwrap"><table class="tbl"><tr><th>Field</th><th>Wrong</th><th>Missed</th><th>For example</th></tr>' +
    (fl.length ? fl.map(function (x) { return "<tr><td>" + esc(x.h) + "</td><td>" + x.w + "</td><td>" + x.m + "</td><td>" + (x.eg ? '<span class="was">' + esc(x.eg.from) + "</span> → " + esc(x.eg.to || "(deleted)") : "—") + "</td></tr>"; }).join("")
      : '<tr><td colspan="4" class="hint">Nothing corrected yet.</td></tr>') + "</table></div>";
  h += '<h3>Latest saves</h3><div class="tblwrap"><table class="tbl"><tr><th>Echo No</th><th>Saved</th><th>By</th><th>Changed</th><th>What changed</th></tr>' +
    rows.slice().sort(function (a, b) { return a.t < b.t ? 1 : -1; }).slice(0, 40).map(function (r) {
      return "<tr><td>" + esc(r.echoNo) + "</td><td>" + esc(niceTime(r.t)) + "</td><td>" + esc(r.by || "") + "</td><td>" + pct(r.wrong + r.missed, r.fields) + '</td><td class="wrapcell">' +
        ((r.changes || []).slice(0, 4).map(function (c) { return "<b>" + esc(c.h) + "</b> " + (c.from ? '<span class="was">' + esc(c.from) + "</span> → " : "+ ") + esc(c.to || "(deleted)"); }).join(" · ") || '<span class="hint">no change</span>') + "</td></tr>";
    }).join("") + "</table></div>";
  return h + "</div>";
}

/* ---------- training data ---------- */
function openTraining() { bookOpen("training", loadTraining); }
async function loadTraining(force) {
  const T = S.books.train;
  if (T.busy || (!force && T.rows && Date.now() - T.at < 60000)) return;
  T.busy = true; T.err = ""; render();
  try { const j = await sheetApi("echoTrainList", {}, 45000); T.rows = j.rows; T.info = j.train; T.at = Date.now(); }
  catch (e) { T.err = String(e.message || e); }
  T.busy = false; render();
}
async function trainSet(on) {
  try { const j = await sheetApi("echoTrainSet", { on: !!on }); S.books.train.info = j.train; flash("ok", on ? "Training copies are being kept again." : "No more training copies will be made (those already made stay)."); }
  catch (e) { flash("err", "Could not change it: " + (e.message || e)); }
  render();
}
async function trainExport() {
  const T = S.books.train;
  T.exporting = true; render();
  try {
    const j = await sheetApi("echoTrainList", { labels: true }, 90000);
    const lines = (j.rows || []).filter(function (r) { return r.labels; }).map(function (r) { return JSON.stringify(Object.assign({ folder: r.folder }, r.labels)); });
    saveBlob(new TextEncoder().encode(lines.join("\n") + "\n"), "application/x-ndjson", "echo_training_labels_" + new Date().toISOString().slice(0, 10) + ".jsonl");
    flash("ok", lines.length + " labelled reports downloaded.");
  } catch (e) { flash("err", "Could not download the labels: " + (e.message || e)); }
  T.exporting = false; render();
}
function viewTraining() {
  const T = S.books.train, I = T.info || (S.home.status && S.home.status.train) || null;
  let h = '<div class="card books"><h2>Echo training data</h2><p class="hint">Every scanned echo report that a resident checks and saves adds one example. Its front and back page images and a <b>labels.json</b> go to the <b>Echo training data</b> folder in “Echo scans”. The labels hold the checked values beside what the scanner read. These examples are the material for teaching a model of our own to read the proforma <b>offline, without Gemini</b>, kept apart from the CAG · PTCA scanner’s training data. Nothing is trained yet. This collects the examples.</p>' +
    '<div class="btns"><button class="b sm" onclick="loadTraining(true)" ' + (T.busy ? "disabled" : "") + ">" + (T.busy ? "Loading…" : "Refresh") + "</button>" +
    '<button class="b sm primary" onclick="trainExport()" ' + (T.exporting || !(T.rows && T.rows.length) ? "disabled" : "") + ">" + (T.exporting ? "Preparing…" : "Download all labels (.jsonl)") + "</button>" +
    (I && I.folderUrl ? '<a class="b sm" href="' + esc(I.folderUrl) + '" target="_blank" rel="noopener">Open the folder in Drive</a>' : "") + "</div>";
  if (T.err) h += '<div class="warn err">' + esc(T.err) + "</div>";
  if (I) h += '<div class="tiles4"><div><b>' + (I.cases || 0) + "</b><span>labelled echo reports</span></div><div><b>" + (I.off ? "Off" : "On") + "</b><span>" + (I.off ? "no copies are being made" : "each save adds its pages") + "</span></div></div>" +
    '<div class="btns">' + (I.off ? '<button class="b sm" onclick="trainSet(true)" ' + (S.cfg.editKey ? "" : "disabled") + ">Turn training copies on</button>" : '<button class="b sm" onclick="if(confirm(\'Stop keeping training copies of saved echo reports?\'))trainSet(false)" ' + (S.cfg.editKey ? "" : "disabled") + ">Turn training copies off</button>") + "</div>";
  if (!T.rows) return h + (T.busy ? '<p class="hint">Loading…</p>' : "") + "</div>";
  h += '<h3>Latest examples</h3><div class="tblwrap"><table class="tbl"><tr><th>Echo No</th><th>Saved</th><th>Pages</th><th>Fields</th><th>Changed by resident</th><th></th></tr>' +
    (T.rows.length ? T.rows.slice().reverse().slice(0, 60).map(function (r) { return "<tr><td>" + esc(r.echoNo) + "</td><td>" + esc(niceTime(r.t)) + "</td><td>" + r.pages + "</td><td>" + r.fields + "</td><td>" + r.pct + "%</td><td>" + (r.folder ? '<a href="' + esc(r.folder) + '" target="_blank" rel="noopener">folder</a>' : "") + "</td></tr>"; }).join("")
      : '<tr><td colspan="6" class="hint">None yet — the first saved scanned report adds one.</td></tr>') + "</table></div>";
  return h + "</div>";
}
