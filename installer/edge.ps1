<#
  Schematic Editor - where Microsoft Edge is (dot-sourced by install.ps1 and launch.ps1). Plain ASCII on purpose.
#>
function Find-Edge {
    $cands = @()
    foreach ($hive in @('HKCU', 'HKLM')) {
        # (read only when it is there: HKCU's usually is not, which is no error, but reading it would put a
        # 'TerminatingError' line in install.log, as install.ps1's transcript logs it even when it is caught)
        $key = $hive + ':\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe'
        try {
            if (Test-Path -LiteralPath $key) {
                $p = (Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).'(default)'
                if ($p) { $cands += $p.Trim('"') }
            }
        } catch { }
    }
    foreach ($base in @(${env:ProgramFiles(x86)}, $env:ProgramFiles, (Join-Path $env:LOCALAPPDATA 'Microsoft'))) {
        if ($base) { $cands += (Join-Path $base 'Microsoft\Edge\Application\msedge.exe'); $cands += (Join-Path $base 'Edge\Application\msedge.exe') }
    }
    foreach ($c in $cands) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
    return $null
}
