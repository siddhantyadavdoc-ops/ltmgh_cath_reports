#!/usr/bin/env python3
"""Make a training set for a local model from the "Cath Scan Training Data" folder.

   python3 eval/training_export.py TRAIN_DIR OUT_DIR [--keys KEYS_DIR] [--test 0.15]

TRAIN_DIR   the Drive folder "Cath Scan Training Data" (CAG Inbox), downloaded or synced: one
            subfolder per saved scanned case, each with labels.json and the case's page PDFs.
--keys      eval/wordkeys.js's answer keys: where a case has a signed Word report, its values
            are the answer (ticks still from the ticked report, as Siddhant asked on 2 Jan 2027).
            Without it, the answer is the case as the typists saved it ("final").

OUT_DIR gets
  images/<case>_<slot>_p<page>.png   one picture per sheet, 1700 px on the long side
  train.jsonl / test.jsonl           one line per sheet:
      {"case", "type", "slot", "image", "answer", "source", "corrected", "read_by"}
      answer    = the JSON the scanner should have returned for that sheet: its own reading,
                  with every field the final report has under the same path set to the final
                  value (the sheet's prompt is in the app's "Batch prompts" tab for that slot)
      source    = "word" (signed report) or "typist"
      corrected = how many fields of that sheet were put right
  README.txt                          counts, and what was left out and why

The split is by case (never one case's sheets in both), fixed by the case id, so a later
export keeps old cases on the same side. Needs pypdfium2 (pip install pypdfium2).
Everything here holds patient names and pictures: keep OUT_DIR off GitHub and off the
internet; copy it to the training PC by pen drive.
"""
import argparse
import copy
import hashlib
import json
import os
import re
import sys


def leaves(o, pre=""):
    if isinstance(o, dict):
        for k, v in o.items():
            if k.startswith("_"):
                continue
            yield from leaves(v, pre + "." + k if pre else k)
    elif isinstance(o, list):
        for i, v in enumerate(o):
            yield from leaves(v, f"{pre}[{i}]")
    else:
        yield pre, o


def get(o, path):
    for part in re.findall(r"[^.\[\]]+|\[\d+\]", path):
        if part.startswith("["):
            i = int(part[1:-1])
            if not isinstance(o, list) or i >= len(o):
                return None, False
            o = o[i]
        else:
            if not isinstance(o, dict) or part not in o:
                return None, False
            o = o[part]
    return o, True


def put(o, path, v):
    parts = re.findall(r"[^.\[\]]+|\[\d+\]", path)
    for part in parts[:-1]:
        o = o[int(part[1:-1])] if part.startswith("[") else o[part]
    last = parts[-1]
    if last.startswith("["):
        o[int(last[1:-1])] = v
    else:
        o[last] = v


def norm(v):
    return re.sub(r"\s+", " ", str(v if v is not None else "")).strip().lower()


def answer_for(reading, final):
    """The sheet's reading with each field the final report has at the same path set to it."""
    out, fixed = copy.deepcopy(reading), 0
    for p, v in list(leaves(reading)):
        want, ok = get(final, p)
        if not ok or isinstance(want, (dict, list)):
            continue
        if isinstance(v, bool) or isinstance(want, bool):
            if bool(v) != bool(want):
                put(out, p, bool(want)); fixed += 1
        elif norm(v) != norm(want):
            put(out, p, want if want is not None else ""); fixed += 1
    return out, fixed


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("train_dir"); ap.add_argument("out_dir")
    ap.add_argument("--keys"); ap.add_argument("--test", type=float, default=0.15)
    ap.add_argument("--px", type=int, default=1700)
    a = ap.parse_args()
    import pypdfium2 as pdfium

    keys = {}
    if a.keys:
        for f in os.listdir(a.keys):
            if f.endswith(".json") and not f.startswith("_"):
                k = json.load(open(os.path.join(a.keys, f), encoding="utf8"))
                keys["b:" + k["caseId"]] = k["key"]
    os.makedirs(os.path.join(a.out_dir, "images"), exist_ok=True)
    outs = {s: open(os.path.join(a.out_dir, s + ".jsonl"), "w", encoding="utf8") for s in ("train", "test")}
    n = {"cases": 0, "sheets": 0, "word": 0, "typist": 0, "train": 0, "test": 0, "fixed": 0}
    left = []
    for root, _dirs, files in os.walk(a.train_dir):
        if "labels.json" not in files:
            continue
        L = json.load(open(os.path.join(root, "labels.json"), encoding="utf8"))
        cid = L.get("id") or os.path.basename(root)
        final = keys.get(cid)
        source = "word" if final is not None else "typist"
        if final is None:
            final = L.get("final")
        if not final:
            left.append(f"{cid}: no saved report"); continue
        readings = L.get("readings") or {}
        side = "test" if int(hashlib.sha1(cid.encode()).hexdigest(), 16) % 1000 < a.test * 1000 else "train"
        names = {p["fileIdx"]: p["name"] for p in L.get("pages") or []}
        docs = {}
        n["cases"] += 1; n[source] += 1
        safe = re.sub(r"[^A-Za-z0-9_-]+", "-", cid[2:] if cid.startswith("b:") else cid)
        for m in L.get("pageMap") or []:
            slot = m.get("slot")
            if not slot or not isinstance(readings.get(slot), dict):
                continue
            fn = names.get(m.get("fileIdx"))
            fp = fn and os.path.join(root, fn)
            if not fp or not os.path.exists(fp):
                left.append(f"{cid} {slot}: page file {fn} not in the folder"); continue
            try:
                if fp not in docs:
                    docs[fp] = pdfium.PdfDocument(fp) if fp.lower().endswith(".pdf") else None
                img_name = f"{safe}_{slot}_p{m.get('pdfPage', 1)}.png"
                img_path = os.path.join(a.out_dir, "images", img_name)
                if docs[fp] is None:   # a photo, not a PDF
                    from PIL import Image
                    im = Image.open(fp)
                else:
                    pg = docs[fp][int(m.get("pdfPage", 1)) - 1]
                    w, h = pg.get_size()
                    im = pg.render(scale=a.px / max(w, h)).to_pil()
                im.convert("L").save(img_path)
            except Exception as e:  # noqa: BLE001 - one bad page must not stop the export
                left.append(f"{cid} {slot}: page not readable ({e})"); continue
            ans, fixed = answer_for(readings[slot], final)
            outs[side].write(json.dumps({"case": cid, "type": L.get("type"), "slot": slot,
                                         "image": "images/" + img_name, "answer": ans,
                                         "source": source, "corrected": fixed,
                                         "read_by": (L.get("readBy") or {}).get(slot, "")},
                                        ensure_ascii=False) + "\n")
            n["sheets"] += 1; n[side] += 1; n["fixed"] += fixed
    for f in outs.values():
        f.close()
    txt = (f"{n['cases']} cases ({n['word']} answered from the signed Word report, {n['typist']} from the "
           f"typists' save), {n['sheets']} sheets: {n['train']} to train on, {n['test']} to test. "
           f"{n['fixed']} fields put right against what the scanner read.\n\nLeft out ({len(left)}):\n"
           + "\n".join(left) + "\n")
    open(os.path.join(a.out_dir, "README.txt"), "w", encoding="utf8").write(txt)
    print(txt.split("\n")[0])


if __name__ == "__main__":
    sys.exit(main())
