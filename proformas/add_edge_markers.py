"""Edge markers (13.78): two more ArUco markers per page, so a page whose
top-left corner is hidden under a staple (or both top corners) can still be
straightened onto its template.

In a test on simulated phone photos of PTCA page 4 (30 photos each):
  corners only, top-left hidden     worst error 5.4 pt median, 9.9 pt in 1 of 20
  + top-edge + right-edge markers   0.5 / 0.5 pt  (both top corners hidden: 0.5 / 0.8 pt)
A tick box is 16-18 pt.

Each page gets, where its margin is blank (a 30 pt clear window, so the
marker keeps its quiet zone): one on the TOP edge (between the corner
markers), else one on the LEFT edge; and one on the RIGHT edge near half-way
down. The places are found on the page itself and written to markers.json
under "edge" (ids, top-left corner in pt from the page's top-left, size).

  python3 add_edge_markers.py CAG_Proforma_v2_8.pdf CAG_Proforma_v2_9.pdf 68
  python3 add_edge_markers.py PTCA_Proforma_v2_7.pdf PTCA_Proforma_v2_8.pdf 76

The source PDF must already carry its corner markers (add_markers.py); the
corner entries are copied to the new file's markers.json entry unchanged.
"""
import sys, json, io, os, subprocess, tempfile, glob
import numpy as np
from PIL import Image
from pypdf import PdfReader, PdfWriter
from reportlab.pdfgen import canvas
from add_markers import cells, SIZE, INSET

WIN = 30          # pt: marker 18 + 6 quiet each side
GRID = 72         # render at 72 dpi: 1 px = 1 pt

def page_images(pdf):
    d = tempfile.mkdtemp()
    subprocess.run(["pdftoppm", "-r", str(GRID), "-gray", pdf, os.path.join(d, "p")], check=True)
    return [np.array(Image.open(f)) < 200 for f in sorted(glob.glob(os.path.join(d, "p*.pgm")))]

def places(dark, w, h):
    H, W = dark.shape
    out = []
    # TOP edge: a clear 30 pt window in the top 33 pt, away from the corner markers
    band = dark[0:33].any(axis=0)
    xs = [x for x in range(120, W - 150) if not band[x:x + WIN].any()]
    if xs:
        out.append(("top", xs[len(xs) // 2] + 6, INSET))
    def side(x0, x1, name, xpos):
        col = dark[:, x0:x1].any(axis=1)
        for off in range(0, 300):
            for y0 in (H // 2 - 15 + off, H // 2 - 15 - off):
                if 40 < y0 < H - 70 and not col[y0:y0 + WIN].any():
                    return (name, xpos, y0 + 6)
        return None
    if not xs:
        l = side(0, 33, "left", INSET)
        if l: out.append(l)
    r = side(W - 33, W, "right", w - INSET - SIZE)
    if r: out.append(r)
    return out

def overlay(w, h, marks):
    buf = io.BytesIO(); c = canvas.Canvas(buf, pagesize=(w, h)); u = SIZE / 6
    c.setFillColorRGB(0, 0, 0)
    for mid, x, ytop in marks:
        g = cells(mid); x0, y0 = x, h - ytop - SIZE
        for r in range(6):
            for col in range(6):
                if g[r, col]: c.rect(x0 + col * u, y0 + (5 - r) * u, u, u, stroke=0, fill=1)
    c.save(); buf.seek(0); return PdfReader(buf).pages[0]

def main(src, dst, first_id):
    reader, wtr = PdfReader(src), PdfWriter()
    darks = page_images(src)
    jp = os.path.join(os.path.dirname(os.path.abspath(dst)), "markers.json")
    allm = json.load(open(jp)) if os.path.exists(jp) else {}
    old = allm.get(os.path.basename(src), {})
    info = json.loads(json.dumps(old))
    nid = first_id
    codes = sorted(info.keys(), key=int)
    for i, p in enumerate(reader.pages):
        w, h = float(p.mediabox.width), float(p.mediabox.height)
        pl = places(darks[i], w, h)
        if len(pl) < 2: raise SystemExit("page %d: no blank place for two edge markers" % (i + 1))
        marks = []
        for name, x, y in pl:
            if nid > 99: raise SystemExit("out of DICT_4X4_100 ids")
            marks.append((nid, x, y)); nid += 1
        p.merge_page(overlay(w, h, marks)); wtr.add_page(p)
        code = codes[i] if i < len(codes) else str(i)
        info.setdefault(code, {"page": i + 1, "w": w, "h": h, "size": SIZE})
        info[code]["edge"] = [{"id": m[0], "where": pl[k][0], "tl": [m[1], m[2]]} for k, m in enumerate(marks)]
    with open(dst, "wb") as f: wtr.write(f)
    allm[os.path.basename(dst)] = info
    json.dump(allm, open(jp, "w"), indent=1)
    print(dst, "edge ids", first_id, "-", nid - 1)

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]))
