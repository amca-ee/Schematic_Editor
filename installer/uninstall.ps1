<#
  Schematic Editor - uninstaller (this Windows user). Settings > Apps runs it, or run it from the install folder.
  Removes the shortcuts, the Apps entry and %LOCALAPPDATA%\Amca\SchematicEditor (the editor, its Edge profile with the
  automatic backup of the open drawing). Drawings you saved to files are not touched.
  Plain ASCII on purpose (Windows PowerShell 5.1).
#>
[CmdletBinding()]
param(
    [string]$Root = '',
    [switch]$Yes
)
$ErrorActionPreference = 'Continue'
if (-not $Root) { $Root = Split-Path -Parent $MyInvocation.MyCommand.Path }
Write-Host 'Schematic Editor uninstaller' -ForegroundColor White
Write-Host ('Removes ' + $Root + ' and the shortcuts. Drawings saved to files are kept.')
if (-not $Yes) {
    $a = Read-Host 'Remove Schematic Editor for this user? [y/N]'
    if ($a -notmatch '^[yY]') { Write-Host 'Nothing changed.'; exit 0 }
}
Set-Location -LiteralPath $env:TEMP

# Close the editor's own Edge windows (only those running with its profile).
$needle = (Join-Path $Root 'edge').ToLowerInvariant()
Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($needle) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1

# Shortcuts
$list = @()
$sc = Join-Path $Root 'shortcuts.txt'
if (Test-Path -LiteralPath $sc) { $list += Get-Content -LiteralPath $sc | Where-Object { $_ } }
$list += (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Schematic Editor.lnk')
foreach ($l in $list) { Remove-Item -Force -LiteralPath $l -ErrorAction SilentlyContinue }

Remove-Item -Recurse -Force -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AmcaSchematicEditor' -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force -LiteralPath $Root -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath $Root) { Write-Host ('Some files could not be removed (in use?): ' + $Root) -ForegroundColor Yellow }
else { Write-Host 'Schematic Editor has been removed.' -ForegroundColor Green }
