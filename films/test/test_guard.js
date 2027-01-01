/* The film viewer's nightly backup and the disk watch: the Cath lab PC's program against Films.gs, and a real SQL Server when there is one:
     docker run -d --user root -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD=... -e MSSQL_PID=Express -p 127.0.0.1:14333:1433 -v /tmp/sqlshare:/tmp/sqlshare mcr.microsoft.com/mssql/server:2019-latest
     FILM_SQL="Server=127.0.0.1,14333;User Id=sa;Password=...;TrustServerCertificate=True" SHARE=/tmp/sqlshare PWSH=/path/to/pwsh node films/test/test_guard.js
   Without FILM_SQL the database part is left out, and said so. */
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto"), { spawn } = require("child_process"), { makeSim } = require("../../echo/test/gas_sim.js");
const REPO = path.join(__dirname, "../.."), PS = process.env.PWSH || "pwsh", SQL = process.env.FILM_SQL || "";
let pass = 0, fail = 0; const ok = (c, w, x) => { if (c) pass++; else { fail++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 1200) : "")); } };
const sim = makeSim({ now: Date.now(), props: { EDIT_KEY: "edit" } }), G = sim.sandbox; sim.load(path.join(REPO, "apps-script/Code.gs")); sim.load(path.join(REPO, "apps-script/Films.gs"));
Object.assign(G.Utilities, { DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 }, computeDigest: (a, t) => sim.toSigned(crypto.createHash("sha256").update(t, "utf8").digest()) }); G.SpreadsheetApp.flush = G.SpreadsheetApp.flush || (() => {});
const post = (action, p, key) => JSON.parse(G.doPost({ parameter: { app: "films" }, postData: { contents: JSON.stringify(Object.assign({ action, key: key === undefined ? "edit" : key }, p || {})) } }).getContent());

/* what the app says for what a PC reports */
{ const T = "a".repeat(64), base = { v: 6, cases: 3, drive: "ok", freeGB: 900 }, good = { seen: true, bad: 0, badDrive: 0, stops: 0, spared: 32, sparedWas: 32, backup: true, backupHrs: 5, backupWhy: "", backupMB: 110 };
  const code = post("filmPing", { token: T, pc: "CATH" }).code, say = (g, i) => { post("filmPing", { token: T, info: Object.assign({}, base, i, g === null ? {} : { guard: Object.assign({}, good, g) }) }); const p = post("filmList").pcs[0]; return { t: p.warn.map((x) => x.sev + x.t).join("|"), n: post("filmAlerts").n }; };
  ok(post("filmAlerts").n === 0, "a PC not allowed raises nothing"); post("filmPc", { code, allow: true });
  let s = say({}); ok(s.t === "" && s.n === 0, "all well: silence", s); s = say(null); ok(s.t === "", "the program before this one reports no disk: silence", s);
  s = say({ bad: 85, badAt: "2026-12-31T15:50:09Z" }); ok(/^2.*85 errors.*31\/12\/2026 21:20.*replaced/.test(s.t) && s.n === 1, "disk errors, in Indian time", s);
  s = say({ stops: 2, stopAt: "2026-12-31T08:36:00Z" }); ok(/^1.*2 times.*14:06/.test(s.t) && s.n === 0, "sudden stops are said, but raise no number in the menu", s);
  s = say({ spared: 40, sparedWas: 32 }); ok(/from 32 to 40/.test(s.t) && s.n === 1, "more damaged blocks", s); s = say({ spared: 0, sparedWas: -1 }); ok(s.t === "", "a new disk: no comparison", s);
  s = say({ backupHrs: -1, backupWhy: "the hard drive is not connected" }, { drive: "absent" }); ok(s.n === 2 && /not been backed up yet. Reason: the hard drive is not connected/.test(s.t), "no backup, and why", s);
  s = say({ backupHrs: 40 }); ok(s.t === "", "40 hours: still well", s); sim.clock.now += 9 * 3600000; s = post("filmList").pcs[0].warn.map((x) => x.t).join("|"); ok(/last backup is 2 days old/.test(s) && /No sign of life since 9 h/.test(s), "the backup's age goes on while the PC is silent", s); sim.clock.now -= 9 * 3600000;
  s = say({ backup: false, backupHrs: -1 }); ok(s.t === "", "no viewer on that PC", s); s = say({ bad: "<b>x", backupWhy: "=x\u0000" + "y".repeat(900) }); ok(s.t.length < 400, "only numbers and short text are taken", s);
  ok(post("filmAlerts", {}, "wrong").ok === false, "needs the edit key"); post("filmPc", { code, allow: false }); }

const DIR = fs.mkdtempSync(path.join(process.env.SHARE || os.tmpdir(), "guard-")), IN = path.join(DIR, "in"), DISK = path.join(DIR, "disk"), H = path.join(DIR, "home"), V = path.join(DIR, "Softlink"), EV = path.join(DIR, "events.json");
[IN, DISK, V, path.join(V, "Viewer/sub")].forEach((d) => fs.mkdirSync(d, { recursive: true })); fs.writeFileSync(path.join(V, "Viewer/Viewer.exe.config"), "<made up/>"); fs.writeFileSync(path.join(V, "Viewer/sub/a.dll"), crypto.randomBytes(300000)); fs.writeFileSync(EV, "{}");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])), whole = () => walk(V).map((f) => f + fs.readFileSync(f).toString("base64")).sort().join();
/* Windows' own log and the disk's figures do not exist here: both come from a file. */
let src = fs.readFileSync(path.join(REPO, "films/pc/FilmKeeper.ps1"), "utf8"); const swap = (a, b) => { if (!src.includes(a)) throw new Error("the test no longer fits the program: " + a); src = src.replace(a, () => b); };
swap('try { return @(Get-WinEvent', 'if ($from) { $j = ConvertFrom-Json ([IO.File]::ReadAllText($env:FILM_EVENTS)); if ($j.broken) { throw "no right to read" }; return @(@($j."$id") | Where-Object { $_ } | ForEach-Object { @{ t = ([datetime]$_.t).ToUniversalTime(); d = [int]$_.d } }) }\n  try { return @(Get-WinEvent');
swap("[FilmTool]::Spared($own)", "[long](ConvertFrom-Json ([IO.File]::ReadAllText($env:FILM_EVENTS))).spared"); swap("$own = [FilmTool]::DiskOf($cfg.source)", "$own = 0"); swap("$ext = $(if ($d) { [FilmTool]::DiskOf($d) } else { -1 })", "$ext = 1"); src = src.replace(/function StartIt\(\) \{.*\}/, "function StartIt() { }");
const wrap = path.join(DIR, "prog.ps1"); fs.writeFileSync(wrap, "\ufeff" + src);
const env = Object.assign({}, process.env, { POWERSHELL_TELEMETRY_OPTOUT: "1", no_proxy: "127.0.0.1", NO_PROXY: "127.0.0.1", FILM_FFMPEG: "/bin/true", COMPUTERNAME: "TEST PC", FILM_VIEWER: V, FILM_EVENTS: EV });
const sh = (cmd, args, e) => new Promise((r) => { const c = spawn(cmd, args, { env: Object.assign({}, env, e), stdio: ["ignore", "pipe", "pipe"] }); let o = ""; c.stdout.on("data", (d) => { o += d; }); c.stderr.on("data", (d) => { o += d; }); c.on("close", (code) => r({ code, o })); });
const ps = (args, e) => sh(PS, ["-NoProfile", "-File", wrap].concat(args, ["-Home2", H]), e);
const sql = (text) => sh(PS, ["-NoProfile", "-Command", '$c = New-Object System.Data.SqlClient.SqlConnection($env:FILM_SQL); $c.Open(); $q = $c.CreateCommand(); $q.CommandTimeout = 120; $q.CommandText = $env:Q; "[" + $q.ExecuteScalar() + "]"'], { Q: text });
const srv = http.createServer((q, s) => { let b = ""; q.on("data", (d) => { b += d; }); q.on("end", () => s.end(G.doPost({ parameter: { app: "films" }, postData: { contents: b } }).getContent())); });
(async () => {
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const before = whole(), U = "http://127.0.0.1:" + srv.address().port + "/", setup = ["-Setup", "-Url", U, "-Source", IN, "-Drive", DISK], ROOT = path.join(DISK, "LTMGH viewer backup"), sets = () => (fs.existsSync(ROOT) ? fs.readdirSync(ROOT).sort() : []);
  if (SQL) { let r; for (let i = 0; i < 30; i++) { r = await sql("SELECT 1"); if (r.code === 0) break; await new Promise((q) => setTimeout(q, 1000)); }
    await sql("IF DB_ID('CIS5_TRIAL') IS NOT NULL DROP DATABASE CIS5_TRIAL; IF DB_ID('CIS5') IS NOT NULL DROP DATABASE CIS5; CREATE DATABASE CIS5"); r = await sql("ALTER DATABASE CIS5 SET RECOVERY SIMPLE; USE CIS5; SELECT TOP 50000 ROW_NUMBER() OVER (ORDER BY a.object_id) id, REPLICATE('made up ', 10) t, NEWID() u INTO Studies FROM sys.all_columns a CROSS JOIN sys.all_columns b; SELECT COUNT(*) FROM Studies"); ok(/\[50000\]/.test(r.o), "a made-up database", r); }
  let r = await ps(setup, SQL ? {} : { FILM_SQL: "" }); const code = (/code there is\s+([0-9a-f]{6})/.exec(r.o) || [])[1]; ok(r.code === 0 && code && (SQL ? /backed up every night/ : /No film viewer's database/).test(r.o), "set-up finds the viewer's database", r); post("filmPc", { code, allow: true });
  /* the watch */
  const now = Date.now(), iso = (h) => new Date(now - h * 3600000).toISOString(), put = (o) => fs.writeFileSync(EV, JSON.stringify(o)), pc = () => post("filmList").pcs[0];
  put({ 7: [{ t: iso(3), d: 0 }, { t: iso(30), d: 0 }, { t: iso(5), d: 1 }], 41: [{ t: iso(20), d: -1 }], spared: 32 }); r = await ps(["-Once"]); let p = pc();
  ok(p.i.g && p.i.g.seen && p.i.g.bad === 2 && p.i.g.badDrive === 1 && p.i.g.stops === 1 && p.i.g.spared === 32 && p.i.g.sparedWas === -1 && Math.abs(new Date(p.i.g.badAt) - (now - 3 * 3600000)) < 2000, "errors are told apart by disk and reach the app", [p, r]);
  { const f = path.join(H, "guard.json"), g = JSON.parse(fs.readFileSync(f)); g.spared = ["20260101|30"]; fs.writeFileSync(f, JSON.stringify(g)); put({ spared: 32 }); await ps(["-Once"]); p = pc(); ok(p.i.g.bad === 0 && p.warn.some((x) => /from 30 to 32/.test(x.t)), "a rise in damaged blocks is seen", p); g.spared = []; fs.writeFileSync(f, JSON.stringify(g)); }
  put({ broken: 1 }); r = await ps(["-Once"]); p = pc(); ok(r.code === 0 && p.i.g.seen === false && p.warn.some((x) => /could not be read/.test(x.t)), "a log that cannot be read is said and stops nothing", [p, r]); put({ spared: 32 });
  if (!SQL) console.log("  (no SQL Server given: the backup itself was not tested)");
  else {
    r = await ps(["-Backup"]); let d = sets(); ok(r.code === 0 && d.length === 1, "a backup", r); const B = path.join(ROOT, d[0] || "x"), list = walk(B).map((f) => path.relative(B, f)).sort();
    ok(["CIS5.bak", "READ ME.txt", "Softlink/Viewer/Viewer.exe.config", "Softlink/Viewer/sub/a.dll", "checksums.txt", "master.bak"].every((f) => list.includes(f)) && list.length === 6, "database, list of users, program folder", list);
    ok(fs.readFileSync(path.join(B, "checksums.txt"), "utf8").trim().split("\r\n").every((l) => crypto.createHash("sha256").update(fs.readFileSync(path.join(B, l.slice(66)))).digest("hex") === l.slice(0, 64)), "every checksum is right");
    const sum = "SELECT CONCAT(COUNT(*), '/', CHECKSUM_AGG(CHECKSUM(id, t, u))) FROM "; const a = await sql(sum + "CIS5.dbo.Studies");
    const t = await sql(`RESTORE DATABASE CIS5_TRIAL FROM DISK = N'${B}/CIS5.bak' WITH MOVE 'CIS5' TO '${DIR}/t.mdf', MOVE 'CIS5_log' TO '${DIR}/t.ldf'; ` + sum + "CIS5_TRIAL.dbo.Studies"); ok(t.code === 0 && /\[50000\//.test(t.o) && t.o.trim().endsWith(a.o.trim()), "a trial restore gives back every row", [a, t]); await sql("DROP DATABASE CIS5_TRIAL");
    await ps(["-Once"]); p = pc(); ok(p.i.g.backup && p.i.g.hrs >= 0 && p.i.g.hrs < 1 && !p.i.g.why && !p.warn.length, "the app knows of it", p);
    r = await ps(["-Backup"]); d = sets(); ok(r.code === 0 && d.length === 2 && !fs.existsSync(path.join(ROOT, d[1], "Softlink")), "the next one: a new folder, the unchanged program not again", [r, d]);
    /* when it runs: the program itself, with the last backup made yesterday, today, and failed just now */
    const f = path.join(H, "guard.json"), live = async (g, ms) => { fs.writeFileSync(f, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(f)), g))); const n = sets().length, c = spawn(PS, ["-NoProfile", "-File", wrap, "-Home2", H], { env, stdio: "ignore" }), t0 = Date.now(); while (Date.now() - t0 < ms && !(sets().length > n && /"why":""/.test(fs.readFileSync(f, "utf8")) && fs.existsSync(path.join(ROOT, sets().pop(), "READ ME.txt")))) await new Promise((q) => setTimeout(q, 200)); await new Promise((q) => setTimeout(q, 500)); c.kill("SIGKILL"); await new Promise((q) => setTimeout(q, 300)); return sets().length - n; };
    ok(await live({ last: iso(50), tried: iso(50) }, 40000) === 1, "two days old: made by itself"); ok(await live({ last: iso(0), tried: iso(2) }, 9000) === 0, "made today: not again"); ok(await live({ last: iso(50), tried: iso(0.5) }, 9000) === 0, "failed half an hour ago: waits an hour");
    /* trouble */
    fs.renameSync(DISK, DISK + "x"); r = await ps(["-Backup"]); ok(r.code === 2 && /hard drive is not connected/.test(r.o), "no hard drive: said", r); fs.renameSync(DISK + "x", DISK); const n = sets().length;
    r = await ps(["-Backup"], { FILM_SQL: SQL.replace(/14333/, "14334") }); await ps(["-Once"]); p = pc(); ok(r.code === 2 && p.i.g.why && p.i.g.hrs > 40 && p.warn.some((x) => /2 days old. Reason/.test(x.t)), "the database does not answer: not called a backup, and the reason reaches the app", [r, p]); ok(sets().length >= n, "older backups stay");
    ok(walk(ROOT).filter((x) => /CIS5\.bak$/.test(x)).length === 3, "every backup is still there", sets()); ok(!walk(DISK).some((x) => /\.part$/.test(x)), "no half files"); await sql("DROP DATABASE CIS5");
  }
  ok(whole() === before, "the viewer's own files are untouched"); r = await ps(["-Check"]); ok(/No disk errors in the last 7 days/.test(r.o) && /film viewer/i.test(r.o), "Check says it too", r);
  srv.close(); fs.rmSync(DIR, { recursive: true, force: true }); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("STOPPED", e); process.exit(1); });
