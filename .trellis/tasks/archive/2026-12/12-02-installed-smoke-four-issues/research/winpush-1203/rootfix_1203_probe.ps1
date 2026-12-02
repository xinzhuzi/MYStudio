# rootfix-followup 1203: read-only probe of the Windows copy before pushing the character-library front view.
# Touches nothing. ASCII output only; non-ASCII paths come from probe_targets.json (UTF-8).
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::ASCII } catch {}
$stage = 'E:\IP\tmp'
$t = Get-Content -LiteralPath (Join-Path $stage 'rootfix_1203_probe_targets.json') -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Output ("PS_VERSION " + $PSVersionTable.PSVersion.ToString())

# 1. the app that owns this store: windowless instances count as running
$app = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'manying-studio' })
Write-Output ("APP_COUNT " + $app.Count)
foreach ($p in $app) { Write-Output ("APP_PID " + $p.Id + " TITLELEN " + ([string]$p.MainWindowTitle).Length) }
$side = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^(image_gen|python|comfy)' })
Write-Output ("SIDE_LIKE_COUNT " + $side.Count)

# 2. characters.json on Windows
if (Test-Path -LiteralPath $t.chars) {
    $fi = Get-Item -LiteralPath $t.chars
    Write-Output ("CHARS_EXISTS True")
    Write-Output ("CHARS_SIZE " + $fi.Length)
    Write-Output ("CHARS_SHA " + (Get-FileHash -LiteralPath $t.chars -Algorithm SHA256).Hash.ToLower())
    Write-Output ("CHARS_MTIME_UTC " + $fi.LastWriteTimeUtc.ToString('yyyy-MM-dd HH:mm:ss'))
    $doc = Get-Content -LiteralPath $t.chars -Raw -Encoding UTF8 | ConvertFrom-Json
    $chars = @($doc.state.characters)
    Write-Output ("CHARS_COUNT " + $chars.Count)
    $hit = @($chars | Where-Object { $_.id -eq $t.charId })
    Write-Output ("CHAR_FOUND " + ($hit.Count -gt 0))
    if ($hit.Count -gt 0) {
        $c = $hit[0]
        Write-Output ("CHAR_UPDATEDAT " + $c.updatedAt)
        foreach ($v in @($c.views)) { Write-Output ("CHAR_VIEW " + $v.viewType + " " + $v.generatedAt + " " + $v.imageUrl) }
        Write-Output ("CHAR_THUMB " + $c.thumbnailUrl)
    }
} else {
    Write-Output "CHARS_EXISTS False"
}

# 3. image dir / target image on Windows
Write-Output ("IMGDIR_EXISTS " + (Test-Path -LiteralPath $t.imageDir))
if (Test-Path -LiteralPath $t.imageDir) {
    Write-Output ("IMGDIR_COUNT " + @(Get-ChildItem -LiteralPath $t.imageDir -File).Count)
    $ip = Join-Path $t.imageDir $t.image
    if (Test-Path -LiteralPath $ip) {
        Write-Output "IMG_EXISTS True"
        Write-Output ("IMG_SHA " + (Get-FileHash -LiteralPath $ip -Algorithm SHA256).Hash.ToLower())
    } else { Write-Output "IMG_EXISTS False" }
}
Write-Output "PROBE_DONE"
