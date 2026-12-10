
/* ============================================================
   Talking to Gemini: one page per request, the model chain, the free-tier
   limits and the scan window. (The same engine the cath scanner runs on.)
   ============================================================ */
var ECHO_PDF_WRAP_RE = /^The attached PDF has several pages\. Read ONLY page \d+ \(counting from 1\)\. Ignore every other page entirely — nothing from any other page may appear in your answer\.\n\n/;
/* one step, tried on each model of the chain in turn while Google answers
   with a temporary fault, with the usual pause between attempts */
function echoCallChain_(key, chain, prompt, item, pdfPage, pause, timeLeft) {
  var r = null, tried = 0, uses = [];
  // a model whose free limit was hit in the last hour is skipped outright
  var resting = echoResting_();
  var live = chain.filter(function (m) { return !resting[m]; });
  if (!live.length) return { ok: false, quota: true, retry: true, reason: "every free model's limit is used up for now (" + chain.join(", ") + ") — the scanner carries on in a later run" };
  if (ECHO_GUARD_) {
    var cl = echoCappedLeft_(), caps0 = {};
    cl.models.forEach(function (x) { caps0[x.model] = 1; });
    if (cl.left <= ECHO_GUARD_.reserve) {
      var kept = live.filter(function (m) { return caps0[m]; });
      live = live.filter(function (m) { return !caps0[m]; });
      if (!live.length) return { ok: false, quota: true, retry: true, reserve: true,
        reason: "the last " + ECHO_GUARD_.reserve + " requests of the day on " + kept.join(", ") + " are kept for scans started from the app (" + cl.left + " left) \u2014 the automatic scan uses them before Google's daily reset, or carries on after it" };
    }
  }
  for (var i = 0; i < live.length; i++) {
    // a slow Google answer can take a minute: no further model is tried
    // when the run is short of time — the page waits for the next run
    if (tried && timeLeft && timeLeft() < 90000) { r.reason = r.reason + " (no time left this run to try another model)"; return r; }
    if (tried) pause();
    r = echoGemini_(key, live[i], prompt, item, pdfPage);
    if (r.usage) uses.push(r.usage);
    r.uses = uses;
    tried++;
    if (r.ok) { r.model = live[i]; if (live[i] !== chain[0]) r.via = live[i]; return r; }
    if (r.quota && r.nofree) return r;             // the model name is wrong for a free key: a setting, not a fault
    if (r.quota) { r.retry = true; continue; }     // limit hit: the next model carries on
    if (!r.retry && !r.tryOther) return r;         // not a temporary fault: another model won't help
  }
  if (r && r.quota) r.reason = "the free limit is used up on every model tried this hour — the scanner carries on in a later run";
  return r;
}
function echoGemini_(key, model, prompt, item, pdfPage) {
  // the file's bytes, read from Drive once per run
  if (!item.bytes) {
    try { item.bytes = item.file.getBlob().getBytes(); }
    catch (e) { return { ok: false, reason: "could not read " + item.name + " from Drive: " + String(e && e.message || e), retry: true }; }
  }
  var bytes = item.bytes, mime = item.mime, asImage = "";
  if (pdfPage && item.isPdf) {
    // a PDF that is read whole: if a page of it can be cut out after all, that page goes alone
    if (!item.pageImgs) { try { item.pageImgs = echoPdfPages_(item.bytes); } catch (e) { item.pageImgs = []; } }
    var pi = item.pageImgs[pdfPage - 1];
    if (pi && pi.bytes && pi.bytes.length) { bytes = pi.bytes; mime = pi.mime; asImage = pi.how; prompt = prompt.replace(ECHO_PDF_WRAP_RE, ""); }
  }
  var noTemp = echoNoTemp_();
  var send = function (withTemp) {
    var cfg = { maxOutputTokens: 16384, responseMimeType: "application/json" };
    if (withTemp) cfg.temperature = 0;
    var tc = echoThinkConfig_(model);
    if (tc) cfg.thinkingConfig = tc;
    var body = {
      contents: [{ role: "user", parts: [
        { inline_data: { mime_type: mime, data: Utilities.base64Encode(bytes) } },
        { text: prompt }
      ] }],
      generationConfig: cfg
    };
    echoCount_(model);
    return UrlFetchApp.fetch(GEMINI_API + "/models/" + model + ":generateContent", {
      method: "post", contentType: "application/json", headers: { "x-goog-api-key": key },
      payload: JSON.stringify(body), muteHttpExceptions: true });
  };
  var resp;
  try {
    resp = send(!noTemp[model]);
    // a model that no longer takes the temperature setting says so with a 400: remembered, and sent again without it
    if (resp.getResponseCode() === 400 && !noTemp[model] && /temperature|top_?p\b|top_?k\b|sampling param/i.test(resp.getContentText()) &&
        !/api[_ ]?key|API_KEY_INVALID/i.test(resp.getContentText())) {
      noTemp[model] = new Date().toISOString();
      try { PropertiesService.getScriptProperties().setProperty("ECHO_NOTEMP", JSON.stringify(noTemp)); } catch (e0) {}
      resp = send(false);
    }
    // a model that does not take the thinking setting: remembered, and sent again without it
    if (resp.getResponseCode() === 400 && echoThinkConfig_(model) && echoThinkRefusedNote_(model, resp.getContentText())) resp = send(!noTemp[model]);
  } catch (e) {
    var msg = String(e && e.message || e);
    return { ok: false, reason: /timed? ?out|Timeout/i.test(msg) ? ECHO_FETCH_TIMEOUT_NOTE : "the request to Google failed: " + msg, retry: true };
  }
  var code = resp.getResponseCode(), text = resp.getContentText();
  if (code !== 200) {
    var cls = mcClassify(code, text, model);
    // either kind of 429 ends this run: a used-up limit resets later, a
    // model with no free tier needs a different model name — neither is
    // helped by trying the next page
    var nofree = code === 429 && cls.status === "nofree";
    var quota = code === 429;
    // which limit: Google names it (…PerMinute… / …PerDay…) and often says how long to wait
    var kind = code === 429 ? echo429Kind_(text) : null;
    if (quota) echoCount_("", model + (nofree ? " (no free tier)" : " (" + (kind ? kind.word : "limit") + " reached)"), nofree ? "" : model, kind ? kind.restMs : 0);
    if (quota && !nofree && kind && kind.word === "daily limit") echoLearnCap_(model);
    var reason = code === 429
      ? (nofree ? "the model " + model + " has no free tier for this key — set ECHO_MODEL_READ to a free one"
                : "Google's " + (kind ? kind.word : "limit") + " for " + model + " is used up (429) — other models are tried; this one rests for " + (kind ? kind.restWord : "an hour"))
      : code === 404 ? "the model " + model + " is not offered any more — set ECHO_MODEL_READ to a current one (or clear it)"
      : code === 400 && /too large|exceeds|size/i.test(text) ? item.name + " is too large for the model — re-upload it smaller"
      : code >= 500 ? "Google answered " + code + " (a temporary fault on their side)"
      : "Google answered " + code + ": " + cls.note;
    return { ok: false, reason: reason, retry: code >= 500 || code === 0, quota: quota, nofree: nofree };
  }
  var j;
  try { j = JSON.parse(text); } catch (e) { return { ok: false, reason: "Google's reply was not readable", retry: true }; }
  // what this request used: billed even when the answer is no good, so it rides on every result from here on
  var used = echoTokenUse_(model, j && j.usageMetadata);
  var res = echoGeminiResult_(j, item, asImage);
  res.usage = used; res.think = used.think;
  return res;
}
function echoGeminiResult_(j, item, asImage) {
  var cand = j && j.candidates && j.candidates[0];
  var fin = cand && cand.finishReason;
  if (!cand) {
    var block = j && j.promptFeedback && j.promptFeedback.blockReason;
    return { ok: false, reason: block ? "Google declined to read this page (" + block + ")" : "the model returned nothing for this page", retry: !block };
  }
  var out = ((cand.content && cand.content.parts) || []).filter(function (p) { return !p.thought; }).map(function (p) { return p.text || ""; }).join("");
  if (fin === "MAX_TOKENS") return { ok: false, reason: "the model's answer was cut off (too long) — the page may be very busy; try a clearer photo of it", retry: false, tryOther: true };
  if (fin === "SAFETY" || fin === "RECITATION") return { ok: false, reason: "the model stopped (" + fin + ")", retry: false };
  var parsed = echoParseJson_(out);
  if (parsed === undefined) return { ok: false, reason: "the model's answer was not valid JSON (it wrote text instead of the form's fields)", retry: true };
  return { ok: true, json: parsed, asImage: asImage };
}
function echoNoTemp_() { return jparse_(prop_("ECHO_NOTEMP"), {}) || {}; }
function echoParseJson_(s) {
  s = String(s == null ? "" : s).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(s); } catch (e) {}
  var a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e2) {} }
  return undefined;
}

/* ---- what the app asks ---- */
/* The scanner's own Gemini requests today, per model — Google does not say
   how much free quota is left, so this is the count to set against the
   model's daily free limit; a 429 is the real signal that it is used up,
   and the last one is remembered here too. Days turn over at midnight
   Pacific time, when Google resets the free tier. */
function echoUsageDay_() { return Utilities.formatDate(new Date(), "America/Los_Angeles", "yyyy-MM-dd"); }
var ECHO_REST_MS = 60 * 60000;   // a model that answered a daily-limit 429 is left alone this long
var ECHO_REST_MIN_MS = 70000;    // … a per-minute one, this long
/* what a 429 says: "…PerMinute…" is a rate limit (requests or tokens per
   minute), "…PerDay…"
   the daily allowance; retryDelay, when given, is honoured */
function echo429Kind_(text) {
  var t = String(text || "");
  var perMin = /PerMinute|per minute|RPM|TPM|TokensPerMinute/i.test(t);
  var perDay = /PerDay|per day|RPD|daily/i.test(t);
  var delay = 0; var dm = /retryDelay"?\s*:\s*"?(\d+(?:\.\d+)?)s/i.exec(t) || /retry in (\d+(?:\.\d+)?)\s*s/i.exec(t);
  if (dm) delay = Math.ceil(Number(dm[1]) * 1000);
  var tokens = /token/i.test(t) && !/requests/i.test(t);
  if (perMin && !perDay) return { word: tokens ? "per-minute token limit" : "per-minute limit", restMs: Math.max(ECHO_REST_MIN_MS, delay + 5000), restWord: "a minute or two" };
  if (perDay) { var r = echoPacificReset_(); return { word: "daily limit", restMs: r.ms, restWord: "Google's daily reset at " + r.local + " (midnight Pacific time)" }; }
  return { word: "limit", restMs: delay ? Math.max(ECHO_REST_MIN_MS, delay + 5000) : ECHO_REST_MS, restWord: delay ? "a minute or two" : "an hour" };
}
/* Google's free-tier daily counters reset at midnight Pacific time: how long
   until the next one, and that moment on the sheet's own clock */
function echoPacificReset_(now) {
  now = now || new Date();
  var hms = Utilities.formatDate(now, "America/Los_Angeles", "HH:mm:ss").split(":");
  var secIn = Number(hms[0]) * 3600 + Number(hms[1]) * 60 + Number(hms[2]);
  var ms = (86400 - secIn) * 1000 + 2 * 60000;          // two minutes' grace
  var at = new Date(now.getTime() + ms);
  return { ms: ms, local: Utilities.formatDate(at, ECHO_TZ, "HH:mm"), at: at };
}
function echoUsage_() {
  var u = null;
  try { u = JSON.parse(PropertiesService.getScriptProperties().getProperty("ECHO_USAGE") || "null"); } catch (e) {}
  if (!u || u.day !== echoUsageDay_()) u = { day: echoUsageDay_(), counts: {}, last429: "", rest: {} };
  if (!u.rest) u.rest = {};
  return u;
}
function echoCount_(model, hit429, restModel, restMs) {
  try {
    var u = echoUsage_();
    if (model) u.counts[model] = (u.counts[model] || 0) + 1;
    if (hit429) u.last429 = hit429 + " at " + Utilities.formatDate(new Date(), ECHO_TZ, "HH:mm");
    if (restModel) u.rest[restModel] = Date.now() + (restMs || ECHO_REST_MS) - ECHO_REST_MS;   // "until" stored as start + rest − hour
    PropertiesService.getScriptProperties().setProperty("ECHO_USAGE", JSON.stringify(u));
  } catch (e) {}
}
function echoLearnCap_(model) {
  try {
    var props = PropertiesService.getScriptProperties();
    var caps = {}; try { caps = JSON.parse(props.getProperty("ECHO_CAPS") || "{}") || {}; } catch (e) {}
    var n = (echoUsage_().counts[model] || 0) - 1;     // the 429 itself was counted
    if (n > 0) { caps[model] = n; props.setProperty("ECHO_CAPS", JSON.stringify(caps)); }
  } catch (e) {}
}
/* models resting after a 429 (limit hit within the last hour) */
function echoResting_() {
  var u = echoUsage_(), out = {};
  Object.keys(u.rest || {}).forEach(function (m) { if (Date.now() - Number(u.rest[m]) < ECHO_REST_MS) out[m] = Number(u.rest[m]); });
  return out;
}

/* ---- when the automatic (5-minute) runs may read ----
   Echo reports are wanted the same day, so by default the automatic runs
   read at any hour (ECHO_WINDOW = always) and keep nothing back.
   A window can be set (ECHO_WINDOW, e.g. 08:00-20:00): outside it the
   automatic runs do nothing. ECHO_RESERVE requests of the day can be kept
   back for scans started from the app ("Scan the inbox now", an upload from
   the app): inside the window the automatic runs then stop short of the
   models' known daily limits by that many, and spend what is left in the
   last ECHO_SPEND_MIN minutes before Google's daily reset (midnight
   Pacific: 13:30 IST in winter, 12:30 in summer), since it is lost then.
   A model's daily limit is learned the first time it answers a daily 429
   (the number of requests it took that day), kept in ECHO_CAPS; models whose
   limit has never been hit are not counted towards the reserve. */
var ECHO_WINDOW_DEFAULT = "always", ECHO_RESERVE_DEFAULT = 0, ECHO_SPEND_DEFAULT = 90;
var ECHO_GUARD_ = null;   // set by echoTick for an automatic night run: { reserve: n }
function echoHm_(m) { m = ((m % 1440) + 1440) % 1440; return ("0" + Math.floor(m / 60)).slice(-2) + ":" + ("0" + (m % 60)).slice(-2); }
function echoParseHm_(t) { var m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(String(t || "")); if (!m) return null; var h = Number(m[1]), mi = Number(m[2]); return h < 24 && mi < 60 ? h * 60 + mi : null; }
/* 13.76: echo keeps the CAG/PTCA scanner's hours (its BATCH_WINDOW, default 20:00-04:00)
   unless ECHO_WINDOW gives echo hours of its own */
var CATH_WINDOW_DEFAULT = "20:00-04:00";
function echoFollowsCath_() { return PropertiesService.getScriptProperties().getProperty("ECHO_WINDOW") == null; }
function echoWindow_() {
  var pp = PropertiesService.getScriptProperties();
  var raw = pp.getProperty("ECHO_WINDOW");
  if (raw == null) raw = pp.getProperty("BATCH_WINDOW");
  if (raw == null) raw = CATH_WINDOW_DEFAULT;
  raw = String(raw).trim();
  if (!raw || /^(always|all ?day|off|none)$/i.test(raw)) return null;
  var p = raw.split(/\s*(?:-|\u2013|to)\s*/);
  var a = echoParseHm_(p[0]), b = echoParseHm_(p[1]);
  if (a == null || b == null || a === b) return null;
  return { from: a, to: b, text: echoHm_(a) + "\u2013" + echoHm_(b) };
}
function echoReserveN_() {
  return echoReserveOf_(PropertiesService.getScriptProperties().getProperty("ECHO_RESERVE"));
}
function echoReserveOf_(raw) { var v = Number(raw); return raw != null && String(raw).trim() !== "" && isFinite(v) && v >= 0 ? Math.round(v) : ECHO_RESERVE_DEFAULT; }
function echoSpendMin_() { var raw = PropertiesService.getScriptProperties().getProperty("ECHO_SPEND_MIN"); var v = Number(raw); return raw != null && String(raw).trim() !== "" && isFinite(v) && v >= 0 ? Math.min(600, Math.round(v)) : ECHO_SPEND_DEFAULT; }
function echoInRange_(m, a, b) { return a < b ? (m >= a && m < b) : (m >= a || m < b); }
/* what an automatic run may do now: mode "always" (no window set), "night"
   (inside the window, reserve kept), "spend" (before the reset, reserve may
   be used) or "closed"; plus the times for the app's status line */
function echoPlan_(now) {
  now = now || new Date();
  var hm = Utilities.formatDate(now, ECHO_TZ, "HH:mm").split(":");
  var m = Number(hm[0]) * 60 + Number(hm[1]);
  var w = echoWindow_(), reserve = echoReserveN_(), spend = echoSpendMin_();
  var r = echoPacificReset_(now);
  var resetMin = m + Math.round((r.ms - 2 * 60000) / 60000);         // the reset, on today's clock (may pass midnight)
  var spendFrom = resetMin - spend;
  var inSpend = spend > 0 && reserve > 0 && (r.ms - 2 * 60000) <= spend * 60000;
  var plan = { window: w ? w.text : "", followsCath: echoFollowsCath_(), reserve: reserve, spendMin: spend, resetAt: echoHm_(resetMin), spendFrom: echoHm_(spendFrom), tz: ECHO_TZ };
  if (!w) { plan.mode = "always"; plan.guard = false; return plan; }
  if (echoInRange_(m, w.from, w.to)) { plan.mode = "night"; plan.guard = reserve > 0; plan.until = echoHm_(w.to); return plan; }
  if (inSpend) { plan.mode = "spend"; plan.guard = false; plan.until = echoHm_(resetMin); return plan; }
  plan.mode = "closed"; plan.guard = false;
  // the next time an automatic run reads: the spend slot if it comes first today, else the window
  var toWin = (w.from - m + 1440) % 1440, toSpend = spend > 0 && reserve > 0 ? (spendFrom - m + 1440) % 1440 : 1e9;
  plan.next = toSpend < toWin ? echoHm_(spendFrom) : echoHm_(w.from);
  return plan;
}
function echoScheduleSet_(req) {
  var p = PropertiesService.getScriptProperties();
  if (req.window != null) {
    var w = String(req.window).trim();
    if (/^(cath|same|angio)$/i.test(w)) p.deleteProperty("ECHO_WINDOW");          // back to the CAG/PTCA scanner's hours
    else if (/^(always|all ?day|)$/i.test(w)) p.setProperty("ECHO_WINDOW", "always");
    else {
      var parts = w.split(/\s*[-\u2013]\s*/), a = echoParseHm_(parts[0]), b = echoParseHm_(parts[1]);
      if (a == null || b == null || a === b) throw new Error("the scan window must be two times like 20:00-04:00");
      p.setProperty("ECHO_WINDOW", echoHm_(a) + "-" + echoHm_(b));
    }
  }
  if (req.reserve != null) { var n = Number(req.reserve); if (!isFinite(n) || n < 0 || n > 500) throw new Error("the reserve must be 0 to 500 requests"); p.setProperty("ECHO_RESERVE", String(Math.round(n))); }
  if (req.spendMin != null) { var sm = Number(req.spendMin); if (!isFinite(sm) || sm < 0 || sm > 600) throw new Error("the spend time must be 0 to 600 minutes"); p.setProperty("ECHO_SPEND_MIN", String(Math.round(sm))); }
  return { schedule: echoPlan_(), reserveLeft: echoCappedLeft_() };
}
/* the daily limit learned for each model (requests answered before its daily 429) */
function echoCaps_() {
  var caps = {};
  try { caps = JSON.parse(PropertiesService.getScriptProperties().getProperty("ECHO_CAPS") || "{}") || {}; } catch (e) {}
  // a model resting for the daily limit today, from before limits were kept, teaches its limit too
  try {
    var u = echoUsage_(), rest = echoResting_();
    Object.keys(rest).forEach(function (mm) {
      if (caps[mm]) return;
      var left = rest[mm] + ECHO_REST_MS - Date.now();
      if (left > 2 * 3600000 && (u.counts[mm] || 0) > 1) caps[mm] = (u.counts[mm] || 0) - 1;
    });
  } catch (e) {}
  return caps;
}
/* requests left today on the models whose daily limit is known */
function echoCappedLeft_() {
  var caps = echoCaps_(), u = echoUsage_(), rest = echoResting_(), left = 0, models = [];
  Object.keys(caps).forEach(function (mm) {
    var restDaily = rest[mm] != null && (rest[mm] + ECHO_REST_MS - Date.now()) > 2 * 3600000;
    var l = restDaily ? 0 : Math.max(0, Number(caps[mm]) - (u.counts[mm] || 0));
    left += l; models.push({ model: mm, label: mcLabel(mm), cap: Number(caps[mm]), left: l });
  });
  return { left: left, models: models };
}
