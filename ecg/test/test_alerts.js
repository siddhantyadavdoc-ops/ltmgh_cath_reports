/* 13.91: alerts on the ECG page — the ICU PC's receiver (from ecg_status.json in its outbox) and this page's last upload */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");
const REPO = path.join(__dirname, "../..");
let passed = 0, failed = 0; const ok = (c, w, x) => { if (c) passed++; else { failed++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 300) : "")); } };
const iso = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()); };
let status = null, perm = "granted", folderName = "outbox";
const kv = new Map();
function makeOutbox() {
  return { kind: "directory", get name() { return folderName; },
    entries: async function* () {},
    getFileHandle: async (n) => { if (n !== "ecg_status.json" || !status) throw Object.assign(new Error("nf"), { name: "NotFoundError" }); return { getFile: async () => ({ text: async () => JSON.stringify(status) }) }; },
    queryPermission: async () => perm, requestPermission: async () => { perm = "granted"; return perm; } };
}
function open(seed) {
  const w = new JSDOM(fs.readFileSync(path.join(REPO, "site/ecg.html"), "utf8"), { runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/ecg.html",
    beforeParse(w) {
      w.localStorage.setItem("cag2.config.gemini.v2", JSON.stringify({ sheetUrl: "https://script.google.com/macros/s/X/exec", editKey: "k" }));
      Object.defineProperty(w, "crypto", { value: crypto.webcrypto });
      for (const [k, v] of Object.entries(seed || {})) w.localStorage.setItem(k, v);   // the browser keeps localStorage between visits
      w.indexedDB = {}; w.showDirectoryPicker = async () => makeOutbox(); w.confirm = () => true;
      w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
      w.fetch = async () => ({ text: async () => JSON.stringify({ ok: true, rows: [], total: 0, more: false, shas: [], matched: 0, linked: 0, ambiguous: 0, waiting: 0, expired: 0, stored: 0 }) });
    } }).window;
  w.idbGet = async (k) => kv.get(k); w.idbSet = async (k, v) => { kv.set(k, v); };
  return w;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const now = Date.now();
  /* another computer (no outbox remembered): no alert */
  let w = open(); await wait(600);
  ok(w.document.getElementById("alerts").textContent === "", "no alert on a computer without the ICU outbox");
  kv.set("outbox", makeOutbox());
  const A = async () => { await w.checkPc(); return w.document.getElementById("alerts"); };
  /* healthy */
  status = { pc_time: iso(now), upload: { state: "ok", waiting_in_outbox: 0 } };
  ok((await A()).textContent === "", "healthy receiver: no alert");
  /* not uploading for a few minutes (cable on the machine): amber */
  status = { pc_time: iso(now), upload: { state: "offline", waiting_in_outbox: 12, failing_since: iso(now - 5 * 60000), last_error: "getaddrinfo failed" } };
  let a = await A(); ok(/Not uploading right now/.test(a.textContent) && a.querySelector(".alert.amber") && /12 ECGs waiting/.test(a.textContent), "5 minutes offline: amber notice", a.textContent);
  /* 45 minutes: red, with Try now */
  status.upload.failing_since = iso(now - 45 * 60000);
  a = await A(); ok(a.querySelector(".alert.red") && /uploads have been failing since/.test(a.textContent) && /12 ECGs are waiting/.test(a.textContent) && /cable/.test(a.textContent), "45 minutes offline: red alert", a.textContent);
  ok(a.querySelector(".alert.red button") && a.querySelector(".alert.red button").textContent === "Try now", "with a Try now button");
  ok(/ECG uploads failing/.test(w.document.title), "the tab title warns too", w.document.title);
  /* refused by the registry */
  status.upload = { state: "error", waiting_in_outbox: 3, failing_since: iso(now - 40 * 60000), last_error: "needs the edit key" };
  a = await A(); ok(/refused them \(needs the edit key\)/.test(a.textContent), "a refusal says why", a.textContent);
  /* an older receiver without failing_since: the page times it itself */
  status.upload = { state: "offline", waiting_in_outbox: 2 };
  w.localStorage.removeItem("ecgFailSeen");
  a = await A(); ok(a.querySelector(".alert.amber"), "older receiver: amber at first");
  w.localStorage.setItem("ecgFailSeen", String(now - 31 * 60000));
  a = await A(); ok(a.querySelector(".alert.red"), "older receiver: red after 30 minutes seen failing");
  /* receiver stopped */
  status = { pc_time: iso(now - 25 * 60000), upload: { state: "ok", waiting_in_outbox: 0 } };
  a = await A(); ok(/receiver is not running/.test(a.textContent) && /Start-ScheduledTask/.test(a.textContent), "status file 25 min old: receiver not running", a.textContent);
  status = null;
  a = await A(); ok(/has not reported/.test(a.textContent), "no status file: has not reported");
  /* upload not set up */
  status = { pc_time: iso(now), upload: { state: "off" } };
  a = await A(); ok(/not set up/.test(a.textContent) && /--set-upload/.test(a.textContent), "upload not configured");
  /* some ECGs held until tomorrow by the receiver */
  status = { pc_time: iso(now), upload: { state: "ok", waiting_in_outbox: 2, held: 2, held_list: [{ ecg: "20261212-061020-121", tries: 3, error: "the PDF does not match its decoded file" }] } };
  a = await A(); ok(a.querySelector(".alert.amber") && /2 ECGs could not be uploaded today/.test(a.textContent) && /again tomorrow/.test(a.textContent) && /061020-121 — the PDF does not match/.test(a.textContent), "held ECGs: amber, retried tomorrow", a.textContent);
  /* back to normal clears it */
  status = { pc_time: iso(now), upload: { state: "ok", waiting_in_outbox: 0 } };
  a = await A(); ok(a.textContent === "" && !/failing/.test(w.document.title), "recovered: alert gone");
  /* permission lapsed: asks to allow */
  perm = "prompt";
  a = await A(); ok(/Upload alerts are paused/.test(a.textContent), "permission lapsed: asks to allow", a.textContent);
  a.querySelector("button").click(); await wait(200);
  ok(w.document.getElementById("alerts").textContent === "", "after Allow: checks again, healthy");
  /* this page's own upload failures */
  w.pageResult(5, 0, 3);
  a = w.document.getElementById("alerts"); ok(/3 ECGs failed to upload from this page/.test(a.textContent) && /5 were uploaded/.test(a.textContent) && /Retry/.test(a.textContent), "page upload failures: red with Retry", a.textContent);
  const keep = { ecgLastFail: w.localStorage.getItem("ecgLastFail") }; w.close(); w = open(keep); await wait(500);
  ok(/3 ECGs failed to upload from this page/.test(w.document.getElementById("alerts").textContent), "still shown after reopening the page");
  w.pageResult(3, 5, 0);
  ok(!/failed to upload/.test(w.document.getElementById("alerts").textContent), "a clean run clears it");
  console.log("alerts: " + passed + " passed, " + failed + " failed"); process.exit(failed ? 1 : 0);
})();
