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
4. 〔1202 并入〕**预看成片**(R8;原列范围外/起草缺口 §1,主会话 1202 当场裁定并入本任务为 T4):单镜视频生产节点「打开预看成片」在画布内铺满播放器、当前版/上一版切换;不再唤起系统外部播放器(归档 design.md:269-270 方向段)。

**全部 AC(下方 Acceptance Criteria,共 18 条:T1 3+T2 7+T3 3+R8 5;R8 五条为 1202 并入后增补)通过。**〔1202 施工实况:T1–T4 代码全部入库,机器门全绿;**装机版真机验收未做**——18 条里只有 AC-T1-3(其量法=机器例)勾,其余 17 条真机项未量、留空不虚勾,见文末「1202 施工实况与待验收」〕〔1203 更新:两轮装机版真机读数出数后(r1=1202 晚 `7267be46` 包,r2=1203 凌晨整改后 `03792a2f` 包)改写勾选态——**勾 8**(AC-T1-1/T1-3/T2-2/T3-1/R8-1/R8-3/R8-4/R8-5)、**留空 10**(量法含未量项,各条尾注分列已过部分与未量原因);**Goal 未全达**:留空 10 条多为本机无样本/人审须用户本人点击所限,另 F-3 降级清单点行无返回钮真机未过(在役缺陷,见「整改实况」);逐条见文末「整改实况·勾选态(1203)」〕〔1203 r3 更新:F-3b 补修(`fa1515f71`)后 r3 真机复验=F-3「有返回钮」与评审残留②两跑一致过、AC13①–⑤/AC-P4①② 与 R8 抽查无回归;**勾选态维持勾 8/留空 10**(无条目翻转;AC-T1-3 的在役缺陷注记销账),逐条见文末「1203 凌晨补修」〕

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

T1 分镜表(R5)→ T2 分镜图与人审(R6)→ T3 全文/编辑(R7)→〔1202 并入〕T4 预看成片(R8)。顺序可按裁点结果调整;**人审(T2)是第四期 P5b 退役的闸门依赖,优先级最高**。

## 范围外

- ~~**R8 预看成片**(画布内铺满播放器、当前版/上一版切换;归档 design.md:269-270)——勘察未覆盖=起草缺口(§1),本档不写其施工面;候补勘察后并入本任务或另立(候裁时定)。~~〔1202 更新:**已并入本任务为 T4**——主会话 1202 当场裁定口径,施工提交 dfb248178;白名单/做法/AC 量法见阶段划分「T4/R8」节;无独立勘察件,结论以提交说明为准〕
- 第五期控件收编(R11);WorkbenchTab 整页退役(第四期 P5b 闸门,依赖本任务 T2 过验);App 侧 NodeDocViewer/ScriptEditorDialog/ShotImageCompareDialog/ShotVideoCompareDialog 组件本体删除(画布入口迁走后 App 页面是否仍用,退役另裁;本任务只改画布侧入口)。
- ComfyUI 原生界面与 ComfyUI 前端包本体;工作流模板与布局(本任务零改模板)。
- 他会话在途件:第四期任务档及其白名单件本档不改。

## Acceptance Criteria(勾选态=**1203 按三轮装机版真机读数改写**;量法在下方 T1/T2/T3/T4 各阶段「AC 量法定死」。1202 施工只做了机器门与本机合成页浏览器自检;其后三轮真机出数——**r1**=1202 晚验收 `research/real-machine-acceptance-1202.md`(装机 `7267be46` 包),**r2**=1203 凌晨整改后复验 `research/real-machine-acceptance-1202-r2.md`(装机 `03792a2f` 包),**r3**=1203 凌晨 F-3b 补修后复验 `research/real-machine-acceptance-1203-r3.md`(装机 `c2b900f6` 包;派单只含 F-3b/残留②/回归/R8 抽查)。改写口径:**真机量过且过的才勾;量法含未量项的一律留空,尾注分列已过部分与未量原因**;机器例/合成页读数只作尾注依据,不单独构成勾选(AC-T1-3 除外——其量法本就定义为机器例)。「〔1202:…〕」为 1202 收官记账原文,保留)

- [x] **AC-T1-1 铺满真表格**(R5)——按 T1 量法。〔1202:机器例+合成页自检过(`detail.test.mjs:897/:1014/:1035`;铺满几何 calc(100vw-48px)、溢出态首列/表头横纵滚后贴边 1px、排序升/降、双栏 852/656、返回撤栏);真机未量(装机版几何/横滚/冻结实测/timeOrigin,提交 7b426defc 自记待验收员)〕〔**1203 r1 真机过→勾**(r1 件 phase3·2,装机 `7267be46` 包,真实鼠标):面板 [24,24,1872,1002]==calc(100vw−48px)×calc(100vh−48px)(视口 1920×1050);16 个 th=镜号/场次/画面描述/视频描述/时长/景别/运镜/动作/朝向/空间关系/情绪/台词/旁白/音效/关联资产/绑定参考,19 行×16 格;窗格 clientW 1821/scrollW 3848/最大 scrollLeft 2027,真实滚轮→scrollLeft 2027.5 末列「绑定参考」可见;th0/td0 position:sticky;left:0,滚到最右仍可见;真实点「时长」th→aria-sort=ascending、渲染序单调,再点→descending;点行→`.dt-split` 双栏(1032.09px 793.914px)、右栏显示所选镜 #06;「◀ 返回整章表」→右栏移除、排序保持;timeOrigin 前后一致。**整改包 `03792a2f` 未复量**(r2 范围只含 R8/F-3/回归)——记账员 diff 核过:九笔对 `detail.js` 的增删行不触表格段选择器(`dt-table`/`dt-split`/`sticky`/`aria-sort`/`chapterTableHTML` 零命中),F-3 只把单镜正文返回钮改为与失败面共用 `backButtonHTML`(提交自述行为不变),表格机器例 r2 照跑仍绿(stage-ui 96/96)〕〔**1203 r3(补修包 `c2b900f6`)只追加加旁证,维持勾**:r3 G.1 附加点验——引擎在时真实点 storyboardTable「详情」→「整章分镜表」19 行×16 列、表头 16 项同、`GET /my_daoyan/shot_table` 200;停引擎后真实点表格首行→右栏 `[data-live="shot-pane"]` 显示「引擎不可达(未启动或网络不通)」(评审意见③的真机对照),左表 19 行仍在、选中行 `sb-chapter-001-001`(表格态右栏无返回钮=设计如此,表没被顶掉)。**量法其余项(横滚/冻结/排序/双栏成功态/返回/timeOrigin)在 r2、r3 包上仍未复量**;记账员 diff 核过补修三笔对 `detail.js` 的增删行不触表格段选择器与 `back-table`/`closeTableSelection`/`applyTableSort`(零命中;只把 `showTableSelection` 的 catch 改为可读原因)〕
- [ ] **AC-T1-2 紧凑列表去截断**(R5)——按 T1 量法。〔1202:机器例过(`detail.test.mjs:788` firstSentence 分句、`:802` 60 字×40 镜首句 textContent 全等+超长场景名/镜号不截断、`:843` 仅 `.main--wrap` 解除截断且 C7 尺寸上限零改);**真机未量**(DOM scrollWidth==clientWidth 与截图;U-P4① 超限回落态=真机点验项)〕〔**1203 r1 真机:实数据面过、量法样本面未量——留空**。过=chapter-001 紧凑列表 19/19 行「画面首句」textContent===firstSentence(title)(前 4 行 firstLen==titleLen==21)、`.main--wrap` white-space normal/overflow visible、scrollWidth≤clientWidth 19/19、场次同断言 19/19,副行仍 nowrap+ellipsis(设计如此),is-more 标记与溢出一致。未量=量法写明的「60 字画面描述样本×40 镜」「超长场景名样本」「超限回落态(U-P4①)」——本机无样本,只有机器例;r2 范围外〕
- [x] **AC-T1-3 取数面与降级**(R5)——按 T1 量法(其量法=机器例)。〔1202:过——整章一次取 `detail.test.mjs:942`(表格态清单路由零请求)、路由失败→可读提示+清单模式 `:965`、引擎停(两路皆拒)→可读提示+载荷清单可用/无载荷=可读错误零空表 `:988`;`GET /my_daoyan/shot_table` 200/非法章 400/缺项目 404(`test_daoyan_server.py`,engines 域终门 1396 passed);远端态/Windows 未验如实标「未验」。装机版引擎实跑未量(随真机验收顺带复核)〕〔**1203 r2 真机补证**(整改包 `03792a2f`,F-3 停引擎点验两跑一致):杀引擎后点 storyboardTable「详情」→+115/+121 ms「整章分镜表」+「详情读取中…」→+157/+164 ms 翻「整章镜清单」,**19 行载荷清单在场**,顶部原因可读(「整章 16 列表格暂不可读(引擎不可达(未启动或网络不通)),已降级为镜清单;镜清单路由亦不可读(…),改用节点载荷清单」),失败面无裸 `Failed to fetch`——「可读降级提示+清单模式可用」真机成立,维持勾。**另记(不在本条量法内,属 F-3 验收)**:同场景真实点清单行→失败面**无返回钮**(生产载荷行不带 id,走对齐兜底;见「整改实况」F-3),r2 判 F-3「有返回钮」未过;「整章一次取」的真机请求计数未单独记录(r1);远端态矩阵仍未验〕〔**1203 r3(补修包 `c2b900f6`,F-3b `fa1515f71` 后)真机过——上条所记「点清单行失败面无返回钮」在役缺陷已销**:停引擎→降级清单 19 行在场(横幅同句)→真实点首行→失败面带返回钮 1 个(`data-act="back-list"`、文本「◀ 返回镜清单」、原因「引擎不可达(未启动或网络不通)」)→真实点返回→19 行回放、正文与点行前逐字相同、失败面到回放之间 guest 零 `/my_daoyan` 请求→回清单后再点另一行仍带返回钮(**两跑逐项一致**,全部读数在杀引擎后 0.72 s 内完成);评审残留②(引擎在时开整章镜清单→杀引擎→点行 mode=shot)同过(两跑)。**有意的行为变化(复审要求记入尾注)**:引擎在时的「清单→单镜→返回」由重取清单改为回放内存里的清单(复审探针:修前返回复取 1 次、修后 0 次)——返回后看到的是下钻前那批行,期间状态变化不刷新(浮层开着时本就不重取清单,影响面小);对齐兜底(载荷行无 id)对上镜后进单镜那一跳加了 `fromList:true`——该单镜详情现在带「返回镜清单」钮(此前无),此跳只有源码契约钉、无行为例(施工员自记)〕
- [ ] **AC-T2-1 磁贴整幅+占位条件**(R6)——按 T2 量法。〔1202:机器例过(有图磁贴无 `.ph`/无图有、人审角标独立元素挂态,`detail.test.mjs:1054`);合成页 704px→5 列/300px→2 列、横竖样本整幅在框内;**真机未量**(DOM 读数+截图双证,提交 620e16c5e 自记待验收员)〕〔**1203 r1 真机:16:9 横幅面过、竖幅样本面未量——留空**。过=storyboard 节点磁贴网格 5 轨×134.2px(auto-fill minmax(112px,1fr)),19 磁贴 aspect-ratio 16/9(实测比 1.778),19 张横幅图 object-fit contain、naturalWidth 完成,框 119×66 内渲染 117×66,整幅可见不裁左右 19/19(上下留边);有图磁贴含 `.ph`=0/19。未量=量法〔评修〕的竖幅(3:4)样本磁贴(本章 19 镜全有图全横幅,无样本)与「无图磁贴含 `.ph`」的真机面(同因无样本;该子项量法本就写「机器断言」,node --test 内绿);量法的「截图双证」在读数正文未述;r2 范围外〕
- [x] **AC-T2-2 详情大图左图右信息**(R6)——按 T2 量法。〔1202:合成页自检修掉「图只缩不放」缺陷后占满可用高度、320px 上限退役;真机未量(图占满高度)〕〔**1203 r1 真机过→勾**(装机 `7267be46` 包,真实点击磁贴):「单镜详情 · chapter-001」铺满 1872×1002,`.dt-shot.dt-shot--media` grid「955.422px 868.578px」gap 14px,图列 rect [41,88,955.4,899.2] 在左、信息列 [1010,88,868.6,899.2] 在右;图列高 899=视图高 951−52(底部人审条;验收员如实报:严格判据「等于 body 高」记 false,按「占满可用高度」判过);img box 953.4×897.2、object-fit contain、max-width/max-height 均 none(320px 上限已退役),原图 2048×1152、画面渲染 953×536 保持原画幅;表格态左表右详情里的图列 382×1130(随右栏信息高度),图 contain 居中。**整改包未复量**(r2 范围外);记账员 diff 核过九笔对 `detail.js` 的增删行不触单镜布局段选择器(`dt-shot--media`/`dt-shot-img`/`dt-shot-grid` 零命中)〕
- [ ] **AC-T2-3 人审写路与仅本人点击**(R6/1126 令)——按 T2 量法。〔1202:机器例过——`reviewStoryboardImage` 调用方白名单(WorkbenchTab 旧 UI+画布钩,无第三处)、宿主人审钩零轮询/定时/订阅、同 kind 连发逐次送达(`ComfyCanvasStudio.test.tsx:1803/:1869/:1899`);**落库全链真机未量**——须用户本人点击(1126 令),会话禁代点〕〔**1203 两轮真机:仅本人点击面过、落库面未量——留空**。r1(`7267be46` 包)「仅本人点击」过(三证齐全,未代人审点通过):画布写路唯一起点=`detail.js` onRootClick→`[data-act]`→`submitStoryboardReview`(全文件定义 1+调用 1、`postActionAwaitable("storyboard-review"` 恰 1 处、件内无 setInterval/rAF),宿主映射 `ComfyCanvasStudio.tsx`→`studio/index.tsx` 钩体=全文件唯一 `reviewStoryboardImage(` 调用;调用方白名单例实跑 2 passed;人审条门控真机读数(未点通过/驳回):两钮初始皆禁用→勾选「具名角色各只出现一次」→「通过」可用/「驳回」禁用→填原因→两钮皆可用;关层销毁草稿、零提交。r2(整改包,F-2/D-7)**只读核过**:宿主环项带 note(`ComfyCanvasStudio.tsx:287-292`,装机 asar 内该串 12 处)、sidecar 保留 note(`bridge_sidepanel.py:81-83`)、画布 `waitForActionReceipt` 按 note 精确对号(`detail.js:879`)、`submitWithReceipt` 同 kind 可并发不拒点击(`:988`)、`clearUncertainSubmissions` 只在上一笔结局未知时拦(`:945`)、代码无单飞闸。**未量**=「通过/驳回→reviewStoryboardImage 落库(imageReview.status/reasons/singleAppearancePassed 与提交一致)」与「同 kind 重复提交行为(U-P5①)」的真机面——须用户本人点击(1126 令),且 chapter-001 19/19 已审无待审镜,r1、r2 均未能量〕
- [ ] **AC-T2-4 指纹与契约不降格**(R6)——按 T2 量法。〔1202:机器例部分过——写入口校验既有例全绿;`human-review-gate.js` 自 T1 之前至 HEAD 零改;`storyboard-image-review-gate.ts` T2 提交自身零改,但 T1→T2 之间经他会话 ec7ede610(图片人审硬门覆盖视频镜)改过 +23/−8;「contentSha256=存盘原图字节哈希、与 App 面同一张图同指纹」按施工=同一读盘管道 `readStoryboardImageB64`+同一写入口,真机未量——留空〕〔**1203 r1 真机:部分过、同指纹面未量——留空**。过=驳回须原因/通过须勾选的 UI 门控(真实点击读数)、`storyboard-image-review-gate.test.ts` 13/13、`test_human_review_gate_queue.py` 1 passed(验收员实跑);写前副本对现盘逐镜比对 19 镜 imageReview 整体哈希差异 0、现盘 19/19 approved。未量=contentSha256 与存盘原图字节哈希一致(未提交);「零改动」偏差仍在:`storyboard-image-review-gate.ts`(+测试)在第三期窗内被他会话 `ec7ede610`(12-02 11:52)改动(.ts +23/−8),`human-review-gate.js` 末次改动 11-26——量法字面「零改动」相对 T2 起点不成立,**是否豁免未裁**(验收员请主代理裁定,至 1203 记账无裁定记录);r2 范围外〕
- [ ] **AC-T2-5 人审态显示、未审一眼可辨**(R6)——按 T2 量法。〔1202:合成页角标恒显、人审条三态与钮可用性;**真机未量**(截图;画布通过后 ≤10s 翻转须用户本人点击)〕〔**1203 r1 真机:未量——留空**。本章 19 磁贴角标全为「已审」(data-approved=true 19/19,载荷 humanApproved true 19/19),无「待审」样本→「未审镜磁贴角标+详情人审条『待审』可辨」未量;「画布通过后 ≤10s 翻转」须用户本人点击,禁点未量;App 面同镜态一致未量。验收员另记:任务书前提「19 镜未过人审」与装机实况(存盘 19/19 approved)不符。r2 范围外〕
- [ ] **AC-T2-6 对比迁入画布**(R6)——按 T2 量法。〔1202:机器例过——`detail.test.mjs:1197` compare-local 点击直开、不再发 compare-frames/compare-video;`compare.test.mjs` 整件;合成页对比零桥动作、Esc 只关栈顶;量法尾项「App 窗口零弹出(timeOrigin 一致)」真机未单独量(由零桥动作推出)——保守留空〕〔**1203 r1 真机:入口本地化三面过、对比正向渲染未量——留空**。过(装机 `7267be46` 包,真实点击)=「对比两帧」→新层 `my-stage-compare`「单镜对比 · 对比两帧」铺满 1872×1002、叠在详情层上(maskCount 2),宿主 `[role=dialog]` 0、timeOrigin 不变;「对比上一版」→「单镜对比 · 对比上一版」同;全程诊断 `compare-frames`/`compare-video` 派发 0(宿主钩子零触达);真实 ✕ 关层后 overlays=[]。未量=滑帘对比/双视频的**正向渲染**——本机 19 镜 keyframes 各 1、videoVersions 各 0,无配对数据,浮层只显示「本镜只有 1 帧关键帧,没有可对比的第二帧(抽帧回灌后再比)」「本镜只有当前版视频,没有上一版可比」(`shot_detail` 已带 `keyframeUrls`/`videoVersions`)。量法括注三项(零发出/钩子零触达/timeOrigin)已真机过,但 AC 主语「对比…在画布浮层内完成」的实体面未见,保守留空;r2 范围外〕
- [ ] **AC-T2-7 人审硬门零放松**(R6)——按 T2 量法。〔1202:硬门对账机器例照跑(既有例全绿,门文件见 AC-T2-4 注);**真机未量**(画布审过的镜发车被硬门认可、未审镜仍拦;App 面与画布面互认)〕〔**1203 r1 真机:机器例照跑过、真机发车未量——留空**。`test_human_review_gate_queue.py` 1 passed(验收员引擎 venv 实跑,`-p no:cacheprovider`);未量=画布审过的镜发车被硬门认可/未审镜仍拦、App 面与画布面互认(禁代人审,本章无未审镜)。r2 范围外〕
- [x] **AC-T3-1 全文铺满文档视图**(R7)——按 T3 量法。〔1202:机器例+合成页过(`doc.test.mjs`:入口本地化契约、md 成型零桥调用、空文档可读空态);真机未量(md 成型截图/timeOrigin,提交 8a8220793 自记待验收员)〕〔**1203 r1 真机过→勾**(装机 `7267be46` 包,真实点击):script 节点「全文」→层 `my-stage-doc`「剧本 · 全文」铺满 1872×1002,`.dc-doc` 成型 H1×1/BLOCKQUOTE×4/HR×4/P×28(rawMarkdownLeak=false;文档栏宽 686px=max-width 88ch 左对齐,浮层内滚动);scriptPlan「导演规划 · 全文」H1×1/H2×8/H3×5/TABLE×4/STRONG×45/CODE×1,rawMarkdownLeak=false;`view-doc`/`edit-doc` 桥动作派发 0;宿主 `[role=dialog]` 0、宿主视图文本不变(NodeDocViewer 零挂载);真实 ✕ 关层,timeOrigin 不变。**整改包未复量**(r2 范围外);记账员 diff 核过九笔对 `doc.js` 的三处 hunk 只在头注(:34)、`verifyReadBack` 邻段(:326)与 `saveDoc`(:337),查看渲染函数无增删〕
- [ ] **AC-T3-2 编辑保存与读回校验**(R7)——按 T3 量法。〔1202:机器例过——保存管线抽函数+预填原文解析单源 20/20、scriptPlan 审计拒绝原样回显且改动位保留、storyboardTable 校验不过禁存、合成页暂存→动作(note=saveId)→回执→读回一致;真机未量(保存后 ≤10s 保鲜回注一致、真存盘落库)〕〔**1203 两轮真机:多项过/部分过、三项未量——留空**。r1(`7267be46` 包)过=①script:末尾加一换行→真实点保存(12:10:04.906Z)→派发 12:10:05.777Z→存盘新条 work-1796213405779-0ppyp6(5338 字,sha16 70babfc122fc6102==文本域)→状态「已保存,节点已回注一致」、节点 docText===T0+\n;退格复原→再保存→新条 work-1796213435777-gfl14t(5337 字,sha16 cbfe76b7d3fe428e==测前最新条字节同)→节点 docText===T0(**回注精确时延因脚本谓词写错未捕获,只证 15×1s 窗内到位**=「≤10s」字面未量到);②scriptPlan:全文替换为 32 字非规划文本→保存→状态「保存被拒:导演规划结构不合格:缺少完整 <scriptPlan>… 包裹;正文过短 32/1000;中文有效字数过少 26/450;缺少固定二级标题…」,存盘零写(directorPlan 条数 5 不变);带脏 ✕→画布内确认条「有未保存的修改。」(宿主 dialog 0)→放弃→关层;③三型编辑器预填均=载荷 docText=App 存盘最新原文(script 5337 字/scriptPlan 8444 字/storyboardTable 23229 字),标签「预填=App 存盘原文」,未改前保存钮禁用;storyboardTable 输入一字→dirty→退格→复原/保存复禁用→✕ 直接关。r2(整改包,F-6/D-8)过=④画布粘 188 字探针 JSON→真实点「保存」→+9134 ms 状态翻 error 色「保存被拒:画布文本域只接受分镜表文本…不接受 JSON(Remotion 分镜源数据)…」,宿主 toast 0,草稿保留;零写对拍(audit 一致、storyboardTable 条目 4→4、scriptDraft 10→10、chapter-001 的 29 个分片 sha 逐件同、13 面 0 差异、桥收件箱 0 文件)。**未量**=scriptPlan 通过样本保存落库(不覆盖用户真实规划)、storyboardTable 校验不过禁存(r1 未尝试无效保存)、≤10s 保鲜回注的精确时延、**整改包上受理文本保存后的读回状态**(r2 停手未做:受理的文本保存会 `replaceStoryboardsForEpisode` 整批重落,`mergeStoryboardReplacement` 对源指纹变了且该镜有产出的镜一律 markStale+人审态翻回 pending——chapter-001 的 19 镜均有图,改一字即由 approved 打成 stale/pending,改回也回不来,而人审只能用户本人点;见「整改实况」F-6)〕
- [ ] **AC-T3-3 零旁路与零持久化**(R7)——按 T3 量法。〔1202:机器例过(草稿只住内存、零 localStorage/sessionStorage/IndexedDB 契约断言;桥暂存件取件即吊销;App 的 saveWorkflowNodeEdit 改调同管线,特征例重构前后同绿);**真机未量**(App 面编辑浮层回归,提交自记待验收员)〕〔**1203 两轮真机:零写/零持久化面过、App 面回归未量——留空**。r1(`7267be46` 包)过=暂存链 `POST /comfy/bridge/stage/doc` 200×3+`GET …?saveId=` 200×3,宿主消费后吊销(bridge-inbox 现存 0 文件,仅余 `stage/`、`stage/stage-doc-save/` 两个空目录);存盘只经宿主既有三型保存管线写 IP/MA(2 条 scriptDraft 追加),无 App 之外写入;Session Storage/remotion 两面/引擎六面零差异,webview localStorage 键级无新增(25→24 仅验收员置入的调试键移除),IndexedDB 仅 leveldb 簿记。r2(整改包)过=F-6 试存前后 13 面 0 差异、收件箱空。**未量**=「App 面编辑浮层行为零变化(App 侧回归)」——r1 未开 App 侧编辑器,r2 亦未量;且评审一轮查出 T3 抽管线时把 App 面「非文档型节点」提示由 toast.info 升成 toast.error(R-C 被破),F-7(`324485571`)已修回、机器例过,**真机未见**(施工员留给真机的点验项⑥,r2 件无读数)〕
- [x] **AC-R8-1 真成片可播**(R8,1202 并入)——按 T4 量法。〔1202:机器例+合成页过(跨源原生 `<video>` readyState 4、媒体桩 Range 206);装机版未量〕〔**1203 r1 真机(`7267be46` 包)未过**——成片清单推送 HTTP 400(F-1 根因=宿主 mtime 浮点被 sidecar 整数校验拒);**r2 真机(整改包 `03792a2f`,`da5d5dcdf` 后)过→勾**:真实点 remotionProduction 节点 `button[data-kind="open-final-video"]`(16:47:45.475Z)→+116 ms「正在读取本章成片清单…」→+1123.6 ms video 出现、+1140.7 ms loadedmetadata、+1140.8 ms canplay;层 `my-stage-final-video`「预看成片 · chapter-001」面板 [24,24,1872,1002];video 3840×2220、duration 210.791667 s、readyState 4、networkState 1、paused、autoplay false、controls true、preload=metadata、error null;版本条「当前版 道劫EP01-断剑为谁而鸣-4K.mp4 · 2026-12-02 19:43 · 750.2 MB」;媒体 GET 两条均 206(Content-Range `bytes 0-786663294/786663295`、`bytes 12582912-786663294/786663295`,Accept-Ranges bytes;其后 `net::ERR_ABORTED`=播放器缓冲够后自取消续传);**真实点原生播放钮→currentTime 0→3.049(采样 3.3 s,截图时 ct 4.083 仍在播),再点暂停于 ct 4.173**;宿主 toast 0;sidecar `POST /comfy/bridge/final-video` 200×6、**400×0**。打开耗时(清单 F-5 要求的真机读数):首开 1.14 s,再开 #2–#5=6.12/5.12/5.12/5.11 s(成因见「整改实况」F-5)〕〔**1203 r3(补修包 `c2b900f6`,包已换)抽查过,维持勾**:真实点「打开预看成片」(18:57:03.361Z)→+114 ms 读取中→+5133 ms video 出现、+5150.3 ms loadedmetadata/canplay(等宿主 5 s tick,与 r2 再开同量级);3840×2220、duration 210.791667 s、readyState 4、媒体 GET 两条均 206;真实点播放钮→currentTime 0→3.23(3.286 s)→暂停于 4.348;宿主 toast 0;sidecar `POST /comfy/bridge/final-video` 200×1、**400×0**〕
- [ ] **AC-R8-2 当前版/上一版切换**(R8)——按 T4 量法。〔1202:合成页切上一版换源可播、仅一版置灰+可读原因;装机版未量〕〔**1203 r2 真机(整改包 `03792a2f`):仅一版置灰面过、两版互换可播未量——留空**。过=本机 chapter-001 盘上只有一个成片件,「上一版」钮 disabled=true、aria-pressed=false,小字与 title 均「本章只有一个成片版本,没有上一版可切换」(rect [411,88,227,56]);对它真实点击后态不变(src 仍 `63853/ad3297d4…`,层未动);当前版条 aria-pressed=true。未量=两版互换后可播/切换只换源不重建层——无一版以上样本,未造第二版〕〔1203 r3:R8 抽查里「上一版」仍 disabled(本机仅一版),两版互换仍未量〕
- [x] **AC-R8-3 全程零写三样对拍**(R8)——按 T4 量法。〔1202:机器例过(主进程编排零写对拍;合成页零存储写);装机版三面快照对拍未量〕〔**1203 r2 真机(整改包 `03792a2f`)过→勾**:13 面(size+mtime)快照 `pre-r8`(00:47:33,开 #1 前)对 `post-r8-all`(00:54:42,覆盖 5 次开+失败开+播放/暂停+6 次关层):IP/MA store(39162 条)、exports、remotion、引擎六面(my-nodes/user-workflows/input/output/temp/bridge-inbox)、IndexedDB、Session Storage **0 差异**;Local Storage 仅宿主源(file://)既有键 `mystudio-comfy-action-receipts-v1` 的值翻动(ids `[]`→`[4]`→`[]`)+ leveldb 压缩噪声,无新增键、无章数据;guest 源键数 24=24。全程 `store_snapshot_guard.py audit` 8 次一致 12404/12404〕〔1203 r3(补修包 `c2b900f6`)再证,维持勾:13 面快照 `pre-r8` 对 `post-r8`(覆盖开+播+暂停+关)TOTAL_DIFF_ENTRIES=0——连 Local Storage 文件级都无差异;全程 audit 5 次一致 12404/12404〕
- [x] **AC-R8-4 旧 URL 失效**(R8)——按 T4 量法。〔1202:机器例过(再开一次=先吊销上一个会话,旧 URL 被拒,`main-final-video.test.ts`);装机版未量〕〔**1203 r2 真机(整改包 `03792a2f`)过→勾**:开 #2 时媒体口换为 63853(令牌前 8 位 ad3297d4…),LISTEN 仅 17596/63853/9888(旧口 63463 已不在听);在 guest 内对旧 URL `63463/83801db9…/fv-0-62f96493` 发 Range 取件→`TypeError: Failed to fetch`,对新 URL→206;其后每开换一新口(64228/64371/65044)。观察(不判):关层后该口仍听到下一次打开或退出为止;退出时全释放〕〔1203 r3:**未复量**(派单只要求 R8 抽查一次:开→播→关、无 400);r2→r3 两包之间的在途改动差集(r3 A.6;记账员按 mtime 复核同集)与 r2 包前已含的在途件里均无 R8 路径件(媒体桥/成片读取件),维持勾〕
- [x] **AC-R8-5 不再触外部播放器与「暂无成片」toast**(R8)——按 T4 量法。〔1202:机器例过(入口本地化,不再 postAction 过桥);装机版未量〕〔**1203 r2 真机(整改包 `03792a2f`)过→勾(外部播放器一项为粗读,验收员原判)**:6 次开+播放/暂停窗内宿主 toast 均为 0,无「暂无成片/暂无预览」类提示,旧「外部播放器打开」路径未被走到(诊断 9 条 `comfyAction.dispatch` 中 R8 窗内只有 `final-video-open`,item 1–6);外部播放器=探针按进程名粗计(QuickTime/IINA/VLC/mpv/Movist/Elmedia/Safari/非 Testing 版 Chrome,排除漫影)六次读数 93、93、96、93、93、93——该计数含其他应用的浏览器辅助进程、93↔96 的波动不能归因本实例,验收员**未逐一核对进程名,不作强证**。强证面=入口本地化机器例+宿主 toast 0+旧路零派发;粗读一项如实注,如要求强证则须补量〕〔1203 r3:抽查窗内宿主 toast 0;外部播放器一项未再量(r3 K:进程名粗读同值 93,仍未逐一核对,不作强证),维持勾〕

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

### 阶段划分(三阶段,每阶段独立提交、独立可回退;白名单按建议值写,裁点改选时随裁决增删)〔1202:增第四阶段 T4/R8(预看成片),见本节末;各阶段「施工实况」与 AC 勾选态为 1202 收官记账追加,白名单/做法原文未动〕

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
- AC 量法定死(勾选态=1202 施工实况;依据见上方 Acceptance Criteria 同名条):
  - [x] **AC-T1-1** 打开「分镜表→详情」=铺满态浮层(宽=calc(100vw-48px),`overlay.js:51`);16 列逐列 scrollIntoView 可达(横向滚动断言);首列冻结(sticky 断言+横滚后镜号列仍可见);表头点击排序升/降切换(渲染序断言);点行进左表右详情单镜视图,返回回表;全程 `performance.timeOrigin` 前后一致(未离开画布)。载体与列集按 U-P1 裁定值量。——〔1202:机器例+合成页过;真机未量,留空〕〔1203:r1 真机过→勾;整改包未复量(diff 核过表格段零触、机器例仍绿);依据见上方 Acceptance Criteria 同名条〕〔r3:补修包旁证(整章表 19 行×16 列、表头同、右栏失败可读),其余量法项仍未复量〕
  - [ ] **AC-T1-2** 60 字画面描述样本×40 镜:渲染后「画面首句」textContent 与源文首句全等、无 ellipsis 生效(scrollWidth==clientWidth);超长场景名样本同断言;量高路径按 U-P4 裁定口径(①时另验超限回落态不新增截断)。——〔1202:机器例过(`detail.test.mjs:788/:802/:843`);真机 DOM scrollWidth==clientWidth 与截图、超限回落态未量,留空〕〔1203:r1 真机实数据面过(19/19 行);量法样本面(60 字×40 镜/超长场景名/超限回落态)未量,留空〕
  - [x] **AC-T1-3** 整章一次取(U-P2 裁定面);停引擎后打开表格=可读降级提示+清单模式可用(机器例);远端态矩阵按 T1 做法声明,未验面如实标「未验」。〔1202:过(其量法=机器例;`detail.test.mjs:942/:965/:988/:1014`,路由例 200/400/404)〕〔1203:r2 真机补证降级清单在场+原因可读(停引擎两跑),维持勾;同场景点清单行失败面无返回钮=F-3 真机未过,另列(见「整改实况」)〕〔r3:F-3b 补修后点清单行失败面带返回钮、返回=回放零复取、再点另一行仍有钮(两跑一致)=上条缺陷已销;评审残留②同过;有意的行为变化(引擎在时「清单→单镜→返回」由重取改为回放)已记入上方总表尾注〕
- **施工实况(1202;记账员照录提交说明 7b426defc,未复跑)**:提交 `7b426defc`(1202 11:49)7 件、+755/−19——`daoyan_data.py`(+20,`chapter_shot_table` 纯函数聚合)/`daoyan_server.py`(25 行改动,`GET /my_daoyan/shot_table?project=&chapter=`)/`stage-node.js`(+6,`.main--wrap`)/`stage-ui/detail.js`(374 行改动,chapterTable 模式)/`detail.test.mjs`(279 行改动)/`stage-ui/storyboard-table.js`(29 行改动,`firstSentence()`)/`tests/test_daoyan_server.py`(41 行改动)。白名单实落与闭合清单一致(测试落点=engines 域,U-P9②)。TDD 先红后绿:stage-ui glob 62 例红=12 failed|50 passed→绿 62/62;Python 新测试对 HEAD 版模块跑=4 failed→engines 域 1331 passed 2 skipped、my_nodes 域 997 passed 1 skipped。合成页自检(非装机版真机验收):铺满几何、只发 1 次 shot_table、溢出态首列/表头贴边 1px、排序升/降、双栏 852/656、返回撤栏、降级三态、Esc 后态清零。**如实记**:daoyan 三件开工时已带上一轮未提交的 T1 Python 侧改动(mtime 1201 22:38–23:02),经施工员阅读核对后并入本提交。

**T2 分镜图与人审(R6;依赖 U-P5/U-P6/U-P7;第四期 P5b 闸门依赖本阶段)**

- 白名单(闭合,U-P6=全①/U-P7=① 口径):
  - 磁贴:`apps/backend/comfyui/my_nodes/web/stage-node.js`(磁贴 CSS)、`apps/backend/comfyui/my_nodes/web/stage-ui/storyboard-panel.js`(占位字条件渲染+人审角标)
  - 〔评修〕宿主载荷(两路构建器都必须带,`storyboard-pipeline-comfy.ts:62` 注释即此纪律):`apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts`(tiles 装配 `:321-331` 加 humanApproved 透传,与 shots 现算同源 storyboardImageHumanApproved)**与生产路径第二装配 `apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.ts`(`:162-171`;1125 tile.id 修复注释 `:164-165` 先例即此件——画布主路径 `ComfyCanvasStudio.tsx:415-417`/`:582-584`、`comfy-canvas-open-workflow.ts:123-125` 在 flowNodes 在场都走它)**及 `stage-payload-map.test.ts`;漏此一路=主路径磁贴 humanApproved 恒缺、AC-T2-5 角标不亮(F8,1201 评审定谳)
  - 详情:`apps/backend/comfyui/my_nodes/web/stage-ui/detail.js`(左图右信息布局+人审条+对比入口改本地;人审条数据源=浮层自拉 bridgeFetch,见 T2 做法〔评修〕)与 detail.test.mjs
  - 〔评修〕对比:`apps/backend/comfyui/my_nodes/web/stage-ui/compare.js`(新,浮层内 DOM 对比件:图片滑帘+视频并排;不 import 节点件本体)及契约测试 `apps/backend/comfyui/my_nodes/web/stage-ui/compare.test.mjs`(与 Verification 网页扩展 glob 门对应)
  - 桥:`apps/backend/comfyui/bridge_actions.py` 及 `test_bridge_actions.py`(新审核 kind,ALLOWED_KINDS+DEDUPE_EXEMPT 随 U-P5);`apps/backend/image_gen/server.py`(审核载荷暂存路由,路由名施工定,照 bridge_inbox 原子落盘范式)
  - 宿主:`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx` 及测试(handler 映射)、`apps/frontend/components/panels/studio/index.tsx`(新 sidebarActions 钩)
  - `apps/backend/comfyui/my_nodes/web/bridge-action.js`:预期零改动(postAction/postActionAwaitable 已够);施工若需新增随件,带标注补正(第四期 P3 白名单补正先例)
  - 〔1202 施工带标注补正·**U-P10 登记,主会话可否决**〕T2 白名单外动了 daoyan 三件 `apps/backend/comfyui/my_nodes/daoyan_data.py`/`daoyan_server.py`/`apps/backend/comfyui/tests/test_daoyan_server.py`:对比取数面(PRD 明写的未裁点,起草缺口 §4)经 escalate 由主会话代裁走 **B**——`shot_detail` 只读扩展两个可选字段 `keyframeUrls`(生效帧序列图 URL)/`videoVersions`(本镜轨 H3 候选,createdAt 降序+current 标记),存量分片缺 keyframes/无候选=空数组,零新增引擎写入。决定性理由(施工员):ec7ede610 把视频镜人审源定为 keyframes[0],不回该字段视频镜在画布内无法过审。远端引擎态注意:字段在引擎侧现算,远端引擎若是旧构建则不回这组字段——对比钮恒渲染(`detail.js:194`),浮层内如实说明无对比面,不静默。
- 做法:
  - 磁贴:repeat(6,1fr)/aspect-ratio:3/4 改按宽度自适应列数横幅画幅;img 按画幅整幅显示(AC 按「横幅样本图整幅可见不裁左右」量);占位字 `.ph` 只在无图磁贴渲染(模板条件,CSS 不动)。
  - 〔评修〕人审态渲染:磁贴独立人审角标(新元素,data 属性挂态,不 hover 恒显)+详情浮层人审条;磁贴数据源=tiles.humanApproved(5s tick 回注,两路装配见白名单);**详情浮层数据源=浮层自拉 `bridgeFetch("/comfy/bridge/storyboards")`(打开浮层时+人审回执后各拉一次)——页面 2s 轮询有守卫空转(`stage-node.js:779-781`,queue 活位仅单镜生产节点渲染)且数据局部消费不落共享缓存、shot_detail 引擎路由不含 humanApproved(F10),join 不成立,1201 评审定谳;备选=改造轮询器守卫+共享缓存(stage-node.js 改动面随白名单标注),默认不取**;引擎路由 /my_daoyan 零改动。
  - 〔评修〕人审写路:详情浮层人审条「通过/驳回」→点击 handler→暂存 POST(**统一走 bridge-action.js `bridgeFetch`**——存量 detail.js `bridgePost`(`:331-345`)是与 bridgeFetch 同构的既有例外,P0 如实记;新增写面守纪律)→暂存路由(载荷 {shotId,status,singleAppearancePassed,reasons};结构化载荷不走 note 编码)→saveId→postActionAwaitable("storyboard-review",saveId)→宿主 handler:取件、校验 shotId/章与动作 origin 一致→宿主读存盘原图字节(readStoryboardImageB64 管道)→reviewStoryboardImage(**指纹=存盘原图字节**,不是画布缩略图)→回执;驳回浮层必填原因(空=钮禁用)、通过必勾「具名角色各只出现一次」——与 App 面同契约,校验在写入口(`storyboard-slice.ts:313-321`),画布侧只透传不重复实现。会话禁代点=宿主 handler 只挂桥动作消费映射,不暴露给任何轮询/定时/自动路径(调用方白名单测试)。
  - 审核后态更新:回执+5s 快照翻转;动作反馈走 1128 R4 既有体系(lastActions 终态归因,`stage-node.js:790`)。
  - 对比(U-P7①):详情浮层两钮改本地直开对比浮层;数据=shot_detail imageUrl/videoUrl;**上一版/关键帧引用取数面施工前实核**(App store 的 candidates/关键帧面,浮层只吃 URL——起草缺口 §4);不再发 compare-frames/compare-video;`index.tsx:357-362` 宿主钩子与 App dialog 组件保留不删。
  - WorkbenchTab 零改动(F6);旧页人审面板与画布入口并存,写同一唯一入口,一致性由同一 store 保证。
- AC 量法定死(勾选态=1202 施工实况;依据见上方 Acceptance Criteria 同名条;**T2 真机链路含「仅用户本人点击」,会话禁代点,须用户亲点后由验收员读数**):
  - [ ] **AC-T2-1** 16:9 样本图磁贴整幅可见不裁左右(DOM 读数+截图双证);〔评修〕非横幅样本:竖幅(3:4)样本图磁贴 contain 整幅可见不裁切、不溢出磁贴框(与「整幅」目标一致,1201 评审建议口径;DOM 读数+截图);有图磁贴 DOM 无 `.ph` 节点、无图磁贴有(机器断言)。——〔1202:机器断言过、合成页过;真机 DOM 读数+截图未量,留空〕〔1203:r1 真机 16:9 横幅面过(19/19);竖幅样本面未量(本章无样本),留空〕
  - [x] **AC-T2-2** 单镜详情=左图右信息;图占满可用高度、保持原画幅(contain);320px 上限语义退役(max-height 不再钉死)。——〔1202:合成页过;真机未量,留空〕〔1203:r1 真机过→勾;整改包未复量,依据见上方 Acceptance Criteria 同名条〕
  - [ ] **AC-T2-3** 画布通过/驳回→reviewStoryboardImage 落库(imageReview.status/reasons/singleAppearancePassed 与提交一致);grep 契约:reviewStoryboardImage UI 调用点=WorkbenchTab+画布 handler 两处(1201 现数一处+新增一处),无第三处;宿主 handler 无轮询/定时触发路径(代码检索+测试断言)=仅用户本人点击生效;同 kind 重复提交行为按 U-P5 裁定值验。——〔1202:grep 契约/无定时路径/豁免去重三面机器例过;**落库全链真机未量(须用户本人点击)**,留空〕〔1203:r1「仅本人点击」三证过、r2 F-2 回执对号只读核过;落库全链与同 kind 重复提交真机仍未量(须用户本人点击;本章 19/19 已审无待审镜),留空〕
  - [ ] **AC-T2-4** contentSha256=存盘原图字节哈希(与 App 面审同一张图同指纹);驳回无原因被拒、通过未确认单次出现被拒(写入口校验,机器例);storyboard-image-review-gate.ts/human-review-gate.js 零改动(既有测试全绿)。——〔1202:写入口校验既有例全绿;两门文件 T2 提交零改(`human-review-gate.js` 全窗零改;`storyboard-image-review-gate.ts` 在 T1→T2 之间经他会话 ec7ede610 改过,非本任务所为);同指纹一节真机未量,留空〕〔1203:r1 真机 UI 门控+两件机器例过;同指纹未量,「零改动」偏差是否豁免未裁,留空〕
  - [ ] **AC-T2-5** 未审镜磁贴角标+详情人审条「待审」在画布整图视图下可辨(截图);画布通过后≤10s(两轮 5s 快照)磁贴角标翻转;〔评修〕详情人审条翻转=浮层开时人审回执后浮层重拉快照即翻转(浮层自拉 bridgeFetch 读数,不依赖页面 2s 轮询——F10);App 面同一镜态一致(同 store)。——〔1202:合成页角标恒显、人审条三态;真机截图与 ≤10s 翻转未量,留空〕〔1203:r1 真机未量(本章 19/19 已审,无待审样本;翻转须用户本人点击),留空〕
  - [ ] **AC-T2-6** 「对比两帧/对比上一版」在画布浮层内完成(compare-frames/compare-video 零发出,宿主钩子零触达);App 窗口零弹出(timeOrigin 一致)。——〔1202:机器例过(`detail.test.mjs:1197`、`compare.test.mjs`);合成页对比零桥动作;timeOrigin 真机未单独量——保守留空〕〔1203:r1 真机入口本地化三面过(零发出/宿主 dialog 0/timeOrigin 不变);对比正向渲染未量(无配对数据),留空〕
  - [ ] **AC-T2-7** 画布审过的镜发车被硬门认可、未审镜仍拦(human-review-gate.js 队列对账机器例照跑);App 面人审与画布面互认(同一 imageReview)。——〔1202:硬门对账机器例照跑全绿;真机发车认可/互认未量,留空〕〔1203:r1 硬门对账机器例照跑过;真机发车认可/互认仍未量(禁代人审,本章无未审镜),留空〕
- **施工实况(1202;记账员照录提交说明 620e16c5e/288b82b84,未复跑)**:提交 `620e16c5e`(1202 13:30)17 件、+1633/−37——节点包 `bridge_actions.py`、`stage-node.js`、`stage-ui/compare.js`+`compare.test.mjs`(新)、`stage-ui/detail.js`+`detail.test.mjs`、`stage-ui/storyboard-panel.js`,daoyan 三件(U-P10),测试 `test_bridge_actions.py`/`test_daoyan_server.py`,宿主 `ComfyCanvasStudio.tsx`+test、`stage-payload-map.ts`+test、`studio/index.tsx`、`storyboard-pipeline-comfy.ts`;+ 补笔 `288b82b84`(13:33,`image_gen/server.py` 的 `POST/GET /comfy/bridge/stage/review` 与 do_POST 413 前置拒收,hunk 级分离单独入库;两笔之间路由暂缺=页面人审提交回可读 HTTP 404,不影响其余功能)。TDD 先红后绿:stage-ui glob 73 例红=10 failed+compare 整件缺模块→绿 73/73;`test_bridge_actions.py` 74 例红=19 failed→绿;`test_daoyan_server.py` 新 3 例红→绿 24/24;`stage-payload-map` 15 例;`ComfyCanvasStudio` 新 4 例红→绿(全件 70/70)。机器门:engines 域 1354 passed 2 skipped 7 subtests、my_nodes 域 997 passed 1 skipped、`test:related` 324/324(19 件)、typecheck exit 0、workbench 两测试件 73/73。合成页自检抓出并修掉 3 处真缺陷(图只缩不放/滑帘 clip-path 整条赋值被丢弃/叠图露左右右相反);修后磁贴 704px→5 列/300px→2 列、横竖样本整幅在框内、角标恒显、人审条三态与钮可用性、提交链路零存储写、对比零桥动作。
- **施工口径说明(1202,记账员照录)**:磁贴人审态在生产路径取自 studio store 查表(`stage-payload-map.ts` humanApprovedOf→`storyboardImageHumanApproved`),未给生产流程模型(`ProductionFlowStoryboardTile`)加字段;演示路径构建器同源同值(`storyboard-pipeline-comfy.ts` 两路都带,照 F8 两路纪律)。提交形态经主会话裁为 hunk 级分离:三件此前带他会话 P5a/P4 在途 hunk,对方已先以 28674c075 入库,本笔只含 T2 的 hunk。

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
- AC 量法定死(勾选态=1202 施工实况;依据见上方 Acceptance Criteria 同名条):
  - [x] **AC-T3-1** script/scriptPlan「全文」本地铺满文档视图(md 标题/分隔线/引用成型,`common.js:88-94` 渲染);script/scriptPlan 型 view-doc 桥动作零发出;NodeDocViewer 零挂载;timeOrigin 一致。——〔1202:机器例+合成页过;真机截图/timeOrigin 未量,留空〕〔1203:r1 真机过→勾;整改包未复量(diff 核过 `doc.js` 查看渲染函数无增删),依据见上方 Acceptance Criteria 同名条〕
  - [ ] **AC-T3-2** 三型各一例:script 保存后 saveAgentWorkData("scriptDraft") 落盘与浮层文本一致;scriptPlan 审计不过的文本被拒且回显审计错误(构造不通过样本,机器例)、通过样本保存成功且 saveScriptPlan 落库;storyboardTable 校验不过禁存(机器例);保存后≤10s 节点正文与 App 存盘内容字符串一致(保鲜回注)。——〔1202:机器例+合成页过;真机落库与 ≤10s 保鲜回注未量,留空〕〔1203:r1 script 落盘一致/scriptPlan 拒绝回显过、r2 画布 JSON 拒绝零写过;scriptPlan 通过样本落库、storyboardTable 校验不过禁存、≤10s 精确时延、整改包上受理文本保存后的读回状态未量,留空〕
  - [ ] **AC-T3-3** 画布保存链零 App 之外写入(桥暂存件为唯一中间面,宿主消费后吊销);localStorage/sessionStorage/IndexedDB 零新增写(契约断言);App 面编辑浮层行为零变化(App 侧回归)。——〔1202:机器例过;真机 App 面回归未量,留空〕〔1203:r1/r2 暂存链吊销与零新增写真机过;App 面编辑浮层回归仍未量(评审查出 T3 曾把 App 面 info 升 error,F-7 已修、真机未见),留空〕
- **施工实况(1202;记账员照录提交说明 8a8220793,未复跑)**:提交 `8a8220793`(1202 14:22)16 件、+1591/−176——`bridge_actions.py`、`stage-node.js`、`stage-ui/doc.js`+`doc.test.mjs`(新)、`test_bridge_actions.py`、`image_gen/server.py`(`POST/GET /comfy/bridge/stage/doc`)、`ComfyCanvasStudio.tsx`+test、`stage-payload-map.ts`+test、`studio/index.tsx`、`useWorkflowNodeEditor.ts`+test、`storyboard-pipeline-comfy.ts`、新 lib 件 `lib/studio/workflow-node-document-text.ts`+test。白名单与闭合清单一致,另有带标注补充:预填原文解析单源 `workflow-node-document-text.ts`(新)与 `storyboard-pipeline-comfy.ts`/`stage-payload-map.ts` 两路装配器同加 `docText`——**U-P8 补充裁定(主会话 1202 施工时当场裁:预填保真=从载荷带原文)**,`StageNodePayload` 新增 `docText?:string`;白名单原写「预填现载荷文本」,施工发现 `previewLines` 是归一化重排版、不能当原文,故补数据面,App 编辑器预填与两路载荷同调一个解析单源。TDD 先红后绿:stage-ui glob 80 例红=doc 整件缺模块→绿 80/80;`test_bridge_actions.py` 92 例红=18 failed→绿;`useWorkflowNodeEditor`+解析单源 20 例红=6 failed+整件缺模块→绿;`stage-payload-map` 20 例红=4 failed→绿;`ComfyCanvasStudio` 新 4 例红→绿(74/74)。机器门:engines 域 1372 passed 2 skipped 7 subtests、my_nodes 域 997 passed 1 skipped、`test:related` 353/353(21 件)、typecheck exit 0、workbench 两测试件 73/73。合成页自检抓出并修掉 2 处真缺陷(老载荷兜底态缺项目/章身份→「在 App 中编辑」死钮;「保存并关闭」关不掉)。

**T4/R8 预看成片(1202 并入;主会话 1202 当场裁定口径;提交 dfb248178;本节=起草缺口 §1 的落地记录——无独立勘察件,白名单/做法/AC 量法以提交说明为准,记账员照录)**

- 缘起与入口:第三期定义含 R8(归档 prd.md 范围内「预看成片」,方向段 §8.6 末条),勘察员未覆盖;主会话 1202 当场裁定口径后施工。入口=单镜视频生产节点「打开预看成片」(载荷 action kind `open-final-video` 零改)在 `stage-node.js` 改本地动作,DOM 钮与右键菜单双入口一致,直开新件 `stage-ui/final-video.js`;**不再 postAction 过桥**(旧路=宿主 `onOpenFinalVideo`→系统外部播放器,数据源 `status.finalPath` 从未赋值、点击恒 toast「暂无预看成片」)。宿主旧钩 `onOpenFinalVideo` 零删除保留(待装机验收后清死钩)。
- 白名单(闭合;按提交 dfb248178 实落 15 件、+1898/−4):
  - 桥/sidecar:`apps/backend/comfyui/bridge_actions.py`(新 kind `final-video-open` 进 ALLOWED_KINDS+DEDUPE_EXEMPT_KINDS「每次打开都必须送达」;内存独立槽 `stash_final_video`/`read_final_video`,与工作台上下文槽物理隔开;按 projectId/episodeId 绑身份、requestId 对号、取件即摘;载荷只放 1–2 个版本的回环 http(s) 能力 URL+显示名+mtime+size,非回环/非两段路径 URL 拒收,64 KiB 上限)、`apps/backend/image_gen/server.py`(`POST /comfy/bridge/final-video` 宿主推;`GET …?projectId=&episodeId=&requestId=` 页面取,未就绪/不对号 404、缺参 400;读体前按 Content-Length 256 KiB 粗拒)、`apps/backend/comfyui/tests/test_bridge_actions.py`。
  - 页面:`apps/backend/comfyui/my_nodes/web/stage-node.js`、`stage-ui/final-video.js`(新)、`stage-ui/final-video.test.mjs`(新)。
  - 渲染层:`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx` 及 `.test.tsx`(`final-video-open` 并入 `comfyWorkbench.bridgeAction` 通道分发;回执带原因才 toast)。
  - 主进程:`apps/frontend/electron/main/main-final-video-pure.ts`(+test;版本清单纯函数)、`main-final-video.ts`(+test;编排,零 Electron import,fetch/存盘读口可注入)、`main-workbench-chapter.ts`(`validateActionPayload` 白名单+`handleWorkbenchBridgeAction` 分发;不另起 IPC 通道)、`main.ts`(构造第二个 `MediaBridgeServer` 实例,经 `bindFinalVideoRuntime` 注入)、`apps/frontend/electron/storage/project-store-layout.ts`(导出 `LAYOUT_MARKER_FILE` 供「全程只读」判定)。
- 做法(照录提交说明):
  - 页面(`final-video.js`):统一壳铺满,先出「读取中」;发桥动作 `final-video-open`(note=requestId)当触发;按 projectId/episodeId/requestId **有界等待**宿主清单(≤10s:动作受理后 GET 一次,未就绪按秒重试;零常驻轮询/零 setInterval;浮层关闭即作废在途等待);取件即摘。当前版/上一版两钮切换(显示名·mtime·size),仅一版=上一版置灰+可读原因;原生 `<video controls>`(不自动播),切换只换源不重建层。超时/宿主失败暂存=浮层内可读失败,不摆空播放器。画布→sidecar 一律 `bridgeFetch`(带令牌);零浏览器持久化。
  - 主进程:**三源并集全程只读**——①`agentWorkData.productionPlan`「本地成片输出: <path>」登记行;②`<项目根>/exports/<章>/` 直接子成片文件(子目录逐镜 p3 片不收);③`remotion jobs/chapter/<章>/current.json` 单槽记录的 outputPath(相对 `<项目根>/remotion`)。realpath 去重;逐件 fail-closed(存在·是文件·size>0·可读,与 `assertServableFile` 同口径);排序按 mtime;③/① 登记的当前路径在盘则恒为当前版(③ 比 ① 权威),上一版=次新的另一件。**独立媒体桥**:第二个 `MediaBridgeServer`(不开在 `workbenchChapterMedia` 上,免被「再开即吊销」连坐);白名单只登记解析出的 1–2 件成片,绝不登记目录;每次打开先吊销上一个会话(同时只有一个活的);App 退出随 `setDisposeRemotionRuntime` 收口。**自检抓出并修掉**:源①缺省读口经 `readStudioWorkflowStore` 在未迁移布局上会触发 store 布局迁移(改名+落标记)——改「布局标记在场才走共享读口,否则只读旧单文件」,「全程只读」无条件成立。
  - 读不到成片:宿主推失败暂存 `{failed:{message}}`(照第四期 openFailed 先例),浮层内可读。
- AC 量法定死(真机点验项 **AC-R8-1…5**,量面=装机器上的真成片;**五条 1202 均未量**,施工提交自记「登记待验收员」;条目细目按提交说明展开。〔1203:五条已有两轮真机读数——r1(`7267be46` 包)五条全被 F-1 的 400 挡在清单读取前=未过;r2(整改包 `03792a2f`)四条过、R8-2 正向路径未量;勾选态已据此改写,依据见上方 Acceptance Criteria 同名条。r3(F-3b 补修包 `c2b900f6`,派单只要求抽查一次)R8-1 可播/零 400、R8-3 零写再证,R8-2/4/5 未复量〕):
  - [x] **AC-R8-1** 装机器上的真成片在画布内浮层可播(原生 `<video>` 经独立媒体桥能力 URL 取流,Range 206;不自动播)。〔1202:机器例+合成页过(跨源桩 readyState 4、duration 4s、seek 10ms);装机版未量,留空〕〔1203:r1 未过(清单 400=F-1)→ r2 真机过→勾,依据见上方 Acceptance Criteria 同名条〕〔r3 补修包抽查过(可播、零 400)〕
  - [ ] **AC-R8-2** 当前版/上一版切换可播(切换只换源不重建层;仅一版=上一版置灰+可读原因)。〔1202:合成页过;装机版未量,留空〕〔1203:r2 真机仅一版置灰+可读原因过;两版互换可播未量(本机仅一版),留空〕〔r3 同(抽查里「上一版」仍 disabled)〕
  - [ ] **AC-R8-3** 全程零写三样对拍。〔「三样」的三个比对面以验收员口径为准——此处比照第四期 AC-P2⑤ 列出:打开/切换/关闭前后 IP/MA 存盘面、引擎家、webview 存储三面零新增零修改;含「未迁移布局不触发 store 布局迁移」。1202:机器例过(真 `MediaBridgeServer` 端到端零写对拍、未迁移布局不触发迁移);装机版三面快照未量,留空〕〔1203:r2 真机 13 面快照对拍过→勾(验收员口径=13 面 size+mtime,见「整改实况」),依据见上方 Acceptance Criteria 同名条〕〔r3 补修包再证 13 面 0 差异〕
  - [x] **AC-R8-4** 旧 URL 失效(再开一次=先吊销上一个会话,旧能力 URL 被拒)。〔1202:机器例过;装机版未量,留空〕〔1203:r2 真机过→勾,依据见上方 Acceptance Criteria 同名条〕〔r3 未复量(派单只要求抽查一次)〕
  - [x] **AC-R8-5** 不再触外部播放器与「暂无成片」toast(旧路 `onOpenFinalVideo` 零触达)。〔1202:机器例过(入口本地化);装机版未量,留空〕〔1203:r2 真机过→勾(外部播放器一项为粗读,如实注),依据见上方 Acceptance Criteria 同名条〕〔r3 抽查窗 toast 0;外部播放器未再量〕
- **施工实况(1202;记账员照录提交说明 dfb248178 与在盘日志,未复跑)**:提交 `dfb248178`(1202 17:01)。TDD 先红后绿:`test_bridge_actions.py` 116 例红=23 failed→绿 116/116;stage-ui glob 87 例红=final-video 整件缺模块→绿 87/87;`main-final-video-pure` 12 例红=整件缺模块→绿;`main-final-video` 编排 10 例红=整件缺模块→绿;`ComfyCanvasStudio` 新 4 例红=3 failed→绿(79/79)。终门(在盘日志 `.tmp/phase3-1202/logs/final-*.log`,记账员读尾):stage-ui glob **87/87**、workbench 两测试件 **73/73**、`test:related` **7 件 159 例全过**、typecheck **exit 0**、my_nodes 域 **997 passed 1 skipped**、engines 域 **1396 passed 2 skipped 7 subtests**;pre-commit 钩子 typecheck+lint+design-lint 绿(`r8-commit.log`)。本机合成页浏览器自检(**非装机版真机验收**):跨源原生 video readyState 4、媒体桩 Range 206、动作 note=requestId、有界重试 3 次取件、切上一版换源可播、仅一版置灰+可读原因、失败暂存即时回显、宿主不推约 9.4s 后回可读超时、零存储写。**重要改动闸(提交说明自记,未销)**:动到 IPC kind 白名单与媒体桥会话(接口契约/鉴权相邻面)——**待独立评审**。GitNexus:提交前 freshness exit=1(索引落后 19→25 件),detect-changes PARTIAL(见文末「1202 施工实况与待验收」§GitNexus)。装机:dfb248178 包已于 1202 19:36 装机(asar sha256 前 16 位 7267be467230668b,装机冒烟过;asar 内 `final-video-open` ×7、`comfy/bridge/final-video` ×2,记账员只读复核同值);comfy webview 冒烟项为 no-engine skipped,**装机版画布内 R8 五项仍未量**。

### 里程碑与回退

- 每阶段独立提交。T1/T3 回退=按路径 `git revert` 单笔;T2 代码可回退,**已写入的 imageReview(含指纹)不随代码回退**,保留为历史事实(追加语义,与第四期 P3 存盘同款记账)。
- T2 是第四期 P5b 的闸门依赖:本阶段 AC 全过并记档后,第四期才可启动 P5b 退役评估(U1=①)。

### Verification(入口按 `docs/engineering/TESTING_ENTRYPOINTS.md`;规划日基线=1201 实跑)

| 改动类型 | 入口(均在 apps/ 执行,除注明) | 期望 |
|---|---|---|
| my_nodes 网页扩展 | 〔评修〕`cd apps/backend/comfyui/my_nodes/web/stage-ui && node --test *.test.mjs`(glob 全量:detail+measure-sync+新件 doc.test.mjs/compare.test.mjs——measure-sync 钉的正是 T1/T2/T3 都改的 stage-node.js 契约,1130 A-a/A-c+调用点白名单,F6) | **1201 修订基线 51/51 绿(detail 46+measure-sync 5,本会话实跑)**;改版处逐例更新,全 pass 0 fail |
| my_nodes Python | `cd apps && npm run test:py -- --domain my_nodes` | **1201 基线 995 passed 1 skipped,exit 0(本会话实跑)**;改后无新增失败;〔评修〕该域只收集 `backend/comfyui/my_nodes/tests`(F9)——落点随 U-P9,落②时下行 engines 门同跑 |
| 〔评修〕engines Python(U-P9 落②生效) | `cd apps && npm run test:py -- --domain engines` | **1201 修订基线 1287 passed 2 skipped 7 subtests passed,exit 0(本会话实跑,38.85s)**;改后无新增失败;覆盖 `backend/comfyui/tests/` 下的 test_daoyan_server.py/test_bridge_actions.py 与 T1/T2 新测试 |
| 前端 TS | `cd apps && npm run test:related -- <改动文件>`;`npm run typecheck`;收官 `npm run test:all -- --skip-release` | exit 0 + quality-gate-report.json(基线开工前记录,1201 未跑)。〔1202:各阶段提交时 `test:related` 读数(提交说明自记)=T2 324/324(19 件)、T3 353/353(21 件)、T4 终门 159/159(7 件,在盘日志记账员读尾);typecheck 各次 exit 0;**收官门 `test:all --skip-release` 未见在盘读数,未跑**。〔1203:收官门已由脚本跑两遍、同果 **exit=1**——首段 `focused-tests` 1 failed | 313 passed(31 件),唯一红=既有红 `build-scripts.test.ts:1013`(11-30 `9c20e3331` 遗留,已逐件定性);首败即停,其后六段未跑;读数与定性见文末「整改实况」§3〕 |
| gitnexus 仓规 | 动手前 impact(P0 列的在役符号);提交前 detect-changes | 报告落任务档;HIGH/CRITICAL 先报告再动手。〔1202:T1 impact openDetail/submitBridgeAction/docButtons=LOW(索引落后 HEAD 4 提交);T4 终门 freshness exit=1(索引建立后 25 件变过:改 15/新增 10)、`detect-changes --scope compare --base-ref 7b426defc~1`=PARTIAL(doc/final-video/main-final-video 等新件无符号映射;affected processes 10;risk unknown)——**不是干净的收口读数**,索引刷新两次未落地,见文末 §GitNexus。〔1203 整改轮:索引第 2 击 23:36 落地;九笔逐笔 impact(upstream)全 LOW、无 HIGH/CRITICAL(F-1 的 impact 取于刷新前=UNKNOWN,以文本检索补核);`detect_changes --scope staged` F-1/F-4/F-9 三笔干净、**F-2/F-3/F-5/F-6/F-7/F-8 六笔 partial=true**(unmapped=测试件/新件,结构性);strict freshness 仍 exit=1;逐笔读数见文末「整改实况」§1/§2〕 |
| 真机(Mac 本机引擎,装机版目标验收) | T1/T2/T3 真机读数落任务档 `research/` | AC-T1-1…AC-T3-3 读数表与截图。〔1202:**未执行**——T1–T4 装机版读数为零,`research/` 下无 AC 读数件(仅 `gap-verify-1201.md`);AC-R8-1…5 同列待验收员;T2 落库/翻转项须用户本人点击〕。〔1203:两轮已执行——r1 `research/real-machine-acceptance-1202.md`(1202 晚,装机 `7267be46` 包)、r2 `research/real-machine-acceptance-1202-r2.md`(1203 凌晨整改后复验,装机 `03792a2f` 包;证据夹 `research/evidence-r2-1203/` 154 件未入 git);AC 勾选态已据此改写(勾 8/留空 10);r3 `research/real-machine-acceptance-1203-r3.md`(1203 凌晨 F-3b 补修后复验,装机 `c2b900f6` 包;证据夹 `research/evidence-r3-1203/` 142 件未入 git;勾选态维持勾 8/留空 10)〕 |
| 工作流模板 | 本任务零改模板(不预期);若施工连带,照第四期门补跑 preflight_gate+test:workflow+布局不动点 | — |
| 〔1202 终门读数〕T4 提交 dfb248178 前后全门(在盘日志 `.tmp/phase3-1202/logs/final-*.log`,记账员读尾、未复跑) | 同上各入口 | stage-ui glob **87/87**;workbench 两测试件 **73/73**;`test:related` **7 件 159 例全过**;typecheck **exit 0**;my_nodes 域 **997 passed 1 skipped**(超 S0 基线×2 警告,不拦门);engines 域 **1396 passed 2 skipped 7 subtests**(44.13s,超 S0 基线×2 警告,不拦门) |
| 〔1203 整改轮读数〕九笔整改各提交时机器门与终态(在盘日志 `.tmp/phase3-1202/logs/fix-*`;施工役自记,记账员抽读 38 件汇总行与提交说明同数、未复跑) | 同上各入口 | 终态〔施工〕:vitest 7 相关件 **170/170**、stage-ui **96/96**、engines 域 **1397 passed 2 skipped 7 subtests**、my_nodes 域 **997 passed 1 skipped**、`tsc --noEmit -p frontend/config/tsconfig.json` exit 0、eslint exit 0、design-lint error 0/warn 13;〔复审自跑·干净 HEAD 导出〕同数,另 `npm run lint` exit 0、engines 干净导出 1395 passed/2 failed(2 红=`test_flux3_daojie_workflow_contract.py` 缺本机未跟踪夹具,与九笔无关);〔r2 退出实例后照跑〕stage-ui 96/96、vitest 10 件 221 passed、pytest 126 passed;〔脚本〕收官门 `test:all --skip-release` **exit=1**(见「整改实况」§3) |
| 〔1203 补修轮读数〕F-3b 补修三笔(`fa1515f71`/`7af4bcc1f`/`3412b21cf`;在盘日志 `.tmp/phase3-1202/logs/fix2-*`、`gate2-*`、`gate3-hygiene.log`;记账员抽读汇总行、未复跑整套) | 同上各入口 | 先红后绿〔施工〕:stage-ui 红 99 例 97 pass/2 fail → 99/99;评审意见红 100 例 98/2 → 100/100;D-10 红 1 failed/96 passed → 97/97。终态〔施工〕:stage-ui **100/100**、`test:related -- build-scripts.test.ts` 97/97、engines 域 1397 passed 2 skipped 7 subtests、my_nodes 域 997 passed 1 skipped、tsc exit 0。收官门〔脚本〕`test:all --skip-release` **exit=1**:focused-tests/typecheck/lint/python-tests 四段过,**hygiene 段红**(scripts-hygiene 1 件、file-size HARD 4 件、arch-layer-gate 不可达新增 2 件——两处既有+他会话在途件,逐件定性见「1203 凌晨补修」§3),其后 test/`smoke:aitoearn-upgrade` 两段未跑;〔记账员 03:21 复跑〕focused-tests 31 files/314 passed、tsc exit 0、eslint exit 0;〔r3 照跑〕stage-ui 100/100、`build-scripts.test.ts` 97/97 |

## 开工前置

- [x] 用户裁 U-P1–U-P9(未裁对应阶段不开工)。——1201 22:30 用户令「你给我继续做完」(前一轮已列九点建议并请其「全按建议」或指出改动),按全按建议值落定:U-P1①(16 列)/U-P2②/U-P3①/U-P4①/U-P5①/U-P6 全①/U-P7①/U-P8①/U-P9②。
- [x] 用户过审本 PRD+详设(C6 逐期过审)。——同上令,视为过审并批准开工;阶段边界逐段报进度。
- 白名单路径更正(1201 实查):`storyboard-table.js` 实位=`apps/backend/comfyui/my_nodes/web/stage-ui/storyboard-table.js`(T1 白名单原写漏 `stage-ui/`)。
- [ ] 读全归档档 design.md §8.4–§8.6 与本档「R 现状与证据」。
- [ ] 〔评修〕stage-ui 全 test.mjs 契约例(detail 46+measure-sync 5=51,1201 修订基线)与本任务改版处对应盘点,落任务档(F6)。
- [ ] test:related/typecheck 规划日基线记录(1201 未跑,如实留)。
- [ ] R7 起草缺口确认(§2):勘察员 openQuestions 尾段是否还有未列开放问题;若无补充,U-P8 即 R7 全部候裁点。

## 起草缺口(如实记)

1. **R8 预看成片未勘察。** 第三期定义含它(归档 prd.md 范围内「分镜表/分镜图片/全文编辑/预看成片/人审迁入画布」;方向段 §8.6 末条),但勘察员只交付 R5/R6/R7 三件。本档范围外,候补勘察后并入或另立。〔1202 销账:已并入本任务为 T4 并施工落地(dfb248178),见阶段划分「T4/R8」节;仍无独立勘察件——白名单/做法/AC 量法以提交说明为准〕
2. **R7 勘察件在交付中被截断**(reusable/openQuestions/evidence 尾段缺失)。承重代码起草会话已补读实核(上文行号),U-P8 证据链补齐;R7 是否还有勘察员未列出的开放问题未知,开工前确认。
3. **test:related/typecheck 基线 1201 未跑**(改动面未定,非本档必跑);开工前按最终白名单记录。
4. **T2「对比上一版」的上一版/关键帧引用取数面未追到落地。** 现行 compare-video 由 App 侧 ShotVideoCompareDialog 吃 videoCandidates(`index.tsx:525`);画布浮层的取数路径(快照附带/新引擎路由/宿主暂存)勘察与起草都未实核,施工前先查清并落任务档,不猜。〔1202 落定=**U-P10**(PRD 明写的未裁点,`research/gap-verify-1201.md` §2.4 二选一):施工经 escalate 由主会话代裁走 B——`shot_detail` 只读扩展可选字段 `keyframeUrls`/`videoVersions`;**登记为建议、主会话可否决**,详见 T2 白名单带标注补正〕

## 1202 施工实况与待验收(收官记账 1202 晚;读数=各阶段提交说明与在盘日志,记账员照录、未复跑;**真机=装机版读数为零**)

### 时间序与提交

| 阶段 | 提交 | 时点 | 裁定值/备注 |
|---|---|---|---|
| T1 分镜表(R5) | `7b426defc` | 1202 11:49 | U-P1①/U-P2②/U-P3①/U-P4① |
| T2 分镜图与人审(R6) | `620e16c5e` + 补笔 `288b82b84` | 13:30 / 13:33 | U-P5①/U-P6 全①/U-P7①;取数面 U-P10 主会话代裁=B(**登记,可否决**) |
| T3 全文/编辑(R7) | `8a8220793` | 14:22 | U-P8①;预填保真按 U-P8 补充裁定=从载荷带原文(主会话施工时当场裁) |
| T4/R8 预看成片 | `dfb248178` | 17:01 | 主会话 1202 当场裁定口径;**重要改动闸待独立评审** |
| 装机 | — | 19:36 | dfb248178 包,asar sha256 前 16 位 7267be467230668b,`build-mac.sh` exit 0;asar 内第三期特征 `stage-doc-save` ×1、`final-video-open` ×7、`comfy/bridge/stage/doc` ×1、`comfy/bridge/final-video` ×2(主代理读数,记账员只读复核同值);comfy webview 冒烟项 no-engine skipped |

### 勾选态小结(18 条)

〔1203 更新:勾选态已按两轮装机版真机读数改写——**勾 8 / 留空 10**,见文末「整改实况·勾选态(1203)」;下文是 1202 晚整改前的快照,原文保留〕〔r3(F-3b 补修后)同态:勾 8/留空 10,见「1203 凌晨补修」§8〕

- **勾 1 条**:AC-T1-3(其量法=机器例,已全过)。
- **留空 17 条**:AC-T1-1/T1-2、AC-T2-1…7、AC-T3-1…3、AC-R8-1…5——每条尾注分列「已过部分(机器例/合成页)」与「未量部分(装机版真机)」。保守取舍如实记:AC-T2-4、AC-T2-6 的机器例部分已过,因量法各含一项真机读数(同一张图同指纹 / timeOrigin)而留空,未勾。
- `task.json` status 仍 `in_progress`:代码全部入库、机器门全绿,**真机验收未做**。

### 施工偏差与需裁点(照录施工役回报)

1. 【需用户裁定·登记】**U-P10(建议)**:T2 对比取数面走 B——`shot_detail` 只读扩展可选字段 `keyframeUrls`/`videoVersions`,因此动了 daoyan 三件(`daoyan_data.py`/`daoyan_server.py`/`tests/test_daoyan_server.py`),超出 T2 闭合白名单;经 escalate 由主会话代裁(①=B)。远端引擎态注意:字段在引擎侧现算,远端引擎若是旧构建则不回这组字段——对比钮恒渲染(`detail.js:194`),浮层内如实说明无对比面,不静默。**主会话可否决。**
2. 【需主会话知情】提交形态经 escalate 裁为 b=hunk 级分离:`288b82b84` 只含本役在 `apps/backend/image_gen/server.py` 的 +46 行(私有索引提交),他会话同文件的 SIGBREAK hunk 原样留在工作区,后由他会话自行落在 `4bd7005ee`;共享索引每次提交后已对齐(记账员 1202 20:4x 实读 `git diff --cached` 为空)。
3. 【需主会话知情】开工时 daoyan 三件已带本任务上一轮未提交的 T1 Python 改动(chapter_shot_table 与路由),施工役阅读核对后并入 T1 提交 `7b426defc`。
4. 【需主会话知情】`ComfyCanvasStudio.test.tsx` 首例「pushes origin…」在本役之前就红(自 `7d21949f6` 起组件恒传第 5 参 lastActions,断言仍 4 参)——T2 把断言对齐到 5 参(`:167`),属既有红的对齐,非 T2 引入。
5. 【口径说明】T2 磁贴人审态在生产路径取自 studio store 查表(`stage-payload-map.ts:102` humanApprovedOf→`storyboardImageHumanApproved`),未给生产流程模型加字段;演示路径构建器同源同值(`storyboard-pipeline-comfy.ts:355`)。
6. 【未完成·需主会话处理】GitNexus 图检查不是干净的收口读数——见下节。

### GitNexus(照录施工役回报;记账员补读在盘日志)

- `python3 apps/build/scripts/gitnexus_freshness_check.py --strict` exit=1(「索引建立之后有 25 个文件变过(改 15 / 新增 10)」,列出的正是本役改动件)。【照录】
- 索引刷新两次都没落地:第 1 次被他链 analyze 占锁(pid 63587)拦住;第 2 次(后台)日志到 `Incremental: changed=15, added=10` 与 atomic-incremental staged 后进程【施工役回报在此截断,后续未述】。【照录】
- 在盘日志(记账员读):`.tmp/phase3-1202/logs/final-gitnexus-freshness.log`(17:03)与 `final-gitnexus-freshness2.log`(18:35)同文=25 件变过、exit=1;`final-detect-changes.txt`(17:03)=`detect-changes --scope compare --base-ref 7b426defc~1` PARTIAL(66 files / 391 symbols / affected processes 10 / risk unknown;doc.js、final-video.js、main-final-video*.ts、workflow-node-document-text*.ts 等无符号映射),exit=1;`final-gitnexus-detect-changes.log`(18:36)同为 PARTIAL。
- 记账员:**未做第三次索引刷新**(同一思路两击停,留主会话);本役两笔文档提交前只跑 `detect-changes --scope staged`,读数见各自提交说明。

### 真机待验收清单(交验收员;装机包=dfb248178 / asar 7267be467230668b)

1. AC-T1-1、AC-T1-2(含 U-P4① 超限回落态点验)。
2. AC-T2-1、AC-T2-2(DOM 读数+截图双证)。
3. AC-T2-3、AC-T2-5 的落库与 ≤10s 翻转、AC-T2-4 的同指纹、AC-T2-7 的硬门对账——**通过/驳回须用户本人点击**(1126 令,会话禁代点),验收员只读数。
4. AC-T2-6 的 timeOrigin 一致。
5. AC-T3-1、AC-T3-2(真存盘落库与 ≤10s 保鲜回注)、AC-T3-3(App 面编辑浮层回归)。
6. AC-R8-1…5(装机器上的真成片)。
7. T4 重要改动闸(IPC kind 白名单+媒体桥会话=接口契约/鉴权相邻面)的**独立评审**未做。
8. 收官门 `npm run test:all -- --skip-release` 未见在盘读数;发车前照第四期「验收方法更正」先只读核数据面,避免空转。

〔1203 更新:本清单已由两轮真机验收(r1、r2)与整改轮承接——1/2/4/5/6 各有读数(过或部分过),3 受「人审须用户本人点击+本章 19/19 已审」所限未量落库,7 的独立评审=评审两轮已做(末轮 approved、必改 0),8 的收官门已跑(exit=1、唯一红=既有红);**余项逐条见文末「整改实况」§5/§7/§8**;r3 后:第 1 条的停引擎降级点验已由 F-3b 补修并经 r3 真机两跑复验过,见「1203 凌晨补修」〕

### 账面(本笔)

- prd:Goal 增 R8 一项并加实况注;「范围外」R8 划掉改记并入;「范围内」加 T4;Acceptance Criteria 13→18 条、改勾选态并逐条尾注;阶段划分头注;T1/T2/T3 各加「施工实况」与子项勾选态,T2 白名单加 U-P10 带标注补正;新增「T4/R8」节(缘起/白名单/做法/AC 量法/施工实况);Verification 表四行加 1202 读数并增终门一行;起草缺口 §1/§4 销账;新增本节。**「用户裁定」节、「待用户裁定点(U-P1–U-P9)」表与各阶段白名单/做法原文一字未动**;「开工前置」节(含主会话在途改动)未动。
- task.json:notes 追加进度;status 仍 `in_progress`(commit 字段留空,候真机验收后收官再补)。

## 1202 晚·真机读数、评审一轮未过与整改清单(主会话补记)

### 真机读数(装机版 dfb248178 / asar 7267be467230668b)

- 验收员原文全文=`research/real-machine-acceptance-1202.md`(通知逐条截断,记账员照录因此有缺,以该件为准)。
- 态:装机重做过(`build-mac.sh` exit=0,19:36–19:40);第四期呈现层三条过(含收尾(c) `7630814a6` 的真机复量:宿主 toast 恰 1 条同句指引);回归 AC13①–⑤、AC-P4①② 过;AC13⑦ 遮罩仍闪(59ms/2ms)。
- 第三期:AC-T1-1/T1-2 过、AC-T1-3 未量;AC-T2-1/T2-2 过、AC-T2-3「仅本人点击」过(落库禁点未量;本章 19/19 已审无待审样本)、AC-T2-4 部分、AC-T2-5 未量、AC-T2-6 零发出过/正向渲染未量(无配对数据)、AC-T2-7 机器例过;AC-T3-1 过、AC-T3-2 两项过两项未量、AC-T3-3 过(App 面回归未量);**AC-R8-1…5 未过**(成片清单推送 HTTP 400,见 F-1)。
- 存盘:验收员经 App 保存管线写入 2 条 scriptDraft 历史条目(AC-T3-2 测保存与复原,净内容不变),未外部直写;audit 五次一致 12404/12404。动过 Mac 存盘,Mac→Win 推送待安排(他会话亦在写)。

### 主会话代裁(1202;**候用户追认,可否决**)

| 编号 | 代裁内容 | 依据 |
|---|---|---|
| D-1 | **U-P10=B**:`shot_detail` 只读扩展 `keyframeUrls`/`videoVersions`,T2 白名单补正加 daoyan 三件(`daoyan_data.py`/`daoyan_server.py`/`tests/test_daoyan_server.py`) | T2 施工中经 escalate 裁定(①=B);prd.md:173 已带标注 |
| D-2 | **T3 白名单补正 5 件** + 做法「预填=载荷 docText 原文」(U-P8 补充裁定):`stage-payload-map.ts`(+test)、`storyboard-pipeline-comfy.ts`、新件 `workflow-node-document-text.ts`(+test) | 技术方向成立(评审一轮认可),此前缺落档 |
| D-3 | **R8 并入本任务为 T4**:白名单=`dfb248178` 的 15 件,含第四期 P3/P4 白名单件 `main.ts`、`main-workbench-chapter.ts`——R-D「第四期白名单件不改」在这两件上放行,改动面仅 IPC kind 白名单+分发+装配 | R8 勘察原文在派单里被截断(只嵌前 6000 字),主会话当场裁定口径 |
| D-4 | `620e16c5e` + `288b82b84` 记为**同一回退单元**(hunk 级分离提交所致;单笔不自洽属已知,不 squash) | 用户 1202 令「之前改造的代码可以提交」后的分离提交形态;两笔已推送 |
| D-5 | **AC-T3-2 读回校验基准**改写为「节点现载荷 docText == 已存文本」(节点正文是归一化重排版,原量法字面不可量——`research/gap-verify-1201.md:48` 早已指出) | 评审一轮 |
| D-6 | 第四期收尾评审残留(关闭守卫收不到回执/拒答态英文注/页面侧前向拒时导出键仍启用/禁用键 title 可达性/`reviveOutputMissing` 缺 plan 守卫/队列文件 799 行)**只记录不修**;遮罩闪屏(AC13⑦)另役 | 用户 1202 八项裁定第 3 项「第四期工作台不用你管」 |
| D-7 | **整改白名单放行**:`comfyui/comfy-canvas/ComfyCanvasStudio.tsx` 仅 :282-290 环项加一行 `note: item.note`(+测试断言;F-2)。带 note 的动作不走单飞闸;`at≥提交时刻` 与「结局未知两次只读」保留。落笔=`4d94dead8` | 整改施工员 22:53 escalate;U-P5①「逐镜逐次点击都必须送达」与单飞闸拒第二笔冲突;主会话读源码核过环项无 note |
| D-8 | **F-6 走备选 α**:画布来源的 storyboardTable JSON 输入改**可读拒绝**(不落写、状态行显示被拒),读回对被接受的输入恒精确;**不放行** consumer+环项加字段的 2 件改法(回执契约不加字段;`image_gen/server.py` 有他会话在途改动)。偏离 F-6 字面写法,意图(状态行不再误报)达成。落笔=`dda10f748`。**附候裁**:施工员核实 App 侧 `openNodeJson("storyboardTable")` 全库无 UI 调用点——App 目前没有可见的 JSON 编辑入口,拒绝文案因此未指路;要指路须先补 App 入口或改文案(维持亦可) | 主会话核 `saveWorkflowNodeDocument` 调用点仅宿主钩/页面钩/`stage-ui/doc.js`+两测试件,无产品路径送 JSON;最小改动 |
| D-9 | **整改白名单放行**:`ComfyCanvasStudio.test.tsx` 仅 :1899-1930/:1993-2017 两段源码契约**改指**抽出的 `canvas-stage-hooks.ts`+补 T3 行为例(F-8)。契约只许改指不许变弱:三条保证在新位置仍被断言,`studio/index.tsx` 留薄断言。落笔=`64d3f87a5` | 同次 escalate;T3 文档保存钩(含异项目 stash 拒)抽出后原源码契约必红 |
| D-10〔1203 凌晨补修轮〕 | **整改白名单放行**:`apps/frontend/config/build-scripts.test.ts:1013` 断言字面量由 `spawnSync("/usr/bin/lsappinfo", ["front"]` 同步为现行源码字面量 `run("/usr/bin/lsappinfo", ["front"]`(`apps/build/smoke/smoke-focus.mjs:36`),同行尾注说明;:1014-1017(`"pid"`/`"bundlepath"`/不含 osascript/不含 System Events)原样未动=原意保持;`apps/build/smoke/smoke-focus.mjs` 零改动(禁改令)。落笔=`3412b21cf`(单独一笔) | 上轮收官门唯一红=既有红:`9c20e3331`(11-30)把 `sampleFrontmostApplication` 改依赖注入(`run = spawnSync` 作参数)后锁测未跟改;两件不在整改白名单→主会话 1203 凌晨代裁放行(提交说明自记「主会话代裁 D-10(候用户追认)」)。补修复审:原意基本保住、**少一枚钉**——新字面量钉不到缺省绑定 `run = spawnSync`(把 `smoke-focus.mjs:5` 的缺省改成空函数,该件仍 97/97 绿);改法=`:1013` 后补一行 `expect(focusHelper).toContain("run = spawnSync")`,**未做**(非拦门,见「1203 凌晨补修」§2) |
| D-11〔1203 主会话补裁〕 | **AC-T2-4「两件门文件零改动」按本任务提交量**:本任务五笔(`7b426defc/620e16c5e/288b82b84/8a8220793/dfb248178`)对 `storyboard-image-review-gate.ts`/`human-review-gate.js` 触及 0 行=成立;窗内 `ec7ede610`(12-02 11:52,他会话「图片人审硬门覆盖视频镜」)对前者的 +23/−8 不计入,其正确性由它自己的测试与既有例(`storyboard-image-review-gate.test.ts` 13/13、`test_human_review_gate_queue.py` 1 passed)担保。AC-T2-4 仍留空的原因只剩「contentSha256=存盘原图字节哈希」真机未量(须用户本人点击人审) | r1 验收员 1202 提请主代理裁定,至 1203 记账无裁定记录(主会话漏答);1203 补裁,候用户追认——可否决:否决则本条须补量 `ec7ede610` 的回归 |

### 整改清单(评审第二轮=末轮;逐项 TDD 先红后绿;独立提交)

| # | 项 | 位置 | 改法 | 验收 |
|---|---|---|---|---|
| F-1 | **R8 成片清单 400** | `apps/frontend/electron/main/main-final-video.ts:176-181`(statServable 回浮点 `mtimeMs`)、`:277`(原样发出);`apps/backend/comfyui/bridge_actions.py:427-429`(要求 `isinstance(mtime, int)`) | 取整为整数毫秒;补一条「真宿主载荷形状喂真 sidecar 校验器」的跨语言机器例(先见红) | 机器例绿;真机 AC-R8-1…5 |
| F-2 | **T2/T3 回执对号缺陷**(连点两镜,后一镜可能把前一次回执当自己的,失败也显示成成功) | `stage-ui/detail.js:862-872,909`;`stage-ui/doc.js:357`;`apps/backend/comfyui/bridge_sidepanel.py:68-75` | 回执带对号键(lastActions 环项带 note=saveId,或照 R8 的 requestId 槽);丢弃 `at<提交时刻` 的回执;补连审两镜机器例 | 机器例绿 |
| F-3 | **T1 降级死胡同**(引擎停时降级清单点行必败且无返回) | `stage-ui/detail.js:948-955,:997-1000` | catch 分支在降级清单在场时渲「返回」钮并用 readableLoadError,或降级行禁点并给可读说明;补机器例 | 机器例绿;真机停引擎点验 |
| F-4 | R8 IPC 白名单/分发零测试 | `main-workbench-chapter.ts:541-545,606-607` | 补契约例:`final-video-open` 收、未知 kind 仍拒、分发到 `handleFinalVideoOpen` 且 note=requestId 透传 | 机器例绿 |
| F-5 | R8 零写只测了非生产分支;当前版登记失败时上一版冒充 current | `main-final-video.ts:109-126,:264-290` | 补「标记在场」夹具的零写对拍例;登记失败如实降级不冒充当前版;真机加打开耗时读数 | 机器例绿;真机耗时 |
| F-6 | storyboardTable 读回恒 mismatch(落库的是序列化文本) | `useWorkflowNodeEditor.ts:126-134`;`stage-ui/doc.js:315-327` | JSON 分支按序列化后文本比对(基准见 D-5) | 机器例绿 |
| F-7 | App 面行为微变(info→error) | `useWorkflowNodeEditor.ts:166,387` | 非文档型落空分支恢复 toast.info 级(R-C「App 面零变化」) | 机器例绿 |
| F-8 | 宿主钩零行为例 | `studio/index.tsx:379`(onStoryboardReview)/`:415`(onStageDocSave) | 钩体抽成可注入函数(comfySidecarRequest/读盘/写入口注入),补异项目章拒、镜不在章拒、参数一致的行为例 | 机器例绿 |
| F-9 | 既有红 `comfy-writeback-origin.test.ts` 2/11(测试 vm 未注入 myToast,`theme.js:223` catch 路径) | `apps/frontend/lib/comfyui/comfy/comfy-writeback-origin.test.ts` | 测试侧补注入(非产品 bug);30 分钟内修不完则如实记录不动 | 该件 11/11 |
| F-10 | 收官门未见读数 | — | 整改提交后跑 `npm run test:all -- --skip-release`,读数落档 | exit=0 或既有红逐件定性 |
| F-11 | GitNexus 读数零记录 | — | 每笔提交前 impact(改前)+detect_changes(staged,取旗标)读数写进提交说明与本档;索引先刷新 | 记录 |

〔1203 记账补注:上表 F-1…F-9 逐项实落、先红后绿读数、GitNexus 读数与真机态见下方「整改实况」§1。**F-6 行字面「JSON 分支按序列化后文本比对」未按字面落**——实落=D-8 备选 α(画布来源 JSON 可读拒绝零写,`dda10f748`),行文原样保留、以 D-8 行为准(评审末轮⑥);**F-3 行验收「真机停引擎点验」=r2 未过**(「有返回钮」两跑皆无,根因见 §1 F-3);F-10=门跑过、exit=1、唯一红=既有红(§3);F-11=已记录,但六笔 `detect_changes` 为 PARTIAL(§2)。另三件测试件不在任何白名单行内、D-7 实落 hunk 大于所记——带标注补正见 §7〕〔1203 r3 更新:F-3 行「真机停引擎点验」已由 F-3b 补修(`fa1515f71`)后经 r3 真机两跑复验**过**;F-10 行的既有红 `build-scripts.test.ts:1013` 已由 D-10(`3412b21cf`)修绿、收官门首段转绿,现红移到 hygiene 段(既有+他会话在途件);评审末轮两条非拦门意见(注释陈旧/残留①)已由 `7af4bcc1f` 处置——逐项见文末「1203 凌晨补修」〕

- **只记录不改**:`director_chapter001_media_publication_1027.offline.test.ts` 81 红(读生产库对 10-26 冻结快照,既有,非本役);`ComfyCanvasStudio.tsx` 845 行超硬线 800(开工前已 834,拆分属独立重构);`main.ts` 757 行、`main-workbench-chapter.ts` 612 行 WARN 级。
- **整轮流程**:整改施工 → 评审第二轮(末轮) → 静默门(键鼠空闲≥120s 且无漫影实例)→ `build-mac.sh` 整链 → 真机复验(AC-R8-1…5、F-3 停引擎降级、AC13①–⑤ 与 AC-P4①② 不回归)→ 记账(按读数改写 18 条 AC 勾选态)。

### 整改实况(1202 晚 21:4x→1203 01:20;记账员 1203 02:0x 照录并核对入库。读数来源逐处标明:**〔施工〕**=九笔提交说明与施工员回报(`git show` 原文);**〔脚本〕**=本轮工作流运行库 `dwf_node.result_json`(收官门/静默门/打包/装机比对四节——盘上无独立日志文件);**〔复审〕**=复审员末轮返回;**〔r2〕**=`research/real-machine-acceptance-1202-r2.md`(复验员原文 160 行;记账员只读核对、一字未改,入库 sha256 前 16 位 `9aa904f54e790090`);**记账员实跑**只在 §9「记账员核对」所列——机器门与真机一律未复跑)

#### 1. 九笔提交与逐项态(F-1…F-9;共 17 件、+1464/−166;父提交 `500c94d01`、末笔 `cf824532a`,`500c94d01..cf824532a` 恰九笔、逐笔为 HEAD 祖先——记账员核)

- **F-1 成片清单 400(根因)——`da5d5dcdf`**(23:45:34;2 件 +122/−3):`apps/frontend/electron/main/main-final-video.ts:185` `statServable` 取 `Math.round(stat.mtimeMs)`(`FinalVideoStashVersion.mtime` 文档改「整数毫秒」);`main-final-video.test.ts:335` 跨语言契约 describe 3 例(vitest 起真 python3 跑真 `comfyui.bridge_actions.stash_final_video`,载荷=真 `handleFinalVideoOpen` 经真 `fs.statSync` 产出,含一例真机同款浮点 mtime 的文件);`bridge_actions.py` 整数校验一字未动(主会话令)。
  - 先红后绿〔施工〕:`main-final-video.test.ts` 红 **2 failed | 11 passed**(`fix-F1-red.log`;真因=浮点 mtime 被真 Python 校验器拒,REJECT「成片清单暂存件 version mtime 须为非负整数(毫秒时间戳)」)→ 绿 **25/25**(`fix-F1-green.log`,含跨语言契约 3 例)。
  - GitNexus〔施工〕:impact(`statServable`/`handleFinalVideoOpen`/`collectFinalVideoCandidates`,upstream)改前=索引刷新未落地 **risk UNKNOWN**(`logs/gitnexus/F1-impact-*-pre-refresh.log`/`-stale.log`),文本检索核对调用点(均在本件与测试内),无 HIGH/CRITICAL;`detect_changes --scope staged`:changed_files=2 changed_count=19 affected_count=1 risk_level=**medium**,partial/truncated 均未置、unmapped_files 无(**干净**;`F1-detect-changes-staged-mcp.txt`)。
  - 机器门〔施工〕:vitest `main-final-video.test.ts` 25/25;engines 域 1397 passed 2 skipped 7 subtests;my_nodes 域 997 passed 1 skipped。
  - 真机〔r2〕:**过**——sidecar 日志 2987 行全量分类,`POST /comfy/bridge/final-video` 200×6、**400×0**。

- **F-2 T2/T3 回执对号(D-7)——`4d94dead8`**(23:47:50;8 件 +566/−87):宿主 `ComfyCanvasStudio.tsx:287-292` 环项加 `note: item.note`(D-7 放行;实落范围见 §7 带标注补正)+`ComfyCanvasStudio.test.tsx:1829` 宿主例;sidecar `bridge_sidepanel.py:31/:81-83` `_clean_last_actions` 保留 note(非空串才带、截 200)+`tests/test_bridge_sidepanel.py:163`;页面 `stage-ui/detail.js:879` `waitForActionReceipt` 按 note 精确对号(给了 note 只认同 note 的回执;环项不带 note 不拿时刻冒认;没给 note 才按严格 `at ≥ 提交时刻`,「−1 s」余量退役)、`:945` `clearUncertainSubmissions`(结局未知=超时未回执,下次同 kind 提交前两次只读定结局,零定时器零浏览器持久化)、`:988` `submitWithReceipt`(**单飞闸退役**:同 kind 可并发在途、不拒点击)、`:1022` `submitStoryboardReview`;`detail.test.mjs:1261` 连审两镜机器例(两笔点击各得各的回执,失败不显示成成功);`doc.js` `saveDoc` 同走对号骨架(施工员记 `:334`)+`doc.test.mjs:166`。写路唯一发起点仍是用户本人点击。
  - 先红后绿〔施工〕:`test_bridge_sidepanel.py` 红 1 failed | 9 passed(`fix-F2-red-sidecar.log`)→ 绿 10 passed(`fix-F2-green-sidecar.log`);stage-ui `node --test`(detail+doc)红 96 例 92 pass | **4 fail**(`fix-F2-d7-red-stageui.log`:连审两镜=后一笔被闸拒未送达/无键环项被时刻冒认/旧成功回执被认领/源码契约)→ 绿 **96/96**(`fix-F2-d7-green-stageui.log`),本提交 F-2-only 状态另跑 94/94(`fix-commit-f2only-stageui.log`,余 2 例为 F-3);`ComfyCanvasStudio.test.tsx` 红 1 failed | 79 skipped(`fix-F2-host-red.log`)→ 绿 **80/80**(`fix-F2-host-green.log`)。
  - GitNexus〔施工〕:impact(upstream,索引 strike2 落地后)=`_clean_last_actions` LOW(impacted 5/direct 1)、`waitForActionReceipt` LOW(5/1)、`submitStoryboardReview` LOW(1/1)、`showRequest` LOW(6/3)、`consumeSidebarActions` LOW(5/1);无 HIGH/CRITICAL。`detect_changes --scope staged`:changed_files=8 changed_count=77 affected_count=0 risk_level=unknown;**partial=true**(跑两遍同读数)——unmapped_files=`doc.test.mjs`(只有顶层 test() 回调的测试件,索引无其符号;索引自报 behind 8 commits;两击刷新已用、不起第三击),其余 7 件符号映射完整;该件 diff 已人工读过=纯断言(`F2-detect-changes-staged-mcp.txt`)。
  - 机器门〔施工〕:stage-ui 96/96;my_nodes 域 997 passed 1 skipped;engines 域 1397 passed 2 skipped;vitest `ComfyCanvasStudio.test.tsx` 80/80。
  - 真机〔r2〕:**只读核过**(源码+装机包,三环各见:环项带 note 在包 ×12/sidecar 保留 note 且装机件与 HEAD 同/画布按 note 对号);**真机连审两镜未量**(人审禁代点;chapter-001 19/19 已审无待审镜)。

- **F-3 T1 降级死胡同——`4e79650d0`**(23:48:40;2 件 +55/−6):`stage-ui/detail.js:469` `shotLoadFailureHTML({back,error})`(+:461 `backButtonHTML`,单镜详情正文与失败面共用一份返回钮);`:1150` `showRequest` catch 分支在「单镜读取失败且降级清单在场(`current.degradeHTML`)」时渲返回钮(`data-act=back-list`:回放已渲染清单、不复取,引擎停时也回得去)+`readableLoadError(error)`;`detail.test.mjs:1443/:1461`。
  - 先红后绿〔施工〕:`fix-F3-red.log`(stage-ui 95 例:93 pass | **2 fail**=`shotLoadFailureHTML` 纯函数例+`showRequest` catch 源码契约)→ `fix-F3-green.log` 95/95;并 F-2 后 96/96。
  - GitNexus〔施工〕:impact(upstream,落地后)=`showRequest` LOW(6/3)、`shotPaneHTML` LOW(6/2);无 HIGH/CRITICAL。`detect_changes --scope staged`:changed_files=2 changed_count=2 affected_count=0 risk_level=unknown;**partial=true**——unmapped_files=`detail.test.mjs`(索引 behind 9 commits;两击已用)(`F3-detect-changes-staged-mcp.txt`)。
  - 机器门〔施工〕:stage-ui 96/96。
  - 真机〔r2〕:**三面=两面过、一面未过**。「降级清单可用」过(两跑一致:杀引擎后点 storyboardTable「详情」→+115/+121 ms「整章分镜表」+「详情读取中…」→+157/+164 ms 翻「整章镜清单」19 行载荷清单在场,顶部原因可读);「原因可读」过(只有「引擎不可达(未启动或网络不通)」,无裸 `Failed to fetch`);**「有返回钮」未过(两跑同)**——真实点清单首行后 +256/+258 ms「返回镜清单」钮 0 个。**根因(复验员读码,记账员对源码核过)**:生产载荷 `tableRows` 十字段不带 `id`(`stage-payload-map.ts:163-175`)→`payloadListHTML` 的 `data-shot-id` 为空串(`detail.js:386-395`)→点行走对齐兜底 `mode:"chapterShots", needAlign:true`(`detail.js:67-74`)而非 `mode:"shot"`→catch 的 `back` 只在 `request.mode === "shot" && current?.degradeHTML` 时给(`detail.js:1149-1150`),对它恒空。F-3 机器例只有纯函数+源码串契约、**无「载荷行无 id」行为例**,故机器例绿而真机未过。另:评审残留②(引擎取到清单后引擎停→点行)真机坐实——+99 ms 面「单镜详情」+原因、无返回钮、19 行清单被顶掉。代价:三次 SIGTERM 引擎均被宿主自动拉起、webview 重挂 3 次(杀后 13.3/14.4/14.9 s),画布工作流随重挂重开。

- **F-4 R8 IPC 白名单/分发行为例——`6aeb4cd02`**(23:49:25;1 件 +84/−1,`main-workbench-chapter-contract.test.ts:50` describe 六例;`main-workbench-chapter.ts` 零改):白名单外的 kind 一律 ok:false 且不触达任何分发目标;`final-video-open` 的 note/requestId 原样透传、成功/失败回执形状;`final-video-stash` 只读、缺 requestId 可读拒绝;既有动作(`storyboard-review`/`stage-doc-save` 等)分发不变;白名单闭集源码钉。
  - 先红后绿〔施工〕:突变两击——`fix-F4-red-mutation1.log`(白名单去掉 `final-video-open`=**4 failed | 20 passed**)、`fix-F4-red-mutation2.log`(note 不透传=**2 failed | 22 passed**)→ 复原后绿 **24/24**(`fix-F4-green.log`)。
  - GitNexus〔施工〕:impact(`registerWorkbenchChapterIpcHandlers`,upstream)=LOW(impacted 1/direct 1)。`detect_changes --scope staged`:changed_files=1 changed_count=10 affected_count=0 risk_level=low;partial/truncated 未置、unmapped 无(**干净**;`F4-detect-changes-staged-mcp.txt`)。
  - 机器门〔施工〕:vitest `main-workbench-chapter-contract.test.ts` 24/24。真机:无真机项。

- **F-5 R8 零写补「标记在场」对拍例+当前版登记失败不冒充——`040193daa`**(23:50:12;2 件 +111/−7):`main-final-video.ts:270` `registrationFailures`——当前版(index 0)登记失败=吊销本会话+推 failed 暂存(可读原因;盘上另有上一版时点明「未拿它冒充当前版」)+ok:false;上一版失败只回当前版;`main-final-video.test.ts:421` describe 3 例(标记在场=App 数据总目录正规布局时走 production 分支,`writeStudioWorkflowStore` 以真件注入断言零写;当前版失败;上一版失败只回当前版)。
  - 先红后绿〔施工〕:`fix-F5-red.log`(16 例:**1 failed | 15 passed**=当前版登记失败仍冒充)→ `fix-F5-green.log` 28/28(并 `main-final-video-pure.test.ts`);零写例另做突变红 `fix-F5-red-mutation-zerowrite.log`(写存盘=红;记账员抽汇总行=1 failed | 2 passed | 13 skipped)。
  - GitNexus〔施工〕:impact(`handleFinalVideoOpen`,upstream,落地后)=LOW(impacted 3/direct 1)。`detect_changes --scope staged`:changed_files=2 changed_count=6 affected_count=0 risk_level=unknown;**partial=true**——unmapped_files=`main-final-video.test.ts`(索引 behind 11 commits)(`F5-detect-changes-staged-mcp.txt`)。
  - 机器门〔施工〕:vitest `main-final-video.test.ts` 16/16+`-pure` 12/12=28/28;engines 域 1397 passed 2 skipped。
  - 真机〔r2〕:「当前版登记失败不冒充」分支**真机不可达,未量**(`statServable` 先行、`next.register` 同一 `assertServableFile`,当前版文件不可读时在登记前即判空走失败态;仅机器例覆盖);「读不到成片的可读失败态」**过**(成片件临时 chmod 000→失败面「本章尚无可播放的成片:请先在后期制作工作台「导出成片」…(另有 3 条登记/记录指向的文件已不在盘、为空或不可读)」,无 video、会话吊销、toast 0;复原后再开恢复);**打开耗时**(清单要求真机加此读数):首开 1.14 s,再开 #2–#5=6.12/5.12/5.12/5.11 s——成因=宿主只在 5 s tick 消费桥动作(`ComfyCanvasStudio.tsx:474` `window.setInterval(() => void tick(), 5000)`),点击到派发 0.21–5.01 s、派发到 video 出现 0.48–1.11 s,不是连接未释放拖慢。

- **F-6 storyboardTable 读回误报(D-8 备选 α)——`dda10f748`**(23:51:00;3 件 +64/−2):`useWorkflowNodeEditor.ts:141` 画布来源(`source=canvas`)的 storyboardTable JSON 输入=抛可读 Error(经动作结果环原样回显,画布状态行「保存被拒:…」,不进读回校验),不落任何写;App 的 JSON 模式(`jsonMode=canonical`=Remotion 分镜源数据)零变化;被接受输入(分镜表文本=原文逐字落库,`:164`)读回恒精确(D-5);`useWorkflowNodeEditor.test.tsx:534/:562`、`doc.test.mjs:183` 钉「保存被拒」在读回校验之前。**偏离清单字面**(清单写「JSON 分支按序列化后文本比对」;页面侧拿不到宿主序列化后的文本,无法精确对读;不放行 consumer+环项加字段的 2 件改法——回执契约不加字段、`image_gen/server.py` 有他会话在途改动)。
  - 先红后绿〔施工〕:`useWorkflowNodeEditor.test.tsx`「画布 JSON=可读拒绝零写」红 **1 failed | 16 passed**(`fix-F6-red.log`,画布 JSON 被当成功保存=真红)→ 绿 **17/17**(`fix-F6-green.log`);「文本输入→读回恒精确」突变红(`fix-F6-red-mutation-text.log`,落库改 trim=1 failed | 16 passed);`doc.test.mjs` 拒绝分支钉突变红(`fix-F6-red-mutation-status.log`,8 例 1 failed)。本提交为 F-6-only 状态(两件另跑 16/16=`fix-commit-f6only.log`;F-7 另笔)。
  - GitNexus〔施工〕:impact(`saveWorkflowNodeDocument`,upstream,落地后)=LOW(impacted 4/direct 2=`index.tsx` `onStageDocSave` 钩+`saveWorkflowNodeEdit`;process StudioView)。`detect_changes --scope staged`:changed_files=3 changed_count=2 affected_count=0 risk_level=unknown;**partial=true**——unmapped_files=`doc.test.mjs`、`useWorkflowNodeEditor.test.tsx`(索引 behind 12 commits)(`F6-detect-changes-staged-mcp.txt`)。
  - 机器门〔施工〕:vitest `useWorkflowNodeEditor.test.tsx` 16/16(F-6-only);stage-ui 96/96。
  - 真机〔r2〕:**画布粘 JSON 保存=可读拒绝且零写——过**(真实输入 188 字探针 JSON→真实点「保存」→+9134 ms 状态翻 error 色「保存被拒:画布文本域只接受分镜表文本…不接受 JSON(Remotion 分镜源数据)…」;宿主 toast 0;草稿保留;零写对拍=前后 audit 一致、storyboardTable 条目 4→4、scriptDraft 10→10、chapter-001 的 29 个分片 sha 逐件同、13 面 0 差异、桥收件箱 0 文件);**「改一字保存→读回状态→复原」未做(停手,带码证)**——受理的文本保存会 `replaceStoryboardsForEpisode` 整批重落(`useWorkflowNodeEditor.ts:164-181`),`mergeStoryboardReplacement`(`studio-store-continuity-helpers.ts:113-128`)对「源指纹变了且该镜有产出」的镜一律 markStale+人审态翻回 pending,改回再存仍是 pending、复原不回 approved,而人审只能用户本人点=不可逆;**因此「受理文本保存后的读回状态」未量**(读码面:落库为文本域原文、`readBackState` 为 `currentDocText === savedText`,`doc.js:124-127`)。

- **F-7 App 面行为微变(info→error)——`324485571`**(23:51:46;2 件 +32/−3):`useWorkflowNodeEditor.ts:38` `isStructuredNodeNotice`、`:408` App 面对「非文档型节点」落空恢复 `toast.info`(与抽管线前同句同级;其余失败仍 error)。
  - 先红后绿〔施工〕:`fix-F7-red.log`(15 例:**1 failed | 14 passed**=非文档型落空弹的是 toast.error)→ `fix-F7-green.log` 15/15;并 F-6 后 17/17。
  - GitNexus〔施工〕:impact(upstream,落地后)=`useWorkflowNodeEditor.saveWorkflowNodeEdit` LOW(3/1)、`useWorkflowNodeEditor` LOW(2/1);同名属性别名 UNKNOWN=纯属性访问,文本检索核对(`useStudioViewModel` 透传、`index.tsx` 消费,API 未变);无 HIGH/CRITICAL。`detect_changes --scope staged`:changed_files=2 changed_count=5 affected_count=0 risk_level=unknown;**partial=true**——unmapped_files=`useWorkflowNodeEditor.test.tsx`(索引 behind 13 commits)(`F7-detect-changes-staged-mcp.txt`)。
  - 机器门〔施工〕:vitest `useWorkflowNodeEditor.test.tsx` 17/17(并 F-6)。
  - 真机〔r2〕:**未量**(施工员留给真机的点验项「App 面对结构化节点点保存=蓝色 info 而非红色 error」,r2 件无读数)。
  - 提交说明笔误〔施工+r2〕:正文「T3 抽共用保存管线(da10 前后)」的 `da10` 应为 T3 施工提交 `8a8220793`(记账员核:`8a8220793` 是 `dda10f748` 的祖先);禁 amend,未改,此处更正引用。

- **F-8 宿主钩体抽成可注入函数+行为例(D-9)——`64d3f87a5`**(23:52:54;4 件 +403/−54):新件 `apps/frontend/components/panels/studio/canvas-stage-hooks.ts:79` `runCanvasStoryboardReview`(T2:取件→核暂存件身份===当前项目章→镜须在当前章分镜→形状校验→读分镜图源字节→写入口[写入口仍由 `index.tsx` 以回调注入,调用方白名单不变])、`:136` `runCanvasStageDocSave`(T3:取件→校验项目/章→`saveWorkflowNodeDocument(source=canvas)`);`studio/index.tsx:381/:401` 两钩只做接线;`canvas-stage-hooks.test.ts:49`(T2 7 例)/`:123`(T3 3 例:参数一致/异项目章拒/形状);`ComfyCanvasStudio.test.tsx:1960/:2048` 两段源码契约按 D-9「只改指不变弱」改指新模块。零定时器零订阅;写路唯一触发仍是用户点击(1126 令)。
  - 先红后绿〔施工〕:行为例(10 例)红证均突变红、逐个复原——T2:去身份校验=异项目章拒红(`fix-F8-t2-red-mutation-identity.log` 1 failed | 9 passed);去镜在章校验=镜不在章拒红(`…-shot.log` 1 failed | 9 passed);改取件路由=参数一致红(`…-route.log` 1 failed | 9 passed);抽出前整件 import 失败红(`fix-F8-t2-red.log` no tests)。T3:去身份校验=异项目章拒+契约红(`fix-F8-t3-red-mutation-identity.log` 2 failed | 88 passed);丢 `source=canvas`=参数一致+契约红(`…-source.log` 2 failed | 88 passed);钩体不接抽出函数=契约红(`…-hook.log` 1 failed | 89 passed)。绿:`canvas-stage-hooks.test.ts` 10/10+`ComfyCanvasStudio.test.tsx` 80/80=**90/90**(`fix-F8-t3-green.log`)。
  - GitNexus〔施工〕:impact(upstream,落地后)=`saveWorkflowNodeDocument` LOW(4/2);`onStoryboardReview`/`onStageDocSave` 为对象属性=UNKNOWN,文本检索核对调用点(`index.tsx` 钩体、`ComfyCanvasStudio.tsx` 消费映射、两测试件),无 HIGH/CRITICAL。`detect_changes --scope staged`:changed_files=4 changed_count=6 affected_count=10 risk_level=unknown;**partial=true**——unmapped_files=两新件(索引里尚无此文件;索引 behind 13 commits);10 条受影响流全为「StudioView → *」且 changed step=StudioView(钩体抽出改了 StudioView 函数体,预期)(`F8-detect-changes-staged-mcp.txt`)。
  - 机器门〔施工〕:vitest 两件 90/90;`npm run typecheck` exit 0。真机:无真机项(机器例)。

- **F-9 既有红 `comfy-writeback-origin.test.ts` 2/11 修绿——`cf824532a`**(23:53:36;1 件 +27/−3,仅测试件):夹具把真 `ui-feedback.js` 的 `myToast`/`myConfirm` 装进 vm 上下文(块级包起避开其顶层 `const api` 与 ComfyUI api 桩同名),去掉会破坏 `theme.js` 的 document 桩;断言语义不改。既有红成因=两例按 `window.myToast` 观测但夹具没装该名(`theme.js:223` catch 路径调 `myToast`),与产品码无关。
  - 先红后绿〔施工〕:`fix-F9-red.log`(11 例:**2 failed | 9 passed**=既有红 `ReferenceError: myToast is not defined`)→ `fix-F9-green.log` **11/11**。
  - GitNexus〔施工〕:零改产品码(impact 无目标可查;被测 `ui-feedback.js` 未动)。`detect_changes --scope staged`:changed_files=1 changed_count=9 affected_count=0 risk_level=low;partial/truncated 未置、unmapped 无(**干净**;`F9-detect-changes-staged-mcp.txt`)。
  - 机器门〔施工〕:vitest `comfy-writeback-origin.test.ts` 11/11。

- **F-10 收官门**见 §3;**F-11 GitNexus**见 §2。
- 〔施工〕九笔提交后各自白名单件 `git status` 干净、暂存区空;九笔预提交钩子均「✅ Pre-commit passed」(过程中两次被他会话在途件卡红——`lib/studio/chapter-voiceover.ts(310,30)` TS2339、`lib/studio/editing/storyboard-adapter.test.ts(48,12)` TS2304——均由其主人自愈,未绕过未 stash)。
- 〔施工·终态机器门〕`cd apps && npx vitest run <7 相关件>` → 7 files/170 passed exit 0(`fix-gate-vitest-related-2.log`);stage-ui 96/96(`fix-F6-green-stageui.log`);engines 1397 passed 2 skipped 7 subtests;my_nodes 997 passed 1 skipped;`tsc --noEmit -p frontend/config/tsconfig.json` exit 0;`eslint . --max-warnings 0` exit 0;design-lint error 0|warn 13 exit 0。

#### 2. GitNexus(F-11;照录施工员回报与九件在盘读数)

- 索引刷新两击〔施工〕:第 1 击 22:01 被工作流限额停跑一并杀;第 2 击 22:27:04 起、23:36:04 落地(4138.4 s,exit 0,218,389 节点)。`python3 apps/build/scripts/gitnexus_freshness_check.py --strict` 仍 **exit=1**(索引快照后 34 件变过,含本会话与他会话在途件;两击已用,未起第三击)。
- impact(upstream,落地后)全 LOW、无 HIGH/CRITICAL:`statServable`(过程 Query→StatServable affected;**F-1 的 impact 取于刷新前=UNKNOWN,以文本检索补核**)、`saveWorkflowNodeDocument`(4/2)、`_clean_last_actions` 5/1、`waitForActionReceipt` 5/1、`submitStoryboardReview` 1/1、`showRequest` 6/3、`shotPaneHTML` 6/2、`consumeSidebarActions` 5/1、`handleFinalVideoOpen` 3/1、`useWorkflowNodeEditor(.saveWorkflowNodeEdit)` LOW、`registerWorkbenchChapterIpcHandlers` 1/1;对象属性钩(`onStoryboardReview`/`onStageDocSave`)=UNKNOWN→文本检索核对。逐笔明细见 §1 各项。
- `detect_changes --scope staged`(MCP,取旗标;逐笔见 §1):**F-1/F-4/F-9 三笔干净**(无 partial/truncated、unmapped 无;risk=F-1 medium、F-4/F-9 low);**F-2/F-3/F-5/F-6/F-7/F-8 六笔 partial=true**(F-2 重跑一遍同读数)——unmapped_files 全是测试件或新件(`doc.test.mjs`/`detail.test.mjs`/`main-final-video.test.ts`/`useWorkflowNodeEditor.test.tsx`/`canvas-stage-hooks.ts`+`.test.ts`),其余符号映射完整、affected_processes=[](F-8 例外=10 条「StudioView → *」流,changed step=StudioView,预期);测试件 diff 已人工读过=纯断言。读数逐笔在九笔提交说明与 `.tmp/phase3-1202/logs/gitnexus/F{1..9}-detect-changes-staged-mcp.txt`(9 件,记账员读全,与提交说明同数)。
- **结论如实**:六笔的图检查**不是干净收口读数**(结构性 PARTIAL:索引对测试件/新件无符号映射,重跑不消;消它要重建索引,而两击已用)——与 1202 施工轮的 PARTIAL 是同一遗留(仓规「partial/truncated 不是干净检查」),留主会话在下次索引刷新后补一轮 `detect-changes --scope compare`,或明示豁免。

#### 3. 收官门(F-10;〔脚本〕读数+记账员定性核对)

- **命令与读数〔脚本〕**:`cd apps && npm run test:all -- --skip-release`(工作流 world-run 节点,timeoutMs 5400000)跑了两遍、同果:**exit=1**,首段 `focused-tests` 即红——`Test Files 1 failed | 30 passed (31)`、`Tests 1 failed | 313 passed (314)`(首跑 Start at 00:27:55/18.62 s;复跑 00:31:29/19.24 s)。落盘 `apps/output/automation/quality-gate-report.json`(generatedAt 2026-12-02T16:31:48.554Z;记账员读):ok:false、releaseSkipped:true、stages 仅 `focused-tests`=failed/exitCode 1/20133 ms。
- **门后六段本轮未跑**:`apps/build/scripts/run-quality-gate.mjs:147` 首败即 `break`,typecheck/lint/python-tests/hygiene/test/`smoke:aitoearn-upgrade` 六段无读数。
- **唯一红逐件定性(1 件 1 例)=既有红,非本轮引入**:`frontend/config/build-scripts.test.ts` > desktop build scripts >「runs desktop and workflow automation in background without accessibility focus control」,断言 `:1013` `expect(focusHelper).toContain('spawnSync("/usr/bin/lsappinfo", ["front"]')`。被断言串在 `9c20e3331`(2026-11-30 10:28:50「comfyui融合」)从 `apps/build/smoke/smoke-focus.mjs` 消失——该笔把 `sampleFrontmostApplication` 改成依赖注入 `run("/usr/bin/lsappinfo", ["front"], …)`(hunk:−`spawnSync(` +`run(`;功能未丢,同件仍含 `"pid"`/`"bundlepath"`、不含 osascript/System Events),锁测断言未跟改。
  - **逐提交核验表(记账员本役 `git show <c>:<件>` 计数实跑;被断言串在 helper 的次数/断言在测试件的次数)**:`3cae89f2f`(11-30 08:49)1/1 → `9c20e3331` 0/1 → `500c94d01`(整改前基线,12-02 21:17)0/1 → 九笔逐点 0/1 → HEAD(`59fbc9f37`)0/1;`git log 500c94d01..HEAD -- <两件>`=**0**;两件工作树 clean。
  - **记账员单件复现**:`cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/config/build-scripts.test.ts` → **Tests 1 failed | 96 passed (97)**,exit=1。
  - 两件均不在整改白名单 → 本轮**未修**(修法=断言同步为 `run("/usr/bin/lsappinfo", ["front"]`;是否由本轮外的人修、是否把 `apps/build/smoke` 与 `apps/frontend/config` 纳入某轮白名单,候主会话裁)。
- **该门在 HEAD 不可能 exit 0 的第二处(〔复审〕预读数,非门本身读数)**:干净 HEAD 导出实跑 `npm run hygiene`=RED 两子件、均早于九笔——file-size HARD `ComfyCanvasStudio.tsx` **851 行**(九笔前 `500c94d01`=845,F-2 +6;记账员核:HEAD 851/`500c94d01` 845,硬线 800 见 `apps/build/scripts/file_size_gate.py:19`);scripts-hygiene `apps/build/scripts/mistake_notebook_consolidate_1126.py`(模式 MMDD,九笔前已在库)。
- **其余 30 件 313 例绿**〔脚本〕。整改改动面的相关集〔脚本;记账员读全 63 行〕:`cd apps && npm run test:related -- <九笔改动的 11 个前端 ts/tsx 件>` → **13 files/179 passed** exit=0(`.tmp/phase3-1202/logs/gate-related-at-HEAD.log`);`build-scripts.test.ts` 不在这 13 件内。
- **扩范围自查的红(不属收官门 31 件;未逐例定性)〔施工〕**:把工作树全部 45 个改动/新增 ts/tsx 件(含他会话在途件)喂 `test:related` → 198 件 3478 例:**112 failed | 3335 passed | 31 skipped**,红分布 8 件——`campaigns/director_chapter001_media_publication_1027.offline` 81、`…offline_apply_1027.offline` 11、`…apply_1027.offline` 7、`…persist_1026.offline` 4(共 103;日志首行「FORMAL_RENDER_FAILED=MYSTUDIO_FORMAL_REVISION is required」=需环境变量的生产演练件,不在任何 npm 门;首件即上文「只记录不改」的 81 红既有件)+`lib/studio/video-workflow/chapter-run-request.test` 5、`electron/rendering/plugins/video-use/video-use-adapter.test` 2、`electron/main/main-assembly-smoke.test` 1、`components/panels/studio/video-pending-review-section.test` 1。施工员核过:8 件测试体均不在九笔区间(`git log 500c94d01..cf824532a -- <件>`=0),其中 4 件测试体正被他会话改动(git 状态 M)、4 件为 campaigns 环境变量件,且均不在 11 件的 related 集内;**未逐例定性,不下结论、不修**(日志 `gate-related-worktree-all.log`,7053 行)。
- **F-10 验收口径「exit=0 或既有红逐件定性」的如实结论**:exit=1;门内唯一红已定性=既有;**门后六段未跑**→ F-10 记「**门跑过、未全过**」,不记通过。门「未过」之后工作流仍进静默门与打包=按该口径的「既有红逐件定性」一支放行(主会话脚本所为,如实记)。

#### 4. 静默门、重打包与装机核对

- **静默门〔脚本〕**:探针条件=HID 空闲≥120 s 且无漫影进程,连续两探 → `quiet at 00:32:18`(exit 0)。**记账员发现(上报,不改)**:该探针脚本的进程名字面量写的是 `'/MacOS/' + '漫影工作客'`(「客」U+5BA2;真实可执行名「漫影工作室」的「室」是 U+5BA4),对真实路径永不命中(`printf '%s\n' '…/MacOS/漫影工作室' | grep -c '漫影工作客'`→0,`grep -c 'MacOS/漫影工作室'`→1)——「无漫影实例」半边在该脚本里是空转的,静默门实际只靠键鼠空闲两探成立。**结论未受影响**:`build-mac.sh` 链首在驾预检自报「No running MYStudio instance detected; proceeding without prekill」、装机冒烟亦「no running MYStudio instance detected」,r2 起实例前 audit 记「应用未在驾」。脚本是主会话的,记账员未动。
- **重打包〔脚本〕**:`/usr/bin/env MANYYING_ALLOW_APP_LAUNCH=1 zsh apps/build/packaging/build-mac.sh` → **exitCode 0**。stdout 尾(脚本只留末 4096 字节,记账员读):链首 pytest「2 passed, 7 subtests passed」→ `[electron-vite-build] 完成(exit 0…)` → `[electron-builder] 完成(exit 0…)` → `[install-smoke] packaged app matches the selected development signing identity` → `Installed app.asar hash verified: 03792a2f…c70d3` → `Installed studio-manuals tree verified: repo == installed` → `Desktop smoke passed: … routes=6, workflowE2E=ok, assetVoiceFlow=ok, scriptAssetGenerationVoiceFlow=ok, pluginSettings=ok, webviewStartup=skipped(no-engine env, markers=none) …` → `[open-verify] … Installed app verified: smoke passed and app opens via Launch Services` → `[install-smoke] installed signature matches after smoke and Launch Services startup`。stderr 只有既有非致命行(`backups/README.md` 当 JSON 解析失败、`No decoder found for …`、「Routing mismatch for tts」)。
- **打包时的代码位**:静默门放行时 HEAD=`c6f4b8088`(00:31:42 提交)。记账员核 `git diff --stat cf824532a c6f4b8088 -- apps`=**空**(包内 apps/ 与九笔末 `cf824532a` 逐字同;其后 `59fbc9f37` 在 apps/ 下亦 0 改动)。
- **r2 件「build-mac.sh exit=0 未独立看到」一节的记账员补注**:该命令的 exit 码与输出尾存于本轮工作流运行库(`dwf_node` id 540221,site `world-read#7`,run `dwfrun-69600b20…`,记账员只读取出)——盘上确实没有包装脚本的独立日志文件,但 exit=0 **有读数可查**,不是只取自派单。r2 件原文未改。
- **装机核对〔r2 A;括号内为记账员本役只读复核〕**:
  - asar:装机 `/Applications/漫影工作室.app/Contents/Resources/app.asar` 与构建产物 `apps/release/build/mac-arm64/mac-arm64/漫影工作室.app/Contents/Resources/app.asar` sha256 同为 `03792a2f384ffdecc55d236c34f5bfb8f9173206ebb6ab4a899706a1c71c70d3`,286,509,220 B,r2 另记 `cmp` 逐字节同(记账员 `shasum -a 256` 两件同值、同字节数);版本 0.0.3;装机 asar mtime 2026-12-03 00:32:41、主程序 00:34:15。对照:r1 包=`7267be467230668b…`(286,496,683 B)。
  - 签名与证书:`codesign -dvv` Identifier=com.my.manying-studio、Authority=Apple Development: …(2S7LD6C28T)、TeamIdentifier=YP3DC9ZQ9W;`codesign --verify --deep --strict` exit 0;钥匙串身份 SHA1 `1CBD97974CA484ED534353BB1F651CFC8EC03973` == `defaults … MacDevelopmentSigningCertificateSHA1` == electron-builder 日志 identityHash(记账员本役三项同跑、同值)。**〔1203 凌晨补修轮更正·记账员自纠〕上句「记账员本役三项同跑」不实**——上笔实跑的只有 `defaults read` 与 electron-builder 日志 `identityHash` 两项(`codesign -dvv` 只出身份名、不出 SHA1),**未读钥匙串**;且 r3 复验员查明 r2 件 A.3 的「钥匙串该身份 SHA1」当时用的子命令 `security find-codesigning` 并不存在、那一行实出自 `defaults`(r3 §K)。本笔记账员用正确命令 `security find-identity -v -p codesigning` 实测:钥匙串 `1) 1CBD97974CA484ED534353BB1F651CFC8EC03973 "Apple Development: …(2S7LD6C28T)"`、`1 valid identities found`——三处同值,**结论不变、证据表述以「1203 凌晨补修」§4 为准**。
  - 装机内容对 HEAD:装机 `Resources/backend/comfyui/bridge_sidepanel.py`(sha16 `52db762c2ec2bb16`)、`bridge_actions.py`(`092fd76e57c94937`)与 `git show HEAD:` 同(记账员同算同值);`my_nodes/web` 非 vendor 件逐件同 HEAD(记账员 `diff -rq` 排除 vendor 后 0 行);装机 asar 内 `note: item.note` 12 处(记账员 `grep -a -o | wc -l`=12)。
  - 构建件日志在盘:`electron-vite-build-20261202163219484.log`(2234 行;r2 全文读=三趟均「✓ built in」、无 error 行;记账员只数「built in」×3、error 0 行,未通读)、`electron-builder-20261202163219484.log`(17 行;identityHash 同上)。
  - 装机冒烟报告 `apps/output/automation/desktop-smoke-report.json`(1956 行;r2 全文读):generatedAt 2026-12-02T16:36:28.747Z、ok:true、debugPort 9363、pageErrors []、webviewStartup=skipped(no-engine)(记账员读四字段同值)——comfy webview 真启动一项由 r2 自起实例补证。
  - 脚本的装机一致判据〔脚本〕:装机 asar 与构建产物 asar 哈希比对 → `installed=03792a2f… packaged=03792a2f…`,exit 0(装机一致=true)。

#### 5. 真机复验结论(〔r2〕;以 `research/real-machine-acceptance-1202-r2.md` 为准)

- **量测对象**:整改后装机包(九笔在包,asar `03792a2f…`);自起实例 pid 17802(仅 `--remote-debugging-port=9888`),2026-12-03 00:44:03 起、01:11:37 按 PID SIGTERM 退出(遗留子进程 0);不代点人审;未碰 Chrome for Testing 与别的会话进程。
- **过**:装机核对;**AC-R8-1 / R8-3 / R8-4 / R8-5**(逐条读数见上方 Acceptance Criteria 同名条尾注);读不到成片时的可读失败态;F-1(sidecar `POST /comfy/bridge/final-video` 零 400);F-3 的「降级清单可用」「原因可读」;F-6 的画布 JSON 拒绝路径(零写);回归 **AC13①–⑤、AC-P4①②**(不离开画布 timeOrigin 五点恒定/工作流同一份 sha16 5287c972bcead40c 窗内恒定/视口 ds 恒定/零切换/打开零写入 13 面 0 差异;本轮未做节点拖拽);第四期三微瑕三条(空态导出键禁用/空态标题中文/宿主 toast 恰 1 条不再重复清单)——**与 r1 同判,无回归**。
- **未过**:**F-3「有返回钮」**(两跑同;根因=生产载荷行不带 id 走对齐兜底,见 §1 F-3);**评审残留②坐实**(引擎取到清单后引擎停→单镜失败面无返回钮)。
- **未量**:AC-R8-2 两版互换后可播(本机仅一版,未造第二版);F-5「当前版登记失败不冒充」分支(真机不可达);F-2 真机连审两镜(人审禁代点+本章 19/19 已审);F-6 受理文本保存后的读回状态(未做保存,见下);webview 重挂后序列化 sha 互异的字段(只知长度恒 125168 B);F-7 App 面 toast.info(施工员点验项,r2 件无读数)。
- **未做(停手,带码证上报)**:F-6「改一字保存→复原」——会把 chapter-001 的 19 镜人审态翻回待审且复原不回(§1 F-6),不属可逆量测。复验员的安全量法建议(供主会话定):在无产出、无已审镜的一次性测试章/项目上做,或由用户确认愿担 19 镜重审后再做。
- **存盘纪律**:复验员未直接写 IP/MA;`store_snapshot_guard.py audit` 8 次全一致 12404/12404;写前/写后快照落外接盘(「只留一份」,现仅 `20261203-011203-p3-1202-r16-post`)。如实记的副作用:App 启动自身重写 `IP/MA/store` 根层 6 件(大小与内容与 IP/MA git HEAD 逐件同、只 mtime 变;不在 guard 清单内故 audit 不报)并把 my_nodes 同步进引擎家(165 条目);为量失败态对成片件 chmod 000→复原 0o605 约 66 s(size/mtime/sha256 同,**ctime 变了不可复原**);对自起实例的引擎发过 3 次 SIGTERM(均自动拉起);guest 调试键 `manying.workbench.debugOpen` 置后已摘(键 25→24)。
- **机器例照跑〔r2 K;退出实例后对工作树,所测文件无未提交改动〕**:stage-ui `node --test *.test.mjs` 96/96;vitest 10 件 221 passed;pytest `test_bridge_actions.py`+`test_bridge_sidepanel.py` 126 passed。
- **顺带发现〔r2 I,不判〕**:①媒体读句柄不随请求中止释放(`apps/frontend/electron/rendering/plugins/remotion/media-bridge/media-bridge-server.ts:218/:228` `createReadStream().pipe(res)` 无 close/abort 处理;同实例对 4K 成片件读句柄 9→13,退出归 0——长时间反复预看会累积);②`POST /comfy/bridge/reference` 400 集中在引擎启动窗=已归档的「引擎不在 400 无退避」;③R8 再开耗时落在 5 s tick;④引擎家 my-nodes 同步不清 5 个旧哈希工作台资源件;⑤`doc.js:37`/`:331-332` 注释仍写「同 kind 单飞闸」(与 D-7 现行实现不符,仅注释);⑥宿主加载遮罩仍闪(开#1 52 ms、开#2 2 ms)、拒答态工作台内仍有一行英文说明(第四期项,另役)。
- **证据件**:r2 件正文写的 `/tmp/p6-r16/`(重启即清)已由主会话整夹拷入本档 `research/evidence-r2-1203/`(**主会话补注自记 154 件 78,198,252 B;记账员实数同,其中 ≥1MB 21 件[截图为主]、<1MB 133 件**;**未入 git**——本笔不带入,入库与否与粒度候主会话/用户定;比照 `36713b127` 先例「<1MB 件入档、≥1MB 不入源码仓」)。

#### 6. 复审(第二轮=末轮)结论与必改项处置

- **结论〔复审〕**(工作流节点 00:04–00:27):`approved:true`;**必改 0 条**(`mustFix=[]`);意见 11 条。逐项结论①–⑨**均过**:①跨语言例真由宿主路径产载荷(`handleFinalVideoOpen`→真 `fs.statSync`→真 `MediaBridgeServer`→`JSON.stringify`,喂真校验器;红态=真因浮点被拒);②连审两镜按 note 各领各的回执,三环各有突变红,无定时触发;③降级态可返回、原因可读(复审员 jsdom 探针 13/13);④白名单闭合/未知 kind 拒(含 `storyboard-review`、`workbench-open-studio`、空串、`__proto__`)/缺来源拒/非对象拒/分发实参与回执透传全覆盖;⑤零写例覆盖已迁移布局,当前版登记失败=失败暂存+吊销不冒充;⑥见 F-6 口径说明;⑦info 级已恢复(基线 `8a8220793^:390` 为 toast.info 且不关编辑器,现 `useWorkflowNodeEditor.ts:408-409` 同句同级);⑧行为例真走注入的 request/readImage/write 并断言全参;⑨F-9 仅测试件。
- **复审自跑读数〔复审·干净 HEAD 导出〕**:stage-ui 96/96 exit 0;vitest 7 件 170 例全过;`npm run test:related -- <7 个改动源文件>` 13 件 179 例 exit 0;`tsc --noEmit -p frontend/config/tsconfig.json` exit 0;`npm run lint` exit 0;my_nodes 域 997 passed 1 skipped exit 0;engines 域工作树 1397 passed 2 skipped 7 subtests exit 0、干净导出 **1395 passed/2 failed/2 skipped**(2 红=`test_flux3_daojie_workflow_contract.py`,`FileNotFoundError` 于本机未跟踪夹具 `.trellis/tasks/10-20-trellis-audit-remediation/research/round3-provenance/human-approval.json` 与 `.trellis/tasks/archive/2026-10/10-18-daojie-conflict-p3-subject-docs/backups/道劫_类型主体句示例.md.bak-1019-p3`,导出里没有;与九笔无关)——与各提交说明自记数字逐项一致。
- **复审独立复核〔复审〕**:导出副本上逐个还原修法(已复原,仓库零改)——F-1 去 `Math.round`→2 failed;F-2 宿主环项去 note→1 failed、页面改按时刻认领→4 fail、sidecar 丢 note→1 failed;F-3 catch 还原→1 fail;F-4 白名单去 `final-video-open`→4 failed;F-5 关当前版失败分支→1 failed;F-6 关 canvas 拒绝→1 failed;F-7 notice 回 error→1 failed;F-8 去人审身份校验→1 failed、去 `source=canvas`→1 failed。真校验器独立驱动:float mtime REJECT/int ACCEPT/bool REJECT。F-3 jsdom 行为探针 13/13(降级载荷清单→点行→失败面带「◀ 返回镜清单」+可读原因→返回零复取回放清单→第二行同样有返回钮)。中间提交树 `4d94dead8`/`4e79650d0`/`dda10f748`/`324485571` 各自相关测试绿(stage-ui 94/96/96/96)。
  - **记账员对照**:复审的 F-3 jsdom 探针判「降级载荷清单→点行→有返回钮」,而 r2 真机同场景两跑「无返回钮」——差异在载荷行是否带 id(真机生产载荷不带 id,走对齐兜底 `mode:"chapterShots"`;探针夹具的行形状 r2 件未述,记账员不推断)。**以 r2 真机读数为准:F-3 真机未过。**
- **复审未跑〔复审〕**:真机全部项(其后由 r2 承接 R8/F-3/F-5 耗时/F-6);`npm run test:all -- --skip-release` 全量、全量 vitest、engines/my_nodes 以外四个 py 域(其后脚本跑了 `test:all`,见 §3);`build-mac.sh`(其后已跑,见 §4);F-11 GitNexus 读数未复核(只见提交说明与在盘文件)。
- **复审核对结论〔复审〕**:留证日志九项齐、红先于绿先于提交、红因与提交说明相符;两处红偏弱已由突变红补证(F-8 `fix-F8-t2-red.log`=模块缺失 no tests;F-3 纯函数红=typeof undefined);`fix-commit-f2only-host.log`(23:43,1 failed | 79 passed)不是 `4d94dead8` 的缺陷(失败体里已有 F-8 的 `runCanvasStageDocSave`——工作树当时含未提交 F-8;该提交自身树复审会话实跑 80/80);九笔共 17 件,逐笔 diff 只含所述 hunk,他会话在途件(`server.py`、`storyboard-json/table`、`stores/*`、`package.json` 等)无一被卷入;产品码 diff 零新增 `setTimeout`/`setInterval`/`requestAnimationFrame`/`subscribe`,写路唯一触发仍是点击(`detail.js:1286-1290`、`doc.js:409-410`)。反向一提:本任务 `prd.md` 的 D-7/D-8 两行被他会话提交 `36713b127` 带入库(`541e62a40` 说明已记),非九笔之过。
- **必改项处置**:必改 0 条,无可处置。11 条意见逐条处置——
  1. ①–⑨ 逐项结论:无需处置。
  2. **F-2 注释与实现相反(非拦门)**:`stage-ui/doc.js:37`、`:330-333` 仍写「同 kind 单飞闸」——**未处置**(本轮未改;记账员核 HEAD `doc.js:37`、`:331` 仍在)。改法=两处注释改「同 kind 可并发在途;按 note 精确对号;仅结局未知时下次提交前两次只读」+`doc.test.mjs` 现有 F-2 例加 `doesNotMatch(/单飞闸/)` 钉。
  3. **F-3 残留①(非拦门)**:`detail.js:1217`(`showTableSelection` 的 catch)仍渲裸 `errorHTML(error?.message)`(复审探针:表格路由通、点行前引擎断→右栏正文「Failed to fetch」,表格仍在,非死胡同)——**未处置**;r2 无此项读数。改法=`:1217` 改 `errorHTML(readableLoadError(error))`+契约例。
  4. **F-3 残留②(非拦门)**:直开整章镜清单(`kind=storyboard`→`mode chapterShots`,`detail.js:1082/:1105-1120`)清单取到后引擎再断→点行失败面无返回钮——**未处置,r2 真机坐实**。改法=chapterShots 分支渲染后把 html 存进 `current.degradeHTML`(或 back-list 在仅有 `listData` 时用 `chapterListHTML(current.listData)` 回放不复取)。
  5. **⑥ F-6 口径说明(非拦门)**:落的是 D-8 备选 α,不是「按序列化后文本比对」;清单 F-6 行字面未同步——**本笔记账落档**(清单表下补注,F-6 行以 D-8 为准);D-8 附候裁(App 侧 `openNodeJson("storyboardTable")` 全库仅 `useWorkflowNodeEditor.ts:340/:430` 与 `useStudioViewModel.ts:191/:373` 透传、无组件调用=App 目前无可见 JSON 编辑入口,拒绝文案因此未指路)**仍候用户**。
  6. **⑩ 白名单记录缺口(非拦门)**:**本笔记账落档**,见 §7 带标注补正。
  7. **F-10 未做(复审时)**:其后脚本已跑门,读数与定性见 §3。
  8. 读数·本会话实跑 / 读数·独立复核 / 未跑·如实列 / ⑨⑩ 核对结论 四类(4 条):照录如上,无需处置。(合计 11 条=1+1+1+1+1+1+1+4)
- **评审上限已到**:本轮=第二轮=末轮(主会话定);按用户全局规矩「同一改动的主观评审累计最多 2 轮,修复后不重置」——**其后为修 F-3 真机未过与上述残留而起的改动,不再有本轮评审额度**,是否另起评审/由谁验,候用户裁。

#### 7. 带标注补正与遗留(记账落档;**候用户追认,可否决**)

- **整改白名单带标注补正(复审末轮⑩)**:九笔里三件测试件不在任何白名单/放行行内,实落如下,记账补记——`apps/backend/comfyui/tests/test_bridge_sidepanel.py`(`4d94dead8`;F-2 行只列 `bridge_sidepanel.py`)、`apps/frontend/electron/main/main-workbench-chapter-contract.test.ts`(`6aeb4cd02`;F-4 行即为此件补例)、`apps/frontend/components/panels/studio/canvas-stage-hooks.test.ts`(`64d3f87a5`,新件;D-9 只点名 `.ts`)。另 D-7 写「仅 :282-290 环项加一行」,实落=`ComfyCanvasStudio.tsx:283-297` **+6 行**(3 行注释+typed 局部量 `entry`+`note: item.note`+`ring.push(entry)`),同一目的(记账员核 `4d94dead8` 该件 hunk `@@ -280,14 +280,20 @@`)。F-2 另以交叉类型就地补 `BridgeLastAction & { note?: string }`,未改白名单外的类型件 `comfy-sidecar-bridge.ts:632`——主会话可择机把 note 进类型〔施工〕。
- **遗留(交主会话/用户)**:
  1. **F-3「有返回钮」真机未过**——需另役修:让对齐兜底路径(`mode:"chapterShots", needAlign:true`,`detail.js:67-74`)的失败面也给返回钮,并按复审改法收掉残留②;**补「载荷行无 id」行为例**(现机器例只有纯函数+源码串契约,故机器例绿而真机未过);修后真机停引擎点验(两入口:表格降级清单、直开整章镜清单)。
  2. 复审末轮非拦门意见未处置两处:F-2 注释陈旧(`doc.js:37/:331`)、F-3 残留①(`detail.js:1217`);残留②并入上条修。
  3. 收官门在 HEAD 不可能 exit 0:既有红 `build-scripts.test.ts:1013`(11-30 `9c20e3331` 遗留,两件不在白名单未修)+hygiene 两子件(file-size HARD `ComfyCanvasStudio.tsx` 851 行;`mistake_notebook_consolidate_1126.py` MMDD);门后六段本轮未跑。
  4. GitNexus:六笔 `detect_changes` PARTIAL(结构性)、strict freshness exit=1(见 §2)。
  5. **静默门脚本字面量笔误**(§4):`漫影工作客`≠`漫影工作室`,「无漫影实例」检查空转——主会话修脚本前,该门的这一半读数不可信。
  6. 候用户追认的代裁 D-1…D-9(上表)仍候;D-8 附候裁=App 无可见 JSON 编辑入口。
  7. 候裁:AC-T2-4 量法「零改动」偏差(`storyboard-image-review-gate.ts` 在第三期窗内经他会话 `ec7ede610` 改过 +23/−8)是否豁免——r1 验收员请主代理裁定,至本笔无裁定记录。
  8. 真机未量项的制约(10 条留空的尾注):(a)人审只能用户本人点击且 chapter-001 19/19 已审,无待审样本;(b)本机 chapter-001 无配对数据(对比)、无第二版成片、无竖幅/无图磁贴、无 60 字×40 镜样本;(c)F-6 受理文本保存会把 19 镜人审态不可逆打回 pending。要补量须先备样本章/测试项目(或用户亲点),**不是再跑一遍验收就能出数**。
  9. r1 动过 Mac 存盘(2 条 scriptDraft 历史条目,经 App 保存管线)→ r1 件记「Mac→Win 推送待安排」;其后 `59fbc9f37` 记「Windows 侧角色库受控推送完成…推送两件」——是否覆盖本条存盘改动,记账员未核,留主会话确认。
  10. r2 顺带发现五条(§5)未立案:媒体读句柄累积、R8 再开 5 s tick、旧哈希资源件滞留、`/comfy/bridge/reference` 启动窗 400、App 启动重写根层 6 件(不在 guard 清单)。
  11. `research/evidence-r2-1203/`(154 件 78 MB)未入 git,入库口径候定(§5 证据件)。
  12. status 仍 `in_progress`:收官/归档候用户裁。
- 〔1203 r3 后现态:上列 12 条逐条映射见文末「1203 凌晨补修」§7——第 1/2 条与第 3 条的既有红 `build-scripts.test.ts:1013` 已由补修三笔处置(第 1/2 条经 r3 真机两跑复验过;D-10 经收官门首段转绿与 r3 机器例旁证);第 3 条的 hygiene 既有红、第 4 GitNexus、第 5 静默门字面量(本轮脚本未改,仍空转)、第 6–12 仍候〕

#### 8. 勾选态(1203 改写后;依据=两轮真机读数,逐条尾注见上方 Acceptance Criteria)

| 态 | 条数 | 条目 |
|---|---|---|
| 勾 | **8** | AC-T1-1(r1)、AC-T1-3(机器例+r2 补证)、AC-T2-2(r1)、AC-T3-1(r1)、AC-R8-1(r2)、AC-R8-3(r2)、AC-R8-4(r2)、AC-R8-5(r2,外部播放器一项为粗读) |
| 留空·量法含未量项 | **10** | AC-T1-2(样本面)、AC-T2-1(竖幅样本)、AC-T2-3(落库须本人点击)、AC-T2-4(同指纹+零改动偏差)、AC-T2-5(无待审样本)、AC-T2-6(对比正向渲染无配对数据)、AC-T2-7(真机发车)、AC-T3-2(三项未量+整改包读回未量)、AC-T3-3(App 面回归)、AC-R8-2(仅一版) |

- 取舍口径:**真机量过且过的才勾**;量法含未量项的一律留空,尾注分列已过部分与未量原因。与主会话 r1「一眼看结论」表的差别如实记:该表记「过」的 AC-T1-2/T2-1/T2-6/T3-3,按验收员原文各带一项未量(样本面/竖幅样本/正向渲染/App 面回归),本笔**留空不勾**。
- 勾的 4 条 T1/T2/T3 项量于 r1 包(`7267be46`),整改包(`03792a2f`)未复量(r2 范围只含 R8/F-3/回归);记账员 diff 核过九笔不触表格段/单镜布局段/全文查看渲染段的选择器与函数(F-3 仅把单镜正文返回钮改为与失败面共用 `backButtonHTML`,提交自述行为不变;F-2/F-3/F-6 后 stage-ui 96/96 仍绿)——**如要求「现装包上复量」,这 4 条应退回留空,候主会话定**。
- F-3 真机未过不改变 AC-T1-3 的勾(其量法=机器例,r2 另证降级清单在场+原因可读),但降级路径点行无返回钮是**在役缺陷**,列入遗留第 1 条。
- 〔1203 r3 后:勾 8/留空 10 不变;AC-T1-3 尾注的「在役缺陷」已销(F-3b+r3),AC-T1-1/R8-1/R8-3 加 r3 旁证或再证,R8-4/R8-5 r3 未复量;逐条见「1203 凌晨补修」§8〕

#### 9. 账面(本笔)与记账员核对

- 账面:prd 本节(整改实况 §1–§9);Acceptance Criteria 18 条改勾选态与尾注(勾 8/留空 10),各阶段「AC 量法定死」子项同步;Goal 注、AC 节头注、Verification 表三行追加 1203 读数并增整改轮一行、「真机待验收清单」与「勾选态小结(18 条)」各加一行指向本节;「整改清单」表下加补注。**「用户裁定」节、U-P1–U-P9 裁点表、D-1…D-9 代裁表、各阶段白名单/做法原文与「1202 晚」既有正文一字未动(只追加、不改写)**。task.json:notes 追加进度,status 仍 `in_progress`。research:入库 `real-machine-acceptance-1202-r2.md`(只读核对,未改一字;160 行、37,072 B、sha256 前 16 位 `9aa904f54e790090`)。
- 记账员本役实跑(只读;此外一律未跑):
  - `git merge-base --is-ancestor` 九笔×HEAD 全 yes;`git diff --name-only 500c94d01 cf824532a`=17 件、`--shortstat`=+1464/−166;`git log 500c94d01..cf824532a` 恰 9 笔;`8a8220793` 是 `dda10f748` 祖先;`git diff --stat cf824532a c6f4b8088 -- apps` 与 `cf824532a HEAD -- apps` 均空。
  - 九笔提交说明全文读(`git show --stat --format=…`),impact/detect_changes 读数照录;`logs/gitnexus/F{1..9}-detect-changes-staged-mcp.txt` 9 件读全,与提交说明同数。
  - 留证日志 38 件(`.tmp/phase3-1202/logs/fix-*`)先 `wc -l` 再抽汇总行(ℹ tests/pass/fail、Test Files/Tests、pytest 汇总、exit=):**在盘、数字与提交说明逐项一致**(F-8 `…-source.log`=2 failed | 88 passed 取自日志,提交说明该处未给数);未通读日志正文。
  - r2 件(160 行)全文读两遍(首读 158 行版、主会话加补注后重读现版,逐行比对只差补注一行+空行;全文无全长令牌);承重行号对源码抽核——`main-final-video.ts:180-185/:270/:274`、`ComfyCanvasStudio.tsx:287-292/:474`、`bridge_sidepanel.py:31/:54/:81-83`、`detail.js:72/:386/:461/:469/:879/:945/:988/:1022/:1149`、`doc.js:37/:124/:331/:346`、`stage-payload-map.ts:163-175`、`useWorkflowNodeEditor.ts:38/:141-142/:164/:178/:408`、`studio-store-continuity-helpers.ts:113-128`、`canvas-stage-hooks.ts:79/:136/:155`、`media-bridge-server.ts:218/:228`——全部对得上(r2 写 `bridge_sidepanel.py:68-93`,函数定义实在 `:54`、note 保留在 `:81-83`,属区间引法非错)。
  - 装机:shasum/codesign/defaults/diff -rq/grep 计数/冒烟报告字段(§4);收官门唯一红单件复现(§3);收官门/静默门/打包/装机比对四节读数取自工作流运行库(只读 `dwf_node.result_json`,`mode=ro` 打开)。
- 本笔提交前机器门(记账员实跑):`python3 .trellis/scripts/task.py validate <任务档>` 绿(改前、改后各一跑,exit 0;`prd.md` 超 `context_injection.max_file_bytes` 的警告既有——改前 83,160 B、改后约 155 KB);GitNexus `gitnexus_freshness_check.py --strict` exit=1(索引建立后 35 件变过=他会话在途件,本笔三件不在其中;文档提交不起索引刷新),`detect_changes --scope staged`:changed_files=3、changed_count=0、affected_count=0、risk_level=low,无 partial/truncated、无 unmapped(干净——三件为 .md/.json,零索引符号重叠)。
- 未做/未跑(如实):机器门未复跑(`test:all` 全链、stage-ui、vitest 各件、py 两域);真机零;r2 件与证据夹未改;`/tmp/p3-bookkeep-1203/` 为记账员自用草稿(运行库导出件与一处复现日志),不入库。

### 1203 凌晨补修(F-3b、复审两条非拦门意见、D-10;记账员 1203 03:2x 照录并核对入库。读数来源:**〔施工2〕**=补修三笔提交说明与施工员回报(`git show` 原文);**〔复审2〕**=补修复审返回(工作流节点 02:25–02:35);**〔脚本〕**=本轮工作流运行库 `dwf_node.result_json`(run `dwfrun-1cf76950…`;收官门/静默门/打包/装机比对);**〔r3〕**=`research/real-machine-acceptance-1203-r3.md`(复验员原文 150 行;记账员只读核对、一字未改,入库 sha256 前 16 位 `6474c617a66c88ef`);**记账员实跑**只见 §9)

#### 1. 缘起与三笔提交

- **缘起**:上笔记 F-3「有返回钮」真机未过(r2 D.3,两跑皆无)+评审残留②坐实;评审末轮另两条非拦门意见未处置(注释陈旧、残留①);收官门唯一红 `build-scripts.test.ts:1013` 两件不在白名单未修。主会话 1203 凌晨派补修:**三笔、5 件、+243/−46**(`6844ad5a3..3412b21cf`,逐笔为 HEAD 祖先——记账员核)。施工/复验口头编号「AC-T1-4」=整改清单 F-3 行的验收「真机停引擎点验」,本档 18 条 AC 里无此条。

**F-3b 失败面「有清单可回」就给「◀ 返回镜清单」——`fa1515f71`**(02:18:42;`stage-ui/detail.js` 与 `detail.test.mjs` 2 件 +221/−39)

- **真机未过根因〔r2 D.3+施工2〕**:生产载荷 `tableRows` 十字段不带 `id`(`stage-payload-map.ts:162-172`)→`payloadListHTML` 的 `data-shot-id` 为空(`detail.js:386-395`)→点行经 `resolveDetailRequest` 走「旧行缺 id」对齐兜底 `mode:"chapterShots"+needAlign`(`detail.js:67-74`),不是 `mode:"shot"`→F-3 的 catch 只在 `mode==="shot"` 且 `degradeHTML` 在场时给钮,对它恒空;残留②同根(引擎在时开整章镜清单:`current.listData` 在、`degradeHTML` 空,杀引擎后点首行→单镜失败面无钮、清单被顶掉)。F-3 的机器例是纯函数+源码串契约,没有「载荷行无 id」的行为例,故机器例绿而真机未过。
- **改法〔施工2〕**:`detail.js:462` 新纯函数 `listReturnHTML(state)`(降级清单已渲染的 HTML 在场=回放它;否则现清单数据 `listData.shots` 在=经 `chapterListHTML` 回放;都没有=`""`→不给钮);`:1086` `showRequest` 导出并接受可注入 deps(`renderShell`/`fetchShotDetail`/`fetchTable`/`fetchList`,生产恒走真函数);`:1094-1096` 下钻(`mode==="shot"` 或 `needAlign`)时把「回得去的清单」接过来存成 `degradeHTML`(此前只随 `mode==="shot"` 带,对齐兜底那一跳把它清掉=清单丢失);`:1169` catch 改为两种下钻只要 `listReturnHTML(current)` 非空就给钮(没有清单可回=新开即失败不给);`:1131` 对齐兜底对上镜后进单镜标 `fromList:true`;`:1259` `returnToList`(从 `onRootClick` 的 back-list 分支抽出,`:1286` 只调它):两路都只回放、零复取(此前现清单那一路会重取 `showRequest(chapterShots)`,引擎停时返回即再败)。载荷行 `data-shot-id` 仍只带载荷行本就有的 `row.id`(真机载荷无 id=留空,不编造;本笔零改);`stage-payload-map.ts`/`ComfyCanvasStudio.tsx`/`comfy-sidecar-bridge.ts` 未动。
- **有意的行为变化〔施工2+复审2〕**:①引擎在时的「清单→单镜→返回」由重取清单改为回放内存里的清单(复审探针:修前返回复取 1 次、修后 0 次)——返回后看到的是下钻前那批行,期间状态变化不刷新(浮层开着时本就不重取清单,影响面小);②对齐兜底对上镜后进单镜那一跳加了 `fromList:true`——该单镜详情现在带「返回镜清单」钮(此前无),此跳只有源码契约钉(`detail.test.mjs:1481` 例内)、无行为例。已记入 AC-T1-3 尾注。
- **行为例〔施工2〕**:`detail.test.mjs:1540` 真机形态(载荷行按 `evidence-r2-1203/storyboardTable-payload-rows.json` row0 十一字段无 id 造 19 行→真 `showRequest`+真 `resolveDetailRequest`→`mode:"chapterShots"`+`needAlign`→失败面须含返回钮;含「返回后 19 行在场、零复取、再点另一行仍有钮」)、`:1584` 残留②(引擎在开整章镜清单→引擎停→点行 `mode:"shot"`→失败面有钮;返回=清单回放、零复取)、`:1621` 边界(没有清单可回不给钮、载荷行原生 id 才带);既有 F-3 源码契约例 `:1481` 随逻辑更新并加钉「返回函数体零 showRequest/零 fetch」。
- **先红后绿〔施工2;在盘日志记账员抽汇总行同数〕**:`fix2-f3-red.log`(02:16,`node --test` stage-ui 99 例 **97 pass | 2 fail**——两红恰是两条真机形态行为例,实际渲出的失败面=`<div class="dt-shot-view"><div class="dt-warn">引擎不可达(未启动或网络不通)</div></div>`=只有原因无钮,与真机截图 f3-s2-04/f3-s1-02 同形)→ `fix2-f3-green-pre.log`(02:17,98 pass | 1 fail=旧 F-3 源码契约被新逻辑顶红后改写)→ `fix2-f3-green.log`(02:18,**99/99**)。红是用「只加可注入缝、逻辑不动」的中间态跑出来的(缝不加,旧 `showRequest` 无 DOM 驱动不了,红就落不到真因上)。
- **复审2 独立复核**:在修前树(`fa1515f71^`=`6844ad5a3`,apps/ 与 r2 装机包逐字同)用 jsdom 真点复现(载荷 19 行/11 键/无 id→首行 `data-shot-id=""`→对齐兜底→失败面无钮;残留②形态同);修后(HEAD `8fc294d4e`)同探针:两种下钻失败面均带「◀ 返回镜清单」,返回=19 行回放、复取 0 次,回清单后再点另一行仍有钮,`payloadListHTML` 零改;突变(已复原,仓库零改):catch 还原为只认 shot→2 败、carry 去掉 `needAlign`→2 败、`returnToList` 改复取→3 败、行键拿 index 编造→2 败、对齐下钻丢 `fromList`→1 败。
- **GitNexus〔施工2〕**(现有索引,未刷新,自报 behind 22 commits):impact(upstream)=`showRequest` LOW(impacted 6/direct 3)、`showTableSelection` LOW(1/1)、`onRootClick` UNKNOWN(事件监听器按值注册,索引不记此类引用;文本检索核对=`detail.js` 单处 `addEventListener` 注册,无其他调用方);无 HIGH/CRITICAL。`detect_changes --scope staged`:changed_files=2 changed_count=7 affected_count=0 risk_level=low;partial/truncated 均未置、unmapped_files 无(**干净**)。机器门:stage-ui 99/99。

**末轮复审两条非拦门意见——`7af4bcc1f`**(02:20:35;4 件 +21/−6)

- (a)〔施工2〕`doc.js:37-38` 与 `:330-334` 注释改为现行语义「同 kind 可并发在途;按 note 精确对号;仅结局未知时下次提交前两次只读」,连同同行陈旧词「占闸」一并去掉(仅注释,非注释改动行=0);`doc.test.mjs:185` 现有 F-2 例加 `doesNotMatch(/单飞闸|占闸/)`——钉在原文面 `DOC_SRC`(`:30`;`DOC_CODE` `:31` 剥了注释,钉不到陈旧注释)。
- (b)〔施工2〕`detail.js:1237` `showTableSelection` 的 catch 由 `errorHTML(error?.message)` 改为 `errorHTML(readableLoadError(error))`;`detail.test.mjs:1470` 补源码契约(右栏过 `readableLoadError`、不渲裸串;全件零 `errorHTML(error?.message)`)。
- **先红后绿〔施工2〕**:`fix2-review-red.log`(02:19,100 例 **98 pass | 2 fail**,恰两条新契约)→ `fix2-review-green.log`(02:19,**100/100**)。
- **复审2 突变(导出副本上,已复原,仓库零改)**:右栏还原裸串→1 败;`doc.js` 注释写回「单飞闸」→1 败。
- **GitNexus〔施工2〕**:impact(upstream)=`showTableSelection` LOW(1/1);`doc.js` 仅注释(`saveDoc` 函数体零改);无 HIGH/CRITICAL。`detect_changes --scope staged`:changed_files=4 changed_count=2(`onRootClick`、`saveDoc`=行号位移/注释相邻的映射)affected_count=0 risk_level=unknown;**partial=true**——unmapped_files=`detail.test.mjs`、`doc.test.mjs`(测试件,索引无其符号=已知形态;hunk 已人工读过)。机器门:stage-ui 100/100。

**D-10 既有红断言同步——`3412b21cf`**(02:22:23;1 件 +1/−1;**白名单外,主会话代裁,候用户追认**——代裁表已补 D-10 行)

- 〔施工2〕`apps/frontend/config/build-scripts.test.ts:1013` 断言字面量由 `spawnSync("/usr/bin/lsappinfo", ["front"]` 改为现行源码字面量 `run("/usr/bin/lsappinfo", ["front"]`(`smoke-focus.mjs:36`),同行尾注说明;`:1014-1017` 原样未动=原意保持;`apps/build/smoke/smoke-focus.mjs` 零改动(禁改令)。
- **先红后绿〔施工2〕**:`fix2-d10-red.log`(02:21,改前本轮亲手复现:`cd apps && npx vitest run frontend/config/build-scripts.test.ts --config frontend/config/vite.config.ts` → **Tests 1 failed | 96 passed (97)**)→ `fix2-d10-green.log`(02:22,**Test Files 1 passed / Tests 97 passed (97)**)。复审2 同形突变(导出副本,已复原):断言还原为 `spawnSync(`→1 败(=D-10 的红);front 查询换 osascript→红;换 screencapture→红。
- **GitNexus〔施工2〕**:零改产品码;`detect_changes --scope staged`:changed_files=1 changed_count=0 affected_count=0 risk_level=unknown;**partial=true**——unmapped_files=`build-scripts.test.ts`(改动行在匿名 it() 回调内=已知形态;hunk 仅断言字面量一行)。
- **终态机器门〔施工2·三笔提交后实跑〕**:stage-ui **100/100**(`gate2-stage-ui-final.log`);`npm run test:related -- apps/frontend/config/build-scripts.test.ts` 97/97;engines 域 1397 passed 2 skipped 7 subtests;my_nodes 域 997 passed 1 skipped;tsc exit 0;三笔预提交钩子均「✅ Pre-commit passed」(本轮未被他会话在途件卡红)。未重跑 vitest 全量相关集(上轮 13 件 179 例与本轮改动无交集)。
- **白名单〔复审2〕**:`fa1515f71`/`7af4bcc1f` 共 5 件全在 T1–T3 白名单内;`3412b21cf` 的 `build-scripts.test.ts` 在白名单外(D-10);三笔逐笔 diff 只含所述 hunk,他会话在途件无一被卷入。

#### 2. 补修复审结论与必改项处置

- **结论〔复审2〕**:`approved:true`;**必改 0 条**(`mustFix=[]`);意见 9 条。①–⑥ 逐项结论均过(F-3b 红真复现真机形态/注释改述并钉住/右栏说人话/白名单与 hunk/留证齐且红先于绿先于提交:`fix2-f3-red` 02:16→green 02:18→提交 02:18:42;`fix2-review-red` 02:19→green→提交 02:20:35;`fix2-d10-red` 02:21→green 02:22→提交 02:22:23)。本轮补修复审是主会话在首轮「第二轮=末轮」之后另起的一轮。
- **9 条意见逐条处置**:
  1. ①–⑥ 逐项结论:无需处置。
  2. **④ D-10 断言同步·原意基本保住,少一枚钉(非拦门)**:原意=macOS 焦点取样用 lsappinfo、不引 osascript/System Events,现 `:1013` 认 `run(…)`,`:1014-1017` 四条未动;`9c20e3331` 是给 Windows 加依赖注入的真重构,macOS 路径语义未变(`smoke-focus.mjs:5` 缺省 `run = spawnSync`),不是为迁就实现而改(复审在导出副本上突变:front 查询换 osascript→红;换 screencapture→红;断言还原为 spawnSync→红)。缺口:旧字面量同时钉住了执行器 `spawnSync(`,新字面量钉不到缺省绑定——把 `smoke-focus.mjs:5` 的 `run = spawnSync` 改成空函数,该件仍 97/97 全绿。改法=`:1013` 后补一行 `expect(focusHelper).toContain("run = spawnSync");`——**未处置**(候主会话定;`apps/frontend/config` 仍不在白名单)。
  3. **F-3b 边界残留(非拦门)**:`detail.js:1131-1133` 对齐兜底取到清单但行数不符(`alignShotId` 回 null)时渲的是新取的清单(`chapterListHTML(data,{mismatch})`),却不更新 `current.degradeHTML`;而 `listReturnHTML`(`:462-465`)优先取 `degradeHTML`→返回回到的是旧的载荷清单(连同已过期的「引擎不可达」提示),不是刚下钻的那张清单。前提=「引擎在浮层开着时恢复」——本机杀引擎后 webview 约 13–15 秒即重挂,实际难达;远端引擎布局可能可达;非死胡同。改法=该分支渲完顺手 `current.degradeHTML = 刚渲的那段 HTML`+补一条行为例——**未处置**;r3 未量(真机不可达)。
  4. **⑤ 记录缺口(非拦门)**:PRD 当时无 D-10/F-3b/三笔哈希,D-10 只在提交说明里——**本笔记账落档**(代裁表补 D-10 行;本节逐项记三笔与 r3 结论)。
  5. **F-10 现状(供记账)**:D-10 后收官门首段已绿(复审在干净 HEAD 导出跑 focused-tests 段=31 files/314 passed);`npm run hygiene` 在 HEAD 仍 exit 1(两子件红早于本轮)→`test:all --skip-release` 在 HEAD 仍不可能 exit 0——其后脚本跑门印证,见 §3。
  6. **有意的行为变化(请记入 AC 尾注)**:**已记入**(上方 AC-T1-3 尾注与本节 §1)。
  7. **未验/未跑(如实列)**:复审时 F-3b 真机未验(其后 r3 承接);python 六域/全量 vitest/`test:all`/`build-mac.sh` 复审未跑(其后由脚本跑,见 §3/§4);GitNexus 读数复审未复核。
  8. **读数·复审自跑**(干净 HEAD `8fc294d4e` 导出):stage-ui 100/100 exit 0;focused-tests 段 31 件 314 例 exit 0(内含 `build-scripts.test.ts` 97/97);tsc exit 0;eslint exit 0;design-lint exit 0(error 0|warn 13);`npm run hygiene` exit 1(两子件);修前树 stage-ui 96/96、`build-scripts` 1 failed|96 passed;突变 8 处均红(已复原,仓库零改;逐处见 §1 三笔分列)。
  9. **小疵(非拦门)**:`detail.test.mjs:375` 旧注释「按花括号配对截出函数体…」原是 `fnBody` 的说明,F-3b 把带自家 JSDoc 的 `sliceFn`(`:377`)插在它与 `fnBody`(`:385`)之间,注释悬在 `sliceFn` 上方(挪到 `:385` 之前即可);`doc.js:332` 括注「不拒任何一次点击」说的是对号骨架,文档编辑器自身仍有 busy 守卫(`:336`),不矛盾但易误会(可加半句限定)——**均未处置**。
- **施工员读码发现(未修,请主会话裁定)〔施工2〕**:`onRootClick` 的 shot-detail 分支(`detail.js:1289-1296`)没把行上的 `data-idx` 传给 `resolveDetailRequest`,而对齐兜底取 `alignIndex = Number(input?.idx) || 0`(`detail.js:73`)→`alignIndex` 恒 0;`showRequest` 随后用 `alignShotId(list, rowCount, 0)` 找 `index===0` 的镜→恒 null。后果:引擎停时打开的载荷清单(行无 id)若在引擎自动拉起(约 13 s)之后才点行,取数成功但对齐必失败,渲「表/分片换代不一致,请重开工作流」的真实清单——警示文案是误导(表并没换代)。**读码所得、未跑例复现、未修**;修法=`onRootClick` 多传一个 `idx: actEl.getAttribute("data-idx")`(一行);派单明令「载荷行没有行键就不编造」,施工员未借改 idx 之名绕它。记账员核过代码形状同述(`detail.js:1289-1296` 只传 `shotId`;`:73`、`:98`)。

#### 3. 补修后收官门(含卫生检查类逐件定性)

- **命令与分段读数〔脚本〕**:`cd apps && npm run test:all -- --skip-release`(world-run 节点 02:35:45→02:38:12)→ **exit=1**;门的落盘报告 `apps/output/automation/quality-gate-report.json`(generatedAt 2026-12-02T18:38:12.275Z;记账员读):ok=false、releaseSkipped=true——① focused-tests **passed** exit 0(17.8 s;上轮唯一红已由 D-10 修掉);② typecheck **passed** exit 0(15.6 s);③ lint **passed** exit 0(8.4 s);④ python-tests **passed** exit 0(103.0 s;`python-tests-report.json` 同刻生成:六域 engines/my_nodes/chapter_video/build_scripts/backend_unittest/trellis 全 passed,chapter_video 域 2 例按 S0 裁定 deselect);⑤ **hygiene FAILED exit 1**(2.0 s);首败即停(`run-quality-gate.mjs:147`),其后 `test`(`npm run test`,含 pretest pytest)与 `smoke:aitoearn-upgrade` 两段**未跑**。派单尾段只见第四段 python 的 `OK (skipped=3)`,红在尾段之后——定位靠落盘报告。
- **hygiene 七子件〔施工员原样重跑 `npm run hygiene`,日志 `.tmp/phase3-1202/logs/gate3-hygiene.log` 908 行;记账员读法:前 330 行逐行,后段 file-size 的 WARN 条目 JSON 行按类折叠(159 条 WARN、4 条 HARD),其余逐行〕**:FAILED scripts-hygiene(exit=1)、PASSED docs-freshness(red=0 warn=0)、FAILED file-size(exit=1;HARD 4 个)、PASSED workflow-graph-lint、PASSED docs-current-audit、FAILED arch-layer-gate(越层边新增 0;不可达新增 2)、PASSED docs-version;汇总「RED scripts-hygiene,file-size,arch-layer-gate(子件 7 件,失败 3)」。
- **既有红逐件定性(施工员定性,记账员 git 只读自核同值)**:
  - **红 1·scripts-hygiene**:命中 `apps/build/scripts/mistake_notebook_consolidate_1126.py`,pattern=MMDD(规则 `scripts_hygiene.py` 的 `DATE_MMDD`,扫 `apps/build/scripts/` 顶层)。定性=**既有红**:命中件 11-27 19:21 入库(`2e4297b03`「错题集归总自检脚本入库」),规则自 09-28 `4d0b3563e` 就在;豁免表 `scripts-hygiene-exemptions.json` 在基线 `500c94d01`/`3412b21cf`/HEAD 对它 0 命中、`git log -S` 证从未豁免过;三件工作树干净——从入库那天起就红,早于整改五天。与本任务十二笔提交无关(提交零触 `apps/build/scripts`)。消红需登记豁免或改名/迁入 campaigns/(同日 `e9ff0760d` 给 4 件 1126 役产物补了豁免,本件漏登);`apps/build/scripts` 不在白名单且属错题集链(他会话在途件)→**未动**。
  - **红 2·file-size(HARD 4 件;逐件「基线 `500c94d01` / HEAD / 工作树」行数)**:(a) `comfy-canvas/ComfyCanvasStudio.tsx` 845/851/851=**既有红**(基线已过 800 线);845→851 是首轮 F-2 的 `4d94dead8`(D-7 放行)——红态不因这 6 行而变,但如实记:让一个已超线件又长了 6 行;消红=拆件或登记封顶,白名单外未动。(b) `image-workflow/use-storyboard-h3-video-batch.ts` 923/923/**925**(豁免封顶 923)=工作树超封顶——**他会话未提交改动**(status M,mtime 12-02 23:44:48),HEAD 已提交内容=封顶不红。(c) `lib/comfyui/h3/h3-shot-video-workflow.ts` 836/836/**838**(封顶 836)=同上(M,12-02 23:53:50)。(d) `lib/studio/remotion/shot-plan.ts` 790/790/**830**=他会话在途改动把 790 抬过 800(M,12-02 23:30:37),基线与 HEAD 均 790 不红。`git log 500c94d01..3412b21cf -- <(b)(c)(d)>`=0。**记账员自核**:四件三时点行数逐一同值。另:file-size 门只扫 `apps/backend/**/*.py` 与 `apps/frontend/**/*.{ts,tsx}`(`file_size_gate.py:54-58`),stage-ui 的 `detail.js` 现 **1381 行**、`doc.js` 428 行不在扫描范围(范围外,非过线不报)——F-3b 把 `detail.js` 从约 1300 行加到 1381 行,无门管它,如实备案。
  - **红 3·arch-layer-gate**「新增不可达文件(2)」:`electron/storage/studio-workflow-store-snapshot.ts` 与 `lib/studio/chapter-generation-storyboards.ts`。定性=**他会话在途新件,非补修引入**:两件 `git status` 均 `??`(未跟踪),mtime 12-03 01:30:15 / 02:08:34,基线里不存在,全库只有各自的 `.test.ts` 引用(尚未接入任何入口)。**记账员自核**同。
- **结论**:hygiene 三处红=两处既有(scripts-hygiene 1 件、file-size 1 件)+其余全来自他会话未提交在途改动(file-size 3 件、arch-layer-gate 2 件);**没有一处由本任务十二笔(首轮九笔+补修三笔)引入**;门前四段全绿。可修项=0。F-10 口径「exit=0 或既有红逐件定性」:**exit=1;红逐件已定性;门后两段未跑**→记「门跑过、未全过」。门「未过」后工作流仍进静默门与打包(同上轮,按口径放行)。
- **记账员复跑(03:21,只读不落报告)**:focused-tests 段原命令(报告 stage command)→ **Test Files 31 passed (31) / Tests 314 passed (314)**,exit 0;`tsc --noEmit -p frontend/config/tsconfig.json` exit 0;`eslint . --max-warnings 0` exit 0。hygiene/python-tests 段未复跑(读数取自落盘报告与施工员重跑日志)。

#### 4. 静默门、补修重打包与装机核对

- **静默门〔脚本〕**:`quiet at 02:42:11`(exit 0)。**上笔上报的脚本字面量笔误本轮未改**——记账员读本轮探针输入,进程名字面量仍是 `'/MacOS/' + '漫影工作客'`(「客」U+5BA2),「无漫影实例」半边仍空转,静默门仍只靠键鼠空闲两探成立。结论未受影响:`build-mac.sh` 链首在驾预检自报「No running MYStudio instance detected; proceeding without prekill」、装机冒烟亦「no running MYStudio instance detected」,r3 起实例前 audit 记「应用未在驾」。
- **重打包〔脚本〕**:`/usr/bin/env MANYYING_ALLOW_APP_LAUNCH=1 zsh apps/build/packaging/build-mac.sh`(02:42:11→02:46:14)→ **exitCode 0**;stdout 尾(记账员读)关键行:`Installed app.asar hash verified: c2b900f6…0dbf39`→`Desktop smoke passed: … routes=6, workflowE2E=ok, assetVoiceFlow=ok, scriptAssetGenerationVoiceFlow=ok, pluginSettings=ok, webviewStartup=skipped(no-engine env, markers=none) …`→`Installed app verified: smoke passed and app opens via Launch Services`→`[install-smoke] installed signature matches after smoke and Launch Services startup`;stderr 45 行,与上一轮成功打包(节点 `world-read#7`)逐类相同、只差 pid 与一个随机运行号(记账员对运行库两节点 stderr 归一比对)=既有非致命行。**打包时 HEAD=`8fc294d4e`**(02:23:41 提交,docs;记账员核 `git diff --stat 6844ad5a3 3412b21cf -- apps`=恰补修三笔 5 件 +243/−46,其后至 HEAD 在 apps/ 下 0 改动)。
- **装机核对〔r3 A;括号内为记账员本役只读复核〕**:
  - asar:装机与构建产物 sha256 同为 `c2b900f65ccff24f00db631fd8a49dcba43c3d660a90c262bdbf4aa53a0dbf39`,286,510,139 B,r3 另记 `cmp` 逐字节同(记账员 `shasum` 同值、同字节数;装机 asar mtime 2026-12-03 02:42:31);与 r2 装机 asar(`03792a2f…`)不同=包确实换了;版本 0.0.3;脚本装机比对 `installed=… packaged=…` exit 0(装机一致=true)。
  - 签名与证书:`codesign -dvv` Identifier=com.my.manying-studio、Authority=Apple Development: …(2S7LD6C28T)、TeamIdentifier=YP3DC9ZQ9W;`codesign --verify --deep --strict` exit 0;钥匙串 `security find-identity -v -p codesigning` → `1) 1CBD97974CA484ED534353BB1F651CFC8EC03973 "Apple Development: …(2S7LD6C28T)"`、`1 valid identities found` == `defaults … MacDevelopmentSigningCertificateSHA1` == electron-builder 日志 `identityHash`(`electron-builder-20261202184211847.log`)——**三处同值,记账员本役三处同跑**(上笔的「三项同跑」不实,已在「整改实况」§4 更正)。
  - 装机内容对 HEAD:装机 `Resources/backend/comfyui/my_nodes/web/stage-ui/` 的 `detail.js`(sha16 `6f55447c960738a2`)、`doc.js`(`449b2b7d6fa26edc`)、`detail.test.mjs`(`1b7535e6166d6f69`)、`doc.test.mjs`(`1190978224b46974`)与 `bridge_sidepanel.py`(`52db762c2ec2bb16`)、`bridge_actions.py`(`092fd76e57c94937`)均与 `git show HEAD:` 同(**记账员六件同算同值**;装机 `my_nodes/web` 非 vendor 件对仓库工作树 `diff -rq` 0 行);**引擎家在服位** `custom_nodes/my-nodes/web/stage-ui/{detail.js,doc.js}` 与装机件同(记账员同算同值)——引擎实际下发的就是补修后的 `detail.js`。
  - 构建件日志在盘:`electron-vite-build-20261202184211847.log`(2234 行;r3 核过三趟均「✓ built in」、无 error 行、与 r2 构建日志只差耗时与三个 chunk 体积;记账员只数「built in」×3、error 0 行)、`electron-builder-20261202184211847.log`(17 行;r3 全文读,identityHash 同上)。
  - 装机冒烟报告 `apps/output/automation/desktop-smoke-report.json`(1956 行;r3 按 1322 个叶值全读):generatedAt 2026-12-02T18:46:10.027Z、ok=true、debugPort 9363、foregroundViolation=false、pageErrors/consoleErrorSamples/allowedPageErrors 均 []、webviewStartup.skipped=true(占位面板);r3 如实记一项:`scriptAssetGenerationVoiceFlow.hasAutoAssignSuccess=false`(其余 true;报告总 ok 仍 true,未判)——记账员读七字段同值。
  - **r3 件「build-mac.sh exit=0 未独立看到」的记账员补注**:与上轮同——exitCode=0 与输出尾存于本轮工作流运行库(`dwf_node` id 544635,site `world-read#12`),盘上无独立日志文件;r3 件原文未改。
- **装机包含他会话在途改动(如实记,非补修所致)〔r3 A.6〕**:`build-mac.sh` 打的是工作树。r2 构建(00:32:41)到 r3 构建(02:42:31)之间,工作树里被改过且处于未提交状态的非测试应用源文件:`lib/comfyui/storyboard/storyboard-overview-sync.ts`(00:42:59)、`components/panels/studio/useProductionPlanningActions.ts`(00:47:46)、`electron/rendering/contracts/video-workflow-validators.ts`(00:47:46)、`lib/studio/script-precheck.ts`(00:47:46)、`electron/storage/studio-workflow-store-snapshot.ts`(01:30:15,新件)、`lib/studio/storyboard-table.ts`(01:55:29)、`lib/studio/chapter-generation-storyboards.ts`(02:08:34,新件),以及 `backend/video_use/*.py`、`build/timeline/*.ts`——这就是 asar 与 r2 不同的来源(F-3b 三笔只动 asar 之外的 stage-ui 与一个测试件)。可观察后果一条:画布 storyboardTable 节点载荷清单的台词列与 r2 读数不同(r2「赵四(凶横;音量不高却笃定,字字砸实):想活命?…」10s · ready;r3「赵四(凶横):手脚麻利些。…」10s · 大远景),而存盘分镜表文本未变(最新条 sha16 `a1928a8b5ce2e718`、23229 字两轮同)、引擎取数的整章镜清单台词也未变;成因未追(疑与 `storyboard-table.ts` 的在途改动有关,未核);载荷行仍无 `id` 字段(19 行、11 键),不影响 F-3b 的路径判定。**记账员复核**:按未提交件 mtime 对「r2 构建 00:32:41 < mtime ≤ r3 构建 02:42:31」筛出的非测试应用源文件与上列逐件同集;另有两点补记——(i)上列只是两包之间的**差集**,r2 构建之前工作树里已有 **28 件未提交的非测试件**(mtime 12-02 22:30:03→12-03 00:31:41,含 `apps/package.json`/`pnpm-lock.yaml` 12-03 00:07、`lib/studio/remotion/shot-plan.ts`、`remotion-shot-plan-builder.ts`、`h3-*` 四件、`video-workflow-*` 契约件等)=r2 包里同样已含,即**两轮装机包都不是任一提交的产物**;(ii)上列与 (i) 里都没有 R8 预看成片路径件(媒体桥/成片读取件)。**即:现装机包不等于任一提交,含他会话未提交代码——上报主会话**。

#### 5. 真机复验结论(以 `research/real-machine-acceptance-1203-r3.md` 为准)

- **量测对象**:补修后装机包(三笔在包,asar `c2b900f6…`);自起实例 pid 18206(仅 `--remote-debugging-port=9888`),2026-12-03 02:55:39 起、03:03:54 按 PID SIGTERM 退出(遗留子进程 0);全程键鼠空闲 15839→16207 s(用户不在机上);不代点人审;本轮无任何保存、人审、导出类操作;工作树 `git status --short` 开工/收摊 90 条逐行相同。
- **过**:
  - **① F-3b 返回钮(两跑一致才算过)——过**。量法:SIGTERM 对齐在宿主刚收完一次 `GET /comfy/engine/status` 回包之后(宿主 5 s 轮询即卸 webview,得约 5 s 窗),窗内真实鼠标连点。跑 A(T0=19:00:17.472Z)/跑 B(T0=19:01:17.432Z):点「详情」后 +96/+114 ms「详情读取中…」,`shot_table`、`shot_detail`(清单路由)均 `ERR_CONNECTION_REFUSED`;降级清单 +126/+149 ms「整章镜清单」19 行(行 `data-shot-id` 为空串),横幅同句;点首行 +316/+340(请求 `shot_detail?project=…&chapter=chapter-001` 无 shot_id=对齐兜底,CONNECTION_REFUSED);**失败面 +344/+368 ms**:标题仍「整章镜清单」、行数 0、原因「引擎不可达(未启动或网络不通)」、**返回钮 1 个**(`data-act="back-list"`、文本「◀ 返回镜清单」、rect [57,102,1806,24],命中测试过);真实点返回 **+510/+534 ms**(点击后 98–99 ms)「整章镜清单」19 行回放、正文与点行前逐字相同(`replaySameAsList=true`);**返回一步零复取**(失败面到回放之间 guest 零 `/my_daoyan` 请求;下一次请求是点第二行);回清单后再点另一行→**失败面仍带返回钮**;宿主 webviewCount 1、toast 0;窗口尽头:下一次 status 轮询→`POST /comfy/engine/start`→webview 卸载(+4997/+5013 ms);截图各四张(复验员已看过)。
  - **② 评审残留②——过(两跑一致)**:引擎在时开整章镜清单(19 行带 id,`shot_detail` 200)→杀引擎→真实点首行→**「单镜详情」失败面带返回钮**(+97/+127 ms)→真实点返回→19 行带 id 清单回放、正文与下钻前逐字相同(`replaySameAsOriginalList=true`)、零 `/my_daoyan` 请求→再点另一行仍带返回钮。r2 D.4 坐实的「单镜失败面无返回钮、清单被顶掉」在本包已不复现。
  - **③ 回归 AC13①–⑤、AC-P4①②——过**(本轮未做节点拖拽):timeOrigin 五点恒定;`graph.serialize` sha16 `c7980f3476797f1e` 窗内四点恒定(摘键后回开机值);ds 恒定;engine.log `[MY开单]` 791→791;打开零写入 13 面 0 差异(Local Storage 仅 leveldb 压缩换文件,键级宿主 31=31、guest 25=25 逐键同);AC-P4① app.log 无新增、诊断新增 14 行全读无 Studio 代理类条目;AC-P4② 宿主视图文案恒定、`[role=dialog]` 0。第四期对照读数与 r2 同(开层宿主 toast 一句+工作台内 22 行清单、guest 自绘错误条同句、拒答态导出键禁用、加载遮罩仍闪 48 ms/2 ms;工作台内那行英文说明=D-6 只记录不修)。
  - **④ R8 抽查一次(包变了)——过**:真实点「打开预看成片」(18:57:03.361Z)→+114 ms 读取中→**+5133 ms** video 出现、+5150.3 ms loadedmetadata/canplay;3840×2220、duration 210.791667 s、readyState 4、媒体 GET 两条均 206;**真实播放** currentTime 0→3.23(3.286 s)→暂停于 4.348;宿主 toast 0;零写:13 面快照 `pre-r8` 对 `post-r8` TOTAL_DIFF_ENTRIES=0;sidecar `POST /comfy/bridge/final-video` 200×1、**400×0**。
  - **附加点验(派单外)**:表格态右栏读取失败说人话(评审意见③的真机对照)——过(只跑一跑);机器例照跑(退出实例后,对工作树,所测文件干净):stage-ui **100/100**;`build-scripts.test.ts` **97/97**(只跑这一件,非 vitest 全量相关集)。
  - **⑤ 收摊**:退出后遗留子进程 0;端口 0 listener;无写锁残留;audit 5 次全一致 12404/12404;写前/写后快照落外接盘(「只留一份」,现仅 `20261203-030413-p3-1203-r3-post`);成片件本轮只读未改(mtime 仍 12-02 19:43:36);调试键置后已摘;未删任何文件。
- **未量/未做(r3 J)**:`build-mac.sh` exit=0 未独立看到(记账员补注见 §4);vitest 全量相关集、F-10 收官门整条未跑(派单未列;只单跑了 `build-scripts.test.ts` 作旁证);AC-R8-2 两版切换、R8 再开旧 URL 失效、R8 失败态未量(派单只要求 R8 抽查一次);F-2 真机连审两镜未量(人审禁代点、本章 19/19 已审);F-6 改一字保存→复原/受理文本读回未量(r2 E.3 码证未变);复审所记「对齐兜底 alignIndex 恒 0」「行数不符回放到旧清单」两处边界未量(前提是浮层开着时引擎恢复——本机 webview 在引擎死后 ≤5 s 即卸载,真机不可达);节点拖拽未做;webview 重挂后序列化 sha 互异的字段未量;载荷清单台词列与 r2 不同的成因未核。施工员留给真机的点验④「引擎在时的『清单→单镜→返回』改回放(返回那一下不应出现不带 shot_id 的 shot_detail 请求;清单行数不变)」——r3 件无此项读数=**未量**(只有复审探针「修前复取 1 次、修后 0 次」与机器例)。
- **对 r2 读数的更正(r3 K)**:r2 A.3「钥匙串该身份 SHA1」当时用的子命令 `security find-codesigning` 并不存在(stderr 被吞),那一行实际只来自 `defaults read`——r2 的钥匙串项没有真正读到钥匙串;本轮用 `security find-identity -v -p codesigning` 实测同值,**r2 结论不变、证据表述以 r3 为准**。r2 件原文未改,此处照录;记账员上笔同病的「三项同跑」已在「整改实况」§4 自纠。
- **顺带发现(r3 H,不判)**:①停引擎测试法的真实窗口——宿主在引擎死后第一次 status 轮询即卸 webview(五次读数:轮询 +4954~+4995 ms,卸载紧随其后),r2 记的「0.95–4.9 s 即卸」是没对齐轮询时的随机相位,对齐后窗≈5 s;②sidecar 崩溃守卫被连杀触发过一次(第四次杀后「comfy-engine: 崩溃守卫熔断(15 分钟内已拉起 3 次),停止自动重启」,`engine_manager.py:3107-3136`;宿主 `ensureServiceRunning` 显式 `POST /comfy/engine/start` 照样拉起,`restart()` 会清 `_restart_times`,`:3100`)——守卫态只住 sidecar 进程内存,sidecar 已 code=0 退出,无残留,真实用户不会 3 秒内连杀引擎;③媒体读句柄:本轮 R8 只开一次,退出前 3 个、退出后 0,与 r2「每中止一次续传多留一个读句柄」(`media-bridge-server.ts:218/:228`)的观察相符;④R8 会话口 54733 关层后仍听到退出为止(同 r2);⑤`POST /comfy/bridge/reference` 400×66 全在引擎启动窗(已归档「引擎不在 400 无退避」);⑥webview 每次重挂都让引擎重开一次工作流(`[MY开单]` +17 行),序列化 sha 每次重挂都变(字段未比对);⑦**证据令牌**:r3 自身 3 个读数件曾含媒体桥能力令牌全文,已就地打码为前 8 位;**上一轮 `evidence-r2-1203/` 里仍有 13 个件含 r2 媒体桥令牌全文**(`r8-url-old.txt`、`r8-url-new.txt`、`r8-newsrc.json`、`r8-old-src-open1..5.json`、`r8-open1-log.json`、`r8-open4-log.json`、`r8-open5-log.json`、`r8-open4.stdout`、`r8-open5.stdout`;会话早已失效),未入 git,入库前须打码——**记账员扫描同数(13 件,令牌长 64 位十六进制;`evidence-r3-1203/` 0 件;两份已入库 r-md 0 处)**;⑧A.6 装机含他会话在途改动。
- **证据夹路径(两夹均未入 git,在 `.gitignore:135` 的 `.trellis` 忽略范围内)**:`research/evidence-r2-1203/`(r2 证据;154 件 78,198,252 B;≥1MB 21 件、<1MB 133 件;**含 13 件未打码令牌,入库前须打码**)、`research/evidence-r3-1203/`(r3 证据;记账员实数 142 件 53,090,071 B;≥1MB 14 件、<1MB 128 件;令牌已打码)。入库与否与粒度候主会话/用户定(比照 `36713b127` 先例「<1MB 入档、≥1MB 不入源码仓」);r2 件正文写的 `/tmp/p6-r16/` 读作 `evidence-r2-1203/`。

#### 6. 顺手落账核对(六项上笔已落档,本笔只核不重复)

| 项 | 上笔落点(已入库 `6844ad5a3`) | 本笔处置 |
|---|---|---|
| 白名单记录缺口:三件测试件(`test_bridge_sidepanel.py`/`main-workbench-chapter-contract.test.ts`/`canvas-stage-hooks.test.ts`)与 D-7 真实 hunk(`ComfyCanvasStudio.tsx:283-297` +6 行)的带标注补正 | 「整改实况」§7 首条 | 已在;补修轮新增白名单外一件 `build-scripts.test.ts`(D-10)→代裁表已补 D-10 行 |
| F-6 行与 D-8 口径对齐 | 「整改清单」表下补注+「整改实况」§6 第 5 条(F-6 行字面「按序列化后文本比对」未按字面落,实落=D-8 备选 α) | 已在 |
| F-7 提交 `324485571` 说明「da10」应为 `8a8220793`(禁 amend,只更正引用) | 「整改实况」§1 F-7「提交说明笔误」 | 已在;提交说明原文未改 |
| `BridgeLastAction` 类型尚无 note 字段(交叉类型补,留待择机) | 「整改实况」§7 首条末(`comfy-sidecar-bridge.ts:632`) | 已在;补修三笔未动该件 |
| D-8 附候裁(App 无可见 JSON 编辑入口,文案未指路) | 「整改实况」§6 第 5 条、§7 遗留第 6 条 | 已在;仍候用户 |
| F-6「改一字保存→复原」真机未量的原因(受理保存会把本章 19 镜已审态打成 stale/pending 且不可逆,须一次性测试章或用户同意重审) | 「整改实况」§1 F-6、§5「未做」、§7 遗留第 8(c) | 已在;r3 未碰(码证未变) |

#### 7. 上笔遗留 12 条的现态(映射,不重写原文)

1 F-3 真机未过→**已处置**(`fa1515f71`,r3 两跑过);2 复审非拦门意见未处置(F-2 注释陈旧/F-3 残留①)→**已处置**(`7af4bcc1f`),残留②→**已处置**(并入 F-3b);3 收官门既有红 `build-scripts.test.ts:1013`→**已处置**(D-10 `3412b21cf`,门首段转绿),hygiene 两子件(file-size HARD `ComfyCanvasStudio.tsx` 851 行、`mistake_notebook_consolidate_1126.py` MMDD)→**仍在**(既有红未修,白名单外),门后段未跑→本轮跑到 hygiene 段止,其后两段仍未跑;4 GitNexus 六笔 PARTIAL→仍在(补修三笔:F-3b 干净,另两笔 PARTIAL=测试件 unmapped;索引未刷新、behind 22 commits);5 静默门字面量笔误→**仍在**(本轮脚本未改,见 §4);6 D-1…D-9 追认→仍候(现并 D-10);7 AC-T2-4「零改动」偏差是否豁免→未裁;8 真机未量项制约→未变(r3 亦未碰);9 Mac→Win 推送是否覆盖 r1 存盘改动→未核;10 r2 顺带发现五条→未立案(r3 又添数条,见 §5);11 `evidence-r2-1203/` 未入 git→仍未入(新增 `evidence-r3-1203/`;r2 夹 13 件含令牌全文,入库前须打码);12 status 仍 `in_progress`→收官/归档候用户裁。

#### 8. 勾选态(r3 后;依据=三轮真机读数,逐条尾注见上方 Acceptance Criteria)

- **维持勾 8 / 留空 10,无条目翻转**。勾:AC-T1-1(r1;r3 旁证)、AC-T1-3(机器例+r2 补证;**r3 F-3b 后点行有返回钮、返回回放零复取=在役缺陷销**)、AC-T2-2(r1)、AC-T3-1(r1)、AC-R8-1(r2;**r3 补修包抽查过**)、AC-R8-3(r2;**r3 再证**)、AC-R8-4(r2;r3 未复量)、AC-R8-5(r2;r3 抽查窗 toast 0、外部播放器未再量)。留空:AC-T1-2、T2-1、T2-3、T2-4、T2-5、T2-6、T2-7、T3-2、T3-3、R8-2——r3 派单未列,状态同上笔(R8-2 在 r3 抽查里再见「仅一版」)。
- 留空 10 条的未量原因未变(人审须用户本人点击且本章 19/19 已审;本机无配对数据/第二版成片/竖幅与无图磁贴/60 字×40 镜样本;F-6 受理保存不可逆),另施工员的「引擎在时『清单→单镜→返回』改回放」真机点验④ r3 未量。

#### 9. 账面(本笔)与记账员核对

- 账面:prd 本节(§1–§9);代裁表补 D-10 行;AC 7 条(T1-1/T1-3/R8-1…R8-5)总表与子项追加 r3 注;Goal 注、AC 节头注、T4 AC 头注、Verification 表(真机行追加、「1203 补修轮读数」新行)、勾选态小结与真机待验收清单指向行、整改清单补注各追加 r3 态;「整改实况」§4 加钥匙串更正、§7/§8 加现态指向。**既有正文只追加、不改写**。task.json:notes 追加,status 仍 `in_progress`。research:入库 `real-machine-acceptance-1203-r3.md`(只读核对未改一字;150 行 34,891 B,sha256 前 16 位 `6474c617a66c88ef`);两证据夹不入库(路径记在 §5)。
- 记账员本役实跑(只读;此外一律未跑):三笔提交说明全文读(`git show --stat`);三笔为 HEAD 祖先、`git diff --shortstat 6844ad5a3 3412b21cf -- apps`=5 件 +243/−46;在盘日志 15 件(`fix2-*`、`commit-*`、`gate2-*`)先 `wc -l` 再抽汇总行,数字与提交说明同数;`gate3-hygiene.log` 908 行(读法见 §3);收官门落盘报告与 `python-tests-report.json` 读;三处红 git 自核(命中件入库提交/规则提交/豁免表三时点 0 命中/`git log -S` 空;四件三时点行数同值、三件 status M;arch 两新件 `??`、基线无;`git log 500c94d01..3412b21cf -- <五件>`=0);focused-tests 段原命令/tsc/eslint 复跑;装机 asar `shasum`/`codesign --verify`/`security find-identity -v -p codesigning`/`defaults read`/builder 日志 identityHash/装机六件与引擎家两件 sha16 对 `git show HEAD:`;r3 件 150 行全文读、承重行号对源码抽核(`detail.js:73/:388/:462/:1086/:1094-1096/:1118/:1131-1133/:1139-1146/:1169/:1217/:1237/:1259/:1281-1288/:1289-1302`、`doc.js:37/:332/:336`、`doc.test.mjs:30-31/:185`、`detail.test.mjs:375/:377/:385/:1481/:1540/:1584/:1621`、`build-scripts.test.ts:1013-1015`、`smoke-focus.mjs:5/:36`、`file_size_gate.py:54-58`)——全部对得上;两证据夹令牌扫描(只报件数、令牌长度与前 8 位);未提交件 mtime 对两个构建时点的分层复核(§4 A.6 段)。
- 未做/未跑(如实):收官门 hygiene/python-tests 段未复跑(读数取自落盘报告与施工员重跑日志);`test`/`smoke:aitoearn-upgrade` 两段谁都没跑;真机零;r3 件与两证据夹未改(含 r2 夹 13 件未打码令牌——不属本役件,未动);`/tmp/p3-bookkeep-1203/fix2/` 为记账员自用草稿,不入库。
- **门禁读数(记账员本役)**:`python3 .trellis/scripts/task.py validate .trellis/tasks/12-01-stage-canvas-phase3-migration` → 「✓ All validations passed」exit 0(改前改后各一跑;prd.md 超 32,768 B 的 injection 截断告警=既有,本笔落笔前 203,293 B);GitNexus `gitnexus_freshness_check.py --strict` exit=1(索引建立后有 43 件变过:改 34/删 0/新增 9——含补修三笔所触的 stage-ui 四件与他会话在途件;文档提交不起刷新,未刷新索引);`detect_changes --scope staged`(MCP)=changed_files=3 changed_count=0 affected_count=0 risk_level=low,无 partial/truncated/unmapped(干净;三件皆 `.trellis` 文档)。预提交钩子读数见提交说明。
