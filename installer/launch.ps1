<#
  Schematic Editor - launcher (the shortcuts start it through launch.vbs, without a console window).
  1. asks GitHub for the latest release of the editor; a newer one is downloaded, checked against SHA256SUMS.txt and
     installed by its own installer (the current version stays in app.prev). No network, no update: it just starts.
     A download that is not done in a few seconds (a slow connection) goes on while the editor opens with the version
     it has; the release is installed once it is here, and the editor offers to restart into it (as in 4).
  2. opens the editor in an Edge app window with its own profile (..\edge), telling it how it was started:
     launcher=auto|off (whether this install updates itself: config.json autoUpdate), repo, latest and at (the latest
     release found at this start, and when; only when GitHub was asked and answered, and not while that release is
     still downloading: the editor would take it for one that could not be installed) and updated (the release just
     installed). An install whose app folder is missing (an update that failed half way) gets the editor before
     (app.prev) back first.
  3. gives the shortcuts the window's taskbar identity, so a pinned shortcut and the window share one taskbar button
  4. with updates on, stays while the editor is open: asks GitHub again every hour and installs a newer release as
     soon as it is out (downloaded and checked first, so a launcher started meanwhile does not wait for it). The
     question is conditional (the ETag of the last answer), but without a token GitHub counts it all the same, against
     60 an hour for the address (which the PCs behind an office's router share): when GitHub answers that there were
     too many, the watcher does not ask again before it says. status.js next to this script tells the open editor,
     which offers to restart into the new release (the drawing is kept). One watcher per install; it ends when the
     editor's windows are closed.
  Log: launch.log next to this script.  -NoUpdate: start without asking GitHub (the watcher still runs).
  -NoStart: update only and log the address the editor would be opened at, when it would be opened (tests; a slow
  download is seen through after it); with -WatchPid, then watch while that process runs, as if it were the editor.
  config.json: repo (owner/name), autoUpdate (true/false), api (tests: another address for GitHub's API),
  checkEvery (tests: seconds between the watcher's checks; 3600), stallSeconds (tests: a release's download is given
  up once no data came for that long; 30), downloadSeconds (tests: or once it took that long; 600).
  Plain ASCII on purpose (Windows PowerShell 5.1).
#>
[CmdletBinding()]
param(
    [switch]$NoUpdate,
    [switch]$NoStart,
    [int]$WatchPid = 0,
    [string]$Root = ''
)
# Started from PowerShell 7 (its terminal, a step on GitHub's runners), Windows PowerShell inherits its module path
# and looks there first for the modules it loads as a command is first used: PowerShell 7's, which it cannot use
# (Get-FileHash "is not recognized"). Its own modules first, for this script and what it starts.
$env:PSModulePath = (Join-Path $PSHOME 'Modules') + ';' + $env:PSModulePath
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
if (-not $Root) { $Root = Split-Path -Parent $MyInvocation.MyCommand.Path }
$Log = Join-Path $Root 'launch.log'
try { if ((Test-Path -LiteralPath $Log) -and (Get-Item -LiteralPath $Log).Length -gt 262144) { Move-Item -Force -LiteralPath $Log -Destination ($Log + '.old') } } catch { }
function Note([string]$msg) { try { Add-Content -LiteralPath $Log -Value ((Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $msg) } catch { } }

. (Join-Path $Root 'edge.ps1')
$shell = $true
try { . (Join-Path $Root 'shelllink.ps1') } catch { $shell = $false; Note ('taskbar helpers unavailable: ' + $_.Exception.Message) }

# One launcher of this install at a time (a double click must not run two updates; the watcher takes it to install).
# Named after the install's folder, as the watcher's is: another install (a test's) never waits for this one.
$sha = New-Object System.Security.Cryptography.SHA1Managed
$rootId = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Root.ToLowerInvariant()))).Replace('-', '').Substring(0, 16)
$mutex = New-Object System.Threading.Mutex($false, ('Local\AmcaSchematicEditorLauncher-' + $rootId))
function Lock { try { return $mutex.WaitOne(120000) } catch [System.Threading.AbandonedMutexException] { return $true } }
function Unlock { try { $mutex.ReleaseMutex() } catch { } }
function Now { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
$VersionRe = '^[0-9]+(\.[0-9]+){1,3}$'
function Read-Version {
    $v = '0.0.0'
    try { $v = (Get-Content -Raw -LiteralPath (Join-Path $Root 'version.txt')).Trim() } catch { }
    if ($v -notmatch $VersionRe) { $v = '0.0.0' }
    return $v
}
function Test-Newer([string]$a, [string]$b) { try { return ([version]$a) -gt ([version]$b) } catch { return $false } }
# Tried again for up to 15 s: Windows refuses to rename or delete a folder for a moment while a virus scanner or the
# indexer holds it (as install.ps1 does)
function Retry([scriptblock]$op) {
    for ($i = 1; ; $i++) {
        try { & $op; return }
        catch { if ($i -ge 60) { throw }; Start-Sleep -Milliseconds 250 }
    }
}

# Downloads. Invoke-WebRequest -TimeoutSec bounds only the wait for the answer's headers, so a connection that stalls
# or trickles after them (a dead socket after sleep, a VPN that drops, a proxy that scans) kept a launcher, and the
# user, waiting 5 minutes or for ever. GitHub's answer (a little JSON) gets a deadline for all of it (Get-Web). A
# release's files are given up only once no data came for a while or they took far too long (Start-Web, Wait-Web), so a
# connection that is slow but works (poor mobile coverage, a busy VPN) still gets them. An error answer throws its
# WebException (its Response: what the server answered); a connection that failed throws its cause and the address
# (Get-WebError).
function New-Web([hashtable]$headers = @{}) {
    try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }
    $wc = New-Object System.Net.WebClient
    $wc.Headers['User-Agent'] = 'schematic-editor-launcher'
    foreach ($k in $headers.Keys) { $wc.Headers[$k] = $headers[$k] }
    return $wc
}
# What a download that failed ($task) throws. An error answer: its WebException as it is (Get-Release reads its Response:
# 304, 403, 429). A connection that failed (refused, reset, dropped half way): the innermost cause and the address, as
# WebClient says only 'An exception occurred during a WebClient request.' and puts the cause inside.
function Get-WebError($task, [string]$uri) {
    $e = $task.Exception.InnerException
    if (-not ($e -is [Net.WebException]) -or $e.Response) { return $e }
    $why = $e.Message
    for ($x = $e.InnerException; $x; $x = $x.InnerException) { if ($x.Message) { $why = $x.Message } }
    return ($why.TrimEnd('.') + ': ' + $uri)
}
# The answer's bytes and headers, within $seconds
function Get-Web([string]$uri, [double]$seconds, [hashtable]$headers = @{}) {
    $wc = New-Web $headers
    try {
        $task = $wc.DownloadDataTaskAsync($uri)
        if ([Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]@($task), [int]($seconds * 1000)) -lt 0) {
            $wc.CancelAsync()
            throw ('no answer within ' + $seconds + ' s (the connection stalled or is too slow): ' + $uri)
        }
        if ($task.IsFaulted) { throw (Get-WebError $task $uri) }
        if ($task.IsCanceled) { throw ('download cancelled: ' + $uri) }
        return @{ Data = $task.Result; Headers = $wc.ResponseHeaders }
    } finally { $wc.Dispose() }
}
# A file's download, begun; it goes on by itself while the launcher does other things (opens the editor)
function Start-Web([string]$uri, [string]$file) {
    $wc = New-Web
    $t = Now
    return @{ Client = $wc; Task = $wc.DownloadFileTaskAsync($uri, $file); Uri = $uri; File = $file; Start = $t; Seen = $t; Size = [long]0 }
}
function Stop-Web($d) {
    $d.Client.CancelAsync()
    [void][Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]@($d.Task), 5000)     # until its file is closed
    $d.Client.Dispose()
}
# Waits up to $ms (-1: until it ends) for a download: $true once it is done, $false while it goes on. It is given up
# (thrown) once no data came for $stall s, or after $cap s in all. The data is seen as the file grows, looked at every
# second; it is written 4 KB at a time, so less than that in $stall s (a trickle of a few bytes) counts as none.
function Wait-Web($d, [long]$ms) {
    $until = [long]::MaxValue
    if ($ms -ge 0) { $until = (Now) + $ms }
    while (-not $d.Task.IsCompleted) {
        $left = $until - (Now)
        if ($left -le 0) { return $false }
        if ([Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]@($d.Task), [int][Math]::Min([long]1000, $left)) -ge 0) { break }
        $size = [long]0
        try { $size = (New-Object IO.FileInfo $d.File).Length } catch { }
        if ($size -ne $d.Size) { $d.Size = $size; $d.Seen = Now }
        if ((Now) - $d.Seen -ge $stall * 1000) {
            Stop-Web $d
            throw ('no data for ' + $stall + ' s (the connection stalled): ' + $d.Uri)
        }
        if ((Now) - $d.Start -ge $cap * 1000) {
            Stop-Web $d
            throw ('not downloaded within ' + $cap + ' s (the connection is too slow): ' + $d.Uri)
        }
    }
    $d.Client.Dispose()
    if ($d.Task.IsFaulted) {
        # (an error answer to a release file: launch.log names the file, as it does for a connection that failed)
        $e = Get-WebError $d.Task $d.Uri
        if ($e -is [Net.WebException]) { throw ($e.Message.TrimEnd('.') + ': ' + $d.Uri) }
        throw $e
    }
    if ($d.Task.IsCanceled) { throw ('download cancelled: ' + $d.Uri) }
    return $true
}

# GitHub's latest release, asked again with the ETag of the last answer (304 = the same). GitHub leaves a 304 out of
# its rate limit only for requests with a token, and these have none: each question counts (60 an hour an address).
$script:etag = ''
$script:release = $null
# When GitHub refuses for too many requests (403, 429): not asked again before its Retry-After (seconds, or a date), or
# else the reset of its limit (X-RateLimit-Reset, once X-RateLimit-Remaining is 0), or else a minute, as GitHub asks;
# a day at most. The watcher's next check is then that late, if not later.
$script:notBefore = [long]0
function Set-NotBefore($resp) {
    $wait = 60
    [long]$n = 0
    $date = [DateTime]::MinValue
    $ra = [string]$resp.Headers['Retry-After']
    if ([long]::TryParse($ra, [ref]$n)) { $wait = $n }
    elseif ($ra -and [DateTime]::TryParse($ra, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]'AssumeUniversal, AdjustToUniversal', [ref]$date)) {
        $wait = ($date - [DateTime]::UtcNow).TotalSeconds
    } elseif ([string]$resp.Headers['X-RateLimit-Remaining'] -eq '0' -and [long]::TryParse([string]$resp.Headers['X-RateLimit-Reset'], [ref]$n)) {
        $wait = $n - [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    }
    $wait = [Math]::Min([Math]::Max([double]$wait, 1), 86400)
    $script:notBefore = (Now) + [long]($wait * 1000)
}
function Get-Release {
    $h = @{ 'Accept' = 'application/vnd.github+json' }
    if ($script:etag -and $script:release) { $h['If-None-Match'] = $script:etag }
    $uri = $api + '/repos/' + $repo + '/releases/latest'
    try {
        $r = Get-Web $uri 8 $h
    } catch {
        $resp = $_.Exception.Response
        $code = 0
        if ($resp) { try { $code = [int]$resp.StatusCode } catch { } }
        if ($code -eq 304 -and $script:release) { return $script:release }
        if ($code -eq 403 -or $code -eq 429) {
            Set-NotBefore $resp
            throw ('GitHub answered ' + $code + ' (too many requests from this address?): not asked again before ' +
                [DateTimeOffset]::FromUnixTimeMilliseconds($script:notBefore).LocalDateTime.ToString('yyyy-MM-dd HH:mm:ss'))
        }
        # another error answer (404: a repository that config.json names wrongly, or one with no release; 500): launch.log
        # names the address, as it does for a connection that failed
        if ($resp) { throw ($_.Exception.Message.TrimEnd('.') + ': ' + $uri) }
        throw
    }
    # an answer that is not a release (not JSON) came from something else on the way (a network's sign-in page, a
    # proxy): launch.log says so, with the address
    # (an empty answer, or JSON that is no release, is not one either: the cached release and its ETag are kept)
    $rel = $null
    try { $rel = [Text.Encoding]::UTF8.GetString($r.Data) | ConvertFrom-Json } catch { }
    if (-not $rel -or -not $rel.tag_name) { throw ('the answer was not a release from GitHub (a sign-in page of the network?): ' + $uri) }
    $script:release = $rel
    $script:etag = [string]$r.Headers['ETag']
    return $script:release
}
function Get-Tag($rel) {
    $tag = ([string]$rel.tag_name) -replace '^v', ''
    if ($tag -match $VersionRe) { return $tag }
    return ''
}

# A release's download, begun (Wait-Package sees it through). Each launcher has a folder of its own for it,
# update\<its process id>: the watcher and a launcher started meanwhile may both download one.
function Start-Package($rel, [string]$tag) {
    $zipName = 'SchematicEditor-' + $tag + '.zip'
    $zip = $rel.assets | Where-Object { $_.name -eq $zipName } | Select-Object -First 1
    $sums = $rel.assets | Where-Object { $_.name -eq 'SHA256SUMS.txt' } | Select-Object -First 1
    if (-not $zip -or -not $sums) { throw ('release ' + $tag + ' lacks ' + $zipName + ' or SHA256SUMS.txt') }
    Note ('updating ' + (Read-Version) + ' -> ' + $tag)
    $base = Join-Path $Root 'update'
    # what a launcher that was ended half way left (a shutdown, the uninstaller): long over after an hour
    foreach ($old in @(Get-ChildItem -Force -LiteralPath $base -ErrorAction SilentlyContinue)) {
        if ($old.CreationTimeUtc -lt [DateTime]::UtcNow.AddHours(-1)) { Remove-Item -Recurse -Force -LiteralPath $old.FullName -ErrorAction SilentlyContinue }
    }
    $dl = Join-Path $base ([string]$PID)
    try {
        if (Test-Path -LiteralPath $dl) { Remove-Item -Recurse -Force -LiteralPath $dl }
        New-Item -ItemType Directory -Force -Path $dl | Out-Null
        return @{ Tag = $tag; Dir = $dl; Name = $zipName; SumsUri = $sums.browser_download_url; Sums = $null; Ready = $false
            Zip = (Start-Web $zip.browser_download_url (Join-Path $dl $zipName)) }
    } catch { Remove-Package $dl; throw }
}
# Waits up to $ms (-1: until it ends) for a release's download, then gets SHA256SUMS.txt, checks the zip against it and
# unpacks it (pkg, in its folder): $true once that is done, $false while it still downloads. A download that fails
# throws (its folder is removed).
function Wait-Package($p, [long]$ms) {
    $until = [long]-1
    if ($ms -ge 0) { $until = (Now) + $ms }
    $left = { if ($until -lt 0) { -1 } else { [Math]::Max([long]0, $until - (Now)) } }
    try {
        if (-not (Wait-Web $p.Zip (& $left))) { return $false }
        if (-not $p.Sums) { $p.Sums = Start-Web $p.SumsUri (Join-Path $p.Dir 'SHA256SUMS.txt') }
        if (-not (Wait-Web $p.Sums (& $left))) { return $false }
        if (-not $p.Ready) {
            $zipPath = Join-Path $p.Dir $p.Name
            $want = ''
            foreach ($line in (Get-Content -LiteralPath (Join-Path $p.Dir 'SHA256SUMS.txt'))) {
                $parts = $line.Trim() -split '\s+\*?', 2
                if ($parts.Count -eq 2 -and $parts[1] -eq $p.Name) { $want = $parts[0] }
            }
            $got = Get-Sha256 $zipPath
            if (-not $want -or $want.ToLowerInvariant() -ne $got.ToLowerInvariant()) { throw ('checksum of ' + $p.Name + ' does not match SHA256SUMS.txt') }
            Expand-Archive -LiteralPath $zipPath -DestinationPath (Join-Path $p.Dir 'pkg') -Force
            $p.Ready = $true
        }
        return $true
    } catch { Remove-Package $p.Dir; throw }
}
# A file's SHA-256 (hex), by .NET itself: no module to load
function Get-Sha256([string]$path) {
    $sha = [Security.Cryptography.SHA256]::Create()
    $fs = [IO.File]::OpenRead($path)
    try { return ([BitConverter]::ToString($sha.ComputeHash($fs)) -replace '-', '') } finally { $fs.Dispose(); $sha.Dispose() }
}
function Remove-Package([string]$dl) {
    if (-not $dl) { return }
    Remove-Item -Recurse -Force -LiteralPath $dl -ErrorAction SilentlyContinue
    try { [IO.Directory]::Delete((Join-Path $Root 'update')) } catch { }     # once no other launcher's is in it
}
# Run a downloaded release's installer: $true once installed
function Install-Package([string]$dl, [string]$tag) {
    $inst = Join-Path $dl 'pkg\installer\install.ps1'
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $inst -Root $Root -Update -NoLaunch 2>&1 | Out-String
    $code = $LASTEXITCODE
    Note ('installer of ' + $tag + ':' + [Environment]::NewLine + $out.Trim())
    if ($code -eq 0) { Note ('updated to ' + $tag); return $true }
    Note ('the installer of ' + $tag + ' failed (exit ' + $code + '); keeping ' + (Read-Version))
    return $false
}
# Sees a release's download through and installs it, under the launcher lock (not held while it downloads: a launcher
# started meanwhile does not wait for it, however slow), unless a launcher started meanwhile has. Whether it failed
# ($what: launch.log says why), or $null when the lock was not had (another launcher is updating).
function Complete-Package($p, [string]$what) {
    try {
        [void](Wait-Package $p (-1))
        if (-not (Lock)) { Note ('another launcher has been updating for 2 minutes: ' + $p.Tag + ' is tried again later'); return $null }
        try {
            if (Test-Newer $p.Tag (Read-Version)) { return (-not (Install-Package $p.Dir $p.Tag)) }
            return $false
        } finally { Unlock }
    } catch { Note ($what + ': ' + $_.Exception.Message); return $true }
    finally { Remove-Package $p.Dir }
}

$locked = Lock
try {
    $version = Read-Version
    $cfg = $null
    try { $cfg = Get-Content -Raw -LiteralPath (Join-Path $Root 'config.json') | ConvertFrom-Json } catch { }
    $repo = 'amca-ee/Schematic_Editor'
    if ($cfg -and $cfg.repo) { $repo = [string]$cfg.repo }
    $auto = -not ($cfg -and $cfg.autoUpdate -eq $false)
    $api = 'https://api.github.com'
    if ($cfg -and $cfg.api) { $api = ([string]$cfg.api).TrimEnd('/') }
    # A release's download (its zip is about 400 KB) is given up once no data came for $stall s, or after $cap s: a
    # connection that is slow but works still gets it (at 4 KB/s, in under 2 minutes).
    $stall = 30
    if ($cfg -and $cfg.stallSeconds) { try { $stall = [Math]::Max(1, [double]$cfg.stallSeconds) } catch { } }
    $cap = 600
    if ($cfg -and $cfg.downloadSeconds) { try { $cap = [Math]::Max(1, [double]$cfg.downloadSeconds) } catch { } }
    # How long the start waits for it: a fast connection has it by then, and the editor opens with it installed, as
    # before; on a slow one the editor opens meanwhile, with the version it has.
    $startWait = 5

    # ------------------------------------------------------------ 1. update
    $updated = ''
    $latest = ''
    $at = 0
    $tried = 0                          # when GitHub was last asked (status.js: an ask since its last answer failed)
    $pending = $null                    # a release still downloading as the editor opens
    if (-not $locked) { Note 'another launcher has been updating for 2 minutes: not asking GitHub now' }
    if ($auto -and -not $NoUpdate -and $locked) {
        try {
            $tried = Now
            $rel = Get-Release
            # GitHub answered (status.js: checked), as the watcher counts it, whatever the tag; latest only when the tag
            # is a version (not v0.3.1-hotfix)
            $at = Now
            $tag = Get-Tag $rel
            if ($tag) { $latest = $tag }
            if ($tag -and (Test-Newer $tag $version)) {
                $p = Start-Package $rel $tag
                if (Wait-Package $p ($startWait * 1000)) {
                    try { if (Install-Package $p.Dir $tag) { $updated = $tag; $version = $tag } } finally { Remove-Package $p.Dir }
                } else {
                    $pending = $p
                    Note ('the editor starts meanwhile, with ' + $version + ': ' + $tag + ' is still downloading (a slow connection?) and is installed once it is here')
                }
            }
        } catch { Note ('update check: ' + $_.Exception.Message) }
    }

    # an install whose app folder is missing (an update that failed half way) gets the editor before back
    $index = Join-Path $Root 'app\index.html'
    if ($locked -and -not (Test-Path -LiteralPath $index) -and (Test-Path -LiteralPath (Join-Path $Root 'app.prev\index.html'))) {
        try {
            $app = Join-Path $Root 'app'
            if (Test-Path -LiteralPath $app) { Retry { Rename-Item -ErrorAction Stop -LiteralPath $app -NewName ('app.bad-' + (Get-Date).ToString('yyyyMMddHHmmss')) } }
            Retry { Rename-Item -ErrorAction Stop -LiteralPath (Join-Path $Root 'app.prev') -NewName 'app' }
            Note 'no editor in app (an update that failed half way?): the one in app.prev is back'
        } catch { Note ('could not bring app.prev back: ' + $_.Exception.Message) }
    }
} finally { Unlock }

# ------------------------------------------------------------ the watcher (4), chosen before the editor opens
# status.js: what the open editor is told (it reads the file as it opens, then every minute). version: the release
# installed (in app\, perhaps newer than the editor running), latest: the latest found and checked: when (ms), tried:
# when GitHub was last asked (later than checked: that ask got no answer; 0: not asked yet), next: the next check, installing / failed: a release being installed / that could not be (launch.log says why), watching:
# false once this watcher has ended.
function Save-Status([string]$text) {
    $file = Join-Path $Root 'status.js'
    $tmp = $file + '.' + $PID + '.new'          # (one of its own: another launcher may write it meanwhile)
    try {
        [IO.File]::WriteAllText($tmp, $text)
        if (Test-Path -LiteralPath $file) { [IO.File]::Replace($tmp, $file, [NullString]::Value) } else { [IO.File]::Move($tmp, $file) }
    } catch {
        Remove-Item -Force -LiteralPath $tmp -ErrorAction SilentlyContinue
        Note ('status.js not written: ' + $_.Exception.Message)
    }
}
function Write-Status([string]$installing = '') {
    $s = '{"version":"' + (Read-Version) + '","latest":"' + $latest + '","checked":' + $checked + ',"tried":' + $tried + ',"next":' + $next +
        ',"installing":"' + $installing + '","failed":"' + $failed + '","watching":' + $(if ($watching) { 'true' } else { 'false' }) + '}'
    Save-Status ('// written by launch.ps1 for the open editor' + [Environment]::NewLine + 'window.SE_LAUNCHER = ' + $s + ';' + [Environment]::NewLine)
}
# A launcher that does not watch (another one does, for another window) tells the open editor of the release it has
# installed: status.js as the watcher wrote it, with the version installed now
function Set-StatusVersion {
    try {
        $file = Join-Path $Root 'status.js'
        if (-not (Test-Path -LiteralPath $file)) { return }
        $text = [IO.File]::ReadAllText($file)
        $new = $text -replace '"version":"[^"]*"', ('"version":"' + (Read-Version) + '"')
        if ($new -ne $text) { Save-Status $new }
    } catch { Note ('status.js not written: ' + $_.Exception.Message) }
}
function Test-EditorOpen {
    if ($WatchPid) { return [bool](Get-Process -Id $WatchPid -ErrorAction SilentlyContinue) }
    $needle = $profileDir.ToLowerInvariant()
    $n = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($needle) }).Count
    return $n -gt 0
}
# One watcher per install (a second launcher, for a second window, leaves it to the first). Chosen before the editor
# opens, so that status.js says what goes on (a release still downloading) when the editor first reads it; tried again
# once the editor is open (a watcher whose editor was just closed has ended by then).
function Get-Watch { try { return $watch.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { return $true } }
function Start-Watching([string]$installing = '') {
    $script:watching = $true
    # (not before GitHub said, when it refused at the start for too many requests)
    $script:next = [Math]::Max((Now) + [long]($every * 1000), $script:notBefore)
    Write-Status $installing
    Note ('watching for new releases while the editor is open (every ' + $every + ' s)')
}
$every = 3600
if ($cfg -and $cfg.checkEvery) { try { $every = [Math]::Max(1, [double]$cfg.checkEvery) } catch { } }
$poll = [Math]::Min(30, $every)
$failed = ''
$checked = $at
$next = 0
$watching = $false
$own = $false
$watch = $null
if ($auto -and -not ($NoStart -and -not $WatchPid)) {
    $watch = New-Object System.Threading.Mutex($false, ('Local\AmcaSchematicEditorWatch-' + $rootId))
    $own = Get-Watch
    if ($own) { Start-Watching $(if ($pending) { $pending.Tag } else { '' }) }
}
# A release installed at this start by a launcher that does not watch (another one does, for another window): the open
# editor is told now, not at the watcher's next check (up to an hour later)
if ($updated -and -not $own) { Set-StatusVersion }

# ------------------------------------------------------------ 2. start the editor
$q = @(('launcher=' + $(if ($auto) { 'auto' } else { 'off' })), ('repo=' + [Uri]::EscapeDataString($repo)))
# (not a release still downloading: the editor would take it for one that could not be installed; status.js says it is
# being installed)
if ($latest -and -not $pending) { $q += 'latest=' + $latest; $q += 'at=' + $at }
if ($updated) { $q += 'updated=' + $updated }
$url = ([Uri]$index).AbsoluteUri + '?' + ($q -join '&')
$profileDir = Join-Path $Root 'edge'
if ($NoStart) {
    Note ('not started (-NoStart): ' + $url)
} else {
    $edge = Find-Edge
    if (-not $edge) { Note 'Microsoft Edge not found'; exit 1 }
    $edgeArgs = @('--app=' + $url, ('--user-data-dir="' + $profileDir + '"'), '--no-first-run', '--no-default-browser-check')
    Start-Process -FilePath $edge -ArgumentList $edgeArgs
    Note ('started ' + $url)

    # ------------------------------------------------------------ 3. taskbar identity
    if ($shell) {
        try {
            $hwnd = [IntPtr]::Zero
            $deadline = (Get-Date).AddSeconds(25)
            $needle = $profileDir.ToLowerInvariant()
            while ($hwnd -eq [IntPtr]::Zero -and (Get-Date) -lt $deadline) {
                Start-Sleep -Milliseconds 500
                $ids = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($needle) } | ForEach-Object { $_.ProcessId })
                foreach ($p in (Get-Process -Id $ids -ErrorAction SilentlyContinue)) {
                    if ($p.MainWindowHandle -ne [IntPtr]::Zero -and $p.MainWindowTitle -like '*Schematic Editor*') { $hwnd = $p.MainWindowHandle; break }
                }
            }
            if ($hwnd -ne [IntPtr]::Zero) {
                $id = [SeShell]::WindowAppId($hwnd)
                $idFile = Join-Path $Root 'appid.txt'
                $old = ''
                if (Test-Path -LiteralPath $idFile) { $old = (Get-Content -Raw -LiteralPath $idFile).Trim() }
                if ($id) {
                    foreach ($lnk in (Get-SeShortcuts $Root)) {
                        if ([SeShell]::ShortcutAppId($lnk) -ne $id) {
                            if ([SeShell]::SetShortcutAppId($lnk, $id)) { Note ('taskbar identity set on ' + $lnk) } else { Note ('could not write ' + $lnk) }
                        }
                    }
                    if ($id -ne $old) { Set-Content -LiteralPath $idFile -Value $id -Encoding Unicode; Note ('window identity ' + $id) }
                }
            } else { Note 'editor window not found within 25 s (taskbar identity not checked)' }
        } catch { Note ('taskbar identity: ' + $_.Exception.Message) }
    }
}

# ------------------------------------------------------------ 4. new releases while the editor is open
# A release still downloading as the editor opened: installed once it is here (it went on meanwhile), and the editor
# told, which offers to restart into it
if ($pending) {
    $f = Complete-Package $pending 'update check'
    if ($f -eq $true) { $failed = $pending.Tag } elseif ($f -eq $false) { $failed = '' }
    if ($own) { Write-Status } else { Set-StatusVersion }
    $pending = $null
}
if ($watch -and -not $own) {
    $own = Get-Watch
    if ($own) { Start-Watching } else { Note 'another launcher watches for new releases' }
}
if (-not $own) { exit 0 }
$gone = 0
try {
    while ($true) {
        Start-Sleep -Milliseconds ([int]($poll * 1000))
        if (Test-EditorOpen) { $gone = 0 } else { $gone++; if ($gone -ge 2) { break } }
        if ((Now) -lt $next) { continue }
        $next = (Now) + [long]($every * 1000)
        try {
            $tried = Now
            $rel = Get-Release
            $tag = Get-Tag $rel
            $checked = Now
            if ($tag) { $latest = $tag }
            if ($tag -and (Test-Newer $tag (Read-Version))) {
                Write-Status $tag
                # downloaded and checked first, without the launcher lock: a launcher started meanwhile (the editor
                # opened again) does not wait for the download, however slow; the lock is taken only to install
                try {
                    $f = Complete-Package (Start-Package $rel $tag) 'update while open'
                    if ($f -eq $true) { $failed = $tag } elseif ($f -eq $false) { $failed = '' }
                } catch { $failed = $tag; Note ('update while open: ' + $_.Exception.Message) }
            } elseif ($tag) { $failed = '' }     # installed meanwhile (by a launcher started since): nothing failed
        } catch { Note ('update check while open: ' + $_.Exception.Message) }
        # GitHub refused for too many requests: not asked again before it said
        if ($script:notBefore -gt $next) { $next = $script:notBefore }
        Write-Status
    }
} finally {
    $watching = $false
    Write-Status
    Note 'the editor is closed: watching ends'
    try { $watch.ReleaseMutex() } catch { }
}
exit 0
