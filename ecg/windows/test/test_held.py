import os
import sys, os, json, shutil, tempfile, logging
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')); import ecg_upload
log = logging.getLogger('t'); logging.basicConfig(level=logging.WARNING, format='  log: %(message)s')
d = tempfile.mkdtemp(); out = os.path.join(d, 'outbox', '2026-12-12'); os.makedirs(out); ff = os.path.join(d, 'fails.json')
for stem, sha in (('good', 'a' * 40), ('bad', 'b' * 40)):
    json.dump({'sha1': sha, 'kind': 'pdf', 'waveform': {'leads': {}}, 'name': stem}, open(os.path.join(out, stem + '.pdf.json'), 'w'))
calls = []
def api(url, key, action, payload=None, timeout=60):
    calls.append((action, (payload or {}).get('stem')))
    if action == 'ecgKnown': return {'shas': []}
    if action == 'ecgUpload':
        if payload['stem'] == 'bad': raise RuntimeError('needs the edit key')
        return {'duplicate': False, 'status': 'waiting'}
    return {}
ecg_upload.api = api
URL = 'https://script.google.com/macros/s/X/exec'
P, F = 0, 0
def ok(c, m):
    global P, F
    if c: P += 1
    else: F += 1; print('  ✗', m)
def run(day, keep=True):
    calls.clear(); info = {}
    r = ecg_upload.upload_outbox(URL, 'k', os.path.join(d, 'outbox'), log, True, fail_file=ff, today=day, info=info)
    return r, info, [c[1] for c in calls if c[0] == 'ecgUpload']
r, info, up = run('2026-12-12'); ok(r == (1, 0, 1, 1) and up == ['bad', 'good'], 'first run: good sent, bad failed %s %s' % (r, up))
r, info, up = run('2026-12-12'); ok(up == ['bad'] and info['held'] == 0, 'second try the same day %s' % up)
r, info, up = run('2026-12-12'); ok(up == ['bad'] and info['held'] == 1 and info['held_list'][0]['ecg'] == 'bad', 'third failure: held until tomorrow %s' % info)
r, info, up = run('2026-12-12'); ok(up == [] and info['held'] == 1 and r[3] == 1, 'later that day: not tried, still listed %s %s' % (up, r))
ok(json.load(open(ff))['bad']['tries'] == 3 and 'edit key' in json.load(open(ff))['bad']['error'], 'the failure is recorded with its reason')
r, info, up = run('2026-12-13'); ok(up == ['bad'] and info['held'] == 0, 'next day: tried again %s' % up)
api_ok = ecg_upload.api
def api2(url, key, action, payload=None, timeout=60):
    if action == 'ecgUpload': return {'duplicate': False, 'status': 'waiting'}
    return api_ok(url, key, action, payload, timeout)
ecg_upload.api = api2
r, info, up = run('2026-12-13'); ok(r[0] == 1 and r[3] == 0 and json.load(open(ff)) == {}, 'it goes through: record cleared, outbox empty %s' % (r,))
print('held until tomorrow: %d passed, %d failed' % (P, F)); sys.exit(1 if F else 0)
