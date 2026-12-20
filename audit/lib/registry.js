/* What the registry itself says about real use: cost, turnaround, failures, accuracy.
   Reads tabs exported as the Sheets API's {values:[[...]]} JSON and returns aggregates only
   (no names, no case numbers), so the result can be kept in the repository:
     node lib/registry.js COSTS.json SCAN_ACCURACY.json BATCH_SCANS.json > data/registry-snapshot.json */
"use strict";
const fs = require("fs");

// USD per million tokens. Google's page does not list 3.6–3.8 Flash or 3.5 Flash-Lite yet, so
// those are priced like the newest listed ones (3.5 Flash, 3.1 Flash-Lite). Replace with the
// rates from the app's Costs page or the Cloud bill when they differ.
const PRICES = {
  source: "ai.google.dev/gemini-api/docs/pricing (checked 20 Dec 2026): 3.5 Flash $1.50 in / $9.00 out; 3.1 Flash-Lite $0.25 / $1.50; Batch = half",
  flash: { in: 1.5, out: 9.0 },
  lite: { in: 0.25, out: 1.5 },
  inrPerUsd: 88
};
const priceOf = function (model) { return /lite/.test(model || "") ? PRICES.lite : PRICES.flash; };
const med = function (a) { const s = a.slice().sort(function (x, y) { return x - y; }); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const pct = function (a, p) { const s = a.slice().sort(function (x, y) { return x - y; }); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
const rows = function (f) { const v = JSON.parse(fs.readFileSync(f, "utf8")).values; const h = v[0]; return v.slice(1).map(function (r) { const o = {}; h.forEach(function (k, i) { o[k] = r[i] == null ? "" : r[i]; }); return o; }); };
const pdate = function (s) { const m = /^(\d{4})-(\d\d)-(\d\d) (\d{1,2}):(\d\d)(?::(\d\d))?/.exec(String(s || "").trim()); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) : null; };

function costs(file) {
  const R = rows(file);
  const cases = new Map();
  let usdIn = 0, usdAns = 0, usdThink = 0, usdSortFull = 0, usdReadFull = 0, usdReadHalf = 0, usdModelCheck = 0;
  let pageReads = 0, pageIn = [], pageThink = [], pageAns = [];
  for (const r of R) {
    const i = +r["Tokens in"] || 0, a = +r["Answer"] || 0, t = +r["Thinking"] || 0, model = r["Model"] || "gemini-3.8-flash";
    const p = priceOf(model), half = r["Price"] === "half" ? 0.5 : 1;
    const ui = i * p.in / 1e6 * half, ua = a * p.out / 1e6 * half, ut = t * p.out / 1e6 * half;
    if (r["What"] === "model check") { usdModelCheck += ui + ua + ut; continue; }
    if (!/case$/.test(r["What"])) continue;
    usdIn += ui; usdAns += ua; usdThink += ut;
    if (/lite/.test(model)) usdSortFull += ui + ua + ut;
    else if (half < 1) { usdReadHalf += ui + ua + ut; pageReads++; pageIn.push(i); pageThink.push(t); pageAns.push(a); }
    else usdReadFull += ui + ua + ut;
    const c = cases.get(r["Case / photo id"]) || { usd: 0, n: 0, tok: 0, type: r["What"] };
    c.usd += ui + ua + ut; c.n++; c.tok += i + a + t;
    cases.set(r["Case / photo id"], c);
  }
  const C = Array.from(cases.values());
  const total = usdIn + usdAns + usdThink;
  const first = R.find(function (r) { return /case$/.test(r["What"]); }), last = R.slice().reverse().find(function (r) { return /case$/.test(r["What"]); });
  return {
    period: [first && String(first["Time"]).slice(0, 10), last && String(last["Time"]).slice(0, 10)],
    cases: C.length,
    usdPerScanMedian: med(C.map(function (c) { return c.usd; })),
    inrPerScanMedian: med(C.map(function (c) { return c.usd; })) * PRICES.inrPerUsd,
    tokensPerScanMedian: med(C.map(function (c) { return c.tok; })),
    requestsPerScanMedian: med(C.map(function (c) { return c.n; })),
    share: { input: usdIn / total, answer: usdAns / total, thinking: usdThink / total },
    shareByPath: { readNightQueue: usdReadHalf / total, readAtOnce: usdReadFull / total, pageSorting: usdSortFull / total },
    perPageRead: { n: pageReads, inTokens: med(pageIn), thinkTokens: med(pageThink), answerTokens: med(pageAns) },
    modelCheckUsdPerMonth: usdModelCheck / Math.max(1, (pdate(last["Time"]) - pdate(R[0]["Time"])) / 2592e6),
    prices: PRICES
  };
}

function accuracy(file) {
  const R = rows(file).filter(function (r) { return +r["Fields"] > 0; });
  const sum = function (L, k) { return L.reduce(function (s, r) { return s + (+r[k] || 0); }, 0); };
  // sections the scan never fills (flag fields) were counted as "missed" on 2–4 Dec; leave them out
  const real = function (L) {
    let n = 0, e = 0;
    L.forEach(function (r) {
      let P = {};
      try { P = JSON.parse(r["Per section"] || "{}"); } catch (x) {}
      Object.keys(P).forEach(function (k) { if (/^Other/.test(k)) return; n += P[k].n || 0; e += (P[k].w || 0) + (P[k].a || 0); });
    });
    return { fields: n, errors: e, rate: n ? e / n : null };
  };
  const byHand = R.filter(function (r) { return (+r["Wrong"] || 0) + (+r["Missed"] || 0) > 0; });
  const honest = R.filter(function (r) { return String(r["Saved"]).slice(0, 10) <= "2026-12-04"; });
  const later = R.filter(function (r) { return String(r["Saved"]).slice(0, 10) > "2026-12-04"; });
  const H = real(honest);
  const hot = {};
  honest.forEach(function (r) {
    let P = {};
    try { P = JSON.parse(r["Per section"] || "{}"); } catch (x) {}
    Object.keys(P).forEach(function (k) { if (/^Other/.test(k)) return; hot[k] = hot[k] || { n: 0, e: 0 }; hot[k].n += P[k].n || 0; hot[k].e += (P[k].w || 0) + (P[k].a || 0); });
  });
  return {
    savedCases: R.length,
    lastSaved: String(R[R.length - 1]["Saved"]).slice(0, 16),
    fieldErrorRate: H.rate,
    fieldErrorRateNote: "From cases saved 2–4 Dec 2026 (" + honest.length + " cases, " + H.fields + " fields), the only days with honest corrections; flag-only sections left out.",
    errorsPerCase: H.errors / Math.max(1, honest.length),
    savedWithNoChangeShare: later.length ? later.filter(function (r) { return (+r["Wrong"] || 0) + (+r["Missed"] || 0) === 0; }).length / later.length : null,
    hotSpots: Object.keys(hot).map(function (k) { return { section: k, rate: hot[k].e / hot[k].n, fields: hot[k].n }; })
      .filter(function (x) { return x.fields >= 40; }).sort(function (a, b) { return b.rate - a.rate; }).slice(0, 6),
    casesWithCorrections: byHand.length
  };
}

function inbox(file) {
  const R = rows(file);
  const dec = R.filter(function (r) { return String(r["Created"]) >= "2026-12-01"; });
  const turn = [];
  dec.forEach(function (r) { const a = pdate(r["Created"]), b = pdate(r["Scanned at"]); if (a && b && b >= a) turn.push((b - a) / 60000); });
  const errs = dec.filter(function (r) { try { return JSON.parse(r["Errors"] || "[]").some(function (e) { return /Google answered|failed|timed out/i.test(e.reason || ""); }); } catch (x) { return false; } });
  const warn = dec.filter(function (r) { try { return JSON.parse(r["Errors"] || "[]").length > 0; } catch (x) { return false; } });
  return {
    casesSince1Dec: dec.length,
    turnaroundMinMedian: med(turn),
    turnaroundMinP75: pct(turn, 0.75),
    waitingToBeChecked: dec.filter(function (r) { return r["Status"] === "scanned"; }).length,
    waitingShare: dec.filter(function (r) { return r["Status"] === "scanned"; }).length / Math.max(1, dec.length),
    googleFailureShare: errs.length / Math.max(1, dec.length),
    warningShare: warn.length / Math.max(1, dec.length)
  };
}

module.exports = { costs, accuracy, inbox, PRICES };
if (require.main === module) {
  const [c, a, b] = process.argv.slice(2);
  console.log(JSON.stringify({ madeAt: new Date().toISOString().slice(0, 16), costs: costs(c), accuracy: accuracy(a), inbox: inbox(b) }, null, 1));
}
