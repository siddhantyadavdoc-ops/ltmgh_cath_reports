/* ============================================================
   14.21 - everything of one patient (site/patient.js), reached by ?app=patient on the same web-app URL
   The report, ECG, film and billing screens all show the same row of links; this finds what belongs in it.
   Asked with a case as it is on the screen (type, cagNo, ptcaNo, name, age, date, ipd; it need not be saved yet),
   or a film's id, an ECG's sha1, or a registry row (caseId). Needs the edit key, as films and ECGs do.
   A number alone never leads to another person's data: the name must agree too (Films.gs, person). A film that
   waits "To check", or an ECG that fits several patients, is not offered here until a person has decided.
   ============================================================ */
function patientRoute_(e) { return !!(e && e.parameter && e.parameter.app === "patient"); }
/* 14.24: the matching reads the whole registry, the films list and the ECG list, which took about half a minute each time. Its two
   results are kept ready in the script's cache ("C": cases and films, "E": ECGs) and looked up in from there. They are made anew
   when films are matched and at the Cath lab PC's sign of life (at most every 10 minutes), and by a page that finds them
   older than 5 minutes; that page shows what is known first. A person's change of an ECG or film link drops them at once. */
function patientReady_(k) {
  try {
    var c = CacheService.getScriptCache(), h = JSON.parse(c.get("PT_" + k) || "null"); if (!h) return null;
    var keys = [], got, s = ""; for (var i = 0; i < h.n; i++) keys.push("PT_" + k + h.g + "_" + i);
    got = c.getAll(keys); for (i = 0; i < h.n; i++) { if (got[keys[i]] == null) return null; s += got[keys[i]]; }
    var x = JSON.parse(s); return { at: h.at, stamp: h.stamp, films: x.films, cases: x.cases, ecgs: x.ecgs };
  } catch (e) { return null; }
}
function patientKeep_(k, x, began) {
  try {
    var c = CacheService.getScriptCache(), s = JSON.stringify(x), g = String(Date.now()), o = {}, n = 0;
    if (began && Number(c.get("PT_OFF_" + k) || 0) > began) return;                      // a link was changed while this was being made
    for (var p = 0; p < s.length; p += 25000) o["PT_" + k + g + "_" + (n++)] = s.slice(p, p + 25000);
    c.putAll(o, 21600); c.put("PT_" + k, JSON.stringify({ g: g, n: n, at: Date.now(), stamp: dataStamp_() }), 21600);
  } catch (e) { /* then it is made for each question, as before */ }
}
function patientDrop_(k) { try { var c = CacheService.getScriptCache(); c.put("PT_OFF_" + k, String(Date.now()), 600); c.remove("PT_" + k); } catch (e) {} }
function patientMake_(k) { var t = Date.now(), x = k === "C" ? FILMS.index() : { ecgs: ECG.index() }; patientKeep_(k, x, t); return Object.assign({ at: Date.now() }, x); }
function patientOld_(x, min) { return Date.now() - x.at > min * 60000 && x.stamp !== dataStamp_(); }
/* one at a time; the others go on with what there is */
function patientAlone_(fn) { var c = CacheService.getScriptCache(); if (c.get("PT_BUSY")) return false; c.put("PT_BUSY", "1", 120); try { fn(); } finally { c.remove("PT_BUSY"); } return true; }
function patientWarm_() {
  try { var todo = ["C", "E"].filter(function (k) { var x = patientReady_(k); return !x || patientOld_(x, 10); });
    if (todo.indexOf("E") >= 0) { try { ECG.rematch(); } catch (e) { /* at the next sign of life */ } }                  // 14.28: the ECG list and the registry's ECG links follow corrected reports
    if (todo.length) patientAlone_(function () { todo.forEach(patientMake_); }); } catch (e) { /* only keeps it ready */ }
}
function patientOne_(q, X, E) {
  var from = null; q = Object.assign({}, q);
  if (q.ecg) { from = ECG.owner(String(q.ecg), E); if (!from) return { cases: [], films: [], ecgs: [] }; q.caseId = from.caseId; }
  var p = FILMS.person(q, X, from ? function (name) { return ECG.sameName(from.name, name) || from.hand; } : null);
  return { cases: p.cases, films: p.films, ecgs: ECG.ofPerson(p.cases, p.me, E) };
}
/* ---------- 14.28: the closest matches, a search, and what a person chooses ---------- */
/* the scanned PDF of a case: Batch scans has no row number of the registry, so type, number and name find it. Several cases in one reading */
function patientPdfs_(cases) {
  var o = {}; try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(BATCH_TAB), n = sh ? sh.getLastRow() - 1 : 0; if (n < 1 || !cases.length) return o;
    var A = sh.getRange(2, 1, n, 10).getValues(), B = sh.getRange(2, 19, n, 5).getValues(), dig = function (v) { return String(v || "").replace(/\D/g, ""); };
    cases.forEach(function (c) {
      var best = 0, at = -1, d = dig(c.no);
      for (var i = n - 1; i >= 0; i--) {
        if (!A[i][5] || B[i][4] || (String(B[i][0] || "CAG") === "PTCA") !== (c.type === "PTCA")) continue;                // no file, or its files were cleared
        var q = dig(A[i][9]), same = d && q && (q === d || (d.length > 3 && q.slice(0, 4) === d.slice(0, 4))), a = FILMS._alike(A[i][8], c.name), s = (same ? 2 : 0) + (a >= 0.7 ? 2 : a >= 0.55 ? 1 : 0) + (String(A[i][1]) === "dismissed" ? -0.5 : 0);
        if (s >= 2 && a >= 0.55 && s > best) { best = s; at = i; }
      }
      if (at >= 0) o[c.id || "me"] = "https://drive.google.com/file/d/" + encodeURIComponent(String(A[at][5]).split("\n")[0].trim()) + "/view";
    });
  } catch (e) { /* only a shortcut */ } return o;
}
function patientFilmInfo_(f, X) {
  var c = f.st === "linked" ? X.cases.filter(function (x) { return x.id === f.hits[0]; })[0] : null;
  return { id: f.id, name: f.name, age: f.age, sex: f.sex, date: f.date, n: f.num ? f.num.n + "/" + f.num.y : "", ap: f.num ? f.num.ap : "", folder: f.folder, runs: f.runs, "with": c ? c.type + " " + c.no + " " + c.name : "" };
}
function patientEcgInfo_(x, X) {
  var c = (x.s === "matched" || x.s === "linked") && x.c ? X.cases.filter(function (y) { return y.id === x.c; })[0] : null;
  return { sha1: x.sha, name: x.n, age: x.a || "", date: x.rec, nums: x.nums, "with": c ? c.type + " " + c.no + " " + c.name : "" };
}
function patientCaseInfo_(c) { return { id: c.id, type: c.type, no: c.no, cagNo: c.cagNo, ptcaNo: c.ptcaNo, name: c.name, age: c.age, sex: c.sex, date: String(c.date || "").slice(0, 10) }; }
/* the closest few. rank: what speaks for it; at least `least` points */
function patientTop_(list, rank, info, n, least) {
  return list.map(function (x) { return { x: x, r: rank(x) }; }).filter(function (o) { return o.r && o.r.s >= least; }).sort(function (a, b) { return b.r.s - a.r.s; }).slice(0, n)
    .map(function (o) { var i = info(o.x); i.why = o.r.why; i.sure = o.r.s >= 5; return i; });
}
/* req.near: "case" (a report: its films and ECGs) or "film"/"ecg" (on their own pages: the reports). req.find: words to search for instead */
function patientNear_(req, X, E) {
  var words = String(req.find || "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean).slice(0, 8), day = function (d) { d = String(d || ""); return d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) + " " + d.slice(8, 10) + d.slice(5, 7) + d.slice(0, 4); };
  var has = function (t) { t = t.toUpperCase(); t += " " + t.replace(/[^A-Z0-9 ]/g, ""); return words.every(function (w) { return t.indexOf(w) >= 0; }); }, late = function (a, b) { return String(b.date) < String(a.date) ? -1 : 1; }, o = { ok: true };
  var films = X.films.filter(function (f) { return f.runs; }), ecgs = E.ecgs.filter(function (x) { return x.sha; });
  if (words.length) {
    if (req.what === "film") o.films = films.map(function (f) { return patientFilmInfo_(f, X); }).filter(function (i) { return has([i.name, i.folder, i.n, "AP" + i.ap, day(i.date)].join(" ")); }).sort(late).slice(0, 20);
    if (req.what === "ecg") o.ecgs = ecgs.filter(function (x) { return has([x.n, x.nums, day(x.rec)].join(" ")); }).map(function (x) { return patientEcgInfo_(x, X); }).sort(late).slice(0, 20);
    if (req.what === "case") { o.cases = X.cases.filter(function (c) { return has([c.name, c.cagNo, c.ptcaNo, day(c.date)].join(" ")); }).map(patientCaseInfo_).sort(late).slice(0, 20); var P = patientPdfs_(o.cases); o.cases.forEach(function (c) { c.pdf = P[c.id] || ""; }); }
    return o;
  }
  if (req.near === "film" || req.near === "ecg") {
    var x = (req.near === "film" ? films : ecgs).filter(function (y) { return (req.near === "film" ? y.id : y.sha) === String(req[req.near]); })[0]; if (!x) throw new Error("this " + (req.near === "film" ? "film" : "ECG") + " is not in the list");
    o.subject = req.near === "film" ? patientFilmInfo_(x, X) : patientEcgInfo_(x, X);
    o.cases = patientTop_(X.cases, function (c) { return req.near === "film" ? FILMS.near(x, c) : ECG.near(x, c); }, patientCaseInfo_, 5, 2.5);
    var P2 = patientPdfs_(o.cases); o.cases.forEach(function (c) { c.pdf = P2[c.id] || ""; }); return o;
  }
  var me = patientMe_(req, X), got = patientOne_(req, X, E.ecgs), mine = {}; got.films.forEach(function (f) { mine[f.id] = 1; }); got.ecgs.forEach(function (e) { mine[e.sha1] = 1; });
  var less = function (r, taken) { if (taken) r.s -= 2; return r; }, same = {}; got.cases.forEach(function (c) { same[c.id] = 1; });
  o.films = patientTop_(films.filter(function (f) { return !mine[f.id]; }), function (f) { return less(FILMS.near(f, me), f.st === "linked" && !f.hits.some(function (h) { return same[h]; })); }, function (f) { return patientFilmInfo_(f, X); }, 5, 2.5);
  o.ecgs = patientTop_(ecgs.filter(function (e) { return !mine[e.sha]; }), function (e) { return less(ECG.near(e, me), (e.s === "matched" || e.s === "linked") && e.c && !same[e.c]); }, function (e) { return patientEcgInfo_(e, X); }, 5, 2.5);
  o.films0 = films.filter(function (f) { return mine[f.id]; }).map(function (f) { return patientFilmInfo_(f, X); }); o.ecgs0 = ecgs.filter(function (e) { return mine[e.sha]; }).map(function (e) { return patientEcgInfo_(e, X); });
  o.pdf = patientPdfs_([me])[me.id || "me"] || ""; return o;
}
/* the report in question: a row of the registry, or a case as typed */
function patientMe_(req, X) {
  if (req.caseId) { var c = X.cases.filter(function (x) { return x.id === String(req.caseId) && (!req.caseName || x.name === String(req.caseName)); })[0]; if (!c) throw new Error("the registry has changed; open it again"); return c; }
  var me = FILMS.typed(req); if (!me.w.length) throw new Error("the report has no name yet");
  var was = req.id ? X.cases.filter(function (x) { return x.id === String(req.id) && x.type === me.type; })[0] : null;
  me.id = was && (FILMS._alike(was.name, me.name) >= 0.55 || was.no === me.no) ? was.id : ""; return me;
}
/* req.pick: "film" or "ecg", the one named in req.film / req.ecg; req.not: not of this case; req.undo: forget what was chosen */
function patientPick_(req) {
  req.by = String(req.by || "").trim().slice(0, 60); if (req.by.length < 3) throw new Error("set your name in Settings first");
  var me = req.undo ? null : patientMe_(req, { cases: patientMake_("C").cases });                        // the registry as it is at this moment
  if (req.pick === "film") { patientDrop_("C"); FILMS.pick(req, me); if (!patientReady_("C")) patientMake_("C"); } else if (req.pick === "ecg") { ECG.pick(req, me); patientDrop_("E"); patientMake_("E"); } else throw new Error("bad request");
}
function patientHandle_(e) {
  var req = {}; try { req = JSON.parse(e.postData.contents) || {}; } catch (err) { return out({ ok: false, error: "bad request" }); }
  try {
    if (!editAllowed(req.key)) return out({ ok: false, error: "needs the edit key" });
    var X = patientReady_("C"), E = patientReady_("E");
    if (req.pick) { patientPick_(req); X = patientReady_("C"); E = patientReady_("E"); }
    var min = req.now ? 0 : 5;                                                                          // 14.28: now = a report was just saved on this device
    if (req.fresh) { var oldX = !X || patientOld_(X, min), oldE = !E || patientOld_(E, min); patientAlone_(function () { if (oldX) X = patientMake_("C"); if (oldE) E = patientMake_("E"); }); }
    X = X || patientMake_("C"); E = E || patientMake_("E");
    var old = !req.fresh && (patientOld_(X, min) || patientOld_(E, min));
    if (req.near || req.find) return out(patientNear_(req, X, E));
    if (Array.isArray(req.many)) return out({ ok: true, old: old, many: req.many.slice(0, 200).map(function (q) { try { return patientOne_(q || {}, X, E.ecgs); } catch (err) { return null; } }) });
    if (req.pick && !req.on) { req.film = req.ecg = ""; } else if (req.pick) { req = req.on; if (req.ecg && !ECG.owner(String(req.ecg), E.ecgs)) return out({ ok: true, old: false, cases: [], films: [], ecgs: [] }); }        // the answer is for the page the choice was made on
    return out(Object.assign({ ok: true, old: old }, patientOne_(req, X, E.ecgs)));
  } catch (err) { return out({ ok: false, error: String(err && err.message || err) }); }
}
