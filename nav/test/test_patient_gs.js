/* One patient's reports, ECGs and films (apps-script/Patient.gs, 14.21) and the film link on the registry's names.  node nav/test/test_patient_gs.js */
"use strict";
let pass = 0, fail = 0;
const ok = (c, w, x) => { if (c) pass++; else { fail++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 700) : "")); } };
const W = require("./world.js")(), { study, ecg, who, id, sha, G, cag, links } = W;
const brief = (r) => ({ c: (r.cases || []).map((c) => c.type + " " + c.no), f: (r.films || []).map((f) => Number(f.id)), e: (r.ecgs || []).map((e) => e.sha1) }), is = (r, c, f, e, w) => { const b = brief(r); ok(r.ok && b.c.join() === c.join() && b.f.join() === f.join() && b.e.join() === e.join(), w, r.ok ? b : r); };
W.allow();
study(1, "9101/2026", "ASHA TESTCASE F/58^^^^", "20261201"); study(2, "9150/AP-501/2026", "ASHA TESTCASE F/58^^^^", "20261205");
study(3, "9102/2026", "TOTALLY DIFFERENT M/30", "20261202");              // the number of another patient: waits to be checked
study(4, "9160/2026", "NEWMAN UNSAVED M/50", "20261218");                 // its report is not saved yet
G.CacheService.getScriptCache().remove("FILM_LINKING"); W.ask("films", "filmList", { fresh: true });
const e1 = ecg("ASHA TESTCASE", "2026-12-01 05:24:10").sha, e2 = ecg("NEWMAN UNSAVED", "2026-12-18 06:00:00").sha;
const C = "CAG 9101/2026", P = "PTCA 9150 AP501", T = (o) => Object.assign({ type: "CAG", cagNo: "", ptcaNo: "", name: "", age: "", sex: "", date: "" }, o);
const all = who({ film: id(1) }), p = brief(all).c[1]; console.log("  as listed:", brief(all).c.join(" | "));

is(all, [C, p], [1, 2], [e1], "from a film: both reports, both films, the ECG");
is(who({ film: id(2) }), [C, p], [1, 2], [e1], "from the PTCA's film the same");
is(who({ ecg: e1 }), [C, p], [1, 2], [e1], "from the ECG the same");
is(who(T({ cagNo: "9101/2026", name: "ASHA TESTCASE", age: "58", date: "01/12/2026" })), [C, p], [1, 2], [e1], "from the CAG report");
is(who(T({ type: "PTCA", cagNo: "9101/2026", ptcaNo: "9150AP501", name: "ASHA TESTCASE", age: "58", date: "05/12/2026" })), [C, p], [1, 2], [e1], "from the PTCA report");
is(who({ type: "PTCA", ptcaNo: "9150AP501", name: "Asha Testcase", date: "05/12/2026" }), [C, p], [1, 2], [e1], "from a bill: number and name");
ok(all.cases[1].ptcaNo === "9150AP501" && all.cases[1].util.startsWith("https://"), "with what the links need", all.cases[1]);
is(who(T({ cagNo: "9101/2026", name: "SOMEBODY ELSE", age: "33", date: "01/12/2026" })), [], [], [], "the right number with another name leads nowhere");
is(who(T({ cagNo: "9101/2025", name: "ASHA TESTCASE", age: "58", date: "01/12/2025" })), [], [], [], "the same number of another year leads nowhere");
is(who(T({ cagNo: "9102/2026", name: "RAVI SAMPLEWALA", age: "61", date: "02/12/2026" })), ["CAG 9102/2026"], [], [], "a film waiting to be checked is not offered");
is(who({ film: id(3) }), [], [], [], "nor does it lead to the case it may not belong to");
is(who(T({ cagNo: "9160/2026", name: "NEWMAN UNSAVED", age: "50", date: "18/12/2026" })), [], [4], [e2], "a report not saved yet already has its film and ECG");
is(who(T({ cagNo: "9160/2026", name: "ANOTHER PERSON", age: "50", date: "18/12/2026" })), [], [], [], "but not under another name");
ok(!who({ film: id(1) }, "wrong").ok && !who({ film: id(1) }, "").ok, "nothing without the edit key");
ok(who({ ecg: "f".repeat(40) }).ok && who({}).ok, "an unknown ECG, or nothing asked, is not an error");
const ec = W.ask("ecg", "ecgForCase", { sha1s: [e1] }); ok(ec.ok && ec.rows.length === 1 && ec.rows[0].sha1 === e1, "the ECG page opens the ones it is given", ec);

/* the names in the registry */
const url = (n) => "/films.html?film=" + id(n);
ok(String(links["CAG 2026!2"]).endsWith(url(1)) && String(links["PTCA 2026!2"]).endsWith(url(2)), "the name in each registry row links to its own film", links);
ok(!links["CAG 2026!3"] && !links["CAG 2026!4"], "no link where no film is sure");
ok(cag.getRange(2, 3).getValue() === "ASHA TESTCASE", "the name itself is unchanged");
let n = W.writes; W.ask("films", "filmList", { fresh: true }); ok(W.writes === n, "a second look writes nothing", W.writes - n);
links["CAG 2026!2"] = null; links["CAG 2026!4"] = "https://example.com/own"; W.ask("films", "filmList", { fresh: true });
ok(String(links["CAG 2026!2"]).endsWith(url(1)) && links["CAG 2026!4"] === "https://example.com/own", "a lost link comes back, someone's own link stays", links);

/* kept ready (14.24): a look reads no sheet; a changed link is not served from what was kept */
const cells = (fn) => { const a = W.read.cells; fn(); return W.read.cells - a; }, asha = { film: id(1) };
who(asha); ok(cells(() => who(asha)) === 0, "a second look reads nothing from the sheet", cells(() => who(asha)));
const qs = [T({ cagNo: "9101/2026", name: "ASHA TESTCASE", age: "58", date: "01/12/2026" }), T({ cagNo: "9102/2026", name: "RAVI SAMPLEWALA", date: "02/12/2026" }), T({ cagNo: "9160/2026", name: "NEWMAN UNSAVED", age: "50", date: "18/12/2026" }), null];
let many; ok(cells(() => { many = who({ many: qs }); }) === 0 && many.ok && many.many.length === 4, "a whole list at once, reading nothing");
qs.slice(0, 3).forEach((q, i) => ok(JSON.stringify(brief(many.many[i])) === JSON.stringify(brief(who(q))), "the same answer in the list as alone: " + q.name, many.many[i]));
ok(!who({ many: qs }, "wrong").ok, "the list too needs the edit key");
const row = W.ask("ecg", "ecgForCase", { sha1s: [e1] }).rows[0], del = W.ask("ecg", "ecgLink", { sha1: e1, caseId: "", row: 2, by: "T" }); const un = brief(who(asha)).e;
ok(!del.ok || un.length === 0, "an ECG taken off a case is gone from its report at once", [del, un]); ok(brief(who(asha)).e.length === 0 && !W.ask("ecg", "ecgRematch", {}).changed, "and it does not come back by itself"); who({ pick: "ecg", ecg: e1, undo: true, by: "Dr Test" });
W.ask("films", "filmSet", { film: id(1), none: true, by: "Dr Test" }); is(who({ type: "PTCA", ptcaNo: "9150AP501", name: "ASHA TESTCASE", date: "05/12/2026" }), [C, p], [2], [e1], "a film a person took off the case is gone at once");
W.ask("films", "filmSet", { film: id(1), by: "Dr Test" }); is(who(asha), [C, p], [1, 2], [e1], "and back when undone");
const fg = W.ask("films", "filmGet", { film: id(1) }); ok(fg.ok && fg.film.hits[0].name === "ASHA TESTCASE" && fg.film.list.length === 1, "the film page opens from what is ready", fg); { const n = cells(() => W.ask("films", "filmGet", { film: id(1) })); ok(n < 60, "reading one row, not the registry", n); };
W.sim.clock.now += 5000; cag.appendRow(["19/12/2026", "9170/2026", "LATE ADDITION", "44", "M", "", "", ""]); G.dataGenBump_(); const late = T({ cagNo: "9170/2026", name: "LATE ADDITION", age: "44", date: "19/12/2026" });
ok(who(late).old === false, "fresh enough for five minutes"); W.sim.clock.now += 6 * 60000; ok(who(late).old === true && !brief(who(late)).c.length, "then it says it is old, and still answers at once");
is(who(Object.assign({ fresh: 1 }, late)), ["CAG 9170/2026"], [], [], "asked again, it is made anew"); ok(who(late).old === false, "and that is kept");
G.CacheService.getScriptCache().remove("PT_C"); W.film("filmPing", { info: {} }); ok(cells(() => who(asha)) === 0, "the PC's sign of life makes it ready again");

/* rows move: a row is put in above, the ECG still holds the old row number */
cag.deleteRow(2); W.sim.clock.now += 60000; const moved = who({ ecg: e1 });
ok(moved.ok && !moved.cases.some((c) => c.name !== "ASHA TESTCASE"), "after rows moved, an ECG never leads to another patient", brief(moved));
const other = who(T({ cagNo: "9102/2026", name: "RAVI SAMPLEWALA", age: "61", date: "02/12/2026" })); ok(!brief(other).e.includes(e1), "nor is it shown in another patient's report", brief(other));
/* ---------- 14.28: links follow corrections; the closest matches; a person's choice ---------- */
{
  const X = require("./world.js")(), { study, ecg, who, id, cag, pt, G } = X; X.allow(); const b = (r) => ({ c: (r.cases || []).map((c) => c.name + " " + c.no), f: (r.films || []).map((f) => Number(f.id)), e: (r.ecgs || []).map((e) => e.sha1) }), eq = (r, f, e, w) => { const x = b(r); ok(r.ok && x.f.join() === f.join() && x.e.join() === e.join(), w, r.ok ? x : r); };
  const clock = X.sim.clock, fresh = () => { clock.now += 60000; G.dataGenBump_(); }, set = (sh, row, h, v) => { const H = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]; sh.getRange(row, H.indexOf(h) + 1).setValue(v); };
  cag.appendRow(["10/12/2026", "9301/2026", "GOPAN WRONGNUMBER", "55", "M", "2674537", "CAD", ""]); const r1 = cag.getLastRow();      // scanned as 9301; it is 9381, and the name is Gopan Rightname
  study(11, "9381/2026", "GOPAN RIGHTNAME M/55", "20261210"); study(12, "9301/2026", "ZUBIN ELSEWHO M/31", "20261204"); study(13, "9382/AP-611/2026", "HEMLATTA NOONEYET F/60", "20261211");
  const g1 = ecg("GOPAN RIGHTNAME", "2026-12-09 08:00:00").sha, g2 = ecg("IPD 74999", "2026-12-10 08:00:00").sha, g3 = ecg("HEMLATTA", "2026-11-25 08:00:00").sha; X.ask("films", "filmList", { fresh: true });
  const saved = { type: "CAG", cagNo: "9301/2026", name: "GOPAN WRONGNUMBER", age: "55", sex: "M", date: "10/12/2026", ipd: "2674537", id: "CAG 2026!" + r1 };
  eq(who(saved), [], [], "a wrong number and name: nothing is linked");
  const typed = Object.assign({}, saved, { cagNo: "9381/2026", name: "GOPAN RIGHTNAME" });
  eq(who(typed), [11], [g1], "as the number and name are corrected, before saving: the right film and ECG");
  eq(who(Object.assign({}, typed, { ipd: "2674999" })), [11], [g1, g2], "the IPD number corrected: the ECG with that number too");
  set(cag, r1, "CAG No", "9381/2026"); set(cag, r1, "Name", "GOPAN RIGHTNAME"); set(cag, r1, "IPD/OPD No", "2674999"); fresh();
  let r = who(Object.assign({ fresh: 1, now: 1 }, typed, { ipd: "2674999" })); eq(r, [11], [g1, g2], "saved (on the page or from the Word file): the same"); ok(r.old === false, "and made anew at once");
  X.ask("films", "filmList", { fresh: true }); X.ask("ecg", "ecgRematch", {}); const col = (sh, row, h) => { const H = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]; return String(sh.getRange(row, H.indexOf(h) + 1).getValue() || ""); };
  ok(col(cag, r1, "Films").endsWith(id(11)) && /ecg\.html/.test(col(cag, r1, "ECG view")), "the registry's own links too", [col(cag, r1, "Films"), col(cag, r1, "ECG view")]);
  // corrected again, to another patient's numbers: the film and the ECGs leave
  const other = Object.assign({}, typed, { cagNo: "9301/2026", name: "ZUBIN ELSEWHO", age: "31", date: "04/12/2026", ipd: "" }); set(cag, r1, "CAG No", "9301/2026"); set(cag, r1, "Name", "ZUBIN ELSEWHO"); set(cag, r1, "Age", "31"); set(cag, r1, "Date", "04/12/2026"); set(cag, r1, "IPD/OPD No", ""); fresh();
  eq(who(Object.assign({ fresh: 1, now: 1 }, other)), [12], [], "the row is another patient now: the old film and ECGs are gone, the right film is there"); X.ask("ecg", "ecgRematch", {}); ok(X.ask("ecg", "ecgForCase", { caseId: saved.id }).rows.length === 0 && col(cag, r1, "ECG view") === "", "on the ECG page too");
  // the closest matches of a report not saved yet
  const q = { type: "PTCA", ptcaNo: "9352AP411", name: "Hemlata Newname", age: "", sex: "F", date: "20/12/2026" };
  eq(who(q), [], [], "a doubtful film is not linked by itself"); r = who(Object.assign({ near: "case" }, q)); ok(r.ok && r.films.length && Number(r.films[0].id) === 13 && /name partly alike/.test(r.films[0].why.join()) && r.ecgs[0].sha1 === g3, "but it is the first of the closest matches, with what speaks for it", r);
  ok(!r.films.some((f) => Number(f.id) === 12 && !f.with), "a film of another report says whose it is", r.films);
  ok(who(Object.assign({ near: "case" }, q), "wrong").ok === false, "needs the edit key"); r = who({ find: "hemlatta", what: "film" }); ok(r.films.length === 1 && Number(r.films[0].id) === 13, "found by a name", r); r = who({ find: "9382", what: "film" }); ok(r.films.length === 1, "by a number"); r = who({ find: "11/12/2026", what: "film" }); ok(r.films.length === 1, "by a day", r); ok(who({ find: "asha", what: "case" }).cases.length === 2 && who({ find: "hemlatta", what: "ecg" }).ecgs.length === 1, "reports and ECGs too");
  ok(!who(Object.assign({ pick: "film", film: id(13) }, q)).ok, "a choice needs a name"); r = who(Object.assign({ pick: "film", film: id(13), by: "Dr Test" }, q)); eq(r, [13], [], "chosen: it is the report's film at once"); r = who(Object.assign({ pick: "ecg", ecg: g3, by: "Dr Test" }, q)); eq(r, [13], [g3], "the ECG the same");
  // the report is saved, its number corrected later, and a row goes in above: the choices stay
  const H = pt.getRange(1, 1, 1, pt.getLastColumn()).getValues()[0], put = (o) => pt.appendRow(H.map((h) => o[h] || "")); put({ Date: "20/12/2026", "PTCA No": "9352AP411", Name: "Hemlata Newname", Sex: "F" }); let n = pt.getLastRow(); fresh(); X.ask("films", "filmList", { fresh: true }); X.ask("ecg", "ecgRematch", {});
  eq(who({ fresh: 1, now: 1, caseId: "PTCA 2026!" + n }), [13], [g3], "saved: still there"); set(pt, n, "PTCA No", "9359AP417"); pt.deleteRow(2); n--; fresh(); X.ask("films", "filmList", { fresh: true }); X.ask("ecg", "ecgRematch", {});
  eq(who({ fresh: 1, now: 1, caseId: "PTCA 2026!" + n }), [13], [g3], "the number corrected and the rows moved: a person's choice stays"); ok(col(pt, n, "Films").endsWith(id(13)), "in the registry as well");
  r = who({ near: "film", film: id(12) }); ok(r.ok && r.cases[0].name === "ZUBIN ELSEWHO" && r.subject.with, "from the film: the closest reports", r); r = who({ near: "ecg", ecg: g1 }); ok(r.ok && Array.isArray(r.cases), "from the ECG", r);
  const z = { caseId: saved.id, caseName: "ZUBIN ELSEWHO" }; r = who(Object.assign({ pick: "film", film: id(12), not: true, by: "Dr Test" }, z)); eq(r, [], [], "not this patient's: gone"); fresh(); X.ask("films", "filmList", { fresh: true }); eq(who({ caseId: saved.id, fresh: 1, now: 1 }), [], [], "and it does not come back"); eq(who({ pick: "film", film: id(12), undo: true, by: "Dr Test", on: { caseId: saved.id } }), [12], [], "until that is undone");
  ok(!who({ pick: "film", film: id(12), caseId: saved.id, caseName: "ANOTHER NAME", by: "Dr Test" }).ok, "a row that moved is refused");
  // the scanned PDF
  const B = G.sheet("Batch scans", G.BATCH_HEAD), br = (o) => B.appendRow(G.BATCH_HEAD.map((h) => o[h] || "")); br({ "Case id": "a", Status: "saved", "File ids": "PDF1", Name: "Hemlata Newnam", "CAG No": "9352AP411", Type: "PTCA" }); br({ "Case id": "b", Status: "saved", "File ids": "PDF2", Name: "ZUBIN ELSEWHO", "CAG No": "9301/2026", Type: "CAG", "Files removed": "2026-12-01" }); br({ "Case id": "c", Status: "scanned", "File ids": "PDF3", Name: "SOMEONE", "CAG No": "9352AP411", Type: "PTCA" });
  r = who(Object.assign({ near: "case" }, q)); ok(/\/d\/PDF1\/view/.test(r.pdf), "the report's own PDF", r.pdf); r = who({ near: "film", film: id(12) }); ok(r.cases[0].pdf === "", "none once its files were cleared", r.cases);
}
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
