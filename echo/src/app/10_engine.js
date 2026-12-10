/* ============================================================
   Engine pieces shared with the cath scanner: the crest, a ZIP writer and
   reader, image scaling and the PDF splitter.
   ============================================================ */

const LOGO_B64 =
  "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";

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function makeZip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  const DATE = 22561, TIME = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const data = typeof f.data === "string" ? enc.encode(f.data) : f.data;
    const crc = crc32(data), size = data.length;

    const local = new Uint8Array(30 + nameBytes.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true);
    dv.setUint16(6, 0, true); dv.setUint16(8, 0, true);
    dv.setUint16(10, TIME, true); dv.setUint16(12, DATE, true);
    dv.setUint32(14, crc, true); dv.setUint32(18, size, true); dv.setUint32(22, size, true);
    dv.setUint16(26, nameBytes.length, true); dv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    parts.push(local, data);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true); cv.setUint16(10, 0, true);
    cv.setUint16(12, TIME, true); cv.setUint16(14, DATE, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, size, true); cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); cv.setUint16(32, 0, true); cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    central.push(cd);
    offset += local.length + size;
  }

  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);

  const all = [...parts, ...central, eocd];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

async function readZipBytes(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a zip file");
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = [];
  const dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    const lnl = dv.getUint16(off + 26, true), lel = dv.getUint16(off + 28, true);
    const start = off + 30 + lnl + lel;
    let data = u8.subarray(start, start + csize);
    if (method === 8) {
      if (typeof DecompressionStream === "undefined") throw new Error("this browser cannot open the template");
      data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    } else if (method !== 0) throw new Error("unsupported compression in the template");
    if (!name.endsWith("/")) files.push({ name: name, data: new Uint8Array(data) });
    p += 46 + nl + el + cl;
  }
  return files;
}

function sourceSize(src) {
  if (src.videoWidth) return [src.videoWidth, src.videoHeight];
  if (src.naturalWidth) return [src.naturalWidth, src.naturalHeight];
  return [src.width, src.height];
}

/* A copy of an image, canvas or video frame whose long edge is at most maxEdge
   (never enlarged), turned clockwise by 0 / 90 / 180 / 270 degrees. */

function drawScaled(src, maxEdge, rot) {
  const sz = sourceSize(src);
  rot = (((rot || 0) % 360) + 360) % 360;
  const sc = Math.min(1, maxEdge / Math.max(sz[0], sz[1]));
  const w = Math.max(1, Math.round(sz[0] * sc)), h = Math.max(1, Math.round(sz[1] * sc));
  const side = rot === 90 || rot === 270;
  const cv = document.createElement("canvas");
  cv.width = side ? h : w; cv.height = side ? w : h;
  const cx = cv.getContext("2d");
  cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
  try { cx.imageSmoothingQuality = "high"; } catch (e) {}
  cx.translate(cv.width / 2, cv.height / 2);
  cx.rotate(rot * Math.PI / 180);
  cx.drawImage(src, -w / 2, -h / 2, w, h);
  return cv;
}

function thumbOf(cv) { return drawScaled(cv, 700, 0).toDataURL("image/jpeg", 0.75); }

function loadImg(src) {
  return new Promise(function (resolve, reject) {
    const im = new Image();
    im.onload = function () { resolve(im); };
    im.onerror = function () { reject(new Error("could not be read as an image")); };
    im.src = src;
  });
}

const PDFJS_VER = "3.11.174";     // last classic (non-module) build — loads with a plain script tag
/* Two sources, tried in order: a hospital network that blocks one CDN often
   still allows the other, and a blocked reader is the difference between
   "upload the PDF" working and not. */
const PDFJS_SOURCES = [
  { lib: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/" + PDFJS_VER + "/pdf.min.js",
    worker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/" + PDFJS_VER + "/pdf.worker.min.js" },
  { lib: "https://cdn.jsdelivr.net/npm/pdfjs-dist@" + PDFJS_VER + "/build/pdf.min.js",
    worker: "https://cdn.jsdelivr.net/npm/pdfjs-dist@" + PDFJS_VER + "/build/pdf.worker.min.js" },
];
let PDFJS_LOADING = null;

const isPdfFile = (f) =>
  !!f && (/pdf/i.test(f.type || "") || /\.pdf$/i.test(f.name || ""));

function loadScriptTag(src) {
  return new Promise(function (resolve, reject) {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = function () { reject(new Error("blocked: " + src)); };
    document.head.appendChild(s);
  });
}

function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (PDFJS_LOADING) return PDFJS_LOADING;
  PDFJS_LOADING = (async function () {
    for (let i = 0; i < PDFJS_SOURCES.length; i++) {
      try {
        await loadScriptTag(PDFJS_SOURCES[i].lib);
        if (!window.pdfjsLib) continue;
        // If the worker can't be created (some offline/file:// setups), pdf.js
        // falls back to reading on the main thread itself — slower, still correct.
        try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_SOURCES[i].worker; } catch (e) {}
        return window.pdfjsLib;
      } catch (e) { /* try the next source */ }
    }
    PDFJS_LOADING = null;     // let a later attempt retry, e.g. once back online
    throw new Error("could not download the PDF reader — this step needs an internet connection");
  })();
  return PDFJS_LOADING;
}

function fileToArrayBuffer(file) {
  return new Promise(function (resolve, reject) {
    const r = new FileReader();
    r.onload = function () { resolve(r.result); };
    r.onerror = function () { reject(new Error("that file could not be read")); };
    r.readAsArrayBuffer(file);
  });
}

function sheetUrlProblem(u) {
  u = String(u || "").trim();
  if (!u) return "";
  if (/script\.google\.com\/(u\/\d+\/)?home\//.test(u)) return "This is the script EDITOR's address. Use the web-app URL from Deploy \u2192 Manage deployments (it looks like https://script.google.com/macros/s/\u2026/exec).";
  if (/\/macros\/library\//.test(u)) return "This is a library link. Use the web-app URL from Deploy \u2192 Manage deployments (https://script.google.com/macros/s/\u2026/exec).";
  if (/\/dev\s*$/.test(u)) return "This is the /dev test URL, which needs a Google sign-in. Use the /exec URL from Deploy \u2192 Manage deployments.";
  if (/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec\/?$/.test(u)) return "";
  if (/script\.google\.com/.test(u)) return "That doesn't look like a web-app URL \u2014 it should be https://script.google.com/macros/s/\u2026/exec.";
  return "";
}
