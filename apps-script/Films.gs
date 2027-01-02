/* ============================================================
   14.17 - the Cath lab's films (site/films.html, films/pc/FilmKeeper.ps1)
   Reached by ?app=films on the same web-app URL. Code.gs only keeps and lists the "Films" column.

   The program on the Cath lab PC copies each case's films to the hard drive and lists every case here (one
   row per study in the "Films" tab). 14.18: small videos are kept in Drive only for the KEEP newest cases;
   opening an older one asks the PC for it (it looks every 20 seconds), and the runs come in one by one.
   Videos of older cases are deleted by themselves KEEP_ASKED after they were last opened. Only these small
   videos are ever deleted, never a film: the originals are on the PC and its hard drive.
   Videos are in the private Drive folder "Cath lab films", never shared by link: the page asks this script.

   MATCHING, worked out afresh from the registry each time, so a corrected number or name moves the link. 14.26: no single thing
   decides; the cath number, the AP number, the date, the kind (PTCA or CAG), age, sex and name are weighed together (pts_):
     clearly one patient, and nobody else near it             -> linked
     something fits, but not enough                           -> "check": a person decides on the Films page
     nothing fits                                             -> "no case yet"
   A number alone never links a film (numbers misread in the registry led to other patients), nor does a name alone. But a
   number with its date, age and sex carries a name that is written differently (the ration card's name at the PTCA).
   The link in the case's "Films" column names the film, not the row, so it stays right when rows move.

   ACCESS: the app needs the edit key. The PC holds no key: it has its own token, good for sending films
   only, and works once a person with the edit key has allowed it on the Films page.
   ============================================================ */
var FILM_COL = "Films";
var FILMS = (function () {
  var TAB = "Films", FOLDER = "Cath lab films", DAY = 86400000, KEEP = 30, KEEP_ASKED = 7 * DAY, KEEP_FREE = 3e9, MAX_B64 = 36000000;
  var HEAD = ["Film ID", "Folder on the PC", "Cath ID on film", "Name on film", "Age/sex", "Film date", "Runs", "Videos", "Size MB", "Copied to hard drive", "Status", "Case", "Set by hand", "Set by", "Received", "Runs (data)", "Drive folder", "Opened"];
  var C = {}; HEAD.forEach(function (h, i) { C[h] = i; });
  function props_() { return PropertiesService.getScriptProperties(); }
  function str_(v, n) { return String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n); }
  function safe_(v, n) { return str_(v, n).replace(/^[=+\-@]/, "'$&"); }          // text only: never a formula
  function id_(v) { v = String(v || ""); if (!/^[0-9a-f]{20}$/.test(v)) throw new Error("bad film id"); return v; }
  function gen_() { return props_().getProperty("FILM_GEN") || "0"; }
  function bump_() { props_().setProperty("FILM_GEN", String(Date.now()) + Math.floor(Math.random() * 1000)); }

  /* ---------- the PC ---------- */
  function hash_(token) {
    token = String(token || ""); if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("bad token");
    return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8).map(function (b) { return ("0" + ((b + 256) % 256).toString(16)).slice(-2); }).join("");
  }
  function pcs_() { try { return JSON.parse(props_().getProperty("FILM_PCS") || "{}") || {}; } catch (e) { return {}; } }
  function savePcs_(o) { props_().setProperty("FILM_PCS", JSON.stringify(o)); }
  function allowed_(req) { var p = pcs_()[hash_(req.token)]; if (!p || !p.ok) throw new Error("this PC is not allowed yet"); return p; }
  function ping_(req) {
    var h = hash_(req.token), o = pcs_(), now = Date.now(), p = o[h], i = req.info || null;
    if (!p) {
      var pend = Object.keys(o).filter(function (k) { return !o[k].ok; }).sort(function (a, b) { return o[a].t - o[b].t; });
      while (pend.length >= 4) delete o[pend.shift()];                               // strangers cannot fill the list
      p = o[h] = { pc: str_(req.pc, 40), ok: false };
    }
    p.t = now;
    if (i) {
      var n = function (x) { return Math.max(-1, Math.min(999999, Number(x) || 0)); };
      p.i = { v: n(i.v), cases: n(i.cases), toCopy: n(i.toCopy), toSend: n(i.toSend), toList: n(i.toList), freeGB: n(i.freeGB), failed: n(i.failed), drive: /^(ok|full|absent)$/.test(i.drive) ? i.drive : "" };
      var g = i.guard;                                                                 // 14.23: the disk watch and the viewer's backup
      if (g && typeof g === "object") p.i.g = { seen: g.seen === true, bad: n(g.bad), badDrive: n(g.badDrive), badAt: str_(g.badAt, 20), stops: n(g.stops), stopAt: str_(g.stopAt, 20), spared: n(g.spared), sparedWas: n(g.sparedWas),
        backup: g.backup === true, hrs: n(g.backupHrs), why: str_(g.backupWhy, 160), mb: n(g.backupMB) };
    }
    savePcs_(o);
    if (!p.ok) return { allowed: false, code: h.slice(0, 6) };
    if (req.later === true) return { allowed: true, driveFull: full_(), tidy: true };                    // 14.33: this PC asks for the matching by itself, and does not wait for it
    match_all_();
    return { allowed: true, driveFull: full_() };
  }
  /* the long part: links films and ECGs to cases and keeps the report pages' lists ready. It can take longer than a PC waits for an answer */
  function match_all_() {
    try { relink_(false); } catch (e) { /* the links are tried again at the next sign of life */ }
    if (typeof patientWarm_ === "function") patientWarm_();                                              // 14.24
  }
  function tidy_(req) {
    allowed_(req);
    var c = CacheService.getScriptCache(); if (c.get("FILM_TIDY")) return { busy: true };
    c.put("FILM_TIDY", "1", 360); try { match_all_(); } finally { c.remove("FILM_TIDY"); } return {};
  }
  function pcSet_(req) {
    var o = pcs_(), k = Object.keys(o).filter(function (h) { return h.slice(0, 6) === String(req.code || ""); })[0];
    if (!k) throw new Error("that PC is no longer in the list");
    if (req.allow) o[k].ok = true; else delete o[k];
    savePcs_(o); return { pcs: pcList_() };
  }
  function seen_(h, p) { return Math.max(p.t || 0, Number(CacheService.getScriptCache().get("FILM_SEEN_" + h.slice(0, 12))) || 0); }
  function pcList_() { var o = pcs_(), now = Date.now(); return Object.keys(o).map(function (h) { var min = Math.round((now - seen_(h, o[h])) / 60000); return { code: h.slice(0, 6), pc: o[h].pc, ok: !!o[h].ok, min: min, i: o[h].i || null, warn: o[h].ok ? warn_(o[h], min, now) : [] }; }); }
  /* 14.23: what is wrong with a PC, in words; sev 2 = act now. The backup's age counts on from the last report */
  function warn_(p, min, now) {
    var i = p.i || {}, g = i.g, w = [], add = function (sev, t) { w.push({ sev: sev, t: t }); }, times = function (k) { return k === 1 ? "once" : k + " times"; };
    var on = function (t) { var d = new Date(t); return t && !isNaN(d.getTime()) ? Utilities.formatDate(d, "Asia/Kolkata", "dd/MM/yyyy HH:mm") : ""; };
    if (min > 90) add(2, "No sign of life since " + (min < 2880 ? Math.round(min / 60) + " h" : Math.round(min / 1440) + " days") + ". Is the PC on and signed in? On it, open Check.");
    if (i.drive === "absent") add(2, "The hard drive is not connected. Films are not being copied or backed up.");
    if (i.drive === "full") add(2, "The hard drive is full. Films are not being copied.");
    if (!g) return w;
    if (g.bad > 0) add(2, "This PC's own disk had " + g.bad + (g.bad === 1 ? " error" : " errors") + " in the last 7 days" + (on(g.badAt) ? ", the last on " + on(g.badAt) : "") + ". Have the disk copied and replaced.");
    if (g.badDrive > 0) add(2, "The hard drive with the copies had " + g.badDrive + (g.badDrive === 1 ? " error" : " errors") + " in the last 7 days. Have it checked.");
    if (g.sparedWas >= 0 && g.spared > g.sparedWas) add(2, "Damaged blocks on this PC's own disk rose from " + g.sparedWas + " to " + g.spared + " within a week.");
    if (g.backup) {
      var hrs = g.hrs < 0 ? -1 : g.hrs + (now - p.t) / 3600000, why = g.why ? " Reason: " + g.why + "." : "";
      if (hrs < 0) add(2, "The film viewer's database has not been backed up yet." + why); else if (hrs > 48) add(2, "The film viewer's last backup is " + Math.round(hrs / 24) + " days old." + why); else if (g.why) add(1, "The film viewer's last backup had a problem." + why);
    }
    if (g.stops > 0) add(1, "This PC stopped without a proper shutdown " + times(g.stops) + " in the last 7 days" + (on(g.stopAt) ? ", the last on " + on(g.stopAt) : "") + ". Use Start, then Shut down.");
    if (!g.seen) add(1, "The disk's state could not be read on this PC.");
    return w;
  }
  /* for the app's menu: how many things need someone at the Cath lab PC now */
  function alerts_() { var w = []; pcList_().forEach(function (p) { p.warn.forEach(function (x) { if (x.sev > 1) w.push(x.t); }); }); return { n: w.length, warn: w }; }
  /* every 20 seconds: has someone opened an older case? Kept as light as it can be */
  function poll_(req) {
    var h = hash_(req.token), p = pcs_()[h]; if (!p || !p.ok) return { allowed: false };
    CacheService.getScriptCache().put("FILM_SEEN_" + h.slice(0, 12), String(Date.now()), 21600);
    return { allowed: true, q: props_().getProperty("FILM_ASKED") || "0" };
  }
  function free_() { try { var l = DriveApp.getStorageLimit(); return l > 0 ? l - DriveApp.getStorageUsed() : -1; } catch (e) { return -1; } }
  function full_() { var f = free_(); return f >= 0 && f < KEEP_FREE; }

  /* ---------- the tab ---------- */
  function rows_() {
    var sh = sheet(TAB, HEAD), n = sh.getLastRow(), w = sh.getLastColumn();
    if (w < HEAD.length) { ensureCols(sh, HEAD.length); sh.getRange(1, w + 1, 1, HEAD.length - w).setValues([HEAD.slice(w)]); }   // the tab as 14.17 made it
    return { sh: sh, v: n > 1 ? sh.getRange(2, 1, n - 1, HEAD.length).getValues() : [] };
  }
  function runs_(r) { try { return JSON.parse(String(r[C["Runs (data)"]] || "[]")) || []; } catch (e) { return []; } }
  /* one writer of a film's runs at a time (not the lock that saves cases) */
  function alone_(fn) { var l = LockService.getDocumentLock(); if (!l.tryLock(20000)) throw new Error("the films list is busy, try again"); try { return fn(); } finally { try { SpreadsheetApp.flush(); } catch (e) {} l.releaseLock(); } }
  function put_(R, at, runs) {
    R.sh.getRange(at + 2, C["Runs (data)"] + 1).setValue(JSON.stringify(runs));
    R.sh.getRange(at + 2, C.Videos + 1).setValue(runs.filter(function (x) { return x.f; }).length);
  }
  /* one film without reading the whole tab: the wait for a run depends on it */
  function one_(id) {
    var sh = sheet(TAB, HEAD), n = sh.getLastRow() - 1, ids = n > 0 ? sh.getRange(2, 1, n, 1).getValues() : [], R = { sh: sh, v: [], at: -1 };
    for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) { R.at = i; R.v[i] = sh.getRange(i + 2, 1, 1, HEAD.length).getValues()[0]; break; }
    return R;
  }
  function find_(R, id) { for (var i = 0; i < R.v.length; i++) if (String(R.v[i][0]) === id) return i; return -1; }

  /* what the technician typed: "TESTA PATIENT  M/49^^^^", "CATH/9101/AP-501/2026" */
  function person_(name, age, sex) {
    var s = String(name || "").replace(/\^/g, " ").toUpperCase(), a = "", x = "", m;
    if ((m = /\b([MF])\s*[\/\-]\s*(\d{1,3})\b/.exec(s))) { x = m[1]; a = m[2]; } else if ((m = /\b(\d{1,3})\s*(?:Y|YRS?)?\s*[\/\-]\s*([MF])\b/.exec(s))) { a = m[1]; x = m[2]; }
    if (m) s = s.replace(m[0], " ");
    if (!a && (m = /^0*(\d{1,3})Y?$/.exec(String(age || "").trim()))) a = m[1];
    if (!x && /^[MF]/i.test(String(sex || ""))) x = String(sex).charAt(0).toUpperCase();
    return { name: str_(s.replace(/[^A-Z .']/g, " "), 60), age: a, sex: x };
  }
  function number_(pid, folder, date) {
    var fy = /^(\d{4})/.exec(String(date || "")), y0 = fy ? fy[1] : "";
    var one = function (t) {
      t = String(t || "").toUpperCase(); if (/CHECK/.test(t) || !/^\s*C[A-Z]*TH?[A-Z]*\W*|^\s*\d{2,4}[\W_]/.test(t)) return null;
      var ap = /AP\D{0,3}(\d{1,5})/.exec(t), rest = t.replace(/AP\D{0,3}\d{1,5}/, " ").replace(/PART\W*\d+/, " ").replace(/PPM\W*\d+/, " ");
      var d = rest.match(/\d+/g) || []; if (!d.length || d[0].length > 4) return null;
      var y = "", l = d.length > 1 ? d[d.length - 1] : ""; if (/^20\d\d$/.test(l)) y = l; else if (/^\d\d$/.test(l)) y = "20" + l;
      if (!y || (y0 && Math.abs(Number(y) - Number(y0)) > 1) || (y0 && Number(y) > Number(y0))) y = y0;   // "9417/2027" on a film of 2026
      return { n: String(Number(d[0])), y: y, ap: ap ? String(Number(ap[1])) : "" };
    };
    return one(pid) || one(folder);
  }
  function day_(v) {
    var s = String(v == null ? "" : v).trim(), m, y, mo, d;
    if ((m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; if (y < 100) y += 2000; }
    else return 0;
    return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? Date.UTC(y, mo - 1, d) : 0;
  }

  /* ---------- names ---------- */
  var DROP = { MR: 1, MRS: 1, MS: 1, MISS: 1, SMT: 1, SHRI: 1, DR: 1, MD: 1, MOHD: 1 };
  function words_(n) { return String(n || "").toUpperCase().replace(/[^A-Z ]+/g, " ").split(/\s+/).filter(function (w) { return w && !DROP[w]; }); }
  function near_(a, b) {
    if (a === b) return 1; var n = a.length, m = b.length; if (!n || !m) return 0;
    var p = [], c, i, j; for (j = 0; j <= m; j++) p[j] = j;
    for (i = 1; i <= n; i++) { c = [i]; for (j = 1; j <= m; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1)); p = c; }
    return 1 - p[m] / Math.max(n, m);
  }
  /* 0 to 1. Word order does not matter; one shared word out of a longer name is worth 0.6 at most */
  function alike_(A, B) {
    if (!A.length || !B.length) return 0;
    var s = near_(A.join(""), B.join("")), S = A.length <= B.length ? A : B, L = (S === A ? B : A).slice(), hit = 0, sum = 0;
    S.forEach(function (w) { var at = -1, best = 0.74; L.forEach(function (u, i) { var q = near_(w, u); if (q > best && (w.length > 2 || q === 1)) { best = q; at = i; } }); if (at >= 0) { L.splice(at, 1); hit++; sum += best; } });
    if (hit === S.length && hit >= 2) s = Math.max(s, sum / hit * 0.95);
    else if (hit) s = Math.max(s, 0.6);
    return s;
  }
  function ageOk_(a, b, by) { a = parseInt(a, 10); b = parseInt(b, 10); return a > 0 && b > 0 ? Math.abs(a - b) <= by : null; }

  /* ---------- the registry's cases, and which films are theirs ---------- */
  function cases_(list) {
    return (list || listCases()).map(function (c) {
      var ty = /^(?:CAG|PTCA) (\d{4})!/.exec(c.id), y = ty ? ty[1] : c.year || "", num = null, cag = cagParse_(c.cagNo), m;
      if (c.ptype === "PTCA") { if ((m = /^\s*(\d{1,5})\s*\W?\s*AP/i.exec(String(c.ptcaNo || "")))) num = { n: String(Number(m[1])), y: y }; }
      else if (cag) num = { n: cag.n, y: cag.y || y };
      return { id: c.id, type: c.ptype, name: c.name, w: words_(c.name), age: c.age, sex: c.sex, no: c.ptype === "PTCA" ? c.ptcaNo || c.cagNo : c.cagNo, date: c.date, day: day_(c.date), num: num, cag: cag ? cag.n + "/" + (cag.y || y) : "" };
    });
  }
  function info_(c) { return { id: c.id, type: c.type, no: c.no, name: c.name, age: c.age, sex: c.sex, date: c.date }; }
  function film_(r) {
    var hand = null; try { hand = JSON.parse(String(r[C["Set by hand"]] || "null")); } catch (e) {}
    var as = String(r[C["Age/sex"]] || "").split("/"), runs = runs_(r), date = cell(r[C["Film date"]]).slice(0, 10);
    return { id: String(r[0]), folder: String(r[1]), pid: String(r[2]), name: String(r[3]), w: words_(r[3]), age: as[0] || "", sex: as[1] || "", date: date, day: day_(date),
      num: number_(r[2], r[1], date), hand: hand, runs: runs, videos: runs.filter(function (x) { return x.f; }).length, copied: !!r[C["Copied to hard drive"]] };
  }
  /* ---------- what speaks for a film being a case's (14.26) ---------- */
  var COMMON = {}; ("SHAIKH SHEIKH SHAIK SHEKH KHAN ANSARI YADAV SAYYED SAYED SAYYAD PATIL SINGH SHARMA GUPTA MOHAMMED MOHAMMAD MOHAMED ABDUL SHAH ALI QURESHI SIDDIQUI SIDDIQUE PATHAN JADHAV PAWAR " +
    "KUMAR BAI BEGUM DEVI PRASAD MISHRA PANDEY CHAUHAN VERMA KAMBLE GAIKWAD SHINDE MORE CHAVAN RAM LAL AHMED AHMAD BANO KHATOON PAL RAJBHAR JAISWAL TIWARI DUBEY").split(" ").forEach(function (w) { COMMON[w] = 1; });
  /* the same sound written two ways: Z and J, PH and F, KH and K, W and V */
  function sound_(w) { return /^SH?(AI|E|EI)KH?$/.test(w) ? "SEK" : w.replace(/Z/g, "J").replace(/PH/g, "F").replace(/([KBDGTSC])H/g, "$1").replace(/EE|IY|Y/g, "I").replace(/AI/g, "A").replace(/OO|OU/g, "U").replace(/W/g, "V").replace(/Q/g, "K").replace(/(.)\1+/g, "$1"); }
  /* 4: the same name; 3: nearly; 2 or 1.5: one uncommon word of it; 0.5: a common word only; -2: nothing of it; 0: no name to compare */
  function namePts_(f, c) {
    if (!f.w.length || !c.w.length) return 0;
    var a = f.snd || (f.snd = f.w.map(sound_)), b = c.snd || (c.snd = c.w.map(sound_)), s = Math.max(alike_(f.w, c.w), alike_(a, b) * 0.97);
    if (s >= 0.85) return 4; if (s >= 0.7) return 3;
    var best = -2, one = function (x, y, usual) { if (x.length < 3 || y.length < 3) return; var q = near_(x, y), z = x.length < y.length ? x : y; if (z.length > 4 && (z === x ? y : x).indexOf(z) === 0) q = Math.max(q, 0.75); if (q < 0.7 && !(q > 0.65 && z.length > 5)) return; best = Math.max(best, usual ? 0.5 : q >= 0.8 ? 2 : 1.5); };
    f.w.forEach(function (x, i) { c.w.forEach(function (y, j) { one(a[i], b[j], COMMON[x] && COMMON[y]); }); });
    var S = a.length <= b.length ? a : b, L = S === a ? b : a; if (best < 1.5 && S.length > 1 && S.every(function (x) { return L.some(function (y) { return near_(x, y) >= 0.75; }); })) best = 1.5;     // every word of the shorter name is in the longer
    if (best < 1.5 && f.w.length > 1) b.forEach(function (y, j) { if (y.length > 6) one(a.join(""), y, COMMON[c.w[j]]); });                       // one word split in two
    if (best < 1.5 && c.w.length > 1) a.forEach(function (x, i) { if (x.length > 6) one(x, b.join(""), COMMON[f.w[i]]); if (x.length > 6) one(x, b.slice(0, 2).join("")); });
    return best;
  }
  function edits_(a, b) { return Math.round((1 - near_(a, b)) * Math.max(a.length, b.length)); }
  /* a case's numbers as they can be read, even when written badly: "9252AP233", "CATH9324", "71426AP9382", "CHECK CAG 4" */
  function caseNo_(type, v) {
    var t = String(v == null ? "" : v).toUpperCase(), o = { n: "", y: "", ap: "", d: "" }, m;
    if ((m = /CHECK\D*(\d{1,4})/.exec(t))) { o.n = "C" + Number(m[1]); return o; }
    if (type === "PTCA" && (m = /(\d{1,6})\D*?A\s*P\D*(\d{1,6})/.exec(t))) { o.n = String(Number(m[1])); o.ap = String(Number(m[2])); if (/^\d{4}$/.test(o.ap) && /^\d{3}(\d\d)?$/.test(o.n)) { m = o.n.slice(0, 3); o.n = o.ap; o.ap = m; } return o; }   // the two written the wrong way round
    if (/[A-Z]{2,}\W*\d+\s*$/.test(t) && !/^C[A-Z]*\W*\d+\W*$/.test(t)) return o;                                             // "9537/PPM-104"
    var d = t.replace(/\D/g, "");
    if ((m = /^\s*(?:C[A-Z]*\W*)?(\d{1,4})\W*(20\d\d)\s*$/.exec(t))) { o.n = String(Number(m[1])); o.y = m[2]; } else if (/^\d{1,4}$/.test(d)) o.n = String(Number(d)); else o.d = d;
    return o;
  }
  /* how much speaks for it, in points. Each thing by itself is too little */
  function pts_(f, c) {
    var q = c.q || (c.q = caseNo_(c.type, c.no)), fn = f.num ? f.num.n : f.chk || "", fa = f.num ? f.num.ap : "", r = { n: 0, name: namePts_(f, c), sex: true }, s = r.name;
    if (fn && q.n === fn) r.n = !q.y || !f.num || q.y === f.num.y || (q.y === "2020" && f.num.y === "2026") ? 3 : 1;              // "2020" is how a handwritten 2026 is misread
    else if (fn && q.n && !/^C/.test(q.n + fn) && (q.n.length === fn.length || (fn.length === 4 && q.n.length === 3)) && edits_(q.n, fn) === 1) r.n = 1;       // one digit misread, or lost
    else if (fn && f.num && q.d && q.d === fn + f.num.y.slice(2)) r.n = 3;                                                     // "904026"
    else if (fn && f.num && q.d && edits_(q.d, fn + f.num.y) <= 1) r.n = 1.5;
    if (fa && q.ap) { if (q.ap === fa) r.n += 3; else if (edits_(q.ap, fa) === 1) r.n += 1.5; else s -= 1; }
    s += r.n; if ((c.type === "PTCA") !== !!fa) s -= 2; if (f.other) s -= 3;
    if (c.day && f.day) { var k = Math.abs(c.day - f.day) / DAY, a = new Date(c.day), b = new Date(f.day), dd = a.getUTCDate() === b.getUTCDate();
      s += k === 0 ? 2 : k === 1 || (dd && a.getUTCMonth() === b.getUTCMonth()) ? 1.5 : k <= 4 ? 0.5 : dd ? 0 : k <= 10 || r.n >= 3 ? -0.5 : -1.5; }               // the day agrees: the month or the year was misread
    var x = /^[MF]/i.exec(String(c.sex || "")), g = parseInt(f.age, 10) - parseInt(c.age, 10);
    if (x && f.sex) { if (x[0].toUpperCase() === f.sex) s += 0.5; else if ((r.n >= 3 && r.name >= 3) || (r.n >= 6 && r.name >= 1.5)) s -= 1; else { s -= 3; r.sex = false; } }        // number and name agree: one of the two sexes is a slip
    if (g === g) { g = Math.abs(g); s += g <= 2 ? 1 : g <= 5 ? 0.5 : g <= 12 ? -0.5 : -1.5; }
    r.s = s; return r;
  }
  /* the film of this very procedure, not another one of the same patient (a PTCA is not shown with the film of its CAG) */
  function own_(f, c, p) { return (c.type === "PTCA") === !!(f.num && f.num.ap) || p.n >= 3; }
  /* one person's rows: the same name, or the same CAG number with something of the name */
  function kin_(a, b) {
    var s = alike_(a.w, b.w), twice = a.type === b.type && a.type === "CAG" && a.cag && b.cag && a.cag !== b.cag; if (s >= (twice ? 0.9 : 0.7)) return s >= 0.85 || ageOk_(a.age, b.age, 12) !== false; if (!a.cag || a.cag !== b.cag) return false; if (s >= 0.55) return true;
    var x = /^[MF]/i.exec(String(a.sex || "")), y = /^[MF]/i.exec(String(b.sex || ""));
    return namePts_(a, b) >= 1.5 && !!ageOk_(a.age, b.age, 5) && !(x && y && x[0].toUpperCase() !== y[0].toUpperCase());
  }
  function kinFilms_(a, b) { return alike_(a.w, b.w) >= 0.7 && ageOk_(a.age, b.age, 2) !== false; }
  var ENOUGH = 6, CLEAR = 2;
  /* 14.28: the case a person chose: its number and name, else (one of them was corrected since) the same name within 3 days, or the same number and day */
  function byHand_(h, cases) {
    var w = words_(h.name), no = function (c) { var q = caseNo_(c.type, c.no); return !!h.n && (!h.t || c.type === h.t) && ((c.num && c.num.n === String(h.n) && (!h.y || c.num.y === h.y)) || (!c.num && q.n === String(h.n)) || (!!h.no && flat_(h.no) === flat_(c.no))); };
    var near = function (c, by) { return !!h.day && !!c.day && (!h.t || c.type === h.t) && Math.abs(c.day - h.day) <= by * DAY; };
    var H = cases.filter(function (c) { return no(c) && alike_(w, c.w) >= 0.55; }); if (H.length) return H;
    H = cases.filter(function (c) { return near(c, 3) && alike_(w, c.w) >= 0.85; }); if (H.length) return H.slice(0, 1);
    return cases.filter(function (c) { return no(c) && near(c, 1); }).slice(0, 1);
  }
  function flat_(v) { return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
  function notOf_(f, c) { return !!f.hand && !!f.hand.not && f.hand.not.some(function (x) { return flat_(x.no) === flat_(c.no) && alike_(words_(x.name), c.w) >= 0.85; }); }
  /* each film's state (m). A film is linked when enough speaks for it, no other patient's case is near it, and no other patient's film fits the case as well */
  function match_(films, cases) {
    var by = { n: {}, a: {}, d: {}, w: {} }, odd = [], put = function (o, k, c) { if (k) (o[k] = o[k] || []).push(c); }, said = function (w) { return w.filter(function (x) { return x.length > 2 && !COMMON[x]; }).map(sound_); };
    cases.forEach(function (c) { c.q = caseNo_(c.type, c.no); c.top = []; put(by.n, c.q.n, c); put(by.a, c.q.ap, c); put(by.d, c.day, c); said(c.w).forEach(function (w) { put(by.w, w, c); }); if (c.q.d.length > 5) odd.push(c); });
    films.forEach(function (f) {
      var t = String(f.folder || "").toUpperCase(), m = /CHECK\D*(\d{1,4})/.exec(t), seen = {}, L = [];
      f.chk = m && !f.num ? "C" + Number(m[1]) : ""; f.other = /PPM|EPS|BMV|BPV|ASD|VSD|ICD|CRT|TPI|AVR|TAVI/.test(t); f.p = [];
      if (f.hand && f.hand.none) return;
      L = L.concat(by.n[f.num ? f.num.n : f.chk] || [], (f.num && f.num.ap && by.a[f.num.ap]) || [], by.d[f.day - DAY] || [], by.d[f.day] || [], by.d[f.day + DAY] || [], f.num ? odd.filter(function (c) { return c.q.d === f.num.n + f.num.y.slice(2) || edits_(c.q.d, f.num.n + f.num.y) <= 1; }) : []);
      said(f.w).forEach(function (w) { L = L.concat(by.w[w] || []); });
      L.forEach(function (c) { if (seen[c.id]) return; seen[c.id] = 1; if (notOf_(f, c)) return; var p = pts_(f, c); p.c = c; p.f = f; if (p.s >= 3 || p.n >= 3) { f.p.push(p); c.top.push(p); } });
      f.p.sort(function (a, b) { return b.s - a.s; });
    });
    /* does another patient's film fit this case as well, or better? by: how much better it may be */
    var beaten = function (p, by) { return p.c.top.some(function (o) { return o.f !== p.f && o.s >= ENOUGH - 1 && o.s > p.s - by && (by < 0 || alike_(o.f.w, p.f.w) < 0.85 || (o.n >= 3 && p.n < 3 && !kinFilms_(o.f, p.f))); }); };
    films.forEach(function (f) {
      if (f.hand) {
        if (f.hand.none) { f.m = { st: "none", hits: [], cand: [] }; return; }
        var H = f.hand.not ? [] : byHand_(f.hand, cases);
        if (H.length) { f.m = { st: "linked", hits: H, cand: [] }; return; }                                                // else: the case is gone or was changed; look again
      }
      var P = f.p, one = P[0], good = !!one && one.s >= ENOUGH && one.sex && (one.n >= 3 ? one.name >= 1.5 || !one.name : one.name >= 3) && !beaten(one, CLEAR) && !P.some(function (p) { return p.s > one.s - CLEAR && !kin_(p.c, one.c); });
      if (good) { f.m = { st: "linked", hits: P.filter(function (p) { return p === one || (p.s >= ENOUGH && p.sex && kin_(p.c, one.c) && !beaten(p, CLEAR)); }).map(function (p) { return p.c; }), cand: [], own: P.filter(function (p) { return own_(f, p.c, p); }).map(function (p) { return p.c.id; }) }; return; }
      var cand = P.filter(function (p) { return (p.s >= 3.5 || p.n >= 3) && own_(f, p.c, p) && !beaten(p, -CLEAR); }).slice(0, 6).map(function (p) { return p.c; });     // a case whose own film is known is not offered for another
      f.m = cand.length ? { st: "check", hits: [], cand: cand } : { st: "no case yet", hits: [], cand: [] };
    });
    films.forEach(function (f) { delete f.p; delete f.snd; }); cases.forEach(function (c) { delete c.top; delete c.q; delete c.snd; });
  }
  function all_(R, list) { var cs = cases_(list), films = R.v.map(film_); match_(films, cs); return { cases: cs, films: films }; }

  /* 14.21: in the registry, a click on the patient's name offers the film (the Films column is the last of 150). The link sits
     on the text as a format: the cell's value, which everything here reads, stays the plain name. A saved row loses
     it, so what each name links to is looked at, not remembered. Other people's links are left alone. */
  function nameLinks_(want) {
    var left = 400;
    regSheets().forEach(function (e) {
      var sh = e.sh, n = sh.getLastRow() - 1, col = headersOf(sh).indexOf("Name") + 1; if (n < 1 || e.legacy || !col) return;
      sh.getRange(2, col, n, 1).getRichTextValues().forEach(function (r, i) {
        var rt = r[0], text = rt ? rt.getText() : ""; if (!text || left < 1) return;
        var w = want[sh.getName() + "!" + (i + 2)], url = w ? link_(w.id) : "", has = rt.getLinkUrl() || "";
        if (has === url || (has && has.indexOf("/films.html?film=") < 0)) return;
        sh.getRange(i + 2, col).setRichTextValue(SpreadsheetApp.newRichTextValue().setText(text).setLinkUrl(url || null).build()); left--;
      });
    });
  }
  /* writes Status and Case in the tab, and the link on each case's own row; only when something changed */
  function link_(id) { return (props_().getProperty("FILM_VIEW_URL") || "https://ltmghcathreportsv13.netlify.app/films.html") + "?film=" + id; }
  function relink_(force) {
    var stamp = "28|" + gen_() + "|" + dataStamp_(), cache = CacheService.getScriptCache();
    if (!force && (cache.get("FILM_LINKED") === stamp || cache.get("FILM_LINKING"))) return false;
    cache.put("FILM_LINKING", "1", 600);                                                             // by itself at most every 10 minutes
    var t0 = Date.now(), saves = props_().getProperty("DATA_GEN"), R = rows_(), L = listCases(), A = all_(R, L), want = {}, wrote = 0;        // the long part, while cases can still be saved
    var lock = LockService.getScriptLock(); if (!lock.tryLock(force ? 20000 : 3000)) return false;
    try {
      if (props_().getProperty("DATA_GEN") !== saves) return false;                                      // a case was saved meanwhile: rows may have moved, so next time
      A.films.sort(function (a, b) { return b.day - a.day || b.videos - a.videos; }).forEach(function (f) { if (f.runs.length) f.m.hits.forEach(function (c) {
        if (f.m.own && f.m.own.indexOf(c.id) < 0) return;                                                 // 14.26: another film of this patient: on the page's row "This patient", not as this report's film
        var off = c.day && f.day ? Math.abs(c.day - f.day) : 9e15; if (!want[c.id] || off < want[c.id].off) want[c.id] = { id: f.id, off: off }; }); });   // several: the film of the procedure's own day opens first
      regSheets().forEach(function (e) {
        var sh = e.sh, n = sh.getLastRow() - 1; if (n < 1 || e.legacy) return;
        var col = headersOf(sh).indexOf(FILM_COL) + 1, any = Object.keys(want).some(function (k) { return k.indexOf(sh.getName() + "!") === 0; });
        if (!col) { if (!any) return; col = headersOf(sh).length + 1; ensureCols(sh, col); sh.getRange(1, col).setValue(FILM_COL); }
        var rg = sh.getRange(2, col, n, 1), old = rg.getValues(), diff = [];
        var now = old.map(function (o, i) { var w = want[sh.getName() + "!" + (i + 2)], v = w ? link_(w.id) : ""; if (String(o[0]) !== v) diff.push(i); return [v]; });
        if (diff.length > 5) rg.setValues(now); else diff.forEach(function (i) { sh.getRange(i + 2, col).setValue(now[i][0]); });
        wrote += diff.length;
      });
      if (R.v.length) {
        var by = {}; A.films.forEach(function (f) { by[f.id] = f; });
        var st = R.v.map(function (r) { var f = by[String(r[0])]; return [f.m.st, f.m.hits.map(function (c) { return c.type + " " + c.no; }).join(", ")]; });
        if (st.some(function (x, i) { return x[0] !== String(R.v[i][C.Status]) || x[1] !== String(R.v[i][C.Case]); })) R.sh.getRange(2, C.Status + 1, st.length, 2).setNumberFormat("@").setValues(st);
      }
      if (wrote) dataGenBump_();
      try { nameLinks_(want); } catch (e) { /* only a shortcut: the Films column has the same link */ }
      SpreadsheetApp.flush();
      if (typeof patientKeep_ === "function") patientKeep_("C", index_(A, L), t0);                            // 14.24: and ready for the report pages
      cache.put("FILM_LINKED", "28|" + gen_() + "|" + dataStamp_(), 21600);
      return true;
    } finally { lock.releaseLock(); }
  }

  /* ---------- from the PC ---------- */
  function studies_(req) {
    allowed_(req);
    return alone_(function () {
      var R = rows_(), fresh = [], bad = [], L = Array.isArray(req.studies) ? req.studies : req.studies ? [req.studies] : [];     // PowerShell writes a list of one without its brackets
      L.slice(0, 50).forEach(function (s) {
        try {
          var id = id_(s.id), at = find_(R, id), row = row_(s, at >= 0 ? R.v[at] : null);
          if (at >= 0 && at < R.v.length - fresh.length) [[1, 6], [C.Runs + 1, 4], [C["Runs (data)"] + 1, 1]].forEach(function (g) {      // not Status, Case, or what a person set: those have their own writers
            var rg = R.sh.getRange(at + 2, g[0], 1, g[1]); if (g[0] === 1) rg.setNumberFormat("@"); rg.setValues([row.slice(g[0] - 1, g[0] - 1 + g[1])]); });
          else if (at >= 0) fresh[at - (R.v.length - fresh.length)] = row;                                // 14.31: twice in one call
          if (at >= 0) R.v[at] = row; else { fresh.push(row); R.v.push(row); }
        } catch (e) { bad.push(str_(s && s.folder, 60) + ": " + String(e && e.message || e)); }
      });
      if (fresh.length) {
        var a = R.sh.getLastRow() + 1; if (a + fresh.length > R.sh.getMaxRows()) R.sh.insertRowsAfter(R.sh.getMaxRows(), 500);
        [[1, 6], [C.Runs + 1, 4], [C.Received + 1, 2]].forEach(function (g) { var rg = R.sh.getRange(a, g[0], fresh.length, g[1]); if (g[0] !== C.Runs + 1) rg.setNumberFormat("@"); rg.setValues(fresh.map(function (r) { return r.slice(g[0] - 1, g[0] - 1 + g[1]); })); });
      }
      bump_(); return { listed: L.length - bad.length, bad: bad };
    });
  }
  function noTick_(v) { return String(v == null ? "" : v).replace(/^'/, ""); }
  function row_(s, was) {
    var p = person_(s.name, s.age, s.sex), d = /^\d{8}$/.test(String(s.date)) ? s.date.slice(0, 4) + "-" + s.date.slice(4, 6) + "-" + s.date.slice(6) : "", have = {};
    /* 14.31: one study can lie in two case folders (a run filed in the neighbour's folder). The folder with most of its runs gives the row its details; a run from another folder has that folder's name in p */
    var here = noTick_(safe_(s.folder, 80)), old = was ? noTick_(was[1]) : here, came = {}, main = true;
    if (was) runs_(was).forEach(function (x) { have[x.k] = x; });
    var list = (Array.isArray(s.runs) ? s.runs : s.runs ? [s.runs] : []).slice(0, 150);
    if (here !== old) { var mine = {}; list.forEach(function (x) { mine[String(x.k)] = 1; }); main = list.length > 0 && list.length >= Object.keys(have).filter(function (k) { return !mine[k]; }).length; }
    list.forEach(function (x) {
      var k = id_(x.k), num = function (v) { return Math.round((Number(v) || 0) * 100) / 100; }, o = have[k] || {};
      have[k] = { k: k, n: num(x.n), d: str_(x.d, 40), a: num(x.a), b: num(x.b), c: num(x.f), r: num(x.r), f: o.f || "" }; if (o.z) have[k].z = o.z; if (o.e && !/not (found|on the PC)/i.test(o.e)) have[k].e = o.e;      // it is there now
      if (!main) have[k].p = here; came[k] = 1;
    });
    if (main && old !== here) Object.keys(have).forEach(function (k) { if (!came[k] && !have[k].p) have[k].p = old; });
    ks_(s.skip).forEach(function (k) { if (have[k]) { if (have[k].f) drop_(have[k].f); delete have[k]; } });            // 14.23: the smaller copy of a shoot that came in two sizes
    var runs = Object.keys(have).map(function (k) { return have[k]; }).sort(function (a, b) { return a.n - b.n; }), data = JSON.stringify(runs);
    if (data.length > 42000) throw new Error("too many runs in one case");
    var row = was ? was.slice() : HEAD.map(function () { return ""; });
    row[0] = id_(s.id); if (main) { row[1] = safe_(s.folder, 80); row[2] = safe_(s.pid, 60); row[3] = safe_(p.name, 60); row[4] = p.age || p.sex ? (p.age + "/" + p.sex) : ""; row[5] = d; row[C["Size MB"]] = Number(s.mb) || 0; }
    row[C.Runs] = runs.length; row[C.Videos] = runs.filter(function (x) { return x.f; }).length;
    if (s.copied) row[C["Copied to hard drive"]] = row[C["Copied to hard drive"]] || "yes"; if (!row[C.Received]) row[C.Received] = cell(new Date());
    row[C["Runs (data)"]] = data; return row;
  }

  /* ---------- which videos are kept ---------- */
  function fluoro_(x) { return /fluoro/i.test(x.d); }
  /* angiograms first, each kind in the order it was taken */
  function need_(runs) { var n = runs.filter(function (x) { return !x.f && !x.e; }); return n.filter(function (x) { return !fluoro_(x); }).concat(n.filter(fluoro_)).map(function (x) { return x.k; }); }
  function kept_(R) {
    var pins = typeof reviewPins_ === "function" ? reviewPins_() : {};                                     // 14.29: kept loaded while the angio review runs (Review.gs)
    var now = Date.now(), L = R.v.map(function (r, i) { return { at: i, runs: runs_(r), date: cell(r[C["Film date"]]).slice(0, 10), got: cell(r[C.Received]), no: (number_(r[2], r[1], cell(r[C["Film date"]])) || {}).n || 0, asked: Number(r[C.Opened]) || 0 }; }).filter(function (x) { return x.runs.length; });
    L.forEach(function (x) { x.named = words_(R.v[x.at][3]).length > 0; });                                  // a film without a name is no case: sent only when opened
    L.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.no - a.no || (a.got < b.got ? 1 : -1); });
    var i = 0; L.forEach(function (x) { x.isNew = x.named && i++ < KEEP; x.wanted = x.asked > now - KEEP_ASKED; x.pin = !!pins[String(R.v[x.at][0])]; x.keep = x.isNew || x.wanted || x.pin; });   // 14.29: pin = a case of the angio review
    return L;
  }
  /* what the PC should send: opened cases first, the last opened first of all; and what is no longer kept goes */
  function want_(req) {
    allowed_(req);
    var R = rows_(), L = kept_(R), items = [], by = function (a, b) { return b.asked - a.asked; };
    if (!full_()) L.filter(function (x) { return x.wanted; }).sort(by).concat(L.filter(function (x) { return x.isNew && !x.wanted; }), L.filter(function (x) { return x.pin && !x.isNew && !x.wanted; })).forEach(function (x) {
      var own = noTick_(R.v[x.at][1]), at = {}; x.runs.forEach(function (y) { at[y.k] = y.p || own; });
      var n = need_(x.runs), dirs = n.map(function (k) { return at[k]; }).filter(function (d, i, a) { return a.indexOf(d) === i; });                             // 14.31: each folder's runs are asked for by themselves
      dirs.forEach(function (d) { if (items.length < 40) items.push({ id: String(R.v[x.at][0]), folder: d, asked: x.wanted, need: n.filter(function (k) { return at[k] === d; }) }); }); });
    return { items: items, q: props_().getProperty("FILM_ASKED") || "0", trimmed: req.trim ? trim_() : 0 };
  }
  function drop_(fid) {                                                                                  // only a video this script made
    var f; try { f = DriveApp.getFileById(fid); } catch (e) { return; }
    if (f.getMimeType() !== "video/mp4" || !/_run\d+_\w{4}\.mp4$/.test(f.getName())) return;
    try { if (UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/files/" + fid + "?supportsAllDrives=true", { method: "delete", headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }).getResponseCode() === 204) return; } catch (e) {}
    f.setTrashed(true);                                                                                  // else the bin, which Google empties after 30 days
  }
  function trim_() {
    var n = 0, t0 = Date.now();
    kept_(rows_()).filter(function (x) { return !x.keep && x.runs.some(function (y) { return y.f; }); }).slice(0, 10).forEach(function (x) {
      if (Date.now() - t0 > 90000) return;
      var ids = alone_(function () {                                                                     // looked at once more: it may have been opened just now
        var R = rows_(), at = x.at, r = R.v[at]; if (!r || Number(r[C.Opened]) > Date.now() - KEEP_ASKED) return [];
        var runs = runs_(r), out = []; runs.forEach(function (y) { if (y.f) { out.push(y.f); y.f = ""; delete y.z; } }); put_(R, at, runs); return out;
      });
      ids.forEach(drop_); if (ids.length) n++;
    });
    if (n) bump_(); return n;
  }
  function ks_(v) { return (Array.isArray(v) ? v : v ? [v] : []).map(String); }
  /* 14.23: smaller copies of shoots that are in the list in a larger size too: off the list, with their small videos */
  function skip_(req) {
    allowed_(req);
    return alone_(function () {
      var R = one_(id_(req.id)), at = R.at; if (at < 0) return { gone: 0 };
      var ks = ks_(req.ks), all = runs_(R.v[at]), keep = all.filter(function (x) { return ks.indexOf(x.k) < 0; }); if (!keep.length) throw new Error("no run would be left");
      all.forEach(function (x) { if (x.f && ks.indexOf(x.k) >= 0) drop_(x.f); });
      put_(R, at, keep); R.sh.getRange(at + 2, C.Runs + 1).setValue(keep.length); bump_(); return { gone: all.length - keep.length };
    });
  }
  /* a run no video could be made of; asking for the case again tries it again */
  function fail_(req) {
    allowed_(req);
    return alone_(function () {
      var R = one_(id_(req.id)), at = R.at; if (at < 0) return {};
      var runs = runs_(R.v[at]), ks = Array.isArray(req.ks) ? req.ks : [req.ks]; runs.forEach(function (x) { if (!x.f && ks.indexOf(x.k) >= 0) x.e = str_(req.why, 80) || "no video"; });
      put_(R, at, runs); bump_(); return {};
    });
  }
  function folder_(parent, name) { var it = parent ? parent.getFoldersByName(name) : DriveApp.getFoldersByName(name); return it.hasNext() ? it.next() : parent ? parent.createFolder(name) : DriveApp.createFolder(name); }
  function video_(req) {                                                                                 // one run, as the PC's program sent them until 14.19
    var a = videos_({ token: req.token, id: req.id, runs: [{ k: req.k, b64: req.b64 }] }); if (a.bad.length) throw new Error(a.bad[0].why);
    return { stored: a.stored.length > 0 };
  }
  /* several runs of one film in one call: Google's own start and the sheet are paid for once, and the files go to Drive side by side */
  function videos_(req) {
    allowed_(req); if (full_()) throw new Error("Google Drive is nearly full");
    var t0 = Date.now(), id = id_(req.id), list = (Array.isArray(req.runs) ? req.runs : [req.runs]).filter(Boolean).slice(0, 12);
    return alone_(function () {
      var R = one_(id), at = R.at; if (at < 0) throw new Error("this film is not in the list");
      var runs = runs_(R.v[at]), stored = [], bad = [], todo = [], seen = {};
      var folder = String(R.v[at][1]).replace(/^'/, "").replace(/[^A-Za-z0-9_\-]+/g, "_");
      list.forEach(function (x) {
        var k = String(x.k || ""), b64 = String(x.b64 || ""), run = runs.filter(function (y) { return y.k === k; })[0], why = "";
        if (!run) why = "no such run"; else if (run.f || seen[k]) return;
        else if (!b64 || b64.length > MAX_B64) why = "the video is empty or too big";
        else { var h = []; try { h = Utilities.base64Decode(b64.slice(0, 16)); } catch (e) {} if (String.fromCharCode(h[4], h[5], h[6], h[7]) !== "ftyp") why = "not a video"; }
        if (why) { bad.push({ k: k, why: why }); return; }
        seen[k] = 1; todo.push({ run: run, b64: b64, name: folder + "_run" + ("0" + run.n).slice(-2) + "_" + k.slice(0, 4) + ".mp4", size: b64.length / 4 * 3 - (/=*$/.exec(b64)[0].length) });   // cath number and run: no name
      });
      if (todo.length) {
        var dir = null, fid = String(R.v[at][C["Drive folder"]] || ""); if (fid) { try { dir = DriveApp.getFolderById(fid); if (dir.isTrashed()) dir = null; } catch (e) { dir = null; } }
        if (!dir) { dir = folder_(folder_(folder_(null, FOLDER), String(cell(R.v[at][5])).slice(0, 4) || "no date"), folder + "_" + id.slice(0, 6)); R.sh.getRange(at + 2, C["Drive folder"] + 1).setValue(dir.getId()); }
        var ids = todo.length > 1 ? sideBySide_(dir.getId(), todo) : [];
        todo.forEach(function (x, n) {
          try { x.run.f = ids[n] || dir.createFile(Utilities.newBlob(Utilities.base64Decode(x.b64), "video/mp4", x.name)).getId(); x.run.z = x.size; delete x.run.e; stored.push(x.run.k); }
          catch (e) { if (!stored.length && n === todo.length - 1) throw e; }                              // Drive's own trouble: what is missing is asked for again
        });
        put_(R, at, runs); bump_();
      }
      return { stored: stored, bad: bad, ms: Date.now() - t0 };
    });
  }
  /* Drive's own upload address takes files up to 5 MB, all at once; "" where it did not work, and that file is then saved the plain way */
  function sideBySide_(dirId, todo) {
    var out = todo.map(function () { return ""; }), at = [], reqs = [], cut = "film" + Utilities.getUuid().replace(/-/g, "");
    todo.forEach(function (x, n) {
      if (x.size > 4900000) return;
      at.push(n); reqs.push({ url: "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,size", method: "post", contentType: "multipart/related; boundary=" + cut, headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true,
        payload: "--" + cut + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify({ name: x.name, mimeType: x.mime || "video/mp4", parents: [dirId] }) + "\r\n--" + cut + "\r\nContent-Type: " + (x.mime || "video/mp4") + "\r\nContent-Transfer-Encoding: base64\r\n\r\n" + x.b64 + "\r\n--" + cut + "--" });
    });
    if (!reqs.length) return out;
    var res = []; try { res = UrlFetchApp.fetchAll(reqs); } catch (e) { return out; }
    res.forEach(function (a, i) {
      var f = null; try { if (a.getResponseCode() === 200) f = JSON.parse(a.getContentText()); } catch (e) {}
      if (!f || !f.id) return;
      if (Number(f.size) === todo[at[i]].size) out[at[i]] = f.id; else drop_(f.id);                        // not whole: away with it
    });
    return out;
  }

  /* ---------- to the page ---------- */
  /* 14.24: some cases hold every shoot twice, in two sizes (one line on the page): counted once */
  function shoots_(l) { var o = {}; l.forEach(function (x, i) { o[x.n ? [x.n, x.a, x.b, x.c, x.r, x.d].join("|") : "#" + i] = 1; }); return Object.keys(o).length; }
  function view_(f) { return { id: f.id, folder: f.folder, name: f.name, age: f.age, sex: f.sex, date: f.date, n: f.num ? f.num.n + "/" + f.num.y : "", ap: f.num ? f.num.ap : "", runs: shoots_(f.runs), videos: shoots_(f.runs.filter(function (x) { return x.f; })), copied: f.copied, st: f.m.st, hand: !!f.hand,
    hits: f.m.hits.map(info_), cand: f.m.cand.map(info_) }; }
  function list_() {
    var R = rows_(), A = all_(R), n = {};
    var films = A.films.map(view_); if (typeof OLD === "object") OLD.mark(films);                          // 14.37: an old Word report belongs to it
    films.forEach(function (f) { var k = f.old ? "old" : f.st; n[k] = (n[k] || 0) + 1; });
    films = films.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    return { films: films, n: n };
  }
  function listAll_(req) {
    if (req.fresh) relink_(true);
    var o = respCached_("films" + gen_(), list_); o.pcs = pcList_(); var fr = free_(); o.freeGB = fr < 0 ? -1 : Math.round(fr / 1e8) / 10; return o;
  }
  /* one film with its runs, and the same patient's other films (the CAG of a PTCA, a second part) */
  function runList_(f) { return f.runs.map(function (x) { return { k: x.k, n: x.n, d: x.d, a: x.a, b: x.b, c: x.c, r: x.r, ok: !!x.f, e: x.f ? "" : x.e || "", kb: Math.round((x.z || 0) / 1024) }; }); }
  function get_(req) {
    var id = id_(req.film), X = typeof patientReady_ === "function" ? patientReady_("C") : null, x0 = X && X.films.filter(function (x) { return x.id === id && x.st === "linked"; })[0];
    if (x0) {                                                                        // 14.24: the case is known already: only this film's row is read
      var R1 = one_(id), f1 = R1.at >= 0 ? film_(R1.v[R1.at]) : null;
      if (f1) { f1.m = { st: "linked", hits: X.cases.filter(function (c) { return x0.hits.indexOf(c.id) >= 0; }), cand: [] }; return { film: Object.assign(view_(f1), { list: runList_(f1) }), other: [] }; }   // the page's row "This patient" has the others
    }
    var A = all_(rows_()), f = A.films.filter(function (x) { return x.id === id; })[0]; if (!f) throw new Error("this film is not in the list");
    var mine = {}, cags = {}; f.m.hits.forEach(function (c) { mine[c.id] = c; if (c.cag) cags[c.cag] = c; });
    A.cases.forEach(function (c) { if (c.cag && cags[c.cag] && kin_(c, cags[c.cag])) mine[c.id] = c; });
    var other = A.films.filter(function (x) { return x.id !== id && x.m.hits.some(function (c) { return mine[c.id]; }); }).sort(function (a, b) { return a.day - b.day; });
    var v = view_(f);
    return { film: Object.assign(v, { list: runList_(f), old: typeof OLD === "object" && !v.hits.length && v.st !== "none" ? OLD.ofFilm(v) : [] }), other: other.map(view_) };
  }
  /* 14.24: what Patient.gs looks up in, small enough to be kept ready: every case, and every film with the cases it belongs to.
     A film without a sure case keeps what the matching needs, for a report that is not saved yet */
  function index_(A, list) {
    var full = {}; list.forEach(function (c) { full[c.id] = c; });
    return { cases: A.cases.map(function (c) { var r = full[c.id]; return Object.assign({}, c, { cagNo: r.cagNo, ptcaNo: r.ptcaNo, util: r.util, diagram: r.diagram, planned: /planned/i.test(r.caseStatus) }); }),
      films: A.films.map(function (f) {
        return { id: f.id, date: f.date, day: f.day, runs: shoots_(f.runs), videos: f.videos, st: f.m.st, hits: f.m.hits.map(function (c) { return c.id; }), name: f.name, age: f.age, sex: f.sex, folder: f.folder, num: f.num, hand: f.hand }; }) };
  }
  function index() { var list = respCached_("list", function () { return { cases: listCases() }; }).cases; return index_(all_(rows_(), list), list); }
  /* a case as typed on the report, saved or not. q.id: the registry row it was opened from */
  function typed_(q) {
    var s = function (k, n) { return str_(q[k], n || 40); }, d = day_(q.date), no = s("ptcaNo");
    if (/^\d{1,5}$/.test(no)) no += " AP";                                       // the cath number alone
    var me = cases_([{ id: "", ptype: q.type === "PTCA" ? "PTCA" : "CAG", year: String(new Date(d || Date.now()).getUTCFullYear()), name: s("name", 80), cagNo: s("cagNo"), ptcaNo: no, age: s("age", 8), sex: s("sex", 8), date: s("date") }])[0];
    me.ipd = s("ipd"); me.day = d; return me;
  }
  /* 14.21: one patient's cases and films, for Patient.gs. q: a film, a registry row, or a case as typed (saved or not).
     named: for an ECG, whether its name fits the case its row number points at (rows move).
     14.28: a saved case whose number, name or date is being corrected is looked up as it is typed now, before it is saved */
  function person(q, X, named) {
    var me = null, start = [], mine = {}, extra = {}, drop = {}, cases = X.cases;
    if (q.film) { var f0 = X.films.filter(function (x) { return x.id === id_(q.film); })[0]; start = f0 ? cases.filter(function (c) { return f0.hits.indexOf(c.id) >= 0; }) : []; }
    else if (q.caseId) start = cases.filter(function (c) { return c.id === String(q.caseId) && (!named || named(c.name)); });
    else {
      me = typed_(q);
      var was = q.id ? cases.filter(function (c) { return c.id === String(q.id) && c.type === me.type && (alike_(c.w, me.w) >= 0.55 || flat_(c.no) === flat_(me.no)); })[0] : null;
      if (was && me.w.length) {
        me.id = was.id; me = Object.assign({}, was, me); if (!me.day) { me.day = was.day; me.date = was.date; } cases = cases.map(function (c) { return c === was ? me : c; });
        if (flat_(was.no) === flat_(me.no) && was.day === me.day && alike_(was.w, me.w) >= 0.95) was = null;
      } else was = null;
      if (me.w.length) start = cases.filter(function (c) {
        if (c === me) return true;
        var num = me.num && c.num && me.num.n === c.num.n && me.num.y === c.num.y, by = me.cag && c.cag === me.cag; if (!num && !by) return false;
        var a = alike_(me.w, c.w); return a >= 0.7 || (a >= 0.55 && ageOk_(me.age, c.age, 2)) || (by && kin_(me, c));
      });
    }
    var cags = {}; start.forEach(function (c) { mine[c.id] = c; if (c.cag) cags[c.cag] = c; });
    cases.forEach(function (c) { if (c.cag && cags[c.cag] && kin_(c, cags[c.cag])) mine[c.id] = c; });
    if (me && me.w.length && (!me.id || was)) {                                      // not saved yet, or corrected: a film that fits no other case may be this one's
      var q1 = caseNo_(me.type, me.no), one = function (a, b) { return !!a && !!b && a.length === b.length && edits_(a, b) <= 1; }, held = {};
      var L = X.films.filter(function (f) {
        var h = was && f.hits.indexOf(was.id) >= 0; if (h) held[f.id] = 1; if (f.hand && f.hand.none) return false;
        if (f.hand && !f.hand.not) return h || (f.st !== "linked" && byHand_(f.hand, [me]).length > 0);
        if (f.st === "linked" && !h) return false; f.w = words_(f.name);
        return h || (((f.num && (one(f.num.n, q1.n) || one(f.num.ap, q1.ap))) || (me.day && Math.abs(f.day - me.day) <= DAY)) && pts_(f, me).s >= ENOUGH - 1);
      }).map(function (f) { return Object.assign({}, f, { w: words_(f.name) }); });
      if (L.length) { match_(L, me.id ? cases : [me].concat(cases)); L.forEach(function (f) { if (f.m.st === "linked" && f.m.hits.indexOf(me) >= 0) extra[f.id] = 1; else if (held[f.id]) drop[f.id] = 1; }); }
    }
    return { me: me,
      cases: Object.keys(mine).map(function (k) { return mine[k]; }).sort(function (a, b) { return a.day - b.day; }).map(function (c) { return Object.assign(info_(c), { cagNo: c.cagNo, ptcaNo: c.ptcaNo, util: c.util, diagram: c.diagram, planned: c.planned }); }),
      films: X.films.filter(function (f) { return f.runs && !drop[f.id] && (extra[f.id] || (f.st === "linked" && f.hits.some(function (k) { return mine[k]; }))); }).sort(function (a, b) { return a.day - b.day; }).map(function (f) { return { id: f.id, date: f.date, runs: f.runs, videos: f.videos, ptca: !!(f.num && f.num.ap) }; }) };
  }
  /* 14.28: how well a film and a case fit, for the closest matches on the report, the ECG page and the films page; a person decides */
  function near(f, c) {
    f = Object.assign({}, f, { w: words_(f.name), chk: "", other: false }); c = Object.assign({}, c, { q: null, snd: null });
    var p = pts_(f, c), q = caseNo_(c.type, c.no), why = [];
    if (f.num && q.n === f.num.n) why.push("same cath no."); else if (p.n > 0 && p.n < 3 && f.num && q.n && edits_(q.n, f.num.n) === 1) why.push("cath no. one digit off");
    if (f.num && f.num.ap && q.ap) { if (q.ap === f.num.ap) why.push("same AP no."); else if (edits_(q.ap, f.num.ap) === 1) why.push("AP no. one digit off"); }
    if (p.name >= 4) why.push("same name"); else if (p.name >= 1.5) why.push("name partly alike");
    if (f.day && c.day) { var d = Math.round((f.day - c.day) / DAY); why.push(d === 0 ? "same day" : Math.abs(d) + (Math.abs(d) === 1 ? " day " : " days ") + (d < 0 ? "before" : "after")); }
    var s = p.s; if (f.num && q.n === f.num.n && f.day && c.day && Math.abs(f.day - c.day) <= 3 * DAY) s = Math.max(s, 3);      // the same number in the same days is worth a look, whatever the names
    return { s: s, why: why };
  }
  /* what a person chose on a report, the ECG page or the films page. me: the case, saved or as typed */
  function pick(req, me) {
    var id = id_(req.film), R = one_(id), at = R.at, h = {}; if (at < 0) throw new Error("this film is not in the list");
    try { h = JSON.parse(String(R.v[at][C["Set by hand"]] || "{}")) || {}; } catch (e) {}
    var not = (h.not || []), v = "";
    if (!req.undo) {
      var rest = not.filter(function (x) { return !(flat_(x.no) === flat_(me.no) && x.name === me.name); });
      if (req.not) v = { not: rest.concat([{ no: me.no || "", name: me.name }]).slice(-10) };
      else { var q = caseNo_(me.type, me.no); v = { n: me.num ? me.num.n : q.n, y: me.num ? me.num.y : q.y, name: me.name, t: me.type, no: me.no || "", day: me.day || 0 }; }
    }
    R.sh.getRange(at + 2, C["Set by hand"] + 1, 1, 2).setNumberFormat("@").setValues([[v ? JSON.stringify(v) : "", req.by + " " + cell(new Date()).slice(0, 16)]]);
    bump_(); relink_(true);
  }
  /* the case was opened: its videos are kept, and what is missing is asked of the PC */
  function ask_(req) {
    var id = id_(req.film), now = Date.now(), miss = alone_(function () {
      var R = one_(id), at = R.at; if (at < 0) throw new Error("this film is not in the list");
      R.sh.getRange(at + 2, C.Opened + 1).setValue(now);
      var runs = runs_(R.v[at]); if (runs.some(function (x) { return x.e && !x.f; })) { runs.forEach(function (x) { delete x.e; }); put_(R, at, runs); }
      return runs.filter(function (x) { return !x.f; }).length;
    });
    if (miss) props_().setProperty("FILM_ASKED", String(now));
    return Object.assign({ missing: miss }, state_(req));
  }
  function state_(req) {
    var R = one_(id_(req.film)), at = R.at; if (at < 0) throw new Error("this film is not in the list");
    var o = pcs_(), now = Date.now(), t = 0; Object.keys(o).forEach(function (h) { if (o[h].ok) t = Math.max(t, seen_(h, o[h])); });
    return { runs: runs_(R.v[at]).map(function (x) { return { k: x.k, ok: !!x.f, e: x.f ? "" : x.e || "", kb: Math.round((x.z || 0) / 1024) }; }), pc: t ? Math.round((now - t) / 1000) : -1, full: full_() };
  }
  function run_(req) {
    var R = one_(id_(req.film)), at = R.at; if (at < 0) throw new Error("this film is not in the list");
    var x = runs_(R.v[at]).filter(function (y) { return y.k === req.k; })[0]; if (!x || !x.f) throw new Error("this run has no video yet");
    return { b64: Utilities.base64Encode(DriveApp.getFileById(x.f).getBlob().getBytes()) };
  }
  /* a person's decision: this case (by its number and name, not its row), none of them, or undo */
  function set_(req) {
    var by = str_(req.by, 60); if (!by) throw new Error("set your name in Settings first");
    var id = id_(req.film), R = one_(id), at = R.at, v = ""; if (at < 0) throw new Error("this film is not in the list");
    if (req.none) v = JSON.stringify({ none: true });
    else if (req.caseId) {
      var c = cases_().filter(function (x) { return x.id === req.caseId && x.name === String(req.caseName || ""); })[0]; if (!c) throw new Error("the registry has changed; open the list again");
      if (!c.num) throw new Error("this case has no cath number in the registry");
      v = JSON.stringify({ n: c.num.n, y: c.num.y, name: c.name, t: c.type, no: c.no, day: c.day });
    }
    R.sh.getRange(at + 2, C["Set by hand"] + 1, 1, 2).setNumberFormat("@").setValues([[v, by + " " + cell(new Date()).slice(0, 16)]]);
    bump_(); if (typeof patientDrop_ === "function") patientDrop_("C"); var done = relink_(true); return { linked: done };
  }

  function handle(e) {
    var req = {}; try { req = JSON.parse(e.postData.contents) || {}; } catch (err) { return out({ ok: false, error: "bad request" }); }
    try {
      var a = String(req.action || ""), pc = { filmPing: ping_, filmTidy: tidy_, filmPoll: poll_, filmStudies: studies_, filmWant: want_, filmVideo: video_, filmVideos: videos_, filmFail: fail_, filmSkip: skip_ }, page = { filmList: listAll_, filmGet: get_, filmAsk: ask_, filmState: state_, filmRun: run_, filmSet: set_, filmPc: pcSet_, filmAlerts: alerts_ };
      if (Object.prototype.hasOwnProperty.call(pc, a)) return out(Object.assign({ ok: true }, pc[a](req)));
      if (!editAllowed(req.key)) return out({ ok: false, error: "needs the edit key" });
      if (Object.prototype.hasOwnProperty.call(page, a)) return out(Object.assign({ ok: true }, page[a](req)));
      return out({ ok: false, error: "unknown films action " + a });
    } catch (err) { return out({ ok: false, error: String(err && err.message || err) }); }
  }
  /* 14.29, for Review.gs, which checks its own key and its own list of films first: the runs without any name, and how many are here */
  function bare_(id) { var R = one_(id_(id)); if (R.at < 0) throw new Error("this film is not in the list"); return runList_({ runs: runs_(R.v[R.at]) }); }
  function loaded_(ids) { var o = {}; rows_().v.forEach(function (r) { var id = String(r[0]); if (ids[id]) { var L = runs_(r); o[id] = { n: L.length, here: L.filter(function (x) { return x.f; }).length, bad: L.filter(function (x) { return !x.f && x.e; }).length }; } }); return o; }
  function nudge_() { props_().setProperty("FILM_ASKED", String(Date.now())); }
  return { _save: sideBySide_, _link: link_, _bump: bump_, _bare: bare_, _loaded: loaded_, _nudge: nudge_, _ask: ask_, _state: state_, _run: run_, handle: handle, person: person, index: index, near: near, pick: pick, typed: typed_, _alike: function (a, b) { return alike_(words_(a), words_(b)); }, _number: number_, _person: person_ };
})();
function filmRoute_(e) { return !!(e && e.parameter && e.parameter.app === "films"); }
function filmHandle_(e) { return FILMS.handle(e); }
