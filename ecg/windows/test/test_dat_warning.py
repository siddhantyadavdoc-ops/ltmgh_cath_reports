"""DAT files cannot be uploaded: one warning per transmission, none for an ECG whose PDF came too."""
import os, sys, tempfile, time
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
d = tempfile.mkdtemp(); ini = os.path.join(d, "x.ini")
open(ini, "w").write("[paths]\nincoming=%s/i\noutbox=%s/o\narchive=%s/a\nstate=%s/s\n[upload]\nurl=https://script.google.com/macros/s/X/exec\nkey=k\n" % (d, d, d, d))
os.environ["ECG_WIN_INI"] = ini
import ecg_win, ecg_decode
ecg_decode.decode_file = lambda p: {"kind": os.path.splitext(p)[1][1:].lower(), "recorded": ""}
shown = []; ecg_win.show_message = shown.append
n = 0
def ok(c, m):
    global n
    assert c, m; n += 1
def send(name, data):
    p = os.path.join(d, "i", name); open(p, "w").write(data); return ecg_win.handle(p)
def quiet(): ecg_win.dat_info["last"] -= 120
wd = lambda: ecg_win.status_dict()["upload"]["waiting_dat"]

ok(ecg_win.warn_dat() == 0 and not shown, "nothing received: no warning")
send("20261228-100000-1.dat", "d1"); send("20261228-100100-2.dat", "d2")
ok(ecg_win.warn_dat() == 0 and not shown, "no warning while the machine may still be sending")
quiet()
ok(ecg_win.warn_dat() == 2 and len(shown) == 1 and shown[0].startswith("2 ECGs came"), "one warning for the whole transmission")
ok(ecg_win.warn_dat() == 0 and len(shown) == 1, "not repeated")
ok(wd() == 2 and ecg_win.status_dict()["upload"]["waiting_in_outbox"] == 0, "status counts the DATs separately")
ok(send("20261228-100000-1.dat", "d1") == "duplicate", "sent again: a duplicate")
quiet()
ok(ecg_win.warn_dat() == 1 and shown[-1].startswith("1 ECG came"), "a repeated DAT transmission warns again")
send("20261228-100000-1.pdf", "p1"); send("20261228-100100-2.pdf", "p2")
ok(wd() == 0, "the PDFs came: no DAT is stuck any more")
send("20261228-100000-1.dat", "d1"); quiet()
ok(ecg_win.warn_dat() == 0 and len(shown) == 2, "no warning for a DAT whose PDF is here")
send("20261228-110000-3.pdf", "p3"); quiet()
ok(ecg_win.warn_dat() == 0 and len(shown) == 2, "PDFs alone never warn")
print("DAT warning: %d checks passed" % n)
