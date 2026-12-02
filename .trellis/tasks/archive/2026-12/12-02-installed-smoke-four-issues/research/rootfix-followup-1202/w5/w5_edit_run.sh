#!/bin/zsh
# 1202 W5 A 路(可落地版)出图段:前基线 → 等调试口 9333(应用由主会话另起,见 w5_launch.sh)→ 预热本机服务 → 经 sidecar 起引擎 → w5_edit.py <编辑号>。
# 不在这里起/退应用:出图后主会话要先放大复审,决定是改第二条还是收工;退应用与后基线由主会话另做(w5_edit_wrap.sh)。
# 用法(应用已在后台起): zsh w5_edit_run.sh <编辑号>     日志: w5/edit-run-<编辑号>.log
set -u
N="$1"; [[ -n "$N" ]] || { echo "用法: zsh w5_edit_run.sh <编辑号>"; exit 2; }
W=/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w5
CDP=/Users/zhengbingjin/Project/IP/MA/backups/store/ch001-props-daoju-regen-1128/scripts/cdp/cdp_1128.mjs
LOG="$W/edit-run-$N.log"
{
  echo "== $(date '+%F %T') 编辑 $N 出图段开始 =="
  python3 -I -B "$W/w5_baseline.py" "edit$N-before" || { echo "前基线没取到,停"; exit 3; }
  ok=0
  for i in {1..40}; do
    sleep 1.5
    if node "$CDP" 9333 eval "$W/page.js" > "$W/edit-run-$N.page.txt" 2>&1; then ok=1; break; fi
  done
  [[ $ok -eq 1 ]] || { echo "调试口 60 秒没起来,停(page.txt 见尾)"; tail -3 "$W/edit-run-$N.page.txt"; exit 4; }
  echo "主页面: $(cut -c1-300 "$W/edit-run-$N.page.txt")"
  node "$CDP" 9333 eval "$W/setup.js" > "$W/edit-run-$N.setup.txt" 2>&1; echo "预热 setup 退出码 $? : $(cut -c1-200 "$W/edit-run-$N.setup.txt")"
  node "$CDP" 9333 eval "$W/status.js" 2>&1 | cut -c1-200
  python3 -I -B "$W/w5_engine.py" 900; rc=$?; echo "引擎启动脚本退出码 $rc"
  [[ $rc -eq 0 ]] || { echo "引擎没就绪,停(应用留着,由主会话处置)"; exit 5; }
  python3 -I -B "$W/w5_edit.py" "$N"; rc=$?
  echo "== $(date '+%F %T') 编辑 $N 结束,退出码 $rc(应用与引擎仍开着,等主会话复审) =="
  exit $rc
} >> "$LOG" 2>&1
