# Video Library helper: Chrome starts it when you press Download in the popup, and only for this extension (host.json).
# It takes one request, runs yt-dlp for that one address, and reports how far it is. It runs nothing else: no cookies, no
# sign-ins, no options from the outside. If Chrome closes, the download goes on when Windows lets it.
$ErrorActionPreference = 'Stop'
$in = [Console]::OpenStandardInput(); $out = [Console]::OpenStandardOutput()
function Send-Msg($m) {
  try { $b = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $m -Compress)); $out.Write([BitConverter]::GetBytes([int]$b.Length), 0, 4); $out.Write($b, 0, $b.Length); $out.Flush() } catch { }
}
function Read-Exact([int]$n) {
  $b = New-Object byte[] $n; $at = 0
  while ($at -lt $n) { $r = $in.Read($b, $at, $n - $at); if ($r -le 0) { return $null }; $at += $r }
  return ,$b
}
function Find-Tool($name) {
  $c = Get-Command "$name.exe" -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source }
  # Installed after Chrome was started: Chrome still has the old search path
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $c = Get-Command "$name.exe" -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source }
}
try {
  $head = Read-Exact 4; if (-not $head) { exit }
  $len = [BitConverter]::ToInt32($head, 0); if ($len -le 0 -or $len -gt 20000) { exit }
  $q = [Text.Encoding]::UTF8.GetString((Read-Exact $len)) | ConvertFrom-Json
  $exe = Find-Tool 'yt-dlp'
  if (-not $exe) { Send-Msg @{ type = 'missing' }; exit }
  if ($q.cmd -eq 'ping') { Send-Msg @{ type = 'ready'; version = [string](& $exe --ignore-config --version); ffmpeg = [bool](Find-Tool 'ffmpeg') }; exit }
  if ($q.cmd -ne 'get') { exit }

  $url = [string]$q.url
  if ($url.Length -gt 2000 -or $url -notmatch '^https://[^\s"\\]+$') { Send-Msg @{ type = 'failed'; text = 'Not a web address' }; exit }
  $height = 0; if ("$($q.quality)" -match '^\d{3,4}$') { $height = [int]$q.quality }
  $folder = (([string]$q.folder) -split '[\\/]' | ForEach-Object { ($_ -replace '[\x00-\x1f:*?"<>|%]', ' ').Trim(' ', '.') } | Where-Object { $_ }) -join '\'
  $root = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders' -ErrorAction SilentlyContinue).'{374DE290-123F-4565-9164-39C4925E467B}'
  if (-not $root) { $root = Join-Path $env:USERPROFILE 'Downloads' }
  $dir = Join-Path ([Environment]::ExpandEnvironmentVariables($root)) $folder
  $sort = 'res'; if ($height) { $sort = "res:$height" }

  $p = New-Object Diagnostics.Process; $i = $p.StartInfo
  $i.FileName = $exe; $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.RedirectStandardOutput = $true; $i.RedirectStandardError = $true
  $i.RedirectStandardInput = $true # its own, closed: sharing Chrome's would make it wait for ever
  $i.StandardOutputEncoding = [Text.Encoding]::UTF8; $i.StandardErrorEncoding = [Text.Encoding]::UTF8
  $i.Arguments = '--ignore-config --encoding utf-8 --no-playlist --playlist-items 1 --windows-filenames --newline --progress --merge-output-format mp4 --retries 20 --fragment-retries 20 --concurrent-fragments 4' +
    " -S `"$sort,vcodec:h264,acodec:aac`" --match-filters !is_live -P `"$dir`" -o `"%(title).80s [%(id).40s] %(height)sp.%(ext)s`"" +
    ' --progress-template "download:VL|%(progress._percent_str)s|%(progress._speed_str)s|%(info.vcodec)s" --print "before_dl:VLTITLE|%(title)s" --print "after_move:VLFILE|%(height)s|%(filepath)s"' + " -- `"$url`""
  [void]$p.Start(); $p.StandardInput.Close()
  $err = $p.StandardError.ReadToEndAsync(); $line = $p.StandardOutput.ReadLineAsync()
  $buf = New-Object byte[] 4; $more = $in.ReadAsync($buf, 0, 4); $file = ''; $lines = 0; $stopped = $false
  while ($true) {
    if ($more -and $more.IsCompleted) {
      # Bytes: you pressed Stop. The end: Chrome is gone, so finish quietly
      if (-not $more.IsFaulted -and $more.Result -gt 0) { $stopped = $true; & taskkill.exe /T /F /PID $p.Id | Out-Null }
      $more = $null
    }
    if (-not $line.Wait(300)) { continue }
    $t = $line.Result; if ($null -eq $t) { break }
    $line = $p.StandardOutput.ReadLineAsync()
    $f = $t.Split('|')
    if ($f[0] -eq 'VL' -and $f.Count -ge 4) { Send-Msg @{ type = 'progress'; percent = $f[1].Trim(); speed = $f[2].Trim(); sound = ($f[3] -eq 'none') } }
    elseif ($f[0] -eq 'VLTITLE') { Send-Msg @{ type = 'title'; title = $t.Substring(8) } }
    elseif ($f[0] -eq 'VLFILE') { $lines = $f[1]; $file = ($f[2..($f.Count - 1)] -join '|') }
  }
  $p.WaitForExit()
  if ($stopped) { Send-Msg @{ type = 'stopped' } }
  elseif ($file) { Send-Msg @{ type = 'done'; lines = "$lines"; file = (Split-Path $file -Leaf) } }
  else {
    $why = ($err.Result -split "`n" | Where-Object { $_ -match '^ERROR' } | Select-Object -First 1)
    Send-Msg @{ type = 'failed'; text = ([string]$why -replace '^ERROR:\s*', '').Trim() }
  }
} catch { Send-Msg @{ type = 'failed'; text = [string]$_.Exception.Message } }
