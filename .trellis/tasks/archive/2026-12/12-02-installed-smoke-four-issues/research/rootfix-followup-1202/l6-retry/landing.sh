#!/bin/zsh
# L6-retry ②:把落点改成「视频工作台」页(照 w3_cell.sh 的格 O;派单三段做法之②)。
# 一次起应用:硬前置 → 后台起克隆应用 → 预热 → 进项目(DOM 域零求值 + 真鼠标)→ DOM 域读 [data-workflow-active-stage]
#   已是 workbench          → 不用切,记下即可;
#   不是 workbench(克隆存盘记的是 storyboard)→ 面板挂上后 1 秒内真鼠标点悬浮球切到「视频工作台」→ 确认 → 持有 60 秒让阶段写回
# → 结束进程。再起一次确认落点由 phase.sh(③)开头做。
# 不删东西、不写生产库、不碰别人的进程;每次 CDP 调用套 25 秒闹钟;起应用后 (持有秒数+150) 秒看门狗必杀克隆主进程。
# 用法(后台跑,输出落日志): zsh landing.sh [持有秒数=60]
set -u
setopt no_nomatch
source "${0:A:h}/l6r_common.sh"
HOLD_S=${1:-60}
CD=$R/landing-$(date '+%H%M%S'); mkdir -p "$CD"
ABORT_FILE="$CD/abort-reason.txt"
WATCHDOG_S=$(( HOLD_S + 150 ))
EXPECTED_ASAR=7267be467230668b70ae868fa93c7651f86a7fd140db0e669322d47ca257715a
SWITCHED="not-needed"; T_SWITCH=0; CONFIRM=""

finish() {
  if [[ -n "$SCLOG" ]]; then
    final_crash_check
    step "── 本格 sidecar 日志条数: $(sc_counts "$SCLOG")"
    crash_artifacts
  fi
  kill_app
  post
  copy_evidence
  step "════ SUMMARY landing: crashed=$CRASH_DETECTED landing=$LANDING switched=$SWITCHED switch_to_workbench_s=$([[ $T_SWITCH -gt 0 && $T0 -gt 0 ]] && echo $(( T_SWITCH - T0 )) || echo n/a) hold_s=$HOLD_S confirm=$CONFIRM evals_pre_mount=$EVALS_PRE evals_post_mount=$EVALS_POST dom_cmds_post_mount=$DOM_POST ════"
}
trap 'sampler_stop; (( FINISHED )) || { print -r -- "[$(stamp)] (异常退出路径:补做收尾)"; finish; }' EXIT
trap 'print -r -- "[$(stamp)] 收到 TERM/HUP/INT → 退出并走 EXIT 陷阱补做收尾"; exit 129' TERM HUP INT

step "════ L6-retry ② 落点改工作台页 开始  $(date '+%Y-%m-%d %H:%M:%S')  驱动 pid $$  证据目录 $CD ════"
step "   克隆: $C"
pre
launch
prewarm
enter_dom
out=$(dom snap '.studio-sidebar' '[data-workflow-orb]'); DOM_POST=$((DOM_POST+1))
step "   挂载后快照: $out"
if [[ "$LANDING" == "workbench" ]]; then
  step "── 落点已是 workbench,不用切 ──"
else
  step "── 落点是 $LANDING → 真鼠标点悬浮球切到「视频工作台」(格 O 的做法)──"
  if orb_switch_to workbench; then SWITCHED=yes; else SWITCHED=failed; fi
  T_SWITCH=$(date +%s)
fi
out=$(dom snap '.studio-sidebar' '[data-workflow-orb]'); DOM_POST=$((DOM_POST+1))
CONFIRM="$out"
step "   确认快照: $out"
if [[ "$SWITCHED" == "failed" ]]; then
  step "   !! 切换没成——不持有,直接收尾(连败两次就停,不临场发明第三种点法)"
elif [[ "$out" != *'"stage":"workbench"'* || "$out" != *'"present":{".studio-sidebar":true'* ]]; then
  SWITCHED="unconfirmed"
  step "   !! 确认快照不符(阶段属性不是 workbench 或侧栏不在 DOM)——不持有,直接收尾: $out"
else
  step "── 确认落在 workbench + 侧栏在 DOM;持有 $HOLD_S 秒让阶段写回存盘(只读文件判崩,不碰 CDP)──"
  wait_window "$HOLD_S"
  if (( ! CRASH_DETECTED )) && ! aborted; then
    out=$(dom snap '.studio-sidebar' '[data-workflow-orb]'); DOM_POST=$((DOM_POST+1))
    step "   持有结束快照: $out"
  fi
fi
finish
FINISHED=1
exit 0
