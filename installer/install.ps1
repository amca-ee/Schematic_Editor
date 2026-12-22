<#
  Schematic Editor - installer and updater for one Windows user (no administrator rights needed).
  The release zip holds this folder (installer\) and the editor (app\). The launcher runs the same script from a newer
  release to update, so every version installs itself the same way.

  1. checks for Microsoft Edge (the editor runs in an Edge app window, with its own profile)
  2. copies the editor to %LOCALAPPDATA%\Amca\SchematicEditor\app (the previous version stays in app.prev)
  3. copies the launcher, the uninstaller and the icon next to it
  4. adds Start-menu and desktop shortcuts (pin either to the taskbar) and an entry in Settings > Apps
  5. starts the editor

  Nothing needs Python or Node. Your drawings are files you save; the editor also keeps the open drawing in its
  Edge profile (%LOCALAPPDATA%\Amca\SchematicEditor\edge).
  Log: %LOCALAPPDATA%\Amca\SchematicEditor\install.log
  Plain ASCII on purpose (Windows PowerShell 5.1 reads scripts without a BOM in the ANSI code page).
#>
[CmdletBinding()]
param(
    [string]$Root = '',              # where to install (default %LOCALAPPDATA%\Amca\SchematicEditor)
    [string]$StartMenu = '',         # folder for the Start-menu shortcut (default: the user's Programs folder)
    [switch]$NoDesktopShortcut,
    [switch]$NoShortcuts,            # tests: no shortcuts and no Apps entry
    [switch]$NoAppsEntry,            # tests: shortcuts, but no entry in Settings > Apps
    [switch]$NoLaunch,
    [switch]$Update                  # run by the launcher: keep the shortcuts the user has, no questions
)
# Started from PowerShell 7 (its terminal, a step on GitHub's runners), Windows PowerShell inherits its module path
# and looks there first for the modules it loads as a command is first used: PowerShell 7's, which it cannot use
# (Get-FileHash "is not recognized"). Its own modules first, for this script and what it starts.
$env:PSModulePath = (Join-Path $PSHOME 'Modules') + ';' + $env:PSModulePath
$ErrorActionPreference = 'Stop'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Pkg  = Split-Path -Parent $Here
if (-not $Root) { $Root = Join-Path $env:LOCALAPPDATA 'Amca\SchematicEditor' }
if (-not $StartMenu) { $StartMenu = [Environment]::GetFolderPath('Programs') }
New-Item -ItemType Directory -Force -Path $Root | Out-Null
try { Start-Transcript -Path (Join-Path $Root 'install.log') -Append | Out-Null } catch { }

function Step([string]$msg) { Write-Host ''; Write-Host ('==> ' + $msg) -ForegroundColor Cyan }
function Fail([string]$msg) {
    Write-Host ''; Write-Host ('ERROR: ' + $msg) -ForegroundColor Red
    try { Stop-Transcript | Out-Null } catch { }
    exit 1
}

# ---------------------------------------------------------------- what is being installed
$AppSrc = Join-Path $Pkg 'app'
$VerJs  = Join-Path $AppSrc 'version.js'
if (-not (Test-Path -LiteralPath (Join-Path $AppSrc 'index.html')) -or -not (Test-Path -LiteralPath $VerJs)) {
    Fail ('No editor next to this script (' + $AppSrc + '). Run Install.cmd from the unzipped release folder.')
}
$m = [regex]::Match((Get-Content -Raw -LiteralPath $VerJs), "SE_VERSION\s*=\s*'([0-9]+\.[0-9]+\.[0-9]+)'")
if (-not $m.Success) { Fail ('No version in ' + $VerJs) }
$Version = $m.Groups[1].Value
Write-Host ('Schematic Editor ' + $Version + ' -> ' + $Root) -ForegroundColor White

# ---------------------------------------------------------------- 1. Edge
Step 'Microsoft Edge'
. (Join-Path $Here 'edge.ps1')
$Edge = Find-Edge
if (-not $Edge) { Fail 'Microsoft Edge was not found. Install it from https://www.microsoft.com/edge and run this again.' }
Write-Host $Edge

# ---------------------------------------------------------------- 2. the editor
# Copied into app.new, then swapped in: the editor before goes to app.prev. A virus scanner or the search indexer may
# hold a folder for a moment just after files were written to it, and Windows then refuses to rename or delete it:
# each step is tried again for up to 15 s. If the new editor still cannot be put in place, the one before is.
function Retry([scriptblock]$op) {
    for ($i = 1; ; $i++) {
        try {
            & $op
            # a TerminatingError line just above in this log was a try that found a folder held: it is done now
            if ($i -gt 1) { Write-Host ('(done at try ' + $i + ': a folder was held for a moment, by a virus scan or Explorer)') }
            return
        }
        catch { if ($i -ge 60) { throw }; Start-Sleep -Milliseconds 250 }
    }
}
Step 'Copying the editor'
$App = Join-Path $Root 'app'
$New = Join-Path $Root 'app.new'
$Prev = Join-Path $Root 'app.prev'
if (Test-Path -LiteralPath $New) { Retry { Remove-Item -Recurse -Force -LiteralPath $New } }
Copy-Item -Recurse -LiteralPath $AppSrc -Destination $New
if (-not (Test-Path -LiteralPath (Join-Path $New 'index.html'))) { Fail 'Copying the editor failed.' }
if (Test-Path -LiteralPath $App) {
    if (Test-Path -LiteralPath $Prev) { Retry { Remove-Item -Recurse -Force -LiteralPath $Prev } }
    Retry { Rename-Item -LiteralPath $App -NewName 'app.prev' }
}
try { Retry { Rename-Item -LiteralPath $New -NewName 'app' } }
catch {
    $why = $_.Exception.Message
    # the editor before back in app (also when an update before this one failed half way and left it in app.prev)
    if (-not (Test-Path -LiteralPath (Join-Path $App 'index.html')) -and (Test-Path -LiteralPath (Join-Path $Prev 'index.html'))) {
        try { Retry { Rename-Item -LiteralPath $Prev -NewName 'app' } } catch { }
    }
    if (Test-Path -LiteralPath (Join-Path $App 'index.html')) { Fail ('The new editor could not be put in place (' + $why + '); the editor before is kept.') }
    Fail ('The new editor could not be put in place (' + $why + '), and the editor before could not be put back: run the installer again.')
}
Set-Content -LiteralPath (Join-Path $Root 'version.txt') -Value $Version -Encoding ASCII

# ---------------------------------------------------------------- 3. launcher, uninstaller, icon
Step 'Launcher'
foreach ($f in @('launch.ps1', 'launch.vbs', 'edge.ps1', 'shelllink.ps1', 'uninstall.ps1', 'schematic.ico')) {
    Copy-Item -Force -LiteralPath (Join-Path $Here $f) -Destination (Join-Path $Root $f)
}
$cfg = Join-Path $Root 'config.json'
if (-not (Test-Path -LiteralPath $cfg)) {
    '{ "repo": "amca-ee/Schematic_Editor", "autoUpdate": true }' | Set-Content -LiteralPath $cfg -Encoding ASCII
} else {
    # the repository moved to amca-ee: an install that still has the old address follows it (a config.json that
    # cannot be read or written stays as it is: the install goes on)
    $old = '"emre-gurpinar/Schematic_Editor"'    # the old address
    try {
        $text = Get-Content -Raw -LiteralPath $cfg
        if ($text) {
            $moved = [regex]::Replace($text, [regex]::Escape($old), '"amca-ee/Schematic_Editor"', 'IgnoreCase')
            if ($moved -ne $text) { Set-Content -LiteralPath $cfg -Value $moved.TrimEnd() -Encoding ASCII }
        }
    } catch {
        Write-Host ('config.json left as it was: ' + $_.Exception.Message) -ForegroundColor Yellow
    }
}

# ---------------------------------------------------------------- 4. shortcuts and the Apps entry
# A fresh install makes them; an update (-Update) refreshes only those the first install made (shortcuts.txt and
# the Apps entry if there is one), so it never adds what the user removed or installed without.
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AmcaSchematicEditor'
$scFile = Join-Path $Root 'shortcuts.txt'
if (-not $NoShortcuts) {
    Step 'Shortcuts'
    . (Join-Path $Root 'shelllink.ps1')
    $appId = ''
    $idFile = Join-Path $Root 'appid.txt'
    if (Test-Path -LiteralPath $idFile) { $appId = (Get-Content -Raw -LiteralPath $idFile).Trim() }
    $list = @()
    if ($Update) {
        if (Test-Path -LiteralPath $scFile) {
            foreach ($l in (Get-Content -LiteralPath $scFile | Where-Object { $_ })) {
                if (Test-Path -LiteralPath $l) { New-SeShortcut -Path $l -Root $Root -AppId $appId; $list += $l }
            }
        }
    } else {
        $menuLnk = Join-Path $StartMenu 'Schematic Editor.lnk'
        New-SeShortcut -Path $menuLnk -Root $Root -AppId $appId
        $list += $menuLnk
        if (-not $NoDesktopShortcut) {
            $deskLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Schematic Editor.lnk'
            New-SeShortcut -Path $deskLnk -Root $Root -AppId $appId
            $list += $deskLnk
        }
    }
    $list | Set-Content -LiteralPath $scFile -Encoding Unicode
    Write-Host ($list -join "`n")
}
$appsEntry = -not $NoShortcuts -and -not $NoAppsEntry -and -not $Update
if ($Update) {
    # only an entry this install made (same folder) is brought up to date
    try { $appsEntry = (Test-Path $key) -and ((Get-ItemProperty -Path $key).InstallLocation -eq $Root) } catch { $appsEntry = $false }
}
if ($appsEntry) {
    New-Item -Force -Path $key | Out-Null
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $props = @{
        DisplayName = 'Schematic Editor'; DisplayVersion = $Version; Publisher = 'Amca';
        DisplayIcon = (Join-Path $Root 'schematic.ico'); InstallLocation = $Root;
        UninstallString = ('"' + $ps + '" -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $Root 'uninstall.ps1') + '"');
        URLInfoAbout = 'https://github.com/amca-ee/Schematic_Editor'
    }
    foreach ($k in $props.Keys) { Set-ItemProperty -Path $key -Name $k -Value $props[$k] }
    Set-ItemProperty -Path $key -Name NoModify -Value 1 -Type DWord
    Set-ItemProperty -Path $key -Name NoRepair -Value 1 -Type DWord
}

Write-Host ''
Write-Host ('Schematic Editor ' + $Version + ' is installed.') -ForegroundColor Green
if (-not $NoShortcuts -and -not $Update) {
    Write-Host 'To pin it: Start > Schematic Editor > right-click > Pin to taskbar (or right-click its taskbar button while it runs).'
}
try { Stop-Transcript | Out-Null } catch { }

# ---------------------------------------------------------------- 5. start
if (-not $NoLaunch) {
    Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\wscript.exe') -ArgumentList ('"' + (Join-Path $Root 'launch.vbs') + '" -NoUpdate')
}
exit 0
