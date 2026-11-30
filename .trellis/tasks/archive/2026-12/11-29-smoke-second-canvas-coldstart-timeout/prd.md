# 真项目冒烟同型四败:首次开第二块 ComfyUI 画布(分镜图工作流详情)30 秒未就绪(1129;打包装机冒烟门当前不过)

> 立档:2026-11-29 21:00,主会话;21:40 更正(初稿写「三败」,实为四败——主会话 20:4x 那一跑起初被误记为「不起 App 的异常出口实弹」,实为完整冒烟)。来源=bridge-403 役(`11-29-bridge-storyboards-403-remote-token`)验收期间的连带发现。**本档只落证据与诊断计划,未定谳、未动手**——按「问题先落文档再动手」「同一故障再现=读系统自身日志定根因」两条规矩,进一步取证(需起实例、有副作用)候用户令。

## Goal

让 `smoke:workflow:background:project`(`build-mac.sh` 装机冒烟门、前一役 AC11 的门)恢复稳定 `ok=true`:找出「首次开第二块 ComfyUI 画布 30 秒未就绪」的根因并根修,不叠层。

## 现象(四跑原始报告读数)

| 跑 | 时间 | 冒烟 ok | 六阶段 | `storyboardImageWorkflowDetail` | 其后 `derivativeImageWorkflowDetail` |
|---|---|---|---|---|---|
| 基线(修前克隆 `alfrP5`) | 13:10 | **true** | 全过 | ready=true | — |
| 跑 1(修复工,克隆 `RI5tUS`) | 18:19–18:21 | false | 全过 | ready=false:第二画布「正在加载 ComfyUI 界面…」占位 30s 未消(`canvasSwapCount=2`、`activeStage=imageWorkflow`) | ready=true |
| 跑 2(修复工,克隆 `lyKhTR`) | 18:27–18:32 | false(整跑 245s 超时) | 全过 | 渲染进程崩溃 `Renderer process gone {reason:crashed, exitCode:5}`,派发后 40s | — |
| 跑 3(主会话,克隆 `17rZeC`) | 20:4x–20:48:15 | false | 全过(`completed=true`、`progress=100`、`runtimeProblems=[]`) | ready=false,同跑 1 形态;日志 `/tmp/smoke-abnormal-exit-1129.log`(614 行,文件名里的 abnormal 是主会话当时的误判) | — |
| 跑 4(主会话,克隆 `0G3WQ7`) | 20:48–20:51 | false | 全过(`completed=true`、`progress=100`、`runtimeProblems=[]`、`failedStages=[]`) | ready=false,同跑 1 形态 | ready=true(`canvasSwapCount=2`) |
| **跑 5(主会话,克隆 `hlNU28`,`KEEP_CLONE=1`;验证克隆出口抹除时顺带取得) | 21:58–22:00 | **true** | 全过 | ready=true | ready=true |

- **间歇性**:同一构建、同一晚,跑 5 通过(当时远端引擎队列 running=1,主会话跑期间只写文件、无重负载)。取证设计据此改为「冒烟照原样跑 + 另一进程挂同一调试口做被动观察」,不重写导航,保时序一致;观察器已写:`.tmp/smoke-diag-1129/observe-second-canvas.mjs`(只读 CDP:目标发现/逐请求起止/每秒进程 CPU/占位层何时消失)。
- 四跑构建相同:`apps/release/build/mac-arm64/mac-arm64/漫影工作室.app` 与装机版 `app.asar` 同 sha256(前 16 位 `d54ad18fd1504a6f`,11-29 13:05:45)——**同一个二进制 13:10 过、之后四败**,代码面恒定。
- 失败判据出处:冒烟脚本对第二画布「1120 comfy-canvas 契约」的 30 秒等待(`run-visible-workflow-smoke.mjs` 约 :2498–2520)。
- 占位层机制(`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx`):`did-start-loading` 起层(:180);`did-stop-loading` 后每 1.5s 探 `#comfy-ui, #graph-canvas, .comfyui-body`,探到或 30s 让步撤层(:181–199);`src` 变更另设 90s 硬兜底(:454–458)。第二画布是新挂载的组件实例,`src` 要等它自己的远端探活 `probe.ok` 才有值(:413–433、:449–451)。

## 已排除的成因(每条有一手读数)

| 假设 | 排除依据 |
|---|---|
| 远端引擎被他会话批处理占满、响应变慢 | 21:1x 实测(批处理运行中,`/queue` running=1):`GET /` 13–20ms、`/system_stats` 8ms、`/extensions/my-nodes/bridge-action.js` 8ms、`/object_info` 9.87MB 1.2–1.5s、`/api/userdata` 6ms,全部 200 |
| 第二画布的远端探活慢或失败 | 跑 4 的 sidecar 日志:`open-shot-image` ack 之后 `GET /comfy/engine/probe?url=http://192.168.0.101:17000` **只出现 1 次且 200**(若未就绪会每 10s 重探,应有 3–4 次) |
| 跑 3/4 也是渲染进程崩溃 | 跑 4 克隆诊断日志(跑 3 未核):`Renderer process gone {reason:"killed", exitCode:15}` 在 12:51:00.358Z=收摊 SIGTERM,非崩溃;跑 2 的 `exitCode:5` 才是崩溃 |
| 参考图上传量变大拖慢 | sidecar 日志 `POST /comfy/bridge/reference` 计数:通过跑 225 次 > 失败跑 156 / 137 / 119 次(跑 3 的计数未取) |
| guest 里解码 4K 视频 | 引擎侧 `my_nodes/web`(非 workbench)全文无 `mediaRef` 引用;`createElement("video")`/`<video` 只在 `my-video-ab-compare.js` 与 `daoyan/video.js`,都与分镜媒体无关 |
| CDN 资源挂住 | `runtimeCdnOfflineFailures` 数的是宿主页手册/markdown 预览的 unpkg/jsdelivr/cdncloudflare 网络失败(冒烟脚本 :1189–1202),与 guest 加载无关 |

## 未排除/已知相关项(不是结论)

- **项目数据在变**:他会话 `h3_4k_batch.sh` 自 16:26 起跑,把 `videos-4k/sNN-h3-4k.mp4`(HEVC 3840×2220、24fps、10s、约 20Mbps、18–35MB/镜、moov 在 mdat 前)写进真源库。逐镜对比克隆 `alfrP5`(13:10)与 `0G3WQ7`(20:48)的分镜分片:13:10 时 17 镜 `mediaRef.kind=image`、第 1/8 镜为 `videos/sNN-h3-final.mp4`;20:48 时第 1–15 镜全部 `kind=video` 指向 4K 件。冒烟点开的正是第 1 镜。**因果链未立**:宿主侧如何把这项数据变化作用到第二块 webview 的加载上,目前没有证据。
- **机器负载**:跑 1 期间主会话的 GitNexus 索引刷新在跑(约 90% CPU,修复工记 load1=3.57–5.80);跑 3、跑 4 期间的负载没有采样(跑 3 前后主会话在读日志与跑只读命令,跑 4 前后有 GitNexus 新鲜度检查与 pytest)。
- **进程模型**:两块同源 `<webview>` guest 是否共用渲染进程、主进程在参考图上传期间是否繁忙——均无读数。
- 跑 4 诊断日志里另有与本案无关的既有报错,只记录不处置:`Asset batch-match failed: spawn E2BIG`(namesCount≈11657,每次切阶段都失败)、TTS 运行时 `127.0.0.1:17593/health` fetch failed(克隆无 TTS sidecar)。

## Requirements

- **R1 先取证后动手**:第 0 步必须是 guest 级加载时间线(见下「诊断计划」),拿到「第二块 webview 在那 30 秒里卡在哪」的一手读数;在此之前不改任何代码,不调大等待时间、不加重试(那是叠层)。
- **R2 根修不叠层**:修法须对准取证指向的那一环;落地后给验红(撤修法即复现)或受控对照。
- **R3 副作用管控**:每次起实例都会向远端引擎上传参考图(跑 4 为 119 次)并改写克隆存盘;跑数压到最少(冒烟脚本 1129 起出口自删克隆,不带 `MYSTUDIO_SMOKE_KEEP_CLONE=1` 的跑不再留盘;失败场的克隆日志在报告旁 `<报告名>.logs/`;现成克隆 `0G3WQ7` 是 1129 清理时特意留下的取证底座),发车前查用户在机(键鼠空闲 ≥120s、无漫影实例、无他会话调试实例),收摊按自起 PID 走仓内 `smoke-process-lifecycle.mjs`,禁 JXA/AppleScript 碰系统进程,前后核对远端引擎队列未被扰。
- **R4 范围隔离**:不吸收 bridge-403 役(已闭环)与第四期 ShotCraft 并入役的任何事项;他会话的 4K 批处理与在途文件不碰。

## 诊断计划(候令)

1. 以现成克隆(`0G3WQ7`,1129 清理时留下的唯一一个;令牌件已抹;重启后临时区会被清,届时改由一次带 `MYSTUDIO_SMOKE_KEEP_CLONE=1` 的冒烟新造)起装机版实例(克隆 userData + 调试口),基座用验收员的 `/tmp/ac403/cdp.mjs` 同款挂法(重启即失,需重写)。
2. 浏览器级订阅 `Target` 事件,记第二块 guest 的创建时刻;对它开 `Page`+`Network`+`Runtime`,记 `frameStartedLoading`/`frameStoppedLoading`、逐请求 `requestWillBeSent`/`loadingFinished`/`loadingFailed`(含耗时与pending 请求);宿主侧每 500ms 采样占位层文案与 guest 内 `#comfy-ui` 是否出现。
3. `SystemInfo.getProcessInfo` 按 1s 采样各进程 cpuTime,配 `ps` 采样漫影 Helper(Renderer)/GPU/主进程占用,回答「谁在忙、谁在等」。
4. 两种发车时机各一次:与冒烟同拍(分镜画布就绪后约 12s 点开第 1 镜图工作流)、静默后(参考图上传停、首画布稳定后再点)。两者结果不同=「第二画布加载只在首画布忙时慢」。
5. 数据面受控对照(视 2–4 结果再定是否需要):把克隆存盘里第 1 镜 `mediaRef` 改回 13:10 形态后重放,看是否复现。

## Acceptance Criteria

- [x] **AC-S1(定谳)**(证据:research/observed-runs-1129.md §6/§7——guest 时间线+进程采样+CPU 剖析+独立引擎探针;卡点=我方 stage-node.js measureNatural 强制同步布局 31.1s,预览风暴=上游队列面板,两者无因果) 根因有一手证据链(guest 级加载时间线/进程采样读数),写明「卡在哪一环」;被排除的假设各有读数。不得以推断结案。
- [x] **AC-S2(根修)**(e6ad8087d:A-c 主修=正文超 10 万字符早退绕开强制布局、A-a 纵深=量高挪 rAF;红侧=修前四败+run-3 trace 直证 31s 量高,绿侧=修后两连绿;未做「撤修法再复现」——间歇故障撤修复现需多轮红,以机制直证+修前后对照替代,如实记) 修法落地并验红(撤修法即复现)或受控对照成立;不靠调大等待、加重试过门。
- [x] **AC-S3(门)**(run-4/run-5 连续两跑 ok=true,报告原件 /tmp/smoke-observed-{4,5}-report.json;契约例 node --test 156/0;提交钩子 typecheck/eslint/design-lint 绿) `cd apps && npm run smoke:workflow:background:project` 连续两跑 `ok=true`(报告原件留档);`build-scripts.test.ts` 与冒烟契约例全绿。

## Verification

- 诊断阶段只读取证:CDP 读数与进程采样原始 JSON 落 `/tmp` 并把关键数字抄进本档(临时区重启即失)。
- 修法落地后:Scoped entry 按改动件所在层查 `docs/engineering/TESTING_ENTRYPOINTS.md`;交付面=冒烟脚本或宿主前端,**若改到产品代码须打包装机后量**(装机版 `npm run verify:installed` + 真项目冒烟)。

## Notes

- 关联任务:`11-29-bridge-storyboards-403-remote-token`(发现来源,已闭环);`archive/2026-11/11-28-stage-canvas-assets-branch-ui`(AC11 以这条冒烟为门)。
- 他会话在途:`h3_4k_batch.sh`(远端引擎,自 16:26)——本任务不依赖它停,但对照跑须记录当时它是否在跑。

## 结案(2026-12-01 06:0x,主会话)

- **定谳**:第二画布空等引擎送页面字节;忙等期 97.5%=我方 `my_nodes/web/stage-node.js` `measureNatural` 的强制同步布局(31.1s,输入=资产名胶囊 34,230 个);预览风暴=上游队列面板渲染引擎任务历史(上游代码,零改本体),与忙等期无因果。
- **修法**(用户 1130 裁定只做 A):A-c 主修(正文超 `STAGE_MEASURE_HTML_LIMIT=100000` 字符早退、按帽写高度)+A-a 纵深(量高挪 rAF,不再卡装载同步栈);A-b 剥离(与代码内实测注释冲突);B/C/D 不做已立据。提交 `e6ad8087d`(代码+契约例)+`8a55dc0a3`(施工存照 research/smoke-fix-A-1130.md);已部署 Windows 引擎(部署员 curl 实测服新码)。
- **验证**:AC-S3 两连绿(§8);残余=引擎静态正文停摆窗仍在(约 15s/跑、20 次 10s 超时),不再拖死画布,机理未证,见 §8。
- **验红依赖的取证底座** `0G3WQ7` 已完成使命,处置候用户令(删除令此前已下、未执行;现存保留标记)。
- R3 副作用账:两跑各上传参考图(sidecar 计数见报告旁日志),远端引擎队列跑前跑后 running=0/pending=0,未扰。
