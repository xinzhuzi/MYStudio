# 1202 八项裁定执行计划(计划员;v1 10:40–10:55,v2 按复核员 13 条修订,v3 按复核员二轮 8 条逐条亲核后重写,12:05 收笔)

依据:两份取证笔记(同目录 `research-a.md`、`research-b.md`)+ 复核员两轮共 21 条意见 + 计划员亲自读码/读数(下文标「亲核」)。
行号口径:当前工作树行号。
纪律:第 5 项只查不改产品代码;不写 `/Users/zhengbingjin/Project/IP/MA/store`;不删任何东西;起应用只用冒烟克隆 + `MYSTUDIO_SMOKE_BACKGROUND=1`。

## 0. 八项裁定 → 本计划怎么落

| 项 | 用户裁定 | 落在哪 |
| --- | --- | --- |
| 1 S03 音色听判 | 现在的正式片更好 → 候选不提升、不删 | W1 记档(候选留在 `/Users/zhengbingjin/Project/IP/MA/three-artifacts/refaudio-1130/candidates/`,亲核两件:`s03-refaudio-cand1.mp4` 31562490 字节、`s19-refaudio-neg1.mp4` 15255698 字节;任务档 `.trellis/tasks/archive/2026-12/11-30-single-shot-ref-audio` 的 prd.md/task.json 不碰) |
| 2 S09、S10 假字 | 不动 | W1 记档 |
| 3 第四期工作台导出验收 | 不在范围 | W1 记档「不碰」 |
| 4 第三期 U-P1–U-P9 | 全按建议 | W1:第三期任务目录新建裁定件 + 新任务 prd 留指针 |
| 5 四件事 | 查(原因+修法建议,不改产品代码) | W1 立项;W2 查①②;W3 查②并顺带补③读数;④证据已够 |
| 6 L6 补验 | 做(官方冒烟克隆里) | W4 |
| 7 断臂散修正视图 | 做到「候选图+机器检查」,写存盘等用户看图 | W5 |
| 8 Windows 装机版审片界面亲验 | 暂不做,记待办 | W1 记档 |

第 4 项落定值(亲核 `.trellis/tasks/12-01-stage-canvas-phase3-migration/prd.md:125-133`):U-P1①(16 列自绘真表)/U-P2②(整章 16 列聚合)/U-P3①(C7 不翻)/U-P4①(实渲染路径量)/U-P5①(白名单+去重豁免)/U-P6 全①/U-P7①(浮层内嵌 DOM 对比件)/U-P8①(暂存+saveId 可等待动作,审计照拦)/U-P9②(补 engines 域门)。该 prd.md:221(他会话在途改动里)已记 1201 22:30 同口径裁定;第三期 T1 已按裁点值落地(提交 `7b426defc`,标题里写着 U-P1①/U-P2②/U-P3①/U-P4①)。新裁定件只是 1202 的正式复述,不改它那两个文件,也不跟施工账争真源。

## 0.1 贯穿各条的事实(全部亲核)

1. **真镜 id 是 `sb-chapter-001-008`,不是 `h3-sb-chapter-001-008`。** 生产分片 `…/store/studio-workflow/chapters/chapter-001/storyboards-002-278b5f72.json` 里 S08 的 `id=sb-chapter-001-008`(outputVersion 23、audioMix mixed、videoReview 空);`h3-sb-chapter-001-008` 只是候选 id 的前缀(`candidateId = h3-${storyboard.id}-${n}`,`apps/frontend/lib/comfyui/h3/h3-shot-landing.ts:99`)。回写消费器按镜 id 解析目标(`comfy-bridge-writeback-consumer.ts:67-80`),subfolder 必须等于 `video/漫影/${episodeId}/${storyboard.id}`(`:142-148`),解析不到就抛「找不到视频回写目标」(`:265`)。
2. **克隆里起不了本机引擎。** 克隆的 comfy 家只拷了路由件、manifest、令牌件(`run-visible-workflow-smoke.mjs:528-556`);引擎目录与 venv 缺省解析成 `comfy_home()/ComfyUI`、`comfy_home()/venv`(`apps/backend/comfyui/manifest.py:135-148`),生产 manifest 的 `engine` 段没有 `engineDir/venvDir` 覆写(亲读键集)→ 克隆里就是 `<克隆>/comfyui/ComfyUI`、`<克隆>/comfyui/venv`,不存在。**「引擎起」这个维度本轮在克隆里测不了。**
3. **克隆会拿生产引擎当自己的引擎,上传带覆盖,落点是在用的输入目录。** 克隆 manifest 记着 `engine.port=17001`;参考图上传是 `/upload/image?overwrite=true` 且表单 `overwrite=true`(`apps/backend/comfyui/uploads.py:51-57`)。引擎启动时追加 `--input-directory <manifest.inputDir>`(`apps/backend/comfyui/engine_manager.py:1082-1085`);生产 manifest 顶层 `inputDir=/Users/zhengbingjin/Project/IP/漫影工作室/comfyui/input`(亲读),引擎日志也印着 `Setting input directory to: …/IP/漫影工作室/comfyui/input`(`comfyui_17001.log:28`、`:285`)。这个在用目录现有 **39 个 `my-shot-*` + 465 个 `my-asset-*`,共 504 件**(最新写入 Dec 1 23:38)。`…/漫影工作室/comfyui/ComfyUI/input/` 下那 41 个 `my-shot-*` 最新写入停在 Sep 17,是早已不用的旧目录,**别盯它**。**若用户的生产引擎恰在 17001 上跑,克隆的上传会直接覆盖在用目录里同名的件。** 修订时 17001 无人监听、引擎与漫影都没在跑(亲核 `lsof`/`pgrep` 全空)→ 每次起应用前把「17001 无监听」当硬前置,并前后比对在用目录里这些件的 mtime。
4. **装机包今天已被换过两次,读数必须带包指纹。** 09:47 的包是 `94f145bf…`;12:03 亲读 `/Applications/漫影工作室.app/Contents/Resources/app.asar`:mtime **11:58:25**、286470318 字节、sha256 `79e91091ab15aba6541976429be86a1daa29dd5f534163aa0369276dd64fd9fa`(打包日志 `apps/release/build-logs/electron-vite-build-20261202035803316.log` 11:58)。此后一切「装机版」结论只对做实验时实际在位的那个包成立;每段开工时现读指纹、写进读数,变了就停。
5. **别的会话也会在这台 Mac 上起装机冒烟实例。** 修订二轮核查时(约 11:50)见到 PID 14698 `…/漫影工作室 --remote-debugging-port=9363 --user-data-dir=…/T/mystudio-installed-smoke-Rihmhn`,12:03 再查已退;`$TMPDIR` 下还有一批别人的 `mystudio-ac13-*`、`mystudio-account-vault-*` 目录。**不杀别人的实例、不动别人的目录**;冒烟守卫见实例即中止,等它退。

## 0.2 手工起克隆应用后的真实落点与可用手段(亲核)

- 落首页:导航缺省 `activeTab: "dashboard"`(`apps/frontend/stores/navigation/media-panel-store.ts:268`),工作流面板只在 `activeTab === "studio"` 时挂载(`apps/frontend/components/Layout.tsx:227`)。
- 后台模式主进程不自动拉 sidecar:`if (!isBackgroundSmoke) {…prepareLifecycle…}`(`apps/frontend/electron/main/main.ts:731-736`;`isBackgroundSmoke = process.env.MYSTUDIO_SMOKE_BACKGROUND === '1'`,`main-env.ts:11`)。非测试代码里只有 `useComfyEngineSettings.ts:174/201/225` 会调 `imageGenRuntime.prepare()`,画布组件或设置页挂载才触发。
- 保留克隆出口时 `Chromium/` 被抹(`run-visible-workflow-smoke.mjs:1050-1054`)→ 必是冷首页。
- 所以**必须先预热再进项目**:页面里 `await window.imageGenRuntime.setup()` 并轮询 `status()` 到 running(冒烟脚本自己也是这么做的,`:2971-2980`),然后真鼠标点项目名 → 等「MY 工作流」出现 → 点它(`:2982-2986`)。
- **点「MY 工作流」后落在哪里**:落在存盘里记的阶段——页签初值取自 `workflowConfig.workflowStage`(`components/panels/studio/workflow-stage/useWorkflowStageState.ts:17-19`);生产存盘 `store/studio-workflow/core-d58a511e.json` 记的是 `"storyboard"`(亲读)→ **默认正落在分镜阶段页,属正常**;留克隆那一跑之后存盘阶段还可能被冒烟改过,落点不可预设。
- **工作流页里没有页签触发器**:`components/panels/studio` 下 `TabsList|TabsTrigger` 零命中(亲 grep);唯一切换入口是悬浮球「切换阶段」里的 `[data-orb-stage-item="workbench"]`,文案是「视频工作台」(`apps/frontend/lib/studio/workflow-readiness.ts:129-132`;`components/orbs/OrbStagesSection.tsx:40`、`:100`)。「后期制作」这个文案只在 `components/panels/studio/workflow-stage/workflow-tabs.ts:18`(总览页的阶段说明卡用),工作流页里按它找不到可点的东西。
- **切换会写回存盘**:`handleStageChange` 先查视觉风格与导演手册是否已选(没选就 toast 拒绝),然后 `setActiveWorkflowTab` + `setWorkflowConfig({ workflowStage })`(`useWorkflowStageState.ts:21-35`)——写的是克隆自己的存盘。
- **怎么确认真到了视频工作台页**:悬浮球上的 `[data-workflow-active-stage]` 只在 studio 内挂(`components/orbs/AppOrb.tsx:173`),值变成 `workbench` 才算;`[data-workflow-orb]` 本身在首页也有(`Layout.tsx:160/195/242/343` 四处都渲染 `<AppOrb />`),**不能当确认**。辅助判据:`.studio-sidebar`(`components/TabBar.tsx:26`)只在非沉浸页有——studio 里处于 storyboard/imageWorkflow 阶段时走沉浸布局,侧栏、面包屑都不渲染,悬浮球是唯一导航(`Layout.tsx:168-196`,注释原文「沉浸视图零应用 chrome——侧栏/面包屑都不渲染,悬浮球=唯一导航枢纽」)。
- **`vg_cdp.mjs` 的真实能力**(`…/12-01-video-review-gate/research/live-fire-1201/vg_cdp.mjs`):头注(:3-12)列了 `eval / clicksel / click / type / key / wait / text / rect / shot`;代码里**还有** `clickeval`(`:106-119`,头注没列)——表达式须返回 DOM 元素,它会先 `scrollIntoView` 再真鼠标点。但 `clickeval` 内部走 `Runtime.evaluate`;`clicksel/wait/text/rect` 取坐标都经 `rect()` → `this.eval(...)`,也是求值。**只有 `click <x> <y>` 和 `key` 不求值。** 所以在要求「零求值」的格里用 `eval` 定位 + `click <x> <y>`,而且定位表达式里要先 `el.scrollIntoView({block:'center'})` 再取 `getBoundingClientRect()`(没有 `clickeval` 替你滚)。

---

## W1 立项与裁定落档

**要做成的**:新建一个 Trellis 任务承载第 5 项四件事,PRD 写清每个问题的现状证据/验收标准;另在第三期任务目录新建一个裁定记录件。

**现在能不能做**:能。只新建文件,不起应用、不用 GPU。

**步骤**

1. 开工前对拍:`git -C /Users/zhengbingjin/Project/Github/MYStudio status --porcelain > /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w1-status-before.txt`。行数以当时为准(亲核:10:41 是 65 行,10:54 是 36 行,12:03 是 34 行——别的会话在提交,工作树在动)。
2. 建任务(官方建法,`--no-start` 不抢占会话活动任务):
   `python3 /Users/zhengbingjin/Project/Github/MYStudio/.trellis/scripts/task.py create "装机包门二 400 风暴/远程操作崩溃/画布无返回入口/驳回行无镜号 四问题排查立项" --slug installed-smoke-four-issues --description "查清装机包第二道检查 400 风暴、远程操作时渲染进程崩溃、画布阶段页引擎未启动无返回入口、待审区已驳回行不显示镜号四件事的原因并给出修法建议;本轮只查不改产品代码" --priority P2 --no-start`
   预期:stderr 出 `Skipped session activation (--no-start)…`(亲核 `.trellis/scripts/common/task_store.py:636-643`),新目录 `/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-02-installed-smoke-four-issues/`。停手:目录已存在(不用 `--force`)或命令非 0。
3. `ls` 新目录核对生成件。预期 `task.json/prd.md/implement.jsonl/check.jsonl`(依据 `.trellis/workflow.md:37`、`:51`;`cmd_create` 全文没读,缺哪件如实记)。
4. 填 `prd.md`(整份换掉 create 的 TBD 模板;`workflow.md:243`:只写需求与验收)。必含四节:
   - 「四问题台账」:现状证据引 `server.py:1079-1092`/`:305-306`/`:546-552`、`uploads.py:51-66`、`comfy-sidecar-bridge.ts:873-879`/`:988-1004`、`storyboard-overview-sync.ts:148-176`、`ComfyCanvasStudio.tsx:365/369/420-425/441/575-589`、`:621-626/:724-744`、`studio/index.tsx:462-477`、`video-pending-review-section.tsx:117-126`;每个问题验收三条=原因查清 + 修法建议 + 是否归属他会话;待补读数由 W2/W3 回填,**每条读数都带当时的包指纹**。
   - 「裁定与待办」:第 1/2/3/4/8 项原话与含义(照 §0);第 8 项单列待办;顺带记档「断臂散修提示词三处不一致(素材库 prompt 列 11-21 / 骨架留档 10-26 / 素体句为空)属 t2i 身份源问题,另案」。
   - 「范围红线」:只查不改产品代码;不改第三期与 S03 任务档。
   - 「取证件」:两份研究笔记复制进 `research/`。
5. 复制取证笔记:`mkdir` `/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-02-installed-smoke-four-issues/research` 后把 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/research-a.md`、`research-b.md` 复制进去(`.tmp` 被 `.gitignore:33` 忽略)。
6. 新建 `/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-01-stage-canvas-phase3-migration/decisions-1202.md`:用户 1202 原话「4 全按建议」+ 九裁点落定值 + 与 `prd.md:221` 一致、T1 已按值落地(`7b426defc`)的说明 + 「prd.md/task.json 有他会话在途改动,本件只增不改」。
7. `python3 /Users/zhengbingjin/Project/Github/MYStudio/.trellis/scripts/task.py validate 12-02-installed-smoke-four-issues`,预期退出码 0(计划员没跑)。不跑 `task.py start`。
8. 收尾对拍:`git -C /Users/zhengbingjin/Project/Github/MYStudio status --porcelain | diff /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w1-status-before.txt -`,预期只多 `?? ` 新任务目录与 `?? …/decisions-1202.md`;多出别的行=碰了别人的件,停。

**要改/新建的文件**
- `/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-02-installed-smoke-four-issues/task.json`(create 生成)
- `/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-02-installed-smoke-four-issues/prd.md`(create 生成后填写)
- `/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-02-installed-smoke-four-issues/implement.jsonl`、`check.jsonl`(create 生成的空清单,不动)
- `/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-02-installed-smoke-four-issues/research/research-a.md`、`research-b.md`
- `/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-01-stage-canvas-phase3-migration/decisions-1202.md`
- `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w1-status-before.txt`

**花费**:GPU 0;本机 Mac;墙钟约 15 分钟。

**风险与回退**:误改别人的任务档、或 create 写了目录外的东西——第 1、8 步前后对拍能立刻看出来;新建件全是未跟踪文件。

**不能碰的他会话文件**:`/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-01-stage-canvas-phase3-migration/prd.md`、`…/task.json`。

**必须等用户的点**:无(本次指令即立项授权)。注:已有 `12-01-project-debug-triage`(planning,codex 会话)目标是「核验构建/类型/lint/测试」,不是这四件事,不合并。

---

## W2 装机包第二道检查没过(400 风暴)——只查不改

**要做成的**:拿到一条 400 的请求体与应答原文、判出触发机制、定归属,写进 W1 任务的 prd。

**现在能不能做**:能。第 1 步现在就能做;第 2 步起共用 W4 留克隆那一跑,要等用户点头。

**步骤**

1. (只读,现在可做)环境与硬前置:
   - 包指纹:`shasum -a 256 /Applications/漫影工作室.app/Contents/Resources/app.asar`,**现读并记下**;计划员最后一次亲读(12:03)是 `79e91091ab15aba6541976429be86a1daa29dd5f534163aa0369276dd64fd9fa`(11:58:25 的包)。读数里都带它。
   - `lsof -nP -iTCP:17001 -sTCP:LISTEN` **必须为空**(§0.1 第 3 条);`pgrep -fl "漫影工作室.app"`、`pgrep -fl "ComfyUI|comfyui"` 为空(别的会话的冒烟实例在跑就等它退,不杀)。
   - 在用输入目录的 mtime 基线(目录从 manifest 读,别写死):
     `IN=$(python3 -I -c "import json;print(json.load(open('/Users/zhengbingjin/Library/Application Support/漫影工作室/comfyui/manifest.json'))['inputDir'])"); stat -f '%m %N' "$IN"/my-shot-* "$IN"/my-asset-* | sort > /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/engine-input-before.txt`
     预期 504 行(39 + 465;修订时亲数)。盯的是 `…/IP/漫影工作室/comfyui/input/`,**不是**旧的 `…/comfyui/ComfyUI/input/`。
   - `ls "/Users/zhengbingjin/Library/Application Support/漫影工作室/comfyui/remote-engine.json"`,预期不存在(不存在=仍走本地引擎发现,与 1201 同条件)。
2. 不单独复跑冒烟。**只跑 W4 第 2 步那一跑(带 `MYSTUDIO_SMOKE_KEEP_CLONE=1`)当「格 0」**,日志就在 `<克隆>/logs/` 里;跑完、确认冒烟应用已退(`pgrep -fl "user-data-dir=<克隆>"` 为空)后**立刻**拷一份证据再往下做:
   `mkdir -p /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/run-0 && cp -R <克隆>/logs/sidecars <克隆>/logs/diagnostics /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/run-0/ && cp /Users/zhengbingjin/Project/Github/MYStudio/apps/output/automation/background-workflow-project-report.json /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/run-0/`
   并把克隆绝对路径与包指纹写进 `run-0/clone-path.txt`。理由(亲核):不带 KEEP 的跑会用 `replaceDirWithCopy` 整目录替换 `<报告>.logs`、报告 JSON 每跑覆盖(`run-visible-workflow-smoke.mjs:1100-1113`),多跑一次就会把前一次的证据冲掉,还把风暴在用户机器上多烧一遍。
3. 读数(全部只读,对象是 `run-0/` 里的拷贝):
   - 条数:`grep -a -c -F 'POST /comfy/bridge/reference HTTP/1.1" 400' /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/run-0/sidecars/image-gen-*.log`(200 同法)。预期要么仍上千条 400,要么回到 81–84 条全 200(取证 A A4 的健康态);两种都是结论。
   - 速率曲线:`grep -a -n -E 'GET /comfy/engine/status|/health|POST /comfy/bridge/reference' <同上日志>`,数相邻两次状态轮询之间的 400 条数,看恒定、线性增长还是前密后疏。
   - 风暴起点:首条 400 往前数 10 行。
   - 引擎状态:`grep -a -n -E 'engine routing|engine/probe|engine/start|engine/stop' <同上日志>`。**预期引擎起不来**(§0.1 第 2 条),如实记「克隆无引擎、启动尝试失败」而不是「引擎被拉起」。
   - 崩没崩:`grep -n 'Renderer process gone' /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/run-0/diagnostics/diagnostics-2026-12-02.jsonl`(同时是 W3 格 0 的读数)。
   - 报告 `focusSamples` 的时间戳:崩点在哪个阶段。
4. 拿 400 应答原文,两法:
   - 4a 确定性重放(不改产品代码;排在 W4 会话最后、读数全取完之后;仍要求 17001 无监听)。命令照抄,引号别加反斜杠(加了的后果亲核:请求体成了坏 JSON,服务端回的是 `400 invalid_payload`,`server.py:546-552`,那就坐实不了要查的那条代码路):

     ```
     curl -s -o /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w2-replay-1.json -w '%{http_code}\n' \
       -X POST -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
       http://127.0.0.1:17595/comfy/bridge/reference \
       -d '{"name":"w2-replay-probe.png","imageB64":"<一张 64×64 纯色 PNG 的 base64>"}'
     ```

     预期 400,体为 `{"error":{"message":"参考图上传失败(引擎不可达或拒收):…","code":"comfy-op-error"},"status":400}`(`uploads.py:62-66` → `server.py:1682-1683`;服务端对 name 只拦路径段,`server.py:1086-1088` 亲核)。对照那条不带 name,预期 `bridge-reference-invalid`(`server.py:1083-1085`):

     ```
     curl -s -X POST -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
       http://127.0.0.1:17595/comfy/bridge/reference \
       -d '{"imageB64":"<同一张小图的 base64>"}'
     ```

     **name 用明显假名**:万一 17001 有人听,覆盖的也只是这个假名件,不碰应用自己的 `my-shot-*.jpg`、`my-asset-*.jpg`。局限要写清:这是重放,不是风暴里那条。
   - 4b 抓风暴里那条原文(可选,要再跑一次冒烟,须用户点头):新写 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/cdp_net_capture.mjs`(CDP `Network.enable`;url 含 `/comfy/bridge/reference` 的请求记 `requestWillBeSent` 的 postData 前 300 字符与总长度、`responseReceived` 状态码,400 的在 `loadingFinished` 后 `Network.getResponseBody` 存全文)。调试口从报告里现读(冒烟 `:3120` `[--remote-debugging-port=${debugPort}]`)。挂 CDP 是崩溃嫌疑变量,这一跑只算 W2 取证;且它会替换 `<报告>.logs`、覆盖报告 JSON——先确认 `run-0/` 的拷贝在。连败两次就停。
   - 服务端没有第三条路:`_send_error_json` 只回包不落日志(`server.py:305-306` 亲核)。加日志=改产品代码+重新打包,按第 5 项裁定本轮不做。
5. 触发机制判定:曲线对代码事实(`storyboard-overview-sync.ts:148-176`:指纹变了就上传,失败不缓存、写指纹在最后;`ComfyCanvasStudio.tsx:365` 只有 `hasBridge` 闸门、`:369` 有 tick 级在途锁、`:420-425` 保鲜返回 true 就重开画布)。三种可能:仍风暴+恒定→顺序循环;仍风暴+增长→轮次重叠;不风暴了→「当前包已不复现」,21:00 包结论只按文件时间间接推。
   **一条要写进台账的推断(标明是推断)**:克隆里引擎起不来、17001 无人听 → 上传在 `uploads.py:62-66` 立即失败 → 这很可能就是风暴里那条 400;1129 三跑健康是因为走远端引擎(取证 A A4/A5)。4a 重放能把这条代码路坐实,4b 才能证明风暴里确实是它。
6. 归属:机制在已提交代码(取证 A B2)→ 主线。修法落点在途状态(v2 修订时亲核 `git status`):`storyboard-overview-sync.ts`、`storyboard-overview-comfy.ts`、`storyboard-pipeline-comfy.ts`、`stage-payload-map.ts`、`workflow-node-model-node-builders.ts` 已随 `edef4f1a2` 提交,`server.py` 已随 `1c3cbb2b3` 提交且干净;当时仍只有 `ComfyCanvasStudio.tsx` 在途;`comfy-sidecar-bridge.ts` 干净。执行时以当时 `git status` 为准。
7. 把①的台账写回 W1 任务 prd。

**要改/新建的文件**:不改产品代码。新建 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/` 下的 `engine-input-before.txt`、`run-0/`(证据拷贝)、`w2-replay-1.json`、(可选)`cdp_net_capture.mjs`;回填 W1 的 `prd.md`。

**花费**:GPU 0(克隆无引擎,起不了);本机 Mac;墙钟约 15 分钟(读数 10 + 重放 5),4b 另加约 10 分钟。

**风险与回退**:克隆上传覆盖生产引擎在用输入目录里同名件——靠「17001 无监听」硬前置 + 假名 + 前后 mtime 比对兜住;mtime 变了=覆盖发生了,立刻停并把变了的那几个文件名报给用户(不自行还原)。后台应用吃 CPU——脚本到点自己终止;手工停只杀带 `--user-data-dir=<克隆>` 的 PID。

**不能碰的他会话文件**(只读不改;执行时现核在途状态):`/Users/zhengbingjin/Project/Github/MYStudio/apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx`、`/Users/zhengbingjin/Project/Github/MYStudio/apps/frontend/components/panels/studio/index.tsx`、`…/studio/NativeRemotionStudioHost.tsx`、`…/studio/useChapterAutoVideoActions.ts`、`/Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/12-01-stage-canvas-phase3-migration/prd.md`、`…/task.json`。

**必须等用户的点**:起应用前(与 W4 共用同一次点头);4b 那一跑要不要做。

---

## W3 远程操作时应用崩溃

**要做成的**:读到崩溃报告,并用冒烟克隆+后台模式缩小触发条件。**「引擎起」维度本轮测不了**(§0.1 第 2 条),如实记;能拆的是「挂载工作流页」与「持续 CDP 求值」两个变量。

**现在能不能做**:能,但要起应用,等用户点头;必须排在 W4 之后(共用保留克隆,W4 读数先取)。

**步骤**

1. (只读,现在可做)盘点:`ls -lat ~/Library/Logs/DiagnosticReports/ | head -20`;`which minidump_stackwalk dump_syms`(亲核都没有);`ls -d "$HOME/Library/Application Support/漫影工作室/Crashpad" "$HOME/Library/Application Support/漫影工作室/Crash Reports"`(亲核都不存在)。崩溃物只可能在克隆里。
2. 每格的起法都一样:`MYSTUDIO_SMOKE_BACKGROUND=1 "/Applications/漫影工作室.app/Contents/MacOS/漫影工作室" --remote-debugging-port=9333 --user-data-dir=<克隆>`(记忆档 1201 配方第 3 条,计划员没起应用验证)。预期 `curl -s http://127.0.0.1:9333/json/list` 有一个 page target、窗口不显示、**落在首页**(§0.2)。每次起之前过 W2 第 1 步的硬前置。
3. 格子(每格自成一段,约 8–10 分钟;格间 `kill` 上一格克隆主进程再起,不叠层)。每格都要记:落在哪一页、怎么进去的、`Runtime.evaluate` 次数、判据。
   - **挂载证据两条,都不求值**(否则「上传 0 条」分不清是没点进去还是进去了但不上传):
     ① 该格新起的 sidecar 日志(`image-gen-<启动时间>.log`,每次起应用一个新文件)里 `GET /comfy/bridge/writebacks` 的条数——画布组件的 tick 每 5 秒拉一次(`comfy-sidecar-bridge.ts:873-879`),服务端每条请求都写访问日志(`server.py:258-259`),5 分钟里 **≥50 条才算面板真挂上了**;
     ② 用 DOM 域 `DOM.querySelector` 读 `[data-workflow-active-stage]` 的值,当落点记录。
   - **格 0 = W4 第 2 步那一跑(复现)**:读数来自 `run-0/` 拷贝,崩没崩看 diagnostics。
   - **格 A(进项目、挂载后零求值)**:起应用 → 首页用 `vg_cdp.mjs eval` 预热 `await window.imageGenRuntime.setup()` 并轮询 `status()` 到 running(或 `lsof -nP -iTCP:17595 -sTCP:LISTEN` 有监听)→ 仍用 `eval` 定位(表达式里先 `scrollIntoView`)、`click <x> <y>` 真鼠标点项目名 → 点「MY 工作流」→ 面板一挂上(落在分镜阶段页属正常,§0.2)**从此不再发任何求值** → 等 5 分钟。判据:两条挂载证据 + 这一格 sidecar 日志里 `POST /comfy/bridge/reference` 的 200/400 条数 + diagnostics 里有没有 `Renderer process gone`。结论里把「上传 0 条」拆成两种写:**没挂上**(writebacks 不足 50 条)还是**挂上但不上传**。
   - **格 B(同 A,挂载后持续求值)**:同样进页,然后每秒发 1 次 `Runtime.evaluate` 的 `1+1`,共 120 次,再等到满 5 分钟。判据同 A。
   - **格 C(停首页发求值,对照)**:预热后不进项目,同样发 120 次。判据:崩不崩。
   - **格 D(仅当格 A 是「挂上但不上传」才做)**:进页后用求值定位+真鼠标依次切阶段(风格与导演 → 小说导入 → 分镜视频生成),记下求值次数,再停手等 5 分钟。用途:分辨「风暴要不要阶段切换才发生」。
   - 预期内的副作用:画布组件有个自动拉引擎的 effect(`ComfyCanvasStudio.tsx:621-626`):克隆里的状态若被判定为「已安装且就绪」,它会去调 `ensureServiceRunning()`,在克隆里必失败 → diagnostics **可能**多一条启动失败记录,预期内;没有也如实记。
4. 每格后读崩溃物(只读):`grep -n 'Renderer process gone' <克隆>/logs/diagnostics/diagnostics-2026-12-02.jsonl`(reason/exitCode/时间);`find <克隆> -maxdepth 4 \( -name '*.dmp' -o -iname 'Crashpad' -o -iname 'Crash Reports' \)`;`ls -lt <克隆>/logs/` 取崩点前 30 行;`ls -lat ~/Library/Logs/DiagnosticReports/ | head`;有崩点时间后 `/usr/bin/log show --start "<崩点-5秒>" --end "<崩点+15秒>" --predicate 'process == "ReportCrash" OR process == "crashreporterd"'`(窄谓词)。有 `.dmp` 先只用 `strings -a` 粗读;正经解析要装工具,等用户点头。
5. Windows 只读旁证:`ssh -o BatchMode=yes -o ConnectTimeout=8 zbj@192.168.0.101 "powershell -NoProfile -Command \"Get-Content 'E:\IP\漫影工作室\logs\diagnostics\diagnostics-2026-12-01.jsonl' | Select-String -Context 6,2 'Renderer process gone'\""`,预期看到本地 22:15:56(exitCode -2147483645)那行之前在做什么。
6. 顺带补③(画布阶段页无返回入口)的读数,放在格 D 的最后做:
   - **③的原因口径(亲核)**:分镜阶段页走沉浸布局——studio 里处于 storyboard/imageWorkflow 阶段时侧栏、面包屑都不渲染,悬浮球是唯一导航(`Layout.tsx:168-196`),这是布局层的既定设计,**与窗口显不显示无关**;引擎起不来时画布组件走占位分支(`ComfyCanvasStudio.tsx:724-744`),这个分支里没有返回钮。一句话:**沉浸布局下引擎未启动的占位分支没有返回钮,唯一出口是悬浮球。**
   - **要核的是**:悬浮球在后台窗口里点不点得开、切不切得走。真点一次:点 `[data-workflow-orb]` → `[data-orb-section="stages"]` 若 `data-state==="closed"` 先点它里的 `button` → 点 `[data-orb-stage-item="workbench"]`(「视频工作台」),然后用 DOM 域读 `[data-workflow-active-stage]` 看阶段变没变成 `workbench`;`.studio-sidebar`(`components/TabBar.tsx:26`)可用来判「带侧栏页/沉浸页」(视频工作台页有、分镜阶段页没有)。切得走→「没有返回入口」实为「只能靠悬浮球」,修法建议仍是占位分支加返回钮;切不走→记「后台窗口里悬浮球点不开」,要请用户在可见窗口亲看(会弹窗,必须点头)。
   - 进了分镜阶段页想退出来也靠这条路;切不动就 kill 重起(记忆档 1201 第 4 条:进了这种页只能重启应用)。
   - **如实标注**:格 A/B 的进页用了带求值的定位(§0.2:`vg_cdp.mjs` 的 `clickeval`、`clicksel/wait/text/rect` 都走 `Runtime.evaluate`);要做到进页也零求值,得新写 DOM 域脚本 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w3-cells.mjs`(`DOM.getDocument` → `DOM.querySelector` → `DOM.getBoxModel` → `Input.dispatchMouseEvent`),把上面每个选择器写进去;项目卡与「MY 工作流」的选择器执行时从 DOM 现取。这个脚本没写过没验过;写不成或点不动就用带求值的方式进页,并在格账里标「进页用了求值,进页后才停用」。连败两次就停,不临场发明第三种点法。跑前 `grep -c 'Runtime.evaluate' w3-cells.mjs` 应为 0。
7. 结果回填 W1 任务 prd 的②③:一张「格 × 崩/不崩 × 上传条数 × 求值次数 × 挂载证据」表 + 崩溃物读数 + 「引擎起维度未测及原因」+ 修法建议。④不用再查:落点 `video-pending-review-section.tsx:117-126`(文件干净),建议=map 回调取镜、`:122` 前加与 `:104` 同款 S 号 span,`:130-144` 可一并补。

**要改/新建的文件**:不改产品代码。新建 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w3-cells.mjs`(可选)、`w3-cells.md`;回填 W1 的 `prd.md`。

**花费**:GPU 0(克隆无引擎);本机 Mac;每格约 8–10 分钟,格 A/B/C 共约 30 分钟,加读崩溃物 10 分钟。

**风险与回退**:崩了就 kill 重起下一格,不在崩了的实例上叠层猜;17595 固定口,克隆应用开着时用户若开生产版漫影会互抢,出事只杀克隆 PID;自动拉引擎在克隆里必失败,预期内。`w3-cells.mjs` 若误用 `Runtime.evaluate`,格 A 的变量就被污染——跑前 grep 自查。

**不能碰的他会话文件**(只读):同 W2 的清单。

**必须等用户的点**:起应用前;要装 minidump 解析工具前;要开可见窗口确认悬浮球前;「引擎起」维度要不要开——开了就得让克隆用生产引擎家(如 `MYSTUDIO_COMFYUI_HOME` 指过去),那会碰生产引擎家与其下 daojie-data,属红线决定。

---

## W4 人审记录补验(第 6 项,L6)

**要做成的**:在官方冒烟克隆里、界面上先「通过提升」一支视频,再做一次普通编辑,证明分片里 `videoReview` 四字段一个没变,且**编辑真的发生了**;生产库零写有前后读数为证。

**现在能不能做**:能,但开工前有两件必须先跟用户说清并取得同意(见「必须等用户的点」)。

**开工前要如实告诉用户的事(亲核)**:克隆里引擎起不来、画布内的编辑走不到;工作台页也没有纯文本行内编辑会调通用写手——`components/panels/studio` 非测试 tsx 里 `updateStoryboard(` 只有两处:`index.tsx:385`(桥动作)和 `WorkbenchTab.tsx:809`(音效导入,要原生文件选择框)。所以**克隆里做不了真界面编辑,只能用 curl 投桥动作 `set-audio-mix`**——它走的是「引擎侧栏→宿主→同一个 `updateStoryboard`」这条通道,和界面点击最终落到同一个写手,但它本身不是界面点击。结论里要标「替代验证」。

**步骤**

1. (只读,现在可做)硬前置与前三读数:
   - W2 第 1 步全部(包指纹现读、17001 无监听、引擎与漫影未在跑、在用输入目录 mtime 基线 504 行)。
   - `shasum -a 256 /Users/zhengbingjin/Project/IP/MA/store/studio-workflow/manifest.json` 记 A1;`python3 -I` 读该 manifest 把全部登记名排序写到 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/manifest-names-before.txt` 记条数 N1;`python3 -I -B /Users/zhengbingjin/Project/Github/MYStudio/apps/build/scripts/store_snapshot_guard.py audit` 预期退出码 0(计划员只跑过 `list`:11:3x 时只有 `20261202-105521-1202-wininstall-preinstall`,校验过,登记 12404 盘上 12404 缺失 0;audit 没跑);`touch /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/t0`。audit 非 0 → 停。
2. 【等用户点头】留克隆那一跑(=W2 格 0):`cd /Users/zhengbingjin/Project/Github/MYStudio/apps && MYSTUDIO_SMOKE_KEEP_CLONE=1 MYSTUDIO_SMOKE_APP_BIN=/Applications/漫影工作室.app/Contents/MacOS/漫影工作室 npm run smoke:workflow:background:project`(脚本名亲核 `apps/package.json:203`)。**放后台跑、输出落日志文件**,开工前先报「约 5–6 分钟」。预期:退出码红绿无所谓(约 245 秒超时),克隆留在 `$TMPDIR/mystudio-project-workflow-run-XXXXXX` 并带 `.mystudio-smoke-keep-clone` 标记;日志在 `<克隆>/logs/`。停手:日志出现「检测到漫影工作室实例正在运行,已中止」(脚本守卫 `:272-277`),不跳 prekill、不杀别人的实例,等它退。跑完先做 W2 第 2 步的证据拷贝。
3. 后台起装机版(不带 `MYSTUDIO_SMOKE=1`):同 W3 第 2 步。预期 `curl -s http://127.0.0.1:9333/json/list` 有一个 page target,落在首页。
4. **预热 sidecar**:`CDP_PORT=9333 node /Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/archive/2026-12/12-01-video-review-gate/research/live-fire-1201/vg_cdp.mjs eval "(async()=>{await window.imageGenRuntime.setup();for(let i=0;i<90;i++){const s=await window.imageGenRuntime.status();if(s&&s.running)return 'running';await new Promise(r=>setTimeout(r,1000));}return 'timeout';})()"`,预期 `running`;或 `lsof -nP -iTCP:17595 -sTCP:LISTEN` 有监听。首页没有画布 webview,这一步的求值不在崩溃嫌疑条件里。
5. **进项目并切到视频工作台页**(这一步用求值定位没关系——引擎起不来,没有画布 webview):
   - `vg_cdp.mjs clickeval '<按项目名文本返回项目卡里可点元素的表达式>'` 点项目名 → 等「MY 工作流」出现 → `clickeval` 点它。**落点如实记**:默认落在存盘里记的阶段,生产存盘记的是 `storyboard`,落在分镜阶段页属正常。
   - 靠悬浮球切走:`clickeval` 点 `[data-workflow-orb]` → `[data-orb-section="stages"]` 若 `data-state==="closed"` 先点它里的 `button` → `clickeval` 点 `[data-orb-stage-item="workbench"]`(「视频工作台」)。
   - **确认**:`vg_cdp.mjs eval "document.querySelector('[data-workflow-active-stage]')?.getAttribute('data-workflow-active-stage')"` 返回 `workbench`(该属性只在 studio 内挂,`AppOrb.tsx:173`),且 `document.querySelector('.studio-sidebar')` 非空(`TabBar.tsx:26`;沉浸页不渲染侧栏)。`[data-workflow-orb]` 有值不算确认——首页也有它。
   - 切不动(悬浮球点不开、阶段不变)就 kill 重起,一次为限;连败两次停。
6. 取令牌与身份:`vg_cdp.mjs eval "await window.imageGenRuntime.localImageToken()"`(令牌别落共享日志);`curl -s -H "Authorization: Bearer <token>" http://127.0.0.1:17595/comfy/bridge/storyboards` 现读 `originProjectId` 与章 id(1201 读数 `49dce4c1-64b1-42de-85c2-9f266698aec4` / `chapter-001`,执行时现读)。隔离核对:`ls <克隆>/project-locations.json` 应不存在。
7. L1 基线:`python3 -I` 读 `<克隆>/projects/_p/<pid>/store/studio-workflow/manifest.json` 登记的分镜分片,**按镜对象的 `id == "sb-chapter-001-008"` 找**(不按字符串搜文件),记 `outputVersion/h3DurationUs/h3AudioPolicy/audioMix/mediaRef/videoReview`。生产现状(v2 修订时亲读):分片 `storyboards-002-278b5f72.json`、outputVersion 23、audioMix mixed、videoReview 空——克隆可能不同,以克隆实读为准。预期 S08 无 `videoReview`、无 S08 候选;不满足就停。
8. 落两支候选:`python3 -I -B /Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/archive/2026-12/12-01-video-review-gate/research/live-fire-1201/vg_writeback.py <token> /Users/zhengbingjin/Project/IP/MA/three-artifacts/rootfix-1201/video-gate/candidates/b-s08-normal-seed42.mp4 sb-chapter-001-008 chapter-001 <pid> sb-chapter-001-008`,废支 `b-s08-broken-seed42.mp4` 同法。**第 3、6 参都是真镜 id**(脚本用法亲核 `vg_writeback.py:5`,subfolder 会拼成 `video/漫影/chapter-001/sb-chapter-001-008`,正好过 `assertVideoSubfolder`)。预期各回 `200 {"accepted": true, "id": n}`;8 秒内出现两条 `pending-review` 候选、机检 passed 175/175;候选 id 形如 `h3-sb-chapter-001-008-1/-2`;S08 在役五字段不变。
9. 通过提升(真鼠标):`clickeval` 按文本定位「审片」按钮 → 弹窗里逐项勾 5 项 → 点提升(`clickeval` 会先滚到可见)。预期:S08 `mediaRef.path` 切到候选文件(路径形如 `…/shots/chapter-001/sb-chapter-001-008/h3/…`)、`outputVersion` 加一、`videoReview={status:"approved", contentSha256:…, candidateId:"h3-sb-chapter-001-008-<n>", videoPath:<新路径>, reviewedAt:<毫秒>}`(以实读为准)。
10. 挂控制台钩子(投动作前、在视频工作台页):新写 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/console_hook.mjs`,把 `console.error`、`window.onerror`、`unhandledrejection` 收进 `window.__consoleErrs`(没验证过,挂不上就如实记)。
11. 普通编辑(替代验证,见开工前说明):

    ```
    curl -s -X POST -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
      http://127.0.0.1:17595/comfy/bridge/actions \
      -d '{"kind":"set-audio-mix","note":"sb-chapter-001-008|tts-stack","originProjectId":"<pid>","originEpisodeId":"chapter-001"}'
    ```

    预期 `{"id":N,"kind":"set-audio-mix","duplicate":false}`。**硬判据(5–10 秒内)**:按 id 重找 S08,`audioMix` 真的由 `mixed` 变成 `tts-stack`,**且分片文件换名**(内容哈希命名,manifest 登记名变了)。两者缺一=编辑没发生(id 写错时 `updateStoryboard` 是静默空写),**不许记通过**,停下来查。同时 `<克隆>/logs/diagnostics/diagnostics-2026-12-02.jsonl` 应有一行 `comfyAction.dispatch` 且 kind=set-audio-mix、没有 `comfyAction.deferred`;`curl -s -H "Authorization: Bearer <token>" "http://127.0.0.1:17595/comfy/bridge/actions?cursor=0"` 的 items 为空。再投 `note":"sb-chapter-001-008|mixed"` 改回(同样验「真变了」)。
12. 比对:第 11 步前后各读一次分片,`videoReview` 的 `status/contentSha256/videoPath/reviewedAt` 四值逐字相同(`reviewedAt` 毫秒数不变是关键)。控制台:`window.__consoleErrs.length` 为 0 且不含「机检未完成」。接 W2 的 4a:读数全取完后做两条 400 重放。
13. 生产零写的后读数:清单哈希 = A1;登记名集合对拍 N1、diff 为空;`store_snapshot_guard.py audit` 退出码 0;`find /Users/zhengbingjin/Project/IP/MA/store/studio-workflow -type f -newer /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/t0 | wc -l` 输出 0;在用输入目录的 `my-shot-*`、`my-asset-*` mtime 再 `stat` 一遍与 `engine-input-before.txt` 对拍,预期无差。哈希变了先分清因果(用户自己开过应用 vs 克隆写了),查不清就停。
14. 收尾:`pgrep -fl "user-data-dir=<克隆>"` 确认 PID 后 `kill` → `lsof -nP -iTCP:17595 -sTCP:LISTEN` 为空 → 再跑一次 audit。克隆先不删(W3 还要用)。

**要改/新建的文件**:不改产品代码、不写生产库。新建 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/` 下的 `manifest-names-before.txt`、`t0`、`console_hook.mjs`、`l6-readings.md`、`run-0/`、`w2-replay-1.json`;克隆与其存盘在 `$TMPDIR`。

**花费**:GPU 0(克隆无引擎,起不了);本机 Mac;留克隆那一跑约 5–6 分钟(后台跑),L6 会话前半(预热到提升)约 10–15 分钟,后半(编辑到收尾)约 10–15 分钟。

**风险与回退**:全部写克隆,克隆数据无价值;出事就杀克隆主进程。17595 互抢→开工前跟用户说好这段时间不开漫影;别的会话的冒烟实例在跑就等。set-audio-mix 不校验值→只用 `h3-baked/tts-stack/mixed`;origin 写错不报错、动作滞留队列(上限 20)→身份现读、投完查空。最大风险是「假通过」→第 11 步硬判据把关。

**不能碰的他会话文件**:不改任何仓库文件(用的 `vg_cdp.mjs`、`vg_writeback.py` 在已归档任务目录里,只读执行)。

**必须等用户的点**:开工前两件——①同意「克隆里做不了真界面编辑,本轮用桥动作做替代验证」(不同意就等有引擎的场地,或由用户亲自在界面上点);②同意起后台应用、期间不开漫影工作室。收尾时克隆去留。

---

## W5 「断臂散修」正视图补图(第 7 项)——到「候选图+机器检查」为止

**要做成的**:出 4 张正视图候选 + 1 张带标注对照图,过机器检查,然后停下等用户亲眼看;写存盘不在本轮。

**现在能不能做**:预检与准备现在能做;出图要等用户二选一。

**先说死两件事(亲核)**
- **克隆做不了**:冒烟克隆不带素材库——`run-visible-workflow-smoke.mjs:579-596` 只是用 `sqlite3 -readonly` 读生产 `assets.db` 取角色清单,`workflow-project-clone-assets.mjs:236-254` 只把被引用的文件拷到 `<克隆>/assets/files|thumbs`;克隆里也没有引擎(§0.1 第 2 条)。所以「在克隆应用里出图」这条路不存在,不留这个分支。
- **不能让用户在自己的生产应用里点「按型出图」来出候选**:一成功就落盘入库——`saveGeneratedAssetImage` 写 `workflow-images/assets/…` 并立刻 `updateStoreWithResult`(`asset-type-shot.ts:438-448`),后者直接改角色库:加 `views[front]`、换缩略图(`asset-generation-store-writers.ts:17-44`);随后清同型旧图再入素材库(`studio-asset-detail-actions.ts:1459-1462`)。没等人审就写库、还删在役图,违背第 7 项「候选→亲眼人审→写存盘」。

**步骤**

1. 【等用户二选一】
   - **(a) 无界面出图**:用户自己起生产应用+引擎;代理不起应用、不点界面,只读 `ps eww <sidecar pid>` 取 `MANYING_LOCAL_IMAGE_TOKEN`(记忆档 `asset-type-shot-headless-recipe-1128.md`),用应用在跑的那个 sidecar(不另起,另起会抢引擎锁)发图生图请求,产物只落 three-artifacts 新目录。
     **发车前必须先读码把请求体定下来,现在没有一手依据**:`asset-type-shot.ts:395-411` 是调 `aiManager.generateImage` 的参数(model、prompt、`promptPolicy:"raw"`、`referenceImages:[参考图]`、`extraParams:{asset_kind:track, manual_width:1824, manual_height:1024}`),**不是 HTTP 体**;HTTP 形状要从 `apps/frontend/lib/ai/image-request-adapter.ts:20-35`(把参考图拼成 `image_url` 内容)和 `image-channel-chat.ts` 读到 sidecar 路由(`server.py:554` `/v1/images/generations`、`:569` `/v1/images/sheet-i2i`),返回是否 `b64_json` 也一并确认。读不出确定的体 → 不发,回到 (b)。这一步属只读读码,放 A 段做。
   - **(b) 本轮只备料**:参考图、型文、4 条指令、检查清单备好,出图留到写存盘窗口一起做。
2. 提示词这道关本型不等(亲核 `asset-type-shot.ts:341-349`):人物多视图走 i2i,指令取 `instructionOverride || profile.i2iInstruction`——固定保真指令(`:107-109`),根本不消费素材库 `prompt` 列(t2i 才用主体句)。所以「三处不一致」只如实记档(属 t2i 身份源问题,另案,已写进 W1),本型发车不等它。
3. 4 张候选要 4 条措辞不同的指令(或不同参考):记忆档记「同提示词第二次请求 1.2 秒返回缓存里的同一张,要变体必须改措辞」。参考图=素材库主图 `/Users/zhengbingjin/Project/IP/MA/store/assets/files/role/断臂散修/断臂散修;断臂_2026年10月11日.png`(只读取用,不动)。落点:新建 `/Users/zhengbingjin/Project/IP/MA/three-artifacts/duanbi-frontview-1202/`,原片进它下面的 `raw/`。
4. 【出图前先告诉用户两件事】①现役型文出的是「左头肩特写 + 右侧正/侧/背三视图」四联设定图,不是单张正立绘(`qi21_bases.json` types[4]);②role 轨 + 人物多视图会走放大轨(亲核 `qi21_upscale_policy.py:15-23`:自动模式下 `asset_kind not in ("tool","prop") and type_name != "道具"` 为真),引擎出的原片大于 1824×1024,但入库前会被压到长边 2048 以内(见第 5 步)。
5. **(a) 路线:候选落盘后、拼对照图前,先按应用同款做一遍处理镜像**——应用自己入库前不是直接存 sidecar 的原片:`saveGeneratedAssetImage` 第一步就是 `source = await maybeAutoDenoiseUrl(source)`(`asset-generation-store-writers.ts:398`),自动去噪 + 长边帽 2048(`apps/frontend/lib/ai/image-auto-denoise.ts:21` `DENOISE_MAX_LONG_SIDE = 2048`,`:145-146` 按长边缩放,入口 `:160-162`,开关 `:125-131` 读的是应用设置 `imageGenerationSettings.autoDenoiseEnabled === true`;1128 实值是开,执行时要现核这个开关——设置持久化在应用文件桥 `mystudio-app-settings`,整份含服务 API 密钥,只取这一个字段,禁整份打印)。不镜像的话,用户亲眼审的图和将来写进库的图不是同一张。做法照 1128 配方:长边帽 2048(premultiplied 缩放防黑边)→ 应用纯函数 `apps/frontend/lib/ai/lowfreq-denoise.ts` 的 `lowfreqDenoiseRgba`(`:9`)经 Node 直跑(本机 `node --version` 亲核 = v26.13.0,可直接 import .ts)→ tEXt 原始字节拼回 IHDR 后;1128 留档 `/Users/zhengbingjin/Project/IP/MA/backups/store/ch001-props-daoju-regen-1128/scripts/` 里有 `formalize_images_1128.py` 等现成脚本,先读它能不能复用。对照图用**处理后**的图,原片留在 `raw/`。开关若是关的,就只压长边、不去噪,并如实记。
6. 机器检查(逐张,对象是处理后的图;读数落 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w5-checks.md`):
   - `sips -g pixelWidth -g pixelHeight -g hasAlpha <png>`:**长边 ≤2048**(处理后的入库尺寸;原片尺寸另记一行,用来看放大轨出多大)。
   - 透明占比:用仓库后端虚拟环境的 PIL 算全透明像素占比(解释器路径执行时现找;找不到就停,不 pip install)。判线照 `/Users/zhengbingjin/Project/Github/MYStudio/apps/backend/engines/image_engine/output_gate.py` 头注③:`>0.30` 且 `<0.995`;设定卡「透明≤1%」不适用正视图。
   - 拼对照图:4 张并排标序号,存 `…/duanbi-frontview-1202/contact-sheet.png`。
7. **停,等用户看图**。清单:①左臂齐肘而断、断处白布带发黑血渍、只在正确一侧;②灰褐粗布旧衣沾泥破损;③面容蜡黄憔悴、墨黑枯发束于脑后;④四幅里脸/发型/服装/断臂位置一致;⑤透明底干净;⑥分辨率对档。
8. (不在本轮,只记路线)用户点头后的写存盘窗口:新图先进素材库 `images[]`,应用退出时改 `/Users/zhengbingjin/Project/IP/MA/store/characters.json` 的 `views[front].imageUrl`(zustand 整份回写;先备份到 `/Users/zhengbingjin/Project/IP/MA/backups/store/duanbi-frontview-1202/`、原子写、读回校验;`characters.json` 与 `assets.db` 不在快照守卫覆盖内);三道锁=写前/写后/应用开回后各快照一次——**快照只留一份,执行前 `python3 -I -B /Users/zhengbingjin/Project/Github/MYStudio/apps/build/scripts/store_snapshot_guard.py list` 现读**,写存盘那一步会替换当时那一份,须用户点头;最后 Mac→Windows 受控推送。全部红线动作,由用户亲自做或明确授权。

**要改/新建的文件**:(a) 路线才有——新建 `/Users/zhengbingjin/Project/IP/MA/three-artifacts/duanbi-frontview-1202/raw/`(原片)、其下 4 张处理后候选 png 与 `contact-sheet.png`;新建 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w5-checks.md`、去噪直跑小脚本同目录。不写 `IP/MA/store` 任何文件。

**花费**:(a) 用户的生产引擎在 Mac 上跑;GPU 分钟没量过(i2i 这条路无实测;旁证:道具 t2i 约 10 秒/张、设定卡编辑步约 170 秒/步),4 张估 1–15 分钟;墙钟:出图段(后台跑)1–15 分钟 + 处理镜像与机器检查段约 10 分钟。(b) 约 10 分钟,GPU 0。

**风险与回退**:请求体没读准就发=白烧或出错图→先读码;不镜像去噪就给用户看=审的不是入库那张→第 5 步兜住;(a) 用的是用户的生产 sidecar,只在它已在跑时发请求、不另起;产物只落 three-artifacts 新目录,不删、不碰在役件。

**不能碰的他会话文件**:仓库无(不改代码);数据侧 `/Users/zhengbingjin/Project/IP/MA/workflow-images/…`、素材库在役件、`characters.json` 一律只读。

**必须等用户的点**:第 1 步二选一 (a)/(b);(a) 要用户自己起生产应用+引擎,并确认「自动去噪」开关是开是关;第 4 步告知后再发车;候选出来后看图点头(写存盘另开窗口)。顺带问:同一行的多视图引用(`media/ai-image/角色设定图/1792069602758_25j442ag1i.png`,取证 B)也不存在,要不要一并补。

---

## 执行顺序与互斥

**先后的理**:W2 的证据、W3 的格子、W4 的补验都靠 W4 第 2 步留下的那一个克隆;W4 的读数必须在崩溃实验之前取;凡起应用的活儿在同一台 Mac 上只能一个一个来。用户全局规矩「连续自主工作不超过 20 分钟」→ 每段 ≤15 分钟,长活后台跑+落日志,开工前先报预计耗时。

| 段 | 做什么 | 起应用/引擎? | 约多久 | 互斥 |
| --- | --- | --- | --- | --- |
| A(现在,可并行) | W1 全部;W2 第 1 步;W3 第 1 步;W5 第 1 步(a) 读码定请求体 | 不起 | W1 约 15 分钟,其余各 3–10 分钟 | 无 |
| B1 | W4 第 2 步留克隆那一跑(=W2 格 0),**后台跑、输出落日志**;跑完立刻拷证据到 `run-0/` | 起后台应用;克隆无引擎 | 跑约 5–6 分钟 + 拷证 2 分钟 | 其它起应用的活;期间用户不开漫影;别的会话的冒烟实例在跑就等 |
| B2 | W4 第 3–9 步:预热、进项目、切视频工作台、取身份、基线、两支候选、通过提升 | 同一克隆会话 | 约 10–15 分钟 | 同上;必须排在 B3 前 |
| B3 | W4 第 10–14 步:钩子、桥动作编辑+硬判据、比对、W2 4a 重放、零写读数、kill | 同一会话 | 约 10–15 分钟 | 同上 |
| B4 | W3 格 A / 格 B / 格 C(格 D 视格 A 读数),**一格一段** | 每格起一次后台应用;克隆无引擎 | 每格 8–10 分钟 | 同上;排在 B1–B3 后 |
| B5 | W2 4b 带 CDP 抓包那一跑(可选) | 起后台应用 | 约 10 分钟 | 同上;结论与 B4 分开记 |
| B6 | W5 (a) 出图:4 条请求**放后台跑、输出落日志**,开工前报预计耗时(未量,估 1–15 分钟) | 用户自己的生产应用+引擎 | 1–15 分钟(未量) | **与 B1–B5 不能同时**(17595 互抢、冒烟守卫见实例即中止) |
| B7 | W5 (a) 处理镜像 + 机器检查 + 对照图 | 不用再起 | 约 10 分钟 | 无 |
| C | 回填 W1 的 prd(四问题台账 + 读数,每条带包指纹) | 不起 | 约 10 分钟 | 无 |

互斥规矩:
1. 同一时刻 Mac 上只有一个应用实例、至多一个 ComfyUI 引擎;每段开工前 `pgrep -fl "漫影工作室.app"`、`pgrep -fl "ComfyUI|comfyui"`、`lsof -nP -iTCP:17001 -sTCP:LISTEN` 三条看一眼,后两条尤其:**17001 有人听就不起任何克隆应用**(克隆上传会覆盖生产引擎在用输入目录里同名件)。
2. 17595 是固定口:B1–B5 期间请用户不要打开生产版漫影;用户要用了就立刻停手、杀克隆进程让路。别的会话的冒烟实例在跑就等它退,不杀。
3. 包指纹每段起应用前后各现读一次并记进读数(计划员 12:03 亲读 `79e91091…`;今天已换过两次);两次不一样=这段的读数跨了两个包,作废重跑或如实标。
4. 快照只留一份:本轮没有写存盘动作,不拍快照;写存盘那一步前 `store_snapshot_guard.py list` 现读,替换当时那一份须用户点头。
5. Windows 机全程只读(ssh 读日志),不写、不杀进程。
6. 他会话的未提交改动件一律只读;所有实验跑的是 `/Applications` 里已打的包,不是工作树。
7. 工作树正在动(计划期间别的会话连续提交,在途清单 65→36→47→34 行):每段开工前重跑 `git -C /Users/zhengbingjin/Project/Github/MYStudio status --porcelain`,在途清单以当时为准。

## 停手条件(任一条命中就停,写清读数后上报)

1. `lsof -nP -iTCP:17001 -sTCP:LISTEN` 有人听——不起任何克隆应用;跑的中途或跑完发现生产引擎**在用**输入目录(`manifest.inputDir`,现读)里 `my-shot-*`/`my-asset-*` 的 mtime 与基线不同——停,把变了的文件名报给用户,不自行还原。
2. 冒烟脚本报「检测到漫影工作室实例正在运行,已中止」——不跳 prekill、不强制、不杀别人的实例,等它退。
3. 段前段后两次包指纹不一样,或与该段开工记下的不同——读数作废,上报。
4. 生产清单 `manifest.json` 哈希与 A1 不同,或 `-newer t0` 数出文件——先查因果,查不清就停。
5. `store_snapshot_guard.py audit` 退出码非 0。
6. 任何一步需要写 `/Users/zhengbingjin/Project/IP/MA/store`、删文件、改产品代码、改别人的在途件、`git commit`、装工具/下载——都不做,上报。
7. 克隆里 S08 基线不满足(已有 `videoReview` 或已有候选)。
8. W4 第 11 步硬判据不过(audioMix 没变或分片没换名)——编辑没发生,不许记通过。
9. W3 某格的挂载证据不足(writebacks 5 分钟里不到 50 条)——这一格记「没挂上」,不拿它的「上传 0 条」下结论。
10. 用户回来要用这台 Mac(要开漫影、要焦点)——立刻杀克隆进程让路。
11. 同一方法连败两次(挂不上 CDP、抓不到包、钩子挂不上、克隆起不来、悬浮球切不动、DOM 域脚本点不动)——不再试第三个变体,上报。
12. 某一格崩了——记「崩」、杀进程、进下一格,不叠层猜。
13. W5 出完候选图——停下等用户看图;用户没选 (a)/(b)、或请求体没读定、或第 4 步没告知、或去噪开关没核——不出图、不给用户审未经处理镜像的图。
