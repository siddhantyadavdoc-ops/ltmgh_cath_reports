/* The echo part inside the CAG · PTCA scanner's Apps Script project:
   Code.gs and Echo.gs loaded together, requests routed by ?app=echo, and
   echo's own key, thinking level, cost log, accuracy log and training data. */
"use strict";
const fs = require("fs");
const path = require("path");
const { makeSim } = require("./gas_sim.js");
const A = path.join(__dirname, "assets");
const REPO = process.argv[2] || "/home/claude/ltmgh_cath_reports";
const CODE = path.join(REPO, "apps-script", "Code.gs"), ECHO = path.join(REPO, "apps-script", "Echo.gs");

let failed = 0, passed = 0;
function ok(cond, what, extra) { if (cond) { passed++; } else { failed++; console.log("  ✗ " + what + (extra !== undefined ? "  →  " + JSON.stringify(extra).slice(0, 600) : "")); } }
function eq(a, b, what) { ok(JSON.stringify(a) === JSON.stringify(b), what, { got: a, want: b }); }
function section(t) { console.log("\n== " + t); }
const jpg = (n) => fs.readFileSync(path.join(A, n));

const front = { side: "front", form: "v2", name: "PATIENT A", age: "54", sex: "M", date: "11/11/26", m: { la: "38", ao: "28", lvidd: "48", lvids: "30", lvef: "60" } };
const back = { side: "back", form: "v2", dop: { mv: { reg: "Mild MR" } }, pasp: "30", finalDx: ["Normal LV function", "Mild MR"], doneBy: "Dr Test" };

function newSim(props) {
  const sim = makeSim({ props: Object.assign({ GEMINI_KEY: "cath-key", ECHO_GEMINI_KEY: "echo-key", EDIT_KEY: "edit", ECHO_HALF_PRICE: "off", ECHO_WINDOW: "always" }, props || {}) });
  sim.load(CODE);
  sim.cath = { handle: sim.sandbox.handle, geminiKey_: sim.sandbox.geminiKey_, sheet: sim.sandbox.sheet, out: sim.sandbox.out };
  sim.load(ECHO);
  sim.gemini = (q) => {
    if (q.bytes.includes(jpg("A_front.jpg"))) return front;
    if (q.bytes.includes(jpg("A_back.jpg"))) return back;
    return { side: "other" };
  };
  return sim;
}
/* a request the way a phone sends it: to the one web-app URL, echo's with ?app=echo */
function post(sim, action, payload, echo) {
  const e = { parameter: echo ? { app: "echo" } : {}, postData: { contents: JSON.stringify(Object.assign({ action, key: "edit" }, payload || {})) } };
  return JSON.parse(sim.sandbox.doPost(e).getContent());
}
function drop(sim, name) {
  return sim.makeFile(name, "image/jpeg", sim.toSigned(jpg(name)), sim.folder("Echo scans/Echo scan uploads"), { created: sim.clock.now - 5 * 60000 });
}
const gen = (sim) => sim.fetched.filter((f) => /generateContent/.test(f.url) && f.body && f.body.contents[0].parts.some((p) => p.inline_data));

/* ------------------------------------------------------------------ */
section("one project, two scanners: nothing of Code.gs is replaced");
let sim = newSim();
ok(sim.sandbox.handle === sim.cath.handle && sim.sandbox.geminiKey_ === sim.cath.geminiKey_ && sim.sandbox.sheet === sim.cath.sheet && sim.sandbox.out === sim.cath.out,
  "Code.gs's handle, geminiKey_, sheet and out are still its own");
const globals = Object.keys(sim.sandbox).filter((k) => /echo/i.test(k)).sort();
eq(globals, ["ECHO", "echoCheckGeminiModels", "echoHandle_", "echoRoute_", "echoTick", "removeEchoScanner", "runEchoHousekeepingNow", "setupEchoScanner"], "the echo part adds only these global names");

section("routing on the same URL");
let w = post(sim, "whoami", {}, true);
ok(w.ok && w.release === "13.81" && "scanner" in w, "?app=echo reaches the echo script", w);
w = post(sim, "whoami", {}, false);
ok(w.ok && w.release === undefined && w.v === 13 && w.think, "without it the CAG/PTCA script answers as before", w);

section("setup, then a scan with echo's own key and thinking level");
let r = sim.call("setupEchoScanner");
ok(/drive\.google\.com/.test(r.inbox), "setupEchoScanner runs from the combined project");
eq(sim.triggers.map((t) => t.getHandlerFunction()).sort(), ["echoCheckGeminiModels", "echoTick"], "echo's two triggers, with names of their own");
ok(!sim.props.GEMINI_MODELS && JSON.parse(sim.props.ECHO_GEMINI_MODELS).shown.length >= 2, "echo's model list is kept apart from the cath scanner's");
post(sim, "echoPrompts", { prompts: { page: "P" }, appVersion: "13.81" }, true);
drop(sim, "A_front.jpg"); drop(sim, "A_back.jpg");
sim.fetched.length = 0;
r = sim.call("echoTick");
ok(r.read === 2 && r.cases === 1, "front and back read into one case", r);
const calls = gen(sim);
ok(calls.length === 2 && calls.every((c) => c.key === "echo-key"), "every page went with ECHO_GEMINI_KEY, never the cath key", calls.map((c) => c.key));
ok(calls.every((c) => c.body.generationConfig.thinkingConfig && c.body.generationConfig.thinkingConfig.thinkingLevel === "low"), "thinking: low by default",
  calls.map((c) => c.body.generationConfig.thinkingConfig));
let st = post(sim, "echoStatus", {}, true);
ok(st.keySet && st.keyShared === false && st.think.level === "low", "status: own key, thinking low", { keyShared: st.keyShared, think: st.think });

section("the cost log");
let costs = sim.table("Echo costs");
eq(costs.length, 2, "one row per request");
eq([costs[0]["Tokens in"], costs[0].Answer, costs[0]["Thinking tokens"], costs[0].Thinking, costs[0].Result], ["5400", "1100", "700", "low", "read"], "tokens and thinking as Google reported them");
let cl = post(sim, "echoCostList", { days: 7 }, true);
ok(cl.ok && cl.rows.length === 2 && cl.cases.length === 1 && cl.prices.models["*"].in === 71.4, "echoCostList gives the rows, the cases and the prices", { rows: cl.rows && cl.rows.length, cases: cl.cases });
const pr = cl.prices.models["*"];
const perCase = cl.rows.reduce((s, x) => s + x.in * pr.in / 1e6 + (x.answer + x.thinking) * pr.out / 1e6, 0) / cl.cases.length;
ok(Math.abs(perCase - (2 * (5400 * 71.4 + 1800 * 357) / 1e6)) < 1e-9, "₹ per echo adds up: " + perCase.toFixed(2));
ok(!sim.sheet("Gemini costs") && !sim.sheet("Scan accuracy"), "the cath scanner's own cost and accuracy tabs are not touched");

section("thinking is set for echo only");
r = post(sim, "echoThinkSet", { level: "minimal", by: "Dr Yadav" }, true);
ok(r.ok && r.think.level === "minimal" && sim.props.ECHO_THINKING === "minimal" && !sim.props.THINKING, "ECHO_THINKING set; the cath THINKING property untouched", r);
ok(!post(sim, "echoThinkSet", { level: "huge" }, true).ok, "a level that does not exist is refused");
ok(!post(sim, "echoThinkSet", { level: "high" }, true).ok === false, "…a real one is taken");
post(sim, "echoThinkSet", { level: "minimal" }, true);
const tc = sim.inner("echoThinkConfig_");
eq([tc("gemini-3.8-flash"), tc("gemini-3.1-pro"), tc("gemini-2.5-flash")], [{ thinkingLevel: "minimal" }, { thinkingLevel: "low" }, { thinkingBudget: 0 }], "per model: a level for Gemini 3 (Pro: low/high only), a budget for 2.5");
sim.props.ECHO_THINKING = "auto";
eq(tc("gemini-3.8-flash"), null, "auto sends nothing");
sim.props.ECHO_THINKING = "minimal";
// a model that refuses the setting is sent again without it, and remembered
sim = newSim(); sim.call("setupEchoScanner"); post(sim, "echoPrompts", { prompts: { page: "P" }, appVersion: "13.81" }, true);
const g0 = sim.gemini;
sim.gemini = (q) => (q.config && q.config.thinkingConfig ? { code: 400, body: JSON.stringify({ error: { message: "Thinking level is not supported for this model." } }) } : g0(q));
drop(sim, "A_front.jpg"); drop(sim, "A_back.jpg");
r = sim.call("echoTick");
ok(r.read === 2 && Object.keys(JSON.parse(sim.props.ECHO_THINK_REFUSED)).length === 1, "refused once, read without it, remembered", { r, refused: sim.props.ECHO_THINK_REFUSED });
eq(sim.table("Echo costs")[0].Thinking, "none", "the cost row says none");

section("saving a scanned case: the accuracy log and the training copy");
sim = newSim(); sim.call("setupEchoScanner"); post(sim, "echoPrompts", { prompts: { page: "P" }, appVersion: "13.81" }, true);
drop(sim, "A_front.jpg"); drop(sim, "A_back.jpg"); sim.call("echoTick");
const L = post(sim, "echoList", {}, true);
const c0 = L.cases[0];
const H = ["Echo No", "Date", "Name", "Age", "Sex", "LA (mm)", "LVEF (%)", "Final diagnosis"], T = ["t", "t", "t", "n", "t", "n", "n", "t"];
const acc = { fields: 7, wrong: 1, missed: 1, app: "13.81", readBy: c0.readBy,
  changes: [{ k: "lvef", h: "LVEF (%)", from: "60", to: "55" }, { k: "la", h: "LA (mm)", from: "", to: "38" }],
  scanned: { "Date": "11/11/26", "Name": "PATIENT A", "Age": "54", "Sex": "M", "LA (mm)": "", "LVEF (%)": "60", "Final diagnosis": "Normal LV function\nMild MR" } };
r = post(sim, "regSave", { caseId: c0.caseId, headers: H, types: T, values: ["", "11/11/26", "PATIENT A", "54", "M", "38", "55", "Normal LV function\nMild MR"], by: "Dr Resident", dateIso: "2026-11-11", acc }, true);
ok(r.ok && r.echoNo === "E-111126-001" && r.acc && r.acc.wrong === 1 && r.train && r.train.pages === 2, "saved, counted and copied", r);
let A1 = sim.table("Echo accuracy");
eq([A1.length, A1[0]["Echo No"], A1[0].Fields, A1[0].Wrong, A1[0].Missed, A1[0]["Changed %"], A1[0].Thinking, A1[0].Saves], [1, "E-111126-001", "7", "1", "1", "28.6", "low", "1"], "Echo accuracy row");
ok(/gemini/.test(A1[0].Models), "with the model that read it", A1[0].Models);
const tf = sim.folder("Echo scans/Echo training data/2026/E-111126-001");
ok(tf, "Echo scans/Echo training data/2026/E-111126-001 made");
eq(sim.filesIn(tf), ["back.jpg", "front.jpg", "labels.json"], "page images and labels.json");
const lab = JSON.parse(sim.toBuf(Object.values(sim.allFiles).filter((f) => f._f.parent === tf && f._f.name === "labels.json")[0].getBlob().getBytes()).toString("utf8"));
ok(lab.schema === "echo-labels/1" && lab.checked["LVEF (%)"] === "55" && lab.scanned["LVEF (%)"] === "60" && lab.pages.length === 2 && lab.readBy.front, "labels: checked beside scanned, pages, model", lab);
ok(Buffer.compare(Buffer.from(sim.toBuf(Object.values(sim.allFiles).filter((f) => f._f.parent === tf && f._f.name === "front.jpg")[0].getBlob().getBytes())), jpg("A_front.jpg")) === 0, "the front image byte for byte");
// saved again: the row and labels are replaced, the images are not copied twice
acc.wrong = 2;
r = post(sim, "regSave", { caseId: c0.caseId, echoNo: "E-111126-001", headers: H, types: T, values: ["E-111126-001", "11/11/26", "PATIENT A", "54", "M", "38", "50", "Normal LV function\nMild MR"], by: "Dr Senior", dateIso: "2026-11-11", acc }, true);
A1 = sim.table("Echo accuracy");
eq([A1.length, A1[0].Wrong, A1[0].Saves], [1, "2", "2"], "a second save replaces its accuracy row and counts the saves");
eq(sim.filesIn(tf), ["back.jpg", "front.jpg", "labels.json"], "no second copy of the images");
let tl = post(sim, "echoTrainList", { labels: true }, true);
ok(tl.ok && tl.rows.length === 1 && tl.rows[0].labels.checked["LVEF (%)"] === "50" && tl.train.cases === 1 && /drive/.test(tl.train.folderUrl), "echoTrainList gives the labels for the export", tl.rows && tl.rows[0]);
let al = post(sim, "echoAccList", {}, true);
ok(al.ok && al.rows.length === 1 && al.rows[0].changes.length === 2, "echoAccList", al);
// a report typed in by hand (no scan) is neither counted nor copied
r = post(sim, "regSave", { headers: H, types: T, values: ["", "12/11/26", "PATIENT Z", "40", "F", "35", "60", "Normal"], by: "Dr R", dateIso: "2026-11-12" }, true);
ok(r.ok && !r.train && sim.table("Echo accuracy").length === 1 && sim.table("Echo training").length === 1, "a report not from a scan stays out of both", r);
// turned off
r = post(sim, "echoTrainSet", { on: false }, true);
ok(r.ok && r.train.off && sim.props.ECHO_TRAIN_OFF === "1", "training copies can be turned off");
post(sim, "echoTrainSet", { on: true }, true);
ok(!sim.props.ECHO_TRAIN_OFF, "…and on again");
ok(!post(sim, "echoTrainSet", { on: false, key: "" }, true).ok, "only with the edit key");

section("prices");
r = post(sim, "echoCostPricesSet", { prices: { models: { "gemini-3.8-flash": { in: 70, out: 350 } } } }, true);
ok(r.ok && r.prices.models["gemini-3.8-flash"].out === 350 && !sim.props.COST_PRICES, "echo's prices are its own (ECHO_COST_PRICES)", r);

section("without ECHO_GEMINI_KEY echo borrows the cath key, and says so");
sim = newSim({ ECHO_GEMINI_KEY: null });
delete sim.props.ECHO_GEMINI_KEY;
sim.call("setupEchoScanner"); post(sim, "echoPrompts", { prompts: { page: "P" }, appVersion: "13.81" }, true);
drop(sim, "A_front.jpg"); drop(sim, "A_back.jpg"); sim.fetched.length = 0; sim.call("echoTick");
ok(gen(sim).every((c) => c.key === "cath-key") && post(sim, "echoStatus", {}, true).keyShared === true, "cath key used, keyShared true");

section("the night scan through Google's half-price queue");
sim = newSim({ ECHO_HALF_PRICE: null }); delete sim.props.ECHO_HALF_PRICE;
sim.call("setupEchoScanner"); post(sim, "echoPrompts", { prompts: { page: "P" }, appVersion: "13.81" }, true);
sim.batchWait = 2;                                         // the job comes back on the third look
drop(sim, "A_front.jpg"); drop(sim, "A_back.jpg");
sim.fetched.length = 0;
const t0 = sim.clock.now;
r = sim.call("echoTick");
ok(r.ran && r.queued === 2 && r.read === 0 && r.cases === 0, "an automatic run sends both pages as one job and reads nothing at full price", r);
ok(gen(sim).length === 0 && sim.batchJobs.length === 1 && sim.fetched.some((f) => /batchGenerateContent/.test(f.url) && f.key === "echo-key"), "one batch request, with echo's key");
let jobBody = sim.batches[sim.batchJobs[0]].reqs[0].request;
ok(jobBody.generationConfig.thinkingConfig.thinkingLevel === "low" && jobBody.contents[0].parts[0].inline_data, "each page goes with the same thinking level and page image as a direct read");
let pg = sim.table("Echo pages");
ok(pg.every((p) => p.Status === "inqueue"), "the pages wait in the queue", pg.map((p) => p.Status));
eq(sim.table("Echo batch jobs").map((j) => [j.State, JSON.parse(j.Pages).length, j.Thinking]), [["running", 2, "low"]], "the job is listed");
ok(sim.clock.now - t0 < 60000, "the run took seconds, not minutes (" + Math.round((sim.clock.now - t0) / 1000) + " s simulated)");
r = sim.call("echoTick"); r = sim.call("echoTick");
ok(sim.table("Echo pages").every((p) => p.Status === "inqueue") && !sim.table("Echo scans").length, "while Google is still working, each 5-minute run only asks");
r = sim.call("echoTick");
ok(r.cases === 1, "the answers are filed and the case is made", r);
let sc = sim.table("Echo scans")[0];
ok(sc && sc.Name === "PATIENT A" && JSON.parse(sc["Read by"]).route === "half" && JSON.parse(sc["Read by"]).think === "low", "the case knows it came through the queue, with its thinking level", sc && sc["Read by"]);
let cr = sim.table("Echo costs");
eq(cr.map((x) => [x.Route, x["Tokens in"], x.Thinking, x.Result]), [["half", "5400", "low", "read"], ["half", "5400", "low", "read"]], "the cost log has each page, marked half price");
cl = post(sim, "echoCostList", { days: 7 }, true);
ok(cl.prices.half === 0.5 && cl.rows.every((x) => x.route === "half"), "and the app is told so (half = 0.5 of the price)");
eq(sim.table("Echo batch jobs")[0].State, "done", "the job is closed");
// saved: the accuracy log and the training copy are the same as for a direct read
const c1 = post(sim, "echoList", {}, true).cases[0];
r = post(sim, "regSave", { caseId: c1.caseId, headers: H, types: T, values: ["", "11/11/26", "PATIENT A", "54", "M", "38", "55", "Normal LV function\nMild MR"], by: "Dr R", dateIso: "2026-11-11",
  acc: Object.assign({}, acc, { readBy: c1.readBy }) }, true);
ok(r.ok && r.train && r.train.pages === 2, "saving it fills the accuracy and training logs as before", r);
eq([sim.table("Echo accuracy")[0].Route, sim.table("Echo accuracy")[0].Thinking], ["half", "low"], "the accuracy row says it was read in the queue");

// "Scan the inbox now" from the app never queues
drop(sim, "A_front.jpg"); drop(sim, "A_back.jpg"); sim.fetched.length = 0;
r = post(sim, "echoRunNow", {}, true);
ok(r.read === 2 && gen(sim).length === 2 && sim.batchJobs.length === 1, "Scan the inbox now reads at once, at full price", r);
ok(sim.table("Echo costs").slice(-2).every((x) => x.Route === "direct"), "those cost rows say direct");

// a job Google fails: the pages are read directly in the same run
sim = newSim({ ECHO_HALF_PRICE: null }); delete sim.props.ECHO_HALF_PRICE;
sim.call("setupEchoScanner"); post(sim, "echoPrompts", { prompts: { page: "P" }, appVersion: "13.81" }, true);
drop(sim, "A_front.jpg"); drop(sim, "A_back.jpg");
sim.call("echoTick");
sim.batchFail = true; sim.fetched.length = 0;
r = sim.call("echoTick");
ok(r.cases === 1 && gen(sim).length === 2 && sim.table("Echo batch jobs")[0].State === "failed", "a failed job: read directly, case made", r);
ok(sim.table("Echo costs").every((x) => x.Route === "direct"), "and charged at the full price in the log");

// a job not back in time: cancelled, read directly
sim = newSim({ ECHO_HALF_PRICE: null, ECHO_QUEUE_HOURS: "1" }); delete sim.props.ECHO_HALF_PRICE;
sim.call("setupEchoScanner"); post(sim, "echoPrompts", { prompts: { page: "P" }, appVersion: "13.81" }, true);
sim.batchWait = 1000;
drop(sim, "A_front.jpg"); drop(sim, "A_back.jpg");
sim.call("echoTick");
sim.advance(61 * 60000);
r = sim.call("echoTick");
ok(r.cases === 1 && sim.batches[sim.batchJobs[0]].state === "CANCELLED" && /not back after/.test(sim.table("Echo batch jobs")[0].Note), "not back in time: cancelled and read directly", r);

// outside the scan window the queue is still collected
sim = newSim({ ECHO_HALF_PRICE: null }); delete sim.props.ECHO_HALF_PRICE;
sim.call("setupEchoScanner"); post(sim, "echoPrompts", { prompts: { page: "P" }, appVersion: "13.81" }, true);
sim.batchWait = 1;
drop(sim, "A_front.jpg"); drop(sim, "A_back.jpg");
sim.call("echoTick");
post(sim, "echoScheduleSet", { window: "23:00-23:30" }, true);
drop(sim, "A_front.jpg");
r = sim.call("echoTick");
r = sim.call("echoTick");
ok(r.cases === 1 && sim.table("Echo pages").length === 0 && sim.filesIn(sim.folder("Echo scans/Echo scan uploads")).indexOf("A_front.jpg") >= 0, "outside the window: the job is collected, the new upload waits in the inbox", { r, pages: sim.table("Echo pages").length, inbox: sim.filesIn(sim.folder("Echo scans/Echo scan uploads")) });

// turning it off from the app
r = post(sim, "echoQueueSet", { on: false }, true);
ok(r.ok && !r.queue.on && sim.props.ECHO_HALF_PRICE === "off", "the queue can be turned off from the app");
post(sim, "echoQueueSet", { on: true }, true);
ok(!sim.props.ECHO_HALF_PRICE, "…and on");

section("the echo scanner keeps the CAG · PTCA scanner's hours, and its own folders");
sim = newSim({ ECHO_WINDOW: null }); delete sim.props.ECHO_WINDOW;
sim.call("setupEchoScanner");
let sch = post(sim, "echoStatus", {}, true).schedule;
ok(sch.window === "20:00\u201304:00" && sch.followsCath, "no hours of its own: the CAG · PTCA default, 20:00–04:00", sch);
sim.props.BATCH_WINDOW = "21:00-05:00";
sch = post(sim, "echoStatus", {}, true).schedule;
ok(sch.window === "21:00\u201305:00" && sch.followsCath, "and it follows when the CAG · PTCA hours change", sch);
r = sim.call("echoTick");
ok(!r.ran && /outside the scan window/.test(r.why), "10:30 in the morning: the automatic run does nothing", r);
post(sim, "echoScheduleSet", { window: "08:00-20:00" }, true);
sch = post(sim, "echoStatus", {}, true).schedule;
ok(sch.window === "08:00\u201320:00" && !sch.followsCath, "hours of its own can still be set", sch);
post(sim, "echoScheduleSet", { window: "cath" }, true);
ok(post(sim, "echoStatus", {}, true).schedule.followsCath && sim.props.ECHO_WINDOW === undefined, "…and set back to the CAG · PTCA hours");
const top = sim.folder("Echo scans");
ok(top && sim.folder("Echo scans/Echo scan uploads") && sim.folder("Echo scans/Echo processed/Pages being read") && sim.folder("Echo scans/Echo processed/Scanned") &&
  sim.folder("Echo scans/Echo processed/Originals") && sim.folder("Echo scans/Echo processed/Failed"), "Drive: Echo scans / Echo scan uploads + Echo processed");
ok(Object.values(sim.allFolders).filter((f) => f._f.parent === sim.folder("Echo scans/Echo scan uploads")).length === 0, "the uploads folder holds no sub-folders");
let stt = post(sim, "echoStatus", {}, true).scanner || post(sim, "echoStatus", {}, true);
ok(/drive/.test(stt.inboxUrl) && /drive/.test(stt.processedUrl), "the app gets both links");

section("every tab echo makes starts with \"Echo\"");
const names = sim.ss.getSheets().map((s) => s.getName());
ok(names.length && names.every((n) => /^Echo /.test(n)), "tabs: " + names.join(", "));

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
