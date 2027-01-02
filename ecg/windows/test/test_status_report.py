"""13.96: the receiver reports its status to the registry; a failed report never touches the outbox or the upload state."""
import os, sys, tempfile, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
d = tempfile.mkdtemp(); ini = os.path.join(d, "x.ini")
open(ini, "w").write("[paths]\nincoming=%s/i\noutbox=%s/o\narchive=%s/a\nstate=%s/s\n[upload]\nurl=https://script.google.com/macros/s/X/exec\nkey=k\npc_name=ICU-PC\n" % (d, d, d, d))
os.environ["ECG_WIN_INI"] = ini
import ecg_win, ecg_upload
os.makedirs(os.path.join(d, "o", "2026-12-15"), exist_ok=True)
for n in ("a.pdf", "a.pdf.json"): open(os.path.join(d, "o", "2026-12-15", n), "w").write("{}")
sent = []; mode = {"fail": False}
def fake_api(url, key, action, payload=None, timeout=60):
    if mode["fail"]: raise ConnectionError("getaddrinfo failed")
    sent.append((action, payload)); return {"ok": True}
ecg_upload.api = fake_api
n = 0
def ok(c, m):
    global n
    assert c, m; n += 1
ecg_win.up_info["state"] = "starting"; ecg_win.report_status()
ok(not sent, "no report while the PC is starting / offline")
ecg_win.up_info["state"] = "ok"; ecg_win.report_status()
ok(sent and sent[0][0] == "ecgPcStatus" and sent[0][1]["pc"] == "ICU-PC", "report sent with the PC's name")
ok(sent[0][1]["status"]["upload"]["waiting_in_outbox"] == 1, "report carries what waits in the outbox")
mode["fail"] = True; before = dict(ecg_win.up_info)
ecg_win.report_status()
ok(ecg_win.up_info == before, "a failed report does not change the upload state")
ok(sorted(os.listdir(os.path.join(d, "o", "2026-12-15"))) == ["a.pdf", "a.pdf.json"], "a failed report leaves the outbox untouched")
print("status report: %d checks passed" % n)
