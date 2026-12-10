
/* ============================================================
   The inbox scanner
   ============================================================ */
/* 13.76 — Drive:  Echo scans/
                     Echo scan uploads/    the residents put the sheets here (nothing else in it)
                     Echo processed/       Pages being read, Scanned, Originals, Failed
                     Echo training data/   the saved scans' pages and labels */
var ECHO_INBOX_DEFAULT = "Echo scans";
var ECHO_TOP = { inbox: "Echo scan uploads", processed: "Echo processed", training: "Echo training data" };
var ECHO_SUB = { pages: "Pages being read", scanned: "Scanned", originals: "Originals", failed: "Failed" };
var ECHO_FN = "echoTick";
var ECHO_EVERY_MIN = 5;
var ECHO_GAP_MS_DEFAULT = 3000;         // the pause between every step
var ECHO_BUDGET_MS = 240000;            // a run stops starting new steps after 4 min (Google kills it at 6)
var ECHO_MIN_AGE_MS = 2 * 60 * 1000;    // a file is picked up once it is this old (uploads finish)
var ECHO_BURST_MS = 3 * 60 * 1000;      // photos this close together are one upload; it is paired once it has been quiet this long
var ECHO_MAX_FILE = 20 * 1024 * 1024;   // Gemini's inline limit is 20 MB
var ECHO_MAX_TRIES = 4;                 // runs a page Google could not answer for is tried in before it counts as failed
var ECHO_WHOLE_PDF_MAX = 8;             // a PDF that cannot be cut into pages is still read, whole, when it is this short
var ECHO_SPLIT_MAX = 120;               // pages cut out of PDFs in one run
var ECHO_FETCH_TIMEOUT_NOTE = "Google did not answer within the time limit (the file may be too large or the service slow)";

var PAGES_HEAD = ["Page id", "Status", "File id", "Source name", "Source id", "Page", "Pages in source", "Uploaded", "Group",
                  "Order key", "Side", "Read by", "Tries", "Error", "How", "Read at", "Run id", "Hint", "Reading", "Thinking"];
/* the first SCANS_LIGHT columns are all a list needs; the long ones (what was
   read, the draft, the log) sit at the end and are read one case at a time */
var SCANS_HEAD = ["Case id", "Echo No", "Status", "Name", "Age", "Sex", "Study date", "Uploaded", "Scanned at", "Checked at",
                  "Saved by", "Pairing", "Front file", "Back file", "Front source", "Back source", "Problems", "Read by",
                  "Opened by", "Draft at", "Draft by", "Draft ms", "Files removed", "Echo No on sheet", "Order key", "Run id",
                  "Front reading", "Back reading", "Draft", "Log"];
var SCANS_LIGHT = 26;
var ECHO_KEEP_DEFAULT = 1500;           // page images are kept for this many checked cases
var ECHO_ARCHIVE_OVER = 600;            // closed cases without files beyond this are moved to the archive tab

/* ---- setup / teardown (run from the editor) ---- */
function setupEchoScanner() {
  if (!geminiKey_()) {
    throw new Error("Add the key first: Project Settings → Script properties → Add script property → " +
      "ECHO_GEMINI_KEY = a Gemini API key of its own Google Cloud project. Then run setupEchoScanner again.");
  }
  var props = PropertiesService.getScriptProperties();
  var inbox = echoFolder_("inbox", true);
  ["pages", "scanned", "originals", "failed"].forEach(function (k) { echoFolder_(k, true); });
  props.deleteProperty("ECHO_OFF");
  var installed = installEchoTrigger_();
  sheet(SCANS_TAB, SCANS_HEAD); sheet(PAGES_TAB, PAGES_HEAD); sheet(COUNTERS_TAB, ["Date", "Last number", "Updated"]);
  sheet(LOG_TAB, ["Time", "Ref", "Step", "Outcome", "Detail", "Run id"]);
  sheet(regSheetName_(now_("yyyy")), null);
  // the daily check of Google's models, and the first one now
  props.deleteProperty(MODEL_OFF_PROP);
  try { CacheService.getScriptCache().remove("echoMcTrigOK"); installModelTrigger_(); } catch (e) { Logger.log("Could not schedule the daily model check: " + e); }
  var mc = null;
  try { mc = checkGeminiModels(); } catch (e) { Logger.log("The first model check failed: " + e); }
  Logger.log("Inbox folder — residents upload here: " + inbox.getUrl());
  Logger.log("Share that folder with the residents (Editor) so they can upload.");
  Logger.log(installed ? "The inbox is now checked every " + ECHO_EVERY_MIN + " minutes." : "The " + ECHO_EVERY_MIN + "-minute check was already set up.");
  if (mc && mc.lastError) Logger.log("Model check: " + mc.lastError);
  if (mc && mc.shown && mc.shown.length) Logger.log("Models found usable: " + mc.shown.map(mcLabel).join(", ") + ". Reading with " + mcLabel(echoModels_().read) + ".");
  if (!prop_("EDIT_KEY")) Logger.log("WARNING: there is no EDIT_KEY in the script properties — anyone with the web-app URL can change the registry. Add one.");
  var p = echoPrompts_();
  Logger.log(p ? "Reading prompt: app v" + (p.appVersion || "?") + " (sent " + (p.sentAt || "?") + ")."
    : "No reading prompt yet — open the app once with the edit key in Settings; it sends it. Until then the scanner waits.");
  return { inbox: inbox.getUrl(), installed: installed, promptReady: !!p };
}
/* Run from the editor to scan the inbox now, as the app's button does. */
function runEchoNow() {
  var r = echoTick({ fromApp: true });
  Logger.log(!r.ran ? "Did not run: " + r.why : r.read + " page(s) read, " + r.failed + " failed, " + r.cases + " case(s) made" + (r.why ? " (" + r.why + ")" : ""));
  return r;
}
function removeEchoScanner() {
  PropertiesService.getScriptProperties().setProperty("ECHO_OFF", "1");
  echoTriggers_().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  Logger.log("The inbox check is off. Run setupEchoScanner to turn it back on.");
}
function echoTriggers_() {
  return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === ECHO_FN; });
}
function installEchoTrigger_() {
  var have = echoTriggers_();
  for (var i = 1; i < have.length; i++) ScriptApp.deleteTrigger(have[i]);
  if (have.length) return false;
  ScriptApp.newTrigger(ECHO_FN).timeBased().everyMinutes(ECHO_EVERY_MIN).create();
  return true;
}
function echoOff_() { return prop_("ECHO_OFF") === "1"; }
function echoGapMs_() {
  var raw = prop_("ECHO_GAP_SEC");
  if (raw == null || String(raw).trim() === "") return ECHO_GAP_MS_DEFAULT;
  var s = Number(raw);
  return isFinite(s) && s >= 0 ? Math.round(s * 1000) : ECHO_GAP_MS_DEFAULT;
}

/* ---- the Drive folders ----
   Echo scans/
     Echo scan uploads/            residents upload here (only files, no sub-folders)
     Echo processed/
       Pages being read/           one file per page while it waits to be read
       Scanned/2026-11/            the pages of scanned cases, named by echo number
       Originals/                  uploaded PDFs after they were cut into pages (kept a week)
       Failed/                     what could not be used
     Echo training data/2026/      the saved scans' pages and labels
   Their ids are remembered, so renaming a folder in Drive does no harm. */
var ECHO_FOLDER_CACHE_ = {};
function echoFolder_(key, create) {
  if (ECHO_FOLDER_CACHE_[key]) return ECHO_FOLDER_CACHE_[key];
  var props = PropertiesService.getScriptProperties();
  var ids = jparse_(props.getProperty("ECHO_FOLDERS"), {}) || {};
  var byId = function (id) { try { var f = DriveApp.getFolderById(id); return f && !f.isTrashed() ? f : null; } catch (e) { return null; } };
  var f = ids[key] ? byId(ids[key]) : null;
  if (!f) {
    var parent = null, name = "";
    if (key === "root") {
      name = props.getProperty("ECHO_INBOX") || ECHO_INBOX_DEFAULT;
      var it = DriveApp.getFoldersByName(name);
      while (it.hasNext() && !f) { var cand = it.next(); if (!cand.isTrashed()) f = cand; }
      if (!f) { if (!create) return null; f = DriveApp.createFolder(name); }
    } else {
      parent = echoFolder_(ECHO_TOP[key] ? "root" : "processed", create);
      if (!parent) return null;
      name = ECHO_TOP[key] || ECHO_SUB[key];
      var s = parent.getFoldersByName(name);
      if (s.hasNext()) f = s.next();
      else { if (!create) return null; f = parent.createFolder(name); }
    }
    ids[key] = f.getId();
    props.setProperty("ECHO_FOLDERS", JSON.stringify(ids));
  }
  ECHO_FOLDER_CACHE_[key] = f;
  return f;
}
function echoMonthFolder_(ym) {
  var k = "m:" + ym;
  if (ECHO_FOLDER_CACHE_[k]) return ECHO_FOLDER_CACHE_[k];
  var root = echoFolder_("scanned", true);
  var s = root.getFoldersByName(ym);
  return (ECHO_FOLDER_CACHE_[k] = s.hasNext() ? s.next() : root.createFolder(ym));
}
/* is this file one of the scanner's own? (the page-image action must never
   hand out any other file of the Drive it runs in) */
function echoOwns_(file) {
  var root = echoFolder_("root", false);                 // anywhere under "Echo scans"
  if (!root) return false;
  var want = root.getId();
  var level = [file];
  for (var depth = 0; depth < 5; depth++) {
    var next = [];
    for (var i = 0; i < level.length; i++) {
      var ps = level[i].getParents();
      while (ps.hasNext()) { var p = ps.next(); if (p.getId() === want) return true; next.push(p); }
    }
    if (!next.length) return false;
    level = next;
  }
  return false;
}

/* ---- the reading prompt the app sent ---- */
function echoSavePrompts_(req) {
  var p = req.prompts && typeof req.prompts === "object" ? req.prompts : null;
  if (!p || !p.page) throw new Error("no prompt");
  var sh = sheet(PROMPTS_TAB, ["Key", "Value"]);
  var stamp = now_();
  var rows = [["appVersion", String(req.appVersion || "")], ["sentAt", stamp], ["sentBy", String(req.by || "")]];
  Object.keys(p).forEach(function (k) {
    var v = String(p[k] == null ? "" : p[k]);
    if (v.length > 49000) throw new Error("prompt " + k + " is longer than a cell can hold");
    rows.push([k, v]);
  });
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).clearContent();
  sh.getRange(2, 1, rows.length, 2).setNumberFormat("@").setValues(rows);
  return { prompts: rows.length - 3, appVersion: String(req.appVersion || ""), sentAt: stamp };
}
function echoPrompts_() {
  var sh = ss_().getSheetByName(PROMPTS_TAB);
  if (!sh || sh.getLastRow() < 2) return null;
  var o = {};
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(function (r) { if (String(r[0])) o[String(r[0])] = cell(r[1]); });
  return o.page ? o : null;
}

/* ---- which models to use ---- */
function echoModels_() {
  var read = String(prop_("ECHO_MODEL_READ") || "").trim();
  var m = readModels_();
  var free = ((m && m.models) || []).filter(function (x) { return x && x.usable; }).sort(mcCompareIds);
  var pick = function (tier) { var hit = free.filter(function (x) { return x.tier === tier; })[0]; return hit ? hit.id : ""; };
  if (!read) read = pick("mid") || pick("high") || pick("low") || "gemini-2.5-flash";
  var order = function (first, tiers) {
    var out = [first];
    tiers.forEach(function (t) { free.forEach(function (x) { if (x.tier === t && out.indexOf(x.id) < 0) out.push(x.id); }); });
    return out.slice(0, 5);
  };
  var small = pick("low") || read;
  return { read: read, readChain: order(read, ["mid", "high", "low"]), small: small, smallChain: order(small, ["low", "mid"]) };
}

/* ---- rows of the "Echo pages" tab (the queue: one row per page waiting or in trouble) ---- */
function pageObj_(v, row) {
  return { row: row, id: cell(v[0]), status: cell(v[1]), fileId: cell(v[2]), srcName: cell(v[3]), srcId: cell(v[4]),
    page: Number(v[5]) || 0, pages: Number(v[6]) || 0, uploaded: cell(v[7]), group: cell(v[8]), order: cell(v[9]),
    side: cell(v[10]), readBy: cell(v[11]), tries: Number(v[12]) || 0, error: cell(v[13]), how: cell(v[14]),
    readAt: cell(v[15]), runId: cell(v[16]), hint: jparse_(v[17], {}) || {}, reading: jparse_(v[18], null), think: cell(v[19]) };
}
function pageVals_(p) {
  return [p.id, p.status, p.fileId, p.srcName || "", p.srcId || "", String(p.page || 0), String(p.pages || 0), p.uploaded || "",
    p.group || "", p.order || "", p.side || "", p.readBy || "", String(p.tries || 0), cap_(p.error || "", 2000), p.how || "",
    p.readAt || "", p.runId || "", p.hint && Object.keys(p.hint).length ? JSON.stringify(p.hint) : "", p.reading ? cap_(JSON.stringify(p.reading)) : "", p.think || ""];
}
function pagesTab_() { return sheet(PAGES_TAB, PAGES_HEAD); }
function pagesRead_() {
  var sh = pagesTab_(), rows = [];
  if (sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, PAGES_HEAD.length).getValues().forEach(function (v, i) { if (cell(v[0])) rows.push(pageObj_(v, i + 2)); });
  }
  return { sh: sh, rows: rows };
}
/* written by id, never by a remembered row number: rows move when others are deleted */
function pageWrite_(p) {
  var sh = pagesTab_();
  var row = findRow_(sh, 1, p.id);
  textRow_(sh, row || sh.getLastRow() + 1, pageVals_(p));
}
function pageSave_(p) { locked_(function () { pageWrite_(p); }); }
function pagesDelete_(ids) {
  if (!ids.length) return;
  var sh = pagesTab_();
  if (sh.getLastRow() < 2) return;
  var col = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  var want = {}; ids.forEach(function (id) { want[id] = 1; });
  for (var i = col.length - 1; i >= 0; i--) if (want[cell(col[i][0])]) sh.deleteRow(i + 2);
}
function byOrder_(a, b) { return a.order < b.order ? -1 : a.order > b.order ? 1 : 0; }
/* "IMG_41 (2).jpg" → "img_00000041 (00000002).jpg": names sort the way people count */
function natKey_(name) {
  return String(name || "").toLowerCase().replace(/\d+/g, function (d) { return ("00000000" + d).slice(-Math.max(8, d.length)); });
}
function istMs_(s) {
  var t = Date.parse(String(s || "").trim().replace(" ", "T") + "+05:30");
  return isFinite(t) ? t : 0;
}

/* ---- rows of the "Echo scans" tab (one row per case) ---- */
function caseObj_(v, row) {
  var c = { row: row, caseId: cell(v[0]), echoNo: cell(v[1]), status: cell(v[2]), name: cell(v[3]), age: cell(v[4]), sex: cell(v[5]),
    date: cell(v[6]), uploaded: cell(v[7]), scannedAt: cell(v[8]), checkedAt: cell(v[9]), savedBy: cell(v[10]), pairing: cell(v[11]),
    frontId: cell(v[12]), backId: cell(v[13]), frontSrc: cell(v[14]), backSrc: cell(v[15]), problems: jparse_(v[16], []) || [],
    readBy: jparse_(v[17], {}) || {}, openedBy: cell(v[18]), draftAt: cell(v[19]), draftBy: cell(v[20]), draftMs: Number(v[21]) || 0,
    filesRemoved: cell(v[22]), sheetNo: cell(v[23]), order: cell(v[24]), runId: cell(v[25]) };
  if (v.length > SCANS_LIGHT) { c.front = jparse_(v[26], null); c.back = jparse_(v[27], null); c.draft = cell(v[28]); c.log = cell(v[29]); }
  else c._light = true;
  return c;
}
function caseVals_(c) {
  var light = [c.caseId, c.echoNo || "", c.status || "", c.name || "", c.age || "", c.sex || "", c.date || "", c.uploaded || "",
    c.scannedAt || "", c.checkedAt || "", c.savedBy || "", c.pairing || "", c.frontId || "", c.backId || "", c.frontSrc || "",
    c.backSrc || "", cap_(JSON.stringify(c.problems || []), 20000), JSON.stringify(c.readBy || {}), c.openedBy || "", c.draftAt || "",
    c.draftBy || "", c.draftMs ? String(c.draftMs) : "", c.filesRemoved || "", c.sheetNo || "", c.order || "", c.runId || ""];
  if (c._light) return light;
  return light.concat([c.front ? cap_(JSON.stringify(c.front)) : "", c.back ? cap_(JSON.stringify(c.back)) : "", cap_(c.draft || ""), cap_(c.log || "", 20000)]);
}
function scansTab_() { return sheet(SCANS_TAB, SCANS_HEAD); }
/* every case, with the short columns only */
function echoCases_() {
  var sh = ss_().getSheetByName(SCANS_TAB), rows = [];
  if (!sh || sh.getLastRow() < 2) return rows;
  sh.getRange(2, 1, sh.getLastRow() - 1, SCANS_LIGHT).getValues().forEach(function (v, i) { if (cell(v[0])) rows.push(caseObj_(v, i + 2)); });
  return rows;
}
/* one case, complete */
function echoCaseRow_(caseId) {
  var sh = ss_().getSheetByName(SCANS_TAB);
  var row = sh ? findRow_(sh, 1, caseId) : 0;
  if (!row) return null;
  return caseObj_(sh.getRange(row, 1, 1, SCANS_HEAD.length).getValues()[0], row);
}
function echoCaseWrite_(c) {
  var sh = scansTab_();
  var row = findRow_(sh, 1, c.caseId);
  textRow_(sh, row || sh.getLastRow() + 1, caseVals_(c));
}
function echoCaseNote_(c, text) {
  if (c._light) return;
  c.log = (c.log ? c.log + "\n" : "") + now_("dd MMM HH:mm:ss") + " " + text;
}
function echoLog_(runId, ref, step, outcome, detail) {
  try {
    sheet(LOG_TAB, ["Time", "Ref", "Step", "Outcome", "Detail", "Run id"])
      .appendRow([now_(), String(ref || ""), step || "", outcome || "", String(detail || "").slice(0, 2000), runId || ""]);
  } catch (e) {}
}
function echoNewCaseId_() { return "C" + now_("yyMMdd-HHmmss") + "-" + Utilities.getUuid().slice(0, 4); }
function echoReadByText_(rb) {
  rb = rb || {};
  var f = rb.front ? mcLabel(rb.front) : "", b = rb.back ? mcLabel(rb.back) : "";
  if (f && b) return f === b ? f : f + " (front); " + b + " (back)";
  return f ? f + " (front)" : b ? b + " (back)" : "";
}

/* ============================================================
   The 5-minute tick
   ============================================================ */
function echoTick(opts) {
  opts = opts || {};
  var start = Date.now();
  var props = PropertiesService.getScriptProperties();
  if (echoOff_()) return { ran: false, why: "the scanner is turned off (run setupEchoScanner in the script)" };
  // an automatic run outside the scan window does nothing (a scan started from the app always runs)
  ECHO_GUARD_ = null;
  if (!opts.fromApp) {
    var plan = echoPlan_();
    // outside the scan window nothing new is read, but jobs in the half-price queue are still collected
    if (plan.mode === "closed") {
      if (!echoJobs_().some(function (j) { return j.state === "running"; })) return { ran: false, why: "outside the scan window (next automatic read at " + plan.next + ")" };
      opts.pollOnly = true;
    }
    if (plan.guard) ECHO_GUARD_ = { reserve: plan.reserve };
    // nothing waiting and nothing new: leave without opening the sheet
    if (props.getProperty("ECHO_PENDING") !== "1") {
      var ib = echoFolder_("inbox", false), fresh = false;
      if (ib) { var stuck0 = echoStuck_(), itf = ib.getFiles(); while (itf.hasNext() && !fresh) { if (stuck0.indexOf(itf.next().getId()) < 0) fresh = true; } }
      if (!fresh) return { ran: false, why: "nothing to do" };
    }
  }
  var runId = now_("yyyyMMdd-HHmmss");
  // one run at a time — a flag, not the sheet lock, so saving a report never waits for a scan
  var cache = CacheService.getScriptCache();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ran: false, why: "the sheet is busy — try again in a moment" };
  try {
    if (cache.get("ECHO_TICK")) return { ran: false, why: "a scan is already running — its results appear in a minute or two" };
    cache.put("ECHO_TICK", runId, 420);
  } finally { try { lock.releaseLock(); } catch (x) {} }

  var summary = { ran: true, runId: runId, pages: 0, read: 0, failed: 0, cases: 0, made: [], why: "" };
  // a heartbeat: a run Google kills at its 6-minute limit never clears it, and the app says so
  props.setProperty("ECHO_RUNNING", JSON.stringify({ at: new Date().toISOString(), runId: runId, fromApp: !!opts.fromApp }));
  try {
    var key = geminiKey_();
    if (!key) { summary.why = "no ECHO_GEMINI_KEY (nor GEMINI_KEY) in the script properties"; echoLog_(runId, "", "run", "skipped", summary.why); return summary; }
    var prompts = echoPrompts_();
    if (!prompts) {
      summary.why = "no reading prompt yet — open the app once with the edit key in Settings";
      if (!cache.get("ECHO_NOPROMPT")) { echoLog_(runId, "", "run", "skipped", summary.why); cache.put("ECHO_NOPROMPT", "1", 3600); }
      return summary;
    }
    var ctx = { opts: opts, start: start, runId: runId, key: key, prompts: prompts, models: echoModels_(), gap: echoGapMs_(),
      summary: summary, moves: [], young: 0, youngImg: 0, more: false, stopped: false };
    ctx.timeLeft = function () { return ECHO_BUDGET_MS - (Date.now() - start); };
    ctx.pause = function () { Utilities.sleep(ctx.gap); };
    if (!opts.group && !opts.caseId && !opts.pollOnly) echoIntake_(ctx);
    echoQueuePoll_(ctx);                        // answers back from Google's half-price queue
    echoQueueSend_(ctx);                        // an automatic run sends what waits to the queue …
    if (!opts.pollOnly) echoReadQueued_(ctx);   // … and reads directly only what the queue could not take
    echoAssemble_(ctx);
    echoFileAway_(ctx);
    if (!opts.fromApp) { try { echoHousekeep_(runId); } catch (e) { echoLog_(runId, "", "housekeeping", "failed", String(e && e.message || e)); } }
    if (summary.pages || summary.cases || summary.why || summary.queued) {
      echoLog_(runId, "", "run", "finished", summary.read + " page(s) read, " + summary.failed + " failed, " + summary.cases + " case(s) made" +
        (summary.why ? " — " + summary.why : "") + ", " + Math.round((Date.now() - start) / 1000) + " s");
      props.setProperty("ECHO_LAST", JSON.stringify({ at: new Date().toISOString(), runId: runId, read: summary.read, failed: summary.failed,
        cases: summary.cases, why: summary.why, secs: Math.round((Date.now() - start) / 1000) }));
    }
    props.deleteProperty("ECHO_RUNNING");
  } finally {
    try { cache.remove("ECHO_TICK"); } catch (x) {}
  }
  return summary;
}

/* ---- A. what is new in the inbox becomes pages ----
   The scanner always works on files of its own: a photo is copied, a PDF is cut
   into page files. The upload itself still belongs to whoever uploaded it — they
   may delete it, and Drive lets nobody else bin it — so nothing that follows
   depends on it. It is put away only after its pages are in the sheet, so a run
   cut off half-way simply starts again from the inbox (page files already made
   are found again by their tag, never made twice). */
function echoStuck_() { var a = jparse_(prop_("ECHO_STUCK"), []); return Array.isArray(a) ? a : []; }
function echoStuckAdd_(id) {
  var a = echoStuck_();
  if (a.indexOf(id) >= 0) return;
  a.push(id);
  PropertiesService.getScriptProperties().setProperty("ECHO_STUCK", JSON.stringify(a.slice(-120)));
}
/* a file of the scanner's own in "Pages being read" carrying this tag, or null */
function echoTagged_(dir, name, tag) {
  var it = dir.getFilesByName(name);
  while (it.hasNext()) { var f = it.next(); if (f.getDescription() === tag) return f; }
  return null;
}
function echoIntake_(ctx) {
  var inbox = echoFolder_("inbox", true);
  var minAge = ctx.opts.fromApp ? 20000 : ECHO_MIN_AGE_MS, now = Date.now();
  var files = [], stuck = echoStuck_();
  var it = inbox.getFiles();
  while (it.hasNext()) {
    var file = it.next();
    if (stuck.indexOf(file.getId()) >= 0) continue;              // dealt with already; it could not be moved out of the inbox
    var mime = String(file.getMimeType() || "").toLowerCase();
    var isImg = /^image\/(jpeg|jpg|png|webp|heic|heif)$/.test(mime);
    // just arrived: left for the next run, in case more of the same upload is on its way
    if (now - file.getLastUpdated().getTime() < minAge) { ctx.young++; if (isImg) ctx.youngImg++; continue; }
    files.push({ file: file, id: file.getId(), name: file.getName(), mime: mime === "image/jpg" ? "image/jpeg" : mime,
      isPdf: mime === "application/pdf", isImg: isImg, size: file.getSize(),
      t: file.getDateCreated().getTime() });
  }
  if (!files.length) return;
  files.sort(function (a, b) { return a.t - b.t || (natKey_(a.name) < natKey_(b.name) ? -1 : 1); });
  // photo uploads still open from an earlier run: a photo arriving soon after joins them
  var bursts = {};
  pagesRead_().rows.forEach(function (p) {
    if (p.group.indexOf("b:") !== 0) return;
    var t = istMs_(p.uploaded); if (!bursts[p.group] || t > bursts[p.group]) bursts[p.group] = t;
  });
  var pagesDir = echoFolder_("pages", true), failedDir = echoFolder_("failed", true);
  var rows = [], away = [], cur = null, split = 0;
  var fail = function (x, why) {
    try { x.file.moveTo(failedDir); } catch (e) { echoStuckAdd_(x.id); }
    rows.push({ id: x.id, status: "failed", fileId: x.id, srcName: x.name, srcId: x.id, page: 1, pages: 1, uploaded: stamp_(x.t),
      group: "x:" + x.id, order: stamp_(x.t, "yyyyMMdd-HHmmss") + "|" + natKey_(x.name) + "|001", error: why, how: "", runId: ctx.runId });
    echoLog_(ctx.runId, x.name, "intake", "failed", why);
    ctx.summary.failed++;
  };
  for (var i = 0; i < files.length; i++) {
    var x = files[i];
    if (ctx.timeLeft() < 130000) { ctx.summary.why = "time budget used; the rest of the inbox is taken next run"; ctx.more = true; break; }
    try {
      if (!x.isPdf && !x.isImg) { fail(x, "not a photo or a PDF (" + (x.mime || "unknown type") + ") — the scanner reads JPEG / PNG photos and PDFs"); continue; }
      if (x.size > ECHO_MAX_FILE) { fail(x, "larger than 20 MB, which Gemini will not accept — upload it smaller"); continue; }
      var up = stamp_(x.t), st = stamp_(x.t, "yyyyMMdd-HHmmss");
      if (x.isImg) {
        var g = null;
        if (cur && x.t - cur.last <= ECHO_BURST_MS) g = cur;
        else {
          var best = "";
          Object.keys(bursts).forEach(function (k) { if (Math.abs(x.t - bursts[k]) <= ECHO_BURST_MS && (!best || bursts[k] > bursts[best])) best = k; });
          g = best ? { key: best, last: bursts[best] } : { key: "b:" + st, last: x.t };
        }
        g.last = Math.max(g.last, x.t); cur = g; bursts[g.key] = g.last;
        var tagI = x.id + "#photo";
        var copy = echoTagged_(pagesDir, x.name, tagI);
        if (!copy) { copy = x.file.makeCopy(x.name, pagesDir); copy.setDescription(tagI); }
        rows.push({ id: copy.getId(), status: "queued", fileId: copy.getId(), srcName: x.name, srcId: x.id, page: 1, pages: 1, uploaded: up,
          group: g.key, order: g.key.slice(2) + "|" + natKey_(x.name) + "|001", how: "photo", runId: ctx.runId });
        away.push({ x: x, bin: true });               // the copy is identical: the upload itself can go
        continue;
      }
      cur = null;                                   // a PDF ends a run of photos
      var bytes = x.file.getBlob().getBytes();
      var cut = [];
      try { cut = echoPdfPages_(bytes) || []; } catch (e) { cut = []; }
      var base = st + "|" + natKey_(x.name) + "|";
      if (cut.length && cut.every(function (p) { return p && p.bytes && p.bytes.length; })) {
        if (split && split + cut.length > ECHO_SPLIT_MAX) { ctx.summary.why = "more PDFs wait to be cut into pages next run"; ctx.more = true; continue; }
        split += cut.length;
        var stem = x.name.replace(/\.pdf$/i, "");
        for (var n = 0; n < cut.length; n++) {
          var ext = cut[n].mime === "image/jpeg" ? ".jpg" : ".pdf";
          var nm = stem + " p" + (n + 1) + ext, tag = x.id + "#" + (n + 1);
          var pf = echoTagged_(pagesDir, nm, tag);
          if (!pf) { pf = pagesDir.createFile(Utilities.newBlob(cut[n].bytes, cut[n].mime, nm)); pf.setDescription(tag); }
          rows.push({ id: pf.getId(), status: "queued", fileId: pf.getId(), srcName: x.name, srcId: x.id, page: n + 1, pages: cut.length,
            uploaded: up, group: "f:" + x.id, order: base + ("00" + (n + 1)).slice(-3), how: cut[n].how, runId: ctx.runId });
        }
        away.push({ x: x, bin: false });              // kept a week in Originals, in case a page was cut badly
        echoLog_(ctx.runId, x.name, "intake", "ok", cut.length + " page(s) cut out");
        continue;
      }
      // a PDF this script cannot cut into pages (an unusual structure): a short one is read whole, page by page
      var count = cut.length || (x.size <= 8 * 1024 * 1024 ? echoPdfCountByModel_(ctx, x, bytes) : 0);
      if (count >= 1 && count <= ECHO_WHOLE_PDF_MAX) {
        var tagW = x.id + "#whole";
        var wf = echoTagged_(pagesDir, x.name, tagW);
        if (!wf) { wf = x.file.makeCopy(x.name, pagesDir); wf.setDescription(tagW); }
        for (var k = 1; k <= count; k++) {
          rows.push({ id: wf.getId() + "#" + k, status: "queued", fileId: wf.getId(), srcName: x.name, srcId: x.id, page: k, pages: count, uploaded: up,
            group: "f:" + x.id, order: base + ("00" + k).slice(-3), how: "whole PDF", runId: ctx.runId });
        }
        away.push({ x: x, bin: true });
        echoLog_(ctx.runId, x.name, "intake", "ok", count + " page(s); the PDF could not be cut into pages and is read whole");
      } else {
        fail(x, "this PDF could not be cut into single pages" + (count ? " (" + count + " pages)" : "") +
          " — upload each patient as a 2-page PDF made with Scan in the Drive app, or as photos");
      }
    } catch (e) {
      echoLog_(ctx.runId, x.name, "intake", "failed", String(e && e.message || e));
    }
  }
  if (rows.length) locked_(function () {
    var sh = pagesTab_();
    rows.forEach(function (r) { if (!findRow_(sh, 1, r.id)) appendText_(sh, pageVals_(r)); });
    PropertiesService.getScriptProperties().setProperty("ECHO_PENDING", "1");
  });
  // only now are the uploads themselves put away
  var originals = null;
  away.forEach(function (a) {
    if (a.bin) { try { a.x.file.setTrashed(true); return; } catch (e) { /* not ours to bin: it goes to Originals instead */ } }
    try { if (!originals) originals = echoFolder_("originals", true); a.x.file.moveTo(originals); }
    catch (e) {
      // it cannot be moved either: remembered, so that it is not taken for a new upload at every check
      echoStuckAdd_(a.x.id);
      echoLog_(ctx.runId, a.x.name, "intake", "left in the inbox", "its pages are being read, but the upload itself could not be moved out of the inbox (" + String(e && e.message || e) + ") — delete it by hand");
    }
  });
}
/* how many pages a PDF has, asked of the small model when the file cannot be parsed here */
function echoPdfCountByModel_(ctx, x, bytes) {
  try {
    var r = echoCallChain_(ctx.key, ctx.models.smallChain, "How many pages does this PDF have? Return ONLY minified JSON, no fences: {\"pages\": 2}",
      { file: x.file, name: x.name, mime: "application/pdf", isPdf: true, bytes: bytes, pageImgs: [] }, 0, ctx.pause, ctx.timeLeft);
    ctx.pause();
    var n = r.ok && r.json ? Number(r.json.pages) : 0;
    return isFinite(n) && n > 0 ? Math.round(n) : 0;
  } catch (e) { return 0; }
}

/* ---- B. every waiting page is read on its own ---- */
function echoSide_(j) {
  var s = String(j.side == null ? (j.page == null ? "" : j.page) : j.side).trim().toLowerCase();
  if (/front|^1$|page ?1/.test(s)) return "front";
  if (/back|^2$|page ?2/.test(s)) return "back";
  if (/other|none|not/.test(s)) return "other";
  if (j.m || j.f2d || j.rwma || j.name) return "front";
  if (j.dop || j.finalDx || j.wilkins || j.advice) return "back";
  return "other";
}
function echoPageWord_(p) { return p.srcName + (p.pages > 1 ? " p." + p.page : ""); }
function echoReadQueued_(ctx) {
  var todo = pagesRead_().rows.filter(function (p) {
    return p.status === "queued" && (!ctx.opts.group || p.group === ctx.opts.group) && (!ctx.opts.caseId || (p.hint && p.hint.caseId === ctx.opts.caseId));
  });
  todo.sort(byOrder_);
  var items = {};
  for (var i = 0; i < todo.length; i++) {
    var p = todo[i];
    if (ctx.timeLeft() < 100000) { ctx.summary.why = "time budget used; the rest are read next run"; break; }
    var item = items[p.fileId];
    if (!item) {
      var file = null;
      try { file = DriveApp.getFileById(p.fileId); if (file.isTrashed()) file = null; } catch (e) { file = null; }
      if (!file) {
        p.status = "failed"; p.error = "the file " + p.srcName + " is no longer in Drive"; p.readAt = now_(); pageSave_(p);
        echoLog_(ctx.runId, echoPageWord_(p), "reading", "failed", p.error); ctx.summary.failed++; continue;
      }
      var mime = String(file.getMimeType() || "").toLowerCase();
      item = items[p.fileId] = { file: file, name: p.srcName, mime: mime === "image/jpg" ? "image/jpeg" : mime, isPdf: mime === "application/pdf" };
    }
    var whole = p.how === "whole PDF";
    var r = echoCallChain_(ctx.key, ctx.models.readChain, whole ? echoReadPrompt_(ctx.prompts.page, p.page) : ctx.prompts.page,
      item, whole ? p.page : 0, ctx.pause, ctx.timeLeft);
    ctx.summary.pages++;
    echoCostNote_(ctx.runId, p, r, "direct");                // every request Google answered, with its tokens, goes in "Echo costs"
    if (r.quota && !r.ok) {                         // a limit: nothing more this run
      ctx.summary.why = r.reason; ctx.stopped = true;
      echoLog_(ctx.runId, echoPageWord_(p), "reading", "stopped", r.reason);
      break;
    }
    p.runId = ctx.runId;
    if (!r.ok && r.retry && p.tries + 1 < ECHO_MAX_TRIES) {
      // Google's temporary fault: this page waits for a later run, the others carry on now
      p.tries++; p.error = r.reason + " — tried again next run"; pageSave_(p);
      echoLog_(ctx.runId, echoPageWord_(p), "reading", "will retry", r.reason);
      ctx.pause(); continue;
    }
    if (!r.ok) {
      p.tries++; p.status = "failed"; p.error = r.reason; p.readAt = now_(); pageSave_(p);
      echoLog_(ctx.runId, echoPageWord_(p), "reading", "failed", r.reason); ctx.summary.failed++;
      ctx.pause(); continue;
    }
    var j = r.json && typeof r.json === "object" && !Array.isArray(r.json) ? r.json : {};
    var side = echoSide_(j);
    p.side = side; p.status = side === "other" ? "other" : "read"; p.reading = j; p.readBy = r.model || ctx.models.read; p.think = r.think || "";
    p.error = side === "other" ? "not a page of the echo proforma" + (j.why ? " (" + String(j.why).slice(0, 160) + ")" : "") : "";
    p.readAt = now_();
    pageSave_(p);
    ctx.summary.read++;
    echoLog_(ctx.runId, echoPageWord_(p), "reading", side === "other" ? "not a proforma page" : "ok",
      side + (j.name ? " · " + j.name : j.backName ? " · " + j.backName : "") + (r.via ? " (via " + r.via + ")" : "") + (p.how ? " · " + p.how : ""));
    ctx.pause();
  }
}
function echoReadPrompt_(prompt, pdfPage) {
  return "The attached PDF has several pages. Read ONLY page " + pdfPage + " (counting from 1). Ignore every other page entirely — " +
    "nothing from any other page may appear in your answer.\n\n" + prompt;
}

/* ---- C. fronts and backs are put together into cases ---- */
function echoGroupClosed_(g, pages, ctx) {
  if (g.indexOf("b:") !== 0) return true;          // a PDF, an app upload or a re-read is complete once every page is read
  // Photos dropped in the inbox: only a run that has just gone through the whole inbox can tell
  // that no more of this upload are coming (a run for one app upload or one re-read has not looked).
  if (ctx.opts.group || ctx.opts.caseId || ctx.more) return false;
  var last = 0;
  pages.forEach(function (p) { var t = istMs_(p.uploaded); if (t > last) last = t; });
  var quiet = Date.now() - last;
  // photos that have only just arrived may belong to it — but a busy inbox never holds an upload back for more than a quarter of an hour
  if (ctx.youngImg && quiet < 15 * 60000) return false;
  // "Scan the inbox now" takes a run of photos once it has been quiet for 45 s; the
  // automatic check waits out the full gap, so a slow upload is never cut in two
  return quiet > (ctx.opts.fromApp ? 45000 : ECHO_BURST_MS + ECHO_MIN_AGE_MS);
}
/* The pages of one complete upload, in order → [{ front, back }].
   A front takes the back that follows it. A page that could not be read
   still stands in for the side its place suggests, so its image is kept
   with the case. A stack scanned back-side-first (B F B F …) pairs the
   other way round. */
function echoPairGroup_(pages) {
  var seq = pages.filter(function (p) { return p.status === "read" || p.status === "failed"; });
  var kind = function (p) { return p.status === "read" ? p.side : "unknown"; };
  var out = [];
  if (seq.length >= 2 && seq.length % 2 === 0 && /^(back,front)(,back,front)*$/.test(seq.map(kind).join(","))) {
    for (var k = 0; k < seq.length; k += 2) out.push({ front: seq[k + 1], back: seq[k], backFirst: true });
    return out;
  }
  var open = null;
  seq.forEach(function (p) {
    var kd = kind(p);
    if (kd === "front") { if (open) out.push({ front: open }); open = p; }
    else if (kd === "back") { if (open) { out.push({ front: open, back: p }); open = null; } else out.push({ back: p }); }
    else if (open && kind(open) === "front") { out.push({ front: open, back: p }); open = null; }
    else { if (open) out.push({ front: open }); open = p; }
  });
  if (open) out.push({ front: open });
  return out;
}
function echoNameKey_(s) { return String(s || "").toLowerCase().replace(/\b(mr|mrs|ms|miss|smt|shri|sri|master|baby|dr)\b\.?/g, " ").replace(/[^a-z]/g, ""); }
/* 0…1: how alike two handwritten names are (edit distance over the longer name) */
function echoNameSim_(a, b) {
  a = echoNameKey_(a); b = echoNameKey_(b);
  if (!a || !b) return -1;
  if (a === b) return 1;
  var m = a.length, n = b.length, prev = [], curr = [];
  for (var j = 0; j <= n; j++) prev[j] = j;
  for (var i = 1; i <= m; i++) {
    curr = [i];
    for (var j2 = 1; j2 <= n; j2++) curr[j2] = Math.min(prev[j2] + 1, curr[j2 - 1] + 1, prev[j2 - 1] + (a.charAt(i - 1) === b.charAt(j2 - 1) ? 0 : 1));
    prev = curr;
  }
  return 1 - prev[n] / Math.max(m, n);
}
function echoAssemble_(ctx) {
  locked_(function () {
    var props = PropertiesService.getScriptProperties();
    var rows = pagesRead_().rows;
    var groups = {};
    rows.forEach(function (p) { (groups[p.group] = groups[p.group] || []).push(p); });
    var pairs = [], reread = [];
    Object.keys(groups).forEach(function (g) {
      var pages = groups[g].sort(byOrder_);
      if (pages.some(function (p) { return p.status === "queued" || p.status === "held" || p.status === "inqueue"; })) return;   // still being read
      if (!echoGroupClosed_(g, pages, ctx)) return;
      var made = echoPairGroup_(pages);
      // on the new proforma both sides carry the name: where a back fits another front of the same upload far better, they swap
      echoFixByName_(made);
      made.forEach(function (x) { x.group = g; x.count = pages.length; pairs.push(x); });
      if (g.indexOf("r:") === 0) reread.push({ group: g, pages: pages });
    });
    pairs.sort(function (a, b) { return byOrder_(a.front || a.back, b.front || b.back); });
    var gone = [];
    pairs.forEach(function (pr) {
      var c = echoFinalize_(pr, ctx);
      if (!c) return;
      ctx.summary.cases++;
      ctx.summary.made.push({ caseId: c.caseId, echoNo: c.echoNo, name: c.name });
      if (pr.front) gone.push(pr.front.id);
      if (pr.back) gone.push(pr.back.id);
    });
    // a re-read that produced nothing leaves the case as it was
    reread.forEach(function (rr) {
      rr.pages.forEach(function (p) { if (gone.indexOf(p.id) < 0) gone.push(p.id); });
      var c = echoCaseRow_(rr.group.slice(2));
      if (!c || c.status !== "rereading") return;
      c.status = "scanned";
      var why = rr.pages.map(function (p) { return p.error; }).filter(Boolean)[0] || "the pages could not be read";
      c.problems = (c.problems || []).concat(["read again and it failed: " + why]);
      echoCaseNote_(c, "re-read failed: " + why);
      echoCaseWrite_(c);
    });
    pagesDelete_(gone);
    var left = pagesRead_().rows.some(function (p) { return p.status === "queued" || p.status === "held" || p.status === "read" || p.status === "inqueue"; });
    if (left) props.setProperty("ECHO_PENDING", "1"); else props.deleteProperty("ECHO_PENDING");
  }, 30000);
}
function echoFixByName_(made) {
  var both = made.filter(function (x) { return x.front && x.back && x.front.status === "read" && x.back.status === "read"; });
  if (both.length < 2) return;
  var fn = function (x) { return x.front.reading && x.front.reading.name; }, bn = function (x) { return x.back.reading && x.back.reading.backName; };
  for (var i = 0; i < both.length; i++) {
    var a = both[i];
    var own = echoNameSim_(fn(a), bn(a));
    if (own < 0 || own >= 0.6) continue;                       // no name on the back, or it fits
    for (var j = 0; j < both.length; j++) {
      if (j === i) continue;
      var b = both[j];
      if (echoNameSim_(fn(a), bn(b)) >= 0.85 && echoNameSim_(fn(b), bn(a)) >= 0.85) {
        var t = a.back; a.back = b.back; b.back = t; a.byName = true; b.byName = true;
        break;
      }
    }
  }
}
/* one front/back pair becomes a row of "Echo scans" and gets its echo number */
/* the patient line of a case as the lists show it: "54 yrs" → "54", "Male" → "M", "11.11.26" → "11/11/26".
   A "?" (written but not readable) or a placeholder the model echoed back is nothing here; the
   untouched reading is kept beside it and the review screen shows it as a blank to fill in. */
function echoShow_(v) { var t = String(v == null || typeof v === "object" ? "" : v).replace(/\s+/g, " ").trim(); return t === "?" || /^<[^<>]*>$/.test(t) ? "" : t; }
function echoShowAge_(v) { return echoShow_(v).replace(/\s*(yrs?|years?|y\/o|y)\s*\.?$/i, ""); }
function echoShowSex_(v) { var t = echoShow_(v); return /^m(ale)?\b/i.test(t) ? "M" : /^f(emale)?\b/i.test(t) ? "F" : t; }
function echoShowDate_(v) { var t = echoShow_(v), iso = isoFromDmy_(t); return iso ? dmyFromIso_(iso) : t; }
function echoFinalize_(pr, ctx) {
  var F = pr.front || null, B = pr.back || null;
  var fr = F && F.status === "read" ? F.reading : null, br = B && B.status === "read" ? B.reading : null;
  if (!fr && !br) return null;                                  // nothing readable: the pages stay in the failed list
  var s = function (v) { return String(v == null ? "" : v).trim(); };
  var first = F || B;
  var hint = (F && F.hint && F.hint.caseId ? F.hint : null) || (B && B.hint && B.hint.caseId ? B.hint : null) || {};
  var problems = [];
  var name = fr ? echoShow_(fr.name) : "", backName = br ? echoShow_(br.backName) : "";
  if (!F) problems.push("the FRONT side (patient details, measurements, 2D findings) was not among the uploaded pages — fill it in by hand, or upload it and scan again");
  else if (!fr) problems.push("the front side could not be read (" + (F.error || "no reason recorded") + ") — its image is shown; fill the front in by hand or re-read");
  if (!B) problems.push("the BACK side (Doppler, final diagnosis, advice) was not among the uploaded pages — fill it in by hand, or upload it and scan again");
  else if (!br) problems.push("the back side could not be read (" + (B.error || "no reason recorded") + ") — its image is shown; fill the back in by hand or re-read");
  var sim = echoNameSim_(name, backName);
  var sameName = sim >= 0.6;
  if (fr && br && sim >= 0 && !sameName) problems.push("the name on the back (" + backName + ") does not match the front (" + name + ") — make sure both sides are the same patient");
  // the date: the one written on the sheet when it is a believable date, else the day it was uploaded
  var upIso = String(first.uploaded).slice(0, 10);
  var written = fr ? echoShow_(fr.date) : "", writtenBack = br ? echoShow_(br.backDate) : "";
  var iso = isoFromDmy_(written) || (!written ? isoFromDmy_(writtenBack) : "");
  var useIso = iso;
  if (!iso) {
    useIso = upIso;
    problems.push(written || writtenBack ? "the date on the sheet (" + (written || writtenBack) + ") could not be read as a date — the echo number uses the upload date; type the date and the number follows it on the first save"
      : (fr && s(fr.date) === "?") || (br && s(br.backDate) === "?") ? "the date is written on the sheet but could not be read — the echo number uses the upload date; type the date and the number follows it on the first save"
      : "no date was read from the sheet — the echo number uses the upload date; type the date and the number follows it on the first save");
  } else {
    var diff = Math.round((Date.parse(upIso) - Date.parse(iso)) / 86400000);
    if (diff < -1 || diff > 60) {
      useIso = upIso;
      problems.push("the date read from the sheet (" + written + ") is " + (diff < 0 ? "after the day it was uploaded" : "more than 60 days before it was uploaded") +
        " — check it; the echo number uses the upload date and follows the date you confirm on the first save");
    } else if (fr && br && isoFromDmy_(writtenBack) && isoFromDmy_(writtenBack) !== iso) {
      problems.push("the date on the back (" + writtenBack + ") is not the date on the front (" + written + ")");
    }
  }
  // how the two sides were matched
  var g = pr.group || "", pairing = "";
  var both = !!(F && B);
  if (g.indexOf("r:") === 0) pairing = "read again";
  else if (g.indexOf("u:") === 0) pairing = "uploaded from the app";
  else if (g.indexOf("f:") === 0) pairing = pr.count === 2 && both ? "one 2-page PDF" : (both ? "pages " + Math.min(F.page, B.page) + "–" + Math.max(F.page, B.page) : "page " + first.page) + " of " + first.srcName;
  else pairing = both ? "two photos, in file-name order" : "one photo";
  if (pr.backFirst) pairing += " (back side came first)";
  if (pr.byName) pairing += " (matched by the name on both sides)";
  else if (both && sameName) pairing += " · same name on both sides";
  var sure = !both || sameName || pr.byName || (g.indexOf("f:") === 0 && pr.count === 2) || (g.indexOf("u:") === 0 && pr.count === 2) || g.indexOf("r:") === 0;
  if (!sure) problems.push("front and back were put together by their order in the upload — check that the back is this patient's");

  var c = hint.caseId ? echoCaseRow_(hint.caseId) : null;
  var isNew = !c;
  if (isNew) c = { caseId: echoNewCaseId_(), log: "" };
  if (isNew || !c.echoNo) c.echoNo = hint.keepNo && !echoNoTaken_(hint.keepNo) ? hint.keepNo : echoAllocate_(useIso);
  c.status = "scanned";
  c.name = name || backName; c.age = fr ? echoShowAge_(fr.age) : ""; c.sex = fr ? echoShowSex_(fr.sex) : ""; c.date = echoShowDate_(written || writtenBack);
  if (isNew) { c.uploaded = String(first.uploaded).slice(0, 16); c.order = first.order; }
  c.scannedAt = now_("yyyy-MM-dd HH:mm"); c.checkedAt = ""; c.savedBy = "";
  c.pairing = pairing;
  var ref = function (p) { return p ? (p.how === "whole PDF" ? p.fileId + "#" + p.page : p.fileId) : ""; };
  c.frontId = ref(F); c.backId = ref(B);
  c.frontSrc = F ? echoPageWord_(F) : ""; c.backSrc = B ? echoPageWord_(B) : "";
  c.problems = problems;
  c.readBy = {}; if (F && F.readBy) c.readBy.front = F.readBy; if (B && B.readBy) c.readBy.back = B.readBy;
  if ((F && F.think) || (B && B.think)) c.readBy.think = (F && F.think) || B.think;   // the thinking level the sheet was read with
  var viaQ = function (P) { return P && P.hint && P.hint.route === "half"; };
  c.readBy.route = viaQ(F) || viaQ(B) ? "half" : "direct";                               // Google's half-price queue, or read at once
  c.sheetNo = fr ? echoShow_(fr.echoNo) : "";
  c.runId = ctx.runId;
  c.front = fr; c.back = br;
  c.draft = ""; c.draftAt = ""; c.draftBy = ""; c.draftMs = 0; c.filesRemoved = c.filesRemoved || "";
  echoCaseNote_(c, (isNew ? "scanned" : "read again") + ": " + c.echoNo + " · " + (c.name || "name not read") + " · " + pairing + (problems.length ? " · " + problems.length + " note(s)" : ""));
  echoCaseWrite_(c);
  echoLog_(ctx.runId, c.echoNo, "case", isNew ? "scanned" : "read again", (c.name || "name not read") + " · " + pairing + (problems.length ? " · " + problems.join(" | ") : ""));
  if (isNew) ctx.moves.push({ c: c, F: F, B: B });
  return c;
}
/* after the sheet work: the page files take the case's name and move to Scanned/<month> */
function echoFileAway_(ctx) {
  ctx.moves.forEach(function (m) {
    var month = null;
    try { month = echoMonthFolder_(String(m.c.uploaded).slice(0, 7)); } catch (e) { return; }
    var who = String(m.c.name || "").replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
    var done = {};
    [[m.F, "front"], [m.B, "back"]].forEach(function (x) {
      var p = x[0];
      if (!p || done[p.fileId]) return;
      done[p.fileId] = 1;
      try {
        var f = DriveApp.getFileById(p.fileId);
        var ext = (/\.[A-Za-z0-9]{2,5}$/.exec(f.getName()) || [""])[0];
        if (p.how === "whole PDF") f.setName(m.c.echoNo + (who ? " " + who : "") + " (whole PDF)" + ext);
        else f.setName(m.c.echoNo + (who ? " " + who : "") + " " + x[1] + ext);
        f.moveTo(month);
      } catch (e) {}
    });
  });
  ctx.moves = [];
}

/* ============================================================
   What the app asks for
   ============================================================ */
/* pages photographed or chosen in the app: each arrives as its own request
   and waits ("held") until the last one is in, so a pair is never split */
function echoUpload_(req) {
  var gid = String(req.group || "").replace(/[^A-Za-z0-9\-]/g, "").slice(0, 40);
  if (!gid) throw new Error("no upload id");
  var b64 = String(req.b64 || "");
  var mime = String(req.mime || "image/jpeg").toLowerCase();
  if (!/^image\/(jpeg|png|webp)$|^application\/pdf$/.test(mime)) throw new Error("only JPEG / PNG photos or PDF pages can be uploaded");
  var seq = Math.max(1, Number(req.seq) || 1);
  var out = { group: "u:" + gid, queued: 0 };
  if (b64) {
    var bytes = Utilities.base64Decode(b64);
    if (bytes.length > ECHO_MAX_FILE) throw new Error("that page is larger than 20 MB");
    var name = String(req.name || "upload " + seq + (mime === "application/pdf" ? ".pdf" : ".jpg")).replace(/[\\\/:*?"<>|]+/g, " ").slice(0, 120);
    var file = echoFolder_("pages", true).createFile(Utilities.newBlob(bytes, mime, name));
    var now = Date.now();
    var began = /^\d{8}-\d{6}/.test(gid) ? gid.slice(0, 15) : stamp_(now, "yyyyMMdd-HHmmss");
    var p = { id: file.getId(), status: "held", fileId: file.getId(), srcName: name, srcId: file.getId(), page: 1, pages: 1,
      uploaded: stamp_(now), group: out.group, order: began + "|" + gid + "|" + ("00" + seq).slice(-3), how: "photo" };
    locked_(function () { appendText_(pagesTab_(), pageVals_(p)); });
    out.pageId = p.id;
  }
  if (req.last) {
    locked_(function () {
      pagesRead_().rows.forEach(function (r) { if (r.group === out.group && r.status === "held") { r.status = "queued"; pageWrite_(r); out.queued++; } });
      PropertiesService.getScriptProperties().setProperty("ECHO_PENDING", "1");
    });
  }
  return out;
}
function echoStatus_() {
  var props = PropertiesService.getScriptProperties();
  var last = jparse_(props.getProperty("ECHO_LAST"), null);
  var running = jparse_(props.getProperty("ECHO_RUNNING"), null), cutOff = "";
  if (running && running.at) {
    var age = Date.now() - new Date(running.at).getTime();
    if (age > 7 * 60000) { cutOff = "a run that started at " + stamp_(new Date(running.at).getTime(), "dd MMM HH:mm") + " did not finish — it was cut off at Google's 6-minute limit; what it had read is kept and the rest continues"; running = null; }
  }
  var u = echoUsage_();
  var usage = Object.keys(u.counts).map(function (m) { return { model: m, label: mcLabel(m), n: u.counts[m] }; });
  var rest = echoResting_();
  var resting = Object.keys(rest).map(function (m) { return { model: m, label: mcLabel(m), until: stamp_(rest[m] + ECHO_REST_MS, "HH:mm") }; });
  var p = echoPrompts_();
  var inboxUrl = "";
  try { var ib = echoFolder_("inbox", false); if (ib) inboxUrl = ib.getUrl(); } catch (e) {}
  var processedUrl = "";
  try { var pf = echoFolder_("processed", false); if (pf) processedUrl = pf.getUrl(); } catch (e) {}
  var sheetWebUrl = ""; try { sheetWebUrl = ss_().getUrl(); } catch (e) {}
  return { scheduled: echoTriggers_().length > 0 && !echoOff_(), off: echoOff_(), keySet: !!geminiKey_(), keyShared: echoKeyShared_(), queue: echoQueueInfo_(), think: echoThinkInfo_(), train: echoTrainInfo_(), editKeySet: !!prop_("EDIT_KEY"), viewKeySet: !!prop_("VIEW_KEY"),
    sheetWebUrl: sheetWebUrl, promptVersion: p ? String(p.appVersion || "") : "", promptSentAt: p ? String(p.sentAt || "") : "",
    inboxUrl: inboxUrl, processedUrl: processedUrl, everyMin: ECHO_EVERY_MIN, gapSec: echoGapMs_() / 1000, models: echoModels_(), last: last, running: running, cutOff: cutOff,
    usage: usage, last429: u.last429 || "", resting: resting, schedule: echoPlan_(), reserveLeft: echoCappedLeft_(),
    keep: echoKeepN_(), hkOn: !echoHousekeepOff_(), pending: props.getProperty("ECHO_PENDING") === "1", release: SCRIPT_RELEASE };
}
/* the lists on the app's front screen: open cases, the latest closed ones, and the pages waiting or in trouble */
function echoList_(req) {
  var cases = echoCases_().filter(function (c) { return c.status !== "dismissed" || req.all; });
  cases.sort(function (a, b) { return a.order < b.order ? 1 : a.order > b.order ? -1 : 0; });
  var closed = 0, capClosed = Math.max(20, Math.min(1000, Number(req.closed) || 150));
  var out = [];
  cases.forEach(function (c) {
    if (c.status === "saved" || c.status === "dismissed") { if (++closed > capClosed) return; }
    out.push({ caseId: c.caseId, echoNo: c.echoNo, status: c.status, name: c.name, age: c.age, sex: c.sex, date: c.date,
      uploaded: c.uploaded, scannedAt: c.scannedAt, checkedAt: c.checkedAt, savedBy: c.savedBy, pairing: c.pairing,
      front: !!c.frontId, back: !!c.backId, frontSrc: c.frontSrc, backSrc: c.backSrc, problems: c.problems, readBy: c.readBy,
      openedBy: c.openedBy, draftAt: c.draftAt, draftBy: c.draftBy, filesRemoved: c.filesRemoved, sheetNo: c.sheetNo });
  });
  var pages = [];
  var sh = ss_().getSheetByName(PAGES_TAB);
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, PAGES_HEAD.length - 1).getValues().forEach(function (v) {
      if (!cell(v[0])) return;
      var p = pageObj_(v.concat([""]), 0);
      pages.push({ id: p.id, status: p.status, name: p.srcName, page: p.page, pages: p.pages, uploaded: String(p.uploaded).slice(0, 16), side: p.side,
        error: p.error, tries: p.tries, group: p.group, readAt: String(p.readAt).slice(0, 16), readBy: p.readBy, rereadOf: p.hint && p.hint.caseId ? p.hint.caseId : "" });
    });
  }
  return { cases: out, pages: pages, closedShown: Math.min(closed, capClosed), closedTotal: closed };
}
function echoCase_(req) {
  var c = echoCaseRow_(String(req.caseId || ""));
  if (!c) return { found: false };
  return { found: true, caseId: c.caseId, echoNo: c.echoNo, status: c.status, name: c.name, age: c.age, sex: c.sex, date: c.date,
    uploaded: c.uploaded, scannedAt: c.scannedAt, checkedAt: c.checkedAt, savedBy: c.savedBy, pairing: c.pairing,
    hasFront: !!c.frontId, hasBack: !!c.backId, frontSrc: c.frontSrc, backSrc: c.backSrc, problems: c.problems, readBy: c.readBy,
    openedBy: c.openedBy, draft: c.draft, draftAt: c.draftAt, draftBy: c.draftBy, draftMs: c.draftMs, filesRemoved: c.filesRemoved,
    sheetNo: c.sheetNo, front: c.front, back: c.back, log: c.log };
}
/* One page image for the review screen: by case and side, by a saved report's
   echo number and side, or a page from the waiting / failed list. */
function echoPageFile_(req) {
  var ref = "", side = String(req.side || "") === "back" ? "back" : "front";
  if (req.pageId) {
    var hit = pagesRead_().rows.filter(function (p) { return p.id === String(req.pageId); })[0];
    if (!hit) throw new Error("that page is no longer in the list");
    ref = hit.how === "whole PDF" ? hit.fileId + "#" + hit.page : hit.fileId;
  } else if (req.caseId) {
    var c = echoCaseRow_(String(req.caseId));
    if (!c) throw new Error("that case is no longer in the sheet");
    if (c.filesRemoved) return { removed: c.filesRemoved };
    ref = side === "back" ? c.backId : c.frontId;
  } else if (req.echoNo) {
    var r = regFind_(String(req.echoNo));
    if (!r) throw new Error("that report is not in the registry");
    ref = regRowObj_(r.sh, r.row, r.have)[side === "back" ? "Back file id" : "Front file id"] || "";
  }
  if (!ref) return { none: true };
  var hash = ref.indexOf("#"), id = hash > 0 ? ref.slice(0, hash) : ref, page = hash > 0 ? Number(ref.slice(hash + 1)) : 0;
  var f;
  try { f = DriveApp.getFileById(id); } catch (e) { return { removed: "from Drive" }; }
  if (f.isTrashed()) return { removed: "from Drive (in the bin)" };
  if (!echoOwns_(f)) throw new Error("that file is not one of the scanner's");
  var blob = f.getBlob(), mime = String(blob.getContentType() || f.getMimeType() || "").toLowerCase();
  // a photo format browsers cannot show (iPhone HEIC): Drive's own JPEG rendering of it
  if (/hei[cf]/.test(mime)) {
    try {
      var t = UrlFetchApp.fetch("https://drive.google.com/thumbnail?id=" + id + "&sz=w2000", { headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
      if (t.getResponseCode() === 200 && /^image\//.test(String(t.getHeaders()["Content-Type"] || ""))) { blob = t.getBlob(); mime = String(t.getHeaders()["Content-Type"]).split(";")[0]; }
    } catch (e) {}
  }
  return { fileId: id, name: f.getName(), mime: mime, page: page, url: f.getUrl(), b64: Utilities.base64Encode(blob.getBytes()) };
}
/* "Save draft" on the review screen: the case as the resident left it, kept on its row so any device opens it that way */
function echoDraft_(req) {
  var c = echoCaseRow_(String(req.caseId || ""));
  if (!c) throw new Error("this case is no longer in the sheet");
  var d = String(req.draft || "");
  if (d.length > 49000) throw new Error("this case is too large to keep as a draft in the sheet (" + d.length + " characters)");
  c.draft = d; c.draftAt = now_("yyyy-MM-dd HH:mm"); c.draftBy = String(req.by || ""); c.draftMs = Number(req.ms) || Date.now();
  echoCaseNote_(c, "draft saved" + (c.draftBy ? " by " + c.draftBy : ""));
  echoCaseWrite_(c);
  return { draftAt: c.draftAt, draftBy: c.draftBy, draftMs: c.draftMs };
}
function echoMark_(req) {
  var mark = String(req.mark || ""), by = String(req.by || "");
  if (req.pageId) {
    // a page in the failed / not-a-proforma list is cleared away: its file goes to Failed
    if (mark !== "dismissed") return { marked: false };
    var p = pagesRead_().rows.filter(function (x) { return x.id === String(req.pageId); })[0];
    if (!p) return { marked: false };
    try { var f = DriveApp.getFileById(p.fileId); if (!f.isTrashed()) f.moveTo(echoFolder_("failed", true)); } catch (e) {}
    pagesDelete_([p.id]);
    return { marked: true };
  }
  var c = echoCaseRow_(String(req.caseId || ""));
  if (!c) return { marked: false };
  var now = now_("yyyy-MM-dd HH:mm");
  if (mark === "opened") c.openedBy = (by ? by + " " : "") + now;
  else if (mark === "dismissed") { if (c.status === "saved") throw new Error("this case is saved in the registry — remove the report there instead"); c.status = "dismissed"; echoCaseNote_(c, "dismissed" + (by ? " by " + by : "")); }
  else if (mark === "restore") { if (c.status === "dismissed") { c.status = "scanned"; echoCaseNote_(c, "restored" + (by ? " by " + by : "")); } }
  else return { marked: false };
  echoCaseWrite_(c);
  return { marked: true };
}
/* read again from scratch: a failed page goes back in the queue; a scanned
   case has both its pages read again and keeps its echo number */
function echoRetry_(req) {
  var props = PropertiesService.getScriptProperties();
  if (req.pageId) {
    var p = pagesRead_().rows.filter(function (x) { return x.id === String(req.pageId); })[0];
    if (!p) return { retried: false };
    p.status = "queued"; p.tries = 0; p.error = ""; p.side = ""; p.reading = null;
    pageWrite_(p);
    props.setProperty("ECHO_PENDING", "1");
    return { retried: true, group: p.group };
  }
  var c = echoCaseRow_(String(req.caseId || ""));
  if (!c) return { retried: false };
  if (c.status === "saved") throw new Error("this case is already saved — open the report and correct it there");
  if (c.filesRemoved) throw new Error("this case's page images were removed from Drive on " + c.filesRemoved + " — upload the sheet again");
  if (!c.frontId && !c.backId) throw new Error("this case has no page images to read again");
  var group = "r:" + c.caseId, sh = pagesTab_(), n = 0;
  [[c.frontId, c.frontSrc, 0], [c.backId, c.backSrc, 1]].forEach(function (x) {
    if (!x[0]) return;
    var hash = x[0].indexOf("#"), fileId = hash > 0 ? x[0].slice(0, hash) : x[0], page = hash > 0 ? Number(x[0].slice(hash + 1)) : 1;
    var id = x[0] + "~r";
    if (findRow_(sh, 1, id)) return;
    appendText_(sh, pageVals_({ id: id, status: "queued", fileId: fileId, srcName: x[1] || "page", srcId: fileId, page: page, pages: 1,
      uploaded: c.uploaded + ":00", group: group, order: (c.order || "") + "|r|" + x[2], how: hash > 0 ? "whole PDF" : "re-read",
      hint: { caseId: c.caseId, keepNo: c.echoNo } }));
    n++;
  });
  c.status = "rereading"; c.draft = ""; c.draftAt = ""; c.draftBy = ""; c.draftMs = 0;
  echoCaseNote_(c, "queued to be read again" + (req.by ? " by " + req.by : ""));
  echoCaseWrite_(c);
  props.setProperty("ECHO_PENDING", "1");
  return { retried: true, group: group, pages: n };
}

/* ============================================================
   Housekeeping — at most once an hour, at the end of an automatic run
   ============================================================ */
function echoKeepN_() { var v = Number(prop_("ECHO_KEEP")); return isFinite(v) && v >= 50 ? Math.round(v) : ECHO_KEEP_DEFAULT; }
function echoHousekeepOff_() { return prop_("ECHO_HOUSEKEEP_OFF") === "1"; }
function echoHousekeepSet_(req) {
  var hp = PropertiesService.getScriptProperties();
  if (req.on != null) { if (req.on) hp.deleteProperty("ECHO_HOUSEKEEP_OFF"); else hp.setProperty("ECHO_HOUSEKEEP_OFF", "1"); }
  if (req.keep != null) { var kk = Number(req.keep); if (!isFinite(kk) || kk < 50) throw new Error("the limit must be at least 50 cases"); hp.setProperty("ECHO_KEEP", String(Math.round(kk))); }
  return { hkOn: !echoHousekeepOff_(), keep: echoKeepN_() };
}
function runEchoHousekeepingNow() { PropertiesService.getScriptProperties().deleteProperty("ECHO_HK_AT"); var r = echoHousekeep_("manual"); Logger.log(r || "Nothing to tidy."); return r; }
function echoHousekeep_(runId) {
  var props = PropertiesService.getScriptProperties();
  var lastAt = Number(props.getProperty("ECHO_HK_AT")) || 0;
  if (Date.now() - lastAt < 3600000) return "";
  props.setProperty("ECHO_HK_AT", String(Date.now()));
  var notes = [];
  var day = 86400000, now = Date.now();
  locked_(function () {
    // 1. app uploads never finished (the phone went away): read what arrived
    // 2. failed / not-a-proforma pages a week old leave the list
    var old = [];
    pagesRead_().rows.forEach(function (p) {
      var age = now - istMs_(p.uploaded);
      if (p.status === "held" && age > 15 * 60000) { p.status = "queued"; pageWrite_(p); props.setProperty("ECHO_PENDING", "1"); }
      else if ((p.status === "failed" || p.status === "other") && age > 7 * day) old.push(p);
    });
    if (old.length) {
      var failedDir = echoFolder_("failed", true);
      old.forEach(function (p) { try { var f = DriveApp.getFileById(p.fileId); if (!f.isTrashed()) f.moveTo(failedDir); } catch (e) {} });
      pagesDelete_(old.map(function (p) { return p.id; }));
      notes.push(old.length + " old failed page(s) cleared from the list");
    }
  });
  // 3. page images: kept for the latest ECHO_KEEP checked cases
  if (!echoHousekeepOff_()) {
    var withFiles = echoCases_().filter(function (c) { return (c.frontId || c.backId) && !c.filesRemoved && (c.status === "saved" || c.status === "dismissed"); });
    var over = withFiles.length - echoKeepN_();
    if (over > 0) {
      withFiles.sort(function (a, b) { return a.order < b.order ? -1 : a.order > b.order ? 1 : 0; });
      var pick = withFiles.slice(0, Math.min(over, 60)), n = 0, when = now_("yyyy-MM-dd HH:mm");
      pick.forEach(function (c) {
        [c.frontId, c.backId].forEach(function (ref) {
          if (!ref) return;
          try { var f = DriveApp.getFileById(ref.split("#")[0]); if (!f.isTrashed()) { f.setTrashed(true); n++; } } catch (e) {}
        });
        locked_(function () { var full = echoCaseRow_(c.caseId); if (full) { full.filesRemoved = when; echoCaseNote_(full, "page images removed from Drive (housekeeping)"); echoCaseWrite_(full); } });
      });
      notes.push("page images of the " + pick.length + " oldest checked case(s) removed from Drive (" + n + " file(s))");
    }
    // 4. uploaded PDFs already cut into pages: a week, then the bin; the Failed folder: a month
    //    (an upload that belongs to someone else cannot be binned by this script: it stays, and is passed over)
    [["originals", 7], ["failed", 30]].forEach(function (x) {
      try {
        var it = echoFolder_(x[0], true).getFiles(), k = 0, seen = 0;
        while (it.hasNext() && k < 60 && seen < 400) {
          var f = it.next(); seen++;
          if (now - f.getLastUpdated().getTime() <= x[1] * day) continue;
          try { f.setTrashed(true); k++; } catch (e) {}
        }
      } catch (e) {}
    });
  }
  // 5. the scans tab: closed cases whose images are gone move to the archive tab (short columns only)
  locked_(function () {
    var closed = echoCases_().filter(function (c) { return (c.status === "saved" || c.status === "dismissed") && (c.filesRemoved || (!c.frontId && !c.backId)); });
    if (closed.length <= ECHO_ARCHIVE_OVER) return;
    closed.sort(function (a, b) { return a.order < b.order ? -1 : a.order > b.order ? 1 : 0; });
    var move = closed.slice(0, Math.min(200, closed.length - ECHO_ARCHIVE_OVER + 100));
    var arch = sheet(ARCHIVE_TAB, SCANS_HEAD.slice(0, SCANS_LIGHT));
    var start = arch.getLastRow() + 1;
    var vals = move.map(function (c) { return caseVals_(c); });
    ensureCols(arch, SCANS_LIGHT);
    if (start + vals.length - 1 > arch.getMaxRows()) arch.insertRowsAfter(arch.getMaxRows(), vals.length + 50);
    arch.getRange(start, 1, vals.length, SCANS_LIGHT).setNumberFormat("@").setValues(vals);
    var sh = scansTab_(), ids = {};
    move.forEach(function (c) { ids[c.caseId] = 1; });
    var col = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    for (var i = col.length - 1; i >= 0; i--) if (ids[cell(col[i][0])]) sh.deleteRow(i + 2);
    notes.push(move.length + " old case(s) moved to the archive tab");
  });
  // 6. the log: the oldest lines go once it is long
  try {
    var lg = ss_().getSheetByName(LOG_TAB);
    if (lg && lg.getLastRow() > 6000) lg.deleteRows(2, 2000);
  } catch (e) {}
  if (notes.length) echoLog_(runId, "", "housekeeping", "ok", notes.join("; "));
  return notes.join("; ");
}
