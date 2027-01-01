
/* ============================================================
   Screens
   ============================================================ */
function render() {
  const app = document.getElementById("app");
  if (!app) return;
  let body;
  if (S.step === "review" && !S.cur) S.step = "home";
  if (S.step === "settings") body = viewSettings();
  else if (S.step === "reports") body = viewReports();
  else if (S.step === "review") body = viewReview();
  else if (S.step === "upload") body = viewUpload();
  else if (S.step === "log") body = viewLog();
  else if (S.step === "costs") body = viewCosts();
  else if (S.step === "accuracy") body = viewAccuracy();
  else if (S.step === "training") body = viewTraining();
  else body = viewHome();
  app.className = (S.step === "review" && S.cur && S.cur.paneOpen ? "wide " : "") + "st-" + S.step;
  const nav = function (step, label, fn) { return '<button class="' + (S.step === step ? "on" : "") + '" onclick="' + fn + '">' + label + "</button>"; };
  // a list that refreshes itself must not take the cursor out of the search box someone is typing in
  const act = document.activeElement;
  const keep = act && (act.id === "homeQ" || act.id === "regQ") ? { id: act.id, a: act.selectionStart, b: act.selectionEnd } : null;
  bkMark();
  navPaint();
  app.innerHTML = '<header>' + bkBtn("b") + '<div><h1>Echo Report Scanner</h1><p>Department of Cardiology · LTMGH, Sion</p></div>' + (document.body.classList.contains("hasnav") ? "" : '<nav>' +      // 14.25: no menu (a stent-only device, or nav.js missing): the pages are in the header
    nav("home", "Scans", "goHome()") + (S.cfg.sheetUrl ? nav("upload", "Upload", "openUpload()") + nav("reports", "Reports", "openReports()") : "") + nav("settings", "Settings", "go('settings')") + "</nav>") +
    '</header><div id="crashbox" class="warn err" style="display:none;white-space:pre-wrap"></div><div id="banners">' + bannersHtml() + "</div>" + body;
  if (keep) { const el = document.getElementById(keep.id); if (el) { el.focus(); try { el.setSelectionRange(keep.a, keep.b); } catch (e) {} } }
  if (S.step === "review") hints();
}

/* ---------------- the front screen ---------------- */
const HOME_TABS = [
  { id: "check", label: "To check" }, { id: "wait", label: "Being read" }, { id: "trouble", label: "Problems" }, { id: "saved", label: "Saved" },
];
function homeLists() {
  const h = S.home, q = String(h.q || "").trim().toLowerCase();
  const hit = function (c) { return !q || [c.echoNo, c.name, c.date, c.frontSrc, c.backSrc].join(" ").toLowerCase().indexOf(q) >= 0; };
  const cases = (h.cases || []).filter(hit);
  const pages = (h.pages || []).filter(function (p) { return !q || String(p.name).toLowerCase().indexOf(q) >= 0; });
  return {
    check: cases.filter(function (c) { return c.status === "scanned"; }),
    waitCases: cases.filter(function (c) { return c.status === "rereading"; }),
    waitPages: pages.filter(function (p) { return p.status === "queued" || p.status === "held" || p.status === "read" || p.status === "inqueue"; }),
    trouble: pages.filter(function (p) { return p.status === "failed" || p.status === "other"; }),
    saved: cases.filter(function (c) { return c.status === "saved"; }),
  };
}
function scannerCardHtml() {
  const h = S.home, st = h.status;
  if (!st) return h.busy ? '<p class="hint">Loading…</p>' : "";
  const bits = [];
  bits.push(st.scheduled ? "checks the inbox every " + st.everyMin + " min" : st.off ? "turned off (run setupEchoScanner in the sheet’s script)" : "not set up yet — run setupEchoScanner once in the sheet’s Apps Script");
  if (!st.keySet) bits.push("no ECHO_GEMINI_KEY in the script properties");
  else if (st.keyShared) bits.push("using the CAG · PTCA scanner’s Gemini key (add ECHO_GEMINI_KEY to keep echo’s quota and bill apart)");
  if (st.think) bits.push("thinking " + String(st.think.level));
  if (st.queue) bits.push(st.queue.on ? "automatic runs use Google’s half-price queue" + (st.queue.pages ? " (" + st.queue.pages + " page(s) in it now, sent " + niceTime(st.queue.oldest) + ")" : "") : "half-price queue off");
  bits.push(st.promptVersion ? "reading prompt from app v" + st.promptVersion : "no reading prompt yet — open this app once with the edit key");
  if (st.models && st.models.read) bits.push("reads with " + modelShort(st.models.read));
  if (st.schedule && st.schedule.mode === "closed") bits.push("automatic reading is paused until " + st.schedule.next + " (scan window " + st.schedule.window + ")");
  if (st.last && st.last.at) bits.push("last run " + niceInstant(st.last.at) + ": " + st.last.read + " page(s) read, " + st.last.cases + " case(s)" + (st.last.why ? " (" + st.last.why + ")" : ""));
  if (st.running) bits.push("a scan is running now");
  const usage = (st.usage || []).map(function (u) { return modelShort(u.model) + " " + u.n; }).join(", ");
  return '<div class="card"><div class="cardhead"><b>Scanner</b><div class="btns" style="margin:0">' +
    (st.inboxUrl ? '<a class="b sm" href="' + esc(st.inboxUrl) + '" target="_blank" rel="noopener">Open the inbox folder</a>' : "") +
    (h.canEdit ? '<button class="b sm primary" onclick="runNow()" ' + (h.busy || h.running ? "disabled" : "") + ">" + (h.running === true ? "Scanning…" : "Scan the inbox now") + "</button>" : "") +
    '<button class="b sm" onclick="loadHome(true)" ' + (h.busy ? "disabled" : "") + ">" + (h.busy ? "Loading…" : "Refresh") + "</button></div></div>" +
    '<p class="hint">' + esc(bits.join(" · ")) + "</p>" +
    (st.cutOff ? '<p class="hint" style="color:#8a6a12">' + esc(st.cutOff) + "</p>" : "") +
    (usage || st.last429 ? '<p class="hint">Gemini requests today: ' + esc(usage || "none") + (st.last429 ? ' · <b style="color:#c00000">limit hit: ' + esc(st.last429) + "</b>" : "") +
      ((st.resting || []).length ? " · resting until " + esc(st.resting.map(function (r) { return modelShort(r.model) + " " + r.until; }).join(", ")) + " — the other models are used meanwhile" : "") + "</p>" : "") +
    '<p class="hint">Residents put each sheet in the inbox folder: best as <b>one PDF per patient with both sides</b> (Scan in the Drive app), or a whole stack scanned in order, or photos (front, then back). Or use <b>Upload</b> here.</p></div>';
}
function renderHomeTop() { const el = document.getElementById("homeTop"); if (el) el.innerHTML = scannerCardHtml(); }
function caseTitle(c) {
  return '<b><span class="no">' + esc(c.echoNo || "no number") + "</span>" + esc(c.name || "(name not read)") + "</b>";
}
function caseSub(c) {
  const who = [c.age ? c.age + (c.sex ? "/" + c.sex : "") : c.sex, c.date].filter(Boolean).join(" · ");
  const sides = c.front && c.back ? "front + back" : c.front ? "front only" : c.back ? "back only" : "no pages";
  return "<span>" + esc([who, sides, c.pairing].filter(Boolean).join(" · ")) + "</span>";
}
function caseTimes(c) {
  const bits = ["<b>Uploaded</b> " + esc(niceTime(c.uploaded))];
  if (c.scannedAt) bits.push("<b>Scanned</b> " + esc(niceTime(c.scannedAt)));
  if (c.status === "saved") bits.push("<b>Checked</b> " + esc(niceTime(c.checkedAt)) + (c.savedBy ? " by " + esc(c.savedBy) : ""));
  else if (c.draftAt) bits.push("<b>Draft</b> " + esc(niceTime(c.draftAt)) + (c.draftBy ? " by " + esc(c.draftBy) : ""));
  else if (c.openedBy) bits.push("<b>Opened</b> " + esc(c.openedBy.replace(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/, function (m) { return niceTime(m); })));
  if (c.filesRemoved) bits.push('<b style="color:#8a6a12">Page images removed</b> ' + esc(niceTime(c.filesRemoved)));
  return '<span class="times">' + bits.join(" · ") + "</span>";
}
function notesHtml(list) { return (list || []).length ? '<ul class="notes">' + list.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>" : ""; }
function homeListHtml() {
  const h = S.home, L = homeLists();
  const counts = { check: L.check.length, wait: L.waitCases.length + L.waitPages.length, trouble: L.trouble.length, saved: L.saved.length };
  let out = '<div class="tabs">' + HOME_TABS.map(function (t) {
    return '<button class="tab' + (h.tab === t.id ? " on" : "") + (t.id === "check" && counts.check ? " hot" : "") + (t.id === "trouble" && counts.trouble ? " trouble" : "") +
      '" onclick="S.home.tab=\'' + t.id + '\';renderHomeList()">' + t.label + '<span class="n">' + counts[t.id] + "</span></button>";
  }).join("") + "</div>";
  const opening = h.opening, edit = h.canEdit;
  if (h.tab === "check") {
    if (!L.check.length) return out + '<p class="hint">Nothing waiting to be checked. A sheet appears here a few minutes after it reaches the inbox folder.</p>';
    // the order they were scanned in: oldest at the top, so the list is worked downwards
    return out + L.check.slice().reverse().map(function (c) {
      return '<div class="pick"><div class="who" style="cursor:pointer" onclick="openCase(\'' + arg(c.caseId) + "')\">" + caseTitle(c) + caseSub(c) + readByChips(c.readBy) + caseTimes(c) + notesHtml(c.problems) + "</div>" +
        '<div class="btns"><button class="b primary" onclick="openCase(\'' + arg(c.caseId) + "')\" " + (opening ? "disabled" : "") + ">" + (opening === c.caseId ? "Opening…" : "Open & check") + "</button>" +
        (edit ? '<button class="b sm" onclick="caseAgain(\'' + arg(c.caseId) + '\')" ' + (h.running ? "disabled" : "") + ">" + (h.running === c.caseId ? "Reading…" : "Read again") + '</button><button class="b sm danger" onclick="caseDismiss(\'' + arg(c.caseId) + "')\">Dismiss</button>" : "") +
        "</div></div>";
    }).join("");
  }
  if (h.tab === "wait") {
    if (!counts.wait) return out + '<p class="hint">Nothing is waiting — every upload has been read.</p>';
    return out + L.waitCases.map(function (c) {
      return '<div class="pick"><div class="who">' + caseTitle(c) + "<span>being read again</span>" + caseTimes(c) + "</div></div>";
    }).join("") + L.waitPages.map(function (p) {
      const what = p.status === "held" ? "arriving from the app" : p.status === "inqueue" ? "in Google’s half-price queue — usually back within minutes to a few hours (Scan the inbox now does not hurry it)" : p.status === "queued" ? (p.tries ? "will be tried again — " + p.error : "waiting to be read")
        : "read (" + (p.side || "?") + " side) — waiting for the rest of this upload; photos are paired once no more have arrived for a few minutes (Scan the inbox now pairs them at once)";
      return '<div class="pick"><div class="who"><b>' + esc(p.name) + (p.pages > 1 ? " · page " + p.page + " of " + p.pages : "") + "</b><span>" + esc(what) + '</span><span class="times"><b>Uploaded</b> ' + esc(niceTime(p.uploaded)) + "</span></div></div>";
    }).join("");
  }
  if (h.tab === "trouble") {
    if (!L.trouble.length) return out + '<p class="hint">No problems. A page that cannot be read, or that is not an echo proforma, is listed here with the reason.</p>';
    return out + L.trouble.map(function (p) {
      return '<div class="pick"><div class="who"><b>' + esc(p.name) + (p.pages > 1 ? " · page " + p.page + " of " + p.pages : "") + "</b>" +
        '<span style="color:var(--wine)">' + esc(p.error || (p.status === "other" ? "not a page of the echo proforma" : "could not be read")) + '</span><span class="times"><b>Uploaded</b> ' + esc(niceTime(p.uploaded)) + "</span></div>" +
        '<div class="btns"><button class="b sm" onclick="pageView(\'' + arg(p.id) + "')\">View</button>" +
        (edit ? '<button class="b sm" onclick="pageAgain(\'' + arg(p.id) + '\')">Read again</button><button class="b sm danger" onclick="pageClear(\'' + arg(p.id) + "')\">Clear</button>" : "") + "</div></div>";
    }).join("");
  }
  if (!L.saved.length) return out + '<p class="hint">No checked reports yet.</p>';
  return out + L.saved.slice(0, 80).map(function (c) {
    return '<div class="pick"><div class="who">' + caseTitle(c) + caseSub(c) + caseTimes(c) + "</div>" +
      '<div class="btns"><button class="b sm live" onclick="reportWord(\'' + arg(c.echoNo) + '\')">Word file</button><button class="b sm" onclick="openCase(\'' + arg(c.caseId) + "')\" " + (opening ? "disabled" : "") + ">" + (opening === c.caseId ? "Opening…" : "Open") + "</button></div></div>";
  }).join("") + (L.saved.length > 80 ? '<p class="hint">Showing the latest 80. Older reports are under Reports.</p>' : "");
}
function renderHomeList() { const el = document.getElementById("homeList"); if (el) el.innerHTML = homeListHtml(); else render(); }
function viewHome() {
  const h = S.home;
  if (!S.cfg.sheetUrl) {
    return '<div class="card"><b>Set up this device</b><p class="hint">This app shows what the echo scanner has read from the sheets in the department’s Drive folder, lets you check each report against its pages, and makes the Word report. ' +
      "It uses the same Google Sheet web-app URL and edit key as the CAG · PTCA scanner — set them once, on either page.</p>" +
      '<div class="btns"><button class="b primary" onclick="go(\'settings\')">Open Settings</button></div></div>';
  }
  let out = "";
  if (h.err) out += '<div class="warn err">' + esc(h.err) + (h.needsKey ? ' <button class="b sm" onclick="go(\'settings\')">Settings</button>' : "") + "</div>";
  // the app and the sheet's script are released together, under one number
  const rel = h.status ? String(h.status.release || "") : "";
  if (rel && verCmp(rel, APP_VERSION) < 0) out += '<div class="warn">The sheet is running script release ' + esc(rel) + "; this app is " + APP_VERSION + ". It catches up with the next deploy from GitHub (Echo.gs) \u2014 until then some things here may not work.</div>";
  else if (rel && verCmp(rel, APP_VERSION) > 0) out += '<div class="warn">The sheet\u2019s script is release ' + esc(rel) + ", newer than this app (" + APP_VERSION + "). Reload this page to get the app that goes with it.</div>";
  out += '<div id="homeTop">' + scannerCardHtml() + "</div>";
  if (!h.cases) return out + (h.busy ? "" : '<p class="hint">No list yet — tap Refresh.</p>');
  out += '<input class="search" id="homeQ" placeholder="Find by echo number, name or file name" value="' + esc(h.q || "") + '" oninput="S.home.q=this.value;renderHomeList()">';
  return out + '<div id="homeList">' + homeListHtml() + "</div>";
}

/* ---------------- the review screen ---------------- */
function fcls(k, I) {
  const c = S.cur, v = c.R[k];
  let s = "";
  if (isUnread(v)) s += " unread"; else if (I[k] && I[k].lvl === "err") s += " bad"; else if (I[k]) s += " warnf";
  if (c.R._unsure.indexOf(k) >= 0) s += " unsure";
  if (c.word && c.word.some(function (ch) { return ch.k === k; })) s += " changed";
  return s;
}
function fhint(k, I) {
  const c = S.cur;
  const ch = c.word ? c.word.filter(function (x) { return x.k === k; })[0] : null;
  if (ch) return "changed in the Word file — the registry has: " + (ch.was ? ch.was.replace(/\n/g, " / ") : "(blank)");
  if (I[k]) return I[k].msg;
  if (c.R._unsure.indexOf(k) >= 0) return "the scanner was unsure of this — check it against the sheet";
  return "";
}
/* one field. o: label, flex, rows (a textarea), list (a datalist id), ph */
function FLD(k, I, o) {
  o = o || {};
  const c = S.cur, f = FIELD[k], v = c.R[k];
  const shown = isUnread(v) ? "" : (v == null ? "" : v);
  const ph = isUnread(v) ? "not read — type it from the sheet" : (o.ph || "");
  const common = ' data-k="' + k + '" oninput="setF(\'' + k + '\',this.value)" onfocus="sideFor(\'' + k + '\')" onchange="hints()" placeholder="' + esc(ph) + '"';
  const input = f.t === "lines" || o.rows
    ? "<textarea rows=\"" + (o.rows || 3) + '"' + common + ">" + esc(shown) + "</textarea>"
    : '<input value="' + esc(shown) + '"' + common + (f.t === "num" ? ' inputmode="decimal"' : "") + (o.list ? ' list="' + o.list + '"' : "") + ' autocomplete="off">';
  return '<label class="fld' + fcls(k, I) + '" data-base="fld" id="f_' + k + '" style="flex:' + (o.flex || "1 1 150px") + '"><span>' + esc(o.label == null ? f.l : o.label) +
    (f.u && !o.noUnit ? '<i class="u">' + esc(f.u) + "</i>" : "") + "</span>" + input + '<em id="h_' + k + '">' + esc(fhint(k, I)) + "</em></label>";
}
function CELL(k, I, list) {
  const c = S.cur, v = c.R[k];
  return '<td class="cell' + fcls(k, I) + '" data-base="cell" id="f_' + k + '"><input value="' + esc(isUnread(v) ? "" : v) + '" data-k="' + k + '" oninput="setF(\'' + k + '\',this.value)" onfocus="sideFor(\'' + k + '\')" onchange="hints()"' +
    (FIELD[k].t === "num" ? ' inputmode="decimal"' : "") + (list ? ' list="' + list + '"' : "") + ' placeholder="' + (isUnread(v) ? "not read" : "") + '" autocomplete="off"><em id="h_' + k + '">' + esc(fhint(k, I)) + "</em></td>";
}
/* the colours and the small print under each field, brought up to date without redrawing the screen (typing is never interrupted) */
function hints() {
  const c = S.cur;
  if (!c || S.step !== "review") return;
  const I = issuesOf(c.R);
  FIELDS.forEach(function (f) {
    const el = document.getElementById("f_" + f.k);
    if (!el) return;
    el.className = (el.getAttribute("data-base") || "fld") + fcls(f.k, I);
    const h = document.getElementById("h_" + f.k);
    if (h) h.textContent = fhint(f.k, I);
  });
  const u = document.getElementById("unsureBox");
  if (u) u.innerHTML = unsureHtml();
  const dxa = document.getElementById("dxAdd");
  if (dxa) { const h = dxAddHtml(c.R); if (dxa.innerHTML !== h) dxa.innerHTML = h; }
  barState();
}
function unsureHtml() {
  const c = S.cur, list = c.R._unsure || [];
  if (!list.length) return "";
  return '<div class="warn amber"><b>The scanner was unsure about ' + list.length + " field" + (list.length === 1 ? "" : "s") + "</b> — outlined amber below: " +
    esc(list.map(function (k) { return FIELD[k] ? FIELD[k].l : k; }).join(", ")) + ". Check each against the sheet; correcting a field clears its flag. " +
    '<button class="b sm" type="button" onclick="clearUnsure()">All checked — clear the flags</button></div>';
}
/* the button that adds the diagnosis lines the measurements call for */
function dxAddHtml(R) {
  const sugg = dxSuggestions(R);
  return sugg.length ? '<button class="b sm" type="button" onclick="addDxSuggestions()">Add: ' + esc(sugg.map(function (a) { return a.line; }).join(" \u00b7 ")) + "</button>" : "";
}
function paneHtml() {
  const c = S.cur;
  const im = c.imgs[c.side] || { state: "none" };
  const tab = function (side, label) {
    const st = c.imgs[side].state;
    return '<button class="' + (c.side === side ? "on" : "") + '" onclick="setSide(\'' + side + "')\">" + label + (st === "none" ? " — none" : st === "loading" ? " …" : "") + "</button>";
  };
  let view;
  if (im.state === "ok") view = '<img src="' + esc(im.url) + '" alt="' + c.side + ' of the sheet" onclick="S.cur.zoom=!S.cur.zoom;renderPane()">';
  else if (im.state === "loading") view = "<p>Fetching the " + c.side + " of the sheet…</p>";
  else if (im.state === "removed") view = "<p>The page image was " + esc(im.msg || "removed from Drive") + ". The values that were read are kept.</p>";
  else if (im.state === "err") view = "<p>Could not show the page: " + esc(im.msg || "") + '<br><button class="b sm" onclick="S.cur.imgs[S.cur.side]={state:\'loading\'};renderPane();loadPage(S.cur.side)">Try again</button></p>';
  else view = "<p>The " + c.side + " of this sheet was not uploaded.</p>";
  return '<div class="panehead"><div class="segbtns">' + tab("front", "Front") + tab("back", "Back") + '</div><div class="btns" style="margin:0">' +
    (im.state === "ok" ? '<button class="b sm" onclick="S.cur.zoom=!S.cur.zoom;renderPane()">' + (c.zoom ? "Fit" : "Zoom") + '</button><button class="b sm" onclick="rotatePage()">Turn</button>' : "") +
    (im.link ? '<a class="b sm" href="' + esc(im.link) + '" target="_blank" rel="noopener">Drive</a>' : "") +
    '<button class="b sm" onclick="S.cur.paneOpen=false;render()">Hide</button></div></div><div class="view' + (c.zoom ? " zoom" : "") + '">' + view + "</div>";
}
function renderPane() { const el = document.getElementById("pane"); if (el && S.cur) el.innerHTML = paneHtml(); }
function barHtml() {
  const c = S.cur;
  if (!c) return "";
  const dirty = curDirty(), busy = !!c.saving, can = !!S.cfg.editKey || S.home.canEdit;
  let state = c.saving === "save" ? "Saving to the registry…" : c.saving === "draft" ? "Saving the draft…" : c.saveMsg ? c.saveMsg
    : !c.saved ? (c.caseId ? (dirty ? "Changed — not saved yet." : "Not saved yet — check it against the sheet, then save.") : "Not saved yet.")
    : dirty ? "Changed since it was saved." : "Saved in the registry.";
  if (!can) state += " (Add the edit key in Settings to save.)";
  let b = '<button class="b" onclick="' + (c.source === "scan" ? "goHome()" : "openReports()") + '">' + (c.source === "scan" ? "Back to echo scans" : "Back to reports") + "</button>";
  if (c.caseId && !c.saved) b += '<button class="b" onclick="saveDraft()" ' + (busy || !can ? "disabled" : "") + ">Save draft</button>";
  if (!c.saved || dirty) {
    b += '<button class="b go" onclick="saveReport(true)" ' + (busy || !can ? "disabled" : "") + ">Save & download Word</button>" +
      '<button class="b sm" onclick="saveReport(false)" ' + (busy || !can ? "disabled" : "") + ' title="Write it to the registry without making a Word file">Save only</button>';
  } else {
    b += '<button class="b live" onclick="downloadWord(S.cur.R)">Word file</button>';
    if (c.source === "scan") b += '<button class="b primary" onclick="nextToCheck()">Next to check →</button>';
  }
  return b + '<span class="state' + (dirty && c.saved ? " amber" : "") + '">' + esc(state) + "</span>";
}
function barState() { const el = document.getElementById("bar"); if (el) el.innerHTML = barHtml(); }
function viewReview() {
  const c = S.cur, R = c.R, I = issuesOf(R);
  let top = '<div class="rvhead"><div><span class="no">' + esc(R.echoNo || (c.source === "new" ? "new" : "no number yet")) + "</span><b>" + esc(R.name && !isUnread(R.name) ? R.name : "") + "</b></div>" +
    '<span class="meta">' + [c.uploaded ? "Uploaded " + esc(niceTime(c.uploaded)) : "", c.scannedAt ? "scanned " + esc(niceTime(c.scannedAt)) : "", esc(c.pairing || "")].filter(Boolean).join(" · ") + " " + readByChips(c.readBy) + "</span></div>";
  if (c.last) {
    top += '<div class="warn okmsg"><b>Saved as ' + esc(c.last.echoNo) + "</b>" + (c.last.replaced ? " — the registry row was updated" : " — added to the registry") + (c.last.word ? "; the Word file has been downloaded. Print it for signature." : ".") +
      (c.last.renumberedFrom ? "<br>The echo number changed from " + esc(c.last.renumberedFrom) + " to <b>" + esc(c.last.echoNo) + "</b> to follow the date you confirmed." : "") + "</div>";
    if (c.last.dupes && c.last.dupes.length) top += '<div class="warn amber">Another report with the same name and date is already in the registry: <b>' + esc(c.last.dupes.join(", ")) + "</b>. If the same sheet was saved twice, remove one of them under Reports.</div>";
  }
  if (c.note) top += '<div class="warn blue">' + esc(c.note) + "</div>";
  if (c.word) {
    top += '<div class="warn blue"><b>Read back from the Word file</b> — ' + (c.word.length ? c.word.length + " change" + (c.word.length === 1 ? "" : "s") + " (outlined blue below). Nothing is in the registry until you save." : "nothing in the file differs from the registry.") +
      (c.word.length ? '<ul class="changes">' + c.word.map(function (ch) { return "<li>" + esc(ch.label) + ": <s>" + esc(ch.was.replace(/\n/g, " / ") || "(blank)") + "</s> → <b>" + esc(ch.now.replace(/\n/g, " / ") || "(blank)") + "</b></li>"; }).join("") + "</ul>" : "") + "</div>";
  }
  if ((c.problems || []).length && !c.saved) top += '<div class="warn amber"><b>From the scanner</b>' + notesHtml(c.problems) + "</div>";
  if (R.sheetEchoNo) top += '<div class="warn">An echo number is written on the sheet: <b>' + esc(R.sheetEchoNo) + "</b>" + (R.sheetEchoNo !== R.echoNo ? " — if this sheet was scanned before, open that report under Reports instead of saving it twice." : "") + "</div>";
  top += '<div id="unsureBox">' + unsureHtml() + "</div>";

  const sexBtn = function (v) { return '<button class="' + (R.sex === v ? "on" : "") + '" onclick="setFR(\'sex\',\'' + v + "')\">" + v + "</button>"; };
  const dIssue = I.date ? I.date.msg : "";
  let f = "";
  f += '<section><h3>Patient</h3><div class="row">' + FLD("name", I, { flex: "3 1 260px" }) + FLD("age", I, { flex: "0 1 90px" }) +
    '<div class="fld' + fcls("sex", I) + '" data-base="fld" id="f_sex" style="flex:0 0 auto"><span>Sex</span><div class="segbtns">' + sexBtn("M") + sexBtn("F") + '</div><em id="h_sex">' + esc(fhint("sex", I)) + "</em></div></div>" +
    '<div class="row"><label class="fld' + fcls("date", I) + '" data-base="fld" id="f_date" style="flex:1 1 210px"><span>Date <i class="u">DD/MM/YY</i></span><div style="display:flex;gap:6px;align-items:center">' +
    '<input style="flex:1 1 auto" value="' + esc(isUnread(R.date) ? "" : R.date) + '" data-k="date" oninput="setF(\'date\',this.value)" onchange="hints()" placeholder="' + (isUnread(R.date) ? "not read — enter the date" : "") + '" autocomplete="off">' +
    '<input type="date" title="Pick the date" value="' + isoFromLoose(R.date) + '" style="flex:0 0 auto;border:1px solid var(--hair);border-radius:5px;padding:5px;font:12px inherit;color:var(--steel);background:var(--panel);width:auto" onchange="setFR(\'date\',isoToLoose(this.value))"></div>' +
    '<em id="h_date">' + esc(dIssue || fhint("date", I)) + "</em></label>" + FLD("ipdNo", I, { flex: "1 1 130px" }) + FLD("opdNo", I, { flex: "1 1 130px" }) + "</div>" +
    '<div class="row">' + FLD("clinical", I, { flex: "1 1 100%" }) + "</div>" +
    '<div class="row">' + FLD("pastProc", I, { flex: "1 1 100%", ph: "e.g. PTCA; MVR (mechanical, St Jude)" }) + "</div></section>";

  const M = function (k) { return FLD(k, I, { flex: "1 1 auto" }); };
  f += '<section><h3>Measurements</h3><div class="mgrid">' + M("la") + M("la4c") + M("ao") + M("ra") + M("intersinusAv") + M("ivsd") + M("lvidd") + M("lvpwd") + M("lvids") + M("rvid") + M("lvef") + "</div></section>";

  const frow = function (k, inner, normal) {
    return '<div class="frow"><span class="l">' + esc(FIELD[k].l) + "</span>" + inner + (normal ? '<button class="b n" type="button" title="Set this row to its normal wording" onclick="setNormal(\'' + k + "')\">normal</button>" : "<span></span>") + "</div>";
  };
  f += '<section><h3>RWMA and 2D echo findings</h3>' + frow("rwma", FLD("rwma", I, { list: "dl_rwma" })) +
    frow("mv", FLD("mv", I), true) + frow("av", FLD("av", I), true) + frow("pv", FLD("pv", I), true) + frow("ias", FLD("ias", I), true) +
    '<div class="frow"><span class="l">IVC</span><div class="row" style="margin:0">' + FLD("ivcMm", I, { flex: "0 1 110px", label: "Diameter", ph: "mm" }) + FLD("ivc", I, { flex: "3 1 220px", label: "Collapse", list: "dl_ivc", ph: "collapse with respiration" }) + "</div><span></span></div>" +
    frow("clot", FLD("clot", I), true) + frow("peri", FLD("peri", I), true) + "</section>";

  f += '<section><h3>Wilkins score <small>mitral stenosis only</small></h3><div class="wil">' + ["wilT", "wilM", "wilSv", "wilC", "wilTotal"].map(function (k) { return FLD(k, I, { flex: "0 0 62px" }); }).join("") +
    '<button class="b sm" type="button" onclick="wilkinsSum()" title="Total = T + M + SV + C">= sum</button></div></section>';
  f += '<section><h3>Doppler</h3><div class="row">' + FLD("dd", I, { list: "dl_dd", flex: "1 1 240px" }) + "</div>" +
    '<table class="dop"><tr><th></th>' + DOP_COLS.map(function (d) { return "<th>" + esc(d[1]) + (d[2] ? " <small>" + esc(d[2]) + "</small>" : "") + "</th>"; }).join("") + "</tr>" +
    VALVES.map(function (v) { return "<tr><th>" + esc(v[1]) + "</th>" + DOP_COLS.map(function (d) { return CELL(v[0] + d[0], I, d[0] === "Reg" ? "dl_reg" : ""); }).join("") + "</tr>"; }).join("") + "</table>" +
    '<div class="row">' + FLD("commissures", I, { flex: "1 1 100%", list: "dl_comm", ph: "lateral / medial: not split, partially split, completely split" }) + "</div>" +
    '<div class="row">' + FLD("tapse", I, { flex: "1 1 90px" }) + FLD("sPrime", I, { flex: "1 1 90px" }) + FLD("tvAnnulus", I, { flex: "1 1 110px" }) + FLD("pasp", I, { flex: "1 1 130px" }) + FLD("pah", I, { flex: "1 1 130px", list: "dl_pah" }) + "</div></section>";
  f += '<section><h3>Miscellaneous</h3><div class="row">' + FLD("arch", I, { flex: "1 1 100%" }) + '</div><div class="row">' + FLD("misc", I, { flex: "1 1 100%", rows: 2, label: "Other findings" }) + "</div></section>";
  f += '<section><h3>Final diagnosis <small>one finding on each line</small></h3>' + FLD("finalDx", I, { rows: 6, label: "" }) +
    '<div class="btns" id="dxAdd">' + dxAddHtml(R) + "</div></section>";
  f += '<section><h3>Advice</h3>' + FLD("advice", I, { rows: 2, label: "" }) + '<div class="row" style="margin-top:12px">' + FLD("doneBy", I, { label: "Study done by (Cardiology Registrar)" }) + FLD("reviewedBy", I) + "</div></section>";
  f += '<datalist id="dl_reg"><option>Nil</option><option>Trivial</option><option>Mild</option><option>Moderate</option><option>Severe</option></datalist>' +
    '<datalist id="dl_dd"><option>Nil</option><option>Grade I</option><option>Grade II</option><option>Grade III</option><option>Indeterminate</option></datalist>' +
    '<datalist id="dl_pah"><option>Nil</option><option>Mild</option><option>Moderate</option><option>Severe</option></datalist>' +
    '<datalist id="dl_rwma"><option>No RWMA</option><option>Global LV hypokinesia</option><option>' + esc(RWMA_ANT) + '</option><option>' + esc(RWMA_INF) + '</option>' +
    '<option>' + esc(RWMA_MIN_GLOBAL) + '</option><option>' + esc(RWMA_MIN_ANT) + '</option><option>' + esc(RWMA_MIN_INF) + '</option></datalist>' +
    '<datalist id="dl_comm"><option>Both commissures not split</option><option>Lateral partially split, medial not split</option><option>Both commissures partially split</option><option>Both commissures completely split</option></datalist>' +
    '<datalist id="dl_ivc"><option>50% Collapsing with Respiration</option><option>&gt;50% collapsing with respiration</option><option>&lt;50% collapsing</option><option>Dilated, non-collapsing</option></datalist>';

  const anyImg = c.imgs.front.state !== "none" || c.imgs.back.state !== "none";
  const pane = c.paneOpen ? '<div class="pane" id="pane">' + paneHtml() + "</div>"
    : (anyImg ? '<div class="btns" style="margin:0 0 10px"><button class="b sm" onclick="S.cur.paneOpen=true;render()">Show the sheet’s pages</button></div>' : "");
  return top + (c.paneOpen ? '<div class="rv">' + pane + "<div>" + f + "</div></div>" : pane + f) + '<div class="actions" id="bar">' + barHtml() + "</div>";
}

/* ---------------- reports (the registry) ---------------- */
function regListHtml() {
  const g = S.reg;
  if (g.err) return '<p class="hint" style="color:#c00000">' + esc(g.err) + "</p>";
  if (!g.list) return '<p class="hint">' + (g.busy ? "Loading…" : "") + "</p>";
  if (!g.list.length) return '<p class="hint">' + (g.q || g.date ? "No report matches." : "No reports in the registry yet.") + "</p>";
  const edit = !!S.cfg.editKey;
  return (g.busy ? '<p class="hint">Searching…</p>' : "") + g.list.map(function (c) {
    return '<div class="pick"><div class="who"><b><span class="no">' + esc(c.echoNo) + "</span>" + esc(c.name || "(no name)") + "</b>" +
      "<span>" + esc([c.age ? c.age + (c.sex ? "/" + c.sex : "") : c.sex, c.date, c.ipd ? "IPD " + c.ipd : "", c.opd ? "OPD " + c.opd : "", c.ef ? "EF " + c.ef + "%" : ""].filter(Boolean).join(" · ")) + "</span>" +
      (c.dx ? "<span>" + esc(c.dx.replace(/\n/g, " · ")) + "</span>" : "") +
      '<span class="times"><b>Saved</b> ' + esc(niceTime(c.savedAt)) + (c.checkedBy ? " · checked by " + esc(c.checkedBy) : "") + (Number(c.edits) ? " · edited " + esc(c.edits) + "×" : "") + "</span></div>" +
      '<div class="btns"><button class="b sm live" onclick="reportWord(\'' + arg(c.echoNo) + '\')" ' + (g.dl ? "disabled" : "") + ">" + (g.dl === c.echoNo ? "Making…" : "Word file") + "</button>" +
      (edit ? '<button class="b sm" onclick="openReport(\'' + arg(c.echoNo) + '\')" ' + (g.opening ? "disabled" : "") + ">" + (g.opening === c.echoNo ? "Opening…" : "Edit") + "</button>" +
        '<button class="b sm danger" onclick="reportRemove(\'' + arg(c.echoNo) + "')\">Remove</button>" : "") + "</div></div>";
  }).join("") + (g.total > g.list.length ? '<p class="hint">Showing the latest ' + g.list.length + " of " + g.total + " — narrow the search to see others.</p>" : "");
}
function renderRegList() { const el = document.getElementById("regList"); if (el) el.innerHTML = regListHtml(); else if (S.step === "reports") render(); }
function viewReports() {
  const g = S.reg, edit = !!S.cfg.editKey;
  if (!S.cfg.sheetUrl) return '<div class="warn">Set the Google Sheet web-app URL in Settings first.</div>';
  const today = isoFromLoose(todayLoose());
  let out = '<div class="card"><div class="cardhead"><b>Reports in the registry</b><div class="btns" style="margin:0">' +
    (S.cfg.sheetWebUrl ? '<a class="b sm" href="' + esc(S.cfg.sheetWebUrl) + '" target="_blank" rel="noopener">Open the registry sheet</a>' : "") +
    (edit ? '<button class="b sm" onclick="newByHand()">New report by hand</button>' : "") + "</div></div>" +
    '<div class="row" style="margin:10px 0 0"><input class="search" id="regQ" style="flex:3 1 240px" placeholder="Echo number, name, IPD or OPD number" value="' + esc(g.q) + '" oninput="regTyped(this.value)">' +
    '<input type="date" class="search" style="flex:1 1 150px" title="Reports of one date" value="' + esc(g.date) + '" onchange="S.reg.date=this.value;loadReports()">' +
    (g.date ? '<button class="b sm" onclick="S.reg.date=\'\';render();loadReports()">All dates</button>' : "") + "</div>" +
    '<div id="regList">' + regListHtml() + "</div></div>";
  out += '<div class="card"><b>A day’s reports in one Word file</b><p class="hint">Every saved report of the chosen date, one per page — to print the whole day in one go.</p>' +
    '<div class="btns"><input type="date" id="dayDate" class="search" style="width:auto" value="' + esc(g.date || today) + '"><button class="b" onclick="dayWord()" ' + (g.dayBusy ? "disabled" : "") + ">" + (g.dayBusy ? "Making…" : "Download the day’s Word file") + "</button></div></div>";
  if (edit) {
    out += '<div class="card"><b>Read back an edited Word report</b><p class="hint">If a report was corrected in Word itself, choose the saved .docx here: the app reads the values out of it, shows what differs from the registry, and updates the registry when you confirm. ' +
      "It works on a single report or a day’s file. Type only inside the report’s own fields — text added elsewhere in the document is not carried over.</p>" +
      '<input type="file" id="wordFile" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onchange="readWord(this)">' +
      '<div class="btns"><button class="b" onclick="document.getElementById(\'wordFile\').click()" ' + (g.wordBusy ? "disabled" : "") + ">Choose the edited Word file</button>" + (g.wordBusy ? '<span class="hint">' + esc(g.wordBusy) + "</span>" : "") + "</div>";
    if (g.word) {
      const w = g.word, todo = w.list.filter(function (x) { return x.changes && x.changes.length && !x.done; }).length;
      out += '<p class="hint" style="margin-top:12px"><b>' + esc(w.file) + "</b> — " + w.list.length + " report" + (w.list.length === 1 ? "" : "s") + " found.</p>" + w.list.map(function (x, i) {
        const state = x.missing ? '<span style="color:var(--wine)">' + esc(x.missing) + "</span>" : x.done ? '<span class="live">registry updated</span>' : x.failed ? '<span style="color:var(--wine)">not saved: ' + esc(x.failed) + "</span>"
          : x.changes.length ? "<span>" + x.changes.length + " change" + (x.changes.length === 1 ? "" : "s") + ": " + esc(x.changes.map(function (ch) { return ch.label; }).join(", ")) + "</span>" : "<span>no changes</span>";
        return '<div class="pick"><div class="who"><b><span class="no">' + esc(x.echoNo || "?") + "</span>" + esc(x.name || "") + "</b>" + state +
          (x.changes && x.changes.length && !x.done ? '<ul class="changes">' + x.changes.map(function (ch) { return "<li>" + esc(ch.label) + ": <s>" + esc(ch.was.replace(/\n/g, " / ") || "(blank)") + "</s> → <b>" + esc(ch.now.replace(/\n/g, " / ") || "(blank)") + "</b></li>"; }).join("") + "</ul>" : "") + "</div>" +
          (x.values && !x.done ? '<div class="btns"><button class="b sm" onclick="wordOpen(' + i + ')">' + (x.changes.length ? "Review & save" : "Open") + "</button></div>" : "") + "</div>";
      }).join("") + (todo > 1 ? '<div class="btns"><button class="b go" onclick="wordSaveAll()" ' + (g.wordBusy ? "disabled" : "") + ">Save all " + todo + " to the registry</button></div>" : "");
    }
    out += "</div>";
  }
  return out;
}

/* ---------------- upload from this device ---------------- */
function viewUpload() {
  const u = S.up, can = !!(S.cfg.sheetUrl && S.cfg.editKey);
  let out = '<div class="card"><b>Upload sheets from this device</b><p class="hint">Photograph or choose the <b>front, then the back</b> of each sheet, patient after patient, in order. Lay the sheet flat, all four corners in the picture, no shadow across it. ' +
    "A PDF is split into its pages here. The pages go to the same scanner that reads the Drive folder and are read at once.</p>" +
    '<input type="file" id="upCam" accept="image/*" capture="environment" hidden onchange="pickUpload(this)">' +
    '<input type="file" id="upFiles" accept="image/*,application/pdf,.pdf" multiple hidden onchange="pickUpload(this)">' +
    '<div class="btns"><button class="b" onclick="document.getElementById(\'upCam\').click()" ' + (u.busy ? "disabled" : "") + '>Take a photo</button><button class="b" onclick="document.getElementById(\'upFiles\').click()" ' + (u.busy ? "disabled" : "") + ">Choose photos or a PDF</button></div>";
  if (!can) out += '<p class="hint" style="color:#c00000">Uploading needs the Google Sheet URL and the edit key — see Settings.</p>';
  if (u.err) out += '<div class="warn err" style="margin-top:10px">' + esc(u.err) + "</div>";
  if (u.items.length) {
    const odd = u.items.length % 2;
    out += '<div class="tray">' + u.items.map(function (it, i) {
      return '<figure class="tile"><img src="' + it.thumb + '" alt=""><figcaption><b>' + (i + 1) + " · " + (i % 2 ? "back" : "front") + "?</b>" + esc(it.name) + '</figcaption><div class="tb">' +
        '<button class="b sm" onclick="upMove(' + it.id + ',-1)" ' + (u.busy || i === 0 ? "disabled" : "") + ' title="Earlier">←</button><button class="b sm" onclick="upMove(' + it.id + ',1)" ' + (u.busy || i === u.items.length - 1 ? "disabled" : "") + ' title="Later">→</button>' +
        '<button class="b sm" onclick="upRotate(' + it.id + ')" ' + (u.busy ? "disabled" : "") + ' title="Turn">↻</button><button class="b sm danger" onclick="upRemove(' + it.id + ')" ' + (u.busy ? "disabled" : "") + ' title="Remove">×</button></div></figure>';
    }).join("") + "</div>" +
      '<p class="hint">' + u.items.length + " page" + (u.items.length === 1 ? "" : "s") + (odd ? " — an odd number: one sheet will have a side missing, which is flagged for you to fill in." : " — " + u.items.length / 2 + " sheet" + (u.items.length === 2 ? "" : "s") + " if each has both sides.") +
      " The scanner decides front or back from what is printed on the page; the order only decides which back goes with which front.</p>" +
      '<div class="btns"><button class="b go" onclick="startUpload()" ' + (u.busy || !can ? "disabled" : "") + ">" + (u.busy ? "Working…" : "Upload & scan now") + '</button><button class="b sm" onclick="S.up.items=[];render()" ' + (u.busy ? "disabled" : "") + ">Clear</button></div>";
  }
  out += '<p class="hint" id="upMsg" style="font-weight:600;color:var(--ink)">' + esc(u.msg || "") + "</p></div>";
  return out;
}

/* ---------------- settings ---------------- */
function viewSettings() {
  const st = S.home.status, edit = !!S.cfg.editKey;
  if (S.cfg.sheetUrl && !S.shared.loaded) setTimeout(function () { loadShared(false).then(function (ok) { if (ok && S.step === "settings") render(); }); }, 30);
  if (S.cfg.sheetUrl && !st && !S.home.busy) setTimeout(function () { loadHome(true).then(function () { if (S.step === "settings") render(); }); }, 60);
  let out = '<div class="card"><div class="cardhead"><b>This device</b></div>' +
    '<label class="fld" style="margin-top:10px"><span>Google Sheet web-app URL</span><input value="' + esc(S.cfg.sheetUrl) + '" placeholder="https://script.google.com/macros/s/…/exec" oninput="S.cfg.sheetUrl=this.value.trim();saveCfg();S.home.at=0;S.home.cases=null;S.home.status=null;S.shared.loaded=false"></label>' +
    '<p class="hint">The same web-app URL as the CAG · PTCA scanner: echo’s registry tabs (Echo 2026, Echo 2027 …) live in that Google Sheet. The URL, the edit key and your name are shared with the CAG · PTCA pages on this device.</p>' +
    '<div class="btns"><button class="b" onclick="testSheet()" ' + (S.cfg.sheetUrl ? "" : "disabled") + ">Test connection</button>" +
    '<button class="b sm" onclick="shareLink()" ' + (S.cfg.sheetUrl ? "" : "disabled") + ">Copy a set-up link for another device</button></div>" +
    '<p class="hint" id="sheetTest">' + esc(sheetUrlProblem(S.cfg.sheetUrl)) + "</p>" +
    '<label class="fld" style="margin-top:12px"><span>Edit key</span><input type="password" value="' + esc(S.cfg.editKey) + '" placeholder="the EDIT_KEY set in the sheet’s script" oninput="S.cfg.editKey=this.value;saveCfg();S.home.at=0"></label>' +
    '<p class="hint">Needed to save reports, upload sheets and change anything. Without it this device can only look' + (st && st.viewKeySet ? " — and this sheet needs a key even for that (the view key can be typed here instead)" : "") + ".</p>" +
    '<label class="fld" style="margin-top:12px"><span>Your name</span><input value="' + esc(S.cfg.userName) + '" placeholder="e.g. Dr Priyanka" oninput="S.cfg.userName=this.value;saveCfg()"></label>' +
    '<p class="hint">Written beside every report you check or correct (“Checked by”, “Saved by”).</p>' +
    '<div style="margin-top:12px"><span class="hint" style="display:block;margin-bottom:6px">Size of photos uploaded from this device</span><div class="chips">' +
    IMG_SIZES.map(function (z) { return '<button class="ck' + (S.cfg.imgMax === z.px ? " on" : "") + '" onclick="S.cfg.imgMax=' + z.px + ';saveCfg();render()">' + z.label + "</button>"; }).join("") + "</div></div></div>";

  out += '<div class="card"><b>Doctors on the report’s letterhead</b><p class="hint">One per line: <b>Name | Designation | L, C or R</b> — the third of the letterhead the name is printed in (left, centre, right). Shared: a change here reaches every device.</p>' +
    '<textarea rows="6" style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px;margin-top:8px" oninput="letterheadEdit(this.value)" ' + (edit ? "" : "disabled") + ">" + esc(letterheadText()) + "</textarea>" +
    '<p class="hint" id="lhStatus">' + esc(S.shared.status || "") + "</p>" +
    '<div class="btns"><button class="b sm" onclick="if(confirm(\'Put the built-in list back, on every device?\')){letterheadEdit(DEFAULT_LETTERHEAD);render()}" ' + (edit ? "" : "disabled") + ">Reset to the built-in list</button></div></div>";

  if (st) {
    const sc = st.schedule || {};
    const always = !sc.window;
    const w = String(sc.window || "08:00–20:00").split("–");
    out += '<div class="card"><b>Scanner (kept in the sheet, shared)</b><div class="kv" style="margin-top:8px">' +
      "Echo scan uploads: " + (st.inboxUrl ? '<a href="' + esc(st.inboxUrl) + '" target="_blank" rel="noopener">open in Drive</a>' : "not made yet — run setupEchoScanner") +
      (st.processedUrl ? ' · Echo processed: <a href="' + esc(st.processedUrl) + '" target="_blank" rel="noopener">open in Drive</a>' : "") +
      " · Registry: " + (st.sheetWebUrl ? '<a href="' + esc(st.sheetWebUrl) + '" target="_blank" rel="noopener">open the sheet</a>' : "—") +
      "<br>Reading prompt in the sheet: <b>" + esc(st.promptVersion ? "app v" + st.promptVersion + " (" + niceTime(st.promptSentAt) + ")" : "none yet") + "</b>" +
      " · Reads with <b>" + esc(st.models ? modelShort(st.models.read) : "?") + "</b>" + (st.models && st.models.readChain && st.models.readChain.length > 1 ? ", then " + esc(st.models.readChain.slice(1).map(modelShort).join(", ")) + " if that one is at its limit" : "") + "</div>" +
      '<div class="btns"><button class="b sm" onclick="pushPrompt(true).then(function(ok){flash(ok?\'ok\':\'err\',ok?\'This app’s reading prompt is now in the sheet.\':(S.home.err||\'Could not send the prompt.\'))})" ' + (edit ? "" : "disabled") + ">Send this app’s reading prompt to the sheet</button></div>" +
      '<p class="hint" style="margin-top:14px"><b>When the automatic check may read.</b> ' + (sc.followsCath ? "The same hours as the CAG · PTCA scanner (" + esc(sc.window || "any hour") + "), and they follow it when its hours change. " : "") + (always ? "At any hour." : "Only between " + esc(sc.window) + "; outside it nothing is read unless someone taps Scan the inbox now or uploads from the app.") + "</p>" +
      '<div class="row" style="align-items:flex-end;margin-top:6px"><label class="fld" style="flex:0 1 120px"><span>From</span><input type="time" id="schFrom" value="' + esc(w[0] || "08:00") + '" ' + (edit ? "" : "disabled") + "></label>" +
      '<label class="fld" style="flex:0 1 120px"><span>To</span><input type="time" id="schTo" value="' + esc(w[1] || "20:00") + '" ' + (edit ? "" : "disabled") + "></label>" +
      '<label class="fld" style="flex:0 1 220px"><span>Requests kept for the app</span><input type="number" min="0" max="500" id="schRes" value="' + esc(sc.reserve == null ? 0 : sc.reserve) + '" ' + (edit ? "" : "disabled") + "></label>" +
      '<button class="b sm" onclick="scheduleSet(false)" ' + (edit ? "" : "disabled") + '>Save these hours</button><button class="b sm" onclick="scheduleSet(true)" ' + (edit ? "" : "disabled") + ">Read at any hour</button>" + '<button class="b sm' + (sc.followsCath ? " on" : "") + '" onclick="scheduleSet(\'cath\')" ' + (edit ? "" : "disabled") + ">Same hours as CAG · PTCA</button></div>" +
      '<p class="hint" style="margin-top:14px"><b>Google’s half-price queue.</b> ' + (st.queue && st.queue.on ? "On: the automatic runs (the night scan) send the waiting pages to Google as one batch job at half the price, and collect the answers when they are back — usually within minutes to a few hours, at most " + st.queue.hours + " h, after which the pages are read directly. Scan the inbox now always reads at once, at the full price." : "Off: every page is read at once, at the full price.") + "</p>" +
      '<div class="chips" style="margin-top:6px"><button class="ck' + (st.queue && st.queue.on ? " on" : "") + '" onclick="queueSet(true)" ' + (edit ? "" : "disabled") + '>Half-price queue on</button><button class="ck' + (st.queue && !st.queue.on ? " on" : "") + '" onclick="queueSet(false)" ' + (edit ? "" : "disabled") + ">Off — read everything at once</button></div>" +
      '<p class="hint" style="margin-top:14px"><b>Page images in Drive.</b> ' + (st.hkOn === false ? "Kept until this is turned on again." : "Kept for the latest " + (st.keep || 1500) + " checked cases; older ones are removed from Drive (the registry and what was read are never removed).") + "</p>" +
      '<div class="chips" style="margin-top:6px">' + [500, 1500, 3000, 6000].map(function (n) { return '<button class="ck' + (st.hkOn !== false && Number(st.keep) === n ? " on" : "") + '" onclick="housekeepSet(true,' + n + ')" ' + (edit ? "" : "disabled") + ">Keep " + n + "</button>"; }).join("") +
      '<button class="ck' + (st.hkOn === false ? " on" : "") + '" onclick="housekeepSet(false)" ' + (edit ? "" : "disabled") + ">Keep everything</button></div></div>";
  }
  out += '<div class="btns"><button class="b sm" onclick="go(\'log\')">Problem log</button></div>' +
    '<p class="hint" style="margin-top:14px">Echo pages of the CAG · PTCA · Echo scanner, release ' + APP_VERSION + " (echo.html with Echo.gs; deployed with the rest from GitHub). “Test connection” shows which release the sheet is running.</p>";
  return out;
}
function viewLog() {
  return '<div class="card"><div class="cardhead"><b>Problem log (this device, this session)</b></div>' +
    (S.log.length ? S.log.slice().reverse().map(function (l) { return '<p class="hint"><b>' + esc(l.t) + " · " + esc(l.what) + "</b> — " + esc(l.detail) + "</p>"; }).join("") : '<p class="hint">Nothing has gone wrong.</p>') + "</div>";
}

/* ============================================================
   14.21 — Back on every screen
   ============================================================
   Every redraw calls bkMark(), which asks bkWhere() what is on the screen. A new place becomes an entry of the
   browser's own history, so the Back button, the phone's Back and the swipe all do the same thing. An entry holds
   only what is needed to open the place again (bkGo); BK.mem adds the scroll and the open case while the page lives.
   A place marked `sub` (an opened case, a bill being checked) that closes onto the page it came from steps back
   instead of adding an entry, so Back never reopens what was just closed. */
const BK = { on: false, i: 0, w: null, prev: "", mem: {}, cur: null, hold: 0, wait: 0, repl: false };
function bkSt(w) { return { bk: BK.i, w: w, prev: BK.prev }; }
function bkSet(fn, w) { try { history[fn](bkSt(w), ""); } catch (e) {} }
function bkMark() {
  if (!BK.on || BK.hold || BK.wait) return;
  const w = bkWhere(); if (!w) return;
  if (!BK.w || BK.repl) { BK.repl = false; BK.w = w; BK.cur = bkKeep(); bkSet("replaceState", w); }
  else if (w.k === BK.w.k) { BK.w = w; BK.cur = bkKeep(); }
  else if (BK.w.sub && BK.i > 0 && w.k === BK.prev) {
    BK.w = w;                       // closed: one step back, and the page stays as it is drawn now
    BK.wait = setTimeout(function () { BK.wait = 0; bkMark(); bkPaint(); }, 1500);
    try { history.back(); } catch (e) {}
  } else {
    BK.mem[BK.i] = Object.assign({}, BK.cur, { y: window.scrollY });
    BK.prev = BK.w.k; BK.i++; BK.w = w; BK.cur = bkKeep();
    bkSet("pushState", w);
  }
  bkPaint();
}
/* opened from another page of the app (echo, ECG, films) in this tab */
function bkFromPage() {
  if (window.navigation && "canGoBack" in window.navigation) return window.navigation.canGoBack;
  try { const r = new URL(document.referrer); return r.origin === location.origin && r.pathname !== location.pathname && history.length > 1; } catch (e) { return false; }
}
/* opened by a link in a tab of its own: Back closes it, and the page it came from is still open */
function bkOwnTab() { try { return history.length === 1 && new URL(document.referrer).origin === location.origin; } catch (e) { return false; } }
function bkCan() { return !!BK.w && (BK.i > 0 || bkFromPage() || bkOwnTab() || BK.w.k !== bkHomeKey()); }
function bkBtn(cls) {
  return `<button type="button" class="${cls} bkbtn" onclick="bkBack()"${bkCan() ? "" : " hidden"}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg><span>Back</span></button>`;
}
function bkPaint() { const no = !bkCan(); document.querySelectorAll(".bkbtn").forEach(function (b) { b.hidden = no; }); }
function bkBack() {
  if (BK.wait) return;
  if (BK.i > 0) { history.back(); return; }
  if (!bkLeaveOk()) return;
  if (bkFromPage()) { history.back(); return; }
  const home = function () { BK.repl = true; bkHome(); BK.repl = false; };
  if (bkOwnTab()) { window.close(); setTimeout(home, 250); } else home();
}
/* a page opened by a link is the first place, not the list it is found through */
async function bkOpen(fn) {
  const n = BK.hold = (BK.n = (BK.n || 0) + 1);
  try { await fn(); } catch (e) { console.error(e); }
  if (BK.hold === n) { BK.hold = 0; BK.repl = true; bkMark(); }
}
async function bkShow(w, m) {
  const n = BK.hold = (BK.n = (BK.n || 0) + 1);
  try { await bkGo(w, m); } catch (e) { console.error(e); }
  if (BK.hold !== n) return;                      // Back was pressed again meanwhile
  BK.hold = 0;
  const now = bkWhere(), same = now && now.k === w.k;
  if (now) { BK.w = now; BK.cur = bkKeep(); if (!same) bkSet("replaceState", now); }   // the place is gone: the page shown takes its entry
  bkPaint();
  if (same) window.scrollTo(0, m.y || 0);
}
window.addEventListener("popstate", function (e) {
  if (!BK.on) return;
  const st = e.state, mine = !!(st && st.w);
  if (BK.wait) {
    clearTimeout(BK.wait); BK.wait = 0;
    if (mine) { BK.i = st.bk; BK.prev = st.prev; BK.w = st.w; } else bkSet("replaceState", BK.w);
    bkMark(); bkPaint(); return;
  }
  if (!mine) { bkSet("replaceState", BK.w); return; }       // the leftover entry of a closed photo
  if (st.bk === BK.i && st.w.k === BK.w.k) return;           // a photo or the camera was closed
  const back = BK.i - st.bk;
  if (back > 0 && bkCloseTop()) { history.go(back); return; }
  if (back && !bkLeaveOk()) { history.go(back); return; }
  BK.mem[BK.i] = Object.assign({}, BK.cur, { y: window.scrollY });
  BK.i = st.bk; BK.prev = st.prev; BK.w = st.w;
  bkShow(st.w, BK.mem[BK.i] || {});
});
document.addEventListener("input", function () { if (BK.on && !BK.hold && !BK.wait) BK.cur = bkKeep(); });
/* the first page: where the person was, when they come back from another page; otherwise the usual one */
function bkStart(usual) {
  const st = history.state, nav = ((performance.getEntriesByType ? performance.getEntriesByType("navigation") : []) || [])[0];
  try { history.scrollRestoration = "manual"; } catch (e) {}
  BK.on = true;
  if (st && st.w) { BK.i = st.bk; BK.prev = st.prev; }
  if (st && st.w && nav && nav.type === "back_forward") { BK.w = st.w; bkShow(st.w, {}); }
  else { BK.repl = true; usual(); }
}
/* ---- the places of this page ---- */
function bkWhere() {
  const s = S.step, c = S.cur;
  if (s === "review" && c) {
    const b = c.bk || (c.bk = c.source === "scan" ? { id: c.caseId } : c.source === "new" ? { hand: 1 } : { no: String(c.R.echoNo || "") });
    return { k: "review:" + (b.id || b.no || "new"), go: "review", b: b, sub: true };
  }
  return { k: s || "home", go: s || "home", sub: s === "log" };
}
function bkKeep() { return {}; }
async function bkGo(w) {
  S.navMore = false; S.cur = null;
  if (w.go === "review") {
    if (w.b.id) { S.step = "home"; render(); loadHome(false); await openCase(w.b.id); return; }
    S.step = "reports"; render(); if (!S.reg.list) loadReports();
    if (w.b.no) await openReport(w.b.no);
    return;
  }
  if (w.go === "reports") openReports();
  else if (w.go === "costs") openCosts();
  else if (w.go === "accuracy") openAccuracy();
  else if (w.go === "training") openTraining();
  else if (w.go === "home") goHome();
  else { S.step = w.go; render(); }
}
function bkLeaveOk() { return leaveOk(); }
function bkHome() { goHome(); }
function bkHomeKey() { return "home"; }
function bkCloseTop() { return false; }

/* ---------------- start ---------------- */
window.addEventListener("DOMContentLoaded", function () {
  loadLocal();
  bkStart(function () { if (S.step === "reports") openReports(); else { render(); loadHome(false); } });
  setTimeout(function () { loadShared(false); }, 1500);
  // the lists keep themselves fresh while the front screen is showing
  setInterval(function () { if (S.step === "home" && !document.hidden && !S.home.busy && !S.home.running && !S.home.opening && S.cfg.sheetUrl) loadHome(true); }, 60000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && S.step === "home") loadHome(false); });
});
window.addEventListener("beforeunload", function (ev) {
  const c = S.cur;
  if (!c || S.step !== "review" || !curDirty()) return;
  if (c.caseId && !c.saved) { draftKeep(c.caseId, c.R); return; }
  ev.preventDefault(); ev.returnValue = "";
});
// anything that throws inside a button's handler would otherwise fail silently and look like a dead button
window.addEventListener("error", function (ev) {
  try {
    const box = document.getElementById("crashbox");
    const msg = (ev.error && ev.error.message) || ev.message || "unknown error";
    const where = ((ev.error && ev.error.stack) || "").split("\n").slice(1, 3).join(" | ");
    if (box) { box.textContent = "Error: " + msg + "  " + where; box.style.display = "block"; }
    addLog("error", "script", msg + " " + where);
  } catch (e) {}
});
window.addEventListener("unhandledrejection", function (ev) { try { addLog("error", "promise", (ev.reason && ev.reason.message) || String(ev.reason)); } catch (e) {} });
</script>
</body>
</html>
