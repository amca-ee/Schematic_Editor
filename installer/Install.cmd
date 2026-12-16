@echo off
rem Schematic Editor - double-click to install or update for this Windows user (no administrator rights needed).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer\install.ps1" %*
if errorlevel 1 (
  echo.
  echo The installation failed; see the messages above.
  pause
)
