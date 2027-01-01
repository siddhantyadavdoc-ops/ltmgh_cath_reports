// 13.83: the ECG menu entry and the automatic refresh on opening the app (jsdom, fetch mocked)
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");
const fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "../../site/index.html"), "utf8");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
async function run(cfg, answers) {
  const calls = [];
  const dom = new JSDOM(html, {
    runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/index.html",
    beforeParse(w) {
      if (cfg) w.localStorage.setItem("cag2.config.gemini.v2", JSON.stringify(cfg));
      w.fetch = async (u, o) => {
        const b = o && o.body ? JSON.parse(o.body) : {};
        calls.push({ u: String(u), action: b.action, key: b.key });
        const a = answers[b.action];
        return { text: async () => JSON.stringify(a || { ok: false, error: "unknown action" }) };
      };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {} }));
    },
  });
  await new Promise(r => setTimeout(r, 4500));
  return { w: dom.window, calls };
}
(async () => {
  const URL = "https://script.google.com/macros/s/AKfycbxTEST/exec";
  // 1 configured: matches, then counts, menu shows the number
  let r = await run({ sheetUrl: URL, editKey: "k1" }, { ecgRematch: { ok: true, changed: 1, expired: 0 }, ecgSummary: { ok: true, total: 5, matched: 2, ambiguous: 3, waiting: 0, expired: 0, linked: 0 } });
  const ec = r.calls.filter(c => /app=ecg/.test(c.u));
  ok(ec.length === 2 && ec[0].action === "ecgRematch" && ec[1].action === "ecgSummary", "rematch then summary on opening: " + JSON.stringify(ec));
  ok(ec.every(c => c.key === "k1"), "edit key sent");
  ok(r.w.S.ecgN === 3, "badge count " + r.w.S.ecgN);
  const items = r.w.navItems(), e = items.find(x => x.k === "ecg");
  ok(e && e.href === "ecg.html" && e.n === 3 && !e.main, "menu item " + JSON.stringify(e));
  ok(/ECG scans/.test(r.w.navHtml()), "menu html has the entry");
  // 2 within 10 minutes: no second round unless forced
  const n0 = r.calls.length; await r.w.ecgAuto(false); ok(r.calls.length === n0, "not repeated within 10 min");
  await r.w.ecgAuto(true); ok(r.calls.length === n0 + 3 && r.calls.some(c => /app=films/.test(c.u) && c.action === "filmAlerts"), "forced run repeats");
  // 3 older script: silent, no number, no error
  r = await run({ sheetUrl: URL, editKey: "k1" }, {});
  ok(!r.w.S.ecgN, "no number when the script is older"); ok(r.w.navItems().find(x => x.k === "ecg").n === 0, "item still listed, no badge");
  // 4 no edit key: nothing sent, no entry
  r = await run({ sheetUrl: URL, editKey: "" }, {});
  ok(!r.calls.some(c => /app=ecg/.test(c.u)), "no ECG call without the edit key"); ok(!r.w.navItems().some(x => x.k === "ecg"), "no entry without the edit key");
  // 13.86: the proforma's edit banner shows an ECG button when the case has one
  r = await run({ sheetUrl: URL, editKey: "k1" }, {});
  const w = r.w; w.S.D = w.S.D || {};
  w.S.edit = { obj: w.S.D, ptype: "CAG", source: "shared", label: "X", sheetOrig: { id: "CAG 2026!2" }, localOrig: {}, savedAt: "", note: "", warn: "", sheetMsg: "", other: null };
  w.S.shared.cases = [{ id: "CAG 2026!2", ecg: "https://x.test/ecg.html?case=CAG%202026!2" }];
  // 14.21: the ECG is in the row "This patient" on the report (nav/test/test_patient_page.js), not a second time in the banner
  w.eval(require("fs").readFileSync(require("path").join(__dirname, "../../site/patient.js"), "utf8") + ";window.PATIENT=PATIENT");
  ok(!/ecg\.html/.test(w.editBanner()) && /id="ptCase"/.test(w.eval('ptRow({ name: "TEST NAME", cagNo: "9101/2026" }, "CAG")')), "the ECG is in the patient's row, not in the banner too");
  w.S.shared.cases = [{ id: "CAG 2026!2", ecg: "" }];
  ok(!/ecg\.html/.test(w.editBanner()), "no ECG button for a case without one");
  console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
