#!/usr/bin/env python3
"""
ecg_upload.py - sends the outbox to the CAG/PTCA scanner's registry (ECG.gs, ?app=ecg), by itself.

Used by ecg_win.py every upload_minutes. Standard library only. For every <stem>.pdf.json in the
outbox (with its <stem>.pdf) that the registry does not have yet, it sends one request holding the
PDF, the decoded values and the ST levels. When the registry confirms an ECG (stored now, or already
there) and delete_after_upload is on, that ECG's files leave the outbox. Nothing is removed unless
the registry said so. If the registry cannot be reached (the cable is on the ECG machine), it stops
quietly and the files wait.
"""
import base64, hashlib, json, os, urllib.request, urllib.error
from urllib.parse import urlparse

LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6']

def _median(a):
    s = sorted(a); n = len(s)
    return s[(n - 1) // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2

def st_levels(d):
    """ST level (mV) per lead - the same method as the page and the offline analysis."""
    w = (d.get('waveform') or {})
    W, fs = w.get('leads'), w.get('fs') or 500
    out = {}
    if not W or not all(l in W and len(W[l]) > 1000 for l in LEADS):
        return out
    try:
        qrs = min(160.0, max(70.0, float((d.get('measurements') or {}).get('qrs_ms') or 90)))
    except ValueError:
        qrs = 90.0
    ms = lambda x: int(round(x * fs / 1000.0))
    for group in (LEADS[:6], LEADS[6:]):
        n = len(W[group[0]])
        e = [0.0] * n
        for l in group:
            x = W[l]
            for i in range(1, n):
                e[i] += abs(x[i] - x[i - 1])
        cs = [0.0] * (n + 1)
        for i in range(n):
            cs[i + 1] = cs[i] + e[i]
        w80 = ms(80); sm = [0.0] * n
        for i in range(n):
            a = max(0, i - (w80 >> 1)); b = min(n, a + w80)
            sm[i] = (cs[b] - cs[a]) / (b - a)
        thr = 0.4 * sorted(sm)[int(0.99 * (n - 1))]
        gap = ms(300); peaks = []
        for i in range(1, n - 1):
            if sm[i] < thr or sm[i] < sm[i - 1] or sm[i] < sm[i + 1]:
                continue
            if peaks and i - peaks[-1] < gap:
                if sm[i] > sm[peaks[-1]]:
                    peaks[-1] = i
            else:
                peaks.append(i)
        for l in group:
            x = W[l]; v = []
            for p in peaks:
                j0 = p + ms(qrs / 2) + ms(52); j1 = p + ms(qrs / 2) + ms(68)
                b0 = p - ms(qrs / 2) - ms(45); b1 = p - ms(qrs / 2) - ms(25)
                if b0 < 0 or j1 >= n or b1 <= b0 or j1 <= j0:
                    continue
                v.append((sum(x[j0:j1]) / (j1 - j0) - sum(x[b0:b1]) / (b1 - b0)) / 1000.0)
            if len(v) >= 3:
                out[l] = _median(v)
    return out

def url_problem(url, allow_http_local=False):
    u = urlparse(url or '')
    if u.scheme == 'https' and u.hostname in ('script.google.com', 'script.googleusercontent.com'):
        return ''
    if allow_http_local and u.scheme == 'http' and u.hostname in ('127.0.0.1', 'localhost'):
        return ''
    return 'the web-app URL must be the Apps Script address (https://script.google.com/macros/s/.../exec)'

def api(url, key, action, payload=None, timeout=60):
    body = json.dumps(dict({'action': action, 'key': key}, **(payload or {}))).encode('utf-8')
    sep = '&' if '?' in url else '?'
    req = urllib.request.Request(url + sep + 'app=ecg', data=body, method='POST', headers={'Content-Type': 'text/plain;charset=utf-8'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        j = json.loads(r.read().decode('utf-8'))
    if not j.get('ok'):
        raise RuntimeError(j.get('error') or 'refused')
    return j

TRIES_PER_DAY = 3

def _load_fails(path):
    try:
        with open(path, encoding='utf-8') as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}

def _save_fails(path, fails):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fh:
        json.dump(fails, fh)
    os.replace(tmp, path)

def upload_outbox(url, key, outbox, log, delete_after=True, max_per_run=60, allow_http_local=False,
                  fail_file=None, today=None, info=None):
    """Returns (sent, already, failed, left). Raises ConnectionError when the registry cannot be reached.

    fail_file: where failed uploads are counted. An ECG that fails TRIES_PER_DAY times in one day is held
    until the next day, then tried again (TRIES_PER_DAY more times), every day, until it goes or is removed.
    A lost connection is not counted: the whole run waits for the next one. info, if given, gets 'held'
    (the ECGs held until tomorrow) and 'held_list'."""
    bad = url_problem(url, allow_http_local)
    if bad:
        raise ValueError(bad)
    items = []
    for root, _, files in os.walk(outbox):
        for f in sorted(files):
            if f.endswith('.pdf.json') and not f.startswith('.'):
                items.append(os.path.join(root, f))
    if info is not None:
        info['held'], info['held_list'] = 0, []
    if not items:
        if fail_file and _load_fails(fail_file):
            _save_fails(fail_file, {})
        return 0, 0, 0, 0
    day = today or __import__('datetime').date.today().isoformat()
    fails = _load_fails(fail_file) if fail_file else {}
    present = set(os.path.basename(jp)[:-len('.pdf.json')] for jp in items)
    fails = {k: v for k, v in fails.items() if k in present}        # forget ECGs no longer waiting
    held = [jp for jp in items if (fails.get(os.path.basename(jp)[:-len('.pdf.json')]) or {}).get('day') == day
            and fails[os.path.basename(jp)[:-len('.pdf.json')]].get('tries', 0) >= TRIES_PER_DAY]
    if held:
        items = [jp for jp in items if jp not in held]
        if info is not None:
            info['held'] = len(held)
            info['held_list'] = [{'ecg': os.path.basename(jp)[:-len('.pdf.json')], **fails[os.path.basename(jp)[:-len('.pdf.json')]]} for jp in held][:50]
    def note_fail(jp, why):
        if not fail_file:
            return
        stem = os.path.basename(jp)[:-len('.pdf.json')]
        f = fails.get(stem) or {}
        if f.get('day') != day:
            f = {'day': day, 'tries': 0, 'first': f.get('first') or day}
        f['tries'] = f.get('tries', 0) + 1; f['error'] = str(why)[:200]
        fails[stem] = f
        if f['tries'] >= TRIES_PER_DAY:
            log.warning('upload of %s failed %d times today; held until tomorrow (%s)', stem, f['tries'], f['error'])
            if info is not None:
                info['held'] = info.get('held', 0) + 1
                info.setdefault('held_list', []).append({'ecg': stem, **f})
    if not items:
        if fail_file: _save_fails(fail_file, fails)
        return 0, 0, 0, len(present)
    try:
        known = set(api(url, key, 'ecgKnown', timeout=25)['shas'])
    except (urllib.error.URLError, OSError, TimeoutError) as e:
        raise ConnectionError(str(e))
    sent = already = failed = 0
    for jp in items:
        if sent + already >= max_per_run:
            break
        try:
            with open(jp, encoding='utf-8') as fh:
                d = json.load(fh)
            sha = d.get('sha1', '')
            pdf = jp[:-len('.json')]
            if sha not in known:
                if d.get('kind') != 'pdf' or not d.get('waveform'):
                    log.warning('upload skipped (no waveform): %s', os.path.basename(jp)); failed += 1; note_fail(jp, 'no waveform'); continue
                b64 = ''
                if os.path.exists(pdf):
                    raw = open(pdf, 'rb').read()
                    if hashlib.sha1(raw).hexdigest() != sha:
                        log.error('upload skipped, the PDF does not match its decoded file: %s', os.path.basename(jp)); failed += 1; note_fail(jp, 'the PDF does not match its decoded file'); continue
                    b64 = base64.b64encode(raw).decode('ascii')
                stem = os.path.basename(jp)[:-len('.pdf.json')]
                r = api(url, key, 'ecgUpload', {'sha1': sha, 'stem': stem, 'decoded': d, 'pdfB64': b64, 'st': st_levels(d)}, timeout=120)
                if r.get('duplicate'): already += 1
                else:
                    sent += 1; log.info('uploaded %s (%s)', stem, r.get('status'))
                known.add(sha)
                fails.pop(os.path.basename(jp)[:-len('.pdf.json')], None)
            else:
                fails.pop(os.path.basename(jp)[:-len('.pdf.json')], None)
                already += 1
            if delete_after:
                for p in (jp, pdf, jp[:-len('.pdf.json')] + '.dat', jp[:-len('.pdf.json')] + '.dat.json'):
                    try:
                        if os.path.exists(p): os.remove(p)
                    except OSError as e:
                        log.warning('could not remove %s: %s', p, e)
        except (urllib.error.URLError, OSError, TimeoutError) as e:
            if fail_file: _save_fails(fail_file, fails)
            raise ConnectionError(str(e))
        except Exception as e:
            failed += 1; log.error('upload failed %s: %s', os.path.basename(jp), e); note_fail(jp, e)
    if sent:
        try: api(url, key, 'ecgRematch', timeout=90)
        except Exception as e: log.warning('rematch not run: %s', e)
    if fail_file: _save_fails(fail_file, fails)
    left = sum(1 for r, _, fs in os.walk(outbox) for f in fs if f.endswith('.pdf.json'))
    return sent, already, failed, left
