# 1201 第三期立项补核(gap-verify)

> 只读补核,1201 实读工作树。输入:本档 prd.md 起草缺口 §2(R7 勘察截断)与 §4(对比上一版取数面),归档详设 §8.6。行号=本会话实读,与 prd.md 引文逐一对照。

## 结论速览

1. **U-P8 证据链成立**(三条腿全部在役实物可证);R7 另发现 1 条勘察未列的实质开放问题(编辑预填文本源保真,payload previewLines 是归一化重排版非原文),另有 1 条正向证据(全文数据面两路装配器都携全文,AC-T3-1 零新增数据面)。
2. **「对比上一版」需新增数据面**:版本史数据存在(App store `videoCandidates` + 磁盘分片 `chapters/<chapterId>/video-candidates-*.json`;关键帧在 storyboards 分片 item.keyframes 字段),但画布现无任何既有取数面(shot_detail 无 prevVersion/keyframes,5s 快照不带);最小路径=宿主暂存 App 现算配对(推荐)或引擎扩 shot_detail 直读同目录分片。
3. **引文抽查 6 处全部属实**(要求 3 处,实核 6 处),0 失实。

---

## 1. R7 勘察补核(U-P8)

### 1.1 归档方向段 §8.6 原文(实读)

归档 `design.md:267-270`,R7 条=:269——「全文=画布内铺满的文档视图(markdown 渲染器已有);编辑=文本域+保存,保存走桥动作回 App 存储,保存后读回校验。」与 prd.md R7 方向段引文一致。

### 1.2 现状源码逐项实核(prd.md 行号全对上)

**全文/文档视图现状(markdown 渲染器在哪、怎么挂)**:
- 渲染器:`apps/backend/comfyui/my_nodes/web/stage-ui/common.js:88-94` `renderMarkdown`(markdown-it 14.2.0 vendor 内嵌 `:57`,`html:false,breaks:false` `:60`,剥分节标记 `:77-82`);首帧纯文本回落+就位重渲 `common.js:49-52`(`onMarkdownReady`)。
- 挂载:节点正文按型分发(`stage-node.js:249-260` bodyHTML,STAGE_UI_REGISTRY);script/scriptPlan 型模块渲染 md(`stage-ui/script.js:10-11`、`stage-ui/director-plan.js` render:`previewLines.join("\n")`→`renderMarkdown`);就位重渲钩子 `stage-node.js:946-952`(setup 里 onMarkdownReady 遍历 `__myDomBody` 重渲);`.ms-md` 全套样式 `stage-node.js:113-131`。详情浮层「画面描述/视频描述」md 渲染 `detail.js:41-42`(MD_COLUMNS)+`:111-114`。
- 全文按钮现状:DOC_VIEWER_KEYS 七型 `stage-node.js:274-277`、DOC_EDITOR_KEYS 三型 `:278`;五型「详情」本地开浮层不过桥 `stage-node.js:616-622`;script/scriptPlan「全文」与三型「编辑」仍 postAction 回宿主(宿主映射 `ComfyCanvasStudio.tsx:301-302`;`index.tsx:270-289` onViewNodeDoc,script/scriptPlan 落 `setDocNodeId` `:288`;NodeDocViewer 挂载 `index.tsx:502-515`;onEditNodeDoc `index.tsx:290-292`→ScriptEditorDialog 挂载 `:533-543`)=「App 弹窗」现状属实。

**编辑保存既有通路(位置/签名/审计链)**:
- `saveWorkflowNodeEdit`=`apps/frontend/components/panels/studio/useWorkflowNodeEditor.ts:238`(useCallback 无参,读 hook 态 editingWorkflowNodeId/workflowNodeDraft;签名核对=prd 所述)。
- script→`saveAgentWorkData("scriptDraft")` `:259-263`;scriptPlan→`auditDirectorPlanStructure` 调用点 `:269`,**不过即拦** `:281-296`(logEvent blocked+`throw new Error(formatDirectorPlanAuditError(audit))`),`parseDirectorPlan` `:297-301`、`saveAgentWorkData("directorPlan")` `:302`、`saveScriptPlan(plan)` `:303`;storyboardTable→`validateStoryboardJson` 分支 `:344-364`(`:345` 校验、`:358-361` canonical 拒存)。
- 注意:`auditDirectorPlanStructure` 在 useWorkflowNodeEditor.ts 全文件仅一处调用(`:269`);其余调用面在 useProductionPlanningActions.ts / director-plan.ts(生成侧),编辑侧唯一。

**暂存+saveId+postActionAwaitable 范式(U-P8 依据引文复核)**:
- `workbench-loader.js:317-332` `saveProject`:POST `/comfy/bridge/workbench/project`(`:318-322`),413 拒绝不截断(`:323`),取 `saveId`(`:325`),`postActionAwaitable("workbench-save", saveId, ...)`(`:326`)——**逐行吻合引文**。
- `workbench-loader.js:514-528` 页面 SAVE 消息 handler(`:514` 分支→`bridge.saveProject` `:520`→回执 postMessage `:522/526`)——吻合。
- `postActionAwaitable`=`bridge-action.js:93-105`(可等待、同通道同鉴权)。
- `bridge_actions.py:78` `NOTE_CAP = 2000`,纯动作 note 静默截断 `:92`(`note = str(note or "").strip()[:NOTE_CAP]`,无报错)——「装不下文档全文」成立;ALLOWED_KINDS `:27-66` 现无审核/文档保存 kind;DEDUPE_EXEMPT_KINDS `:70-75` 含 workbench-save(`:74`)。
- 读回校验依据:`__myStagePatch`=`stage-node.js:726-768`(kept-modified 属性级热补丁;载荷 JSON 等价跳写 `:763`,注释「5s 轮询幂等」`:731`;myOrigin* 盖戳随刷 `:752-761`)——吻合。

### 1.3 U-P8 证据链裁定:**成立**

① 暂存+saveId 管线实物在役(§1.2 第三块,全链可引)——成立;② 纯动作被 NOTE_CAP 2000 静默截断直接否(`bridge_actions.py:78/:92`)——成立;③ 另写保存函数=复制审计/校验/replaceStoryboardsForEpisode 不变式(`useWorkflowNodeEditor.ts:269-303/:344-364` 全在 saveWorkflowNodeEdit 内)——成立。U-P8 三选项与依据全部有码可证,勘察截断未留下证据洞。

### 1.4 R7 新发现的开放问题(勘察未列)

- **[实质] 编辑预填文本源保真。** 节点载荷 previewLines 是**归一化重排版**,非 App 存盘原文:
  - 装配路径一(回落构建器):`wrapFullText`(`apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts:119-127`)逐行 trim、空行坍缩为段间单空行;
  - 装配路径二(生产路径):`previewTextLines(..., Number.POSITIVE_INFINITY)`(`apps/frontend/components/panels/studio/workflow-node-model-node-builders.ts:28/43/118`;实现在 `workflow-node-model-skills.ts:203-214`)trim+**丢空行**,再经 `stage-payload-map.ts:34-43` `wrapLines` 在每两行间补 "";
  - App 编辑器预填走 store 原文:`buildWorkflowNodeDraft`(`useWorkflowNodeEditor.ts:70-120`,latestAgentWork("scriptDraft")/("directorPlan")/("storyboardTable") 原串)。
  - 后果:画布编辑浮层若从载荷预填,**未改动保存也会把归一化文本写回 App**(空白/段落结构变异);且 AC-T3-2「保存后节点正文与 App 存盘内容字符串一致」的比对基准须按归一化形态定义。开工前三选一:载荷加原文 docText 字段(两路装配器同加,照 F8 两路纪律)/宿主暂存取原文/明裁接受归一化语义并写进量法。
- **[正向证据,非问题] 全文视图数据面已通。** 两路装配器都携**全量行**(Infinity 不截断/无行数帽:`storyboard-pipeline-comfy.ts:119-127`、`workflow-node-model-node-builders.ts:28`+`stage-payload-map.ts:130`),AC-T3-1 铺满文档视图用载荷 previewLines→renderMarkdown(`script.js:10-11` 同款)零新增数据面即可成立。
- **[连带] 读回校验比对口径**(随上条同解):载荷归一化意味着「字符串一致」断言只能对归一化形态做,或比对前同法归一。
- 勘察员 R7 交付尾段原件**未追到**(交付只存在于起草会话上下文,任务目录/归档/workspace journal 均无勘察件文件);以上为本次独立补核结果,不排除勘察原件尚有未见于档的条目——按 prd §2 口径,U-P8 + 本节新问题即 R7 施工前需确认的全部。

---

## 2. 「对比上一版」取数面补核(U-P7 附带)

### 2.1 数据在哪(全链实读)

- **视频版本史**:`videoCandidates` store 切片(`apps/frontend/stores/studio/production-slice.ts:13-22`);追加式历史 `addVideoCandidate`(`apps/frontend/stores/studio/studio-store.ts:573-606`,append 不覆旧,带 `outputVersion`/`createdAt`);类型 `VideoCandidate`(`apps/frontend/types/studio-production-types.ts:60-69`:id/trackId/provider/filePath/meta/state/createdAt)。H3 产物 filePath=`project-file://`(h3 落地件 `apps/frontend/lib/comfyui/h3/h3-shot-landing.ts:63`)。
- **版本史落盘**:studio-workflow 分片存储章域 slug=`video-candidates`(`apps/frontend/lib/storage/studio-workflow-shards.ts:113-119`),文件=`chapters/<chapterId>/video-candidates-NNN-<stamp>.json`(`:9` 目录分层注释、`:403-404` 命名)——**与引擎已在读的 storyboards-*.json 同目录同信封**(`daoyan_data.py:353-362` merge_storyboards glob 同款范式)。
- **当前版 vs 上一版的配对逻辑**(App 面现役):`shot-compare-dialogs.tsx:158-168`(current=`storyboard.mediaRef.path`;history=筛 `provider==="h3-comfyui" && trackId===storyboard.trackId && filePath` 按 createdAt 降序;previous=最新一条 filePath≠current,手迁兜底 `:165`);可用性判据 `:214-227`。版本号标签 `:134-138`(id 尾 `-N`)。
- **关键帧(对比两帧)**:`StoryboardItem.keyframes`(`apps/frontend/types/studio-storyboard-types.ts:266`,1..4 帧,首帧镜像 mediaRef)随 item 整体落 storyboards 分片(引擎 merge_storyboards 读到的记录里本就带,现码未取);规范化读 `effectiveKeyframes`(`apps/frontend/lib/studio/keyframes.ts:21-29`,缺=由 mediaRef 合成单帧);App 面对比取前两帧 `shot-compare-dialogs.tsx:113-117/:123-129`。
- **引擎 shot_detail 无 prevVersion 类字段**:逐字段实核 `daoyan_data.py:609-624`(id/columns/state/imageReady/imageUrl/videoUrl/revision/stale/speaker/voiceStyle/audioMix)——无版本史、无 keyframes。`revision` 是分片换代号,非镜版本史。

### 2.2 画布现在能拿到什么(=都不能)

- 5s 快照 shots[] 只有 id/label/episodeId/videoReady/imageReady/humanApproved(`bridge_sidepanel.py:85-95`)——无 media 无历史。
- 引擎 shot_detail 只回当前 mediaRef 的 imageUrl/videoUrl(`daoyan_data.py:620-621`)。
- 节点载荷无逐镜媒体 URL(磁贴只有 preview 名称)。
→ **画布内「当前 vs 上一版」「帧一 vs 帧二」无任何既有取数面,需新增数据面**(如实记,不硬凑)。

### 2.3 媒体字节可达性(重要正向发现)

`project-file://` 已注册特权协议(supportFetchAPI/bypassCSP/stream,`apps/frontend/electron/runtime/register-protocol-handlers.ts:28-42`;handler `:122-137`),注册在默认会话(main.ts:682 以全局 protocol 注册);工作流画布 webview 即默认会话(`ComfyCanvasStudio.tsx:783` partition 仅 models 域非默认;main.ts ~697 注释「webview 未设 partition → 默认会话」)——**画布浮层可直接 `<img>/<video>` 加载 project-file://**(关键帧/当前版/上一版字节都不必经引擎中转)。引擎侧替代口 `/my_daoyan/chapter_image?project&rel`(`daoyan_data.py:572-587`,现 imageUrl/videoUrl 同款)亦在役。

### 2.4 最小实现路径(二选一,施工前随 U-P7 落定)

- **路径 A(宿主暂存,推荐)**:宿主本就持有 store——compare 动作进宿主时照 `shot-compare-dialogs.tsx:158-168` 同一对账逻辑现算配对(当前 mediaRef+上一版 filePath 或前两帧),JSON 暂存 sidecar(范式先例=工作台上下文管线 `workbench-loader.js:307-315` fetchContext 轮询+暂存路由;与 T2/T3 暂存路由族同管线),画布浮层 bridgeFetch 取件、直载 project-file:// 渲染 DOM 对比。零新引擎数据面;远端引擎态天然不受影响(文件在 App 机,画布 webview 也在 App 机)。
- **路径 B(引擎直读扩展)**:daoyan_data.py 新纯函数读 `chapters/<id>/video-candidates-*.json`(merge 范式照 `:353-362`)+shot_detail(或新 GET)扩展返回 keyframes rel/候选清单;字节走既有 chapter_image 路(`_media_rel :379-386`、`_media_url/_video_url :572-587`)。代价=引擎对 App store 分片布局的新依赖(video-candidates 域为首次)+远端态矩阵 caveat(文件须在引擎机 App home,与 T1 U-P2 远端 caveat 同族);storyboards 域已有读盘先例,扩展面小。

---

## 3. 引文抽查(U-P1–U-P8 依据)

| # | 抽查处(prd 位置) | 实物 | 结果 |
|---|---|---|---|
| 1 | U-P6 依据:`storyboard-slice.ts:225` updateStoryboard 硬剥离 imageReview | `storyboard-slice.ts:222-227` destructure 剥离,imageReview 恰在 `:225` | **属实** |
| 2 | U-P1/U-P2 依据:`detail.js:423-429` 详情浮层消费 `/my_daoyan/shot_detail` | `fetchShotDetail` 恰 `:423-429`,fetch 该路由 `:425` | **属实** |
| 3 | U-P8 依据:`workbench-loader.js:317-332/:514-528` 暂存+saveId+postActionAwaitable;`bridge_actions.py:78` NOTE_CAP 2000 | 两段逐行吻合(`:323` 413 不截断、`:325` saveId、`:326` 可等待动作;`:514-528` SAVE 分支);NOTE_CAP=2000 `:78`,静默截断 `:92` | **属实** |
| 4 | (加抽)U-P5 依据:`bridge_actions.py:70-75` DEDUPE_EXEMPT_KINDS | 恰 `:70-75`,workbench-save 在 `:74` | **属实** |
| 5 | (加抽)U-P7 依据:`daoyan_data.py:620-621` shot_detail 带 imageUrl/videoUrl | 恰 `:620-621` | **属实** |
| 6 | (加抽)U-P9 依据:run-python-tests.mjs buildDomains engines 收 backend/comfyui/tests、my_nodes 收 my_nodes/tests | `run-python-tests.mjs:78-84`/`:85-90` 逐字吻合 | **属实** |

**6/6 属实,0 失实**(抽查要求 3 处,实核 6 处)。

## 4. 新发现开放问题汇总(开工前需确认)

1. **R7 编辑预填文本源保真**(§1.4 第 1 条)——实质缺口,建议随 U-P8 一并候裁(载荷加原文 docText / 宿主暂存取原文 / 明裁接受归一化并写进 AC-T3-2 量法)。
2. **「对比上一版/两帧」取数面**(§2)——U-P7 落①(浮层直读)后,须在 T2 施工前定取数路径(A 宿主暂存 / B 引擎直读);prd 起草缺口 §4 的「施工前实核」即本文件 §2,可关闭该项缺口。
3. R8 预看成片勘察缺口维持原状(prd §1),本补核未覆盖 R8,不新增。
