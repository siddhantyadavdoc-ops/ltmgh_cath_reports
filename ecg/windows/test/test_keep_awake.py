import os
import sys, types, time, threading, os, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
d = tempfile.mkdtemp()
ini = os.path.join(d, "x.ini"); open(ini, "w").write("[paths]\nincoming=%s/i\noutbox=%s/o\narchive=%s/a\nstate=%s/s\n[watch]\nstay_awake_seconds=2\n" % (d, d, d, d))
os.environ["ECG_WIN_INI"] = ini
calls = []
import ctypes
ctypes.windll = types.SimpleNamespace(kernel32=types.SimpleNamespace(SetThreadExecutionState=lambda f: calls.append(f)))
import ecg_win
real = time.sleep; ecg_win.time = types.SimpleNamespace(time=time.time, sleep=lambda s: real(min(s, 0.2)))
threading.Thread(target=ecg_win.keep_awake_loop, daemon=True).start()
time.sleep(0.5); assert calls == [], calls                       # quiet: nothing asked
ecg_win.ftp_info['activity'] = time.time(); time.sleep(0.6)
assert calls == [0x80000003], calls                             # system + display kept on
time.sleep(2.5)
assert calls == [0x80000003, 0x80000000], calls                 # released after the quiet period
print("keep-awake: 3 checks passed")
