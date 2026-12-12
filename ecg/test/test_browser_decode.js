/* 13.88: ECG PDFs read in the browser — same result as the ICU PC's ecg_decode.py, uploaded from any computer.
   usage: node test_browser_decode.js <folder with *.pdf> <folder with the PC's <name>.pdf.py.json> */
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");
const { makeSim } = require("../../echo/test/gas_sim.js");
const DEC = require("../../site/ecg_decode.js");
const REPO = path.join(__dirname, "../.."), SRC = process.argv[2], PY = process.argv[3];
let passed = 0, failed = 0; const ok = (c, w, x) => { if (c) passed++; else { failed++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 300) : "")); } };
const pdfNames = fs.readdirSync(SRC).filter((f) => f.endsWith(".pdf")).sort();
const pyOf = (f) => JSON.parse(fs.readFileSync(path.join(PY, f + ".py.json")));
(async () => {
  /* 1. the decoder alone: identical to the PC's, and how long it takes */
  let ms = 0;
  for (const f of pdfNames) {
    const b = new Uint8Array(fs.readFileSync(path.join(SRC, f))), py = pyOf(f);
    const t0 = process.hrtime.bigint(); const d = await DEC.decodePdfBytes(b, f); ms += Number(process.hrtime.bigint() - t0) / 1e6;
    const same = ["recorded", "machine_id", "name", "age", "print_settings", "sha1"].every((k) => d[k] === py[k])
      && JSON.stringify(d.measurements) === JSON.stringify(py.measurements) && JSON.stringify(d.machine_reading) === JSON.stringify(py.machine_reading)
      && JSON.stringify(d.waveform.leads) === JSON.stringify(py.waveform.leads) && JSON.stringify(d.problems) === JSON.stringify(py.problems);
    ok(same, f + ": every value identical to the PC's decoder");
  }
  console.log("  decoder: " + Math.round(ms / pdfNames.length) + " ms per ECG (node)");
  ok(DEC.pyRound(2.5) === 2 && DEC.pyRound(3.5) === 4 && DEC.pyRound(-2.5) === -2 && DEC.pyRound(-0.4) === 0, "rounding as Python's");
  let threw = false; try { await DEC.decodePdfBytes(new TextEncoder().encode("%PDF-1.4\nnothing"), "x.pdf"); } catch (e) { threw = true; } ok(threw, "a PDF that is not an ECG is refused");

  /* 2. the page: PDFs chosen on another computer, read and uploaded */
  const sim = makeSim({ now: Date.parse("2026-12-05T05:00:00Z"), props: { EDIT_KEY: "edit" } });
  sim.load(path.join(REPO, "apps-script/Code.gs")); sim.load(path.join(REPO, "apps-script/ECG.gs"));
  const w = new JSDOM(fs.readFileSync(path.join(REPO, "site/ecg.html"), "utf8"), { runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/ecg.html",
    beforeParse(w) {
      w.localStorage.setItem("cag2.config.gemini.v2", JSON.stringify({ sheetUrl: "https://script.example/exec", editKey: "edit" }));
      Object.defineProperty(w, "crypto", { value: crypto.webcrypto });
      if (!w.Blob.prototype.arrayBuffer) w.Blob.prototype.arrayBuffer = function () { return new Promise((res) => { const r = new w.FileReader(); r.onload = () => res(r.result); r.readAsArrayBuffer(this); }); };   // jsdom lacks it
      w.EcgDecode = DEC; w.confirm = () => true; w.alert = () => {};
      w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
      w.fetch = async (url, init) => { const u = new URL(url); const out = sim.sandbox.doPost({ parameter: Object.fromEntries(u.searchParams), postData: { contents: init.body } }).getContent(); return { text: async () => out }; };
    } }).window;
  const $ = (id) => w.document.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(400);
  const fileOf = (f) => new w.File([fs.readFileSync(path.join(SRC, f))], f, { type: "application/pdf" });
  const junk = new w.File(["%PDF-1.4 not an ecg"], "letter.pdf", { type: "application/pdf" });
  w.uploadFiles(pdfNames.map(fileOf).concat([junk, new w.File(["x"], "notes.txt")]));
  for (let i = 0; i < 100 && !/Done:/.test($("prog").textContent); i++) await wait(200);
  ok(new RegExp("Done: " + pdfNames.length + " uploaded").test($("prog").textContent) && /1 failed/.test($("prog").textContent), "3 ECG PDFs read and uploaded, the letter refused", $("prog").textContent);
  ok(/read in the browser, \d+ ms each/.test($("prog").textContent), "the time per ECG is shown", $("prog").textContent);
  const rows = sim.rows("ECG");
  ok(rows.length === pdfNames.length + 1, "rows in the registry", rows.length);
  /* what the registry stored equals what the PC would have stored */
  const stored = Object.values(sim.allFiles).filter((f) => f._f && /\.json$/.test(f._f.name) && !f._f.trashed).map((f) => JSON.parse(Buffer.from(f._f.bytes.map((b) => (b + 256) % 256)).toString("utf8")));
  ok(pdfNames.every((f) => { const py = pyOf(f), st = stored.find((x) => x.sha1 === py.sha1); return st && JSON.stringify(st.waveform.leads) === JSON.stringify(py.waveform.leads) && st.name === py.name && st.recorded === py.recorded; }), "the stored waveforms are the PC's, sample for sample");
  ok(rows.slice(1).every((r) => /^[\d.\-]+( [\d.\-]+){11}$/.test(r[13]) && /drive.google.com/.test(r[14])), "ST levels and the PDF stored for each");
  /* again: recognised by fingerprint, not read again */
  $("prog").textContent = "";
  w.uploadFiles(pdfNames.map(fileOf));
  for (let i = 0; i < 60 && !/Done:/.test($("prog").textContent); i++) await wait(200);
  ok(new RegExp("Done: 0 uploaded, " + pdfNames.length + " already there\\.$").test($("prog").textContent), "the same PDFs again: skipped before reading", $("prog").textContent);
  ok(sim.rows("ECG").length === pdfNames.length + 1, "no duplicate rows");

  /* 3. the check against the PC's files */
  const store = new Map();
  for (const f of pdfNames) { store.set(f, fs.readFileSync(path.join(SRC, f))); store.set("decoded/" + f + ".json", Buffer.from(JSON.stringify(pyOf(f)))); }
  const bad = pyOf(pdfNames[0]); bad.waveform.leads.V2[100] += 7; store.set("decoded/" + pdfNames[0] + ".json", Buffer.from(JSON.stringify(bad)));
  const fh = (n) => ({ kind: "file", name: n.split("/").pop(), getFile: async () => ({ text: async () => store.get(n).toString("utf8"), arrayBuffer: async () => { const b = store.get(n); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } }) });
  const sub = { kind: "directory", name: "decoded", entries: async function* () { for (const n of store.keys()) if (n.startsWith("decoded/")) yield [n.slice(8), fh(n)]; } };
  const top = { kind: "directory", name: "ECGDATA", entries: async function* () { for (const n of store.keys()) if (!n.includes("/")) yield [n, fh(n)]; yield ["decoded", sub]; } };
  w.showDirectoryPicker = async () => top;
  $("chk").click();
  for (let i = 0; i < 150 && !/ECGs compared/.test($("chkNote").textContent); i++) await wait(200);
  ok(new RegExp(pdfNames.length + " ECGs compared: " + (pdfNames.length - 1) + " identical, 1 different").test($("chkNote").textContent), "the check finds the one altered sample", $("chkNote").textContent);
  ok(/1 samples \(max 7 µV\)/.test($("log").textContent), "and says what differs", $("log").textContent.slice(-200));
  console.log("browser decoding: " + passed + " passed, " + failed + " failed"); process.exit(failed ? 1 : 0);
})();
