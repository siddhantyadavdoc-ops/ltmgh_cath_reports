/* Which film is whose (apps-script/Films.gs, 14.26), with made-up patients.   node films/test/test_match.js */
"use strict";
let pass = 0, fail = 0; const ok = (c, w, x) => { if (c) pass++; else { fail++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 700) : "")); } };
const W = require("../../nav/test/world.js")(), { study, who, id, G, cag, pt: ptca } = W; W.allow();
const at = (sh) => (o) => { const H = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]; sh.appendRow(H.map((h) => (o[h] == null ? "" : o[h]))); return sh.getLastRow(); };
const C = at(cag), P = at(ptca), cell = (sh, row) => { const H = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0], i = H.indexOf("Films"); return i < 0 ? "" : String(sh.getRange(row, i + 1).getValue() || ""); };
const row = (date, no, name, age, sex, more) => Object.assign({ Date: date, "CAG No": no, Name: name, Age: age, Sex: sex }, more);
const T = [   // what it shows, the case, its film, linked or check
  ["one digit of the AP number misread, half of the name different", P, row("30/12/2026", "", "TESTRAV NIRMALKAR", "63", "M", { "PTCA No": "9252AP233" }), ["9252/AP-733/2026", "TESTRAV KEDARUJI M/67", "20261230"], "linked"],
  ["the same name written by sound", P, row("17/12/2026", "", "MOHD. ZUFFERAN", "58", "M", { "PTCA No": "9275AP413" }), ["9275/AP-713/2026", "MOHD JUFARAN M/57", "20261217"], "linked"],
  ["cath number one digit off, AP right", P, row("11/11/2026", "", "QUENTAN HASMI", "45", "M", { "PTCA No": "9327AP649" }), ["9322/AP-649/2026", "MOHD QUENTIN M/44", "20261111"], "linked"],
  ["the two numbers the wrong way round", P, row("18/12/2026", "", "KELVAL SAVARKAR", "65", "F", { "PTCA No": "71426AP9382" }), ["9382/AP-714/2026", "KELVAL SAVARKAR F/65", "20261218"], "linked"],
  ["a digit lost", C, row("27/01/2026", "945/2026", "CHAYTA SALVETI", "50", "F"), ["9451/2026", "CHAYTA SALVETI F/50", "20261127"], "linked"],
  ["the year read as 2020", C, row("", "9386/2020", "RAHULAN SORTEY", "43", "M"), ["9386/2026", "RAHULAN SORTEY M/43", "20261119"], "linked"],
  ["right number, another patient", C, row("27/11/2026", "9466/2026", "JAMVANTI WALAWALKAR", "65", "F"), ["9466/2026", "KAVERI PATHARE F/47", "20261127"], "check"],
  ["right number, only a common surname, age far off", C, row("", "9568/2026", "EMRAAN SHAIKH", "60", "M"), ["9568/2026", "FIROZ SHAIKH M/32", "20261216"], "check"],
  ["a device case with the number of a PTCA", P, row("14/12/2026", "", "LOBHANI DESARKAR", "70", "M", { "PTCA No": "9557AP705" }), ["9557_PPM-105", "VITTHALA CHORGHE M/70", "20261214"], "check"],
  ["the same name months earlier", C, row("07/12/2026", "9511/2026", "HASEENTA PAREKAR", "52", "F"), ["9127/2026", "HASEENTA PAREKAR F/59", "20260807"], "check"],
];
T.forEach((t, i) => { t.row = t[1](t[2]); study(20 + i, t[3][0], t[3][1], t[3][2]); });
/* a PTCA whose own film is not there, and the patient's CAG two days before: the report does not open the CAG */
const c2 = C(row("21/12/2026", "9615/2026", "TESTAPPA SANLAKAR", "55", "M")), p2 = P(row("23/12/2026", "9615/2026", "TESTAPPA SANLAKAR", "55", "M", { "PTCA No": "9667AP659" })); study(40, "9615/2026", "TESTAPPA SANLAKAR M/55", "20261221");
/* two patients of one day, alike in name: each its own */
const s1 = C(row("30/11/2026", "9463/2026", "SANJIV WAVARE", "45", "M")), s2 = C(row("30/11/2026", "9436/2026", "SANJIV LAVARE", "49", "M")); study(41, "9463/2026", "SANJIV WAVARE M/45", "20261130"); study(42, "9436/2026", "SANJIV LAVARE M/49", "20261130");
/* CAG under one surname; the PTCA's report is not saved yet and its film has another */
const c3 = C(row("23/12/2026", "9715/2026", "PRAVAN NIRMALKAR", "63", "M")); study(43, "9715/2026", "PRAVAN NIRMALKAR M/66", "20261223"); study(44, "9752/AP-833/2026", "PRAVAN KEDARUJI M/67", "20261230"); study(45, "9753/AP-834/2026", "SOMNATH OTHERMAN M/60", "20261230");
G.CacheService.getScriptCache().remove("FILM_LINKING"); const list = W.ask("films", "filmList", { fresh: true }).films, by = (n) => list.find((f) => f.id === id(n)) || {};
T.forEach((t, i) => { const f = by(20 + i); ok(f.st === t[4], t[0], [f.st, f.hits, f.cand]); if (t[4] === "linked") ok(cell(t[1] === C ? cag : ptca, t.row).endsWith(id(20 + i)), t[0] + ": the report opens it", cell(t[1] === C ? cag : ptca, t.row)); });
ok(by(26).cand.length === 1 && by(26).cand[0].name === "JAMVANTI WALAWALKAR", "the case is offered to the person who decides", by(26).cand);
ok(cell(cag, c2).endsWith(id(40)) && cell(ptca, p2) === "", "a PTCA without its film does not open the CAG's", [cell(cag, c2), cell(ptca, p2)]);
ok(cell(cag, s1).endsWith(id(41)) && cell(cag, s2).endsWith(id(42)) && by(41).hits.length === 1 && by(42).hits.length === 1, "two alike names on one day stay apart", [by(41).hits, by(42).hits]);
const q = { type: "PTCA", ptcaNo: "9752AP333", cagNo: "9715/2026", name: "Pravan Nirmalkar", age: "63", sex: "M", date: "30/12/2026" }, f = (x) => (who(x).films || []).map((y) => y.id).join();
ok(f(q) === [id(43), id(44)].join(), "a PTCA not saved yet has its CAG's film and its own", who(q));
ok(f(Object.assign({}, q, { name: "Kailasnath Deshmane", cagNo: "" })) === "", "not under a name with nothing in common", who(Object.assign({}, q, { name: "Kailasnath Deshmane", cagNo: "" })));
ok(f(Object.assign({}, q, { ptcaNo: "9753AP834" })) === id(43), "nor another patient's film by a misread number");
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
