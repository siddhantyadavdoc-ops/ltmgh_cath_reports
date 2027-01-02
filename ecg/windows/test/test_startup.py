"""The PC has just started and is not on the network yet: no alert; retry within a minute; batches drain quickly."""
import os, sys, tempfile, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
d = tempfile.mkdtemp(); ini = os.path.join(d, "x.ini")
open(ini, "w").write("[paths]\nincoming=%s/i\noutbox=%s/o\narchive=%s/a\nstate=%s/s\n[upload]\nurl=https://script.google.com/macros/s/X/exec\nkey=k\n" % (d, d, d, d))
os.environ["ECG_WIN_INI"] = ini
import ecg_win, ecg_upload
n = 0
calls = iter([ConnectionError("getaddrinfo failed"), (0, 60, 0, 63), (0, 63, 0, 0), ConnectionError("getaddrinfo failed")])
def fake(*a, **k):
    r = next(calls)
    if isinstance(r, Exception): raise r
    return r
ecg_upload.upload_outbox = fake
def ok(c, m):
    global n
    assert c, m; n += 1
w = ecg_win.try_upload()
ok(ecg_win.up_info["state"] == "starting" and not ecg_win.up_info["failing_since"], "no alert just after start: %s" % ecg_win.up_info)
ok(w <= 60, "retries within a minute after start (%s s)" % w)
w = ecg_win.try_upload()
ok(ecg_win.up_info["state"] == "ok" and w <= 60, "network up: next batch soon (%s s)" % w)
st = json.load(open(os.path.join(d, "o", "ecg_status.json")))
ok(st["upload"]["state"] == "ok", "status file updated straight after a good run")
w = ecg_win.try_upload()
ok(w == ecg_win.UP_MIN * 60, "outbox empty: back to the normal interval (%s s)" % w)
ecg_win.STARTED -= 3600
w = ecg_win.try_upload()
ok(ecg_win.up_info["state"] == "offline" and ecg_win.up_info["failing_since"], "later, an unreachable registry is reported")
ok(w == ecg_win.RETRY_OFFLINE_S, "and retried every 2 minutes, not 15 (%s s)" % w)
print("receiver start-up: %d checks passed" % n)
