/* Builds audit/fixtures/sheet.json — the answers the browser audit's fake sheet gives —
   from tabs exported out of the registry (the Sheets API's {values:[[...]]} JSON):
     node tools/make-fixtures.js BATCH_SCANS.json COSTS.json [N]
   Every name, CAG / PTCA / IPD number, file name and person is replaced, and dates are
   moved to 2030, so the fixture holds no patient's identity. */
"use strict";
const fs = require("fs");
const path = require("path");
const [batchFile, costFile, nArg] = process.argv.slice(2);
const N = Number(nArg) || 60;
const batch = JSON.parse(fs.readFileSync(batchFile, "utf8")).values;
const head = batch[0];
const col = function (h) { return head.indexOf(h); };
let seq = 0;
function anon(row) {
  seq++;
  const fake = "Patient " + String(seq).padStart(3, "0");
  let s = JSON.stringify(row);
  const swaps = [];
  const name = row[col("Name")] || "";
  if (name) swaps.push([name, fake.toUpperCase()]);
  String(row[col("Files")] || "").split(/\s*,\s*|\n/).forEach(function (f) {
    const base = f.replace(/\.(pdf|jpe?g|png|heic)$/i, "").trim();
    if (base.length > 2) swaps.push([base, fake]);
  });
  const caseId = row[col("Case id")] || "";
  const idName = caseId.replace(/^\d{8}-\d{4}_/, "");
  if (idName.length > 2) swaps.push([idName, "Patient-" + String(seq).padStart(3, "0")]);
  // numbers that identify a patient: CAG/PTCA nos., IPD/OPD nos.
  const nums = new Set();
  (s.match(/\b\d{3,5}\s*\/\s*20\d\d\b|\b\d{4}AP\d{3,4}\b|\\"ipdOpdNo\\":\\"[^\\"]*\\"|\\"cagNo\\":\\"[^\\"]*\\"|\\"ptcaNo\\":\\"[^\\"]*\\"/g) || []).forEach(function (x) { nums.add(x); });
  swaps.sort(function (a, b) { return b[0].length - a[0].length; });
  swaps.forEach(function (w) { s = s.split(w[0]).join(w[1]); s = s.split(w[0].toLowerCase()).join(w[1]); s = s.split(w[0].toUpperCase()).join(w[1].toUpperCase()); });
  nums.forEach(function (x) {
    let y;
    if (/ipdOpdNo/.test(x)) y = '\\"ipdOpdNo\\":\\"' + (70000 + seq) + '\\"';
    else if (/cagNo/.test(x)) y = '\\"cagNo\\":\\"' + (9000 + seq) + '/2030\\"';
    else if (/ptcaNo/.test(x)) y = '\\"ptcaNo\\":\\"' + (9000 + seq) + 'AP999\\"';
    else if (/AP/.test(x)) y = (9000 + seq) + "AP999";
    else y = (9000 + seq) + "/2030";
    s = s.split(x).join(y);
  });
  // any field holding a person's name or a hospital number, wherever it sits (results, drafts, logs)
  s = s.replace(/(\\"(?:name|patientName|ipNo|ipdNo|opdNo|ipdOpdNo|uhid|mobile|phone)\\":\\")[^\\"]*/g, function (m, k) { return k + (/name/i.test(k) ? fake.toUpperCase() : String(70000 + seq)); });
  s = s.replace(/\b2026-/g, "2030-").replace(/\/26\b/g, "/30");
  const out = JSON.parse(s);
  out[col("File ids")] = "fixture-file-" + seq;
  out[col("Opened by")] = out[col("Opened by")] ? "Resident" : "";
  out[col("Saved by")] = out[col("Saved by")] ? "Resident" : "";
  out[col("Draft by")] = out[col("Draft by")] ? "Resident" : "";
  out[col("CAG No")] = out[col("CAG No")] ? (9000 + seq) + "/2030" : "";
  return out;
}
const parseJ = function (x, d) { try { return JSON.parse(x); } catch (e) { return d; } };
const raw = batch.slice(1).map(function (r) { while (r.length < head.length) r.push(""); return r; }).slice(-N);
// every word of every name the rows hold (the Name column, file names, case ids and the names Gemini read)
const nameWords = new Set();
const addWords = function (t) { String(t || "").split(/[^A-Za-z]+/).forEach(function (w) { if (w.length >= 3 && !/^(pdf|jpg|jpeg|png|heic|ptca|cag|scan|page|the|and|patient|mrs|smt|shri)$/i.test(w)) nameWords.add(w.toLowerCase()); }); };
raw.forEach(function (r) {
  addWords(r[col("Name")]); addWords(r[col("Files")]); addWords(String(r[col("Case id")]).replace(/^\d{8}-\d{4}_/, ""));
  const res = parseJ(r[col("Results")], {});
  Object.keys(res).forEach(function (k) { if (res[k] && res[k].name) addWords(res[k].name); if (res[k] && res[k].patientName) addWords(res[k].patientName); });
  const d = parseJ(r[col("Draft")], null);
  if (d && typeof d === "object") JSON.stringify(d).replace(/"(?:name|patientName)":"([^"]*)"/g, function (m, v) { addWords(v); return m; });
});
const wordRe = nameWords.size ? new RegExp("\\b(" + Array.from(nameWords).sort(function (a, b) { return b.length - a.length; }).join("|") + ")\\b", "gi") : null;
const rows = raw.map(anon).map(function (r) { return wordRe ? r.map(function (c) { return typeof c === "string" ? c.replace(wordRe, "Xxxx") : c; }) : r; });
const g = function (r, h) { return r[col(h)] || ""; };
const list = rows.map(function (r) {
  const results = parseJ(g(r, "Results"), {});
  return { caseId: g(r, "Case id"), status: g(r, "Status"), created: g(r, "Created"), updated: g(r, "Updated"), files: [g(r, "Files")], fileIds: [g(r, "File ids")],
    pages: Number(g(r, "Pages")) || 0, grouping: g(r, "Grouping"), name: g(r, "Name"), cagNo: g(r, "CAG No"), type: g(r, "Type") || "CAG",
    uploaded: g(r, "Uploaded"), scannedAt: g(r, "Scanned at"), checkedAt: g(r, "Checked at"), filesRemoved: g(r, "Files removed"),
    sheets: Object.keys(results), errors: parseJ(g(r, "Errors"), []), openedBy: g(r, "Opened by"), savedBy: g(r, "Saved by"), readBy: parseJ(g(r, "Read by"), {}),
    date: (g(r, "Created") || "").slice(0, 10) };
}).reverse();
const get = {};
rows.forEach(function (r) {
  get[g(r, "Case id")] = { found: true, caseId: g(r, "Case id"), status: g(r, "Status"), created: g(r, "Created"), updated: g(r, "Updated"), grouping: g(r, "Grouping"),
    name: g(r, "Name"), cagNo: g(r, "CAG No"), type: g(r, "Type") || "CAG", uploaded: g(r, "Uploaded"), scannedAt: g(r, "Scanned at"), checkedAt: g(r, "Checked at"),
    filesRemoved: g(r, "Files removed"), draft: parseJ(g(r, "Draft"), null), draftAt: g(r, "Draft at"), draftBy: g(r, "Draft by"), draftMs: g(r, "Draft ms"),
    pageMap: parseJ(g(r, "Page map"), []), results: parseJ(g(r, "Results"), {}), errors: parseJ(g(r, "Errors"), []), log: g(r, "Log"), models: g(r, "Models"),
    files: [{ id: g(r, "File ids"), name: "Patient.pdf", mime: "application/pdf", size: 0, url: "" }], openedBy: g(r, "Opened by"), savedBy: g(r, "Saved by"), readBy: parseJ(g(r, "Read by"), {}) };
});
let costs = [];
if (costFile) {
  const c = JSON.parse(fs.readFileSync(costFile, "utf8")).values.slice(1);
  costs = c.slice(-800).map(function (x, i) {
    while (x.length < 10) x.push("");
    return [String(x[0]).replace(/^2026-/, "2030-"), x[1], x[2] ? "case-" + (i % 97) : "", x[3] && x[1] !== "model check" ? "Patient" : x[3], x[4] && /\.pdf/i.test(x[4]) ? "Patient.pdf" : x[4], x[5], x[6], Number(x[7]) || 0, Number(x[8]) || 0, Number(x[9]) || 0];
  });
}
const out = {
  note: "Made by audit/tools/make-fixtures.js from the registry, with every name and number replaced. Used only by the browser audit's fake sheet.",
  answers: {
    batchList: { cases: list },
    batchStatus: { scheduled: true, everyMin: 10, keySet: true, last: { at: "2030-12-18 20:27:00", scanned: 3, failed: 0 } },
    costList: { rows: costs, prices: { models: { "gemini-3.8-flash": { in: 127.5, out: 765 }, "gemini-3.5-flash-lite": { in: 21.25, out: 127.5 }, "*": { in: 127.5, out: 765 } }, half: 0.5 }, since: "2030-11-19" },
    whoami: { canEdit: true, name: "Audit" }
  },
  batchGet: get
};
fs.writeFileSync(path.join(__dirname, "..", "fixtures", "sheet.json"), JSON.stringify(out));
console.log("fixture: " + list.length + " inbox cases, " + costs.length + " cost rows");
