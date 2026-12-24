@echo off
rem Puts the shop online for free (Cloudflare), so every shopper sees what the owner adds, with the photos.
rem Double-click it. Needs Node.js 22.12 or newer (https://nodejs.org) and a free Cloudflare account (it helps you make one).
rem You can run it again any time (to change the owner password, or after the server's code changed).
cd /d "%~dp0cloud"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org and start again.
  pause
  exit /b 1
)
node scripts\setup.mjs
pause
