# Restores a custom-format pg_dump backup into the database in DATABASE_URL (Windows).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\restore-db.ps1 -BackupFile backups\file.dump
# WARNING: overwrites existing objects in the target database. Stop the app first.
param(
  [Parameter(Mandatory = $true)][string]$BackupFile,
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

if (-not (Test-Path $BackupFile)) { throw "Backup file not found: $BackupFile" }
$BackupFile = (Resolve-Path $BackupFile).Path

if (-not $env:DATABASE_URL -and (Test-Path (Join-Path $Root '.env'))) {
  $line = Get-Content (Join-Path $Root '.env') | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
  if ($line) { $env:DATABASE_URL = ($line -replace '^DATABASE_URL=', '').Trim().Trim('"').Trim("'") }
}
if (-not $env:DATABASE_URL) { throw 'DATABASE_URL is not set and was not found in .env' }

function Find-PgTool([string]$name) {
  if ($env:PG_BIN) {
    $candidate = Join-Path $env:PG_BIN ($name + '.exe')
    if (Test-Path $candidate) { return $candidate }
  }
  $cmd = Get-Command ($name + '.exe') -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  foreach ($base in @('C:\Program Files\PostgreSQL', 'D:\Software\postgres')) {
    if (Test-Path $base) {
      $found = Get-ChildItem $base -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        $candidates = @((Join-Path $_.FullName ('bin\' + $name + '.exe')), (Join-Path $_.FullName ('bin\bin\' + $name + '.exe')))
        $candidates | Where-Object { Test-Path $_ }
      } | Select-Object -First 1
      if ($found) { return $found }
      $direct = Join-Path $base ('bin\' + $name + '.exe')
      if (Test-Path $direct) { return $direct }
    }
  }
  throw "Could not find $name.exe. Add PostgreSQL bin to PATH or set PG_BIN."
}

$databaseUrl = $env:DATABASE_URL
# PostgreSQL tools do not understand Prisma-only query parameters such as ?schema=public.
$pgUrl = $databaseUrl -replace '([?&])(schema|connection_limit|pool_timeout|pgbouncer|statement_cache_size|sslaccept)=[^&]*&?', '$1'
$pgUrl = $pgUrl -replace '\?&', '?' -replace '&&', '&' -replace '[?&]$', ''
$dbName = 'unknown'
if ($databaseUrl -match '^[a-zA-Z0-9+.-]+://[^/]+/([^?]+)') { $dbName = $Matches[1] }

Write-Host "About to restore: $BackupFile"
Write-Host "Target database : $dbName"
if (-not $Force -and $env:RESTORE_CONFIRM -ne 'YES') {
  Write-Host 'This overwrites current data in the target database.'
  $answer = Read-Host 'Type RESTORE to continue'
  if ($answer -ne 'RESTORE') { Write-Host 'Cancelled.'; exit 1 }
}

$PgRestore = Find-PgTool 'pg_restore'
$Psql = Find-PgTool 'psql'

Write-Host 'Restoring ...'
& $PgRestore --clean --if-exists --no-owner --single-transaction --dbname=$pgUrl $BackupFile
if ($LASTEXITCODE -ne 0) { throw "pg_restore failed with exit code $LASTEXITCODE" }

Write-Host 'Analyzing database ...'
& $Psql $pgUrl -c 'ANALYZE;' | Out-Null
if ($LASTEXITCODE -ne 0) { throw "ANALYZE failed with exit code $LASTEXITCODE" }

Write-Host 'Restore complete. Start the application and verify sign-in, dashboard stock and orders.'
