$ErrorActionPreference = 'Stop'
$processFile = Join-Path $PSScriptRoot '.tools/dev-processes.json'
if (!(Test-Path $processFile)) { Write-Output 'No script-managed processes found.'; return }
$records = @(Get-Content $processFile -Raw | ConvertFrom-Json)
foreach ($record in ($records | Sort-Object { if ($_.name -eq 'postgres') { 1 } else { 0 } })) {
    if ($record.name -notin 'api', 'frontend', 'postgres') { continue }
    $process = Get-Process -Id $record.id -ErrorAction SilentlyContinue
    if (!$process) { continue }
    if ([IO.Path]::GetFullPath($process.Path) -ne [IO.Path]::GetFullPath($record.executable) -or
        $process.StartTime.ToUniversalTime().Ticks -ne ([DateTime]$record.started).ToUniversalTime().Ticks) {
        Write-Warning "Skipped reused process ID $($record.id)."
        continue
    }
    if ($record.name -eq 'postgres') {
        $pgData = Join-Path $PSScriptRoot '.tools/postgres-data'
        $serverId = Get-Content -LiteralPath "$pgData/postmaster.pid" -TotalCount 1
        if ([int]$serverId -ne $record.id) { throw 'PostgreSQL process has changed.' }
        $pgCtl = Join-Path (Split-Path $record.executable) 'pg_ctl.exe'
        & $pgCtl -D $pgData -m fast -w stop
        if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL graceful shutdown failed' }
    } else { Stop-Process -Id $record.id }
    Write-Output "Stopped $($record.name)"
}
Remove-Item -LiteralPath $processFile
