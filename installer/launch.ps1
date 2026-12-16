<#
  Schematic Editor - launcher (the shortcuts start it through launch.vbs, without a console window).
  1. asks GitHub for the latest release of the editor; a newer one is downloaded, checked against SHA256SUMS.txt and
     installed by its own installer (the current version stays in app.prev). No network, no update: it just starts.
  2. opens the editor in an Edge app window with its own profile (..\edge)
  3. gives the shortcuts the window's taskbar identity, so a pinned shortcut and the window share one taskbar button
  Log: launch.log next to this script.  -NoUpdate: start without asking GitHub.  -NoStart: update only (tests).
  config.json: repo (owner/name), autoUpdate (true/false), api (tests: another address for GitHub's API).
  Plain ASCII on purpose (Windows PowerShell 5.1).
#>
[CmdletBinding()]
param(
    [switch]$NoUpdate,
    [switch]$NoStart,
    [string]$Root = ''
)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
if (-not $Root) { $Root = Split-Path -Parent $MyInvocation.MyCommand.Path }
$Log = Join-Path $Root 'launch.log'
try { if ((Test-Path -LiteralPath $Log) -and (Get-Item -LiteralPath $Log).Length -gt 262144) { Move-Item -Force -LiteralPath $Log -Destination ($Log + '.old') } } catch { }
function Note([string]$msg) { try { Add-Content -LiteralPath $Log -Value ((Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $msg) } catch { } }

. (Join-Path $Root 'edge.ps1')
$shell = $true
try { . (Join-Path $Root 'shelllink.ps1') } catch { $shell = $false; Note ('taskbar helpers unavailable: ' + $_.Exception.Message) }

# One launcher at a time (a double click must not run two updates).
$mutex = New-Object System.Threading.Mutex($false, 'Local\AmcaSchematicEditorLauncher')
try { [void]$mutex.WaitOne(120000) } catch [System.Threading.AbandonedMutexException] { }

try {
    $version = '0.0.0'
    try { $version = (Get-Content -Raw -LiteralPath (Join-Path $Root 'version.txt')).Trim() } catch { }
    $cfg = $null
    try { $cfg = Get-Content -Raw -LiteralPath (Join-Path $Root 'config.json') | ConvertFrom-Json } catch { }
    $repo = 'emre-gurpinar/Schematic_Editor'
    if ($cfg -and $cfg.repo) { $repo = [string]$cfg.repo }
    $auto = -not ($cfg -and $cfg.autoUpdate -eq $false)
    $api = 'https://api.github.com'
    if ($cfg -and $cfg.api) { $api = ([string]$cfg.api).TrimEnd('/') }

    # ------------------------------------------------------------ 1. update
    $updated = ''
    if (-not $NoUpdate -and $auto) {
        try {
            try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }
            $h = @{ 'User-Agent' = 'schematic-editor-launcher'; 'Accept' = 'application/vnd.github+json' }
            $rel = Invoke-RestMethod -Uri ($api + '/repos/' + $repo + '/releases/latest') -Headers $h -TimeoutSec 6
            $tag = ([string]$rel.tag_name) -replace '^v', ''
            $newer = $false
            try { $newer = ([version]$tag) -gt ([version]$version) } catch { }
            if ($newer) {
                $zipName = 'SchematicEditor-' + $tag + '.zip'
                $zip = $rel.assets | Where-Object { $_.name -eq $zipName } | Select-Object -First 1
                $sums = $rel.assets | Where-Object { $_.name -eq 'SHA256SUMS.txt' } | Select-Object -First 1
                if (-not $zip -or -not $sums) { throw ('release ' + $tag + ' lacks ' + $zipName + ' or SHA256SUMS.txt') }
                Note ('updating ' + $version + ' -> ' + $tag)
                $dl = Join-Path $Root 'update'
                if (Test-Path -LiteralPath $dl) { Remove-Item -Recurse -Force -LiteralPath $dl }
                New-Item -ItemType Directory -Force -Path $dl | Out-Null
                $zipPath = Join-Path $dl $zipName
                $sumPath = Join-Path $dl 'SHA256SUMS.txt'
                Invoke-WebRequest -UseBasicParsing -Uri $zip.browser_download_url -OutFile $zipPath -Headers @{ 'User-Agent' = 'schematic-editor-launcher' } -TimeoutSec 180
                Invoke-WebRequest -UseBasicParsing -Uri $sums.browser_download_url -OutFile $sumPath -Headers @{ 'User-Agent' = 'schematic-editor-launcher' } -TimeoutSec 60
                $want = ''
                foreach ($line in (Get-Content -LiteralPath $sumPath)) {
                    $parts = $line.Trim() -split '\s+\*?', 2
                    if ($parts.Count -eq 2 -and $parts[1] -eq $zipName) { $want = $parts[0] }
                }
                $got = (Get-FileHash -Algorithm SHA256 -LiteralPath $zipPath).Hash
                if (-not $want -or $want.ToLowerInvariant() -ne $got.ToLowerInvariant()) { throw ('checksum of ' + $zipName + ' does not match SHA256SUMS.txt') }
                $pkg = Join-Path $dl 'pkg'
                Expand-Archive -LiteralPath $zipPath -DestinationPath $pkg -Force
                $inst = Join-Path $pkg 'installer\install.ps1'
                $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
                $out = & $ps -NoProfile -ExecutionPolicy Bypass -File $inst -Root $Root -Update -NoLaunch 2>&1 | Out-String
                $code = $LASTEXITCODE
                Note ('installer of ' + $tag + ':' + [Environment]::NewLine + $out.Trim())
                if ($code -eq 0) { $updated = $tag; Note ('updated to ' + $tag) }
                else { Note ('the installer of ' + $tag + ' failed (exit ' + $code + '); keeping ' + $version) }
                try { Remove-Item -Recurse -Force -LiteralPath $dl } catch { }
            }
        } catch { Note ('update check: ' + $_.Exception.Message) }
    }
} finally { try { $mutex.ReleaseMutex() } catch { } }

# ------------------------------------------------------------ 2. start the editor
if ($NoStart) { exit 0 }
$edge = Find-Edge
if (-not $edge) { Note 'Microsoft Edge not found'; exit 1 }
$index = Join-Path $Root 'app\index.html'
$url = ([Uri]$index).AbsoluteUri
if ($updated) { $url += '?updated=' + $updated }
$profileDir = Join-Path $Root 'edge'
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
exit 0
