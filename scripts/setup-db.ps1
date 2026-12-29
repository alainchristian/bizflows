<#
  One-time native (no-Docker) database bootstrap for BizFlow.

  Replicates what the postgres Docker image did via POSTGRES_USER/PASSWORD/DB:
  creates a `bizflow` superuser (password `bizflow`) that owns a `bizflow`
  database. Migrations then run as that user and create the unprivileged
  `bizflow_app`, `bizflow_system`, and `bizflow_platform` roles themselves.

  Usage:  .\scripts\setup-db.ps1            (prompts for the postgres password)
          .\scripts\setup-db.ps1 -Port 5432 -SuperUser postgres
#>
param(
  [string]$PgBin = 'C:\Program Files\PostgreSQL\16\bin',
  [string]$PgHost = 'localhost',
  [int]$Port = 5432,
  [string]$SuperUser = 'postgres'
)
$ErrorActionPreference = 'Stop'
$psql = Join-Path $PgBin 'psql.exe'
if (-not (Test-Path $psql)) { throw "psql not found at $psql (pass -PgBin)" }

if (-not $env:PGPASSWORD) {
  $secure = Read-Host "Password for PostgreSQL user '$SuperUser'" -AsSecureString
  $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}

function Invoke-Sql([string]$db, [string]$sql) {
  & $psql -h $PgHost -p $Port -U $SuperUser -d $db -v ON_ERROR_STOP=1 -tAc $sql
  if ($LASTEXITCODE -ne 0) { throw "psql failed: $sql" }
}

Invoke-Sql 'postgres' @"
DO `$`$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'bizflow') THEN
    CREATE ROLE bizflow LOGIN SUPERUSER PASSWORD 'bizflow';
  END IF;
END
`$`$;
"@

$exists = Invoke-Sql 'postgres' "SELECT 1 FROM pg_database WHERE datname = 'bizflow'"
if (-not $exists) { Invoke-Sql 'postgres' 'CREATE DATABASE bizflow OWNER bizflow' }

$testExists = Invoke-Sql 'postgres' "SELECT 1 FROM pg_database WHERE datname = 'bizflow_test'"
if (-not $testExists) { Invoke-Sql 'postgres' 'CREATE DATABASE bizflow_test OWNER bizflow' }

Remove-Item Env:PGPASSWORD
Write-Host "Databases 'bizflow' and 'bizflow_test' ready on ${PgHost}:$Port (owner: bizflow/bizflow)." -ForegroundColor Green
Write-Host "Next: cd backend; npm run migration:run"
