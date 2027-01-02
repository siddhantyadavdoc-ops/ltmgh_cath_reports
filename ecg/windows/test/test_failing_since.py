import os, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
d = tempfile.mkdtemp(); ini = os.path.join(d, "x.ini")
open(ini, "w").write("[paths]\nincoming=%s/i\noutbox=%s/o\narchive=%s/a\nstate=%s/s\n[upload]\nurl=https://script.google.com/macros/s/X/exec\nkey=k\n" % (d, d, d, d))
os.environ["ECG_WIN_INI"] = ini
import ecg_win, ecg_upload
calls = iter([ConnectionError("getaddrinfo failed"), ConnectionError("getaddrinfo failed"), (1, 0, 0, 0)])
def fake(*a, **k):
    r = next(calls)
    if isinstance(r, Exception): raise r
    return r
ecg_upload.upload_outbox = fake
ecg_win.STARTED -= 3600          # long after start: a failure is a real one
ecg_win.try_upload(); s1 = dict(ecg_win.up_info)
ecg_win.try_upload(); s2 = dict(ecg_win.up_info)
ecg_win.try_upload(); s3 = dict(ecg_win.up_info)
assert s1["state"] == "offline" and s1["failing_since"] and "getaddrinfo" in s1["last_error"], s1
assert s2["failing_since"] == s1["failing_since"], (s1, s2)          # the first failure is kept
assert s3["state"] == "ok" and s3["failing_since"] == "" and s3["last_error"] == "", s3
print("receiver failure fields: 3 checks passed")
