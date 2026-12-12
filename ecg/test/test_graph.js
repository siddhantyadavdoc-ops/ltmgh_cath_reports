// 13.84: ecg.html draws the 12-lead graph from stored samples; opens from ?case= and the Graph button (jsdom, fetch and canvas mocked)
// usage: node test_graph.js <folder with a decoded *.pdf.json>
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");
const fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "../../site/ecg.html"), "utf8");
const dir = process.argv[2], jf = fs.readdirSync(dir).find((f) => /\.pdf\.json$/.test(f));
const dec = JSON.parse(fs.readFileSync(path.join(dir, jf), "utf8"));
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const row = { sha1: "a".repeat(40), name: dec.name, age: dec.age, recorded: dec.recorded, hr: 80, machine: "", status: "matched", caseId: "CAG 2026!2", cand: "" };
async function open(search) {
  const calls = [], draw = { move: 0, line: 0, text: [] };
  const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/ecg.html" + search,
    beforeParse(w) {
      w.localStorage.setItem("cag2.config.gemini.v2", JSON.stringify({ sheetUrl: "https://script.google.com/macros/s/X/exec", editKey: "k" }));
      w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, k) => k === "moveTo" ? () => draw.move++ : k === "lineTo" ? () => draw.line++ : k === "fillText" ? (s) => draw.text.push(s) : () => {}, set: () => true });
      w.Element.prototype.scrollIntoView = () => {};
      w.fetch = async (u, o) => {
        const b = JSON.parse(o.body); calls.push(b.action);
        const R = { ecgSummary: { total: 1, matched: 1, ambiguous: 0, waiting: 0, expired: 0, linked: 0 }, ecgList: { rows: [row] }, ecgForCase: { rows: [row] },
          ecgWave: { ecg: Object.assign({}, row, { measurements: dec.measurements, reading: dec.machine_reading }), fs: 500, limbSeconds: [0, 5], chestSeconds: [5, 10], leads: dec.waveform.leads } }[b.action];
        return { text: async () => JSON.stringify(Object.assign({ ok: true }, R)) };
      };
    } });
  await new Promise((r) => setTimeout(r, 800));
  return { w: dom.window, calls, draw };
}
(async () => {
  let r = await open("?case=" + encodeURIComponent("CAG 2026!2"));
  ok(r.calls.includes("ecgForCase") && r.calls.includes("ecgWave"), "?case= asks for the case's ECGs then the waveform: " + r.calls);
  ok(r.draw.line >= 12 * 2499 && r.draw.line < 12 * 2499 + 1500, "12 leads of 2,500 points drawn on top of the grid: lines " + r.draw.line);
  ["I", "aVR", "V1", "V6"].forEach((l) => ok(r.draw.text.includes(l), "lead label " + l));
  ok(r.w.document.getElementById("viewer").style.display === "block", "viewer shown");
  ok(/HR 80|QRS/.test(r.w.document.getElementById("vMeta").textContent), "measurements shown: " + r.w.document.getElementById("vMeta").textContent.slice(0, 120));
  r = await open("");
  ok(r.w.document.getElementById("viewer").style.display === "none", "no viewer without ?case=");
  const b = r.w.document.querySelector("button[data-v]"); ok(!!b, "each row has a Graph button");
  b.click(); await new Promise((x) => setTimeout(x, 400));
  ok(r.draw.line >= 12 * 2499, "Graph button draws the ECG: " + r.draw.line);
  console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
