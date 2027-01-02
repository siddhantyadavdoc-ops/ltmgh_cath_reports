/* PTCA proforma v3.0 (14.40): lesion pages, repeats and the report, on made-up cases in the real page:
     NODE_PATH=$(npm root -g) node word/test/test_lesions.js            (needs playwright) */
"use strict";
const path = require("path"), fs = require("fs"), vm = require("vm");
const { chromium } = require("playwright");
let pass = 0, fail = 0;
const eq = (a, b, w) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.log("  ✗ " + w + "\n      got  " + JSON.stringify(a) + "\n      want " + JSON.stringify(b)); } };
const ok = (a, w) => eq(!!a, true, w);
(async () => {
  const b = await chromium.launch(), p = await b.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await p.route(/^https?:/, (r) => r.abort());
  await p.goto("file://" + path.join(__dirname, "../../site/index.html"), { waitUntil: "domcontentloaded" }); await p.waitForTimeout(1000);
  const r = await p.evaluate(() => {
    const o = {}, red = (t) => t.split(UNREAD).join("[red]");
    const clone = (x) => JSON.parse(JSON.stringify(x));
    const merge = (res) => { S.mode = "PTCA"; S.imgs = {}; S.res = {}; Object.keys(res).forEach((k) => { S.res[k] = normalizePtcaResult(clone(res[k])); });
      return ptcaMergeOf(PSLOTS.filter((s) => S.res[s.slot])).P; };
    const steps = (P) => P.proc.steps.map((x) => x.no + " " + (x.vessel || []).join("+") + " " + (x.seg || []).join("-"));
    const tell = (P) => ptcaNarrativeParas(P).map(red);
    const hdr = { proc: { side: "Right", route: "Radial", sheath: "6", utilAttached: "no" } };
    // the case the form was made for: OM first, then a direct stent over a floating wire
    const om = { no: "1", vessel: ["OM1"], cross: ["Simple"], crossSupport: ["balloon"], predil: "Simple", device: "Stent", stent1: "3.5x18 Ultimaster Tansei", post: "Simple" };
    const lad = { no: "2", vessel: ["LAD"], seg: ["Mid", "Proximal"], direct: true, device: "Stent", stent1: "3.0x33 Ultimaster Tansei", position: ["Floating wire"], why: ["Movement"], supStent: ["Buddy wire"], post: "Simple" };
    const q1 = { name: "ASHA TESTCASE", ptcaNo: "9001AP901", date: "02/02/30" }, q3 = Object.assign({ layout: "lesions", steps: [om, lad] }, hdr);
    let P = merge({ q1, q3 });
    o.main = tell(P); o.title = ptcaProcTitle(P); o.stents = stentLines(P); o.to = P.proc.to;
    o.hw = hardwareLines(P).filter((t) => /stent/i.test(t));
    o.docx = wcRender("PTCA", P).map((a) => a.t).filter((t) => /floating wire/.test(t)).length;
    S.P = P; S.step = "ptcaReview"; render(); o.screen = [/Lesion 1 — treated first/.test(document.body.innerText), /same page/i.test(document.body.innerText)];
    // stent ticked, nothing written: a red blank, not silence
    P = merge({ q1, q3: Object.assign({}, q3, { steps: [{ vessel: ["RCA"], device: "Stent" }] }) });
    o.blank = tell(P)[1]; o.blankTitle = ptcaProcTitle(P); o.blankHw = hardwareLines(P).filter((t) => /stent/i.test(t)).map(red);
    P.proc.targets[0].stents[0].size = "3*20"; o.blankFilled = /\[red\]/.test(tell(P)[1]);
    // page 3A, twice, out of order, with a repeat
    const rca = { no: "3", vessel: ["RCA"], seg: ["Distal"], device: "POBA", pre: "2.0x12 Sapphire", words: "Small vessel" }, pda = { no: "4", vessel: ["PDA"], device: "DEB", stent1: "2.5x20 Elutax" };
    const lm = { no: "5", vessel: ["LM"], seg: ["Ostial"], device: "Stent", stent1: "4.0x12 Xience", stent2: "4.0x8 Xience", overlap: "Prox first" };
    const A = { layout: "lesions", printedAs: "3A", steps: [rca, pda] }, B = { layout: "lesions", printedAs: "3A", steps: [lm] };
    P = merge({ q1, q3, q3b: B, q3c: A }); o.five = steps(P); o.fiveDup = P.proc.stepDup.length; o.fiveText = tell(P); o.fiveTitle = ptcaProcTitle(P);
    P = merge({ q1, q3, q3b: A, q3c: A }); o.twice = steps(P); o.twiceDup = P.proc.stepDup.map((d) => [d.a, d.b, d.sure]);
    S.P = P; render(); o.twiceScreen = /The same page was added twice/.test(document.body.innerText);
    stepsSame(0, false); o.twiceBack = [steps(S.P).length, S.P.proc.targets.length];
    // the second photo read a little differently: still one page; much differently: a person decides
    const A2 = clone(A); A2.steps[0].words = "Small vesel"; o.near = merge({ q1, q3, q3b: A, q3c: A2 }).proc.stepDup.map((d) => d.sure);
    const A3 = clone(A); A3.steps = [Object.assign({}, rca, { pre: "1.5x10 Ryurei", words: "", supPre: ["Buddy wire"] }), Object.assign({}, pda, { stent1: "2.0x15 Agent", cross: ["Parallel"] })];
    P = merge({ q1, q3, q3b: A, q3c: A3 }); o.maybe = [P.proc.stepDup.map((d) => d.sure), P.proc.steps.length];
    S.P = P; S.P.proc.targets[0].note = "typed by hand"; stepsSame(0, true); o.maybeSame = [steps(S.P).length, S.P.proc.targets.length, S.P.proc.targets[0].note];
    // an ordinary page 3 used again for more lesions, and the same page 3 twice
    const again = { layout: "lesions", printedAs: "3", steps: [{ no: "1", vessel: ["RCA"], seg: ["Mid"], device: "Stent", stent1: "3.0x20 Xience" }] };
    o.again = steps(merge({ q1, q3, q3b: again })); o.page3twice = steps(merge({ q1, q3, q3b: { layout: "lesions", printedAs: "3", steps: [om, lad] } }));
    o.gap = (function () { const P = merge({ q1, q3, q3b: B }); S.P = P; return /Lesion 3 and 4 is missing/.test(stepsPanel(P)); })();
    // the utilization sheet fills what the page leaves out; stents shared by width
    const grid = { LAD: { guide: "EBU 3.5", wire: "BMW", balloon1: "2.0x12 Sapphire", balloon2: "3.5x12 NC Trek", stent1: "2.75x28 Xience", stent2: "3.5x15 Xience" } };
    P = merge({ q1, qu: { util: { grid } }, q3: Object.assign({}, q3, { steps: [{ no: "1", vessel: ["LAD"], seg: ["Distal"], predil: "Simple", device: "Stent", post: "Simple" }, { no: "2", vessel: ["LAD"], seg: ["Proximal"], direct: true, device: "Stent", post: "None" }] }) });
    o.util = P.proc.targets.map((t) => [t.guide, t.pre, t.stents[0].size, t.post]); o.utilFlag = P.unsure.filter((x) => /targets/.test(x));
    // page 4 tied to a lesion
    P = merge({ q1, q3, q4: { layout: "lesions", tech: { calciumLesion: ["2"], calcium: { rota: true, rotaName: "1.5" }, bifLesion: ["2"], bifTechniques: ["Provisional"], bifMb: ["LAD"], bifSb: ["Diagonal"] }, proc: { freeText: "Coronary perforation sealed with a balloon" } } });
    const t4 = tell(P); o.rota = t4.map((t) => /Rotablation/.test(t)); o.bif = P.proc.targets.map((t) => t.bifTech); o.free = t4.filter((t) => /perforation/.test(t));
    // two-stent bifurcation with a column for each branch: two stents, each printed once
    P = merge({ q1, q3: Object.assign({}, q3, { steps: [{ no: "1", vessel: ["LAD"], seg: ["Mid"], device: "Stent", stent1: "3.0x28 Xience" }, { no: "2", vessel: ["D1"], device: "Stent", stent1: "2.5x18 Xience" }] }), q4: { tech: { bifLesion: ["1", "2"], bifTechniques: ["TAP"], bifMb: ["LAD"], bifSb: ["Diagonal"] } } });
    o.tap = stentLines(P);
    // doubts point at the value's own field and page
    P = merge({ q1, q3, q3b: Object.assign({}, A, { unsure: ["steps[0].pre"], where: { "steps[0].pre": [10, 10, 20, 20] } }) }); S.P = P; S.step = "ptcaReview";
    o.flag = [P.unsure.filter((x) => /targets/.test(x)), rvSlotOf("proc.targets.2.pre"), rvBoxOf("proc.targets.2.pre")];
    // the older printings are read as before
    P = merge({ q1, q3: { layout: "tables", proc: { to: ["Prox LAD"], side: "Right", route: "Radial" }, tech: { strategy: "Direct stenting" } }, qu: { util: { grid } } });
    o.old = [P.proc.steps.length, P.proc.targets.length, P.proc.targets[0].lesion, P.proc.targets[0].stents.length];
    // sorting: both copies of page 3A get a place; an older page 3 twice stays one sheet and a spare
    const place = (L) => { S.mode = "PTCA"; S.imgs = {}; S.res = {}; S.pool = freshPool(); L.forEach((c, i) => { S.pool.items.push({ id: i + 1, state: "done", sharp: 1, cls: normalizeSort(c), url: "", b64: "x", thumb: "" }); }); autoAssign();
      return ["q3", "q3b", "q3c"].map((k) => (S.imgs[k] ? S.imgs[k].poolId : 0)); };
    o.sort = place([{ printedPage: 7, sheet: 7, lesionNos: [3, 4] }, { printedPage: 7, sheet: 7, lesionNos: [3, 4] }, { printedPage: 7, sheet: 7, lesionNos: [5] }, { printedPage: 3, sheet: 3, lesionTable: true }]);
    o.sortOld = place([{ printedPage: 3, sheet: 3 }, { printedPage: 3, sheet: 3 }]);
    o.sortNew = place([{ printedPage: 3, sheet: 3, lesionTable: true }, { printedPage: 3, sheet: 3, lesionTable: true }]);
    S.step = "capture"; render(); o.long = Object.values(batchPromptSet()).filter((x) => !x || x.length > 49000).length;
    return o;
  });
  console.log(JSON.stringify(r.main, null, 1)); console.log(JSON.stringify(r.fiveText, null, 1));
  eq(r.title, "PTCA with stent to LAD+OM", "title"); eq(r.stents.length, 2, "both stents listed"); eq(r.docx, 1, "in the Word file"); eq(r.screen, [true, false], "review screen");
  ok(/^1\. OM1: .*with balloon support/.test(r.main[1]), "OM first, with balloon support");
  ok(/stent was moving with the cardiac cycle and breathing, so a floating wire was used.*3.0x33 Ultimaster Tansei balloon mounted stent system deployed directly, without predilation, across the lesion in Proximal to Mid LAD/.test(r.main[2]), "LAD direct over a floating wire");
  ok(/\[red\] balloon mounted stent/.test(r.blank), "red blank for an unwritten stent"); eq(r.blankTitle, "PTCA with stent to RCA", "title without a size"); eq(r.blankHw.length, 1, "red blank in hardware"); eq(r.blankFilled, false, "blank goes when filled");
  eq(r.five, ["1 OM1 ", "2 LAD Proximal-Mid", "3 RCA Distal", "4 PDA ", "5 LM Ostial"], "five lesions in order"); eq(r.fiveDup, 0, "no false repeat");
  eq(r.twice.length, 4, "the same 3A twice counts once"); eq(r.twiceDup, [["q3b", "q3c", true]], "and is said"); ok(r.twiceScreen, "on the screen"); eq(r.twiceBack, [6, 6], "put back by hand");
  eq(r.near, [true], "a small difference in reading is still one page"); eq(r.maybe, [[false], 6], "clear differences: kept and asked"); eq(r.maybeSame, [4, 4, "typed by hand"], "same page: taken out, typing kept");
  eq(r.again, ["1 OM1 ", "2 LAD Proximal-Mid", "3 RCA Mid"], "page 3 used again"); eq(r.page3twice.length, 2, "page 3 twice"); ok(r.gap, "missing lesion numbers");
  eq(r.util, [["EBU 3.5", "2.0x12 Sapphire", "2.75x28", "3.5x12 NC Trek"], ["EBU 3.5", "", "3.5x15", ""]], "utilization sheet shared"); eq(r.utilFlag.length, 2, "and flagged to check");
  eq(r.rota, [false, false, true, false, false, false].slice(0, r.rota.length), "rota with lesion 2"); eq(r.bif, ["", "Provisional"], "bifurcation with lesion 2"); eq(r.free.length, 1, "free text prints");
  eq(r.tap.length, 2, "two-stent bifurcation: two stents"); eq(r.flag, [["proc.targets.2.pre"], "q3b", { slot: "q3b", b: [10, 10, 20, 20] }], "flag points at page 3A");
  eq(r.old, [0, 1, "", 2], "older printing unchanged"); eq(r.sort, [4, 1, 3], "3A pages with different numbers first"); eq(r.sortOld.slice(1), [0, 0], "old page 3 twice is a spare"); eq(r.sortNew.slice(1).filter(Boolean).length, 1, "new page 3 twice is read"); eq(r.long, 0, "prompts fit");
  eq(errs, [], "no page errors");
  // the inbox scanner's page sorting
  const src = fs.readFileSync(path.join(__dirname, "../../apps-script/Code.gs"), "utf8"), cut = (n) => { const i = src.indexOf("function " + n + "("); return src.slice(i, src.indexOf("\n}\n", i) + 3); };
  const g = {}; vm.createContext(g); vm.runInContext(cut("batchMoreLesions_") + cut("batchParsePagesPtca_"), g);
  const pg = g.batchParsePagesPtca_({ pages: [{ slot: "q3", footer: "PTCA — Page 3 of 4", grid: true }, { slot: "q3", footer: "PTCA — Page 3A of 4" }, { slot: "q3", footer: "PTCA — Page 3 of 4", grid: true }, { slot: "q4", footer: "" }] }, true);
  g.batchMoreLesions_(pg); eq(pg.map((x) => x.slot), ["q3", "q3b", "q3c", "q4"], "script: PDF pages");
  const old = g.batchParsePagesPtca_({ pages: [{ slot: "q3" }, { slot: "q3" }] }, true); g.batchMoreLesions_(old); eq(old.map((x) => x.slot), ["q3", "q3"], "script: old page 3 twice stays a repeat");
  eq(g.batchParsePagesPtca_({ printedPage: 7, sheet: 7 }, false)[0].slot, "q3b", "script: one photo");
  await b.close(); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
