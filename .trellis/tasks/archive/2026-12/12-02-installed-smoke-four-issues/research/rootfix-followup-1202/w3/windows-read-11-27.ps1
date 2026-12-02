
$ErrorActionPreference = 'Continue'
function Show($path, $skip, $max) {
  $i = 0
  Get-Content -LiteralPath $path -Encoding UTF8 | Select-Object -First $max | ForEach-Object {
    $i++
    if ($i -le $skip) { return }
    try { $j = $_ | ConvertFrom-Json } catch { return }
    $p = ''
    if ($j.context -and $j.context.message -and $j.context.message.promptPreview) { $p = ' | ' + $j.context.message.promptPreview }
    if ($j.message -eq 'Renderer process gone') { $p = ' | ' + ($j.context | ConvertTo-Json -Compress) }
    ('{0} {1} {2} {3} {4}{5}' -f $i, $j.timestamp, $j.level, $j.category, $j.message, $p)
  }
}
$o = @()
$o += '=== 2026-11-27 (first 90 lines) ==='
$o += Show 'E:\IP\漫影工作室\logs\diagnostics\diagnostics-2026-11-27.jsonl' 0 90
$o += '=== 2026-11-25 (lines 100-125) ==='
$o += Show 'E:\IP\漫影工作室\logs\diagnostics\diagnostics-2026-11-25.jsonl' 99 125
[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($o -join [char]10)))
