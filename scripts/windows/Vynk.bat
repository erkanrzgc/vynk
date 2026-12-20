@echo off
setlocal
set "VYNK_PORTABLE=1"
set "PORT=34781"
if defined VYNK_PORTABLE_PORT set "PORT=%VYNK_PORTABLE_PORT%"
"%~dp0runtime\node.exe" "%~dp0app\vynk.js" up %*
if not errorlevel 1 exit /b 0
echo Vynk baslatilamadi. Yukaridaki hatayi kontrol edin.
if /i not "%~1"=="--no-open" pause
exit /b 1
