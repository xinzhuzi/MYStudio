#!/bin/bash
# 1203 画布返回钮/回写退避/冒烟 stderr——定向门(改动面相关测试、类型检查、lint、py 域、行数门)。
# 逐段串行,各段退出码写进 summary.txt;任一段非零照常跑完后面的段,最后汇总。
# 用法: bash gates.sh
set -u
R=/Users/zhengbingjin/Project/Github/MYStudio
A=$R/apps
OUT=$R/.tmp/canvas-exit-fixes-1203/gates-$(date +%H%M%S)
mkdir -p "$OUT"
SUM=$OUT/summary.txt
: > "$SUM"
FILES=(
  frontend/components/panels/studio/workflow-stage/useCanvasStageExit.ts
  frontend/components/panels/studio/workflow-stage/useCanvasStageExit.test.tsx
  frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasSwap.tsx
  frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasSwap.test.tsx
  frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.running-signal.test.tsx
  frontend/components/panels/studio/index.tsx
  frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts
  frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.test.ts
)

run() {  # $1=段名 $2=日志名 $3...=命令
  local name="$1" log="$2"; shift 2
  local t0=$(date +%s)
  echo "[$(date '+%H:%M:%S')] ▶ $name" | tee -a "$SUM"
  ( cd "$A" && "$@" ) > "$OUT/$log" 2>&1
  local rc=$?
  echo "  rc=$rc 用时 $(( $(date +%s) - t0 ))s 日志 $OUT/$log" | tee -a "$SUM"
}

run "test:related(改动面相关测试)" related.log npm run test:related -- "${FILES[@]}"
run "typecheck" tsc.log node_modules/.bin/tsc --noEmit -p frontend/config/tsconfig.json
run "eslint(非测试改动件,零告警)" eslint.log npx eslint --max-warnings 0 \
  frontend/components/panels/studio/workflow-stage/useCanvasStageExit.ts \
  frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasSwap.tsx \
  frontend/components/panels/studio/index.tsx \
  frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts
run "py:build_scripts 域" py-build-scripts.log npm run test:py -- --domain build_scripts
( cd "$R" && python3 apps/build/scripts/file_size_gate.py ) > "$OUT/file-size.log" 2>&1
echo "file-size rc=$?" | tee -a "$SUM"
echo "[$(date '+%H:%M:%S')] DONE" | tee -a "$SUM"
echo "OUT_DIR=$OUT"
