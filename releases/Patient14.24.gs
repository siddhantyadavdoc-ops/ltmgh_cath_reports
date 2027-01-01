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
  try { var todo = ["C", "E"].filter(function (k) { var x = patientReady_(k); return !x || patientOld_(x, 10); }); if (todo.length) patientAlone_(function () { todo.forEach(patientMake_); }); } catch (e) { /* only keeps it ready */ }
}
function patientOne_(q, X, E) {
  var from = null; q = Object.assign({}, q);
  if (q.ecg) { from = ECG.owner(String(q.ecg), E); if (!from) return { cases: [], films: [], ecgs: [] }; q.caseId = from.caseId; }
  var p = FILMS.person(q, X, from ? function (name) { return ECG.sameName(from.name, name) || from.hand; } : null);
  return { cases: p.cases, films: p.films, ecgs: ECG.ofPerson(p.cases, p.me, E) };
}
function patientHandle_(e) {
  var req = {}; try { req = JSON.parse(e.postData.contents) || {}; } catch (err) { return out({ ok: false, error: "bad request" }); }
  try {
    if (!editAllowed(req.key)) return out({ ok: false, error: "needs the edit key" });
    var X = patientReady_("C"), E = patientReady_("E");
    if (req.fresh) { var oldX = !X || patientOld_(X, 5), oldE = !E || patientOld_(E, 5); patientAlone_(function () { if (oldX) X = patientMake_("C"); if (oldE) E = patientMake_("E"); }); }
    X = X || patientMake_("C"); E = E || patientMake_("E");
    var old = !req.fresh && (patientOld_(X, 5) || patientOld_(E, 5));
    if (Array.isArray(req.many)) return out({ ok: true, old: old, many: req.many.slice(0, 200).map(function (q) { try { return patientOne_(q || {}, X, E.ecgs); } catch (err) { return null; } }) });
    return out(Object.assign({ ok: true, old: old }, patientOne_(req, X, E.ecgs)));
  } catch (err) { return out({ ok: false, error: String(err && err.message || err) }); }
}
