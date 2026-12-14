// 13.86: the offline folder — batch download, graphs from the folder, offline search (jsdom; fake folder; fetch mocked)
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");
const fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "../../site/ecg.html"), "utf8");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
/* an in-memory folder with the File System Access API's shape */
function fakeDir(name) {
  const files = new Map(), dirs = new Map();
  const nf = () => Object.assign(new Error("not found"), { name: "NotFoundError" });
  return { name, files, dirs,
    async getFileHandle(n, o) { if (!files.has(n)) { if (!(o && o.create)) throw nf(); files.set(n, Buffer.alloc(0)); }
      return { name: n, async getFile() { const b = files.get(n); return { text: async () => Buffer.from(b).toString("utf8"), arrayBuffer: async () => b }; },
        async createWritable() { let acc = []; return { async write(d) { acc.push(typeof d === "string" ? Buffer.from(d) : Buffer.from(d)); }, async close() { files.set(n, Buffer.concat(acc)); } }; } }; },
    async getDirectoryHandle(n, o) { if (!dirs.has(n)) { if (!(o && o.create)) throw nf(); dirs.set(n, fakeDir(n)); } return dirs.get(n); } };
}
const mkRow = (i, extra) => Object.assign({ sha1: String(i).padStart(40, "0"), name: "PATIENT " + i, age: 50, recorded: "2026-12-" + String(1 + (i % 9)).padStart(2, "0") + " 08:00:00", hr: 70, machine: "", status: "waiting", caseId: "", cand: "", pdf: i % 2 ? "https://drive.google.com/file/d/p" + i + "/view" : "" }, extra || {});
const rows = Array.from({ length: 10 }, (_, i) => mkRow(i + 1));
rows[2] = mkRow(3, { name: "ZEBRA FINCH", status: "matched", caseId: "PTCA 2026!2", case: { name: "ZEBRA FINCH", type: "PTCA", ipd: "IPD-5512", opd: "OPD-9", cag: "2300/2026", ptca: "P-77" } });
(async () => {
  const calls = []; let down = false; const root = fakeDir("ECG offline");
  const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/ecg.html",
    beforeParse(w) {
      w.localStorage.setItem("cag2.config.gemini.v2", JSON.stringify({ sheetUrl: "https://script.google.com/macros/s/X/exec", editKey: "k" }));
      w.confirm = () => true; w.alert = () => {};
      w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
      w.showDirectoryPicker = async () => root;
      w.fetch = async (u, o) => {
        const b = JSON.parse(o.body); calls.push(b);
        if (down) throw new TypeError("network");
        const wave = (sha) => ({ sha1: sha, ecg: Object.assign({}, rows.find((r) => r.sha1 === sha), { measurements: {}, reading: [] }), fs: 500, limbSeconds: [0, 5], chestSeconds: [5, 10], leads: { I: [1, 2, 3] } });
        const R = { ecgSummary: { total: 10, stored: 10, deleted: 0, matched: 1, linked: 0, ambiguous: 0, waiting: 9, expired: 0 },
          ecgList: { rows: rows.slice(b.offset || 0, (b.offset || 0) + (b.limit || 100)), total: 10, more: (b.offset || 0) + (b.limit || 100) < 10 },
          ecgWaves: { waves: (b.sha1s || []).map(wave), missing: [] }, ecgWave: wave(b.sha1), ecgPdf: { name: "x.pdf", pdfB64: Buffer.from("%PDF-test").toString("base64") } }[b.action] || {};
        return { text: async () => JSON.stringify(Object.assign({ ok: true }, R)) };
      };
    } });
  const d = dom.window.document, $ = (id) => d.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(500);
  ok($("oDown").disabled, "download disabled before a folder is connected");
  $("oConnect").click(); await wait(200);
  ok(!$("oDown").disabled && /Connected: folder “ECG offline”/.test($("oNote").textContent), "folder connected: " + $("oNote").textContent);
  calls.length = 0; $("oDown").click(); await wait(1200);
  const wcalls = calls.filter((c) => c.action === "ecgWaves"); ok(wcalls.length === 2 && wcalls[0].sha1s.length === 8 && wcalls[1].sha1s.length === 2, "10 ECGs fetched in batches of 8 and 2: " + wcalls.map((c) => c.sha1s.length));
  const wd = root.dirs.get("waveforms"), pd = root.dirs.get("pdf");
  ok(wd && wd.files.size === 10, "10 waveform files written: " + (wd && wd.files.size));
  ok(JSON.parse(wd.files.get(rows[0].sha1 + ".json")).leads.I.length === 3, "a waveform file holds the samples");
  ok(pd && pd.files.size === 5 && /%PDF/.test(pd.files.get(rows[0].sha1 + ".pdf")), "the 5 ECGs that still have a PDF got it: " + (pd && pd.files.size));
  const idx = JSON.parse(root.files.get("index.json")); ok(idx.length === 10 && idx.find((x) => x.name === "ZEBRA FINCH").case.ipd === "IPD-5512", "index.json lists all with case info");
  const csv = Buffer.from(root.files.get("index.csv")).toString(); ok(/^recorded,name,age,hr,status,case,ipd,opd,cag,ptca/.test(csv) && /IPD-5512/.test(csv) && csv.split("\r\n").length === 11, "index.csv for people: " + csv.split("\r\n")[0]);
  ok(/Done in/.test($("oNote").textContent) && /10 new waveforms/.test($("oNote").textContent), "summary: " + $("oNote").textContent);
  calls.length = 0; $("oDown").click(); await wait(800);
  ok(!calls.some((c) => c.action === "ecgWaves" || c.action === "ecgPdf"), "a second run downloads nothing again: " + calls.map((c) => c.action));
  ok(/0 new waveforms/.test($("oNote").textContent), "second run says 0 new");
  // graph from the offline folder: no registry call for the waveform
  calls.length = 0; d.querySelector("button[data-v]").click(); await wait(400);
  ok(!calls.some((c) => c.action === "ecgWave") && /offline folder/.test($("vNote").textContent) && / ms/.test($("vNote").textContent), "graph read from the offline folder, time shown: " + $("vNote").textContent);
  // not in the folder: falls back to the registry
  root.dirs.get("waveforms").files.delete(rows[0].sha1 + ".json"); dom.window.eval("WAVES.clear()");
  calls.length = 0; d.querySelector("button[data-v]").click(); await wait(400);
  ok(calls.some((c) => c.action === "ecgWave") && /registry/.test($("vNote").textContent), "missing in the folder → the registry: " + $("vNote").textContent);
  // registry down: search the offline copy
  down = true; $("sq").value = "zebra"; $("search").click(); await wait(500);
  ok($("tbl").tBodies[0].rows.length === 1 && /ZEBRA/.test($("tbl").tBodies[0].textContent) && /offline copy/.test($("sumLine").textContent), "offline search by name: " + $("sumLine").textContent);
  $("sq").value = ""; $("snum").value = "5512"; $("search").click(); await wait(400);
  ok($("tbl").tBodies[0].rows.length === 1, "offline search by IPD number");
  $("snum").value = ""; $("sfrom").value = "2026-12-02"; $("sto").value = "2026-12-03"; $("search").click(); await wait(400);
  ok($("tbl").tBodies[0].rows.length >= 2 && Array.from($("tbl").tBodies[0].rows).every((r) => /^[23] Dec 2026/.test(r.cells[0].textContent)), "offline search by date range");
  $("sfrom").value = ""; $("sto").value = ""; $("flt").value = "matched"; $("search").click(); await wait(400);
  ok($("tbl").tBodies[0].rows.length === 1, "offline search by status");
  console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
