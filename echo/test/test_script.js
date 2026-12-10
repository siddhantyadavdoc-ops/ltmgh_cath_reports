/* End-to-end run of the sheet script against the simulated Sheets / Drive / Gemini. */
"use strict";
const fs = require("fs");
const path = require("path");
const { makeSim } = require("./gas_sim.js");
const A = path.join(__dirname, "assets");
const GS = path.join(__dirname, "..", "dist", "Echo" + (process.argv[2] || "13.74") + ".gs");

let failed = 0, passed = 0;
function ok(cond, what, extra) { if (cond) { passed++; } else { failed++; console.log("  ✗ " + what + (extra !== undefined ? "  →  " + JSON.stringify(extra) : "")); } }
function eq(a, b, what) { ok(JSON.stringify(a) === JSON.stringify(b), what, { got: a, want: b }); }
function section(t) { console.log("\n== " + t); }

const jpg = (n) => fs.readFileSync(path.join(A, n));
const readings = [];                                  // { needle: Buffer, json }
const reg = (file, json) => readings.push({ needle: jpg(file), json });
const front = (name, date, extra) => Object.assign({ side: "front", form: "v1", name, age: "54", sex: "M", date, m: { la: "38", ao: "28", lvidd: "48", lvids: "30", lvef: "60" } }, extra || {});
const back = (extra) => Object.assign({ side: "back", form: "v1", dop: { mv: { reg: "Mild MR" } }, pasp: "30", finalDx: ["Normal LV function", "Mild MR"], doneBy: "Dr Test" }, extra || {});
"ABCDEGHIJ".split("").forEach((w) => { reg(w + "_front.jpg", front("PATIENT " + w, "11/11/26")); reg(w + "_back.jpg", back()); });
reg("F_front_sideways.jpg", front("PATIENT F", "10/11/26"));
reg("F_back_sideways.jpg", back());
reg("other.jpg", { side: "other", why: "an ECG strip" });

function newSim(extraProps, more) {
  const sim = makeSim(Object.assign({ props: Object.assign({ GEMINI_KEY: "k", EDIT_KEY: "edit", ECHO_HALF_PRICE: "off", ECHO_WINDOW: "always" }, extraProps || {}) }, more || {}));
  sim.load(GS);
  sim.calls = [];
  sim.wholePdf = {};                                  // file name → [reading for page 1, page 2 …]
  sim.gemini = (q) => {
    sim.calls.push({ model: q.model, mime: q.mime, n: q.bytes.length, temp: q.config && q.config.temperature });
    if (sim.fault) { const f = sim.fault(q); if (f) return f; }
    if (/How many pages/.test(q.prompt)) return { pages: 2 };
    const whole = /Read ONLY page (\d+)/.exec(q.prompt);
    for (const r of readings) if (q.bytes.includes(r.needle)) {
      if (whole) { continue; }
      return r.json;
    }
    if (whole) {                                      // an unsplittable PDF sent whole: answer for the page asked
      const hits = readings.filter((r) => { try { return q.bytes.length > 0 && sim.wholeKey && true; } catch (e) { return false; } });
      const list = sim.wholeAnswers || [];
      return list[Number(whole[1]) - 1] || { side: "other" };
    }
    return { side: "other", why: "unknown test page" };
  };
  return sim;
}
function drop(sim, name, o) {
  o = o || {};
  const inbox = sim.folder("Echo scans/Echo scan uploads");
  const mime = /\.pdf$/i.test(name) ? "application/pdf" : /\.jpe?g$/i.test(name) ? "image/jpeg" : (o.mime || "application/octet-stream");
  const src = o.src || name;
  return sim.makeFile(name, o.mime || mime, sim.toSigned(fs.readFileSync(path.join(A, src))), inbox, { created: sim.clock.now - (o.ageMs == null ? 3 * 60000 : o.ageMs), owner: o.owner });
}
const scans = (sim) => sim.table("Echo scans");
const pages = (sim) => sim.table("Echo pages");

/* ------------------------------------------------------------------ */
section("setup");
let sim = newSim();
let r = sim.call("setupEchoScanner");
ok(/drive\.google\.com/.test(r.inbox), "setup returns the inbox link");
ok(sim.folder("Echo scans/Echo processed/Pages being read") && sim.folder("Echo scans/Echo processed/Scanned") && sim.folder("Echo scans/Echo processed/Originals") && sim.folder("Echo scans/Echo processed/Failed"), "sub-folders made");
eq(sim.triggers.map((t) => t.getHandlerFunction()).sort(), ["echoCheckGeminiModels", "echoTick"], "two triggers installed");
ok(sim.sheet("Echo scans") && sim.sheet("Echo pages") && sim.sheet("Echo log") && sim.sheet("Echo counters") && sim.sheet("Echo 2026"), "tabs made");
ok(JSON.parse(sim.props.ECHO_GEMINI_MODELS).shown.length >= 2, "first model check ran", sim.props.ECHO_GEMINI_MODELS);
eq(sim.call("echoModels_").read, "gemini-3.8-flash", "reads with the best Flash");

section("no prompt yet → the scanner waits");
drop(sim, "two_page_A.pdf");
r = sim.call("echoTick");
ok(r.ran && /no reading prompt/.test(r.why), "tick says it has no prompt", r);
eq(scans(sim).length, 0, "nothing scanned without a prompt");
let w = sim.api("whoami", { key: "edit" });
ok(w.ok && w.canEdit && w.v === 1 && w.scanner && w.scanner.scheduled, "whoami", w);
r = sim.api("echoPrompts", { key: "edit", prompts: { page: "READ THIS PAGE" }, appVersion: "1.0", by: "Dr A" });
ok(r.ok && r.prompts === 1, "prompt stored", r);
ok(!sim.api("echoPrompts", { key: "wrong", prompts: { page: "x" } }).ok, "prompt refused without the edit key");

section("a 2-page PDF becomes one case with an echo number");
r = sim.call("echoTick");
ok(r.ran && r.read === 2 && r.cases === 1, "2 pages read, 1 case", r);
let s = scans(sim);
eq(s.length, 1, "one case row");
eq(s[0]["Echo No"], "E-111126-001", "echo number from the sheet's date");
eq([s[0].Status, s[0].Name, s[0].Age, s[0].Sex, s[0]["Study date"], s[0].Pairing], ["scanned", "PATIENT A", "54", "M", "11/11/26", "one 2-page PDF"], "case fields");
eq(JSON.parse(s[0].Problems), [], "a clean 2-page PDF has no notes");
ok(JSON.parse(s[0]["Front reading"]).m.lvef === "60" && JSON.parse(s[0]["Back reading"]).pasp === "30", "readings stored");
eq(pages(sim).length, 0, "the queue is empty again");
eq(sim.filesIn(sim.folder("Echo scans/Echo scan uploads")), [], "inbox emptied");
eq(sim.filesIn(sim.folder("Echo scans/Echo processed/Originals")), ["two_page_A.pdf"], "the PDF is kept in Originals");
eq(sim.filesIn(sim.folder("Echo scans/Echo processed/Scanned/2026-11")), ["E-111126-001 PATIENT A back.jpg", "E-111126-001 PATIENT A front.jpg"], "pages named by echo number");
ok(sim.calls.every((c) => c.mime === "image/jpeg"), "each page went to Gemini as its own JPEG", sim.calls);
ok(!sim.props.ECHO_PENDING, "nothing pending");
const idle0 = sim.fetched.length;
r = sim.call("echoTick");
ok(!r.ran && r.why === "nothing to do" && sim.fetched.length === idle0, "an idle tick leaves at once", r);

section("back-first PDF, a stack of three patients, a sideways scan");
drop(sim, "reversed_B.pdf", { ageMs: 5 * 60000 });
drop(sim, "bulk_CDE.pdf", { ageMs: 4 * 60000 });
drop(sim, "rotated_F.pdf", { ageMs: 3 * 60000 });
sim.calls.length = 0;
r = sim.call("echoTick");
ok(r.read === 10 && r.cases === 5, "10 pages → 5 cases", r);
s = scans(sim);
eq(s.map((x) => x["Echo No"] + " " + x.Name), ["E-111126-001 PATIENT A", "E-111126-002 PATIENT B", "E-111126-003 PATIENT C", "E-111126-004 PATIENT D", "E-111126-005 PATIENT E", "E-101126-001 PATIENT F"], "numbers follow the order of upload, per study date");
ok(/back side came first/.test(s[1].Pairing), "back-first PDF paired the other way round", s[1].Pairing);
ok(/pages 1–2 of bulk_CDE.pdf/.test(s[2].Pairing) && /pages 5–6/.test(s[4].Pairing), "stack paired in order", [s[2].Pairing, s[4].Pairing]);
ok(JSON.parse(s[2].Problems).some((p) => /order in the upload/.test(p)), "a stack on the old form is flagged for a look", s[2].Problems);
ok(sim.calls.filter((c) => c.mime === "application/pdf").length === 2, "the sideways pages went as their own one-page PDFs", sim.calls.map((c) => c.mime));
eq(sim.filesIn(sim.folder("Echo scans/Echo processed/Scanned/2026-11")).filter((n) => /PATIENT F/.test(n)), ["E-101126-001 PATIENT F back.pdf", "E-101126-001 PATIENT F front.pdf"], "one-page PDFs filed");
eq(sim.table("Echo counters").map((c) => c.Date + "=" + c["Last number"]), ["2026-11-11=5", "2026-11-10=1"], "counters per day (as text)");

section("photos: paired once the upload has gone quiet; a lone front; not a proforma");
drop(sim, "G_front.jpg", { ageMs: 150000 });
drop(sim, "G_back.jpg", { ageMs: 140000 });
r = sim.call("echoTick");
ok(r.read === 2 && r.cases === 0, "photos read but not paired yet", r);
eq(pages(sim).map((p) => p.Status + ":" + p.Side), ["read:front", "read:back"], "they wait in the queue");
ok(sim.props.ECHO_PENDING === "1", "pending flag set");
sim.advance(4 * 60000);
r = sim.call("echoTick");
ok(r.ran && r.cases === 1, "paired after the quiet gap", r);
s = scans(sim);
eq([s[6]["Echo No"], s[6].Name, s[6].Pairing], ["E-111126-006", "PATIENT G", "two photos, in file-name order (back side came first)"], "photo case (G_back.jpg sorts before G_front.jpg)");
ok(Buffer.from(sim.api("echoPageFile", { caseId: s[6]["Case id"], side: "front" }).b64, "base64").equals(jpg("G_front.jpg")), "and the front is still the front");
drop(sim, "H_front.jpg", { ageMs: 10 * 60000 });
drop(sim, "other.jpg", { ageMs: 10 * 60000 });
drop(sim, "notes.txt", { ageMs: 10 * 60000, src: "other.jpg", mime: "text/plain" });
r = sim.call("echoTick");
s = scans(sim);
ok(s.length === 8 && s[7].Name === "PATIENT H" && JSON.parse(s[7].Problems).some((p) => /BACK side/.test(p)), "front-only case made and flagged", s[7] && s[7].Problems);
let pg = pages(sim);
eq(pg.map((p) => p.Status + "|" + p["Source name"]).sort(), ["failed|notes.txt", "other|other.jpg"], "the ECG and the text file sit in the failed list");
ok(/not a photo or a PDF/.test(pg.filter((p) => p["Source name"] === "notes.txt")[0].Error), "reason recorded for the text file");
eq(sim.filesIn(sim.folder("Echo scans/Echo processed/Failed")), ["notes.txt"], "text file moved to Failed");

section("a PDF the parser cannot cut (object streams) is read whole, page by page");
sim.wholeAnswers = [front("PATIENT I", "11/11/26"), back()];
drop(sim, "objstm_A.pdf");
sim.calls.length = 0;
r = sim.call("echoTick");
s = scans(sim);
ok(r.cases === 1 && s[8].Name === "PATIENT I" && s[8]["Echo No"] === "E-111126-008", "whole-PDF case", [r, s[8] && s[8].Name, s[8] && s[8]["Echo No"]]);
ok(/#1$/.test(s[8]["Front file"]) && /#2$/.test(s[8]["Back file"]), "page numbers kept with the file", [s[8]["Front file"], s[8]["Back file"]]);
ok(sim.calls.length === 3 && sim.calls[0].model === "gemini-3.5-flash-lite", "one small-model call for the page count, then two reads", sim.calls);

section("lists and page images");
let L = sim.api("echoList", {});
ok(L.ok && L.cases.length === 9 && L.pages.length === 2, "list", { cases: L.cases && L.cases.length, pages: L.pages && L.pages.length });
eq(L.cases[0].echoNo, "E-111126-008", "newest first");
const caseA = L.cases.filter((c) => c.name === "PATIENT A")[0];
let C = sim.api("echoCase", { caseId: caseA.caseId });
ok(C.found && C.front.name === "PATIENT A" && C.back.finalDx.length === 2 && /scanned/.test(C.log), "one case, complete", C.log);
let img = sim.api("echoPageFile", { caseId: caseA.caseId, side: "back" });
ok(img.ok && img.mime === "image/jpeg" && Buffer.from(img.b64, "base64").equals(jpg("A_back.jpg")), "the back page comes back byte for byte");
img = sim.api("echoPageFile", { caseId: s[8]["Case id"], side: "back" });
ok(img.ok && img.mime === "application/pdf" && img.page === 2, "a whole-PDF page says which page to show", { mime: img.mime, page: img.page });
const stray = sim.makeFile("private.jpg", "image/jpeg", [1, 2, 3], sim.root);
const frontWas = scans(sim)[0]["Front file"];
sim.sheet("Echo scans").getRange(2, 13).setNumberFormat("@").setValue(stray.getId());
ok(!sim.api("echoPageFile", { caseId: caseA.caseId, side: "front" }).ok, "a file outside the scanner's folders is never handed out");
sim.sheet("Echo scans").getRange(2, 13).setValue(frontWas);

section("saving to the registry");
const H = ["Echo No", "Date", "Name", "Age", "Sex", "IPD No", "OPD No", "LA (mm)", "LVEF (%)", "MV MG (mmHg)", "MV area (cm2)", "Final diagnosis"];
const T = ["t", "t", "t", "n", "t", "t", "t", "n", "n", "n", "n", "t"];
const vals = (o) => H.map((h) => (o[h] == null ? "" : o[h]));
r = sim.api("regSave", { key: "edit", caseId: caseA.caseId, headers: H, types: T, by: "Dr Resident", dateIso: "2026-11-11",
  values: vals({ "Date": "11/11/26", "Name": "PATIENT A", "Age": "54", "Sex": "M", "IPD No": "0012345", "LA (mm)": "38", "LVEF (%)": "55-60", "MV MG (mmHg)": "10-12", "MV area (cm2)": "0.9", "Final diagnosis": "RHD\nSevere MS" }) });
ok(r.ok && r.echoNo === "E-111126-001" && !r.replaced && r.edits === 0, "first save", r);
let R = sim.table("Echo 2026");
eq(R.length, 1, "one registry row");
eq([R[0]["Echo No"], R[0].Date, R[0]["IPD No"], R[0]["LA (mm)"], R[0]["LVEF (%)"], R[0]["MV MG (mmHg)"], R[0]["MV area (cm2)"], R[0]["Final diagnosis"]],
   ["E-111126-001", "11/11/26", "0012345", "38", "55-60", "10-12", "0.9", "RHD\nSevere MS"], "values kept exactly (no date or number mangling)");
const raw = sim.sheet("Echo 2026").getRange(2, 1, 1, H.length).getValues()[0];
ok(typeof raw[7] === "number" && raw[7] === 38 && typeof raw[10] === "number" && typeof raw[8] === "string" && typeof raw[9] === "string" && typeof raw[1] === "string" && typeof raw[5] === "string", "numbers are numbers, ranges / dates / ids are text", raw.map((v) => typeof v));
eq([R[0]["Checked by"], R[0]["Saved by"], R[0].Edits, R[0]["Scan case id"]], ["Dr Resident", "Dr Resident", "0", caseA.caseId], "who checked it");
ok(/drive\.google\.com\/file/.test(R[0]["Front page"]) && R[0]["Read by"] === "Gemini 3.8 Flash", "scan details travel with the row", [R[0]["Front page"], R[0]["Read by"]]);
eq(scans(sim)[0].Status, "saved", "the scan row is marked saved");
r = sim.api("regSave", { key: "edit", echoNo: "E-111126-001", headers: H, types: T, by: "Dr Senior", dateIso: "2026-11-11", source: "word",
  values: vals({ "Date": "11/11/26", "Name": "PATIENT A", "Age": "54", "Sex": "M", "IPD No": "0012345", "LA (mm)": "40", "LVEF (%)": "55", "Final diagnosis": "RHD\nSevere MS\nMild AR" }) });
ok(r.ok && r.replaced && r.edits === 1, "a later correction replaces the row", r);
R = sim.table("Echo 2026");
eq([R.length, R[0]["LA (mm)"], R[0]["LVEF (%)"], R[0]["Checked by"], R[0]["Saved by"], R[0].Edits], [1, "40", "55", "Dr Resident", "Dr Senior", "1"], "updated in place, first checker kept");
ok(/edited Word file read back by Dr Senior/.test(R[0]["Last change"]) && R[0]["Scan case id"] === caseA.caseId, "the change is described; scan details survive an edit", R[0]["Last change"]);
ok(!sim.api("regSave", { key: "", headers: H, values: vals({}) }).ok, "saving refused without the edit key");

section("the number follows a date corrected before the first save");
const caseF = L.cases.filter((c) => c.name === "PATIENT F")[0];
r = sim.api("regSave", { key: "edit", caseId: caseF.caseId, headers: H, types: T, by: "Dr R", dateIso: "2026-11-11", values: vals({ "Date": "11/11/26", "Name": "PATIENT F" }) });
ok(r.ok && r.renumberedFrom === "E-101126-001" && r.echoNo === "E-111126-009", "renumbered into the right day", r);
eq(sim.table("Echo counters").map((c) => c.Date + "=" + c["Last number"]), ["2026-11-11=9", "2026-11-10=0"], "the unused number went back");
r = sim.api("regSave", { key: "edit", echoNo: "E-111126-009", headers: H, types: T, by: "Dr R", dateIso: "2026-11-12", values: vals({ "Date": "12/11/26", "Name": "PATIENT F" }) });
ok(r.ok && r.echoNo === "E-111126-009" && !r.renumberedFrom, "once saved, the number is fixed even if the date is edited", r);
r = sim.api("regSave", { key: "edit", headers: H, types: T, by: "Dr R", dateIso: "2026-11-11", values: vals({ "Date": "11/11/26", "Name": "Patient A" }) });
ok(r.ok && r.echoNo === "E-111126-010" && r.dupes.indexOf("E-111126-001") >= 0, "a report typed by hand gets a number; same name + date is pointed out", r);

section("finding reports");
r = sim.api("regSearch", { q: "patient f" });
ok(r.ok && r.cases.length === 1 && r.cases[0].echoNo === "E-111126-009", "search by name", r.cases);
r = sim.api("regSearch", { q: "0012345" });
ok(r.cases.length === 1 && r.cases[0].name === "PATIENT A" && r.cases[0].dx.indexOf("Severe MS") > 0, "search by IPD number", r.cases);
r = sim.api("regSearch", {});
eq(r.cases.map((c) => c.echoNo), ["E-111126-010", "E-111126-009", "E-111126-001"], "latest first");
r = sim.api("regGet", { echoNo: "E-111126-001" });
ok(r.found && r.fields.filter((f) => f[0] === "LA (mm)")[0][1] === "40" && r.caseId === caseA.caseId, "one report's fields", r.fields && r.fields.slice(0, 4));
r = sim.api("regDay", { date: "11/11/26" });
eq(r.cases.map((c) => c.echoNo), ["E-111126-001", "E-111126-010"], "a day's reports");
img = sim.api("echoPageFile", { echoNo: "E-111126-001", side: "front" });
ok(img.ok && img.b64 && Buffer.from(img.b64, "base64").equals(jpg("A_front.jpg")), "a saved report's page image by echo number");

section("draft, opened, dismiss, read again");
const caseB = L.cases.filter((c) => c.name === "PATIENT B")[0];
r = sim.api("echoDraft", { key: "edit", caseId: caseB.caseId, draft: "{\"name\":\"B edited\"}", ms: 123, by: "Dr R" });
ok(r.ok && r.draftBy === "Dr R", "draft saved", r);
ok(sim.api("echoCase", { caseId: caseB.caseId }).draft === "{\"name\":\"B edited\"}", "draft comes back");
ok(sim.api("echoMark", { key: "edit", caseId: caseB.caseId, mark: "opened", by: "Dr R" }).marked, "opened");
readings.unshift({ needle: jpg("B_front.jpg"), json: front("PATIENT B CORRECTED", "11/11/26") });
r = sim.api("echoRetry", { key: "edit", caseId: caseB.caseId });
ok(r.ok && r.retried && r.pages === 2, "queued to be read again", r);
eq(scans(sim).filter((x) => x["Case id"] === caseB.caseId)[0].Status, "rereading", "status while it waits");
r = sim.api("echoRunNow", { key: "edit", caseId: caseB.caseId });
ok(r.ok && r.cases === 1, "read again on request", r);
let b2 = scans(sim).filter((x) => x["Case id"] === caseB.caseId)[0];
eq([b2["Echo No"], b2.Name, b2.Status, b2.Draft, b2.Pairing], ["E-111126-002", "PATIENT B CORRECTED", "scanned", "", "read again"], "same row, same number, new reading, draft cleared");
eq(scans(sim).length, 9, "no extra case row");
eq(pages(sim).filter((p) => /~r$/.test(p["Page id"])).length, 0, "re-read rows left the queue");
readings.shift();
const pOther = pages(sim).filter((p) => p.Status === "other")[0];
ok(sim.api("echoMark", { key: "edit", pageId: pOther["Page id"], mark: "dismissed" }).marked && pages(sim).length === 1, "a failed page can be cleared from the list");
ok(sim.api("echoMark", { key: "edit", caseId: L.cases.filter((c) => c.name === "PATIENT H")[0].caseId, mark: "dismissed" }).marked, "a case can be dismissed");
ok(sim.api("echoList", {}).cases.every((c) => c.name !== "PATIENT H"), "dismissed cases leave the list");

section("pages uploaded from the app");
const gid = "20261111-110000-ab12";
r = sim.api("echoUpload", { key: "edit", group: gid, seq: 1, name: "front.jpg", mime: "image/jpeg", b64: jpg("J_front.jpg").toString("base64") });
ok(r.ok && r.pageId, "page 1 uploaded", r);
r = sim.call("echoTick");
ok(pages(sim).filter((p) => p.Status === "held").length === 1, "a half-finished upload is not read");
r = sim.api("echoUpload", { key: "edit", group: gid, seq: 2, name: "back.jpg", mime: "image/jpeg", b64: jpg("J_back.jpg").toString("base64"), last: true });
ok(r.ok && r.queued === 2, "last page releases the pair", r);
r = sim.api("echoRunNow", { key: "edit", group: "u:" + gid });
ok(r.ok && r.cases === 1 && r.made[0].name === "PATIENT J", "read at once and returned to the app", r);
eq(scans(sim).filter((x) => x.Name === "PATIENT J")[0].Pairing, "uploaded from the app", "pairing noted");

section("limits: a per-minute 429 moves to the next model; a daily one rests the model");
sim = newSim(); sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
drop(sim, "two_page_A.pdf");
let hit = 0;
sim.fault = (q) => (q.model === "gemini-3.8-flash" && hit++ === 0 ? { code: 429, body: JSON.stringify({ error: { message: "Quota exceeded for metric: generate_content_free_tier_requests, limit: 250 GenerateRequestsPerDayPerProjectPerModel-FreeTier" } }) } : null);
r = sim.call("echoTick");
ok(r.read === 2 && r.cases === 1, "the case is still read", r);
let st = sim.api("echoStatus", {});
ok(st.resting.length === 1 && st.resting[0].model === "gemini-3.8-flash" && /daily limit/.test(st.last429), "the model rests until Google's reset", { resting: st.resting, last429: st.last429 });
ok(/Flash-Lite|Pro/.test(scans(sim)[0]["Read by"]) || JSON.parse(scans(sim)[0]["Read by"]).front !== "gemini-3.8-flash", "another model read the pages", scans(sim)[0]["Read by"]);
sim.fault = () => ({ code: 429, body: "RESOURCE_EXHAUSTED GenerateRequestsPerMinutePerProjectPerModel retryDelay: \"20s\"" });
drop(sim, "reversed_B.pdf");
r = sim.call("echoTick");
ok(r.ran && r.cases === 0 && /limit/.test(r.why), "every model limited: the run stops and says why", r);
eq(pages(sim).map((p) => p.Status), ["queued", "queued"], "the pages wait");
sim.fault = null; sim.advance(3 * 60000);
r = sim.call("echoTick");
ok(r.cases === 1, "and are read once the limit has passed", r);

section("a temporary fault is retried on later runs, then given up");
sim = newSim(); sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
drop(sim, "two_page_A.pdf");
sim.fault = (q) => (q.bytes.includes(jpg("A_back.jpg")) ? { code: 503, body: "overloaded" } : null);
for (let i = 0; i < 4; i++) { r = sim.call("echoTick"); sim.advance(5 * 60000); }
s = scans(sim);
ok(s.length === 1 && s[0].Name === "PATIENT A" && JSON.parse(s[0].Problems).some((p) => /back side could not be read/.test(p)) && s[0]["Back file"], "front read, back kept as an unread image", s[0] && s[0].Problems);
eq(pages(sim).length, 0, "nothing left in the queue");

section("the temperature setting is dropped for a model that refuses it");
sim = newSim(); sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
drop(sim, "two_page_A.pdf");
sim.fault = (q) => (q.config && q.config.temperature != null ? { code: 400, body: JSON.stringify({ error: { message: "temperature is not supported for this model" } }) } : null);
r = sim.call("echoTick");
ok(r.cases === 1 && JSON.parse(sim.props.ECHO_NOTEMP)["gemini-3.8-flash"], "sent again without it and remembered", r);

section("view key");
sim = newSim({ VIEW_KEY: "view" }); sim.call("setupEchoScanner");
ok(!sim.api("echoList", {}).ok && !sim.api("regSearch", {}).ok, "nothing is listed without a key");
ok(sim.api("echoList", { key: "view" }).ok && sim.api("echoList", { key: "edit" }).ok, "either key reads");
ok(!sim.api("regSave", { key: "view", headers: ["Echo No"], values: [""] }).ok, "the view key cannot save");
w = sim.api("whoami", {});
ok(w.ok && w.needsKey && !w.scanner, "whoami admits nothing without a key", w);

section("the scan window");
sim = newSim({ ECHO_WINDOW: "20:00-04:00" }); sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
drop(sim, "two_page_A.pdf");
r = sim.call("echoTick");
ok(!r.ran && /outside the scan window/.test(r.why), "an automatic run waits for the window", r);
r = sim.api("echoRunNow", { key: "edit" });
ok(r.ok && r.cases === 1, "a scan started from the app runs anyway", r);

section("the new proforma: names on both sides put a shuffled upload right, and flag a mismatch");
sim = newSim(); sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
{
  const v2f = (n) => Object.assign(front(n, "11/11/26"), { form: "v2" });
  const v2b = (n) => Object.assign(back(), { form: "v2", backName: n, backDate: "11/11/26" });
  const set = [["C_front.jpg", v2f("RAMESH KUMAR")], ["C_back.jpg", v2b("SUNITA DEVI")], ["D_front.jpg", v2f("SUNITA DEVI")], ["D_back.jpg", v2b("Ramesh Kumaar")],
               ["E_front.jpg", v2f("ANIL SHARMA")], ["E_back.jpg", v2b("PRAKASH JADHAV")]];
  set.forEach((x) => readings.unshift({ needle: jpg(x[0]), json: x[1] }));
  drop(sim, "bulk_CDE.pdf");
  r = sim.call("echoTick");
  s = scans(sim);
  ok(r.cases === 3, "three cases", r);
  eq(s.map((x) => x.Name + " ⇄ " + JSON.parse(x["Back reading"]).backName), ["RAMESH KUMAR ⇄ Ramesh Kumaar", "SUNITA DEVI ⇄ SUNITA DEVI", "ANIL SHARMA ⇄ PRAKASH JADHAV"], "backs swapped to the fronts they name");
  ok(/matched by the name/.test(s[0].Pairing) && JSON.parse(s[0].Problems).length === 0, "a name match needs no warning", [s[0].Pairing, s[0].Problems]);
  ok(JSON.parse(s[2].Problems).some((p) => /does not match the front/.test(p)), "a back naming someone else is flagged", s[2].Problems);
  set.forEach(() => readings.shift());
}

section("a long stack is read over several runs and paired only when complete");
sim = newSim(); sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
{
  const { execFileSync } = require("child_process");
  const big = path.join(A, "bulk_40.pdf");
  if (!fs.existsSync(big)) execFileSync("qpdf", ["--empty", "--pages"].concat(Array(7).fill(path.join(A, "bulk_CDE.pdf")), ["--", big]));
  drop(sim, "bulk_40.pdf");
  let runs = 0, total = 0;
  do { r = sim.call("echoTick"); runs++; total += r.read || 0; sim.advance(5 * 60000); } while (sim.props.ECHO_PENDING === "1" && runs < 10);
  s = scans(sim);
  ok(runs >= 2 && total === 42 && s.length === 21, "42 pages over " + runs + " runs → 21 cases", { runs, total, cases: s.length });
  eq(s.slice(0, 3).map((x) => x["Echo No"]).concat(s[20]["Echo No"]), ["E-111126-001", "E-111126-002", "E-111126-003", "E-111126-021"], "numbered in page order");
  const secs = sim.table("Echo log").filter((l) => l.Step === "run" && l.Outcome === "finished").map((l) => Number(/, (\d+) s$/.exec(l.Detail)[1]));
  ok(secs.every((x) => x < 300), "no run comes near Google's 6-minute limit", secs);
}

section("housekeeping");
sim = newSim({ ECHO_KEEP: "50" }); sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
{
  drop(sim, "two_page_A.pdf"); sim.call("echoTick");
  const id = scans(sim)[0]["Case id"];
  // 60 more checked cases, older than the real one
  const sh = sim.sheet("Echo scans");
  for (let i = 0; i < 60; i++) {
    const f = sim.makeFile("old" + i + ".jpg", "image/jpeg", [1], sim.folder("Echo scans/Echo processed/Scanned/2026-11"), { owner: i % 2 ? "resident" : "me" });
    sim.call("echoCaseWrite_", { caseId: "Cold-" + i, echoNo: "E-011126-" + String(100 + i), status: "saved", name: "OLD " + i, frontId: f.getId(), order: "20261101-0000" + String(10 + i), problems: [], readBy: {}, log: "" });
  }
  sim.api("regSave", { key: "edit", caseId: id, headers: ["Echo No", "Name", "Date"], types: ["t", "t", "t"], values: ["", "PATIENT A", "11/11/26"], dateIso: "2026-11-11" });
  sim.advance(8 * 86400000);
  sim.makeFile("stale.pdf", "application/pdf", [1], sim.folder("Echo scans/Echo processed/Originals"), { created: sim.clock.now - 9 * 86400000 });
  const note = sim.call("runEchoHousekeepingNow");
  ok(/page images of the 11 oldest/.test(note), "the oldest checked cases beyond the limit lose their images", note);
  const t = scans(sim);
  eq(t.filter((x) => x["Files removed"]).length, 11, "11 marked");
  ok(!t.filter((x) => x["Case id"] === id)[0]["Files removed"], "the newest keeps its images");
  ok(sim.filesIn(sim.folder("Echo scans/Echo processed/Originals")).indexOf("stale.pdf") < 0, "week-old originals binned");
  const img2 = sim.api("echoPageFile", { caseId: "Cold-0", side: "front" });
  ok(img2.ok && img2.removed, "a removed image is reported as removed", img2);
}

section("opening the sheet while values are being typed elsewhere: rows are found by id, not by position");
sim = newSim(); sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
{
  drop(sim, "two_page_A.pdf", { ageMs: 6 * 60000 }); drop(sim, "reversed_B.pdf", { ageMs: 5 * 60000 });
  sim.call("echoTick");
  const ids = scans(sim).map((x) => x["Case id"]);
  sim.api("echoMark", { key: "edit", caseId: ids[0], mark: "dismissed" });
  sim.sheet("Echo scans").deleteRow(2);                         // someone deletes the first case's row by hand
  r = sim.api("echoDraft", { key: "edit", caseId: ids[1], draft: "{}", ms: 1, by: "x" });
  ok(r.ok && scans(sim).length === 1 && scans(sim)[0]["Case id"] === ids[1] && scans(sim)[0]["Draft by"] === "x", "the right row is written after rows moved");
}

section("photos in a busy inbox");
sim = newSim(); sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
{
  // the front arrived 2½ minutes ago, its back 30 seconds ago (too new to be taken yet)
  drop(sim, "G_front.jpg", { ageMs: 150000 });
  drop(sim, "G_back.jpg", { ageMs: 30000 });
  r = sim.call("echoTick");
  ok(r.read === 1 && r.cases === 0 && pages(sim).length === 1, "the front is read; the back is too new to take", r);
  // five minutes on, someone uploads from the app: that run reads its own pages and has not looked in the inbox
  sim.advance(5 * 60000);
  r = sim.api("echoRunNow", { key: "edit", group: "u:20261111-103000-abcd" });
  ok(r.ok && r.ran && r.cases === 0 && scans(sim).length === 0 && pages(sim).length === 1, "a run for one app upload never closes a photo upload", r);
  r = sim.call("echoTick");
  s = scans(sim);
  ok(r.read === 1 && r.cases === 1 && s.length === 1 && s[0].Name === "PATIENT G" && !!s[0]["Front file"] && !!s[0]["Back file"], "the next check takes the back and the two make one case", [r, s.map((x) => x.Pairing)]);

  // a PDF that has only just arrived does not hold a photo upload back …
  drop(sim, "H_front.jpg", { ageMs: 6 * 60000 });
  drop(sim, "two_page_A.pdf", { ageMs: 10000 });
  r = sim.call("echoTick");
  ok(r.cases === 1 && scans(sim).some((x) => x.Name === "PATIENT H"), "a PDF that has just arrived does not hold photos back", r);
  // … a photo that has only just arrived does
  drop(sim, "I_front.jpg", { ageMs: 6 * 60000 });
  drop(sim, "J_front.jpg", { ageMs: 10000 });
  r = sim.call("echoTick");
  ok(r.read === 1 && r.cases === 0, "a photo that has just arrived keeps the earlier photos waiting", r);
  sim.advance(3 * 60000);
  r = sim.call("echoTick");
  eq(scans(sim).map((x) => x.Name).sort(), ["PATIENT A", "PATIENT G", "PATIENT H", "PATIENT I"], "then the PDF and the earlier photo are done; the late photo is its own upload and still waits");
  sim.advance(5 * 60000);
  r = sim.call("echoTick");
  ok(r.cases === 1 && scans(sim).some((x) => x.Name === "PATIENT J") && pages(sim).length === 0 && !sim.props.ECHO_PENDING, "and is finished once it too has gone quiet", r);
  // an inbox that is never quiet cannot hold an upload back for ever
  drop(sim, "C_front.jpg", { ageMs: 14 * 60000 });
  drop(sim, "D_front.jpg", { ageMs: 10000 });
  r = sim.call("echoTick");
  ok(r.cases === 0, "photos still arriving: the earlier one waits", r);
  sim.advance(2 * 60000);
  drop(sim, "E_front.jpg", { ageMs: 10000 });
  r = sim.call("echoTick");
  ok(scans(sim).some((x) => x.Name === "PATIENT C"), "after a quarter of an hour it is taken even though photos keep arriving", scans(sim).map((x) => x.Name));
}

section("uploads that belong to someone else (a resident's own Google account)");
sim = newSim(); sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
{
  const own = drop(sim, "H_front.jpg", { ageMs: 30 * 60000 });                               // uploaded from the department's own account
  const rf = drop(sim, "G_front.jpg", { ageMs: 10 * 60000, owner: "resident" });
  const rb = drop(sim, "G_back.jpg", { ageMs: 10 * 60000 - 20000, owner: "resident" });
  drop(sim, "two_page_A.pdf", { ageMs: 5 * 60000, owner: "resident" });
  r = sim.call("echoTick");
  s = scans(sim);
  eq(s.map((x) => x.Name).sort(), ["PATIENT A", "PATIENT G", "PATIENT H"], "all three uploads become cases");
  eq(sim.filesIn(sim.folder("Echo scans/Echo scan uploads")), [], "the inbox is emptied");
  ok(own._f.trashed, "the department's own photo is binned once the scanner has its copy");
  eq(sim.filesIn(sim.folder("Echo scans/Echo processed/Originals")), ["G_back.jpg", "G_front.jpg", "two_page_A.pdf"], "uploads the script is not allowed to bin are put in Originals");
  const month = sim.folder("Echo scans/Echo processed/Scanned/2026-11");
  const kept = Object.values(sim.allFiles).filter((f) => f._f.parent === month && !f._f.trashed);
  ok(kept.length === 5 && kept.every((f) => f._f.owner === "me"), "every page image of a case belongs to the scanner", kept.map((f) => f._f.name + ":" + f._f.owner));
  // the resident clears out their own Drive: nothing the scanner needs goes with it
  rf._f.trashed = true; rb._f.trashed = true;
  const cg = s.filter((x) => x.Name === "PATIENT G")[0];
  const pf = sim.api("echoPageFile", { key: "edit", caseId: cg["Case id"], side: "front" });
  ok(pf.ok && pf.b64 && Buffer.from(pf.b64, "base64").equals(jpg("G_front.jpg")), "the case keeps its page image after the uploader deletes theirs", pf.error || pf.removed);
  r = sim.api("echoRetry", { key: "edit", caseId: cg["Case id"] }); r = sim.api("echoRunNow", { key: "edit", caseId: cg["Case id"] });
  ok(r.ok && r.read === 2 && r.cases === 1, "and can still be read again", r);
  // a week on: what the script may bin goes; a resident's upload stays and holds nothing up
  for (let i = 0; i < 70; i++) sim.makeFile("theirs" + i + ".pdf", "application/pdf", [1], sim.folder("Echo scans/Echo processed/Originals"), { owner: "resident", created: sim.clock.now });
  sim.makeFile("ours.pdf", "application/pdf", [1], sim.folder("Echo scans/Echo processed/Originals"), { created: sim.clock.now });
  sim.advance(8 * 86400000);
  sim.call("runEchoHousekeepingNow");
  const left = sim.filesIn(sim.folder("Echo scans/Echo processed/Originals"));
  ok(left.indexOf("ours.pdf") < 0 && left.indexOf("two_page_A.pdf") >= 0 && left.length === 71, "old originals of its own are binned, past 70 it may not touch", left.length);
}

section("an upload that cannot even be moved is dealt with once, not at every check");
sim = newSim({}, { moveFails: (f) => f._f.name === "G_front.jpg" });
sim.call("setupEchoScanner"); sim.api("echoPrompts", { key: "edit", prompts: { page: "P" }, appVersion: "1.0" });
{
  drop(sim, "G_front.jpg", { ageMs: 10 * 60000, owner: "resident" });
  r = sim.call("echoTick");
  ok(r.ran && r.read === 1 && r.cases === 1 && scans(sim).length === 1, "its copy is read and becomes a case", r);
  eq(sim.filesIn(sim.folder("Echo scans/Echo scan uploads")), ["G_front.jpg"], "the upload itself is still in the inbox");
  ok(sim.table("Echo log").some((l) => /left in the inbox/.test(l.Outcome)), "and the log says so");
  const before = sim.fetched.length;
  sim.advance(5 * 60000);
  r = sim.call("echoTick");
  ok(!r.ran && r.why === "nothing to do" && scans(sim).length === 1 && sim.fetched.length === before, "the next check does not take it for a new upload", r);
  r = sim.api("echoRunNow", { key: "edit" });
  ok(r.ok && r.read === 0 && scans(sim).length === 1, "nor does Scan the inbox now", r);
  drop(sim, "notes.txt", { ageMs: 10 * 60000, src: "other.jpg", mime: "text/plain" });
  r = sim.call("echoTick");
  ok(r.ran && pages(sim).some((p) => p.Status === "failed"), "while a new arrival is still picked up", r);
}

section("numbers in the registry read back exactly as they were written");
sim = newSim(); sim.call("setupEchoScanner");
{
  const HN = ["Echo No", "Date", "Name", "Age", "LA (mm)", "MV area (cm2)", "AV area (cm2)", "S' (cm/s)", "LVEF (%)", "TAPSE (mm)", "IVS d (mm)", "IPD No"];
  const TN = ["t", "t", "t", "n", "n", "n", "n", "n", "n", "n", "n", "t"];
  const VN = ["", "11/11/26", "NUMBERS", "7", "52", "0.9", "0.90", "10.5", "55-60", "07", "1.250", "004512"];
  r = sim.api("regSave", { key: "edit", headers: HN, types: TN, values: VN, dateIso: "2026-11-11" });
  const g = sim.api("regGet", { key: "edit", echoNo: r.echoNo });
  const got = {}; g.fields.forEach((f) => { got[f[0]] = f[1]; });
  eq(HN.slice(1).map((h) => got[h]), VN.slice(1), "every value comes back as it went in (no \"52.\", no lost zero)");
  const rawN = sim.sheet("Echo 2026").getRange(2, 1, 1, HN.length).getValues()[0];
  eq(rawN.map((v) => typeof v), ["string", "string", "string", "number", "number", "number", "number", "number", "string", "string", "number", "string"], "plain numbers are numbers; a range, a leading zero and an id stay text");
  eq(sim.api("regSearch", { key: "edit", q: "numbers" }).cases.map((c) => [c.age, c.ef, c.ipd]), [["7", "55-60", "004512"]], "and the list shows them the same way");
}

section("settings are kept as text");
sim = newSim(); sim.call("setupEchoScanner");
{
  r = sim.api("settingsSave", { key: "edit", settings: { letterhead: "=Dr. A | Prof | L" }, by: "Dr X" });
  const g = sim.api("settingsGet", { key: "edit" });
  ok(r.ok && g.settings.letterhead === "=Dr. A | Prof | L" && g.by === "Dr X" && /^2026-11-11 \d\d:\d\d$/.test(g.updatedAt), "a setting comes back exactly as it was sent", g);
  sim.api("settingsSave", { key: "edit", settings: { letterhead: "second" }, by: "Dr Y" });
  eq([sim.table("Echo settings").length, sim.api("settingsGet", { key: "edit" }).settings.letterhead], [1, "second"], "saving again replaces the row");
}

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
