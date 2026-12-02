#!/bin/zsh
# 1202 W5:后台起生产应用(不弹窗、不抢焦点),带调试口 9333 只用来预热本机服务;输出落 w5/app.log。
# 硬前置:没有漫影主进程在跑、17595/17001/9333 三个口都空;不过就不起(退出码 3)。
W=/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w5
PY="/Users/zhengbingjin/Library/Application Support/漫影工作室/comfyui/venv/bin/python"
"$PY" -I -B - "$W" <<'EOF'
import subprocess, sys
APP = "/Applications/漫影工作室.app/Contents/MacOS/漫影工作室"
out = subprocess.run("ps -axo command=", shell=True, capture_output=True, text=True).stdout
if any(APP in l and "--type=" not in l for l in out.splitlines()):
    print("PRECHECK FAIL: 已有漫影主进程在跑,不起")
    sys.exit(3)
for p in (17595, 17001, 9333):
    if subprocess.run("lsof -nP -iTCP:%d -sTCP:LISTEN -t" % p, shell=True, capture_output=True, text=True).stdout.strip():
        print("PRECHECK FAIL: 端口 %d 有人听,不起" % p)
        sys.exit(3)
print("PRECHECK OK")
EOF
[ $? -eq 0 ] || exit 3
MYSTUDIO_SMOKE_BACKGROUND=1 exec /Applications/漫影工作室.app/Contents/MacOS/漫影工作室 --remote-debugging-port=9333 > "$W/app.log" 2>&1
