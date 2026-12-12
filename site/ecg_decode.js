/* ecg_decode.js — 13.88: the EDAN SE-1200 Express PDF decoder, in the browser.
   A line-for-line port of the ICU PC's ecg_decode.py (decode_pdf), giving the same JSON:
   12 leads at 500 Hz in microvolts, the printed values, the machine's reading and the PDF's SHA-1.
   No library: the EDAN PDF is a plain uncompressed content stream of lines and text (FlateDecode is handled too).
   Coordinates follow pdfplumber's: x as printed, top = page height - y (text: minus the font ascent).
   Works in the browser and in node (module.exports). */
(function (root) {
  "use strict";
  const LEADS = ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"], FS = 500;

  /* Python's round(): halves go to the even neighbour */
  function pyRound(x) {
    const f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
  }
  const latin1 = (u8, a, b) => { let s = ""; for (let i = a; i < b; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(b, i + 8192))); return s; };

  /* ---------- the PDF's objects ---------- */
  async function inflate(u8) {
    if (typeof DecompressionStream !== "undefined") {
      const ds = new DecompressionStream("deflate");
      const out = new Response(new Blob([u8]).stream().pipeThrough(ds));
      return new Uint8Array(await out.arrayBuffer());
    }
    return new Uint8Array(require("zlib").inflateSync(Buffer.from(u8)));
  }
  function objects(u8) {
    const s = latin1(u8, 0, u8.length), objs = {};
    const re = /(\d+)\s+0\s+obj\b/g; let m;
    while ((m = re.exec(s))) {
      const start = m.index + m[0].length, dictEnd = s.indexOf("endobj", start);
      const st = s.indexOf("stream", start);
      let dict = s.slice(start, dictEnd < 0 ? s.length : dictEnd), stream = null;
      if (st >= 0 && (dictEnd < 0 || st < dictEnd)) {
        dict = s.slice(start, st);
        let a = st + 6; if (s[a] === "\r") a++; if (s[a] === "\n") a++;
        const lm = /\/Length\s+(\d+)(\s+0\s+R)?/.exec(dict);
        let len = lm && !lm[2] ? Number(lm[1]) : -1;
        if (len < 0) len = s.indexOf("endstream", a) - a;
        stream = { a, b: a + len, flate: /FlateDecode/.test(dict) };
        re.lastIndex = a + len;
      }
      objs[m[1]] = { dict, stream };
    }
    return { s, objs };
  }
  async function streamOf(u8, o) {
    if (!o || !o.stream) return "";
    let b = u8.subarray(o.stream.a, o.stream.b);
    if (o.stream.flate) b = await inflate(b);
    return latin1(b, 0, b.length);
  }
  const ref = (dict, key) => { const m = new RegExp("/" + key + "\\s+(\\d+)\\s+0\\s+R").exec(dict); return m ? m[1] : null; };

  /* ---------- the content stream ---------- */
  function unescapePdf(t) {
    return t.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (all, c) => {
      if (/^[0-7]/.test(c)) return String.fromCharCode(parseInt(c, 8) & 255);
      return { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" }[c] || "";
    });
  }
  function tokens(cs) {
    const out = []; let i = 0; const n = cs.length;
    while (i < n) {
      const c = cs[i];
      if (c === " " || c === "\r" || c === "\n" || c === "\t" || c === "\f" || c === "\0") { i++; continue; }
      if (c === "%") { while (i < n && cs[i] !== "\n" && cs[i] !== "\r") i++; continue; }
      if (c === "(") {
        let depth = 1, j = i + 1;
        while (j < n && depth) { if (cs[j] === "\\") { j += 2; continue; } if (cs[j] === "(") depth++; else if (cs[j] === ")") depth--; j++; }
        out.push({ str: unescapePdf(cs.slice(i + 1, j - 1)) }); i = j; continue;
      }
      if (c === "<" && cs[i + 1] !== "<") { const j = cs.indexOf(">", i); const h = cs.slice(i + 1, j).replace(/\s/g, ""); let t = ""; for (let k = 0; k < h.length; k += 2) t += String.fromCharCode(parseInt((h.slice(k, k + 2) + "0").slice(0, 2), 16)); out.push({ str: t }); i = j + 1; continue; }
      if (c === "[" || c === "]") { out.push({ op: c }); i++; continue; }
      if (c === "<" || c === ">") { out.push({ op: cs.slice(i, i + 2) }); i += 2; continue; }
      let j = i; while (j < n && !" \r\n\t\f\0()<>[]/%".includes(cs[j])) j++;
      if (c === "/") { j = i + 1; while (j < n && !" \r\n\t\f\0()<>[]/%".includes(cs[j])) j++; out.push({ name: cs.slice(i + 1, j) }); i = j; continue; }
      const w = cs.slice(i, j); i = j;
      if (/^[+\-]?(\d+\.?\d*|\.\d+)$/.test(w)) out.push({ num: parseFloat(w) }); else out.push({ op: w });
    }
    return out;
  }
  function cmapOf(text) {
    const map = {};
    const sec = /beginbfchar([\s\S]*?)endbfchar/g; let m;
    while ((m = sec.exec(text))) { const p = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g; let q; while ((q = p.exec(m[1]))) map[parseInt(q[1], 16)] = String.fromCharCode(parseInt(q[2], 16)); }
    const rg = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = rg.exec(text))) { const p = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g; let q; while ((q = p.exec(m[1]))) { const a = parseInt(q[1], 16), b = parseInt(q[2], 16), u = parseInt(q[3], 16); for (let k = a; k <= b; k++) map[k] = String.fromCharCode(u + k - a); } }
    return map;
  }

  /* ---------- decode ---------- */
  async function decodePdfBytes(bytes, name) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const { s, objs } = objects(u8);
    const pagesId = ref((/\/Type\s*\/Catalog[\s\S]*?(?=endobj|$)/.exec(s) || [""])[0], "Pages");
    const pages = pagesId && objs[pagesId];
    const kid = pages && /\/Kids\s*\[\s*(\d+)\s+0\s+R/.exec(pages.dict);
    const page = kid && objs[kid[1]];
    if (!page) throw new Error("not a PDF this decoder knows (no first page)");
    const mb = (/\/MediaBox\s*\[([^\]]*)\]/.exec(page.dict) || /\/MediaBox\s*\[([^\]]*)\]/.exec(pages.dict) || [, "0 0 612 792"])[1].trim().split(/\s+/).map(Number);
    const H = mb[3] - mb[1];                                   // pdfplumber's page height
    const contents = ref(page.dict, "Contents");
    const cs = await streamOf(u8, objs[contents]);
    /* the font: its ToUnicode map and ascent (pdfplumber's text top = H - y - size * ascent / 1000) */
    const fonts = {};
    const resId = ref(page.dict, "Resources"), res = resId ? objs[resId].dict : page.dict;
    const fd = /\/Font\s*<<([\s\S]*?)>>/.exec(res);
    if (fd) { const p = /\/([^\s/]+)\s+(\d+)\s+0\s+R/g; let q; while ((q = p.exec(fd[1]))) {
      const f = objs[q[2]]; if (!f) continue;
      const tu = ref(f.dict, "ToUnicode"), de = ref(f.dict, "FontDescriptor");
      const asc = de && objs[de] ? Number((/\/Ascent\s+(-?[\d.]+)/.exec(objs[de].dict) || [, 0])[1]) : 0;
      fonts[q[1]] = { map: tu ? cmapOf(await streamOf(u8, objs[tu])) : null, ascent: asc };
    } }

    /* walk the operators */
    const T = tokens(cs);
    let ctm = [1, 0, 0, 1, 0, 0]; const stack = [];
    const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    let path = [], cur = null; const lines = [], curves = [], texts = [];
    const args = [];
    const finishPath = () => {
      if (cur && cur.length) path.push(cur);
      for (const sp of path) {
        if (sp.length === 2) { const [a, b] = sp; lines.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), top: H - Math.max(a[1], b[1]) }); }
        else if (sp.length > 2) curves.push({ pts: sp.map((p) => [p[0], H - p[1]]) });
      }
      path = []; cur = null;
    };
    for (const t of T) {
      if (t.op === undefined || t.op === "[" || t.op === "]" || t.op === "<<" || t.op === ">>") { args.push(t); continue; }
      const op = t.op, A = args.splice(0).filter((a) => a.num !== undefined).map((a) => a.num);
      switch (op) {
        case "q": stack.push(ctm.slice()); break;
        case "Q": ctm = stack.pop() || [1, 0, 0, 1, 0, 0]; break;
        case "cm": { const [a, b, c, d, e, f] = A, m = ctm; ctm = [a * m[0] + b * m[2], a * m[1] + b * m[3], c * m[0] + d * m[2], c * m[1] + d * m[3], e * m[0] + f * m[2] + m[4], e * m[1] + f * m[3] + m[5]]; break; }
        case "m": if (cur && cur.length) path.push(cur); cur = [apply(ctm, A[0], A[1])]; break;
        case "l": if (!cur) cur = []; cur.push(apply(ctm, A[0], A[1])); break;
        case "re": if (cur && cur.length) path.push(cur); cur = null; break;        // rectangles are not lines in pdfplumber
        case "h": break;
        case "S": case "s": case "B": case "B*": case "b": case "b*": case "f": case "F": case "f*": finishPath(); break;
        case "n": path = []; cur = null; break;
        default: break;                                                            // text: the second pass below
      }
    }
    /* a second, simpler pass for text and fonts (string operands are kept in order) */
    {
      let fname = null, fsize = 0, x = 0, y = 0, ctm2 = [1, 0, 0, 1, 0, 0]; const st2 = []; let pend = [];
      for (const t of T) {
        if (t.op === undefined) { pend.push(t); continue; }
        const nums = pend.filter((a) => a.num !== undefined).map((a) => a.num), ss = pend.filter((a) => a.str !== undefined).map((a) => a.str), names = pend.filter((a) => a.name !== undefined).map((a) => a.name);
        if (t.op === "[" || t.op === "]") { pend.push(t); continue; }
        pend = [];
        switch (t.op) {
          case "q": st2.push(ctm2.slice()); break;
          case "Q": ctm2 = st2.pop() || [1, 0, 0, 1, 0, 0]; break;
          case "cm": { const [a, b, c, d, e, f] = nums, m = ctm2; ctm2 = [a * m[0] + b * m[2], a * m[1] + b * m[3], c * m[0] + d * m[2], c * m[1] + d * m[3], e * m[0] + f * m[2] + m[4], e * m[1] + f * m[3] + m[5]]; break; }
          case "BT": x = 0; y = 0; break;
          case "Tf": fname = names[0]; fsize = nums[0]; break;
          case "Td": x += nums[0]; y += nums[1]; break;
          case "Tm": x = nums[4]; y = nums[5]; break;
          case "Tj": case "TJ": case "'": {
            const f = fonts[fname] || { map: null, ascent: 0 };
            const raw = ss.join("");
            const txt = Array.from(raw).map((ch) => { const c = ch.charCodeAt(0); return f.map && f.map[c] !== undefined ? f.map[c] : ch; }).join("").replace(/\u0000/g, "");
            const [px, py] = apply(ctm2, x, y);
            texts.push({ x0: px, top: H - py - fsize * f.ascent / 1000, text: txt });
            break;
          }
        }
      }
    }

    /* ---- the same steps as decode_pdf ---- */
    const near = (a, b) => Math.abs(a - b) < 0.6;
    const bases = lines.filter((l) => near(l.x0, 25) && near(l.x1, 28)).map((l) => l.top).sort((a, b) => a - b);
    const tops = lines.filter((l) => near(l.x0, 28) && near(l.x1, 34)).map((l) => l.top).sort((a, b) => a - b);
    const cv = curves.filter((c) => c.pts.length > 2000);
    const key = (c) => { let mn = Infinity, sy = 0; for (const p of c.pts) { if (p[0] < mn) mn = p[0]; sy += p[1]; } return [mn > 398 ? 1 : 0, sy / c.pts.length]; };
    cv.forEach((c) => { c.k = key(c); });
    cv.sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1]);
    const problems = [];
    if (cv.length !== 12 || bases.length !== 6 || tops.length !== 6) problems.push("layout: " + cv.length + " traces, " + bases.length + " calibration pulses");
    const sum = (a) => a.reduce((s, v) => s + v, 0);
    const gain = bases.length === 6 && tops.length === 6 ? (sum(bases) - sum(tops)) / 6 : null;
    const waves = {};
    if (!problems.length) {
      cv.forEach((c, i) => {
        const pts = c.pts.slice(1), base = bases[i % 6];
        const uv = pts.map((p) => pyRound((base - p[1]) / gain * 1000.0)).slice(0, 2500);
        if (uv.length !== 2500) problems.push(LEADS[i] + ": " + uv.length + " samples");
        waves[LEADS[i]] = uv;
      });
    }
    /* header text: rows by rounded top, left column x < 170, right column the machine's reading */
    const words = texts.filter((w) => w.top < 120 && w.text.indexOf("‖") < 0);
    const rows = new Map();
    for (const w of words) { const k = pyRound(w.top); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(w); }
    const left = [], diag = [];
    for (const top of [...rows.keys()].sort((a, b) => a - b)) {
      const ws = rows.get(top).slice().sort((a, b) => a.x0 - b.x0);
      const lt = ws.filter((w) => w.x0 < 170).map((w) => w.text).join(" ").trim();
      const rt = ws.filter((w) => w.x0 >= 170).map((w) => w.text).join(" ").trim();
      if (lt) left.push(lt);
      if (rt && top > 20 && rt !== "Diagnosis Information:" && rt !== "Report Confirmed by:") diag.push(rt);
    }
    const footW = texts.filter((w) => w.top > 530).sort((a, b) => a.top - b.top || a.x0 - b.x0);
    const foot = footW.map((w) => w.text.split(/\s+/).filter(Boolean).join(" ")).filter(Boolean).join(" ");
    const L = left.join(" | ");
    const num = (pat) => { const m = pat.exec(L); return m ? m[1] : ""; };
    const m = left.length ? /^ID\s*:\s*(\S*)\s*(.*?)\s*(\d*)\s*Years/.exec(left[0]) : null;
    const dt = /(\d\d)-(\d\d)-(\d{4})\s+(\d\d):(\d\d):(\d\d)\s*(AM|PM)?/.exec(foot);
    let when = "";
    if (dt) {
      let [, d, mo, y, h, mi, sec, ap] = dt; h = Number(h);
      if (ap === "PM" && h !== 12) h += 12;
      if (ap === "AM" && h === 12) h = 0;
      when = y + "-" + mo + "-" + d + " " + String(h).padStart(2, "0") + ":" + mi + ":" + sec;
    }
    const sha1 = await sha1hex(u8);
    return {
      source: name || "", kind: "pdf", recorded: when,
      machine_id: m ? m[1] : "", name: m ? m[2].trim() : "", age: m ? m[3] : "",
      measurements: {
        hr_bpm: num(/HR\s*:\s*(-?\d+)/), p_ms: num(/\bP\s*:\s*(-?\d+)/), pr_ms: num(/PR\s*:\s*(-?\d+)/), qrs_ms: num(/QRS\s*:\s*(-?\d+)/),
        qt_ms: num(/QT\/QTc\s*:\s*(-?\d+)/), qtc_ms: num(/QT\/QTc\s*:\s*-?\d+\/(-?\d+)/),
        p_axis: num(/P\/QRS\/T\s*:\s*(-?\d+)/), qrs_axis: num(/P\/QRS\/T\s*:\s*-?\d+\/(-?\d+)/), t_axis: num(/P\/QRS\/T\s*:\s*-?\d+\/-?\d+\/(-?\d+)/),
        rv5_mv: num(/RV5\/SV1\s*:\s*([\d.]+)/), sv1_mv: num(/RV5\/SV1\s*:\s*[\d.]+\/([\d.]+)/),
      },
      machine_reading: diag, print_settings: foot,
      waveform: { fs: FS, units: "uV", limb_leads_seconds: [0, 5], chest_leads_seconds: [5, 10], gain_pt_per_mV: gain ? pyRound(gain * 100) / 100 : null, leads: waves },
      problems, sha1, decoded_by: "browser 13.88",
    };
  }
  async function sha1hex(u8) {
    if (root.crypto && root.crypto.subtle) { const h = await root.crypto.subtle.digest("SHA-1", u8); return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join(""); }
    return require("crypto").createHash("sha1").update(Buffer.from(u8)).digest("hex");
  }
  const api = { decodePdfBytes, pyRound, LEADS };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.EcgDecode = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
