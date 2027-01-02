/* 14.36 - how well the scanner reads, against the signed Word reports.

   node eval/score.js KEYS_DIR [--readings TAG] [--csv OUT.csv] [--errors]

   KEYS_DIR  the answer keys eval/wordkeys.js wrote (one <case>.json each).
   --registry REG.json  the saved cases, for the app's number and date checks (as in the app,
             which has the registry's list); the case being scored is left out of it.
   --readings TAG  score readings-TAG/<case>.json (eval/reread.py, new prompts or model)
             instead of what the scanner read at the time.

   The readings go through the app's own code (normalising, merge, the app's checks),
   as when an inbox case is opened, and the report that comes out is compared field by
   field with the answer key, with the accuracy log's rules (a % sign or spacing is not
   an error; a PTCA's fields filled from its CAG are left out). Also shown: the same
   readings against the typists' save (what the accuracy log has measured so far), and
   how many values only the Word files corrected. */
"use strict";
const fs = require("fs"), path = require("path");
const { loadApp } = require("./app.js");

const args = process.argv.slice(2);
const DIR = args[0], opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : "");
const TAG = opt("--readings"), CSV = opt("--csv");
if (!DIR) { console.log("usage: node eval/score.js KEYS_DIR [--registry REG.json] [--readings TAG] [--csv OUT.csv] [--errors]"); process.exit(1); }

const app = loadApp();
const REG = opt("--registry");       // eval/export_registry.py's JSON: the saved cases the app's number and date checks look at
const shared = REG ? JSON.parse(fs.readFileSync(REG, "utf8")).cases.map((c) => ({ id: c.id, ptype: c.ptype, name: c.name, cagNo: c.cagNo, ptcaNo: c.ptcaNo, ipd: c.ipd, opd: c.opd, date: c.date, acc: (function () { try { return JSON.parse(c.caseJson)._accId || ""; } catch (e) { return ""; } })() })) : [];
/* What kind of difference an error is. Only "reading" is the scanner misreading the sheet:
   "device name" = the same balloon or stent written another way (Seguro NC / Seguro, Yukon / Yukon Choice);
   "rewritten" = a field the resident rewrote or filled in Word from elsewhere (the CAG, a second LVEF). */
const BRAND = /\b(nc|choice|swift|tansei|sc|pc|aura|elite|ns)\b/g;
const words = (v) => String(v || "").toLowerCase().replace(/×/g, "x").replace(/[^a-z0-9x.]+/g, " ").replace(BRAND, " ").split(/\s+/).filter(Boolean);
function kindOf(type, e) {
  const f = e.path.replace(/\[\d+\]/g, "[]");
  if (/stents\[\]\.name|\.(pre|post|wire|guide)$|^util\.grid|balloon|stent\d/.test(f)) {
    const A = words(e.got), B = words(e.want), has = (X, Y) => Y.every((w) => X.includes(w));
    if (A.join(" ") === B.join(" ") || (A.length && B.length && (has(A, B) || has(B, A)))) return "device name";
  }
  if (f === "ptcaTo" || f === "echo.lvef2" || /^(cagr\.|cagFinding|blood2\.|cag\.finalDiagnosisExtra|proc\.targets\[\]\.stents\[\]\.site|pdiag)/.test(f) ||
      e.sect === "CAG summary (front page)" || (type === "PTCA" && e.sect === "Blood tests")) return "rewritten";
  return "reading";
}
setTimeout(() => {
  const files = fs.readdirSync(DIR).filter((f) => /\.json$/.test(f) && !f.startsWith("_")).sort();
  const T = { key: { n: 0, w: 0, a: 0 }, typ: { n: 0, w: 0, a: 0 } }, sect = {}, field = {}, rows = [], skipped = [];
  let wordOnly = 0; const kinds = { reading: 0, "device name": 0, rewritten: 0 };
  for (const f of files) {
    const K = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
    let readings = K.readings;
    if (TAG) {
      const p = path.join(DIR, "readings-" + TAG, f);
      if (!fs.existsSync(p)) { skipped.push(f + " (no readings-" + TAG + ")"); continue; }
      readings = JSON.parse(fs.readFileSync(p, "utf8")).readings;
    }
    const others = shared.filter((c) => c.acc !== "b:" + K.caseId);
    let got; try { got = app.build(K.type, readings || {}, K.caseId, others); } catch (e) { skipped.push(f + " (" + e.message + ")"); continue; }
    if (!got) { skipped.push(f + " (nothing read)"); continue; }
    const s = app.score(K.type, got, K.key), t = app.score(K.type, got, K.typist);
    [["key", s], ["typ", t]].forEach(([k, x]) => { T[k].n += x.n; T[k].w += x.w; T[k].a += x.a; });
    Object.entries(s.sect).forEach(([k, v]) => { const Q = (sect[K.type + " | " + k] = sect[K.type + " | " + k] || { n: 0, w: 0, a: 0 }); Q.n += v.n; Q.w += v.w; Q.a += v.a; });
    const typErr = {}; t.errs.forEach((e) => { typErr[e.path] = 1; });
    s.errs.forEach((e) => {
      const g = K.type + " | " + e.path.replace(/\[\d+\]/g, "[]"), F = (field[g] = field[g] || { n: 0, ex: [] });
      F.n++; if (F.ex.length < 3) F.ex.push((e.got || "(empty)") + " → " + (e.want || "(empty)"));
      if (!typErr[e.path]) wordOnly++;
      e.kind = kindOf(K.type, e); kinds[e.kind]++;
    });
    rows.push({ f, type: K.type, signedBy: K.signedBy, ...s });
  }
  const pct = (x) => (x.n ? (100 * (x.w + x.a) / x.n).toFixed(1) : "0.0") + "%";
  console.log("Readings: " + (TAG ? "readings-" + TAG : "as read at the time") + ". Cases: " + rows.length + " (" + rows.filter((r) => r.type === "CAG").length + " CAG, " + rows.filter((r) => r.type === "PTCA").length + " PTCA)");
  console.log("Against the signed Word reports: " + T.key.n + " fields, " + T.key.w + " wrong, " + T.key.a + " missed = " + pct(T.key) + " in error");
  console.log("Against the typists' save:       " + T.typ.n + " fields, " + T.typ.w + " wrong, " + T.typ.a + " missed = " + pct(T.typ) + " in error");
  console.log("Errors only the Word files caught: " + wordOnly);
  console.log("Of the errors against the signed reports: " + kinds.reading + " misreadings, " + kinds["device name"] + " device names written another way, " + kinds.rewritten + " fields rewritten or filled in Word");
  console.log("Misreadings alone: " + (100 * kinds.reading / T.key.n).toFixed(1) + "% of fields");
  console.log("\nPer section, worst first (fields, wrong, missed, error %)");
  Object.entries(sect).sort((a, b) => (b[1].w + b[1].a) / b[1].n - (a[1].w + a[1].a) / a[1].n).forEach(([k, v]) => { if (v.w + v.a) console.log("  " + k.padEnd(58) + String(v.n).padStart(5) + String(v.w).padStart(5) + String(v.a).padStart(5) + "  " + pct(v).padStart(6)); });
  console.log("\nFields wrong most often");
  Object.entries(field).sort((a, b) => b[1].n - a[1].n).slice(0, 30).forEach(([k, v]) => console.log("  " + String(v.n).padStart(3) + "  " + k.padEnd(50) + v.ex.join("; ").slice(0, 110)));
  if (skipped.length) console.log("\nSkipped " + skipped.length + ": " + skipped.join("; "));
  if (args.includes("--errors")) rows.forEach((r) => { if (r.errs.length) console.log("\n" + r.f + "\n" + r.errs.map((e) => "  " + e.path + ": " + (e.got || "(empty)") + " → " + (e.want || "(empty)")).join("\n")); });
  if (CSV) {
    const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const lines = ["case,type,section,field,kind,scanner read,signed report"];
    rows.forEach((r) => r.errs.forEach((e) => lines.push([r.f.replace(/\.json$/, ""), r.type, e.sect, e.path, e.kind, e.got, e.want].map(q).join(","))));
    fs.writeFileSync(CSV, lines.join("\n")); console.log("\nWritten " + CSV);
  }
  process.exit(0);
}, 400);
