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
