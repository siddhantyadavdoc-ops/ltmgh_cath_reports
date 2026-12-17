"""13.98 - read the accuracy test set again with Gemini, for eval/score.js.

    python eval/reread.py CASES_DIR --prompts PROMPTS.csv --tag TAG
                          [--model gemini-3.8-flash] [--thinking medium]
                          [--override DIR] [--only p1,a1] [--price-in 0.5 --price-out 3] [--yes]

CASES_DIR    one folder per test case, as in "Cath Scan Training Data"
             (labels.json + the page files: file1_<name>.pdf ...). Only cases
             whose labels.json is "verified" are read (--all reads every one).
PROMPTS.csv  the "Batch prompts" tab of the registry, downloaded as CSV
             (File > Download > CSV): the exact prompts the night scanner sends.
--override   a folder of <slot>.txt files (p1.txt, a1.txt, d.txt, q1.txt, qu.txt ...)
             that replace those prompts - the way to try a prompt change before
             it goes into the app.
--only       read only these slots; the other sheets keep the readings they had
             (labels.json), so a change to one prompt costs one page per case.
--tag        names the result: readings-TAG.json in each case folder.

Each page goes to Gemini the way the night scanner sends it (Code.gs batchBody_):
the page cut out of the PDF on its own (its JPEG when the page is one JPEG,
else a one-page PDF), the slot's prompt, temperature 0, JSON answer, the
thinking level asked for. Pages are read one at a time, 3 s apart.

Cost: nothing is sent until --yes is given. Without it the script counts the
pages and estimates the tokens from what these cases used when they were first
read (labels.json readings._tokens); give --price-in / --price-out (US$ per
million tokens, from Google's price page) for a money estimate. Gemini's key is
read from the GEMINI_API_KEY environment variable and is never written anywhere.

Needs: Python 3.9+, `pip install pypdf requests`.
"""
import argparse, base64, csv, io, json, os, sys, time

ap = argparse.ArgumentParser()
ap.add_argument("cases")
ap.add_argument("--prompts", required=True)
ap.add_argument("--tag", required=True)
ap.add_argument("--model", default="gemini-3.8-flash")
ap.add_argument("--thinking", default="medium", help="minimal / low / medium / high, or auto (the model's own)")
ap.add_argument("--override")
ap.add_argument("--only", default="")
ap.add_argument("--all", action="store_true")
ap.add_argument("--price-in", type=float, default=0)
ap.add_argument("--price-out", type=float, default=0)
ap.add_argument("--yes", action="store_true")
a = ap.parse_args()

csv.field_size_limit(10 ** 7)
prompts = {}
with open(a.prompts, newline="", encoding="utf-8") as f:
    for row in csv.reader(f):
        if len(row) >= 2 and row[0] and row[0] != "Key":
            prompts[row[0]] = row[1]
if a.override:
    for fn in os.listdir(a.override):
        if fn.endswith(".txt"):
            prompts[fn[:-4]] = open(os.path.join(a.override, fn), encoding="utf-8").read()
            print("prompt " + fn[:-4] + " taken from " + os.path.join(a.override, fn))
only = [s for s in a.only.split(",") if s]

PDF_WRAP = ("The attached PDF has several pages. Read ONLY page {n} (counting from 1). Ignore every other page entirely — "
            "nothing from any other page may appear in your answer.\n\n")

# ---- the work list ----
jobs, tok = [], {"in": 0, "out": 0}
for c in sorted(os.listdir(a.cases)):
    lp = os.path.join(a.cases, c, "labels.json")
    if not os.path.exists(lp):
        continue
    L = json.load(open(lp, encoding="utf-8"))
    if not L.get("verified") and not a.all:
        continue
    pages = [m for m in (L.get("pageMap") or []) if m.get("slot") and m["slot"] in prompts and (not only or m["slot"] in only)]
    if not pages:
        continue
    t = (L.get("readings") or {}).get("_tokens") or {}
    nread = max(1, sum(1 for k in (L.get("readings") or {}) if not k.startswith("_")))
    for m in pages:
        tok["in"] += (t.get("in", 0) / nread) if t else 4000
        tok["out"] += ((t.get("answer", 0) + t.get("thinking", 0)) / nread) if t else 1500
    jobs.append((c, L, pages))

npages = sum(len(p) for _, _, p in jobs)
print("%d case(s), %d page(s) to read with %s (thinking %s)" % (len(jobs), npages, a.model, a.thinking))
print("estimated tokens: %d in, %d out (answer + thinking)" % (tok["in"], tok["out"]))
if a.price_in or a.price_out:
    print("estimated cost: US$ %.2f" % (tok["in"] / 1e6 * a.price_in + tok["out"] / 1e6 * a.price_out))
if not a.yes:
    print("Nothing sent. Run again with --yes to read them.")
    sys.exit(0)

import requests
from pypdf import PdfReader, PdfWriter

KEY = os.environ.get("GEMINI_API_KEY", "").strip()
if not KEY:
    sys.exit("set GEMINI_API_KEY first")


def page_bytes(path, n):
    """one page of a PDF as Code.gs batchPdfPages_ sends it: its JPEG when the page is one JPEG, else a one-page PDF"""
    r = PdfReader(path)
    p = r.pages[n - 1]
    try:
        imgs = list(p.images)
        if len(imgs) == 1 and imgs[0].name.lower().endswith((".jpg", ".jpeg")) and not p.get("/Rotate"):
            return imgs[0].data, "image/jpeg"
    except Exception:
        pass
    w = PdfWriter()
    w.add_page(p)
    b = io.BytesIO()
    w.write(b)
    return b.getvalue(), "application/pdf"


def parse_json(s):
    s = (s or "").strip()
    if s.startswith("```"):
        s = s.split("\n", 1)[1] if "\n" in s else s
        s = s.rsplit("```", 1)[0]
    try:
        return json.loads(s)
    except Exception:
        i, j = s.find("{"), s.rfind("}")
        if i >= 0 and j > i:
            try:
                return json.loads(s[i:j + 1])
            except Exception:
                pass
    return None


def ask(data, mime, prompt):
    gc = {"temperature": 0, "maxOutputTokens": 16384, "responseMimeType": "application/json"}
    if a.thinking != "auto":
        lv = a.thinking
        if "pro" in a.model.lower():
            lv = {"minimal": "low", "medium": "high"}.get(lv, lv)
        gc["thinkingConfig"] = {"thinkingLevel": lv}
    body = {"contents": [{"role": "user", "parts": [{"inline_data": {"mime_type": mime, "data": base64.b64encode(data).decode()}}, {"text": prompt}]}],
            "generationConfig": gc}
    url = "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent" % a.model
    for attempt in range(4):
        r = requests.post(url, params={"key": KEY}, json=body, timeout=180)
        if r.status_code in (429, 500, 503) and attempt < 3:
            time.sleep(20 * (attempt + 1))
            continue
        r.raise_for_status()
        j = r.json()
        u = j.get("usageMetadata") or {}
        cand = (j.get("candidates") or [{}])[0]
        txt = "".join(p.get("text", "") for p in (cand.get("content") or {}).get("parts", []) if not p.get("thought"))
        return parse_json(txt), u, cand.get("finishReason")
    raise RuntimeError("Gemini kept refusing (%s)" % r.status_code)


used = {"in": 0, "answer": 0, "thinking": 0}
for c, L, pages in jobs:
    out = {"tag": a.tag, "model": a.model, "thinking": a.thinking, "at": time.strftime("%Y-%m-%d %H:%M"),
           "readings": {k: v for k, v in (L.get("readings") or {}).items() if not k.startswith("_")} if only else {},
           "reread": [], "errors": []}
    files = L.get("pages") or []
    for m in pages:
        slot = m["slot"]
        try:
            fname = files[m.get("fileIdx", 0)]["name"]
            path = os.path.join(a.cases, c, fname)
            if fname.lower().endswith(".pdf"):
                data, mime = page_bytes(path, m.get("pdfPage") or 1)
            else:
                data, mime = open(path, "rb").read(), "image/png" if fname.lower().endswith(".png") else "image/jpeg"
            res, u, fin = ask(data, mime, prompts[slot])
            used["in"] += u.get("promptTokenCount", 0)
            used["answer"] += u.get("candidatesTokenCount", 0)
            used["thinking"] += u.get("thoughtsTokenCount", 0)
            if res is None:
                out["errors"].append("%s: no JSON (%s)" % (slot, fin))
            else:
                out["readings"][slot] = res
                out["reread"].append(slot)
            print("  %s %s %s" % (c, slot, "ok" if res is not None else "FAILED"))
        except Exception as e:
            out["errors"].append("%s: %s" % (slot, e))
            print("  %s %s ERROR %s" % (c, slot, e))
        time.sleep(3)
    json.dump(out, open(os.path.join(a.cases, c, "readings-%s.json" % a.tag), "w", encoding="utf-8"), indent=1)

print("tokens used: %d in, %d answer, %d thinking" % (used["in"], used["answer"], used["thinking"]))
if a.price_in or a.price_out:
    print("cost: US$ %.2f" % (used["in"] / 1e6 * a.price_in + (used["answer"] + used["thinking"]) / 1e6 * a.price_out))
print("Now: node eval/score.js %s --readings %s" % (a.cases, a.tag))
