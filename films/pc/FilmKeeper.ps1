# LTMGH cath reports: keeps the Cath lab PC's films.
# Copies each finished case to the hard drive, checks the copy, and sends a small video of each run to the registry.
# Windows PowerShell 5.1, no administrator rights; ffmpeg.exe lies beside this file. See READ ME.txt.
#   -Setup      ask what is needed, then start with Windows   (-Url, -Source, -Drive answer the questions beforehand)
#               -CopyOnly: copies to the hard drive only, no videos are made or sent; set up again without it to send them
#               (copy only needs no registry address)
#   -Remove     stop, and no longer start with Windows
#   -Check      say whether it is working, and start it again if it is not running
#   -Once       one pass, then end (for testing); -Only NAME takes that one case folder
# The films on this PC are only ever read. Nothing on this PC or on the hard drive is deleted, moved, renamed or overwritten.
param([switch]$Setup, [switch]$Remove, [switch]$Check, [switch]$Once, [switch]$CopyOnly, [string]$Url = "", [string]$Source = "", [string]$Drive = "", [string]$Only = "", [string]$Home2 = "")
$ErrorActionPreference = "Stop"
$Version = 1
$Dir = if ($Home2) { $Home2 } else { Join-Path $env:LOCALAPPDATA "LTMGH Film keeper" }
$CfgFile = Join-Path $Dir "settings.json"; $StateFile = Join-Path $Dir "done.json"; $LogFile = Join-Path $Dir "log.txt"; $PidFile = Join-Path $Dir "running.txt"
$Marker = "LTMGH film drive.txt"; $Top = "LTMGH cath films"
$Utf8 = New-Object System.Text.UTF8Encoding($false); $Inv = [Globalization.CultureInfo]::InvariantCulture
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

# C# 5 only: Windows PowerShell 5.1 compiles it with the compiler that is part of Windows
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.IO; using System.Runtime.InteropServices; using System.Security.Cryptography; using System.Text;
public static class FilmTool {
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern bool SetPriorityClass(IntPtr h, uint c);
  // lowest priority for the processor and the disk: the angiography programs go first
  public static void Quiet() { try { SetPriorityClass(GetCurrentProcess(), 0x00100000); } catch { } }
  static FileStream Open(string p) { return new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16, FileOptions.SequentialScan); }
  static string Hex(byte[] b) { return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant(); }
  public static string Sha256(string p) { using (var f = Open(p)) using (var h = SHA256.Create()) return Hex(h.ComputeHash(f)); }
  public static string Id(string s) { using (var h = SHA1.Create()) return Hex(h.ComputeHash(Encoding.UTF8.GetBytes(s))).Substring(0, 20); }
  // copy to a name that does not exist yet, read the copy back, and only then give it its name
  public static string Copy(string from, string to) {
    string part = to + ".part"; byte[] buf = new byte[1 << 20]; string a;
    using (var h = SHA256.Create()) {
      using (var i = Open(from)) using (var o = new FileStream(part, FileMode.Create, FileAccess.Write, FileShare.None)) {
        int n; while ((n = i.Read(buf, 0, buf.Length)) > 0) { h.TransformBlock(buf, 0, n, null, 0); o.Write(buf, 0, n); }
        h.TransformFinalBlock(buf, 0, 0); o.Flush(true);
      }
      a = Hex(h.Hash);
    }
    if (Sha256(part) != a) throw new IOException("the copy on the hard drive differs from the film: " + Path.GetFileName(from));
    File.SetLastWriteTimeUtc(part, File.GetLastWriteTimeUtc(from));
    File.Move(part, to);                                  // fails when the name is taken: nothing is overwritten
    return a;
  }
  static ushort U2(BinaryReader r) { return r.ReadUInt16(); }
  static bool LongVr(string v) { return v == "OB" || v == "OW" || v == "OF" || v == "OD" || v == "OL" || v == "SQ" || v == "UT" || v == "UN" || v == "UC" || v == "UR"; }
  static void SkipItems(BinaryReader r, bool expl) {      // a sequence of undefined length
    Stream s = r.BaseStream;
    while (true) {
      ushort g = U2(r), e = U2(r); uint len = r.ReadUInt32();
      if (g != 0xFFFE) throw new InvalidDataException("bad sequence");
      if (e == 0xE0DD) return;
      if (len != 0xFFFFFFFF) { Skip(s, len); continue; }
      while (true) {
        ushort g2 = U2(r), e2 = U2(r);
        if (g2 == 0xFFFE) { r.ReadUInt32(); break; }
        string vr; uint l2 = Length(r, expl, out vr);
        if (l2 == 0xFFFFFFFF) SkipItems(r, expl); else Skip(s, l2);
      }
    }
  }
  static void Skip(Stream s, uint n) { if (s.Position + n > s.Length) throw new EndOfStreamException("the file is not complete"); s.Seek(n, SeekOrigin.Current); }
  static uint Length(BinaryReader r, bool expl, out string vr) {
    vr = ""; if (!expl) return r.ReadUInt32();
    vr = Encoding.ASCII.GetString(r.ReadBytes(2));
    if (LongVr(vr)) { U2(r); return r.ReadUInt32(); }
    return U2(r);
  }
  // the header as "ggggeeee" -> text; null when it is not a DICOM file. pix = where the frames begin (0 = none)
  static Dictionary<string, string> Head(FileStream f, out long pix, out uint pixLen) {
    pix = 0; pixLen = 0; var d = new Dictionary<string, string>(); var r = new BinaryReader(f);
    if (f.Length < 200) return null;
    f.Position = 128; if (Encoding.ASCII.GetString(r.ReadBytes(4)) != "DICM") return null;
    bool expl = true, meta = true;
    while (f.Position + 8 <= f.Length) {
      long at = f.Position; ushort g = U2(r), e = U2(r);
      if (meta && g != 2) { meta = false; string t; d.TryGetValue("00020010", out t); if (t == "1.2.840.10008.1.2") expl = false; if (t == "1.2.840.10008.1.2.2" || t == "1.2.840.10008.1.2.1.99") return d; f.Position = at; continue; }
      string vr; uint len = Length(r, expl, out vr);
      if (g == 0x7FE0 && e == 0x0010) { pix = f.Position; pixLen = len; break; }
      if (len == 0xFFFFFFFF) { SkipItems(r, expl); continue; }
      if (len <= 1024 && vr != "SQ" && vr != "OB" && vr != "OW" && vr != "UN" && f.Position + len <= f.Length) {
        byte[] b = r.ReadBytes((int)len); string v;
        if ((vr == "US" || !expl && g == 0x28 && (e == 2 || e == 0x10 || e == 0x11 || e == 0x100)) && len == 2) v = BitConverter.ToUInt16(b, 0).ToString();
        else v = Encoding.GetEncoding("iso-8859-1").GetString(b).Trim('\0', ' ');
        d[g.ToString("x4") + e.ToString("x4")] = v;
      } else Skip(f, len);
    }
    return d;
  }
  public static Dictionary<string, string> Read(string p) { using (var f = Open(p)) { long x; uint n; var d = Head(f, out x, out n); if (d != null) d["pixels"] = x > 0 ? "1" : ""; return d; } }
  // the frames, as they are, into ffmpeg; it writes a small H.264 video without any patient detail
  public static string Video(string film, string ffmpeg, string mp4, string fps, int crf) {
    using (var f = Open(film)) {
      long pix; uint len; var d = Head(f, out pix, out len);
      string ts = d["00020010"]; bool enc = len == 0xFFFFFFFF;
      string input;
      if (enc) {
        if (!ts.StartsWith("1.2.840.10008.1.2.4.5") && ts != "1.2.840.10008.1.2.4.70") return "a kind of film this program cannot read (" + ts + ")";
        input = "-f mjpeg -framerate " + fps + " -i pipe:0";
      } else {
        if (d["00280100"] != "8" || (d.ContainsKey("00280002") && d["00280002"] != "1")) return "a kind of film this program cannot read";
        input = "-f rawvideo -pix_fmt gray -s " + d["00280011"] + "x" + d["00280010"] + " -framerate " + fps + " -i pipe:0";
      }
      string pi; d.TryGetValue("00280004", out pi);
      var ps = new ProcessStartInfo(ffmpeg, "-nostdin -v error -y -threads 1 " + input + " -map_metadata -1 -an -vf \"" + (pi == "MONOCHROME1" ? "negate," : "") + "scale=trunc(iw/2)*2:trunc(ih/2)*2:out_range=tv,format=yuv420p\" -c:v libx264 -threads 2 -preset medium -crf " + crf + " -g 15 -movflags +faststart \"" + mp4 + "\"");
      ps.UseShellExecute = false; ps.CreateNoWindow = true; ps.RedirectStandardInput = true; ps.RedirectStandardError = true;
      using (var p = Process.Start(ps)) {
        var err = new StringBuilder(); p.ErrorDataReceived += delegate(object o, DataReceivedEventArgs a) { if (a.Data != null && err.Length < 500) err.Append(a.Data + " "); }; p.BeginErrorReadLine();
        try { p.PriorityClass = ProcessPriorityClass.Idle; } catch { }
        try {
          Stream o = p.StandardInput.BaseStream; byte[] buf = new byte[1 << 16]; f.Position = pix; var r = new BinaryReader(f);
          if (enc) {
            bool first = true;
            while (true) { ushort g = U2(r), e = U2(r); uint n = r.ReadUInt32(); if (g != 0xFFFE || e == 0xE0DD) break; if (first) { first = false; Skip(f, n); continue; } Pipe(f, o, n, buf); }
          } else Pipe(f, o, len, buf);
          o.Flush(); p.StandardInput.Close();
        } catch (IOException x) { if (x is EndOfStreamException) { try { p.Kill(); } catch { } return "the film file is not complete"; } }
        if (!p.WaitForExit(1800000)) { try { p.Kill(); } catch { } return "the video took too long"; }
        p.WaitForExit();
        if (p.ExitCode != 0) return "ffmpeg: " + err;
      }
      return "";
    }
  }
  static void Pipe(Stream f, Stream o, long n, byte[] buf) { while (n > 0) { int k = f.Read(buf, 0, (int)Math.Min(n, buf.Length)); if (k <= 0) throw new EndOfStreamException(); o.Write(buf, 0, k); n -= k; } }
}
'@

function Log([string]$t) {
  try {
    if ((Test-Path -LiteralPath $LogFile) -and (Get-Item -LiteralPath $LogFile).Length -gt 2MB) { Move-Item -LiteralPath $LogFile -Destination ($LogFile + ".old") -Force }
    [IO.File]::AppendAllText($LogFile, (Get-Date).ToString("yyyy-MM-dd HH:mm:ss", $Inv) + "  " + $t + "`r`n", $Utf8)
  } catch {}
  if ($Once -or $Setup) { Write-Host $t }
}
function SaveText([string]$file, [string]$text) { $tmp = $file + ".new"; [IO.File]::WriteAllText($tmp, $text, $Utf8); Move-Item -LiteralPath $tmp -Destination $file -Force }
function Call($cfg, [string]$action, $more) {
  $b = @{ action = $action; token = $cfg.plain; pc = $cfg.pc }
  foreach ($k in $more.Keys) { $b[$k] = $more[$k] }
  $r = Invoke-WebRequest -Uri ($cfg.url + "?app=films") -Method Post -Body $Utf8.GetBytes((ConvertTo-Json $b -Depth 6 -Compress)) -ContentType "text/plain; charset=utf-8" -UseBasicParsing -TimeoutSec 300
  $t = $r.Content; if ($t -is [byte[]]) { $t = $Utf8.GetString($t) }
  try { $a = ConvertFrom-Json $t } catch { throw "the registry did not answer properly" }
  if (-not $a.ok) { throw "the registry said: $($a.error)" }
  return $a
}
function LoadCfg() {
  if (-not (Test-Path -LiteralPath $CfgFile)) { throw "not set up yet: double-click 'Set up.cmd'" }
  $c = ConvertFrom-Json ([IO.File]::ReadAllText($CfgFile, $Utf8))
  return @{ url = $c.url; plain = (New-Object System.Net.NetworkCredential("", (ConvertTo-SecureString $c.token))).Password; pc = $c.pc; source = $c.source; drive = $c.drive; quiet = [double]$c.quietMinutes; crf = [int]$c.crf; ffmpeg = $c.ffmpeg; roots = @($c.roots); copyOnly = [bool]$c.copyOnly }
}
function LoadState() {
  $h = @{}
  if (Test-Path -LiteralPath $StateFile) {
    try { (ConvertFrom-Json ([IO.File]::ReadAllText($StateFile, $Utf8))).PSObject.Properties | ForEach-Object { $h[$_.Name] = @{ copied = [string]$_.Value.copied; sent = [string]$_.Value.sent; tries = [int]$_.Value.tries; why = [string]$_.Value.why } } }
    catch { Log "The list of finished cases could not be read; every case is looked at again."; $h = @{} }
  }
  return $h
}
function Entry($state, $name) { if (-not $state.ContainsKey($name)) { $state[$name] = @{ copied = ""; sent = ""; tries = 0; why = "" } }; return $state[$name] }
# the hard drive is known by the file set-up put on it, whatever letter Windows gives it today
function FindDrive($cfg) {
  $roots = if ($cfg.roots.Count) { $cfg.roots } else { @([IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady } | ForEach-Object { $_.Name }) }
  foreach ($r in $roots) {
    $m = Join-Path (Join-Path $r $Top) $Marker
    try { if ([IO.File]::Exists($m) -and [IO.File]::ReadAllText($m).Contains($cfg.drive)) { return (Join-Path $r $Top) } } catch {}
  }
  return ""
}
function FreeGB([string]$path) { try { return [math]::Round((New-Object IO.DriveInfo([IO.Path]::GetPathRoot($path))).AvailableFreeSpace / 1GB, 1) } catch { return -1 } }
# every case folder: its files, and a mark that changes when a file is added
function Scan($cfg) {
  $list = New-Object Collections.ArrayList
  foreach ($d in [IO.Directory]::GetDirectories($cfg.source)) {
    try {
      $files = @((New-Object IO.DirectoryInfo($d)).GetFiles("*", [IO.SearchOption]::AllDirectories)); if (-not $files.Count) { continue }
      $bytes = 0L; $new = [datetime]::MinValue
      foreach ($f in $files) { $bytes += $f.Length; if ($f.LastWriteTimeUtc -gt $new) { $new = $f.LastWriteTimeUtc }; if ($f.CreationTimeUtc -gt $new -and $f.CreationTimeUtc -le [datetime]::UtcNow) { $new = $f.CreationTimeUtc } }
      [void]$list.Add(@{ name = [IO.Path]::GetFileName($d); path = $d; files = $files; bytes = $bytes; newest = $new; mark = "$($files.Count)|$bytes|$($new.Ticks)" })
    } catch { Log "Cannot look into $([IO.Path]::GetFileName($d)): $($_.Exception.Message)" }
  }
  return @($list | Sort-Object { $_.newest } -Descending)
}
function CopyCase($s, [string]$drive) {
  $year = $s.newest.ToString("yyyy", $Inv); if ($s.name -match "(20\d\d)(_\(?[A-Z].*)?$") { $year = $Matches[1] }
  $to = Join-Path (Join-Path $drive $year) $s.name; $sums = Join-Path $to "checksums.txt"
  [void][IO.Directory]::CreateDirectory($to)
  $known = @{}; if ([IO.File]::Exists($sums)) { foreach ($l in [IO.File]::ReadAllLines($sums, $Utf8)) { if ($l.Length -gt 66) { $known[$l.Substring(66)] = $l.Substring(0, 64) } } }
  $n = 0
  foreach ($f in $s.files) {
    $rel = $f.FullName.Substring($s.path.Length).TrimStart([char[]]"\/"); $dst = Join-Path $to $rel
    if ([IO.File]::Exists($dst)) {
      if ((New-Object IO.FileInfo($dst)).Length -eq $f.Length -and $known.ContainsKey($rel) -and [IO.File]::GetLastWriteTimeUtc($dst).ToString("yyyyMMddHHmm") -eq $f.LastWriteTimeUtc.ToString("yyyyMMddHHmm")) { continue }
      $h = [FilmTool]::Sha256($f.FullName)
      if ([FilmTool]::Sha256($dst) -eq $h) { if (-not $known.ContainsKey($rel)) { [IO.File]::AppendAllText($sums, "$h  $rel`r`n", $Utf8); $known[$rel] = $h }; continue }
      # the same name with other contents: both are kept
      $k = 2; do { $rel2 = "$rel ($k)"; $dst = Join-Path $to $rel2; $k++ } while ([IO.File]::Exists($dst) -and [FilmTool]::Sha256($dst) -ne $h)
      if ([IO.File]::Exists($dst)) { continue }
      $rel = $rel2
    }
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dst))
    $h = [FilmTool]::Copy($f.FullName, $dst); [IO.File]::AppendAllText($sums, "$h  $rel`r`n", $Utf8); $known[$rel] = $h; $n++
  }
  return $n
}
function Tag($d, $k) { $v = ""; if ($d.TryGetValue($k, [ref]$v)) { return $v }; return "" }
function Num($t) { $x = 0.0; if ([double]::TryParse([string]$t, [Globalization.NumberStyles]::Float, $Inv, [ref]$x)) { return $x }; return 0.0 }
# the case's details and its runs, from the films' own headers; one case folder can hold more than one study
function ReadCase($s) {
  $st = @{}
  foreach ($f in $s.files) {
    if ($f.Name -eq "DICOMDIR") { continue }
    $d = $null; try { $d = [FilmTool]::Read($f.FullName) } catch { if ($f.Length -gt 100KB) { throw "$($f.Name): $($_.Exception.Message)" } }
    if (-not $d) { continue }
    $uid = Tag $d "0020000d"; if (-not $uid) { continue }
    if (-not $st.ContainsKey($uid)) { $st[$uid] = @{ id = [FilmTool]::Id($uid); folder = $s.name; pid = (Tag $d "00100020"); name = (Tag $d "00100010"); age = (Tag $d "00101010"); sex = (Tag $d "00100040"); date = (Tag $d "00080020"); time = (Tag $d "00080030"); runs = (New-Object Collections.ArrayList); files = @{} } }
    $frames = [int](Num (Tag $d "00280008")); if (-not $d["pixels"] -or $frames -lt 2) { continue }
    $fps = Num (Tag $d "00082144"); if ($fps -le 0) { $fps = Num (Tag $d "00180040") }; if ($fps -le 0) { $ft = Num (Tag $d "00181063"); if ($ft -gt 0) { $fps = 1000 / $ft } }; if ($fps -le 0 -or $fps -gt 60) { $fps = 15 }
    $k = [FilmTool]::Id((Tag $d "00080018"))
    if ($st[$uid].files.ContainsKey($k)) { continue }
    $st[$uid].files[$k] = $f.FullName
    [void]$st[$uid].runs.Add(@{ k = $k; n = [int](Num (Tag $d "00200011")); t = (Tag $d "00080033"); d = (Tag $d "0008103e"); a = [math]::Round((Num (Tag $d "00181510"))); b = [math]::Round((Num (Tag $d "00181511"))); f = $frames; r = [math]::Round($fps, 2) })
  }
  return @($st.Values)
}
function SendCase($cfg, $s, [bool]$copied) {
  $sent = 0; $bad = ""
  foreach ($c in (ReadCase $s)) {
    $files = $c.files; $c.Remove("files"); $c.runs = @($c.runs | Sort-Object { $_.n }, { $_.t }); $c.mb = [math]::Round($s.bytes / 1MB, 1); $c.copied = $copied
    $a = Call $cfg "filmStudy" @{ study = $c }
    foreach ($k in @($a.need)) {
      if (-not $k) { continue }
      $run = @($c.runs | Where-Object { $_.k -eq $k })[0]; $mp4 = Join-Path $Dir "video.mp4"
      foreach ($crf in @($cfg.crf, ($cfg.crf + 6), ($cfg.crf + 12))) {        # a very long run is made smaller until it can be sent
        $e = [FilmTool]::Video($files[$k], $cfg.ffmpeg, $mp4, $run.r.ToString($Inv), $crf); if ($e) { break }
        if ((Get-Item -LiteralPath $mp4).Length -le 15MB) { break }
      }
      if ($e) { $bad = "run $($run.n): $e"; continue }                       # the case's other runs still go
      $bytes = [IO.File]::ReadAllBytes($mp4); if ($bytes.Length -gt 25MB) { $bad = "run $($run.n): the video is too big to send"; continue }
      [void](Call $cfg "filmVideo" @{ id = $c.id; k = $k; b64 = [Convert]::ToBase64String($bytes) }); $sent++
      [IO.File]::Delete($mp4)                                                # this program's own temporary video
    }
  }
  if ($bad) { throw $bad }
  return $sent
}
function Pass($cfg, $state) {
  if (-not [IO.Directory]::Exists($cfg.source)) { throw "the film folder $($cfg.source) was not found" }
  $all = @(Scan $cfg | Where-Object { -not $Only -or $_.name -eq $Only }); $now = [datetime]::UtcNow; $drive = FindDrive $cfg; $free = if ($drive) { FreeGB $drive } else { -1 }
  $full = $drive -and $free -ge 0 -and $free -lt 5
  $ready = @($all | Where-Object { ($now - $_.newest).TotalMinutes -ge $cfg.quiet })
  $receiving = $all.Count -and ($now - $all[0].newest).TotalMinutes -lt [math]::Min(10, $cfg.quiet)
  $toCopy = @($ready | Where-Object { (Entry $state $_.name).copied -ne $_.mark })
  $toSend = @($ready | Where-Object { (Entry $state $_.name).sent -ne $_.mark })
  $gone = @($state.Values | Where-Object { $_.tries -ge 3 }).Count
  $info = @{ v = $Version; cases = $all.Count; toCopy = $toCopy.Count; toSend = $toSend.Count; drive = $(if (-not $drive) { "absent" } elseif ($full) { "full" } else { "ok" }); freeGB = $free; failed = $gone; receiving = [bool]$receiving }
  $a = if ($cfg.url) { Call $cfg "filmPing" @{ info = $info } } else { @{ allowed = $true } }     # no address: copy only
  if (-not $a.allowed) { $script:Waiting = "allow"; Log "Waiting to be allowed in the app: Films page, code $($a.code)"; return $false }
  if ($receiving) { return $false }                                          # a case is coming in: keep out of the way
  $start = Get-Date
  # the hard drive first: it is the safe copy
  if ($drive -and -not $full) {
    foreach ($s in $toCopy) {
      $e = Entry $state $s.name
      if ((FreeGB $drive) -lt (5 + $s.bytes / 1GB)) { Log "The hard drive is nearly full. Copying has stopped."; break }
      try { $n = CopyCase $s $drive; $e.copied = $s.mark; if ($n) { Log "Copied and checked: $($s.name) ($n files)" } }
      catch { if (-not (FindDrive $cfg)) { Log "The hard drive went away while copying."; break }; Log "Not copied, will try again: $($s.name): $($_.Exception.Message)" }
      SaveState $state
      if (-not $Once -and ((Get-Date) - $start).TotalMinutes -gt 5) { return $true }
    }
  }
  if ($cfg.copyOnly) { return $false }
  if ($a.driveFull) { throw "Google Drive is nearly full: no more videos are sent" }
  foreach ($s in $toSend) {
    $e = Entry $state $s.name; if ($e.tries -ge 3 -and $e.why -eq $s.mark) { continue }
    try { $n = SendCase $cfg $s ($e.copied -eq $s.mark); $e.sent = $s.mark; $e.tries = 0; $e.why = ""; if ($n) { Log "Videos sent: $($s.name) ($n runs)" } }
    catch {
      $m = $_.Exception.Message
      if ($_.Exception -is [Net.WebException] -or $m -match "did not answer properly|not allowed|nearly full|HttpRequest|timed out|connect|remote server") { SaveState $state; throw }
      if ($e.why -ne $s.mark) { $e.tries = 0 }; $e.why = $s.mark; $e.tries++; Log "No video, try $($e.tries) of 3: $($s.name): $m"
    }
    SaveState $state
    if (-not $Once -and ((Get-Date) - $start).TotalMinutes -gt 5) { return $true }
  }
  return $false
}
function SaveState($state) { SaveText $StateFile (ConvertTo-Json $state -Depth 4 -Compress) }
function Running() { try { $id = [int][IO.File]::ReadAllText($PidFile); $p = Get-Process -Id $id; if ($p.ProcessName -match "powershell|pwsh") { return $p } } catch {}; return $null }
function StartIt() { Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $Dir 'FilmKeeper.ps1')`"" -WindowStyle Hidden }
function Shortcut() { return (Join-Path ([Environment]::GetFolderPath("Startup")) "LTMGH Film keeper.lnk") }

if ($Remove) {
  $p = Running; if ($p) { Stop-Process -Id $p.Id -Force }
  if (Test-Path -LiteralPath (Shortcut)) { Remove-Item -LiteralPath (Shortcut) }
  Write-Host "Stopped. It no longer starts with Windows. The films, the copies on the hard drive and the videos stay as they are."; exit 0
}
if ($Check) {
  $bad = 0
  try { $cfg = LoadCfg } catch { Write-Host "[ !! ]  $($_.Exception.Message)"; exit 2 }
  if (Running) { Write-Host "[ ok ]  The program is running." } else {
    Write-Host "[ !! ]  The program was not running. Starting it now."; StartIt; Start-Sleep 6; if (Running) { Write-Host "[ ok ]  It is running now." } else { $bad++; Write-Host "[ !! ]  It did not start." } }
  if ([IO.Directory]::Exists($cfg.source)) { Write-Host "[ ok ]  Films are read from $($cfg.source)" } else { $bad++; Write-Host "[ !! ]  The film folder $($cfg.source) was not found." }
  $d = FindDrive $cfg; if ($d) { Write-Host "[ ok ]  The hard drive is $d, $(FreeGB $d) GB free." } else { $bad++; Write-Host "[ !! ]  The hard drive is not connected. Films are not being copied." }
  if ($cfg.copyOnly) { Write-Host "[ ok ]  Set to copy only: no videos are made or sent." }
  if ($cfg.url) { try { $a = Call $cfg "filmPing" @{}; if ($a.allowed) { Write-Host "[ ok ]  The registry answers." } else { $bad++; Write-Host "[ !! ]  Not allowed yet. In the app open Films and allow the code $($a.code)" } } catch { $bad++; Write-Host "[ !! ]  $($_.Exception.Message)" } }
  $st = LoadState; Write-Host "`nCases copied to the hard drive: $(@($st.Values | Where-Object { $_.copied }).Count). Cases with videos: $(@($st.Values | Where-Object { $_.sent }).Count). Could not be made into videos: $(@($st.Values | Where-Object { $_.tries -ge 3 }).Count)."
  try { Write-Host "The last lines of the log:"; [IO.File]::ReadAllLines($LogFile, $Utf8) | Select-Object -Last 6 | ForEach-Object { Write-Host "  $_" } } catch {}
  if ($bad) { Write-Host "`nNOT RIGHT: see the lines marked [ !! ]."; exit 2 }
  Write-Host "`nYES, it is working."; exit 0
}
if ($Setup) {
  Write-Host "LTMGH Film keeper`n"
  if (-not $Url -and -not $CopyOnly) { $Url = Read-Host "Registry address (the web-app URL from the app's Settings)" }; $Url = $Url.Trim()
  if ($Url -and $Url -notmatch "^https://script\.google\.com/.+/exec$" -and -not $Home2) { Write-Host "That is not the address: it starts with https://script.google.com and ends with /exec"; exit 1 }
  if (-not $Source) { $Source = Read-Host "Film folder [D:\HCPImages_V5]"; if (-not $Source.Trim()) { $Source = "D:\HCPImages_V5" } }
  $Source = $Source.Trim().Trim('"').TrimEnd("\"); if (-not [IO.Directory]::Exists($Source)) { Write-Host "Not found: $Source"; exit 1 }
  if (-not $Drive) { $Drive = Read-Host "Letter of the hard drive, for example F" }; $Drive = $Drive.Trim()
  if ($Drive -match "^[A-Za-z]:?\\?$") { $Drive = $Drive.Substring(0, 1).ToUpper() + ":\" }
  if (-not [IO.Directory]::Exists($Drive)) { Write-Host "Not found: $Drive"; exit 1 }
  if ([IO.Path]::GetPathRoot($Source) -eq $Drive) { Write-Host "The films are on that drive themselves. Choose the other one."; exit 1 }
  $ff = Join-Path $Dir "ffmpeg.exe"; $src = Join-Path $PSScriptRoot "ffmpeg.exe"
  [void][IO.Directory]::CreateDirectory($Dir)
  if ($Home2 -and $env:FILM_FFMPEG) { $ff = $env:FILM_FFMPEG }
  elseif (Test-Path -LiteralPath $src) { if ($src -ne $ff) { Copy-Item -LiteralPath $src -Destination $ff -Force } }
  elseif (-not (Test-Path -LiteralPath $ff)) { Write-Host "ffmpeg.exe is missing. Unpack the whole zip first."; exit 1 }
  $old = $null; try { $old = LoadCfg } catch {}
  if ($old -and $old.url -eq $Url) { $plain = $old.plain } else { $b = New-Object byte[] 32; $g = [Security.Cryptography.RandomNumberGenerator]::Create(); $g.GetBytes($b); $plain = ([BitConverter]::ToString($b) -replace "-", "").ToLower() }
  $pc = $env:COMPUTERNAME; if (-not $pc) { $pc = "Cath lab PC" }
  if (-not $Url -and -not $CopyOnly) { Write-Host "No address given."; exit 1 }
  if (-not $Url) { $a = @{ allowed = $true } } else { try { $a = Call @{ url = $Url; plain = $plain; pc = $pc } "filmPing" @{} } catch { Write-Host "`nNot set up. $($_.Exception.Message)"; exit 1 } }
  $to = Join-Path $Drive $Top; $m = Join-Path $to $Marker
  if ([IO.File]::Exists($m)) { $id = [regex]::Match([IO.File]::ReadAllText($m), "[0-9a-f]{32}").Value } else { $id = [guid]::NewGuid().ToString("N"); [void][IO.Directory]::CreateDirectory($to); [IO.File]::WriteAllText($m, "Copies of the Cath lab's films, made by the LTMGH Film keeper. Keep this file: the program knows the drive by it.`r`n$id`r`n", $Utf8) }
  $roots = @(); if ($Home2) { $roots = @($Drive) }
  $p = Running; if ($p) { Stop-Process -Id $p.Id -Force }
  SaveText $CfgFile (ConvertTo-Json @{ url = $Url; token = (ConvertFrom-SecureString (ConvertTo-SecureString $plain -AsPlainText -Force)); pc = $pc; source = $Source; drive = $id; quietMinutes = 30; crf = 23; ffmpeg = $ff; roots = $roots; copyOnly = [bool]$CopyOnly })
  $me = Join-Path $Dir "FilmKeeper.ps1"; if ($PSCommandPath -ne $me) { Copy-Item -LiteralPath $PSCommandPath -Destination $me -Force }
  Write-Host "`nHard drive: $to, $(FreeGB $to) GB free."
  if (-not $Home2) {
    $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Shortcut)); $lnk.TargetPath = "powershell.exe"; $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$me`""; $lnk.WindowStyle = 7; $lnk.Save()
    StartIt
  }
  if ($a.allowed) { Write-Host "Ready." } else { Write-Host "One step is left. In the app open Films and press Allow beside this PC, if the code there is  $($a.code)" }
  exit 0
}

try { $cfg = LoadCfg } catch { Log $_.Exception.Message; exit 1 }
$state = LoadState
if ($Once) { try { [void](Pass $cfg $state); exit 0 } catch { Log ("Will try again: " + $_.Exception.Message); exit 2 } }
$mutex = New-Object Threading.Mutex($false, "Local\LTMGHFilmKeeper")
try { if (-not $mutex.WaitOne(0)) { exit 0 } } catch [Threading.AbandonedMutexException] {}
[FilmTool]::Quiet()
[IO.File]::WriteAllText($PidFile, "$PID"); Log "Started"
$last = ""
while ($true) {
  $wait = 300; $script:Waiting = ""
  try { if (Pass $cfg $state) { $wait = 2 } elseif ($script:Waiting) { $wait = 60 }; if ($last) { Log "Working again"; $last = "" } }
  catch { $m = $_.Exception.Message; if ($m -ne $last) { Log ("Will try again: " + $m); $last = $m }; $wait = 600 }
  Start-Sleep -Seconds $wait
}
