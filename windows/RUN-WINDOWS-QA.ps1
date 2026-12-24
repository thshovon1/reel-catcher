<#
  Reel Catcher - check on this computer
  Starts a browser you choose with a new, empty profile, loads a test copy of the extension, runs the tests and writes a report.

  What it does not do: it does not open or change your own browser profile or your installed Reel Catcher, switches no browser protection off,
  asks for no password, needs no administrator rights and no internet connection, and sends nothing anywhere. The small web server
  below listens on 127.0.0.1 only, which other computers cannot reach.

  RUN-WINDOWS-QA.cmd                     asks which browser
  RUN-WINDOWS-QA.cmd -Browser opera      opera, operagx, chrome, edge, brave, vivaldi or chromium
  RUN-WINDOWS-QA.cmd -All                every browser found, one after the other
  RUN-WINDOWS-QA.cmd -SkipClicks         without the optional step that needs you
  RUN-WINDOWS-QA.cmd -List               only shows what was found
  RUN-WINDOWS-QA.cmd -BrowserPath "D:\Apps\Opera\opera.exe"
#>
param([string]$Browser = '', [string]$BrowserPath = '', [switch]$All, [switch]$SkipClicks, [switch]$List, [switch]$NoOpen, [string]$Results = '')
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ExtId = 'emeomakmbdkhlhjhmkkiiimbkjljbbdd'
$OnWindows = ($env:OS -eq 'Windows_NT')
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Say([string]$text, [string]$color = 'Gray') { Write-Host $text -ForegroundColor $color }
# names of the person and of the computer do not belong in a report that may be passed on
function Hide([string]$text) {
  if (-not $text) { return '' }
  foreach ($pair in @(@($env:USERPROFILE, '%USERPROFILE%'), @($env:USERNAME, '(user)'), @($env:COMPUTERNAME, '(computer)'))) { if ($pair[0] -and $pair[0].Length -gt 2) { $text = $text -replace [regex]::Escape($pair[0]), $pair[1]; $text = $text -replace [regex]::Escape($pair[0].Replace('\', '\\')), $pair[1] } }
  return $text
}

# ---- what is on this computer ----
function Find-Browsers {
  $l = $env:LOCALAPPDATA; $p = $env:ProgramFiles; $x = ${env:ProgramFiles(x86)}
  $known = @(
    @('opera', 'Opera', @("$l\Programs\Opera\opera.exe", "$p\Opera\opera.exe", "$x\Opera\opera.exe", "$l\Programs\Opera\launcher.exe", "$p\Opera\launcher.exe")),
    @('operagx', 'Opera GX', @("$l\Programs\Opera GX\opera.exe", "$p\Opera GX\opera.exe", "$l\Programs\Opera GX\launcher.exe")),
    @('chrome', 'Google Chrome', @("$p\Google\Chrome\Application\chrome.exe", "$x\Google\Chrome\Application\chrome.exe", "$l\Google\Chrome\Application\chrome.exe")),
    @('edge', 'Microsoft Edge', @("$x\Microsoft\Edge\Application\msedge.exe", "$p\Microsoft\Edge\Application\msedge.exe")),
    @('brave', 'Brave', @("$p\BraveSoftware\Brave-Browser\Application\brave.exe", "$l\BraveSoftware\Brave-Browser\Application\brave.exe")),
    @('vivaldi', 'Vivaldi', @("$l\Vivaldi\Application\vivaldi.exe", "$p\Vivaldi\Application\vivaldi.exe")),
    @('chromium', 'Chromium', @("$l\Chromium\Application\chrome.exe", "$p\Chromium\Application\chrome.exe")))
  $names = @{ chrome = 'chrome.exe'; edge = 'msedge.exe'; brave = 'brave.exe'; vivaldi = 'vivaldi.exe' }
  foreach ($k in $known) {
    $places = @($k[2])
    if ($OnWindows -and $names[$k[0]]) { foreach ($hive in 'HKCU:', 'HKLM:') { try { $places += (Get-ItemProperty -Path "$hive\Software\Microsoft\Windows\CurrentVersion\App Paths\$($names[$k[0]])" -ErrorAction Stop).'(default)' } catch { } } }
    foreach ($place in $places) {
      if ($place -and (Test-Path -LiteralPath $place -PathType Leaf)) { New-Object PSObject -Property @{ Id = $k[0]; Name = $k[1]; Path = $place; Version = (Get-Item -LiteralPath $place).VersionInfo.ProductVersion }; break }
    }
  }
}
function Get-Computer {
  $c = @{ powershell = $PSVersionTable.PSVersion.ToString(); windows = ''; processor = ''; memoryGB = 0; graphics = @() }
  if ($OnWindows) {
    try { $o = Get-CimInstance Win32_OperatingSystem; $c.windows = "$($o.Caption) $($o.Version) $($o.OSArchitecture)"; $c.memoryGB = [math]::Round($o.TotalVisibleMemorySize / 1MB) } catch { }
    try { $c.processor = @(Get-CimInstance Win32_Processor)[0].Name.Trim() } catch { }
    try { $c.graphics = @(Get-CimInstance Win32_VideoController | ForEach-Object { "$($_.Name), driver $($_.DriverVersion)" }) } catch { }
  }
  return $c
}

# ---- a very small web server for this computer only ----
$Types = @{ '.html' = 'text/html; charset=utf-8'; '.mp4' = 'video/mp4'; '.gif' = 'image/gif'; '.webm' = 'video/webm'; '.json' = 'application/json' }
function Send-Answer($stream, [string]$status, [string]$type, [byte[]]$body, [string]$more = '', [int]$offset = 0, [int]$count = -1, [int]$claim = -1) {
  if ($count -lt 0) { $count = $body.Length - $offset }
  if ($claim -lt 0) { $claim = $count }
  $head = "HTTP/1.1 $status`r`nContent-Type: $type`r`nContent-Length: $claim`r`nAccess-Control-Allow-Origin: *`r`nCache-Control: no-store`r`nConnection: close`r`n$more`r`n"
  $bytes = [Text.Encoding]::ASCII.GetBytes($head)
  $stream.Write($bytes, 0, $bytes.Length)
  if ($count -gt 0) { $stream.Write($body, $offset, $count) }
  $stream.Flush()
}
function Read-Request($stream) {
  $head = New-Object System.IO.MemoryStream; $last = 0
  while ($head.Length -lt 65536) {
    $b = $stream.ReadByte(); if ($b -lt 0) { return $null }
    $head.WriteByte($b); $last = (($last -shl 8) -bor $b) -band 0xFFFFFFFFL
    if ($last -eq 0x0D0A0D0A) { break }
  }
  $lines = [Text.Encoding]::ASCII.GetString($head.ToArray()) -split "`r`n"; $first = $lines[0] -split ' '
  if ($first.Length -lt 2) { return $null }
  $h = @{}; foreach ($line in $lines[1..($lines.Length - 1)]) { $i = $line.IndexOf(':'); if ($i -gt 0) { $h[$line.Substring(0, $i).ToLowerInvariant()] = $line.Substring($i + 1).Trim() } }
  $size = 0; if ($h['content-length']) { $size = [int64]$h['content-length'] }
  if ($size -gt 200MB) { return $null }
  $body = New-Object byte[] $size; $at = 0
  while ($at -lt $size) { $n = $stream.Read($body, $at, $size - $at); if ($n -le 0) { return $null }; $at += $n }
  return @{ method = $first[0]; path = ($first[1] -split '\?')[0]; headers = $h; body = $body }
}
function Send-Media($stream, $request, [string]$name, $run) {
  $file = Join-Path (Join-Path $Root 'media') $name
  if ($name -notmatch '^[\w.-]+$' -or -not (Test-Path -LiteralPath $file)) { Send-Answer $stream '404 Not Found' 'text/plain' $Utf8.GetBytes('not here'); return }
  if (-not $run.media.ContainsKey($name)) { $run.media[$name] = [IO.File]::ReadAllBytes($file) }
  $data = $run.media[$name]; $type = $Types[[IO.Path]::GetExtension($name)]; $tag = "Accept-Ranges: bytes`r`nETag: `"$($data.Length)`"`r`n"
  if ($request.headers['range'] -match '^bytes=(\d+)-(\d*)$') {
    $from = [int]$Matches[1]; $to = $data.Length - 1; if ($Matches[2]) { $to = [math]::Min([int64]$Matches[2], $data.Length - 1) }
    if ($from -gt $to) { Send-Answer $stream '416 Range Not Satisfiable' 'text/plain' (New-Object byte[] 0) "Content-Range: bytes */$($data.Length)`r`n"; return }
    Send-Answer $stream '206 Partial Content' $type $data ($tag + "Content-Range: bytes $from-$to/$($data.Length)`r`n") $from ($to - $from + 1); return
  }
  if ($request.kind -eq 'cut' -and -not $run.cut) { $run.cut = $true; Send-Answer $stream '200 OK' $type $data $tag 0 ([int]($data.Length / 2)) $data.Length; return }
  Send-Answer $stream '200 OK' $type $data $tag
}
function Test-WithFFmpeg($run, $files) {
  $probe = Get-Command ffprobe -ErrorAction SilentlyContinue; $ff = Get-Command ffmpeg -ErrorAction SilentlyContinue; $out = @{ found = [bool]($probe -and $ff); files = @() }
  if (-not $out.found) { return $out }
  foreach ($f in $files) {
    $path = Join-Path $run.outputs $f.name; if ($f.name -notmatch '^[\w.-]+$' -or -not (Test-Path -LiteralPath $path)) { continue }
    $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { $json = (& $probe.Source -v error -show_entries 'stream=codec_type,codec_name,pix_fmt,width,height,avg_frame_rate:format=duration,format_name' -of json $path 2>$null) -join "`n"; $err = (& $ff.Source -v error -i $path -f null - 2>&1 | Out-String).Trim() } finally { $ErrorActionPreference = $old }
    $p = $null; try { $p = $json | ConvertFrom-Json } catch { }
    $out.files += @{ name = $f.name; probe = $p; errors = $err }
  }
  return $out
}

# ---- one browser from start to end ----
function Invoke-Check($b, [string]$folder) {
  Say ''; Say "== $($b.Name) $($b.Version)" 'White'
  $run = @{ media = @{}; cut = $false; busy = 0; outputs = (Join-Path $folder 'outputs'); done = $false; failed = -1; lastBeat = $null; log = (New-Object System.Text.StringBuilder) }
  New-Item -ItemType Directory -Force -Path $run.outputs | Out-Null
  $token = [guid]::NewGuid().ToString('N'); $profileDir = Join-Path ([IO.Path]::GetTempPath()) ('reel-catcher-qa-' + $token.Substring(0, 10)); New-Item -ItemType Directory -Path $profileDir | Out-Null
  $listener = New-Object System.Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0); $listener.Start(); $port = $listener.LocalEndpoint.Port
  $ext = Join-Path $Root 'extension'; $page = 'chrome://extensions'; if ($b.Id -like 'opera*') { $page = 'opera://extensions' } elseif ($b.Id -eq 'edge') { $page = 'edge://extensions' }
  $clicks = '1'; if ($SkipClicks) { $clicks = '0' }
  $start = [IO.File]::ReadAllText((Join-Path $Root 'pages/start.html')).Replace('__ID__', $ExtId).Replace('__PORT__', "$port").Replace('__TOKEN__', $token).Replace('__CLICKS__', $clicks).Replace('__EXTPAGE__', $page).Replace('__EXT__', [Security.SecurityElement]::Escape($ext))
  $process = $null; $began = Get-Date
  try {
    Say '   Starting it with a new, empty profile. Your own windows stay as they are.'
    $process = Start-Process -FilePath $b.Path -PassThru -ArgumentList ('--user-data-dir="{0}" --load-extension="{1}" --no-first-run --no-default-browser-check --new-window "http://127.0.0.1:{2}/start"' -f $profileDir, $ext, $port)
    while (-not $run.done) {
      $waited = ((Get-Date) - $began).TotalSeconds
      if ($run.lastBeat) { $quiet = ((Get-Date) - $run.lastBeat).TotalSeconds; if ($quiet -gt 200 -or ($quiet -gt 90 -and $process.HasExited)) { Say '   The test window was closed or stopped answering.' 'Yellow'; break } }
      elseif ($waited -gt 600) { Say '   The test copy was not added within 10 minutes. Nothing was tested.' 'Yellow'; break }
      if (-not $listener.Pending()) { Start-Sleep -Milliseconds 15; continue }
      $client = $listener.AcceptTcpClient(); $client.ReceiveTimeout = 15000; $client.SendTimeout = 15000
      try {
        $stream = $client.GetStream(); $r = Read-Request $stream; if (-not $r) { continue }
        if ($r.headers['host'] -ne "127.0.0.1:$port") { Send-Answer $stream '403 Forbidden' 'text/plain' $Utf8.GetBytes('no'); continue }
        if ($r.method -eq 'GET') {
          if ($r.path -eq '/start') { Send-Answer $stream '200 OK' $Types['.html'] $Utf8.GetBytes($start) }
          elseif ($r.path -eq '/state') { $own = (Test-Path (Join-Path $profileDir 'Local State')) -or (Test-Path (Join-Path $profileDir 'Default')); Send-Answer $stream '200 OK' 'application/json' $Utf8.GetBytes((@{ profileOk = $own } | ConvertTo-Json -Compress)) }
          elseif ($r.path -match '^/pages/(chat|clicks)\.html$') { Send-Answer $stream '200 OK' $Types['.html'] ([IO.File]::ReadAllBytes((Join-Path $Root "pages/$($Matches[1]).html"))) }
          elseif ($r.path -match '^/busy/([\w.-]+)$') { $n = $Matches[1]; $run.busy++; if ($run.busy -eq 1) { Send-Answer $stream '429 Too Many Requests' 'text/plain' $Utf8.GetBytes('later') "Retry-After: 2`r`n" } else { Send-Media $stream $r $n $run } }
          elseif ($r.path -match '^/(media|cut)/([\w.-]+)$') { $r.kind = $Matches[1]; Send-Media $stream $r $Matches[2] $run }
          else { Send-Answer $stream '404 Not Found' 'text/plain' $Utf8.GetBytes('not here') }
        }
        elseif ($r.method -eq 'POST' -and $r.headers['x-qa'] -eq $token) {
          $answer = '{}'; $text = ''; if ($r.path -notlike '/file/*') { $text = $Utf8.GetString($r.body) }
          $run.lastBeat = Get-Date
          if ($r.path -eq '/log') { [void]$run.log.AppendLine((Hide $text)); $color = 'Gray'; if ($text -match '^  PASSED') { $color = 'Green' } elseif ($text -match '^  FAILED') { $color = 'Red' } elseif ($text -match '^  N/A') { $color = 'Yellow' }; Say ('   ' + $text) $color }
          elseif ($r.path -match '^/file/([\w.-]+)$') { [IO.File]::WriteAllBytes((Join-Path $run.outputs $Matches[1]), $r.body) }
          elseif ($r.path -match '^/report\.(json|html)$') { [IO.File]::WriteAllText((Join-Path $folder "report.$($Matches[1])"), (Hide $text), $Utf8) }
          elseif ($r.path -eq '/verify') { $answer = (Test-WithFFmpeg $run ($text | ConvertFrom-Json)) | ConvertTo-Json -Depth 8 -Compress }
          elseif ($r.path -eq '/done') { $run.done = $true; $run.failed = [int]$text }
          Send-Answer $stream '200 OK' 'application/json' $Utf8.GetBytes($answer)
        }
        else { Send-Answer $stream '403 Forbidden' 'text/plain' $Utf8.GetBytes('no') }
      } catch { [void]$run.log.AppendLine('connection: ' + (Hide $_.Exception.Message)) } finally { $client.Close() }
    }
  } finally {
    $listener.Stop(); [IO.File]::WriteAllText((Join-Path $folder 'log.txt'), $run.log.ToString(), $Utf8)
    # The test page closes its own windows. If the browser started here is still running after that, only this one is ended.
    # The throwaway profile is removed once the browser has let go of it.
    if ($process) { try { if (-not $process.WaitForExit(9000)) { [void]$process.CloseMainWindow(); if (-not $process.WaitForExit(4000)) { $process.Kill() } } } catch { } }
    for ($i = 0; $i -lt 30 -and (Test-Path -LiteralPath $profileDir); $i++) { Start-Sleep -Milliseconds 700; try { Remove-Item -LiteralPath $profileDir -Recurse -Force -ErrorAction Stop } catch { } }
    if (Test-Path -LiteralPath $profileDir) { Say "   Please close the test window. Its throwaway folder can then be deleted: $profileDir" 'Yellow' }
  }
  return $run.failed
}

# ---- start ----
Say ''; Say 'Reel Catcher QA for Windows' 'White'; Say 'Local tests with synthetic clips in a throwaway browser profile. Nothing is uploaded.'; Say ''
if ($PSVersionTable.PSVersion.Major -lt 5) { Say "This needs PowerShell 5.1, which is part of Windows 10 and 11. Found: $($PSVersionTable.PSVersion)" 'Red'; exit 2 }
foreach ($need in 'extension/manifest.json', 'extension/qa/qa.html', 'extension/qa/files.json', 'media/video.mp4', 'pages/start.html') { if (-not (Test-Path -LiteralPath (Join-Path $Root $need))) { Say "A file is missing: $need. Extract the whole ZIP again, then start this from the new folder." 'Red'; exit 2 } }
$found = @(Find-Browsers)
if ($BrowserPath) { if (-not (Test-Path -LiteralPath $BrowserPath -PathType Leaf)) { Say "There is no program at $BrowserPath" 'Red'; exit 2 }; $id = 'chromium'; if ($BrowserPath -match 'opera|launcher') { $id = 'opera' } elseif ($BrowserPath -match 'msedge') { $id = 'edge' }; $found = @(New-Object PSObject -Property @{ Id = $id; Name = [IO.Path]::GetFileNameWithoutExtension($BrowserPath); Path = $BrowserPath; Version = (Get-Item -LiteralPath $BrowserPath).VersionInfo.ProductVersion }) }
if (-not $found.Count) { Say 'No supported browser was found (Opera, Opera GX, Chrome, Edge, Brave, Vivaldi, Chromium).' 'Red'; Say 'If yours is installed somewhere else, start this again with:  RUN-WINDOWS-QA.cmd -BrowserPath "C:\full\path\to\browser.exe"'; exit 2 }
$i = 0; foreach ($b in $found) { $i++; Say ("  {0}  {1} {2}" -f $i, $b.Name, $b.Version) 'White' }
$ffmpeg = (Get-Command ffprobe -ErrorAction SilentlyContinue) -and (Get-Command ffmpeg -ErrorAction SilentlyContinue); Say ''
if ($ffmpeg) { Say 'FFmpeg found: finished files are also checked with it.' } else { Say 'FFmpeg not found. That is fine: finished files are then checked by the browser only.' }
if ($List) { exit 0 }
$chosen = @()
if ($All -or $BrowserPath) { $chosen = $found }
elseif ($Browser) { $chosen = @($found | Where-Object { $_.Id -eq $Browser }); if (-not $chosen.Count) { Say "Not found: $Browser. Found here: $(($found | ForEach-Object { $_.Id }) -join ', ')" 'Red'; exit 2 } }
elseif ($found.Count -eq 1) { $chosen = $found }
else { while (-not $chosen.Count) { $a = Read-Host 'Which one? Type its number, or A for all'; if ($a -match '^[aA]$') { $chosen = $found } elseif ($a -match '^\d+$' -and [int]$a -ge 1 -and [int]$a -le $found.Count) { $chosen = @($found[[int]$a - 1]) } } }
if (-not $Results) { $Results = Join-Path $Root 'results' }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'; $target = Join-Path $Results $stamp; New-Item -ItemType Directory -Force -Path $target | Out-Null
$rows = @()
foreach ($b in $chosen) {
  $folder = Join-Path $target $b.Id; New-Item -ItemType Directory -Force -Path $folder | Out-Null; $failed = -1
  try { $failed = @(Invoke-Check $b $folder)[-1] } catch { Say ('   Stopped: ' + $_.Exception.Message) 'Red'; [IO.File]::WriteAllText((Join-Path $folder 'stopped.txt'), (Hide ($_ | Out-String)), $Utf8) }
  $rows += New-Object PSObject -Property @{ id = $b.Id; name = $b.Name; version = $b.Version; failed = $failed; report = (Test-Path (Join-Path $folder 'report.html')) }
}
$computer = Get-Computer; [IO.File]::WriteAllText((Join-Path $target 'computer.json'), (Hide (@{ computer = $computer; browsers = $rows } | ConvertTo-Json -Depth 5)), $Utf8)
$zip = Join-Path $target 'Reel-Catcher-QA-results.zip'; $parts = @(Get-ChildItem -LiteralPath $target | Where-Object { $_.Name -ne 'Reel-Catcher-QA-results.zip' } | ForEach-Object { $_.FullName })
try { Compress-Archive -Path $parts -DestinationPath $zip -Force } catch { Say ('The ZIP could not be made: ' + $_.Exception.Message + ' The results are in the folder.') 'Yellow'; $zip = '' }
Say ''; Say 'Finished' 'White'
foreach ($r in $rows) { if ($r.failed -eq 0) { Say "  $($r.name): no failures" 'Green' } elseif ($r.failed -gt 0) { Say "  $($r.name): $($r.failed) failed, see the report" 'Red' } else { Say "  $($r.name): not finished" 'Yellow' } }
Say "  Results: $target"; if ($zip) { Say '  To pass them on, use Reel-Catcher-QA-results.zip in that folder. It holds no personal files; look inside first if you like.' }
if (-not $NoOpen) { foreach ($r in $rows) { if ($r.report) { try { Invoke-Item -LiteralPath (Join-Path (Join-Path $target $r.id) 'report.html') } catch { } } } }
if (@($rows | Where-Object { $_.failed -ne 0 }).Count) { exit 1 }
exit 0
