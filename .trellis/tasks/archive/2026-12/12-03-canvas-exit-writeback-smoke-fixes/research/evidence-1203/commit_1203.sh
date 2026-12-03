#!/bin/bash
# 1203 画布返回钮/回写退避/冒烟 stderr——三笔路径限定提交(经 commit_gate.sh,husky 钩子照常跑)。
# 每笔:commit_gate → 核 HEAD 件集==清单;不符或钩子红即停(不 --no-verify)。
# 钩子被别的会话在途件拦住时最多再试 2 次(同一思路 3 次到顶),仍红就停手报告。
# 用法: bash commit_1203.sh
set -u
R=/Users/zhengbingjin/Project/Github/MYStudio
cd "$R" || exit 2
EV="$R/.tmp/canvas-exit-fixes-1203/commits-$(date +%H%M%S)"
mkdir -p "$EV"
GATE=apps/build/scripts/commit_gate.sh
P=apps/frontend/components/panels
L=apps/frontend/lib/comfyui/comfy

R1_FILES=(
  "$P/studio/workflow-stage/useCanvasStageExit.ts"
  "$P/studio/workflow-stage/useCanvasStageExit.test.tsx"
  "$P/comfyui/comfy-canvas/ComfyCanvasSwap.tsx"
  "$P/comfyui/comfy-canvas/ComfyCanvasSwap.test.tsx"
  "$P/comfyui/comfy-canvas/ComfyCanvasStudio.running-signal.test.tsx"
  "$P/studio/index.tsx"
)
R2_FILES=(
  "$L/comfy-bridge-writeback-consumer.ts"
  "$L/comfy-bridge-writeback-consumer.test.ts"
)
R3_FILES=(
  "apps/build/smoke/run-visible-workflow-smoke.mjs"
  "apps/build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs"
)

do_commit() {  # $1=标签 $2=提交信息 $3...=路径清单
  local tag="$1" msg="$2"; shift 2
  local paths=("$@") attempt rc=1
  for attempt in 1 2 3; do
    echo "[$(date '+%H:%M:%S')] ▶ $tag 第 $attempt 次" | tee -a "$EV/summary.txt"
    bash "$GATE" -m "$msg" -- "${paths[@]}" > "$EV/$tag.$attempt.log" 2>&1
    rc=$?
    echo "  commit_gate rc=$rc" | tee -a "$EV/summary.txt"
    [[ $rc -eq 0 ]] && break
    # 没提交成:commit_gate 不动既有暂存;等 20 秒再试(别的会话改到一半的文件常见于钩子的 tsc/eslint)
    tail -12 "$EV/$tag.$attempt.log" | tee -a "$EV/summary.txt"
    [[ $attempt -lt 3 ]] && sleep 20
  done
  if [[ $rc -ne 0 ]]; then
    echo "STOP: $tag 三次都没过钩子/对账,停手报告(不绕钩子)" | tee -a "$EV/summary.txt"
    exit 1
  fi
  local actual expected
  actual=$(git show --name-only --format= HEAD | LC_ALL=C sort)
  expected=$(printf '%s\n' "${paths[@]}" | LC_ALL=C sort)
  if [[ "$actual" != "$expected" ]]; then
    echo "RED: $tag 的 HEAD 件集与清单不符(并行窗口内可能有别的件被带入)" | tee -a "$EV/summary.txt"
    diff <(echo "$expected") <(echo "$actual") | tee -a "$EV/summary.txt"
    exit 1
  fi
  echo "  OK HEAD=$(git rev-parse --short HEAD) 件数=$(printf '%s\n' "$actual" | grep -c .)" | tee -a "$EV/summary.txt"
}

: > "$EV/summary.txt"
do_commit r1 "fix(studio): 画布占位页补「返回」钮——引擎未起/未装/远端未就绪时左上角可回上一个非画布阶段(去向按项目记在模块级,熬过 Layout 换分支导致的 StudioView 重挂),手册门禁没过回「风格与导演」;运行态不显示,大模型模块零变化,ComfyCanvasStudio.tsx 零改动;另起真身用例钉住 onCanvasRunningChange 信号口径(1203)" "${R1_FILES[@]}"
do_commit r2 "fix(comfy-bridge): 回写落账失败后按 5→10→20→40→60 秒退避并给提示去重——不再每拍整包取回并弹错;退避与计数按项目从零记,切项目不继承,因切项目而失败的不进退避(1203)" "${R2_FILES[@]}"
do_commit r3 "fix(smoke): 工作流冒烟把应用 stdout/stderr 落到 <用户数据目录>/logs/app-stdio.log——描述符交子进程、父进程关副本,渲染进程 OOM 原文不再随 stdio:ignore 全丢;成/败报告都记路径(1203)" "${R3_FILES[@]}"
echo "[$(date '+%H:%M:%S')] DONE $(git log --oneline -3 | tr '\n' '|')" | tee -a "$EV/summary.txt"
echo "EV_DIR=$EV"
