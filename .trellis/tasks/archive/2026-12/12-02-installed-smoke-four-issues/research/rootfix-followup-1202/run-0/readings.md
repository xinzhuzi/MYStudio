# run-0 读数(W2 第 1–3 步 + W3 格 0)

取证员:只读取证,未改任何产品代码。读数时间 2026-12-02 12:46–13:05(本地时间;日志里的 UTC 时间 = 本地 − 8 小时)。
除特别注明外,读数对象都是 `run-0/` 里的拷贝(拷贝时间 12:56:30,应用退出之后)。

## 0. 一句话结论

- 装机包第二道检查**仍没过**:`POST /comfy/bridge/reference` 在 sidecar 访问日志里 **400 共 30852 条、200 共 0 条**(健康态是 81–84 条全 200)。
- 渲染进程**崩了**:`Renderer process gone`,reason=crashed,exitCode=5,04:54:41.932Z(本地 12:54:41.932),在冒烟脚本进入「小说导入」阶段后约 1.13 秒。
- 跑前跑后包指纹相同;在用输入目录 mtime 无变化;冒烟退出码 1;克隆保留。
- **收尾时(13:07:03)发现装机包已被别的会话换掉**:现在是 `3eb1eab8…`(13:04:38 装)。本文件的全部读数都取在换包之前,只对 `79e91091…`(11:58:25 的包)成立;下一段跑的是另一个包。详见第 8 节。

## 1. W2 第 1 步:硬前置(跑前现读)

| 项 | 命令 | 读数 |
| --- | --- | --- |
| 包指纹 | `shasum -a 256 /Applications/漫影工作室.app/Contents/Resources/app.asar` | `79e91091ab15aba6541976429be86a1daa29dd5f534163aa0369276dd64fd9fa`;mtime 2026-12-02 11:58:25;286470318 字节(12:46:53、12:50:22 两次,以及 smoke-run.log 第 2 行 12:50:58,三次相同) |
| 17001 | `lsof -nP -iTCP:17001 -sTCP:LISTEN` | 空,退出码 1(12:46:53、12:50:22);smoke-run.log 第 3 行 `17001: no listener`(12:50:58) |
| 漫影实例 | `pgrep -fl "漫影工作室.app"` | 空,退出码 1(12:46:53、12:50:22) |
| 引擎进程 | `pgrep -fl "ComfyUI\|comfyui"` | 空,退出码 1(12:46:53、12:50:22) |
| 17595 | `lsof -nP -iTCP:17595 -sTCP:LISTEN` | 空,退出码 1 |
| 在用输入目录 | 目录从生产 manifest 的 `inputDir` 读 | `/Users/zhengbingjin/Project/IP/漫影工作室/comfyui/input`;`stat -f '%m %N' "$IN"/my-shot-* "$IN"/my-asset-* \| sort` → **504 行**(my-shot 39 + my-asset 465),sha256 `e0c6aac68c23516f0c659b744e045c8c78c593f94f4cf5e16d693bbf4c5972d3`,落 `engine-input-before.txt` |
| remote-engine.json | `ls "/Users/zhengbingjin/Library/Application Support/漫影工作室/comfyui/remote-engine.json"` | `No such file or directory`(=仍走本地引擎发现,与 1201 同条件) |
| 旧克隆 | `ls -lad "$TMPDIR"/mystudio-project-workflow-run-*` | 无匹配 → 启动清扫无物可删(smoke-run.log 第 9 行 `scanned=0 removed=0 kept=0 skipped=0`) |
| 工作树 | `git -C … status --porcelain \| wc -l` | 48 行在途;冒烟脚本本体 `run-visible-workflow-smoke.mjs` 无在途改动(mtime Nov 30 00:13) |

冒烟脚本的实例守卫没有触发:smoke-run.log 第 14 行 `[visible-run] no running MYStudio instance detected; proceeding without prekill`。

被覆盖的旧报告:跑之前 `apps/output/automation/background-workflow-project-report.json` 是 12-01 22:37 那跑的(5095 字节,sha256 `de67b8934bd7a874db782f050851bfd54b790d9532fac68b26a6c444a4ee1a93`),已先拷一份到 `.tmp/rootfix-followup-1202/prev-report-1201-2237.json`(哈希相同)。它旁边本来就没有 `.logs` 目录。

## 2. W2 第 2 步:留克隆那一跑(= 格 0)

命令(计划 W4 第 2 步原文,后台跑,输出落 `.tmp/rootfix-followup-1202/smoke-run.log`):

```
cd /Users/zhengbingjin/Project/Github/MYStudio/apps && MYSTUDIO_SMOKE_KEEP_CLONE=1 MYSTUDIO_SMOKE_APP_BIN=/Applications/漫影工作室.app/Contents/MacOS/漫影工作室 npm run smoke:workflow:background:project
```

- 起跑 12:50:59;结束 `npm_exit=1 at 2026-12-02 12:55:36`(smoke-run.log 第 30864 行)。**冒烟退出码 = 1。**
- 失败原因(smoke-run.log 第 30857 行):`visible step-by-step workflow run timed out after 245000ms; finalPageState=null | runtimeProblems[30838]`。
- 收摊:第 30859 行 `terminated smoke app: pid=4873`;第 30860、30863 行 `clone kept (MYSTUDIO_SMOKE_KEEP_CLONE=1)`;第 30861–30862 行出口钩子抹掉了本场克隆自己的 `comfyui/remote-image-token.txt` 与 `Chromium/`(计划 §0.2 已知行为)。
- 应用已退核对(12:55:57):`pgrep -fl "user-data-dir=<克隆>"` 空(退出码 1);`pgrep -fl "漫影工作室.app"` 空;17595、17001 均无监听。
- 跑后包指纹(12:55:57):`79e91091ab15aba6541976429be86a1daa29dd5f534163aa0369276dd64fd9fa`,mtime、字节数同前 → **跑前跑后两次相同**。
- 克隆:`/var/folders/1k/2665d1ms78vgwtdwp5166gww0000gn/T/mystudio-project-workflow-run-msLYUG`,带 `.mystudio-smoke-keep-clone` 标记;应用主进程 PID 4873、调试口 9788;sidecar PID 4916、口 17595。
- 路由件:smoke-run.log 第 10 行 `engine routing config was not found (…/comfyui/remote-engine.json); the smoke app will fall back to local engine discovery`。

证据拷贝(12:56:30,`cp -R <克隆>/logs/sidecars <克隆>/logs/diagnostics run-0/` + 报告 JSON),源与拷贝 sha256 逐件相同:

| 文件 | 字节 | sha256 |
| --- | --- | --- |
| `sidecars/image-gen-20261202-125125.log` | 2111866 | `879a11fed83b0742c2500ee9a0926d2238047324a0d7788af96226ad424a236e` |
| `diagnostics/diagnostics-2026-12-02.jsonl` | 9555 | `8659ba431f73db968f9656703c64a73f7db11eb8802e6ba122a6948556b76c75` |
| `background-workflow-project-report.json` | 5099 | `5bf39b9852e99bf88e141fff2181fa2b5258ab82089133c96456ce3ae0549ed7` |

克隆路径与包指纹另记在 `run-0/clone-path.txt`。

## 3. W2 第 3 步:读数(对象 = run-0/ 拷贝)

### 3.1 条数

```
grep -a -c -F 'POST /comfy/bridge/reference HTTP/1.1" 400' run-0/sidecars/image-gen-20261202-125125.log   → 30852
grep -a -c -F 'POST /comfy/bridge/reference HTTP/1.1" 200' run-0/sidecars/image-gen-20261202-125125.log   → 0
```

- 参考图上传请求总共 30852 条,状态码只有 400 一种。
- 日志共 31044 行、2111866 字节。
- 整份访问日志按「方法 路径 状态码」计数:
  - `POST /comfy/bridge/reference` 400 × 30852
  - `GET /comfy/engine/status` 200 × 46
  - `POST /comfy/bridge/storyboards` 200 × 38;`GET /comfy/bridge/writebacks?cursor=0&include_image=1` 200 × 38;`GET /comfy/bridge/actions?cursor=0` 200 × 38
  - `POST /comfy/engine/start` 200 × 6;`GET /comfy/engine/remote` 200 × 4;`GET /health` 200 × 3;`GET /comfy/plugins` 200 × 3
  - `GET /comfy/jobs/<id>` 200 × 11(5383ee56fcf2×2、f05734e22e81×2、ec807bd9d6fc×2、cc6bfc2103aa×2、42a2c45397e1×2、eed0e6ad5620×1)
  - 非访问行 5 行:第 1 行 `[start] … pid=4916`、第 2 行 `listening on http://127.0.0.1:17595`、第 31042 行 `收到退出信号,收摊`、第 31043 行 `shutdown complete`、第 31044 行 `[exit] code=0 signal=null`
- 渲染进程控制台一侧(冒烟脚本收到的 `Log.entryAdded`,取自 smoke-run.log):同类 400 条目 **30838 条**,与 sidecar 实收只差 14 条。
- 对照:健康态 81–84 条全 200(取证 A 第 11 行、A4);1201 那跑报告里是 `runtimeProblems[21155]`(留底件 `prev-report-1201-2237.json`)。

### 3.2 速率曲线

访问日志**没有逐行时间戳**,所以曲线只能按「相邻两次状态轮询之间的 400 条数」来读。轮询口径照计划:`GET /comfy/engine/status|/health`,共 49 条(46 + 3)。定时器出处(工作树行号,该件他会话在途有改动):`ComfyCanvasStudio.tsx:265` `statusPollIntervalMs: 5000`,`:446` `setInterval(() => void tick(), 5000)`。

每个轮询区间里的 400 条数(按出现顺序,49 个区间;`S` 标 engine/start 所在区间):

```
0, 0, 0, 0,                       ← 风暴前 4 个区间
31, 399, 717, 811, 798,           ← 爬坡
30, 0, 4, 7,                      ← 第 2819–2840 行一带的一次短暂低谷(几次密集轮询)
749, 752, 126(S), 686,
857, 818, 873, 852, 865, 831, 146(S), 655,
841, 870, 868, 841, 912, 878, 204(S), 666,
911, 922, 955, 931, 921, 872, 242(S), 655,
936, 957, 970, 970, 945, 956, 72(S), 868,
+ 末条轮询(第 30356 行)之后还有 682 条
```

- 含 400 的区间 44 个,合计 30170 + 682 = 30852。
- 形态:**爬坡后平稳**。除爬坡段和 6 次 engine/start 所在区间外,每个区间 655–970 条,中位数 841。不是线性增长,也不是前密后疏。
- 四等分(每份 11 个非零区间)合计:4424 / 8294 / 9009 / 8443。前低是因为含爬坡段;末份含两次低谷(242、72)。
- 每次 `POST /comfy/engine/start` 所在的区间出现一次低谷:126 / 146 / 204 / 242 / 72 条(相邻区间是 750–970 条),下一区间回到 655–686,再往后回到 900 以上。
- 最长的一段连续 400 行是 935 行(第 25591–26525 行),中间没有任何别的请求。
- 有时间戳的旁证(冒烟脚本日志行号 + diagnostics 时间):「stage manuals start 风格与导演」在 smoke-run.log 第 2801 行、04:51:55.911Z;「stage manuals ready」在第 30855 行、04:54:40.801Z。两行之间夹着 28053 条控制台 400 → 164.890 秒里 28053 条,**约 170 条/秒**。此前(prewarm ready 04:51:26.284Z 到 manuals start)已有 2785 条。
- 推算(标明是推算,不是直读):平稳段每个区间(标称 5 秒)约 810–970 条,是健康态一整轮(81–84 条)的 10–12 倍;按 170 条/秒折算约每秒 2 轮。
- 风暴何时停:控制台条目(30838)只能由活着的渲染进程发出,sidecar 实收只多 14 条,且 diagnostics 里「Renderer finished loading」只有一条(04:51:25.733Z)——代码上 `render-process-gone` 的处理只写一行诊断、不重载(`main-window.ts:266-273`,HEAD,无在途改动),`did-finish-load` 每次都会记一条(`:234-242`)。→ **推断:风暴随渲染进程崩溃一起停了**,其后约 54 秒(04:54:41.932Z → 04:55:35.697Z)sidecar 没有再收到任何请求,直到冒烟脚本 245 秒超时收摊。
- 风暴起点时刻也是推算:末条轮询离崩点不到一个区间,38 个 tick × 约 5 秒 ≈ 190 秒 → 起点约在 04:51:42–04:51:50Z(渲染进程 04:51:25.733Z 加载完之后十几秒,冒烟脚本进项目、工作流面板挂上的时候)。

### 3.3 风暴起点

首条 400 在日志**第 15 行**。它前面的 10 行(第 5–14 行)原样:

```
 5 [out] [image-sidecar] "GET /comfy/engine/status HTTP/1.1" 200 -
 6 [out] [image-sidecar] "GET /comfy/engine/remote HTTP/1.1" 200 -
 7 [out] [image-sidecar] "GET /comfy/engine/status HTTP/1.1" 200 -
 8 [out] [image-sidecar] "POST /comfy/bridge/storyboards HTTP/1.1" 200 -
 9 [out] [image-sidecar] "GET /comfy/bridge/writebacks?cursor=0&include_image=1 HTTP/1.1" 200 -
10 [out] [image-sidecar] "POST /comfy/engine/start HTTP/1.1" 200 -
11 [out] [image-sidecar] "GET /comfy/bridge/actions?cursor=0 HTTP/1.1" 200 -
12 [out] [image-sidecar] "GET /comfy/jobs/5383ee56fcf2 HTTP/1.1" 200 -
13 [out] [image-sidecar] "GET /comfy/engine/remote HTTP/1.1" 200 -
14 [out] [image-sidecar] "GET /comfy/plugins HTTP/1.1" 200 -
15 [out] [image-sidecar] "POST /comfy/bridge/reference HTTP/1.1" 400 -
```

- 第一批是连续 30 条 400(第 15–44 行),夹在同一个引擎启动任务(5383ee56fcf2)的两次轮询(第 12、45 行)之间。
- 再往前(第 1–7 行)只有 sidecar 启动、`/health`、`engine/status`、`engine/remote`——也就是画布组件挂上、第一次 tick(`storyboards` + `writebacks`)、发起引擎启动之后,第一批上传就全是 400。

### 3.4 引擎状态

```
grep -a -n -E 'engine routing|engine/probe|engine/start|engine/stop' run-0/sidecars/image-gen-20261202-125125.log
```

输出只有 6 行,全是 `POST /comfy/engine/start HTTP/1.1" 200`:第 10、4351、10291、16345、22769、29445 行。sidecar 日志里没有 `engine routing`、`engine/probe`、`engine/stop` 行(`engine routing` 那句只在 smoke-run.log 第 10 行,见第 2 节)。

按计划口径如实记:**克隆无引擎、启动尝试失败;不是「引擎被拉起」。**依据分三层:

1. 「启动尝试」是直读:6 次 `engine/start` 都回了 200,每次后面跟 1–2 次 `GET /comfy/jobs/<id>`。200 只表示任务被受理——`JobRegistry.start` 是另起线程跑任务,异常写进 job 状态(`engine_manager.py:866-873`,HEAD 版行号;该件工作树里有他会话在途改动,行号有平移)。
2. 「起不来」的依据:
   - 克隆 comfy 家里没有 venv,引擎目录只有一层 `custom_nodes/`:`ls <克隆>/comfyui/ComfyUI` → 只有 `custom_nodes`;`ls -d <克隆>/comfyui/venv` → `No such file or directory`。
   - 克隆清单顶层 `engineDir`、`venvDir` 都是空,缺省解析到 `comfy_home()/ComfyUI` 与 `comfy_home()/venv`(`manifest.py:135-148`,HEAD,无在途改动)。
   - 全部 30852 条上传都是 400,一条 200 都没有;跑完后 `pgrep -fl "ComfyUI|comfyui"` 为空、17001 无监听。
3. **没拿到的**:引擎启动任务失败时的报错原文。访问日志不记 job 结果,diagnostics 21 行里也没有任何引擎相关的行。

克隆清单与生产清单的几个值(只读):两份顶层 `inputDir` 都是 `/Users/zhengbingjin/Project/IP/漫影工作室/comfyui/input`(在用输入目录),`engine.port` 都是 17001。

### 3.5 崩没崩(同时是 W3 格 0 的读数)

```
grep -n 'Renderer process gone' run-0/diagnostics/diagnostics-2026-12-02.jsonl
16:{"timestamp":"2026-12-02T04:54:41.932Z","level":"error","category":"runtime","message":"Renderer process gone","context":{"reason":"crashed","exitCode":5}}
```

- **崩了。**`Renderer process gone` 只有这 1 行:reason=`crashed`,exitCode=`5`,04:54:41.932Z(本地 12:54:41.932)。
- diagnostics 共 21 行,按 `crash|gone|render-process-gone|child-process-gone|gpu-process|unresponsive|fatal|oom|killed` 搜,只命中这 1 行。没有第二条「Renderer finished loading」→ 崩后没有重载。
- 其余行概要:04:51:25.073–25.093Z 四行 TTS `/health` 请求失败(127.0.0.1:17593,错误类别 network);04:51:25.733Z `Renderer finished loading`;04:51:26.084–26.096Z 启动维护开始/结束;04:51:26.281Z `[visible-run] sidecar prewarm ready`;04:51:35.558–35.564Z、04:51:57.1Z `Asset batch-match failed`(error,category asset)各一次;04:51:55.911Z `stage manuals start 风格与导演`;04:54:40.801Z `stage manuals ready=true storyboards=19 videoCandidates=7` 与 `stage novel start 小说导入`;04:55:35.697–35.699Z 两行 TTS `/health` 失败;04:55:35.732Z `sidecar image-gen 退出 code=0 signal=null`。
- `exitCode=5` 的含义**没核**(没读 Electron/Chromium 源,不下结论)。

### 3.6 报告 focusSamples 时间戳:崩点在哪个阶段

`run-0/background-workflow-project-report.json`(`ok=false`,`generatedAt` 2026-12-02T04:55:35.689Z,`foregroundViolation=false`,`userDataDir` = 克隆路径,`debugPort` 9788):

| 时间(UTC) | reason | 当时前台应用 |
| --- | --- | --- |
| 04:51:24.295Z | before app launch | ZCode (23951) |
| 04:51:25.598Z | after CDP target appeared | ZCode (23951) |
| 04:51:55.911Z | `[visible-run] stage manuals start 风格与导演` | 微信 (760) |
| 04:54:40.801Z | `[visible-run] stage manuals ready=true storyboards=19 videoCandidates=7` | 微信 (760) |
| 04:54:40.811Z | `[visible-run] stage novel start 小说导入` | 微信 (760) |
| 04:55:35.671Z | after workflow failure | ZCode (23951) |

- **崩点 04:54:41.932Z = 「小说导入」阶段开始(04:54:40.811Z)后 1.131 秒**,也是「风格与导演」阶段判就绪后 1.121 秒。
- 「风格与导演」这一步用了 164.9 秒(04:51:55.911Z → 04:54:40.801Z)。1201 那跑是约 98 秒(取证 A 第 147 行)。
- 崩后冒烟脚本没有再推进任何阶段,等到 245 秒总超时(04:55:35.671Z)收摊。
- 崩溃前后前台一直是微信/ZCode,`foregroundViolation=false`——后台模式没有抢前台。
- 报告的 `cloneCleanup`:`removed=false, kept=MYSTUDIO_SMOKE_KEEP_CLONE=1, appStillRunning=false`。

与 1201 那跑(留底件 `prev-report-1201-2237.json`)对照:同样是 245 秒超时、同样停在「小说导入」开始(1201 是 14:35:30.856Z),控制台 400 条数 21155 → 这次 30838。1201 那个保留克隆 `mystudio-project-workflow-run-tDiFoz` 跑前已不在 `$TMPDIR` 下(`ls` 无匹配),所以 1201 的 sidecar 侧条数无从对拍。

## 4. W3 第 4 步的崩溃物读数(只读,补充)

- `find <克隆> -maxdepth 4 \( -name '*.dmp' -o -iname 'Crashpad' -o -iname 'Crash Reports' \)` → 无输出。
- `<克隆>/Chromium` 不存在——被冒烟脚本出口钩子抹掉了(smoke-run.log 第 30862 行)。**若崩溃转储原本在 `Chromium/Crashpad` 下,这一跑已经不在了;留克隆模式下以后每跑都会这样。**
- `ls -lat ~/Library/Logs/DiagnosticReports/ | head -20`:最新一件是 12:49 的 `proactive_event_tracker-…triald….diag`,没有漫影的崩溃报告;`find ~/Library/Logs/DiagnosticReports /Library/Logs/DiagnosticReports -newermt '2026-12-02 12:50:00'` → 空。
- `/usr/bin/log show --start '2026-12-02 12:54:36' --end '2026-12-02 12:54:57' --predicate 'process == "ReportCrash" OR process == "crashreporterd"'` → 只有表头,无记录。
- `which minidump_stackwalk dump_syms` → 都没有。

## 5. 跑后安全对拍(停手条件 1;13:00:36 现读)

- 在用输入目录重 `stat` → 504 行,与 `engine-input-before.txt` `diff` 为空(退出码 0),sha256 仍是 `e0c6aac68c23516f0c659b744e045c8c78c593f94f4cf5e16d693bbf4c5972d3`(后读数落 `engine-input-after-run0.txt`)。`find "$IN" -newer engine-input-before.txt` → 0 件。**没有发生覆盖。**
- 生产 comfy 家 `find … -maxdepth 2 -newer <基线文件>` → 0 件;`manifest.json` mtime 仍是 2026-11-28 08:52:16(708168 字节),`remote-image-token.txt` mtime 仍是 2026-12-02 10:50:06。
- 生产存盘 `find /Users/zhengbingjin/Project/IP/MA/store -type f -newer <基线文件> | wc -l` → **0**(基线文件 12:48 建;这是补充读数,不是 W4 第 13 步——A1 哈希本轮没取)。
- 17001、17595 无监听;漫影、引擎进程都没有。

## 6. 没做 / 没核的(如实)

- W2 第 4 步(拿 400 应答原文:4a 重放、4b 抓包)**没做**——不在本次派单内。所以「风暴里那条 400 是哪条代码路回的」这一跑仍然没有原文。
- W2 第 5–7 步(触发机制判定、归属、回填 prd)不在本次派单内;第 3.2 节只给了曲线形态。
- W4 第 1 步的 A1 哈希、登记名清单、`store_snapshot_guard.py audit`、`t0`,以及 W4 第 3–14 步都不在本次派单内,没做。除冒烟脚本自己起的那一个后台应用外,我没起任何应用。
- 停手条件 4(生产清单哈希对 A1)无法判——A1 没取;只报了 `-newer` 计数为 0。
- 跑动中途没有采样 17001 有没有监听、有没有 ComfyUI 进程(只有起跑前和退出后两次,都是空)。
- `exitCode=5` 的含义没核;装机包 `app.asar` 里的代码与 HEAD 是否逐字一致没核(HEAD 最新提交 dc22be089 在 11:54:53,包 11:58:25 构建)。上文代码行号:HEAD 版标了 HEAD;`ComfyCanvasStudio.tsx` 两处是工作树行号(该件他会话在途有改动)。
- W3 第 5 步 Windows 只读旁证没做。
- 风暴起点时刻、平稳段「约每秒 2 轮」是推算,访问日志没有时间戳。

## 7. 给后续步骤的提示(只是读数指向,不下判定)

- 曲线形态落在计划 W2 第 5 步三种可能里的「仍风暴 + 恒定」那一支;是哪条代码路回的 400,要等第 4 步拿到原文才能坐实。
- 留克隆模式下崩溃转储会被出口钩子连同 `Chromium/` 一起抹掉;W3 后面几格若要读崩溃物,得在应用退出前、脚本收摊前动手,或者换留法。
- 克隆 `mystudio-project-workflow-run-msLYUG` 保留未删,可供 W4/W3 后续使用;它里面的 `remote-image-token.txt` 与 `Chromium/` 已被脚本抹掉,重开会重建。

## 8. 收尾时发现:装机包在 13:04:38 被换了(发生在本段之后,下一段必须知道)

- 本段对 `app.asar` 的现读一共三次:
  - 跑前 12:50:58:`79e91091ab15aba6541976429be86a1daa29dd5f534163aa0369276dd64fd9fa`
  - 应用退出后 12:55:57:`79e91091…`(与跑前相同 → **本段读数成立**;停手条件 3「段前段后不一样」没有命中)
  - 收尾 13:07:03、13:08:22:`3eb1eab85bbc5fa3fd44cfb874940e3ae83c3b3773cc4bf725b4d3615c2a6ac6`
- 新包现读:`app.asar` mtime 2026-12-02 13:04:38、286472685 字节(旧包 11:58:25、286470318 字节);`.app` 与 `Info.plist` mtime 13:04:38;主可执行文件 mtime 13:06:18;版本号 0.0.3。
- 谁换的(13:08:22 只读 `pgrep` 现读):别的会话在跑 `bash apps/build/packaging/build-mac.sh --arm64`(PID 29207,由一个 Qoder 快照 shell PID 29202 带 `MANYYING_ALLOW_APP_LAUNCH=1` 起,输出落 `/tmp/mystudio-1128-build-mac.log`);它的装机冒烟 `node ./build/packaging/install-and-smoke.mjs`(PID 2711)**此刻正在跑**:漫影主进程 PID 3124,`--remote-debugging-port=9363 --user-data-dir=…/T/mystudio-installed-smoke-tzZEO8`,带 gpu / network / renderer / audio 四个 helper 进程。打包日志:`apps/release/build-logs/electron-vite-build-20261202050416149.log`(13:04)、`electron-builder-20261202050416149.log`(13:06)。**这些都不是我的进程,我没碰、没杀。**
- 对本段的影响:证据拷贝(12:56:30)与全部读数都发生在换包之前;我最后一次读 `/Applications` 下的文件是 12:55:57 的包指纹,当时仍是 `79e91091…`。→ run-0 的读数有效,只对 `79e91091…` 成立。
- 对下一段的影响:
  - W4 第 3 步起、W3 各格、W2 4a 重放,起的将是 `3eb1eab8…`(或更新的包),与格 0 **不是同一个包**;那些读数不能和 run-0 并成「同一个包」的结论。每段开工必须重新过 W2 第 1 步硬前置并现读指纹。
  - Mac 上现在有他会话的装机冒烟实例在跑,按互斥规矩要等它退,不杀。
  - 克隆 `mystudio-project-workflow-run-msLYUG` 是用旧包 `79e91091…` 建的、也只有在它底下跑过;拿新包去开这个克隆,是「新包 + 旧包建的克隆」的混合条件,结论里要标。
- 仓库 HEAD 没变(最新提交仍是 dc22be089,11:54:53);在途清单 48 → 49 行。新包是从工作树(含在途改动)打的还是从 HEAD 打的,没核。
