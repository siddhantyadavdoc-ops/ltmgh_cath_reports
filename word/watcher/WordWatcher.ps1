# LTMGH cath reports: sends corrected Word reports from a typing PC to the registry.
# Windows PowerShell 5.1, no installation or administrator rights. See READ ME.txt.
#   -Setup      ask for the address, the key and the folders, then start with Windows
#   -Remove     stop, and no longer start with Windows
#   -Check      say whether it is working, and start it again if it is not running
#   -Once       one pass over the folders, then end (for testing)
# Only cath lab reports that were saved again in Word after download are sent.
# Any other document is opened on this PC only, to see that it is not a report.
param([switch]$Setup, [switch]$Remove, [switch]$Once, [switch]$Check, [string]$Home2 = "")
$ErrorActionPreference = "Stop"
$Dir = if ($Home2) { $Home2 } else { Join-Path $env:LOCALAPPDATA "LTMGH Word watcher" }
$CfgFile = Join-Path $Dir "settings.json"; $StateFile = Join-Path $Dir "seen.json"; $LogFile = Join-Path $Dir "log.txt"; $PidFile = Join-Path $Dir "running.txt"
$Utf8 = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.IO.Compression
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

function Log([string]$t) {
  try {
    if ((Test-Path -LiteralPath $LogFile) -and (Get-Item -LiteralPath $LogFile).Length -gt 1MB) { Move-Item -LiteralPath $LogFile -Destination ($LogFile + ".old") -Force }
    [IO.File]::AppendAllText($LogFile, (Get-Date -Format "yyyy-MM-dd HH:mm:ss") + "  " + $t + "`r`n", $Utf8)
  } catch {}
  if ($Once -or $Setup) { Write-Host $t }
}
function SaveText([string]$file, [string]$text) {
  $tmp = $file + ".new"; [IO.File]::WriteAllText($tmp, $text, $Utf8); Move-Item -LiteralPath $tmp -Destination $file -Force
}
function PlainKey($enc) {
  $s = ConvertTo-SecureString $enc
  return (New-Object System.Net.NetworkCredential("", $s)).Password
}
function Call($cfg, [string]$action, $more) {
  $b = @{ action = $action; key = $cfg.plain; pc = $cfg.pc; info = $script:info }
  foreach ($k in $more.Keys) { $b[$k] = $more[$k] }
  $r = Invoke-WebRequest -Uri $cfg.url -Method Post -Body $Utf8.GetBytes((ConvertTo-Json $b -Depth 4 -Compress)) -ContentType "text/plain; charset=utf-8" -UseBasicParsing -TimeoutSec 90
  $t = $r.Content; if ($t -is [byte[]]) { $t = $Utf8.GetString($t) }
  try { return (ConvertFrom-Json $t) } catch { throw "the registry did not answer properly (is the address right?)" }
}
# what the file is: $null when it is not a corrected report; "open" when it cannot be read yet
function ReadReport([string]$path) {
  try { $fs = New-Object IO.FileStream($path, [IO.FileMode]::Open, [IO.FileAccess]::Read, ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)) } catch { return "open" }
  try { $ms = New-Object IO.MemoryStream; $fs.CopyTo($ms); $bytes = $ms.ToArray() } finally { $fs.Dispose() }
  try {
    $zip = New-Object IO.Compression.ZipArchive((New-Object IO.MemoryStream(,$bytes)), [IO.Compression.ZipArchiveMode]::Read)
    $get = { param($n) $e = $zip.GetEntry($n); if (-not $e) { return $null }; $sr = New-Object IO.StreamReader($e.Open(), $Utf8); try { return $sr.ReadToEnd() } finally { $sr.Dispose() } }
    $core = & $get "docProps/core.xml"
    if (-not $core) { return $null }                       # as downloaded: never saved in Word
    $doc = & $get "word/document.xml"
    if (-not $doc) { return $null }
    $text = [regex]::Replace($doc, "<[^>]+>", "")
    if ($text -notmatch "CORONARY ANGIOGRAPHY REPORT" -and $text -notmatch "PTCA (&amp;|&) STENTING REPORT") { return $null }
    $by = ""; $at = ""
    if ($core -match "<cp:lastModifiedBy[^>]*>([^<]*)<") { $by = [Net.WebUtility]::HtmlDecode($Matches[1]) }
    if ($core -match "<dcterms:modified[^>]*>([^<]*)<") { try { $at = ([datetimeoffset]::Parse($Matches[1], [Globalization.CultureInfo]::InvariantCulture)).ToLocalTime().ToString("yyyy-MM-dd HH:mm", [Globalization.CultureInfo]::InvariantCulture) } catch {} }
    $sha = [Security.Cryptography.SHA1]::Create(); $h = ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace "-", "").ToLower()
    return @{ bytes = $bytes; by = $by; at = $at; sha = $h }
  } catch { return $null } finally { if ($zip) { $zip.Dispose() } }
}
function LoadCfg() {
  if (-not (Test-Path -LiteralPath $CfgFile)) { throw "not set up yet: double-click 'Set up.cmd'" }
  $c = ConvertFrom-Json ([IO.File]::ReadAllText($CfgFile, $Utf8))
  return @{ url = $c.url; plain = (PlainKey $c.key); pc = $c.pc; folders = @($c.folders); since = [datetime]::ParseExact($c.since, "yyyy-MM-dd HH:mm:ss", [Globalization.CultureInfo]::InvariantCulture); quiet = [double]$c.quietMinutes }
}
function LoadState() {
  $h = @{}
  try { if (Test-Path -LiteralPath $StateFile) { (ConvertFrom-Json ([IO.File]::ReadAllText($StateFile, $Utf8))).PSObject.Properties | ForEach-Object { $h[$_.Name] = [string]$_.Value } } } catch { Log "The list of files already seen could not be read; files are checked again." }
  return $h
}
$script:beat = [datetime]::MinValue; $script:info = @{ v = 2 }
# told to the registry with every call: how many folders are watched, how many are gone, how many files were refused
function Tell($cfg, $seen) {
  $miss = @($cfg.folders | Where-Object { -not (Test-Path -LiteralPath $_) }).Count
  $script:info = @{ v = 2; folders = @($cfg.folders).Count - $miss; missing = $miss; refused = @($seen.Keys | Where-Object { [string]$seen[$_] -match "\|refused\|" -and (Test-Path -LiteralPath $_) }).Count }
}
function Running() {
  try { $id = [int][IO.File]::ReadAllText($PidFile); $p = Get-Process -Id $id -ErrorAction Stop; return [bool]($p.ProcessName -match "powershell|pwsh") } catch { return $false }
}
function Pass($cfg, $seen) {
  Tell $cfg $seen
  $sent = 0; $dirty = $false; $live = @{}; $now = Get-Date
  foreach ($folder in $cfg.folders) {
    if (-not (Test-Path -LiteralPath $folder)) { continue }
    foreach ($f in @(Get-ChildItem -LiteralPath $folder -Recurse -File -Filter "*.docx" -ErrorAction SilentlyContinue)) {
      if ($f.Name.StartsWith('~$') -or $f.LastWriteTime -lt $cfg.since -or $f.Length -gt 8MB) { continue }
      if ($f.Attributes -band [IO.FileAttributes]::Offline) { continue }
      if (($now - $f.LastWriteTime).TotalMinutes -lt $cfg.quiet) { continue }      # still being worked on
      $lockName = if ($f.Name.Length -gt 12) { $f.Name.Substring(2) } else { $f.Name }
      $open = $false
      foreach ($n in @(('~$' + $lockName), ('~$' + $f.Name))) { $lk = Get-Item -LiteralPath (Join-Path $f.DirectoryName $n) -Force -ErrorAction SilentlyContinue; if ($lk -and ($now - $lk.LastWriteTime).TotalHours -lt 12) { $open = $true } }
      if ($open) { continue }                                                    # open in Word
      $key = $f.FullName; $mark = "" + $f.LastWriteTimeUtc.Ticks + "|" + $f.Length; $live[$key] = 1
      $was = [string]$seen[$key]; $bad = 0
      if ($was -eq $mark) { continue }
      if ($was.StartsWith($mark + "|refused|")) { $bad = [int]$was.Substring(($mark + "|refused|").Length); if ($bad -ge 5) { continue } }
      $r = ReadReport $key
      if ($r -is [string]) { continue }
      if ($r) {
        $a = Call $cfg "wordKnown" @{ shas = @($r.sha) }
        if (-not $a.ok) { throw $a.error }
        $script:beat = $now
        if (@($a.need) -contains $r.sha) {
          $a = Call $cfg "wordInbox" @{ sha = $r.sha; name = $f.Name; savedAt = $r.at; savedBy = $r.by; b64 = [Convert]::ToBase64String($r.bytes) }
          if ($a.busy) { throw $a.error }
          if (-not $a.ok) { $seen[$key] = $mark + "|refused|" + ($bad + 1); $dirty = $true; Log ("Refused: " + $f.Name + ": " + $a.error); continue }
          $sent++; Log ("Sent: " + $f.Name)
        }
      }
      $seen[$key] = $mark; $dirty = $true
      SaveText $StateFile (ConvertTo-Json $seen -Compress)
    }
  }
  if ($dirty) { SaveText $StateFile (ConvertTo-Json $seen -Compress) }
  if (($now - $script:beat).TotalMinutes -ge 60) { $a = Call $cfg "wordKnown" @{ shas = @() }; if (-not $a.ok) { throw $a.error }; $script:beat = $now }
  return $sent
}
function StopOld() {
  try { $id = [int][IO.File]::ReadAllText($PidFile); $p = Get-Process -Id $id -ErrorAction Stop; if ($p.ProcessName -match "powershell|pwsh") { Stop-Process -Id $id -Force } } catch {}
  Remove-Item -LiteralPath $PidFile -ErrorAction SilentlyContinue
}

if ($Remove) {
  try { $c = LoadCfg; [void](Call $c "wordPcForget" @{}) } catch {}              # so that its silence is no fault
  StopOld
  Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath("Startup")) "LTMGH Word watcher.lnk") -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $CfgFile -ErrorAction SilentlyContinue        # the key goes with it
  Write-Host "Stopped. It will not start again with Windows, and the key is removed from this PC."
  exit 0
}
if ($Check) {
  Write-Host "LTMGH Word watcher: is it working?`n"
  try { $cfg = LoadCfg } catch { Write-Host "NO. $($_.Exception.Message)"; exit 1 }
  $bad = 0; $seen = LoadState; Tell $cfg $seen; $since = $cfg.since; $wait = 0; $have = 0
  Write-Host "This PC is called: $($cfg.pc)"
  $me = Join-Path $Dir "WordWatcher.ps1"
  if (Running) { Write-Host "[ OK ]  The watcher is running" }
  else {
    Write-Host "[ !! ]  The watcher was not running. Starting it now."
    try { Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$me`"" -WindowStyle Hidden } catch {}
    foreach ($i in 1..20) { if (Running) { break }; Start-Sleep -Milliseconds 500 }
    if (Running) { Write-Host "[ OK ]  It is running now" } else { $bad++; Write-Host "[ !! ]  It did not start. Run 'Set up.cmd' again." }
  }
  $lnk = [IO.Path]::Combine([Environment]::GetFolderPath("Startup"), "LTMGH Word watcher.lnk")
  if (Test-Path -LiteralPath $lnk) { Write-Host "[ OK ]  It starts with Windows" } else { $bad++; Write-Host "[ !! ]  It will not start with Windows. Run 'Set up.cmd' again." }
  # asked without this PC's name, so that a check does not count as a sign of life from the watcher
  try { $a = Call @{ url = $cfg.url; plain = $cfg.plain; pc = "" } "wordKnown" @{ shas = @() }; if (-not $a.ok) { throw $a.error }; Write-Host "[ OK ]  The registry answers and accepts the key" } catch { $bad++; Write-Host "[ !! ]  The registry does not answer: $($_.Exception.Message)" }
  $done = @{}
  foreach ($folder in $cfg.folders) {
    if (-not (Test-Path -LiteralPath $folder)) { $bad++; Write-Host "[ !! ]  Folder not found: $folder"; continue }
    Write-Host "[ OK ]  Watching $folder"
    foreach ($f in @(Get-ChildItem -LiteralPath $folder -Recurse -File -Filter "*.docx" -ErrorAction SilentlyContinue)) {
      if ($done[$f.FullName] -or $f.Name.StartsWith('~$') -or $f.LastWriteTime -lt $since) { continue }
      $done[$f.FullName] = 1; $have++
      $mark = "" + $f.LastWriteTimeUtc.Ticks + "|" + $f.Length
      if (-not ([string]$seen[$f.FullName]).StartsWith($mark)) { $wait++ }
    }
  }
  Write-Host "`nWord files saved since set-up ($($since.ToString('dd/MM/yyyy HH:mm'))): $have. Still to be looked at: $wait."
  if ($wait) { Write-Host "  A file is looked at about 5 minutes after it is saved and closed in Word." }
  if ($script:info.refused) { $bad++; Write-Host "[ !! ]  The registry refused $($script:info.refused) of them; see the log." }
  $log = @(); try { $log = @([IO.File]::ReadAllLines($LogFile, $Utf8)) } catch {}
  $out = @($log | Where-Object { $_ -match "  Sent: " })
  if ($out.Count) { Write-Host "Reports sent: $($out.Count). The last ones:"; $out | Select-Object -Last 5 | ForEach-Object { Write-Host "  $_" } } else { Write-Host "No corrected report has been sent yet." }
  if ($log.Count -and $log[-1] -match "Will try again") { Write-Host "Last trouble: $($log[-1])" }
  if ($bad) { Write-Host "`nNOT RIGHT: see the lines marked [ !! ]." ; exit 2 }
  Write-Host "`nYES, it is working."; exit 0
}
if ($Setup) {
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  Write-Host "LTMGH Word watcher`n"
  $url = (Read-Host "Registry address (the web-app URL from the app's Settings)").Trim()
  if ($url -notmatch "^https://script\.google\.com/.+/exec$") { Write-Host "That is not the address: it starts with https://script.google.com and ends with /exec"; exit 1 }
  $key = Read-Host "Edit key" -AsSecureString
  $pc = (Read-Host "Name of this PC, for example Typing PC 1 [$env:COMPUTERNAME]").Trim(); if (-not $pc) { $pc = $env:COMPUTERNAME }
  $def = @((Join-Path ([Environment]::GetFolderPath("UserProfile")) "Downloads"), [Environment]::GetFolderPath("Desktop"), [Environment]::GetFolderPath("MyDocuments")) | Where-Object { $_ }
  Write-Host "`nFolders watched (with the folders inside them):"; $def | ForEach-Object { Write-Host "  $_" }
  $more = (Read-Host "Other folders, for example D:\Reports (separate with ; or leave empty)").Split(";") | ForEach-Object { $_.Trim().Trim('"').Trim() } | Where-Object { $_ }
  foreach ($m in $more) { if (-not (Test-Path -LiteralPath $m -PathType Container)) { Write-Host "  Not found, left out: $m" } }
  $all = @(@($def) + @($more) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) } | Select-Object -Unique)
  if ($all.Count -eq 0) { Write-Host "`nNot set up: none of these folders was found on this PC."; exit 1 }
  Write-Host "`nThese $($all.Count) folders will be watched:"; $all | ForEach-Object { Write-Host "  $_" }
  $days = 0; [void][int]::TryParse((Read-Host "Also send reports corrected in the last how many days? [0]"), [ref]$days)
  $cfg = @{ url = $url; key = (ConvertFrom-SecureString $key); pc = $pc; folders = $all; since = (Get-Date).AddDays(-[Math]::Abs($days)).ToString("yyyy-MM-dd HH:mm:ss", [Globalization.CultureInfo]::InvariantCulture); quietMinutes = 5 }
  $test = @{ url = $url; plain = (New-Object System.Net.NetworkCredential("", $key)).Password; pc = $pc }
  try { $a = Call $test "wordKnown" @{ shas = @() }; if (-not $a.ok) { throw $a.error } } catch { Write-Host "`nNot set up. The registry said: $($_.Exception.Message)"; exit 1 }
  StopOld
  SaveText $CfgFile (ConvertTo-Json $cfg)
  $me = Join-Path $Dir "WordWatcher.ps1"
  if ($PSCommandPath -ne $me) { Copy-Item -LiteralPath $PSCommandPath -Destination $me -Force }
  $args2 = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$me`""
  $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath("Startup")) "LTMGH Word watcher.lnk"))
  $lnk.TargetPath = "powershell.exe"; $lnk.Arguments = $args2; $lnk.WindowStyle = 7; $lnk.Save()
  Start-Process powershell.exe -ArgumentList $args2 -WindowStyle Hidden
  Write-Host "`nReady. Corrected reports are sent a few minutes after they are saved and closed in Word.`nWhat was sent is listed in $LogFile"
  exit 0
}
try { $cfg = LoadCfg } catch { Log $_.Exception.Message; exit 1 }
$seen = LoadState
if ($Once) { try { $n = Pass $cfg $seen; Log "$n sent" ; exit 0 } catch { Log ("Will try again: " + $_.Exception.Message); exit 2 } }
$mutex = New-Object Threading.Mutex($false, "Local\LTMGHWordWatcher")
try { if (-not $mutex.WaitOne(0)) { exit 0 } } catch [Threading.AbandonedMutexException] {}
[IO.File]::WriteAllText($PidFile, "$PID"); Log "Started"
$last = ""
while ($true) {
  $wait = 120
  try { [void](Pass $cfg $seen); if ($last) { Log "Working again"; $last = "" } }
  catch { $m = $_.Exception.Message; if ($m -ne $last) { Log ("Will try again: " + $m); $last = $m }; $wait = 300 }
  Start-Sleep -Seconds $wait
}
