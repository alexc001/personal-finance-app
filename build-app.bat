@echo off
setlocal
title Personal Finance - build the desktop app
cd /d "%~dp0"

echo.
echo  Personal Finance - desktop app builder - AwqsDevelopment
echo  ---------------------------------------------------------
echo  Makes an installer and a portable .exe in desktop\release.
echo.

where node >nul 2>nul
if errorlevel 1 goto :nonode

call :readversion
echo  Current version: %VER%
echo.

rem "build-app.bat bump" or "build-app.bat same" skips the question.
if /i "%~1"=="bump" goto :dobump
if /i "%~1"=="same" goto :keep

echo  Is this a NEW release you will share?
echo    Y = yes, raise the version number first, for example 1.0.0 to 1.0.1
echo    N = no, rebuild the same version, for a test or a fix nobody has yet
choice /c YN /n /m "  Your choice [Y/N]: "
if errorlevel 2 goto :keep

:dobump
echo.
echo  Raising the version number...
pushd desktop
call npm version patch --no-git-tag-version >nul
if errorlevel 1 (popd & goto :fail)
popd
call :readversion
echo  New version: %VER%
goto :build

:keep
echo.
echo  Keeping version %VER%.

:build
rem No code-signing certificate yet, so don't look for one.
set CSC_IDENTITY_AUTO_DISCOVERY=false

echo.
echo  [1/4] Installing app packages...
call npm install --no-fund --no-audit
if errorlevel 1 goto :fail

echo  [2/4] Building the app...
call npm run build
if errorlevel 1 goto :fail

cd desktop
echo  [3/4] Installing desktop tools. The first time this downloads Electron, about 100 MB...
call npm install --no-fund --no-audit
if errorlevel 1 goto :fail

echo  [4/4] Packaging version %VER%. This takes a few minutes...
call npm run dist
if errorlevel 1 goto :fail

echo.
echo  Done! Version %VER% is in:
echo    %cd%\release
echo.
echo  - "Personal Finance Setup %VER%.exe" installs it with Start Menu and desktop shortcuts
echo  - "Personal Finance %VER% Portable.exe" runs without installing
echo.
start "" explorer "%cd%\release"
pause
exit /b 0

:readversion
for /f "usebackq delims=" %%v in (`node -p "require('./desktop/package.json').version"`) do set "VER=%%v"
exit /b 0

:nonode
echo  Node.js is needed to BUILD the app on this computer. The finished app does not need it.
echo  Install it from https://nodejs.org and run this again.
pause
exit /b 1

:fail
echo.
echo  The build stopped because of an error. Scroll up to see it.
echo  If it mentions "symbolic link": turn on Windows Developer Mode in
echo  Settings - System - For developers, or run this file as administrator, then try again.
pause
exit /b 1
