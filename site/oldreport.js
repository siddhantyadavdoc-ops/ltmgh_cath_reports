/* 14.37 - old Word reports: reading the Word file in the browser, its values for the registry's "Old reports" tab, and the
   report on screen (films.html). Used by old.html, which takes the old report linker's zip, and by films.html. */
"use strict";
const OLDREPORT = (() => {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  /* ---------- zip: the list first, each file only when it is asked for ---------- */
  function zip(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), dec = new TextDecoder(), files = new Map(); let e = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error("not a zip file, or not all of it");
    for (let k = 0, n = dv.getUint16(e + 10, true), p = dv.getUint32(e + 16, true); k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("the zip is damaged");
      const nl = dv.getUint16(p + 28, true); files.set(dec.decode(u8.subarray(p + 46, p + 46 + nl)).replace(/\\/g, "/"), { m: dv.getUint16(p + 10, true), c: dv.getUint32(p + 20, true), o: dv.getUint32(p + 42, true) });
      p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
    }
    return { names: [...files.keys()], async read(name) {
      const f = files.get(name); if (!f) return null;
      const at = f.o + 30 + dv.getUint16(f.o + 26, true) + dv.getUint16(f.o + 28, true), d = u8.subarray(at, at + f.c); if (f.m === 0) return d; if (f.m !== 8) throw new Error("unknown compression");
      return new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()); } };
  }
  /* ---------- Word: paragraphs and tables, without hidden field codes, deleted text and the second copy of a text box ---------- */
  const SKIP = new Set(["instrText", "delText", "del", "Fallback", "pict", "object", "pPr", "rPr", "tblPr", "tcPr", "sectPr", "positionH", "positionV", "extent", "docPr"]);
  function para(p) {
    const box = []; let t = "", bold = 0, all = 0;
    const walk = (n, b) => { for (const c of n.childNodes) { const k = c.localName; if (!k || SKIP.has(k)) continue;
      if (k === "txbxContent") { box.push(...blocks(c)); continue; }
      if (k === "r") { const pr = [...c.children].find((x) => x.localName === "rPr"), B = pr && [...pr.children].find((x) => x.localName === "b"), on = !!B && !/^(0|false|off)$/.test(B.getAttribute("w:val") || ""); walk(c, on); continue; }
      if (k === "t") { t += c.textContent; const l = c.textContent.trim().length; all += l; if (b) bold += l; } else if (k === "tab") t += "\t"; else if (k === "br" || k === "cr") t += "\n"; else if (k === "noBreakHyphen") t += "-"; else walk(c, b); } };
    walk(p, false); return [...box, { t, b: all > 0 && bold > all / 2 }];
  }
  function blocks(el) {
    const L = []; for (const c of el.childNodes) { const k = c.localName; if (k === "p") L.push(...para(c)); else if (k === "tbl") L.push({ rows: [...c.childNodes].filter((r) => r.localName === "tr").map((r) => [...r.childNodes].filter((d) => d.localName === "tc").map((d) => blocks(d).map((x) => (x.rows ? x.rows.map((y) => y.join(" ")).join("\n") : x.t)).join("\n").trim())) }); else if (k && !SKIP.has(k)) L.push(...blocks(c)); }
    return L;
  }
  async function read(u8) {
    if (u8[0] !== 0x50 || u8[1] !== 0x4b) return null;                              // an old .doc: kept and saved as it is, not shown
    const x = await zip(u8).read("word/document.xml"); if (!x) throw new Error("not a Word report");
    const d = new DOMParser().parseFromString(new TextDecoder().decode(x), "application/xml"), body = d.getElementsByTagNameNS("*", "body")[0]; if (!body || d.querySelector("parsererror")) throw new Error("the Word file is damaged");
    return blocks(body);
  }
  const text = (L) => L.map((b) => (b.rows ? b.rows.map((r) => r.join("\n")).join("\n") : b.t)).join("\n").replace(/\u00a0/g, " ");

  /* ---------- the report's values. Every heading that is known ends the one before it ---------- */
  const HEADS = [["Name", /(?:patient'?s? )?name\s*:/], ["AgeSex", /age ?\/ ?sex\s*:/], ["Age", /age\s*:/], ["Sex", /sex\s*:/], ["", /address\s*:/], ["", /phone\s*:/], ["IpOp", /ip ?no\.? ?\/ ?op ?no\.?\s*:/], ["IP No", /ip\.? ?no\.?\s*:/], ["OP No", /opd?\.? ?no\.?\s*:/],
    ["", /(?:cag|cath)\.? *no\.?\s*:/], ["", /date\s*:/], ["Diagnosis", /clinical diagnosis\s*:?/], ["Diagnosis", /diagnosis(?:[ \t]*:|[ \t]{2,}|[ \t]*(?=\n))/], ["", /procedural risk\s*:/], ["", /further recommendations?/], ["Brief history", /brief history\s*:/], ["", /examination\s*:/],
    ["", /pulse\s*:/], ["", /all peripheral pulses\s*:/], ["BP", /bp\s*:/], ["Allen's test", /allen['\u2019]?s? ?test\s*:/], ["", /cvs\s*:/], ["", /rs\s*:/], ["ECG", /investigations?\s*:\s*ecg\s*:?/], ["", /investigations?\s*:/], ["ECG", /ecg(?=[ \t:])\s*:?/], ["", /echocardiogram\s*:/], ["Echo", /2d ?echo ?& ?doppler ?findings?\s*:/],
    ["", /blood investigations?\s*:/], ["", /lokmanya tilak/], ["", /angiogram\s*(?=\n)/], ["Catheter / access", /catheter\s*:/], ["Performed by", /performed by\s*:?/], ["Supervised by", /supervised by\s*:?/], ["", /technician\s*:?/], ["", /cath reviewed by\s*:?/], ["", /coronary angiography\s*:/],
    ["LMCA", /(?:(?:lt\.?|left) ?main(?: coronary artery)?|lmca)\s*[:;]/], ["LAD", /(?:left anterior|lefr?t?) descending (?:coronary )?artery\s*[:;]/], ["LCx", /left circumflex (?:coronary )?artery\s*[:;]/], ["RCA", /right coronary artery\s*[:;]/], ["Ramus", /ramus(?: intermedius)?\s*[:;]/], ["Grafts", /(?:lima ?\/ ?rima|grafts?)\s*(?:[:;]|- *:)/],
    ["Final diagnosis", /final diagnosis\s*:?/], ["Plan", /plan\s*:/], ["Proc", /procedure\s*:/], ["Hardware", /hardware used\s*:?/], ["Hardware", /(?=\d ?Fr? [^\n]{0,30}guiding catheter\.?[ \t]*\n)/], ["", /duplicate report/], ["", /fluro time|ak ?[\u2013-] ?\d/], ["Head", /(?:dr\.? ?p\.? ?j\.? ?nathani)/]];
  const RE = new RegExp("(^|[\\n\\t]|[ ]{2,})[ .]*(?:" + HEADS.map((h) => "(" + h[1].source + ")").join("|") + ")", "gi");
  const tidy = (s) => s.replace(/_{4,}/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n").replace(/^[:;,\s-]+(?=\S)/, "").trim();
  function parse(t) {
    const o = {}, at = [], put = (k, v) => { v = tidy(v); if (k && v && !o[k]) o[k] = v; }; t = t.replace(/\r/g, "").replace(/ {4,}/g, "   ").replace(/[ \t]+(?=\n)/g, "").replace(/\n{3,}/g, "\n\n"); RE.lastIndex = 0;     // long runs of blanks made it slow
    for (let m; (m = RE.exec(t));) { const i = m.slice(2).findIndex((x) => x != null), on = m.index + m[0].length - m[i + 2].length; at.push({ k: HEADS[i][0], s: on, e: m.index + m[0].length }); if (RE.lastIndex === m.index) RE.lastIndex++; }
    for (let n = at.length - 1; n > 0; n--) if (at[n].k === "Head" && /^(Performed|Supervised) by$/.test(at[n - 1].k)) at.splice(n, 1); else if (at[n].k === "Head") at[n].k = "";
    at.forEach((a, n) => { const v = t.slice(a.e, n + 1 < at.length ? at[n + 1].s : t.length), m = [];
      if (a.k === "AgeSex") { const q = /(\d{1,3})\D*?(female|male)?/i.exec(v); if (q) { put("Age", q[1]); } const s = /\b(female|male)\b/i.exec(v); if (s) put("Sex", s[1].charAt(0).toUpperCase()); }
      else if (a.k === "Age") { const q = /\d{1,3}/.exec(v.slice(0, 20)); if (q) put("Age", q[0]); } else if (a.k === "Sex") { const s = /^\s*(f|m)/i.exec(v); if (s) put("Sex", s[1].toUpperCase()); }
      else if (a.k === "IpOp") { const q = /^\s*(\d*)\s*[\/,]?\s*(\d*)/.exec(v); put("IP No", q[1]); put("OP No", q[2]); } else if (a.k === "IP No" || a.k === "OP No") { const q = /^\s*(\d[\d\/ -]*)/.exec(v); if (q) put(a.k, q[1]); }
      else if (a.k === "Name") put("Name", v.split("\n")[0].replace(/\bage\b.*$/i, ""));
      else if (a.k === "Proc") { if (!o.Procedure && v.length < 400 && !/aseptic/i.test(v)) put("Procedure", v.replace(/\bAK\s*[\u2013-][\s\S]*$/, "")); else put("Procedure notes", v); }
      else if (a.k === "Performed by" || a.k === "Supervised by") put(a.k, v.replace(/fluro time.*$/gim, "")); else if (a.k === "Hardware") put(a.k, v.split("\n").filter((l) => !/^\s*(two way|pressure tube|0\.035|ptca |other ptca)/i.test(l)).join("\n"));
      else if (a.k === "Allen's test" || a.k === "BP") put(a.k, v.split("\n").filter((l) => l.trim())[0] || ""); else put(a.k, v); });
    { const m = /\bpulse\s*:\s*([^\n\t]*?)(?=\n|\t| {2,}|$)/i.exec(t); if (m) put("Pulse", m[1]); }
    /* the small tables: a label, and its value in the next cell */
    const cell = (k, re) => { const m = new RegExp("(?:^|\\n)[ \\t]*" + re + "[ \\t]*\\n[ \\t]*([^\\n]*\\d[^\\n]*|(?:non ?|re)[- ]?reactive[^\\n]*|(?:neg|pos)ative[^\\n]*)", "i").exec(t); if (m) put(k, m[1]); };
    [["LA", "LA"], ["Aorta", "Ao(?:rta)?"], ["LVIDd", "LVIDd"], ["LVIDs", "LVIDs"], ["IVSd", "IVSDd?"], ["PWd", "PWDd?"], ["PASP", "PASP"], ["LVEF", "LVEF"], ["Hb", "Hb"], ["TLC", "TLC"], ["Platelets", "Platelets?"], ["BUN", "BUN"], ["Creatinine", "Sr\\.? ?Creat(?:inine)?"], ["Na/K", "Sr\\.? ?Na ?\\/ ?K"], ["HIV", "HIV"], ["HBsAg/HCV", "HBs ?Ag ?\\/ ?HCV"]].forEach((x) => cell(x[0], x[1]));
    return o;
  }
  /* ---------- the linker's list ---------- */
  function csv(t) {
    const R = [[]]; let s = "", q = false; t = t.replace(/^\ufeff/, "");
    for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { s += c; i++; } else q = false; } else s += c; } else if (c === '"') q = true; else if (c === ",") { R[R.length - 1].push(s); s = ""; } else if (c === "\n") { R[R.length - 1].push(s.replace(/\r$/, "")); s = ""; R.push([]); } else s += c; }
    if (s || R[R.length - 1].length) R[R.length - 1].push(s); const H = R.shift() || []; return R.filter((r) => r.length > 1).map((r) => Object.fromEntries(H.map((h, i) => [h, r[i] || ""])));
  }
  /* what is known of a report: the file's own values; number, name, date and age as the linker matched them */
  function values(row, t) {
    const d = t ? parse(t) : {}, num = /^OLD_|^C[A-Z]*TH?\W/i.test(row.Film || "") ? row.Film : "", ap = (t && /(?:cag|cath)\.? *no\.?\s*:\s*\d+\s*[\/\-. ]*\s*AP\D{0,3}(\d+)/i.exec(t)) || /AP\D{0,3}(\d+)/i.exec(num);
    const cath = /^(\d+)/.exec(row.Number || "") || (t && /(?:cag|cath)\.? *no\.?\s*:\s*(\d{1,5})(?!\d)/i.exec(t)), fn = num.replace(/AP.*$/i, "").match(/\d+/);
    d.Name = (row.Name || d.Name || "").replace(/MERGEFIELD\s*"?\w*"?\s*/, "").trim(); d["Cath No"] = cath ? cath[1] : fn ? fn[0] : ""; d["AP No"] = ap ? ap[1] : ""; d.Date = row.Date || "";
    const a = /^(\d*)([MF]?)/.exec(row.Age || ""); if (a[1] && a[1] !== "0") d.Age = a[1]; if (a[2]) d.Sex = a[2];
    d.type = /^ptca/i.test(d.Procedure || "") ? "PTCA" : d.Procedure && row.Kind !== "PTCA" ? "Other" : row.Kind === "PTCA" ? "PTCA" : "CAG"; return d;      // an EP study or a right heart study is neither
  }
  /* ---------- on screen ---------- */
  function html(L) {
    return L.map((b) => (b.rows ? `<table>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>` : b.t.trim() ? `<p${b.b ? ' class="b"' : ""}>${esc(b.t.replace(/[ \u00a0]{4,}/g, "   ").replace(/\t+/g, "\t").replace(/_{20,}/g, ""))}</p>` : "")).join("");
  }
  /* the report over the page. u8: the Word file; o: { title, name, more: [[text, fn]] } */
  async function show(u8, o) {
    const d = document.createElement("dialog"); d.className = "oldrep"; d.setAttribute("aria-label", o.title);
    if (!document.getElementById("oldrepCss")) { const c = document.createElement("style"); c.id = "oldrepCss"; c.textContent = ".oldrep{border:0;padding:0;margin:auto;width:min(860px,96vw);height:94vh;height:94dvh;max-width:none;max-height:none;border-radius:14px;overflow:hidden;background:#fff;color:#16202e;box-shadow:0 20px 60px rgba(0,0,0,.45)}.oldrep[open]{display:flex;flex-direction:column}.oldrep::backdrop{background:rgba(8,14,24,.6)}.oldrep>div{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 10px 8px 14px;border-bottom:1px solid #ccd3dc;font:600 15px/1.3 system-ui,sans-serif}.oldrep>div>b{flex:1 1 200px;min-width:0}.oldrep>div button{min-height:40px;padding:0 12px;border-radius:9px;border:1px solid #9aa5b4;background:#fff;color:#16202e;font:inherit;font-size:14px;cursor:pointer}.oldrep>article{flex:1;overflow:auto;padding:12px 18px 40px;font:14.5px/1.45 system-ui,sans-serif}.oldrep p{margin:0 0 3px;white-space:pre-wrap;overflow-wrap:anywhere;tab-size:6}.oldrep p.b{font-weight:700}.oldrep p.n{background:#fff4d6;border-radius:8px;padding:6px 10px;margin-bottom:10px;color:#5b4300}.oldrep table{border-collapse:collapse;margin:6px 0;max-width:100%}.oldrep td{border:1px solid #ccd3dc;padding:2px 8px;white-space:pre-wrap;vertical-align:top}"; document.head.append(c); }
    d.innerHTML = `<div><b>${esc(o.title)}</b>${(o.more || []).map((m, i) => `<button type="button" data-m="${i}">${esc(m[0])}</button>`).join("")}<button type="button" data-x>Close</button></div><article tabindex="0"></article>`;
    const a = d.querySelector("article"); let h = ""; try { const L = await read(u8); h = L ? html(L) : "<p>This is an older kind of Word file. It can't be shown here: save it and open it in Word.</p>"; } catch (e) { h = `<p>The report could not be shown: ${esc(e.message)}. Save the Word file instead.</p>`; }
    a.innerHTML = (o.note ? `<p class="n">${esc(o.note)}</p>` : "") + h; document.body.append(d);
    d.querySelectorAll("[data-m]").forEach((b) => { b.onclick = () => o.more[Number(b.dataset.m)][1](d, b); }); d.querySelector("[data-x]").onclick = () => d.close(); d.onclick = (e) => { if (e.target === d) d.close(); }; d.onclose = () => d.remove(); d.onkeydown = (e) => e.stopPropagation(); d.showModal();
  }
  function save(u8, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([u8], { type: /\.doc$/i.test(name) ? "application/msword" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  async function call(cfg, action, more) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 180000); let j;
    try { j = await (await fetch(cfg.sheetUrl + (cfg.sheetUrl.includes("?") ? "&" : "?") + "app=old", { method: "POST", body: JSON.stringify(Object.assign({ action, key: cfg.editKey, by: String(cfg.userName || "").trim() }, more || {})), signal: c.signal })).json(); }
    catch (e) { const x = new Error("The registry did not answer. Check the internet connection."); x.net = true; throw x; } finally { clearTimeout(t); }
    if (!j.ok) throw new Error(j.error || "The registry refused."); return j;
  }
  const bytes = (b64) => { const s = atob(b64), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
  function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); }
  async function sha1(u8) { return [...new Uint8Array(await crypto.subtle.digest("SHA-1", u8))].map((x) => x.toString(16).padStart(2, "0")).join(""); }
  return { show, save, call, zip, read, text, parse, csv, values, html, bytes, b64, sha1, esc };
})();
