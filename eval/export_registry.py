#!/usr/bin/env python3
"""Turn the registry Sheet, downloaded as .xlsx, into the JSON that eval/wordkeys.js and
eval/score.js read.

   python3 eval/export_registry.py REGISTRY.xlsx OUT.json

Needs openpyxl (pip install openpyxl). OUT.json holds patient names: keep it off GitHub.

  cases  every CAG 2026 / PTCA 2026 row that has a Case JSON: id ("CAG:<row>"), ptype, name,
         cagNo, ptcaNo, ipd, opd, date and the Case JSON itself. The numbers and dates come
         from the Case JSON first, as the app keeps them, because the sheet turns a CAG number
         like 2309/2026 or 23092026 into a number.
  batch  every Batch scans row with readings: caseId, status, type, name, cagNo and the
         per-sheet readings ("Results").
"""
import json
import sys

import openpyxl


def text(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        return str(int(v))       # 23092026.0 -> "23092026"
    if hasattr(v, "strftime"):
        return v.strftime("%d/%m/%y")
    return str(v).strip()


def rows(ws):
    it = ws.iter_rows(values_only=True)
    head = [text(h) for h in next(it)]
    for r in it:
        yield {h: r[i] if i < len(r) else None for i, h in enumerate(head) if h}


def main(src, out):
    wb = openpyxl.load_workbook(src, read_only=True, data_only=True)
    cases = []
    for tab, ptype in (("CAG 2026", "CAG"), ("PTCA 2026", "PTCA")):
        for i, r in enumerate(rows(wb[tab])):
            cj = text(r.get("Case JSON"))
            if not cj:
                continue
            try:
                c = json.loads(cj)
            except ValueError:
                c = {}
            pick = lambda k, col: text(c.get(k)) or text(r.get(col))
            cases.append({
                "id": ptype + ":" + str(i), "ptype": ptype,
                "name": pick("name", "Name"), "cagNo": pick("cagNo", "CAG No"),
                "ptcaNo": pick("ptcaNo", "PTCA No") if ptype == "PTCA" else "",
                "ipd": text(c.get("ipdNo")) or text(c.get("ipdOpdNo")) or text(r.get("IPD/OPD No")),
                "opd": text(c.get("opdNo")),
                "date": pick("date", "Date"), "caseJson": cj,
            })
    batch = []
    for r in rows(wb["Batch scans"]):
        res = text(r.get("Results"))
        if not res:
            continue
        batch.append({"caseId": text(r.get("Case id")), "status": text(r.get("Status")),
                      "type": text(r.get("Type")), "name": text(r.get("Name")),
                      "cagNo": text(r.get("CAG No")), "results": res})
    json.dump({"cases": cases, "batch": batch}, open(out, "w"), ensure_ascii=False)
    print(f"{len(cases)} saved cases, {len(batch)} inbox scans with readings -> {out}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
