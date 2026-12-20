@echo off
setlocal
set "VYNK_PORTABLE=1"
set "PORT=34781"
if defined VYNK_PORTABLE_PORT set "PORT=%VYNK_PORTABLE_PORT%"
"%~dp0runtime\node.exe" "%~dp0app\vynk.js" down
exit /b %errorlevel%
