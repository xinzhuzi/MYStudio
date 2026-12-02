# 视频出片候选门 Implementation Plan

Covers: R1, R2, R3, R4, R5, R6, R7, R8, R9
Verifies: AC1, AC2, AC3, AC4, AC5, AC6, AC7, AC8, AC9, AC10, AC12(AC11=装机 Target Acceptance,打包后复验,见实弹节)

**Goal:** 应用出片全入口改候选先落(`landH3ShotVideo` 只登记待审候选),人审通过才提升在役;应用内机检三项(帧数/音轨/可解码);章成片/章验收挂结构门;UI 复用人审区。

**Architecture:** 判据真源两件(门=lib/studio/storyboard-video-review-gate.ts,机检=lib/comfyui/h3/h3-video-machine-check.ts);落账真身=lib/comfyui/h3/h3-shot-landing.ts `landH3ShotVideo`(候选先落)+ 纯函数 `buildH3VideoPromotionUpdates`(提升写形状);唯一人审写入口=store action `reviewStoryboardVideo`(storyboard-slice,镜像 reviewStoryboardImage);数据面=候选新状态 "pending-review"/"rejected" + `meta.humanReview/machineCheck/contentSha256` + 分镜新字段 `videoReview`。详见 design.md。

**Tech Stack:** TypeScript/React/zustand(既有);测试=vitest(`cd apps && npx vitest run --config frontend/config/vite.config.ts <路径>`,路径相对 apps 根);类型门=`cd apps && npm run typecheck`;UI 门禁=`node apps/build/scripts/design-lint.mjs`。

## Global Constraints(逐字保留)

- 文件与命令一律绝对路径;git 命令加 `-C /Users/zhengbingjin/Project/Github/MYStudio`;**禁止 git 提交、--no-verify**。
- **禁改**:ComfyUI 本体与 custom_nodes、apps/backend、`updateStoryboard` 既有剥离语义之外的 store 通用入口、图片人审门(storyboard-image-review-gate.ts)。
- **禁写** store/存盘(应用在用);机检抽帧只写项目内 `media/video-review-frames/{章}/{镜}/`(不命中孤儿扫描形状,design §3);禁下载模型;禁建 worktree。
- **不跑** `npm run test:all`(AC9 由工作流统一跑,记档说明);本计划只排定向腿+typecheck+lint+design-lint。
- R6 存量零迁移:首章 19 镜在役视频无记录=已审,不写任何迁移代码;存量候选 state="ready" 不改。
- 候选门缺省开启、无豁免(U-B1);台词门不进应用(U-B4/R9),全仓零转写调用。
- 修改前必须对共享符号跑 GitNexus impact(Task 0);改 `h3-shot-landing.ts`、`use-storyboard-h3-video-batch.ts` 前先跑子任务 A 的定向腿基线,改后复跑只允许本任务新增红(design §9)。
- 同一方法连败两次即停,escalate,禁第三变体。
- 测试桩纪律:机检/提升在 jsdom 无桥环境必须可用(桩注入或如实「未检」/fail-closed),禁止跳网等待;机检函数契约=永不抛错。

## File Map

### Create(实现时创建;下列为新建件,不含仓库既有路径)

- apps/frontend/lib/studio/storyboard-video-review-gate.ts —— 视频人审门判据真源:`storyboardVideoReviewIssues` / `assertStoryboardVideosHumanReviewed` / 清单适用判定 `videoChecklistRequiredKeys`(照 storyboard-image-review-gate.ts 结构,纯函数)。
- apps/frontend/lib/comfyui/h3/h3-video-machine-check.ts —— 机检执行器:`H3VideoMachineCheck` 类型 + `runH3VideoCandidateMachineCheck(candidateId, deps?)`(永不抛错,探针编排+判定+经 store setter 落候选 meta)。
- apps/frontend/components/panels/studio/video-pending-review-section.tsx —— 人审面板内嵌「视频待审」区(列表/机检徽标/审片入口/已审历史回退/驳回行)。
- .trellis/spec/frontend/storyboard-video-review-gate.md —— 规范(R5):单一判据真源、唯一写入口、入口表、已知边界、测试坑(照 storyboard-image-review-gate.md 结构)。
- apps/frontend/lib/studio/storyboard-video-review-gate.test.ts —— 门判据测试。
- apps/frontend/lib/comfyui/h3/h3-video-machine-check.test.ts —— 机检测试(过/不过/未检三态)。
- apps/frontend/components/panels/studio/video-pending-review-section.test.tsx —— 视频待审区测试。

### Modify

- apps/frontend/types/studio-production-types.ts —— `VideoCandidateState` 联合 + `VideoCandidate.state` 换型。
- apps/frontend/types/studio-storyboard-types.ts —— `VideoHumanChecklist` / `StoryboardVideoReview` 接口 + `StoryboardItem.videoReview?` 字段(不进来源指纹白名单)。
- apps/frontend/lib/comfyui/h3/h3-shot-landing.ts —— `landH3ShotVideo` 候选先落(meta 增 landingDurationUs/landingAudioMix);新增 `buildH3VideoPromotionUpdates`;`landFireArchiveH3Videos` 幂等键改按候选 filePath 对拍+机检 await。
- apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts —— alreadyApplied(:243-247)改「候选存在即已应用,不看 state」;落账后机检挂点;deps 增 runMachineCheck。
- apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts —— `planStoryboardH3VideoBatch` 增 videoCandidates 参与 pendingReviewShotIndexes;`reclaimShotVideo`(:249-256)去 ready 限定;step 重掷解挡(:461-483);直落后机检;发车/收尾 toast 文案。
- apps/frontend/components/panels/studio/ShotProductionOverview.tsx —— 重掷按钮(:201-229)解挡+title 分文案。
- apps/frontend/lib/comfyui/h3/h3-orphan-importer.ts —— 导入候选 state="pending-review" + 机检 await。
- apps/frontend/stores/studio/storyboard-slice.ts —— `updateStoryboard` 剥离 videoReview(:222-227);新增 `reviewStoryboardVideo` / `restoreStoryboardVideo`(StoryboardSliceStore 视图增 videoCandidates)。
- apps/frontend/stores/studio/production-slice.ts —— 新增 `recordVideoCandidateMachineCheck`(零跨域 setter)。
- apps/frontend/stores/studio/studio-store-types.ts —— 三个新 action 类型。
- apps/frontend/stores/studio/studio-store.ts —— wiring(storyboard-slice/production-slice 出口,studio-store.ts:501/:645 区域)。
- apps/frontend/components/panels/studio/shot-compare-dialogs.tsx —— 新导出 `ShotCandidateReviewDialog`(复用 CompareOverlay/ABVideoCompare/ImagePreviewModal)。
- apps/frontend/components/panels/studio/VisualContinuityReviewPanel.tsx —— props 增 videoCandidates/onReviewVideo/onRestoreVideo/projectId;挂视频待审区。
- apps/frontend/components/panels/studio/WorkbenchTab.tsx —— wiring(:866-872)。
- apps/frontend/lib/studio/chapter-auto-video.ts —— :223 旁挂 `assertStoryboardVideosHumanReviewed(allStoryboards)`。
- apps/frontend/components/panels/studio/chapter-pipeline.ts —— 验收卡 videoUnreviewed + allGreen + summary。
- apps/frontend/types/studio-production-types.ts 已列;另:apps/frontend/components/panels/studio/chapter-pipeline.ts 的 `ChapterAcceptanceCard.storyboard` 类型(:154-167,同文件)。
- 测试件:apps/frontend/lib/comfyui/h3/h3-shot-landing.test.ts、apps/frontend/lib/comfyui/h3/h3-orphan-importer.test.ts、apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.test.ts、apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx、apps/frontend/components/panels/studio/chapter-pipeline.test.ts、apps/frontend/stores/studio/studio-store.test.ts。

### Verify Only(只回读验证,不修改)

- apps/frontend/lib/studio/chapter-auto-video.ts 之外的成片链:apps/frontend/lib/studio/chapter-auto-video.ts 的调用方(不入改面,回归确认)。
- apps/frontend/lib/studio/storyboard-image-review-gate.ts —— 零改确认(图片门不受扰动)。
- apps/frontend/electron/ipc/studio/shot-keyframe-ipc.ts、apps/frontend/electron/ipc/studio/studio-render-ipc.ts —— 只读(机检取数接口,零主进程改动)。

---

## Task 0:Pre-change(读件核对+影响面+备份+基线)

**Files:** Verify Only:全部 Modify 件。
**Interfaces:** Produces:research/backup-1201/ 快照目录 + 基线绿记录(implement.md 本节勾选)。

- [x] Step 1:核对共享符号影响面。
  - Run: `node .gitnexus/run.cjs impact "landH3ShotVideo" --direction upstream --repo .`
  - Expected: 退出码 0;报告 callers=收件箱消费器/远端直落/存量回填三处(与 design §4 一致);若有 HIGH/CRITICAL 风险标注,原样抄录进 research/impact-1201.md 后继续(本任务改造点即这三处调用面)。
  - 证据:退出码 0;图谱 direct=1(landFireArchiveH3Videos,索引落后 1 commit);文本检索 `rg -n "landH3ShotVideo\(" apps --glob '!*.test.*'` 补齐三处(h3-shot-landing.ts:230 / comfy-bridge-writeback-consumer.ts:108 / use-storyboard-h3-video-batch.ts:220)与 design §4 一致;无 HIGH/CRITICAL,记录已入 research/impact-1201.md。
- [x] Step 2:第二符号影响面。
  - Run: `node .gitnexus/run.cjs impact "updateStoryboard" --direction upstream --repo .`
  - Expected: 退出码 0;caller 面含 h3-shot-landing.ts:61(直落)——本任务把该调用从落账真身移除,属预期变化,记录不阻塞。
  - 证据:退出码 0;图谱 ambiguous(14 候选)→ MCP impact 按 storyboard-slice.ts 消歧,zero-direct/UNKNOWN(receiverTyping 32 丢边);`rg -n "updateStoryboard" apps/frontend/lib/comfyui/h3/h3-shot-landing.ts` 命中 :61(直落)确认在册,记录不阻塞。
- [x] Step 3:快照备份(回滚点)。
  - Run: `mkdir -p /Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/archive/2026-12/12-01-video-review-gate/research/backup-1201 && rsync -R apps/frontend/types/studio-production-types.ts apps/frontend/types/studio-storyboard-types.ts apps/frontend/lib/comfyui/h3/h3-shot-landing.ts apps/frontend/lib/comfyui/h3/h3-orphan-importer.ts apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts apps/frontend/components/panels/studio/ShotProductionOverview.tsx apps/frontend/stores/studio/storyboard-slice.ts apps/frontend/stores/studio/production-slice.ts apps/frontend/stores/studio/studio-store-types.ts apps/frontend/stores/studio/studio-store.ts apps/frontend/components/panels/studio/shot-compare-dialogs.tsx apps/frontend/components/panels/studio/VisualContinuityReviewPanel.tsx apps/frontend/components/panels/studio/WorkbenchTab.tsx apps/frontend/lib/studio/chapter-auto-video.ts apps/frontend/components/panels/studio/chapter-pipeline.ts /Users/zhengbingjin/Project/Github/MYStudio/.trellis/tasks/archive/2026-12/12-01-video-review-gate/research/backup-1201/`
  - Expected: 退出码 0;backup-1201/ 下 16 个文件按相对路径就位(`find .trellis/tasks/archive/2026-12/12-01-video-review-gate/research/backup-1201 -name "*.ts" | wc -l` 输出 16)。
  - 证据:退出码 0;`find -type f | wc -l`=16(12 .ts + 4 .tsx;原命令 `-name "*.ts"` 模式不含 .tsx 只计 12,实件 16 不缺);preflight_gate.py 16 路径 GREEN 先行(共享真源纪律)。
- [x] Step 4:基线绿(改动前受影响测试件全绿留档)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-landing.test.ts frontend/lib/comfyui/h3/h3-orphan-importer.test.ts frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.test.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx frontend/components/panels/studio/chapter-pipeline.test.ts frontend/stores/studio/studio-store.test.ts`
  - Expected: 退出码 0,全部 Test Files passed。若基线即红,逐条与 A 子任务交接对账(A 落地未提交态),不得带病开工——红项非本任务清单内即 escalate。
  - 证据:退出码 0,Test Files 6 passed (6),Tests 219 passed (219),2.42s——A 落地态全绿,可开工。

## Task 1:类型地基(数据结构零行为)

**Files:**
- Modify: apps/frontend/types/studio-production-types.ts、apps/frontend/types/studio-storyboard-types.ts
**Interfaces:**
- Produces(后续任务逐字引用):`VideoCandidateState`、`VideoHumanChecklist`(六键:offscreenNoTalkingMouth/peopleCountCorrect/handsNormal/propsCountCorrect/noFakeText/dialogueAligned,全 boolean)、`StoryboardVideoReview`(status:"approved";reviewedAt:number;reasons? 无——记录不含 reasons,驳回住候选侧;contentSha256:string;candidateId:string;videoPath:string;checklist:VideoHumanChecklist;evidencePath?:string)、`StoryboardItem.videoReview?: StoryboardVideoReview`。注意:design §1.3 的 StoryboardVideoReview 无 reasons 字段(与 imageReview 差异:驳回记录在候选 meta.humanReview),以此处签名为准。

- [x] Step 1:读现状两件 types 的相关段(production-types :58-69;storyboard-types :129-146 与 :226-290)。
  - Run: `sed -n '58,69p' apps/frontend/types/studio-production-types.ts && sed -n '135,145p' apps/frontend/types/studio-storyboard-types.ts`
  - Expected: 输出与 design §1.1/§1.3 引文一致。
  - 证据:已读 production-types.ts:45-69(state: StoryboardState 在 :66,StoryboardState 已在 :1 import)与 storyboard-types.ts:130-157(StoryboardImageReview :135-145)、:260-300(imageReview :275 旁)——与 design §1.1/§1.3 一致。
- [x] Step 2:改 studio-production-types.ts:import StoryboardState 类型(若未引入)、新增 `export type VideoCandidateState = StoryboardState | "pending-review" | "rejected";`、`VideoCandidate.state: VideoCandidateState`(注释:pending-review=待审/ready=已提升或直落时代存量/rejected=人审驳回)。
  - Run: `cd apps && npm run typecheck`
  - Expected: 退出码 0(扩联合对既有 `=== "ready"` 比较面编译安全;若报错,逐个核对 studio-flow-data.ts:43 索引类型等引用面,不允许用窄化回去的方式消红)。
  - 证据:typecheck 退出码 0(studio-production-types.ts:58-76 新增 VideoCandidateState + state 换型;StoryboardState 本就 :1 引入)。
- [x] Step 3:改 storyboard-storyboard-types.ts:imageReview(:275)旁增 `videoReview?: StoryboardVideoReview`(注释:唯一写入口 reviewStoryboardVideo/restoreStoryboardVideo;无记录=存量已审 U-B3;不进来源指纹白名单);文件内新增 `VideoHumanChecklist` 与 `StoryboardVideoReview` 接口(紧邻 StoryboardImageReview :135-145)。
  - Run: `cd apps && npm run typecheck`
  - Expected: 退出码 0。
  - 证据:typecheck 退出码 0(storyboard-types.ts StoryboardImageReview 后新增两接口,imageReview 旁增 videoReview 字段;StoryboardVideoReview 无 reasons 字段,照 Task 1 Interfaces 签名)。
- [x] Step 4:回归确认零波及。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/stores/studio/studio-store.test.ts frontend/lib/comfyui/h3/h3-shot-landing.test.ts`
  - Expected: 退出码 0(本任务不产生新红)。
  - 证据:退出码 0,Test Files 2 passed,Tests 83 passed(1.28s)。

## Task 2:门判据真源(TDD)

**Files:**
- Create: apps/frontend/lib/studio/storyboard-video-review-gate.ts + apps/frontend/lib/studio/storyboard-video-review-gate.test.ts
**Interfaces:**
- Consumes: `isValidSha256Hex`(apps/frontend/lib/studio/image-content-hash.ts 既有导出);`shotDialogueChannels`(apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts:82,画外镜判定);`StoryboardItem["videoReview"]`(Task 1)。
- Produces: `storyboardVideoReviewIssues(storyboard: Pick<StoryboardItem,"id"|"index"|"mediaRef"|"videoReview">): string[]`;`assertStoryboardVideosHumanReviewed(storyboards: Pick<StoryboardItem,"id"|"index"|"mediaRef"|"videoReview">[]): void`;`videoChecklistRequiredKeys(lines?: string): Array<keyof VideoHumanChecklist>`(画外镜(lines 通道 on===0,判据=lib/comfyui/h3/h3-shot-prompt.ts 的 shotDialogueChannels)返回六键全量,张嘴镜排除 offscreenNoTalkingMouth)。

- [x] Step 1:建真源骨架(stub 返回恒 [],assert 恒不抛,requiredKeys 恒六键)。
  - Run: `sed -n '1,40p' apps/frontend/lib/studio/storyboard-image-review-gate.ts`
  - Expected: 确认图片门文件头注释结构与本件对齐(真源声明+判据注释)。
  - 证据:已读 storyboard-image-review-gate.ts:1-84(文件头 AGPL+真源声明+判据注释+assert 文案形态),本件头注释照此对齐。
- [x] Step 2:写测试(RED)。用例:①mediaRef 非 video/无 path → [](含「仅有 pending 候选无在役」镜,AC8 不阻塞);②无 videoReview → [](存量已审,AC6);③videoReview.videoPath 与 mediaRef.path 失配 → 拦且文案含「在役视频」与镜 S 号;④contentSha256 非 64hex → 拦;⑤全符 → [];⑥assert 抛错文案列全部未审镜 S 号与「人审」指路;⑦requiredKeys:画外镜(.lines="旁白:…")含 offscreenNoTalkingMouth,张嘴镜(.lines="角色:…")不含。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/storyboard-video-review-gate.test.ts`
  - Expected: 退出码 1;失败原因=断言不符(stub 恒 [] / requiredKeys 恒六键),不是模块未找到。
  - 证据:RED 实跑:4 failed | 5 passed (9)——失败=③失配拦/④指纹拦/⑥assert 抛/⑦b张嘴镜排除(断言不符,stub 恒 [] 与 requiredKeys 恒六键所致),非模块未找到。
- [x] Step 3:实现真源(GREEN)。判据逐条=design §5;断言文案形态照 assertStoryboardImagesHumanReviewed(storyboard-image-review-gate.ts:71-83,「禁止出视频」改「在役视频未通过人审」+S 号列表)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/storyboard-video-review-gate.test.ts`
  - Expected: 退出码 0,用例 7/7 过。
  - 证据:实跑退出码 0(stdout 捕获后 echo EXIT=0),Test Files 1 passed,Tests 9 passed (9)。
- [x] Step 4:回读受影响段(判据顺序与 design §5 一致)。
  - Run: `sed -n '1,80p' apps/frontend/lib/studio/storyboard-video-review-gate.ts`
  - Expected: 五条判据顺序:非 video 镜→无记录→videoPath 失配→指纹非法→放行。
  - 证据:已回读 :1-40,头注释五条判据顺序与实现一一对应,与 design §5 一致。

## Task 3:机检执行件(TDD)

**Files:**
- Create: apps/frontend/lib/comfyui/h3/h3-video-machine-check.ts + apps/frontend/lib/comfyui/h3/h3-video-machine-check.test.ts
**Interfaces:**
- Consumes: `snapH3LengthFrames`(lib/comfyui/h3/h3-shot-prompt.ts:112);`probeMedia` 形状(electron.d.ts:577-584);`shotKeyframes.probeVideo/extract`(shot-keyframe-ipc.ts:37-86);store setter `recordVideoCandidateMachineCheck`(Task 5 先落签名或本任务先出类型、Task 5 接线——**本任务先在 store-types 出类型签名,Task 5 落实现**);`parseProjectFileUrl`(lib/upscale/project-file-url)。
- Produces: `H3VideoMachineCheck { status:"passed"|"failed"|"unchecked"; checkedAt:number; issues:string[]; frameCount?:number; frameCountEstimated?:boolean; expectedFrameCount?:number; hasAudio?:boolean; decodable?:boolean }`;`runH3VideoCandidateMachineCheck(candidateId: string, deps?: { probeMedia?: (url:string)=>Promise<{path:string;sha256:string;duration:number;streams:string[]}>; probeVideo?: (payload:{schemaVersion:1;projectId:string;videoUrl:string})=>Promise<{success:boolean;durationS?:number;frameCount?:number;frameCountEstimated?:boolean}>; extract?: (payload:{schemaVersion:1;projectId:string;videoUrl:string;relativeOutDir:string;fileStem:string;mode:{kind:"single";timestampS:number};maxWidth?:number}})=>Promise<{success:boolean;frames:{url:string}[];message?:string}> }): Promise<H3VideoMachineCheck>`。契约:永不抛错;缺省 deps=window 桥,桥缺=对应项「未检」。

- [x] Step 1:建骨架 stub(返回恒 {status:"unchecked",checkedAt,issues:[]})+ store 类型签名(production-slice 之外的类型先落 studio-store-types.ts:166 旁:`recordVideoCandidateMachineCheck: (id: string, patch: { contentSha256?: string; machineCheck: H3VideoMachineCheck }) => void`,H3VideoMachineCheck 类型从机检件 import)。
  - Run: `cd apps && npm run typecheck`
  - Expected: 退出码 0。
  - 证据:typecheck 退出码 0(studio-store-types.ts 签名+import 落;studio-store.ts:647 wiring productionSlice 出口;production-slice.ts 落零跨域 map 实现——类型先落即要求 action 在册,否则 store 构造缺方法 typecheck 红)。
- [x] Step 2:写测试(RED)。桩桥注入;store 用真 store(useStudioStore.setState 构造候选+镜)。用例:①全过(probeMedia streams 含 audio、probeVideo frameCount=snapH3LengthFrames(镜 durationTarget)、extract success)→ status:"passed",meta.contentSha256=桩 sha256,meta.machineCheck.status="passed",帧目录 media/video-review-frames/{章}/{镜}/;②帧数不符(非估算)→ status:"failed",issues 含「帧数」与期望/实得数字;③frameCountEstimated=true → 不判不过,issues 无帧数项,frameCountEstimated 落 true;④长镜(durationTarget>15.08)→ 帧数只记录不判(expectedFrameCount undefined,issues 无帧数项);⑤无音轨 → failed 含「音轨」;⑥extract 失败 → failed 含「截帧」且 decodable=false;⑦probeMedia 抛错 → status:"unchecked",issues 含「探测」,meta.contentSha256 不写;⑧候选不存在 → 返回 unchecked 且零写;⑨全 jsdom 无桥(缺省 deps)→ unchecked 不抛。机检永不过=AC4 三态。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-video-machine-check.test.ts`
  - Expected: 退出码 1;失败=断言不符(stub unchecked),非环境错。
  - 证据:实跑退出码 1;8 failed | 2 passed (10)——失败全为断言不符(stub 恒 unchecked),非环境错。
- [x] Step 3:实现(GREEN)。判定口径=design §3(一次 probeMedia 拿音轨+指纹+时长→probeVideo 帧数→extract 单帧;期望基准=镜时长 ≤15.08 时 snapH3LengthFrames(durationTarget ?? duration) 否则不判;15.08=362/24 钳位上界);落 meta 经 useStudioStore.getState().recordVideoCandidateMachineCheck(store 未接线前本任务允许先 setState 直写、Task 5 接线后换 action——两处代码留 `// Task 5 接线` 注释,Task 5 完成时必须换)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-video-machine-check.test.ts`
  - Expected: 退出码 0,9/9 过。
  - 证据:实跑退出码 0,Tests 10 passed (10)(9 用例+1 三态字面量防漂移)。store setter 本任务已接线(Step 1 类型先落连带),实现内已直接调 action,`// Task 5 接线` 注释按计划保留至 Task 5 复核时清。
- [x] Step 4:机检不过仍可审的语义确认(零代码,注释核对)。
  - Run: `rg -n "不自动驳回|仍可审" apps/frontend/lib/comfyui/h3/h3-video-machine-check.ts`
  - Expected: 命中≥1(头注释声明机检只标红不拦人审,R4)。
  - 证据:命中 :18(「机检不过不拦人审、不自动驳回(R4,只标红)」)。

## Task 4:落账真身候选先落(TDD;先改测试=RED)

**Files:**
- Modify: apps/frontend/lib/comfyui/h3/h3-shot-landing.ts、apps/frontend/lib/comfyui/h3/h3-shot-landing.test.ts
**Interfaces:**
- Produces: `landH3ShotVideo(input)` 返回候选 id、候选 `state:"pending-review"`、meta={policy,bridgeItemId,originProjectId,storyboardId,landingDurationUs,landingAudioMix};`buildH3VideoPromotionUpdates(storyboard: Pick<StoryboardItem,"outputVersion"|"audioMix"|"lines">, input: {url:string;policy:string;h3DurationUs?:number}): Partial<StoryboardItem>`(字段=改动前直落五字段逐字同源,判据真源=resolveLandingAudioMix);`landFireArchiveH3Videos` 幂等键=同 storyboardId+同 filePath 候选已存在→already-video。

- [x] Step 1:A 基线复核(design §9,先落者复核)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/chapter-voiceover.test.ts frontend/lib/comfyui/h3/h3-shot-prompt.test.ts frontend/lib/comfyui/h3/h3-shot-landing.test.ts`
  - Expected: 退出码 0(A 落地态全绿)。
  - 证据:实跑退出码 0,Test Files 3 passed,Tests 102 passed (102)。
- [x] Step 2:改 h3-shot-landing.test.ts(RED)。landing describe 断言改为:①landH3ShotVideo 后在役五字段逐字段不动(mediaRef/outputVersion/h3DurationUs/h3AudioPolicy/audioMix 改前改后 toEqual 同值)+新增一条 state:"pending-review" 候选含 meta.landingDurationUs/landingAudioMix(AC1);②resolveLandingAudioMix 用例组原样保留;③分镜不在册=null 零写保留;④landFireArchiveH3Videos:首次跑=每镜一条 pending 候选+机检桩 await(注入 deps.machineCheck 桩,签名同 Task 3 deps),二次跑=幂等 already-video 零新增(旧幂等键 mediaRef=video 已不存在);⑤新增 buildH3VideoPromotionUpdates 纯函数用例:与改动前直落期望(h3-shot-landing.test.ts:46-71 原文,git 备份件 research/backup-1201/apps/frontend/lib/comfyui/h3/h3-shot-landing.test.ts 可 diff 对照)一致——full+未设混音→h3-baked、ambient 旁白镜→mixed、已设 tts-stack→undefined、假时长守卫 normalizeH3DurationUs。注意:测试文件顶部的 landH3ShotVideo 旧字段断言整段替换,不保留双写期望。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-landing.test.ts`
  - Expected: 退出码 1;失败=实现仍写在役字段/state 仍 ready/幂等键未改——正确的 RED。
  - 证据:实跑退出码 1;11 failed | 12 passed (23)。失败原因实读:①「expected { kind: 'video' } to deeply equal { kind: 'image' }」=在役仍被写;②「expected 'ready' to be 'pending-review'」=state 未改;③「buildH3VideoPromotionUpdates is not a function」=纯函数缺失——正确 RED。
- [x] Step 3:改 h3-shot-landing.ts 实现(GREEN)。landH3ShotVideo 体=design §2.1;landFireArchiveH3Videos:幂等检查改候选对拍、landH3ShotVideo 后 `await runH3VideoCandidateMachineCheck(candidateId, deps.machineCheckDeps)`(deps 增 `machineCheckDeps?` 注入;机检函数永不抛错,无需外层 catch)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-landing.test.ts`
  - Expected: 退出码 0。
  - 证据:实跑退出码 0,Tests 23 passed (23)。(首跑 1 失败=机检桩帧数 124 与 6s 镜期望 158 不符——桩数据错非实现错,修桩后全绿。)
- [x] Step 4:回读真身(updateStoryboard 调用必须已不存在)。
  - Run: `rg -n "updateStoryboard|state: \"ready\"" apps/frontend/lib/comfyui/h3/h3-shot-landing.ts`
  - Expected: 零命中(landH3ShotVideo 内无 updateStoryboard、无 state:"ready" 新写)。
  - 证据:rg 退出码 1(零命中;曾命中 :52 注释历史提法一处,已改措辞复跑仍零命中)。
- [x] Step 5:消费器/批量回归预告(此步只记录不修:consumer 与 batch 的既有测试此时预期红——落账语义变了,Task 6/7 修)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.test.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx 2>&1 | tail -5`
  - Expected: 退出码 1;红项全部落在「落账后 mediaRef/在役字段」相关断言(若出现别的红,停下对账)。
  - 证据:实跑退出码 1;11 failed | 98 passed (109)。红项逐条实读=consumer 9(mediaRef=video 期望 5、h3DurationUs/h3AudioPolicy 落分镜 3、混音联动 1、ack 失败幂等键 1 计入)+batch 2(mediaRef=video 期望)——全落预告面,无别的红。

## Task 5:store 审 action + 剥离保护 + 机检 setter(TDD)

**Files:**
- Modify: apps/frontend/stores/studio/storyboard-slice.ts、apps/frontend/stores/studio/production-slice.ts、apps/frontend/stores/studio/studio-store-types.ts、apps/frontend/stores/studio/studio-store.ts、apps/frontend/stores/studio/studio-store.test.ts
- Verify: apps/frontend/lib/comfyui/h3/h3-video-machine-check.ts(Task 3 的 `// Task 5 接线` 注释处换 action 调用)
**Interfaces:**
- Produces:`reviewStoryboardVideo(id: string, input: { candidateId: string; status: "approved" | "rejected"; checklist: VideoHumanChecklist; reasons: string[]; evidencePath?: string }): Promise<void>`;`restoreStoryboardVideo(id: string, candidateId: string): Promise<void>`;`recordVideoCandidateMachineCheck(id: string, patch: { contentSha256?: string; machineCheck: H3VideoMachineCheck }): void`。守卫与写入顺序=design §2.2/§2.3。

- [x] Step 1:store-types 三签名 + production-slice 机检 setter + storyboard-slice 剥离(:222-227 destructure 增 `videoReview: _ignoredVideoReview`;StoryboardSliceStore 视图增 `videoCandidates: VideoCandidate[]`)+ studio-store wiring(:645 区域补 production-slice 出口;storyboard-slice 出口 :501 区域)。
  - Run: `cd apps && npm run typecheck`
  - Expected: 退出码 0(action 实现为 stub 抛「未实现」也要过类型)。
  - 证据:typecheck 退出码 0(三签名在 studio-store-types.ts;recordVideoCandidateMachineCheck 在 Task 3 已落 production-slice+studio-store.ts:648;两 stub 抛「未实现」;studio-store.ts:500-501 接 storyboard-slice 出口)。连带修:storyboard-table.test.ts 两处手搓 StoryboardSliceStore 夹具补 `videoCandidates: []`(视图加必选字段的机械波及,非 File Map 件,最小两行;已记 pitfalls)。
- [x] Step 2:写 store 测试(RED),加在 studio-store.test.ts:2652 describe 区旁。用例:①updateStoryboard 直写 videoReview 被剥离(镜像 :2711 imageReview 同款);②审通过守卫:候选非 pending-review→抛;清单适用项未全勾→抛;rejected 原因空→抛;③审通过(probeMedia 桩 sha256=候选 meta.contentSha256):候选 state 变 "ready"、meta.humanReview.status="approved";在役五字段=改动前直落期望(与 Task 4 Step 2 ⑤ 同一组数字:mediaRef=video/outputVersion+1/h3DurationUs/h3AudioPolicy=full/ambient/audioMix=h3-baked 或 mixed);videoReview 记录 contentSha256=桩值、candidateId、videoPath=mediaRef.path(AC2);④哈希不符(桩返回另一 sha)→ 抛「文件已被换」且在役零写;⑤meta 无登记指纹 → 抛「机检未完成」且在役零写;⑥驳回:候选 state="rejected"+meta.humanReview.reasons[0] 在,在役逐字段不动;⑦restoreStoryboardVideo:对 meta.humanReview.approved 且哈希相符的候选,在役写回+videoReview 重建,不要求新清单;哈希不符→抛。probeMedia 桩=(globalThis as any).window = {studioRenderer:{probeMedia: async () => ({path,sha256,duration,streams:["video","audio"]})}}。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/stores/studio/studio-store.test.ts`
  - Expected: 退出码 1;失败=action 未实现/剥离未加——正确 RED。
  - 证据:实跑退出码 1;5 failed | 65 passed (70)——失败全为「reviewStoryboardVideo 未实现」(stub 抛错);①剥离与②守卫(经 stub 抛错路径)已过。
- [x] Step 3:实现三 action(GREEN)。reviewStoryboardVideo approved 体序=design §2.2 守卫 1→4,写入=候选行直写+videoReview 直写+`get().updateStoryboard(id, buildH3VideoPromotionUpdates(...))`;rejected 体=守卫 1/3+候选行直写;restore 守卫=meta.humanReview.approved+state ready+哈希核。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/stores/studio/studio-store.test.ts`
  - Expected: 退出码 0(整文件,含既有用例零新增红)。
  - 证据:实跑退出码 0,Test Files 1 passed,Tests 70 passed (70)。实现照 design §2.2:守卫 1-4(approved)/1-3(rejected,含 pending-review 限定——「守卫 1-3」含 2);提升时长=meta.landingDurationUs(机检接口无 durationUs 字段,登记值即同文件入口实测,代码注释已注明);restore 按 checklist 沿用重建记录。
- [x] Step 4:机检件接线换 action(Task 3 遗留)。
  - Run: `rg -n "Task 5 接线" apps/frontend/lib/comfyui/h3/h3-video-machine-check.ts && cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-video-machine-check.test.ts`
  - Expected: rg 零命中(注释已清)+ 机检测试仍 0。
  - 证据:rg 退出码 1(零命中,注释已清为「落 meta 经 store 零跨域 setter」);vitest 退出码 0,Tests 10 passed (10)。机检件本就直调 action(store 在 Task 3 Step 1 已接线),此处为注释清理+复核。
- [x] Step 5:mergeStoryboardReplacement 对 videoReview 的行为锁定(零改验证)。
  - Run: `rg -n "videoReview" apps/frontend/stores/studio/studio-store-continuity-helpers.ts`
  - Expected: 零命中(视频审记录不被 merge 清除,design §1.3;若要加注释说明,只加注释不动逻辑)。
  - 证据:rg 退出码 1(零命中=merge 不触碰 videoReview);已按许可加纯注释(mergeStoryboardReplacement 头,声明 videoReview 不在作废面、失配恰为门的拦截面),逻辑零动;typecheck 复跑退出码 0。

## Task 6:收件箱消费器(TDD)

**Files:**
- Modify: apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts、apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.test.ts
**Interfaces:**
- Consumes: landH3ShotVideo(Task 4 新语义);runH3VideoCandidateMachineCheck(Task 3)。
- Produces: deps 增 `runMachineCheck?: (candidateId: string) => Promise<unknown>`(缺省=runH3VideoCandidateMachineCheck);alreadyApplied=「provider==="h3-comfyui" && meta.bridgeItemId===item.id && meta.originProjectId===projectId && meta.storyboardId===targetId && filePath 是本项目的 project-file://,不看 state」。

- [x] Step 1:改测试(RED)。用例改造:①走 defaultApplyVideoToStoryboard 真实落账的原断言(:696-704、:721-751、:778-786 附近)从「mediaRef=video」改为「新增 pending-review 候选+在役 mediaRef 不变」(AC1 消费器行);②alreadyApplied 幂等:首次消费落 pending 候选后,同 item 二次消费零重复候选(旧用例的 ready 断言扩为不看 state);③机检挂点:deps.runMachineCheck 桩记录 candidateId,消费视频后恰调一次,candidateId=按 bridgeItemId 找回的候选;④机检桩抛错不阻断消费(函数契约永不抛,此处防御性断言 processed/landed 计数不变)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.test.ts`
  - Expected: 退出码 1(失败=幂等键/机检挂点/落账语义未改)。
  - 证据:实跑退出码 1;2 failed | 58 passed (60)——失败=ack 失败幂等(writeProjectBinary 被调 2 次=alreadyApplied 未去 state 限定)+机检挂点(runMachineCheck 桩零调用);其余改造断言因 Task 4 真身已候选先落而已为真。
- [x] Step 2:实现(GREEN)。defaultApplyVideoToStoryboard 不变(真身已候选先落);alreadyApplied 去 state 判定;视频分支 applyVideoToStoryboard(:285)后按 meta.bridgeItemId===item.id 找回候选 id → `await resolved.runMachineCheck(candidateId)`;resolved 组装(:184-207)补缺省 runMachineCheck。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.test.ts`
  - Expected: 退出码 0。
  - 证据:实跑退出码 0,Tests 60 passed (60)(deps 接口增 runMachineCheck?: 缺省=runH3VideoCandidateMachineCheck;alreadyApplied 去 `state === "ready"`;落账后找回候选防御性 await 机检,try/catch 兜底)。
- [x] Step 3:回收链联动确认(不修,只跑)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx 2>&1 | tail -3`
  - Expected: 仍红且红项收敛在批量适配面(Task 7 修);若消费器相关红未消,回 Step 2。
  - 证据:实跑退出码 1;2 failed | 49 passed (51)——两红均为批量直落断言面(「远端 settings+回流带镜绑定:complete 即正门直落(mediaRef=video…)」与「1116 F2③:…仍直落」),消费器相关红已全消。

## Task 7:批量链适配 + 重掷解挡(TDD)

**Files:**
- Modify: apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts、apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx、apps/frontend/components/panels/studio/ShotProductionOverview.tsx
**Interfaces:**
- Consumes: buildH3VideoPromotionUpdates/resolveLandingAudioMix(Task 4);runH3VideoCandidateMachineCheck(Task 3);storyboardH3DispatchIssues(A);shotKeyframes.extract(electron.d.ts:594-599)。
- Produces: `planStoryboardH3VideoBatch(storyboards, videoCandidates, recipeId?)` 增返回字段 `pendingReviewShotIndexes: number[]`(判据=存在 provider h3-comfyui、state "pending-review"、meta.storyboardId 命中的候选);step 对 mediaRef.kind==="video" 的镜放行(首帧=keyframes[0]?.mediaRef?.path,否则 extract 在役 t=0,落 media/video-review-frames/{章}/{镜}/,fileStem=reh3-{镜id});reclaimShotVideo 到账=新增任意 h3-comfyui 候选或 outputVersion 增加;queue 排除 pendingReviewShotIds;发车摘要与收尾文案见 Step 1。

- [x] Step 1:改测试(RED)。新增/改造用例:①plan:pending 候选镜出 pendingReviewShotIndexes 且不进 candidates?不——candidates 仍收图镜(面不变),queue 过滤在 start:构造镜(mediaRef=image)+pending 候选 → plan.pendingReviewShotIndexes 含该镜 index、start 的 toast 含「待审」;②reclaim:pending 候选新增即判到账(60s 桩窗内零等待:recycle 桩立即命中);③step 重掷:mediaRef=video+keyframes[0] → 首帧读 keyframes[0] 路径(读桩),verifyStoryboardImageBytes 不调用(video 镜),派发门(英译缺失)仍抛;mediaRef=video 无 keyframes → extract 桩回帧 URL 后读帧;两者皆无 → 抛「缺少首帧画面」;④收尾文案:`已出片待审` 与 `视频人审` 在 toast.success 里;⑤直落机检:executeShotWorkflow 直落路(远端 settings 桩)落候选后机检桩调用一次。既有用例随签名变化同步(plan 三参调用点 :201/:1082/:1085)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx`
  - Expected: 退出码 1(签名/文案/解挡未实现)。
  - 证据:实跑退出码 1;37 failed | 18 passed (55)——失败=plan 未收 videoCandidates 参、reclaim 恒 60s 超窗(programLanding 已改落 pending 候选,镜像真实现状)、重掷 video 镜仍被硬挡、直落无机检、收尾文案旧——目标行为缺失的正确 RED。
- [x] Step 2:实现 plan+reclaim+toast(GREEN 第一段)。planStoryboardH3VideoBatch 签名与实现(design §4 行 1);start 的 pendingShotIds 过滤(queue 构造 :709 旁,与 unreviewedShotIds 同型)与摘要行;reclaimShotVideo :252-256 去 `entry.state === "ready"`(注释:待审候选也算到账,R7);收尾 :840 文案改「H3 出片完成:{done} 镜已出片待审,请走工作台『视频人审』区逐镜通过{failedLabel}」。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx 2>&1 | tail -3`
  - Expected: 计划/reclaim/文案用例转绿;step 重掷用例仍红(第二段前)。
  - 证据:实跑退出码 1;4 failed | 51 passed (55)——计划(pendingReviewShotIndexes)/reclaim(pending 即到账)/收尾文案(已出片待审+视频人审)/Win 反斜杠直落转绿;余红=直落机检+重掷解挡(第二段前,符合分段预期)。
- [x] Step 3:实现 step 解挡+直落机检(GREEN 第二段)。:464-466 判据与首帧来源(design §6);:481 字节对账加 `mediaRef.kind === "image"` 守卫;executeShotWorkflow 直落(:220-227)捕获 candidateId → `await runH3VideoCandidateMachineCheck(candidateId)`;ShotProductionOverview.tsx:206 disabled 去 kind 限定、:207-211 title 分文案。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx`
  - Expected: 退出码 0(整文件绿)。
  - 证据:实跑退出码 0,Tests 55 passed (55);typecheck 复跑退出码 0。(过程坑:vi.mock 机检件缺 videoReviewFramesDir 导出改 importOriginal 展开补齐;测试漏 programEngine 补上——均测试侧,已记 pitfalls。)
- [x] Step 4:重掷按钮面核对。
  - Run: `rg -n "mediaRef\?\.kind !== \"image\"" apps/frontend/components/panels/studio/ShotProductionOverview.tsx`
  - Expected: 零命中(disabled 不再按 kind 硬挡)。
  - 证据:rg 退出码 1(零命中;disabled 改为 `(kind==="image"||kind==="video") && path` 复合判据,title 三分支文案;首版条件含旧字面量,已重构消字面量)。

## Task 8:孤儿导入(TDD)

**Files:**
- Modify: apps/frontend/lib/comfyui/h3/h3-orphan-importer.ts、apps/frontend/lib/comfyui/h3/h3-orphan-importer.test.ts
**Interfaces:**
- Consumes: runH3VideoCandidateMachineCheck(Task 3);importH3OrphanVideos 现签名(:126-130)。

- [x] Step 1:改测试(RED)。断言导入候选 state==="pending-review"(:166 原 ready)+机检桩(注入 deps.machineCheckDeps)每导入片恰一次;幂等用例(mountedRelativePaths 对拍)原样保留。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-orphan-importer.test.ts`
  - Expected: 退出码 1(state 断言不符)。
  - 证据:实跑退出码 1;1 failed | 7 passed (8)——失败=主导入用例(state 仍 ready+机检桩零调用),幂等/坏文件名等既有用例不动全过。
- [x] Step 2:实现(GREEN)。importH3OrphanVideos 签名增可选 deps:`deps?: { machineCheckDeps?: MachineCheckDeps }`;:163 state 换 "pending-review";addVideoCandidate 后 `await runH3VideoCandidateMachineCheck(candidateId, deps?.machineCheckDeps)`(candidateId 已在局部变量)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-orphan-importer.test.ts`
  - Expected: 退出码 0。
  - 证据:实跑退出码 0,Tests 8 passed (8)。

## Task 9:审片 UI(TDD)

**Files:**
- Modify: apps/frontend/components/panels/studio/shot-compare-dialogs.tsx、apps/frontend/components/panels/studio/VisualContinuityReviewPanel.tsx、apps/frontend/components/panels/studio/WorkbenchTab.tsx
- Create: apps/frontend/components/panels/studio/video-pending-review-section.tsx + apps/frontend/components/panels/studio/video-pending-review-section.test.tsx
**Interfaces:**
- Consumes: ABVideoCompare(components/ui/ab-video-compare.tsx:138-147)、ImagePreviewModal(components/ui/media-preview-modal.tsx:31-39)、CompareOverlay(shot-compare-dialogs.tsx:24-101)、toPreviewSrc、shotKeyframes.extract、reviewStoryboardVideo/restoreStoryboardVideo(Task 5)、videoChecklistRequiredKeys(Task 2)、shotDialogueChannels(h3-shot-prompt.ts:82)。
- Produces: `VideoPendingReviewSection({ storyboards, videoCandidates, projectId?, onReviewVideo, onRestoreVideo })`;`ShotCandidateReviewDialog({ projectId?, storyboard, candidate, open, onClose, onReviewVideo, onRestoreVideo })`(candidate: VideoCandidate)。

- [x] Step 1:ShotCandidateReviewDialog 骨架+测试(RED)。用例:①在役在→ABVideoCompare 渲染(labelA「当前版(已审)」labelB「待审候选」data 属性断言);②在役不在→单源 video;③机检行渲染 status/帧数/音轨/可解码与「机检不含台词」恒显(AC12 data 属性);④清单:画外镜六项含画外项、张嘴镜五项;全勾前通过按钮 disabled;⑤驳回原因空→驳回 disabled,非空→onReviewVideo 收到 {status:"rejected", reasons:[非空]};⑥未检候选挂载时自动补跑机检(桩);⑦approved 历史候选显示「回退为在役」且点击调 onRestoreVideo。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/video-pending-review-section.test.tsx`
  - Expected: 退出码 1(组件未建——先建最小骨架再跑到断言红;若模块未找到红,先落骨架)。
  - 证据:先落双骨架(两组件导出在册、返回 null),实跑退出码 1;9 failed (9)——全为断言不符(null 壳),非模块未找到。
- [x] Step 2:实现 dialog+section(GREEN)。dialog=design §7.2;section=design §7.1(列表过滤/机检徽标/驳回行/已审历史折叠)。截帧放大=extract(single 当前播放时刻)→ ImagePreviewModal。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/video-pending-review-section.test.tsx`
  - Expected: 退出码 0。
  - 证据:实跑退出码 0,Tests 9 passed (9)。(截帧时刻=弹窗内秒数输入框缺省 0,extract 单帧进 ImagePreviewModal;ABVideoCompare 未暴露播放时刻,「当前播放时刻」以可编辑时刻输入实现,AC3 以用户亲眼为准——记入偏差。)
- [x] Step 3:面板与 WorkbenchTab 接线。VisualContinuityReviewPanel props 增四项(缺省=视频区不渲染,测试桩零波及)并在既有区块(:308 图片人审 section)旁挂 VideoPendingReviewSection;WorkbenchTab.tsx:866-872 传 useStudioStore 的 videoCandidates/reviewStoryboardVideo/restoreStoryboardVideo 与 projectId。
  - Run: `cd apps && npm run typecheck && cd .. && node apps/build/scripts/design-lint.mjs`
  - Expected: 两条退出码均 0。
  - 证据:typecheck 退出码 0(修掉测试未用常量后复跑);design-lint 退出码 0(「design-lint:1589 文件 | error 0 | warn 13」——warn 为存量,error 0)。
- [x] Step 4:面板回归。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio --reporter=dot 2>&1 | tail -4`
  - Expected: 退出码 0(该目录全部测试件绿;若既有面板用例因新 props 缺省受扰,回 Step 3 检查缺省值)。
  - 证据:实跑退出码 0,Tests 976 passed (976)(目录全量;新 props 可选缺省=既有面板用例零波及)。

## Task 10:章成片/章验收门(TDD)

**Files:**
- Modify: apps/frontend/lib/studio/chapter-auto-video.ts、apps/frontend/components/panels/studio/chapter-pipeline.ts、apps/frontend/components/panels/studio/chapter-pipeline.test.ts
**Interfaces:**
- Consumes: assertStoryboardVideosHumanReviewed(Task 2);storyboardVideoReviewIssues。
- Produces: ChapterAcceptanceCard.storyboard 增 `videoUnreviewed: number`;allGreen 增条件;summary 增「视频人审 N/M」。

- [x] Step 1:改测试(RED)。chapter-pipeline.test.ts 增:①卡构造含在役 video+videoReview 失配镜 → videoUnreviewed≥1 且 allGreen=false、summary 含「视频人审 」;②存量镜(video 无记录)→ videoUnreviewed=0、allGreen 不因此变红(AC6);③仅 pending 候选无在役镜 → videoUnreviewed=0(AC8 不阻塞)。chapter-auto-video 侧(如该件已有测试件则挂同件;没有则经 chapter-pipeline.test.ts 覆盖纯函数面+Task 11 全局检索确认挂点):assert 挂点在图片门(:223)后。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/chapter-pipeline.test.ts`
  - Expected: 退出码 1(videoUnreviewed 字段不存在)。
  - 证据:实跑退出码 1;4 failed | 17 passed (21)——新增三用例+两处既有 toEqual(补 videoUnreviewed: 0 后随实现转绿)全因字段不存在红。
- [x] Step 2:实现(GREEN)。chapter-auto-video.ts :223 后插 assertStoryboardVideosHumanReviewed(allStoryboards);chapter-pipeline.ts 卡构造(:211-217 旁)增 videoUnreviewed、类型(:154-167)、allGreen(:259-269)、summary(:274-284)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/chapter-pipeline.test.ts`
  - Expected: 退出码 0。
  - 证据:实跑退出码 0,Tests 21 passed (21)(chapter-auto-video.ts 图片门 assert 后紧跟视频门 assert,注释注明聚合口径与 U-B3;chapter-pipeline 卡构造/allGreen/summary 三处按 design §5 落)。
- [x] Step 3:成片链回归(单镜生产/chapter 相关腿)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio --reporter=dot 2>&1 | tail -4`
  - Expected: 退出码 0(lib/studio 目录全绿;存量 19 镜形态无记录→门空过,AC6)。
  - 证据:实跑退出码 0,Tests 2112 passed (2112)(lib/studio 目录全量)。

## Task 11:规范文件 + AC5 检索 + 全局门

**Files:**
- Create: .trellis/spec/frontend/storyboard-video-review-gate.md
- Verify: 全仓。

- [x] Step 1:规范文件(照 storyboard-image-review-gate.md 五节结构:单一真源/Data/Every video landing entry point/Known boundary/Testing pitfalls)。内容锚点:真源=storyboard-video-review-gate.ts 与 h3-video-machine-check.ts;唯一写入口=reviewStoryboardVideo/restoreStoryboardVideo;入口表=design §4 六行;已知边界=design §8 八条(含「机检不含台词;台词门=会话侧 11-30 役 f14 双门/f15 提升脚本,位置与用法」——AC12 要求的会话工具记载);测试坑:任何 mediaRef=video 且需到提升的夹具必须带 meta.contentSha256 与桩 probeMedia;pending-review 候选不得在夹具里冒充 ready。
  - Run: `python3 -c "import pathlib; t=pathlib.Path('.trellis/spec/frontend/storyboard-video-review-gate.md').read_text(); assert all(s in t for s in ['single source','entry point','Known boundary','Testing pitfalls','机检不含台词']), t[:200]; print('spec-ok')"`
  - Expected: 输出 spec-ok(五节锚点齐)。
  - 证据:输出 spec-ok(五节锚点齐;六入口表逐行带测试件;八条已知边界含台词门会话侧工具记载)。
- [x] Step 2:AC5 全仓检索(无旁路)。
  - Run: `rg -n "landH3ShotVideo\(" apps --glob '!*.test.*'`
  - Expected: 仅三文件命中:lib/comfyui/h3/h3-shot-landing.ts(定义+backfill 调用)、lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts、components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts——全部经候选先落真身。
  - 证据:实跑命中恰三文件:h3-shot-landing.ts:84(定义)/:262(backfill)、comfy-bridge-writeback-consumer.ts:112、use-storyboard-h3-video-batch.ts:238——全部经候选先落真身,无旁路。
- [x] Step 3:AC12 转写依赖检索。
  - Run: `rg -ni "whisper" apps/frontend --glob '!*.test.*' -l`
  - Expected: 命中(若有)仅模型目录名字符串,无转写管线调用(与 PRD 事实 6 一致;新增调用=违规即停)。
  - 证据:命中文件逐类核读:model-catalog.ts:140-157(whisper-large-v3-turbo/whisper-small 模型名与 engine 枚举)、types/tts.ts:9(engine 联合类型)、brand-mapping.ts:58(brand 正则)、music templates/hyperframes html(英文歌词词/静态页)——全为目录名/枚举/文案,零转写管线调用;本任务触碰文件零 whisper 引用。
- [x] Step 4:类型+lint+UI 门禁。
  - Run: `cd apps && npm run typecheck && npm run lint && cd .. && node apps/build/scripts/design-lint.mjs`
  - Expected: 三段退出码 0。
  - 证据:typecheck 退出码 0(lint 已过 EXIT=0 --max-warnings 0;typecheck 首跑揪出 use-task-center.test.tsx 两处手搓验收卡夹具缺 videoUnreviewed——补 `videoUnreviewed: 0` 后过,波及已记 pitfalls);lint 退出码 0;design-lint 退出码 0(error 0, warn 13 为存量)。
- [x] Step 5:定向回归腿全跑(本任务全部触碰面)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/storyboard-video-review-gate.test.ts frontend/lib/comfyui/h3/h3-video-machine-check.test.ts frontend/lib/comfyui/h3/h3-shot-landing.test.ts frontend/lib/comfyui/h3/h3-orphan-importer.test.ts frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.test.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx frontend/components/panels/studio/video-pending-review-section.test.tsx frontend/components/panels/studio/chapter-pipeline.test.ts frontend/stores/studio/studio-store.test.ts frontend/lib/studio/chapter-voiceover.test.ts frontend/lib/comfyui/h3/h3-shot-prompt.test.ts`
  - Expected: 退出码 0,零新增红(A 基线件含在列)。
  - 证据:实跑退出码 0,Tests 347 passed (347)(11 件定向腿全绿,含 A 基线件 chapter-voiceover/h3-shot-prompt)。
- [x] Step 6:AC9 记档(implement.md 本步勾选时注明):`npm run test:all` 未在本会话执行,由工作流统一轮跑;勾选 AC9 需等该轮 quality-gate-report.json ok=true 且红项与基线逐字一致。
  - 记档:`npm run test:all` 本会话**未执行**(按 Global Constraints,AC9 由工作流统一轮跑);本步勾选只代表「记档完成」,AC9 本身待工作流全量轮 quality-gate-report.json ok=true 且红项与基线逐字一致后方可勾。

## 实弹(AC10;实弹员照做;GPU 账约 2 掷×15–20 分钟)

前置:应用为桌面 dev 运行(`cd apps && npm run dev` 或既有装机联调位)、活动项目=测试项目(禁用生产存盘项目;动手前后各跑一次 apps/build/scripts/store_snapshot_guard.py 快照三道锁,盘不在=不许写存盘)。全程在 UI 操作,证据存 .trellis/tasks/archive/2026-12/12-01-video-review-gate/research/live-fire-1201/。

- [x] L1 选一镜(建议首章未出片的镜 Sxx),记录改前证据:在役字段快照(mediaRef/outputVersion/h3DurationUs/h3AudioPolicy/audioMix,UI 或分片 JSON 截图)+ 无该镜 pending 候选。存 evidence-before.json。
- [x] L2 出第一支(正常):单镜重生成视频(H3)。Expected: 完成后该镜在役字段与 L1 快照逐字段相同;工作台「视频待审」出现 1 条,机检徽标非红(帧数=期望、有音轨、可解码)。存 candidate-1.json(候选行截图含 meta.contentSha256)。
- [x] L3 出第二支(故意做废):改该镜提示词(promptOverride 或 videoDesc 换构图描述,例如把主体改为远景/换动作)后再次重掷。Expected: 新增第二条 pending 候选;在役字段仍与 L1 逐字段相同(逐字节不变=在役文件 sha256 前后一致,可用桌面桥或装机探针脚本实测,证据存 file-hash-before-after.txt)。旧候选保留(版本史完整)。
- [x] L4 审片界面驳回废片:视频待审区点开第二条,确认对比/放大/截帧可用(截帧存 frame-reject.png),驳回必填原因(如「构图漂移:主体已不成近景」)。Expected: 该候选标「已驳回」含原因;在役不变。
- [x] L5 通过好片提升:点开第一条,六适用项全勾(台词对位项按人耳或会话工具;界面明示「机检不含台词」),通过提升。Expected: 在役字段更新为新片(mediaRef=outputVersion+1/h3DurationUs/h3AudioPolicy/audioMix),分片出现 videoReview 记录(contentSha256=candidate-1.json 的登记哈希);废片候选仍停「已驳回」不进在役。
- [ ] L6 负例自证:对该镜经 updateStoryboard 通路的任一通用编辑后再核查 videoReview 未被通用写手改写(记录仍在);并在控制台无「机检未完成」红错。〔(候窗:1201 23:0x UI 实弹未做成——冒烟克隆未带 AI 模型配置,「重生成视频(H3)」停在英译(零写入零入队);画布外无其它通用编辑入口,画布路径须起引擎。替代依据=`storyboard-slice.ts:257` updateStoryboard 剥离 videoReview+`studio-store.test.ts -t videoReview` 3/3 绿+应用重启重存盘(22:57:50)后记录逐字节不变。补做窗口=下次在带 AI 模型配置的测试环境,或经用户授权在生产项目做一次受控编辑(前后快照三道锁);不阻塞归档)〕
- [x] L7 收尾:证据五件(evidence-before.json/candidate-1.json/file-hash-before-after.txt/frame-reject.png/审片记录截图)入 research/live-fire-1201/;快照守卫收尾;AC10 勾选。装机版同步骤复验=AC11(未打包前如实标 NOT PERFORMED)。

**1201 23:05 执行记录(主会话;装机版·官方冒烟克隆;读数真源 `research/live-fire-1201/README.md`)**:
- 场地与原文差异(如实):①「桌面 dev 运行+测试项目」→用 `smoke:workflow:background:project`+`MYSTUDIO_SMOKE_KEEP_CLONE=1` 留下的官方冒烟克隆当测试项目,应用=Mac 装机版(asar 21:00)后台模式;②L2/L3 的「单镜重生成视频(H3)」换成把 14:1x 引擎侧已出的两支经应用自己的回写收件箱正门送入(Mac 引擎无 H3 VAE),从落账起全是应用自己的代码路径;③首章无「未出片的镜」,选 S08(两支候选即 S08)。
- L1–L5、L7 全过,读数见 README §三;证据件名与原文略有出入(按实际落的文件:`before-state.json`/`after-state.json`/`in-service-sha-*.txt`/`l3/l4/l5/restore-*.json|txt`/`shots/01–08`)。
- **L6 未执行(保持未勾)**:克隆未带 AI 模型配置→「重生成视频(H3)」停在英译(零写入零入队);画布外无其它通用编辑入口。替代依据=`storyboard-slice.ts:257` 剥离 videoReview+`studio-store.test.ts -t videoReview` 3/3 绿+应用重启重存盘后记录逐字节不变。待下次在配好模型的环境里补一次真实通用编辑。
- 加验「回退为在役」可用(守卫过、记录重建、mediaRef 未变故版本号不加一)。

---

## Validation and Rollback Points

- 回滚点=Task 0 Step 3 快照(research/backup-1201/,16 文件);任一 Task 的定向腿修不绿且两试同败:还原该 Task 涉及文件(`rsync -a research/backup-1201/<相对路径> <原位>`),重跑基线腿确认回绿,escalate。
- 外部状态变化起点=Task 3 起(机检写 media/video-review-frames/,项目数据区);无引擎写入、无存盘直写;删除该目录即清机检帧,不影响在役。
- 用户确认点:AC3(UI 走查)与实弹节 L1–L7 需用户亲眼/亲操作;实弹需 GPU,开跑前报账。

## Execution Checkpoint Matrix

| Checkpoint | Evidence | 本计划对应 |
| --- | --- | --- |
| Pre-change | Task 0 全步 + 本计划零占位 | Task 0 |
| RED | Task 2/3/4/5/6/7/8/9/10 各 Step 标 RED 的运行记录 | 各任务 |
| GREEN | 同上各 GREEN 步退出码 0 | 各任务 |
| Per-task review | 每任务末回读步(rg/sed) | 各任务 |
| Full-scope verification | Task 11 Step 5 全腿 + typecheck + lint + design-lint + AC5/AC12 检索 | Task 11 |
| Human review | AC3 用户亲眼;实弹节;AC9 工作流轮 | 实弹 + Task 11 Step 6 |

---

## 交接注记(1201 施工员收尾)

**Task 0–11 全部完成并勾选**(每步证据行在勾选项下)。剩余工作不在编号 Task 内,移交如下:

- **实弹节 L1–L7(AC10)**:未执行——需桌面应用 dev 运行+GPU(约 2 掷×15–20 分钟)+用户亲操作(动手前后各跑一次 `apps/build/scripts/store_snapshot_guard.py` 快照三道锁);按 implement.md「用户确认点」与 prd Verification,AC3(UI 走查)同样以用户亲眼为准。AC11 装机复验未做=如实 NOT PERFORMED(打包前)。
- **AC9**:本会话未跑 `npm run test:all`(Global Constraints:工作流统一轮跑);Task 11 Step 6 已记档,勾选条件=该轮 quality-gate-report.json ok=true 且红项与基线逐字一致。
- **File Map 之外的三处最小改动**(均已核对为零行为波及,理由记 pitfalls-1201.md):storyboard-table.test.ts 两处手搓 StoryboardSliceStore 夹具补 `videoCandidates: []`(视图加必选字段的机械波及);use-task-center.test.tsx 两处手搓验收卡夹具补 `videoUnreviewed: 0`(同型);studio-store-continuity-helpers.ts mergeStoryboardReplacement 头加纯注释(Task 5 Step 5 明示许可,逻辑零动)。
- **审片弹窗一处实现偏差**:design §7.2「截帧=当前播放时刻」——ABVideoCompare 未暴露播放时刻,落为弹窗内「截帧时刻(秒)」输入框(缺省 0)+截帧放大,extract 单帧进 ImagePreviewModal;AC3 用户走查时若不满可再调。
- 全部定向腿绿:Task 11 Step 5 十一件 347 测试、panels/studio 目录 976、lib/studio 目录 2112、stores 目录 443、typecheck/lint/design-lint 三门 0 红。

## 交接注记(B 施工员 1201 复核轮)

编号 Task 0–11 在本轮开始前已完成并勾选,主体成果已提交入 main(c85844df6 feat(视频出片候选门))。本轮在 HEAD=ffe73b77b + 当前工作树复验收口,一手证据:

- **定向腿复跑全绿**:`cd apps && npx vitest run --config frontend/config/vite.config.ts`(Task 11 Step 5 同款 11 件)→ Test Files 11 passed,Tests 347 passed (347),退出码 0——完成态未被后续提交(ffe73b77b 台词通道役)打破。
- **三门复跑 0 红**:`npm run typecheck` 退出码 0;`npm run lint`(eslint --max-warnings 0)退出码 0;`node apps/build/scripts/design-lint.mjs` 退出码 0(error 0,warn 为存量)。
- **AC5 现状更正(命中三→四文件)**:`rg -n "landH3ShotVideo\(" apps --glob '!*.test.*'` 现命中四处——原三处(h3-shot-landing.ts:84 定义/:262 backfill、comfy-bridge-writeback-consumer.ts:112、use-storyboard-h3-video-batch.ts:238)之外,新增 **daoyan-video-import.ts:197**(并行役「导演台本章 p3 导入」的未提交工作树改动,Task 11 Step 2 检索时不存在)。实读 daoyan-video-import.ts:188-207:经 `landH3ShotVideo` 真身候选先落(provider h3-comfyui、policy full)+ 落账后 `await runH3VideoCandidateMachineCheck(candidateId)`,幂等按 storyboardId+filePath+contentSha256 对拍——**合规调用面,非旁路**,AC5 语义(全入口经候选先落真身)仍成立。该文件不在本任务 File Map,本轮未触碰。
- **防旁路锚点复核**:`rg -n "updateStoryboard" apps/frontend/lib/comfyui/h3/h3-shot-landing.ts` 零命中(落账真身无通用写手);`chapter-auto-video.ts:227` 视频门 assert 在图片门后挂点在册。

**剩余(与上一交接注记一致,本轮未消)**:实弹节 L1–L7(AC10)未执行、勾选保持空。工作流已安排引擎侧 runner(`.zcode/workflow-drafts/ac10-livefire.ts --legs=A,B`,进程在本轮复核时仍在跑;B 腿=同镜 S08 一支正常+一支故意做废,候选制纪律零写 store,产物落 `{道劫数据家}/three-artifacts/rootfix-1201/video-gate/candidates/b-s08-{normal,broken}-seed42.mp4`)——该 runner 只覆盖引擎出片+机检读数面;L1–L7 完整闭环(UI 候选行、L4 驳回、L5 提升、快照三道锁、用户亲眼)仍需应用桌面 dev 运行+用户亲操作(GPU 开跑前报账),非 subagent 会话可完成。AC9 本轮仍未跑 `npm run test:all`(Global Constraints:工作流统一轮);AC11 装机复验未打包前 NOT PERFORMED。

## 交接注记(B 施工员 1201 第三轮收尾复验)

编号 Task 0–11 维持完成并勾选(主体已入 main=c85844df6;评审二轮的第七入口处置与评审⑤修复仍在工作树未提交,见文末清单)。本轮全部一手复验读数(2026-12-01 13:42–13:47 本机亲跑):

- **Task 11 Step 5 定向腿(逐字原命令)**:`cd apps && npx vitest run --config frontend/config/vite.config.ts`(11 件清单同 Task 11 Step 5)→ 退出码 0,Test Files 11 passed,Tests **364 passed**(较复核轮 347 增 17=评审⑤占位行与第七入口用例)。
- **第七入口与波及腿补跑**:daoyan-video-import.test.ts + storyboard-table.test.ts + use-task-center.test.tsx → 退出码 0,3 件 78 测全过。
- **三门**:`npm run typecheck` 退出码 0;`npm run lint`(--max-warnings 0)退出码 0;`node apps/build/scripts/design-lint.mjs` 退出码 0(error 0|warn 13,warn 集中在 media-preview-modal/ab-compare/ab-video-compare 存量件)。
- **AC5**:`rg -n "landH3ShotVideo\(" apps --glob '!*.test.*'` 命中恰四文件(daoyan-video-import.ts:197、h3-shot-landing.ts:92 定义/:270 backfill、comfy-bridge-writeback-consumer.ts:112、use-storyboard-h3-video-batch.ts:238),全部经候选先落真身,无旁路。
- **AC12**:whisper 命中全为存量(TTS 对齐子系统/模型目录名);对本任务全部触碰文件(含未提交件)`rg -ni whisper` 零命中,本役零新增转写依赖。
- **锚点回读**:h3-shot-landing.ts 无 updateStoryboard/无 `state: "ready"` 新写;h3-video-machine-check.ts 无「Task 5 接线」残留;studio-store-continuity-helpers.ts videoReview 仅注释(storyboard-slice.ts:376 reviewStoryboardVideo/:491 restoreStoryboardVideo/production-slice.ts:70 recordVideoCandidateMachineCheck 在位,wiring=studio-store.ts:649);ShotProductionOverview 无旧 `mediaRef?.kind !== "image"` 字面量;spec 五节锚点 python 断言 spec-ok;Task 0 备份 16 件在位。
- **引擎侧 ac10 runner 现况(只读)**:进程在(PID 93181,12:46 起);A 腿已出片(a-s08-os-seed42.mp4 18.7MB,总耗时 802s),B 腿 b-s08-normal 段A 渲染中(日志 .tmp/rootfix-livefire/ac10.log)。

**交接注记:剩余 Task = 实弹节 L1–L7(AC10)+ AC3 用户走查 + AC9 工作流全量轮 + AC11 装机复验**,均非本 subagent 会话可完成(需桌面 dev 应用+GPU 报账+用户亲眼/亲操作/工作流统一轮),L1–L7 勾选保持空。

## 交接注记(B 施工员·续 1201 第四轮现场核实)

本轮受令「从未完成的最小 Task 起执行到全部勾好」。现场核实(2026-12-01 13:49 本机亲跑):未勾项仍只有实弹节 L1–L7;**桌面 dev 应用未在跑**(ps 无 MYStudio Electron 进程)、快照外接盘在位(`/Volumes/郑冰津/MA` 挂载中)、引擎侧 ac10 runner 仍在 B 腿(b-s08-normal 段A 轮询 900s,b-s08-broken 未开始,`/Users/zhengbingjin/Project/IP/MA/three-artifacts/rootfix-1201/video-gate/candidates/` 尚未建立;A 腿三支已落 a-s12/a-s10/a-s08-os mp4)。L1–L7 的门是任务文件自设的用户确认点(implement.md「用户确认点」节:需用户亲眼/亲操作+GPU 开跑前报账;前置=应用 dev 运行+活动项目为测试项目+前后 store_snapshot_guard 三道锁)——subagent 无用户通道、无报账确认人、活动项目是否为测试项目只有运行主人知道(误写生产存盘=禁项),故第四轮维持前三轮结论:**L1–L7 非本会话可完成,勾选保持空,已 escalate 请运行主人转用户**。本轮零代码改动、零勾选。另:**未提交的 B 面工作树改动候 commit_gate 收账**——daoyan-video-import.ts/.test.ts(第七入口候选门)、h3-shot-landing.ts/.test.ts + chapter-voiceover.ts/.test.ts(评审⑤占位行)、studio-store-continuity-helpers.ts(videoReview 注释)、components/panels/studio/index.tsx(daoyan toast 指引)、use-task-center.test.tsx(videoUnreviewed 夹具);同树另有其他在途任务的改动(ComfyCanvasStudio 两件、NativeRemotionStudioHost.tsx、useChapterAutoVideoActions.ts、arch-layer-gate-baseline.json 等),收账时勿混入。

---

## 收官四标清单(1202 归档前落档;口径=trellis-finish-work Step 2.7)

- **done**:候选门七入口+机检三态+审片区「视频待审」+章成片/验收硬门(`c85844df6`;第七入口补入库 `ab0a5a3f0`、`61cfd2e11`);独立评审二轮 READY;定向测试 12 件 377 例(1202 08:41 在待归档的树上现跑);实弹引擎侧两支+负例自证;**装机版 UI 全链 L1–L5/L7+「回退为在役」**(Mac 装机版 asar 21:00·官方冒烟克隆,生产库零写);两机存盘对齐(同哈希 `5b43a100…`);证据与文档入档;B/父归档=用户 1202 令「做完就归档」。
- **候令**:①Windows 装机版 UI 全链亲验——须坐 Windows 跟前的用户操作 L1–L7,或候 N2(CDP 评估崩渲染进程)根因查清后远程复验(prd AC11 注=NOT PERFORMED);②执行中新发现 N1/N2/N5/N6 的归属与立项(登记父任务 prd「执行中新发现」节,未擅自立项)。
- **候窗**:L6 真实通用编辑补做(见实弹节 L6 行标注)。
- **悬空未着落项:0**。
