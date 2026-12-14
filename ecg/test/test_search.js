// 13.85: the ECG tab — search fields, paging, delete, delete-old (jsdom, fetch mocked)
const { JSDOM } = require(process.env.JSDOM_PATH || "jsdom");
const fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "../../site/ecg.html"), "utf8");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const mk = (i, st) => ({ sha1: String(i).padStart(40, "0"), name: "PATIENT " + i, age: 50, recorded: "2026-12-0" + (1 + (i % 9)) + " 08:00:00", hr: 70, machine: "", status: st || "waiting", caseId: "", cand: "" });
(async () => {
  const calls = [], rows = [mk(1), mk(2, "matched")]; rows[1].caseId = "CAG 2026!2"; rows[1].case = { name: "CASE NAME", type: "CAG", cag: "2201/2026", ptca: "", ipd: "IPD-1", opd: "" };
  const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "https://example.test/ecg.html",
    beforeParse(w) {
      w.localStorage.setItem("cag2.config.gemini.v2", JSON.stringify({ sheetUrl: "https://script.google.com/macros/s/X/exec", editKey: "k" }));
      w.confirm = () => true; w.alert = () => {};
      w.fetch = async (u, o) => {
        const b = JSON.parse(o.body); calls.push(b);
        const R = { ecgSummary: { total: 12, stored: 10, deleted: 2, matched: 3, linked: 1, ambiguous: 1, waiting: 4, expired: 1 },
          ecgList: { rows, total: 130, more: (b.offset || 0) === 0 },
          ecgDelete: { deleted: 1 }, ecgPurge: b.dry ? { count: 7, estMB: 6 } : { deleted: 7, remaining: 0 } }[b.action] || {};
        return { text: async () => JSON.stringify(Object.assign({ ok: true }, R)) };
      };
    } });
  const d = dom.window.document, $ = (id) => d.getElementById(id), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(600);
  ok(d.title === "ECG scans" && /ECG scans/.test(d.querySelector("h1").textContent), "page is called ECG scans");
  ok($("tbl").tBodies[0].rows.length === 2, "rows listed");
  ok(/130 found, showing 2/.test($("found").textContent), "count shown: " + $("found").textContent);
  ok(/CASE NAME/.test($("tbl").tBodies[0].rows[1].textContent) && /IPD IPD-1/.test($("tbl").tBodies[0].rows[1].textContent), "matched row shows the case, its numbers");
  ok($("more").style.display !== "none", "show more offered");
  ok(/10 stored/.test($("sumLine").textContent) && /2 deleted/.test($("sumLine").textContent), "summary line: " + $("sumLine").textContent);
  ok(/10 ECGs stored/.test($("stor").textContent) && /90 days/.test($("stor").textContent), "storage text: " + $("stor").textContent);
  // 13.93: 20 rows by default; 50 / 100 on request, remembered
  const first = calls.filter((c) => c.action === "ecgList")[0];
  ok(first.limit === 20, "20 ECGs by default: " + first.limit);
  ok(d.querySelector("#sizeSeg button.on").dataset.n === "20", "20 marked as chosen");
  ok(/Show 20 more/.test($("more").textContent), "show more says how many: " + $("more").textContent);
  d.querySelector('#sizeSeg button[data-n="50"]').click(); await wait(300);
  const l50 = calls.filter((c) => c.action === "ecgList").pop();
  ok(l50.limit === 50 && l50.offset === 0 && dom.window.localStorage.getItem("ecgPageSize") === "50", "50 chosen: a new list of 50, remembered");
  ok(d.querySelector("#sizeSeg button.on").dataset.n === "50", "50 marked");
  d.querySelector('#sizeSeg button[data-n="100"]').click(); await wait(300);
  ok(calls.filter((c) => c.action === "ecgList").pop().limit === 100, "100 chosen");
  d.querySelector('#sizeSeg button[data-n="20"]').click(); await wait(300);
  ok(/<b>10<\/b> stored/.test($("sumLine").innerHTML) && /<b>4<\/b> matched/.test($("sumLine").innerHTML), "summary shown as tiles");
  ok(/^4 Dec 2026/.test($("tbl").tBodies[0].rows[0].cells[0].textContent) || /Dec 2026/.test($("tbl").tBodies[0].rows[0].cells[0].textContent), "dates shown readably: " + $("tbl").tBodies[0].rows[0].cells[0].textContent);
  // search fields go to the script
  $("sq").value = "ram"; $("sfrom").value = "2026-12-01"; $("sto").value = "2026-12-05"; $("snum").value = "5512"; $("flt").value = "unmatched";
  $("search").click(); await wait(300);
  const l = calls.filter((c) => c.action === "ecgList").pop();
  ok(l.q === "ram" && l.from === "2026-12-01" && l.to === "2026-12-05" && l.ipd === "5512" && l.status === "unmatched" && l.offset === 0, "search sends every field: " + JSON.stringify(l));
  // more
  $("more").click(); await wait(300);
  const l2 = calls.filter((c) => c.action === "ecgList").pop();
  ok(l2.offset === 2 && l2.q === "ram", "show more keeps the search and moves the offset: " + JSON.stringify(l2));
  // clear
  $("clearS").click(); await wait(300);
  const l3 = calls.filter((c) => c.action === "ecgList").pop();
  ok(l3.q === "" && l3.ipd === "" && l3.status === "" && $("sq").value === "", "clear empties the search");
  // delete one
  const del = d.querySelector("button[data-d]"); del.click(); await wait(300);
  const dc = calls.filter((c) => c.action === "ecgDelete").pop();
  ok(dc && dc.sha1s.length === 1 && dc.sha1s[0] === mk(1).sha1, "delete sends that ECG's checksum");
  // row click opens the graph (wave call)
  d.querySelector("#tbl tbody tr").click(); await wait(300);
  ok(calls.some((c) => c.action === "ecgWave"), "clicking a row asks for its waveform");
  // purge
  $("pDays").value = "10"; $("pCount").click(); await wait(200); ok(/30 days or more/.test($("pNote").textContent) && $("pGo").disabled, "under 30 days refused in the page");
  $("pDays").value = "365"; $("pCount").click(); await wait(300);
  ok(/7 ECGs \(about 6 MB\)/.test($("pNote").textContent) && !$("pGo").disabled, "count shown, delete enabled: " + $("pNote").textContent);
  const pc = calls.filter((c) => c.action === "ecgPurge").pop(); ok(pc.dry === true && pc.onlyUnmatched === true && pc.days === 365, "dry run sent with unmatched-only on");
  $("pGo").click(); await wait(400);
  const real = calls.filter((c) => c.action === "ecgPurge" && !c.dry); ok(real.length === 1 && /7 ECGs deleted/.test($("pNote").textContent), "purge run: " + $("pNote").textContent);
  console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})();
