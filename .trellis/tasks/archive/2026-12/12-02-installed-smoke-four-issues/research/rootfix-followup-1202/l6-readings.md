# L6 补验读数(W4 第 3–14 步 + W2 4a;1202 13:10–13:56)

执行:界面级验证员(只驱动冒烟克隆里的后台应用,不改产品代码,不写生产库)。
本地时间;diagnostics 里是 UTC(= 本地 − 8 小时)。读数原件都在同目录 `l6-logs/` 下,文件名在各节里点名。

## 0. 一句话结论

**没做成。**两次起克隆应用,渲染进程都在「两支候选刚要落账」的时候原生崩掉(`Renderer process gone reason=crashed exitCode=5`),同一方法连败两次 → 停手,没有起第三次。W4 做到第 8 步为止:**通过提升、控制台钩子、桥动作编辑、四字段比对、W2 4a 重放都没做**;S08 分片从头到尾一个字节没变。
**生产零写有前后读数为证(四项全过)**;克隆应用已收干净,克隆保留未删。

## 1. 场地:新包 + 旧包建的克隆(混合条件,读数只对这个组合成立)

| 项 | 读数 | 出处 |
| --- | --- | --- |
| 克隆 | `/var/folders/1k/2665d1ms78vgwtdwp5166gww0000gn/T/mystudio-project-workflow-run-msLYUG`(带 `.mystudio-smoke-keep-clone`,12:51 建) | `run-0/clone-path.txt` |
| 克隆是谁建的 | 旧包 `79e91091…`(11:58:25)跑的那一跑 | `run-0/clone-path.txt` |
| 这次跑的装机包 | **`3eb1eab85bbc5fa3fd44cfb874940e3ae83c3b3773cc4bf725b4d3615c2a6ac6`**,`app.asar` mtime 2026-12-02 13:04:38、286472685 字节(别的会话 13:04 覆盖安装的) | `l6-logs/01-pre.txt`(13:15:52) |
| 包指纹一共现读 6 次 | 13:15:52 / 13:24:17(会话 1 起前)/ 13:24:31(会话 1 起后)/ 13:46:05(会话 2 起前)/ 13:46:25(会话 2 起后)/ 13:53:03(收尾)——**六次全是 `3eb1eab8…`**,没有跨包 | `01-pre.txt`、`02-launch.txt`、`09-launch-session2.txt`、`14-wrapup.txt` |
| 起法 | `MYSTUDIO_SMOKE_BACKGROUND=1 "/Applications/漫影工作室.app/Contents/MacOS/漫影工作室" --remote-debugging-port=9333 --user-data-dir=<克隆>`(不带 `MYSTUDIO_SMOKE=1`;窗口不显示、不抢焦点) | `02-launch.txt`、`09-launch-session2.txt` |
| 隔离 | `<克隆>/project-locations.json` 不存在(会话 1、会话 2 各核一次);项目 pid `49dce4c1-64b1-42de-85c2-9f266698aec4`,章 `chapter-001` | `06-token-identity.txt`、`l6-logs/10-phase-b.txt` |

与计划的不同要记一笔:计划里的指纹是 `79e91091…`,我开工时包已被换(`run-0/readings.md` 第 8 节已预告)。计划 §0.1 第 4 条「结论只对做实验时实际在位那个包成立」→ 本文件全部读数只对 `3eb1eab8…` 成立,且是「新包开旧包建的克隆」。

## 2. 起应用前的硬前置与 W4 第 1 步四读数(13:15:52–13:15:53;`l6-logs/01-pre.txt`)

W4 第 3–14 步要用到第 1 步的 A1/N1/t0,这三样之前没人取(`run-0/readings.md` 第 6 节自述没做),所以我先补取了,都是只读:

| 项 | 命令 | 读数 |
| --- | --- | --- |
| 17001 | `lsof -nP -iTCP:17001 -sTCP:LISTEN` | 空,rc=1 |
| 漫影实例 | `pgrep -fl "漫影工作室.app"` | 空,rc=1 |
| 引擎进程 | `pgrep -fl "ComfyUI\|comfyui"` | 空,rc=1 |
| 17595 / 9333 | 同上 lsof | 空,rc=1 |
| 在用输入目录 | 目录从生产 manifest 的 `inputDir` 读 → `/Users/zhengbingjin/Project/IP/漫影工作室/comfyui/input`;`stat -f '%m %N'` my-shot-* + my-asset-* | **504 行**(39 + 465),sha256 `e0c6aac68c23516f0c659b744e045c8c78c593f94f4cf5e16d693bbf4c5972d3`,与 12:49 那份 `diff` 为空;落 `l6-engine-input-before.txt` |
| remote-engine.json | `ls "…/漫影工作室/comfyui/remote-engine.json"` | 不存在(=仍走本地引擎发现) |
| **A1** 生产清单 | `shasum -a 256 /Users/zhengbingjin/Project/IP/MA/store/studio-workflow/manifest.json` | **`1b5e7f785730cd45a4fd8ad73fc69052e83d23631439f44dca52c256bf6e84b8`**,mtime 2026-12-01 23:43:28,5950313 字节 |
| **N1** 登记名 | `python3 -I` 读 manifest `shards` 排序 → `manifest-names-before.txt` | **12404** 条,sha256 `155ce8b87917f7e654e7f51957d4591a1b937ca8031c5ae5f6a3b1c81a24d113` |
| audit | `python3 -I -B …/apps/build/scripts/store_snapshot_guard.py audit` | **rc=0**「一致」:登记 12404 / 盘上 12404 / 缺 0 / 未登记 0;对照快照 `/Volumes/郑冰津/MA/快照/20261202-131313-human-approve-post`;应用未在驾 |
| **t0** | `touch .tmp/rootfix-followup-1202/t0` | 13:15:53(mtime 1796188553) |
| 工作树 | `git -C … status --porcelain` | 50 行,落 `l6-status-before.txt` |

## 3. 会话 1(13:24:28 起,13:38 收):W4 第 3–8 步做到投完候选,然后崩

逐步读数(原件:`02-launch.txt`、`03-landing-prewarm.txt`、`04-enter-project.txt`、`05-switch-workbench.txt`、`06-token-identity.txt`、`07-baseline.txt`、`08-landing.txt`、`08-crash-session1.txt`):

| 步 | 做了什么 | 读数 |
| --- | --- | --- |
| 3 起应用 | 13:24:28 起;主进程 PID 45049;3 秒后 `curl 127.0.0.1:9333/json/list` 有 1 个 page target | 落首页:`activeStage=null`、`.studio-sidebar` 在、项目卡「道劫」在;起后指纹 `3eb1eab8…` |
| 4 预热 | 页内 `await window.imageGenRuntime.setup()` 轮询 `status()` | 13:24:44 回 `running`;17595 有监听(sidecar PID 46062);17001 仍无监听 |
| 5 进项目 | 真鼠标点项目名 h3「道劫」(272,670) | 7.6 秒后「MY 工作流」出现,落「项目概览」页 |
| 5 开侧栏 | **计划没写的一步**:侧栏是抽屉(`.studio-sidebar-drawer`,`Layout.tsx:107` 缺省收起;`index.css:862-884` 收起时 `translateX(-100%)` + `pointer-events:none`),「MY 工作流」按钮量出来在 x=−56(屏外),真鼠标点不到。先真鼠标点 `button[aria-label="显示侧栏"]`(`ChromeControls.tsx:27-36`),抽屉滑出后按钮在 (27,192) | `studio-sidebar-open` 为真 |
| 5 点 MY 工作流 | 13:29:49 真鼠标点 `button.studio-nav-button`「MY 工作流」 | 落点 **`storyboard`**(=存盘记的阶段,属正常);`.studio-sidebar` 不在 DOM(沉浸布局) |
| 5 悬浮球切阶段 | 点 `[data-workflow-orb]` → `[data-orb-section="stages"]` 已是 `open` → 13:30:07 点 `[data-orb-stage-item="workbench"]`(「视频工作台 生成候选片段」) | 13:30:14 确认:`data-workflow-active-stage="workbench"`、`.studio-sidebar` 在、悬浮球在;无 toast |
| 6 令牌与身份 | 页内 `localImageToken()`(只记长度 36、sha256 前 12 位,没落盘);`GET /comfy/bridge/storyboards` | http 200;`originProjectId=49dce4c1-64b1-42de-85c2-9f266698aec4`、`currentEpisodeId=chapter-001`、19 镜、queue 空;`project-locations.json` 不存在 |
| 7 L1 基线 | 按 `id=="sb-chapter-001-008"` 在登记分片里找(脚本 `l6_read_s08.py`,不按字符串搜文件) | 见下表;原件拷到 `l6-shards/before.json` |
| 8 投两支候选 | 13:31:01 `vg_writeback.py` 投 normal、broken | 各回 `200 {"accepted": true, "id": 1}` / `{"accepted": true, "id": 2}`(`writeback-1.txt`、`writeback-2.txt`) |
| 8 等落账 | 13:31:01–13:31:26 每 2 秒读一次存盘 | **始终 0 条 S08 候选**;S08 六字段不变 |
| — | 崩 | **13:31:08.759 `Renderer process gone reason=crashed exitCode=5`**(diagnostics 第 33 行)。之后的 CDP 求值永久挂起(我的一个 `vg_cdp` 卡死,已杀);13:38 手工 `kill 45049`,2 秒退出,17595/9333/17001 全空 |

**S08 基线(会话 1,13:30:37 读;会话 2 与收尾时重读,三读相同)**

```
分片: chapters/chapter-001/storyboards-002-5d91dc25.json(登记在克隆 manifest)
文件: 502212 字节  mtime 2026-12-02 12:54:39  sha256 60f6b9c7884854f2460666e2da232faf5f57145c06b8fedb318dd1221a9adda5
outputVersion = 24
h3DurationUs = 7323688
h3AudioPolicy = "ambient"
audioMix = "mixed"
mediaRef = {"kind": "video", "path": "project-file://49dce4c1-64b1-42de-85c2-9f266698aec4/workflow-images/chapter-001/videos-4k/s08-h3-4k.mp4"}
videoReview = 键不存在
S08 候选 = 0
```

- 停手条件 7(基线不满足)没命中:无 `videoReview`、无 S08 候选。
- 克隆和生产不一样(计划已说「以克隆实读为准」):生产是 outputVersion 23 / h3AudioPolicy full(`plan.md` §0.1 第 1 条),克隆是 24 / ambient——冒烟那一跑改过。
- 分片 mtime 12:54:39 = 新包启动、进项目都没动它。

## 4. 会话 2(13:46:23 起,13:53 收):同一条路重来一次,12 秒后又崩

按「切不动/崩了就 kill 重起,一次为限」重了一次,步骤与会话 1 相同,只是把进页到挂钩子串成一个脚本 `l6_phase_b.sh`(每次 CDP 调用套 25 秒闹钟,免得再挂死)。原件:`09-launch-session2.txt`、`10-phase-b.txt`、`11-crash-session2.txt`。

| 时刻 | 读数 |
| --- | --- |
| 13:46:05 | 硬前置:17001 空、无漫影/引擎进程、17595/9333 空、指纹 `3eb1eab8…`、生产清单仍 = A1 |
| 13:46:23 | 起;主进程 PID 79497;落首页;预热 `running`;sidecar PID 80466 监听 17595;起后指纹 `3eb1eab8…` |
| 13:47:11 | 脚本开跑 |
| 13:47:12 | 真鼠标点项目名「道劫」;8.2 秒后「MY 工作流」出现 |
| 13:47:20–21 | 点「显示侧栏」→ 点「MY 工作流」→ 落点 `storyboard` → 悬浮球 → 13:47:21 阶段属性已是 `workbench` |
| 13:47:32 | 确认 `activeStage=workbench`、`.studio-sidebar` 在;令牌长度 36;`GET /comfy/bridge/storyboards` http 200,pid/chapter-001/19 镜;`project-locations.json` 不存在;基线三读相同(sha `60f6b9c7…`,无 videoReview,0 候选) |
| **13:47:34.174** | **`Renderer process gone reason=crashed exitCode=5`**(diagnostics 第 50 行)——进工作流页(13:47:21)后 **12.4 秒** |
| 13:47:32–13:48:13 | 脚本每 2 秒读存盘等候选落账:**始终 0 条**(这一段只读文件,不碰 CDP,所以脚本没当场发现已崩) |
| 13:49:22 | `vg_cdp` 读阶段属性 6 秒闹钟超时(rc=142)= 渲染进程确已不在 |
| 13:53:01–03 | `kill 79497`,2 秒退出;sidecar 自退;17595/9333/17001 全空 |

候选这次**没有重投**:会话 1 投的两条还在克隆收件箱里没被 ack(`<克隆>/comfyui/bridge-inbox/00000001.json` 26587646 字节 = normal(解 base64 后 sha256 `5e68b5c2…`)、`00000002.json` 19630134 字节 = broken(`804a7f0b…`)、`.sequence.json` `{"lastId": 2}`);收件箱是落盘的、sidecar 重启不丢(`apps/backend/comfyui/bridge_inbox.py` 头注、`:78-82` `list_since` 直接 glob 目录)。

## 5. 两次崩的对照读数(给 W3 用;只是读数和观察,不下因果结论)

| | run-0(冒烟脚本赶的,旧包) | 会话 1(新包) | 会话 2(新包) |
| --- | --- | --- | --- |
| 渲染进程加载完 | 04:51:25.733Z | 05:24:30.205Z | 05:46:24.464Z |
| 工作流面板挂上 | ≈04:51:40Z(推算) | 13:29:49 | 13:47:21 |
| 崩 | 04:54:41.932Z | 13:31:08.759 | 13:47:34.174 |
| 挂上到崩 | ≈181 秒 | 80 秒 | **12 秒** |
| sidecar 日志 | `image-gen-20261202-125125.log` 31044 行 | `image-gen-20261202-132443.log` 10381 行 | `image-gen-20261202-134628.log` 39 行 |
| `POST /comfy/bridge/reference` 400 | 30852(200 为 0) | **10292**(200 为 0) | **13**(200 为 0) |
| `GET /comfy/bridge/writebacks` 次数 | 38 | 15 | **1** |
| `/writebacks/ack` | — | 0 | 0 |
| 崩前最后一件相关事 | 切到「小说导入」后 1.13 秒 | 我 13:31:01 投两条回写;消费器 13:31:07 前后那一次 tick 取回它们(日志第 10284 行),约 2 秒后崩 | 面板一挂上第一次 tick(日志第 13 行)就取回这两条(会话 1 留下的、未 ack);之后第二次 tick 只留下 storyboards(第 22 行)和 actions(第 31 行),**writebacks 那一行始终没写出来**(sidecar 是组好响应体才写访问日志行,`apps/backend/image_gen/server.py:295-297`)= 那一次 46 MB 的响应没组完/没发出,渲染进程就没了 |
| reason / exitCode | crashed / 5 | crashed / 5 | crashed / 5 |

观察(标明是观察):
1. **400 风暴在视频工作台页也照刮。**会话 1 里 13:30:07 切到 workbench 之后风暴没停:我 13:30:28 那条 `GET /comfy/bridge/storyboards`(日志第 4713 行)之后到崩,还有 **5630 条 400**。所以风暴不是「分镜阶段页」独有的,工作流面板挂着就在刮(与冒烟脚本注释「storyboard 画布 forceMount 恒 1」对得上)。
2. **新包(`3eb1eab8…`)照样刮、照样崩**:会话 1 的 10292 条 400 与 run-0 同形。
3. **我这两次崩,时间上都贴着「消费器第一次取回那两条 46 MB 回写项」**(取回后 2–12 秒内);run-0 收件箱是空的,是另一种崩法(165 秒后、阶段切换后 1.1 秒)。两次重合不等于因果——风暴同时在刮,分不开。会话 2 风暴只有 13 条就崩了,这一点对「纯风暴把内存拖爆」的说法不利,对「取回大载荷/落账处理触发」的说法有利,但都只是线索。
4. 没拿到的东西:崩溃报告、转储都没有(`find <克隆> -maxdepth 4 -name '*.dmp' -o -iname 'Crashpad' -o -iname 'Crash Reports'` 空;`~/Library/Logs/DiagnosticReports` 13:20 之后只有两件 `node_…diag`(13:22:08、13:53:12,没打开看,不是漫影的);`log show` 窄谓词下 ReportCrash 无记录)。`exitCode=5` 的含义没核。
5. 事后(13:55,应用已收)看了一眼内存:本机 128 GiB,系统空闲 85%——不是当时的读数,只能说明现在不紧。

## 6. 没做的步骤(如实)

| 步 | 状态 |
| --- | --- |
| W4-8 的「8 秒内出现两条 pending-review 候选、机检 175/175」 | **没出现**:两次都 0 条 |
| W4-9 通过提升(真鼠标) | **没做**(没有候选可审;弹窗从没打开过) |
| W4-10 控制台钩子 | **没挂**。`console_hook.mjs` 写了、`node --check` 过了,但流程没走到那一步,**一次都没在页面里跑过** |
| W4-11 桥动作 `set-audio-mix` 编辑 + 硬判据 | **没做**;一条动作都没投过 |
| W4-12 四字段比对 | **没做**。S08 的 `videoReview` 键从头到尾不存在、分片 sha 三读相同——这**不是**「编辑不改写 videoReview」的验证,只是编辑没发生 |
| W2-4a 两条 400 重放 | **没做**。计划把它排在「W4 读数全取完之后」;W4 停手时渲染进程已死、页内取不到令牌(克隆 `comfyui/` 下没有令牌文件),要做就得为它再起一次应用——停手之后我没再起 |
| `l6-shards/after-promote.json`、`after-edit.json` | **没有这两份**(提升和编辑没发生,没有「之后」的分片可拷);只有 `before.json`(sha256 `60f6b9c7…` = 分片原件,拷贝前后哈希一致) |

返回值里的 `consoleErrors: -1` 是「没测」的占位,不是读数;`replay400Body` 空串 = 没跑。

## 7. 生产零写:W4 第 13 步(三次)与收尾复核

| 时刻 | 清单哈希 = A1? | 登记名 diff N1 | audit | `-newer t0`(studio-workflow) | 在用输入目录 mtime |
| --- | --- | --- | --- | --- | --- |
| 13:38:45(会话 1 崩后) | 是 `1b5e7f78…` | — | — | **0** | 504 行,`diff` 空 |
| 13:52:10(会话 2 崩后、kill 前;`13-post-readings.txt`) | 是(mtime 仍 12-01 23:43:28) | 12404 行,`diff` rc=0,两份 sha 同为 `155ce8b8…` | **rc=0 一致**(印「应用在驾」= 克隆主进程还活着,同一个可执行文件路径) | **0**(整份 `IP/MA/store` 也是 0) | 504 行,`diff` 空;目录里比 t0 新的文件 0 |
| 13:53:38(kill 后;`14-wrapup.txt`) | 是 | — | **rc=0 一致**,「应用未在驾」(W4-14 那一次) | **0**(整份 store 0) | 504 行,`diff` 空 |

另外两次顺手核的(不在计划四项里):生产 comfy 家 `find … -maxdepth 2 -newer t0` = 0;生产 userData 根层 `-newer t0` = 0。
**要如实说的一件**:`find /Users/zhengbingjin/Project/IP/MA -type f -newer t0`(整个 IP/MA,存盘之外)数出 28 件,全在 `three-artifacts/vol6_batch/ch/chapter-*/`(directorPlan.md、sbt.md、rows.json、voicestyle.json、verify.json)、`three-artifacts/metrics/throughput-1201.csv`、`数据来源记录.md`,mtime 13:16–13:52 一路在走——是别的会话的批量产物在持续写,不在存盘清单范围,也不在克隆应用会写的路径上(克隆只写 `<克隆>/`)。我没碰。

## 8. 收尾(W4-14;`l6-logs/14-wrapup.txt`)

- `pgrep -fl "user-data-dir=<克隆>"` → 主进程 79497 → `kill` → 2 秒退出;再查:克隆进程空、漫影进程空、sidecar 已退、**17595 无监听**(rc=1)、9333/17001 无监听。
- 再跑一次 audit:rc=0,一致,应用未在驾。
- 收尾指纹 `3eb1eab8…`(与开工同)。
- **克隆没删**(`.mystudio-smoke-keep-clone` 在;`bridge-inbox/` 里那两条回写项也还在)。
- S08 分片最终读数(13:53:04)与基线逐字相同:sha `60f6b9c7…`、mtime 12:54:39、outputVersion 24、audioMix mixed、videoReview 键不存在、候选 0。
- 仓库:我没改任何仓库文件;在途清单 50 → 26 行是别的会话在提交(HEAD 13:35:58 走到 `2995a7254`),我新建的东西全在 `.tmp/` 下(`.gitignore:33` 忽略)。

## 9. 我新建的文件(全在 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/`)

- `l6-readings.md`(本件)
- `manifest-names-before.txt`、`manifest-names-after.txt`、`t0`、`console_hook.mjs`(没跑过)
- `l6_read_s08.py`(按镜 id 读 S08 六字段/候选/分片登记,可拷分片)、`l6_cands.py`(读 S08 候选并认 normal/broken 的 id)、`l6_phase_b.sh`(会话 2 的进页脚本)
- `l6-engine-input-before.txt` / `-mid1.txt` / `-after.txt` / `-final.txt`、`l6-status-before.txt` / `-after.txt`
- `l6-shards/before.json`
- `l6-logs/`:`01-pre.txt` … `15-crash-artifacts.txt`、两次的 `app-stdout*.log`、`bridge-storyboards.json`(两份)、`writeback-1.txt`、`writeback-2.txt`、`diagnostics-after-crash-session2.jsonl`、`session1/diagnostics-after-crash.jsonl`、`cdp-list*.json`

## 10. 给后面的活儿的提示(只是指向,不是裁定)

1. **克隆收件箱里那两条没 ack 的回写项是个坑**:谁再在这个克隆里挂上工作流面板,第一次 tick 就会把这 46 MB 取回去。W3 的格 A/B/D 都要挂面板——不做处理的话,「挂上面板后崩」这件事里会一直混着这个变量。删不删它们要用户定(我这边不删东西)。
2. 进工作流页的真鼠标路径比计划多一步:先点「显示侧栏」把抽屉拉开,才点得到「MY 工作流」;冒烟脚本用的是合成 `click()`(`apps/build/smoke/run-visible-workflow-smoke.mjs:1964-1968`),不受这个影响。
3. 存盘里记的阶段仍是 `storyboard`(登记的 `core-d58a511e.json`,mtime 12:51:20);会话 1 切到 workbench 后 61 秒都没见它落盘成新分片——切换写回存盘的时机我没查。
4. 新包一开这个旧包建的克隆,存盘里一批章目录下的 `novel-chapters-*` / `agent-work-data-*` 分片被重写(mtime 13:29–13:31),内容差在哪没比。
5. `vg_cdp.mjs` 没有超时:渲染进程一崩,求值永久挂起。后面各格给每次调用套个闹钟(`perl -e 'alarm shift; exec @ARGV' 25 node …`,本机实测有效)。

## 11. 时间

- 各段:13:10–13:24 读计划+前置读数;13:24–13:31 会话 1;13:31–13:46 查崩、备脚本;13:46–13:53 会话 2+收尾;13:53–13:56 复核+写本件。GPU 0。
- 起了两次后台应用(各 2–7 分钟),都已收干净。「不弹窗、不抢焦点」我没有直接观测(没量前台应用):依据只有代码——后台模式永不 `win.show()`(`apps/frontend/electron/main/main-window.ts:200-205`)、macOS 下设 `accessory` 策略并藏 Dock(`apps/frontend/electron/main/main.ts:650-653`);另外两次的 `json/list` 都只有一个 page target。
