#!/usr/bin/env sh
set -eu

# 1003 死守卫(漫影App 启动解锁透传):本脚本自身不拦 App 启动——拦的职责在
# install-and-smoke.mjs / smoke-desktop.mjs 等 App 启动件(未解锁时它们会在任何
# close/launch/spawn App 动作之前拒跑退出)。解锁用法:用户亲口要打包时前台执行
#   MANYYING_ALLOW_APP_LAUNCH=1 bash apps/build/packaging/build-mac.sh
# 此处显式 export 确保变量必然透传给 build/install/smoke 全部子脚本与重试递归。
if [ -n "${MANYYING_ALLOW_APP_LAUNCH:-}" ]; then
  export MANYYING_ALLOW_APP_LAUNCH
fi

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
APPS_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)
# The standard macOS package command is build -> overwrite install -> installed smoke.
# Keep the complete chain enabled even when callers omit legacy --install flags.
INSTALL_AFTER_BUILD=1
BUILD_ARGS=
HAS_ARCH=0

for arg in "$@"; do
  case "$arg" in
    --install|--smoke-installed)
      INSTALL_AFTER_BUILD=1
      ;;
    --arm64|--x64|--universal)
      HAS_ARCH=1
      BUILD_ARGS="${BUILD_ARGS} ${arg}"
      ;;
    *)
      BUILD_ARGS="${BUILD_ARGS} ${arg}"
      ;;
  esac
done

cd "$APPS_DIR"

if [ "$HAS_ARCH" -eq 0 ]; then
  BUILD_ARGS="${BUILD_ARGS} --arm64"
fi

# 12-17:链默认自建一次性空临时根(用户显式 TMPDIR 非系统默认、或给了
# MYSTUDIO_SMOKE_USER_DATA_DIR 时沿用用户值);跑完只清自己建的那一个。
# 系统临时目录里别的会话/历史夹具再多,也不再把装机冒烟的隔离档案拖慢。
CHAIN_TMP_CREATED=0
CHAIN_TMPDIR=""
TMP_BASE=""
DEFAULT_TMPDIR=$(getconf DARWIN_USER_TEMP_DIR 2>/dev/null || true)
REAL_DEFAULT_TMPDIR=$(cd "$DEFAULT_TMPDIR" 2>/dev/null && pwd -P || true)
REAL_CURRENT_TMPDIR=$(cd "${TMPDIR:-/tmp}" 2>/dev/null && pwd -P || true)
if [ -n "${MYSTUDIO_SMOKE_USER_DATA_DIR:-}" ] \
  || { [ -n "${TMPDIR:-}" ] && [ -n "$REAL_DEFAULT_TMPDIR" ] && [ "$REAL_CURRENT_TMPDIR" != "$REAL_DEFAULT_TMPDIR" ]; }; then
  CHAIN_TMPDIR=$(cd "${TMPDIR:-/tmp}" && pwd -P)
  CHAIN_TMP_SOURCE="user-provided"
else
  # 12-17:自建根必须在系统 $TMPDIR 之外——1216/1217 实测,app 的隔离档案建在
  # 系统 TMPDIR 里时开项目慢(装机冒烟 neither dashboard / overview);用户手动的
  # ~/.zcode/mystudio-local/tmp 与 /private/tmp 都绿。默认 ~/.zcode,不可用时 /private/tmp。
  PRIVATE_TMP_BASE="${HOME:-/private/tmp}/.zcode/mystudio-local/tmp"
  if ! mkdir -p "$PRIVATE_TMP_BASE" 2>/dev/null; then PRIVATE_TMP_BASE="/private/tmp"; fi
  TMP_BASE=$(cd "$PRIVATE_TMP_BASE" && pwd -P)
  CHAIN_TMPDIR=$(mktemp -d "$TMP_BASE/mystudio-pack-XXXXXX")
  CHAIN_TMPDIR=$(cd "$CHAIN_TMPDIR" && pwd -P)
  CHAIN_TMP_CREATED=1
  CHAIN_TMP_SOURCE="self-created"
fi
export TMPDIR="${CHAIN_TMPDIR%/}/"
cleanup_chain_tmpdir() {
  if [ "$CHAIN_TMP_CREATED" = "1" ] && [ "${MYSTUDIO_KEEP_TMPDIR:-0}" != "1" ]; then
    case "$CHAIN_TMPDIR" in
      "$TMP_BASE"/mystudio-pack-*) rm -rf "$CHAIN_TMPDIR" ;;
    esac
  fi
}
trap cleanup_chain_tmpdir EXIT
echo "[build-mac] START TMPDIR=$TMPDIR TMPDIR_ENTRIES=$(ls -A "$TMPDIR" | wc -l | tr -d ' ') ($CHAIN_TMP_SOURCE)"

# Two packaging chains from this checkout running at once corrupt each other's
# shared outputs. Wait for any concurrent chain to finish before starting.
wait_for_chain_free() {
  waited=0
  while [ "$waited" -lt 32 ]; do
    # Match the executable and its script argument, so shell log queries
    # that merely mention a packaging command do not stall the chain.
    if pgrep -f '^([^[:blank:]]*/)?node[[:blank:]]+([^[:blank:]]*/)?build-desktop\.mjs[[:blank:]]+--mac([[:blank:]]|$)' >/dev/null 2>&1 \
      || pgrep -f '^([^[:blank:]]*/)?node[[:blank:]]+([^[:blank:]]*/)?packaging/install-and-smoke\.mjs([[:blank:]]|$)' >/dev/null 2>&1 \
      || pgrep -f "^([^[:blank:]]*/)?node[[:blank:]]+$APPS_DIR/.*electron-builder" >/dev/null 2>&1; then
      if [ "$waited" -eq 0 ]; then
        echo "Another packaging chain is running; waiting up to 8 minutes for it to finish..."
      fi
      sleep 15
      waited=$((waited + 1))
    else
      return 0
    fi
  done
  echo "Timed out waiting for the concurrent packaging chain; abort instead of stomping it." >&2
  return 1
}

wait_for_chain_free

# 链首在驾实例 fail-fast 预检:pgrep 模式与 build/smoke/smoke-process-lifecycle.mjs
# probeRunningInstances 默认 pattern("漫影工作室.app")同源。链尾 install-and-smoke.mjs
# 默认 guard 态本就会因实例在跑而中止——本预检把同一判定前移到 10 分钟构建之前,
# 免得整链白跑一轮(不动 1003 守卫体:保守 fail-closed,不自动退 App)。豁免两口与
# resolvePrekillMode(skip > force > guard)同构:MYSTUDIO_SMOKE_SKIP_PREKILL=1 或
# MYSTUDIO_SMOKE_PREKILL_FORCE=1 任一即跳过——FORCE 口必须豁免,否则
# install-and-smoke.mjs 的显式僵尸清理口会被链首堵死整链不可达。注意下方 install
# 段命令级前缀强制 MYSTUDIO_SMOKE_SKIP_PREKILL=0:用户设 SKIP=1 链首虽跳过、链尾
# 冒烟仍 guard 态中止并递归整链重试(白跑一轮死路),故失败文案只推「关 App 重跑」
# 与「FORCE 显式清理」两条,不指引 SKIP 口。重试递归(下方 sh 重新进入本脚本)会
# 自然复跑本预检——重试途中用户开 App=快速失败,期望行为。
if [ "${MYSTUDIO_SMOKE_SKIP_PREKILL:-0}" = "1" ] || [ "${MYSTUDIO_SMOKE_PREKILL_FORCE:-0}" = "1" ]; then
  echo "Skipping chain-head running-instance precheck (prekill SKIP/FORCE env set)."
# 1122 根修:旧 pgrep -f "漫影工作室.app" 误报面巨大——任何命令行/env 含该串的
# 进程都算在驾(别的会话 zsh 带 MYSTUDIO_COMFYUI_HOME 路径、装机链自带的
# pgrep 检查文本),App 明明已退仍链首假红。改按进程名精确匹配(-x 匹配可执行
# 名"漫影工作室",不含 .app 后缀)——只认真身。
elif pgrep -x 漫影工作室 >/dev/null 2>&1; then
  echo "[build-mac] 检测到 漫影工作室 实例正在运行,链首快速失败(构建前拦截,免整链白跑)。" >&2
  echo "[build-mac] 出路一:关闭漫影工作室 App 后重跑。" >&2
  echo "[build-mac] 出路二:确系残留冒烟僵尸,设 MYSTUDIO_SMOKE_PREKILL_FORCE=1 解锁变量,走显式清理后重跑。" >&2
  exit 1
fi

echo "Building mac app from $APPS_DIR"
# 1123 模板同步门(用户令:模板不许落后源件):打包前对账 7 对模板↔源
# (含 D17 的 multiseg 记账界面图),漂移当场红并指路重放。
if ! python3 -m pytest backend/comfyui/tests/test_workflow_template_sync.py -q; then
  echo "[build-mac] 模板同步门红:App 发车模板落后于工作流源件,禁带病打包。" >&2
  echo "[build-mac] 修复:按上方红项重放对应生成器(如 build/scripts/multiseg_inline_facerefine_build_1118.py、multiseg_ui_template_build.py)后提交,再重跑本链。" >&2
  exit 1
fi
echo "Command: node ./build/packaging/build-desktop.mjs --mac$BUILD_ARGS"

# shellcheck disable=SC2086
node ./build/packaging/build-desktop.mjs --mac $BUILD_ARGS

if [ "$INSTALL_AFTER_BUILD" -eq 1 ]; then
  # The install-and-smoke chain now verifies the installed app really opens,
  # self-heals a stomped install once, and fails closed otherwise. One
  # automatic full retry solves a broken build; the guard prevents loops.
  if MYSTUDIO_SMOKE_KEEP_OPEN=0 MYSTUDIO_SMOKE_SKIP_PREKILL=0 \
    node ./build/packaging/install-and-smoke.mjs; then
    :
  else
    if [ "${MYSTUDIO_BUILD_RETRY_GUARD:-0}" = "1" ]; then
      echo "Install-and-smoke failed again after the full retry; giving up." >&2
      exit 1
    fi
    echo "Install-and-smoke failed; solving it by re-running the full build + install chain once."
    MYSTUDIO_BUILD_RETRY_GUARD=1 sh "$SCRIPT_DIR/build-mac.sh" $BUILD_ARGS
    exit $?
  fi
fi
