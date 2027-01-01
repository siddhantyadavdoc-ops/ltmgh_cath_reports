/* Made-up patients in the real sheet scripts (Code, ECG, Films, Patient), for the tests beside this file. */
"use strict";
const path = require("path"), crypto = require("crypto");
const REPO = path.join(__dirname, "../.."), { makeSim } = require(path.join(REPO, "echo/test/gas_sim.js"));
module.exports = () => {
  const sim = makeSim({ now: Date.parse("2026-12-20T05:00:00Z"), props: { EDIT_KEY: "edit" } }), G = sim.sandbox;
  Object.assign(G.Utilities, { DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, computeDigest: (a, t) => sim.toSigned(crypto.createHash("sha256").update(t, "utf8").digest()) }); G.SpreadsheetApp.flush = G.SpreadsheetApp.flush || (() => {});
  ["Code", "ECG", "Films", "Patient"].forEach((f) => sim.load(path.join(REPO, "apps-script", f + ".gs")));
  const cs = G.CacheService.getScriptCache(); G.CacheService.getScriptCache = () => Object.assign({}, cs, { getAll: (ks) => { const o = {}; ks.forEach((k) => { const v = cs.get(k); if (v != null) o[k] = v; }); return o; }, putAll: (o, s) => Object.keys(o).forEach((k) => cs.put(k, o[k], s)) });
  /* the stand-in sheet knows no links on text: names are kept with theirs, per tab and row */
  const links = {}, read = { cells: 0 }; let writes = 0;
  G.SpreadsheetApp.newRichTextValue = () => { const o = { t: "", u: null }, b = { setText: (t) => { o.t = t; return b; }, setLinkUrl: (u) => { o.u = u; return b; }, build: () => ({ getText: () => o.t, getLinkUrl: () => o.u }) }; return b; };
  const rich = (sh) => { if (sh.rich) return sh; sh.rich = true; const get = sh.getRange;
    sh.getRange = (r, c, n, m) => { const g = get(r, c, n, m), gv = g.getValues; g.getValues = () => { read.cells += (n || 1) * (m || 1); return gv(); };
      g.getRichTextValues = () => g.getValues().map((row, i) => row.map((v) => (typeof v === "string" ? { getText: () => v, getLinkUrl: () => links[sh.getName() + "!" + (r + i)] || null } : null)));
      g.setRichTextValue = (v) => { writes++; g.setValue(v.getText()); links[sh.getName() + "!" + r] = v.getLinkUrl(); return g; }; return g; }; return sh; };
  const cag = G.sheet("CAG 2026", ["Date", "CAG No", "Name", "Age", "Sex", "IPD/OPD No", "Clinical Diagnosis", "Vessel disease"]), pt = G.sheet("PTCA 2026", ["Date", "PTCA No", "CAG No", "Name", "Age", "Sex", "IPD/OPD No", "Clinical Diagnosis", "Utilization sheet image"]);
  const ss = G.SpreadsheetApp.getActiveSpreadsheet(), sheets = ss.getSheets, by = ss.getSheetByName;
  ss.getSheets = () => sheets().map(rich); ss.getSheetByName = (n) => { const s = by(n); return s && rich(s); };
  [["01/12/2026", "9101/2026", "ASHA TESTCASE", "58", "F", "", "CAD, AWMI (30/11/26)", "SVD"],          // row 2: CAG, then PTCA; one ECG, two films
   ["02/12/2026", "9102/2026", "RAVI SAMPLEWALA", "61", "M", "", "CAD, UA", "DVD"],                     // row 3: a film waiting to be checked
   ["03/12/2026", "9103/2026", "KIRAN NOTHINGYET", "47", "M", "", "CAD, UA", "DVD"]].forEach((r) => cag.appendRow(r));
  pt.appendRow(["05/12/2026", "9150AP501", "9101/2026", "ASHA TESTCASE", "58", "F", "", "CAD, AWMI (30/11/26)", "https://drive.google.com/file/d/UTIL/view"]);
  const ask = (app, action, p) => JSON.parse(G.doPost({ parameter: app ? { app } : {}, postData: { contents: JSON.stringify(Object.assign({ action, key: "edit" }, p || {})) } }).getContent());
  const film = (action, p) => ask("films", action, Object.assign({ token: "a".repeat(64), pc: "Test PC" }, p));
  const code = film("filmPing", { info: { v: 4, cases: 4, toCopy: 0, toList: 0, drive: "ok", freeGB: 900 } }).code;
  const id = (n) => String(n).padStart(20, "0"), sha = (s) => crypto.createHash("sha1").update(s).digest("hex");
  const study = (n, no, name, date) => film("filmStudies", { studies: [{ id: id(n), folder: "CATH_" + no.replace(/\//g, "_"), pid: "CATH/" + no, name, date, mb: 30, copied: true, runs: [{ k: id(n * 10 + 1), n: 1, d: "Left Coronary 15 fps", a: -31, b: 24, f: 45, r: 15 }] }] });
  const ecg = (name, rec) => { const s = sha(name + rec); const r = ask("ecg", "ecgUpload", { sha1: s, stem: name, pdfB64: Buffer.from("%PDF-test " + name).toString("base64"), st: { I: 0.01 },
    decoded: { source: name + ".pdf", kind: "pdf", recorded: rec, machine_id: "3600555", name, age: "", measurements: { hr_bpm: "80", pr_ms: "160", qrs_ms: "90", qt_ms: "380", qtc_ms: "420", p_axis: "50", qrs_axis: "40", t_axis: "30" }, machine_reading: ["Normal ECG"], waveform: { fs: 500, leads: Object.fromEntries(["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"].map((l, i) => [l, Array.from({ length: 5000 }, (_, k) => Math.round(((k % 400) > 180 && (k % 400) < 200 ? 0.9 : 0.05) * (i % 3 ? 1 : -0.6) * 1000) / 1000)])) }, problems: [] } }); return Object.assign({ sha: s }, r); };
  return { sim, G, cag, pt, ask, film, study, ecg, id, sha, code, links, read, get writes() { return writes; }, who: (q, key) => ask("patient", "", Object.assign(key === undefined ? {} : { key }, q)),
    allow: () => film("filmPc", { code, allow: true }) };
};
