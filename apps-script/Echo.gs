/* Echo.gs — release 13.81. The echo scanner, closed in one closure so none of its names meet Code.gs's. */
var ECHO = (function () {
/* LTMGH Echo Report Scanner — the echo part of the CAG · PTCA scanner's
 * sheet script (Echo.gs, beside Code.gs in the same Apps Script project).
 * Release 13.74: the app (index.html + echo.html) and the script carry the
 * same number, and GitHub Actions deploys both from the repo.
 *
 * Everything here sits inside one closure (ECHO), so not one of its names
 * can clash with Code.gs; only the few functions below are global:
 *   echoTick                – the 5-minute trigger
 *   echoCheckGeminiModels   – echo's own daily model check
 *   setupEchoScanner / removeEchoScanner – run once from the editor
 * The app reaches it on the same web-app URL with ?app=echo
 * (Code.gs's doGet/doPost hand those requests here).
 *
 * WHAT IT DOES
 * Residents drop scanned PDFs (one per patient, front + back) into the
 * "Echo scans/Echo scan uploads" Drive folder. Every 5 minutes this script reads each page
 * with Gemini, puts the front and back together into one case and gives it
 * its ECHO NUMBER  E-DDMMYY-NNN  (study date, then that day's order). The
 * app lists the cases; a resident checks one against the page images and
 * saves it into the registry tab for that year ("Echo 2026", "Echo 2027" …).
 *
 * KEPT APART FROM THE CAG/PTCA SCANNER
 *   ECHO_GEMINI_KEY  its own Gemini key — make it in a Google Cloud project
 *                    of its own so its quota and bill are its own. Until it
 *                    is set, echo borrows GEMINI_KEY and the app says so.
 *   ECHO_THINKING    its own thinking level (set from the app)
 *   tabs             Echo <year>, Echo scans, Echo pages, Echo costs,
 *                    Echo accuracy, Echo training, Echo log, Echo prompts,
 *                    Echo counters, Echo settings, Echo scans archive
 *   Drive            Echo scans: Echo scan uploads, Echo processed, Echo training data
 *   lock             the owner's user lock (Code.gs uses the script lock)
 *   shared           EDIT_KEY / VIEW_KEY, the sheet itself, and Apps Script's
 *                    daily trigger run time for the account.
 *
 * SET UP ONCE (after the deploy has put Echo.gs in the project)
 *   1. Script properties → ECHO_GEMINI_KEY = <key from the new project>
 *   2. Run setupEchoScanner from the editor; share the Echo scan uploads folder
 *      it prints with the residents.
 *
 * OPTIONAL SCRIPT PROPERTIES
 *   ECHO_INBOX        top Drive folder, default "Echo scans" (inside it:
 *                     "Echo scan uploads" for the residents, "Echo processed",
 *                     "Echo training data")
 *   ECHO_GAP_SEC      seconds between steps, default 3
 *   ECHO_MODEL_READ   Gemini model for reading (default: the best Flash
 *                     model the daily check found usable)
 *   ECHO_WINDOW       when the automatic checks may read. Unset (default):
 *                     the CAG/PTCA scanner's hours (BATCH_WINDOW, 20:00-04:00);
 *                     "always", or two times such as 08:00-20:00, for its own
 *   ECHO_RESERVE      requests of the day kept back for scans started from
 *                     the app (default 0)
 *   ECHO_KEEP         page images are kept in Drive for the latest N checked
 *                     cases (default 1500); older ones are removed
 *   ECHO_TRAIN_OFF    1 = no training copies
 *   ECHO_HALF_PRICE   off = no half-price queue (default on: automatic runs
 *                     send the waiting pages to Google's Batch API at half
 *                     price; "Scan the inbox now" always reads at once)
 *   ECHO_QUEUE_HOURS  a job not back after this many hours (default 6) is
 *                     cancelled and its pages read directly
 */

var SCRIPT_VERSION = 1;            // the app checks this number
var SCRIPT_RELEASE = "13.81";
var ECHO_TZ = "Asia/Kolkata";

var REG_PREFIX = "Echo ";          // registry tabs: "Echo 2026"
var REG_KEY = "Echo No";
var SCANS_TAB = "Echo scans", PAGES_TAB = "Echo pages", LOG_TAB = "Echo log", PROMPTS_TAB = "Echo prompts",
    COUNTERS_TAB = "Echo counters", SETTINGS_TAB = "Echo settings", ARCHIVE_TAB = "Echo scans archive";

function doPost(e) { return handle(e); }
function doGet(e)  { return handle(e); }

function handle(e) {
  var req = {};
  try {
    if (e && e.postData && e.postData.contents) req = JSON.parse(e.postData.contents);
    else if (e && e.parameter) req = e.parameter;
  } catch (err) { return out({ ok: false, error: "bad request" }); }
  if (!req || typeof req !== "object") req = {};
  var action = String(req.action || "whoami");
  var canEdit = editAllowed(req.key), canView = viewAllowed(req.key);
  var base = { ok: true, canEdit: canEdit, canView: canView, v: SCRIPT_VERSION, release: SCRIPT_RELEASE };
  var reply = function (o) { return out(Object.assign({}, base, o || {})); };
  var deny = function (msg) { return out({ ok: false, error: msg, canEdit: canEdit, canView: canView, v: SCRIPT_VERSION }); };
  var NO_EDIT = "This device is view-only. Add the edit key in Settings to make changes.";
  var NO_VIEW = "This sheet needs a key to be read. Add the edit key (or the view key) in Settings.";
  try {
    /* ---- nothing that names a patient ---- */
    if (action === "whoami") return reply({ modelCheck: modelsSummary_(), scanner: canView ? echoStatus_() : null, needsKey: !canView });
    if (action === "models" || action === "modelsCheck") {
      if (action === "modelsCheck" && !canEdit) return deny(NO_EDIT);
      return reply(modelsInfo_(action === "modelsCheck"));
    }
    /* ---- reading: no lock, the sheet is only looked at ---- */
    var READS = { echoStatus: 1, echoList: 1, echoCase: 1, echoPageFile: 1, regSearch: 1, regGet: 1, regDay: 1, settingsGet: 1, echoCostList: 1, echoAccList: 1, echoTrainList: 1 };
    if (READS[action]) {
      if (!canView) return deny(NO_VIEW);
      switch (action) {
        case "echoStatus":   return reply(echoStatus_());
        case "echoList":     return reply(echoList_(req));
        case "echoCase":     return reply(echoCase_(req));
        case "echoPageFile": return reply(echoPageFile_(req));
        case "regSearch":    return reply(regSearch_(req));
        case "regGet":       return reply(regGet_(req));
        case "regDay":       return reply(regDay_(req));
        case "settingsGet":  return reply(settingsGet_());
        case "echoCostList": return reply(echoCostList_(req));
        case "echoAccList":  return reply(echoAccList_(req));
        case "echoTrainList": return reply(echoTrainList_(req));
      }
    }
    /* ---- changes: the edit key, and a short lock around the sheet work ---- */
    var WRITES = { echoPrompts: 1, echoUpload: 1, echoRunNow: 1, echoRetry: 1, echoMark: 1, echoDraft: 1,
                   regSave: 1, regRemove: 1, settingsSave: 1, echoScheduleSet: 1, echoHousekeepSet: 1, echoThinkSet: 1, echoCostPricesSet: 1, echoTrainSet: 1, echoQueueSet: 1 };
    if (!WRITES[action]) return deny("unknown action " + action);
    if (!canEdit) return deny(NO_EDIT);
    // a scan started from the app runs for minutes and takes its own short locks
    if (action === "echoRunNow") return reply(echoTick({ fromApp: true, group: String(req.group || ""), caseId: String(req.caseId || "") }));
    if (action === "echoUpload") return reply(echoUpload_(req));          // Drive work first, lock inside
    if (action === "regSave") {
      // the row (and the accuracy count) under the lock; the training copy after it — Drive copies are slow
      var saved = locked_(function () {
        var s = regSave_(req);
        try { s.acc = echoAccLog_(s.echoNo, String(req.caseId || ""), req.acc, req.by); } catch (e) { s.accError = String(e && e.message || e); }
        return s;
      });
      if (req.caseId && req.acc) { try { saved.train = echoTrainNote_(req, saved); } catch (e) { saved.trainError = String(e && e.message || e); } }
      return reply(saved);
    }
    return reply(locked_(function () {
      switch (action) {
        case "echoPrompts":      return echoSavePrompts_(req);
        case "echoRetry":        return echoRetry_(req);
        case "echoMark":         return echoMark_(req);
        case "echoDraft":        return echoDraft_(req);
        case "regRemove":        return regRemove_(req);
        case "settingsSave":     return settingsSave_(req);
        case "echoScheduleSet":  return echoScheduleSet_(req);
        case "echoHousekeepSet": return echoHousekeepSet_(req);
        case "echoThinkSet":     return echoThinkSet_(req);
        case "echoCostPricesSet": return echoCostPricesSet_(req);
        case "echoTrainSet":     return echoTrainSet_(req);
        case "echoQueueSet":     return echoQueueSet_(req);
      }
    }));
  } catch (err) {
    return out({ ok: false, error: String(err && err.message || err), canEdit: canEdit, canView: canView, v: SCRIPT_VERSION });
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* The sheet is locked only for the moments it is written to — never while
   Gemini is being waited on — so a resident saving a report does not have to
   wait for a scan that is running. */
function locked_(fn, waitMs) {
  // not the script lock Code.gs uses: echo's sheet writes never wait for the CAG/PTCA scanner's.
  // The web app and the triggers all run as the sheet's owner, so the owner's user lock covers every echo run.
  var lock = LockService.getUserLock() || LockService.getScriptLock();
  if (!lock.tryLock(waitMs || 25000)) throw new Error("The sheet is busy — try again in a few seconds.");
  try { return fn(); } finally { try { lock.releaseLock(); } catch (x) {} }
}

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function editAllowed(key) {
  var want = prop_("EDIT_KEY");
  return !want || String(key || "") === String(want);
}
/* reading is open to anyone with the web-app URL unless VIEW_KEY is set */
function viewAllowed(key) {
  var view = prop_("VIEW_KEY");
  if (!view) return true;
  var k = String(key || "");
  var edit = prop_("EDIT_KEY");
  return k === String(view) || (!!edit && k === String(edit));
}

/* ---------- sheet helpers ---------- */
function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }
/* A range wider than the sheet's grid throws, so grow the grid first. */
function ensureCols(sh, n) {
  var maxc = sh.getMaxColumns();
  if (maxc < n) sh.insertColumnsAfter(maxc, n - maxc);
}
function sheet(name, head) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    if (head) { ensureCols(sh, head.length); sh.getRange(1, 1, 1, head.length).setValues([head]); sh.setFrozenRows(1); }
  } else if (head && sh.getLastRow() === 0) {
    ensureCols(sh, head.length);
    sh.getRange(1, 1, 1, head.length).setValues([head]);
  }
  return sh;
}
function headersOf(sh) {
  if (sh.getLastColumn() === 0 || sh.getLastRow() === 0) return [];
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
}
function cell(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm:ss");
  return v == null ? "" : String(v);
}
function now_(fmt) { return Utilities.formatDate(new Date(), ECHO_TZ, fmt || "yyyy-MM-dd HH:mm:ss"); }
function stamp_(ms, fmt) { return Utilities.formatDate(new Date(ms), ECHO_TZ, fmt || "yyyy-MM-dd HH:mm:ss"); }
function jparse_(s, d) { try { var x = JSON.parse(String(s || "")); return x == null ? d : x; } catch (e) { return d; } }
function cap_(s, n) { s = String(s == null ? "" : s); n = n || 49000; return s.length > n ? s.slice(0, n - 100) + "…(cut)" : s; }
/* the row (2 or more) whose cell in column `col` is exactly `value`; 0 when absent */
function findRow_(sh, col, value) {
  if (!sh || col < 1 || sh.getLastRow() < 2 || value === "" || value == null) return 0;
  var hit = sh.getRange(2, col, sh.getLastRow() - 1, 1).createTextFinder(String(value)).matchEntireCell(true).matchCase(true).findNext();
  return hit ? hit.getRow() : 0;
}

/* ---------- small settings shared by every device ("Echo settings" tab) ----------
   Key | Value | Updated | By.  Used for the doctors printed on the report's
   letterhead; an empty value means "use the app's built-in list". */
var SETTINGS_KEYS = ["letterhead"];
function settingsGet_() {
  var sh = ss_().getSheetByName(SETTINGS_TAB);
  var o = { settings: {}, updatedAt: "", by: "" };
  if (!sh || sh.getLastRow() < 2) return o;
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(function (r) {
    var k = String(r[0] || "");
    if (SETTINGS_KEYS.indexOf(k) < 0) return;
    o.settings[k] = cell(r[1]);
    var u = cell(r[2]); if (u > o.updatedAt) { o.updatedAt = u; o.by = cell(r[3]); }
  });
  return o;
}
function settingsSave_(req) {
  var sh = sheet(SETTINGS_TAB, ["Key", "Value", "Updated", "By"]);
  var now = now_("yyyy-MM-dd HH:mm"), by = String(req.by || "");
  var s = req.settings && typeof req.settings === "object" ? req.settings : {};
  SETTINGS_KEYS.forEach(function (k) {
    if (s[k] == null) return;
    var v = String(s[k]);
    if (v.length > 49000) throw new Error("that list is longer than a cell can hold");
    textRow_(sh, findRow_(sh, 1, k) || sh.getLastRow() + 1, [k, v, now, by]);   // as text: nothing is re-read as a date or a formula
  });
  return { updatedAt: now, by: by };
}

/* ============================================================
   Echo numbers:  E-DDMMYY-NNN
   The counter for each day lives in the "Echo counters" tab. A number is
   never given twice: before one is handed out it is looked for in the
   scans tab and in that year's registry.
   ============================================================ */
function echoNoOf_(dateIso, n) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateIso || ""));
  if (!m) throw new Error("bad date for an echo number: " + dateIso);
  return "E-" + m[3] + m[2] + m[1].slice(2) + "-" + (n < 1000 ? ("00" + n).slice(-3) : String(n));
}
function echoNoParts_(no) {
  var m = /^E-(\d{2})(\d{2})(\d{2})-(\d{3,5})$/.exec(String(no || "").trim());
  if (!m) return null;
  return { dateIso: "20" + m[3] + "-" + m[2] + "-" + m[1], year: "20" + m[3], n: Number(m[4]) };
}
function isoOk_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return false;
  var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}
/* "11/11/26", "11-11-2026", "11.11.26" → "2026-11-11"; "" when it is not a real date */
function isoFromDmy_(v) {
  var m = /^\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2}|\d{4})\s*$/.exec(String(v == null ? "" : v));
  if (!m) return "";
  var y = Number(m[3]); if (y < 100) y += 2000;
  var iso = y + "-" + ("0" + Number(m[2])).slice(-2) + "-" + ("0" + Number(m[1])).slice(-2);
  return isoOk_(iso) ? iso : "";
}
function dmyFromIso_(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return m ? m[3] + "/" + m[2] + "/" + m[1].slice(2) : "";
}
/* a date as typed in either form → "dd/mm/yy" for comparing */
function dmyNorm_(v) {
  var s = String(v == null ? "" : v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return dmyFromIso_(s.slice(0, 10));
  var iso = isoFromDmy_(s);
  return iso ? dmyFromIso_(iso) : s;
}
function echoNoTaken_(no) {
  var sc = ss_().getSheetByName(SCANS_TAB);
  if (sc && findRow_(sc, 2, no)) return true;
  return !!regFind_(no);
}
/* The next number of that day. The caller holds the lock. */
function echoAllocate_(dateIso) {
  if (!isoOk_(dateIso)) dateIso = now_("yyyy-MM-dd");
  var sh = sheet(COUNTERS_TAB, ["Date", "Last number", "Updated"]);
  var row = findRow_(sh, 1, dateIso);
  var n = row ? (Number(sh.getRange(row, 2).getDisplayValue()) || 0) : 0;
  var no;
  do { n++; no = echoNoOf_(dateIso, n); } while (echoNoTaken_(no));
  textRow_(sh, row || sh.getLastRow() + 1, [dateIso, String(n), now_()]);
  return no;
}
/* A number that was given and never used (the date on the sheet was
   corrected before the first save) goes back, when it was the day's last. */
function echoRelease_(no) {
  var p = echoNoParts_(no);
  if (!p || echoNoTaken_(no)) return false;
  var sh = ss_().getSheetByName(COUNTERS_TAB);
  var row = sh ? findRow_(sh, 1, p.dateIso) : 0;
  if (!row || Number(sh.getRange(row, 2).getDisplayValue()) !== p.n) return false;
  textRow_(sh, row, [p.dateIso, String(p.n - 1), now_()]);
  return true;
}
/* every cell of a row as plain text, so ids, dates and numbers stay exactly as written */
function textRow_(sh, row, values) {
  ensureCols(sh, values.length);
  if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), row - sh.getMaxRows());
  sh.getRange(row, 1, 1, values.length).setNumberFormat("@").setValues([values.map(function (v) { return v == null ? "" : String(v); })]);
}
function appendText_(sh, values) { var r = sh.getLastRow() + 1; textRow_(sh, r, values); return r; }

/* ============================================================
   The registry: one tab per year ("Echo 2026"), one row per report.
   The app sends the column headings with the values, so a field added to
   the app later simply becomes a new column at the end. Columns this script
   fills itself are listed in REG_SYS.
   ============================================================ */
var REG_SYS = ["Checked by", "Checked at", "Saved by", "Saved at", "Edits", "Last change",
               "Uploaded at", "Scanned at", "Read by", "Scan case id", "Front page", "Back page", "Front file id", "Back file id"];
function regSheetName_(year) { return REG_PREFIX + year; }
function regSheets_() {
  var list = [];
  ss_().getSheets().forEach(function (sh) {
    var m = /^Echo (\d{4})$/.exec(sh.getName());
    if (m) list.push({ sh: sh, year: Number(m[1]) });
  });
  list.sort(function (a, b) { return b.year - a.year; });
  return list;
}
/* the registry row of an echo number: { sh, row, have } or null */
function regFind_(echoNo) {
  var p = echoNoParts_(echoNo);
  var tabs = regSheets_();
  if (p) tabs.sort(function (a, b) { return (String(b.year) === p.year ? 1 : 0) - (String(a.year) === p.year ? 1 : 0); });
  for (var i = 0; i < tabs.length; i++) {
    var have = headersOf(tabs[i].sh);
    var col = have.indexOf(REG_KEY) + 1;
    var row = col ? findRow_(tabs[i].sh, col, String(echoNo)) : 0;
    if (row) return { sh: tabs[i].sh, row: row, have: have };
  }
  return null;
}
/* one row as { heading: shown text } — display values, so 38 is "38" and a date never turns into a Date */
function regRowObj_(sh, row, have) {
  var vals = sh.getRange(row, 1, 1, have.length).getDisplayValues()[0];
  var o = {};
  have.forEach(function (h, i) { if (h) o[h] = String(vals[i] == null ? "" : vals[i]); });
  return o;
}
/* A plain number in a numeric column is written as a number (so the registry can be sorted, averaged and
   charted) under a pattern that shows exactly the decimals it was written with: 52 → "0", 0.9 → "0.0",
   1.25 → "0.00". (A pattern with optional decimals, 0.###, would show 52 as "52." — and what the cell
   shows is what is read back.) Anything else — "55-60", "58 x 49", "07" — stays text, exactly as written. */
var REG_NUM_RE = /^-?(0|[1-9]\d{0,5})(\.\d{1,3})?$/;
function regNumFmt_(v) {
  var t = String(v), dot = t.indexOf(".");
  return dot < 0 ? "0" : "0." + new Array(t.length - dot).join("0");
}

function regSave_(req) {
  var headers = (req.headers || []).map(String);
  var values = (req.values || []).map(function (v) { return v == null ? "" : String(v); });
  var types = (req.types || []).map(String);
  if (!headers.length || headers.length !== values.length) throw new Error("no fields");
  if (headers.indexOf(REG_KEY) < 0) throw new Error("the fields carry no '" + REG_KEY + "' column");
  var by = String(req.by || "").trim();
  var source = String(req.source || "app");
  var dateIso = isoOk_(req.dateIso) ? String(req.dateIso) : "";
  var caseId = String(req.caseId || "");
  var c = caseId ? echoCaseRow_(caseId) : null;
  var no = String(req.echoNo || (c ? c.echoNo : "") || "").trim();
  if (no && !echoNoParts_(no)) throw new Error("that is not an echo number: " + no);
  var existing = no ? regFind_(no) : null;
  var renumbered = "", old = "";

  // The first save of a scanned case whose date was corrected on the review
  // screen: the number follows the corrected date (nothing has been printed
  // under the old one yet). Once a report has been saved its number is fixed.
  if (no && !existing && dateIso && echoNoParts_(no).dateIso !== dateIso && (!c || c.status !== "saved")) {
    old = no;
    if (c) { c.echoNo = ""; echoCaseWrite_(c); }       // frees the old number before it is looked for
    no = echoAllocate_(dateIso);
    echoRelease_(old);
    renumbered = old;
  }
  if (!no) no = echoAllocate_(dateIso || now_("yyyy-MM-dd"));
  var parts = echoNoParts_(no);

  var sh = existing ? existing.sh : sheet(regSheetName_(parts.year), null);
  var have = existing ? existing.have : headersOf(sh);
  var wanted = headers.concat(REG_SYS.filter(function (h) { return headers.indexOf(h) < 0; }));
  var added = false;
  if (!have.length) { have = wanted.slice(); added = true; }
  else wanted.forEach(function (h) { if (have.indexOf(h) < 0) { have.push(h); added = true; } });
  if (added) {
    ensureCols(sh, have.length);
    sh.getRange(1, 1, 1, have.length).setNumberFormat("@").setValues([have]);
    try { sh.setFrozenRows(1); } catch (e) {}
  }
  var prev = existing ? regRowObj_(sh, existing.row, have) : {};
  var now = now_();
  var rec = {};
  headers.forEach(function (h, i) { rec[h] = values[i]; });
  rec[REG_KEY] = no;
  rec["Saved at"] = now; rec["Saved by"] = by;
  rec["Checked at"] = prev["Checked at"] || now;
  rec["Checked by"] = prev["Checked by"] || by;
  rec["Edits"] = existing ? String((Number(prev["Edits"]) || 0) + 1) : "0";
  rec["Last change"] = existing ? (source === "word" ? "edited Word file read back" : "edited in the app") + (by ? " by " + by : "") + " " + now.slice(0, 16)
                                : "first saved" + (by ? " by " + by : "");
  // what the scanner knows about the sheet travels with the row
  var scanCols = ["Uploaded at", "Scanned at", "Read by", "Scan case id", "Front page", "Back page", "Front file id", "Back file id"];
  if (c) {
    rec["Uploaded at"] = c.uploaded; rec["Scanned at"] = c.scannedAt; rec["Read by"] = echoReadByText_(c.readBy);
    rec["Scan case id"] = c.caseId;
    rec["Front file id"] = c.frontId; rec["Back file id"] = c.backId;
    rec["Front page"] = c.frontId ? "https://drive.google.com/file/d/" + c.frontId + "/view" : "";
    rec["Back page"] = c.backId ? "https://drive.google.com/file/d/" + c.backId + "/view" : "";
  } else scanCols.forEach(function (h) { if (rec[h] == null || rec[h] === "") rec[h] = prev[h] || ""; });

  var typeOf = {};
  headers.forEach(function (h, i) { typeOf[h] = types[i] || "t"; });
  typeOf["Edits"] = "n";
  var row = [], fmts = [];
  have.forEach(function (h) {
    var v = rec[h] == null ? (prev[h] == null ? "" : prev[h]) : rec[h];
    var num = typeOf[h] === "n" && REG_NUM_RE.test(v);
    row.push(num ? Number(v) : v);
    fmts.push(num ? regNumFmt_(v) : "@");
  });
  var at = existing ? existing.row : sh.getLastRow() + 1;
  if (at > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 50);
  sh.getRange(at, 1, 1, have.length).setNumberFormats([fmts]).setValues([row]);

  // the same patient on the same date under another number: said, never blocked
  var dupes = [];
  try {
    var ni = have.indexOf("Name"), di = have.indexOf("Date"), ki = have.indexOf(REG_KEY);
    var nm = String(rec["Name"] || "").toLowerCase().replace(/[^a-z]/g, ""), dt = dmyNorm_(rec["Date"]);
    if (ni >= 0 && di >= 0 && nm && dt && sh.getLastRow() >= 2) {
      var from = Math.max(2, sh.getLastRow() - 599);
      var blk = sh.getRange(from, 1, sh.getLastRow() - from + 1, have.length).getDisplayValues();
      blk.forEach(function (r) {
        if (String(r[ki]) === no) return;
        if (String(r[ni]).toLowerCase().replace(/[^a-z]/g, "") === nm && dmyNorm_(r[di]) === dt) dupes.push(String(r[ki]));
      });
    }
  } catch (e) {}

  if (c) {
    c.echoNo = no; c.status = "saved"; c.checkedAt = now.slice(0, 16); c.savedBy = by;
    c.name = String(rec["Name"] || c.name); c.date = String(rec["Date"] || c.date);
    c.draft = ""; c.draftAt = ""; c.draftBy = ""; c.draftMs = "";
    echoCaseNote_(c, "saved to the registry" + (by ? " by " + by : "") + (renumbered ? " (renumbered from " + renumbered + " for the corrected date)" : ""));
    echoCaseWrite_(c);
  }
  return { echoNo: no, renumberedFrom: renumbered, savedAt: now, edits: Number(rec["Edits"]), replaced: !!existing, dupes: dupes.slice(0, 5), tab: sh.getName() };
}

function regGet_(req) {
  var hit = regFind_(String(req.echoNo || "").trim());
  if (!hit) return { found: false };
  var o = regRowObj_(hit.sh, hit.row, hit.have);
  var fields = [];
  hit.have.forEach(function (h) { if (h && o[h] !== "") fields.push([h, o[h]]); });
  return { found: true, fields: fields, tab: hit.sh.getName(), caseId: o["Scan case id"] || "",
    hasFront: !!o["Front file id"], hasBack: !!o["Back file id"] };
}

/* the columns a list needs, read whole (a year's tab can hold tens of thousands of rows) */
function regColumns_(sh, have, names) {
  var n = sh.getLastRow() - 1, out = {};
  if (n < 1) return { n: 0, cols: out };
  var idx = names.map(function (h) { return have.indexOf(h); });
  var lo = Math.min.apply(null, idx.filter(function (i) { return i >= 0; }).concat([have.length]));
  var hi = Math.max.apply(null, idx.concat([-1]));
  if (hi < 0) return { n: n, cols: out };
  if (hi - lo < 12) {
    var blk = sh.getRange(2, lo + 1, n, hi - lo + 1).getDisplayValues();
    names.forEach(function (h, k) { out[h] = idx[k] < 0 ? null : blk.map(function (r) { return String(r[idx[k] - lo]); }); });
  } else {
    names.forEach(function (h, k) {
      out[h] = idx[k] < 0 ? null : sh.getRange(2, idx[k] + 1, n, 1).getDisplayValues().map(function (r) { return String(r[0]); });
    });
  }
  return { n: n, cols: out };
}
var REG_LIST_COLS = [REG_KEY, "Date", "Name", "Age", "Sex", "IPD No", "OPD No"];
var REG_LIST_MORE = ["Final diagnosis", "LVEF (%)", "Saved at", "Checked by", "Edits"];

/* Search by echo number, name, IPD / OPD number (every word must be found)
   and / or by date; with nothing asked, the latest reports. Newest first. */
function regSearch_(req) {
  var q = String(req.q || "").trim().toLowerCase();
  var words = q ? q.split(/\s+/) : [];
  var date = req.date ? dmyNorm_(req.date) : "";
  var limit = Math.max(1, Math.min(200, Number(req.limit) || 60));
  var out = [], total = 0;
  var tabs = regSheets_();
  for (var t = 0; t < tabs.length && out.length < limit; t++) {
    var sh = tabs[t].sh, have = headersOf(sh);
    if (!have.length || sh.getLastRow() < 2) continue;
    var key = regColumns_(sh, have, REG_LIST_COLS), n = key.n, kc = key.cols;
    var rows = [];
    for (var i = n - 1; i >= 0; i--) {
      if (!String((kc[REG_KEY] || [])[i] || "") && !String((kc["Name"] || [])[i] || "")) continue;
      if (date && dmyNorm_((kc["Date"] || [])[i]) !== date) continue;
      if (words.length) {
        var hay = REG_LIST_COLS.map(function (h) { return kc[h] ? kc[h][i] : ""; }).join(" ").toLowerCase();
        if (!words.every(function (w) { return hay.indexOf(w) >= 0; })) continue;
      }
      total++;
      if (rows.length + out.length < limit) rows.push(i);
    }
    if (!rows.length) continue;
    var more = regColumns_(sh, have, REG_LIST_MORE).cols;
    rows.forEach(function (i) {
      var g = function (h) { var c = kc[h] || more[h]; return c ? c[i] : ""; };
      out.push({ echoNo: g(REG_KEY), date: g("Date"), name: g("Name"), age: g("Age"), sex: g("Sex"), ipd: g("IPD No"), opd: g("OPD No"),
        dx: String(g("Final diagnosis")).slice(0, 220), ef: g("LVEF (%)"), savedAt: g("Saved at"), checkedBy: g("Checked by"), edits: g("Edits"),
        tab: sh.getName() });
    });
  }
  return { cases: out, total: total, limit: limit };
}

/* every report of one study date, complete — for the day's Word file */
function regDay_(req) {
  var date = dmyNorm_(req.date);
  if (!isoFromDmy_(date)) throw new Error("give the date as DD/MM/YY");
  var out = [];
  regSheets_().forEach(function (t) {
    var sh = t.sh, have = headersOf(sh);
    var di = have.indexOf("Date");
    if (di < 0 || sh.getLastRow() < 2) return;
    var dates = sh.getRange(2, di + 1, sh.getLastRow() - 1, 1).getDisplayValues();
    for (var i = 0; i < dates.length && out.length < 400; i++) {
      if (dmyNorm_(dates[i][0]) !== date) continue;
      var o = regRowObj_(sh, i + 2, have), fields = [];
      have.forEach(function (h) { if (h && o[h] !== "") fields.push([h, o[h]]); });
      out.push({ echoNo: o[REG_KEY] || "", fields: fields });
    }
  });
  out.sort(function (a, b) { return a.echoNo < b.echoNo ? -1 : a.echoNo > b.echoNo ? 1 : 0; });
  return { date: date, cases: out };
}

function regRemove_(req) {
  var no = String(req.echoNo || "").trim();
  var hit = regFind_(no);
  if (!hit) return { removed: false };
  hit.sh.deleteRow(hit.row);
  echoLog_("", no, "registry", "removed", "row deleted" + (req.by ? " by " + req.by : ""));
  return { removed: true };
}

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
/* ---- one page of an uploaded PDF on its own ----
   Sending Gemini the whole PDF and asking for "page N" gives it that page
   rendered by Google with three other pages to look at, and it reads worse
   than the phone, which sends one page as one image. So each page is cut out
   of the PDF first:
   - a page that is exactly one upright JPEG (a phone-scanner PDF) goes as
     that JPEG, the way the phone sends it;
   - any other page (rotated scan, typed form, drawn page) goes as a one-page
     PDF holding just that page's objects, copied verbatim, so Google renders
     it upright as before but alone.
   Returns an array by page (index = page − 1) of { bytes, mime, how } or null
   where the parser could not follow the file (object streams, odd structure);
   a null page is sent as the whole PDF, as before. */
function echoPdfPages_(bytes) {
  var s;
  try { s = Utilities.newBlob(bytes).getDataAsString("ISO-8859-1"); } catch (e) { return []; }
  if (!s || s.length !== bytes.length) return [];
  var objs = {}, starts = [], re = /(\d+)\s+(\d+)\s+obj\b/g, m;
  while ((m = re.exec(s))) starts.push({ num: Number(m[1]), hdr: m.index + m[0].length });
  for (var i = 0; i < starts.length; i++) {
    var end = s.indexOf("endobj", starts[i].hdr); if (end < 0) end = s.length;
    objs[starts[i].num] = { at: starts[i].hdr, end: end };   // a later definition (incremental save) wins
  }
  function dict(num) {
    var o = objs[num]; if (!o) return "";
    var st = s.indexOf("stream", o.at);
    return s.slice(o.at, st >= 0 && st < o.end ? st : o.end);
  }
  function length(d) {
    var lm = d.match(/\/Length\s+(\d+)(\s+\d+\s+R)?/); if (!lm) return -1;
    return lm[2] ? Number((dict(Number(lm[1])).match(/\d+/) || [-1])[0]) : Number(lm[1]);
  }
  /* an object's pieces: dict text, and for a stream its byte range */
  function piece(num) {
    var o = objs[num]; if (!o) return null;
    var d = dict(num);
    var st = s.indexOf("stream", o.at);
    if (st < 0 || st > o.end) return { d: d.trim(), from: -1, to: -1 };
    var p0 = st + 6;
    if (s.charCodeAt(p0) === 13) p0++;
    if (s.charCodeAt(p0) === 10) p0++;
    var len = length(d);
    if (len < 0) {                                   // no usable Length: measure to endstream
      var e = s.indexOf("endstream", p0); if (e < 0) return null;
      len = e - p0; while (len > 0 && (s.charCodeAt(p0 + len - 1) === 10 || s.charCodeAt(p0 + len - 1) === 13)) len--;
    }
    if (p0 + len > s.length) return null;
    return { d: d.trim(), from: p0, to: p0 + len };
  }
  function kids(num, depth, out) {
    if (depth > 10 || !objs[num]) return;
    var d = dict(num);
    if (/\/Type\s*\/Pages\b/.test(d)) {
      var km = d.match(/\/Kids\s*\[([^\]]*)\]/); if (!km) return;
      var kr = /(\d+)\s+\d+\s+R/g, k;
      while ((k = kr.exec(km[1]))) kids(Number(k[1]), depth + 1, out);
    } else if (/\/Type\s*\/Page\b/.test(d)) out.push(num);
  }
  var order = [], rootNum = null;
  var trailer = s.lastIndexOf("/Root");
  var cm = trailer >= 0 ? s.slice(trailer).match(/^\/Root\s+(\d+)\s+\d+\s+R/) : null;
  if (cm) { var pm = dict(Number(cm[1])).match(/\/Pages\s+(\d+)\s+\d+\s+R/); if (pm) rootNum = Number(pm[1]); }
  if (rootNum !== null) kids(rootNum, 0, order);
  if (!order.length) starts.forEach(function (x) { if (/\/Type\s*\/Page\b/.test(dict(x.num)) && order.indexOf(x.num) < 0) order.push(x.num); });
  if (!order.length) return [];

  /* the page as its own JPEG, when it is one upright image and nothing else */
  function asJpeg(pnum) {
    var d = dict(pnum);
    var rr = d.match(/\/Resources\s+(\d+)\s+\d+\s+R/), rd = rr ? dict(Number(rr[1])) : "";
    function xobjects(dd) {
      var inl = dd.match(/\/XObject\s*<<([^>]*)>>/); if (inl) return inl[1];
      var ref = dd.match(/\/XObject\s+(\d+)\s+\d+\s+R/); return ref ? dict(Number(ref[1])) : "";
    }
    var xs = xobjects(d) || (rd ? xobjects(rd) : "");
    if (!xs) return null;
    var refs = [], rx = /(\d+)\s+\d+\s+R/g, q;
    while ((q = rx.exec(xs))) if (refs.indexOf(Number(q[1])) < 0) refs.push(Number(q[1]));
    var imgs = refs.filter(function (n) { return /\/Subtype\s*\/Image\b/.test(dict(n)); });
    if (imgs.length !== 1) return null;
    var id = dict(imgs[0]);
    if (!/\/Filter\s*(\/DCTDecode\b|\[\s*\/DCTDecode\s*\])/.test(id)) return null;
    var wm = id.match(/\/Width\s+(\d+)/), hm = id.match(/\/Height\s+(\d+)/);
    if (!wm || !hm || Number(wm[1]) < 800 || Number(hm[1]) < 800) return null;   // a crest or a thumbnail, not a page
    if (/\/Rotate\s+(?!0\b)\d+/.test(d)) return null;
    // the image must be drawn upright: its content stream, readable only when
    // uncompressed, places it with "a b c d e f cm" — upright means b = c = 0
    var cref = d.match(/\/Contents\s+(\d+)\s+\d+\s+R/); if (!cref) return null;
    var cp = piece(Number(cref[1])); if (!cp || cp.from < 0 || /\/Filter/.test(cp.d)) return null;
    var content = s.slice(cp.from, cp.to);
    var place = content.match(/(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+cm\s+(?:[^Q]*?\s)?\/\w+\s+Do/);
    if (!place) return null;
    var a = Number(place[1]), b = Number(place[2]), c = Number(place[3]), dd = Number(place[4]);
    if (!(a > 0 && dd > 0 && Math.abs(b) < 1 && Math.abs(c) < 1)) return null;
    var ip = piece(imgs[0]); if (!ip || ip.from < 0) return null;
    if ((s.charCodeAt(ip.from) & 255) !== 0xFF || (s.charCodeAt(ip.from + 1) & 255) !== 0xD8) return null;
    return { bytes: bytes.slice(ip.from, ip.to), mime: "image/jpeg", how: "page image" };
  }

  /* the page as a one-page PDF: the page object and everything it refers to,
     copied verbatim and renumbered, under a fresh catalog */
  function asPdf(pnum) {
    var map = {}, list = [], queue = [pnum];
    map[pnum] = 3; list.push(pnum);
    var next = 4;
    function strip(d, isPage) {
      // links to the rest of the document that a lone page does not need
      d = d.replace(/\/(Annots|AF|StructParents|Metadata|PieceInfo|Group|Tabs|B|Thumb)\s*(\[[^\]]*\]|\d+\s+\d+\s+R|\d+|\/\w+)/g, "");
      if (isPage) d = d.replace(/\/Parent\s+\d+\s+\d+\s+R/, "/Parent 2 0 R");
      return d;
    }
    while (queue.length) {
      var n = queue.shift();
      var pc = piece(n); if (!pc) return null;
      var d = strip(pc.d, n === pnum);
      var rx = /(\d+)\s+(\d+)\s+R\b/g, q;
      while ((q = rx.exec(d))) {
        var ref = Number(q[1]);
        if (n === pnum && /\/Parent\s+2\s+0\s+R$/.test(d.slice(0, q.index + q[0].length))) continue;
        if (!objs[ref]) return null;
        if (!(ref in map)) { map[ref] = next++; list.push(ref); queue.push(ref); }
      }
    }
    var segs = [], offs = [], pos = 0;
    function text(t) { segs.push(t); pos += t.length; }
    function raw(from, to) { segs.push([from, to]); pos += to - from; }
    text("%PDF-1.4\n%âãÏÓ\n");
    offs[1] = pos; text("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    offs[2] = pos; text("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
    for (var i = 0; i < list.length; i++) {
      var old = list[i], nn = map[old], pc2 = piece(old);
      var d2 = strip(pc2.d, old === pnum).replace(/(\d+)\s+(\d+)\s+R\b/g, function (all, a) {
        return old === pnum && all === "2 0 R" ? all : (map[Number(a)] + " 0 R");
      });
      if (old === pnum) d2 = d2.replace(/\/Parent\s+\d+\s+0\s+R/, "/Parent 2 0 R");
      offs[nn] = pos;
      if (pc2.from < 0) text(nn + " 0 obj\n" + d2 + "\nendobj\n");
      else {
        d2 = d2.replace(/\/Length\s+\d+(\s+\d+\s+R)?/, "/Length " + (pc2.to - pc2.from));
        if (!/\/Length\s/.test(d2)) d2 = d2.replace(/>>\s*$/, " /Length " + (pc2.to - pc2.from) + " >>");
        text(nn + " 0 obj\n" + d2 + "\nstream\n"); raw(pc2.from, pc2.to); text("\nendstream\nendobj\n");
      }
    }
    var xref = pos, count = next;
    var xr = "xref\n0 " + count + "\n0000000000 65535 f \n";
    for (var k = 1; k < count; k++) xr += ("0000000000" + offs[k]).slice(-10) + " 00000 n \n";
    text(xr + "trailer\n<< /Size " + count + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
    var out = [];
    segs.forEach(function (sg) {
      if (typeof sg === "string") { for (var j = 0; j < sg.length; j++) { var cc = sg.charCodeAt(j) & 255; out.push(cc > 127 ? cc - 256 : cc); } }
      else for (var q2 = sg[0]; q2 < sg[1]; q2++) out.push(bytes[q2]);
    });
    return { bytes: out, mime: "application/pdf", how: "own page" };
  }
  return order.map(function (pnum) {
    try { return asJpeg(pnum) || asPdf(pnum); } catch (e) { return null; }
  });
}

/* ============================================================
   Talking to Gemini: one page per request, the model chain, the free-tier
   limits and the scan window. (The same engine the cath scanner runs on.)
   ============================================================ */
var ECHO_PDF_WRAP_RE = /^The attached PDF has several pages\. Read ONLY page \d+ \(counting from 1\)\. Ignore every other page entirely — nothing from any other page may appear in your answer\.\n\n/;
/* one step, tried on each model of the chain in turn while Google answers
   with a temporary fault, with the usual pause between attempts */
function echoCallChain_(key, chain, prompt, item, pdfPage, pause, timeLeft) {
  var r = null, tried = 0, uses = [];
  // a model whose free limit was hit in the last hour is skipped outright
  var resting = echoResting_();
  var live = chain.filter(function (m) { return !resting[m]; });
  if (!live.length) return { ok: false, quota: true, retry: true, reason: "every free model's limit is used up for now (" + chain.join(", ") + ") — the scanner carries on in a later run" };
  if (ECHO_GUARD_) {
    var cl = echoCappedLeft_(), caps0 = {};
    cl.models.forEach(function (x) { caps0[x.model] = 1; });
    if (cl.left <= ECHO_GUARD_.reserve) {
      var kept = live.filter(function (m) { return caps0[m]; });
      live = live.filter(function (m) { return !caps0[m]; });
      if (!live.length) return { ok: false, quota: true, retry: true, reserve: true,
        reason: "the last " + ECHO_GUARD_.reserve + " requests of the day on " + kept.join(", ") + " are kept for scans started from the app (" + cl.left + " left) \u2014 the automatic scan uses them before Google's daily reset, or carries on after it" };
    }
  }
  for (var i = 0; i < live.length; i++) {
    // a slow Google answer can take a minute: no further model is tried
    // when the run is short of time — the page waits for the next run
    if (tried && timeLeft && timeLeft() < 90000) { r.reason = r.reason + " (no time left this run to try another model)"; return r; }
    if (tried) pause();
    r = echoGemini_(key, live[i], prompt, item, pdfPage);
    if (r.usage) uses.push(r.usage);
    r.uses = uses;
    tried++;
    if (r.ok) { r.model = live[i]; if (live[i] !== chain[0]) r.via = live[i]; return r; }
    if (r.quota && r.nofree) return r;             // the model name is wrong for a free key: a setting, not a fault
    if (r.quota) { r.retry = true; continue; }     // limit hit: the next model carries on
    if (!r.retry && !r.tryOther) return r;         // not a temporary fault: another model won't help
  }
  if (r && r.quota) r.reason = "the free limit is used up on every model tried this hour — the scanner carries on in a later run";
  return r;
}
function echoGemini_(key, model, prompt, item, pdfPage) {
  // the file's bytes, read from Drive once per run
  if (!item.bytes) {
    try { item.bytes = item.file.getBlob().getBytes(); }
    catch (e) { return { ok: false, reason: "could not read " + item.name + " from Drive: " + String(e && e.message || e), retry: true }; }
  }
  var bytes = item.bytes, mime = item.mime, asImage = "";
  if (pdfPage && item.isPdf) {
    // a PDF that is read whole: if a page of it can be cut out after all, that page goes alone
    if (!item.pageImgs) { try { item.pageImgs = echoPdfPages_(item.bytes); } catch (e) { item.pageImgs = []; } }
    var pi = item.pageImgs[pdfPage - 1];
    if (pi && pi.bytes && pi.bytes.length) { bytes = pi.bytes; mime = pi.mime; asImage = pi.how; prompt = prompt.replace(ECHO_PDF_WRAP_RE, ""); }
  }
  var noTemp = echoNoTemp_();
  var send = function (withTemp) {
    var cfg = { maxOutputTokens: 16384, responseMimeType: "application/json" };
    if (withTemp) cfg.temperature = 0;
    var tc = echoThinkConfig_(model);
    if (tc) cfg.thinkingConfig = tc;
    var body = {
      contents: [{ role: "user", parts: [
        { inline_data: { mime_type: mime, data: Utilities.base64Encode(bytes) } },
        { text: prompt }
      ] }],
      generationConfig: cfg
    };
    echoCount_(model);
    return UrlFetchApp.fetch(GEMINI_API + "/models/" + model + ":generateContent", {
      method: "post", contentType: "application/json", headers: { "x-goog-api-key": key },
      payload: JSON.stringify(body), muteHttpExceptions: true });
  };
  var resp;
  try {
    resp = send(!noTemp[model]);
    // a model that no longer takes the temperature setting says so with a 400: remembered, and sent again without it
    if (resp.getResponseCode() === 400 && !noTemp[model] && /temperature|top_?p\b|top_?k\b|sampling param/i.test(resp.getContentText()) &&
        !/api[_ ]?key|API_KEY_INVALID/i.test(resp.getContentText())) {
      noTemp[model] = new Date().toISOString();
      try { PropertiesService.getScriptProperties().setProperty("ECHO_NOTEMP", JSON.stringify(noTemp)); } catch (e0) {}
      resp = send(false);
    }
    // a model that does not take the thinking setting: remembered, and sent again without it
    if (resp.getResponseCode() === 400 && echoThinkConfig_(model) && echoThinkRefusedNote_(model, resp.getContentText())) resp = send(!noTemp[model]);
  } catch (e) {
    var msg = String(e && e.message || e);
    return { ok: false, reason: /timed? ?out|Timeout/i.test(msg) ? ECHO_FETCH_TIMEOUT_NOTE : "the request to Google failed: " + msg, retry: true };
  }
  var code = resp.getResponseCode(), text = resp.getContentText();
  if (code !== 200) {
    var cls = mcClassify(code, text, model);
    // either kind of 429 ends this run: a used-up limit resets later, a
    // model with no free tier needs a different model name — neither is
    // helped by trying the next page
    var nofree = code === 429 && cls.status === "nofree";
    var quota = code === 429;
    // which limit: Google names it (…PerMinute… / …PerDay…) and often says how long to wait
    var kind = code === 429 ? echo429Kind_(text) : null;
    if (quota) echoCount_("", model + (nofree ? " (no free tier)" : " (" + (kind ? kind.word : "limit") + " reached)"), nofree ? "" : model, kind ? kind.restMs : 0);
    if (quota && !nofree && kind && kind.word === "daily limit") echoLearnCap_(model);
    var reason = code === 429
      ? (nofree ? "the model " + model + " has no free tier for this key — set ECHO_MODEL_READ to a free one"
                : "Google's " + (kind ? kind.word : "limit") + " for " + model + " is used up (429) — other models are tried; this one rests for " + (kind ? kind.restWord : "an hour"))
      : code === 404 ? "the model " + model + " is not offered any more — set ECHO_MODEL_READ to a current one (or clear it)"
      : code === 400 && /too large|exceeds|size/i.test(text) ? item.name + " is too large for the model — re-upload it smaller"
      : code >= 500 ? "Google answered " + code + " (a temporary fault on their side)"
      : "Google answered " + code + ": " + cls.note;
    return { ok: false, reason: reason, retry: code >= 500 || code === 0, quota: quota, nofree: nofree };
  }
  var j;
  try { j = JSON.parse(text); } catch (e) { return { ok: false, reason: "Google's reply was not readable", retry: true }; }
  // what this request used: billed even when the answer is no good, so it rides on every result from here on
  var used = echoTokenUse_(model, j && j.usageMetadata);
  var res = echoGeminiResult_(j, item, asImage);
  res.usage = used; res.think = used.think;
  return res;
}
function echoGeminiResult_(j, item, asImage) {
  var cand = j && j.candidates && j.candidates[0];
  var fin = cand && cand.finishReason;
  if (!cand) {
    var block = j && j.promptFeedback && j.promptFeedback.blockReason;
    return { ok: false, reason: block ? "Google declined to read this page (" + block + ")" : "the model returned nothing for this page", retry: !block };
  }
  var out = ((cand.content && cand.content.parts) || []).filter(function (p) { return !p.thought; }).map(function (p) { return p.text || ""; }).join("");
  if (fin === "MAX_TOKENS") return { ok: false, reason: "the model's answer was cut off (too long) — the page may be very busy; try a clearer photo of it", retry: false, tryOther: true };
  if (fin === "SAFETY" || fin === "RECITATION") return { ok: false, reason: "the model stopped (" + fin + ")", retry: false };
  var parsed = echoParseJson_(out);
  if (parsed === undefined) return { ok: false, reason: "the model's answer was not valid JSON (it wrote text instead of the form's fields)", retry: true };
  return { ok: true, json: parsed, asImage: asImage };
}
function echoNoTemp_() { return jparse_(prop_("ECHO_NOTEMP"), {}) || {}; }
function echoParseJson_(s) {
  s = String(s == null ? "" : s).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(s); } catch (e) {}
  var a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e2) {} }
  return undefined;
}

/* ---- what the app asks ---- */
/* The scanner's own Gemini requests today, per model — Google does not say
   how much free quota is left, so this is the count to set against the
   model's daily free limit; a 429 is the real signal that it is used up,
   and the last one is remembered here too. Days turn over at midnight
   Pacific time, when Google resets the free tier. */
function echoUsageDay_() { return Utilities.formatDate(new Date(), "America/Los_Angeles", "yyyy-MM-dd"); }
var ECHO_REST_MS = 60 * 60000;   // a model that answered a daily-limit 429 is left alone this long
var ECHO_REST_MIN_MS = 70000;    // … a per-minute one, this long
/* what a 429 says: "…PerMinute…" is a rate limit (requests or tokens per
   minute), "…PerDay…"
   the daily allowance; retryDelay, when given, is honoured */
function echo429Kind_(text) {
  var t = String(text || "");
  var perMin = /PerMinute|per minute|RPM|TPM|TokensPerMinute/i.test(t);
  var perDay = /PerDay|per day|RPD|daily/i.test(t);
  var delay = 0; var dm = /retryDelay"?\s*:\s*"?(\d+(?:\.\d+)?)s/i.exec(t) || /retry in (\d+(?:\.\d+)?)\s*s/i.exec(t);
  if (dm) delay = Math.ceil(Number(dm[1]) * 1000);
  var tokens = /token/i.test(t) && !/requests/i.test(t);
  if (perMin && !perDay) return { word: tokens ? "per-minute token limit" : "per-minute limit", restMs: Math.max(ECHO_REST_MIN_MS, delay + 5000), restWord: "a minute or two" };
  if (perDay) { var r = echoPacificReset_(); return { word: "daily limit", restMs: r.ms, restWord: "Google's daily reset at " + r.local + " (midnight Pacific time)" }; }
  return { word: "limit", restMs: delay ? Math.max(ECHO_REST_MIN_MS, delay + 5000) : ECHO_REST_MS, restWord: delay ? "a minute or two" : "an hour" };
}
/* Google's free-tier daily counters reset at midnight Pacific time: how long
   until the next one, and that moment on the sheet's own clock */
function echoPacificReset_(now) {
  now = now || new Date();
  var hms = Utilities.formatDate(now, "America/Los_Angeles", "HH:mm:ss").split(":");
  var secIn = Number(hms[0]) * 3600 + Number(hms[1]) * 60 + Number(hms[2]);
  var ms = (86400 - secIn) * 1000 + 2 * 60000;          // two minutes' grace
  var at = new Date(now.getTime() + ms);
  return { ms: ms, local: Utilities.formatDate(at, ECHO_TZ, "HH:mm"), at: at };
}
function echoUsage_() {
  var u = null;
  try { u = JSON.parse(PropertiesService.getScriptProperties().getProperty("ECHO_USAGE") || "null"); } catch (e) {}
  if (!u || u.day !== echoUsageDay_()) u = { day: echoUsageDay_(), counts: {}, last429: "", rest: {} };
  if (!u.rest) u.rest = {};
  return u;
}
function echoCount_(model, hit429, restModel, restMs) {
  try {
    var u = echoUsage_();
    if (model) u.counts[model] = (u.counts[model] || 0) + 1;
    if (hit429) u.last429 = hit429 + " at " + Utilities.formatDate(new Date(), ECHO_TZ, "HH:mm");
    if (restModel) u.rest[restModel] = Date.now() + (restMs || ECHO_REST_MS) - ECHO_REST_MS;   // "until" stored as start + rest − hour
    PropertiesService.getScriptProperties().setProperty("ECHO_USAGE", JSON.stringify(u));
  } catch (e) {}
}
function echoLearnCap_(model) {
  try {
    var props = PropertiesService.getScriptProperties();
    var caps = {}; try { caps = JSON.parse(props.getProperty("ECHO_CAPS") || "{}") || {}; } catch (e) {}
    var n = (echoUsage_().counts[model] || 0) - 1;     // the 429 itself was counted
    if (n > 0) { caps[model] = n; props.setProperty("ECHO_CAPS", JSON.stringify(caps)); }
  } catch (e) {}
}
/* models resting after a 429 (limit hit within the last hour) */
function echoResting_() {
  var u = echoUsage_(), out = {};
  Object.keys(u.rest || {}).forEach(function (m) { if (Date.now() - Number(u.rest[m]) < ECHO_REST_MS) out[m] = Number(u.rest[m]); });
  return out;
}

/* ---- when the automatic (5-minute) runs may read ----
   Echo reports are wanted the same day, so by default the automatic runs
   read at any hour (ECHO_WINDOW = always) and keep nothing back.
   A window can be set (ECHO_WINDOW, e.g. 08:00-20:00): outside it the
   automatic runs do nothing. ECHO_RESERVE requests of the day can be kept
   back for scans started from the app ("Scan the inbox now", an upload from
   the app): inside the window the automatic runs then stop short of the
   models' known daily limits by that many, and spend what is left in the
   last ECHO_SPEND_MIN minutes before Google's daily reset (midnight
   Pacific: 13:30 IST in winter, 12:30 in summer), since it is lost then.
   A model's daily limit is learned the first time it answers a daily 429
   (the number of requests it took that day), kept in ECHO_CAPS; models whose
   limit has never been hit are not counted towards the reserve. */
var ECHO_WINDOW_DEFAULT = "always", ECHO_RESERVE_DEFAULT = 0, ECHO_SPEND_DEFAULT = 90;
var ECHO_GUARD_ = null;   // set by echoTick for an automatic night run: { reserve: n }
function echoHm_(m) { m = ((m % 1440) + 1440) % 1440; return ("0" + Math.floor(m / 60)).slice(-2) + ":" + ("0" + (m % 60)).slice(-2); }
function echoParseHm_(t) { var m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(String(t || "")); if (!m) return null; var h = Number(m[1]), mi = Number(m[2]); return h < 24 && mi < 60 ? h * 60 + mi : null; }
/* 13.76: echo keeps the CAG/PTCA scanner's hours (its BATCH_WINDOW, default 20:00-04:00)
   unless ECHO_WINDOW gives echo hours of its own */
var CATH_WINDOW_DEFAULT = "20:00-04:00";
function echoFollowsCath_() { return PropertiesService.getScriptProperties().getProperty("ECHO_WINDOW") == null; }
function echoWindow_() {
  var pp = PropertiesService.getScriptProperties();
  var raw = pp.getProperty("ECHO_WINDOW");
  if (raw == null) raw = pp.getProperty("BATCH_WINDOW");
  if (raw == null) raw = CATH_WINDOW_DEFAULT;
  raw = String(raw).trim();
  if (!raw || /^(always|all ?day|off|none)$/i.test(raw)) return null;
  var p = raw.split(/\s*(?:-|\u2013|to)\s*/);
  var a = echoParseHm_(p[0]), b = echoParseHm_(p[1]);
  if (a == null || b == null || a === b) return null;
  return { from: a, to: b, text: echoHm_(a) + "\u2013" + echoHm_(b) };
}
function echoReserveN_() {
  return echoReserveOf_(PropertiesService.getScriptProperties().getProperty("ECHO_RESERVE"));
}
function echoReserveOf_(raw) { var v = Number(raw); return raw != null && String(raw).trim() !== "" && isFinite(v) && v >= 0 ? Math.round(v) : ECHO_RESERVE_DEFAULT; }
function echoSpendMin_() { var raw = PropertiesService.getScriptProperties().getProperty("ECHO_SPEND_MIN"); var v = Number(raw); return raw != null && String(raw).trim() !== "" && isFinite(v) && v >= 0 ? Math.min(600, Math.round(v)) : ECHO_SPEND_DEFAULT; }
function echoInRange_(m, a, b) { return a < b ? (m >= a && m < b) : (m >= a || m < b); }
/* what an automatic run may do now: mode "always" (no window set), "night"
   (inside the window, reserve kept), "spend" (before the reset, reserve may
   be used) or "closed"; plus the times for the app's status line */
function echoPlan_(now) {
  now = now || new Date();
  var hm = Utilities.formatDate(now, ECHO_TZ, "HH:mm").split(":");
  var m = Number(hm[0]) * 60 + Number(hm[1]);
  var w = echoWindow_(), reserve = echoReserveN_(), spend = echoSpendMin_();
  var r = echoPacificReset_(now);
  var resetMin = m + Math.round((r.ms - 2 * 60000) / 60000);         // the reset, on today's clock (may pass midnight)
  var spendFrom = resetMin - spend;
  var inSpend = spend > 0 && reserve > 0 && (r.ms - 2 * 60000) <= spend * 60000;
  var plan = { window: w ? w.text : "", followsCath: echoFollowsCath_(), reserve: reserve, spendMin: spend, resetAt: echoHm_(resetMin), spendFrom: echoHm_(spendFrom), tz: ECHO_TZ };
  if (!w) { plan.mode = "always"; plan.guard = false; return plan; }
  if (echoInRange_(m, w.from, w.to)) { plan.mode = "night"; plan.guard = reserve > 0; plan.until = echoHm_(w.to); return plan; }
  if (inSpend) { plan.mode = "spend"; plan.guard = false; plan.until = echoHm_(resetMin); return plan; }
  plan.mode = "closed"; plan.guard = false;
  // the next time an automatic run reads: the spend slot if it comes first today, else the window
  var toWin = (w.from - m + 1440) % 1440, toSpend = spend > 0 && reserve > 0 ? (spendFrom - m + 1440) % 1440 : 1e9;
  plan.next = toSpend < toWin ? echoHm_(spendFrom) : echoHm_(w.from);
  return plan;
}
function echoScheduleSet_(req) {
  var p = PropertiesService.getScriptProperties();
  if (req.window != null) {
    var w = String(req.window).trim();
    if (/^(cath|same|angio)$/i.test(w)) p.deleteProperty("ECHO_WINDOW");          // back to the CAG/PTCA scanner's hours
    else if (/^(always|all ?day|)$/i.test(w)) p.setProperty("ECHO_WINDOW", "always");
    else {
      var parts = w.split(/\s*[-\u2013]\s*/), a = echoParseHm_(parts[0]), b = echoParseHm_(parts[1]);
      if (a == null || b == null || a === b) throw new Error("the scan window must be two times like 20:00-04:00");
      p.setProperty("ECHO_WINDOW", echoHm_(a) + "-" + echoHm_(b));
    }
  }
  if (req.reserve != null) { var n = Number(req.reserve); if (!isFinite(n) || n < 0 || n > 500) throw new Error("the reserve must be 0 to 500 requests"); p.setProperty("ECHO_RESERVE", String(Math.round(n))); }
  if (req.spendMin != null) { var sm = Number(req.spendMin); if (!isFinite(sm) || sm < 0 || sm > 600) throw new Error("the spend time must be 0 to 600 minutes"); p.setProperty("ECHO_SPEND_MIN", String(Math.round(sm))); }
  return { schedule: echoPlan_(), reserveLeft: echoCappedLeft_() };
}
/* the daily limit learned for each model (requests answered before its daily 429) */
function echoCaps_() {
  var caps = {};
  try { caps = JSON.parse(PropertiesService.getScriptProperties().getProperty("ECHO_CAPS") || "{}") || {}; } catch (e) {}
  // a model resting for the daily limit today, from before limits were kept, teaches its limit too
  try {
    var u = echoUsage_(), rest = echoResting_();
    Object.keys(rest).forEach(function (mm) {
      if (caps[mm]) return;
      var left = rest[mm] + ECHO_REST_MS - Date.now();
      if (left > 2 * 3600000 && (u.counts[mm] || 0) > 1) caps[mm] = (u.counts[mm] || 0) - 1;
    });
  } catch (e) {}
  return caps;
}
/* requests left today on the models whose daily limit is known */
function echoCappedLeft_() {
  var caps = echoCaps_(), u = echoUsage_(), rest = echoResting_(), left = 0, models = [];
  Object.keys(caps).forEach(function (mm) {
    var restDaily = rest[mm] != null && (rest[mm] + ECHO_REST_MS - Date.now()) > 2 * 3600000;
    var l = restDaily ? 0 : Math.max(0, Number(caps[mm]) - (u.counts[mm] || 0));
    left += l; models.push({ model: mm, label: mcLabel(mm), cap: Number(caps[mm]), left: l });
  });
  return { left: left, models: models };
}
/* ============================================================
   The daily check of Google's Gemini models (v8)
   Runs every morning between 5:00 and 5:30 India time on a trigger that
   setupEchoScanner installs (setupDailyModelCheck does the same on its
   own). It needs the script property GEMINI_KEY. What it finds is kept in
   the script property GEMINI_MODELS (JSON): the scanner reads each page
   with the best model on that list and falls back down it when one is at
   its limit.
   ============================================================ */
var GEMINI_API = "https://generativelanguage.googleapis.com/v1beta";
var MODELS_PROP = "ECHO_GEMINI_MODELS";
var MODEL_OFF_PROP = "ECHO_MODEL_CHECK_OFF";     // set by removeDailyModelCheck
var MODEL_CHECK_FN = "echoCheckGeminiModels";
var MODEL_HOUR = 5, MODEL_TZ = "Asia/Kolkata";

/* Run this ONCE from the editor (choose it in the function box, press Run).
   It schedules the daily check, runs the first one now and writes what it
   found to the Execution log. */
function setupDailyModelCheck() {
  if (!geminiKey_()) {
    throw new Error("Add the key first: Project Settings → Script properties → Add script property → " +
      "ECHO_GEMINI_KEY = a Gemini API key from Google AI Studio. Then run setupDailyModelCheck again.");
  }
  PropertiesService.getScriptProperties().deleteProperty(MODEL_OFF_PROP);
  CacheService.getScriptCache().remove("echoMcTrigOK");
  installModelTrigger_();
  var r = checkGeminiModels();
  Logger.log("The model check now runs every day between " + MODEL_HOUR + ":00 and " + MODEL_HOUR + ":30 (" + MODEL_TZ + ").");
  if (r.lastError) Logger.log("This first check failed: " + r.lastError);
  if (r.shown && r.shown.length) Logger.log("The scanner can read with: " + r.shown.map(mcLabel).join(", ") + ".");
  (r.models || []).forEach(function (m) { Logger.log("  " + m.label + " (" + MC_TIER_WORD[m.tier] + "): " + m.note); });
  return r;
}

/* Turns the daily check off until setupDailyModelCheck is run again (the
   last list stays and the scanner goes on reading with it). */
function removeDailyModelCheck() {
  PropertiesService.getScriptProperties().setProperty(MODEL_OFF_PROP, "1");
  modelTriggers_().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  CacheService.getScriptCache().remove("echoMcTrigOK");
  Logger.log("The daily model check is off. Run setupDailyModelCheck to turn it back on.");
}
function modelCheckOff_() {
  return PropertiesService.getScriptProperties().getProperty(MODEL_OFF_PROP) === "1";
}

/* What the 5 a.m. trigger runs. A check that
   fails (no key, no internet, Google refusing the key) keeps the last good
   list and records why beside it. Only one check runs at a time. */
function checkGeminiModels() {
  var cache = CacheService.getScriptCache();
  if (cache.get("echoMcRunning")) return readModels_();
  cache.put("echoMcRunning", "1", 300);
  try {
    var prev = readModels_();
    var now = new Date().toISOString();
    var key = geminiKey_(), res;
    if (!key) res = { ok: false, error: "There is no ECHO_GEMINI_KEY (nor GEMINI_KEY) in the script properties." };
    else {
      try { res = runModelCheck_(key, prev, now); }
      catch (e) { res = { ok: false, error: String((e && e.message) || e) }; }
    }
    var stored = res.ok
      ? Object.assign(res, { lastAttemptAt: now, lastError: "" })
      : Object.assign({ v: 1, source: "sheet", ok: false, checkedAt: "", models: [], shown: [] },
          prev && prev.checkedAt ? prev : {}, { lastAttemptAt: now, lastError: res.error });
    saveModels_(stored);
    return stored;
  } finally {
    cache.remove("echoMcRunning");
  }
}

function runModelCheck_(key, prev, nowIso) {
  var cands = mcCandidates(listGeminiModels_(key));
  var results = {};
  for (var round = 0; round < 8; round++) {
    var batch = mcNextBatch(cands, results);
    if (!batch.length) break;
    var answers = fetchAllSafe_(batch.map(function (c) {
      return { url: GEMINI_API + "/models/" + c.id + ":generateContent", method: "post",
        contentType: "application/json", headers: { "x-goog-api-key": key },
        payload: JSON.stringify(MC_PROBE_BODY), muteHttpExceptions: true };
    }));
    answers.forEach(function (a, i) { results[batch[i].id] = mcClassify(a.code, a.body, batch[i].id); });
  }
  return mcBuild(cands, results, prev, "sheet", nowIso);
}
/* fetchAll throws when ANY request gets no answer at all (a timeout, say),
   even with muteHttpExceptions. Then each is sent on its own, so one
   silent model only marks that model as "no answer". */
function fetchAllSafe_(reqs) {
  var read = function (a) { return { code: a.getResponseCode(), body: a.getContentText() }; };
  try {
    return UrlFetchApp.fetchAll(reqs).map(read);
  } catch (e) {
    return reqs.map(function (r) {
      try { return read(UrlFetchApp.fetch(r.url, r)); }
      catch (e2) { return { code: 0, body: String((e2 && e2.message) || e2) }; }
    });
  }
}

function listGeminiModels_(key) {
  var all = [], token = "";
  for (var page = 0; page < 10; page++) {
    var r = UrlFetchApp.fetch(GEMINI_API + "/models?pageSize=1000" + (token ? "&pageToken=" + encodeURIComponent(token) : ""),
      { headers: { "x-goog-api-key": key }, muteHttpExceptions: true });
    var code = r.getResponseCode(), text = r.getContentText();
    if (code !== 200) {
      var c = mcClassify(code, text, "");
      throw new Error(c.status === "badkey" ? "Google refused the API key in ECHO_GEMINI_KEY."
        : "Google's model list could not be read (" + code + "): " + c.note);
    }
    var j = JSON.parse(text);
    all = all.concat(j.models || []);
    token = j.nextPageToken || "";
    if (!token) break;
  }
  return all;
}

/* echo reads with its own key (ECHO_GEMINI_KEY, its own Google Cloud project and bill);
   until one is set it borrows the CAG/PTCA scanner's GEMINI_KEY, and the app says so */
function geminiKey_() {
  var pp = PropertiesService.getScriptProperties();
  return String(pp.getProperty("ECHO_GEMINI_KEY") || pp.getProperty("GEMINI_KEY") || "").trim();
}
function echoKeyShared_() { return !String(PropertiesService.getScriptProperties().getProperty("ECHO_GEMINI_KEY") || "").trim(); }
function readModels_() {
  try {
    var s = PropertiesService.getScriptProperties().getProperty(MODELS_PROP);
    return s ? JSON.parse(s) : null;
  } catch (e) { return null; }
}
/* A script property holds 9 kB; the list is normally under 3 kB, but long
   notes from Google are shortened if it ever comes close. */
function saveModels_(o) {
  var s = JSON.stringify(o);
  if (s.length > 8500) {
    (o.models || []).forEach(function (m) { m.note = String(m.note || "").slice(0, 60); });
    s = JSON.stringify(o);
  }
  PropertiesService.getScriptProperties().setProperty(MODELS_PROP, s);
}

function modelTriggers_() {
  return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === MODEL_CHECK_FN; });
}
/* One daily trigger at 5 a.m. India time. nearMinute(15) asks Google for
   5:15 give or take 15 minutes, so it never runs before 5:00. */
function installModelTrigger_() {
  var have = modelTriggers_();
  for (var i = 1; i < have.length; i++) ScriptApp.deleteTrigger(have[i]);   // one is enough
  if (have.length) return false;
  var ways = [
    function () { return ScriptApp.newTrigger(MODEL_CHECK_FN).timeBased().atHour(MODEL_HOUR).nearMinute(15).everyDays(1).inTimezone(MODEL_TZ).create(); },
    function () { return ScriptApp.newTrigger(MODEL_CHECK_FN).timeBased().atHour(MODEL_HOUR).everyDays(1).inTimezone(MODEL_TZ).create(); }
  ];
  var err = null;
  for (var k = 0; k < ways.length; k++) {
    try { ways[k](); return true; } catch (e) { err = e; }
  }
  throw err;
}

/* The "models" / "modelsCheck" reply. When GEMINI_KEY is set the daily
   trigger is (re)installed if it has gone missing — looked at once every six
   hours, not on every request — unless removeDailyModelCheck turned the
   check off. */
function modelsInfo_(runNow) {
  var hasKey = !!geminiKey_(), off = modelCheckOff_();
  var scheduled = null, scheduleError = "";
  var cache = CacheService.getScriptCache();
  try {
    if (hasKey && !off && cache.get("echoMcTrigOK")) scheduled = true;
    else {
      if (hasKey && !off) installModelTrigger_();
      scheduled = modelTriggers_().length > 0;
      if (scheduled) cache.put("echoMcTrigOK", "1", 21600);
    }
  } catch (e) {
    scheduleError = String((e && e.message) || e);
  }
  var stored = runNow ? checkGeminiModels() : readModels_();
  return { models: stored, keySet: hasKey, off: off, scheduled: scheduled, scheduleError: scheduleError,
    hour: MODEL_HOUR, tz: MODEL_TZ };
}
/* For "whoami" (Settings → Test connection): is the daily check working? */
function modelsSummary_() {
  var m = readModels_();
  return { keySet: !!geminiKey_(), off: modelCheckOff_(), checkedAt: (m && m.checkedAt) || "",
    lastAttemptAt: (m && m.lastAttemptAt) || "", lastError: (m && m.lastError) || "", shown: (m && m.shown) || [] };
}

/* ============================================================
   Gemini model catalogue — which models are free today, and which to offer.
   The same block sits in the app (cagscannergemini13.html) and in the sheet
   script, so the phone and the 5 a.m. check rank and pick models in
   exactly the same way.

   Tiers come from Google's own names: Pro (and Ultra) = high, Flash = mid,
   Flash-Lite = low. Only plain text-and-vision models are considered — the
   image, speech, live, audio and tool variants cannot read a proforma.
   ============================================================ */
var MC_FAMILY = {
  "ultra":      { tier: "high", rank: 4, word: "Ultra" },
  "pro":        { tier: "high", rank: 3, word: "Pro" },
  "flash":      { tier: "mid",  rank: 2, word: "Flash" },
  "flash-lite": { tier: "low",  rank: 1, word: "Flash-Lite" }
};
var MC_TIER_ORDER = ["high", "mid", "low"];
var MC_TIER_WORD = { high: "High", mid: "Mid", low: "Low" };
var MC_STAGE_RANK = { stable: 3, preview: 2, exp: 1 };
var MC_SHOW = 5;          // model buttons offered, at most
var MC_WANT = 3;          // free models looked for in each tier
var MC_PROBE_MAX = 6;     // test requests per tier per check, at most (retired names
                          // that Google routes elsewhere use some of these)
/* The test request is as small as a request can be: it only has to show
   whether this key may use the model free of charge. */
var MC_PROBE_BODY = { contents: [{ role: "user", parts: [{ text: "Reply with the single word OK." }] }],
                      generationConfig: { maxOutputTokens: 32 } };

/* "gemini-3.6-flash" -> { tier: "mid", version: "3.6", stage: "stable", label: "Gemini 3.6 Flash", … }.
   null for anything that is not a plain reading model. */
function mcParse(id) {
  id = String(id == null ? "" : id).replace(/^models\//, "").trim();
  var m = /^gemini-(\d+)(?:\.(\d+))?-(ultra|pro|flash-lite|flash)(?:-([a-z0-9][a-z0-9-]*))?$/.exec(id);
  if (!m) return null;
  var suffix = m[4] || "", stage;
  if (!suffix || /^\d{3}$/.test(suffix)) stage = "stable";
  else if (/^preview(?:-\d{2,4}){0,3}$/.test(suffix)) stage = "preview";
  else if (/^exp(?:-\d{2,4}){0,3}$/.test(suffix)) stage = "exp";
  else return null;          // -image, -tts, -live, -native-audio, -customtools …
  var fam = MC_FAMILY[m[3]];
  var version = m[2] == null ? m[1] : m[1] + "." + m[2];
  return {
    id: id, family: m[3], tier: fam.tier, major: Number(m[1]), minor: m[2] == null ? 0 : Number(m[2]),
    version: version, stage: stage, suffix: suffix,
    label: "Gemini " + version + " " + fam.word + (stage === "preview" ? " Preview" : stage === "exp" ? " Experimental" : "")
  };
}
function mcTier(id) { var p = mcParse(id); return p ? p.tier : ""; }
function mcLabel(id) { var p = mcParse(id); return p ? p.label : String(id || ""); }

/* plain name first ("gemini-2.5-flash" before "gemini-2.5-flash-001"),
   an undated preview before a dated one */
function mcSuffixRank(p) {
  if (!p.suffix || p.suffix === "preview" || p.suffix === "exp") return 2;
  return /^\d{3}$/.test(p.suffix) ? 1 : 0;
}
/* Best first: the higher tier, then the newer version (3.10 above 3.8 —
   versions compare as numbers), then stable before preview before
   experimental. */
function mcCompare(a, b) {
  return (MC_FAMILY[b.family].rank - MC_FAMILY[a.family].rank) ||
    (b.major - a.major) || (b.minor - a.minor) ||
    (MC_STAGE_RANK[b.stage] - MC_STAGE_RANK[a.stage]) ||
    (mcSuffixRank(b) - mcSuffixRank(a)) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
function mcCompareIds(a, b) {
  var pa = mcParse(a && a.id != null ? a.id : a), pb = mcParse(b && b.id != null ? b.id : b);
  if (!pa || !pb) return pa ? -1 : pb ? 1 : 0;
  return mcCompare(pa, pb);
}

/* Google's model list -> the reading models worth testing, best first, one
   per version (a stable name wins over its preview, an undated preview over
   a dated one). Accepts Google's entries or bare ids. */
function mcCandidates(list) {
  var byKey = {}, out = [];
  (list || []).forEach(function (m) {
    if (!m) return;
    var methods = m.supportedGenerationMethods;
    if (Array.isArray(methods) && methods.indexOf("generateContent") < 0) return;
    var p = mcParse(typeof m === "string" ? m : m.name);
    if (!p) return;
    var k = p.family + "|" + p.major + "." + p.minor;
    if (!byKey[k] || mcCompare(p, byKey[k]) < 0) byKey[k] = p;
  });
  Object.keys(byKey).forEach(function (k) { out.push(byKey[k]); });
  return out.sort(mcCompare);
}

/* What one test request's answer says about the model, for THIS key.
   429 with "free_tier_requests, limit: 0" is Google's way of saying the
   model has no free tier; a 429 with a real limit only means today's free
   quota is used up — the model is still free. A retired name that Google
   now quietly routes to its successor answers 200 too, but its reply names
   the model that actually answered (modelVersion): such a name is an alias,
   not a model of its own, and is left out. */
function mcClassify(code, text, id) {
  code = Number(code) || 0;
  var body = String(text == null ? "" : text), msg = body, j = null;
  try { j = JSON.parse(body); if (j && j.error && j.error.message) msg = String(j.error.message); } catch (e) {}
  var said = msg.replace(/\s+/g, " ").trim().slice(0, 160);
  if (code >= 200 && code < 300) {
    var served = mcParse(j && j.modelVersion), asked = mcParse(id);
    if (served && asked && (served.family !== asked.family || served.major !== asked.major || served.minor !== asked.minor)) {
      return { status: "alias", note: "now answered by " + served.label, servedBy: served.id };
    }
    return { status: "free", note: "free" };
  }
  if (code === 429) {
    var lims = [], re = /free_tier[a-z_]*,\s*limit:\s*(\d+)/gi, mm;
    while ((mm = re.exec(msg))) lims.push(Number(mm[1]));
    if (!lims.length) { re = /\blimit:\s*(\d+)/gi; while ((mm = re.exec(msg))) lims.push(Number(mm[1])); }
    if (lims.length && lims.indexOf(0) >= 0) return { status: "nofree", note: "no free tier" };
    return { status: "busy", note: "free — its daily limit was used up at the time of the check" };
  }
  if (code === 404) return { status: "gone", note: "not offered any more (retired)" };
  if (code === 400 || code === 401 || code === 403) {
    if (/api[_ ]?key|API_KEY_INVALID|unregistered callers/i.test(msg)) return { status: "badkey", note: "Google refused the API key" };
    if (/location is not supported/i.test(msg)) return { status: "denied", note: "not offered in this region" };
    if (code === 403) return { status: "denied", note: said ? "no access for this key — " + said : "no access for this key" };
    return { status: "unusable", note: said ? "Google refused the test — " + said : "Google refused the test" };
  }
  return { status: "unknown", note: code ? "Google answered " + code : "no answer" };
}
function mcUsableStatus(s) { return s === "free" || s === "busy" || s === "unknown"; }

/* The next test requests to send: in each tier, the best untested models,
   until MC_WANT free ones are found or MC_PROBE_MAX have been tried. */
function mcNextBatch(cands, results) {
  var batch = [];
  MC_TIER_ORDER.forEach(function (t) {
    var inTier = cands.filter(function (c) { return c.tier === t; });
    var probed = inTier.filter(function (c) { return results[c.id]; });
    var good = probed.filter(function (c) { return mcUsableStatus(results[c.id].status); }).length;
    var n = Math.min(MC_WANT - good, MC_PROBE_MAX - probed.length);
    if (n > 0) batch = batch.concat(inTier.filter(function (c) { return !results[c.id]; }).slice(0, n));
  });
  return batch;
}

/* Up to `max` models, highest first, with every tier that has a free model
   represented: the best of each tier is taken in turn (high, mid, low), then
   the next best of each, until the buttons are full. */
function mcPick(models, max) {
  var q = { high: [], mid: [], low: [] }, picked = [];
  (models || []).filter(function (m) { return m && m.usable === true && Object.prototype.hasOwnProperty.call(q, m.tier); })
    .slice().sort(mcCompareIds).forEach(function (m) { q[m.tier].push(m); });
  while (picked.length < max && (q.high.length || q.mid.length || q.low.length)) {
    MC_TIER_ORDER.forEach(function (t) { if (picked.length < max && q[t].length) picked.push(q[t].shift()); });
  }
  return picked.sort(mcCompareIds);
}

/* One check's outcome. A model Google was too busy to answer for keeps the
   verdict of the previous check (and counts as free when there was none). */
function mcBuild(cands, results, prev, source, nowIso) {
  var prevBy = {};
  ((prev && prev.models) || []).forEach(function (m) { prevBy[m.id] = m; });
  var models = cands.map(function (c) {
    var r = results[c.id];
    var o = { id: c.id, label: c.label, tier: c.tier, stage: c.stage,
      status: r ? r.status : "unchecked", note: r ? r.note : "not tested (an older version)" };
    if (r && r.status === "unknown" && prevBy[c.id]) {
      o.usable = !!prevBy[c.id].usable;
      o.note = o.usable ? "Google did not answer; free at the last check" : "Google did not answer; not free at the last check";
    } else o.usable = !!r && mcUsableStatus(r.status);
    return o;
  });
  var shown = mcPick(models, MC_SHOW);
  var tested = models.filter(function (m) { return m.status !== "unchecked"; });
  var every = function (s) { return tested.length > 0 && tested.every(function (m) { return m.status === s; }); };
  var error = "";
  if (every("badkey")) error = "Google refused the API key.";
  else if (every("denied")) error = "Google refused this key: " + tested[0].note.replace(/^no access for this key — /, "");
  else if (!shown.length) error = tested.length ? "No model answered as free." : "Google listed no model that can read forms.";
  return { v: 1, source: source, ok: !error, error: error, checkedAt: nowIso,
    models: models, shown: shown.map(function (m) { return m.id; }) };
}
/* ============================================================
   Echo's own books, kept apart from the CAG/PTCA scanner's:
     THINKING   – ECHO_THINKING: "minimal", "low" (default), "medium", "high"
                  or "auto" (send nothing). Set from the app's Echo costs page.
     COSTS      – "Echo costs" tab: one row per request Google answered, with
                  its tokens (in, answer, thinking). Prices in ECHO_COST_PRICES.
     ACCURACY   – "Echo accuracy" tab: per saved scanned report, what the
                  resident changed from the scan (wrong / missed), with the
                  model and thinking level that read it.
     TRAINING   – "Echo training data" folder (in "Echo scans"): per saved
                  scanned report its page images and labels.json (the checked
                  values beside what was scanned); the "Echo training" tab
                  lists them and keeps the labels for a one-file export.
                  ECHO_TRAIN_OFF=1 stops it.
   ============================================================ */
var ECHO_THINK_LEVELS = ["minimal", "low", "medium", "high", "auto"], ECHO_THINK_DEFAULT = "low";
var COSTS_TAB = "Echo costs", ACC_TAB = "Echo accuracy", TRAIN_TAB = "Echo training";
var COSTS_HEAD = ["Time", "Run", "Page id", "Upload", "Model", "Thinking", "Tokens in", "Answer", "Thinking tokens", "Result", "Route"];
var ACC_HEAD = ["Saved", "Echo No", "Case id", "Models", "Thinking", "Fields", "Wrong", "Missed", "Changed %", "Changes", "Saved by", "App", "Saves", "Route"];
var TRAIN_HEAD = ["Echo No", "Saved", "Case id", "Folder", "Pages", "Fields", "Changed %", "Labels"];

/* ---------- thinking ---------- */
function echoThinkLevel_() {
  var v = String(prop_("ECHO_THINKING") || "").trim().toLowerCase();
  return ECHO_THINK_LEVELS.indexOf(v) >= 0 ? v : ECHO_THINK_DEFAULT;
}
function echoThinkRefused_() { return jparse_(prop_("ECHO_THINK_REFUSED"), {}) || {}; }
function echoThinkRefusedNote_(model, text) {
  if (!model || !/think/i.test(String(text || ""))) return false;
  var o = echoThinkRefused_();
  if (o[model]) return false;
  o[model] = now_();
  PropertiesService.getScriptProperties().setProperty("ECHO_THINK_REFUSED", JSON.stringify(o));
  return true;
}
/* the thinkingConfig for a model, or null (send none). Gemini 3 models take a
   level; the 2.5 models take a budget of tokens instead. */
function echoThinkConfig_(model) {
  var lv = echoThinkLevel_();
  if (lv === "auto" || echoThinkRefused_()[model]) return null;
  var m = String(model || "");
  if (/gemini-2\.5/i.test(m)) return { thinkingBudget: { minimal: /pro/i.test(m) ? 128 : 0, low: 1024, medium: 4096, high: 16384 }[lv] };
  if (/pro/i.test(m)) lv = lv === "minimal" ? "low" : lv === "medium" ? "high" : lv;    // the Pro models take only low and high
  return { thinkingLevel: lv };
}
function echoThinkUsed_(model) {
  var t = echoThinkConfig_(model);
  if (!t) return echoThinkLevel_() === "auto" ? "auto" : "none";
  return t.thinkingLevel || echoThinkLevel_();
}
function echoThinkInfo_() {
  return { level: echoThinkLevel_(), levels: ECHO_THINK_LEVELS, def: ECHO_THINK_DEFAULT,
    at: prop_("ECHO_THINKING_AT") || "", by: prop_("ECHO_THINKING_BY") || "", refused: Object.keys(echoThinkRefused_()) };
}
function echoThinkSet_(req) {
  var v = String(req.level || "").trim().toLowerCase();
  if (ECHO_THINK_LEVELS.indexOf(v) < 0) throw new Error("the thinking level must be one of " + ECHO_THINK_LEVELS.join(", "));
  var pp = PropertiesService.getScriptProperties();
  pp.setProperty("ECHO_THINKING", v); pp.setProperty("ECHO_THINKING_AT", now_("yyyy-MM-dd HH:mm")); pp.setProperty("ECHO_THINKING_BY", String(req.by || "").slice(0, 60));
  return { think: echoThinkInfo_(), said: "Echo thinking set to " + v + " — from the next page read on. The CAG/PTCA scanner keeps its own setting." };
}

/* ---------- costs ---------- */
function echoTokenUse_(model, u) {
  u = u || {};
  return { model: model, think: echoThinkUsed_(model), "in": Number(u.promptTokenCount) || 0,
    answer: Number(u.candidatesTokenCount) || 0, thinking: Number(u.thoughtsTokenCount) || 0 };
}
/* route: "direct" (read at once, full price) or "half" (Google's half-price batch queue) */
function echoCostNote_(runId, p, r, route) {
  var uses = (r && r.uses) || [];
  if (!uses.length) return;
  try {
    var sh = sheet(COSTS_TAB, COSTS_HEAD), t = now_();
    var rows = uses.map(function (u, i) {
      var last = i === uses.length - 1;
      return [t, runId || "", p.id || "", echoPageWord_(p), u.model, u.think, u["in"], u.answer, u.thinking,
        last ? (r.ok ? "read" : "failed: " + String(r.reason || "").slice(0, 120)) : "tried, then the next model", route === "half" ? "half" : "direct"];
    });
    locked_(function () { sh.getRange(sh.getLastRow() + 1, 1, rows.length, COSTS_HEAD.length).setValues(rows); });
  } catch (e) { /* the books never stop a scan */ }
}
/* prices in ₹ per million tokens, per model ("*" = any other); thinking is billed as output */
function echoCostPrices_() {
  var d = jparse_(prop_("ECHO_COST_PRICES"), null);
  if (!d || typeof d !== "object") d = {};
  if (!d.models || typeof d.models !== "object") d.models = {};
  // the CAG/PTCA scanner's rates from the Google bill of 17-20 Nov 2026 (Gemini 3.8 Flash), until echo has a bill of its own
  if (!Object.keys(d.models).length) d.models["*"] = { "in": 71.4, out: 357 };
  if (!(Number(d.half) > 0)) d.half = 0.5;              // the half-price queue costs this share of the full price
  return d;
}
function echoCostPricesSet_(req) {
  var p = req.prices && typeof req.prices === "object" ? req.prices : {};
  var d = { models: {}, half: Number(p.half) > 0 && Number(p.half) <= 1 ? Number(p.half) : 0.5, note: String(p.note || "").slice(0, 200), at: now_("yyyy-MM-dd HH:mm"), by: String(req.by || "").slice(0, 60) };
  Object.keys(p.models || {}).slice(0, 40).forEach(function (m) {
    var x = p.models[m] || {}, i = Number(x["in"]), o = Number(x.out);
    if (isFinite(i) && isFinite(o) && i >= 0 && o >= 0 && (i || o)) d.models[String(m).slice(0, 60)] = { "in": i, out: o };
  });
  PropertiesService.getScriptProperties().setProperty("ECHO_COST_PRICES", JSON.stringify(d));
  return { prices: echoCostPrices_() };
}
/* the requests of the last days, and how many cases were scanned then (the app adds them up) */
function echoCostList_(req) {
  var days = Math.max(1, Math.min(400, Number(req.days) || 31));
  var from = Utilities.formatDate(new Date(Date.now() - days * 86400000), ECHO_TZ, "yyyy-MM-dd HH:mm:ss");
  var sh = ss_().getSheetByName(COSTS_TAB), rows = [];
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, COSTS_HEAD.length).getValues().forEach(function (v) {
      var t = cell(v[0]);
      if (t >= from) rows.push({ t: t, run: cell(v[1]), page: cell(v[2]), up: cell(v[3]), model: cell(v[4]), think: cell(v[5]),
        "in": Number(v[6]) || 0, answer: Number(v[7]) || 0, thinking: Number(v[8]) || 0, res: cell(v[9]), route: cell(v[10]) === "half" ? "half" : "direct" });
    });
  }
  var cases = echoCases_().filter(function (c) { return c.scannedAt && c.scannedAt >= from; }).map(function (c) { return { t: c.scannedAt, id: c.caseId }; });
  return { rows: rows, cases: cases, days: days, prices: echoCostPrices_(), think: echoThinkInfo_(), keyShared: echoKeyShared_() };
}

/* ---------- accuracy ---------- */
function echoAccLog_(no, caseId, acc, by) {
  if (!acc || typeof acc !== "object" || !no) return null;
  var sh = sheet(ACC_TAB, ACC_HEAD);
  var row = findRow_(sh, 2, no);
  var saves = row ? (Number(sh.getRange(row, 13).getValue()) || 1) + 1 : 1;
  var n = Number(acc.fields) || 0, w = Number(acc.wrong) || 0, m = Number(acc.missed) || 0;
  var rb = acc.readBy || {};
  var models = [rb.front, rb.back].filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(", ");
  var vals = [now_(), no, caseId || "", models, String(rb.think || ""), n, w, m, n ? Math.round((w + m) * 1000 / n) / 10 : 0,
    cap_(JSON.stringify(acc.changes || []), 40000), String(by || ""), String(acc.app || ""), saves, String(rb.route || "")];
  textRow_(sh, row || sh.getLastRow() + 1, vals.map(String));
  return { fields: n, wrong: w, missed: m };
}
function echoAccList_(req) {
  var days = Math.max(1, Math.min(800, Number(req.days) || 365));
  var from = Utilities.formatDate(new Date(Date.now() - days * 86400000), ECHO_TZ, "yyyy-MM-dd HH:mm:ss");
  var sh = ss_().getSheetByName(ACC_TAB), rows = [];
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, ACC_HEAD.length).getValues().forEach(function (v) {
      if (cell(v[0]) < from) return;
      rows.push({ t: cell(v[0]), echoNo: cell(v[1]), caseId: cell(v[2]), models: cell(v[3]), think: cell(v[4]),
        fields: Number(v[5]) || 0, wrong: Number(v[6]) || 0, missed: Number(v[7]) || 0, changes: jparse_(v[9], []) || [], by: cell(v[10]), route: cell(v[13]) });
    });
  }
  return { rows: rows, days: days };
}

/* ---------- training data ---------- */
function echoTrainOff_() { return prop_("ECHO_TRAIN_OFF") === "1"; }
function echoTrainInfo_() {
  var sh = ss_().getSheetByName(TRAIN_TAB);
  var f = echoFolder_("training", false);
  return { off: echoTrainOff_(), cases: sh ? Math.max(0, sh.getLastRow() - 1) : 0, folderUrl: f ? f.getUrl() : "" };
}
function echoTrainSet_(req) {
  var pp = PropertiesService.getScriptProperties();
  if (req.on) pp.deleteProperty("ECHO_TRAIN_OFF"); else pp.setProperty("ECHO_TRAIN_OFF", "1");
  return { train: echoTrainInfo_() };
}
/* After a scanned case is saved: its page images (once) and labels.json (every save) in
   "Echo training data/<year>/<echo number>". Runs outside the sheet lock: Drive copies are slow. */
function echoTrainNote_(req, saved) {
  if (echoTrainOff_()) return { skipped: "off" };
  var caseId = String(req.caseId || "");
  if (!caseId || !saved || !saved.echoNo) return { skipped: "not a scanned case" };
  var c = echoCaseRow_(caseId);
  if (!c) return { skipped: "case not found" };
  var no = saved.echoNo, year = "20" + no.slice(6, 8);
  var root = echoFolder_("training", true);
  var yf = root.getFoldersByName(year); yf = yf.hasNext() ? yf.next() : root.createFolder(year);
  var cf = yf.getFoldersByName(no); cf = cf.hasNext() ? cf.next() : yf.createFolder(no);
  var have = {}, files = cf.getFiles();
  while (files.hasNext()) { var f0 = files.next(); have[f0.getName()] = f0; }
  var pages = [];
  [["front", c.frontId], ["back", c.backId]].forEach(function (x) {
    if (!x[1]) return;
    var hash = x[1].indexOf("#"), id = hash > 0 ? x[1].slice(0, hash) : x[1], pg = hash > 0 ? Number(x[1].slice(hash + 1)) : 0;
    try {
      var src = DriveApp.getFileById(id);
      var ext = (/\.(\w+)$/.exec(src.getName()) || [, String(src.getMimeType()).indexOf("pdf") >= 0 ? "pdf" : "jpg"])[1].toLowerCase();
      var name = x[0] + (pg ? "_p" + pg : "") + "." + ext;
      if (!have[name]) src.makeCopy(name, cf);
      pages.push({ side: x[0], file: name, pdfPage: pg || null });
    } catch (e) { pages.push({ side: x[0], missing: String(e && e.message || e).slice(0, 120) }); }
  });
  var fields = {};
  (req.headers || []).forEach(function (h, i) { fields[String(h)] = req.values[i] == null ? "" : String(req.values[i]); });
  var acc = req.acc || {};
  var labels = { echoNo: no, caseId: caseId, savedAt: saved.savedAt || now_(), savedBy: String(req.by || ""), app: String(acc.app || ""),
    readBy: acc.readBy || c.readBy || {}, pages: pages, checked: fields, scanned: acc.scanned || {},
    changes: acc.changes || [], schema: "echo-labels/1" };
  var text = JSON.stringify(labels, null, 1);
  if (have["labels.json"]) have["labels.json"].setContent(text); else cf.createFile("labels.json", text, "application/json");
  var n = Number(acc.fields) || 0, pct = n ? Math.round(((Number(acc.wrong) || 0) + (Number(acc.missed) || 0)) * 1000 / n) / 10 : 0;
  locked_(function () {
    var sh = sheet(TRAIN_TAB, TRAIN_HEAD);
    var row = findRow_(sh, 1, no);
    textRow_(sh, row || sh.getLastRow() + 1, [no, now_(), caseId, cf.getUrl(), String(pages.length), String(n), String(pct), cap_(JSON.stringify(labels), 45000)]);
  });
  return { folderUrl: cf.getUrl(), pages: pages.length };
}
function echoTrainList_(req) {
  var sh = ss_().getSheetByName(TRAIN_TAB), rows = [];
  var withLabels = !!req.labels;
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, TRAIN_HEAD.length).getValues().forEach(function (v) {
      var o = { echoNo: cell(v[0]), t: cell(v[1]), caseId: cell(v[2]), folder: cell(v[3]), pages: Number(v[4]) || 0, fields: Number(v[5]) || 0, pct: Number(v[6]) || 0 };
      if (withLabels) o.labels = jparse_(v[7], null);
      rows.push(o);
    });
  }
  return { rows: rows, train: echoTrainInfo_() };
}
/* ============================================================
   13.75 — Google's half-price batch queue for echo (the CAG/PTCA scanner's
   method, 13.48). On an automatic run the pages waiting to be read go to
   Google as ONE batch job on the reading model, at half the normal price,
   and the run ends at once (seconds of Apps Script time, not minutes). Every
   5 minutes — also outside the scan window — the script asks whether the
   job is done and files each answer exactly where a direct read would have
   put it. A page the queue could not read, a job Google fails, or one not
   back within ECHO_QUEUE_HOURS (default 6) is read directly, at full price.
   "Scan the inbox now" in the app never queues: it reads new pages at once
   (pages already queued keep waiting for their job).
   The jobs are listed in the "Echo batch jobs" tab. ECHO_HALF_PRICE = off
   turns the queue off (the app's Settings page does the same).
   ============================================================ */
var JOBS_TAB = "Echo batch jobs";
var JOBS_HEAD = ["Job", "Model", "Thinking", "Sent", "Pages", "State", "Finished", "Note", "Run"];
var ECHO_QUEUE_HOURS_DEFAULT = 6;
var ECHO_QUEUE_MAX_BYTES = 18 * 1024 * 1024;   // Google takes inline batch jobs under 20 MB
var ECHO_QUEUE_MAX_PAGES = 150;

function echoQueueOn_() { return !/^(off|no|0|false)$/i.test(String(prop_("ECHO_HALF_PRICE") || "").trim()); }
function echoQueueHours_() {
  var raw = prop_("ECHO_QUEUE_HOURS"), v = Number(raw);
  return raw != null && String(raw).trim() !== "" && isFinite(v) && v > 0 ? Math.min(40, v) : ECHO_QUEUE_HOURS_DEFAULT;
}
function echoQueueSet_(req) {
  var pp = PropertiesService.getScriptProperties();
  if (req.on) pp.deleteProperty("ECHO_HALF_PRICE"); else pp.setProperty("ECHO_HALF_PRICE", "off");
  return { queue: echoQueueInfo_() };
}
function echoJobsTab_() { return sheet(JOBS_TAB, JOBS_HEAD); }
function echoJobs_() {
  var sh = ss_().getSheetByName(JOBS_TAB), out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, JOBS_HEAD.length).getValues().forEach(function (v, i) {
    if (!cell(v[0])) return;
    out.push({ row: i + 2, name: cell(v[0]), model: cell(v[1]), think: cell(v[2]), sent: cell(v[3]), pages: jparse_(v[4], []) || [],
      state: cell(v[5]), finished: cell(v[6]), note: cell(v[7]), run: cell(v[8]) });
  });
  return out;
}
function echoJobWrite_(j) {
  var sh = echoJobsTab_();
  textRow_(sh, j.row || findRow_(sh, 1, j.name) || sh.getLastRow() + 1,
    [j.name, j.model, j.think || "", j.sent || "", JSON.stringify(j.pages || []), j.state || "", j.finished || "", cap_(j.note || "", 2000), j.run || ""]);
}
function echoQueueInfo_() {
  var open = echoJobs_().filter(function (j) { return j.state === "running"; });
  var n = 0; open.forEach(function (j) { n += j.pages.length; });
  return { on: echoQueueOn_(), hours: echoQueueHours_(), jobs: open.length, pages: n,
    oldest: open.length ? open.map(function (j) { return j.sent; }).sort()[0] : "" };
}

/* the request for one page, as a batch item (the same body a direct read sends) */
function echoBatchBody_(model, prompt, item, pdfPage) {
  if (!item.bytes) {
    try { item.bytes = item.file.getBlob().getBytes(); }
    catch (e) { return null; }
  }
  var bytes = item.bytes, mime = item.mime;
  if (pdfPage && item.isPdf) {
    if (!item.pageImgs) { try { item.pageImgs = echoPdfPages_(item.bytes); } catch (e) { item.pageImgs = []; } }
    var pi = item.pageImgs[pdfPage - 1];
    if (pi && pi.bytes && pi.bytes.length) { bytes = pi.bytes; mime = pi.mime; prompt = prompt.replace(ECHO_PDF_WRAP_RE, ""); }
  }
  var cfg = { maxOutputTokens: 16384, responseMimeType: "application/json" };
  if (!echoNoTemp_()[model]) cfg.temperature = 0;
  var tc = echoThinkConfig_(model);
  if (tc) cfg.thinkingConfig = tc;
  return { contents: [{ role: "user", parts: [{ inline_data: { mime_type: mime, data: Utilities.base64Encode(bytes) } }, { text: prompt }] }], generationConfig: cfg };
}

/* ---- Google's Batch API (the same calls as the CAG/PTCA scanner) ---- */
function echoJobSubmit_(key, model, reqs, label) {
  var resp;
  try {
    resp = UrlFetchApp.fetch(GEMINI_API + "/models/" + model + ":batchGenerateContent", {
      method: "post", contentType: "application/json", headers: { "x-goog-api-key": key }, muteHttpExceptions: true,
      payload: JSON.stringify({ batch: { display_name: String(label || "echo-scanner").slice(0, 120), input_config: { requests: { requests: reqs } } } }) });
  } catch (e) { return { ok: false, reason: "the request to Google failed: " + String(e && e.message || e) }; }
  var code = resp.getResponseCode(), text = resp.getContentText();
  if (code !== 200) {
    if (code === 400) echoThinkRefusedNote_(model, text);
    return { ok: false, reason: "Google answered " + code + ": " + mcClassify(code, text, model).note };
  }
  var j = jparse_(text, null);
  var name = j && (j.name || (j.metadata && j.metadata.name) || (j.batch && j.batch.name));
  return name ? { ok: true, name: String(name) } : { ok: false, reason: "Google's answer named no batch job" };
}
function echoFindInlined_(o, depth) {
  depth = depth || 0;
  if (!o || typeof o !== "object" || depth > 6) return null;
  if (Array.isArray(o.inlinedResponses)) return o.inlinedResponses;
  var ks = Object.keys(o);
  for (var i = 0; i < ks.length; i++) { var r = echoFindInlined_(o[ks[i]], depth + 1); if (r) return r; }
  return null;
}
function echoJobPoll_(key, name) {
  var resp;
  try { resp = UrlFetchApp.fetch(GEMINI_API + "/" + name, { method: "get", headers: { "x-goog-api-key": key }, muteHttpExceptions: true }); }
  catch (e) { return { state: "unknown", reason: "the request to Google failed: " + String(e && e.message || e) }; }
  var code = resp.getResponseCode(), text = resp.getContentText();
  if (code === 404) return { state: "failed", reason: "Google no longer has this batch job" };
  if (code !== 200) return { state: "unknown", reason: "Google answered " + code };
  var j = jparse_(text, null);
  if (!j) return { state: "unknown", reason: "Google's answer was not readable" };
  var st = String((j.metadata && j.metadata.state) || j.state || (j.batch && j.batch.state) || "");
  if (/FAILED|CANCELL?ED|EXPIRED/i.test(st) || (j.done && j.error)) return { state: "failed", reason: (st || "the job failed") + (j.error && j.error.message ? ": " + String(j.error.message).slice(0, 200) : "") };
  if (/SUCCEEDED/i.test(st) || j.done) {
    var items = echoFindInlined_(j);
    return items ? { state: "done", items: items } : { state: "failed", reason: "the finished job held no answers" };
  }
  return { state: "running", what: st };
}
function echoJobCancel_(key, name) {
  try { UrlFetchApp.fetch(GEMINI_API + "/" + name + ":cancel", { method: "post", contentType: "application/json", payload: "{}", headers: { "x-goog-api-key": key }, muteHttpExceptions: true }); } catch (e) {}
}

/* ---- A run's two parts ---- */
/* 1. jobs sent earlier: collect the finished ones */
function echoQueuePoll_(ctx) {
  var open = echoJobs_().filter(function (j) { return j.state === "running"; });
  if (!open.length) return;
  var byId = null;
  open.forEach(function (job) {
    var st = echoJobPoll_(ctx.key, job.name);
    var mins = Math.round((Date.now() - istMs_(job.sent)) / 60000);
    if (st.state === "running" || st.state === "unknown") {
      if (mins < echoQueueHours_() * 60) return;
      echoJobCancel_(ctx.key, job.name);
      st = { state: "failed", reason: "not back after " + mins + " min" };
    }
    byId = byId || (function () { var o = {}; pagesRead_().rows.forEach(function (p) { o[p.id] = p; }); return o; })();
    var got = 0, direct = [];
    var back = function (p, why) {            // this page is read directly, at full price
      p.status = "queued"; p.hint = p.hint || {}; p.hint.direct = 1; p.error = why + " — read directly"; pageSave_(p); direct.push(echoPageWord_(p));
    };
    job.pages.forEach(function (id, i) {
      var p = byId[id];
      if (!p || p.status !== "inqueue") return;
      if (st.state === "failed") { back(p, "half-price queue: " + st.reason); return; }
      var it = null;
      for (var k = 0; k < st.items.length; k++) { var md = st.items[k] && st.items[k].metadata; if (md && md.key === id) { it = st.items[k]; break; } }
      if (!it) it = st.items[i];
      if (!it) { back(p, "half-price queue: no answer came back"); return; }
      if (it.error) { echoThinkRefusedNote_(job.model, it.error.message); back(p, "half-price queue: " + String(it.error.message || it.error.code || "error").slice(0, 160)); return; }
      var resp = it.response || it;
      var r = echoGeminiResult_(resp, { name: p.srcName }, "");
      var u = resp.usageMetadata || {};
      r.uses = [{ model: job.model, think: job.think, "in": Number(u.promptTokenCount) || 0, answer: Number(u.candidatesTokenCount) || 0, thinking: Number(u.thoughtsTokenCount) || 0 }];
      echoCostNote_(ctx.runId, p, r, "half");
      if (!r.ok) { back(p, "half-price queue: " + r.reason); return; }
      var j = r.json && typeof r.json === "object" && !Array.isArray(r.json) ? r.json : {};
      var side = echoSide_(j);
      p.side = side; p.status = side === "other" ? "other" : "read"; p.reading = j; p.readBy = job.model; p.think = job.think;
      p.hint = p.hint || {}; p.hint.route = "half";
      p.error = side === "other" ? "not a page of the echo proforma" + (j.why ? " (" + String(j.why).slice(0, 160) + ")" : "") : "";
      p.readAt = now_(); p.runId = ctx.runId;
      pageSave_(p);
      got++; ctx.summary.read++;
    });
    job.state = st.state === "failed" ? "failed" : "done";
    job.finished = now_();
    job.note = st.state === "failed" ? st.reason : got + " page(s) read in " + mins + " min" + (direct.length ? "; read directly instead: " + direct.length : "");
    locked_(function () { echoJobWrite_(job); });
    echoLog_(ctx.runId, "", "half-price queue", st.state === "failed" ? "failed" : "back", job.note);
    if (direct.length) ctx.summary.why = (ctx.summary.why ? ctx.summary.why + "; " : "") + direct.length + " page(s) from the queue are read directly";
  });
}
/* 2. an automatic run: the pages waiting are sent as one job instead of being read now */
function echoQueueSend_(ctx) {
  if (ctx.opts.fromApp || ctx.opts.group || ctx.opts.caseId || ctx.opts.pollOnly || !echoQueueOn_()) return;
  var todo = pagesRead_().rows.filter(function (p) { return p.status === "queued" && !(p.hint && p.hint.direct) && !(p.hint && p.hint.caseId); });
  if (!todo.length) return;
  todo.sort(byOrder_);
  var model = (ctx.models.readChain || [ctx.models.read])[0];
  var items = {}, reqs = [], sent = [], size = 0;
  for (var i = 0; i < todo.length && reqs.length < ECHO_QUEUE_MAX_PAGES; i++) {
    if (ctx.timeLeft() < 120000) break;
    var p = todo[i], item = items[p.fileId];
    if (!item) {
      var file = null;
      try { file = DriveApp.getFileById(p.fileId); if (file.isTrashed()) file = null; } catch (e) { file = null; }
      if (!file) continue;                                     // the direct read says what is wrong with it
      var mime = String(file.getMimeType() || "").toLowerCase();
      item = items[p.fileId] = { file: file, name: p.srcName, mime: mime === "image/jpg" ? "image/jpeg" : mime, isPdf: mime === "application/pdf" };
    }
    var whole = p.how === "whole PDF";
    var body = echoBatchBody_(model, whole ? echoReadPrompt_(ctx.prompts.page, p.page) : ctx.prompts.page, item, whole ? p.page : 0);
    if (!body) continue;
    var add = body.contents[0].parts[0].inline_data.data.length + 20000;
    if (reqs.length && size + add > ECHO_QUEUE_MAX_BYTES) break;          // the rest go in the next run's job
    size += add;
    reqs.push({ request: body, metadata: { key: p.id } });
    sent.push(p);
  }
  if (!reqs.length) return;
  var sub = echoJobSubmit_(ctx.key, model, reqs, "echo-scanner " + ctx.runId);
  if (!sub.ok) { echoLog_(ctx.runId, "", "half-price queue", "not used", sub.reason + " — the pages are read directly"); return; }
  var at = now_();
  sent.forEach(function (p) { p.status = "inqueue"; p.error = ""; p.hint = p.hint || {}; p.hint.job = sub.name; p.runId = ctx.runId; });
  locked_(function () {
    sent.forEach(function (p) { pageWrite_(p); });
    echoJobWrite_({ name: sub.name, model: model, think: echoThinkUsed_(model), sent: at, pages: sent.map(function (p) { return p.id; }), state: "running", run: ctx.runId });
  });
  PropertiesService.getScriptProperties().setProperty("ECHO_PENDING", "1");
  ctx.summary.queued = sent.length;
  echoLog_(ctx.runId, "", "half-price queue", "sent", sent.length + " page(s) sent to Google's batch queue on " + model + " (half price) — usually back within minutes to a few hours; read directly if not back in " + echoQueueHours_() + " h");
}
  return { handle: handle, echoTick: echoTick, checkGeminiModels: checkGeminiModels,
           setupEchoScanner: setupEchoScanner, removeEchoScanner: removeEchoScanner,
           runEchoHousekeepingNow: runEchoHousekeepingNow,
           _peek: function (n) { return eval(n); } };   // the tests' window onto the inside
})();
/* ---- the only global names of the echo part ---- */
/* Code.gs's doGet/doPost: a request for the echo part carries ?app=echo */
function echoRoute_(e) { return !!(e && e.parameter && e.parameter.app === "echo"); }
function echoHandle_(e) { return ECHO.handle(e); }
function echoTick(o) { return ECHO.echoTick(o && o.triggerUid ? undefined : o); }
function echoCheckGeminiModels() { return ECHO.checkGeminiModels(); }
function setupEchoScanner() { return ECHO.setupEchoScanner(); }
function removeEchoScanner() { return ECHO.removeEchoScanner(); }
function runEchoHousekeepingNow() { return ECHO.runEchoHousekeepingNow(); }
