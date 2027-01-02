# check_link.ps1 - one-screen health check for the ECG receiver. Run it any time (no admin needed).
$Adapter = "Ethernet"; $MachineIP = "192.168.1.187"; $EcgMachine = "192.168.1.135"; $root = "C:\ECG"
function Line($ok, $text) { if ($ok) { Write-Host "[ OK ] $text" -ForegroundColor Green } else { Write-Host "[ !! ] $text" -ForegroundColor Red } }

$ad = Get-NetAdapter -Name $Adapter -ErrorAction SilentlyContinue
Line ($ad -and $ad.Status -eq "Up") "Ethernet port: $(if ($ad) { $ad.Status } else { 'not found - check the adapter name' })"
$ips = Get-NetIPAddress -InterfaceAlias $Adapter -AddressFamily IPv4 -ErrorAction SilentlyContinue
Write-Host "       addresses: $((($ips | ForEach-Object { $_.IPAddress }) -join ', '))"
Line ([bool]($ips | Where-Object { $_.IPAddress -eq $MachineIP })) "Has $MachineIP (for the ECG machine)"
$ping = Test-Connection -ComputerName $EcgMachine -Count 1 -Quiet -ErrorAction SilentlyContinue
Line $ping "ECG machine answers a ping at $EcgMachine (only while the cable is on it; some machines ignore pings)"
$ls = Get-NetTCPConnection -LocalPort 21 -State Listen -ErrorAction SilentlyContinue
Line ([bool]$ls) "FTP server is listening on port 21"
$t = Get-ScheduledTask -TaskName "ECG receiver" -ErrorAction SilentlyContinue
Line ([bool]$t) "Task 'ECG receiver': $(if ($t) { $t.State } else { 'missing - run setup_windows.ps1' })"
Write-Host ""
foreach ($d in "incoming","outbox","archive") {
    $n = (Get-ChildItem (Join-Path $root $d) -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'ecg_status.json' }).Count
    Write-Host ("{0,-10} {1} files" -f $d, $n)
}
$st = Join-Path $root "outbox\ecg_status.json"
if (Test-Path $st) { Write-Host ""; Write-Host "Status:"; Get-Content $st }
$lg = Join-Path $root "state\ecg_win.log"
if (Test-Path $lg) { Write-Host ""; Write-Host "Last log lines:"; Get-Content $lg -Tail 12 }
Write-Host ""
Write-Host "Internet test:"; try { $r = Test-NetConnection -ComputerName "drive.google.com" -Port 443 -WarningAction SilentlyContinue; Line $r.TcpTestSucceeded "drive.google.com reachable (expected only on the hospital network)" } catch { Line $false "internet test failed" }
