# AC-T3-2 克隆量法(1203):未量——前置「用户仍离开机器」不满足

- 探测窗:2026-12-03 12:20:15 → 12:31:03(CST),约 11 分钟。全程只读探测:**未起实例、未建克隆、零界面操作、未写 Mac 存盘、未删任何文件**。
- 结论:**未量**。按令「用户回机(空闲不足 120 秒)立即收摊、把没量的写未量」(步骤 0「任一不满足即收工报未量」),步骤 1–5 一步没走。
- 原始输出:`evidence-r4-1203/clone-chapter-ac-t3-2-1203-precondition.txt`(本目录下,156 行;先 `wc -l` 再读全)。

## 步骤 0 前置逐条

| # | 前置 | 跑的命令 | 实测 | 判定 |
|---|---|---|---|---|
| 1 | 外接盘在位 | `ls -ld "/Volumes/郑冰津/MA/快照/"` | `drwx------ 1 zhengbingjin staff 131072 Dec 3 12:12`(目录在) | 满足 |
| 2 | audit 自洽(记作基线) | `python3 -I -B apps/build/scripts/store_snapshot_guard.py audit` | 跑了两次(12:24:29、12:25),输出逐字相同:存盘 `/Users/zhengbingjin/Project/IP/MA/store/studio-workflow`,应用未在驾;对照快照 `/Volumes/郑冰津/MA/快照/20261203-121028-p3-1203-r4-pre`;清单登记 12404 / 盘上实际 12404 / 登记了但文件不在 0 / 盘上有但未登记 0;结论一致;`AUDIT_EXIT=0` | 满足 |
| 3 | Mac 引擎队列空闲 | manifest 现查 `grep -o '"port": *[0-9]*' <引擎家>/manifest.json` → `"port": 17001`;`curl -s -m 3 -o /dev/null http://127.0.0.1:17001/queue`;`lsof -nP -iTCP:17001 -sTCP:LISTEN` | curl exit 7(连接被拒),lsof 0 行 → 引擎没在听,无队列任务可查 | 满足(引擎当时未起) |
| 4 | 用户仍离开机器 | `ioreg -c IOHIDSystem \| grep -o '"HIDIdleTime" = [0-9]*'`(单位纳秒),约 12:20:16–12:31:03 共 47 次 | 全部落在 0.031–9.110 秒,无一次到 120 秒 | **不满足** |

`audit` 子命令只读(`store_snapshot_guard.py:168` 文档串「只读核对」;`:275-302` `cmd_audit` 内无写盘调用),所以收工前照跑基线不违反「不写存盘」。

## 「用户在机」的证据

- 空闲读数:首探 0.057 秒;12:20:44–12:21:02 十次 0.050–1.449 秒;12:22:40–12:22:50 六次 0.059–2.534 秒;12:24:30–12:24:34 三次 0.328–2.378 秒;12:25:27–12:25:50 十二次 0.133–9.110 秒;12:27:55–12:29:03 十三次 0.031–0.774 秒;12:30:49、12:31:03 两次均 0.172 秒。
- 活动来源:`pmset -g assertions` 的 `UserIsActive … com.apple.iohideventsystem.queue.tickle` 断言点名设备——落盘的 5 次(12:28:55–12:29:03)全是 `service:AppleUserHIDEventService product:G502 X eventType:17`,12:25 那次也是它;未落盘的 8 次(12:27:55–12:28:09)里 7 次是它、1 次(12:28:01)是 `serviceID:100001133 … product:USB Keyboard eventType:3`。即活跃源是实体键鼠(一只 G502 X 鼠标、一把 USB 键盘),不是本役——本役全程只跑 shell,没发过任何输入事件。eventType 数字对应的类型名没在本机核到(SDK 里没找到 `IOHIDEventTypes.h`),不硬写。
- 排除项(只数不碰):漫影主进程 0 个;`run-visible-workflow|install-and-smoke|build-mac` 脚本 0 个;`cliclick|Hammerspoon|BetterTouchTool|Karabiner` 0 个;9000–9999 段监听只有 `Google pid=51242 127.0.0.1:9222`(Chrome for Testing,别的会话的,没碰),9333 / 9777 / 9888 不在监听。(首次查端口用的 awk 正则带 `\b`,BSD awk 不认、恒无命中,已作废重查;重查命令与输出在原始输出件末尾。)
- 同机并行会话(未碰):ChatGPT/Codex app-server(pid 88431)名下有数十个 `cua_node/bin/node_repl --require-browser-access`,12:07–12:25 间新起十余个;别的 zcode 会话有 `sleep` 等待环。它们不是采样瞬间点名的活跃源,是否另有贡献未量。

## 没做的(全部未量)

AC-T3-2 全链:留克隆冒烟(步骤 1)、起装机版后台实例(步骤 2)、进克隆项目→工作台→分镜表「编辑」浮层改一字→保存→读状态行→复原→再保存→读状态行(步骤 3)、保存前后真存盘清单 sha256 与 audit 对拍(步骤 4)、退实例删克隆(步骤 5)。无截图、无屏上原文、无耗时。

## 收摊

无实例可退、无克隆可删(`ls -ld "$TMPDIR"mystudio-project-workflow-run-*` → `no matches found`);Mac 存盘零写入;步骤 4 的「保存前后对拍」没走到,只有基线 audit 两次,均一致。

## 重派提示

- 等键鼠空闲 ≥120 秒的窗口再派;探测一条:`ioreg -c IOHIDSystem | grep -o '"HIDIdleTime" = [0-9]*'`,要 ≥120000000000 才动手。
- 本轮前置 1–3 都满足,引擎当时未起——重派时进克隆项目前要先起引擎(1202 定谳:引擎不在时落分镜阶段页会刮 400 风暴)。

---

# 第二次尝试(1203 下午 14:53:17 → 15:10:14):未量——步骤 0 四项全过、步骤 1 冒烟跑完留了克隆,但发车前最后一探键鼠空闲 0.25 秒=用户已回机,步骤 2–4 一步没走

- **结论:AC-T3-2「分镜表改一字保存→读回状态→复原」仍未量。** 本轮做到:步骤 0(前置四项)、步骤 1(留克隆冒烟,`EXIT=0`、`ok=true`)、收摊(删克隆、audit、真存盘指纹对拍)。没做:步骤 2(起实例/补引擎件/起引擎)、步骤 3(进项目→工作台→分镜表「编辑」浮层→改一字→保存→读状态行→复原→再保存→读状态行)、步骤 4(保存前后对拍)。**零界面操作、零保存、本役未起任何实例。**
- **偏差(本役之过,如实记)**:发车命令里那探空闲(14:58:41,`HIDIdleTime` = 254,508,625 ns = **0.25 秒**)**已经读到用户回机,却没做成闸**——命令写的是「打印读数后照常发车」,不是「不足 120 秒就不发车」。结果冒烟在用户在机期间跑了 1 分 57 秒(14:58:41→15:00:38)。冒烟报告自记 `windowVisibility="visible"`、`foregroundViolation=false`、`documentHasFocus=false`;15 个前台采样=ZCode×11、Google Chrome×4(pid 704,15:00:02 起)=冒烟窗口没抢前台、但是可见态。有没有打扰到用户,本役量不了。读到 0.25 秒之后本役再没做任何界面操作。
- 证据夹:`evidence-r5-1203/clone-*`(本目录下)。

## 步骤 0 前置(14:53–14:58,全过)

| # | 前置 | 跑的命令 | 实测 | 判定 |
|---|---|---|---|---|
| 1 | 外接盘在位 | `ls -ld "/Volumes/郑冰津/MA/快照/"` | `drwx------ … Dec 3 14:39`(目录在) | 满足 |
| 2 | audit 自洽(基线) | `python3 -I -B apps/build/scripts/store_snapshot_guard.py audit` | 14:54:03:存盘 `/Users/zhengbingjin/Project/IP/MA/store/studio-workflow`,应用未在驾;对照快照 `20261203-143710-p3-1203-r5-post`;登记 12404 / 盘上 12404 / 缺失 0 / 未登记 0;结论一致;`AUDIT_EXIT=0` | 满足 |
| 3 | Mac 引擎队列空闲 | manifest 现查端口 → `curl http://127.0.0.1:<port>/queue` → `lsof -nP -iTCP:<port> -sTCP:LISTEN` | `"port": 17001`;17001 无监听(lsof 0 行、curl exit 7),17000–17999 段无任何监听;17595(sidecar 固定口)无监听、无 image_gen 进程 → 引擎没起,无队列任务可查 | 满足(引擎未起) |
| 4 | 用户仍离开机器 | `ioreg -c IOHIDSystem \| grep -o '"HIDIdleTime" = [0-9]*'` | 14:53:17 = 8,396 s;14:54:27 = 8,465 s;14:57:38 = 8,657 s | 满足(截至 14:57:38) |

- 排除项(只数不碰):漫影进程 0;`run-visible-workflow|install-and-smoke|build-mac` 脚本 0;`cliclick|Hammerspoon|BetterTouchTool|Karabiner` 0;`$TMPDIR` 下无旧克隆;9000–9999 段监听只有 Chrome for Testing(pid 51242,127.0.0.1:9222,别的会话的,全程未碰)。
- `audit` 只读:`store_snapshot_guard.py:275-302` `cmd_audit` 内无写盘调用,`:167-186` `check_store` 只读(本轮读过原文)。
- 原始输出:`clone-00-precondition.txt`。

## 发车前最后一探(14:58:41)——读到用户回机,没拦住

- 14:57:38 一探还是 8,656.6 s;14:58:41 发车命令里的探针读到 **0.2545 s**——用户在 14:57:38–14:58:41 之间回到机器。命令没有把这个读数做成闸,冒烟照常发车(见文首「偏差」)。
- 之后本役没再发车、没起实例、没做任何界面操作;余下只有只读核对、留证、删克隆。

## 步骤 1 留克隆冒烟(已跑,`EXIT=0`)

- 命令(在派单给的命令上多带了一个 `MYSTUDIO_SMOKE_DEBUG_PORT=9517`——脚本缺省随机取 9400–9799(`run-visible-workflow-smoke.mjs:75-78`),区间含禁用的 9777;9517 发车前核过空置):
  `cd apps && MYSTUDIO_SMOKE_KEEP_CLONE=1 MYSTUDIO_SMOKE_APP_BIN=/Applications/漫影工作室.app/Contents/MacOS/漫影工作室 MYSTUDIO_SMOKE_DEBUG_PORT=9517 npm run smoke:workflow:background:project`
- 14:58:41 → 15:00:38,`EXIT=0`;stdout 34 行已读全(`clone-01-smoke-log.txt`)。启动清扫 `scanned=0 removed=0`;prekill 走 guard 态(`no running MYStudio instance detected`)。
- 报告(`apps/output/automation/background-workflow-project-report.json`,git-ignored,本跑覆盖;扫令牌 0 命中后拷为 `clone-01-smoke-report.json`):`ok=true`、`runtimeProblems=[]`、`failedStages=[]`、`source=real-project-clone`;六阶段全 ready(manuals / novel / script / assets / storyboard / workbench),storyboards=19/19、derivedAssets=3、derivedImageWorkflows=3/3、videoCandidates=7;App pid 90914(冒烟脚本自己收走:`terminated smoke app: pid=90914`),sidecar pid 90996。装机二进制 `Contents/MacOS/漫影工作室` mtime Dec 3 12:02(ls 实看);asar 哈希本轮没核。
- 克隆:`/var/folders/1k/2665d1ms78vgwtdwp5166gww0000gn/T/mystudio-project-workflow-run-e6uNQ6`(带 `.mystudio-smoke-keep-clone` 标记,非符号链接,无 SingletonLock;`du` 3.8G;删前 73,278 个文件)。项目目录 `<克隆>/projects/_p/49dce4c1-64b1-42de-85c2-9f266698aec4`(道劫 / chapter-001「第1章：断剑为谁而鸣」,19 镜);克隆 userData 里**没有** `project-locations.json`(与真存盘隔离)。
- 引擎机器级三件:源引擎家 `remote-engine.json` **不存在**(冒烟日志 `engine routing config was not found`,本役 `ls` 同样 No such file)→克隆里也没有;`manifest.json` 已拷;`remote-image-token.txt` 拷过、冒烟退出时脚本已抹(日志 `remote-image-token.txt scrubbed`;Chromium 缓存目录同时抹除,本役列目录核实两样都不在)。「缺件从引擎家拷回」对第一件无从拷;第三件下一轮起实例前要重拷、收摊要删。
- 冒烟会话走过的路(三份日志 `wc -l` 后读全:sidecar 306 行 / app-stdio 264 行 / diagnostics 81 行;计数见 `clone-06-log-counts.txt`):
  - sidecar 访问日志 301 条**全 200**,4xx/5xx 0;`POST /comfy/bridge/reference` **0**;`POST /comfy/engine/start` **3** 次,其后 `GET /comfy/jobs/*` 6 次;`POST /comfy/bridge/actions` 1 次(`open-shot-image`,冒烟深查腿)+ ack 1 次;`POST /comfy/bridge/storyboards` 21 次;`/comfy/bridge/stage/doc` 0、`/comfy/bridge/writeback` 0——**冒烟没碰任何保存路径,对 AC-T3-2 零证据力**。
  - app-stdio:`Failed to load project file` 22 处(克隆里盘上缺的陈引用;冒烟日志另记「引用的资源在盘上缺失 627 条」);末 5 行(15:00:37)是冒烟脚本收 App 时的 network service / GPU 进程退出与 `Renderer process killed`;`Near heap limit` / V8 OOM 0 行;含 400/500 的行 0。
  - diagnostics:`Renderer process gone`(killed, exitCode 15)恰 1 条,时间 07:00:37.564Z=收 App 那一刻;`sidecar image-gen 退出 code=0` 1 条;error 级 5 条里 4 条是 TTS 运行时 `/health` fetch failed(克隆里没有 TTS 运行时,127.0.0.1:17593)。
- **克隆里引擎起没起来:未量。** 冒烟窗内本役没盯 17001;15:03:03 核时 17001 / 17595 / 9517 均无监听。读码:sidecar 的 `comfy_home()`(`apps/backend/comfyui/manifest.py:89-93`)=环境变量 `MYSTUDIO_COMFYUI_HOME`,否则 `<userData>/comfyui`——克隆的 `comfyui/` 里只有 `ComfyUI/custom_nodes/{my-nodes,viggle-turbo}`(应用启动时部署的)、`bridge-inbox`(0 文件)、`daojie-data`、`engine.lock.guard`、`manifest.json`、`plugin_meta_cache.json`,没有引擎源码与 venv(`find -maxdepth 4` 实看)。

## 「用户在机」的证据

- 发车前单探 14:58:41 = 0.2545 s(前一探 14:57:38 还是 8,656.6 s)。
- 15:01:35–15:01:49 八探:0.020–1.174 s;`pmset -g assertions`(15:01:49)`UserIsActive 1`,点名 `serviceID:100001133 service:AppleUserHIDEventService product:USB Keyboard eventType:3`。
- 15:02:48–15:04:23 九十探(每秒一探,`clone-02-hid-probes.txt`):最小 0.005 s、最大 2.057 s,**没有一次到 120 秒**;空闲 <3 s 的 90 次里 `pmset` 点名的活跃源=G502 X 鼠标 ×84、USB 键盘 ×6——实体键鼠,不是本役(本役全程只跑 shell,没发过任何输入事件)。
- 冒烟报告的前台采样:前台应用 15:00:02 起由 ZCode 变为 Google Chrome(pid 704)——是用户自己的切换。
- 15:08:44 = 0.63 s;15:09:58–15:10:12 八探 0.052–0.562 s,全是 G502 X。收摊全程用户在机。
- 同机并行(只看未碰):Chrome for Testing(pid 51242,9222)全程未动;15:08 核时 `IP/MA/three-artifacts/{metrics,vol6_batch}` 下有近 20 分钟内改动的文件(`find -mmin -20` 实看,别的会话的批产物,不在 `store/studio-workflow` 内),未碰。

## 没做的(全部未量)

- 步骤 2:起装机版后台实例、重拷令牌件、经应用「启动 ComfyUI」或 sidecar 起引擎——没做。
- 步骤 3:进克隆项目→工作台→分镜表节点「编辑」浮层→改一字→保存→读状态行→复原→再保存→读状态行——没做;无屏上原文、无耗时、无截图。
- 步骤 4:保存前后真存盘清单 sha256 与 audit 对拍——没有保存,这对「前/后」不存在;只有下节三次冒烟外时点的读数。
- AC-T3-2 现有留空项(prd.md 所列:scriptPlan 通过样本保存落库 / storyboardTable 校验不过禁存 / ≤10s 保鲜回注精确时延 / 整改包上受理文本保存后的读回状态)在本轮没有任何新证据。

## 收摊

- **实例**:本役没起过实例。冒烟自起的 App(pid 90914)由冒烟脚本自己收走;15:03:03 与 15:08:40 两次核:漫影进程 0、image_gen / 冒烟脚本 / 引擎进程 0、9517 / 17001 / 17595 无监听。
- **留证**:删克隆前把克隆 `logs/` 拷到 `evidence-r5-1203/clone-logs/`(3 件 88 KB,`diff -r` 逐字节同)。拷前按内容扫令牌——克隆顶层 / comfyui / logs 共 12 个文件,源引擎家远端令牌值命中 0、URL `token=` / Bearer / JSON 令牌字段形态命中 0(管道先用令牌件自检过;令牌值全程未打印)。冒烟报告同样扫过 0 命中。
- **删克隆**:15:07:59 跑 `clone-delete.py`(路径经环境变量 `CLONE` 传入,不落进程命令行),五道断言全过——系统临时目录的直接子目录、名字合 `mystudio-project-workflow-run-******`、真目录非符号链接、带 `.mystudio-smoke-keep-clone` 标记、无进程在用(命令行带克隆路径的进程,排除本进程及祖先链 6 个 PID 后为 0;无 SingletonLock)——删前 73,278 个文件,`removed=true`(`clone-05-delete.txt`);15:08:40 复核目录不存在、`$TMPDIR` 下无任何 `mystudio-project-workflow-run-*`。原因=用户回机,按令收摊。
- **audit 三次 + 真存盘指纹三次**(`clone-store-sha.py`:存盘目录下全部文件逐件 sha256 再聚合;逐件清单 `clone-04-store-listing-*.txt`,读数 `clone-04-store-sha.txt`):

| 时点 | audit(`store_snapshot_guard.py audit`) | 真存盘指纹 |
|---|---|---|
| 14:54:03 基线 | 一致;12404 / 12404 / 缺失 0 / 未登记 0;exit 0 | —(指纹首算在下一行) |
| 14:58:21 冒烟前 | — | 12411 件 / 592,840,836 B / 聚合 `f367b88f42460cc2903a3d8784dcc0d2633ab9a00d0d7fcf9ac8e20165beae41` / manifest `ed1154f5ae2189b41fe67e16a3f73d8593cfee2b45877dc0e8917d4b747a19e7` |
| 15:02:48–50 冒烟后 | 一致;同上;exit 0 | 与冒烟前全同;逐件清单 `diff` 空 |
| 15:08:40–43 删克隆后 | 一致;同上;exit 0 | 与冒烟前全同;逐件清单 `diff` 空 |

- **Mac 存盘:零写入**(本役没起实例、没保存;唯一被改写的文件是冒烟自己的报告 `apps/output/automation/background-workflow-project-report.json`,git-ignored)。未建快照(只跑 audit);外接盘快照目录只有既有的一份 `20261203-143710-p3-1203-r5-post`。真引擎家与真 userData 在 15:08 核时近 20 分钟无改动(深度 ≤2 的 `find -mmin -20`)。
- **仓库**:没提交;入库文件只动了本件(读数件,`git status` 显示 ` M`);其余新增全在 `.trellis/tasks/12-01-stage-canvas-phase3-migration/research/evidence-r5-1203/`(git-ignored):`clone-00-precondition.txt`、`clone-01-smoke-log.txt`、`clone-01-smoke-report.json`、`clone-02-hid-probes.txt`、`clone-03-post-smoke-state.txt`、`clone-04-store-sha.txt`、`clone-04-store-listing-{pre-smoke,post-smoke,post-cleanup}.txt`、`clone-05-delete.txt`、`clone-06-log-counts.txt`、`clone-logs/`、`clone-store-sha.py`、`clone-delete.py`,加本件。唯一删除=冒烟克隆。

## 重派提示

1. **空闲探针要写成闸**:每一步发车 / 界面操作前跑一次 `ioreg -c IOHIDSystem | grep -o '"HIDIdleTime" = [0-9]*'`,读数 <120000000000 就不发车——本轮就是「探了没拦」。今天的静默窗到 14:58 为止(按 14:57:38 的 8657 s 倒推,最后一次输入约在 12:33;14:58:41 起 0.25 s,到 15:10 一直在用)。
2. **克隆的引擎从哪来,动手前先定**:克隆的 comfy 家没有引擎源码与 venv,`comfy_home()` 缺省又落 `<userData>/comfyui`(`manifest.py:89-93`)。看得到的路只有 `MYSTUDIO_COMFYUI_HOME` 指回真引擎家——但那会让克隆实例往真引擎家写(input / logs / 自定义节点部署),与「写只许发生在克隆内」冲突,须主会话或用户裁;裁不下来=这项在克隆里量不成,照实报未量。本轮连「试起」都没走到,以上是读码推断,不是实测。
3. 起实例前重拷 `remote-image-token.txt`(冒烟退出即抹),收摊删;`remote-engine.json` 源头就没有,不用找。调试口显式给(`MYSTUDIO_SMOKE_DEBUG_PORT` 与实例的 `--remote-debugging-port`),别用冒烟脚本缺省的随机 9400–9799。
4. 现成可复用(都在证据夹):`clone-store-sha.py`(真存盘指纹 + 逐件清单)、`clone-delete.py`(带断言删克隆);CDP 驱动配方见同夹别的会话的 `cdp.mjs` / `lib.mjs`(只读参考,别改它件)。
5. 读码得到的落点(仓库工作树源码,**没对装机包内核对**):节点钮 `data-kind="edit-doc"`(`stage-node.js:339`),读回口=节点现载荷 `docText`(`stage-node.js:607`);状态行 `[data-live="doc-status"]`,`data-state` 取空 / `ok` / `error`,文案依次「保存中…」→「已保存」→(按秒比对至多 15 次)「已保存，节点已回注一致」,或 15 秒后「已保存；节点尚未回注新文本（保鲜链约 5–10 秒，或该节点载荷未带原文）」(`doc.js:317-329`、`:390-402`);保存钮 `[data-act="doc-save"]`,未改前禁用(`doc.js:116-119`、`:199-205`)。
