/* The typing PCs' program against a made-up registry, with PowerShell 7 on Linux. PWSH=/path/to/pwsh node word/test/test_watcher.js file-with-core.docx */
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), { spawn } = require("child_process");
const PS = process.env.PWSH || "pwsh", SRC = path.join(__dirname, "../watcher/WordWatcher.ps1"), DIR = fs.mkdtempSync(path.join(os.tmpdir(), "ww-")), IN = path.join(DIR, "in"), H = path.join(DIR, "home");
let pass = 0, fail = 0; const ok = (c, w, x) => { if (c) pass++; else { fail++; console.log("  ✗ " + w + (x !== undefined ? " → " + JSON.stringify(x).slice(0, 500) : "")); } };
const got = [], have = {}; let mode = "";
const srv = http.createServer((q, s) => { let b = ""; q.on("data", (d) => { b += d; }); q.on("end", () => { const m = JSON.parse(b); let a = { ok: true };
  if (mode === "down") { s.statusCode = 503; return s.end("busy"); }
  if (m.key !== "edit key é") a = { ok: false, error: "no edit key" };
  else if (m.action === "wordKnown") a.need = m.shas.filter((x) => !have[x]); else if (m.action === "wordInbox") { got.push(m); have[m.sha] = 1; }
  s.end(JSON.stringify(a)); }); });
const env = Object.assign({}, process.env, { POWERSHELL_TELEMETRY_OPTOUT: "1", DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: "1", LOCALAPPDATA: H, no_proxy: "127.0.0.1", NO_PROXY: "127.0.0.1" });
const ps = (args) => new Promise((r) => { const c = spawn(PS, ["-NoProfile"].concat(args), { env, stdio: ["ignore", "pipe", "pipe"] }); let o = ""; c.stdout.on("data", (d) => { o += d; }); c.stderr.on("data", (d) => { o += d; }); c.on("close", (code) => r({ code, o })); });
const old = (f, min) => { const t = Date.now() / 1000 - min * 60; fs.utimesSync(f, t, t); };
(async () => {
  await new Promise((r) => srv.listen(0, "127.0.0.1", r)); fs.mkdirSync(path.join(IN, "sub [1]"), { recursive: true }); fs.mkdirSync(H);
  const zip = (n, files) => { const d = fs.mkdtempSync(path.join(DIR, "z")); Object.keys(files).forEach((k) => { fs.mkdirSync(path.dirname(path.join(d, k)), { recursive: true }); fs.writeFileSync(path.join(d, k), files[k]); }); require("child_process").execFileSync("zip", ["-qr", path.join(IN, n), "."], { cwd: d }); old(path.join(IN, n), 30); };
  const core = "<c><cp:lastModifiedBy>Dr K &amp; R</cp:lastModifiedBy><dcterms:modified xsi:type=\"x\">2030-02-05T05:00:00Z</dcterms:modified></c>", rep = (x) => "<w:p><w:t>CORONARY ANGIO</w:t><w:t>GRAPHY REPORT " + x + "</w:t></w:p>";
  zip("sub [1]/corrected é.docx", { "word/document.xml": rep(1), "docProps/core.xml": core }); zip("ptca.docx", { "word/document.xml": "<w:t>PTCA &amp; STENTING REPORT</w:t>", "docProps/core.xml": core });
  zip("as downloaded.docx", { "word/document.xml": rep(2) }); zip("letter.docx", { "word/document.xml": "<w:t>Leave application</w:t>", "docProps/core.xml": core });
  zip("just saved.docx", { "word/document.xml": rep(3), "docProps/core.xml": core }); old(path.join(IN, "just saved.docx"), 1);
  zip("long name open now.docx", { "word/document.xml": rep(4), "docProps/core.xml": core }); fs.writeFileSync(path.join(IN, "~$ng name open now.docx"), "x");
  zip("before setup.docx", { "word/document.xml": rep(5), "docProps/core.xml": core }); old(path.join(IN, "before setup.docx"), 60 * 24 * 9);
  fs.writeFileSync(path.join(IN, "broken.docx"), "not a zip"); old(path.join(IN, "broken.docx"), 30);
  const parse = await ps(["-Command", "$e=$null;[void][Management.Automation.Language.Parser]::ParseFile('" + SRC + "',[ref]$null,[ref]$e);$e.Count"]); ok(parse.o.trim() === "0", "the program parses", parse.o);
  const cfg = async (key) => { const r = await ps(["-Command", "ConvertFrom-SecureString (ConvertTo-SecureString '" + key + "' -AsPlainText -Force)"]); fs.writeFileSync(path.join(H, "settings.json"), JSON.stringify({ url: "http://127.0.0.1:" + srv.address().port + "/", key: r.o.trim(), pc: "Typing PC 1", folders: [IN, "/not/there"], since: new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace("T", " "), quietMinutes: 5 })); };
  const once = () => ps(["-File", SRC, "-Once", "-Home2", H]);
  await cfg("wrong"); let r = await once(); ok(r.code === 2 && got.length === 0 && /no edit key/.test(r.o), "a wrong key sends nothing", r);
  await cfg("edit key é"); mode = "down"; r = await once(); ok(r.code === 2 && got.length === 0, "registry not reachable", r); mode = "";
  r = await once(); ok(r.code === 0 && got.length === 2, "sent after it came back: the two corrected reports only", [r, got.map((x) => x.name)]);
  const g = got.find((x) => /corrected/.test(x.name)) || {}; ok(g.name === "corrected é.docx" && g.savedBy === "Dr K & R" && /^2030-02-05 \d\d:\d\d$/.test(g.savedAt) && g.pc === "Typing PC 1" && Buffer.from(g.b64 || "", "base64").equals(fs.readFileSync(path.join(IN, "sub [1]/corrected é.docx"))), "name, person, time and bytes arrive whole", Object.assign({}, g, { b64: 0 }));
  r = await once(); ok(got.length === 2, "not sent again"); fs.copyFileSync(path.join(IN, "ptca.docx"), path.join(IN, "ptca copy.docx")); old(path.join(IN, "ptca copy.docx"), 20); await once(); ok(got.length === 2, "a copy of a sent file is not sent");
  zip("ptca2.docx", { "word/document.xml": "<w:t>PTCA &amp; STENTING REPORT again</w:t>", "docProps/core.xml": core }); fs.renameSync(path.join(IN, "ptca2.docx"), path.join(IN, "ptca.docx")); fs.unlinkSync(path.join(IN, "~$ng name open now.docx")); old(path.join(IN, "just saved.docx"), 9);
  await once(); ok(got.length === 5, "corrected again, closed in Word, and left alone for 5 minutes: sent", got.map((x) => x.name));
  // Check.cmd: what a person at the PC is told
  { const chk = async () => { const wrap = path.join(DIR, "chk.ps1"); fs.writeFileSync(wrap, "\ufefffunction Start-Process { }\nfunction Start-Sleep { }\n& '" + SRC + "' -Check -Home2 '" + H + "'\n"); return ps(["-File", wrap]); };
    r = await chk(); ok(/was not running/.test(r.o) && /did not start/.test(r.o) && /registry answers/.test(r.o) && /Folder not found: \/not\/there/.test(r.o) && /Reports sent: 5/.test(r.o) && /NOT RIGHT/.test(r.o), "a stopped watcher and a lost folder are named", r);
    ok(/Word files saved since set-up .*: \d+\. Still to be looked at: 0\./.test(r.o), "nothing is left behind", r.o);
    const live = spawn(PS, ["-NoProfile", "-Command", "Start-Sleep 60"], { env, stdio: "ignore" }); fs.writeFileSync(path.join(H, "running.txt"), String(live.pid)); await new Promise((q) => setTimeout(q, 800)); r = await chk(); ok(/watcher is running/.test(r.o), "a running one is seen", r); live.kill();
    ok(got.every((x) => x.info && x.info.v === 2 && x.info.folders === 1 && x.info.missing === 1), "folders watched and lost are told to the registry", got.map((x) => x.info)); }
  // set-up: each usual folder is watched on its own, a pasted path may have quotes, a wrong one is named and left out
  const U = path.join(DIR, "user"), H2 = path.join(DIR, "home2"), extra = path.join(DIR, "Dr sir's CAG, PTCA"); [path.join(U, "Downloads"), path.join(U, "Desktop"), path.join(U, "Documents"), extra].forEach((d) => fs.mkdirSync(d, { recursive: true }));
  const setup = async (folders) => { fs.rmSync(H2, { recursive: true, force: true });
    const wrap = path.join(DIR, "setup.ps1"); fs.writeFileSync(wrap, "\ufefffunction Read-Host { param([string]$p, [switch]$AsSecureString) if ($AsSecureString) { return (ConvertTo-SecureString 'k' -AsPlainText -Force) }; if ($p -like 'Registry*') { return 'https://script.google.com/macros/s/x/exec' }; if ($p -like 'Other folders*') { return $env:MORE }; return '' }\nfunction Invoke-WebRequest { return @{ Content = '{\"ok\":true,\"need\":[]}' } }\nfunction Start-Process {}\n& '" + SRC + "' -Setup -Home2 '" + H2 + "'\n");
    Object.assign(env, { HOME: U, USERPROFILE: U, MORE: folders }); const q = await ps(["-File", wrap]); let c = null; try { c = JSON.parse(fs.readFileSync(path.join(H2, "settings.json"), "utf8")).folders; } catch (e) {} return { o: q.o, c }; };
  const usual = ["Downloads", "Desktop", "Documents"].map((x) => path.join(U, x));
  r = await setup(""); ok(JSON.stringify(r.c) === JSON.stringify(usual), "Downloads, Desktop and Documents are watched, each as its own folder", r);
  r = await setup('"' + extra + '"; /not/there ; ' + usual[1]); ok(JSON.stringify(r.c) === JSON.stringify(usual.concat([extra])) && /Not found, left out: \/not\/there/.test(r.o) && /These 4 folders/.test(r.o), "an extra folder with quotes, a comma and an apostrophe; a wrong one is named", r);
  srv.close(); fs.rmSync(DIR, { recursive: true, force: true }); console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
