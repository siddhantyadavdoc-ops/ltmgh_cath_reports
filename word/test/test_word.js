/* Corrected Word files (14.14) in the real page, on made-up cases:
     NODE_PATH=$(npm root -g) node word/test/test_word.js            (needs playwright)
   Prints, for every value a report shows, whether editing it in Word is read back into its field. */
"use strict";
const path = require("path"), fs = require("fs");
const { chromium } = require("playwright");
let pass = 0, fail = 0;
const ok = (c, w, x) => { if (c) pass++; else { fail++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 900) : "")); } };
const eq = (a, b, w) => ok(JSON.stringify(a) === JSON.stringify(b), w, { got: a, want: b });

function pageHelpers() {
  window.T = {};
  const set = (o, x) => { for (const k in x) { if (x[k] && typeof x[k] === "object" && !Array.isArray(x[k])) { o[k] = o[k] || {}; set(o[k], x[k]); } else o[k] = x[k]; } return o; };
  const L = (s, pc) => Object.assign(blankLesion(), { segment: s, percent: pc });
  T.cag = () => {
    const D = set(BLANK(), { name: "ASHA TESTCASE", cagNo: "9001/2030", date: "01/02/30", age: "58", sex: "F", ipdNo: "70001", dx: { awmi: true, dxDate: "28/01/30", thrombolysed: "yes", agent: "TNK" }, rf: { htn: true, dm: true }, chestPainSince: "4 days",
      exam: { pulse: "82", bp: "130/80", peripheralPulses: "yes", allensTest: "+" }, ecg: { hr: "82", stElev: true, stElevLeads: "V1-V4" }, echo: { la: "34", aorta: "28", pasp: "30", ivsdd: "11", pwdd: "10", lvidd: "48", lvids: "33", lvef: "40" }, rwma: { aAlAs: true },
      blood: { hb: "12.5", tlc: "8900", platelets: "250", bun: "14", srCreat: "0.9", srNaK: "138/4.1", hiv: "NR", hbsag: "NR", hcv: "NR", rbsFbs: "140" } });
    D.cag.lad.lesions = [L("Proximal", "90"), L("Mid", "70")]; D.cag.lad.type = "III"; D.cag.lad.timi = "2"; D.cag.lad.involved = true; D.cag.rca.dominance = "Right"; D.cag.rca.lesions = [L("Mid", "50")]; D.cag.lcx.lesions = [L("Distal", "40")];
    D.cag.performedBy = ["Dr. A Test", ""]; D.cag.plan.ptcaTo = ["LAD"]; D._accId = "b:20300201-0001_test"; return JSON.parse(JSON.stringify(D));
  };
  T.ptca = () => {
    const P = set(PBLANK(), { name: "ASHA TESTCASE", ptcaNo: "9001AP999", cagNo: "9001/2030", date: "03/02/30", age: "58", sex: "F", ipdNo: "70001", cagDate: "01/02/30", cagFinding: "SVD - LAD", dx: { awmi: true, dxDate: "28/01/30" }, rf: { htn: true }, exam: { pulse: "82", bp: "130/80" },
      echo: { la: "34", aorta: "28", ivsdd: "11", pwdd: "10", lvidd: "48", lvids: "33", lvef: "40" }, blood: { hb: "12.5", tlc: "8900", platelets: "250", bun: "14", srCreat: "0.9", srNaK: "138/4.1", hiv: "NR", hbsag: "NR", hcv: "NR", date: "01/02/30" },
      proc: { side: "Right", route: "Radial", sheath: "6", heparin: "5000", fluoroTime: "12", akNo: "AK1" } });
    const t = blankTarget(); Object.assign(t, { site: "Mid LAD", guide: "JL 3.5", wire: "Runthrough", pre: "2.0x10 Mini Trek", preAtm: "12", preSec: "10", post: "3.0x8 NC Trek", postAtm: "16", postSec: "10" });
    t.stents = [Object.assign(blankStent(), { size: "2.75x24", name: "Xience", site: "Mid LAD", atm: "11", sec: "15" })]; P.proc.targets = [t]; P.proc.performedBy = ["Dr. A Test", ""]; P.cagr.lad = "Mid 90% stenosis."; ptcaAfterMerge(P); return JSON.parse(JSON.stringify(P));
  };
  T.build = (type, o) => type === "PTCA" ? buildPtcaDocx(o) : buildDocx(o);
  /* edits: [[old text, new text, "all" | nth]] on the visible paragraphs; opts.word: written the way Word writes it */
  T.edit = async (u8, edits, opts) => {
    opts = opts || {};
    const files = await readZipBytes(u8), W = WC_WNS;
    const f = files.find((x) => x.name === "word/document.xml"), dom = new DOMParser().parseFromString(new TextDecoder().decode(f.data), "application/xml");
    const ps = [...dom.getElementsByTagNameNS(W, "p")];
    const txt = (p) => [...p.getElementsByTagNameNS(W, "t")].map((t) => t.textContent).join("");
    let missed = 0;
    edits.forEach(([a, b, which]) => {
      let n = 0;
      ps.forEach((p) => {
        if (!txt(p).includes(a)) return; if (which !== "all" && n++ !== (which || 0)) return; if (which === "all") n++;
        const ts = [...p.getElementsByTagNameNS(W, "t")], now = txt(p).replace(a, () => b);
        ts.forEach((t, i) => { t.textContent = i ? "" : now; });
        if (opts.word && now.length > 4) {              // split runs, a spelling mark, a tracked deletion
          const r = ts[0].parentNode, r2 = r.cloneNode(true), h = now.length >> 1;
          ts[0].textContent = now.slice(0, h); r2.getElementsByTagNameNS(W, "t")[0].textContent = now.slice(h); r.after(r2); r.after(dom.createElementNS(W, "w:proofErr"));
          const del = dom.createElementNS(W, "w:del"), dr = dom.createElementNS(W, "w:r"), dt = dom.createElementNS(W, "w:delText"); dt.textContent = a; dr.append(dt); del.append(dr); r2.after(del);
        }
      });
      if (!n) missed++;
    });
    (opts.add || []).forEach(([after, t]) => { const p = ps.find((x) => txt(x).includes(after)), q = p.cloneNode(true); [...q.getElementsByTagNameNS(W, "t")].forEach((x, i) => { x.textContent = i ? "" : t; }); p.after(q); });
    if (missed) throw new Error("text to edit not found");
    f.data = new TextEncoder().encode(new XMLSerializer().serializeToString(dom));
    return makeZip(opts.noStamp ? files.filter((x) => !/^customXml/.test(x.name)) : files);
  };
  T.cmp = async (type, was, u8, reg) => { const f = await wcReadFile(u8, "x.docx"), r = wcCompare(f, type, reg || was); return { ch: Object.fromEntries(r.changes.map((c) => [c.path, [c.was, c.now]])), left: r.left, notes: r.notes.length, noteFill: r.changes.filter((c) => c.note).map((c) => c.path), text: f.text }; };
}

(async () => {
  const exe = ["/opt/pw-browsers/chromium/chrome-linux/chrome"].find((x) => fs.existsSync(x));
  const b = await chromium.launch(exe ? { executablePath: exe } : {}), p = await b.newPage({ viewport: { width: 1200, height: 900 } });
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto("file://" + path.join(__dirname, "../../site/index.html"), { waitUntil: "domcontentloaded" }); await p.waitForTimeout(1200);
  await p.evaluate(pageHelpers);
  const run = (type, edits, opts) => p.evaluate(async ([type, edits, opts]) => { const o = type === "PTCA" ? T.ptca() : T.cag(); return T.cmp(type, o, await T.edit(T.build(type, o), edits, opts)); }, [type, edits, opts || {}]);

  console.log("== nothing changed");
  for (const t of ["CAG", "PTCA"]) for (const o of [{}, { noStamp: true }]) { const r = await run(t, [], o); eq([r.ch, r.left, r.notes], [{}, [], 0], t + " unchanged " + JSON.stringify(o)); }

  console.log("== every printed value, edited everywhere it is printed");
  const sweep = await p.evaluate(async () => {
    const out = {};
    for (const type of ["CAG", "PTCA"]) {
      const o = type === "PTCA" ? T.ptca() : T.cag(), leaves = wcLeaves(o, [], []), res = { n: 0, ok: 0, text: 0, wrong: [], left: [], ms: 0 };
      for (const L of leaves) {
        const v = wcGet(o, L.p); if (L.kind !== "enum" && !(L.kind === "bool" ? v : has(v))) continue;
        if (L.kind === "enum" && !has(v)) continue;
        let nv; if (L.kind === "bool") nv = false; else if (L.kind === "enum") nv = L.en.find((x) => x !== v && has(x)); else if (/segment$/.test(L.path)) nv = v === "Mid" ? "Distal" : "Mid"; else if (/supervisedBy$/.test(L.path)) nv = "Dr. B Test (Professor)"; else nv = /\d/.test(v) ? v.replace(/\d(?=\D*$)/, (c) => String((+c + 3) % 10)) : v + "s";
        const want = wcWith(o, L.p, nv), a = wcRender(type, o), c = wcRender(type, want);
        if (JSON.stringify(a) === JSON.stringify(c)) continue;               // not on the report
        const f = { atoms: c, stamp: { atoms: a } }, t0 = performance.now(), r = wcCompare(f, type, o); res.ms = Math.max(res.ms, performance.now() - t0); res.n++;
        const same = JSON.stringify(wcFlat(r.obj)) === JSON.stringify(wcFlat(want));
        if (same && !r.left.length) res.ok++; else if (r.left.length) { res.text++; res.left.push(L.path); } else res.wrong.push([L.path, r.changes.map((x) => x.path + "=" + x.now)]);
      }
      out[type] = res;
    }
    return out;
  });
  for (const t of ["CAG", "PTCA"]) { const r = sweep[t]; console.log("  " + t + ": " + r.ok + " of " + r.n + " read into the right field, " + r.text + " kept as text, " + r.wrong.length + " put in another field; slowest file " + Math.round(r.ms) + " ms"); if (r.left.length) console.log("    text: " + r.left.join(", ")); if (r.wrong.length) console.log("    other: " + JSON.stringify(r.wrong)); }

  console.log("== particular corrections");
  let r = await run("CAG", [["12.5", "11.5"], ["82/min", "88/min"]], { word: true });
  ok(r.ch["blood.hb"] && r.ch["blood.hb"][1] === "11.5" && r.left.length === 0, "a cell and a sentence, written the way Word writes them", r);
  r = await run("CAG", [["9001/2030", "9010/2030", "all"], ["IP 70001", "IP 70002"]]); eq([r.ch.cagNo, r.ch.ipdNo, r.left], [["9001/2030", "9010/2030"], ["70001", "70002"], []], "CAG and IPD number changed");
  r = await run("PTCA", [["9001AP999", "9001AP998", "all"]]); eq([r.ch.ptcaNo, r.left], [["9001AP999", "9001AP998"], []], "PTCA number changed");
  r = await run("PTCA", [["2.75x24", "3.0x24", 0]]); ok(r.ch["proc.targets.0.stents.0.size"] && r.ch["proc.targets.0.stents.0.size"][1] === "3.0x24" && r.notes > 0, "a stent size changed in one place only is flagged", r);
  r = await run("PTCA", [["2.75x24", "3.0x24", 0], ["2.75x24", "3.5x24", 1]]); ok(r.left.some((x) => /two different/.test(x.why)), "two different stent sizes: a person decides", [r.ch, r.left]);
  r = await run("PTCA", [["Patient asymptomatic and stable", "Patient had transient hypotension, managed with fluids, then stable"]]); ok(Object.keys(r.ch).length === 0 && r.left.length === 1, "a rewritten sentence is kept as text", [r.ch, r.left]);
  ok(/transient hypotension/.test(r.text) && /ASHA TESTCASE/.test(r.text) && /Runthrough/.test(r.text), "the text holds the whole report");
  r = await run("CAG", [], { add: [["Aggressive control", "Advised CABG after heart team discussion"]] }); ok(r.left.length === 1 || r.noteFill.length === 1, "a new paragraph is not lost", [r.ch, r.left]);
  r = await run("CAG", [["12.5", "11.5"]], { noStamp: true }); eq([r.ch["blood.hb"], r.left], [["12.5", "11.5"], []], "a file from before 14.14");
  r = await p.evaluate(async () => { const o = T.cag(), u = await T.edit(T.build("CAG", o), [["12.5", "11.5"]]); const reg = T.cag(); reg.blood.hb = "10.1"; reg.exam.pulse = "90"; return T.cmp("CAG", o, u, reg); });
  ok(!r.ch["blood.hb"] && r.left.length === 1 && !r.ch["exam.pulse"], "the registry changed meanwhile: nothing newer is overwritten", [r.ch, r.left]);
  r = await p.evaluate(async () => { const out = {}; for (const t of ["CAG", "PTCA"]) { const f = await wcReadFile(T.build(t, t === "PTCA" ? T.ptca() : T.cag()), "x.docx"); const u = T.build(t, t === "PTCA" ? T.ptca() : T.cag()); out[t] = { chars: f.text.length, docx: u.length }; } return out; });
  console.log("  size of the full text: " + JSON.stringify(r));

  console.log("== whose file is it");
  r = await p.evaluate(async () => {
    const c = (id, name, no, x) => normCase(Object.assign({ id: id, ptype: "CAG", name: name, cagNo: no, date: "01/02/30", ipd: "70001" }, x || {}));
    const u = await T.edit(T.build("CAG", T.cag()), [["9001/2030", "9010/2030", "all"], ["IP 70001", "IP 70009"]]);
    const f = await wcReadFile(u, "x.docx"), g = await wcReadFile(await T.edit(u, [], { noStamp: true }), "ASHA_TESTCASE_9001_2030.docx"), h = await wcReadFile(await T.edit(u, [], { noStamp: true }), "report.docx");
    const list = [c("CAG 2030!2", "ASHA TESTCASE", "9001/2030"), c("CAG 2030!3", "RAMESH OTHER", "9010/2030", { ipd: "70009" })];
    const w = (x, l) => { const y = wcFind(x, l || list); return y.pick ? y.pick.id : "ask:" + y.list.length; };
    return [w(f), w(g), w(h), w(f, [c("CAG 2030!9", "SOMEBODY ELSE", "9001/2030", { ipd: "1", date: "05/05/30" })])];
  });
  eq(r, ["CAG 2030!2", "CAG 2030!2", "ask:2", "ask:1"], "found by its own number, its file name, else a person picks");

  console.log("== learned from real files (29 Dec 2026)");
  r = await p.evaluate(() => [["90012030"], ["9001 2030"], ["CATH9002"], ["9003"], ["9001/2030"], ["9004030"], ["9005 AP 999", 1], ["9006/AP-998", 1], ["997 AP-9007", 1], ["9008AP99", 1]].map((x) => wcNoKey(x[0], !!x[1])));
  eq(r, ["9001", "9001", "9002", "9003", "9001", "", "9005", "9006", "9007", "9008"], "a number is read whichever way it was typed");
  r = await p.evaluate(() => {
    const c = (id, name, no, x) => normCase(Object.assign({ id, ptype: "CAG", name, cagNo: no, date: "01/02/30", ipd: "70001" }, x || {}));
    const f = (name, no, date, ids, file) => ({ type: "CAG", file: file || "x.docx", fileNo: "", stamp: null, now: { name, date, ids, cagNo: no, ptcaNo: "" } }), pick = (x, l) => (wcFind(x, l).pick || {}).id || "";
    return [pick(f("ASHA TESTCASE", "9001 2030", "", ""), [c("a", "ASHA TESTCASE", "90012030")]),
      pick(f("ASHA TESTCASE", "9001/2030", "01/02/30", "70001"), [c("a", "ASHA TESTCASE", "12345678", { date: "2030-01-02 00:00:00" })]),      // the Sheet turned the date round
      pick(f("ASHA TESTCASE", "9001/2030", "09/02/30", "70001"), [c("a", "ASHA TESTCASE", "12345678")]),                                      // another day: a person
      pick(f("AASHA TASTKASE", "9001/2030", "", "", "MEENA_OLDNAME_9001_2030 (1).docx"), [c("a", "MEENA OLDNAME", "9001/2030")]),             // the name was corrected; the file still has the old one
      pick(f("RAMESH OTHER", "9001/2030", "", ""), [c("a", "ASHA TESTCASE", "9001/2030")])];                                                 // same number, another person
  });
  eq(r, ["a", "a", "", "a", ""], "matched for sure only when number or admission, and name, agree");
  r = await p.evaluate(() => wcGlue([{ t: "Type III, TIMI III flow. Mid LAD shows 70% stenosis.", c: true }, { t: "Next", c: true }], [{ t: "Type III, TIMI III flow.", c: true }, { t: "Mid LAD shows 80% stenosis.", c: true }, { t: "Next", c: true }]).map((x) => x.t));
  eq(r, ["Type III, TIMI III flow. Mid LAD shows 80% stenosis.", "Next"], "a sentence broken in two is put together");
  r = await run("CAG", [["Mid LAD shows 70% stenosis", "Mid LAD shows 80% stenosis with haziness"]], {});
  ok(r.ch["cag.lad.lesions.1.percent"] && r.ch["cag.lad.lesions.1.percent"][1] === "80" && r.left.length === 1 && /haziness/.test(r.left[0].now), "the number goes into its field, the rest stays as wording", [r.ch, r.left]);
  r = await run("CAG", [["Chest pain since 4 days", "Chest pain since 4 days,"]], {}); ok(Object.keys(r.ch).length === 0, "a comma changes no value", [r.ch, r.left]);
  r = await p.evaluate(async () => { const a = T.ptca(), b = T.ptca(); ["lm", "lad", "lcx", "rca", "impression"].forEach((k) => { a.cagr[k] = ""; b.cagr[k] = ""; }); a.cagr.auto = b.cagr.auto = false; Object.assign(b.cagr, { lm: "Normal.", lad: "Mid 90% stenosis.", lcx: "Normal.", rca: "Dominant." });
    const f = await wcReadFile(await T.edit(T.build("PTCA", b), [], { noStamp: true }), "x.docx"), c = wcCompare(f, "PTCA", a, ""); return [c.obj.cagr.lm, c.obj.cagr.lad, c.obj.cagr.lcx, c.obj.cagr.rca]; });
  eq(r, ["Normal.", "Mid 90% stenosis.", "Normal.", "Dominant."], "CAG findings typed into a PTCA report go under their own artery");
  r = await p.evaluate(() => [wcFits("date", "01/02/30", "T) STK (08/02/30", "x T) STK (08/02/30", 2), wcFits("a.percent", "70", "80-85", "shows 80-85%", 6), wcFits("ptcaTo", "Ramus", "Ramu", "to Ramus", 3)]);
  eq(r, [false, true, false], "a date stays a date, no word is cut in two");

  r = await p.evaluate(async () => { const o = T.cag(), u = T.cag(), w = T.cag(); ["hiv", "bun"].forEach((k) => { o.blood[k] = ""; }); w.blood.hiv = "neg"; w.blood.bun = "31"; const f = await wcReadFile(T.build("CAG", w), "x.docx"); f.stamp = { type: "CAG", atoms: wcRender("CAG", o) }; const c = wcCompare(f, "CAG", o, ""); return [c.changes.map((x) => x.path + "=" + x.now).sort(), c.left.length]; });
  eq(r, [["blood.bun=31", "blood.hiv=neg"], 0], "a cell that was blank, filled in by the resident");
  console.log("== numbers, dates and files read twice (29 Dec 2026)");
  r = await run("CAG", [["9001/2030", "9001 2030", "all"]]); eq([r.ch, r.left.length], [{}, 0], "the same CAG number written another way is no change");
  r = await run("PTCA", [["9001AP999", "9001/AP-999", "all"]]); eq([r.ch, r.left.length], [{}, 0], "nor is the same PTCA number");
  r = await run("CAG", [["9001/2030", "9010 2030", "all"]]); eq(r.ch.cagNo, ["9001/2030", "9010/2030"], "a new number goes in the registry's own form");
  r = await p.evaluate(() => { const D = T.cag(); D.date = "05/12/26"; const c = wcFlat(D), t = (v) => { const X = JSON.parse(JSON.stringify(D)), res = {}; X.date = v; const o = wcTidy("CAG", X, c, res, { atoms: [], savedAt: "2026-12-10 10:00" }); return [o.date, (res.odd || []).length]; };
    return [t("5.12.2026"), t("06.12.26"), t("05/08/26"), t("25/12/26")]; });
  eq(r, [["05/12/26", 0], ["06/12/26", 0], ["05/08/26", 1], ["25/12/26", 1]], "a date far back, or after the file was saved, waits for a person");

  r = await p.evaluate(() => {
    const o = wcSameParts, d = "Type III. Mid LAD shows tubular 90-95% stenosis (diagram: 80%), TIMI III flow.";
    return [o("HR 58/min; T inversion V4 - V6; sinus bradycardia, Biphasic T V1 - V3", "HR 58/min; sinus bradycardia T inversion V4-V6 Biphasic T V1 - V3"), o("No MR, Mild AR", "Mild MR, No AR"), o("LAD: mid 90%, distal 50%, RCA: normal", "LAD: mid 90%, RCA: normal, distal 50%"), o("Posted for PTCA, to LAD", "Posted for PTCA"), wcNoDia(d)];
  });
  eq(r, [true, false, false, false, "Type III. Mid LAD shows tubular 90-95% stenosis, TIMI III flow."], "the same words in another order are no correction; findings that change places are");
  r = await p.evaluate(async () => {
    const o = T.cag(); Object.assign(o.cag, { diagram: normalizeDiagramResult({ lesions: [{ vessel: "LAD", segment: "Proximal", percent: "90" }, { vessel: "LAD", segment: "Mid", percent: "70" }] }).diagram }); o.diagram = o.cag.diagram; const txt = wcRender("CAG", o).map((a) => a.t).join("|"), f = await wcReadFile(await T.edit(T.build("CAG", o), [["70% stenosis", "40-45% stenosis", "all"]]), "x.docx"), c = wcCompare(f, "CAG", o);
    const q = JSON.parse(JSON.stringify(c.obj)); return [c.changes.map((x) => x.path + "=" + x.now), /\(diagram: 70%\)/.test(wcRender("CAG", q).map((a) => a.t).join("|")), /\(diagram:/.test(txt)];
  });
  eq(r, [["cag.lad.lesions.1.percent=40-45"], true, false], "a corrected stenosis goes into its field although the diagram sheet says otherwise");
  r = await p.evaluate(async () => {
    const o = T.ptca(), t = o.proc.targets[0]; t.stents = [Object.assign({}, t.stents[0], { size: "2.5x37 (mid)", name: "Biomime Aura (mid)", site: "Mid LAD" }), Object.assign({}, t.stents[0], { size: "3.0x24", name: "Biomime Aura (prox)", site: "Proximal to Mid LAD" })];
    const ls = wcRender("PTCA", o).map((a) => a.t).filter((x) => wcStentLine(x) && /Aura/.test(x)), f = await wcReadFile(await T.edit(T.build("PTCA", o), [[ls[0], "3.0x24 Biomime Aura \u2013 Proximal to Mid LAD"], [ls[1], "2.5x37 Biomime Aura \u2013 Mid LAD"]]), "x.docx");
    const c = wcCompare(f, "PTCA", o), st = c.changes.filter((x) => x.stent), X = c.changes.reduce((a, x) => x.on ? wcWith(a, x.p, x.now) : a, o);
    const age = (v) => { const D = T.cag(), q = Object.assign(JSON.parse(JSON.stringify(D)), { age: v }), res = {}; wcTidy("CAG", q, wcFlat(D), res, { atoms: [{ t: ": 58 years, Female, Syst. HTN" }], savedAt: "2030-02-05 10:00" }); return (res.odd || []).length; };
    return [ls.length, st.every((x) => !x.on && /stent line/.test(x.hold)), X.proc.targets[0].stents.map((x) => x.size), age("38"), age("58"),
      wcSigned([["Dr. P. J. Nathani (Professor & Head)", "Dr. P. J. Nathani"], ["Dr. Milind Phadke, Dr. Zohaib Shaikh (Additional Professor)", "Dr. Milind Phadke, Dr. Zohaib Shaikh"], ["Dr Ashish, Dr Ankita (Cardiology registrar)", "Dr Ashish"]]), wcSigned([["Dr. Milind Phadke (Additional professor)", "Dr. Milind Phadke"]])];
  });
  eq(r, [2, true, ["2.5x37 (mid)", "3.0x24"], 1, 0, "Dr Ashish", "Dr. Milind Phadke"], "stents listed the other way round stay as they were; an age the file gives two ways waits; the seniors' usual bold is no signature");
  console.log("== the screen, from file to registry");
  await p.evaluate(() => {
    window.LOG = []; S.cfg.sheetUrl = "https://script.google.com/macros/s/x/exec"; S.cfg.editKey = "k"; S.cfg.userName = "Dr Resident Test";
    const D = T.cag(), P = T.ptca();
    T.rows = [{ id: "CAG 2030!2", ptype: "CAG", o: D }, { id: "CAG 2030!3", ptype: "CAG", o: Object.assign(T.cag(), { name: "RAMESH OTHER", cagNo: "9010/2030", ipdNo: "71111" }) }, { id: "PTCA 2030!2", ptype: "PTCA", o: P }];
    const row = (x) => ({ id: x.id, ptype: x.ptype, name: x.o.name, cagNo: x.o.cagNo, ptcaNo: x.o.ptcaNo || "", date: x.o.date, ipd: x.o.ipdNo, wordAt: x.at || "", wordBy: x.by || "", wordText: !!x.text });
    window.fetch = async (u, q) => { const m = JSON.parse(q.body); LOG.push(m); let a = { ok: true, canEdit: true, v: 16 };
      if (m.action === "list") a.cases = T.rows.map(row);
      if (m.action === "fetchCase") { const x = T.rows.find((y) => y.id === m.id); Object.assign(a, { found: true, ptype: x.ptype, caseJson: JSON.stringify(x.o), fields: [["Saved by", "Typist One"], ["Word report text", x.text || ""], ["Word file saved", x.fsaved || ""], ["Saved at", x.savedAt || ""]], lesions: [] }); }
      if (m.action === "append") { const x = T.rows.find((y) => y.id === m.orig.id), g = (h) => m.values[m.headers.indexOf(h)]; x.o = JSON.parse(m.caseJson); x.at = g("Word corrected"); x.by = g("Word corrected by"); x.text = g("Word report text"); x.fsaved = g("Word file saved"); x.saved = g("Saved by"); }
      return { text: async () => JSON.stringify(a) }; };
    S.step = "registry"; render();
    T.give = (list) => wcAdd({ files: list.map(([u, n]) => new File([u], n)), value: "" });
  });
  r = await p.evaluate(async () => {
    const D = T.rows[0].o, P = T.rows[2].o;
    await T.give([[await T.edit(T.build("CAG", D), [["9001/2030", "9010/2030", "all"], ["12.5", "11.5"]]), "a.docx"], [await T.edit(T.build("PTCA", P), [["2.75x24", "3.0x24", "all"], ["Patient asymptomatic and stable", "Patient had slow flow, treated, then stable"]]), "b.docx"], [new Uint8Array([1, 2, 3]), "c.docx"]]);
    const W = S.word.items; return [W.map((x) => x.state), W.slice(0, 2).map(wcCan), wcNeeds(W[0]).map((x) => typeof x === "string" ? "block" : "tick"), W[1].r.changes.map((c) => c.path), W[1].r.left.length];
  });
  eq(r, [["ready", "ready", "bad"], [true, true], [], ["proc.targets.0.stents.0.size"], 1], "a taken number is left out and listed, a stent goes in, a broken file is named");
  if (process.env.SHOT) await p.locator("#wordcard").screenshot({ path: process.env.SHOT });
  r = await p.evaluate(async () => {
    const W = S.word.items, held = wcHeld(W[0]); wcTick(W[0].id, W[0].r.changes.findIndex((c) => c.path === "cagNo")); const block = wcCan(W[0]); wcTick(W[0].id, W[0].r.changes.findIndex((c) => c.path === "cagNo")); LOG.length = 0; await wcSaveAll(); await new Promise((q) => setTimeout(q, 50));
    const w = LOG.filter((x) => x.action === "wordLog"), a = LOG.filter((x) => x.action === "append");
    return { held: held.map((x) => [x.p, x.was, x.now]), block, inRow: wcLog(T.rows[0].o)[0].h.map((x) => [x.p, x.ck]), col: /kept 9001\/2030, the Word file says 9010\/2030.*check against the paper/.test(a[0].values[a[0].headers.indexOf("Word changes (typed \u2192 Word)")]), st: W.map((x) => x.state), no: T.rows[0].o.cagNo, hb: T.rows[0].o.blood.hb, size: T.rows[2].o.proc.targets[0].stents[0].size, text: [!!T.rows[0].text, /slow flow/.test(T.rows[2].text)], by: [T.rows[0].saved, T.rows[0].by], util: JSON.stringify(a[1].invUse) === JSON.stringify(invUseOf(T.ptca())), log: w.map((x) => [x.accId, x.typist, x.left.length, x.w]), gemini: LOG.filter((x) => /gemini|scan/i.test(x.action)).length };
  });
  eq(r, { held: [["cagNo", "9001/2030", "9010/2030"]], block: false, inRow: [["cagNo", 1]], col: true, st: ["saved", "saved", "bad"], no: "9001/2030", hb: "11.5", size: "3.0x24", text: [true, true], by: ["Typist One", "No name in bold"], util: true, log: [["b:20300201-0001_test", "Typist One", 0, 1], ["", "Typist One", 1, 1]], gemini: 0 }, "saved: fields, text only where needed, typist and resident both kept, stock list the same");
  r = await p.evaluate(async () => { wcClear(); S.word.items = []; const o = T.rows[2].o; await T.give([[T.build("PTCA", o), "again.docx"]]); return [S.word.items[0].state, wcEmpty(S.word.items[0])]; }); eq(r, ["ready", true], "the corrected case, read again, has nothing new");
  r = await p.evaluate(async () => {
    const x = T.rows[2], keep = JSON.stringify(x.o), u = T.lastFile = await T.edit(T.build("PTCA", x.o), [["3.0x24", "3.5x24", "all"]]);
    S.word.items = []; await T.give([[u, "one.docx"]]); wcSure(S.word.items[0].id); const st = await wcSave(S.word.items[0].id, true);
    x.o = Object.assign({}, x.o, { name: x.o.name }); x.o.blood = Object.assign({}, x.o.blood, { tlc: "7777" }); const later = JSON.stringify(x.o);      // corrected in the app since
    S.word.items = []; await T.give([[u, "copy of one.docx"]]); const it = S.word.items[0], out = [wcEmpty(it), wcCan(it)]; await wcSaveAll(); const same = JSON.stringify(x.o) === later; x.o = JSON.parse(keep); x.text = ""; return [st].concat(out, same);
  });
  eq(r, [true, true, false, true], "the same file again, under another name, never undoes a later correction");

  console.log("== the button inside the opened report");
  r = await p.evaluate(async () => {
    S.word.items = []; S.shared.cases = T.rows.map((x) => normCase({ id: x.id, ptype: x.ptype, name: x.o.name, cagNo: x.o.cagNo, ptcaNo: x.o.ptcaNo || "", date: x.o.date, ipd: x.o.ipdNo })); S.shared.canEdit = true; T.last = {};
    const open = async (row) => { S.edit = null; await editSharedCase(row.id); };
    await open(T.rows[0]); const btn = !!document.getElementById("wcRepFile"), D = S.D;
    const give = async (u, n) => wcRepAdd({ files: [new File([u], n)], value: "" });
    await give(T.build("CAG", T.rows[1].o), "other.docx"); const other = S.word.items.map((x) => [x.state, x.err]);
    const u = await T.edit(T.build("CAG", T.rows[0].o), [["11.5", "10.5"]]);
    await give(u, "fix.docx"); const it = S.word.items[0]; if (!it.r) throw new Error(it.err); const st = [it.state, wcCan(it), it.r.changes.map((c) => c.path), document.body.innerHTML.includes("Save to registry")];
    await wcSave(it.id); const after = [it.state, S.D.blood.hb, T.rows[0].o.blood.hb, wcRepDirty(), S.edit.obj === S.D, !!T.rows[0].text];
    S.D.blood.hb = "9"; await give(u, "x.docx"); const dirty = S.word.items.length === 1 && S.word.items[0] === it;
    return { btn, other: other[0][0] === "bad" && /belongs to RAMESH/.test(other[0][1]), st, after, dirty };
  });
  eq(r, { btn: true, other: true, st: ["ready", true, ["blood.hb"], true], after: ["saved", "10.5", "10.5", false, true, true], dirty: true }, "another patient's file refused, the open report follows, typed changes are not lost");

  r = await p.evaluate(async () => {                       // an inbox report: no edit banner, the screen is newer than the sheet
    S.edit = null; S.step = "review"; S.D = T.cag(); S.D.blood.hb = "8"; const u = T.build("CAG", T.rows[0].o); await wcRepAdd({ files: [new File([u], "i.docx")], value: "" }); return S.word.items[0].err;
  });
  ok(/Save this report first/.test(r), "an inbox report typed on but not saved is not replaced", r);
  console.log("== the same file corrected twice, and copies");
  r = await p.evaluate(async () => {
    const o = T.cag(), u0 = T.build("CAG", o), u1 = await T.edit(u0, [["12.5", "11.5"]]), u2 = await T.edit(u0, [["12.5", "10.5"], ["82/min", "88/min"]]);
    const f = (u) => wcReadFile(u, "x.docx"), show = (q) => [q.changes.map((c) => c.path + "=" + c.now + (c.back ? " back" : "")).sort(), q.left.length];
    const r1 = wcCompare(await f(u1), "CAG", o), t1 = (await f(u1)).text;
    const second = wcCompare(await f(u2), "CAG", r1.obj, t1), undone = wcCompare(await f(u0), "CAG", r1.obj, t1);
    const app = JSON.parse(JSON.stringify(r1.obj)); app.blood.hb = "13.0";        // corrected in the app since
    return [show(second), show(undone), show(wcCompare(await f(u0), "CAG", app, t1)), show(wcCompare(await f(u1), "CAG", r1.obj, t1))];
  });
  eq(r, [[["blood.hb=10.5", "exam.pulse=88"], 0], [["blood.hb=12.5 back"], 0], [[], 0], [[], 0]], "a second round builds on the first; going back needs a person; an app correction is kept");

  console.log("== files the typing PCs sent");
  r = await p.evaluate(async () => {
    S.edit = null; S.word.items = []; S.step = "registry"; T.last = {}; T.rows[0].o = T.cag(); T.rows[2].o = T.ptca(); T.rows.forEach((x) => { x.text = ""; x.at = x.by = ""; });
    const D = T.rows[0].o, P = T.rows[2].o, core = (u, by, day) => readZipBytes(u).then((l) => makeZip(l.concat([{ name: "docProps/core.xml", data: new TextEncoder().encode('<cp:coreProperties><cp:lastModifiedBy>' + by + '</cp:lastModifiedBy><dcterms:modified xsi:type="x">2030-02-' + (day || "05") + 'T05:00:00Z</dcterms:modified></cp:coreProperties>') }])));
    const files = { a: await core(await T.edit(T.build("CAG", D), [["12.5", "11.5"]]), "Dr Kiran R"), b: await T.edit(T.build("PTCA", P), [["2.75x24", "3.0x24", "all"]]), c: await core(await T.edit(T.build("CAG", D), [["12.5", "11.0"]], { noStamp: true }), "x", "04"), d: T.build("CAG", T.rows[1].o),
      e: await core(await T.edit(T.build("CAG", T.rows[1].o), [["12.5", "10.9"]], { noStamp: true }), "x"), f: await core(await T.edit(T.build("PTCA", P), [["2.75x24", "3.0x24", "all"], [String(P.blood.hb), "9.9"]], { noStamp: true }), "x") };
    T.rows[1].savedAt = "2030-02-06 10:00:00";                  // saved in the app after the file
    const st = { a: "waiting", b: "waiting", c: "waiting", d: "waiting", e: "waiting", f: "waiting" }, old = window.fetch; T.marks = {}; LOG.length = 0;
    window.fetch = async (u, q) => { const m = JSON.parse(q.body); let a = null;
      if (m.action === "wordClaim") { const l = Object.keys(st).filter((k) => st[k] === "waiting").slice(0, m.max); l.forEach((k) => { st[k] = "being read"; }); a = { files: l.map((k) => ({ sha: k, name: k + ".docx", pc: "Typing PC 1" })), wait: Object.values(st).filter((x) => x === "needs a person").length, pcs: [{ pc: "Typing PC 1", min: 3 }] }; }
      if (m.action === "wordFile") a = { b64: bytesToB64(files[m.sha]) };
      if (m.action === "wordMark") { st[m.sha] = m.status; T.marks[m.sha] = m; a = {}; }
      if (m.action === "wordPend") a = { files: Object.keys(st).filter((k) => st[k] === "needs a person").map((k) => ({ sha: k, name: k + ".docx", pc: "Typing PC 1", note: "" })) };
      return a ? { text: async () => JSON.stringify(Object.assign({ ok: true, v: 16 }, a)) } : old(u, q); };
    S.cfg.userName = ""; await wcAuto(true); await wcAuto(true);
    const auto = [Object.assign({}, st), T.rows[0].o.blood.hb, T.rows[0].by, T.rows[2].o.proc.targets[0].stents[0].size, T.marks.b.note, T.marks.c.note, T.marks.e.note, T.rows[2].o.blood.hb, T.rows[1].o.blood.hb, !!T.rows[1].text, T.rows[1].by || "", S.word.wait];
    S.cfg.userName = "Dr Resident Test"; await wcReview(); const items = S.word.items.map((x) => x.q + ":" + x.state).sort();
    const c = S.word.items.find((x) => x.q === "e"); await wcIgnore(c.id);
    window.fetch = old; return { auto, items, end: [st.e, wcMarks(T.rows[2].o).f.map((x) => [x.was, x.now, x.ck]).sort()], gemini: LOG.filter((x) => /batch|gemini/i.test(x.action)).length };
  });
  eq(r.auto, [{ a: "done", b: "done", c: "done", d: "done", e: "needs a person", f: "done" }, "11.5", "No name in bold", "3.0x24", "1 values changed, 0 kept as text", "older copy, a newer file of this case is already in", "the app saved this case after the file was last saved in Word", "9.9", "12.5", true, "", 1], "every matched file goes in, one from before 14.14 too; an older copy takes nothing; one the app has saved since waits");
  eq([r.items, r.end, r.gemini], [["e:ready"], ["ignored", [["12.5", "9.9", null], ["2.75x24", "3.0x24", 1]]], 0], "the stent waits for the sticker check, the old file for a person");

  console.log("== is the watcher working");
  r = await p.evaluate(async () => {
    const H = 3600000, now = Date.now(), pc = (h, x) => Object.assign({ pc: "PC", t: now - h * H, min: h * 60, v: 2, folders: 3, missing: 0, refused: 0 }, x || {}), day = (h) => ({ savedAt: wcStampNow(new Date(now - h * H)) });
    const k = (p, c) => { const x = wcPcState(p, c); return x.ok ? "ok" : x.bad ? "bad" : "quiet"; };
    const out = [k(pc(0)), k(pc(60), []), k(pc(100), [day(1)]), k(pc(100), [day(1), day(49)]), k(pc(0, { missing: 1 })), k(pc(0, { refused: 2 }))];
    const keep = [S.step, S.shared.cases, S.word.pcs, S.edit]; S.edit = null; S.step = "registry"; S.shared.cases = [day(1), day(49)].map(normCase); S.word.pcs = [pc(0), Object.assign(pc(100), { pc: "PC <b>2" })]; S.word.late = 2; render();
    const w = document.getElementById("wcwrong"), st = document.getElementById("wcstate"); out.push(/PC <b>2: not heard from/.test(w.textContent) && /2 files came in/.test(w.textContent) && !/PC: working/.test(w.textContent), /✓ PC: working/.test(st.textContent), st.querySelectorAll(".linkbtn").length);
    S.word.pcs = [pc(0)]; S.word.late = 0; render(); out.push(!document.getElementById("wcwrong")); [S.step, S.shared.cases, S.word.pcs, S.edit] = keep; render(); return out;
  });
  eq(r, ["ok", "quiet", "quiet", "bad", "bad", "bad", true, true, 1, true], "a PC switched off is no fault; silence on two working days, a lost folder and unread files are");

  r = await p.evaluate(async () => {
    const run = async (type, valves, edits, lineAfter, line) => {
      const o = type === "PTCA" ? T.ptca() : T.cag(); Object.assign(o.valves, valves); o.rwma.aAlAs = true;
      const f = await wcReadFile(await T.edit(T.build(type, o), edits || []), "x.docx");
      const i = f.atoms.findIndex((a) => lineAfter.test(a.t)); if (i < 0) throw new Error("no echo line"); if (edits === 0 && type === "CAG") f.atoms = f.atoms.filter((a) => !/Mitral reg/.test(a.t)); else if (edits === 0) f.atoms[i].t = wcRender(type, wcWith(o, ["valves", "mr"], "")).find((a) => lineAfter.test(a.t)).t;   // the MR taken out: its own line in a CAG, part of the sentence in a PTCA
      if (line) f.atoms.splice(i + 1, 0, Object.assign({}, f.atoms[i], { t: line }));
      const q = wcCompare(f, type, o, ""), v = (x) => /^valves/.test(x.path || x.p);
      return [q.changes.filter(v).map((c) => c.path.slice(7) + ":" + c.was + ">" + c.now + (c.on ? "" : " held")), (q.kept || []).filter(v).map((k) => k.p.slice(7) + ":" + k.was + "/" + k.now)];
    };
    const E = /2d Echo/, out = [], M = "Mild Mitral regurgitation";
    for (const t of ["CAG", "PTCA"]) out.push(await run(t, { mr: "Mild" }, 0, E, "No MR, No AR, No TR, No PAH"), await run(t, { mr: "Mild" }, [], E, "NO MR/TR/AR/PAH"),
      await run(t, { mr: "Mild" }, 0, E, "Mild MR, No AR, No TR, No PAH"), await run(t, { mr: "Mild" }, [[M, "Moderate Mitral regurgitation"]], E, ""), await run(t, { mr: "Mild" }, 0, E, ""));
    return out;
  });
  const vw = [[["mr:Mild> held"], []], [[], ["mr:Mild/No MR"]], [[], []], [["mr:Mild>Moderate"], []], [["mr:Mild>"], []]];
  eq(r, vw.concat(vw), "a ticked valve stays when an added line says No MR; a severity corrected in its sentence goes in");

  console.log("== what came from Word, shown");
  r = await p.evaluate(async () => {
    const o = T.ptca(), LEFT = "Patient had slow flow, treated, then stable"; let P = o; const rd = (u) => wcReadFile(u, "x.docx");
    const u1 = await T.edit(T.build("PTCA", o), [["2.75x24", "3.0x24", "all"], ["Patient asymptomatic and stable", LEFT]], { add: [["Patient asymptomatic", "Review after 2 weeks with ECG"]] }).catch(() => null) || await T.edit(T.build("PTCA", o), [["2.75x24", "3.0x24", "all"], ["Patient asymptomatic and stable", LEFT]]);
    const apply = (P, f, before, at) => { const q = wcCompare(f, "PTCA", P, before); let n = P; q.changes.forEach((c) => { n = wcWith(n, c.p, c.now); }); n = JSON.parse(JSON.stringify(n)); n._word = { log: wcLog(n).concat([{ at, by: "Dr A", saved: at, from: "sent by PC 1", f: q.changes.map((c) => ({ p: c.path, was: c.was, now: c.now })), t: q.left.map((x) => ({ was: x.was, now: x.now, after: x.after })) }]) }; return [n, q]; };
    const f1 = await rd(u1), [P1, q1] = apply(P, f1, "", "2030-02-05 11:10");
    const again = wcCompare(f1, "PTCA", P1, f1.text), body = (await rd(T.build("PTCA", P1))), same = wcCompare(body, "PTCA", P1, f1.text);
    // the marked report, corrected once more: on the starred value itself
    const u2 = await T.edit(T.build("PTCA", P1), [["3.0x24", "3.5x24", "all"], ["slow flow, treated", "no reflow, treated"]]), f2 = await rd(u2), [P2, q2] = apply(P1, f2, f1.text, "2030-02-06 09:00");
    const m = wcMarks(P2), flat = (t, o) => wcXml(t, o).replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, ""), txt = flat("PTCA", P2), rec = ptcaRecord(P2); wcRow(rec, P2);
    P2.proc.targets[0].stents[0].size = "2.5x24"; const m3 = wcMarks(P2); 
    const D = T.cag(); D._word = { log: [{ at: "2030-02-05 11:20", by: "Dr A", saved: "", f: [{ p: "blood.hb", was: "13", now: "12.5" }, { p: "exam.pulse", was: "80", now: "82" }], t: [{ was: "", now: "Review in 2 weeks", after: wcRender("CAG", T.cag()).find((a) => /Aggressive control/.test(a.t)).t }] }] };
    const addT = flat("CAG", D); const marks = wcCellMarks(caseRecord(D)).map((x) => x.h);
    S.edit = null; S.batchCase = null; S.D = D; S.step = "review"; S.word.items = []; render();
    return { n1: [q1.changes.length, q1.left.length], again: [again.changes.length, again.left.length], same: [same.edits], n2: [q2.changes.map((c) => c.was + ">" + c.now), q2.left.length],
      m: [m.f.map((x) => x.was + ">" + x.now), m.t.length, /asymptomatic/.test(m.t[0].was) && /no reflow/.test(m.t[0].now)], clean: [/3\.5x24/.test(txt), /no reflow/.test(txt), /\*|typed:|Changed in Word/.test(txt)], col: rec.fields.filter((x) => /typed →|wording/.test(x[0])).map((x) => x[1].length > 20),
      later: m3.f.length, added: /Review in 2 weeks\n/.test(addT), marks, dom: [document.querySelectorAll(".srcb.word").length, !!document.querySelector(".wchist")] };
  });
  const col = await p.evaluate(() => { S.cfg.userName = "Dr X"; const P = T.ptca(); P._word = { log: [{ at: "2030-02-05 11:20", by: "Dr A", saved: "", f: [{ p: "proc.targets.0.stents.0.size", was: "2.5x24", now: "2.75x24", ck: 1 }], t: [] }] }; S.P = P; S.step = "ptcaReview"; const c = () => { const q = appendPayload(ptcaRecord(P)); return /check against the sticker/.test(q.values[q.headers.indexOf(WC_CH_COL)]); }; const a = c(); wcStentOk(); return [a, c(), wcMarks(P).f.length]; });
  eq(col, [true, false, 1], "the sticker reminder goes when a person has checked it, the change stays marked");
  console.log("  " + JSON.stringify(r.marks));
  delete r.marks; eq(r, { n1: [1, r.n1[1]], again: [0, 0], same: [0], n2: [["3.0x24>3.5x24"], 1], m: [["2.75x24>3.5x24"], r.n1[1], true], clean: [true, true, false], col: [true, true], later: 0, added: true, dom: [2, true] }, "typed value kept through two rounds, the printed report clean, dropped when the app changes the value");

  console.log("== the name in bold, the typist's changes, the tab");
  r = await p.evaluate(async () => {
    const bold = async (type, line, part, tag) => { const l = await readZipBytes(T.build(type, type === "PTCA" ? T.ptca() : T.cag())), f = l.find((x) => x.name === "word/document.xml"); let t = new TextDecoder().decode(f.data), n = 0;
      t = t.replace(/<w:r><w:rPr>((?:(?!<\/w:rPr>)[\s\S])*)<\/w:rPr><w:t[^>]*>([^<]*)<\/w:t><\/w:r>/g, (m, pr, x) => { if (wcUnesc(x) !== line) return m; n++; const at = x.indexOf(part), run = (y, b) => y ? "<w:r><w:rPr>" + (b ? pr.replace(/(<w:rFonts[^>]*>)/, "$1" + tag) : pr) + '</w:rPr><w:t xml:space="preserve">' + y + "</w:t></w:r>" : ""; return run(x.slice(0, at)) + run(part, 1) + run(x.slice(at + part.length)); });
      if (!n) throw new Error("line not found: " + line); f.data = new TextEncoder().encode(t); return makeZip(l); };
    const who = async (...a) => (await wcReadFile(await bold(...a), "x.docx")).signed, L = "Dr Saif, Dr Yogesh (Cardiology registrar)";
    const names = [(await wcReadFile(T.build("CAG", T.cag()), "x")).signed, (await wcReadFile(T.build("PTCA", T.ptca()), "x")).signed, await who("CAG", L, "Dr Saif", "<w:b/>"), await who("PTCA", L, "Yogesh", '<w:b w:val="1"/>'), await who("CAG", L, L, "<w:b/>"), await who("CAG", L, "Dr Saif", '<w:b w:val="0"/>')];
    // a scan, a typist's change, a resident's change, one field
    const D = T.cag(); D.blood.hb = "12.8"; D._accId = "p:t1"; const o = accSnaps(); o["p:t1"] = { type: "CAG", at: Date.parse("2030-02-05T04:00:00Z"), base: accCopy(D), slots: ["s1"], rb: {}, th: {}, pa: {}, leaves: {}, filled: {} }; accSnapsPut(o);
    S.edit = null; S.batchCase = null; S.D = D; S.step = "review"; S.word.items = []; D.blood.hb = "12.5"; render(); const wait = [document.querySelectorAll(".srcb.typist").length, document.querySelectorAll(".src-scan").length > 10];
    S.cfg.userName = "Typist One"; wcTypNote(D); wcTypNote(D); D._word = { log: [{ at: "2098-02-05 11:20", by: "Dr Saif", saved: "2098-02-05 11:10", f: [{ p: "blood.hb", was: "12.5", now: "11.5" }], t: [] }] }; D.exam.pulse = "90"; D.blood.hb = "11.5"; wcTypNote(D); render();
    const h = wcHist(D)["blood.hb"].map((x) => x.src + ":" + x.v); [...document.querySelectorAll(".srcb.word")][0].click(); const pop = document.querySelectorAll("#srcpop div").length;
    const mk = wcCellMarks(caseRecord(D)).map((m) => m.h + "=" + m.src);
    // the tab
    S.step = "batch"; S.batch.list = []; S.batch.tab = "word"; S.word.wait = 0; S.word.items = [{ id: 991, q: "z", file: "old.docx", state: "bad", err: "could not be read", why: "downloaded before version 14.14" }]; S.shared.cases = [normCase({ id: "PTCA 2030!9", ptype: "PTCA", name: "STENT CASE", ptcaNo: "9009AP1", wordCheck: true })]; render();
    const t = document.getElementById("batchLists").textContent, tabs = [...document.querySelectorAll(".tabs .tab")].map((x) => x.textContent).pop();
    return { names, wait, log: D._typ.log.length, h, pop, mk, tab: [tabs, /Waits because: downloaded before/.test(t), /STENT CASE/.test(t)] };
  });
  eq(r, { names: ["", "", "Dr Saif", "Dr Yogesh", "Dr Saif and Dr Yogesh", ""], wait: [1, true], log: 2, h: ["scan:12.8", "typist:12.5", "word:11.5"], pop: 3, mk: ["Hb=word", "Pulse (/min)=typist"], tab: ["To check: Word file changes2", true, true] }, "the bold name is read; scan, typist and Word are told apart; the last tab holds what waits");
  // unsigned first, then the name made bold: the changes get the name
  r = await p.evaluate(async () => {
    const o = T.cag(); T.rows[0].o = o; T.rows[0].text = ""; S.word.items = []; S.step = "registry"; S.cfg.userName = "X"; const f = await wcReadFile(await T.edit(T.build("CAG", o), [["12.5", "11.5"]]), "a.docx"), c = normCase({ id: "CAG 2030!2", ptype: "CAG", name: o.name, cagNo: o.cagNo });
    const go = async (f) => { const it = { id: ++wcState().seq, q: "q", pc: "PC 1", f, file: "a.docx", auto: true }; await wcLoad(it, c); await wcSave1(it); return wcLog(T.rows[0].o).map((e) => e.by + "/" + e.u); };
    const a = await go(Object.assign({}, f, { savedBy: "User" })), b = await go(Object.assign({}, f, { savedBy: "User", signed: "Dr Saif" })); return [a, b, T.rows[0].by];
  });
  eq(r, [["No name in bold/1"], ["Dr Saif/0"], "Dr Saif"], "a name made bold later stands for the earlier round too");
  // every change bears a name, and without one there is no editing
  r = await p.evaluate(async () => {
    const D = T.cag(), e = (by, u) => ({ at: "2098-02-05 11:20", by, u, saved: "", f: [{ p: "blood.hb", was: "12.5", now: "11.5" }], t: [] }), chip = (src) => [...document.querySelectorAll(".srcb." + src)].map((x) => x.textContent);
    S.cfg.userName = "Dr Siddhant"; D.blood.hb = "11.5"; D._typ = { scan: "2030-02-05 09:10", log: [{ at: "2030-02-05 10:02", by: "Dr Siddhant", f: [{ p: "exam.pulse", was: "80", now: "82" }] }] }; D._word = { log: [e("Dr Saif", 0)] };
    S.edit = null; S.batchCase = null; S.D = D; S.step = "review"; render(); const a = [chip("typist"), chip("word"), !!document.getElementById("namelock"), !!document.querySelector("#app [inert]")];
    D._word = { log: [e("No name in bold", 1)] }; render(); const b = chip("word");
    const tryOne = async (x, pl) => { try { await sheetApi(x, pl); return "sent"; } catch (e) { return /name first/.test(e.message) ? "refused" : "sent"; } };
    S.cfg.userName = "typing"; render(); const lock = [!!document.getElementById("namelock"), !!document.querySelector("#app [inert] [data-p]"), await tryOne("batchDraft", {}), await tryOne("list"), await tryOne("append", { wordRows: [] })];
    S.step = "batch"; render(); lock.push(!!document.getElementById("namelock")); S.step = "settings"; render(); lock.push(!!document.getElementById("namelock"));
    S.step = "review"; render(); const i = document.getElementById("nameIn"); i.value = "Dr Priya"; i.oninput(); render(); lock.push(document.getElementById("nameIn").value); nameSet(); lock.push(S.cfg.userName, !!document.getElementById("namelock"), !!document.querySelector("#app [inert]"));
    return { a, b, lock };
  });
  eq(r, { a: [["Dr Siddhant"], ["* Dr Saif"], false, false], b: ["* No name in bold"], lock: [true, true, "refused", "sent", "sent", true, false, "Dr Priya", "Dr Priya", false, false] }, "names on the marks; no editing without a name");
  eq(errs, [], "no script errors");
  if (process.env.OUT) for (const t of ["CAG", "PTCA"]) fs.writeFileSync(path.join(process.env.OUT, t + ".docx"), Buffer.from(await p.evaluate((t) => Array.from(T.build(t, t === "PTCA" ? T.ptca() : T.cag())), t)));
  await b.close(); console.log("\n" + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
