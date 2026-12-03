#!/bin/bash
# 1203 真机验证驱动(第二段):待审区驳回行显示镜号(前档问题④,别的会话的在途修复,随本次工作树打包)。
# 只驱动冒烟克隆里的后台应用(窗口不显示、不写生产库)。前置:先跑 inject_review_fixture.py <克隆目录>。
# 用法: bash verify_rejected_row.sh <克隆目录> [证据目录]
set -u
C="$1"
EVB=/Users/zhengbingjin/Project/Github/MYStudio/.tmp/canvas-exit-fixes-1203
EV="${2:-$EVB/ev-rejected-$(date +%H%M%S)}"
R=/Users/zhengbingjin/Project/Github/MYStudio
DOMTOOL=$R/.zcode/workflow-drafts/rootfix-followup-1202-tools/w3-cells.mjs
VG=$R/.trellis/tasks/archive/2026-12/12-01-video-review-gate/research/live-fire-1201/vg_cdp.mjs
BIN="/Applications/漫影工作室.app/Contents/MacOS/漫影工作室"
export CDP_PORT=9333
mkdir -p "$EV"; LOG=$EV/verify.log; MAINPID=""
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
cleanup() {
  if [[ -n "$MAINPID" ]] && kill -0 "$MAINPID" 2>/dev/null; then
    kill -TERM "$MAINPID" 2>/dev/null; sleep 3
    kill -0 "$MAINPID" 2>/dev/null && kill -KILL "$MAINPID" 2>/dev/null
    step "已结束克隆主进程 $MAINPID"
  fi
}
die() { step "STOP: $*"; cleanup; exit 1; }
dom_click() {
  local css="$1" text="$2" label="$3" out rc x y try
  for try in 1 2 3 4 5 6; do
    out=$(dom box "$css" "$text"); rc=$?
    if [[ $rc -eq 0 && "$out" == *'"found":true'* ]]; then
      x=$(jget "$out" cx); y=$(jget "$out" cy)
      if python3 -I -c 'import sys; sys.exit(0 if float(sys.argv[1]) > 0 else 1)' "$x"; then
        dom click "$x" "$y" >/dev/null || die "真鼠标点击没发出去 [$label]"
        step "   真鼠标点[$label] ($x,$y) ← $css"; return 0
      fi
    fi
    sleep 0.5
  done
  die "点不到[$label] ← $css: $out"
}

step "==== 驳回行读数开始;克隆=$C 证据=$EV ===="
lsof -nP -iTCP:9333 -sTCP:LISTEN >/dev/null 2>&1 && { echo "9333 已被占用"; exit 2; }
step "── 起应用(后台模式)──"
MYSTUDIO_SMOKE_BACKGROUND=1 nohup "$BIN" --remote-debugging-port=9333 --user-data-dir="$C" > "$EV/app-stdout.log" 2>&1 < /dev/null &
MAINPID=$!; disown
for i in $(seq 1 40); do
  curl -s --max-time 2 http://127.0.0.1:9333/json/list > "$EV/cdp-list.json" 2>/dev/null
  grep -q '"type": "page"' "$EV/cdp-list.json" 2>/dev/null && break
  kill -0 "$MAINPID" 2>/dev/null || die "主进程起后即退"
  sleep 0.5
done
grep -q '"type": "page"' "$EV/cdp-list.json" 2>/dev/null || die "20 秒内 9333 没出现 page target"
ok=0
for try in 1 2 3 4; do
  out=$(vg25 eval "(async()=>{const t0=Date.now();let last=null;while(Date.now()-t0<20000){try{await window.imageGenRuntime?.setup?.();const s=await window.imageGenRuntime?.status?.();last={running:!!(s&&s.running)};}catch(e){last={err:String(e).slice(0,80)};}if(last&&last.running)break;await new Promise(r=>setTimeout(r,500));}return last;})()" 2>&1); rc=$?
  [[ $rc -eq 0 && "$out" == *'"running":true'* ]] && { ok=1; break; }
  step "   预热第 $try 次未成 rc=$rc $(echo "$out" | head -c 200)"
done
[[ $ok -eq 1 ]] || die "预热失败(同一方法试了 4 次,停手)"
step "── 进项目 ──"
dom_click '.dashboard-project-card h3' '道劫' '项目名 道劫'
dom waitcount 'button.studio-nav-button' 6 20000 >/dev/null || die "进项目后侧栏导航按钮不够 6 个"
sleep 0.5
dom_click 'button[aria-label="显示侧栏"]' '' '显示侧栏'; sleep 0.8
dom_click 'button.studio-nav-button' 'MY 工作流' 'MY 工作流'
dom waitdom '[data-workflow-active-stage]' 20000 >/dev/null || die "阶段属性没出现"
sleep 1
dom_click '[data-workflow-orb]' '' '悬浮球'
dom waitdom '[data-orb-section="stages"]' 6000 >/dev/null || die "stages 区没出现"
out=$(dom attr '[data-orb-section="stages"]' data-state)
if [[ "$(jget "$out" value)" == "closed" ]]; then dom_click '[data-orb-section="stages"] button' '' '展开 stages 区'; sleep 0.5; fi
dom_click '[data-orb-stage-item="workbench"]' '' '阶段 workbench'
dom waitdom '[data-workflow-active-stage="workbench"]' 10000 >/dev/null || die "切不到 workbench"
step "── 读数:待审区 ──"
out=$(dom waitdom '[data-video-rejected-row]' 20000); rc=$?
step "   驳回行出现? rc=$rc $out"
out=$(dom qa '[data-video-rejected-row]'); step "   驳回行条数: $out"
out=$(dom html '[data-video-rejected-row]' 1200); step "   驳回行 outerHTML: $out" | cut -c1-1500
out=$(dom qa '[data-testid="video-pending-count"]'); step "   待审计数标记: $out"
out=$(dom html '[data-testid="video-pending-count"]' 200); step "   待审计数: $out" | cut -c1-400
vg8 shot "$EV/10-workbench-rejected-row.png" >/dev/null 2>&1; step "   截图 10-workbench-rejected-row.png rc=$?"
cleanup
step "==== 驳回行读数结束 ===="
echo "EV_DIR=$EV"
