#!/usr/bin/env node
/* The app's independent auditor.
     node audit/run.js [--no-browser] [--no-crawl] [--shots DIR] [--label NAME]
   Reads the code in site/ and apps-script/, opens the app in Chrome against a fake sheet
   (audit/fixtures/sheet.json), and takes real-use numbers from audit/data/registry-snapshot.json
   (made by lib/registry.js from the registry's Costs, Scan accuracy and Batch scans tabs).
   Writes audit/out/<label>.json and audit/out/<label>.md: every issue found, the measured numbers,
   and a score out of 10 for speed, efficiency, ease of use, clarity, accuracy, interface
   simplicity, aesthetics and cost per scan. Nothing it does reaches Google or the sheet. */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const args = process.argv.slice(2);
const flag = function (f) { return args.indexOf(f) >= 0; };
const val = function (f, d) { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };
const S = require("./lib/score.js");

async function main() {
  const label = val("--label", "audit");
  const stat = require("./lib/static.js").run(ROOT);
  const snap = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "registry-snapshot.json"), "utf8"));
  let br = null;
  if (!flag("--no-browser")) {
    const shots = val("--shots", null);
    if (shots) fs.mkdirSync(shots, { recursive: true });
    br = await require("./lib/browser.js").run({ root: ROOT, fixtures: path.join(__dirname, "fixtures", "sheet.json"), shots, crawl: !flag("--no-crawl"), maxButtons: 40 });
  }
  const issues = stat.issues.concat(br ? br.issues : []);
  const html = fs.readFileSync(path.join(ROOT, "site", "index.html"), "utf8");
  const appVersion = (/const APP_VERSION = "([\d.]+)"/.exec(html) || [])[1] || "?";

  // claims the app makes on screen that the registry contradicts
  const misleading = [];
  if (/REQUESTS \(FREE TIER\)/.test(html) && snap.costs.shareByPath.readNightQueue > 0.5) {
    misleading.push("free tier");
    issues.push({ id: "claim:free-tier", factor: "clarity", severity: "minor", title: "\u201cREQUESTS (FREE TIER) 0/15 per min\u201d banner is out of date",
      detail: "The scans now go on a paid key through the half-price night queue (" + Math.round(snap.costs.shareByPath.readNightQueue * 100) + "% of spend); the free-tier per-minute counters it shows on the scan and check pages no longer mean anything.", where: "site/index.html render()" });
  }
  // real-use findings from the registry
  const C = snap.costs, A = snap.accuracy, I = snap.inbox;
  issues.push({ id: "use:thinking", factor: "cost", severity: "major", title: Math.round(C.share.thinking * 100) + "% of Gemini spend is the model's thinking, not reading",
    detail: "Each page read uses ~" + C.perPageRead.inTokens + " tokens in, ~" + Math.round(C.perPageRead.thinkTokens) + " thinking and ~" + C.perPageRead.answerTokens + " answer. Thinking is billed at the output rate (6\u00d7 input). The sheet is set to \u201cmedium\u201d.", where: "registry Costs tab" });
  issues.push({ id: "use:backlog", factor: "ease", severity: "major", title: I.waitingToBeChecked + " of " + I.casesSince1Dec + " cases scanned since 1 Dec are still waiting to be checked",
    detail: Math.round(I.waitingShare * 100) + "% of the month's scans have not been opened and saved by a resident.", where: "registry Batch scans tab" });
  issues.push({ id: "use:labels", factor: "accuracy", severity: "major", title: Math.round(A.savedWithNoChangeShare * 100) + "% of cases since 5 Dec were saved with no change at all",
    detail: "Most were saved by clicking \u201clooked right\u201d, including on fields the scan marked \u201c?\u201d, so the accuracy log can no longer tell how accurate the scans are. Honest corrections (2\u20134 Dec) found " + (A.errorsPerCase).toFixed(1) + " fixes per case.", where: "registry Scan accuracy tab" });
  issues.push({ id: "use:warnings", factor: "ease", severity: "minor", title: Math.round(I.warningShare * 100) + "% of scanned cases arrive with a warning to resolve",
    detail: "Most are \u201cthe proforma has no CAG number \u2014 taken from the diagram\u201d and \u201cthe PTCA numbers on the sheets disagree\u201d.", where: "registry Batch scans tab" });
  A.hotSpots.slice(0, 3).forEach(function (h) {
    issues.push({ id: "use:hotspot:" + h.section, factor: "accuracy", severity: "minor", title: "\u201c" + h.section + "\u201d: " + (h.rate * 100).toFixed(0) + "% of scanned values needed a fix",
      detail: "Over " + h.fields + " fields on 2\u20134 Dec.", where: "registry Scan accuracy tab" });
  });

  const idx = stat.pages.find(function (p) { return p.file === "site/index.html"; });
  const M = {
    turnaroundMin: I.turnaroundMinMedian,
    inrPerScan: C.inrPerScanMedian,
    thinkingShare: C.share.thinking,
    tokensPerScan: C.tokensPerScanMedian,
    gzipKB: Math.round(idx.gzipBytes / 1024),
    codeSmells: (idx.duplicateFunctions || 0) + (idx.longFunctions || 0) + (stat.script.duplicateFunctions || 0),
    waitingShare: I.waitingShare,
    warningShare: I.warningShare,
    fieldErrorRate: A.fieldErrorRate,
    savedNoChangeShare: A.savedWithNoChangeShare,
    misleadingLabels: misleading.length,
    criticalBugs: issues.filter(function (i) { return i.severity === "critical" && i.factor === "accuracy"; }).length,
    majorBugs: issues.filter(function (i) { return i.severity === "major" && i.factor === "accuracy" && !/^use:/.test(i.id); }).length
  };
  if (br) {
    const P = br.viewports.phone, PC = br.viewports.pc;
    const pages = Object.keys(P.pages);
    const avg = function (f) { return pages.reduce(function (s, k) { return s + f(P.pages[k]); }, 0) / pages.length; };
    const max = function (V, f) { return Math.max.apply(null, Object.keys(V.pages).map(function (k) { return f(V.pages[k]); })); };
    Object.assign(M, {
      coldOpenMs: br.coldOpen.loadMs,
      redrawPhoneMs: Math.round(max(PC, function (p) { return p.renderMs; }) * 4),
      sheetCallsOnOpen: P.sheetCallsOnOpen,
      maxButtons: max(P, function (p) { return p.buttons; }),
      avgButtons: Math.round(avg(function (p) { return p.buttons; })),
      smallTargets: pages.reduce(function (s, k) { return s + P.pages[k].smallTargets; }, 0),
      tinyTextShare: avg(function (p) { return p.tinyTextShare; }),
      maxWords: max(P, function (p) { return p.firstScreenWords; }),
      unlabelled: pages.reduce(function (s, k) { return s + P.pages[k].axe.filter(function (a) { return a.id !== "color-contrast" && (a.impact === "critical" || a.impact === "serious"); }).reduce(function (t, a) { return t + a.n; }, 0); }, 0),
      contrastFails: pages.reduce(function (s, k) { return s + P.pages[k].axe.filter(function (a) { return a.id === "color-contrast"; }).reduce(function (t, a) { return t + a.n; }, 0); }, 0),
      fontSizesMax: max(P, function (p) { return p.fontSizes; }),
      textColorsMax: max(P, function (p) { return p.textColors; }),
      navItems: br.navItems || 11
    });
  }
  const scores = S.score(M);
  const sevRank = { critical: 0, major: 1, minor: 2 };
  issues.sort(function (a, b) { return sevRank[a.severity] - sevRank[b.severity]; });
  const report = { label, appVersion, at: new Date().toISOString(), metrics: M, scores, issues, static: stat, browser: br, registry: snap };
  const outDir = path.join(__dirname, "out");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, label + ".json"), JSON.stringify(report, null, 1));
  let md = "# App audit \u2014 " + label + " (app " + appVersion + ")\n\n| Factor | Score /10 |\n|---|---|\n";
  S.FACTORS.forEach(function (f) { md += "| " + f.name + " | " + scores[f.id].score + " |\n"; });
  md += "| **Overall** | **" + scores.overall + "** |\n\n## Issues (" + issues.length + ")\n\n";
  issues.forEach(function (i) { md += "- **" + i.severity + "** \u00b7 " + i.factor + " \u00b7 " + i.title + " \u2014 " + i.detail + " _(" + i.where + ")_\n"; });
  md += "\n## Measured\n\n";
  S.FACTORS.forEach(function (f) { md += "**" + f.name + "**: " + scores[f.id].parts.map(function (p) { return p.label + " = " + (typeof p.value === "number" ? +p.value.toFixed(3) : p.value) + " (" + (p.score == null ? "\u2014" : p.score.toFixed(1)) + ")"; }).join("; ") + "\n\n"; });
  fs.writeFileSync(path.join(outDir, label + ".md"), md);
  console.log(md.split("## Issues")[0]);
  console.log(issues.length + " issues; report in audit/out/" + label + ".md");
}
main().catch(function (e) { console.error(e); process.exit(1); });
