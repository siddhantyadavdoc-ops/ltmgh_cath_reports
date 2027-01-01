/* 14.25 — the app's menu and dark mode on the pages that are files of their own (ecg.html, films.html, echo.html): the left bar on a
   computer, the bottom bar on a phone. index.html draws the same menu itself; nav/test/test_menu_same.js holds the two together.
   Loaded in the head, after the page's own styles, so a dark page is dark from the start.
   NAV.paint({ on: the page's key, back: html of its Back button, sub: the page's own pages, foot: html }) */
"use strict";
const NAV = (() => {
const THEME_LS = "cag2.theme", LS = "cag2.config.gemini.v2", always = document.documentElement.hasAttribute("data-dark");      // the film page is always dark
const themeDark = () => document.documentElement.classList.contains("dark");
/* ---- the dark sheet, as in index.html ---- */
const DK_VARS = { "--ink": "#e6e8ec", "--slate": "#c9cdd5", "--steel": "#a4abb8", "--dim": "#9aa1ae", "--hair": "#3b414c", "--panel": "#20242b", "--paper": "#16181d",
  "--wine": "#f0909c", "--wineSoft": "#3a2025", "--live": "#5cc79b", "--vt": "#1e242d",
  /* the audit comparison (14.12): agreeing values green, the rest yellow */
  "--audSameBg": "#173227", "--audSameLine": "#2f6b50", "--audSameInk": "#8fdcb8", "--audDiffBg": "#3a3018", "--audDiffLine": "#8a6d1f", "--audDiffInk": "#f0d58a" };
const DK_FILL = { "--ink": "#465063", "--slate": "#3a4252", "--steel": "#5b6474", "--wine": "#a02c3e", "--live": "#1c7a55" };
function dkHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function dkColour(r, g, b, a, role) {
  const c = dkHsl(r, g, b), h = c[0]; let s = c[1], l = c[2];
  const alpha = a == null ? 1 : a;
  if (role === "shadow") { if (l > 0.6) l = 0.2; else return null; }
  else if (role === "text") { if (l >= 0.62) return null; l = Math.max(0.7, 0.93 - l * 0.55); s = Math.min(s, 0.75); }
  else if (role === "border") {
    if (l > 0.62) { l = 0.24 + (1 - l) * 0.5; s = Math.min(s, 0.45); }
    else if (l < 0.42) { l = s < 0.15 ? 0.6 : 0.55; s = Math.min(s, 0.6); }
    else return null;
  } else {                                                   // a background
    if (l > 0.66) { if (alpha < 0.4) return null; l = 0.115 + (1 - l) * 0.95; s = Math.min(s, 0.32); }
    else if (l < 0.18 && alpha === 1) l = 0.3;
    else return null;
  }
  return "hsl" + (alpha < 1 ? "a" : "") + "(" + Math.round(h) + "," + Math.round(s * 100) + "%," + Math.round(l * 1000) / 10 + "%" + (alpha < 1 ? "," + alpha : "") + ")";
}
const DK_RE = /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\(([^)]+)\)|\bwhite\b|\bblack\b|var\((--[\w-]+)(\s*,[^()]*)?\)/gi;
function dkValue(v, role) {
  if (/url\(/i.test(v)) return v;
  return v.replace(DK_RE, function (m, hex, rgb, vr, fb) {
    if (vr) return role === "bg" && DK_FILL[vr] ? DK_FILL[vr] : fb && !DK_VARS[vr] ? "var(" + vr + fb.replace(DK_RE, function (x) { return dkValue(x, role); }) + ")" : m;
    let r, g, b, a = null;
    if (hex) {
      if (hex.length < 6) hex = hex.replace(/./g, "$&$&");
      r = parseInt(hex.slice(0, 2), 16); g = parseInt(hex.slice(2, 4), 16); b = parseInt(hex.slice(4, 6), 16);
      if (hex.length === 8) a = parseInt(hex.slice(6), 16) / 255;
    } else if (rgb) {
      const p = rgb.split(/[\s,\/]+/).filter(Boolean).map(parseFloat); r = p[0]; g = p[1]; b = p[2]; if (p.length > 3) a = p[3];
      if (![r, g, b].every(isFinite)) return m;
    } else r = g = b = /white/i.test(m) ? 255 : 0;
    return dkColour(r, g, b, a, role) || m;
  });
}
function dkRole(prop) {
  if (/^--/.test(prop)) return /^--(kt|vt)$/.test(prop) ? "bg" : /^--(kc|vb)$/.test(prop) ? "border" : "";
  if (/shadow/.test(prop)) return "shadow";
  if (/^background(-color|-image)?$/.test(prop)) return "bg";
  if (/^(border|outline)/.test(prop) && !/radius|width|style|spacing|collapse/.test(prop)) return "border";
  return /^(color|fill|stroke|caret-color|text-decoration-color)$/.test(prop) ? "text" : "";
}
/* one block of declarations in its dark form (only what changes) */
function dkDecls(st) {
  const out = [], done = {};
  const put = function (prop) {
    const role = dkRole(prop); if (!role || done[prop]) return; done[prop] = 1;
    const v = st.getPropertyValue(prop); if (!v) return;
    const n = dkValue(v, role);
    if (n !== v) out.push(prop + ":" + n + (st.getPropertyPriority(prop) ? " !important" : ""));
  };
  // the short forms first: with a var() inside, the long forms read as empty
  ["background", "border", "border-top", "border-right", "border-bottom", "border-left", "border-color", "outline"].forEach(put);
  for (let i = 0; i < st.length; i++) put(st[i]);
  return out;
}
function dkRules(list) {
  let css = "";
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (r.type === 1) {
      if (r.selectorText === ":root") continue;
      const d = dkDecls(r.style); if (!d.length) continue;
      css += r.selectorText.split(/,(?![^(]*\))/).map(function (x) { x = x.trim(); return /^html\b/.test(x) ? x.replace(/^html/, "html.dark") : "html.dark " + x; }).join(",") + "{" + d.join(";") + "}\n";
    } else if (r.type === 4 && !/print/.test(r.media.mediaText)) {
      const inner = dkRules(r.cssRules); if (inner) css += "@media " + r.media.mediaText + "{" + inner + "}\n";
    }
  }
  return css;
}
function dkSheet() {
  if (document.getElementById("darkcss")) return;
  let css = "html.dark{color-scheme:dark;background:#16181d;" + Object.keys(DK_VARS).map(function (k) { return k + ":" + DK_VARS[k]; }).join(";") + "}\n";
  Array.prototype.forEach.call(document.styleSheets, function (sh) { try { css += dkRules(sh.cssRules); } catch (e) {} });
  // plain form boxes take the browser's own dark; a scanned sheet, its boxes and the drawings stay on white
  css += "html.dark ::placeholder{color:#8b93a1}html.dark .ck.on i:after{border-color:#fff}html.dark .seg.fseg{border:0}html.dark #cam .shutter{border-color:#fff}html.dark .rvhl{background:rgba(255,196,0,.12)}html.dark img[src^='data:image/svg'],html.dark .diagthumb,html.dark .rvimg img{background:#fff}\n";
  const el = document.createElement("style"); el.id = "darkcss"; el.textContent = css; document.head.appendChild(el);
}
/* colours written on the elements themselves, as each page is drawn */
function dkInline(root) {
  const one = function (el) {
    const t = el.getAttribute("style"); if (!t || el._dk === t) return;
    el._lt = t;
    if (/#[0-9a-f]{3}|rgb|white|black|var\(/i.test(t)) dkDecls(el.style).forEach(function (d) {
      const i = d.indexOf(":"); el.style.setProperty(d.slice(0, i), d.slice(i + 1).replace(" !important", ""), / !important$/.test(d) ? "important" : "");
    });
    el._dk = el.getAttribute("style");
  };
  if (root.nodeType !== 1) return;
  if (root.hasAttribute("style")) one(root);
  root.querySelectorAll("[style]").forEach(one);
}
let DK_OBS = null;
function themeApply() {
  const on = themeDark(), mt = document.querySelector('meta[name="theme-color"]');
  if (mt) mt.setAttribute("content", on ? "#16181d" : "#1a1a1a");
  if (DK_OBS) { DK_OBS.disconnect(); DK_OBS = null; }
  if (!on) { document.querySelectorAll("[style]").forEach(function (e) { if (e._dk && e._dk === e.getAttribute("style")) e.setAttribute("style", e._lt); e._dk = null; }); return; }      // 14.25: back to the colours they were written with
  dkSheet(); dkInline(document.body);
  if (window.MutationObserver) {
    DK_OBS = new MutationObserver(function (L) { L.forEach(function (m) { m.addedNodes.forEach(dkInline); }); });
    DK_OBS.observe(document.body, { childList: true, subtree: true });
  }
}
/* ---- end ---- */
try { if (!always) { if (localStorage.getItem(THEME_LS) === "dark") document.documentElement.classList.add("dark"); dkSheet(); } } catch (e) {}      // made from the page's own styles, before the menu's below are added
document.addEventListener("DOMContentLoaded", () => { if (!always) themeApply(); });
function themeToggle() {
  const on = !themeDark(); document.documentElement.classList.toggle("dark", on);
  try { localStorage.setItem(THEME_LS, on ? "dark" : "light"); } catch (e) {}
  themeApply(); const y = window.scrollY; if (typeof window.render === "function") window.render(); paint(last); window.scrollTo(0, y);
}
const NAV_ICON = {
  cost: "M4 20V11M10 20V5M16 20v-6M21 20H3",
  acc: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9",
  inbox: "M4 13h4l2 3h4l2-3h4M4 13l2-8h12l2 8v6H4z",
  cam: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 100-8 4 4 0 000 8z",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  box: "M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10",
  sheet: "M6 3h9l4 4v14H6zM14 3v5h5",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
  moon: "M21 12.8A9 9 0 1111.2 3 7 7 0 0021 12.8z",
  sun: "M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  ext: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  echo: "M12 3L4.5 16.5A15 15 0 0 0 19.5 16.5ZM8.6 13a6 6 0 0 0 6.8 0M10.5 9.6a3 3 0 0 0 3 0",
  ecg: "M3 12h4l2-6 4 12 2-6h6",
  film: "M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4",
  up: "M12 16V4M6 10l6-6 6 6M4 20h16",
};
NAV_ICON.train = "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17l9 5 9-5";
const svg = (k, size) => `<svg width="${size || 20}" height="${size || 20}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${NAV_ICON[k]}"/></svg>`;
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const css = document.createElement("style");
css.textContent = `:root{--nvBg:#f7f8fa;--nvBar:#fff;--nvInk:#1a1a1a;--nvDim:#5f6470;--nvLine:#dcdee3;--nvHover:#eceef2;--nvOn:#1a1a1a}
html.dark,html[data-dark]{--nvBg:#20242b;--nvBar:#1d1f24;--nvInk:#e6e8ec;--nvDim:#a4abb8;--nvLine:#3b414c;--nvHover:#2c313a;--nvOn:#465063}
#appnav,#subnav{display:none}body.hasnav #appnav{display:flex}
#appnav,#subnav{font:14px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
#appnav .navi{display:flex;align-items:center;justify-content:flex-start;gap:10px;min-height:42px;padding:0 12px;border-radius:8px;color:var(--nvInk);text-decoration:none;font-size:14px;font-weight:500;font-family:inherit;border:0;background:transparent;cursor:pointer;width:100%;text-align:left;box-sizing:border-box;flex:none;white-space:normal}
#appnav .navi svg{flex:none;color:var(--nvDim)}#appnav .navi.on,html.dark #appnav .navi.on{background:var(--nvOn);color:#fff;font-weight:600}#appnav .navi.on svg{color:#fff}
#appnav .navi.par,html.dark #appnav .navi.par{background:transparent!important;color:var(--nvInk)!important}#appnav .navi.par svg{color:var(--nvDim)!important}
#appnav .navi:not(.on):hover{background:var(--nvHover)}
#appnav .navi .nb{margin-left:auto;background:#fff3cd;color:#7a5a00;font-size:12px;font-weight:700;padding:1px 8px;border-radius:10px}#appnav .navi .nx{margin-left:auto;display:flex}
#appnav .navi.sub{padding-left:30px;min-height:38px;font-size:13.5px}
#appnav .navback{border:1px solid var(--nvLine);margin:0 0 14px}#appnav [hidden]{display:none!important}
.navbrand{padding:0 10px 16px;color:var(--nvInk)}.navbrand b{display:block;font-size:15px}.navbrand span{font-size:12px;color:var(--nvDim)}
.navfoot{margin-top:auto;border-top:1px solid var(--nvLine);padding:12px 10px 0;font-size:12px;color:var(--nvDim);display:flex;flex-direction:column;gap:4px}
.navfoot .dot{width:8px;height:8px;border-radius:50%;background:#1c7a55;display:inline-block;flex:none}.navfoot .dot.off{background:#b9bec8}
@media (max-width:999px){
  body.hasnav{padding-bottom:calc(64px + env(safe-area-inset-bottom))}
  #appnav{position:fixed;left:0;right:0;bottom:0;z-index:40;height:64px;background:var(--nvBar);border-top:1px solid var(--nvLine);padding:0 4px env(safe-area-inset-bottom);box-sizing:content-box}
  #appnav .navbrand,#appnav .navfoot,#appnav .navpc{display:none}
  #appnav .navph{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:2px;height:64px;min-height:0;padding:9px 0 0;border:0;border-radius:0;background:transparent;color:var(--nvDim);font-size:11px;line-height:12px;font-weight:500;font-family:inherit;text-align:center;text-decoration:none;position:relative;cursor:pointer;white-space:normal}
  #appnav .navph.on{color:var(--nvInk);font-weight:700}
  #appnav .navph .nb{position:absolute;top:3px;left:50%;margin-left:5px;background:#a02c3e;color:#fff;font-size:10px;font-weight:700;padding:0 5px;border-radius:8px;line-height:16px}
  #appnav .navmore{position:fixed;right:8px;bottom:calc(72px + env(safe-area-inset-bottom));z-index:41;background:var(--nvBar);border:1px solid var(--nvLine);border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.3);padding:6px;min-width:240px;max-height:calc(100dvh - 90px);overflow-y:auto;display:flex;flex-direction:column}
  #appnav .navmore .navi{min-height:48px}
  body.hasnav #subnav:not(:empty){display:flex;gap:6px;overflow-x:auto;padding:10px 14px 0;scrollbar-width:none}
  #subnav button{flex:none;min-height:40px;padding:0 13px;border:1px solid var(--nvLine);border-radius:20px;background:transparent;color:var(--nvInk);font:600 13px/1 inherit;font-family:inherit;cursor:pointer}
  #subnav button.on{background:var(--nvOn);border-color:var(--nvOn);color:#fff}
}
@media (min-width:1000px){
  body.hasnav{padding-left:236px}body.hasnav #pgBack{display:none}
  #appnav{position:fixed;left:0;top:0;bottom:0;width:236px;box-sizing:border-box;z-index:40;background:var(--nvBg);border-right:1px solid var(--nvLine);padding:18px 12px;flex-direction:column;gap:2px;overflow-y:auto}
  #appnav .navph,#appnav .navmore{display:none}
}
@media print{#appnav,#subnav{display:none!important}body.hasnav{padding:0}}`;
document.head.appendChild(css);

/* the same pages in the same order as navItems() in index.html */
function items() {
  let c = {}, n = {}; try { c = JSON.parse(localStorage.getItem(LS) || "{}") || {}; n = JSON.parse(localStorage.getItem("cag2.nav") || "{}") || {}; } catch (e) {}
  const has = (k) => !!String(c[k] || "").trim(), edit = has("editKey"); if (!(Date.now() - n.at < 3600000)) n = {};      // the counts index.html last showed, for an hour
  if (!has("sheetUrl") || (has("techKey") && !edit)) return [];
  const at = (v) => "index.html#view=" + v, out = [];
  if (has("techKey")) out.push({ k: "box", t: "Stents & billing", s: "Stents", href: at("tech") });
  out.push({ k: "inbox", t: "Inbox scans", s: "Inbox", href: at("batch"), n: n.inbox });
  if (edit) out.push({ k: "ecg", t: "ECG scans", s: "ECG", href: "ecg.html", n: n.ecg }, { k: "up", t: "Upload new ECGs", s: "ECG upload", href: "ecg.html?upload=1" }, { k: "film", t: "Cath lab films", s: "Films", href: "films.html" });
  out.push({ k: "cam", t: "Scan on this phone", s: "Scan", href: at("capture") }, { k: "list", t: "View cases", s: "Cases", href: at("registry") }, { k: "cal", t: "OT list", s: "OT", href: at("ot") }, { k: "echo", t: "Echo scans", s: "Echo", href: "echo.html" });
  if (has("sheetWebUrl")) out.push({ k: "sheet", t: "Registry sheet", s: "Sheet", href: c.sheetWebUrl, out: true });
  if (edit) out.push({ k: "cost", t: "Gemini costs", s: "Costs", href: at("costs") }, { k: "acc", t: "Scan accuracy", s: "Accuracy", href: at("accuracy") });
  if (!always) out.push({ k: themeDark() ? "sun" : "moon", t: themeDark() ? "Light mode" : "Dark mode", s: "Theme", go: "NAV.theme()" });
  out.push({ k: "gear", t: "Settings", s: "Settings", href: at("settings") });
  return out;
}
let more = false, last = {};
function paint(o) {
  last = o = o || {}; const L = document.documentElement.classList.contains("inpop") ? [] : items(), on = L.length > 0; document.body.classList.toggle("hasnav", on);
  const get = (id, tag) => { let e = document.getElementById(id); if (!e && on) { e = document.createElement(tag); e.id = id; } return e; }, el = get("appnav", "nav"), sb = get("subnav", "nav");
  if (!on) { if (el) el.remove(); if (sb) sb.remove(); return; }
  if (!el.parentNode) { el.setAttribute("aria-label", "Pages"); document.body.appendChild(el); } if (!sb.parentNode) { sb.setAttribute("aria-label", "This page"); document.body.prepend(sb); }
  const sub = o.sub || [], cur = ' aria-current="page"';
  const one = (x, cls, label) => { const here = x.k === o.on, inner = svg(x.k) + `<span>${esc(label)}</span>` + (x.n ? `<span class="nb">${esc(x.n)}</span>` : "") + (x.out && cls !== "navph" ? `<span class="nx">${svg("ext", 14)}</span>` : "");
    return x.go ? `<button type="button" class="${cls}" onclick="${esc(x.go)}">${inner}</button>` : `<a class="${cls}${here ? " on" : ""}${here && sub.length && cls === "navi navpc" ? " par" : ""}"${here && !sub.length ? cur : ""} href="${esc(x.href)}"${x.out ? ' target="_blank" rel="noopener"' : ""}>${inner}</a>`; };
  const subs = (cls) => sub.map((x) => `<button type="button" class="${cls}${x.on ? " on" : ""}"${x.on ? cur : ""} onclick="${esc(x.go)}">${cls ? svg(x.k, 18) : ""}<span>${esc(x.t)}</span>${x.n && cls ? `<span class="nb">${esc(x.n)}</span>` : ""}</button>`).join("");
  const bar = L.slice(0, 6), rest = L.slice(6);
  const back = o.back != null ? o.back : document.getElementById("pgBack") ? '<button type="button" class="navi navpc navback" onclick="document.getElementById(\'pgBack\').click()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg><span>Back</span></button>' : "";
  const y = el.scrollTop;
  el.innerHTML = back + '<div class="navbrand"><b>CAG · PTCA Scanner</b><span>Cardiology · LTMGH, Sion</span></div>' +
    L.map((x) => one(x, "navi navpc", x.t) + (x.k === o.on && sub.length ? subs("navi navpc sub") : "")).join("") + '<div class="navfoot">' + (o.foot || "") + (o.v ? `<span>App v${esc(o.v)}</span>` : "") + "</div>" +
    bar.map((x) => one(x, "navph", x.s)).join("") + `<button type="button" class="navph${more || rest.some((x) => x.k === o.on) ? " on" : ""}" aria-expanded="${more}" onclick="NAV.more(event)">${svg("more")}<span>More</span></button>` +
    (more ? `<div class="navmore">${rest.map((x) => one(x, "navi", x.t)).join("")}</div>` : "");
  el.scrollTop = y; sb.innerHTML = subs("");
}
document.addEventListener("click", (e) => { if (more && !(e.target.closest && e.target.closest("#appnav"))) { more = false; paint(last); } });
return { paint, items, theme: themeToggle, more: (e) => { if (e) e.stopPropagation(); more = !more; paint(last); } };
})();
window.NAV = NAV;
