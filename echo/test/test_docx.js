/* The report's logic: reading → report, the checks, the Word file, and reading an edited Word file back. */
"use strict";
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { loadLogic } = require("./load_app.js");
const OUT = path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
const SK = "/root/.claude/skills/synced/17e7f2ea-1807-45a7-9076-4d6ba07b0b49_60e8f2f9-b239-46df-be8d-f774ddf64f2b/docx/scripts";

let failed = 0, passed = 0;
function ok(cond, what, extra) { if (cond) passed++; else { failed++; console.log("  ✗ " + what + (extra !== undefined ? "  →  " + JSON.stringify(extra) : "")); } }
function eq(a, b, what) { ok(JSON.stringify(a) === JSON.stringify(b), what, { got: a, want: b }); }
function section(t) { console.log("\n== " + t); }

const app = loadLogic();
const A = app.get("({ normalizeReading, issuesOf, registryRecord, reportFromFields, buildReportDocx, parseReportDocx, wordChanges, FIELDS, reportFileName, unsureKeys, PROMPT_PAGE, reportsFromRows, docxRows, readZipBytes, letterheadDoctors, composeRow })");

/* ---------- what the scanner would return ---------- */
const v1Front = { side: "front", form: "v1", name: "RAMESH B. KUMAR", age: "54 yrs", sex: "Male", date: "11.11.26", echoNo: "", clinical: "RHD, MS — for assessment",
  m: { la: "52", ao: "28 mm", intersinusAv: "30", lvidd: "46", lvids: "30", lvef: "55-60", la4c: "58 x 49", ra: "40", ivsd: "10", lvpwd: "9", rvid: "28" },
  rwma: { note: "Nil" },
  f2d: { mv: { struck: true, note: "Thickened, doming AML, restricted PML" }, ivc: { mm: "14" }, clot: { note: "LAA clot" }, peri: { struck: true } },
  unsure: ["m.la4c", "f2d.mv", "name"] };
const v1Back = { side: "back", form: "v1", wilkins: { t: "2", m: "2", sv: "3", c: "2", total: "9" }, dd: { note: "Grade I" },
  dop: { mv: { pg: "18", mg: "10-12", area: "0.9", reg: "Mild MR" }, av: { reg: "Trivial AR" }, tv: { pg: "36", reg: "Mod TR" } },
  tapse: "18", sPrime: "10.5", tvAnnulus: "34", pah: { note: "Moderate" }, pasp: "47 mmHg",
  finalDx: ["1. RHD", "2. Severe MS (MVA 0.9 cm2), Wilkins score 9", "Mild MR, Mod TR, Moderate PAH", "LAA clot", "Normal LV systolic function"],
  advice: "TEE; Cardiology OPD follow up", reviewedBy: "Dr S. Yadav", doneBy: "?", unsure: ["dop.mv.mg", "wilkins.total"] };
const v2Front = { side: "front", form: "v2", name: "SUNITA DEVI", age: "38", sex: "F", date: "10/11/26", ipdNo: "0045 12", opdNo: "<…>", clinical: "DOE",
  m: { la: "3.6", ao: "27", lvidd: "44", lvids: "48", lvef: "6?" }, rwma: { ticks: ["Hypokinesia of A / AL / AS wall", "Hypokinesia of I/IL/IS wall"], note: "apex akinetic" }, allNormal: true,
  f2d: { ias: { ticks: ["ASD", "L→R"], size: "12" }, ivc: { mm: "24", ticks: ["Dilated, non-collapsing"] }, peri: { ticks: ["Effusion", "Mild"] } } };
const v2Back = { side: "back", form: "v2", backName: "Sunita Devi", backDate: "10/11/26", dd: { ticks: ["Grade II"] },
  dop: { mv: { reg: "Mild" }, tv: { pg: "40", reg: "Moderate" }, av: { reg: { ticks: ["Nil"] } } }, pah: { ticks: ["Moderate"] }, pasp: "50",
  arch: { ticks: ["Left sided", "No evidence of coarctation"] }, finalDx: ["OS ASD with L→R shunt", "Moderate PAH"], advice: ["Device closure work-up"], doneBy: "Dr Patil" };

section("the old sheet: printed defaults, strike-outs and notes");
let R = A.normalizeReading(v1Front, v1Back);
eq([R.name, R.age, R.sex, R.date], ["RAMESH B. KUMAR", "54", "M", "11/11/26"], "patient block cleaned");
eq([R.la, R.ao, R.lvef, R.la4c], ["52", "28", "55-60", "58 x 49"], "numbers kept as written, units dropped");
eq(R.mv, "Thickened, doming AML, restricted PML", "a struck default gives way to the handwriting");
eq([R.av, R.pv, R.ias], ["Normal, Tricuspid", "Normal", "Intact"], "untouched rows keep the printed default");
eq([R.ivcMm, R.ivc], ["14", "50% Collapsing with Respiration"], "IVC");
eq(R.clot, "Absent, LAA clot", "a note beside a default that was not struck keeps both …");
ok(/not struck out/.test(R._notes.clot), "… and says so", R._notes);
ok(R.peri === "" && /struck out, but nothing readable/.test(R._notes.peri), "struck with nothing written is pointed out", [R.peri, R._notes.peri]);
eq([R.wilT, R.wilTotal, R.dd, R.mvPg, R.mvMg, R.mvArea, R.mvReg, R.avReg, R.tvPg, R.pah, R.pasp], ["2", "9", "Grade I", "18", "10-12", "0.9", "Mild MR", "Trivial AR", "36", "Moderate", "47"], "back side");
eq(R.arch, "Left sided aortic Arch; No e/o Coarctation of Aorta", "the printed arch line stands");
eq(R.finalDx.split("\n").slice(0, 2), ["RHD", "Severe MS (MVA 0.9 cm2), Wilkins score 9"], "diagnosis lines, numbering dropped");
eq(R._unsure, ["la4c", "mv", "name", "mvMg", "wilTotal"], "unsure paths mapped to fields");
let I = A.issuesOf(R);
ok(I.doneBy && I.doneBy.lvl === "err" && I.clot && I.clot.lvl === "warn" && !I.la && !I.lvef, "checks: unread name flagged, range fine", Object.keys(I));
ok(!I.wilTotal, "Wilkins total agrees (2+2+3+2 = 9)");
eq(A.normalizeReading(v1Front, null).arch, "", "no back side: the arch default is not assumed");
eq(A.normalizeReading(null, v1Back).mv, "", "no front side: the 2D defaults are not assumed");

section("the new sheet: ticks");
R = A.normalizeReading(v2Front, v2Back);
eq([R.ipdNo, R.opdNo], ["004512", ""], "id numbers: spaces closed, a placeholder echo is nothing");
eq(R.rwma, "Hypokinesia of anterior, anteroseptal and anterolateral walls of LV. Hypokinesia of inferior, inferoseptal and inferolateral walls of LV. apex akinetic", "RWMA wall boxes written out in full, then the details line");
eq([R.mv, R.av, R.pv, R.clot], ["Normal", "Normal, Tricuspid", "Normal", "Absent"], "ALL NORMAL fills the rows left alone");
eq(R.ias, "ASD, 12 mm, L→R shunt", "IAS row composed");
eq([R.ivcMm, R.ivc, R.peri], ["24", "Dilated, non-collapsing", "Mild pericardial effusion"], "IVC and pericardium");
eq([R.dd, R.mvReg, R.avReg, R.tvReg, R.pah], ["Grade II", "Mild", "Nil", "Moderate", "Moderate"], "grades");
eq(R.arch, "Left sided aortic Arch; No e/o Coarctation of Aorta", "arch from ticks reads as the old line");
I = A.issuesOf(R);
ok(/centimetres/.test(I.la.msg) && /could not be read/.test(I.lvef.msg) && /not smaller/.test(I.lvids.msg) && !I.ivcMm, "checks: cm for mm, an unread digit, LVIDs ≥ LVIDd", I);
const v2NoAll = JSON.parse(JSON.stringify(v2Front)); delete v2NoAll.allNormal;
ok(/nothing was ticked/.test(A.normalizeReading(v2NoAll, null)._notes.mv), "a row with nothing ticked (and no ALL NORMAL) is pointed out");

section("the registry row and back");
R = A.normalizeReading(v1Front, v1Back); R.echoNo = "E-111126-014";
const rec = A.registryRecord(R, { notes: "x" });
eq(rec.headers.slice(0, 8), ["Echo No", "Date", "Name", "Age", "Sex", "IPD No", "OPD No", "Clinical impression"], "the columns a list needs come first");
ok(rec.headers.length === rec.values.length && rec.headers.length === rec.types.length && new Set(rec.headers).size === rec.headers.length, "headings unique, arrays aligned");
eq(rec.values[rec.headers.indexOf("Study done by")], "", "an unread field is saved blank …");
eq(rec.values[rec.headers.indexOf("Not read")], "Study done by", "… and named under Not read");
eq(rec.values[rec.headers.indexOf("Unsure fields")], "LA 4C (mm); MV (2D); Name; MV MG (mmHg); Wilkins total", "what the scanner flagged is recorded");
eq(rec.types[rec.headers.indexOf("LA (mm)")] + rec.types[rec.headers.indexOf("Name")] + rec.types[rec.headers.indexOf("IPD No")], "ntt", "types");
const back = A.reportFromFields(rec.headers.map((h, i) => [h, rec.values[i]]));
ok(A.FIELDS.every((f) => back.R[f.k] === R[f.k]) && back.R.echoNo === "E-111126-014", "a registry row rebuilds the same report, the unread blank included", A.FIELDS.filter((f) => back.R[f.k] !== R[f.k]).map((f) => f.k));
ok(back.R._unsure.length === 0 && back.meta["Unsure fields"].split("; ").length === 5, "a saved report is a checked one: the flags are kept as a record, not raised again", [back.R._unsure, back.meta["Unsure fields"]]);
eq(A.registryRecord(back.R, { notes: back.meta["Scanner notes"], unsure: back.meta["Unsure fields"] }).values, rec.values, "saving it again unchanged writes the same row");
eq(["mvArea", "sPrime", "la", "lvef", "ipdNo"].map((k) => A.reportFromFields([["MV area (cm2)", "0,9"], ["S' (cm/s)", "10,5"], ["LA (mm)", "52"], ["LVEF (%)", "55-60"], ["IPD No", "12,5"]]).R[k]), ["0.9", "10.5", "52", "55-60", "12,5"], "a sheet that shows decimals with a comma is read as the same numbers");

(async function () {
  section("the Word report");
  R = A.normalizeReading(v1Front, v1Back); R.echoNo = "E-111126-014";
  const bytes = A.buildReportDocx([R]);
  const f1 = path.join(OUT, "report_v1.docx");
  fs.writeFileSync(f1, Buffer.from(bytes));
  eq(A.reportFileName(R), "E-111126-014 RAMESH B KUMAR.docx", "file name");
  let v = "";
  try { v = execFileSync("python3", [SK + "/office/validate.py", f1], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { v = String(e.stdout || "") + String(e.stderr || ""); }
  ok(/valid|passed|no errors/i.test(v) && !/FAILED|error:/i.test(v), "passes the Word schema check", v.slice(0, 600));
  execFileSync("python3", [SK + "/office/soffice.py", "--headless", "--convert-to", "pdf", "--outdir", OUT, f1], { stdio: "ignore" });
  const info = execFileSync("pdfinfo", [path.join(OUT, "report_v1.pdf")], { encoding: "utf8" });
  eq(Number(/Pages:\s+(\d+)/.exec(info)[1]), 1, "fits one page");
  execFileSync("pdftoppm", ["-jpeg", "-r", "100", path.join(OUT, "report_v1.pdf"), path.join(OUT, "report_v1")]);

  section("reading the Word file back");
  let got = await A.parseReportDocx(bytes);
  eq(got.length, 1, "one report found");
  eq(got[0].echoNo, "E-111126-014", "echo number read");
  let ch = A.wordChanges(R, got[0].values);
  eq(ch, [], "an untouched file changes nothing");
  // rows the report leaves out when empty (past procedures, MV commissures) are absent from this old-sheet report
ok(A.FIELDS.every((f) => f.k in got[0].values || f.k === "ivcMm" || f.k === "ivc" || ((f.k === "pastProc" || f.k === "commissures") && !R[f.k])), "every field was located", A.FIELDS.filter((f) => !(f.k in got[0].values)).map((f) => f.k));

  // the same file opened and saved again by another editor (LibreOffice here)
  fs.mkdirSync(path.join(OUT, "lo"), { recursive: true });
  execFileSync("python3", [SK + "/office/soffice.py", "--headless", "--convert-to", "docx", "--outdir", path.join(OUT, "lo"), f1], { stdio: "ignore" });
  got = await A.parseReportDocx(new Uint8Array(fs.readFileSync(path.join(OUT, "lo", "report_v1.docx"))));
  eq([got.length, got[0].echoNo, A.wordChanges(R, got[0].values)], [1, "E-111126-014", []], "still read correctly after another editor re-saved it");

  // edits made in the file: a number, a text row, a table cell, the diagnosis, a blanked value, a filled-in blank
  const py = `
import zipfile, sys, re
src, dst = sys.argv[1], sys.argv[2]
zin = zipfile.ZipFile(src); zout = zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED)
for it in zin.infolist():
    data = zin.read(it.filename)
    if it.filename == "word/document.xml":
        x = data.decode("utf8")
        def sub(old, new):
            global x
            assert x.count(">" + old + "<") == 1, (old, x.count(">" + old + "<"))
            x = x.replace(">" + old + "<", ">" + new + "<")
        sub("52", "50")                                   # LA
        sub("Thickened, doming AML, restricted PML", "Thickened, calcified, doming AML")
        sub("10-12", "11")                                # MV mean gradient
        sub("LAA clot", "LA and LAA clot")                # 4th diagnosis line
        sub("Trivial AR", "")                             # AV regurgitation blanked
        sub("__________", "Dr A. Patil")                  # the unread registrar name typed in
        sub("47", "48 mmHg")                              # PASP, typed with its unit
        data = x.encode("utf8")
    zout.writestr(it, data)
zout.close()
`;
  const f2 = path.join(OUT, "report_v1_edited.docx");
  execFileSync("python3", ["-c", py, f1, f2]);
  got = await A.parseReportDocx(new Uint8Array(fs.readFileSync(f2)));
  ch = A.wordChanges(R, got[0].values);
  eq(ch.map((c) => c.k + ": " + c.was.replace(/\n/g, " / ") + " → " + c.now.replace(/\n/g, " / ")).sort(), [
    "avReg: Trivial AR → ",
    "doneBy:  → Dr A. Patil",
    "finalDx: RHD / Severe MS (MVA 0.9 cm2), Wilkins score 9 / Mild MR, Mod TR, Moderate PAH / LAA clot / Normal LV systolic function → RHD / Severe MS (MVA 0.9 cm2), Wilkins score 9 / Mild MR, Mod TR, Moderate PAH / LA and LAA clot / Normal LV systolic function",
    "la: 52 → 50", "mv: Thickened, doming AML, restricted PML → Thickened, calcified, doming AML", "mvMg: 10-12 → 11", "pasp: 47 → 48",
  ].sort(), "exactly the edited fields are picked up");

  section("a day's reports in one file");
  const R2 = A.normalizeReading(v2Front, v2Back); R2.echoNo = "E-101126-003";
  const R3 = A.normalizeReading(v1Front, null); R3.echoNo = "E-111126-015"; R3.name = "ANIL SHARMA";
  const many = A.buildReportDocx([R, R2, R3]);
  const f3 = path.join(OUT, "day.docx");
  fs.writeFileSync(f3, Buffer.from(many));
  execFileSync("python3", [SK + "/office/soffice.py", "--headless", "--convert-to", "pdf", "--outdir", OUT, f3], { stdio: "ignore" });
  eq(Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [path.join(OUT, "day.pdf")], { encoding: "utf8" }))[1]), 3, "three reports, three pages");
  got = await A.parseReportDocx(many);
  eq(got.map((g) => g.echoNo), ["E-111126-014", "E-101126-003", "E-111126-015"], "each report in the file is found");
  eq([A.wordChanges(R2, got[1].values), A.wordChanges(R3, got[2].values)], [[], []], "and read back unchanged");
  execFileSync("pdftoppm", ["-jpeg", "-r", "100", "-f", "2", "-l", "2", path.join(OUT, "day.pdf"), path.join(OUT, "day")]);

  section("a long report still prints sensibly");
  const RL = A.normalizeReading(v1Front, v1Back); RL.echoNo = "E-111126-016";
  RL.finalDx = Array.from({ length: 11 }, (_, i) => "Finding number " + (i + 1) + " — a fairly long line of text describing an abnormality in some detail").join("\n");
  RL.advice = "Line one of advice\nLine two of advice\nLine three of advice";
  const f4 = path.join(OUT, "long.docx");
  fs.writeFileSync(f4, Buffer.from(A.buildReportDocx([RL])));
  execFileSync("python3", [SK + "/office/soffice.py", "--headless", "--convert-to", "pdf", "--outdir", OUT, f4], { stdio: "ignore" });
  const n = Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [path.join(OUT, "long.pdf")], { encoding: "utf8" }))[1]);
  ok(n <= 2, "a very long diagnosis runs on to a second page at most", n);
  got = await A.parseReportDocx(new Uint8Array(fs.readFileSync(f4)));
  eq(A.wordChanges(RL, got[0].values), [], "and is read back whole");

  section("past procedures, commissures, minimal hypokinesia and the diagnosis rules");
  const F = (o) => Object.assign({ side: "front", form: "v2", name: "RULES TEST", date: "20/11/26", age: "50", sex: "M" }, o);
  const Bk = (o) => Object.assign({ side: "back", form: "v2" }, o);
  const N = A.normalizeReading, I = A.issuesOf;
  let X = N(F({ m: { ivsd: "13", lvpwd: "11", lvef: "45-50" }, rwma: { ticks: ["Minimal hypokinesia", "Hypokinesia of A / AL / AS wall"] }, past: { ticks: ["PTCA"] }, allNormal: true }), Bk({ tapse: "16", finalDx: ["CAD"] }));
  eq(X.rwma, "Minimal hypokinesia of anterior, anteroseptal and anterolateral walls of LV", "minimal + A/AL/AS");
  eq(X.finalDx.split("\n"), ["Ischaemic and hypertensive heart disease, S/P PTCA", "Concentric LVH", "CAD", "Evidence of right ventricular dysfunction"], "LVH with an ischaemic RWMA after PTCA, and TAPSE < 18");
  ok(/added by the app/.test((I(X).finalDx || {}).msg || ""), "the added lines are pointed out");
  eq(N(F({ m: { lvef: "48" }, rwma: { ticks: ["Global LV hypokinesia", "Minimal hypokinesia"] } }), null).rwma, "Minimal global LV hypokinesia", "minimal + global");
  eq(N(F({ m: { lvef: "48" }, rwma: { ticks: ["Hypokinesia of I / IL / IS wall", "Minimal hypokinesia"] } }), null).rwma, "Minimal hypokinesia of inferior, inferoseptal and inferolateral walls of LV", "minimal + I/IL/IS");
  X = N(F({ m: { lvef: "60" }, rwma: { ticks: ["Minimal hypokinesia"] } }), null);
  ok(/without saying where/.test(I(X).rwma.msg) && /45–50%/.test(I(X).lvef.msg), "minimal on its own is flagged, and so is an EF outside 45–50", [I(X).rwma, I(X).lvef]);
  X = N(F({ m: { ivsd: "12" } }), Bk({ finalDx: ["Normal LV function"] }));
  eq(X.finalDx.split("\n").slice(0, 2), ["Hypertensive heart disease", "Concentric LVH"], "IVS 12 mm: hypertensive heart disease, concentric LVH");
  X = N(F({ m: { lvpwd: "12" } }), Bk({ finalDx: ["S/P CABG"] }));
  eq(X.finalDx.split("\n")[0], "Ischaemic and hypertensive heart disease, S/P CABG", "CABG in the diagnosis makes it ischaemic and hypertensive");
  X = N(F({ f2d: { mv: { ticks: ["Thickened", "Doming AML", "Restricted PML"] }, av: { ticks: ["Normal"] } } }), Bk({ dop: { mv: { area: "1.1" } }, commissures: { lateral: "not split", medial: "not split" }, finalDx: ["RHD", "Mild MR"] }));
  eq([X.finalDx.split("\n"), X.commissures], [["RHD", "Severe mitral stenosis (MVA 1.1 sq cm)", "Mild MR"], "Both commissures not split"], "MVA 1.1: severe MS, after the RHD line");
  let Ix = I(X);
  ok(Ix.wilTotal && Ix.mvPg && Ix.mvMg && /thickened/.test(Ix.av.msg), "MS without Wilkins / PG / MG is flagged; a normal AV in RHD too", Object.keys(Ix));
  X = N(F({ past: { ticks: ["BMV"] } }), Bk({ dop: { mv: { area: "1.8", pg: "12", mg: "6" } }, wilkins: { total: "8" }, commissures: { lateral: "partially split", medial: "Not split" }, finalDx: ["RHD", "Severe MS"] }));
  Ix = I(X);
  ok(Ix.finalDx.lvl === "err" && /moderate mitral restenosis/.test(Ix.finalDx.msg) && !Ix.wilTotal, "MVA 1.8 after BMV against “Severe MS”: an error", Ix.finalDx);
  eq(X.commissures, "Lateral partially split, medial not split", "commissures");
  X = N(F({ past: { ticks: ["BMV"] } }), Bk({ dop: { mv: { area: "1.4", pg: "20", mg: "11" } }, wilkins: { total: "8" }, finalDx: ["RHD"] }));
  ok(X.finalDx.indexOf("Severe mitral restenosis (MVA 1.4 sq cm)") >= 0, "after BMV it is restenosis", X.finalDx);
  X = N(F({ allNormal: true, past: { ticks: ["PPM", "TV annuloplasty"], mvr: { type: "mechanical", movement: "adequate", brand: "St Jude" }, avr: { type: "bioprosthetic", movement: "inadequate" },
    tvr: { movement: "adequate" }, vsd: { kind: ["device"], residual: "yes", size: "3", psg: "40" }, asd: { kind: ["patch"], residual: "no" } } }), Bk({ dop: { mv: { area: "2.4" } }, misc: "Mild LV dysfunction", finalDx: ["S/P DVR"] }));
  eq([X.pastProc, X.mv, X.av, X.ias, X.misc.split("\n")], ["PPM, MVR (mechanical, St Jude), AVR (bioprosthetic), TVR (bioprosthetic), TV annuloplasty, ASD patch closure, VSD device closure",
    "MV prosthesis in situ (mechanical, St Jude); disc movement adequate", "AV prosthesis in situ (bioprosthetic); leaflet movement inadequate",
    "ASD patch in situ without residual defect; VSD device in situ with residual defect of 3 mm, PSG of 40 mmHg",
    ["Pacing lead in situ", "TV prosthesis in situ (bioprosthetic); leaflet movement adequate", "S/P TV annuloplasty", "Mild LV dysfunction"]], "prostheses, closures and a pacing lead go where they belong");
  X = N(F({ f2d: { ias: { ticks: ["Intact"] } }, past: { asd: { kind: ["device"] } } }), null);
  ok(X.ias === "ASD device in situ" && /residual defect yes \/ no/.test(I(X).ias.msg), "a closure without residual yes/no is flagged", I(X).ias);
  // the new rows print on the report and are read back
  X = N(F({ allNormal: true, m: { lvef: "60" }, past: { ticks: ["BMV"], mvr: { type: "bioprosthetic", movement: "adequate", brand: "Edwards" } } }),
    Bk({ commissures: { lateral: "completely split", medial: "partially split" }, finalDx: ["S/P MVR"], doneBy: "Dr A" }));
  X.echoNo = "E-201126-001";
  const f5 = path.join(OUT, "report_past.docx");
  fs.writeFileSync(f5, Buffer.from(A.buildReportDocx([X])));
  execFileSync("python3", [SK + "/office/soffice.py", "--headless", "--convert-to", "pdf", "--outdir", OUT, f5], { stdio: "ignore" });
  eq(Number(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [path.join(OUT, "report_past.pdf")], { encoding: "utf8" }))[1]), 1, "a report with past procedures still fits one page");
  execFileSync("pdftoppm", ["-jpeg", "-r", "100", path.join(OUT, "report_past.pdf"), path.join(OUT, "report_past")]);
  got = await A.parseReportDocx(new Uint8Array(fs.readFileSync(f5)));
  eq([got[0].values.pastProc, got[0].values.commissures, A.wordChanges(X, got[0].values)], ["BMV, MVR (bioprosthetic, Edwards)", "Lateral completely split, medial partially split", []], "past procedures and commissures are read back");
  const rec2 = A.registryRecord(X, {});
  eq(["Past procedures", "MV commissures"].map((h) => rec2.values[rec2.headers.indexOf(h)]), ["BMV, MVR (bioprosthetic, Edwards)", "Lateral completely split, medial partially split"], "and have registry columns");

  section("the prompt");
  ok(A.PROMPT_PAGE.length > 6000 && A.PROMPT_PAGE.length < 20000 && !/undefined|\$\{/.test(A.PROMPT_PAGE), "prompt assembled", A.PROMPT_PAGE.length);
  eq(A.letterheadDoctors("").map((d) => d.col).join(""), "LLRR", "default letterhead columns");
  // 13.79: the MV box "MAC+" prints as Mitral annular calcification; "Calcified" is its own box
  eq(A.composeRow("mv", { ticks: ["Thickened", "MAC+", "Calcified"] }, true, false).text, "Thickened, Mitral annular calcification, Calcified", "MAC+ box → Mitral annular calcification");
  eq(A.composeRow("mv", { ticks: ["MAC"] }, true, false).text, "Mitral annular calcification", "a MAC tick read without the plus");
  eq(A.composeRow("mv", { note: "Thickened, MAC+" }, false, false).text, "Normal, Thickened, Mitral annular calcification", "MAC written by hand on the old sheet");
  eq(A.composeRow("av", { ticks: ["Calcified"] }, true, false).text, "Calcified", "the AV row is untouched");

  console.log("\n" + passed + " passed, " + failed + " failed");
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
