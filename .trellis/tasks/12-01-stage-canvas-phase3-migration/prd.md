# 第三期:分镜表/分镜图片与人审/全文编辑迁入 ComfyUI 画布(详设评审稿候裁)

> **承接任务**:`archive/2026-11/11-28-stage-canvas-assets-branch-ui`(已归档,2026-11-28)。本任务只做它的**第三期(R5 分镜表 / R6 分镜图片与人审 / R7 全文与编辑迁入画布)**。全部用户原话、裁定记录(C6/C7/C11 等)、方向段都在归档档,本档**不重抄**,只写本任务的边界、现状证据与施工面。第四期在役任务档=`.trellis/tasks/11-29-shotcraft-workbench-comfyui-merge`(他会话在途,本档不改它)。

## 背景(一句话)

第一期与第二期已完成并双机装机(AC0–AC12、AC16–AC18 共 16/16);**第三期(分镜表/分镜图片/全文编辑迁入画布,含人审迁入)未开工**。本档=1201 勘察(勘察员三件 R5/R6/R7,承重行号经起草会话逐点复核)+ 详设评审稿(方向段 §8.4/§8.5/§8.6 展开到施工级),**候用户裁点 U-P1–U-P9 与 C6 过审,未裁不开工**。〔评修〕1201 详设评审 8 条 issues 已修订落实,实质改动处标〔评修〕;新增候裁点 U-P9(Python 测试落点与域门),其余按评审改法直改,不自定案。〔1203 上午现态:第三期已施工并按建议收尾一轮——九笔落库、三组评审终态均通过、装机包 `11ac2d20`;「未开工」为 1201 起草时原文,保留不改;见文末「1203 上午·按建议收尾」〕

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

**全部 AC(下方 Acceptance Criteria,共 18 条:T1 3+T2 7+T3 3+R8 5;R8 五条为 1202 并入后增补)通过。**〔1202 施工实况:T1–T4 代码全部入库,机器门全绿;**装机版真机验收未做**——18 条里只有 AC-T1-3(其量法=机器例)勾,其余 17 条真机项未量、留空不虚勾,见文末「1202 施工实况与待验收」〕〔1203 更新:两轮装机版真机读数出数后(r1=1202 晚 `7267be46` 包,r2=1203 凌晨整改后 `03792a2f` 包)改写勾选态——**勾 8**(AC-T1-1/T1-3/T2-2/T3-1/R8-1/R8-3/R8-4/R8-5)、**留空 10**(量法含未量项,各条尾注分列已过部分与未量原因);**Goal 未全达**:留空 10 条多为本机无样本/人审须用户本人点击所限,另 F-3 降级清单点行无返回钮真机未过(在役缺陷,见「整改实况」);逐条见文末「整改实况·勾选态(1203)」〕〔1203 r3 更新:F-3b 补修(`fa1515f71`)后 r3 真机复验=F-3「有返回钮」与评审残留②两跑一致过、AC13①–⑤/AC-P4①② 与 R8 抽查无回归;**勾选态维持勾 8/留空 10**(无条目翻转;AC-T1-3 的在役缺陷注记销账),逐条见文末「1203 凌晨补修」〕〔1203 上午 r4:卫生/画布收尾/预看成片九笔落库(`3f0f604ff^..b4817ecf4`),三组评审终态均 approved、必改 0;收官门 exit=1 与全量测试 6 例红逐件落他会话在途件;装机 asar `11ac2d2011131113`;**r4 真机只核到装机、界面项全未量(用户回机)——勾选态维持勾 8/留空 10,零翻转**;逐条见文末「1203 上午·按建议收尾」〕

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

## Acceptance Criteria(勾选态=**1203 按三轮装机版真机读数改写**;量法在下方 T1/T2/T3/T4 各阶段「AC 量法定死」。1202 施工只做了机器门与本机合成页浏览器自检;其后三轮真机出数——**r1**=1202 晚验收 `research/real-machine-acceptance-1202.md`(装机 `7267be46` 包),**r2**=1203 凌晨整改后复验 `research/real-machine-acceptance-1202-r2.md`(装机 `03792a2f` 包),**r3**=1203 凌晨 F-3b 补修后复验 `research/real-machine-acceptance-1203-r3.md`(装机 `c2b900f6` 包;派单只含 F-3b/残留②/回归/R8 抽查)。改写口径:**真机量过且过的才勾;量法含未量项的一律留空,尾注分列已过部分与未量原因**;机器例/合成页读数只作尾注依据,不单独构成勾选(AC-T1-3 除外——其量法本就定义为机器例)。「〔1202:…〕」为 1202 收官记账原文,保留)〔1203 上午 r4:装机 `11ac2d20` 包复验 `research/real-machine-acceptance-1203-r4.md`——用户回机、实例从未启动,界面项零读数,**18 条勾选态零翻转**;AC-T3-2 的一次性测试章量法亦未量(`research/clone-chapter-ac-t3-2-1203.md`)〕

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
- [ ] **AC-T3-2 编辑保存与读回校验**(R7)——按 T3 量法。〔1202:机器例过——保存管线抽函数+预填原文解析单源 20/20、scriptPlan 审计拒绝原样回显且改动位保留、storyboardTable 校验不过禁存、合成页暂存→动作(note=saveId)→回执→读回一致;真机未量(保存后 ≤10s 保鲜回注一致、真存盘落库)〕〔**1203 两轮真机:多项过/部分过、三项未量——留空**。r1(`7267be46` 包)过=①script:末尾加一换行→真实点保存(12:10:04.906Z)→派发 12:10:05.777Z→存盘新条 work-1796213405779-0ppyp6(5338 字,sha16 70babfc122fc6102==文本域)→状态「已保存,节点已回注一致」、节点 docText===T0+\n;退格复原→再保存→新条 work-1796213435777-gfl14t(5337 字,sha16 cbfe76b7d3fe428e==测前最新条字节同)→节点 docText===T0(**回注精确时延因脚本谓词写错未捕获,只证 15×1s 窗内到位**=「≤10s」字面未量到);②scriptPlan:全文替换为 32 字非规划文本→保存→状态「保存被拒:导演规划结构不合格:缺少完整 <scriptPlan>… 包裹;正文过短 32/1000;中文有效字数过少 26/450;缺少固定二级标题…」,存盘零写(directorPlan 条数 5 不变);带脏 ✕→画布内确认条「有未保存的修改。」(宿主 dialog 0)→放弃→关层;③三型编辑器预填均=载荷 docText=App 存盘最新原文(script 5337 字/scriptPlan 8444 字/storyboardTable 23229 字),标签「预填=App 存盘原文」,未改前保存钮禁用;storyboardTable 输入一字→dirty→退格→复原/保存复禁用→✕ 直接关。r2(整改包,F-6/D-8)过=④画布粘 188 字探针 JSON→真实点「保存」→+9134 ms 状态翻 error 色「保存被拒:画布文本域只接受分镜表文本…不接受 JSON(Remotion 分镜源数据)…」,宿主 toast 0,草稿保留;零写对拍(audit 一致、storyboardTable 条目 4→4、scriptDraft 10→10、chapter-001 的 29 个分片 sha 逐件同、13 面 0 差异、桥收件箱 0 文件)。**未量**=scriptPlan 通过样本保存落库(不覆盖用户真实规划)、storyboardTable 校验不过禁存(r1 未尝试无效保存)、≤10s 保鲜回注的精确时延、**整改包上受理文本保存后的读回状态**(r2 停手未做:受理的文本保存会 `replaceStoryboardsForEpisode` 整批重落,`mergeStoryboardReplacement` 对源指纹变了且该镜有产出的镜一律 markStale+人审态翻回 pending——chapter-001 的 19 镜均有图,改一字即由 approved 打成 stale/pending,改回也回不来,而人审只能用户本人点;见「整改实况」F-6)〕〔1203 上午:一次性测试章量法(`research/clone-chapter-ac-t3-2-1203.md`)**未量**——前置「用户仍离开机器」不满足(12:20–12:32 共 48 次键鼠空闲采样 0.031–9.110 s,从未到 120 s),未起实例、未建克隆、零写入;留空〕〔1203 下午:一次性测试章量法**第二次尝试仍未量**(`research/clone-chapter-ac-t3-2-1203.md`「第二次尝试」一节)——步骤 0 四项全过、步骤 1 留克隆冒烟 EXIT=0,但发车前最后一探键鼠空闲 0.25 s=用户已回机(探针没做成闸,量法员自记偏差),步骤 2–4 一步没走;冒烟会话未碰任何保存路径,对 AC-T3-2 零证据力;克隆已删、Mac 存盘零写入(真存盘指纹三次全同、audit 三次一致);重派前须先裁「克隆的引擎从哪来」(克隆 comfy 家无引擎源码与 venv,指回真引擎家与「写只许发生在克隆内」冲突);现有留空项本轮无任何新证据,留空〕
- [ ] **AC-T3-3 零旁路与零持久化**(R7)——按 T3 量法。〔1202:机器例过(草稿只住内存、零 localStorage/sessionStorage/IndexedDB 契约断言;桥暂存件取件即吊销;App 的 saveWorkflowNodeEdit 改调同管线,特征例重构前后同绿);**真机未量**(App 面编辑浮层回归,提交自记待验收员)〕〔**1203 两轮真机:零写/零持久化面过、App 面回归未量——留空**。r1(`7267be46` 包)过=暂存链 `POST /comfy/bridge/stage/doc` 200×3+`GET …?saveId=` 200×3,宿主消费后吊销(bridge-inbox 现存 0 文件,仅余 `stage/`、`stage/stage-doc-save/` 两个空目录);存盘只经宿主既有三型保存管线写 IP/MA(2 条 scriptDraft 追加),无 App 之外写入;Session Storage/remotion 两面/引擎六面零差异,webview localStorage 键级无新增(25→24 仅验收员置入的调试键移除),IndexedDB 仅 leveldb 簿记。r2(整改包)过=F-6 试存前后 13 面 0 差异、收件箱空。**未量**=「App 面编辑浮层行为零变化(App 侧回归)」——r1 未开 App 侧编辑器,r2 亦未量;且评审一轮查出 T3 抽管线时把 App 面「非文档型节点」提示由 toast.info 升成 toast.error(R-C 被破),F-7(`324485571`)已修回、机器例过,**真机未见**(施工员留给真机的点验项⑥,r2 件无读数)〕
- [x] **AC-R8-1 真成片可播**(R8,1202 并入)——按 T4 量法。〔1202:机器例+合成页过(跨源原生 `<video>` readyState 4、媒体桩 Range 206);装机版未量〕〔**1203 r1 真机(`7267be46` 包)未过**——成片清单推送 HTTP 400(F-1 根因=宿主 mtime 浮点被 sidecar 整数校验拒);**r2 真机(整改包 `03792a2f`,`da5d5dcdf` 后)过→勾**:真实点 remotionProduction 节点 `button[data-kind="open-final-video"]`(16:47:45.475Z)→+116 ms「正在读取本章成片清单…」→+1123.6 ms video 出现、+1140.7 ms loadedmetadata、+1140.8 ms canplay;层 `my-stage-final-video`「预看成片 · chapter-001」面板 [24,24,1872,1002];video 3840×2220、duration 210.791667 s、readyState 4、networkState 1、paused、autoplay false、controls true、preload=metadata、error null;版本条「当前版 道劫EP01-断剑为谁而鸣-4K.mp4 · 2026-12-02 19:43 · 750.2 MB」;媒体 GET 两条均 206(Content-Range `bytes 0-786663294/786663295`、`bytes 12582912-786663294/786663295`,Accept-Ranges bytes;其后 `net::ERR_ABORTED`=播放器缓冲够后自取消续传);**真实点原生播放钮→currentTime 0→3.049(采样 3.3 s,截图时 ct 4.083 仍在播),再点暂停于 ct 4.173**;宿主 toast 0;sidecar `POST /comfy/bridge/final-video` 200×6、**400×0**。打开耗时(清单 F-5 要求的真机读数):首开 1.14 s,再开 #2–#5=6.12/5.12/5.12/5.11 s(成因见「整改实况」F-5)〕〔**1203 r3(补修包 `c2b900f6`,包已换)抽查过,维持勾**:真实点「打开预看成片」(18:57:03.361Z)→+114 ms 读取中→+5133 ms video 出现、+5150.3 ms loadedmetadata/canplay(等宿主 5 s tick,与 r2 再开同量级);3840×2220、duration 210.791667 s、readyState 4、媒体 GET 两条均 206;真实点播放钮→currentTime 0→3.23(3.286 s)→暂停于 4.348;宿主 toast 0;sidecar `POST /comfy/bridge/final-video` 200×1、**400×0**〕〔**1203 下午 r5 补验(装机 `11ac2d20` 包;D-14 两笔修后)过,维持勾**:真实点「打开预看成片」7 次——首开 ×3(open1/4/6)点击→canplay 1136.4/1131.6/1136.4 ms,关掉再开 ×4(open2/3/5/7)1112.4/1109.5/1111.2/1110.0 ms(**上条所记再开 5.11–6.12 s 已销**;F-5 要求的打开耗时读数据此更新:派发在点击后 0.13–0.58 s 即到,canplay 约 1.1 s 的下限由画布侧每秒一次的有界取件重试定);video 3840×2220、duration 210.791667 s、readyState 4、paused、autoplay false、controls、error null;open1/3/5/6 四次真实点原生播放钮→currentTime 0→约 3.22(采样 13 行/3.1 秒)→真实点暂停于 4.17–4.20;7 次真实点 ✕ 层即拆;宿主 toast 0;sidecar `POST /comfy/bridge/final-video` 200×7、**400×0**(`GET` 404×7=每开落地前那一拍、200×7)。**读句柄(媒体桥响应流改 `stream.pipeline` 后的首次真机读数)**:未播放就关的 3 次全程 0——中止的续传不再各留一个句柄(r2 所记 9→13 的累积已销);播放过的 4 次开前 0、播放中 1、关层后 +2.5 秒仍 1,归零落在关层后 +8.1…+12.2 秒(open5/6)、+12.6…+37.3 秒(open3)、+2.8…+32.2 秒(open1);每次开前均 0、退出后 0,不累积〕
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
- 〔1203 瘦身搬家·新增行〕**T1「施工实况」原文整行见** `research/process-1202-construction.md` 块 A1(过程记录)。结论指针:T1 施工提交 `7b426defc`(1202 11:49,7 件);白名单实落与闭合清单一致(测试落点=engines 域,U-P9②)。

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
- 〔1203 瘦身搬家·新增行〕**T2「施工实况」原文整行见** `research/process-1202-construction.md` 块 A2(过程记录)。结论指针:T2 施工提交 `620e16c5e`(1202 13:30,17 件)+补笔 `288b82b84`(13:33,`image_gen/server.py` 审核暂存路由,hunk 级分离单独入库)。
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
  - [ ] **AC-T3-2** 三型各一例:script 保存后 saveAgentWorkData("scriptDraft") 落盘与浮层文本一致;scriptPlan 审计不过的文本被拒且回显审计错误(构造不通过样本,机器例)、通过样本保存成功且 saveScriptPlan 落库;storyboardTable 校验不过禁存(机器例);保存后≤10s 节点正文与 App 存盘内容字符串一致(保鲜回注)。——〔1202:机器例+合成页过;真机落库与 ≤10s 保鲜回注未量,留空〕〔1203:r1 script 落盘一致/scriptPlan 拒绝回显过、r2 画布 JSON 拒绝零写过;scriptPlan 通过样本落库、storyboardTable 校验不过禁存、≤10s 精确时延、整改包上受理文本保存后的读回状态未量,留空〕〔1203 上午:一次性测试章量法未量(用户回机),留空;见 research/clone-chapter-ac-t3-2-1203.md〕〔1203 下午:第二次尝试仍未量(冒烟跑完后用户回机,步骤 2–4 未走),留空〕
  - [ ] **AC-T3-3** 画布保存链零 App 之外写入(桥暂存件为唯一中间面,宿主消费后吊销);localStorage/sessionStorage/IndexedDB 零新增写(契约断言);App 面编辑浮层行为零变化(App 侧回归)。——〔1202:机器例过;真机 App 面回归未量,留空〕〔1203:r1/r2 暂存链吊销与零新增写真机过;App 面编辑浮层回归仍未量(评审查出 T3 曾把 App 面 info 升 error,F-7 已修、真机未见),留空〕
- 〔1203 瘦身搬家·新增行〕**T3「施工实况」原文整行见** `research/process-1202-construction.md` 块 A3(过程记录)。结论指针:T3 施工提交 `8a8220793`(1202 14:22,16 件);白名单与闭合清单一致,另有带标注补充=**U-P8 补充裁定**(主会话 1202 施工时当场裁:预填保真=从载荷带原文;`StageNodePayload` 新增 `docText?:string`)。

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
- 〔1203 瘦身搬家·新增行〕**T4「施工实况」原文整行见** `research/process-1202-construction.md` 块 A4(过程记录)。结论指针:T4 施工提交 `dfb248178`(1202 17:01);该包 1202 19:36 装机(asar sha256 前 16 位 7267be467230668b,装机冒烟过);原文所记「重要改动闸待独立评审」其后=评审两轮已做(末轮 approved、必改 0),「装机版 R8 五项未量」其后读数见上方 AC-R8-1…5 尾注。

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
| 〔1203 瘦身搬家·新增行〕过程记录指针 | 〔1202 终门读数〕/〔1203 整改轮读数〕/〔1203 补修轮读数〕三行已整行分搬:`research/process-1202-construction.md`(块 A5)、`research/process-1202-evening.md`(块 B1)、`research/process-1203-am.md`(块 C1) | 收官门 `test:all --skip-release` 终态:整改轮 exit=1(首段唯一红=既有红)、补修轮 exit=1(hygiene 段红=两处既有+他会话在途件,逐件定性无一由本任务十二笔引入);读数原文见上列三件 |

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

〔1203 瘦身搬家·新增行〕**过程记录见** `research/process-1202-construction.md` 块 A6——原「## 1202 施工实况与待验收(收官记账 1202 晚…)」整节(时间序与提交/勾选态小结(18 条)/施工偏差与需裁点/GitNexus/真机待验收清单/账面(本笔))已整节原文搬至该件。结论指针:四阶段提交=T1 `7b426defc`、T2 `620e16c5e`+补笔 `288b82b84`(同一回退单元,见代裁表 D-4)、T3 `8a8220793`、T4 `dfb248178`;装机 1202 19:36(dfb248178 包,asar sha256 前 16 位 7267be467230668b);施工偏差里唯一需用户裁定项 U-P10 已由代裁表 D-1 承接;真机待验收清单八条其后态=r1/r2/r3 三轮真机承接(逐条见 AC 尾注与「整改实况」§7/§8、「1203 凌晨补修」§7/§8);勾选态以上方 Acceptance Criteria 为准(该节「勾 1/留空 17」是 1202 晚整改前的旧快照)。

## 1202 晚·真机读数、评审一轮未过与整改清单(主会话补记)

〔1203 瘦身搬家·新增行〕**过程记录见** `research/process-1202-evening.md` 块 B2——原「### 真机读数(装机版 dfb248178 / asar 7267be467230668b)」小节(r1 读数摘要)已整节原文搬至该件;r1 验收员原文全文=`research/real-machine-acceptance-1202.md`;AC 逐条判定以上方 Acceptance Criteria 尾注为准。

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
| D-12〔1203 上午·按建议收尾〕 | **D-8 附候裁落定=方案②「只改文案、不指路」**:画布来源 storyboardTable JSON 保存被拒文案的末句由「分镜 JSON 不在画布改」改为「分镜 JSON（Remotion 分镜源数据）目前没有直接编辑的入口」(如实陈述、不暗示去别处改、不补 App 入口);前两句与「请粘贴分镜表文本保存；」保留,控制流零变化(仍抛 Error、零写)。落笔=`0ff4e6a5c` | 施工员核 App 仍无可见 JSON 编辑入口(`openNodeJson("storyboardTable")` 无 UI 调用点),指路须先补入口=超出本轮;评审 approved、必改 0;读数见 `research/closeout-1203-am.md` §2 |
| D-13〔1203 上午·按建议收尾〕 | **hygiene 既有红两件分头处置**:①scripts-hygiene 既有红(`mistake_notebook_consolidate_1126.py` 文件名带日期 MMDD)走**豁免登记**(不改名、不搬),落笔=`6e4bce061`;②file-size HARD 超线件 `ComfyCanvasStudio.tsx`(851 行>硬线 800)**就地拆分**——桥动作消费组两处辅助纯搬进同目录新模块 `comfy-canvas-bridge-actions.ts`(850→795 行,零行为变化),落笔=`e638aba04`。同组另两笔(vite `test.exclude` 排除打包产物测试副本 `3f0f604ff`、D-10 少的一枚钉 `0bdbc1cd6`)属仓库卫生/补钉,不涉代裁,读数同见 closeout | 两件此前记「白名单外、既有红未修」;用户 1203 令「按照你的建议去做完」;两组评审均 approved、必改 0;逐项读数见 `research/closeout-1203-am.md` §1、§2 |
| D-14〔1203 上午·按建议收尾〕 | **r2 顺带发现的两条立案并修**:①预看成片「再开耗时」——根因=画布桥动作消费挂在 `ComfyCanvasStudio` 5 秒 tick 末腿(点击入队后 0–5s 才派发),改=动作消费拆出、另起 500ms 快轮询(在途锁不叠加、不排 Promise;5 秒 tick 与保鲜腿不动),落笔=`1bf807e4f`;②「读句柄累积」——根因=媒体桥 `fs.createReadStream(...).pipe(res)` 在客户端中途断开时留半途读流、fd 不关,改=两条响应流走 `stream.pipeline`,落笔=`b4817ecf4`。**两条真机读数均未量**(r4 用户回机),凭据=机器例(85/85、19/19 连跑稳定)与复审独立探针 | 勘察→修补一轮→评审**不通过(必改 2)**→二轮→复审 approved、必改 0;非拦门意见(付费动作防连点窗口由 ≤5s 缩到 ≤0.5s、`MediaBridgeServer.close()` 等 keep-alive 超时等)未处置;读数见 `research/closeout-1203-am.md` §3。**〔1203 下午 r5 真机补验:两条均量到、过〕**装机 `11ac2d20` 包(两笔均在包内)——①再开 ×4「点击→可播」1109.5–1112.4 ms、首开 ×3 1131.6–1136.4 ms(修前再开 5.1–6.1 s);当日 11 条派发点击后 133–582 ms、钉在 500 ms 栅格同一相位,不在 5 秒栅格上;现「点击→可播」约 1.1 s 的下限由画布侧每秒一次的有界取件重试定;②读句柄:被中止的续传不再各留一个句柄,不累积;播放过的那 1 个关层后数秒至数十秒才归零(释放机制未定谳);读数见 closeout §12。**〔1203 傍晚:Windows 端已部署到 `9a2d096eb`**——=GitHub main(19:13 推送后两侧同一提交);首轮 `deploy-dual.sh --skip-mac --skip-push` **exit=1**(Windows 到 github.com 的 TLS 握手失败致 `git pull` 没拉动,降级 scp 差集 213 件超上限 200,在 B1 `die`,没构建没装机),修复员以 git bundle 把 Windows 仓快进到 `9a2d096eb` 后重跑 Windows 段 rc=0(修复员自报),装机 asar sha256 前 16 位 `651626281fa866a3`(286,652,386 B,19:52:50,与构建产物同),修复后核验 ok=true;本行两笔改动的包内标记(500 毫秒快轮询 `startSidebarActionPolling(…, 500)`、媒体桥两条响应流走 `node_stream.pipeline`)核验员在新包内均命中——两笔早在 10:40 那轮 `df3eba053` 包里就在,这次带上去的是今日其余已提交改动(含 `cac66780e`);记账员 20:38–20:39 只读复核 Windows HEAD 与装机 asar 哈希同值;读数见 closeout §13.2〕 |

〔1203 上午注:D-7…D-11 随用户 1203 令「按照你的建议去做完」**视为追认,仍可否决**;D-12…D-14=同一令下按主会话建议做成的项(可否决);D-1…D-6 的追认态令中未提,本笔不代判,仍候(见文末「1203 上午·按建议收尾」)〕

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

〔1203 瘦身搬家·新增行〕**过程记录见** `research/process-1202-evening.md` 块 B3——本节 §1 九笔提交与逐项态(F-1…F-9)、§2 GitNexus(F-11)、§3 收官门(F-10)、§4 静默门/重打包与装机核对、§5 真机复验结论(r2)、§6 复审(第二轮=末轮)结论与必改项处置 已整节原文搬至该件;本节原位只留 §7、§8。结论指针:整改九笔=`500c94d01..cf824532a`(17 件、+1464/−166);复审末轮 approved、必改 0;r2 真机=F-3「有返回钮」未过(根因=生产载荷行不带 id 走对齐兜底),其补修与 r3 复验见下方「1203 凌晨补修」。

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
- 〔1203 上午现态:12 条再映射——第 3 条 hygiene 既有红两件已处置(scripts-hygiene 豁免登记 `6e4bce061` 转绿、file-size 超线件拆分 `e638aba04`;现 HARD 3 件与 arch-layer 新增 3 件均他会话在途件);第 5 条静默门字面量**仍空转**(本轮脚本实例名「漫影工作宧」≠「漫影工作室」);第 6 条 D-8 附候裁已由 D-12 落定,D-1…D-9 追认态见代裁表下方 1203 上午注;第 10 条 r2 顺带发现中的「再开耗时」「读句柄」两条已修(`1bf807e4f`/`b4817ecf4`,真机未量),余三条未立案;第 11 条证据夹又增 `evidence-r4-1203/`(未入 git);第 12 条 status 仍 `in_progress`;其余未变。全表见 `research/closeout-1203-am.md` §10〕

#### 8. 勾选态(1203 改写后;依据=两轮真机读数,逐条尾注见上方 Acceptance Criteria)

| 态 | 条数 | 条目 |
|---|---|---|
| 勾 | **8** | AC-T1-1(r1)、AC-T1-3(机器例+r2 补证)、AC-T2-2(r1)、AC-T3-1(r1)、AC-R8-1(r2)、AC-R8-3(r2)、AC-R8-4(r2)、AC-R8-5(r2,外部播放器一项为粗读) |
| 留空·量法含未量项 | **10** | AC-T1-2(样本面)、AC-T2-1(竖幅样本)、AC-T2-3(落库须本人点击)、AC-T2-4(同指纹+零改动偏差)、AC-T2-5(无待审样本)、AC-T2-6(对比正向渲染无配对数据)、AC-T2-7(真机发车)、AC-T3-2(三项未量+整改包读回未量)、AC-T3-3(App 面回归)、AC-R8-2(仅一版) |

- 取舍口径:**真机量过且过的才勾**;量法含未量项的一律留空,尾注分列已过部分与未量原因。与主会话 r1「一眼看结论」表的差别如实记:该表记「过」的 AC-T1-2/T2-1/T2-6/T3-3,按验收员原文各带一项未量(样本面/竖幅样本/正向渲染/App 面回归),本笔**留空不勾**。
- 勾的 4 条 T1/T2/T3 项量于 r1 包(`7267be46`),整改包(`03792a2f`)未复量(r2 范围只含 R8/F-3/回归);记账员 diff 核过九笔不触表格段/单镜布局段/全文查看渲染段的选择器与函数(F-3 仅把单镜正文返回钮改为与失败面共用 `backButtonHTML`,提交自述行为不变;F-2/F-3/F-6 后 stage-ui 96/96 仍绿)——**如要求「现装包上复量」,这 4 条应退回留空,候主会话定**。
- F-3 真机未过不改变 AC-T1-3 的勾(其量法=机器例,r2 另证降级清单在场+原因可读),但降级路径点行无返回钮是**在役缺陷**,列入遗留第 1 条。
- 〔1203 r3 后:勾 8/留空 10 不变;AC-T1-3 尾注的「在役缺陷」已销(F-3b+r3),AC-T1-1/R8-1/R8-3 加 r3 旁证或再证,R8-4/R8-5 r3 未复量;逐条见「1203 凌晨补修」§8〕
- 〔1203 上午 r4:勾 8/留空 10 不变——r4 用户回机、无界面读数,零翻转;见「1203 上午·按建议收尾」〕

〔1203 瘦身搬家·新增行〕**过程记录见** `research/process-1202-evening.md` 块 B4——本节 §9 账面(本笔)与记账员核对 已整节原文搬至该件。

### 1203 凌晨补修(F-3b、复审两条非拦门意见、D-10;记账员 1203 03:2x 照录并核对入库。读数来源:**〔施工2〕**=补修三笔提交说明与施工员回报(`git show` 原文);**〔复审2〕**=补修复审返回(工作流节点 02:25–02:35);**〔脚本〕**=本轮工作流运行库 `dwf_node.result_json`(run `dwfrun-1cf76950…`;收官门/静默门/打包/装机比对);**〔r3〕**=`research/real-machine-acceptance-1203-r3.md`(复验员原文 150 行;记账员只读核对、一字未改,入库 sha256 前 16 位 `6474c617a66c88ef`);**记账员实跑**只见 §9)

〔1203 瘦身搬家·新增行〕**过程记录见** `research/process-1203-am.md` 块 C2——本节 §1 缘起与三笔提交、§2 补修复审结论与必改项处置、§3 补修后收官门、§4 静默门/补修重打包与装机核对、§5 真机复验结论(r3)、§6 顺手落账核对 已整节原文搬至该件;本节原位只留 §7、§8。结论指针:补修三笔 5 件、+243/−46=F-3b `fa1515f71`/复审两条非拦门意见 `7af4bcc1f`/D-10 `3412b21cf`(白名单外,主会话代裁,候用户追认);补修复审 approved、必改 0、意见 9;**未处置候主会话定**三项=D-10 少一枚钉(`:1013` 后补 `run = spawnSync` 一钉)、F-3b 边界残留(`detail.js:1131-1133`)、对齐兜底 `alignIndex` 恒 0(`detail.js:1289-1296`,读码所得未修)。

#### 7. 上笔遗留 12 条的现态(映射,不重写原文)

1 F-3 真机未过→**已处置**(`fa1515f71`,r3 两跑过);2 复审非拦门意见未处置(F-2 注释陈旧/F-3 残留①)→**已处置**(`7af4bcc1f`),残留②→**已处置**(并入 F-3b);3 收官门既有红 `build-scripts.test.ts:1013`→**已处置**(D-10 `3412b21cf`,门首段转绿),hygiene 两子件(file-size HARD `ComfyCanvasStudio.tsx` 851 行、`mistake_notebook_consolidate_1126.py` MMDD)→**仍在**(既有红未修,白名单外),门后段未跑→本轮跑到 hygiene 段止,其后两段仍未跑;4 GitNexus 六笔 PARTIAL→仍在(补修三笔:F-3b 干净,另两笔 PARTIAL=测试件 unmapped;索引未刷新、behind 22 commits);5 静默门字面量笔误→**仍在**(本轮脚本未改,见 §4);6 D-1…D-9 追认→仍候(现并 D-10);7 AC-T2-4「零改动」偏差是否豁免→未裁;8 真机未量项制约→未变(r3 亦未碰);9 Mac→Win 推送是否覆盖 r1 存盘改动→未核;10 r2 顺带发现五条→未立案(r3 又添数条,见 §5);11 `evidence-r2-1203/` 未入 git→仍未入(新增 `evidence-r3-1203/`;r2 夹 13 件含令牌全文,入库前须打码);12 status 仍 `in_progress`→收官/归档候用户裁。

〔1203 上午现态:12 条再映射见上方「整改实况」§7 末行——第 3 条 hygiene 既有红两件已由 `6e4bce061`/`e638aba04` 处置,第 10 条 r2 两条遗留已修(`1bf807e4f`/`b4817ecf4`,真机未量),第 5 条静默门字面量仍空转;全表见 `research/closeout-1203-am.md` §10〕

#### 8. 勾选态(r3 后;依据=三轮真机读数,逐条尾注见上方 Acceptance Criteria)

- **维持勾 8 / 留空 10,无条目翻转**。勾:AC-T1-1(r1;r3 旁证)、AC-T1-3(机器例+r2 补证;**r3 F-3b 后点行有返回钮、返回回放零复取=在役缺陷销**)、AC-T2-2(r1)、AC-T3-1(r1)、AC-R8-1(r2;**r3 补修包抽查过**)、AC-R8-3(r2;**r3 再证**)、AC-R8-4(r2;r3 未复量)、AC-R8-5(r2;r3 抽查窗 toast 0、外部播放器未再量)。留空:AC-T1-2、T2-1、T2-3、T2-4、T2-5、T2-6、T2-7、T3-2、T3-3、R8-2——r3 派单未列,状态同上笔(R8-2 在 r3 抽查里再见「仅一版」)。
- 留空 10 条的未量原因未变(人审须用户本人点击且本章 19/19 已审;本机无配对数据/第二版成片/竖幅与无图磁贴/60 字×40 镜样本;F-6 受理保存不可逆),另施工员的「引擎在时『清单→单镜→返回』改回放」真机点验④ r3 未量。
- 〔1203 上午 r4:勾 8/留空 10 不变,零翻转;AC-T3-2 的一次性测试章量法亦未量(用户回机);见「1203 上午·按建议收尾」〕

〔1203 瘦身搬家·新增行〕**过程记录见** `research/process-1203-am.md` 块 C3——本节 §9 账面(本笔)与记账员核对 已整节原文搬至该件。

## 1203 上午·按建议收尾(主会话建议、用户令「按照你的建议去做完」;记账员 1203 午后照录并核对入库。过程细节与读数全文见 `research/closeout-1203-am.md`,本节只留结论与指针)

- **落库九笔**(`3f0f604ff^..b4817ecf4` 恰九笔、13 件 +681/−80;均为 HEAD 祖先、均在 origin/main):
  - 仓库卫生三笔——vite `test.exclude` 排除打包产物里的测试副本 `3f0f604ff`;D-10 少的一枚钉补上 `0bdbc1cd6`;scripts-hygiene 既有红走豁免登记 `6e4bce061`。**未闭合一项**:IPC 契约红(`main-ipc-contract.test.ts:325`——preload 重复 invoke `comfy-workbench:bridge-action`,引入提交 `0bc9ead81`),修法在他会话未提交在途改动里、HEAD 仍红,须主会话催其落库。
  - 画布收尾四笔——返回钮边界残留+点行带行下标 `6cee43883`;`BridgeLastAction` 补 `note?: string` `6c2518b81`;画布来源 JSON 被拒文案只改不指路(D-12)`0ff4e6a5c`;`ComfyCanvasStudio.tsx` 850→795 行拆分(D-13)`e638aba04`。
  - 预看成片两条(D-14)——动作消费拆出 5 秒 tick 改 500ms 快轮询 `1bf807e4f`;媒体桥响应流改 `stream.pipeline` `b4817ecf4`。
  - 根目录 13 件垃圾已删(清单入库 `research/root-junk-manifest-1203.json`;根目录另有 11 个空目录树未清,候裁)。
- **评审终态**:卫生 approved、必改 0、意见 9;画布收尾 approved、必改 0、意见 11;预看成片一轮**不通过、必改 2**(条目2 未落地+缺仓库内钉住用例)→二轮修到复审 approved、必改 0、意见 11。非拦门意见均未处置,全表见 closeout §10。
- **收官门与全量测试**(脚本 11:12–11:15 跑):`npm run test:all --skip-release` **exit=1**(focused-tests/typecheck/lint/python-tests 四段过;hygiene 段红=file-size HARD 3 件+arch-layer-gate 新增不可达 3 件;其后 test/smoke 两段未跑);`npm test` 2 件 6 例红(arch_layer_gate 冒烟 1 例+use-storyboard-h3-video-batch 5 例);冒烟 `smoke:aitoearn-upgrade` exit=0。**分诊:逐件落他会话未提交在途件,无一归本轮**;较 r4 前净减(scripts-hygiene 既有红转绿、file-size HARD 4→3)。
- **打包与装机**:静默门 12:01:01 → `build-mac.sh` exit 0 → 装机 asar sha256 前 16 位 `11ac2d2011131113`(与构建产物逐字节同);签名与证书指纹三处同值;装机冒烟 ok=true;本轮三处改动逐处在装机包内核到。包=工作树(含他会话未提交改动,如实记)。静默门脚本的实例名字面量仍不等于装机名(「无漫影实例」检查空转,见 closeout §5)。
- **真机复验 r4**(`research/real-machine-acceptance-1203-r4.md`,复验员原文、只读核对入库):装机核对过;**回归、桥动作、R8 再开耗时与读句柄、新文案、返回钮边界全部未量**——用户回机(键鼠空闲不足 120 秒),实例从未启动。证据夹 `research/evidence-r4-1203/` 32 件未入 git。
- **一次性测试章量法(AC-T3-2)**(`research/clone-chapter-ac-t3-2-1203.md`):**未量**,前置「用户仍离开机器」不满足。
- **真机补验 r5(第二个静默窗;`research/real-machine-acceptance-1203-r5.md`,复验员原文、只读核对入库;证据夹 `research/evidence-r5-1203/` 229 件 125.3 MiB 未入 git)**:装机 asar 即 r4 那份(sha256 前 16 位 `11ac2d2011131113`,与构建产物逐字节同;记账员 15:22 复算同值);**①装机核对、②回归、③桥动作提速、④R8 预看成片、⑤新文案、⑧收摊全过;⑥快轮询代价=量到无风暴、无报错堆叠、渲染进程稳;⑦返回钮边界=模拟前提下过**(真引擎死亡路径下该前提不可达)。过程与读数全文见 closeout §12。
  - **桥动作提速与预看成片再开耗时(D-14①;上条「真机未量」销账)**:预看成片 7 次真实点击「点击→canplay」1109.5–1136.4 ms——首开 ×3 1136.4/1131.6/1136.4、关掉再开 ×4 1112.4/1109.5/1111.2/1110.0 ms(修前再开 5.1–6.1 s;预期「再开约 1.5 秒以内」成立);工作台 3 次「点击→终态」722–726 ms(r3 同法 1323/1921 ms);当日诊断 11 条派发(7 final-video-open、3 workbench-open、1 stage-doc-save)全在点击后 133–582 ms,mod 500 ms 同在 385–391 一个相位、相邻间隔 mod 5 秒互不相同——**派发钉在 500 ms 轮询栅格上,不在 5 秒栅格上**,`comfyAction.deferred` 0。现「点击→可播」约 1.1 秒的下限由画布侧每秒一次的有界取件重试定(派发 0.13–0.58 s 即到,取件等下一拍,每次开固定先吃一个 404)。
  - **读句柄(D-14②)**:未播放就关的 3 次全程 0——被播放器中止的续传不再各留一个句柄(r2 是 9→13);播放过的 4 次开后 0、播放中 1、关层后 +2.5 s 仍 1,归零落在关层后 +8.1…+12.2 s(open5/6)、+12.6…+37.3 s(open3)、+2.8…+32.2 s(open1);每次开前 0、退出后 0,**不累积**;强制 GC 无效,释放由什么触发未定谳。
  - **快轮询代价**:画布开着不动 60 秒——`GET /comfy/bridge/actions` 120 次(1.99 次/秒,相邻间隔 497–502 ms,在途锁未跳拍),sidecar +213 行、非 2xx 0,诊断/app.log/engine.log 新增 0,宿主页 JS 堆 62.2→52.9 MB 锯齿无单调增长;引擎停约 30 秒(两次 SIGTERM,引擎不在听共约 21.5 秒)——无请求风暴(该端点 1.98 次/秒,最大间隔 1431 ms;重挂那一秒 7 次的小突发)、非 2xx 0、`POST /comfy/bridge/reference` 200×86(400×0)、宿主渲染进程未换;整个会话 sidecar 日志该端点 3012 行(约 2 次/秒)。未量:每拍 `writeReceipts` 落盘量、60 秒窗 CPU 归属、重挂后 RSS 是否回落。
  - **回归(全过)**:AC13①–⑤(画布不重挂/图不改/视口不动/不跑工作流/不写盘;13 面对拍仅 Local Storage leveldb 压缩噪声)、AC-P4①(无 Studio 自启)、AC-P4②、F-3b「清单→单镜→返回」(引擎在,正常路径,真实点击两跑:返回=回放屏上清单、逐字同、零请求)——**施工员点验④「引擎在时改回放」r3 未量,至此量到过**;R8 零写对拍(全程 audit 7 次一致 12404/12404)与旧会话失效(每次再开换新口新令牌、7 个会话口退出后 0 listener)顺带再证;新文案(D-12)零写前提下真机复现(状态行 +3082 ms 翻 error,末句=新文案)。
- **一次性测试章量法第二次尝试(AC-T3-2)**(`research/clone-chapter-ac-t3-2-1203.md`「第二次尝试」一节):**仍未量**——步骤 0 四项全过、步骤 1 留克隆冒烟 EXIT=0,但发车前最后一探键鼠空闲 0.25 s=用户已回机,探针没做成闸(量法员自记偏差:冒烟在用户在机期间跑了 1 分 57 秒),步骤 2–4 一步没走;零界面操作、零保存、未起实例;冒烟会话没碰任何保存路径(对 AC-T3-2 零证据力);克隆已删(五道断言,删前 73,278 文件),Mac 存盘零写入(真存盘指纹三次全同、audit 三次一致 12404/12404)。**重派前须先裁**:克隆的引擎从哪来(克隆 comfy 家无引擎源码与 venv;`MYSTUDIO_COMFYUI_HOME` 指回真引擎家会让克隆实例往真引擎家写,与「写只许发生在克隆内」冲突)——裁不下来=这项在克隆里量不成。
- **勾选态:维持勾 8 / 留空 10,本轮零翻转**(r4 无任何界面项真机读数;AC-R8-3 两处勾选态不一致为既有,未动)。〔r5 补验后仍勾 8 / 留空 10、零翻转:再开耗时与读句柄不单列 AC,读数记入 AC-R8-1 尾注并维持勾;AC-T3-2 一次性测试章第二次尝试仍未量,留空;留空 10 条的未量原因 r5 未触〕
- **候用户裁(现态;1203 傍晚更新——已做的四条移出本清单:Windows 端部署、第五期立项、杂项清理、评审意见另立小任务,去向见文末「1203 傍晚收尾」条与 closeout §13.5)**:①**改一字保存量法**(AC-T3-2;用户 1203 裁定改在真项目第二章量,量法排在本笔之后,**结果随后再记**——本笔无读数);②**须用户本人点击人审的未量项**——AC-T2-3 落库、AC-T2-4 同指纹、AC-T2-5 翻转、AC-T2-7 发车(AC-T2-5 另须先备待审样本章);③**收官/归档**(status 仍 `in_progress`;留空 10 条的未量原因见各条尾注;收官门 exit=1 的既有红当时逐件落他会话在途件,见 closeout §4,本笔未复跑)。另(傍晚未动,仍候):**证据夹入库口径**(四个夹;r2 夹前轮记 13 件含令牌全文,入库前须打码;r3 夹未逐件做令牌分类;r4、r5 两夹记账员扫描未见令牌类串)、**D-1…D-6 追认口径**。〔沿革:上午原列①–④与下午 r5 新增的 (甲)(乙) 两条,原文见 closeout §10.3、§12.14;(甲)即本条①,(乙)「点击→可播」约 1.1 秒下限压不压已并入小任务候裁点 U-CB-2〕
- **交主会话裁(未处置)**:IPC 契约红落库、media-bridge URIError→400 两件落库、索引刷新后补跑 detect-changes(九笔中七笔 PARTIAL)、静默门实例名字面量、根目录 11 个空目录树与 3 个已入库杂件、付费动作防连点窗口由 ≤5s 缩到 ≤0.5s、`MediaBridgeServer.close()` 等 keep-alive 超时、访问日志与 toast 频率、`note` 用途注释失实等——逐条见 closeout §10。〔1203 下午 r5 补验后现态:访问日志**已量**(`GET /comfy/bridge/actions` 约 2 次/秒、整个会话 3012 行,无风暴);`close()` 等 keep-alive——四次关掉再开 1109.5–1112.4 ms 未见停顿,「上一条还在缓冲时点再开」的特定场景仍未单独构造;防连点窗口、出错 toast 频率、多挂载成本仍未量;其余条 r5 未触。新增:量法员发车探针没做成闸(冒烟在用户在机期间跑了 1 分 57 秒)是否需向用户说明、关层后读句柄释放机制是否追、r5 顺带发现是否立案——逐条见 closeout §12.14〕〔1203 傍晚现态(增量全文见 closeout §13.5):IPC 契约红落库与 media-bridge URIError→400 两件已在主线修好(`cac66780e`);根目录 11 个空目录树与 3 个已入库杂件已清;防连点窗口、关服 keep-alive、访问日志与出错提示频率、`note` 注释失实、读句柄释放机制、r5 顺带发现立案已并入小任务(U-CB-1/3/4/5/6 与 R-A/R-B/R-F/R-G/R-J);索引刷新、静默门实例名字面量、量法员偏差是否向用户说明仍交主会话〕
- **prd.md 瘦身第一步**(`f3a9d9e9f`):过程记录 299 行原文搬入 `research/process-1202-construction.md`、`process-1202-evening.md`、`process-1203-am.md`,原位留 11 条指针行;prd.md 204,802→111,099 B(本节之前),仍超 32,768 B 注入线,下一步怎么压候裁。
- **1203 傍晚收尾(三件;用户 1203 裁定六件中的 Windows 部署、杂项清理、第五期立项与评审意见另立小任务;记账员 1203 晚照录并核对入库。过程与读数全文见 `research/closeout-1203-am.md` §13,本条只留结论与指针;本笔账面随他会话提交 `1cc5f7ab8` 入库,入库说明见 closeout §13.7)**:
  - **Windows 端已部署到 `9a2d096eb`**(=GitHub main,19:13 推送后两侧同一提交):部署前核对四轮——前三轮未过(他会话在目标机活动、未跟踪件多一件、`E:\IP\tmp` 新写入),19:07 第四轮通过;脚本首轮 `deploy-dual.sh --skip-mac --skip-push` **exit=1**(Windows 到 github.com 的 TLS 握手失败致 `git pull` 没拉动,降级 scp 差集 213 件 > 上限 200,在 B1 `die`,没构建没装机);**有修复**——修复员以 git bundle 把 Windows 仓快进到 `9a2d096eb`,19:50:54–19:54:35 重跑 Windows 段 rc=0(修复员自报;核验员与记账员都没有直接观测到该退出码,凭据=捕获日志末行与盘上实物);修复后装机核验 **ok=true**:装机 asar sha256 前 16 位 `651626281fa866a3`(286,652,386 B,19:52:50,与构建产物同),应用 4 进程与引擎在跑、队列 0/0;记账员 20:38–20:39 只读复核 Windows HEAD 与装机 asar 哈希同值。第三期九笔与今日其余已提交改动(含 `cac66780e`)均在这次部署的代码位里(Windows 工作树另有 1 件未跟踪旧资源 `index-oZLToRu2.mjs` 随包进了装机与引擎,惰性无人引用,去留候裁);Mac 本地当时比它多 2 笔未推的纯文档提交(20:39 读数;其后 21:11 他会话的跨任务合并提交 `1cc5f7ab8` 已推送上 GitHub main、含大量代码,Windows 端 21:17 复读仍在 `9a2d096eb`——两机代码位再次拉开,只记现态、不属本任务候裁);Mac 包仍是 12:01 那份(`11ac2d20`,记账员 20:56 复算同值),两机包不是同一份——Mac 端是否重打仍候。Windows 到 github.com 的 TLS 握手间歇失败没有修(根因在 Windows 的网络/代理侧),下次仍可能掉进 scp 降级。
  - **杂项清理已做、留一件未删**:判可删 22 件——A 类 8 个空目录树(盘点期间已被别的会话删掉,删除方未留痕)、B 类根目录 3 件(已入库两件走提交 `12c2ae246`,`v2.pid` 直接删)、C 类工作夹 11 件——全部不在。**未删 1 件**=13 件根目录垃圾的删除前备份 `.tmp/phase3-1202/logs/r4-root-junk-backup-1203.tar`(**核对员否决项**:13 件里 8 件的唯一副本、两处账面引用;脚本 GONE 核对因它 exit=1,看板记「未过」,属预期)——留底与否候主会话/用户,放行条件见 closeout §13.3.5;盘点员列的 held 另 11 件(5 件有引用、6 件零引用但唯一副本)去留候裁。前文「落库九笔」条的「根目录另有 11 个空目录树未清,候裁」与「交主会话裁」条的「根目录 11 个空目录树与 3 个已入库杂件」至此已清(生成它们的源头命令仍未查明)。
  - **两个新任务已立项(只立档不开工,`status=planning`;评审均一轮不通过、二轮 approved)**:①第五期:画布控件收编与「更多」菜单化——`.trellis/tasks/12-03-stage-canvas-phase5-controls/`,提交 `04c2d4da5`+`f99ae649c`,候裁点 U-P5-1…13;②画布桥动作与预看成片收尾小任务(=评审意见另立小任务,收走本件 §10.2/§12.11/§12.12/§12.14 的评审意见与残余时延)——`.trellis/tasks/12-03-canvas-bridge-followups/`,提交 `5c2dc3423`+`b32eac417`,候裁点 U-CB-1…13(修订轮另报 2 条未编号)。各候裁点的一句话与两档对本件遗留项的归类见 closeout §13.4;两档评审未处置的意见留详设。两边分工边界(第五期档仍写「按名字找不到小任务的档」)须对一次——未做。
  - **建议销账两条(由主会话定)**:「交主会话裁」里的 IPC 契约红落库、media-bridge URIError→400 两件落库——已在主线修好(`cac66780e`;小任务立项员与其评审员各自实跑、记账员 20:40 复跑 `main-ipc-contract.test.ts` + `media-bridge-server.test.ts`,均 2 files 24 passed)。「交主会话裁」其余条与傍晚新增候裁的现态见 closeout §13.5。
