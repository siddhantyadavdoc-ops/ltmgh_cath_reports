/* ============================================================
   Echo's own books, kept apart from the CAG/PTCA scanner's:
     THINKING   – ECHO_THINKING: "minimal", "low" (default), "medium", "high"
                  or "auto" (send nothing). Set from the app's Echo costs page.
     COSTS      – "Echo costs" tab: one row per request Google answered, with
                  its tokens (in, answer, thinking). Prices in ECHO_COST_PRICES.
     ACCURACY   – "Echo accuracy" tab: per saved scanned report, what the
                  resident changed from the scan (wrong / missed), with the
                  model and thinking level that read it.
     TRAINING   – "Echo training data" folder (in "Echo scans"): per saved
                  scanned report its page images and labels.json (the checked
                  values beside what was scanned); the "Echo training" tab
                  lists them and keeps the labels for a one-file export.
                  ECHO_TRAIN_OFF=1 stops it.
   ============================================================ */
var ECHO_THINK_LEVELS = ["minimal", "low", "medium", "high", "auto"], ECHO_THINK_DEFAULT = "low";
var COSTS_TAB = "Echo costs", ACC_TAB = "Echo accuracy", TRAIN_TAB = "Echo training";
var COSTS_HEAD = ["Time", "Run", "Page id", "Upload", "Model", "Thinking", "Tokens in", "Answer", "Thinking tokens", "Result", "Route"];
var ACC_HEAD = ["Saved", "Echo No", "Case id", "Models", "Thinking", "Fields", "Wrong", "Missed", "Changed %", "Changes", "Saved by", "App", "Saves", "Route"];
var TRAIN_HEAD = ["Echo No", "Saved", "Case id", "Folder", "Pages", "Fields", "Changed %", "Labels"];

/* ---------- thinking ---------- */
function echoThinkLevel_() {
  var v = String(prop_("ECHO_THINKING") || "").trim().toLowerCase();
  return ECHO_THINK_LEVELS.indexOf(v) >= 0 ? v : ECHO_THINK_DEFAULT;
}
function echoThinkRefused_() { return jparse_(prop_("ECHO_THINK_REFUSED"), {}) || {}; }
function echoThinkRefusedNote_(model, text) {
  if (!model || !/think/i.test(String(text || ""))) return false;
  var o = echoThinkRefused_();
  if (o[model]) return false;
  o[model] = now_();
  PropertiesService.getScriptProperties().setProperty("ECHO_THINK_REFUSED", JSON.stringify(o));
  return true;
}
/* the thinkingConfig for a model, or null (send none). Gemini 3 models take a
   level; the 2.5 models take a budget of tokens instead. */
function echoThinkConfig_(model) {
  var lv = echoThinkLevel_();
  if (lv === "auto" || echoThinkRefused_()[model]) return null;
  var m = String(model || "");
  if (/gemini-2\.5/i.test(m)) return { thinkingBudget: { minimal: /pro/i.test(m) ? 128 : 0, low: 1024, medium: 4096, high: 16384 }[lv] };
  if (/pro/i.test(m)) lv = lv === "minimal" ? "low" : lv === "medium" ? "high" : lv;    // the Pro models take only low and high
  return { thinkingLevel: lv };
}
function echoThinkUsed_(model) {
  var t = echoThinkConfig_(model);
  if (!t) return echoThinkLevel_() === "auto" ? "auto" : "none";
  return t.thinkingLevel || echoThinkLevel_();
}
function echoThinkInfo_() {
  return { level: echoThinkLevel_(), levels: ECHO_THINK_LEVELS, def: ECHO_THINK_DEFAULT,
    at: prop_("ECHO_THINKING_AT") || "", by: prop_("ECHO_THINKING_BY") || "", refused: Object.keys(echoThinkRefused_()) };
}
function echoThinkSet_(req) {
  var v = String(req.level || "").trim().toLowerCase();
  if (ECHO_THINK_LEVELS.indexOf(v) < 0) throw new Error("the thinking level must be one of " + ECHO_THINK_LEVELS.join(", "));
  var pp = PropertiesService.getScriptProperties();
  pp.setProperty("ECHO_THINKING", v); pp.setProperty("ECHO_THINKING_AT", now_("yyyy-MM-dd HH:mm")); pp.setProperty("ECHO_THINKING_BY", String(req.by || "").slice(0, 60));
  return { think: echoThinkInfo_(), said: "Echo thinking set to " + v + " — from the next page read on. The CAG/PTCA scanner keeps its own setting." };
}

/* ---------- costs ---------- */
function echoTokenUse_(model, u) {
  u = u || {};
  return { model: model, think: echoThinkUsed_(model), "in": Number(u.promptTokenCount) || 0,
    answer: Number(u.candidatesTokenCount) || 0, thinking: Number(u.thoughtsTokenCount) || 0 };
}
/* route: "direct" (read at once, full price) or "half" (Google's half-price batch queue) */
function echoCostNote_(runId, p, r, route) {
  var uses = (r && r.uses) || [];
  if (!uses.length) return;
  try {
    var sh = sheet(COSTS_TAB, COSTS_HEAD), t = now_();
    var rows = uses.map(function (u, i) {
      var last = i === uses.length - 1;
      return [t, runId || "", p.id || "", echoPageWord_(p), u.model, u.think, u["in"], u.answer, u.thinking,
        last ? (r.ok ? "read" : "failed: " + String(r.reason || "").slice(0, 120)) : "tried, then the next model", route === "half" ? "half" : "direct"];
    });
    locked_(function () { sh.getRange(sh.getLastRow() + 1, 1, rows.length, COSTS_HEAD.length).setValues(rows); });
  } catch (e) { /* the books never stop a scan */ }
}
/* prices in ₹ per million tokens, per model ("*" = any other); thinking is billed as output */
function echoCostPrices_() {
  var d = jparse_(prop_("ECHO_COST_PRICES"), null);
  if (!d || typeof d !== "object") d = {};
  if (!d.models || typeof d.models !== "object") d.models = {};
  // the CAG/PTCA scanner's rates from the Google bill of 17-20 Nov 2026 (Gemini 3.8 Flash), until echo has a bill of its own
  if (!Object.keys(d.models).length) d.models["*"] = { "in": 71.4, out: 357 };
  if (!(Number(d.half) > 0)) d.half = 0.5;              // the half-price queue costs this share of the full price
  return d;
}
function echoCostPricesSet_(req) {
  var p = req.prices && typeof req.prices === "object" ? req.prices : {};
  var d = { models: {}, half: Number(p.half) > 0 && Number(p.half) <= 1 ? Number(p.half) : 0.5, note: String(p.note || "").slice(0, 200), at: now_("yyyy-MM-dd HH:mm"), by: String(req.by || "").slice(0, 60) };
  Object.keys(p.models || {}).slice(0, 40).forEach(function (m) {
    var x = p.models[m] || {}, i = Number(x["in"]), o = Number(x.out);
    if (isFinite(i) && isFinite(o) && i >= 0 && o >= 0 && (i || o)) d.models[String(m).slice(0, 60)] = { "in": i, out: o };
  });
  PropertiesService.getScriptProperties().setProperty("ECHO_COST_PRICES", JSON.stringify(d));
  return { prices: echoCostPrices_() };
}
/* the requests of the last days, and how many cases were scanned then (the app adds them up) */
function echoCostList_(req) {
  var days = Math.max(1, Math.min(400, Number(req.days) || 31));
  var from = Utilities.formatDate(new Date(Date.now() - days * 86400000), ECHO_TZ, "yyyy-MM-dd HH:mm:ss");
  var sh = ss_().getSheetByName(COSTS_TAB), rows = [];
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, COSTS_HEAD.length).getValues().forEach(function (v) {
      var t = cell(v[0]);
      if (t >= from) rows.push({ t: t, run: cell(v[1]), page: cell(v[2]), up: cell(v[3]), model: cell(v[4]), think: cell(v[5]),
        "in": Number(v[6]) || 0, answer: Number(v[7]) || 0, thinking: Number(v[8]) || 0, res: cell(v[9]), route: cell(v[10]) === "half" ? "half" : "direct" });
    });
  }
  var cases = echoCases_().filter(function (c) { return c.scannedAt && c.scannedAt >= from; }).map(function (c) { return { t: c.scannedAt, id: c.caseId }; });
  return { rows: rows, cases: cases, days: days, prices: echoCostPrices_(), think: echoThinkInfo_(), keyShared: echoKeyShared_() };
}

/* ---------- accuracy ---------- */
function echoAccLog_(no, caseId, acc, by) {
  if (!acc || typeof acc !== "object" || !no) return null;
  var sh = sheet(ACC_TAB, ACC_HEAD);
  var row = findRow_(sh, 2, no);
  var saves = row ? (Number(sh.getRange(row, 13).getValue()) || 1) + 1 : 1;
  var n = Number(acc.fields) || 0, w = Number(acc.wrong) || 0, m = Number(acc.missed) || 0;
  var rb = acc.readBy || {};
  var models = [rb.front, rb.back].filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(", ");
  var vals = [now_(), no, caseId || "", models, String(rb.think || ""), n, w, m, n ? Math.round((w + m) * 1000 / n) / 10 : 0,
    cap_(JSON.stringify(acc.changes || []), 40000), String(by || ""), String(acc.app || ""), saves, String(rb.route || "")];
  textRow_(sh, row || sh.getLastRow() + 1, vals.map(String));
  return { fields: n, wrong: w, missed: m };
}
function echoAccList_(req) {
  var days = Math.max(1, Math.min(800, Number(req.days) || 365));
  var from = Utilities.formatDate(new Date(Date.now() - days * 86400000), ECHO_TZ, "yyyy-MM-dd HH:mm:ss");
  var sh = ss_().getSheetByName(ACC_TAB), rows = [];
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, ACC_HEAD.length).getValues().forEach(function (v) {
      if (cell(v[0]) < from) return;
      rows.push({ t: cell(v[0]), echoNo: cell(v[1]), caseId: cell(v[2]), models: cell(v[3]), think: cell(v[4]),
        fields: Number(v[5]) || 0, wrong: Number(v[6]) || 0, missed: Number(v[7]) || 0, changes: jparse_(v[9], []) || [], by: cell(v[10]), route: cell(v[13]) });
    });
  }
  return { rows: rows, days: days };
}

/* ---------- training data ---------- */
function echoTrainOff_() { return prop_("ECHO_TRAIN_OFF") === "1"; }
function echoTrainInfo_() {
  var sh = ss_().getSheetByName(TRAIN_TAB);
  var f = echoFolder_("training", false);
  return { off: echoTrainOff_(), cases: sh ? Math.max(0, sh.getLastRow() - 1) : 0, folderUrl: f ? f.getUrl() : "" };
}
function echoTrainSet_(req) {
  var pp = PropertiesService.getScriptProperties();
  if (req.on) pp.deleteProperty("ECHO_TRAIN_OFF"); else pp.setProperty("ECHO_TRAIN_OFF", "1");
  return { train: echoTrainInfo_() };
}
/* After a scanned case is saved: its page images (once) and labels.json (every save) in
   "Echo training data/<year>/<echo number>". Runs outside the sheet lock: Drive copies are slow. */
function echoTrainNote_(req, saved) {
  if (echoTrainOff_()) return { skipped: "off" };
  var caseId = String(req.caseId || "");
  if (!caseId || !saved || !saved.echoNo) return { skipped: "not a scanned case" };
  var c = echoCaseRow_(caseId);
  if (!c) return { skipped: "case not found" };
  var no = saved.echoNo, year = "20" + no.slice(6, 8);
  var root = echoFolder_("training", true);
  var yf = root.getFoldersByName(year); yf = yf.hasNext() ? yf.next() : root.createFolder(year);
  var cf = yf.getFoldersByName(no); cf = cf.hasNext() ? cf.next() : yf.createFolder(no);
  var have = {}, files = cf.getFiles();
  while (files.hasNext()) { var f0 = files.next(); have[f0.getName()] = f0; }
  var pages = [];
  [["front", c.frontId], ["back", c.backId]].forEach(function (x) {
    if (!x[1]) return;
    var hash = x[1].indexOf("#"), id = hash > 0 ? x[1].slice(0, hash) : x[1], pg = hash > 0 ? Number(x[1].slice(hash + 1)) : 0;
    try {
      var src = DriveApp.getFileById(id);
      var ext = (/\.(\w+)$/.exec(src.getName()) || [, String(src.getMimeType()).indexOf("pdf") >= 0 ? "pdf" : "jpg"])[1].toLowerCase();
      var name = x[0] + (pg ? "_p" + pg : "") + "." + ext;
      if (!have[name]) src.makeCopy(name, cf);
      pages.push({ side: x[0], file: name, pdfPage: pg || null });
    } catch (e) { pages.push({ side: x[0], missing: String(e && e.message || e).slice(0, 120) }); }
  });
  var fields = {};
  (req.headers || []).forEach(function (h, i) { fields[String(h)] = req.values[i] == null ? "" : String(req.values[i]); });
  var acc = req.acc || {};
  var labels = { echoNo: no, caseId: caseId, savedAt: saved.savedAt || now_(), savedBy: String(req.by || ""), app: String(acc.app || ""),
    readBy: acc.readBy || c.readBy || {}, pages: pages, checked: fields, scanned: acc.scanned || {},
    changes: acc.changes || [], schema: "echo-labels/1" };
  var text = JSON.stringify(labels, null, 1);
  if (have["labels.json"]) have["labels.json"].setContent(text); else cf.createFile("labels.json", text, "application/json");
  var n = Number(acc.fields) || 0, pct = n ? Math.round(((Number(acc.wrong) || 0) + (Number(acc.missed) || 0)) * 1000 / n) / 10 : 0;
  locked_(function () {
    var sh = sheet(TRAIN_TAB, TRAIN_HEAD);
    var row = findRow_(sh, 1, no);
    textRow_(sh, row || sh.getLastRow() + 1, [no, now_(), caseId, cf.getUrl(), String(pages.length), String(n), String(pct), cap_(JSON.stringify(labels), 45000)]);
  });
  return { folderUrl: cf.getUrl(), pages: pages.length };
}
function echoTrainList_(req) {
  var sh = ss_().getSheetByName(TRAIN_TAB), rows = [];
  var withLabels = !!req.labels;
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, TRAIN_HEAD.length).getValues().forEach(function (v) {
      var o = { echoNo: cell(v[0]), t: cell(v[1]), caseId: cell(v[2]), folder: cell(v[3]), pages: Number(v[4]) || 0, fields: Number(v[5]) || 0, pct: Number(v[6]) || 0 };
      if (withLabels) o.labels = jparse_(v[7], null);
      rows.push(o);
    });
  }
  return { rows: rows, train: echoTrainInfo_() };
}
