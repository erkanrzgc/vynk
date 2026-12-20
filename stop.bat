@echo off
chcp 65001 >nul
:: Cleanly stop the background Vynk local server
node "%~dp0vynk.js" down
exit /b %ERRORLEVEL%
