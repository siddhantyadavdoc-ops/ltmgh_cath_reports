/* A small stand-in for Google Apps Script, enough to run the echo sheet
   script in node: an in-memory spreadsheet (with the auto-conversion of
   dates and numbers that makes real Sheets treacherous), an in-memory Drive,
   script properties, cache, lock, triggers, a clock that Utilities.sleep
   moves forward, and a UrlFetchApp whose Gemini is whatever the test says. */
"use strict";
const vm = require("vm");
const fs = require("fs");
const crypto = require("crypto");

function makeSim(opts) {
  opts = opts || {};
  const clock = { now: opts.now || Date.parse("2026-11-11T05:00:00Z") };   // 10:30 IST
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(clock.now); }
    static now() { return clock.now; }
  }
  const log = [];

  /* ---------- Utilities ---------- */
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function partsIn(date, tz) {
    const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
    const o = {}; f.formatToParts(date).forEach((p) => { o[p.type] = p.value; });
    if (o.hour === "24") o.hour = "00";
    return o;
  }
  function formatDate(date, tz, fmt) {
    const p = partsIn(new RealDate(date.getTime()), tz || "UTC");
    return fmt.replace(/yyyy|yy|MMM|MM|dd|HH|mm|ss/g, (t) => ({ yyyy: p.year, yy: p.year.slice(2), MMM: MONTHS[Number(p.month) - 1], MM: p.month, dd: p.day, HH: p.hour, mm: p.minute, ss: p.second }[t]));
  }
  const toSigned = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
  const toBuf = (bytes) => Buffer.from(Array.from(bytes, (b) => (b + 256) % 256));
  function blob(bytes, mime, name) {
    const data = Array.isArray(bytes) ? bytes : toSigned(bytes);
    return { getBytes: () => data, getContentType: () => mime || "application/octet-stream", getName: () => name || "",
      getDataAsString: (cs) => toBuf(data).toString(cs && /8859|latin/i.test(cs) ? "latin1" : "utf8") };
  }
  const Utilities = {
    formatDate, sleep: (ms) => { clock.now += ms; },
    base64Encode: (bytes) => toBuf(bytes).toString("base64"),
    base64Decode: (s) => toSigned(Buffer.from(String(s), "base64")),
    newBlob: (bytes, mime, name) => blob(typeof bytes === "string" ? toSigned(Buffer.from(bytes, "utf8")) : bytes, mime, name),
    getUuid: () => crypto.randomUUID(),
  };

  /* ---------- Spreadsheet ---------- */
  const DATE_RE = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$|^(\d{4})-(\d{2})-(\d{2})( \d{2}:\d{2}(:\d{2})?)?$|^(\d{1,2})-(\d{1,2})$/;
  function autoParse(v) {                      // what a General-format cell does to a typed string
    if (typeof v !== "string") return v;
    if (/^-?\d+(\.\d+)?$/.test(v.trim()) && v.trim() !== "") return Number(v);
    const m = DATE_RE.exec(v.trim());
    if (m) {
      let d;
      if (m[4]) { const t = (m[7] || "").trim().split(":").map(Number); d = new FakeDate(Number(m[4]), Number(m[5]) - 1, Number(m[6]), t[0] || 0, t[1] || 0, t[2] || 0); }   // a typed time is kept, as Sheets does
      else if (m[9]) d = new FakeDate(2026, Number(m[10]) - 1, Number(m[9]));          // "10-12" → a day of this year
      else { let y = Number(m[3]); if (y < 100) y += 2000; if (Number(m[2]) > 12) return v; d = new FakeDate(y, Number(m[2]) - 1, Number(m[1])); }
      return d;
    }
    return v;
  }
  function display(v, fmt) {
    if (v instanceof RealDate) return formatDate(v, "Asia/Kolkata", "dd/MM/yyyy");
    if (typeof v === "number") {
      // a number pattern as Sheets draws it: "0.00" always shows two decimals; "0.##" drops trailing zeros
      // but KEEPS the decimal point (52 → "52."), which is why the script never uses "#" after the point
      const m = /^0(?:(\.)(0*)(#*))?$/.exec(fmt || "");
      if (!m) return String(v);
      const req = (m[2] || "").length, opt = (m[3] || "").length;
      let t = v.toFixed(req + opt);
      if (opt) { let cut = 0; while (cut < opt && t.charAt(t.length - 1 - cut) === "0") cut++; t = t.slice(0, t.length - cut); }
      return t;
    }
    return v == null ? "" : String(v);
  }
  function makeSheet(ssObj, name) {
    const sh = { name, cells: [], fmts: [], maxRows: 1000, maxCols: 26, frozen: 0 };
    const cellAt = (r, c) => (sh.cells[r - 1] && sh.cells[r - 1][c - 1] != null ? sh.cells[r - 1][c - 1] : "");
    const fmtAt = (r, c) => (sh.fmts[r - 1] && sh.fmts[r - 1][c - 1]) || "";
    const setCell = (r, c, v) => {
      if (r > sh.maxRows || c > sh.maxCols) throw new Error("Those cells are out of bounds (" + name + " " + r + "," + c + "; grid " + sh.maxRows + "x" + sh.maxCols + ")");
      while (sh.cells.length < r) sh.cells.push([]);
      const f = fmtAt(r, c);
      sh.cells[r - 1][c - 1] = f === "@" ? (v == null ? "" : String(v)) : autoParse(v);
    };
    const setFmt = (r, c, f) => { while (sh.fmts.length < r) sh.fmts.push([]); sh.fmts[r - 1][c - 1] = f; };
    const api = {
      _sh: sh,
      getName: () => sh.name, setName: (n) => { sh.name = n; return api; },
      getLastRow: () => { for (let r = sh.cells.length; r >= 1; r--) if ((sh.cells[r - 1] || []).some((x) => x !== "" && x != null)) return r; return 0; },
      getLastColumn: () => { let m = 0; sh.cells.forEach((row) => { for (let c = row.length; c >= 1; c--) if (row[c - 1] !== "" && row[c - 1] != null) { if (c > m) m = c; break; } }); return m; },
      getMaxRows: () => sh.maxRows, getMaxColumns: () => sh.maxCols,
      insertColumnsAfter: (after, n) => { sh.maxCols += n; return api; },
      insertRowsAfter: (after, n) => { sh.maxRows += n; return api; },
      setFrozenRows: (n) => { sh.frozen = n; return api; },
      appendRow: (vals) => {
        const r = api.getLastRow() + 1;
        if (r > sh.maxRows) sh.maxRows = r;
        if (vals.length > sh.maxCols) throw new Error("appendRow wider than the grid");
        vals.forEach((v, i) => setCell(r, i + 1, v));
        return api;
      },
      deleteRow: (r) => { if (r < 1) throw new Error("bad row"); sh.cells.splice(r - 1, 1); sh.fmts.splice(r - 1, 1); return api; },
      deleteRows: (r, n) => { sh.cells.splice(r - 1, n); sh.fmts.splice(r - 1, n); return api; },
      getRange: (r, c, nr, nc) => {
        if (typeof r !== "number") throw new Error("the sim only knows getRange(row, col, rows, cols)");
        nr = nr == null ? 1 : nr; nc = nc == null ? 1 : nc;
        if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error("The starting row/number of rows of the range is too small (" + name + ": " + [r, c, nr, nc].join(",") + ")");
        if (r + nr - 1 > sh.maxRows || c + nc - 1 > sh.maxCols) throw new Error("Those rows/columns are out of bounds (" + name + ": " + [r, c, nr, nc].join(",") + "; grid " + sh.maxRows + "x" + sh.maxCols + ")");
        const each = (fn) => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) fn(r + i, c + j, i, j); };
        const rg = {
          getRow: () => r, getColumn: () => c, getNumRows: () => nr,
          getValues: () => { const o = []; for (let i = 0; i < nr; i++) { o.push([]); for (let j = 0; j < nc; j++) o[i].push(cellAt(r + i, c + j)); } return o; },
          getDisplayValues: () => { const o = []; for (let i = 0; i < nr; i++) { o.push([]); for (let j = 0; j < nc; j++) o[i].push(display(cellAt(r + i, c + j), fmtAt(r + i, c + j))); } return o; },
          getValue: () => cellAt(r, c), getDisplayValue: () => display(cellAt(r, c), fmtAt(r, c)),
          setValues: (vals) => {
            if (vals.length !== nr || vals.some((row) => row.length !== nc)) throw new Error("The number of rows/columns in the data does not match the range (" + name + ")");
            each((rr, cc, i, j) => setCell(rr, cc, vals[i][j])); return rg;
          },
          setValue: (v) => { setCell(r, c, v); return rg; },
          setNumberFormat: (f) => { each((rr, cc) => setFmt(rr, cc, f)); return rg; },
          setNumberFormats: (fs2) => { each((rr, cc, i, j) => setFmt(rr, cc, fs2[i][j])); return rg; },
          setNote: (t) => { sh.notes = sh.notes || {}; sh.notes[r + ":" + c] = t; return rg; }, setBackground: () => rg, setBackgrounds: () => rg,
          getNotes: () => [Array.from({ length: nc }, (_, j) => (sh.notes || {})[r + ":" + (c + j)] || "")],
          clearContent: () => { each((rr, cc) => { if (sh.cells[rr - 1]) sh.cells[rr - 1][cc - 1] = ""; }); return rg; },
          createTextFinder: (text) => {
            let entire = false, mcase = false, pos = -1;
            const hits = () => {
              const out = [];
              each((rr, cc) => {
                const d = display(cellAt(rr, cc), fmtAt(rr, cc));
                const a = mcase ? d : d.toLowerCase(), b = mcase ? String(text) : String(text).toLowerCase();
                if (entire ? a === b : (b !== "" && a.indexOf(b) >= 0)) out.push({ getRow: () => rr, getColumn: () => cc });
              });
              return out;
            };
            const tf = {
              matchEntireCell: (v) => { entire = !!v; return tf; }, matchCase: (v) => { mcase = !!v; return tf; },
              findNext: () => { const h = hits(); pos++; return h[pos] || null; }, findAll: () => hits(),
            };
            return tf;
          },
        };
        return rg;
      },
    };
    return api;
  }
  const sheets = [];
  const ss = {
    getSheetByName: (n) => sheets.filter((s) => s.getName() === n)[0] || null,
    insertSheet: (n) => { if (ss.getSheetByName(n)) throw new Error("A sheet with the name " + n + " already exists"); const s = makeSheet(ss, n); sheets.push(s); return s; },
    getSheets: () => sheets.slice(),
    getUrl: () => "https://docs.google.com/spreadsheets/d/SIM/edit",
  };
  const SpreadsheetApp = { getActiveSpreadsheet: () => ss };

  /* ---------- Drive ---------- */
  let idSeq = 0;
  const newId = (p) => p + "_" + (++idSeq).toString(36).padStart(5, "0") + crypto.randomBytes(8).toString("hex");
  const allFiles = {}, allFolders = {};
  const iter = (arr) => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
  function makeFolder(name, parent) {
    const f = { id: newId("fold"), name, parent, trashed: false };
    const api = {
      _f: f, getId: () => f.id, getName: () => f.name, setName: (n) => { f.name = n; return api; }, getUrl: () => "https://drive.google.com/drive/folders/" + f.id,
      isTrashed: () => f.trashed, setTrashed: (v) => { f.trashed = !!v; return api; }, setSharing: () => api,
      getFiles: () => iter(Object.values(allFiles).filter((x) => x._f.parent === api && !x._f.trashed)),
      getFilesByName: (n) => iter(Object.values(allFiles).filter((x) => x._f.parent === api && !x._f.trashed && x._f.name === n)),
      getFoldersByName: (n) => iter(Object.values(allFolders).filter((x) => x._f.parent === api && !x._f.trashed && x._f.name === n)),
      getFolders: () => iter(Object.values(allFolders).filter((x) => x._f.parent === api && !x._f.trashed)),
      createFolder: (n) => makeFolder(n, api),
      createFile: (b, content, mime) => (typeof b === "string" ? makeFile(b, mime || "text/plain", toSigned(Buffer.from(String(content), "utf8")), api) : makeFile(b.getName(), b.getContentType(), b.getBytes(), api)),
      getParents: () => iter(f.parent ? [f.parent] : []),
    };
    allFolders[f.id] = api;
    return api;
  }
  function makeFile(name, mime, bytes, parent, o) {
    o = o || {};
    const f = { id: newId("file"), name, mime, bytes: Array.isArray(bytes) ? bytes : toSigned(bytes), parent, trashed: false,
      created: o.created || clock.now, updated: o.updated || o.created || clock.now, desc: "", owner: o.owner || "me" };
    const api = {
      _f: f, getId: () => f.id, getName: () => f.name, setName: (n) => { f.name = n; return api; }, getMimeType: () => f.mime,
      getSize: () => f.bytes.length, getBlob: () => blob(f.bytes, f.mime, f.name),
      getDateCreated: () => new FakeDate(f.created), getLastUpdated: () => new FakeDate(f.updated),
      moveTo: (dest) => { if (opts.moveFails && opts.moveFails(api)) throw new Error("Access denied: DriveApp"); f.parent = dest; return api; },
      isTrashed: () => f.trashed,
      setTrashed: (v) => { if (f.owner !== "me") throw new Error("Access denied: only the owner can bin a file"); f.trashed = !!v; return api; },
      getParents: () => iter(f.parent ? [f.parent] : []), getUrl: () => "https://drive.google.com/file/d/" + f.id + "/view",
      getDescription: () => f.desc, setDescription: (d) => { f.desc = d; return api; },
      // a copy belongs to whoever makes it (the account the script runs as), whoever owns the original
      setContent: (t) => { f.bytes = toSigned(Buffer.from(String(t), "utf8")); return api; },
      makeCopy: (n, dest) => makeFile(n == null ? f.name : n, f.mime, f.bytes.slice(), dest || f.parent, {}),
    };
    allFiles[f.id] = api;
    return api;
  }
  const root = makeFolder("My Drive", null);
  const DriveApp = {
    getFoldersByName: (n) => iter(Object.values(allFolders).filter((x) => !x._f.trashed && x._f.name === n && x !== root)),
    createFolder: (n) => makeFolder(n, root),
    getFolderById: (id) => { if (!allFolders[id]) throw new Error("no folder " + id); return allFolders[id]; },
    getFileById: (id) => { if (!allFiles[id]) throw new Error("No item with the given ID could be found"); return allFiles[id]; },
  };

  /* ---------- properties, cache, lock, triggers ---------- */
  const props = Object.assign({}, opts.props || {});
  const PropertiesService = { getScriptProperties: () => ({
    getProperty: (k) => (k in props ? props[k] : null),
    setProperty: (k, v) => { v = String(v); if (v.length > 9000) throw new Error("property " + k + " too large (" + v.length + ")"); props[k] = v; },
    deleteProperty: (k) => { delete props[k]; }, getProperties: () => Object.assign({}, props) }) };
  const cache = {};
  const CacheService = { getScriptCache: () => ({
    get: (k) => (cache[k] && cache[k].until > clock.now ? cache[k].v : null),
    put: (k, v, secs) => { cache[k] = { v: String(v), until: clock.now + (secs || 600) * 1000 }; },
    getAll(ks) { const o = {}; ks.forEach((k) => { const v = this.get(k); if (v != null) o[k] = v; }); return o; },
    remove: (k) => { delete cache[k]; } }) };
  let held = 0;
  const mkLock = () => ({ tryLock: () => { held++; return true; }, waitLock: () => { held++; }, releaseLock: () => { held = Math.max(0, held - 1); }, hasLock: () => held > 0 });
  const LockService = { getScriptLock: mkLock, getDocumentLock: mkLock, getUserLock: mkLock };
  const triggers = [];
  const ScriptApp = {
    getProjectTriggers: () => triggers.slice(),
    deleteTrigger: (t) => { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); },
    newTrigger: (fn) => { const t = { fn, spec: [] }; const b = new Proxy({}, { get: (_, k) => (k === "create" ? () => { const tr = { getHandlerFunction: () => fn, spec: t.spec }; triggers.push(tr); return tr; } : (...a) => { t.spec.push([k, a]); return b; }) }); return b; },
    getOAuthToken: () => "sim-token",
  };

  /* ---------- UrlFetchApp: Gemini is the test's function ---------- */
  const fetched = [];
  const resp = (code, body, headers) => ({ getResponseCode: () => code, getContentText: () => (typeof body === "string" ? body : JSON.stringify(body)), getHeaders: () => headers || {}, getBlob: () => blob([], "image/jpeg", "t") });
  // a Gemini answer, with tokens as Google reports them: the test's own, or a page's typical use
  const geminiBody = (r, model) => {
    const u = (r && r._usage) || sim.usage || { promptTokenCount: 5400, candidatesTokenCount: 1100, thoughtsTokenCount: 700 };
    let rr = r; if (r && r._usage) { rr = Object.assign({}, r); delete rr._usage; }
    return { candidates: [{ content: { parts: [{ text: typeof rr === "string" ? rr : JSON.stringify(rr) }] }, finishReason: "STOP" }], modelVersion: model, usageMetadata: u };
  };
  const batches = {}; let batchSeq = 0;
  const UrlFetchApp = {
    fetch: (url, o) => {
      o = o || {};
      fetched.push({ url, at: clock.now, key: (o.headers || {})["x-goog-api-key"] || "", body: o.payload ? (() => { try { return JSON.parse(o.payload); } catch (e) { return null; } })() : null });
      clock.now += opts.fetchMs == null ? 4000 : opts.fetchMs;          // a request takes a few seconds
      if (/\/models\?/.test(url)) return resp(200, { models: (opts.modelList || ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.1-pro"]).map((id) => ({ name: "models/" + id, supportedGenerationMethods: ["generateContent"] })) });
      // Google's Batch API: a job is sent, polled, answered (sim.batchWait polls later), failed (sim.batchFail) or cancelled
      const bs = /\/models\/([^:]+):batchGenerateContent$/.exec(url);
      if (bs) {
        const body = JSON.parse(o.payload);
        if (sim.batchRefuse) return resp(sim.batchRefuse.code || 400, sim.batchRefuse.body || "no");
        const id = "batches/sim" + (++batchSeq);
        batches[id] = { model: bs[1], reqs: body.batch.input_config.requests.requests, polls: 0, state: "RUNNING" };
        sim.batchJobs.push(id);
        return resp(200, { name: id, metadata: { state: "BATCH_STATE_PENDING" } });
      }
      const bc = /\/(batches\/[^/:]+):cancel$/.exec(url);
      if (bc) { if (batches[bc[1]]) batches[bc[1]].state = "CANCELLED"; return resp(200, {}); }
      const bg = /\/(batches\/[^/:?]+)$/.exec(url);
      if (bg) {
        const b = batches[bg[1]];
        if (!b) return resp(404, "no such job");
        b.polls++;
        if (b.state === "CANCELLED") return resp(200, { name: bg[1], metadata: { state: "BATCH_STATE_CANCELLED" }, done: true });
        if (sim.batchFail) return resp(200, { name: bg[1], metadata: { state: "BATCH_STATE_FAILED" }, done: true, error: { message: "simulated failure" } });
        if (b.polls <= (sim.batchWait || 0)) return resp(200, { name: bg[1], metadata: { state: "BATCH_STATE_RUNNING" } });
        const out = b.reqs.map((x) => {
          const parts = x.request.contents[0].parts, data = parts.filter((q) => q.inline_data)[0].inline_data, text = (parts.filter((q) => q.text)[0] || {}).text || "";
          const r = sim.gemini({ model: b.model, mime: data.mime_type, bytes: Buffer.from(data.data, "base64"), prompt: text, config: x.request.generationConfig, batch: true });
          if (r && r.code) return { metadata: x.metadata, error: { code: r.code, message: String(r.body || "error") } };
          return { metadata: x.metadata, response: geminiBody(r, b.model) };
        });
        return resp(200, { name: bg[1], metadata: { state: "BATCH_STATE_SUCCEEDED", output: { inlinedResponses: { inlinedResponses: out } } }, done: true });
      }
      const m = /\/models\/([^:]+):generateContent/.exec(url);
      if (m) {
        const body = JSON.parse(o.payload);
        const parts = body.contents[0].parts;
        const data = (parts.filter((p) => p.inline_data)[0] || {}).inline_data;
        const text = (parts.filter((p) => p.text)[0] || {}).text || "";
        if (!data) return resp(200, { candidates: [{ content: { parts: [{ text: "OK" }] }, finishReason: "STOP" }], modelVersion: m[1] });   // the model check's probe
        const r = sim.gemini({ model: m[1], mime: data.mime_type, bytes: Buffer.from(data.data, "base64"), prompt: text, config: body.generationConfig });
        if (r && r.code) return resp(r.code, r.body || "");
        return resp(200, geminiBody(r, m[1]));
      }
      return resp(404, "not found");
    },
    fetchAll: (reqs) => reqs.map((r) => UrlFetchApp.fetch(r.url, r)),
  };
  const ContentService = { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ setMimeType() { return this; }, getContent: () => s }) };
  const Session = { getScriptTimeZone: () => "Asia/Kolkata" };
  const Logger = { log: (s) => { log.push(String(s)); } };

  const sandbox = { Date: FakeDate, Utilities, SpreadsheetApp, DriveApp, PropertiesService, CacheService, LockService, ScriptApp, UrlFetchApp,
    ContentService, Session, Logger, console, JSON, Math, Object, Array, String, Number, RegExp, isFinite, parseInt, parseFloat, Error, Intl };
  vm.createContext(sandbox);
  const sim = {
    clock, props, cache, log, sheets, ss, root, allFiles, allFolders, fetched, sandbox, DriveApp, triggers, makeFile, makeFolder, toSigned, toBuf,
    gemini: () => ({ side: "other" }), batchJobs: [], batches: batches,
    load(file) { vm.runInContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file }); return sim; },
    call(name, ...a) { return (typeof sandbox[name] === "function" ? sandbox[name] : sandbox.ECHO._peek(name))(...a); },
    inner(name) { return sandbox.ECHO ? sandbox.ECHO._peek(name) : sandbox[name]; },
    /* a request as the app sends it */
    api(action, payload) { const out = (sandbox.ECHO ? sandbox.echoHandle_ : sandbox.handle)({ parameter: { app: "echo" }, postData: { contents: JSON.stringify(Object.assign({ action }, payload || {})) } }); return JSON.parse(out.getContent()); },
    sheet(name) { return ss.getSheetByName(name); },
    rows(name) { const s = ss.getSheetByName(name); if (!s || s.getLastRow() < 1) return []; return s.getRange(1, 1, s.getLastRow(), Math.max(1, s.getLastColumn())).getDisplayValues(); },
    table(name) { const r = sim.rows(name); if (!r.length) return []; const h = r[0]; return r.slice(1).map((v) => { const o = {}; h.forEach((k, i) => { o[k] = v[i]; }); return o; }); },
    advance(ms) { clock.now += ms; },
    folder(path) { let f = null; path.split("/").forEach((n, i) => { const src = i === 0 ? Object.values(allFolders).filter((x) => x._f.name === n && !x._f.trashed && x !== root) : Object.values(allFolders).filter((x) => x._f.parent === f && x._f.name === n && !x._f.trashed); f = src[0] || null; }); return f; },
    filesIn(folder) { return Object.values(allFiles).filter((x) => x._f.parent === folder && !x._f.trashed).map((x) => x._f.name).sort(); },
  };
  return sim;
}
module.exports = { makeSim };
