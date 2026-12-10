/* ============================================================
   13.75 — Google's half-price batch queue for echo (the CAG/PTCA scanner's
   method, 13.48). On an automatic run the pages waiting to be read go to
   Google as ONE batch job on the reading model, at half the normal price,
   and the run ends at once (seconds of Apps Script time, not minutes). Every
   5 minutes — also outside the scan window — the script asks whether the
   job is done and files each answer exactly where a direct read would have
   put it. A page the queue could not read, a job Google fails, or one not
   back within ECHO_QUEUE_HOURS (default 6) is read directly, at full price.
   "Scan the inbox now" in the app never queues: it reads new pages at once
   (pages already queued keep waiting for their job).
   The jobs are listed in the "Echo batch jobs" tab. ECHO_HALF_PRICE = off
   turns the queue off (the app's Settings page does the same).
   ============================================================ */
var JOBS_TAB = "Echo batch jobs";
var JOBS_HEAD = ["Job", "Model", "Thinking", "Sent", "Pages", "State", "Finished", "Note", "Run"];
var ECHO_QUEUE_HOURS_DEFAULT = 6;
var ECHO_QUEUE_MAX_BYTES = 18 * 1024 * 1024;   // Google takes inline batch jobs under 20 MB
var ECHO_QUEUE_MAX_PAGES = 150;

function echoQueueOn_() { return !/^(off|no|0|false)$/i.test(String(prop_("ECHO_HALF_PRICE") || "").trim()); }
function echoQueueHours_() {
  var raw = prop_("ECHO_QUEUE_HOURS"), v = Number(raw);
  return raw != null && String(raw).trim() !== "" && isFinite(v) && v > 0 ? Math.min(40, v) : ECHO_QUEUE_HOURS_DEFAULT;
}
function echoQueueSet_(req) {
  var pp = PropertiesService.getScriptProperties();
  if (req.on) pp.deleteProperty("ECHO_HALF_PRICE"); else pp.setProperty("ECHO_HALF_PRICE", "off");
  return { queue: echoQueueInfo_() };
}
function echoJobsTab_() { return sheet(JOBS_TAB, JOBS_HEAD); }
function echoJobs_() {
  var sh = ss_().getSheetByName(JOBS_TAB), out = [];
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, JOBS_HEAD.length).getValues().forEach(function (v, i) {
    if (!cell(v[0])) return;
    out.push({ row: i + 2, name: cell(v[0]), model: cell(v[1]), think: cell(v[2]), sent: cell(v[3]), pages: jparse_(v[4], []) || [],
      state: cell(v[5]), finished: cell(v[6]), note: cell(v[7]), run: cell(v[8]) });
  });
  return out;
}
function echoJobWrite_(j) {
  var sh = echoJobsTab_();
  textRow_(sh, j.row || findRow_(sh, 1, j.name) || sh.getLastRow() + 1,
    [j.name, j.model, j.think || "", j.sent || "", JSON.stringify(j.pages || []), j.state || "", j.finished || "", cap_(j.note || "", 2000), j.run || ""]);
}
function echoQueueInfo_() {
  var open = echoJobs_().filter(function (j) { return j.state === "running"; });
  var n = 0; open.forEach(function (j) { n += j.pages.length; });
  return { on: echoQueueOn_(), hours: echoQueueHours_(), jobs: open.length, pages: n,
    oldest: open.length ? open.map(function (j) { return j.sent; }).sort()[0] : "" };
}

/* the request for one page, as a batch item (the same body a direct read sends) */
function echoBatchBody_(model, prompt, item, pdfPage) {
  if (!item.bytes) {
    try { item.bytes = item.file.getBlob().getBytes(); }
    catch (e) { return null; }
  }
  var bytes = item.bytes, mime = item.mime;
  if (pdfPage && item.isPdf) {
    if (!item.pageImgs) { try { item.pageImgs = echoPdfPages_(item.bytes); } catch (e) { item.pageImgs = []; } }
    var pi = item.pageImgs[pdfPage - 1];
    if (pi && pi.bytes && pi.bytes.length) { bytes = pi.bytes; mime = pi.mime; prompt = prompt.replace(ECHO_PDF_WRAP_RE, ""); }
  }
  var cfg = { maxOutputTokens: 16384, responseMimeType: "application/json" };
  if (!echoNoTemp_()[model]) cfg.temperature = 0;
  var tc = echoThinkConfig_(model);
  if (tc) cfg.thinkingConfig = tc;
  return { contents: [{ role: "user", parts: [{ inline_data: { mime_type: mime, data: Utilities.base64Encode(bytes) } }, { text: prompt }] }], generationConfig: cfg };
}

/* ---- Google's Batch API (the same calls as the CAG/PTCA scanner) ---- */
function echoJobSubmit_(key, model, reqs, label) {
  var resp;
  try {
    resp = UrlFetchApp.fetch(GEMINI_API + "/models/" + model + ":batchGenerateContent", {
      method: "post", contentType: "application/json", headers: { "x-goog-api-key": key }, muteHttpExceptions: true,
      payload: JSON.stringify({ batch: { display_name: String(label || "echo-scanner").slice(0, 120), input_config: { requests: { requests: reqs } } } }) });
  } catch (e) { return { ok: false, reason: "the request to Google failed: " + String(e && e.message || e) }; }
  var code = resp.getResponseCode(), text = resp.getContentText();
  if (code !== 200) {
    if (code === 400) echoThinkRefusedNote_(model, text);
    return { ok: false, reason: "Google answered " + code + ": " + mcClassify(code, text, model).note };
  }
  var j = jparse_(text, null);
  var name = j && (j.name || (j.metadata && j.metadata.name) || (j.batch && j.batch.name));
  return name ? { ok: true, name: String(name) } : { ok: false, reason: "Google's answer named no batch job" };
}
function echoFindInlined_(o, depth) {
  depth = depth || 0;
  if (!o || typeof o !== "object" || depth > 6) return null;
  if (Array.isArray(o.inlinedResponses)) return o.inlinedResponses;
  var ks = Object.keys(o);
  for (var i = 0; i < ks.length; i++) { var r = echoFindInlined_(o[ks[i]], depth + 1); if (r) return r; }
  return null;
}
function echoJobPoll_(key, name) {
  var resp;
  try { resp = UrlFetchApp.fetch(GEMINI_API + "/" + name, { method: "get", headers: { "x-goog-api-key": key }, muteHttpExceptions: true }); }
  catch (e) { return { state: "unknown", reason: "the request to Google failed: " + String(e && e.message || e) }; }
  var code = resp.getResponseCode(), text = resp.getContentText();
  if (code === 404) return { state: "failed", reason: "Google no longer has this batch job" };
  if (code !== 200) return { state: "unknown", reason: "Google answered " + code };
  var j = jparse_(text, null);
  if (!j) return { state: "unknown", reason: "Google's answer was not readable" };
  var st = String((j.metadata && j.metadata.state) || j.state || (j.batch && j.batch.state) || "");
  if (/FAILED|CANCELL?ED|EXPIRED/i.test(st) || (j.done && j.error)) return { state: "failed", reason: (st || "the job failed") + (j.error && j.error.message ? ": " + String(j.error.message).slice(0, 200) : "") };
  if (/SUCCEEDED/i.test(st) || j.done) {
    var items = echoFindInlined_(j);
    return items ? { state: "done", items: items } : { state: "failed", reason: "the finished job held no answers" };
  }
  return { state: "running", what: st };
}
function echoJobCancel_(key, name) {
  try { UrlFetchApp.fetch(GEMINI_API + "/" + name + ":cancel", { method: "post", contentType: "application/json", payload: "{}", headers: { "x-goog-api-key": key }, muteHttpExceptions: true }); } catch (e) {}
}

/* ---- A run's two parts ---- */
/* 1. jobs sent earlier: collect the finished ones */
function echoQueuePoll_(ctx) {
  var open = echoJobs_().filter(function (j) { return j.state === "running"; });
  if (!open.length) return;
  var byId = null;
  open.forEach(function (job) {
    var st = echoJobPoll_(ctx.key, job.name);
    var mins = Math.round((Date.now() - istMs_(job.sent)) / 60000);
    if (st.state === "running" || st.state === "unknown") {
      if (mins < echoQueueHours_() * 60) return;
      echoJobCancel_(ctx.key, job.name);
      st = { state: "failed", reason: "not back after " + mins + " min" };
    }
    byId = byId || (function () { var o = {}; pagesRead_().rows.forEach(function (p) { o[p.id] = p; }); return o; })();
    var got = 0, direct = [];
    var back = function (p, why) {            // this page is read directly, at full price
      p.status = "queued"; p.hint = p.hint || {}; p.hint.direct = 1; p.error = why + " — read directly"; pageSave_(p); direct.push(echoPageWord_(p));
    };
    job.pages.forEach(function (id, i) {
      var p = byId[id];
      if (!p || p.status !== "inqueue") return;
      if (st.state === "failed") { back(p, "half-price queue: " + st.reason); return; }
      var it = null;
      for (var k = 0; k < st.items.length; k++) { var md = st.items[k] && st.items[k].metadata; if (md && md.key === id) { it = st.items[k]; break; } }
      if (!it) it = st.items[i];
      if (!it) { back(p, "half-price queue: no answer came back"); return; }
      if (it.error) { echoThinkRefusedNote_(job.model, it.error.message); back(p, "half-price queue: " + String(it.error.message || it.error.code || "error").slice(0, 160)); return; }
      var resp = it.response || it;
      var r = echoGeminiResult_(resp, { name: p.srcName }, "");
      var u = resp.usageMetadata || {};
      r.uses = [{ model: job.model, think: job.think, "in": Number(u.promptTokenCount) || 0, answer: Number(u.candidatesTokenCount) || 0, thinking: Number(u.thoughtsTokenCount) || 0 }];
      echoCostNote_(ctx.runId, p, r, "half");
      if (!r.ok) { back(p, "half-price queue: " + r.reason); return; }
      var j = r.json && typeof r.json === "object" && !Array.isArray(r.json) ? r.json : {};
      var side = echoSide_(j);
      p.side = side; p.status = side === "other" ? "other" : "read"; p.reading = j; p.readBy = job.model; p.think = job.think;
      p.hint = p.hint || {}; p.hint.route = "half";
      p.error = side === "other" ? "not a page of the echo proforma" + (j.why ? " (" + String(j.why).slice(0, 160) + ")" : "") : "";
      p.readAt = now_(); p.runId = ctx.runId;
      pageSave_(p);
      got++; ctx.summary.read++;
    });
    job.state = st.state === "failed" ? "failed" : "done";
    job.finished = now_();
    job.note = st.state === "failed" ? st.reason : got + " page(s) read in " + mins + " min" + (direct.length ? "; read directly instead: " + direct.length : "");
    locked_(function () { echoJobWrite_(job); });
    echoLog_(ctx.runId, "", "half-price queue", st.state === "failed" ? "failed" : "back", job.note);
    if (direct.length) ctx.summary.why = (ctx.summary.why ? ctx.summary.why + "; " : "") + direct.length + " page(s) from the queue are read directly";
  });
}
/* 2. an automatic run: the pages waiting are sent as one job instead of being read now */
function echoQueueSend_(ctx) {
  if (ctx.opts.fromApp || ctx.opts.group || ctx.opts.caseId || ctx.opts.pollOnly || !echoQueueOn_()) return;
  var todo = pagesRead_().rows.filter(function (p) { return p.status === "queued" && !(p.hint && p.hint.direct) && !(p.hint && p.hint.caseId); });
  if (!todo.length) return;
  todo.sort(byOrder_);
  var model = (ctx.models.readChain || [ctx.models.read])[0];
  var items = {}, reqs = [], sent = [], size = 0;
  for (var i = 0; i < todo.length && reqs.length < ECHO_QUEUE_MAX_PAGES; i++) {
    if (ctx.timeLeft() < 120000) break;
    var p = todo[i], item = items[p.fileId];
    if (!item) {
      var file = null;
      try { file = DriveApp.getFileById(p.fileId); if (file.isTrashed()) file = null; } catch (e) { file = null; }
      if (!file) continue;                                     // the direct read says what is wrong with it
      var mime = String(file.getMimeType() || "").toLowerCase();
      item = items[p.fileId] = { file: file, name: p.srcName, mime: mime === "image/jpg" ? "image/jpeg" : mime, isPdf: mime === "application/pdf" };
    }
    var whole = p.how === "whole PDF";
    var body = echoBatchBody_(model, whole ? echoReadPrompt_(ctx.prompts.page, p.page) : ctx.prompts.page, item, whole ? p.page : 0);
    if (!body) continue;
    var add = body.contents[0].parts[0].inline_data.data.length + 20000;
    if (reqs.length && size + add > ECHO_QUEUE_MAX_BYTES) break;          // the rest go in the next run's job
    size += add;
    reqs.push({ request: body, metadata: { key: p.id } });
    sent.push(p);
  }
  if (!reqs.length) return;
  var sub = echoJobSubmit_(ctx.key, model, reqs, "echo-scanner " + ctx.runId);
  if (!sub.ok) { echoLog_(ctx.runId, "", "half-price queue", "not used", sub.reason + " — the pages are read directly"); return; }
  var at = now_();
  sent.forEach(function (p) { p.status = "inqueue"; p.error = ""; p.hint = p.hint || {}; p.hint.job = sub.name; p.runId = ctx.runId; });
  locked_(function () {
    sent.forEach(function (p) { pageWrite_(p); });
    echoJobWrite_({ name: sub.name, model: model, think: echoThinkUsed_(model), sent: at, pages: sent.map(function (p) { return p.id; }), state: "running", run: ctx.runId });
  });
  PropertiesService.getScriptProperties().setProperty("ECHO_PENDING", "1");
  ctx.summary.queued = sent.length;
  echoLog_(ctx.runId, "", "half-price queue", "sent", sent.length + " page(s) sent to Google's batch queue on " + model + " (half price) — usually back within minutes to a few hours; read directly if not back in " + echoQueueHours_() + " h");
}
