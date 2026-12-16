/* 13.91: alerts on the ECG page — the ICU PC's receiver (from ecg_status.json in its outbox) and this page's last upload */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");
const REPO = path.join(__dirname, "../..");
let passed = 0, failed = 0; const ok = (c, w, x) => { if (c) passed++; else { failed++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 300) : "")); } };
const iso = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()); };
let status = null, perm = "granted", folderName = "outbox", pcs = [], asked = 0;
const kv = new Map();
function makeOutbox() {
  return { kind: "directory", get name() { return folderName; },
    entries: async function* () {},
    getFileHandle: async (n) => { if (n !== "ecg_status.json" || !status) throw Object.assign(new Error("nf"), { name: "NotFoundError" }); return { getFile: async () => ({ text: async () => JSON.stringify(status) }) }; },
    queryPermission: async () => perm, requestPermission: async () => { asked++; perm = "granted"; return perm; } };
}
function open(seed) {
  const w = new JSDOM(fs.readFileSync(path.join(REPO, "site/ecg.html"), "utf8"), { runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/ecg.html",
    beforeParse(w) {
      w.localStorage.setItem("cag2.config.gemini.v2", JSON.stringify({ sheetUrl: "https://script.google.com/macros/s/X/exec", editKey: "k" }));
      Object.defineProperty(w, "crypto", { value: crypto.webcrypto });
      for (const [k, v] of Object.entries(seed || {})) w.localStorage.setItem(k, v);   // the browser keeps localStorage between visits
      w.indexedDB = {}; w.showDirectoryPicker = async () => makeOutbox(); w.confirm = () => true;
      w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
      w.fetch = async () => ({ text: async () => JSON.stringify({ ok: true, rows: [], total: 0, more: false, shas: [], matched: 0, linked: 0, ambiguous: 0, waiting: 0, expired: 0, stored: 0, pcs }) });
    } }).window;
  w.idbGet = async (k) => kv.get(k); w.idbSet = async (k, v) => { kv.set(k, v); };
  return w;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const now = Date.now(), at = (min) => new Date(now - min * 60000).toISOString();
  const pc = (min, upload) => [{ pc: "ICU-PC", at: at(min), status: { pc_time: iso(now - min * 60000), upload } }];
  let w = open(); await wait(600);
  ok(w.document.getElementById("alerts").textContent === "", "no receiver reports, nothing remembered: no alert");
  const A = async () => { w.setPcs(pcs); await w.checkPc(); return w.document.getElementById("alerts"); };
  /* healthy, reported 2 minutes ago */
  pcs = pc(2, { state: "ok", waiting_in_outbox: 0 });
  let a = await A(); ok(a.textContent === "", "healthy receiver: no alert");
  ok(/ICU-PC: reported 2 min ago, nothing waiting/.test(w.document.getElementById("pcLine").textContent), "a line shows when each PC last reported", w.document.getElementById("pcLine").textContent);
  /* refused by the registry */
  pcs = pc(1, { state: "error", waiting_in_outbox: 3, failing_since: at(10), last_error: "needs the edit key" });
  a = await A(); ok(a.querySelector(".alert.amber") && /refused them \(needs the edit key\)/.test(a.textContent), "a refusal: amber, says why", a.textContent);
  pcs[0].status.upload.failing_since = at(45);
  a = await A(); ok(a.querySelector(".alert.red") && /failing since/.test(a.textContent) && /ECG uploads failing/.test(w.document.title), "failing 45 minutes: red, and the tab title warns", a.textContent);
  /* silent for an hour with ECGs waiting (off, asleep, or cable on the machine) */
  pcs = pc(60, { state: "ok", waiting_in_outbox: 123 });
  a = await A(); ok(a.querySelector(".alert.amber") && /last heard from 1 h ago/.test(a.textContent) && /123 ECGs were waiting/.test(a.textContent) && /Nothing is lost/.test(a.textContent), "silent an hour with ECGs waiting: amber", a.textContent);
  /* silent overnight with nothing waiting: normal */
  pcs = pc(600, { state: "ok", waiting_in_outbox: 0 });
  a = await A(); ok(a.textContent === "", "PC off with nothing to send: no alert");
  /* upload not set up */
  pcs = pc(1, { state: "off" });
  a = await A(); ok(/not set up/.test(a.textContent) && /--set-upload/.test(a.textContent), "upload not configured");
  /* held until tomorrow */
  pcs = pc(1, { state: "ok", waiting_in_outbox: 2, held: 2, held_list: [{ ecg: "20261212-061020-121", tries: 3, error: "the PDF does not match its decoded file" }] });
  a = await A(); ok(a.querySelector(".alert.amber") && /2 ECGs could not be uploaded today/.test(a.textContent) && /again tomorrow/.test(a.textContent) && /061020-121/.test(a.textContent), "held ECGs: amber, retried tomorrow", a.textContent);
  /* two receivers (ICU and ward) */
  pcs = pc(1, { state: "ok", waiting_in_outbox: 0 }).concat([{ pc: "WARD-PC", at: at(90), status: { upload: { state: "ok", waiting_in_outbox: 4 } } }]);
  a = await A(); ok(a.querySelectorAll(".alert").length === 1 && /WARD-PC: last heard/.test(a.textContent), "each PC has its own alert", a.textContent);
  /* recovered */
  pcs = pc(0, { state: "ok", waiting_in_outbox: 0 });
  a = await A(); ok(a.textContent === "" && !/failing/.test(w.document.title), "recovered: alert gone");
  /* no folder prompt any more */
  kv.set("outbox", makeOutbox()); perm = "prompt"; status = { pc_time: iso(now), upload: { state: "offline", waiting_in_outbox: 9, failing_since: iso(now - 50 * 60000) } };
  a = await A(); ok(a.textContent === "" && asked === 0, "a receiver reports: the outbox is not read and nothing asks to edit files", a.textContent);
  pcs = [];
  a = await A(); ok(a.textContent === "" && asked === 0, "an old receiver and no permission: still no prompt", a.textContent);
  perm = "granted";
  a = await A(); ok(a.querySelector(".alert.red") && /9 ECGs are waiting/.test(a.textContent), "an old receiver, permission already given: the outbox file is used", a.textContent);
  status = null; a = await A(); ok(a.textContent === "", "fallback without a status file: quiet");
  /* this page's own upload failures */
  w.pageResult(5, 0, 3);
  a = w.document.getElementById("alerts"); ok(/3 ECGs failed to upload from this page/.test(a.textContent) && /5 were uploaded/.test(a.textContent) && /Retry/.test(a.textContent), "page upload failures: red with Retry", a.textContent);
  const keep = { ecgLastFail: w.localStorage.getItem("ecgLastFail") }; w.close(); w = open(keep); await wait(500);
  ok(/3 ECGs failed to upload from this page/.test(w.document.getElementById("alerts").textContent), "still shown after reopening the page");
  w.pageResult(3, 5, 0);
  ok(!/failed to upload/.test(w.document.getElementById("alerts").textContent), "a clean run clears it");
  console.log("alerts: " + passed + " passed, " + failed + " failed"); process.exit(failed ? 1 : 0);
})();
