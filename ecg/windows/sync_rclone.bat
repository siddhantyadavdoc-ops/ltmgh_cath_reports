@echo off
rem Optional: use this INSTEAD of Google Drive for desktop. Needs rclone (rclone.org) and a one-time
rem "rclone config" that creates a remote called gdrive (type: drive, scope: drive.file).
rem Run it after the cable is back on the hospital network, or schedule it every 30 minutes.
rem Moves finished files from the outbox to Drive; leaves the status file and anything still being written.
C:\ECG\rclone\rclone.exe move "C:\ECG\outbox" "gdrive:ECG inbox/ICCU" --min-age 2m --exclude ".*" --exclude "ecg_status.json" --delete-empty-src-dirs --log-file "C:\ECG\state\rclone.log" --log-level INFO
rem (if rclone.exe is somewhere else, change the path above)
