/* ecg.html in jsdom, folder picker and fetch replaced: real decoded ECGs go through the page into ECG.gs */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");
const { makeSim } = require("../../echo/test/gas_sim.js");
const REPO = path.join(__dirname, "../..");
const SRC = process.argv[2];   // folder holding <stem>.pdf and <stem>.pdf.json
let passed = 0, failed = 0;
const ok = (c, w, x) => { if (c) passed++; else { failed++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 400) : "")); } };

const sim = makeSim({ now: Date.parse("2026-12-05T05:00:00Z"), props: { EDIT_KEY: "edit" } });
sim.load(path.join(REPO, "apps-script/Code.gs")); sim.load(path.join(REPO, "apps-script/ECG.gs"));
const reg = sim.sandbox.sheet("CAG 2026", ["Date", "CAG No", "Name", "Age", "Sex", "Clinical Diagnosis", "Vessel disease"]);
reg.appendRow(["04/12/2026", "2201/2026", "MADHURI DEVI", "55", "F", "CAD, Anterior Wall MI (03/12/26)", "SVD"]);

/* an in-memory folder */
const store = new Map();
for (const f of fs.readdirSync(SRC)) if (/\.pdf(\.json)?$/.test(f)) store.set(f, fs.readFileSync(path.join(SRC, f)));
const fileHandle = (name) => ({ kind: "file", name, getFile: async () => ({ text: async () => store.get(name).toString("utf8"), arrayBuffer: async () => { const b = store.get(name); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } }) });
const dirHandle = { kind: "directory", name: "outbox",
  entries: async function* () { for (const n of [...store.keys()]) yield [n, fileHandle(n)]; },
  removeEntry: async (n) => { store.delete(n); } };
for (const h of [dirHandle]) h.entries = h.entries.bind(h);

(async () => {
  const dom = new JSDOM(fs.readFileSync(path.join(REPO, "site/ecg.html"), "utf8"), { runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/ecg.html",
    beforeParse(w) {
      w.localStorage.setItem("cag2.config.gemini.v2", JSON.stringify({ sheetUrl: "https://script.example/exec", editKey: "edit" }));
      Object.defineProperty(w, "crypto", { value: crypto.webcrypto });
      w.showDirectoryPicker = async () => dirHandle;
      w.confirm = () => true; w.alert = (m) => console.log("alert:", m);
      w.fetch = async (url, init) => { const u = new URL(url); const e = { parameter: Object.fromEntries(u.searchParams), postData: { contents: init.body } };
        const out = sim.sandbox.doPost(e).getContent(); return { text: async () => out }; };
    } });
  const w = dom.window, $ = (id) => w.document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(300);
  ok(/using the scanner's settings/.test($("cfgState").textContent), "settings taken from the scanner's stored config", $("cfgState").textContent);
  $("pick").click(); await wait(400);
  const n = [...store.keys()].filter((k) => k.endsWith(".pdf.json")).length;
  ok($("picked").textContent.startsWith(n + " decoded ECG"), "folder read: " + n + " decoded ECGs", $("picked").textContent);
  ok(!$("go").disabled, "Upload enabled");
  $("go").click();
  for (let i = 0; i < 100 && !/Done:/.test($("prog").textContent); i++) await wait(200);
  ok(new RegExp("Done: " + n + " uploaded").test($("prog").textContent), "all uploaded", $("prog").textContent);
  const rows = sim.rows("ECG"); ok(rows.length === n + 1, "rows in the ECG tab", rows.length);
  ok(rows.slice(1).every((r) => /^[\d.\-]+( [\d.\-]+){11}$/.test(r[13])), "ST for all 12 leads stored by the page", rows[1] && rows[1][13]);
  ok(rows.slice(1).every((r) => /drive.google.com/.test(r[14])), "PDF stored in Drive for every row");
  ok(rows.some((r) => r[4] === "MADHURI" && r[16] === "matched"), "MADHURI matched through the whole chain", rows.map((r) => [r[4], r[16]].join(":")));
  /* second run: everything already known */
  $("pick").click(); await wait(300); $("go").click();
  for (let i = 0; i < 50 && !/Done:/.test($("prog").textContent); i++) await wait(200);
  ok(/Done: <b>0<\/b> uploaded, \d+ already there/.test($("prog").innerHTML) || /Done: 0 uploaded/.test($("prog").textContent), "second run uploads nothing", $("prog").textContent);
  ok(sim.rows("ECG").length === n + 1, "no duplicate rows");
  /* review table */
  await wait(300);
  ok($("tbl").tBodies[0].rows.length === n, "review table lists the ECGs", $("tbl").tBodies[0].rows.length);
  /* clean-up removes only confirmed files */
  const before = store.size;
  $("clean").click(); await wait(500);
  ok(store.size === 0 && before > 0, "uploaded files removed from the folder (" + before + " → " + store.size + ")");
  console.log("\necg.html: " + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})();
