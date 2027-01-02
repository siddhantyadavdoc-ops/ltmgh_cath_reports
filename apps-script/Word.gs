/* ============================================================
   14.14 — corrected Word files
   The app reads a resident's corrected Word report and saves the case with the
   ordinary "append". Six columns of the case's own row belong to it; Code.gs
   keeps them when the case is saved again from the app:
     Word corrected     when
     Word corrected by  which resident ("Saved by" stays the typist)
     Word file saved    when the file was last saved in Word
     Word changes (typed → Word)    each changed field: before, after, who, when
     Word wording without a field   wording changed in Word that no field holds
     Word report text   the file's whole text, word for word
   The typing PCs' program (word/watcher) sends corrected files to the "Word files"
   tab and a Drive folder (wordKnown, wordInbox); the open app takes them from
   there (wordClaim, wordPend, wordFile, wordMark).
   wordLog adds one row per corrected file to the "Scan accuracy" tab (route
   "registry fix (Word)": outside the scan's own percentages, read by the
   learning) and puts the resident's version into the case's labels.json, so a
   training set holds: page photos, as scanned, as typed, as corrected.
   ============================================================ */
var WORD_COLS = ["Word corrected", "Word corrected by", "Word file saved", "Word changes (typed \u2192 Word)", "Word wording without a field", "Word report text"];

function wordLog_(req) {
  var acc = cathStr_(req.accId, 80), known = /^[bp]:/.test(acc), left = Array.isArray(req.left) ? req.left.slice(0, 60) : [];
  var type = req.type === "PTCA" ? "PTCA" : "CAG", at = cathNow_();
  var id = ("w:" + (known ? acc : type + ":" + cathStr_(req.no, 40))).slice(0, 60) + ":" + at.replace(/\D/g, "");
  var r = accLog_({ id: id, type: type, no: req.no, route: "registry fix (Word)", n: req.n, w: req.w, a: req.a, perSect: req.perSect, by: req.by, app: req.app,
    changes: "[typed by " + cathStr_(req.typist, 60).replace(/[\[\]\n]/g, " ") + "]\n" + (left.length ? "[not placed: " + left.length + "]\n" : "") + String(req.changes || "") });
  var label = false, why = "";
  if (known && req.final) { try { label = wordLabel_(acc, req, left, at); } catch (e) { why = String(e && e.message || e); } }
  return { logged: r.logged, label: label, labelError: why };
}
/* the resident's version becomes the label; the typist's is kept beside it */
function wordLabel_(acc, req, left, at) {
  var it = trainRoot_().getFoldersByName(acc.replace(/[^A-Za-z0-9_\-]+/g, "_"));
  if (!it.hasNext()) return false;
  var fi = it.next().getFilesByName("labels.json");
  if (!fi.hasNext()) return false;
  var f = fi.next(), L = JSON.parse(f.getBlob().getDataAsString("UTF-8"));
  if (!L.typist) L.typist = L.final || null;
  L.final = req.final;
  (L.word = L.word || []).push({ at: at, by: cathStr_(req.by, 60), typist: cathStr_(req.typist, 60), complete: !left.length, left: left, text: String(req.text || "").slice(0, 49000) });
  f.setContent(JSON.stringify(L, null, 1));
  return true;
}

/* 14.35: a report that was opened (or kept on a phone) before a Word file corrected the case does not know that correction.
   Saving it would put the old values back, as happened on 2 Jan 2027: it is refused before anything is written. */
function wordRounds_(json) { try { var o = JSON.parse(json); return o && o._word && Array.isArray(o._word.log) ? o._word.log.length : 0; } catch (e) { return 0; } }
function wordKeep_(a, b, json) {
  var mine = wordRounds_(json);
  [a, b].forEach(function (x) {
    if (!x) return;
    var c = headersOf(x.sheet).indexOf(CASE_JSON_COL); if (c < 0) return;
    var old = String(x.sheet.getRange(x.row, c + 1).getValue() || ""); if (old.indexOf('"_word"') < 0) return;
    if (wordRounds_(old) > mine) throw new Error("NOT SAVED: this case was corrected from a Word file after this copy was opened. Close it, open the case again from the registry and make your change there.");
  });
}

/* ---------- the files the typing PCs send ---------- */
var WORDF_TAB = "Word files", WORDF_FOLDER = "Corrected Word files", WORDF_MAX = 12000000;
var WORDF_HEAD = ["Received", "File", "PC", "Saved in Word", "Saved by", "Status", "Case", "Result", "Handled by", "Drive file", "SHA-1", "Taken at"];
function wordRows_() {
  var sh = sheet(WORDF_TAB, WORDF_HEAD), n = sh.getLastRow();
  var v = n > 1 ? sh.getRange(2, 1, n - 1, WORDF_HEAD.length).getValues() : [];
  return { sh: sh, rows: v.map(function (r, i) { return { at: i + 2, name: cell(r[1]), pc: cell(r[2]), status: cell(r[5]), note: cell(r[7]), fid: cell(r[9]), sha: cell(r[10]).replace(/^s:/, ""), taken: Number(r[11]) || 0 }; }) };
}
function wordSha_(x) { x = String(x || "").toLowerCase(); if (!/^[0-9a-f]{40}$/.test(x)) throw new Error("bad file id"); return x; }
function wordPcs_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty("WORD_PCS") || "{}") || {}; } catch (e) { return {}; } }
/* 14.15: with what the PC says of itself: folders watched, folders gone, files refused (nothing from the first version of the program) */
function wordPcSeen_(pc, info) {
  pc = cathStr_(pc, 40); if (!pc) return;
  var o = wordPcs_(), n = function (x) { return Math.max(0, Math.min(9999, Number(x) || 0)); };
  o[pc] = info && info.v ? { t: Date.now(), v: n(info.v), folders: n(info.folders), missing: n(info.missing), refused: n(info.refused) } : { t: Date.now() };
  PropertiesService.getScriptProperties().setProperty("WORD_PCS", JSON.stringify(o));
}
function wordPcForget_(req) {
  var o = wordPcs_(), k = cathStr_(req.pc, 40), had = Object.prototype.hasOwnProperty.call(o, k); delete o[k];
  PropertiesService.getScriptProperties().setProperty("WORD_PCS", JSON.stringify(o)); return { forgot: had };
}
/* 14.15: is it working - each PC's last sign of life, and what became of the files */
function wordState_(rows) {
  var now = Date.now(), o = wordPcs_(), late = 0, n = {};
  rows.forEach(function (r) {
    n[r.status] = (n[r.status] || 0) + 1;
    if ((r.status === "waiting" || r.status === "being read") && r.taken && now - r.taken > 60 * 60000) late++;
  });
  return { wait: n["needs a person"] || 0, late: late, queue: (n["waiting"] || 0) + (n["being read"] || 0), total: rows.length, done: n["done"] || 0,
    last: rows.reduce(function (a, r) { return Math.max(a, r.taken || 0); }, 0),
    pcs: Object.keys(o).sort().map(function (k) { var x = typeof o[k] === "number" ? { t: o[k] } : o[k] || {}; return { pc: k, t: x.t || 0, min: Math.round((now - (x.t || 0)) / 60000), v: x.v || 1, folders: x.folders, missing: x.missing || 0, refused: x.refused || 0 }; }) };
}
/* which of these files the sheet does not have yet; also says that the PC is alive */
function wordKnown_(req) {
  wordPcSeen_(req.pc, req.info);
  var have = {}; wordRows_().rows.forEach(function (r) { have[r.sha] = 1; });
  return { need: (Array.isArray(req.shas) ? req.shas : []).slice(0, 500).map(wordSha_).filter(function (x) { return !have[x]; }) };
}
function wordInbox_(req) {
  var sha = wordSha_(req.sha), W = wordRows_();
  wordPcSeen_(req.pc, req.info);
  if (W.rows.some(function (r) { return r.sha === sha; })) return { stored: false, known: true };
  var b64 = String(req.b64 || ""); if (!b64 || b64.length > WORDF_MAX) throw new Error("the file is empty or too big");
  var bytes = Utilities.base64Decode(b64);
  if ((bytes[0] & 255) !== 0x50 || (bytes[1] & 255) !== 0x4B) throw new Error("not a .docx file");
  var name = cathStr_(req.name, 120).replace(/[\/\\]/g, "_") || "report.docx";
  var it = DriveApp.getFoldersByName(WORDF_FOLDER), dir = it.hasNext() ? it.next() : DriveApp.createFolder(WORDF_FOLDER);
  var f = dir.createFile(Utilities.newBlob(bytes, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", name));
  // text only: a name starting with = must not become a formula
  var t = function (v, n) { return cathStr_(v, n).replace(/^[=+\-@]/, "'$&"); };
  W.sh.appendRow([cathNow_(), t(name, 120), t(req.pc, 40), t(req.savedAt, 30), t(req.savedBy, 60), "waiting", "", "", "", f.getId(), "s:" + sha, Date.now()]);      // the last cell: when it came in, then when an app took it
  return { stored: true };
}
/* the app takes a few waiting files; one taken and not finished in 15 minutes is free again */
function wordClaim_(req) {
  var W = wordRows_(), now = Date.now(), max = Math.max(0, Math.min(10, Number(req.max) || 0)), files = [];
  W.rows.forEach(function (r) {
    if (files.length >= max || !(r.status === "waiting" || (r.status === "being read" && now - r.taken > 15 * 60000)
      || (req.direct && r.status === "needs a person" && r.note === "downloaded before version 14.14"))) return;      // 14.34: held only by the app's older rule
    W.sh.getRange(r.at, 6).setValue("being read"); W.sh.getRange(r.at, 12).setValue(now);
    files.push({ sha: r.sha, name: r.name, pc: r.pc });
  });
  return Object.assign({ files: files }, wordState_(W.rows));
}
function wordPend_() {
  return { files: wordRows_().rows.filter(function (r) { return r.status === "needs a person"; }).slice(0, 40).map(function (r) { return { sha: r.sha, name: r.name, pc: r.pc, note: r.note }; }) };
}
function wordFile_(req) {
  var sha = wordSha_(req.sha), r = wordRows_().rows.filter(function (x) { return x.sha === sha; })[0];
  if (!r) throw new Error("this file is not in the list");
  return { name: r.name, b64: Utilities.base64Encode(DriveApp.getFileById(r.fid).getBlob().getBytes()) };
}
function wordMark_(req) {
  var sha = wordSha_(req.sha), st = String(req.status || "");
  if (["waiting", "needs a person", "done", "ignored"].indexOf(st) < 0) throw new Error("bad status");
  var W = wordRows_(), r = W.rows.filter(function (x) { return x.sha === sha; })[0]; if (!r) return { marked: false };
  W.sh.getRange(r.at, 6, 1, 4).setValues([[st, cathStr_(req.caseNo, 40), cathStr_(req.note, 200), cathStr_(req.by, 60)]]);
  return { marked: true };
}

/* ---------- showing what came from Word ----------
   The value itself stays clean (11.5, not "11.5*"): the * is only the cell's
   number format. Numbers and dates that are searched for get no *, as the
   search reads what the cell shows. */
function wordMarks_(sh, at, have, marks) {
  var notes = sh.getRange(at, 1, 1, have.length).getNotes()[0];
  notes.forEach(function (n, i) { if (/^(\* Changed in Word|Changed in the app)/.test(n)) sh.getRange(at, i + 1).setNote("").setBackground(null).setNumberFormat("General"); });
  (Array.isArray(marks) ? marks : []).slice(0, 150).forEach(function (m) {
    var c = have.indexOf(String(m && m.h || "")); if (c < 0) return;
    var r = sh.getRange(at, c + 1), v = r.getValue();
    var word = m.src !== "typist";                            // no colour: as scanned
    r.setNote((word ? "* Changed in Word" : "Changed in the app") + "\n" + String(m.note || "").slice(0, 2000)).setBackground(word ? "#fff2b3" : "#d9e7fb");
    if (!word) return;
    if (/\bNo\b|^Name$|Date|JSON/i.test(m.h)) return;
    if (typeof v === "number") { var d = (String(v).split(".")[1] || "").length; r.setNumberFormat("0" + (d ? "." + new Array(d + 1).join("0") : "") + '"*"'); }
    else if (typeof v === "string" && v) r.setNumberFormat('@"*"');
  });
}
/* one line for every change ever taken from a Word file; nothing here is overwritten */
var WORD_LEDGER = "Word changes", WORD_LEDGER_HEAD = ["Written", "Type", "Case", "Name", "What", "Typed", "Word file", "Typed by", "Changed by", "Word file saved", "How it came", "File", "Note"];
function wordLedger_(rows) {
  if (!Array.isArray(rows) || !rows.length) return;
  var sh = sheet(WORD_LEDGER, WORD_LEDGER_HEAD), n = WORD_LEDGER_HEAD.length;
  var v = rows.slice(0, 200).map(function (r) { var o = []; for (var i = 0; i < n; i++) o.push(String(r && r[i] != null ? r[i] : "").slice(0, 2000)); return o; });
  var at = sh.getLastRow() + 1; if (at + v.length - 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), v.length + 200);
  sh.getRange(at, 1, v.length, n).setNumberFormat("@").setValues(v);
}
