# 观察器冒烟取证记录(1129 夜,第 1 轮:未跑)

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
