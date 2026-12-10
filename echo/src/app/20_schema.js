
/* ============================================================
   The echo report: its fields
   One table drives everything — the review screen, the registry columns,
   the Word report and reading an edited Word file back.
     k  key in the report object        h  registry column heading
     l  label on screen / in the report s  side of the sheet (f front, b back)
     t  text | num | date | sex | id | lines      u  unit      r  usual range
   ============================================================ */
const FIELDS = [
  { k: "name", h: "Name", l: "Name", s: "f", t: "text" },
  { k: "age", h: "Age", l: "Age", s: "f", t: "num", u: "yrs", r: [0, 110] },
  { k: "sex", h: "Sex", l: "Sex", s: "f", t: "sex" },
  { k: "date", h: "Date", l: "Date", s: "f", t: "date" },
  { k: "ipdNo", h: "IPD No", l: "IPD No.", s: "f", t: "id" },
  { k: "opdNo", h: "OPD No", l: "OPD No.", s: "f", t: "id" },
  { k: "clinical", h: "Clinical impression", l: "Clinical Impression", s: "f", t: "text" },
  { k: "pastProc", h: "Past procedures", l: "Past Procedures", s: "f", t: "text" },
  { k: "la", h: "LA (mm)", l: "LA", s: "f", t: "num", u: "mm", r: [15, 80] },
  { k: "ao", h: "AO (mm)", l: "AO", s: "f", t: "num", u: "mm", r: [12, 60] },
  { k: "intersinusAv", h: "Intersinus AV (mm)", l: "Intersinus AV", s: "f", t: "num", u: "mm", r: [10, 60] },
  { k: "lvidd", h: "LVID d (mm)", l: "LVID (d)", s: "f", t: "num", u: "mm", r: [25, 90] },
  { k: "lvids", h: "LVID s (mm)", l: "LVID (s)", s: "f", t: "num", u: "mm", r: [12, 80] },
  { k: "lvef", h: "LVEF (%)", l: "LVEF", s: "f", t: "num", u: "%", r: [5, 85] },
  { k: "la4c", h: "LA 4C (mm)", l: "LA 4C", s: "f", t: "num", u: "mm", r: [15, 100] },
  { k: "ra", h: "RA (mm)", l: "RA", s: "f", t: "num", u: "mm", r: [15, 90] },
  { k: "ivsd", h: "IVS d (mm)", l: "IVS (d)", s: "f", t: "num", u: "mm", r: [4, 30] },
  { k: "lvpwd", h: "LVPW d (mm)", l: "LVPW (d)", s: "f", t: "num", u: "mm", r: [4, 30] },
  { k: "rvid", h: "RVID (mm)", l: "RVID (sd)", s: "f", t: "num", u: "mm", r: [8, 70] },
  { k: "rwma", h: "RWMA", l: "RWMA", s: "f", t: "text" },
  { k: "mv", h: "MV (2D)", l: "MV", s: "f", t: "text" },
  { k: "av", h: "AV (2D)", l: "AV", s: "f", t: "text" },
  { k: "pv", h: "PV / RVOT (2D)", l: "PV / RVOT", s: "f", t: "text" },
  { k: "ias", h: "IAS / IVS", l: "IAS/ IVS", s: "f", t: "text" },
  { k: "ivcMm", h: "IVC (mm)", l: "IVC", s: "f", t: "num", u: "mm", r: [4, 40] },
  { k: "ivc", h: "IVC collapse", l: "IVC collapse", s: "f", t: "text" },
  { k: "clot", h: "Clot / Vegetation", l: "Clot/Vegetation", s: "f", t: "text" },
  { k: "peri", h: "Pericardium", l: "Pericardium", s: "f", t: "text" },
  { k: "wilT", h: "Wilkins T", l: "T", s: "b", t: "num", r: [0, 4] },
  { k: "wilM", h: "Wilkins M", l: "M", s: "b", t: "num", r: [0, 4] },
  { k: "wilSv", h: "Wilkins SV", l: "SV", s: "b", t: "num", r: [0, 4] },
  { k: "wilC", h: "Wilkins C", l: "C", s: "b", t: "num", r: [0, 4] },
  { k: "wilTotal", h: "Wilkins total", l: "Total", s: "b", t: "num", r: [0, 16] },
  { k: "dd", h: "Diastolic dysfunction", l: "Diastolic Dysfunction", s: "b", t: "text" },
  { k: "mvPg", h: "MV PG (mmHg)", l: "MV PG", s: "b", t: "num", u: "mmHg", r: [0, 60] },
  { k: "mvMg", h: "MV MG (mmHg)", l: "MV MG", s: "b", t: "num", u: "mmHg", r: [0, 40] },
  { k: "mvArea", h: "MV area (cm2)", l: "MV area", s: "b", t: "num", u: "cm²", r: [0.3, 7] },
  { k: "mvReg", h: "MV regurgitation", l: "MV regurgitation", s: "b", t: "text" },
  { k: "avPg", h: "AV PG (mmHg)", l: "AV PG", s: "b", t: "num", u: "mmHg", r: [0, 200] },
  { k: "avMg", h: "AV MG (mmHg)", l: "AV MG", s: "b", t: "num", u: "mmHg", r: [0, 120] },
  { k: "avArea", h: "AV area (cm2)", l: "AV area", s: "b", t: "num", u: "cm²", r: [0.2, 6] },
  { k: "avReg", h: "AV regurgitation", l: "AV regurgitation", s: "b", t: "text" },
  { k: "pvPg", h: "PV PG (mmHg)", l: "PV PG", s: "b", t: "num", u: "mmHg", r: [0, 150] },
  { k: "pvMg", h: "PV MG (mmHg)", l: "PV MG", s: "b", t: "num", u: "mmHg", r: [0, 100] },
  { k: "pvArea", h: "PV area (cm2)", l: "PV area", s: "b", t: "num", u: "cm²", r: [0.2, 6] },
  { k: "pvReg", h: "PV regurgitation", l: "PV regurgitation", s: "b", t: "text" },
  { k: "tvPg", h: "TV PG (mmHg)", l: "TV PG", s: "b", t: "num", u: "mmHg", r: [0, 60] },
  { k: "tvMg", h: "TV MG (mmHg)", l: "TV MG", s: "b", t: "num", u: "mmHg", r: [0, 30] },
  { k: "tvArea", h: "TV area (cm2)", l: "TV area", s: "b", t: "num", u: "cm²", r: [0.3, 12] },
  { k: "tvReg", h: "TV regurgitation", l: "TV regurgitation", s: "b", t: "text" },
  { k: "commissures", h: "MV commissures", l: "MV Commissures", s: "b", t: "text" },
  { k: "tapse", h: "TAPSE (mm)", l: "TAPSE", s: "b", t: "num", u: "mm", r: [5, 40] },
  { k: "sPrime", h: "S' (cm/s)", l: "S’", s: "b", t: "num", u: "cm/s", r: [3, 30] },
  { k: "tvAnnulus", h: "TV annulus (mm)", l: "TV Annulus", s: "b", t: "num", u: "mm", r: [15, 70] },
  { k: "pah", h: "PAH", l: "PAH", s: "b", t: "text" },
  { k: "pasp", h: "PASP (mmHg)", l: "PASP by TR Jet", s: "b", t: "num", u: "mmHg", r: [10, 160] },
  { k: "arch", h: "Aortic arch", l: "Aortic arch", s: "b", t: "text" },
  { k: "misc", h: "Miscellaneous", l: "Miscellaneous", s: "b", t: "lines" },
  { k: "finalDx", h: "Final diagnosis", l: "Final Diagnosis", s: "b", t: "lines" },
  { k: "advice", h: "Advice", l: "Advice", s: "b", t: "lines" },
  { k: "reviewedBy", h: "Reviewed by", l: "Reviewed by", s: "b", t: "text" },
  { k: "doneBy", h: "Study done by", l: "Study Done by", s: "b", t: "text" },
];
const FIELD = {}; FIELDS.forEach(function (f) { FIELD[f.k] = f; });
const HEAD_KEY = {}; FIELDS.forEach(function (f) { HEAD_KEY[f.h] = f.k; });
const MEAS_KEYS = ["la", "ao", "intersinusAv", "lvidd", "lvids", "lvef", "la4c", "ra", "ivsd", "lvpwd", "rvid"];
const ROW2D_KEYS = ["mv", "av", "pv", "ias", "clot", "peri"];
const VALVES = [["mv", "MV"], ["av", "AV"], ["pv", "PV/RVOT"], ["tv", "TV"]];
const DOP_COLS = [["Pg", "PG", "mmHg"], ["Mg", "MG", "mmHg"], ["Area", "Area", "cm²"], ["Reg", "Grade of Reg.", ""]];
/* what the old sheet prints as the default answer of each row, and what "normal" reads as on the new one */
const V1_DEFAULT = { mv: "Normal", av: "Normal, Tricuspid", pv: "Normal", ias: "Intact", ivc: "50% Collapsing with Respiration",
  clot: "Absent", peri: "Normal; No Effusion", arch: "Left sided aortic Arch; No e/o Coarctation of Aorta" };
const V2_NORMAL = { mv: "Normal", av: "Normal, Tricuspid", pv: "Normal", ias: "Intact", clot: "Absent", peri: "Normal; No Effusion" };
/* the registry's columns, in order: the ones a list needs come first */
const REG_FIRST = ["date", "name", "age", "sex", "ipdNo", "opdNo"];
const REG_KEYS = REG_FIRST.concat(FIELDS.map(function (f) { return f.k; }).filter(function (k) { return REG_FIRST.indexOf(k) < 0; }));
const REG_EXTRA = ["Echo No on sheet", "Unsure fields", "Not read", "Scanner notes", "App version"];

function blankReport() {
  const R = { echoNo: "", sheetEchoNo: "", _unsure: [], _notes: {} };
  FIELDS.forEach(function (f) { R[f.k] = ""; });
  return R;
}

/* ============================================================
   The reading prompt — sent to the sheet, which reads every uploaded page
   with it. One prompt serves both sides of the sheet and both printings;
   the answer says which it was.
   ============================================================ */
const PROMPT_PAGE = `You are reading ONE photographed or scanned page of the ECHOCARDIOGRAPHY AND COLOUR DOPPLER proforma of the Department of Cardiology, LTMG Hospital (Lokmanya Tilak Municipal General Hospital), Sion, Mumbai. The proforma is one sheet printed on both sides: a FRONT and a BACK. This image is ONE side. Two printings are in use.

FIRST DECIDE WHICH SIDE AND WHICH PRINTING THIS IS
- PRINTED CORNER MARKERS: newer v2 printings carry a small black-and-white square pattern in each of the four page corners. They are alignment marks for software, never data — not ticks, not handwriting, not part of any field. Ignore them.
- NEW printing ("v2"): a centred footer reads "ECHO PROFORMA v2 — Page 1 of 2 (FRONT)" or "ECHO PROFORMA v2 — Page 2 of 2 (BACK)". The FRONT has the hospital letterhead, a boxed patient block with large boxes (Name, Age, Sex, Date, IPD No., OPD No., Clinical impression; there is no Echo No. row, the app numbers the studies itself), a MEASUREMENTS grid of boxes, RWMA tick boxes and a 2D ECHO FINDINGS table of tick boxes. The BACK is headed "ECHOCARDIOGRAPHY PROFORMA — BACK (Page 2 of 2)" and has (on early v2 printings only) a Name / Date strip, Wilkins score boxes, Diastolic dysfunction, the DOPPLER table, TAPSE / S' / TV annulus, PASP by TR jet, PAH, Aortic arch, Miscellaneous, FINAL DIAGNOSIS lines, ADVICE and the signatures.
- OLD printing ("v1"): no footer. The FRONT has the letterhead with the crest, the title "ECHO CARDIOGRAPHY AND COLOUR DOPPLER REPORT", five doctors' names, then Name / Age / Sex / Date / Echo No., "Clinical Impression", "Measurements :", "RWMA:" and "2D Echo findings:" whose seven rows carry PRE-PRINTED default answers. The BACK starts with "Wilkins's Score:" and has "Diastolic Dysfunction:", a table headed PG / MG / Area / Grade of Reg. with rows MV, AV, PV/RVOT, TV, then TAPSE, S'=, TV Annulus, PAH, "Miscellaneous:", "PASP by TR Jet … mmHg", a pre-printed line "Left sided aortic Arch; No e/o Coarctation of Aorta", "Final Diagnosis:", "ADVICE:", "Reviewed by:" and "Study Done by : (Cardiology Registrar)".
- Return "side": "front" or "back", and "form": "v2" or "v1".
- If the image is not a page of this proforma at all (a blank sheet, another form, an ECG, a prescription, a typed report), return {"side":"other","why":"<a few words>"} and nothing else.
- The paper is thin: faint MIRROR-IMAGE print or writing showing through from the other side is NOT data. Ignore it completely.

GENERAL RULES
- The form is PRE-PRINTED. Only HANDWRITING and pen marks are patient data. Never return a printed label, a printed unit ("mm", "%", "mmHg", "cm/s", "cm²") or a printed hint as a value.
- OMIT every key whose field is blank, unticked or absent. Do not pad the answer with empty strings, and never invent a value because a field "ought" to have one — most sheets leave many fields empty.
- UNREADABLE HANDWRITING: if a field is clearly written in but you cannot read it with confidence, return the single character "?" for it. Never guess a number or a name. A field that was simply left blank is omitted, not "?". Where only one digit of a number or a date is illegible, keep the legible digits and put "?" in place of the illegible one (e.g. "4?", "1?/11/26").
- NUMBERS: return the digits exactly as written, with the decimal point if one is written ("0.9", "1.2"), WITHOUT the unit. A range ("55-60") is returned as the range. Two numbers written in one box ("45 x 38", "45/38") are returned as written. Do not convert units and do not round.
- DATES are day / month / year. Return "dd/mm/yy" as written; never swap day and month, even if the result looks unusual.
- STRUCK-OUT writing is not data: where a value has been scored through and another written beside or above it, return only the replacement.
- NAMES: return the name as written, letter by letter. If a letter is doubtful choose the likelier and list "name" under "unsure".

TICK BOXES (new printing)
- Every tick box is printed immediately BEFORE the word it belongs to. A mark belongs to the word on its RIGHT, never to the word on its left.
- A box counts as ticked only if it carries a deliberate pen stroke (a tick, a cross, a filled box) inside or across it. The tail of a tick from a neighbouring box or the row above or below, a fold, a shadow, a photocopy speck or the thick printed edge of an empty box is NOT a tick.
- For a row of tick boxes return in "ticks" ONLY the printed words whose boxes are ticked, spelled exactly as printed. A word whose box is empty must not appear. Handwriting on the row's "Other" / "Details" line goes in "note", verbatim.

FRONT — NEW PRINTING (v2)
- Patient block: "name"; "age" (the digits in the boxes after Age); "sex" ("M" or "F", by the ticked box); "date"; "ipdNo" and "opdNo" (what is written in their rows of small boxes, read left to right as one number, one character per box — normally digits; keep a letter or a "/" if one is written. A row left empty is omitted; a number shorter than the row of boxes is normal: stop at the last filled box and never pad with "?"); "echoNo" (only an old printing has Echo No. boxes — return it as "E-dddddd-ddd" if one is written there; otherwise leave it empty); "clinical" (the handwriting on the Clinical impression line).
- MEASUREMENTS: each value is handwritten INSIDE the box to the right of its label; the printed unit sits at the box's right edge. Return them under "m" with these keys — left column, top to bottom: "la" (LA), "ao" (AO), "intersinusAv" (Intersinus AV), "lvidd" (LVID (d)), "lvids" (LVID (s)), "lvef" (LVEF); right column, top to bottom: "la4c" (LA 4C), "ra" (RA), "ivsd" (IVS (d)), "lvpwd" (LVPW (d)), "rvid" (RVID (sd)). Take each value from the box on the SAME line as its label, and never carry a value from the left pair of columns to the right pair.
- "past": the PAST PROCEDURES section (just below the patient block). Return it only if something there is ticked or written. It has one line of tick boxes, then a small grid:
  "ticks": the ticked words of the line — PTCA, CABG, ICR, BMV, PPM, MV annuloplasty, TV annuloplasty; "note": the handwriting after "Other" on that line.
  The LEFT half of the grid has rows MVR, AVR and TVR and columns Bioprosthetic | Mechanical | Leaflet (bio) / disc (mech) movement (boxes "Adequate", "Inadequate") | Brand. For each of these rows in which ANY box is ticked or the Brand cell is written, return "mvr" / "avr" / "tvr": {"type": "bioprosthetic" or "mechanical" (which of the two columns is ticked; TVR has no mechanical box), "movement": "adequate" or "inadequate", "brand": the handwriting in the Brand cell}. A row with nothing in it is omitted.
  The RIGHT half has rows ASD and VSD and columns Device closure | Patch closure | Residual defect (boxes "No", "Yes") | Size (mm) | PSG (mmHg, VSD only). For each of these rows in which anything is ticked or written, return "asd" / "vsd": {"kind": ["device"] or ["patch"] (the ticked column), "residual": "yes" or "no", "size": the digits in the Size cell, "psg": the digits in the PSG cell}.
- "rwma": {"ticks":[…],"note":"…"} — the tick words are: No RWMA, Global LV hypokinesia, Minimal hypokinesia, Hypokinesia of A / AL / AS wall, Hypokinesia of I / IL / IS wall; "note" is the "Walls / details" line.
- The MV row's tick boxes are "Normal", "Thickened", "MAC+", "Doming AML", "Restricted PML", "Prolapse" and, on the line below, "Calcified" (older v2 printings had "Calcified" in the first line and no "MAC+"). Return each ticked box by its printed word exactly, "MAC+" included.
- 2D ECHO FINDINGS: if the box before "ALL NORMAL" (beside the heading) is ticked, return "allNormal": true. Then, under "f2d", one object per row that has anything ticked or written: "mv", "av", "pv" (PV / RVOT), "ias" (IAS / IVS), "ivc", "clot" (Clot / Vegetation), "peri" (Pericardium) — each {"ticks":[…],"note":"…"}. The IAS / IVS row also has "Size : ____ mm" → "size" (digits). The IVC row starts with a handwritten diameter before "mm" → "mm" (digits). Rows with nothing ticked and nothing written are omitted.

FRONT — OLD PRINTING (v1)
- "name", "age", "sex" (written as M / F / Male / Female — return "M" or "F"), "date", "echoNo" (the handwritten Echo No., exactly as written, if any), "clinical" (the handwriting after "Clinical Impression").
- This printing has no place for hospital numbers, but if an IPD or an OPD number has been handwritten anywhere on this side with its label (for example "IPD 123456", "IPD No. 4567/26", "OPD 8891" near the top), return the number as "ipdNo" / "opdNo". A number with no such label is not one of these.
- "Measurements :" — each handwritten number sits between the colon after its label and the printed "mm" or "%". Left column, top to bottom: LA, AO, Intersinus AV, LVID (d), LVID (s), LVEF. Right column, top to bottom: LA 4C, RA, IVS (d), LVPW (d), RVID (sd). Return them under "m" with the keys listed above. Keep every number on its own line and in its own column.
- "RWMA:" — the handwriting after it goes, verbatim, in "rwma": {"note":"…"} (e.g. "Nil", "No", "LAD territory hypokinetic").
- "2D Echo findings:" — each row has a PRE-PRINTED default answer: MV "Normal"; AV "Normal, Tricuspid"; PV / RVOT "Normal"; IAS/ IVS "Intact"; IVC "____ mm, 50% Collapsing with Respiration"; Clot/Vegetation "Absent"; Pericardium "Normal; No Effusion". The doctor leaves a default alone when it applies, and strikes it out and/or writes beside it when it does not. Under "f2d" return, for each row that was TOUCHED BY THE PEN (keys mv, av, pv, ias, ivc, clot, peri): "struck": true ONLY if the printed default words themselves have been scored through, crossed out or written over; and "note": the handwriting on that row, verbatim (never the printed default itself). A row left exactly as printed, with no pen mark, is omitted. For the IVC row also return "mm": the handwritten diameter written before the printed "mm"; a ">" or "<" written before the printed "50%" goes in "note".

BACK — NEW PRINTING (v2)
- "backName" and "backDate": only the first v2 printings had a Name / Date strip at the top of the back (repeating the front's); the current back has none, so leave both empty unless such a strip is written.
- "wilkins": {"t","m","sv","c","total"} — the single digits written in the boxes after T, M, SV and C, and the number in the Total box. Omit the whole object when all five boxes are empty (usual, unless there is mitral stenosis).
- "dd": {"ticks":[…],"note":"…"} — Diastolic dysfunction; tick words: Nil, Grade I, Grade II, Grade III, Indeterminate; "note" is its "Other" line.
- "dop": the DOPPLER table. One object per row that has anything in it: "mv", "av", "pv" (PV / RVOT), "tv". In each: "pg" (the number in the PG mmHg column), "mg" (MG mmHg), "area" (Area cm²) and "reg": the ONE ticked grade of regurgitation of that row — Nil, Trivial, Mild, Moderate or Severe. Keep every number in its own row and its own column; most cells are normally empty and must stay omitted.
- "commissures": the "MV commissures" lines under the Doppler table — {"lateral": …, "medial": …}, each the ONE ticked word of its line: "not split", "partially split" or "completely split". Omit a line with nothing ticked, and the whole object when both are empty.
- "tapse", "sPrime" (S'), "tvAnnulus", "pasp" (PASP by TR jet): the numbers written in their boxes. "pah": {"ticks":[…]} from Nil, Mild, Moderate, Severe.
- "arch": {"ticks":[…]} — the Aortic arch pair is "Left sided" / "Right sided"; the Coarctation of aorta pair is printed "No evidence" / "Present": return the ticked ones as "Left sided", "Right sided", "No evidence of coarctation", "Coarctation present".
- "misc": the handwriting on the Miscellaneous lines. "finalDx": the FINAL DIAGNOSIS as an ARRAY — one string per written line, in order, verbatim, without the printed line number (keep abbreviations such as RHD (rheumatic heart disease), MS, MR, AR, TR, PAH, LVEF, RWMA, HHD, IHD, LVH, S/P, PTCA, CABG, BMV, MVR, AVR exactly as written). "advice": the handwriting on the ADVICE lines. "doneBy": the name written after "Study done by". "reviewedBy": the name written after "Reviewed by". A signature that is only a scrawl with no readable name is "?".

BACK — OLD PRINTING (v1)
- "wilkins": the numbers handwritten after "T:", "M:", "SV:", "C:" and "Total:" on the Wilkins's Score line (the printed "MV:" that begins the line is only a label). Omit when none is written.
- "dd": {"note":"…"} — the handwriting after "Diastolic Dysfunction:", verbatim (e.g. "Grade I", "Nil", "Gr II").
- "dop": the table whose header reads PG, MG, Area, Grade of Reg. and whose rows are MV, AV, PV/RVOT, TV. "pg", "mg", "area" are the handwritten numbers of the row, each placed under the column heading it sits beneath; "reg" is the handwriting under "Grade of Reg.", verbatim (e.g. "Mild MR", "Trivial", "Gr II AR", "Nil"). Only rows and cells that have writing are returned.
- "tapse" (the number after TAPSE), "sPrime" (after S'=), "tvAnnulus" (after TV Annulus:), "pasp" (the number before "mmHg" on the "PASP by TR Jet" line), "pah": {"note": the handwriting after the printed word PAH}.
- "arch": the pre-printed line "Left sided aortic Arch; No e/o Coarctation of Aorta". Return {"struck": true} ONLY if that printed line has been scored through, and "note" for any handwriting on or beside it. Omit "arch" when the line is untouched.
- "misc": any other handwriting in the Miscellaneous area. "finalDx" (an array, one string per written line), "advice", "reviewedBy" and "doneBy" exactly as for the new printing.

WHAT YOU WERE UNSURE OF
- Besides the fields, return "unsure": a list of the fields you read only tentatively — where a careful reader would want to look at the sheet again. Flag a field when: a handwritten figure has two plausible readings (6 / 0, 7 / 1, 3 / 8, 4 / 9, 38 / 58) and you chose the likelier; a decimal point may or may not be there; a tick sits between two boxes or could be the tail of a tick from a neighbouring row; a mark is faint and may be a smudge, show-through or printing artefact; a word or name you could read only in part; the area is blurred, cut off, folded or under glare; you could not tell whether a printed default had been struck out.
- Each entry is the dotted path of that field in your answer, e.g. "name", "date", "m.lvidd", "m.lvef", "f2d.mv", "f2d.ivc.mm", "dop.mv.pg", "dop.av.reg", "wilkins.total", "pasp", "finalDx[1]". A field you flag is still returned the way you read it; "unsure" only says where to look again.
- Flag only what was genuinely doubtful: on a clearly written sheet the list is short or absent. It never replaces "?" for a value you could not read at all.

Return ONLY minified JSON, no fences, no commentary.

SHAPE (the angle brackets are placeholders that only show where things go — they are never values, and a key is returned only when the sheet has something there)
A front: {"side":"front","form":"<v2|v1>","name":"<…>","age":"<…>","sex":"<M|F>","date":"<dd/mm/yy>","ipdNo":"<…>","opdNo":"<…>","echoNo":"<…>","clinical":"<…>","past":{"ticks":["<printed word>"],"mvr":{"type":"<bioprosthetic|mechanical>","movement":"<adequate|inadequate>","brand":"<…>"},"vsd":{"kind":["<device|patch>"],"residual":"<yes|no>","size":"<…>","psg":"<…>"},"note":"<…>"},"m":{"la":"<…>","ao":"<…>","intersinusAv":"<…>","lvidd":"<…>","lvids":"<…>","lvef":"<…>","la4c":"<…>","ra":"<…>","ivsd":"<…>","lvpwd":"<…>","rvid":"<…>"},"rwma":{"ticks":["<printed word>"],"note":"<…>"},"allNormal":true,"f2d":{"mv":{"ticks":["<printed word>"],"struck":true,"note":"<…>"},"ias":{"ticks":["<printed word>"],"size":"<…>","note":"<…>"},"ivc":{"mm":"<…>","ticks":["<printed word>"],"struck":true,"note":"<…>"}},"unsure":["<path>"]}
A back: {"side":"back","form":"<v2|v1>","backName":"<…>","backDate":"<dd/mm/yy>","wilkins":{"t":"<…>","m":"<…>","sv":"<…>","c":"<…>","total":"<…>"},"dd":{"ticks":["<printed word>"],"note":"<…>"},"dop":{"mv":{"pg":"<…>","mg":"<…>","area":"<…>","reg":"<…>"},"av":{"pg":"<…>","reg":"<…>"}},"commissures":{"lateral":"<not split|partially split|completely split>","medial":"<…>"},"tapse":"<…>","sPrime":"<…>","tvAnnulus":"<…>","pasp":"<…>","pah":{"ticks":["<printed word>"],"note":"<…>"},"arch":{"ticks":["<printed word>"],"struck":true,"note":"<…>"},"misc":"<…>","finalDx":["<line 1>","<line 2>"],"advice":"<…>","doneBy":"<…>","reviewedBy":"<…>","unsure":["<path>"]}`;

/* ============================================================
   From what the scanner read (one answer per side) to the report
   ============================================================ */
const UNREAD_IN = "?";
const isUnread = function (v) { return String(v == null ? "" : v).trim() === UNREAD_IN; };
const has = function (v) { return v != null && String(v).trim() !== "" && String(v).trim() !== UNREAD_IN; };
const S_ = function (v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); };
const arr_ = function (v) { return Array.isArray(v) ? v : (v == null || v === "" ? [] : [v]); };
/* a placeholder echoed back by the model ("<…>") is nothing */
function txt_(v) {
  if (v == null || typeof v === "object") return "";
  const s = String(v).replace(/[ \t]+/g, " ").trim();
  return /^<[^<>]*>$/.test(s) || /^(null|none|n\/a|nil written|blank|empty|-+|_+)$/i.test(s) ? "" : s;
}
function num_(v) {
  let s = txt_(v);
  if (!s) return "";
  s = s.replace(/\s*(mm\s*hg|mmhg|mm|cm\s*\/\s*s(ec)?|cm\s*2|cm²|sq\.?\s*cm|cms?|%|m\/s|yrs?|years?|y\/o|y)\s*\.?$/i, "").trim();
  return s.replace(/^[:=\-\s]+/, "").replace(/\s*x\s*/gi, " x ").trim();
}
function sex_(v) {
  const s = txt_(v);
  if (/^m(ale)?\b/i.test(s)) return "M";
  if (/^f(emale)?\b/i.test(s)) return "F";
  return s;
}
function date_(v) {
  const s = txt_(v).replace(/\s+/g, "");
  const m = /^([\d?]{1,2})[\/.\-]([\d?]{1,2})[\/.\-]([\d?]{2,4})$/.exec(s);
  if (!m) return s;
  const pad = function (x) { return x.length === 1 ? "0" + x : x; };
  return pad(m[1]) + "/" + pad(m[2]) + "/" + (m[3].length === 4 && m[3].indexOf("?") < 0 ? m[3].slice(2) : m[3]);
}
/* written lines → one per line, the sheet's own line numbers dropped (the model may return an array or one string with line breaks) */
function lines_(v) {
  const out = [];
  arr_(v).forEach(function (x) {
    if (x == null || typeof x === "object") return;
    String(x).split(/\r?\n/).forEach(function (ln) { const t = txt_(ln).replace(/^\s*\d{1,2}\s*[.)]\s+/, ""); if (t) out.push(t); });
  });
  return out.join("\n");
}
function joinParts(parts, sep) {
  const out = [];
  parts.forEach(function (p) { p = txt_(p); if (p && out.map(function (x) { return x.toLowerCase(); }).indexOf(p.toLowerCase()) < 0) out.push(p); });
  return out.join(sep || ", ");
}
const sameText = function (a, b) { return String(a || "").toLowerCase().replace(/[^a-z0-9]/g, "") === String(b || "").toLowerCase().replace(/[^a-z0-9]/g, ""); };
function ticksOf(x) { return arr_(x && x.ticks).map(txt_).filter(Boolean); }
function isV2(j) {
  if (!j) return false;
  const f = String(j.form || "").toLowerCase();
  if (f === "v2") return true;
  if (f === "v1") return false;
  return !!(j.allNormal || j.backName || JSON.stringify(j).indexOf('"ticks"') >= 0);
}

/* one row of the 2D findings → the words the report prints */
/* the MV box "MAC+" (and MAC written by hand) reads as Mitral annular calcification */
function macWord(t) { return /^\s*MAC\s*\+?\s*$/i.test(String(t)) ? "Mitral annular calcification" : String(t).replace(/\bMAC\s*\+?(?=[\s,;.]|$)/g, "Mitral annular calcification"); }
function composeRow(k, x, v2, allNormal, o) {
  x = x && typeof x === "object" ? x : {};
  o = o || {};
  const note = k === "mv" && txt_(x.note) !== UNREAD_IN ? macWord(txt_(x.note)) : txt_(x.note);
  if (note === UNREAD_IN && !ticksOf(x).length && !o.lead) return { text: UNREAD_IN };
  if (v2) {
    let parts = ticksOf(x).filter(function (t) { return !(o.drop && o.drop.test(t)); });
    if (k === "ias") {
      const shunt = parts.filter(function (t) { return /l\s*(→|->|to|-)\s*r|r\s*(→|->|to|-)\s*l|bidirectional/i.test(t); })
        .map(function (t) { return /bidirectional/i.test(t) ? "bidirectional" : /^\s*l/i.test(t) ? "L→R" : "R→L"; });
      parts = parts.filter(function (t) { return !/l\s*(→|->|to|-)\s*r|r\s*(→|->|to|-)\s*l|bidirectional/i.test(t); });
      const size = num_(x.size);
      if (size) parts.push(size + " mm");
      if (shunt.length) parts.push(shunt.join(" / ") + " shunt");
    }
    if (k === "mv") parts = parts.map(macWord);         // "MAC+" is printed as its meaning
    if (k === "peri") {
      const grade = parts.filter(function (t) { return /^(mild|moderate|large)$/i.test(t); });
      const eff = parts.some(function (t) { return /^effusion$/i.test(t); });
      if (eff || grade.length) {
        parts = parts.filter(function (t) { return !/^(mild|moderate|large|effusion)$/i.test(t) && !/normal/i.test(t); });
        parts.unshift((grade.length ? grade.join(" to ") + " " : "") + "pericardial effusion");
        parts[0] = parts[0].charAt(0).toUpperCase() + parts[0].slice(1);
      } else parts = parts.map(function (t) { return /normal/i.test(t) ? V2_NORMAL.peri : t; });
    }
    if (o.lead) return { text: joinParts([o.lead].concat(parts, [note])), hint: o.hint };
    if (!parts.length && !note) return allNormal ? { text: V2_NORMAL[k] } : { text: "", hint: "nothing was ticked or written for this row on the sheet" };
    return { text: joinParts(parts.concat([note])) };
  }
  // the old sheet: the printed default stands unless it was struck out
  const dflt = V1_DEFAULT[k];
  if (x.struck) return note ? { text: note } : { text: "", hint: "the printed “" + dflt + "” was struck out, but nothing readable was written in its place" };
  if (note && !sameText(note, dflt)) {
    return { text: dflt + ", " + note, hint: "the printed “" + dflt + "” was not struck out, yet “" + note + "” is written beside it — keep whichever applies" };
  }
  return { text: dflt };
}
function composeIvc(x, v2, sidePresent) {
  x = x && typeof x === "object" ? x : {};
  const mm = num_(x.mm), note = txt_(x.note);
  if (v2) {
    const t = joinParts(ticksOf(x).concat([note]));
    return { mm: mm, text: t, hint: !t && !mm ? "nothing was marked for the IVC on the sheet" : "" };
  }
  if (!sidePresent) return { mm: "", text: "" };
  const dflt = V1_DEFAULT.ivc;
  if (x.struck) return { mm: mm, text: note };
  if (/^[<>≤≥]\s*$/.test(note)) return { mm: mm, text: note + dflt };
  if (note && !sameText(note, dflt)) return { mm: mm, text: dflt + ", " + note, hint: "the printed “" + dflt + "” was not struck out, yet “" + note + "” is written beside it — keep whichever applies" };
  return { mm: mm, text: dflt };
}
const RWMA_ANT = "Hypokinesia of anterior, anteroseptal and anterolateral walls of LV";
const RWMA_INF = "Hypokinesia of inferior, inferoseptal and inferolateral walls of LV";
const RWMA_MIN_ANT = "Minimal hypokinesia of anterior, anteroseptal and anterolateral walls of LV";
const RWMA_MIN_INF = "Minimal hypokinesia of inferior, inferoseptal and inferolateral walls of LV";
const RWMA_MIN_GLOBAL = "Minimal global LV hypokinesia";
function composeRwma(x, v2) {
  x = x && typeof x === "object" ? x : (typeof x === "string" ? { note: x } : {});
  const note = txt_(x.note), ticks = ticksOf(x);
  if (!v2 || !ticks.length) return note;
  // the wall boxes are printed as abbreviations and written out in full on the report;
  // "Minimal hypokinesia" qualifies whichever of the other boxes is ticked with it
  const minimal = ticks.some(function (t) { return /^minimal/i.test(t); });
  const rest = ticks.filter(function (t) { return !/^minimal/i.test(t); });
  const parts = rest.map(function (t) {
    if (/hypokines.*\bA\s*\/\s*AL\s*\/\s*AS\b/i.test(t)) return minimal ? RWMA_MIN_ANT : RWMA_ANT;
    if (/hypokines.*\bI\s*\/\s*IL\s*\/\s*IS\b/i.test(t)) return minimal ? RWMA_MIN_INF : RWMA_INF;
    if (/global/i.test(t)) return minimal ? RWMA_MIN_GLOBAL : t;
    return t;
  });
  // ticked on its own it says nothing about where: kept as written, and flagged on the review screen
  if (minimal && !parts.some(function (p) { return /^minimal/i.test(p); })) parts.unshift("Minimal hypokinesia");
  return joinParts(parts.concat([note]), ". ");
}
function composeArch(x, v2, sidePresent) {
  if (!sidePresent) return { text: "" };
  x = x && typeof x === "object" ? x : {};
  const note = txt_(x.note);
  if (v2) {
    const parts = ticksOf(x).map(function (t) {
      if (/right/i.test(t)) return "Right sided aortic Arch";
      if (/left/i.test(t)) return "Left sided aortic Arch";
      if (/no\b|no evid/i.test(t)) return "No e/o Coarctation of Aorta";
      if (/present|coarct/i.test(t)) return "Coarctation of Aorta present";
      return t;
    });
    return { text: joinParts(parts.concat([note]), "; ") };
  }
  if (x.struck) return { text: note };
  if (note && !sameText(note, V1_DEFAULT.arch)) return { text: V1_DEFAULT.arch + "; " + note, hint: "the printed line was not struck out, yet “" + note + "” is written beside it — keep whichever applies" };
  return { text: V1_DEFAULT.arch };
}
/* ---------- past procedures (front, new printing) ----------
   → the "Past Procedures" line of the report, and what each procedure puts in
   the rows it concerns (a prosthesis in the MV / AV row, a closure in the
   IAS / IVS row, a pacing lead or a tricuspid prosthesis under Miscellaneous). */
function obj_(x) { return x && typeof x === "object" && !Array.isArray(x) ? x : {}; }
function prosthesis_(valve, x, tv) {
  const type = tv ? "bioprosthetic" : (/mech/i.test(txt_(x.type)) ? "mechanical" : /bio/i.test(txt_(x.type)) ? "bioprosthetic" : "");
  const brand = txt_(x.brand), mv = txt_(x.movement);
  const movement = /inadeq/i.test(mv) ? "inadequate" : /adeq/i.test(mv) ? "adequate" : "";
  const what = type === "mechanical" ? "disc movement" : "leaflet movement";
  const kind = [type, brand].filter(Boolean).join(", ");
  const row = valve + " prosthesis in situ" + (kind ? " (" + kind + ")" : "") + (movement ? "; " + what + " " + movement : "");
  const hints = [];
  if (!type) hints.push("bioprosthetic or mechanical was not ticked");
  if (!movement) hints.push((type ? what : "leaflet / disc movement") + " was not ticked");
  return { proc: { M: "MVR", A: "AVR", T: "TVR" }[valve.charAt(0)] + (kind ? " (" + kind + ")" : ""), row: row, hint: hints.length ? hints.join("; ") + " for the " + valve + " prosthesis — check the sheet" : "" };
}
function closure_(which, x) {
  const kinds = arr_(x.kind).concat(ticksOf(x)).map(function (k) { return String(k).toLowerCase(); });
  const kind = kinds.some(function (k) { return /patch/.test(k); }) ? "patch" : kinds.some(function (k) { return /device/.test(k); }) ? "device" : "";
  const res = txt_(x.residual).toLowerCase(), size = num_(x.size), psg = which === "VSD" ? num_(x.psg) : "";
  let row = which + " " + (kind || "closure") + " in situ";
  let hint = kind ? "" : "device or patch closure was not ticked";
  if (/^y/.test(res) || (!res && (size || psg))) {
    row += " with residual defect" + (size ? " of " + size + " mm" : "") + (psg ? ", PSG of " + psg + " mmHg" : "");
    if (!size) hint = (hint ? hint + "; " : "") + "residual defect ticked but its size is not written";
    else if (which === "VSD" && !psg) hint = (hint ? hint + "; " : "") + "residual VSD: the PSG is not written";
  } else if (/^n/.test(res)) row += " without residual defect";
  else hint = (hint ? hint + "; " : "") + "residual defect yes / no was not ticked";
  return { proc: which + " " + (kind || "") + " closure", row: row, hint: hint ? hint + " — check the sheet" : "" };
}
function readPast(p) {
  p = obj_(p);
  const out = { list: [], mv: null, av: null, ias: [], misc: [], mvLead: [], hints: {} };
  const ticks = ticksOf(p).map(function (t) { return t.replace(/\s+/g, " "); });
  const ticked = function (re) { return ticks.some(function (t) { return re.test(t); }); };
  [[/^ptca|^pci/i, "PTCA"], [/^cabg/i, "CABG"], [/^icr/i, "ICR"], [/^bmv|^ptmc/i, "BMV"], [/^ppm|pacemaker/i, "PPM"]].forEach(function (x) { if (ticked(x[0])) out.list.push(x[1]); });
  const keys = Object.keys(p);
  const present = function (k) { return keys.indexOf(k) >= 0 && (Object.keys(obj_(p[k])).length > 0 || p[k] === true); };
  if (present("mvr") || ticked(/^mvr/i)) { const x = prosthesis_("MV", obj_(p.mvr)); out.list.push(x.proc); out.mv = x.row; if (x.hint) out.hints.mv = x.hint; }
  if (present("avr") || ticked(/^avr/i)) { const x = prosthesis_("AV", obj_(p.avr)); out.list.push(x.proc); out.av = x.row; if (x.hint) out.hints.av = x.hint; }
  if (present("tvr") || ticked(/^tvr/i)) { const x = prosthesis_("TV", obj_(p.tvr), true); out.list.push(x.proc); out.misc.push(x.row); if (x.hint) out.hints.misc = x.hint; }
  if (ticked(/^mv\s*annulo/i)) { out.list.push("MV annuloplasty"); out.mvLead.push("S/P MV annuloplasty"); }
  if (ticked(/^tv\s*annulo/i)) { out.list.push("TV annuloplasty"); out.misc.push("S/P TV annuloplasty"); }
  ["asd", "vsd"].forEach(function (k) {
    if (!present(k)) return;
    const x = closure_(k.toUpperCase(), obj_(p[k]));
    out.list.push(x.proc); out.ias.push(x.row);
    if (x.hint) out.hints.ias = (out.hints.ias ? out.hints.ias + "; " : "") + x.hint;
  });
  if (out.list.indexOf("PPM") >= 0) out.misc.unshift("Pacing lead in situ");
  const note = txt_(p.note);
  out.text = joinParts(out.list.concat([note]));
  return out;
}
function commissures_(x) {
  x = obj_(x);
  const one = function (v) { v = txt_(v).toLowerCase(); return /partial/.test(v) ? "partially split" : /complete/.test(v) ? "completely split" : /not|un|no/.test(v) ? "not split" : v; };
  const l = one(x.lateral), m = one(x.medial);
  if (l && m && l === m) return "Both commissures " + l;
  return joinParts([l ? "Lateral " + l : "", m ? "medial " + m : ""]).replace(/^medial/, "Medial");
}
function ticksOrNote(x) {
  if (typeof x === "string") return txt_(x);
  x = x && typeof x === "object" ? x : {};
  return joinParts(ticksOf(x).concat([txt_(x.note)]));
}
/* the scanner's "unsure" paths, in the report's own keys */
function unsureKeys(list) {
  const out = [];
  const add = function (k) { if (k && FIELD[k] && out.indexOf(k) < 0) out.push(k); };
  const cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };
  arr_(list).forEach(function (p) {
    const parts = String(p || "").replace(/\[\d+\]/g, "").split(".").map(function (s) { return s.trim(); }).filter(Boolean);
    const a = parts[0], b = parts[1], c = parts[2];
    if (!a) return;
    if (a === "m") add(b);
    else if (a === "f2d") { if (b === "ivc") { add(c === "mm" ? "ivcMm" : "ivc"); if (!c) add("ivcMm"); } else add(b); }
    else if (a === "allNormal") ROW2D_KEYS.forEach(add);
    else if (a === "wilkins") { if (b) add("wil" + cap(b)); else ["wilT", "wilM", "wilSv", "wilC", "wilTotal"].forEach(add); }
    else if (a === "dop") { if (b && c) add(b + cap(c)); else if (b) ["Pg", "Mg", "Area", "Reg"].forEach(function (x) { add(b + x); }); }
    else if (a === "backName") add("name");
    else if (a === "backDate") add("date");
    else if (a === "echoNo") { /* the handwritten number is only a note */ }
    else add(a);
  });
  return out;
}
function normalizeReading(fr, br) {
  const R = blankReport(), hints = {};
  fr = fr && typeof fr === "object" ? fr : null; br = br && typeof br === "object" ? br : null;
  let unsure = [], past = null;
  if (fr) {
    const v2 = isV2(fr);
    R.name = txt_(fr.name); R.age = num_(fr.age); R.sex = sex_(fr.sex); R.date = date_(fr.date);
    R.ipdNo = txt_(fr.ipdNo).replace(/\s+/g, ""); R.opdNo = txt_(fr.opdNo).replace(/\s+/g, "");
    R.sheetEchoNo = txt_(fr.echoNo); R.clinical = txt_(fr.clinical);
    const m = fr.m && typeof fr.m === "object" ? fr.m : {};
    MEAS_KEYS.forEach(function (k) { R[k] = num_(m[k]); });
    R.rwma = composeRwma(fr.rwma, v2);
    const f2 = fr.f2d && typeof fr.f2d === "object" ? fr.f2d : {};
    past = v2 ? readPast(fr.past) : null;
    if (past) R.pastProc = past.text;
    const rowOpts = {
      mv: past && past.mv ? { lead: past.mv, drop: /^normal$|prosthe/i, hint: past.hints.mv } : past && past.mvLead.length ? { lead: past.mvLead.join(", ") } : null,
      av: past && past.av ? { lead: past.av, drop: /^normal$|^tricuspid$|^bicuspid$|prosthe/i, hint: past.hints.av } : null,
      ias: past && past.ias.length ? { lead: past.ias.join("; "), drop: /^intact$/i, hint: past.hints.ias } : null,
    };
    ROW2D_KEYS.forEach(function (k) { const x = composeRow(k, f2[k], v2, !!fr.allNormal, rowOpts[k]); R[k] = x.text; if (x.hint) hints[k] = x.hint; });
    const iv = composeIvc(f2.ivc, v2, true); R.ivcMm = iv.mm; R.ivc = iv.text; if (iv.hint) hints.ivc = iv.hint;
    unsure = unsure.concat(unsureKeys(fr.unsure));
  }
  if (br) {
    const v2b = isV2(br);
    const w = br.wilkins && typeof br.wilkins === "object" ? br.wilkins : {};
    R.wilT = num_(w.t); R.wilM = num_(w.m); R.wilSv = num_(w.sv); R.wilC = num_(w.c); R.wilTotal = num_(w.total);
    R.dd = ticksOrNote(br.dd);
    const dop = br.dop && typeof br.dop === "object" ? br.dop : {};
    VALVES.forEach(function (v) {
      const x = dop[v[0]] && typeof dop[v[0]] === "object" ? dop[v[0]] : {};
      R[v[0] + "Pg"] = num_(x.pg); R[v[0] + "Mg"] = num_(x.mg); R[v[0] + "Area"] = num_(x.area);
      R[v[0] + "Reg"] = typeof x.reg === "object" ? ticksOrNote(x.reg) : txt_(x.reg);
    });
    R.tapse = num_(br.tapse); R.sPrime = num_(br.sPrime); R.tvAnnulus = num_(br.tvAnnulus); R.pasp = num_(br.pasp);
    R.pah = ticksOrNote(br.pah);
    const ar = composeArch(br.arch, v2b, true); R.arch = ar.text; if (ar.hint) hints.arch = ar.hint;
    R.commissures = commissures_(br.commissures);
    R.misc = lines_(br.misc); R.finalDx = lines_(br.finalDx); R.advice = lines_(br.advice);
    R.reviewedBy = txt_(br.reviewedBy); R.doneBy = txt_(br.doneBy);
    if (!fr) { R.name = txt_(br.backName); R.date = date_(br.backDate); }
    unsure = unsure.concat(unsureKeys(br.unsure));
  }
  if (past && past.misc.length) {
    R.misc = past.misc.concat(R.misc ? R.misc.split("\n") : []).filter(function (l, i, a) { return a.indexOf(l) === i; }).join("\n");
    if (past.hints.misc) hints.misc = past.hints.misc;
  }
  R._unsure = unsure.filter(function (k, i) { return unsure.indexOf(k) === i; });
  // lines of the final diagnosis that follow from the measurements, added when the sheet does not already say them
  if (fr && br) {
    const add = dxSuggestions(R);
    if (add.length) { R.finalDx = withDxLines(R.finalDx, add); hints.finalDx = "added by the app from the measurements: " + add.map(function (a) { return "“" + a.line + "”"; }).join(", ") + " — check before saving"; }
  }
  R._notes = hints;
  return R;
}

/* ============================================================
   The department's rules for the final diagnosis
   ============================================================ */
const firstNum = function (v) { const n = numbersIn(v); return n.length ? n[0] : null; };
function dxContext(R) {
  const hist = [R.pastProc, R.finalDx, R.clinical].join("\n");
  return {
    ptca: /\b(PTCA|PCI)\b/i.test(hist), cabg: /\bCABG\b/i.test(hist), bmv: /\b(BMV|PTMC)\b/i.test(hist),
    mvr: /\bMVR\b/i.test(R.pastProc || "") || /MV prosthesis|prosthetic mitral|mitral prosthesis/i.test([R.mv, R.finalDx].join(" ")),
    ischRwma: /anterior|anteroseptal|anterolateral|inferior|inferoseptal|inferolateral/i.test(R.rwma || ""),
    lvh: [R.ivsd, R.lvpwd].map(firstNum).some(function (n) { return n != null && n >= 12; }),
  };
}
/* [{ line, test, at }] — what the final diagnosis should say and does not */
function dxSuggestions(R) {
  const dx = String(R.finalDx || ""), c = dxContext(R), out = [];
  const want = function (line, test, at) { if (!test.test(dx)) out.push({ line: line, test: test, at: at }); };
  if (c.lvh) {
    if (c.ischRwma || c.ptca || c.cabg) {
      const sp = [c.ptca ? "PTCA" : "", c.cabg ? "CABG" : ""].filter(Boolean).join(" and ");
      want("Ischaemic and hypertensive heart disease" + (sp ? ", S/P " + sp : ""), /isch(a)?emic\s+and\s+hypertensive/i, "top");
    } else want("Hypertensive heart disease", /hypertensive heart disease|\bHHD\b/i, "top");
    want("Concentric LVH", /concentric\s+(LVH|left ventricular hypertrophy)/i, "top");
  }
  const ms = msGrade(R, c);
  if (ms && !ms.conflict && !ms.said) out.push({ line: ms.line, test: ms.test, at: "ms" });
  const tapse = firstNum(R.tapse);
  if (tapse != null && tapse < 18) want("Evidence of right ventricular dysfunction", /(right ventricular|\bRV)\s+(systolic\s+)?dysfunction/i, "end");
  return out;
}
/* mitral stenosis graded by the MV area: ≤ 1.5 cm² severe, 1.51–2 moderate (restenosis after a BMV) */
function msGrade(R, c) {
  c = c || dxContext(R);
  const a = firstNum(R.mvArea);
  if (a == null || a > 2 || c.mvr || String(R.mvArea).indexOf("?") >= 0) return null;
  const sev = a <= 1.5 ? "Severe" : "Moderate", word = c.bmv ? "mitral restenosis" : "mitral stenosis";
  const dx = String(R.finalDx || "");
  const said = new RegExp(sev + "\\s+(" + (c.bmv ? "mitral\\s+re-?stenosis|MS\\b[^\\n]*re-?stenosis" : "mitral\\s+(re-?)?stenosis|MS\\b") + ")", "i").test(dx);
  const other = /(mild|moderate|severe|critical)\s+(mitral\s+(re-?)?stenosis|MS\b)/ig;
  let m, conflict = "";
  while ((m = other.exec(dx))) if (m[1].toLowerCase() !== sev.toLowerCase()) conflict = m[0];
  const restenosisMissing = c.bmv && !said && new RegExp(sev + "\\s+(mitral\\s+stenosis|MS\\b)", "i").test(dx);
  return { area: a, sev: sev, line: sev + " " + word + " (MVA " + String(R.mvArea).trim() + " sq cm)", said: said, conflict: conflict, restenosisMissing: restenosisMissing,
    test: new RegExp(sev + "\\s+(mitral\\s+(re-?)?stenosis|MS\\b)", "i") };
}
/* the suggested lines put in their places: heart-disease lines first, mitral stenosis after an RHD line, RV dysfunction last */
function withDxLines(dx, add) {
  let lines = String(dx || "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
  const top = add.filter(function (a) { return a.at === "top"; }).map(function (a) { return a.line; });
  const end = add.filter(function (a) { return a.at === "end"; }).map(function (a) { return a.line; });
  const ms = add.filter(function (a) { return a.at === "ms"; }).map(function (a) { return a.line; });
  if (ms.length) {
    const at = lines.findIndex(function (l) { return /\bRHD\b|rheumatic/i.test(l); });
    lines.splice(at >= 0 ? at + 1 : 0, 0, ms[0]);
  }
  lines = top.concat(lines, end);
  return lines.join("\n");
}

/* ============================================================
   Checks on the review screen — nothing here changes a value; it only
   points at fields worth a second look against the sheet.
   ============================================================ */
function parseLooseDate(v) {
  if (!has(v) || String(v).indexOf("?") >= 0) return null;
  const m = String(v).trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (!m) return null;
  const d = parseInt(m[1], 10), mo = parseInt(m[2], 10);
  let y = parseInt(m[3], 10);
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return { y: y, m: mo, d: d };
}
function isoFromLoose(v) {
  const p = parseLooseDate(v);
  if (!p) return "";
  const pad = function (n) { return n < 10 ? "0" + n : String(n); };
  return p.y + "-" + pad(p.m) + "-" + pad(p.d);
}
function isoToLoose(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? m[3] + "/" + m[2] + "/" + m[1].slice(2) : "";
}
function dateIssue(v) {
  if (isUnread(v)) return "not read — please fill in";
  if (!has(v)) return "no date — please fill in";
  if (String(v).indexOf("?") >= 0) return "a digit could not be read — please verify";
  const p = parseLooseDate(v);
  if (!p) return "not a recognisable date — check day/month/year";
  const d = new Date(p.y, p.m - 1, p.d), today = new Date();
  today.setHours(0, 0, 0, 0);
  if (d.getTime() > today.getTime()) return "this date is in the future — please verify";
  if (today.getTime() - d.getTime() > 400 * 86400000) return "this date is more than a year ago — please verify";
  return "";
}
const numbersIn = function (v) { return (String(v || "").match(/\d+(\.\d+)?/g) || []).map(Number); };
/* { key: { lvl: "err" | "warn", msg } } */
function issuesOf(R) {
  const out = {};
  const put = function (k, lvl, msg) { if (!out[k] || (lvl === "err" && out[k].lvl !== "err")) out[k] = { lvl: lvl, msg: msg }; };
  FIELDS.forEach(function (f) {
    const v = R[f.k];
    if (isUnread(v)) { put(f.k, "err", "written on the sheet but not readable — fill it in from the sheet"); return; }
    if (f.t === "num" && has(v)) {
      if (String(v).indexOf("?") >= 0) { put(f.k, "err", "a digit could not be read — please verify"); return; }
      const ns = numbersIn(v);
      if (!ns.length) { put(f.k, "warn", "not a number — check against the sheet"); return; }
      if (f.u === "mm" && ns.some(function (n) { return n > 0 && n < 10 && String(v).indexOf(".") >= 0; }) && f.r && f.r[0] >= 8) {
        put(f.k, "warn", "this looks like centimetres — the report is in mm"); return;
      }
      if (f.r && ns.some(function (n) { return n < f.r[0] || n > f.r[1]; })) put(f.k, "warn", "outside the usual range (" + f.r[0] + "–" + f.r[1] + (f.u ? " " + f.u : "") + ") — check against the sheet");
    }
  });
  if (!has(R.name)) put("name", "err", isUnread(R.name) ? "the name could not be read — fill it in" : "no name — fill it in");
  const di = dateIssue(R.date); if (di) put("date", "err", di);
  if (has(R.sex) && !/^[MF]$/.test(R.sex)) put("sex", "warn", "choose M or F");
  const d = numbersIn(R.lvidd)[0], s = numbersIn(R.lvids)[0];
  if (d && s && s >= d) { put("lvids", "warn", "LVID (s) is not smaller than LVID (d) — one of them may be misread"); put("lvidd", "warn", "LVID (d) is not larger than LVID (s) — one of them may be misread"); }
  const w = ["wilT", "wilM", "wilSv", "wilC"].map(function (k) { return numbersIn(R[k])[0]; });
  const tot = numbersIn(R.wilTotal)[0];
  if (w.every(function (x) { return x != null; }) && tot != null && w.reduce(function (a, b) { return a + b; }, 0) !== tot) put("wilTotal", "warn", "T + M + SV + C = " + w.reduce(function (a, b) { return a + b; }, 0) + ", not " + tot);
  // --- the department's rules ---
  const rw = String(R.rwma || "");
  if (/^minimal hypokinesia\.?$|^minimal hypokinesia\.\s/i.test(rw.trim())) put("rwma", "warn", "“Minimal hypokinesia” is ticked without saying where — tick global, A/AL/AS or I/IL/IS too");
  if (/minimal/i.test(rw)) {
    const ef = numbersIn(R.lvef);
    if (ef.length && !ef.some(function (n) { return n >= 45 && n <= 50; }) && !(ef.length > 1 && Math.min.apply(null, ef) <= 50 && Math.max.apply(null, ef) >= 45))
      put("lvef", "warn", "minimal hypokinesia usually goes with an LVEF of 45–50% — check the two agree");
  }
  const c = dxContext(R), ms = msGrade(R, c);
  if (ms) {
    if (ms.conflict) put("finalDx", "err", "MVA " + R.mvArea + " sq cm is " + ms.sev.toLowerCase() + " mitral " + (c.bmv ? "restenosis" : "stenosis") + ", but the diagnosis says “" + ms.conflict + "”");
    else if (ms.restenosisMissing) put("finalDx", "warn", "after a BMV this is " + ms.sev.toLowerCase() + " mitral RE-stenosis — say so in the diagnosis");
    const what = ms.sev.toLowerCase() + " mitral " + (c.bmv ? "restenosis" : "stenosis") + " (MVA " + R.mvArea + ")";
    if (!has(R.wilTotal)) put("wilTotal", "warn", what + ": the Wilkins score is not filled in");
    if (!has(R.mvPg)) put("mvPg", "warn", what + ": the MV peak gradient is not filled in");
    if (!has(R.mvMg)) put("mvMg", "warn", what + ": the MV mean gradient is not filled in");
  }
  const sugg = dxSuggestions(R);
  if (sugg.length && !(out.finalDx && out.finalDx.lvl === "err")) put("finalDx", "warn", "the measurements call for: " + sugg.map(function (a) { return "“" + a.line + "”"; }).join(", "));
  if (/doming|restricted\s+PML/i.test(R.mv || "") && !/\bRHD\b|rheumatic/i.test(R.finalDx || "") && !out.finalDx)
    put("finalDx", "warn", "doming AML / restricted PML is usually rheumatic — the diagnosis does not mention RHD");
  if (/\bRHD\b|rheumatic/i.test(R.finalDx || "") && /^normal\b/i.test(String(R.av || "").trim()))
    put("av", "warn", "in RHD the aortic valve is usually thickened — check this row");
  Object.keys(R._notes || {}).forEach(function (k) { if (!out[k]) put(k, "warn", R._notes[k]); });
  return out;
}

/* ---------- the report ⇄ a registry row ----------
   A field that was written on the sheet but could not be read is saved blank and
   named under "Not read", so the row rebuilds the same report (and the Word file
   prints the same red blank). "Unsure fields" records what the scanner had
   flagged and the resident left as it was at the first save; a saved report is a
   checked report, so the flags are not raised again when it is opened later. */
function unsureText(R) { return (R._unsure || []).map(function (k) { return FIELD[k] ? FIELD[k].h : k; }).join("; "); }
function registryRecord(R, extra) {
  extra = extra || {};
  const headers = ["Echo No"], values = [R.echoNo || ""], types = ["t"];
  const notRead = [];
  REG_KEYS.forEach(function (k) {
    const f = FIELD[k];
    let v = R[k] == null ? "" : String(R[k]).trim();
    if (v === UNREAD_IN) { notRead.push(f.h); v = ""; }
    headers.push(f.h); values.push(v); types.push(f.t === "num" ? "n" : "t");
  });
  const more = { "Echo No on sheet": R.sheetEchoNo || "", "Unsure fields": extra.unsure != null ? String(extra.unsure) : unsureText(R),
    "Not read": notRead.join("; "), "Scanner notes": extra.notes || "", "App version": APP_VERSION };
  REG_EXTRA.forEach(function (h) { headers.push(h); values.push(more[h] || ""); types.push("t"); });
  return { headers: headers, values: values, types: types };
}
function reportFromFields(fields) {
  const R = blankReport(), meta = {};
  (fields || []).forEach(function (p) {
    const h = String(p[0]), v = p[1] == null ? "" : String(p[1]);
    if (h === "Echo No") R.echoNo = v;
    else if (h === "Echo No on sheet") R.sheetEchoNo = v;
    else if (HEAD_KEY[h]) {
      const f = FIELD[HEAD_KEY[h]];
      // a sheet whose locale writes decimals with a comma shows 0.9 as "0,9"
      R[f.k] = f.t === "num" && /^-?\d+,\d{1,3}$/.test(v) ? v.replace(",", ".") : v;
    } else meta[h] = v;
  });
  String(meta["Not read"] || "").split(";").forEach(function (h) { const k = HEAD_KEY[h.trim()]; if (k && R[k] === "") R[k] = UNREAD_IN; });
  return { R: R, meta: meta };
}
