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
ok(!del.ok || un.length === 0, "an ECG taken off a case is gone from its report at once", [del, un]); if (del.ok) W.ask("ecg", "ecgRematch", {});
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
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
