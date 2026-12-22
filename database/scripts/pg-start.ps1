# Gunode — Start Lightweight Native Windows PostgreSQL 16 (Zero Docker Desktop)
param(
    [switch]$InitSchema,
    [switch]$ResetData
)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "pg-env.ps1")
$cfg = Get-GunodePgConfig

$pgCtl   = Join-Path $cfg.PgBin "pg_ctl.exe"
$initDb  = Join-Path $cfg.PgBin "initdb.exe"
$psql    = Join-Path $cfg.PgBin "psql.exe"
$pgReady = Join-Path $cfg.PgBin "pg_isready.exe"

if ($ResetData -and (Test-Path $cfg.PgData)) {
    Write-Host "Stopping existing PostgreSQL instance for reset..." -ForegroundColor Yellow
    & $pgCtl -D $cfg.PgData stop -m fast 2>$null | Out-Null
    Start-Sleep -Seconds 1
    Remove-Item $cfg.PgData -Recurse -Force
}

$freshCluster = -not (Test-Path (Join-Path $cfg.PgData "PG_VERSION"))

if ($freshCluster) {
    Write-Host "Initializing PostgreSQL 16 cluster at $($cfg.PgData)..." -ForegroundColor Cyan
    New-Item -ItemType Directory -Path (Split-Path $cfg.PgData -Parent) -Force | Out-Null
    & $initDb -D $cfg.PgData -U postgres -E UTF8 --no-locale -A trust
    if ($LASTEXITCODE -ne 0) { throw "initdb failed" }

    # Tune for lightweight local dev (~30MB RAM footprint)
    $confPath = Join-Path $cfg.PgData "postgresql.conf"
    Add-Content -Path $confPath -Value @"

# Gunode lightweight local development tuning
port = $($cfg.DbPort)
listen_addresses = '127.0.0.1'
timezone = '$($cfg.Timezone)'
log_timezone = '$($cfg.Timezone)'
shared_buffers = 32MB
work_mem = 4MB
max_connections = 50
"@
}

# Check if already running
& $pgCtl -D $cfg.PgData status 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Starting native PostgreSQL 16 on 127.0.0.1:$($cfg.DbPort)..." -ForegroundColor Cyan
    & $pgCtl -D $cfg.PgData -l $cfg.PgLog start
    if ($LASTEXITCODE -ne 0) { throw "pg_ctl start failed. Check $($cfg.PgLog)" }
} else {
    Write-Host "PostgreSQL 16 is already running on 127.0.0.1:$($cfg.DbPort)." -ForegroundColor Green
}

# Wait until accepting connections
for ($i = 0; $i -lt 15; $i++) {
    & $pgReady -h 127.0.0.1 -p $cfg.DbPort -U postgres -q
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Milliseconds 400
}

# Ensure application role & database exist
$escapedPass = $cfg.DbPassword.Replace("'", "''")
$bootstrapSql = @"
DO `$`$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$($cfg.DbUser)') THEN
        CREATE ROLE $($cfg.DbUser) LOGIN PASSWORD '$escapedPass';
    ELSE
        ALTER ROLE $($cfg.DbUser) WITH LOGIN PASSWORD '$escapedPass';
    END IF;
END `$`$;
"@
$bootstrapSql | & $psql -h 127.0.0.1 -p $cfg.DbPort -U postgres -v ON_ERROR_STOP=1 -q

$dbExistsRaw = & $psql -h 127.0.0.1 -p $cfg.DbPort -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$($cfg.DbName)'"
$dbExists = ("$dbExistsRaw").Trim()
if ($dbExists -ne "1") {
    Write-Host "Creating database '$($cfg.DbName)' owned by '$($cfg.DbUser)'..." -ForegroundColor Cyan
    & $psql -h 127.0.0.1 -p $cfg.DbPort -U postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $($cfg.DbName) OWNER $($cfg.DbUser) ENCODING 'UTF8';"
}

if ($freshCluster -or $InitSchema) {
    Write-Host "Applying PRD 02 schema (01_schema.sql) and seed (02_seed.sql)..." -ForegroundColor Cyan
    $env:PGPASSWORD = $cfg.DbPassword
    & $psql -h 127.0.0.1 -p $cfg.DbPort -U $cfg.DbUser -d $cfg.DbName -v ON_ERROR_STOP=1 -f (Join-Path $cfg.RepoRoot "database\init\01_schema.sql")
    if ($LASTEXITCODE -ne 0) { throw "01_schema.sql failed" }
    & $psql -h 127.0.0.1 -p $cfg.DbPort -U $cfg.DbUser -d $cfg.DbName -v ON_ERROR_STOP=1 -f (Join-Path $cfg.RepoRoot "database\init\02_seed.sql")
    if ($LASTEXITCODE -ne 0) { throw "02_seed.sql failed" }
}

Write-Host "Gunode PostgreSQL 16 is READY at postgresql://$($cfg.DbUser)@127.0.0.1:$($cfg.DbPort)/$($cfg.DbName)" -ForegroundColor Green
