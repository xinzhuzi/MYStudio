#!/bin/bash
# 1203 第二轮评审处置后的复跑门:相关测试 → 宽域 → tsc → 定向 eslint → 钩子同款全仓 eslint/design-lint。
set -u
R=/Users/zhengbingjin/Project/Github/MYStudio
A=$R/apps
OUT=$R/.tmp/canvas-exit-fixes-1203/gates2-$(date +%H%M%S)
mkdir -p "$OUT"; SUM=$OUT/summary.txt; : > "$SUM"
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
run() { local name="$1" log="$2"; shift 2; local t0=$(date +%s)
  echo "[$(date '+%H:%M:%S')] ▶ $name" | tee -a "$SUM"
  ( cd "$A" && "$@" ) > "$OUT/$log" 2>&1; local rc=$?
  echo "  rc=$rc 用时 $(( $(date +%s) - t0 ))s" | tee -a "$SUM"; }
run "test:related" related.log npm run test:related -- "${FILES[@]}"
run "宽域 vitest" wide.log npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio frontend/components/panels/comfyui frontend/lib/comfyui frontend/components/Layout.test.tsx
run "typecheck" tsc.log node_modules/.bin/tsc --noEmit -p frontend/config/tsconfig.json
run "eslint 定向" eslint-scoped.log npx eslint --max-warnings 0 frontend/components/panels/studio/workflow-stage/useCanvasStageExit.ts frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasSwap.tsx frontend/components/panels/studio/index.tsx frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts
run "eslint 全仓(钩子同款)" eslint-all.log node_modules/.bin/eslint . --max-warnings 0
run "design-lint 全仓(钩子同款)" design-lint.log node build/scripts/design-lint.mjs
echo "[$(date '+%H:%M:%S')] DONE" | tee -a "$SUM"; echo "OUT_DIR=$OUT"
