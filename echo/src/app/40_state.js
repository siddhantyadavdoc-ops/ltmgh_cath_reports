
/* ============================================================
   State, storage and the shared sheet
   ============================================================ */
const APP_VERSION = "13.81";          // one release with the CAG · PTCA scanner: index.html, echo.html, Code.gs and Echo.gs
const LS_CATH = "cag2.config.gemini.v2";   // the CAG · PTCA scanner's settings: the same sheet URL, edit key and name
const LS_CFG = "echo.cfg.v1", LS_DRAFTS = "echo.drafts.v1", LS_SHARED = "echo.shared.v1";
const IMG_SIZES = [{ px: 2200, label: "High — 2200 px" }, { px: 1800, label: "Standard — 1800 px" }, { px: 1400, label: "Economy — 1400 px" }];

const S = {
  step: "home",
  cfg: { sheetUrl: "", editKey: "", userName: "", imgMax: 1800, promptSent: "", sheetWebUrl: "" },
  // the front screen: what the scanner has read, what waits, what failed
  home: { cases: null, pages: null, status: null, canEdit: false, busy: false, running: false, err: "", at: 0, tab: "check", q: "", opening: "", needsKey: false },
  cur: null,                 // the report open on the review screen
  reg: { q: "", date: "", list: null, total: 0, busy: false, err: "", opening: "", dl: "", dayBusy: false, word: null, wordBusy: "" },
  up: { items: [], seq: 0, busy: false, msg: "", err: "" },
  shared: { letterhead: null, loaded: false, at: 0, status: "", pushing: false },
  err: "", ok: "", log: [],
};

const esc = function (s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
};
/* a value inside a quoted argument of an inline handler */
const arg = function (s) { return esc(String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/'/g, "\\'")); };

function loadLocal() {
  try { const c = localStorage.getItem(LS_CFG); if (c) Object.assign(S.cfg, JSON.parse(c)); } catch (e) {}
  if (!(S.cfg.imgMax > 0)) S.cfg.imgMax = 1800;
  ["sheetUrl", "editKey", "userName", "promptSent", "sheetWebUrl"].forEach(function (k) { if (typeof S.cfg[k] !== "string") S.cfg[k] = ""; });
  // one app, one sheet: the URL, key and name are the CAG · PTCA scanner's (whichever page set them last)
  try { const c = JSON.parse(localStorage.getItem(LS_CATH) || "null"); if (c) CATH_SHARED.forEach(function (k) { if (typeof c[k] === "string" && c[k]) S.cfg[k] = c[k]; }); } catch (e) {}
  try { const s = localStorage.getItem(LS_SHARED); if (s) { const o = JSON.parse(s); if (o && typeof o.letterhead === "string") S.shared.letterhead = o.letterhead; } } catch (e) {}
  // a shared link (#sheet=…) sets the sheet on this device
  try {
    const h = new URLSearchParams(String(location.hash || "").replace(/^#/, ""));
    if (h.get("sheet")) { S.cfg.sheetUrl = h.get("sheet"); saveCfg(); }
    if (h.get("view") === "reports") S.step = "reports";
    if (h.has("sheet") || h.has("view")) history.replaceState(null, "", location.pathname + location.search);
  } catch (e) {}
}
const CATH_SHARED = ["sheetUrl", "editKey", "userName", "sheetWebUrl"];
function saveCfg() {
  try { localStorage.setItem(LS_CFG, JSON.stringify(S.cfg)); } catch (e) {}
  try {
    const c = JSON.parse(localStorage.getItem(LS_CATH) || "{}") || {};
    CATH_SHARED.forEach(function (k) { c[k] = S.cfg[k] || ""; });
    localStorage.setItem(LS_CATH, JSON.stringify(c));
  } catch (e) {}
}
/* the one web-app URL, with ?app=echo: Code.gs hands these requests to Echo.gs */
function echoUrl(u) { u = String(u || "").trim(); return u + (u.indexOf("?") >= 0 ? "&" : "?") + "app=echo"; }
function addLog(kind, what, detail) {
  S.log.push({ t: new Date().toLocaleTimeString(), kind: kind, what: what, detail: String(detail == null ? "" : detail).slice(0, 1500) });
  if (S.log.length > 60) S.log = S.log.slice(-60);
}
function flash(kind, msg) {
  S[kind] = msg;
  const el = document.getElementById("banners");
  if (el) el.innerHTML = bannersHtml(); else render();
  setTimeout(function () { if (S[kind] === msg) { S[kind] = ""; const e2 = document.getElementById("banners"); if (e2) e2.innerHTML = bannersHtml(); } }, kind === "err" ? 11000 : 6500);
}
function bannersHtml() {
  return (S.err ? '<div class="warn err">' + esc(S.err) + "</div>" : "") + (S.ok ? '<div class="warn okmsg">' + esc(S.ok) + "</div>" : "");
}
function saveBlob(bytes, mime, fname) {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = fname;
  document.body.appendChild(a); a.click();
  setTimeout(function () { try { document.body.removeChild(a); URL.revokeObjectURL(url); } catch (e) {} }, 1500);
}
function b64ToBlob(b64, mime) {
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new Blob([out], { type: mime || "application/octet-stream" });
}
const MONTHS3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/* a time the sheet wrote (India time, "2026-11-11 10:30") → "11 Nov 10:30" */
function niceTime(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(String(s || ""));
  if (!m) return String(s || "");
  return Number(m[3]) + " " + MONTHS3[Number(m[2]) - 1] + " " + m[4];
}
/* an instant (ISO, UTC) → the same style, on this device's clock */
function niceInstant(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const p = function (n) { return n < 10 ? "0" + n : String(n); };
  return d.getDate() + " " + MONTHS3[d.getMonth()] + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}
function todayLoose() { const d = new Date(); const p = function (n) { return n < 10 ? "0" + n : String(n); }; return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + String(d.getFullYear()).slice(2); }
function verCmp(a, b) {
  const pa = String(a || "0").split(".").map(Number), pb = String(b || "0").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
/* which Gemini model read a page: "gemini-3.8-flash" → "3.8 Flash", coloured by kind */
function modelShort(id) {
  const m = /^gemini-(\d+(?:\.\d+)?)-(ultra|pro|flash-lite|flash)(?:-(preview|exp))?/.exec(String(id || ""));
  if (!m) return String(id || "");
  return m[1] + " " + { ultra: "Ultra", pro: "Pro", flash: "Flash", "flash-lite": "Flash-Lite" }[m[2]] + (m[3] ? " " + m[3] : "");
}
function modelColour(id) { return /flash-lite/.test(id) ? "#b45309" : /flash/.test(id) ? "#0f766e" : /pro|ultra/.test(id) ? "#6d28d9" : "#5f6470"; }
function readByChips(rb) {
  rb = rb || {};
  const f = rb.front || "", b = rb.back || "";
  if (!f && !b) return "";
  const chip = function (id, word) { return '<span class="rb" style="background:' + modelColour(id) + '" title="' + esc(id) + '">' + esc(modelShort(id)) + (word ? " <i>" + word + "</i>" : "") + "</span>"; };
  return '<span class="readby"><span class="rbl">Read by</span>' + (f && b && f !== b ? chip(f, "front") + chip(b, "back") : chip(f || b, f && b ? "" : f ? "front" : "back")) + "</span>";
}

/* ---------- the department's Google Sheet, through its Apps Script web app ----------
   Requests are plain-text POSTs, so the browser sends them without a
   preflight (which Apps Script cannot answer). */
async function sheetApi(action, payload, ms) {
  if (!S.cfg.sheetUrl) throw new Error("No Google Sheet web-app URL is set in Settings.");
  const bad = sheetUrlProblem(S.cfg.sheetUrl);
  if (bad) throw new Error(bad);
  const body = JSON.stringify(Object.assign({ action: action, key: S.cfg.editKey || "" }, payload || {}));
  const ctrl = new AbortController();
  const t = setTimeout(function () { ctrl.abort(); }, ms || 30000);
  let res, text;
  try {
    res = await fetch(echoUrl(S.cfg.sheetUrl), { method: "POST", body: body, signal: ctrl.signal });
    text = await res.text();
  } catch (e) {
    const msg = /abort/i.test(String(e && e.name)) ? "The sheet did not answer in time — check the connection and try again."
      : "Could not reach the sheet. If the internet is fine, the web app’s “Who has access” is not set to Anyone — open Deploy → Manage deployments → pencil, set it to Anyone, choose Version: New version, Deploy.";
    addLog("error", action, msg);
    throw new Error(msg);
  } finally { clearTimeout(t); }
  let j;
  try { j = JSON.parse(text); } catch (e) {
    addLog("error", action, text.slice(0, 300));
    throw new Error("The sheet answered with something other than data — its script is older than this app (" + APP_VERSION + "); it updates with the next deploy from GitHub.");
  }
  if (!j || j.ok !== true) { addLog("error", action, (j && j.error) || text.slice(0, 300)); throw new Error((j && j.error) || "the sheet refused the request"); }
  return j;
}
async function testSheet() {
  const el = document.getElementById("sheetTest");
  const say = function (t, badness) { if (el) { el.textContent = t; el.style.color = badness ? "#c00000" : "var(--live)"; } };
  const p = sheetUrlProblem(S.cfg.sheetUrl);
  if (p) { say(p, true); return; }
  say("Testing…");
  try {
    const j = await sheetApi("whoami");
    const sc = j.scanner;
    say("Connected. This device can " + (j.canEdit ? "save and edit" : j.canView ? "view only" : "do nothing until a key is entered") + ". Sheet script: release " + (j.release || j.v) +
      (verCmp(j.release, APP_VERSION) < 0 ? " — older than this app (" + APP_VERSION + "); it updates with the next deploy from GitHub." : ".") +
      (sc ? (sc.scheduled ? " Scanner: on, every " + sc.everyMin + " min." : " Scanner: not set up (run setupEchoScanner in the script).") +
        (sc.keySet ? "" : " No GEMINI_KEY in the script properties.") + (sc.editKeySet ? "" : " No EDIT_KEY is set — anyone with the URL can change the registry.") : ""));
  } catch (e) { say(e.message || String(e), true); }
}

/* ---------- settings shared by every device (the letterhead's doctors) ---------- */
async function loadShared(force) {
  if (!S.cfg.sheetUrl) return false;
  if (!force && S.shared.loaded && Date.now() - S.shared.at < 10 * 60000) return true;
  try {
    const j = await sheetApi("settingsGet");
    const lh = j.settings && typeof j.settings.letterhead === "string" ? j.settings.letterhead : "";
    S.shared.letterhead = lh; S.shared.loaded = true; S.shared.at = Date.now();
    S.shared.status = j.updatedAt ? "Shared list last changed " + niceTime(j.updatedAt) + (j.by ? " by " + j.by : "") + "." : "";
    try { localStorage.setItem(LS_SHARED, JSON.stringify({ letterhead: lh })); } catch (e) {}
    return true;
  } catch (e) { return false; }
}
let SHARED_PUSH = null;
function letterheadEdit(text) {
  S.shared.letterhead = text;
  try { localStorage.setItem(LS_SHARED, JSON.stringify({ letterhead: text })); } catch (e) {}
  clearTimeout(SHARED_PUSH);
  SHARED_PUSH = setTimeout(letterheadPush, 1500);
  const el = document.getElementById("lhStatus"); if (el) el.textContent = "Saving…";
}
async function letterheadPush() {
  const el = function (t) { const e = document.getElementById("lhStatus"); if (e) e.textContent = t; };
  if (!S.cfg.sheetUrl || !S.cfg.editKey) { el("Kept on this device only (the sheet and the edit key are needed to share it)."); return; }
  try {
    const text = sameText(S.shared.letterhead, DEFAULT_LETTERHEAD) ? "" : S.shared.letterhead;
    await sheetApi("settingsSave", { settings: { letterhead: text }, by: S.cfg.userName || "" });
    S.shared.at = Date.now(); S.shared.loaded = true;
    el("Saved to the sheet — every device prints this letterhead.");
  } catch (e) { el("Could not save to the sheet: " + (e.message || e)); }
}
function letterheadText() { return S.shared.letterhead && String(S.shared.letterhead).trim() ? S.shared.letterhead : DEFAULT_LETTERHEAD; }

/* ---------- drafts kept on this device ---------- */
function drafts() {
  if (!S._drafts) { try { S._drafts = JSON.parse(localStorage.getItem(LS_DRAFTS) || "{}") || {}; } catch (e) { S._drafts = {}; } }
  return S._drafts;
}
function draftOf(caseId) { return drafts()[caseId] || null; }
function draftKeep(caseId, R) {
  const d = drafts();
  d[caseId] = { at: Date.now(), data: JSON.stringify(R) };
  Object.keys(d).sort(function (a, b) { return d[b].at - d[a].at; }).slice(30).forEach(function (k) { delete d[k]; });
  try { localStorage.setItem(LS_DRAFTS, JSON.stringify(d)); } catch (e) {}
}
function draftDrop(caseId) { const d = drafts(); if (d[caseId]) { delete d[caseId]; try { localStorage.setItem(LS_DRAFTS, JSON.stringify(d)); } catch (e) {} } }
function reviveReport(o) {
  const R = blankReport();
  if (o && typeof o === "object") Object.keys(R).forEach(function (k) { if (o[k] != null) R[k] = o[k]; });
  if (!Array.isArray(R._unsure)) R._unsure = [];
  if (!R._notes || typeof R._notes !== "object") R._notes = {};
  FIELDS.forEach(function (f) { R[f.k] = R[f.k] == null ? "" : String(R[f.k]); });
  return R;
}

/* ============================================================
   The front screen: what the scanner has read
   ============================================================ */
function go(step) { if (step !== "review" && !leaveOk()) return; S.step = step; render(); try { window.scrollTo(0, 0); } catch (e) {} }
function goHome() { if (!leaveOk()) return; S.cur = null; S.step = "home"; render(); loadHome(false); try { window.scrollTo(0, 0); } catch (e) {} }
async function pushPrompt(force) {
  if (!S.cfg.sheetUrl || !S.cfg.editKey) return false;
  try {
    const j = await sheetApi("echoPrompts", { prompts: { page: PROMPT_PAGE }, appVersion: APP_VERSION, by: S.cfg.userName || "" });
    S.cfg.promptSent = APP_VERSION + "@" + S.cfg.sheetUrl; saveCfg();
    if (S.home.status) { S.home.status.promptVersion = APP_VERSION; S.home.status.promptSentAt = j.sentAt || ""; }
    return true;
  } catch (e) { if (force) S.home.err = "Could not send the reading prompt to the sheet: " + (e.message || e); return false; }
}
async function loadHome(force) {
  const h = S.home;
  if (!S.cfg.sheetUrl || h.busy) return;
  if (!force && h.cases && Date.now() - h.at < 30000) return;
  h.busy = true; h.err = "";
  if (S.step === "home") renderHomeTop();
  try {
    const st = await sheetApi("echoStatus");
    h.status = st; h.canEdit = !!st.canEdit; h.needsKey = false;
    if (st.sheetWebUrl && S.cfg.sheetWebUrl !== st.sheetWebUrl) { S.cfg.sheetWebUrl = st.sheetWebUrl; saveCfg(); }
    // the sheet reads with this app's prompt: sent when it has none, or an older one
    if (st.canEdit && (!st.promptVersion || verCmp(APP_VERSION, st.promptVersion) > 0)) await pushPrompt(false);
    const j = await sheetApi("echoList", {}, 45000);
    h.cases = j.cases || []; h.pages = j.pages || []; h.at = Date.now();
  } catch (e) {
    h.err = /unknown action/i.test(String(e && e.message)) ? "The sheet’s script has no echo part yet — Echo.gs arrives with release " + APP_VERSION + "’s deploy from GitHub."
      : (e.message || String(e));
    if (/needs a key/i.test(h.err)) h.needsKey = true;
  }
  h.busy = false;
  if (S.step === "home") render();
}
async function runNow(caseId) {
  const h = S.home;
  if (h.busy || h.running) return;
  h.running = caseId || true;
  flash("ok", "Scanning now — each page is read in turn, so this can take a few minutes. Keep this screen open.");
  render();
  try {
    const j = await sheetApi("echoRunNow", caseId ? { caseId: caseId } : {}, 330000);
    flash("ok", !j.ran ? "The scanner did not run: " + (j.why || "unknown reason")
      : (j.read || j.cases || j.failed) ? "Done: " + j.read + " page(s) read, " + j.cases + " case(s) ready to check" + (j.failed ? ", " + j.failed + " failed" : "") + (j.why ? " (" + j.why + ")" : ".")
      : "Nothing new to read" + (j.why ? " (" + j.why + ")" : "."));
  } catch (e) { flash("err", "Could not run the scanner: " + (e.message || e)); }
  h.running = false; h.at = 0;
  loadHome(true);
}
async function caseAgain(caseId) {
  if (!confirm("Read this sheet again from scratch? What was read (and any draft) is replaced; the echo number stays.")) return;
  try { await sheetApi("echoRetry", { caseId: caseId, by: S.cfg.userName || "" }); draftDrop(caseId); }
  catch (e) { flash("err", "Could not queue it: " + (e.message || e)); return; }
  runNow(caseId);
}
async function caseDismiss(caseId) {
  if (!confirm("Remove this case from the lists? (Its page images stay in Drive; no registry row is made.)")) return;
  try { await sheetApi("echoMark", { caseId: caseId, mark: "dismissed", by: S.cfg.userName || "" }); draftDrop(caseId); }
  catch (e) { flash("err", "Could not dismiss: " + (e.message || e)); }
  S.home.at = 0; loadHome(true);
}
async function pageAgain(pageId) {
  try { await sheetApi("echoRetry", { pageId: pageId }); flash("ok", "Queued — it is read at the next check, or tap Scan the inbox now."); }
  catch (e) { flash("err", "Could not queue it: " + (e.message || e)); }
  S.home.at = 0; loadHome(true);
}
async function pageClear(pageId) {
  if (!confirm("Clear this page from the list? Its file moves to the inbox’s Failed folder.")) return;
  try { await sheetApi("echoMark", { pageId: pageId, mark: "dismissed" }); }
  catch (e) { flash("err", "Could not clear it: " + (e.message || e)); }
  S.home.at = 0; loadHome(true);
}
async function pageView(pageId) {
  try {
    const j = await sheetApi("echoPageFile", { pageId: pageId }, 120000);
    if (j.removed || j.none) { flash("err", "That file is no longer in Drive."); return; }
    const w = window.open("", "_blank");
    const url = URL.createObjectURL(b64ToBlob(j.b64, j.mime));
    if (w) w.location = url; else flash("err", "Allow pop-ups to view the page, or open it from the Drive folder.");
  } catch (e) { flash("err", "Could not fetch the page: " + (e.message || e)); }
}

/* ============================================================
   The review screen: one report beside its page images
   ============================================================ */
function curDirty() { const c = S.cur; return !!c && JSON.stringify(c.R) !== c.base; }
/* leaving the review screen: a scanned case's changes are kept as a draft on
   this device; an edit of a saved report asks before it is thrown away */
function leaveOk() {
  const c = S.cur;
  if (!c || S.step !== "review" || !curDirty()) return true;
  if (c.caseId && !c.saved) { draftKeep(c.caseId, c.R); return true; }
  return confirm("Leave without saving? The changes you made to this report will be lost.");
}
function newCur(R, o) {
  const c = Object.assign({ R: R, base: JSON.stringify(R), caseId: "", source: "scan", saved: false, status: "", problems: [], pairing: "", readBy: {},
    uploaded: "", scannedAt: "", note: "", filesRemoved: "", imgs: { front: { state: "none" }, back: { state: "none" } }, side: "front", zoom: false,
    draftAt: "", draftBy: "", draftJson: "", saving: "", saveMsg: "", word: null, last: null, paneOpen: true, meta: {}, unsureText: "" }, o || {});
  return c;
}
async function openCase(caseId) {
  if (S.home.opening || S.reg.opening) return;
  if (!leaveOk()) return;
  S.home.opening = caseId; render();
  let j;
  try {
    j = await sheetApi("echoCase", { caseId: caseId }, 45000);
    if (!j.found) throw new Error("this case is no longer in the sheet — refresh the list");
  } catch (e) { S.home.opening = ""; flash("err", "Could not open the case: " + (e.message || e)); render(); return; }
  let R = null, note = "", base = null;
  // the case as it was last left: a draft saved to the sheet (any device) wins over this device's own when newer
  let d = draftOf(caseId);
  if (j.draft && (!d || Number(j.draftMs || 0) >= Number(d.at || 0))) d = { at: Number(j.draftMs || 0), data: j.draft, shared: true };
  if (d && j.status !== "saved") {
    try {
      R = reviveReport(JSON.parse(d.data));
      note = d.shared ? "Showing the draft saved to the sheet" + (j.draftAt ? " on " + niceTime(j.draftAt) : "") + (j.draftBy ? " by " + j.draftBy : "") + "."
        : "Showing this case as you last left it on this device — not yet saved.";
      base = d.shared ? JSON.stringify(R) : JSON.stringify(normalizeReading(j.front, j.back));
    } catch (e) { R = null; }
  }
  let saved = false, meta = {};
  if (!R && j.status === "saved") {
    // checked and saved earlier: the registry row carries the corrections, the raw reading does not
    try {
      const g = await sheetApi("regGet", { echoNo: j.echoNo }, 30000);
      if (g.found) { const got = reportFromFields(g.fields); R = got.R; meta = got.meta; saved = true; note = "This report is saved in the registry. Saving again replaces its row and makes a fresh Word file."; }
    } catch (e) {}
  }
  if (!R) R = normalizeReading(j.front, j.back);
  R.echoNo = j.echoNo || R.echoNo || "";
  const c = newCur(R, { caseId: caseId, source: "scan", saved: saved, status: j.status, problems: j.problems || [], pairing: j.pairing || "", readBy: j.readBy || {},
    uploaded: j.uploaded || "", scannedAt: j.scannedAt || "", note: note, filesRemoved: j.filesRemoved || "",
    draftAt: j.draftAt || "", draftBy: j.draftBy || "", draftJson: j.draft || "", meta: meta, unsureText: meta["Unsure fields"] || "" });
  if (base) { const b = JSON.parse(base); b.echoNo = R.echoNo; c.base = JSON.stringify(b); } else c.base = JSON.stringify(R);
  // what the scanner read, as the report it makes: the accuracy log and the training labels compare the saved report with it
  if (j.front || j.back) { try { c.scanned = normalizeReading(j.front, j.back); } catch (e) { c.scanned = null; } }
  c.imgs.front = { state: j.hasFront && !j.filesRemoved ? "loading" : j.filesRemoved ? "removed" : "none", msg: j.filesRemoved ? "removed from Drive on " + j.filesRemoved : "" };
  c.imgs.back = { state: j.hasBack && !j.filesRemoved ? "loading" : j.filesRemoved ? "removed" : "none", msg: j.filesRemoved ? "removed from Drive on " + j.filesRemoved : "" };
  c.side = j.hasFront ? "front" : "back";
  S.cur = c; S.home.opening = ""; S.step = "review";
  render();
  try { window.scrollTo(0, 0); } catch (e) {}
  loadPage("front"); loadPage("back");
  if (S.home.canEdit && j.status === "scanned") sheetApi("echoMark", { caseId: caseId, mark: "opened", by: S.cfg.userName || "" }).catch(function () {});
}
/* a saved report, from the registry */
async function openReport(echoNo, wordEntry) {
  if (S.reg.opening || S.home.opening) return;
  if (!leaveOk()) return;
  S.reg.opening = echoNo; render();
  let g;
  try {
    g = await sheetApi("regGet", { echoNo: echoNo }, 30000);
    if (!g.found) throw new Error("that report is not in the registry any more");
  } catch (e) { S.reg.opening = ""; flash("err", "Could not open the report: " + (e.message || e)); render(); return; }
  const got = reportFromFields(g.fields), R = got.R;
  const c = newCur(R, { caseId: g.caseId || "", source: wordEntry ? "word" : "registry", saved: true, status: "saved",
    note: wordEntry ? "" : "Editing the saved report. Saving replaces its registry row and makes a fresh Word file; the echo number does not change.",
    readBy: {}, meta: got.meta, unsureText: got.meta["Unsure fields"] || "" });
  if (wordEntry) {
    // the values typed into the Word file are laid over the registry's; nothing is saved until you say so
    c.word = wordChanges(R, wordEntry.values);
    c.word.forEach(function (ch) { R[ch.k] = ch.now; });
  }
  c.imgs.front = { state: g.hasFront ? "loading" : "none" }; c.imgs.back = { state: g.hasBack ? "loading" : "none" };
  c.side = g.hasFront ? "front" : "back";
  if (!g.hasFront && !g.hasBack) c.paneOpen = false;
  S.cur = c; S.reg.opening = ""; S.step = "review";
  render();
  try { window.scrollTo(0, 0); } catch (e) {}
  loadPage("front"); loadPage("back");
}
function newByHand() {
  if (!leaveOk()) return;
  const R = blankReport(); R.date = todayLoose();
  S.cur = newCur(R, { source: "new", note: "A report typed by hand (no scanned sheet). It gets its echo number when it is first saved.", paneOpen: false });
  S.cur.base = JSON.stringify(blankReport());
  S.step = "review"; render();
}
/* one page image for the pane: fetched once, a PDF page drawn here */
async function loadPage(side) {
  const c = S.cur;
  if (!c || c.imgs[side].state !== "loading") return;
  const done = function (o) { if (S.cur !== c) return; c.imgs[side] = o; renderPane(); };
  try {
    const j = await sheetApi("echoPageFile", c.caseId ? { caseId: c.caseId, side: side } : { echoNo: c.R.echoNo, side: side }, 120000);
    if (j.removed) return done({ state: "removed", msg: "removed from Drive " + j.removed });
    if (j.none || !j.b64) return done({ state: "none" });
    if (/pdf/i.test(j.mime || "")) {
      const lib = await loadPdfJs();
      const bin = atob(j.b64), u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const doc = await lib.getDocument({ data: u8 }).promise;
      const page = await doc.getPage(Math.min(doc.numPages, Math.max(1, j.page || 1)));
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 2200 / Math.max(base.width, base.height) });
      const cv = document.createElement("canvas");
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const cx = cv.getContext("2d");
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: cx, viewport: vp }).promise;
      return done({ state: "ok", url: cv.toDataURL("image/jpeg", 0.9), link: j.url || "" });
    }
    done({ state: "ok", url: URL.createObjectURL(b64ToBlob(j.b64, j.mime || "image/jpeg")), link: j.url || "" });
  } catch (e) { done({ state: "err", msg: e.message || String(e) }); }
}
async function rotatePage() {
  const c = S.cur; if (!c) return;
  const im = c.imgs[c.side];
  if (!im || im.state !== "ok") return;
  try {
    const el = await loadImg(im.url);
    im.url = drawScaled(el, 2400, 90).toDataURL("image/jpeg", 0.9);
    renderPane();
  } catch (e) {}
}
function setSide(side) { const c = S.cur; if (!c || c.side === side) return; c.side = side; renderPane(); }
/* typing in a field of the back brings the back's image up, and the other way round */
function sideFor(k) {
  const c = S.cur; if (!c || !FIELD[k]) return;
  const want = FIELD[k].s === "b" ? "back" : "front";
  if (c.side !== want && c.imgs[want].state === "ok") { c.side = want; renderPane(); }
}
function setF(k, v) {
  const c = S.cur; if (!c) return;
  c.R[k] = v;
  if (c.R._unsure.indexOf(k) >= 0) c.R._unsure = c.R._unsure.filter(function (x) { return x !== k; });
  if (c.R._notes[k]) delete c.R._notes[k];
  if (c.last) c.last = null;
  barState();
}
function setFR(k, v) { setF(k, v); render(); }
function clearUnsure() { const c = S.cur; if (c) { c.R._unsure = []; render(); } }
function setNormal(k) { const c = S.cur; if (!c) return; setF(k, V2_NORMAL[k] || ""); const el = document.querySelector('[data-k="' + k + '"]'); if (el) el.value = c.R[k]; hints(); }
/* the final-diagnosis lines the measurements call for, added where the department puts them */
function addDxSuggestions() {
  const c = S.cur;
  if (!c) return;
  const add = dxSuggestions(c.R);
  if (!add.length) return;
  c.R.finalDx = withDxLines(c.R.finalDx, add);
  render();
}
function wilkinsSum() {
  const c = S.cur; if (!c) return;
  const w = ["wilT", "wilM", "wilSv", "wilC"].map(function (k) { return numbersIn(c.R[k])[0]; });
  if (w.some(function (x) { return x == null; })) return;
  setF("wilTotal", String(w.reduce(function (a, b) { return a + b; }, 0)));
  const el = document.querySelector('[data-k="wilTotal"]'); if (el) el.value = c.R.wilTotal;
  hints();
}

async function saveDraft() {
  const c = S.cur;
  if (!c || !c.caseId || c.saving) return;
  draftKeep(c.caseId, c.R);
  if (!S.cfg.sheetUrl || !S.home.canEdit && !S.cfg.editKey) { c.saveMsg = "Kept on this device only (the edit key is needed to save to the sheet)."; barState(); return; }
  const data = JSON.stringify(c.R);
  c.saving = "draft"; barState();
  try {
    const j = await sheetApi("echoDraft", { caseId: c.caseId, draft: data, ms: Date.now(), by: S.cfg.userName || "" }, 30000);
    c.draftAt = j.draftAt || ""; c.draftBy = j.draftBy || ""; c.draftJson = data; c.base = data; c.saveMsg = "";
    flash("ok", "Draft saved to the sheet — any device opens this case the way you left it.");
  } catch (e) { c.saveMsg = "Could not save the draft to the sheet: " + (e.message || e) + " — kept on this device."; }
  c.saving = ""; barState();
}
function reportForWord(R) { const x = JSON.parse(JSON.stringify(R)); return x; }
function downloadWord(R) {
  const bytes = buildReportDocx([reportForWord(R)], { letterhead: letterheadText() });
  saveBlob(bytes, DOCX_MIME, reportFileName(R));
}
/* Save: the registry first (it gives or confirms the echo number), then the Word file with that number on it. */
async function saveReport(andWord) {
  const c = S.cur;
  if (!c || c.saving) return;
  if (!S.cfg.sheetUrl) { flash("err", "Set the Google Sheet web-app URL in Settings first — the registry gives the report its echo number."); return; }
  const R = c.R, I = issuesOf(R);
  const errs = Object.keys(I).filter(function (k) { return I[k].lvl === "err"; });
  if (errs.length) {
    const lines = errs.slice(0, 8).map(function (k) { return "• " + FIELD[k].l + ": " + I[k].msg; });
    if (!confirm("Before this report is saved:\n\n" + lines.join("\n") + (errs.length > 8 ? "\n… and " + (errs.length - 8) + " more" : "") +
      "\n\nSave anyway? (A field the scanner could not read prints as a red blank to fill in by hand.)")) return;
  }
  c.saving = "save"; c.saveMsg = ""; barState();
  // what the scanner had flagged and noted travels with the row; once a report has been saved that record stays as it was
  const flagged = c.saved ? (c.unsureText || "") : unsureText(R);
  const rec = registryRecord(R, { notes: (c.problems || []).length ? c.problems.join(" | ") : ((c.meta || {})["Scanner notes"] || ""), unsure: flagged });
  let j;
  try {
    j = await sheetApi("regSave", { headers: rec.headers, values: rec.values, types: rec.types, caseId: c.caseId || "",
      echoNo: c.saved || c.source !== "scan" ? (R.echoNo || "") : "", dateIso: isoFromLoose(R.date), by: S.cfg.userName || "",
      source: c.source === "word" ? "word" : "app", acc: c.source === "scan" && c.scanned ? accOf(c.scanned, R, c.readBy) : null }, 60000);
  } catch (e) {
    c.saving = ""; c.saveMsg = "Not saved: " + (e.message || e); barState();
    flash("err", "The report was NOT saved: " + (e.message || e) + " Try again — the Word file is made once the registry has it.");
    return;
  }
  R.echoNo = j.echoNo;
  R._unsure = []; c.unsureText = flagged;              // saved = checked: the flags have done their work
  c.saved = true; c.status = "saved"; c.base = JSON.stringify(R); c.saving = ""; c.word = null;
  c.last = { echoNo: j.echoNo, at: j.savedAt, renumberedFrom: j.renumberedFrom || "", dupes: j.dupes || [], replaced: !!j.replaced, word: !!andWord };
  if (c.caseId) draftDrop(c.caseId);
  // the lists on the other screens are stale now
  S.home.at = 0; S.reg.list = null;
  (S.home.cases || []).forEach(function (x) { if (x.caseId === c.caseId) { x.status = "saved"; x.echoNo = j.echoNo; x.name = R.name; x.checkedAt = String(j.savedAt || "").slice(0, 16); x.savedBy = S.cfg.userName || ""; } });
  if (andWord) { try { downloadWord(R); } catch (e) { flash("err", "Saved, but the Word file could not be made: " + (e.message || e)); } }
  render();
  try { window.scrollTo(0, 0); } catch (e) {}
}
function nextToCheck() {
  const c = S.cur;
  const list = (S.home.cases || []).filter(function (x) { return x.status === "scanned" && (!c || x.caseId !== c.caseId); });
  if (!list.length) { goHome(); return; }
  // oldest first: the order the sheets were scanned in
  openCase(list[list.length - 1].caseId);
}

/* ============================================================
   Reports (the registry)
   ============================================================ */
function openReports() { if (!leaveOk()) return; S.cur = null; S.step = "reports"; render(); if (!S.reg.list) loadReports(); try { window.scrollTo(0, 0); } catch (e) {} }
let REG_T = null;
function regTyped(v) { S.reg.q = v; clearTimeout(REG_T); REG_T = setTimeout(loadReports, 500); }
async function loadReports() {
  const g = S.reg;
  if (!S.cfg.sheetUrl) return;
  const asked = g.q + "|" + g.date;
  g.busy = true; g.err = ""; renderRegList();
  try {
    const j = await sheetApi("regSearch", { q: g.q, date: g.date ? isoToLoose(g.date) : "", limit: 80 }, 45000);
    if (asked !== g.q + "|" + g.date) return;                    // an older answer to a query since changed
    g.list = j.cases || []; g.total = j.total || g.list.length;
  } catch (e) { g.err = e.message || String(e); }
  g.busy = false; renderRegList();
}
async function reportWord(echoNo) {
  if (S.reg.dl) return;
  S.reg.dl = echoNo; renderRegList();
  try {
    const g = await sheetApi("regGet", { echoNo: echoNo }, 30000);
    if (!g.found) throw new Error("that report is not in the registry any more");
    downloadWord(reportFromFields(g.fields).R);
  } catch (e) { flash("err", "Could not make the Word file: " + (e.message || e)); }
  S.reg.dl = ""; renderRegList();
}
async function reportRemove(echoNo) {
  if (!confirm("Remove report " + echoNo + " from the registry? Its row is deleted; this cannot be undone.")) return;
  try { await sheetApi("regRemove", { echoNo: echoNo, by: S.cfg.userName || "" }); flash("ok", echoNo + " removed from the registry."); }
  catch (e) { flash("err", e.message || String(e)); }
  loadReports();
}
/* every report of one date in a single Word file, one per page — printed in one go */
async function dayWord() {
  const g = S.reg;
  const el = document.getElementById("dayDate");
  const iso = el ? el.value : "";
  if (!iso) { flash("err", "Choose the date first."); return; }
  g.dayBusy = true; render();
  try {
    const j = await sheetApi("regDay", { date: isoToLoose(iso) }, 60000);
    const list = (j.cases || []).map(function (x) { return reportFromFields(x.fields).R; });
    if (!list.length) throw new Error("no saved report carries the date " + isoToLoose(iso));
    saveBlob(buildReportDocx(list, { letterhead: letterheadText() }), DOCX_MIME, "Echo reports " + isoToLoose(iso).replace(/\//g, "-") + " (" + list.length + ").docx");
    flash("ok", list.length + " report" + (list.length === 1 ? "" : "s") + " of " + isoToLoose(iso) + " in one Word file.");
  } catch (e) { flash("err", "Could not make the day’s file: " + (e.message || e)); }
  g.dayBusy = false; render();
}
/* an edited Word report (or a day's file): what was changed in it, against the registry */
async function readWord(input) {
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;
  const g = S.reg;
  g.wordBusy = "Reading " + file.name + "…"; g.word = null; render();
  try {
    const reports = await parseReportDocx(new Uint8Array(await fileToArrayBuffer(file)));
    const out = [];
    for (let i = 0; i < reports.length; i++) {
      const r = reports[i];
      g.wordBusy = "Comparing " + (r.echoNo || "report " + (i + 1)) + " with the registry…"; render();
      if (!r.echoNo) { out.push({ echoNo: "", name: r.values.name || "", missing: "no echo number in the file" }); continue; }
      let got = null;
      try { got = await sheetApi("regGet", { echoNo: r.echoNo }, 30000); } catch (e) { out.push({ echoNo: r.echoNo, name: r.values.name || "", missing: e.message || String(e) }); continue; }
      if (!got.found) { out.push({ echoNo: r.echoNo, name: r.values.name || "", missing: "not in the registry" }); continue; }
      const R = reportFromFields(got.fields).R;
      out.push({ echoNo: r.echoNo, name: R.name, values: r.values, changes: wordChanges(R, r.values), caseId: got.caseId || "" });
    }
    g.word = { file: file.name, list: out };
  } catch (e) { flash("err", "Could not read that file: " + (e.message || e)); }
  g.wordBusy = ""; render();
}
function wordOpen(i) { const w = S.reg.word; if (!w || !w.list[i] || !w.list[i].values) return; openReport(w.list[i].echoNo, w.list[i]); }
async function wordSaveAll() {
  const w = S.reg.word;
  if (!w) return;
  const todo = w.list.filter(function (x) { return x.changes && x.changes.length && !x.done; });
  if (!todo.length) return;
  if (!confirm("Write the changes of " + todo.length + " report" + (todo.length === 1 ? "" : "s") + " into the registry?")) return;
  for (let i = 0; i < todo.length; i++) {
    const x = todo[i];
    S.reg.wordBusy = "Saving " + x.echoNo + " (" + (i + 1) + " of " + todo.length + ")…"; render();
    try {
      const g = await sheetApi("regGet", { echoNo: x.echoNo }, 30000);
      if (!g.found) throw new Error("not in the registry");
      const got = reportFromFields(g.fields), R = got.R;
      wordChanges(R, x.values).forEach(function (ch) { R[ch.k] = ch.now; });
      const rec = registryRecord(R, { notes: got.meta["Scanner notes"] || "", unsure: got.meta["Unsure fields"] || "" });
      await sheetApi("regSave", { headers: rec.headers, values: rec.values, types: rec.types, echoNo: x.echoNo, caseId: "", dateIso: isoFromLoose(R.date), by: S.cfg.userName || "", source: "word" }, 60000);
      x.done = true;
    } catch (e) { x.failed = e.message || String(e); }
  }
  S.reg.wordBusy = ""; S.reg.list = null; S.home.at = 0;
  const bad = todo.filter(function (x) { return x.failed; }).length;
  flash(bad ? "err" : "ok", (todo.length - bad) + " report" + (todo.length - bad === 1 ? "" : "s") + " updated in the registry" + (bad ? "; " + bad + " could not be saved" : "") + ".");
  render();
}

/* ============================================================
   Upload from this device
   ============================================================ */
function openUpload() { if (!leaveOk()) return; S.cur = null; S.step = "upload"; render(); try { window.scrollTo(0, 0); } catch (e) {} }
function upItemFrom(src, name) {
  const cv = drawScaled(src, S.cfg.imgMax || 1800, 0);
  const url = cv.toDataURL("image/jpeg", 0.85);
  return { id: ++S.up.seq, name: name, b64: url.split(",")[1], thumb: drawScaled(cv, 360, 0).toDataURL("image/jpeg", 0.7), w: cv.width, h: cv.height };
}
async function pickUpload(input) {
  const files = Array.prototype.slice.call(input.files || []);
  input.value = "";
  if (!files.length) return;
  const u = S.up;
  u.err = ""; u.msg = "Preparing the pages…"; u.busy = true; render();
  files.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), undefined, { numeric: true }); });
  for (const file of files) {
    try {
      if (isPdfFile(file)) {
        const lib = await loadPdfJs();
        const doc = await lib.getDocument({ data: new Uint8Array(await fileToArrayBuffer(file)) }).promise;
        for (let i = 1; i <= doc.numPages; i++) {
          u.msg = "Splitting " + file.name + ": page " + i + " of " + doc.numPages + "…"; renderUpMsg();
          const page = await doc.getPage(i);
          const base = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: (S.cfg.imgMax || 1800) / Math.max(base.width, base.height) });
          const cv = document.createElement("canvas");
          cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
          const cx = cv.getContext("2d");
          cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
          await page.render({ canvasContext: cx, viewport: vp }).promise;
          u.items.push(upItemFrom(cv, file.name.replace(/\.pdf$/i, "") + " p" + i + ".jpg"));
        }
      } else {
        const el = await loadImg(URL.createObjectURL(file));
        u.items.push(upItemFrom(el, String(file.name || "photo").replace(/\.[A-Za-z0-9]+$/, "") + ".jpg"));
      }
    } catch (e) { u.err = "Could not use " + file.name + ": " + (e.message || e); }
  }
  u.busy = false; u.msg = ""; render();
}
function upRemove(id) { S.up.items = S.up.items.filter(function (x) { return x.id !== id; }); render(); }
function upMove(id, dir) {
  const a = S.up.items, i = a.findIndex(function (x) { return x.id === id; }), j = i + dir;
  if (i < 0 || j < 0 || j >= a.length) return;
  const t = a[i]; a[i] = a[j]; a[j] = t; render();
}
async function upRotate(id) {
  const it = S.up.items.filter(function (x) { return x.id === id; })[0]; if (!it) return;
  const el = await loadImg("data:image/jpeg;base64," + it.b64);
  const cv = drawScaled(el, S.cfg.imgMax || 1800, 90);
  const url = cv.toDataURL("image/jpeg", 0.85);
  it.b64 = url.split(",")[1]; it.thumb = drawScaled(cv, 360, 0).toDataURL("image/jpeg", 0.7); it.w = cv.width; it.h = cv.height;
  render();
}
function renderUpMsg() { const el = document.getElementById("upMsg"); if (el) el.textContent = S.up.msg; }
async function startUpload() {
  const u = S.up;
  if (u.busy || !u.items.length) return;
  if (!S.cfg.sheetUrl || !S.cfg.editKey) { flash("err", "Uploading needs the Google Sheet URL and the edit key (Settings)."); return; }
  const d = new Date(), p2 = function (n) { return n < 10 ? "0" + n : String(n); };
  const gid = d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + "-" + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds()) + "-" + Math.random().toString(36).slice(2, 6);
  u.busy = true; u.err = ""; render();
  try {
    for (let i = 0; i < u.items.length; i++) {
      u.msg = "Uploading page " + (i + 1) + " of " + u.items.length + "…"; renderUpMsg();
      await sheetApi("echoUpload", { group: gid, seq: i + 1, total: u.items.length, name: u.items[i].name, mime: "image/jpeg", b64: u.items[i].b64, last: i === u.items.length - 1 }, 150000);
    }
    u.msg = "Reading " + u.items.length + " page" + (u.items.length === 1 ? "" : "s") + " — about 10 seconds each. Keep this screen open…"; renderUpMsg();
    const j = await sheetApi("echoRunNow", { group: "u:" + gid }, 330000);
    u.items = []; u.busy = false; u.msg = ""; S.home.at = 0;
    const made = j.made || [];
    if (!j.ran) { flash("ok", "Uploaded. The scanner was busy (" + (j.why || "another scan is running") + ") — the pages are read in the next few minutes and appear under To check."); goHomeFresh(); return; }
    if (made.length === 1) { flash("ok", "Read: " + made[0].echoNo + (made[0].name ? " · " + made[0].name : "") + ". Check it against the sheet."); await loadHomeQuiet(); openCase(made[0].caseId); return; }
    flash(made.length ? "ok" : "err", made.length ? made.length + " cases read — they are under To check." + (j.why ? " (" + j.why + ")" : "")
      : "Uploaded, but no case could be made yet" + (j.why ? ": " + j.why : " — look under Problems / Being read."));
    goHomeFresh();
  } catch (e) {
    u.busy = false; u.msg = "";
    u.err = "Upload stopped: " + (e.message || e) + " Pages already sent are read by the scanner in a few minutes; the rest are still listed here.";
    render();
  }
}
function goHomeFresh() { S.step = "home"; S.home.at = 0; render(); loadHome(true); }
async function loadHomeQuiet() { try { const j = await sheetApi("echoList", {}, 45000); S.home.cases = j.cases || []; S.home.pages = j.pages || []; S.home.at = Date.now(); } catch (e) {} }

/* ---------- settings kept in the sheet's script ---------- */
async function scheduleSet(always) {
  const from = document.getElementById("schFrom"), to = document.getElementById("schTo"), res = document.getElementById("schRes");
  try {
    const j = await sheetApi("echoScheduleSet", { window: always === "cath" ? "cath" : always ? "always" : (from.value + "-" + to.value), reserve: Number(res.value) || 0 });
    if (S.home.status) { S.home.status.schedule = j.schedule; S.home.status.reserveLeft = j.reserveLeft; }
    flash("ok", "Scan times saved in the sheet.");
  } catch (e) { flash("err", e.message || String(e)); }
  render();
}
async function housekeepSet(on, keep) {
  try {
    const j = await sheetApi("echoHousekeepSet", { on: on, keep: keep });
    if (S.home.status) { S.home.status.hkOn = j.hkOn; S.home.status.keep = j.keep; }
    flash("ok", j.hkOn ? "Page images are kept for the latest " + j.keep + " checked cases." : "Page images are now kept in Drive until this is turned on again.");
  } catch (e) { flash("err", e.message || String(e)); }
  render();
}
function shareLink() {
  const url = location.href.split("#")[0] + "#sheet=" + encodeURIComponent(S.cfg.sheetUrl);
  const done = function () { flash("ok", "Link copied — opening it on another device sets the sheet there. The edit key is not in the link; give it separately."); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, function () { prompt("Copy this link:", url); });
  else prompt("Copy this link:", url);
}
