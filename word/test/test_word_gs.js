/* Word.gs with Code.gs in the Apps Script stand-in: the Word columns, a changed number, the training label. node word/test/test_word_gs.js */
"use strict";
const path = require("path"), { makeSim } = require("../../echo/test/gas_sim.js"), REPO = path.join(__dirname, "../..");
let pass = 0, fail = 0;
const ok = (c, w, x) => { if (c) pass++; else { fail++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 700) : "")); } };
const sim = makeSim({ now: Date.parse("2030-02-05T05:00:00Z"), props: { EDIT_KEY: "edit" } });
["Code.gs", "Audit.gs", "Billing.gs", "Word.gs"].forEach((f) => sim.load(path.join(REPO, "apps-script", f)));
const X = sim.sandbox, post = (action, o) => JSON.parse(X.doPost({ parameter: {}, postData: { contents: JSON.stringify(Object.assign({ action, key: "edit" }, o)) } }).getContent());
const save = (no, extra, orig, name) => { const f = Object.assign({ "Name": name || "ASHA TESTCASE", "CAG No": no, "Date": "01 Feb 2030", "Saved by": "Typist One" }, extra); return post("append", { type: "CAG", year: "2030", headers: Object.keys(f), values: Object.values(f), lesions: [], caseJson: JSON.stringify({ cagNo: no }), orig }); };
const list = () => post("list", {}).cases;
const orig = (no) => ({ type: "CAG", cagNo: no, name: "ASHA TESTCASE", year: "2030", id: "CAG 2030!2" });
ok(save("9001/2030").ok, "typist saves"); ok(save("9002/2030", {}, null, "RAMESH OTHER").ok, "another case");
ok(!list()[0].wordAt, "not corrected yet", list()[0]);
const W = { "Word corrected": "2030-02-05 10:30", "Word corrected by": "Dr Resident", "Word report text": "LINE 1\nLINE 2" };
let r = save("9010/2030", W, orig("9001/2030")); ok(r.ok, "resident's save, number changed", r);
let l = list(); ok(l.length === 2 && l.some((c) => c.cagNo === "9010/2030" && c.wordBy === "Dr Resident" && c.wordText === true && c.savedBy === "Typist One") && !l.some((c) => c.cagNo === "9001/2030"), "one row, moved to the new number", l);
save("9010/2030", {}, orig("9010/2030")); l = list(); const c = l.find((x) => x.cagNo === "9010/2030");
ok(c.wordBy === "Dr Resident" && c.wordText, "a later save from the app keeps the Word columns", c);
r = post("fetchCase", { id: c.id, type: "CAG", cagNo: c.cagNo }); ok((r.fields.find((f) => f[0] === "Word report text") || [])[1] === "LINE 1\nLINE 2", "the text comes back whole", r.fields);
save("9010/2030", Object.assign({}, W, { "Word report text": "" }), orig("9010/2030")); ok(!list().find((x) => x.cagNo === "9010/2030").wordText, "a later file that fits the fields clears the old text");
// the training label
const acc = "p:test1"; r = post("accLog", { id: acc, type: "CAG", no: "9010/2030", n: 10, w: 1, a: 0, changes: "blood.hb: 12 → 12.5", by: "Typist One", train: { final: { blood: { hb: "12.5" } }, scanned: { blood: { hb: "12" } }, pages: [] } }); ok(r.ok && r.train && r.train.ok, "typist's label", r);
r = post("wordLog", { accId: acc, type: "CAG", no: "9010/2030", n: 10, w: 1, a: 0, changes: "blood.hb: 12.5 → 11.5", by: "Dr Resident", typist: "Typist One", left: [{ was: "a", now: "b" }], text: "ALL", final: { blood: { hb: "11.5" } } }); ok(r.ok && r.label === true, "resident's label", r);
const label = () => JSON.parse(X.trainRoot_().getFoldersByName("p_test1").next().getFilesByName("labels.json").next().getBlob().getDataAsString("UTF-8"));
let L = label(); ok(L.scanned.blood.hb === "12" && L.typist.blood.hb === "12.5" && L.final.blood.hb === "11.5" && L.word[0].complete === false, "scanned, typed and corrected are all kept", L);
post("accLog", { id: acc, type: "CAG", no: "9010/2030", n: 10, w: 1, a: 0, changes: "", by: "Typist One", train: { final: { blood: { hb: "11.5" } }, scanned: {}, pages: [] } }); L = label(); ok(L.word && L.word.length === 1 && L.typist, "…also when the case is saved again", L);
r = post("accList", { days: 30 }); const w = r.rows.find((x) => /word/i.test(x.route)); ok(w && w.w === 1 && /\[typed by Typist One\]/.test(w.changes) && /\[not placed: 1\]/.test(w.changes) && /registry/.test(w.route), "one row on the Scan accuracy tab, outside the scan's percentages", w);
ok(JSON.parse(X.doPost({ parameter: {}, postData: { contents: JSON.stringify({ action: "wordLog", key: "wrong" }) } }).getContent()).ok === false, "needs the edit key");
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
