#!/bin/bash
# 1203 成片役后续修复·真机验证驱动(R1 返回钮亲眼核 + R5 读数)。
# 只驱动冒烟克隆里的后台应用(MYSTUDIO_SMOKE_BACKGROUND=1 + --user-data-dir=<克隆>):窗口不显示、
# 不写生产库、不碰生产实例。读数与点击走 DOM 域零求值工具(w3-cells.mjs);截图走 Page.captureScreenshot
# (只截页面自身,不截桌面);只有首页预热那一步用求值(首页无画布,安全)。
# 用法: bash verify_exit.sh <克隆目录> [证据目录]
set -u
C="$1"
EV="${2:-/Users/zhengbingjin/Project/Github/MYStudio/.tmp/canvas-exit-fixes-1203/ev-$(date +%H%M%S)}"
R=/Users/zhengbingjin/Project/Github/MYStudio
TOOLS=$R/.zcode/workflow-drafts/rootfix-followup-1202-tools
DOMTOOL=$TOOLS/w3-cells.mjs
VG=$R/.trellis/tasks/archive/2026-12/12-01-video-review-gate/research/live-fire-1201/vg_cdp.mjs
BIN="/Applications/漫影工作室.app/Contents/MacOS/漫影工作室"
ASAR="/Applications/漫影工作室.app/Contents/Resources/app.asar"
export CDP_PORT=9333
mkdir -p "$EV"
LOG=$EV/verify.log
MAINPID=""
HOLD_S=${HOLD_S:-300}

stamp() { date '+%H:%M:%S'; }
step()  { echo "[$(stamp)] $*" | tee -a "$LOG"; }
dom()   { perl -e 'alarm shift; exec @ARGV' 25 node "$DOMTOOL" "$@"; }
vg25()  { perl -e 'alarm shift; exec @ARGV' 25 node "$VG" "$@"; }
vg8()   { perl -e 'alarm shift; exec @ARGV' 12 node "$VG" "$@"; }
jget()  { python3 -I -c 'import json,sys
v=json.loads(sys.argv[1])
for k in sys.argv[2].split("/"):
    v=v[k]
print(v)' "$1" "$2"; }
die()   { step "STOP: $*"; cleanup; exit 1; }
cleanup() {
  if [[ -n "$MAINPID" ]] && kill -0 "$MAINPID" 2>/dev/null; then
    kill -TERM "$MAINPID" 2>/dev/null
    sleep 3
    kill -0 "$MAINPID" 2>/dev/null && kill -KILL "$MAINPID" 2>/dev/null
    step "已结束克隆主进程 $MAINPID"
  fi
}
dom_click() {  # $1=css $2=text(可空) $3=标签
  local css="$1" text="$2" label="$3" out rc x y try
  for try in 1 2 3 4 5 6; do
    out=$(dom box "$css" "$text"); rc=$?
    if [[ $rc -eq 0 && "$out" == *'"found":true'* ]]; then
      x=$(jget "$out" cx); y=$(jget "$out" cy)
      if python3 -I -c 'import sys; sys.exit(0 if float(sys.argv[1]) > 0 else 1)' "$x"; then
        dom click "$x" "$y" >/dev/null || die "真鼠标点击没发出去 [$label]"
        step "   真鼠标点[$label] ($x,$y) ← $css"
        return 0
      fi
    fi
    sleep 0.5
  done
  die "点不到[$label] ← $css: $out"
}

step "==== 真机验证开始;克隆=$C 证据=$EV ===="
[[ -d "$C" ]] || { echo "克隆目录不存在: $C"; exit 2; }
lsof -nP -iTCP:9333 -sTCP:LISTEN >/dev/null 2>&1 && { echo "9333 已被占用"; exit 2; }
step "装机包: $(stat -f '%Sm %z 字节' -t '%Y-%m-%d %H:%M:%S' "$ASAR") sha256 $(shasum -a 256 "$ASAR" | cut -d' ' -f1)"

step "── 起应用(后台模式,窗口不显示)──"
MYSTUDIO_SMOKE_BACKGROUND=1 nohup "$BIN" --remote-debugging-port=9333 --user-data-dir="$C" > "$EV/app-stdout.log" 2>&1 < /dev/null &
MAINPID=$!
disown
for i in $(seq 1 40); do
  curl -s --max-time 2 http://127.0.0.1:9333/json/list > "$EV/cdp-list.json" 2>/dev/null
  grep -q '"type": "page"' "$EV/cdp-list.json" 2>/dev/null && break
  kill -0 "$MAINPID" 2>/dev/null || die "主进程起后即退"
  sleep 0.5
done
grep -q '"type": "page"' "$EV/cdp-list.json" 2>/dev/null || die "20 秒内 9333 没出现 page target"
step "   page target 出现"

step "── 预热(首页求值:setup + 轮询 status;最多 4 次)──"
ok=0
for try in 1 2 3 4; do
  out=$(vg25 eval "(async()=>{const t0=Date.now();let last=null;while(Date.now()-t0<20000){try{await window.imageGenRuntime?.setup?.();const s=await window.imageGenRuntime?.status?.();last={running:!!(s&&s.running)};}catch(e){last={err:String(e).slice(0,80)};}if(last&&last.running)break;await new Promise(r=>setTimeout(r,500));}return last;})()" 2>&1); rc=$?
  [[ $rc -eq 0 && "$out" == *'"running":true'* ]] && { ok=1; break; }
  step "   预热第 $try 次未成 rc=$rc $(echo "$out" | head -c 200)"
done
[[ $ok -eq 1 ]] || die "预热失败(同一方法试了 4 次,停手)"
SCLOG=$(ls -t "$C"/logs/sidecars/image-gen-*.log 2>/dev/null | head -1)
step "   sidecar 日志 $SCLOG"

step "── 进项目(DOM 域定位 + 真鼠标)──"
out=$(dom snap '.studio-sidebar' '[data-workflow-orb]' '.dashboard-project-card'); step "   首页落点: $out"
dom_click '.dashboard-project-card h3' '道劫' '项目名 道劫'
out=$(dom waitcount 'button.studio-nav-button' 6 20000) || die "点项目名后 20 秒内侧栏导航按钮不够 6 个: $out"
step "   进了项目"
sleep 0.5
dom_click 'button[aria-label="显示侧栏"]' '' '显示侧栏'
sleep 0.8
dom_click 'button.studio-nav-button' 'MY 工作流' 'MY 工作流'
out=$(dom waitdom '[data-workflow-active-stage]' 20000) || die "阶段属性 20 秒没出现: $out"
out=$(dom attr '[data-workflow-active-stage]' data-workflow-active-stage); LANDING=$(jget "$out" value)
step "   ★ 落点阶段: $LANDING"

orb_switch() {  # $1=阶段 id
  dom_click '[data-workflow-orb]' '' '悬浮球'
  dom waitdom '[data-orb-section="stages"]' 6000 >/dev/null || die "stages 区没出现"
  out=$(dom attr '[data-orb-section="stages"]' data-state)
  if [[ "$(jget "$out" value)" == "closed" ]]; then dom_click '[data-orb-section="stages"] button' '' '展开 stages 区'; sleep 0.5; fi
  dom_click "[data-orb-stage-item=\"$1\"]" '' "阶段 $1"
  dom waitdom "[data-workflow-active-stage=\"$1\"]" 10000 >/dev/null || die "切不到 $1"
  sleep 1
}

# 留一个「上一个非画布阶段」的记录:先去剧本资产管理,再去分镜视频生成(画布页)
orb_switch assets
orb_switch storyboard
sleep 3

step "── R1 读数:画布占位页(引擎未起)上的返回钮 ──"
out=$(dom snap '.studio-sidebar' '[data-comfy-canvas-placeholder]' '[data-comfy-canvas-exit]' '[data-comfy-canvas-webview]'); step "   落点快照: $out"
out=$(dom waitdom '[data-comfy-canvas-exit]' 15000); rc=$?
step "   返回钮出现? rc=$rc $out"
[[ $rc -eq 0 ]] || die "占位页上没找到返回钮"
out=$(dom box '[data-comfy-canvas-exit]'); step "   返回钮盒模型: $out"
BX=$(jget "$out" cx); BY=$(jget "$out" cy)
out=$(dom attr '[data-comfy-canvas-exit]' aria-label); step "   aria-label: $(jget "$out" value)"
out=$(dom html '[data-comfy-canvas-exit]' 300); step "   outerHTML: $out"
vg8 shot "$EV/01-placeholder-with-exit.png" >/dev/null 2>&1; step "   截图 01-placeholder-with-exit.png rc=$?"

# 交通灯避让:macOS 左上三钮约占 x<90、y<38 的区域;钮中心须在其外
python3 -I -c 'import sys; x=float(sys.argv[1]); y=float(sys.argv[2]); ok = not (x < 90 and y < 38); print("TRAFFIC_LIGHT_CLEAR", ok); sys.exit(0 if ok else 1)' "$BX" "$BY" | tee -a "$LOG" || step "   !! 钮中心落在交通灯区内"

step "── 点返回(真鼠标)──"
before=$(dom attr '[data-workflow-active-stage]' data-workflow-active-stage); before=$(jget "$before" value)
dom click "$BX" "$BY" >/dev/null || die "点返回没发出去"
sleep 2
out=$(dom attr '[data-workflow-active-stage]' data-workflow-active-stage); after=$(jget "$out" value)
step "   阶段: $before → $after"
out=$(dom qa '[data-comfy-canvas-exit]'); step "   切走后返回钮命中数(应为 0,阶段页已隐藏): $out"
vg8 shot "$EV/02-after-exit-click.png" >/dev/null 2>&1; step "   截图 02-after-exit-click.png"
echo "EXIT_RESULT before=$before after=$after expected=assets" | tee -a "$LOG"

step "── 回画布页,停满 ${HOLD_S}s 数风暴(R5-①)──"
orb_switch storyboard
sleep 3
out=$(dom waitdom '[data-comfy-canvas-exit]' 10000); step "   回到占位页后返回钮: rc=$? $out"
vg8 shot "$EV/03-placeholder-again.png" >/dev/null 2>&1
L0=$(wc -l < "$SCLOG" | tr -d ' ')
T0=$(date +%s)
step "   ★ T0 sidecar 日志 $L0 行"
n=0
while [[ $(( $(date +%s) - T0 )) -lt $HOLD_S ]]; do
  sleep 30
  rss=$(ps -axo rss=,command= | grep -F -- "--type=renderer" | grep -F -- "--user-data-dir=$C" | grep -v grep | awk '{s+=$1} END{print s+0}')
  step "   +$(( $(date +%s) - T0 ))s 渲染进程 RSS 合计 ${rss} KB; gone=$(grep -c 'Renderer process gone' "$C"/logs/diagnostics/diagnostics-$(date +%Y-%m-%d).jsonl 2>/dev/null)"
done
TAIL=$(tail -n +"$((L0+1))" "$SCLOG")
echo "$TAIL" > "$EV/sidecar-tail-hold.log"
c400=$(echo "$TAIL" | grep -c -F 'POST /comfy/bridge/reference HTTP/1.1" 400')
c200=$(echo "$TAIL" | grep -c -F 'POST /comfy/bridge/reference HTTP/1.1" 200')
echo "STORM_RESULT hold_s=$HOLD_S reference_400=$c400 reference_200=$c200" | tee -a "$LOG"
step "   窗口内 /comfy/bridge/reference:400×$c400  200×$c200(修前同场景 5 分钟 5.4 万–5.7 万条 400)"
vg8 shot "$EV/04-after-hold.png" >/dev/null 2>&1
out=$(dom snap '.studio-sidebar' '[data-comfy-canvas-placeholder]' '[data-comfy-canvas-exit]'); step "   窗口结束快照: $out"

step "── 应用输出日志(R3)──"
step "   app-stdio.log: $(ls -la "$C/logs/app-stdio.log" 2>/dev/null | awk '{print $5" 字节 "$6" "$7" "$8}')"
# 应用原始输出里有没有令牌值:读克隆里的令牌文件,只在日志里数命中,令牌值不打印、不落盘
python3 -I - "$C" "$EV/app-stdout.log" "$C/logs/app-stdio.log" <<'PY' 2>&1 | tee -a "$LOG"
import os
import sys

clone, logs = sys.argv[1], sys.argv[2:]
try:
    with open(os.path.join(clone, "comfyui", "remote-image-token.txt"), encoding="utf-8") as fh:
        token = fh.read().strip()
except OSError:
    token = ""
if not token:
    print("TOKEN_SCAN 令牌文件不在或为空,无从比对")
    sys.exit(0)
for log in logs:
    if not os.path.exists(log):
        print("TOKEN_SCAN %s 不存在" % os.path.basename(log))
        continue
    with open(log, encoding="utf-8", errors="replace") as fh:
        data = fh.read()
    print("TOKEN_SCAN %s 字节=%d 命中=%d" % (os.path.basename(log), len(data), data.count(token)))
PY

cleanup
step "==== 真机验证结束 ===="
echo "EV_DIR=$EV"
