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

powershell.exe -NoProfile -Command "$ErrorActionPreference = 'Stop'; $url = & node --input-type=module -e \"import { hostConfig } from './apps/host/src/host-config.ts'; console.log(hostConfig(process.env, true).playerUrl)\"; if ($LASTEXITCODE -ne 0) { exit 1 }; Start-Process $url"
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo Atlas could not open the browser. See the output above.
pause
popd
exit /b 1
