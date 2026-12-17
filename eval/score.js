/* 13.98 — the accuracy test set: scores what the scanner read against the doctor-checked answers.

   node eval/score.js CASES_DIR [--readings TAG] [--all] [--out FILE.csv]

   CASES_DIR holds one folder per test case, as in "Cath Scan Training Data"
   (b_<date>_<name>/labels.json, plus the page files). Each case's answer key
   is labels.json "final" — used only when labels.json "verified" names the
   doctor who ticked "I checked every field against the paper" (--all scores
   unverified cases too, for trying the script out; those numbers mean little).

   What is scored: by default the readings the scanner gave at the time
   (labels.json "readings"); with --readings TAG, the readings that
   eval/reread.py wrote to readings-TAG.json in each case folder, read again
   with new prompts or another model. Either way the readings go through the
   app's own code (site/index.html, loaded in jsdom: normalising, the merge,
   the app's own checks) exactly as when an inbox case is opened, and the
   report that comes out is compared field by field with the answer key, with
   the app's own rules (accLeaves / accFmt / accSectionOf: a % sign or spacing
   is not an error, bookkeeping fields are left out). A PTCA's fields that the
   app fills from its CAG (bloods, echo, ...) are left out, as in the
   accuracy log.

   Prints per section and per case: fields, wrong (a value the answer key
   differs from), missed (empty where the key has a value), and the error %. */
"use strict";
const fs = require("fs"), path = require("path");
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");

const args = process.argv.slice(2);
const DIR = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--readings" && args[args.indexOf(a) - 1] !== "--out");
const TAG = args.includes("--readings") ? args[args.indexOf("--readings") + 1] : "";
const OUT = args.includes("--out") ? args[args.indexOf("--out") + 1] : "";
const ALL = args.includes("--all");
if (!DIR) { console.log("usage: node eval/score.js CASES_DIR [--readings TAG] [--all] [--out FILE.csv]"); process.exit(1); }

const APP = path.join(__dirname, "..", "site", "index.html");
const dom = new JSDOM(fs.readFileSync(APP, "utf8"), {
  runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/index.html",
  beforeParse(w) {
    w.fetch = async () => { throw new Error("offline (eval)"); };
    w.alert = () => {}; w.confirm = () => true; w.prompt = () => "";
    w.scrollTo = () => {};
  }
});
const w = dom.window;
const run = (expr) => w.eval(expr);

/* the readings → the report as scanned, as the app builds it for an inbox case */
w.__evalBuild = function (type, results) {
  return run(`(function (type, results) {
    const keep = { res: S.res, readBy: S.readBy, readThink: S.readThink, readPath: S.readPath, batchCase: S.batchCase, accBatchId: S.accBatchId };
    try {
      S.readBy = {}; S.readThink = {}; S.readPath = {}; S.accBatchId = "";
      if (type === "PTCA") return ptcaFromReadings({ caseId: "eval", results: results });
      S.res = { p1: null, a1: null, a2: null, a3: null, d1: null };
      S.batchCase = { caseId: "eval", type: "CAG", files: [], pageMap: [], pages: [], errors: [] };
      Object.keys(results).forEach(function (s) {
        if (s.charAt(0) === "_" || !results[s]) return;
        const raw = JSON.parse(JSON.stringify(results[s]));
        if (s === "d") S.res.d1 = normalizeDiagramResult(raw);
        else if (/^(p1|a1|a2|a3)$/.test(s)) S.res[s] = normalizeOperators(normalizeTgLdl(normalizeLesions(raw)));
      });
      const have = SLOTS.filter(function (sl) { return S.res[sl.slot]; });
      return have.length ? cagMergeOf(have).D : null;
    } finally { Object.assign(S, keep); }
  })`)(type, results);
};

function score(type, scanned, gold) {
  const A = run("accLeaves")(JSON.parse(JSON.stringify(scanned || {})), "", {});
  const B = run("accLeaves")(JSON.parse(JSON.stringify(gold || {})), "", {});
  const fmt = run("accFmt"), sectOf = run("accSectionOf"), cagFilled = run("ACC_CAG_FILLED");
  const keys = Object.keys(A).concat(Object.keys(B).filter((k) => !(k in A)));
  const sect = {}, errs = [];
  let n = 0, wr = 0, mi = 0;
  keys.forEach((k) => {
    const top = k.split(/[.[]/)[0];
    if (type === "PTCA" && cagFilled.test(top)) return;
    const x = A[k] || "", y = B[k] || "";
    const sc = sectOf(type, k), Q = (sect[sc] = sect[sc] || { n: 0, w: 0, a: 0 });
    n++; Q.n++;
    if (x === y || fmt(x) === fmt(y)) return;
    if (y && !x) { mi++; Q.a++; } else { wr++; Q.w++; }
    errs.push(k + ": " + (x || "(empty)").slice(0, 60) + " → " + (y || "(empty)").slice(0, 60));
  });
  return { n, w: wr, a: mi, sect, errs };
}

setTimeout(() => {
  const cases = fs.readdirSync(DIR).filter((d) => fs.existsSync(path.join(DIR, d, "labels.json"))).sort();
  const tot = { n: 0, w: 0, a: 0 }, bySect = {}, rows = [], skipped = [];
  for (const c of cases) {
    const L = JSON.parse(fs.readFileSync(path.join(DIR, c, "labels.json"), "utf8"));
    if (!L.final) { skipped.push(c + " (no saved report)"); continue; }
    if (!L.verified && !ALL) { skipped.push(c + " (not checked in full by a doctor)"); continue; }
    let readings = L.readings;
    if (TAG) {
      const f = path.join(DIR, c, "readings-" + TAG + ".json");
      if (!fs.existsSync(f)) { skipped.push(c + " (no readings-" + TAG + ".json)"); continue; }
      readings = JSON.parse(fs.readFileSync(f, "utf8")).readings;
    }
    const type = L.type === "PTCA" ? "PTCA" : "CAG";
    let built;
    try { built = w.__evalBuild(type, readings || {}); } catch (e) { skipped.push(c + " (could not build: " + e.message + ")"); continue; }
    if (!built) { skipped.push(c + " (nothing read)"); continue; }
    const s = score(type, built, L.final);
    tot.n += s.n; tot.w += s.w; tot.a += s.a;
    Object.entries(s.sect).forEach(([k, v]) => { const key = type + " | " + k, Q = (bySect[key] = bySect[key] || { n: 0, w: 0, a: 0 }); Q.n += v.n; Q.w += v.w; Q.a += v.a; });
    rows.push({ c, type, verified: L.verified || "", ...s });
  }
  const pct = (x) => (x.n ? (100 * (x.w + x.a) / x.n).toFixed(1) : "0.0") + "%";
  console.log("Readings: " + (TAG ? "readings-" + TAG + ".json" : "as read at the time (labels.json)") + "   Cases scored: " + rows.length + (ALL ? "  (--all: unverified answer keys included)" : ""));
  console.log("\nPer case");
  rows.forEach((r) => console.log("  " + r.c.padEnd(48) + r.type.padEnd(5) + String(r.n).padStart(5) + " fields " + String(r.w).padStart(3) + " wrong " + String(r.a).padStart(3) + " missed  " + pct(r).padStart(6)));
  console.log("\nPer section (worst first)");
  Object.entries(bySect).sort((a, b) => (b[1].w + b[1].a) / b[1].n - (a[1].w + a[1].a) / a[1].n).forEach(([k, v]) =>
    console.log("  " + k.padEnd(60) + String(v.n).padStart(5) + String(v.w).padStart(5) + String(v.a).padStart(5) + "  " + pct(v).padStart(6)));
  console.log("\nTOTAL " + tot.n + " fields, " + tot.w + " wrong, " + tot.a + " missed: " + pct(tot) + " of fields in error");
  if (skipped.length) console.log("\nSkipped " + skipped.length + ":\n  " + skipped.join("\n  "));
  if (args.includes("--errors")) rows.forEach((r) => { if (r.errs.length) console.log("\n" + r.c + "\n  " + r.errs.join("\n  ")); });
  if (OUT) {
    const esc = (v) => '"' + String(v).replace(/"/g, '""') + '"';
    const lines = [["case", "type", "verified", "fields", "wrong", "missed", "errors"].join(",")]
      .concat(rows.map((r) => [r.c, r.type, r.verified, r.n, r.w, r.a, r.errs.join("\n")].map(esc).join(",")));
    fs.writeFileSync(OUT, lines.join("\n"));
    console.log("\nWritten " + OUT);
  }
  process.exit(0);
}, 400);
