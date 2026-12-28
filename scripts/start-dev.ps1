<#
  Starts BizFlow natively (no Docker): runs pending migrations, then opens the
  NestJS API (http://localhost:3000/api/v1) and the Vite frontend
  (http://localhost:5173) in two separate PowerShell windows.

  Prereqs (one-time): PostgreSQL + Redis/Memurai running as Windows services,
  .\scripts\setup-db.ps1 executed, and `npm install` in backend/ and frontend/.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

Push-Location (Join-Path $root 'backend')
try {
  npm run migration:run
  if ($LASTEXITCODE -ne 0) { throw 'Migrations failed' }
} finally { Pop-Location }

Start-Process powershell -ArgumentList '-NoExit', '-Command', "cd '$root\backend'; npm run start:dev"
Start-Process powershell -ArgumentList '-NoExit', '-Command', "cd '$root\frontend'; npm run dev"
Write-Host 'API: http://localhost:3000/api/v1/health   Frontend: http://localhost:5173' -ForegroundColor Green
