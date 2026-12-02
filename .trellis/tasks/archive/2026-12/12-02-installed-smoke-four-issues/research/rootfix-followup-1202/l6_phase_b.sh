#!/bin/zsh
# W4 L6 会话 2 · 时间敏感段 B(W4 第 5–10 步:进项目→切工作台→令牌身份→基线→等候选→通过提升→读后值→挂钩子)
# 只驱动冒烟克隆应用(CDP 9333、真鼠标事件),只读克隆存盘;不碰生产库、不碰产品代码。
# 每次 CDP 调用套 25 秒闹钟:渲染进程若崩,CDP 求值会永久挂起(会话 1 实测),闹钟把它变成明确失败。
set -u
D=/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202
VG=/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/archive/2026-12/12-01-video-review-gate/research/live-fire-1201/vg_cdp.mjs
C=/var/folders/1k/2665d1ms78vgwtdwp5166gww0000gn/T/mystudio-project-workflow-run-msLYUG
PID=49dce4c1-64b1-42de-85c2-9f266698aec4
P=$C/projects/_p/$PID
export CDP_PORT=9333

step() { print -r -- "[$(date '+%H:%M:%S')] $*"; }
die()  { print -r -- "[$(date '+%H:%M:%S')] STOP: $*"; exit 1; }
vg()   { perl -e 'alarm shift; exec @ARGV' 25 node "$VG" "$@"; }
jget() { python3 -I -c 'import json,sys
v=json.loads(sys.argv[1])
for k in sys.argv[2].split("."):
    v=v[k]
print(v)' "$1" "$2"; }
STAGE_EXPR="document.querySelector('[data-workflow-active-stage]')?.getAttribute('data-workflow-active-stage')??null"
wait_stage() {
  local want timeout
  want=$(python3 -I -c 'import json,sys;print(json.dumps(None if sys.argv[1]=="null" else sys.argv[1]))' "$1")
  timeout=$2
  vg eval "(async()=>{const want=${want};const t0=Date.now();for(;;){const v=${STAGE_EXPR};if(want===null?v:v===want)return JSON.stringify({stage:v,ms:Date.now()-t0});if(Date.now()-t0>${timeout})return JSON.stringify({stage:v,ms:Date.now()-t0,timeout:true});await new Promise(r=>setTimeout(r,200));}})()"
}
wait_bool() { # $1 = JS 布尔表达式;轮询到 true;CDP 调用失败/超时(渲染进程可能已崩)立即停
  local out=false i rc
  for i in {1..25}; do
    out=$(vg eval "$1" 2>/dev/null); rc=$?
    [[ $rc -ne 0 ]] && die "CDP 调用失败 rc=$rc(渲染进程可能已崩): $1"
    [[ "$out" == *true* ]] && break
    sleep 0.4
  done
  print -r -- "$out"
}
BOXES_EXPR="JSON.stringify({boxes:[...document.querySelectorAll('[data-shot-candidate-review-dialog] input[type=\"checkbox\"]')].map(c=>({label:c.getAttribute('aria-label'),checked:c.checked})),approveDisabled:document.querySelector('[data-testid=\"shot-candidate-approve\"]')?.disabled})"
PENDING_EXPR="JSON.stringify({count:document.querySelector('[data-testid=\"video-pending-count\"]')?.innerText??null,rows:[...document.querySelectorAll('[data-video-pending-row]')].map(r=>({id:r.getAttribute('data-video-pending-row'),text:(r.innerText||'').replace(/\s+/g,' ')})),history:[...document.querySelectorAll('[data-video-reviewed-row]')].map(r=>(r.innerText||'').replace(/\s+/g,' '))})"

step "PHASE-B start (pid $$)"
curl -s --max-time 5 http://127.0.0.1:9333/json/list | grep -q '"type": "page"' || die "CDP 9333 没有 page target"
# ---- 第 5 步:进项目并切到视频工作台 ----
cur=$(vg eval "$STAGE_EXPR") || die "读阶段属性失败 rc=$?"
print -r -- "   进页前阶段属性: $cur"
if [[ "$cur" == "null" ]]; then
  hasCard=$(vg eval "!!document.querySelector('.dashboard-project-card')") || die "读项目卡失败 rc=$?"
  if [[ "$hasCard" == *true* ]]; then
    step "5-0 真鼠标点项目名「道劫」"
    out=$(vg clickeval "[...document.querySelectorAll('.dashboard-project-card h3')].find(e=>e.textContent.trim()==='道劫')") || die "点项目名失败 rc=$?"
    print -r -- "   $out"
    [[ "$out" == *'"cx"'* ]] || die "项目名没点着: $out"
    out=$(vg eval "(async()=>{const t0=Date.now();for(;;){const has=[...document.querySelectorAll('button.studio-nav-button')].some(b=>(b.innerText||'').includes('MY 工作流'));if(has)return JSON.stringify({found:true,ms:Date.now()-t0});if(Date.now()-t0>20000)return JSON.stringify({found:false,ms:Date.now()-t0});await new Promise(r=>setTimeout(r,250));}})()") || die "等「MY 工作流」出现失败 rc=$?"
    print -r -- "   等「MY 工作流」出现: $out"
    [[ "$out" == *'"found":true'* ]] || die "「MY 工作流」没出现: $out"
  fi
  step "5a 真鼠标点「显示侧栏」(抽屉侧栏默认收起、pointer-events:none;不先开抽屉点不到「MY 工作流」)"
  out=$(vg clickeval 'document.querySelector("button[aria-label=\"显示侧栏\"]")') || die "点显示侧栏失败 rc=$?"
  print -r -- "   $out"
  [[ "$out" == *'"cx"'* ]] || die "侧栏开关没点着: $out"
  sleep 0.5
  step "5b 真鼠标点「MY 工作流」"
  out=$(vg clickeval "[...document.querySelectorAll('button.studio-nav-button')].find(b=>(b.innerText||'').includes('MY 工作流'))") || die "点 MY 工作流失败 rc=$?"
  print -r -- "   $out"
  out=$(wait_stage null 20000) || die "等阶段属性失败 rc=$? (渲染进程可能已崩)"
  print -r -- "   落点: $out"
  STAGE=$(jget "$out" stage)
else
  STAGE=$cur
  print -r -- "   应用一起来就在工作流页内(落点 $STAGE),跳过 5a/5b"
fi
if [[ "$STAGE" != "workbench" ]]; then
  step "5c 落点是 $STAGE → 悬浮球切阶段"
  out=$(vg clickeval "document.querySelector('[data-workflow-orb]')") || die "点悬浮球失败 rc=$?"
  print -r -- "   $out"
  sleep 0.6
  out=$(vg eval "document.querySelector('[data-orb-section=\"stages\"]')?.getAttribute('data-state')??'missing'") || die "读 stages 区状态失败 rc=$?"
  print -r -- "   stages 区 data-state: $out"
  if [[ "$out" == *closed* ]]; then
    out=$(vg clickeval "document.querySelector('[data-orb-section=\"stages\"] button')") || die "展开 stages 区失败 rc=$?"
    print -r -- "   $out"
    sleep 0.4
  fi
  out=$(vg clickeval "document.querySelector('[data-orb-stage-item=\"workbench\"]')") || die "点视频工作台失败 rc=$?"
  print -r -- "   $out"
  out=$(wait_stage workbench 8000) || die "等 workbench 失败 rc=$?"
  print -r -- "   $out"
fi
out=$(vg eval "JSON.stringify({activeStage:$STAGE_EXPR,sidebar:!!document.querySelector('.studio-sidebar'),orb:!!document.querySelector('[data-workflow-orb]')})") || die "确认失败 rc=$?"
print -r -- "   确认: $out"
[[ "$out" == *'"activeStage":"workbench"'* && "$out" == *'"sidebar":true'* ]] || die "没确认到 workbench+侧栏: $out"

# ---- 第 6 步:令牌与身份 ----
step "6 取令牌(只记长度)与身份"
TOK=$(vg eval "(async()=>await window.imageGenRuntime.localImageToken())()") || die "取令牌失败 rc=$?"
print -r -- "   token len=${#TOK} sha256[0:12]=$(print -r -- "$TOK" | shasum -a 256 | cut -c1-12)"
[[ ${#TOK} -ge 20 ]] || die "令牌长度异常"
code=$(curl -s --max-time 10 -o "$D/l6-logs/session2-bridge-storyboards.json" -w '%{http_code}' -H "Authorization: Bearer $TOK" http://127.0.0.1:17595/comfy/bridge/storyboards)
IDENT=$(python3 -I -c "import json,sys;d=json.load(open(sys.argv[1]));print(d['originProjectId'],d['currentEpisodeId'],len(d['shots']))" "$D/l6-logs/session2-bridge-storyboards.json" 2>/dev/null)
print -r -- "   GET /comfy/bridge/storyboards http=$code → originProjectId/currentEpisodeId/shots = $IDENT"
[[ "$code" == "200" && "$IDENT" == "$PID chapter-001 "* ]] || die "身份不符: http=$code $IDENT"
if [[ -e "$C/project-locations.json" ]]; then die "project-locations.json 存在(隔离不成立)"; fi
print -r -- "   隔离核对: $C/project-locations.json 不存在 ✓"

# ---- 第 7 步:基线 ----
step "7 L1 基线(按 id 找 S08)"
B=$(python3 -I -B "$D/l6_read_s08.py" "$P" sb-chapter-001-008) || die "读基线失败"
print -r -- "$B" | sed 's/^/   /'
[[ "$B" == *'videoReview = "<absent key>"'* ]] || die "S08 基线已带 videoReview(停手条件 7)"
BSHA=$(print -r -- "$B" | sed -n 's/^  file: .*sha256=\([0-9a-f]*\)$/\1/p' | head -1)
print -r -- "   baseline shard sha256=$BSHA"
if [[ "$BSHA" != "60f6b9c7884854f2460666e2da232faf5f57145c06b8fedb318dd1221a9adda5" ]]; then
  cp -p "$D/l6-shards/before.json" "$D/l6-shards/before-session1.json"
  python3 -I -B "$D/l6_read_s08.py" "$P" sb-chapter-001-008 --copy "$D/l6-shards/before.json" | tail -1
  print -r -- "   分片与会话 1 基线不同 → before.json 已换成会话 2 基线,旧的留作 before-session1.json"
fi

# ---- 第 8 步:等两支候选落账(两条回写项 13:31:01 已投,仍在克隆 bridge-inbox 里未 ack;sidecar 重启不丢) ----
step "8 等候选落账(不重投:收件箱里 00000001/00000002 两条未 ack)"
n=0; pending=0; R=""
for i in {1..20}; do
  R=$(python3 -I -B "$D/l6_cands.py" "$P" sb-chapter-001-008)
  line=$(print -r -- "$R" | head -1)
  print -r -- "   t=$i $line"
  n=$(print -r -- "$line" | sed -n 's/^total=\([0-9]*\) .*/\1/p'); n=${n:-0}
  pending=$(print -r -- "$line" | sed -n 's/^.*pending=\([0-9]*\) .*/\1/p'); pending=${pending:-0}
  if [[ "$n" -ge 2 && "$pending" -ge 2 ]]; then break; fi
  sleep 2
done
print -r -- "$R" | cut -c1-1800 | sed 's/^/   /'
[[ "$n" -ge 2 && "$pending" -ge 2 ]] || die "候选没落账 total=$n pending=$pending"
NORMAL_ID=$(print -r -- "$R" | head -1 | sed -n 's/.* normal=\([^ ]*\).*/\1/p')
BROKEN_ID=$(print -r -- "$R" | head -1 | sed -n 's/.* broken=\([^ ]*\).*/\1/p')
print -r -- "   NORMAL_ID=$NORMAL_ID BROKEN_ID=$BROKEN_ID"
[[ "$NORMAL_ID" == h3-sb-chapter-001-008-* && "$BROKEN_ID" == h3-sb-chapter-001-008-* ]] || die "候选 id 不合预期"

# ---- 第 9 步:真鼠标通过提升正常支 ----
step "9 通过提升(真鼠标):正常支 $NORMAL_ID"
out=$(vg eval "$PENDING_EXPR") || die "读待审区失败 rc=$?"
print -r -- "   待审区: $out"
out=$(vg clickeval "document.querySelector('[data-testid=\"video-open-review-$NORMAL_ID\"]')") || die "点审片失败 rc=$?"
print -r -- "   $out"
out=$(wait_bool "!!document.querySelector('[data-shot-candidate-review-dialog]')")
print -r -- "   弹窗已开: $out"
[[ "$out" == *true* ]] || die "审片弹窗没开"
out=$(vg eval "(()=>{const m=document.querySelector('[data-machine-check]');return JSON.stringify({machine:{status:m?.getAttribute('data-machine-check-status')??null,frames:m?.getAttribute('data-machine-check-frames')??null,audio:m?.getAttribute('data-machine-check-audio')??null,decodable:m?.getAttribute('data-machine-check-decodable')??null}});})()") || die "读机检行失败 rc=$?"
print -r -- "   机检行: $out"
for label in 人数正确 手部正常 道具数量正确 无假字 台词对位; do
  out=$(vg clickeval "document.querySelector('[data-shot-candidate-review-dialog] input[type=\"checkbox\"][aria-label=\"$label\"]')") || die "勾「$label」失败 rc=$?"
  print -r -- "   勾 $label → $out"
  sleep 0.15
done
out=$(vg eval "$BOXES_EXPR") || die "读勾选态失败 rc=$?"
print -r -- "   勾选态: $out"
[[ "$out" == *'"approveDisabled":false'* ]] || die "「通过提升」仍禁用: $out"
out=$(vg clickeval "document.querySelector('[data-testid=\"shot-candidate-approve\"]')") || die "点通过提升失败 rc=$?"
print -r -- "   $out"
out=$(wait_bool "!document.querySelector('[data-shot-candidate-review-dialog]')")
print -r -- "   弹窗已关: $out"
out=$(vg eval "$PENDING_EXPR") || die "读提升后待审区失败 rc=$?"
print -r -- "   提升后待审区: $out"

# ---- 第 9 步读数:提升后 S08 ----
step "9-read 提升后 S08 读数(最多等 12 秒到 approved)"
A=""
for i in {1..8}; do
  A=$(python3 -I -B "$D/l6_read_s08.py" "$P" sb-chapter-001-008 --copy "$D/l6-shards/after-promote.json")
  if [[ "$A" == *'"status": "approved"'* ]]; then break; fi
  print -r -- "   t=$i 尚未 approved"; sleep 1.5
done
print -r -- "$A" | cut -c1-2400 | sed 's/^/   /'
python3 -I -B "$D/l6_cands.py" "$P" sb-chapter-001-008 | head -1 | sed 's/^/   /'
[[ "$A" == *'"status": "approved"'* ]] || die "提升后 S08 没有 approved 的 videoReview"
ASHA=$(print -r -- "$A" | sed -n 's/^  file: .*sha256=\([0-9a-f]*\)$/\1/p' | head -1)
print -r -- "   after-promote shard sha256=$ASHA (baseline $BSHA)"

# ---- 第 10 步:挂控制台钩子 ----
step "10 挂控制台钩子(投动作前、在视频工作台页)"
out=$(perl -e 'alarm shift; exec @ARGV' 25 node "$D/console_hook.mjs" install) || die "挂钩子失败 rc=$?"
print -r -- "   $out"
[[ "$out" == *'"installed":true'* ]] || die "钩子没挂上: $out"
print -r -- "[$(date '+%H:%M:%S')] PHASE-B DONE  (TOK 不落盘;后续步骤重新取)"
exit 0
