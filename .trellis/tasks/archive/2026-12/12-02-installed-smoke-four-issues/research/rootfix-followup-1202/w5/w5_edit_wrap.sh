#!/bin/zsh
# 1202 W5 A 路(可落地版)收工段:优雅退出生产应用 → 等到没有漫影主进程、17595/17001/9333 全空 → 后基线(含 audit)。
# 优雅退出 = osascript 向应用发 quit(不强杀);60 秒没退就停手如实报,不升级成 kill。
# 「应用在不在驾」用 python 数 ps(与 w5_launch.sh 同法):不能用 `ps | grep -F <应用路径>`,grep 自己的命令行里就带这个路径,永远「在驾」
# (23:38 第一次跑就吃了这个亏:应用其实已退,脚本却报「60 秒没退」而没取后基线;后基线由主会话手取 = w5/baseline-edit2-after.json)。
# 用法: zsh w5_edit_wrap.sh <标签>     例: zsh w5_edit_wrap.sh edit1     → w5/baseline-<标签>-after.json,日志 w5/edit-wrap-<标签>.log
set -u
T="$1"; [[ -n "$T" ]] || { echo "用法: zsh w5_edit_wrap.sh <标签>"; exit 2; }
W=/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w5
app_pids() {
  python3 -I -B - <<'EOF'
import subprocess
APP = "/Applications/漫影工作室.app/Contents/MacOS/漫影工作室"
out = subprocess.run("ps -axo pid=,command=", shell=True, capture_output=True, text=True).stdout
print(" ".join(l.strip().split(" ", 1)[0] for l in out.splitlines() if APP in l and "--type=" not in l))
EOF
}
{
  echo "== $(date '+%F %T') 收工段($T)开始 =="
  if [[ -n "$(app_pids)" ]]; then
    osascript -e 'tell application id "com.my.manying-studio" to quit'; echo "已发 quit,等退出"
  else
    echo "应用本来就不在驾"
  fi
  gone=0
  for i in {1..60}; do
    if [[ -z "$(app_pids)" ]]; then gone=1; break; fi
    sleep 1
  done
  [[ $gone -eq 1 ]] || { echo "!! 60 秒应用没退,停手(不 kill)"; exit 4; }
  for i in {1..30}; do
    busy=0; for p in 17595 17001 9333; do lsof -nP -iTCP:$p -sTCP:LISTEN -t >/dev/null 2>&1 && busy=1; done
    [[ $busy -eq 0 ]] && break
    sleep 1
  done
  echo "端口: 17595=$(lsof -nP -iTCP:17595 -sTCP:LISTEN -t 2>/dev/null | tr '\n' ' ') 17001=$(lsof -nP -iTCP:17001 -sTCP:LISTEN -t 2>/dev/null | tr '\n' ' ') 9333=$(lsof -nP -iTCP:9333 -sTCP:LISTEN -t 2>/dev/null | tr '\n' ' ')"
  python3 -I -B "$W/w5_baseline.py" "$T-after"; echo "后基线退出码 $?"
  echo "== $(date '+%F %T') 收工段($T)结束 =="
} >> "$W/edit-wrap-$T.log" 2>&1
