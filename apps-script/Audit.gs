/* ==== 14.05 - Reliable checking and random audits ====
   "Check log": one row per save of a scanned case: who checked it, how long the
   check took, how the flagged values were settled ("looks right" or changed)
   and how the blind spot checks went (two values per case the resident types
   from the sheet without seeing the scan's reading).
   "Check audits": about one inbox case in ten (script property AUDIT_RATE,
   0-1, default 0.1) is picked at random when a resident first saves it. The
   pick is made here, so the resident cannot know which. A doctor then checks
   the case again from the scan, blind to the resident's answers; the app
   compares the two, the doctor settles each disagreement, and the result is
   written back on the same row. */
var CHKLOG_TAB = "Check log";
var CHKLOG_HEAD = ["Saved", "Accuracy id", "Case id", "Type", "Case no", "Checked by", "Check secs", "Flags", "Flags looked right", "Flags changed",
  "Spot checks", "Spot matched", "Spot corrected", "Spot scan kept", "Audit save", "App"];
var AUDIT_TAB = "Check audits";
var AUDIT_HEAD = ["Picked", "Accuracy id", "Case id", "Type", "Case no", "Resident", "Status", "Auditor", "Audited", "Fields compared",
  "Resident missed", "Resident right", "Disagreements", "Resident's saved case"];

function auditRate_() {
  var p = PropertiesService.getScriptProperties().getProperty("AUDIT_RATE");
  var v = p == null || p === "" ? 0.1 : Number(p);
  return isFinite(v) && v >= 0 && v <= 1 ? v : 0.1;
}
function auditRateSet_(req) {
  var v = Number(req.rate);
  if (!isFinite(v) || v < 0 || v > 1) throw new Error("the audit rate must be between 0 and 1 (0.1 = one case in ten)");
  PropertiesService.getScriptProperties().setProperty("AUDIT_RATE", String(v));
  return { rate: v, said: v ? "About one case in " + Math.round(1 / v) + " will be picked for an audit." : "Random audits are off." };
}

/* called by accLog_ for every save; firstSave = the case had no accuracy row yet */
function checkLog_(id, req, firstSave) {
  var c = req.check && typeof req.check === "object" ? req.check : null;
  var caseId = /^b:/.test(id) ? id.slice(2) : "";
  if (c) {
    var sh = sheet(CHKLOG_TAB, CHKLOG_HEAD);
    var num = function (x) { var n = Number(x); return isFinite(n) ? n : 0; };
    sh.appendRow([cathNow_(), id, caseId, req.type === "PTCA" ? "PTCA" : "CAG", cathStr_(req.no, 60), cathStr_(c.by || req.by, 60),
      Math.min(36000, Math.round(num(c.secs))), num(c.flags), num(c.ok), num(c.changed), num(c.spot), num(c.spotOk), num(c.spotFix), num(c.spotScan),
      req.audit ? "audit" : "", cathStr_(req.app, 20)]);
  }
  // the random pick: an inbox case, saved for the first time, not by an audit
  if (!req.audit && caseId && firstSave && req.train && req.train.final && Math.random() < auditRate_()) {
    var json = "";
    try { json = JSON.stringify(req.train.final); } catch (e) { json = ""; }
    if (json && json.length < 49000) {
      sheet(AUDIT_TAB, AUDIT_HEAD).appendRow([cathNow_(), id, caseId, req.type === "PTCA" ? "PTCA" : "CAG", cathStr_(req.no, 60),
        cathStr_((c && c.by) || req.by, 60), "waiting", "", "", "", "", "", "", json]);
      return { picked: true };
    }
  }
  return { picked: false };
}

function auditRows_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(AUDIT_TAB), out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  var tz = Session.getScriptTimeZone();
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, AUDIT_HEAD.length).getValues();
  v.forEach(function (r, i) {
    var t = function (x) { return x instanceof Date ? Utilities.formatDate(x, tz, "yyyy-MM-dd HH:mm") : String(x || ""); };
    out.push({ row: i + 2, picked: t(r[0]), id: String(r[1]), caseId: String(r[2]), type: String(r[3]), no: String(r[4]), resident: String(r[5]),
      status: String(r[6]), auditor: String(r[7]), audited: t(r[8]), fields: Number(r[9]) || 0, missed: Number(r[10]) || 0, residentRight: Number(r[11]) || 0,
      diffs: String(r[12] || ""), json: String(r[13] || "") });
  });
  return out;
}

/* the audits waiting and done, and each person's checking record */
function auditList_(req) {
  var rows = auditRows_();
  var days = Math.max(7, Math.min(400, Number(req.days) || 95));
  var from = Utilities.formatDate(new Date(Date.now() - days * 86400000), Session.getScriptTimeZone(), "yyyy-MM-dd");
  var people = {};
  var P = function (n) { n = String(n || "").trim() || "(no name)"; return people[n] = people[n] || { name: n, saves: 0, secs: [], flags: 0, flagsOk: 0, spot: 0, spotOk: 0, audited: 0, fields: 0, missed: 0, auditorSlips: 0, audits: 0 }; };
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CHKLOG_TAB);
  if (sh && sh.getLastRow() > 1) {
    var tz = Session.getScriptTimeZone();
    sh.getRange(2, 1, sh.getLastRow() - 1, CHKLOG_HEAD.length).getValues().forEach(function (r) {
      var t = r[0] instanceof Date ? Utilities.formatDate(r[0], tz, "yyyy-MM-dd") : String(r[0]).slice(0, 10);
      if (t < from || r[14] === "audit") return;
      var p = P(r[5]);
      p.saves++; if (Number(r[6]) > 0) p.secs.push(Number(r[6]));
      p.flags += Number(r[7]) || 0; p.flagsOk += Number(r[8]) || 0; p.spot += Number(r[10]) || 0; p.spotOk += Number(r[11]) || 0;
    });
  }
  rows.forEach(function (a) {
    if (a.status !== "done" || a.audited.slice(0, 10) < from) return;
    var p = P(a.resident); p.audited++; p.fields += a.fields; p.missed += a.missed; p.auditorSlips += a.residentRight;
    if (a.auditor) P(a.auditor).audits++;
  });
  var list = Object.keys(people).map(function (k) {
    var p = people[k], s = p.secs.sort(function (x, y) { return x - y; });
    p.medSecs = s.length ? s[Math.floor(s.length / 2)] : 0; delete p.secs;
    return p;
  }).sort(function (a, b) { return b.saves - a.saves; });
  return {
    rate: auditRate_(),
    waiting: rows.filter(function (a) { return a.status === "waiting"; }).map(function (a) { return { id: a.id, caseId: a.caseId, type: a.type, no: a.no, resident: a.resident, picked: a.picked }; }),
    done: rows.filter(function (a) { return a.status === "done"; }).slice(-30).reverse().map(function (a) { return { id: a.id, caseId: a.caseId, type: a.type, no: a.no, resident: a.resident, auditor: a.auditor, audited: a.audited, fields: a.fields, missed: a.missed, residentRight: a.residentRight, diffs: a.diffs.slice(0, 3000) }; }),
    people: list
  };
}

/* the resident's saved case, for the app to compare once the auditor has checked it */
function auditGet_(req) {
  var a = auditRows_().filter(function (x) { return x.id === String(req.id || ""); })[0];
  if (!a) return { found: false };
  return { found: true, id: a.id, caseId: a.caseId, type: a.type, no: a.no, resident: a.resident, status: a.status, json: a.json };
}

function auditSave_(req) {
  var a = auditRows_().filter(function (x) { return x.id === String(req.id || ""); })[0];
  if (!a) throw new Error("this audit is no longer on the Check audits tab");
  var sh = sheet(AUDIT_TAB, AUDIT_HEAD);
  var diffs = (Array.isArray(req.diffs) ? req.diffs : []).map(function (d) {
    return (d.who === "resident" ? "resident right " : "resident missed ") + cathStr_(d.path, 120) + ": resident " + cathStr_(d.resident, 80) + " | audit " + cathStr_(d.audit, 80);
  }).join("\n").slice(0, 20000);
  sh.getRange(a.row, 7, 1, 7).setValues([["done", cathStr_(req.by, 60), cathNow_(), Number(req.fields) || 0, Number(req.missed) || 0, Number(req.residentRight) || 0, diffs]]);
  return { saved: true, said: "Audit recorded: " + (Number(req.missed) || 0) + " value(s) the resident missed, " + (Number(req.residentRight) || 0) + " where the resident was right." };
}
