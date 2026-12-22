# Gunode — Local Full-Stack Dev Helper (Windows PowerShell)
# Starts:
#   1. Native PostgreSQL 16.8 (127.0.0.1:5432, ~77MB RAM — no Docker Desktop)
#   2. Laravel Backend API (http://127.0.0.1:8000) in a new terminal window
#   3. Next.js Frontend (http://localhost:3000) in a new terminal window

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

Write-Host "[1/3] Starting Native PostgreSQL 16..." -ForegroundColor Cyan
& (Join-Path $RepoRoot "database\scripts\pg-start.ps1")

Write-Host "[2/3] Launching Laravel API on http://127.0.0.1:8000 ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$RepoRoot\backend'; php artisan serve --host=127.0.0.1 --port=8000"

Write-Host "[3/3] Launching Next.js Frontend on http://localhost:3000 ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$RepoRoot\frontend'; npm run dev"

Write-Host ""
Write-Host "Gunode Full-Stack is starting!" -ForegroundColor Green
Write-Host "  Frontend : http://localhost:3000"
Write-Host "  Backend  : http://127.0.0.1:8000/api"
Write-Host "  Database : postgresql://gunode_app@127.0.0.1:5432/gunode"
Write-Host "  Login    : admin / password123 (Admin) | operator / password123 | viewer / password123"
