/* The app (site/index.html) loaded in jsdom for the eval scripts: its own code builds the
   report from the scanner's readings, reads corrected Word files and compares values, so
   the numbers here are the app's numbers. Offline: every network call fails. */
"use strict";
const fs = require("fs"), path = require("path");
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");

function loadApp() {
  const html = fs.readFileSync(path.join(__dirname, "..", "site", "index.html"), "utf8");
  const dom = new JSDOM(html, {
    runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/index.html",
    beforeParse(w) {
      w.fetch = async () => { throw new Error("offline (eval)"); };
      w.alert = () => {}; w.confirm = () => true; w.prompt = () => ""; w.scrollTo = () => {};
      // what jsdom lacks and the app's zip / Word reading uses
      w.DecompressionStream = DecompressionStream; w.CompressionStream = CompressionStream;
      w.Response = Response; w.Blob = Blob; w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder;
    }
  });
  const w = dom.window, run = (expr) => w.eval(expr);
  /* the scanner's readings of one case -> the report as scanned, as the app builds it for an inbox case */
  /* caseId: the inbox case's id (its upload day is what the app's date checks go by);
     shared: the registry's list of saved cases (the app's number and date checks), this case left out */
  const build0 = run(`(function (type, results, caseId, shared) {
    const keep = { res: S.res, readBy: S.readBy, readThink: S.readThink, readPath: S.readPath, batchCase: S.batchCase, accBatchId: S.accBatchId, shared: S.shared };
    try {
      S.readBy = {}; S.readThink = {}; S.readPath = {}; S.accBatchId = "";
      S.shared = Object.assign({}, S.shared || {}, { cases: shared || [], busy: true }); S._chkIx = null;
      if (type === "PTCA") return ptcaFromReadings({ caseId: caseId || "eval", results: results });
      S.res = { p1: null, a1: null, a2: null, a3: null, d1: null };
      S.batchCase = { caseId: caseId || "eval", type: "CAG", files: [], pageMap: [], pages: [], errors: [] };
      Object.keys(results).forEach(function (s) {
        if (s.charAt(0) === "_" || !results[s]) return;
        const raw = JSON.parse(JSON.stringify(results[s]));
        if (s === "d") S.res.d1 = normalizeDiagramResult(raw);
        else if (/^(p1|a1|a2|a3)$/.test(s)) S.res[s] = normalizeOperators(normalizeTgLdl(normalizeLesions(raw)));
      });
      const have = SLOTS.filter(function (sl) { return S.res[sl.slot]; });
      return have.length ? cagMergeOf(have).D : null;
    } finally { Object.assign(S, keep); S._chkIx = null; }
  })`);
  const build = (type, results, caseId, shared) => build0(type, JSON.parse(JSON.stringify(results || {})), caseId, JSON.parse(JSON.stringify(shared || [])));
  const leaves = (o) => run("accLeaves")(JSON.parse(JSON.stringify(o || {})), "", {});
  const fmt = run("accFmt"), sectOf = run("accSectionOf"), cagFilled = run("ACC_CAG_FILLED");
  /* TLC and platelets: residents write them both ways (11.9 or 11900, 323 or 323000), so a
     value and a thousand times it are the same reading */
  const sameCount = (k, x, y) => {
    if (!/^blood2?\.(tlc|platelets)$/.test(k)) return false;
    const a = Number(String(x).replace(/[, ]/g, "")), b = Number(String(y).replace(/[, ]/g, ""));
    return isFinite(a) && isFinite(b) && a > 0 && b > 0 && (Math.abs(a * 1000 - b) < 1 || Math.abs(b * 1000 - a) < 1);
  };
  /* field-by-field comparison with the accuracy log's own rules */
  function score(type, got, want, skip) {
    const A = leaves(got), B = leaves(want);
    const keys = Object.keys(A).concat(Object.keys(B).filter((k) => !(k in A)));
    const sect = {}, errs = [];
    let n = 0, wr = 0, mi = 0;
    keys.forEach((k) => {
      const top = k.split(/[.[]/)[0];
      if (type === "PTCA" && cagFilled.test(top)) return;        // filled from the CAG, not read off these sheets
      if (skip && skip(k)) return;
      const x = A[k] || "", y = B[k] || "";
      const sc = sectOf(type, k), Q = (sect[sc] = sect[sc] || { n: 0, w: 0, a: 0 });
      n++; Q.n++;
      if (x === y || fmt(x) === fmt(y) || sameCount(k, x, y)) return;
      if (y && !x) { mi++; Q.a++; } else { wr++; Q.w++; }
      errs.push({ path: k, sect: sc, got: x, want: y });
    });
    return { n, w: wr, a: mi, sect, errs };
  }
  return { w, run, build, score, leaves };
}
module.exports = { loadApp };
