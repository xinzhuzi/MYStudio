# 第三期:分镜表/分镜图片与人审/全文编辑迁入 ComfyUI 画布(详设评审稿候裁)

> **承接任务**:`archive/2026-11/11-28-stage-canvas-assets-branch-ui`(已归档,2026-11-28)。本任务只做它的**第三期(R5 分镜表 / R6 分镜图片与人审 / R7 全文与编辑迁入画布)**。全部用户原话、裁定记录(C6/C7/C11 等)、方向段都在归档档,本档**不重抄**,只写本任务的边界、现状证据与施工面。第四期在役任务档=`.trellis/tasks/11-29-shotcraft-workbench-comfyui-merge`(他会话在途,本档不改它)。

## 背景(一句话)

第一期与第二期已完成并双机装机(AC0–AC12、AC16–AC18 共 16/16);**第三期(分镜表/分镜图片/全文编辑迁入画布,含人审迁入)未开工**。本档=1201 勘察(勘察员三件 R5/R6/R7,承重行号经起草会话逐点复核)+ 详设评审稿(方向段 §8.4/§8.5/§8.6 展开到施工级),**候用户裁点 U-P1–U-P9 与 C6 过审,未裁不开工**。〔评修〕1201 详设评审 8 条 issues 已修订落实,实质改动处标〔评修〕;新增候裁点 U-P9(Python 测试落点与域门),其余按评审改法直改,不自定案。

## 用户裁定(摘要,全文见归档档 prd.md 裁定记录)

| # | 裁定 |
|---|---|
| C6 | 五期逐期过审:本档过审后才开工 |
| C7 | 节点 760×760 尺寸上限**不放开**:节点保持现状尺寸,完整内容走铺满视图(归档 prd.md:289) |
| C11 | 分镜图人审迁入画布:需 App 新增审核桥动作,仅用户本人可点(归档 prd.md:293) |
| 1126 令 | 人审只有用户本人点击生效,会话禁代点(归档 design.md:264) |
| 第四期 U1=① 连带 | 自制 `WorkbenchTab` 页整页退役顺延到第三期人审落地之后(第四期 prd.md:39/52/95);本任务人审入口=纯增量,不删旧页 |

## Goal

第三期做完后(对应归档 prd.md R5/R6/R7 表「后」列):

1. **分镜表**:「详情」打开画布内铺满真表格——全部列横向滚动、首列冻结、可按列排序,点行进单镜详情(左表右详情),不离开画布;节点内紧凑列表镜号、场景、画面首句完整可见,不截断。
2. **分镜图片与人审**:磁贴按分镜画幅显示整幅(横幅图不裁切),占位字只在无图时出现;单镜详情=大图占满可用高度、保持原画幅(object-fit:contain)、右侧信息与动作;人审通过/驳回(含原因)在画布内完成,**仅用户本人点击生效**,结果与 App 数据一致,未审镜画布一眼可辨;「对比两帧/对比上一版」在画布内完成,不再弹 App 窗口。
3. **全文/编辑**:script/scriptPlan「全文」=画布内铺满文档视图;三型「编辑」=画布内文本域+保存,保存走桥动作回 App 存储,保存后节点内容与 App 数据一致(读回校验)。

**全部 AC(下方 Acceptance Criteria,共 13 条)通过。**

## R 现状与证据(1201 勘察;行号经起草会话 1201 工作树实读复核,勘察与现码不符处如实记)

### R5 分镜表

- **方向段**:归档 design.md:251-258(§8.4)。方案 A=放宽节点宽度上限、节点体内放多列表格(设计自注「与 C7 推荐相反」);方案 B(推荐)=点「详情」开画布内铺满表格视图(全部列横向滚动、首列冻结、可排序、左表右详情),一次取整章走引擎直读路由 shot_detail。PRD 原文=归档 prd.md:111-116。
- **现状**:A 要碰的尺寸上限在 `theme.js:311-320`(`STAGE_SIZE_CONSTRAINTS`:minSize 540 / maxSize 720 / hardMax 760 / targetRatio 1.0),且 C7 已裁「不放开」——A 与已裁事项相抵是现码可证事实。节点内紧凑行=`storyboard-table.js:34-43` 用 `payload.tableRows` 渲染两行制行;单行截断由 `stage-node.js:149-152`(`.ms-row .main/.sub` nowrap+ellipsis)造成。「详情」=统一壳铺满浮层(`detail.js:396-407` renderShell maximized:true;`overlay.js:51` `.ov-panel--max=calc(100vw-48px)`);整章清单模式 `chapterListHTML`(`detail.js:94-107`)每行给 序号/标题/台词/时长/状态——PRD 说「四项」,实渲染含 state 共五项(如实记)。
- **数据面**:`payload.tableRows` 类型声明 10 字段(index/scene/title/duration/shotSize/cameraMove/action/lines/sound/assets,`storyboard-pipeline-comfy.ts:67-70`,装配 `:285-298`,title=画面描述);归档 design.md:258 写「tableRows 已有 8 个字段」与现码不符(方向段 1128 写、代码后变,如实记)。渲染端另读可选 `row.id`(`storyboard-table.js:36`,缺 id 走行号对齐兜底 `detail.js:85-90`)。整章 16 列=`_shot_columns` 恰 16 列(镜号/场次/画面描述/视频描述/时长/景别/运镜/动作/朝向/空间关系/情绪/台词/旁白/音效/关联资产/绑定参考,`daoyan_data.py:535-562`);`GET /my_daoyan/shot_detail`(`daoyan_server.py:466-476`)**不带 shot_id 只回 8 字段清单行**(index/id/title[:18 截断]/duration/lines/state/imageReady,`daoyan_data.py:603-610`),16 列全量仅逐镜——「一次取整章 16 列」要么新聚合端点要么 N+1(F1)。详情浮层已在消费该路由(`detail.js:423-429` fetchShotDetail,引擎直读无令牌)。B 的承载壳与「点行进单镜详情」下钻-返回骨架已存在(`detail.js:505-514` 下钻过 resolveDetailRequest 单源;`:498-504` 返回清单)。
- **可复用**:①统一浮层壳 `overlay.js:205-252` open(铺满态/多层栈/Esc 栈顶/beforeClose);②详情浮层四模式骨架 `detail.js`(chapterShots/shot 双模式+行号对齐兜底+返回);③引擎直读路由 `/my_daoyan/shot_detail`;④`payload.tableRows` 装配段与两构建器契约;⑤右键菜单+DOM 按钮双入口同源范式(`stage-node.js:292-320` docButtons 单源、`:986-1046` 菜单收编)。

### R6 分镜图片与人审

- **方向段**:归档 design.md:260-265(§8.5)。磁贴 repeat(6,1fr)/aspect-ratio 3/4 改自适应列数横幅、占位字只在无图时渲染;单镜详情改左图右信息 object-fit:contain;人审=新增桥动作(通过/驳回+原因)→App 调既有审核函数,只有用户本人点击生效;磁贴与详情显示人审态、未审镜画布一眼可辨;对比=复用自研对比节点画布件或浮层内嵌,第三期设计时读两件源码后定(勘察员已读,证据在案)。PRD 原文=归档 prd.md:118-125 + C11(:293)。
- **现状【磁贴】**:`.ms-tiles` repeat(6,1fr)(`stage-node.js:134`)、`.ms-tile` aspect-ratio:3/4(`:135`)、`img` object-fit:cover(`:137`);占位字 `.ph` 恒渲染(`storyboard-panel.js:14-16` 恒输出 span,CSS `stage-node.js:138-139` inset:0)。磁贴状态点只有 hasVideo/hasImage 三色(`storyboard-panel.js:12`)。
- **现状【详情图】**:`.dt-shot-img` max-height:320px+contain(`detail.js:249-250`)。
- **现状【人审数据流(画布侧渲染缺口)】**:宿主每 5s 推快照逐镜带 humanApproved=storyboardImageHumanApproved 现算(`ComfyCanvasStudio.tsx:401-403`,轮询 5000ms `:441`);sidecar 落库 humanApproved(`bridge_sidepanel.py:92-94`),`GET /comfy/bridge/storyboards` 返回(`image_gen/server.py:1093-1096`);引擎侧队列硬门按它对账拦视频(`human-review-gate.js:36-92`,15s 保鲜)。画布磁贴渲染端**不消费**它——stage-node 轮询只读 data.queue/lastActions(`stage-node.js:772-798`),磁贴状态点只有三色。数据面已通到引擎页可取处,缺的只是渲染消费(勘察实证);页面 2s 轮询已拉同一快照(`stage-node.js:785` bridgeFetch)。
- **现状【人审写入口与「仅本人点击」实现】**:唯一写入口=`reviewStoryboardImage`(`storyboard-slice.ts:301-342` 实现;`studio-store-types.ts:138`「图片级人审唯一写入口」;grep 全库唯一 UI 调用点=`WorkbenchTab.tsx:82,871`,1201 复核),approved 必带 singleAppearancePassed、rejected 必带 reasons、写时对审核所见图字节算 SHA-256 指纹(`storyboard-slice.ts:323-328`);`updateStoryboard` 硬剥离 imageReview 防旁路(`storyboard-slice.ts:225`)。判据库纯函数=`storyboard-image-review-gate.ts:17-83`(issues/verifyStoryboardImageBytes 字节对账/全章聚合;VLM/自动结论永不计批准)。「只有用户本人点击生效」在现码的实现形态=写路径只可达于用户点击 handler、无第二调用方、无自动写面。
- **现状【桥动作注册范式】**:kind 闭集 ALLOWED_KINDS(`bridge_actions.py:27-66`,现无审核 kind)+DEDUPE_EXEMPT_KINDS(`:70-75`)+NOTE_CAP 2000(`:78`);页面侧 postAction 双入口(DOM 按钮 `stage-node.js:640-646`/右键 `:986-1046`)与详情浮层直发(`detail.js:526-529` bridge-action 分支)同通道;可等待新面 postActionAwaitable(`bridge-action.js:93-105`,第四期 P3 已入库);宿主消费 handler 映射(`ComfyCanvasStudio.tsx:290-322`)。
- **现状【对比两件】**:MyImageABCompare=canvas 自绘滑帘+放大镜,图经 /view type=temp 取(`my-image-ab-compare.js:57-59`),状态存 properties.myAbImage(`:39-48`),数据由引擎图节点执行 ui.abCompare→onExecuted 驱动(`:316-334`);MyVideoABCompare=DOM widget 双 video+rAF 帧对齐(`my-video-ab-compare.js:58-60/129-145`)。两件都是「引擎图节点执行才出数据」形态,按镜对比要先造图/造 A-B 引用(F4);py 注册=`my_nodes/__init__.py:189-190`。现行对比入口=详情浮层「对比两帧/对比上一版」(`detail.js:139-140`)→桥 compare-frames/compare-video→宿主 `index.tsx:357-362`→App ShotImageCompareDialog/ShotVideoCompareDialog(`index.tsx:517-532`)=PRD「弹 App 窗口」现状。
- **可复用**:①人审判据库 `storyboard-image-review-gate.ts`(纯函数三件);②唯一写入口 reviewStoryboardImage+读盘管道(comfyImageUrlToB64/readStoryboardImageB64);③快照 humanApproved 全链;④桥 kind 注册范式+postActionAwaitable;⑤浮层壳 overlay.js 与 DaoyanVideo 浮层播放件(`detail.js:521-526`);⑥对比两件+py 侧 temp 落盘范式。

### R7 全文/编辑迁入画布

- **方向段**:归档 design.md:267-270(§8.6)。全文=画布内铺满文档视图(markdown 渲染器已有);编辑=文本域+保存,保存走桥动作回 App 存储,保存后读回校验。PRD 原文=归档 prd.md:127-131。
- **现状【入口】**:DOC_VIEWER_KEYS 七型、DOC_EDITOR_KEYS=script/scriptPlan/storyboardTable(`stage-node.js:274-278`);五型「详情」已本地开浮层不过桥(`:618-622`);script/scriptPlan「全文」与三型「编辑」仍 postAction 回宿主→view-doc/edit-doc(`ComfyCanvasStudio.tsx:301-302`)→onViewNodeDoc(`index.tsx:270-289`,script/scriptPlan 落 setDocNodeId→NodeDocViewer `:502-515` 挂载)、onEditNodeDoc(`index.tsx:290-292`)→openNodeEditor→ScriptEditorDialog(`:533-543` 挂载)=PRD「App 弹窗」现状。
- **现状【markdown 渲染器】**:renderMarkdown(`common.js:88-94`,markdown-it 14.2.0 MIT vendor 内嵌,剥分节标记,breaks=false 回流成段),首帧纯文本回落+onMarkdownReady 重渲(`common.js:49-52`;`stage-node.js:946-952`);`.ms-md` 全套样式(`stage-node.js:113-131`);详情浮层「画面描述/视频描述」两列已走 md 渲染(`detail.js:41-42/111-114`)。
- **现状【保存既有路径(App 内闭环)】**:saveWorkflowNodeEdit(`useWorkflowNodeEditor.ts:238-309`)=script→saveAgentWorkData("scriptDraft");scriptPlan→auditDirectorPlanStructure 结构审计(**不过即拦** `:281-296`)+parseDirectorPlan+saveAgentWorkData("directorPlan")+saveScriptPlan;storyboardTable→validateStoryboardJson/parseStoryboardTable 分支(校验不过禁存,`:344-364`)。
- **现状【画布侧同步两机制】**:整图重注入 openStageWorkflowIntoCanvas(force)与 kept-modified 短路时的属性级热补丁 `__myStagePatch`(`stage-node.js:726-768`,载荷 JSON 等价跳写、5s 轮询幂等)。
- **现状【保存通道先例(第四期 P3 已入库)】**:POST `/comfy/bridge/workbench/project`(≤2MiB,413 拒绝不截断)→saveId→postActionAwaitable("workbench-save",saveId)(`workbench-loader.js:317-332`;页面 SAVE 消息 `:514-528`);note 上限 2000 字静默截断(`bridge_actions.py:78`)装不下文档全文——第四期 F4(prd.md:86)定谳约束。
- **起草缺口**:本件勘察在交付中**被截断**(reusable/openQuestions/evidence 尾段缺失);上方承重代码由起草会话按勘察点名补读实核(本会话实读,行号即上文)。勘察员为 R5/R6 各列 4 条开放问题、均带证据→已转化为 U-P1–U-P7;R7 的候裁点(U-P8)证据链由起草会话补齐(①暂存+saveId 管线实物在役可证;②纯动作被 NOTE_CAP 否,可证;③另写保存函数=叠层,可证)。R7 是否还有勘察员未列出的开放问题未知,开工前确认或补勘察(见起草缺口 §2)。

## Requirements

- **R-A 先勘察后动手**:每阶段动手前按本档证据复核行号(行号漂移如实记档,不按旧号硬改);开工前置逐项过;未裁点对应阶段不开工。
- **R-B 根修不叠层**:表格列集与取数一处在引擎数据面定,不在渲染端拼第二套;人审只挂既有唯一写入口(studio-store-types.ts:138),不新增存储面;文档保存管线从 useWorkflowNodeEditor 抽函数复用,不另写第二保存器;对比浮层直接读 mediaRef URL,不造第二数据面、不动在役图。
- **R-C 副作用管控**:每阶段机器门(见 Verification);工作流模板与布局零改;在役入口不替换(新增入口并列,第四期 P2「新增入口不替换在役入口」先例);App 面(旧页/编辑浮层/对比 dialog 组件)行为零变化。
- **R-D 范围隔离**:三阶段(T1/T2/T3)独立提交、独立可回退;他会话在途件(第四期任务档与其 P4/P5a 白名单件)不改;只写本任务档目录下的文件;不 git 提交(主会话入库)。

## 范围内

T1 分镜表(R5)→ T2 分镜图与人审(R6)→ T3 全文/编辑(R7)。顺序可按裁点结果调整;**人审(T2)是第四期 P5b 退役的闸门依赖,优先级最高**。

## 范围外

- **R8 预看成片**(画布内铺满播放器、当前版/上一版切换;归档 design.md:269-270)——勘察未覆盖=起草缺口(§1),本档不写其施工面;候补勘察后并入本任务或另立(候裁时定)。
- 第五期控件收编(R11);WorkbenchTab 整页退役(第四期 P5b 闸门,依赖本任务 T2 过验);App 侧 NodeDocViewer/ScriptEditorDialog/ShotImageCompareDialog/ShotVideoCompareDialog 组件本体删除(画布入口迁走后 App 页面是否仍用,退役另裁;本任务只改画布侧入口)。
- ComfyUI 原生界面与 ComfyUI 前端包本体;工作流模板与布局(本任务零改模板)。
- 他会话在途件:第四期任务档及其白名单件本档不改。

## Acceptance Criteria(勾选框全空,候施工;量法在下方 T1/T2/T3 各阶段「AC 量法定死」)

- [ ] **AC-T1-1 铺满真表格**(R5)——按 T1 量法。
- [ ] **AC-T1-2 紧凑列表去截断**(R5)——按 T1 量法。
- [ ] **AC-T1-3 取数面与降级**(R5)——按 T1 量法。
- [ ] **AC-T2-1 磁贴整幅+占位条件**(R6)——按 T2 量法。
- [ ] **AC-T2-2 详情大图左图右信息**(R6)——按 T2 量法。
- [ ] **AC-T2-3 人审写路与仅本人点击**(R6/1126 令)——按 T2 量法。
- [ ] **AC-T2-4 指纹与契约不降格**(R6)——按 T2 量法。
- [ ] **AC-T2-5 人审态显示、未审一眼可辨**(R6)——按 T2 量法。
- [ ] **AC-T2-6 对比迁入画布**(R6)——按 T2 量法。
- [ ] **AC-T2-7 人审硬门零放松**(R6)——按 T2 量法。
- [ ] **AC-T3-1 全文铺满文档视图**(R7)——按 T3 量法。
- [ ] **AC-T3-2 编辑保存与读回校验**(R7)——按 T3 量法。
- [ ] **AC-T3-3 零旁路与零持久化**(R7)——按 T3 量法。

## P0 约束(全程有效)

- **人审只有用户本人点击生效**(1126 令,会话禁代点):画布动作只是触发;写路径唯一可达于用户点击 handler,无第二调用方、无自动写面,以调用方白名单测试钉死;审核 kind 去重豁免随 U-P5。
- **F6 退役边界**:`WorkbenchTab.tsx`/`VisualContinuityReviewPanel` 不删不迁;T2 人审入口=纯增量;第四期 P5b 退役闸门依赖本任务 T2 AC 过验(第四期 prd.md:39/52)。
- **零改 ComfyUI 本体**:全部改动在 my_nodes 扩展/桥/宿主;引擎家 git 恒 0 改动(定制代码地图口径)。
- **页面侧一律 bridgeFetch**(`bridge-action.js:44-56`,令牌双读 401/403 作废重取)——sidecar 桥路由(/comfy/bridge/*)适用;〔评修〕存量例外如实记:详情浮层动作提交现走 detail.js 自有 `bridgePost`(`detail.js:331-345`,令牌经 /my_bridge/config、401/403 作废重取,与 bridge-action.js 同构)——机器例口径=**新增写面(T2 人审/暂存 POST)一律走 bridge-action.js bridgeFetch**,存量 bridgePost 例外不作违规;引擎直读路由(/my_daoyan/*)沿用现 fetch 直读范式(`detail.js:423-429`,引擎自身路由无令牌,不套桥鉴权)。
- **章节数据零浏览器持久化**(第四期三条铁律同款适用):铺满表格/人审态/文档编辑/对比浮层不写 localStorage/sessionStorage/IndexedDB;新增写面白名单只许 UI 偏好键,本任务预期为零;排序态与编辑草稿不落盘(刷新即失)。
- **白名单纪律**:改动只落各阶段白名单;范围外文件零改动;他会话暂存件绝不吸走;提交恒按路径;禁 push(候令)。
- **仓规照跑**:动手前对在役符号做 gitnexus impact(openDetail、submitBridgeAction、docButtons、postActionAwaitable、reviewStoryboardImage、saveWorkflowNodeEdit);提交前 detect-changes;HIGH/CRITICAL 先报告再动手。
- 同一思路两击停;真机步骤查空闲再动。

---

## 附:详设评审稿(1201 起草;输入=方向段 §8.4/§8.5/§8.6+勘察三件+第四期 P3 已入库范式;候裁点未裁不开工)

### F 评审定谳的事实(施工前必读;行号 1201 工作树实读)

- **F1 整章 16 列没有现成的一次取数端点。** `GET /my_daoyan/shot_detail` 不带 shot_id 只回 8 字段清单行(title[:18] 截断,`daoyan_data.py:603-610`);16 列全量(`_shot_columns`,`daoyan_data.py:535-562`)仅逐镜。方向段明文「一次取整章」(归档 design.md:258)=新聚合端点或 N+1——U-P2 的实体依据。
- **F2 磁贴人审态数据面已通,缺渲染消费。** 5s 快照 shots[].humanApproved 全链在役(`ComfyCanvasStudio.tsx:401-403`→`bridge_sidepanel.py:92-94`→`image_gen/server.py:1093-1096`→`human-review-gate.js`);页面 2s 轮询已拉同一快照(`stage-node.js:785`);磁贴渲染端不消费(`storyboard-panel.js:12` 只有 hasVideo/hasImage 三色)。
- **F3 人审写面唯一,画布入口只能挂上去。** 唯一写入口 reviewStoryboardImage(`storyboard-slice.ts:301`;`studio-store-types.ts:138`;全库唯一 UI 调用点 `WorkbenchTab.tsx:871`);updateStoryboard 硬剥离 imageReview(`storyboard-slice.ts:225`);判据库纯函数+字节对账在役(`storyboard-image-review-gate.ts:17-83`)。画布侧新增的只能是「触发面」(桥动作+宿主 handler),不是新写面。
- **F4 对比两件都不能直接复用为浮层件。** MyImageABCompare 是 canvas 自绘(onDrawBackground 绑节点画布,`my-image-ab-compare.js:39-63`),浮层内无现成挂点;两件的数据都靠引擎图节点执行 ui.abCompare 驱动(`:316-334`),按镜对比要先造图/造 A-B 引用落 temp——新增引擎写入面。浮层内嵌读 mediaRef 是零引擎写入的唯一路径。
- **F5 文档保存通道现成,note 装不下。** 第四期 P3 暂存+saveId+可等待动作管线在役(`workbench-loader.js:317-332/:514-528`,`bridge-action.js:93-105`);note 2000 字静默截断(`bridge_actions.py:78`);saveWorkflowNodeEdit 的审计/校验是 App 数据不变式(`useWorkflowNodeEditor.ts:281-296` 审计不过即拦、`:344-364` 分镜表校验不过禁存)。
- **F6 detail.test.mjs 契约面钉着现详情结构。** 41,229 字节;1201 实跑 **46/46 绿**(规划日基线,命令与输出见 Verification);T1/T2 改版处逐例盘点更新,契约全绿是机器门(勘察 R6 openQuestion4 的落法)。〔评修〕机器门扩为 stage-ui 全 `*.test.mjs` glob=**51 例**(detail 46+measure-sync 5,1201 实跑)——measure-sync.test.mjs 钉的正是本任务 T1/T2/T3 都要改的 stage-node.js 契约(1130 A-a/A-c 量高出栈+「measureNatural 全文件恰两处调用」调用点白名单,`measure-sync.test.mjs:5-14` 头注实读),只跑 detail 会漏。
- 〔评修〕**F8 生产路径 tiles 有第二装配,漏它磁贴 humanApproved 恒缺。** `stage-payload-map.ts:162-171`(`stage-payload-map.ts`;1125 tile.id 修复注释 `:164-165`「此前生产路径丢此字段→data-shot-id 恒空=行点击哑」先例即此件);画布主路径三处在 flowNodes 在场都走它(`ComfyCanvasStudio.tsx:415-417`、`:582-584` 的 buildPayloads 分支;`comfy-canvas-open-workflow.ts:123-125` 同款)。`storyboard-pipeline-comfy.ts:62` 注释自证「两路构建器都必须带」。只透传 `:321-331` 一路=主路径磁贴人审角标不亮(1201 评审定谳,起草会话实读复核)。
- 〔评修〕**F9 Python 域门分工:engines 域收 backend/comfyui/tests,my_nodes 域收 my_nodes/tests。** `run-python-tests.mjs` buildDomains 实读:engines args=`backend/comfyui/tests`、my_nodes args=`backend/comfyui/my_nodes/tests`;现有 `test_daoyan_server.py`/`test_bridge_actions.py` 全在 engines 域,`my_nodes/tests/` 下零 daoyan 测试(1201 实查 grep -ci daoyan=0)。Verification 只跑 my_nodes 域时,T1 新 daoyan 聚合测试与 T2 `test_bridge_actions.py` 改动的机器例都不被跑到——U-P9。
- 〔评修〕**F10 页面 2s 轮询不能当详情浮层数据源。** 轮询有守卫空转条件——仅 `.my-stage-body [data-live="queue"]` 在场(注释明示只单镜生产节点渲染)或 `.ms-action-note[data-state="submitted"]` 在场才 fetch(`stage-node.js:779-781` 实读),分镜面板人审场景两守卫都不在场;且轮询数据局部消费(applyLastActions+queue 徽章原位重填,`:789-795`),不落共享缓存;`shot_detail` 引擎路由逐字段实核不含 humanApproved(`daoyan_data.py:615-623`)。详情浮层人审条数据源改浮层自拉 bridgeFetch(1201 评审定谳)。
- **F7 my_nodes 域 Python 基线 995 passed 1 skipped。** 1201 实跑 exit 0;第四期档记 973,现数已漂,以本次实跑为规划日基线。〔评修〕engines 域(收 `backend/comfyui/tests`)1201 修订基线 **1287 passed 2 skipped 7 subtests passed,exit 0(本会话实跑,38.85s)**——测试落点与域门随 U-P9(F9)。

### 待用户裁定点(U-P1–U-P9;未裁对应阶段不开工)

| # | 要裁的事 | 可选项 | 建议 | 依据 |
|---|---|---|---|---|
| U-P1 | **铺满表渲染载体与列集**(T1) | ①自绘真表(`<table>`+sticky 首列+点击排序),列集=引擎 shot_detail 16 列——PRD 三要求(全列横滚/首列冻结/可排序)一次满足;代价=新渲染件+整章取数面(联动 U-P2)。②复用 markdown 真表( `.ms-md`,tableRows 10 字段)——零新载体、载荷现成;但 markdown-it 无冻结/排序交互,仍要外层自绘,且 10 字段≠「全部列」。③自绘真表+tableRows 10 字段——交互满足、列不全 | ①(16 列) | 归档 prd.md:116 原文「画布内铺满的真表格:全部列可横向滚动、首列冻结、可按列排序」;markdown 载体无交互能力(`common.js:88-94` 纯渲染);16 列数据面在役(`daoyan_data.py:535-562`,详情浮层逐镜在消费 `detail.js:423-429`) |
| U-P2 | **整章取数面**(T1) | ①复用现有路由不带 shot_id——零新增端点;但实测只回 8 字段清单行且 title[:18] 截断(F1),16 列全量只能逐镜 N+1(≈40 镜=40 请求)。②新增整章 16 列聚合(纯函数聚合 _shot_columns+路由旁挂新 GET,my_nodes 域纯函数可测范式在役)——一次取整章、列全;代价=my_nodes 新端点+测试 | 随 U-P1:落①(16 列)则取②;落③(10 字段)则取① | 「一次取整章」是方向段明文(归档 design.md:258);N+1 与 title[:18] 截断都不是表格视图数据面;远端态按 T1 量面矩阵声明(路由读引擎机 App home,`daoyan_server.py:48-52`) |
| U-P3 | **A 方案(节点内真表)是否翻 C7**(T1) | ①不翻,C7 维持,铺满视图唯一方案——零冲突。②翻 C7 放宽上限——须连带评估 syncSize 方形趋宽逻辑(`stage-node.js:926-930` h>w 拓宽趋方)+STAGE_SIZE_CONSTRAINTS 三档(`theme.js:311-320`),并复跑布局不动点门;与 09-13「正方形常理尺寸」裁定相抵 | ① | C7 用户裁定在档(归档 prd.md:289)且方向段自注 A「与 C7 推荐相反」(归档 design.md:255);若明令翻案,两处(theme.js+syncSize)必须一并改,不许半改态 |
| U-P4 | **紧凑列表「画面首句完整可见」验收量法口径**(T1) | ①以实渲染路径量:验收样本正文控制在 STAGE_MEASURE_HTML_LIMIT(100000 字符,`stage-node.js:450-452`)内,DOM 实测首句无截断;另补一条点验=超限回落态(帽估路径)不新增截断回归。②允许帽估回落并要求「回落也不截断」——等于改回落语义,牵动 1130 冒烟根修 A-c 的性能治点(超限恒溢出+帽截断,`stage-node.js:446-467`) | ① | 早退帽估是 1130 性能根修的既定语义,②为一条 UI 验收松动性能治点=叠层;分镜表节点正文(≤40 行)远低于 10 万字符阈值,样本可控 |
| U-P5 | **审核 kind 的去重豁免与「仅本人点击」保真形态**(T2) | ①新 kind 进 ALLOWED_KINDS 且进 DEDUPE_EXEMPT_KINDS——逐镜逐次点击都必须送达;宿主 handler 唯一映射到既有 reviewStoryboardImage,不新增写函数。②不豁免(同 kind 未消费以最新为准)——逐镜连点/两镜同拍连审会丢中间次,审错镜风险 | ① | 审核是写操作不是状态同步,丢弃=审错镜;DEDUPE_EXEMPT_KINDS 既有语义就是「每次点击都必须送达」(`bridge_actions.py:70-75`);「仅本人点击」代码侧落法与现形态同构(现唯一链=WorkbenchTab.tsx:871→VisualContinuityReviewPanel.tsx:166-188 用户点击 handler;画布侧=点击 handler→postActionAwaitable→宿主 handler→reviewStoryboardImage,全链无定时器/轮询触发) |
| U-P6 | **人审态的写入口、磁贴态来源与「一眼可辨」载体**(T2) | 写入口:①复用 reviewStoryboardImage(指纹/判据链完整,唯一写入口不变)②画布侧新面(破唯一写入口=叠层)。磁贴态:①吃 5s 快照 humanApproved(现成全链,零新增字段;tiles 装配加透传一处)②新载荷字段(新增同步面)。视觉载体:①磁贴独立人审角标+详情浮层人审条(不动现三色状态点语义)②现状态点四色化(改 hasVideo/hasImage 三色语义) | 全按① | `studio-store-types.ts:138` 唯一写入口纪律+updateStoryboard 硬剥离已把旁路堵死(`storyboard-slice.ts:225`);磁贴态①链路每环都在役(F2,勘察实证「缺的只是渲染消费」);载体①不动现语义,角标恒显不 hover=整图视图一眼可辨。角标色/位置施工定,只裁「独立角标层」形态 |
| U-P7 | **对比件方案**(T2,方向段「读两件源码后定」) | ①浮层内嵌读 mediaRef:统一壳开对比浮层,直接读本镜图片/视频 URL(shot_detail 已带 imageUrl/videoUrl,`daoyan_data.py:620-621`);零新增引擎写入、不动在役图、不动 temp 语义;代价=MyImageABCompare 滑帘/放大镜是 canvas 自绘、浮层无挂点,滑帘交互要改写成 DOM 版(浮层内),视频侧双 video 并排可参照 MyVideoABCompare 的 DOM 形态实现。②复用自研画布件按镜喂 temp:要造图/造 A-B 引用落 temp(新增引擎写入面),且与「在役图不动」「分镜域零实体」纪律相抵 | ① | 勘察员已读两件源码(F4):②按镜喂 temp 与 09-15「分镜域零实体」及零改纪律相抵;①零引擎写入。做法=新 DOM 对比件(不 import 节点件本体);入口=详情浮层既有两钮改本地直开,不再发 compare-frames/compare-video;index.tsx 宿主钩子与 App dialog 组件保留不删(在役边界) |
| U-P8 | **R7 编辑保存通道与 scriptPlan 审计**(T3) | ①暂存+saveId+可等待动作(第四期 P3 落地范式):文本 POST 暂存(≤2MiB,413 拒绝不截断)→saveId→postActionAwaitable→宿主取件→调既有 saveWorkflowNodeEdit 同管线;scriptPlan 审计(auditDirectorPlanStructure 不过即拦)与分镜表校验照走。②纯动作 note 直带文本——note 2000 字静默截断(`bridge_actions.py:78`),剧本全文必截断(F4 定谳)。③画布侧另写保存函数绕开 saveWorkflowNodeEdit——审计/校验/replaceStoryboardsForEpisode 等不变式全要复制=叠层 | ①(含审计照拦) | ①整条管线今天在役(`workbench-loader.js:317-332/:514-528`),复用=R-B;②被 NOTE_CAP 直接否;③破「保存后节点内容与 App 数据一致」(审计与校验是 App 数据不变式的一部分);读回校验=保存回执后 5s 保鲜链回注(kept-modified 时 __myStagePatch 热补丁,`stage-node.js:726-768`) |
| U-P9 | 〔评修〕**Python 新测试落点与域门**(T1/T2) | ①新测试落 `apps/backend/comfyui/my_nodes/tests/` 且 T1 白名单路径改写,Verification 单跑 my_nodes 域不变——daoyan_data/daoyan_server 模块就在 my_nodes/,测试随模块;但 bridge_actions.py 在 comfyui/ 根、其测试现状在 engines 域,T2 的 `test_bridge_actions.py` 改动仍不被 my_nodes 门跑到。②Verification 补 engines 域门(1201 修订基线:1287 passed 2 skipped 7 subtests passed,exit 0,本会话实跑),现有 test_daoyan_server/test_bridge_actions 与新测试全被跑到;代价=收官门多跑一个域(实测 38.85s) | ② | engines 域收集 `backend/comfyui/tests`、my_nodes 域收集 `backend/comfyui/my_nodes/tests`(run-python-tests.mjs buildDomains 实读,F9);test_daoyan_server.py/test_bridge_actions.py 现全在 engines 域、my_nodes/tests 下零 daoyan 测试(1201 实查);T1 与 T2 的 Python 改动面横跨两目录,只跑 my_nodes 域两者都漏;engines 域基线 1201 实跑通过 |

### 阶段划分(三阶段,每阶段独立提交、独立可回退;白名单按建议值写,裁点改选时随裁决增删)

**T1 分镜表(R5;依赖 U-P1/U-P2/U-P3/U-P4)**

- 白名单(闭合,U-P1=①/U-P2=② 口径):
  - `apps/backend/comfyui/my_nodes/web/stage-ui/detail.js`(整章表格模式+左表右详情布局)
  - `apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs`(契约改版)
  - `apps/backend/comfyui/my_nodes/web/storyboard-table.js`(紧凑行模板:画面首句解除截断)
  - `apps/backend/comfyui/my_nodes/web/stage-node.js`(`.ms-row` 局部 CSS:仅画面首句字段解除 nowrap/ellipsis;尺寸上限与 syncSize 零改动=C7/U-P3①)
  - `apps/backend/comfyui/my_nodes/daoyan_data.py`、`daoyan_server.py`(整章 16 列聚合纯函数+GET 路由,U-P2②;U-P2 改①则此两项出白名单)
  - 〔评修〕Python 测试件落点随 U-P9:①=`apps/backend/comfyui/my_nodes/tests/`;②=维持 `apps/backend/comfyui/tests/`(现目录=engines 域,my_nodes 域门收不到,F9)——随施工定名
- 做法:
  - 表格视图=详情浮层新增整章表格模式(chapterShots/shot 之外),挂统一壳 maximized:true 恒铺满(`detail.js:396-407` 现状语义);全列横向滚动容器+首列(镜号)sticky 冻结+表头点击排序(升/降切换;排序态不落盘=P0)。
  - 点行=既有 shot-detail 下钻过 resolveDetailRequest 单源(`detail.js:505-514`);「左表右详情」=表格态双栏布局(表格区+详情栏);返回钮回表格态(既有 back-list `:498-504` 扩展)。
  - 数据(U-P2②):新 GET 路由一次取整章 16 列(纯函数复用 `_shot_columns` 不复制);失败降级=现清单模式(chapterShots 现有数据面)+可读提示,不静默空表。**远端/平台量面矩阵**(照第四期 P6 样式):Mac 本机引擎=主量面;路由读引擎机 App home(`daoyan_server.py:48-52`),Windows 布局未覆盖=路由带 error 字段降级(现码同款);远端态未验前开关置不可用/降级提示,如实标「未验」,不静默空表。
  - 紧凑列表:画面首句=画面描述第一句(分句符 。!?;与换行),完整渲染不 ellipsis(允许多行);场景与镜号同不截断;台词/动作/音效/资产 sub 行截断语义保留(PRD 只要求三项完整可见)。缺 id 行号对齐兜底保持(`detail.js:85-90`)。
- AC 量法定死:
  - [ ] **AC-T1-1** 打开「分镜表→详情」=铺满态浮层(宽=calc(100vw-48px),`overlay.js:51`);16 列逐列 scrollIntoView 可达(横向滚动断言);首列冻结(sticky 断言+横滚后镜号列仍可见);表头点击排序升/降切换(渲染序断言);点行进左表右详情单镜视图,返回回表;全程 `performance.timeOrigin` 前后一致(未离开画布)。载体与列集按 U-P1 裁定值量。
  - [ ] **AC-T1-2** 60 字画面描述样本×40 镜:渲染后「画面首句」textContent 与源文首句全等、无 ellipsis 生效(scrollWidth==clientWidth);超长场景名样本同断言;量高路径按 U-P4 裁定口径(①时另验超限回落态不新增截断)。
  - [ ] **AC-T1-3** 整章一次取(U-P2 裁定面);停引擎后打开表格=可读降级提示+清单模式可用(机器例);远端态矩阵按 T1 做法声明,未验面如实标「未验」。

**T2 分镜图与人审(R6;依赖 U-P5/U-P6/U-P7;第四期 P5b 闸门依赖本阶段)**

- 白名单(闭合,U-P6=全①/U-P7=① 口径):
  - 磁贴:`apps/backend/comfyui/my_nodes/web/stage-node.js`(磁贴 CSS)、`apps/backend/comfyui/my_nodes/web/stage-ui/storyboard-panel.js`(占位字条件渲染+人审角标)
  - 〔评修〕宿主载荷(两路构建器都必须带,`storyboard-pipeline-comfy.ts:62` 注释即此纪律):`apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts`(tiles 装配 `:321-331` 加 humanApproved 透传,与 shots 现算同源 storyboardImageHumanApproved)**与生产路径第二装配 `apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.ts`(`:162-171`;1125 tile.id 修复注释 `:164-165` 先例即此件——画布主路径 `ComfyCanvasStudio.tsx:415-417`/`:582-584`、`comfy-canvas-open-workflow.ts:123-125` 在 flowNodes 在场都走它)**及 `stage-payload-map.test.ts`;漏此一路=主路径磁贴 humanApproved 恒缺、AC-T2-5 角标不亮(F8,1201 评审定谳)
  - 详情:`apps/backend/comfyui/my_nodes/web/stage-ui/detail.js`(左图右信息布局+人审条+对比入口改本地;人审条数据源=浮层自拉 bridgeFetch,见 T2 做法〔评修〕)与 detail.test.mjs
  - 〔评修〕对比:`apps/backend/comfyui/my_nodes/web/stage-ui/compare.js`(新,浮层内 DOM 对比件:图片滑帘+视频并排;不 import 节点件本体)及契约测试 `apps/backend/comfyui/my_nodes/web/stage-ui/compare.test.mjs`(与 Verification 网页扩展 glob 门对应)
  - 桥:`apps/backend/comfyui/bridge_actions.py` 及 `test_bridge_actions.py`(新审核 kind,ALLOWED_KINDS+DEDUPE_EXEMPT 随 U-P5);`apps/backend/image_gen/server.py`(审核载荷暂存路由,路由名施工定,照 bridge_inbox 原子落盘范式)
  - 宿主:`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx` 及测试(handler 映射)、`apps/frontend/components/panels/studio/index.tsx`(新 sidebarActions 钩)
  - `apps/backend/comfyui/my_nodes/web/bridge-action.js`:预期零改动(postAction/postActionAwaitable 已够);施工若需新增随件,带标注补正(第四期 P3 白名单补正先例)
- 做法:
  - 磁贴:repeat(6,1fr)/aspect-ratio:3/4 改按宽度自适应列数横幅画幅;img 按画幅整幅显示(AC 按「横幅样本图整幅可见不裁左右」量);占位字 `.ph` 只在无图磁贴渲染(模板条件,CSS 不动)。
  - 〔评修〕人审态渲染:磁贴独立人审角标(新元素,data 属性挂态,不 hover 恒显)+详情浮层人审条;磁贴数据源=tiles.humanApproved(5s tick 回注,两路装配见白名单);**详情浮层数据源=浮层自拉 `bridgeFetch("/comfy/bridge/storyboards")`(打开浮层时+人审回执后各拉一次)——页面 2s 轮询有守卫空转(`stage-node.js:779-781`,queue 活位仅单镜生产节点渲染)且数据局部消费不落共享缓存、shot_detail 引擎路由不含 humanApproved(F10),join 不成立,1201 评审定谳;备选=改造轮询器守卫+共享缓存(stage-node.js 改动面随白名单标注),默认不取**;引擎路由 /my_daoyan 零改动。
  - 〔评修〕人审写路:详情浮层人审条「通过/驳回」→点击 handler→暂存 POST(**统一走 bridge-action.js `bridgeFetch`**——存量 detail.js `bridgePost`(`:331-345`)是与 bridgeFetch 同构的既有例外,P0 如实记;新增写面守纪律)→暂存路由(载荷 {shotId,status,singleAppearancePassed,reasons};结构化载荷不走 note 编码)→saveId→postActionAwaitable("storyboard-review",saveId)→宿主 handler:取件、校验 shotId/章与动作 origin 一致→宿主读存盘原图字节(readStoryboardImageB64 管道)→reviewStoryboardImage(**指纹=存盘原图字节**,不是画布缩略图)→回执;驳回浮层必填原因(空=钮禁用)、通过必勾「具名角色各只出现一次」——与 App 面同契约,校验在写入口(`storyboard-slice.ts:313-321`),画布侧只透传不重复实现。会话禁代点=宿主 handler 只挂桥动作消费映射,不暴露给任何轮询/定时/自动路径(调用方白名单测试)。
  - 审核后态更新:回执+5s 快照翻转;动作反馈走 1128 R4 既有体系(lastActions 终态归因,`stage-node.js:790`)。
  - 对比(U-P7①):详情浮层两钮改本地直开对比浮层;数据=shot_detail imageUrl/videoUrl;**上一版/关键帧引用取数面施工前实核**(App store 的 candidates/关键帧面,浮层只吃 URL——起草缺口 §4);不再发 compare-frames/compare-video;`index.tsx:357-362` 宿主钩子与 App dialog 组件保留不删。
  - WorkbenchTab 零改动(F6);旧页人审面板与画布入口并存,写同一唯一入口,一致性由同一 store 保证。
- AC 量法定死:
  - [ ] **AC-T2-1** 16:9 样本图磁贴整幅可见不裁左右(DOM 读数+截图双证);〔评修〕非横幅样本:竖幅(3:4)样本图磁贴 contain 整幅可见不裁切、不溢出磁贴框(与「整幅」目标一致,1201 评审建议口径;DOM 读数+截图);有图磁贴 DOM 无 `.ph` 节点、无图磁贴有(机器断言)。
  - [ ] **AC-T2-2** 单镜详情=左图右信息;图占满可用高度、保持原画幅(contain);320px 上限语义退役(max-height 不再钉死)。
  - [ ] **AC-T2-3** 画布通过/驳回→reviewStoryboardImage 落库(imageReview.status/reasons/singleAppearancePassed 与提交一致);grep 契约:reviewStoryboardImage UI 调用点=WorkbenchTab+画布 handler 两处(1201 现数一处+新增一处),无第三处;宿主 handler 无轮询/定时触发路径(代码检索+测试断言)=仅用户本人点击生效;同 kind 重复提交行为按 U-P5 裁定值验。
  - [ ] **AC-T2-4** contentSha256=存盘原图字节哈希(与 App 面审同一张图同指纹);驳回无原因被拒、通过未确认单次出现被拒(写入口校验,机器例);storyboard-image-review-gate.ts/human-review-gate.js 零改动(既有测试全绿)。
  - [ ] **AC-T2-5** 未审镜磁贴角标+详情人审条「待审」在画布整图视图下可辨(截图);画布通过后≤10s(两轮 5s 快照)磁贴角标翻转;〔评修〕详情人审条翻转=浮层开时人审回执后浮层重拉快照即翻转(浮层自拉 bridgeFetch 读数,不依赖页面 2s 轮询——F10);App 面同一镜态一致(同 store)。
  - [ ] **AC-T2-6** 「对比两帧/对比上一版」在画布浮层内完成(compare-frames/compare-video 零发出,宿主钩子零触达);App 窗口零弹出(timeOrigin 一致)。
  - [ ] **AC-T2-7** 画布审过的镜发车被硬门认可、未审镜仍拦(human-review-gate.js 队列对账机器例照跑);App 面人审与画布面互认(同一 imageReview)。

**T3 全文/编辑(R7;依赖 U-P8)**

- 白名单(闭合):
  - `apps/backend/comfyui/my_nodes/web/stage-node.js`(DOC_VIEWER_KEYS 的 script/scriptPlan 摘出过桥改本地铺满;DOC_EDITOR_KEYS 三型编辑本地开浮层)
  - `apps/backend/comfyui/my_nodes/web/stage-ui/doc.js`(新:铺满文档视图+文本域编辑浮层;markdown 复用 common.js renderMarkdown)与 `doc.test.mjs`(新契约)
  - `apps/backend/comfyui/my_nodes/web/common.js`:预期零改动
  - `apps/backend/comfyui/bridge_actions.py` 及 `test_bridge_actions.py`(新 kind stage-doc-save:ALLOWED_KINDS+DEDUPE_EXEMPT「每次保存必须送达」)
  - `apps/backend/image_gen/server.py`(文档暂存路由,与 T2 审核暂存同管线不同段,路由名施工定)
  - 宿主:`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx` 及测试、`apps/frontend/components/panels/studio/index.tsx`(新钩)
  - `apps/frontend/components/panels/studio/useWorkflowNodeEditor.ts`(把 saveWorkflowNodeEdit 三型保存管线抽成可复用函数(kind,text,episodeId,projectId);App ScriptEditorDialog 路径行为零变化)及测试
- 做法:
  - 全文:script/scriptPlan「全文」从过桥改本地开铺满文档视图(view-doc 本地分支 `stage-node.js:618-622` 扩两型;首帧回落+onMarkdownReady 重渲机制现成 `common.js:49-52`);`index.tsx:270-289` onViewNodeDoc 的 script/scriptPlan 分支保留作 kept-modified 存量画布兜底(`:268` 注释同款);NodeDocViewer 组件与挂点不删。
  - 编辑:三型「编辑」本地开铺满文本域浮层(预填现载荷文本);保存=POST 暂存({stageKey,text})→saveId→postActionAwaitable("stage-doc-save",saveId)→宿主取件→调抽出的保存管线(script→saveAgentWorkData("scriptDraft");scriptPlan→审计不过即拦+parseDirectorPlan+saveAgentWorkData("directorPlan")+saveScriptPlan;storyboardTable→validateStoryboardJson/parseStoryboardTable 校验不过禁存)→回执 ok/失败原因;失败原因回显浮层不静默(审计文案与 App 面同源)。
  - 读回校验:保存回执后 5s 保鲜链回注新载荷(整图重注入,kept-modified 时 __myStagePatch 属性级热补丁 `stage-node.js:726-768`)。
  - 零浏览器持久化:编辑草稿不落 localStorage;关闭浮层有未存改动=画布内确认(二期已建机制),不用浏览器原生 confirm。
- AC 量法定死:
  - [ ] **AC-T3-1** script/scriptPlan「全文」本地铺满文档视图(md 标题/分隔线/引用成型,`common.js:88-94` 渲染);script/scriptPlan 型 view-doc 桥动作零发出;NodeDocViewer 零挂载;timeOrigin 一致。
  - [ ] **AC-T3-2** 三型各一例:script 保存后 saveAgentWorkData("scriptDraft") 落盘与浮层文本一致;scriptPlan 审计不过的文本被拒且回显审计错误(构造不通过样本,机器例)、通过样本保存成功且 saveScriptPlan 落库;storyboardTable 校验不过禁存(机器例);保存后≤10s 节点正文与 App 存盘内容字符串一致(保鲜回注)。
  - [ ] **AC-T3-3** 画布保存链零 App 之外写入(桥暂存件为唯一中间面,宿主消费后吊销);localStorage/sessionStorage/IndexedDB 零新增写(契约断言);App 面编辑浮层行为零变化(App 侧回归)。

### 里程碑与回退

- 每阶段独立提交。T1/T3 回退=按路径 `git revert` 单笔;T2 代码可回退,**已写入的 imageReview(含指纹)不随代码回退**,保留为历史事实(追加语义,与第四期 P3 存盘同款记账)。
- T2 是第四期 P5b 的闸门依赖:本阶段 AC 全过并记档后,第四期才可启动 P5b 退役评估(U1=①)。

### Verification(入口按 `docs/engineering/TESTING_ENTRYPOINTS.md`;规划日基线=1201 实跑)

| 改动类型 | 入口(均在 apps/ 执行,除注明) | 期望 |
|---|---|---|
| my_nodes 网页扩展 | 〔评修〕`cd apps/backend/comfyui/my_nodes/web/stage-ui && node --test *.test.mjs`(glob 全量:detail+measure-sync+新件 doc.test.mjs/compare.test.mjs——measure-sync 钉的正是 T1/T2/T3 都改的 stage-node.js 契约,1130 A-a/A-c+调用点白名单,F6) | **1201 修订基线 51/51 绿(detail 46+measure-sync 5,本会话实跑)**;改版处逐例更新,全 pass 0 fail |
| my_nodes Python | `cd apps && npm run test:py -- --domain my_nodes` | **1201 基线 995 passed 1 skipped,exit 0(本会话实跑)**;改后无新增失败;〔评修〕该域只收集 `backend/comfyui/my_nodes/tests`(F9)——落点随 U-P9,落②时下行 engines 门同跑 |
| 〔评修〕engines Python(U-P9 落②生效) | `cd apps && npm run test:py -- --domain engines` | **1201 修订基线 1287 passed 2 skipped 7 subtests passed,exit 0(本会话实跑,38.85s)**;改后无新增失败;覆盖 `backend/comfyui/tests/` 下的 test_daoyan_server.py/test_bridge_actions.py 与 T1/T2 新测试 |
| 前端 TS | `cd apps && npm run test:related -- <改动文件>`;`npm run typecheck`;收官 `npm run test:all -- --skip-release` | exit 0 + quality-gate-report.json(基线开工前记录,1201 未跑) |
| gitnexus 仓规 | 动手前 impact(P0 列的在役符号);提交前 detect-changes | 报告落任务档;HIGH/CRITICAL 先报告再动手 |
| 真机(Mac 本机引擎,装机版目标验收) | T1/T2/T3 真机读数落任务档 `research/` | AC-T1-1…AC-T3-3 读数表与截图 |
| 工作流模板 | 本任务零改模板(不预期);若施工连带,照第四期门补跑 preflight_gate+test:workflow+布局不动点 | — |

## 开工前置

- [ ] 用户裁 U-P1–U-P9(未裁对应阶段不开工)。
- [ ] 用户过审本 PRD+详设(C6 逐期过审)。
- [ ] 读全归档档 design.md §8.4–§8.6 与本档「R 现状与证据」。
- [ ] 〔评修〕stage-ui 全 test.mjs 契约例(detail 46+measure-sync 5=51,1201 修订基线)与本任务改版处对应盘点,落任务档(F6)。
- [ ] test:related/typecheck 规划日基线记录(1201 未跑,如实留)。
- [ ] R7 起草缺口确认(§2):勘察员 openQuestions 尾段是否还有未列开放问题;若无补充,U-P8 即 R7 全部候裁点。

## 起草缺口(如实记)

1. **R8 预看成片未勘察。** 第三期定义含它(归档 prd.md 范围内「分镜表/分镜图片/全文编辑/预看成片/人审迁入画布」;方向段 §8.6 末条),但勘察员只交付 R5/R6/R7 三件。本档范围外,候补勘察后并入或另立。
2. **R7 勘察件在交付中被截断**(reusable/openQuestions/evidence 尾段缺失)。承重代码起草会话已补读实核(上文行号),U-P8 证据链补齐;R7 是否还有勘察员未列出的开放问题未知,开工前确认。
3. **test:related/typecheck 基线 1201 未跑**(改动面未定,非本档必跑);开工前按最终白名单记录。
4. **T2「对比上一版」的上一版/关键帧引用取数面未追到落地。** 现行 compare-video 由 App 侧 ShotVideoCompareDialog 吃 videoCandidates(`index.tsx:525`);画布浮层的取数路径(快照附带/新引擎路由/宿主暂存)勘察与起草都未实核,施工前先查清并落任务档,不猜。
