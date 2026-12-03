#!/bin/bash
# 1203 同步 Windows 前的只读探测(bash,避开 zsh 不拆分变量的坑):通不通 / 应用在不在驾 /
# 引擎忙不忙 / 那边仓库状态 / 上次部署垫片残留。全部只读,不改 Windows 任何东西。
set -u
unset HTTPS_PROXY HTTP_PROXY ALL_PROXY https_proxy http_proxy all_proxy
H=zbj@192.168.0.101
ssh_win() { ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new "$H" "$@" 2>&1 | tr -d '\r'; }

echo "=== 1 SSH ==="
ssh_win "echo SSH_OK" | head -2
echo "=== 2 Win 应用进程数(应为 0;非 0=应用在驾,部署会先杀它) ==="
ssh_win "powershell -NoProfile -Command \"(Get-Process manying-studio -ErrorAction SilentlyContinue | Measure-Object).Count\"" | head -2
echo "=== 3 引擎队列(running / pending) ==="
ssh_win "curl.exe -s --max-time 8 http://127.0.0.1:17000/queue" | python3 -I -c '
import json, sys
raw = sys.stdin.read()
try:
    d = json.loads(raw)
    print("running=%d pending=%d" % (len(d.get("queue_running", [])), len(d.get("queue_pending", []))))
except Exception as e:
    print("engine not answering or not JSON: %s / len=%d" % (type(e).__name__, len(raw)))
'
echo "=== 4 Win 仓库:分支 / HEAD / 脏件数 ==="
ssh_win "powershell -NoProfile -Command \"git -C E:\\IP\\MYStudio rev-parse --abbrev-ref HEAD; git -C E:\\IP\\MYStudio rev-parse --short HEAD; git -C E:\\IP\\MYStudio log -1 --format=%cd --date=format:%m-%d_%H:%M; (git -C E:\\IP\\MYStudio status --short | Measure-Object -Line).Lines\"" | head -4
echo "=== 4b Win 脏件清单(前 15) ==="
ssh_win "powershell -NoProfile -Command \"git -C E:\\IP\\MYStudio status --short | Select-Object -First 15\"" | head -15
echo "=== 5 上次部署垫片残留 / 是否有构建在跑 ==="
ssh_win "powershell -NoProfile -Command \"Get-ChildItem E:\\IP\\tmp -Filter 'deploy-dual-build.*' -ErrorAction SilentlyContinue | ForEach-Object { \$_.Name + ' ' + \$_.LastWriteTime.ToString('MM-dd HH:mm') + ' ' + \$_.Length }; 'building=' + (Get-CimInstance Win32_Process -Filter \\\"Name='node.exe'\\\" | Where-Object { \$_.CommandLine -match 'build-desktop' } | Measure-Object).Count\"" | head -5
echo "=== 6 引擎进程(端口 17000 的 python)数 ==="
ssh_win "powershell -NoProfile -Command \"'engine_procs=' + @(Get-CimInstance Win32_Process -Filter \\\"Name='python.exe' or Name='pythonw.exe'\\\" | Where-Object { \$_.CommandLine -match 'main.py' -and \$_.CommandLine -match '17000' }).Count\"" | head -2
date '+%H:%M:%S'
