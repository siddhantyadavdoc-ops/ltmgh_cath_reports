/* Static checks on the app's pages and the sheet scripts. No browser, no network.
   Returns { metrics, issues } where every issue is
   { id, factor, severity: "critical"|"major"|"minor", title, detail, where } */
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const acorn = require("acorn");
const walk = require("acorn-walk");

const BROWSER_GLOBALS = new Set(("window document navigator location history localStorage sessionStorage console setTimeout clearTimeout " +
  "setInterval clearInterval requestAnimationFrame cancelAnimationFrame fetch AbortController URL URLSearchParams Blob File FileReader " +
  "FormData Image Option HTMLCanvasElement HTMLElement Element Node NodeList Event CustomEvent KeyboardEvent MouseEvent alert confirm prompt " +
  "performance crypto atob btoa TextEncoder TextDecoder Promise Map Set WeakMap WeakSet Symbol Proxy Reflect JSON Math Date RegExp Number " +
  "String Boolean Array Object Error TypeError RangeError SyntaxError Intl ArrayBuffer Uint8Array Uint8ClampedArray Uint16Array Int16Array " +
  "Uint32Array Int32Array Float32Array Float64Array DataView isNaN isFinite parseInt parseFloat encodeURIComponent decodeURIComponent " +
  "encodeURI decodeURI escape unescape undefined NaN Infinity globalThis self event this arguments Worker OffscreenCanvas createImageBitmap " +
  "ImageData DOMParser XMLSerializer MutationObserver ResizeObserver IntersectionObserver getComputedStyle matchMedia screen devicePixelRatio " +
  "scrollTo scrollBy open close print indexedDB caches structuredClone queueMicrotask BarcodeDetector CompressionStream DecompressionStream " +
  "Response Request Headers WebAssembly BigInt Audio speechSynthesis innerWidth innerHeight outerWidth scrollY scrollX pageYOffset " +
  "requestIdleCallback cancelIdleCallback eval ClipboardItem showDirectoryPicker showOpenFilePicker DOMException AggregateError FinalizationRegistry WeakRef ReadableStream").split(/\s+/));

const GS_GLOBALS = new Set(("SpreadsheetApp DriveApp PropertiesService CacheService LockService UrlFetchApp Utilities Logger ContentService " +
  "HtmlService ScriptApp Session MailApp GmailApp DocumentApp Blob XmlService Charts CalendarApp console JSON Math Date RegExp Number String " +
  "Boolean Array Object Error TypeError RangeError Promise Map Set WeakMap Symbol parseInt parseFloat isNaN isFinite encodeURIComponent " +
  "decodeURIComponent encodeURI decodeURI escape unescape undefined NaN Infinity this arguments Uint8Array Int8Array globalThis Drive Sheets " +
  "eval Reflect Proxy ArrayBuffer DataView Float32Array Float64Array Int16Array Int32Array Uint16Array Uint32Array BigInt Intl").split(/\s+/));

function scripts(html) {
  const out = [], re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m[1] && /\bsrc=/.test(m[1])) continue;
    if (m[1] && /type=["'](?!text\/javascript|module)/.test(m[1])) continue;
    const line = html.slice(0, m.index).split("\n").length;
    out.push({ code: m[2], line, module: !!(m[1] && /module/.test(m[1])) });
  }
  return out;
}

function parse(code, module) {
  return acorn.parse(code, { ecmaVersion: "latest", sourceType: module ? "module" : "script", locations: true, allowHashBang: true, allowReturnOutsideFunction: true });
}

/* names declared at the top level (functions, var/let/const, classes) */
function topLevel(ast) {
  const fns = [], vars = [];
  for (const n of ast.body) {
    if (n.type === "FunctionDeclaration" && n.id) fns.push({ name: n.id.name, line: n.loc.start.line, len: n.loc.end.line - n.loc.start.line + 1 });
    if (n.type === "ClassDeclaration" && n.id) vars.push(n.id.name);
    if (n.type === "VariableDeclaration") for (const d of n.declarations) collectPattern(d.id, vars);
  }
  return { fns, vars };
}
function collectPattern(p, out) {
  if (!p) return;
  if (p.type === "Identifier") out.push(p.name);
  else if (p.type === "ObjectPattern") p.properties.forEach(function (q) { collectPattern(q.value || q.argument, out); });
  else if (p.type === "ArrayPattern") p.elements.forEach(function (q) { collectPattern(q, out); });
  else if (p.type === "RestElement") collectPattern(p.argument, out);
  else if (p.type === "AssignmentPattern") collectPattern(p.left, out);
}

/* every function anywhere, with its length, for the "very long function" check */
function allFunctions(ast) {
  const out = [];
  walk.full(ast, function (n) {
    if ((n.type === "FunctionDeclaration" || n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression") && n.loc) {
      const len = n.loc.end.line - n.loc.start.line + 1;
      out.push({ name: n.id ? n.id.name : "(anonymous)", line: n.loc.start.line, len });
    }
  });
  return out;
}

/* global identifiers read but never declared anywhere in the page: almost always a typo or a removed function */
function undeclaredReads(ast, declared, known) {
  const scopeStack = [];
  const missing = new Map();
  // Cheap approach: collect every declared name anywhere (params, inner vars, catch params) and treat them as known.
  const anyDeclared = new Set(declared);
  walk.full(ast, function (n) {
    if (n.type === "VariableDeclarator") { const a = []; collectPattern(n.id, a); a.forEach(function (x) { anyDeclared.add(x); }); }
    if ((n.type === "FunctionDeclaration" || n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression")) {
      if (n.id) anyDeclared.add(n.id.name);
      n.params.forEach(function (p) { const a = []; collectPattern(p, a); a.forEach(function (x) { anyDeclared.add(x); }); });
    }
    if (n.type === "CatchClause" && n.param) { const a = []; collectPattern(n.param, a); a.forEach(function (x) { anyDeclared.add(x); }); }
    if (n.type === "ClassDeclaration" && n.id) anyDeclared.add(n.id.name);
  });
  walk.ancestor(ast, {
    Identifier(n, anc) {
      const p = anc[anc.length - 2];
      if (!p) return;
      if ((p.type === "MemberExpression" && p.property === n && !p.computed)) return;
      if ((p.type === "Property" && p.key === n && !p.computed && !p.shorthand)) return;
      if (p.type === "MethodDefinition" || p.type === "PropertyDefinition") return;
      if (p.type === "LabeledStatement" || p.type === "BreakStatement" || p.type === "ContinueStatement") return;
      if (anyDeclared.has(n.name) || known.has(n.name)) return;
      if (!missing.has(n.name)) missing.set(n.name, n.loc.start.line);
    }
  });
  return missing;
}

function auditPage(file, opts) {
  const html = fs.readFileSync(file, "utf8");
  const rel = path.relative(opts.root, file);
  const issues = [], metrics = { file: rel };
  metrics.bytes = Buffer.byteLength(html);
  metrics.gzipBytes = zlib.gzipSync(html, { level: 9 }).length;
  metrics.lines = html.split("\n").length;
  const b64 = html.match(/["'`][A-Za-z0-9+/]{2000,}={0,2}["'`]/g) || [];
  metrics.base64Bytes = b64.reduce(function (s, x) { return s + x.length; }, 0);
  const ss = scripts(html);
  // names a page gets from its own local script files (<script src="x.js">)
  const localSrc = [];
  html.replace(/<script[^>]*\bsrc=["']([^"':]+\.js)["']/gi, function (m, src) { const f = path.join(path.dirname(file), src); if (fs.existsSync(f)) localSrc.push(fs.readFileSync(f, "utf8")); return m; });
  metrics.scripts = ss.length;
  const fns = [], vars = [], longFns = [];
  const asts = [];
  let parseMs = 0;
  for (const s of ss) {
    const t0 = process.hrtime.bigint();
    let ast;
    try { ast = parse(s.code, s.module); }
    catch (e) {
      issues.push({ id: "syntax", factor: "accuracy", severity: "critical", title: "JavaScript syntax error — the page cannot run",
        detail: e.message, where: rel + ":" + (s.line + (e.loc ? e.loc.line - 1 : 0)) });
      continue;
    }
    parseMs += Number(process.hrtime.bigint() - t0) / 1e6;
    asts.push({ ast, s });
    const t = topLevel(ast);
    t.fns.forEach(function (f) { fns.push(Object.assign({}, f, { line: f.line + s.line - 1 })); });
    vars.push.apply(vars, t.vars);
    allFunctions(ast).forEach(function (f) { if (f.len > 250) longFns.push({ name: f.name, line: f.line + s.line - 1, len: f.len }); });
  }
  metrics.parseMs = Math.round(parseMs);
  metrics.functions = fns.length;
  metrics.longFunctions = longFns.length;

  for (const code of localSrc) {
    try { const t = topLevel(parse(code, false)); t.fns.forEach(function (f) { vars.push(f.name); }); vars.push.apply(vars, t.vars); } catch (e) {}
    (code.match(/(?:window|globalThis|self|root)\.([A-Za-z_$][\w$]*)\s*=/g) || []).forEach(function (x) { vars.push(x.replace(/^.*\.|\s*=$/g, "")); });
  }
  // 1. the same top-level function declared twice: the later copy silently wins
  const seen = new Map();
  for (const f of fns) {
    if (seen.has(f.name)) {
      issues.push({ id: "dup-fn:" + f.name, factor: "accuracy", severity: "major", title: "Function \u201c" + f.name + "\u201d is defined twice",
        detail: "The copy at line " + f.line + " silently replaces the one at line " + seen.get(f.name) + ". Any fix made to the first copy never runs.",
        where: rel + ":" + f.line });
    } else seen.set(f.name, f.line);
  }
  metrics.duplicateFunctions = issues.filter(function (i) { return i.id.indexOf("dup-fn:") === 0; }).length;

  // 2. handlers in the HTML / templates that name a function that does not exist: a dead button
  const declared = new Set(fns.map(function (f) { return f.name; }).concat(vars));
  const handlerRe = /\bon(click|change|input|keydown|keyup|submit|blur|focus|paste|drop|dragover|load|error)=\\?["']\s*(?:return\s+)?(?:event\.stopPropagation\(\);\s*)?([A-Za-z_$][\w$]*)\s*\(/g;
  let m, handlers = 0;
  const deadSeen = new Set();
  while ((m = handlerRe.exec(html))) {
    handlers++;
    const name = m[2];
    if (declared.has(name) || BROWSER_GLOBALS.has(name) || deadSeen.has(name)) continue;
    if (/^(if|this|event|void|try|S)$/.test(name)) continue;
    deadSeen.add(name);
    const line = html.slice(0, m.index).split("\n").length;
    issues.push({ id: "dead-handler:" + name, factor: "accuracy", severity: "critical", title: "Button calls \u201c" + name + "()\u201d, which does not exist",
      detail: "Pressing it throws \u201c" + name + " is not defined\u201d; the screen does not change.", where: rel + ":" + line });
  }
  metrics.inlineHandlers = handlers;

  // 3. names read but never declared anywhere in the page
  const known = new Set([...BROWSER_GLOBALS, ...(opts.extraGlobals || [])]);
  for (const { ast, s } of asts) {
    const miss = undeclaredReads(ast, declared, known);
    for (const [name, line] of miss) {
      issues.push({ id: "undeclared:" + rel + ":" + name, factor: "accuracy", severity: "major", title: "\u201c" + name + "\u201d is used but never defined",
        detail: "Code that reaches this line throws a ReferenceError.", where: rel + ":" + (line + s.line - 1) });
    }
  }

  // 4. libraries pulled from a CDN at run time (no network = that feature is dead)
  const cdns = Array.from(new Set((html.match(/https:\/\/(?:cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|fastly\.jsdelivr\.net|unpkg\.com)\/[^"'`\s)]+/g) || [])
    .map(function (u) { return u.replace(/\/(dist|build)\/.*$/, "").replace(/" \+ .*$/, ""); })));
  metrics.cdnLibraries = cdns.length;

  // 5. size
  if (metrics.bytes > 800 * 1024) {
    issues.push({ id: "weight:" + rel, factor: "speed", severity: metrics.bytes > 1.2e6 ? "major" : "minor",
      title: rel + " is " + (metrics.bytes / 1048576).toFixed(2) + " MB in one file",
      detail: "Phones download and compile all of it on every cold open (" + (metrics.gzipBytes / 1024).toFixed(0) + " KB gzipped; " +
        (metrics.base64Bytes / 1024).toFixed(0) + " KB of it is embedded base64 such as Word templates).", where: rel });
  }
  if (longFns.length) {
    issues.push({ id: "long-fns:" + rel, factor: "efficiency", severity: "minor", title: longFns.length + " functions longer than 250 lines in " + rel,
      detail: "Longest: " + longFns.sort(function (a, b) { return b.len - a.len; }).slice(0, 5).map(function (f) { return f.name + " (" + f.len + " lines, line " + f.line + ")"; }).join(", ") +
        ". Long functions are where regressions hide.", where: rel });
  }
  return { metrics, issues, declared, html };
}

function auditScripts(dir, opts) {
  const issues = [], metrics = {};
  const files = fs.readdirSync(dir).filter(function (f) { return /\.gs$/.test(f); });
  const all = [], fns = [], literals = new Set();
  let bytes = 0;
  for (const f of files) {
    const code = fs.readFileSync(path.join(dir, f), "utf8");
    bytes += code.length;
    let ast;
    try { ast = parse(code, false); }
    catch (e) {
      issues.push({ id: "gs-syntax:" + f, factor: "accuracy", severity: "critical", title: f + " has a syntax error — the sheet script will not save or run",
        detail: e.message, where: "apps-script/" + f + ":" + (e.loc ? e.loc.line : "?") });
      continue;
    }
    all.push({ f, ast });
    topLevel(ast).fns.forEach(function (x) { fns.push(Object.assign({ file: f }, x)); });
    walk.simple(ast, { Literal(n) { if (typeof n.value === "string") literals.add(n.value); } });
  }
  metrics.bytes = bytes;
  metrics.files = files.length;
  metrics.functions = fns.length;
  // Apps Script puts every file in one global scope: the same name in two files = the later file wins
  const seen = new Map();
  for (const fn of fns) {
    const prev = seen.get(fn.name);
    if (prev) {
      // Echo.gs wraps itself in its own closure in later versions; only top-level clashes matter
      issues.push({ id: "gs-dup:" + fn.name, factor: "accuracy", severity: prev.file === fn.file ? "major" : "critical",
        title: "Sheet function \u201c" + fn.name + "\u201d is defined twice (" + prev.file + " and " + fn.file + ")",
        detail: "Apps Script keeps only one of them, chosen by file order. The other is dead code, and if they differ one feature is silently broken.",
        where: "apps-script/" + fn.file + ":" + fn.line });
    } else seen.set(fn.name, fn);
  }
  metrics.duplicateFunctions = issues.filter(function (i) { return /^gs-dup:/.test(i.id); }).length;
  const declared = new Set(fns.map(function (f) { return f.name; }));
  for (const { f, ast } of all) topLevel(ast).vars.forEach(function (v) { declared.add(v); });
  for (const { f, ast } of all) {
    const miss = undeclaredReads(ast, declared, GS_GLOBALS);
    for (const [name, line] of miss) {
      issues.push({ id: "gs-undeclared:" + name, factor: "accuracy", severity: "major", title: "Sheet script uses \u201c" + name + "\u201d, which is never defined",
        detail: "The request that reaches this line fails with a ReferenceError.", where: "apps-script/" + f + ":" + line });
    }
  }
  return { metrics, issues, literals, declared };
}

/* every sheetApi("action") the app sends must be answered by the sheet script */
function crossCheck(pageHtml, gsLiterals, rel) {
  const issues = [];
  const acts = new Set();
  const re = /sheetApi\(\s*["']([A-Za-z]+)["']/g;
  let m;
  while ((m = re.exec(pageHtml))) acts.add(m[1]);
  for (const a of acts) {
    if (!gsLiterals.has(a)) {
      issues.push({ id: "action:" + a, factor: "accuracy", severity: "critical", title: "The app asks the sheet for \u201c" + a + "\u201d, which the script does not handle",
        detail: "That request always fails with \u201cunknown action\u201d.", where: rel });
    }
  }
  return { actions: acts.size, issues };
}

function run(root) {
  const site = path.join(root, "site");
  const res = { pages: [], issues: [] };
  const gs = auditScripts(path.join(root, "apps-script"), { root });
  res.script = gs.metrics;
  res.issues.push.apply(res.issues, gs.issues);
  for (const f of ["index.html", "ecg.html", "echo.html"]) {
    const p = path.join(site, f);
    if (!fs.existsSync(p)) continue;
    const a = auditPage(p, { root, extraGlobals: ["pdfjsLib", "Tesseract", "ZXingWASM", "ECGDecode", "ecgDecode", "jsQR", "QRCode", "JSZip", "docx", "XLSX"] });
    if (f === "index.html") {
      const x = crossCheck(a.html, gs.literals, "site/" + f);
      a.metrics.sheetActions = x.actions;
      a.issues.push.apply(a.issues, x.issues);
    }
    res.pages.push(a.metrics);
    res.issues.push.apply(res.issues, a.issues);
  }
  return res;
}

module.exports = { run };
if (require.main === module) console.log(JSON.stringify(run(process.argv[2] || path.join(__dirname, "..", "..")), null, 1));
