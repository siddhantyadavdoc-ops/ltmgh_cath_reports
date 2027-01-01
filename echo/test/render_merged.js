/* Renders of the combined CAG · PTCA · Echo app (release 13.81): the real index.html and echo.html
   from the repo branch, in headless Chromium, every request answered by Code.gs + Echo.gs running
   together in the simulator (routed by ?app=echo exactly as the web app will be). */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("/opt/npm-tools/node_modules/playwright");
const { makeSim } = require("./gas_sim.js");
const REPO = process.argv[2] || "/home/claude/ltmgh_cath_reports";
const A = path.join(__dirname, "assets");
const OUT = path.join(__dirname, "out", "renders13.81");
fs.mkdirSync(OUT, { recursive: true });
const jpg = (n) => fs.readFileSync(path.join(A, n));

const F = (name, date, extra) => Object.assign({ side: "front", form: "v2", name, age: "54", sex: "M", date, clinical: "DOE NYHA II",
  m: { la: "36", ao: "28", lvidd: "48", lvids: "31", lvef: "60", ivsd: "10", lvpwd: "9", rvid: "26" }, rwma: { ticks: ["No RWMA"] }, allNormal: true }, extra || {});
const B = (extra) => Object.assign({ side: "back", form: "v2", dd: { ticks: ["Grade I"] }, dop: { mv: { reg: "Trivial" }, tv: { pg: "28", reg: "Trivial" } },
  tapse: "21", pasp: "28", finalDx: ["Normal LV systolic function", "Grade I diastolic dysfunction", "No RWMA"], advice: ["Cardiology OPD follow up"], doneBy: "Dr Patil" }, extra || {});
const cases = {
  A: [F("RAMESH B. KUMAR", "09/12/26", { clinical: "RHD, MS — for assessment", m: { la: "52", ao: "28", lvidd: "46", lvids: "30", lvef: "55-60", ivsd: "10", lvpwd: "9" }, f2d: { mv: { note: "Thickened, doming AML, restricted PML" } }, unsure: ["m.la"] }),
      B({ wilkins: { t: "2", m: "2", sv: "3", c: "2", total: "9" }, dop: { mv: { pg: "18", mg: "10", area: "0.9", reg: "Mild" } }, pasp: "47", finalDx: ["RHD", "Severe MS (MVA 0.9 sq cm)", "Mild MR", "Moderate PAH"], doneBy: "?" })],
  B: [F("SUNITA DEVI", "09/12/26", { sex: "F", age: "38", ipdNo: "0045121" }), B({ finalDx: ["OS ASD with L→R shunt", "Moderate PAH"] })],
  C: [F("ANIL SHARMA", "09/12/26", { age: "61", m: { la: "40", ao: "30", lvidd: "54", lvids: "41", lvef: "35", ivsd: "13", lvpwd: "12" }, rwma: { ticks: ["Hypokinesia of A / AL / AS wall"] } }), B({ finalDx: ["Ischaemic and hypertensive heart disease", "Concentric LVH", "LVEF 35%"] })],
  D: [F("MEENA PATIL", "09/12/26", { sex: "F", age: "45" }), B()],
  E: [F("PRAKASH JADHAV", "08/12/26", { age: "67", m: { la: "38", ao: "29", lvidd: "50", lvids: "33", lvef: "50", ivsd: "12", lvpwd: "11" } }), B({ finalDx: ["Hypertensive heart disease", "Concentric LVH"] })],
  G: [F("GITA RAO", "08/12/26", { sex: "F", age: "29" }), B()],
  H: [F("HARI LONE", "08/12/26", { age: "50" }), B({ tapse: "15", finalDx: ["Evidence of right ventricular dysfunction"] })],
  I: [F("IMRAN SHAIKH", "07/12/26", { age: "41" }), B()],
};
const use = (inT, ans, th) => ({ promptTokenCount: inT, candidatesTokenCount: ans, thoughtsTokenCount: th });

(async function () {
  const sim = makeSim({ now: Date.parse("2026-12-09T09:00:00Z"), props: { GEMINI_KEY: "cath-key", ECHO_GEMINI_KEY: "echo-key", EDIT_KEY: "edit", ECHO_WINDOW: "always" } });
  sim.load(path.join(REPO, "apps-script", "Code.gs"));
  sim.load(path.join(REPO, "apps-script", "Echo.gs"));
  let k = 0;
  sim.gemini = (q) => {
    for (const w of Object.keys(cases)) {
      const fr = q.bytes.includes(jpg(w + "_front.jpg")), bk = q.bytes.includes(jpg(w + "_back.jpg"));
      if (fr || bk) { k++; const r = Object.assign({}, cases[w][fr ? 0 : 1]); r._usage = use(5090 + (k % 3) * 7, fr ? 640 + (k % 5) * 20 : 520 + (k % 4) * 25, 700 + (k % 7) * 90); return r; }
    }
    return { side: "other" };
  };
  const call = (action, payload) => JSON.parse(sim.sandbox.doPost({ parameter: { app: "echo" }, postData: { contents: JSON.stringify(Object.assign({ action, key: "edit" }, payload)) } }).getContent());
  sim.call("setupEchoScanner");
  try { sim.sandbox.setupBatchScanner(); } catch (e) { console.log("cath setup in the simulator:", e.message); }
  const html = fs.readFileSync(path.join(REPO, "site", "echo.html"), "utf8");
  const prompt = /const PROMPT_PAGE = `([\s\S]*?)`;/.exec(html)[1];
  call("echoPrompts", { prompts: { page: prompt }, appVersion: "13.81" });
  const drop = (n) => sim.makeFile(n, "image/jpeg", sim.toSigned(jpg(n)), sim.folder("Echo scans/Echo scan uploads"), { created: sim.clock.now - 5 * 60000 });
  ["I", "G", "H", "E"].forEach((w) => { drop(w + "_front.jpg"); drop(w + "_back.jpg"); });
  sim.call("echoTick"); sim.advance(5 * 60000); sim.call("echoTick"); sim.advance(60000);    // the night run: one half-price job, collected 5 min later
  // four checked and saved, with the residents' corrections (what the accuracy page counts)
  const H = ["Echo No", "Date", "Name", "Age", "Sex", "LA (mm)", "LVEF (%)", "PASP (mmHg)", "Study done by", "Final diagnosis"];
  const T = ["t", "t", "t", "n", "t", "n", "n", "n", "t", "t"];
  const saveCase = (c, vals, chg, think) => {
    const sc = {}; H.forEach((h) => { sc[h] = ""; });
    const acc = { fields: 9, wrong: chg.filter((x) => x.from).length, missed: chg.filter((x) => !x.from).length, changes: chg, scanned: sc, readBy: Object.assign({}, c.readBy, think ? { think } : {}), app: "13.81" };
    call("regSave", { caseId: c.caseId, headers: H, types: T, values: vals, by: "Dr Priya", dateIso: "2026-12-0" + vals[1].slice(1, 2), acc });
  };
  let L = call("echoList", {}).cases;
  const byName = (n) => L.filter((c) => c.name === n)[0];
  saveCase(byName("IMRAN SHAIKH"), ["", "07/12/26", "IMRAN SHAIKH", "41", "M", "36", "60", "28", "Dr Patil", "Normal LV systolic function"], [], "");
  saveCase(byName("GITA RAO"), ["", "08/12/26", "GITA RAO", "29", "F", "36", "60", "28", "Dr Patil", "Normal LV systolic function"], [{ k: "pasp", h: "PASP (mmHg)", from: "23", to: "28" }], "");
  saveCase(byName("HARI LONE"), ["", "08/12/26", "HARI LONE", "50", "M", "36", "55", "28", "Dr Rao", "Evidence of right ventricular dysfunction"], [{ k: "lvef", h: "LVEF (%)", from: "60", to: "55" }, { k: "doneBy", h: "Study done by", from: "", to: "Dr Rao" }], "");
  saveCase(byName("PRAKASH JADHAV"), ["", "08/12/26", "PRAKASH JADHAV", "67", "M", "38", "50", "28", "Dr Patil", "Hypertensive heart disease\nConcentric LVH"], [{ k: "la", h: "LA (mm)", from: "33", to: "38" }], "");
  ["A", "B", "C", "D"].forEach((w) => { drop(w + "_front.jpg"); drop(w + "_back.jpg"); call("echoRunNow", {}); sim.advance(60000); });
  ["J"].forEach((w) => { drop(w + "_front.jpg"); drop(w + "_back.jpg"); }); sim.advance(4 * 60000); sim.call("echoTick");   // tonight's last upload, now in the queue

  delete sim.props.ECHO_WINDOW;        // from here on: the CAG · PTCA scanner's hours, as deployed
  const URL = "https://script.google.com/macros/s/LTMGH/exec";
  const SITE = "https://ltmgh-cath.netlify.app/";
  const browser = await chromium.launch();
  const shots = [];
  async function ctx(view, mobile) {
    const c = await browser.newContext({ viewport: view, deviceScaleFactor: mobile ? 2 : 1, isMobile: !!mobile, hasTouch: !!mobile });
    await c.addInitScript((cfg) => { localStorage.setItem("cag2.config.gemini.v2", JSON.stringify(cfg)); }, { sheetUrl: URL, editKey: "edit", userName: "Dr Priya", sheetWebUrl: "https://docs.google.com/spreadsheets/d/x" });
    await c.route("**/*", async (route) => {
      const req = route.request(), u = req.url();
      if (u.startsWith(SITE)) { const f = /echo\.html/.test(u) ? "echo.html" : "index.html"; return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: fs.readFileSync(path.join(REPO, "site", f)) }); }
      if (u.startsWith(URL)) {
        const echo = /[?&]app=echo/.test(u);
        let out;
        try { out = sim.sandbox.doPost({ parameter: echo ? { app: "echo" } : {}, postData: { contents: req.postData() || "{}" } }).getContent(); }
        catch (e) { out = JSON.stringify({ ok: false, error: String(e.message || e) }); }
        return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: out });
      }
      if (/^(blob|data):/.test(u)) return route.continue();
      return route.abort();
    });
    return c;
  }
  const errs = [];
  async function snap(page, name, o) { await page.waitForTimeout(400); const f = path.join(OUT, name + ".png"); await page.screenshot(Object.assign({ path: f, fullPage: false }, o || {})); shots.push(f); }

  // PC
  let c = await ctx({ width: 1440, height: 900 });
  let page = await c.newPage();
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(SITE + "index.html");
  await page.waitForTimeout(2500);
  await snap(page, "01-pc-cag-ptca-inbox-with-echo-tab");
  await page.locator("#appnav a.navi", { hasText: "Echo scans" }).click();
  await page.waitForFunction(() => typeof S !== "undefined" && S.home && S.home.cases && !S.home.busy, null, { timeout: 15000 });
  await snap(page, "02-pc-echo-scans");
  await page.evaluate(() => { S.home.tab = "wait"; render(); });
  await snap(page, "02b-pc-echo-being-read-queue");
  await page.evaluate(() => { S.home.tab = "check"; go("settings"); });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { const el = Array.from(document.querySelectorAll("p.hint b")).filter((b) => /half-price queue/.test(b.textContent))[0]; if (el) el.scrollIntoView({ block: "center" }); });
  await snap(page, "02c-pc-echo-settings-queue");
  await page.evaluate(() => openCase(S.home.cases.filter((c) => c.status === "scanned")[0].caseId));
  await page.waitForFunction(() => S.step === "review" && S.cur && S.cur.imgs.front.state !== "loading", null, { timeout: 15000 });
  await snap(page, "03-pc-echo-review");
  await page.evaluate(() => { S.cur = null; S.step = "home"; render(); });
  await page.locator("#appnav button.navi", { hasText: "Echo costs" }).click();
  await page.waitForFunction(() => S.books.costs.rows && !S.books.costs.busy, null, { timeout: 15000 });
  await snap(page, "04-pc-echo-costs", { fullPage: true });
  await page.locator("#appnav button.navi", { hasText: "Echo scan accuracy" }).click();
  await page.waitForFunction(() => S.books.acc.rows && !S.books.acc.busy, null, { timeout: 15000 });
  await snap(page, "05-pc-echo-accuracy", { fullPage: true });
  await page.locator("#appnav button.navi", { hasText: "Echo training data" }).click();
  await page.waitForFunction(() => S.books.train.rows && !S.books.train.busy, null, { timeout: 15000 });
  await snap(page, "06-pc-echo-training");
  await page.locator("#appnav button.navi", { hasText: "Echo reports" }).click();
  await page.waitForFunction(() => S.reg.list && !S.reg.busy, null, { timeout: 15000 });
  await snap(page, "07-pc-echo-reports");
  await c.close();

  // phone
  c = await ctx({ width: 390, height: 844 }, true);
  page = await c.newPage();
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(SITE + "index.html");
  await page.waitForTimeout(2500);
  await snap(page, "08-phone-cag-ptca-inbox");
  await page.locator("#appnav button.navph", { hasText: "More" }).click();
  await page.locator("#appnav .navmore a", { hasText: "Echo" }).click();
  await page.waitForFunction(() => typeof S !== "undefined" && S.home && S.home.cases && !S.home.busy, null, { timeout: 15000 });
  await snap(page, "09-phone-echo-scans");
  await page.locator("#appnav button.navph", { hasText: "More" }).click();
  await snap(page, "10-phone-echo-more-menu");
  await page.locator("#subnav button", { hasText: "Echo costs" }).click();
  await page.waitForFunction(() => S.books.costs.rows && !S.books.costs.busy, null, { timeout: 15000 });
  await snap(page, "11-phone-echo-costs");
  await c.close();
  await browser.close();
  console.log(shots.join("\n"));
  console.log("page errors:", errs.length ? errs : "none");
  console.log("costs rows", sim.table("Echo costs").length, "accuracy rows", sim.table("Echo accuracy").length, "training rows", sim.table("Echo training").length);
})().catch((e) => { console.log("RENDER FAILED: " + (e && e.stack || e)); process.exit(1); });
