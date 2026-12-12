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

console.log("\nECG.gs: " + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
