@echo off
setlocal EnableExtensions
pushd "%~dp0"
title EchoDrop - Windows Verification
where node >nul 2>&1
if errorlevel 1 goto :missing
if not exist "node_modules\typescript\bin\tsc" goto :missing

echo EchoDrop - focused authorization, navigation, palette, typography and colour tests
node --test apps\desktop\collaboration.test.mjs apps\desktop\team-directory.test.mjs apps\web\src\navigation.test.mjs apps\web\src\project-navigation.test.mjs apps\web\src\command-search.test.mjs apps\web\src\navigation-benchmark.test.mjs scripts\evaluate-navigation.test.mjs apps\web\src\color-system.test.mjs apps\web\src\typography-system.test.mjs scripts\font-installer-core.test.mjs
if errorlevel 1 goto :fail

echo.
echo.
echo EchoDrop - actual React Welcome and Team screen smoke
node scripts\ux-render-smoke.cjs
if errorlevel 1 goto :fail
echo.
echo EchoDrop - TypeScript check
node node_modules\typescript\bin\tsc --noEmit -p apps\web\tsconfig.json
if errorlevel 1 goto :fail

echo.
echo EchoDrop - production web and LAN build
call npm run build
if errorlevel 1 goto :fail

echo.
echo Focused tests, React smoke, TypeScript and Windows builds passed.
echo This does not certify hardware, usability benchmarks or every production workflow.
echo Real Electron, device pairing, sound, network and accessibility still require a manual test.
popd
exit /b 0
:missing
echo Node.js or project dependencies are missing. Run START_ECHODROP.bat first.
goto :fail
:fail
echo.
echo A verification step failed. Please keep the error output and share it for diagnosis.
pause
popd
exit /b 1
