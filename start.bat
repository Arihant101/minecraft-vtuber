@echo off
cd /d "%~dp0"
rem Installs or updates libraries (quick when nothing changed).
call npm install --no-audit --no-fund --loglevel=error
if errorlevel 1 (
  echo.
  echo npm install failed. Is Node.js installed? https://nodejs.org/
  pause
  exit /b 1
)
start "" http://localhost:8417
node server.js
pause
