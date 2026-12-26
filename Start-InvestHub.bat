@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-InvestHub.ps1"
if errorlevel 1 pause
