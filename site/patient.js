/* 14.21 — one patient, one row of links: reports, ECG, cath video, billing. The same row on the report, billing, ECG and film
   screens (index.html, ecg.html, films.html), found by apps-script/Patient.gs. Needs the edit key.
   14.28: a click opens the ECG, film or report in a pop-up over the page, so the case being checked stays as it is. Where no film or
   ECG is sure, the closest ones are shown with a search; what a person chooses is kept (Patient.gs: near, find, pick). */
"use strict";
const PATIENT = (() => {
  const KEEP = new Map(), AHEAD = new Map(); let renewed = 0, staleAt = 0;
  const IN_POP = (() => { try { return !!(window.frameElement && window.frameElement.dataset.ptpop); } catch (e) { return false; } })(), up = () => window.parent.PATIENT;
  /* 14.24: a case by its number and name, for the answers asked ahead; the exact question (age, IPD) is still asked */
  const same = (q) => (q.type ? q.type + "|" + String((q.type === "PTCA" ? q.ptcaNo : q.cagNo) || "").toUpperCase().replace(/[^A-Z0-9]/g, "") + "|" + String(q.name || "").toUpperCase().replace(/[^A-Z]/g, "") : "");
  const known = (q) => { const a = KEEP.get(JSON.stringify(q)); return (a && a.r) || AHEAD.get(same(q)) || null; };
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const day = (d) => (/^\d{4}-\d\d-\d\d/.test(d || "") ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) : String(d || ""));
  const css = document.createElement("style");
  css.textContent = ".ptlinks{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 12px;font-size:13.5px}.ptlinks>b{margin-right:4px}" +
    ".ptlinks a,.ptlinks em,.ptlinks button{display:inline-flex;align-items:center;min-height:40px;padding:0 12px;border-radius:9px;border:1px solid rgba(128,136,150,.55);background:transparent;color:inherit;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}" +
    ".ptlinks a:hover,.ptlinks button:hover{border-color:currentColor;background:transparent;color:inherit}.ptlinks em{font-style:normal;background:rgba(128,136,150,.22);cursor:default}.ptlinks i{font-style:normal;opacity:.75}#ptBill{margin-top:12px}@media print{.ptlinks{display:none}}" +
    ".ptnear{flex-basis:100%;min-width:0;border:1px solid rgba(128,136,150,.55);border-radius:12px;padding:10px 12px;margin-top:4px}.ptnear:empty{display:none}.ptnear h3{font-size:14px;margin:0 0 2px;font-weight:700;text-transform:none;letter-spacing:0;color:inherit;border:0;padding:0}.ptnear section+section{border-top:1px solid rgba(128,136,150,.35);margin-top:10px;padding-top:10px}.ptnear p{margin:2px 0 6px;font-size:13px;opacity:.85}" +
    ".ptnear .c{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;justify-content:space-between;padding:8px 0;border-top:1px solid rgba(128,136,150,.22)}.ptnear .c>div:first-child{flex:1 1 230px;min-width:0}.ptnear .c small{display:block;font-size:12.5px;opacity:.8}.ptnear .c small.w{opacity:1;font-weight:600}.ptnear .b2{display:flex;flex-wrap:wrap;gap:6px}" +
    ".ptnear button.main{background:#1f5fbf;border-color:#1f5fbf;color:#fff}.ptnear button:disabled{opacity:.5;cursor:default}.ptnear form{display:flex;gap:6px;margin-top:8px}.ptnear input{flex:1;min-width:0;min-height:40px;padding:0 10px;border-radius:9px;border:1px solid rgba(128,136,150,.7);background:transparent;color:inherit;font:inherit;font-size:16px}" +
    ".ptpop{border:0;padding:0;margin:auto;width:min(1240px,96vw);height:94vh;height:94dvh;max-width:none;max-height:none;border-radius:14px;overflow:hidden;background:#fff;color:#16202e;box-shadow:0 20px 60px rgba(0,0,0,.45)}.ptpop[open]{display:flex;flex-direction:column}.ptpop.dark{background:#111820;color:#e8edf3}.ptpop::backdrop{background:rgba(8,14,24,.6)}" +
    ".ptpop>div{display:flex;gap:8px;align-items:center;padding:8px 10px 8px 14px;border-bottom:1px solid rgba(128,136,150,.4);font:600 15px/1.3 system-ui,sans-serif}.ptpop>div>b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ptpop>div a,.ptpop>div button{display:inline-flex;align-items:center;min-height:40px;padding:0 12px;border-radius:9px;border:1px solid rgba(128,136,150,.55);background:transparent;color:inherit;font:inherit;font-size:14px;text-decoration:none;cursor:pointer}.ptpop>div button[hidden]{display:none}.ptpop iframe{flex:1;width:100%;border:0;min-height:0}" +
    "@media(max-width:700px){.ptpop>div a i{display:none}.ptpop{width:100vw;height:100vh;height:100dvh;border-radius:0}}" +
    ".inpop #appnav,.inpop #subnav,.inpop body #app>header,.inpop .wrap>header,.inpop body>header,.inpop #pgBack,.inpop .bkbtn,.inpop #allLink,.inpop body:has(#viewer) #vClose{display:none!important}.inpop body:has(#viewer) #viewer~*,.inpop #alerts,.inpop #pcLine,.inpop #pcLine+.warn,.inpop #upNote{display:none!important}.inpop body.hasnav{padding-left:0!important;padding-bottom:0!important}";
  if (IN_POP) document.documentElement.classList.add("inpop");
  document.head.appendChild(css);
  /* cfg: { sheetUrl, editKey }. The answer is kept two minutes, a failure half a minute */
  async function call(cfg, q) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 90000);
    try { const r = await fetch(cfg.sheetUrl + (cfg.sheetUrl.includes("?") ? "&" : "?") + "app=patient", { method: "POST", body: JSON.stringify(Object.assign({ key: cfg.editKey }, q)), signal: c.signal }); const j = await r.json(); if (!j.ok) throw new Error(j.error || "refused"); return j; }
    finally { clearTimeout(t); }
  }
  const whole = (j) => { if (!j || ![j.cases, j.ecgs, j.films].every(Array.isArray)) throw new Error("unknown answer"); return j; };
  /* the lists on screen, asked in one go before a case is opened. Quiet: without an answer each case asks for itself */
  let going = false, lastAhead = 0;
  async function ahead(cfg, qs) {
    const seen = new Set(), L = qs.filter((q) => { const k = same(q); if (String(q.name || "").trim().length < 3 || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 200);
    if (going || !L.length || (Date.now() - lastAhead < 300000 && L.every((q) => AHEAD.has(same(q))))) return;
    going = true; lastAhead = Date.now();
    try { const j = await call(cfg, { many: L }); (j.many || []).forEach((r, i) => { try { AHEAD.set(same(L[i]), whole(r)); } catch (e) {} }); } catch (e) {} finally { going = false; }
  }
  function ask(cfg, q) {
    const k = JSON.stringify(q), had = KEEP.get(k); if (staleAt > renewed) q = Object.assign({ now: 1 }, q); if (had && Date.now() - had.at < (had.bad ? 30000 : 120000)) return had.p;
    const p = call(cfg, q).then(whole);
    const it = { at: Date.now(), p }; KEEP.set(k, it); p.then((r) => { it.r = r; }, () => { it.bad = true; }); return p;
  }
  const caseHref = (c) => "index.html#case=" + encodeURIComponent(c.type + "|" + (c.type === "PTCA" ? c.ptcaNo || "" : c.cagNo || "") + "|" + c.id);
  /* o: { tab: open in a new tab, film: the film on screen, ecg: ECGs on screen, no: the case on screen ("PTCA 9101AP501"),
          bill: billing can be opened here, reports: false hides them (an audit is done blind) } */
  function html(r, o) {
    const out = [];
    const add = (here, href, text) => out.push(here ? `<em aria-current="page">${esc(text)}</em>` : `<a href="${esc(href)}" data-pop="${esc(text)}">${esc(text)}</a>`);
    if (o.reports !== false) r.cases.forEach((c) => add(o.no && o.no === c.type + " " + c.no, caseHref(c), (c.planned ? "Planned " : "") + c.type + " report " + (c.no || day(c.date))));
    if (r.ecgs.length) add(o.ecg, "ecg.html?ecgs=" + r.ecgs.map((x) => x.sha1).join(","), r.ecgs.length > 1 ? "ECG (" + r.ecgs.length + ")" : "ECG");
    r.films.forEach((f) => add(o.film === f.id, "films.html?film=" + f.id, "Cath video" + (r.films.length > 1 ? " " + day(f.date) : "")));
    const p = r.cases.filter((c) => c.type === "PTCA" && c.ptcaNo && !c.planned).pop();
    if (o.bill && p) add(false, "index.html#bill=" + encodeURIComponent(p.ptcaNo), "Billing");
    if (o.reports !== false) r.cases.forEach((c) => { if (/^https:\/\//.test(c.util || "")) out.push(`<a href="${esc(c.util)}" target="_blank" rel="noopener">Utilization sheet</a>`); if (/^https:\/\//.test(c.diagram || "")) out.push(`<a href="${esc(c.diagram)}" target="_blank" rel="noopener">Diagram</a>`); });
    const none = [r.ecgs.length ? "" : "ECG", r.films.length ? "" : "cath video"].filter(Boolean);
    return "<b>This patient</b>" + out.join("") + (none.length && (r.cases.length || !(o.film || o.ecg)) ? `<i>No ${none.join(" or ")} matched yet</i>` : "") + (o.choose ? `<button type="button" data-wrong="1" aria-expanded="false">Wrong match?</button>` : "");
  }
  /* fills the element with this id, if it still asks for the same patient when the answer is here */
  async function fill(id, cfg, q, o) {
    const el = () => { const e = document.getElementById(id); return e && e.dataset.q === JSON.stringify(q) ? e : null; };
    ON.set(id, { cfg, q, o });
    const show = (r) => { const e = el(); if (!e) return; const all = lacks(q, r, o), h = html(r, Object.assign({}, o, { choose: chooses(o) && all.length < 2 && (r.cases.length || !(q.film || q.ecg)) && !(all.length && (q.film || q.ecg)) }));
      if (e.dataset.h !== h) { e.innerHTML = h + '<div class="ptnear"></div>'; e.dataset.h = h; } e.hidden = false; panel(id, r); };
    try {
      const r = await ask(cfg, q); show(r);
      /* matched some minutes ago: shown at once, and looked at again behind it */
      if (r.old && (Date.now() - renewed > 300000 || staleAt > renewed)) { const now = staleAt > renewed ? { now: 1 } : {}; renewed = Date.now(); call(cfg, Object.assign({ fresh: 1 }, now, q)).then((n) => { const it = KEEP.get(JSON.stringify(q)); if (it) { it.r = whole(n); it.p = Promise.resolve(n); it.at = Date.now(); } show(n); }).catch(() => {}); }
      return r;
    }
    catch (err) {
      const e = el(); if (!e) return null;
      const was = known(q); if (was) { show(was); return was; }
      if (/unknown|bad request/i.test(err.message)) { e.hidden = true; return null; }      // the sheet's script is older
      e.innerHTML = "<b>This patient</b><i>ECG and cath video could not be looked up.</i><button type=\"button\">Try again</button>"; e.hidden = false;
      e.querySelector("button").onclick = () => { KEEP.delete(JSON.stringify(q)); e.innerHTML = "<b>This patient</b><i>Looking up…</i>"; fill(id, cfg, q, o); }; return null;
    }
  }
  /* a page that is drawn again shows what is known at once */
  const slot = (id, q, o) => { const had = known(q); o = o || {};
    return `<nav class="ptlinks" id="${id}" aria-label="This patient" data-q="${esc(JSON.stringify(q))}">${had ? html(had, o) : "<b>This patient</b><i>Looking up ECG and cath video…</i>"}</nav>`; };

  /* ---------- 14.28: the closest matches, a search, and choosing ---------- */
  const ON = new Map(), NEAR = new Map();                            // the rows on screen; the panel of each patient asked about
  const chooses = (o) => o.reports !== false && o.near !== false;    // not in an audit, not on a bill
  const WHAT = { film: "cath video", ecg: "ECG", case: "report" };
  /* what this row has no sure match for */
  function lacks(q, r, o) {
    if (!chooses(o)) return [];
    if (q.film || q.ecg) return r.cases.length ? [] : ["case"];
    const ptca = r.films.some((f) => f.ptca);
    return [r.films.length && (q.type !== "PTCA" || ptca || !("ptca" in r.films[0])) ? "" : "film", r.ecgs.length ? "" : "ecg"].filter(Boolean);
  }
  const line = (k, c) => (k === "ecg" ? [c.name || "No name on it", c.age, "ECG " + day(c.date) + " " + String(c.date || "").slice(11, 16), c.nums ? "IPD/OPD no. " + c.nums : ""] : k === "film" ? [c.name || "No name on it", [c.age, c.sex].filter(Boolean).join("/"), c.n ? "cath no. " + c.n + (c.ap ? ", AP " + c.ap : "") : c.folder, day(c.date), c.runs + (c.runs === 1 ? " shoot" : " shoots")] : [c.name, [c.age, c.sex].filter(Boolean).join("/"), c.type + " " + (c.no || "no number"), day(c.date)]).filter(Boolean);
  const hrefOf = (k, c) => (k === "film" ? "films.html?film=" + c.id : k === "ecg" ? "ecg.html?ecgs=" + c.sha1 : caseHref(c));
  const pdfBtn = (u) => (/^https:\/\//.test(u || "") ? `<a href="${esc(u)}" target="_blank" rel="noopener">Open the PDF</a>` : "");
  function item(k, c, i, src, mine) {
    const L = line(k, c);
    return `<div class="c"><div><b>${esc(L[0])}</b> ${esc(L.slice(1).join(", "))}${c.why && c.why.length ? `<small>${esc(c.why.join(", "))}</small>` : ""}${c.with && !mine ? `<small class="w">Now with ${esc(c.with)}</small>` : ""}</div><div class="b2"><a href="${esc(hrefOf(k, c))}" data-pop="${esc(L[0])}">Open</a>${k === "case" ? pdfBtn(c.pdf) : ""}<button type="button" class="${mine ? "" : "main"}" data-${mine ? "not" : "pick"}="${k}|${src}|${i}">${mine ? "Not this patient's" : "This one"}</button></div></div>`;
  }
  function panel(id, r) {
    const on = ON.get(id), e = document.getElementById(id), box = e && e.querySelector(".ptnear"); if (!box) return;
    const { cfg, q, o } = on, k0 = JSON.stringify(q), need = lacks(q, r, o), self = q.film ? "film" : q.ecg ? "ecg" : "", wb = e.querySelector("[data-wrong]");
    let N = NEAR.get(k0); if (!N) NEAR.set(k0, N = { find: {} });
    if (wb) { wb.setAttribute("aria-expanded", !!N.open); wb.onclick = () => { N.open = !N.open; panel(id, r); }; }
    const kinds = N.open && chooses(o) ? (self ? ["case"] : ["film", "ecg"]) : need;
    if (!kinds.length && !N.msg) { box.innerHTML = ""; return; }
    if (kinds.length && !N.j && !N.err && !N.busy) {
      N.busy = true; call(cfg, Object.assign({ near: self || "case" }, q)).then((j) => { N.busy = false; if (self ? j.subject : j.films0) N.j = j; else N.none = true; }).catch((x) => { N.busy = false; N.err = x.message; if (/unknown|bad request/i.test(x.message)) N.none = true; }).then(() => { if (ON.get(id) === on) panel(id, r); });
    }
    if (N.none) { box.innerHTML = ""; return; }                      // the sheet's script is older
    const had = box.querySelector("input:focus"), at = had && { k: had.name, s: had.selectionStart };
    const J = N.j || {}, list = { film: J.films, ecg: J.ecgs, case: J.cases }, mine = { film: J.films0, ecg: J.ecgs0 };
    box.innerHTML = (N.msg ? `<p role="status">${esc(N.msg)} ${N.undo ? '<button type="button" data-undo="1">Undo</button>' : ""}</p>` : "") + kinds.map((k, n) => {
      const F = N.find[k] || {}, L = F.res || list[k] || [], own = (N.open && mine[k]) || [], lack = need.includes(k);
      const head = k === "case" ? (lack ? `No report is surely this ${WHAT[self]}'s` : `Is this ${WHAT[self]} another patient's?`) : lack ? `No ${WHAT[k]} is surely this patient's` : `The ${WHAT[k]} of this patient`;
      const say = F.busy ? "Searching\u2026" : F.err ? F.err : F.res ? (L.length ? "Found:" : "Nothing found.") : N.busy ? "Looking for the closest ones\u2026" : N.err ? "The closest ones could not be looked up: " + N.err : L.length ? "Closest ones. Open to check, then choose:" : "Nothing close to it. Search below.";
      return `<section><h3>${esc(head)}</h3>${own.map((c, i) => item(k, c, i, "own", true)).join("")}${self && N.open && r.cases.length ? `<div class="b2"><button type="button" data-notcase="1">Not ${r.cases.length > 1 ? "these reports'" : "this report's"}</button></div>` : ""}<p>${esc(say)}</p>${L.slice(0, F.res ? 20 : 3).map((c, i) => item(k, c, i, F.res ? "find" : "near", false)).join("")}
        <form data-find="${k}"><input name="${k}" type="search" autocomplete="off" placeholder="Name, number or date (01/12/2026)" aria-label="Search all ${WHAT[k]}s" value="${esc(F.q || "")}"><button>Search</button></form></section>`; }).join("") + (!self && kinds.length && J.pdf ? `<section><div class="b2">${pdfBtn(J.pdf)}</div></section>` : "");
    if (at) { const x = box.querySelector(`input[name="${at.k}"]`); if (x) { x.focus(); try { x.setSelectionRange(at.s, at.s); } catch (y) {} } }
    box.querySelectorAll("input").forEach((x) => { x.oninput = () => { N.find[x.name] = Object.assign(N.find[x.name] || {}, { q: x.value }); }; });
    box.querySelectorAll("form").forEach((f) => { f.onsubmit = (ev) => { ev.preventDefault(); ev.stopPropagation(); const k = f.dataset.find, t = f.elements[0].value.trim(), F = N.find[k] = { q: t }; if (!t) { panel(id, r); return; }
      F.busy = true; panel(id, r); call(cfg, { find: t, what: k }).then((j) => { F.res = k === "film" ? j.films : k === "ecg" ? j.ecgs : j.cases; if (!Array.isArray(F.res)) { F.res = null; throw new Error("The sheet's script is older."); } }).catch((x) => { F.err = "The search failed: " + x.message; }).then(() => { F.busy = false; if (N.find[k] === F) panel(id, r); }); }; });
    const get = (v) => { const [k, src, i] = v.split("|"); return { k, c: (src === "own" ? mine[k] : src === "find" ? N.find[k].res : list[k])[Number(i)] }; };
    const send = async (more, msg, undo) => {
      if (String(cfg.userName || cfg.by || "").trim().length < 3) { N.msg = "Put your name first (Settings, Your name): the choice is kept under it."; N.undo = null; panel(id, r); return; }
      box.querySelectorAll("button").forEach((b) => { b.disabled = true; }); N.msg = "Saving\u2026"; N.undo = null; panel(id, r); box.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      try {
        let j; for (const m of [].concat(more)) j = whole(await call(cfg, Object.assign(self ? { on: q } : Object.assign({}, q), m, { by: String(cfg.userName || cfg.by).trim() })));
        KEEP.clear(); AHEAD.clear(); KEEP.set(k0, { at: Date.now(), r: j, p: Promise.resolve(j) }); NEAR.clear(); NEAR.set(k0, { find: {}, msg, undo }); if (IN_POP) up()._changed();
        if (o.onpick) o.onpick(); if (document.getElementById(id) && ON.get(id) === on) fill(id, cfg, q, o);
      } catch (x) { N.msg = "Not saved: " + x.message; panel(id, r); }
    };
    const casePart = (c) => ({ caseId: c.id, caseName: c.name });
    box.querySelectorAll("[data-pick]").forEach((b) => { b.onclick = () => { const { k, c } = get(b.dataset.pick);
      if (c.with && !confirm(`This ${WHAT[k]} is now with ${c.with}. Move it here?`)) return; if (self && N.j && N.j.subject.with && !confirm(`This ${WHAT[self]} is now with ${N.j.subject.with}. Move it to ${c.name}?`)) return;
      const m = self ? Object.assign({ pick: self, [self]: q[self] }, casePart(c)) : { pick: k, [k]: k === "film" ? c.id : c.sha1 }; send(m, self ? "Linked to " + c.name + "." : (k === "film" ? "Cath video" : "ECG") + " linked.", Object.assign({}, m, { undo: true })); }; });
    box.querySelectorAll("[data-not]").forEach((b) => { b.onclick = () => { const { k, c } = get(b.dataset.not), m = { pick: k, [k]: k === "film" ? c.id : c.sha1 }; send(Object.assign({ not: true }, m), "Taken off this patient.", Object.assign({ undo: true }, m)); }; });
    const nc = box.querySelector("[data-notcase]"); if (nc) nc.onclick = () => { const m = { pick: self, [self]: q[self] }; send((self === "film" ? r.cases : r.cases.slice(0, 1)).map((c) => Object.assign({ not: true }, m, casePart(c))), "Taken off.", Object.assign({ undo: true }, m)); };
    const un = box.querySelector("[data-undo]"); if (un) un.onclick = () => send(N.undo, "Undone.", null);
  }
  /* a report was saved or corrected on this device: nothing kept is trusted, and the sheet makes its lists anew */
  function stale() { staleAt = Date.now(); KEEP.clear(); AHEAD.clear(); NEAR.clear(); lastAhead = 0; if (IN_POP) up()._changed(); else refresh(); }
  function refresh() { ON.forEach((x, id) => { const e = document.getElementById(id); if (e && e.dataset.q === JSON.stringify(x.q)) fill(id, x.cfg, x.q, x.o); }); }

  /* ---------- 14.28: an ECG, a film or a report over the page ---------- */
  let P = null;
  const allowed = () => { try { const f = P.d.querySelector("iframe").contentWindow.PT_LEAVE; return !f || f(); } catch (e) { return true; } };
  function frame(url, title) {
    const f = document.createElement("iframe"); f.dataset.ptpop = "1"; f.title = title; f.allow = "autoplay; fullscreen; web-share; clipboard-write"; f.allowFullscreen = true; f.src = url;
    f.onload = () => { try { f.contentWindow.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.defaultPrevented && !f.contentDocument.fullscreenElement && !f.contentDocument.querySelector("dialog[open]")) shut(); }); } catch (e) {} };
    const was = P.d.querySelector("iframe"); if (was) was.remove(); P.d.appendChild(f);
    P.d.querySelector("b").textContent = title; P.d.querySelector("a").href = url; P.d.querySelector("[data-b]").hidden = P.list.length < 2;
  }
  function pop(url, title) {
    if (IN_POP) { up().pop(url, title); return; }
    url = new URL(url, location.href).href; title = title || "";
    if (P) { if (!allowed()) return; P.list.push([url, title]); frame(url, title); return; }
    const d = document.createElement("dialog"); d.className = "ptpop"; let dark = false; try { const c = getComputedStyle(document.body).color.match(/[\d.]+/g); dark = (Number(c[0]) + Number(c[1]) + Number(c[2])) / 3 > 140; } catch (e) {} if (dark) d.classList.add("dark");
    d.innerHTML = '<div><button type="button" data-b hidden>\u2190 Back</button><b></b><a target="_blank" rel="noopener" aria-label="Open in a tab"><i style="font-style:normal">Open in&nbsp;</i>New tab</a><button type="button" data-x>Close</button></div>';
    document.body.appendChild(d); P = { d, list: [[url, title]], changed: false }; d.setAttribute("aria-label", title); frame(url, title);
    d.querySelector("[data-x]").onclick = () => shut(); d.querySelector("a").addEventListener("click", () => setTimeout(shut, 0));
    d.querySelector("[data-b]").onclick = () => { if (!allowed()) return; P.list.pop(); const l = P.list[P.list.length - 1]; frame(l[0], l[1]); };
    d.addEventListener("click", (e) => { if (e.target === d) shut(); }); d.addEventListener("cancel", (e) => { e.preventDefault(); shut(); }); d.addEventListener("close", () => { if (P && P.d === d) shut(false, true); });
    d.showModal(); try { history.pushState(Object.assign({}, history.state, { ptpop: 1 }), ""); } catch (e) {}
  }
  const popState = () => !!(history.state && history.state.ptpop);
  function shut(popped, gone) {
    if (!P) return; if (!gone && !allowed()) { if (popped) try { history.pushState(Object.assign({}, history.state, { ptpop: 1 }), ""); } catch (e) {} return; }
    const x = P; P = null; x.d.querySelectorAll("iframe").forEach((f) => f.remove()); if (x.d.open) x.d.close(); x.d.remove();
    if (!popped && popState()) history.back();
    if (x.changed) { stale(); if (window.PT_CHANGED) window.PT_CHANGED(); }
  }
  window.addEventListener("popstate", () => { if (P && !popState()) shut(true); });
  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest && e.target.closest("a[href]"); if (!a) return;
    if (!a.dataset.pop && !(IN_POP && !a.target && !a.hasAttribute("download") && a.origin === location.origin && a.pathname !== location.pathname)) return;
    e.preventDefault(); pop(a.href, (a.closest(".ptlinks") && !a.closest(".ptnear") && a.textContent) || a.dataset.pop || a.textContent.trim());
  });

  /* Back on the ECG and film pages: the page before; a page in a tab of its own closes, the app is still open beside it */
  const linked = () => { try { return new URL(document.referrer).origin === location.origin; } catch (e) { return false; } };
  const canBack = () => (window.navigation && "canGoBack" in window.navigation ? window.navigation.canGoBack : linked() && history.length > 1);
  function pageBack() {
    if (canBack()) { history.back(); return; }
    if (linked()) window.close();
    setTimeout(() => { location.href = "index.html"; }, linked() ? 250 : 0);
  }
  return { ask, ahead, fill, slot, html, canBack, linked, pageBack, pop, stale, IN_POP, get open() { return !!P; }, _changed: () => { if (P) P.changed = true; } };
})();
window.PATIENT = PATIENT;
