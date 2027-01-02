/* The Cath lab PC's program (PowerShell 7 on Linux) against Films.gs and Code.gs in the simulator, with made-up films.
   PWSH=/path/to/pwsh node films/test/test_films.js        (needs python3 with pydicom and numpy, and ffmpeg) */
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn, execFileSync } = require("child_process");
const { makeSim } = require("../../echo/test/gas_sim.js");
const REPO = path.join(__dirname, "../.."), PS = process.env.PWSH || "pwsh", SRC = path.join(REPO, "films/pc/FilmKeeper.ps1");
let pass = 0, fail = 0; const ok = (c, w, x) => { if (c) pass++; else { fail++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 900) : "")); } };
const sim = makeSim({ now: Date.parse("2026-12-10T05:00:00Z"), props: { EDIT_KEY: "edit" } });
sim.load(path.join(REPO, "apps-script/Code.gs")); sim.load(path.join(REPO, "apps-script/Films.gs"));
Object.assign(sim.sandbox.Utilities, { DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, computeDigest: (a, t) => sim.toSigned(require("crypto").createHash("sha256").update(t, "utf8").digest()) });
if (!sim.sandbox.SpreadsheetApp.flush) sim.sandbox.SpreadsheetApp.flush = () => {};
const G = sim.sandbox, HC = ["Date", "CAG No", "Name", "Age", "Sex"], HP = ["Date", "PTCA No", "CAG No", "Name", "Age", "Sex"];
const cag = G.sheet("CAG 2026", HC), ptca = G.sheet("PTCA 2026", HP);
[["01/12/2026", "9101/2026", "TESTA PATIENT", "49", "M"], ["02/12/2026", "9102/2026", "SOMEONE ELSE", "30", "M"], ["03/12/2026", "9999/2026", "IMPLICIT SAMPLE", "60", "M"]].forEach((r) => cag.appendRow(r));
ptca.appendRow(["01/12/2026", "9101AP501", "9101/2026", "TESTA PATIENT", "49", "M"]);
const post = (action, p, key) => JSON.parse(G.doPost({ parameter: { app: "films" }, postData: { contents: JSON.stringify(Object.assign({ action, key: key === undefined ? "edit" : key }, p || {})) } }).getContent());
const links = (sh) => { const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), c = v[0].indexOf("Films"); return v.slice(1).map((r) => (c < 0 ? "" : String(r[c] || ""))); };

{ let e = post("filmList"); ok(e.ok && e.films.length === 0 && e.pcs.length === 0, "nothing yet", e); }
/* names, numbers */
const N = (p, f, d) => { const x = G.FILMS._number(p, f, d); return x ? x.n + "/" + x.y + (x.ap ? "+" + x.ap : "") : "-"; };
[["CATH/9498/AP-591/2026", "", "9498/2026+591"], ["CATH__9660_2026", "", "9660/2026"], ["CATH9586", "", "9586/2026"], ["9620_26", "", "9620/2026"], ["CATJH_9425_2026", "", "9425/2026"], ["CATH_9417_2027", "", "9417/2026"], ["9598_PPM907", "", "9598/2026"],
 ["CATH_9304_AP-544_2026_PART-2", "", "9304/2026+544"], ["CATH_CHECKCAG-40_2026", "", "-"], ["722026-202600000000000", "", "-"], ["", "CATH_9632_26", "9632/2026"], ["CATH/9697/AP-526/2025", "", "9697/2025+526"]].forEach((t) => ok(N(t[0], t[1], "2026-12-20") === t[2], "number of " + (t[0] || t[1]), N(t[0], t[1], "2026-12-20")));
{ const p = G.FILMS._person("TESTB PATIENT  M/49^^^^"); ok(p.name === "TESTB PATIENT" && p.age === "49" && p.sex === "M", "name, age and sex apart", p); const q = G.FILMS._person("SUNITA TEST 53/F"); ok(q.name === "SUNITA TEST" && q.age === "53" && q.sex === "F", "53/F", q); }
const A = G.FILMS._alike; ok(A("RAMESH PATIL", "PATIL RAMESH") > 0.9 && A("SAMEER KHAN", "SAMIRKHAN") > 0.6 && A("RAMESH PATIL", "SURESH PAWAR") < 0.55 && A("SHAIKH ANWAR", "SHAIKH SALIM") <= 0.65, "how alike two names are", [A("RAMESH PATIL", "PATIL RAMESH"), A("SAMEER KHAN", "SAMIRKHAN"), A("RAMESH PATIL", "SURESH PAWAR"), A("SHAIKH ANWAR", "SHAIKH SALIM")]);

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "films-")), IN = path.join(DIR, "in"), DISK = path.join(DIR, "disk"), H = path.join(DIR, "home");
[IN, DISK].forEach((d) => fs.mkdirSync(d)); execFileSync("python3", [path.join(__dirname, "make_dicom.py"), IN]);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const age = (d, min) => walk(d).forEach((f) => { const t = Date.now() / 1000 - min * 60; fs.utimesSync(f, t, t); });
const calls = []; let down = false, onDown = null;
/* Drive's upload address: a whole file, a cut one, or refused */
let drive = "ok", ups = 0; { const F = G.UrlFetchApp, old = F.fetchAll; F.fetchAll = (q) => (/upload\/drive/.test(q[0].url) ? q.map((x, n) => { const m = /\r\n\r\n(\{.*?\})\r\n--[\s\S]*?base64\r\n\r\n([A-Za-z0-9+\/=]+)\r\n--/.exec(x.payload), o = JSON.parse(m[1]); let b = Buffer.from(m[2], "base64"); if (drive === "refused" || (drive === "mixed" && n === 0)) return { getResponseCode: () => 403, getContentText: () => "no" }; if (drive === "mixed" && n === 1) b = b.slice(0, 50); ups++; const f = sim.allFolders[o.parents[0]].createFile(G.Utilities.newBlob(sim.toSigned(b), o.mimeType, o.name)); return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ id: f.getId(), size: String(b.length) }) }; }) : old(q)); }
let oldSheet = false;   // a registry script from before 14.23
let tidyWait = 0, tidied = 0;   // how long the registry needs to match films and ECGs
const srv = http.createServer((q, s) => { let b = ""; q.on("data", (d) => { b += d; }); q.on("end", () => { if (down) { if (onDown) onDown(JSON.parse(b).action); s.statusCode = 503; return s.end("busy"); } calls.push(JSON.parse(b).action); if (oldSheet && JSON.parse(b).action === "filmSkip") return s.end(JSON.stringify({ ok: false, error: "needs the edit key" })); if (oldSheet) b = b.replace(/"later":true/, '"later":0'); const give = (x) => (JSON.parse(b).action === "filmTidy" ? setTimeout(() => { tidied++; s.end(x); }, tidyWait) : s.end(x)); give(G.doPost({ parameter: { app: new URL(q.url, "http://x").searchParams.get("app") }, postData: { contents: b } }).getContent()); }); });
const wrap = path.join(DIR, "aged.ps1");   // Linux gives every file "made now" as its creation time; Windows' own copy keeps it. The test's ages are the write times.
fs.writeFileSync(wrap, "\ufeff" + fs.readFileSync(SRC, "utf8").replace("$f.CreationTimeUtc -gt $new -and", "$false -and").replace(/function StartIt\(\) \{.*\}/, "function StartIt() { }").replace("Start-Sleep 6;", "").replace(/quietMinutes = \d+;/, "quietMinutes = 30;"));
const env = Object.assign({}, process.env, { POWERSHELL_TELEMETRY_OPTOUT: "1", DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: "1", no_proxy: "127.0.0.1", NO_PROXY: "127.0.0.1", FILM_FFMPEG: execFileSync("which", ["ffmpeg"]).toString().trim(), COMPUTERNAME: "TEST PC" });
const ps = (args) => new Promise((r) => { const c = spawn(PS, ["-NoProfile", "-File", wrap].concat(args, ["-Home2", H]), { env, stdio: ["ignore", "pipe", "pipe"] }); let o = ""; c.stdout.on("data", (d) => { o += d; }); c.stderr.on("data", (d) => { o += d; }); c.on("close", (code) => r({ code, o })); });
(async () => {
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  age(IN, 600); age(path.join(IN, "CATH_9104_2026"), 15);                      // arrived 15 minutes ago: not finished
  const whole = walk(IN).map((f) => f + fs.readFileSync(f).toString("base64")).sort().join();
  let r = await ps(["-Setup", "-Source", IN, "-Drive", DISK, "-CopyOnly"]); ok(/Ready\./.test(r.o), "copy only without a registry address", r);
  r = await ps(["-Once", "-Only", "CATH_9102_2026"]); ok(fs.readdirSync(path.join(DISK, "LTMGH cath films/2026")).join() === "CATH_9102_2026" && !calls.length, "one case by name, and no call to the registry", [r, calls]); fs.rmSync(path.join(DISK, "LTMGH cath films/2026"), { recursive: true }); fs.rmSync(path.join(H, "done.json"));
  r = await ps(["-Setup", "-Url", "http://127.0.0.1:" + srv.address().port + "/", "-Source", IN, "-Drive", DISK, "-CopyOnly"]); const code = (/code there is\s+([0-9a-f]{6})/.exec(r.o) || [])[1];
  ok(r.code === 0 && code, "set-up gives a code to allow", r);
  const cfg = fs.readFileSync(path.join(H, "settings.json"), "utf8"); ok(!/"plain"/.test(cfg), "settings hold no plain key"); 
  r = await ps(["-Once"]); ok(calls.every((c) => c === "filmPing"), "nothing is sent before a person allows it", [r, calls]);
  ok(post("filmList", {}, "wrong").ok === false && post("filmPc", { code, allow: true }, "wrong").ok === false, "the page needs the edit key");
  let j = post("filmPc", { code, allow: true }); ok(j.ok && j.pcs.length === 1 && j.pcs[0].ok && j.pcs[0].pc === "TEST PC", "allowed from the app", j);
  r = await ps(["-Once"]); ok(calls.every((c) => c === "filmPing") && !Object.values(sim.allFiles).some((f) => f._f.mime === "video/mp4"), "copy only: nothing sent", [r, calls]);
  r = await ps(["-Setup", "-Url", "http://127.0.0.1:" + srv.address().port + "/", "-Source", IN, "-Drive", DISK]); ok(/Ready\./.test(r.o), "set up again: still allowed", r);
  r = await ps(["-Once"]);
  const D = path.join(DISK, "LTMGH cath films", "2026"), rel = "001/SERIES001/HDNXA000", log = () => fs.readFileSync(path.join(H, "log.txt"), "utf8"), vids = () => Object.values(sim.allFiles).filter((f) => f._f.mime === "video/mp4" && !f._f.trashed);
  ok(["CATH_9101_AP-501_2026", "CATH_9102_2026", "CATH_9103_2026", "CATH_9105_2026"].every((c) => fs.readFileSync(path.join(D, c, rel)).equals(fs.readFileSync(path.join(IN, c, rel)))) && fs.existsSync(path.join(D, "CATH_9101_AP-501_2026/001/DICOMDIR")), "whole copies on the hard drive", r);
  ok(!fs.existsSync(path.join(D, "CATH_9104_2026")), "a case still coming in is left alone");
  ok(!walk(D).some((f) => /\.part$/.test(f)) && /^[0-9a-f]{64}  001/m.test(fs.readFileSync(path.join(D, "CATH_9102_2026/checksums.txt"), "utf8")), "checksums kept, no half files");
  j = post("filmList", { fresh: 1 }); const by = (n) => j.films.find((f) => f.name === n) || {};
  ok(j.films.length === 4, "every study is listed", j.films.map((f) => [f.name, f.st, f.videos]));
  ok(by("TESTA PATIENT").videos === 2 && by("RAW SAMPLE").videos === 1 && by("IMPLICIT SAMPLE").videos === 1 && by("CUT SHORT").videos === 0, "the newest cases are loaded without asking; none of a damaged film", [j.films, r.o]);
  const cut = post("filmState", { film: by("CUT SHORT").id }); ok(/not complete/.test(cut.runs[0].e), "why there is none is said", cut);
  ok(by("TESTA PATIENT").st === "linked" && by("TESTA PATIENT").hits.length === 2 && by("TESTA PATIENT").age === "49" && by("TESTA PATIENT").copied, "number and name agree: the CAG and the PTCA", by("TESTA PATIENT"));
  ok(by("RAW SAMPLE").st === "check" && by("RAW SAMPLE").cand[0].name === "SOMEONE ELSE", "right number, other name: a person decides", by("RAW SAMPLE"));
  ok(by("IMPLICIT SAMPLE").st === "linked" && by("IMPLICIT SAMPLE").hits[0].no === "9999/2026", "a misread number: found by name, age and day", by("IMPLICIT SAMPLE"));
  const id = by("TESTA PATIENT").id; ok(links(cag)[0].endsWith("films.html?film=" + id) && links(cag)[1] === "" && links(cag)[2] && links(ptca)[0].endsWith("?film=" + id), "links in the registry", [links(cag), links(ptca)]);
  ok(vids().length === 4 && vids().every((f) => /^CATH_[\w\-]+_run\d\d_\w{4}\.mp4$/.test(f._f.name) && !/TESTA|SAMPLE/i.test(sim.toBuf(f._f.bytes).toString("latin1") + f._f.name)), "no name in a video or its file name", vids().map((f) => f._f.name));
  j = post("filmGet", { film: id }); const k = j.film.list[0]; ok(k.r === 15 && k.a === 31 && k.b === -3 && k.c === 8 && j.film.list.map((x) => x.n).join() === "1,3", "runs with speed and angles", j.film.list);
  j = post("filmRun", { film: id, k: k.k }); const mp4 = path.join(DIR, "x.mp4"); fs.writeFileSync(mp4, Buffer.from(j.b64, "base64"));
  const pr = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_streams", "-of", "json", mp4])); ok(pr.streams[0].codec_name === "h264" && pr.streams[0].nb_read_frames === "8" && pr.streams[0].pix_fmt === "yuv420p" && pr.streams[0].r_frame_rate === "15/1", "the video plays: H.264, every frame, right speed", pr.streams[0]);
  calls.length = 0; r = await ps(["-Once"]); ok(!calls.includes("filmVideos") && !calls.includes("filmFail"), "nothing is sent twice, a damaged run is not tried again", calls);

  // thirty newer cases come in: the older ones' videos go, and only theirs
  const other = sim.DriveApp.createFolder("Something else").createFile(G.Utilities.newBlob([1, 2, 3], "video/mp4", "other_run01_abcd.mp4")), pcTok = "b".repeat(64), pcCode = post("filmPing", { token: pcTok, pc: "SECOND" }).code; post("filmPc", { code: pcCode, allow: true });
  const nid = (n) => String(n).padStart(20, "0"), many = []; for (let i = 0; i < 30; i++) many.push({ id: nid(100 + i), folder: "CATH_" + (9200 + i) + "_2026", pid: "CATH/" + (9200 + i) + "/2026", name: "NEWER SAMPLE M/50", date: "20261208", runs: { k: nid(500 + i), n: 1, d: "Left Coronary", a: 1, b: 1, f: 30, r: 15 } });
  let s = post("filmStudies", { token: pcTok, studies: many }); ok(s.ok && s.listed === 30 && !s.bad.length, "a batch of cases is listed at once", s);
  s = post("filmStudies", { token: pcTok, studies: { id: "bad", folder: "X" } }); ok(s.ok && s.bad.length === 1, "a bad one is named and stops nothing", s);
  s = post("filmWant", { token: pcTok, trim: true }); ok(s.items.length === 30 && s.items.every((x) => /^CATH_92/.test(x.folder)) && s.trimmed === 3 && vids().length === 1 && !other._f.trashed, "the 30 newest are wanted; the videos of older cases are deleted, no other file", [s.trimmed, s.items.length, vids().map((f) => f._f.name)]);
  ok(walk(IN).length === 8 && fs.existsSync(path.join(D, "CATH_9102_2026", rel)), "the films themselves are all there");
  j = post("filmList", { fresh: 1 }); ok(by("TESTA PATIENT").videos === 0 && links(cag)[0].endsWith(id), "the link stays on the case");
  many.forEach((m) => post("filmFail", { token: pcTok, id: m.id, ks: m.runs.k, why: "made up" }));

  // an older case is opened: asked of the PC, made and sent; taken from the hard drive when the PC no longer has it
  s = post("filmAsk", { film: id }); ok(s.missing === 2 && s.pc >= 0 && s.runs.every((x) => !x.ok), "opened: asked of the PC", s);
  calls.length = 0; r = await ps(["-Once"]); j = post("filmState", { film: id }); ok(j.runs.every((x) => x.ok) && calls.indexOf("filmVideos") < calls.indexOf("filmStudies") + (calls.includes("filmStudies") ? 0 : 1e9) && /opened in the app/.test(log()), "made and sent before anything else", [calls, r.o]);
  { const seq = vids().filter((f) => /9101/.test(f._f.name)).sort((a, b) => a._f.created - b._f.created || (a._f.id < b._f.id ? -1 : 1)); ok(seq[0]._f.name.includes("run01"), "the angiogram before the fluoroscopy"); }
  s = post("filmWant", { token: pcTok, trim: true }); ok(s.trimmed === 0, "an opened case is kept"); sim.clock.now += 8 * 86400000; s = post("filmWant", { token: pcTok, trim: true }); ok(s.trimmed === 1 && vids().length === 1, "and goes 7 days later", [s, vids().length]);
  j = post("filmList"); const raw0 = by("RAW SAMPLE"); fs.renameSync(path.join(IN, "CATH_9102_2026"), path.join(DIR, "gone")); post("filmAsk", { film: raw0.id }); r = await ps(["-Once"]); ok(post("filmState", { film: raw0.id }).runs[0].ok, "gone from the PC: taken from the hard drive", r);
  sim.clock.now += 8 * 86400000; post("filmWant", { token: pcTok, trim: true }); fs.renameSync(DISK, DISK + "x"); post("filmAsk", { film: raw0.id }); r = await ps(["-Once"]); s = post("filmState", { film: raw0.id }); ok(!s.runs[0].ok && /hard drive is not connected/.test(s.runs[0].e), "neither is there: said so", s);
  fs.renameSync(DISK + "x", DISK); s = post("filmAsk", { film: raw0.id }); ok(!s.runs[0].e, "asking again tries again"); r = await ps(["-Once"]); ok(post("filmState", { film: raw0.id }).runs[0].ok, "and it comes", r); fs.renameSync(path.join(DIR, "gone"), path.join(IN, "CATH_9102_2026"));
  // the viewer deleted one film of a case, or left its folder empty: the rest comes from the hard drive
  { const C1 = path.join(IN, "CATH_9101_AP-501_2026"), two = walk(C1).filter((f) => /HDNXA/.test(f)), want = async (w) => { sim.clock.now += 8 * 86400000; post("filmWant", { token: pcTok, trim: true }); post("filmAsk", { film: id }); const q = await ps(["-Once"]), st = post("filmState", { film: id }); ok(st.runs.length === 2 && st.runs.every((x) => x.ok), w, [st, q.o]); };
    fs.cpSync(C1, path.join(DIR, "keep"), { recursive: true, preserveTimestamps: true }); fs.rmSync(two[0]); age(C1, 600); await want("one film deleted by the viewer: taken from the hard drive"); two.slice(1).forEach((f) => fs.rmSync(f)); await want("the folder left empty: the same"); ok(two.every((f) => fs.existsSync(path.join(D, path.relative(IN, f)))), "the copies stay when the viewer deletes"); fs.rmSync(C1, { recursive: true }); fs.cpSync(path.join(DIR, "keep"), C1, { recursive: true, preserveTimestamps: true }); }

  // the running program answers within its 20 seconds, also between passes
  // the registry answers at once; the matching, here slower than the PC would wait, is done meanwhile
  { const n = calls.length; let a = post("filmPing", { token: pcTok, later: true }), b2 = post("filmPing", { token: pcTok }); ok(a.allowed && a.tidy === true && b2.allowed && b2.tidy === undefined && post("filmTidy", { token: "c".repeat(64) }).ok === false && post("filmTidy", { token: pcTok }).ok, "an older program is answered as before, and a stranger cannot start the matching", [a, b2]);
    calls.length = 0; oldSheet = true; r = await ps(["-Once"]); oldSheet = false; ok(r.code === 0 && !calls.includes("filmTidy"), "an older registry script: nothing else is asked", calls); calls.length = 0; r = await ps(["-Once"]); ok(calls.filter((c) => c === "filmTidy").length === 1 && calls.indexOf("filmTidy") === calls.length - 1, "the matching comes last", calls); tidied = 0; tidyWait = 45000; }
  { const live = spawn(PS, ["-NoProfile", "-File", wrap, "-Home2", H], { env, stdio: "ignore" }); await new Promise((q) => { const t = setInterval(() => { if (calls.filter((c) => c === "filmWant").length >= 2 || !live.pid) { clearInterval(t); q(); } }, 200); calls.length = 0; });
    ok(calls.includes("filmTidy") && !tidied, "the matching is asked for, and not waited for", calls);
    sim.clock.now += 8 * 86400000; post("filmWant", { token: pcTok, trim: true }); ok(!post("filmState", { film: id }).runs[0].ok, "the case is no longer loaded");
    await new Promise((q) => setTimeout(q, 1500)); sim.clock.now += 5000; post("filmAsk", { film: id }); const t0 = Date.now(); while (Date.now() - t0 < 40000 && !post("filmState", { film: id }).runs[0].ok) await new Promise((q) => setTimeout(q, 300)); const took = (Date.now() - t0) / 1000;
    ok(took < 26 && !tidied, "a waiting person gets the first run, also while the registry is matching", [took, tidied]); tidyWait = 0; console.log("  first run after " + took.toFixed(1) + " s"); live.kill("SIGKILL"); await new Promise((q) => setTimeout(q, 300)); }

  // a new program started while the old one is still closing waits for it
  { const run = () => spawn(PS, ["-NoProfile", "-File", wrap, "-Home2", H], { env, stdio: "ignore" }), started = () => (log().match(/  Started/g) || []).length, until = async (f, ms) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await new Promise((q) => setTimeout(q, 150)); return f(); };
    const n = started(), one = run(); await until(() => started() > n, 15000); const two = run(); await new Promise((q) => setTimeout(q, 3000)); const waits = started() === n + 1; one.kill("SIGKILL"); ok(waits && await until(() => started() === n + 2, 12000), "the new program waits for the old one to close", started() - n); two.kill("SIGKILL"); await new Promise((q) => setTimeout(q, 300)); }

  // several runs in one call: side by side, and the plain way where Drive refuses or cuts one short
  { const pcs = post("filmPing", { token: "d".repeat(64), pc: "THIRD" }); post("filmPc", { code: pcs.code, allow: true }); const T = "d".repeat(64), mk = (n) => String(n).padStart(20, "0"), good = fs.readFileSync(mp4).toString("base64"), size = fs.statSync(mp4).size;
    const go = (f, how) => { drive = how; ups = 0; const ks = [1, 2, 3, 4].map((x) => mk(f * 10 + x)); post("filmStudies", { token: T, studies: [{ id: mk(f), folder: "CATH_" + (9300 + f % 100) + "_2026", pid: "CATH/" + (9300 + f % 100) + "/2026", name: "BATCH SAMPLE M/50", date: "20261209", runs: ks.map((k, n) => ({ k, n: n + 1, d: "Left Coronary", a: 1, b: 1, f: 30, r: 15 })) }] });
      const a = post("filmVideos", { token: T, id: mk(f), runs: ks.slice(0, 3).map((k) => ({ k, b64: good })).concat([{ k: ks[0], b64: good }, { k: ks[3], b64: "AAAAAAAAAAAAAAAAAAAAAAAA" }, { k: mk(999999), b64: good }]) }), live = vids().filter((x) => x._f.name.startsWith("CATH_" + (9300 + f % 100))); drive = "ok"; return { a, live, st: post("filmState", { film: mk(f) }).runs.map((x) => (x.ok ? 1 : 0)).join("") }; };
    for (const [f, how, want] of [[7001, "ok", 3], [7002, "refused", 0], [7003, "mixed", 2]]) { const x = go(f, how); ok(x.a.ok && x.a.stored.length === 3 && x.a.bad.length === 2 && x.st === "1110" && x.live.length === 3 && x.live.every((v) => v._f.bytes.length === size) && ups === want, "three runs in one call, Drive " + how, [x.a, x.st, x.live.length, ups]); }
    ok(post("filmVideos", { token: "e".repeat(64), id: mk(7001), runs: [] }).ok === false, "only an allowed PC"); }

  // a new case while the program runs: noticed without waiting for the next round, not while a file is still written, copied and listed
  { const F2 = path.join(H, "settings.json"), keep = fs.readFileSync(F2, "utf8"), o = JSON.parse(keep); o.quietMinutes = 0.1; fs.writeFileSync(F2, JSON.stringify(o)); const quick = path.join(DIR, "quick.ps1"); fs.writeFileSync(quick, fs.readFileSync(wrap, "utf8").replace("[math]::Min(20,", "[math]::Min(1,"));
    const st4 = walk(path.join(IN, "CATH_9104_2026")).map((f) => [f, fs.statSync(f).mtime]); const live = spawn(PS, ["-NoProfile", "-File", quick, "-Home2", H], { env, stdio: "ignore" }), until = async (f, ms) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await new Promise((q) => setTimeout(q, 100)); return f(); };
    calls.length = 0; await until(() => calls.filter((c) => c === "filmWant").length >= 2, 20000); await new Promise((q) => setTimeout(q, 2500)); const NEW = path.join(IN, "CATH_9106_2026/001/SERIES001"), to = path.join(D, "CATH_9106_2026", rel), src = fs.readFileSync(path.join(IN, "CATH_9105_2026", rel));
    calls.length = 0; fs.mkdirSync(NEW, { recursive: true }); const fd = fs.openSync(path.join(NEW, "HDNXA000"), "w"); let early = false; for (let i = 0; i < 4; i++) { fs.writeSync(fd, src.subarray(i * src.length >> 2, (i + 1) * src.length >> 2)); await new Promise((q) => setTimeout(q, 1500)); early = early || fs.existsSync(to); } fs.closeSync(fd); const t0 = Date.now();
    const came = await until(() => fs.existsSync(to) && calls.includes("filmStudies"), 30000), took = (Date.now() - t0) / 1000; ok(!early && came && fs.readFileSync(to).equals(src) && took < 20, "a new case is copied whole and listed soon after its last byte", [early, came, took]); console.log("  new case after " + took.toFixed(1) + " s (6 s of waiting)");
    live.kill("SIGKILL"); await new Promise((q) => setTimeout(q, 300)); fs.rmSync(path.join(IN, "CATH_9106_2026"), { recursive: true }); fs.writeFileSync(F2, keep); st4.forEach(([f, t]) => fs.utimesSync(f, t, t)); }

  // every shoot in two sizes: one run each, the larger; a list made by the older program is put right when the case is opened
  { execFileSync("python3", [path.join(__dirname, "make_dicom.py"), IN, "two"]); const C2 = path.join(IN, "CATH_9107_2026"); age(C2, 600); r = await ps(["-Once"]); let f2 = post("filmList").films.find((f) => f.name === "TWO SIZES"); const g = () => post("filmGet", { film: f2.id }).film.list, wide = (k) => { fs.writeFileSync(mp4 + "2", Buffer.from(post("filmRun", { film: f2.id, k }).b64, "base64")); return JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", mp4 + "2"])).streams[0].width; };
    let l = g(); ok(l.length === 2 && l.map((x) => x.n).join() === "1,2" && l.every((x) => x.ok && wide(x.k) === 128), "a case in two sizes: each shoot once, the larger one", [l, r.o]); ok(walk(path.join(D, "CATH_9107_2026")).filter((f) => /HDNXA/.test(f)).length === 4, "both sizes are on the hard drive");
    const small = execFileSync("python3", ["-c", "import pydicom,hashlib,sys\nfor p in sys.argv[1:]: print(hashlib.sha1(str(pydicom.dcmread(p, stop_before_pixels=True).SOPInstanceUID).encode()).hexdigest()[:20])", path.join(C2, "001/SERIES001/HDNXA001"), path.join(C2, "001/SERIES002/HDNXA001")]).toString().trim().split("\n");
    post("filmStudies", { token: pcTok, studies: [{ id: f2.id, folder: "CATH_9107_2026", pid: "CATH/9107/2026", name: "TWO SIZES M/60", date: "20261209", runs: small.map((k, i) => ({ k, n: i + 1, d: "Left Coronary", a: 31, b: -3, f: 8, r: 15 })) }] }); const many2 = g().length; oldSheet = true; post("filmAsk", { film: f2.id }); r = await ps(["-Once"]); oldSheet = false; ok(r.code === 0 && g().length === 4 && g().every((x) => x.ok), "with an older registry script both sizes are sent, and nothing stops", [g(), r.o]); post("filmSkip", { token: pcTok, id: f2.id, ks: small });
    post("filmStudies", { token: pcTok, studies: [{ id: f2.id, folder: "CATH_9107_2026", pid: "CATH/9107/2026", name: "TWO SIZES M/60", date: "20261209", runs: small.map((k, i) => ({ k, n: i + 1, d: "Left Coronary", a: 31, b: -3, f: 8, r: 15 })) }] }); post("filmAsk", { film: f2.id }); r = await ps(["-Once"]); l = g(); ok(many2 === 4 && l.length === 2 && l.every((x) => x.ok && !small.includes(x.k)) && post("filmList").films.find((f) => f.name === "TWO SIZES").runs === 2, "an older double list is put right, and nothing extra is sent", [many2, l, r.o]);
    ok(post("filmSkip", { token: pcTok, id: f2.id, ks: l.map((x) => x.k) }).ok === false && g().length === 2, "never the last run of a film"); fs.rmSync(C2, { recursive: true }); }

  // one run of a case lies in the neighbour's folder: both folders are asked, whichever was listed last, and the case keeps its own details
  { execFileSync("python3", [path.join(__dirname, "make_dicom.py"), IN, "stray"]); const A = path.join(IN, "CATH_9108_2026"), B = path.join(IN, "CATH_9109_2026"), ft = G.sheet("Films"), hd = ft.getRange(1, 1, 1, ft.getLastColumn()).getValues()[0], col = (h) => hd.indexOf(h) + 1;
    const find = (n) => post("filmList").films.find((f) => f.name === n), at = (id) => ft.getRange(1, 1, ft.getLastRow(), 1).getValues().findIndex((r) => r[0] === id) + 1, cell = (id, h) => ft.getRange(at(id), col(h)).getValue(), state = (id) => post("filmState", { film: id }).runs;
    const again = () => { const p = path.join(H, "done.json"), o = JSON.parse(fs.readFileSync(p, "utf8").replace(/^\ufeff/, "")); ["CATH_9108_2026", "CATH_9109_2026"].forEach((k) => { o[k].listed = ""; }); fs.writeFileSync(p, JSON.stringify(o)); };
    for (const first of [A, B]) {                                              // the newest is listed first: both orders
      age(A, first === A ? 300 : 600); age(B, first === A ? 600 : 300); if (first === B) again(); r = await ps(["-Once"]); const c = find("SPLIT CASE"), nb = find("NEIGHBOUR CASE");
      ok(c && nb && c.runs === 4 && nb.runs === 1 && cell(c.id, "Folder on the PC") === "CATH_9108_2026" && c.n === "9108/2026" && JSON.parse(cell(c.id, "Runs (data)")).map((x) => x.p || "").join() === ",,,CATH_9109_2026", "two folders: the one with most runs names the case", [c, nb, r.o]); ok(state(c.id).every((x) => x.ok) && state(nb.id).every((x) => x.ok), "two folders: every run is sent", [state(c.id), r.o]); }
    // as the script before 14.31 left it: the neighbour's folder in the row, and the runs of the case's own folder marked as failed
    const id = find("SPLIT CASE").id, n = at(id); ft.getRange(n, col("Folder on the PC")).setValue("CATH_9109_2026"); ft.getRange(n, col("Videos")).setValue(0);
    ft.getRange(n, col("Runs (data)")).setValue(JSON.stringify(JSON.parse(cell(id, "Runs (data)")).map((x) => { delete x.p; x.f = ""; if (x.n < 4) x.e = "the run was not found"; return x; }))); again(); r = await ps(["-Once"]); r = await ps(["-Once"]);
    ok(cell(id, "Folder on the PC") === "CATH_9108_2026" && state(id).length === 4 && state(id).every((x) => x.ok), "an older row is put right when its folders are listed again", [cell(id, "Folder on the PC"), state(id), r.o]);
    fs.renameSync(A, A + "x"); fs.renameSync(path.join(D, "CATH_9108_2026"), path.join(D, "CATH_9108_2026x")); age(A + "x", 200); r = await ps(["-Once"]); ok(cell(id, "Folder on the PC") === "CATH_9108_2026x" && state(id).length === 4, "a renamed folder is followed", [cell(id, "Folder on the PC"), r.o]);
    fs.rmSync(A + "x", { recursive: true }); fs.rmSync(B, { recursive: true }); ["CATH_9108_2026x", "CATH_9109_2026"].forEach((x) => fs.rmSync(path.join(D, x), { recursive: true, force: true })); }

  // older films in another folder of the hard drive, as an archive keeps them: listed once, played from there, nothing touched
  { const OLD = path.join(DISK, "LTMGH cath films other folders"), uid = execFileSync("python3", ["-c", "import pydicom,sys; print(pydicom.dcmread(sys.argv[1], stop_before_pixels=True).StudyInstanceUID)", path.join(D, "CATH_9101_AP-501_2026", rel)]).toString().trim();
    execFileSync("python3", [path.join(__dirname, "make_dicom.py"), OLD, "older", uid]); const snap = () => walk(OLD).map((f) => f + fs.statSync(f).mtimeMs + fs.readFileSync(f).toString("base64")).sort().join(), was = snap(), n0 = post("filmList").films.length;
    r = await ps(["-Older", path.join(DISK, "nowhere")]); ok(r.code === 2 && /not found/.test(r.o), "a folder that is not there", r); r = await ps(["-Older", path.join(DISK, "LTMGH cath films")]); ok(r.code === 2, "not the folder of the copies itself", r);
    r = await ps(["-Older", OLD]); ok(r.code === 0 && /Older films ready: 4\./.test(r.o) && /1 are kept already/.test(r.o), "four older cath films; not the CT, the one kept already, or a damaged file", r);
    calls.length = 0; r = await ps(["-Once"]); let L = post("filmList", { fresh: 1 }).films, o = (n) => L.find((f) => f.name === n) || {}; ok(L.length === n0 + 4 && o("OLDA SAMPLE").runs === 2 && o("OLDA SAMPLE").n === "9201/2025" && o("OLDA SAMPLE").copied && o("OLDB SAMPLE").ap === "77" && o("OLDA SAMPLE").folder === "OLDER_CATH_9201_2025" && /^OLDER_[0-9a-f]{6}$/.test(o("OLDD SAMPLE").folder), "listed with number and name", [L.slice(-5), r.o]);
    ok(!/KEPT/.test(JSON.stringify(L)) && !calls.includes("filmVideos"), "older films are sent only when opened", calls); calls.length = 0; await ps(["-Once"]); ok(!calls.includes("filmStudies"), "listed once", calls);
    for (const nm of ["OLDA SAMPLE", "OLDB SAMPLE", "OLDC SAMPLE", "OLDD SAMPLE"]) post("filmAsk", { film: o(nm).id }); r = await ps(["-Once"]);
    const grey = (nm) => { const f = o(nm).id, l = post("filmGet", { film: f }).film.list, x = l[0]; if (!x || !x.ok) return [l]; fs.writeFileSync(mp4, Buffer.from(post("filmRun", { film: f, k: x.k }).b64, "base64")); const b = execFileSync("ffmpeg", ["-v", "error", "-i", mp4, "-frames:v", "1", "-pix_fmt", "gray", "-f", "rawvideo", "-"]); return [2, 16, 32, 48, 61].map((i) => b[64 * 32 + i]); };
    const A = grey("OLDA SAMPLE"), B = grey("OLDB SAMPLE"), c = grey("OLDC SAMPLE"), d = grey("OLDD SAMPLE"), near = (g, w) => g.length === 5 && g.every((v, i) => Math.abs(v - w[i]) <= 9); ok(post("filmState", { film: o("OLDA SAMPLE").id }).runs.every((x) => x.ok) && A.length === 5 && near(A, B), "without its first 132 bytes, packed or not: the same picture", [A, B, r.o, log().slice(-900)]);
    ok(near(c, [0, 2, 131, 255, 255]), "4096 shades: the part the film says to show", c); ok(near(d, [8, 65, 130, 194, 247]), "1024 shades, packed: all of them", d);
    ok(vids().filter((f) => /OLDER/.test(f._f.name)).length === 5 && !vids().some((f) => /SAMPLE/.test(f._f.name)) && snap() === was, "no name in a file name, and the older films are untouched", vids().map((f) => f._f.name));
    sim.clock.now += 8 * 86400000; post("filmWant", { token: pcTok, trim: true }); }

  // registry away: copying goes on
  age(path.join(IN, "CATH_9104_2026"), 45); down = true; r = await ps(["-Once"]); ok(r.code === 2 && fs.existsSync(path.join(D, "CATH_9104_2026", rel)), "registry not reachable: the copying goes on", r); down = false;
  r = await ps(["-Once"]); j = post("filmList"); ok(by("STILL COMING").runs === 1 && by("STILL COMING").copied, "listed when it is back", [r, by("STILL COMING")]);
  // something else already under that name on the drive
  fs.writeFileSync(path.join(D, "CATH_9102_2026", rel), "another file"); fs.rmSync(path.join(H, "done.json")); r = await ps(["-Once"]);
  ok(fs.readFileSync(path.join(D, "CATH_9102_2026", rel), "utf8") === "another file" && fs.readFileSync(path.join(D, "CATH_9102_2026", rel + " (2)")).equals(fs.readFileSync(path.join(IN, "CATH_9102_2026", rel))), "a different file of that name is never overwritten", r);
  fs.utimesSync(path.join(IN, "CATH_9104_2026", rel), new Date(), new Date()); fs.rmSync(path.join(H, "done.json")); calls.length = 0; await ps(["-Once"]); ok(!calls.includes("filmStudies") && !calls.includes("filmVideos"), "while a case is coming in, the program keeps still", calls);
  ok(walk(IN).map((f) => f + fs.readFileSync(f).toString("base64")).sort().join() === whole, "the films on the PC are untouched");
  r = await ps(["-Check"]); ok(/The hard drive is .*GB free/.test(r.o) && /The registry answers/.test(r.o), "Check says how it stands", r);
  // a person's decision, and the registry changing under it
  j = post("filmList"); const raw = by("RAW SAMPLE"); ok(!post("filmSet", { film: raw.id, caseId: raw.cand[0].id, caseName: raw.cand[0].name }).ok, "a decision needs a name");
  s = post("filmSet", { film: raw.id, caseId: raw.cand[0].id, caseName: raw.cand[0].name, by: "Dr Test" }); ok(s.ok && links(cag)[1].endsWith(raw.id), "linked by hand", [s, links(cag)]);
  cag.deleteRow(2); post("filmList", { fresh: 1 }); ok(links(cag)[0].endsWith(raw.id) && links(cag).length === 2, "rows moved: every link is still on its own case", links(cag));
  s = post("filmSet", { film: raw.id, by: "Dr Test" }); ok(links(cag)[0] === "" && post("filmList").films.find((f) => f.id === raw.id).st === "check", "undone");
  s = post("filmSet", { film: raw.id, none: true, by: "Dr Test" }); ok(post("filmList").films.find((f) => f.id === raw.id).st === "none", "none of them");
  G.handle({ postData: { contents: JSON.stringify({ action: "append", key: "edit", type: "CAG", year: "2026", headers: HC, values: ["03/12/2026", "9999/2026", "IMPLICIT SAMPLE", "61", "M"] }) } });
  ok(links(cag)[1] && G.listCases().find((c) => c.name === "IMPLICIT SAMPLE").films === links(cag)[1], "a case saved again keeps its link, and the app gets it", links(cag));
  s = post("filmPc", { code, allow: false }); ok(post("filmWant", { token: "c".repeat(64) }).ok === false && post("filmList").pcs.every((p) => p.pc !== "TEST PC"), "a PC can be sent away");
  // many new cases and a registry that does not answer: all are on the hard drive before it is even asked
  { const one = path.join(IN, "CATH_9102_2026"), N = [1, 2, 3, 4, 5].map((i) => "CATH_950" + i + "_2026"); N.forEach((n) => { fs.cpSync(one, path.join(IN, n), { recursive: true }); }); age(IN, 600); let before = null; const there = () => N.filter((n) => fs.existsSync(path.join(D, n, "checksums.txt"))).length;
    down = true; onDown = (a) => { if (a === "filmPing" && before === null) before = there(); }; r = await ps(["-Once"]); onDown = null; down = false; ok(there() === 5 && before === 5, "new cases are copied before the registry is told anything", [before, there(), r.o]); }
  srv.close(); fs.rmSync(DIR, { recursive: true, force: true }); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
