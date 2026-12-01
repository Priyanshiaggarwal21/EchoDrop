@echo off
setlocal EnableExtensions
pushd "%~dp0"
if errorlevel 1 (
  echo [ERROR] Cannot open the extracted EchoDrop folder.
  pause
  exit /b 1
)
title EchoDrop - First Launch and Repair

echo ==================================================
echo   EchoDrop - Windows Launch Repair
echo ==================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not available in PATH.
  echo Install supported Node.js LTS from https://nodejs.org/ and retry.
  goto :failure
)
where npm >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm is not installed or not available in PATH.
  goto :failure
)
echo [INFO] Node version:
node --version
echo [INFO] npm version:
call npm --version

rem npm ci can silently omit Electron/TypeScript when NODE_ENV=production
rem or when npm has omit=dev / ignore-scripts configured globally.
rem CLI flags explicitly include development and native optional packages.
if not exist "node_modules\electron\install.js" goto :install
if not exist "node_modules\typescript\bin\tsc" goto :install
if not exist "node_modules\vite\bin\vite.js" goto :install
if not exist "node_modules\react\package.json" goto :install
goto :electron

:install
echo.
echo [SETUP] Installing full workspace dependencies including dev and optional packages...
echo [SETUP] First run requires internet access for npm and Electron runtime.
set "ELECTRON_SKIP_BINARY_DOWNLOAD="
set "npm_config_ignore_scripts=false"
call npm ci --include=dev --include=optional --ignore-scripts=false --foreground-scripts --no-audit --no-fund
if errorlevel 1 (
  echo [ERROR] npm dependency installation failed. See the npm output immediately above.
  goto :failure
)
if not exist "node_modules\electron\install.js" (
  echo [ERROR] Electron module is still missing after npm ci.
  echo Check your npm production/omit settings and network access.
  goto :failure
)
if not exist "node_modules\typescript\bin\tsc" (
  echo [ERROR] TypeScript is missing after npm ci. Development dependencies were omitted.
  goto :failure
)
if not exist "node_modules\vite\bin\vite.js" (
  echo [ERROR] Vite is missing after npm ci. Development dependencies were omitted.
  goto :failure
)

:electron
if not exist "node_modules\electron\dist\electron.exe" goto :repair_electron
if not exist "node_modules\electron\dist\snapshot_blob.bin" goto :repair_electron
if not exist "node_modules\electron\dist\v8_context_snapshot.bin" goto :repair_electron
goto :fonts

:repair_electron
echo.
echo [REPAIR] Electron executable or V8 snapshot asset is missing.
echo [REPAIR] Downloading the complete matching Electron runtime...
if not exist "node_modules\electron\install.js" (
  echo [ERROR] Electron installer is missing; npm dependencies were not installed.
  goto :failure
)
if exist "node_modules\electron\dist" (
  ren "node_modules\electron\dist" "dist_incomplete_%RANDOM%"
  if errorlevel 1 (
    echo [ERROR] Could not move incomplete Electron runtime. Close all Electron processes and retry.
    goto :failure
  )
)
set "ELECTRON_SKIP_BINARY_DOWNLOAD="
call node "node_modules\electron\install.js"
if errorlevel 1 (
  echo [ERROR] Electron runtime download/install failed; check the error above.
  goto :failure
)
if not exist "node_modules\electron\dist\electron.exe" (
  echo [ERROR] Electron runtime is missing: electron.exe
  goto :failure
)
if not exist "node_modules\electron\dist\snapshot_blob.bin" (
  echo [ERROR] Electron runtime is missing: snapshot_blob.bin
  goto :failure
)
if not exist "node_modules\electron\dist\v8_context_snapshot.bin" (
  echo [ERROR] Electron runtime is missing: v8_context_snapshot.bin
  goto :failure
)
echo [OK] Electron binary and both V8 snapshots are present.

:fonts
echo.
echo [FONTS] Preparing local typography assets...
call node "scripts\install-fonts.mjs"
if errorlevel 1 echo [NOTICE] Font download is incomplete. EchoDrop will use local fallback fonts.

echo.
echo [BUILD] Building desktop UI and LAN assets...
call npm run build
if errorlevel 1 (
  echo [ERROR] Application build failed. See the first error above.
  goto :failure
)

echo.
echo [LAUNCH] Opening EchoDrop...
call npm start -w @echodrop/desktop
if errorlevel 1 (
  echo [ERROR] Electron application exited with an error. See the output above.
  goto :failure
)
popd
exit /b 0

:failure
echo.
echo ==================================================
echo   EchoDrop did not finish starting.
echo   Diagnostics (not a product-data deletion):
echo ==================================================
if exist "scripts\diagnose-first-launch.cjs" call node "scripts\diagnose-first-launch.cjs"
echo.
echo Send a screenshot of this window, including the [ERROR] line.
echo Do not repeatedly re-extract or delete your original EchoDrop project.
pause
popd
exit /b 1
