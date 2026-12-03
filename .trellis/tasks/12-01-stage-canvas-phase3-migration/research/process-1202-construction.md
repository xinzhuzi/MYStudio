# 第三期过程记录·1202 日间施工轮与 1202 晚收官记账(自 prd.md 搬入)

> 〔1203 瘦身搬家·新增行〕自 `.trellis/tasks/12-01-stage-canvas-phase3-migration/prd.md` 搬入(2026-12-03 瘦身第一步:只搬家,不改任何结论与勾选态):下文各「原文块」逐行照搬、一字未改、标题层级未改;带本标记的行是搬家时新增的标题与说明,不是 prd.md 原文;块内「上方/下方/文末」等方位词仍指 prd.md 搬前位置。

## 〔1203 瘦身搬家·新增行〕原文块 A1(prd.md 原 L161):「阶段划分」T1 分镜表(R5)——「施工实况」行(原位于 T1「AC 量法定死」末项 AC-T1-3 之后)

- **施工实况(1202;记账员照录提交说明 7b426defc,未复跑)**:提交 `7b426defc`(1202 11:49)7 件、+755/−19——`daoyan_data.py`(+20,`chapter_shot_table` 纯函数聚合)/`daoyan_server.py`(25 行改动,`GET /my_daoyan/shot_table?project=&chapter=`)/`stage-node.js`(+6,`.main--wrap`)/`stage-ui/detail.js`(374 行改动,chapterTable 模式)/`detail.test.mjs`(279 行改动)/`stage-ui/storyboard-table.js`(29 行改动,`firstSentence()`)/`tests/test_daoyan_server.py`(41 行改动)。白名单实落与闭合清单一致(测试落点=engines 域,U-P9②)。TDD 先红后绿:stage-ui glob 62 例红=12 failed|50 passed→绿 62/62;Python 新测试对 HEAD 版模块跑=4 failed→engines 域 1331 passed 2 skipped、my_nodes 域 997 passed 1 skipped。合成页自检(非装机版真机验收):铺满几何、只发 1 次 shot_table、溢出态首列/表头贴边 1px、排序升/降、双栏 852/656、返回撤栏、降级三态、Esc 后态清零。**如实记**:daoyan 三件开工时已带上一轮未提交的 T1 Python 侧改动(mtime 1201 22:38–23:02),经施工员阅读核对后并入本提交。

## 〔1203 瘦身搬家·新增行〕原文块 A2(prd.md 原 L189):「阶段划分」T2 分镜图与人审(R6)——「施工实况」行(原位于 T2「AC 量法定死」末项 AC-T2-7 之后、「施工口径说明」行之前)

- **施工实况(1202;记账员照录提交说明 620e16c5e/288b82b84,未复跑)**:提交 `620e16c5e`(1202 13:30)17 件、+1633/−37——节点包 `bridge_actions.py`、`stage-node.js`、`stage-ui/compare.js`+`compare.test.mjs`(新)、`stage-ui/detail.js`+`detail.test.mjs`、`stage-ui/storyboard-panel.js`,daoyan 三件(U-P10),测试 `test_bridge_actions.py`/`test_daoyan_server.py`,宿主 `ComfyCanvasStudio.tsx`+test、`stage-payload-map.ts`+test、`studio/index.tsx`、`storyboard-pipeline-comfy.ts`;+ 补笔 `288b82b84`(13:33,`image_gen/server.py` 的 `POST/GET /comfy/bridge/stage/review` 与 do_POST 413 前置拒收,hunk 级分离单独入库;两笔之间路由暂缺=页面人审提交回可读 HTTP 404,不影响其余功能)。TDD 先红后绿:stage-ui glob 73 例红=10 failed+compare 整件缺模块→绿 73/73;`test_bridge_actions.py` 74 例红=19 failed→绿;`test_daoyan_server.py` 新 3 例红→绿 24/24;`stage-payload-map` 15 例;`ComfyCanvasStudio` 新 4 例红→绿(全件 70/70)。机器门:engines 域 1354 passed 2 skipped 7 subtests、my_nodes 域 997 passed 1 skipped、`test:related` 324/324(19 件)、typecheck exit 0、workbench 两测试件 73/73。合成页自检抓出并修掉 3 处真缺陷(图只缩不放/滑帘 clip-path 整条赋值被丢弃/叠图露左右右相反);修后磁贴 704px→5 列/300px→2 列、横竖样本整幅在框内、角标恒显、人审条三态与钮可用性、提交链路零存储写、对比零桥动作。

## 〔1203 瘦身搬家·新增行〕原文块 A3(prd.md 原 L211):「阶段划分」T3 全文/编辑(R7)——「施工实况」行(原位于 T3「AC 量法定死」末项 AC-T3-3 之后)

- **施工实况(1202;记账员照录提交说明 8a8220793,未复跑)**:提交 `8a8220793`(1202 14:22)16 件、+1591/−176——`bridge_actions.py`、`stage-node.js`、`stage-ui/doc.js`+`doc.test.mjs`(新)、`test_bridge_actions.py`、`image_gen/server.py`(`POST/GET /comfy/bridge/stage/doc`)、`ComfyCanvasStudio.tsx`+test、`stage-payload-map.ts`+test、`studio/index.tsx`、`useWorkflowNodeEditor.ts`+test、`storyboard-pipeline-comfy.ts`、新 lib 件 `lib/studio/workflow-node-document-text.ts`+test。白名单与闭合清单一致,另有带标注补充:预填原文解析单源 `workflow-node-document-text.ts`(新)与 `storyboard-pipeline-comfy.ts`/`stage-payload-map.ts` 两路装配器同加 `docText`——**U-P8 补充裁定(主会话 1202 施工时当场裁:预填保真=从载荷带原文)**,`StageNodePayload` 新增 `docText?:string`;白名单原写「预填现载荷文本」,施工发现 `previewLines` 是归一化重排版、不能当原文,故补数据面,App 编辑器预填与两路载荷同调一个解析单源。TDD 先红后绿:stage-ui glob 80 例红=doc 整件缺模块→绿 80/80;`test_bridge_actions.py` 92 例红=18 failed→绿;`useWorkflowNodeEditor`+解析单源 20 例红=6 failed+整件缺模块→绿;`stage-payload-map` 20 例红=4 failed→绿;`ComfyCanvasStudio` 新 4 例红→绿(74/74)。机器门:engines 域 1372 passed 2 skipped 7 subtests、my_nodes 域 997 passed 1 skipped、`test:related` 353/353(21 件)、typecheck exit 0、workbench 两测试件 73/73。合成页自检抓出并修掉 2 处真缺陷(老载荷兜底态缺项目/章身份→「在 App 中编辑」死钮;「保存并关闭」关不掉)。

## 〔1203 瘦身搬家·新增行〕原文块 A4(prd.md 原 L231):「阶段划分」T4/R8 预看成片——「施工实况」行(原位于 T4「AC 量法定死」末项 AC-R8-5 之后)

- **施工实况(1202;记账员照录提交说明 dfb248178 与在盘日志,未复跑)**:提交 `dfb248178`(1202 17:01)。TDD 先红后绿:`test_bridge_actions.py` 116 例红=23 failed→绿 116/116;stage-ui glob 87 例红=final-video 整件缺模块→绿 87/87;`main-final-video-pure` 12 例红=整件缺模块→绿;`main-final-video` 编排 10 例红=整件缺模块→绿;`ComfyCanvasStudio` 新 4 例红=3 failed→绿(79/79)。终门(在盘日志 `.tmp/phase3-1202/logs/final-*.log`,记账员读尾):stage-ui glob **87/87**、workbench 两测试件 **73/73**、`test:related` **7 件 159 例全过**、typecheck **exit 0**、my_nodes 域 **997 passed 1 skipped**、engines 域 **1396 passed 2 skipped 7 subtests**;pre-commit 钩子 typecheck+lint+design-lint 绿(`r8-commit.log`)。本机合成页浏览器自检(**非装机版真机验收**):跨源原生 video readyState 4、媒体桩 Range 206、动作 note=requestId、有界重试 3 次取件、切上一版换源可播、仅一版置灰+可读原因、失败暂存即时回显、宿主不推约 9.4s 后回可读超时、零存储写。**重要改动闸(提交说明自记,未销)**:动到 IPC kind 白名单与媒体桥会话(接口契约/鉴权相邻面)——**待独立评审**。GitNexus:提交前 freshness exit=1(索引落后 19→25 件),detect-changes PARTIAL(见文末「1202 施工实况与待验收」§GitNexus)。装机:dfb248178 包已于 1202 19:36 装机(asar sha256 前 16 位 7267be467230668b,装机冒烟过;asar 内 `final-video-open` ×7、`comfy/bridge/final-video` ×2,记账员只读复核同值);comfy webview 冒烟项为 no-engine skipped,**装机版画布内 R8 五项仍未量**。

## 〔1203 瘦身搬家·新增行〕原文块 A5(prd.md 原 L249):「Verification」表〔1202 终门读数〕行(下两行表头为搬家时照抄 prd.md 原 L240–L241,非搬入行)

| 〔1203 瘦身搬家·新增行〕改动类型 | 入口(均在 apps/ 执行,除注明) | 期望 |
|---|---|---|
| 〔1202 终门读数〕T4 提交 dfb248178 前后全门(在盘日志 `.tmp/phase3-1202/logs/final-*.log`,记账员读尾、未复跑) | 同上各入口 | stage-ui glob **87/87**;workbench 两测试件 **73/73**;`test:related` **7 件 159 例全过**;typecheck **exit 0**;my_nodes 域 **997 passed 1 skipped**(超 S0 基线×2 警告,不拦门);engines 域 **1396 passed 2 skipped 7 subtests**(44.13s,超 S0 基线×2 警告,不拦门) |

## 〔1203 瘦身搬家·新增行〕原文块 A6(prd.md 原 L270–L322):原「## 1202 施工实况与待验收」整节(时间序与提交/勾选态小结(18 条)/施工偏差与需裁点/GitNexus/真机待验收清单/账面(本笔))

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

