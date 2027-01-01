/* ============================================================
   14.29 - the angio review (site/review.html), a temporary page
   Reached by ?app=review. Several doctors watch the films of a set list of cases, write down what they see,
   and only then get the saved report and the AI's answer, and save a final answer. What they save is the
   answer key for testing or training the AI again. Nothing here changes a report in the registry.

   ACCESS: its own key, set on the page by someone with the edit key. Only a salted hash of it is kept, in the
   script's properties. Signing in gives a token bound to the reader's name; a new key ends all tokens.
   The key opens only the films in the list, never the registry or any other film, and no patient's name.

   "Angio review list": one row per case. "Angio review answers": one row per save, never overwritten; the
   last row of a reader, case and stage counts. Stages: first (before seeing the report; saved once), final, agreed.
   ============================================================ */
var REVIEW = (function () {
  var LIST = "Angio review list", ANS = "Angio review answers", HL = ["Study", "Film", "Cath no.", "Group", "Readers", "Data"];
  var SEG = ["left_main", "prox_lad", "mid_lad", "dist_lad", "diag", "ramus", "prox_lcx", "mid_lcx", "dist_lcx", "om", "prox_rca", "mid_rca", "dist_rca", "pda", "plv"];
  var HA = ["Saved at", "Reader", "Study", "Film", "Stage", "Dominance", "Quality"].concat(SEG, ["Report needs correcting", "Second opinion", "Note", "LAD type", "LCx size", "RCA size", "Findings", "Details"]);   // 14.30: the last five
  var TAGS = ["Plaque", "Discrete", "Diffuse", "Calcific", "Thrombus", "Dissection", "Ostial", "Bifurcation", "Ectasia"], SIZE = ["Small", "Moderate", "Major"], NUM = { diag: "D", om: "OM" };
  var VAL = /^(NS|(0|10|30|40|50|60|70|80|90|95|99|100)S?)$/;                              // 10 = plaque under 30%; S = stent
  var DAYS = 30, TRIES = 20, WAIT = 600, CLAIM = 5400;
  var REPORT = ["CAG No", "Date", "Age", "Sex", "Dominance", "Vessel disease", "Final diagnosis", "Plan", "Diagram differences", "Grafts"];
  var VESSELS = ["LM", "LAD", "D1", "Ramus", "LCx", "OM", "RCA", "PDA", "PLV"];

  function P() { return PropertiesService.getScriptProperties(); }
  function hex_(t) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join(""); }
  function str_(v, n) { return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n); }
  function safe_(v, n) { return str_(v, n).replace(/^[=+\-@]/, "'$&"); }
  function alone_(fn) { var l = LockService.getDocumentLock(); if (!l.tryLock(20000)) throw new Error("someone else is saving, try again"); try { return fn(); } finally { try { SpreadsheetApp.flush(); } catch (e) {} l.releaseLock(); } }

  /* ---------- the key and the token ---------- */
  function hash_(key, salt) { return hex_("angio review|" + salt + "|" + key); }
  function open_() { return !!P().getProperty("REVIEW_KEY_HASH"); }
  function right_(key) { var h = String(P().getProperty("REVIEW_KEY_HASH") || "").split(":"); return h.length === 2 && !!key && hash_(String(key), h[0]) === h[1]; }
  function sig_(name, exp) { var s = P().getProperty("REVIEW_SECRET"); return hex_(s + hex_(s + "|" + name + "|" + exp + "|" + P().getProperty("REVIEW_KEY_HASH"))); }
  function who_(req) {
    if (!open_()) throw new Error("the review is closed");
    var t = String(req.tok || "").split("~"), name = ""; try { name = decodeURIComponent(t[0]); } catch (e) {}
    if (t.length !== 3 || !name || !(Number(t[1]) > Date.now()) || sig_(name, t[1]) !== t[2]) throw new Error("sign in again");
    return name;
  }
  function in_(req) {
    if (!open_()) return { open: false };
    if (!req.rkey) return { open: true };
    var c = CacheService.getScriptCache(), bad = Number(c.get("REV_BAD") || 0);
    if (bad >= TRIES) throw new Error("too many wrong keys; wait ten minutes");        // those already signed in go on
    if (!right_(req.rkey)) { c.put("REV_BAD", String(bad + 1), WAIT); throw new Error("this key is not right"); }
    var names = readers_(answers_()); if (!req.name) return { open: true, readers: names };
    var n = str_(req.name, 40).replace(/[~=+@]/g, ""); if (n.length < 3) throw new Error("write your name");
    names.forEach(function (x) { if (x.toLowerCase() === n.toLowerCase()) n = x; });
    var exp = String(Date.now() + DAYS * 86400000); return { open: true, name: n, tok: encodeURIComponent(n).replace(/~/g, "") + "~" + exp + "~" + sig_(n, exp) };
  }

  /* ---------- the two tabs ---------- */
  function vals_(name, head) { var sh = name === ANS ? tab_() : sheet(name, head), n = sh.getLastRow(); return n > 1 ? sh.getRange(2, 1, n - 1, head.length).getValues() : []; }
  function items_() { return vals_(LIST, HL).map(function (r, i) { var d = {}; try { d = JSON.parse(r[5]) || {}; } catch (e) {} return { at: i, study: String(r[0]), film: String(r[1]).replace(/^'/, ""), need: Number(r[4]) || 1, rep: d.rep || {}, ai: d.ai || {}, hide: d.hide || [] }; }).filter(function (x) { return x.study; }); }
  /* the tab as 14.29 made it gets the new columns' names */
  function tab_() { var sh = sheet(ANS, HA), w = sh.getLastColumn(); if (w < HA.length) { ensureCols(sh, HA.length); sh.getRange(1, w + 1, 1, HA.length - w).setValues([HA.slice(w)]); } return sh; }
  function one_(L, v) { return L.indexOf(v) >= 0 ? v : ""; }
  function mark_(x) { x = x || {}; return { t: TAGS.filter(function (t) { return Array.isArray(x.t) && x.t.indexOf(t) >= 0; }), z: one_(SIZE, x.z) }; }
  /* lesion details, vessel sizes and numbered branches. A branch group's column holds its worst branch */
  function more_(a) {
    var m = { lad: one_(["I", "II", "III"], a.lad), lcx: one_(SIZE, a.lcx), rca: one_(SIZE, a.rca), d: {}, br: {} };
    SEG.forEach(function (s) { if (NUM[s]) return; var x = mark_((a.d || {})[s]); if (x.t.length || x.z) m.d[s] = x; });
    Object.keys(NUM).forEach(function (s) {
      var L = (a.br || {})[s]; if (!Array.isArray(L) || !L.length) return; var seen = {};
      m.br[s] = L.slice(0, 6).map(function (x) { var n = String(x.n); if (!/^[1-6]$/.test(n) || seen[n]) throw new Error("give each " + (s === "om" ? "OM" : "diagonal") + " its own number"); seen[n] = 1; if (!VAL.test(String(x.v))) throw new Error("fill in every segment"); var k = mark_(x); return { n: n, v: String(x.v), t: k.t, z: k.z }; });
    });
    return m;
  }
  function worst_(L) { return L.map(function (x) { return x.v; }).sort(function (a, b) { return (b === "NS" ? -1 : parseInt(b, 10)) - (a === "NS" ? -1 : parseInt(a, 10)); })[0]; }
  function words_(g, m) {
    var say = function (name, v, k) { k = k || { t: [], z: "" }; var st = /\dS$/.test(v), n = parseInt(v, 10), t = (st ? ["stent"] : []).concat(k.t.map(function (x) { return x.toLowerCase(); }), k.z ? [k.z.toLowerCase() + " vessel"] : []); return v === "0" && !t.length ? "" : name + " " + (v === "NS" ? "not seen" : n === 0 ? (st ? "open" : "no narrowing") : n === 10 ? "plaque under 30%" : n + "%") + (t.length ? " (" + t.join(", ") + ")" : ""); }, o = [];
    SEG.forEach(function (s) { if (m.br[s]) m.br[s].forEach(function (x) { o.push(say(NUM[s] + x.n, x.v, x)); }); else o.push(say(s.replace("_", " "), g[s], m.d[s])); });
    return o.filter(String).join("; ") || "normal";
  }
  function answers_() {
    return vals_(ANS, HA).map(function (r) {
      var o = { at: cell(r[0]), by: String(r[1]), study: String(r[2]), stage: String(r[4]), dom: String(r[5]), q: String(r[6]), seg: {}, fix: !!r[7 + SEG.length], two: !!r[8 + SEG.length], note: String(r[9 + SEG.length] || ""), more: {} }; try { o.more = JSON.parse(r[HA.length - 1] || "{}") || {}; } catch (e) {}
      SEG.forEach(function (s, i) { o.seg[s] = String(r[7 + i]).replace(/^'/, ""); }); return o;
    });
  }
  function readers_(A) { var o = {}; A.forEach(function (a) { o[a.by] = 1; }); return Object.keys(o).sort(); }
  /* the last save of each reader, per case and stage */
  function last_(A) { var o = {}; A.forEach(function (a) { var s = o[a.study] = o[a.study] || { first: {}, final: {}, agreed: null }; if (a.stage === "agreed") s.agreed = a; else if (s[a.stage]) s[a.stage][a.by] = a; }); return o; }
  function sign_(seg, v) { var n = parseInt(v, 10); return n >= (seg === "left_main" ? 50 : 70); }
  function differ_(a, b) { return a.dom !== b.dom || SEG.some(function (s) { return a.seg[s] !== "NS" && b.seg[s] !== "NS" && sign_(s, a.seg[s]) !== sign_(s, b.seg[s]); }); }
  function state1_(it, L) {
    var s = L[it.study] || { first: {}, final: {}, agreed: null }, fin = Object.keys(s.final).map(function (k) { return s.final[k]; }), need = it.need;
    if (fin.some(function (x) { return x.two; })) need = Math.max(need, 2);
    var dif = false; for (var i = 1; i < fin.length; i++) if (differ_(fin[0], fin[i])) dif = true;
    return { s: s, need: need, n: Object.keys(s.first).length, fin: fin, differ: dif && !s.agreed };
  }
  function item_(study) { var x = items_().filter(function (i) { return i.study === String(study || ""); })[0]; if (!x) throw new Error("this case is not in the review"); return x; }

  function list_(req) {
    var me = who_(req), I = items_(), L = last_(answers_()), c = CacheService.getScriptCache(), ids = {}; I.forEach(function (x) { ids[x.film] = 1; });
    var here = FILMS._loaded(ids), done = 0, needs = 0, by = {}, mine = [], differ = [], can = [], whole = 0, taken = I.length ? c.getAll(I.map(function (x) { return "REV_C_" + x.study; })) : {};
    I.forEach(function (x) {
      var t = state1_(x, L), f = here[x.film], ok = !!(f && f.n && f.here + f.bad >= f.n && f.here); if (ok) whole++;
      needs += t.need; done += Math.min(t.need, t.fin.length); t.fin.forEach(function (a) { by[a.by] = (by[a.by] || 0) + 1; });
      if (t.s.first[me]) mine.push({ study: x.study, final: !!t.s.final[me], at: (t.s.final[me] || t.s.first[me]).at });
      else if (t.n < t.need) { var h = taken["REV_C_" + x.study]; if (!h || h === me) can.push({ study: x.study, ok: ok, n: t.n, at: x.at, mine: h === me }); }
      if (t.differ) differ.push({ study: x.study, by: t.fin.map(function (a) { return a.by; }) });
    });
    can.sort(function (a, b) { return b.ok - a.ok || b.mine - a.mine || a.n - b.n || a.at - b.at; });                 // films that are here first
    mine.sort(function (a, b) { return a.final - b.final || (a.at < b.at ? 1 : -1); });
    return { me: me, cases: I.length, whole: whole, needs: needs, done: done, by: by, mine: mine, differ: differ, left: can.length, next: can.length ? can[0].study : "", ready: can.length ? can[0].ok : false };
  }

  /* the report as saved, without the patient's name */
  function report_(film) {
    var tabs = SpreadsheetApp.getActiveSpreadsheet().getSheets().filter(function (s) { return /^CAG \d{4}$/.test(s.getName()) && s.getLastRow() > 1; });
    for (var i = 0; i < tabs.length; i++) {
      var sh = tabs[i], head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String), c = head.indexOf("Films"); if (c < 0) continue;
      var v = sh.getRange(2, c + 1, sh.getLastRow() - 1, 1).getValues();
      for (var r = 0; r < v.length; r++) if (String(v[r][0]).indexOf(film) >= 0) {
        var row = sh.getRange(r + 2, 1, 1, head.length).getValues()[0], g = function (h) { var k = head.indexOf(h); return k < 0 ? "" : cell(row[k]).replace(/^(\d{4}-\d\d-\d\d) \d\d:\d\d:\d\d$/, "$1").slice(0, 600); }, o = { f: [], v: [], img: g("Diagram image") };
        REPORT.forEach(function (h) { var t = g(h); if (t) o.f.push([h, t]); });
        VESSELS.forEach(function (h) { var t = [g(h + " lesion detail"), g(h + " notes")].filter(String).join(". "); if (t) o.v.push([h, t]); });
        return o;
      }
    }
    return null;
  }
  function view_(x) { return x && { by: x.by, at: x.at, dom: x.dom, q: x.q, seg: x.seg, fix: x.fix, two: x.two, note: x.note, lad: x.more.lad || "", lcx: x.more.lcx || "", rca: x.more.rca || "", d: x.more.d || {}, br: x.more.br || {} }; }
  function case_(req) {
    var me = who_(req), x = item_(req.study), t = state1_(x, last_(answers_())), a = t.s.first[me], agree = !!req.agree && t.fin.length > 1;
    var o = { study: x.study, runs: FILMS._bare(x.film).filter(function (r) { return x.hide.indexOf(r.n) < 0; }), first: view_(a) || null, final: view_(t.s.final[me]) || null };
    if (a || agree) { var p = report_(x.film); if (p) p.img = !!p.img; o.report = p; o.rep = x.rep; o.ai = x.ai; }                    // never before the reader's own answer
    if (agree) { o.both = t.fin.map(view_); o.agreed = view_(t.s.agreed) || null; }
    if (!a && !agree) CacheService.getScriptCache().put("REV_C_" + x.study, me, CLAIM);
    return o;
  }
  function save_(req) {
    var me = who_(req), x = item_(req.study), stage = String(req.stage), a = req.ans || {}, g = Object.assign({}, a.seg || {}), m = more_(a); Object.keys(m.br).forEach(function (s) { g[s] = worst_(m.br[s]); });
    if (["first", "final", "agreed"].indexOf(stage) < 0) throw new Error("unknown stage");
    if (["Right", "Left", "Co-dominant", "Cannot say"].indexOf(a.dom) < 0) throw new Error("choose the dominance");
    if (["Good", "Fair", "Poor"].indexOf(a.q) < 0) throw new Error("choose the film quality");
    SEG.forEach(function (s) { if (!VAL.test(String(g[s]))) throw new Error("fill in every segment"); });
    return alone_(function () {
      var t = state1_(x, last_(answers_()));
      if (stage === "first" && t.s.first[me]) throw new Error("your first reading is already saved");
      if (stage === "final" && !t.s.first[me]) throw new Error("save your own reading first");
      if (stage === "agreed" && t.fin.length < 2) throw new Error("two readings are needed first");
      var sh = tab_(), at = sh.getLastRow() + 1, row = [cell(new Date()), safe_(me, 40), x.study, x.film, stage, a.dom, a.q].concat(SEG.map(function (s) { return String(g[s]); }), [a.fix ? "yes" : "", a.two && stage === "final" ? "yes" : "", safe_(a.note, 1000), m.lad, m.lcx, m.rca, words_(g, m), JSON.stringify(m)]);
      if (at > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 200);
      sh.getRange(at, 1, 1, HA.length).setNumberFormat("@").setValues([row]); return { saved: true };
    });
  }
  function diagram_(req) {
    var me = who_(req), x = item_(req.study), t = state1_(x, last_(answers_())); if (!t.s.first[me] && !(t.fin.length > 1)) throw new Error("save your own reading first");
    var p = report_(x.film), m = /[-\w]{25,}/.exec(p && p.img || ""); if (!m) throw new Error("no diagram is saved for this case");
    var b = DriveApp.getFileById(m[0]).getBlob(), k = b.getContentType(); if (!/^image\/(jpeg|png|webp)$/.test(k)) throw new Error("the diagram is not a picture");
    return { mime: k, b64: Utilities.base64Encode(b.getBytes()) };
  }
  function film_(fn) { return function (req) { who_(req); return fn({ film: item_(req.study).film, k: String(req.k || "") }); }; }

  /* ---------- set-up, by someone with the edit key ---------- */
  function setup_(req) {
    var key = String(req.rkey || ""), L = req.items;
    if (key && key.length < 8) throw new Error("the key needs at least 8 characters");
    if (!key && !open_()) throw new Error("write the key for the review");
    if (L && (!Array.isArray(L) || !L.length || L.length > 300 || L.some(function (x) { return !/^S\d{3,4}$/.test(x.study) || !/^[0-9a-f]{20}$/.test(x.film); }))) throw new Error("this is not a review list");
    if (!L && !items_().length) throw new Error("choose the review list file");
    return alone_(function () {
      if (L) {
        var sh = sheet(LIST, HL), n = sh.getLastRow(); if (n > 1) sh.getRange(2, 1, n - 1, HL.length).clearContent();
        if (sh.getMaxRows() < L.length + 1) sh.insertRowsAfter(sh.getMaxRows(), L.length + 1 - sh.getMaxRows());
        sh.getRange(2, 1, L.length, HL.length).setNumberFormat("@").setValues(L.map(function (x) { return [x.study, x.film, safe_(x.no, 40), safe_(x.group, 60), x.need === 2 ? "2" : "1", JSON.stringify({ rep: x.rep || {}, ai: x.ai || {}, hide: x.hide || [] })]; }));
      }
      if (!P().getProperty("REVIEW_SECRET")) P().setProperty("REVIEW_SECRET", Utilities.getUuid() + Utilities.getUuid());
      if (key) { var salt = Utilities.getUuid(); P().setProperty("REVIEW_KEY_HASH", salt + ":" + hash_(key, salt)); CacheService.getScriptCache().remove("REV_BAD"); }
      P().setProperty("REVIEW_FILMS", items_().map(function (x) { return x.film; }).join(",")); FILMS._nudge(); return status_();
    });
  }
  /* closes the page and lets the videos go; the answers stay */
  function end_() { P().deleteProperty("REVIEW_KEY_HASH"); P().deleteProperty("REVIEW_FILMS"); return status_(); }
  function status_() { return { open: open_(), cases: items_().length, answers: Math.max(0, sheet(ANS, HA).getLastRow() - 1) }; }
  function pins() { var o = {}; String(P().getProperty("REVIEW_FILMS") || "").split(",").forEach(function (x) { if (x) o[x] = 1; }); return o; }

  function handle(e) {
    var req = {}; try { req = JSON.parse(e.postData.contents) || {}; } catch (err) { return out({ ok: false, error: "bad request" }); }
    try {
      var a = String(req.action || ""), own = { revSetup: setup_, revEnd: end_, revStatus: status_ }, page = { revIn: in_, revList: list_, revCase: case_, revSave: save_, revDiagram: diagram_, revAsk: film_(FILMS._ask), revState: film_(FILMS._state), revRun: film_(FILMS._run) }, has = function (o) { return Object.prototype.hasOwnProperty.call(o, a); };
      if (has(own)) { if (!PropertiesService.getScriptProperties().getProperty("EDIT_KEY") || !editAllowed(req.key)) return out({ ok: false, error: "needs the edit key" }); return out(Object.assign({ ok: true }, own[a](req))); }
      if (has(page)) return out(Object.assign({ ok: true }, page[a](req)));
      return out({ ok: false, error: "unknown review action " + a });
    } catch (err) { return out({ ok: false, error: String(err && err.message || err) }); }
  }
  return { handle: handle, pins: pins };
})();
function reviewPins_() { return REVIEW.pins(); }
function reviewRoute_(e) { return !!(e && e.parameter && e.parameter.app === "review"); }
function reviewHandle_(e) { return REVIEW.handle(e); }
