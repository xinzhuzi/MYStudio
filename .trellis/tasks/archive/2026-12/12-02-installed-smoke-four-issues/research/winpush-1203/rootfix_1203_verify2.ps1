# read-only except one ASCII-named copy in E:\IP\tmp (for the Mac-side pull-back). ASCII output.
$ErrorActionPreference = 'Continue'
try { [Console]::OutputEncoding = [Text.Encoding]::ASCII } catch {}
$t = Get-Content -LiteralPath 'E:\IP\tmp\rootfix_1203_probe_targets.json' -Raw -Encoding UTF8 | ConvertFrom-Json
function Sha([string]$p) { return (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLower() }
$ip = Join-Path $t.imageDir $t.image
Write-Output ("IMG_RESOLVED_BY_NAME " + (Test-Path -LiteralPath $ip) + " sha=" + (Sha $ip) + " size=" + (Get-Item -LiteralPath $ip).Length)
$doc = Get-Content -LiteralPath $t.chars -Raw -Encoding UTF8 | ConvertFrom-Json
$c = @($doc.state.characters | Where-Object { $_.id -eq $t.charId })[0]
$front = @($c.views | Where-Object { $_.viewType -eq 'front' })[0]
$u = [string]$front.imageUrl
Write-Output ("FRONT_URL_TAIL " + $u.Substring($u.Length - 30) + " updatedAt=" + ([string]$c.updatedAt))
$enc = ($u -split '/')[-1]
$expectName = [System.Uri]::UnescapeDataString($enc)
Write-Output ("URL_DECODED_NAME_MATCHES " + ($expectName -eq [string]$t.image))
# ASCII-named copy for the Mac-side pull-back (E:\IP\tmp only)
Copy-Item -LiteralPath $ip -Destination 'E:\IP\tmp\rootfix_1203_image.bin' -Force
Write-Output ("COPY_FOR_PULLBACK sha=" + (Sha 'E:\IP\tmp\rootfix_1203_image.bin'))
Write-Output "VERIFY2_DONE"
