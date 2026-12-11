@echo off
cd /d "%~dp0"
title SsaemDesk
where npm >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js is not installed. Please install the LTS version from https://nodejs.org
  pause
  exit /b
)
if not exist node_modules\electron\package.json (
  echo [1/2] First run: installing files. This takes a few minutes...
  call npm install
)
if not exist node_modules\electron\path.txt (
  echo [2/2] Downloading Electron. About 1-2 minutes...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; $v=(Get-Content node_modules\electron\package.json | ConvertFrom-Json).version; Invoke-WebRequest ('https://github.com/electron/electron/releases/download/v{0}/electron-v{0}-win32-x64.zip' -f $v) -OutFile electron.zip; Expand-Archive electron.zip -DestinationPath node_modules\electron\dist -Force; Set-Content node_modules\electron\path.txt 'electron.exe' -NoNewline; Remove-Item electron.zip"
)
echo Starting... Closing this window will also close the program.
call npm start
pause
