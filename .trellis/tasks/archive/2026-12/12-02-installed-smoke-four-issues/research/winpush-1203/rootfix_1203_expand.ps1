# Expand the staged zip and verify every file against files.json. Touches ONLY the staging dir. ASCII output.
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::ASCII } catch {}
$zip   = 'E:\IP\tmp\rootfix_1203_push.zip'
$stage = 'E:\IP\tmp\rootfix_1203_stage'
$zipSha = 'e19c26ad020dc8d2824e1754b48f20922c3aeffd4beea1a50d48e82034b97baf'
$got = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
if ($got -ne $zipSha) { Write-Output ("ZIP_SHA_MISMATCH " + $got); exit 5 }
Write-Output "ZIP_SHA_OK"
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $stage)
$spec = Get-Content -LiteralPath (Join-Path $stage 'files.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$ok = 0; $bad = 0
foreach ($f in @($spec.files)) {
    $p = Join-Path $stage $f.pkg
    if (-not (Test-Path -LiteralPath $p)) { Write-Output ("MISSING " + $f.pkg); $bad++; continue }
    $h = (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLower()
    $len = (Get-Item -LiteralPath $p).Length
    if ($h -ne $f.sha256 -or $len -ne $f.size) { Write-Output ("MISMATCH " + $f.pkg); $bad++ } else { $ok++ }
}
foreach ($n in 'files.json','rootfix_1203_push.ps1') { if (Test-Path -LiteralPath (Join-Path $stage $n)) { $ok++ } else { Write-Output ("MISSING " + $n); $bad++ } }
Write-Output ("VERIFY ok=" + $ok + " bad=" + $bad)
if ($bad -ne 0 -or $ok -ne 4) { Write-Output "VERIFY_FAIL"; exit 4 }
Write-Output "VERIFY_OK"
