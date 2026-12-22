# Gunode — PostgreSQL Startup & Constraint Verification Helper (Windows PowerShell)
# Default: Native Windows PostgreSQL 16 (super lightweight, zero Docker Desktop)
# Optional: pass -UseDocker to verify against Docker Compose container instead
param(
    [switch]$UseDocker,
    [switch]$ResetData
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $RepoRoot

if ($UseDocker) {
    if (-not (Test-Path ".env")) {
        Copy-Item ".env.example" ".env"
    }
    if ($ResetData) {
        docker compose down -v
    }
    docker compose up -d postgres
    for ($i = 0; $i -lt 30; $i++) {
        $health = docker inspect --format='{{.State.Health.Status}}' gunode-postgres 2>$null
        if ($health -eq "healthy") { break }
        Start-Sleep -Seconds 1
    }
    if ($health -ne "healthy") {
        throw "gunode-postgres did not become healthy in time."
    }
    Get-Content ".\database\tests\verify_constraints.sql" -Raw | docker exec -i gunode-postgres psql -v ON_ERROR_STOP=1 -U gunode_app -d gunode
    Write-Host "All Docker PostgreSQL checks PASSED." -ForegroundColor Green
    exit 0
}

# Native lightweight PostgreSQL 16 mode
& (Join-Path $PSScriptRoot "pg-start.ps1") -InitSchema -ResetData:$ResetData

. (Join-Path $PSScriptRoot "pg-env.ps1")
$cfg = Get-GunodePgConfig
$psql = Join-Path $cfg.PgBin "psql.exe"
$env:PGPASSWORD = $cfg.DbPassword

Write-Host "Running PRD 02 database constraint & integrity verification suite..." -ForegroundColor Green
& $psql -h 127.0.0.1 -p $cfg.DbPort -U $cfg.DbUser -d $cfg.DbName -v ON_ERROR_STOP=1 -f (Join-Path $RepoRoot "database\tests\verify_constraints.sql")
if ($LASTEXITCODE -ne 0) { throw "verify_constraints.sql failed" }

Write-Host "Checking operational views..." -ForegroundColor Cyan
& $psql -h 127.0.0.1 -p $cfg.DbPort -U $cfg.DbUser -d $cfg.DbName -c "SELECT code, name, total_devices, online_devices, offline_devices, total_subnets FROM v_site_health_summary ORDER BY code;"
& $psql -h 127.0.0.1 -p $cfg.DbPort -U $cfg.DbUser -d $cfg.DbName -c "SELECT name, cidr, usable_capacity, used_count, reserved_count FROM v_subnet_utilization ORDER BY cidr;"

Write-Host "All PostgreSQL schema, seed, trigger, and network constraint checks PASSED." -ForegroundColor Green
