#!/bin/bash
# ============================================================
# lmstudio-win-remote.sh — Mac 指挥 Windows(192.168.1.5)上的 LM Studio
#
# 用法:
#   lmstudio-win-remote.sh status              # 查服务与模型装载状态
#   lmstudio-win-remote.sh chat "你好" [vl4b|9b|27b] [off]   # 第3参 off=硬关思考;直接用 URL 对 Windows 模型发话(未装载则 JIT 自动装载)
#   lmstudio-win-remote.sh load                # 装载默认模型 qwen3-vl-4b(1007 用户令转正;JIT 法,本版无 /models/load 端点)
#   lmstudio-win-remote.sh load 27b            # 装载 27B(18.74GB,4060Ti 8G 部分offload,较慢)
#   lmstudio-win-remote.sh unload              # 卸载当前模型(REST 不支持时走 ssh lms unload)
#   lmstudio-win-remote.sh start               # 服务没起时经 SSH 拉起(常用于 Windows 重启后;拉起法见下方卡点 2)
#   lmstudio-win-remote.sh doctor              # 全链路体检(网段/ping/端口/REST + 四层卡点自检)
#
# 环境变量:
#   LMS_WIN_HOST   默认 192.168.1.5(1221 起;Windows 机已不在原 192.168.0 网段)
#   LMS_WIN_PORT   默认 1234
#   LMS_WIN_USER   默认 zbj(免密 SSH 已配)
#
# 两条通道(1221 增):REST 一律先试 Mac 直连 http://HOST:PORT,直连不通改走 SSH 在 Windows 本机访问
#   http://127.0.0.1:PORT(同一接口,不过防火墙)。服务真相以 Windows 本机为准;直连只是快捷通道,
#   它通不通取决于卡点 3 的防火墙规则范围。chat 的请求体经 stdin 送到 Windows 再发,中文不经命令行转义。
#
# 漫影管线接法(qi21 [4013] MyQi21ApiPE 的 api_url 槽):
#   引擎跑在 Windows 上 = http://127.0.0.1:1234(与 LM Studio 同机,不受换网段影响)
#   引擎跑在别的机器 = http://192.168.1.5:1234   ← 要卡点 3 的规则范围放行引擎所在网段才通
#
# ---------- 2026-10-06 打通时排掉的三层卡点 + 1007 第四卡(复发时按此查) ----------
# 1) LM Studio 服务器默认只绑 127.0.0.1 → 官方路子 `lms server start --bind 0.0.0.0`
#    (手改 http-server-config.json 会被守护进程覆写回,勿走此路)
# 2) LM Studio 服务随 SSH 会话死:直接 `ssh … lms server start` 会话一断服务就没(1221 实测;加分离进程
#    标志也挡不住,sshd 整棵回收)。原计划任务 LMStudio-LAN-Server 已于 1102 退役(用户裁定按需拉起,看门狗退役)。
#    → 现行拉起法=`start` 子命令:经 WMI(Win32_Process.Create)代建进程,不在 SSH 会话的进程树里,会话断了仍在
# 3) Windows 防火墙拦 1234 入站:规则 LMStudio-LAN-1234(TCP 1234,Profile=Any)的远程地址范围 1221 下午起
#    = {192.168.0.0/24, 192.168.1.0/24}(经用户点头放宽;放宽前只有旧网段,Mac 直连恒超时、服务活着也一样)。
#    回退: Set-NetFirewallRule -DisplayName 'LMStudio-LAN-1234' -RemoteAddress 192.168.0.0/24
#    doctor 会比对规则范围与本机地址并点名;再改规则范围=动 Windows 防火墙,先问用户。
# 4) LM Studio 程序级 Block 防火墙规则(授权弹窗被取消时 Windows 自动生成)
#    压过端口级放行(Block>Allow)→ 外部 1234 超时"假死"(服务其实活着,1007 定谳)
#    → doctor 已点名;看门狗计划任务 LMStudio-Watchdog 已随 1102 裁定退役,不再自动禁
#      (qi21 节点按需拉起时等 greeting 60 秒未通会自禁一次);详见 docs/comfyui-kb/LMStudio-Windows远程排查.md
# 备份: http-server-config.json 原件 = 同名+.bak-lan-1006
#
# 模型档案(Windows 侧, lms ls 实查 1006/1007):
#   1222 现况:库里对话模型只剩 9b 一件(1222 按用户令重装,落 D:\AIModes\HauhauCS\Qwen3.5-9B-Uncensored-HauhauCS-Aggressive\,
#   工艺见 docs/comfyui-kb/LMStudio-Windows远程排查.md 第〇节)。下面记的 vl4b/27b/vl30b 三件此前已不在盘,
#   用户 1222 裁定不装回——三条留作档案;所以本脚本 load 不带参数(默认 vl4b)会失败,装载请显式写 `load 9b`。
#   vl4b(默认常驻,1007 用户令) = qwen/qwen3-vl-4b  3.33GB 全显存,带眼看图,OCR 最快最准(5s/张),批量转录首选
#   9b  = qwen3.5-9b-uncensored-hauhaucs-aggressive       6.55GB Q4_K_M(4060Ti 全进显存,~32 tok/s;qi21 AI扩写文本主力,需文本算力时 load 9b)
#   27b = qwen3.8-27b-uncensored-hauhaucs-aggressive-mtp  18.74GB(部分offload)
#   视觉三件(1007 实弹入册,发图走 content 数组 image_url/base64,与 OpenAI 同构):
#   vl4b  = qwen/qwen3-vl-4b                3.33GB 全显存,OCR 最快最准(5s/张,中文逐字满分),批量转录首选
#   vl30b = qwen3-vl-30b-a3b-instruct      19.64GB(主件+mmproj,~7.7G显存+余进内存),版面/表格理解最强,
#           但 3-5 tok/s 慢且偶有字级误读(墨→黑),疑难终审用;装载 lms load --gpu max -c 32768 -y qwen3-vl-30b-a3b-instruct
#   9b 本身带 mmproj 即原生看图(1007 平反实测:中文 OCR 近满分)——轻判定直接用 9b 不必换件
#   坑: aggressive 思考型 finetune,enable_thinking=false 与 /no_think 均被无视,
#       completion 全额先烧思考链 → max_tokens 必须给足(本脚本默认 4096,~32 tok/s 下最长约 2 分钟)
#   坑: JIT 退路装载=默认 ctx 8192 → qi21 提示词结构性饿死(正文 0 字),勿依赖;大窗走 load 子命令
# ============================================================
set -uo pipefail

HOST="${LMS_WIN_HOST:-192.168.1.5}"
PORT="${LMS_WIN_PORT:-1234}"
USER_="${LMS_WIN_USER:-zbj}"
BASE="http://${HOST}:${PORT}"
MODEL_VL4B="qwen/qwen3-vl-4b"
MODEL_9B="qwen3.5-9b-uncensored-hauhaucs-aggressive"
MODEL_27B="qwen3.8-27b-uncensored-hauhaucs-aggressive-mtp"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=8)

# Mac 侧 Clash 若设了 http_proxy 环境变量会截流局域网请求,恒绕过
CURL=(curl --noproxy '*' -sS -m 30)

die() { echo "❌ $*" >&2; exit 1; }
say() { echo "[$(date +%H:%M:%S)] $*"; }

pick_model() {  # $1=vl4b(默认,1007 用户令)|9b|27b|完整模型键
  case "${1:-vl4b}" in
    vl4b) echo "$MODEL_VL4B" ;;
    9b)  echo "$MODEL_9B" ;;
    27b) echo "$MODEL_27B" ;;
    *)   echo "$1" ;;
  esac
}

direct_up() { "${CURL[@]}" -m 6 "$BASE/lmstudio-greeting" 2>/dev/null | grep -q lmstudio; }
# Windows 本机自测(排查档三验之一):经 SSH 在 Windows 自己身上访问同一接口,不过防火墙
win_rest() { ssh "${SSH_OPTS[@]}" "$USER_@$HOST" "curl -sS -m 30 http://127.0.0.1:$PORT$1" 2>/dev/null; }
win_up() { win_rest /lmstudio-greeting | grep -q lmstudio; }
CHAN=""   # 直连探明结果:direct=通 / ssh=不通。只探一次整次沿用——被防火墙挡时每探一次都要等满 6 秒
rest_up() { [ -z "$CHAN" ] && { direct_up && CHAN=direct || CHAN=ssh; }; [ "$CHAN" = direct ]; }
rest() {  # $1=路径 → 响应体;直连不通改走 Windows 本机,两条都不通=空输出
  if rest_up; then "${CURL[@]}" "$BASE$1"; else win_rest "$1"; fi
}

cmd_status() {
  local body; body="$(rest /api/v0/models)"
  [ -n "$body" ] || die "REST 不通(直连 $BASE 与 Windows 本机自测都不通)。先跑: $0 start  或  $0 doctor"
  printf '%s' "$body" | python3 -c "
import json,sys
for m in json.load(sys.stdin)['data']:
    print(f\"{m['id']:<52} {m['state']:<11} max_ctx={m.get('max_context_length')} loaded_ctx={m.get('loaded_context_length')}\")"
}

cmd_start() {
  if rest_up || win_up; then say "服务已在跑: $BASE"; return 0; fi
  say "服务不在,经 SSH 拉起(lms server start --bind 0.0.0.0,与 qi21 节点按需拉起同一条命令)…"
  # 由 WMI 代建进程:不能直接 `ssh … lms server start`(会话断服务就没,见头注释卡点 2)。
  # PS 脚本走 -EncodedCommand(UTF-16LE base64),ssh 命令串零引号嵌套;末尾显式 exit 透传失败。
  local ps enc
  ps="\$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = 'C:\\Users\\$USER_\\.lmstudio\\bin\\lms.exe server start --bind 0.0.0.0' }
if (\$r.ReturnValue -ne 0) { exit 1 }"
  enc="$(printf '%s' "$ps" | iconv -f UTF-8 -t UTF-16LE | base64 | LC_ALL=C tr -d '\n')"
  ssh "${SSH_OPTS[@]}" "$USER_@$HOST" "powershell -NoProfile -EncodedCommand $enc" >/dev/null 2>&1 \
    || die "SSH 拉起失败(机器没开/不在同网段/lms.exe 不在?)"
  # 就绪判据=Windows 本机自测,不看 Mac 侧——直连通不通是防火墙规则范围的事(doctor 点名)
  for i in $(seq 1 40); do
    sleep 2
    win_up || continue
    say "✅ 服务已起(Windows 本机自测通)"
    CHAN=""
    if rest_up; then say "✅ Mac 直连也通: $BASE"
    else say "⚠️ Mac 直连不通: $BASE ——服务没问题,是防火墙规则 LMStudio-LAN-1234 的远程地址范围不含本机网段(排查档 卡点 3)"; fi
    return 0
  done
  die "80 秒内服务未就绪,跑: $0 doctor"
}

cmd_load() {
  local model; model="$(pick_model "${1:-}")"
  rest_up || cmd_start
  # 首选 SSH 调优装载(--gpu max --parallel 1,实测 32→44 tok/s;JIT 默认=parallel4切KV+卸载不拉满)
  # -c 32768 大窗必带:qi21 新提示词 4001tok 输入+aggressive 思考链(关不掉)须 ~5k 生成位,
  #   8192 默认窗=生成位被压到 4.2k 全烧思考→正文 0 字(1006 实测结构性饿死);
  #   32k 窗同弹 125s 正文 989 字,decode 仅 42.5→39.5 tok/s(8k/24k prompt 档)
  # 27B 装载显存装不下全 offload,仍用 --gpu max 让它自己分配
  if ssh "${SSH_OPTS[@]}" "$USER_@$HOST" "lms load --gpu max --parallel 1 -c 32768 -y $model" >/dev/null 2>&1; then
    say "已发调优装载(gpu max / parallel 1 / ctx 32768): $model"
  else
    say "SSH 不可用,退 JIT 装载 $model(配置为默认,速度略低)..."
    "${CURL[@]}" -m 600 -X POST "$BASE/v1/chat/completions" \
      -H 'Content-Type: application/json' \
      -d "{\"model\": \"$model\", \"messages\": [{\"role\": \"user\", \"content\": \"hi\"}], \"max_tokens\": 1}" >/dev/null
  fi
  for i in $(seq 1 45); do
    local state; state="$(rest /api/v0/models | python3 -c "
import json,sys
try: print(next(m['state'] for m in json.load(sys.stdin)['data'] if m['id']=='$model'))
except Exception: print('unknown')")"
    [ "$state" = "loaded" ] && { say "✅ $model 已装载"; return 0; }
    sleep 2
  done
  die "90 秒内未确认装载(27B 较慢可再等后跑 $0 status)"
}

cmd_unload() {
  local model; model="$(pick_model "${1:-}")"
  rest_up || win_up || die "服务不在,无从卸载(先跑: $0 start)"
  if rest_up; then
    # 本版 LM Studio 无 /models/unload 端点:直连能通先试 REST,应答带 error=不支持,转 SSH 的 lms CLI
    "${CURL[@]}" -X POST "$BASE/api/v0/models/unload" -H 'Content-Type: application/json' \
      -d "{\"model\": \"$model\"}" 2>/dev/null | grep -q '"error"' \
      || { say "卸载指令已发(REST),状态确认: $0 status"; return 0; }
    say "REST 不支持 unload,转 SSH: lms unload"
  fi
  # 直连不通(防火墙规则范围)同样走 SSH 的 lms CLI
  ssh "${SSH_OPTS[@]}" "$USER_@$HOST" "lms unload $model"
  say "卸载指令已发,状态确认: $0 status"
}

cmd_chat() {
  local msg="${1:?用法: $0 chat \"消息\" [9b|27b] [off]}"; shift || true
  local model; model="$(pick_model "${1:-9b}")"
  shift || true
  local effort="${1:-}"
  rest_up || cmd_start
  say "→ $model @ $BASE${effort:+ (思考档:$effort)}"
  # 1007:off=顶层 reasoning_effort=none 硬关思考(实弹小问句 124s/1803思考tok→1s/0);
  # chat_template_kwargs 被 LM Studio 层丢弃、「低」档无衰减,均勿用
  local payload; payload="$(python3 -c 'import json,sys
d = {"model": sys.argv[1],
     "messages": [{"role": "user", "content": sys.argv[2]}],
     "max_tokens": 4096, "temperature": 0.7}
if len(sys.argv) > 3 and sys.argv[3] == "off":
    d["reasoning_effort"] = "none"
print(json.dumps(d))' "$model" "$msg" "$effort")"
  local resp
  if rest_up; then
    resp="$("${CURL[@]}" -m 600 -X POST "$BASE/v1/chat/completions" \
      -H 'Content-Type: application/json' -d "$payload")"
  else
    # 直连不通(防火墙规则范围)→ 请求体经 stdin 送到 Windows,由它在 127.0.0.1 上发;UTF-8 原样过
    resp="$(printf '%s' "$payload" | ssh "${SSH_OPTS[@]}" "$USER_@$HOST" \
      "curl -sS -m 600 -X POST http://127.0.0.1:$PORT/v1/chat/completions -H \"Content-Type: application/json\" --data-binary @-")"
  fi
  printf '%s' "$resp" | python3 -c "
import json,sys
d = json.load(sys.stdin)
if 'error' in d:
    # 服务端拒收(模型不存在/未装/参数错):把原话打出来,别在下面取 choices 时抛栈
    print('LM Studio 报错: ' + json.dumps(d['error'], ensure_ascii=False)[:300])
    sys.exit(1)
m = d['choices'][0]['message']
print(m.get('content') or '(content 空——思考链没想完:此finetune思考关不掉(软开关/参数均被无视),只能加大max_tokens等它想完)')
u = d.get('usage', {})
print(f\"--- tokens: {u.get('completion_tokens', '?')} (思考 {u.get('completion_tokens_details', {}).get('reasoning_tokens', 0)}) ---\")"
}

# 防火墙规则远程地址范围的原文:吃 PowerShell `Format-List RemoteAddress` 的输出,吐逗号分隔的网段列表。
# 多个网段时 PowerShell 带花括号输出「{a, b}」,括号不去掉,两头各带半个括号的网段解析必失败——
# 1221 规则放宽成两个网段后 doctor 因此把「含本机」误报成「不含本机」(回归测试在 build-scripts.test.ts)。
rule_scope_text() { tr -d '\r{}' | sed -n 's/.*RemoteAddress *: *//p'; }

cmd_doctor() {
  echo "=== Mac 侧 ==="
  local my_ip; my_ip="$(ifconfig 2>/dev/null | awk '/inet /{print $2}' | grep "^${HOST%.*}." | head -1)"
  [ -n "$my_ip" ] && say "✅ 同网段($my_ip)" || say "⚠️ 本机无 ${HOST%.*}.x 地址(跨网段时探测不可信)"
  # 活性只认 SSH(后面每一步都靠它)。ping 不作判据:Windows 侧 ICMP 回显请求的入站放行规则都是禁用状态,
  # 机器好好开着也 100% 丢包(1221 实查:ping 全丢,而 SSH、RDP 端口都连得上)
  ping -c 1 -t 3 "$HOST" >/dev/null 2>&1 && say "ℹ️ ping 通" || say "ℹ️ ping 不通(不作判据)"
  ssh "${SSH_OPTS[@]}" "$USER_@$HOST" "exit 0" >/dev/null 2>&1 \
    || die "SSH 连不上 $USER_@$HOST(Windows 没开/不在同网段/sshd 没起;排查见 docs/comfyui-kb/LMStudio-Windows远程排查.md 第一节)"
  # 服务真相只认 Windows 本机自测(卡点 1/2)。从 Mac 探,「服务没起」与「服务在但被拦」都是超时,
  # 分不出来(卡点 3 的规则范围不含本机网段时,防火墙先丢包,包到不了端口)——所以不用 Mac 侧指纹下结论。
  local win_ok=False; win_up && win_ok=True
  if [ "$win_ok" = True ]; then
    say "✅ Windows 本机自测通(服务在,监听正常)"
    if direct_up; then say "✅ Mac 直连通: $BASE"
    else say "❌ Mac 直连不通: $BASE ——服务活着,问题在防火墙层(看下面卡点 3/4)"; fi
  else
    say "❌ Windows 本机自测不通(服务没起=卡点 1/2)。拉起: $0 start"
    say "   绑定查: ssh $USER_@$HOST 'netstat -ano | findstr :$PORT'  (须 0.0.0.0:$PORT)"
  fi
  # 卡点3(1221 增):规则 LMStudio-LAN-1234 的远程地址范围须含 Mac 地址,否则服务在也直连超时
  local scope; scope="$(ssh "${SSH_OPTS[@]}" "$USER_@$HOST" "powershell -NoProfile -Command \"Get-NetFirewallRule -DisplayName 'LMStudio-LAN-1234' | Get-NetFirewallAddressFilter | Format-List RemoteAddress | Out-String\"" 2>/dev/null | rule_scope_text)"
  if [ -z "$scope" ]; then
    say "⚠️ 读不到防火墙规则 LMStudio-LAN-1234(规则被删?重建见排查档 卡点 3)"
  elif [ -z "$my_ip" ]; then
    say "ℹ️ 规则 LMStudio-LAN-1234 放行范围=$scope(本机无同网段地址,判不了含不含)"
  elif python3 -c 'import ipaddress, sys
me = ipaddress.ip_address(sys.argv[1])
nets = []
for s in sys.argv[2].split(","):
    s = s.strip()
    if s.lower() == "any":
        sys.exit(0)
    try:
        nets.append(ipaddress.ip_network(s))
    except ValueError:
        pass
sys.exit(0 if any(me in n for n in nets) else 1)' "$my_ip" "$scope"; then
    say "✅ 防火墙规则 LMStudio-LAN-1234 放行范围含本机($my_ip ∈ $scope)"
  else
    say "❌ 防火墙规则 LMStudio-LAN-1234 放行范围不含本机($my_ip ∉ $scope):Mac 直连恒超时(卡点 3)"
    say "   修(可逆,需用户点头): Set-NetFirewallRule -DisplayName 'LMStudio-LAN-1234' -RemoteAddress $scope,<本机所在网段>"
  fi
  # 卡点4(1007):程序级 Block 压端口级 Allow=假死真凶;SSH/RDP 通+1234 超时+本机自测通=指纹
  local fw; fw="$(ssh "${SSH_OPTS[@]}" "$USER_@$HOST" "powershell -NoProfile -Command \"Get-NetFirewallApplicationFilter | Where-Object Program -like '*LM*Studio*' | Get-NetFirewallRule | Format-Table DisplayName,Action,Enabled,Direction,Profile -AutoSize | Out-String\"" 2>/dev/null)"
  if printf '%s' "$fw" | grep -Eq "Block +True"; then
    say "❌ 有启用中的 LM Studio 程序级 Block 规则(Block>Allow 压端口放行=1007 假死真凶)"
    say "   修复: Get-NetFirewallRule -DisplayName 'LM Studio' | Where-Object Action -eq 'Block' | Disable-NetFirewallRule"
    say "   (看门狗计划任务 1102 已退役,不再自动禁;要手动修)"
  else
    say "✅ 无启用中的程序级 Block 规则(卡点4)"
  fi
  [ "$win_ok" = True ] && { echo "=== Windows 模型 ==="; cmd_status; }
  return 0
}

# 只在直接执行时分发子命令;被 source 时(回归测试)只加载函数
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
case "${1:-doctor}" in
  status)  cmd_status ;;
  load)    shift; cmd_load "$@" ;;
  unload)  shift; cmd_unload "$@" ;;
  chat)    shift; cmd_chat "$@" ;;
  start)   cmd_start ;;
  doctor)  cmd_doctor ;;
  *)       grep '^#' "$0" | sed -n '3,30p'; exit 1 ;;
esac
fi
