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
 *   ecgWave     – one ECG's decoded waveform (from its Drive file), to draw the graph from
 *   ecgForCase  – the ECGs matched or linked to one case (case id "CAG 2026!12")
 *
 * 13.92: IPD / OPD numbers typed with the name or in the age box are read (column "IPD/OPD on ECG"); a number
 *   that belongs to a case near the ECG's date matches it directly ("by number"), before the name rules.
 * 13.99: the technicians mostly type the number in the machine's own Patient ID box: the IPD number's last five
 *   digits (74537 for IPD 2674537) or the OPD number (181392). That box is now read too. When nothing is typed the
 *   machine fills it with the previous patient's ID + 1 (75419, 75420, … on 17 Dec); such running numbers are
 *   recognised and ignored. A 7-digit IPD number in the registry ("2674537") also matches its last five digits.
 *   A later ECG of a patient whose earlier ECG is already matched (same name, up to 14 days on) joins that case
 *   ("same admission"), so day-2, day-3 ECGs no longer wait when the case has no CAG date yet.
 *   ecgDedupe   – 13.89: deletes the later copy of an ECG stored twice (same recording time and patient ID, or same SHA-1); {dry}
 *   ecgDelete   – bin chosen ECGs' files in Drive (the row stays, as "deleted", so a re-sent ECG is not stored again)
 *   ecgPurge    – the same for old ECGs: {days >= 30, onlyUnmatched, dry}
 *   ecgList     – search: q (name), from/to (day recorded), ipd (IPD / OPD / CAG / PTCA number, through the matched case), status, offset, limit
 *
 *   ecgWaves    – up to 8 waveforms in one call (batch download)
 *   ecgPdf      – one ECG's stored PDF as base64 (batch download, while the PDF is still kept)
 *   PDFs are kept ECG_PDF_DAYS days (default 90; 0 = for ever), then binned by ecgRematch (40 per call); the waveform is kept for ever.
 *
 * 13.84: a matched ECG writes a link ("ECG view" column) on its case's row in the CAG/PTCA tab; the link opens site/ecg.html?case=<id>.
 *   Optional script property ECG_VIEW_URL (default https://ltmghcathreportsv13.netlify.app/ecg.html).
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
              "Machine reading", "ST mV (I II III aVR aVL aVF V1-V6)", "PDF", "Waveform", "Status", "Case id", "Candidates", "Note", "Uploaded",
              "IPD/OPD on ECG"];   // 13.92: numbers the technician typed with the name or in the age box
  var C = {}; HEAD.forEach(function (h, i) { C[h] = i; });
  var STOP = { MD: 1, MOHD: 1, MHD: 1, MR: 1, MRS: 1, MISS: 1, SHRI: 1, SMT: 1, BEGUM: 1, BAI: 1, KUMAR: 1, DEVI: 1,
               BIBI: 1, KHATUN: 1, THE: 1, AND: 1, BABY: 1, FEMALE: 1, MALE: 1, UNKNOWN: 1, PATIENT: 1, DR: 1, SIR: 1, MAA: 1,
               BEN: 1, BHAI: 1, LAL: 1, PRASAD: 1, NAME: 1,
               // 13.92: what technicians add to the name: drugs, places, timing, the words around a number
               STK: 1, TNK: 1, EMS: 1, POST: 1, PRE: 1, REPEAT: 1, RPT: 1, RIGHT: 1, LEFT: 1, ECG: 1, ICU: 1, ICCU: 1,
               CCU: 1, CASUALTY: 1, BED: 1, IPD: 1, OPD: 1, UHID: 1, REG: 1, OLD: 1, NEW: 1, STEMI: 1, NSTEMI: 1,
               POSTERIOR: 1, SIDED: 1, LEADS: 1, CASE: 1, MLC: 1, WARD: 1 };
  /* 13.92: IPD / OPD numbers typed with the name ("SURAJ 179758 STK", "RAM IPD-74838") or in the age box
     ("74838" where the age goes). Returns the name without them, a real age (0-120) or "", and the numbers. */
  function typed_(name, age, mid) {
    var nums = [], seen = {};
    var add = function (n, from, label) { n = String(n).replace(/^0+/, ""); if (n.length >= 4 && !seen[n]) { seen[n] = 1; nums.push({ n: n, from: from, label: label || "" }); } };
    var nm = String(name == null ? "" : name).toUpperCase();
    nm = nm.replace(/\b(IPD|OPD|IP|OP|UHID|REG|CR)\s*(NO|NUMBER)?\s*[.:#\-\/]?\s*(\d{4,})/g, function (all, lab, no, n) { add(n, "name", lab === "IP" ? "IPD" : lab === "OP" ? "OPD" : lab); return " "; });
    nm = nm.replace(/\d{4,}/g, function (n) { add(n, "name"); return " "; });
    var ag = String(age == null ? "" : age).trim(), realAge = "";
    if (/^\d+$/.test(ag)) {
      if (ag.length >= 4) add(ag, "age");
      else if (Number(ag) <= 120) realAge = ag;
    } else if (ag) {
      String(ag).toUpperCase().replace(/\d{4,}/g, function (n) { add(n, "age"); return " "; });
      var a2 = /^\s*(\d{1,3})\b/.exec(ag); if (a2 && Number(a2[1]) <= 120) realAge = a2[1];
    }
    var id = String(mid == null ? "" : mid).trim();                     // 13.99: the machine's Patient ID box (already checked by realId_)
    if (/^\d{4,}$/.test(id)) add(id, "id", idLabel_(id));
    return { name: nm.replace(/[^A-Z' .]+/g, " ").replace(/\s+/g, " ").trim(), age: realAge, nums: nums };
  }
  /* 13.99: IPD numbers here are the year + five digits (2674537); technicians type the five digits. OPD numbers have six. */
  function idLabel_(n) { n = String(n).replace(/^0+/, ""); return n.length === 5 || /^2\d{6}$/.test(n) ? "IPD" : n.length === 6 ? "OPD" : ""; }
  function short_(n) { n = String(n); return /^2\d{6}$/.test(n) ? n.slice(2) : ""; }
  /* 13.99: which Patient IDs the machine filled itself. With nothing typed it gives the next patient the previous
     patient's ID + 1, so in time order an ID one above an ID seen in the last 7 days (another patient) is a running
     number; a repeat ECG of the same patient keeps the ID and its verdict. Returns { "recorded|id|name": true } of the
     IDs that are real (typed by a person). rows: [recorded, machine id, name]. */
  function realIds_(rows) {
    var list = [];
    rows.forEach(function (r) {
      var id = String(r[1] == null ? "" : r[1]).trim().replace(/^0+/, "");
      if (!/^\d{4,}$/.test(id)) return;
      var key = recNorm_(r[0]); if (!key) return;
      list.push({ key: key, ms: Date.parse(key.replace(" ", "T") + "Z"), id: id, t: tokens_(r[2]), k: ecgKey_(r[0], r[1], r[2]) });
    });
    list.sort(function (a, b) { return a.ms - b.ms; });
    var last = {}, real = {};
    list.forEach(function (x) {
      var auto = false, same = last[x.id];
      if (same && x.ms - same.ms < 7 * DAY && (!x.t.length || !same.t.length || nameMatch_(x.t, same.t) || nameMatch_(same.t, x.t))) auto = same.auto;
      else { var prev = last[String(Number(x.id) - 1)]; auto = !!(prev && x.ms - prev.ms < 7 * DAY); }
      x.auto = auto; last[x.id] = x;
      if (!auto) real[x.k] = true;
    });
    return real;
  }
  function idCols_(sh) {
    return sh.getLastRow() < 2 ? [] : sh.getRange(2, C.Recorded + 1, sh.getLastRow() - 1, 3).getValues();   // Recorded, Machine ID, Name
  }
  function numsText_(nums) { return (nums || []).map(function (x) { return (x.label ? x.label + " " : "") + x.n; }).join(" "); }
  function numsOf_(text) { var out = []; String(text || "").replace(/\d{4,}/g, function (n) { n = n.replace(/^0+/, ""); out.push(n); if (short_(n)) out.push(short_(n)); }); return out; }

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
    var top = sh.getRange(1, 1, 1, HEAD.length).getValues()[0];          // 13.92: a tab made before a column was added
    for (var i = 0; i < HEAD.length; i++) if (!String(top[i] || "")) sh.getRange(1, i + 1).setValue(HEAD[i]);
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

  /* 13.89: one ECG = one recording time, one patient ID and name. The machine stamps each PDF with the time it was
     exported, so the same ECG sent twice has a different SHA-1; the time and ID it was recorded with do not change. */
  function sheetTz_() { try { return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || Session.getScriptTimeZone(); } catch (e) { return Session.getScriptTimeZone(); } }
  function recNorm_(v) {
    if (v instanceof Date) v = Utilities.formatDate(v, sheetTz_(), "yyyy-MM-dd HH:mm:ss");   // Sheets turned the typed time into a date
    var m = /(\d{4})\D(\d{1,2})\D(\d{1,2})\D+(\d{1,2})\D(\d{1,2})\D(\d{1,2})/.exec(String(v == null ? "" : v));
    if (!m) return "";
    return [m[1], pad2_(+m[2]), pad2_(+m[3])].join("-") + " " + [pad2_(+m[4]), pad2_(+m[5]), pad2_(+m[6])].join(":");
  }
  function ecgKey_(recorded, mid, name) {
    var r = recNorm_(recorded), up = function (x) { return String(x == null ? "" : x).trim().toUpperCase().replace(/\s+/g, " "); };
    return r ? r + "|" + up(mid) + "|" + up(name) : "";
  }
  function keyMap_(sh) {
    var m = {};
    if (sh.getLastRow() < 2) return m;
    var v = sh.getRange(2, C.Recorded + 1, sh.getLastRow() - 1, 3).getValues();          // Recorded, Machine ID, Name
    for (var i = 0; i < v.length; i++) { var k = ecgKey_(v[i][0], v[i][1], v[i][2]); if (k && !m[k]) m[k] = i + 2; }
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
  var SIM = {}, SIMN = 0;
  function sim_(a, b) {   // 1 - edit distance / longer length; 14.28: 0 when the lengths alone keep it under 0.5 (nothing asks for less), and remembered, as the same names come again and again
    if (a === b) return 1;
    var n = a.length, m = b.length;
    if (!n || !m || Math.min(n, m) < 0.5 * Math.max(n, m)) return 0;
    var k = a + "|" + b, v = SIM[k]; if (v !== undefined) return v;
    if (SIMN++ > 150000) { SIM = {}; SIMN = 0; }
    return (SIM[k] = simOf_(a, b, n, m));
  }
  function simOf_(a, b, n, m) {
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
  /* 13.95: the case list is big (about 2,000 cases with name tokens), more than the 100 KB one cache value may hold, so the old
     single put failed silently and every ECG list re-read the whole CAG and PTCA sheets (many seconds). It is now kept in
     chunks under one index key, for 5 minutes; the match run reads it fresh. */
  var CASE_CHUNK = 80000;
  function casesCached_() {
    var cache = CacheService.getScriptCache(), n = Number(cache.get("ecg_cases") || 0);
    if (!n) return null;
    var s = "";
    for (var i = 0; i < n; i++) { var part = cache.get("ecg_cases." + i); if (part == null) return null; s += part; }
    try { return JSON.parse(s); } catch (e) { return null; }
  }
  function casesKeep_(list) {
    try {
      var cache = CacheService.getScriptCache(), s = JSON.stringify(list), n = Math.ceil(s.length / CASE_CHUNK);
      for (var i = 0; i < n; i++) cache.put("ecg_cases." + i, s.substr(i * CASE_CHUNK, CASE_CHUNK), 300);
      cache.put("ecg_cases", String(n), 300);
    } catch (e) { /* not kept: the next call reads the sheets again */ }
  }
  function cases_(fresh) {
    if (!fresh) { var hit = casesCached_(); if (hit) return hit; }
    var list = [];
    listCases().forEach(function (c) {
      var proc = fixTypo_(day_(c.date));
      list.push({ id: c.id, t: tokens_(c.name), name: c.name, dx: c.dx, fdx: c.finalDx || "", vd: c.vessel || "", plan: c.plan || "", type: c.ptype, cag: c.cagNo, ptca: c.ptcaNo, ipd: c.ipd, opd: c.opd, proc: proc, dxd: dxDay_(c.dx),
                  nums: numsOf_(c.ipd).concat(numsOf_(c.opd)) });
    });
    casesKeep_(list);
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
  /* 13.92: an IPD / OPD number typed on the ECG finds its case directly. The ECG must still fall near the case
     (30 days before the procedure or diagnosis date to 14 days after), and if the ECG carries a name it must not be a
     different person: a number with a clearly different name goes to "ambiguous" for a person to decide. */
  function byNumber_(nums, name, recordedMs, cases) {
    if (!nums || !nums.length || !recordedMs) return null;
    var want = {}; nums.forEach(function (x) { var n = String(x.n || x); want[n] = 1; if (short_(n)) want[short_(n)] = 1; });
    var hits = cases.filter(function (c) {
      if (!(c.nums || []).some(function (n) { return want[n]; })) return false;
      var ref = c.dxd || c.proc; if (!ref) return false;
      var lo = Math.min(c.dxd || ref, c.proc || ref) - 30 * DAY, hi = Math.max(c.dxd || ref, c.proc || ref) + 14 * DAY;   // 13.99: 14 days on (was 3): the daily ECGs of the admission
      return recordedMs >= lo && recordedMs < hi + DAY;
    });
    if (!hits.length) return null;
    var cand = hits.map(function (c) { return c.id; }).join(" | ");
    var et = tokens_(name);
    var nameOk = function (c) { return nameMatch_(et, c.t) || et.some(function (t) { return c.t.some(function (u) { return sim_(t, u) >= 0.6; }); }); };
    var named = !et.length || hits.some(nameOk);
    if (!named) return { status: "ambiguous", caseId: "", cand: cand, why: "number fits but the name differs" };
    if (et.length) {                                                   // 13.99: one IPD typed twice in the registry: keep the case whose name fits best
      var close = hits.filter(function (c) { return nameMatch_(et, c.t); });
      hits = close.length ? close : hits.filter(nameOk);
    }
    var distinct = {}; hits.forEach(function (c) { distinct[c.t.slice().sort().join(" ")] = 1; });
    if (Object.keys(distinct).length > 1) return { status: "ambiguous", caseId: "", cand: cand, why: "number fits several patients" };
    hits.sort(function (a, b) { return Math.abs((a.proc || a.dxd) - recordedMs) - Math.abs((b.proc || b.dxd) - recordedMs); });   // the nearest admission
    return { status: "matched", caseId: hits[0].id, cand: cand, by: "number" };
  }
  /* the verdict for one ECG: status, case id, candidate list */
  function verdict_(name, recorded, cases, nums, seen) {
    var bn = byNumber_(nums, name, day_(recorded), cases);
    if (bn) return bn;
    var hits = match_(name, day_(recorded), cases);
    if (!hits.length) return sameStay_(name, recorded, cases, seen) || { status: "waiting", caseId: "", cand: "" };
    var distinct = {};
    hits.forEach(function (c) { distinct[c.t.slice().sort().join(" ")] = 1; });
    var cand = hits.map(function (c) { return c.id; }).join(" | ");
    if (Object.keys(distinct).length > 1) return { status: "ambiguous", caseId: "", cand: cand };
    hits.sort(function (a, b) { return (b.proc || 0) - (a.proc || 0); });   // one patient, several rows: the latest
    return { status: "matched", caseId: hits[0].id, cand: cand };
  }

  /* 13.99: a later ECG of the same admission. seen = the ECGs already matched or linked: [{ t: name tokens, ms, caseId }].
     An ECG whose name fits a matched ECG of a case recorded 0-14 days earlier, and fits that case's name, joins that
     case; two different cases → ambiguous. */
  function matchedSeen_(rs) {
    var out = [];
    rs.forEach(function (r) {
      var s = String(r[C.Status]), cid = String(r[C["Case id"]] || "");
      if ((s === "matched" || s === "linked") && cid) out.push({ t: tokens_(typed_(r[C.Name], "").name), ms: recMs_(r[C.Recorded]), caseId: cid });
    });
    return out;
  }
  function recMs_(v) { var k = recNorm_(v); return k ? Date.parse(k.replace(" ", "T") + "Z") : 0; }
  function sameStay_(name, recorded, cases, seen) {
    var et = tokens_(name), ms = recMs_(recorded);
    if (!seen || !seen.length || !et.length || !ms) return null;
    var byId = null;
    var ids = {};
    seen.forEach(function (x) {
      if (ms - x.ms <= 0 || ms - x.ms > 14 * DAY || !x.t.length) return;
      if (!(nameMatch_(et, x.t) || nameMatch_(x.t, et))) return;
      if (!byId) { byId = {}; cases.forEach(function (c) { byId[c.id] = c; }); }
      var c = byId[x.caseId]; if (!c || !nameMatch_(et, c.t)) return;
      ids[x.caseId] = 1;
    });
    var list = Object.keys(ids);
    if (!list.length) return null;
    var distinct = {}; list.forEach(function (id) { distinct[byId[id].t.slice().sort().join(" ")] = 1; });
    if (Object.keys(distinct).length > 1) return { status: "ambiguous", caseId: "", cand: list.join(" | "), why: "later ECG: fits several admissions" };
    return { status: "matched", caseId: list[list.length - 1], cand: list.join(" | "), why: "later ECG of the same admission" };
  }

  /* ---------- 13.84: the link on the case's row, the waveform, the case's ECGs ---------- */
  var VIEW_COL = "ECG view";
  function viewUrl_() { return props_().getProperty("ECG_VIEW_URL") || "https://ltmghcathreportsv13.netlify.app/ecg.html"; }
  function caseLink_(caseId) { return viewUrl_() + "?case=" + encodeURIComponent(caseId); }
  /* write the link on the case's own row (tab "CAG 2026", row 12 for id "CAG 2026!12"); never throws */
  function markCase_(caseId) {
    try {
      var m = /^(.+)!(\d+)$/.exec(String(caseId || ""));
      if (!m) return;
      var tab = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(m[1]), row = Number(m[2]);
      if (!tab || row < 2 || row > tab.getLastRow() || !/^(CAG|PTCA) \d{4}$/.test(m[1])) return;
      var head = tab.getLastColumn() ? tab.getRange(1, 1, 1, tab.getLastColumn()).getValues()[0].map(String) : [];
      var col = head.indexOf(VIEW_COL) + 1;
      if (!col) { col = head.length + 1; ensureCols(tab, col); tab.getRange(1, col).setValue(VIEW_COL); }
      var want = caseLink_(caseId);
      if (String(tab.getRange(row, col).getValue()) !== want) tab.getRange(row, col).setValue(want);
    } catch (err) { /* a link that cannot be written must never cost an ECG its place */ }
  }
  /* take the link off a case that no longer has an ECG (after an unlink or a re-link) */
  function unmarkIfEmpty_(caseId) {
    try {
      var id = String(caseId || "");
      if (!id || forCase_({ caseId: id }).rows.length) return;
      var m = /^(.+)!(\d+)$/.exec(id);
      var tab = m && SpreadsheetApp.getActiveSpreadsheet().getSheetByName(m[1]), row = m ? Number(m[2]) : 0;
      if (!tab || row < 2 || row > tab.getLastRow() || !tab.getLastColumn()) return;
      var col = tab.getRange(1, 1, 1, tab.getLastColumn()).getValues()[0].map(String).indexOf(VIEW_COL) + 1;
      if (col && String(tab.getRange(row, col).getValue()) === caseLink_(id)) tab.getRange(row, col).setValue("");
    } catch (err) { /* leave it */ }
  }
  function waveRow_(sh, row) {
    var r = sh.getRange(row, 1, 1, HEAD.length).getValues()[0];
    var m = /\/d\/([\w-]+)/.exec(String(r[C.Waveform] || ""));
    if (!m) throw new Error("this ECG has no stored waveform");
    var d = JSON.parse(DriveApp.getFileById(m[1]).getBlob().getDataAsString());
    var w = d.waveform || {};
    return { ecg: Object.assign(rowObj_(r, row), { machineId: d.machine_id || "", measurements: d.measurements || {}, reading: d.machine_reading || [] }),
             fs: w.fs || 500, units: w.units || "uV", gain: w.gain_pt_per_mV || 0, limbSeconds: w.limb_leads_seconds || [0, 5],
             chestSeconds: w.chest_leads_seconds || [5, 10], leads: w.leads || {} };
  }
  function waveOf_(req) {
    var sh = sheet_(), row = knownMap_(sh)[String(req.sha1 || "").toLowerCase()];
    if (!row) throw new Error("no such ECG");
    return waveRow_(sh, row);
  }
  /* several at once: one round trip instead of eight; stops early when the script's time is running out */
  function waves_(req) {
    var shas = (req.sha1s || []).map(function (x) { return String(x).toLowerCase(); }).slice(0, 8);
    var sh = sheet_(), map = knownMap_(sh), out = [], missing = [], t0 = Date.now();
    for (var i = 0; i < shas.length; i++) {
      if (Date.now() - t0 > 240000) { missing = missing.concat(shas.slice(i)); break; }
      try { var w = waveRow_(sh, map[shas[i]]); w.sha1 = shas[i]; out.push(w); } catch (err) { missing.push(shas[i]); }
    }
    return { waves: out, missing: missing };
  }
  function pdf_(req) {
    var sh = sheet_(), row = knownMap_(sh)[String(req.sha1 || "").toLowerCase()];
    if (!row) throw new Error("no such ECG");
    var m = /\/d\/([\w-]+)/.exec(String(sh.getRange(row, C.PDF + 1).getValue() || ""));
    if (!m) throw new Error("the PDF is no longer kept");
    var b = DriveApp.getFileById(m[1]).getBlob();
    return { name: String(sh.getRange(row, C.File + 1).getValue() || "ecg.pdf"), pdfB64: Utilities.base64Encode(b.getBytes()) };
  }
  /* PDFs older than ECG_PDF_DAYS go to the Drive bin; the waveform stays */
  function pdfDays_() { var v = props_().getProperty("ECG_PDF_DAYS"); return v === null || v === "" ? 90 : Math.max(0, Number(v) || 0); }
  function trimPdfs_(sh, rs) {
    var days = pdfDays_(), n = 0;
    if (!days) return 0;
    var cutoff = Date.now() - days * DAY;
    for (var i = 0; i < rs.length && n < 40; i++) {
      if (!rs[i][C.PDF] || String(rs[i][C.Status]) === "deleted") continue;
      var d = day_(rs[i][C.Recorded]);
      if (!d || d >= cutoff) continue;
      binFile_(rs[i][C.PDF]);
      sh.getRange(i + 2, C.PDF + 1).setValue("");
      var note = String(rs[i][C.Note] || "");
      sh.getRange(i + 2, C.Note + 1).setValue((note ? note + "; " : "") + "PDF binned after " + days + " days");
      n++;
    }
    return n;
  }
  function forCase_(req) {
    var id = String(req.caseId || ""), rs = rows_(sheet_()), out = [], some = Array.isArray(req.sha1s) ? req.sha1s.map(String) : null;   // 14.21: or these ECGs
    for (var i = 0; i < rs.length; i++) {
      var s = String(rs[i][C.Status]);
      if (some) { if (s !== "deleted" && some.indexOf(String(rs[i][C.SHA1])) >= 0) out.push(rowObj_(rs[i], i + 2)); }
      else if (String(rs[i][C["Case id"]]) === id && (s === "matched" || s === "linked")) out.push(rowObj_(rs[i], i + 2));
    }
    out.sort(function (a, b) { return String(a.recorded) < String(b.recorded) ? -1 : 1; });
    return { rows: out };
  }

  /* 14.21, for Patient.gs: whose ECG this is, and the ECGs of one patient. A case id is a row number and rows move, so
     the name on the ECG must still fit the case; not where a person made the link. An ECG not matched yet is offered to a case
     that is not saved yet by the same rules as the matching itself. */
  function sameName(a, b) { var x = tokens_(typed_(a, "").name), y = tokens_(b); return !x.length || x.some(function (t) { return y.some(function (u) { return sim_(t, u) >= 0.6; }); }); }
  /* 14.28: what a person decided, kept with the ECG (column Candidates, which a linked ECG has no other use for) in the case's own
     words, because rows move and numbers get corrected: { t, no, name, day } the case; { not: [{ no, name }] } cases it is not of */
  function key_(v) { var m = /^by hand (\{.*\})$/.exec(String(v || "")); if (!m) return null; try { return JSON.parse(m[1]); } catch (e) { return null; } }
  function keyText_(k) { return "by hand " + JSON.stringify(k); }
  function flat_(v) { return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  function noOf_(c) { return c.type === "PTCA" ? c.ptca || "" : c.cag || ""; }
  function keyFor_(c) { return { t: c.type, no: noOf_(c), name: c.name, day: c.proc || 0 }; }
  function sameTok_(a, b) { return a.length > 0 && b.length > 0 && nameMatch_(a, b) && nameMatch_(b, a); }
  /* the case a key means today: number and name, else the same name on the same day (the number was corrected), else the same number and day (the name was) */
  function byKey_(k, cases) {
    var t = tokens_(k.name), no = flat_(k.no), L = cases.filter(function (c) { return c.type === k.t; });
    var some = function (c) { return t.some(function (x) { return c.t.some(function (y) { return sim_(x, y) >= 0.75; }); }); }, near = function (c) { return k.day && c.proc && Math.abs(c.proc - k.day) <= 3 * DAY; };
    return L.filter(function (c) { return no && flat_(noOf_(c)) === no && some(c); })[0] || L.filter(function (c) { return near(c) && sameTok_(t, c.t); })[0] || L.filter(function (c) { return no && flat_(noOf_(c)) === no && near(c); })[0] || null;
  }
  function not_(k, c) { return !!k && !!k.not && k.not.some(function (x) { return sameTok_(tokens_(x.name), c.t); }); }      // an ECG is a patient's, not a report's: taken off the CAG, it does not go to the PTCA
  /* does a match made earlier still hold? An ECG with no name on it holds on its number alone */
  function fits_(rawName, nums, c) {
    if (!sameName(rawName, c.name) || against_(nums, c)) return false;
    if (tokens_(typed_(rawName, "").name).length) return true;
    var a = {}; nums.forEach(function (n) { n = String(n.n || n); a[n] = 1; if (short_(n)) a[short_(n)] = 1; }); return (c.nums || []).some(function (n) { return a[n] || a[short_(n)]; });
  }
  /* 14.28: every ECG's verdict worked out again from the registry as it is now, so a corrected name, date or IPD number moves the ECG.
     Nothing is written here. What was matched stays where it is as long as it still fits; a person's choice always stays. */
  function live_(rs, cases, tys) {
    var byId = {}, seen = [], out = [], now = Date.now(), hold = holdDays_() * DAY; cases.forEach(function (c) { byId[c.id] = c; });
    rs.map(function (r, i) { return { i: i, ms: recMs_(r[C.Recorded]) }; }).sort(function (a, b) { return a.ms - b.ms; }).forEach(function (o) {
      var r = rs[o.i], s = String(r[C.Status]), id = String(r[C["Case id"]] || ""), cand = String(r[C.Candidates] || ""), k = key_(cand), x = out[o.i] = { s: s, c: id, cand: cand, k: k };
      if (!/^(matched|linked|waiting|ambiguous|expired)$/.test(s)) return;
      var ty = tys ? tys[o.i] : { name: typed_(r[C.Name], "").name, nums: numsOf_(r[C["IPD/OPD on ECG"]]) }, et = tokens_(ty.name), rec = day_(r[C.Recorded]), old = byId[id];
      if (s === "linked") {
        if (k && k.name) { var c1 = byKey_(k, cases); x.c = c1 ? c1.id : ""; } else if (old) { x.k = keyFor_(old); x.cand = keyText_(x.k); }      // linked before 14.28: remembered from now on
      } else {
        var L = k ? cases.filter(function (c) { return !not_(k, c); }) : cases, v = s === "expired" ? byNumber_(ty.nums, ty.name, rec, L) || sameStay_(ty.name, r[C.Recorded], L, seen) : verdict_(ty.name, r[C.Recorded], L, ty.nums, seen);
        if (s === "expired" && !(v && v.status === "matched")) v = null;
        if (s === "matched" && old && !not_(k, old) && fits_(r[C.Name], ty.nums, old)) v = { status: "matched", caseId: id, cand: cand };
        if (v) { if (v.status === "waiting" && s !== "matched" && rec && now - rec > hold) v.status = "expired"; x.s = v.status; x.c = v.caseId || ""; x.why = v.why || ""; if (!k) x.cand = v.cand || ""; }
      }
      if (x.c && (x.s === "matched" || x.s === "linked")) seen.push({ t: et, ms: o.ms, caseId: x.c });
    });
    return out;
  }
  /* the ECG's IPD number and the case's are both known and clearly two numbers, not one misread (a patient can have several OPD numbers) */
  function against_(nums, c) {
    var a = nums.map(function (n) { return String(n.n || n); }), b = (c.nums || []).map(String); a = a.concat(a.map(short_)); b = b.concat(b.map(short_));
    var pairs = 0, near = false; a.forEach(function (x) { b.forEach(function (y) { if (x.length !== 5 || y.length !== 5) return; pairs++; var n = 0; for (var i = 0; i < x.length; i++) if (x.charAt(i) !== y.charAt(i)) n++; if (n <= 2) near = true; }); });
    return pairs > 0 && !near;
  }

  /* 14.24: what these two look up in, kept ready by Patient.gs */
  function index() {
    var rs = rows_(sheet_()), L = live_(rs, cases_(true));
    return rs.map(function (r, i) { var x = L[i], o = { s: x.s, c: x.c, sha: String(r[C.SHA1]), rec: rowObj_(r, 0).recorded, n: String(r[C.Name]), nums: String(r[C["IPD/OPD on ECG"]] || "") }; if (x.k) o.k = x.k; if (r[C.Age]) o.a = String(r[C.Age]); return o; })
      .filter(function (x) { return /^(matched|linked|waiting|ambiguous|expired)$/.test(x.s); });
  }
  function owner(sha, X) {
    var x = X.filter(function (r) { return r.sha === sha; })[0];
    return x && x.c && (x.s === "matched" || x.s === "linked") ? { caseId: x.c, name: x.n, hand: x.s === "linked" } : null;
  }
  /* a case of Films.gs's list, or one as typed, in this file's words */
  function mine_(me) { var c = { id: me.id || "me", type: me.type, cag: me.type === "PTCA" ? "" : me.no || "", ptca: me.type === "PTCA" ? me.no || "" : "", name: me.name, t: tokens_(me.name), proc: me.day || 0, dxd: 0, nums: numsOf_(me.ipd) }; return c; }
  function ofPerson(cases, me, X) {
    var byId = {}, mine = null; cases.forEach(function (c) { byId[c.id] = c; });
    if (me && me.day) mine = mine_(me);
    return X.filter(function (x) {
      var c = byId[x.c];
      if (x.s === "linked") return !!c || (!!mine && !!x.k && !!byKey_(x.k, [mine]));
      if (mine && not_(x.k, mine)) return false;
      if (x.s === "matched") return !!c && sameName(x.n, c.name) && !(mine && c.id === me.id && !fits_(x.n, numsOf_(x.nums), mine));
      if (!mine || !mine.t.length) return false;
      var v = verdict_(typed_(x.n, "").name, x.rec, [mine], numsOf_(x.nums)); return !!v && v.status === "matched";
    }).map(function (x) { return { sha1: x.sha, recorded: x.rec }; }).sort(function (a, b) { return a.recorded < b.recorded ? -1 : 1; }).slice(-20);
  }
  /* 14.28: how well an ECG and a case fit, for the closest matches; a person decides */
  function near(x, me) {
    var c = me.t ? me : mine_(me), ty = typed_(x.n, ""), et = tokens_(ty.name), rec = day_(x.rec), s = 0, why = [], w = {};
    numsOf_(x.nums).forEach(function (n) { var t = String(n.n || n); w[t] = 1; if (short_(t)) w[short_(t)] = 1; });
    if (c.nums.some(function (n) { return w[n]; })) { s += 4; why.push("same IPD/OPD number"); }
    var q = 0; et.forEach(function (a) { c.t.forEach(function (b) { q = Math.max(q, sim_(a, b)); }); });
    if (sameTok_(et, c.t)) { s += 4; why.push("same name"); } else if (nameMatch_(et, c.t) || nameMatch_(c.t, et)) { s += 3; why.push("part of the name"); } else if (q >= 0.7) { s += 1.5; why.push("name partly alike"); } else s -= 2;
    if (rec && c.proc) { var d = Math.round((rec - c.proc) / DAY); if (d >= -7 && d <= 1) s += 2; else if (d >= -30 && d <= 14) s += 1; else s -= 2; why.push(d === 0 ? "same day" : Math.abs(d) + (Math.abs(d) === 1 ? " day " : " days ") + (d < 0 ? "before" : "after")); }
    var g = parseInt(x.a, 10) - parseInt(me.age, 10); if (g === g) { g = Math.abs(g); s += g <= 2 ? 1 : g <= 5 ? 0.5 : g > 12 ? -1.5 : 0; }
    return { s: s, why: why };
  }
  /* what a person chose on a report, the ECG page or the films page. q: the case, saved or as typed */
  function pick(req, me) {
    var sh = sheet_(), row = knownMap_(sh)[String(req.ecg || "").toLowerCase()]; if (!row) throw new Error("no such ECG");
    var rg = sh.getRange(row, C.Status + 1, 1, 3), v = rg.getValues()[0], k = key_(v[2]) || {}, no = k.not || [];
    if (req.undo) v = ["waiting", "", ""];
    else {
      var me2 = { no: me.no || "", name: me.name }, rest = no.filter(function (x) { return !(flat_(x.no) === flat_(me2.no) && x.name === me2.name); });
      if (req.not) v = ["waiting", "", keyText_({ not: rest.concat([me2]).slice(-10) })];
      else v = ["linked", /^(CAG|PTCA) \d{4}!\d+$/.test(me.id || "") ? me.id : "", keyText_(Object.assign({ t: me.type, no: me.no || "", name: me.name, day: me.day || 0, by: req.by }, rest.length ? { not: rest } : {}))];
    }
    var was = String(rg.getValues()[0][1] || ""); rg.setValues([v]); if (was && was !== v[1]) unmarkIfEmpty_(was); if (v[1]) markCase_(v[1]);
  }

  /* ---------- actions ---------- */
  function known_() {
    var m = knownMap_(sheet_());
    return { shas: Object.keys(m) };
  }
  function upload_(req) {
    var sha = String(req.sha1 || "").toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("bad sha1");
    var lock = LockService.getScriptLock();             // 13.87: the PC and the page can send the same ECG at once
    if (!lock.tryLock(60000)) throw new Error("the registry is busy; try again");
    try { return uploadLocked_(req, sha); } finally { lock.releaseLock(); }
  }
  function uploadLocked_(req, sha) {
    var sh = sheet_(), have = knownMap_(sh);
    if (have[sha]) return { duplicate: true };
    var d = req.decoded || {}, meas = d.measurements || {};
    var k = ecgKey_(d.recorded, d.machine_id, d.name), same = k ? keyMap_(sh)[k] : 0;
    if (same) return { duplicate: true, sameAs: same };       // 13.89: the same ECG sent again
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
    var cols = idCols_(sh);                                            // 13.99: is the machine's Patient ID typed or the machine's own running number?
    var real = realIds_(cols.concat([[rec, d.machine_id || "", d.name || ""]]));
    var ty = typed_(d.name, d.age, real[ecgKey_(rec, d.machine_id, d.name)] ? d.machine_id : "");   // 13.92
    var v = verdict_(ty.name, rec, cases, ty.nums, matchedSeen_(rows_(sh)));
    var st = req.st && typeof req.st === "object" ? ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"].map(function (l) {
      var x = req.st[l]; return x == null ? "" : Math.round(Number(x) * 1000) / 1000; }).join(" ") : "";
    var row = [sha, stem + ".pdf", rec, d.machine_id || "", d.name || "", ty.age, meas.hr_bpm || "", meas.pr_ms || "", meas.qrs_ms || "",
               meas.qt_ms || "", meas.qtc_ms || "", [meas.p_axis, meas.qrs_axis, meas.t_axis].join("/"),
               (d.machine_reading || []).join(" ; ").slice(0, 400), st, pdfLink, dataLink, v.status, v.caseId, v.cand,
               (d.problems && d.problems.length) ? "decode: " + d.problems.join("; ").slice(0, 200) : (v.why || ""), new Date(), numsText_(ty.nums)];
    sh.appendRow(row);
    if (v.caseId) markCase_(v.caseId);
    return { duplicate: false, status: v.status, caseId: v.caseId };
  }
  function rowObj_(r, rowNo) {
    return { row: rowNo, sha1: r[C.SHA1], file: r[C.File], recorded: r[C.Recorded] instanceof Date ? Utilities.formatDate(r[C.Recorded], Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm:ss") : String(r[C.Recorded] || ""),   // Sheets turns the typed time into a Date
             name: r[C.Name], age: r[C.Age], hr: r[C.HR], machine: String(r[C["Machine reading"]] || ""),
             st: String(r[C["ST mV (I II III aVR aVL aVF V1-V6)"]] || ""), pdf: r[C.PDF], wave: r[C.Waveform],
             status: r[C.Status], caseId: r[C["Case id"]], cand: r[C.Candidates], note: r[C.Note],
             nums: String(r[C["IPD/OPD on ECG"]] || "") };
  }
  /* 13.99: the case's diagnosis comes with it (clinical diagnosis, CAG finding / final diagnosis, plan), to check the match at a glance */
  function caseInfo_(map, id) { var c = map[id]; return c ? { id: id, name: c.name, ipd: c.ipd || "", opd: c.opd || "", cag: c.cag || "", ptca: c.ptca || "", type: c.type,
    dx: String(c.dx || "").slice(0, 160), fdx: String(c.fdx || "").slice(0, 160), vd: String(c.vd || "").slice(0, 120), plan: String(c.plan || "").slice(0, 120) } : null; }
  /* search: name words (partial is fine), day range, IPD / OPD / CAG / PTCA number (an ECG has no number of its own,
     so this finds the ECGs of the cases that carry it), status; newest first, paged */
  function list_(req) {
    var want = String(req.status || ""), lim = Math.min(Number(req.limit) || 100, 500), off = Math.max(Number(req.offset) || 0, 0);
    var words = String(req.q || "").toUpperCase().split(/[^A-Z0-9]+/).filter(function (w) { return w.length >= 2; });
    var from = req.from ? day_(req.from) : 0, to = req.to ? day_(req.to) : 0;
    var num = String(req.ipd || "").trim().toUpperCase();
    var sh = sheet_(), rs = rows_(sh), out = [], total = 0, map = null, ids = null;
    var all = null, getAll = function () { return all || (all = cases_()); };   // read the case list once, and only if this page needs it
    if (num) {
      ids = {};
      getAll().forEach(function (c) {
        if ([c.ipd, c.opd, c.cag, c.ptca].some(function (v) { return String(v || "").toUpperCase().indexOf(num) >= 0; })) ids[c.id] = 1;
      });
    }
    for (var i = rs.length - 1; i >= 0; i--) {
      var st = String(rs[i][C.Status]);
      if (want === "unmatched") { if (st !== "waiting" && st !== "ambiguous" && st !== "expired") continue; }
      else if (want === "matched") { if (st !== "matched" && st !== "linked") continue; }
      else if (want) { if (st !== want) continue; }
      else if (st === "deleted") continue;
      if (words.length) {
        var nm = String(rs[i][C.Name] || "").toUpperCase();
        if (!words.every(function (w) { return nm.indexOf(w) >= 0; })) continue;
      }
      if (from || to) {
        var d = day_(rs[i][C.Recorded]);
        if (!d || (from && d < from) || (to && d > to)) continue;
      }
      if (ids && !ids[String(rs[i][C["Case id"]])] && String(rs[i][C["IPD/OPD on ECG"]] || "").toUpperCase().indexOf(num) < 0) continue;   // 13.92
      total++;
      if (total <= off || out.length >= lim) continue;
      var o = rowObj_(rs[i], i + 2);
      if ((o.caseId || o.cand) && !map) { map = {}; getAll().forEach(function (c) { map[c.id] = c; }); }
      if (map && o.caseId) o.case = caseInfo_(map, o.caseId);
      if (map && o.status === "ambiguous" && o.cand) o.cands = String(o.cand).split(" | ").map(function (id) { return caseInfo_(map, id) || { id: id }; });   // 13.99
      out.push(o);
    }
    return { rows: out, total: total, more: total > off + out.length };
  }
  /* ---------- 13.85: deleting (only on purpose; files go to the Drive bin, the row stays so a re-sent ECG is not stored again) ---------- */
  function binFile_(link) {
    var m = /\/d\/([\w-]+)/.exec(String(link || ""));
    if (!m) return;
    try { DriveApp.getFileById(m[1]).setTrashed(true); } catch (err) { /* already gone */ }
  }
  function deleteRow_(sh, rowNo, r) {
    var old = String(r[C["Case id"]] || "");
    binFile_(r[C.PDF]); binFile_(r[C.Waveform]);
    sh.getRange(rowNo, C.PDF + 1, 1, 2).setValues([["", ""]]);
    sh.getRange(rowNo, C.Status + 1, 1, 2).setValues([["deleted", ""]]);
    sh.getRange(rowNo, C.Note + 1).setValue("deleted " + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm"));
    if (old) unmarkIfEmpty_(old);
  }
  /* 13.89: rows stored twice before the time-and-ID check: the later copy is deleted (files to the Drive bin, row kept) */
  function dedupe_(req) {
    var sh = sheet_(), rs = rows_(sh);
    var seen = {}, seenSha = {}, dup = [];
    for (var i = 0; i < rs.length; i++) {
      if (String(rs[i][C.Status]) === "deleted") continue;
      var k = ecgKey_(rs[i][C.Recorded], rs[i][C["Machine ID"]], rs[i][C.Name]), sha = String(rs[i][C.SHA1]);
      var first = (k && seen[k]) || seenSha[sha];
      if (first) dup.push([i, first]);
      else { if (k) seen[k] = i + 2; seenSha[sha] = i + 2; }
    }
    if (req.dry) return { count: dup.length };
    var n = 0;
    for (var j = 0; j < dup.length && n < 100; j++, n++) {
      var i2 = dup[j][0];
      var keepStatus = String(sh.getRange(dup[j][1], C.Status + 1).getValue());
      deleteRow_(sh, i2 + 2, rs[i2]);
      sh.getRange(i2 + 2, C.Note + 1).setValue("duplicate of row " + dup[j][1] + " (" + keepStatus + ")");
    }
    return { deleted: n, remaining: dup.length - n };
  }
  function delete_(req) {
    var shas = (req.sha1s || []).map(function (x) { return String(x).toLowerCase(); }).slice(0, 100);
    if (!shas.length) throw new Error("no ECGs chosen");
    var sh = sheet_(), map = knownMap_(sh), n = 0;
    shas.forEach(function (sha) {
      var row = map[sha];
      if (!row) return;
      var r = sh.getRange(row, 1, 1, HEAD.length).getValues()[0];
      if (String(r[C.Status]) === "deleted") return;
      deleteRow_(sh, row, r); n++;
    });
    return { deleted: n };
  }
  /* old ECGs: dry run first (counts), then the real thing, up to 100 per call (the caller repeats until remaining is 0) */
  function purge_(req) {
    var days = Number(req.days);
    if (!(days >= 30)) throw new Error("ECGs younger than 30 days are never purged");
    var onlyUn = req.onlyUnmatched !== false, cutoff = Date.now() - days * DAY;
    var sh = sheet_(), rs = rows_(sh), hit = [];
    for (var i = 0; i < rs.length; i++) {
      var st = String(rs[i][C.Status]);
      if (st === "deleted") continue;
      if (onlyUn && (st === "matched" || st === "linked")) continue;
      var d = day_(rs[i][C.Recorded]);
      if (d && d < cutoff) hit.push(i);
    }
    if (req.dry) return { count: hit.length, estMB: Math.round(hit.length * 0.8) };
    var n = 0;
    for (var k = 0; k < hit.length && n < 100; k++, n++) deleteRow_(sh, hit[k] + 2, rs[hit[k]]);
    return { deleted: n, remaining: hit.length - n };
  }
  function summary_() {
    var rs = rows_(sheet_()), n = { total: rs.length, matched: 0, ambiguous: 0, waiting: 0, expired: 0, linked: 0, deleted: 0 };
    rs.forEach(function (r) { var s = String(r[C.Status]); if (n[s] !== undefined) n[s]++; });
    n.stored = n.total - n.deleted;
    n.pcs = pcs_();
    return n;
  }
  /* 13.96: each ICU / ward PC's receiver reports its status here with every upload run, so the page shows the
     alerts without reading the PC's folder (no "Let site edit files?" prompt), on any computer or phone. */
  var PC_PREFIX = "ECG_PC:";
  function pcStatus_(req) {
    var pc = String(req.pc || "").replace(/[^A-Za-z0-9._ -]/g, "").slice(0, 40) || "PC";
    var st = req.status && typeof req.status === "object" ? req.status : {};
    var up = st.upload || {};
    var keep = {
      pc_time: String(st.pc_time || ""), ftp_last_login: String(st.ftp_last_login || ""), ftp_last_file: String(st.ftp_last_file || ""),
      waiting_in_incoming: Number(st.waiting_in_incoming) || 0, disk_free_gb: Number(st.disk_free_gb) || 0,
      upload: { state: String(up.state || ""), held: Number(up.held) || 0, held_list: (up.held_list || []).slice(0, 20).map(String),
                failing_since: String(up.failing_since || ""), last_error: String(up.last_error || "").slice(0, 200),
                last_ok: String(up.last_ok || ""), last_try: String(up.last_try || ""), waiting_in_outbox: Number(up.waiting_in_outbox) || 0 }
    };
    PropertiesService.getScriptProperties().setProperty(PC_PREFIX + pc, JSON.stringify({ at: new Date().toISOString(), s: keep }));
    return { saved: pc };
  }
  function pcs_() {
    var all = PropertiesService.getScriptProperties().getProperties(), out = [];
    Object.keys(all).forEach(function (k) {
      if (k.indexOf(PC_PREFIX) !== 0) return;
      try { var o = JSON.parse(all[k]); out.push({ pc: k.slice(PC_PREFIX.length), at: o.at, status: o.s }); } catch (e) {}
    });
    return out;
  }
  function rematch_() {
    var sh = sheet_(), rs = rows_(sh), cases = cases_(true), now = Date.now(), hold = holdDays_() * DAY, changed = 0, expired = 0;
    /* 13.99: the numbers column for every row at once (the machine's Patient ID is read now, also on rows from before) */
    var real = realIds_(rs.map(function (r) { return [r[C.Recorded], r[C["Machine ID"]], r[C.Name]]; }));
    var tys = rs.map(function (r) { return typed_(r[C.Name], r[C.Age], real[ecgKey_(r[C.Recorded], r[C["Machine ID"]], r[C.Name])] ? r[C["Machine ID"]] : ""); });
    var numCol = tys.map(function (ty) { return [numsText_(ty.nums)]; });
    if (numCol.length && numCol.some(function (x, i) { return x[0] !== String(rs[i][C["IPD/OPD on ECG"]] || ""); })) {
      sh.getRange(2, C["IPD/OPD on ECG"] + 1, numCol.length, 1).setValues(numCol);
      numCol.forEach(function (x, i) { rs[i][C["IPD/OPD on ECG"]] = x[0]; });
    }
    var L = live_(rs, cases, tys), marks = {}, off = {};                                        // 14.28: matched ECGs too, so they follow a corrected report
    for (var i = 0; i < rs.length; i++) {
      var ty = tys[i], x = L[i], s = String(rs[i][C.Status]), was = String(rs[i][C["Case id"]] || "");
      if (/^(waiting|ambiguous|expired)$/.test(s) && String(rs[i][C.Age]) !== ty.age && /^\d{4,}$/.test(String(rs[i][C.Age]))) sh.getRange(i + 2, C.Age + 1).setValue(ty.age);
      if (x.s === s && x.c === was && (x.cand === String(rs[i][C.Candidates] || "") || s === "matched")) continue;
      var rg = sh.getRange(i + 2, C.Status + 1, 1, 3), cur = rg.getValues()[0];
      if (String(cur[0]) !== s || String(cur[1] || "") !== was) continue;                         // a person chose meanwhile
      rg.setValues([[x.s, x.c, x.cand]]);
      if (x.why && !String(rs[i][C.Note] || "")) sh.getRange(i + 2, C.Note + 1).setValue(x.why);
      if (x.s === "expired" && s === "waiting") expired++; else if (x.s !== s || x.c !== was) changed++;
      if (was && was !== x.c) off[was] = 1; if (x.c && x.c !== was) marks[x.c] = 1;
    }
    Object.keys(marks).forEach(markCase_); Object.keys(off).forEach(unmarkIfEmpty_);
    var pdfs = 0;
    try { pdfs = trimPdfs_(sh, rs); } catch (err) { /* retried at the next call */ }
    return { changed: changed, expired: expired, pdfsBinned: pdfs };
  }
  function link_by_hand_(req) {
    var sh = sheet_(), row = knownMap_(sh)[String(req.sha1 || "")];
    if (!row) throw new Error("no such ECG");
    var cid = String(req.caseId || ""), oldCid = String(sh.getRange(row, C["Case id"] + 1).getValue() || "");
    var c = cid ? cases_(true).filter(function (x) { return x.id === cid; })[0] : null;
    if (cid) sh.getRange(row, C.Status + 1, 1, 3).setValues([["linked", cid, c ? keyText_(keyFor_(c)) : ""]]);      // 14.28: with the case's name and number, so it stays on it when rows move
    else {                                                            // a choice undone: matched by itself again; a match taken off: not this case again
      var auto = String(sh.getRange(row, C.Status + 1).getValue()) === "matched" && cases_(true).filter(function (x) { return x.id === oldCid; })[0];
      sh.getRange(row, C.Status + 1, 1, 3).setValues([["waiting", "", auto ? keyText_({ not: [{ no: noOf_(auto), name: auto.name }] }) : ""]]);
    }
    if (oldCid && oldCid !== cid) unmarkIfEmpty_(oldCid);
    if (cid) markCase_(cid);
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
      else if (action === "ecgWave") r = waveOf_(req);
      else if (action === "ecgForCase") r = forCase_(req);
      else if (action === "ecgWaves") r = waves_(req);
      else if (action === "ecgPdf") r = pdf_(req);
      else if (action === "ecgDelete") r = delete_(req);
      else if (action === "ecgDedupe") r = dedupe_(req);
      else if (action === "ecgPurge") r = purge_(req);
      else if (action === "ecgPcStatus") r = pcStatus_(req);
      else return out({ ok: false, error: "unknown ECG action " + action });
      if (/^ecg(Link|Delete|Rematch|Dedupe|Purge)$/.test(action) && typeof patientDrop_ === "function") patientDrop_("E");   // 14.24: a changed link must not linger on the reports
      return out(Object.assign({ ok: true }, r));
    } catch (err) {
      return out({ ok: false, error: String(err && err.message || err) });
    }
  }
  return { handle: handle, owner: owner, ofPerson: ofPerson, index: index, near: near, pick: pick, rematch: rematch_, sameName: sameName, _day: day_, _tokens: tokens_, _verdict: verdict_, _dxDay: dxDay_ };
})();

function ecgRoute_(e) { return !!(e && e.parameter && e.parameter.app === "ecg"); }
function ecgHandle_(e) { return ECG.handle(e); }
