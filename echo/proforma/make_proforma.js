/* Echo proforma v2 — the scannable, two-sided worksheet the residents fill in.
   Run:  node make_proforma.js  ->  Echo_Proforma_v2.docx
   Conventions follow the department's CAG / PTCA proformas: Times New Roman
   text, the "☐" glyph (Segoe UI Symbol) for tick boxes and number combs, and
   every tick box printed immediately BEFORE the word it belongs to. */
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun, Footer,
  AlignmentType, BorderStyle, WidthType, VerticalAlign, HeightRule, TableLayoutType, PageBreak,
} = require("docx");

const SERIF = "Times New Roman", SYM = "Segoe UI Symbol";
const PAGE_W = 11906, PAGE_H = 16838, MAR_X = 620, MAR_TOP = 440, MAR_BOT = 520;
const W = PAGE_W - 2 * MAR_X;                       // usable width, DXA

/* ---------- small builders ---------- */
const t = (text, o = {}) => new TextRun({ text, font: SERIF, size: o.size || 21, bold: !!o.bold, italics: !!o.italic, underline: o.underline ? {} : undefined });
const sym = (text, size) => new TextRun({ text, font: SYM, size });
const gap = (n) => t(" ".repeat(n || 3));
/* a tick box and its word: the box always comes first */
const tick = (label, o = {}) => [sym("☐", o.box || 30), t(" " + label + (o.tail == null ? "    " : o.tail), o)];
const ticks = (labels, o) => labels.reduce((a, l) => a.concat(tick(l, o)), []);
/* a comb: one character per box */
const comb = (n, size) => sym("☐".repeat(n), size || 44);
const blank = (n) => t("_".repeat(n));
const P = (children, o = {}) => new Paragraph({
  children: Array.isArray(children) ? children : [children],
  alignment: o.align,
  spacing: { before: o.before == null ? 0 : o.before, after: o.after == null ? 60 : o.after, line: o.line },
  indent: o.indent ? { left: o.indent } : undefined,
  border: o.rule ? { bottom: { style: BorderStyle.SINGLE, size: o.ruleSize || 6, color: "000000", space: 1 },
    between: o.between ? { style: BorderStyle.SINGLE, size: o.ruleSize || 6, color: "000000", space: 1 } : undefined } : undefined,
  keepNext: !!o.keepNext,
});
/* a ruled line to write on */
/* ruled lines to write on: one table row per line, so Word and LibreOffice space them identically */
const lines = (labels, h, o = {}) => table(labels.map((lb) => row([cell(pc(lb ? [t(lb, { bold: !!o.bold })] : [t(" ")]), W, { borders: { top: NONE, left: NONE, right: NONE, bottom: LINE }, padL: 20, padV: 20, bottom: true })], h)), [W]);

const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const LINE = { style: BorderStyle.SINGLE, size: 6, color: "000000" };
const THICK = { style: BorderStyle.SINGLE, size: 10, color: "000000" };
function cell(children, w, o = {}) {
  return new TableCell({
    children: Array.isArray(children) ? children : [children],
    width: { size: w, type: WidthType.DXA },
    verticalAlign: o.top ? VerticalAlign.TOP : o.bottom ? VerticalAlign.BOTTOM : VerticalAlign.CENTER,
    margins: { top: o.padV == null ? 30 : o.padV, bottom: o.padV == null ? 30 : o.padV, left: o.padL == null ? 80 : o.padL, right: o.padR == null ? 60 : o.padR },
    borders: o.borders || { top: LINE, bottom: LINE, left: LINE, right: LINE },
    columnSpan: o.span,
  });
}
function table(rows, widths, o = {}) {
  return new Table({
    rows, columnWidths: widths, layout: TableLayoutType.FIXED,
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    borders: o.borders || { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
    indent: o.indent ? { size: o.indent, type: WidthType.DXA } : undefined,
  });
}
const row = (cells, h) => new TableRow({ children: cells, height: h ? { value: h, rule: HeightRule.ATLEAST } : undefined, cantSplit: true });
const OPEN = { top: NONE, bottom: NONE, left: NONE, right: NONE };
const pc = (children, o) => P(children, Object.assign({ after: 0 }, o || {}));

/* ---------- FRONT ---------- */
const logo = fs.readFileSync(path.join(__dirname, "..", "ref", "logo.png"));
const front = [];

front.push(table([row([
  cell(pc(new ImageRun({ type: "png", data: logo, transformation: { width: 62, height: 61 } }), { align: AlignmentType.CENTER }), 1150, { borders: OPEN }),
  cell([
    pc(t("LOKMANYA TILAK MUNICIPAL MEDICAL COLLEGE & L.T.M.G. HOSPITAL", { bold: true, size: 21 }), { align: AlignmentType.CENTER }),
    pc(t("SION, MUMBAI \u2013 400 022", { bold: true, size: 19 }), { align: AlignmentType.CENTER }),
    pc(t("DEPARTMENT OF CARDIOLOGY", { bold: true, size: 22 }), { align: AlignmentType.CENTER, before: 20 }),
    pc(t("ECHOCARDIOGRAPHY AND COLOUR DOPPLER — PROFORMA", { bold: true, size: 25 }), { align: AlignmentType.CENTER, before: 20 }),
  ], W - 1150, { borders: OPEN }),
])], [1150, W - 1150]));
front.push(P([t("Write inside the boxes \u00b7 one digit in each small box \u00b7 tick \u2713 inside the box BEFORE the word \u00b7 strike a mistake out fully and rewrite beside it \u00b7 blue or black pen", { italic: true, size: 15 })],
  { align: AlignmentType.CENTER, rule: true, ruleSize: 12, after: 70, before: 30 }));

/* identity block */
const ID_W = [W];
const idCell = (children, o) => cell(children, W, Object.assign({ borders: { top: NONE, bottom: NONE, left: THICK, right: THICK }, padV: 20 }, o || {}));
front.push(table([
  row([idCell(pc([t("Name ", { bold: true, size: 26 }), t("(BLOCK LETTERS) : ", { size: 17 })], { before: 20 }), { borders: { top: THICK, bottom: NONE, left: THICK, right: THICK } })], 470),
  row([idCell(pc([t("Age : ", { bold: true, size: 26 }), comb(3, 56), t(" yrs", { size: 20 }), gap(6), t("Sex : ", { bold: true, size: 26 })].concat(tick("M", { box: 52, size: 24, tail: "  " }), tick("F", { box: 52, size: 24, tail: "" }),
    [gap(6), t("Date : ", { bold: true, size: 26 }), comb(2, 56), sym("/", 40), comb(2, 56), sym("/", 40), comb(2, 56)])), { padV: 30 })]),
  row([idCell(pc([t("IPD No. : ", { bold: true, size: 26 }), comb(7, 52), gap(4), t("OPD No. : ", { bold: true, size: 26 }), comb(7, 52)]), { padV: 30 })]),
  row([idCell(pc([t("Clinical impression : ", { bold: true }), blank(70)], { before: 30, after: 40 }), { borders: { top: NONE, bottom: THICK, left: THICK, right: THICK } })]),
], ID_W));

/* past procedures */
front.push(P([t("PAST PROCEDURES", { bold: true, size: 21 }), t("   — tick all that apply", { size: 16, italic: true })], { before: 70, after: 10, keepNext: true }));
const ps = { size: 19 };
const pt = (labels, tail) => ticks(labels, Object.assign({ tail: tail || "   " }, ps));
front.push(P(pt(["PTCA", "CABG", "ICR", "BMV", "PPM", "MV annuloplasty", "TV annuloplasty"], "   ").concat([t("Other : ", ps), blank(16)]), { indent: 40, after: 30 }));
/* one grid: valve replacements on the left, defect closures on the right */
const GW = [600, 980, 900, 2250, 850, 120, 560, 720, 720, 1450, 680, W - 600 - 980 - 900 - 2250 - 850 - 120 - 560 - 720 - 720 - 1450 - 680];
const G = { top: LINE, bottom: LINE, left: LINE, right: LINE };
const gh = (s2, w) => cell(pc(t(s2, { size: 15, bold: true }), { align: AlignmentType.CENTER }), w, { borders: G, padL: 10, padR: 10, padV: 10 });
const gl = (s2, w) => cell(pc(t(s2, { size: 19, bold: true })), w, { borders: G, padL: 50, padV: 14 });
const gb = (w) => cell(pc(sym("☐", 30), { align: AlignmentType.CENTER }), w, { borders: G, padV: 10, padL: 0, padR: 0 });
const gx = (kids, w, o) => cell(pc(kids, o), w, { borders: G, padV: 10, padL: 40 });
const dash = (w) => cell(pc(t("—", { size: 17 }), { align: AlignmentType.CENTER }), w, { borders: G, padV: 10 });
const sp = (w) => cell(pc(t(" ")), w, { borders: OPEN });
const move = () => gx(ticks(["Adequate", "Inadequate"], { tail: "  ", size: 17 }), GW[3]);
const yn = () => gx(ticks(["No", "Yes"], { tail: "   ", size: 17 }), GW[9]);
front.push(table([
  row([gh("", GW[0]), gh("Bioprosthetic", GW[1]), gh("Mechanical", GW[2]), gh("Leaflet (bio) / disc (mech) movement", GW[3]), gh("Brand", GW[4]), sp(GW[5]),
    gh("", GW[6]), gh("Device closure", GW[7]), gh("Patch closure", GW[8]), gh("Residual defect", GW[9]), gh("Size", GW[10]), gh("PSG", GW[11])]),
  row([gl("MVR", GW[0]), gb(GW[1]), gb(GW[2]), move(), gx([t(" ")], GW[4]), sp(GW[5]),
    gl("ASD", GW[6]), gb(GW[7]), gb(GW[8]), yn(), gx([t("mm", { size: 15 })], GW[10], { align: AlignmentType.RIGHT }), dash(GW[11])]),
  row([gl("AVR", GW[0]), gb(GW[1]), gb(GW[2]), move(), gx([t(" ")], GW[4]), sp(GW[5]),
    gl("VSD", GW[6]), gb(GW[7]), gb(GW[8]), yn(), gx([t("mm", { size: 15 })], GW[10], { align: AlignmentType.RIGHT }), gx([t("mmHg", { size: 15 })], GW[11], { align: AlignmentType.RIGHT })]),
  row([gl("TVR", GW[0]), gb(GW[1]), dash(GW[2]), move(), gx([t(" ")], GW[4]), sp(GW[5]),
    sp(GW[6]), sp(GW[7]), sp(GW[8]), sp(GW[9]), sp(GW[10]), sp(GW[11])]),
], GW));

/* measurements */
front.push(P([t("MEASUREMENTS", { bold: true, size: 21 }), t("   — write each value inside its box", { size: 16, italic: true })], { before: 60, after: 20, keepNext: true }));
const MW = [1650, 1500, 560, 420, 1650, 1500, 560];             // label | value | unit | gutter | label | value | unit
const mTotal = MW.reduce((a, b) => a + b, 0);
const lab = (s) => cell(pc(t(s, { bold: true })), 1650, { borders: OPEN, padL: 40 });
const val = () => cell(pc(t(" ")), 1500, { borders: { top: LINE, bottom: LINE, left: LINE, right: NONE } });
const unit = (u) => cell(pc(t(u, { size: 17 }), { align: AlignmentType.RIGHT }), 560, { borders: { top: LINE, bottom: LINE, left: NONE, right: LINE }, padL: 0 });
const gut = () => cell(pc(t(" ")), 420, { borders: OPEN });
const none = (w) => cell(pc(t(" ")), w, { borders: OPEN });
const mrow = (a, ua, b, ub) => row([lab(a), val(), unit(ua), gut()].concat(b ? [lab(b), val(), unit(ub)] : [none(1650), none(1500), none(560)]), 400);
front.push(table([
  mrow("LA", "mm", "LA 4C", "mm"),
  mrow("AO", "mm", "RA", "mm"),
  mrow("Intersinus AV", "mm", "IVS (d)", "mm"),
  mrow("LVID (d)", "mm", "LVPW (d)", "mm"),
  mrow("LVID (s)", "mm", "RVID (sd)", "mm"),
  mrow("LVEF", "%"),
], MW, { indent: Math.round((W - mTotal) / 2) }));


/* RWMA */
front.push(P([t("RWMA :  ", { bold: true })].concat(ticks(["No RWMA", "Global LV hypokinesia", "Minimal hypokinesia"])), { before: 60, after: 30 }));
front.push(P(ticks(["Hypokinesia of A / AL / AS wall", "Hypokinesia of I / IL / IS wall"], { tail: "      " }), { indent: 500, after: 0 }));
front.push(P([t("Walls / details : ", { size: 20 }), blank(70)], { indent: 500, before: 60, after: 30 }));

/* 2D echo findings */
front.push(P([t("2D ECHO FINDINGS", { bold: true, size: 21 }), gap(6)].concat(tick("ALL NORMAL", { bold: true, tail: "" }),
  [t("  — tick this if MV, AV, PV, IAS/IVS, clot and pericardium are all normal; otherwise tick row by row", { size: 14, italic: true })]),
  { before: 50, after: 30, keepNext: true }));
const FW = [1500, W - 1500];
const fBorders = { top: LINE, bottom: LINE, left: NONE, right: NONE };
const frow = (label, lines, h) => row([
  cell(pc(t(label, { bold: true })), FW[0], { borders: fBorders, padL: 40, top: true, padV: 46 }),
  cell(lines, FW[1], { borders: fBorders, top: true, padV: 22 }),
], h);
const other = (label, n) => [t((label || "Other") + " : ", { size: 19 }), blank(n || 40)];
front.push(table([
  frow("MV", [pc(ticks(["Normal", "Thickened", "MAC+", "Doming AML", "Restricted PML", "Prolapse"], { tail: "   " })),
    pc(ticks(["Calcified"], { tail: "   " }).concat(other("Other", 52)), { before: 20 })]),
  frow("AV", [pc(ticks(["Normal", "Tricuspid", "Bicuspid", "Thickened", "Sclerosed", "Calcified"], { tail: "   " })),
    pc(ticks(["Restricted opening", "Exact morphology cannot be defined"], { tail: "   " }).concat(other("Other", 20)), { before: 50 })]),
  frow("PV / RVOT", [pc(tick("Normal", { tail: "        " }).concat(other("Other", 56)), { before: 30, after: 30 })]),
  frow("IAS / IVS", [pc(ticks(["Intact", "ASD", "PFO", "VSD"], { tail: "   " }).concat([gap(4), t("Size : ______ mm", { size: 19 })])),
    pc([t("Shunt :  ", { size: 19 })].concat(ticks(["L\u2192R", "R\u2192L", "Bidirectional"], { tail: "   " }), [gap(3)], other("Other", 30)), { before: 60 })]),
  frow("IVC", [pc([t("____________ mm", { bold: false }), gap(8)].concat(ticks([">50% collapsing with respiration", "<50% collapsing"], { tail: "   " })), { before: 40 }),
    pc(tick("Dilated, non-collapsing", { tail: "      " }).concat(other("Other", 40)), { before: 60 })]),
  frow("Clot / Vegetation", [pc(ticks(["Absent", "LA / LAA clot", "LV clot", "Vegetation"], { tail: "   " }).concat([gap(2)], other("Details", 24)), { before: 30, after: 30 })]),
  frow("Pericardium", [pc(ticks(["Normal; no effusion"], { tail: "    " }).concat(tick("Effusion", { tail: " :  " }), ticks(["Mild", "Moderate", "Large"], { tail: "   " }), other("Other", 14)), { before: 30, after: 30 })]),
], FW));

/* ---------- BACK ---------- */
const back = [];
back.push(new Paragraph({ children: [new PageBreak()], spacing: { before: 0, after: 0, line: 20, lineRule: "exact" } }));
back.push(P([t("ECHOCARDIOGRAPHY PROFORMA — BACK  (Page 2 of 2)", { bold: true, size: 23 }), t("      LTMGH Cardiology", { size: 16 })], { align: AlignmentType.CENTER, after: 60 }));

/* Wilkins score */
const WK = [2300, 330, 640, 380, 640, 470, 640, 380, 640, 800, 800, W - 2300 - 330 - 380 * 2 - 470 - 640 * 4 - 800 - 800];
const wl = (s, w) => cell(pc(t(s, { bold: true }), { align: AlignmentType.RIGHT }), w, { borders: OPEN, padR: 60, padL: 0 });
const wb = (w) => cell(pc(t(" ")), w);
back.push(P([t(" ")], { after: 0, line: 120 }));
back.push(table([row([
  cell(pc([t("Wilkins score (MV) :", { bold: true })]), WK[0], { borders: OPEN, padL: 40 }),
  wl("T", WK[1]), wb(WK[2]), wl("M", WK[3]), wb(WK[4]), wl("SV", WK[5]), wb(WK[6]), wl("C", WK[7]), wb(WK[8]), wl("Total", WK[9]), wb(WK[10]),
  cell(pc(t("  (in mitral stenosis)", { size: 15, italic: true })), WK[11], { borders: OPEN }),
], 440)], WK));

back.push(P([t("Diastolic dysfunction :  ", { bold: true })].concat(ticks(["Nil", "Grade I", "Grade II", "Grade III", "Indeterminate"], { tail: "   " }), other("Other", 16)), { before: 150, after: 80 }));

/* Doppler table */
back.push(P([t("DOPPLER", { bold: true, size: 21 })], { before: 40, after: 40, keepNext: true }));
const DW = [1350, 1300, 1300, 1300, W - 1350 - 3900];
const dh = (s, w, sub) => cell(pc([t(s, { bold: true, size: 20 })].concat(sub ? [t("  " + sub, { size: 16 })] : []), { align: AlignmentType.CENTER }), w);
const drow = (label) => row([
  cell(pc(t(label, { bold: true })), DW[0]), cell(pc(t(" ")), DW[1]), cell(pc(t(" ")), DW[2]), cell(pc(t(" ")), DW[3]),
  cell(pc(ticks(["Nil", "Trivial", "Mild", "Moderate", "Severe"], { tail: "  ", size: 20 })), DW[4]),
], 520);
back.push(table([
  row([dh("", DW[0]), dh("PG", DW[1], "mmHg"), dh("MG", DW[2], "mmHg"), dh("Area", DW[3], "cm²"), dh("Grade of regurgitation", DW[4])], 300),
  drow("MV"), drow("AV"), drow("PV / RVOT"), drow("TV"),
], DW, { borders: { top: LINE, bottom: LINE, left: LINE, right: LINE, insideHorizontal: LINE, insideVertical: LINE } }));
const KM = [2100, 1050, W - 3150];
const cm = (side) => row([
  cell(pc(side === "Lateral" ? [t("MV commissures :", { bold: true })] : [t(" ")]), KM[0], { borders: OPEN, padL: 40, padV: 14 }),
  cell(pc(t(side, { size: 20 })), KM[1], { borders: OPEN, padV: 14 }),
  cell(pc(ticks(["Not split", "Partially split", "Completely split"], { tail: "      ", size: 20 })), KM[2], { borders: OPEN, padV: 14 }),
]);
back.push(P([t(" ")], { after: 0, line: 100 }));
back.push(table([cm("Lateral"), cm("Medial")], KM));

/* RV / pulmonary pressures: label | box | unit */
const RW = [1300, 1000, 760, 420, 1100, 1000, 760, 420, 1500, 1000, W - 1300 - 1000 * 3 - 760 * 2 - 420 * 2 - 1100 - 1500];
const rl = (s, w) => cell(pc(t(s, { bold: true })), w, { borders: OPEN, padL: 40 });
const ru = (s, w) => cell(pc(t(s, { size: 17 })), w, { borders: OPEN });
back.push(P([t(" ")], { after: 0, line: 160 }));
back.push(table([row([
  rl("TAPSE", RW[0]), wb(RW[1]), ru("mm", RW[2]), none(RW[3]),
  rl("S’", RW[4]), wb(RW[5]), ru("cm/s", RW[6]), none(RW[7]),
  rl("TV annulus", RW[8]), wb(RW[9]), ru("mm", RW[10]),
], 400)], RW));
const QW = [1900, 1000, 900, W - 3800];
back.push(P([t(" ")], { after: 0, line: 120 }));
back.push(table([row([
  rl("PASP by TR jet", QW[0]), wb(QW[1]), ru("mmHg", QW[2]),
  cell(pc([t("PAH :  ", { bold: true })].concat(ticks(["Nil", "Mild", "Moderate", "Severe"], { tail: "   " }))), QW[3], { borders: OPEN }),
], 400)], QW));

back.push(P([t("Aortic arch :  ", { bold: true })].concat(ticks(["Left sided", "Right sided"], { tail: "   " }), [gap(6), t("Coarctation of aorta :  ", { bold: true })], ticks(["No evidence", "Present"], { tail: "   " })), { before: 150, after: 0 }));
back.push(P([t(" ")], { after: 0, line: 100 }));
back.push(lines(["Miscellaneous : ", ""], 500, { bold: true }));

back.push(P([t("FINAL DIAGNOSIS", { bold: true, size: 22 }), t("   \u2014 one finding on each line, clearly written", { size: 16, italic: true })], { before: 220, after: 0, keepNext: true }));
back.push(lines(["1.", "2.", "3.", "4.", "5.", "6."], 570));

back.push(P([t(" ")], { after: 0, line: 160 }));
back.push(lines(["ADVICE : ", "", ""], 540, { bold: true }));

const SW = [Math.round(W * 0.56), W - Math.round(W * 0.56)];
back.push(P([t(" ")], { after: 0, line: 560 }));
back.push(table([row([
  cell(pc([t("Study done by : ", { bold: true }), blank(26), t("  (Cardiology Registrar)", { size: 17 })]), SW[0], { borders: OPEN, padL: 0 }),
  cell(pc([t("Reviewed by : ", { bold: true }), blank(24)]), SW[1], { borders: OPEN }),
])], SW));

/* ---------- page footers: the printed markers the scanner sorts pages by ---------- */
const mark = (s) => new Footer({ children: [P([t(s, { bold: true, size: 18 })], { align: AlignmentType.CENTER, after: 0 })] });

const doc = new Document({
  creator: "LTMGH Cardiology", title: "Echo proforma v2",
  styles: { default: { document: { run: { font: SERIF, size: 21 } } } },
  sections: [{
    properties: {
      page: { size: { width: PAGE_W, height: PAGE_H }, margin: { top: MAR_TOP, bottom: MAR_BOT, left: MAR_X, right: MAR_X, footer: 300, header: 200 } },
      titlePage: true,
    },
    footers: { first: mark("ECHO PROFORMA v2 — Page 1 of 2 (FRONT)"), default: mark("ECHO PROFORMA v2 — Page 2 of 2 (BACK)") },
    children: front.concat(back),
  }],
});
const outFile = path.join(__dirname, process.argv[2] || "Echo_Proforma_v2.docx");
Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(outFile, buf); console.log("wrote", outFile, buf.length); });
