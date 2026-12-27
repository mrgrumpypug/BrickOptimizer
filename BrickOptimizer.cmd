@echo off
setlocal
cd /d "%~dp0"
where.exe node.exe >nul 2>nul
if errorlevel 1 goto missing
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 goto missing
if exist "BrickOptimizer.server.cjs" (
  node.exe "BrickOptimizer.server.cjs" --open
) else (
  if exist "dist\BrickOptimizer.server.cjs" (
    node.exe "dist\BrickOptimizer.server.cjs" --open
  ) else (
    echo Run npm ci and npm run build first, or extract the starter ZIP.
    pause
    exit /b 1
  )
)
if errorlevel 1 pause
exit /b
:missing
echo Set search needs Node.js 24 or newer. Install it from https://nodejs.org/
echo You can open BrickOptimizer.html for offline planning without Node.js.
pause
exit /b 1
