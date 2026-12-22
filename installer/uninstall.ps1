<#
  Schematic Editor - uninstaller (this Windows user). Settings > Apps runs it, or run it from the install folder.
  Removes the shortcuts, the Apps entry and %LOCALAPPDATA%\Amca\SchematicEditor (the editor, its Edge profile with the
  automatic backup of the open drawing). Drawings you saved to files are not touched.
  Plain ASCII on purpose (Windows PowerShell 5.1).
#>
[CmdletBinding()]
param(
    [string]$Root = '',
    [switch]$Yes,
    [switch]$NoShortcuts             # tests: only the folder (the shortcuts, the taskbar pin and the Apps entry are left)
)
# Started from PowerShell 7 (its terminal, a step on GitHub's runners), Windows PowerShell inherits its module path
# and looks there first for the modules it loads as a command is first used: PowerShell 7's, which it cannot use
# (Get-FileHash "is not recognized"). Its own modules first, for this script and what it starts.
$env:PSModulePath = (Join-Path $PSHOME 'Modules') + ';' + $env:PSModulePath
$ErrorActionPreference = 'Continue'
if (-not $Root) { $Root = Split-Path -Parent $MyInvocation.MyCommand.Path }
Write-Host 'Schematic Editor uninstaller' -ForegroundColor White
Write-Host ('Removes ' + $Root + ' and the shortcuts. Drawings saved to files are kept.')
if (-not $Yes) {
    $a = Read-Host 'Remove Schematic Editor for this user? [y/N]'
    if ($a -notmatch '^[yY]') { Write-Host 'Nothing changed.'; exit 0 }
}
Set-Location -LiteralPath $env:TEMP

# Close the editor's own Edge windows (only those running with its profile),
$needle = (Join-Path $Root 'edge').ToLowerInvariant()
$edge = @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($needle) })
# its launcher, which stays while the editor is open to install new releases,
$launcher = (Join-Path $Root 'launch.ps1').ToLowerInvariant()
$launchers = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($launcher) })
foreach ($p in ($edge + $launchers)) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
# and the installer of a new release that a launcher may be running (from update\ in this folder, or a launcher's
# child; looked for once the launchers are stopped, so that none starts one after): left running, it would go on in
# the folder being removed and keep files in it open
$updates = (Join-Path $Root 'update').ToLowerInvariant() + '\'
$parents = @($launchers | ForEach-Object { $_.ProcessId })
$installers = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and (($parents -contains $_.ParentProcessId) -or ($_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($updates))) })
foreach ($p in $installers) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
$ids = @(($edge + $launchers + $installers) | ForEach-Object { [int]$_.ProcessId })
if ($ids.Count) { Wait-Process -Id $ids -Timeout 5 -ErrorAction SilentlyContinue }

# Shortcuts and the Apps entry
if (-not $NoShortcuts) {
    $list = @()
    $sc = Join-Path $Root 'shortcuts.txt'
    if (Test-Path -LiteralPath $sc) { $list += Get-Content -LiteralPath $sc | Where-Object { $_ } }
    $list += (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Schematic Editor.lnk')
    foreach ($l in $list) { Remove-Item -Force -LiteralPath $l -ErrorAction SilentlyContinue }
    Remove-Item -Recurse -Force -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AmcaSchematicEditor' -ErrorAction SilentlyContinue
}

# what was just stopped (or a virus scanner) may hold a file in it for a moment yet: tried again for up to 10 s
for ($i = 0; ($i -lt 20) -and (Test-Path -LiteralPath $Root); $i++) {
    if ($i) { Start-Sleep -Milliseconds 500 }
    Remove-Item -Recurse -Force -LiteralPath $Root -ErrorAction SilentlyContinue
}
if (Test-Path -LiteralPath $Root) { Write-Host ('Some files could not be removed (in use?): ' + $Root) -ForegroundColor Yellow }
else { Write-Host 'Schematic Editor has been removed.' -ForegroundColor Green }
