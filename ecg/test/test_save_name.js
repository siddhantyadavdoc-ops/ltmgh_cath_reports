// 14.16: a saved ECG is named with the patient's name, date, IPD/OPD number and cath number (real browser, made-up patients)
// usage: NODE_PATH=$(npm root -g) node ecg/test/test_save_name.js [folder for the saved pictures]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path"), out = process.argv[2];
const html = fs.readFileSync(path.join(__dirname, "../../site/ecg.html"), "utf8");
let pass = 0, fail = 0; const is = (a, b, m) => { if (a === b) pass++; else { fail++; console.log("FAIL " + m + "\n  got  " + a + "\n  want " + b); } };
const sha = (n) => String(n).repeat(40), pdf = "https://drive.google.com/file/d/x/view";
const base = { age: 50, hr: 70, machine: "", cand: "", nums: "", caseId: "", status: "waiting", pdf: "" };
const rows = [
  { sha1: sha(1), name: "TEST PATIL 74537", nums: "IPD 74537", recorded: "2026-12-30 08:35:10", status: "matched", caseId: "CAG!2", pdf, case: { name: "TEST R. PATIL", ipd: "2674537", opd: "181392", cag: "2564/2026", ptca: "" } },
  { sha1: sha(2), name: "TEST SHAH 181392", nums: "OPD 181392", recorded: "2026-12-30 09:05:00" },
  { sha1: sha(3), name: "TEST KALE", recorded: "2026-12-29 21:10:00", status: "linked", caseId: "PTCA!3", case: { name: "TEST KALE", ipd: "2675001", opd: "", cag: "2500/2026", ptca: "2498AP691" } },
  { sha1: sha(4), name: "", recorded: "2026-12-28 07:00:00" },
  { sha1: sha(5), name: "TEST RAO", recorded: "2026-12-28 06:00:00", status: "ambiguous", cand: "CAG!8", cands: [{ id: "CAG!8", name: "OTHER RAO", ipd: "2670000", cag: "1/2026" }] },
].map((r) => Object.assign({}, base, r));
const lead = Array.from({ length: 2500 }, (_, i) => (i % 400 < 12 ? 900 : 40 * Math.sin(i / 40)));
const leads = Object.fromEntries(["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"].map((l) => [l, lead]));
(async () => {
  const b = await chromium.launch(), page = await b.newPage({ acceptDownloads: true }); let listDown = false;
  const errs = []; page.on("pageerror", (e) => errs.push(e.message));
  await page.route("**/*", (rt) => {
    const u = rt.request().url();
    if (u.startsWith("https://app.test/ecg.html")) return rt.fulfill({ contentType: "text/html", body: html });
    if (!u.includes("script.google.com")) return rt.abort();
    const q = JSON.parse(rt.request().postData()), bare = (r) => { const c = Object.assign({}, r); delete c.case; delete c.cands; return c; };
    const a = { ecgSummary: () => ({ total: 5, matched: 1, linked: 1, waiting: 2, ambiguous: 1 }),
      ecgList: () => { const l = rows.filter((r) => !q.from || r.recorded.slice(0, 10) === q.from); return { rows: l, total: l.length, more: false }; },
      ecgForCase: () => ({ rows: rows.filter((r) => r.caseId === q.caseId).map(bare) }),
      ecgWave: () => ({ ecg: Object.assign(bare(rows.find((r) => r.sha1 === q.sha1)), { measurements: {}, reading: [] }), fs: 500, leads }),
      ecgPdf: () => ({ pdfB64: Buffer.from("%PDF-test").toString("base64") }) }[q.action];
    if (!a || (listDown && q.action === "ecgList")) return rt.fulfill({ body: JSON.stringify({ ok: false, error: "down" }) });
    rt.fulfill({ headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(Object.assign({ ok: true }, a())) });
  });
  await page.addInitScript(() => localStorage.setItem("cag2.config.gemini.v2", JSON.stringify({ sheetUrl: "https://script.google.com/macros/s/X/exec", editKey: "k" })));
  const save = async (btn) => { const [d] = await Promise.all([page.waitForEvent("download"), page.click(btn + ":enabled")]); if (out) await d.saveAs(path.join(out, d.suggestedFilename())); return d; };
  const list = async (n) => { await page.click(`button[data-v="${sha(n)}"]`); return save("#vPng"); };
  await page.goto("https://app.test/ecg.html"); await page.waitForSelector("button[data-v]");
  is((await list(1)).suggestedFilename(), "TEST R. PATIL 30-12-2026 08.35 IPD 2674537 OPD 181392 CAG 2564-2026.png", "matched: the registry's name and numbers");
  const d = await save("#vPdf"); is(d.suggestedFilename(), "TEST R. PATIL 30-12-2026 08.35 IPD 2674537 OPD 181392 CAG 2564-2026.pdf", "the PDF too");
  is(fs.readFileSync(await d.path(), "utf8"), "%PDF-test", "the PDF's bytes");
  is((await list(2)).suggestedFilename(), "TEST SHAH 30-12-2026 09.05 OPD 181392.png", "not matched: what was typed on the machine");
  is(await page.isVisible("#vPdf"), false, "no PDF button when the PDF is no longer kept");
  is((await list(3)).suggestedFilename(), "TEST KALE 29-12-2026 21.10 IPD 2675001 CAG 2500-2026 PTCA 2498AP691.png", "both cath numbers");
  is((await list(4)).suggestedFilename(), "No name 28-12-2026 07.00.png", "nothing typed");
  is((await list(5)).suggestedFilename(), "TEST RAO 28-12-2026 06.00.png", "ambiguous: never a candidate's numbers");
  await page.goto("https://app.test/ecg.html?case=" + encodeURIComponent("PTCA!3"));
  is((await save("#vPng")).suggestedFilename(), "TEST KALE 29-12-2026 21.10 IPD 2675001 CAG 2500-2026 PTCA 2498AP691.png", "opened from a case");
  listDown = true; await page.goto("https://app.test/ecg.html?case=" + encodeURIComponent("PTCA!3"));
  is((await save("#vPng")).suggestedFilename(), "TEST KALE 29-12-2026 21.10.png", "registry not answering: still saved");
  is(/did not answer/.test(await page.textContent("#vNote")), true, "and it says so");
  is(errs.join("; "), "", "no page errors");
  await b.close(); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
