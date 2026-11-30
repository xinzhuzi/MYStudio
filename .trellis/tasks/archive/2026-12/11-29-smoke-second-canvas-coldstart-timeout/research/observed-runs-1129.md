# 观察器冒烟取证记录(1129 夜,第 1 轮:未跑)

> **第 3 轮(2026-11-30,run-3/v3 观察器)自 §7 起:预览请求的发起方与忙等期都定位到了具体脚本——预览=上游 ComfyUI 前端队列面板渲染任务历史;忙等期=我方 `my_nodes/web/stage-node.js` `measureNatural()` 的一次强制同步布局(判读见 §7.4–§7.6,对 §6 的更正见 §7.7,对复核员的回应见 §7.8,候选修法见 §7.10)。§7 另更正了 §6.9 第 3 条的引擎侧归因。**
> **第 2 轮实跑记录(2026-11-30)自 §6 起:run-1 复现,卡点定到「请求挂起」一环(判读见 §6.9,已证/未证见 §6.10,修法建议见 §6.13)。§1–§5 是第 1 轮(1129 夜,未跑)原文,一字未动;其中的「未跑/未定谳」只描述第 1 轮。**

> 取证员:工作流子代理「冒烟取证员」。发车窗 2026-11-29 22:37:41–23:22:41(45 分钟),记录落笔 23:28。
> **结论:未跑(ran=0,verdict=未跑)。** 窗内发车前置从未同时满足,按令未起任何实例,未跑冒烟,未动任何克隆。
> 本件只有两类内容:①前置轮询读数与归属(§1–§2);②对观察器/启动器/冒烟脚本的**静态审读**发现(§3,行号可回溯,但**均未经实跑验证**)。
> **没有任何一跑的 webview 时间线读数;AC-S1 未推进,根因仍未定谳。**

## 1. 发车前置轮询读数

原始件:`/tmp/smoke-preflight-1129.log`(仓库外;`wc -l` = 47 行 = 1 行表头 + 46 次检查,已 `cat` 读全)。
轮询器 60 秒一查,命令与任务档所列一致:`ioreg -c IOHIDSystem` 的 `HIDIdleTime` ÷ 1e9、`ps -axo pid,command | grep -c '[/]MacOS/漫影工作室'`、`sysctl -n vm.loadavg` 首数、`lsof -nP -iTCP:9466 -sTCP:LISTEN`、`git status --short -- apps/build/smoke/run-visible-workflow-smoke.mjs apps/build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs`。
轮询器启动前另手工查过一次(早于 22:37:41,命令输出无时间戳):`HIDIdleTime = 1547066666`(=1.5 秒)、漫影进程 0、load `{ 6.38 5.41 6.51 }`、9466 空、`git status` 两行 ` M`——同样不满足。

| 前置条件 | 不满足次数 / 46 | 不满足的检查点与读数(来自 `/tmp/smoke-preflight-1129.log`) |
|---|---|---|
| 键鼠空闲 ≥120 秒 | 24 / 46 | #1–#24(22:37:41–23:00:47):空闲 0–86 秒(#13=8s、#16=2s、#23=26s、#24=86s,其余 0s);#25 起 146s,到 #46 为 1410s |
| 漫影可执行进程数 = 0 | 6 / 46 | #7–#10(22:43:42–22:46:43):4 / 7 / 3 / 3 个;#26(23:02:47):5 个;#29(23:05:48):5 个 |
| 1 分钟负载 < 8 | 28 / 46 | #8–#22(22:44:43–22:58:46):12.35–122.70(峰值 **122.70** @22:49:44,#13);#26:8.83;#30:11.06;#35–#42(23:11:49–23:18:50):11.14–33.87;#44–#46(23:20:51–23:22:51):9.94 / 38.78 / 46.18 |
| 9466 口空 | 0 / 46 | 全程 free |
| 两件冒烟脚本 `git status` 无输出 | **46 / 46** | 全程 ` M apps/build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs` + ` M apps/build/smoke/run-visible-workflow-smoke.mjs` |

- 五条同时满足:**0 / 46**。
- 只差 git 这一条、其余四条全满足:8 次(#25、#27、#28、#31–#34、#43;23:01:47–23:19:50)。
- 到点复查(23:23:01):两件仍 ` M`;漫影进程 0;9466 空;HEAD=`89cbfb435`(22:40:45 的 docs 提交,与这两件无关)。

## 2. 阻塞归属(逐条有出处)

- **决定性阻塞 = 他会话「冒烟脚本泄漏」的两件在途未提交**(46/46 次均脏;来源同上日志的 `git=[…]` 列)。按令「它提交之前不起冒烟,也不用这两件的在途版」,这一条单独就足以挡住全程。
- **用户在机**:22:37:41–23:00:47 空闲 0–86 秒(来源同上)。
- **漫影实例(非本役所起)**:22:43:42–22:46:43 有 4/7/3/3 个进程;23:02:47、23:05:48 各 5 个(来源同上)。23:03:13 的 `ps` 快照(本役只读执行):`PID 55335 …/apps/release/build/mac-arm64/mac-arm64/漫影工作室.app/Contents/MacOS/漫影工作室 --remote-debugging-port=9760 --user-data-dir=…/T/mystudio-project-workf…`(etime 00:56)+ GPU 55339 + 网络 utility 55340 + 渲染 55362 / 56281(后者 etime 00:02);`lsof`:该 App 听 127.0.0.1:9760 与 :17596,`python3.1` PID 55369 听 :17595。→ 调试口是 **9760**,不是本役的 9466;是别处起的冒烟实例,本役未碰。
- **负载**:22:51:44 的 `ps -Ao … -r | head` 快照首位 `PID 37528 ffmpeg -y -hide_banner -loglevel error -i /tmp/ch001-assemble/silent.mp4 -i /tmp/ch001-assemble/audio.m4a -i /tmp/ch001-assemble/sub_001.png …`,`%CPU 1094.7`、etime 00:56、PPID 4521;同时刻 load1=44.29。→ 他处会话的成片装配 ffmpeg(多线程),非漫影进程。23:23:53 再取一次:load `{ 36.40 28.76 23.40 }`,首位 `eslint . --max-warnings 0`(PID 36911,191% CPU,etime 00:03)。**23:11–23:18 与 23:20–23:22 两段抬升没有逐次采样归因**(轮询器只记 load 数字)。
- **临时区克隆变动(均非本役所为;本役未起实例、未删未写任何克隆或目录)**:
  - `mystudio-project-workflow-run-0G3WQ7`(任务档称「特意留下的取证底座」):22:42:32 新增 `.mystudio-smoke-keep-clone`(28 字节;`ls -la -T` 读到),目录 mtime 由 20:51 变为 22:42:32。同名常量见他会话在途版冒烟脚本(工作树 `run-visible-workflow-smoke.mjs:1000` `KEEP_CLONE_MARKER_FILE`)。加标记的时刻与上面 22:43:42 起出现的漫影进程相邻——**推断**是别处在用这个克隆,哪个会话所为未核实。
  - 23:03:13 时临时区另有 `mystudio-project-workflow-run-szuPed`(23:03 建)与 `mystudio-project-workflow-run-wDvKn8`(16:03 建);约 23:24 复查**两个都已不在**。谁删的未查(本役只记录)。

## 3. 静态审读发现(未实跑;供下次发车用)

### A. 观察器 `.tmp/smoke-diag-1129/observe-second-canvas.mjs`(13535 字节,mtime 22:07)

| # | 发现 | 行号 | 对下次取证的影响 / 补救 |
|---|---|---|---|
| A1 | 摘要里 `startedAfterCreateSec`、`afterCreateSec` 是「CDP 纪元秒 − 观察器相对秒」:`startedAt: p.timestamp`(纪元秒)减 `createdAt: rel()` | :101、:116、:277、:285、:289–291;汇总器照印 `summarize-observed.mjs:25/29/33` | 这两列数字无意义(≈1.7e9),**不要引用**;用 `json.startedAt`(ISO)把请求时间戳换算成相对秒(配套脚本 `/tmp/smoke-diag-analyze-1129.mjs` 已这样处理) |
| A2 | 没记 `responseReceived` 的时刻,只记状态码/缓存/媒体类型 | :121–125 | 「首个响应」(TTFB)量不到;只能得到「发起→完成/失败」总时长,以及「结束时仍未完成的请求」清单 |
| A3 | `ps` 采样针是 `/漫影工作室.app/Contents/` | :162 | 扫不到 sidecar `python -m image_gen.main`(由 `pythonRuntimeDir` 的解释器起,`apps/frontend/electron/rendering/plugins/image_gen/image-gen-runtime-controller.ts:338-346`),也扫不到 Remotion 壳 → ps 一路「谁在忙」缺 sidecar。补救:发车时另起一个只读 `ps -Ao … -r` 采样(全表按 CPU 排序,每秒一次)作旁证 |
| A4 | 轮询与进程采样在同一循环、逐会话串行 `await`;`Runtime.evaluate` 超时 5 秒 | :79–80、:247–270 | 渲染主线程一卡,采样节奏跟着掉到 5 秒一拍;样本 `t` 是循环起点时刻,评估耗时没直接记,只能从同会话相邻样本的间隔或 `webviewPollError` 样本反推——而汇总器**不打印 PollError**。补救:读 json 时单独筛 `kind` 以 `PollError` 结尾的样本 |
| A5 | 占位层探针是全文布尔(任意 `p/div` 叶节点含「正在加载 ComfyUI 界面」) | :86–91 | 分不清首画布与第二画布的占位层,只能靠 `webviews` 数(1→2)与 `activeStage` 先后顺序推 |
| A6 | 现有验证件是**旧版观察器对 Chrome** 的产物,现版没对 Electron 验证过 | `.tmp/smoke-diag-1129/validate.log:3-6`(目标 `browser_ui` / `chrome://…`)、`validate.json` 的 cdp 样本 `ps: []`;`validate.log:11` 印 `done: sessions=undefined`,而现源码 :295 是 `sessions.size`(Map)打不出 undefined | `Target.attachToTarget` 到 `webview` 型目标、ps 针在 Electron 下的命中,都没演练过。首跑若观察器不出 json 或会话数为 0,先按「工具缺陷」上报,不要据此下结论 |
| A7 | 观察者效应:每 500ms 对每个 guest 做 `Runtime.evaluate`,并开 Page/Network/Runtime/Log | :144–146、:252–270 | 可能扰动加载时序;判读须写成「被观察的跑」 |
| A8 | `pendingAt` 定义了但没用 | :277 | 无影响,仅记录 |

### B. 启动器 `.tmp/smoke-diag-1129/run-observed-smoke.sh`

| # | 发现 | 行号 |
|---|---|---|
| B1 | 自检只拦键鼠空闲、端口、漫影进程三项;负载只回显不拦;不查冒烟脚本是否在途未提交 | :12–22 |
| B2 | 同序号重跑会先 `rm -f` 旧观察件(`run-N.json/.log/.observer.log`),冒烟日志 `/tmp/smoke-observed-N.log` 也是先 `>` 再 `>>` | :23、:28–34 |
| B3 | 观察器先起、`sleep 1` 后才起冒烟;观察器最长等 600000ms;冒烟结束后最多再等 30 秒,没退才对**观察器自身 PID**发 SIGTERM | :24–26、:36–41 |

### C. 冒烟脚本

| # | 发现 | 出处 |
|---|---|---|
| C1 | **已提交版**在 `--background` 路径不调 osascript:三处 `ensureAppIsForeground`(:1167;内部调 :1143–1152 与 :1154–1165 两个 osascript 函数)都由 `runInBackground` 把守(:1353–1356、:1436–1438、:2813–2815);`sampleFrontmostApplication` 走 `lsappinfo`(`smoke-focus.mjs:17/28`);prekill 默认 guard 支(:269–282)无 osascript,`tell application id … to quit` 只在 FORCE 支(:285–290) | `git show HEAD:apps/build/smoke/run-visible-workflow-smoke.mjs`(文件末次提交 `3292262f3`;只读副本 `/tmp/smoke-script-HEAD-1129.mjs`,sha256 前 16 位 `fe94a5102c1233f2`) |
| C2 | 冒烟日志逐行没有时间戳 | `/tmp/smoke-abnormal-exit-1129.log:4-19` 的 `[visible-run]` 行均无时刻 → 时间轴只能靠观察器相对秒 + `startedAt`(ISO)对齐 |
| C3 | **在途版**(工作树,未提交;行号随对方编辑在变,此处为 23:24 读数)新增启动清扫:`if (runRealProject) sweepStaleClonedUserDataDirs("startup sweep")`,阈值 `STALE_CLONE_MIN_AGE_HOURS = 6`——临时区里超 6 小时、无保留标记、无进程占用的克隆会被删 | 工作树 `run-visible-workflow-smoke.mjs:1242`、:1293、:1314、:1409 |
| C4 | 冒烟对第二画布的 30 秒判据 = `activeStage === 'imageWorkflow' && swapCount >= 2 && !loadingPlaceholder`;占位层由 `did-stop-loading` 后每 1.5s 探 `#comfy-ui, #graph-canvas, .comfyui-body`,探到或自 `did-stop-loading` 起 30s 让步撤层;`src` 变更另有 90s 硬兜底 | 已提交版 :2609–2631;`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx:180-199、:454-458` |

**C3 与本役纪律相抵,下次发车前必须核对**:若提交版仍带启动清扫,冒烟一起来就会删临时区里的陈旧克隆——与「禁删任何克隆或目录」冲突,须先请示再跑。现状:`0G3WQ7` 已有保留标记(22:42:32),不在清扫范围;`wDvKn8`、`szuPed` 在约 23:24 已不在,无从核对是不是被它删的。

## 4. 本役未做 / 未动

- 未起任何应用实例;9466 全程空;23:23:37 复查无本役残留进程(`ps` 查 `smoke-diag|observe-second-canvas|smoke-preflight` 无命中)。
- 未删任何克隆或目录;未写任何克隆;未改产品代码、未改观察器/启动器/汇总器;未提交、未暂存;未用 JXA/AppleScript。
- 未读取任何令牌件。
- 仓库内新建仅本件(`.gitignore:135` 忽略整个 `.trellis`,故本件在 `git status` 里不显示;**未 `git add -f`、未提交**——任务档要求提交时须先 `-f` 再核对暂存清单恰为本件);仓库外 `/tmp` 新建 4 件(都不是证据,是工具与原始件):
  - `/tmp/smoke-preflight-1129.log` —— 前置轮询原始件(§1 的全部读数出处)
  - `/tmp/smoke-script-HEAD-1129.mjs` —— 已提交版冒烟脚本的只读副本
  - `/tmp/smoke-diag-analyze-1129.mjs` —— 观察器 json 展开脚本;**只在 `validate.json`(Chrome 验证件)上试跑过**,对真跑的 json 还没用过
  - `/tmp/smoke-diag-mask-1129.py` —— 读日志时给疑似令牌打码的过滤器(只用合成样例试过)

## 5. 下次发车检查单

1. 先确认「冒烟脚本泄漏」会话已提交两件(`git status --short -- 两件` 无输出);再对**提交版**核对 §3-C1(后台路径无 osascript)与 §3-C3(启动清扫是否还在、会不会删现存克隆)。
2. 发车前把 §1 的五条各查一遍;观察器与启动器自身只拦其中三条(§3-B1),负载与 git 两条靠人把关。
3. 起冒烟的同时另起只读 `ps -Ao pid,ppid,pcpu,cputime,rss,command -r` 采样(补 §3-A3/A4 的缺口),按自起 PID 收。
4. 读数时不要引用摘要里的 `startedAfterCreateSec` / `afterCreateSec`(§3-A1);请求时间戳用 `startedAt` 换算;单独筛 `PollError` 样本。
5. 观察器若不出 json、会话数为 0 或 webview 目标挂不上,按 §3-A6 记为工具缺陷并上报,不硬凑结论。

---

## 6. 第 2 轮(2026-11-30):run-1 实跑复现,卡点定到「请求挂起」一环

> 取证员:同一子代理的接续实例(落笔 2026-11-30 07:55)。**结论:定谳(卡在哪一环)。** 第二块画布不是饿死、不是崩溃、也不是宿主没给 `src`,而是**空等引擎把它页面的字节送来**:首画布加载后约 4 秒进入一段 20–35 秒的「忙等期」(主线程 JS 长任务,同时一次性发出 12–21 个 `/api/view?….mp4` 预览请求且不再消费),期间**引擎对静态文件的响应停摆**;第二画布恰在风暴开始后 1.2 秒挂载,页面响应头已到、其后 34 秒没有任何页面字节可解析,渲染进程 0 CPU 干等到冒烟 30 秒判负。**未证**:引擎侧停摆的内部机理、首画布忙等期里 JS 在做什么、发预览请求的具体代码(§6.10)。
> 本节每条读数后括注来源文件。相对秒一律以观察器 `startedAt`=2026-11-29T16:02:26.460Z(本地 00:02:26.460)为 0 点,下文写作 `+秒`。原始 json 留在 `.tmp/smoke-diag-1129/` 与 `/tmp/`,不进任务目录。

### 6.0 本轮经过与归属

| 项 | 读数 | 来源 |
|---|---|---|
| 发车前置(接续实例首次自查,07:23:11) | 键鼠空闲 247.5 s;漫影可执行进程 0;load1 6.36;9466 空;两件冒烟脚本 `git status --short` 无输出 | 本会话命令输出 |
| **盘上现状与指令不符** | 指令写「新建」本件并跑第 1 跑;实际本件已存在(第 1 轮,11-29 23:29),`.tmp/smoke-diag-1129/` 已有 `run-1.*`(11-30 00:02–00:04)与 `run-2.*`(07:21–07:22) | `ls -la` / `stat` |
| run-1 的发车 | 前置轮询 00:00:25 load1=21.72、00:01:26 10.81(不满足)→ 00:02:26 六查全满足(idle 3785 s、漫影进程 0、load1 6.05、端口空、git 干净、HEAD `db57f1add`) | `/tmp/smoke-preflight-1129-r2.log` 第 1–3 行 |
| run-2 的发车与中断 | 07:21:25 前置满足(idle 141 s、load1 5.10)→ 冒烟 `start 07:21:28`;最后一条阶段行是 `stage storyboard start 分镜视频生成`,随后 `received SIGTERM; terminating the smoke app before exit`(pid=87431),克隆 f10SSP 自删,日志末行后 07:22:50;**没走到详情腿** | 同上第 6–9 行;`/tmp/smoke-observed-2.log`(22 行) |
| 谁发的 SIGTERM | **未查明**。可排除用户键鼠:07:19:25 起三次前置的 idle 读数(21/81/141)与 07:23:11 的 247.5 s 指向最后一次输入恒在 07:19:04;采样器、两个观察器、启动器、冒烟在 07:22:45–50 同停 | 前置日志;各件 mtime |
| **接续实例的决定** | ①**未起任何实例**:run-1 已复现(`ready=false`),按令「一跑即可」,并守 R3 跑数最少;②不重用序号 1/2(启动器会 `rm -f` 旧观察件),现有 `run-1.*`、`run-2.*` 一件未动;③本件**追加**而非新建覆盖(第 1 轮 §1–§5 原文未改) | — |

### 6.1 run-1 冒烟本体(00:02:27 → 00:04:47,exit=1)

| 读数 | 值 | 来源 |
|---|---|---|
| `ok` | **false** | `/tmp/smoke-observed-1-report.json` 顶层 `ok`;`/tmp/smoke-observed-1.log:619` `exit=1` |
| 六阶段 | 全 `ready=true`(manuals/novel/script/assets/storyboard/workbench,`storyboards=19 videoCandidates=7`) | 冒烟日志 :8–:19(620 行已读全) |
| `storyboardImageWorkflowDetail` | `ready:false`;`reason`=`storyboard image workflow canvas did not satisfy the 1120 comfy-canvas contract in time`;`canvasSwapCount:2`;`activeStage:imageWorkflow`;`workflowId=sb-chapter-001-001`;`bodyText`=「正在加载 ComfyUI 界面…连接引擎冷启动约 20-30 秒,界面就绪后自动进入…」 | 报告 `result.storyboardImageWorkflowDetail`;冒烟日志 :505–:518 |
| `derivativeImageWorkflowDetail` | `ready:true`(`canvasSwapCount:2`);其下 `storyboardPaletteImages.ready:false`(`sectionFound:false`) | 报告;冒烟日志 :519–:543 |
| 其余 | `runtimeProblems:[]`、`failedStages:[]`、`runtimeStaleReference404s:24`、`runtimeCdnOfflineFailures:0`、`trackDurationDriftSeconds:25.4` | 报告 |
| 克隆与收摊 | 克隆 `mystudio-project-workflow-run-zSBkTd`;`terminated smoke app: pid=49209`;令牌件与 Chromium 缓存已抹;`clone removed at exit`;留证 `logs=/tmp/smoke-observed-1-report.json.logs` | 冒烟日志 :614–:618 |
| App 自身诊断(45 行已读全) | 唯一的 `Renderer process gone` 是 `{reason:killed, exitCode:15}` @00:04:44.596=收摊信号;**无 webview 崩溃或加载失败记录**;另有 `Asset batch-match failed: spawn E2BIG` 与 TTS `17593/health fetch failed`=PRD 已记的无关既有报错 | `…report.json.logs/diagnostics/diagnostics-2026-11-29.jsonl` |
| sidecar(301 行已读全) | 全部 200,退出码 0;`POST /comfy/bridge/reference`×83(:14–:96);`GET /comfy/engine/probe?url=http%3A%2F%2F192.168.0.101%3A17000`×9(:12、107、148、159、169、202、265、280、281)=每次挂画布 1 次,无 10 秒重探;详情腿次序=`POST /comfy/bridge/actions`(:172)→16 次 `GET /comfy/bridge/actions`(:173–187)→`POST /comfy/bridge/actions/ack`(:193)→探活(:202) | `…report.json.logs/sidecars/image-gen-20261130-000248.log` |
| 启动清扫 | `stale clone sweep (startup sweep): scanned=1 removed=0 kept=0 skipped=1 skipped=[…0G3WQ7: recent (79 min old)]` | 冒烟日志 :2 |
| 观察器窗口 | 2026-11-29T16:02:26.460Z → 16:04:48.983Z;`sessions=9 events=184 samples=812` | `run-1.log:184–185`;`run-1.json` 顶层 |
| 任务指定汇总器(本会话原样执行) | `node .tmp/smoke-diag-1129/summarize-observed.mjs .tmp/smoke-diag-1129/run-1.json` → exit 0、499 行,已读全;与启动器留档 `run-1.launcher.log` 的「观察器时间线」段 `diff -q` 逐字一致(该文件 510 行=11 行头+这 499 行) | `/tmp/smoke-diag-r3-summarizer-run1.out`(本会话输出的落盘) |

### 6.2 会话总表(本 App 的 webview guest 在浏览器端点上是 `page` 型目标)

来源:`run-1.json` 的 `summary[]`、`events[]`、`requests{}`,及按样本逐条统计。

| 会话 | 出现时机(按阶段行与宿主 `activeStage` 推) | 创建 | 销毁 | 存活 | 请求数 | `evaluate` 超时 | 渲染进程 | 结局 |
|---|---|---|---|---|---|---|---|---|
| C374… | 宿主窗口页(file://) | +21.896 | +138.197 | 116.3 s | 517 | 0 | 49298 | 收摊 |
| 9F50… | 启动时首画布(activeStage=storyboard) | +31.763 | +36.843 | 5.08 s | 945 | 0 | 49976 | 点「风格与导演」后 1.2 s 卸载,63 条在途 |
| 4254… | 「风格与导演」点开后 6.1 s 挂载(界面角色未核) | +41.708 | +69.765 | 28.06 s | 1414 | **4** | 51404 | +49.13 预览风暴→忙等期,17 条在途(§6.6) |
| BC96… | 分镜阶段画布 | +71.139 | +75.058 | 3.92 s | 1202 | 0 | 55128 | 4 s 即卸载,11 条在途 |
| F320… | 视频工作台画布 | +76.193 | +80.178 | 3.99 s | 900 | 0 | 56016 | 4 s 即卸载,175 条在途 |
| **2F39…** | **详情腿首画布**(冒烟先再点一次分镜阶段) | +81.309 | +120.774 | 39.47 s | 1424 | **7** | **56399** | +85.60 预览风暴→忙等期到死,20 条在途(§6.5) |
| **71AD…** | **详情腿第二画布**(分镜图工作流详情) | +86.803 | +120.775 | 33.97 s | **0** | **0** | **57450** | **空等 34 s,未就绪**(§6.4) |
| 9DE7… | 衍生腿画布之一 | +126.445 | +138.133 | 11.69 s | 1206 | 1(收摊) | 61050/61053(未分) | 就绪 |
| 2556… | 衍生腿画布之一 | +126.464 | +138.132 | 11.67 s | 1432 | 0 | 61050/61053(未分) | 就绪;收摊时 `Inspector.targetCrashed`(+138.023)=SIGTERM |

- 「在途」=webview 被卸载时仍未完成的请求数(`stillPendingAtEnd`);存活 4–5 s 的那几个是「还在加载就被换掉」,不是挂死。
- 渲染进程归属:按 `SystemInfo.getProcessInfo` 里各渲染进程首次/末次出现的时刻与 guest 存活期对上(逐一吻合);PRD 未排除项「两块同源 guest 是否共用渲染进程」就此有答:**不共用**(56399 与 57450)。
- 汇总器「各 guest 的 #comfy-ui 出现时刻」一节为空、九个会话全印「未出现」——是观察器缺陷(§6.11),不是没就绪:衍生腿两画布的宿主占位层确实撤了(§6.3)。

### 6.3 详情腿时间线(墙钟=0 点+相对秒)

| 相对秒 | 墙钟 | 事件 | 来源 |
|---|---|---|---|
| +68.457 | 00:03:34.917 | `stage assets ready` / `stage storyboard start` | 诊断日志第 22–23 行 |
| +73.821 | 00:03:40.281 | `stage storyboard ready` / `stage workbench start` | 诊断日志第 26–27 行 |
| +78.973 | 00:03:45.433 | `stage workbench ready`(六阶段走完) | 诊断日志第 30 行 |
| +80.580 | — | 宿主页:`webviews=0 activeStage=storyboard` | `run-1.json` 宿主会话样本 |
| **+81.309** | **00:03:47.769** | **首画布 2F39 目标创建**(冒烟 `clickStage({id:'storyboard'})`) | `run-1.log:69`;冒烟脚本 HEAD :2836 |
| +81.374…+83.519 | — | 宿主占位层「正在加载 ComfyUI 界面」在;`webviews=1` | 宿主会话样本 |
| +84.073 | 00:03:50.533 | 首画布占位层撤(挂上后 2.76 s) | 宿主会话样本 |
| **+85.198** | **00:03:51.658** | 宿主 `comfyAction.dispatch kind=open-shot-image itemId=1` | 诊断日志第 33 行 |
| **+85.598 / +85.665** | **00:03:52.058 / :52.125** | **首画布发出 mp4 预览请求:类型 `Image`×9、`Media`×12**(按请求类型推为 `<img>`/`<video>` 元素);同窗另有 Fetch 2、Script 2 正常完成,字体 3 个里 2 个完成、1 个连响应头都没有 | `run-1.json` `requests[2F39…]` |
| +85.672 | — | 首画布首次 `Runtime.evaluate` 5 秒超时(此后连 7 次,直到死) | `run-1.json` 样本 |
| +85.910 | 00:03:52.370 | **全 App 最后一次引擎请求完成**(`2F39 … /api/node_replacements`),此后 40.58 秒零完成(§6.6) | `run-1.json` 全会话请求 |
| **+86.803** | **00:03:53.263** | **第二画布 71AD 目标创建**(风暴开始后 1.20 s) | `run-1.log:106–111` |
| +86.858 / +86.859 | 00:03:53.318 | 71AD 已有 `origin=http://192.168.0.101:17000` 的执行上下文;观察器挂上 | `run-1.log:109–111` |
| +91.303…+117.064 | 00:03:57.763…00:04:23.524 | 宿主页 6 次采样全为 `overlay=true webviews=2 activeStage=imageWorkflow`(采样间隔被首画布的超时拖到 5.15 s) | 宿主会话样本 |
| +120.774 / +120.775 | 00:04:27.234 | 首画布、第二画布同刻销毁——30 秒预算已过(判负),冒烟转去衍生腿、点资产阶段时卸载 | `run-1.log:132–133`;冒烟脚本 HEAD :2930–2952 |
| +122.217 | 00:04:28.677 | 宿主页 `webviews=0 activeStage=assets`(衍生腿开始) | 宿主会话样本 |
| +126.445 / +126.464 | 00:04:32.903 | 衍生腿两画布同时挂上 | `run-1.log:145–163` |
| +135.3 | 00:04:41.760 | 衍生腿占位层撤(挂上后 8.9 s)→ `derivativeImageWorkflowDetail.ready=true` | 宿主会话样本 |
| +138.023 / +138.133 | 00:04:44.483 | `Inspector.targetCrashed`×2=收摊信号(`Renderer process gone {killed,15}` @00:04:44.596) | `run-1.log:179–182`;诊断日志第 40 行 |

- 冒烟详情腿的构造(HEAD `apps/build/smoke/run-visible-workflow-smoke.mjs`)::2836 先再点一次分镜阶段;:2861–2865 派发 `open-shot-image`;:2924–2929 注释写明契约=「阶段切到 imageWorkflow、**双画布 swap(storyboard forceMount+imageWorkflow 按需)挂上**、加载占位消失」;:2930–2942 `waitFor(…, 30_000)`。即**两块画布叠挂是设计如此**,第二块恒在首块加载后数秒内挂上。
- 宿主占位层机制(未改,核过):`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx:180-199`——`did-start-loading` 起层,`did-stop-loading` 后每 1.5 s 探 `#comfy-ui, #graph-canvas, .comfyui-body`,探到或 30 s 让步撤层。第二画布的加载始终没停(无 `frameStoppedLoading`),所以连「30 s 让步撤层」的计时都没起步。

### 6.4 第二画布(71AD / 渲染进程 57450)的直接读数——在等,不在忙

| 读数 | 值 | 来源 |
|---|---|---|
| 目标创建→销毁 | +86.803 → +120.775,共 33.97 s;期间 `#comfy-ui` 从未出现(冒烟 `bodyText` 收摊时仍是占位文案) | `run-1.json`;冒烟日志 :505–:518 |
| **渲染进程 CPU** | `SystemInfo.getProcessInfo` 6 个样本(+91.30、+96.45、+101.61、+106.76、+111.91、+117.06)cpuTime **恒为 0.06 s**(25.76 s 增量 0.00 s=0%);`ps` 前 25 名里只在出生那一秒出现过(+86.5 s,17%/83 MB),此后 33 s 再没进过榜 | `run-1.json` 样本;`run-1.ps.log` 第 81 行起 |
| **主线程可响应** | 观察器对它发的 `Runtime.evaluate` **6 次全部返回、0 次超时**(每圈其余开销 ≤0.15 s) | `run-1.json` 会话 71AD 的样本(6 条 hostPoll,0 条超时) |
| **零网络事件** | 挂上(+86.859)之后 33.9 s 内 **0 条 `requestWillBeSent`、0 条响应、0 条完成/失败**;别的 guest 挂上后 10 ms 内就有首批请求、0.10–0.25 s 内有 `frameStoppedLoading` | `run-1.json` `requests[71AD…]`(空);`run-1.log` |
| **加载从未停** | 33.9 s 内没有任何 Page 加载事件(`frameStartedLoading`/`frameStoppedLoading` 都没有);其余每个 guest 都有 3 条 `frameStoppedLoading`,首条在挂上后 0.10–0.25 s | `run-1.log:106–133` 及全文计数 |
| 崩溃 | 无(`crashed:false`;`Inspector.targetCrashed` 只在收摊) | `run-1.json` `summary[]`;`run-1.log` |
| 导航已开始 | 创建后 55 ms 即有引擎源的执行上下文 → 主文档响应头已到、页面已提交 | `run-1.log:109–110` |
| 占位层 | 宿主页 6/6 次采样 `overlay=true`;自挂上到销毁约 33.97 s(按挂卸时刻夹逼估) | 宿主会话样本 |

### 6.5 同窗首画布(2F39 / 渲染进程 56399)的直接读数——在忙,不消费

| 读数 | 值 | 来源 |
|---|---|---|
| 最后一次正常应答 | +85.126(此前 8 次采样 0.5 s 一拍全回) | `run-1.json` 会话 2F39 样本 |
| **预览风暴** | +85.598 `Image`×9、+85.665 `Media`×12,全是 `GET /api/view?filename=….mp4&type=output&subfolder=video\漫影\chapter-001\sb-chapter-001-014…019`;文件名 `ambient_0000X_.mp4`、`full_0000X_.mp4`、`ambient-p1_0000X_.mp4`、`full-p1_0000X_.mp4`;其中 9 个 mp4 的请求类型是 `Image`(即以 `<img>` 发出,按类型推) | `run-1.json` `requests[2F39…]` |
| 风暴里 28 条引擎请求的结局 | 完成 12(Fetch 2、Script 2、Font 2、Image 6);**3 条 Image 有响应头(200)正文没完**;**12 条 Media 与 1 条 `fonts/materialdesignicons-webfont.woff2` 连响应头都没有** | 同上 |
| 死时在途 | 20 条:上面 16 条(挂了 35.1–35.2 s)+ `blob:` Script 2(37.1 s)+ `api.comfy.org` XHR 2(37.3 / 35.2 s) | 同上 `stillPendingAtEnd` |
| **主线程不应答** | `Runtime.evaluate` 连续 **7 次 5 秒超时**(+85.672、+91.303、+96.453、+101.607、+106.759、+111.911、+117.064),到死没恢复 | `run-1.json` 会话 2F39 的 33 条 pagePollError |
| **CPU 与内存** | cpuTime:+84.79 的 1.57 s → +91.30 的 7.96 s(6.51 s 里 +6.39 s=**98%**)→ 此后每 5.15 s 稳增 3.4 s(**65–66%**)直到 +117.06 的 24.89 s;`ps`:+85.5 189%、+86.5 145%、+88.5 起 63–66% 平稳到 +119.5,**RSS 1600 MB → 3119 MB(31 s +1519 MB≈49 MB/s)** | `run-1.json` 样本;`run-1.ps.log` 第 80–111 行 |

同样的签名在 run-1 里更早还出现过一次,只是当时没有第二块画布可拖累:

| 读数 | 4254 | 2F39 |
|---|---|---|
| 画布挂上 | +41.708 | +81.309 |
| 预览风暴 | +49.133 `Image`×6、+49.222 `Media`×6(**12 条全没完成**:6 Image 无头、4 Media 有 206 头正文没完、2 Media 无头) | +85.598 / +85.665(21 条,15 条没完成) |
| 风暴距挂上 | 7.4 s | 4.3 s |
| 最后一次正常应答 → 首次超时 | +49.169 → +49.714 | +85.126 → +85.672 |
| evaluate 超时次数 | 4 | 7 |
| 引擎完成空窗 | +49.404 → +71.159(21.76 s) | +85.910 → +126.493(40.58 s) |
| 空窗怎么结束 | 画布 +69.765 被卸载,下一块 +71.159 起正常加载 | 画布 +120.774 被卸载,衍生腿 +126.493 起正常加载 |
| 渲染进程 CPU(cdp cpuTime 增量折算;风暴之后) | 95% → 68% → 66% | 98% → 平稳 65–66% |
| 渲染进程 CPU(ps 前 25 名内读数)与 RSS | 10–154%;288 → 2147 MB | 13–189%;111 → 3119 MB |

(来源同上两张表。4254 的 cpuTime:+46.88→+49.17 这 2.29 秒里 +3.36 秒=146.5%,+49.17→+54.82 +5.38 秒=95.2%,其后 68.4%、66.0%。)

### 6.6 「引擎完成空窗」——全 App 对引擎零完成的时段

把九个会话所有指向 `192.168.0.101:17000` 的请求按完成时刻排开,全跑只有三段 >3 秒的空窗(来源:`run-1.json` `requests{}` 全量):

| 空窗 | 时长 | 前后 | 性质 |
|---|---|---|---|
| +36.757 → +41.661 | 4.90 s | 9F50 卸载后、4254 挂上前 | 没有画布在加载,正常安静 |
| **+49.404 → +71.159** | **21.76 s** | 4254 风暴后 0.27 s 起,到它被卸载 | 挂死窗(当时无第二画布,无人受害) |
| **+85.910 → +126.493** | **40.58 s** | 2F39 风暴后 0.31 s 起,到衍生腿挂上 | 挂死窗;**第二画布的一生(+86.803→+120.775)整个落在里面** |

- 宿主窗口页(C374)全程不直接连引擎(它的 517 条请求去 sidecar 287、art_skills 60、project-file 41、file 90、data 33、unpkg 6);它每 5 秒一轮的 sidecar 轮询在窗内照常返回(+86…+121 共 65 条,全去 sidecar,无一在途,单条 0.4–14.3 ms;`run-1.json` `requests[C374…]`)——说明卡的是「引擎的 HTTP 应答」,不是 App 主进程或 sidecar。
- 引擎主文档是 `Cache-Control: no-store`(`/tmp/smoke-diag-1129-r2-index.headers`,`Server: Python/3.12 aiohttp/3.14.5`,`Content-Length: 19885`)——每次挂画布都得向引擎现取,取不到就是白等。

### 6.7 那 40 秒里谁在忙(cdp 与 ps 两路)

来源:`run-1.json` 的 `SystemInfo.getProcessInfo` 相邻样本 cpuTime 增量 ÷ 时间(56 个样本 0 失败),与 `run-1.ps.log`(132 行全解析、0 坏行、每行 25 个进程、1–2 s 一拍;键鼠空闲 3785→3928 s 单调递增,load1 4.76–7.14)。

| 时段 | 主进程 49209 | GPU 49229 | 网络服务 49230 | 宿主渲染 49298 | 首画布渲染 56399 | 第二画布渲染 57450 |
|---|---|---|---|---|---|---|
| +84.79 → +91.30 | 13.6% | 14.6% | — | 47.5% | **98.1%** | (样本里尚未出现) |
| +91.30 → +96.45 | 1.6% | 16.5% | ≈0.2% | 22.0% | 65.8% | **0.0%** |
| +96.45 → +101.61 | 1.0% | 15.7% | ≈0.2% | 11.7% | 65.4% | **0.0%** |
| +101.61 → +106.76 | 1.7% | 15.5% | ≈0.2% | 21.5% | 65.9% | **0.0%** |
| +106.76 → +111.91 | 1.5% | 16.3% | ≈0.2% | 12.6% | 66.2% | **0.0%** |
| +111.91 → +117.06 | 0.9% | 15.4% | ≈0.2% | 20.8% | 65.3% | **0.0%** |
| +117.06 → +122.22 | 4.0% | 6.5% | — | 85.1% | (已卸载) | — |

- 网络服务一行:cpuTime +91.30 的 3.54 s → +117.06 的 3.58 s,25.76 s 共 +0.04 s。
- `ps` 侧 +80…+122 各进程均摊 CPU:App 之外最忙的是 WindowServer 40.1%、fontd 30.0%、他会话的 Chrome for Testing(Playwright,三个进程)27.2% / 19.4% / 10.8%、Chrome 16.4% / 15.9%、mds_stores 11.1%;没有 ffmpeg;sidecar python 49302 在榜读数 ≤4%;load1 在 +86.5…+120.5 为 5.02–6.61。
- 宿主渲染进程 RSS:+76.5…+123.5 在 4833–7349 MB 之间(其中 +76.5…+95.5 为 6.6–7.3 GB,+106.5…+118.5 为 4.8–5.0 GB,+119.5 起回升到 5.5–6.8 GB)——只作观察记录,未定其影响。
- 所以「谁在忙、谁在等」:忙的是首画布渲染进程(平稳 2/3 个核、内存线性涨)和宿主渲染进程(1/5 个核);等的是第二画布渲染进程(整段 0 CPU)。主进程、网络服务、GPU、整机都有余量,**不是进程饿死**。

### 6.8 旁证:被中断的 run-2 里的独立引擎探针(不计入判负跑,只作佐证)

run-2 没走到详情腿,不能当复现跑;但它带的 `engine-probe.sh`(每秒用 curl **直连**引擎各发一次 `GET /` 与 `GET /system_stats`,`-m 10`)恰好拍到了同一现象在引擎侧的样子。来源:`.tmp/smoke-diag-1129/run-2.engine-probe.log`(161 行全解析)、`run-2-v2.log`、`run-2.ps.log`。

| 读数 | 值 |
|---|---|
| 样本 | `GET /` 81 次、`GET /system_stats` 80 次;07:21:25 → 07:22:46;connect 3.4–8.8 ms=直连 |
| 正常期 | `GET /` 总耗时 0.01–0.04 s、正文 19885 字节;`/system_stats` 0.009–0.026 s |
| 两次小顿 | 07:22:02(1.34 s / 1.03 s)、07:22:13(0.84 s / 0.84 s)——都落在两块 guest 挂上(07:22:01.7、07:22:12.5)后不到一秒、上千请求齐发之时 |
| **停摆期** | **07:22:20.843 起连续 15 次 `GET /`:响应头 8–16 ms 就到,正文 10.00–10.01 s 仍不到(curl rc=28)**;同刻 `/system_stats` 始终 9–15 ms |
| **齐放** | 07:22:35.963–07:22:45.036 起的 10 次 `GET /` 正文**全在 07:22:45.282–45.323 这 41 ms 内到手**(各等了 9.30→0.28 s);07:22:46 复常 0.019 s |
| 与 guest 的对齐 | 该窗内唯一 guest(#4043,渲染进程 89399)07:22:12.503 挂上、07:22:15.659 `#comfy-ui` 出现(3.16 s)、约 07:22:21.4 起 `evaluate` 不应答(按 1.5 秒超时连 6 次倒推,±1 秒)、07:22:25.39 触发冻结取证、**07:22:45.262 销毁**——齐放时刻与销毁时刻相差 ≤60 ms |
| 同一签名 | 89399 在 07:22:24–07:22:44 CPU 大体 59–71%(两拍 50%、80%)、**RSS 1452 → 2241 MB(+39 MB/s)**;主线程 1277/1277 个采样点全在 JIT 的 JS 里(`run-2-v2.freeze-4043.sample.txt`),叶帧集中在字符串哈希/比较、`v8::RegExp::New`、`RFC3986Parser.validate`(URL 字符串运算),不是视频解码,也不是网络等待 |

(墙钟换算:v2 观察器 0 点取 `07:21:27.582`,由采样件自带的 `Date/Time: 07:22:25.388` 减日志 `+57.806s` 反推。)

### 6.9 判读

1. **第二画布卡在「请求挂起」这一环**:它的页面响应头到了(已提交)、其后 34 秒没有任何页面字节可解析,渲染进程无事可做(0 CPU、可应答、零请求、加载不停)。不是饿死(它 0 CPU,主进程/网络服务/整机都有余量),不是崩溃(无崩溃事件),不是宿主没给 `src`(每次挂画布恰一次探活、无重探,且 guest 创建后 55 ms 已有引擎源上下文=导航已开始),也不是占位层逻辑卡住(加载没停,撤层计时根本没起)。
2. **它等的东西被谁挡住**:它挂上时,同网络上下文、同引擎主机的首画布刚在 1.2 秒前发出 21 个 mp4 预览请求并随即停止消费;从风暴后 0.3 秒起,整个 App 对引擎的请求零完成,首画布自己的字体请求也连响应头都没有。run-1 里同样的「风暴→引擎完成空窗」先后出现两次(21.76 s、40.58 s),两次都只在发风暴的那块画布被卸载时才结束。
3. **停摆在引擎一侧,不只在本机网络栈里**:run-2 的独立 curl(不经 App、不经代理)在同类窗口里量到 `GET /` 响应头 10 ms、正文 24 秒不到,而 `/system_stats` 照常 13 ms;所有被扣住的正文在 guest 被销毁的同一刻齐放。本机侧解释(连接数上限、背压)管不到 curl 的直连。
4. **为什么时过时不过**:挂第二画布的时刻落在不落在「首画布忙等期」里。run-1 的衍生腿在忙等期外挂(+126.4),8.9 s 就绪;run-2 的第二块 guest 挂上时无别的画布在忙,3.16 s 就绪;run-1 的详情腿挂上时首画布已进忙等期 1.2 秒,34 秒未就绪。冒烟详情腿恒在首画布加载后数秒内挂第二块(§6.3),正好撞这个窗,所以间歇。
5. 回到任务档的问法:那 30 秒里,第二块 webview 卡在「**等引擎把它页面的字节送来**」;第一块 webview 则在一段加载后自动进入的主线程长任务里,不消费自己刚发出的 mp4 预览;引擎在这段期间送不出静态文件。

### 6.10 已证 / 未证

**已证(一手读数,可回溯到 §6.1–§6.8 的来源文件)**

- 第二画布:渲染进程 0 CPU、主线程可应答、零请求、加载不停、无崩溃;挂上 33.97 s 未就绪;占位层全程在。
- 首画布:挂上 4.3 s 后发出 21 个 mp4 预览请求(+1 字体),16 个到死没完;同一时刻起主线程连续 7 次 5 秒不应答;CPU 平稳 65–66%、RSS +49 MB/s;更早的 4254 同型(12 个全没完、4 次不应答)。
- 全 App 对引擎的完成空窗两段,各起于风暴后 0.27/0.31 秒,各止于发风暴的画布被卸载。
- 引擎侧(run-2 独立探针):`GET /` 头 10 ms、正文 24 秒不到,`/system_stats` 13 ms,齐放时刻=guest 销毁时刻。
- 排除:进程饿死(§6.7 读数)、崩溃(§6.1 诊断、§6.4)、宿主探活/`src` 闸门(§6.1 sidecar、§6.4)、占位层逻辑(§6.3)、两块 guest 共用渲染进程(§6.2)。

**未证(不得当结论用)**

- **引擎为什么送不出静态文件**:只在引擎主机外量到现象。候选机理(未验):静态文件发送通道被在途的 mp4 传输占住而排队(线程池或锁),guest 断开即齐放;本机侧连接数上限/背压是不是也有份,run-1 没有独立探针,单凭 run-1 分不开。引擎是上游 ComfyUI(`Server: Python/3.12 aiohttp/3.14.5`),本仓规矩零改本体。
- **首画布忙等期里 JS 在做什么**:只有 OS 级采样,栈在 JIT 代码里解析不出函数名;能说的只有「主线程在跑 JS、做大量字符串/URL 运算、内存线性涨」。
- **谁发出的 12–21 个 mp4 预览请求**:`/api/view?` 这种写法在仓内 `my_nodes/web` 的 HEAD 里没有生成处(那边都是 `/view?`);同写法见于工作流 JSON 里存下的节点属性 URL。引擎端装了什么前端扩展、当次加载的图里有什么节点,仓里查不到(克隆已自删,引擎是远端)。mp4 进 `<img>` 本身就不对,是确定要修的点。
- **第二画布等的是主文档正文,还是主文档之后的第一个静态资源**:v1 观察器看不到挂上之前发出的请求(§6.11),分不清;两者同属「引擎静态响应送不到」。
- run-2 的 SIGTERM 发信方。
- PRD 跑 2 的 `Renderer process gone {crashed, exitCode:5}`(派发后 40 s)与本役读到的「首画布渲染进程内存线性涨」是否同源,未核(本役两跑无崩溃)。

### 6.11 工具缺陷与补救(如实上报)

| # | 缺陷 | 证据 | 补救 |
|---|---|---|---|
| T1 | **v1 观察器对 guest 就绪探针全盲**:把一切 `page` 型目标当宿主页,只跑宿主探针;而本 App 的 guest 恰是 `page` 型 | `observe-second-canvas.mjs:227-235、256-258`;汇总输出九个会话全印「#comfy-ui 出现=未出现」,含确已就绪的衍生腿 | 用 v2(`observe-second-canvas-v2.mjs`:按执行上下文 origin 分 host/guest)。v2 在 run-2 里对 Electron 实挂成功(分角色、量到 3.53 s / 3.16 s、冻结取证触发);其「主文档 responseEnd=0」探针还没在复现跑上过手 |
| T2 | **挂上之前发出的请求看不见**,其后到达的响应/完成事件因「找不到请求记录」被丢 | `observe-second-canvas.mjs:115-143`;71AD 会话请求数=0 | v2 已改懒建记录;复现跑须带上 |
| T3 | 逐会话串行 `await`、单次 evaluate 超时 5 秒:一个 guest 不应答,整圈采样掉到 5.15 秒一拍;样本 `t` 是圈起点时刻 | `:79、246-272`;§6.3 的宿主采样间隔 | v2 改并发+1.5 秒超时并记 `tDone` |
| T4 | 不摘除已销毁的会话,289 条 PollError 里 262 条是 `Session with given id not found` 的噪音 | `run-1.json` 样本统计 | 读数时先剔;v2 已标 `gone` |
| T5 | 汇总器每 5 秒桶只印前 4 个进程(把 0% 的 57450 挤掉)、把 guest 页的宿主探针行与宿主页的行交错印、不印 PollError;`startedAfterCreateSec/afterCreateSec` 两列无意义(第 1 轮 §3-A1 已记,本轮复现:印成 +139321.12s) | `summarize-observed.mjs:25-33、72-103`;`run-1.launcher.log` | 别引用这两列;请求时刻用 `startedAt` 换算(本节用九会话首请求时刻的中位偏移 −139286.609 s,离散 85 ms);PollError 单独筛 |
| T6 | **`tcp-sampler.sh` 在 run-2 全程零命中,不可用**:80 行全是 `n=1 =1 maxRecvQ=0 maxSendQ=0`、详情段只有三个斜杠(空表经脚本处理后就是这副样子);同窗 curl 直连挂着 10 秒一条却一条没拍到 | `run-2.tcp.log` 80 行;§6.8 connect 读数;同一脚本本会话对 127.0.0.1:7897 试跑 3 秒正常(41–42 条) | 零命中原因未查明(疑前实例会话的环境差异);复现跑别靠它,或先改用 `lsof -nP -iTCP@192.168.0.101:17000` 并验它能拍到自己起的连接 |
| T7 | **前台跑会被超时掐断**:前实例的 run-2 起跑约 78 秒后整树同停(与工具调用默认 120 秒超时的形态相符,未证实) | §6.0 | 冒烟放后台/分离会话跑,输出重定向到文件 |
| T8 | `engine-probe.sh` 可用,且是本轮唯一拍到引擎侧现象的工具 | §6.8 | 保留;复现跑必带 |

### 6.12 与任务档「已排除项」的边界(只标边界,未重查)

- **「远端引擎被占满、响应变慢」**:那次实测(`GET /` 13–20 ms 等)与本案不冲突——`/system_stats` 在停摆期也确实一直 9–15 ms。但那次不是在「首画布忙等期」这个窗里测的,且只看总耗时会漏掉「头 10 ms 到、正文 24 秒不到」。**该排除项不覆盖本窗。**
- **「第二画布的远端探活慢或失败」**:sidecar 访问日志里的 200 不足以证成功——该路由「恒 200,结果看 ok 字段」(HEAD `apps/backend/image_gen/server.py:1400-1403` 的注释与实现)。结论仍成立,但依据应改读为两件:每次挂画布恰 1 次探活、无重探(§6.1)+ guest 在创建后 55 ms 已有引擎源上下文(§6.4)。
- **「guest 里解码 4K 视频」**:新读数不推翻它(冻结采样显示主线程在 JS 字符串运算里,不是解码),但它也不能读作「guest 与视频加载无关」——guest 确实在一次性拉 12–21 个引擎 output 目录下的 mp4 预览。
- **未排除项「项目数据在变」**:多一条旁证——同一 URL 的 mp4 两次完成传输的字节数不同(`sb-chapter-001-018/full_00004_.mp4` 在 +85.6 为 3769 字节、+132.3 为 20272 字节;`sb-chapter-001-017/full_00002_.mp4` 3769 → 24616),引擎 output 目录里这些文件在冒烟期间变过(谁在写、是否相关,未查)。

### 6.13 建议修法与验红(供裁;本役未动手、未改任何产品代码)

**对准哪一环**:首画布加载后那段「预览风暴+主线程长任务」——它是三次「引擎完成空窗」的共同起点(run-1 两次、run-2 一次),空窗都随发风暴的画布销毁而结束;衍生腿同样的 21 个请求在渲染进程正常消费时 2.3 秒内全部完成。拿掉风暴,第二画布的页面字节就不会被扣住。

**改什么**(按证据能对准的程度排序;具体文件要先做第 1 步才定得了):

1. **先定位**:给首画布在挂上时就开 CDP `Profiler`(CPU 剖析),复现一次,拿到忙等期的 JS 调用栈与发预览请求的调用方(v2 的 `Debugger.pause` 起步太晚,主线程已进长任务就进不去)。这是目前唯一的缺口,不改代码。
2. **在定位到的那段前端代码里**:(a) mp4 不得进 `<img>`;(b) 视频预览改按需加载(`preload="none"`+可见时再取)并限并发,不要挂上后一次齐发;(c) 忙等期的那段主线程运算改分片或移出主线程。
3. **不建议**当作根修的三种做法:调大 30 秒等待或加重试(叠层,且用户真用时会卡更久);宿主改成「一次只挂一块画布」(能让门变绿,但忙等期还在——run-2 里单独一块画布照样进忙等期,内存照样涨);每块画布各给独立 `partition`(`ComfyCanvasStudio.tsx:709` 现只在 models 域设)——它只隔得开本机网络栈;run-2 的独立 curl 读数显示停摆发生在引擎侧,独立 partition 隔不开它。
4. 引擎侧(上游 ComfyUI)的静态文件通道为何被扣住,建议另立项在引擎主机上取证;本仓规矩零改本体。

**验红**(红=现状读数,修后须翻绿;因间歇,红绿各至少连续两跑,单跑 `ready=true` 不算绿——run-2 里同一页面在风暴前挂上也能 3.16 秒就绪):

- 红(撤修法复现,本役已量到):详情腿 `ready=false`;第二画布渲染进程 cpuTime 恒 0.06 s、会话 0 请求、无 `frameStoppedLoading`;全 App 对引擎零完成 ≥30 秒;独立探针 `GET /` 正文超时。
- 绿(带修法)须同时:详情腿 `ready=true` 且量到就绪耗时(预期与衍生腿同量级,约 3–9 秒);首画布挂上后不再出现 >3 秒的引擎完成空窗;探针 `GET /` 正文全程 ≤0.1 秒;首画布渲染进程不再出现「平稳 ~66% CPU 且 RSS 线性涨 20 秒以上」。
- 配方:v2 观察器+`engine-probe.sh`+`ps` 采样,分离会话跑;`tcp-sampler` 修好前不带。门:任务档 AC-S3(`smoke:workflow:background:project` 连续两跑 `ok=true`)。

### 6.14 本役未做 / 未动,与现场核对

- **未起任何应用实例**;未跑新的冒烟;未删、未写任何克隆;run-1、run-2 的原始件一件未动、未重用序号。
- 未改产品代码、未改观察器/启动器/汇总器;未提交、未暂存;未用 JXA/AppleScript;未写 IP/MA 真源库。
- 只读核过的产品代码:`ComfyCanvasStudio.tsx`(:60–:209、:709)、HEAD 的 `run-visible-workflow-smoke.mjs`(:2836–:2952 等)、HEAD 的 `image_gen/server.py`(:1328–:1432;工作树该件有他会话在途改动,故读 HEAD)、HEAD 的 `engine_manager.py`(:1348–:1440)、HEAD 的 `my_nodes/web/` 若干件。均未改。
- 只读探测:为判 `tcp-sampler` 是否可信,向引擎 `/system_stats` 发了 40 次 GET(全 200;connect 2.9–7.8 ms)并 3 秒试跑采样器(输出落 `/tmp`);引擎侧无写入。
- 令牌:已知远端令牌在本节引用的 15 件原始件中出现 **0 次**(`smoke-diag-mask-1129.py --check`,只比字节数);本件不落任何令牌。
- 现场核对(07:52:01):`mystudio-project-workflow-run-0G3WQ7` 在、保留标记在(birth 11-29 20:48:47,mtime 22:42:32,未变),是临时区唯一一个 project-workflow 克隆;无残留进程;9466 空;暂存区空。
- 本会话在仓库外 `/tmp` 落了 4 件非证据的草稿输出(`smoke-diag-r3-summarizer-run1.out`、`-launcher-timeline.out`、`-tcpsampler-test.log`、`-curl-probe.txt`);仓库内只改了本件(追加+题下一行指路,第 1 轮 §1–§5 原文未动;`.trellis/` 被忽略,`git status` 不显示,未 `git add -f`、未提交)。

---

## 7. 第 3 轮(2026-11-30):run-3 实跑(v3 观察器)——预览发起方与忙等期都定位到脚本

> 取证员:同一子代理的接续实例(落笔 2026-11-30 13:20)。**结论:定谳(发起方与忙等期运算都定位到了具体脚本)。**
> - **(a) 那一批 `/api/view?….mp4` 预览请求不是我方代码发的。** 发起方=**上游 ComfyUI 前端的队列面板**:它渲染**任务历史**(`GET /api/jobs?status=completed,failed,cancelled…`)每一行的 `preview_output`;URL 由上游 `resultItemUrl` 模块拼成 `/api/view?filename=…&type=output&subfolder=…`;mp4 走 `<img>` 是因为上游只给**已完成**任务出视频预览(`isVideoPreviewJob` 要求 `state==='completed'`),**失败任务**的 mp4 被当图片出缩略图——每条是 20–39 MB 的 4K 成片(§7.4)。
> - **(b) 忙等期主线程在等一次强制同步布局返回。** 我方引擎侧扩展 `apps/backend/comfyui/my_nodes/web/stage-node.js` 的 `measureNatural()`(HEAD 行 421)在行 433 读 `probeHead.offsetHeight`:图装载 `configure → onConfigure → renderDomBody` 时给「剧本资产管理」环节节点量自然高度,把节点正文整份拷进离屏探针再读高度。**这一次读布局 34.85 s 没返回**(F1D8,+68.775 → +103.625,占该窗主线程时间 99.8%),直到 webview 被销毁。该节点正文=`stage-ui/assets.js` 把项目**全部 34,230 个资产名**逐个渲染成胶囊(§7.5)。
> - **(c)** 不是同一段代码;预览请求先发(+67.73),忙等期后开始(+68.78);两者无因果——8 条图片请求根本没离开渲染进程,忙等期照样发生(§7.6)。
> - **对 §6 的更正**:§6.9 第 3 条「停摆在引擎一侧」对判负跑 run-1 属类推,**撤回**;run-3 里首画布同样卡死 36 s,而引擎探针 165 次零超时。复核员六条意见逐条回应见 §7.8。
> **本轮限制**:run-3 由本角色前一实例于 09:19:45 发车(我两次复查前置时用户在机,未起任何实例);run-3 `ok=true` 是在观察器把每个 guest 起跑扣住约 1.5 s 的条件下取得的,**不能当自然通过**;忙等期的剖析件只有 F1D8(手册阶段画布)的,详情腿首画布 C56C 的忙等期落在 trace 截止之后、`.cpuprofile` 又丢窗,只有起止签名(§7.5.6)。每条读数后括注来源;相对秒以 v3 观察器 `startedAt`=2026-11-30T01:19:48.046Z(本地 09:19:48.046)为 0 点。

### 7.0 本轮经过与归属

| 项 | 读数 | 来源 |
|---|---|---|
| 盘上现状 | 指令要求「加 v3、跑第 3 跑」;接手时 `.tmp/smoke-diag-1129/` 已有 `observe-second-canvas-v3.mjs`(09:15)、`run-with-sampler-v3.py`、`conn-sampler.sh`(09:03)与整套 `run-3.*`(09:19–09:22),是本角色前一实例做的;本件没有 §7 | `ls -la` / `stat` |
| 我的前置复查 #1(09:26:36) | 键鼠空闲 **0.2 s**;漫影进程 0;9466 空;两件冒烟脚本 `git status --short` 无输出;load1 41.71 → **不满足**(用户在机) | 本会话命令输出 |
| 我的前置复查 #2(12:38:27) | 键鼠空闲 **0.1 s**;漫影进程 0;9466 空;git 无输出;load1 4.96 → **不满足** | 同上 |
| run-3 的发车(前一实例) | 前置轮询 09:17:45 load1 10.43、09:18:45 9.06(不满足)→ 09:19:45 满足(idle 4152 s、漫影进程 0、load1 6.42、端口空、git 干净、本序号无旧件);冒烟 `start 09:19:52`;包装器记「冒烟退出 rc=0 用时 158.8s」;残留进程无、0G3WQ7 在、9466 空。**注意**:该包装器的前置仍带 `load1<8` 一条,与指令「负载不设门槛」不同(未影响发车) | `/tmp/smoke-preflight-1129-r3.log`(3 行);`run-3.wrapper.log`(22 行);`/tmp/smoke-observed-3.log` |
| **我的决定** | ①**未起任何实例、未重跑**:两次复查用户都在机;且序号 3 已被占用,重跑会覆盖现有件。②现有 `run-1.*`、`run-2.*`、`run-3.*` 一件未动。③只读其原始件并判读;本件追加 §7,§1–§6 原文未动 | — |

### 7.1 v3 观察器:两样能力做到了什么、晚了多少

| 能力 | 结果 | 来源 |
|---|---|---|
| ① 起跑前开 CPU 剖析(浏览器级 `Target.setAutoAttach{waitForDebuggerOnStart:true}` + `Profiler.enable/start`,1 ms) | 8 个 guest 全部 `waitingForDebugger=true` 挂上;但四个事件域的 `enable` 在等待态**1.5 s 超时**,靠兜底放行——**每个 guest 在起跑线被扣 1.51–2.24 s**;`Profiler.start` 晚于导航起点 **1513–2467 ms**(宿主页 103 ms)。即:对 guest **没做到「第一行脚本之前」**,只做到「attach 后立刻开」 | `run-3.log:6-34` 等;`run-3.json` `sessions[].profile.lateVsTimeOriginMs` |
| ① 剖析落盘 | `run-3.<会话>.cpuprofile` 9 件(含详情腿首画布 C56C:6 块 4,636 样本)。**但 `Profiler.stop` 要经目标主线程处理,主线程一卡死它就不返回**——忙等期那一段在 9 件里全部丢窗(F1D8 丢 +67.309→+103.597、C56C 丢 +131.888→+134.998,均「stop 在途」)。忙等期的栈是靠 ③ 从 trace 里取回的 | `run-3.<会话>.cpuprofile.meta.json` 的 `lostWindows` |
| ② 每条请求记 initiator | 全跑 8,969 条请求,5,000 条带栈(如宿主 `comfySidecarRequest @ index-*.js:43688`);**67 条 `/api/view` 请求全是 `initiator.type="other"`、无栈、无 url**——对本题要查的请求,这条通道给不出脚本 | `run-3.json` `requests`/`stacks` |
| ③(前一实例另加)浏览器级 Tracing(`disabled-by-default-v8.cpu_profiler,netlog`) | 139,294,504 字节,+33.025 起、+126.044 按兜底时刻收;剖析样本由各渲染进程的 `v8:ProfEvntProc` 线程发出,不经主线程 → F1D8 的忙等期完整在内;C56C 只到 +126,其忙等期(+133.5 起)**不在内** | `run-3.json` `tracing`;`run-3.trace.json`(437,612 个事件) |

### 7.2 run-3 冒烟本体(09:19:52 → 09:22:31,exit=0)

| 读数 | 值 | 来源 |
|---|---|---|
| `ok` | **true**(未复现;按任务档跑表,基线与跑 5 之外的第三个 `ok=true`) | `/tmp/smoke-observed-3-report.json` 顶层 `ok`;冒烟日志 `exit=0` |
| `storyboardImageWorkflowDetail` / `derivativeImageWorkflowDetail` | 均 `ready:true`(`canvasSwapCount:2`、`activeStage:imageWorkflow`);`storyboardPaletteImages.ready:false` 同前两跑 | 报告 `result` |
| 六阶段 | 全 `ready=true`;但明显变慢:风格与导演 15.0 s、小说导入 10.6 s、剧本 5.7 s、**剧本资产管理 21.7 s**、分镜 9.4 s、工作台 7.9 s(run-1 同六阶段:11.5 / 8.2 / 4.7 / 8.6 / 5.4 / 5.2 s) | 报告 `focusSamples`;对照 §6.3 |
| 其余 | `failedStages:[]`、`runtimeProblems:[]`、`runtimeStaleReference404s:28`、`runtimeCdnOfflineFailures:0`;克隆 RBkjC7 自删;App pid=23024 | 冒烟日志(29 行读全);报告 |
| App 自身日志 | 诊断 45 行:唯一 `Renderer process gone` 为 `{killed,15}`=收摊;sidecar 268 行全 2xx,探活 8 次(每次挂画布 1 次),退出码 0 | `/tmp/smoke-observed-3-report.json.logs/{diagnostics,sidecars}` |
| 引擎探针(独立 curl 直连) | `GET /` 165 次**全部完整拿到 19,885 字节**,总耗时 p50 0.021 s、最大 1.179 s,**零超时**;`/system_stats` 165 次 p50 0.014 s。>0.25 s 的 11 次都落在某块画布上千请求齐发的那一秒 | `run-3.engine-probe.log`(330 行) |
| **为什么说不能当自然通过** | 首画布从 `#comfy-ui` 到发风暴的间隔变长了:run-1 里约 1.5 s,第二画布在风暴后 1.2 s 才挂上;run-3 里 5.3 s(+126.932 → +132.246),而第二画布在风暴前 4.0 s 就已挂上(+128.213)、+132.368 就绪。**风暴与第二画布挂载的先后翻转了**。翻转的原因没有单测:观察器把每个 guest 扣 1.5 s、全程带剖析/trace,当时机器也在构建(load1 41.7),两者都可能;所以这次通过不能算数的理由是「时序被改动过且原因未定」 | §7.3;对照 §6.3 |

### 7.3 会话总表(v3;相对秒)

| 会话 | 角色 | 出现 | 起跑线扣留 | `Profiler.start` 晚于导航 | `#comfy-ui`(距出现) | 销毁 | 请求数 | `/api/view` | evaluate 成功/超时 |
|---|---|---|---|---|---|---|---|---|---|
| 315F | 宿主窗口页 | +32.986 | —(先于 auto-attach 存在) | 103 ms | — | +157.244 | 544 | 2 | 195/28 |
| C46D | guest(App 启动时的首画布;点「风格与导演」后 1.6 s 卸载) | +44.621 | 2.24 s | 2467 ms | +49.035(4.41 s) | +50.564 | 908 | 0 | 6/0 |
| **F1D8** | **guest,「风格与导演」阶段挂的画布,活到点分镜阶段** | +56.677 | 1.58 s | 1717 ms | +61.859(5.18 s) | +103.597 | 1420 | 10 | 19/1 |
| 32E6 | guest(分镜阶段画布) | +105.610 | 1.53 s | 1688 ms | +113.521(7.91 s) | +113.544 | 1433 | 19 | 6/1 |
| 13AC | guest(工作台画布) | +114.540 | 1.53 s | 1548 ms | +120.527(5.99 s) | +120.684 | 295 | 0 | 9/0 |
| **C56C** | **guest,详情腿首画布** | +122.340 | 1.51 s | 1522 ms | +126.932(4.59 s) | +134.998 | 1432 | 19 | 17/1 |
| **4C4B** | **guest,详情腿第二画布** | +128.213 | 1.51 s | 1517 ms | **+132.368(4.16 s)** | +135.009 | 1202 | 0 | 8/0 |
| 796B / F82D | guest,衍生腿两画布 | +143.030 / +143.059 | 1.51 s | 1515 / 1519 ms | +155.293(12.26 s)/ +147.245(4.19 s) | +157.124 | 294 / 1441 | 0 / 19 | 22/0、22/0 |

(来源:`run-3.json` `sessions[]`、`requests`;`run-3.log`。宿主页那 2 条是它自己的 `project-file://…/videos-4k/*.mp4` 缩略图(`run-3.log:127-128`),不是引擎请求。「evaluate 成功/超时」只说明探针能不能进去,不等于主线程空闲——见 §7.9 缺陷 U4。)

### 7.4 (a)预览请求的发起方

**7.4.1 CDP 的 initiator 给不出**(来源:`run-3.json` `requests`):67 条 `/api/view` 请求全是 `other`、无栈。改用下面四路证据定。

**7.4.2 网络层真值(trace 的 netlog;来源:`run-3.trace.json`,经 `/tmp/smoke-diag-r4-netlog.mjs` 提取为 `/tmp/smoke-diag-r4/netlog.json`,4,447 条请求,其中 4,231 条到引擎)**:

| 请求(F1D8,+67.7 前后) | CDP(渲染主线程一侧) | 网络服务一侧(netlog) |
|---|---|---|
| 5 张 PNG 的 `Image` 请求(`q1sb/` 下 `S03-f2…f5-first_00001_.png` 四张+`s03f3-pillar_00001_.png`) | +67.732 发出,无状态,「未完成」 | **根本没有记录**——没到网络服务 |
| 3 条 mp4 的 `Image` 请求(`ambient_00002_`、`full_00004_`、`full_00002_`) | 同上 | **没有记录** |
| 2 条 mp4 的 `Media` 请求(`ambient-p1_00001_`、`full-p1_00002_`,即 `<video>`) | +67.864,206 | +67.864 起、26–51 ms 出响应头(206;5,695,395 / 5,240,710 字节);读到 3.1 / 3.9 MB 后不再读(`preload="metadata"` 的正常挂起);**+103.628 才结束=webview 被销毁时** |

- 即 F1D8 那 10 条里**只有 2 条真出了渲染进程**;另 8 条图片加载 CDP 记了「已发出」,但到 webview 销毁都没到网络服务——扣在哪一层没定位,只知道扣在渲染进程这一侧。
- 文件大小(netlog 响应头;衍生腿 F82D 的同一批 URL 都走完了):`ambient_00002_.mp4` **38,776,214 字节**、`full_00004_.mp4`(sb-018)33,281,517、`full_00004_.mp4`(sb-017)19,841,967;PNG 各 4.4–4.7 MB。F82D 里 mp4 的 `<img>` 加载读 14,480–438,744 字节即被取消(如「DONE 0.413 s enc=88328」),每条 0.4–0.5 s。
- 同一时段(+67.250–67.891)网络服务共接到 168 条引擎请求,是前端初始化的接口调用(`/api/experiment/models/*`、`/api/embeddings`、`/api/global_subgraphs/*` 等);此后到 +103.6 **零新请求**。

**7.4.3 DOM 归属**(来源:`run-3.json` `sessions[].attribResults`,v3 的只读探针):

- `<img src="/api/view?filename=S03-f5-first_00001_.png&type=output&subfolder=q1sb" alt="S03-f5-first_00001_.png" class="size-full object-cover" draggable="false">`
- `<video src="/api/view?filename=ambient-p1_00001_.mp4&…&subfolder=video%5C%E6%BC%AB…%5Csb-chapter-001-019" preload="metadata" playsinline="" class="pointer-events-none size-full object-cover"></video>`
- 两者祖先链相同:`div.px-3 > div > div.h-12 > div.relative.flex.items-center.gap-2.overflow-hidden.rounded-lg > div.relative.z-1.flex.size-8.shrink-0.items-center > div.relative.size-full > 元素`——Tailwind 工具类,**不是我方 stage-ui 的 `ms-*` 类**,也不在任何图节点容器内(`nodeTitle` 为空)。
- 7 条当 `<img>` 发的 mp4 探针时在 DOM 里已找不到(`found=0`),与「出错后撤掉缩略图」相容(这一点是推断)。

**7.4.4 数据在哪**(来源:只读 `GET /api/jobs?status=completed,failed,cancelled&limit=200`,落到 `/tmp/smoke-diag-r4-jobs.json`;冒烟日志):

- 任务历史 75 条(57 完成、18 失败;`node_type=MyShot` 的失败 18 条,报错「视频回写失败(联系不上漫影软件)」)。每条带 `preview_output:{filename, subfolder, type:"output", metadata:{kind, width, height, duration, fps, frame_count}, nodeId, mediaType:"images"}`。
- 70 条 mp4 全是 `metadata.kind="video"` 却 `mediaType:"images"`;18 条失败任务的是 3840×2220 的 `full_0000X_`/`ambient_0000X_`,52 条完成的是 960×544 的 `-p1` 变体;5 条 PNG 是 `q1sb/` 下的 `S03-f2…f5-first_00001_.png` 与 `s03f3-pillar_00001_.png`(2048×1152)。子目录 `video\漫影\chapter-001\sb-chapter-001-0NN\`,与我方 `MyShot` 的 `SaveVideo` 前缀约定一致(`apps/backend/comfyui/my_nodes/nodes/my_shot.py:20-30` 的 `video/漫影/{chapter}/{shot}/{policy}`;`tests/test_my_nodes.py:204-231`)。
- 冒烟期间前端确实取过这份数据:F1D8 在 +65.449 与 +67.365 各拉一次 `/api/jobs?status=completed…`(70 KB 级)。
- 这批 URL 是本仓 my_nodes 回写的镜头候选视频(复核员第 6 条所指),这点属实;但**存放处是引擎的任务历史,不是工作流 JSON**。

**7.4.5 上游前端代码**(来源:把 F1D8 加载过的 288 个 `/assets/*.js` 原样取回存 `/tmp/smoke-diag-r4-chunks/` 只读检索;引擎 `Server: Python/3.12 aiohttp/3.14.5`,`comfyui_version 0.46.3`):

- URL 拼法——`resultItemUrl-DGRyh_I0.js`:`resultItemUrlParams(e)` 依次 `set("filename")`、`set("type")`、`set("subfolder")`,`resultItemUrl(t)=api.apiURL("/view?"+…)`:参数序 filename→type→subfolder、带 `/api` 前缀,与观察到的 URL 完全一致(我方 my_nodes/web 里只有 `/view?` 写法且参数序不同)。
- 分桶——`assetsStore-Cwm7w-qa.js` 的 `TaskItemImpl`:`{[e.preview_output.nodeId]: {[e.preview_output.mediaType]: [e.preview_output]}}`,`mediaType:"images"` 的 mp4 落进 images 桶。
- 出图/出视频——`GraphView-Dh85FLak.js`:任务行 `div.h-12[data-job-id]` 里的图标件拿 `preview-url: getJobPreviewUrl(job)`(= `resultItemPreviewUrl(preview_output)`)、`is-video-preview: isVideoPreviewJob(job)`;而 `function isVideoPreviewJob(e){…return e.state==="completed"&&!!t&&jf(t)}`——**只有已完成任务才算视频预览**,失败任务的 mp4 预览就按图片出。这与 7.4.2 的请求型完全对上:`<img>` 的 7 条 mp4 全是失败任务的 3840×2220 件,`<video>` 的 7 条全是完成任务的 960×544 件。

**7.4.6 仓内对照**(只读):

| 对照处 | 结果 |
|---|---|
| `apps/backend/comfyui/workflows/0_分镜/分镜工作流.json` | 8 个节点(7×`MyStage`+1×`MarkdownNote`);`api/view`、`/view?`、`.mp4`、`q1sb`、`sb-chapter-001-` 出现次数均为 **0**。本役初读时(约 12:55)该件无在途改动;13:17 复查时它已被他会话暂存改动(`M `),对 HEAD 与工作树各数一遍仍全为 0、节点型相同 |
| `apps/backend/comfyui/my_nodes/web/`(HEAD) | 无 `/api/view` 字面量;`stage-ui/common.js:35` 是 `/view?filename=…&subfolder=&type=input`,`daoyan/cards.js:133-144` 是 `/view?…&type=input/output&subfolder=`——都不是观察到的写法 |
| my_nodes 节点定义 | `MyShot.run` 只返回 `{"ui":{"my_shot":…}}`(`my_shot.py:126`),mp4 是其直接上游、上游核心节点 `SaveVideo` 的落盘输出——这是按 `my_shot.py:83-88`「必须直连 SaveVideo」的约定推断的:失败任务的 `preview_output.nodeId=4003`、`execution_error.executed=["4003","4002","4001","300"]`;**没取该任务的 prompt 核实 4003 的 class_type** |

**7.4.7 小结**:发起方=上游 ComfyUI 前端队列面板(任务历史列表);对应节点类型=历史里我方 `MyShot` 任务、由上游 `SaveVideo` 落盘的 mp4(节点类型按约定推断,见 7.4.6);mp4 进 `<img>`=上游只给已完成任务出视频预览;URL 存在引擎的任务历史里,仓内工作流 JSON 与 my_nodes web 都没有。**本仓零改 ComfyUI 本体,这一段不能直接改,只能绕(§7.10 D)。**

### 7.5 (b)忙等期主线程在算什么

**7.5.1 时间线(F1D8 主线程,trace 连续剖析件;tick≈156 µs;来源:`run-3.trace.json`,经 `/tmp/smoke-diag-r4-trace-pass2.mjs` 取成 `/tmp/smoke-diag-r4/cpu/25924-1.json`)**

| 时段 | 主线程 | 归属 |
|---|---|---|
| +58.25 → +65.25 | 6,215 tick,间有空闲 | 页面加载;我方 0.0% |
| **+65.25 → +67.31** | 饱和(每 0.5 s 约 3,000 tick),`Profiler.stop` 从 +65.647 等到 +67.309 才回;三次 evaluate 也都卡到 +67.31 才回 | **上游**:`registerNodesFromDefs ← registerNodeDef ← invokeExtensionsAsync`(app-*.js)、zod 解析、GC;上游 46.8%、原生 39.7%,**我方 0.4%** |
| +67.31 → +68.78 | 9,260 tick | 宿主经 `webview.executeJavaScript` 调我方 `open-workflow.js` 打开工作流(`cloneGraph @ open-workflow.js:16 → app.loadGraphData → loadGraphDataNow → LGraph.configure`);上游 Vue 渲染队列行;**我方 27.2%**(其中 `renderDomBody @ stage-node.js:779` 18.8%=拼 assets 节点正文) |
| **+68.775 → +103.625** | 199,580 tick ≈ 31.1 s,占墙钟 89% | **我方 99.8%**:`measureNatural @ stage-node.js:421` |

**7.5.2 忙等期 self time 前 15(窗 +68.0 → +103.6,共 204,235 tick ≈ 31.86 s;来源同上)**

| self(秒) | 占比 | 函数 | 脚本:行 | 所属 |
|---|---|---|---|---|
| **31.067** | **97.5%** | `measureNatural` | `http://192.168.0.101:17000/extensions/my-nodes/stage-node.js:421` | **我方 my_nodes web** |
| 0.271 | 0.9% | `renderDomBody` | 同上:779 | 我方 my_nodes web |
| 0.133 | 0.4% | (garbage collector) | 原生 | 原生 |
| 0.053 | 0.2% | (idle) | 原生 | 原生 |
| 0.042 | 0.1% | `clone` | `/assets/utils-CYf631HD.js:1` | 上游 ComfyUI 前端 |
| 0.034 | 0.1% | (anonymous) | `/extensions/my-nodes/stage-ui/assets.js:26` | 我方 stage-ui |
| 0.025 | 0.1% | `append` | DOM API | — |
| 0.024 | 0.1% | `cloneGraph` | `/extensions/my-nodes/open-workflow.js:16` | 我方 my_nodes web |
| 0.024 | 0.1% | `app.loadGraphData` | `/extensions/rgthree-comfy/rgthree.js:563` | 扩展 rgthree(包装) |
| 0.022 | 0.1% | `get` | `/assets/vendor-vue-core-DyDHSBJn.js:1` | 上游 |
| 0.022 | 0.1% | `createReactiveObject` | 同上 | 上游 |
| 0.018 | 0.1% | (anonymous) | `/extensions/my-nodes/stage-ui/assets.js:37` | 我方 stage-ui |
| 0.016 | 0.1% | `renderCards` | `/extensions/my-nodes/stage-ui/assets.js:26` | 我方 stage-ui |
| 0.011 | 0.0% | `tryLoad` | DOM API | — |
| 0.010 | 0.0% | `esc` | `/extensions/my-nodes/stage-ui/common.js:9` | 我方 stage-ui |

按归属合计:**我方 98.7%**、原生 0.6%、上游 0.5%、rgthree 0.1%。堆栈 97.5% 是同一条(叶→根):`measureNatural @ stage-node.js:421 ← renderDomBody @ :779 ← nodeType.onConfigure @ :931 ← node.onConfigure @ shot-node.js:254 ← configure(treeUtil) ← … ← LGraph.configure ← loadGraphDataNow`。

**7.5.3 卡在函数的哪一行**(trace 分块自带的逐样本行号):

| 行 | tick | 占比 | 代码(HEAD 行号;取回引擎当时提供的件核对过) |
|---|---|---|---|
| **433** | 222,909 | **99.0%** | `+ (probeHead ? probeHead.offsetHeight : 0)`——探针挂进文档后的**第一次强制同步布局** |
| 425 | 1,778 | 0.8% | `probe.innerHTML = el.innerHTML;` |
| 424 | 465 | 0.2% | 探针的 `style.cssText` 串 |
| 442 / 426 | 各 1 | — | — |

引擎当时提供的 `stage-node.js` 与 HEAD 的件逐字节相同(sha256 前 16 位 `459da44dd7ccbdfd`;只读取回存 `/tmp/smoke-diag-r4-served-stage-node.js`),行号可直接对仓。**本会话期间该文件的工作树副本被他会话改动并暂存**(mtime 12:52:25,+17 行,`measureNatural` 现在在 438 行),不是本役所为,未碰;本节行号一律指 HEAD。

**7.5.4 调用了几次、量的是谁**:

- F1D8 的 `measureNatural` 只有两次:第 1 次 +68.238 → +68.254(16 ms,正常);**第 2 次 +68.775 → +103.625(34.85 s)直到销毁**。整段忙等期就是这一次调用。
- 第 2 次量的是「剧本资产管理」环节节点:紧挨其前的栈是 `bodyHTML @ stage-node.js:241 ← render @ stage-ui/assets.js:11 ← (anonymous) @ assets.js:36 ← renderCards @ assets.js:26`。
- 这个节点的正文由 `apps/backend/comfyui/my_nodes/web/stage-ui/assets.js` 生成:第 18–21 行把 `payload.assetGroups` 里**每个资产名**渲染成 `<span class="ms-asset-name">`,放进 `display:flex;flex-wrap:wrap` 的 `.ms-asset-names`(`stage-node.js:170-172`)。宿主侧 `assetNames()` 全量下发(`apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts`,工作树 :233-234、:272;该文件有他会话已暂存改动,HEAD 对应 :195)。本项目资产数=角色 11,656+场景 20,023+道具 2,551=**34,230**(`/tmp/smoke-observed-3-report.json` 资产阶段 `buttonTexts`)。
- 拼这段正文本身 0.27 s(`renderDomBody` 1,732 tick),拷进探针再解析 0.28 s(行 425,1,778 tick);然后那一次布局没回来。正文体量没实测,按 34,230 个胶囊粗估在 2 MB 量级。
- **没定位到的**:这次布局为什么是 35 s 量级(是 34,230 个不换行胶囊在 flex-wrap 里的布局,还是文档里别的因素)——只有「输入规模」与「卡在第一次强制布局」两项读数,没有单项对照。

**7.5.5 风暴前那段饱和(+65.25–67.31)不是我们的**:上游注册节点定义(`invokeExtensionsAsync`/`registerNodeDef`/zod 解析)+ GC,我方 0.4%。复核员第 5 条说的「风暴之前 CPU 已抬升」就是它。

**7.5.6 详情腿首画布(C56C)只有签名、没有剖析件**(来源:`run-3.json`;`run-3.log:213-221`;`run-3.ps.log`):

| 读数 | C56C(详情腿首画布) | F1D8(已剖析) |
|---|---|---|
| `#comfy-ui` | +126.932 | +61.859 |
| 预览请求发出 | +132.246(19 条) | +67.732(10 条) |
| 最后一次 `Profiler.stop` 返回 | +131.888 | +67.309 |
| 最后一次成功 evaluate | +133.466;+133.768 那次超时 | +67.977;+68.472 那次超时 |
| 渲染进程 CPU/RSS(ps) | +129 137%/889 MB → +133 125%/876 MB → **+134 114%/1,238 MB** | +72 96%/1,548 MB → +99 91%/2,699 MB |
| 结局 | +135.0 被销毁(冒烟判就绪后转场) | +103.6 被销毁 |

- 同一节拍、同一签名;但 trace 在 +126 已收,`.cpuprofile` 丢窗,所以 **C56C 那一次布局没有栈**。「详情腿首画布的忙等期=F1D8 的同一段代码」是按同签名+同代码路径推的,不是量到的。
- 4C4B(第二画布)在 +132.368 就绪,比 C56C 的忙等期(约 +133.5 起)早 1.1 s;这与「没被拖住」相符,但没被拖住的原因未证。

**7.5.7 与 run-1 的对应**:run-1 的 4254(手册阶段画布,+41.7 挂、+49.1 发预览、+49.4 起不应答到 +69.8 被卸载)和 2F39(详情腿首画布)与 run-3 的 F1D8、C56C 一一对应;§6.5 记的「RSS 线性涨」在 run-3 复现(F1D8 +68 984 MB → +103 2,833 MB,约 +53 MB/s)——是那一次布局在吃内存,不是解码视频。run-2 的 `sample` 件(run-2-v2.freeze-4043.sample.txt)解析不出 JS 帧,原生叶帧是字符串哈希/比较、`v8::RegExp::New`、`RFC3986Parser.validate`,看不出布局特征——**它既不能支持也不能否定 7.5.3**,run-2 那一次卡在哪一段未定,该件不作证据引用。

### 7.6 (c)是不是同一段代码、谁先谁后

- **不是同一段代码**:(a)在上游队列面板(Vue 渲染任务历史),(b)在我方 `stage-node.js` 的量高;中间只隔「前端初始化结束、宿主打开工作流」这一拍。
- **先后**(F1D8,同一单调钟):上游初始化饱和 +65.25 → 宿主调我方 `open-workflow.js` 约 +67.3 → 队列面板渲染、预览请求 +67.732(`Image`)/ +67.864(`Media`)→ `LGraph.configure` 约 +68.0 → 第 1 次 `measureNatural` +68.238 → 拼 assets 节点正文 +68.254 → **第 2 次 `measureNatural` +68.775 起 34.85 s**。预览在前,忙等期在后。
- **无因果**:8 条图片请求从未离开渲染进程,引擎探针零超时,忙等期照样发生;反过来 7.5.4 的布局输入是 assets 节点正文,与预览请求无关。复核员第 5 条「拿掉风暴未必拿掉主线程卡死」成立。

### 7.7 网络层真值核对,与对 §6 的更正

| §6 的说法 | run-3 的核对结果 | 处置 |
|---|---|---|
| §6.5「首画布不再消费」「12 条 Media 与字体连响应头都没有」「全 App 对引擎零完成 40.58 s」 | 这些取自渲染主线程一侧的 DevTools 事件。run-3 的 netlog 显示:主线程卡死期间,`<img>` 加载**压根没发到网络服务**(不是「发了没回」),`<video>` 加载 51 ms 内就拿到了响应头、按 `preload=metadata` 正常挂起 | 复核员第 3 条成立;§6.5 这几句只说明「渲染主线程一侧的通道哑了」,不能再读作「请求挂在引擎」 |
| §6.9 第 3 条「停摆在引擎一侧,不只在本机网络栈里」 | 判负跑 run-1 没有独立探针;run-3 首画布卡死 36 s 期间引擎探针 **165/165 完整返回**;此时到引擎的连接一直有 7 条 ESTABLISHED,netlog 里只有 2 条带在途请求(两条 5 MB 的 `<video>` 加载),其余 5 条没有在途的 HTTP 请求。run-2 探针量到的那次 `GET /` 正文被扣 24 s 是真的,但它的触发条件不是「首画布卡死」本身 | **撤回**对 run-1 的引擎侧归因。改为:run-1 定到「第二画布在等网络、本端无事」;引擎静态正文停摆由 run-2 直证、属条件性现象;run-1 同因属类推 |
| §6.13「三次停摆的共同起点=预览风暴(run-1 两次、run-2 一次)」 | 预览请求在 run-1(两块画布)与 run-3(四块画布)都有请求级记录,run-2 没有;且「预览风暴」不是忙等期的起点(7.6) | 改写:忙等期的起点是我方 `measureNatural` 的强制布局;预览请求是上游队列面板在同一拍发出的另一件事 |
| §6.5 把 RSS 线性增长读作「在处理数据」 | 是布局在吃内存(7.5.7) | 更正 |
| §6.10「谁发出的预览请求:仓里查不到」 | 查到了:上游前端,数据在引擎任务历史(7.4) | 结案 |
| §6.10「引擎为什么送不出静态文件」 | 仍未证;run-3 提供了一条边界:首画布卡死而引擎不停摆 | 保留为未证 |

### 7.8 回应独立复核员六条意见

| # | 意见 | 回应 |
|---|---|---|
| 1 | 「第二画布页面响应头已到、其后 34 s 没有任何页面字节可解析」超出读数 | **认,改。** run-1 只量到:71AD 导航起于创建同刻、+86.858 有引擎源执行上下文(响应头已到、已提交)、其后 33.9 s 零网络事件零 Page 事件。正文有没有到,run-1 没量。§7 在 §6 原文之外更正,原文不动 |
| 2 | 根因环是类推不是直证;客户端侧解释同样成立 | **认,改。** 按建议降级(见 7.7 第 2 行)。补一条 run-3 的边界:首画布卡死 36 s 时到引擎的连接是 7 条 ESTABLISHED(`run-3.conn.log` lsof 段,09:20:54–09:21:31),netlog 里只有 2 条带在途请求,其余 5 条没有在途的 HTTP 请求(其中 1 条应是 `/ws` 长连接)——「连接池被占满」在 run-3 不成立;run-1 没有连接读数,仍分不开 |
| 3 | 读数是观察器盲区的产物;v1、v2 没有主线程之外的网络真值 | **认,改,并补上了真值。** v3 带了 netlog(7.4.2),结论同复核员:渲染主线程一侧的事件不等于网络层。另:`requestWillBeSent` 的时刻也会滞后——32E6 的 19 条预览请求 netlog 在 +111.870 起网,CDP 记的是 +113.407(主线程当时正卡着) |
| 4 | run-2 的「风暴」没有原始件;齐放不能指到 mp4 传输 | **认。** run-2 仍无请求级记录;「引擎静态通道被多路大文件传输占满」只作候选机理。run-3 把预览请求的真身查清了(失败任务的 20–39 MB mp4 当 `<img>` 拉),它是不是 run-2 那次停摆的触发,仍未证 |
| 5 | 「风暴→忙等期」先后未立;CPU 在风暴前已抬升 | **认,并有读数了**(7.5.1、7.6):风暴前那段是上游初始化;忙等期是我方 `measureNatural`,晚于预览 1.0 s 开始,与之无因果 |
| 6 | 别的解释:半截/损坏 mp4 进 `<img>`/`<video>` 触发前端错误处理循环 | **不成立(对忙等期而言)。** 忙等期 97.5% 的主线程时间在 `measureNatural:433` 的一次布局里,栈里没有任何媒体/解码/错误处理帧;那些 mp4 的响应头是 `Content-Length` 20–39 MB、`Accept-Ranges: bytes`、`Last-Modified` 11-29 14:xx(文件是否完整可播没验)。「同一 URL 在 run-1 是 3,769 字节、47 s 后是 20,272 字节」仍未解释,只记录。数据态确实有关,但是另一条:资产名 34,230 个是布局输入的规模 |

### 7.9 工具缺陷与补救(如实上报)

| # | 缺陷 | 证据 | 补救 |
|---|---|---|---|
| U1 | **v3 在 Electron 上把每个新 guest 扣在起跑线约 1.5 s**:等待态下四个事件域的 `enable` 都超时,靠 1.5 s 兜底放行;剖析起点晚于导航 1.5–2.5 s,「第一行脚本之前」没做到;更糟的是它改了时序,run-3 的通过带观察者效应(7.2)。前实例的验证件在通用 Chromium 上走的是 `waitingForDebugger=false` 支路,没测到这条路 | `run-3.log` 每个 guest 的四行 `Network.enable failed: … timed out`;`/tmp/smoke-diag-r3-v3test/t.log:8-11` | 两条路,都要先在 Electron 真机上单测这条支路再用于取证:①保留等待,但 `attachedToTarget` 一到就把 `Profiler.enable → setSamplingInterval → Profiler.start → Runtime.runIfWaitingForDebugger` 连发、不等 `Network/Page/Runtime/Log` 的回包(它们等到放行后再补),把扣留压到几十毫秒,并逐目标记「扣留时长」;②**放弃起跑线等待**(`SMOKE_DIAG_WAIT_ON_START=0`,v3 已有此开关),attach 后立刻开剖析并如实记晚多少——指令已允许这条路,代价是每个 guest 最初 1.5–2.5 s 的脚本不在剖析件里 |
| U2 | **`Profiler.stop` 在主线程卡死时不返回,`.cpuprofile` 必丢忙等期** | 9 件 meta 的 `lostWindows` 全是「stop 在途」 | 忙等期要靠 tracing 的 `cpu_profiler`(后台线程发样本);Profiler 域只当补充 |
| U3 | **`/api/view` 这类请求没有 initiator 栈**(`other`) | 67/67 | 这类 DOM 资源请求的发起方只能靠 DOM 归属+上游代码检索 |
| U4 | v3 的归属探针与常规轮询共用 3 个在途名额:主线程一卡,68 次归属探针全部超时并把名额占满,常规轮询只剩 1 条超时记录——**读起来像「只卡了一下」** | F1D8 `pollsErr=1`、`attribErrors=68` | 轮询与归属探针分池;读数时把 `attribErrors` 一并看 |
| U5 | trace 在 126 s 兜底截止,没覆盖详情腿首画布的忙等期(+133.5 起);v3 的「详情腿结束」锚点在 +128.46 才看见 `webviews=2`,而兜底先到 | `run-3.json` `tracing.stopReason`=`time-fallback 126s`、`traceAnchor` | 兜底时刻放宽到冒烟全程;或按「首画布 `#comfy-ui` 后 N 秒」分段收 |
| U6 | trace 里 netlog 的 source id 会复用(701 个 id 对应 4,447 条请求),按 id 聚合会把 6 条请求并成 1 条 | `/tmp/smoke-diag-r4-netlog.mjs` 重写前的错误聚合 | 按 `REQUEST_ALIVE` 的 b/e 切分;`REQUEST_ALIVE` 的结束事件不带 `source_type`,过滤时要单独放行 |
| U7 | `conn-sampler.sh` 的 netstat 段又全瞎(`net_n=0`,157/157 行),原因仍未查明;lsof 段可用且能拍到探针自己的 curl 连接 | `run-3.conn.log`;`run-3.wrapper.log` 末行 `net_n_gt0: 0` | 只用 lsof 段;包装器自检里 `est_max` 的正则对 `(ESTABLISHED)=6` 不匹配,恒报 0,要改 |
| U8 | 包装器的「观察器就绪」检查恒为 False(要等 App 的调试口出现才可能就绪) | `run-3.wrapper.log:9` | 无害;改读观察器的 `tracing started` 行,或删 |
| U9 | Tracing 的代价:App 内 tracing 服务进程(pid 23330)在详情腿窗内均摊 57% CPU;trace 93 s 即 139 MB | `run-3.ps.log`;`run-3.trace.json` | 下次只留 `disabled-by-default-v8.cpu_profiler`,netlog 按需短开 |
| U10 | v3 另设的节点清单探针在 F1D8 与 C56C 上读到的是 10 节点的 AuraFlow 图(含 `SaveImage`/`ModelSamplingAuraFlow`),在 F82D 上读到空表——都不是随后经 `open-workflow.js` 打开的分镜工作流 | `run-3.json` `sessions[].inventory` | 图是随后才经 `open-workflow.js` 换上的;读数时别把它当当前图 |

### 7.10 候选修法清单(按证据能对准的程度排序;供裁,本役未动手)

**验红口径**(沿用 §6.13;间歇故障,红、绿各至少连续两跑):配方=v3 观察器去掉起跑线等待(U1)+Tracing(`cpu_profiler`)+`engine-probe.sh`+`ps` 采样,分离会话跑。红=现在这样:装载分镜工作流的画布,trace 里 `stage-node.js:433` 的 self time ≥ 20 s、`Profiler.stop` 从某一刻起不返回、`#comfy-ui` 之后 evaluate 超时。绿=修后:同配方下 `stage-node.js` 量高相关 self time < 0.1 s、`#comfy-ui` 之后 evaluate 零超时;再加任务档 AC-S3(`smoke:workflow:background:project` 连续两跑 `ok=true`)且探针 `GET /` 正文全程 ≤ 0.1 s。

| 排序 | 改哪一环 | 怎么改 | 仓内能不能改 | 为什么对准 |
|---|---|---|---|---|
| A(证据最强) | `apps/backend/comfyui/my_nodes/web/stage-node.js` `measureNatural()`(HEAD :421–454)与 `renderDomBody()`(:779–794) | 量高挪出 `onConfigure`/图装载的同步栈(放进 `requestAnimationFrame`,与现有 `syncSize` 的双 rAF 同拍);不再 `innerHTML` 整份拷贝做探针,改量 live 元素 `.ms-body` 的 `scrollHeight`,框架把视口外 widget 置 `display:none` 量不到时用回退高度、进视口再量;正文超过阈值直接用回退高度 | 能(我方扩展,官方扩展点) | 34.85 s 全在 :433 那一次强制布局,且发生在 `LGraph.configure` 同步栈里;挪出去后一次慢布局至少不再挡住图装载和其它节点 |
| B(证据强) | `apps/backend/comfyui/my_nodes/web/stage-ui/assets.js:18-21` | 资产名不再全量出胶囊:每组只出前 N 个+「…共 M 个」,全名单走既有「详情」浮层按需渲染;或 `.ms-asset-names` 改单行省略 | 能 | 挂住的那次布局量的正是这段正文(7.5.4 的栈);34,230 个不换行胶囊进 flex-wrap 是布局输入。胶囊数来自冒烟报告的资产页计数,不是在 guest 里数的;「它就是 35 s 的直接原因」未单测——动手第一步应是在诊断实例里量 `el.innerHTML.length` 与单次布局耗时 |
| C(证据中) | 宿主 `apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts` 的 `assetNames()` / `assetGroups`(工作树 :233-234、:272;HEAD :195 起) | `assetGroups` 只带前 N 个名字+总数 | 能;**该文件有他会话已暂存改动(第四期工作台),动手前先对齐** | 载荷全量下发是 B 的上游;它还整份写进 `properties.myStage` 随工作流克隆。与 B 二选一或并做 |
| D(证据中;上游行为,零改本体) | 上游队列面板给**失败任务**的 mp4 出 `<img>` 缩略图(`GraphView-*.js` `isVideoPreviewJob` 仅限 completed) | 不能改上游。绕法两条:①任务历史里少留「失败且带 4K mp4 预览」的记录——失败源是 `MyShot` 在 `SaveVideo` 落盘 20–39 MB 之后回写失败(18/75),属回写可达性问题,另立题;②查上游前端设置里有没有关队列面板预览的开关——**未核实有无** | 只能绕 | 每挂一块画布就白拉 7 个大文件的头;首画布卡死时没人取消它们。它是放大器,不是忙等期的原因 |
| E(推论,靠验红来定) | 冒烟门本身:第二画布为什么被首画布拖住 | A/B 落地后首画布不再卡死,`<img src=38.8MB-mp4>` 这类加载 0.4 s 内被取消(F82D 实测),不再有「卡死期间没人取消的大文件传输」 | — | run-3 未复现;机理未证(7.7)。A/B 是否足以让 AC-S3 连绿,只能由验红回答 |

不建议:调大 30 s 等待、加重试、宿主改成一次只挂一块画布——理由同 §6.13(叠层;且 A 的卡死对真实用户同样存在:每开一次分镜工作流,画布冻结 20–35 s)。

### 7.11 本役未做 / 未动,与现场核对

- **未起任何应用实例、未跑新冒烟**(两次前置复查时用户都在机);未删、未写任何克隆;`run-1.*`、`run-2.*`、`run-3.*` 原始件一件未动。
- 未改产品代码、未改 v1/v2/v3 观察器、启动器、包装器、采样器;未提交、未暂存、未 `git add`;未用 JXA/AppleScript;未写 IP/MA 真源库;未碰他会话在途/已暂存件(`stage-node.js`、`stage-ui/*`、`workbench-loader.js`、`storyboard-pipeline-comfy.ts` 等)。
- 只读核过的产品代码(行号如无说明指工作树):`my_nodes/web/stage-node.js`(HEAD :421–454、:779–794、:918–952;工作树已被他会话改到 +17 行)、`stage-ui/assets.js`(全 45 行)、`shot-node.js:200–261`、`nodes/my_shot.py`(符号)、`tests/test_my_nodes.py:200–265`、`workflows/0_分镜/分镜工作流.json`、`storyboard-pipeline-comfy.ts:218–285`。均未改。
- 只读探测:向引擎取了 `GET /system_stats`(1 次)、`/api/jobs?status=completed,…`(1 次,120,648 字节)、前端静态分块 288 个(存 `/tmp/smoke-diag-r4-chunks/`)、`/extensions/my-nodes/stage-node.js` 1 次(核对行号);引擎侧无写入。
- 令牌:已知远端令牌在 `run-3.trace.json`、`run-3.json`、`run-3.log`、`run-3.partial.json`、冒烟日志与报告里出现 0 次(`--check`,只比字节数);本件不落任何令牌。
- 仓库外 `/tmp` 的派生件(不是证据,可重算):`smoke-diag-r4-trace-pass1.mjs`、`-pass2.mjs`、`-netlog.mjs`、`-lines.mjs`、`-cpu.py`、`-common.py`;派生数据 `smoke-diag-r4/`(cpu 89 段、netlog.json)、`smoke-diag-r4-jobs.json`、`smoke-diag-r4-chunks/`、`smoke-diag-r4-served-stage-node.js`、`smoke-diag-r4-chunk-urls.txt`。前实例的验证台在 `/tmp/smoke-diag-r3-v3test/`(其 httpserver 已不在)。
- 仓库内只改了本件(追加 §7+题下指路一行;§1–§6 原文未动),按令**未暂存、未提交**。**注意本件已是被跟踪文件**:第 1、2 轮内容已由主会话以提交 `3cae89f2f` 入库,所以 §7 现在是工作树里一处未提交改动(`git status` 显示 ` M`,+241 行)。**已入库的版本里 §6.9 第 3 条的引擎侧归因尚未被 §7.7 的更正覆盖**——提交与否由主会话裁。

## 8. 第 4 轮(2026-12-01):验红两连绿(AC-S3 达成)+残余停摆窗如实记录

> 主会话亲跑(v3 启动器 run-with-sampler-v3.py 序号 4、5,后台顺序执行;两跑收摊核对全过:0G3WQ7 与保留标记在、无残留进程、9466 空、远端引擎队列 running=0/pending=0)。

| 读数 | run-4(05:44:3x–05:47:15,exit=0) | run-5(05:47:2x–05:49:48,exit=0) |
|---|---|---|
| 冒烟 `ok` | **true** | **true** |
| `storyboardImageWorkflowDetail.ready` | **true**(`canvasSwapCount=2`) | **true**(`canvasSwapCount=2`) |
| `derivativeImageWorkflowDetail.ready` | true | true |
| `failedStages` | [] | [] |
| 各画布挂上→`#comfy-ui` | 5.4 / 5.3 / 5.5 / 6.1 / 5.7 s | 4.6 / 5.1 / 5.0 / 4.9 / 4.4 / 5.0 / **13.3** / 4.6 s |
| 克隆 | 自删;留证 logs=报告旁 | 自删;留证 logs=报告旁 |

- **残余现象(如实,未证机理)**:两跑各有一段约 15 秒的引擎 `GET /` 正文停摆窗——run-4 19 次、run-5 21 次 curl rc=28(全部 ttfb 8–17ms 正常、正文顶到 10s 超时帽;全程正文 p50 0.022–0.023s)。停摆窗与画布齐挂窗重叠;修后画布就绪不再被它拖过 30 秒预算(run-5 的 13.3s 异常画布也在预算内)。§6.10「引擎为什么送不出静态文件」仍未证,维持未证;此残余不影响 AC-S3,若要根治须另立项(候选=上游队列面板预览风暴与引擎静态通道,受零改本体约束)。
- 来源件:`/tmp/smoke-observed-4-report.json`、`/tmp/smoke-observed-5-report.json`、`.tmp/smoke-diag-1129/run-4.*`、`run-5.*`(json/log/ps/engine-probe/conn)、`/tmp/smoke-observed-{4,5}.log`。
