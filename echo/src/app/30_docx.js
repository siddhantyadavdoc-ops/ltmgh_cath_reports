
/* ============================================================
   The Word report
   The department's echo report, typed: the same blocks in the same order as
   the sheet. EVERY value sits in a table cell of its own beside its printed
   label (the cell borders are invisible), which is what lets an edited Word
   file be read back: the reader finds each label and takes the cell after
   it. No content controls or hidden tags are used, so the file is an
   ordinary document in Word, WPS, LibreOffice or Google Docs alike.
   ============================================================ */
const SERIF = "Times New Roman";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const RED = "C00000";
const BLANK_MARK = "__________";                 // printed where the scanner could not read a value
const xesc = function (s) {
  return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
};
/* OOXML fixes the order of every property list; the builders below keep to it */
function xr(text, o) {
  o = o || {};
  const sz = o.size || 22, font = o.font || SERIF;
  let rPr = '<w:rFonts w:ascii="' + font + '" w:hAnsi="' + font + '" w:cs="' + font + '"/>';
  if (o.bold) rPr += "<w:b/>";
  if (o.italic) rPr += "<w:i/>";
  if (o.color) rPr += '<w:color w:val="' + o.color + '"/>';
  rPr += '<w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/>';
  if (o.underline) rPr += '<w:u w:val="single"/>';
  return "<w:r><w:rPr>" + rPr + '</w:rPr><w:t xml:space="preserve">' + xesc(text) + "</w:t></w:r>";
}
function xp(runs, o) {
  o = o || {};
  let pPr = "";
  if (o.keepNext) pPr += "<w:keepNext/>";
  if (o.pageBreakBefore) pPr += "<w:pageBreakBefore/>";
  if (o.rule) pPr += '<w:pBdr><w:bottom w:val="single" w:sz="' + (o.ruleSize || 6) + '" w:space="1" w:color="000000"/></w:pBdr>';
  pPr += '<w:spacing w:before="' + (o.before || 0) + '" w:after="' + (o.after == null ? 0 : o.after) + '" w:line="' + (o.line || 240) + '" w:lineRule="auto"/>';
  if (o.indent) pPr += '<w:ind w:left="' + o.indent + '"/>';
  if (o.align) pPr += '<w:jc w:val="' + o.align + '"/>';
  return "<w:p><w:pPr>" + pPr + "</w:pPr>" + (Array.isArray(runs) ? runs.join("") : runs || "") + "</w:p>";
}
/* an empty paragraph of exactly h twentieths of a point — a spacer, or a rule when asked */
function xgap(h, rule) {
  return "<w:p><w:pPr>" + (rule ? '<w:pBdr><w:bottom w:val="single" w:sz="' + rule + '" w:space="1" w:color="000000"/></w:pBdr>' : "") +
    '<w:spacing w:before="0" w:after="0" w:line="' + h + '" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr></w:pPr></w:p>';
}
function xtc(content, w, o) {
  o = o || {};
  let tcPr = '<w:tcW w:w="' + w + '" w:type="dxa"/>';
  if (o.span) tcPr += '<w:gridSpan w:val="' + o.span + '"/>';
  if (o.box) tcPr += '<w:tcBorders><w:top w:val="single" w:sz="4" w:color="000000"/><w:left w:val="single" w:sz="4" w:color="000000"/><w:bottom w:val="single" w:sz="4" w:color="000000"/><w:right w:val="single" w:sz="4" w:color="000000"/></w:tcBorders>';
  const pv = o.padV == null ? 14 : o.padV;
  tcPr += '<w:tcMar><w:top w:w="' + pv + '" w:type="dxa"/><w:left w:w="' + (o.padL == null ? 50 : o.padL) + '" w:type="dxa"/><w:bottom w:w="' + pv + '" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tcMar>';
  tcPr += '<w:vAlign w:val="' + (o.vAlign || "top") + '"/>';
  return "<w:tc><w:tcPr>" + tcPr + "</w:tcPr>" + (Array.isArray(content) ? content.join("") : content) + "</w:tc>";
}
function xtrow(cells, o) {
  o = o || {};
  const trPr = "<w:trPr><w:cantSplit/>" + (o.height ? '<w:trHeight w:val="' + o.height + '" w:hRule="atLeast"/>' : "") + "</w:trPr>";
  return "<w:tr>" + trPr + cells.join("") + "</w:tr>";
}
function xtbl(rows, widths, o) {
  o = o || {};
  const total = widths.reduce(function (a, b) { return a + b; }, 0);
  const nil = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
  return '<w:tbl><w:tblPr><w:tblW w:w="' + total + '" w:type="dxa"/>' + (o.indent ? '<w:tblInd w:w="' + o.indent + '" w:type="dxa"/>' : "") + nil +
    '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="50" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
    "<w:tblGrid>" + widths.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join("") + "</w:tblGrid>" + rows.join("") + "</w:tbl>";
}
function ximage(relId, wPx, hPx, n) {
  const cx = Math.round(wPx * 9525), cy = Math.round(hPx * 9525);
  return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
    '<wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="' + (n || 1) + '" name="crest' + (n || 1) + '"/>' +
    '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:nvPicPr><pic:cNvPr id="' + (n || 1) + '" name="crest"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="' + relId + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
    "</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>";
}

/* ---------- the doctors on the letterhead ----------
   One per line: "Name | Designation | L, C or R" (which third of the
   letterhead the name sits in). Edited in Settings and kept in the sheet. */
const DEFAULT_LETTERHEAD = [
  "Dr. P. J. NATHANI | Professor & HOD | L",
  "Dr. ZOHAIB SHAIKH | Additional Professor | L",
  "Dr. MILIND PHADKE | Additional Professor | R",
  "Dr. SIDDHANT YADAV | Assistant Professor | R",
].join("\n");
function letterheadDoctors(text) {
  const list = String(text == null || !String(text).trim() ? DEFAULT_LETTERHEAD : text).split("\n")
    .map(function (l) { return l.trim(); }).filter(function (l) { return l && l.charAt(0) !== "#"; })
    .map(function (l) {
      const p = l.split("|").map(function (x) { return x.trim(); });
      const col = /^c/i.test(p[2] || "") ? "C" : /^r/i.test(p[2] || "") ? "R" : /^l/i.test(p[2] || "") ? "L" : "";
      return { name: p[0] || "", role: p[1] || "", col: col };
    }).filter(function (d) { return d.name; });
  // no column given: spread left, right, centre in turn
  let i = 0;
  list.forEach(function (d) { if (!d.col) d.col = ["L", "R", "C"][i++ % 3]; });
  return list;
}

/* A value as it is printed: a field the scanner could not read becomes a
   red blank to be filled in by hand; text of several lines, several paragraphs. */
function valueParas(v, size, o) {
  o = o || {};
  const s = String(v == null ? "" : v);
  if (isUnread(s)) return [xp(xr(BLANK_MARK, { size: size, color: RED, bold: true }), o)];
  const lines = s.split("\n");
  return lines.map(function (ln) { return xp(xr(ln, { size: size, bold: !!o.bold }), o); });
}
/* The type size that keeps the report on one page: 10.5 pt holds the usual
   report (about five lines of diagnosis); longer ones step down to 9.5 pt,
   and beyond that the report simply runs on to a second page. */
function reportSize(R) {
  const long = function (s, per) { return String(s || "").split("\n").reduce(function (a, ln) { return a + Math.max(1, Math.ceil(ln.length / per)); }, 0); };
  let extra = Math.max(0, long(R.finalDx, 100) - 4) + Math.max(0, long(R.advice, 100) - 1) + Math.max(0, long(R.misc, 100) - 1);
  ["mv", "av", "pv", "ias", "clot", "peri", "rwma", "clinical", "arch", "ivc", "pastProc"].forEach(function (k) { extra += Math.max(0, long(R[k], 72) - 1); });
  if (has(R.pastProc)) extra += 1;
  if (has(R.commissures)) extra += 1;
  return extra <= 1 ? 21 : extra <= 4 ? 20 : 19;
}
/* the body of one report (an array of XML pieces) */
function reportBody(R, o) {
  o = o || {};
  const W = 9960;
  const sz = o.size || reportSize(R);
  const B = [];
  const T = function (t, x) { return xr(t, Object.assign({ size: sz }, x || {})); };
  const P = function (runs, x) { return xp(runs, x); };
  const lab = function (t, w, x) { return xtc(P(T(t, x)), w, x); };
  const val = function (k, w, x) { return xtc(valueParas(R[k], sz, x && x.bold ? { bold: true } : null), w, x); };
  const colon = function (w) { return xtc(P(T(":")), w || 220); };
  const none = function (w) { return xtc(xp(""), w); };

  /* ---- letterhead ---- */
  const title = function (t, size, before) { return xp(xr(t, { bold: true, size: size }), { align: "center", before: before || 0 }); };
  B.push(xtbl([xtrow([
    xtc(xp(ximage("rId5", 90, 89, o.imgId || 1), { align: "center" }), 1500, { vAlign: "center" }),
    xtc([title("LOKMANYA TILAK MUNICIPAL MEDICAL", 26), title("COLLEGE & L.T.M.G. HOSPITAL, SION", 26), title("MUMBAI – 400 022", 26),
      title("DEPARTMENT OF CARDIOLOGY", 22, 70), title("ECHO CARDIOGRAPHY AND COLOUR DOPPLER REPORT", 22, 10)], W - 2200),
    none(700),
  ])], [1500, W - 2200, 700]));
  const docs = letterheadDoctors(o.letterhead);
  const stack = function (col) {
    const mine = docs.filter(function (d) { return d.col === col; });
    if (!mine.length) return [xp("")];
    const out = [];
    mine.forEach(function (d, i) {
      out.push(xp(xr(d.name, { bold: true, size: 19 }), { align: "center", before: i ? 50 : 0 }));
      if (d.role) out.push(xp(xr(d.role, { size: 18 }), { align: "center" }));
    });
    return out;
  };
  const third = Math.round(W / 3);
  B.push(xgap(70));
  B.push(xtbl([xtrow([xtc(stack("L"), third, { vAlign: "top" }), xtc(stack("C"), third, { vAlign: "center" }), xtc(stack("R"), W - 2 * third, { vAlign: "top" })])], [third, third, W - 2 * third]));
  B.push(xgap(70, 8));
  B.push(xgap(50));

  /* ---- patient ---- */
  const sexFull = { M: "Male", F: "Female" }[String(R.sex || "").trim().toUpperCase()] || R.sex || "";
  const IW = [760, 3900, 600, 900, 600, 1100, 700, W - 8560];
  B.push(xtbl([xtrow([lab("Name:", IW[0]), val("name", IW[1], { bold: true }), lab("Age:", IW[2]), val("age", IW[3]), lab("Sex:", IW[4]),
    xtc(valueParas(sexFull, sz), IW[5]), lab("Date:", IW[6]), val("date", IW[7])])], IW));
  B.push(xgap(50));
  const JW = [960, 2360, 1000, 2360, 1100, W - 7780];
  B.push(xtbl([xtrow([lab("IPD No.:", JW[0]), val("ipdNo", JW[1]), lab("OPD No.:", JW[2]), val("opdNo", JW[3]), lab("Echo No.:", JW[4]),
    xtc(P(T(R.echoNo || "", { bold: true })), JW[5])])], JW));
  B.push(xgap(50));
  B.push(xtbl([xtrow([lab("Clinical Impression:", 2100), val("clinical", W - 2100)])], [2100, W - 2100]));
  if (has(R.pastProc) || isUnread(R.pastProc)) {
    B.push(xgap(40));
    B.push(xtbl([xtrow([lab("Past Procedures:", 2100), val("pastProc", W - 2100)])], [2100, W - 2100]));
  }
  B.push(xgap(50, 6));
  B.push(xgap(40));

  /* ---- measurements ---- */
  B.push(xp(T("Measurements :", { bold: true, underline: true }), { keepNext: true, after: 10 }));
  const MW = [1750, 220, 1050, 1400, 700, 1500, 220, 1050, W - 7890];
  const unit = function (k, w) { return xtc(P(T(FIELD[k].u || "")), w); };
  const mrow = function (a, b) {
    const cells = [lab(FIELD[a].l, MW[0]), colon(MW[1]), val(a, MW[2]), unit(a, MW[3]), none(MW[4])];
    if (b) cells.push(lab(FIELD[b].l, MW[5]), colon(MW[6]), val(b, MW[7]), unit(b, MW[8]));
    else cells.push(none(MW[5]), none(MW[6]), none(MW[7]), none(MW[8]));
    return xtrow(cells);
  };
  B.push(xtbl([mrow("la", "la4c"), mrow("ao", "ra"), mrow("intersinusAv", "ivsd"), mrow("lvidd", "lvpwd"), mrow("lvids", "rvid"), mrow("lvef")], MW));
  B.push(xgap(50, 6));
  B.push(xgap(40));

  /* ---- RWMA and the 2D findings ---- */
  const FW = [2150, 220, W - 2370];
  B.push(xtbl([xtrow([lab("RWMA:", FW[0] + FW[1], { bold: true }), val("rwma", FW[2])])], [FW[0] + FW[1], FW[2]]));
  B.push(xp(T("2D Echo  findings:", { bold: true }), { keepNext: true, before: 30, after: 20 }));
  const ivcText = isUnread(R.ivcMm) && !has(R.ivc) ? UNREAD_IN : [has(R.ivcMm) ? String(R.ivcMm).trim() + " mm" : (isUnread(R.ivcMm) ? BLANK_MARK + " mm" : ""), String(R.ivc || "").trim()].filter(Boolean).join(", ");
  const frow = function (k, text) {
    return xtrow([lab(FIELD[k].l, FW[0], { padV: 24 }), xtc(P(T(":")), FW[1], { padV: 24 }), xtc(valueParas(text == null ? R[k] : text, sz), FW[2], { padV: 24 })]);
  };
  B.push(xtbl([frow("mv"), frow("av"), frow("pv"), frow("ias"), frow("ivcMm", ivcText), frow("clot"), frow("peri")], FW));

  /* ---- Wilkins score, diastolic dysfunction ---- */
  B.push(xgap(90));
  const KW = [1900, 700, 500, 650, 500, 650, 620, 650, 500, 650, 900, W - 8220];
  const wk = function (k, w) { return xtc(valueParas(R[k], sz), w); };
  B.push(xtbl([xtrow([lab("Wilkins’s Score:", KW[0], { bold: true }), lab("MV:", KW[1], { bold: true }), lab("T:", KW[2], { bold: true }), wk("wilT", KW[3]),
    lab("M:", KW[4], { bold: true }), wk("wilM", KW[5]), lab("SV:", KW[6], { bold: true }), wk("wilSv", KW[7]), lab("C:", KW[8], { bold: true }), wk("wilC", KW[9]),
    lab("Total:", KW[10], { bold: true }), wk("wilTotal", KW[11])])], KW));
  B.push(xgap(60));
  B.push(xtbl([xtrow([lab("Diastolic Dysfunction:", 2500, { bold: true }), val("dd", W - 2500)])], [2500, W - 2500]));

  /* ---- Doppler ---- */
  B.push(xgap(80));
  const DW = [1500, 1450, 1450, 1450, W - 5850];
  const hd = function (t, w) { return xtc(xp(xr(t, { bold: true, size: sz }), { align: "center" }), w, { box: true, padV: 18 }); };
  const dc = function (k, w) { return xtc(valueParas(R[k], sz, { align: "center" }), w, { box: true, padV: 18 }); };
  const drows = [xtrow([hd("", DW[0]), hd("PG", DW[1]), hd("MG", DW[2]), hd("Area", DW[3]), hd("Grade of Reg.", DW[4])])];
  VALVES.forEach(function (v) {
    drows.push(xtrow([xtc(P(T(v[1])), DW[0], { box: true, padV: 18, padL: 90 }), dc(v[0] + "Pg", DW[1]), dc(v[0] + "Mg", DW[2]), dc(v[0] + "Area", DW[3]), dc(v[0] + "Reg", DW[4])]));
  });
  B.push(xtbl(drows, DW));
  if (has(R.commissures) || isUnread(R.commissures)) {
    B.push(xgap(50));
    B.push(xtbl([xtrow([lab("MV Commissures:", 2100, { bold: true }), val("commissures", W - 2100)])], [2100, W - 2100]));
  }
  B.push(xgap(100));
  const RW = [780, 620, 800, 520, 620, 900, 1300, 620, 800, 600, W - 7560];
  B.push(xtbl([xtrow([lab("TAPSE", RW[0]), val("tapse", RW[1]), lab("mm", RW[2]), lab("S’=", RW[3]), val("sPrime", RW[4]), lab("cm/s", RW[5]),
    lab("TV Annulus:", RW[6]), val("tvAnnulus", RW[7]), lab("mm", RW[8]), lab("PAH", RW[9]), val("pah", RW[10])])], RW));

  /* ---- miscellaneous ---- */
  B.push(xp(T("Miscellaneous:", { bold: true, underline: true }), { keepNext: true, before: 70, after: 10 }));
  const QW = [1750, 220, 700, W - 2670];
  B.push(xtbl([
    xtrow([lab("PASP by TR Jet", QW[0]), colon(QW[1]), val("pasp", QW[2]), lab("mmHg", QW[3])]),
    xtrow([xtc(valueParas(R.arch, sz), W, { span: 4, padV: 24 })]),
    xtrow([xtc(valueParas(R.misc, sz), W, { span: 4 })]),
  ], QW));

  /* ---- final diagnosis, advice ---- */
  B.push(xgap(60));
  B.push(xtbl([
    xtrow([xtc(P(T("Final Diagnosis:", { bold: true, underline: true })), W)]),
    xtrow([xtc(valueParas(R.finalDx, sz, { before: 24, bold: true }), W, { padL: 260 })], { height: 560 }),
    xtrow([xtc(P(T("ADVICE:", { bold: true }), { before: 70 }), W)]),
    xtrow([xtc(valueParas(R.advice, sz, { before: 24 }), W, { padL: 260 })], { height: 300 }),
  ], [W]));

  /* ---- signatures ---- */
  B.push(xgap(420));
  const SW = [1450, 3300, 600, 1700, W - 7050];
  B.push(xtbl([
    xtrow([lab("Reviewed by:", SW[0], { bold: true }), val("reviewedBy", SW[1]), none(SW[2]), lab("Study Done by :", SW[3], { bold: true }), val("doneBy", SW[4])]),
    xtrow([none(SW[0]), none(SW[1]), none(SW[2]), xtc(P(T("(Cardiology Registrar)", { bold: true })), SW[3] + SW[4], { span: 2 })]),
  ], SW));
  return B;
}
/* One Word file from one report or many (each starts a new page). */
function buildReportDocx(list, o) {
  o = o || {};
  const bodies = (Array.isArray(list) ? list : [list]).map(function (R, i) {
    const b = reportBody(R, { letterhead: o.letterhead, imgId: i + 1 });
    return (i ? '<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr></w:pPr></w:p>' : "") + b.join("");
  });
  const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="460" w:right="820" w:bottom="400" w:left="1126" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>';
  const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>' + bodies.join("") + sect + "</w:body></w:document>";
  return makeZip([
    { name: "[Content_Types].xml", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Default Extension="png" ContentType="image/png"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>' },
    { name: "_rels/.rels", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: "word/_rels/document.xml.rels", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/></Relationships>' },
    { name: "word/styles.xml", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="' + SERIF + '" w:hAnsi="' + SERIF + '" w:cs="' + SERIF + '"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>' },
    { name: "word/document.xml", data: documentXml },
    { name: "word/media/logo.png", data: b64ToBytes(LOGO_B64) },
  ]);
}
function reportFileName(R) {
  const who = String(R.name || "").replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return (R.echoNo || "Echo report") + (who ? " " + who : "") + ".docx";
}

/* ============================================================
   Reading an edited Word report back
   Walks every table row of the file in order. A cell whose text is one of
   the report's labels gives its value from the cell after it. The Doppler
   grid is read by its header row, and the label-less cells (arch line,
   miscellaneous, final diagnosis, advice) by the rows they follow.
   Returns one entry per report in the file: { echoNo, values, found }.
   ============================================================ */
const WNS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const LABEL_KEY = { name: "name", age: "age", sex: "sex", date: "date", ipdno: "ipdNo", opdno: "opdNo", echono: "echoNo", clinicalimpression: "clinical", pastprocedures: "pastProc", mvcommissures: "commissures",
  la: "la", ao: "ao", intersinusav: "intersinusAv", lvidd: "lvidd", lvids: "lvids", lvef: "lvef", la4c: "la4c", ra: "ra", ivsd: "ivsd", lvpwd: "lvpwd", rvidsd: "rvid", rvid: "rvid",
  rwma: "rwma", mv: "mv", av: "av", pvrvot: "pv", iasivs: "ias", ivc: "ivcLine", clotvegetation: "clot", pericardium: "peri",
  t: "wilT", m: "wilM", sv: "wilSv", c: "wilC", total: "wilTotal", diastolicdysfunction: "dd",
  tapse: "tapse", s: "sPrime", tvannulus: "tvAnnulus", pah: "pah", paspbytrjet: "pasp", reviewedby: "reviewedBy", studydoneby: "doneBy" };
const labelNorm = function (s) { return String(s || "").toLowerCase().replace(/[‘’']/g, "").replace(/[^a-z0-9]/g, ""); };
function docxRows(xmlText) {
  const dom = new DOMParser().parseFromString(xmlText, "application/xml");
  const rows = [];
  const textOf = function (tc) {
    const paras = [];
    const walk = function (node, into) {
      for (let n = node.firstChild; n; n = n.nextSibling) {
        if (n.nodeType !== 1) continue;
        const ln = n.localName;
        if (ln === "tbl") continue;                                   // a table inside a cell is not part of the report
        if (ln === "p") { const buf = []; walk(n, buf); paras.push(buf.join("")); }
        else if (ln === "t") into.push(n.textContent || "");
        else if (ln === "tab") into.push(" ");
        else if (ln === "br" || ln === "cr") into.push("\n");
        else if (ln === "delText" || ln === "del" || ln === "instrText") { /* deleted (tracked) text and field codes are not content */ }
        else walk(n, into);
      }
    };
    walk(tc, []);
    return paras.join("\n").replace(/ /g, " ").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
  };
  const trs = dom.getElementsByTagNameNS(WNS, "tr");
  for (let i = 0; i < trs.length; i++) {
    const tr = trs[i];
    // rows of a table nested inside a cell are skipped
    let nested = false;
    for (let p = tr.parentNode; p; p = p.parentNode) if (p.nodeType === 1 && p.localName === "tc") { nested = true; break; }
    if (nested) continue;
    const cells = [];
    for (let n = tr.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 1) continue;
      if (n.localName === "tc") cells.push(textOf(n));
      else if (n.localName === "sdt") { const inner = n.getElementsByTagNameNS(WNS, "tc"); for (let k = 0; k < inner.length; k++) cells.push(textOf(inner[k])); }
    }
    rows.push(cells);
  }
  return rows;
}
function blankToEmpty(v) { v = String(v == null ? "" : v).trim(); return /^_+( mm)?$/.test(v) ? "" : v; }
function reportsFromRows(rows) {
  const out = [];
  let cur = null, dop = null, after = "", miscAt = -1;
  const start = function () { cur = { echoNo: "", values: {}, found: 0 }; out.push(cur); dop = null; after = ""; miscAt = -1; };
  const put = function (k, v) {
    if (!cur) start();
    if (k === "echoNo") { cur.echoNo = String(v || "").trim(); return; }
    cur.values[k] = blankToEmpty(v); cur.found++;
  };
  rows.forEach(function (cells) {
    const norm = cells.map(labelNorm);
    // a new report starts at each "Name:" row (a day's file holds many)
    if (norm[0] === "name" && cells.length >= 4) start();
    // the Doppler grid: its header row fixes the columns
    if (norm.indexOf("pg") >= 0 && norm.indexOf("mg") >= 0) {
      dop = { pg: norm.indexOf("pg"), mg: norm.indexOf("mg"), area: norm.indexOf("area"), reg: norm.findIndex(function (x) { return /^gradeofreg/.test(x); }) };
      after = ""; miscAt = -1; return;
    }
    if (dop) {
      const v = { mv: "mv", av: "av", pvrvot: "pv", pv: "pv", tv: "tv" }[norm[0]];
      if (v && cells.length >= 4) {
        [["pg", "Pg"], ["mg", "Mg"], ["area", "Area"], ["reg", "Reg"]].forEach(function (x) { if (dop[x[0]] >= 0) put(v + x[1], cells[dop[x[0]]] || ""); });
        return;
      }
      dop = null;
    }
    // headings whose value is the whole row beneath them
    if (norm[0] === "finaldiagnosis" && cells.length === 1) { after = "finalDx"; miscAt = -1; return; }
    if (norm[0] === "advice" && cells.length === 1) { after = "advice"; miscAt = -1; return; }
    if (after) {
      const k = after; after = "";
      if (cells.length === 1) { put(k, cells[0]); return; }
    }
    // the two label-less rows under "PASP by TR Jet": the arch line, then anything else
    if (miscAt >= 0 && cells.length === 1) {
      put(miscAt === 0 ? "arch" : "misc", cells[0]);
      miscAt = miscAt === 0 ? 1 : -1;
      return;
    }
    miscAt = -1;
    // a label, then its value in the next cell (a cell holding only ":" is skipped)
    for (let i = 0; i < cells.length; i++) {
      const k = LABEL_KEY[norm[i]];
      if (!k) continue;
      if (k === "mv" && norm.indexOf("total") > i) continue;          // "MV:" opens the Wilkins line, where it is only a row label
      let j = i + 1;
      while (j < cells.length && /^[:=]$/.test(cells[j].trim())) j++;
      const v = j < cells.length ? cells[j] : "";
      if (k === "ivcLine") {
        const m = /^\s*([\d.?_]+(?:\s*[-x\/]\s*[\d.]+)?)\s*mm\b\s*[,;]?\s*([\s\S]*)$/i.exec(v);
        put("ivcMm", m ? m[1] : ""); put("ivc", m ? m[2] : v);
      } else if (k === "sex") put("sex", sex_(v));
      else put(k, v);
      if (k === "pasp") miscAt = 0;
      i = j;
    }
  });
  return out.filter(function (r) { return r.found >= 5; });
}
async function parseReportDocx(u8) {
  const files = await readZipBytes(u8);
  const doc = files.filter(function (f) { return f.name === "word/document.xml"; })[0];
  if (!doc) throw new Error("this is not a Word (.docx) file");
  const reports = reportsFromRows(docxRows(new TextDecoder().decode(doc.data)));
  if (!reports.length) throw new Error("no echo report was found in this file — it must be a report made by this app");
  return reports;
}
/* what an edited file changes, against the report as the registry has it: [{ k, label, was, now }] */
function wordChanges(R, values) {
  const out = [];
  FIELDS.forEach(function (f) {
    if (!(f.k in values)) return;
    let now = String(values[f.k] == null ? "" : values[f.k]).trim();
    if (f.t === "num") now = num_(now);
    if (f.t === "date") now = date_(now);
    const was = isUnread(R[f.k]) ? "" : String(R[f.k] == null ? "" : R[f.k]).trim();
    const same = f.t === "lines" ? was.replace(/\s*\n\s*/g, "\n") === now.replace(/\s*\n\s*/g, "\n") : was === now || (f.k === "sex" && sex_(was) === sex_(now));
    if (!same) out.push({ k: f.k, label: f.l, was: was, now: now });
  });
  return out;
}
