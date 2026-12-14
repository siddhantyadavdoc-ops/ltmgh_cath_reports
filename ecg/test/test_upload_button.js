/* 13.87: "Upload new ECGs" — chooses the outbox once, remembers it, uploads with one press; ?upload=1 starts it */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");
const { makeSim } = require("../../echo/test/gas_sim.js");
const REPO = path.join(__dirname, "../.."), SRC = process.argv[2];
let passed = 0, failed = 0; const ok = (c, w, x) => { if (c) passed++; else { failed++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 300) : "")); } };
const sim = makeSim({ now: Date.parse("2026-12-05T05:00:00Z"), props: { EDIT_KEY: "edit" } });
sim.load(path.join(REPO, "apps-script/Code.gs")); sim.load(path.join(REPO, "apps-script/ECG.gs"));
const store = new Map();
for (const f of fs.readdirSync(SRC)) if (/\.pdf(\.json)?$/.test(f)) store.set(f, fs.readFileSync(path.join(SRC, f)));
const fileHandle = (name) => ({ kind: "file", name, getFile: async () => ({ text: async () => store.get(name).toString("utf8"), arrayBuffer: async () => { const b = store.get(name); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } }) });
let perm = "granted", asked = 0, picked = 0;
const dirHandle = { kind: "directory", name: "outbox",
  entries: async function* () { for (const n of [...store.keys()]) yield [n, fileHandle(n)]; },
  removeEntry: async (n) => { store.delete(n); },
  queryPermission: async () => perm, requestPermission: async () => { asked++; perm = "granted"; return perm; } };
const kv = new Map();   // the browser's IndexedDB, shared by every page load (real folder handles are storable there; this fake one is not, so it is kept here)
function open(url) {
  return new JSDOM(fs.readFileSync(path.join(REPO, "site/ecg.html"), "utf8"), { runScripts: "dangerously", pretendToBeVisual: true, url,
    beforeParse(w) {
      w.localStorage.setItem("cag2.config.gemini.v2", JSON.stringify({ sheetUrl: "https://script.example/exec", editKey: "edit" }));
      Object.defineProperty(w, "crypto", { value: crypto.webcrypto });
      w.indexedDB = {};
      w.showDirectoryPicker = async () => { picked++; return dirHandle; };
      w.confirm = () => true; w.alert = () => {};
      w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
      w.fetch = async (url, init) => { const u = new URL(url); const out = sim.sandbox.doPost({ parameter: Object.fromEntries(u.searchParams), postData: { contents: init.body } }).getContent(); return { text: async () => out }; };
    } }).window;
}
function shim(w) { w.idbGet = async (k) => kv.get(k); w.idbSet = async (k, v) => { kv.set(k, v); }; }
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const n = [...store.keys()].filter((k) => k.endsWith(".pdf.json")).length;
  let w = open("https://example.test/ecg.html"); shim(w); let $ = (id) => w.document.getElementById(id);
  await wait(400);
  ok(/Upload new ECGs/.test($("upNow").textContent), "the button is there");
  $("upNow").click();
  for (let i = 0; i < 100 && !/Done:/.test($("upNote").textContent); i++) await wait(200);
  ok(picked === 1, "first press asks for the folder once", picked);
  ok(new RegExp("Done: " + n + " uploaded").test($("upNote").textContent), "first press uploads all " + n, $("upNote").textContent);
  ok(sim.rows("ECG").length === n + 1, "rows in the registry", sim.rows("ECG").length);
  /* 13.90: the progress panel */
  ok($("upPanel").style.display === "block" && /Finished/.test($("upStage").textContent), "progress panel shown, finished", $("upStage").textContent);
  ok(new RegExp("^" + n + " of " + n + " \\(100%\\)$").test($("upCount").textContent) && $("upBar").style.width === "100%", "count and full bar", $("upCount").textContent);
  ok(new RegExp("^" + n + " uploaded · 0 already there").test($("upDetail").textContent), "uploaded and skipped counts", $("upDetail").textContent);
  ok(!$("upNow").disabled, "buttons usable again after the upload");
  /* a new ECG arrives: the second press uses the remembered folder */
  const extra = "20261205-999999-1.pdf.json", src = JSON.parse(store.get([...store.keys()].find((k) => k.endsWith(".pdf.json"))).toString());
  src.sha1 = "f".repeat(40); src.name = "NEW PATIENT"; store.set(extra, Buffer.from(JSON.stringify(src)));
  $("upNow").click();
  for (let i = 0; i < 100 && !/Done: .*1 uploaded|Done: 1/.test($("upNote").textContent); i++) await wait(200);
  ok(picked === 1, "second press does not ask for the folder again", picked);
  ok(/Done: 1 uploaded, \d+ already there/.test($("upNote").textContent), "only the new ECG is sent", $("upNote").textContent);
  /* a new visit, opened from the menu with ?upload=1: starts by itself when the folder is still allowed */
  w.close(); w = open("https://example.test/ecg.html?upload=1"); shim(w); $ = (id) => w.document.getElementById(id);
  for (let i = 0; i < 60 && !/Done:|No new ECGs/.test($("upNote").textContent); i++) await wait(200);
  ok(picked === 1 && /Done: 0 uploaded|No new ECGs/.test($("upNote").textContent), "?upload=1 starts with the remembered folder, nothing new", $("upNote").textContent);
  /* permission lapsed (new browser session): the menu link waits for a press; the press asks Edge, not the folder picker */
  w.close(); perm = "prompt"; w = open("https://example.test/ecg.html?upload=1"); shim(w); $ = (id) => w.document.getElementById(id);
  await wait(1500);
  ok(/Press “Upload new ECGs”/.test($("upNote").textContent) && asked === 0, "without permission it waits for a press", $("upNote").textContent);
  $("upNow").click();
  for (let i = 0; i < 60 && !/Done:|No new ECGs/.test($("upNote").textContent); i++) await wait(200);
  ok(asked === 1 && picked === 1, "the press asks permission for the remembered folder", { asked, picked });
  ok(sim.rows("ECG").length === n + 2, "no duplicates in the registry", sim.rows("ECG").length);
  console.log("upload button: " + passed + " passed, " + failed + " failed"); process.exit(failed ? 1 : 0);
})();
