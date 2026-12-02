# read-only: how many manying-studio processes are running. ASCII output.
$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [Text.Encoding]::ASCII } catch {}
$app = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'manying-studio' })
Write-Output ("APP_COUNT " + $app.Count)
