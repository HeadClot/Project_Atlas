@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not "%~1"=="" set "ATLAS_HOST_PORT=%~1"
if not defined ATLAS_HOST_PORT set "ATLAS_HOST_PORT=3002"

where node.exe >nul 2>&1
if errorlevel 1 (
    echo Install the Node.js version listed in .node-version and try again.
    goto failed
)

if not exist "apps\host\node_modules\fastify\package.json" (
    echo Installing Atlas dependencies...
    call corepack pnpm install --frozen-lockfile
    if errorlevel 1 goto failed
)

if not exist "apps\web\dist\index.html" (
    echo Building the Atlas web client...
    call corepack pnpm build
    if errorlevel 1 goto failed
)

echo Starting Atlas. Keep this window open while you play.
node apps\host\src\server.ts --serve-web --reuse-web
if errorlevel 11 goto failed
if errorlevel 10 (
    pause
    popd
    exit /b 0
)
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo Atlas stopped with an error. See the output above.
pause
popd
exit /b 1
