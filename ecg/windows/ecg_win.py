#!/usr/bin/env python3
"""
ecg_win.py - FTP receiver + decoder for the EDAN SE-1200 Express, for the ICU Windows PC.

One program, two jobs:
  1. FTP server. The ECG machine sends its ECGs (PDF reports) here by FTP. Only addresses in
     allowed_nets (default 192.168.1.0/24, the cable to the machine) may connect; everyone else
     is dropped at once, so the hospital network can never reach it.
  2. Watcher. Every poll_seconds it looks in the incoming folder. A file that has not changed for
     stable_seconds is: skipped if the same bytes were seen before (SHA-1), decoded with
     ecg_decode.py (PDF -> waveforms + values + machine reading; DAT -> header), written to the
     outbox by date together with the original, and archived locally.
  3. If drive_folder is set (Google Drive for desktop), the outbox is moved there whenever that
     folder exists, i.e. when the PC is back on the hospital network with Drive running.
     A DAT holds no readable waveform, so it is never uploaded: when DAT files arrive without a PDF of
     the same ECG, a message appears on this PC's screen, and the log and the status say how many.
  4. If [upload] url and key are set (python ecg_win.py --set-upload), every upload_minutes the outbox
     is sent straight to the scanner's registry (ecg_upload.py). That replaces step 3.

Settings: ecg_win.ini beside this file, or the file named in the ECG_WIN_INI environment variable.
Run:  python ecg_win.py        (setup_windows.ps1 starts it at every log-on)
"""
import configparser, ipaddress, json, logging, logging.handlers, os, shutil, sys, threading, time, traceback
from datetime import datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ecg_decode, ecg_upload

CONF = configparser.ConfigParser(interpolation=None)
CONF.read(os.environ.get('ECG_WIN_INI', os.path.join(HERE, 'ecg_win.ini')), encoding='utf-8-sig')
def cfg(sec, key, default=''):
    return CONF.get(sec, key, fallback=default).strip()

INCOMING = cfg('paths', 'incoming', r'C:\ECG\incoming')
OUTBOX = cfg('paths', 'outbox', r'C:\ECG\outbox')
ARCHIVE = cfg('paths', 'archive', r'C:\ECG\archive')
STATE = cfg('paths', 'state', r'C:\ECG\state')
DRIVE = cfg('paths', 'drive_folder', '')
POLL_S = int(cfg('watch', 'poll_seconds', '15'))
STABLE_S = int(cfg('watch', 'stable_seconds', '10'))
KEEP_DAYS = int(cfg('watch', 'keep_days', '60'))
EXTS = ('.pdf', '.dat', '.xml', '.scp')
UP_URL = cfg('upload', 'url', '')
UP_KEY = cfg('upload', 'key', '')
UP_MIN = max(1, int(cfg('upload', 'minutes', '15') or 15))
STARTED = time.time()
START_GRACE_S = 600      # after the PC starts, Windows can take a few minutes to join the network: no alert during this time
FIRST_TRY_S = 60         # first upload a minute after start, not at once
RETRY_OFFLINE_S = 120    # while the registry cannot be reached, try again every 2 minutes (not every 15)
NEXT_BATCH_S = 30        # more ECGs left after a run: send the next batch soon
UP_DELETE = cfg('upload', 'delete_after_upload', 'yes').lower() in ('yes', 'true', '1', 'on')
UP_LOCAL = os.environ.get('ECG_UPLOAD_ALLOW_LOCAL_HTTP') == '1'     # tests only

for d in (INCOMING, OUTBOX, ARCHIVE, STATE):
    os.makedirs(d, exist_ok=True)
_fh = logging.handlers.RotatingFileHandler(os.path.join(STATE, 'ecg_win.log'), maxBytes=2_000_000, backupCount=5, encoding='utf-8')
logging.basicConfig(level=logging.INFO, handlers=[_fh, logging.StreamHandler()],
                    format='%(asctime)s %(levelname)s %(message)s')
log = logging.getLogger('ecg_win')

SEEN_FILE = os.path.join(STATE, 'seen_sha1.txt')
seen = set(open(SEEN_FILE).read().split()) if os.path.exists(SEEN_FILE) else set()
counts = {'ok': 0, 'duplicate': 0, 'error': 0}
ftp_info = {'last_login': '', 'last_file': ''}
dat_info = {'new': set(), 'last': 0.0}      # DAT ECGs received since the last warning, and when the last one came
up_info = {'held': 0, 'held_list': [], 'failing_since': '', 'last_error': '', 'last_ok': '', 'last_try': '', 'state': 'off' if not (UP_URL and UP_KEY) else 'waiting', 'sent': 0, 'failed': 0, 'left': None}

# ------------------------------------------------------------------ watcher
def finished(path):
    try:
        st = os.stat(path)
    except FileNotFoundError:
        return False
    return st.st_size > 0 and time.time() - st.st_mtime >= STABLE_S

def day_of(name, decoded):
    if len(name) >= 8 and name[:8].isdigit():
        return f'{name[0:4]}-{name[4:6]}-{name[6:8]}'
    r = (decoded or {}).get('recorded', '')
    return r[:10] if len(r) >= 10 else datetime.now().strftime('%Y-%m-%d')

def handle(path):
    name = os.path.basename(path)
    if name.lower().endswith('.dat'):              # also when it is a duplicate: the machine is still set to DAT
        dat_info['new'].add(name); dat_info['last'] = time.time()
    sha = ecg_decode.sha1(path)
    if sha in seen:
        dup = os.path.join(ARCHIVE, '_duplicates'); os.makedirs(dup, exist_ok=True)
        shutil.move(path, os.path.join(dup, f'{int(time.time())}_{name}'))
        log.info('duplicate set aside: %s', name)
        return 'duplicate'
    decoded, err = None, ''
    if name.lower().endswith(('.pdf', '.dat')):
        try:
            decoded = ecg_decode.decode_file(path)
        except Exception:
            err = traceback.format_exc(limit=2)
            log.error('decode failed %s: %s', name, err)
    day = day_of(name, decoded)
    ob = os.path.join(OUTBOX, day); ar = os.path.join(ARCHIVE, day)
    os.makedirs(ob, exist_ok=True); os.makedirs(ar, exist_ok=True)
    stem = os.path.splitext(name)[0]
    if decoded is not None:
        decoded['received_by_pc'] = datetime.now().isoformat(timespec='seconds')
        tmp = os.path.join(ob, f'.{stem}.json.tmp')
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(decoded, f)
        os.replace(tmp, os.path.join(ob, f'{stem}.{decoded["kind"]}.json'))
    elif err:
        with open(os.path.join(ob, f'{stem}.decode_error.txt'), 'w', encoding='utf-8') as f:
            f.write(err)
    shutil.copy2(path, os.path.join(ob, name))
    shutil.move(path, os.path.join(ar, name))
    seen.add(sha)
    with open(SEEN_FILE, 'a') as f:
        f.write(sha + '\n')
    log.info('ok %s -> %s%s', name, day, ' (decode error)' if err else '')
    return 'ok'

# ------------------------------------------------------------------ DAT files: received, but they cannot be uploaded
DAT_QUIET_S = 60         # warn once per transmission: a minute after its last DAT file, not once per ECG

def has_pdf(name):
    """Has the PDF of this ECG come too? Every PDF received stays in the archive for keep_days."""
    return os.path.exists(os.path.join(ARCHIVE, day_of(name, None), os.path.splitext(name)[0] + '.pdf'))

def dat_only():
    """The DAT files in the outbox whose ECG has not come as a PDF."""
    return [f for _, _, fs in os.walk(OUTBOX) for f in fs if f.lower().endswith('.dat') and not f.startswith('.') and not has_pdf(f)]

def show_message(text):
    """A message box on this PC's screen. It waits for OK in its own thread, so receiving and uploading go on."""
    try:
        import ctypes
        box = ctypes.windll.user32.MessageBoxW
    except Exception:
        return False                   # not Windows (tests)
    if any(t.name == 'dat-message' for t in threading.enumerate()):
        return False                   # the last message is still on the screen
    MB_ICONWARNING, MB_SETFOREGROUND, MB_TOPMOST = 0x30, 0x10000, 0x40000
    threading.Thread(target=box, args=(None, text, 'ECG receiver', MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST),
                     name='dat-message', daemon=True).start()
    return True

def warn_dat():
    """Once a transmission is over: if it brought DAT files without their PDFs, say so. Returns how many."""
    if not dat_info['new'] or time.time() - dat_info['last'] < DAT_QUIET_S:
        return 0
    n = sum(1 for f in dat_info['new'] if not has_pdf(f))
    dat_info['new'].clear()
    if not n:
        return 0
    log.warning('%d ECGs came as DAT files, which cannot be uploaded: set the ECG machine to PDF and send them again', n)
    show_message(f'{n} ECG{"" if n == 1 else "s"} came from the ECG machine as DAT files. DAT files cannot be uploaded.\n\n'
                 'On the ECG machine, open File setup and change the format to PDF. Then send the ECGs again.')
    write_status()
    return n

def flush_outbox():
    """Move finished outbox files into the Drive folder when it is reachable."""
    if not DRIVE or (UP_URL and UP_KEY):
        return 0
    root = os.path.splitdrive(DRIVE)[0] + os.sep
    if not os.path.exists(root):
        return 0
    try:
        os.makedirs(DRIVE, exist_ok=True)
    except OSError:
        return 0
    moved = 0
    for r, _, files in os.walk(OUTBOX):
        for f in files:
            if f.startswith('.') or f == 'ecg_status.json':
                continue
            src = os.path.join(r, f)
            dst = os.path.join(DRIVE, os.path.relpath(src, OUTBOX))
            try:
                os.makedirs(os.path.dirname(dst), exist_ok=True)
                shutil.copy2(src, dst)
                if os.path.getsize(dst) == os.path.getsize(src):
                    os.remove(src); moved += 1
            except OSError as e:
                log.warning('drive copy failed %s: %s', f, e); return moved
    # copy the status file too (kept in outbox as well)
    try:
        shutil.copy2(os.path.join(OUTBOX, 'ecg_status.json'), os.path.join(DRIVE, 'ecg_status.json'))
    except OSError:
        pass
    if moved:
        log.info('moved %d files to Drive folder', moved)
    return moved

def try_upload():
    """One attempt to send the outbox to the registry; quiet when the PC cannot reach it.
    Returns the number of seconds until the next attempt."""
    if not (UP_URL and UP_KEY):
        return UP_MIN * 60
    up_info['last_try'] = datetime.now().isoformat(timespec='seconds')
    try:
        info = {}
        sent, already, failed, left = ecg_upload.upload_outbox(UP_URL, UP_KEY, OUTBOX, log, UP_DELETE, allow_http_local=UP_LOCAL,
                                                               fail_file=os.path.join(STATE, 'upload_failures.json'), info=info)
        up_info['held'] = info.get('held', 0); up_info['held_list'] = info.get('held_list', [])[:20]   # for the page's alert
    except ConnectionError as e:
        if time.time() - STARTED < START_GRACE_S and up_info['state'] in ('waiting', 'starting'):
            # the PC has just started and is not on the network yet: not a fault, so no alert; try again shortly
            if up_info['state'] != 'starting':
                log.info('network not ready yet after start; trying again in a minute')
            up_info['state'] = 'starting'; return 60
        if up_info['state'] != 'offline':
            log.info('registry not reachable (cable on the ECG machine?); files wait in the outbox: %s', e)
        up_info['state'] = 'offline'
        up_info['failing_since'] = up_info.get('failing_since') or up_info['last_try']     # for the page's alert
        up_info['last_error'] = str(e)[:200]; return RETRY_OFFLINE_S
    except Exception as e:
        if up_info['state'] != 'error':
            log.error('upload: %s', e)
        up_info['state'] = 'error'
        up_info['failing_since'] = up_info.get('failing_since') or up_info['last_try']
        up_info['last_error'] = str(e)[:200]; return RETRY_OFFLINE_S
    if up_info['state'] in ('offline', 'error', 'starting'):
        log.info('registry reachable again')
    up_info.update(state='ok', sent=up_info['sent'] + sent, failed=up_info['failed'] + failed, left=left, failing_since='', last_error='')
    if sent or already or failed:
        up_info['last_ok'] = up_info['last_try']
        log.info('upload run: %d sent, %d already there, %d failed, %d left in outbox', sent, already, failed, left)
    write_status()                                   # the page sees the good news at once
    return NEXT_BATCH_S if (left and (sent or already)) else UP_MIN * 60

def set_upload():
    """python ecg_win.py --set-upload : asks for the web-app URL and the edit key and saves them in the ini."""
    import getpass
    path = os.environ.get('ECG_WIN_INI', os.path.join(HERE, 'ecg_win.ini'))
    url = input('Web-app URL of the scanner (https://script.google.com/macros/s/.../exec): ').strip()
    bad = ecg_upload.url_problem(url)
    if bad:
        print('Not saved:', bad); return 1
    key = getpass.getpass('Edit key (typing is hidden): ').strip()
    if not key:
        print('Not saved: no key'); return 1
    try:
        ecg_upload.api(url, key, 'ecgSummary', timeout=40)
    except Exception as e:
        print('Could not check it with the registry now:', e)
        if input('Save anyway? (y/n) ').strip().lower() != 'y':
            return 1
    c = configparser.ConfigParser(interpolation=None)
    c.read(path, encoding='utf-8-sig')
    if not c.has_section('upload'):
        c.add_section('upload')
    c['upload'].update({'url': url, 'key': key, 'minutes': c['upload'].get('minutes', '15'), 'delete_after_upload': c['upload'].get('delete_after_upload', 'yes')})
    with open(path, 'w', encoding='utf-8') as f:     # same file, so its restricted permissions stay
        c.write(f)
    print('Saved. Restart the receiver:  Stop-ScheduledTask "ECG receiver"; Start-ScheduledTask "ECG receiver"')
    return 0

def prune_archive():
    cut = (datetime.now() - timedelta(days=KEEP_DAYS)).strftime('%Y-%m-%d')
    for d in os.listdir(ARCHIVE):
        p = os.path.join(ARCHIVE, d)
        if os.path.isdir(p) and len(d) == 10 and d[4] == '-' and d < cut:
            shutil.rmtree(p, ignore_errors=True); log.info('archive pruned: %s', d)

def status_dict():
    du = shutil.disk_usage(ARCHIVE)
    waiting = sum(1 for r, _, fs in os.walk(OUTBOX) for f in fs if not f.startswith('.') and f != 'ecg_status.json')
    st = {'pc_time': datetime.now().isoformat(timespec='seconds'), 'handled_since_start': counts,
          'ftp_last_login': ftp_info['last_login'], 'ftp_last_file': ftp_info['last_file'],
          'waiting_in_incoming': sum(1 for r, _, fs in os.walk(INCOMING) for f in fs),
          'waiting_for_drive': waiting if DRIVE else None, 'disk_free_gb': round(du.free / 1e9, 1),
          'upload': dict(up_info, waiting_in_outbox=sum(1 for r, _, fs in os.walk(OUTBOX) for f in fs if f.endswith('.pdf.json')),
                         waiting_dat=len(dat_only()))}
    return st

def write_status():
    st = status_dict()
    with open(os.path.join(OUTBOX, 'ecg_status.json'), 'w', encoding='utf-8') as f:
        json.dump(st, f)
    return st

PC_NAME = cfg('upload', 'pc_name', '') or os.environ.get('COMPUTERNAME', '') or 'PC'
REPORT_EVERY_S = 600     # while online, tell the registry "still here" every 10 minutes
report_info = {'last': 0, 'logged': False}

def report_status():
    """13.96: send this PC's status to the registry, where the ECG page reads its alerts (no folder prompt).
    Only a report: it never touches the outbox, and a failure here changes nothing in the upload."""
    if not (UP_URL and UP_KEY) or up_info['state'] not in ('ok', 'error'):
        return                                          # offline or starting: the registry cannot be reached anyway
    try:
        ecg_upload.api(UP_URL, UP_KEY, 'ecgPcStatus', {'pc': PC_NAME, 'status': status_dict()}, timeout=20)
        report_info['last'] = time.time()
        if not report_info['logged']:
            log.info('status reported to the registry as "%s"', PC_NAME); report_info['logged'] = True
    except Exception as e:
        report_info['last'] = time.time()               # not again at once; the next upload run or heartbeat tries again
        log.info('status report not sent (%s); uploads are not affected', str(e)[:120])

# ------------------------------------------------------------------ keep Windows awake while the machine sends
# Windows (Modern Standby) pauses this program when the PC is left idle, and the machine's transmission then fails.
# While FTP traffic is recent, ask Windows to keep the system and the screen on; afterwards let it sleep as usual.
AWAKE_S = int(cfg('watch', 'stay_awake_seconds', '180'))
ftp_info['activity'] = 0.0
def keep_awake_loop():
    try:
        import ctypes
        setstate = ctypes.windll.kernel32.SetThreadExecutionState
    except Exception:
        return                     # not Windows (tests)
    ES_CONTINUOUS, ES_SYSTEM, ES_DISPLAY = 0x80000000, 0x00000001, 0x00000002
    on = False
    while True:
        want = time.time() - ftp_info['activity'] < AWAKE_S
        if want != on:
            setstate(ES_CONTINUOUS | ES_SYSTEM | ES_DISPLAY if want else ES_CONTINUOUS)
            on = want
            log.info('keeping the PC awake while the ECG machine sends' if on else 'ECG machine quiet: the PC may sleep again')
        time.sleep(5)

def watch_loop():
    log.info('watching %s (poll %ss, stable %ss)', INCOMING, POLL_S, STABLE_S)
    last_status = last_prune = 0
    next_up = time.time() + FIRST_TRY_S
    while True:
        try:
            for root, _, files in os.walk(INCOMING):
                for f in sorted(files):
                    p = os.path.join(root, f)
                    if f.lower().endswith(EXTS) and finished(p):
                        try:
                            counts[handle(p)] += 1
                        except Exception:
                            counts['error'] += 1
                            log.error('failed %s: %s', p, traceback.format_exc(limit=2))
            warn_dat()
            flush_outbox()
            if UP_URL and UP_KEY and time.time() >= next_up:
                next_up = time.time() + try_upload()
                report_status()
            elif UP_URL and UP_KEY and time.time() - report_info['last'] > REPORT_EVERY_S:
                report_status()
            if time.time() - last_status > 120:
                write_status(); last_status = time.time()
            if time.time() - last_prune > 86400:
                prune_archive(); last_prune = time.time()
        except Exception:
            log.error('watch loop: %s', traceback.format_exc(limit=3))
        time.sleep(POLL_S)

# ------------------------------------------------------------------ FTP server
def run_ftp():
    from pyftpdlib.authorizers import DummyAuthorizer
    from pyftpdlib.handlers import FTPHandler
    from pyftpdlib.servers import FTPServer
    user, pw = cfg('ftp', 'user', 'EDANDAT'), cfg('ftp', 'password', '')
    if not pw or pw == 'CHANGE_ME':
        log.error('FTP password in ecg_win.ini is not set; FTP server NOT started. Run setup_windows.ps1.')
        return
    nets = [ipaddress.ip_network(n.strip(), strict=False) for n in cfg('ftp', 'allowed_nets', '192.168.1.0/24').split(',') if n.strip()]
    lo, _, hi = cfg('ftp', 'passive_ports', '50000-50010').partition('-')
    auth = DummyAuthorizer()
    auth.add_user(user, pw, INCOMING, perm='elradfmw')

    class H(FTPHandler):
        authorizer = auth
        banner = 'ECG receiver ready'
        passive_ports = range(int(lo), int(hi) + 1)
        timeout = 300
        max_login_attempts = 3
        def on_connect(self):
            ftp_info['activity'] = time.time()
            try:
                ok = any(ipaddress.ip_address(self.remote_ip) in n for n in nets)
            except ValueError:
                ok = False
            if not ok:
                log.warning('refused connection from %s (not in allowed_nets)', self.remote_ip)
                self.close()
        def on_login(self, username):
            ftp_info['last_login'] = datetime.now().isoformat(timespec='seconds')
            log.info('ftp login from %s', self.remote_ip)
        def on_login_failed(self, username, password):
            log.warning('ftp login FAILED from %s', self.remote_ip)
        def on_file_received(self, file):
            ftp_info['activity'] = time.time()
            ftp_info['last_file'] = os.path.basename(file)
            log.info('ftp received %s', os.path.basename(file))
        def on_incomplete_file_received(self, file):
            log.warning('ftp incomplete upload removed: %s', os.path.basename(file))
            try: os.remove(file)
            except OSError: pass

    bind, port = cfg('ftp', 'bind', '0.0.0.0'), int(cfg('ftp', 'port', '21'))
    try:
        srv = FTPServer((bind, port), H)
    except OSError as e:
        log.error('cannot listen on %s:%s: %s (another FTP server on this PC?)', bind, port, e)
        return
    srv.max_cons, srv.max_cons_per_ip = 20, 5
    log.info('ftp server listening on %s:%s for %s', bind, port, ', '.join(map(str, nets)))
    srv.serve_forever()

def main():
    t = threading.Thread(target=watch_loop, daemon=True); t.start()
    threading.Thread(target=keep_awake_loop, daemon=True).start()
    run_ftp()
    while t.is_alive():      # FTP not running (e.g. password unset): keep decoding what is in incoming
        time.sleep(5)

if __name__ == '__main__':
    if '--set-upload' in sys.argv:
        sys.exit(set_upload())
    main()
