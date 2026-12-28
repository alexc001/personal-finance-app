@echo off
setlocal
cd /d "%~dp0"
title Personal Finance - package for GitHub

where node >nul 2>nul
if errorlevel 1 goto nonode

echo Making a clean copy for GitHub in the github-package folder...
node scripts\package-github.mjs
if errorlevel 1 goto failed

echo.
echo Done. Upload the CONTENTS of github-package to your GitHub repository.
echo Upload the Setup .exe separately, as a Release asset.
start "" "%~dp0github-package"
pause
exit /b 0

:nonode
echo Node.js was not found. Run start.bat once first, it installs Node.js.
pause
exit /b 1

:failed
echo.
echo Packaging stopped. Read the message above.
pause
exit /b 1
