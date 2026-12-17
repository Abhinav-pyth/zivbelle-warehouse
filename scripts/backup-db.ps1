# Backs up the Zivbelle Inventory Manager PostgreSQL database (Windows).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\backup-db.ps1
# Env: DATABASE_URL (or read from .env), BACKUP_DIR (default .\backups),
#      BACKUP_RETENTION_DAYS (default 14; 0 keeps all), PG_BIN (optional PostgreSQL bin directory).
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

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

$PgDump = Find-PgTool 'pg_dump'
$PgRestore = Find-PgTool 'pg_restore'

$databaseUrl = $env:DATABASE_URL
# PostgreSQL tools do not understand Prisma-only query parameters such as ?schema=public.
$pgUrl = $databaseUrl -replace '([?&])(schema|connection_limit|pool_timeout|pgbouncer|statement_cache_size|sslaccept)=[^&]*&?', '$1'
$pgUrl = $pgUrl -replace '\?&', '?' -replace '&&', '&' -replace '[?&]$', ''
$dbName = 'zivbelle_inventory'
if ($databaseUrl -match '^[a-zA-Z0-9+.-]+://[^/]+/([^?]+)') { $dbName = $Matches[1] }

$backupDir = if ($env:BACKUP_DIR) { $env:BACKUP_DIR } else { Join-Path $Root 'backups' }
$retention = if ($env:BACKUP_RETENTION_DAYS) { [int]$env:BACKUP_RETENTION_DAYS } else { 14 }
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$file = Join-Path $backupDir ("{0}_{1}.dump" -f $dbName, $stamp)

Write-Host "Backing up database '$dbName' to $file ..."
& $PgDump $pgUrl --format=custom --compress=6 --no-owner --no-privileges --file=$file
if ($LASTEXITCODE -ne 0) { Remove-Item $file -Force -ErrorAction SilentlyContinue; throw "pg_dump failed with exit code $LASTEXITCODE" }

& $PgRestore --list $file | Out-Null
if ($LASTEXITCODE -ne 0) { Remove-Item $file -Force -ErrorAction SilentlyContinue; throw 'Backup verification failed (pg_restore --list).' }

$sizeKb = [math]::Round((Get-Item $file).Length / 1024)
Write-Host "Backup complete: $file ($sizeKb KB)"

if ($retention -gt 0) {
  $cutoff = (Get-Date).AddDays(-$retention)
  Get-ChildItem $backupDir -Filter ("{0}_*.dump" -f $dbName) -File | Where-Object { $_.LastWriteTime -lt $cutoff } | ForEach-Object {
    Write-Host "Removing expired backup $($_.Name)"
    Remove-Item $_.FullName -Force
  }
}
