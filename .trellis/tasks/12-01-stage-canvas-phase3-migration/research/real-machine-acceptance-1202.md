# 第三期 1202 真机验收读数(验收员原文照录)

- 量测对象:装机版 `dfb248178`(装机重做 19:36:21→19:40:25,装机 asar sha256 前 16 位 `7267be467230668b`,与构建产物 cmp 全同;`build-mac.sh` 整链 exit=0,装机冒烟与 Launch Services 打开均过,包签名/证书指纹校验过)。
- 来源:工作流 `dwfrun-166c25f4` 真机验收员步骤的完整返回(本机运行库 `dwf_node.result_json` 取出;通知里每条被截到约 300 字,记账员据此照录的 §14/PRD 注记有缺漏,以本件为准)。
- 实例:验收员自起装机版 pid 33196(19:42:28 起,仅 `--remote-debugging-port=9777`),20:20:28 优雅退出并清掉遗留子进程;Chrome for Testing(9222)全程未动。
- 本件由主会话 1202 晚照录,**一字不改验收员原文**;AC 勾选态的最终改写留到整改复验之后。

## 第四期呈现层(phase4Presentation)

### 第四期呈现层(phase4Presentation)·1

【装机重做】(主代理指令:原 13:04 包非 dfb248178,已授权重装)执行时刻 2026-12-02 19:36:21→19:40:25;命令 `MANYYING_ALLOW_APP_LAUNCH=1 zsh apps/build/packaging/build-mac.sh`(仓库根;静默窗 19:35:17:HID 空闲 152s、连续两探无「漫影工作室」进程、无 build-desktop.mjs/install-and-smoke.mjs/electron-builder 链;未用手动拷贝/局部构建/冒烟预杀开关/绕过);HEAD=dfb248178(dfb2481781c646448525b1a12d8c94447a7a397c;20:34 复核未前进);exit=0;装机 asar sha256 前 16 位 7267be467230668b(全值 7267be467230668b70ae868fa93c7651f86a7fd140db0e669322d47ca257715a,== `apps/release/build/mac-arm64/mac-arm64/漫影工作室.app/Contents/Resources/app.asar`,cmp 全同;286,496,683 B,mtime 19:36;20:39 复核仍同);冒烟结果:日志 L98「Desktop smoke passed … workflowE2E=ok, assetVoiceFlow=ok, scriptAssetGenerationVoiceFlow=ok, pluginSettings=ok, webviewStartup=skipped(no-engine env, …)」、L104「Installed app verified: smoke passed and app opens via Launch Services」、L9「packaged app matches the selected development signing identity」、L105「installed signature matches after smoke and Launch Services startup」;签名复核:`codesign -dvv` Authority=Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T)、TeamIdentifier=YP3DC9ZQ9W,`codesign --verify --deep --strict` exit 0,defaults `com.my.manying-studio.build MacDevelopmentSigningCertificateSHA1`=1CBD97974CA484ED534353BB1F651CFC8EC03973 == electron-builder 日志 L12 identityHash;五串在装机 asar 内字节计数「工作台未能打开:原因见工作台内说明」/stage-doc-save/final-video-open/comfy/bridge/stage/doc/comfy/bridge/final-video = 1/1/7/1/2;装机 Resources/backend 与构建产物 `diff -rq` 空;日志路径 `.tmp/phase3-1202/logs/packaging-rerun-193621.log`(107 行,全文已读)。偏差(如实记):①重建产物 asar 哈希与 18:57 件相同(同 HEAD 确定性重建,并非新哈希;与 13:04 旧包 3eb1eab85bbc5fa3 不同);②冒烟为无引擎环境,comfy webview 真启动一项 skipped(L97),由本役自起实例的真机读数补证;③日志 L51「Failed to process backups/README.md: SyntaxError … is not valid JSON」为非致命行(冒烟扫 backups 目录把 .md 当 JSON 解析),后续 exit 仍为 0;④装机前/后 audit 均一致 12404/12404。

### 第四期呈现层(phase4Presentation)·2

①导出键——过:缺素材章(chapter-001,19/19 video 盘上不存在)拒答态下 `button.ov-wb-export`「导出成片」disabled=true,title=「本章工作台未能打开,没有可导出的工程(原因见工作台内说明)」,opacity 0.45、cursor not-allowed,rect [1809,989,74,30];两次打开(19:46:11.130 / 19:48:45.868 真实点击「打开工作台」)读数逐字一致;对该键真实点击(19:47:46.433)后 16 秒窗内:宿主 toast 0、guest toast 0、无 `POST /comfy/bridge/workbench/project`(窗内 15 条桥请求全是 GET/OPTIONS workbench、actions、storyboards 轮询),sidecar ctx exportStatus=null、actions 队列=[]——禁用+悬停提示,不再「点了 15 秒才报」。

### 第四期呈现层(phase4Presentation)·3

②空态标题——过:拒答态空态标题=「本章工作台未能打开」(zh,17px,rgb(245,245,247),role=status),两次打开一致;其下 `pre.empty-failure` 830 字/22 行整份可见(scrollH 496=clientH 496,不需滚动),首行「本章有 19/19 条素材盘上不存在或为空,工作台无法打开:」,末两行给素材路径目录与处置建议。

### 第四期呈现层(phase4Presentation)·4

③宿主 toast——过:恰 1 条,type=error,文本「工作台未能打开:原因见工作台内说明」(17 字、1 行),open#1 存活 11:46:15.815Z→11:46:19.934Z、open#2 11:48:50.809Z→11:48:54.946Z;22 行清单不再进 toast(清单只在工作台内);guest 自绘错误条同句(z 100000,12px)亦只此一句。

### 第四期呈现层(phase4Presentation)·5

呈现层附带观察(不下结论):a) 点击「打开工作台」后到拒答态渲染前约 4.7s(11:46:11.3 iframe 挂载→11:46:16.1 页面换态)空态标题仍是页面默认英文「No chapter loaded」(11:46:12.633 与 11:46:15.034 两个检查点读到),这段是 loader 探测期(`GET /comfy/bridge/workbench` 404×8 后 200),拒答态本身已是中文;b) pre 之外仍有 1 句英文 dim 说明「The workbench shows this chapter's assets only, never saves chapter data to the browser, and saves edits through the app.」(pre 之外唯一非中文文本);c) 宿主 loading 遮罩闪现:open#1 59ms、open#2 2ms;d) sidecar ctx:openId wb-open-mx628b2o-1、openFailed.message 830 字、mediaUrls 0;`POST /comfy/bridge/workbench/context` 200×2。

## 第三期逐条读数(phase3Readings)

### 第三期逐条读数(phase3Readings)·1

总述:实例=自起装机版 pid 33196(19:42:28 起,仅 `--remote-debugging-port=9777`,无 REMOTE_DEBUGGING* 环境变量),guest 19:44:28 就绪;第四期量测窗 19:45:40→19:49:27;第三期 T1/T2/T3/R8 于 19:55→20:15 在同一次 guest 会话内量(performance.timeOrigin 恒 1796211855407,收尾读数 20:18:35 仍同);工作流 8 节点(script/scriptPlan/assets/storyboardTable/storyboard/remotionProduction/workbench/MarkdownNote)全绑 chapter-001。标「未量」的项=本机无样本或禁做,未硬凑。

### 第三期逐条读数(phase3Readings)·2

T1·AC-T1-1 铺满真表格——过(真实鼠标点节点「详情」):浮层 my-stage-detail「整章分镜表 · chapter-001」role=dialog、铺满态,面板 [24,24,1872,1002] 计算值 1872px×1002px == calc(100vw-48px)×calc(100vh-48px)(视口 1920×1050),body flush;16 个 th=镜号/场次/画面描述/视频描述/时长/景别/运镜/动作/朝向/空间关系/情绪/台词/旁白/音效/关联资产/绑定参考,19 行×16 格;窗格 clientW 1821 / scrollW 3848 / 最大 scrollLeft 2027,真实滚轮 deltaX 4000 → scrollLeft 2027.5(最右),末列「绑定参考」th rect [1778.8,88.8,84] 可见;逐列可达:第 1–15 列在 0≤scrollLeft≤2027 内整列可见,第 0 列(冻结列)按公式记 false 但以矩形直读为准——th0/td0 position:sticky;left:0(z 4/2),滚到最右后 rect 仍 [42,88.8,58,31.8]/[42,120.6,58,…],其余列 static;表头排序:真实点击「时长」th(871,104.7)→ aria-sort=ascending、渲染序 #08=7秒…#19=15秒 19 行单调,再点→descending 反序,scrollLeft 保持;点行(td[1] 真实点击)→ `.dt-split` grid「1032.09px 793.914px」gap 12px,右栏 [data-live="shot-pane"] 显示所选 #06(aria-selected=true, sb-chapter-001-006,左图 381.8px/右信息 347.1px),「◀ 返回整章表」真实点击→右栏移除、排序保持(descending);真实 ✕ 关层 overlays=[];timeOrigin 前后一致。

### 第三期逐条读数(phase3Readings)·3

T1·AC-T1-2 紧凑列表去截断——真机读数 过 / 样本面 未量:chapter-001 紧凑列表 19/19 行「画面首句」textContent === firstSentence(title)(前 4 行 firstLen==titleLen==21),`.main--wrap` white-space normal/overflow visible、scrollWidth<=clientWidth 19/19(无 ellipsis 生效),场次同断言 19/19,副行仍 nowrap+ellipsis(设计如此),is-more 标记与溢出一致;未量:量法里的「60 字样本×40 镜」「超长场景名样本」「超限回落态」(本机无该样本,机器例归施工员)。

### 第三期逐条读数(phase3Readings)·4

T1·AC-T1-3 取数面与降级——未量:整章一次取的请求计数未单独记录;「停引擎后打开表格=可读降级+清单模式可用」需停引擎,本役未做;远端态矩阵未验。

### 第三期逐条读数(phase3Readings)·5

T2·AC-T2-1 磁贴整幅+占位——过 / 两项未量:storyboard 节点磁贴网格 `grid-template-columns` 5 轨×134.2px(auto-fill minmax(112px,1fr)),19 磁贴 CSS aspect-ratio 16/9(实测比 1.778),19 张横幅图 object-fit contain、naturalWidth 完成,框 119×66 内渲染 117×66,整幅可见不裁左右 19/19(上下留边);有图磁贴含 `.ph` = 0/19;未量:竖幅(3:4)样本磁贴、无图磁贴含 `.ph`(本章 19 镜全有图全横幅,无样本);机器断言「有图磁贴无 .ph、无图磁贴有」在 node --test 内绿。

### 第三期逐条读数(phase3Readings)·6

T2·AC-T2-2 详情左图右信息——过:真实点击磁贴→「单镜详情 · chapter-001」铺满 1872px×1002px,`.dt-shot.dt-shot--media` grid「955.422px 868.578px」gap 14px,图列 rect [41,88,955.4,899.2] 在左、信息列 [1010,88,868.6,899.2] 在右;图列高 899 = 视图高 951 − 52(底部人审条),非严格等于 body 高(脚本严格判据记 false,如实报);img box 953.4×897.2、object-fit contain、max-width/max-height 均 none(320px 上限已退役),原图 2048×1152,画面渲染 953×536 保持原画幅;表格态左表右详情里的图列 382×1130(随右栏信息高度),图 contain 居中。

### 第三期逐条读数(phase3Readings)·7

T2·AC-T2-3 人审写路与仅本人点击——「仅本人点击」过(三证齐全,未代人审点通过);「通过/驳回→落库」真机 未量(禁点;且本章 19/19 已审无待审镜)。读码:画布侧写路唯一起点 `apps/backend/comfyui/my_nodes/web/stage-ui/detail.js:1084` onRootClick(绑定 `:1195` root.addEventListener("click"))→ `:1094-1095` act 取自 event.target.closest('[data-act]') → `:1134-1137` `if (act === "storyboard-review") void submitStoryboardReview(…)`;`submitStoryboardReview` 定义 `:881`,全文件 `submitStoryboardReview(` 恰 2 处(定义 1+调用 1),`postActionAwaitable("storyboard-review"` 全文件恰 1 处(`:907`);detail.js 内定时器仅 `:865` 的 sleep 助手,无 setInterval/requestAnimationFrame;宿主侧 `ComfyCanvasStudio.tsx:325` 映射 `"storyboard-review": [actions?.onStoryboardReview]`(该名在件内仅 2 处=类型声明 1+映射 1),`components/panels/studio/index.tsx:379` 钩体、`:401` 全文件唯一 `reviewStoryboardImage(` 调用(仓库源与引擎家在服位逐件 cmp 相同)。调用方白名单测试实跑:`cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.test.tsx` → 79 passed (79) exit=0;加 `-t "仅本人点击" --reporter=verbose` → 2 passed|77 skipped exit=0,两例=「调用方白名单:reviewStoryboardImage 引用面恒为既定清单 6 件,无第三处写调用」「宿主人审钩无轮询/定时/订阅触发路径:写入口只在钩体内调用一次,钩体零定时器」;`cd apps/backend/comfyui/my_nodes/web/stage-ui && node --test *.test.mjs` → tests 87 / pass 87 / fail 0 exit=0(含「T2 人审写路源码契约:动作唯一发起点=点击 handler」)。存盘不变:全程诊断 `storyboard-review` 派发 0、`POST /comfy/bridge/stage/review` 0、bridge-inbox 内 0 文件;写前副本(App 存盘时挪进 shard-trash/1796213406275 的三片 storyboards)对现盘逐镜比对:19 镜 imageReview(status/reasons/singleAppearancePassed 整体哈希)差异 0,现盘 19/19 approved。人审条门控真机读数(未点通过/驳回):初始两钮皆禁用→勾选「具名角色各只出现一次」(真实点击)→「通过」可用/「驳回」禁用→填原因→两钮皆可用;脚本想全选删除原因未成(Meta+A 未全选),关层销毁草稿、零提交。

### 第三期逐条读数(phase3Readings)·8

T2·AC-T2-4 指纹与契约不降格——部分过 / 真机落库指纹 未量 / 「零改动」有偏差:真机过=驳回须原因、通过须勾选的 UI 门控(上条);机器例实跑=`storyboard-image-review-gate.test.ts` 13/13 绿、`apps/backend/comfyui/my_nodes/tests/test_human_review_gate_queue.py` 1 passed(引擎 venv pytest,`-p no:cacheprovider`);未量=contentSha256 与存盘原图字节哈希一致(未提交);偏差:第三期五提交(7b426defc/620e16c5e/288b82b84/8a8220793/dfb248178)对两件硬门文件触及 0 行,`human-review-gate.js` 末次改动 11-26,但 `apps/frontend/lib/studio/storyboard-image-review-gate.ts`(+其测试)在第三期窗内被另一提交 ec7ede610(12-02 11:52,fix(studio): 图片人审硬门覆盖视频镜…)改动(.ts 23 增/8 删、测试 +23 行)——量法「零改动」相对 T2 起点严格说已不成立,是否豁免请主代理裁定。

### 第三期逐条读数(phase3Readings)·9

T2·AC-T2-5 人审态显示、未审一眼可辨——未量:本章 19 磁贴角标全为「已审」(data-approved=true 19/19,载荷 humanApproved true 19/19),无「待审」样本;「画布通过后≤10s 翻转」因禁点未量。任务书前提「19 镜未过人审」与装机实况(存盘 19/19 approved)不符。

### 第三期逐条读数(phase3Readings)·10

T2·AC-T2-6 对比迁入画布——过(零发出)/ 正向渲染 未量:真实点击「对比两帧」→新层 my-stage-compare「单镜对比 · 对比两帧」铺满 1872×1002、body flush、叠在详情层上(maskCount 2),宿主 `[role=dialog]` 0、timeOrigin 不变,内容「本镜只有 1 帧关键帧,没有可对比的第二帧(抽帧回灌后再比)」;「对比上一版」→「单镜对比 · 对比上一版」「本镜只有当前版视频,没有上一版可比」;全程诊断 `compare-frames`/`compare-video` 派发 0(宿主钩子零触达);未量=滑块对比/双视频正向渲染(探针 19 镜 keyframes 各 1、videoVersions 各 0,无配对数据;shot_detail 已带 keyframeUrls/videoVersions 字段);真实 ✕ 关层后 overlays=[]。

### 第三期逐条读数(phase3Readings)·11

T2·AC-T2-7 人审硬门零放松——机器例照跑 过 / 真机发车 未量:`test_human_review_gate_queue.py` 1 passed;画布审过的镜发车被硬门认可/未审镜仍拦的真机发车未做(禁代人审,本章无未审镜);App 面与画布面互认未量。

### 第三期逐条读数(phase3Readings)·12

T3·AC-T3-1 全文铺满文档视图——过:真实点 script 节点「全文」→层 my-stage-doc「剧本 · 全文」铺满 1872px×1002px,`.dc-doc` 成型 H1×1/BLOCKQUOTE×4/HR×4/P×28(rawMarkdownLeak=false,文档栏宽 686px=max-width 88ch 左对齐,浮层内滚动);scriptPlan「导演规划 · 全文」H1×1/H2×8/H3×5/TABLE×4/STRONG×45/CODE×1,rawMarkdownLeak=false;`view-doc`/`edit-doc` 桥动作派发 0;宿主 `[role=dialog]` 0、宿主视图文本不变(NodeDocViewer 零挂载);真实 ✕ 关层,timeOrigin 不变。

### 第三期逐条读数(phase3Readings)·13

T3·AC-T3-2 编辑保存与读回校验——script 落盘一致 过 / scriptPlan 拒绝回显 过 / 另两项 未量:三型编辑器预填均=载荷 docText=App 存盘最新原文(script 5337 字 sha16 cbfe76b7d3fe428e;scriptPlan 8444 字 7e576d028fb01f29;storyboardTable 23229 字 a1928a8b5ce2e718),标签「预填=App 存盘原文」,未改前保存钮禁用。script:末尾加一换行→真实点保存(12:10:04.906Z)→派发 12:10:05.777Z→存盘新条 work-1796213405779-0ppyp6(5338 字,sha 70babfc122fc6102 == 文本域)→状态「已保存,节点已回注一致」,节点 docText === T0+\n;退格复原→再保存(12:10:33.163Z→派发 12:10:35.775Z)→存盘新条 work-1796213435777-gfl14t(5337 字,sha cbfe76b7d3fe428e,与测前最新条字节同)→节点 docText === T0(精确回注时延因脚本谓词写错未捕获,只证 15×1s 窗内到位)。scriptPlan:全文替换为 32 字非规划文本→保存(12:07:30.691Z)→诊断 directorPlan.audit.first{source:canvas}+writeback.blocked{phase:manual_edit_audit},状态「保存被拒:导演规划结构不合格:缺少完整 <scriptPlan>… 包裹;正文过短 32/1000;中文有效字数过少 26/450;缺少固定二级标题…」,存盘零写(directorPlan 条数 5 不变);带脏✕→画布内确认条「有未保存的修改。」+放弃修改并关闭/保存并关闭/继续编辑(宿主 dialog 0)→放弃→关层。storyboardTable:输入一字→dirty/保存可用→退格→复原/保存复禁用→✕ 直接关(不保存)。未量:scriptPlan 通过样本保存落库(不覆盖用户真实规划)、storyboardTable 校验不过禁存(未尝试无效保存)。画布章跟随的全局最新 scriptDraft 仍为 chapter-001,未翻章。

### 第三期逐条读数(phase3Readings)·14

T3·AC-T3-3 零旁路与零持久化——过 / App 面回归 未量:暂存链=`POST /comfy/bridge/stage/doc` 200×3 + `GET …?saveId=` 200×3,宿主消费后吊销(bridge-inbox 现存 0 文件,仅余 `stage/`、`stage/stage-doc-save/` 两个空目录);存盘只经宿主既有三型保存管线写 IP/MA(2 条 scriptDraft 追加),无 App 之外写入;收尾对 AC13 窗后快照比对:Session Storage/remotion 两面/引擎六面零差异,webview localStorage 键级无新增(25→24 仅我置入的调试键移除),IndexedDB 仅 leveldb 簿记;未量=App 面编辑浮层行为回归(未开 App 侧编辑器)。

### 第三期逐条读数(phase3Readings)·15

R8(T4,dfb248178)画布内预看成片——未过:真实点击 remotionProduction 节点「打开预看成片」(12:15:00.8Z)→层 my-stage-final-video「预看成片 · chapter-001」铺满 [24,24,1872,1002],先「正在读取本章成片清单…」,+5.45s 翻为失败态「成片清单读取失败:成片清单暂存推送失败(HTTP 400)」,无 video、无「当前版/上一版」切换钮;宿主同时出 info toast 同句(存活至 +6.3s);无新增媒体桥 LISTEN 口(仍 17596/9777、17595/17600、17001);sidecar 日志 L3414 `POST /comfy/bridge/final-video` → 400,L3415 重推 → 200(失败态暂存),L3418 GET 200。根因(离线复现,用装机版校验器跑宿主形状载荷;线上那条 400 的响应体未抓读):宿主 `apps/frontend/electron/main/main-final-video.ts:176-181` statServable 返回 `mtimeMs: stat.mtimeMs`(浮点,实文件 1796175889398.1418),`:277` 以 `mtime: version.mtimeMs` 发出;装机 `bridge_actions.py:427-429` 要求 `isinstance(mtime, int)` → 装机版校验器对该载荷报「成片清单暂存件 version mtime 须为非负整数(毫秒时间戳)」,mtime 取整后通过。诊断:final-video-open 派发 1(itemId 6 @12:15:05.775Z)。视频播放/切换钮/版本清单正向路径全部未量(被 400 挡在清单读取前)。

### 第三期逐条读数(phase3Readings)·16

顺带观察(非本验收项,如实报):`apps/frontend/lib/comfyui/comfy/comfy-writeback-origin.test.ts` 在 HEAD 跑出 2/11 红,错误 `ReferenceError: myToast is not defined`(`theme.js:223` catch 路径调 myToast,`theme.js:91` 自 ui-feedback.js 引入;测试 vm 上下文未注入该名),用例「lets a standalone empty-target node explicitly bind…」「rejects a stale binding snapshot…」;该测试末次改动 11-26(759ab6c3e)、theme.js 末次改动 11-29 09:10(5a1e7e3ae),myToast 自 11-28 7d21949f6 引入,第三期/第四期六提交均未触及两件——按 git 证据为第三期之前即存在的红,成因未进一步定位。

## 回归(regression)

过(AC13①–⑤、AC-P4①②;量测窗 19:45:40→19:49:27,含两次开工作台、导出键真实点击、节点拖拽 19:48:30、两次关层):①不离开画布——guest performance.timeOrigin 1796211855407 在 base/open1+drag/closed1/closed2 四点恒定,webviewCount 1,宿主 epoch 标记 r15-1796211970995 关层后仍在(宿主未重载);②工作流同一份——graph.serialize sha16 67d44a562d3fd00e(raw=stripped,125168 B)四点恒定;③视口不动——ds {scale 0.273, offset [19,207]} 四点恒定;④零切换——engine.log `[MY开单]` 在基线行 379969 之后 0 条(末两条 11:44:18Z/11:44:20Z 在基线前),画布章未翻;⑤打开零写入——snap-before(19:45)对 snap-after(19:49):ipma.store、ipma.remotion、app.remotion-studio、Session Storage、IndexedDB、引擎六面(含 bridge-inbox)共 11 面零差异,webview Local Storage 文件级差异=leveldb 压缩噪声、键级 25=25 无增删改(窗外预先置入 1 个调试键,见 cleanup);AC-P4①不进 Studio 代理——app9.log 窗内 2 行,诊断关键字 Studio addJob/ensureSession/chapter-video/remotion-studio/Renderer process gone 均 0,LISTEN 仅主进程 17596+9777、sidecar 17595/17600、引擎 17001,无 Studio 代理口、无工作台媒体桥口;AC-P4②不进 Studio 界面——宿主视图文本恒「音频参考驱动 5 分镜视频生成 · 4/6 · 缺:分配角色音色」,宿主 [role=dialog] 0。

## 收摊核对(cleanup)

收摊核对:实例退出——自起 pid 33196 于 20:20:28.550Z 收 SIGTERM,20:20:29.761Z 退出(1.2s);实例树遗留子进程(sidecar 33256、引擎 34402、34403、42189)由我的退出脚本在应用退出 1.5s 后补 SIGTERM,全部退出,实例 5 口 9777/17001/17595/17596/17600 收摊时 0 listener;sidecar 日志末行「收到退出信号,收摊:放端口 → 停引擎 → 释放锁」后无收尾完成行、应用诊断无「image-gen 退出」行(补发 SIGTERM 可能截断了它自己的收摊尾段,如实记);存盘写锁 `.storage-write-lock.json` 不存在(无残留锁);Chrome for Testing(fanqie,pid 51242,9222)全程未动。端口/外来实例——20:26 复核:我的 9777 为 0;17595/17600/17001/17596/9333 上的监听属另一会话(rootfix-followup-1202,zcode 会话 9924d7cd…)20:22:08 自起的实例 pid 63796(带 9333 调试口)及其 sidecar 63990/引擎 64159、w5_gen.py 64404,非我所有、未碰。审计——`python3 -I -B apps/build/scripts/store_snapshot_guard.py audit` 五次:19:25 起实例前 一致 12404/12404;19:35 装机前 一致;19:40 装机后 一致;20:11 两次保存后 一致;20:26:43 收摊后 一致(登记 12404/盘上 12404/缺失 0/未登记 0;「应用在驾」指外来实例)。快照(三道锁)——写前 `20261202-194143-p3-1202-r15-pre`(copy,12409 件,逐件校验过;按「只留一份」替换了 20261202-192938-fix-1201-s16-final);写后 `20261202-202820-p3-1202-r15-post`(20:28:20→20:30:34,copy,12409 件,登记 12404/盘上 12404/缺失 0,校验过;替换了写前那份;meta 记「应用在驾」=外来实例)。动过 Mac 存盘(用户有 Win 副本,请安排 Mac→Win 推送)——全部为 App 内保存管线写入,我未外部直写:chapter-001 的 scriptDraft 条目 8→10(新增 work-1796213405779-0ppyp6[5338 字,多一末尾换行]与 work-1796213435777-gfl14t[5337 字,与测前最新条字节同]);App 同步改名 7 个分片(agent-work-data-001 3b26d354→e769b39f、entity-extractions-001 98ccc41d→bc5eed40、script-plans-001 3c20d12a→c50c7cad、storyboards-001/002/003 d3acb550→bfd4ca7e / 278b5f72→c52fe1ea / 6f443fac→bbffd83e)与根层 assets-versions-2b96d2f1→57712987,旧件在 `IP/MA/backups/store/shard-trash/1796213406275/` 与 `1796213435929/`(回收目录未清);核对:19 镜分镜按 id 全同、imageReview 19/19 approved 未变,script-plans/entity-extractions/assets-versions 结构同,manifest 随之更新;IP/MA git 工作区(只读查询)store/studio-workflow 下 8 D/8 ??/1 M 待用户的备份流提交(其中 core-71b2d718→core-d58a511e 的改名发生在 12-01 23:43,非本役)。引擎家——在服位 my-nodes 对装机包逐件 cmp 155 件全同(另 5 件旧 workbench 哈希包残留,未删);bridge-inbox 0 文件、余 2 个空目录(stage/、stage/stage-doc-save/);无 .my-nodes.* 临时残留。画布与脚手架——为让工作台节点按钮可点,在 guest localStorage 置过调试键 manying.workbench.debugOpen=1(19:45:26 置,20:18:52 移除,键数 24→25→24);第三期测试时把视口缩放到 0.9 看节点,收尾已设回 {0.273,19,207};图序列化:AC13 基线与拆键重渲后同为 67d44a562d3fd00e/125168 B(20:18 拆键重渲前一度 33497b6ed20d1d81/125168+16 B,未逐字节定性;刚进画布的早期读数 e0b9d078b4c647d3 与基线不同,属加载早期态)。仓库——HEAD dfb248178 未动,git status 与发车时逐行相同(5 M + 13 ?? 皆既有),未提交、未删任何文件;工作件全在 /tmp/p6-ac/(r15-* 前缀)与 .tmp/phase3-1202/logs/packaging-rerun-193621.log;p6 验收文档未改(§1–§13 一字未动,§14 未写——本役只返回读数);测试实跑未在仓内留下新文件。须知——我的实例在驾期间,另一会话的 w5_gen.py(pid 41600,19:50:26 起)接在我实例的 sidecar 17595 上发了两轮本地生图;20:20:28 我的实例退出时其第二轮(20:11:16 起)在采样中途被中断,该会话随后 20:22 自起实例重跑(未碰);另会话 fix-1201-s16 在 19:42 后写过 IP/MA(单镜预览/全片-正式候选 mp4 等),非本役。

## 一眼看结论(主会话归纳,非验收员原文)

| 项 | 态 |
| --- | --- |
| 装机重做 | 过(exit=0;哈希/签名/五串特征全核) |
| 第四期呈现层 ①导出键 ②空态标题 ③宿主 toast | 三条全过(③=收尾(c) `7630814a6` 的真机复量) |
| 回归 AC13①–⑤、AC-P4①② | 过 |
| AC13⑦ 遮罩闪屏 | 仍闪(open#1 59ms、open#2 2ms) |
| T1 AC-T1-1 / T1-2 | 过 / T1-3 未量 |
| T2 AC-T2-1 / T2-2 / T2-6(零发出) | 过;AC-T2-3 仅本人点击过(落库禁点未量);AC-T2-4 部分;AC-T2-5 未量(本章 19/19 已审,无待审样本);AC-T2-7 机器例过 |
| T3 AC-T3-1 / T3-3 | 过;AC-T3-2 script 落盘一致过、scriptPlan 拒绝回显过、另两项未量 |
| **R8 画布内预看成片** | **未过**——成片清单推送 HTTP 400:宿主 `main-final-video.ts` 发出的 version `mtime` 是浮点,sidecar 校验器(`bridge_actions.py:427-429`)要求整数;取整即过。视频播放/切换/版本清单正向路径全部未量 |
| 存盘 | 验收员经 App 保存管线写入 2 条 scriptDraft 历史条目(T3-2 测保存与复原,净内容不变);未外部直写;前后 audit 五次均一致;动过 Mac 存盘→Mac→Win 推送待安排 |
