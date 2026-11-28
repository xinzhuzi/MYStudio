# MYStudio 当前工作流：从分镜到最终视频的完整链路

本文是当前项目的“解释 + 操作”文档，说明用户在工作流页面中从准备项目，到得到最终 MP4 的每一步做什么、数据如何流动、什么条件满足后才能进入下一步，以及 Remotion 在哪一层真正参与渲染。

> 当前实现（2026-07-30）：正式视频链唯一使用 Remotion。AI 只生成并审核物料；Remotion 负责 `StoryboardShot` 单镜视频、原生 Studio 章节编辑和 `ChapterVideo` 章节成片。FFmpeg 可供 video-use / HyperFrames 的媒体辅助使用，并在用户显式允许 `derivedInputPolicy` 时生成可追溯派生输入；它不是正式 renderer、章节 concat、loudnorm 或失败回退。`ffprobe` 用于只读探针。旧迁移草稿/轨道数据只作为迁移保护数据，不再是正常流程输入。

> 外部视频 Skill 的接入边界（2026-08-08）：`video-use` 与 `HyperFrames` 每章默认启用且是必需门禁。它们不改变 Remotion 唯一正式 renderer：video-use 在 `StoryboardShot` 之后、章节工程确认前，消费本地 TTS/MLX 对齐结果并产出完整 EDL、字幕时间、调色、preview 和 self-eval；用户确认后由 adapter 交接到 `editable-edl` 或高级 `flat-shot-mp4`。HyperFrames 只在时间线确定后、Remotion 正式渲染前生成经过校验的动效/字幕 overlay 或 `no-op` artifact；overlay slot/window 必须携带稳定 `cueId`，字幕归属按 cue identity 精确匹配，不得按文本或时间重叠猜测。`Seedance Prompt Skill` 本轮暂缓，不参与章节 readiness。三者都不是第二个正式 renderer，FFmpeg/ffprobe 仍由 MYStudio 统一预检和复用，不为 Skill 重复下载。完整职责、Python 安装边界和回滚规则见[四个视频 Skill 与 MYStudio融合研究](../融合/参考/四个视频Skill与MYStudio融合研究.md)。

## 当前权威链路

```text
项目创建/打开
  -> 项目级 Remotion workspace（幂等，不安装/不 bundle/不渲染）
  -> 当前章分镜表 + 每镜视频配置（动态 M）
  -> AI 物料审核与首章逐镜人工通过
  -> StoryboardItem.ttsSpokenText
  -> managed Python TTS WAV + shot-scoped audio binding
  -> Remotion StoryboardShot jobs（每镜一个）
  -> current shot MP4 + evidence（revision/input/bundle/SHA）
  -> MLX 0.4.1 原文强制对齐（word/character + sentence cues）
  -> video-use 完整 EDL / 字幕时间 / 调色 / preview / self-eval
  -> 用户确认（revision acceptance）
  -> editable-edl（默认）或 clean flat-shot-mp4（高级）
  -> HyperFrames overlay/no-op（每个 overlay slot/window 携带稳定 cueId，禁止按时间重叠猜测字幕归属）
  -> 原生 Remotion Studio（单项目、单章节、loopback 动态端口）
  -> Studio 受控回写 EditingProjectV1 / TimelineRenderPlan
  -> Remotion ChapterVideo job（同章全部 current shot）
  -> current chapter MP4 + evidence
  -> final-output-qc（只读，不修改 MP4）
```

MYStudio 只有一套共享 Remotion bundle；项目、章节和分镜数量只是 `inputProps` 与 workspace manifest 的数据实例，不会为每章安装依赖、创建 bundle 或注册 Composition。任意时刻只允许一个 active project、一个 Studio service 和一个 active chapter session；当前章渲染时切换项目必须 blocked，直到完成或明确取消并收口。

本文描述的是当前代码已经实现的链路，不把“分镜表 JSON”或 Remotion 内部的 `CompositionProps` 当成正式交接协议。正式的时间线交接边界只有一条：

```text
分镜/当前 Remotion shot 输出
  -> EditingProjectV1（原生 Studio 可编辑章节工程）
  -> TimelineRenderPlan（schemaVersion=1，已验证）
  -> Remotion ChapterVideo / renderMedia
  -> MP4 + ffprobe + SHA + Remotion evidence
```

## 1. 先区分两种“节点”

### 1.1 工作流阶段标签

工作流页面的阶段标签由 [`workflow-tabs.ts`](../../apps/frontend/components/panels/studio/workflow-stage/workflow-tabs.ts) 定义，当前依次是：

| 阶段值 | 界面名称 | 作用 |
|---|---|---|
| `manuals` | 风格与导演 | 选择视觉手册、导演手册和制作约束。 |
| `novel` | 小说导入 | 导入正文、章节和事件分析上下文。 |
| `script` | 剧本生产阶段 | 生成故事骨架、改编策略、剧本草稿并审核。 |
| `assets` | 剧本资产管理 | 提取角色/场景/道具，运行导演规划并补齐衍生资产。 |
| `storyboard` | 分镜视频生成 | 打开 ComfyUI 生产画布（章节环节链 + 分镜网格），生成分镜表、每镜视频配置、AI 物料和 Remotion shot 队列状态。 |
| `storyboardPanel` | 分镜面板 | 全量分镜卡片网格：逐镜物料审核、媒体绑定、一键章视频入口。 |
| `imageWorkflow` | 图像节点图 | ComfyUI 节点画布（K2 等本地产线工作流宿主）；不是最终视频协议。 |
| `workbench` | 视频工作台 | 托管当前章的原生 Remotion Studio，回写章节工程并提交 `ChapterVideo` 成片。 |

入口装配在 [`studio/index.tsx`](../../apps/frontend/components/panels/studio/index.tsx)。`storyboard` / `imageWorkflow` 页签经 `ComfyCanvasSwap` 显示 **ComfyUI 节点画布**（旧 React Flow 组件 `WorkflowNodeCanvas` 已于 2026-09-01 退役删除）；`storyboardPanel` 显示分镜面板卡片网格；`workbench` 显示 `WorkbenchTab`。

### 1.2 生产流程画布节点

生产流程画布不是另一套数据系统，而是把当前项目数据投影成七个可读节点。节点模型和边定义在 [`workflow-node-model.ts`](../../apps/frontend/components/panels/studio/workflow-node-model.ts)：

> 2026-09 起画布宿主已换 ComfyUI：七节点业务模型仍作为数据投影与就绪度语义健在，业务载荷经 `comfy-canvas/stage-payload-map.ts` 映射写入 ComfyUI 画布的环节节点；本节节点图按数据语义阅读。

```text
剧本 ────────┐
             ├─> 导演规划 ─> 分镜表 ─> 分镜面板 ─> Remotion 视频生产 ─> 视频工作台
剧本 ─> 衍生资产 ┘
```

| 节点 | 节点职责 | 进入条件 | 产出/下一步 |
|---|---|---|---|
| `script` 剧本 | 提供当前章节正文、台词和剧本草稿。 | 已导入章节并有剧本草稿。 | 供导演规划、资产提取和分镜表使用。 |
| `scriptPlan` 导演规划 | 把剧本转成场次、节奏、镜头策略、声音方向和资产需求。 | `script` 有可用剧本。 | 供分镜表和后续生产约束使用。 |
| `assets` 衍生资产 | 从剧本抽取角色、场景、道具，匹配资产库并维护衍生资产。 | 有剧本或资产提取结果。 | 为分镜提供稳定的角色/场景/道具引用和参考图。 |
| `storyboardTable` 分镜表 | 按导演规划拆成逐镜表格，包含镜头描述、动作、对白、时长、资产等字段。 | 有导演规划。 | 解析为项目中的 `StoryboardItem`，进入分镜面板。 |
| `storyboard` 分镜面板 | 检查每镜内容，绑定画面、视频、音频和固定音色，做视觉连续性审核，并编译每镜 Remotion 配置。 | 有分镜表或手动添加的分镜。 | 形成当前章 shot definitions、物料指纹和可恢复的 `StoryboardShot` jobs。 |
| `remotionProduction` Remotion 视频生产 | 为当前章逐镜提交 `StoryboardShot` 队列，跟踪排队/渲染/失败状态、current MP4 和 evidence。 | 当前章分镜、画面/音频绑定和人工/连续性门禁可用。 | 全部 required shot 的 current MP4/evidence 齐全后，允许进入视频工作台。 |
| `workbench` 视频工作台 | 准备当前章 `EditingProjectV1`，打开原生 Remotion Studio 的 Timeline/Inspector/Preview/Render，并回显 queue/evidence。 | 同章 required shot 的 current Remotion 输出齐全。 | 生成唯一 `ChapterVideo` MP4、探针、哈希和 Remotion evidence。 |

画布中的“Remotion Studio / 尚未验证成片”等文字来自当前 chapter/job/evidence 状态，不是静态装饰：没有匹配当前项目/章节/editing revision 的成功记录时，界面必须显示“尚未验证成片”。

## 2. 从项目到 MP4 的逐步操作流程

下面按实际生产顺序编号。每一步都列出“用户做什么、系统做什么、得到什么、什么时候不能继续”。

### 第 0 步：创建项目并准备运行环境

1. 创建或打开一个项目，确认当前章节/分集可选。
2. 在设置中配置文本、图片、视频、TTS 等模型服务和服务映射。
3. 进入 `设置 → 本地配置`，按 `Python 运行环境 → TTS 运行时与模型 → 视频工作流插件` 顺序准备当前工作流；顶部按钮会复用现有 TTS runtime，准备 `<storageBasePath>/python`、`<storageBasePath>/comfyui/models/TTS/whisper-large-v3-turbo`（旧版 `tts-models` 仅作迁移兼容）、video-use profile、Electron 内置 Node（要求 >=22）、兼容浏览器和全局共享 FFmpeg/ffprobe。任一准备失败都停在 `blocked`，应用不会在导出时静默下载运行时或切换到全局 Python。
4. 确认 Remotion bundle 与运行时版本一致。`ffprobe` 只用于只读媒体探针和证据校验；正式视频不会调用 FFmpeg renderer、concat 或音频后处理。

这一步没有生成视频，只是保证后面每个节点有可用配置。Remotion 选项、运行时状态和手动下载入口在 [`PluginSettingsTab.tsx`](../../apps/frontend/components/panels/settings/PluginSettingsTab.tsx) 的视频区（内部复用 `RenderingSettingsTab.tsx`）。

### 第 1 步：风格与导演

在 `风格与导演` 阶段选择：

- 视觉手册：画风、角色/场景表现和分镜图/视频提示词的视觉约束。
- 导演手册：镜头、构图、运镜、节奏和制作禁用项。
- 章节生产相关的制作技法和 Agent/Skill。

这些设置不是一次性图片参数，而是后续剧本、导演规划、分镜表和素材生成共同读取的上游约束。没有这一步仍可能手动编辑数据，但自动生产会缺少稳定的风格上下文。

### 第 2 步：小说导入

在 `小说导入` 阶段：

1. 导入 `.txt`/`.md` 或粘贴正文。
2. 选择追加或覆盖导入。
3. 确认章节边界和当前生产章节。
4. 按需要运行事件分析，为剧本阶段提供结构化上下文。

输出是章节正文和章节集合，不是分镜，也不是渲染计划。后续“剧本”节点读取的是这里落地的章节数据。

### 第 3 步：剧本生产阶段

`剧本生产阶段` 内部有四个子阶段，顺序为：

1. **故事骨架**：明确本章事件、冲突和推进目标。
2. **改编策略**：决定取舍、叙事节奏、视角和影视化重点。
3. **剧本草稿**：写出场景、动作、对白和舞台指示。
4. **剧本审核**：检查结构、对白、连续性和可执行性；不通过时回到对应子阶段修改。

只有剧本草稿可用，后面的资产提取和导演规划才有稳定输入。剧本节点预览的是当前剧本正文/台词，不会直接把全文转成 Remotion props。

### 第 4 步：剧本资产提取与资产管理

在 `剧本资产管理` 阶段完成两类工作：

1. **实体提取**：从剧本提取角色、场景、道具，并匹配项目资产库。
2. **制作准备**：运行导演规划，分析所需衍生资产，补齐参考图、角色造型、场景视角和道具图；需要时进入 `图像节点图` 做单个或批量衍生。

输出是可追踪的资产引用和导演规划，而不是把图片复制进分镜文本。分镜必须能够回溯到实际资产版本，后续视觉连续性审核才有依据。

### 第 5 步：生成导演规划（画布中的 `scriptPlan`）

在画布的 `导演规划` 节点点击生成或重新生成，系统根据剧本、风格/导演手册和项目上下文给出：

- 场次和段落拆分；
- 每段的节奏和镜头策略；
- 景别、构图、运镜和声音方向；
- 角色、场景、道具和衍生资产需求。

导演规划是分镜表的上游制作计划。它可以被人工补充，但它仍不是 `TimelineRenderPlan`；它只决定“应该拍什么镜头”，不决定“最终时间线每一帧怎样渲染”。

### 第 6 步：生成分镜表（画布中的 `storyboardTable`）

在 `分镜表` 节点点击生成分镜表，系统把剧本和导演规划交给分镜表生成器，再解析为结构化逐镜数据。每镜至少要能落地：

- 镜头序号和场景关系；
- 画面描述、动作和情绪；
- 角色、对白/旁白和说话人；
- 目标时长、视频描述和生成提示词；
- 角色/场景/道具资产引用。

分镜表生成后会解析为项目中的 `StoryboardItem`。分镜表可以重生成，也可以在分镜面板里人工增删修订。**这里不生成 Remotion JSON**；它生成的是工作流业务数据，供下一节点继续生产。

### 第 7 步：分镜面板审核与绑定（画布中的 `storyboard`）

在 `分镜视频生成` 阶段进入分镜面板，对每一镜执行：

1. 检查场景、角色、动作、对白、时长和提示词。
2. 绑定或生成分镜图/视频素材。
3. 绑定固定说话人和音色，生成或试听逐镜配音。
4. 检查画面、资产版本和角色连续性；连续性审核不通过时先修正分镜或资产，再继续。
5. 确认每个用于成片的分镜都有可读的画面媒体和真实音频路径。

这一阶段的输出是“可进入剪辑的分镜事实”：`StoryboardItem`、媒体引用、音频引用、说话人和审核状态。分镜面板不直接生成最终 MP4，也不直接导出 Remotion 的 capability URL。

### 第 8 步：生成每镜 Remotion 配置与单镜视频

分镜面板确认后，系统按当前章动态数量 `M` 编译 `chapter.json.shots[]`。每个 shot 都有独立的画面/视频素材、动画/运镜、字幕、shot 音频和 chapter 音频引用，并计算输入指纹。首章要求每个当前 revision 的 shot 都有人工通过记录；后续章节由 AI 质量/连续性门禁控制。

随后持久队列为每个合格 shot 创建一个 `StoryboardShot` job。单镜 job 使用共享 bundle 和 `renderMedia` 直接输出 H.264/AAC，成功后以 staging -> probe/SHA/evidence -> current slot 的顺序发布；失败或取消只阻塞对应 shot，不会用旧迁移草稿或原始图片冒充成功。

单镜配置和证据自动写入项目 workspace。`<projectRoot>` 由主进程 `project-locations.json` 解析；已注册项目直接落外部项目目录，`_p/<projectId>` 是虚拟键而非额外物理目录。未注册的 legacy 项目才回落到内部数据根的 `_p/<projectId>`：

```text
<projectRoot>/remotion/chapters/chapter-<id>.json
<projectRoot>/remotion/jobs/shot/<chapterId>/<shotId>/current.json
<projectRoot>/remotion/evidence/shots/<chapterId>/<shotId>/current.json
<projectRoot>/remotion/outputs/shots/<chapterId>/<shotId>/current.mp4
<projectRoot>/video-use/<chapterId>/r<revision>/video-use-run.json
<projectRoot>/video-use/<chapterId>/r<revision>/video-use-artifact.json
<projectRoot>/hyperframes/<chapterId>/r<revision>/hyperframes-artifact.json
```

### 第 8.1 步：原文对齐与 video-use 章节运行

`StoryboardShot` current slot 齐全后，章节不会直接进入 `EditingProjectV1`。系统必须把每个 `StoryboardItem.ttsSpokenText`、对应 WAV binding、shot MP4 和输入 SHA 交给 MLX 0.4.1，以 canonical text 生成单调的 word/character alignment 与 sentence cues。对齐的原文只能来自 `ttsSpokenText`；缺文本、音频/文本 SHA 漂移或时间不单调时，章节 revision 为 `blocked`。

随后由每章默认启用的 video-use worker 完成完整 EDL、字幕时间、调色、preview 和 self-eval。上游 video-use 的秒制 EDL 在 adapter 中验证范围、顺序和 source SHA 后转换为 `TimelineTimeUs`；原始秒值保留在 evidence。preview 可以烧录字幕用于审阅，但不作为最终字幕源；最终普通字幕由 Remotion track 合成，动效字幕由 HyperFrames 透明素材交给 Remotion。video-use 没有 TTS/extra-audio 混音字段，因此不替换本地 TTS，也不新增 Scribe/ElevenLabs 默认依赖。

时长不匹配必须显式处理：`derivedInputPolicy` 默认是 `reject`，视频短于 TTS 时在 EDL 前返回 `input-duration-mismatch`；用户只有在 UI 选择“允许生成可追溯派生视频”后，才允许用共享 FFmpeg `tpad=stop_mode=clone + apad` 在当前 revision 的 `derived-inputs/` 生成派生 MP4。派生证据必须保存源/派生路径、SHA、时长、revision 和 derivation 方法，并重新计算实际消费输入的 `sourceSha256`；任何文件缺失、SHA 漂移或派生时长不足都保持 `blocked`，不得静默补帧或覆盖 Remotion current slot。

章节运行状态固定为 `preparing`、`aligning`、`editing`、`previewing`、`evaluating`、`awaiting-review`、`applying`、`ready`、`blocked`。EDL、preview、self-eval 任一必需步骤失败时停止当前章节，不回退旧 draft 或静默进入正式渲染；重试从失败阶段恢复，并保留失败 revision/evidence。

### 第 9 步：用户确认与双交接

video-use preview/self-eval 完成后进入 `awaiting-review`，用户必须在工作流 UI 确认当前 revision。默认 `editable-edl` 由 adapter 将已确认 EDL、字幕 cue、调色参数和 source manifest 转成 `EditingProjectV1`；高级 `flat-shot-mp4` 只接收未烧录普通字幕/overlay 的 clean MP4，同时保留独立字幕与 overlay metadata，禁止二次烧录。两种模式都必须保存 canonical `projectId/chapterId/revision`、输入 SHA、时间单位和输出 evidence；UI 的 `revisionId` 仅是该字段的展示别名。

视频工作台只接受同一章、同一 revision 的全部 required shot current slots 与已确认交接。缺任一 required shot 或交接证据时章节保持 blocked，不回读旧 video-use draft、旧 MP4 或 AI 原图。

`EditingProjectV1` 是真正可编辑的工程，包含：

- `tracks`：视频、图片、字幕、口播、BGM、音效等轨道；
- `clips`：每个片段的源、起始时间、时长、裁剪、速度、音量和变换；
- `transitions`：片段之间的切换；
- `effects`：运动、风格、速度等效果；
- `renderSettings`：分辨率、帧率、字幕模式、响度和峰值目标；
- `revision`、`sourceSnapshotHash`：用于确认导出证据对应哪一次编辑。

工程准备后，应用打开原生 Remotion Studio 的当前章 projection。Studio 自己提供 Timeline、Inspector、Preview 和 Render；MYStudio 只显示项目/章节/job/evidence 状态，并通过受限 AST 回写允许字段。编辑动作只生成新的 editing revision，不直接暴露 capability URL、session token 或 renderer 私有字段。

### 第 10 步：编译并查看/导出 TimelineRenderPlan JSON

点击工作台头部的 `查看渲染计划 JSON` 或 `导出渲染计划 JSON` 前，系统会把当前 `EditingProjectV1` 交给 `compileTimelineRenderPlan`，再用 `validateTimelineRenderPlan` 验证。

正式导出对象是 schema-1 `TimelineRenderPlan`，字段边界包括：

```text
schemaVersion
jobId
projectId / episodeId
editingProjectId / editingRevision
sourceSnapshotHash
editingProjectSnapshot
renderSettings
clips
transitions
effects
createdAt
```

工作台的 JSON 查看器是只读的，支持格式化、滚动、关键字段折叠和复制。没有当前章 Remotion 工程时入口显示 blocked，并提示先完成 shot 队列；保存对话框取消不会产生错误提示。

导出时明确排除以下内容：

- Remotion 内部 `CompositionProps`；
- 临时 `127.0.0.1` capability URL；
- session token；
- 输出文件路径和 renderer 私有字段。

因此，分镜面板不直接导出 Remotion 内部 JSON；它维护业务 `chapter.json` 和 shot 配置。视频工作台/原生 Studio 将当前章节工程编译成 `TimelineRenderPlan`，再由 `ChapterVideo` 消费。需要审计或交接时，导出的是经过 validator 的 `TimelineRenderPlan` JSON。

### 第 11 步：预览阶段：原生 Studio 与 Remotion Player

工作台预览和最终导出使用同一份时间线语义，但运行载体不同：

1. 章节工作台使用原生 Remotion Studio；它由主进程托管一个 loopback 动态端口服务，同一项目切章复用 server，切项目前先释放 A 的 page/watcher/media/session/port。
2. `useRemotionPlayerPreview` 仅用于单镜快速诊断，不替代章节 Studio。Remotion 不支持或未知效果直接返回 error/blocked，不创建 preview session，也不回退 FFmpeg。

Player 是预览，不等于最终 MP4 已经成功。没有成功的时间线渲染记录时，工作流节点必须显示“尚未验证成片”。

### 第 12 步：Remotion `ChapterVideo` 最终成片

点击原生 Studio 的 Render 或章节成片动作后，当前章唯一 `ChapterVideo` job 进入 typed queue。它只接受同章 required shot current MP4、当前 editing revision 和合法 chapter-scoped 音轨。

```text
requested=remotion + 合法 Composition props
  -> actual=remotion -> ChapterVideo MP4

requested=remotion + 不支持/未知效果或缺 shot
  -> fail closed（保持 blocked/error，不启动 FFmpeg）
```

#### Remotion 实际渲染内部顺序

1. 校验当前 `TimelineRenderPlan`。
2. 校验 bundle manifest、Remotion 版本和固定 composition。
3. 启动或复用本地媒体桥，把本地素材临时映射为带 session token 的 capability URL。
4. Remotion render worker 使用 Headless Shell 打开 bundle 中的 composition。
5. composition 由 `TimelineRenderPlan` 投影出的 `CompositionProps` 驱动，按帧组合图片、视频、音频、普通字幕、HyperFrames `overlayClips`、转场和支持的效果；accepted overlay 通过同一 MediaBridge capability URL 消费，no-op 不注册媒体。
6. `renderMedia` 直接生成最终 H.264/AAC `current.mp4`，不调用 concat、loudnorm、二次编码或 fallback。
7. 用 `ffprobe` 检查视频流、音频流、尺寸和时长，计算 SHA-256，写入 current job/evidence。
8. staging 完整验证后原子替换章节 current slot；失败/取消保留旧 current，随后撤销媒体桥 session。

Remotion Studio、章节 renderer、媒体桥和 composition 入口分别见 [`NativeRemotionStudioHost.tsx`](../../apps/frontend/components/panels/studio/NativeRemotionStudioHost.tsx)、[`remotion-chapter-renderer.ts`](../../apps/frontend/electron/rendering/plugins/remotion/renderer/remotion-chapter-renderer.ts)、[`media-bridge-server.ts`](../../apps/frontend/electron/rendering/plugins/remotion/media-bridge/media-bridge-server.ts) 和 [`TargetCompositions.tsx`](../../apps/frontend/electron/rendering/plugins/remotion/composition/TargetCompositions.tsx)。

### 第 13 步：证据、回写与“完成”判定

渲染成功并不只代表文件生成。当前工作流要把与本次 `editingRevision` 匹配的证据写回项目状态，至少包含：

- `output.mp4`：最终视频；
- Remotion 路径只保留 current MP4；不产生 raw MP4、concat 文件或音频后处理日志；
- `editing-project.json`：本次工程快照；
- `render-plan.json`：本次已验证时间线；
- `input-manifest.json`：每个片段的来源和证据；
- `ffprobe.json`：媒体流、尺寸和时长；
- `result.json`：成功/失败、jobId 和错误；
- renderer evidence：`requested=remotion`、`actual=remotion`、Composition ID、Remotion 版本、bundle 版本；
- `sha256`、输出路径、文件大小和修改时间；
- `current` 槽位的 job/evidence identity 和失败诊断。

工作台头部和生产画布会显示：

```text
请求/实际渲染器 Remotion -> Remotion
Composition：StoryboardShot / ChapterVideo
jobId / 输出路径
宽高 / 时长 / streams
Remotion 版本 / bundle 版本
SHA-256
blocked/error 原因或 current-slot 状态
```

只有当证据的 `projectId`、`episodeId`、`editingProjectId`、`editingRevision` 和 `sourceSnapshotHash` 与当前工程一致，且 MP4、探针和 SHA 都存在时，视频工作台才把当前成片视为可追踪完成。

## 3. 一键自动成片路径

点击分镜面板的 `一键章视频` 后，[`chapter-auto-video.ts`](../../apps/frontend/lib/studio/chapter-auto-video.ts) 自动完成下表第 1–8 步并停在 `awaiting-review`。第 9 步需要用户确认，第 10–14 步由工作台接力完成；按钮不会自动确认 revision 或直接发布最终 MP4。

| 顺序 | 阶段职责（并非全部是 runner 状态枚举） | 做什么 | 失败时 |
|---:|---|---|---|
| 1 | `planning` | 复用或生成导演计划和动态分镜。 | 没有可执行计划时停止。 |
| 2 | `voiceover` | 校验每镜 speaker、speakerId、台词、TTS 文本、声线和目标时长。 | 缺少任何 canonical speaker/口播事实时停止。 |
| 3 | `binding` | 复用固定 voice profile，只补缺失绑定。 | 说话人没有固定音色时停止。 |
| 4 | `tts` | 逐镜生成或复用真实音频，并回写 `audioRef`。 | 音频路径缺失或不可读时停止。 |
| 5 | `media` | 校验每镜分镜画面媒体可读。 | 缺少分镜图/视频时停止。 |
| 6 | `shots` | 编译动态 M 个 `StoryboardShot` jobs，逐镜生成并发布 current MP4/evidence。 | shot 或 input evidence 失败时章节 blocked；不回退旧迁移草稿。 |
| 7 | `alignment` | 用 MLX 0.4.1 按 `ttsSpokenText` 生成 word/character 与 sentence cues。 | 文本、音频、SHA 或单调性失败时章节 blocked。 |
| 8 | `video-use` | 默认运行完整 EDL、字幕时间、调色、preview 和 self-eval。 | 任一必需 artifact 失败时章节 blocked。 |
| 9 | `review` | 在 UI 展示 preview/self-eval，等待用户确认 revision。 | 未确认时保持 `awaiting-review`，不得继续。 |
| 10 | `handoff` | 默认应用 `editable-edl`；高级模式应用 clean `flat-shot-mp4`，保留独立字幕/overlay metadata。 | 交接字段、时间单位或去重校验失败时 blocked。 |
| 11 | `overlay` | 时间线确定后运行 HyperFrames，生成透明 overlay 或 `no-op` artifact。 | Electron 内置 Node（要求 >=22）、浏览器、FFmpeg 或 overlay evidence 失败时 blocked。 |
| 12 | `editing` | 将已确认交接投影为 `EditingProjectV1` 和 `TimelineRenderPlan`。 | 缺 shot 或 identity 不一致时章节 blocked。 |
| 13 | `rendering` | 编译 `TimelineRenderPlan`，由 `ChapterVideo` 直接 `renderMedia`。 | Remotion 返回失败时停止，不使用旧成片或 FFmpeg。 |
| 14 | `final-output-qc` | 只读检查 MP4 技术参数、字幕、声音、画面、连续性和 evidence。 | QC 失败生成新 revision，绝不修改当前 MP4。 |

这条自动路径和手动路径使用同一批核心数据：分镜事实、shot jobs/evidence、`EditingProjectV1`、`TimelineRenderPlan` 和 Remotion queue。按钮自动段、人工确认与工作台后续段共用 validator、current-slot 和 JSON 交接边界；单镜重试只提交指定镜头，不触发整章审阅。

## 4. 用户实际操作清单

按下面清单走一遍，就能从零得到一条可追踪成片：

1. 打开项目，选择章节，完成风格与导演设置。
2. 导入小说章节，生成并审核剧本草稿。
3. 提取角色/场景/道具，运行导演规划，补齐必要参考资产。
4. 生成分镜表，进入分镜面板逐镜检查。
5. 绑定分镜画面和真实音频，确保每镜有 `ttsSpokenText` 与 shot-scoped WAV binding，完成连续性审核。
6. 等待当前章 M 个 `StoryboardShot` jobs 成功并确认 current evidence。
7. 等待 MLX 0.4.1 原文强制对齐和 video-use 完整 EDL/字幕时间/调色/preview/self-eval 完成。
8. 在工作流 UI 审阅 preview 与 self-eval，确认当前 revision；选择默认 `editable-edl` 或高级 `flat-shot-mp4`。
9. 进入视频工作台，确认 HyperFrames overlay/no-op artifact 已通过校验，再打开原生 Studio。
10. 在 Studio Timeline/Inspector 中检查画面、声音、字幕、转场、效果和 revision。
11. 点击 `查看渲染计划 JSON`，确认关键字段和 validator 状态；需要交接时点击 `导出渲染计划 JSON`。
12. 在 `设置 → 本地配置` 确认 Python、Electron 内置 Node（要求 >=22）、浏览器和共享 FFmpeg/ffprobe 为 ready。
13. 在原生 Studio 执行当前章 Render；MYStudio queue 只创建一个 `ChapterVideo` job。
14. 等待渲染完成，确认 `requested=actual=remotion`、尺寸、时长、streams、SHA 和输出路径。
15. 只读运行 `final-output-qc`，并保留同一 revision 的快照、render plan、input manifest、ffprobe 和日志。

## 5. 最终验收标准

### 用户界面层

- 工作流画布节点状态与当前项目/分集一致。
- 视频工作台始终能看到渲染器状态和 JSON 查看/导出入口。
- Remotion 未准备时明确提示设置入口，`一键成片` 不会静默失败或静默切换。
- 成功后显示 `requested=actual=remotion`、Composition、输出信息和证据；不支持效果显示 blocked/error，不出现 fallback。

### 数据层

- 当前编辑工程是 `EditingProjectV1`，revision 和 source snapshot 可追踪。
- `VideoUseChapterRunV1`/`VideoUseChapterArtifactV1` 保存 project/chapter/revision、输入 SHA、原始秒制 evidence、`TimelineTimeUs` 交接、mode、state 和 output evidence。
- 默认 `editable-edl` 保持可编辑字幕/overlay 责任；高级 `flat-shot-mp4` 保持独立字幕/overlay metadata，禁止重复烧录。
- 导出的 JSON 是经过 `validateTimelineRenderPlan` 的 schema-1 `TimelineRenderPlan`。
- JSON 不包含 capability URL、session token 或 renderer 私有字段。
- 同一个工程 revision 重复导出，内容稳定；修改工程后 revision/快照变化并使旧证据失效。

### 媒体层

- MP4 非空，`ffprobe` 有视频和音频流。
- 尺寸、帧率/时长符合当前 `renderSettings`。
- 报告中的 SHA 与独立重新计算结果一致。
- Remotion 成片有 current MP4、current job/evidence、probe 和 SHA；不产生 FFmpeg 后处理证据。
- 失败任务有 `result.json` 错误，不把旧产物标记为本次成功。
- 每章 video-use/HyperFrames 失败均进入 `blocked`；更新或运行时冲突只能恢复最近一次已验证组合后重试。

## 6. 代码入口速查

| 责任 | 当前代码入口 |
|---|---|
| 阶段标签与阶段切换 | [`workflow-tabs.ts`](../../apps/frontend/components/panels/studio/workflow-stage/workflow-tabs.ts)、[`studio/index.tsx`](../../apps/frontend/components/panels/studio/index.tsx) |
| 生产画布节点和边 | [`workflow-node-model.ts`](../../apps/frontend/components/panels/studio/workflow-node-model.ts)（旧画布组件 `WorkflowNodeCanvas.tsx`/`WorkflowProductionNode.tsx` 已退役删除，画布宿主= `comfy-canvas/ComfyCanvasSwap.tsx`） |
| 分镜到 Remotion 生产与工作台的接线 | [`workflow-node-model.ts`](../../apps/frontend/components/panels/studio/workflow-node-model.ts)、[`useChapterAutoVideoActions.ts`](../../apps/frontend/components/panels/studio/useChapterAutoVideoActions.ts)、[`WorkbenchTab.tsx`](../../apps/frontend/components/panels/studio/WorkbenchTab.tsx)、[`useStudioViewModel.ts`](../../apps/frontend/components/panels/studio/useStudioViewModel.ts) |
| 章节工程准备与 Studio 宿主 | [`useEditingWorkbenchActions.ts`](../../apps/frontend/components/panels/studio/useEditingWorkbenchActions.ts)、[`NativeRemotionStudioHost.tsx`](../../apps/frontend/components/panels/studio/NativeRemotionStudioHost.tsx) |
| 工程、计划、证据类型 | [`editing.ts`](../../apps/frontend/types/editing.ts) |
| 时间线编译与校验 | [`timeline-render-compiler.ts`](../../apps/frontend/lib/studio/editing/timeline-render-compiler.ts)、[`validation.ts`](../../apps/frontend/lib/studio/editing/validation.ts) |
| video-use / HyperFrames 章节 adapter 与 artifact store | [`video-use-adapter.ts`](../../apps/frontend/electron/rendering/plugins/video-use/video-use-adapter.ts)、[`hyperframes-adapter.ts`](../../apps/frontend/electron/rendering/plugins/hyperframes/hyperframes-adapter.ts)、[`video-workflow-artifact-store.ts`](../../apps/frontend/electron/rendering/plugins/video-workflow/video-workflow-artifact-store.ts)、[`video-workflow-chapter-service.ts`](../../apps/frontend/electron/rendering/plugins/video-workflow/video-workflow-chapter-service.ts) |
| Remotion 章节 gate | [`chapter-gate.ts`](../../apps/frontend/lib/studio/video-workflow/chapter-gate.ts)、[`main.ts`](../../apps/frontend/electron/main/main.ts)、[`remotion-chapter-renderer.ts`](../../apps/frontend/electron/rendering/plugins/remotion/renderer/remotion-chapter-renderer.ts) |
| Remotion queue / renderer | [`remotion-render-queue.ts`](../../apps/frontend/electron/rendering/plugins/remotion/queue/remotion-render-queue.ts)、[`remotion-shot-renderer.ts`](../../apps/frontend/electron/rendering/plugins/remotion/renderer/remotion-shot-renderer.ts)、[`remotion-chapter-renderer.ts`](../../apps/frontend/electron/rendering/plugins/remotion/renderer/remotion-chapter-renderer.ts) |
| Remotion 预览 | [`useRemotionPlayerPreview.ts`](../../apps/frontend/components/panels/studio/useRemotionPlayerPreview.ts)、[`RemotionPlayer.tsx`](../../apps/frontend/electron/rendering/plugins/remotion/composition/RemotionPlayer.tsx) |
| Remotion 最终渲染 | [`remotion-render-worker.ts`](../../apps/frontend/electron/rendering/plugins/remotion/renderer/remotion-render-worker.ts)、[`render-shot.ts`](../../apps/build/remotion/render-shot.ts)、[`render-chapter.ts`](../../apps/build/remotion/render-chapter.ts) |
| Remotion 素材桥 | [`media-bridge-server.ts`](../../apps/frontend/electron/rendering/plugins/remotion/media-bridge/media-bridge-server.ts)、[`media-bridge-source-map.ts`](../../apps/frontend/electron/rendering/plugins/remotion/media-bridge/media-bridge-source-map.ts) |
| 真实五镜 smoke | [`apps/package.json`](../../apps/package.json) 中的 `remotion:versions`、`remotion:bundle`、`remotion:smoke:five-shot`，以及 [`render-five-shot.ts`](../../apps/build/remotion/render-five-shot.ts) |

## 7. 一句话结论

分镜负责“把故事拆成可审核的镜头和物料配置”，Remotion `StoryboardShot` 负责“把每镜配置直接生成 MP4”，视频工作台负责“托管原生 Studio 编辑当前章节”，`TimelineRenderPlan` 负责“把章节工程变成稳定、可验证的渲染输入”，Remotion `ChapterVideo` 负责“直接生成章节 MP4”，证据系统负责“证明这条 MP4 确实来自当前工程 revision”。
