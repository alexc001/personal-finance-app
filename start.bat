@echo off
setlocal
title Personal Finance
cd /d "%~dp0"

rem ---- Make sure Node.js 20+ is available; install or upgrade it with winget if not ----
call :checknode
if not errorlevel 1 goto haveNode

echo.
echo   This app needs Node.js 20 or newer. Setting it up now...
where winget >nul 2>nul
if errorlevel 1 goto noWinget

where node >nul 2>nul
if errorlevel 1 (
  winget install --id OpenJS.NodeJS.LTS -e --silent --accept-source-agreements --accept-package-agreements
) else (
  winget upgrade --id OpenJS.NodeJS.LTS -e --silent --accept-source-agreements --accept-package-agreements
  if errorlevel 1 winget install --id OpenJS.NodeJS.LTS -e --silent --force --accept-source-agreements --accept-package-agreements
)

rem winget updates PATH for new windows only; point this window at the new install too.
set "PATH=%ProgramFiles%\nodejs;%PATH%"
call :checknode
if errorlevel 1 goto installFailed
echo   Node.js is ready.

:haveNode
if not exist node_modules (
  echo.
  echo   First run: installing app dependencies. This takes a minute or two...
)
rem Runs every time so app updates that add a package just work. Takes a few seconds when nothing is new.
call npm install --no-audit --no-fund --loglevel=error
if errorlevel 1 ( echo Install failed. & pause & exit /b 1 )

echo   Building the app...
call npm run build --silent
if errorlevel 1 ( echo Build failed. & pause & exit /b 1 )

set OPEN_BROWSER=1
call npm start --silent
pause
exit /b 0

rem ---- helpers ----
:checknode
where node >nul 2>nul || exit /b 1
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"
exit /b %errorlevel%

:noWinget
echo.
echo   Windows' installer tool (winget) isn't available on this PC.
echo   Install the LTS version from https://nodejs.org , then double-click start.bat again.
echo.
pause
exit /b 1

:installFailed
echo.
echo   Node.js could not be installed or updated automatically.
echo   Close this window and double-click start.bat once more. If it still fails,
echo   install the LTS version from https://nodejs.org .
echo.
pause
exit /b 1
