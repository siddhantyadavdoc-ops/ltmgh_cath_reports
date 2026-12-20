/* The scoring rules: every factor is a weighted mean of measured numbers, each mapped
   onto 0–10 between a "good" value (10) and a "bad" value (0). Kept in one table so a
   person can read exactly why a factor scored what it did, and so the options page can
   score any combination of changes with the same rules (this file is copied into it). */
(function (root) {
  "use strict";
  var FACTORS = [
    { id: "speed", name: "Speed", parts: [
      { m: "turnaroundMin", label: "Upload to scanned (median minutes)", good: 2, bad: 120, w: 0.45, log: true },
      { m: "coldOpenMs", label: "Cold open on a phone over 4G (ms)", good: 1500, bad: 8000, w: 0.25 },
      { m: "redrawPhoneMs", label: "Slowest page redraw on a phone (ms)", good: 16, bad: 200, w: 0.15 },
      { m: "sheetCallsOnOpen", label: "Separate requests to the sheet on opening", good: 2, bad: 12, w: 0.15 } ] },
    { id: "efficiency", name: "Efficiency", parts: [
      { m: "thinkingShare", label: "Share of Gemini spend on thinking", good: 0.2, bad: 0.8, w: 0.35 },
      { m: "tokensPerScan", label: "Tokens per scanned case", good: 12000, bad: 50000, w: 0.3 },
      { m: "gzipKB", label: "App download (KB, compressed)", good: 150, bad: 800, w: 0.15 },
      { m: "sheetCallsOnOpen", label: "Separate requests to the sheet on opening", good: 2, bad: 12, w: 0.1 },
      { m: "codeSmells", label: "Duplicate or 250+ line functions", good: 0, bad: 10, w: 0.1 } ] },
    { id: "ease", name: "Ease of use", parts: [
      { m: "waitingShare", label: "Scanned cases still waiting to be checked", good: 0.05, bad: 0.5, w: 0.35 },
      { m: "warningShare", label: "Cases that come with a warning to resolve", good: 0.05, bad: 0.5, w: 0.25 },
      { m: "maxButtons", label: "Most buttons on one screen", good: 30, bad: 250, w: 0.25 },
      { m: "smallTargets", label: "Controls smaller than a fingertip (phone)", good: 0, bad: 30, w: 0.15 } ] },
    { id: "clarity", name: "Clarity", parts: [
      { m: "tinyTextShare", label: "Text under 12 px (average page)", good: 0.05, bad: 0.6, w: 0.3 },
      { m: "maxWords", label: "Most words on a phone's first screen", good: 80, bad: 400, w: 0.25 },
      { m: "misleadingLabels", label: "Labels that say something untrue", good: 0, bad: 3, w: 0.2 },
      { m: "unlabelled", label: "Inputs/buttons a screen reader can't name", good: 0, bad: 30, w: 0.25 } ] },
    { id: "accuracy", name: "Accuracy", parts: [
      { m: "fieldErrorRate", label: "Scanned fields the residents had to fix", good: 0.005, bad: 0.08, w: 0.5, pct: true },
      { m: "savedNoChangeShare", label: "Cases saved with no change at all (labels not trustworthy)", good: 0.3, bad: 1, w: 0.15, pct: true },
      { m: "criticalBugs", label: "Critical bugs (dead buttons, script errors, unknown actions)", good: 0, bad: 3, w: 0.2 },
      { m: "majorBugs", label: "Major bugs (code that silently does the wrong thing)", good: 0, bad: 6, w: 0.15 } ] },
    { id: "interface", name: "Interface simplicity", parts: [
      { m: "avgButtons", label: "Buttons on an average screen", good: 10, bad: 120, w: 0.35 },
      { m: "maxButtons", label: "Most buttons on one screen", good: 30, bad: 250, w: 0.25 },
      { m: "navItems", label: "Items in the main menu", good: 5, bad: 14, w: 0.15 },
      { m: "fontSizesMax", label: "Different text sizes on one screen", good: 5, bad: 14, w: 0.25 } ] },
    { id: "aesthetics", name: "Aesthetics", parts: [
      { m: "contrastFails", label: "Text too faint to read (WCAG AA), all screens", good: 0, bad: 150, w: 0.4 },
      { m: "fontSizesMax", label: "Different text sizes on one screen", good: 5, bad: 14, w: 0.2 },
      { m: "textColorsMax", label: "Different text colours on one screen", good: 6, bad: 18, w: 0.2 },
      { m: "tinyTextShare", label: "Text under 12 px (average page)", good: 0.05, bad: 0.6, w: 0.2 } ] },
    { id: "cost", name: "Cost per scan", parts: [
      { m: "inrPerScan", label: "Gemini cost per scanned case (\u20b9)", good: 0.5, bad: 30, w: 1, log: true } ] }
  ];

  function part(p, v) {
    if (v == null || isNaN(v)) return null;
    var g = p.good, b = p.bad, x = v;
    if (p.log) { g = Math.log(g); b = Math.log(b); x = Math.log(Math.max(v, 1e-9)); }
    var s = 10 * (x - b) / (g - b);
    return Math.max(0, Math.min(10, s));
  }
  function score(M) {
    var out = {}, all = 0;
    FACTORS.forEach(function (f) {
      var sw = 0, s = 0, parts = [];
      f.parts.forEach(function (p) {
        var v = M[p.m], ps = part(p, v);
        parts.push({ m: p.m, label: p.label, value: v, score: ps, w: p.w });
        if (ps != null) { s += ps * p.w; sw += p.w; }
      });
      var fs = sw ? s / sw : null;
      out[f.id] = { name: f.name, score: fs == null ? null : Math.round(fs * 10) / 10, parts: parts };
      all += fs || 0;
    });
    out.overall = Math.round(all / FACTORS.length * 10) / 10;
    return out;
  }
  /* an option changes metrics: { m: { set: v } | { mul: k } | { add: d } } */
  function apply(M, options) {
    var X = Object.assign({}, M);
    options.forEach(function (o) {
      Object.keys(o.effects || {}).forEach(function (m) {
        var e = o.effects[m];
        if (e.set != null) X[m] = e.set;
        if (e.mul != null) X[m] = X[m] * e.mul;
        if (e.add != null) X[m] = Math.max(0, X[m] + e.add);
        if (e.min != null) X[m] = Math.min(X[m], e.min);
      });
    });
    return X;
  }
  var api = { FACTORS: FACTORS, score: score, apply: apply, part: part };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AuditScore = api;
})(this);
