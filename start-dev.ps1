$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$toolsDirectory = Join-Path $projectRoot '.tools'
$dotnetPath = Join-Path $toolsDirectory 'dotnet/dotnet.exe'
$pgData = Join-Path $toolsDirectory 'postgres-data'
$nodePath = (Get-Command node -ErrorAction Stop).Source
$processFile = Join-Path $toolsDirectory 'dev-processes.json'
if (!(Test-Path "$projectRoot/backend/appsettings.Development.json")) {
    throw 'Local PostgreSQL configuration is missing. Follow README.md or use Docker Compose.'
}
if (Test-Path $dotnetPath) {
    $env:DOTNET_CLI_HOME = "$toolsDirectory/dotnet-home"
} else {
    $dotnetPath = (Get-Command dotnet -ErrorAction Stop).Source
}
if (!(Test-Path "$projectRoot/frontend/node_modules/vite/bin/vite.js")) {
    throw 'Run npm ci in frontend first.'
}
if (!(Test-Path $toolsDirectory)) { New-Item -ItemType Directory -Path $toolsDirectory | Out-Null }
$records = @()
if (Test-Path $processFile) {
    $records = @(Get-Content $processFile -Raw | ConvertFrom-Json | Where-Object {
        $running = Get-Process -Id $_.id -ErrorAction SilentlyContinue
        $running -and $running.StartTime.ToUniversalTime().Ticks -eq ([DateTime]$_.started).ToUniversalTime().Ticks
    })
}
function Register-LocalService([string]$name, [string]$executable, $process) {
    $script:records += @{ name=$name; id=$process.Id; executable=$executable; started=$process.StartTime.ToUniversalTime().ToString('O') }
    ConvertTo-Json -InputObject $script:records -Depth 3 | Set-Content -LiteralPath $processFile
}
function Test-Port([int]$port) {
    $client = [Net.Sockets.TcpClient]::new()
    try { $client.Connect('127.0.0.1', $port); return $true } catch { return $false } finally { $client.Dispose() }
}
function Start-LocalService([string]$name, [string]$executable, [string[]]$arguments, [string]$directory, [int]$port) {
    if (Test-Port $port) { Write-Output "$name already listening on $port"; return }
    $process = Start-Process -FilePath $executable -ArgumentList $arguments -WorkingDirectory $directory -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "$toolsDirectory/$name.stdout.log" -RedirectStandardError "$toolsDirectory/$name.stderr.log"
    Register-LocalService $name $executable $process
    for ($i=0; $i -lt 60; $i++) {
        if (Test-Port $port) { Write-Output "$name ready on $port"; return }
        if ($process.HasExited) { throw "$name exited. See .tools/$name.stderr.log" }
        Start-Sleep -Milliseconds 500
    }
    throw "$name did not start within 30 seconds. See .tools/$name.stderr.log"
}
# Only manage the private cluster created for this checkout. A separately
# installed database is managed by its owner.
if (Test-Path "$pgData/PG_VERSION") {
    $pgVersion = (Get-Content -LiteralPath "$pgData/PG_VERSION" -Raw).Trim()
    $pgBin = Join-Path $env:ProgramFiles "PostgreSQL/$pgVersion/bin"
    if (!(Test-Path "$pgBin/pg_ctl.exe")) {
        $pgBin = Split-Path (Get-Command pg_ctl.exe -ErrorAction Stop).Source
    }
    & "$pgBin/pg_ctl.exe" -D $pgData status | Out-Null
    if ($LASTEXITCODE -eq 3) {
        & "$pgBin/pg_ctl.exe" -D $pgData -l "$toolsDirectory/postgres.log" -w start
        if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL failed to start. See .tools/postgres.log.' }
        $serverId = Get-Content -LiteralPath "$pgData/postmaster.pid" -TotalCount 1
        Register-LocalService 'postgres' "$pgBin/postgres.exe" (Get-Process -Id $serverId)
    } elseif ($LASTEXITCODE -ne 0) {
        throw 'Could not check the local PostgreSQL cluster.'
    }
}
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:Database__Initialize = 'true'
& $dotnetPath build "$projectRoot/backend/CaptionExtracter.csproj" --verbosity quiet
if ($LASTEXITCODE -ne 0) { throw 'Backend build failed' }
Start-LocalService 'api' $dotnetPath @("`"$projectRoot/backend/bin/Debug/net10.0/CaptionExtracter.dll`"", '--urls', 'http://127.0.0.1:5080') "$projectRoot/backend" 5080
$ready = Invoke-RestMethod -Uri 'http://127.0.0.1:5080/api/ready' -TimeoutSec 15
if ($ready.status -ne 'ready') { throw 'Database is not ready. See .tools/api.stdout.log.' }
Start-LocalService 'frontend' $nodePath @("`"$projectRoot/frontend/node_modules/vite/bin/vite.js`"", '--host', '127.0.0.1', '--port', '5173', '--strictPort') "$projectRoot/frontend" 5173
Write-Output 'Ready: http://127.0.0.1:5173'
Write-Output 'Stop with ./stop-dev.ps1. Logs are in .tools/.'
