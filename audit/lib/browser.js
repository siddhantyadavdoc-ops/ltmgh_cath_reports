/* Opens the app in Chrome against a fake sheet (fixtures/sheet.json), on a phone and a PC
   screen, visits every page, measures it and presses every button it can see.
   Nothing reaches Google: the sheet, Gemini and the CDNs are all intercepted. */
"use strict";
const fs = require("fs");
const path = require("path");

function loadPlaywright() {
  const tries = ["playwright", "/opt/node22/lib/node_modules/playwright", "/opt/node-tools/node_modules/playwright"];
  for (const t of tries) { try { return require(t); } catch (e) {} }
  throw new Error("Playwright is not installed (npm i -D playwright)");
}
function chromePath() {
  const c = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  return c.find(function (p) { return fs.existsSync(p); });
}

const PAGES = [
  { id: "batch", label: "Inbox scans", go: "navGo('batch')" },
  { id: "review", label: "Checking a scanned case", go: "__openFirstCase" },
  { id: "capture", label: "Scan on this phone", go: "navGo('capture')" },
  { id: "registry", label: "View cases", go: "navGo('registry')" },
  { id: "ot", label: "OT list", go: "navGo('ot')" },
  { id: "tech", label: "Stents & billing", go: "navGo('tech')" },
  { id: "costs", label: "Gemini costs", go: "navGo('costs')" },
  { id: "accuracy", label: "Scan accuracy", go: "navGo('accuracy')" },
  { id: "settings", label: "Settings", go: "navGo('settings')" }
];

/* runs inside the page: what a person sees on the screen right now */
function measureInPage(vpW) {
  const vis = function (el) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
  };
  const ctrls = Array.from(document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [onclick]")).filter(vis);
  const small = ctrls.filter(function (el) {
    const r = el.getBoundingClientRect();
    if (el.matches("input[type=checkbox], input[type=radio]")) {
      const lab = el.closest("label");
      if (lab) { const q = lab.getBoundingClientRect(); return q.height < 24; }
    }
    return r.height < 24 || r.width < 24;
  });
  const buttons = ctrls.filter(function (el) { return el.matches("button, [onclick], a.b"); });
  const texts = [];
  const sizes = new Map(), colors = new Set();
  let tiny = 0, words = 0, firstScreenWords = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const t = n.textContent.trim();
    if (!t) continue;
    const el = n.parentElement;
    if (!el || !vis(el)) continue;
    const cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize);
    sizes.set(fs, (sizes.get(fs) || 0) + t.length);
    colors.add(cs.color);
    if (fs < 12) tiny += t.length;
    words += t.split(/\s+/).length;
    const rr = el.getBoundingClientRect();
    if (rr.top < innerHeight && rr.bottom > 0) firstScreenWords += t.split(/\s+/).length;
  }
  const chars = Array.from(sizes.values()).reduce(function (a, b) { return a + b; }, 0) || 1;
  const crash = document.getElementById("crashbox");
  return {
    nodes: document.querySelectorAll("*").length,
    controls: ctrls.length,
    buttons: buttons.length,
    smallTargets: small.length,
    smallTargetExamples: small.slice(0, 5).map(function (el) { return (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30); }),
    words,
    firstScreenWords,
    tinyTextShare: tiny / chars,
    fontSizes: sizes.size,
    textColors: colors.size,
    overflowX: document.documentElement.scrollWidth > vpW + 2,
    pageHeight: document.documentElement.scrollHeight,
    crashText: crash && crash.style.display !== "none" ? crash.textContent.slice(0, 200) : ""
  };
}

/* a cold open on a mid-range phone over mobile data: the page served gzipped (as Netlify does),
   network at Lighthouse's "slow 4G" (1.6 Mbit/s, 150 ms) and the CPU slowed 4x */
async function coldOpen(chromium, root) {
  const http = require("http"), zlib = require("zlib");
  const srv = http.createServer(function (req, res) {
    const f = path.join(root, "site", decodeURIComponent(req.url.split("?")[0]).replace(/^\/$/, "/index.html"));
    if (!f.startsWith(path.join(root, "site")) || !fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
    const body = zlib.gzipSync(fs.readFileSync(f));
    res.writeHead(200, { "Content-Type": /\.html$/.test(f) ? "text/html; charset=utf-8" : "application/javascript", "Content-Encoding": "gzip", "Cache-Control": "no-store" });
    res.end(body);
  });
  await new Promise(function (r) { srv.listen(0, "127.0.0.1", r); });
  const port = srv.address().port;
  const browser = await chromium.launch({ executablePath: chromePath() });
  const out = [];
  for (let i = 0; i < 3; i++) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await ctx.route("https://script.google.com/**", function (r) { r.fulfill({ status: 200, body: JSON.stringify({ ok: true }) }); });
    await ctx.route(/googleapis|cdnjs|jsdelivr|unpkg/, function (r) { r.abort(); });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto("http://127.0.0.1:" + port + "/index.html", { waitUntil: "load" });
    await page.waitForFunction(function () { return document.querySelector("#app") && document.querySelector("#app").children.length > 0; });
    const m = await page.evaluate(function () {
      const n = performance.getEntriesByType("navigation")[0], fcp = performance.getEntriesByName("first-contentful-paint")[0];
      return { transferKB: Math.round(n.transferSize / 1024), domContentLoadedMs: Math.round(n.domContentLoadedEventEnd), loadMs: Math.round(n.loadEventEnd), fcpMs: fcp ? Math.round(fcp.startTime) : null };
    });
    out.push(m);
    await ctx.close();
  }
  await browser.close();
  srv.close();
  out.sort(function (a, b) { return a.loadMs - b.loadMs; });
  return out[1];
}

async function run(opts) {
  const { chromium } = loadPlaywright();
  // without a fixture (made locally by tools/make-fixtures.js) every request gets an empty answer: pages open empty
  const fixtures = fs.existsSync(opts.fixtures) ? JSON.parse(fs.readFileSync(opts.fixtures, "utf8"))
    : { answers: { batchList: { cases: [] } }, batchGet: {} };
  const axeSrc = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
  const browser = await chromium.launch({ executablePath: chromePath() });
  const result = { viewports: {}, issues: [] };
  result.coldOpen = await coldOpen(chromium, opts.root);
  const firstCase = (fixtures.answers.batchList.cases.find(function (c) { return c.status === "scanned"; }) || fixtures.answers.batchList.cases[0] || {}).caseId;

  for (const vp of [{ name: "phone", w: 390, h: 844, mobile: true }, { name: "pc", w: 1366, h: 820 }]) {
    const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, isMobile: !!vp.mobile, hasTouch: !!vp.mobile, deviceScaleFactor: 1 });
    const calls = [], setupCalls = [];
    await ctx.route("https://script.google.com/**", async function (route) {
      let j = {};
      try { j = JSON.parse(route.request().postData() || "{}"); } catch (e) {}
      calls.push(j.action);
      if (j.action !== "batchFile" && j.action !== "batchGet") setupCalls.push(j.action);
      let body = fixtures.answers[j.action] || {};
      if (j.action === "batchGet") body = fixtures.batchGet[j.caseId] || { found: false };
      await new Promise(function (r) { setTimeout(r, opts.sheetDelayMs || 0); });
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(Object.assign({ ok: true, canEdit: true, v: 13 }, body)) });
    });
    await ctx.route(/generativelanguage\.googleapis|cdnjs|jsdelivr|unpkg|googleusercontent|drive\.google/, function (r) { r.abort(); });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", function (e) { errors.push({ msg: e.message, at: page.__where || "" }); });
    page.on("console", function (m) { if (m.type() === "error" && !/net::ERR|Failed to load resource/.test(m.text())) errors.push({ msg: m.text().slice(0, 200), at: page.__where || "" }); });
    page.on("dialog", function (d) { d.dismiss().catch(function () {}); });
    page.on("filechooser", function () {});
    await page.addInitScript(function (cfg) {
      if (!localStorage.getItem("__auditInit")) {
        localStorage.setItem("cag2.config.gemini.v2", JSON.stringify(cfg));
        localStorage.setItem("__auditInit", "1");
      }
      window.open = function () { return null; };
    }, { cfgVer: 3, sheetUrl: "https://script.google.com/macros/s/AUDIT/exec", editKey: "audit", techKey: "audit", billKey: "audit", userName: "Audit", geminiKey: "" });

    const t0 = Date.now();
    await page.goto("file://" + path.join(opts.root, "site", "index.html"), { waitUntil: "load" });
    const nav = await page.evaluate(function () { const n = performance.getEntriesByType("navigation")[0]; return { dcl: n.domContentLoadedEventEnd, load: n.loadEventEnd }; });
    await page.waitForTimeout(3500);
    const firstPaintMs = await page.evaluate(function () { const p = performance.getEntriesByName("first-contentful-paint")[0]; return p ? p.startTime : null; });
    // the inbox also fetches the first cases' files and readings ahead (batchFile/batchGet) on purpose; count the rest
    const callsOnOpen = new Set(setupCalls).size, prefetchOnOpen = calls.length - setupCalls.length;
    const V = { openMs: Date.now() - t0, domContentLoadedMs: Math.round(nav.dcl), firstContentfulPaintMs: firstPaintMs && Math.round(firstPaintMs), pages: {} };
    // the app redraws the whole page on every change: time one redraw on each page
    for (const pg of PAGES) {
      page.__where = pg.id;
      const before = errors.length;
      const go = pg.go === "__openFirstCase" ? "openBatchCase(" + JSON.stringify(firstCase) + ")" : pg.go;
      const tNav = Date.now();
      try { await page.evaluate("(async function(){ try { const r = " + go + "; if (r && r.then) await r; } catch (e) { setTimeout(function(){ throw e; }); } })()"); }
      catch (e) { errors.push({ msg: "could not open: " + e.message, at: pg.id }); }
      await page.waitForTimeout(1200);
      const navMs = Date.now() - tNav;
      const renderMs = await page.evaluate(function () {
        const N = 5, t = performance.now();
        for (let i = 0; i < N; i++) { render(); document.body.offsetHeight; }
        return (performance.now() - t) / N;
      });
      const m = await page.evaluate(measureInPage, vp.w);
      await page.evaluate(axeSrc);
      const axe = await page.evaluate(async function () {
        const r = await axe.run(document, { resultTypes: ["violations"], runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] } });
        return r.violations.map(function (v) { return { id: v.id, impact: v.impact, n: v.nodes.length, help: v.help }; });
      });
      if (opts.shots) await page.screenshot({ path: path.join(opts.shots, vp.name + "-" + pg.id + ".png") });
      V.pages[pg.id] = Object.assign({ label: pg.label, step: await page.evaluate(function () { return S.step; }), navMs, renderMs: Math.round(renderMs * 10) / 10, axe, errorsOnOpen: errors.length - before }, m);
    }
    // press every visible button once on each page (dialogs dismissed, nothing leaves the machine)
    if (opts.crawl !== false) {
      for (const pg of PAGES) {
        page.__where = pg.id + " (pressing buttons)";
        const go = pg.go === "__openFirstCase" ? "openBatchCase(" + JSON.stringify(firstCase) + ")" : pg.go;
        await page.evaluate("(async function(){ try { const r = " + go + "; if (r && r.then) await r; } catch (e) {} })()").catch(function () {});
        await page.waitForTimeout(600);
        const n = await page.evaluate(function () {
          return Array.from(document.querySelectorAll("#app button, #app [onclick]")).filter(function (el) { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).length;
        });
        const lim = Math.min(n, opts.maxButtons || 40);
        let pressed = 0;
        for (let i = 0; i < lim; i++) {
          const before = errors.length;
          const label = await page.evaluate(function (i) {
            const L = Array.from(document.querySelectorAll("#app button, #app [onclick]")).filter(function (el) { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
            const el = L[i];
            if (!el) return null;
            const t = (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40);
            if (/delete|remove|dismiss|sign out|reset|clear all|forget/i.test(t)) return "(skipped) " + t;
            try { el.click(); } catch (e) {}
            return t;
          }, i).catch(function () { return null; });
          if (label === null) break;
          pressed++;
          await page.waitForTimeout(120);
          for (let k = before; k < errors.length; k++) errors[k].button = label;
          if (await page.evaluate(function () { return S.step; }).catch(function () { return ""; }) !== V.pages[pg.id].step) {
            await page.evaluate("(async function(){ try { const r = " + go + "; if (r && r.then) await r; } catch (e) {} })()").catch(function () {});
            await page.waitForTimeout(300);
          }
        }
        V.pages[pg.id].buttonsPressed = pressed;
      }
    }
    V.errors = errors;
    V.navItems = await page.evaluate(function () { return document.querySelectorAll("#appnav .navpc").length; }).catch(function () { return null; });
    V.sheetCallsOnOpen = callsOnOpen;
    V.sheetCallsTotal = calls.length;
    V.prefetchOnOpen = prefetchOnOpen;
    result.viewports[vp.name] = V;
    await ctx.close();
  }
  await browser.close();

  // turn the measurements into issues
  const P = result.viewports.phone, C = result.viewports.pc;
  const errKey = new Map();
  [P, C].forEach(function (V, vi) {
    V.errors.forEach(function (e) {
      const k = e.msg.replace(/\d+/g, "#").slice(0, 120);
      if (!errKey.has(k)) errKey.set(k, Object.assign({ vp: vi ? "PC" : "phone" }, e));
    });
  });
  errKey.forEach(function (e, k) {
    result.issues.push({ id: "js-error:" + k.slice(0, 60), factor: "accuracy", severity: "critical",
      title: "Script error on \u201c" + e.at + "\u201d" + (e.button ? " after pressing \u201c" + e.button + "\u201d" : ""),
      detail: e.msg + " (" + e.vp + ")", where: "site/index.html" });
  });
  for (const id in P.pages) {
    const p = P.pages[id], c = C.pages[id];
    if (p.overflowX) result.issues.push({ id: "overflow:" + id, factor: "interface", severity: "major", title: "\u201c" + p.label + "\u201d is wider than a phone screen", detail: "The page scrolls sideways on a 390 px phone.", where: id });
    if (p.smallTargets > 3) result.issues.push({ id: "tap:" + id, factor: "ease", severity: p.smallTargets > 15 ? "major" : "minor", title: p.smallTargets + " controls on \u201c" + p.label + "\u201d are smaller than a fingertip (24 px)", detail: "e.g. " + p.smallTargetExamples.join(", "), where: id });
    if (p.tinyTextShare > 0.15) result.issues.push({ id: "tiny:" + id, factor: "clarity", severity: "minor", title: Math.round(p.tinyTextShare * 100) + "% of the text on \u201c" + p.label + "\u201d is under 12 px", detail: "Hard to read on a phone in the cath lab.", where: id });
    (p.axe || []).forEach(function (a) {
      if (a.impact === "critical" || a.impact === "serious") result.issues.push({ id: "axe:" + id + ":" + a.id, factor: a.id === "color-contrast" ? "aesthetics" : "clarity", severity: a.impact === "critical" ? "major" : "minor",
        title: a.help + " (" + a.n + "\u00d7 on \u201c" + p.label + "\u201d)", detail: "Accessibility check " + a.id + ".", where: id });
    });
    if (c && c.renderMs > 50) result.issues.push({ id: "slow-render:" + id, factor: "speed", severity: c.renderMs > 150 ? "major" : "minor", title: "\u201c" + c.label + "\u201d takes " + Math.round(c.renderMs) + " ms to redraw on a PC", detail: "The whole page is rebuilt on every tap; a phone is 3\u20135\u00d7 slower.", where: id });
  }
  result.navItems = C.navItems;
  return result;
}

module.exports = { run, PAGES };
