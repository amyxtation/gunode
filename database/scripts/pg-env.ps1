# Shared environment resolver for Native Windows PostgreSQL 16 (Laragon Portable)

function Get-GunodePgConfig {
    $repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
    $envFile = Join-Path $repoRoot ".env"
    $envExample = Join-Path $repoRoot ".env.example"

    if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
        Copy-Item $envExample $envFile
    }

    $vars = @{
        POSTGRES_DB       = "gunode"
        POSTGRES_USER     = "gunode_app"
        POSTGRES_PASSWORD = "gunode_secret_change_me"
        POSTGRES_PORT     = "5432"
        APP_TIMEZONE      = "Asia/Jakarta"
    }

    if (Test-Path $envFile) {
        Get-Content $envFile | ForEach-Object {
            $line = $_.Trim()
            if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
                $idx = $line.IndexOf("=")
                $k = $line.Substring(0, $idx).Trim()
                $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
                if ($vars.ContainsKey($k)) { $vars[$k] = $v }
            }
        }
    }

    $pgBin = $null
    $laragonPgRoot = "C:\laragon\bin\postgresql"
    if (Test-Path $laragonPgRoot) {
        $latest = Get-ChildItem $laragonPgRoot -Directory | Sort-Object Name -Descending | Select-Object -First 1
        if ($latest -and (Test-Path (Join-Path $latest.FullName "bin\pg_ctl.exe"))) {
            $pgBin = Join-Path $latest.FullName "bin"
        }
    }

    if (-not $pgBin) {
        $psqlCmd = Get-Command psql -ErrorAction SilentlyContinue
        if ($psqlCmd) {
            $pgBin = Split-Path $psqlCmd.Source -Parent
        }
    }

    if (-not $pgBin) {
        throw "PostgreSQL binary not found. Expected under C:\laragon\bin\postgresql\postgresql-16.8\bin"
    }

    return [PSCustomObject]@{
        RepoRoot    = $repoRoot
        PgBin       = $pgBin
        PgData      = "C:\laragon\data\postgresql-16"
        PgLog       = "C:\laragon\data\postgresql-16\gunode-pg.log"
        DbName      = $vars.POSTGRES_DB
        DbUser      = $vars.POSTGRES_USER
        DbPassword  = $vars.POSTGRES_PASSWORD
        DbPort      = $vars.POSTGRES_PORT
        Timezone    = $vars.APP_TIMEZONE
    }
}
