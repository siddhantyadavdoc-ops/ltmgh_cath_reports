# usage: python test_upload.py <folder of sample ECGs: *.pdf + *.pdf.json> <ST reference CSV>
#   Sample ECGs are patient data: keep them out of the repository.
import os, sys, json, shutil, subprocess, time, logging, urllib.request, csv
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import ecg_upload
HERE = os.path.dirname(os.path.abspath(__file__)); SRC, ST_REF = sys.argv[1], sys.argv[2]
WORK = __import__('tempfile').mkdtemp(prefix='ecgup_')
logging.basicConfig(level=logging.INFO, format='%(message)s'); log = logging.getLogger('t')
ok = fail = 0
def check(c, w):
    global ok, fail
    if c: ok += 1
    else: fail += 1; print('  X', w)

# 1. ST agrees with the offline analysis
ref = {r['file']: r for r in csv.DictReader(open(ST_REF))}
worst = 0; n = 0
for f in os.listdir(SRC):
    if f.endswith('.pdf.json'):
        d = json.load(open(SRC + '/' + f)); st = ecg_upload.st_levels(d); r = ref[f[:-9]]
        for l, v in st.items(): worst = max(worst, abs(v - float(r['ST_' + l]))); n += 1
check(n == 36 and worst < 0.02, 'python ST vs offline: n=%d worst=%.4f' % (n, worst))

def fresh():
    shutil.rmtree(WORK + '/outbox', ignore_errors=True); os.makedirs(WORK + '/outbox/2026-12-03')
    for f in os.listdir(SRC): shutil.copy(SRC + '/' + f, WORK + '/outbox/2026-12-03/' + f)
URL = 'http://127.0.0.1:8787/exec'
def files(): return sorted(os.listdir(WORK + '/outbox/2026-12-03')) if os.path.isdir(WORK + '/outbox/2026-12-03') else []

# 2. server not running yet -> quiet ConnectionError, files kept
fresh()
try: ecg_upload.upload_outbox(URL, 'edit', WORK + '/outbox', log, allow_http_local=True); check(False, 'should not reach')
except ConnectionError: check(len(files()) == 6, 'offline: nothing removed')

srv = subprocess.Popen(['node', os.path.join(HERE, 'server.js')], stdout=subprocess.PIPE)
srv.stdout.readline(); time.sleep(0.3)
try:
    # 3. wrong key -> error, files kept
    try: ecg_upload.upload_outbox(URL, 'wrong', WORK + '/outbox', log, allow_http_local=True); check(False, 'wrong key accepted')
    except ConnectionError: check(False, 'wrong key should be an error, not offline')
    except RuntimeError: check(len(files()) == 6, 'wrong key: refused, files kept')
    # 4. real upload
    r = ecg_upload.upload_outbox(URL, 'edit', WORK + '/outbox', log, allow_http_local=True)
    check(r == (3, 0, 0, 0), 'uploaded 3: %s' % (r,))
    check(len([f for f in files() if f.endswith('.pdf') or f.endswith('.pdf.json')]) == 0, 'confirmed ECGs removed from the outbox')
    summ = ecg_upload.api(URL, 'edit', 'ecgSummary'); check(summ['total'] == 3, 'registry holds 3: %s' % summ)
    lst = ecg_upload.api(URL, 'edit', 'ecgList', {'limit': 10})['rows']
    check(any(x['name'] == 'MADHURI' and x['status'] == 'matched' for x in lst), 'MADHURI matched: %s' % [(x['name'], x['status']) for x in lst])
    check(all(len(x['st'].split()) == 12 for x in lst), 'ST for 12 leads stored')
    # 5. same files again -> "already", then removed
    fresh(); r = ecg_upload.upload_outbox(URL, 'edit', WORK + '/outbox', log, allow_http_local=True)
    check(r == (0, 3, 0, 0) and ecg_upload.api(URL, 'edit', 'ecgSummary')['total'] == 3, 're-send: already there, no new rows: %s' % (r,))
    # 6. a PDF that does not match its decoded file is not sent or removed
    fresh(); p = WORK + '/outbox/2026-12-03/20261203-052410-480426.pdf'; open(p, 'ab').write(b'x')
    shutil.rmtree(WORK + '/x', ignore_errors=True)
    import hashlib; d = json.load(open(p + '.json')); d['sha1'] = 'f' * 40; json.dump(d, open(p + '.json', 'w'))
    r = ecg_upload.upload_outbox(URL, 'edit', WORK + '/outbox', log, allow_http_local=True)
    check(r[2] == 1 and os.path.exists(p), 'mismatching PDF: counted failed and kept: %s' % (r,))
    # 7. url rules
    check(ecg_upload.url_problem('https://evil.example/exec') != '' and ecg_upload.url_problem('https://script.google.com/macros/s/AK/exec') == '' and ecg_upload.url_problem('http://x') != '', 'only the Apps Script address is accepted')
    # 8. inside ecg_win: try_upload with an ini
    os.makedirs(WORK + '/state', exist_ok=True)
    ini = open(WORK + '/ecg.ini', 'w'); ini.write('﻿[paths]\nincoming=' + WORK + '/incoming\noutbox=' + WORK + '/outbox\narchive=' + WORK + '/archive\nstate=' + WORK + '/state\n[upload]\nurl=%s\nkey=edit\nminutes=1\n' % URL); ini.close()
    fresh()
    env = dict(os.environ, ECG_WIN_INI=WORK + '/ecg.ini', ECG_UPLOAD_ALLOW_LOCAL_HTTP='1')
    code = "import sys;sys.path.insert(0," + repr(os.path.join(HERE, '..')) + ");import ecg_win;ecg_win.try_upload();ecg_win.write_status();print(ecg_win.up_info)"
    out = subprocess.run([sys.executable, '-c', code], env=env, capture_output=True, text=True)
    check("'state': 'ok'" in out.stdout and "'left': 0" in out.stdout, 'ecg_win.try_upload works: %s %s' % (out.stdout.strip()[-200:], out.stderr[-300:]))
    st = json.load(open(WORK + '/outbox/ecg_status.json')); check(st['upload']['state'] == 'ok', 'status file carries the upload state: %s' % st['upload'])
finally:
    srv.terminate()
print('upload tests: %d passed, %d failed' % (ok, fail)); sys.exit(1 if fail else 0)
