"""CAG proforma v2.10: v2.9 with an F (femoral pulse) tick box in the left margin of page 1,
in the empty place between R and DP. Nothing else moves; the corner and edge markers are v2.9's.

    python3 proformas/add_f_box_pdf.py          (needs pypdf and reportlab)
"""
import io, json, os
from pypdf import PdfReader, PdfWriter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

HERE = os.path.dirname(os.path.abspath(__file__))
SRC, OUT = "CAG_Proforma_v2_9.pdf", "CAG_Proforma_v2_10.pdf"
FONTS = "/usr/share/fonts/truetype"
SIZE = 16                      # same as RG, R, DP, PT
BASE_R, BASE_DP = 212.60, 360.50   # baselines of R and DP, from the top of the page

pdfmetrics.registerFont(TTFont("Box", FONTS + "/dejavu/DejaVuSans.ttf"))
pdfmetrics.registerFont(TTFont("Serif", FONTS + "/liberation/LiberationSerif-Regular.ttf"))

r = PdfReader(os.path.join(HERE, SRC))
w, h = float(r.pages[0].mediabox.width), float(r.pages[0].mediabox.height)
y = h - (BASE_R + BASE_DP) / 2
buf = io.BytesIO()
c = canvas.Canvas(buf, pagesize=(w, h))
c.setFont("Box", SIZE); c.drawString(15.75, y, "\u2610")
c.setFont("Serif", SIZE); c.drawString(34.1, y, "F")
c.save(); buf.seek(0)

out = PdfWriter(clone_from=r)
out.pages[0].merge_page(PdfReader(buf).pages[0])
with open(os.path.join(HERE, OUT), "wb") as f:
    out.write(f)

p = os.path.join(HERE, "markers.json")
m = json.load(open(p)); m[OUT] = m[SRC]
with open(p, "w") as f: json.dump(m, f, indent=1)
print("wrote", OUT)
