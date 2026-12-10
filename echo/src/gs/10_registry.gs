
/* ============================================================
   Echo numbers:  E-DDMMYY-NNN
   The counter for each day lives in the "Echo counters" tab. A number is
   never given twice: before one is handed out it is looked for in the
   scans tab and in that year's registry.
   ============================================================ */
function echoNoOf_(dateIso, n) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateIso || ""));
  if (!m) throw new Error("bad date for an echo number: " + dateIso);
  return "E-" + m[3] + m[2] + m[1].slice(2) + "-" + (n < 1000 ? ("00" + n).slice(-3) : String(n));
}
function echoNoParts_(no) {
  var m = /^E-(\d{2})(\d{2})(\d{2})-(\d{3,5})$/.exec(String(no || "").trim());
  if (!m) return null;
  return { dateIso: "20" + m[3] + "-" + m[2] + "-" + m[1], year: "20" + m[3], n: Number(m[4]) };
}
function isoOk_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return false;
  var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}
/* "11/11/26", "11-11-2026", "11.11.26" → "2026-11-11"; "" when it is not a real date */
function isoFromDmy_(v) {
  var m = /^\s*(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2}|\d{4})\s*$/.exec(String(v == null ? "" : v));
  if (!m) return "";
  var y = Number(m[3]); if (y < 100) y += 2000;
  var iso = y + "-" + ("0" + Number(m[2])).slice(-2) + "-" + ("0" + Number(m[1])).slice(-2);
  return isoOk_(iso) ? iso : "";
}
function dmyFromIso_(iso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return m ? m[3] + "/" + m[2] + "/" + m[1].slice(2) : "";
}
/* a date as typed in either form → "dd/mm/yy" for comparing */
function dmyNorm_(v) {
  var s = String(v == null ? "" : v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return dmyFromIso_(s.slice(0, 10));
  var iso = isoFromDmy_(s);
  return iso ? dmyFromIso_(iso) : s;
}
function echoNoTaken_(no) {
  var sc = ss_().getSheetByName(SCANS_TAB);
  if (sc && findRow_(sc, 2, no)) return true;
  return !!regFind_(no);
}
/* The next number of that day. The caller holds the lock. */
function echoAllocate_(dateIso) {
  if (!isoOk_(dateIso)) dateIso = now_("yyyy-MM-dd");
  var sh = sheet(COUNTERS_TAB, ["Date", "Last number", "Updated"]);
  var row = findRow_(sh, 1, dateIso);
  var n = row ? (Number(sh.getRange(row, 2).getDisplayValue()) || 0) : 0;
  var no;
  do { n++; no = echoNoOf_(dateIso, n); } while (echoNoTaken_(no));
  textRow_(sh, row || sh.getLastRow() + 1, [dateIso, String(n), now_()]);
  return no;
}
/* A number that was given and never used (the date on the sheet was
   corrected before the first save) goes back, when it was the day's last. */
function echoRelease_(no) {
  var p = echoNoParts_(no);
  if (!p || echoNoTaken_(no)) return false;
  var sh = ss_().getSheetByName(COUNTERS_TAB);
  var row = sh ? findRow_(sh, 1, p.dateIso) : 0;
  if (!row || Number(sh.getRange(row, 2).getDisplayValue()) !== p.n) return false;
  textRow_(sh, row, [p.dateIso, String(p.n - 1), now_()]);
  return true;
}
/* every cell of a row as plain text, so ids, dates and numbers stay exactly as written */
function textRow_(sh, row, values) {
  ensureCols(sh, values.length);
  if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), row - sh.getMaxRows());
  sh.getRange(row, 1, 1, values.length).setNumberFormat("@").setValues([values.map(function (v) { return v == null ? "" : String(v); })]);
}
function appendText_(sh, values) { var r = sh.getLastRow() + 1; textRow_(sh, r, values); return r; }

/* ============================================================
   The registry: one tab per year ("Echo 2026"), one row per report.
   The app sends the column headings with the values, so a field added to
   the app later simply becomes a new column at the end. Columns this script
   fills itself are listed in REG_SYS.
   ============================================================ */
var REG_SYS = ["Checked by", "Checked at", "Saved by", "Saved at", "Edits", "Last change",
               "Uploaded at", "Scanned at", "Read by", "Scan case id", "Front page", "Back page", "Front file id", "Back file id"];
function regSheetName_(year) { return REG_PREFIX + year; }
function regSheets_() {
  var list = [];
  ss_().getSheets().forEach(function (sh) {
    var m = /^Echo (\d{4})$/.exec(sh.getName());
    if (m) list.push({ sh: sh, year: Number(m[1]) });
  });
  list.sort(function (a, b) { return b.year - a.year; });
  return list;
}
/* the registry row of an echo number: { sh, row, have } or null */
function regFind_(echoNo) {
  var p = echoNoParts_(echoNo);
  var tabs = regSheets_();
  if (p) tabs.sort(function (a, b) { return (String(b.year) === p.year ? 1 : 0) - (String(a.year) === p.year ? 1 : 0); });
  for (var i = 0; i < tabs.length; i++) {
    var have = headersOf(tabs[i].sh);
    var col = have.indexOf(REG_KEY) + 1;
    var row = col ? findRow_(tabs[i].sh, col, String(echoNo)) : 0;
    if (row) return { sh: tabs[i].sh, row: row, have: have };
  }
  return null;
}
/* one row as { heading: shown text } — display values, so 38 is "38" and a date never turns into a Date */
function regRowObj_(sh, row, have) {
  var vals = sh.getRange(row, 1, 1, have.length).getDisplayValues()[0];
  var o = {};
  have.forEach(function (h, i) { if (h) o[h] = String(vals[i] == null ? "" : vals[i]); });
  return o;
}
/* A plain number in a numeric column is written as a number (so the registry can be sorted, averaged and
   charted) under a pattern that shows exactly the decimals it was written with: 52 → "0", 0.9 → "0.0",
   1.25 → "0.00". (A pattern with optional decimals, 0.###, would show 52 as "52." — and what the cell
   shows is what is read back.) Anything else — "55-60", "58 x 49", "07" — stays text, exactly as written. */
var REG_NUM_RE = /^-?(0|[1-9]\d{0,5})(\.\d{1,3})?$/;
function regNumFmt_(v) {
  var t = String(v), dot = t.indexOf(".");
  return dot < 0 ? "0" : "0." + new Array(t.length - dot).join("0");
}

function regSave_(req) {
  var headers = (req.headers || []).map(String);
  var values = (req.values || []).map(function (v) { return v == null ? "" : String(v); });
  var types = (req.types || []).map(String);
  if (!headers.length || headers.length !== values.length) throw new Error("no fields");
  if (headers.indexOf(REG_KEY) < 0) throw new Error("the fields carry no '" + REG_KEY + "' column");
  var by = String(req.by || "").trim();
  var source = String(req.source || "app");
  var dateIso = isoOk_(req.dateIso) ? String(req.dateIso) : "";
  var caseId = String(req.caseId || "");
  var c = caseId ? echoCaseRow_(caseId) : null;
  var no = String(req.echoNo || (c ? c.echoNo : "") || "").trim();
  if (no && !echoNoParts_(no)) throw new Error("that is not an echo number: " + no);
  var existing = no ? regFind_(no) : null;
  var renumbered = "", old = "";

  // The first save of a scanned case whose date was corrected on the review
  // screen: the number follows the corrected date (nothing has been printed
  // under the old one yet). Once a report has been saved its number is fixed.
  if (no && !existing && dateIso && echoNoParts_(no).dateIso !== dateIso && (!c || c.status !== "saved")) {
    old = no;
    if (c) { c.echoNo = ""; echoCaseWrite_(c); }       // frees the old number before it is looked for
    no = echoAllocate_(dateIso);
    echoRelease_(old);
    renumbered = old;
  }
  if (!no) no = echoAllocate_(dateIso || now_("yyyy-MM-dd"));
  var parts = echoNoParts_(no);

  var sh = existing ? existing.sh : sheet(regSheetName_(parts.year), null);
  var have = existing ? existing.have : headersOf(sh);
  var wanted = headers.concat(REG_SYS.filter(function (h) { return headers.indexOf(h) < 0; }));
  var added = false;
  if (!have.length) { have = wanted.slice(); added = true; }
  else wanted.forEach(function (h) { if (have.indexOf(h) < 0) { have.push(h); added = true; } });
  if (added) {
    ensureCols(sh, have.length);
    sh.getRange(1, 1, 1, have.length).setNumberFormat("@").setValues([have]);
    try { sh.setFrozenRows(1); } catch (e) {}
  }
  var prev = existing ? regRowObj_(sh, existing.row, have) : {};
  var now = now_();
  var rec = {};
  headers.forEach(function (h, i) { rec[h] = values[i]; });
  rec[REG_KEY] = no;
  rec["Saved at"] = now; rec["Saved by"] = by;
  rec["Checked at"] = prev["Checked at"] || now;
  rec["Checked by"] = prev["Checked by"] || by;
  rec["Edits"] = existing ? String((Number(prev["Edits"]) || 0) + 1) : "0";
  rec["Last change"] = existing ? (source === "word" ? "edited Word file read back" : "edited in the app") + (by ? " by " + by : "") + " " + now.slice(0, 16)
                                : "first saved" + (by ? " by " + by : "");
  // what the scanner knows about the sheet travels with the row
  var scanCols = ["Uploaded at", "Scanned at", "Read by", "Scan case id", "Front page", "Back page", "Front file id", "Back file id"];
  if (c) {
    rec["Uploaded at"] = c.uploaded; rec["Scanned at"] = c.scannedAt; rec["Read by"] = echoReadByText_(c.readBy);
    rec["Scan case id"] = c.caseId;
    rec["Front file id"] = c.frontId; rec["Back file id"] = c.backId;
    rec["Front page"] = c.frontId ? "https://drive.google.com/file/d/" + c.frontId + "/view" : "";
    rec["Back page"] = c.backId ? "https://drive.google.com/file/d/" + c.backId + "/view" : "";
  } else scanCols.forEach(function (h) { if (rec[h] == null || rec[h] === "") rec[h] = prev[h] || ""; });

  var typeOf = {};
  headers.forEach(function (h, i) { typeOf[h] = types[i] || "t"; });
  typeOf["Edits"] = "n";
  var row = [], fmts = [];
  have.forEach(function (h) {
    var v = rec[h] == null ? (prev[h] == null ? "" : prev[h]) : rec[h];
    var num = typeOf[h] === "n" && REG_NUM_RE.test(v);
    row.push(num ? Number(v) : v);
    fmts.push(num ? regNumFmt_(v) : "@");
  });
  var at = existing ? existing.row : sh.getLastRow() + 1;
  if (at > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 50);
  sh.getRange(at, 1, 1, have.length).setNumberFormats([fmts]).setValues([row]);

  // the same patient on the same date under another number: said, never blocked
  var dupes = [];
  try {
    var ni = have.indexOf("Name"), di = have.indexOf("Date"), ki = have.indexOf(REG_KEY);
    var nm = String(rec["Name"] || "").toLowerCase().replace(/[^a-z]/g, ""), dt = dmyNorm_(rec["Date"]);
    if (ni >= 0 && di >= 0 && nm && dt && sh.getLastRow() >= 2) {
      var from = Math.max(2, sh.getLastRow() - 599);
      var blk = sh.getRange(from, 1, sh.getLastRow() - from + 1, have.length).getDisplayValues();
      blk.forEach(function (r) {
        if (String(r[ki]) === no) return;
        if (String(r[ni]).toLowerCase().replace(/[^a-z]/g, "") === nm && dmyNorm_(r[di]) === dt) dupes.push(String(r[ki]));
      });
    }
  } catch (e) {}

  if (c) {
    c.echoNo = no; c.status = "saved"; c.checkedAt = now.slice(0, 16); c.savedBy = by;
    c.name = String(rec["Name"] || c.name); c.date = String(rec["Date"] || c.date);
    c.draft = ""; c.draftAt = ""; c.draftBy = ""; c.draftMs = "";
    echoCaseNote_(c, "saved to the registry" + (by ? " by " + by : "") + (renumbered ? " (renumbered from " + renumbered + " for the corrected date)" : ""));
    echoCaseWrite_(c);
  }
  return { echoNo: no, renumberedFrom: renumbered, savedAt: now, edits: Number(rec["Edits"]), replaced: !!existing, dupes: dupes.slice(0, 5), tab: sh.getName() };
}

function regGet_(req) {
  var hit = regFind_(String(req.echoNo || "").trim());
  if (!hit) return { found: false };
  var o = regRowObj_(hit.sh, hit.row, hit.have);
  var fields = [];
  hit.have.forEach(function (h) { if (h && o[h] !== "") fields.push([h, o[h]]); });
  return { found: true, fields: fields, tab: hit.sh.getName(), caseId: o["Scan case id"] || "",
    hasFront: !!o["Front file id"], hasBack: !!o["Back file id"] };
}

/* the columns a list needs, read whole (a year's tab can hold tens of thousands of rows) */
function regColumns_(sh, have, names) {
  var n = sh.getLastRow() - 1, out = {};
  if (n < 1) return { n: 0, cols: out };
  var idx = names.map(function (h) { return have.indexOf(h); });
  var lo = Math.min.apply(null, idx.filter(function (i) { return i >= 0; }).concat([have.length]));
  var hi = Math.max.apply(null, idx.concat([-1]));
  if (hi < 0) return { n: n, cols: out };
  if (hi - lo < 12) {
    var blk = sh.getRange(2, lo + 1, n, hi - lo + 1).getDisplayValues();
    names.forEach(function (h, k) { out[h] = idx[k] < 0 ? null : blk.map(function (r) { return String(r[idx[k] - lo]); }); });
  } else {
    names.forEach(function (h, k) {
      out[h] = idx[k] < 0 ? null : sh.getRange(2, idx[k] + 1, n, 1).getDisplayValues().map(function (r) { return String(r[0]); });
    });
  }
  return { n: n, cols: out };
}
var REG_LIST_COLS = [REG_KEY, "Date", "Name", "Age", "Sex", "IPD No", "OPD No"];
var REG_LIST_MORE = ["Final diagnosis", "LVEF (%)", "Saved at", "Checked by", "Edits"];

/* Search by echo number, name, IPD / OPD number (every word must be found)
   and / or by date; with nothing asked, the latest reports. Newest first. */
function regSearch_(req) {
  var q = String(req.q || "").trim().toLowerCase();
  var words = q ? q.split(/\s+/) : [];
  var date = req.date ? dmyNorm_(req.date) : "";
  var limit = Math.max(1, Math.min(200, Number(req.limit) || 60));
  var out = [], total = 0;
  var tabs = regSheets_();
  for (var t = 0; t < tabs.length && out.length < limit; t++) {
    var sh = tabs[t].sh, have = headersOf(sh);
    if (!have.length || sh.getLastRow() < 2) continue;
    var key = regColumns_(sh, have, REG_LIST_COLS), n = key.n, kc = key.cols;
    var rows = [];
    for (var i = n - 1; i >= 0; i--) {
      if (!String((kc[REG_KEY] || [])[i] || "") && !String((kc["Name"] || [])[i] || "")) continue;
      if (date && dmyNorm_((kc["Date"] || [])[i]) !== date) continue;
      if (words.length) {
        var hay = REG_LIST_COLS.map(function (h) { return kc[h] ? kc[h][i] : ""; }).join(" ").toLowerCase();
        if (!words.every(function (w) { return hay.indexOf(w) >= 0; })) continue;
      }
      total++;
      if (rows.length + out.length < limit) rows.push(i);
    }
    if (!rows.length) continue;
    var more = regColumns_(sh, have, REG_LIST_MORE).cols;
    rows.forEach(function (i) {
      var g = function (h) { var c = kc[h] || more[h]; return c ? c[i] : ""; };
      out.push({ echoNo: g(REG_KEY), date: g("Date"), name: g("Name"), age: g("Age"), sex: g("Sex"), ipd: g("IPD No"), opd: g("OPD No"),
        dx: String(g("Final diagnosis")).slice(0, 220), ef: g("LVEF (%)"), savedAt: g("Saved at"), checkedBy: g("Checked by"), edits: g("Edits"),
        tab: sh.getName() });
    });
  }
  return { cases: out, total: total, limit: limit };
}

/* every report of one study date, complete — for the day's Word file */
function regDay_(req) {
  var date = dmyNorm_(req.date);
  if (!isoFromDmy_(date)) throw new Error("give the date as DD/MM/YY");
  var out = [];
  regSheets_().forEach(function (t) {
    var sh = t.sh, have = headersOf(sh);
    var di = have.indexOf("Date");
    if (di < 0 || sh.getLastRow() < 2) return;
    var dates = sh.getRange(2, di + 1, sh.getLastRow() - 1, 1).getDisplayValues();
    for (var i = 0; i < dates.length && out.length < 400; i++) {
      if (dmyNorm_(dates[i][0]) !== date) continue;
      var o = regRowObj_(sh, i + 2, have), fields = [];
      have.forEach(function (h) { if (h && o[h] !== "") fields.push([h, o[h]]); });
      out.push({ echoNo: o[REG_KEY] || "", fields: fields });
    }
  });
  out.sort(function (a, b) { return a.echoNo < b.echoNo ? -1 : a.echoNo > b.echoNo ? 1 : 0; });
  return { date: date, cases: out };
}

function regRemove_(req) {
  var no = String(req.echoNo || "").trim();
  var hit = regFind_(no);
  if (!hit) return { removed: false };
  hit.sh.deleteRow(hit.row);
  echoLog_("", no, "registry", "removed", "row deleted" + (req.by ? " by " + req.by : ""));
  return { removed: true };
}
