# remove only this push's temp files under E:\IP\tmp (all prefixed rootfix_1203_). ASCII output.
$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [Text.Encoding]::ASCII } catch {}
$names = @('rootfix_1203_push.zip','rootfix_1203_expand.ps1','rootfix_1203_probe.ps1','rootfix_1203_probe_targets.json','rootfix_1203_probe2.ps1','rootfix_1203_appcount.ps1','rootfix_1203_close_app.ps1','rootfix_1203_afterclose.ps1','rootfix_1203_verify.ps1','rootfix_1203_verify2.ps1','rootfix_1203_image.bin')
$n = 0
foreach ($nme in $names) {
    $p = Join-Path 'E:\IP\tmp' $nme
    if (-not ($p -like 'E:\IP\tmp\rootfix_1203_*')) { Write-Output ("SKIP unexpected path " + $p); continue }
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force; $n++ }
}
$stage = 'E:\IP\tmp\rootfix_1203_stage'
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force; $n++ }
$left = @(Get-ChildItem -LiteralPath 'E:\IP\tmp' -Filter 'rootfix_1203_*' -ErrorAction SilentlyContinue)
Write-Output ("REMOVED " + $n + " LEFT " + $left.Count)
Write-Output "CLEANUP_DONE"
