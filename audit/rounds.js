#!/usr/bin/env node
/* Round 3 of the audit: scores every option alone and every allowed combination with the same
   rules as the audit, and picks the combination with the highest overall score (and the best
   one for each factor).
     node audit/rounds.js out/<baseline>.json out/<built>.json  ->  out/options-data.json */
"use strict";
const fs = require("fs");
const path = require("path");
const S = require("./lib/score.js");
const [baseF, builtF] = process.argv.slice(2);
const base = JSON.parse(fs.readFileSync(baseF, "utf8")), built = JSON.parse(fs.readFileSync(builtF, "utf8"));
const opts = require("./options.js").make(base.metrics, built.metrics, base.registry);

const score = function (ids) { return S.score(S.apply(base.metrics, opts.filter(function (o) { return ids.indexOf(o.id) >= 0; }))); };
const baseline = S.score(base.metrics);
opts.forEach(function (o) {
  const s = score([o.id]);
  o.alone = { overall: +(s.overall - baseline.overall).toFixed(2) };
  S.FACTORS.forEach(function (f) { o.alone[f.id] = +((s[f.id].score || 0) - (baseline[f.id].score || 0)).toFixed(1); });
});

// every allowed combination: free options in or out, one or none from each group
const free = opts.filter(function (o) { return !o.group; }).map(function (o) { return o.id; });
const groups = {};
opts.filter(function (o) { return o.group; }).forEach(function (o) { (groups[o.group] = groups[o.group] || [null]).push(o.id); });
const G = Object.keys(groups);
let best = null, bestBy = {}, n = 0;
const consider = function (ids) {
  const s = score(ids);
  n++;
  if (!best || s.overall > best.s.overall) best = { ids: ids.slice(), s };
  S.FACTORS.forEach(function (f) {
    const b = bestBy[f.id];
    if (!b || s[f.id].score > b.s[f.id].score || (s[f.id].score === b.s[f.id].score && s.overall > b.s.overall)) bestBy[f.id] = { ids: ids.slice(), s };
  });
};
const total = 1 << free.length;
const groupCombos = [[]];
G.forEach(function (g) { const next = []; groupCombos.forEach(function (c) { groups[g].forEach(function (x) { next.push(x ? c.concat([x]) : c); }); }); groupCombos.length = 0; next.forEach(function (c) { groupCombos.push(c); }); });
for (let mask = 0; mask < total; mask++) {
  const ids = [];
  for (let i = 0; i < free.length; i++) if (mask & (1 << i)) ids.push(free[i]);
  groupCombos.forEach(function (gc) { consider(ids.concat(gc)); });
}
const safe = opts.filter(function (o) { return o.risk === "none" || o.risk === "low"; }).map(function (o) { return o.id; });
const builtIds = opts.filter(function (o) { return o.status === "built"; }).map(function (o) { return o.id; });
const out = {
  madeAt: new Date().toISOString().slice(0, 16),
  appVersion: base.appVersion,
  combinationsScored: n,
  baselineMetrics: base.metrics,
  builtMetrics: built.metrics,
  baseline: { overall: baseline.overall, factors: Object.fromEntries(S.FACTORS.map(function (f) { return [f.id, baseline[f.id].score]; })) },
  builtMeasured: (function () { const s = S.score(built.metrics); return { overall: s.overall, factors: Object.fromEntries(S.FACTORS.map(function (f) { return [f.id, s[f.id].score]; })) }; })(),
  // the options already built are in every mix that ties with them
  best: (function () { const ids = Array.from(new Set(best.ids.concat(builtIds))); return { ids: ids, overall: score(ids).overall }; })(),
  bestByFactor: Object.fromEntries(Object.keys(bestBy).map(function (k) { return [k, { ids: bestBy[k].ids, score: bestBy[k].s[k].score, overall: bestBy[k].s.overall }]; })),
  presets: { built: builtIds, safe: safe, best: Array.from(new Set(best.ids.concat(builtIds))) },
  options: opts,
  factors: S.FACTORS,
  issuesBaseline: base.issues.map(function (i) { return { severity: i.severity, factor: i.factor, title: i.title, detail: i.detail, where: i.where }; }),
  issuesBuilt: built.issues.map(function (i) { return { severity: i.severity, factor: i.factor, title: i.title, detail: i.detail, where: i.where }; }),
  registry: base.registry
};
fs.writeFileSync(path.join(__dirname, "out", "options-data.json"), JSON.stringify(out));
console.log("scored " + n + " combinations; baseline " + baseline.overall + ", built (measured) " + out.builtMeasured.overall + ", best " + best.s.overall);
console.log("best: " + best.ids.join(", "));
Object.keys(bestBy).forEach(function (k) { console.log("  best for " + k + ": " + bestBy[k].s[k].score + " with " + bestBy[k].ids.length + " options (overall " + bestBy[k].s.overall + ")"); });
opts.forEach(function (o) { console.log(o.id.padEnd(14), o.status.padEnd(10), "alone +" + o.alone.overall); });
