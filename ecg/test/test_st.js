/* stLevels (ecg.html) against the offline analysis (Python) on real decoded ECGs */
"use strict";
const fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "../../site/ecg.html"), "utf8");
const code = html.slice(html.indexOf("function median"), html.indexOf("/* ---------- reading the folder"));
const LEADS = ["I","II","III","aVR","aVL","aVF","V1","V2","V3","V4","V5","V6"];
const { stLevels } = new Function("LEADS", code + "; return { stLevels };")(LEADS);
const dir = process.argv[2], ref = process.argv[3];
const refRows = fs.readFileSync(ref, "utf8").trim().split("\n"); const head = refRows[0].split(",");
let worst = 0, n = 0, fail = 0;
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".pdf.json"))) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); const stem = f.replace(".pdf.json", "");
  const row = refRows.find((r) => r.startsWith(stem + ",")); if (!row) { console.log("no reference for", stem); continue; }
  const cells = row.split(","), got = stLevels(d);
  LEADS.forEach((l) => { const want = Number(cells[head.indexOf("ST_" + l)]); const g = got[l];
    if (g === undefined) { if (!isNaN(want)) { fail++; console.log(stem, l, "missing; want", want); } return; }
    const diff = Math.abs(g - want); worst = Math.max(worst, diff); n++; if (diff > 0.02) { fail++; console.log(stem, l, "got", g.toFixed(3), "want", want.toFixed(3)); } });
}
console.log("leads compared:", n, " worst difference (mV):", worst.toFixed(4), " beyond 0.02 mV:", fail);
process.exit(fail ? 1 : 0);
