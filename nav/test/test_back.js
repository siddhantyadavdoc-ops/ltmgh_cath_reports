/* Back on every screen (14.21), in the real pages on made-up cases:
     NODE_PATH=$(npm root -g) node nav/test/test_back.js [folder for screenshots]
   Nothing reaches the sheet or Gemini. */
"use strict";
const path = require("path"), fs = require("fs"), http = require("http");
const { chromium } = require("playwright");
let pass = 0, fail = 0;
const ok = (c, w, x) => { if (c) pass++; else { fail++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 400) : "")); } };
const SITE = path.join(__dirname, "../../site"), SHOTS = process.argv[2];

(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(SITE, path.basename(q.url.split("?")[0]) || "index.html"); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader("Content-Type", /js$/.test(f) ? "application/javascript" : "text/html; charset=utf-8"); r.end(fs.readFileSync(f)); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + srv.address().port + "/";
  const browser = await chromium.launch({ executablePath: ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(fs.existsSync) });
  const p1 = { name: "ASHA TESTCASE", cagNo: "9001/2030", age: "58", sex: "F" };
  const cases = ["A", "B"].map((x, i) => ({ caseId: "20300201-000" + i + "_" + x, type: "CAG", status: "scanned", name: "TEST " + x, cagNo: "900" + i + "/2030", fileIds: [] }));
  const answers = (j) => ({
    batchList: { cases }, batchStatus: { scheduled: true, keySet: true }, batchGet: { found: true, caseId: j.caseId, type: "CAG", status: "scanned", name: "TEST", results: { p1 }, files: [] },
    list: { cases: [{ id: "2030-CAG-1", type: "CAG", ptype: "CAG", cagNo: "9009/2030", name: "RAVI TESTCASE" }] },
    techStatus: { canTech: true, techSet: true, stents: {} }, invGet: { items: [] }, stentList: { stents: [] },
    billGet: { canBill: true, requests: [], vendors: [], log: [], checks: [] }, billList: { canBill: true, requests: [], vendors: [], log: [], checks: [] },
  })[j.action] || {};
  for (const vp of [{ n: "phone", width: 390, height: 844 }, { n: "computer", width: 1366, height: 820 }].filter((v) => !process.env.ONLY || process.env.ONLY === v.n)) {
    console.log(vp.n);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.n === "phone", isMobile: vp.n === "phone" });
    await ctx.route((u) => u.hostname !== "127.0.0.1", async (r) => {
      if (!/script\.google\.com/.test(r.request().url())) return r.abort();
      let j = {}; try { j = JSON.parse(r.request().postData() || "{}"); } catch (e) {}
      r.fulfill({ contentType: "application/json", body: JSON.stringify(Object.assign({ ok: true, canEdit: true, v: 20 }, answers(j))) });
    });
    await ctx.addInitScript(() => { if (!localStorage.getItem("cag2.config.gemini.v2")) localStorage.setItem("cag2.config.gemini.v2", JSON.stringify({ cfgVer: 3, sheetUrl: "https://script.google.com/macros/s/TEST/exec", editKey: "t", techKey: "t", billKey: "t", userName: "Dr Asha Test" })); });
    const page = await ctx.newPage(); const errs = []; let say = true, asked = 0;
    page.on("pageerror", (e) => errs.push(e.message)); page.on("dialog", (d) => { asked++; (say ? d.accept() : d.dismiss()).catch(() => {}); });
    const settle = () => page.waitForTimeout(350);
    const at = async (want, w) => { await settle(); const k = await page.evaluate(() => BK.w && BK.w.k); ok(k === want, w, { got: k, want }); };
    const go = async (js) => { await page.evaluate("(async()=>{" + js + "})()"); await settle(); };
    const vis = () => page.locator(".bkbtn:visible");
    const back = async () => { const n = await vis().count(); ok(n === 1, "one Back button shows", n); if (n) await vis().first().click(); await settle(); };
    const shot = async (n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, vp.n + "-" + n + ".png") }); };

    await page.goto(base + "index.html"); await page.waitForTimeout(700);
    await at("batch", "opens on the inbox"); ok(await vis().count() === 0, "no Back on the first page: nothing is before it");
    // every page, then all the way back
    const tour = [["registry", "navGo('registry')"], ["ot", "navGo('ot')"], ["capture", "navGo('capture')"], ["costs", "navGo('costs')"], ["accuracy", "navGo('accuracy')"], ["settings", "navGo('settings')"], ["logs", "S.step='logs';render()"]];
    for (const [k, js] of tour) { await go(js); await at(k, "opens " + k); ok(await vis().count() === 1, "Back shows on " + k); }
    await shot("logs");
    for (const k of ["settings", "accuracy", "costs", "capture", "ot", "registry", "batch"]) { await back(); await at(k, "Back to " + k); ok(await page.evaluate(() => S.step) === k, "the page shown is " + k); }
    ok(await vis().count() === 0, "Back is gone at the start again");
    // forward
    await page.goForward(); await at("registry", "the browser's forward works too"); await back();
    // stents & billing: tabs and views
    await go("navGo('tech')"); await go("techTab('inv')"); await at("tech:inv", "inventory"); await go("techTab('billing')"); await go("billView('await')"); await at("tech:billing:await", "awaiting bill"); await shot("billing");
    await back(); await at("tech:billing:case:", "Back to the billing view before"); await back(); await at("tech:inv", "Back to the tab before"); await back(); await back(); await at("batch", "Back out of billing");
    await go("navGo('tech');billView('check')"); await go("billSt().chk=chkNewK('');billRender()"); await at("tech:billing:check:bill", "a bill to check opens"); await go("billSt().chk=null;billRender()"); await at("tech:billing:check", "closing it steps back"); await back(); await at("tech:billing:case:", "and Back does not reopen it");
    await go("navGo('batch')");
    // a case: Back, its draft, the next case
    const A = "case:" + cases[0].caseId, B = "case:" + cases[1].caseId;
    let i0 = await page.evaluate(() => BK.i);
    await go("await openBatchCase('" + cases[0].caseId + "')"); await at(A, "a case opens"); await shot("case");
    await go("S.D.name='CHANGED NAME';batchTouch();render()"); await back(); await at("batch", "Back from the case to the inbox"); ok(await page.evaluate((id) => /CHANGED NAME/.test((batchDraftOf(id) || {}).data || ""), cases[0].caseId), "the changes are kept as a draft");
    await page.goForward(); await at(A, "forward opens it again"); ok(await page.evaluate(() => S.D.name) === "CHANGED NAME", "with the changes");
    await go("batchGoNext('" + cases[0].caseId + "')"); await at(B, "the next case"); await back(); await at(A, "Back to the case before"); ok(await page.evaluate(() => S.D.name) === "CHANGED NAME", "its changes are still there", await page.evaluate(() => S.D.name));
    await go("batchStash();S.batchCase=null;openBatch()"); await at("batch", "Back to inbox scans button"); ok(await page.evaluate(() => BK.i) === i0, "it steps back instead of piling up", await page.evaluate((i) => [BK.i, i], i0));
    // a photo over the page: the phone's Back closes only the photo
    await go("await openBatchCase('" + cases[0].caseId + "')"); await go("techPhoto('x','t')"); await page.goBack(); await at(A, "Back closes the photo, the case stays"); ok(!(await page.evaluate(() => !!TV.el)), "photo closed");
    await go("techPhoto('x','t')"); await go("techPhotoClose()"); await at(A, "the photo's Close too");
    await go("rvBig(true)"); await page.goBack(); await at(A, "Back closes the full-screen sheet"); ok(!(await page.evaluate(() => S.rv.big)), "full screen closed");
    await back(); await at("batch", "then Back leaves the case");
    // a saved case with unsaved changes asks first
    await go("navGo('registry')"); await go("beginEdit('CAG',{caseJson:JSON.stringify(Object.assign(BLANK(),{name:'RAVI TESTCASE',cagNo:'9009/2030'}))},'shared',{type:'CAG',cagNo:'9009/2030',ptcaNo:'',name:'RAVI TESTCASE',id:'2030-CAG-1'})");
    const E = await page.evaluate(() => BK.w.k); ok(/^edit:/.test(E), "a saved case opens", E);
    await go("S.D.name='X';rvS().touched=true"); say = false; asked = 0; await back(); await at(E, "Cancel stays in the case"); ok(asked === 1 && await page.evaluate(() => S.step === "review" && S.D.name === "X"), "asked once, change still there", asked);
    say = true; await back(); await at("registry", "OK leaves it");
    // another page of the app, and home again
    await page.evaluate(() => { location.href = "echo.html"; }); await page.waitForTimeout(700); await at("home", "echo opens"); ok(await vis().count() === 1, "Back shows on echo's first page"); await shot("echo");
    for (const f of ["openReports()", "go('settings')", "go('log')", "openUpload()"]) { await go(f); ok(await vis().count() === 1, "Back shows after " + f); }
    for (const k of ["log", "settings", "reports", "home"]) { await back(); await at(k, "echo: Back to " + k); }
    await back(); await page.waitForTimeout(600); ok(/index\.html/.test(page.url()), "Back from echo to the scanner", page.url()); await at("registry", "on the page it was left from");
    for (const f of ["ecg.html", "films.html"]) { await page.evaluate((u) => { location.href = u; }, f); await page.waitForTimeout(700); await shot(f.slice(0, 4)); await page.click("#pgBack:visible,.navback:visible"); await page.waitForTimeout(700); await at("registry", "Back from " + f); }
    // opened in its own tab
    const [tab] = await Promise.all([ctx.waitForEvent("page"), page.evaluate(() => { const a = document.createElement("a"); a.href = "films.html"; a.target = "_blank"; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove(); })]);
    await tab.waitForLoadState(); await tab.click("#pgBack:visible,.navback:visible").catch(() => {}); await page.waitForTimeout(700); ok(tab.isClosed() || /index\.html/.test(tab.url()), "Back in its own tab closes it", tab.isClosed() || tab.url());
    // reload keeps the way back
    await page.reload(); await page.waitForTimeout(700); ok(errs.length === 0, "no script errors", errs);
    // a page opened by a link, with nothing before it
    const p2 = await ctx.newPage(); await p2.goto(base + "index.html#view=ot"); await p2.waitForTimeout(700); ok(await p2.locator(".bkbtn:visible").count() === 1, "Back on a page opened by a link"); await p2.locator(".bkbtn:visible").click(); await p2.waitForTimeout(300); ok(await p2.evaluate(() => S.step) === "batch", "it goes to the first page");
    await ctx.close();
  }
  await browser.close(); srv.close();
  console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
