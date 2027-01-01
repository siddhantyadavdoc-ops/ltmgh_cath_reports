/* The row "This patient" on the report, billing, ECG and film screens (14.21), in the real pages, against the real sheet scripts
   on made-up patients:   NODE_PATH=$(npm root -g) node nav/test/test_patient_page.js [folder for screenshots] */
"use strict";
const path = require("path"), fs = require("fs"), http = require("http"), { chromium } = require("playwright");
let pass = 0, fail = 0; const ok = (c, w, x) => { if (c) pass++; else { fail++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 600) : "")); } };
const SITE = path.join(__dirname, "../../site"), SHOTS = process.argv[2], W = require("./world.js")();
W.allow(); W.study(1, "9101/2026", "ASHA TESTCASE F/58^^^^", "20261201"); W.study(2, "9150/AP-501/2026", "ASHA TESTCASE F/58^^^^", "20261205"); W.study(3, "9102/2026", "TOTALLY DIFFERENT M/30", "20261202"); W.study(4, "9160/2026", "NEWMAN UNSAVED M/50", "20261218");
const e1 = W.ecg("ASHA TESTCASE", "2026-12-01 05:24:10").sha, e2 = W.ecg("NEWMAN UNSAVED", "2026-12-18 06:00:00").sha, e3 = W.ecg("QWERTY UNKNOWN", "2026-12-18 07:00:00").sha;
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(SITE, path.basename(q.url.split("?")[0]) || "index.html"); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader("Content-Type", /js$/.test(f) ? "application/javascript" : "text/html; charset=utf-8"); r.end(fs.readFileSync(f)); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const base = "http://127.0.0.1:" + srv.address().port + "/";
  const browser = await chromium.launch({ executablePath: ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(fs.existsSync) });
  const inbox = { caseId: "20261218-0001_N", type: "CAG", status: "scanned", name: "NEWMAN UNSAVED", cagNo: "9160/2026", fileIds: [] };
  const req1 = { id: "B1", item: "", kind: "guide", brand: "TEST GUIDE", size: "6F", qty: 1, vendor: "TEST VENDOR", patient: "ASHA TESTCASE", ptcaNo: "9150AP501", caseDate: "2026-12-05", status: "to send", created: "2026-12-19 10:00" };
  const bill = { canTech: true, canBill: true, requests: [req1], vendors: [], log: [], checks: [], caseDevices: [], learned: [], removedCases: [] };
  const mock = (j) => ({ batchList: { cases: [inbox] }, batchStatus: { scheduled: true, keySet: true }, batchGet: { found: true, caseId: inbox.caseId, type: "CAG", status: "scanned", name: inbox.name, results: { p1: { name: "NEWMAN UNSAVED", cagNo: "9160/2026", age: "50", sex: "M", date: "18/12/2026" } }, files: [] },
    fetchCase: { found: true, ptype: j.type, fields: [], lesions: [], caseJson: JSON.stringify(j.type === "PTCA" ? { name: "ASHA TESTCASE", cagNo: "9101/2026", ptcaNo: "9150AP501", age: "58", sex: "F", date: "05/12/2026" } : { name: "ASHA TESTCASE", cagNo: "9101/2026", age: "58", sex: "F", date: "01/12/2026" }) },
    techStatus: { canTech: true, techSet: true, stents: {} }, invGet: { items: [], moves: [] }, stentList: { stents: [] }, billGet: bill, billList: bill })[j.action];
  let broken = 0, old = false, slow = 0;
  const open = async (vp, cfg, scheme) => { const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme || "light", isMobile: vp.width < 700, hasTouch: vp.width < 700 }); ctx.errs = [];
    ctx.on("page", (p) => p.on("pageerror", (e) => ctx.errs.push(e.stack || e.message)));
    await ctx.route((u) => u.hostname !== "127.0.0.1", async (r) => { const u = new URL(r.request().url()); if (slow && u.searchParams.get("app") === "patient") await new Promise((d) => setTimeout(d, slow)); if (u.hostname !== "script.google.com") return r.abort(); const text = r.request().postData() || "{}"; let j = {}; try { j = JSON.parse(text); } catch (e) {}
      const app = u.searchParams.get("app"); let body;
      if (app === "patient" && broken > 0) { broken--; body = { ok: false, error: "Service invoked too many times" }; } else if (app === "patient" && old) body = { ok: false, error: "unknown action" };
      else if (!app && mock(j)) body = Object.assign({ ok: true, canEdit: true, v: 21 }, mock(j)); else body = W.G.doPost({ parameter: Object.fromEntries(u.searchParams), postData: { contents: text } }).getContent();
      r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: typeof body === "string" ? body : JSON.stringify(body) }); });
    await ctx.addInitScript((c) => { if (location.hostname === "127.0.0.1" && !localStorage.getItem("cag2.config.gemini.v2")) localStorage.setItem("cag2.config.gemini.v2", JSON.stringify(c)); }, Object.assign({ cfgVer: 3, sheetUrl: "https://script.google.com/macros/s/TEST/exec", editKey: "edit", techKey: "t", billKey: "t", userName: "Dr Asha Test" }, cfg));
    const p = await ctx.newPage(); p.on("dialog", (d) => d.accept().catch(() => {})); return p; };
  const row = async (p, id) => { await p.waitForFunction((i) => { const e = document.getElementById(i); return e && !/Looking up/.test(e.textContent); }, id, { timeout: 8000 }).catch(() => {}); return p.evaluate((i) => { const e = document.getElementById(i); return !e ? null : { hidden: e.hidden, n: document.querySelectorAll(".ptlinks").length, t: [...e.children].slice(1).map((x) => (x.matches("em") ? "[" + x.textContent + "]" : x.textContent)), h: [...e.querySelectorAll("a")].map((a) => a.getAttribute("href")), blank: [...e.querySelectorAll("a")].every((a) => a.target === "_blank"), wide: document.documentElement.scrollWidth > innerWidth }; }, id); };
  const is = (r, want, w) => ok(r && !r.hidden && r.n === 1 && !r.wide && r.t.join(" | ") === want, w, r);
  for (const vp of [{ n: "phone", width: 390, height: 844 }, { n: "computer", width: 1366, height: 820 }].filter((v) => !process.env.ONLY || process.env.ONLY === v.n)) {
    console.log(vp.n); const size = { width: vp.width, height: vp.height };
    const p = await open(size), ctx = p.context(), shot = async (n, q) => { if (SHOTS) { await (q || p).waitForTimeout(250); await (q || p).screenshot({ path: path.join(SHOTS, vp.n + "-pt-" + n + ".png") }); } };
    // the CAG report, opened by a link
    await p.goto(base + "index.html#case=" + encodeURIComponent("CAG|9101/2026|CAG 2026!2")); let r = await row(p, "ptCase");
    is(r, "[CAG report 9101/2026] | PTCA report 9150AP501 | ECG | Cath video 01/12/2026 | Cath video 05/12/2026 | Billing | Utilization sheet", "the CAG report: everything of the patient"); ok(r && r.blank, "links from a report open beside it", r); await shot("report");
    ok(await p.evaluate(() => !/#/.test(location.hash) && S.step === "review" && S.D.name === "ASHA TESTCASE"), "the link opened the right report");
    let t; const click = async (from, text) => { const [n] = await Promise.all([ctx.waitForEvent("page"), from.click(`.ptlinks a:has-text("${text}")`)]); n.on("dialog", (d) => d.accept().catch(() => {})); await n.waitForLoadState(); return n; };
    // its film in a new tab, on to the ECG, back, and closed: the report is as it was
    await p.evaluate(() => { S.D.name = "ASHA TESTCASE"; S.D.age = "59"; rvS().touched = true; });
    t = await click(p, "Cath video 05/12/2026"); r = await row(t, "ptFilm"); is(r, "CAG report 9101/2026 | PTCA report 9150AP501 | ECG | Cath video 01/12/2026 | [Cath video 05/12/2026] | Billing | Utilization sheet", "the film: the reports and the ECG"); ok(r && r.h.length === 6 && !r.blank, "links between films and ECGs stay in the tab"); await shot("film", t);
    await t.click('.ptlinks a:has-text("ECG")'); await t.waitForURL(/ecg\.html/); r = await row(t, "ptEcg"); is(r, "CAG report 9101/2026 | PTCA report 9150AP501 | [ECG] | Cath video 01/12/2026 | Cath video 05/12/2026 | Billing | Utilization sheet", "the ECG: the reports and the films"); await t.waitForTimeout(400); await shot("ecg", t);
    await t.click("#pgBack:visible,.navback:visible"); await t.waitForURL(/films\.html/); ok(true, "Back from the ECG to the film");
    await t.waitForTimeout(400); await t.click("#pgBack:visible,.navback:visible").catch(() => {}); await p.waitForTimeout(700); ok(t.isClosed(), "Back closes the tab the film opened in", t.isClosed() || t.url()); ok(await p.evaluate(() => S.D.age === "59" && S.step === "review"), "the report beside it is untouched, unsaved change and all");
    // from the ECG page to the PTCA report and to its bill
    const q = await ctx.newPage(); q.on("dialog", (d) => d.accept().catch(() => {})); await q.goto(base + "ecg.html?ecgs=" + e1); await row(q, "ptEcg"); await q.click('.ptlinks a:has-text("PTCA report")'); await q.waitForURL(/index\.html/); r = await row(q, "ptCase");
    is(r, "CAG report 9101/2026 | [PTCA report 9150AP501] | ECG | Cath video 01/12/2026 | Cath video 05/12/2026 | Billing | Utilization sheet", "from the ECG to the PTCA report"); await shot("ptca", q);
    await q.locator(".bkbtn:visible").first().click(); await q.waitForTimeout(700); ok(/ecg\.html/.test(q.url()) || await q.evaluate(() => S.step === "registry"), "Back from it", q.url());
    await q.goto(base + "films.html?film=" + W.id(2)); await row(q, "ptFilm"); await q.click('.ptlinks a:has-text("Billing")'); await q.waitForURL(/index\.html/); r = await row(q, "ptBill");
    is(r, "CAG report 9101/2026 | PTCA report 9150AP501 | ECG | Cath video 01/12/2026 | Cath video 05/12/2026 | Utilization sheet", "from the film to the bill, with the same links"); await shot("billing", q);
    // a bill not in the list says so
    await q.goto(base + "index.html"); await q.goto(base + "index.html#bill=9999AP999"); await q.reload(); await q.waitForTimeout(900); ok(/not on the billing list/.test(await q.textContent("body")), "a patient not on the billing list is said");
    // the inbox: a case not saved yet
    await q.evaluate((id) => openBatchCase(id), inbox.caseId); r = await row(q, "ptCase"); is(r, "ECG | Cath video", "checking a case not saved yet: its ECG and film"); await shot("checking", q);
    // a random audit is blind: no reports
    await q.evaluate((id) => { S.audit = { caseId: id }; render(); }, inbox.caseId); r = await row(q, "ptCase"); ok(!r || !/report|Diagram|Utilization/.test(r.t.join()), "an audit shows no report", r); await q.evaluate(() => { S.audit = null; });
    // an ECG of nobody yet
    await q.goto(base + "ecg.html?ecgs=" + e3); await q.waitForTimeout(900); r = await q.evaluate(() => { const e = document.getElementById("ptEcg"); return e ? e.hidden : true; }); ok(r === true, "an ECG not matched yet has no row");
    // a film waiting to be checked
    await q.goto(base + "films.html?film=" + W.id(3)); await q.waitForTimeout(900); ok(await q.evaluate(() => !document.querySelector(".ptlinks")), "nor has a film waiting to be checked");
    ok(!ctx.errs.length, "no script errors", ctx.errs); await ctx.close();
  }
  if (process.env.ONLY && process.env.ONLY !== "keys") { await browser.close(); srv.close(); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0); }
  console.log("keys and failures"); const L = { width: 1366, height: 820 };
  let p = await open(L, { editKey: "" }); await p.goto(base + "index.html"); await p.evaluate(() => { S.D = Object.assign(BLANK(), { name: "ASHA TESTCASE", cagNo: "9101/2026" }); S.step = "review"; render(); }); ok(await p.evaluate(() => !document.querySelector(".ptlinks")), "no edit key: no row");
  p = await open(L, { techKey: "" }); await p.goto(base + "index.html#case=CAG|9101/2026|x"); let r = await row(p, "ptCase"); ok(r && !r.t.includes("Billing"), "no technicians' key: no Billing link", r);
  broken = 3; p = await open(L); await p.goto(base + "index.html#case=CAG|9101/2026|x"); r = await row(p, "ptCase"); ok(r && r.t.join() === "ECG and cath video could not be looked up.,Try again", "a failed lookup says so", r); broken = 0; await p.click(".ptlinks button"); await p.waitForTimeout(500); r = await row(p, "ptCase"); ok(r && r.t.length === 7, "Try again works", r);
  // 14.24: asked ahead with the list, so the row is there when the report opens, however slow the sheet is
  p = await open(L); await p.goto(base + "index.html"); await p.waitForTimeout(2200); slow = 2500;
  r = await p.evaluate(async (id) => { await openBatchCase(id); return document.getElementById("ptCase").textContent; }, inbox.caseId); ok(/ECG/.test(r) && /Cath video/.test(r) && !/Looking/.test(r), "a case from the inbox opens with its links, without a wait", r);
  await p.evaluate(() => { S.batchCase = null; openRegistry(); }); await p.waitForTimeout(1500 + 2600); await p.evaluate(() => editSharedCase("CAG 2026!2")); await p.waitForTimeout(250); r = await p.evaluate(() => document.getElementById("ptCase").textContent); ok(/PTCA report 9150AP501/.test(r) && /ECG/.test(r), "so does one from the registry", r); slow = 0;
  old = true; p = await open(L); await p.goto(base + "index.html#case=CAG|9101/2026|x"); await p.waitForTimeout(1500); ok(await p.evaluate(() => S.step === "review" && (!document.getElementById("ptCase") || document.getElementById("ptCase").hidden)), "an older sheet script: the row stays away"); old = false;
  p = await open({ width: 390, height: 844 }, {}, "dark"); await p.addInitScript(() => localStorage.setItem("cag2.theme", "dark")); await p.goto(base + "index.html#case=CAG|9101/2026|x"); await row(p, "ptCase"); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, "dark-pt-report.png") });
  await browser.close(); srv.close(); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("STOPPED", e.message.slice(0, 800)); process.exit(1); });
