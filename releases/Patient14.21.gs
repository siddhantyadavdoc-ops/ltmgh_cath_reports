/* ============================================================
   14.21 - everything of one patient (site/patient.js), reached by ?app=patient on the same web-app URL
   The report, ECG, film and billing screens all show the same row of links; this finds what belongs in it.
   Asked with a case as it is on the screen (type, cagNo, ptcaNo, name, age, date, ipd; it need not be saved yet),
   or a film's id, an ECG's sha1, or a registry row (caseId). Needs the edit key, as films and ECGs do.
   A number alone never leads to another person's data: the name must agree too (Films.gs, person). A film that
   waits "To check", or an ECG that fits several patients, is not offered here until a person has decided.
   ============================================================ */
function patientRoute_(e) { return !!(e && e.parameter && e.parameter.app === "patient"); }
function patientHandle_(e) {
  var req = {}; try { req = JSON.parse(e.postData.contents) || {}; } catch (err) { return out({ ok: false, error: "bad request" }); }
  try {
    if (!editAllowed(req.key)) return out({ ok: false, error: "needs the edit key" });
    var list = respCached_("list", function () { return { cases: listCases() }; }).cases, from = null;
    if (req.ecg) { from = ECG.owner(String(req.ecg)); if (!from) return out({ ok: true, cases: [], films: [], ecgs: [] }); req.caseId = from.caseId; }
    var p = FILMS.person(req, list, from ? function (name) { return ECG.sameName(from.name, name) || from.hand; } : null);
    return out({ ok: true, cases: p.cases, films: p.films, ecgs: ECG.ofPerson(p.cases, p.me) });
  } catch (err) { return out({ ok: false, error: String(err && err.message || err) }); }
}
