# read-only: after closing the app, what is still running. ASCII output.
$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [Text.Encoding]::ASCII } catch {}
Write-Output ("APP_COUNT " + @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'manying-studio' }).Count)
$all = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(python|pythonw)\.exe$' })
foreach ($p in $all) {
    $cl = ([string]$p.CommandLine) -replace '[^\x20-\x7E]', '?'
    if ($cl.Length -gt 150) { $cl = $cl.Substring(0,150) }
    $st = $p.CreationDate; if ($st -is [datetime]) { $st = $st.ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss') } else { $st = [string]$st }
    Write-Output ("PY pid=" + $p.ProcessId + " ppid=" + $p.ParentProcessId + " start_utc=" + $st + " cmd=" + $cl)
}
foreach ($port in 17000, 17001, 17595) {
    $c = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
    Write-Output ("PORT " + $port + " listening=" + ($c.Count -gt 0))
}
Write-Output "AFTERCLOSE_DONE"
