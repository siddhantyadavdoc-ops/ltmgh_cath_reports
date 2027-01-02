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
// 14.35: a copy opened before the Word correction cannot put the old values back
{ const J = (hb, n) => JSON.stringify(Object.assign({ blood: { hb } }, n ? { _word: { log: Array(n).fill({ at: "2030-02-05 10:30", f: [] }) } } : {})), put = (hb, n, no) => { const f = { Name: "STALE CASE", "CAG No": no || "9031/2030", Hb: hb }; return post("append", { type: "CAG", year: "2030", headers: Object.keys(f), values: Object.values(f), lesions: [], caseJson: J(hb, n), orig: { type: "CAG", cagNo: "9031/2030", name: "STALE CASE", year: "2030" } }); };
  const hb = () => { const x = list().find((y) => /903[12]/.test(y.cagNo)); return post("fetchCase", { id: x.id, type: "CAG", cagNo: x.cagNo }).fields.find((f) => f[0] === "Hb")[1]; };
  ok(put("12.5", 0).ok && put("11.5", 1).ok, "typed, then corrected in Word"); r = put("12.5", 0); ok(r.ok === false && /NOT SAVED/.test(r.error) && String(hb()) === "11.5", "the older copy is refused, the correction stays", [r, hb()]);
  ok(put("12.5", 0, "9032/2030").ok === false, "…also under a changed number"); ok(put("11.0", 1).ok && String(hb()) === "11", "a copy that has the correction saves", hb()); ok(put("10.5", 2).ok, "a second Word file saves"); }
// files from the typing PCs
const sha = "a".repeat(40), b64 = Buffer.from("PK\x03\x04 made-up").toString("base64"), rowsW = () => X.wordRows_().rows;
r = post("wordKnown", { pc: "PC 1", shas: [sha] }); ok(r.ok && r.need.length === 1, "not there yet", r);
ok(post("wordInbox", { pc: "PC 1", sha, name: "=HYPERLINK(1).docx", b64, savedBy: "Dr K", savedAt: "2030-02-05 10:00" }).stored === true, "stored"); ok(post("wordInbox", { pc: "PC 2", sha, name: "b.docx", b64 }).known === true, "the same file from another PC is stored once");
ok(rowsW().length === 1 && rowsW()[0].name.indexOf("=") !== 0 && post("wordKnown", { shas: [sha] }).need.length === 0, "one row, no formula", rowsW());
ok(post("wordInbox", { sha: "b".repeat(40), name: "x.docx", b64: Buffer.from("hello").toString("base64") }).ok === false, "only Word files");
r = post("wordClaim", { max: 5 }); ok(r.files.length === 1 && r.pcs[0].pc === "PC 1", "claimed", r); ok(post("wordClaim", { max: 5 }).files.length === 0, "not given to two devices");
ok(post("wordFile", { sha }).b64 === b64, "the file comes back unchanged");
post("wordMark", { sha, status: "needs a person", note: "stent", by: "app" }); ok(post("wordPend", {}).files.length === 1 && post("wordClaim", { max: 0 }).wait === 1, "held for a person");
post("wordMark", { sha, status: "needs a person", note: "downloaded before version 14.14", by: "app" }); ok(post("wordClaim", { max: 5 }).files.length === 0 && post("wordClaim", { max: 5, direct: 1 }).files.length === 1, "14.34: a file held only by the older rule is given out again");
post("wordMark", { sha, status: "needs a person", note: "not surely matched to one case", by: "app" }); ok(post("wordClaim", { max: 5, direct: 1 }).files.length === 0, "any other waits");
post("wordMark", { sha, status: "done", by: "Dr" }); ok(post("wordPend", {}).files.length === 0, "done");
["wordKnown", "wordInbox", "wordClaim", "wordPend", "wordFile", "wordMark", "wordPcForget"].forEach((a) => ok(JSON.parse(X.doPost({ parameter: {}, postData: { contents: JSON.stringify({ action: a, key: "wrong", sha, status: "done", b64 }) } }).getContent()).ok === false, a + " needs the edit key"));
// is it working: each PC's sign of life, and files nobody has read
post("wordKnown", { pc: "PC 2", shas: [], info: { v: 2, folders: 3, missing: 1, refused: 0 } }); r = post("wordClaim", { max: 0 });
ok(r.pcs.length === 2 && r.pcs[0].v === 1 && r.pcs[0].missing === 0 && r.pcs[1].missing === 1 && r.pcs[1].folders === 3 && r.pcs[1].min === 0 && r.total === 1 && r.done === 1 && r.late === 0, "an old and a new program are both listed", r);
post("wordKnown", { pc: "", shas: [], info: { v: 2 } }); ok(post("wordClaim", { max: 0 }).pcs.length === 2, "Check.cmd is no sign of life");
post("wordInbox", { pc: "PC 1", sha: "c".repeat(40), name: "late.docx", b64 }); sim.advance ? sim.advance(70 * 60000) : X.Utilities.sleep(70 * 60000);
r = post("wordClaim", { max: 0 }); ok(r.late === 1 && r.queue === 1 && r.pcs[0].min === 70, "a file not read for over an hour", r);
post("wordMark", { sha: "c".repeat(40), status: "done" }); ok(post("wordClaim", { max: 0 }).late === 0, "…until it is read");
X.PropertiesService.getScriptProperties().setProperty("WORD_PCS", JSON.stringify({ "PC old": Date.now() - 5 })); ok(post("wordClaim", { max: 0 }).pcs[0].pc === "PC old", "what 14.14 kept is still understood");
ok(post("wordPcForget", { pc: "PC old" }).forgot === true && post("wordClaim", { max: 0 }).pcs.length === 0, "a PC no longer used");
// marks and the ledger
save("9020/2030", { "Hb": "11.5", "Pulse": "88" }, null, "MARKED CASE");
{ const f = { "Name": "MARKED CASE", "CAG No": "9020/2030", "Hb": "11.5", "Saved by": "T" }, q = (m) => post("append", { type: "CAG", year: "2030", headers: Object.keys(f), values: Object.values(f), lesions: [], caseJson: "{}", wordMarks: m, wordRows: m.map((x) => ["t", "CAG", "9020/2030", "MARKED CASE", x.h, "12.5", "11.5"]) });
  ok(q([{ h: "Hb", note: "typed 12.5" }, { h: "CAG No", note: "n" }]).ok, "marked save"); const sh = X.SpreadsheetApp.getActiveSpreadsheet().getSheetByName("CAG 2030") || X.sheet(X.regSheetName("CAG", "2030"), null), H = X.headersOf(sh), at = sh.getLastRow(), g = () => sh.getRange(at, H.indexOf("Hb") + 1);
  ok(/typed 12.5/.test(g().getNotes()[0][0]) && String(g().getValue()) === "11.5", "a note, and the value itself stays clean", [g().getNotes(), g().getValue()]);
  ok(q([{ h: "CAG No", note: "n" }]).ok && list().filter((c) => c.cagNo === "9020/2030").length === 1 && g().getNotes()[0][0] === "", "a mark goes when the change no longer stands; the case is still found");
  ok(X.sheet("Word changes", null).getLastRow() === 4, "every change stays on the list", X.sheet("Word changes", null).getLastRow()); }
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
