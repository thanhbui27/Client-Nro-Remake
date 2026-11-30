param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$runtimeDirectory = Join-Path $projectRoot '.runtime'
New-Item -ItemType Directory -Force -Path $runtimeDirectory | Out-Null
$nodeExecutable = (Get-Command node.exe -ErrorAction Stop).Source
if (!(Test-Path -LiteralPath (Join-Path $projectRoot 'node_modules/vite/bin/vite.js'))) {
    Push-Location $projectRoot
    try { & npm.cmd ci --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' } }
    finally { Pop-Location }
}
if (!(Test-Path -LiteralPath (Join-Path $projectRoot 'public/game/catalog.json'))) { throw 'Game assets missing. Run npm run assets from the original workspace.' }
$services = @(
    @{ Name = 'gateway'; Port = 8787; Script = (Join-Path $projectRoot 'gateway/server.mjs'); Arguments = '--env-file-if-exists=gateway/.env' },
    @{ Name = 'web'; Port = 5173; Script = (Join-Path $projectRoot 'node_modules/vite/bin/vite.js'); Arguments = '--host 127.0.0.1 --port 5173 --strictPort' }
)
foreach ($service in $services) {
    $listener = Get-NetTCPConnection -LocalPort $service.Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) {
        $existingProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
        if (!$existingProcess.CommandLine -or !$existingProcess.CommandLine.Contains($service.Script)) { throw "Port $($service.Port) is used by another process. Close it or choose another port." }
        Write-Host "$($service.Name) already running; reusing it."
        continue
    }
    $arguments = if ($service.Name -eq 'gateway') { "$($service.Arguments) `"$($service.Script)`"" } else { "`"$($service.Script)`" $($service.Arguments)" }
    $startedProcess = Start-Process -FilePath $nodeExecutable -ArgumentList $arguments -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimeDirectory "$($service.Name).log") -RedirectStandardError (Join-Path $runtimeDirectory "$($service.Name).error.log")
    @{ Id = $startedProcess.Id; Script = $service.Script } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $runtimeDirectory "$($service.Name).json")
}
$ready = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    try { $response = Invoke-WebRequest 'http://127.0.0.1:5173/' -UseBasicParsing; if ($response.StatusCode -eq 200) { $ready = $true; break } } catch { Start-Sleep -Milliseconds 300 }
}
if (!$ready) { throw 'Web client did not start. Check .runtime logs.' }
Write-Host 'Web game: http://127.0.0.1:5173/'
if (!$NoBrowser) { Start-Process 'http://127.0.0.1:5173/' }
