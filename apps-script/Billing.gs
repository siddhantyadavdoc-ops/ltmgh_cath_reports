/* 13.98: billing devices to patients, and the bills that come back.

   Stents are billed exactly to the patient who got them (their stickers, as
   before). Everything else is billed flexibly: when a patient used little,
   the technicians bill an item the lab needs to that patient, send the
   request to the vendor on WhatsApp, and the item comes later with a bill in
   that patient's name. That delivery is the stock in.

   Three tabs, kept for ever (nothing is deleted; a request taken back is
   marked removed):
     Bill requests — one row per item billed to a patient, or per consignment
                     stock-in still waiting for its bill
     Vendors       — name, WhatsApp number, the brands they supply
     Billing log   — every change: who, when, what

   A request's status:
     to send     billed to the patient, not yet sent to the vendor
     sent        sent; the bill (and the item) not yet received
     received    the bill came; the item was added to the stock then (or by a stock photo)
     consignment the item is on the shelf already; its bill is still to come
     billed      a consignment item's bill came
     removed     taken back (kept, with who and when)
*/
var BILL_TAB = "Bill requests", VENDOR_TAB = "Vendors", BILL_LOG_TAB = "Billing log";
var BILL_HEAD = ["Id", "Created", "By", "Status", "Item id", "Kind", "Brand", "Size", "Qty", "Vendor", "Patient", "PTCA No", "Case date",
  "Sent", "Sent by", "Bill no", "Bill date", "Received", "Received by", "Stock", "Note", "Updated", "Updated by"];
var VENDOR_HEAD = ["Name", "WhatsApp", "Brands", "Updated", "By"];
var BILL_LOG_HEAD = ["Time", "By", "What", "Request", "Details"];
var BILL_STATUS = { "to send": 1, sent: 1, received: 1, consignment: 1, billed: 1, removed: 1 };

function billTab_() { var sh = sheet(BILL_TAB, BILL_HEAD); ensureCols(sh, BILL_HEAD.length); return sh; }
function vendorTab_() { var sh = sheet(VENDOR_TAB, VENDOR_HEAD); ensureCols(sh, VENDOR_HEAD.length); return sh; }
function billLogTab_() { var sh = sheet(BILL_LOG_TAB, BILL_LOG_HEAD); ensureCols(sh, BILL_LOG_HEAD.length); return sh; }

var BILL_KEYS_ = ["id", "created", "by", "status", "item", "kind", "brand", "size", "qty", "vendor", "patient", "ptcaNo", "caseDate",
  "sent", "sentBy", "billNo", "billDate", "received", "receivedBy", "stock", "note", "updated", "updatedBy"];

function billRows_() {
  var sh = billTab_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, BILL_HEAD.length).getValues().map(function (v, i) {
    var o = { row: i + 2 };
    BILL_KEYS_.forEach(function (k, j) { o[k] = cell(v[j]); });
    o.qty = Number(o.qty) || 1;
    return o;
  }).filter(function (o) { return o.id; });
}
function billRowValues_(o) {
  return BILL_KEYS_.map(function (k) { return k === "qty" ? (Number(o.qty) || 1) : String(o[k] == null ? "" : o[k]); });
}
function billWrite_(o) {
  var sh = billTab_();
  var vals = [billRowValues_(o)];
  if (o.row) { sh.getRange(o.row, 1, 1, BILL_HEAD.length).setNumberFormat("@").setValues(vals); return; }
  var at = sh.getLastRow() + 1;
  sh.getRange(at, 1, 1, BILL_HEAD.length).setNumberFormat("@").setValues(vals);
  o.row = at;
}
function billLog_(by, what, id, details) {
  var sh = billLogTab_();
  var at = sh.getLastRow() + 1;
  sh.getRange(at, 1, 1, BILL_LOG_HEAD.length).setNumberFormat("@").setValues([[cathNow_(), by || "", what, id || "", cathStr_(details, 500)]]);
}
function vendorsAll_() {
  var sh = vendorTab_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, VENDOR_HEAD.length).getValues().map(function (v, i) {
    return { row: i + 2, name: cathStr_(cell(v[0]), 80), phone: cathStr_(cell(v[1]), 30), brands: cathStr_(cell(v[2]), 500), updated: cell(v[3]), by: cell(v[4]) };
  }).filter(function (v) { return v.name; });
}
/* a WhatsApp number as wa.me wants it: digits only, with the country code (India when 10 digits) */
function billPhone_(s) {
  var d = String(s == null ? "" : s).replace(/[^0-9]/g, "").replace(/^0+/, "");
  if (d.length === 10) d = "91" + d;
  return d;
}

/* what the page needs: every open request, the closed ones of the last 120 days, the vendors, the newest 300 log lines */
function billGet_() {
  var rows = billRows_();
  var cut = Utilities.formatDate(new Date(Date.now() - 120 * 864e5), Session.getScriptTimeZone(), "yyyy-MM-dd");
  var open = { "to send": 1, sent: 1, consignment: 1 };
  var reqs = rows.filter(function (o) { return open[o.status] || String(o.updated || o.created).slice(0, 10) >= cut; })
    .map(function (o) { var c = {}; BILL_KEYS_.forEach(function (k) { c[k] = o[k]; }); return c; });
  var lsh = billLogTab_(), log = [];
  if (lsh.getLastRow() >= 2) {
    var n = Math.min(300, lsh.getLastRow() - 1);
    log = lsh.getRange(lsh.getLastRow() - n + 1, 1, n, BILL_LOG_HEAD.length).getValues().reverse()
      .map(function (v) { return { t: cell(v[0]), by: cell(v[1]), what: cell(v[2]), id: cell(v[3]), details: cell(v[4]) }; });
  }
  var cd = caseDevGet_();
  return { requests: reqs, vendors: vendorsAll_().map(function (v) { return { name: v.name, phone: v.phone, brands: v.brands }; }), log: log,
    caseDevices: cd.caseDevices, learned: cd.learned, checks: billChecksGet_(), removedCases: billRemovedGet_(),
    prices: priceAll_(), approvals: apprAll_(), adjust: adjGet_() };
}

/* 14.06: a whole case deleted from billing (a patient added by mistake, a duplicate).
   Its materials used and its bill requests not yet received are marked removed;
   a bill already received (stock added) is kept. The case is hidden from the
   billing lists and can be restored: one row per deleted case on "Removed cases". */
var BILL_RM_TAB = "Removed cases";
var BILL_RM_HEAD = ["Id", "Key", "Patient", "Case no", "Case date", "Removed", "By", "Why", "Items", "Restored", "Restored by"];
function billRmTab_() { var sh = sheet(BILL_RM_TAB, BILL_RM_HEAD); ensureCols(sh, BILL_RM_HEAD.length); return sh; }
function billRmRows_() {
  var sh = billRmTab_(); if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, BILL_RM_HEAD.length).getValues().map(function (v, i) {
    return { row: i + 2, id: cell(v[0]), key: cell(v[1]), patient: cell(v[2]), caseNo: cell(v[3]), caseDate: cell(v[4]), removed: cell(v[5]), by: cell(v[6]), why: cell(v[7]), items: cell(v[8]), restored: cell(v[9]), restoredBy: cell(v[10]) };
  }).filter(function (o) { return o.id; });
}
function billRemovedGet_() {
  var cut = Utilities.formatDate(new Date(Date.now() - 120 * 864e5), Session.getScriptTimeZone(), "yyyy-MM-dd");
  return billRmRows_().filter(function (o) { return String(o.removed).slice(0, 10) >= cut; })
    .map(function (o) { return { id: o.id, key: o.key, patient: o.patient, caseNo: o.caseNo, caseDate: o.caseDate, removed: o.removed, by: o.by, why: o.why, restored: o.restored }; });
}
function billCaseOp_(op, by, rows, find) {
  var sh = billRmTab_();
  if (op.op === "caseRemove") {
    var key = cathStr_(op.key, 80), why = cathStr_(op.why, 200);
    if (!key) throw new Error("which case?");
    if (!why) throw new Error("say why the case is deleted (it stays in the log)");
    var devRows = caseDevRows_(), devIds = (Array.isArray(op.devs) ? op.devs : []).map(String), reqIds = (Array.isArray(op.reqs) ? op.reqs : []).map(String);
    var gone = { devs: [], reqs: [] }, kept = 0;
    devIds.forEach(function (id) {
      var d = devRows.filter(function (r) { return r.id === id; })[0]; if (!d || d.status === "removed") return;
      gone.devs.push({ id: d.id, st: d.status });
      d.status = "removed"; d.note = cathStr_((d.note ? d.note + "; " : "") + "case deleted: " + why, 200); d.updated = cathNow_(); d.updatedBy = by;
      caseDevWrite_(d);
    });
    reqIds.forEach(function (id) {
      var o = find(id); if (!o || o.status === "removed") return;
      if (o.status !== "to send" && o.status !== "sent" && o.status !== "consignment") { kept++; return; }
      gone.reqs.push({ id: o.id, st: o.status });
      o.note = cathStr_((o.note ? o.note + "; " : "") + "case deleted (was " + o.status + "): " + why, 300); o.status = "removed"; o.updated = cathNow_(); o.updatedBy = by;
      billWrite_(o);
    });
    var rid = cathId_("X");
    sh.appendRow([rid, key, cathStr_(op.patient, 120), cathStr_(op.caseNo, 40), cathStr_(op.caseDate, 10), cathNow_(), by, why, JSON.stringify(gone).slice(0, 45000), "", ""]);
    billLog_(by, "case deleted", rid, [op.patient, op.caseNo].filter(Boolean).join(", ") + " — " + gone.devs.length + " used, " + gone.reqs.length + " billed taken off" + (kept ? ", " + kept + " received kept" : "") + " — " + why);
    return (op.patient || op.caseNo || "The case") + " deleted from billing" + (kept ? " (" + kept + " bill" + (kept === 1 ? "" : "s") + " already received kept)" : "") + ". It can be restored from Recent cases.";
  }
  // caseRestore
  var x = billRmRows_().filter(function (r) { return r.id === String(op.id || ""); })[0];
  if (!x) throw new Error("that deleted case is no longer on the sheet");
  if (x.restored) throw new Error("already restored");
  var it = {}; try { it = JSON.parse(x.items || "{}"); } catch (e) { it = {}; }
  var devRows2 = caseDevRows_(), n = 0;
  (it.devs || []).forEach(function (g) { var d = devRows2.filter(function (r) { return r.id === g.id; })[0]; if (d && d.status === "removed") { d.status = g.st || "active"; d.updated = cathNow_(); d.updatedBy = by; caseDevWrite_(d); n++; } });
  (it.reqs || []).forEach(function (g) { var o = find(g.id); if (o && o.status === "removed") { o.status = g.st || "to send"; o.updated = cathNow_(); o.updatedBy = by; billWrite_(o); n++; } });
  sh.getRange(x.row, 10, 1, 2).setValues([[cathNow_(), by]]);
  billLog_(by, "case restored", x.id, [x.patient, x.caseNo].filter(Boolean).join(", ") + " — " + n + " item(s) back");
  return (x.patient || x.caseNo || "The case") + " restored.";
}

/* a request's bill came (one request): its status, the stock, the log; says what happened to the stock */
function billReceive_(o, billNo, billDate, stock, by, why) {
  if (o.status !== "sent" && o.status !== "to send" && o.status !== "consignment") throw new Error(billLabelS_(o) + " is already " + o.status);
  o.billNo = cathStr_(billNo, 40); o.billDate = cathStr_(billDate, 10);
  if (!o.billNo) throw new Error("type the bill number");
  o.received = cathNow_(); o.receivedBy = by; o.updated = o.received; o.updatedBy = by;
  var stockSaid = "";
  if (o.status === "consignment") {
    o.status = "billed";
    stockSaid = "already in stock (consignment)";
  } else {
    o.status = "received";
    var how = stock === "photo" ? "photo" : "added";
    if (how === "added") {
      var items = invItems_();
      var it = o.item ? items.filter(function (x) { return x.id === o.item; })[0] : null;
      if (!it) it = invEnsure_(items, o.kind || "other", o.brand, o.size, by);
      if (it.kind === "stent") throw new Error("Stents come into stock from a stock photo.");
      invAppendMoves_([invMoveRow_({ item: it.id, kind: "received", units: o.qty, qty: o.qty, by: by,
        note: "bill " + o.billNo + (o.vendor ? " from " + o.vendor : "") + " for " + billWhomS_(o) + " (request " + o.id + ")" })]);
      invWriteTab_(items);
      o.item = it.id; o.stock = "added";
      stockSaid = "+" + o.qty + " to stock";
    } else { o.stock = "photo"; stockSaid = "stock to come from the stock photo"; }
  }
  billWrite_(o);
  billLog_(by, "bill received", o.id, "bill " + o.billNo + (o.billDate ? " of " + o.billDate : "") + (o.vendor ? " from " + o.vendor : "") + " · " + billLabelS_(o) + (billWhomS_(o) ? " for " + billWhomS_(o) : "") + " · " + stockSaid + (why ? " · " + why : ""));
  return stockSaid;
}
function billLabelS_(o) { return [o.brand, o.size].filter(Boolean).join(" ") + (o.qty > 1 ? " ×" + o.qty : ""); }
function billWhomS_(o) { return [o.patient, o.ptcaNo].filter(Boolean).join(", "); }

function billSave_(req) {
  var op = req.op && typeof req.op === "object" ? req.op : null;
  if (!op) throw new Error("nothing to change");
  var by = cathStr_(req.by, 60);
  if (!by) throw new Error("Put your name in Settings (Your name) first, so the log says who made the change.");
  var rows = billRows_();
  var find = function (id) { for (var i = 0; i < rows.length; i++) if (rows[i].id === String(id || "")) return rows[i]; return null; };
  var label = function (o) { return [o.brand, o.size].filter(Boolean).join(" ") + (o.qty > 1 ? " ×" + o.qty : ""); };
  var whom = function (o) { return [o.patient, o.ptcaNo].filter(Boolean).join(", "); };
  var said = "", o, ids;
  if (op.op === "devAdd" || op.op === "devRemove" || op.op === "devOx") { var saidD = caseDevSave_(op, by); return Object.assign(billGet_(), { said: saidD }); }
  switch (String(op.op || "")) {
    case "add": {
      // an item billed to a patient (not a stent: stents are billed from their stickers)
      var kind = invKindOf_(op.kind || "");
      if (kind === "stent") throw new Error("Stents are billed exactly from their stickers, not here.");
      var brand = cathStr_(op.brand, 120);
      if (!brand) throw new Error("which item?");
      if (!cathStr_(op.patient, 120) && !cathStr_(op.ptcaNo, 40)) throw new Error("which patient?");
      var qty = Number(op.qty || 1);
      if (!(qty >= 1 && qty <= 50 && Math.round(qty) === qty)) throw new Error("the number must be 1 to 50");
      o = { id: cathId_("B"), created: cathNow_(), by: by, status: "to send", item: cathStr_(op.item, 40), kind: kind, brand: brand, size: cathStr_(op.size, 60),
        qty: qty, vendor: cathStr_(op.vendor, 80), patient: cathStr_(op.patient, 120), ptcaNo: cathStr_(op.ptcaNo, 40), caseDate: cathStr_(op.caseDate, 10),
        note: cathStr_(op.note, 300), updated: cathNow_(), updatedBy: by };
      billWrite_(o);
      billLog_(by, "billed to patient", o.id, label(o) + " → " + whom(o) + (o.vendor ? " · " + o.vendor : ""));
      said = label(o) + " billed to " + (o.patient || o.ptcaNo) + ".";
      break;
    }
    case "vendorOf": {
      o = find(op.id); if (!o) throw new Error("that request is no longer there");
      if (o.status !== "to send") throw new Error("only a request not yet sent can change vendor");
      var was = o.vendor;
      o.vendor = cathStr_(op.vendor, 80); o.updated = cathNow_(); o.updatedBy = by;
      billWrite_(o);
      billLog_(by, "changed vendor", o.id, label(o) + " for " + whom(o) + ": " + (was || "none") + " → " + (o.vendor || "none"));
      said = label(o) + ": vendor " + (o.vendor || "cleared") + ".";
      break;
    }
    case "remove": {
      o = find(op.id); if (!o) throw new Error("that request is no longer there");
      if (o.status !== "to send" && o.status !== "sent" && o.status !== "consignment") throw new Error("a " + o.status + " request cannot be taken back");
      var st0 = o.status;
      o.status = "removed"; o.note = cathStr_((o.note ? o.note + "; " : "") + "removed (was " + st0 + ")" + (op.why ? ": " + op.why : ""), 300);
      o.updated = cathNow_(); o.updatedBy = by;
      billWrite_(o);
      billLog_(by, "removed", o.id, label(o) + " for " + whom(o) + " (was " + st0 + ")" + (op.why ? " — " + cathStr_(op.why, 200) : ""));
      said = label(o) + " taken off " + (o.patient || o.ptcaNo || "the list") + ".";
      break;
    }
    case "sent": {
      ids = Array.isArray(op.ids) ? op.ids.map(String) : [];
      var nS = 0, vend = "";
      ids.forEach(function (id) {
        var x = find(id); if (!x || x.status !== "to send") return;
        x.status = "sent"; x.sent = cathNow_(); x.sentBy = by; x.updated = x.sent; x.updatedBy = by;
        billWrite_(x); nS++; vend = x.vendor;
      });
      if (!nS) throw new Error("nothing left to send");
      billLog_(by, op.how === "copy" ? "copied the request" : "sent on WhatsApp", ids.join(" "), nS + " item(s) to " + (vend || "the vendor"));
      said = nS + " request" + (nS === 1 ? "" : "s") + " to " + (vend || "the vendor") + " marked sent.";
      break;
    }
    case "remind": {
      ids = Array.isArray(op.ids) ? op.ids.map(String) : [String(op.id || "")];
      var r0 = find(ids[0]);
      billLog_(by, "sent a reminder", ids.join(" "), r0 ? label(r0) + " for " + whom(r0) + " · " + r0.vendor : "");
      said = "Reminder noted in the log.";
      break;
    }
    case "received": {
      // the bill came. For an item billed to a patient: the item came with it, and is added to
      // the stock now (stock "added") unless the technicians say a stock photo will count it
      // (stock "photo"). For a consignment item: it was already on the shelf, so only the bill.
      o = find(op.id); if (!o) throw new Error("that request is no longer there");
      var stockSaid = billReceive_(o, op.billNo, op.billDate, op.stock, by);
      said = "Bill " + o.billNo + " received · " + label(o) + " · " + stockSaid + ".";
      break;
    }
    case "consign": {
      // a stock-in on consignment: on the shelf now, the bill later
      var kindC = invKindOf_(op.kind || "");
      var brandC = cathStr_(op.brand, 120); if (!brandC) throw new Error("which item?");
      var qC = Number(op.qty || 1);
      if (!(qC >= 1 && qC <= 1000 && Math.round(qC) === qC)) throw new Error("the number must be a whole number");
      o = { id: cathId_("B"), created: cathNow_(), by: by, status: "consignment", item: cathStr_(op.item, 40), kind: kindC, brand: brandC, size: cathStr_(op.size, 60),
        qty: qC, vendor: cathStr_(op.vendor, 80), stock: "added", note: "on consignment" + (op.note ? "; " + cathStr_(op.note, 200) : ""), updated: cathNow_(), updatedBy: by };
      billWrite_(o);
      billLog_(by, "stock in on consignment", o.id, label(o) + (o.vendor ? " from " + o.vendor : "") + " · bill to come");
      said = label(o) + " on consignment: waiting for its bill.";
      break;
    }
    case "reopen": {
      // a receipt marked by mistake: back to sent (the stock added with it is taken off again)
      o = find(op.id); if (!o) throw new Error("that request is no longer there");
      if (o.status !== "received" && o.status !== "billed") throw new Error("only a received bill can be undone");
      if (o.status === "received" && o.stock === "added" && o.item) {
        invAppendMoves_([invMoveRow_({ item: o.item, kind: "correction", units: o.qty, qty: -o.qty, by: by, note: "bill " + o.billNo + " undone (request " + o.id + ")" })]);
        invWriteTab_(invItems_());
      }
      var back = o.status === "billed" ? "consignment" : "sent";
      billLog_(by, "undid bill received", o.id, "bill " + o.billNo + " · " + label(o) + " for " + whom(o) + (o.status === "received" && o.stock === "added" ? " · −" + o.qty + " from stock" : ""));
      o.status = back; o.billNo = ""; o.billDate = ""; o.received = ""; o.receivedBy = ""; o.stock = back === "consignment" ? "added" : "";
      o.updated = cathNow_(); o.updatedBy = by;
      billWrite_(o);
      said = label(o) + " is waiting for its bill again.";
      break;
    }
    case "vendor": {
      // add or change a vendor: name, WhatsApp number, brands supplied
      var name = cathStr_(op.name, 80); if (!name) throw new Error("the vendor's name");
      var phone = cathStr_(op.phone, 30);
      if (phone && billPhone_(phone).length < 11) throw new Error("the WhatsApp number looks short: give 10 digits (or the country code and number)");
      var vs = vendorsAll_(), sh = vendorTab_();
      var old = vs.filter(function (v) { return invNorm_(v.name) === invNorm_(op.was || name); })[0];
      var clash = vs.filter(function (v) { return v !== old && invNorm_(v.name) === invNorm_(name); })[0];
      if (clash) throw new Error(clash.name + " is already on the list");
      var brandsV = op.brands != null ? cathStr_(op.brands, 500) : old ? old.brands : "";
      var vals = [[name, phone, brandsV, cathNow_(), by]];
      if (old) sh.getRange(old.row, 1, 1, VENDOR_HEAD.length).setNumberFormat("@").setValues(vals);
      else sh.getRange(sh.getLastRow() + 1, 1, 1, VENDOR_HEAD.length).setNumberFormat("@").setValues(vals);
      var moved = 0;
      if (old && old.name !== name) {
        // a new name: the requests still open go with it (received ones keep the name they had)
        rows.forEach(function (x) {
          if (x.vendor === old.name && (x.status === "to send" || x.status === "sent" || x.status === "consignment")) { x.vendor = name; x.updated = cathNow_(); x.updatedBy = by; billWrite_(x); moved++; }
        });
      }
      var chg = old ? [old.name !== name ? "name " + old.name + " → " + name : "", old.phone !== phone ? "WhatsApp " + (old.phone || "none") + " → " + (phone || "none") : ""].filter(Boolean).join(", ") : "";
      billLog_(by, old ? "changed vendor details" : "added a vendor", "", old ? name + (chg ? " · " + chg : " · no change") + (moved ? " · " + moved + " open request(s) moved to the new name" : "")
        : name + (phone ? " · " + phone : "") + (brandsV ? " · " + brandsV : ""));
      said = name + (old ? " saved." : " added.") + (moved ? " " + moved + " open request(s) now under " + name + "." : "");
      break;
    }
    case "link": {
      // a product linked to a vendor (taken off any other vendor: one vendor per product), or unlinked
      var prod = cathStr_(op.product, 120); if (!prod) throw new Error("which product?");
      var vsL = vendorsAll_(), shL = vendorTab_(), key = invNorm_(prod);
      var me = vsL.filter(function (v) { return v.name === cathStr_(op.vendor, 80); })[0];
      if (!me) throw new Error("that vendor is no longer on the list");
      var list = function (v) { return String(v.brands || "").split(/[,;\n]+/).map(function (w) { return cathStr_(w, 120); }).filter(Boolean); };
      var put = function (v, l) { v.brands = l.join(", "); shL.getRange(v.row, 3, 1, 3).setNumberFormat("@").setValues([[v.brands, cathNow_(), by]]); };
      if (op.on === false) {
        var l0 = list(me), l1 = l0.filter(function (w) { return invNorm_(w) !== key; });
        if (l1.length === l0.length) throw new Error(prod + " is not linked to " + me.name);
        put(me, l1);
        billLog_(by, "unlinked a product", "", prod + " from " + me.name);
        said = prod + " unlinked from " + me.name + ".";
      } else {
        var from = [];
        vsL.forEach(function (v) {
          if (v === me) return;
          var l = list(v), m = l.filter(function (w) { return invNorm_(w) !== key; });
          if (m.length !== l.length) { put(v, m); from.push(v.name); }
        });
        var lm = list(me);
        if (lm.some(function (w) { return invNorm_(w) === key; }) && !from.length) throw new Error(prod + " is already linked to " + me.name);
        if (!lm.some(function (w) { return invNorm_(w) === key; })) lm.push(prod);
        put(me, lm);
        billLog_(by, "linked a product", "", prod + " to " + me.name + (from.length ? " (taken off " + from.join(", ") + ")" : ""));
        said = prod + " linked to " + me.name + (from.length ? " (no longer " + from.join(", ") + ")" : "") + ".";
      }
      break;
    }
    case "caseRemove": case "caseRestore": {
      said = billCaseOp_(op, by, rows, find);
      break;
    }
    case "checkSave": case "checkFinal": case "checkRemove": {
      said = billCheckOp_(op, by, rows, find);
      break;
    }
    case "priceSet": case "approvalSet": case "adjAdd": case "adjTo": case "adjRemove": {
      said = billMoneyOp_(op, by, rows, find);
      break;
    }
    default:
      throw new Error("unknown change " + op.op);
  }
  return Object.assign(billGet_(), { said: said, checkId: BILL_CHECK_LAST_ });
}

/* 13.98: the materials used in a case, added by the technicians — by barcode
   (read on the phone, no Gemini) or by hand. One row per device, kept for ever
   (a row taken back is marked removed). This is a record of the case: it does
   not change the stock (a PTCA's stock comes off from its utilization sheet). */
var CASEDEV_TAB = "Case devices";
var CASEDEV_HEAD = ["Id", "Time", "By", "Status", "Patient", "Case No", "Case date", "Kind", "Brand", "Size", "Qty", "LOT", "Expiry", "Serial", "GTIN", "Barcode", "How", "Note", "Updated", "Updated by", "Box", "Ox", "No barcode why"];
var CASEDEV_KEYS_ = ["id", "t", "by", "status", "patient", "caseNo", "caseDate", "kind", "brand", "size", "qty", "lot", "expiry", "serial", "gtin", "barcode", "how", "note", "updated", "updatedBy", "box", "ox", "noBcWhy"];
function caseDevTab_() { var sh = sheet(CASEDEV_TAB, CASEDEV_HEAD); ensureCols(sh, CASEDEV_HEAD.length); return sh; }
function caseDevRows_() {
  var sh = caseDevTab_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, CASEDEV_HEAD.length).getValues().map(function (v, i) {
    var o = { row: i + 2 };
    CASEDEV_KEYS_.forEach(function (k, j) { o[k] = cell(v[j]); });
    o.qty = Number(o.qty) || 1;
    return o;
  }).filter(function (o) { return o.id; });
}
function caseDevWrite_(o) {
  var sh = caseDevTab_(), vals = [CASEDEV_KEYS_.map(function (k) { return k === "qty" ? (Number(o.qty) || 1) : String(o[k] == null ? "" : o[k]); })];
  var at = o.row || sh.getLastRow() + 1;
  sh.getRange(at, 1, 1, CASEDEV_HEAD.length).setNumberFormat("@").setValues(vals);
  o.row = at;
}
/* the products learned from barcodes typed in by the technicians: GTIN → kind, brand, size */
function caseDevLearned_(rows) {
  var m = {};
  rows.forEach(function (o) { if (o.status !== "removed" && /^\d{14}$/.test(o.gtin) && o.brand) m["G:" + o.gtin] = { kind: o.kind, brand: o.brand, size: o.size }; });
  return m;
}
/* 14.02: what the technicians' key alone may read — the materials used of each case */
function billGetUsed_() { var cd = caseDevGet_(); return { requests: [], vendors: [], log: [], caseDevices: cd.caseDevices, learned: cd.learned, checks: [], removedCases: billRemovedGet_() }; }
function caseDevGet_() {
  var rows = caseDevRows_();
  var cut = Utilities.formatDate(new Date(Date.now() - 120 * 864e5), Session.getScriptTimeZone(), "yyyy-MM-dd");
  return {
    caseDevices: rows.filter(function (o) { return o.status !== "removed" && String(o.caseDate || o.t).slice(0, 10) >= cut; })
      .map(function (o) { var c = {}; CASEDEV_KEYS_.forEach(function (k) { c[k] = o[k]; }); return c; }),
    learned: caseDevLearned_(rows)
  };
}
function caseDevSave_(op, by) {
  var said = "";
  if (op.op === "devAdd") {
    var list = Array.isArray(op.items) ? op.items.slice(0, 40) : [];
    if (!list.length) throw new Error("nothing to add");
    var patient = cathStr_(op.patient, 120), caseNo = cathStr_(op.caseNo, 40);
    if (!patient && !caseNo) throw new Error("which patient?");
    var rows = caseDevRows_(), n = 0;
    // a stock box goes to one patient only: checked for the whole list before anything is written
    list.forEach(function (x) {
      // a stent needs its barcode, a box picked from the stock list, or a reason (kept in the log)
      if (invKindOf_(x.kind || "") === "stent" && !cathStr_(x.barcode, 300) && !cathStr_(x.box, 40) && !cathStr_(x.noBcWhy, 150))
        throw new Error("a stent needs its barcode, a box picked from the stock list, or the reason there is no barcode");
      var b = cathStr_(x.box, 40); if (!b) return;
      var o2 = rows.filter(function (r) { return r.status !== "removed" && r.box === b && !(r.caseNo === caseNo && r.patient === patient); })[0];
      if (o2) throw new Error("that box (" + [x.brand, x.size, x.lot ? "LOT " + x.lot : ""].filter(Boolean).join(" ") + ") is already on " + (o2.patient || o2.caseNo) + " — take it off there first");
    });
    list.forEach(function (x) {
      var brand = cathStr_(x.brand, 120); if (!brand) throw new Error("each item needs its name (brand)");
      var qty = Number(x.qty || 1); if (!(qty >= 1 && qty <= 50 && Math.round(qty) === qty)) throw new Error("the number must be 1 to 50");
      var bc = cathStr_(x.barcode, 300);
      // the same barcode on the same case once (a sticker photographed twice)
      if (bc && rows.some(function (r) { return r.status !== "removed" && r.barcode === bc && r.caseNo === caseNo && r.patient === patient; })) return;
      // a box picked from the stock list: once on a case; on another case it is refused (one box, one patient)
      var box = cathStr_(x.box, 40);
      if (box) {
        var other = rows.filter(function (r) { return r.status !== "removed" && r.box === box; })[0];
        if (other && other.caseNo === caseNo && other.patient === patient) return;
      }
      var o = { id: cathId_("D"), t: cathNow_(), by: by, status: "active", patient: patient, caseNo: caseNo, caseDate: cathStr_(op.caseDate, 10),
        kind: invKindOf_(x.kind || ""), brand: brand, size: cathStr_(x.size, 60), qty: qty, lot: cathStr_(x.lot, 40), expiry: cathStr_(x.expiry, 10),
        serial: cathStr_(x.serial, 40), gtin: /^\d{14}$/.test(String(x.gtin || "")) ? String(x.gtin) : "", barcode: bc, how: bc ? "barcode" : box ? "picked" : "hand", note: cathStr_(x.note, 200),
        updated: cathNow_(), updatedBy: by, box: box,
        ox: invKindOf_(x.kind || "") !== "stent" && x.ox ? "ox" : "", noBcWhy: bc || box ? "" : cathStr_(x.noBcWhy, 150) };
      caseDevWrite_(o); rows.push(o); n++;
      billLog_(by, "material used (" + o.how + (o.ox ? ", Ox" : "") + ")", o.id, [o.brand, o.size].filter(Boolean).join(" ") + (o.qty > 1 ? " ×" + o.qty : "") + (o.lot ? " · LOT " + o.lot : "") + " → " + [patient, caseNo].filter(Boolean).join(", ")
        + (o.noBcWhy ? " — no barcode: " + o.noBcWhy : ""));
    });
    said = n ? n + " item" + (n === 1 ? "" : "s") + " added to " + (patient || caseNo) + "." : "Already on this case.";
  } else if (op.op === "devOx") {
    // Ox = an item marked ox (not a stent): marked or unmarked on the case, logged
    var all2 = caseDevRows_(), o3 = all2.filter(function (r) { return r.id === String(op.id || ""); })[0];
    if (!o3 || o3.status === "removed") throw new Error("that item is no longer on the case");
    if (o3.kind === "stent") throw new Error("a stent cannot be marked Ox");
    o3.ox = op.on ? "ox" : ""; o3.updated = cathNow_(); o3.updatedBy = by;
    caseDevWrite_(o3);
    billLog_(by, op.on ? "marked Ox" : "Ox taken off", o3.id, [o3.brand, o3.size].filter(Boolean).join(" ") + " · " + [o3.patient, o3.caseNo].filter(Boolean).join(", "));
    said = [o3.brand, o3.size].filter(Boolean).join(" ") + (op.on ? " marked Ox." : " no longer Ox.");
  } else if (op.op === "devRemove") {
    var all = caseDevRows_(), o2 = all.filter(function (r) { return r.id === String(op.id || ""); })[0];
    if (!o2 || o2.status === "removed") throw new Error("that item is no longer on the case");
    o2.status = "removed"; o2.note = cathStr_((o2.note ? o2.note + "; " : "") + "removed" + (op.why ? ": " + op.why : ""), 200); o2.updated = cathNow_(); o2.updatedBy = by;
    caseDevWrite_(o2);
    billLog_(by, "material taken off the case", o2.id, [o2.brand, o2.size].filter(Boolean).join(" ") + " · " + [o2.patient, o2.caseNo].filter(Boolean).join(", ") + (op.why ? " — " + cathStr_(op.why, 150) : ""));
    said = [o2.brand, o2.size].filter(Boolean).join(" ") + " taken off " + (o2.patient || o2.caseNo) + ".";
  }
  return said;
}

/* 14.03: checking a vendor's bill before it is accepted.
   The vendor sends a bill for a patient (a PDF on WhatsApp, or the paper bill).
   The senior technician checks it against what the lab billed to that patient:
   name, procedure date, cath and PTCA numbers, and every item with its size and
   number. A wrong bill is flagged (what is wrong, what it should say) and sent
   back; the corrected bill is checked again (round 2, 3…). A right bill is
   accepted. When the final paper bill comes, a photo of it is checked against
   the accepted one, and its items are received (the stock as before).
   One row per bill in "Bill checks", kept for ever; the photos and PDFs go to
   the Drive folder "Bill checks" in the CAG Inbox.
   state: checking → correction (flagged, waiting for the corrected bill)
          → accepted (waiting for the final paper bill) → final; or removed */
var CHECK_TAB = "Bill checks", BILL_CHECK_LAST_ = "";
var CHECK_HEAD = ["Id", "Created", "By", "State", "Vendor", "Patient", "Cath No", "PTCA No", "Procedure date", "Bill no", "Bill date", "Requests",
  "Round", "Flags", "Files", "Read", "Updated", "Updated by", "Note", "Final", "Final by"];
var CHECK_KEYS_ = ["id", "created", "by", "state", "vendor", "patient", "cathNo", "ptcaNo", "procDate", "billNo", "billDate", "requests",
  "round", "flags", "files", "read", "updated", "updatedBy", "note", "final", "finalBy"];
var CHECK_FIELDS_ = { patient: "Patient's name", procDate: "Procedure date", cathNo: "Cath no.", ptcaNo: "PTCA no.", billNo: "Bill no.", billDate: "Bill date", item: "Item", size: "Size", qty: "Number", extra: "Not ours", missing: "Missing", other: "Other" };
function checkTab_() { var sh = sheet(CHECK_TAB, CHECK_HEAD); ensureCols(sh, CHECK_HEAD.length); return sh; }
function checkRows_() {
  var sh = checkTab_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, CHECK_HEAD.length).getValues().map(function (v, i) {
    var o = { row: i + 2 };
    CHECK_KEYS_.forEach(function (k, j) { o[k] = cell(v[j]); });
    o.round = Number(o.round) || 1;
    return o;
  }).filter(function (o) { return o.id; });
}
function checkWrite_(o) {
  var sh = checkTab_(), vals = [CHECK_KEYS_.map(function (k) { return k === "round" ? (Number(o.round) || 1) : String(o[k] == null ? "" : o[k]); })];
  var at = o.row || sh.getLastRow() + 1;
  sh.getRange(at, 1, 1, CHECK_HEAD.length).setNumberFormat("@").setValues(vals);
  o.row = at;
}
/* every open check, and the closed ones of the last 180 days */
function billChecksGet_() {
  var cut = Utilities.formatDate(new Date(Date.now() - 180 * 864e5), Session.getScriptTimeZone(), "yyyy-MM-dd");
  return checkRows_().filter(function (o) { return o.state !== "removed" && (o.state !== "final" || String(o.updated).slice(0, 10) >= cut); })
    .map(function (o) { var c = {}; CHECK_KEYS_.forEach(function (k) { c[k] = o[k]; }); return c; });
}
function checkFolder_() {
  var pr = PropertiesService.getScriptProperties(), id = pr.getProperty("BILL_CHECK_FOLDER");
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  var inbox = batchFolders_().inbox, it = inbox.getFoldersByName("Bill checks");
  var fo = it.hasNext() ? it.next() : inbox.createFolder("Bill checks");
  pr.setProperty("BILL_CHECK_FOLDER", fo.getId());
  return fo;
}
/* a bill's photo or PDF kept in Drive: its file id */
function checkKeepFile_(file, o, what) {
  if (!file || !file.b64) return "";
  var mime = String(file.mime || "image/jpeg").toLowerCase();
  if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(mime)) throw new Error("a bill must be a photo or a PDF");
  var bytes = Utilities.base64Decode(String(file.b64));
  if (bytes.length > 15 * 1024 * 1024) throw new Error("that file is over 15 MB");
  var ext = mime === "application/pdf" ? ".pdf" : mime === "image/png" ? ".png" : ".jpg";
  var name = [String(o.procDate || o.created).slice(0, 10), o.patient || o.ptcaNo || "bill", o.vendor, what, "round " + (o.round || 1)]
    .filter(Boolean).join(" · ").replace(/[\/\\:*?"<>|]/g, "-") + ext;
  return checkFolder_().createFile(Utilities.newBlob(bytes, mime, name)).getId();
}
function checkFlagsText_(flags) {
  return flags.map(function (f) { return (CHECK_FIELDS_[f.f] || f.f) + (f.what ? " (" + f.what + ")" : "") + ": bill says " + (f.bill || "—") + ", should be " + (f.ours || "—"); }).join("; ");
}
function billCheckOp_(op, by, rows, find) {
  var all = checkRows_(), o = op.id ? all.filter(function (x) { return x.id === String(op.id); })[0] : null;
  if (op.id && !o) throw new Error("that bill check is no longer there");
  var who = function (x) { return [x.patient, x.ptcaNo || x.cathNo].filter(Boolean).join(", ") || "?"; };
  var flags = (Array.isArray(op.flags) ? op.flags : []).slice(0, 40).map(function (f) {
    return { f: cathStr_(f && f.f, 20), what: cathStr_(f && f.what, 80), rid: cathStr_(f && f.rid, 40), bill: cathStr_(f && f.bill, 120), ours: cathStr_(f && f.ours, 120) };
  }).filter(function (f) { return f.f; });
  if (op.op === "checkRemove") {
    if (o.state === "final") throw new Error("a bill whose final copy came cannot be taken off");
    o.state = "removed"; o.note = cathStr_((o.note ? o.note + "; " : "") + "removed" + (op.why ? ": " + op.why : ""), 400);
    o.updated = cathNow_(); o.updatedBy = by; checkWrite_(o);
    billLog_(by, "removed a bill check", o.id, who(o) + (o.vendor ? " · " + o.vendor : "") + (op.why ? " — " + cathStr_(op.why, 200) : ""));
    return "Bill check for " + who(o) + " taken off.";
  }
  if (op.op === "checkFinal") {
    if (!o) throw new Error("which bill?");
    if (o.state !== "accepted") throw new Error("accept the bill first; the final bill is checked against the accepted one");
    var billNo = cathStr_(op.billNo || o.billNo, 40);
    if (!billNo) throw new Error("type the bill number");
    var fid = checkKeepFile_(op.file, o, "final");
    if (fid) o.files = [o.files, fid].filter(Boolean).join(" ");
    var ids = String(o.requests || "").split(/\s+/).filter(Boolean), got = [], skipped = [];
    ids.forEach(function (id) {
      var r = find(id);
      if (!r) { skipped.push(id); return; }
      if (r.status !== "sent" && r.status !== "to send" && r.status !== "consignment") { skipped.push(billLabelS_(r) + " (" + r.status + ")"); return; }
      billReceive_(r, billNo, op.billDate || o.billDate, op.stock, by, "final bill checked (" + o.id + ")");
      got.push(billLabelS_(r));
    });
    o.state = "final"; o.billNo = billNo; o.billDate = cathStr_(op.billDate || o.billDate, 10);
    o.final = cathNow_(); o.finalBy = by; o.updated = o.final; o.updatedBy = by; checkWrite_(o);
    billLog_(by, "final bill received", o.id, "bill " + billNo + " · " + who(o) + (o.vendor ? " · " + o.vendor : "") + " · " + (got.length ? got.join(", ") : "no open item") + (skipped.length ? " · already done: " + skipped.join(", ") : ""));
    return "Final bill " + billNo + " in: " + (got.length ? got.length + " item" + (got.length === 1 ? "" : "s") + " received" : "nothing left open") + ".";
  }
  // checkSave: a new bill, or a check saved, flagged or accepted
  var fresh = !o;
  if (fresh) o = { id: cathId_("C"), created: cathNow_(), by: by, state: "checking", round: 1 };
  else if (o.state === "final" || o.state === "removed") throw new Error("this bill is already " + o.state);
  if (!fresh && op.newRound) { o.round = (Number(o.round) || 1) + 1; o.state = "checking"; }
  ["vendor", "patient", "cathNo", "ptcaNo", "procDate", "billNo", "billDate"].forEach(function (k) { if (op[k] != null) o[k] = cathStr_(op[k], k === "patient" ? 120 : 60); });
  if (Array.isArray(op.requests)) o.requests = op.requests.map(function (x) { return cathStr_(x, 40); }).filter(Boolean).slice(0, 40).join(" ");
  if (!o.patient && !o.ptcaNo && !o.cathNo) throw new Error("which patient is the bill for?");
  if (op.read) o.read = cathStr_(typeof op.read === "string" ? op.read : JSON.stringify(op.read), 3000);
  if (op.note != null) o.note = cathStr_(op.note, 400);
  var fid2 = checkKeepFile_(op.file, o, "draft");
  if (fid2) o.files = [o.files, fid2].filter(Boolean).join(" ");
  var res = String(op.result || "save"), said;
  if (res === "flag") {
    if (!flags.length) throw new Error("tick what is wrong first");
    o.state = "correction"; o.flags = JSON.stringify(flags).slice(0, 4000);
    billLog_(by, "flagged a bill", o.id, who(o) + (o.vendor ? " · " + o.vendor : "") + " · round " + o.round + " · " + checkFlagsText_(flags));
    said = flags.length + " correction" + (flags.length === 1 ? "" : "s") + " flagged for " + who(o) + ".";
  } else if (res === "accept") {
    o.state = "accepted"; o.flags = "";
    billLog_(by, "accepted a bill", o.id, who(o) + (o.vendor ? " · " + o.vendor : "") + (o.billNo ? " · bill " + o.billNo : "") + " · round " + o.round + " · final paper bill to come");
    said = "Bill for " + who(o) + " accepted. Waiting for the final paper bill.";
  } else {
    if (flags.length) o.flags = JSON.stringify(flags).slice(0, 4000);
    billLog_(by, fresh ? "new bill to check" : op.newRound ? "corrected bill came" : "saved a bill check", o.id, who(o) + (o.vendor ? " · " + o.vendor : "") + " · round " + o.round + (fid2 ? " · file kept" : ""));
    said = fresh ? "Bill for " + who(o) + " saved to check." : op.newRound ? "Corrected bill (round " + o.round + ") for " + who(o) + "." : "Saved.";
  }
  o.updated = cathNow_(); o.updatedBy = by;
  checkWrite_(o);
  BILL_CHECK_LAST_ = o.id;
  return said;
}
/* a bill kept for a check, sent back to the app to show beside the new one (only a file of that check) */
function billCheckFile_(req) {
  var o = checkRows_().filter(function (x) { return x.id === String(req.id || ""); })[0];
  if (!o) throw new Error("that bill check is no longer there");
  var fid = String(req.fileId || "");
  if (String(o.files || "").split(/\s+/).indexOf(fid) < 0) throw new Error("that file is not one of this bill's");
  var f = DriveApp.getFileById(fid), b = f.getBlob();
  if (b.getBytes().length > 12 * 1024 * 1024) throw new Error("the kept file is too large to show here — open it in Drive");
  return { mime: b.getContentType(), b64: Utilities.base64Encode(b.getBytes()), name: f.getName() };
}


/* 14.22 (1 Jan 2027, Dr Yadav): money on the bill.
   - "Material prices": one price per brand of each kind — every size of a balloon or stent brand costs the same.
   - "Case approvals": the amount approved for a case (PM-JAY); the department gets 70% of it, and what is
     billed to the patient should stay within that.
   - "To adjust": a material that did not fit in its own patient's bill (over the 70%), waiting to be billed
     to another patient with room in the bill; "Add to this case" bills it there and closes it. Kept for ever. */
var PRICE_TAB = "Material prices", APPR_TAB = "Case approvals", ADJ_TAB = "To adjust";
var PRICE_HEAD = ["Key", "Kind", "Brand", "Price (Rs)", "Updated", "By"];
var APPR_HEAD = ["Case key", "Patient", "Case no", "Case date", "Approved (Rs)", "Updated", "By"];
var ADJ_HEAD = ["Id", "Created", "By", "Status", "Kind", "Brand", "Size", "Qty", "Item id", "From patient", "From case", "From date", "Price (Rs)",
  "From request", "From device", "To patient", "To case", "To request", "Adjusted", "Adjusted by", "Note"];
var ADJ_KEYS_ = ["id", "created", "by", "status", "kind", "brand", "size", "qty", "item", "fromPatient", "fromCase", "fromDate", "price",
  "fromReq", "fromDev", "toPatient", "toCase", "toReq", "adjusted", "adjustedBy", "note"];
function priceKey_(kind, brand) { return invKindOf_(kind || "") + "|" + String(brand || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
function moneyTab_(name, head) { var sh = sheet(name, head); ensureCols(sh, head.length); return sh; }
function moneyRows_(name, head) {
  var sh = moneyTab_(name, head);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().map(function (v, i) { var o = v.map(cell); o.row = i + 2; return o; });
}
function moneyPut_(name, head, row, vals) {
  var sh = moneyTab_(name, head), at = row || sh.getLastRow() + 1;
  sh.getRange(at, 1, 1, head.length).setNumberFormat("@").setValues([vals.map(function (x) { return String(x == null ? "" : x); })]);
  return at;
}
function moneyNum_(v) { var n = Number(String(v == null ? "" : v).replace(/[,\s₹]/g, "").replace(/^rs\.?/i, "")); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN; }
function priceAll_() {
  return moneyRows_(PRICE_TAB, PRICE_HEAD).filter(function (r) { return r[0] && r[3] !== ""; })
    .map(function (r) { return { key: r[0], kind: r[1], brand: r[2], price: Number(r[3]) || 0, updated: r[4], by: r[5] }; });
}
function apprAll_() {
  return moneyRows_(APPR_TAB, APPR_HEAD).filter(function (r) { return r[0]; })
    .map(function (r) { return { key: r[0], patient: r[1], caseNo: r[2], caseDate: r[3], approved: r[4] === "" ? null : Number(r[4]) || 0, updated: r[5], by: r[6] }; });
}
function adjRows_() {
  return moneyRows_(ADJ_TAB, ADJ_HEAD).map(function (r) { var o = { row: r.row }; ADJ_KEYS_.forEach(function (k, j) { o[k] = r[j]; }); o.qty = Number(o.qty) || 1; return o; })
    .filter(function (o) { return o.id; });
}
function adjGet_() {
  var cut = Utilities.formatDate(new Date(Date.now() - 60 * 864e5), Session.getScriptTimeZone(), "yyyy-MM-dd");
  return adjRows_().filter(function (o) { return o.status === "open" || String(o.adjusted || o.created).slice(0, 10) >= cut; })
    .map(function (o) { var c = {}; ADJ_KEYS_.forEach(function (k) { c[k] = o[k]; }); return c; });
}
function adjWrite_(o) { o.row = moneyPut_(ADJ_TAB, ADJ_HEAD, o.row, ADJ_KEYS_.map(function (k) { return k === "qty" ? (Number(o.qty) || 1) : o[k]; })); }
function billMoneyOp_(op, by, rows, find) {
  var lab = function (o) { return [o.brand, o.size].filter(Boolean).join(" ") + (Number(o.qty) > 1 ? " ×" + o.qty : ""); };
  if (op.op === "priceSet") {
    var brand = cathStr_(op.brand, 120); if (!brand) throw new Error("which brand?");
    var key = priceKey_(op.kind, brand), p = String(op.price == null ? "" : op.price).trim() === "" ? "" : moneyNum_(op.price);
    if (p !== "" && isNaN(p)) throw new Error("the price must be a number");
    var hit = moneyRows_(PRICE_TAB, PRICE_HEAD).filter(function (r) { return r[0] === key; })[0];
    var was = hit ? hit[3] : "";
    moneyPut_(PRICE_TAB, PRICE_HEAD, hit ? hit.row : 0, [key, invKindOf_(op.kind || ""), brand, p, cathNow_(), by]);
    billLog_(by, "price", key, brand + ": " + (was === "" ? "none" : "Rs " + was) + " → " + (p === "" ? "none" : "Rs " + p));
    return brand + (p === "" ? ": price cleared." : ": Rs " + p + " (every size).");
  }
  if (op.op === "approvalSet") {
    var k = cathStr_(op.key, 80); if (!k) throw new Error("which case?");
    var a = String(op.approved == null ? "" : op.approved).trim() === "" ? "" : moneyNum_(op.approved);
    if (a !== "" && isNaN(a)) throw new Error("the approved amount must be a number");
    var h2 = moneyRows_(APPR_TAB, APPR_HEAD).filter(function (r) { return r[0] === k; })[0];
    var was2 = h2 ? h2[4] : "";
    moneyPut_(APPR_TAB, APPR_HEAD, h2 ? h2.row : 0, [k, cathStr_(op.patient, 120), cathStr_(op.caseNo, 40), cathStr_(op.caseDate, 10), a, cathNow_(), by]);
    billLog_(by, "approved amount", k, [op.patient, op.caseNo].filter(Boolean).join(", ") + ": " + (was2 === "" ? "none" : "Rs " + was2) + " → " + (a === "" ? "none" : "Rs " + a));
    return a === "" ? "Approved amount cleared." : "Approved Rs " + a + " · 70% = Rs " + Math.round(a * 0.7) + ".";
  }
  if (op.op === "adjAdd") {
    var o = { id: cathId_("A"), created: cathNow_(), by: by, status: "open", kind: invKindOf_(op.kind || ""), brand: cathStr_(op.brand, 120), size: cathStr_(op.size, 60),
      qty: Number(op.qty) || 1, item: cathStr_(op.item, 40), fromPatient: cathStr_(op.patient, 120), fromCase: cathStr_(op.caseNo, 40), fromDate: cathStr_(op.caseDate, 10),
      price: isNaN(moneyNum_(op.price)) ? "" : moneyNum_(op.price), fromReq: "", fromDev: cathStr_(op.dev, 40), toPatient: "", toCase: "", toReq: "", adjusted: "", adjustedBy: "", note: cathStr_(op.note, 200) };
    if (!o.brand) throw new Error("which item?");
    if (o.kind === "stent") throw new Error("a stent is billed exactly to its own patient — it cannot be adjusted");
    if (op.req) {
      var r = find(op.req); if (!r) throw new Error("that bill item is no longer there");
      if (r.status !== "to send") throw new Error("only an item not yet sent to the vendor can move to To adjust");
      r.status = "removed"; r.note = cathStr_((r.note ? r.note + "; " : "") + "moved to To adjust", 300); r.updated = cathNow_(); r.updatedBy = by;
      billWrite_(r); o.fromReq = r.id;
      if (!o.item) o.item = r.item;
    }
    adjWrite_(o);
    billLog_(by, "to adjust", o.id, lab(o) + " from " + [o.fromPatient, o.fromCase].filter(Boolean).join(", ") + (o.fromReq ? " (taken off its bill)" : ""));
    return lab(o) + " is in To adjust.";
  }
  var all = adjRows_(), a2 = all.filter(function (x) { return x.id === String(op.id || ""); })[0];
  if (!a2) throw new Error("that item is no longer in To adjust");
  if (a2.status !== "open") throw new Error("that item was already " + a2.status);
  if (op.op === "adjTo") {
    if (!cathStr_(op.patient, 120) && !cathStr_(op.ptcaNo, 40)) throw new Error("which patient?");
    var n = { id: cathId_("B"), created: cathNow_(), by: by, status: "to send", item: a2.item, kind: a2.kind, brand: a2.brand, size: a2.size, qty: a2.qty,
      vendor: cathStr_(op.vendor, 80), patient: cathStr_(op.patient, 120), ptcaNo: cathStr_(op.ptcaNo, 40), caseDate: cathStr_(op.caseDate, 10),
      note: cathStr_("adjusted from " + [a2.fromPatient, a2.fromCase, a2.fromDate].filter(Boolean).join(", "), 300), updated: cathNow_(), updatedBy: by };
    billWrite_(n);
    a2.status = "adjusted"; a2.toPatient = n.patient; a2.toCase = n.ptcaNo; a2.toReq = n.id; a2.adjusted = cathNow_(); a2.adjustedBy = by;
    adjWrite_(a2);
    billLog_(by, "adjusted", a2.id, lab(a2) + ": " + [a2.fromPatient, a2.fromCase].filter(Boolean).join(", ") + " → " + [n.patient, n.ptcaNo].filter(Boolean).join(", "));
    return lab(a2) + " billed to " + (n.patient || n.ptcaNo) + ".";
  }
  // adjRemove
  a2.status = "removed"; a2.note = cathStr_((a2.note ? a2.note + "; " : "") + "removed" + (op.why ? ": " + op.why : ""), 200); a2.adjusted = cathNow_(); a2.adjustedBy = by;
  adjWrite_(a2);
  billLog_(by, "taken off To adjust", a2.id, lab(a2) + (op.why ? " — " + cathStr_(op.why, 150) : ""));
  return lab(a2) + " taken off To adjust.";
}
