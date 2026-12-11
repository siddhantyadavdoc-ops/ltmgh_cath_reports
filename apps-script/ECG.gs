/* ECG.gs — release 13.82. The ECG import, closed in one closure so none of its names meet Code.gs's.
 *
 * WHAT IT DOES
 * The ICU PC receives the EDAN ECG machine's PDFs, decodes them (ecg_win) and, once the cable is back
 * on the hospital network, a person opens ecg.html in Edge, picks C:\ECG\outbox and presses Upload.
 * The page sends one ECG at a time to this script (?app=ecg on the same web-app URL):
 *   ecgKnown    – the SHA-1s already stored, so the page sends only new ECGs
 *   ecgUpload   – stores the PDF ("ECG scans/<day>") and the decoded waveform ("ECG data/<day>") in Drive,
 *                 adds a row to the "ECG" tab and tries to match the ECG to a registry case
 *   ecgList     – the rows (matched / ambiguous / waiting / expired), newest first
 *   ecgRematch  – tries the unmatched ones again (new cases may have been saved since)
 *   ecgLink     – a person links an ECG to a case by hand, or unlinks it
 *   ecgSummary  – counts
 *
 * MATCHING (the rules used on the first 1,432 ECGs)
 *   Every name word of the ECG (3+ letters, honorifics and common words dropped) must resemble a word of the
 *   case's name; the ECG must fall in the case's time window:
 *     the diagnosis date "(dd/mm/yy)" in Clinical Diagnosis, if it is a real date:  [that day - 1, min(that day + 5, procedure day + 1)]
 *     otherwise the procedure day:                                                 [procedure day - 7, procedure day + 1]
 *   One case → "matched"; several different patients → "ambiguous" (a person picks); none → "waiting".
 *   A waiting ECG is tried again at every upload and by ecgRematch; after ECG_HOLD_DAYS (default 21) with no
 *   case it is "expired" (still stored, never deleted).
 *
 * OPTIONAL SCRIPT PROPERTIES
 *   ECG_INBOX      top Drive folder for the PDFs, default "ECG scans"
 *   ECG_DATA       top Drive folder for the decoded waveforms, default "ECG data"
 *   ECG_HOLD_DAYS  how long an unmatched ECG waits for its case, default 21
 *
 * Patient-identifiable data: keep both Drive folders private to the department's account.
 * Nothing here deletes an ECG.
 */
var ECG = (function () {
  var TAB = "ECG";
  var HEAD = ["SHA1", "File", "Recorded", "Machine ID", "Name", "Age", "HR", "PR", "QRS", "QT", "QTc", "Axes P/QRS/T",
              "Machine reading", "ST mV (I II III aVR aVL aVF V1-V6)", "PDF", "Waveform", "Status", "Case id", "Candidates", "Note", "Uploaded"];
  var C = {}; HEAD.forEach(function (h, i) { C[h] = i; });
  var STOP = { MD: 1, MOHD: 1, MHD: 1, MR: 1, MRS: 1, MISS: 1, SHRI: 1, SMT: 1, BEGUM: 1, BAI: 1, KUMAR: 1, DEVI: 1,
               BIBI: 1, KHATUN: 1, THE: 1, AND: 1, BABY: 1, FEMALE: 1, MALE: 1, UNKNOWN: 1, PATIENT: 1, DR: 1, SIR: 1, MAA: 1,
               BEN: 1, BHAI: 1, LAL: 1, PRASAD: 1, NAME: 1 };

  function props_() { return PropertiesService.getScriptProperties(); }
  function holdDays_() { var n = Number(props_().getProperty("ECG_HOLD_DAYS")); return n > 0 ? n : 21; }
  function pad2_(n) { return (n < 10 ? "0" : "") + n; }
  function dayStr_(d) { return d.getUTCFullYear() + "-" + pad2_(d.getUTCMonth() + 1) + "-" + pad2_(d.getUTCDate()); }

  /* ---------- Drive ---------- */
  function folder_(parent, name) {
    var it = parent.getFoldersByName(name);
    return it.hasNext() ? it.next() : parent.createFolder(name);
  }
  function topFolder_(propKey, dflt) {
    var name = props_().getProperty(propKey) || dflt;
    var it = DriveApp.getFoldersByName(name);
    return it.hasNext() ? it.next() : DriveApp.createFolder(name);
  }
  function link_(file) { return "https://drive.google.com/file/d/" + file.getId() + "/view"; }

  /* ---------- the tab ---------- */
  function sheet_() {
    var sh = sheet(TAB, HEAD);
    ensureCols(sh, HEAD.length);
    return sh;
  }
  function rows_(sh) {
    if (sh.getLastRow() < 2) return [];
    return sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getValues();
  }
  function knownMap_(sh) {
    var m = {};
    if (sh.getLastRow() < 2) return m;
    var v = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    for (var i = 0; i < v.length; i++) { var s = String(v[i][0] || "").trim(); if (s) m[s] = i + 2; }
    return m;
  }

  /* ---------- names and dates ---------- */
  function tokens_(name) {
    var out = [];
    String(name || "").toUpperCase().replace(/[^A-Z ]+/g, " ").split(/\s+/).forEach(function (t) {
      if (t.length >= 3 && !STOP[t]) out.push(t);
    });
    return out;
  }
  function sim_(a, b) {   // 1 - edit distance / longer length
    if (a === b) return 1;
    var n = a.length, m = b.length;
    if (!n || !m) return 0;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= m; j++) prev[j] = j;
    for (i = 1; i <= n; i++) {
      cur[0] = i;
      for (j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      var t = prev; prev = cur; cur = t;
    }
    return 1 - prev[m] / Math.max(n, m);
  }
  function nameMatch_(ecgTok, caseTok) {
    if (!ecgTok.length || !caseTok.length) return false;
    for (var i = 0; i < ecgTok.length; i++) {
      var best = 0;
      for (var j = 0; j < caseTok.length; j++) { var s = sim_(ecgTok[i], caseTok[j]); if (s > best) best = s; }
      if (best < 0.8) return false;
    }
    return true;
  }
  /* a day as UTC midnight milliseconds, or 0. Takes a Date, dd/mm/yy(yy), dd-mm-yyyy or yyyy-mm-dd. */
  function day_(v) {
    var y, mo, d, m;
    if (v instanceof Date) { y = v.getFullYear(); mo = v.getMonth() + 1; d = v.getDate(); }
    else {
      var s = String(v == null ? "" : v).trim();
      if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
      else if ((m = /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; if (y < 100) y += 2000; }
      else return 0;
    }
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return 0;
    return Date.UTC(y, mo - 1, d);
  }
  var DAY = 86400000, FIRST_VALID = Date.UTC(2026, 7, 1);   // the registry starts in August 2026
  /* the registry's month typos: 01 or 02 on a date before 15 Aug 2026 is 11 or 12 */
  function fixTypo_(ms) {
    if (!ms || ms >= Date.UTC(2026, 7, 15)) return ms;
    var d = new Date(ms), mo = d.getUTCMonth() + 1;
    return (mo === 1 || mo === 2) ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 10, d.getUTCDate()) : ms;
  }
  function dxDay_(dx) {
    var m = /\((\d{1,2})\/(\d{1,2})\/(\d{2,4})\)/.exec(String(dx || ""));
    if (!m) return 0;
    var ms = day_(m[1] + "/" + m[2] + "/" + m[3]);
    if (!ms || ms === Date.UTC(2026, 7, 28)) return 0;   // 28/08/26 is the form's printed example
    return ms < FIRST_VALID ? 0 : ms;
  }

  /* ---------- the registry, read once per request (and kept 2 minutes) ---------- */
  function cases_() {
    var cache = CacheService.getScriptCache(), hit = cache.get("ecg_cases");
    if (hit) { try { return JSON.parse(hit); } catch (e) { /* read again */ } }
    var list = [];
    listCases().forEach(function (c) {
      var proc = fixTypo_(day_(c.date));
      list.push({ id: c.id, t: tokens_(c.name), name: c.name, dx: c.dx, type: c.ptype, cag: c.cagNo, proc: proc, dxd: dxDay_(c.dx) });
    });
    try { cache.put("ecg_cases", JSON.stringify(list), 120); } catch (e) { /* too big to keep: fine */ }
    return list;
  }
  function match_(name, recordedMs, cases) {
    var et = tokens_(name), hits = [];
    if (!et.length || !recordedMs) return hits;
    cases.forEach(function (c) {
      if (!c.proc && !c.dxd) return;
      var lo, hi;
      if (c.dxd) { lo = c.dxd - DAY; hi = c.dxd + 5 * DAY; if (c.proc) hi = Math.min(hi, c.proc + DAY); }
      else { lo = c.proc - 7 * DAY; hi = c.proc + DAY; }
      if (recordedMs < lo || recordedMs >= hi + DAY) return;
      if (nameMatch_(et, c.t)) hits.push(c);
    });
    return hits;
  }
  /* the verdict for one ECG: status, case id, candidate list */
  function verdict_(name, recorded, cases) {
    var hits = match_(name, day_(recorded), cases);
    if (!hits.length) return { status: "waiting", caseId: "", cand: "" };
    var distinct = {};
    hits.forEach(function (c) { distinct[c.t.slice().sort().join(" ")] = 1; });
    var cand = hits.map(function (c) { return c.id; }).join(" | ");
    if (Object.keys(distinct).length > 1) return { status: "ambiguous", caseId: "", cand: cand };
    hits.sort(function (a, b) { return (b.proc || 0) - (a.proc || 0); });   // one patient, several rows: the latest
    return { status: "matched", caseId: hits[0].id, cand: cand };
  }

  /* ---------- actions ---------- */
  function known_() {
    var m = knownMap_(sheet_());
    return { shas: Object.keys(m) };
  }
  function upload_(req) {
    var sha = String(req.sha1 || "").toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("bad sha1");
    var sh = sheet_(), have = knownMap_(sh);
    if (have[sha]) return { duplicate: true };
    var d = req.decoded || {}, meas = d.measurements || {};
    var stem = String(req.stem || d.source || sha).replace(/[^\w.\-]+/g, "_").replace(/\.pdf$/i, "").slice(0, 80);
    var rec = String(d.recorded || "");
    var dayName = /^\d{4}-\d\d-\d\d/.test(rec) ? rec.slice(0, 10) : (/^\d{4}-\d\d-\d\d$/.test(String(req.day || "")) ? req.day : dayStr_(new Date()));
    var pdfLink = "", dataLink = "";
    if (req.pdfB64) {
      var pf = folder_(folder_(topFolder_("ECG_INBOX", "ECG scans"), dayName), "pdf");
      var f1 = pf.createFile(Utilities.newBlob(Utilities.base64Decode(req.pdfB64), "application/pdf", stem + ".pdf"));
      pdfLink = link_(f1);
    }
    var df = folder_(topFolder_("ECG_DATA", "ECG data"), dayName);
    var f2 = df.createFile(stem + ".json", JSON.stringify(d), "application/json");
    dataLink = link_(f2);
    var cases = cases_();
    var v = verdict_(d.name, rec, cases);
    var st = req.st && typeof req.st === "object" ? ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"].map(function (l) {
      var x = req.st[l]; return x == null ? "" : Math.round(Number(x) * 1000) / 1000; }).join(" ") : "";
    var row = [sha, stem + ".pdf", rec, d.machine_id || "", d.name || "", d.age || "", meas.hr_bpm || "", meas.pr_ms || "", meas.qrs_ms || "",
               meas.qt_ms || "", meas.qtc_ms || "", [meas.p_axis, meas.qrs_axis, meas.t_axis].join("/"),
               (d.machine_reading || []).join(" ; ").slice(0, 400), st, pdfLink, dataLink, v.status, v.caseId, v.cand,
               (d.problems && d.problems.length) ? "decode: " + d.problems.join("; ").slice(0, 200) : "", new Date()];
    sh.appendRow(row);
    return { duplicate: false, status: v.status, caseId: v.caseId };
  }
  function rowObj_(r, rowNo) {
    return { row: rowNo, sha1: r[C.SHA1], file: r[C.File], recorded: String(r[C.Recorded] instanceof Date ? "" : r[C.Recorded]),
             name: r[C.Name], age: r[C.Age], hr: r[C.HR], machine: String(r[C["Machine reading"]] || ""),
             st: String(r[C["ST mV (I II III aVR aVL aVF V1-V6)"]] || ""), pdf: r[C.PDF], wave: r[C.Waveform],
             status: r[C.Status], caseId: r[C["Case id"]], cand: r[C.Candidates], note: r[C.Note] };
  }
  function list_(req) {
    var want = String(req.status || ""), lim = Math.min(Number(req.limit) || 300, 1000);
    var sh = sheet_(), rs = rows_(sh), out = [];
    for (var i = rs.length - 1; i >= 0 && out.length < lim; i--) {
      if (want && String(rs[i][C.Status]) !== want) continue;
      out.push(rowObj_(rs[i], i + 2));
    }
    return { rows: out };
  }
  function summary_() {
    var rs = rows_(sheet_()), n = { total: rs.length, matched: 0, ambiguous: 0, waiting: 0, expired: 0, linked: 0 };
    rs.forEach(function (r) { var s = String(r[C.Status]); if (n[s] !== undefined) n[s]++; });
    return n;
  }
  function rematch_() {
    var sh = sheet_(), rs = rows_(sh), cases = cases_(), now = Date.now(), hold = holdDays_() * DAY, changed = 0, expired = 0;
    for (var i = 0; i < rs.length; i++) {
      var s = String(rs[i][C.Status]);
      if (s !== "waiting" && s !== "ambiguous") continue;
      var v = verdict_(rs[i][C.Name], rs[i][C.Recorded], cases);
      if (v.status === "waiting") {
        var rec = day_(rs[i][C.Recorded]);
        if (rec && now - rec > hold && s === "waiting") { sh.getRange(i + 2, C.Status + 1).setValue("expired"); expired++; }
        continue;
      }
      if (v.status === s && v.cand === String(rs[i][C.Candidates])) continue;
      sh.getRange(i + 2, C.Status + 1, 1, 3).setValues([[v.status, v.caseId, v.cand]]);
      changed++;
    }
    return { changed: changed, expired: expired };
  }
  function link_by_hand_(req) {
    var sh = sheet_(), row = knownMap_(sh)[String(req.sha1 || "")];
    if (!row) throw new Error("no such ECG");
    var cid = String(req.caseId || "");
    if (cid) sh.getRange(row, C.Status + 1, 1, 2).setValues([["linked", cid]]);
    else sh.getRange(row, C.Status + 1, 1, 2).setValues([["waiting", ""]]);
    return { row: row };
  }

  function handle(e) {
    var req = {};
    try {
      if (e && e.postData && e.postData.contents) req = JSON.parse(e.postData.contents);
      else if (e && e.parameter) req = e.parameter;
    } catch (err) { return out({ ok: false, error: "bad request" }); }
    var action = String(req.action || "ecgSummary");
    try {
      if (!editAllowed(req.key)) return out({ ok: false, error: "needs the edit key" });
      var r;
      if (action === "ecgKnown") r = known_();
      else if (action === "ecgUpload") r = upload_(req);
      else if (action === "ecgList") r = list_(req);
      else if (action === "ecgSummary") r = summary_();
      else if (action === "ecgRematch") r = rematch_();
      else if (action === "ecgLink") r = link_by_hand_(req);
      else return out({ ok: false, error: "unknown ECG action " + action });
      return out(Object.assign({ ok: true }, r));
    } catch (err) {
      return out({ ok: false, error: String(err && err.message || err) });
    }
  }
  return { handle: handle, _day: day_, _tokens: tokens_, _verdict: verdict_, _dxDay: dxDay_ };
})();

function ecgRoute_(e) { return !!(e && e.parameter && e.parameter.app === "ecg"); }
function ecgHandle_(e) { return ECG.handle(e); }
