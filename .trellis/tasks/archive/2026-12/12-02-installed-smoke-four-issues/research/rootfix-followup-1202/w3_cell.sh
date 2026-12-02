#!/bin/zsh
# W3 分格实验驱动(1202 rootfix-followup;计划 W3 第 2–6 步)。
# 只驱动冒烟克隆里的后台应用(MYSTUDIO_SMOKE_BACKGROUND=1 + --user-data-dir=<克隆>);
# 不改产品代码、不写生产库、不删东西、不碰别人的实例。
# 用法(后台跑,输出落 w3/cell-<格>.log,分格证据落 w3/cell-<格>/):
#   zsh /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w3_cell.sh A|B|C|D|O
#   A  进项目、挂载后零求值,等 5 分钟
#   B  同 A,挂载后每秒 1 次 Runtime.evaluate(1+1) 共 120 次,再等到满 5 分钟;窗口满且没崩 → 最后做 ③悬浮球切换实测
#   C  停首页(预热后不进项目),同样 120 次求值,再观察到满 5 分钟(对照)
#   D  进页后依次切阶段(manuals → novel → storyboard),记求值次数,再等 5 分钟(仅当格 A 是「挂上但不上传」)
#   O  进页后立刻做 ③悬浮球切换实测,再等到满 5 分钟
#   E  两条回写项放回收件箱后进页,挂载后零求值等 90 秒(复现 L6 两次的崩法;窗口长度用 W3_WINDOW_S=90)
# 带求值的工具只有 vg_cdp.mjs(每次 eval/clickeval = 1 次 Runtime.evaluate);定位与点击一律走零求值的 w3-cells.mjs。
# 每格自带看门狗:起应用后 9 分钟必杀克隆主进程。
# 第二轮(1202 18:50 起) additions:
#   W3_RUN_TAG   证据目录另起子目录(w3/<tag>/cell-<格>),不覆盖第一轮的 w3/cell-*/;不设 = 原行为
#   收件箱守卫   格 E 要求收件箱里两条回写项在位;其余格要求收件箱已清空(两条挪去了 inbox-hold)
#   闹钟口径     每次 CDP 调用外层闹钟 25 秒(预热最多试 4 次,每次页内最多等 20 秒)
#   W3_METRICS=1 才开 JS 堆/DOM 被动读数(Performance.*/Memory.* 域;默认不开,各格只留 ps 采样的 RSS)
set -u
setopt no_nomatch
CELL="$1"
D=/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202
W3=$D/w3
CD=$W3/${W3_RUN_TAG:+$W3_RUN_TAG/}cell-$CELL
mkdir -p "$CD"
VG=/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/archive/2026-12/12-01-video-review-gate/research/live-fire-1201/vg_cdp.mjs
DOMTOOL=$D/w3-cells.mjs
C=/var/folders/1k/2665d1ms78vgwtdwp5166gww0000gn/T/mystudio-project-workflow-run-msLYUG
BIN="/Applications/漫影工作室.app/Contents/MacOS/漫影工作室"
HELPER="/Applications/漫影工作室.app/Contents/Frameworks/漫影工作室 Helper.app/Contents/MacOS/漫影工作室 Helper"
ASAR=/Applications/漫影工作室.app/Contents/Resources/app.asar
DIAG="$C/logs/diagnostics/diagnostics-2026-12-02.jsonl"
SCDIR="$C/logs/sidecars"
PRODMAN="/Users/zhengbingjin/Library/Application Support/漫影工作室/comfyui/manifest.json"
export CDP_PORT=9333
export C            # awk 里用 ENVIRON["C"] 取克隆路径:awk 自己的命令行里不出现路径,免得 ps 查到自己
WATCHDOG_S=${W3_WATCHDOG_S:-540}
WINDOW_S=${W3_WINDOW_S:-300}
MAINPID=""; SAMPLER_PID=""; METRICS_PID=""; SCLOG=""
T_LAUNCH=0; T_PREWARM=0; T0=0; T_CRASH=0; SC_LINES_AT_CRASH=0; SC_LINES_AT_T0=0
GONE_BEFORE=0; DIAG_BEFORE=0; ASAR_BEFORE=""; ASAR_AFTER=""
EVALS_PRE=0; EVALS_POST=0; DOM_POST=0
CRASH_DETECTED=0; FINISHED=0
ORB_RESULT=""
LANDING=""

stamp() { date '+%H:%M:%S'; }
step()  { print -r -- "[$(stamp)] $*"; }
die()   { print -r -- "[$(stamp)] STOP(格 $CELL): $*"; exit 1; }
dom()   { perl -e 'alarm shift; exec @ARGV' 25 node "$DOMTOOL" "$@"; }   # 零求值 DOM 域工具(外层闹钟 25 秒;单条命令 8 秒超时)
vg8()   { perl -e 'alarm shift; exec @ARGV' 8 node "$VG" "$@"; }         # 每秒 1 拍的求值用:8 秒没回就算这次失败
vg25()  { perl -e 'alarm shift; exec @ARGV' 25 node "$VG" "$@"; }        # 预热用:每次调用 25 秒闹钟(页内最多等 20 秒)
jget()  { python3 -I -c 'import json,sys
v=json.loads(sys.argv[1])
for k in sys.argv[2].split("/"):
    v=v[k]
print(v)' "$1" "$2"; }
gone_count() { local n; n=$(grep -c 'Renderer process gone' "$DIAG" 2>/dev/null); print -r -- "${n:-0}"; }
gone_reasons() {  # 本格新增的 gone 行的 reason(去重;被 SIGTERM 时主进程也记一条 killed/15,那不算崩)
  python3 -I -c "import json,sys
lines=open(sys.argv[1],encoding='utf-8',errors='replace').read().splitlines()[int(sys.argv[2]):]
print(' '.join(sorted({str((json.loads(l).get('context') or {}).get('reason','?')) for l in lines if 'Renderer process gone' in l})) or '-')" "$DIAG" "$DIAG_BEFORE"
}
diag_lines() { print -r -- "$(wc -l < "$DIAG" 2>/dev/null | tr -d ' ')"; }
app_procs() {  # 漫影主进程 + Helper 进程(按可执行路径认;ps/awk 自己的命令行不算)
  ps -axo pid=,ppid=,command= | awk -v b="$BIN" -v h="$HELPER" '$3!="awk" && $3!="ps" && ($3==b || index($0, h " --type=") > 0)'
}
clone_procs() {  # 命令行里带克隆路径的进程(克隆自己的);不含本脚本
  ps -axo pid=,command= | awk 'index($0, ENVIRON["C"]) > 0 { print }' | awk -v me="$$" '$1 != me'
}
sc_counts() {  # $1 = sidecar 日志
  local f="$1"
  print -r -- "lines=$(wc -l < "$f" | tr -d ' ') writebacks=$(grep -a -c 'GET /comfy/bridge/writebacks' "$f") ack=$(grep -a -c 'writebacks/ack' "$f") ref200=$(grep -a -c 'POST /comfy/bridge/reference HTTP/1.1" 200' "$f") ref400=$(grep -a -c 'POST /comfy/bridge/reference HTTP/1.1" 400' "$f") refOther=$(grep -a 'POST /comfy/bridge/reference HTTP/1.1"' "$f" | grep -a -v -c -E '" (200|400) ')'"
}
crash_window() {  # 印两行:本格第一条 gone 的本地时刻 -5s / +15s
  python3 -I -c "import json,sys,datetime
lines=open(sys.argv[1],encoding='utf-8',errors='replace').read().splitlines()[int(sys.argv[2]):]
t=[json.loads(l)['timestamp'] for l in lines if 'Renderer process gone' in l][0]
d=datetime.datetime.fromisoformat(t.replace('Z','+00:00')).astimezone()
print((d-datetime.timedelta(seconds=5)).strftime('%Y-%m-%d %H:%M:%S'))
print((d+datetime.timedelta(seconds=15)).strftime('%Y-%m-%d %H:%M:%S'))" "$DIAG" "$DIAG_BEFORE"
}

pre() {
  step "── 硬前置(起应用前)──"
  ASAR_BEFORE=$(shasum -a 256 "$ASAR" | cut -d' ' -f1)
  step "   装机包指纹(前): $(stat -f '%Sm %z' -t '%Y-%m-%d %H:%M:%S' "$ASAR") $ASAR_BEFORE"
  if lsof -nP -iTCP:17001 -sTCP:LISTEN >/dev/null 2>&1; then die "17001 有人监听(停手条件 1)——不起克隆应用"; fi
  local a; a=$(app_procs)
  [[ -n "$a" ]] && die "已有漫影实例在跑(不杀别人的实例,等它退): $(print -r -- "$a" | head -3)"
  # 计划原文的 pgrep「ComfyUI|comfyui」在别的会话跑 comfyui 目录下的单测时会命中测试命令行(14:21 亲见:node --test / npm run test:py / pytest)。
  # 引擎判据取实质两条:17001 有人听,或 python 在跑 ComfyUI main.py;原样命中行全部记进日志备查。
  local raw eng
  raw=$(pgrep -fl '[C]omfyUI|[c]omfyui' | cut -c1-600)
  print -r -- "$raw" | sed 's/^/   pgrep ComfyUI|comfyui 原样命中: /'
  eng=$(print -r -- "$raw" | grep -i -E 'main\.py|--port[ =]+17001|base-directory|input-directory')
  [[ -n "$eng" ]] && die "疑似 ComfyUI 引擎进程(不起克隆应用): $eng"
  step "   ComfyUI 引擎进程: 无(pgrep 原样命中 $(print -r -- "$raw" | grep -c .) 行,均非引擎)"
  local p
  for p in 17595 9333; do
    lsof -nP -iTCP:$p -sTCP:LISTEN >/dev/null 2>&1 && die "$p 被占"
  done
  [[ -e "/Users/zhengbingjin/Library/Application Support/漫影工作室/comfyui/remote-engine.json" ]] && die "remote-engine.json 存在"
  local IN; IN=$(python3 -I -c "import json,sys;print(json.load(open(sys.argv[1]))['inputDir'])" "$PRODMAN")
  stat -f '%m %N' "$IN"/my-shot-* "$IN"/my-asset-* | sort > "$CD/engine-input-before.txt"
  step "   17001/17595/9333 无监听;无漫影/ComfyUI 进程;remote-engine.json 不存在;在用输入目录 $IN:$(wc -l < "$CD/engine-input-before.txt" | tr -d ' ') 行(mtime 基线已落盘)"
  DIAG_BEFORE=$(diag_lines); GONE_BEFORE=$(gone_count)
  step "   diagnostics: $DIAG_BEFORE 行,gone=$GONE_BEFORE;sidecar 日志: $(ls "$SCDIR" | tr '\n' ' ')"
  local pending; pending=$(ls "$C/comfyui/bridge-inbox" 2>/dev/null | grep -v '^\.sequence\.json$' | tr '\n' ' ')
  step "   克隆收件箱(未 ack 的回写项 = 各格共有的混杂变量): ${pending:-(空)};inbox-hold: $(ls "$C/inbox-hold" 2>/dev/null | tr '\n' ' ')"
  if [[ "$CELL" == "E" || "$CELL" == "E2" ]]; then
    [[ "$pending" == "00000001.json 00000002.json " ]] || die "格 $CELL 要求收件箱里两条回写项都在原路径原名,现为: ${pending:-(空)}"
  else
    [[ -z "$pending" ]] || die "格 $CELL 要求收件箱已清空(两条回写项挪去 inbox-hold),现为: $pending"
  fi
  git -C /Users/zhengbingjin/Project/Github/MYStudio status --porcelain > "$CD/git-status-before.txt"
  step "   git status --porcelain $(wc -l < "$CD/git-status-before.txt" | tr -d ' ') 行"
}

sampler_start() {
  ( while true; do
      mem=$(ps -axo pid=,ppid=,rss=,command= | awk -v p="$MAINPID" '$2==p && $3!="awk" && $3!="ps" { t=""; for(i=4;i<=NF;i++){ if ($i ~ /^--type=/) { split($i,a,"="); t=a[2]; break } } if (t=="") t="main"; printf "%s#%s=%sMB ", t, $1, int($3/1024) }')
      # sidecar 日志行数现取最新一份(子壳起于预热之前,拿不到主壳后来才赋值的 SCLOG;第一轮里这一列恒为 0)
      scl=$(ls -t "$SCDIR"/image-gen-*.log 2>/dev/null | head -1); scn=${scl##*/image-gen-}
      print -r -- "[$(date '+%H:%M:%S')] SAMP gone=$(gone_count) diag=$(diag_lines) sc=${scn:-none}:$(wc -l < "${scl:-/dev/null}" | tr -d ' ') | $mem"
      if (( $(date +%s) - T_LAUNCH > WATCHDOG_S )); then
        print -r -- "[$(date '+%H:%M:%S')] WATCHDOG: 起应用已超 ${WATCHDOG_S}s → kill 克隆主进程 $MAINPID"
        kill "$MAINPID" 2>/dev/null
      fi
      # 跑的中途 17001 有人听 = 克隆的上传会打到生产引擎 → 立刻收掉克隆应用(停手条件 1)
      if lsof -nP -iTCP:17001 -sTCP:LISTEN >/dev/null 2>&1; then
        print -r -- "[$(date '+%H:%M:%S')] !! 17001 中途有人监听 → 立刻 kill 克隆主进程 $MAINPID"
        kill "$MAINPID" 2>/dev/null
      fi
      sleep 1
    done ) > "$CD/sampler.log" 2>&1 &
  SAMPLER_PID=$!
}
metrics_start() {  # 每 2 秒一次被动读数(JS 堆已用/总量、DOM 节点数;Performance.*/Memory.* 域,不是求值);渲染进程没了就自停
  ( while true; do
      out=$(perl -e 'alarm shift; exec @ARGV' 10 node "$DOMTOOL" metrics 2>/dev/null)
      print -r -- "$out" >> "$CD/metrics.log"
      (( $(gone_count) > GONE_BEFORE )) && break
      (( $(date +%s) - T_LAUNCH > WATCHDOG_S )) && break
      sleep ${W3_METRICS_INTERVAL_S:-2}
    done ) &
  METRICS_PID=$!
}
sampler_stop() {
  [[ -n "$SAMPLER_PID" ]] && kill "$SAMPLER_PID" 2>/dev/null; SAMPLER_PID=""
  [[ -n "$METRICS_PID" ]] && kill "$METRICS_PID" 2>/dev/null; METRICS_PID=""
}

launch() {
  step "── 起应用(后台模式,窗口不显示)──"
  T_LAUNCH=$(date +%s); touch "$CD/t-launch"
  MYSTUDIO_SMOKE_BACKGROUND=1 nohup "$BIN" --remote-debugging-port=9333 --user-data-dir="$C" > "$CD/app-stdout.log" 2>&1 < /dev/null &
  MAINPID=$!
  disown
  step "   $(date '+%Y-%m-%d %H:%M:%S') 起;克隆主进程 PID $MAINPID"
  local i
  for i in {1..40}; do
    curl -s --max-time 2 http://127.0.0.1:9333/json/list > "$CD/cdp-list.json" 2>/dev/null
    grep -q '"type": "page"' "$CD/cdp-list.json" 2>/dev/null && break
    kill -0 "$MAINPID" 2>/dev/null || die "主进程 $MAINPID 起后即退"
    sleep 0.5
  done
  grep -q '"type": "page"' "$CD/cdp-list.json" 2>/dev/null || die "20 秒内 9333 没出现 page target"
  step "   page target 出现(起后约 $(( $(date +%s) - T_LAUNCH )) 秒): $(python3 -I -c 'import json,sys;print([(t["type"],t["title"]) for t in json.load(open(sys.argv[1]))])' "$CD/cdp-list.json")"
  step "   克隆进程: $(pgrep -fl "[u]ser-data-dir=$C" | cut -c1-70 | head -3 | tr '\n' ';')"
  ASAR_AFTER=$(shasum -a 256 "$ASAR" | cut -d' ' -f1)
  local same="(与前相同)"; [[ "$ASAR_AFTER" == "$ASAR_BEFORE" ]] || same="!!与前不同(停手条件 3)"
  step "   装机包指纹(起后): $(stat -f '%Sm %z' -t '%Y-%m-%d %H:%M:%S' "$ASAR") $ASAR_AFTER $same"
  sampler_start
  if [[ -n "${W3_METRICS:-}" ]]; then metrics_start; step "   堆/DOM 被动读数已开(每 2 秒;Performance.*/Memory.* 域)"; else step "   JS 堆被动读数未开(W3_METRICS 未设;只留 ps 采样 RSS)"; fi
}

prewarm() {
  step "── 预热(页内求值:setup + 轮询 status 到 running;每次调用 25 秒闹钟、页内最多等 20 秒,最多 4 次)──"
  local out rc try
  for try in 1 2 3 4; do
    out=$(vg25 eval "(async()=>{const t0=Date.now();let last=null;while(Date.now()-t0<20000){try{await window.imageGenRuntime?.setup?.();const s=await window.imageGenRuntime?.status?.();last={running:!!(s&&s.running),setupStage:(s&&s.setupStage)??null,ms:Date.now()-t0};if(s&&s.running)return JSON.stringify(last)}catch(e){last={err:String((e&&e.message)||e),ms:Date.now()-t0}}await new Promise(r=>setTimeout(r,1000))}return JSON.stringify({timeout:true,last})})()"); rc=$?
    EVALS_PRE=$((EVALS_PRE+1))
    [[ $rc -eq 0 && "$out" == *'"running":true'* ]] && break
    step "   预热第 $try 次未成 rc=$rc out=$(print -r -- "$out" | head -c 300)"
  done
  [[ $rc -eq 0 && "$out" == *'"running":true'* ]] || die "预热失败(已试 $try 次;同一方法不再试)"
  step "   prewarm(第 $try 次成) → $out"
  SCLOG=$(ls -t "$SCDIR"/image-gen-*.log | head -1)
  step "   sidecar 日志 $SCLOG($(wc -l < "$SCLOG" | tr -d ' ') 行);17595 监听: $(lsof -nP -iTCP:17595 -sTCP:LISTEN | awk 'NR==2{print $1,$2}');17001 监听行数: $(lsof -nP -iTCP:17001 -sTCP:LISTEN | wc -l | tr -d ' ')"
  T_PREWARM=$(date +%s)
}

dom_click() {  # $1=css $2=text(可空) $3=标签;DOM 域定位 + 真鼠标
  local css="$1" text="$2" label="$3" out rc x y try
  for try in 1 2 3 4 5 6; do
    out=$(dom box "$css" "$text"); rc=$?
    DOM_POST=$((T0 > 0 ? DOM_POST+1 : DOM_POST))
    if [[ $rc -eq 0 && "$out" == *'"found":true'* ]]; then
      x=$(jget "$out" cx); y=$(jget "$out" cy)
      if python3 -I -c 'import sys; sys.exit(0 if float(sys.argv[1]) > 0 else 1)' "$x"; then
        dom click "$x" "$y" >/dev/null || { step "   !! 真鼠标点击没发出去 rc=$? [$label] $(stamp);此刻 diagnostics gone=$(gone_count) reason=$(gone_reasons)(rc=4 = Input.dispatchMouseEvent 8 秒没应答,多半是渲染进程已不在)"; die "真鼠标点击失败 [$label]"; }
        step "   真鼠标点[$label] ($x,$y) ← $css"
        return 0
      fi
    fi
    sleep 0.5
  done
  die "点不到[$label] ← $css: $out"
}

enter_dom() {
  local out
  step "── 进项目(DOM 域定位 + 真鼠标;零求值)──"
  out=$(dom snap '.studio-sidebar' '[data-workflow-orb]' '.dashboard-project-card') || die "首页落点快照失败 rc=$? $out"
  step "   首页落点: $out"
  [[ "$out" == *'"stage":null'* ]] || die "首页阶段属性不是 null(应用一起来就不在首页?): $out"
  dom_click '.dashboard-project-card h3' '道劫' '项目名 道劫'
  # 「显示侧栏」按钮首页也有,不能拿它判「进了项目」;等项目侧栏那排导航按钮(L6 实测点项目名后约 7.6 秒才出现)够数再往下走
  out=$(dom waitcount 'button.studio-nav-button' 6 20000) || die "点项目名后 20 秒内工作室侧栏导航按钮不够 6 个 rc=$? $out(DOM 域脚本点不动)"
  step "   进了项目(侧栏导航按钮够数): $out"
  sleep 0.5
  dom_click 'button[aria-label="显示侧栏"]' '' '显示侧栏'
  sleep 0.8
  dom_click 'button.studio-nav-button' 'MY 工作流' 'MY 工作流'
  out=$(dom waitdom '[data-workflow-active-stage]' 20000) || die "点「MY 工作流」后阶段属性 20 秒没出现 rc=$? $out"
  T0=$(date +%s); SC_LINES_AT_T0=$(wc -l < "$SCLOG" | tr -d ' ')
  step "   ★ T0 面板挂上($(date -r $T0 '+%H:%M:%S');此时 sidecar 日志 $SC_LINES_AT_T0 行): $out"
  out=$(dom attr '[data-workflow-active-stage]' data-workflow-active-stage); DOM_POST=$((DOM_POST+1))
  LANDING="$(jget "$out" value)"
  step "   落点阶段(DOM 域读): $LANDING"
  out=$(dom snap '.studio-sidebar' '[data-workflow-orb]'); DOM_POST=$((DOM_POST+1))
  step "   挂载后快照(DOM 域,非求值): $out"
  LANDING="$LANDING $(print -r -- "$out" | python3 -I -c 'import json,sys;d=json.load(sys.stdin);p=d.get("present",{});print("sidebar_in_dom=%s orb=%s"%(p.get(".studio-sidebar"),p.get("[data-workflow-orb]")))')"
}

wait_window() {  # $1 = 起点 epoch;只读文件判崩,不碰 CDP
  local end=$(( $1 + WINDOW_S )) g
  while (( $(date +%s) < end )); do
    g=$(gone_count)
    if (( g > GONE_BEFORE )); then
      local rs; rs=$(gone_reasons)
      T_CRASH=$(date +%s); SC_LINES_AT_CRASH=$(wc -l < "$SCLOG" | tr -d ' ')
      if [[ "$rs" == "killed" || "$rs" == "clean-exit" ]]; then
        step "   ★ diagnostics 出现新的 Renderer process gone,但 reason=$rs(是被杀/正常退出,不是崩;窗口起点 +$(( T_CRASH - $1 ))s)"
        return 1
      fi
      CRASH_DETECTED=1
      step "   ★ diagnostics 出现新的 Renderer process gone reason=$rs(共 $g 条;窗口起点 +$(( T_CRASH - $1 ))s;此时 sidecar 日志 $SC_LINES_AT_CRASH 行)"
      return 1
    fi
    sleep 2
  done
  step "   窗口满 ${WINDOW_S}s,diagnostics 没有新的 gone(gone=$(gone_count))"
  return 0
}

hammer() {  # $1 = 次数;$2 = 起点 epoch(每秒 1 拍);每次 = 1 次 Runtime.evaluate(1+1),计 EVALS_POST
  local n=$1 base=$2 i out rc ok=0 bad=0 target now
  for i in $(seq 1 $n); do
    target=$(( base + i ))
    out=$(vg8 eval '1+1'); rc=$?
    EVALS_POST=$((EVALS_POST+1))
    if [[ $rc -eq 0 && "$out" == "2" ]]; then ok=$((ok+1)); else bad=$((bad+1)); step "   求值 #$i 失败 rc=$rc out=$(print -r -- "$out" | head -c 200)"; fi
    if (( i % 10 == 0 )); then step "   求值进度 $i/$n ok=$ok bad=$bad($(stamp))"; fi
    if (( $(gone_count) > GONE_BEFORE )); then
      local rs; rs=$(gone_reasons)
      T_CRASH=$(date +%s); SC_LINES_AT_CRASH=$(wc -l < "$SCLOG" | tr -d ' ')
      if [[ "$rs" == "killed" || "$rs" == "clean-exit" ]]; then step "   ★ 渲染进程 gone 但 reason=$rs(被杀/正常退出,不是崩;求值发到第 $i 次)"; return 1; fi
      CRASH_DETECTED=1
      step "   ★ diagnostics 出现新的 Renderer process gone reason=$rs(求值发到第 $i 次;共 $(gone_count) 条;此时 sidecar 日志 $SC_LINES_AT_CRASH 行)"
      return 1
    fi
    if (( bad >= 3 )); then step "   累计 3 次求值没回(渲染进程多半已不在但 diagnostics 还没记)——停发"; return 1; fi
    now=$(date +%s); (( now < target )) && sleep $(( target - now ))
  done
  step "   求值发完: 共 $i 次,ok=$ok bad=$bad"
  return 0
}

alive_snap() {  # $1 = 标签;窗口结束时的一次 DOM 域读数(渲染进程还活着才读得到);回 0=读到
  local out rc
  out=$(dom snap '.studio-sidebar' '[data-workflow-orb]' '[data-orb-stage-item="workbench"]'); rc=$?
  DOM_POST=$((DOM_POST+1))
  step "   [$1] DOM 域读数 rc=$rc: $out"
  return $rc
}

orb_open_stages() {  # 点悬浮球,保证 stages 区是展开的(③ 与格 D 共用;真鼠标;读数走 DOM 域)
  local out state
  dom_click '[data-workflow-orb]' '' '悬浮球'
  out=$(dom waitdom '[data-orb-section="stages"]' 6000); DOM_POST=$((DOM_POST+1))
  step "   stages 区出现? rc=$? $out"
  out=$(dom attr '[data-orb-section="stages"]' data-state); rc=$?
  DOM_POST=$((DOM_POST+1))
  state=$(jget "$out" value)
  step "   [data-orb-section=stages] data-state rc=$rc: $state"
  if [[ "$state" == "closed" ]]; then dom_click '[data-orb-section="stages"] button' '' '展开 stages 区'; sleep 0.5; fi
}

orb_test() {  # ③ 悬浮球能否从分镜阶段页切走(真鼠标;读数全走 DOM 域)
  local out rc before
  step "── ③悬浮球切换实测(真鼠标;DOM 域读数)──"
  out=$(dom snap '.studio-sidebar' '[data-workflow-orb]'); DOM_POST=$((DOM_POST+1))
  before=$(jget "$out" stage)
  step "   切换前快照: $out"
  ORB_RESULT="orb_test{before=$before"
  orb_open_stages || { ORB_RESULT="$ORB_RESULT orb_open=failed}"; return 1; }
  dom_click '[data-orb-stage-item="workbench"]' '' '视频工作台'
  out=$(dom waitdom '[data-workflow-active-stage="workbench"]' 10000); rc=$?
  DOM_POST=$((DOM_POST+1))
  step "   等阶段变 workbench: rc=$rc $out"
  out=$(dom snap '.studio-sidebar' '[data-workflow-orb]'); DOM_POST=$((DOM_POST+1))
  step "   切换后快照: $out"
  local sw=no sb=na
  [[ "$out" == *'"stage":"workbench"'* ]] && sw=yes
  sb=$(jget "$out" "present/.studio-sidebar" 2>/dev/null || print na)
  ORB_RESULT="$ORB_RESULT switched=$sw wait_rc=$rc sidebar_in_dom_after=$sb}"
  step "   ③ 结论读数: $ORB_RESULT"
}

orb_switch_to() {  # $1=阶段 id;真鼠标 + DOM 域读数;切完把 T0 重设为切换时刻(E′ 用)
  local out rc
  orb_open_stages || die "悬浮球切阶段($1)点不动"
  dom_click "[data-orb-stage-item=\"$1\"]" '' "阶段 $1"
  out=$(dom waitdom "[data-workflow-active-stage=\"$1\"]" 10000); rc=$?
  DOM_POST=$((DOM_POST+1))
  step "   切到 $1: rc=$rc $out"
  out=$(dom snap '.studio-sidebar' '[data-workflow-orb]'); DOM_POST=$((DOM_POST+1))
  step "   切换后快照: $out"
  T0=$(date +%s); SC_LINES_AT_T0=$(wc -l < "$SCLOG" | tr -d ' ')
  step "   ★ T0 重设为切到 $1 的时刻($(date -r $T0 '+%H:%M:%S');此时 sidecar 日志 $SC_LINES_AT_T0 行)"
}

stage_switch_D() {  # 格 D:依次切 manuals → novel → storyboard
  local s out
  for s in manuals novel storyboard; do
    orb_open_stages || die "悬浮球切阶段($s)点不动"
    dom_click "[data-orb-stage-item=\"$s\"]" '' "阶段 $s"
    out=$(dom waitdom "[data-workflow-active-stage=\"$s\"]" 10000); DOM_POST=$((DOM_POST+1))
    step "   切到 $s: rc=$? $out"
    sleep 2
  done
  T0=$(date +%s); SC_LINES_AT_T0=$(wc -l < "$SCLOG" | tr -d ' ')
  step "   ★ T0(D) 三段切完、回到 storyboard($(stamp));从此停手"
}

crash_artifacts() {
  local out="$CD/crash-artifacts.txt" cs ce rp renderer_pids
  {
    print -r -- "=== 崩溃物读数(只读) 格 $CELL  $(date '+%Y-%m-%d %H:%M:%S') ==="
    print -r -- "--- diagnostics: 全部 Renderer process gone 行 ---"
    grep -n 'Renderer process gone' "$DIAG" | cut -c1-240
    print -r -- "--- diagnostics: 本格新增行里第一条 gone 之前的 30 行(各截 260 字)---"
    python3 -I - "$DIAG" "$DIAG_BEFORE" <<'PY'
import json, sys
from collections import Counter
diag, first = sys.argv[1], int(sys.argv[2])
lines = open(diag, encoding="utf-8", errors="replace").read().splitlines()
new = lines[first:]
idx = [i for i, l in enumerate(new) if "Renderer process gone" in l]
if not idx:
    print("(本格新增行里没有 gone;打印本格最后 15 行)")
    for l in new[-15:]:
        print(l[:260])
else:
    i = idx[0]
    for l in new[max(0, i - 30):i + 2]:
        print(l[:260])
    c = Counter()
    for l in new[:i]:
        try:
            d = json.loads(l)
        except Exception:
            continue
        c[(d.get("level"), d.get("category"), d.get("message"))] += 1
    print("--- gone 之前按 level/category/message 计数(前 20)---")
    for k, n in c.most_common(20):
        print(n, k)
    print("CRASH_UTC", json.loads(new[i])["timestamp"])
PY
    print -r -- "--- 克隆里 dmp / Crashpad / Crash Reports(maxdepth 4)---"
    find "$C" -maxdepth 4 \( -name '*.dmp' -o -iname 'Crashpad' -o -iname 'Crash Reports' \)
    print -r -- "(以上为空 = 没有)"
    print -r -- "--- 克隆 logs 目录 ---"; ls -lt "$C/logs" "$C/logs/sidecars"
    if (( CRASH_DETECTED )); then
      print -r -- "--- sidecar 日志崩点前 30 行(崩点 = diagnostics 记 gone 时日志共 $SC_LINES_AT_CRASH 行)---"
      head -n "$SC_LINES_AT_CRASH" "$SCLOG" | tail -n 30
    fi
    print -r -- "--- 本格 sidecar 日志条数 ---"; sc_counts "$SCLOG"
    print -r -- "--- 应用 stdout/stderr 里的崩溃原文(app-stdout.log;V8 OOM / E2BIG 行)---"
    if [[ -s "$CD/app-stdout.log" ]]; then
      grep -n -E 'Near heap limit|Heap: used|V8 javascript OOM|Last few GCs|E2BIG|oom_stack_trace' "$CD/app-stdout.log" | cut -c1-300
      print -r -- "(app-stdout.log 共 $(wc -l < "$CD/app-stdout.log" | tr -d ' ') 行,全文另存本格目录)"
    else
      print -r -- "(没有 app-stdout.log)"
    fi
    print -r -- "--- 采样器(每秒:gone/diag 行数/sidecar 行数/各进程 RSS)---"; cat "$CD/sampler.log"
    if [[ -s "$CD/metrics.log" ]]; then
      print -r -- "--- 堆/DOM 被动读数(每 2 秒)---"; cat "$CD/metrics.log"
    else
      print -r -- "(本格没开堆/DOM 被动读数)"
    fi
    print -r -- "--- ~/Library/Logs/DiagnosticReports 最近 10 行 ---"; ls -lat ~/Library/Logs/DiagnosticReports | head -10
    print -r -- "--- 两个 DiagnosticReports 目录里比起应用时刻新的文件 ---"
    find ~/Library/Logs/DiagnosticReports /Library/Logs/DiagnosticReports -maxdepth 1 -type f -newer "$CD/t-launch" 2>/dev/null
    print -r -- "(以上为空 = 没有)"
    if (( CRASH_DETECTED )); then
      local -a w
      w=( ${(f)"$(crash_window)"} )
      cs=${w[1]}; ce=${w[2]}
      print -r -- "--- 系统日志 ReportCrash/crashreporterd [$cs ~ $ce](窄谓词)---"
      /usr/bin/log show --start "$cs" --end "$ce" --predicate 'process == "ReportCrash" OR process == "crashreporterd"' 2>&1 | head -40
      renderer_pids=$(grep -o 'renderer#[0-9]*=[0-9]*MB' "$CD/sampler.log" | sort -u | tr '\n' ' ')
      print -r -- "--- 采样器见过的渲染进程(renderer#pid=RSS)--- $renderer_pids"
      for rp in $(grep -o 'renderer#[0-9]*' "$CD/sampler.log" | sort -u | cut -d'#' -f2); do
        print -r -- "--- 系统日志里提到渲染进程 pid $rp 的行 [$cs ~ $ce] ---"
        /usr/bin/log show --start "$cs" --end "$ce" --predicate "eventMessage CONTAINS '$rp'" 2>&1 | grep -v '^Timestamp' | head -25
      done
    fi
  } > "$out" 2>&1
  step "   崩溃物读数落盘: $out($(wc -l < "$out" | tr -d ' ') 行)"
}

kill_app() {
  sampler_stop
  if [[ -n "$MAINPID" ]]; then
    if kill -0 "$MAINPID" 2>/dev/null; then
      step "── kill 克隆主进程 $MAINPID ──"
      kill "$MAINPID" 2>/dev/null
      local i; for i in {1..24}; do kill -0 "$MAINPID" 2>/dev/null || break; sleep 0.5; done
      if kill -0 "$MAINPID" 2>/dev/null; then step "   TERM 12 秒没退 → kill -9(只杀克隆主进程)"; kill -9 "$MAINPID" 2>/dev/null; sleep 1; fi
    fi
    local j resid
    resid=$(clone_procs)
    for j in {1..10}; do [[ -z "$resid" ]] && break; sleep 0.5; resid=$(clone_procs); done
    if [[ -n "$resid" ]]; then
      step "   残留克隆进程(命令行带克隆路径,是克隆自己的)→ 逐个 kill: $(print -r -- "$resid" | cut -c1-140)"
      print -r -- "$resid" | awk '{print $1}' | xargs kill 2>/dev/null
      sleep 1
    fi
    step "   收摊: 17595 $(lsof -nP -iTCP:17595 -sTCP:LISTEN | wc -l | tr -d ' ') 行;9333 $(lsof -nP -iTCP:9333 -sTCP:LISTEN | wc -l | tr -d ' ') 行;克隆路径进程 $(clone_procs | wc -l | tr -d ' ') 个;漫影进程 $(app_procs | wc -l | tr -d ' ') 个"
    MAINPID=""
  fi
}

post() {
  step "── 收尾读数(应用已退)──"
  ASAR_AFTER=$(shasum -a 256 "$ASAR" | cut -d' ' -f1)
  local same="(与本格开工相同)"; [[ "$ASAR_AFTER" == "$ASAR_BEFORE" ]] || same="!!与本格开工不同(停手条件 3)"
  step "   装机包指纹(收尾): $ASAR_AFTER $same"
  local IN; IN=$(python3 -I -c "import json,sys;print(json.load(open(sys.argv[1]))['inputDir'])" "$PRODMAN")
  if [[ -s "$CD/engine-input-before.txt" ]]; then
    stat -f '%m %N' "$IN"/my-shot-* "$IN"/my-asset-* | sort > "$CD/engine-input-after.txt"
    if diff -q "$CD/engine-input-before.txt" "$CD/engine-input-after.txt" >/dev/null; then
      step "   在用输入目录 mtime: $(wc -l < "$CD/engine-input-after.txt" | tr -d ' ') 行,与本格开工前 diff 为空"
    else
      step "   !! 在用输入目录 mtime 有变化(停手条件 1):"; diff "$CD/engine-input-before.txt" "$CD/engine-input-after.txt"
    fi
  else
    step "   (本格没走到取输入目录基线那一步——没起过应用,不比对)"
  fi
  step "   17001 $(lsof -nP -iTCP:17001 -sTCP:LISTEN | wc -l | tr -d ' ') 行;17595 $(lsof -nP -iTCP:17595 -sTCP:LISTEN | wc -l | tr -d ' ') 行;9333 $(lsof -nP -iTCP:9333 -sTCP:LISTEN | wc -l | tr -d ' ') 行;漫影进程 $(app_procs | wc -l | tr -d ' ') 个;克隆路径进程 $(clone_procs | wc -l | tr -d ' ') 个"
  if (( DIAG_BEFORE > 0 )); then step "   diagnostics: $(diag_lines) 行(本格新增 $(( $(diag_lines) - DIAG_BEFORE )) 行),gone=$(gone_count)"; fi
}

copy_evidence() {
  [[ -n "$SCLOG" ]] && cp -p "$SCLOG" "$CD/" 2>/dev/null
  sed -n "$((DIAG_BEFORE+1)),\$p" "$DIAG" > "$CD/diagnostics-new-lines.jsonl"
  cp -p "$DIAG" "$CD/diagnostics-after.jsonl"
}

final_crash_check() {  # 收尾时按 diagnostics 定「本格崩没崩」:窗口之外(比如 ③那一步)崩的也算;被 SIGTERM 的 killed/15 不算
  local rs; rs=$(gone_reasons)
  case "$rs" in
    *crashed*|*oom*|*abnormal-exit*|*integrity-failure*|*launch-failed*)
      CRASH_DETECTED=1
      if (( T_CRASH == 0 )); then
        T_CRASH=$(python3 -I -c "import json,sys,datetime,time
lines=open(sys.argv[1],encoding='utf-8',errors='replace').read().splitlines()[int(sys.argv[2]):]
t=[json.loads(l)['timestamp'] for l in lines if 'Renderer process gone' in l][0]
print(int(datetime.datetime.fromisoformat(t.replace('Z','+00:00')).timestamp()))" "$DIAG" "$DIAG_BEFORE")
        # 风暴随渲染进程一起停 → 此刻的 sidecar 行数 ≈ 崩点时的行数(只多出收摊前别的客户端的零星请求)
        SC_LINES_AT_CRASH=$(wc -l < "$SCLOG" | tr -d ' ')
      fi
      ;;
  esac
  print -r -- "   收尾核对: 本格新增 gone 的 reason=$rs → crashed=$CRASH_DETECTED $( (( CRASH_DETECTED )) && print -r -- "崩点 $(date -r $T_CRASH '+%H:%M:%S')" )"
}

finish() {
  if [[ -n "$SCLOG" ]]; then
    final_crash_check
    step "── 本格 sidecar 日志条数: $(sc_counts "$SCLOG")"
    crash_artifacts
  fi
  kill_app
  post
  copy_evidence
  step "════ SUMMARY 格 $CELL: crashed=$CRASH_DETECTED landing=$LANDING t0=$([[ $T0 -gt 0 ]] && date -r $T0 '+%H:%M:%S' || print n/a) t_crash=$([[ $T_CRASH -gt 0 ]] && date -r $T_CRASH '+%H:%M:%S' || print none) evals_pre_mount=$EVALS_PRE evals_post_mount=$EVALS_POST dom_cmds_post_mount=$DOM_POST $ORB_RESULT ════"
}

trap 'sampler_stop; (( FINISHED )) || { print -r -- "[$(stamp)] (异常退出路径:补做收尾)"; finish; }' EXIT
step "════ W3 格 $CELL 开始  $(date '+%Y-%m-%d %H:%M:%S')  驱动 pid $$ ════"
pre
launch
case "$CELL" in
  A)
    prewarm; enter_dom
    wait_window "$T0"
    (( CRASH_DETECTED )) || alive_snap "窗口满"
    ;;
  O)
    prewarm; enter_dom
    orb_test
    wait_window "$T0"
    (( CRASH_DETECTED )) || alive_snap "窗口满"
    ;;
  B)
    prewarm; enter_dom
    hammer 120 "$T0"
    if (( ! CRASH_DETECTED )); then wait_window "$T0"; fi
    if (( ! CRASH_DETECTED )); then
      if alive_snap "窗口满"; then orb_test; else step "   窗口满但渲染进程无应答(rc≠0)——不做 ③"; fi
    fi
    ;;
  E)
    prewarm; enter_dom
    wait_window "$T0"
    (( CRASH_DETECTED )) || alive_snap "窗口满"
    ;;
  E2)
    # E′:落点(存盘记的阶段)→ 悬浮球切回分镜阶段页 → 零求值等窗口(默认 90 秒由 W3_WINDOW_S 给)
    prewarm; enter_dom
    orb_switch_to storyboard
    wait_window "$T0"
    (( CRASH_DETECTED )) || alive_snap "窗口满"
    ;;
  C)
    prewarm
    out=$(dom snap '.studio-sidebar' '[data-workflow-orb]' '.dashboard-project-card') || die "首页落点快照失败 rc=$? $out"
    step "   停首页(不进项目): $out"
    [[ "$out" == *'"stage":null'* ]] || die "格 C 要求停首页,但阶段属性不是 null: $out"
    hammer 120 "$T_PREWARM"
    if (( ! CRASH_DETECTED )); then wait_window "$T_PREWARM"; fi
    (( CRASH_DETECTED )) || alive_snap "窗口满"
    ;;
  D)
    prewarm; enter_dom
    stage_switch_D
    wait_window "$T0"
    if (( ! CRASH_DETECTED )); then
      if alive_snap "窗口满"; then orb_test; else step "   窗口满但渲染进程无应答(rc≠0)——不做 ③"; fi
    fi
    ;;
  *) die "未知格 $CELL" ;;
esac
finish
FINISHED=1
exit 0
