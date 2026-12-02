# 取证员·装机包检查与崩溃(research-a,2026-12-02 10:35 收笔)

只读取证:没起应用、没起引擎、没跑冒烟、没用 GPU;只跑了 git/rg/cat/sed/ls/stat/grep/shasum/log show/ssh 只读。
行号口径:除特别注明外都是**当前工作树**行号。`server.py`、`ComfyCanvasStudio.tsx`、`storyboard-overview-sync.ts` 有别的会话未提交改动,HEAD 行号另注。

## 一句话结论

- 400 风暴的**结构**(5 秒 tick 无条件调保鲜、失败不缓存、指纹守卫写在 await 之后、保鲜返回 true 就强制重开画布)全在**已提交代码**里,HEAD 就有。
- 「1201 修复(分镜面板图片不是最新)」那批未提交改动是 **23:31 才写的**,晚于 21:00 打包、也晚于 22:33 那次冒烟,和那场风暴无关;它进了今天 09:47 的新包。
- **「86 次/秒」的精确触发环没有闭合**:读到的代码能解释「为什么失败后不会停」,但解释不了「为什么快到每秒上百次」。要现场时序。
- 健康态的一手对照拿到了:1129 三次同命令 sidecar 实收 `POST /comfy/bridge/reference` 各 **81–84 次、全 200**,一次性传完就停。
- 冒烟超时的直接原因是**渲染进程在「小说导入」开始后约 1 秒崩溃**,页内评估永不返回,撑到 245 秒外层上限;400 只是附带证据,正常跑完也会因它判红。
- Mac 上**没有**漫影渲染进程的系统 .ips 崩溃报告,统一日志也没有;栈顶帧这次拿不到。
- 装机包已被今早 09:47 的新包覆盖,21:00 那个包本机已不存在。

---

## A. 参考图上传的 400 风暴

### A1. 服务端会返回 400 的分支(读到)

路由 `POST /comfy/bridge/reference` 在 `apps/backend/image_gen/server.py:1079–1092`(工作树行号;该文件未提交改动只动停机逻辑,与这条路由无关)。

| 行 | 条件 | 400 的 code |
| --- | --- | --- |
| `server.py:549–552` | 请求体不是合法 JSON 对象(`_read_json()` 抛 ValueError) | `invalid_payload` |
| `server.py:1083–1085` | `name` 或 `imageB64` 缺失/空串/类型不对 | `bridge-reference-invalid` |
| `server.py:1086–1088` | `name` 含 `/`、`\`、`..` | `bridge-reference-invalid` |
| `server.py:1682–1683` | `uploads.upload_reference` 抛 `EngineOpError` | `comfy-op-error` |
| `server.py:1684–1685` | 其它 `ValueError` | `invalid_payload` |

`apps/backend/comfyui/uploads.py` 自己不发 HTTP 状态码,全以 `EngineOpError` 抛出、由 `server.py:1682` 统一转成 400:
- `uploads.py:35–37` 引擎没启动过(`manifest.recorded_port()` 为空且无 `MYSTUDIO_COMFYUI_BRIDGE_URL`)
- `uploads.py:39–43` base64 解不开 / 解出为空
- `uploads.py:62–66` **引擎不可达或拒收**(`urlopen` 抛任何异常)
- `uploads.py:67–68` 引擎应答异常
- `uploads.py:69–76` 引擎没按同名覆盖

分支范围收窄(推断):`manifest.py:312–324` 的 `recorded_port()` 是「manifest 里 engine.port 有值就返回」,本机已装引擎(`…/漫影工作室/comfyui/manifest.json` 在,708168 字节)→ `uploads.py:37` 那条「引擎没启动过」在本机不会触发。剩下最可能的是 `uploads.py:66`(引擎不可达/拒收,立即失败)或 `server.py:1083–1088`(参数校验,立即失败)。**具体哪条没抓到错误体,未定谳。**

### A2. 前端调用点与 name 形状(读到)

唯一的 HTTP 发起点:`apps/frontend/lib/comfyui/comfy/comfy-sidecar-bridge.ts:988–1004`,`uploadBridgeReference(name, imageB64)` → `POST /comfy/bridge/reference`,body `{ name, imageB64 }`,超时 60s;**任何失败一律 `return null`**(`:1001–1003`,吞错、无退避、无次数上限)。

三个业务调用点:

| 调用点 | name | 触发来源 |
| --- | --- | --- |
| `storyboard-overview-sync.ts:75`(`uploadShotPreviews`) | 帧1=`my-shot-<id 把非 [A-Za-z0-9._-] 换成 _>.jpg`;帧2=`my-shot-<id>-k2.jpg`(`storyboard-overview-comfy.ts:22–24、53–56`) | 保鲜链 |
| `storyboard-overview-sync.ts:118`(`ensureStageAssetCoversUploaded`) | `my-asset-<url 的 djb2 八位十六进制戳>.jpg`(`:135`) | 保鲜链 + 打开画布 |
| `comfy-canvas-open-workflow.ts:212`(单镜视频画布直开) | `my-shot-h3-<safeId>.jpg`(`:188`) | 用户点单镜动作,不在冒烟循环体里 |

这些 name 都不含 `/`、`\`;`.`,`-` 被保留,id 本身不含 `..` 时不会撞 `server.py:1086`。

### A3. 会让同一批上传反复触发的代码事实

全部在**已提交代码**里(下面括号内是 `git show HEAD:…` 按内容搜到的 HEAD 行号)。

- **S1 5 秒 tick 恒跑、不看引擎**:effect 只以 `hasBridge` 为条件(`ComfyCanvasStudio.tsx:365`,HEAD:315),`window.setInterval(() => void tick(), 5000)`(`:441`,HEAD:391),tick 里 `void syncStoryboardOverviewToLibrary(...)`(`:412`,HEAD:362)不等待。画布阶段页是 `forceMount` 恒挂载(`studio/index.tsx:462–477`),所以一进工作流这个循环就在。
- **S2 指纹守卫写在两次 await 之后、没有在途锁**:`storyboard-overview-sync.ts:164` 指纹相同就 `return true`;`:165` `await uploadShotPreviews`、`:171` `await ensureStageAssetCoversUploaded` 之后才在 `:175` 写 `lastSyncedFingerprint`(HEAD:150/151/157/161)。等待期间别的调用进来也能过 `:164` → 轮次可以重叠。
- **S3 失败不缓存、失败不熔断**:镜缩略 `:97` 只在成功时计数;资产封面 `:136–139` 只在成功时写 `assetCoverNameCache`(HEAD:83、122–123);两处 catch 全吞(`:98–100`、`:140–142`)。
- **S4 保鲜返回 true 就强制重开画布(每 5 秒一次,不经指纹守卫)**:`ComfyCanvasStudio.tsx:420–425`(HEAD:374)。指纹没变也 `return true`(`storyboard-overview-sync.ts:164`),所以只要 `autoOpenOverview` 且 webview 已挂,每个 tick 都调 `openStageWorkflowIntoCanvas(canvas, stageFlowNodesRef, true)` → `comfy-canvas-open-workflow.ts:137` `await ensureStageAssetCoversUploaded(payloads)` → 所有没缓存成功的封面再传一遍。
- **S5 webview 加载事件路径**:`ComfyCanvasStudio.tsx:221–222` `dom-ready`/`did-finish-load` → `inject`(`:204–209`,有 `__autoOpenInFlight` 在途锁)→ 同样落到 `open-workflow.ts:137`。
- **S6 `invalidateOverviewSyncForEngineStart` 的重置条件与调用点**:定义 `storyboard-overview-sync.ts:188–190`,只清 `lastSyncedFingerprint`,**不清封面缓存**(封面缓存只有 `resetOverviewSyncForTests` 清,`:179–182`)。唯一调用点 `ComfyCanvasStudio.tsx:576–589`(HEAD:528):条件 `running && !prevRunningRef.current`,依赖 `[running]`,`prevRunningRef` 初值 false。**组件每次新挂载时,只要那一刻 `running` 已为 true,就会清指纹并立即全量补跑一轮。**
- **S7 `assetCoverNameCache` 的重置条件**:只有测试用 `resetOverviewSyncForTests`(`:179–182`),生产路径不清。
- **S8 `running` 的来源**:`ComfyCanvasStudio.tsx:511` `remoteActive ? remoteReady : status?.serviceRunning === true && Boolean(port)`;status 轮询 `:262`(`pollIntervalMs: 1200, statusPollIntervalMs: 5000`)。
- **S9 `onCanvasRunningChange` 没人接**:`ComfyCanvasSwap.tsx:75` 透传,但两个挂载点 `studio/index.tsx:475、484` 都没传这个 prop;全前端搜 `onCanvasRunningChange:` 零命中。画布就绪态上抛这条链实际没接线。

### A4. 一手对照:健康态到底传多少次(命令与输出)

```
grep -a -c -F 'POST /comfy/bridge/reference HTTP/1.1" 200' apps/output/automation/clone-cleanup-1129-*.json.logs/sidecars/*.log
clone-cleanup-1129-a2-…/image-gen-20261129-230518.log : 200×84 4xx×0 行号14–97  总行230
clone-cleanup-1129-a3-…/image-gen-20261129-232700.log : 200×81 4xx×0 行号14–94  总行244
clone-cleanup-1129-a4-…/image-gen-20261130-002322.log : 200×82 4xx×0 行号14–95  总行300
```

读法:sidecar 把每个请求都写进访问日志(`[image-sidecar] "POST /comfy/bridge/reference HTTP/1.1" 200 -`)。健康态是**一口气传 81–84 次全成功,之后再没有这条请求**。

两点更正:
1. prd/记忆档写的「1130 同命令日志里只有 ×41–47」与 sidecar 实收(81–84)对不上,口径不同;**以 sidecar 访问日志为准**。
2. **「约 86 次/秒」是 21155 ÷ 245 秒的平摊值**。渲染进程 22:35:32 就崩了(记忆档;冒烟报告 `focusSamples` 里「stage novel start 小说导入」在 `2026-12-01T14:35:30.856Z`=本地 22:35:30.856,CDP target 出现在 14:33:23.570Z)。风暴至多持续约 128 秒 → 约 164 次/秒,瞬时速率比 86 高。

### A5. 最小机制假设(标明读到/推断)

**读到的**:失败之后没有任何东西让它停(S1–S7)。
**推断**:
- 400 来自立即失败的分支(A1),否则撑不到每秒上百次。
- 「健康 82 次就停、1201 停不下来」的差异点更像**环境**而不是代码:1129 的 sidecar 日志里有 `GET /comfy/engine/probe?url=http%3A%2F%2F192.168.0.101%3A17000`(走远端引擎,上传全 200);1201 冒烟日志第 6 行 `[real-project] engine routing config was not found (…/comfyui/remote-engine.json); the smoke app will fall back to local engine discovery`。`remote-engine.json` **现在仍然不存在**(只读 ls:`No such file or directory`)。→ 下次复跑门二还是走本地引擎发现,条件与 1201 相同。
- 候选 A「顺序循环持续跑」:21155 ÷ 82 ≈ 258 轮;要在 ~128 秒内跑完需每秒约 2 轮。S6 说明「组件重挂 + running=true」每次都会触发一轮全量,但我**没找到**能让组件每秒重挂 1–2 次的触发源(`ComfyCanvasSwap.tsx:72–78` 无条件渲染,无分支卸载;`studio/index.tsx:462–477` forceMount)。
- 候选 B「轮次重叠」:S2 的竞态 + S1 每 5 秒再起一轮 + 单轮超过 5 秒(读图+canvas 缩放+POST)。累计次数能凑到两万这个量级,但那是数值拟合,而且健康态同样该重叠却只传了一轮,不自洽。
- **结论:触发环未闭合。** 需要现场读 sidecar 访问日志的时间序列(速率是恒定还是线性增长)+ 抓一条 400 的错误体。

---

## B. 归属

### B1. 三个前端文件的未提交改动里有什么(读到)

`git -C /Users/zhengbingjin/Project/Github/MYStudio diff HEAD -- <文件>`:

- `ComfyCanvasStudio.tsx`(mtime **12-01 05:53:49**;`diff --stat` 记 56 行变更):只加了 `openRemotionStudioIntoCanvas`(第四期 P5a)、`workbench-export` 动作、`workbench-open-studio` 动作分支、`import { useEditingStore }`。**不碰** 5 秒 tick(364–446)、`.then` 支路(420–426)、引擎启动失效 effect(573–589)。
- `storyboard-overview-sync.ts`(mtime 12-01 23:31:52):只改 import、指纹数组(加 `shotPreviewSource/Version/2Source`)、`uploadShotPreviews` 的取源。**不碰** `:164/175` 的守卫结构和 `:124–139` 的缓存逻辑。
- `storyboard-overview-comfy.ts`(mtime 12-01 23:31:34):`shotPreviewSource`(视频镜取关键帧首图)、`shotPreviewVersion`(djb2 版本戳)是新增函数;HEAD 里主缩略只认 `mediaRef.kind === "image"`。
- 同批还有 `stage-payload-map.ts`(23:32:39)、`storyboard-pipeline-comfy.ts`(23:32:50)、`workflow-node-model-node-builders.ts`(23:32:27)。

`shardContentStamp`(`studio-workflow-shards.ts:177–183`)和 `effectiveKeyframes`(`keyframes.ts:21–27`)都是确定性的 → 指纹不会自己抖。

### B2. 嫌疑机制在已提交代码里,还是在未提交改动里

**在已提交代码里。** 依据:`git show HEAD:…` 按内容搜,`setInterval(…, 5000)`、`void syncStoryboardOverviewToLibrary(`、`openStageWorkflowIntoCanvas(canvas, stageFlowNodesRef, true)`、`invalidateOverviewSyncForEngineStart()`、`if (!hasBridge) return;` 在 HEAD 的 `ComfyCanvasStudio.tsx`(315/362/374/391/528)全有;守卫与缓存逻辑在 HEAD 的 `storyboard-overview-sync.ts`(83/122–123/150/151/157/161)全有。

顺带更正一处账:第四期 P6 官账写「遮罩会闪…`ComfyCanvasStudio.tsx:229` 他会话在途件」。229 行(`did-start-loading` → `setWebviewLoading(true)`)是工作树行号,HEAD:186 就有,**不在**未提交 diff 里。

### B3. 装机包核验(命令与输出)

**现状变了**:`/Applications/漫影工作室.app/Contents/Resources/app.asar` 的 mtime 是 **2026-12-02 09:47:45**,286467838 字节,sha256 `94f145bf6aef6447238e20625e006c6d7dea4efe561f42d03feb1e51edcf7e60`。今早又打了一次包(`apps/release/build-logs/electron-vite-build-20261202014720343.log` 09:47;`apps/release/build/mac-arm64/manying-studio-0.0.3-arm64-mac.dmg` 09:49)。**1201 21:00 的包已被覆盖。**

在**当前这个 09:47 包**里 `LC_ALL=C grep -a -c -F` / `grep -a -o -F | wc -l`:

| 标识串 | 命中行数 | 出现次数 | HEAD 源码里有吗 |
| --- | --- | --- | --- |
| `shotPreviewVersion` | 6 | 7 | 无(`git grep -l` HEAD=0 文件) |
| `shotPreviewSource` | 8 | 8 | 无 |
| `previewVersion` | 3 | 5 | 无 |
| `openRemotionStudioIntoCanvas` | 2 | 2 | 无 |
| `__myWorkbenchOpenStudioLayer` | 2 | 3 | 有(2 文件) |
| `workbench-open-studio` | 2 | 2 | 有(4 文件) |
| `/comfy/bridge/reference` | 1 | 1 | 有 |

→ 当前装机版**带着**全部未提交改动(「1201 修复」+ P5a/P4)。

对 **1201 21:00 那个包**只能间接判断:
- `ComfyCanvasStudio.tsx` 未提交改动 mtime 05:53:49 < 21:00 打包(`apps/release/build-logs/electron-vite-build-20261201130011595.log`,21:00:15),且至今未提交 → 按时间推断**随 21:00 包进了装机版**(与 prd 陈述一致)。但这几处都不在保鲜链/冒烟循环体里。
- 「1201 修复」五文件 mtime 23:31–23:32,晚于 21:00 打包 2.5 小时、晚于 22:33 冒烟 1 小时 → **不可能在 21:00 包里,也不可能参与 22:33 的风暴**(mtime 只是最后写入时间,不能排除「更早有早期版本」,但 diff 内容是同一个连贯功能)。
- 21:00 包本体:`/Applications` 已被覆盖;`apps/release/` 只剩 12-02 09:49 的 dmg/zip;外接盘 `/Volumes/郑冰津/MA` 限深 4 没找到 asar/dmg。**没法在那个包里 grep。**

---

## C. 冒烟为什么超时

文件:`apps/build/smoke/run-visible-workflow-smoke.mjs`。

- **245 秒从哪来**:`:154` `realProjectWorkflowBaseTimeoutMs = 180_000 + 20 * safeStepDelayMs + realProjectColdTopologyAllowanceMs(60_000,:153)`;后台模式默认步延迟 250ms(`:85` `defaultStepDelayMs = runInBackground ? 250 : 2500`)→ 180000 + 5000 + 60000 = **245000**。真项目不带 `--auto-video/--first-shot-preview/--production-canvas-video` 时下限就是它(`:155–163`),可用 `MYSTUDIO_VISIBLE_WORKFLOW_TIMEOUT_MS` 调高但不能低于下限(`:164–174`)。
- **「小说导入」阶段在等什么**:阶段循环 `:3025–3060`。后台模式下 `clickStage` = `await window.mystudioWorkflowSmoke?.setWorkflowStage?.(stage.id)` + 250ms 延迟(`:2308–2312`);然后 `waitFor(谓词, stage.id === 'storyboard' ? 45_000 : 8_000)`(`:3029–3049`)。小说导入的判据是 `novelReady = data.chapterId === chapterId && data.chapterTitle === chapterTitle && data.sourceLength >= 8000`(`:2266`)。`waitFor` 是页内 250ms 轮询,**超时只返回 null、不抛错**,循环会继续(`:2059–2066`)。
- **所以卡住的不是那 8 秒窗口**。日志顺序是 `[visible-run] stage manuals ready=true storyboards=19 videoCandidates=7`(14:35:30.844Z)→ `stage novel start 小说导入`(14:35:30.856Z)→ 没有下一条 `stage novel ready=…`。渲染进程 22:35:32 崩(记忆档)→ 整个页内表达式(一次 `Runtime.evaluate awaitPromise`,`:1691–1695`)永不返回 → 外层 `withTimeout(evaluatePromise, "visible step-by-step workflow run", safeWorkflowTimeoutMs)`(`:1698–1702`)到点抛 `timed out after 245000ms`。
- 另一个被忽略的读数:**「风格与导演」阶段用了 98 秒**(14:33:52.696Z → 14:35:30.844Z),而它的窗口只有 8 秒 + 250ms 延迟。说明页内每一步 evaluate 都被拖慢到几十秒级,主线程在崩之前已经饱和很久了(推断:400 风暴的读图 + canvas 缩放在主线程)。
- **控制台错误影不影响判定**:两条路都红,但角色不同。
  - 超时路:`runtimeProblems` 只是附在错误消息里带出来(`:1729–1735`,取前 12 条),**不是超时的原因**;`finalPageState=null` 是因为崩后 5 秒探针也没返回(`:1711–1728`)。
  - 正常跑完路:`runtimeProblems.length > 0` 直接算失败(`:3264`,真项目分支;`:3340`,隔离分支)。所以就算没崩、没超时,21155 条 400 也会让门红。
  - 400 为什么进 `runtimeProblems`:`Log.entryAdded` 且 `level === "error"`,不属于两条例外(`:1583` project-file 404、`:1590–1592` CDN 网络失败)→ `:1595` 入列。
- **1201 没有留下日志目录的原因**:`<报告>.logs/` 是脚本在**删除克隆时**才拷出来的(`:1112–1113`);1201 带了 `MYSTUDIO_SMOKE_KEEP_CLONE=1`(报告 `cloneCleanup.kept: "MYSTUDIO_SMOKE_KEEP_CLONE=1"`),克隆没删 → 日志没拷 → 克隆后来被手工删掉,日志一起没了。克隆目录 `…/mystudio-project-workflow-run-tDiFoz` 现已不存在(ls 报 No such file)。

---

## D. 崩溃

### D1. Mac 侧:没有系统 .ips

```
ls -lat ~/Library/Logs/DiagnosticReports/            → 12-01 只有 5 件 SFA-*/proactive_event_tracker 的 .diag,无漫影
ls ~/Library/Logs/DiagnosticReports/Retired/         → 12-01 21:30–22:36 有 8 件 dotnet-*.ips、15:20 一件 Chrome,无漫影
/usr/bin/log show --start "2026-12-01 22:35:25" --end "2026-12-01 22:35:45" --predicate 'process == "launchd" AND eventMessage CONTAINS "漫影"'   → 空
/usr/bin/log show … --predicate 'process == "ReportCrash" OR process == "crashreporterd" OR process == "osanalyticsd" OR (process == "kernel" AND eventMessage CONTAINS[c] "漫影")' → 空
```

另有一次谓词写得过宽的 `log show`(22:35:20–22:35:45,含 `com.apple.xpc`),出来的全是别的进程的 xpc invalidated 噪音,没有漫影相关行,未采用。

**异常类型与崩溃线程栈顶帧:拿不到。** Mac 这边唯一的记录是记忆档引的那一行 `22:35:32 Renderer process gone reason=crashed exitCode=5`(SIGTRAP),它来自克隆里的应用诊断日志,克隆已删,我这次**没能亲读**——那一行是二手(记忆档转述),不是我读到的。

为什么没有 .ips(推断,未证):Electron/Chromium 渲染进程自带 crashpad,先截了 SIGTRAP,系统 ReportCrash 就不出 .ips;minidump 会落在克隆的 user-data-dir 里,随克隆没了。我在 `apps/electron`、`apps/build/packaging` 搜 `crashReporter|minidump|setCrashDumpsDir` 零命中(搜索范围有限,主进程代码可能在别的目录)。

### D2. Windows 侧(只读 ssh,一手)

```
ssh -o BatchMode=yes -o ConnectTimeout=8 zbj@192.168.0.101 "powershell … Select-String -Pattern 'Renderer process gone|render-process-gone' …"
文件 E:\IP\漫影工作室\logs\diagnostics\diagnostics-2026-12-01.jsonl : Length 11014, LastWriteTime 2026/12/1 23:14:17;匹配 1 行
{"timestamp":"2026-12-01T14:15:56.615Z","level":"error","category":"runtime","message":"Renderer process gone","context":{"reason":"crashed","exitCode":-2147483645}}
```

UTC 14:15:56 = 本地 22:15:56;`-2147483645` = `0x80000003`(STATUS_BREAKPOINT,x86 `int3`)。与 Mac 的 exitCode=5(SIGTRAP)是同一类「立即崩」信号(这是对照推断,不是新证据)。

### D3. Electron 版本

- 仓库声明 `apps/package.json:145` `"electron": "^44.5.1"`
- 装机包实测 `/Applications/漫影工作室.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/Info.plist` → `CFBundleVersion = 44.5.1`
- 应用版本 `0.0.3`
- Windows 装机版的 Electron 版本这次没查(同一个 electron-builder 配置出的包,推断同为 44.5.x,未核)。

### D4. 崩溃与风暴的时间关系(读到的时间戳 + 推断)

- 渲染进程崩在「切到小说导入阶段」之后约 1.1 秒:`stage novel start` 14:35:30.856Z,崩 22:35:32。
- 崩之前「风格与导演」阶段已被拖到 98 秒(窗口本该 8 秒)。
- 两次崩(Win 22:15:56、Mac 22:35:32)都在「画布/高负载 + CDP 评估」同时存在时;两次零崩的对照都没开画布 webview(记忆档)。
- 变量没拆过:**到底是「CDP 评估」触发,还是「画布负载」自己就会崩,还是两者都要**,现在不知道。

---

## E. ③④ 的修复落点(只定落点)

### E1. 画布阶段页为什么没有返回入口

- 引擎未跑时整个组件返回一个占位:`ComfyCanvasStudio.tsx:724–744`(`if (!running) return <Center>…ComfyUI 已就绪…<Button data-comfy-canvas-start>启动 ComfyUI</Button></Center>`),**里面没有返回钮**;`Center` 定义 `:812–818`。前面的占位分支同理(`:627–636`、`:640–663`、`:670–687`、`:692–699`、`:703–721`、`:748–755`)。
- 引擎跑起来后的分支(`:760–809`)也没有应用侧返回钮——`:758–759` 注释明说「画布即全部」。
- 阶段页外层:`studio/index.tsx:462–477`,`<TabsContent value="storyboard" forceMount …><div …><ComfyCanvasSwap autoOpenOverview … /></div></TabsContent>`,外层没包任何导航。对照工作台阶段 `:487–498` 的 `WorkbenchTab … onBackToCanvas={() => viewModel.handleStageChange("storyboard")}` 是有返回钮的。
- 应用的导航件是 `TabBar.tsx`(侧栏,`:23–37` 按 `inProject` 分支)和悬浮球 `AppOrb.tsx`(`:101` `inStudio = activeTab === "studio"`,`:103` `activeStage`,`:173` `data-workflow-active-stage` 只在 inStudio 时挂)。
- **没查清的**:N5 说的「侧栏与返回钮不渲染」到底指哪一个——应用侧栏 `TabBar`、悬浮球 `AppOrb`、还是引擎 webview 里的漫影侧栏;以及它们在那个场景下不渲染的具体条件。那次是在**后台模式(窗口不显示、accessory 策略)**的克隆上用 CDP 看的,悬浮球这类靠悬停/焦点出现的东西在隐藏窗口里本来就可能不渲染——N5 有可能是后台模式的假象,**这一点没验证**。
- 建议落点:最小改法是 `:724–744` 占位分支里加一个「返回上一阶段/概览」钮,回调用宿主已有的 `viewModel.handleStageChange(...)`(现在组件没有这个 prop,要从 `studio/index.tsx:475` 传进来)。动手前先在**可见窗口**里确认 N5 是否真复现。

### E2. 驳回行不带镜号

`apps/frontend/components/panels/studio/video-pending-review-section.tsx`:
- 驳回行 `:117–126`:`<span>已驳回</span>{reason ? <span>原因:{reason}</span> : null}`(`:122–123`),没有 S 号。
- 对照待审行 `:100` 取镜 + `:104` `<span>S{String(shot?.index ?? 0).padStart(2, "0")}</span>`。
- 落点:`:117` 的 map 回调里加 `const shot = storyboards.find((item) => item.id === candidate.meta?.storyboardId);`,`:122` 前加同款 S 号 span。
- 顺带:已审历史行 `:130–144` 也只有「已审」(`:132`)不带镜号,同一处可一起补。
- 该文件当前干净(`git status --porcelain` 无改动)。

---

## 建议的下一步(给执行员)

1. **复跑门二并保住日志**(不要带 `MYSTUDIO_SMOKE_KEEP_CLONE`,让脚本自己把 `<报告>.logs/` 拷出来):
   `cd /Users/zhengbingjin/Project/Github/MYStudio/apps && MYSTUDIO_SMOKE_APP_BIN=/Applications/漫影工作室.app/Contents/MacOS/漫影工作室 npm run smoke:workflow:background:project`
   预期读数:`apps/output/automation/background-workflow-project-report.json.logs/sidecars/image-gen-*.log` 里 `grep -c 'POST /comfy/bridge/reference HTTP/1.1" 400'`;用日志里每 1.2s/5s 的 `GET /comfy/engine/status`、`/health` 当时钟估速率(恒定 or 线性增长 → 区分候选 A/B);`…/diagnostics/diagnostics-2026-12-02.jsonl` 里 `Renderer process gone`。注意:现在跑的是 09:47 包(带「1201 修复」),不是 21:00 包;`remote-engine.json` 仍不存在 → 还是本地引擎发现。约 5–6 分钟,GPU 0(引擎若被自动拉起会占显存但不出图)。
2. **抓一条 400 的错误体**:sidecar 访问日志只有状态码没有 code。最省事的办法是执行员在 `server.py:1682–1683`(`_send_error_json` 之前)加一行只打印 status/code 的日志(不改行为),打包后复跑第 1 步。这是「改」,要用户拍板。不要用 CDP evaluate 去拿 token 再手发请求——CDP 评估正是崩溃嫌疑。
3. **拆崩溃变量**(都用冒烟克隆 + `MYSTUDIO_SMOKE_BACKGROUND=1` + `--user-data-dir=<克隆>`,不碰生产数据目录):四格 = {引擎起/不起} × {发/不发 CDP evaluate}。已知的只有「都开=崩」。先跑「引擎起 + 不发 evaluate」(看画布负载自己会不会崩)和「引擎不起 + 发 evaluate」(看纯 CDP 会不会崩)。每格 3–5 分钟。要拿栈:跑完先看 `<克隆>/Crashpad` 或 `<克隆>/Crash Reports` 有没有 minidump,再决定用不用 MinidumpStackWalk(本机有没有这个工具没查)。
4. N5 复现确认:在**可见窗口**的克隆上进画布阶段页、不起引擎,看 `document.querySelector('.studio-sidebar')`、`[data-workflow-orb]` 在不在 DOM 里,再决定落点。

## 风险与回退

- 复跑门二会在用户正在用的 Mac 上起一个后台应用(不弹窗,但 400 风暴会吃 CPU;引擎可能被自动拉起占显存)。回退:脚本到点自己终止应用(`[background-run] terminated smoke app`);若检测到用户在用的漫影实例,脚本会快速失败不杀(prekill 探测)。
- 冒烟克隆在 `$TMPDIR`,不写生产存盘;报告里 `cloneSeed.projectDir` 指向克隆内 `projects/_p/<pid>`。跑完核对 `apps/build/scripts/store_snapshot_guard.py` 一致即可。
- 第 2 步要改 `server.py`——该文件**有别的会话未提交改动**(停机逻辑)。不能直接在工作树上改了打包,要走那个会话或单独起干净分支/worktree(worktree 本次不允许,需用户另定)。
- 当前 `/Applications` 是 09:47 的新包,任何「装机版」结论都只对这个包成立,别再往 21:00 包上套。

## 需要用户拍板 / 亲眼看

- 要不要现在复跑门二(用户在用 Mac;会吃 CPU、可能起引擎)。
- 第 2 步加日志要不要做、在哪个会话做(`server.py` 有他会话在途改动)。
- N5 要不要先在可见窗口确认是不是后台模式假象,再决定改不改。
- 21:00 包已不在:如果非要在那个包上取证,只能问用户有没有另存。

## 查不动的

- Mac 渲染进程的异常类型与栈顶帧:无 .ips、统一日志空、克隆已删。
- 1201 21:00 装机包里有没有带未提交改动:包已被覆盖,只能按 mtime 间接推。
- 400 的具体分支:没抓到错误体。
- 「86 次/秒」的触发环:代码只解释了「为什么不停」,没找到「为什么这么快」的触发源。
- N5「侧栏/返回钮不渲染」的具体条件与所指对象。
- Windows 装机版的 Electron 版本(没查);1201 冒烟的完整日志(没留下)。
