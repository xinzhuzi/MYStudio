#!/bin/bash
# 1203「同步 Windows」执行器(bash;用户 1203 令「打包覆盖安装,同步Windows」)。
# 通道=仓内既有的 deploy-dual.sh 只装 Windows(--skip-mac --skip-push;推送由主会话按 SHA 另做)。
# 前置:本会话改动已提交并推送(那边只拉已提交并推送的代码);Windows 应用不在驾、引擎空闲。
# 用法: bash win_sync.sh
set -u
unset HTTPS_PROXY HTTP_PROXY ALL_PROXY https_proxy http_proxy all_proxy
R=/Users/zhengbingjin/Project/Github/MYStudio
EV=$R/.tmp/canvas-exit-fixes-1203/win-sync-$(date +%H%M%S)
mkdir -p "$EV"; SUM=$EV/summary.txt; : > "$SUM"
H=zbj@192.168.0.101
WIN_REPO='E:\IP\MYStudio'
WIN_INSTALL='E:\IP\manying-studio'
ssh_win() { ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new "$H" "$@" 2>&1 | tr -d '\r'; }
log() { echo "[$(date '+%H:%M:%S')] $*" | tee -a "$SUM"; }

log "── 0 前置:Mac HEAD / 远端 main ──"
MAC_HEAD=$(git -C "$R" rev-parse HEAD)
REMOTE_HEAD=$(GIT_TERMINAL_PROMPT=0 git -C "$R" ls-remote origin refs/heads/main 2>/dev/null | cut -f1)
log "   mac_head=$MAC_HEAD"; log "   origin/main=$REMOTE_HEAD"
[[ -n "$REMOTE_HEAD" && "$REMOTE_HEAD" == "$MAC_HEAD" ]] || { log "STOP: 远端 main 不等于 Mac HEAD(没推干净或别的会话刚提交)——Windows 拉不到最新代码,不部署"; exit 1; }

log "── 1 前置:Windows 状态(应用在不在驾 / 引擎忙不忙 / 仓库)──"
APP_N=$(ssh_win "powershell -NoProfile -Command \"(Get-Process manying-studio -ErrorAction SilentlyContinue | Measure-Object).Count\"" | head -1)
log "   win 应用进程数=$APP_N"
[[ "${APP_N:-x}" == "0" ]] || { log "STOP: Windows 上漫影在驾(部署会先停它)——不擅自打断,报用户"; exit 1; }
Q=$(ssh_win "curl.exe -s --max-time 8 http://127.0.0.1:17000/queue" | python3 -I -c '
import json,sys
raw=sys.stdin.read()
try:
    d=json.loads(raw); print("%d %d" % (len(d.get("queue_running",[])), len(d.get("queue_pending",[]))))
except Exception:
    print("engine-down")')
log "   引擎队列 running/pending=$Q"
[[ "$Q" == "0 0" || "$Q" == "engine-down" ]] || { log "STOP: Windows 引擎有活在跑——不擅自打断,报用户"; exit 1; }
ssh_win "powershell -NoProfile -Command \"git -C $WIN_REPO rev-parse --short HEAD; (git -C $WIN_REPO status --short | Measure-Object -Line).Lines\"" | head -2 | sed 's/^/   /' | tee -a "$SUM"

log "── 2 deploy-dual.sh --skip-mac --skip-push(只装 Windows;那边拉取→构建→停引擎→装机→同步节点与数据→重启引擎→冒烟→桌面拉起应用)──"
( cd "$R" && bash apps/build/packaging/deploy-dual.sh --skip-mac --skip-push ) > "$EV/deploy-dual.log" 2>&1
RC=$?
log "   deploy-dual rc=$RC"
grep -E "✅|❌|⚠️|ERROR|ERROR\]|die|超时|失败" "$EV/deploy-dual.log" | cut -c1-220 | tee -a "$SUM" | head -40
[[ $RC -eq 0 ]] || { log "STOP: deploy-dual 非零退出,日志全文 $EV/deploy-dual.log"; exit 1; }

log "── 3 部署后核对 ──"
WIN_HEAD=$(ssh_win "cd /d $WIN_REPO && git rev-parse HEAD" | tr -d ' \n')
log "   win_head=$WIN_HEAD $( [[ "$WIN_HEAD" == "$MAC_HEAD" ]] && echo '(== Mac HEAD)' || echo '(≠ Mac HEAD)')"
ssh_win "powershell -NoProfile -Command \"'built  ' + (Get-FileHash -LiteralPath '$WIN_REPO\\apps\\release\\build\\win-x64\\win-unpacked\\resources\\app.asar' -Algorithm SHA256).Hash; 'installed ' + (Get-FileHash -LiteralPath '$WIN_INSTALL\\resources\\app.asar' -Algorithm SHA256).Hash\"" | tee -a "$SUM" | sed 's/^/   /'
ssh_win "curl.exe -s --max-time 10 http://127.0.0.1:17000/system_stats" | grep -o '"comfyui_version" *: *"[^"]*"' | sed 's/^/   engine /' | tee -a "$SUM"
sleep 8
log "   win 应用进程数(B8 桌面拉起后;Electron 多进程,≥1 即在)=$(ssh_win "powershell -NoProfile -Command \"(Get-Process manying-studio -ErrorAction SilentlyContinue | Measure-Object).Count\"" | head -1)"
log "── 4 清本次部署垫片(E:\\IP\\tmp 三件,ASCII 名);清前把 Windows 构建日志取回留证 ──"
ssh_win "type E:\\IP\\tmp\\deploy-dual-build.log" > "$EV/win-build.log"
log "   Windows 构建日志取回 $(wc -l < "$EV/win-build.log" | tr -d ' ') 行 → $EV/win-build.log;BUILD_OK=$(grep -c "BUILD_OK" "$EV/deploy-dual.log")"
ssh_win "del /f E:\\IP\\tmp\\deploy-dual-build.bat 2>nul & del /f E:\\IP\\tmp\\deploy-dual-build.log 2>nul & del /f E:\\IP\\tmp\\deploy-dual-build.done 2>nul & echo SHIMS_CLEARED" | head -1 | sed 's/^/   /' | tee -a "$SUM"
log "DONE 证据=$EV"
