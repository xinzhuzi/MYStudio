# 400 风暴:机制与归属取证(w2-mechanism,2026-12-02,只读代码取证员)

只读:没起应用、没起引擎、没用 GPU、没改任何仓库文件。跑过的只有 git / grep / sed / diff / shasum / kill -l / python 读报告 JSON。
行号口径:**当前工作树 = HEAD `dfb248178`(12-02 17:01:05)**——本文引用的全部嫌疑文件在 `git status --porcelain` 里都没有在途改动(本次现读),所以工作树行号就是 HEAD 行号。它比 `research-a.md`(10:35 读)新,行号有平移,以本文为准。
时间盒 20 分钟,到点收笔;没查到的都写在各节「没查到」里。

## 0. 一句话结论

1. **风暴 = `ComfyCanvasStudio` 的 5 秒 tick 每拍起一整轮「镜缩略 + 全部资产封面」上传,一轮跑不完 5 秒,下一拍指纹还没写就再起一轮;上传全失败所以封面缓存永远是空的,每轮都从头重传;直到渲染进程崩才停。**循环体全在 2026 年 9 月的已提交代码里,不属于任何在途改动。
2. **每个上传都 400,最可能是 `uploads.py:62-66`「引擎不可达或拒收」→ `server.py:1802-1803`**。克隆里引擎起不来、17001 无人听。这是「代码 + 读数」推出的,**应答原文没拿到**(4a/4b 都没做),不算坐实。
3. **对计划/取证 A 的两处更正**(见 §2.4):① 指纹在一轮跑完后**无论成败都会写**(`storyboard-overview-sync.ts:175`),不是「失败不缓存」;风暴靠的是**轮次重叠**,不是指纹守卫失效。② 「保鲜返回 true 就强制重开画布再传一遍封面」那条路(`ComfyCanvasStudio.tsx:451` → `comfy-canvas-open-workflow.ts:137`)**在克隆里走不到**——引擎没起时组件渲染占位分支,没有 webview,`webviewRef.current` 是 null。它只在引擎跑着时才生效。
4. **崩溃有了新读数(本轮首见):两次 L6 崩都是渲染进程 V8 堆耗尽**,`l6-logs/app-stdout*.log` 里明写 `Near heap limit` + `V8 javascript OOM (CALL_AND_RETRY_LAST)`。`l6-readings.md` 没记这条。堆被什么吃掉,没查到。
5. **1201 21:00 的包已经被覆盖,没法 grep。**本次见到两个包:`3eb1eab8…`(12-02 13:04:38)和取证途中被换上的 `7267be46…`(12-02 19:36:44),两个包里都有全部机制代码和「1201 修复」。21:00 包只按提交日期间接推:机制代码 9 月就提交了,21:00 打包时的 HEAD(`49d5e9dc0`)必然带着。

## 1. 服务端:哪些分支回 400

路由 `POST /comfy/bridge/reference`:`apps/backend/image_gen/server.py:1108-1121`。

| 行 | 条件 | code | 本次怎么排除/保留 |
| --- | --- | --- | --- |
| `server.py:453-464` + `:580` | 请求体不是合法 JSON 对象 | `invalid_payload` | 保留(没证据排除,但前端 body 是 `{name, imageB64}`,`comfy-sidecar-bridge.ts:996-998`) |
| `server.py:1112-1114` | `name`/`imageB64` 缺失、空串、类型不对 | `bridge-reference-invalid` | 基本排除:名字都是前端拼的非空串(`storyboard-overview-comfy.ts:22-24`、`storyboard-overview-sync.ts:135`) |
| `server.py:1115-1117` | `name` 含 `/`、`\`、`..` | `bridge-reference-invalid` | 基本排除:`my-shot-<安全 id>.jpg`、`my-asset-<8 位十六进制>.jpg` |
| `server.py:1118-1119` → `uploads.py` 抛 `EngineOpError` → `server.py:1802-1803` | 见下 | `comfy-op-error` | **最可能** |
| `server.py:1804-1805` | 其它 `ValueError` | `invalid_payload` | 保留 |

`apps/backend/comfyui/uploads.py` 的 `upload_reference` 自己不发状态码,全抛 `EngineOpError`:

- `:35-37` 引擎没启动过(`recorded_port()` 为空且无 env 覆写)。克隆清单 `engine.port=17001`(run-0 §3.4)→ 不触发。`recorded_port` 定义 `apps/backend/comfyui/manifest.py:312-325`。
- `:38-43` base64 解不开 / 为空。前端给的是 `prepareReferenceImageForTransfer` 产出的 data URL 去前缀(`storyboard-overview-sync.ts:94-96`),非空。
- `:56-61` 向 `{_engine_url()}/upload/image?overwrite=true` 发 multipart;`_engine_url()` = `bridge_url()`(`uploads.py:27-31`),解析顺序「设置页远端 → env → 清单端口 → 17598」(`apps/backend/engines/image_engine/comfyui_bridge.py:173-189`)。克隆里 `remote-engine.json` 不存在(run-0 §1)→ 走清单端口 17001。
- **`:62-66` `urlopen` 抛任何异常 → `EngineOpError("参考图上传失败(引擎不可达或拒收)…")`**。17001 无人听 → 连接被拒 → 立即失败。这是唯一「立即失败」且和读数对得上的分支。
- `:67-68` 引擎应答异常;`:69-76` 没按同名覆盖。都要先连上引擎,克隆里连不上,到不了。

服务端不留错误日志:`_send_error_json` 只发包(`server.py:312-313`),访问日志只印「方法 路径 状态码」(`server.py:265-266`)。所以 sidecar 日志里永远只有 `400 -`,拿不到 code。

装机包里的后端与 HEAD 逐字相同(本次 `diff -q` 两次,13:04 包与 19:36 包均同:`backend/comfyui/uploads.py`、`backend/image_gen/server.py` 均 IDENTICAL;后端不在 asar 里,在 `/Applications/漫影工作室.app/Contents/Resources/backend/`)。

## 2. 前端:谁在循环、为什么重传、为什么每轮重入

### 2.1 发起点只有三个(全前端 grep,非测试)

- `storyboard-overview-sync.ts:75`(`uploadShotPreviews` 的缺省上传器)
- `storyboard-overview-sync.ts:118`(`ensureStageAssetCoversUploaded` 的缺省上传器)
- `comfy-canvas-open-workflow.ts:212`(单镜视频画布直开,要用户点单镜动作,不在冒烟循环里)

三处都走 `comfy-sidecar-bridge.ts:988-1004` `uploadBridgeReference`:超时 60 秒,**任何失败一律 `return null`**(`:1001-1003`),无退避、无次数上限、不区分错误种类。
调用链(全前端 grep):

```
ComfyCanvasStudio.tsx:439  tick → syncStoryboardOverviewToLibrary   (不等)
ComfyCanvasStudio.tsx:606  引擎假→真 effect → invalidate + sync     (克隆里不触发,见 2.3)
    └ storyboard-overview-sync.ts:165  uploadShotPreviews            (逐镜串行,失败吞)
    └ storyboard-overview-sync.ts:171  ensureStageAssetCoversUploaded(逐卡串行,失败吞)
ComfyCanvasStudio.tsx:212  webview dom-ready/did-finish-load → openStageWorkflowIntoCanvas(有在途锁)
ComfyCanvasStudio.tsx:451  保鲜 .then → openStageWorkflowIntoCanvas(force=true)(无锁)
    └ comfy-canvas-open-workflow.ts:137  ensureStageAssetCoversUploaded
```

后两个入口都要 `webviewRef.current` 非空(`:212` 是 webview 自己的事件;`:450-451` 显式判 `if (canvas)`)。

### 2.2 5 秒 tick 的条件与结构(`ComfyCanvasStudio.tsx:391-473`)

- **闸门只有 `hasBridge`**(`:392`),而 `hasBridge = Boolean(client)`(`apps/frontend/components/panels/settings/comfy-engine/useComfyEngineSettings.ts:146`)——只看有没有 sidecar 客户端,**不看引擎跑没跑**。
- `:467` 挂载即 `void tick()`,`:468` `setInterval(…, 5000)`。→ **面板一挂上第一拍就来**。
- `inFlight` 锁(`:393`/`:396`/`:464`)只管 tick 自己:`:417-437` 推分镜快照是 await 的,`:439` 的 `syncStoryboardOverviewToLibrary` 是 `void` 不等,`:454` 拉回写、`:456` 拉动作是 await 的。tick 本身很快结束、解锁(推算:回写轮询 38 次 / 约 190 秒,每 5 秒一次到位,说明 tick 没被在途锁卡住;没逐拍计时),**保鲜轮还在后台跑**,下一拍照常起。
- 卸载只清定时器(`:469-472`),在途的那一轮不会被取消。
- 画布阶段页 `forceMount` 恒挂载(`apps/frontend/components/panels/studio/index.tsx:543-546`,`:556` 挂 `<ComfyCanvasSwap autoOpenOverview …>`)→ 切到别的阶段 tick 也不停。这就是 L6 §5 观察 1「视频工作台页也照刮」的代码原因。

### 2.3 一轮内部:为什么每轮都重传(`storyboard-overview-sync.ts`)

- 指纹守卫 `:164`:`if (fingerprint === lastSyncedFingerprint) return true;`——**只认「上一轮跑完时写下的值」**。
- `:165` 上传镜缩略(逐镜串行:读图 → 缩略 → 上传,`:91-97`;失败 `:98-100` 吞掉,**不记任何东西**)。
- `:171` 上传资产封面(逐卡串行):命中 `assetCoverNameCache` 才跳过(`:124-128`);**只有上传成功才写缓存**(`:136-139`);失败 `:140-142` 吞掉。
- `:175` `lastSyncedFingerprint = fingerprint;`——**无条件写,失败也写**。所以:一轮只要跑完,下一拍 `:164` 立刻返回 true、零上传(这就是健康态「传 81–84 条就停」)。
- **没有在途锁。**一轮没跑完,指纹就还没写,下一拍的 `:164` 照样放行 → 新开一轮。**轮数只增不减:一轮越慢,下一拍越容易撞上在途,新一轮加入后又把瓶颈占得更死。**
- `invalidateOverviewSyncForEngineStart`(`:188-190`)只清指纹、不清封面缓存。全部调用点(全前端 grep,非测试)只有一处:`ComfyCanvasStudio.tsx:605`,条件 `running && !prevRunningRef.current`(`:604`,依赖 `[running]`,`:616`)。克隆里引擎始终没起,这个 effect 不参与。
- `assetCoverNameCache`(`:55`)是模块级,只有测试用的 `resetOverviewSyncForTests`(`:179-182`)清;生产路径从不清。
- 每次调用都重建载荷(`stage-payload-map.ts:228-237`:封面 = `card.mediaPath || card.sourceImagePath`),所以没进缓存的封面每轮都是原 URL 从头传。

### 2.4 对账:读数怎么和代码对上

| 读数(run-0 §3) | 代码原因 |
| --- | --- |
| 首条 400 在日志第 15 行,紧跟第一拍(`storyboards`+`writebacks`,第 8–9 行)和 `engine/start`(第 10 行) | `:467` 挂载即 tick;模块级 `lastSyncedFingerprint` 初值 `""`(`:46`)→ 第一拍必过 `:164` |
| 200 为 0 | 克隆无引擎(run-0 §3.4:6 次 `engine/start` 全失败、venv 不存在、17001 无监听)→ 每个上传都在 `uploads.py:62-66` 失败 |
| 每个区间 650–970 条,爬坡后平稳 | 一拍一轮:区间条数 = 一轮的量(在争抢下)。爬坡 = 轮次开始重叠;平稳 = 瓶颈封顶 |
| 约 170 条/秒(28053 条 / 164.9 秒) | = 一轮 ≈ 810 条 / 约 4.8 秒。30852 ÷ 38 拍 ≈ 812/拍,和区间条数同一量级 |
| 每次 `engine/start` 所在区间出现低谷(72–242 条) | 启动任务期间瓶颈被占,下一区间补回(读数现象;具体谁占的没查) |
| 最长连续 935 行 400,中间没有别的请求 | 一轮在跑;别的请求(status/writebacks)排在后面 |
| 风暴随渲染进程崩溃一起停 | 发起点只在渲染进程里;崩了就没人发了 |

**没对上的一处(如实):一轮到底多少张,没量到。**算出来约 810 张/轮,但 1129 三跑是**同一个真项目**(`clone-cleanup-1129-a2/a3-normal.json` 里 `runRealProject: "True"`,本次读)健康一轮只有 81–84 条,差 10 倍。两种可能,分不出:(a) 12-01 时项目带封面的资产卡已经是几百张(旁证:在用输入目录现有 465 个 `my-asset-*` 件,plan §0.1-3;最新写入 12-01 23:38);(b) 还有我没找到的第二个发起点——全前端 grep 只找到上面那几处,非前端代码里 `/comfy/bridge/reference` 只出现在 `apps/backend/comfyui/execute.py` 和两个冒烟脚本里(没读 `execute.py` 那处)。**要定这一条,量一次「一轮的载荷里有几张封面」就够了。**

**封顶在哪个瓶颈,没定。**候选三个,读数分不出:Chromium 对同一主机 HTTP/1.1 的并发连接上限;sidecar 是 `ThreadingHTTPServer`(`server.py:1948`),每个请求的 `json.loads` + base64 解码在 GIL 下排队;渲染进程主线程(run-0 里「风格与导演」一步从 8 秒窗口拖到 165 秒,说明主线程很堵)。

### 2.5 自动拉引擎的 effect(`:644-652`)

条件:`!remoteActive && status.installed && status.state === "ready" && !running && !isStartingService && 无在途 job` → `ensureServiceRunning()`。克隆里状态被判「已装且就绪」(清单是生产的拷贝)→ 反复尝试启动、反复失败,对应日志里 6 次 `POST /comfy/engine/start`。它不直接发上传,但每次启动会改 `status`,让组件重渲染;和风暴的关系是「低谷」那一项。

## 3. 归属

### 3.1 嫌疑行是哪次提交进的(全历史 pickaxe,跨改名)

| 代码 | 最早提交 |
| --- | --- |
| 5 秒 tick `setInterval(() => void tick(), 5000)` | `e03373528` 2026-09-09 11:34「feat(manying): bridge 回写渲染层接线…(swap 阶段1)」 |
| 保鲜函数 `syncStoryboardOverviewToLibrary(`(树内最早出现,函数与调用不区分)、指纹守卫 `lastSyncedFingerprint) return true` | `076df5412` 2026-09-09 21:29「refactor(swap): 主分镜视图切换 ComfyUI…(批8)」 |
| `invalidateOverviewSyncForEngineStart`、`assetCoverNameCache.set(` | `991ad4801` 2026-09-12 23:15「feat(storyboard): 分镜工作流画布全链迁移 ComfyUI 收官」 |
| 保鲜 `.then` → `openStageWorkflowIntoCanvas(…, true)` | `e2bbb7821` 2026-09-14 23:51「feat(comfyui): 分镜产线工作流通用化终局」 |
| `openStageWorkflowIntoCanvas` 拆到独立文件 | `053f0613f` 2026-11-24 09:57「refactor(comfyui): 拆分 ComfyCanvasStudio.tsx」(只是搬家) |
| 服务端 `bridge-reference-invalid` | `564ed4153` 2026-09-09 12:44「feat(migrator): 参考图上传闭环…」 |
| `uploads.py`「引擎不可达或拒收」 | 现路径最早见 `fe7ad1fa0` 2026-10-23(包迁出 engines 域的搬家提交);更早的原路径没追 |
| 「1201 修复」(`shotPreviewSource/Version` 进指纹和取源) | `edef4f1a2` **2026-12-02 10:44**(晚于 1201 21:00 打包、晚于 22:33 那场风暴) |

`git blame` 现读把 `ComfyCanvasStudio.tsx`/`storyboard-overview-sync.ts` 的嫌疑行全记在 `465d42ebe`(11-24 08:28,204 文件 +50208 行的大提交)——那是 11-24 的改名/搬运,不是出生提交;上表是跨改名追到的真实出生点。

**结论:机制是 9 月的主线代码,不属于任何会话的在途改动。**「1201 修复」只改了指纹的组成和视频镜的取源(`edef4f1a2` 对 `storyboard-overview-sync.ts` 的 diff 本次读了:指纹数组多三项、`source1 = shotPreviewSource(storyboard)`),没碰 `:164`/`:175` 的守卫结构;而且它晚于 1201 22:33 那场风暴,不是风暴的起因。它会让视频镜也进上传(此前视频镜零上传),**每轮的量只多不少**。

### 3.2 装机包核验

- **包在我取证途中又被换了一次(本次亲见两次指纹,按 plan 停手条件 3 的口径如实记,不算作废——下表标识串在两个包里都数过,机制相关串两个包完全相同):**
  - 会话前段现读:`app.asar` mtime 2026-12-02 13:04:38,286472685 字节,sha256 `3eb1eab85bbc5fa3fd44cfb874940e3ae83c3b3773cc4bf725b4d3615c2a6ac6`(= L6 用的那个包)。
  - 收笔前再读(19:46:30):mtime **2026-12-02 19:36:44**,286496683 字节,sha256 **`7267be467230668b70ae868fa93c7651f86a7fd140db0e669322d47ca257715a`**;对应打包日志 `apps/release/build-logs/electron-vite-build-20261202113621792.log`(UTC 11:36:21 = 本地 19:36:21)。
  - **两个都不是 1201 21:00 的包。**
- 21:00 的包:`/Applications` 已被覆盖三次(research-a B3:12-02 09:47;run-0 §8:11:58、13:04)。`apps/release/` 下 12-01 20:30–23:59 只剩两份打包日志(`electron-vite-build-20261201130011595.log`、`electron-builder-20261201130011595.log`),没有 asar/dmg。**没法在那个包里 grep。**
- 当前包里的标识串(`LC_ALL=C grep -a -c -F` / `-o | wc -l`;两包各数一遍,除 `final-video-open` 外逐串相同):

| 标识串 | 命中行 | 出现次数 | 说明 |
| --- | --- | --- | --- |
| `/comfy/bridge/reference` | 1 | 1 | 上传路由 |
| `__autoOpenInFlight` | 3 | 3 | webview 事件路径的在途锁 |
| `my-asset-` | 13 | 13 | 封面命名 |
| `invalidateOverviewSyncForEngineStart` | 2 | 2 | 机制函数 |
| `ensureStageAssetCoversUploaded` | 3 | 3 | 机制函数 |
| `syncStoryboardOverviewToLibrary` | 3 | 3 | 机制函数 |
| `shotPreviewVersion` / `shotPreviewSource` | 6 / 8 | 7 / 8 | 「1201 修复」在包里 |
| `data-comfy-canvas-start` | 2 | 2 | `!running` 占位分支 |
| `workbench-open-studio` | 2 | 2 | 第四期 P5a |
| `final-video-open` | 0 → **7** | 0 → **7** | 唯一一个两包不同的串:13:04 包里 0,19:36 包里 7(R8 `dfb248178` 进了新包);核过:R8 前一个提交 `2995a7254` 的 `apps/frontend` 里这个串 0 个文件,HEAD 的 `ComfyCanvasStudio.tsx:340` 才有 |
| `参考图上传失败(引擎不可达或拒收)` / `bridge-reference-invalid` | 0 | 0 | 后端不在 asar 里;装机包的 `backend/` 两文件与 HEAD 相同(§1) |

- **对 21:00 包只能间接推**:机制代码 9 月就提交了;21:00:15 打包时的 HEAD 是 `49d5e9dc0`(12-01 20:54:53,本次 `git log --until` 读)→ 从这棵树打出来的包必然带着风暴机制。「1201 修复」按文件 mtime(12-01 23:31–23:32,research-a B1)和提交时间(12-02 10:44)都不在 21:00 包里。

### 3.3 现在还有没有别的会话未提交的改动(本次现读 `git status --porcelain`)

- **嫌疑文件全部干净、已提交**:`server.py`、`uploads.py`、`storyboard-overview-sync.ts`、`storyboard-overview-comfy.ts`、`stage-payload-map.ts`、`comfy-canvas-open-workflow.ts`、`ComfyCanvasStudio.tsx`、`ComfyCanvasSwap.tsx`、`studio/index.tsx`、`Layout.tsx`、`video-pending-review-section.tsx` 都不在清单里。
- 在途(他会话,别碰):`.trellis/tasks/12-01-stage-canvas-phase3-migration/prd.md`、`…/task.json`;`docs/错题集/Agent运维错题集.md`、`README.md`、`作图错题集.md`;仓库根下 12 个未跟踪构建产物(`hyperframes-worker.cjs`、`index.cjs`、`index.html`、`main-workbench-export-Ct_YzqDe.cjs`、`remotion-*.cjs`×5、`timing-*.cjs`、`transition-policy-*.cjs`、`uncaught-exception-guard-*.cjs`、`video-workflow-*.cjs`)。
- 工作树在动:HEAD 已从 research-a 的 `dc22be089` 走到 `dfb248178`。

## 4. 四个问题的修法建议(只建议,没改)

### (1) 风暴

- **主修:给保鲜轮加模块级在途锁。**落点 `apps/frontend/lib/comfyui/storyboard/storyboard-overview-sync.ts:148-177`。改法:`syncStoryboardOverviewToLibrary` 开头若已有轮在途就直接 `return false`(或复用同一个 promise),`:175` 写指纹后释放;`invalidateOverviewSyncForEngineStart`(`:188-190`)清指纹时顺手让在途轮作废(记一个代次号,旧轮跑完不写指纹)。效果:同一时刻最多一轮,一拍最多一轮的量,不会叠。风险:低。引擎假→真时「立即补跑一轮」的时序要保住(`ComfyCanvasStudio.tsx:603-616`),用代次号而不是硬等。
- **辅修一:失败要有记性。**落点同文件 `:91-100`、`:129-142`。改法:上传失败(拿到 null)时把这一拍记成「本轮有失败」,`:175` 处**有失败就不写指纹**、改为写一个带退避的「下次重试时刻」(例如连续失败后 30 秒、60 秒封顶);或者更省事——引擎没跑(`running` 为假)时整轮不上传,只在 `:603-616` 的引擎就绪 effect 里传。风险:中。改不好会回到 09-12 修过的另一半坑(「上传失败随指纹缓存,资产卡恒字牌」,`:184-187` 注释),所以**要么在途锁、要么引擎门,别只做失败不写指纹**。
- **辅修二:tick 别在引擎没跑时空转上传。**落点 `ComfyCanvasStudio.tsx:439`。改法:`running` 为假时跳过 `syncStoryboardOverviewToLibrary` 的上传半段(快照推送 `:417-437` 和回写/动作轮询照旧)。风险:低;`running` 的口径在 `:538`,远端模式下也能对上。
- **不建议动的**:`:451` 的强制重开画布路(只在引擎跑着时生效,引擎跑着时上传会成功、封面缓存会填满,是良性放大器);`uploads.py` 的报错(它是对的,引擎不在就该报)。
- **门禁侧**:冒烟判红是因为 400 进了 `runtimeProblems`(research-a C),机制修好后自然回到 81–84 条全 200 的形态——但那是 1129 的项目规模,**12-01 的真项目一轮多少张要先量**(§2.4),别拿 82 当验收线。

### (2) 渲染进程崩溃

**读数支持的:**

- **两次 L6 崩都是 V8 堆耗尽。**`l6-logs/app-stdout.log`(会话 1)第 33–42 行:`[45108:1202/133108.167041:ERROR:electron/shell/renderer/oom_stack_trace.cc:148] <--- Near heap limit ---> Heap: used=2212.9MB limit=4192.0MB`,两次 last resort Mark-Compact 都回收不动,`133108.319129 … v8_initializer.cc:975] V8 javascript OOM (CALL_AND_RETRY_LAST)`;diagnostics 记崩在 13:31:08.759。会话 2 同形(`app-stdout-session2.log` 第 33–42 行):`Heap: used=2469.9MB limit=4192.0MB`,`134733.818841 … OOM`,diagnostics 13:47:34.174。GC 行里的进程年龄 398162 ms / 69432 ms,和「渲染进程 13:24:30 / 13:46:24 加载完」对得上。日志路径是 `electron/shell/renderer/…` 和 `blink/renderer/…`,是渲染进程侧。
- `exitCode=5`:本机 `kill -l 5` → `TRAP`。Windows 那条 `-2147483645` = `0x80000003`(本次算)。两者都是「进程自杀式立即退出」的信号码,和 V8 OOM 的退出方式一致(**这句是背景知识,没在本仓核实**)。
- **run-0(旧包)的崩是不是同因,不知道**:`smoke-run.log` 里 `Near heap limit|CALL_AND_RETRY_LAST` 命中 0 条——冒烟脚本没把应用的 stderr 落盘,不是「没有 OOM」。
- **崩和 400 条数不成正比**:会话 2 只有 13 条 400、挂上 12 秒就崩;run-0 是 30852 条、挂上约 181 秒。→「风暴把堆一点一点堆爆」这个说法站不住。
- **两次 L6 崩在时间上都贴着「消费器第一次取回两条 46 MB 回写项」**(l6 §5);run-0 收件箱是空的,崩在「切到小说导入」后 1.13 秒。→ 前因不止一个,或者共同前因在更前面。
- **共同项**:三次都是「工作流面板挂着 + 风暴在刮 + 包是装机包」。1129 三跑里 a2、a3 `ok: "True"`、a4 `ok: "False"`(本次读 `clone-cleanup-1129-a2/a3/a4-normal.json`;a4 为什么 False 没查),三份报告都是 `runRealProject: "True"`、`mode: "background"`;上传「81–84 条全 200」和「走远端引擎」出自 research-a A4/A5(我没重数)→ **按 research-a 的读数,风暴不在时同一条冒烟在真项目上过过**。
- 堆在会话 2 里从渲染进程加载完算起 69 秒就到了约 2.5 GB:吃得很快,不是慢泄漏。

**没查到的**:堆被谁吃掉。代码里能看到的「单次几十 MB 级」分配点有三处,但哪一处都不足以解释 2.5 GB,而且会话 2 里风暴才发了 13 条:每轮上传的原图 base64 + 缩略 data URL + 请求体副本(`storyboard-overview-sync.ts:91-96`、`:130-134`);回写项的 base64 解码(`apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts:123-124`,`atob` → `Uint8Array`)和持久化(`:310-317`,只 grep 到行,没通读);`include_image=1` 让每拍都整包重取未 ack 的回写项(`comfy-sidecar-bridge.ts:877-883`)。

**还需要什么才能定因:**

1. 堆的时间线:面板挂上后每秒采一次渲染进程的堆/常驻内存(进程外 `ps` 采样即可,不用页内求值),对照「进项目前 / 挂面板前 / 挂面板后」三段——先分清是「进项目就涨」还是「挂面板才涨」。
2. 一份堆快照:崩前 30 秒用 CDP `HeapProfiler.takeHeapSnapshot` 落盘,看保留最多的对象类型(是 base64 字符串、回写项,还是 store 里的东西)。
3. 对照格:同一个克隆、面板挂着、**不投那两条 46 MB 回写项**(先处理 L6 §10-1 那个坑,收件箱里那两条在不在由用户定)——看还崩不崩。
4. 修掉 (1) 之后重跑格 0:风暴是三次崩溃唯一每次都在的东西,先拿掉它再看崩不崩,是最便宜的一刀。
5. 冒烟脚本把应用 stderr 落到 `<报告>.logs/`、留克隆模式下别抹 `Chromium/`(转储在里面,冒烟出口钩子会抹,run-0 §4)——不然每次都只剩一行 `Renderer process gone`。

**修法建议(按把握从高到低):**先落 (1) 的在途锁 + 引擎门,再按上面 1–3 取证;在拿到堆快照之前不建议针对回写链路改代码。另外看到一处另案:两次 L6 的主进程日志里都有两条 `Error occurred in handler for 'assets:batch-match': Error: spawn E2BIG`(`runSqliteJsonProcess` → `execFile`,参数过长),run-0 的 diagnostics 在 04:51:35Z、04:51:57Z 也有 `Asset batch-match failed`——装机版里资产批量匹配在这个项目上是坏的,和这四件事无关,记一笔。

### (3) 画布阶段页引擎未启动时没有返回入口

- **布局层(既定设计,不建议动)**:`apps/frontend/components/Layout.tsx:178-181`——`activeTab === "studio"` 且阶段是 `storyboard`/`imageWorkflow` 时走沉浸分支(`:182-199`),不渲染侧栏和面包屑,只有 `<AppOrb />`(`:195`)。注释 `:170-176` 写明是 09-10/09-11 裁定。L6 §3 实测:后台窗口里悬浮球这条路**走得通**(13:30:07 点「视频工作台」→ 13:30:14 阶段变成 workbench)。所以「没有返回入口」实为「只能靠悬浮球」。
- **占位分支(落点)**:`ComfyCanvasStudio.tsx:751-771`(`!running`,「ComfyUI 已就绪 / 启动 ComfyUI」),里面没有任何离开的按钮;同款占位还有 `:654-663`、`:667-690`、:`697-714`、`:719-726`、`:730-748`、`:775-782`;`Center` 在 `:839-845`。引擎跑起来后的分支(`:787-837`)也没有应用侧返回钮,`:785-786` 注释明说「画布即全部」。
- **改法**:给 `ComfyCanvasStudio` 加一个可选 prop(比如 `onExitCanvas?: () => void`),在 `:751-771` 等占位分支的按钮旁加一个「返回」钮;从 `studio/index.tsx:556` 传进来,回调照 `:577` 的写法 `viewModel.handleStageChange(<目标阶段>)`。风险:低——prop 可选,不传就是现状;目标阶段回哪要产品定(「视频工作台」有 `:577` 的先例;回上一个内容阶段要 `handleStageChange` 的门禁放行,plan §0.2 记它先查视觉风格与导演手册,那行我没读)。动手前先在可见窗口里看一眼 N5 是不是后台模式的假象(research-a E1 的保留意见仍在)。

### (4) 待审区驳回行不带镜号

- 落点:`apps/frontend/components/panels/studio/video-pending-review-section.tsx:117-126`。`:122` 只有 `<span>已驳回</span>`,`:123` 是原因;map 回调(`:117-119`)没取镜。
- 改法:`:118` 前加 `const shot = storyboards.find((item) => item.id === candidate.meta?.storyboardId);`(和 `:100` 同款),`:122` 前加 `<span>S{String(shot?.index ?? 0).padStart(2, "0")}</span>`(和 `:104` 同款)。风险:很低。`meta.storyboardId` 缺失时会显示 `S00`(待审行现在也是这个回落),要不要改成「镜号未知」顺手定一下;已审历史行 `:130-144`(`:132` 只有「已审」)同一处可以一起补。
- 出生提交 `c85844df65`(本次 blame);该文件干净。

## 5. 没做 / 没查到(如实)

- 400 的应答原文:没拿到(4a 重放、4b 抓包都不在本次派单内,本次也不许起应用)。「`uploads.py:62-66`」是按代码 + 读数推的最可能分支。
- 一轮多少张、封顶在哪个瓶颈:没量到(§2.4)。
- `apps/backend/comfyui/execute.py` 里那处 `/comfy/bridge/reference` 没读。
- `uploads.py` 那行在 10-23 搬家之前的出生提交没追。
- 1129 的 a4 为什么 `ok: False` 没查。
- `image-transfer.ts`(`prepareReferenceImageForTransfer`)只 grep 了行,没通读;每张上传的主线程成本没量。
- 1201 21:00 的包:没法 grep;Windows 装机版没看。
- `handleStageChange` 的门禁、冒烟脚本出口钩子的行号:引的是 plan.md,没亲读。
