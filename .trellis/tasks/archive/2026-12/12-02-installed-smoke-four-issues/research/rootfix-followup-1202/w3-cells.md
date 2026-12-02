# W3 分格实验格账(第二轮;1202 18:49–19:35)

执行:崩溃实验员(只驱动冒烟克隆里的后台应用,不改产品代码、不写生产库、不删东西)。
本地时间;diagnostics 里是 UTC(= 本地 − 8 小时)。本轮全部原件在 `w3/run2/` 下,各节点名。
上一轮(14:05–16:37)的格 A/B/C 原件仍在 `w3/cell-A|B|C/`,没动;本件把它当对照引用。

## 0. 一句话结论

1. **崩是渲染进程的 V8 堆 OOM,不是 CDP 远程操作本身的问题。**三份原文都在应用自己的 stderr 里(`app-stdout.log`):上一轮格 A、格 B 与本轮格 B 的崩溃都带 `<--- Near heap limit --->` 和 `V8 javascript OOM (CALL_AND_RETRY_LAST)`。
2. **收件箱那两条挪走以后:分镜阶段页挂上、零求值等 5 分钟不崩(格 A);再加 120 次求值窗口内也不崩(格 B);停首页 120 次求值不崩(格 C)。**所以「持续 CDP 求值」不是崩的条件。
3. **崩的前提是参考图上传风暴在刮。**风暴把渲染进程的 JS 堆顶在天花板底下来回摆(分镜阶段页 1.3–2.7 GB、工作台页 1.9–3.4 GB 锯齿;上一轮 OOM 那一刻堆是 2785 MB),这时候任何额外的一大块分配都能把它顶破:
   - 收件箱里 46 MB 的回写项:带它的 4 次全部在取回后 2–12 秒内崩(L6 两次、上一轮格 A/B);
   - 点开悬浮球:本轮格 B 窗口满后点了一下,2.7 秒后崩;
   - 切阶段:格 0(冒烟脚本)切到「小说导入」后 1.13 秒崩。
4. **风暴不在时,同样的事都不崩。**格 E(落在工作台页,没有风暴)把那两条回写项取回、落账、机检 175/175、ack 全走完,堆只从 182 MB 瞬时涨到 617 MB;格 O 在分镜阶段页挂上 1 秒后用悬浮球切到工作台,切成了,之后待满 5 分钟。
5. **风暴只在「一进项目就落在分镜阶段页」时刮**:5 分钟 5.5 万–5.7 万条 400(约 190 条/秒)、200 为 0;落在工作台页只刮一轮 49 条就安静(格 E),从工作台页用悬浮球切回分镜阶段页也只再刮一轮 77 条(格 E′)。每轮到底多少张、是谁把一轮接一轮地发起,本轮没量到(见 §8 ①)。
6. ③悬浮球:后台窗口里点得开、切得走(格 O)。修法建议不变——占位分支加返回钮。
7. 「引擎起」维度本轮测不了(计划 §0.1 第 2 条:克隆里没有引擎),如实记。

## 1. 场地、前置与耗时

| 项 | 读数 | 出处 |
| --- | --- | --- |
| 克隆 | `/var/folders/1k/2665d1ms78vgwtdwp5166gww0000gn/T/mystudio-project-workflow-run-msLYUG`(12:51 由旧包 `79e91091…` 那一跑留下;带 `.mystudio-smoke-keep-clone`) | `run-0/clone-path.txt`;`w3/run2/99-wrapup.txt` |
| 装机包 | `3eb1eab85bbc5fa3fd44cfb874940e3ae83c3b3773cc4bf725b4d3615c2a6ac6`,`app.asar` mtime 2026-12-02 13:04:38、286472685 字节 | 本轮现读落文件的 **22 次**全部相同(开工 18:49:52;格 E、E′ 放回时各一次;六格各「起前/起后/收尾」三次;收尾 19:26:05),另有 4 次在工具输出里,也相同 | 各格 `cell-*.log` 与 `00-pre-and-inbox-hold.txt`、`99-wrapup.txt` |
| 开工时残留的克隆应用进程 | **没有**(`ps` 里命令行带 `--user-data-dir=<克隆>` 的进程为空,17:26:16 与 18:45:51 各查一次);没有需要结束的进程 | 本件 §10 |
| 硬前置(每格起前,驱动自带) | 17001/17595/9333 无监听;无漫影进程、无 ComfyUI 引擎进程;`remote-engine.json` 不存在;在用输入目录 504 行 mtime 基线;六格全过 | `cell-A|B|C|O|E|E2.log` 的「硬前置」段 |
| 收件箱挪存(18:50:10) | `mkdir <克隆>/inbox-hold` → `mv` `bridge-inbox/00000001.json`(26587646 字节,sha256 `a863127e…`)、`00000002.json`(19630134 字节,sha256 `5a7630d9…`)过去;`.sequence.json` 没动(sha256 `af034302…`,内容 `{"lastId": 2}`)。挪存前后哈希相同 | `00-pre-and-inbox-hold.txt` |
| 收件箱放回 | 格 E(19:16:48)与格 E′(19:21:40)各一次,都是**从 `inbox-hold` 拷贝**回原路径原名(`inbox-hold` 留底,因为应用 ack 时会删收件箱里的件,`apps/backend/comfyui/bridge_inbox.py:116`);放回件哈希与原件相同 | 同上 |
| 起法 | `MYSTUDIO_SMOKE_BACKGROUND=1 "/Applications/漫影工作室.app/Contents/MacOS/漫影工作室" --remote-debugging-port=9333 --user-data-dir=<克隆>`(窗口不显示) | `w3_cell.sh` 的 `launch()` |
| 预计耗时(开工前写的) | 格 A 约 5.5 分钟、格 B 约 7–8 分钟、格 C 约 6.5 分钟、格 O 约 7 分钟、格 E/E′ 各约 3.5 分钟,加收尾约 15 分钟 | 返回值没有 notes 字段,记在这里 |
| 实际耗时 | 18:49:52 开工;格 A 18:50:39–18:56:01、格 B 18:56:59–19:02:30、格 C 19:05:46–19:10:55、格 O 19:11:10–19:16:33、格 E 19:16:57–19:18:39、格 E′ 19:21:40–19:23:40;19:28:35 跑完 audit。每格都在 10 分钟以内 | 各格 `cell-*.log` |

驱动脚本:`/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w3_cell.sh`(上一轮写的;本轮改了五处:证据目录另起 `w3/run2/`、每次 CDP 调用外层闹钟 25 秒、新增格 E/E′/收件箱守卫、收尾时按 diagnostics 的 reason 定崩没崩、JS 堆被动读数改成可选)。上一轮版本留底在 `w3/run2/w3_cell.sh.first-round-1624.bak`(sha256 `1ba3a99e…`)。零求值自查:`grep -c 'Runtime.evaluate' w3-cells.mjs` → 0(18:48 现跑);该工具只走 `DOM`/`Input`/`Performance`/`Memory` 四个域。

## 2. 格账表:格 × 崩/不崩 × 上传条数 × 求值次数 × 挂载证据

上传条数 = 本格 sidecar 日志里 `POST /comfy/bridge/reference` 的 200 / 400 条数(整格最终计数)。求值次数 = 挂上面板之后发的 `Runtime.evaluate` 次数(预热那 1 次不算,六格都是起前 1 次)。挂载证据 = `GET /comfy/bridge/writebacks` 条数 + DOM 域读到的 `[data-workflow-active-stage]`。

| 格 | 落点与做法 | 收件箱 | 崩不崩 | 上传 200 / 400 | 求值 | writebacks | 一句话 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **A** | 落分镜阶段页,挂上后零求值,等 300 秒 | 空 | **不崩** | 0 / **55075** | 0 | 61 | 挂上且上传(全 400),风暴照刮 |
| **B** | 同 A,挂上后每秒 1 次 `1+1` 共 120 次,再等到满 300 秒 | 空 | **窗口内不崩**;窗口满后做 ③,点开悬浮球 2.7 秒后 **OOM 崩**(19:02:20.942) | 0 / **57347** | 120(120 次全回 `2`) | 61 | 求值不是崩的条件 |
| **C** | 停首页不进项目,120 次求值,观察到 300 秒 | 空(没挂面板) | **不崩** | 没有面板,0 条 | 120(全回 `2`) | 0 | 对照:首页怎么求值都不崩 |
| **O(③)** | 落分镜阶段页,挂上 1 秒后用悬浮球切到工作台,再等 300 秒 | 空 | **不崩** | 0 / **53642** | 0 | 61 | ③:切得走;风暴跟着刮到工作台页 |
| **E** | 落**工作台页**(存盘记的阶段已被格 O 改了),两条在位,零求值等 90 秒 | 两条 | **不崩** | 0 / **49** | 0 | 19(90 秒) | 取回 → 落账 → 机检 → ack 全走完;没有风暴 |
| **E′** | 落工作台页 → 悬浮球切回分镜阶段页,两条再放回,零求值等 90 秒 | 两条(候选已落过账) | **不崩** | 0 / **98** | 0 | 20(90 秒) | 取回 → 「已应用」→ ack;切回后只刮一轮 77 条 |

对照(不是本轮跑的,只引用原件):

| 对照 | 条件 | 崩不崩 | 400 条数 | 出处 |
| --- | --- | --- | --- | --- |
| 上一轮格 A(14:25) | 分镜阶段页落点,**两条在收件箱**,零求值 | **崩**,挂上后 12.5 秒(06:25:45.143Z) | 15 | `w3/cell-A/cell-A.log`、`w3/cell-A/app-stdout.log` |
| 上一轮格 B(16:25) | 同上 + 求值 | **崩**,挂上后 10.7 秒(08:25:32.746Z),求值发到第 6 次 | 13 | `w3/cell-B/` |
| L6 会话 2(13:47) | 同上 | **崩**,挂上后 12.4 秒 | 13 | `l6-readings.md` §4 |
| L6 会话 1(13:31) | 分镜阶段页落点后切到工作台,投两条回写 | **崩**,消费器取回后约 2 秒 | 10292 | `l6-readings.md` §3 |
| 格 0(冒烟脚本,12:54,旧包) | 分镜阶段页落点,收件箱空 | **崩**,挂上后约 165–181 秒,切到「小说导入」后 1.13 秒 | 30852 | `run-0/readings.md` §3 |

读表要点:
- 「挂上但不上传」这一支**没有出现**:分镜阶段页一挂上就刮风暴,所以格 D 不用做。
- 带收件箱两条 + 分镜阶段页落点:4 次 4 崩,都在取回后 2–12 秒;收件箱清空 + 分镜阶段页落点:本轮 2 次(格 A、格 B 的窗口期)300 秒内 0 崩;格 0 那次是切阶段后 1.13 秒才崩的。
- 格 E、E′ 的 writebacks 只有 19 / 20 条,是因为窗口只有 90 秒(每 5 秒 1 拍);按「5 分钟 ≥50 条」的口径这两格**不能算挂载证据成立**,面板挂上只有 DOM 证据(阶段属性 + 落点快照)。

各格汇总(条数、曲线、内存范围)机器生成件:`w3/run2/final/summary-all-cells.txt`(脚本 `w3/run2/summarize_cells.py`,只读)。

## 3. 各格明细

### 格 A(18:50:39–18:56:01;`cell-A.log`、`cell-A/`)

| 时刻 | 读数 |
| --- | --- |
| 18:50:40 | 起;主进程 PID 21618;约 2 秒后 9333 出现 1 个 page target |
| 18:50:43 | 预热(第 1 次就成,页内 602 毫秒):`{"running":true,"setupStage":"ready"}`;17595 有监听(sidecar PID 21722);17001 无监听 |
| 18:50:44 | 首页落点:`stage=null`,`.studio-sidebar` 在,项目卡在 |
| 18:50:44→18:50:55 | 真鼠标点项目名「道劫」(272,670);10.2 秒后侧栏导航按钮够 10 个 |
| 18:50:55–57 | 真鼠标点「显示侧栏」→ 点「MY 工作流」 |
| **18:50:58** | **T0 面板挂上**;落点 `storyboard`;`.studio-sidebar` 不在 DOM(沉浸布局),悬浮球在 |
| 18:50:58–18:55:58 | 零求值等 300 秒(只读文件判崩);窗口满,diagnostics 没有新的 gone |
| 18:55:58 | DOM 域读数 rc=0:仍是 `storyboard`,悬浮球在 |
| 18:55:59 | sidecar:行数 55437,writebacks 61,ack 0,**reference 200=0、400=55075**,`engine/start` 9 次,`bridge/actions` 403 × 24,`Bad request syntax` × 24 |
| 18:56:00 | 结束克隆主进程;17595/9333/17001 全空;指纹与开工相同;在用输入目录 504 行 diff 为空 |

- 风暴曲线(相邻两次状态轮询之间的 400 条数,74 个区间):`0,0,0,0,27,419,823,807,841,…`;非零区间 70 个,最小 27、中位 910、最大 994;每次 `engine/start` 所在区间有一个低谷(125/178/199/246/286/297/306)。与格 0 同形(爬坡后平稳)。
- 渲染进程 RSS(ps 每秒采样):326 MB → 2.0–4.0 GB 之间摆,最大 4015 MB。

### 格 B(18:56:59–19:02:30;`cell-B.log`、`cell-B/`)

| 时刻 | 读数 |
| --- | --- |
| 18:57:00 | 起;主进程 PID 33071 |
| 18:57:17 | **T0 面板挂上**,落点 `storyboard` |
| 18:57:18–18:59:17 | 每秒 1 次 `Runtime.evaluate` 的 `1+1`:120 次全回 `2`(每次调用套 8 秒闹钟) |
| 18:59:48–19:00:04 | 手工补了 6 次被动堆读数(Performance/Memory 域,不是求值;`cell-B/passive-heap-during-window.txt`):JS 堆已用 1339 → 2689 → 2397 → 2113 → 1884 → 1569 MB;DOM 节点 430 → 1728 → 640 |
| 19:02:17 | 窗口满 300 秒,没有新的 gone;DOM 域读数 rc=0,仍是 `storyboard` |
| 19:02:18 | ③ 开始:真鼠标点悬浮球(1352,852);5 毫秒后 `[data-orb-section="stages"]` 出现,`data-state="open"` |
| 19:02:19→19:02:27 | 真鼠标点「视频工作台」:`Input.dispatchMouseEvent` 8 秒没应答(rc=4) |
| **19:02:20.942** | diagnostics 第 134 行:**`Renderer process gone reason=crashed exitCode=5`**(挂上后 303.9 秒;点悬浮球后 2.7 秒) |
| 19:02:28 | sidecar:行数 57636,writebacks 61,**400=57347**、200=0,`engine/start` 9 次 |
| 19:02:29 | 结束克隆主进程;端口全空;指纹相同;输入目录 diff 为空 |

- 崩时风暴还在刮(崩前 8 秒 sidecar 日志每秒涨 140–290 行);风暴随渲染进程一起停。
- 驱动的 SUMMARY 行写的是 `crashed=0`(当时它的崩判定只盯窗口期),本件按 diagnostics 记「崩」;崩点前后的手工补录在 `cell-B/crash-artifacts-orb-crash-supplement.txt`。脚本已在格 C 之前改成收尾时按 reason 定。

### 格 C(19:05:46–19:10:55;`cell-C.log`、`cell-C/`)

- 停首页:`stage=null`,`.studio-sidebar` 在;不进项目。
- 120 次求值全回 `2`(19:05:52–19:07:51),之后观察到 19:10:52 满 300 秒;DOM 域读数 rc=0,仍在首页。
- sidecar 日志 7 行(没有面板,没有请求);JS 堆已用 58–888 MB(2 秒一拍,142 条);RSS 320–1808 MB。**不崩。**

### 格 O:③悬浮球切换实测(19:11:10–19:16:33;`cell-O.log`、`cell-O/`)

| 时刻 | 读数 |
| --- | --- |
| 19:11:27 | T0 面板挂上,落点 `storyboard`;`.studio-sidebar` 不在 DOM |
| 19:11:28.06 | 切换前快照:`stage=storyboard`,悬浮球在 |
| 19:11:28 | 真鼠标点 `[data-workflow-orb]`(1352,852) |
| 19:11:28.57 | `[data-orb-section="stages"]` 出现(5 毫秒),`data-state="open"`(不用再点展开) |
| 19:11:30 | 真鼠标点 `[data-orb-stage-item="workbench"]`(「视频工作台」,1228,707.5) |
| 19:11:34.94 | `[data-workflow-active-stage="workbench"]` 出现(等了 4.3 秒) |
| 19:11:35 | 切换后快照:`stage=workbench`,**`.studio-sidebar` 回到 DOM** |
| 19:11:35–19:16:28 | 在工作台页待满 300 秒,不崩 |
| 19:16:28 | sidecar:writebacks 61,**400=53642**、200=0 —— 风暴跟着刮到工作台页 |

- 全程零求值(DOM 域定位 + `Input.dispatchMouseEvent` 真鼠标)。
- JS 堆(1 秒一拍):首页 71–530 MB;进项目 1570–1648 MB;挂上时 842 MB;切换后在工作台页 1.9–3.4 GB 锯齿(最大 3368 MB);RSS 最大 6529 MB。没崩,但一直在天花板边上。

### 格 E(19:16:57–19:18:39;`cell-E.log`、`cell-E/`)

| 时刻 | 读数 |
| --- | --- |
| 19:16:48 | 两条从 `inbox-hold` **拷贝**放回收件箱(原路径原名,哈希相同) |
| 19:17:05 | T0 面板挂上;**落点 `workbench`**(格 O 切换后被存盘记下来了;进项目只用了 0.3 秒,落在分镜阶段页的格是 8.5–10 秒) |
| sidecar 第 12 行 | `GET /comfy/bridge/writebacks?cursor=0&include_image=1` 200 —— 46 MB 取回 |
| sidecar 第 37 行 | `POST /comfy/bridge/writebacks/ack` 200 —— 落账后确认 |
| 19:17:06.456 / 07.259 | 两条候选落盘:`h3-sb-chapter-001-008-2`(bridgeItemId 1,sha256 `5e68b5c2…`)、`h3-sb-chapter-001-008-3`(bridgeItemId 2,sha256 `804a7f0b…`);机检都是 `passed`、175/175 帧、可解码、有音轨(`l6_read_s08.py` 19:20:03 读) |
| 19:18:36 | 窗口满 90 秒,不崩;仍在 `workbench` |
| 19:18:36 | sidecar:行数 149,writebacks 19,**ack 1**,**400=49**、200=0(只有一轮) |

- S08 在役字段没变:outputVersion 24、audioMix mixed、mediaRef 同前、`videoReview` 键不存在(候选是待人审,不动在役)。
- JS 堆:挂上时 182 MB → 取回落账期间 288–617 MB → ack 后回落到 86–130 MB;RSS 最大 1405 MB。**取回并落账这 46 MB 的瞬时堆增量约 430 MB。**
- 收件箱被应用自己 ack 清空(`bridge_inbox.py:116` 的 `unlink`);`inbox-hold/` 里两件留底还在,哈希与 18:50 挪存前相同。不是删,是应用的正常 ack。
- 与 L6 的差别:落点是工作台页、没刮风暴,所以没复现 L6 的崩法——于是加做格 E′。

### 格 E′(驱动里的格名 E2;19:21:40–19:23:40;`cell-E2.log`、`cell-E2/`)

| 时刻 | 读数 |
| --- | --- |
| 19:21:40 | 两条再从 `inbox-hold` 拷贝放回收件箱(此时两条候选已落过账,消费器会判「已应用」) |
| 19:21:56 | T0 面板挂上,落点 `workbench` |
| sidecar 第 11 / 18 行 | 取回(46 MB)→ ack(7 行之后;没有落账动作) |
| 19:21:58–19:22:00 | 真鼠标点悬浮球 → stages 区 `open` → 点 `[data-orb-stage-item="storyboard"]`(1228,655.5)→ 0.5 秒后阶段属性变成 `storyboard`,`.studio-sidebar` 从 DOM 消失;**T0 重设为 19:22:00** |
| sidecar 第 47–123 行 | 切到分镜阶段页后**只刮了一轮:77 条 400**,然后每 5 秒 4 行的安静节拍 |
| 19:23:30 | 窗口满 90 秒,不崩;仍在 `storyboard` |
| 19:23:30 | sidecar:行数 206,writebacks 20,ack 1,**400=98**、200=0 |

- JS 堆 103–664 MB(取回那一下 448–664 MB);RSS 最大 1438 MB。
- 存盘记的阶段在 19:22:00 被写回成 `storyboard`(`core-d58a511e.json`)——克隆现在又会落在分镜阶段页了,和本轮开工前一样。
- E′ 不等于 L6 的条件(没有落账动作),只能说明「风暴不在时,在分镜阶段页上取回 46 MB 不崩」。

## 4. 崩溃物读数

本轮新增一次崩(格 B,19:02:20.942);格 E、E′ 没崩,所以没有新的转储可读。

| 项 | 读数 | 出处 |
| --- | --- | --- |
| diagnostics | 克隆 `logs/diagnostics/diagnostics-2026-12-02.jsonl` 现共 209 行,`Renderer process gone` 7 行:第 16/33/50/77/92/134 行是 `crashed exitCode=5`,第 105 行是 `killed exitCode=15`(上一轮格 C 收摊时被 SIGTERM)。本轮只新增第 134 行 | `w3/run2/final/diagnostics-final.jsonl` |
| 应用 stderr 里的 OOM 原文(格 B) | `[33121:1202/190220.534913:ERROR:electron/shell/renderer/oom_stack_trace.cc:148]` / `<--- Near heap limit --->` / `Heap: used=611.7MB limit=4192.0MB` / 两条 `Mark-Compact (reduce) … last resort; GC in old space requested` / `V8 javascript OOM (CALL_AND_RETRY_LAST)` | `cell-B/app-stdout.log:18-27` |
| 上一轮两份 OOM 原文(同一包、同一克隆,只读引用) | 格 A(14:25:44):`Heap: used=2785.4MB limit=4192.0MB`;格 B(16:25:32):`used=2785.5MB`。上一轮格 B 的被动堆读数:挂上时 924 MB,7 秒后 1819 MB,再下一次读就超时(渲染进程已没) | `w3/cell-A/app-stdout.log`、`w3/cell-B/app-stdout.log`、`w3/cell-B/metrics.log` |
| `.dmp` / Crashpad / Crash Reports | 克隆里(maxdepth 4)没有;生产 userData 下也没有 | 各格 `crash-artifacts.txt`;`w3/00-pre-initial.txt` |
| 系统崩溃报告 | `~/Library/Logs/DiagnosticReports` 与 `/Library/Logs/DiagnosticReports` 里 18:50 之后没有新文件;`log show --predicate 'process == "ReportCrash" OR process == "crashreporterd"'`(19:02:15–19:02:36)只有表头 | `cell-B/crash-artifacts-orb-crash-supplement.txt` |
| 系统日志旁证 | `fontd: … invalidated because the client process (pid 33121) either cancelled the connection or exited`,19:02:20.841 —— 渲染进程死在 19:02:20.84,主进程 0.1 秒后记了 gone | 同上 |
| `exitCode=5` | 本机 `kill -l 5` → `TRAP`。推断(没读 Chromium 源):是主动触发的崩溃(OOM_CRASH 一类),不是段错误(那是 11) | 现跑 |
| Windows 的 `-2147483645` | = `0x80000003`(断点)。推断:与 macOS 的 5 是同一类主动崩溃在两个平台上的不同表现 | 现跑换算 |

一个没解开的点:格 B 崩的那一下 OOM 原文写的是 `used=611.7MB`,而同一格 3 分钟前主窗口的堆是 1.3–2.7 GB——对不上。两种可能,本轮都没核:渲染进程里还有别的 isolate(比如某个 worker)被主 isolate 占满的堆挤死;或者那一刻主 isolate 刚被回收到 611 MB 就要一块很大的连续内存。上一轮两份是 2785 MB,和「堆被顶满」对得上。

## 5. ③悬浮球能否从分镜阶段页切走(实测)

| 次 | 条件 | 结果 |
| --- | --- | --- |
| 1(格 B 末尾) | 分镜阶段页已挂 300 秒、风暴一直在刮、堆 1.3–2.7 GB 摆动 | 点悬浮球**点得开**(stages 区 5 毫秒出现、`open`);接着点「视频工作台」时 `Input.dispatchMouseEvent` 8 秒没应答——渲染进程在点开悬浮球 2.7 秒后 OOM 了。**没切成。** |
| 2(格 O) | 分镜阶段页刚挂上 1 秒 | **切成了**:悬浮球点开 → 点「视频工作台」→ 4.3 秒后 `data-workflow-active-stage="workbench"`,侧栏回到 DOM;零求值。之后在工作台页待满 300 秒。 |
| 反向(格 E′) | 工作台页 → 分镜阶段页 | 切成了(0.5 秒)。 |

结论:
- 「没有返回入口」实为「只能靠悬浮球」——`Layout.tsx:178-200`:studio 里处于 storyboard/imageWorkflow 阶段时只渲染 `<StudioView />` 和 `<AppOrb />`,侧栏、面包屑都不渲染(注释原文「悬浮球=唯一导航枢纽」);`ComfyCanvasStudio.tsx:751-771` 引擎未跑时的占位分支(「ComfyUI 已就绪 / 启动」)里没有返回钮,其余几个占位分支(`:654-748`)也都没有。与窗口显不显示无关。
- 悬浮球本身在后台窗口里能用真鼠标点开、切走;但在风暴顶着堆的情况下,点开它这一下就可能把渲染进程顶爆(格 B 那次)。这是 ② 的病,不是导航的病。
- L6 会话 1、会话 2 也都是靠悬浮球切过去的(`l6-readings.md` §3、§4)。

## 6. Windows 只读旁证

命令(计划 W3 第 5 步原文,18:55:17 现跑,`ssh rc=0`):

```
ssh -o BatchMode=yes -o ConnectTimeout=8 zbj@192.168.0.101 "powershell -NoProfile -Command \"Get-Content 'E:\IP\漫影工作室\logs\diagnostics\diagnostics-2026-12-01.jsonl' | Select-String -Context 6,2 'Renderer process gone'\""
```

抓到 2976 字节,与上一轮 16:25 的抓取件逐字节相同(sha256 `c1f2fec9…`);解码件 `w3/run2/windows-diagnostics-1201.txt`。崩前 6 行、崩后 2 行:

| 时间(UTC) | 级别 | 内容 |
| --- | --- | --- |
| 14:13:05.138 | info | `Renderer finished loading`(本地 22:13:05) |
| 14:13:05.522 / 05.531 | info | `[App] Startup maintenance started / finished`(durationMs 9) |
| 14:15:42.053 / 42.128 / 42.137 | warn | 三条 `Renderer console message`(consoleLevel 2):`[StudioWorkflowShardedStorage] studio-workflow/README.md 与权威模板不一致 md5: 现场=… 模板=…`、`项目…README.md 与权威模板不一致…`、`backups/README.md 与权威模板不一致…`;来源 `project-storage-elABVNbs.js` 第 1160 行 |
| **14:15:56.615** | **error** | **`Renderer process gone`,`reason=crashed`,`exitCode=-2147483645`**(本地 22:15:56.615) |
| 14:28:33 | debug | TTS `/health` 请求(下一次开应用) |

- Windows 那次崩在「打开项目(存储初始化打出三条 README md5 告警)」之后 14.5 秒,和 Mac 上「进项目后十几秒崩」的节拍对得上。
- 没拿到的:Windows 侧渲染进程的 stderr(OOM 原文)、当时的收件箱状态、sidecar 访问日志——本轮只读了一条日志,没再扩。那三条 README md5 告警没深究。

## 7. 顺带发现(都不在四问题清单里,记下备查)

1. **第二种 400。**格 A 的 sidecar 日志里有 24 条 `POST /comfy/bridge/actions HTTP/1.1" 403`,紧跟 24 条 `code 400, message Bad request syntax ('{"kind":"workbench-open","note":"wb-open-mx60cobm-1","originProjectId":"proj-01","originEpisodeId":"chapter-001"}')`。原因在代码里:`server.py:529-533` 的 `do_POST` 鉴权不过就直接回 403 并 `return`,请求体没读(`_read_json` 在 `:453-461`,这条路上没走到);连接是 keep-alive,没读完的请求体被当成下一行的请求行,于是多出一条 `Bad request syntax` 的 400。发 `workbench-open` 的是引擎侧的 `apps/backend/comfyui/my_nodes/web/workbench-loader.js:348`,令牌取自 `bridge-action.js:24-33`(同源 `/my_bridge/config`;克隆里没有引擎,令牌是空的)。格 A 之外各格这一对计数是 0。
2. **`assets:batch-match` 起不来。**每格的 `app-stdout.log` 都有 `Error occurred in handler for 'assets:batch-match': Error: spawn E2BIG`(diagnostics 里 `namesCount: 11657`):11657 个名字走命令行参数,超过了参数长度上限。格 O 里出现两次。
3. **克隆里每 30 秒左右拉一次引擎**:分镜阶段页 5 分钟 `POST /comfy/engine/start` 9 次(每次后面跟 1–2 次 `GET /comfy/jobs/<id>`),工作台页 90 秒 3 次;全失败(克隆没有 venv)。每次拉引擎所在的 5 秒区间风暴有一个低谷。出处:`ComfyCanvasStudio.tsx:644-652`。
4. **进项目耗时差 30 倍**:落在分镜阶段页时点项目名到侧栏导航出现要 8.5–10 秒(A 10.2 秒、B 10.0 秒、O 8.5 秒),落在工作台页 0.3 秒(E 327 毫秒、E′ 352 毫秒)。
5. **L6 没走完的那半截,在风暴不在时是通的**:格 E 里两条回写项落账、机检 175/175、待审候选出现——正是 L6 第 8 步等的「8 秒内出现两条 pending-review 候选、机检 175/175」。L6 两次没等到,是因为渲染进程在落账那一两秒里被风暴挤崩了。

## 8. 修法建议(只是建议,一行产品代码没改)

行号都是本轮读的工作树(`git status` 里这些文件都干净,没有别的会话的在途改动)。

### ① 参考图上传 400 风暴(② 的根子;归 W2 台账,这里给本轮读数)

读到的代码事实:
- 上传前只探 sidecar 活没活,不探引擎通不通:`comfy-sidecar-bridge.ts:172-175`(`comfySidecarRequest` 只过 `sidecarLikelyUp`),`:988-1004`(`uploadBridgeReference` 失败返回 null)。服务端 `uploads.py:35-37`(`recorded_port()` 有值就往下走)、`:56-66`(往 `127.0.0.1:17001/upload/image` 发,连不上就 `EngineOpError`)→ `server.py:1108-1120` 回 400。
- 失败不缓存:镜缩略图 `storyboard-overview-sync.ts:89-101`(best-effort,失败不计数不缓存);资产封面 `:124-139`(`assetCoverNameCache` 只在成功时 `set`,`:137`)。
- 没有单飞锁:`:164` 指纹相同就返回;`:165` 上传镜缩略图;`:171` 上传资产封面;**`:175` 才写指纹**。一轮没跑完,下一个 5 秒 tick(`ComfyCanvasStudio.tsx:468`)照样再起一轮;引擎 `running` 假→真时还会清掉指纹再补一轮(`ComfyCanvasStudio.tsx:603-616`,`storyboard-overview-sync.ts:188-190`)。
- 每张图的代价:整图读成 base64(`comfy-execute.ts:390-399` → `readAsBase64`)→ `prepareReferenceImageForTransfer`(`image-transfer.ts:136-170`)里先 `atob` 整张图只为量长度(`:31-36`、`:140`)、再 `new Image()` 解码整图(`:92`)、再画 canvas、`toDataURL`(`:107-116`),再 `atob` 量一次(`:163`)。

建议,按先后:
1. **引擎不通就不传。**`syncStoryboardOverviewToLibrary` 开头看引擎状态:没在跑直接返回(指纹不缓存,等引擎起来时走现有的 `invalidateOverviewSyncForEngineStart` 补跑)。一行闸就能把 5 万条 400 变成 0 条。
2. **加单飞锁。**模块级 promise,一轮在跑时后来的调用等它,不再叠层。
3. **失败退避。**一轮里有上传失败,按指数退避(5 秒起、封顶 60 秒)再试;别每 5 秒从头来。服务端也可以把「引擎不可达」从 400 改成 503 + 专门的错误码,让前端能分辨「参数错」和「引擎没起」。
4. **量一下再定第四刀。**本轮量到:风暴只在「一进项目就落在分镜阶段页」时刮;落在工作台页一轮 49 张、切回分镜阶段页一轮 77 张就停。每轮多少张、是谁一轮接一轮地发,没量到——建议在 `syncStoryboardOverviewToLibrary` 里加两行计数日志(调用来源、本轮张数、耗时)跑一次冒烟就知道。
5. **降每张图的内存代价**(风暴止住后再做也行):缩略图按「源路径 + 版本戳」缓存;量长度别用 `atob` 整张(base64 长度乘 3/4 就是字节数);解码缩放放到 worker 里(`createImageBitmap` 的 resize 选项)。

### ② 远程操作时渲染进程崩溃

因果链(本轮读数):风暴 → 堆在天花板边上来回摆 → 额外一大块分配 → OOM。证据见 §0 第 3、4 条与 §4。

建议:
1. **先修 ①。**风暴不刮,堆就回到 100–900 MB(格 C、E、E′ 的读数),下面这些都不是崩的条件了。
2. **回写项别每 5 秒整包重取。**`comfy-sidecar-bridge.ts:881` 轮询固定带 `include_image=1`,`comfy-bridge-writeback-consumer.ts:228` 每次都从 cursor 0 重取;一条落账失败就 `break` 不 ack(`:342-345`),下一拍又把 46 MB 原样取回。建议:轮询先要清单(`include_image=0`),有新项再单独取那一条的载荷;落账失败的项做退避并给用户看得见的提示,别无限重试。
3. **落账那一二的瞬时分配再压一压**(本轮量到约 +430 MB):`decodeBase64`(`:122-127`)先 `atob` 出一个二进制字符串再逐字节拷进 `Uint8Array`,可以改成 `fetch` 直接取 `arrayBuffer`/`Blob`,或者干脆让 sidecar 把媒体文件直接写进项目目录、渲染层只拿路径。
4. 冒烟脚本这边:留克隆模式下渲染进程崩了以后 CDP 求值会永久挂起,脚本要自己套闹钟(L6 §10 第 5 条,本轮每格都套了)。

### ③ 画布阶段页没有返回入口

- 修法照计划:在 `ComfyCanvasStudio.tsx` 的占位分支(`Center`,`:839-845`)里加一个「返回 / 切换阶段」钮,走和悬浮球同一个 `handleStageChange`(`useWorkflowStageState.ts:21-35`)。
- 注意 `handleStageChange` 会先查视觉风格与导演手册是否已选,没选就 toast 拒绝(计划 §0.2)。所以还得留一条不过这道门的退路,比如「回项目概览」,否则没选风格的用户在占位页上还是出不去。
- 实测补充:悬浮球在后台窗口里能用真鼠标点开、切走(格 O),不需要开可见窗口亲看。

### ④ 待审区已驳回行不显示镜号(计划说证据已够,本轮只核了行号)

- `video-pending-review-section.tsx:117-126`:`rejectedRows.map` 的回调里没有取镜,只渲染「已驳回」和原因;同文件 `:104` 待审行有 `<span>S{…}</span>`。建议 map 回调里取镜、在 `:122` 前加同款 S 号 span;`:130-144` 的已审历史行同样没有镜号,可一并补。文件干净,无在途改动。

### 顺带发现的两条

- `server.py:531-533`(`do_POST`)和 `:614-616`(`do_DELETE`)鉴权失败回 403 前先把请求体读完(按 Content-Length,设上限)或直接 `self.close_connection = True`,免得连接错位多出 `Bad request syntax` 的 400。
- `assets:batch-match` 把 11657 个名字塞进命令行参数(`spawn E2BIG`):改成走 stdin 或临时文件。

## 9. 没做 / 没核的(如实)

| 项 | 状态 |
| --- | --- |
| 格 D | 没做。格 A 是「挂上且上传(全 400)」,不是「挂上但不上传」,计划里的触发条件没命中 |
| 「引擎起」维度 | 没测。克隆里没有引擎(计划 §0.1 第 2 条) |
| 风暴每轮多少张、谁在高频发起 | 没量到(见 §8 ① 第 4 条) |
| 格 B 那次 OOM 发生在哪个 isolate | 没核(`used=611.7MB` 与主窗口堆对不上,见 §4 末) |
| 格 E、E′ 的挂载证据 | 90 秒窗口只有 19 / 20 条 writebacks,按「5 分钟 ≥50 条」的口径不成立;只有 DOM 证据 |
| 格 E、E′ 的落点 | 都不是「一进项目落在分镜阶段页」(E 在工作台页,E′ 是切过去的),所以这两格没复现 L6 的崩法;L6 崩法的复现靠的是上一轮格 A/B 的原件(同包、同克隆、同落点) |
| 格 E′ 与 L6 条件的差别 | E′ 里两条候选已落过账,消费器走「已应用」直接 ack,没有落账动作 |
| `exitCode` 的含义 | 只做了 `kill -l 5` 和 16 进制换算,没读 Chromium 源 |
| Windows 侧 | 只读了一条日志;没有 OOM 原文、没有收件箱状态;三条 README md5 告警没深究 |
| 转储解析 | 没有 `.dmp`,没有可解析的东西;`minidump_stackwalk`、`dump_syms` 本机没有 |
| 上一轮格 C 的下场 | 上一轮的驱动日志停在 16:35:19(求值发完 120/120),没有收尾行;应用 16:37:19 被 SIGTERM(diagnostics 第 105 行 `killed/15`)。是谁发的信号没查到,不是本轮的事 |
| 「不弹窗、不抢焦点」 | 没有直接观测(没量前台应用);依据只有代码——后台模式不 `win.show()`(`main-window.ts:200-205`,L6 读过);本轮六格每格 9333 都只有 1 个 page target |

## 10. 出过的岔子(如实)

1. **驱动的收摊逻辑误杀了本会话自己的一条命令。**格 E′ 收摊时(19:23:37),`kill_app` 把「命令行里带克隆路径的进程」当成克隆残留,对 PID 43902 发了 SIGTERM。核实:那是本会话的 zcode 工具壳(命令行里的快照文件名 `snapshot-zsh-1796208351330-atdu4u.sh` 与本会话一致),当时在跑我写的「等驱动退出」循环,命令里带了克隆路径。不是别的会话、不是漫影或 sidecar;前五格没有出现这一行(`grep -c '残留克隆进程'` 各格为 0,仅 E2 为 1)。驱动之后没再起过。
2. 格 A 的采样器 `sc=` 列恒为 0(子壳起在预热之前,拿不到 sidecar 日志名);格 B 起已改成现取最新一份。格 A 的条数以日志文件最终计数为准。
3. 格 B 的驱动 SUMMARY 写 `crashed=0`(崩在窗口之外);格 C 起脚本改成收尾时按 reason 定,格账里格 B 按 diagnostics 记崩。

## 11. 收尾读数(`w3/run2/99-wrapup.txt`)

- 克隆应用:六格都由驱动结束主进程(SIGTERM,1–2 秒退出),sidecar 自退。19:26:05 复核:命令行带克隆路径的进程 0 个、漫影进程 0 个、**17595 无监听**(lsof rc=1),9333、17001 也无监听。本会话 18:49 以来起过的进程一个都不剩。
- **`python3 -I -B /Users/zhengbingjin/Project/Github/MYStudio/apps/build/scripts/store_snapshot_guard.py audit` → 退出码 0**:「清单登记 12404 | 盘上实际 12404 | 登记了但文件不在 0 | 盘上有但未登记 0 | 结论: 一致」,应用未在驾,对照快照 `/Volumes/郑冰津/MA/快照/20261202-191951-fix-1201-s16-pre`(19:28:35 跑)。
- 生产零写(本实验):生产清单哈希仍是 `1b5e7f78…`(A1,mtime 12-01 23:43:28);在用输入目录 504 行与开工前 diff 为空;`remote-engine.json` 仍不存在;本会话没有写 `/Users/zhengbingjin/Project/IP/MA` 下任何文件。
- **要知会的一件:收尾时发现生产存盘在本轮期间被别的会话写过。**`find store -newer t0`(L6 的 t0 = 13:15:53)数出 4 件:17:01:25 的三件(`storyboards-001-d3acb550.json`、`storyboards-003-6f443fac.json`、`assets-versions-2b96d2f1.json`,早于我第一次起应用 18:50:40)和 19:25:59 / 19:27:27 两次改写的 `chapters/chapter-001/storyboards-002-278b5f72.json`(同名,大小 494169 → 475407)。因果查到的程度:那一刻本会话没有任何应用或命令在跑(最后一格 19:23:38 收摊;19:24:3x–19:26:04 之间没跑命令;生产应用没在跑,它的 diagnostics 最后一行是 13:08);同时段 `IP/MA/backups/store` 下新增 32 件备份,audit 显示对照快照是 19:19:51 拍的 `fix-1201-s16-pre`——是另一个会话在做带快照、带备份的写存盘。不是本实验写的,我没有碰。
- 克隆**没删**(`.mystudio-smoke-keep-clone` 在)。克隆现状给下一个人:收件箱是空的(两条已被应用 ack);两件原件在 `<克隆>/inbox-hold/`(sha256 `a863127e…` / `5a7630d9…`),要用就拷回 `comfyui/bridge-inbox/` 原名;存盘记的阶段是 `storyboard`;克隆存盘里 S08 已有两条待审候选 `h3-sb-chapter-001-008-2`、`-3`(格 E 落的),L6 第 7 步的基线「S08 无候选」已不成立。
- 仓库:`git status --porcelain` 17 行,与开工前逐行相同(三次对拍:18:49、19:11、19:26);HEAD `dfb248178`。本会话新建/修改的东西全在 `.tmp/rootfix-followup-1202/` 下。

## 12. 文件清单

`/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/` 下本轮新建或修改:

- `w3-cells.md`(本件)
- `w3_cell.sh`(改;上一轮版本留底 `w3/run2/w3_cell.sh.first-round-1624.bak`)
- `w3/run2/00-pre-and-inbox-hold.txt`(开工读数、挪存、两次放回)、`99-wrapup.txt`(收尾、audit、归拢)、`engine-input-before.txt` / `-after.txt`、`git-status-before|mid|after.txt`
- `w3/run2/cell-{A,B,C,O,E,E2}.log` 与 `cell-{A,B,C,O,E,E2}/`(每格:sidecar 日志原件、`diagnostics-after.jsonl`、`diagnostics-new-lines.jsonl`、`crash-artifacts.txt`、`app-stdout.log`、`sampler.log`、`metrics.log`(C/O/E/E2)、输入目录前后清单);`cell-B/passive-heap-during-window.txt`、`cell-B/crash-artifacts-orb-crash-supplement.txt`
- `w3/run2/final/diagnostics-final.jsonl`、`final/summary-all-cells.txt`;`w3/run2/summarize_cells.py`(只读汇总脚本)
- `w3/run2/windows-read.txt`、`windows-diagnostics-1201.raw` / `.stderr` / `.txt`

时间:18:49 开工;格 A–E′ 合计约 27 分钟应用运行时间(六次后台起停,每次 1.5–5.5 分钟);19:28 audit;19:35 收笔。GPU 0。
