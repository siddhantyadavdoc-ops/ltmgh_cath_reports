# setup_windows.ps1 - one-time setup of the ECG receiver on the ICU PC.
# Run it while the PC is on the HOSPITAL network (it downloads two Python packages).
# Right-click the file > Run with PowerShell, or from an Administrator PowerShell:
#   powershell -ExecutionPolicy Bypass -File .\setup_windows.ps1 -DriveFolder "G:\My Drive\ECG inbox\ICCU"
# -DriveFolder is optional (Google Drive for desktop). Leave it out to keep files in C:\ECG\outbox.
param(
    [string]$Adapter = "Ethernet",
    [string]$MachineIP = "192.168.1.187",
    [string]$DriveFolder = ""
)
$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Write-Host "Please run this as Administrator (right-click PowerShell > Run as administrator)." -ForegroundColor Red; exit 1 }

$src = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = "C:\ECG"
$app = Join-Path $root "app"

# 1. Python
$py = Get-Command python -ErrorAction SilentlyContinue
if (-not $py) {
    Write-Host "Python is not installed. Install Python 3.10 or newer from python.org (tick 'Add python.exe to PATH'), then run this script again." -ForegroundColor Red
    exit 1
}
Write-Host "Python: $($py.Source)"

# 2. Folders and program files
foreach ($d in "incoming","outbox","archive","state","app") { New-Item -ItemType Directory -Force -Path (Join-Path $root $d) | Out-Null }
foreach ($f in "ecg_win.py","ecg_decode.py","check_link.ps1","sync_rclone.bat","README.md") {
    if (Test-Path (Join-Path $src $f)) { Copy-Item (Join-Path $src $f) $app -Force }
}

# 3. Python packages
& python -m pip install --quiet pdfplumber pyftpdlib
if ($LASTEXITCODE -ne 0) { Write-Host "pip install failed. Is the PC on the hospital network with internet?" -ForegroundColor Red; exit 1 }

# 4. FTP password (the same one must be set on the ECG machine)
Write-Host ""
Write-Host "Choose a NEW FTP password (not EDANDAT). You will type the same one on the ECG machine." -ForegroundColor Yellow
$sec = Read-Host "FTP password for user EDANDAT" -AsSecureString
$pw = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
if ($pw.Length -lt 6) { Write-Host "Use at least 6 characters." -ForegroundColor Red; exit 1 }

# 5. Settings file
$ini = Join-Path $app "ecg_win.ini"
$text = Get-Content (Join-Path $src "ecg_win.ini") -Raw
$pwEsc = $pw.Replace('$', '$$')
$text = $text -replace "(?m)^password\s*=.*$", "password = $pwEsc"
$dfEsc = $DriveFolder.Replace('$', '$$')
$text = $text -replace "(?m)^drive_folder\s*=.*$", "drive_folder = $dfEsc"
Set-Content -Path $ini -Value $text -Encoding UTF8
# only this user and administrators may read it
icacls $ini /inheritance:r /grant:r "$($env:USERNAME):(R,W)" "Administrators:(F)" | Out-Null

# 6. Second IP address on the Ethernet port (the first, hospital one is left alone)
$have = Get-NetIPAddress -InterfaceAlias $Adapter -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -eq $MachineIP }
if ($have) {
    Write-Host "Adapter '$Adapter' already has $MachineIP."
} else {
    try {
        New-NetIPAddress -InterfaceAlias $Adapter -IPAddress $MachineIP -PrefixLength 24 -SkipAsSource $true | Out-Null
        Write-Host "Added $MachineIP/24 to '$Adapter' (no gateway; hospital address unchanged)."
    } catch {
        Write-Host "Could not add the IP address: $($_.Exception.Message)" -ForegroundColor Red
        Write-Host "Check the adapter name with Get-NetAdapter, then run again with -Adapter ""<name>""." -ForegroundColor Red
        exit 1
    }
}

# 7. Firewall: only the ECG machine's network may reach the FTP ports
Get-NetFirewallRule -DisplayName "ECG receiver (FTP from ECG machine only)" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName "ECG receiver (FTP from ECG machine only)" -Direction Inbound -Action Allow `
    -Protocol TCP -LocalPort @("21","50000-50010") -RemoteAddress "192.168.1.0/24" -Profile Any | Out-Null
Write-Host "Firewall rule added (TCP 21 and 50000-50010, from 192.168.1.0/24 only)."

# 8. Start at every log-on, restart if it stops
$pyw = Get-Command pythonw -ErrorAction SilentlyContinue
$exe = if ($pyw) { $pyw.Source } else { $py.Source }
$action = New-ScheduledTaskAction -Execute $exe -Argument "`"$app\ecg_win.py`"" -WorkingDirectory $app
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -RestartCount 99 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName "ECG receiver" -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName "ECG receiver"
Write-Host "Task 'ECG receiver' registered and started."

Write-Host ""
Write-Host "Done. Next: run  C:\ECG\app\check_link.ps1  and follow the README (set the same password on the ECG machine)." -ForegroundColor Green
