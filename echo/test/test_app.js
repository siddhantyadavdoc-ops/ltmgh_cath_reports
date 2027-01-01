/* The whole app (the built single HTML file) run headless against the simulated sheet script:
   the screens are drawn, buttons are pressed, and what lands in the registry is checked. */
"use strict";
const fs = require("fs");
const path = require("path");
const { JSDOM, VirtualConsole } = require("jsdom");
const { makeSim } = require("./gas_sim.js");
const VER = process.argv[2] || "1.0";
const A = path.join(__dirname, "assets");
const GS = path.join(__dirname, "..", "dist", "Echo" + VER + ".gs");
const HTML = path.join(__dirname, "..", "dist", "echo" + VER + ".html");
const OUT = path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });

let failed = 0, passed = 0;
function ok(cond, what, extra) { if (cond) passed++; else { failed++; console.log("  ✗ " + what + (extra !== undefined ? "  →  " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : "")); } }
function eq(a, b, what) { ok(JSON.stringify(a) === JSON.stringify(b), what, { got: a, want: b }); }
function section(t) { console.log("\n== " + t); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- what Gemini "reads" from each test page ---------- */
const jpg = (n) => fs.readFileSync(path.join(A, n));
const v1Front = { side: "front", form: "v1", name: "RAMESH B. KUMAR", age: "54 yrs", sex: "Male", date: "11.11.26", echoNo: "", clinical: "RHD, MS — for assessment",
  m: { la: "52", ao: "28 mm", intersinusAv: "30", lvidd: "46", lvids: "30", lvef: "55-60", la4c: "58 x 49", ra: "40", ivsd: "10", lvpwd: "9", rvid: "28" },
  rwma: { note: "Nil" },
  f2d: { mv: { struck: true, note: "Thickened, doming AML, restricted PML" }, ivc: { mm: "14" }, clot: { struck: true, note: "LAA clot" } },
  unsure: ["m.la4c", "f2d.mv"] };
const v1Back = { side: "back", form: "v1", wilkins: { t: "2", m: "2", sv: "3", c: "2", total: "9" }, dd: { note: "Grade I" },
  dop: { mv: { pg: "18", mg: "10-12", area: "0.9", reg: "Mild MR" }, av: { reg: "Trivial AR" }, tv: { pg: "36", reg: "Mod TR" } },
  tapse: "18", sPrime: "10.5", tvAnnulus: "34", pah: { note: "Moderate" }, pasp: "47 mmHg",
  finalDx: ["1. RHD", "2. Severe MS (MVA 0.9 cm2), Wilkins score 9", "Mild MR, Mod TR, Moderate PAH", "LAA clot", "Normal LV systolic function"],
  advice: "TEE; Cardiology OPD follow up", reviewedBy: "Dr S. Yadav", doneBy: "?", unsure: ["dop.mv.mg"] };
const v2Front = { side: "front", form: "v2", name: "SUNITA DEVI", age: "38", sex: "F", date: "10/11/26", ipdNo: "0045 12", opdNo: "", clinical: "DOE",
  m: { la: "36", ao: "27", lvidd: "44", lvids: "28", lvef: "60" }, rwma: { ticks: ["No RWMA"] }, allNormal: true,
  f2d: { ias: { ticks: ["ASD", "L→R"], size: "12" }, ivc: { mm: "24", ticks: ["Dilated, non-collapsing"] } } };
const v2Back = { side: "back", form: "v2", backName: "Sunita Devi", backDate: "10/11/26", dd: { ticks: ["Grade II"] },
  dop: { mv: { reg: "Mild" }, tv: { pg: "40", reg: "Moderate" } }, pah: { ticks: ["Moderate"] }, pasp: "50",
  arch: { ticks: ["Left sided", "No evidence of coarctation"] }, finalDx: ["OS ASD with L→R shunt", "Moderate PAH"], advice: ["Device closure work-up"], doneBy: "Dr Patil" };
const readings = [
  { needle: jpg("A_front.jpg"), json: v1Front }, { needle: jpg("A_back.jpg"), json: v1Back },
  { needle: jpg("B_front.jpg"), json: v2Front }, { needle: jpg("B_back.jpg"), json: v2Back },
  { needle: jpg("G_front.jpg"), json: Object.assign({}, v1Front, { name: "GITA PHOTO", unsure: [] }) }, { needle: jpg("G_back.jpg"), json: Object.assign({}, v1Back, { doneBy: "Dr Rao", unsure: [] }) },
  { needle: jpg("H_front.jpg"), json: Object.assign({}, v1Front, { name: "HARI LONE" }) },
  { needle: jpg("other.jpg"), json: { side: "other", why: "an ECG strip" } },
];

function newSim(extraProps) {
  const sim = makeSim({ props: Object.assign({ GEMINI_KEY: "k", EDIT_KEY: "edit", ECHO_HALF_PRICE: "off", ECHO_WINDOW: "always" }, extraProps || {}) });
  sim.load(GS);
  sim.prompts = [];
  sim.gemini = (q) => {
    sim.prompts.push(q.prompt);
    for (const r of readings) if (q.bytes.includes(r.needle)) return r.json;
    return { side: "other", why: "unknown test page" };
  };
  return sim;
}
function drop(sim, name, ageMs) {
  const mime = /\.pdf$/i.test(name) ? "application/pdf" : "image/jpeg";
  return sim.makeFile(name, mime, sim.toSigned(fs.readFileSync(path.join(A, name))), sim.folder("Echo scans/Echo scan uploads"), { created: sim.clock.now - (ageMs == null ? 3 * 60000 : ageMs) });
}

/* ---------- the app in a headless browser, its requests answered by the simulated script ---------- */
const SHEET_URL = "https://script.google.com/macros/s/TEST/exec";
function openApp(sim, cfg, o) {
  o = o || {};
  const errors = [], saved = [], requests = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push("jsdom: " + (e && (e.detail && e.detail.stack || e.stack || e.message) || e)));
  vc.on("error", (...a) => errors.push("console.error: " + a.join(" ")));
  const dom = new JSDOM(fs.readFileSync(HTML, "utf8").replace('<script src="nav.js"></script>', () => "<script>" + fs.readFileSync(path.join(__dirname, "../../site/nav.js"), "utf8") + "</script>"), {
    runScripts: "dangerously", url: "https://echo.example/echoscanner.html" + (o.hash || ""), pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      if (cfg) w.localStorage.setItem("echo.cfg.v1", JSON.stringify(cfg));
      if (o.cathCfg) w.localStorage.setItem("cag2.config.gemini.v2", JSON.stringify(o.cathCfg));
      w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder; w.DecompressionStream = DecompressionStream; w.Response = Response; w.Blob = Blob;
      w.confirm = (msg) => { w.__confirms.push(String(msg)); return w.__confirmAnswer !== false; };
      w.__confirms = []; w.__confirmAnswer = true;
      w.prompt = () => null; w.scrollTo = () => {}; w.open = () => ({ location: "" });
      w.URL.createObjectURL = (b) => "blob:test/" + (b && b.size); w.URL.revokeObjectURL = () => {};
      w.fetch = async (url, opts) => {
        const body = JSON.parse(opts.body);
        requests.push(body.action);
        if (w.__offline) throw new TypeError("Failed to fetch");
        if (String(url) !== SHEET_URL + "?app=echo") throw new TypeError("wrong url " + url);
        const j = sim.api(body.action, body);
        return { text: async () => JSON.stringify(j) };
      };
    },
  });
  const w = dom.window;
  // downloads are caught instead of being handed to a browser; files chosen in a file box are plain buffers here
  w.eval("saveBlob = function (bytes, mime, fname) { window.__saved.push({ bytes: bytes, mime: mime, name: fname }); }; fileToArrayBuffer = function (f) { return Promise.resolve(f.__buf); };");
  w.__saved = saved;
  const ev = (code) => w.eval(code);
  const $ = (sel) => w.document.querySelector(sel);
  const $$ = (sel) => Array.from(w.document.querySelectorAll(sel));
  const text = (sel) => { const el = sel ? $(sel) : w.document.body; return el ? el.textContent.replace(/\s+/g, " ").trim() : ""; };
  const until = async (fn, what, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 4000)) { let v; try { v = fn(); } catch (e) { v = false; } if (v) return v; await sleep(15); } throw new Error("timed out waiting for: " + what + "\n  screen: " + text("#app").slice(0, 400)); };
  const type = (k, value) => {
    const el = $('[data-k="' + k + '"]');
    if (!el) throw new Error("no input for " + k);
    el.dispatchEvent(new w.Event("focus"));
    el.value = value;
    el.dispatchEvent(new w.Event("input", { bubbles: true }));
    el.dispatchEvent(new w.Event("change", { bubbles: true }));
  };
  const click = (label, root) => {
    const b = Array.from((root || w.document).querySelectorAll("button, a.b")).filter((x) => x.textContent.replace(/\s+/g, " ").trim().indexOf(label) === 0 && !x.disabled)[0];
    if (!b) throw new Error("no enabled button “" + label + "”\n  buttons: " + $$("button").map((x) => x.textContent.trim() + (x.disabled ? " (off)" : "")).join(" | "));
    b.click();
    return b;
  };
  const crash = () => { const c = $("#crashbox"); return c && c.style.display !== "none" ? c.textContent : ""; };
  return { dom, w, ev, $, $$, text, until, type, click, errors, saved, requests, crash, close: () => { try { w.close(); } catch (e) {} } };
}

(async function () {
  /* ------------------------------------------------------------------ */
  section("a device with nothing set up");
  let sim = newSim();
  sim.call("setupEchoScanner");
  let app = openApp(sim, null);
  await app.until(() => /Set up this device/.test(app.text("#app")), "the set-up card");
  ok(app.$$("header nav button").length === 2 && !app.$("#appnav"), "before set-up: Scans and Settings in the header, no menu");
  app.click("Open Settings");
  ok(/Google Sheet web-app URL/.test(app.text("#app")) && /Edit key/.test(app.text("#app")), "Settings opens");
  eq(app.requests, [], "nothing is asked of a sheet that is not set");
  ok(!app.crash() && !app.errors.length, "no script errors", app.errors);
  app.close();

  /* ------------------------------------------------------------------ */
  section("first opening with the edit key: the reading prompt goes to the sheet");
  drop(sim, "two_page_A.pdf");
  app = openApp(sim, { sheetUrl: SHEET_URL, editKey: "edit", userName: "Dr Priya" });
  await app.until(() => app.ev("S.home.cases") && !app.ev("S.home.busy"), "the first list");
  const P = sim.table("Echo prompts");
  ok(P.length >= 1 && sim.api("echoStatus", { key: "edit" }).promptVersion === VER, "the sheet holds this app's prompt", P.map((x) => Object.keys(x)));
  ok(app.ev("PROMPT_PAGE").length > 2000 && sim.call("echoPrompts_").page === app.ev("PROMPT_PAGE"), "and it is the whole prompt, unchanged");
  ok(/checks the inbox every 5 min/.test(app.text("#homeTop")) && /Scan the inbox now/.test(app.text("#homeTop")), "the scanner card shows its state", app.text("#homeTop"));
  ok(/Nothing waiting to be checked/.test(app.text("#homeList")), "nothing to check yet");

  section("Scan the inbox now → a case to check");
  app.click("Scan the inbox now");
  await app.until(() => app.ev("S.home.cases.length") === 1 && !app.ev("S.home.running") && !app.ev("S.home.busy"), "the scan to finish");
  ok(/E-111126-001/.test(app.text("#homeList")) && /RAMESH B. KUMAR/.test(app.text("#homeList")), "the case is listed with its echo number", app.text("#homeList"));
  ok(/54\/M/.test(app.text("#homeList")) && /front \+ back/.test(app.text("#homeList")) && /Read by/.test(app.text("#homeList")), "with who, sides and the model that read it", app.text("#homeList"));
  eq(app.$$(".tab .n").map((x) => x.textContent), ["1", "0", "0", "0"], "tab counts");
  ok(sim.prompts.length === 2 && sim.prompts.every((p) => p.indexOf(app.ev("PROMPT_PAGE")) >= 0), "each page was read with the app's prompt");
  ok(/Done: 2 page\(s\) read, 1 case/.test(app.text("#banners")), "the result is announced", app.text("#banners"));

  section("the review screen");
  app.click("Open & check");
  await app.until(() => app.ev("S.step") === "review" && app.$("#f_name"), "the review screen");
  await app.until(() => app.ev("S.cur.imgs.front.state") === "ok" && app.ev("S.cur.imgs.back.state") === "ok", "both page images");
  ok(/\bwide\b/.test(app.$("#app").className) && app.$("#pane img") && /blob:test/.test(app.$("#pane img").getAttribute("src")), "the sheet's front page is shown beside the form");
  const val = (k) => app.$('[data-k="' + k + '"]').value;
  eq([val("name"), val("age"), val("date"), val("la"), val("lvef"), val("la4c")], ["RAMESH B. KUMAR", "54", "11/11/26", "52", "55-60", "58 x 49"], "front values in their fields");
  eq([val("mv"), val("av"), val("ivcMm"), val("clot"), val("mvPg"), val("mvReg"), val("pasp"), val("wilTotal")], ["Thickened, doming AML, restricted PML", "Normal, Tricuspid", "14", "LAA clot", "18", "Mild MR", "47", "9"], "2D rows, Doppler table and back values");
  ok(/RHD\nSevere MS/.test(val("finalDx")), "the diagnosis, one finding on each line", val("finalDx"));
  ok(app.$(".segbtns button.on") && app.$$("#f_sex .segbtns button.on")[0].textContent === "M", "sex chosen");
  ok(/unsure about 3 fields/.test(app.text("#unsureBox")) && app.$("#f_la4c").className.indexOf("unsure") >= 0 && app.$("#f_mvMg").className.indexOf("unsure") >= 0, "unsure fields are pointed out", app.text("#unsureBox"));
  ok(app.$("#f_doneBy").className.indexOf("unread") >= 0 && /not read/.test(app.$('[data-k="doneBy"]').getAttribute("placeholder")), "a field that could not be read is red and empty", app.$("#f_doneBy").className);
  ok(/Not saved yet/.test(app.text("#bar")) && /Save & download Word/.test(app.text("#bar")) && /Save draft/.test(app.text("#bar")), "the bar offers draft and save", app.text("#bar"));
  eq(sim.table("Echo scans")[0]["Opened by"].slice(0, 9), "Dr Priya ", "the sheet records who opened it");

  section("typing: flags clear, checks run, the back page comes up");
  app.type("la4c", "58 x 50");
  ok(app.ev("S.cur.R.la4c") === "58 x 50" && app.ev("S.cur.R._unsure.indexOf('la4c')") < 0 && app.$("#f_la4c").className.indexOf("unsure") < 0, "correcting a field clears its unsure flag");
  ok(/unsure about 2 fields/.test(app.text("#unsureBox")), "and the count follows", app.text("#unsureBox"));
  ok(/Changed/.test(app.text("#bar")), "the bar says it changed", app.text("#bar"));
  app.type("lvef", "150");
  ok(app.$("#f_lvef").className.indexOf("warnf") >= 0 || app.$("#f_lvef").className.indexOf("bad") >= 0, "an implausible LVEF is marked", app.$("#f_lvef").className);
  ok(app.$("#h_lvef").textContent.length > 5, "with the reason under it", app.$("#h_lvef").textContent);
  app.type("lvef", "55-60");
  ok(!/warnf|bad/.test(app.$("#f_lvef").className) && app.$("#h_lvef").textContent === "", "and unmarked once put right", app.$("#f_lvef").className);
  ok(app.ev("S.cur.side") === "front", "front fields keep the front page up");
  app.type("pasp", "48");
  ok(app.ev("S.cur.side") === "back", "typing in a back-side field brings the back page up");
  app.type("doneBy", "Dr Mehta");
  ok(!/unread/.test(app.$("#f_doneBy").className), "a filled-in blank is no longer red");
  app.click("normal", app.$$(".frow").filter((r) => /Pericardium/.test(r.textContent))[0]);
  eq(val("peri"), "Normal; No Effusion", "the “normal” chip writes the row's normal wording");
  app.type("wilT", "3");
  ok(app.$("#f_wilTotal").className.indexOf("warnf") >= 0 || app.$("#f_wilTotal").className.indexOf("bad") >= 0, "a Wilkins total that no longer adds up is marked", app.$("#f_wilTotal").className);
  app.click("= sum");
  eq(val("wilTotal"), "10", "= sum re-adds it");
  const focusKept = app.$('[data-k="wilT"]') === app.w.document.querySelector('[data-k="wilT"]');
  ok(focusKept && !app.crash(), "typing never redraws the screen");

  section("a draft: kept in the sheet, shown again on another device");
  app.click("Save draft");
  await app.until(() => /Draft saved to the sheet/.test(app.text("#banners")), "the draft to be saved");
  ok(JSON.parse(sim.table("Echo scans")[0].Draft).pasp === "48" && sim.table("Echo scans")[0]["Draft by"] === "Dr Priya", "the draft is on the case's row");
  let app2 = openApp(sim, { sheetUrl: SHEET_URL, editKey: "edit", userName: "Dr Arjun" });
  await app2.until(() => app2.ev("S.home.cases") && !app2.ev("S.home.busy"), "the second device's list");
  ok(/Draft/.test(app2.text("#homeList")) && /by Dr Priya/.test(app2.text("#homeList")), "the list says a draft exists", app2.text("#homeList"));
  await app2.ev("openCase(S.home.cases[0].caseId)");
  ok(app2.$('[data-k="pasp"]').value === "48" && app2.$('[data-k="doneBy"]').value === "Dr Mehta" && /Showing the draft saved to the sheet/.test(app2.text("#app")), "the other device opens the draft", app2.text(".warn.blue"));
  await app2.until(() => app2.ev("S.cur.imgs.front.state") !== "loading" && app2.ev("S.cur.imgs.back.state") !== "loading", "the second device's page images");
  ok(!app2.crash() && !app2.errors.length, "no script errors on the second device", app2.errors);
  app2.close();

  section("Save & download Word");
  app.click("Save & download Word");
  await app.until(() => app.ev("S.cur.saved") && !app.ev("S.cur.saving"), "the save");
  let reg = sim.table("Echo 2026");
  eq(reg.length, 1, "one registry row");
  eq([reg[0]["Echo No"], reg[0].Name, reg[0].Date, reg[0].Age, reg[0].Sex, reg[0]["LVEF (%)"], reg[0]["PASP (mmHg)"], reg[0]["Study done by"], reg[0]["Checked by"], reg[0].Edits],
    ["E-111126-001", "RAMESH B. KUMAR", "11/11/26", "54", "M", "55-60", "48", "Dr Mehta", "Dr Priya", "0"], "the checked values are in the registry");
  ok(/drive\.google\.com\/file\/d\//.test(reg[0]["Front page"]) && reg[0]["Scan case id"] && reg[0]["Read by"], "with links to the page images and what read them", [reg[0]["Front page"], reg[0]["Read by"]]);
  eq(sim.table("Echo scans")[0].Status, "saved", "the case is marked saved");
  eq(reg[0]["Unsure fields"], "MV (2D); MV MG (mmHg)", "the flags the resident left as they were are recorded");
  ok(app.text("#unsureBox") === "" && app.$("#f_mvMg").className.indexOf("unsure") < 0, "and no longer raised once the report is saved", app.text("#unsureBox"));
  eq(app.saved.length, 1, "one Word file downloaded");
  eq(app.saved[0].name, "E-111126-001 RAMESH B KUMAR.docx", "named by echo number and patient");
  fs.writeFileSync(path.join(OUT, "app_report.docx"), Buffer.from(app.saved[0].bytes));
  let back = await app.ev("parseReportDocx")(new Uint8Array(app.saved[0].bytes));
  eq([back.length, back[0].echoNo, back[0].values.name, back[0].values.pasp, back[0].values.wilTotal, back[0].values.doneBy], [1, "E-111126-001", "RAMESH B. KUMAR", "48", "10", "Dr Mehta"], "the Word file carries the checked values");
  ok(/Saved as E-111126-001/.test(app.text("#app")) && /Print it for signature/.test(app.text("#app")), "the screen says what happened", app.text(".warn.okmsg"));
  ok(/Word file/.test(app.text("#bar")) && /Next to check/.test(app.text("#bar")) && !/Save draft/.test(app.text("#bar")), "the bar now offers the Word file and the next case", app.text("#bar"));
  app.click("Next to check");
  await app.until(() => app.ev("S.step") === "home", "back at the list (nothing else to check)");
  await app.until(() => !app.ev("S.home.busy") && app.ev("S.home.cases.length") === 1, "the refreshed list");
  eq(app.$$(".tab .n").map((x) => x.textContent), ["0", "0", "0", "1"], "the case moved to Saved");

  section("correcting a saved report in the app");
  app.click("Echo reports");
  await app.until(() => app.ev("S.reg.list") && !app.ev("S.reg.busy"), "the registry list");
  ok(/E-111126-001/.test(app.text("#regList")) && /EF 55-60%/.test(app.text("#regList")) && /checked by Dr Priya/.test(app.text("#regList")), "the report is listed", app.text("#regList"));
  app.click("Edit", app.$("#regList"));
  await app.until(() => app.ev("S.step") === "review" && app.$("#f_name"), "the saved report open");
  ok(/Editing the saved report/.test(app.text("#app")) && app.$('[data-k="pasp"]').value === "48" && /Saved in the registry/.test(app.text("#bar")), "it opens as saved", app.text("#bar"));
  await app.until(() => app.ev("S.cur.imgs.front.state") === "ok", "its page image, found through the registry row");
  app.type("tvReg", "Severe TR");
  ok(/Changed since it was saved/.test(app.text("#bar")), "the bar notices the change");
  app.click("Save only");
  await app.until(() => !app.ev("S.cur.saving") && /Saved in the registry/.test(app.text("#bar")), "the second save");
  reg = sim.table("Echo 2026");
  eq([reg.length, reg[0]["Echo No"], reg[0]["TV regurgitation"], reg[0].Edits, reg[0]["Checked by"]], [1, "E-111126-001", "Severe TR", "1", "Dr Priya"], "the same row is updated, the number unchanged");
  ok(/edited in the app by Dr Priya/.test(reg[0]["Last change"]), "and the change is recorded", reg[0]["Last change"]);
  eq(reg[0]["Unsure fields"], "MV (2D); MV MG (mmHg)", "the record of what was flagged survives a later edit");
  eq(app.saved.length, 1, "Save only makes no Word file");

  section("leaving with unsaved changes asks first");
  app.type("advice", "Review after TEE");
  app.w.__confirmAnswer = false; app.w.__confirms.length = 0;
  app.click("Echo reports");
  ok(app.ev("S.step") === "review" && /Leave without saving/.test(app.w.__confirms[0] || ""), "staying when the answer is no", app.w.__confirms);
  app.w.__confirmAnswer = true;
  app.click("Echo reports");
  await app.until(() => app.ev("S.step") === "reports" && app.ev("S.reg.list") && !app.ev("S.reg.busy"), "the reports screen");
  eq(sim.table("Echo 2026")[0].Advice, "TEE; Cardiology OPD follow up", "the abandoned change was not saved");

  section("an edited Word file is read back into the registry");
  // the report's Word file with three values changed by hand, as a resident would in Word
  const made = app.ev("buildReportDocx")([app.ev("reportFromFields")(sim.api("regGet", { key: "edit", echoNo: "E-111126-001" }).fields).R], { letterhead: app.ev("letterheadText()") });
  const files = await app.ev("readZipBytes")(new Uint8Array(made));
  const docFile = files.filter((f) => f.name === "word/document.xml")[0];
  let xml = new TextDecoder().decode(docFile.data);
  const swap = (from, to) => { const n = xml.split(">" + from + "<").length - 1; if (n !== 1) throw new Error("expected one “" + from + "” in the Word file, found " + n); xml = xml.replace(">" + from + "<", ">" + to + "<"); };
  swap("48", "52"); swap("Severe TR", "Moderate TR"); swap("Trivial AR", "Mild AR");
  docFile.data = new TextEncoder().encode(xml);
  const edited = app.ev("makeZip")(files.map((f) => ({ name: f.name, data: f.data })));
  fs.writeFileSync(path.join(OUT, "app_report_edited.docx"), Buffer.from(edited));
  await app.ev("readWord")({ files: [{ name: "E-111126-001 edited.docx", __buf: edited }], value: "" });
  ok(app.ev("S.reg.word") && app.ev("S.reg.word.list.length") === 1, "one report found in the file", app.text("#banners"));
  eq(app.ev("S.reg.word.list[0].changes.map(function (c) { return c.k + ':' + c.was + '>' + c.now; })"), ["avReg:Trivial AR>Mild AR", "tvReg:Severe TR>Moderate TR", "pasp:48>52"], "exactly the three changes are found");
  ok(/3 changes/.test(app.text("#app")) && /Review & save/.test(app.text("#app")), "and listed for the resident", app.text("#app").slice(-400));
  app.click("Review & save");
  await app.until(() => app.ev("S.step") === "review" && app.$("#f_pasp"), "the report open with the file's values");
  ok(app.$("#f_pasp").className.indexOf("changed") >= 0 && app.$('[data-k="pasp"]').value === "52" && /the registry has: 48/.test(app.$("#h_pasp").textContent), "changed fields are outlined with the registry's old value", app.$("#h_pasp").textContent);
  ok(/Read back from the Word file/.test(app.text("#app")) && /Changed since it was saved/.test(app.text("#bar")), "nothing is saved until confirmed");
  eq(sim.table("Echo 2026")[0]["PASP (mmHg)"], "48", "the registry is untouched so far");
  app.click("Save only");
  await app.until(() => !app.ev("S.cur.saving") && /Saved in the registry/.test(app.text("#bar")), "the save of the Word changes");
  reg = sim.table("Echo 2026");
  eq([reg[0]["PASP (mmHg)"], reg[0]["TV regurgitation"], reg[0]["AV regurgitation"], reg[0]["Clot / Vegetation"], reg[0].Edits], ["52", "Moderate TR", "Mild AR", "LAA clot", "2"], "the registry now holds the Word file's values, the rest untouched");
  ok(/edited Word file read back by Dr Priya/.test(reg[0]["Last change"]), "recorded as a Word edit", reg[0]["Last change"]);

  section("uploading from the device");
  app.click("Upload echo sheets");
  ok(/Upload sheets from this device/.test(app.text("#app")) && /Take a photo/.test(app.text("#app")), "the upload screen");
  app.ev("S.up.items").push({ id: 1, name: "ward 1.jpg", b64: jpg("G_front.jpg").toString("base64"), thumb: "data:image/jpeg;base64,AA==", w: 10, h: 10 },
    { id: 2, name: "ward 2.jpg", b64: jpg("G_back.jpg").toString("base64"), thumb: "data:image/jpeg;base64,AA==", w: 10, h: 10 });
  app.ev("S.up.seq = 2; render()");
  ok(app.$$(".tile").length === 2 && /1 sheet if each has both sides/.test(app.text("#app")), "the chosen pages are shown in order", app.text(".card .hint:last-of-type"));
  app.click("→", app.$$(".tile")[0]);
  eq(app.ev("S.up.items.map(function (x) { return x.name; })"), ["ward 2.jpg", "ward 1.jpg"], "a page can be moved");
  app.click("←", app.$$(".tile")[1]);
  eq(app.ev("S.up.items.map(function (x) { return x.name; })"), ["ward 1.jpg", "ward 2.jpg"], "and moved back");
  app.click("Upload & scan now");
  await app.until(() => app.ev("S.step") === "review" && app.ev("S.cur") && app.ev("S.cur.R.name") === "GITA PHOTO", "the uploaded sheet read and opened", 8000);
  eq([app.ev("S.cur.R.echoNo"), app.ev("S.cur.pairing")], ["E-111126-002", "uploaded from the app"], "it has the day's next echo number");
  ok(/Read: E-111126-002/.test(app.text("#banners")), "and is announced", app.text("#banners"));
  eq(app.ev("S.up.items.length"), 0, "the tray is emptied");

  section("a date corrected before the first save moves the echo number to that date");
  app.type("date", "09/11/26");
  app.click("Save & download Word");
  await app.until(() => app.ev("S.cur.saved") && !app.ev("S.cur.saving"), "the save");
  eq(app.ev("S.cur.R.echoNo"), "E-091126-001", "renumbered for the corrected date");
  ok(/echo number changed from E-111126-002 to E-091126-001/.test(app.text("#app")), "and the screen says so", app.text(".warn.okmsg"));
  eq(app.saved[app.saved.length - 1].name, "E-091126-001 GITA PHOTO.docx", "the Word file carries the new number");
  eq(sim.table("Echo counters").map((c) => c.Date + "=" + c["Last number"]).sort(), ["2026-11-09=1", "2026-11-11=1"], "the unused number went back");

  section("a report typed by hand, and the day's Word file");
  app.click("Echo reports");
  await app.until(() => app.ev("S.step") === "reports" && app.ev("S.reg.list") && !app.ev("S.reg.busy"), "the reports screen");
  app.click("New report by hand");
  ok(app.ev("S.step") === "review" && app.ev("S.cur.source") === "new" && !app.$("#pane"), "an empty report, no page pane");
  app.type("name", "HAND TYPED"); app.type("age", "61"); app.ev("setFR('sex','F')"); app.type("date", "09/11/26"); app.type("lvef", "45"); app.type("finalDx", "Mild LV dysfunction"); app.type("doneBy", "Dr Rao");
  app.click("Save only");
  await app.until(() => app.ev("S.cur.saved") && !app.ev("S.cur.saving"), "the save");
  eq(app.ev("S.cur.R.echoNo"), "E-091126-002", "it gets the next number of its date");
  app.ev("bkBack()"); await app.until(() => app.ev("S.step") !== "review", "Back leaves the sheet");
  await app.until(() => app.ev("S.step") === "reports" && app.ev("S.reg.list") && !app.ev("S.reg.busy"), "the reports screen again");
  eq(app.ev("S.reg.list.map(function (c) { return c.echoNo; })"), ["E-091126-002", "E-091126-001", "E-111126-001"], "three reports, newest first");
  app.$("#dayDate").value = "2026-11-09";
  const before = app.saved.length;
  app.click("Download the day’s Word file");
  await app.until(() => app.saved.length === before + 1 && !app.ev("S.reg.dayBusy"), "the day's file");
  eq(app.saved[before].name, "Echo reports 09-11-26 (2).docx", "one file for the day");
  fs.writeFileSync(path.join(OUT, "app_day.docx"), Buffer.from(app.saved[before].bytes));
  back = await app.ev("parseReportDocx")(new Uint8Array(app.saved[before].bytes));
  eq(back.map((r) => r.echoNo + " " + r.values.name), ["E-091126-001 GITA PHOTO", "E-091126-002 HAND TYPED"], "with both reports of that date, in number order");

  section("search, a single Word file from the list, removing a report");
  const box = app.$('input[placeholder^="Echo number, name"]');
  box.value = "gita"; box.dispatchEvent(new app.w.Event("input", { bubbles: true }));
  await app.until(() => !app.ev("S.reg.busy") && app.ev("S.reg.list.length") === 1, "the search", 3000);
  ok(/GITA PHOTO/.test(app.text("#regList")) && !/HAND TYPED/.test(app.text("#regList")), "search by name");
  ok(app.w.document.activeElement !== null && app.$('input[placeholder^="Echo number, name"]') === box, "the search box is not redrawn while typing");
  const n0 = app.saved.length;
  app.click("Word file", app.$("#regList"));
  await app.until(() => app.saved.length === n0 + 1 && !app.ev("S.reg.dl"), "the Word file from the list");
  eq(app.saved[n0].name, "E-091126-001 GITA PHOTO.docx", "any saved report can be printed again");
  box.value = ""; box.dispatchEvent(new app.w.Event("input", { bubbles: true }));
  await app.until(() => !app.ev("S.reg.busy") && app.ev("S.reg.list.length") === 3, "the full list", 3000);
  app.w.__confirms.length = 0;
  app.click("Remove", app.$$("#regList .pick")[0]);
  await app.until(() => !app.ev("S.reg.busy") && app.ev("S.reg.list.length") === 2, "the removal", 3000);
  ok(/Remove report E-091126-002/.test(app.w.__confirms[0]) && sim.table("Echo 2026").every((r) => r["Echo No"] !== "E-091126-002"), "removed after asking", app.w.__confirms);

  section("problems: a page that is not a proforma, sheets with a side missing, read again, dismiss");
  drop(sim, "other.jpg", 10 * 60000);
  drop(sim, "B_front.jpg", 10 * 60000);
  drop(sim, "H_front.jpg", 10 * 60000);
  app.ev("goHome()");
  await app.until(() => app.ev("S.step") === "home" && !app.ev("S.home.busy"), "the front screen");
  app.click("Scan the inbox now");
  await app.until(() => !app.ev("S.home.running") && !app.ev("S.home.busy") && app.ev("S.home.pages.length") >= 1 && app.ev("S.home.cases.length") === 4, "the scan", 8000);
  eq(app.$$(".tab .n").map((x) => x.textContent), ["2", "0", "1", "2"], "two to check, one problem, two saved");
  ok(/SUNITA DEVI/.test(app.text("#homeList")) && /front only/.test(app.text("#homeList")) && /BACK side/.test(app.text("#homeList")), "a sheet with no back is listed and flagged", app.text("#homeList"));
  eq(app.$$("#homeList .pick .who > b").map((b) => b.textContent.replace(/^E-\d{6}-\d{3}/, "")), ["SUNITA DEVI", "HARI LONE"], "to check: in the order they were scanned, oldest first");
  app.click("Problems");
  ok(/other.jpg/.test(app.text("#homeList")) && /ECG strip/.test(app.text("#homeList")) && /Read again/.test(app.text("#homeList")), "the stray page is under Problems with its reason", app.text("#homeList"));
  app.click("Clear", app.$("#homeList"));
  await app.until(() => !app.ev("S.home.busy") && app.ev("S.home.pages.length") === 0, "the page cleared");
  eq(sim.filesIn(sim.folder("Echo scans/Echo processed/Failed")), ["other.jpg"], "its file went to the Failed folder");
  app.click("To check");
  const runs = app.requests.filter((x) => x === "echoRunNow").length;
  app.w.__confirms.length = 0;
  app.click("Read again", app.$("#homeList"));
  await app.until(() => app.requests.filter((x) => x === "echoRunNow").length === runs + 1 && !app.ev("S.home.running") && !app.ev("S.home.busy"), "the re-read", 8000);
  ok(/Read this sheet again from scratch/.test(app.w.__confirms[0] || ""), "reading again asks first", app.w.__confirms);
  eq(sim.table("Echo scans").filter((c) => c.Name === "SUNITA DEVI").map((c) => c["Echo No"] + " " + c.Status), ["E-101126-001 scanned"], "read again, same echo number");
  app.w.__confirms.length = 0;
  app.click("Dismiss", app.$("#homeList"));
  await app.until(() => !app.ev("S.home.busy") && app.ev("S.home.cases.filter(function (c) { return c.status === 'scanned'; }).length") === 1, "the dismissal");
  ok(/Remove this case from the lists/.test(app.w.__confirms[0]) && sim.table("Echo scans").filter((c) => c.Name === "SUNITA DEVI")[0].Status === "dismissed", "a case can be dismissed");
  eq(sim.table("Echo 2026").length, 2, "and makes no registry row");
  const fbox = app.$('input[placeholder^="Find by echo number"]');
  fbox.value = "gita"; fbox.dispatchEvent(new app.w.Event("input", { bubbles: true }));
  eq(app.$$(".tab .n").map((x) => x.textContent), ["0", "0", "0", "1"], "the lists can be searched");
  fbox.value = ""; fbox.dispatchEvent(new app.w.Event("input", { bubbles: true }));

  section("the scanner's notes and flags stay with the report through later edits");
  app.click("Open & check");
  await app.until(() => app.ev("S.step") === "review" && app.ev("S.cur.R.name") === "HARI LONE", "the front-only case");
  ok(/From the scanner/.test(app.text("#app")) && /BACK side/.test(app.text("#app")) && app.ev("S.cur.imgs.back.state") === "none", "the missing back is said on the review screen", app.text(".warn.amber"));
  app.click("Save only");
  await app.until(() => app.ev("S.cur.saved") && !app.ev("S.cur.saving"), "the save");
  const hariNo = app.ev("S.cur.R.echoNo");
  let hari = sim.table("Echo 2026").filter((r) => r["Echo No"] === hariNo)[0];
  ok(/BACK side/.test(hari["Scanner notes"]) && hari["Unsure fields"] === "LA 4C (mm); MV (2D)", "notes and flags are in the registry row", [hari["Scanner notes"], hari["Unsure fields"]]);
  app.ev("bkBack()"); await app.until(() => app.ev("S.step") !== "review", "Back leaves the sheet");
  await app.until(() => app.ev("S.step") === "home" && !app.ev("S.home.busy"), "the front screen");
  app.click("Echo reports");
  await app.until(() => app.ev("S.step") === "reports" && app.ev("S.reg.list") && !app.ev("S.reg.busy"), "the reports screen");
  await app.ev("openReport('" + hariNo + "')");
  ok(app.text("#unsureBox") === "" && !/From the scanner/.test(app.text("#app")), "a saved report opens without the flags", app.text("#unsureBox"));
  app.type("advice", "Repeat echo after 6 months");
  app.click("Save only");
  await app.until(() => !app.ev("S.cur.saving") && /Saved in the registry/.test(app.text("#bar")), "the edit saved");
  hari = sim.table("Echo 2026").filter((r) => r["Echo No"] === hariNo)[0];
  ok(/BACK side/.test(hari["Scanner notes"]) && hari["Unsure fields"] === "LA 4C (mm); MV (2D)" && hari.Advice === "Repeat echo after 6 months" && hari.Edits === "1", "the edit keeps the scanner's notes and flags", hari);
  app.ev("bkBack()"); await app.until(() => app.ev("S.step") !== "review", "Back leaves the sheet");
  await app.until(() => app.ev("S.step") === "reports" && app.ev("S.reg.list") && !app.ev("S.reg.busy"), "the reports screen");

  section("settings shared through the sheet");
  app.ev("go('settings')");
  await app.until(() => app.ev("S.shared.loaded") && /Doctors on the report/.test(app.text("#app")) && app.$("#schFrom"), "the settings screen");
  ok(/Reads with/.test(app.text("#app")) && /At any hour/.test(app.text("#app")) && /Kept for the latest 1500 checked cases/.test(app.text("#app")), "the scanner's settings are shown", app.text("#app").slice(0, 300));
  await app.ev("testSheet()");
  ok(new RegExp("Connected\\. This device can save and edit\\. Sheet script: release " + VER.replace(".", "\\.")).test(app.text("#sheetTest")) && /Scanner: on, every 5 min/.test(app.text("#sheetTest")), "Test connection", app.text("#sheetTest"));
  app.$("#schFrom").value = "07:00"; app.$("#schTo").value = "21:30"; app.$("#schRes").value = "10";
  app.click("Save these hours");
  await app.until(() => /Scan times saved/.test(app.text("#banners")), "the scan window saved");
  eq([sim.props.ECHO_WINDOW, sim.props.ECHO_RESERVE], ["07:00-21:30", "10"], "kept in the script's properties");
  ok(/Only between 07:00–21:30/.test(app.text("#app")), "and shown", app.text("#app").match(/When the automatic check may read\.[^.]*\./));
  app.click("Read at any hour");
  await app.until(() => sim.props.ECHO_WINDOW === "always", "back to any hour");
  app.click("Keep 3000");
  await app.until(() => sim.props.ECHO_KEEP === "3000", "the keep limit");
  app.click("Keep everything");
  await app.until(() => sim.props.ECHO_HOUSEKEEP_OFF === "1", "housekeeping off");
  const ta = app.$("textarea");
  ta.value = "Dr. A B | Professor & Head | L\nDr. C D | Associate Professor | R"; ta.dispatchEvent(new app.w.Event("input", { bubbles: true }));
  await app.until(() => /Saved to the sheet/.test(app.text("#lhStatus")), "the letterhead saved", 5000);
  ok(/Dr\. A B/.test(sim.table("Echo settings")[0].Value), "the letterhead is in the sheet", sim.table("Echo settings"));
  const lhDoc = await app.ev("readZipBytes")(new Uint8Array(app.ev("buildReportDocx")([app.ev("blankReport()")], { letterhead: app.ev("letterheadText()") })));
  const lhXml = new TextDecoder().decode(lhDoc.filter((f) => f.name === "word/document.xml")[0].data);
  ok(/Dr\. A B/.test(lhXml) && /Associate Professor/.test(lhXml) && !/Nathani/.test(lhXml), "and is what the next report prints");
  app.click("Problem log");
  ok(/Problem log/.test(app.text("#app")), "the problem log opens");
  ok(!app.crash() && !app.errors.length, "no script errors in the whole session", app.errors.concat([app.crash()]));
  app.close();

  /* ------------------------------------------------------------------ */
  section("a device without the edit key can look but not change");
  app = openApp(sim, { sheetUrl: SHEET_URL, editKey: "", userName: "" });
  await app.until(() => app.ev("S.home.cases") && !app.ev("S.home.busy"), "the list");
  ok(!/Scan the inbox now/.test(app.text("#homeTop")) && app.ev("S.home.canEdit") === false, "no scan button");
  app.click("Saved");
  ok(/GITA PHOTO/.test(app.text("#homeList")) && /Word file/.test(app.text("#homeList")), "saved reports can be seen and printed");
  app.click("Open", app.$("#homeList"));
  await app.until(() => app.ev("S.step") === "review" && app.$("#f_name"), "a saved report open");
  app.type("pasp", "99");
  ok(app.$$("#bar button").filter((b) => /Save/.test(b.textContent)).every((b) => b.disabled) && /Add the edit key/.test(app.text("#bar")), "saving is off without the key", app.text("#bar"));
  const res = sim.api("regSave", { key: "", headers: ["Echo No", "Name"], values: ["E-091126-001", "X"], types: ["t", "t"], echoNo: "E-091126-001" });
  ok(!res.ok && /view-only/.test(res.error), "and the sheet refuses it too", res);
  app.w.__confirmAnswer = true;
  app.click("Upload echo sheets");
  ok(/Uploading needs the Google Sheet URL and the edit key/.test(app.text("#app")), "upload says what is missing");
  app.click("Echo reports");
  await app.until(() => app.ev("S.reg.list") && !app.ev("S.reg.busy"), "the registry list");
  ok(!/New report by hand/.test(app.text("#app")) && !/Remove/.test(app.text("#regList")) && !/Read back an edited Word report/.test(app.text("#app")), "no editing tools are offered");
  ok(!app.crash() && !app.errors.length, "no script errors", app.errors);
  app.close();

  section("a sheet that needs a key even to read");
  let sim2 = newSim({ VIEW_KEY: "look" });
  sim2.call("setupEchoScanner");
  app = openApp(sim2, { sheetUrl: SHEET_URL, editKey: "", userName: "" });
  await app.until(() => app.ev("S.home.err") && !app.ev("S.home.busy"), "the refusal");
  ok(/needs a key/.test(app.text("#app")) && app.ev("S.home.needsKey"), "the app says a key is needed", app.text("#app"));
  app.close();
  app = openApp(sim2, { sheetUrl: SHEET_URL, editKey: "look", userName: "" });
  await app.until(() => app.ev("S.home.cases") && !app.ev("S.home.busy"), "the list with the view key");
  ok(app.ev("S.home.canEdit") === false && !app.ev("S.home.err"), "the view key reads, and cannot edit");
  app.close();

  section("the app and the sheet's script are released under one number");
  app = openApp(sim, { sheetUrl: SHEET_URL, editKey: "edit", userName: "" });
  await app.until(() => app.ev("S.home.cases") && !app.ev("S.home.busy"), "the list");
  ok(!/script release/.test(app.text("#app")) && !/newer than this app/.test(app.text("#app")), "matching releases: nothing is said");
  sim.sandbox.ECHO._peek("SCRIPT_RELEASE = " + JSON.stringify("0.9"));
  app.click("Refresh");
  await app.until(() => app.text("#app").indexOf("The sheet is running script release 0.9; this app is " + VER) >= 0, "the warning that the sheet's script is older");
  ok(app.text("#app").indexOf("next deploy from GitHub (Echo.gs)") >= 0, "it says the deploy brings the script");
  sim.sandbox.ECHO._peek("SCRIPT_RELEASE = " + JSON.stringify("99.9"));
  app.click("Refresh");
  await app.until(() => app.text("#app").indexOf("newer than this app (" + VER + ")") >= 0, "the hint that this page is the older one");
  sim.sandbox.ECHO._peek("SCRIPT_RELEASE = " + JSON.stringify(VER));
  ok(!app.crash() && !app.errors.length, "no script errors", app.errors);
  app.close();

  section("no connection, a wrong URL, a set-up link");
  app = openApp(sim, { sheetUrl: SHEET_URL, editKey: "edit", userName: "" });
  await app.until(() => app.ev("S.home.cases") && !app.ev("S.home.busy"), "the list");
  app.w.__offline = true;
  app.click("Refresh");
  await app.until(() => app.ev("S.home.err") && !app.ev("S.home.busy"), "the failure");
  ok(/Could not reach the sheet/.test(app.text("#app")) && app.ev("S.home.cases.length") >= 1, "a failed refresh says so and keeps the list", app.text(".warn.err"));
  app.w.__offline = false;
  app.ev("go('settings')");
  const urlBox = app.$('input[placeholder^="https://script.google.com"]');
  urlBox.value = "https://script.google.com/home/projects/abc/edit"; urlBox.dispatchEvent(new app.w.Event("input", { bubbles: true }));
  await app.ev("testSheet()");
  ok(/script EDITOR/.test(app.text("#sheetTest")), "the editor's address is recognised as the wrong URL", app.text("#sheetTest"));
  ok(!app.crash() && !app.errors.length, "no script errors", app.errors);
  app.close();
  app = openApp(sim, null, { hash: "#sheet=" + encodeURIComponent(SHEET_URL) });
  await app.until(() => app.ev("S.home.cases") && !app.ev("S.home.busy"), "the list on a device set up by link");
  ok(app.ev("S.cfg.sheetUrl") === SHEET_URL && JSON.parse(app.w.localStorage.getItem("echo.cfg.v1")).sheetUrl === SHEET_URL && app.w.location.hash === "", "a set-up link sets the sheet and is cleared from the address bar");
  app.close();

  section("one app with the CAG · PTCA scanner: shared settings, the menu, echo's own books");
  app = openApp(sim, null, { cathCfg: { sheetUrl: SHEET_URL, editKey: "edit", userName: "Dr Cath", model: "x" } });
  await app.until(() => app.ev("S.home.cases") && !app.ev("S.home.busy"), "the list, with only the CAG · PTCA settings on this device");
  ok(app.ev("S.cfg.sheetUrl") === SHEET_URL && app.ev("S.cfg.editKey") === "edit" && app.ev("S.cfg.userName") === "Dr Cath", "the sheet URL, key and name come from the CAG · PTCA pages");
  ok(app.$("#appnav") && app.$('#appnav a[href="index.html#view=batch"]') && /CAG · PTCA Scanner/.test(app.text("#appnav")), "the menu leads back to the CAG · PTCA scanner");
  eq(app.$$("#appnav .navi.navpc.sub").map((x) => x.textContent.replace(/\d+$/, "").trim()), ["Echo inbox", "Upload echo sheets", "Echo reports", "Echo costs & thinking", "Echo scan accuracy", "Echo training data", "Echo settings"], "the echo pages in the PC menu");
  eq(app.$$("#appnav .navph").map((x) => x.textContent.trim()), ["Inbox", "ECG", "ECG upload", "Films", "Scan", "Cases", "More"], "the phone's bottom bar");
  app.ev("go('settings')");
  const nameBox = app.$('input[placeholder="e.g. Dr Priyanka"]');
  nameBox.value = "Dr Echo"; nameBox.dispatchEvent(new app.w.Event("input", { bubbles: true }));
  const cathCfg = JSON.parse(app.w.localStorage.getItem("cag2.config.gemini.v2"));
  ok(cathCfg.userName === "Dr Echo" && cathCfg.model === "x", "a change here reaches the CAG · PTCA settings and keeps the rest of them", cathCfg);

  // the books
  const acc0 = sim.table("Echo accuracy");
  ok(acc0.length >= 1 && acc0.some((r) => Number(r.Fields) > 10 && Number(r.Wrong) + Number(r.Missed) > 0), "saving scanned reports filled the Echo accuracy tab", acc0.map((r) => [r["Echo No"], r.Fields, r.Wrong, r.Missed]));
  const ch = JSON.parse(acc0.filter((r) => Number(r.Wrong) + Number(r.Missed) > 0)[0].Changes);
  ok(ch.some((c) => c.h === "Study done by" && !c.from && c.to === "Dr Mehta"), "a blank the resident filled in counts as missed", ch);
  ok(sim.table("Echo training").length >= 1 && sim.folder("Echo scans/Echo training data"), "and the training tab and folder");
  app.click("Echo costs & thinking");
  await app.until(() => app.ev("S.books.costs.rows") && !app.ev("S.books.costs.busy"), "the costs");
  ok(/per echo/.test(app.text("#app")) && /₹/.test(app.text(".tiles4")) && app.$$(".tbl tr").length > 2, "costs: tiles and the table by model and thinking", app.text(".tiles4"));
  ok(/Echo is still using the CAG · PTCA scanner’s Gemini key/.test(app.text("#app")), "it says when echo borrows the cath key");
  app.click("Medium");
  await app.until(() => sim.props.ECHO_THINKING === "medium", "thinking set to medium");
  ok(!sim.props.THINKING, "the cath scanner's thinking setting is not touched");
  app.click("Echo scan accuracy");
  await app.until(() => app.ev("S.books.acc.rows") && !app.ev("S.books.acc.busy"), "the accuracy");
  ok(/Fields corrected most/.test(app.text("#app")) && /Study done by/.test(app.text("#app")), "accuracy: the fields corrected most", app.text("#app").slice(0, 400));
  app.click("Echo training data");
  await app.until(() => app.ev("S.books.train.rows") && !app.ev("S.books.train.busy"), "the training list");
  app.click("Download all labels (.jsonl)");
  await app.until(() => app.w.__saved.some((x) => /\.jsonl$/.test(x.name)), "the labels file");
  const jl = Buffer.from(app.w.__saved.filter((x) => /\.jsonl$/.test(x.name))[0].bytes).toString("utf8").trim().split("\n").map(JSON.parse);
  ok(jl.length >= 1 && jl[0].schema === "echo-labels/1" && jl[0].checked && jl[0].scanned && /drive/.test(jl[0].folder), "one JSON line per labelled report", jl[0]);
  ok(!app.crash() && !app.errors.length, "no script errors", app.errors);
  app.close();

  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log("\nTEST CRASHED: " + (e && e.stack || e)); console.log(passed + " passed, " + (failed + 1) + " failed"); process.exit(1); });
