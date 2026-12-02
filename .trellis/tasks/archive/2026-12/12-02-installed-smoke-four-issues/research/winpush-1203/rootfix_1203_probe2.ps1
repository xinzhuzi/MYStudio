# rootfix-followup 1203: read-only look at the running Windows app instance. ASCII output only.
$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [Text.Encoding]::ASCII } catch {}
Write-Output ("NOW_UTC " + ((Get-Date).ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss')))
$procs = @(Get-CimInstance Win32_Process -Filter "Name='manying-studio.exe'")
foreach ($p in $procs) {
    $cl = [string]$p.CommandLine
    if ($cl.Length -gt 300) { $cl = $cl.Substring(0,300) }
    $cl = $cl -replace '[^\x20-\x7E]', '?'
    $ud = '(none)'
    if ($cl -match '--user-data-dir=("[^"]+"|\S+)') { $ud = $Matches[1] }
    $st = $p.CreationDate
    if ($st -is [datetime]) { $st = $st.ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss') } else { $st = [string]$st }
    Write-Output ("PROC pid=" + $p.ProcessId + " ppid=" + $p.ParentProcessId + " start_utc=" + $st + " user-data-dir=" + $ud)
}
$mains = @($procs | Where-Object { ([string]$_.CommandLine) -notmatch '--type=' })
foreach ($m in $mains) {
    $cl = ([string]$m.CommandLine) -replace '[^\x20-\x7E]', '?'
    Write-Output ("MAIN_CMD pid=" + $m.ProcessId + " " + $cl)
}
# sidecar-like processes (name, pid, start) - not touched, just recorded
$side = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(image_gen|python|comfy|node)' })
foreach ($s in $side) {
    $cl = ([string]$s.CommandLine) -replace '[^\x20-\x7E]', '?'
    if ($cl.Length -gt 160) { $cl = $cl.Substring(0,160) }
    $st = $s.CreationDate
    if ($st -is [datetime]) { $st = $st.ToUniversalTime().ToString('yyyy-MM-dd HH:mm:ss') } else { $st = [string]$st }
    Write-Output ("SIDE name=" + $s.Name + " pid=" + $s.ProcessId + " start_utc=" + $st + " cmd=" + $cl)
}
Write-Output "PROBE2_DONE"
