@echo off
rem Opens the store at http://localhost:8080 in your browser. Needs Node.js (https://nodejs.org).
rem Close this window to stop the store.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org and start again.
  pause
  exit /b 1
)
node start.mjs
pause
