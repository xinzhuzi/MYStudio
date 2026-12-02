# 1203 rootfix-followup: close the Windows app instance so the character-library push can proceed (user authorisation 1203 "你自己关闭就行了").
# ONLY processes named exactly 'manying-studio' are stopped, each by PID; the ComfyUI engine, MYIA, python, node, winremote are not touched.
$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [Text.Encoding]::ASCII } catch {}
$procs = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'manying-studio' })
Write-Output ("APP_COUNT_BEFORE " + $procs.Count)
if ($procs.Count -eq 0) { Write-Output "ALREADY_GONE"; exit 0 }
$ids = @($procs | ForEach-Object { $_.Id })
$cim = @(Get-CimInstance Win32_Process -Filter "Name='manying-studio.exe'" | Where-Object { $ids -contains $_.ProcessId })
$main = @($cim | Where-Object { $ids -notcontains $_.ParentProcessId })
foreach ($m in $main) { Write-Output ("STOP main pid=" + $m.ProcessId + " name=" + $m.Name); Stop-Process -Id $m.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 8
$rest = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'manying-studio' })
foreach ($p in $rest) { Write-Output ("STOP leftover pid=" + $p.Id + " name=" + $p.ProcessName); Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 6
$after = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'manying-studio' })
Write-Output ("APP_COUNT_AFTER " + $after.Count)
foreach ($n in 'python','pythonw','node') { Write-Output ("OTHER " + $n + " count=" + @(Get-Process -Name $n -ErrorAction SilentlyContinue).Count) }
$all = @(Get-CimInstance Win32_Process)
Write-Output ("SIDECAR_ALIVE " + @($all | Where-Object { ([string]$_.CommandLine) -match 'image_gen\.main' }).Count)
Write-Output ("ENGINE_ALIVE " + @($all | Where-Object { ([string]$_.CommandLine) -match 'ComfyUI\\main\.py' }).Count)
Write-Output "CLOSE_DONE"
