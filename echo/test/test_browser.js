/* The built app in a real (headless) Chromium, its requests answered by the simulated sheet script.
   Covers what a simulated page cannot: canvas work on photos, splitting a PDF with pdf.js, drawing a
   PDF page beside the form, real downloads, and reading back a Word file that another editor re-saved.
   Also takes screenshots of every screen (test/out/shots). */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium } = require("/opt/npm-tools/node_modules/playwright");
const { makeSim } = require("./gas_sim.js");
const VER = process.argv[2] || "1.0";
const A = path.join(__dirname, "assets");
const ROOT = path.join(__dirname, "..");
const GS = path.join(ROOT, "dist", "Echo" + VER + ".gs");
const HTML = path.join(ROOT, "dist", "echo" + VER + ".html");
const OUT = path.join(__dirname, "out");
const SHOTS = path.join(OUT, "shots");
fs.mkdirSync(SHOTS, { recursive: true });
const SK = "/root/.claude/skills/synced/17e7f2ea-1807-45a7-9076-4d6ba07b0b49_60e8f2f9-b239-46df-be8d-f774ddf64f2b/docx/scripts";
const PDFJS = path.join(__dirname, "vendor", "pdfjs", "package", "build");

let failed = 0, passed = 0;
function ok(cond, what, extra) { if (cond) passed++; else { failed++; console.log("  ✗ " + what + (extra !== undefined ? "  →  " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : "")); } }
function eq(a, b, what) { ok(JSON.stringify(a) === JSON.stringify(b), what, { got: a, want: b }); }
function section(t) { console.log("\n== " + t); }

const v1Front = { side: "front", form: "v1", name: "RAMESH B. KUMAR", age: "54 yrs", sex: "Male", date: "11.11.26", clinical: "RHD, MS — for assessment",
  m: { la: "52", ao: "28 mm", intersinusAv: "30", lvidd: "46", lvids: "30", lvef: "55-60", la4c: "58 x 49", ra: "40", ivsd: "10", lvpwd: "9", rvid: "28" },
  rwma: { note: "Nil" }, f2d: { mv: { struck: true, note: "Thickened, doming AML, restricted PML" }, ivc: { mm: "14" }, clot: { struck: true, note: "LAA clot" } }, unsure: ["m.la4c", "f2d.mv"] };
const v1Back = { side: "back", form: "v1", wilkins: { t: "2", m: "2", sv: "3", c: "2", total: "9" }, dd: { note: "Grade I" },
  dop: { mv: { pg: "18", mg: "10-12", area: "0.9", reg: "Mild MR" }, av: { reg: "Trivial AR" }, tv: { pg: "36", reg: "Mod TR" } },
  tapse: "18", sPrime: "10.5", tvAnnulus: "34", pah: { note: "Moderate" }, pasp: "47 mmHg",
  finalDx: ["1. RHD", "2. Severe MS (MVA 0.9 cm2), Wilkins score 9", "Mild MR, Mod TR, Moderate PAH", "LAA clot", "Normal LV systolic function"],
  advice: "TEE; Cardiology OPD follow up", reviewedBy: "Dr S. Yadav", doneBy: "?", unsure: ["dop.mv.mg"] };
const v2Front = { side: "front", form: "v2", name: "SUNITA DEVI", age: "38", sex: "F", date: "10/11/26", ipdNo: "0045 12", clinical: "DOE on exertion, murmur",
  m: { la: "36", ao: "27", lvidd: "44", lvids: "28", lvef: "60", ra: "44", rvid: "34" }, rwma: { ticks: ["No RWMA"] }, allNormal: true,
  f2d: { ias: { ticks: ["ASD", "L→R"], size: "12" }, ivc: { mm: "24", ticks: ["Dilated, non-collapsing"] } }, unsure: ["m.rvid"] };
const v2Back = { side: "back", form: "v2", backName: "Sunita Devi", backDate: "10/11/26", dd: { ticks: ["Grade II"] },
  dop: { mv: { reg: "Mild" }, tv: { pg: "40", reg: "Moderate" } }, tapse: "17", pah: { ticks: ["Moderate"] }, pasp: "50",
  arch: { ticks: ["Left sided", "No evidence of coarctation"] }, finalDx: ["OS ASD (12 mm) with L→R shunt", "Dilated RA / RV", "Moderate TR, Moderate PAH (PASP 50 mmHg)", "Normal LV systolic function, LVEF 60%"],
  advice: ["TEE for rims; device closure work-up"], doneBy: "Dr Patil", reviewedBy: "Dr M. Phadke" };
const jpg = (n) => fs.readFileSync(path.join(A, n));
const readings = [
  { needle: jpg("A_front.jpg"), json: v1Front }, { needle: jpg("A_back.jpg"), json: v1Back },
  { needle: jpg("F_front_sideways.jpg"), json: Object.assign({}, v1Front, { name: "FAROOQ SIDEWAYS", date: "10/11/26", unsure: [] }) },
  { needle: jpg("F_back_sideways.jpg"), json: Object.assign({}, v1Back, { doneBy: "Dr Rao", unsure: [] }) },
  { needle: jpg("other.jpg"), json: { side: "other", why: "an ECG strip" } },
];

(async function () {
  const sim = makeSim({ props: { GEMINI_KEY: "k", EDIT_KEY: "edit", ECHO_HALF_PRICE: "off", ECHO_WINDOW: "always" } });
  sim.load(GS);
  sim.queue = [];                                   // answers for pages uploaded from the app (re-encoded there, so not recognisable by their bytes)
  sim.seen = [];
  sim.gemini = (q) => {
    sim.seen.push({ mime: q.mime, n: q.bytes.length });
    for (const r of readings) if (q.bytes.includes(r.needle)) return r.json;
    if (sim.queue.length) return sim.queue.shift();
    return { side: "other", why: "unknown test page" };
  };
  sim.call("setupEchoScanner");
  const drop = (name, ageMs) => sim.makeFile(name, /\.pdf$/i.test(name) ? "application/pdf" : "image/jpeg", sim.toSigned(fs.readFileSync(path.join(A, name))), sim.folder("Echo scans/Echo scan uploads"), { created: sim.clock.now - (ageMs == null ? 3 * 60000 : ageMs) });

  const SHEET_URL = "https://script.google.com/macros/s/TEST/exec";
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, deviceScaleFactor: 1 });
  await context.addInitScript((cfg) => { if (!localStorage.getItem("echo.cfg.v1")) localStorage.setItem("echo.cfg.v1", JSON.stringify(cfg)); },
    { sheetUrl: SHEET_URL, editKey: "edit", userName: "Dr Priya" });
  const blocked = [];
  await context.route("**/*", async (route) => {
    const req = route.request(), url = req.url();
    const cors = { "access-control-allow-origin": "*" };
    if (url.startsWith("https://echo.example/")) return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fs.readFileSync(HTML) });
    if (url === SHEET_URL + "?app=echo") {
      const body = JSON.parse(req.postData() || "{}");
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(sim.api(body.action, body)) });
    }
    if (/cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\/3\.11\.174\/pdf\.min\.js$/.test(url)) return route.fulfill({ status: 200, contentType: "application/javascript", headers: cors, body: fs.readFileSync(path.join(PDFJS, "pdf.min.js")) });
    if (/cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\/3\.11\.174\/pdf\.worker\.min\.js$/.test(url)) return route.fulfill({ status: 200, contentType: "application/javascript", headers: cors, body: fs.readFileSync(path.join(PDFJS, "pdf.worker.min.js")) });
    if (/^(blob|data):/.test(url)) return route.continue();
    blocked.push(url);
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
  page.on("dialog", (d) => d.accept());
  const shot = async (name, o) => { await page.waitForTimeout(150); await page.screenshot(Object.assign({ path: path.join(SHOTS, name + ".png"), fullPage: true }, o || {})); };
  const S = (expr) => page.evaluate(expr);
  const waitFor = (expr, ms) => page.waitForFunction(expr, null, { timeout: ms || 15000 });
  const text = async (sel) => ((await page.locator(sel).first().textContent()) || "").replace(/\s+/g, " ").trim();
  const button = (label, scope) => (scope ? page.locator(scope) : page).locator("button, a.b").filter({ hasText: label }).first();

  /* ------------------------------------------------------------------ */
  section("the front screen in a real browser");
  drop("two_page_A.pdf");
  await page.goto("https://echo.example/echoscanner.html");
  await waitFor("S.home.cases && !S.home.busy");
  ok(sim.api("echoStatus", { key: "edit" }).promptVersion === VER, "the reading prompt reached the sheet");
  await button("Scan the inbox now").click();
  await waitFor("S.home.cases.length === 1 && !S.home.running && !S.home.busy");
  ok(/E-111126-001/.test(await text("#homeList")), "the scanned case is listed");
  await shot("1-home");

  // the list refreshes itself every minute: someone typing in the search box must not lose the cursor
  await page.locator("#homeQ").click();
  await page.keyboard.type("rame");
  await S("loadHome(true)");
  await waitFor("!S.home.busy");
  await page.keyboard.type("sh");
  eq(await S("[document.activeElement && document.activeElement.id, document.getElementById('homeQ').value, S.home.q]"), ["homeQ", "ramesh", "ramesh"], "a refresh in the middle of typing in the search box does not interrupt it");
  ok(/E-111126-001/.test(await text("#homeList")), "and the search still finds the case");
  await page.locator("#homeQ").fill("");

  section("the review screen: the page beside the form");
  await button("Open & check").click();
  await waitFor("S.step === 'review' && S.cur.imgs.front.state === 'ok' && S.cur.imgs.back.state === 'ok'");
  const img = await page.evaluate(() => { const im = document.querySelector("#pane img"); return { w: im.naturalWidth, h: im.naturalHeight, src: im.src.slice(0, 5), paneW: document.querySelector("#pane").getBoundingClientRect().width, formX: document.querySelector("#f_name").getBoundingClientRect().left }; });
  ok(img.w === 900 && img.h === 1270 && img.src === "blob:", "the page photo is really shown", img);
  ok(img.paneW > 500 && img.formX > img.paneW, "two columns on a wide screen: page left, form right", img);
  await shot("2-review-desktop", { fullPage: false });
  await page.locator('[data-k="pasp"]').focus();
  await waitFor("S.cur.side === 'back'");
  await page.locator('[data-k="pasp"]').fill("48");
  await page.locator('[data-k="doneBy"]').fill("Dr Mehta");
  eq(await S("[S.cur.R.pasp, S.cur.R.doneBy]"), ["48", "Dr Mehta"], "typing reaches the report");
  const sticky = await page.evaluate(async () => { window.scrollTo(0, 600); await new Promise((r) => setTimeout(r, 100)); const r = document.querySelector("#pane").getBoundingClientRect(); return r.top; });
  ok(sticky >= 0 && sticky < 40, "the page stays in view while the form scrolls", sticky);
  await button("Zoom").click();
  ok(await page.evaluate(() => document.querySelector("#pane .view").classList.contains("zoom")), "the page can be zoomed");
  await button("Turn").click();
  await waitFor("S.cur.imgs[S.cur.side].url.slice(0, 5) === 'data:'");
  const turned = await page.evaluate(() => new Promise((res) => { const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.src = S.cur.imgs[S.cur.side].url; }));
  ok(turned[0] > turned[1], "and turned a quarter (it is now wider than tall)", turned);
  await page.evaluate(() => window.scrollTo(0, 0));

  section("Save & download Word: a real download that Word's schema accepts");
  let [download] = await Promise.all([page.waitForEvent("download"), button("Save & download Word").click()]);
  eq(download.suggestedFilename(), "E-111126-001 RAMESH B KUMAR.docx", "the browser is handed the file under its name");
  const f1 = path.join(OUT, "browser_report.docx");
  await download.saveAs(f1);
  await waitFor("S.cur.saved && !S.cur.saving");
  let v = "";
  try { v = execFileSync("python3", [SK + "/office/validate.py", f1], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { v = String(e.stdout || "") + String(e.stderr || ""); }
  ok(/valid|passed|no errors/i.test(v) && !/FAILED|error:/i.test(v), "the downloaded file passes the Word schema check", v.slice(0, 500));
  execFileSync("python3", [SK + "/office/soffice.py", "--headless", "--convert-to", "pdf", "--outdir", OUT, f1], { stdio: "ignore" });
  eq(Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [path.join(OUT, "browser_report.pdf")], { encoding: "utf8" }))[1]), 1, "and prints on one page");
  eq(sim.table("Echo 2026").map((r) => r["Echo No"] + "|" + r.Name + "|" + r["PASP (mmHg)"] + "|" + r["Study done by"]), ["E-111126-001|RAMESH B. KUMAR|48|Dr Mehta"], "the registry has the checked values");
  await shot("3-review-saved", { fullPage: false });

  section("uploading from the device: photos through the canvas, a PDF through pdf.js");
  await button("Upload").click();
  sim.queue.push(v2Front, v2Back);
  await page.locator("#upFiles").setInputFiles([path.join(ROOT, "proforma", "pg-1.jpg"), path.join(ROOT, "proforma", "pg-2.jpg")]);
  await waitFor("S.up.items.length === 2 && !S.up.busy");
  const items = await S("S.up.items.map(function (x) { return [x.name, x.w, x.h, x.b64.length > 20000, x.thumb.slice(0, 22)]; })");
  ok(items.every((x) => x[1] > 800 && x[2] > x[1] && x[3] && x[4] === "data:image/jpeg;base64"), "photos are prepared (scaled copy + thumbnail)", items);
  await shot("4-upload");
  await button("Upload & scan now").click();
  await waitFor("S.step === 'review' && S.cur && S.cur.R.name === 'SUNITA DEVI'", 30000);
  eq(await S("[S.cur.R.echoNo, S.cur.R.ipdNo, S.cur.R.ias, S.cur.R.ivc, S.cur.R.dd, S.cur.R.pah]"), ["E-101126-001", "004512", "ASD, 12 mm, L→R shunt", "Dilated, non-collapsing", "Grade II", "Moderate"], "the uploaded sheet was read and opened");
  ok(sim.seen.slice(-2).every((x) => x.mime === "image/jpeg" && x.n > 20000), "each uploaded page went to Gemini as a JPEG", sim.seen.slice(-2));
  await waitFor("S.cur.imgs.front.state === 'ok' && S.cur.imgs.back.state === 'ok'");
  await shot("5-review-v2-desktop", { fullPage: false });
  await shot("5b-review-v2-full");
  [download] = await Promise.all([page.waitForEvent("download"), button("Save & download Word").click()]);
  await download.saveAs(path.join(OUT, "browser_report_v2.docx"));
  await waitFor("S.cur.saved && !S.cur.saving");

  await button("Upload").click();
  await page.locator("#upFiles").setInputFiles([path.join(A, "bulk_CDE.pdf")]);
  await waitFor("S.up.items.length === 6 && !S.up.busy", 30000);
  const pdfItems = await S("S.up.items.map(function (x) { return [x.name, x.w, x.h]; })");
  ok(pdfItems.length === 6 && /bulk_CDE p1\.jpg/.test(pdfItems[0][0]) && pdfItems.every((x) => Math.max(x[1], x[2]) === 1800), "a 6-page PDF is split into six page images by pdf.js", pdfItems);
  await shot("4b-upload-pdf");
  await page.evaluate(() => { S.up.items = []; render(); });

  section("a page kept as a one-page PDF is drawn beside the form");
  drop("rotated_F.pdf");
  await button("Echo scans").click();
  await waitFor("S.step === 'home' && !S.home.busy");
  await button("Scan the inbox now").click();
  await waitFor("!S.home.running && !S.home.busy && S.home.cases.some(function (c) { return c.name === 'FAROOQ SIDEWAYS'; })", 30000);
  ok(sim.seen.slice(-2).every((x) => x.mime === "application/pdf"), "the sideways pages went to Gemini as one-page PDFs", sim.seen.slice(-2));
  await button("Open & check").click();
  await waitFor("S.step === 'review' && S.cur.imgs.front.state !== 'loading' && S.cur.imgs.back.state !== 'loading'", 30000);
  const pdfImg = await S("[S.cur.imgs.front.state, String(S.cur.imgs.front.url).slice(0, 22), S.cur.imgs.front.msg || '']");
  eq(pdfImg.slice(0, 2), ["ok", "data:image/jpeg;base64"], "pdf.js drew the PDF page into an image");
  await shot("6-review-pdf-page", { fullPage: false });

  section("the same screens on a phone");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth, pane: document.querySelector("#pane").getBoundingClientRect().width, bar: document.querySelector("#bar").getBoundingClientRect().height }));
  ok(m.sw <= m.w + 1, "nothing is wider than the phone's screen (no sideways scrolling)", m);
  await shot("7-review-phone", { fullPage: false });
  await shot("7b-review-phone-full");
  await page.locator("#subnav button").filter({ hasText: "Echo inbox" }).first().click();
  await waitFor("S.step === 'home' && !S.home.busy");
  const mh = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  ok(mh.sw <= mh.w + 1, "the front screen fits a phone", mh);
  await shot("8-home-phone");
  await page.setViewportSize({ width: 1440, height: 900 });

  section("reports, the day's file, and a Word file re-saved by another editor read back");
  await button("Echo reports").click();
  await waitFor("S.step === 'reports' && S.reg.list && !S.reg.busy");
  eq(await S("S.reg.list.map(function (c) { return c.echoNo; })"), ["E-101126-001", "E-111126-001"], "both saved reports are listed");
  await shot("9-reports");
  // LibreOffice opens the downloaded report and saves it again (compressed, restructured XML), then one value is changed
  const lo = path.join(OUT, "lo_browser");
  fs.mkdirSync(lo, { recursive: true });
  execFileSync("python3", [SK + "/office/soffice.py", "--headless", "--convert-to", "docx", "--outdir", lo, f1], { stdio: "ignore" });
  const edited = path.join(OUT, "browser_report_edited.docx");
  execFileSync("python3", ["-c", `
import zipfile, sys
src, dst = sys.argv[1], sys.argv[2]
zin = zipfile.ZipFile(src); zout = zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED)
n = 0
for it in zin.infolist():
    data = zin.read(it.filename)
    if it.filename == "word/document.xml":
        x = data.decode("utf8")
        n = x.count(">Dr Mehta<")
        x = x.replace(">Dr Mehta<", ">Dr Mehta / Dr Rao<")
        data = x.encode("utf8")
    zout.writestr(it, data)
zout.close()
assert n == 1, n
`, path.join(lo, "browser_report.docx"), edited]);
  await page.locator("#wordFile").setInputFiles(edited);
  await waitFor("S.reg.word && !S.reg.wordBusy", 20000);
  eq(await S("S.reg.word.list.map(function (x) { return [x.echoNo, (x.changes || []).map(function (c) { return c.k + ':' + c.now; })]; })"), [["E-111126-001", ["doneBy:Dr Mehta / Dr Rao"]]], "the one change made in the re-saved file is found (and nothing else)");
  await shot("10-word-readback");
  await button("Review & save").click();
  await waitFor("S.step === 'review' && S.cur.word");
  await shot("11-word-review", { fullPage: false });
  await button("Save only").click();
  await waitFor("S.cur.saved && !S.cur.saving && !S.cur.word");
  eq(sim.table("Echo 2026").filter((r) => r["Echo No"] === "E-111126-001").map((r) => r["Study done by"] + "|" + r.Edits), ["Dr Mehta / Dr Rao|1"], "the registry follows the Word file");
  await page.locator(".bkbtn:visible").first().click();
  await waitFor("S.step === 'reports' && S.reg.list && !S.reg.busy");
  await page.locator("#dayDate").fill("2026-11-11");
  [download] = await Promise.all([page.waitForEvent("download"), button("Download the day’s Word file").click()]);
  eq(download.suggestedFilename(), "Echo reports 11-11-26 (1).docx", "the day's file downloads");

  section("settings");
  await button("Settings").click();
  await waitFor("S.step === 'settings' && S.shared.loaded && !!document.getElementById('schFrom')");
  await button("Test connection").click();
  await waitFor("/Connected/.test(document.getElementById('sheetTest').textContent)");
  await shot("12-settings");

  ok(!errors.length, "no script errors in the browser", errors);
  ok(!(await page.evaluate(() => { const c = document.getElementById("crashbox"); return c && c.style.display !== "none" ? c.textContent : ""; })), "no crash box");
  eq(blocked.filter((u) => !/favicon/.test(u)), [], "the app asked for nothing but its sheet and the PDF reader");
  await browser.close();
  console.log("\n" + passed + " passed, " + failed + " failed   (screenshots in test/out/shots)");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log("\nTEST CRASHED: " + (e && e.stack || e)); console.log(passed + " passed, " + (failed + 1) + " failed"); process.exit(1); });
