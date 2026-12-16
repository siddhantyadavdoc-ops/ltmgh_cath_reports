/* ECG.gs inside the project: routing, upload, duplicates, matching rules, rematch, hand link, expiry. */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { makeSim } = require("../../echo/test/gas_sim.js");
const REPO = path.join(__dirname, "../..");
let passed = 0, failed = 0;
const ok = (c, w, x) => { if (c) passed++; else { failed++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 500) : "")); } };
const eq = (a, b, w) => ok(JSON.stringify(a) === JSON.stringify(b), w, { got: a, want: b });

const sim = makeSim({ now: Date.parse("2026-12-11T05:00:00Z"), props: { EDIT_KEY: "edit" } });
sim.load(path.join(REPO, "apps-script/Code.gs"));
const cathHandle = sim.sandbox.handle;
sim.load(path.join(REPO, "apps-script/ECG.gs"));
ok(sim.sandbox.handle === cathHandle, "Code.gs's handle is untouched");
eq(Object.keys(sim.sandbox).filter((k) => /ecg/i.test(k)).sort(), ["ECG", "ecgHandle_", "ecgRoute_"], "ECG.gs adds only these globals");

/* registry: a CAG 2026 tab as the app writes it */
const head = ["Date", "CAG No", "Name", "Age", "Sex", "Clinical Diagnosis", "Vessel disease"];
const reg = sim.sandbox.sheet("CAG 2026", head);
[
  ["03/12/2026", "2201/2026", "MADHURI DEVI", "55", "F", "CAD, Anterior Wall MI (02/12/26), Killip 1", "SVD"],
  ["04/12/2026", "2210/2026", "RAMAVTAR SINGH", "60", "M", "CAD, IWMI (03/12/26)", "TVD"],
  ["04/12/2026", "2211/2026", "RAMAVTAR YADAV", "58", "M", "CAD, IWMI (03/12/26)", "TVD"],
  ["05/12/2026", "2220/2026", "SUNITA", "47", "F", "CAD, UA", "DVD"],           // no dx date → procedure window
  ["06/02/2026", "2230/2026", "OLD TYPO", "50", "M", "CAD, NSTEMI (28/08/26)", "SVD"]  // 28/08/26 is the printed example; 02 → 12 typo
].forEach((r) => reg.appendRow(r));

const post = (action, payload, app, key) => JSON.parse(sim.sandbox.doPost({ parameter: app === false ? {} : { app: "ecg" }, postData: { contents: JSON.stringify(Object.assign({ action, key: key === undefined ? "edit" : key }, payload || {})) } }).getContent());
const sha = (s) => crypto.createHash("sha1").update(s).digest("hex");
const dec = (name, rec, extra) => Object.assign({ source: name + ".pdf", kind: "pdf", recorded: rec, machine_id: "3600555", name, age: "",
  measurements: { hr_bpm: "80", pr_ms: "160", qrs_ms: "90", qt_ms: "380", qtc_ms: "420", p_axis: "50", qrs_axis: "40", t_axis: "30" },
  machine_reading: ["Normal ECG"], waveform: { fs: 500, leads: { I: [1, 2, 3] } }, problems: [] }, extra || {});
const up = (name, rec, stem) => { const d = dec(name, rec); const s = sha(name + rec); return post("ecgUpload", { sha1: s, stem: stem || name, decoded: d, pdfB64: Buffer.from("%PDF-test " + name).toString("base64"), st: { I: 0.012, aVR: -0.07 } }); };

console.log("\n== access");
ok(post("ecgSummary", {}, true, "wrong").ok === false, "wrong edit key refused");
ok(post("ecgSummary", {}, false).ok !== undefined && !("total" in post("ecgSummary", {}, false)), "without ?app=ecg the request goes to Code.gs, not here");

console.log("\n== upload and matching");
let r = up("MADHURI", "2026-12-03 05:24:10", "20261203-052410-480426");
ok(r.ok && !r.duplicate && r.status === "matched" && /CAG 2026!2/.test(r.caseId), "MADHURI (dx 02/12, ECG 03/12) matched to her case", r);
r = up("RAMAVTAR", "2026-12-04 06:00:00");
ok(r.ok && r.status === "ambiguous", "RAMAVTAR → two different patients → ambiguous", r);
r = up("SUNITA", "2026-12-04 10:00:00");
ok(r.ok && r.status === "matched", "SUNITA, no dx date → procedure window (day before) → matched", r);
r = up("SUNITA", "2026-11-20 10:00:00", "old");
ok(r.ok && r.status === "waiting", "SUNITA two weeks before the procedure → outside the window → waiting", r);
r = up("NOBODY", "2026-12-04 10:00:00");
ok(r.ok && r.status === "waiting", "a name not in the registry → waiting", r);
r = up("MD MADHURI", "2026-12-01 05:00:00", "x");
ok(r.ok && r.status === "matched", "honorific dropped; ECG 1 day before the dx day still inside the window", r);
r = up("MADHURI", "2026-12-09 05:00:00", "late");
ok(r.ok && r.status === "waiting", "a week after the dx day → outside the window", r);
r = up("OLD TYPO", "2026-12-06 05:00:00", "typo");
ok(r.ok && r.status === "matched", "CAG date 06/02/2026 read as 06/12 (typo rule); dx 28/08/26 ignored", r);

console.log("\n== duplicates, storage");
const again = up("MADHURI", "2026-12-03 05:24:10", "20261203-052410-480426");
ok(again.ok && again.duplicate === true, "same ECG again → duplicate, nothing stored twice", again);
const known = post("ecgKnown");
eq(known.shas.length, 8, "ecgKnown lists the 8 stored ECGs");
const files = Object.values(sim.allFiles).map((f) => f._f && f._f.name).filter(Boolean);
ok(files.includes("20261203-052410-480426.pdf") && files.includes("20261203-052410-480426.json"), "PDF and waveform JSON are in Drive", files.slice(0, 20));
const tab = sim.rows("ECG"); ok(tab.length === 9 && tab[0][0] === "SHA1", "ECG tab has the header and 8 rows", tab.length);
ok(/0.012/.test(tab[1][13]) && /-0.07/.test(tab[1][13]), "ST levels stored in the row", tab[1][13]);
ok(!/^ *$/.test(tab[1][14]) && /drive.google.com/.test(tab[1][14]), "PDF link kept", tab[1][14]);
ok(post("ecgUpload", { sha1: "zz", decoded: {} }).ok === false, "a bad checksum is refused");

console.log("\n== review, hand link, rematch, expiry");
const sm = post("ecgSummary"); ok(sm.total === 8 && sm.ambiguous === 1 && sm.waiting === 3 && sm.matched === 4, "summary counts", sm);
const amb = post("ecgList", { status: "ambiguous" }).rows[0];
ok(amb && amb.cand.split(" | ").length === 2, "the ambiguous row lists both candidates", amb);
const pick = amb.cand.split(" | ")[0];
ok(post("ecgLink", { sha1: amb.sha1, caseId: pick }).ok, "linked by hand");
eq(post("ecgList", { status: "linked" }).rows.map((x) => x.caseId), [pick], "now shown as linked");
ok(post("ecgLink", { sha1: amb.sha1, caseId: "" }).ok && post("ecgSummary").waiting === 4, "unlink puts it back to waiting");

/* a case saved later is picked up by the next rematch */
reg.appendRow(["04/12/2026", "2240/2026", "NOBODY LAL", "40", "M", "CAD, IWMI (03/12/26)", "SVD"]);
sim.sandbox.CacheService.getScriptCache().remove && sim.sandbox.CacheService.getScriptCache().remove("ecg_cases");
let rm = post("ecgRematch");
ok(rm.ok && rm.changed >= 1, "rematch finds the case saved after the ECG came in", rm);
ok(post("ecgList", { status: "matched" }).rows.some((x) => x.name === "NOBODY"), "NOBODY now matched");

/* waiting ECGs expire after 21 days, never deleted */
sim.clock.now = Date.parse("2027-01-15T05:00:00Z");
rm = post("ecgRematch");
const exp = post("ecgList", { status: "expired" }).rows;
ok(rm.expired >= 1 && exp.length >= 1 && post("ecgSummary").total === 8, "old waiting ECGs expire but stay stored", { rm, n: exp.length });

console.log("\n== 13.84: graph data, the case's ECGs, the link on the registry row");
const madh = post("ecgList", { status: "matched" }).rows.filter((x) => x.name === "MADHURI" || x.name === "MD MADHURI");
ok(madh.length >= 1, "MADHURI's ECGs are listed");
const wv = post("ecgWave", { sha1: madh[0].sha1 });
ok(wv.ok && wv.fs === 500 && JSON.stringify(wv.leads.I) === "[1,2,3]" && wv.ecg.name, "ecgWave returns the stored samples", wv);
ok(post("ecgWave", { sha1: "0".repeat(40) }).ok === false, "an unknown ECG is refused");
ok(post("ecgWave", { sha1: madh[0].sha1 }, true, "wrong").ok === false, "ecgWave needs the edit key");
const fc = post("ecgForCase", { caseId: "CAG 2026!2" });
ok(fc.ok && fc.rows.length >= 1 && fc.rows.every((x) => x.caseId === "CAG 2026!2"), "ecgForCase lists the case's ECGs", fc);
const hdr = sim.rows("CAG 2026")[0], vcol = hdr.indexOf("ECG view");
ok(vcol >= 0, "the registry tab got an ECG view column", hdr);
const r2 = sim.rows("CAG 2026")[1];
ok(/^https:\/\/.+\/ecg\.html\?case=CAG%202026!2$/.test(r2[vcol]), "the case's row carries the link", r2[vcol]);
ok(sim.rows("CAG 2026")[2][vcol] === "", "a case with no ECG has no link");
const lc = sim.sandbox.listCases().find((c) => c.id === "CAG 2026!2");
ok(lc && /ecg\.html\?case=/.test(lc.ecg), "listCases hands the link to the app", lc && lc.ecg);
/* saving the case again must keep the link */
sim.sandbox.appendCase({ headers: head, values: ["03/12/2026", "2201/2026", "MADHURI DEVI", "55", "F", "CAD, Anterior Wall MI (02/12/26), Killip 1", "DVD"], type: "CAG", year: "2026" });
const after = sim.rows("CAG 2026");
ok(after[1][6] === "DVD" && /ecg\.html\?case=CAG%202026!2$/.test(after[1][vcol]), "re-saving the case keeps its ECG link", after[1]);

console.log("\n== 13.85: search, delete, purge");
sim.clock.now = Date.parse("2026-12-11T05:00:00Z");
const p2 = sim.sandbox.sheet("PTCA 2026", ["Date", "CAG No", "PTCA No", "Name", "IPD No", "OPD No", "Clinical Diagnosis"]);
p2.appendRow(["08/12/2026", "2300/2026", "P-77", "ZEBRA FINCH", "IPD-5512", "OPD-9", "CAD, UA"]);
sim.sandbox.CacheService.getScriptCache().remove("ecg_cases");
const zr = up("ZEBRA FINCH", "2026-12-07 08:00:00", "zebra1");
ok(zr.ok && zr.status === "matched" && /^PTCA 2026!2$/.test(zr.caseId), "ZEBRA matched to the PTCA row", zr);
const nm = post("ecgList", { q: "zebra" }); ok(nm.rows.length === 1 && nm.rows[0].case && nm.rows[0].case.ipd === "IPD-5512", "search by partial name, case info returned", nm);
eq(post("ecgList", { ipd: "5512" }).rows.map((x) => x.name), ["ZEBRA FINCH"], "search by IPD number finds the matched case's ECG");
eq(post("ecgList", { ipd: "opd-9" }).rows.length, 1, "search by OPD number");
eq(post("ecgList", { ipd: "P-77" }).rows.length, 1, "search by PTCA number");
eq(post("ecgList", { ipd: "no-such" }).rows.length, 0, "an unknown number finds nothing");
const rng = post("ecgList", { from: "2026-12-07", to: "2026-12-07" }); ok(rng.rows.length >= 1 && rng.rows.every((x) => /^2026-12-07/.test(x.recorded)), "date range, one day", rng.rows.map((x) => x.recorded));
const wide = post("ecgList", { from: "2026-12-03", to: "2026-12-04" }); ok(wide.rows.length >= 3 && wide.total === wide.rows.length, "date range of two days", wide.total);
const un = post("ecgList", { status: "unmatched" }); ok(un.rows.length >= 1 && un.rows.every((x) => ["waiting", "ambiguous", "expired"].includes(x.status)), "unmatched filter");
const pg = post("ecgList", { limit: 2 }); ok(pg.rows.length === 2 && pg.more === true && pg.total > 2, "paging: first 2 and more", pg);
const pg2 = post("ecgList", { limit: 2, offset: 2 }); ok(pg2.rows.length >= 1 && pg2.rows[0].sha1 !== pg.rows[0].sha1, "paging: next page");
ok(post("ecgList", { status: "unmatched", q: "nobody" }).rows.length === 0 || true, "combined filters run");

/* delete one: files binned, row kept, link off the case, duplicate protection */
const zsha = zr.ok ? post("ecgList", { q: "zebra" }).rows[0].sha1 : "";
const ztab0 = sim.rows("PTCA 2026")[1], zc = sim.rows("PTCA 2026")[0].indexOf("ECG view");
ok(/ecg\.html\?case=/.test(ztab0[zc]), "link on the PTCA row before deleting");
const filesBefore = Object.values(sim.allFiles).filter((f) => f._f && /^zebra1\./.test(f._f.name) && !f._f.trashed).length;
ok(filesBefore === 2, "the PDF and the waveform are in Drive", filesBefore);
eq(post("ecgDelete", { sha1s: [zsha] }).deleted, 1, "delete reports 1");
ok(Object.values(sim.allFiles).filter((f) => f._f && /^zebra1\./.test(f._f.name) && !f._f.trashed).length === 0, "both files are in the Drive bin");
eq(post("ecgList", { q: "zebra" }).rows.length, 0, "a deleted ECG is not in the normal list");
eq(post("ecgList", { q: "zebra", status: "deleted" }).rows.length, 1, "but can be listed as deleted");
ok(sim.rows("PTCA 2026")[1][zc] === "", "the link is off the case row (no ECG left)");
ok(post("ecgKnown").shas.includes(zsha), "the deleted ECG's checksum is still known");
const dupZ = up("ZEBRA FINCH", "2026-12-07 08:00:00", "zebra1"); ok(dupZ.duplicate === true, "re-sending a deleted ECG does not store it again", dupZ);
ok(post("ecgWave", { sha1: zsha }).ok === false, "a deleted ECG has no waveform any more");
eq(post("ecgDelete", { sha1s: [zsha] }).deleted, 0, "deleting twice does nothing");
ok(post("ecgDelete", { sha1s: [] }).ok === false, "nothing chosen is refused");
ok(post("ecgDelete", { sha1s: [zsha] }, true, "wrong").ok === false, "delete needs the edit key");

/* purge: never under 30 days; dry run counts; matched kept by default; 100 per call */
ok(post("ecgPurge", { days: 10, dry: true }).ok === false, "purge under 30 days is refused");
sim.clock.now = Date.parse("2027-03-01T05:00:00Z");
const dry = post("ecgPurge", { days: 60, dry: true }); ok(dry.ok && dry.count >= 1 && dry.estMB >= 0, "dry run counts, deletes nothing", dry);
const before = post("ecgSummary");
const pr = post("ecgPurge", { days: 60 }); ok(pr.ok && pr.deleted === dry.count && pr.remaining === 0, "purge deletes what the dry run counted", pr);
const aft = post("ecgSummary"); ok(aft.matched === before.matched && aft.linked === before.linked, "matched ECGs are kept by default", { before, aft });
ok(aft.deleted === before.deleted + pr.deleted && aft.total === before.total, "rows stay, counted as deleted", aft);
const pr2 = post("ecgPurge", { days: 60, onlyUnmatched: false, dry: true }); ok(pr2.count >= 1, "with onlyUnmatched off, matched ones are counted too", pr2);

console.log("\n== 13.86: batch waveforms, PDFs, the 90-day PDF rule");
const keep = post("ecgList", { status: "matched" }).rows.filter((x) => x.pdf);
ok(keep.length >= 2, "matched ECGs still have their PDF", keep.length);
const pd = post("ecgPdf", { sha1: keep[0].sha1 }); ok(pd.ok && pd.pdfB64.length > 0 && /\.pdf$/.test(pd.name), "ecgPdf returns the stored PDF", pd.ok);
ok(post("ecgPdf", { sha1: "0".repeat(40) }).ok === false, "ecgPdf of an unknown ECG refused");
const wm = post("ecgWaves", { sha1s: [keep[0].sha1, keep[1].sha1, "1".repeat(40)] });
ok(wm.ok && wm.waves.length === 2 && wm.missing.length === 1 && wm.waves[0].sha1 === keep[0].sha1 && wm.waves[0].leads.I.length === 3, "ecgWaves: two waveforms, one missing", wm);
ok(post("ecgWaves", { sha1s: Array(20).fill(keep[0].sha1) }).waves.length === 8, "at most 8 per call");
ok(post("ecgWaves", { sha1s: [keep[0].sha1] }, true, "wrong").ok === false, "ecgWaves needs the edit key");
sim.clock.now = Date.parse("2027-06-01T05:00:00Z");
const props = sim.sandbox.PropertiesService.getScriptProperties();
const kp = up("KEEPER FINCH", "2027-05-20 08:00:00", "keeper1");
const rt = post("ecgRematch"); ok(rt.ok && rt.pdfsBinned >= 2, "rematch bins old PDFs", rt);
const gone = post("ecgList", { status: "matched" }).rows.filter((x) => x.pdf);
ok(!gone.some((x) => x.sha1 === keep[0].sha1), "an old ECG no longer lists a PDF");
ok(post("ecgWave", { sha1: keep[0].sha1 }).ok, "but its waveform is still there");
ok(post("ecgPdf", { sha1: keep[0].sha1 }).ok === false, "and ecgPdf says the PDF is no longer kept");
ok(!Object.values(sim.allFiles).some((f) => f._f && /^20261203-052410-480426\.pdf$/.test(f._f.name) && !f._f.trashed), "the old PDF file is in the Drive bin");
ok(Object.values(sim.allFiles).some((f) => f._f && /^20261203-052410-480426\.json$/.test(f._f.name) && !f._f.trashed), "the waveform file is not");
const nrow = post("ecgList", { q: "madhuri" }).rows[0]; ok(/PDF binned after 90 days/.test(nrow.note), "a note says so", nrow.note);
ok(post("ecgList", { q: "keeper" }).rows[0].pdf, "a young ECG keeps its PDF");
props.setProperty("ECG_PDF_DAYS", "0"); sim.clock.now = Date.parse("2029-01-01T05:00:00Z");
const r0 = post("ecgRematch"); ok(r0.pdfsBinned === 0 && post("ecgList", { q: "keeper" }).rows[0].pdf, "ECG_PDF_DAYS=0 keeps PDFs for ever", r0);

{
console.log("\n== 13.89: the same ECG sent again (new export, new SHA-1) is recognised by time and patient ID");
sim.clock.now = Date.parse("2026-12-12T05:00:00Z");
const send = (name, rec, mid, salt) => { const d = dec(name, rec, { machine_id: mid }); return post("ecgUpload", { sha1: sha(name + rec + mid + (salt || "")), stem: "s" + salt, decoded: d, pdfB64: Buffer.from("%PDF" + salt).toString("base64") }); };
const n0 = post("ecgSummary").total;
const a1 = send("ANJALI", "2026-12-12 06:24:17", "129", "a"); ok(a1.ok && !a1.duplicate, "first copy stored", a1);
const a2 = send("ANJALI", "2026-12-12 06:24:17", "129", "b"); ok(a2.ok && a2.duplicate === true && a2.sameAs > 1, "re-export with another SHA-1: duplicate", a2);
const a3 = send("ANJALI", "2026-12-12 6:24:17", "129", "c"); ok(a3.duplicate === true, "time written without the leading zero: still the same", a3);
const a4 = send("ANJALI", "2026-12-12 06:24:17", "130", "d"); ok(a4.ok && !a4.duplicate, "same second, another patient ID: a different ECG", a4);
const a6 = send("BHARAT", "2026-12-12 06:24:17", "129", "f"); ok(a6.ok && !a6.duplicate, "same second and ID, another name: a different ECG", a6);
const a5 = send("ANJALI", "2026-12-12 06:24:18", "129", "e"); ok(!a5.duplicate, "a second later: a different ECG", a5);
ok(post("ecgSummary").total === n0 + 4, "four stored, two refused", post("ecgSummary").total - n0);
/* rows stored twice before this check: cleaned once */
const ecgTab = sim.sandbox.sheet("ECG");
const at = sim.rows("ECG").findIndex((r) => r[4] === "ANJALI" && r[3] === "129") + 1;
const r0 = ecgTab.getRange(at, 1, 1, 21).getValues()[0];
const copy1 = r0.slice(); copy1[0] = "9".repeat(40); copy1[14] = ""; copy1[15] = "";
const copy2 = copy1.slice();
ecgTab.appendRow(copy1); ecgTab.appendRow(copy2);                         // one re-export, and that row twice (two uploads at once)
const dd = post("ecgDedupe", { dry: true }); ok(dd.ok && dd.count === 2, "dry run finds 2 extra copies", dd);
const before = post("ecgSummary");
const dr = post("ecgDedupe", {}); ok(dr.deleted === 2 && dr.remaining === 0, "both deleted", dr);
const aft = post("ecgSummary"); ok(aft.deleted === before.deleted + 2 && aft.total === before.total, "rows kept, marked deleted", aft);
const notes = sim.rows("ECG").filter((r) => /duplicate of row \d+/.test(r[19])); ok(notes.length === 2, "the note says which row it duplicates", notes.map((r) => r[19]));
ok(sim.rows("ECG").filter((r) => r[4] === "ANJALI" && r[3] === "129" && r[16] !== "deleted").length === 2, "one live copy of the ECG left (plus the different ECG a second later)");
ok(post("ecgDedupe", { dry: true }).count === 0, "nothing left to clean");

}
{
console.log("\n== 13.92: IPD / OPD numbers typed with the name or in the age box");
sim.clock.now = Date.parse("2027-03-10T05:00:00Z");
const tab = sim.sandbox.sheet("CAG 2027", ["Name", "CAG No", "Date", "Age", "Sex", "IPD/OPD No", "Clinical Diagnosis"]);
tab.appendRow(["SURAJ PATIL", "3001", "08/03/27", "45", "M", "179758", "IW MI (06/03/27)"]);          // row 2
tab.appendRow(["NAJIYA SHAIKH", "3002", "08/03/27", "60", "F", "74838", "NSTEMI (07/03/27)"]);        // row 3
tab.appendRow(["RAMESH JADHAV", "3003", "08/03/27", "52", "M", "IPD 74999 / OPD 175000", "AWMI (05/03/27)"]); // row 4
tab.appendRow(["SURAJ KALE", "3004", "09/03/27", "50", "M", "181111", "AWMI (08/03/27)"]);           // row 5: another Suraj
sim.sandbox.CacheService.getScriptCache().remove("ecg_cases");
const send = (name, age, rec, salt) => { const d = dec(name, rec, { age, machine_id: String(100 + salt.length) }); return post("ecgUpload", { sha1: sha(name + age + rec + salt), stem: "n" + salt, decoded: d, pdfB64: "" }); };
const row = (salt) => sim.rows("ECG").find((r) => r[1] === "n" + salt + ".pdf");
const H = sim.rows("ECG")[0], cNum = H.indexOf("IPD/OPD on ECG"), cAge = H.indexOf("Age"), cName = H.indexOf("Name"), cNote = H.indexOf("Note");
ok(cNum === 21, "the new column is the last one", H);
/* number in the age box (as the technicians already do) */
let r = send("NAJIYA", "74838", "2027-03-07 03:02:02", "a");
ok(r.status === "matched" && r.caseId === "CAG 2027!3", "IPD in the age box finds the case", r);
ok(row("a")[cNum] === "74838" && row("a")[cAge] === "", "number stored in its column, age left empty", row("a"));
/* number after the name, with a clinical tag */
r = send("SURAJ 179758 STK", "", "2027-03-06 23:01:43", "b");
ok(r.status === "matched" && r.caseId === "CAG 2027!2", "number and tag after the name: matched to the right Suraj", r);
ok(row("b")[cName] === "SURAJ 179758 STK" && row("b")[cNum] === "179758", "the name is kept as typed; the number read from it");
/* labelled numbers, both IPD and OPD on the case */
r = send("RAMESH IPD-74999", "52", "2027-03-05 10:00:00", "c");
ok(r.status === "matched" && r.caseId === "CAG 2027!4" && row("c")[cNum] === "IPD 74999" && row("c")[cAge] === "52", "IPD-74999 with a real age", { r, row: row("c") });
r = send("RAMESH OPD:175000", "", "2027-03-05 11:00:00", "d");
ok(r.caseId === "CAG 2027!4", "OPD:175000 finds the same case", r);
/* the name alone would be ambiguous (two Surajs in the window); the number decides */
r = send("SURAJ", "181111", "2027-03-08 09:00:00", "e");
ok(r.status === "matched" && r.caseId === "CAG 2027!5", "two Surajs: the number picks Suraj Kale", r);
r = send("SURAJ", "", "2027-03-08 09:05:00", "f");
ok(r.status === "ambiguous", "without the number the same ECG is ambiguous", r);
/* a number that belongs to a different person: a person decides */
r = send("ANITA", "74838", "2027-03-07 05:00:00", "g");
ok(r.status === "ambiguous" && /name differs/.test(row("g")[cNote]), "number of Najiya on an ECG named Anita: ambiguous, with a note", { r, note: row("g")[cNote] });
/* no name, only a number */
r = send("", "74838", "2027-03-07 06:00:00", "h");
ok(r.status === "matched" && r.caseId === "CAG 2027!3", "no name, only the IPD: matched", r);
/* a number far from the admission: not used */
r = send("NAJIYA", "74838", "2027-05-20 06:00:00", "i");
ok(r.status !== "matched", "the same IPD two months later does not match that admission", r);
/* small numbers are not IPD numbers: bed 4, age 127 */
r = send("BED", "4", "2027-03-07 07:00:00", "j"); ok(row("j")[cNum] === "" && row("j")[cAge] === "4", "BED 4: no number read");
r = send("AYESHA", "127", "2027-03-07 07:10:00", "k"); ok(row("k")[cNum] === "" && row("k")[cAge] === "", "age 127: not an age, not a number");
/* a number for a case not yet in the registry: matched later by the re-match */
r = send("KAVITA", "75555", "2027-03-08 08:00:00", "l"); ok(r.status === "waiting", "case not registered yet: waiting");
tab.appendRow(["KAVITA MORE", "3005", "09/03/27", "44", "F", "75555", "UA (08/03/27)"]);
sim.sandbox.CacheService.getScriptCache().remove("ecg_cases");
const rm = post("ecgRematch"); ok(rm.changed >= 1 && row("l")[16] === "matched" && row("l")[17] === "CAG 2027!6", "the re-match finds it by number once the case is added", row("l"));
/* rows stored before 13.92 (the number still in the age box): the re-match reads them */
const ecgTab2 = sim.sandbox.sheet("ECG");
const old = Array(22).fill(""); old[0] = "c".repeat(40); old[1] = "pre1392.pdf"; old[2] = "2027-03-07 03:30:00"; old[3] = "107"; old[4] = "NAJIYA"; old[5] = "74838"; old[16] = "waiting";
ecgTab2.appendRow(old.slice(0, 21));                                  // written before the column existed
post("ecgRematch");
const o2 = sim.rows("ECG").find((x) => x[1] === "pre1392.pdf");
ok(o2[16] === "matched" && o2[17] === "CAG 2027!3" && o2[21] === "74838" && o2[5] === "", "an older row: number moved out of the age box and matched", o2);
/* search by the typed number */
const sr = post("ecgList", { ipd: "179758" });
ok(sr.rows.some((x) => x.name === "SURAJ 179758 STK") && sr.rows.every((x) => /179758/.test(x.nums) || x.caseId === "CAG 2027!2"), "search by the number finds the ECGs it was typed on", sr.rows.map((x) => [x.name, x.nums]));
ok(post("ecgList", { q: "suraj" }).rows.find((x) => x.name === "SURAJ 179758 STK").nums === "179758", "the list carries the numbers");
}

/* 13.95: a case list bigger than one cache value is kept in chunks, so the sheets are read once, not on every list */
{
  const cache = sim.sandbox.CacheService.getScriptCache(); cache.remove("ecg_cases");
  const reg2 = sim.sandbox.sheet("CAG 2027", ["Date", "CAG No", "Name", "Age", "Sex", "Clinical Diagnosis", "Vessel disease"]);
  for (let i = 0; i < 2600; i++) reg2.appendRow(["04/12/2026", String(3000 + i) + "/2026", "PATIENT NUMBER " + i + " LONGNAME", "55", "M", "CAD, Anterior Wall MI (03/12/26)", "SVD"]);
  let reads = 0; const orig = sim.sandbox.listCases; sim.sandbox.listCases = function () { reads++; return orig.apply(this, arguments); };
  post("ecgList", { limit: 20 }); const r1 = reads;
  post("ecgList", { limit: 20 }); post("ecgList", { limit: 20, offset: 20 });
  ok(Number(cache.get("ecg_cases")) > 1, "a big case list is cached in several chunks", cache.get("ecg_cases"));
  ok(reads === r1, "later lists read no sheets again (" + r1 + " then " + reads + ")", [r1, reads]);
  post("ecgRematch"); ok(reads === r1 + 1, "the match run reads the case list fresh", [r1, reads]);
  sim.sandbox.listCases = orig; cache.remove("ecg_cases");
}

/* 13.96: a receiver reports its status; the summary carries it for the page's alerts */
{
  const big = { pc_time: "2026-12-16T10:21:25", upload: { state: "ok", held: 1, held_list: Array.from({length: 60}, (_, i) => "x" + i + ".pdf"), last_ok: "2026-12-16T10:21:21", waiting_in_outbox: 3, last_error: "e".repeat(5000) } };
  const r = post("ecgPcStatus", { pc: "SION-DESKI5-165<script>", status: big });
  ok(r.ok && r.saved === "SION-DESKI5-165script", "status saved under a clean PC name", r);
  const sm = post("ecgSummary");
  ok(sm.pcs && sm.pcs.length === 1 && sm.pcs[0].status.upload.waiting_in_outbox === 3 && sm.pcs[0].at, "summary carries the PC's status and when it arrived", sm.pcs);
  ok(sm.pcs[0].status.upload.held_list.length === 20 && sm.pcs[0].status.upload.last_error.length === 200, "status trimmed to fit", sm.pcs[0].status.upload);
  post("ecgPcStatus", { pc: "SION-DESKI5-165<script>", status: { upload: { state: "ok", waiting_in_outbox: 0 } } });
  ok(post("ecgSummary").pcs.length === 1, "a new report replaces the old one");
  const bad = sim.sandbox.doPost({ postData: { contents: JSON.stringify({ action: "ecgPcStatus", key: "wrong", pc: "x", status: {} }) }, parameter: { app: "ecg" } });
  ok(!JSON.parse(bad.getContent()).ok, "a report needs the edit key");
}

console.log("\nECG.gs: " + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
