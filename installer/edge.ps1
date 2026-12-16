<#
  Schematic Editor - where Microsoft Edge is (dot-sourced by install.ps1 and launch.ps1). Plain ASCII on purpose.
#>
function Find-Edge {
    $cands = @()
    foreach ($hive in @('HKCU', 'HKLM')) {
        try {
            $p = (Get-ItemProperty -Path ($hive + ':\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe') -ErrorAction Stop).'(default)'
            if ($p) { $cands += $p.Trim('"') }
        } catch { }
    }
    foreach ($base in @(${env:ProgramFiles(x86)}, $env:ProgramFiles, (Join-Path $env:LOCALAPPDATA 'Microsoft'))) {
        if ($base) { $cands += (Join-Path $base 'Microsoft\Edge\Application\msedge.exe'); $cands += (Join-Path $base 'Edge\Application\msedge.exe') }
    }
    foreach ($c in $cands) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
    return $null
}
