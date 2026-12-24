@echo off
rem Starts the store and the shop server (Java) at http://localhost:8080 and opens it in your browser.
rem Needs Java 25 or newer (https://adoptium.net) and MySQL. Close this window to stop the store.
cd /d "%~dp0backend"
where java >nul 2>nul
if errorlevel 1 (
  echo Java 25 or newer is not installed. Get it from https://adoptium.net and start again.
  pause
  exit /b 1
)
set "JAVA_VERSION="
for /f "tokens=3" %%V in ('java -version 2^>^&1 ^| findstr /i "version"') do set "JAVA_VERSION=%%~V"
for /f "tokens=1 delims=." %%V in ("%JAVA_VERSION%") do set "JAVA_MAJOR=%%V"
if not defined JAVA_MAJOR (
  echo Could not determine the Java version. Install Java 25 or newer and start again.
  pause
  exit /b 1
)
if %JAVA_MAJOR% LSS 25 (
  echo Java 25 or newer is required. The detected Java version is %JAVA_VERSION%.
  pause
  exit /b 1
)
if not exist target\classes (
  echo Starting for the first time: downloading Maven and the Java libraries. This takes a few minutes, only once...
)
set OPEN_BROWSER=1
call mvnw.cmd -q spring-boot:run
pause
