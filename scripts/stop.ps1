$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
foreach ($name in @('web', 'gateway')) {
    $record = Join-Path $projectRoot ".runtime/$name.json"
    if (!(Test-Path -LiteralPath $record)) { continue }
    $owned = Get-Content -LiteralPath $record -Raw | ConvertFrom-Json
    $running = Get-CimInstance Win32_Process -Filter "ProcessId = $($owned.Id)" -ErrorAction SilentlyContinue
    if ($running -and $running.CommandLine -and $running.CommandLine.Contains($owned.Script) -and $owned.Script.StartsWith($projectRoot, [StringComparison]::OrdinalIgnoreCase)) {
        Stop-Process -Id $owned.Id -Force
        Write-Host "Stopped $name."
    }
    Remove-Item -LiteralPath $record
}
