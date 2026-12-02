#!/bin/zsh
# 1203 rootfix-followup:等 Windows 上的漫影工作室退出后,自动执行角色库受控推送(用户裁定「都按建议做」→ 建议=推)。
# 每分钟只读探一次 APP_COUNT;为 0 时再等 10 秒复探一次,仍为 0 才推(推送脚本关口 1 还会再核一遍)。
# 推送 = scp 包 + 展开校验脚本 → expand(校 zip sha + 包内逐件 sha)→ push(六道关口)→ 输出落盘。最多等 3 小时。
# 用法: zsh watch_and_push.sh     日志: watch.log / expand.out / push.out
set -u
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY all_proxy
W=/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202-winpush
H=zbj@192.168.0.101
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=12 $H)
SCP=(scp -o BatchMode=yes -o ConnectTimeout=12 -q)
count() { ${SSH[@]} "powershell -NoProfile -ExecutionPolicy Bypass -File E:\IP\tmp\rootfix_1203_appcount.ps1" 2>/dev/null | tr -d '\r' | grep '^APP_COUNT ' | awk '{print $2}' }
echo "== $(date '+%F %T') 开始盯 Windows 应用 ==" >> $W/watch.log
for i in {1..180}; do
  n=$(count)
  echo "$(date '+%F %T') probe#$i APP_COUNT=${n:-ssh-fail}" >> $W/watch.log
  if [ "$n" = "0" ]; then
    sleep 10
    n2=$(count)
    echo "$(date '+%F %T') 复探 APP_COUNT=${n2:-ssh-fail}" >> $W/watch.log
    if [ "$n2" = "0" ]; then
      ${SCP[@]} $W/rootfix_1203_push.zip $H:E:/IP/tmp/rootfix_1203_push.zip || { echo "$(date '+%F %T') scp zip 失败,停" >> $W/watch.log; exit 4; }
      ${SCP[@]} $W/rootfix_1203_expand.ps1 $H:E:/IP/tmp/rootfix_1203_expand.ps1 || { echo "$(date '+%F %T') scp expand 失败,停" >> $W/watch.log; exit 4; }
      ${SSH[@]} "powershell -NoProfile -ExecutionPolicy Bypass -File E:\IP\tmp\rootfix_1203_expand.ps1" 2>&1 | tr -d '\r' > $W/expand.out
      echo "$(date '+%F %T') expand rc=${pipestatus[1]} $(tail -1 $W/expand.out)" >> $W/watch.log
      if ! grep -q '^VERIFY_OK' $W/expand.out; then echo "$(date '+%F %T') 包校验没过,不推" >> $W/watch.log; exit 5; fi
      ${SSH[@]} "powershell -NoProfile -ExecutionPolicy Bypass -File E:\IP\tmp\rootfix_1203_stage\rootfix_1203_push.ps1" 2>&1 | tr -d '\r' > $W/push.out
      rc=${pipestatus[1]}
      echo "$(date '+%F %T') push rc=$rc $(tail -1 $W/push.out)" >> $W/watch.log
      grep -q '^PUSH_DONE' $W/push.out && exit 0
      exit 6
    fi
  fi
  sleep 60
done
echo "$(date '+%F %T') 等了 3 小时应用还在,停" >> $W/watch.log
exit 3
