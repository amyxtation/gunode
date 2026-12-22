# Gunode — Stop Native Windows PostgreSQL 16
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "pg-env.ps1")
$cfg = Get-GunodePgConfig
$pgCtl = Join-Path $cfg.PgBin "pg_ctl.exe"

& $pgCtl -D $cfg.PgData status 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) {
    Write-Host "Stopping PostgreSQL 16..." -ForegroundColor Cyan
    & $pgCtl -D $cfg.PgData stop -m fast
    Write-Host "PostgreSQL 16 stopped." -ForegroundColor Green
} else {
    Write-Host "PostgreSQL 16 is not running." -ForegroundColor Yellow
}
