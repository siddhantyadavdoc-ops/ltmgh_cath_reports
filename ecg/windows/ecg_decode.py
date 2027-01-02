#!/usr/bin/env python3
"""
ecg_decode.py - decode EDAN SE-1200 Express ECG files without the internet.

  PDF report  -> 12-lead waveforms (500 Hz, microvolts) + printed values + machine reading
  DAT file    -> header only: study UID, ID, name, date, measurements per lead,
                 machine reading (the waveform blocks in DAT are not decoded yet)

Usage
  python ecg_decode.py FILE_OR_FOLDER [--out OUTFOLDER] [--csv]

  One JSON file per ECG is written to OUTFOLDER (default: ./decoded).
  --csv also writes one waveform CSV per ECG (12 columns, 2500 rows).

Waveform notes (from 714 PDFs checked on 10 Dec 2026)
  - Leads I, II, III, aVR, aVL, aVF cover seconds 0-5; V1-V6 cover seconds 5-10.
    The two halves are NOT simultaneous.
  - 500 samples/s, 2500 samples per lead, values in microvolts.
  - The trace is the printed one: 0.5-45 Hz display filter, about 2.5 uV resolution.
  - Checked: III = II - I to within 1 uV in 95% of ECGs.

Needs: python 3.9+, pdfplumber (pip install pdfplumber). numpy is optional.
"""
import json, os, re, struct, sys, hashlib, argparse
from collections import defaultdict

LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6']
FS = 500

# ---------------------------------------------------------------- PDF
def _num(s, pat):
    m = re.search(pat, s)
    return m.group(1) if m else ''

def decode_pdf(path):
    import pdfplumber
    with pdfplumber.open(path) as pdf:
        pg = pdf.pages[0]
        lines = pg.lines
        # calibration pulses: 3 pt foot (x 25-28) and top (x 28-34), one per row
        bases = sorted(l['top'] for l in lines if abs(l['x0'] - 25) < 0.6 and abs(l['x1'] - 28) < 0.6)
        tops = sorted(l['top'] for l in lines if abs(l['x0'] - 28) < 0.6 and abs(l['x1'] - 34) < 0.6)
        curves = [c for c in pg.curves if len(c['pts']) > 2000]
        def key(c):
            xs = [p[0] for p in c['pts']]; ys = [p[1] for p in c['pts']]
            return (min(xs) > 398, sum(ys) / len(ys))
        curves.sort(key=key)
        problems = []
        if len(curves) != 12 or len(bases) != 6 or len(tops) != 6:
            problems.append(f'layout: {len(curves)} traces, {len(bases)} calibration pulses')
        gain = (sum(bases) - sum(tops)) / 6 if len(bases) == 6 == len(tops) else None   # pt per mV
        waves = {}
        if not problems:
            for i, c in enumerate(curves):
                pts = c['pts'][1:]                       # first point repeats the second
                base = bases[i % 6]
                uv = [int(round((base - y) / gain * 1000.0)) for _, y in pts][:2500]
                if len(uv) != 2500:
                    problems.append(f'{LEADS[i]}: {len(uv)} samples')
                waves[LEADS[i]] = uv
        # header text
        words = [w for w in pg.extract_words(keep_blank_chars=True, x_tolerance=1.5)
                 if w['top'] < 120 and '‖' not in w['text']]
        rows = defaultdict(list)
        for w in words:
            rows[round(w['top'])].append(w)
        left, diag = [], []
        for top in sorted(rows):
            ws = sorted(rows[top], key=lambda w: w['x0'])
            lt = ' '.join(w['text'] for w in ws if w['x0'] < 170).strip()
            rt = ' '.join(w['text'] for w in ws if w['x0'] >= 170).strip()
            if lt: left.append(lt)
            if rt and top > 20 and rt not in ('Diagnosis Information:', 'Report Confirmed by:'):
                diag.append(rt)
        foot = ' '.join(w['text'] for w in pg.extract_words() if w['top'] > 530)
    L = ' | '.join(left)
    m = re.match(r'ID\s*:\s*(\S*)\s*(.*?)\s*(\d*)\s*Years', left[0]) if left else None
    dt = re.search(r'(\d\d)-(\d\d)-(\d{4})\s+(\d\d):(\d\d):(\d\d)\s*(AM|PM)?', foot)
    when = ''
    if dt:
        d, mo, y, h, mi, s, ap = dt.groups()
        h = int(h)
        if ap == 'PM' and h != 12: h += 12
        if ap == 'AM' and h == 12: h = 0
        when = f'{y}-{mo}-{d} {h:02d}:{mi}:{s}'
    return {
        'source': os.path.basename(path), 'kind': 'pdf', 'recorded': when,
        'machine_id': m.group(1) if m else '', 'name': (m.group(2).strip() if m else ''),
        'age': (m.group(3) if m else ''),
        'measurements': {
            'hr_bpm': _num(L, r'HR\s*:\s*(-?\d+)'), 'p_ms': _num(L, r'\bP\s*:\s*(-?\d+)'),
            'pr_ms': _num(L, r'PR\s*:\s*(-?\d+)'), 'qrs_ms': _num(L, r'QRS\s*:\s*(-?\d+)'),
            'qt_ms': _num(L, r'QT/QTc\s*:\s*(-?\d+)'), 'qtc_ms': _num(L, r'QT/QTc\s*:\s*-?\d+/(-?\d+)'),
            'p_axis': _num(L, r'P/QRS/T\s*:\s*(-?\d+)'), 'qrs_axis': _num(L, r'P/QRS/T\s*:\s*-?\d+/(-?\d+)'),
            't_axis': _num(L, r'P/QRS/T\s*:\s*-?\d+/-?\d+/(-?\d+)'),
            'rv5_mv': _num(L, r'RV5/SV1\s*:\s*([\d.]+)'), 'sv1_mv': _num(L, r'RV5/SV1\s*:\s*[\d.]+/([\d.]+)'),
        },
        'machine_reading': diag,
        'print_settings': foot,
        'waveform': {'fs': FS, 'units': 'uV', 'limb_leads_seconds': [0, 5], 'chest_leads_seconds': [5, 10],
                     'gain_pt_per_mV': round(gain, 2) if gain else None, 'leads': waves},
        'problems': problems,
    }

# ---------------------------------------------------------------- DAT (header only)
DAT_TAGS = {
    (0x0008, 0x0020): 'recorded_raw', (0x0010, 0x0020): 'machine_id', (0x0010, 0x0010): 'name',
    (0x0010, 0x1010): 'age', (0x003b, 0x2002): 'study_uid', (0x003b, 0x0066): 'device_no',
    (0x003b, 0x1050): 'hr_bpm', (0x003b, 0x1060): 'p_ms', (0x003b, 0x1061): 'pr_ms',
    (0x003b, 0x1062): 'qrs_ms', (0x003b, 0x1063): 'qt_ms', (0x003b, 0x1064): 'qtc_ms',
    (0x003b, 0x1080): 'p_axis', (0x003b, 0x1081): 'qrs_axis', (0x003b, 0x1082): 't_axis',
    (0x003b, 0x1070): 'rv5_uv', (0x003b, 0x1072): 'sv1_uv',
    (0x003b, 0x4804): 'machine_reading', (0x003b, 0x4806): 'severity',
}

def decode_dat(path):
    b = open(path, 'rb').read()
    i, el = 0, {}
    while i + 8 <= len(b):
        g, e, n = struct.unpack_from('<HHI', b, i)
        el[(g, e)] = b[i + 8:i + 8 + n]; i += 8 + n
    out = {'source': os.path.basename(path), 'kind': 'dat', 'problems': []}
    if i != len(b):
        out['problems'].append('file did not parse to its end')
    for k, name in DAT_TAGS.items():
        if k in el:
            out[name] = el[k].decode('latin-1').strip('\x00').strip()
    r = out.get('recorded_raw', '')
    if len(r) == 14:
        out['recorded'] = f'{r[0:4]}-{r[4:6]}-{r[6:8]} {r[8:10]}:{r[10:12]}:{r[12:14]}'
    if 'machine_reading' in out:
        out['machine_reading'] = [s for s in out['machine_reading'].replace('\r', '').split('\n') if s.strip()]
    # per-lead amplitude/interval tables: "a/b/c/..." in lead order I..V6
    per_lead = {}
    for (g, e), v in el.items():
        if g == 0x003b and (0x1000 <= e < 0x1100 or 0x3100 <= e < 0x3200 or 0x4400 <= e < 0x4420):
            s = v.decode('latin-1')
            if s.count('/') >= 11:
                parts = s.split('/')[:12]
                if any(p.strip() for p in parts):
                    per_lead[f'{g:04x},{e:04x}'] = parts
    out['per_lead_tags'] = per_lead
    out['waveform'] = None   # compressed blocks (003c,0001-000c rhythm; 0021-002c median) not decoded yet
    return out

# ---------------------------------------------------------------- main
def sha1(path):
    h = hashlib.sha1()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 16), b''):
            h.update(chunk)
    return h.hexdigest()

def decode_file(path):
    ext = os.path.splitext(path)[1].lower()
    d = decode_pdf(path) if ext == '.pdf' else decode_dat(path) if ext == '.dat' else None
    if d is not None:
        d['sha1'] = sha1(path)
    return d

def write_csv(d, path):
    W = d['waveform']['leads']
    with open(path, 'w') as f:
        f.write('t_limb_s,t_chest_s,' + ','.join(LEADS) + '\n')
        for k in range(2500):
            f.write(f'{k / FS:.3f},{5 + k / FS:.3f},' + ','.join(str(W[l][k]) for l in LEADS) + '\n')

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('path'); ap.add_argument('--out', default='decoded'); ap.add_argument('--csv', action='store_true')
    a = ap.parse_args()
    files = [a.path] if os.path.isfile(a.path) else sorted(
        os.path.join(r, f) for r, _, fs in os.walk(a.path) for f in fs if f.lower().endswith(('.pdf', '.dat')))
    os.makedirs(a.out, exist_ok=True)
    n = bad = 0
    for p in files:
        try:
            d = decode_file(p)
        except Exception as ex:
            print('FAILED', p, ex); bad += 1; continue
        stem = os.path.splitext(os.path.basename(p))[0]
        with open(os.path.join(a.out, f'{stem}.{d["kind"]}.json'), 'w') as f:
            json.dump(d, f)
        if a.csv and d['kind'] == 'pdf' and not d['problems']:
            write_csv(d, os.path.join(a.out, f'{stem}.csv'))
        n += 1
        if d['problems']: print('CHECK', p, d['problems'])
    print(f'{n} decoded, {bad} failed -> {a.out}')

if __name__ == '__main__':
    main()
