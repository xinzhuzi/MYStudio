#!/bin/bash
# 1203 打包覆盖安装后的独立复核(bash,只读):构建链结论 / 包与装机 asar 哈希对拍 / 签名与证书指纹 /
# 链尾有没有留下应用进程 / 存盘审计(对照打包前那次)。用法: bash post_build_check.sh <build-mac 日志>
set -u
R=/Users/zhengbingjin/Project/Github/MYStudio
LOG="${1:?用法: bash post_build_check.sh <build-mac 日志>}"
APP="/Applications/漫影工作室.app"
PKG="$R/apps/release/build/mac-arm64/mac-arm64/漫影工作室.app"
PINNED="1CBD97974CA484ED534353BB1F651CFC8EC03973"

echo "=== 1 构建链结论(日志尾) ==="
grep -E "build-mac rc=|Installed app.asar hash verified|smoke.*(passed|failed|ok|PASS|FAIL)|✅|❌|Error|error" "$LOG" | tail -12 | cut -c1-200

echo "=== 2 asar 哈希对拍(打包产物 vs 已安装) ==="
H1=$(shasum -a 256 "$PKG/Contents/Resources/app.asar" | cut -d' ' -f1)
H2=$(shasum -a 256 "$APP/Contents/Resources/app.asar" | cut -d' ' -f1)
echo "packaged=$H1"; echo "installed=$H2"
[[ "$H1" == "$H2" ]] && echo "ASAR_MATCH" || echo "ASAR_MISMATCH"

echo "=== 3 签名与证书 ==="
codesign --verify --deep --strict --verbose=2 "$APP" 2>&1 | tail -3
codesign -d --verbose=2 "$APP" 2>&1 | grep -E "^Identifier=|^Authority=|^TeamIdentifier=|^Signature=" | cut -c1-160
TMPD=$(mktemp -d /tmp/mystudio-certcheck.XXXXXX)
if codesign -d --extract-certificates="$TMPD/cert" "$APP" 2>/dev/null; then
  FP=$(openssl x509 -inform DER -in "$TMPD/cert0" -noout -fingerprint -sha1 2>/dev/null | sed 's/^sha1 Fingerprint=//' | tr -d ':' | tr 'a-f' 'A-F')
  echo "signing_cert_sha1=$FP"
  [[ "$FP" == "$PINNED" ]] && echo "CERT_MATCH_PINNED" || echo "CERT_DIFFERS_FROM_PINNED"
  openssl x509 -inform DER -in "$TMPD/cert0" -noout -enddate 2>/dev/null
else
  echo "extract-certificates 不可用,改由签名里的 Authority 名反查钥匙串证书指纹"
  AUTH=$(codesign -d --verbose=2 "$APP" 2>&1 | grep -m1 "^Authority=Apple Development" | sed 's/^Authority=//')
  echo "authority=$AUTH"
  if [[ -n "${AUTH:-}" ]]; then
    security find-certificate -c "$AUTH" -Z 2>/dev/null | grep -E "^SHA-1 hash" | while read -r _ _ _ FP; do
      echo "keychain_cert_sha1=$FP"
      [[ "$FP" == "$PINNED" ]] && echo "CERT_MATCH_PINNED" || echo "CERT_DIFFERS_FROM_PINNED"
    done
  fi
fi
python3 -I -c 'import os,sys,shutil
p=os.path.realpath(sys.argv[1]); assert os.path.basename(p).startswith("mystudio-certcheck.") and os.path.dirname(p)=="/private/tmp", p
shutil.rmtree(p)' "$TMPD"

echo "=== 4 链尾应用进程(应为 0) ==="
echo "count=$(pgrep -f '漫影工作室.app/Contents/MacOS' | wc -l | tr -d ' ')"

echo "=== 5 存盘审计(打包后) ==="
( cd "$R" && python3 -I -B apps/build/scripts/store_snapshot_guard.py audit 2>&1 | tail -3 )
date '+%H:%M:%S'
