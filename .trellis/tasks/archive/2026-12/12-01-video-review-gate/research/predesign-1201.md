# 详设前置取证(1201)——子任务 B 详设补写条件第 2 条五项

取证范围:PRD「详设与实施计划的补写条件」第 2 条(prd.md:107-112)的四个取证项 + 第 5 项「重掷入口」。
方法:`rg -n "videoCandidates" apps/frontend -l`(60 文件命中)后逐文件读引用上下文;五个关键件(chapter-auto-video.ts / chapter-pipeline.ts / studio-render-ipc.ts / shot-keyframe-ipc.ts / human-review-gate.js + my_shot.py)全件或关键段通读。所有行号为 1201 当日实读。

---

## ① videoCandidates 消费面(60 文件命中;按「读不读 state==="ready"」归类)

命令:`rg -n "videoCandidates" apps/frontend -l | sort`(60 文件,含测试);非测试源文件逐件读引用行。

### A 组:读 `state === "ready"` 且当就绪判据(候选语义变更的高危面,9 处真判据)

| # | 文件:行 | 判据内容 | 用途 |
| --- | --- | --- | --- |
| A1 | `apps/frontend/lib/studio/workflow-readiness.ts:196-207` | track.selectedVideoId → 候选 `state==="ready" && !stale && fileExists(filePath)` 计 `selectedReadyCandidateCount` | 工作流就绪检查(workbench 就绪度) |
| A2 | `apps/frontend/lib/studio/workflow-readiness.ts:409-419` | 选中候选 `state!=="ready"` 或缺文件 → 该 track 需「生成候选片段」 | workbench 阶段下一步动作判定 |
| A3 | `apps/frontend/lib/studio/editing/storyboard-indexes.ts:17-37` | `indexSelectedCandidates`:`state==="ready" && !stale && filePath` 才算有效选中候选 | **剪辑源选择**:决定该 track 有没有视觉源 |
| A4 | `apps/frontend/lib/studio/studio-flow-data.ts:150-159` | `selectedVideoPath` 判据 `selected?.state==="ready" && filePath && fileExists`;:133-144 `videoList` 把每个候选的 `state` 原样透传 | Remotion/工作流数据面;下游据此判可用 |
| A5 | `apps/frontend/lib/studio/production.ts:106-113` | `createEpisodeMergePlan` 只取 `state==="ready" && filePath` 作 ffmpeg 拼集输入 | 集拼计划(legacy 兼容线) |
| A6 | `apps/frontend/lib/studio/workflow-parity-report.ts:424` | `readyCandidates = filter(state==="ready" && filePath).length` | 对账报告计数 |
| A7 | `apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts:243-247` | `alreadyApplied`:`provider==="h3-comfyui" && state==="ready" && meta.bridgeItemId===item.id && …` | 收件箱消费幂等去重——**若新片不再落 `ready` 候选,此判据失配=重复落账** |
| A8 | `apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts:249-253` | `reclaimShotVideo` 到账判定:新增 `provider==="h3-comfyui" && state==="ready"` 候选 或 outputVersion 增加 | 批量回收轮询——R7「到账判定认待审候选」要改的就是这行 |
| A9 | `apps/frontend/stores/studio/studio-store.ts:600,615-619,638` | `addVideoCandidate`/`updateVideoCandidate`:`state==="ready"(或有 filePath)` → finishMediaTask、剥 stale、`outputVersion+1` | **写侧语义**:state 的值驱动 mediaTask 收口与版本号,新状态值(如 "pending-review")会走不进这两个分支 |

### B 组:读 state 但只区分 failed / 收进哈希(半敏感)

| # | 文件:行 | 内容 |
| --- | --- | --- |
| B1 | `apps/frontend/lib/artifacts/projection-storyboard.ts:102` | 工件投影:`state==="failed" ? "blocked" : "active"`——非 failed 一律 active,新状态值无害 |
| B2 | `apps/frontend/lib/studio/editing/source-snapshot.ts:51-62` | 编辑源快照把每个候选的 `state` 收进 canonical JSON → 快照哈希;**候选新增/状态变化会改哈希**,进而触发编辑项目「源已变」重算(经 chapter-editing-pipeline.ts:48-57) |
| B3 | `apps/frontend/lib/studio/editing/storyboard-adapter.ts:131-134,500-516` | 视觉源选择经 A3 过滤后用 `candidate?.filePath`(:500 只查 filePath,不再查 state);`unmute` 判 `provider==="h3-comfyui"`(:516) |

### C 组:不读 state、按 provider/trackId/storyboardId/filePath 对账(UI 与工具面)

| # | 文件:行 | 内容 |
| --- | --- | --- |
| C1 | `apps/frontend/components/panels/studio/shot-compare-dialogs.tsx:214-226` | `shotCompareAvailability`:版本史 = `provider==="h3-comfyui" && trackId` 的候选(不看 state);版本对对比「当前 vs 上一版」数据源——**待审候选混进历史列表时这里不区分**,R3 复用时需加状态过滤 |
| C2 | `apps/frontend/lib/comfyui/h3/h3-orphan-importer.ts:57-67` | `mountedRelativePaths` 对拍:provider+meta.storyboardId+filePath(不看 state) |
| C3 | `apps/frontend/components/panels/studio/index.tsx:160-166` | 收件箱导入对拍 mountedRelPaths(不看 state) |
| C4 | `apps/frontend/lib/artifacts/artifact-projection.ts:102-116` | 产物树投影:按 trackId/stale 分组,经 B1 投影 |

### D 组:透传/存储/类型/夹具(state 语义变更零波及,但文件清单要交)

- 存储与分片:`apps/frontend/lib/storage/studio-workflow-shards.ts:113-119`(videoCandidates 独立分片 `video-candidates`,chapterKeyOf 按 trackId→episode 映射)
- 备份/清单:`apps/frontend/electron/artifacts/backup-decoder-registry.ts:314,345`、`artifact-inventory-content.ts:263-269`、`inventory-decode.ts:235-241`
- 视图模型透传:`components/orbs/AppOrb.tsx:75,86`、`components/panels/studio/workflow-stage/useWorkflowReadiness.ts:29,54,82`、`useStudioViewModel.ts:45,165,177,384`、`useProductionFlowModel.ts:34,233,256`、`DirectorPlanSection.tsx:22`、`NodeDocViewer.tsx:42`、`lib/comfyui/storyboard/storyboard-pipeline-comfy.ts:401`
- 类型/契约:`workflow-asset-types.ts:128`、`WorkbenchTab.tsx:78`、`stores/studio/production-slice.ts:13,22`(deleteVideoCandidate :48-50)、`studio-store-types.ts:52`、`types/studio-production-types.ts:73`(注释)
- store 初始化/合并窗:`stores/studio/studio-store.ts:91,308,340`
- 冒烟夹具(构造 `state:"ready"` 样本):`lib/studio/workflow-smoke-core.ts:264,307,326`、`workflow-smoke-steps.ts:401`
- 传空数组:`electron/main/main-workbench-chapter.ts:153`、`useEditingWorkbenchActions.ts:129`、`workflow-asset-derivation-model.ts:439,497`
- 注释:`stores/studio/storyboard-slice.ts:418`、`scene-segment-slice.ts:4`、`storyboard-batch-generation-engine.ts:454`

**结论(详设输入)**:引入新候选状态值时,必须先过 A 组 9 处:A7(收件箱幂等)、A8(批量到账)是行为判据要按 R7 改;A9 是写侧语义(state 值驱动 mediaTask/版本号),新状态要么复用现有枚举要么扩 `VideoCandidate.state` 联合类型并补 A9 分支;A1-A6 是「就绪=ready」的读面,待审候选天然不该被它们算成就绪——若新状态 ≠ "ready" 则自动安全,但 B2 的快照哈希会把「新增待审候选」当源变更,详设须表态(接受重算或排除待审候选出哈希)。

---

## ② 章成片 prepareChapterMedia 与章验收 chapter-pipeline.ts

### 章成片 `apps/frontend/lib/studio/chapter-auto-video.ts`

- `prepareChapterMedia`(:187-330)现有判据链,依次:
  1. 口播审计 `auditVoiceoverStoryboards`(:220,实现在 :133-177):逐镜必填字段、durationTarget>0、requiresFixedVoice;
  2. **图片人审硬门** `assertStoryboardImagesHumanReviewed(allStoryboards)`(:223,全章聚合,任一有图镜未审即抛并列 S 号)——视频门的镜像挂点就在它旁边;
  3. 连续性门 `assertVisualContinuityApproved`(:225-228);
  4. TTS 循环,失败进 `ttsErrors`(:241-267);`hasH3BakedAudio(storyboard)`(:20-22)= `mediaRef?.kind === "video"` 判「H3 烧录音频在位」——**在役片判据直接读 mediaRef,不读 videoCandidates**;
  5. canonical voice binding 回写校验(:278-294,:496-521);
  6. 媒体校验(:296-311):`mediaRef?.path` 经 resolveMediaPath 可读,否则抛「缺少可读分镜图,已停止成片」;keyframes 逐帧可读。**R8「在役视频未审→拦」的落点建议就在此循环或 :223 旁**;
  7. `blockedShotIds` = ttsErrors 的键(:313-315);>0 时 runChapterAutoVideo 返回 `queueStatus:"blocked"` 不入队(:368-377)。
- 接入点结论:R8 的成片门 = 在 :223(图片门)同位加一条「在役视频人审」断言,或在 :296-311 媒体校验里加未审判据;阻塞通道可复用 blocked 语义或抛错(与图片门同款抛错列 S 号)。

### 章验收 `apps/frontend/components/panels/studio/chapter-pipeline.ts`

- `buildChapterAcceptanceCard`(:199-252):`videoReady = shots.filter(storyboardHasVideo)`(:213);`humanReviewed = shots.filter(shot => storyboardImageReviewIssues(shot).length===0)`(:216)。
- `storyboardHasVideo`(`apps/frontend/components/panels/studio/storyboard-asset-binding.ts:374-378`)= `mediaRef?.kind === "video" && path` ——**验收的视频就绪判据也是在役字段 mediaRef,与 videoCandidates 无关**。
- `chapterAcceptanceAllGreen`(:259-269):`videoReady===totalShots && humanReviewed===totalShots` 等;摘要行 `chapterAcceptanceSummary`(:274-284)。R8 验收侧落点 = card 增「在役未审」字段 + allGreen/summary 纳入。
- 图片门判据真源 `apps/frontend/lib/studio/storyboard-image-review-gate.ts`(:17-38 结构门、:41-45 空过口径、:49-67 字节对账、:71-83 章级断言)——视频门规范文件按此结构写(PRD R5)。

---

## ③ 帧数/解码取数:probeMedia 现状与最小改动面

### 现状

- 渲染端类型:`apps/frontend/types/electron.d.ts:571-580` —— `studioRenderer.probeMedia(filePath) → {path,sizeBytes,mtimeMs,sha256,duration,streams}`,**无帧数、无解码状态**(与 PRD「已核实事实 3」一致)。
- 主进程实现:`apps/frontend/electron/ipc/studio/studio-render-ipc.ts:30-49` `probeStudioMediaEvidence`:ffprobe `-v error -show_entries format=duration:stream=codec_type -of json`(:32-34,只取时长与 codec_type)+ stat + 全文件 sha256;IPC 注册 `studio-probe-media-evidence`(:107-110,经 ensureReadableStudioSource 源路径解析);preload `apps/frontend/electron/preload/preload.ts:267`。

### 关键发现:帧数与截帧通路已存在,不必改 probeMedia 也能做机检

`window.shotKeyframes`(electron.d.ts:589-594;preload.ts:271;main.ts:400 注册)下两口:

1. **帧数**:`shotKeyframes.probeVideo` → 主进程 `probeShotVideo`(`apps/frontend/electron/ipc/studio/shot-keyframe-ipc.ts:154-189`):ffprobe `-show_format -show_streams`,读视频流 `nb_frames`(:179-183),缺失时按 `durationS × fps` 估算并标 `frameCountEstimated`(:184-187);返回 `{durationS,fps,frameCount,frameCountEstimated,width,height}`。
2. **截帧(可解码代理)**:`shotKeyframes.extract` → `extractShotKeyframeFrames`(:223-311):ffmpeg `-ss <t> -frames:v 1 -vf scale -q:v 3` 逐帧抽;**抽帧成功=解码链路通**,全帧失败 `success=false` 带原因(:301-303)——正是 PRD R4 说的「以截帧成功作可解码代理」,现成。

两条通路的约束:`videoUrl` 必须 `project-file://` 且属本项目(:235-242)——H3 候选的 `filePath` 正是 project-file://(落盘路径 `remotion/outputs/shots/{章}/{镜}/h3/`,comfy-bridge-writeback-consumer.ts:266-274),适用;`probeMedia` 走的是另一套 studio 源路径解析,二者不同源,别混用。

期望帧数真源:`snapH3LengthFrames`(`apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts:91-96`):`ceil(s×24)` snap 到 `17*ceil((raw-5)/17)+5`,钳位 [124,362]——R4 机检比对基准。

### 最小改动面两案

- **案 1(零主进程改动,推荐详设起点)**:机检纯函数直接串 `probeShotVideo`(经现有 IPC)取帧数+ `extract(mode:{kind:"uniform",count:3})` 抽 1-3 帧当解码代理 + `probeMedia` 取音轨(streams 含 "audio");改动只在渲染端新库文件 + electron.d.ts 零改(接口已在)。注意 probeVideo 只回帧数不回音轨,音轨仍走 probeMedia。
- **案 2(扩展 probeMedia)**:studio-render-ipc.ts:33 的 `-show_entries` 加 `stream=nb_frames,codec_name`,`StudioMediaProbeEvidence`(:21-28)与 electron.d.ts:572-579 同步加 `nbFrames?: number|null`;再补 preload/main-ipc-contract 测试。收益=一次 IPC 拿全;成本=三处类型+契约测试,且拿不到「可解码」(还得靠截帧),所以案 2 只优化音轨/帧数合并不解决解码项。
- 估帧数口径:`frameCountEstimated=true` 时(容器不带 nb_frames)机检应如实标「估算」,不硬判不过(R4「如实标未检」同款精神)。

---

## ④ 引擎原生队列视频回写:human-review-gate.js + my_shot.py

### 队列人审门(引擎侧兜底)`apps/backend/comfyui/my_nodes/web/human-review-gate.js`

- `VIDEO_SHOT_CLASSES = ["MyShot","ManyingShot"]`(:15);`hasVideoOutputInScope`:范围内输出节点是该类且 `node.inputs?.video` 有输入(:28-33)。
- `assertHumanReviewForQueue`(:54-92):对带 video 的 MyShot 按 `node.inputs.shot_id` 逐镜对宿主 5s 快照对账 `humanApproved !== true` 即拦(:59-76,文案「分镜未通过图片人审,禁止出视频」);MyDirectorConsole 当章全镜对账(:81-91);快照过期/缺项目直接拦(:36-43)。挂载点:`web/theme.js:89,199`(队列提交前)。
- **对本任务的要点**:此门只对账**图片**人审位 `humanApproved`;「视频输入 MyShot」——即 video 输入接的是上一版视频(重掷场景)——与 i2v 一视同仁,只要该镜图片人审过,引擎队列层不拦。视频侧在引擎层零门,门只在应用落账侧(本任务要建的地方);重掷视频镜走引擎原生链不会被此门挡。

### MyShot 节点回写 `apps/backend/comfyui/my_nodes/nodes/my_shot.py`

- `MyShot.DEPRECATED = True`(:52,09-14 裁定产线不再生成实体,存量档照常加载、回写逻辑仍在用);`video` 为 optional VIDEO 输入(:65)。
- `run` 的视频分支(:76-124):校验 shot_id 合法(:77-78)→ 上游必须**直连 SaveVideo 输出**(:83-88)→ `parse_video_prefix`(:20-38)解析 `video/漫影/{chapter}/{shot}/{policy}[_修脸]` 白名单 → `video.save_to(buffer,"mp4")` 导出 b64(64MB 上限,:40-46,97-103)→ `writeback.deliver_video`(:116-123)。
- `deliver_video`(`apps/backend/comfyui/my_nodes/bridge/writeback.py:74-97`):b64/大小校验 → payload `{shotTarget, meta:{kind:"video",subfolder,policy,originProjectId,faceRefined?}, videoB64}` POST 桥。
- **要点**:回写内容不区分输入源(图生/视频生/修脸都一样);消费端=应用收件箱消费器(comfy-bridge-writeback-consumer.ts:255-287,白名单 assertVideoSubfolder:138-144)或远端直落(use-storyboard-h3-video-batch.ts:146-165,157 预期 subfolder 同款)。候选制改的是**应用落账语义**(landH3ShotVideo 之后),这条引擎→桥→收件箱/直落的管道本身零改。

---

## ⑤ 重掷入口:对已有视频的镜,现有入口全部走不通

### 出视频入口清单(重掷视角)

| 入口 | 位置 | 对「已有视频的镜」 |
| --- | --- | --- |
| 单镜重生成按钮「重生成视频(H3)」 | `apps/frontend/components/panels/studio/ShotProductionOverview.tsx:202-228` → `runStoryboardH3ShotVideo`(use-storyboard-h3-video-batch.ts:597-622) | **按钮直接 disabled**:`disabled={… \|\| selected.mediaRef?.kind !== "image"}`(:206),title 提示「本镜缺少首帧画面,先在分镜面板生成帧图」 |
| 单镜 step 本体 `runStoryboardH3ShotVideoStep` | use-storyboard-h3-video-batch.ts:446-567 | 开头硬挡:`if (shot.mediaRef?.kind !== "image" \|\| !shot.mediaRef.path) throw "缺少首帧画面,无法出片"`(:461-463);首帧=读 `shot.mediaRef.path` b64(:471-476),组装传 `firstFrameB64`(:503);随后图片人审门+字节对账(:466-479) |
| 批量 `useStoryboardH3VideoBatch.start` | 同文件 :652-836 | `planStoryboardH3VideoBatch`(:103-122)的 candidates **只取 `mediaRef?.kind === "image"`**(:104-106);视频镜计入 `alreadyVideoCount`(:108)幂等跳过,根本不进 queue(:700);全员齐备时提示「所有分镜视频均已齐备…修复后走单镜重生成」(:706-710) |
| 远端直落 | 同文件 :210-228(`executeShotWorkflow` persistOnComplete → `landH3ShotVideo` :217) | 挂在批量/单镜链之下,同一图镜前提 |
| 引擎画布直开 H3 工作流 | `apps/backend/comfyui/my_nodes/web/stage-ui/shot-production.js:32`「打开该镜的漫影 H3 视频制作工作流」(视频就绪镜 badge「视频✓」:24) | 引擎侧手动跑,不受 mediaRef.kind 限制;产物经 MyShot 回写→收件箱消费落账;**但这是绕开应用批量账的手动路径**,工作流内首帧由打开时锚定的定稿图决定 |
| 引擎画布「重出本镜」 | `stage-ui/detail.js:136`(generate-shot-image) | 重出的是**帧图**,不是视频 |
| 孤儿导入 | `apps/frontend/lib/comfyui/h3/h3-orphan-importer.ts` | 非重掷:盘上已有片只入候选、明写不做「设为当前」(:2,PRD 事实 3) |
| 存量配对挂载 | `h3-shot-landing.ts:184-227`(`landFireArchiveH3Videos`) | 幂等键=mediaRef 已 video 即跳过(:197-200)——历史回流兜底,非重掷入口 |

### 「重掷→新待审候选」转移走不通的点(PRD 转移表第 5 行)

1. **硬挡在 mediaRef.kind**:单镜两道禁入(UI disabled ShotProductionOverview.tsx:206;step 抛错 use-storyboard-h3-video-batch.ts:461-463)+ 批量 plan 不收(:105)。已有视频的镜 `mediaRef.kind==="video"`,三条应用内正路全部进不去。
2. **首帧来源未定**:现 step 只会读 `mediaRef.path`(那时=视频路径,不是图)。可选来源有二:
   - `storyboard.keyframes`:I1 首帧镜像规则(`apps/frontend/stores/studio/storyboard-slice.ts:416-426`)——mediaRef=video 时关键帧操作**不**回写 mediaRef(:421 `current.mediaRef?.kind !== "video"` 才镜像),即重生成帧图后 keyframes 更新而 mediaRef 保持 video:keyframes[0] 是现成的定稿图候选;
   - 视频首帧:经 `shotKeyframes.extract(mode:{kind:"single",timestampS:0})` 从上一版视频截(④ 的现成通路),语义=「续改上一版」。
   - 两者取舍是 U-B 裁定点之外详设必须定的事(PRD 补写条件第 5 项原话)。
3. **绕道引擎画布直开不算解**:它能在视频镜上出片,但 (a) 不经应用批量计划与失败清单(R7 口径失守),(b) 回写后按现状直落在役(正是本任务要废的行为),故详设应在应用侧解挡,不能拿引擎链当重掷入口。
4. 解挡后的落点:放开 :206 与 :461-463 的判据(如 `kind==="image" || (kind==="video" && 首帧来源可取)`),或单镜 force 链对 video 镜改取 keyframes[0];人审硬门(:466-479)与机检(R4)对重掷同样生效;重掷产物按 R1 只落待审候选,在役不动——「旧候选保留」天然成立(候选只追加,无覆盖)。

---

## 附:本取证未做/超出范围的事

- 未跑任何测试或构建(纯读证任务);`rg` 全文检索基于当日工作区(含未提交改动,git status 里 ComfyCanvasStudio.tsx 等在改文件不影响本五项结论)。
- `landH3ShotVideo` 三条落账路(PRD 事实 2)已在 ①A7/A8 与 ⑤ 复核,与 PRD 记载一致。
- 帧数实测口径(案 1 vs 案 2)只给了改动面评估,未实跑 ffprobe 验证 H3 产物 nb_frames 是否恒有值(详设定案后由机检用例实弹覆盖,AC4)。
