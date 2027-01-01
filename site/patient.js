/* 14.21 — one patient, one row of links: reports, ECG, cath video, billing. The same row on the report, billing, ECG and film
   screens (index.html, ecg.html, films.html), found by apps-script/Patient.gs. Needs the edit key.
   From the scanner the links open a tab of their own, so the case being checked stays as it is; Back there closes it. */
"use strict";
const PATIENT = (() => {
  const KEEP = new Map(), AHEAD = new Map(); let renewed = 0;
  /* 14.24: a case by its number and name, for the answers asked ahead; the exact question (age, IPD) is still asked */
  const same = (q) => (q.type ? q.type + "|" + String((q.type === "PTCA" ? q.ptcaNo : q.cagNo) || "").toUpperCase().replace(/[^A-Z0-9]/g, "") + "|" + String(q.name || "").toUpperCase().replace(/[^A-Z]/g, "") : "");
  const known = (q) => { const a = KEEP.get(JSON.stringify(q)); return (a && a.r) || AHEAD.get(same(q)) || null; };
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const day = (d) => (/^\d{4}-\d\d-\d\d/.test(d || "") ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4) : String(d || ""));
  const css = document.createElement("style");
  css.textContent = ".ptlinks{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 12px;font-size:13.5px}.ptlinks>b{margin-right:4px}" +
    ".ptlinks a,.ptlinks em,.ptlinks button{display:inline-flex;align-items:center;min-height:40px;padding:0 12px;border-radius:9px;border:1px solid rgba(128,136,150,.55);background:transparent;color:inherit;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}" +
    ".ptlinks a:hover,.ptlinks button:hover{border-color:currentColor;background:transparent;color:inherit}.ptlinks em{font-style:normal;background:rgba(128,136,150,.22);cursor:default}.ptlinks i{font-style:normal;opacity:.75}#ptBill{margin-top:12px}@media print{.ptlinks{display:none}}";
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
    const k = JSON.stringify(q), had = KEEP.get(k); if (had && Date.now() - had.at < (had.bad ? 30000 : 120000)) return had.p;
    const p = call(cfg, q).then(whole);
    const it = { at: Date.now(), p }; KEEP.set(k, it); p.then((r) => { it.r = r; }, () => { it.bad = true; }); return p;
  }
  const caseHref = (c) => "index.html#case=" + encodeURIComponent(c.type + "|" + (c.type === "PTCA" ? c.ptcaNo || "" : c.cagNo || "") + "|" + c.id);
  /* o: { tab: open in a new tab, film: the film on screen, ecg: ECGs on screen, no: the case on screen ("PTCA 9101AP501"),
          bill: billing can be opened here, reports: false hides them (an audit is done blind) } */
  function html(r, o) {
    const at = o.tab ? ' target="_blank" rel="noopener"' : "", out = [];
    const add = (here, href, text) => out.push(here ? `<em aria-current="page">${esc(text)}</em>` : `<a href="${esc(href)}"${at}>${esc(text)}</a>`);
    if (o.reports !== false) r.cases.forEach((c) => add(o.no && o.no === c.type + " " + c.no, caseHref(c), (c.planned ? "Planned " : "") + c.type + " report " + (c.no || day(c.date))));
    if (r.ecgs.length) add(o.ecg, "ecg.html?ecgs=" + r.ecgs.map((x) => x.sha1).join(","), r.ecgs.length > 1 ? "ECG (" + r.ecgs.length + ")" : "ECG");
    r.films.forEach((f) => add(o.film === f.id, "films.html?film=" + f.id, "Cath video" + (r.films.length > 1 ? " " + day(f.date) : "")));
    const p = r.cases.filter((c) => c.type === "PTCA" && c.ptcaNo && !c.planned).pop();
    if (o.bill && p) add(false, "index.html#bill=" + encodeURIComponent(p.ptcaNo), "Billing");
    if (o.reports !== false) r.cases.forEach((c) => { if (/^https:\/\//.test(c.util || "")) out.push(`<a href="${esc(c.util)}" target="_blank" rel="noopener">Utilization sheet</a>`); if (/^https:\/\//.test(c.diagram || "")) out.push(`<a href="${esc(c.diagram)}" target="_blank" rel="noopener">Diagram</a>`); });
    const none = [r.ecgs.length ? "" : "ECG", r.films.length ? "" : "cath video"].filter(Boolean);
    return "<b>This patient</b>" + out.join("") + (none.length ? `<i>No ${none.join(" or ")} matched yet</i>` : "");
  }
  /* fills the element with this id, if it still asks for the same patient when the answer is here */
  async function fill(id, cfg, q, o) {
    const el = () => { const e = document.getElementById(id); return e && e.dataset.q === JSON.stringify(q) ? e : null; };
    const show = (r) => { const e = el(), h = html(r, o); if (e) { if (e.dataset.h !== h) { e.innerHTML = h; e.dataset.h = h; } e.hidden = false; } };
    try {
      const r = await ask(cfg, q); show(r);
      /* matched some minutes ago: shown at once, and looked at again behind it */
      if (r.old && Date.now() - renewed > 300000) { renewed = Date.now(); call(cfg, Object.assign({ fresh: 1 }, q)).then((n) => { const it = KEEP.get(JSON.stringify(q)); if (it) { it.r = whole(n); it.p = Promise.resolve(n); it.at = Date.now(); } show(n); }).catch(() => {}); }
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
  const slot = (id, q, o) => { const had = known(q);
    return `<nav class="ptlinks" id="${id}" aria-label="This patient" data-q="${esc(JSON.stringify(q))}">${had ? html(had, o || {}) : "<b>This patient</b><i>Looking up ECG and cath video…</i>"}</nav>`; };

  /* Back on the ECG and film pages: the page before; a page in a tab of its own closes, the app is still open beside it */
  const linked = () => { try { return new URL(document.referrer).origin === location.origin; } catch (e) { return false; } };
  const canBack = () => (window.navigation && "canGoBack" in window.navigation ? window.navigation.canGoBack : linked() && history.length > 1);
  function pageBack() {
    if (canBack()) { history.back(); return; }
    if (linked()) window.close();
    setTimeout(() => { location.href = "index.html"; }, linked() ? 250 : 0);
  }
  return { ask, ahead, fill, slot, html, canBack, linked, pageBack };
})();
window.PATIENT = PATIENT;
