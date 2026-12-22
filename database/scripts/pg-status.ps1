# Gunode — Status & Memory Check for Native Windows PostgreSQL 16
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "pg-env.ps1")
$cfg = Get-GunodePgConfig
$pgCtl = Join-Path $cfg.PgBin "pg_ctl.exe"
$psql  = Join-Path $cfg.PgBin "psql.exe"

& $pgCtl -D $cfg.PgData status
if ($LASTEXITCODE -ne 0) {
    exit 0
}

$procs = Get-Process -Name postgres -ErrorAction SilentlyContinue
$ramMb = [math]::Round((($procs | Measure-Object WorkingSet64 -Sum).Sum / 1MB), 1)
Write-Host "Total PostgreSQL RAM usage: $ramMb MB ($($procs.Count) native Windows processes)" -ForegroundColor Cyan

$env:PGPASSWORD = $cfg.DbPassword
& $psql -h 127.0.0.1 -p $cfg.DbPort -U $cfg.DbUser -d $cfg.DbName -c "SELECT code, name, total_devices, online_devices, offline_devices, total_subnets FROM v_site_health_summary ORDER BY code;"
