/* 14.36 - answer keys from the residents' signed Word reports.

   node eval/wordkeys.js REG.json WORD_DIR OUT_DIR

   REG.json  the registry, made by eval/export_registry.py from the Sheet downloaded
             as .xlsx: every saved case (its Case JSON) and every inbox scan (its readings).
   WORD_DIR  the corrected Word files (.docx), in any sub-folders.
   OUT_DIR   one <case>.json per Word file that matched a scanned case:
             { type, caseId, file, signedBy, readings, typist, key, word: [...], keptTick: [...], dropped: [...] }

   The Word file is read and compared with the saved case by the app's own code
   (wcReadFile / wcFind / wcCompare), so a value counts as changed in Word exactly when
   the app would put it in the registry. The answer key is the saved case with those
   changes, except:
   - ticked fields (valves, RWMA, diagnosis and risk-factor boxes, checklist, lesion
     character, dominance, TIMI, type, segment, and every yes/no box): the ticked report
     wins over Word prose, which is sometimes copied from another report (Siddhant,
     2 Jan 2027: "trust the ticked report more"); logged in keptTick;
   - TLC written as 12,000 over a higher reading: a deliberate edit, not a misreading
     (29 Dec trial); logged in dropped.
   Files the app would leave for a person (no sure match) are listed and left out. */
"use strict";
const fs = require("fs"), path = require("path");
const { loadApp } = require("./app.js");

const [REG, WDIR, OUT] = process.argv.slice(2);
if (!OUT) { console.log("usage: node eval/wordkeys.js REG.json WORD_DIR OUT_DIR"); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

const TICK = /^(valves|rwma|dx|rf|past|checklist)\.|\.(chars|dominance|timi|type|segment)(\[|\.|$)|\.(involved|normal|originNormal)$/;
const reg = JSON.parse(fs.readFileSync(REG, "utf8"));
const batchById = {}; reg.batch.forEach((b) => { batchById[b.caseId] = b; });

function docxFiles(d) { return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? docxFiles(path.join(d, e.name)) : /\.docx$/i.test(e.name) && !e.name.startsWith("~$") ? [path.join(d, e.name)] : []); }

(async () => {
  const app = loadApp(), w = app.w, run = app.run;
  await new Promise((r) => setTimeout(r, 400));
  const cases = reg.cases.map((c) => Object.assign({}, c));
  const wcReadFile = run("wcReadFile"), wcFind = run("wcFind"), wcCompare = run("wcCompare"), wcWith = run("wcWith");
  const files = docxFiles(WDIR);
  const out = { matched: 0, noScan: 0, unsure: 0, failed: 0, changes: 0, keptTick: 0, dropped: 0 }, skipped = [];
  const seen = {};
  for (const fp of files) {
    const fn = path.basename(fp);
    let f;
    try { f = await wcReadFile(new w.Uint8Array(fs.readFileSync(fp)), fn); } catch (e) { out.failed++; skipped.push(fn + ": " + e.message); continue; }
    const m = wcFind(f, cases);
    if (!m.pick) { out.unsure++; skipped.push(fn + ": no sure match (a person picks in the app)"); continue; }
    const c = m.pick, obj = JSON.parse(c.caseJson), acc = String(obj._accId || "");
    const b = acc.indexOf("b:") === 0 ? batchById[acc.slice(2)] : null;
    if (!b) { out.noScan++; skipped.push(fn + ": case " + (c.cagNo || c.ptcaNo) + " was not scanned from the inbox"); continue; }
    let res; try { res = JSON.parse(b.results); } catch (e) { out.failed++; continue; }
    const r = wcCompare(f, c.ptype, obj);
    let key = JSON.parse(JSON.stringify(obj));
    const word = [], keptTick = [], dropped = [];
    r.changes.forEach((ch) => {
      const row = { path: ch.path, typed: ch.was == null ? "" : ch.was, word: ch.now == null ? "" : ch.now };
      if (typeof ch.was === "boolean" || typeof ch.now === "boolean" || TICK.test(ch.path)) { keptTick.push(row); return; }
      if (/^blood\.tlc/.test(ch.path) && /^12,?000$/.test(String(ch.now).trim()) && String(ch.was).replace(/\D/g, "") !== "12000") { dropped.push(Object.assign(row, { why: "TLC written as 12,000" })); return; }
      key = wcWith(key, ch.p, ch.now); word.push(row);
    });
    const id = b.caseId;
    if (seen[id]) { skipped.push(fn + ": a second Word file of " + id + " (the later one is kept)"); }
    seen[id] = 1;
    fs.writeFileSync(path.join(OUT, id.replace(/[^\w.-]+/g, "_") + ".json"), JSON.stringify({ type: c.ptype, caseId: id, file: fn, signedBy: (f.signed && f.signed.name) || "", readings: res, typist: obj, key: JSON.parse(JSON.stringify(key)), word, keptTick, dropped, left: r.left.length }, null, 1));
    out.matched++; out.changes += word.length; out.keptTick += keptTick.length; out.dropped += dropped.length;
  }
  console.log(files.length + " Word files: " + out.matched + " answer keys written, " + out.noScan + " cases not scanned from the inbox, " + out.unsure + " without a sure match, " + out.failed + " unreadable");
  console.log("Word changes taken: " + out.changes + "; ticked fields kept over Word: " + out.keptTick + "; deliberate edits left out: " + out.dropped);
  fs.writeFileSync(path.join(OUT, "_skipped.txt"), skipped.join("\n"));
  process.exit(0);
})();
