"""PTCA proforma v3.0 (14.40): pages 3 and 4 lesion by lesion, and a loose page 3A.

Pages 1 and 2 are the v2.8 pages, unchanged. Page 3 has one column per lesion
in the order treated; page 4 ties bifurcation / thrombus / calcium to a lesion
number. Page 3A carries lesions 3-4 or 5-6 (tick the number over the column),
so one extra sheet, printed loose, serves any case with more than two lesions.

Corner markers: page codes 21 (page 3), 22 (page 4), 23 (page 3A) = ids 84-95.

  python3 make_ptca_v30.py            writes PTCA_Proforma_v3_0.pdf and PTCA_Proforma_v3_0_page3A.pdf
"""
import glob, io, json, os
from pypdf import PdfReader, PdfWriter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
import add_markers as am

HERE = os.path.dirname(os.path.abspath(__file__))
def ff(n): return [f for f in glob.glob('/usr/share/fonts/**/*.ttf',recursive=True) if f.endswith(n)][0]
for a,n in (('R','LiberationSerif-Regular.ttf'),('B','LiberationSerif-Bold.ttf'),('I','LiberationSerif-Italic.ttf')): pdfmetrics.registerFont(TTFont(a,ff(n)))
W,H=595.3,841.9; BX=11.5; L=17.2
INK=(.12,.25,.75)
class F:
  def __init__(s,out,fill): s.c=canvas.Canvas(out,pagesize=(W,H)); s.f=fill; s.used=set()
  def t(s,x,y,txt,sz=9.5,f='R',col=(0,0,0)):
    s.c.setFillColorRGB(*col); s.c.setFont(f,sz); s.c.drawString(x,H-y,txt); return x+pdfmetrics.stringWidth(txt,f,sz)
  def box(s,x,y,key,lab,sz=9.3):
    c=s.c; c.setLineWidth(.9); c.setStrokeColorRGB(0,0,0); c.rect(x,H-y-1.8,BX,BX)
    if key in s.f:
      s.used.add(key); c.setStrokeColorRGB(*INK); c.setLineWidth(1.7); c.line(x+2,H-y+4,x+5,H-y); c.line(x+5,H-y,x+14,H-y+13)
    return s.t(x+BX+3.5,y,lab,sz)
  def blank(s,x,y,w,key):
    c=s.c; c.setStrokeColorRGB(0,0,0); c.setLineWidth(.6); c.line(x,H-y-2,x+w,H-y-2)
    if key in s.f:
      s.used.add(key); v=s.f[key]; z=10.5
      while pdfmetrics.stringWidth(v,'I',z)>w: z-=.3
      s.t(x+2,y,v,z,'I',INK)
  def lb(s,x,y,lab,x1,key,sz=9.3):  # label then blank up to x1
    e=s.t(x,y,lab,sz)+4; s.blank(e,y,x1-e,key)
  def rect(s,x,y,w,h,shade=False):
    s.c.setLineWidth(.7); s.c.setStrokeColorRGB(0,0,0)
    if shade: s.c.setFillColorRGB(.93,.93,.93)
    s.c.rect(x,H-y-h,w,h,fill=1 if shade else 0)
  def head(s):
    s.t(34,44,'Name :',10.5); s.blank(66,44,150,'name'); s.t(262,44,'PTCA / Cath No. :',10.5); s.blank(343,44,120,'no')
  def foot(s,n):
    s.t(262,815,'PTCA — Page %s of 4'%n,9.5); s.t(520,815,'v3.0',7.5,'I',(.45,.45,.45))
X0,LW,CW=32,78,217
def page3(s,extra=False):
  s.head(); y=64
  if extra: y=lead3a(s)
  else: y=lead3(s,y)
  grid3(s,y,extra); s.foot('3A' if extra else '3'); s.c.showPage()
def lead3a(s):
  s.t(34,72,'More lesions',12,'B'); s.t(112,72,'Use this page only when more than 2 lesions were treated. Tick the lesion number over each column.',9,'I')
  s.t(34,88,'5th or 6th lesion: use a second copy of this page.',9,'I'); return 98
def lead3(s,y):
  e=s.t(34,y,'CAG findings',10,'B'); s.t(e+5,y,'(fill in from the registry; write only what differs)',8,'I'); s.blank(262,y,278,'cagdiff'); y+=20
  e=s.t(34,y,'Procedure :',10.5,'B'); x=e+10
  for k in('Right','Left','Femoral','Radial'): x=s.box(x,y,'acc:'+k,k,10)+9
  e=s.t(x,y,'Sheath',10); s.blank(e+3,y,24,'sheath'); s.t(e+29,y,'F',10); y+=19
  for lab,x,x1,k in(('AK',34,105,'ak'),('Fluoro time',112,220,'ft'),('Heparin',228,310,'hep'),('ACT',326,396,'act')): s.lb(x,y,lab,x1,k,10)
  s.t(313,y,'U',10); s.t(399,y,'sec',10); y+=19
  s.lb(34,y,'Performed by :  Dr',215,'dr1',10); s.lb(222,y,'Dr',345,'dr2',10); s.lb(353,y,'Technician',540,'tech',10); y+=20
  e=s.t(34,y,'Utilization sheet attached ?',10,'B'); e=s.box(e+8,y,'util:yes','Yes',10); e=s.box(e+10,y,'util:no','No',10)
  s.t(e+10,y,'If No, write the sizes and brands on the lines marked *',9,'I'); y+=18
  e=s.t(34,y,'Steps, lesion by lesion, in the order they were treated',10.5,'B'); s.t(e+6,y,'More than 2 lesions: add Page 3A.',8.5,'I'); return y+6
def grid3(s,y,extra):
  # header
  h=22 if extra else 17; s.rect(X0,y,LW,h,True)
  for i in(0,1):
    s.rect(X0+LW+i*CW,y,CW,h,not extra)
    if extra:
      e=s.t(X0+LW+i*CW+6,y+15,'Lesion number',10.5,'B')+10
      for k in(('3','5'),('4','6'))[i]: e=s.box(e,y+15,'no:'+k,k,11)+14
    else: s.t(X0+LW+i*CW+50,y+12.5,('1st lesion treated','2nd lesion treated')[i],10.5,'B')
  y+=h
  nw=6 if extra else 2
  def row(lab,sub,n,fn,y):
    hh=n*L+4; s.rect(X0,y,LW,hh,True); yy=y+13
    for ln in lab: s.t(X0+4,yy,ln,10,'B'); yy+=11.5
    for ln in sub: s.t(X0+4,yy,ln,8,'I'); yy+=9.5
    for i in(0,1):
      xx=X0+LW+i*CW; s.rect(xx,y,CW,hh); fn(xx+5,y+13.2,'%d:'%(i+1),xx+CW-5)
    return y+hh
  def line(x,y,p,items,xs=None,sz=9.3,gap=7):
    for j,(k,lab) in enumerate(items):
      if xs: x0=x+xs[j]
      else: x0=x
      e=s.box(x0,y,p+k,lab,sz)
      if not xs: x=e+gap
  def vessel(x,y,p,x1):
    for r in(('LM','LAD','LCx','RCA'),('D1','D2','OM1','OM2'),('Ramus','PDA','PLV')):
      line(x,y,p,[(k,k) for k in r],[0,53,106,159]); y+=L
  def seg(x,y,p,x1):
    line(x,y,p,[(k,k) for k in('Ostial','Proximal','Mid','Distal')],[0,53,111,159]); y+=L
    e=s.t(x,y,'Across into',9.3); line(e+6,y,p+'over',[(k,k) for k in('LAD','LCx','Diag','OM')],gap=5)
  def cross(x,y,p,x1):
    s.lb(x,y,'* Guide',x+96,p+'guide'); s.lb(x+101,y,'* Wire',x1,p+'wire'); y+=L
    line(x,y,p,[(k,k) for k in('Simple','Parallel','Reverse loop')],[0,58,120]); y+=L
    line(x,y,p,[(k,k) for k in('IVUS guided','Balloon blocking')],[0,89]); y+=L
    e=s.t(x,y,'Support',9.3,'B'); line(e+6,y,p+'s',[(k,k) for k in('Balloon','Microcatheter')],gap=10); y+=L
    line(x,y,p+'s',[('Grenadoplasty','Grenadoplasty'),('Carlino','Carlino'),('HDR','HDR'),('STAR','STAR')],[0,77,128,169],8.8)
  def pre(x,y,p,x1):
    line(x,y,p,[('direct','Not done (direct stenting)')]); y+=L
    line(x,y,p,[('pre1','Predilated'),('seq','Sequential balloons')],[0,89]); y+=L
    s.lb(x,y,'* Balloon(s)',x1,p+'prb')
  def dev(x,y,p,x1):
    line(x,y,p,[('stent','Stent'),('deb','DEB'),('poba','POBA only')],[0,58,111]); y+=L
    s.lb(x,y,'* Stent 1 / DEB',x1,p+'st1'); y+=L
    s.lb(x,y,'* Stent 2',x1,p+'st2'); y+=L
    e=s.t(x,y,'Overlap',9.3); line(e+6,y,p,[('df','Distal first'),('pf','Prox first')],gap=9)
  def pos(x,y,p,x1):
    line(x,y,p,[('fw','Floating wire'),('sz','Szabo')],[0,89]); y+=L
    e=s.t(x,y,'Why',9.3,'B'); line(e+5,y,p,[('mv','Stent moving with heartbeat / breathing')],sz=9); y+=L
    line(x+22,y,p,[('os','Ostial lesion')]); s.lb(x+104,y,'Other',x1,p+'why')
  def sup(x,y,p,x1):
    cs=[x+104,x+143,x+182]
    for cx,k in zip(cs,('Pre','Stent','Post')): s.t(cx-3,y,k,9,'B')
    for k in('Buddy wire','Deep engagement','Balloon anchor','Guide extension'):
      y+=L; s.t(x,y,k,9.3)
      for cx,c in zip(cs,('a','b','c')): s.box(cx,y,p+k+c,'')
  def post(x,y,p,x1):
    line(x,y,p,[('nopo','Not done'),('posim','Simple'),('podif','Differential'),('pot','POT')],[0,56,102,164],8.9); y+=L
    s.lb(x,y,'* Balloon(s)',x1,p+'pob')
  def res(x,y,p,x1):
    s.lb(x,y,'Residual stenosis',x+110,p+'rs'); s.t(x+112,y,'%',9.3); s.lb(x+130,y,'TIMI',x1,p+'timi')
  def words(x,y,p,x1):
    for i in range(1,nw+1): s.blank(x,y,x1-x,p+'w%d'%i); y+=L
  y=row(['Vessel'],[],3,vessel,y); y=row(['Segment'],['tick every','segment treated'],2,seg,y)
  y=row(['Crossing','the lesion'],[],5,cross,y); y=row(['Predilation'],[],3,pre,y)
  y=row(['Treatment'],['size and brand, e.g.','3.0x33 Ultimaster'],4,dev,y); y=row(['Stent','positioning'],['only if difficult'],3,pos,y)
  y=row(['Support'],['tick the step it','was used for:','before, with or','after the stent'],5,sup,y); y=row(['Postdilation'],[],2,post,y)
  y=row(['Result'],[],1,res,y); y=row(['In words'],['prints as written'],nw,words,y)
  assert y<800,y
def page4(s):
  s.head(); y=76; TW=LW+2*CW
  def title(t,k,y):
    e=s.t(34,y,t,10.5,'B'); e=s.t(e+14,y,'for lesion',9.5)
    for i in'123456': e=s.box(e+7,y,k+i,i,10)
    return y+6
  def r(lab,y,fn,n=1):
    h=n*19+5; s.rect(X0,y,LW,h,True); s.rect(X0+LW,y,2*CW,h); s.t(X0+4,y+15,lab,10,'B'); fn(X0+LW+6,y+15.5); return y+h
  def bx(x,y,p,ks,gap=11):
    for k in ks: x=s.box(x,y,p+k,k,9.8)+gap
    return x
  y=title('Bifurcation','bif',y)
  def tech(x,y): bx(x,y,'bt:',['Provisional','Provisional switched to true bif']); bx(x,y+19,'bt:',['DK crush','Mini crush','Culotte','T stenting','TAP','Direct crush','JSBT'],6)
  y=r('Technique',y,tech,2)
  vs=['LM','LAD','LCx','Diagonal','OM','PDA','PLV']
  for lab,k in(('Main branch','mb'),('Side branch','sb')): y=r(lab,y,lambda x,yy:bx(x,yy,k+':',vs,14))
  def rc(x,y): s.lb(x,y,'Recross wire 1',x+150,'rc1',9.8); s.lb(x+158,y,'2',x+255,'rc2',9.8); e=s.t(x+270,y,'POT',9.8); bx(e+8,y,'pot:',['1','2'])
  y=r('Recross / POT',y,rc); y+=24
  y=title('Thrombus management','thr',y)
  def asp(x,y): e=bx(x,y,'as:',['Thrombus catheter','Guide extension','Guide catheter']); s.lb(e+4,y,'Runs',x+422,'aruns',9.8)
  y=r('Aspiration via',y,asp); y=r('Balloon / laser',y,lambda x,yy:bx(x,yy,'bl:',['Dottering','Inflation','ELCA']))
  def rs(x,y): s.lb(x,y,'TIMI',x+60,'ttimi',9.8); e=s.t(x+66,y,'flow achieved   or',9.8); bx(e+10,y,'t:',['Failed to restore flow'])
  y=r('Result',y,rs); y+=24
  y=title('Calcium management','cal',y)
  def cb(x,y): s.box(x,y,'cb',''); s.lb(x+18,y,'Size & brand',x+240,'cbn',9.8); s.box(x+260,y,'cbd','Dissection',9.8)
  def ro(x,y): s.box(x,y,'ro',''); s.lb(x+18,y,'Burr',x+80,'b',9.8); s.t(x+83,y,'mm',9.8); s.lb(x+112,y,'RPM',x+200,'rpm',9.8); s.lb(x+212,y,'Runs',x+270,'rr',9.8); s.box(x+285,y,'rp','Polishing run',9.8)
  def el(x,y): e=s.box(x,y,'el','ELCA',9.8); s.box(e+10,y,'elc','With contrast',9.8); [s.lb(a,y,l,b,'q'+l,9.8) for l,a,b in(('Runs',x+145,x+200),('Fluence',x+207,x+280),('Hz',x+287,x+340),('ns',x+347,x+400))]
  def iv(x,y): s.box(x,y,'iv',''); s.lb(x+18,y,'Balloon size & brand',x+270,'ivn',9.8); s.lb(x+285,y,'Pulses',x+370,'ivp',9.8)
  def op(x,y): s.box(x,y,'op',''); s.lb(x+18,y,'Size',x+110,'opn',9.8); s.lb(x+118,y,'atm',x+180,'opa',9.8); e=s.t(x+190,y,'for',9.8); bx(e+6,y,'op:',['Predilation','Postdilation'])
  for a,fn in(('Cutting balloon',cb),('Rotablation',ro),('Laser',el),('IVL',iv),('OPN balloon',op)): y=r(a,y,fn)
  y+=26; e=s.t(34,y,'Anything that has no box',10.5,'B'); s.t(e+6,y,'What was done, in which vessel, and why. Prints in the report as written.',9,'I'); y+=22
  for i in range(4): s.blank(34,y,506,'any%d'%i); y+=22
  y+=4; s.lb(34,y,'Complications :',540,'comp',10.5); y+=23; s.blank(34,y,506,'comp2'); y+=23
  s.lb(34,y,'Other hardware :',540,'oh',10.5); y+=23; s.lb(34,y,'Recommendations (in addition to standard) :',540,'rec',10.5)
  assert y<800,y; s.foot('4'); s.c.showPage()

def build(dst, codes, pages, head=None):
    buf=io.BytesIO(); f=F(buf,{})
    for p in pages: p(f)
    f.c.save(); buf.seek(0)
    jp=os.path.join(HERE,'markers.json'); allm=json.load(open(jp)); w=PdfWriter(); info={}; n=0
    if head:                                   # pages 1-2 as they are, markers and all
        src=PdfReader(os.path.join(HERE,head)); old=allm[head]
        for c in ('5','6'): w.add_page(src.pages[n]); info[c]=old[c]; n+=1
    for p,code in zip(PdfReader(buf).pages,codes):
        p.merge_page(am.overlay(W,H,code)); w.add_page(p); n+=1
        info[str(code)]={'page':n,'w':W,'h':H,'size':am.SIZE,'ids':[code*4+k for k in range(4)],
                         'tl':[[x,H-y-am.SIZE] for x,y in am.corners(W,H)]}
    with open(os.path.join(HERE,dst),'wb') as fh: w.write(fh)
    allm[dst]=info; json.dump(allm,open(jp,'w'),indent=1)

if __name__=='__main__':
    build('PTCA_Proforma_v3_0.pdf',(21,22),(page3,page4),'PTCA_Proforma_v2_8.pdf')
    build('PTCA_Proforma_v3_0_page3A.pdf',(23,),(lambda f:page3(f,True),))
