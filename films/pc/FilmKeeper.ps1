# LTMGH cath reports: keeps the Cath lab PC's films.
# Copies each finished case to the hard drive, checks the copy, and lists the case in the registry.
# When someone opens a case in the app, sends a small video of each run; the newest cases are sent without asking.
# Windows PowerShell 5.1, no administrator rights; ffmpeg.exe lies beside this file. See READ ME.txt.
#   -Setup      ask what is needed, then start with Windows   (-Url, -Source, -Drive answer the questions beforehand)
#               -CopyOnly: copies to the hard drive only, no videos are made or sent; set up again without it to send them
#               (copy only needs no registry address)
#   -Remove     stop, and no longer start with Windows
#   -Check      say whether it is working, and start it again if it is not running
#   -Older      "folder;folder": list the older films that lie in other folders of the hard drive, so that the app can open them too.
#               Reads their headers once (it can take a while) and keeps a list beside the settings; the running program takes it from there
#   -Backup     make the viewer's backup now, then end
#   -Once       one pass, then end (for testing); -Only NAME takes that one case folder
# Every night it also backs up the film viewer's database and program folder to the hard drive, and every hour it looks for
# disk errors and sudden stops in Windows' own log; the app shows them. Both only read this PC.
# The films on this PC are only ever read. Nothing on this PC or on the hard drive is deleted, moved, renamed or overwritten.
param([switch]$Setup, [switch]$Remove, [switch]$Check, [switch]$Once, [switch]$Backup, [switch]$CopyOnly, [string]$Url = "", [string]$Source = "", [string]$Drive = "", [string]$Only = "", [string]$Older = "", [string]$Home2 = "")
$ErrorActionPreference = "Stop"
$Version = 9
$Dir = if ($Home2) { $Home2 } else { Join-Path $env:LOCALAPPDATA "LTMGH Film keeper" }
$CfgFile = Join-Path $Dir "settings.json"; $StateFile = Join-Path $Dir "done.json"; $LogFile = Join-Path $Dir "log.txt"; $PidFile = Join-Path $Dir "running.txt"; $GuardFile = Join-Path $Dir "guard.json"; $OlderFile = Join-Path $Dir "older.json"
$Marker = "LTMGH film drive.txt"; $Top = "LTMGH cath films"
$Utf8 = New-Object System.Text.UTF8Encoding($false); $Inv = [Globalization.CultureInfo]::InvariantCulture
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

# C# 5 only: Windows PowerShell 5.1 compiles it with the compiler that is part of Windows
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.IO; using System.Runtime.InteropServices; using System.Security.Cryptography; using System.Text; using Microsoft.Win32.SafeHandles;
public static class FilmTool {
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern bool SetPriorityClass(IntPtr h, uint c);
  // lowest priority for the processor and the disk: the angiography programs go first
  [DllImport("ntdll.dll")] static extern int NtSetInformationProcess(IntPtr h, int what, ref int value, int size);
  // lowest processor priority, low disk priority. Not Windows' background mode: that holds the program at 32 MB of memory, and every round began minutes late
  public static int Quiet() { int low = 1, r = -1; try { SetPriorityClass(GetCurrentProcess(), 0x40); r = NtSetInformationProcess(GetCurrentProcess(), 33, ref low, 4); } catch { } return r; }
  // a disk's own health figures, and which disk a letter is on; opened without any right to read or write the disk itself
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern SafeFileHandle CreateFile(string n, uint a, uint s, IntPtr p, uint c, uint f, IntPtr t);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool DeviceIoControl(SafeFileHandle h, uint c, IntPtr i, int il, byte[] o, int ol, out int r, IntPtr v);
  static byte[] Ask(string dev, uint code, int size) { using (var h = CreateFile(dev, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) { if (h.IsInvalid) return null; var b = new byte[size]; int n; return DeviceIoControl(h, code, IntPtr.Zero, 0, b, size, out n, IntPtr.Zero) ? b : null; } }
  public static int DiskOf(string letter) { try { var b = Ask(@"\\.\" + letter.Substring(0, 1) + ":", 0x2D1080, 12); return b == null ? -1 : BitConverter.ToInt32(b, 4); } catch { return -1; } }
  // damaged blocks the disk has replaced with spares; -1 when the disk does not say
  public static long Spared(int disk) {
    try { var b = Ask(@"\\.\PhysicalDrive" + disk, 0x2D1100, 516); if (b == null) return -1; for (int i = 0; i < 30; i++) { int at = 6 + 12 * i; if (b[at] == 5) return BitConverter.ToUInt32(b, at + 5); } } catch { }
    return -1;
  }
  static FileStream Open(string p) { return new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 16, FileOptions.SequentialScan); }
  static string Hex(byte[] b) { return BitConverter.ToString(b).Replace("-", "").ToLowerInvariant(); }
  // is nobody writing this file any more? (a case is taken only when its newest file is closed)
  public static bool Closed(string p) { try { using (new FileStream(p, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete)) { return true; } } catch (IOException) { return false; } catch { return true; } }
  // Windows tells when something new comes into the film folder, so that nothing has to be searched
  static FileSystemWatcher eye; static long came;
  static void Came() { System.Threading.Interlocked.Exchange(ref came, DateTime.UtcNow.Ticks); }
  public static long Seen() { return System.Threading.Interlocked.Read(ref came); }
  public static bool Watch(string dir) {
    try {
      eye = new FileSystemWatcher(dir); eye.IncludeSubdirectories = true; eye.InternalBufferSize = 65536; eye.NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite | NotifyFilters.Size;
      eye.Created += delegate { Came(); }; eye.Changed += delegate { Came(); }; eye.Renamed += delegate { Came(); }; eye.Error += delegate { Came(); };
      eye.EnableRaisingEvents = true; return true;
    } catch { return false; }
  }
  // how much is in a folder and when it last changed
  public static long[] Mark(FileInfo[] files) {
    long bytes = 0; DateTime last = DateTime.MinValue, now = DateTime.UtcNow;
    foreach (FileInfo f in files) { bytes += f.Length; if (f.LastWriteTimeUtc > last) last = f.LastWriteTimeUtc; if (f.CreationTimeUtc > last && f.CreationTimeUtc <= now) last = f.CreationTimeUtc; }
    return new long[] { bytes, last.Ticks };
  }
  // a call whose answer nobody waits for: the registry goes on matching films while this program looks for opened cases. One at a time
#pragma warning disable
  static int sending;
  public static bool Send(string url, string body) {
    if (System.Threading.Interlocked.CompareExchange(ref sending, 1, 0) != 0) return false;
    var t = new System.Threading.Thread(delegate() {
      try {
        var q = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(url); q.Method = "POST"; q.ContentType = "text/plain; charset=utf-8"; q.Timeout = 360000; q.ReadWriteTimeout = 360000;
        var b = Encoding.UTF8.GetBytes(body); q.ContentLength = b.Length; using (var s = q.GetRequestStream()) s.Write(b, 0, b.Length);
        using (q.GetResponse()) { }
      } catch (Exception) { } finally { System.Threading.Interlocked.Exchange(ref sending, 0); }
    }); t.IsBackground = true; t.Start(); return true;
  }
  public static bool Sending() { return System.Threading.Thread.VolatileRead(ref sending) != 0; }
#pragma warning restore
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
    bool expl = true, meta = true;
    f.Position = 128; if (Encoding.ASCII.GetString(r.ReadBytes(4)) != "DICM") {
      // as an archive keeps a film it was sent: without the first 132 bytes, often without the part that names the transfer syntax
      f.Position = 0; ushort g0 = U2(r), e0 = U2(r); byte a = r.ReadByte(), b0 = r.ReadByte(); bool vr0 = a >= 65 && a <= 90 && b0 >= 65 && b0 <= 90;
      if (!(g0 == 2 && e0 <= 1 && vr0) && !(g0 == 8 && e0 <= 0x18)) return null;
      if (g0 == 8) { meta = false; expl = vr0; }
      f.Position = 0; d["bare"] = "1";
    }
    while (f.Position + 8 <= f.Length) {
      long at = f.Position; ushort g = U2(r), e = U2(r);
      if (meta && g != 2) { meta = false; string t; d.TryGetValue("00020010", out t); if (t == "1.2.840.10008.1.2") expl = false; if (t == "1.2.840.10008.1.2.2" || t == "1.2.840.10008.1.2.1.99") return d; f.Position = at; continue; }
      string vr; uint len = Length(r, expl, out vr);
      if (g == 0x7FE0 && e == 0x0010) { pix = f.Position; pixLen = len; break; }
      if (len == 0xFFFFFFFF) { SkipItems(r, expl); continue; }
      if (len <= 1024 && vr != "SQ" && vr != "OB" && vr != "OW" && vr != "UN" && f.Position + len <= f.Length) {
        byte[] b = r.ReadBytes((int)len); string v;
        if ((vr == "US" || !expl && g == 0x28 && (e == 2 || e == 0x10 || e == 0x11 || e >= 0x100 && e <= 0x103)) && len == 2) v = BitConverter.ToUInt16(b, 0).ToString();
        else v = Encoding.GetEncoding("iso-8859-1").GetString(b).Trim('\0', ' ');
        d[g.ToString("x4") + e.ToString("x4")] = v;
      } else Skip(f, len);
    }
    return d;
  }
  public static Dictionary<string, string> Read(string p) { using (var f = Open(p)) { long x; uint n; var d = Head(f, out x, out n); if (d != null) d["pixels"] = x > 0 ? "1" : ""; return d; } }
  static string F(double v) { return v.ToString("0.####", System.Globalization.CultureInfo.InvariantCulture); }
  static double One(Dictionary<string, string> d, string k, double none) { string v; double x; if (!d.TryGetValue(k, out v)) return none; return double.TryParse(v.Split('\\')[0].Trim(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out x) ? x : none; }
  // a film that does not say how it is packed: does its first picture begin as a JPEG?
  static bool Jpeg(FileStream f, long pix) { f.Position = pix; var r = new BinaryReader(f); if (U2(r) != 0xFFFE) return false; U2(r); Skip(f, r.ReadUInt32()); if (U2(r) != 0xFFFE) return false; U2(r); r.ReadUInt32(); return r.ReadByte() == 0xFF && r.ReadByte() == 0xD8; }
  // the frames, as they are, into ffmpeg; it writes a small H.264 video without any patient detail
  public static string Video(string film, string ffmpeg, string mp4, string fps, int crf, bool now) {
    using (var f = Open(film)) {
      long pix; uint len; var d = Head(f, out pix, out len);
      string ts; if (!d.TryGetValue("00020010", out ts)) ts = ""; bool enc = len == 0xFFFFFFFF;
      string input, tone = ""; int all, used; string bits; if (!d.TryGetValue("00280100", out bits) || !int.TryParse(bits, out all)) all = 8; if (!d.TryGetValue("00280101", out bits) || !int.TryParse(bits, out used) || used < 1 || used > all) used = all;
      if (all == 16 && used > 8) {                        // more than 256 shades of grey: the part the film itself says to show, else all of it
        string sg; if (d.TryGetValue("00280103", out sg) && sg == "1") return "a kind of film this program cannot read (signed)";
        double c = One(d, "00281050", 0), w = One(d, "00281051", 0), k = One(d, "00281053", 1), o0 = One(d, "00281052", 0), lo = 0, hi = Math.Pow(2, used) - 1; if (k == 0) k = 1;
        if (w > 1) { double x = (c - w / 2 - o0) / k, y = (c + w / 2 - o0) / k; if (y > 0 && x < hi && y > x) { lo = x; hi = y; } }
        if (enc) { double m = Math.Pow(2, 16 - used); lo *= m; hi *= m; }         // ffmpeg gives a JPEG's shades at the top of the 16 bits
        tone = "lut=y='clip((val-(" + F(lo) + "))*65535/" + F(hi - lo) + ",0,65535)',format=gray,";
      }
      if (enc) {
        if (ts == "" ? !Jpeg(f, pix) : !ts.StartsWith("1.2.840.10008.1.2.4.5") && ts != "1.2.840.10008.1.2.4.70") return "a kind of film this program cannot read (" + ts + ")";
        input = "-f mjpeg -framerate " + fps + " -i pipe:0";
      } else {
        if (all != 8 && all != 16 || (d.ContainsKey("00280002") && d["00280002"] != "1")) return "a kind of film this program cannot read";
        input = "-f rawvideo -pix_fmt " + (all == 16 ? "gray16le" : "gray") + " -s " + d["00280011"] + "x" + d["00280010"] + " -framerate " + fps + " -i pipe:0";
      }
      string pi; d.TryGetValue("00280004", out pi);
      var ps = new ProcessStartInfo(ffmpeg, "-nostdin -v error -y -threads 1 " + input + " -map_metadata -1 -an -vf \"" + tone + (pi == "MONOCHROME1" ? "negate," : "") + "scale=trunc(iw/2)*2:trunc(ih/2)*2:out_range=tv,format=yuv420p\" -c:v libx264 -threads 2 -preset medium -crf " + crf + " -g 15 -movflags +faststart \"" + mp4 + "\"");
      ps.UseShellExecute = false; ps.CreateNoWindow = true; ps.RedirectStandardInput = true; ps.RedirectStandardError = true;
      using (var p = Process.Start(ps)) {
        var err = new StringBuilder(); p.ErrorDataReceived += delegate(object o, DataReceivedEventArgs a) { if (a.Data != null && err.Length < 500) err.Append(a.Data + " "); }; p.BeginErrorReadLine();
        try { p.PriorityClass = now ? ProcessPriorityClass.BelowNormal : ProcessPriorityClass.Idle; } catch { }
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
  if ($Once -or $Setup -or $Backup -or $Older) { Write-Host $t }
}
function SaveText([string]$file, [string]$text) { $tmp = $file + ".new"; [IO.File]::WriteAllText($tmp, $text, $Utf8); Move-Item -LiteralPath $tmp -Destination $file -Force }
function Call($cfg, [string]$action, $more) {
  $b = @{ action = $action; token = $cfg.plain; pc = $cfg.pc }
  foreach ($k in $more.Keys) { $b[$k] = $more[$k] }
  $r = Invoke-WebRequest -Uri ($cfg.url + "?app=films") -Method Post -Body $Utf8.GetBytes((ConvertTo-Json $b -Depth 8 -Compress)) -ContentType "text/plain; charset=utf-8" -UseBasicParsing -TimeoutSec $(if ($action -eq "filmPoll") { 45 } elseif ($action -eq "filmPing") { 90 } else { 300 })
  $t = $r.Content; if ($t -is [byte[]]) { $t = $Utf8.GetString($t) }
  try { $a = ConvertFrom-Json $t } catch { throw "the registry did not answer properly" }
  if (-not $a.ok) { throw "the registry said: $($a.error)" }
  return $a
}
function LoadCfg() {
  if (-not (Test-Path -LiteralPath $CfgFile)) { throw "not set up yet: double-click 'Set up.cmd'" }
  $c = ConvertFrom-Json ([IO.File]::ReadAllText($CfgFile, $Utf8))
  return @{ url = $c.url; plain = (New-Object System.Net.NetworkCredential("", (ConvertTo-SecureString $c.token))).Password; pc = $c.pc; source = $c.source; drive = $c.drive; quiet = [double]$c.quietMinutes; crf = [int]$c.crf; ffmpeg = $c.ffmpeg; roots = @($c.roots); copyOnly = [bool]$c.copyOnly; sql = [string]$c.sql; db = [string]$c.db; viewer = [string]$c.viewer }
}
function LoadState() {
  $h = @{}
  if (Test-Path -LiteralPath $StateFile) {
    try { (ConvertFrom-Json ([IO.File]::ReadAllText($StateFile, $Utf8))).PSObject.Properties | ForEach-Object { $h[$_.Name] = @{ copied = [string]$_.Value.copied; listed = [string]$_.Value.listed } } }
    catch { Log "The list of finished cases could not be read; every case is looked at again."; $h = @{} }
  }
  return $h
}
function Entry($state, $name) { if (-not $state.ContainsKey($name)) { $state[$name] = @{ copied = ""; listed = "" } }; return $state[$name] }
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
  $n = 0
  foreach ($d in [IO.Directory]::GetDirectories($cfg.source)) {
    $n++; if ($n % 25 -eq 0) { Tend }                                         # someone may be waiting
    try {
      $files = @((New-Object IO.DirectoryInfo($d)).GetFiles("*", [IO.SearchOption]::AllDirectories)); if (-not $files.Count) { continue }
      $m = [FilmTool]::Mark($files); $bytes = $m[0]; $new = New-Object DateTime($m[1], [DateTimeKind]::Utc)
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
    $h = [FilmTool]::Copy($f.FullName, $dst); [IO.File]::AppendAllText($sums, "$h  $rel`r`n", $Utf8); $known[$rel] = $h; $n++; Tend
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
    $d = $null; try { $d = [FilmTool]::Read($f.FullName) } catch { if ($f.Length -gt 100KB -and -not $s.many) { throw "$($f.Name): $($_.Exception.Message)" } }
    if (-not $d) { continue }
    $uid = Tag $d "0020000d"; if (-not $uid) { continue }
    if (-not $st.ContainsKey($uid)) { $st[$uid] = @{ id = [FilmTool]::Id($uid); folder = $s.name; pid = (Tag $d "00100020"); name = (Tag $d "00100010"); age = (Tag $d "00101010"); sex = (Tag $d "00100040"); date = (Tag $d "00080020"); time = (Tag $d "00080030"); runs = (New-Object Collections.ArrayList); files = @{}; uid = $uid; mod = (Tag $d "00080060") } }
    $frames = [int](Num (Tag $d "00280008")); if (-not $d["pixels"] -or $frames -lt 2) { continue }
    $fps = Num (Tag $d "00082144"); if ($fps -le 0) { $fps = Num (Tag $d "00180040") }; if ($fps -le 0) { $ft = Num (Tag $d "00181063"); if ($ft -gt 0) { $fps = 1000 / $ft } }; if ($fps -le 0 -or $fps -gt 60) { $fps = 15 }
    $k = [FilmTool]::Id((Tag $d "00080018"))
    if ($st[$uid].files.ContainsKey($k)) { continue }
    $st[$uid].files[$k] = $f.FullName
    [void]$st[$uid].runs.Add(@{ k = $k; n = [int](Num (Tag $d "00200011")); t = (Tag $d "00080033"); d = (Tag $d "0008103e"); same = "$(Tag $d '0020000e')|$(Tag $d '00200013')|$frames"; size = (Num (Tag $d "00280010")) * (Num (Tag $d "00280011")); a = [math]::Round((Num (Tag $d "00181510"))); b = [math]::Round((Num (Tag $d "00181511"))); f = $frames; r = [math]::Round($fps, 2) })
  }
  # some cases come with every shoot in two sizes (1024 and 512): the same shoot, so only the larger one is shown. Both files are copied to the hard drive
  foreach ($c in $st.Values) {
    $big = @{}; foreach ($x in $c.runs) { if ($x.same -match '^[^|]+\|[^|]+\|' -and (-not $big.ContainsKey($x.same) -or $x.size -gt $big[$x.same])) { $big[$x.same] = $x.size } }
    $c.skip = @($c.runs | Where-Object { $big.ContainsKey($_.same) -and $_.size -lt $big[$_.same] } | ForEach-Object { $_.k })
  }
  return @($st.Values)
}
# ---------- older films in other folders of the hard drive ----------
# reads the headers once; only cath films (XA) with moving pictures, and no study that the program keeps already. Nothing is written beside the films
function IndexOlder($cfg, [string[]]$dirs) {
  $d = FindDrive $cfg; if (-not $d) { throw "the hard drive is not connected" }; $root = Split-Path $d -Parent
  $known = @{}; $n = 0; $t = Get-Date
  foreach ($y in [IO.Directory]::GetDirectories($d)) { foreach ($c in [IO.Directory]::GetDirectories($y)) { foreach ($f in (New-Object IO.DirectoryInfo($c)).EnumerateFiles("*", [IO.SearchOption]::AllDirectories)) {
    if ($f.Name -eq "checksums.txt" -or $f.Name -eq "DICOMDIR") { continue }; $h = $null; try { $h = [FilmTool]::Read($f.FullName) } catch {}; $n++; if ($h) { $known[(Tag $h "0020000d")] = 1 }
  } } }
  Log "Older films: $($known.Count) studies are kept already ($n files looked at)."
  $files = New-Object Collections.ArrayList
  foreach ($x in $dirs) { if (-not [IO.Directory]::Exists($x)) { throw "not found: $x" }; if (-not [IO.Path]::GetFullPath($x).StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetFullPath($x + "\").StartsWith([IO.Path]::GetFullPath($d + "\"), [StringComparison]::OrdinalIgnoreCase)) { throw "not an older folder of the hard drive: $x" }; foreach ($f in (New-Object IO.DirectoryInfo($x)).EnumerateFiles("*", [IO.SearchOption]::AllDirectories)) { [void]$files.Add($f) } }
  Log "Older films: $($files.Count) files to look at."
  $out = New-Object Collections.ArrayList; $twice = 0
  foreach ($c in @(ReadCase @{ name = ""; path = $root; files = $files; many = $true })) {
    if ($c.mod -ne "XA" -or -not $c.runs.Count) { continue }; if ($known.ContainsKey($c.uid)) { $twice++; continue }
    # its folder can carry the patient's name, so the app gets the cath number, or nothing that says who it is
    $m = [regex]::Match($c.pid.ToUpperInvariant(), '^\s*(C[A-Z]{0,5})?[\W_]*\d{1,4}([\W_]+AP\W*\d{1,5})?([\W_]+(20)?\d\d)?\s*$'); $label = $(if ($m.Success) { "OLDER_" + ([regex]::Replace($m.Value.Trim(), '[^A-Z0-9]+', "_")).Trim("_") } else { "OLDER_" + $c.id.Substring(0, 6) })
    $bytes = 0L; $fl = @{}; foreach ($k in @($c.files.Keys)) { $p = $c.files[$k]; $bytes += (New-Object IO.FileInfo($p)).Length; $fl[$k] = $p.Substring($root.Length).TrimStart([char[]]"\/") }
    $runs = @($c.runs | Where-Object { $c.skip -notcontains $_.k } | ForEach-Object { $_.Remove("same"); $_.Remove("size"); $_ } | Sort-Object { $_.n }, { $_.t })
    [void]$out.Add(@{ id = $c.id; folder = $label; pid = $c.pid; name = $c.name; age = $c.age; sex = $c.sex; date = $c.date; time = $c.time; runs = $runs; mb = [math]::Round($bytes / 1MB, 1); copied = $true; files = $fl })
  }
  # the first line says when; then one film a line, so that no line is too long for Windows PowerShell
  SaveText $OlderFile ((@((Get-Date).ToUniversalTime().ToString("yyyyMMddHHmmss", $Inv)) + @($out | ForEach-Object { ConvertTo-Json $_ -Depth 6 -Compress })) -join "`n")
  Log "Older films: $($out.Count) are ready to be listed, $twice are kept already, $([math]::Round(((Get-Date) - $t).TotalMinutes)) min."
  return $out.Count
}
$script:OlderAt = ""; $script:OldFilms = @{}
function LoadOlder() {
  if (-not [IO.File]::Exists($OlderFile)) { return $script:OldFilms }
  $at = [IO.File]::GetLastWriteTimeUtc($OlderFile).Ticks; if ("$at" -eq $script:OlderAt) { return $script:OldFilms }
  try { $h = @{}; $o = @([IO.File]::ReadAllLines($OlderFile, $Utf8)); foreach ($l in ($o | Select-Object -Skip 1)) { if ($l) { $x = ConvertFrom-Json $l; $h[[string]$x.id] = $x } }; $script:OldFilms = $h; $script:OlderMade = "made " + $o[0] } catch { Log "The list of older films could not be read: $($_.Exception.Message)" }
  $script:OlderAt = "$at"; return $script:OldFilms
}
# at most 60 in one pass, after the newer cases
function ListOlder($cfg, $state) {
  $L = LoadOlder; $todo = @($L.Keys | Where-Object { (Entry $state "older:$_").listed -ne $script:OlderMade } | Sort-Object { $L[$_].date } -Descending)
  for ($i = 0; $i -lt $todo.Count -and $i -lt 60; $i += 20) {
    $ids = @($todo[$i..([math]::Min($i + 19, $todo.Count - 1))])
    $a = Call $cfg "filmStudies" @{ studies = @($ids | ForEach-Object { $x = $L[$_]; @{ id = $x.id; folder = $x.folder; pid = $x.pid; name = $x.name; age = $x.age; sex = $x.sex; date = $x.date; time = $x.time; runs = @($x.runs); mb = $x.mb; copied = $true } }) }
    foreach ($b in @($a.bad)) { if ($b) { Log "Not listed: $b" } }
    foreach ($k in $ids) { (Entry $state "older:$k").listed = $script:OlderMade }; SaveState $state; Tend
  }
  if ($todo.Count) { Log "Older films listed: $([math]::Min(60, $todo.Count)) of $($todo.Count)" }
  return ($todo.Count -gt 60)
}
# the case's folders: on this PC, and its copy on the hard drive (the viewer deletes old films from the PC, whole cases or parts)
function CaseFolders($cfg, [string]$name) {
  if (-not $name -or $name -match '[\\/:*?"<>|]' -or $name -match '^\.+$') { return }
  $p = Join-Path $cfg.source $name; if ([IO.Directory]::Exists($p)) { $p }
  $d = FindDrive $cfg; if ($d) { foreach ($y in [IO.Directory]::GetDirectories($d)) { $p = Join-Path $y $name; if ([IO.Directory]::Exists($p)) { $p } } }
}
function SendRuns($cfg, $item) {
  $c = $null; $left = @($item.need | Where-Object { $_ }); $n = 0; $start = Get-Date; $why = ""
  $old = (LoadOlder)[[string]$item.id]; $root = FindDrive $cfg
  if ($old -and $root) {                                                       # an older film: its files are known one by one
    $fl = @{}; foreach ($p in $old.files.PSObject.Properties) { $q = Join-Path (Split-Path $root -Parent) $p.Value; if ([IO.File]::Exists($q)) { $fl[$p.Name] = $q } }
    if ($fl.Count) { $c = @{ id = $old.id; files = $fl; runs = @($old.runs | Where-Object { $fl.ContainsKey($_.k) }); skip = @() } }
  }
  foreach ($path in @($(if (-not $c) { CaseFolders $cfg $item.folder }))) {
    try { $x = @(ReadCase @{ name = $item.folder; path = $path; files = @((New-Object IO.DirectoryInfo($path)).GetFiles("*", [IO.SearchOption]::AllDirectories)) } | Where-Object { $_.id -eq $item.id })[0] } catch { $why = $_.Exception.Message; continue }
    if (-not $x) { continue }
    if (-not $c) { $c = $x } else { foreach ($y in $x.runs) { if (-not $c.files.ContainsKey($y.k)) { $c.files[$y.k] = $x.files[$y.k]; [void]$c.runs.Add($y) } } }
    if (-not @($left | Where-Object { -not $c.files.ContainsKey($_) }).Count) { break }       # every run that is asked for is here
  }
  if (-not $c) { [void](Call $cfg "filmFail" @{ id = $item.id; ks = $left; why = $(if ($why) { "The film cannot be read: $why" } elseif (FindDrive $cfg) { "The film was not found on the PC or its hard drive" } else { "The film is not on the PC, and its hard drive is not connected" }) }); Log "Not found: $($item.folder)"; return $false }
  $small = @($left | Where-Object { $c.skip -contains $_ }); if ($small.Count) {
    # a registry script older than 14.23 does not know this yet: then both sizes are sent, as before
    $told = $true; try { [void](Call $cfg "filmSkip" @{ id = $item.id; ks = $small }) } catch { if ($_.Exception.Message -notmatch "edit key|unknown films action") { throw }; $told = $false }
    if ($told) { $left = @($left | Where-Object { $small -notcontains $_ }); Log "Listed twice, only the larger copy is sent: $($item.folder) ($($small.Count) runs)" }
  }
  # the first run of an opened case goes alone, so that it plays at once; then 3, then 6 at a time, which is much quicker for the whole case
  $box = New-Object Collections.ArrayList; $held = 0L; $size = $(if ($item.asked) { 1 } else { 6 }); $net = 0.0; $goog = 0.0; $i = 0
  foreach ($k in $left) {
    $i++; $e = "the run was not found"; $mp4 = Join-Path $Dir "video.mp4"; $run = @($c.runs | Where-Object { $_.k -eq $k })[0]
    if ($run) {
      foreach ($crf in @($cfg.crf, ($cfg.crf + 6), ($cfg.crf + 12))) {        # a very long run is made smaller until it can be sent
        try { $e = [FilmTool]::Video($c.files[$k], $cfg.ffmpeg, $mp4, $run.r.ToString($Inv), $crf, [bool]$item.asked) } catch { $e = $_.Exception.Message }; if ($e) { break }
        if ((Get-Item -LiteralPath $mp4).Length -le 15MB) { break }
      }
      if (-not $e -and (Get-Item -LiteralPath $mp4).Length -gt 25MB) { $e = "the video is too big to send" }
    }
    if ($e) { [void](Call $cfg "filmFail" @{ id = $item.id; ks = @($k); why = $e }); Log "No video of one run: $($item.folder): $e" }   # the other runs still go
    else {
      $b = [IO.File]::ReadAllBytes($mp4); [IO.File]::Delete($mp4)              # this program's own temporary video
      [void]$box.Add(@{ k = $k; b64 = [Convert]::ToBase64String($b) }); $held += $b.Length
    }
    if (-not $box.Count -or ($box.Count -lt $size -and $held -lt 8MB -and $i -lt $left.Count)) { continue }
    $t = Get-Date; $a = Call $cfg "filmVideos" @{ id = $item.id; runs = @($box) }; $net += ((Get-Date) - $t).TotalSeconds; $goog += $a.ms / 1000
    foreach ($x in @($a.bad)) { if ($x) { [void](Call $cfg "filmFail" @{ id = $item.id; ks = @($x.k); why = $x.why }); Log "One run was not taken: $($item.folder): $($x.why)" } }
    $n += @($a.stored | Where-Object { $_ }).Count; $box.Clear(); $held = 0L; $size = $(if ($size -eq 1) { 3 } else { 6 })
    if (-not $item.asked -and (Asked $cfg)) { return $true }                  # someone is waiting for another case
  }
  if ($n) { Log "Videos sent: $($item.folder) ($n runs, $([math]::Round(((Get-Date) - $start).TotalSeconds)) s, sending $([math]::Round($net)) s, of which saving $([math]::Round($goog)) s$(if ($item.asked) { ', opened in the app' }))" }
  return $false
}
# has someone opened a case since the last look? asked at most every 20 seconds
$script:Q = ""; $script:Polled = [datetime]::MinValue; $script:Busy = $false; $script:Net = 0; $script:Left = 0; $script:PollEvery = 20
function Asked($cfg) {
  if ($cfg.copyOnly -or ((Get-Date) - $script:Polled).TotalSeconds -lt $script:PollEvery) { return $false }
  $script:Polled = Get-Date; $a = Call $cfg "filmPoll" @{}; if (-not $a.allowed) { return $false }
  return ($a.q -ne $script:Q)
}
# sends what is wanted: opened cases always; the newest cases only when nothing else is going on
function Serve($cfg, [bool]$all) {
  for ($i = 0; $i -lt 60; $i++) {
    $w = Call $cfg "filmWant" @{ trim = [bool]($all -and $i -eq 0) }
    if ($w.trimmed) { Log "Older videos deleted from Google Drive: $($w.trimmed) cases" }
    $it = @($w.items | Where-Object { $_ -and ($all -or $_.asked) })[0]; $script:Q = $w.q
    if (-not $it) { return }
    [void](SendRuns $cfg $it)
  }
}
# called between files while copying, so that nobody waits for a long copy
function Tend() {
  $cfg = $script:Cfg; if (-not $cfg -or $cfg.copyOnly -or $script:Busy) { return }
  $script:Busy = $true
  try { if (Asked $cfg) { Serve $cfg $false } } catch { if ($script:Net -eq 0) { Log "Could not look for opened cases: $($_.Exception.Message)" }; $script:Net++; $script:Q = ""; $script:Polled = (Get-Date).AddSeconds([math]::Min(300, 40 * $script:Net)) } finally { $script:Busy = $false }
}
function ListCases($cfg, $state, $cases) {
  for ($i = 0; $i -lt $cases.Count -and $i -lt 100; $i += 20) {
    $out = New-Object Collections.ArrayList; $names = @()
    foreach ($s in $cases[$i..([math]::Min($i + 19, $cases.Count - 1))]) {
      $e = Entry $state $s.name; $cp = $e.copied -eq $s.mark
      try { foreach ($c in (ReadCase $s)) { $c.Remove("files"); $c.runs = @($c.runs | Where-Object { $c.skip -notcontains $_.k } | ForEach-Object { $_.Remove("same"); $_.Remove("size"); $_ } | Sort-Object { $_.n }, { $_.t }); $c.mb = [math]::Round($s.bytes / 1MB, 1); $c.copied = $cp; [void]$out.Add($c) } }
      catch { Log "Not listed: $($s.name): $($_.Exception.Message)" }
      $names += , @($e, "$($s.mark)|$cp"); Tend
    }
    if ($out.Count) { $a = Call $cfg "filmStudies" @{ studies = @($out) }; foreach ($b in @($a.bad)) { if ($b) { Log "Not listed: $b" } } }
    foreach ($x in $names) { $x[0].listed = $x[1] }
    SaveState $state
  }
}
function AllClosed($s) { foreach ($f in $s.files) { if (([datetime]::UtcNow - $f.LastWriteTimeUtc).TotalMinutes -lt 60 -and -not [FilmTool]::Closed($f.FullName)) { return $false } }; return $true }
# copies cases to the hard drive; true when it has been at it for 5 minutes and there is more
function CopyCases($cfg, $state, $cases, [string]$drive, [bool]$talk) {
  $start = Get-Date
  foreach ($s in $cases) {
    $e = Entry $state $s.name
    if ((FreeGB $drive) -lt (5 + $s.bytes / 1GB)) { Log "The hard drive is nearly full. Copying has stopped."; break }
    try { $n = CopyCase $s $drive; $e.copied = $s.mark; if ($n) { Log "Copied and checked: $($s.name) ($n files)" } }
    catch { if (-not (FindDrive $cfg)) { Log "The hard drive went away while copying."; break }; Log "Not copied, will try again: $($s.name): $($_.Exception.Message)" }
    SaveState $state; if ($talk) { Tend }
    if (-not $Once -and ((Get-Date) - $start).TotalMinutes -gt 5) { return $true }
  }
  return $false
}
# ---------- the film viewer's backup, and the watch on the disk ----------
function LoadGuard() {
  $g = @{ last = ""; files = ""; filesAt = ""; tried = ""; why = ""; mb = 0; spared = @() }
  if (Test-Path -LiteralPath $GuardFile) { try { $o = ConvertFrom-Json ([IO.File]::ReadAllText($GuardFile, $Utf8)); foreach ($k in @($g.Keys)) { if ($null -ne $o.$k) { $g[$k] = $o.$k } } } catch { Log "The notes on the backup could not be read; it is made again." } }
  $g.spared = @($g.spared); foreach ($k in "last", "tried", "filesAt") { if ($g[$k] -is [datetime]) { $g[$k] = $g[$k].ToUniversalTime().ToString("o", $Inv) } }
  return $g
}
function SaveGuard($g) { SaveText $GuardFile (ConvertTo-Json $g -Depth 4 -Compress) }
function When([string]$t) { if (-not $t) { return [datetime]::MinValue }; return [datetime]::Parse($t, $Inv, [Globalization.DateTimeStyles]::RoundtripKind).ToUniversalTime() }
function Sql($cfg, [string]$text) {
  $c = New-Object System.Data.SqlClient.SqlConnection($(if ($env:FILM_SQL -and $Home2) { $env:FILM_SQL } else { "Server=$($cfg.sql);Integrated Security=SSPI;Connect Timeout=20" }))
  try { $c.Open(); $q = $c.CreateCommand(); $q.CommandTimeout = 1800; $q.CommandText = $text; [void]$q.ExecuteNonQuery() } finally { $c.Dispose() }
}
# only this Windows user, administrators and the database program may open the backups: they hold patient details and the viewer's passwords
function Lock($cfg, [string]$dir) {
  if ($env:OS -ne "Windows_NT") { return }
  $who = @("$([Security.Principal.WindowsIdentity]::GetCurrent().Name):(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F", "*S-1-5-18:(OI)(CI)F")
  if ($cfg.sql) { $n = ($cfg.sql -split "\\")[1]; $who += "NT SERVICE\$(if ($n) { 'MSSQL$' + $n } else { 'MSSQLSERVER' }):(OI)(CI)M" }
  # the rights are given first; only when that worked are the ones of everybody else taken off
  $old = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  try { foreach ($w in $who) { [void](& icacls.exe $dir /grant $w 2>&1); if ($LASTEXITCODE) { throw "icacls $LASTEXITCODE" } }; [void](& icacls.exe $dir /inheritance:r 2>&1); if ($LASTEXITCODE) { throw "icacls $LASTEXITCODE" } }
  catch { Log "The backup folder could not be closed to other users: $($_.Exception.Message)" } finally { $ErrorActionPreference = $old }
}
function BackupViewer($cfg, $g, [string]$drive) {
  $root = Join-Path (Split-Path $drive -Parent) "LTMGH viewer backup"
  if (-not [IO.Directory]::Exists($root)) { [void][IO.Directory]::CreateDirectory($root); Lock $cfg $root }
  if ((FreeGB $root) -lt 10) { throw "the hard drive is nearly full" }
  $to = Join-Path $root (Get-Date).ToString("yyyy-MM-dd HHmmss", $Inv); [void][IO.Directory]::CreateDirectory($to); $sums = Join-Path $to "checksums.txt"; $size = 0L
  foreach ($db in @($cfg.db, "master")) {
    $bak = Join-Path $to "$db.bak"; $q = $bak.Replace("'", "''")
    Sql $cfg "BACKUP DATABASE [$($db.Replace(']', ']]'))] TO DISK = N'$q' WITH COPY_ONLY, CHECKSUM"      # reads the database; fails when a page of it is damaged
    Sql $cfg "RESTORE VERIFYONLY FROM DISK = N'$q' WITH CHECKSUM"                                         # reads the copy back; restores nothing
    [IO.File]::AppendAllText($sums, "$([FilmTool]::Sha256($bak))  $db.bak`r`n", $Utf8); $size += (New-Object IO.FileInfo($bak)).Length; Tend
  }
  # the viewer's own folder (program and settings): when it has changed, at most once a week
  $bad = 0
  if ($cfg.viewer -and [IO.Directory]::Exists($cfg.viewer)) {
    $files = @((New-Object IO.DirectoryInfo($cfg.viewer)).GetFiles("*", [IO.SearchOption]::AllDirectories)); $mark = ""
    if ($files.Count) { $m = [FilmTool]::Mark($files); $mark = "$($files.Count)|$($m[0])|$($m[1])" }
    if ($files.Count -and $mark -ne $g.files -and ([datetime]::UtcNow - (When $g.filesAt)).TotalDays -ge 6.5) {
      foreach ($f in $files) {
        $rel = Join-Path "Softlink" $f.FullName.Substring($cfg.viewer.Length).TrimStart([char[]]"\/"); $dst = Join-Path $to $rel
        try { [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dst)); $h = [FilmTool]::Copy($f.FullName, $dst); [IO.File]::AppendAllText($sums, "$h  $rel`r`n", $Utf8); $size += $f.Length } catch { $bad++; if ($bad -le 5) { Log "Not in the backup: $rel`: $($_.Exception.Message)" }; if (-not [IO.Directory]::Exists($to)) { throw "the hard drive went away" } }
        Tend
      }
      if ($env:OS -eq "Windows_NT") { $reg = Join-Path $to "Softlink settings.reg"; $p = Start-Process reg.exe -ArgumentList "export HKLM\SOFTWARE\WOW6432Node\Softlink `"$reg`" /y" -WindowStyle Hidden -Wait -PassThru; if ($p.ExitCode) { $bad++; Log "The viewer's registry settings are not in the backup." } }
      if (-not $bad) { $g.files = $mark; $g.filesAt = [datetime]::UtcNow.ToString("o", $Inv) }
    }
  }
  [IO.File]::WriteAllText((Join-Path $to "READ ME.txt"), "Backup of the film viewer's database, made $((Get-Date).ToString('dd/MM/yyyy HH:mm', $Inv)) and read back.`r`n$($cfg.db).bak is the database, master.bak the database program's own list of users. They go back with RESTORE DATABASE in SQL Server 2014 or later.`r`nThe viewer's folder and settings are in the newest backup that has a folder named Softlink.`r`nThese files hold patient details.`r`n", $Utf8)
  $g.mb = [math]::Round($size / 1MB); if ($bad) { return "$bad files of the viewer's folder could not be copied" }; return ""
}
# once a night after 1 o'clock, or as soon as the PC is on again; after a failure once an hour
function BackupDue($cfg, $g) {
  if (-not $cfg.sql) { return $false }
  if (([datetime]::UtcNow - (When $g.tried)).TotalMinutes -lt 60) { return $false }
  return (-not $g.last -or (When $g.last).ToLocalTime().AddHours(-1).Date -lt (Get-Date).AddHours(-1).Date)
}
function Nightly($cfg, [bool]$now) {
  $g = LoadGuard; if (-not $now -and -not (BackupDue $cfg $g)) { return }
  if (-not $cfg.sql) { Log "No film viewer's database was found at set-up, so there is nothing to back up."; return }
  $g.tried = [datetime]::UtcNow.ToString("o", $Inv)
  try {
    $drive = FindDrive $cfg; if (-not $drive) { throw "the hard drive is not connected" }
    $g.why = BackupViewer $cfg $g $drive; $g.last = [datetime]::UtcNow.ToString("o", $Inv); Log "The film viewer is backed up: $($g.mb) MB$(if ($g.why) { ', but ' + $g.why })"
  } catch { $x = $_.Exception; while ($x.InnerException) { $x = $x.InnerException }; $g.why = $x.Message; Log "The film viewer was NOT backed up: $($g.why)" }
  SaveGuard $g
}
# Windows' own log of the last 7 days: when, and for the disk errors on which disk
function Events([string]$from, [int]$id) {
  try { return @(Get-WinEvent -FilterHashtable @{ LogName = "System"; ProviderName = $from; Id = $id; StartTime = (Get-Date).AddDays(-7) } -ErrorAction Stop | ForEach-Object { @{ t = $_.TimeCreated.ToUniversalTime(); d = $(if ("$($_.Properties[0].Value)" -match "Harddisk(\d+)") { [int]$Matches[1] } else { -1 }) } }) }
  catch { if ($_.FullyQualifiedErrorId -match "NoMatchingEventsFound") { return @() }; throw }
}
$script:Facts = $null; $script:FactsAt = [datetime]::MinValue
function DiskFacts($cfg) {
  if ($script:Facts -and ((Get-Date) - $script:FactsAt).TotalMinutes -lt 60) { return $script:Facts }
  $f = @{ seen = $false; bad = 0; badDrive = 0; badAt = ""; stops = 0; stopAt = ""; spared = -1; sparedWas = -1 }
  try {
    $own = [FilmTool]::DiskOf($cfg.source); $d = FindDrive $cfg; $ext = $(if ($d) { [FilmTool]::DiskOf($d) } else { -1 })
    $e = @(Events "disk" 7); $mine = @($e | Where-Object { $_.d -eq $own -or $own -lt 0 }); $f.bad = $mine.Count; if ($ext -ge 0 -and $ext -ne $own) { $f.badDrive = @($e | Where-Object { $_.d -eq $ext }).Count }
    if ($mine.Count) { $f.badAt = ($mine | ForEach-Object { $_.t } | Sort-Object)[-1].ToString("yyyy-MM-ddTHH:mm:ssZ", $Inv) }
    $s = @(Events "Microsoft-Windows-Kernel-Power" 41); $f.stops = $s.Count; if ($s.Count) { $f.stopAt = ($s | ForEach-Object { $_.t } | Sort-Object)[-1].ToString("yyyy-MM-ddTHH:mm:ssZ", $Inv) }
    $f.seen = $true
    $n = $(if ($own -ge 0) { [FilmTool]::Spared($own) } else { -1 }); $f.spared = $n
    if ($n -ge 0) {                                                                # one figure a day is kept, for 8 days: has it risen?
      $g = LoadGuard; $day = [datetime]::UtcNow.ToString("yyyyMMdd", $Inv); $old = @($g.spared | Where-Object { $_ -and "$_" -notlike "$day|*" } | Select-Object -Last 7)
      if ($old.Count) { $f.sparedWas = [long]("$($old[0])".Split("|")[1]) }
      $g.spared = @($old + "$day|$n"); SaveGuard $g
    }
  } catch { Log "The disk's state could not be read: $($_.Exception.Message)" }
  $script:Facts = $f; $script:FactsAt = Get-Date; return $f
}
function GuardInfo($cfg) {
  $o = @{}; $f = DiskFacts $cfg; foreach ($k in $f.Keys) { $o[$k] = $f[$k] }
  $g = LoadGuard; $o.backup = [bool]$cfg.sql; $o.backupHrs = $(if ($g.last) { [math]::Round(([datetime]::UtcNow - (When $g.last)).TotalHours, 1) } else { -1 }); $o.backupWhy = [string]$g.why; $o.backupMB = $g.mb
  return $o
}
function Pass($cfg, $state) {
  $script:Cfg = $cfg
  if (-not [IO.Directory]::Exists($cfg.source)) { throw "the film folder $($cfg.source) was not found" }
  $all = @(Scan $cfg | Where-Object { -not $Only -or $_.name -eq $Only }); $now = [datetime]::UtcNow; $drive = FindDrive $cfg; $free = if ($drive) { FreeGB $drive } else { -1 }
  $full = $drive -and $free -ge 0 -and $free -lt 5
  $ready = @($all | Where-Object { $age = ($now - $_.newest).TotalMinutes; $age -ge $cfg.quiet -and ($age -gt 60 -or (AllClosed $_)) })
  $receiving = $all.Count -and ($now - $all[0].newest).TotalSeconds -lt [math]::Min(20, 60 * $cfg.quiet)   # films come in bursts of a few seconds
  $toCopy = @($ready | Where-Object { (Entry $state $_.name).copied -ne $_.mark })
  # first of all the new cases go to the hard drive: nothing the registry does, or does not, may hold that up. A long copy pauses every 5 minutes for the rest
  $can = $drive -and -not $full; $more = $false
  if ($can -and -not $receiving) { $more = CopyCases $cfg $state $toCopy $drive ([bool]$script:Talk); $toCopy = @($ready | Where-Object { (Entry $state $_.name).copied -ne $_.mark }); $free = FreeGB $drive }
  $script:Left = [int]($more -or [bool]$receiving)                             # not every case was tried yet; one that cannot be read does not hold up the backup
  $toList = @($ready | Where-Object { $e = Entry $state $_.name; $e.listed -ne "$($_.mark)|$($e.copied -eq $_.mark)" })
  $info = @{ v = $Version; cases = $all.Count; toCopy = $toCopy.Count; toList = $toList.Count; toSend = 0; drive = $(if (-not $drive) { "absent" } elseif ($full) { "full" } else { "ok" }); freeGB = $free; failed = 0; receiving = [bool]$receiving; guard = (GuardInfo $cfg) }
  $a = @{ allowed = $true }
  if ($cfg.url) { try { $a = Call $cfg "filmPing" @{ info = $info; later = (-not $cfg.copyOnly) } } catch { if ($script:Net -eq 0) { Log "The registry cannot be reached; copying goes on: $($_.Exception.Message)" }; $script:Net++; $a = @{ allowed = $true; away = $true } } }
  if (-not $a.allowed) { $script:Waiting = "allow"; Log "Waiting to be allowed in the app: Films page, code $($a.code)" }
  $talk = $script:Talk = $cfg.url -and -not $cfg.copyOnly -and $a.allowed -and -not $a.away
  if ($talk) { $script:Net = 0; Serve $cfg $false }                          # someone may be waiting
  if ($receiving) { return $false }                                          # a case is coming in: keep out of the way
  $old = $false; if ($talk) { ListCases $cfg $state $toList; if (-not $more) { $old = ListOlder $cfg $state }; if (-not $more) { Serve $cfg $true } }      # videos nobody asked for wait until all is copied
  if ($a.away) { throw "the registry cannot be reached" }
  # the registry matches films and ECGs to cases when it is asked to, which can take minutes: nobody waits for it here
  if ($talk -and $a.tidy) { [void][FilmTool]::Send($cfg.url + "?app=films", (ConvertTo-Json @{ action = "filmTidy"; token = $cfg.plain; pc = $cfg.pc } -Compress)) }
  return ($more -or $old -or ($talk -and $toList.Count -gt 100))
}
function SaveState($state) { SaveText $StateFile (ConvertTo-Json $state -Depth 4 -Compress) }
function Running() { try { $id = [int][IO.File]::ReadAllText($PidFile); $p = Get-Process -Id $id; if ($p.ProcessName -match "powershell|pwsh") { return $p } } catch {}; return $null }
function StartIt() { if ($Home2) { return }; Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $Dir 'FilmKeeper.ps1')`"" -WindowStyle Hidden }
function Shortcut() { return (Join-Path ([Environment]::GetFolderPath("Startup")) "LTMGH Film keeper.lnk") }

if ($Remove) {
  $p = Running; if ($p) { Stop-Process -Id $p.Id -Force; [void]$p.WaitForExit(15000) }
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
  if ($cfg.url) { try { $a = Call $cfg "filmPing" @{ later = $true }; if ($a.allowed) { Write-Host "[ ok ]  The registry answers." } else { $bad++; Write-Host "[ !! ]  Not allowed yet. In the app open Films and allow the code $($a.code)" } } catch { $bad++; Write-Host "[ !! ]  $($_.Exception.Message)" } }
  $g = GuardInfo $cfg
  if (-not $g.backup) { Write-Host "[ -- ]  No film viewer's database here: nothing to back up." } elseif ($g.backupHrs -ge 0 -and $g.backupHrs -lt 48 -and -not $g.backupWhy) { Write-Host "[ ok ]  The film viewer was backed up $($g.backupHrs) hours ago." } else { $bad++; Write-Host "[ !! ]  The film viewer's backup: $(if ($g.backupHrs -lt 0) { 'none yet' } else { "the last is $($g.backupHrs) hours old" }). $($g.backupWhy)" }
  if (-not $g.seen) { Write-Host "[ -- ]  Windows' log of disk errors could not be read." } elseif ($g.bad) { $bad++; Write-Host "[ !! ]  This PC's own disk had $($g.bad) errors in the last 7 days. It should be replaced." } else { Write-Host "[ ok ]  No disk errors in the last 7 days." }
  if ($g.badDrive) { $bad++; Write-Host "[ !! ]  The hard drive had $($g.badDrive) errors in the last 7 days." }
  if ($g.stops) { Write-Host "[ -- ]  This PC stopped without a proper shutdown $($g.stops) times in the last 7 days." }
  $st = LoadState; Write-Host "`nCases copied to the hard drive: $(@($st.Values | Where-Object { $_.copied }).Count). Cases listed in the app: $(@($st.Values | Where-Object { $_.listed }).Count)."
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
  if (-not $Url) { $a = @{ allowed = $true } } else { try { $a = Call @{ url = $Url; plain = $plain; pc = $pc } "filmPing" @{ later = $true } } catch { Write-Host "`nNot set up. $($_.Exception.Message)"; exit 1 } }
  $to = Join-Path $Drive $Top; $m = Join-Path $to $Marker
  if ([IO.File]::Exists($m)) { $id = [regex]::Match([IO.File]::ReadAllText($m), "[0-9a-f]{32}").Value } else { $id = [guid]::NewGuid().ToString("N"); [void][IO.Directory]::CreateDirectory($to); [IO.File]::WriteAllText($m, "Copies of the Cath lab's films, made by the LTMGH Film keeper. Keep this file: the program knows the drive by it.`r`n$id`r`n", $Utf8) }
  # the film viewer on this PC: its folder, and its database when this user may read it
  $sqlAt = ""; $db = ""; $viewer = Join-Path ([IO.Path]::GetPathRoot($Source)) "Program Files\Softlink"; if ($Home2 -and $env:FILM_VIEWER) { $viewer = $env:FILM_VIEWER }
  if (-not [IO.Directory]::Exists($viewer)) { $viewer = "" }
  if (-not $Home2 -or $env:FILM_SQL) { try { Sql @{ sql = ".\SQLEXPRESS" } "IF DB_ID(N'CIS5') IS NULL OR ISNULL(HAS_PERMS_BY_NAME(N'CIS5', 'DATABASE', 'BACKUP DATABASE'), 0) <> 1 RAISERROR('no', 16, 1)"; $sqlAt = ".\SQLEXPRESS"; $db = "CIS5" } catch {} }
  Write-Host $(if ($sqlAt) { "The film viewer's database is backed up every night." } else { "No film viewer's database that can be backed up was found." })
  $roots = @(); if ($Home2) { $roots = @($Drive) }
  $p = Running; if ($p) { Stop-Process -Id $p.Id -Force; [void]$p.WaitForExit(15000) }
  SaveText $CfgFile (ConvertTo-Json @{ url = $Url; token = (ConvertFrom-SecureString (ConvertTo-SecureString $plain -AsPlainText -Force)); pc = $pc; source = $Source; drive = $id; quietMinutes = 1; crf = 23; ffmpeg = $ff; roots = $roots; copyOnly = [bool]$CopyOnly; sql = $sqlAt; db = $db; viewer = $viewer })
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
if ($Older) { try { [void][FilmTool]::Quiet(); $n = IndexOlder $cfg @($Older -split ";" | ForEach-Object { $_.Trim().Trim('"').TrimEnd("\") } | Where-Object { $_ }); Write-Host "Older films ready: $n. The running program lists them in the app."; exit 0 } catch { Log "The older films were NOT listed: $($_.Exception.Message)"; Write-Host "NOT RIGHT: $($_.Exception.Message)"; exit 2 } }
if ($Backup) { Nightly $cfg $true; $g = LoadGuard; if ($g.why) { Write-Host "NOT RIGHT: $($g.why)"; exit 2 }; Write-Host "Backed up: $($g.mb) MB."; exit 0 }
if ($Once) { try { [void](Pass $cfg $state); $t = Get-Date; while ([FilmTool]::Sending() -and ((Get-Date) - $t).TotalSeconds -lt 360) { Start-Sleep -Milliseconds 100 }; exit 0 } catch { Log ("Will try again: " + $_.Exception.Message); exit 2 } }
$mutex = New-Object Threading.Mutex($false, "Local\LTMGHFilmKeeper")
try { if (-not $mutex.WaitOne(15000)) { exit 0 } } catch [Threading.AbandonedMutexException] {}
[void][FilmTool]::Quiet()
[IO.File]::WriteAllText($PidFile, "$PID"); Log "Started"
$last = ""; $handled = 0L; if (-not [FilmTool]::Watch($cfg.source)) { Log "New cases are looked for every 5 minutes." }
while ($true) {
  $seen = [FilmTool]::Seen(); if (([datetime]::UtcNow.Ticks - $seen) / 600000000 -ge $cfg.quiet) { $handled = $seen }
  $wait = 300; $script:Waiting = ""; $began = [datetime]::UtcNow
  try { if (Pass $cfg $state) { $wait = 2 } elseif ($script:Waiting) { $wait = 60 }; if ($last) { Log "Working again"; $last = "" } }
  catch { $m = $_.Exception.Message; if ($m -ne $last) { Log ("Will try again: " + $m); $last = $m }; $wait = 300 }
  $until = (Get-Date).AddSeconds($wait)                                      # counted from here, not from the end of a long backup
  # the backup comes after the films, and someone who opens a case meanwhile is looked for once a minute
  if (-not $script:Left) { $script:PollEvery = 60; try { Nightly $cfg $false } catch { Log "The film viewer was NOT backed up: $($_.Exception.Message)" } finally { $script:PollEvery = 20 } }
  # between passes: look for opened cases every 20 seconds
  do { Start-Sleep -Seconds ([math]::Max(1, [math]::Min(20, ($until - (Get-Date)).TotalSeconds))); if (-not $script:Waiting) { Tend }
    $seen = [FilmTool]::Seen(); $t = [datetime]::UtcNow
    if ($seen -gt $handled -and $wait -le 300 -and (($t.Ticks - $seen) / 600000000 -ge ($cfg.quiet + 0.05) -or ($t - $began).TotalSeconds -ge 90)) { break }   # something new came in: when it is complete, or every 90 s while many cases come one after another
  } while ((Get-Date) -lt $until)
}
