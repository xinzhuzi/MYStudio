# 视频出片候选门 详设(1201)

Covers: R1, R2, R3, R4, R5, R6, R7, R8, R9
裁定依据:prd.md「裁定记录(1201)」U-B1(缺省开启无豁免)、U-B2(复用人审区+版本对对比)、U-B3(存量视为已审)、U-B4(机检三项,台词门不进应用)。
取证依据:research/predesign-1201.md 五项 + 本详设当日补读(行号均当日实读):h3-shot-landing.ts、h3-dispatch-gate.ts、chapter-voiceover.ts、h3-shot-prompt.ts、use-storyboard-h3-video-batch.ts、comfy-bridge-writeback-consumer.ts、storyboard-image-review-gate.ts、storyboard-slice.ts、studio-store.ts、production-slice.ts、studio-store-continuity-helpers.ts、source-snapshot.ts、studio-flow-data.ts、workflow-readiness.ts、storyboard-indexes.ts、shot-compare-dialogs.tsx、ab-video-compare.tsx、media-preview-modal.tsx、VisualContinuityReviewPanel.tsx、WorkbenchTab.tsx、ShotProductionOverview.tsx、chapter-auto-video.ts、chapter-pipeline.ts、storyboard-asset-binding.ts、electron.d.ts、studio-render-ipc.ts、shot-keyframe-ipc.ts、h3-orphan-importer.ts。

## 0. 一句话架构

落账真身 `landH3ShotVideo` 从「直写在役+台账」改为「只登记待审候选」;新状态值让所有 `state==="ready"` 读面自动排除待审候选;人审通过走唯一写入口 `reviewStoryboardVideo` 提升为在役(字段与旧直落逐字段一致,判据真源=同一个 `resolveLandingAudioMix`);机检(帧数/音轨/可解码)在登记流程内异步补齐,写入候选 meta;章成片/章验收挂结构门拦「在役视频记录与在役文件不符」。

---

## 1. 数据结构

### 1.1 候选状态:扩 `VideoCandidate.state`(types/studio-production-types.ts:60-69)

现状 `state: StoryboardState`(`"idle"|"queued"|"rendering"|"ready"|"failed"`,types/studio.ts:133)。新增专用联合:

```ts
export type VideoCandidateState = StoryboardState | "pending-review" | "rejected";
```

`VideoCandidate.state: VideoCandidateState`。不扩共享的 `StoryboardState`(分镜 state 语义零变)。不变式(**全任务的核心不变式**):

- `state === "pending-review"` ⟺ 新登记、未经人审(六入口登记唯一初值);
- `state === "ready"` ⟺ 人审通过已提升(新流程),或直落时代存量(零迁移,U-B3);
- `state === "rejected"` ⟺ 人审驳回(文件保留在盘,在役不动);
- 人审记录住在候选 `meta.humanReview`,提升同时在役侧写 `videoReview`。

消费面安全性(取证①逐组):
- **A1–A6**(`workflow-readiness.ts:196-207,409-419`、`storyboard-indexes.ts:17-37`、`studio-flow-data.ts:150-159`、`production.ts:106-113`、`workflow-parity-report.ts:424`):都判 `state === "ready"`——待审/驳回候选自动不算就绪,不进剪辑源选择、不进集拼、不算选中候选就绪数。**这正是想要的**:未经人审的片到不了用户看的位置。零改。
- **A7**(`comfy-bridge-writeback-consumer.ts:243-247` 收件箱幂等):`entry.state === "ready"` 判据失配=重复落账——改为「该 bridgeItemId 的候选存在即算已应用,不看 state」(见 §4 行 4)。
- **A8**(`use-storyboard-h3-video-batch.ts:249-253` 批量到账):去掉 `state==="ready"` 限定,认任意新增 h3 候选(R7,见 §4 行 1)。
- **A9**(`studio-store.ts:600,615-619,638` 写侧):`addVideoCandidate` 判 `state==="ready" || filePath` → 待审候选有 filePath,mediaTask 照常收口为 success(文件真实存在,语义正确),**零改**;`updateVideoCandidate` 提升路径不经它(新审 action 直写候选行,避免 :619 的候选 outputVersion 自增搅动),机检落 meta 走新增的零侧效 setter(§3.3)。
- **B1**(`projection-storyboard.ts:102`):非 failed 一律 active,新状态值无害,零改。
- **B2**(`source-snapshot.ts:51-62` 编辑源快照哈希):候选行的 state/filePath 在哈希里,新增待审候选=哈希变化=编辑项目「源已变」重算。**表态:接受重算**——源集真的多了一支可用视频,重算语义正确,不做排除特例。
- **B3/C1–C4**:`storyboard-adapter.ts:500-516` 经 A3 过滤后只看 filePath(待审候选被 A3 挡住,不进视觉源);C1(`shot-compare-dialogs.tsx:214-226` 版本史不看 state)待审候选会出现在「当前 vs 上一版」历史里——接受(它本来就是一版产物,用户主动点开才可见);其余透传/存储面零改。`studio-flow-data.ts:43` `state: VideoCandidate["state"]` 用索引类型,扩联合自动跟随,`tsc` 兜底。

### 1.2 候选 meta 键约定(VideoCandidate.meta 是 Record&lt;string,unknown&gt;,键定义在实现件注释里)

| 键 | 写入者 | 内容 |
| --- | --- | --- |
| `policy` / `bridgeItemId` / `originProjectId` / `storyboardId` | 既有 | 不变 |
| `landingDurationUs?: number` | landH3ShotVideo | 登记时入口探测所得微秒时长(原 input.h3DurationUs 原样入档) |
| `landingAudioMix?: "h3-baked"\|"mixed"` | landH3ShotVideo | 登记时 `resolveLandingAudioMix(storyboard, policy)` 快照(审计用;提升时重算,见 §2) |
| `contentSha256?: string` | 机检 | 登记流程内 probeMedia 实测的全文件 SHA-256(64 hex);提升对账基准 |
| `machineCheck?: H3VideoMachineCheck` | 机检 | `{status:"passed"\|"failed"\|"unchecked", checkedAt:number, issues:string[], frameCount?, frameCountEstimated?, expectedFrameCount?, hasAudio?, decodable?}` |
| `humanReview?: {status:"approved"\|"rejected", reviewedAt:number, reasons:string[], checklist:VideoHumanChecklist}` | 审 action | 人审落档(候选侧) |

### 1.3 在役侧人审记录:StoryboardVideoReview(types/studio-storyboard-types.ts,镜像 StoryboardImageReview :135-145)

```ts
export interface VideoHumanChecklist {
  /** 画外镜无人张嘴(仅画外镜显示/必勾;张嘴镜本项不适用) */
  offscreenNoTalkingMouth: boolean;
  peopleCountCorrect: boolean;
  handsNormal: boolean;
  propsCountCorrect: boolean;
  noFakeText: boolean;
  /** 台词对位(人耳/会话侧工具承担;机检不含台词,R9) */
  dialogueAligned: boolean;
}

export interface StoryboardVideoReview {
  status: "approved";
  reviewedAt: number;
  /** 提升时刻在役文件 SHA-256(=候选登记哈希,提升前重核,AC2) */
  contentSha256: string;
  /** 提升来源候选与文件 URL(在役 mediaRef.path 与其不符=在役被换,门拦) */
  candidateId: string;
  videoPath: string;
  checklist: VideoHumanChecklist;
  evidencePath?: string;
}
```

`StoryboardItem.videoReview?: StoryboardVideoReview`(types/studio-storyboard-types.ts:275 `imageReview` 旁)。要点:

- **status 只有 "approved"**:驳回落在候选上(标 `rejected`),在役侧永远只会被「通过提升」或「回退已审版」写入——驳回不改在役(R2)。
- **无记录=已审**(U-B3/AC6):只有本任务落地前落账的存量在役视频没有记录;新流程提升必写记录。存量首章 19 镜零迁移。
- `videoReview` **不进** `storyboardSourceFingerprint` 白名单(`studio-store-continuity-helpers.ts:133-153` 本就不含 imageReview/visualReview)——写它不标脏镜、不动来源指纹,与 h3DescEn 先例(types/studio-storyboard-types.ts:209)同款。
- `updateStoryboard` 剥离 `videoReview`(storyboard-slice.ts:222-227 的 destructure 增加 `videoReview: _ignoredVideoReview`),与 imageReview/visualReview 同款保护(AC2)。
- `mergeStoryboardReplacement`(`studio-store-continuity-helpers.ts:47-111`)**不动 videoReview**(不像 imageReview 在 visualInputChanged 时清除):mediaRef 被旁路改写时记录仍在,记录里的 `videoPath` 与在役 `mediaRef.path` 失配恰好成为门的拦截面(§5);正常提升路径 mediaRef 与记录同次写入,恒一致。

---

## 2. 落账真身改造与提升(h3-shot-landing.ts + store action)

### 2.1 landH3ShotVideo → 只登记候选(R1;三调用点零改签名)

现体(h3-shot-landing.ts:53-93)对 `updateStoryboard` 写 mediaRef/outputVersion/h3DurationUs/h3AudioPolicy/audioMix 五字段 + `addVideoCandidate(state:"ready")`。改为:

```ts
export function landH3ShotVideo(input: LandH3ShotVideoInput): string | null {
  // 分镜不在 store=返回 null 零写(照消费器静默口径,不变)
  // 候选号防撞逻辑不变(h3-{镜id}-{该 track 现有 h3 候选数+1})
  store.addVideoCandidate({
    id: candidateId, trackId, provider: "h3-comfyui", filePath: input.url,
    meta: { policy, bridgeItemId, originProjectId, storyboardId,
            landingDurationUs: input.h3DurationUs,
            landingAudioMix: resolveLandingAudioMix(storyboard, input.policy) },
    state: "pending-review",          // ← 核心变化:待审,在役字段零写
    createdAt: Date.now(),
  });
  return candidateId;
}
```

`updateStoryboard` 调用整段删除。返回值仍为候选 id(直落/回填路径拿去跑机检)。**提升写形状抽成纯函数**供审 action 复用,保证「提升=今天直落逐字段一致」(AC2,对照改动前 h3-shot-landing.test.ts:46-71 的期望):

```ts
/** 提升写形状(= 1201 前直落在 updateStoryboard 里的五字段,逐字同源):
 *  audioMix 判据真源=resolveLandingAudioMix(A 同源,提升时刻现算)。 */
export function buildH3VideoPromotionUpdates(
  storyboard: Pick<StoryboardItem, "outputVersion" | "audioMix" | "lines">,
  input: { url: string; policy: string; h3DurationUs?: number },
): Partial<StoryboardItem> {
  return {
    mediaRef: { kind: "video", path: input.url },
    outputVersion: (storyboard.outputVersion ?? 0) + 1,
    h3DurationUs: normalizeH3DurationUs(input.h3DurationUs),
    h3AudioPolicy: input.policy === "full" ? "full" : "ambient",
    ...(resolveLandingAudioMix(storyboard, input.policy)
      ? { audioMix: resolveLandingAudioMix(storyboard, input.policy) }
      : {}),
  };
}
```

audioMix 用**提升时刻重算**而非登记快照:与 A 的口径注释一致(h3-shot-landing.ts:33-38「用户已设任意值不覆写」按提升当时状态判),快照仅作审计对照。h3DurationUs 取候选 `meta.machineCheck.durationUs ?? meta.landingDurationUs`(机检实测优先,归一守卫不变)。

### 2.2 审 action:reviewStoryboardVideo / restoreStoryboardVideo(R2;storyboard-slice.ts,镜像 reviewStoryboardImage :301-342)

`reviewStoryboardVideo(id, input)`:

```ts
input: {
  candidateId: string;
  status: "approved" | "rejected";
  checklist: VideoHumanChecklist;      // approved 时六适用项全 true 才放行
  reasons: string[];                    // rejected 必填非空
  evidencePath?: string;
}
```

守卫序列(approved 分支):
1. 分镜/候选在册;`candidate.meta?.storyboardId === id` 且 `provider === "h3-comfyui"` 且 `filePath` 在;
2. `candidate.state === "pending-review"`(重复提升/已驳回的候选再提=报错,幂等自护);
3. 清单:适用项全勾(「画外镜无人张嘴」按 `shotDialogueChannels(shot.lines).on === 0` 判适用,同 UI 显示规则);rejected 时 reasons 非空;
4. 内容对账:`window.studioRenderer?.probeMedia(filePath)` 实测 sha256,与 `candidate.meta.contentSha256` 比对——**meta 无登记指纹=拒绝提升**(机检未完成,提示先完成机检;桥不可用=拒绝,fail-closed,错误文案明说仅桌面应用可用);不符=「文件内容与登记时不一致(文件已被换),拒绝提升」(AC2);
5. 写三处(单 action 内三步 set):候选行 `state:"ready"` + `meta.humanReview`;在役侧先直写 `videoReview` 记录;再调 `get().updateStoryboard(id, buildH3VideoPromotionUpdates(...))`——借既有 merge(freshWrite→outputVersion+1/stale 重置/visualReview 置 pending)与 rebuildTracks,与旧直落完全同轨。

rejected 分支:守卫 1–3(原因必填)后仅写候选行 `state:"rejected"` + `meta.humanReview`,在役零写。

`restoreStoryboardVideo(id, candidateId)`(转移表第 7 行「回退到上一已审版」):守卫=候选 `meta.humanReview?.status === "approved"` 且 `state === "ready"` 且现测 sha256 与 `meta.contentSha256` 相符;写 `buildH3VideoPromotionUpdates` + 以该候选原 humanReview 重建 `videoReview` 记录(checklist 沿用,**不要求重新人审**)。回退不删新候选(版本史完整)。

### 2.3 机检落账 setter:recordVideoCandidateMachineCheck(production-slice.ts,零跨域 setter 先例 :30-62)

`recordVideoCandidateMachineCheck(id, patch: { contentSha256?: string; machineCheck: H3VideoMachineCheck }): void`——只 map videoCandidates,不碰 mediaTask/outputVersion(避开 studio-store.ts:626-642 的任务搅动)。类型进 studio-store-types.ts:165 旁,wiring 在 studio-store.ts:645 区域。

---

## 3. 机检(R4/U-B4;取证③按案 1 最小改动面,零主进程改动)

新件 `apps/frontend/lib/comfyui/h3/h3-video-machine-check.ts`:

```ts
export interface H3VideoMachineCheck { /* §1.2 形状 */ }

/** 永不抛错(内部全捕获);返回检查结果并经 recordVideoCandidateMachineCheck 落候选 meta。
 *  deps 全可选注入(测试桩);缺省走 window.studioRenderer.probeMedia / window.shotKeyframes。 */
export async function runH3VideoCandidateMachineCheck(
  candidateId: string,
  deps: MachineCheckDeps = {},
): Promise<H3VideoMachineCheck>
```

取数三路(全部现成接口,electron.d.ts:576-599,零改主进程——取证③案 1):

1. **音轨+指纹+时长**:`probeMedia(filePath)` 一次拿全(studio-render-ipc.ts:30-49:`streams` 是 codec_type 串,音轨判 `streams.includes("audio")`;`sha256` 是全文件哈希,作登记指纹;`duration` 备用)。
2. **实物帧数**:`shotKeyframes.probeVideo`(shot-keyframe-ipc.ts:154-189,返回 `frameCount`/`frameCountEstimated`)。期望基准 `snapH3LengthFrames(storyboard.durationTarget ?? duration)`(h3-shot-prompt.ts:112-117,钳位 [124,362])。**口径**:镜时长 ≤ 15.08s(i2v 族,与 autoRecipeForStoryboards use-storyboard-h3-video-batch.ts:597-599 的 >15s 转 multiseg 同界)才判不符;超钳位的长镜(multiseg)期望未知,只记录实得帧数不判不过(如实标「基准超钳位,仅记录」——不硬造第二套基准)。`frameCountEstimated=true` 如实标「估算」,不判不过(取证③:103 行口径)。
3. **可解码代理**:`shotKeyframes.extract(mode:{kind:"single",timestampS:0}, maxWidth 256)`(shot-keyframe-ipc.ts:223-311,抽帧成功=解码链路通);帧落 `media/video-review-frames/{章}/{镜}/`、fileStem=候选 id(安全段校验 :197 兼容;该目录不命中孤儿扫描的 `{章}/{镜}/h3/` 三段形状,h3-orphan-importer.ts:40-45 不会误收)。产物帧兼作审片列表缩略图。

判定汇总:`issues` 非空 → `status:"failed"`;探测不可用(桥缺/IPC 抛)→ 对应项如实进 issues 并标 `status:"unchecked"`(不判过,R4);全过 → `"passed"`。**机检不过不拦人审、不自动驳回**(R4);机检结果只影响 UI 红标与提升前「登记指纹在位」守卫(§2.2 守卫 4)。

挂点:六个入口登记后即 `await runH3VideoCandidateMachineCheck(candidateId)`(§4 各行);审片 UI 打开未检候选时自动补跑一次(消费器半途崩溃的自愈路)。

---

## 4. 入口覆盖表(R5/AC5 逐行;每行一个测试落点)

| # | 入口 | 位置 | 改造 | 测试 |
| --- | --- | --- | --- | --- |
| 1 | 批量出片 | `use-storyboard-h3-video-batch.ts` start:661-846 → step:449-576 → `executeShotWorkflow` 直落 :218-229 | 直落经 2.1 真身自动候选先落;直落后 `await runH3VideoCandidateMachineCheck(candidateId)`;`reclaimShotVideo`:252-256 去 `state==="ready"` 限定;`planStoryboardH3VideoBatch` 增 `videoCandidates` 参出 `pendingReviewShotIndexes`(待审镜不重复入队);收尾 toast :840 改「N 镜已出片待审,请走工作台『视频人审』区逐镜通过」;发车摘要增待审镜列示 | use-storyboard-h3-video-batch.test.tsx |
| 2 | 单镜重生成(含重掷) | `runStoryboardH3ShotVideo`:606-631 → 同一 step | 同真身;**重掷解挡**见 §6 | 同上 |
| 3 | 远端直落 | `executeShotWorkflow` persistOnComplete 分支 :218-229 | 即行 1 的同一函数;候选先落+机检 | 同上 |
| 4 | 收件箱回收 | `comfy-bridge-writeback-consumer.ts` defaultApplyVideoToStoryboard :99-116 + alreadyApplied :243-247 | 真身改造自动候选先落;幂等键改「该 bridgeItemId+originProjectId+storyboardId+项目内 filePath 的候选存在(任意 state)即已应用」;落账后按 bridgeItemId 找回候选 id `await runH3VideoCandidateMachineCheck`;deps 增可选 `runMachineCheck`(测试桩) | comfy-bridge-writeback-consumer.test.ts |
| 5 | 存量配对挂载 | `h3-shot-landing.ts` landFireArchiveH3Videos:203-246 | 走 2.1 真身(自动候选先落)+机检;**幂等键必须改**:原判据 `mediaRef.kind==="video"`(:216)在候选先落下恒 false,二次跑会重复登记——改为「已存在 `meta.storyboardId===shotId && filePath===pair.url` 的候选即 skip(状态 already-video)」 | h3-shot-landing.test.ts |
| 6 | 孤儿导入 | `h3-orphan-importer.ts` importH3OrphanVideos:126-176 | `state:"ready"` → `"pending-review"`(:163)+ 机检 await;幂等键 mountedRelativePaths 不看 state(:57-67)天然兼容 | h3-orphan-importer.test.ts |

AC5 的全仓检索步骤:`rg -n "landH3ShotVideo\(" apps --glob '!*.test.*'` 期望仅三文件(landing 定义+backfill、consumer、batch 直落)且全部经候选先落真身,无旁路。

**R6 在覆盖表的落法**:行 5(存量回流域)走候选先落——已挂载的首章 19 镜不受影响(幂等键改为按候选 filePath 对拍,已挂载的照旧 skip);若未来在恢复的空项目上重跑,产物以待审候选在档、人审通过才在役——R1 的机械规则(所有 landH3ShotVideo 调用点同一真身)与 R6「存量零迁移、19 镜不因本任务变红」同时成立(存量在役视频无记录=已审,§1.3)。

---

## 5. 门判据真源(R8;新件 apps/frontend/lib/studio/storyboard-video-review-gate.ts,照 storyboard-image-review-gate.ts 结构)

```ts
/** 结构门(同步;非空 issues=拦)。无在役视频不属本门;无记录=存量已审(U-B3)。 */
export function storyboardVideoReviewIssues(
  storyboard: Pick<StoryboardItem, "id" | "index" | "mediaRef" | "videoReview">,
): string[]
// 判据:
//   mediaRef.kind !== "video" || !path → [](无在役,含「仅有待审候选」的镜——AC8 不阻塞)
//   videoReview 缺 → [](存量视为已审,R6/AC6)
//   videoReview.videoPath !== mediaRef.path → 拦(在役文件与记录不符=在役被换=未审;
//       这是对 bindStoryboardMedia 等旁路写手与未来新入口漏调的兜底检测面)
//   !isValidSha256Hex(contentSha256) → 拦(记录缺指纹,须重新人审;复用 image-content-hash)

/** 章级断言(Remotion prepareChapterMedia 用;列全部未审镜 S 号,与图片门同文案形态)。 */
export function assertStoryboardVideosHumanReviewed(storyboards): void
```

设计取舍:与图片门不同,**不在导出前做全量字节重算**(视频是百 MB 级,prepareChapterMedia 无现成读盘点;记为已知边界 §8)。同步可判的「在役被换」= videoPath 失配——同路径覆写文件拦不住,由「提升前哈希重核」+「候选登记指纹」链路把守。

挂点:
- 章成片 `chapter-auto-video.ts:223`(`assertStoryboardImagesHumanReviewed(allStoryboards)` 旁,整章聚合同口径):紧随其后调 `assertStoryboardVideosHumanReviewed(allStoryboards)`。
- 章验收 `chapter-pipeline.ts`:`buildChapterAcceptanceCard`(:199-252)增 `storyboard.videoUnreviewed = shots.filter(shot => storyboardVideoReviewIssues(shot).length > 0).length`(类型 ChapterAcceptanceCard :154-167 同步);`chapterAcceptanceAllGreen`(:259-269)增 `card.storyboard.videoUnreviewed === 0`;`chapterAcceptanceSummary`(:274-284)增 `视频人审 ${totalShots - videoUnreviewed}/${totalShots}` 行。存量 19 镜无记录 → videoUnreviewed=0,全绿不受影响(AC6)。

---

## 6. 重掷解挡(取证⑤;PRD 转移表第 5 行)

现状:单镜按钮 disabled(ShotProductionOverview.tsx:206 `mediaRef?.kind !== "image"`)、step 开头硬挡(use-storyboard-h3-video-batch.ts:464-466)、批量 plan 只收图镜(:108)。解挡方案:

- **step 判据**:`mediaRef.kind === "image"` 或 `mediaRef.kind === "video" && path` 均可入;首帧来源取:
  1. `storyboard.keyframes[0]?.mediaRef?.path` 在 → 用它(I1 镜像规则 storyboard-slice.ts:416-426 保证 video 镜的关键帧操作不回写 mediaRef——keyframes[0] 是现成的最新定稿图;语义=按定稿图重锚,治构图漂移);
  2. 否则对在役视频 `shotKeyframes.extract(single t=0)` 截首帧落 `media/video-review-frames/{章}/{镜}/`(现成通路,取证③)→ 读该帧 b64(语义=续改上一版);
  3. 两处皆空才抛「缺少首帧画面」。
- **图片门与字节对账**:视频镜 `storyboardImageReviewIssues` 返回 [](storyboard-image-review-gate.ts:21 mediaRef 非 image 不属本门)——重掷不重新要求图片人审;`verifyStoryboardImageBytes`(storyboard-image-review-gate.ts:49-67)对 video 镜会踩 `imageReview!` 空引用,必须按 `mediaRef.kind === "image"` 守卫跳过(已知边界 §8:重掷首帧不经图片人审,产物仍有视频人审硬门把着)。
- **派发门不变**:`ensureShotH3DescEn` + `storyboardH3DispatchIssues`(use-storyboard-h3-video-batch.ts:486-488,A 的接口)对重掷同样生效。
- **按钮**:ShotProductionOverview.tsx:206-211 去 `kind !== "image"` 限定,title 分文案(视频镜:「重掷将生成新待审候选;在役片保持不动,人审通过后才替换」)。
- **批量不重出**:plan 只收图镜的现状保持;视频镜(在役)由 alreadyVideoCount 幂等跳过;「mediaRef 仍是图但有 pending 候选」的镜由 `pendingReviewShotIndexes` 挡(§4 行 1)。重掷走单镜 force——不进批量账,R7 口径不受影响。

---

## 7. UI 规格(R3/U-B2;AC3 以用户亲眼为准)

### 7.1 VisualContinuityReviewPanel 增「视频待审」区

props 增:`videoCandidates: VideoCandidate[]`、`onReviewVideo`(=store 审 action)、`onRestoreVideo`(回退)、`projectId?: string`(截帧桥要)。WorkbenchTab.tsx:866-872 同排 wiring(useStudioStore selector 取 videoCandidates 与两个 action,照 reviewStoryboardImage :871 同款)。

新子件 `video-pending-review-section.tsx`(面板内嵌,aria-label="视频待审"):
- **列表**:本章 `provider==="h3-comfyui" && state==="pending-review" && meta.storyboardId` 命中的候选,按镜 index 升序;每行=S 号+机检徽标(过=绿「机检过」/不过=红「机检未过 N 项」/未检=灰「未检」)+「审片」按钮;面板无待审时显示「视频待审 0」不占版面。
- **已审历史折叠列表**:`meta.humanReview?.status==="approved"` 的候选列后,行尾「回退为在役」按钮(调 onRestoreVideo)。
- **驳回行**:`state==="rejected"` 候选显示驳回原因(`meta.humanReview.reasons[0]`)。

### 7.2 审片弹窗 ShotCandidateReviewDialog(shot-compare-dialogs.tsx 新导出,复用 CompareOverlay/ABVideoCompare)

- **对比**:在役在(`storyboardHasVideo`)→ `ABVideoCompare` urlA=在役(labelA「当前版(已审)」)/ urlB=候选(labelB「待审候选」),probeVideo 桥注入照 ShotVideoCompareDialog:175-193 同款;在役不在(首支出片)→ 单源 `<video controls>` 全宽。**放大**:ABVideoCompare 支持逐时点滑帘对比;「截帧放大」按钮=当前播放时刻 `shotKeyframes.extract(single)` → 抽出的帧进 `ImagePreviewModal`(滚轮缩放 1–4×/拖拽,media-preview-modal.tsx:31-43)——看不清就能放大。
- **机检行**:帧数 `实得/期望`(估算标「估」)、音轨有无、可解码;**旁注恒显「机检不含台词(台词对位请人耳听或用会话侧工具)」**(R9/AC12)。
- **清单六项**(checkbox):「画外镜无人张嘴」仅当 `shotDialogueChannels(shot.lines).on === 0` 显示且必勾(h3-shot-prompt.ts:82-85 判据源);其余五项恒显;「台词对位」项旁同样标机检不含。
- **按钮**:通过提升(适用项全勾才 enable)→ `onReviewVideo({status:"approved", checklist, reasons:[]})`;驳回(原因 Textarea 非空才 enable)→ `onReviewVideo({status:"rejected", reasons:[...]})`。
- 机检未检的候选打开弹窗时自动补跑一次机检(§3 自愈)。

### 7.3 不改的面

`ShotVideoCompareDialog` 原样保留(版本史对比,不承担审片);图片人审区原样;「一键全过」不做(PRD 范围外)。

---

## 8. 已知边界(规范文件同步收录)

1. 机检三项不含台词(R9);台词门=会话侧工具,规范文件写其位置与用法(11-30 役 f14 双门/f15 提升脚本,应用代码零转写调用,AC12 全仓检索 `whisper|asr` 转写管线仍为零)。
2. 机检不过(帧数不符/无音轨/截帧失败)不自动驳回,仅标红;人审仍可提升(守卫只有清单+指纹)。
3. 帧数基准对 >15.08s 长镜(multiseg)不判,只记录(§3)。
4. 可解码=单帧截帧成功这一代理,非全片逐帧解码;容器元数据健康但像素流损坏的极端情形靠人审兜底。
5. 导出前不做在役视频字节重算(§5);同路径覆写在役文件拦不住(提升链路的哈希重核把守登记→提升窗口)。
6. 重掷首帧(keyframes[0] 或视频截帧)不经图片人审——该镜历史已过图门,产物有视频人审硬门;`verifyStoryboardImageBytes` 对 video 镜跳过(§6)。
7. 引擎侧零门不变(取证④):human-review-gate.js 只对账图片人审位,视频输入 MyShot 不拦;门只在应用落账侧。改画布直开工作流绕过应用批量账的手动路径,产物经收件箱回收仍进候选门(行 4 覆盖),但批量失败清单不统计它(R7 口径边界,与现状一致)。
8. 桌面应用外(jsdom/无桥)机检恒「未检」、提升 fail-closed 拒绝——测试注入桩桥;真实桌面环境 probeMedia/shotKeyframes 恒在(electron.d.ts:576-599)。

---

## 9. 与子任务 A 的共用件协调

| 共用件 | A 落下的接口 | B 的用法 | 冲突面 |
| --- | --- | --- | --- |
| `h3-shot-landing.ts` | `resolveLandingAudioMix`(:39-47,1201 按通道分档真源) | 提升写形状 `buildH3VideoPromotionUpdates` 直接调它(§2.1),登记快照同源 | B 不改其签名;landH3ShotVideo 改造保留其调用 |
| `use-storyboard-h3-video-batch.ts` | step 内 A 的派发门接线(:486-488) | 重掷解挡只动首帧判据(:464-466)与字节对账守卫(:481),派发门/图片门/组装链零动 | 后落者复核:改完跑 `npx vitest run ... use-storyboard-h3-video-batch.test.tsx` 全绿 |
| `h3-dispatch-gate.ts` | `storyboardH3DispatchIssues` | 重掷路径原样调用,不改判据 | 无 |
| `chapter-voiceover.ts` | `splitStoryboardSpeechLine`/`shotDialogueChannels`(h3-shot-prompt.ts:82-85 计数源) | 清单「画外镜」适用判定用 `shotDialogueChannels(shot.lines).on === 0`,单一判定源同 A | 无 |

先落者先提交、后落者复核(PRD Notes):B 在 Task 7 动 batch 文件前先跑一次 A 的定向腿基线,改后再跑,只允许本任务新增红。

---

## 10. 兼容与回滚

**兼容**:
- 存量 19 镜在役视频:无 videoReview=已审,章成片/章验收零变红(AC6);存量候选 state="ready" 零迁移,直落时代语义=已审(§1.1 不变式)。
- 新字段/新状态对旧代码:videoReview 是分镜未知字段(分片透传无害);pending-review/rejected 候选在旧代码里非 ready → 不进就绪面,安全降级为「看不见的新候选」。
- `videoCandidates` 分片(`studio-workflow-shards.ts:113-119`)与备份/清单面(取证①D 组)按 Record 透传,零迁移。
- R7 续跑/失败清单口径不变:failedShotIds/doneShotIds 语义零动,只有收尾文案与 plan 摘要增列。

**回滚**(实施在未提交工作区,不用 git 写操作):
- 动手前对 16 个 Modify 文件做一次快照清单(prd/implement 的 File Map 即清单;`git status --porcelain` 留档进 research/)。
- 任一 Task 验证失败不可就地修复时:按 File Map 反向还原该 Task 涉及文件到任务前状态(备份=Task 0 的 `cp -p` 快照目录 `research/backup-1201/`,逐 Task 增量),重跑该 Task 的定向腿确认回到基线。
- 外部状态变化面:机检抽帧写 `media/video-review-frames/`(项目数据区,可整目录删,不影响存盘锁);无引擎/引擎家写入;无存盘(store)直写。

**AC9 处理**:全量门 `cd apps && npm run test:all` 不在本任务实施会话跑(工作流统一跑);implement.md 只排定向腿+typecheck+lint+design-lint,AC9 勾选留待工作流全量轮,红项按「与改动前基线逐字一致」原则记档。
