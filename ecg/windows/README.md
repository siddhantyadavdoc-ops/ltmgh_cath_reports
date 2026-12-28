# ECG receiver for the ICU Windows PC

The ECG machine (EDAN SE-1200 Express, device 3600555) sends its ECGs by FTP over the Ethernet cable.
This PC receives them, decodes the 12-lead waveforms and values, and moves everything to Google Drive when
the cable is back on the hospital network. Status: running on the ICU PC since 11 Dec 2026 (SION-DESKI5-165). This folder holds the **current version (28 Dec 2026)**: use it as it is when setting up a new PC; no other copy is needed.

## What changed in the 28 Dec 2026 version
- **Warns when ECGs arrive as DAT files.** Only PDFs can be uploaded; DAT files used to wait in the outbox for ever while the
  status said "0 waiting". Now, a minute after a transmission that brought DAT files without their PDFs, a message appears on
  the PC's screen, the log has a WARNING line, and the status file carries `upload.waiting_dat` (DAT ECGs with no PDF).
  What to do: set the ECG machine's File setup to **PDF** and send the ECGs again. Once the PDF of an ECG is uploaded,
  its DAT leaves the outbox too.

## What changed in the 16 Dec 2026 version (13.96)
- **Start-up grace:** for the first 10 minutes after the PC starts, a failed upload attempt is not reported as a problem
  (Windows has no network yet). It tries again after 60 s, then every 2 minutes while offline, and 30 s between batches of 60.
- **Reports its own status to the registry** (action `ecgPcStatus`, after each upload run and every 10 minutes, under the PC's
  name: `[upload] pc_name` in `ecg_win.ini`, else the Windows computer name). The ECG scans page reads the alerts and the
  "last heard from" line from there, so Edge no longer asks "Let site edit files?". Needs site release 13.96 or later.
- Earlier (12 Dec): keep-awake while the machine sends, failing-since in the status file, 3 failures a day then held until tomorrow.

## Setting up a new PC (checklist)
1. Copy this folder (without `test/`) to the new PC. 2. Run `setup_windows.ps1` as Administrator (below).
3. `python C:\ECG\app\ecg_win.py --set-upload` and paste the web-app URL and the edit key (typed on that PC only).
4. Set the ECG machine's Transmission screen (Server IP = that PC's second address; each machine its own Local IP, e.g. .135 ICU, .136 ward).
5. Check the machine's File setup says **PDF**, not DAT. Send one ECG, check the log shows `ok` and a `.pdf` name, then `check_link.ps1`; the page's PC line should show the new PC within 10 minutes.

## Before you start
- Needs: administrator rights on this PC, Python 3.10+ (python.org, tick "Add python.exe to PATH"),
  internet for the one-time setup (do it while on the hospital network).
- Optional: Google Drive for desktop (signed in to the department account). Without it, files wait in `C:\ECG\outbox`
  (or use `sync_rclone.bat`).
- Patient ECGs go to Google Drive: get hospital IT / ethics approval first.
- Photograph the PC's current network settings once (you already have): 10.64.120.148, mask 255.255.254.0, gateway 10.64.120.1.
  Setup does not change them.

## One-time setup (about 15 minutes)
1. Copy the whole `ecg_win` folder to the PC (USB stick or Drive).
2. Make sure the PC is on the hospital network (cable in the wall board).
3. Right-click Start > Terminal (Admin). Go to the folder and run:
   `powershell -ExecutionPolicy Bypass -File .\setup_windows.ps1 -DriveFolder "G:\My Drive\ECG inbox\ICCU"`
   (drop `-DriveFolder ...` if you do not use Drive for desktop; check the real Drive path in File Explorer).
4. When asked, type a NEW FTP password (not EDANDAT). Write it down for step 5.
   The script then: makes `C:\ECG\...`, installs pdfplumber and pyftpdlib, adds the second address 192.168.1.187 to the
   Ethernet port (the hospital address stays), opens the firewall for the ECG machine's network only, and starts the
   receiver at every log-on.
5. On the ECG machine, open System Setup > Transmission and set:
   Device No 3600555 (as now), Server IP **192.168.1.187**, Local IP 192.168.1.135, FTP user `EDANDAT`,
   FTP password = the new one, Transmission Mode **Net Port**, Auto Transmission **Off**.
   File setup: format **PDF** (the manual says DAT goes only to EDAN's own viewer over the network).
6. Run `C:\ECG\app\check_link.ps1` and check the first lines are green except "ECG machine answers" (the machine is not connected yet).

## Daily routine (a few minutes, once a day or every few days; the machine keeps about 8.5 days)
1. Pull the cable out of the wall board and plug **that end** into the ECG machine's LAN port.
   (The PC then has no hospital network or internet. A label on the cable helps.)
2. Wait about 30 seconds. Windows shows "Ethernet - no internet": that is normal.
3. On the ECG machine, select the ECGs (or all) and choose Transmit. It should report success.
4. After about a minute run `check_link.ps1`: "ftp received ..." lines appear in the log and files in `C:\ECG\archive\<date>`.
5. Plug the cable back into the wall board. If automatic upload is set up (below), the PC sends the new ECGs to the registry
   by itself within 15 minutes. Otherwise Google Drive for desktop uploads `ECG inbox\ICCU\<date>\`.
Repeated sends are harmless: identical files are recognised and set aside in `C:\ECG\archive\_duplicates`.

## Where things are
`C:\ECG\incoming` (FTP drop) > `C:\ECG\outbox` (waiting for Drive) > Drive folder. `C:\ECG\archive\<date>` keeps every original for
60 days. Log: `C:\ECG\state\ecg_win.log`. Settings: `C:\ECG\app\ecg_win.ini` (readable only by you and administrators).

## If it does not work
- **Machine says transmission failed:** run `check_link.ps1`. Is the Ethernet port Up? Does it show 192.168.1.187?
  Is port 21 listening? Does the password match exactly? Look for "ftp login FAILED" or "refused connection" in the log.
- **Port 21 not listening:** another FTP service on the PC (e.g. IIS FTP) may hold it; the log says so.
- **Wrong adapter name:** `Get-NetAdapter` lists names; re-run setup with `-Adapter "<name>"` and edit `$Adapter` in `check_link.ps1`.
- **Nothing reaches Drive:** Drive for desktop must be running and the folder path in `ecg_win.ini` (`drive_folder`) correct.
  Files wait in `C:\ECG\outbox` meanwhile; nothing is lost.
- **A PDF that does not decode** is still copied; a `.decode_error.txt` appears beside it.
- The receiver starts when the user who ran setup logs on. If someone else logs in, or the PC restarts without a log-on, it is not running.
  Ask for a dedicated always-logged-on account if that is a problem.

## Safety
- The FTP port accepts only 192.168.1.x (the cable to the machine): twice enforced (Windows firewall and the program).
  The hospital network cannot reach it. FTP is unencrypted, but only the one cable carries it.
- Change the FTP password on the machine and in `ecg_win.ini` together; never keep EDANDAT.
- To uninstall: `Unregister-ScheduledTask "ECG receiver"`, remove the firewall rule "ECG receiver (FTP from ECG machine only)",
  `Remove-NetIPAddress -InterfaceAlias Ethernet -IPAddress 192.168.1.187`, delete `C:\ECG`.

## Automatic upload to the scanner's registry (needs release 13.82 deployed on the sheet's script)
Every 15 minutes the PC tries to send whatever is in `C:\ECG\outbox` to the registry (the ECG tab, with matching to cases).
When the cable is on the ECG machine the PC cannot reach it; it notes that once in the log and the files wait. Back on the
hospital network, the next try uploads them. An ECG's files are removed from the outbox only after the registry confirms it.
This replaces the Google Drive hand-off (`drive_folder` is ignored once upload is set).

**Update the PC (once, on the hospital network):**
1. Copy `ecg_win.py`, `ecg_upload.py` and `ecg_decode.py` from this folder into `C:\ECG\app`, replacing the old ones. Do not copy `ecg_win.ini` (it holds your FTP password).
2. In an administrator PowerShell: `python C:\ECG\app\ecg_win.py --set-upload`
   Paste the scanner's web-app URL, then type the edit key (hidden). It checks them with the registry and saves them in `ecg_win.ini`.
3. Restart the receiver: `Stop-ScheduledTask "ECG receiver"; Start-ScheduledTask "ECG receiver"`
4. After 15 minutes run `C:\ECG\app\check_link.ps1`: the status line shows `"upload": {"state": "ok", ...}`.
   States: `ok` (reached it), `offline` (no route to it: normal while the cable is on the machine), `error` (the registry refused: wrong key, or the script is older than 13.82; see the log).

The edit key is stored in `ecg_win.ini` on this PC, which only you and administrators can read. If the key is changed in the sheet, run step 2 again.

### When an ECG will not upload
- A lost connection (cable on the ECG machine, internet down) is not a failure: everything waits in the outbox and the
  next run, 15 minutes later, tries again.
- An ECG the registry refuses, or that cannot be read, is tried 3 times a day. After the third failure it is held until
  the next day, then tried again, every day, until it goes. Nothing is deleted. The reasons are in
  `C:\ECG\state\upload_failures.json` and in the log, and the ECG scans page on this PC shows an alert.
- While the ECG machine is sending, the receiver keeps Windows awake (Modern Standby would otherwise pause it), and
  lets the PC sleep again 3 minutes after the last ECG (`stay_awake_seconds` in `[watch]`).

## For developers: where this lives and how to test it
This folder (`ecg/windows/` in the ltmgh_cath_reports repository) is the source of the ICU PC package.
To install on a PC, copy these files (not `test/`) into a folder, e.g. Downloads\ecg_win, and follow
"One-time setup" above. `ecg_win.ini` here is the template: setup_windows.ps1 writes the FTP password,
and `ecg_win.py --set-upload` the web-app URL and edit key, on the PC only. Never commit those.

Tests (Python 3.10+; node for the upload test):
- `python test/test_held.py` — failed uploads held until the next day, then retried
- `python test/test_keep_awake.py` — Windows kept awake while the machine sends (Windows call simulated)
- `python test/test_startup.py` — start-up grace, offline retry, batch spacing
- `python test/test_status_report.py` — status posted to the registry; a failed post changes nothing
- `python test/test_dat_warning.py` — one warning per transmission of DAT files; none when the PDFs came too
- `python test/test_failing_since.py` — the status reports since when uploads fail
- `python test/test_upload.py <folder of sample ECGs> <ST reference CSV>` — the uploader against the real
  ECG.gs (in the Apps Script simulator, `test/server.js`). Sample ECGs are patient data: keep them outside the repository.
