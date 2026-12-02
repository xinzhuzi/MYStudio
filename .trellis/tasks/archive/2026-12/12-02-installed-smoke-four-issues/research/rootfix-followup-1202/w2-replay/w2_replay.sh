#!/bin/zsh
# W2 第 4a 重放驱动(1202 rootfix-followup;计划 W2 第 4a:两条确定性重放,不改产品代码)。
# 只驱动冒烟克隆里的后台应用(MYSTUDIO_SMOKE_BACKGROUND=1 + --user-data-dir=<克隆>),只停在首页
# (不进项目、不挂工作流面板);不写生产库、不删东西、不杀别人的实例。
# 令牌:页内 window.imageGenRuntime.localImageToken() 取值,只在内存与 curl 参数里,不落盘、不打印(只记长度)。
# 每次 CDP 调用外层闹钟 25 秒;起应用后 240 秒看门狗必杀克隆主进程;中途 17001 有人听也立刻杀。
# 用法: zsh /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w2-replay/w2_replay.sh
set -u
setopt no_nomatch
D=/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202
OUT=$D/w2-replay
VG=/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/archive/2026-12/12-01-video-review-gate/research/live-fire-1201/vg_cdp.mjs
DOMTOOL=$D/w3-cells.mjs
# 克隆路径从 run-0/clone-path.txt 读并放进环境:本脚本命令行里不出现路径字面量(ps 按路径查时才查不到自己)
C=$(sed -n 's/^克隆绝对路径: //p' $D/run-0/clone-path.txt)
export C
BIN="/Applications/漫影工作室.app/Contents/MacOS/漫影工作室"
HELPER="/Applications/漫影工作室.app/Contents/Frameworks/漫影工作室 Helper.app/Contents/MacOS/漫影工作室 Helper"
ASAR=/Applications/漫影工作室.app/Contents/Resources/app.asar
SCDIR="$C/logs/sidecars"
PRODMAN="/Users/zhengbingjin/Library/Application Support/漫影工作室/comfyui/manifest.json"
# 期望指纹 = 本段开工亲读的那个;重跑前必须用现读值覆盖: W2_ASAR_EXPECT=<现读 sha256> zsh w2_replay.sh
# (不覆盖就仍按 19:38 亲读的 3eb1eab8… 核,核不上就停——19:41 那一跑就是这样停的,见 ../w2-replay.md)
ASAR_EXPECT=${W2_ASAR_EXPECT:-3eb1eab85bbc5fa3fd44cfb874940e3ae83c3b3773cc4bf725b4d3615c2a6ac6}
export CDP_PORT=9333
WATCHDOG_S=240
MAINPID=""; SAMPLER_PID=""
FINISHED=0
T_LAUNCH=0
ASAR_BEFORE=""; ASAR_AFTER_LAUNCH=""; ASAR_AFTER=""
DIAG=""; DIAG_BEFORE=0
SCLOG=""
TOK=""; TOKLEN=0
HTTP1=""; HTTP2=""; RC1=-1; RC2=-1

stamp() { date '+%H:%M:%S'; }
step()  { print -r -- "[$(stamp)] $*"; }
die()   { print -r -- "[$(stamp)] STOP: $*"; exit 1; }
vg25()  { perl -e 'alarm shift; exec @ARGV' 25 node "$VG" "$@"; }          # 求值用:每次调用 25 秒闹钟
dom()   { perl -e 'alarm shift; exec @ARGV' 25 node "$DOMTOOL" "$@"; }     # 零求值 DOM 域工具:外层闹钟 25 秒
app_procs() {  # 漫影主进程 + Helper(按可执行路径认;ps/awk 自己的命令行不算)
  ps -axo pid=,ppid=,command= | awk -v b="$BIN" -v h="$HELPER" '$3!="awk" && $3!="ps" && ($3==b || index($0, h " --type=") > 0)'
}
clone_procs() {  # 命令行里带克隆路径的进程(只报告,不据此杀);路径取自环境,awk 自己的命令行不含路径
  ps -axo pid=,ppid=,command= | awk 'index($0, ENVIRON["C"]) > 0 { print }' | awk -v me="$$" '$1 != me' | cut -c1-200
}
descendants() {  # $1 的全部子孙 pid(起杀前登记;收摊只处理这份名单)
  local p=$1 c
  for c in $(pgrep -P "$p" 2>/dev/null); do print -r -- "$c"; descendants "$c"; done
}
listen_rows() { lsof -nP -iTCP:$1 -sTCP:LISTEN 2>/dev/null | awk 'NR>1 {print $1, $2}'; }
diag_lines() { print -r -- "$(wc -l < "$DIAG" 2>/dev/null | tr -d ' ')"; }
gone_count() { local n; n=$(grep -c 'Renderer process gone' "$DIAG" 2>/dev/null); print -r -- "${n:-0}"; }
asar_read() { print -r -- "$(stat -f '%Sm %z' -t '%Y-%m-%d %H:%M:%S' "$ASAR") $(shasum -a 256 "$ASAR" | cut -d' ' -f1)"; }

pre() {
  step "── 硬前置(起应用前)──"
  [[ -d "$C" && -f "$C/.mystudio-smoke-keep-clone" ]] || die "克隆目录或保留标记不在: $C"
  ASAR_BEFORE=$(asar_read)
  step "   装机包指纹(前): $ASAR_BEFORE"
  [[ "$ASAR_BEFORE" == *"$ASAR_EXPECT"* ]] || die "包指纹与本段开工亲读($ASAR_EXPECT)不同(停手条件 3)"
  if lsof -nP -iTCP:17001 -sTCP:LISTEN >/dev/null 2>&1; then die "17001 有人监听(停手条件 1)——不起克隆应用"; fi
  local a; a=$(app_procs)
  [[ -n "$a" ]] && die "已有漫影实例在跑(不杀别人的实例,等它退): $(print -r -- "$a" | head -3 | cut -c1-160)"
  local raw eng
  raw=$(pgrep -fl '[C]omfyUI|[c]omfyui' | cut -c1-300)
  eng=$(print -r -- "$raw" | grep -i -E 'main\.py|--port[ =]+17001|base-directory|input-directory')
  [[ -n "$eng" ]] && die "疑似 ComfyUI 引擎进程(不起克隆应用): $eng"
  step "   pgrep ComfyUI|comfyui 原样命中 $(print -r -- "$raw" | grep -c .) 行,均非引擎"
  local p
  for p in 17595 9333; do
    lsof -nP -iTCP:$p -sTCP:LISTEN >/dev/null 2>&1 && die "$p 被占"
  done
  [[ -e "/Users/zhengbingjin/Library/Application Support/漫影工作室/comfyui/remote-engine.json" ]] && die "生产 remote-engine.json 存在"
  [[ -e "$C/comfyui/remote-engine.json" ]] && die "克隆 remote-engine.json 存在(上传会打到远端引擎)"
  [[ -s "$OUT/engine-input-before.txt" ]] || die "输入目录 mtime 基线不在"
  DIAG=$(ls -t "$C"/logs/diagnostics/diagnostics-*.jsonl 2>/dev/null | head -1)
  [[ -n "$DIAG" ]] || die "克隆里没有 diagnostics 日志"
  DIAG_BEFORE=$(diag_lines)
  step "   17001/17595/9333 无监听;无漫影/ComfyUI 进程;remote-engine.json(生产/克隆)不存在;输入目录基线 $(wc -l < "$OUT/engine-input-before.txt" | tr -d ' ') 行"
  step "   diagnostics: $(basename "$DIAG") $DIAG_BEFORE 行,gone=$(gone_count);sidecar 日志 $(ls "$SCDIR" | wc -l | tr -d ' ') 份"
  step "   克隆收件箱(未 ack 的回写项): $(ls "$C/comfyui/bridge-inbox" 2>/dev/null | grep -v '^\.sequence\.json$' | tr '\n' ' ')(空=无)"
}

sampler_start() {
  ( while true; do
      print -r -- "[$(date '+%H:%M:%S')] main=$MAINPID alive=$(kill -0 "$MAINPID" 2>/dev/null && print y || print n) gone=$(gone_count) l17595=[$(listen_rows 17595 | tr '\n' ';')] l17001=[$(listen_rows 17001 | tr '\n' ';')]"
      if (( $(date +%s) - T_LAUNCH > WATCHDOG_S )); then
        print -r -- "[$(date '+%H:%M:%S')] WATCHDOG: 起应用已超 ${WATCHDOG_S}s → kill 克隆主进程 $MAINPID"
        kill "$MAINPID" 2>/dev/null
      fi
      # 跑的中途 17001 有人听 = 克隆的上传会打到生产引擎 → 立刻收掉克隆应用(停手条件 1)
      if lsof -nP -iTCP:17001 -sTCP:LISTEN >/dev/null 2>&1; then
        print -r -- "[$(date '+%H:%M:%S')] !! 17001 中途有人监听 → 立刻 kill 克隆主进程 $MAINPID"
        kill "$MAINPID" 2>/dev/null
      fi
      sleep 2
    done ) >> "$OUT/sampler.log" 2>&1 &
  SAMPLER_PID=$!
}
sampler_stop() {
  [[ -n "$SAMPLER_PID" ]] && { kill "$SAMPLER_PID" 2>/dev/null; SAMPLER_PID=""; }
}

launch() {
  step "── 起应用(后台模式,窗口不显示;只停首页)──"
  T_LAUNCH=$(date +%s)
  MYSTUDIO_SMOKE_BACKGROUND=1 nohup "$BIN" --remote-debugging-port=9333 --user-data-dir="$C" > "$OUT/app-stdout.log" 2>&1 < /dev/null &
  MAINPID=$!
  disown
  step "   $(date '+%Y-%m-%d %H:%M:%S') 起;克隆主进程 PID $MAINPID"
  local i
  for i in {1..40}; do
    curl -s --max-time 2 http://127.0.0.1:9333/json/list > "$OUT/cdp-list.json" 2>/dev/null
    grep -q '"type": "page"' "$OUT/cdp-list.json" 2>/dev/null && break
    kill -0 "$MAINPID" 2>/dev/null || die "主进程 $MAINPID 起后即退"
    sleep 0.5
  done
  grep -q '"type": "page"' "$OUT/cdp-list.json" 2>/dev/null || die "20 秒内 9333 没出现 page target"
  step "   page target 出现(起后约 $(( $(date +%s) - T_LAUNCH )) 秒): $(python3 -I -c 'import json,sys;print([(t["type"],t["title"]) for t in json.load(open(sys.argv[1]))])' "$OUT/cdp-list.json")"
  ASAR_AFTER_LAUNCH=$(asar_read)
  [[ "$ASAR_AFTER_LAUNCH" == "$ASAR_BEFORE" ]] || die "起后包指纹变了(停手条件 3): $ASAR_AFTER_LAUNCH"
  step "   装机包指纹(起后): $ASAR_AFTER_LAUNCH(与前相同)"
  sampler_start
}

prewarm() {
  step "── 预热(页内求值:setup + 轮询 status 到 running;每次调用 25 秒闹钟、页内最多等 20 秒,最多 4 次)──"
  local out rc try
  for try in 1 2 3 4; do
    out=$(vg25 eval "(async()=>{const t0=Date.now();let last=null;while(Date.now()-t0<20000){try{await window.imageGenRuntime?.setup?.();const s=await window.imageGenRuntime?.status?.();last={running:!!(s&&s.running),setupStage:(s&&s.setupStage)??null,ms:Date.now()-t0};if(s&&s.running)return JSON.stringify(last)}catch(e){last={err:String((e&&e.message)||e),ms:Date.now()-t0}}await new Promise(r=>setTimeout(r,1000))}return JSON.stringify({timeout:true,last})})()"); rc=$?
    [[ $rc -eq 0 && "$out" == *'"running":true'* ]] && break
    step "   预热第 $try 次未成 rc=$rc out=$(print -r -- "$out" | head -c 300)"
  done
  [[ $rc -eq 0 && "$out" == *'"running":true'* ]] || die "预热失败(已试 $try 次;同一方法不再试)"
  step "   prewarm(第 $try 次成) → $out"
  SCLOG=$(ls -t "$SCDIR"/image-gen-*.log | head -1)
  step "   sidecar 日志 $(basename "$SCLOG")($(wc -l < "$SCLOG" | tr -d ' ') 行);17595 监听: [$(listen_rows 17595 | tr '\n' ';')];17001 监听行数: $(lsof -nP -iTCP:17001 -sTCP:LISTEN 2>/dev/null | wc -l | tr -d ' ')"
}

home_check() {  # 确认停在首页:零求值 DOM 域快照(阶段属性为 null + 项目卡在)
  step "── 确认停在首页(DOM 域读数,零求值;不进项目、不挂工作流面板)──"
  local out
  out=$(dom snap '.studio-sidebar' '[data-workflow-orb]' '.dashboard-project-card'); local rc=$?
  step "   首页落点 rc=$rc: $out"
  [[ $rc -eq 0 && "$out" == *'"stage":null'* && "$out" == *'".dashboard-project-card":true'* ]] || die "不在首页(阶段属性不是 null 或项目卡不在): $out"
}

token() {
  step "── 取令牌(页内 localImageToken();只记长度)──"
  TOK=$(vg25 eval "(async()=>await window.imageGenRuntime.localImageToken())()"); local rc=$?
  [[ $rc -eq 0 ]] || { TOK=""; die "取令牌失败 rc=$rc"; }
  TOKLEN=${#TOK}
  step "   令牌已取: len=$TOKLEN"
  [[ $TOKLEN -ge 20 && $TOKLEN -le 200 ]] || { TOK=""; die "令牌长度异常 len=$TOKLEN"; }
}

replay() {
  step "── W2 第 4a 重放(两条 curl;照计划原文,令牌经 -H 传入、不落盘不打印)──"
  local b64 body1 body2 t1 t2 f
  b64=$(python3 -I -c '
import zlib, struct, sys, base64, hashlib
w = h = 64
def chunk(t, d):
    return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
row = b"\x00" + b"\xff\x00\x00" * w
png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(row * h, 9)) + chunk(b"IEND", b""))
sys.stderr.write("png bytes=%d md5=%s\n" % (len(png), hashlib.md5(png).hexdigest()))
sys.stdout.write(base64.b64encode(png).decode("ascii"))
')
  step "   探针图: 64x64 纯色 PNG(base64 $(print -r -- "$b64" | wc -c | tr -d ' ') 字符): $b64"
  body1=$(python3 -I -c 'import json,sys; print(json.dumps({"name": sys.argv[1], "imageB64": sys.argv[2]}, separators=(",", ":")))' "w2-replay-probe.png" "$b64")
  body2=$(python3 -I -c 'import json,sys; print(json.dumps({"imageB64": sys.argv[1]}, separators=(",", ":")))' "$b64")
  print -r -- "$body1" > "$OUT/request-1.json"
  print -r -- "$body2" > "$OUT/request-2.json"
  step "   请求体(不含令牌)已存 request-1.json($(wc -c < "$OUT/request-1.json" | tr -d ' ') 字节)/ request-2.json($(wc -c < "$OUT/request-2.json" | tr -d ' ') 字节)"

  # #1 带 name(计划 W2 第 4a 第一条,原文照抄,只把 <token>/<base64> 换成变量)
  t1=$(date '+%H:%M:%S')
  HTTP1=$(perl -e 'alarm shift; exec @ARGV' 40 curl -s -o "$D/w2-replay-1.json" -w '%{http_code}\n' \
    -X POST -H "Authorization: Bearer $TOK" -H "Content-Type: application/json" \
    http://127.0.0.1:17595/comfy/bridge/reference \
    -d "$body1"); RC1=$?
  # #2 对照:不带 name(计划 W2 第 4a 第二条)
  t2=$(date '+%H:%M:%S')
  HTTP2=$(perl -e 'alarm shift; exec @ARGV' 40 curl -s -o "$D/w2-replay-2.json" -w '%{http_code}\n' \
    -X POST -H "Authorization: Bearer $TOK" -H "Content-Type: application/json" \
    http://127.0.0.1:17595/comfy/bridge/reference \
    -d "$body2"); RC2=$?
  # 应答体里若带令牌就不打印(先查后清;令牌此后不再留在任何变量里)
  local leak=0
  for f in "$D/w2-replay-1.json" "$D/w2-replay-2.json"; do
    grep -q -F -- "$TOK" "$f" 2>/dev/null && leak=1
    [[ -s "$f" ]] || print -r -- "(empty)" > "$f"
  done
  TOK=""
  if (( leak )); then
    step "   !! 应答体里出现了令牌——不打印应答体,只报状态码: #1 http=$HTTP1 rc=$RC1;#2 http=$HTTP2 rc=$RC2"
  else
    step "   #1(带 name=w2-replay-probe.png) 发出时刻 $t1 http=$HTTP1 curl_rc=$RC1 应答 $(wc -c < "$D/w2-replay-1.json" | tr -d ' ') 字节: $(head -c 700 "$D/w2-replay-1.json")"
    step "   #2(对照,不带 name)       发出时刻 $t2 http=$HTTP2 curl_rc=$RC2 应答 $(wc -c < "$D/w2-replay-2.json" | tr -d ' ') 字节: $(head -c 700 "$D/w2-replay-2.json")"
  fi
}

kill_app() {
  sampler_stop
  if [[ -n "$MAINPID" ]]; then
    if kill -0 "$MAINPID" 2>/dev/null; then
      step "── 结束克隆应用主进程 $MAINPID(TERM)──"
      local -a des resid; local d i
      des=($(descendants "$MAINPID"))
      step "   起杀前登记的主进程子孙 pid: ${des[*]:-(无)}"
      kill "$MAINPID" 2>/dev/null
      for i in {1..24}; do kill -0 "$MAINPID" 2>/dev/null || break; sleep 0.5; done
      if kill -0 "$MAINPID" 2>/dev/null; then step "   TERM 12 秒没退 → kill -9(只杀克隆主进程)"; kill -9 "$MAINPID" 2>/dev/null; sleep 1; fi
      resid=()
      for d in "${des[@]}"; do kill -0 "$d" 2>/dev/null && resid+=("$d"); done
      for i in {1..12}; do (( ${#resid} == 0 )) && break; sleep 0.5; resid=(); for d in "${des[@]}"; do kill -0 "$d" 2>/dev/null && resid+=("$d"); done; done
      if (( ${#resid} )); then
        step "   登记过的子孙还有残留(克隆自己的进程)→ TERM: ${resid[*]}"
        for d in "${resid[@]}"; do kill "$d" 2>/dev/null; done
        sleep 2
        resid=(); for d in "${des[@]}"; do kill -0 "$d" 2>/dev/null && resid+=("$d"); done
        if (( ${#resid} )); then step "   残留仍在 → KILL: ${resid[*]}"; for d in "${resid[@]}"; do kill -9 "$d" 2>/dev/null; done; sleep 1; fi
      fi
      step "   主进程 $MAINPID 已退($(kill -0 "$MAINPID" 2>/dev/null && print '还在!' || print '不在'))"
    else
      step "── 克隆主进程 $MAINPID 已经不在(起后即退或被看门狗收掉)──"
    fi
    step "   收摊: 17595 监听 [$(listen_rows 17595 | tr '\n' ';')];9333 监听 [$(listen_rows 9333 | tr '\n' ';')];17001 监听 [$(listen_rows 17001 | tr '\n' ';')];漫影进程 $(app_procs | wc -l | tr -d ' ') 个;命令行带克隆路径的进程 $(clone_procs | wc -l | tr -d ' ') 个"
    clone_procs | sed 's/^/      带克隆路径的进程(只报告): /'
    MAINPID=""
  fi
}

post() {
  step "── 收尾读数(应用已退)──"
  ASAR_AFTER=$(asar_read)
  local same="(与本段开工相同)"; [[ "$ASAR_AFTER" == "$ASAR_BEFORE" ]] || same="!!与本段开工不同(停手条件 3)"
  step "   装机包指纹(收尾): $ASAR_AFTER $same"
  local IN; IN=$(python3 -I -c "import json,sys;print(json.load(open(sys.argv[1]))['inputDir'])" "$PRODMAN")
  stat -f '%m %N' "$IN"/my-shot-* "$IN"/my-asset-* | sort > "$OUT/engine-input-after.txt"
  if diff -q "$OUT/engine-input-before.txt" "$OUT/engine-input-after.txt" >/dev/null; then
    step "   在用输入目录 $IN:mtime $(wc -l < "$OUT/engine-input-after.txt" | tr -d ' ') 行,与本段开工前 diff 为空"
  else
    step "   !! 在用输入目录 mtime 有变化(停手条件 1):"; diff "$OUT/engine-input-before.txt" "$OUT/engine-input-after.txt" | sed 's/^/      /'
  fi
  step "   假名件是否落进在用输入目录: $(ls -la "$IN/w2-replay-probe.png" 2>&1 | cut -c1-200)"
  step "   端口: 17001 [$(listen_rows 17001 | tr '\n' ';')] 17595 [$(listen_rows 17595 | tr '\n' ';')] 9333 [$(listen_rows 9333 | tr '\n' ';')];漫影进程 $(app_procs | wc -l | tr -d ' ') 个;命令行带克隆路径的进程 $(clone_procs | wc -l | tr -d ' ') 个"
  if [[ -n "$DIAG" && -f "$DIAG" ]]; then
    step "   diagnostics: $(diag_lines) 行(本段新增 $(( $(diag_lines) - DIAG_BEFORE )) 行),gone=$(gone_count)"
  else
    step "   diagnostics: (没取到文件路径——没走到 pre 里取路径那一步)"
  fi
  if [[ -n "$SCLOG" && -f "$SCLOG" ]]; then
    step "   本段 sidecar 日志 $(basename "$SCLOG"): $(wc -l < "$SCLOG" | tr -d ' ') 行;bridge/reference 访问行:"
    grep -a -n 'bridge/reference' "$SCLOG" | cut -c1-220 | sed 's/^/      /'
    cp -p "$SCLOG" "$OUT/" && step "   已把本段 sidecar 日志拷到 $OUT/$(basename "$SCLOG")($(wc -l < "$OUT/$(basename "$SCLOG")" | tr -d ' ') 行)"
    sed -n "$((DIAG_BEFORE+1)),\$p" "$DIAG" > "$OUT/diagnostics-new-lines.jsonl" 2>/dev/null
  fi
}

trap 'sampler_stop; (( FINISHED )) || { step "(异常退出路径:补做收尾)"; kill_app; post; }' EXIT
step "════ W2 4a 重放开始  $(date '+%Y-%m-%d %H:%M:%S')  驱动 pid $$ ════"
pre
launch
prewarm
home_check
token
replay
kill_app
post
FINISHED=1
step "════ W2 4a 重放结束  $(date '+%Y-%m-%d %H:%M:%S')  http1=$HTTP1 http2=$HTTP2 ════"
exit 0
