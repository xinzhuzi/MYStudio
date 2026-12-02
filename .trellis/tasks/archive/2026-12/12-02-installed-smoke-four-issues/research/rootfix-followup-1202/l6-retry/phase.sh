#!/bin/zsh
# L6-retry ③:再起一次确认落在「视频工作台」页,并在工作台落点上做 W4 第 3–12、14 步
# (计划 W4;l6_phase_b.sh 的段落拷过来按新落点改——「进项目 + 悬浮球切换」那段改成「落点必须是 workbench,否则立刻收」)。
# 只驱动冒烟克隆里的后台应用;不改产品代码、不写生产库、不删东西、不杀不是自己起的进程。
# 每次 CDP 调用套 25 秒闹钟;起应用后 L6R_WATCHDOG_S(缺省 720) 秒看门狗必杀克隆主进程;采样器见别人的漫影实例/17001 监听就收。
# 令牌:页内取值只进 shell 变量,再经环境变量 L6R_TOKEN 传给 python 助手(不上命令行、不落盘、不打印)。
# 用法(后台跑,输出落日志): zsh phase.sh
set -u
setopt no_nomatch
source "${0:A:h}/l6r_common.sh"
CD=$R/phase-$(date '+%H%M%S'); mkdir -p "$CD" "$R/shards"
ABORT_FILE="$CD/abort-reason.txt"
WATCHDOG_S=${L6R_WATCHDOG_S:-720}
EXPECTED_ASAR=7267be467230668b70ae868fa93c7651f86a7fd140db0e669322d47ca257715a
EXPECTED_A1=ed1154f5ae2189b41fe67e16a3f73d8593cfee2b45877dc0e8917d4b747a19e7
PRODSTORE=/Users/zhengbingjin/Project/IP/MA/store/studio-workflow
GUARD=/Users/zhengbingjin/Project/Github/MYStudio/apps/build/scripts/store_snapshot_guard.py
SHOT=${L6R_SHOT:-sb-chapter-001-008}
CAND_DIR=/Users/zhengbingjin/Project/IP/MA/three-artifacts/rootfix-1201/video-gate/candidates
HOOK="$D/console_hook.mjs"
PIDX=""; EPX=""; P=""
BSHA=""; BSHARD=""; NORMAL_ID=""; BROKEN_ID=""
TOKEN_LEN=0
HARD_EDIT=no; HARD_REVERT=no; FOUR_SAME=na; CONSOLE="not-read"; REACHED="pre"
PENDING_EXPR="JSON.stringify({count:document.querySelector('[data-testid=\"video-pending-count\"]')?.innerText??null,rows:[...document.querySelectorAll('[data-video-pending-row]')].map(r=>({id:r.getAttribute('data-video-pending-row'),text:(r.innerText||'').replace(/\s+/g,' ')})),history:[...document.querySelectorAll('[data-video-reviewed-row]')].map(r=>(r.innerText||'').replace(/\s+/g,' '))})"
BOXES_EXPR="JSON.stringify({boxes:[...document.querySelectorAll('[data-shot-candidate-review-dialog] input[type=\"checkbox\"]')].map(c=>({label:c.getAttribute('aria-label'),checked:c.checked})),approveDisabled:document.querySelector('[data-testid=\"shot-candidate-approve\"]')?.disabled})"

read_shot()      { python3 -I -B "$D/l6_read_s08.py" "$P" "$SHOT" "$@"; }
shot_field()     { print -r -- "$1" | sed -n "s/^  $2 = //p" | head -1; }
shot_shard()     { print -r -- "$1" | sed -n 's/^shard: //p' | head -1; }
cand_line()      { python3 -I -B "$R/l6r_cands.py" "$P" "$SHOT" | head -1; }
guard() {  # 每步前:采样器报停手 / 渲染进程 gone → 立刻停(die 会走 EXIT 陷阱收尾:结束进程 + 取零写读数)
  if aborted; then die "采样器报停手原因=$(cat "$ABORT_FILE")——立即结束克隆进程让路"; fi
  (( $(gone_count) > GONE_BEFORE )) && die "渲染进程已 gone(reason=$(gone_reasons))——本格记崩,停手"
  return 0
}
wait_bool() {  # $1 = JS 布尔表达式;轮询到 true;CDP 调用失败/超时(渲染进程可能已崩)立即停
  local out=false i rc
  for i in {1..25}; do
    out=$(vg25 eval "$1" 2>/dev/null); rc=$?
    EVALS_POST=$((EVALS_POST+1))
    [[ $rc -ne 0 ]] && die "CDP 调用失败 rc=$rc(渲染进程可能已崩): $1"
    [[ "$out" == *true* ]] && break
    sleep 0.4
  done
  print -r -- "$out"
}
# 硬判据轮询:$1=期望 audioMix 值;$2=对照分片名(要换名);$3=落盘快照路径。回 0=成立
wait_hard() {  # 轮询最多 30 秒
  local want="$1" ref="$2" snap="$3" out="" mix="" shd="" i
  for i in {1..30}; do
    guard
    out=$(read_shot); mix=$(shot_field "$out" audioMix); shd=$(shot_shard "$out")
    if [[ "$mix" == "\"$want\"" && -n "$shd" && "$shd" != "$ref" ]]; then
      read_shot --copy "$snap" > "${snap:r}-read.txt"
      LAST_MIX=$mix; LAST_SHARD=$shd
      return 0
    fi
    step "   t=$i audioMix=$mix 分片=$shd(等 $want 且 ≠ $ref)"
    sleep 1
  done
  LAST_MIX=$mix; LAST_SHARD=$shd
  return 1
}
retry_hard() {  # wait_hard 超时后的最后一次机会:再等 10 秒读一次(存盘落盘慢时不至于误判成「编辑没发生」);$1=期望值 $2=对照分片 $3=快照
  local out mix shd
  step "   30 秒内没等到 → 再等 10 秒读最后一次"
  sleep 10
  out=$(read_shot); mix=$(shot_field "$out" audioMix); shd=$(shot_shard "$out")
  if [[ "$mix" == "\"$1\"" && -n "$shd" && "$shd" != "$2" ]]; then
    read_shot --copy "$3" > "${3:r}-read.txt"; LAST_MIX=$mix; LAST_SHARD=$shd; return 0
  fi
  LAST_MIX=$mix; LAST_SHARD=$shd
  return 1
}
zero_write() {  # 生产库零写读数(应用已退后;全只读)
  step "── 生产库零写读数(应用已退后)──"
  local a1 cnt cnt2 audit_rc
  a1=$(shasum -a 256 "$PRODSTORE/manifest.json" | cut -d' ' -f1)
  if [[ "$a1" == "$EXPECTED_A1" ]]; then step "   ① 生产清单 sha256 = A1 ✓  $a1"; else step "   ① !! 生产清单 sha256 ≠ A1: 现 $a1 / 开工 $EXPECTED_A1($(stat -f 'mtime=%Sm' -t '%Y-%m-%d %H:%M:%S' "$PRODSTORE/manifest.json"))"; fi
  python3 -I -c "import json,sys
d=json.load(open(sys.argv[1]))
open(sys.argv[2],'w').write('\n'.join(sorted(d['shards']))+'\n')" "$PRODSTORE/manifest.json" "$CD/manifest-names-after.txt"
  if diff -q "$R/manifest-names-before.txt" "$CD/manifest-names-after.txt" >/dev/null; then
    step "   ② 生产登记名集合: $(wc -l < "$CD/manifest-names-after.txt" | tr -d ' ') 条,与开工前 diff 为空 ✓"
  else
    step "   ② !! 生产登记名集合有差(前 12 行):"; diff "$R/manifest-names-before.txt" "$CD/manifest-names-after.txt" | head -12 | sed 's/^/      /'
  fi
  cnt=$(find "$PRODSTORE" -type f -newer "$R/t0" | wc -l | tr -d ' ')
  cnt2=$(find /Users/zhengbingjin/Project/IP/MA/store -type f -newer "$R/t0" | wc -l | tr -d ' ')
  if [[ "$cnt" == "0" ]]; then step "   ③ find IP/MA/store/studio-workflow -type f -newer t0 = $cnt 件 ✓(整份 IP/MA/store = $cnt2 件)"; else step "   ③ !! find IP/MA/store/studio-workflow -type f -newer t0 = $cnt 件(整份 store = $cnt2 件),清单:"; find "$PRODSTORE" -type f -newer "$R/t0" | head -30 | sed 's/^/      /'; fi
  python3 -I -B "$GUARD" audit > "$CD/audit-after.txt" 2>&1; audit_rc=$?
  step "   ④ store_snapshot_guard.py audit rc=$audit_rc: $(tail -1 "$CD/audit-after.txt")"
  step "   ⑤ 在用输入目录 mtime: 见上方「收尾读数」里的比对行(基线 $(wc -l < "$CD/engine-input-before.txt" 2>/dev/null | tr -d ' ') 行)"
  print -r -- "$a1" > "$CD/production-manifest-sha-after.txt"
}
finish() {
  if [[ -n "$SCLOG" ]]; then
    final_crash_check
    step "── 本格 sidecar 日志条数: $(sc_counts "$SCLOG")"
    crash_artifacts
  fi
  kill_app
  post
  zero_write
  copy_evidence
  unset L6R_TOKEN 2>/dev/null
  step "════ SUMMARY phase: crashed=$CRASH_DETECTED landing=$LANDING reached=$REACHED shot=$SHOT token_len=$TOKEN_LEN hard_edit=$HARD_EDIT hard_revert=$HARD_REVERT four_fields_identical=$FOUR_SAME console=[$CONSOLE] evals_pre_mount=$EVALS_PRE evals_post_mount=$EVALS_POST dom_cmds_post_mount=$DOM_POST ════"
}
trap 'sampler_stop; (( FINISHED )) || { print -r -- "[$(stamp)] (异常退出路径:补做收尾)"; finish; }' EXIT
trap 'print -r -- "[$(stamp)] 收到 TERM/HUP/INT → 退出并走 EXIT 陷阱补做收尾"; exit 129' TERM HUP INT

step "════ L6-retry ③ 工作台落点上做 W4 第 3–12、14 步 开始  $(date '+%Y-%m-%d %H:%M:%S')  驱动 pid $$  证据目录 $CD ════"
step "   克隆: $C ; 所测镜: $SHOT ; 装机包: $EXPECTED_ASAR"
pre
launch
prewarm
enter_dom

# ---- 落点确认(② 的「再起一次确认落在工作台页」):不是 workbench 就立刻收,不在分镜阶段页上做任何事 ----
[[ "$LANDING" == "workbench" ]] || die "再起后落点不是 workbench(是 $LANDING)——停手(切阶段连败/写回没落盘;不在分镜阶段页上做任何事)"
out=$(dom snap '.studio-sidebar' '[data-workflow-orb]'); DOM_POST=$((DOM_POST+1))
step "   确认快照: $out"
[[ "$out" == *'"stage":"workbench"'* && "$out" == *'"present":{".studio-sidebar":true'* ]] || die "没确认到 workbench+侧栏: $out"
REACHED="workbench-confirmed"

# ---- 第 6 步:令牌与身份 ----
step "6 取令牌(只取值进 shell 变量;不落盘、不打印)与身份"
guard
TOK=$(vg25 eval "(async()=>await window.imageGenRuntime.localImageToken())()") || die "取令牌失败 rc=$?"
EVALS_POST=$((EVALS_POST+1))
TOKEN_LEN=${#TOK}
step "   token len=$TOKEN_LEN sha256[0:12]=$(print -r -- "$TOK" | shasum -a 256 | cut -c1-12)"
[[ $TOKEN_LEN -ge 20 ]] || die "令牌长度异常"
export L6R_TOKEN="$TOK"; unset TOK
for i in {1..8}; do
  out=$(python3 -I -B "$R/l6r_bridge.py" get /comfy/bridge/storyboards "$CD/bridge-storyboards.json"); rc=$?
  IDENT=$(python3 -I -c "import json,sys
try:
    d=json.load(open(sys.argv[1]))
    print('%s|%s|%d' % (d.get('originProjectId'), d.get('currentEpisodeId'), len(d.get('shots') or [])))
except Exception as e:
    print('ERR|%s|0' % e)" "$CD/bridge-storyboards.json")
  [[ "$out" == "http=200 "* && "$IDENT" == *"|"*"|"[1-9]* ]] && break
  step "   t=$i GET /comfy/bridge/storyboards $out → $IDENT"; sleep 1.5
done
PIDX=${IDENT%%|*}; EPX=${IDENT#*|}; EPX=${EPX%%|*}
step "   GET /comfy/bridge/storyboards $out → originProjectId/currentEpisodeId/shots = ${IDENT//|/ }"
[[ "$EPX" == "chapter-001" && -n "$PIDX" ]] || die "身份不符: $IDENT"
[[ -e "$C/project-locations.json" ]] && die "project-locations.json 存在(隔离不成立)"
P=$C/projects/_p/$PIDX
[[ -d "$P" ]] && step "   隔离核对: $C/project-locations.json 不存在 ✓;克隆项目目录 $P" || die "克隆项目目录不存在: $P"
REACHED="identity"

# ---- 第 7 步:L1 基线(按镜 id 找) ----
step "7 L1 基线(按 id 找 $SHOT)"
guard
B=$(read_shot --copy "$R/shards/before.json") || die "读基线失败"
print -r -- "$B" | sed 's/^/   /' | cut -c1-400
BSHA=$(print -r -- "$B" | sed -n 's/^  file: .*sha256=\([0-9a-f]*\)$/\1/p' | head -1)
BSHARD=$(shot_shard "$B")
step "   baseline shard=$BSHARD sha256=$BSHA"
line=$(cand_line); step "   候选: $line"
if [[ "$B" == *'videoReview = "<absent key>"'* && "$line" == total=0\ * ]]; then
  step "   S08 基线满足(无 videoReview、无候选)→ 就用 $SHOT"
else
  step "   !! $SHOT 基线不满足(已有 videoReview 或已有候选)——列全章备选:"
  python3 -I -B "$R/l6r_pick_shot.py" "$P" chapter-001 | sed 's/^/   /'
  die "基线不满足;改选哪一镜要主会话定(候选片是 S08 的,换镜机检帧数判据会不同),停手"
fi
REACHED="baseline"

# ---- 第 8 步:投两支候选,等落账与机检 ----
step "8 投两支候选(载荷照 l6_phase_b.sh = 归档件 vg_writeback.py 原样执行)"
guard
for kind in normal broken; do
  out=$(python3 -I -B "$R/l6r_writeback.py" "$CAND_DIR/b-s08-${kind}-seed42.mp4" "$SHOT" chapter-001 "$PIDX" "$SHOT"); rc=$?
  print -r -- "   $kind → rc=$rc $out" | tee -a "$CD/writeback-${kind}.txt"
  [[ $rc -eq 0 && "$out" == 200*'accepted": true'* ]] || die "投 $kind 回写没被接受: $out"
done
n=0; pend=0; passed=0
for i in {1..40}; do
  guard
  line=$(cand_line)
  n=$(print -r -- "$line" | sed -n 's/^total=\([0-9]*\).*/\1/p'); pend=$(print -r -- "$line" | sed -n 's/^.*pending=\([0-9]*\).*/\1/p'); passed=$(print -r -- "$line" | sed -n 's/.* passed=\([0-9]*\) .*/\1/p')
  step "   t=$i $line" | cut -c1-200
  [[ -n "$n" && -n "$pend" && -n "$passed" && "$n" -ge 2 && "$pend" -ge 2 && "$passed" -ge 2 ]] && break
  sleep 1.5
done
python3 -I -B "$R/l6r_cands.py" "$P" "$SHOT" > "$CD/cands-after-landing.jsonl" 2>&1
cut -c1-700 "$CD/cands-after-landing.jsonl" | sed 's/^/   /'
[[ -n "$n" && "$n" -ge 2 && "$pend" -ge 2 && "$passed" -ge 2 ]] || die "候选没落账或机检没完成 total=$n pending=$pend passed=$passed"
NORMAL_ID=$(print -r -- "$line" | sed -n 's/.* normal=\([^ ]*\) .*/\1/p'); BROKEN_ID=$(print -r -- "$line" | sed -n 's/.* broken=\([^ ]*\) .*/\1/p')
step "   NORMAL_ID=$NORMAL_ID BROKEN_ID=$BROKEN_ID"
[[ "$NORMAL_ID" == h3-$SHOT-* && "$BROKEN_ID" == h3-$SHOT-* ]] || die "候选 id 不合预期"
REACHED="candidates-landed"

# ---- 第 9 步:通过提升(真鼠标:vg clickeval 定位 + Input.dispatchMouseEvent) ----
step "9 通过提升(真鼠标):正常支 $NORMAL_ID"
guard
out=$(vg25 eval "$PENDING_EXPR") || die "读待审区失败 rc=$?"; EVALS_POST=$((EVALS_POST+1))
step "   待审区: $(print -r -- "$out" | cut -c1-700)"
out=$(vg25 clickeval "document.querySelector('[data-testid=\"video-open-review-$NORMAL_ID\"]')") || die "点审片失败 rc=$?"; EVALS_POST=$((EVALS_POST+1))
step "   点审片 → $out"
[[ "$out" == *'"cx"'* ]] || die "审片没点着: $out"
out=$(wait_bool "!!document.querySelector('[data-shot-candidate-review-dialog]')")
step "   弹窗已开: $out"
[[ "$out" == *true* ]] || die "审片弹窗没开"
out=$(vg25 eval "(()=>{const m=document.querySelector('[data-machine-check]');return JSON.stringify({machine:{status:m?.getAttribute('data-machine-check-status')??null,frames:m?.getAttribute('data-machine-check-frames')??null,audio:m?.getAttribute('data-machine-check-audio')??null,decodable:m?.getAttribute('data-machine-check-decodable')??null}});})()") || die "读机检行失败 rc=$?"; EVALS_POST=$((EVALS_POST+1))
step "   机检行: $out"
for i in {1..8}; do
  label=$(vg25 eval "(()=>{const c=[...document.querySelectorAll('[data-shot-candidate-review-dialog] input[type=\"checkbox\"]')].find(x=>!x.checked);return c?c.getAttribute('aria-label'):null})()") || die "读未勾项失败 rc=$?"; EVALS_POST=$((EVALS_POST+1))
  [[ "$label" == "null" || -z "$label" ]] && break
  out=$(vg25 clickeval "document.querySelector('[data-shot-candidate-review-dialog] input[type=\"checkbox\"][aria-label=\"$label\"]')") || die "勾「$label」失败 rc=$?"; EVALS_POST=$((EVALS_POST+1))
  step "   勾「$label」→ $out"
  sleep 0.2
done
out=$(vg25 eval "$BOXES_EXPR") || die "读勾选态失败 rc=$?"; EVALS_POST=$((EVALS_POST+1))
step "   勾选态: $out"
[[ "$out" == *'"approveDisabled":false'* ]] || die "「通过提升」仍禁用: $out"
out=$(vg25 clickeval "document.querySelector('[data-testid=\"shot-candidate-approve\"]')") || die "点通过提升失败 rc=$?"; EVALS_POST=$((EVALS_POST+1))
step "   点通过提升 → $out"
out=$(wait_bool "!document.querySelector('[data-shot-candidate-review-dialog]')")
step "   弹窗已关: $out"
out=$(vg25 eval "$PENDING_EXPR") || die "读提升后待审区失败 rc=$?"; EVALS_POST=$((EVALS_POST+1))
step "   提升后待审区: $(print -r -- "$out" | cut -c1-700)"
A=""
for i in {1..14}; do
  guard
  A=$(read_shot --copy "$R/shards/after-promote.json")
  [[ "$A" == *'"status": "approved"'* ]] && break
  step "   t=$i 尚未 approved"; sleep 1.5
done
print -r -- "$A" | cut -c1-2600 | sed 's/^/   /'
[[ "$A" == *'"status": "approved"'* ]] || die "提升后 $SHOT 没有 approved 的 videoReview"
ASHA=$(print -r -- "$A" | sed -n 's/^  file: .*sha256=\([0-9a-f]*\)$/\1/p' | head -1); ASHARD=$(shot_shard "$A")
step "   after-promote shard=$ASHARD sha256=$ASHA (baseline $BSHARD / $BSHA)"
cand_line | sed 's/^/   候选: /'
REACHED="promoted"

# ---- 第 10 步:挂控制台钩子(投动作前、在视频工作台页) ----
step "10 挂控制台钩子"
guard
out=$(perl -e 'alarm shift; exec @ARGV' 25 node "$HOOK" install) || die "挂钩子失败 rc=$?"
step "   $out"
[[ "$out" == *'"installed":true'* ]] || die "钩子没挂上: $out"
REACHED="hooked"

# ---- 第 11 步:普通编辑(替代验证:桥动作 set-audio-mix) ----
step "11 普通编辑(替代验证:桥动作 set-audio-mix,走引擎侧栏→宿主 onSetAudioMix→updateStoryboard 通道,不是真点界面)"
guard
DIAG_MARK=$(diag_lines); SC_MARK=$(wc -l < "$SCLOG" | tr -d ' ')
PRE=$(read_shot); PRE_SHARD=$(shot_shard "$PRE"); PRE_MIX=$(shot_field "$PRE" audioMix)
step "   编辑前: audioMix=$PRE_MIX 分片=$PRE_SHARD"
out=$(python3 -I -B "$R/l6r_bridge.py" post-actions "$SHOT" tts-stack "$PIDX" "$EPX"); rc=$?
print -r -- "   POST /comfy/bridge/actions → rc=$rc $out" | tee -a "$CD/post-edit.txt"
[[ $rc -eq 0 && "$out" == *"kind=\"set-audio-mix\""* && "$out" == *"duplicate=false"* ]] || die "桥动作没入队: $out"
if wait_hard tts-stack "$PRE_SHARD" "$R/shards/after-edit.json" || retry_hard tts-stack "$PRE_SHARD" "$R/shards/after-edit.json"; then HARD_EDIT=yes; fi
step "   ★ 硬判据(编辑): audioMix $PRE_MIX → $LAST_MIX(要 \"tts-stack\");分片 $PRE_SHARD → $LAST_SHARD(要换名)→ HARD_EDIT=$HARD_EDIT"
[[ "$HARD_EDIT" == yes ]] || { print -r -- "$PRE" | cut -c1-1500 | sed 's/^/   编辑前读数: /'; print -r -- "$(read_shot)" | cut -c1-1500 | sed 's/^/   当前读数: /'; die "W4-11 硬判据不过(audioMix 没变或分片没换名)——编辑没发生,不许记通过"; }
EDIT_SHARD=$LAST_SHARD
diag_summary() {  # 投动作之后 diagnostics 新增行里的派发/滞留计数(解析 JSON,不靠字面串);打印机读行与相关行
  sed -n "$((DIAG_MARK+1)),\$p" "$DIAG" > "$CD/diagnostics-after-edit.jsonl"
  python3 -I - "$CD/diagnostics-after-edit.jsonl" <<'PY'
import json, sys
n = disp = disp_sam = defd = 0
for line in open(sys.argv[1], encoding="utf-8", errors="replace"):
    if not line.strip():
        continue
    n += 1
    try:
        d = json.loads(line)
    except ValueError:
        continue
    msg = d.get("message"); ctx = d.get("context") or {}
    if msg == "comfyAction.dispatch":
        disp += 1
        if ctx.get("kind") == "set-audio-mix":
            disp_sam += 1
    if msg == "comfyAction.deferred":
        defd += 1
    if "comfyAction" in str(msg):
        print("DIAGLINE " + json.dumps(d, ensure_ascii=False)[:420])
print("DIAG_SUMMARY new_lines=%d dispatch=%d dispatch_set_audio_mix=%d deferred=%d" % (n, disp, disp_sam, defd))
PY
}
for i in {1..8}; do
  DS=$(diag_summary); DIAG_SUMMARY=$(print -r -- "$DS" | sed -n 's/^DIAG_SUMMARY //p')
  [[ "$DIAG_SUMMARY" == *"dispatch_set_audio_mix=1 "* && "$DIAG_SUMMARY" == *"deferred=0"* ]] && break
  sleep 1
done
print -r -- "$DS" | grep '^DIAGLINE ' | cut -c1-420 | sed 's/^DIAGLINE /   /'
step "   diagnostics(投动作后新增行;最多等 8 秒): $DIAG_SUMMARY"
out=$(python3 -I -B "$R/l6r_bridge.py" get "/comfy/bridge/actions?cursor=0" "$CD/actions-after-edit.json"); rc=$?
items=$(python3 -I -c "import json,sys
try: print(len(json.load(open(sys.argv[1])).get('items') or []))
except Exception as e: print('ERR %s' % e)" "$CD/actions-after-edit.json")
step "   动作队列: $out rc=$rc items=$items(要 0)"
step "   sidecar 日志里投动作后的 bridge/actions 行(最多 10 行):"
tail -n +"$((SC_MARK+1))" "$SCLOG" | grep -a 'bridge/actions' | head -10 | cut -c1-170 | sed 's/^/   /'
REACHED="edited"

# ---- 第 11 步后半:改回 mixed(同样验「真变了」) ----
step "11b 改回 mixed(同样验「真变了」)"
guard
out=$(python3 -I -B "$R/l6r_bridge.py" post-actions "$SHOT" mixed "$PIDX" "$EPX"); rc=$?
print -r -- "   POST /comfy/bridge/actions → rc=$rc $out" | tee -a "$CD/post-revert.txt"
[[ $rc -eq 0 && "$out" == *"kind=\"set-audio-mix\""* ]] || die "改回动作没入队: $out"
if wait_hard mixed "$EDIT_SHARD" "$R/shards/after-revert.json" || retry_hard mixed "$EDIT_SHARD" "$R/shards/after-revert.json"; then HARD_REVERT=yes; fi
step "   ★ 硬判据(改回): audioMix → $LAST_MIX(要 \"mixed\");分片 $EDIT_SHARD → $LAST_SHARD(要 ≠ 编辑后的分片)→ HARD_REVERT=$HARD_REVERT $( [[ "$LAST_SHARD" == "$PRE_SHARD" ]] && print -r -- "(分片名回到编辑前的 $PRE_SHARD)" )"
REACHED="reverted"

# ---- 第 12 步:四字段逐字比对 + 控制台 ----
step "12 四字段比对(编辑前=提升后快照 / 编辑后 / 改回后)"
python3 -I -B "$R/l6r_compare.py" "$SHOT" "after-promote(编辑前)=$R/shards/after-promote.json" "after-edit(编辑后)=$R/shards/after-edit.json" "after-revert(改回后)=$R/shards/after-revert.json" > "$CD/compare.txt" 2>&1; crc=$?
sed 's/^/   /' "$CD/compare.txt" | cut -c1-900
[[ $crc -eq 0 ]] && FOUR_SAME=yes || FOUR_SAME=no
out=$(perl -e 'alarm shift; exec @ARGV' 25 node "$HOOK" read 2>&1); rc=$?
CONSOLE="$out"; print -r -- "$out" > "$CD/console-hook-read.txt"
step "   控制台钩子 rc=$rc: $(print -r -- "$out" | cut -c1-600)"
REACHED="compared"

# ---- 第 14 步:收尾(结束进程 → 17595 无监听 → 零写读数 → audit)在 finish() 里 ----
finish
FINISHED=1
exit 0
