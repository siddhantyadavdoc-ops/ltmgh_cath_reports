/* ============================================================
   14.37 - the old Word reports (site/old.html, site/oldreport.js), reached by ?app=old on the same web-app URL
   Reports typed in Word before the app, found on a hospital PC and matched there to the Cath lab's films.
   They live on a tab of their own, "Old reports": what the Word file says, not checked by anybody here. Nothing else
   reads that tab: not the case lists, not the matching, not billing, not the accuracy figures. It is read only
   when a film without a case of the registry is opened, and when the films page makes its list anew.
   The Word files are in the private Drive folder "Old cath reports", never shared by link: the page asks this script.
   A case that the registry already has (its film is linked there) is not written here a second time.

   Which film: "Film" holds the film's id; for films older than the films list, the folder name OLD_<cath no.>[A]_<year>
   (A: it has an AP number). Once such a film is listed, its number, kind and year, and its name, find the report.
   ============================================================ */
var OLD_TAB = "Old reports";
var OLD = (function () {
  var FOLDER = "Old cath reports", MAX_B64 = 4000000, MAX = 10;
  var KEYS = ["Key", "Film", "Type", "Cath No", "AP No", "Name", "Age", "Sex", "Date"];                       // the first columns: all that is read to find a film's report
  var DATA = ["IP No", "OP No", "Diagnosis", "Brief history", "Pulse", "BP", "Allen's test", "ECG", "LA", "Aorta", "LVIDd", "LVIDs", "IVSd", "PWd", "PASP", "LVEF", "Echo", "Hb", "TLC", "Platelets", "BUN", "Creatinine", "Na/K",
    "HIV", "HBsAg/HCV", "Catheter / access", "LMCA", "LAD", "LCx", "RCA", "Ramus", "Grafts", "Final diagnosis", "Plan", "Procedure", "Hardware", "Procedure notes", "Performed by", "Supervised by"];
  var TAIL = ["Film link", "Word file", "Word file's name", "Added", "Added by", "Changed by"], HEAD = KEYS.concat(DATA, TAIL), C = {}; HEAD.forEach(function (h, i) { C[h] = i; });
  function str_(v, n) { return String(v == null ? "" : v).replace(/\r/g, "").replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim().slice(0, n); }
  function safe_(v, n) { return str_(v, n).replace(/^[=+\-@]/, "'$&"); }                                      // text only: never a formula
  function plain_(v) { return String(v == null ? "" : v).replace(/^'(?=[=+\-@])/, ""); }
  function key_(v) { v = String(v || ""); if (!/^[0-9a-f]{40}$/.test(v)) throw new Error("bad report key"); return v; }
  function film_(v) { v = String(v || ""); if (v && !/^[0-9a-f]{20}$/.test(v) && !/^OLD_[A-Z0-9]{1,12}_\d{4}$/.test(v)) throw new Error("bad film"); return v; }
  function by_(req) { var b = str_(req.by, 60); if (b.length < 3) throw new Error("set your name in Settings first"); return b; }
  function tab_(make) {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(OLD_TAB); if (sh || !make) return sh;
    sh = sheet(OLD_TAB, HEAD); try { sh.setFrozenRows(1); sh.setTabColor("#8a8f98"); sh.getRange(1, 1).setNote("Old Word reports, as typed then. Not checked, and not counted with the registry's cases. Filled by the app (Cath lab films, Add old reports)."); } catch (e) { /* only looks */ }
    return sh;
  }
  function keys_() { var sh = tab_(), n = sh ? sh.getLastRow() - 1 : 0; return n > 0 ? sh.getRange(2, 1, n, KEYS.length).getValues() : []; }
  function alone_(fn) { var l = LockService.getDocumentLock(); if (!l.tryLock(20000)) throw new Error("the list is busy, try again"); try { return fn(); } finally { try { SpreadsheetApp.flush(); } catch (e) {} l.releaseLock(); } }

  /* the rows that belong to a film. f: { id, n: "9101/2026", ap, name } as the films page has it */
  function rowsOf_(f, K) {
    var no = /^(\d+)\/(\d{4})$/.exec(String(f.n || "")), old = no ? "OLD_" + no[1] + (f.ap ? "A" : "") + "_" + no[2] : "", day = Date.parse(f.date), hit = [];
    K.forEach(function (k, i) {
      var w = String(k[C.Film]); if (!w) return;
      if (w === f.id) { hit.push(i); return; } if (!/^OLD_/.test(w)) return;
      var d = Math.abs(Date.parse(cell(k[C.Date]).slice(0, 10)) - day) <= 86400000, same = !!old && w === old; if (!same && !(d && /^OLD_0A?_/.test(w))) return;      // OLD_0: the film had no number, so its day and name find it
      if (FILMS._alike(plain_(k[C.Name]), f.name) >= (same ? 0.55 : 0.85)) hit.push(i);
    });
    return hit;
  }
  function brief_(k) { return { k: String(k[0]), type: String(k[C.Type]), no: [cell(k[C["Cath No"]]), k[C["AP No"]] ? "AP " + cell(k[C["AP No"]]) : ""].filter(Boolean).join(" "), name: plain_(k[C.Name]), age: cell(k[C.Age]), sex: cell(k[C.Sex]), date: cell(k[C.Date]).slice(0, 10) }; }
  function ofFilm(f) { try { var K = keys_(); return rowsOf_(f, K).map(function (i) { return brief_(K[i]); }); } catch (e) { return []; } }   // the film opens without it
  /* for the films page's list: which of these films have an old report */
  function mark(films) { try { var K = keys_(); if (!K.length) return; var by = {}, rest = []; K.forEach(function (k) { var w = String(k[C.Film]); if (/^OLD_/.test(w)) rest.push(k); else if (w) by[w] = 1; });
    films.forEach(function (f) { if (!f.hits.length && f.st !== "none" && (by[f.id] || (rest.length && rowsOf_(f, rest).length))) f.old = true; }); } catch (e) { /* the list without it */ } }

  /* ---------- filling it ---------- */
  function known(req) { return { keys: keys_().map(function (k) { return String(k[0]); }), tab: !!tab_() }; }
  /* films that the registry has a report of this kind for: { film id: { CAG: true } } */
  function inRegistry_() {
    var o = {}, sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Films"), n = sh ? sh.getLastRow() - 1 : 0; if (n < 1) return o;
    var H = headersOf(sh), a = H.indexOf("Status"), b = H.indexOf("Case"), V = sh.getRange(2, 1, n, Math.max(a, b) + 1).getValues();
    V.forEach(function (r) { if (String(r[a]) === "linked") { var t = o[String(r[0])] = {}; String(r[b]).split(", ").forEach(function (c) { t[c.slice(0, 4).trim()] = true; }); } }); return o;
  }
  function add(req) {
    var by = by_(req), L = (Array.isArray(req.items) ? req.items : []).slice(0, MAX), done = [], bad = [];
    return alone_(function () {
      var have = {}, sh = tab_(true), todo = [], R = inRegistry_(); keys_().forEach(function (k) { have[String(k[0])] = 1; });
      L.forEach(function (x) {
        try {
          var k = key_(x.k), f = film_(x.film), type = /^(PTCA|Other)$/.test(x.type) ? x.type : "CAG"; if (!f) throw new Error("no film");
          if (have[k]) { done.push({ k: k, was: true }); return; }
          if (R[f] && R[f][type]) { done.push({ k: k, registry: true }); return; }
          var b64 = String(x.b64 || ""), h = []; if (!b64 || b64.length > MAX_B64) throw new Error("the file is empty or too big");
          try { h = Utilities.base64Decode(b64.slice(0, 8)).map(function (b) { return (b + 256) % 256; }); } catch (e) {}
          var docx = h[0] === 0x50 && h[1] === 0x4B, doc = h[0] === 0xD0 && h[1] === 0xCF; if (!docx && !doc) throw new Error("not a Word file");
          have[k] = 1; todo.push({ x: x, k: k, film: f, type: type, b64: b64, size: b64.length / 4 * 3 - (/=*$/.exec(b64)[0].length), mime: docx ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/msword",
            name: str_(x.file, 120).replace(/[\/\\:*?"<>|]+/g, " ") || k.slice(0, 8) + (docx ? ".docx" : ".doc") });
        } catch (e) { bad.push({ k: String(x && x.k || ""), why: String(e && e.message || e) }); }
      });
      if (!todo.length) return { done: done, bad: bad };
      var it = DriveApp.getFoldersByName(FOLDER), dir = it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER), ids = FILMS._save(dir.getId(), todo), rows = [], at = cell(new Date()).slice(0, 16);
      todo.forEach(function (t, n) {
        try {
          var id = ids[n] || dir.createFile(Utilities.newBlob(Utilities.base64Decode(t.b64), t.mime, t.name)).getId(), d = t.x.d || {}, row = HEAD.map(function () { return ""; });
          row[0] = t.k; row[C.Film] = t.film; row[C.Type] = t.type; KEYS.slice(3).concat(DATA).forEach(function (h) { row[C[h]] = safe_(d[h], h === "Procedure notes" ? 3000 : 1500); });
          row[C.Date] = /^\d{4}-\d\d-\d\d$/.test(String(d.Date || "")) ? d.Date : "";
          row[C["Film link"]] = /^OLD_/.test(t.film) ? "" : FILMS._link(t.film); row[C["Word file"]] = "https://drive.google.com/file/d/" + id + "/view"; row[C["Word file's name"]] = safe_(t.name, 120); row[C.Added] = at; row[C["Added by"]] = safe_(by, 60);
          rows.push(row); done.push({ k: t.k });
        } catch (e) { bad.push({ k: t.k, why: String(e && e.message || e) }); }
      });
      if (rows.length) { var a = sh.getLastRow() + 1; if (a + rows.length > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 200); sh.getRange(a, 1, rows.length, HEAD.length).setNumberFormat("@").setValues(rows); FILMS._bump(); }
      return { done: done, bad: bad };
    });
  }
  function at_(k) { k = key_(k); var K = keys_(); for (var i = 0; i < K.length; i++) if (String(K[i][0]) === k) return i + 2; throw new Error("this report is not in the list"); }
  /* the Word file, for the page to show or save */
  function file(req) {
    var r = tab_().getRange(at_(req.k), 1, 1, HEAD.length).getValues()[0], m = /\/d\/([^\/]+)\//.exec(String(r[C["Word file"]])); if (!m) throw new Error("its Word file is missing");
    return { name: plain_(r[C["Word file's name"]]), b64: Utilities.base64Encode(DriveApp.getFileById(m[1]).getBlob().getBytes()), report: brief_(r), film: String(r[C.Film]) };
  }
  /* a person says: not this film's report (film: ""), or puts it back */
  function set(req) {
    var by = by_(req), f = film_(req.film);
    return alone_(function () { var at = at_(req.k), sh = tab_(); sh.getRange(at, C.Film + 1).setNumberFormat("@").setValue(f); sh.getRange(at, C["Film link"] + 1).setValue(f && !/^OLD_/.test(f) ? FILMS._link(f) : ""); sh.getRange(at, C["Changed by"] + 1).setNumberFormat("@").setValue(safe_(by, 60) + " " + cell(new Date()).slice(0, 16)); FILMS._bump(); return {}; });
  }
  /* The first loading, done once from outside the app at Dr Yadav's request: a long random key of its own (only its
     SHA-256 is here) that may add old reports and ask which are there, nothing else, and stops by itself after the day below. */
  var LOADER = { sha: "0e1b429f55ba3d676f081fa48d1c3af56f76eca40c6840c94d6777a065d9bd55", last: "2027-01-04", may: { oldKnown: true, oldAdd: true } };
  function loader_(key, n) {
    if (!Object.prototype.hasOwnProperty.call(LOADER.may, n) || !/^[0-9a-f]{64}$/.test(String(key || "")) || cell(new Date()).slice(0, 10) > LOADER.last) return false;
    return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(key), Utilities.Charset.UTF_8).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join("") === LOADER.sha;
  }
  function handle(e) {
    var req = {}; try { req = JSON.parse(e.postData.contents) || {}; } catch (err) { return out({ ok: false, error: "bad request" }); }
    try {
      var a = { oldKnown: known, oldAdd: add, oldFile: file, oldSet: set }, n = String(req.action || "");
      if (!editAllowed(req.key) && !loader_(req.key, n)) return out({ ok: false, error: "needs the edit key" });
      return out(Object.prototype.hasOwnProperty.call(a, n) ? Object.assign({ ok: true }, a[n](req)) : { ok: false, error: "unknown action " + n });
    } catch (err) { return out({ ok: false, error: String(err && err.message || err) }); }
  }
  return { handle: handle, LOADER: LOADER, ofFilm: ofFilm, mark: mark, DATA: DATA };
})();
function oldRoute_(e) { return !!(e && e.parameter && e.parameter.app === "old"); }
