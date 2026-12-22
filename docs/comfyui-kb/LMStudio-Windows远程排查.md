# LM Studio Windows 远程服务排查(192.168.1.5:1234)

**适用**:漫影 qi21 [4013] AI扩写(MyQi21ApiPE)依赖的 Windows 侧 LM Studio 远程服务(9B 主力/本地 Mac 27B 兜底)。控制脚本=`apps/build/scripts/lmstudio-win-remote.sh`(status/load/start/doctor)。SSH=`zbj@192.168.1.5` 免密。

**本文来源**:2026-10-07 "服务假死"大翻案——服务从没死,真凶=程序级防火墙 Block 规则(详见第三节)。排查方法以下面两节为准。

## 〇、2026-12-21 换网更正(与下文旧写法冲突时以本节为准)

Windows 机与 Mac 都已换到 `192.168.1.x` 网段(Windows `192.168.1.5`,Mac `192.168.1.4`)。三处随之变化(第 1 条当日下午已处置),以下为 1221 当日实测:

1. **防火墙规则 `LMStudio-LAN-1234` 的远程地址范围,1221 下午已放宽为 `192.168.0.0/24` 与 `192.168.1.0/24` 两个网段**(经用户点头;改前只有旧网段,Mac 直连 1234 恒超时、服务活着也一样)。放宽后实测:临时拉起服务,同一请求 `GET /v1/models` 由超时变为 HTTP 200(2.6 ms),`lmstudio-win-remote.sh start` 报「Mac 直连也通」;验完服务已停。**没监听时仍是超时而不是秒拒**:Windows 防火墙隐身模式对无人监听的端口不回包(1221 实测,已放行的 17000 无监听时同样超时),所以从 Mac 探到超时说明不了规则有没有放行。再改范围属动 Windows 防火墙,先经用户点头;可逆:
   - 现行:`Set-NetFirewallRule -DisplayName 'LMStudio-LAN-1234' -RemoteAddress 192.168.0.0/24,192.168.1.0/24`
   - 回退:`Set-NetFirewallRule -DisplayName 'LMStudio-LAN-1234' -RemoteAddress 192.168.0.0/24`(改前规则已导出备份在 Windows `E:\IP\tmp\LMStudio-LAN-1234.before-1221.xml`)
2. **ping 不再是活性判据**:Windows 侧所有「ICMP 回显请求」入站放行规则都是禁用状态(1221 实查;以太网网络画像=公用),机器开着也 100% 丢包(1214 时还通)。活性看 SSH:`ssh -o BatchMode=yes zbj@192.168.1.5 exit 0`。
3. **手动拉起不能直接 `ssh … lms server start`**:会话一断服务跟着死(加分离进程标志同样死,sshd 整棵回收);原计划任务 `LMStudio-LAN-Server` 又已于 1102 退役。手动拉起用 `lmstudio-win-remote.sh start`(经 WMI `Win32_Process.Create` 代建进程,不在 SSH 会话的进程树里,实测活过会话)。

**模型现状(1222 实查)**:扩写要用的 9B 已于 1222 按用户令重装入库——`lms ls` 列 `qwen3.5-9b-uncensored-hauhaucs-aggressive`(9B / Q4_K_M / 6.55 GB / 含视觉投影),文件在 `D:\AIModes\HauhauCS\Qwen3.5-9B-Uncensored-HauhauCS-Aggressive\`(两件;来源、字节数与 SHA256 见 [Win模型库存台账.md](Win模型库存台账.md) 1222 补记)。1221 实查时它连同库里其余对话模型一并不在盘(何时、为何没的没查到记录),LM Studio 只剩自带的向量模型。实弹:产线装载命令装载成功(`loaded_ctx=32768`),Mac 经 `192.168.1.5:1234` 用产线标识发扩写请求三发全 HTTP 200。扩写开关本身 1221 实查是关着的(引擎日志 `E:\IP\漫影工作室\comfyui\logs\engine.log` 里扩写节点最近全是「开关关闭…不发模型请求」),1222 未动它——要重开扩写,把 [4013] 节点的开关打开即可(节点按需拉起服务并装载)。库里 `qwen/qwen3-vl-4b`、27B、VL-30B 三件对话模型仍不在库——**用户 1222 裁定不装回**(产线只靠 9B;全仓库搜索,没有任何在役工作流、节点或 App 功能点名这三件,唯一引用是手工调试脚本 `lmstudio-win-remote.sh`),日后要用须用户重新下令。

**重装工艺(1222 实走;LM Studio v0.4.29+2 / lms 1.3.3,下次装模型照这个来)**:

- **下载**:在 Windows 本机下(aria2c 16 连接,`E:\IP\tmp` 留退出码文件,经 WMI 代建进程启动,活过 SSH 会话);Windows 直连 huggingface.co 可通,公开仓库不需要令牌。下载后与落位后各核一次字节数与 SHA256(`certutil -hashfile`),对仓库 LFS 公布值。
- **入库用 `lms import`,三个坑**:①默认的「移动」方式带一个确认提问,`--yes` 压不掉它(源码 `warnAboutMove` 只认「以前答过一次」)——远程会话没人应答就一直单核空转,**非交互场景一律加 `--hard-link` 或 `--copy`**(这两种方式不触发该提问);②不给 `--user-repo` 时 `-y` 会拿文件名去 Hugging Face 做大范围模糊搜索——已知来源就写明 `--user-repo 作者/仓库`;③导入目标=设置里的下载夹(`D:\AIModes`)下按「作者/仓库」建的子文件夹。动手前先 `--dry-run` 预演。硬链接建好后,核对两个入口的文件编号相同(`fsutil file queryfileid`),再去掉下载时的原名,结果与「移动」一致。
- **起服务**:`lmstudio-win-remote.sh start`。**收尾两步**:`lms server stop` 只关端口,服务模式的 LM Studio 主体(`--run-as-service`,连子进程共 5 个)会留下,`lms daemon down` 也不收它(回「请退出 LM Studio」)——须核对身份(进程名、命令行、启动时间)后按主体进程号 `Stop-Process -Id` 收掉,子进程随之退出。`lms ls` 也会拉起同一个主体,它会在一两分钟内自行退出(1222 两次实测:一次 1 分钟内退了,一次 60 秒时还在、约 2 分钟时已退),不用管;要复核「进程 0 个」须等够 2 分钟再数。
- **显存**:产线装载(全进显卡、上下文 32768)估算需 8.39 GiB 显存(`lms load --estimate-only`)。同机另一个本地大模型引擎 `basalt.exe` 跑着模型时占到约 21 GB(1222 实测),这时 9B 装不进显卡——扩写前先看 `nvidia-smi`。纯内存装载(`--gpu off`,估 8.39 GiB 内存)可作功能验证:同一请求纯内存 12.6 s、显卡装载 2.3 s。
- **远程调 lms 的写法**:输出落文件 + 限时等待,超时按进程号收掉,别让它挂在后台(本机示例:`~/.zcode/mystudio-local/lan-permission-1221/wps.py` 与 `ps/` 下的脚本)。

## 一、30 秒快速分流(症状指纹)

从 Mac 执行(探活恒带 `--noproxy '*'`,防 Clash 截流局域网):

```bash
curl --noproxy '*' -sS -m 3 http://192.168.1.5:1234/lmstudio-greeting   # 服务应答?(1221 下午规则放宽后直连可用;服务没起时是超时,见第〇节第 1 条)
ssh -o BatchMode=yes zbj@192.168.1.5 exit 0                            # 活性:SSH 连得上=机器在(ping 被防火墙拦,不作判据)
```

**从 Mac 探分不出「服务没起」和「服务在但被拦」**——规则范围不含本机网段时防火墙丢包;端口无人监听时 Windows 隐身模式也不回包(1221 实测)。两种情况表现都是超时(不是秒拒)。所以下面这张表只是粗分,定位靠紧随其后的 Windows 侧三验。

| 指纹 | 定位 | 去向 |
|---|---|---|
| SSH 连不上 | Windows 没开/不在网/sshd 没起 | 先修 SSH,别查软件 |
| SSH 通 + Windows 本机自测不通 | 端口没人听,服务没起 | 卡点 1/2;`lmstudio-win-remote.sh start` |
| 本机自测通,但 netstat 只有 `127.0.0.1:1234` | 绑定错(只听本机) | 卡点 1 |
| SSH 通 + 本机自测通 + Mac 直连超时 | 防火墙层:规则范围不含本机网段,或程序级 Block | 卡点 3(第〇节第 1 条)/ 卡点 4 |
| REST 通 + 9B loaded 但出稿正文 0 字/透传 | 8k 窗饿死(loaded_ctx≠32768) | 第五节 |

关键判据:**超时 ≠ 拒绝**。超时=包被丢(防火墙 drop;或端口无人监听时 Windows 隐身模式不回包——1221 实测已放行的端口无监听同样超时);秒拒=包到了但没人听(Windows 本机自测才会见到)。所以**从 Mac 探到超时说明不了服务在不在,下「服务挂了」的结论前必做下面的 Windows 侧三验**。

Windows 侧三验(下"服务挂了"结论前必过):

```bash
ssh -o BatchMode=yes zbj@192.168.1.5 "netstat -ano | findstr :1234"            # 0.0.0.0:1234 LISTENING?
ssh -o BatchMode=yes zbj@192.168.1.5 "curl -sS -m 4 http://127.0.0.1:1234/lmstudio-greeting"   # 本机自测
ssh -o BatchMode=yes zbj@192.168.1.5 "tasklist | findstr /i \"studio\""        # 进程在?
```

本机通 + Mac 不通 ⇒ 防火墙层,服务无辜,直奔卡点 3/4。

## 二、四层卡点与修法(复发按此查)

1. **绑定**:LM Studio 默认只绑 127.0.0.1 → 官方路 `lms server start --bind 0.0.0.0`(手改 http-server-config.json 会被守护进程**覆写回**,勿走此路)
2. **服务随 SSH 会话死**:`ssh … lms server start` 会话一断服务就没(1221 实测;加分离进程标志同样死)。原计划任务 `LMStudio-LAN-Server` 已于 1102 退役(见第六节)。手动拉起=`lmstudio-win-remote.sh start`(经 WMI `Win32_Process.Create` 代建进程,不在 SSH 会话的进程树里,1221 实测活过会话);项目内按需拉起=qi21 节点 `_ensure_lm_service`,从引擎进程内拉,同样不在 SSH 会话里
3. **防火墙端口规则范围**:规则 `LMStudio-LAN-1234`(TCP 1234 入站,Profile=Any,画像 Public/Private 都生效)。远程地址范围 1221 下午起 = `{192.168.0.0/24, 192.168.1.0/24}`(当日经用户点头放宽;此前只有旧网段,Mac 直连恒超时)。确认:`Get-NetFirewallRule -DisplayName 'LMStudio-LAN-1234' | Get-NetFirewallAddressFilter`,或直接 `lmstudio-win-remote.sh doctor`(会把范围与 Mac 地址比对并点名);现行值与回退见第〇节第 1 条(动防火墙先经用户点头)
4. **程序级 Block 假死(1007 定谳)**:
   - 现象:外部 1234 全超时,但 ping/SSH/RDP 通、Windows 本机 curl 通、`0.0.0.0:1234 LISTENING`、模型满血 loaded——**服务从没死**
   - 根因:LM Studio **应用级 Block 规则**(Windows 授权弹窗被「取消/超时」时自动生成,Private 画像入站);防火墙 **Block>Allow 铁律**压过任何端口级放行规则,卡点 3 的规则形同虚设
   - 查(**端口级枚举查不到,必须按程序查**):
     ```powershell
     Get-NetFirewallApplicationFilter | Where-Object Program -like '*LM*Studio*' | Get-NetFirewallRule | Format-Table DisplayName,Action,Enabled,Direction,Profile
     ```
   - 修(可逆,`Enable-NetFirewallRule` 可还原):
     ```powershell
     Get-NetFirewallRule -DisplayName 'LM Studio' | Where-Object Action -eq 'Block' | Disable-NetFirewallRule
     ```
   - 预防:LM Studio(含更新版)首次监听弹 Windows 授权框时,勾「专用网络」并点「允许」——点取消=种下 Block 规则

## 三、1007 假死案卷(教训)

- 1006 晚"546s 马拉松生成带崩服务"结论**被推翻**:三发连续透传的 75s 超时指纹与今日全同,服务大概率一直活着,全是卡点 4 假象(75s=macOS 对被丢 SYN 的重试耗尽,不是服务死)
- 恢复"没成"也是误判:`schtasks /Run` 实际成功(任务返回 0、进程在跑),只是从 Mac 探活依旧被防火墙拦,看似无效
- **铁律:「服务挂了」必须过三验(端口监听/本机自测/外部分端口对照)才可下结论**;外部探不通≠服务死

## 四、坑清单

- `Get-NetFirewallRule -DisplayName x -Action y` 连用 = `AmbiguousParameterSet` 报错;先按 DisplayName 取全量再 `Where-Object Action -eq 'Block'` 过滤
- PowerShell over SSH 三层引号(zsh→cmd→PS):脚本块里的 `$_`/`$r` 过命令行必被吃掉,改用简化比较语法 `Where-Object Property -like 'value'`(零 `$`)
- Mac 探活恒带 `--noproxy '*'`;Clash TUN(198.18.x 虚拟网卡)在跑时,Mac 侧嫌疑用「nc 对照 22/3389」排除——22/3389 通而 1234 不通 ⇒ 问题在 Windows 防火墙,与 Mac 无关
- 脚本 `lmstudio-win-remote.sh` 的 doctor 按四层卡点逐项给结论:SSH 活性、Windows 本机自测、Mac 直连、规则 `LMStudio-LAN-1234` 范围与 Mac 地址比对(1221 增)、程序级 Block 枚举(1007 已合入:有启用中的 Block 规则会点名并给修复命令)
- 防火墙修复只 Disable 勿 Remove(留还原路);并行会话同时动防火墙时会互相踩(1007 实录:一分钟内四条规则被另一行动者整批禁用),动前先看规则现态
- `lms server stop` 停的只是监听,`LM Studio.exe` 进程树不退(闲置常驻,1221 实测);要清干净按 PID `Stop-Process -Id`,禁 `taskkill /F /T`(会沿进程树误杀)
- PowerShell over SSH 的输出默认走 GBK 代码页:Mac 侧 `cut`/`sed` 遇到中文会报 `Illegal byte sequence` 并把输出截断。PS 脚本首行设 `[Console]::OutputEncoding = [Text.Encoding]::UTF8`,或 Mac 侧过滤一律带 `LC_ALL=C`

## 五、装载口径(服务活着 ≠ 能出正文)

- 9B 调优装载(Windows 侧):`lms load --gpu max --parallel 1 -c 32768 -y qwen3.5-9b-uncensored-hauhaucs-aggressive`
- TTL 1h 闲置自动卸载;重装**勿走 JIT**(默认 8192 窗 → qi21 教材下结构性饿死:输入+思考链吃光预算,正文 0 字)
- 验收:`/api/v0/models` 中 9B `state=loaded` 且 `loaded_ctx=32768`(直连恢复后从 Mac:`curl --noproxy '*' -sS http://192.168.1.5:1234/api/v0/models`;直连不通时 `lmstudio-win-remote.sh status` 自动改走 SSH 本机通道)

### 思考链控制(1007 实弹定谳,raw 两轮+全链 A/B)

- **生效路:顶层 `reasoning_effort` 参数经 1234 转发生效**——`"none"`=硬关思考(模板预填空 `<think>` 块);**不发=模板默认 xhigh**(aggressive 模板 `reasoning_effort|default('xhigh')`)
- **实测量级(9B)**:小问句不发参数=124s/1803 思考 tok vs `none`=1s/0 tok;生产全链(教材+型底座+自检补发)`none`=39s 出 574 字/锚点 8/8;xhigh 全链**波动大**(思考量随机 ~1200-4600 tok/发:幸运浅思考 21s,1006 史 ~125-300s)——要确定性速度用关,要深度思考赌默认
- **无效路(勿再试)**:`chat_template_kwargs.enable_thinking:false` 被 LM Studio 层整个丢弃(52/52 无视);`/no_think` 文本尾被 aggressive finetune 无视;**`"low"` 档经 1234 无衰减**(两测 1565/1696 思考 tok)——直连 llama-server 内部口(1997,随装载漂移)曾见 low 简短思考,勿作常链
- 产线接法:[4013] MyQi21ApiPE「思考档位」下拉两档(**默认=关闭**/思考(xhigh);「低」无效已移除);手动验证=`lmstudio-win-remote.sh chat "…" 9b off`

## 六、LM Studio 生命周期(1102 裁定:按需拉起,看门狗退役)

**2026-11-02 用户终裁:LM Studio 不能由脚本周期性拉起——在用的时候,由本项目拉起来。** 1007 立的常驻保活链(看门狗每 5 分钟翻案+开机自启)整体退役:

- **已拆除(三计划任务)**:`LMStudio-Watchdog`(每 5 分钟四查四救)、`LMStudio-LAN-Server`(登录自启 `lms server start`)、`lmsapp2`(历史遗留)。远端 `.lmstudio` 内看门狗全套文件(含临时留档 `.retired-1102`)亦已于当日清空——**唯一档案=仓库 git 历史**(1007 版 `apps/build/scripts/win/lmstudio-watchdog.ps1`);部署器 `line-mode-actor-deploy.py` 每次装机主动核账删除三任务(幂等防复燃);引擎侧自愈步 `_step_watchdog` 与 actor 的 watchdog 动作同步 no-op 退役。
- **现行机制:节点按需拉起**(`my_qi21_api_pe._ensure_lm_service`):扩写开关开的 [4013] MyQi21ApiPE 执行时发前 3s 探活,不通且目标是本机 Windows → 节点内 subprocess 拉 `lms server start --bind 0.0.0.0`(≤120s 等 greeting)→ 无装载则 `lms load --gpu max --parallel 1 -c 32768 -y 9B`(≤300s,与退役看门狗同一配方)→ 复探发请求。**拉不起/非本机(云端、Mac)→跳过换目标,全挂透传三层装配(恒有输出)——不卡产线。**
- **新语义注意**:服务平时不在=**正常状态不是故障**;首次扩写要现场拉起最长 ~7 分钟(该等待进的是真实需要它的那一发)。用完不自动关——LM Studio 自身 TTL 1h 闲置自动卸载模型(显存自然还),服务进程留下次复用;**想长时间关闭随时手动关,退役后无人翻案**。
- 遗留风险(可接受):看门狗救③(防火墙程序级 Block 规则自动禁用)随之退役——Block 冒头(授权框被取消时生成,低频)时按需拉起会失败并降级透传,日志指路本档,手动 `Disable-NetFirewallRule -DisplayName 'LM Studio'` 即恢复。
- Mac/节点侧配套(1007 落地沿用):[4013] MyQi21ApiPE 发前 3s 探活+无代理 opener+透传时 ui 状态字段 `api_pe_status`(JS 把节点标红+标题警示)——服务不在且拉不起时画布一眼可辨透传
- 单测:`apps/backend/comfyui/tests/test_qi21_lm_ensure_service.py`(15 例:非本机不拉/起服务参数/env 注入 DETACHED/装载配方/超时放弃/装载超时仍放行/防火墙恰一次/快通不触发/进度载荷)
- **追加三件(1102 晚,用户令「全部做完」)**:①**image 档懒加载**——切换器 `_step_lm` 不再预载 9B(D4b 退役),LM 全关时整步零触碰零 actor 调用(连 `lms ps` 都不发——lms CLI 会把 service 进程栈拉起);9B 全权归扩写节点用时拉,实弹=image 任务 50s 出图后 LM 进程仍零;②**防火墙 Block 自愈入节点链**——拉起等 greeting 60s 未通自动 `Disable-NetFirewallRule`(退役看门狗救③配方搬入,恰一次);③**拉起进度上画布**——节点 hidden `unique_id`+`send_sync("my_lm_pull_progress")`,`my-qi21-prompt-preview.js` 的 `MY.Qi21ApiPEPullProgress` 把进度临时挂节点 title(15s 恢复);实弹 ws 收到 3 条(启动中→装载→完成)。
- **坑档(本轮血泪)**:类名是小写 i 的 `Qi21`(Q**i**21ApiPE),按 `QI21` 大写 grep 全链误诊"文件丢失",引发三轮假考古(append 被吞/去重误删/双投);验内容用正确大小写或 python bytes.count。
- **日志地图(1102 实弹验实;出问题按此查,勿拼图)**:
  | 看什么 | 文件(Windows) |
  |---|---|
  | **按需拉起全程**(启动中/等待 x/120s/60s 清防火墙/装载/退出码+stderr 尾/超时原因/完成) | `E:\IP\漫影工作室\comfyui\logs\engine.log`(引擎 stdout;grep `API扩写PE`) |
  | **扩写结果**(透传降级原因/HTTP 错/空返) | 同上 engine.log + ComfyUI history 的 `api_pe_status` |
  | **档位治理**(懒加载零触碰/切换/自愈) | `…\comfyui\logs\line-mode-YYYYMMDD.log`(双写,永不挡产线) |
  | **actor 动作**(load9b/unload/lms_ps 回执) | `C:\Users\ZBJ\.lmstudio\actor.log`(attempt_id 握手) |
  | **提示词全文**(每发装配/扩写终稿) | `…\comfyui\logs\image-prompts-YYYYMMDD.log` |
  | 拉起进度(title 提示) | 瞬态 ws 推送不落盘——同内容已 print 进 engine.log,零信息丢失 |
  | LM Studio 内部推理日志 | **不落盘**(server 以 DETACHED 起,stdout 弃)——节点侧已记"发了什么/回了什么/为何降级";要 LM 内部细节时手动前台 `lms server start` 观察(勿常驻) |

---

## 产线档位自动切换(2026-11-01,1101 自动化改版)

- **引擎身份事实与 actor 通道选型(D3)**:质询轮实查引擎曾以 SYSTEM 跑(pid 25032);1101 施工轮实查当前引擎由漫影 App 托管(`manying-studio.exe` 父进程,owner=ZBJ\ZBJ)——身份随部署形态漂移,故 LM 治理通路定为 actor 模式:引擎只发指令(原子写 `C:\Users\ZBJ\.lmstudio\line-mode-action.json` → `schtasks /Run MY-LineMode-actor` → 轮询 `line-mode-result.json`),执行件以 **ZBJ + S4U**(Service for User,无密码、不要求交互登入)计划任务跑,解无人登入触发;**attempt_id 握手协议**防旧 result 串话(每次发指令生成新 uuid,只认当前 id 的回读)。
- **lms.exe 用户级安装与 actor 部署件**:`C:\Users\ZBJ\.lmstudio\bin\lms.exe`(引擎侧 LMS_ENV 注入表把 USERPROFILE/APPDATA/LOCALAPPDATA 指向 ZBJ);部署件=`apps/build/scripts/win/line-mode-actor.ps1`(部署位 `C:\Users\ZBJ\.lmstudio\`)+计划任务 `MY-LineMode-actor`+部署脚本 `apps/build/scripts/win/line-mode-actor-deploy.py`(Mac 上跑,持 win-control-lock L2;1102 起不再部署看门狗,改为**看门狗退役核账**——三任务存在即删+远端 ps1 改名留档;S4U 注册需提升会话——未提升打印手动指引退出非零、actor 只读自检全链;幂等可重跑)。
- **看门狗档位感知补丁(F8)已于 1102 随看门狗整体退役**(脚本留档 `.retired-1102` 可考古):补装 9B 的显存让位改由「qi21 节点只在图像链执行」天然保证——视频链不用 qi21,H3 在途时扩写节点不会跑,不存在抢显存窗口;切换器经 actor 的 load9b(D4b 幂等)仍保留,与节点内按需拉起配方一致互不冲突(:2 重复实例由 lms ps 先探的幂等设计防)。
- **GET /my-nodes/line-mode 限源**:只应引擎本机环回(127.0.0.1/::1,其余 403)——远程查询须经 **ssh 隧道**(如 `ssh -L 17001:127.0.0.1:<引擎口>` 后 curl 本地);App 层展示若要直连,留待展示役放宽预案,本轮不开。
- **D1 降级语义与自愈闭环(评审#1 修)**:LM 忙(status≠idle)时切换器**立即降级零等待**——目标档位即刻到手(state=degraded,degraded_steps=[lm]+告警),LM 生成不被打断;后续同档提交在 ≤5min 限频窗外触发**轻探测**(LM 形态已被外部修好→零动作覆写 active)或**补跑治理序列**(补全被推迟的 lm/free 步)→active。队列守卫(在途渲染红线)超时 15min 同样降级——那是红线不是 LM busy。
- **/free 语义(评审#9 修)**:引擎 /free 是**全局**清模型缓存(unload_models+free_memory 无选择性),两向档位切换共用;发送前**等引擎队列完全空**(触发提交自身渲染完成后)才执行,永不落在途渲染中辙——队列 15min 不空则 free 步降级留告警等自愈补跑。
- **D5 任务边界与防乒乓(用户拍板)**:lms unload/load 动作同样仅引擎队列**完全空**时执行(替代初版方向性守卫——完全空蕴含无对向,触发提交同向任务也须跑完才动机器);反向切换最小驻留 5 分钟(MODE.switched_at 距今 <300s 的到位态反向请求拒切分毫不动,failed 态不拦)。
- **D6 worker 首任务等待(用户拍板)**:put 永不阻塞;worker(PromptQueue.get)取任务遇目标档切换中→等待完成上限 120s(每个切换窗口只等首任务一次,窗口结束复位;超时放行+`[D6]` 告警日志)。注:触发切换的首提交会让切换器(lm 步等队列空)与 worker(等切换完)互等,由 120s 超时打破——拍板接受的固定语义。
- **D7 人机互斥(用户拍板)**:切换器机器动作段(watchdog/load9b/unload,经 actor 发出时)复用 win-control 锁文件 `C:\Users\ZBJ\.win-control.json` 短临界区互斥(同 `.guard` 字节锁原语,owner=line-mode-server-*,L1/TTL 8min;等锁 60s 超时→"guard" 步降级);**持锁会话装模型/动显存前应先查 GET /my-nodes/line-mode**(CLAUDE.md 协议第 2 条已补)。
- **急停开关**:创建标记文件 `C:\Users\ZBJ\.win-line-mode.disabled` → 切换器每序列前复查即 no-op(观察模式仍在,出图不受影响);撤销=删除该文件。
- **残存竞态窗口已知代价**:卸载步(≤120s)/装载步(≤300s)窗口内对向提交,守卫复查只能收窄不能归零——装载窗口内再提交视频可能撞 OOM,实弹 G5b 记录残窗频率入验收报告。
