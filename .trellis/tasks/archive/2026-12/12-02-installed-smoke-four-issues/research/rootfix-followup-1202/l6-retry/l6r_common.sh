#!/bin/zsh
# L6-retry 公共段(1202 rootfix-followup;被同目录 landing.sh / phase.sh source,不单独运行)。
# 只驱动冒烟克隆里的后台应用(MYSTUDIO_SMOKE_BACKGROUND=1 + --user-data-dir=<克隆>);
# 不改产品代码、不写生产库、不删东西、不杀不是自己起的进程。
# 照 w3_cell.sh 的段落裁成;差别:
#   - 克隆路径从 l6-retry/clone-path.txt 读(clone: <绝对路径>);
#   - 只按「我起的克隆主进程 PID」结束进程;残留判定只认可执行文件在装机包里且带本克隆 --user-data-dir 的进程
#     (w3 第二轮 E′ 收摊时误杀过本会话的工具壳,见 w3-cells.md §10 第 1 条);
#   - 采样器每 2 秒查一次:装机包里可执行、但不带本克隆 --user-data-dir 的漫影进程(= 用户开了生产应用/别人的实例)
#     → 立刻结束克隆进程并记停手原因(派单要求每 30 秒至少查一次)。
# 每次 CDP 调用外层闹钟 25 秒(vg_cdp.mjs 自身无超时;渲染进程若崩,求值会永久挂起)。
# 调用方须先设:CD(本格证据目录)、WATCHDOG_S(看门狗秒数)、EXPECTED_ASAR(开工记下的装机包指纹)。

D=/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202
R=$D/l6-retry
VG=/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/archive/2026-12/12-01-video-review-gate/research/live-fire-1201/vg_cdp.mjs
DOMTOOL=$D/w3-cells.mjs
BIN="/Applications/漫影工作室.app/Contents/MacOS/漫影工作室"
BUNDLE="/Applications/漫影工作室.app/"
ASAR="/Applications/漫影工作室.app/Contents/Resources/app.asar"
PRODMAN="/Users/zhengbingjin/Library/Application Support/漫影工作室/comfyui/manifest.json"
export CDP_PORT=9333
export BUNDLE

C=$(sed -n 's/^clone: //p' "$R/clone-path.txt" | head -1)
[[ -n "$C" && -d "$C" ]] || { print -r -- "[$(date '+%H:%M:%S')] STOP: 读不到克隆路径(clone-path.txt 的 clone: 行)或目录不存在"; exit 1; }
[[ -e "$C/.mystudio-smoke-keep-clone" ]] || { print -r -- "[$(date '+%H:%M:%S')] STOP: 克隆缺 .mystudio-smoke-keep-clone 标记: $C"; exit 1; }
export C
SCDIR="$C/logs/sidecars"
DIAG="$C/logs/diagnostics/diagnostics-$(date +%Y-%m-%d).jsonl"

MAINPID=""; SAMPLER_PID=""; SCLOG=""
T_LAUNCH=0; T0=0; T_CRASH=0; SC_LINES_AT_CRASH=0; SC_LINES_AT_T0=0
GONE_BEFORE=0; DIAG_BEFORE=0; ASAR_BEFORE=""; ASAR_AFTER=""
EVALS_PRE=0; EVALS_POST=0; DOM_POST=0
CRASH_DETECTED=0; FINISHED=0
LANDING=""; ABORT_FILE=""

stamp() { date '+%H:%M:%S'; }
step()  { print -r -- "[$(stamp)] $*"; }
die()   { print -r -- "[$(stamp)] STOP: $*"; exit 1; }
vg25()  { perl -e 'alarm shift; exec @ARGV' 25 node "$VG" "$@"; }
dom()   { perl -e 'alarm shift; exec @ARGV' 25 node "$DOMTOOL" "$@"; }   # 零求值 DOM 域工具(DOM/Input/Performance/Memory;不进 Runtime)
jget()  { python3 -I -c 'import json,sys
v=json.loads(sys.argv[1])
for k in sys.argv[2].split("/"):
    v=v[int(k)] if k.lstrip("-").isdigit() and isinstance(v,list) else v[k]
print(json.dumps(v,ensure_ascii=False) if isinstance(v,(dict,list)) else v)' "$1" "$2"; }

diag_lines() { print -r -- "$(wc -l < "$DIAG" 2>/dev/null | tr -d ' ')"; }
gone_count() { local n; n=$(grep -c 'Renderer process gone' "$DIAG" 2>/dev/null); print -r -- "${n:-0}"; }
gone_reasons() {  # 本格新增 gone 行的 reason(去重;被 SIGTERM 时主进程记 killed/15,那不算崩)
  python3 -I -c "import json,sys
lines=open(sys.argv[1],encoding='utf-8',errors='replace').read().splitlines()[int(sys.argv[2]):]
print(' '.join(sorted({str((json.loads(l).get('context') or {}).get('reason','?')) for l in lines if 'Renderer process gone' in l})) or '-')" "$DIAG" "$DIAG_BEFORE"
}
CB=${C:t}   # 克隆目录名(唯一随机后缀)。注意:Helper 进程的 --user-data-dir 是规范路径 /private/var/…(/var 是符号链接),
            # 与这里手里的 /var/… 字面不同——22:25 第一次起应用就是按字面比,把克隆自己的 Helper 误判成别人的实例;故按目录名判归属。
is_clone_cmd() { [[ "$1" == *"--user-data-dir="*/"$CB"* ]]; }
bundle_pids() {  # 可执行文件在装机包里的漫影进程 PID(主进程 + Helper;按命令行开头锚定,本会话的壳/工具命令行不以装机包路径开头,不会误中)
  { pgrep -f "^/Applications/漫影工作室.app/Contents/MacOS/漫影工作室( |\$)" 2>/dev/null
    pgrep -f "^/Applications/漫影工作室.app/Contents/Frameworks/漫影工作室 Helper.app/Contents/MacOS/漫影工作室 Helper --type=" 2>/dev/null } | sort -u | grep -v '^$'
  return 0
}
ppid_of() { ps -o ppid= -p "$1" 2>/dev/null | tr -d ' '; }
app_procs() {  # 装机包里的漫影主进程 + Helper,全部
  local p; for p in $(bundle_pids); do ps -o pid=,ppid=,command= -p "$p" 2>/dev/null; done
}
foreign_app_procs() {  # 装机包里的漫影进程里、不属于本克隆的(= 用户开了生产应用 / 别人的实例)。本克隆 = 命令行带本克隆 --user-data-dir,或是本克隆主进程的直接子进程
  local p c
  for p in $(bundle_pids); do
    c=$(ps -o command= -p "$p" 2>/dev/null); [[ -n "$c" ]] || continue
    is_clone_cmd "$c" && continue
    [[ -n "$MAINPID" && "$(ppid_of "$p")" == "$MAINPID" ]] && continue
    print -r -- "$p $c"
  done
  return 0
}
clone_procs() {  # 本克隆自己的漫影进程(带本克隆 --user-data-dir,或是本脚本起的克隆主进程的直接子进程)
  local p c
  for p in $(bundle_pids); do
    c=$(ps -o command= -p "$p" 2>/dev/null); [[ -n "$c" ]] || continue
    is_clone_cmd "$c" || [[ -n "$MAINPID" && "$(ppid_of "$p")" == "$MAINPID" ]] || continue
    print -r -- "$p $c"
  done
  return 0
}
foreign_sidecar() {  # 17595 上有活着的监听进程、但不是克隆主进程的直接子进程(= 别的实例的 sidecar);进程已退的半关监听不算
  local sp pp
  for sp in $(lsof -nP -iTCP:17595 -sTCP:LISTEN 2>/dev/null | awk 'NR>1{print $2}' | sort -u); do
    kill -0 "$sp" 2>/dev/null || continue
    pp=$(ppid_of "$sp")
    [[ "$pp" != "$MAINPID" ]] && print -r -- "pid=$sp ppid=$pp cmd=$(ps -o command= -p "$sp" 2>/dev/null | cut -c1-120)"
  done
  return 0
}
sc_counts() {  # $1 = sidecar 日志
  local f="$1"
  print -r -- "lines=$(wc -l < "$f" | tr -d ' ') writebacks=$(grep -a -c 'GET /comfy/bridge/writebacks' "$f") ack=$(grep -a -c 'writebacks/ack' "$f") ref200=$(grep -a -c 'POST /comfy/bridge/reference HTTP/1.1" 200' "$f") ref400=$(grep -a -c 'POST /comfy/bridge/reference HTTP/1.1" 400' "$f") actionsGet=$(grep -a -c 'GET /comfy/bridge/actions' "$f") actionsPost=$(grep -a -c 'POST /comfy/bridge/actions HTTP' "$f") actionsAck=$(grep -a -c 'actions/ack' "$f")"
}
sc_newest() { ls -t "$SCDIR"/image-gen-*.log 2>/dev/null | head -1; }

pre() {
  step "── 硬前置(起应用前)──"
  ASAR_BEFORE=$(shasum -a 256 "$ASAR" | cut -d' ' -f1)
  step "   装机包指纹(前): $(stat -f '%Sm %z' -t '%Y-%m-%d %H:%M:%S' "$ASAR") $ASAR_BEFORE"
  [[ "$ASAR_BEFORE" == "$EXPECTED_ASAR" ]] || die "装机包指纹与开工记下的不同(停手条件 3): 现 $ASAR_BEFORE / 开工 $EXPECTED_ASAR"
  if lsof -nP -iTCP:17001 -sTCP:LISTEN >/dev/null 2>&1; then die "17001 有人监听(停手条件 1)——不起克隆应用"; fi
  local a; a=$(app_procs)
  [[ -n "$a" ]] && die "已有漫影实例在跑(不杀别人的实例,等它退): $(print -r -- "$a" | cut -c1-160 | head -3)"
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
  [[ -e "$C/project-locations.json" ]] && die "克隆里 project-locations.json 存在(隔离不成立)"
  DIAG_BEFORE=$(diag_lines); GONE_BEFORE=$(gone_count)
  step "   diagnostics: $DIAG_BEFORE 行,gone=$GONE_BEFORE;sidecar 日志: $(ls "$SCDIR" | tr '\n' ' ')"
  local pending; pending=$(ls "$C/comfyui/bridge-inbox" 2>/dev/null | grep -v '^\.sequence\.json$' | tr '\n' ' ')
  step "   克隆收件箱(未 ack 的回写项): ${pending:-(空)}"
  step "   隔离: $C/project-locations.json 不存在 ✓"
}

sampler_loop() {  # 每 2 秒一拍:记 gone/diag 行数/sidecar 行数/各进程 RSS;三条让路判据(看门狗、17001 有人听、别人的漫影实例或 sidecar)→ 只 kill 本脚本起的克隆主进程
  local scl scn mem fa fs
  while true; do
    mem=$(ps -axo pid=,ppid=,rss=,command= | awk -v p="$MAINPID" '$2==p && $3!="awk" && $3!="ps" { t=""; for(i=4;i<=NF;i++){ if ($i ~ /^--type=/) { split($i,a,"="); t=a[2]; break } } if (t=="") t="main"; printf "%s#%s=%sMB ", t, $1, int($3/1024) }')
    scl=$(sc_newest); scn=${scl##*/image-gen-}
    print -r -- "[$(stamp)] SAMP gone=$(gone_count) diag=$(diag_lines) sc=${scn:-none}:$(wc -l < "${scl:-/dev/null}" | tr -d ' ') | $mem"
    if [[ -n "$MAINPID" ]] && kill -0 "$MAINPID" 2>/dev/null; then
      if (( $(date +%s) - T_LAUNCH > WATCHDOG_S )); then
        print -r -- "[$(stamp)] WATCHDOG: 起应用已超 ${WATCHDOG_S}s → kill 克隆主进程 $MAINPID"
        print -r -- "watchdog" > "$ABORT_FILE"; kill "$MAINPID" 2>/dev/null
      fi
      if lsof -nP -iTCP:17001 -sTCP:LISTEN >/dev/null 2>&1; then
        print -r -- "[$(stamp)] !! 17001 中途有人监听 → 立刻 kill 克隆主进程 $MAINPID"
        print -r -- "port17001" > "$ABORT_FILE"; kill "$MAINPID" 2>/dev/null
      fi
      fa=$(foreign_app_procs)
      if [[ -n "$fa" ]]; then
        print -r -- "[$(stamp)] !! 出现不带本克隆 --user-data-dir 的漫影进程(用户开了生产应用/别人的实例)→ 立刻 kill 克隆主进程 $MAINPID;对方: $(print -r -- "$fa" | cut -c1-160 | tr '\n' ';')"
        print -r -- "foreign-app" > "$ABORT_FILE"; kill "$MAINPID" 2>/dev/null
      fi
      fs=$(foreign_sidecar)
      if [[ -n "$fs" ]]; then
        print -r -- "[$(stamp)] !! 17595 的监听进程不是本克隆的 sidecar → 立刻 kill 克隆主进程 $MAINPID;$fs"
        print -r -- "foreign-sidecar" > "$ABORT_FILE"; kill "$MAINPID" 2>/dev/null
      fi
    fi
    sleep 2
  done
}
sampler_start() {
  sampler_loop > "$CD/sampler.log" 2>&1 &
  SAMPLER_PID=$!
}
sampler_stop() {
  [[ -n "$SAMPLER_PID" ]] && kill "$SAMPLER_PID" 2>/dev/null; SAMPLER_PID=""
}
aborted() { [[ -s "$ABORT_FILE" ]] && { print -r -- "$(cat "$ABORT_FILE")"; return 0; }; return 1; }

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
  ASAR_AFTER=$(shasum -a 256 "$ASAR" | cut -d' ' -f1)
  local same="(与前相同)"; [[ "$ASAR_AFTER" == "$ASAR_BEFORE" ]] || same="!!与前不同(停手条件 3)"
  step "   装机包指纹(起后): $(stat -f '%Sm %z' -t '%Y-%m-%d %H:%M:%S' "$ASAR") $ASAR_AFTER $same"
  [[ "$ASAR_AFTER" == "$ASAR_BEFORE" ]] || { print -r -- "asar-changed" > "$ABORT_FILE"; die "起后指纹变了"; }
  sleep 1
  step "   本克隆漫影进程(主进程+Helper,带本克隆 --user-data-dir): $(clone_procs | wc -l | tr -d ' ') 个,主进程 $MAINPID 在列=$(clone_procs | awk -v m="$MAINPID" '$1==m{print "yes"}') | 不带本克隆 --user-data-dir 的漫影进程(应为 0): $(foreign_app_procs | wc -l | tr -d ' ') 个"
  sampler_start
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
  SCLOG=$(sc_newest)
  step "   sidecar 日志 $SCLOG($(wc -l < "$SCLOG" | tr -d ' ') 行);17595 监听: $(lsof -nP -iTCP:17595 -sTCP:LISTEN | awk 'NR==2{print $1,$2}');17001 监听行数: $(lsof -nP -iTCP:17001 -sTCP:LISTEN | wc -l | tr -d ' ')"
}

dom_click() {  # $1=css $2=text(可空) $3=标签;DOM 域定位 + 真鼠标
  local css="$1" text="$2" label="$3" out rc x y try
  for try in 1 2 3 4 5 6; do
    out=$(dom box "$css" "$text"); rc=$?
    (( T0 > 0 )) && DOM_POST=$((DOM_POST+1))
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

enter_dom() {  # 首页 → 点项目名 → 开侧栏抽屉 → 点「MY 工作流」→ 等阶段属性出现;全程 DOM 域 + 真鼠标(零求值)
  local out
  step "── 进项目(DOM 域定位 + 真鼠标;零求值)──"
  out=$(dom snap '.studio-sidebar' '[data-workflow-orb]' '.dashboard-project-card') || die "首页落点快照失败 rc=$? $out"
  step "   首页落点: $out"
  [[ "$out" == *'"stage":null'* ]] || die "首页阶段属性不是 null(应用一起来就不在首页?): $out"
  dom_click '.dashboard-project-card h3' '道劫' '项目名 道劫'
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
}

orb_open_stages() {  # 点悬浮球,保证 stages 区是展开的(真鼠标;读数走 DOM 域)
  local out state rc
  dom_click '[data-workflow-orb]' '' '悬浮球'
  out=$(dom waitdom '[data-orb-section="stages"]' 6000); rc=$?; DOM_POST=$((DOM_POST+1))
  step "   stages 区出现? rc=$rc $out"
  out=$(dom attr '[data-orb-section="stages"]' data-state); DOM_POST=$((DOM_POST+1))
  state=$(jget "$out" value)
  step "   [data-orb-section=stages] data-state: $state"
  if [[ "$state" == "closed" ]]; then dom_click '[data-orb-section="stages"] button' '' '展开 stages 区'; sleep 0.5; fi
}

orb_switch_to() {  # $1=阶段 id;真鼠标 + DOM 域读数
  local out rc
  orb_open_stages || die "悬浮球切阶段($1)点不动"
  dom_click "[data-orb-stage-item=\"$1\"]" '' "阶段 $1"
  out=$(dom waitdom "[data-workflow-active-stage=\"$1\"]" 10000); rc=$?
  DOM_POST=$((DOM_POST+1))
  step "   等阶段变 $1: rc=$rc $out"
  out=$(dom snap '.studio-sidebar' '[data-workflow-orb]'); DOM_POST=$((DOM_POST+1))
  step "   切换后快照: $out"
  return $rc
}

wait_window() {  # $1 = 秒;只读文件判崩,不碰 CDP;回 0 = 窗口满且没崩
  local end=$(( $(date +%s) + $1 )) g rs
  while (( $(date +%s) < end )); do
    g=$(gone_count)
    if (( g > GONE_BEFORE )); then
      rs=$(gone_reasons); T_CRASH=$(date +%s); SC_LINES_AT_CRASH=$(wc -l < "$SCLOG" | tr -d ' ')
      if [[ "$rs" == "killed" || "$rs" == "clean-exit" ]]; then
        step "   ★ diagnostics 出现新的 Renderer process gone,但 reason=$rs(是被杀/正常退出,不是崩)"
        return 1
      fi
      CRASH_DETECTED=1
      step "   ★ diagnostics 出现新的 Renderer process gone reason=$rs(共 $g 条;此时 sidecar 日志 $SC_LINES_AT_CRASH 行)"
      return 1
    fi
    if aborted; then step "   采样器报停手原因: $(cat "$ABORT_FILE")"; return 1; fi
    sleep 2
  done
  step "   窗口满 $1 秒,diagnostics 没有新的 gone(gone=$(gone_count))"
  return 0
}

kill_app() {
  sampler_stop
  if [[ -n "$MAINPID" ]]; then
    if kill -0 "$MAINPID" 2>/dev/null; then
      step "── 结束克隆主进程 $MAINPID(SIGTERM;这是本脚本自己起的进程)──"
      kill "$MAINPID" 2>/dev/null
      local i; for i in {1..24}; do kill -0 "$MAINPID" 2>/dev/null || break; sleep 0.5; done
      if kill -0 "$MAINPID" 2>/dev/null; then step "   TERM 12 秒没退 → kill -9(只杀克隆主进程)"; kill -9 "$MAINPID" 2>/dev/null; sleep 1; fi
    else
      step "── 克隆主进程 $MAINPID 已不在(渲染进程崩后主进程可能自退,或已被看门狗结束)──"
    fi
    local j resid
    resid=$(clone_procs)
    for j in {1..20}; do [[ -z "$resid" ]] && break; sleep 0.5; resid=$(clone_procs); done
    if [[ -n "$resid" ]]; then
      step "   残留克隆进程(可执行文件在装机包里 + 带本克隆 --user-data-dir;都是本脚本起的)→ 逐个结束: $(print -r -- "$resid" | cut -c1-150 | tr '\n' ';')"
      print -r -- "$resid" | awk '{print $1}' | xargs kill 2>/dev/null
      sleep 1
    fi
    for j in {1..20}; do
      [[ -z "$(clone_procs)" && -z "$(lsof -nP -iTCP:17595 -sTCP:LISTEN 2>/dev/null)" && -z "$(lsof -nP -iTCP:9333 -sTCP:LISTEN 2>/dev/null)" ]] && break
      sleep 0.5
    done
    step "   收摊: 17595 $(lsof -nP -iTCP:17595 -sTCP:LISTEN | wc -l | tr -d ' ') 行;9333 $(lsof -nP -iTCP:9333 -sTCP:LISTEN | wc -l | tr -d ' ') 行;克隆进程 $(clone_procs | wc -l | tr -d ' ') 个;装机包里的漫影进程 $(app_procs | wc -l | tr -d ' ') 个"
    MAINPID=""
  fi
}

final_crash_check() {  # 按 diagnostics 定「本格崩没崩」:reason 含 crashed/oom 等才算;被 SIGTERM 的 killed/15 不算
  local rs; rs=$(gone_reasons)
  case "$rs" in
    *crashed*|*oom*|*abnormal-exit*|*integrity-failure*|*launch-failed*)
      CRASH_DETECTED=1
      if (( T_CRASH == 0 )); then
        T_CRASH=$(python3 -I -c "import json,sys,datetime
lines=open(sys.argv[1],encoding='utf-8',errors='replace').read().splitlines()[int(sys.argv[2]):]
t=[json.loads(l)['timestamp'] for l in lines if 'Renderer process gone' in l][0]
print(int(datetime.datetime.fromisoformat(t.replace('Z','+00:00')).timestamp()))" "$DIAG" "$DIAG_BEFORE")
        SC_LINES_AT_CRASH=$(wc -l < "$SCLOG" | tr -d ' ')
      fi
      ;;
  esac
  print -r -- "   收尾核对: 本格新增 gone 的 reason=$rs → crashed=$CRASH_DETECTED $( (( CRASH_DETECTED )) && print -r -- "崩点 $(date -r $T_CRASH '+%H:%M:%S')" )"
}

crash_artifacts() {
  local out="$CD/crash-artifacts.txt"
  {
    print -r -- "=== 崩溃物读数(只读) $(date '+%Y-%m-%d %H:%M:%S') ==="
    print -r -- "--- diagnostics: 本格新增的 Renderer process gone 行 ---"
    sed -n "$((DIAG_BEFORE+1)),\$p" "$DIAG" | grep -n 'Renderer process gone' | cut -c1-300
    print -r -- "--- 克隆里 dmp / Crashpad / Crash Reports(maxdepth 4)---"
    find "$C" -maxdepth 4 \( -name '*.dmp' -o -iname 'Crashpad' -o -iname 'Crash Reports' \)
    print -r -- "(以上为空 = 没有)"
    print -r -- "--- 应用 stderr 里的崩溃原文(V8 OOM / E2BIG 行)---"
    if [[ -s "$CD/app-stdout.log" ]]; then
      grep -n -E 'Near heap limit|Heap: used|V8 javascript OOM|Last few GCs|E2BIG|oom_stack_trace' "$CD/app-stdout.log" | cut -c1-300
      print -r -- "(app-stdout.log 共 $(wc -l < "$CD/app-stdout.log" | tr -d ' ') 行)"
    else
      print -r -- "(没有 app-stdout.log)"
    fi
    print -r -- "--- 采样器(每 2 秒)---"; cat "$CD/sampler.log"
  } > "$out" 2>&1
}

copy_evidence() {
  [[ -n "$SCLOG" ]] && cp -p "$SCLOG" "$CD/" 2>/dev/null
  if [[ -f "$DIAG" ]]; then
    sed -n "$((DIAG_BEFORE+1)),\$p" "$DIAG" > "$CD/diagnostics-new-lines.jsonl"
    cp -p "$DIAG" "$CD/diagnostics-after.jsonl"
  fi
}

post() {
  step "── 收尾读数(应用已退)──"
  ASAR_AFTER=$(shasum -a 256 "$ASAR" | cut -d' ' -f1)
  local same="(与本格开工相同)"; [[ "$ASAR_AFTER" == "$ASAR_BEFORE" ]] || same="!!与本格开工不同(停手条件 3)"
  step "   装机包指纹(收尾): $(stat -f '%Sm %z' -t '%Y-%m-%d %H:%M:%S' "$ASAR") $ASAR_AFTER $same"
  local IN; IN=$(python3 -I -c "import json,sys;print(json.load(open(sys.argv[1]))['inputDir'])" "$PRODMAN")
  if [[ -s "$CD/engine-input-before.txt" ]]; then
    stat -f '%m %N' "$IN"/my-shot-* "$IN"/my-asset-* | sort > "$CD/engine-input-after.txt"
    if diff -q "$CD/engine-input-before.txt" "$CD/engine-input-after.txt" >/dev/null; then
      step "   在用输入目录 mtime: $(wc -l < "$CD/engine-input-after.txt" | tr -d ' ') 行,与本格开工前 diff 为空"
    else
      step "   !! 在用输入目录 mtime 有变化(停手条件 1):"; diff "$CD/engine-input-before.txt" "$CD/engine-input-after.txt"
    fi
  else
    step "   (本格没取输入目录基线——没起过应用,不比对)"
  fi
  step "   17001 $(lsof -nP -iTCP:17001 -sTCP:LISTEN | wc -l | tr -d ' ') 行;17595 $(lsof -nP -iTCP:17595 -sTCP:LISTEN | wc -l | tr -d ' ') 行;9333 $(lsof -nP -iTCP:9333 -sTCP:LISTEN | wc -l | tr -d ' ') 行;装机包里的漫影进程 $(app_procs | wc -l | tr -d ' ') 个;克隆进程 $(clone_procs | wc -l | tr -d ' ') 个"
  (( DIAG_BEFORE > 0 )) && step "   diagnostics: $(diag_lines) 行(本格新增 $(( $(diag_lines) - DIAG_BEFORE )) 行),gone=$(gone_count)"
}
