@echo off
rem Secure Chat - double-click to start Docker/MongoDB, the backend and the web app.
rem All the logic is in start.ps1 next to this file.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"
echo.
pause
