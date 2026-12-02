# read-only post-push verification on Windows. ASCII output.
$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [Text.Encoding]::ASCII } catch {}
$stage = 'E:\IP\tmp\rootfix_1203_stage'
$spec = Get-Content -LiteralPath (Join-Path $stage 'files.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$root = [string]$spec.root
function Sha([string]$p) { return (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLower() }
Write-Output ("APP_COUNT " + @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'manying-studio' }).Count)
foreach ($f in @($spec.files)) {
    $p = Join-Path $root ($f.rel -replace '/','\')
    if (Test-Path -LiteralPath $p) { Write-Output ("FILE " + $f.pkg + " exists=True sha=" + (Sha $p) + " size=" + (Get-Item -LiteralPath $p).Length) }
    else { Write-Output ("FILE " + $f.pkg + " exists=False") }
}
$chars = Join-Path $root 'store\characters.json'
$doc = Get-Content -LiteralPath $chars -Raw -Encoding UTF8 | ConvertFrom-Json
$c = @($doc.state.characters | Where-Object { $_.id -eq 'char_1789369182124_g41cy9n' })[0]
$front = @($c.views | Where-Object { $_.viewType -eq 'front' })[0]
Write-Output ("ENTRY chars=" + @($doc.state.characters).Count + " front=" + $front.imageUrl + " thumbIsFront=" + ($c.thumbnailUrl -eq $front.imageUrl) + " updatedAt=" + $c.updatedAt)
$rel = [System.Uri]::UnescapeDataString(($front.imageUrl -split '://',2)[1] -replace '^[^/]+/','')
$ip = Join-Path $root $rel
Write-Output ("ENTRY_FRONT_RESOLVES " + (Test-Path -LiteralPath $ip))
$bakDir = Join-Path $root 'backups\store\duanbi-frontview-1202'
foreach ($b in @(Get-ChildItem -LiteralPath $bakDir -File)) { Write-Output ("BACKUP size=" + $b.Length + " sha=" + (Sha $b.FullName)) }
$tmps = @()
foreach ($d in @((Join-Path $root 'store'), , (Join-Path $root 'workflow-images\assets\character'))) { if (Test-Path -LiteralPath $d) { $tmps += @(Get-ChildItem -LiteralPath $d -Filter '*.push-tmp' -File -ErrorAction SilentlyContinue) } }
Write-Output ("PUSHTMP_LEFTOVER " + $tmps.Count)
Write-Output "VERIFY_DONE"
