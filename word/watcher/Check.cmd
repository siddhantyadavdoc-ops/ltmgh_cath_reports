@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0WordWatcher.ps1" -Check
pause
