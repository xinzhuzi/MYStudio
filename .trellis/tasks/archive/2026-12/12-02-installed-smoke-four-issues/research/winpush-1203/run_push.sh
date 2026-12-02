#!/bin/zsh
# 1203 rootfix-followup:角色库受控推送的执行段(watch_and_push.sh 的推送部分,不带等待循环)。第二次实跑:修了 push.ps1 的 Split-Path 参数集问题。
set -u
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY ALL_PROXY all_proxy
W=/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202-winpush
H=zbj@192.168.0.101
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=12 $H)
SCP=(scp -o BatchMode=yes -o ConnectTimeout=12 -q)
n=$( ${SSH[@]} "powershell -NoProfile -ExecutionPolicy Bypass -File E:\IP\tmp\rootfix_1203_appcount.ps1" 2>/dev/null | tr -d '\r' | awk '{print $2}' )
echo "$(date '+%F %T') APP_COUNT=${n:-ssh-fail}" | tee -a $W/watch.log
[ "$n" = "0" ] || { echo "应用在驾或探不到,不推"; exit 4; }
${SCP[@]} $W/rootfix_1203_push.zip $H:E:/IP/tmp/rootfix_1203_push.zip || { echo "scp zip 失败"; exit 4; }
${SCP[@]} $W/rootfix_1203_expand.ps1 $H:E:/IP/tmp/rootfix_1203_expand.ps1 || { echo "scp expand 失败"; exit 4; }
${SSH[@]} "powershell -NoProfile -ExecutionPolicy Bypass -File E:\IP\tmp\rootfix_1203_expand.ps1" 2>&1 | tr -d '\r' > $W/expand.out
echo "$(date '+%F %T') expand rc=${pipestatus[1]} $(tail -1 $W/expand.out)" | tee -a $W/watch.log
grep -q '^VERIFY_OK' $W/expand.out || { echo "包校验没过,不推"; exit 5; }
${SSH[@]} "powershell -NoProfile -ExecutionPolicy Bypass -File E:\IP\tmp\rootfix_1203_stage\rootfix_1203_push.ps1" 2>&1 | tr -d '\r' > $W/push.out
rc=${pipestatus[1]}
echo "$(date '+%F %T') push rc=$rc $(tail -1 $W/push.out)" | tee -a $W/watch.log
grep -q '^PUSH_DONE' $W/push.out && exit 0
exit 6
