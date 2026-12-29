/* ============================================================
   14.14 — corrected Word files
   The app reads a resident's corrected Word report and saves the case with the
   ordinary "append". Three columns of the case's own row belong to it; Code.gs
   keeps them when the case is saved again from the app:
     Word corrected     when
     Word corrected by  which resident ("Saved by" stays the typist)
     Word report text   the file's whole text, only when some change in it could
                        not be placed in a field
   wordLog adds one row per corrected file to the "Scan accuracy" tab (route
   "registry fix (Word)": outside the scan's own percentages, read by the
   learning) and puts the resident's version into the case's labels.json, so a
   training set holds: page photos, as scanned, as typed, as corrected.
   ============================================================ */
var WORD_COLS = ["Word corrected", "Word corrected by", "Word report text"];

function wordLog_(req) {
  var acc = cathStr_(req.accId, 80), known = /^[bp]:/.test(acc), left = Array.isArray(req.left) ? req.left.slice(0, 60) : [];
  var type = req.type === "PTCA" ? "PTCA" : "CAG", at = cathNow_();
  var id = ("w:" + (known ? acc : type + ":" + cathStr_(req.no, 40))).slice(0, 60) + ":" + at.replace(/\D/g, "");
  var r = accLog_({ id: id, type: type, no: req.no, route: "registry fix (Word)", n: req.n, w: req.w, a: req.a, perSect: req.perSect, by: req.by, app: req.app,
    changes: "[typed by " + cathStr_(req.typist, 60).replace(/[\[\]\n]/g, " ") + "]\n" + (left.length ? "[not placed: " + left.length + "]\n" : "") + String(req.changes || "") });
  var label = false, why = "";
  if (known && req.final) { try { label = wordLabel_(acc, req, left, at); } catch (e) { why = String(e && e.message || e); } }
  return { logged: r.logged, label: label, labelError: why };
}
/* the resident's version becomes the label; the typist's is kept beside it */
function wordLabel_(acc, req, left, at) {
  var it = trainRoot_().getFoldersByName(acc.replace(/[^A-Za-z0-9_\-]+/g, "_"));
  if (!it.hasNext()) return false;
  var fi = it.next().getFilesByName("labels.json");
  if (!fi.hasNext()) return false;
  var f = fi.next(), L = JSON.parse(f.getBlob().getDataAsString("UTF-8"));
  if (!L.typist) L.typist = L.final || null;
  L.final = req.final;
  (L.word = L.word || []).push({ at: at, by: cathStr_(req.by, 60), typist: cathStr_(req.typist, 60), complete: !left.length, left: left, text: String(req.text || "").slice(0, 49000) });
  f.setContent(JSON.stringify(L, null, 1));
  return true;
}
