@echo off
cd /d "%~dp0"
title SsaemDesk installer builder
where npm >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js is not installed. Please install the LTS version from https://nodejs.org
  pause
  exit /b
)
echo [1/2] Installing files... (first time takes a few minutes)
call npm install
echo [2/2] Building SsaemDesk installer... (about 3-5 minutes)
call npm run dist
if errorlevel 1 (
  echo [!] Build failed. Please capture this window and send it.
  pause
  exit /b
)
for %%f in (dist\SsaemDesk-Setup-*.exe) do set SETUP=%%f
echo Done: %SETUP%
echo Starting the installer...
start "" "%SETUP%"
explorer dist
