/* ============================================================
   The daily check of Google's Gemini models (v8)
   Runs every morning between 5:00 and 5:30 India time on a trigger that
   setupEchoScanner installs (setupDailyModelCheck does the same on its
   own). It needs the script property GEMINI_KEY. What it finds is kept in
   the script property GEMINI_MODELS (JSON): the scanner reads each page
   with the best model on that list and falls back down it when one is at
   its limit.
   ============================================================ */
var GEMINI_API = "https://generativelanguage.googleapis.com/v1beta";
var MODELS_PROP = "ECHO_GEMINI_MODELS";
var MODEL_OFF_PROP = "ECHO_MODEL_CHECK_OFF";     // set by removeDailyModelCheck
var MODEL_CHECK_FN = "echoCheckGeminiModels";
var MODEL_HOUR = 5, MODEL_TZ = "Asia/Kolkata";

/* Run this ONCE from the editor (choose it in the function box, press Run).
   It schedules the daily check, runs the first one now and writes what it
   found to the Execution log. */
function setupDailyModelCheck() {
  if (!geminiKey_()) {
    throw new Error("Add the key first: Project Settings → Script properties → Add script property → " +
      "ECHO_GEMINI_KEY = a Gemini API key from Google AI Studio. Then run setupDailyModelCheck again.");
  }
  PropertiesService.getScriptProperties().deleteProperty(MODEL_OFF_PROP);
  CacheService.getScriptCache().remove("echoMcTrigOK");
  installModelTrigger_();
  var r = checkGeminiModels();
  Logger.log("The model check now runs every day between " + MODEL_HOUR + ":00 and " + MODEL_HOUR + ":30 (" + MODEL_TZ + ").");
  if (r.lastError) Logger.log("This first check failed: " + r.lastError);
  if (r.shown && r.shown.length) Logger.log("The scanner can read with: " + r.shown.map(mcLabel).join(", ") + ".");
  (r.models || []).forEach(function (m) { Logger.log("  " + m.label + " (" + MC_TIER_WORD[m.tier] + "): " + m.note); });
  return r;
}

/* Turns the daily check off until setupDailyModelCheck is run again (the
   last list stays and the scanner goes on reading with it). */
function removeDailyModelCheck() {
  PropertiesService.getScriptProperties().setProperty(MODEL_OFF_PROP, "1");
  modelTriggers_().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  CacheService.getScriptCache().remove("echoMcTrigOK");
  Logger.log("The daily model check is off. Run setupDailyModelCheck to turn it back on.");
}
function modelCheckOff_() {
  return PropertiesService.getScriptProperties().getProperty(MODEL_OFF_PROP) === "1";
}

/* What the 5 a.m. trigger runs. A check that
   fails (no key, no internet, Google refusing the key) keeps the last good
   list and records why beside it. Only one check runs at a time. */
function checkGeminiModels() {
  var cache = CacheService.getScriptCache();
  if (cache.get("echoMcRunning")) return readModels_();
  cache.put("echoMcRunning", "1", 300);
  try {
    var prev = readModels_();
    var now = new Date().toISOString();
    var key = geminiKey_(), res;
    if (!key) res = { ok: false, error: "There is no ECHO_GEMINI_KEY (nor GEMINI_KEY) in the script properties." };
    else {
      try { res = runModelCheck_(key, prev, now); }
      catch (e) { res = { ok: false, error: String((e && e.message) || e) }; }
    }
    var stored = res.ok
      ? Object.assign(res, { lastAttemptAt: now, lastError: "" })
      : Object.assign({ v: 1, source: "sheet", ok: false, checkedAt: "", models: [], shown: [] },
          prev && prev.checkedAt ? prev : {}, { lastAttemptAt: now, lastError: res.error });
    saveModels_(stored);
    return stored;
  } finally {
    cache.remove("echoMcRunning");
  }
}

function runModelCheck_(key, prev, nowIso) {
  var cands = mcCandidates(listGeminiModels_(key));
  var results = {};
  for (var round = 0; round < 8; round++) {
    var batch = mcNextBatch(cands, results);
    if (!batch.length) break;
    var answers = fetchAllSafe_(batch.map(function (c) {
      return { url: GEMINI_API + "/models/" + c.id + ":generateContent", method: "post",
        contentType: "application/json", headers: { "x-goog-api-key": key },
        payload: JSON.stringify(MC_PROBE_BODY), muteHttpExceptions: true };
    }));
    answers.forEach(function (a, i) { results[batch[i].id] = mcClassify(a.code, a.body, batch[i].id); });
  }
  return mcBuild(cands, results, prev, "sheet", nowIso);
}
/* fetchAll throws when ANY request gets no answer at all (a timeout, say),
   even with muteHttpExceptions. Then each is sent on its own, so one
   silent model only marks that model as "no answer". */
function fetchAllSafe_(reqs) {
  var read = function (a) { return { code: a.getResponseCode(), body: a.getContentText() }; };
  try {
    return UrlFetchApp.fetchAll(reqs).map(read);
  } catch (e) {
    return reqs.map(function (r) {
      try { return read(UrlFetchApp.fetch(r.url, r)); }
      catch (e2) { return { code: 0, body: String((e2 && e2.message) || e2) }; }
    });
  }
}

function listGeminiModels_(key) {
  var all = [], token = "";
  for (var page = 0; page < 10; page++) {
    var r = UrlFetchApp.fetch(GEMINI_API + "/models?pageSize=1000" + (token ? "&pageToken=" + encodeURIComponent(token) : ""),
      { headers: { "x-goog-api-key": key }, muteHttpExceptions: true });
    var code = r.getResponseCode(), text = r.getContentText();
    if (code !== 200) {
      var c = mcClassify(code, text, "");
      throw new Error(c.status === "badkey" ? "Google refused the API key in ECHO_GEMINI_KEY."
        : "Google's model list could not be read (" + code + "): " + c.note);
    }
    var j = JSON.parse(text);
    all = all.concat(j.models || []);
    token = j.nextPageToken || "";
    if (!token) break;
  }
  return all;
}

/* echo reads with its own key (ECHO_GEMINI_KEY, its own Google Cloud project and bill);
   until one is set it borrows the CAG/PTCA scanner's GEMINI_KEY, and the app says so */
function geminiKey_() {
  var pp = PropertiesService.getScriptProperties();
  return String(pp.getProperty("ECHO_GEMINI_KEY") || pp.getProperty("GEMINI_KEY") || "").trim();
}
function echoKeyShared_() { return !String(PropertiesService.getScriptProperties().getProperty("ECHO_GEMINI_KEY") || "").trim(); }
function readModels_() {
  try {
    var s = PropertiesService.getScriptProperties().getProperty(MODELS_PROP);
    return s ? JSON.parse(s) : null;
  } catch (e) { return null; }
}
/* A script property holds 9 kB; the list is normally under 3 kB, but long
   notes from Google are shortened if it ever comes close. */
function saveModels_(o) {
  var s = JSON.stringify(o);
  if (s.length > 8500) {
    (o.models || []).forEach(function (m) { m.note = String(m.note || "").slice(0, 60); });
    s = JSON.stringify(o);
  }
  PropertiesService.getScriptProperties().setProperty(MODELS_PROP, s);
}

function modelTriggers_() {
  return ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === MODEL_CHECK_FN; });
}
/* One daily trigger at 5 a.m. India time. nearMinute(15) asks Google for
   5:15 give or take 15 minutes, so it never runs before 5:00. */
function installModelTrigger_() {
  var have = modelTriggers_();
  for (var i = 1; i < have.length; i++) ScriptApp.deleteTrigger(have[i]);   // one is enough
  if (have.length) return false;
  var ways = [
    function () { return ScriptApp.newTrigger(MODEL_CHECK_FN).timeBased().atHour(MODEL_HOUR).nearMinute(15).everyDays(1).inTimezone(MODEL_TZ).create(); },
    function () { return ScriptApp.newTrigger(MODEL_CHECK_FN).timeBased().atHour(MODEL_HOUR).everyDays(1).inTimezone(MODEL_TZ).create(); }
  ];
  var err = null;
  for (var k = 0; k < ways.length; k++) {
    try { ways[k](); return true; } catch (e) { err = e; }
  }
  throw err;
}

/* The "models" / "modelsCheck" reply. When GEMINI_KEY is set the daily
   trigger is (re)installed if it has gone missing — looked at once every six
   hours, not on every request — unless removeDailyModelCheck turned the
   check off. */
function modelsInfo_(runNow) {
  var hasKey = !!geminiKey_(), off = modelCheckOff_();
  var scheduled = null, scheduleError = "";
  var cache = CacheService.getScriptCache();
  try {
    if (hasKey && !off && cache.get("echoMcTrigOK")) scheduled = true;
    else {
      if (hasKey && !off) installModelTrigger_();
      scheduled = modelTriggers_().length > 0;
      if (scheduled) cache.put("echoMcTrigOK", "1", 21600);
    }
  } catch (e) {
    scheduleError = String((e && e.message) || e);
  }
  var stored = runNow ? checkGeminiModels() : readModels_();
  return { models: stored, keySet: hasKey, off: off, scheduled: scheduled, scheduleError: scheduleError,
    hour: MODEL_HOUR, tz: MODEL_TZ };
}
/* For "whoami" (Settings → Test connection): is the daily check working? */
function modelsSummary_() {
  var m = readModels_();
  return { keySet: !!geminiKey_(), off: modelCheckOff_(), checkedAt: (m && m.checkedAt) || "",
    lastAttemptAt: (m && m.lastAttemptAt) || "", lastError: (m && m.lastError) || "", shown: (m && m.shown) || [] };
}

/* ============================================================
   Gemini model catalogue — which models are free today, and which to offer.
   The same block sits in the app (cagscannergemini13.html) and in the sheet
   script, so the phone and the 5 a.m. check rank and pick models in
   exactly the same way.

   Tiers come from Google's own names: Pro (and Ultra) = high, Flash = mid,
   Flash-Lite = low. Only plain text-and-vision models are considered — the
   image, speech, live, audio and tool variants cannot read a proforma.
   ============================================================ */
var MC_FAMILY = {
  "ultra":      { tier: "high", rank: 4, word: "Ultra" },
  "pro":        { tier: "high", rank: 3, word: "Pro" },
  "flash":      { tier: "mid",  rank: 2, word: "Flash" },
  "flash-lite": { tier: "low",  rank: 1, word: "Flash-Lite" }
};
var MC_TIER_ORDER = ["high", "mid", "low"];
var MC_TIER_WORD = { high: "High", mid: "Mid", low: "Low" };
var MC_STAGE_RANK = { stable: 3, preview: 2, exp: 1 };
var MC_SHOW = 5;          // model buttons offered, at most
var MC_WANT = 3;          // free models looked for in each tier
var MC_PROBE_MAX = 6;     // test requests per tier per check, at most (retired names
                          // that Google routes elsewhere use some of these)
/* The test request is as small as a request can be: it only has to show
   whether this key may use the model free of charge. */
var MC_PROBE_BODY = { contents: [{ role: "user", parts: [{ text: "Reply with the single word OK." }] }],
                      generationConfig: { maxOutputTokens: 32 } };

/* "gemini-3.6-flash" -> { tier: "mid", version: "3.6", stage: "stable", label: "Gemini 3.6 Flash", … }.
   null for anything that is not a plain reading model. */
function mcParse(id) {
  id = String(id == null ? "" : id).replace(/^models\//, "").trim();
  var m = /^gemini-(\d+)(?:\.(\d+))?-(ultra|pro|flash-lite|flash)(?:-([a-z0-9][a-z0-9-]*))?$/.exec(id);
  if (!m) return null;
  var suffix = m[4] || "", stage;
  if (!suffix || /^\d{3}$/.test(suffix)) stage = "stable";
  else if (/^preview(?:-\d{2,4}){0,3}$/.test(suffix)) stage = "preview";
  else if (/^exp(?:-\d{2,4}){0,3}$/.test(suffix)) stage = "exp";
  else return null;          // -image, -tts, -live, -native-audio, -customtools …
  var fam = MC_FAMILY[m[3]];
  var version = m[2] == null ? m[1] : m[1] + "." + m[2];
  return {
    id: id, family: m[3], tier: fam.tier, major: Number(m[1]), minor: m[2] == null ? 0 : Number(m[2]),
    version: version, stage: stage, suffix: suffix,
    label: "Gemini " + version + " " + fam.word + (stage === "preview" ? " Preview" : stage === "exp" ? " Experimental" : "")
  };
}
function mcTier(id) { var p = mcParse(id); return p ? p.tier : ""; }
function mcLabel(id) { var p = mcParse(id); return p ? p.label : String(id || ""); }

/* plain name first ("gemini-2.5-flash" before "gemini-2.5-flash-001"),
   an undated preview before a dated one */
function mcSuffixRank(p) {
  if (!p.suffix || p.suffix === "preview" || p.suffix === "exp") return 2;
  return /^\d{3}$/.test(p.suffix) ? 1 : 0;
}
/* Best first: the higher tier, then the newer version (3.10 above 3.8 —
   versions compare as numbers), then stable before preview before
   experimental. */
function mcCompare(a, b) {
  return (MC_FAMILY[b.family].rank - MC_FAMILY[a.family].rank) ||
    (b.major - a.major) || (b.minor - a.minor) ||
    (MC_STAGE_RANK[b.stage] - MC_STAGE_RANK[a.stage]) ||
    (mcSuffixRank(b) - mcSuffixRank(a)) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
function mcCompareIds(a, b) {
  var pa = mcParse(a && a.id != null ? a.id : a), pb = mcParse(b && b.id != null ? b.id : b);
  if (!pa || !pb) return pa ? -1 : pb ? 1 : 0;
  return mcCompare(pa, pb);
}

/* Google's model list -> the reading models worth testing, best first, one
   per version (a stable name wins over its preview, an undated preview over
   a dated one). Accepts Google's entries or bare ids. */
function mcCandidates(list) {
  var byKey = {}, out = [];
  (list || []).forEach(function (m) {
    if (!m) return;
    var methods = m.supportedGenerationMethods;
    if (Array.isArray(methods) && methods.indexOf("generateContent") < 0) return;
    var p = mcParse(typeof m === "string" ? m : m.name);
    if (!p) return;
    var k = p.family + "|" + p.major + "." + p.minor;
    if (!byKey[k] || mcCompare(p, byKey[k]) < 0) byKey[k] = p;
  });
  Object.keys(byKey).forEach(function (k) { out.push(byKey[k]); });
  return out.sort(mcCompare);
}

/* What one test request's answer says about the model, for THIS key.
   429 with "free_tier_requests, limit: 0" is Google's way of saying the
   model has no free tier; a 429 with a real limit only means today's free
   quota is used up — the model is still free. A retired name that Google
   now quietly routes to its successor answers 200 too, but its reply names
   the model that actually answered (modelVersion): such a name is an alias,
   not a model of its own, and is left out. */
function mcClassify(code, text, id) {
  code = Number(code) || 0;
  var body = String(text == null ? "" : text), msg = body, j = null;
  try { j = JSON.parse(body); if (j && j.error && j.error.message) msg = String(j.error.message); } catch (e) {}
  var said = msg.replace(/\s+/g, " ").trim().slice(0, 160);
  if (code >= 200 && code < 300) {
    var served = mcParse(j && j.modelVersion), asked = mcParse(id);
    if (served && asked && (served.family !== asked.family || served.major !== asked.major || served.minor !== asked.minor)) {
      return { status: "alias", note: "now answered by " + served.label, servedBy: served.id };
    }
    return { status: "free", note: "free" };
  }
  if (code === 429) {
    var lims = [], re = /free_tier[a-z_]*,\s*limit:\s*(\d+)/gi, mm;
    while ((mm = re.exec(msg))) lims.push(Number(mm[1]));
    if (!lims.length) { re = /\blimit:\s*(\d+)/gi; while ((mm = re.exec(msg))) lims.push(Number(mm[1])); }
    if (lims.length && lims.indexOf(0) >= 0) return { status: "nofree", note: "no free tier" };
    return { status: "busy", note: "free — its daily limit was used up at the time of the check" };
  }
  if (code === 404) return { status: "gone", note: "not offered any more (retired)" };
  if (code === 400 || code === 401 || code === 403) {
    if (/api[_ ]?key|API_KEY_INVALID|unregistered callers/i.test(msg)) return { status: "badkey", note: "Google refused the API key" };
    if (/location is not supported/i.test(msg)) return { status: "denied", note: "not offered in this region" };
    if (code === 403) return { status: "denied", note: said ? "no access for this key — " + said : "no access for this key" };
    return { status: "unusable", note: said ? "Google refused the test — " + said : "Google refused the test" };
  }
  return { status: "unknown", note: code ? "Google answered " + code : "no answer" };
}
function mcUsableStatus(s) { return s === "free" || s === "busy" || s === "unknown"; }

/* The next test requests to send: in each tier, the best untested models,
   until MC_WANT free ones are found or MC_PROBE_MAX have been tried. */
function mcNextBatch(cands, results) {
  var batch = [];
  MC_TIER_ORDER.forEach(function (t) {
    var inTier = cands.filter(function (c) { return c.tier === t; });
    var probed = inTier.filter(function (c) { return results[c.id]; });
    var good = probed.filter(function (c) { return mcUsableStatus(results[c.id].status); }).length;
    var n = Math.min(MC_WANT - good, MC_PROBE_MAX - probed.length);
    if (n > 0) batch = batch.concat(inTier.filter(function (c) { return !results[c.id]; }).slice(0, n));
  });
  return batch;
}

/* Up to `max` models, highest first, with every tier that has a free model
   represented: the best of each tier is taken in turn (high, mid, low), then
   the next best of each, until the buttons are full. */
function mcPick(models, max) {
  var q = { high: [], mid: [], low: [] }, picked = [];
  (models || []).filter(function (m) { return m && m.usable === true && Object.prototype.hasOwnProperty.call(q, m.tier); })
    .slice().sort(mcCompareIds).forEach(function (m) { q[m.tier].push(m); });
  while (picked.length < max && (q.high.length || q.mid.length || q.low.length)) {
    MC_TIER_ORDER.forEach(function (t) { if (picked.length < max && q[t].length) picked.push(q[t].shift()); });
  }
  return picked.sort(mcCompareIds);
}

/* One check's outcome. A model Google was too busy to answer for keeps the
   verdict of the previous check (and counts as free when there was none). */
function mcBuild(cands, results, prev, source, nowIso) {
  var prevBy = {};
  ((prev && prev.models) || []).forEach(function (m) { prevBy[m.id] = m; });
  var models = cands.map(function (c) {
    var r = results[c.id];
    var o = { id: c.id, label: c.label, tier: c.tier, stage: c.stage,
      status: r ? r.status : "unchecked", note: r ? r.note : "not tested (an older version)" };
    if (r && r.status === "unknown" && prevBy[c.id]) {
      o.usable = !!prevBy[c.id].usable;
      o.note = o.usable ? "Google did not answer; free at the last check" : "Google did not answer; not free at the last check";
    } else o.usable = !!r && mcUsableStatus(r.status);
    return o;
  });
  var shown = mcPick(models, MC_SHOW);
  var tested = models.filter(function (m) { return m.status !== "unchecked"; });
  var every = function (s) { return tested.length > 0 && tested.every(function (m) { return m.status === s; }); };
  var error = "";
  if (every("badkey")) error = "Google refused the API key.";
  else if (every("denied")) error = "Google refused this key: " + tested[0].note.replace(/^no access for this key — /, "");
  else if (!shown.length) error = tested.length ? "No model answered as free." : "Google listed no model that can read forms.";
  return { v: 1, source: source, ok: !error, error: error, checkedAt: nowIso,
    models: models, shown: shown.map(function (m) { return m.id; }) };
}
