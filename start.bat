@echo off
chcp 65001 >nul
:: Launch Vynk local server completely windowless in the background & open standalone app window
node "%~dp0vynk.js" up %*
exit /b %ERRORLEVEL%
