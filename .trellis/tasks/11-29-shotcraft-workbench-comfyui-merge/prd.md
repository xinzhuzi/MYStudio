# 第四期:ShotCraft 动效工作台正式并入 ComfyUI

> **承接任务**:`archive/2026-11/11-28-stage-canvas-assets-branch-ui`(已归档,2026-11-29)。本任务只做它的**第四期(R12)**。全部用户原话、裁定记录(C14、C19–C24)、拷问过程、C17 接入验证报告、班长对照件、工作台逻辑梳理都在归档档,本档**不重抄**,只写本任务的边界与执行面。

## 背景(一句话)

分镜阶段的第一期与第二期已完成并双机装机(AC0–AC12、AC16–AC18 共 16/16 验收过);**第三期(分镜表/分镜图片/全文编辑/预看成片迁入画布,含人审迁入)未开工**——本档初稿误写成「前三期已完成」,1129 更正。第四期要把后期制作搬进 ComfyUI:把 Video ShotCraft 库里的「动效工作台」(剪映式多轨时间线,React,Apache-2.0)并入自研节点包,由 ComfyUI 提供页面,画布内打开;退役 App 壳上的自制「视频工作台」页与外部 `video-shotcraft` 插件,只留「Remotion + ComfyUI」两套。

## 用户裁定(摘要,全文见归档档 prd.md 裁定记录)

| # | 裁定 |
|---|---|
| C14 | 并入 ShotCraft 工作台到 ComfyUI 自研节点包,退役外部插件,只留 Remotion + ComfyUI |
| C19 | 默认走 ComfyUI 自己的工作台;Remotion Studio 不作默认、不作必经,但节点上留按钮 |
| C20 | 宣传片知识库(约 53MB)不并入;退役时整库备份封存 |
| C21 | 出片路线 (b):工作台只做编辑,翻译回章节工程,由现有章节合成出片(渲染/证据/质检不动) |
| C22 | **条件裁定「可行则改」**(归档档 `prd.md:304` 原文):浏览器内渲染(`@remotion/web-renderer`)若可行,导出改为工作台页面自己出片、不再经 App 的 Remotion 渲染链;成片文件仍交 App 落库并登记为该章成片;以 C17 第 ⑥ 项为准。**「可行」目前只有 Playwright Chromium 里的 640×360×90f 实渲与 1080p 能力探测**(C17 报告 §6),装机网页视图编码器、章级 1080p 全长速度与内存、与节点渲染器的画质一致性三项未测——本档初稿写成「可选通道(C17 已验可行)」不准确,1129 更正;落法见附 U4 |
| C8 连带 | 「Remotion Studio」按钮收进「更多」 |
| 用户令 | 打开工作台不卸载/覆盖/重载 ComfyUI;全程不离开 ComfyUI 页面 |

## Goal

第四期做完后,点「后期制作」节点在画布内打开并入的工作台,本章单镜视频/配音/字幕/音乐可在时间线上增删、拖动裁剪,导出成片入账;Remotion Studio 可一键进入但不是必经。**AC13/AC14/AC15(原文见下)全部通过。**〔1202 结案(乙):目标未全达——AC13 勾(带留注)、AC14/AC15 未过未勾,按(乙)收档;见文末「1202 结案」节〕

## 已有输入(全在归档档,开工前读)

- **详细设计**:归档档 `design.md`「第四期详细设计」(六阶段施工案 P1–P6 原稿)。本档下方「附」**不是原稿的全文搬入**,是 1129 独立评审后的**修订版**(裁定与 AC13–15 原文未动;施工面按评审查出的九条断点改写,改动处标〔评修〕);原稿在归档档 `design.md:169-215`,可逐条对照。
- **C17 接入验证报告**:归档档 `research/c17-report.md`——六点中五点过;导出未做(需正式并入),接线点已核实。
- **班长对照件**(交互范式四组,GPL 禁嫁接):归档档 `research/post-production-plugins.md` §10 + `research/refs/banzhang-workbench-1128.png`。
- **并入可行性实物核对**:同档 §9(ComfyUI 静态挂载、节点包同步机制、依赖差、导出现状)。
- **翻译器原型**:归档档 `research/c17-sandbox/c17-translate-probe.mjs`(路线 (b) 的原型)。**注意它的判据不够**:C17 §4 只比 9 个字段的子集,回译会丢 `trackId`、`source.evidence` 等——全字段比对有 258 处差异,唯一真样本还是 2026-07 的旧契约件(附 F3);所以 AC-P3 不能「照抄 C17 §4 判据」,判据已随改。沙盒依赖缓存已挪 `.tmp/c17-sandbox-node-modules-1129/`(盘上实名,连字符;内含 `workbench`、`webrender-probe`),需要时 `npm install` 或挪回。

## 范围内

P1 源码落位与构建 → P2 画布内打开 → P3 素材喂入与双向翻译 → P4 导出双通道 → P5 Studio 按钮+旧件退役 → P6 真机验收与收官。

## 范围外

- 第三期(分镜表/分镜图片/全文编辑/预看成片/人审迁入画布)与第五期(控件取舍)——各自候令立任务。**第三期未开工是本任务 U1 的前提**:自制 `WorkbenchTab` 页是人审等区块的唯一入口(附 F6),U1 未裁之前 P5b 不得开工。
- ComfyUI guest 缩放性能探针(新任务,不复活旧件)。
- 剪映工程导出(C18:本机未装剪映,暂不做)。

## Acceptance Criteria(逐字承接归档档 prd.md)

- [x] **AC13(R12·真机)** 打开并关闭后期制作工作台前后:ComfyUI 页面未重载(页面 `performance.timeOrigin` 前后一致)、当前工作流仍是同一份(节点数与各节点 `id`/`pos` 一致)、画布视口 `canvas.ds` 不变;全程不出现「另开画布 / 切换工作流 / 重载页面」动作,打开工作台不产生任何文件写入。**〔1202 结案(乙):按实况勾——附 P2 七条读数 ①②③④⑤⑥ 过(research §13.3,第六轮,六修包 asar 353478db…;⑤ 为语义面读数);⑦ 点验项 1「iframe 载入闪全屏『正在加载 ComfyUI 界面』遮罩」未过(会闪 66ms/28ms,成因 `ComfyCanvasStudio.tsx:229`,未修,如实留注);点验项 2 OffthreadVideo 与 ⑥「一次播放」子项产品路径未量(探针态量得,不冲抵)。1202 包(dfb248178)未复测七条,只做了装机重做与呈现两处复核(research §14)。详见「1202 结案」节〕**
- [ ] **AC14(R12·真机)** **默认路线**:从点开「后期制作」节点到成片导出完成,进的是并入的工作台,全程不打开 Remotion Studio、不离开 ComfyUI 页面;成片登记为该章成片,原有成片记录与质检结果可查。**〔1202 结案(乙):不勾——=AC-P4 按实况:①② 过;③ 未过,记「代码链路通、数据面候人审——chapter-001 19 镜 visualReview 全 pending,产品人审硬门拒入队;且存盘工程 rev 27 与任何新渲 slot 四重身份失配,属设计如此」(主会话结案时点读数;记账员 20:5x 只读复核=19 镜 visualReview 现已 approved×19[reviewer=human,13:12–19:27],但今日零入队、slot 仍 0/19、工程仍 rev 27,数据面未恢复,research §14.3);④ 记档(数据面不全绿)。见附 P4 四条注与 research §13.7/§13.8/§13.11、§14.3〕**
- [ ] **AC15(R12·真机)** 「后期制作」节点上有「Remotion Studio」按钮;点击后 Studio 打开且可按其现有方式编辑(默认在 ComfyUI 页面内打开);不点它时,任何步骤都不会自动进入 Studio。**〔1202 结案(乙):按第六轮读数——第六轮未量 AC15(research 全文无 AC15/AC-P5 量测读数,仅 §11.8 来源面观察一条),故不勾;AC15 按 U2=①在开发版量(装机版不携 Studio/bundler 运行时,F2),装机版按钮保留、点击给「仅开发版可用」提示;P5a 入口已入库(04d6792a4/28674c075),P5b 退役未执行(闸门依赖第三期 T2 过验,U1=①)。见附 P5 与「1202 结案」节〕**
- [ ] **AC-P1 构建**:判据=附 P1 的 AC-P1 四条(构建两跑产物逐文件哈希一致;产物在引擎 `/extensions/my-nodes/workbench/index.html` 可达——URL 根=WEB_DIRECTORY 即 `my_nodes/web/`,目录名 `web` 不进 URL(引擎 `server.py:1354` 挂载、`nodes.py:2299-2302`;初稿把段名误当 URL 段,1130 复核裁定更正);保留卡闭集与剔除项零残留的契约测试;`my_nodes/` 下零 `node_modules`)。
- [ ] **AC-P2 承载**=AC13 原文,读数按附 P2「AC-P2=AC13 原文,读数定死如下」七条量。**〔1201 第六轮实况(不勾):①–⑤ 过;⑥ 挂机探针过、「一次播放」子项产品路径未量(探针态量得,不冲抵);⑦ 遮罩点验「会闪(66ms/28ms,帧级实证)」未过、OffthreadVideo 产品路径未量(探针态量得)。见附 P2 七条注与 research §13.3/§13.4〕**〔1202 结案:维持不勾;顶层 AC13 按(乙)口径勾,二者并存不矛盾——顶层记「承载面成立并带留注结案」,本条记「七条逐项态」;见「1202 结案」节〕
- [ ] **AC-P3 翻译**:判据=附 P3 的 AC-P3 五条(**全字段**往返零差异,只豁免 `updatedAt`/`revision`;样本=C17 的 2026-07 件+一份现行契约样本;编辑用例、fail-closed、存盘竞争、零存盘写与工程体完整到达)。初稿「C17 §4 判据照抄成自动测试」会把有损翻译器判绿,作废(附 F3)。
- [ ] **AC-P4 导出**=AC14 原文,读数按附 P4「AC-P4=AC14 原文,读数定死」四条量;受 U3 闸门约束。**〔1201 第六轮实况(不勾):①② 过;③ 未过——产品路径断在第一跳(页面为素材缺失可读拒空态),前置门本体经探针 C 可读拒、不入队、不落盘,判属=数据面(0/19 证据字段、0/19 slot 输出;数据面重建 19 镜 `succeeded:0`),候用户裁;④ 记档(数据面不全绿)。见附 P4 四条注与 research §13.7/§13.8/§13.11〕**〔1202 结案:维持不勾;数据面现值与人审态变化见 research §14.3 与「1202 结案」节〕**
- [ ] **AC-P5 退役**=AC15 原文 + 退役清单逐件核对(没执行的退役项如实留空,不勾)。**退役边界待 U1 裁定**:自制 `WorkbenchTab` 页是人审等区块的唯一入口,第三期未开工前整页不能删(附 F6);`vsc:*` 配方与 `ATTRIBUTION-vsc.md` 留仓;profile 目录退役前先实核份数并备份到外接盘(初稿「两份」未实核到,盘上只见一份)。**〔1202 结案:不勾——AC15 本身未量(第六轮无读数);P5a 入口已入库(04d6792a4/28674c075),P5b 退役清单未执行(闸门 1–4 未齐),如实留空;U1 已于 1129 裁①,上文「待 U1 裁定」为初稿时态〕**

## 开工前置

- [x] 用户过审本 PRD + 下方详设(C6 逐期过审)。— 1129 用户裁定 U1–U5 全按建议,详设过门;逐阶段的独立评审仍按各阶段安排执行。
- [ ] 读全归档档 `design.md` §8.9 与「第四期详细设计」、`research/c17-report.md`、`research/post-production-plugins.md` §9–§10。
- [ ] 「一键生成所有视频」与「章流水线」编排逐行读清(P5 迁移旧页独有逻辑前)。

## 风险

| 风险 | 应对 |
|---|---|
| 并入后上游 video-shotcraft 不再自动跟进,5000 行归自己维护 | 用户已明确要这个交换;ATTRIBUTION 留源提交号 |
| 班长等第三方为 GPL,误嫁接污染仓库 | 只参照交互设计,代码禁嫁接(选型档 §10 红线) |
| 退役自制页会删 1493 行 `WorkbenchTab.tsx`,其独有逻辑(章节音频/配音/一键编排/人审)若漏迁即丢功能 | P5 前逐区块对账(归档档 `research/workbench-logic.md` §7 去处表) |
| ComfyUI 承载的 iframe 页面键盘快捷键与画布冲突(工作台有 S 分割、⌘D 复制) | P2 实弹点验。初稿「冲突则在工作台容器内拦断冒泡」做不到:iframe 内的按键不会冒泡到父文档,宿主侧拦不到(方向恰好相反——焦点在工作台里时画布快捷键本就不触发)。真正要点验的两件见附 P2「键盘」:焦点回到父页而浮层仍开着时 Delete、Ctrl+S 会不会改工作流;工作台内的 ⌘S、空格是否被页面自己 `preventDefault` |
| 存盘铁律:工作台时间线是章节数据 | 一律经桥 → App 写入;节点包零存盘写 |

---

## 附:详细设计(1129 独立评审修订版;承接归档档 design.md「第四期详细设计」)

## 第四期详细设计:ShotCraft 工作台正式并入施工(1129 主会话稿,同日独立评审修订;C6 过审件)

> 输入:§8.9 方向 + C17 验证报告(research/c17-report.md,五点过/导出需并入) + 班长交互参照(选型档 §10,GPL 只参照设计) + 用户全部裁定(C19–C22)。
> 目标:第四期做完后,后期制作默认在 ComfyUI 画布内的工作台上完成(AC13–AC15),外部 video-shotcraft 插件与 App 壳自制工作台页退役。
> **修订性质(1129 第四期详设独立评审)**:**裁定(C14、C19–C24,及 C8/C13/C16 的连带条款)与 AC13–AC15 原文一字未动**;改的是施工面——把评审查出的断点写实、把白名单闭合成真路径、把每条 AC 的量法定死。与归档稿不同处标〔评修〕;归档原稿在归档档 `design.md:169-215`,可逐条对照。
> **放行状态**:1129 21:45 **用户已裁 U1–U5,全按建议**(下表「未裁时的默认」列即裁定值)。U3、U1 两道闸门解除,P4、P5b 可按阶段推进;本详设视为过 C6 门。裁定逐条落在下方各阶段〔裁定〕行。

### F 评审定谳的事实(施工前必读;行号为本日工作树实读,命令与输出见评审回执)

- **F1 「现有渲染链」只有一个入队口,且被 video-use + HyperFrames gate 把守。** 章成片入队的唯一路径是 Studio 渲染队列桥的 `addJob → enqueueChapter`(`electron/rendering/plugins/remotion/studio/remotion-studio-start-options.ts:71-99`);`enqueueChapter` 第 5 步调 `evaluateVideoWorkflowChapterGate`,不过即拒(`electron/main/main-native-bridge.ts:134-143`);gate 要求本 revision 的 video-use artifact 为 `ready/accepted`、带用户确认 sidecar、且有 HyperFrames accepted/noop(`lib/studio/video-workflow/chapter-gate.ts:11-76`);渲染上下文只在 Studio 会话建立时写入(`electron/main/main-hosted-studio.ts:37-41,129-135`)。照原稿「桥→翻译回章节工程→现有渲染链」接,默认路线在 gate 处必被拒:C13 已裁 video-use 不作前提,工作台每次存盘又必然产生新 revision(更不会有该 revision 的 video-use artifact)。C17 §5 的「最小接法」没有写到这一层。
- **F2 装机包不带 Remotion Studio。** `@remotion/studio`、`studio-server`、`bundler` 在 devDependencies(`apps/package.json:130-133`);解析不到即抛「Remotion Studio 仅开发版可用(安装包不携带 Studio/bundler 运行时)」(`remotion-studio-start-options.ts:128-135`)。本会话解析装机 asar 头(`node /tmp/asar_remotion_check_1129.mjs "/Applications/漫影工作室.app/Contents/Resources/app.asar"`,装机=11-29 13:05 包):三件均 `ABSENT from installed asar`。AC15 按「真机=装机版」量,按钮点开必落在这句报错上。
- **F3 章节工程的真实契约比 C17 探针宽得多。** `EditingProjectV1` 的 clip 带 `trackId`、`source.evidence{storyboardId, outputVersion, remotionJobId, remotionEvidenceSha256, remotionInputHash, sourceFingerprint…}`、可选 `transform/fadeInUs/fadeOutUs/envelope/subtitle/stale`,工程带 `transitions/effects/proposals`、`sourceRunId`(`types/editing.ts:219-285,299-471,526-547`);现行渲染链逐镜校验 evidence 与 current slot 身份一致(`electron/main/main-chapter-projection.ts:195-255`),转场按 `fromClipId` 取(`:265-280`)。探针回译把这些全丢(`c17-sandbox/c17-translate-probe.mjs:86-98,104`),比对只列 9 个字段(`:117-146`)。本会话对探针的输入/输出两份件做全字段比对:差异 `258` 处(=`trackId`×129 + `source`×129),顶层 `sourceRunId` 亦丢,clip/track id 全部重生成;且唯一真样本是 2026-07-14 的 `videoCandidate` 旧契约件,现行链只认 `storyboardVideo`(`main-chapter-projection.ts:197-198`)。
- **F4 桥动作通道运不了工程体。** `note` 上限 2000 字且静默截断(`apps/backend/comfyui/bridge_actions.py:64,78`);kind 是闭集,新 kind 直接 400(`:24-54,73`);结果环按同一闭集过滤、message 截 200 字(`apps/backend/comfyui/bridge_sidepanel.py:29,52-72`);`postAction` 不返回结果(`my_nodes/web/bridge-action.js:89-118`);队列在内存、不落盘(`bridge_actions.py` 头注)。工作台工程 33KB/129 clip(C17 §3)。以上文件都不在原详设任何阶段的白名单。
- **F5 并入源码自带第二套存盘。** 工作台把整个工程自动保存进 `localStorage` 的单一全局键 `shotcraft-workbench-project-v1`(不分项目、不分章),载入时先恢复存档,无存档回落演示工程(`c17-sandbox/workbench/src/store.ts:17-29,43,333-345`);面板尺寸挂载即写(`src/App.tsx:17-26`);语言与主题预设也写本地(`src/i18n.ts:23,38`、`src/panels/ThemePanel.tsx:12,56`)。不改的后果:打开 B 章看到的是 A 章的时间线;章节数据在 App 之外多一份存盘,破「存盘只经 App」;空章显示演示工程。C17 报告与原详设都没提。
- **F6 自制旧页是八个区块的唯一入口,其中人审是全 App 唯一入口。** 逐区块见 P5b 表。人审写入口只此一处(`stores/studio/studio-store-types.ts:138`「图片级人审唯一写入口」,UI 调用点只在 `WorkbenchTab.tsx:81-84,866-872`),桥的 kind 闭集里没有审核动作,而 1125 硬门按全章人审拦队列(`my_nodes/web/human-review-gate.js:5-10`)。承接人审迁入画布的第三期未开工:归档 `task.json` notes 的「16/16」是第一期+第二期(AC0–AC12、AC16–AC18)。
- **F7 宿主有「画布自动复活」探针。** 每 20s 向 guest 发 `1+1`,8s 超时,连续 3 次就换 key 重建 webview=整页重载(`components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx:463-485`);同源 iframe 与 guest 同进程。重操作(长片解码、浏览器内渲染)拖住主线程就会触发,直接破 AC13 并丢未存改动。
- **F8 节点包同步不排除 `node_modules`,仓库 `.gitignore` 忽略 `dist`。** `sync_my_nodes` 只排除 `tests`、`__pycache__`、`*.pyc`,整目录硬拷进引擎家(`apps/backend/comfyui/plugin_manager.py:1732-1733,1754`),启动前逐文件 md5 比漂移(`:1812-1836`);`.gitignore:10-11` 含 `node_modules`、`dist`。在 `my_nodes/workbench/` 里装依赖等于把整棵依赖树拷进引擎家;产物目录若叫 `dist` 会被忽略、进不了库。
- **F9 素材地址没有现成落点,但仓内有可用机制。** 媒体卡用 `staticFile()` 包地址(`c17-sandbox/workbench/src/cards/media-cards.tsx:2,20,59,92`),4.0.534 对 http(s)/绝对路径直接抛错(C17 §7-3);静态挂载拒包外符号链接,把真媒体拷进包里不可行(C17 §7-2)。仓内 `MediaBridgeServer` = 回环地址 + 每会话 256 位令牌 + 资产白名单 + `Access-Control-Allow-Origin: *` + Range(`electron/rendering/plugins/remotion/media-bridge/media-bridge-server.ts:10-11,130,160,198-218`),但今天只在 Studio 会话里建(`main-hosted-studio.ts:110-114`)。

### 待用户裁定点(过 C6 门先答;对应阶段在裁定前不开工)

> **1129 用户裁定:U1–U5 全按建议。** U1=①(本任务只退役外部插件与旧页第 8 区块 Studio 交接段,整页退役顺延到第三期人审落地之后);U2=①(AC15 在开发版量,装机版按钮保留、点击给「仅开发版可用」提示);U3=豁免(工作台出片豁免 video-use/HyperFrames gate,以 P4 的「前置清单」替代);U4=通道 b 为默认,C22 通道独立提交、开关默认关;U5=源码包放 `my_nodes/` 之外(默认 `apps/workbench-shotcraft/`),`my_nodes/web/workbench/` 只收构建产物。

| # | 要裁的事 | 为什么评审员不能替裁 | 未裁时的默认 |
|---|---|---|---|
| U1 | **旧页退役的边界。** 人审迁入画布的第三期未开工,这期间 `WorkbenchTab` 整页不能删。可选:①本任务只退役外部插件与旧页第 8 区块(Studio 交接段),整页退役顺延到第三期人审落地之后;②把人审迁入画布并入本任务(扩范围,需新增审核桥动作——C11);③先做第三期,再做第四期 P5b | C11/C24 把人审与音频入口的去处裁给了第三期或「第四期出详设」,没裁依赖顺序;删错=产线死锁(F6) | ① |
| U2 | **AC15 在哪台包上量。** 装机版无 Studio(F2)。可选:①AC15 改在开发版量;装机版按钮保留,点击给出与今天一致的「仅开发版可用」提示;②把 `@remotion/studio` 与 bundler 运行时打进安装包(推翻「安装包守卫禁止 bundler 全家桶入包」,包体与启动成本另估);③暂不做按钮(与 C19「节点上留按钮」相抵) | 改验收的量面、推翻既有打包口径,都不是设计权限 | ① |
| U3 | **工作台出片是否豁免 video-use/HyperFrames gate。** gate 是 2026-08 的明文门禁(`docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md:7`),C13 只裁了「不作为打开后续步骤的前提」 | 豁免=改一条正式门禁;不豁免=AC14 量不出(F1) | P4 停在此处上报,不开工 |
| U4 | **C22 的落法。** 归档原文是条件裁定「可行则改」(归档 `prd.md:304`),本 PRD 摘要写成「可选通道」「C17 已验可行」。C17 ⑥ 只在 Playwright Chromium 实测到 640×360×90f 与 1080p 能力探测(`research/c17-report.md:133-144`),装机网页视图编码器、1080p 全长速度与内存、与节点渲染器的画质一致性都未测 | 「可行」要以 C17 ⑥ 为准,而 ⑥ 自列三项未测;改默认还意味着成片不再过证据与质检链 | 通道 b 为默认;C22 通道做出来但开关默认关 |
| U5 | **源码包落位。** 归档稿写 `apps/backend/comfyui/my_nodes/workbench/`;按 F8,评审建议带依赖的源码包放 `my_nodes/` 之外,`my_nodes/web/workbench/` 只收构建产物 | 改了用户看过的白名单路径 | 放 `my_nodes/` 之外 |

### P0 约束(全程有效)
- 三道数据铁律:存盘只经 App 写;IP/MA 主从;外接盘守卫。
- 白名单纪律;提交恒按路径;他会话暂存件绝不吸走;禁 push(候令)。
- 每阶段机器门:detail 契约 + typecheck + test:workflow + 布局不动点 + my_nodes 域(改动涉及时)。
- 同一思路两击停;真机步骤查空闲(≥120s)再动。
- 〔评修〕仓规照跑:动手前对在役符号做 gitnexus impact(至少 `postAction`、`consumeComfyBridgeActions`、`nativeStudioQueueBridge`、`sync_my_nodes`、`handleStageChange`),提交前 detect-changes。
- 〔评修〕并入版工作台三条铁律,各配契约测试:
  1. **章节数据零浏览器持久化。** 工程不写 `localStorage`、`sessionStorage`、`IndexedDB`;`localStorage` 写入点白名单只许 UI 偏好键(面板尺寸、语言、主题预设)。
  2. **无数据不开演示。** 没有本章上下文时显示空态与说明,不回落演示工程;禁用本地文件拖入/导入(`src/dnd.ts`)与外部素材库,素材只来自本章素材白名单。
  3. **不可译不静默丢。** 翻译器承载不了的编辑,页面禁用或存盘时明确拒绝,绝不丢弃后照存。
- 〔评修〕过桥纪律:页面侧一律走 `bridgeFetch`(令牌双读、401/403 作废重取,`my_nodes/web/bridge-action.js:44-56`),不裸 `fetch`;工程体不走 `note`(F4)。
- 〔评修〕新增桥 kind 四个(名字施工定,语义如下):`workbench-open`(P3)、`workbench-save`(P3)、`workbench-export`(P4)、`workbench-open-studio`(P5a)。每个都进 `ALLOWED_KINDS` 并带测试;save/export 沿用「同 kind 未消费则以最新为准」的既有去重语义。

### 阶段划分(六阶段,每阶段独立提交、独立可回退)

**P1 源码落位与构建(纯增量)**
- 白名单(闭合):源码包目录(U5 裁定;默认 `apps/workbench-shotcraft/`,含 `src/`、`package.json`、LICENSE、`ATTRIBUTION-workbench.md`)、`apps/backend/comfyui/my_nodes/web/workbench/`(只收构建产物,入库)、`apps/package.json`(脚本)、`apps/pnpm-workspace.yaml`、`apps/pnpm-lock.yaml`、`apps/build/packaging/build-mac.sh`、`install-and-smoke.mjs`、`verify-installed.mjs`(特征串核对)、新增契约测试件。
- 做法:
  - 源=`~/Library/Application Support/漫影工作室/video-shotcraft-profile/content/workbench`;出处记该目录 `profile.json` 的 `sourceCommit`(现为 `5ddbf521038b0a7accfb6dc1e0a9eb29c67277ab`);随带 `content/LICENSE`(Apache-2.0)。页面标题与可见文案不出现 ShotCraft/video-shotcraft 字样(C16),出处只留声明文件——沙盒件 `index.html` 的标题「ShotCraft Workbench · Motion Workbench」要换。
  - 沿用 C17 沙盒已验配置(对齐 Remotion 4.0.534 与 React 19.3.0、`vite` 的 `base:"./"`、`index.html` 注入 `window.remotion_staticBase`);remotion 系版本必须等于仓库钉版,过 `npm run remotion:versions`。
  - 〔评修〕剔除清单改成**保留卡闭集**:翻译器会产出的卡只有 `video-clip`、`audio-clip`、`inkpress-caption`。其中 `inkpress-caption` 是字幕卡(`src/cards/inkpress/caption-strip.tsx:61`),C17 ③④ 实测用它承载字幕。其余卡(inkpress 另三张、背景卡、成片单元卡、演示工程、动效卡库与四个生成件桩、宣传片模板)剔除。**不得按原稿「宣传片模板不进包」把 `cards/inkpress` 整目录删掉**——那会连字幕卡一起删。
  - 〔评修〕构建产物落 `my_nodes/web/workbench/`(`index.html` 加 `assets/`),**入库,不 gitignore**。原稿「gitignore 产物」与「推荐入库」写在同一句里互相矛盾,取入库;产物目录不得叫 `dist`(F8)。
  - 〔评修〕`my_nodes/` 下禁出现 `node_modules`(契约测试 + 构建脚本前置断言);依赖只装在源码包目录。
- AC-P1(可量):
  - [ ] 构建两跑,产物逐文件 sha256 一致;命令与哈希表落任务档 `research/`。
  - [ ] 产物在引擎 `/extensions/my-nodes/workbench/index.html` 可达(引擎家实测,HTTP 200 且含特征串;地址更正同上,1130 复核裁定)。
  - [ ] 契约测试:保留卡闭集;剔除项零残留;P0 三条铁律的源码断言(`store.ts` 不再读/写工程到 `localStorage`、无演示工程回落、`dnd.ts` 不进包)。
  - [ ] `my_nodes/` 下零 `node_modules`;`sync_my_nodes` 之后引擎家 `custom_nodes/my-nodes/` 下零 `node_modules`。

**P2 画布内打开(AC13 的腿)**
- 白名单(闭合):`apps/backend/comfyui/my_nodes/web/stage-node.js`、`web/workbench-loader.js`(新)与 `web/workbench-loader.test.mjs`(新)、`web/stage-ui/overlay.js`、`web/stage-ui/workbench.js`、`web/stage-ui/detail.test.mjs`;C16 改名件——`apps/backend/comfyui/workflows/0_分镜/分镜工作流.json`、`apps/backend/comfyui/my_nodes/nodes/my_stage.py`、`apps/frontend/components/panels/studio/workflow-node-model-node-builders.ts`、`apps/frontend/components/panels/studio/workflow-stage/workflow-tabs.ts`,以及钉标题的测试件(动手前 grep「视频工作台」现数);宿主载荷——`apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts`、`apps/frontend/components/panels/comfyui/comfy-canvas/stage-payload-map.ts` 及其测试。
- 做法:
  - 〔评修〕**新增入口,不替换在役入口**:「后期制作」节点加常驻主操作「打开工作台」;原「详情→轨道概览」保留,去留随 P5b 一并处置。原稿「P5 退役前每一步都是纯增量」对 P2 不成立(`stage-node.js:274` 的 `workbench:"详情"` 是在役行为),故改为并列。
  - 〔评修〕**C16 改名在本阶段落地。** 原稿没给改名排期,而 AC13–AC15 都以「后期制作」节点为名;现名仍是「视频工作台」(`分镜工作流.json:323,329`、`workflow-node-model-node-builders.ts:237`、`workflow-tabs.ts:18`、`stage-ui/workbench.js:15`、`nodes/my_stage.py:7`)。模板是共享真源:动手前过 `preflight_gate`,收官跑 `test:workflow` 与布局不动点,图幅与读数不得变。
  - 〔评修〕**C23 平台开关。** 宿主载荷带 `workbenchAvailable`,按「已验平台 × 已验引擎态」给值。装机默认只有 P6 验过的那一格为真,其余(Windows、远端引擎态)为假——节点显示「本机暂未开放」且按钮不可点;载荷缺席按不可用处理。P2–P4 自验阶段用显式的调试开关在本机放开,该开关不进装机默认值。
  - 承载:在 `stage-ui/overlay.js` 的壳里挂同源 `<iframe>`(相对地址 `/extensions/my-nodes/workbench/index.html`,带 project/episode 参数;1130 复核裁定更正,原稿多一段 `web/`,P2 施工已按更正地址落地),默认铺满态;iframe 层 body 零内边距、宽高撑满;关闭=拆层并移除 iframe。**删去原稿「iframe 宽锁同款防御(installWidgetWidthGuard 照抄)」**:`installWidgetWidthGuard`(`stage-node.js:463-474`)守的是节点 DOMWidget 的 `width` 属性,浮层根挂在 `document.body`(`overlay.js:172`),不是 widget,照抄没有对象。
  - 〔评修〕**脏数据守卫。** 工作台是可编辑面;壳的三种关闭途径(✕、Esc、点遮罩,`overlay.js:162-171`)在页面报「有未存改动」时不得直接拆层,先经 postMessage 让页面存盘或让用户确认放弃。
  - 〔评修〕**键盘。** iframe 内的按键不会冒泡到父文档,所以冲突方向与原稿相反:焦点在工作台里时,画布快捷键本就不会触发,也不存在「在工作台容器内拦断冒泡」的做法(父页拦不到 iframe 内的事件)。要点验的是两件:焦点回到父页而浮层仍开着时,Delete、Ctrl+S 这类画布快捷键会不会改工作流;工作台内的 ⌘S、空格是否被页面自己 `preventDefault`。
  - 打开零写入:本阶段只载页面,不建会话、不写任何文件。
- AC-P2=AC13 原文,读数定死如下(**1201 第六轮勾选态**;读数见 `research/p6-installed-acceptance-1130.md` §13.3/§13.4,前几轮读数见 §5/§8.1/§9.2/§11/§12):
  - [x] 页面未重载:`performance.timeOrigin` 在打开前、打开后、关闭后三次相等;宿主 `webviewEpoch` 不变。——过(§5.①;第三轮五点恒 1796094900363.8,§9.2;第六轮五点实读[23:45:40 基线/23:51:13 开态拖后/23:51:23 关后/23:57:08 关后/23:57:44 收窗]恒 1796139808308.5,宿主 webview 元素 epoch 标记 `r14-1796139994187` 开态/拖后/两次关后/收窗恒在,webview 元素数恒 1,§13.3①)。
  - [x] 工作流同一份:`app.graph._nodes` 的 `id` 序列与各节点 `pos`、`size` 逐一相等;`app.graph.serialize()` 去时间戳后字节相等。——过(§5.②;第三轮 serialize sha 恒 3dd3795840b36722,§9.2;第六轮 serialize sha16 8a4a1dea2fec44a0[raw=stripped,84840B]五点相等,8 节点 id/key/pos/size/ep/proj/`_` 标记逐一与基线相等,§13.3②)。
  - [x] 视口不变:`canvas.ds` 的 `scale`、`offset` 相等。——过(§5.③;第六轮 ds {scale 0.2553191489361702, offset [900,1071]} 五点相等,§13.3③)。
  - [x] 无「另开画布/切换工作流/重载」:宿主 `openStageWorkflowIntoCanvas` 与 `openShotVideoWorkflowIntoCanvas` 零调用,引擎 `userdata` 工作流目录零写入。——过(§5.④;第三轮 serialize 恒定、引擎六面零写入,§9.5/§9.6。第六轮 §13.3④,量测窗内成立:引擎日志 `[MY开单]`[宿主 openStageWorkflow 真迹]末两条 15:43:30.415Z/15:43:32.472Z 均在基线之前、基线之后 0 条,serialize 恒定,引擎 `user/default/workflows` 面零差。**如实更正**:diagnostics 对该动作不记名——本实例 diagnostics 0 命中但引擎日志里它跑了 4 次,前几轮拿 diagnostics 0 命中当本条证据不充分,以引擎日志为准。窗外另记:基线前点「返回节点图」[23:43:15]后 guest 整页重载一次[timeOrigin 1796139531839.8→1796139808308.5,同刻 app8.log 3 条 mojo WidgetHost rejected],成因未定谳,不计入 AC13 量测窗,§13.0)。
  - [x] **「不产生任何文件写入」的量程**(原稿未定):对三面做打开前后的快照比对(相对路径、size、mtime),要求零新增、零修改。①引擎家 `custom_nodes/my-nodes/`、`user/default/workflows/`、`input/`、`output/`、`temp/`;②App 数据目录与 IP/MA 的章节数据面:`_p/<projectId>/editing`、`remotion/`、`remotion-studio/`、`<comfyui-home>/bridge-inbox/`;③webview 分区的 `Local Storage/`、`Session Storage/`、`IndexedDB/`。HTTP 磁盘缓存不在量程内——任何页面载入都会写缓存,AC13 的意图是不写工程、工作流与存盘。——过(§5.⑤/§8.5/§9.6:第三轮 11 面零差;webview Local Storage 仅 leveldb 文件级 1 条差、键级 25=25 零新增;IP/MA store 仅锁文件 mtime。第六轮 §13.3⑤[语义面]:snap-before 23:45:41 vs snap-after 23:57:45,12 面 40311→40308 条,窗=两开→导出点击→拖动→探针态播放→两关→探针 C→调试键移除;**10 面零新增零修改零删除**[ipma.remotion 523、引擎六面含 bridge-inbox 0、App remotion-studio 2、Session Storage 10、IndexedDB 71];ipma.store 仅 `.storage-write-lock.json` mtime 变[size 恒 64],内容文件零差;webview Local Storage 文件级 leveldb 压实轮换[3 增/6 删/3 改],键级 25→24、少的正是本役移除的调试键,无新增键、无工作台面板键、无 `shotcraft-workbench-project-v1`。另记:量测窗内 `IP/MA/exports/chapter-001/单镜预览/` 出现他会话在途写入 1 件[非本役、非工作台所为;12 面清单不含 IP/MA/exports],§13.10)。
  - [ ] **自动复活探针不触发**(F7):工作台打开后挂机 70s 以上(三轮),其间做一次拖动与一次播放;`webviewEpoch` 不变,宿主日志无 guest 死亡计数。——〔1201 第六轮实况:**挂机探针过**(层连续开 4 分 47 秒[23:46:34→23:51:21]+5 分 33 秒[23:51:33→23:57:06],合计 10 分 19 秒;其间真实鼠标拖动一次[23:51:10,(1500,760)→(1556,792),命中 iframe 内 `DIV.empty-state` 空白处],拖后 timeOrigin/宿主 webview epoch 标记/serialize sha/`canvas.ds` 四项恒定、加载遮罩 false、guest 未被重建,§13.3⑥;research 口径计为「过(播放子项产品路径未量)」=六过之一;第三轮读数=首开挂机 11 分 41 秒含一次拖动,§9.2);**「一次播放」子项产品路径仍未量**(页面为素材缺失可读拒空态,hasTimeline=0、clip=0、无播放键)——**探针态量得**(验收员按产品同形态构造上下文直投 iframe+自起只读代用素材服务,**非产品路径**:真实鼠标点 `.btn-play` 23:54:43.934→29 次采样时间码单调 00:00.00→00:11.24、播放键全程 ⏸、播放头 140→848px,暂停后「00:12.09 / 03:13.03」,§13.4),探针态读数不冲抵产品路径的「未量」——按「没量不勾」留空,待数据面恢复、产品路径带工程打开后补量〕
  - [ ] 点验项(评审未验,如实记):iframe 载入会不会触发宿主的 `did-start-loading` 而闪出全屏「正在加载 ComfyUI 界面」遮罩(`ComfyCanvasStudio.tsx:180`);Remotion `OffthreadVideo` 在同源 iframe 内的播放(C17 ③ 是在顶层页测的)。——〔1201 第六轮实况:点验项 1 **会闪——未过**(第三轮已更正 §5.⑦「不闪」,§9.2;第四、五轮亦未过,§11.3/§12.5;第六轮两次开帧级实证:开#1 宿主 DOM 无间隔轮询 177721 次/命中 365 次,窗 t+93→+159ms[**66ms**],逐帧 idx 11–14[+133→+162ms,连续 4 帧]整面「正在加载 ComfyUI 界面…」可见;重开#2 182407/173,窗 t+87→+115ms[**28ms**],idx 11[+124ms]整面可见),成因=宿主 webview `did-start-loading` 即 `setWebviewLoading(true)`(`ComfyCanvasStudio.tsx:229`,本包未改;该文件工作区有他会话未提交改动,**他会话在途件,验收役只读不修**);承载面不受影响(timeOrigin/epoch 不变);修复面=工作台打开期间忽略子帧 loading,或接受并记档(§9.7/§13.11 B)。点验项 2 OffthreadVideo **产品路径未量**(页面空态媒体元素 0),**探针态量得**(非产品路径:`<Player>` 预览态 OffthreadVideo 渲染为原生 `<video>`,播放前 src=…/s01.mp4#t=0、readyState 4、1344×768、duration 10.13、`error` null;暂停后 src=…/s08.mp4#t=0,9[时间线 10s 换镜]、readyState 4、`error` null;播放期取流 206×2[播放点击后 35ms 与 10.1s 换镜点],预览截图 5 张相邻变化像素比 15.4%/21.1%/30.7%/38.5% 无黑屏;音频未覆盖,§13.4),不冲抵产品路径的「未量」。读数 §13.3⑦/§13.4〕

**P3 素材喂入与章节工程双向翻译**
- 白名单(闭合):
  - 〔1130 阶段评审补正·带标注〕**工作台页面半边**(`apps/workbench-shotcraft/` 源码包 5 件:`src/App.tsx`(上下文载入前向翻译+脏状态+空态)、`src/bridge.ts`(postMessage 页面桥,零 fetch)、`src/cards/media-cards.tsx`(mediaSrc 改址 9 行,不含 C22 的 @remotion/media 替换)、`src/panels/LibraryPanel.tsx`(本章素材点击上轨)、`src/styles.css`(新卡样式))**与构建产物 4 件**(`apps/backend/comfyui/my_nodes/web/workbench/` 下 assets/index-BZWeP0om.mjs、assets/index-BiHxIYHk.css、index.html 及被替换的旧 bundle)——白名单原稿漏写,而做法 :159(页面轮询 GET)/:164(媒体卡改址)/:165(页面 POST project)/:169(白名单素材上轨)均为 P3 必做项且只落在页面半边;照 P1 承载地址更正先例带标注补正入库。页面侧仍守 P0:零裸 fetch、工程体不经 note、零浏览器持久化新增写面。
  - 节点包:`apps/backend/comfyui/my_nodes/web/workbench-loader.js`、`web/bridge-action.js`(只许新增可等待的提交函数,既有 `postAction` 行为不变)及其测试 `apps/frontend/lib/comfyui/comfy/comfy-action-origin.test.ts`。
  - sidecar:`apps/backend/comfyui/bridge_actions.py`、`apps/backend/comfyui/bridge_sidepanel.py`、`apps/backend/image_gen/server.py`(新增暂存与取数路由)、`apps/backend/comfyui/tests/test_bridge_actions.py`、`test_bridge_sidepanel.py`、`apps/backend/tests/test_image_gen_server.py`。
  - 宿主:翻译器新模块 `apps/frontend/lib/studio/workbench-chapter/`(前向、回译、保真比对、编辑用例,带测试);`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx` 及测试;`apps/frontend/lib/comfyui/comfy/comfy-sidecar-bridge.ts`、`comfy-bridge-action-consumer.ts` 及测试;`apps/frontend/components/panels/studio/index.tsx`(sidebarActions 新钩);主进程 `apps/frontend/electron/main/` 下的 Studio 宿主件与新工作台件、`main.ts`;IPC、preload、`apps/frontend/types/electron.d.ts`。
- 做法:
  - 〔评修〕**上下文怎么来**(原稿只写「由桥取本章素材清单」):打开=`workbench-open` 动作,经动作队列到宿主;宿主现算上下文并推到 sidecar 暂存;页面轮询 `GET /comfy/bridge/workbench` 取(路由名施工定)。上下文=`{originProjectId, originEpisodeId, baseRevision, chapterProject, chapterAudio, mediaUrls, updatedAt}`。
    - `chapterProject`(即 `EditingProjectV1`):读存盘里本章的当前工程。没有就在内存里经 `buildChapterEditingProject`(`apps/frontend/lib/studio/editing/chapter-editing-pipeline.ts:44`;今天唯一调用方是旧页的 `useEditingWorkbenchActions.ts:5`)建初始稿,**不落盘**——首次存盘才写成 revision 1,否则「打开零写入」不成立。开工第一步读清 `runAutoEditingDraft` 有没有付费或长耗时步骤,结论落任务档。
    - `mediaUrls`:主进程给工作台单开一个 `MediaBridgeServer` 会话(F9),资产白名单=本章 current slot 输出、配音、BGM 与环境声;关工作台即吊销。
    - `chapterAudio`:章 manifest 的 `sharedAudioBindings`(见下「存盘对象」)。
  - 〔评修〕**前向只走一条路。** 归档 §8.9.3 写的「前向走它自带的 `buildProjectFromManifest`」不取:那条路依赖外部成片工程的清单链接(`proj`,并入后恒为桩,`c17-sandbox/workbench/src/store.ts:39-42`),而且与 C17 ④ 验证的不是同一条前向路径。前向统一为 `EditingProjectV1` → 工作台工程(探针口径补全),这样打开、存盘、再打开面对的都是存盘里同一个对象。
  - 〔评修〕**媒体卡改址。** 并入版媒体卡不再写 `staticFile(file)`,改经 `mediaSrc(file)`:绝对 http(s) 地址原样返回,相对路径才走 `staticFile`。这是 P3 的必做项,与 C22 无关(C17 §7-3)。
  - 〔评修〕**工程体怎么过桥**(F4):页面 `POST /comfy/bridge/workbench/project`(JSON 体,上限 2 MiB,超限回 413,**绝不截断**)→ sidecar 原子落盘暂存到 `<comfyui-home>/bridge-inbox/workbench/<saveId>.json`(照 `bridge_inbox.py` 的 `_write_atomic`)→ 返回 `saveId` → 页面发 `workbench-save` 动作,`note=saveId`。宿主按 `saveId` 取件,并校验件内的项目/章与动作的一致。
  - 〔评修〕**存盘=追加修订版,不覆盖。** 主进程经文件互斥锁写 `_p/<projectId>/editing`(与 `persistStudioEditingRevision` 同纪律,`electron/main/main-hosted-studio.ts:67-99`):新工程 `revision = baseRevision + 1`;基线不等于存盘当前值即拒(冲突,页面提示重开);写后广播 `editingUpdated`,并关闭 Studio 会话(旧页改完音频后的同惯例,`WorkbenchTab.tsx:272,808`)。
  - 〔评修〕**存盘对象不止一个**(原稿只写「章节工程」)。BGM、环境声及其起点、时长、音量、淡入淡出、闪避参数不在 `EditingProjectV1` 里,在 `RemotionChapterManifestV2.sharedAudioBindings`(`WorkbenchTab.tsx:237-276,1240-1325`;渲染前必读,`main-native-bridge.ts:119-121`)。音乐轨有改动时,回译写 manifest,走既有 `remotionChapterManifest.write`(`expectedRevision` 乐观锁加指纹重算)。音效与配音已烘进各镜 MP4,不是章级轨:本任务只读展示,不承诺在时间线上新增或拖动音效。
  - 〔评修〕**翻译器保真规则**(F3):没动过的 clip 与 track 的 `id` 原样带回;`trackId`、`source.evidence`、`transform`、`fadeInUs/fadeOutUs`、`envelope`、`subtitle`、`stale`、`transitions`、`effects`、`proposals`、`renderSettings`、`sourceRunId` 逐字保留;引用了被删 clip 的转场与特效随之剔除,并在存盘回执里计数告知;没动过的 clip 的 us 值逐一相等,不因帧取整漂移。C17 §4 的两处必改(轨序换轴、字幕镜的 volume/muted)照旧。
  - 〔评修〕**可译编辑闭集**(与 PRD Goal 的「增删、拖动裁剪」对齐):镜头、字幕、配音、音乐 clip 的移动、裁剪、删除;从本章素材白名单新增 clip;音量与静音。其余编辑(变换、透明度、变速、换卡、增删轨)按 P0 第 3 条禁用。
  - 〔评修〕**C21 的回退条款仍然有效**:保真用例在现行契约样本上做不过,就是翻译不成立,按 C21「回路线 (a) 并报用户」,停手上报,不进 P4。
- AC-P3(可量。原稿「C17 §4 判据照抄」不够,理由见 F3):
  - [ ] 全字段往返零差异:深比对,只豁免 `updatedAt` 与 `revision`。样本两份——C17 的 2026-07 件(回归),加一份**现行契约**样本(按 `lib/studio/video-workflow/editing-project-projection.ts` 的现行口径构造或取自真机章节;`storyboardVideo` 带 evidence,且至少一条 transition)。
  - [ ] 编辑用例:可译闭集内每种操作各一例;回译后 `validateEditingProject` 与 `compileTimelineRenderPlan` 均通过;存活 clip 的 id 与 evidence 不变;转场引用一致。
  - [ ] fail-closed:闭集外的操作被拒,并给出可读提示(机器例)。
  - [ ] 存盘竞争:基线过期时写入被拒且存盘当前值不变(机器例);同一 `saveId` 重复提交只落一个修订版(幂等)。
  - [ ] 铁律:节点包与 sidecar 零存盘写——存盘文件只由主进程的互斥锁段写入,以写入口白名单钉测试;超过 2000 字的工作台工程体完整到达宿主(F4 的回归例)。

**P4 导出双通道(AC14 的腿,C21/C22)**
- 〔评修〕**先决:U3 未裁不开工。** 不豁免 gate,通道 b 就接不上(F1)。
- 白名单(闭合):通道 b——`apps/frontend/electron/main/main-native-bridge.ts`(把入队函数抽出来)、新件 `apps/frontend/electron/main/main-workbench-export.ts`、`apps/frontend/electron/main/main-chapter-projection.ts`(复用校验段)、`apps/frontend/electron/ipc/`、preload、`apps/frontend/types/electron.d.ts`、`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx` 及测试、`apps/frontend/lib/comfyui/comfy/comfy-bridge-action-consumer.ts` 及测试、`apps/backend/comfyui/bridge_actions.py` 及测试、`apps/backend/comfyui/my_nodes/web/workbench-loader.js`。〔1131 阶段评审带标注补正〕`apps/backend/image_gen/server.py`(做法 5 导出状态路由)与 `apps/frontend/electron/main/main-workbench-chapter.ts`(做法 1 导出动作分发+状态推送)为 P3 白名单件、P4 强制落点,随 P4 收口;随件声明:workbench-loader.test.mjs、main-workbench-export-pure.ts(+test)、main-workbench-chapter-contract.test.ts 为随件测试/新件拆分。通道 C22——源码包的 `src/cards/media-cards.tsx`、`src/App.tsx`(ExportButton)与构建产物,另起提交。
- 做法——通道 b(默认,已裁)的接线点写实(原稿只有一句「翻译器、渲染队列接线」):
  1. 页面:「导出成片」先走 P3 的存盘管线(保证导出的是当前时间线),再发 `workbench-export` 动作,`note=saveId`。
  2. 宿主渲染层:校验后调主进程 IPC(名施工定,入参 `{projectId, chapterId, revision}`)。
  3. 主进程新函数(名施工定):读存盘当前工程 → `compileTimelineRenderPlan` 加 shotFx 合并,加逐镜 current slot 身份校验(照 `main-chapter-projection.ts:192-262`;**不建 Studio、不写投影文件**)→ `createReadyRemotionChapterJob` → `remotionQueue.enqueueChapter`。渲染、证据、质检走同一条持久队列,不动。
  4. gate:按 U3 的裁定执行。豁免时以「前置清单」替代——Headless Shell 就绪、章 manifest 在、全镜 current slot 成功且身份一致、工程可编译;任一不满足,页面给出逐项可读清单,不静默失败。
  5. 回执:导出状态 `{state, progress, message, finalPath}` 进 P3 的上下文端点供页面轮询(结果环的 message 只有 200 字,`bridge_sidepanel.py:29`,带不了进度)。
  6. 成片登记:ChapterVideo 成功后写哪、`finalExportPath` 怎么来(`apps/frontend/lib/studio/studio-flow-data.ts:166`),评审没有追到;P4 开工第一步读清并落任务档,AC14 以「成片登记可查」为准。
- 做法——通道 C22(浏览器内;独立提交,开关默认关):
  - C17 的硬条件①是全局改动:媒体卡换成 `@remotion/media` 的 `Video/Audio`(C17 §6),预览也随之变。所以它与通道 b 同住 P3 的媒体卡改写里,不是纯旁路开关;做完要回归通道 b 的预览(AC13 的挂机探针,加预览可播)。
  - 成片回传:全片二进制不走动作队列。新增二进制上传路由进落盘收件箱(量级先例是 `/comfy/bridge/writeback` 的 `videoB64`,`apps/backend/image_gen/server.py:999-1050`),新增一个 kind,消费端按章成片入账,不走媒体库入库分支。
  - 入账前必须过同一套成片质检(`npm run video:final-output-qc`),登记来源标「浏览器内渲染」;质检不过不入账——否则与 AC14 的「质检结果可查」相抵。
  - 转正门槛(即 C22「可行」里没测的三项):装机 App 的网页视图内 `canRenderMediaOnWeb` 全绿;一章 1080p 全长实渲的速度与峰值内存可接受;与通道 b 的同工程出片做画质对拍。达标之后是否改默认,按 U4。
- AC-P4=AC14 原文,读数定死(**1201 第六轮勾选态**;读数见 `research/p6-installed-acceptance-1130.md` §13.7/§13.8/§13.11,前几轮读数见 §6/§8/§9/§11/§12;验收章=chapter-001):
  - [x] 全程不进 Studio:主进程日志全程没有 `[chapter-video] Studio addJob`,没有 `ensureSession` 调用,没有 Studio 代理端口监听。——过(§6.①/§8.4/§9.5:第一至三轮 `Studio addJob`/`ensureSession`/`chapter-video` 各 0 命中;主进程 LISTEN 仅 17596+9777+工作台媒体桥临时口,无 Studio 代理口。第六轮 §13.8:app8.log 18 行读全、diagnostics 本实例 26 行读全,`Studio addJob`/`ensureSession`/`chapter-video`/`remotion-studio` 各 0 命中;LISTEN 多次快照恒为主进程 17596+9777、sidecar 17595/17600、引擎 17001,全程无 Studio 代理口[亦无工作台媒体桥口——拒在附会话之前];**量程注:实测窗=两次产品打开+导出点击+探针态+探针 C,导出本体未发生**,故本条只证「到导出入口为止不进 Studio」,成片段无从量)。
  - [x] 不离开 ComfyUI:`performance.timeOrigin` 不变,宿主没切页签。——过(§6.②/§8.4/§9.5:第一至三轮 timeOrigin 各自恒定、宿主视图恒画布、epoch 标记在。第六轮 §13.8:timeOrigin 五点恒 1796139808308.5;宿主视图文本恒「音频参考驱动 5 分镜视频生成 · 4/6 · 缺:分配角色音色」;宿主 webview epoch 标记恒在;两次关层后 iframeCount=0)。
  - [ ] 成片入账:持久队列出现 ChapterVideo job 并 `succeeded`;任务档 `output.mp4`、`result.json` 与证据齐;成片登记可查;质检结果可查;原有成片记录仍在。——**未过,候用户裁(1201 第六轮;断点换位=数据面)**:(a) **前置门本体工作正常**——探针 C 直调同一 IPC 发 workbench-export(23:57:14.255,115ms),回执逐字「前置清单 1/2 项未满足: ① 本章工程已存盘且可编译、全镜 current slot 身份一致(当前章节镜头不是 Remotion current StoryboardShot: video-use-sb-chapter-001-001-0)」,可读拒、不入队、不落盘,上下文 `exportStatus=precheck-failed`,与前三轮探针 C 逐字相同(§9.4/§11.6/§12.7/§13.7);(b) **产品路径断在第一跳**——第三轮所记两处接线断点(loader 相对路径落引擎 origin 404、`buildWorkbenchMediaWhitelist` 零调用)已分别由 b3f048e10/26f95fc76 修掉,本轮页面是按设计对「19/19 素材盘上不存在或为空」的可读拒空态(clip=0、无工程),点壳栏「导出成片」后 t+15.0s 才报「工作台未响应导出存盘请求(没有可导出的工程?)」,46s 窗内 `exportStatus` 恒 null、动作队列恒空、无 workbench-export 派发——链未达前置门(§13.2/§13.7);(c) **数据面欠账(判属)**——chapter-001 存盘工程 19 条 video clip **0/19** 带现行契约 evidence 字段(remotionJobId/remotionEvidenceSha256/remotionInputHash/outputVersion)、slot 输出 **0/19**、shot job 记录仍是 10-31 旧件;数据面重建员跑 19 镜渲染 `succeeded:0`、零入队,卡在入队之前的人审硬门(具体是哪道门验收役未核,只据任务书转述;§13.7/§13.11 A);无新 ChapterVideo job、无成片落盘,「output.mp4/result.json 落盘」「成片登记新增」「质检新增」三项本轮无对象。(c) 属数据面,验收役无权动;候用户裁:放开该门重跑 19 镜(GPU 实渲,hours 级量级,须明示),或改用素材齐全的章做本条(§13.11 A)。第三轮断点原文留档:loader 取上下文用相对路径落引擎 origin 404(`workbench-loader.js:310`)、`buildWorkbenchMediaWhitelist` 全仓无调用点致 `mediaUrls` 恒空(§9.1/§9.3/§9.4),修复面 A–F 见 §9.7。子项「原有成片记录仍在」——**第六轮如实分列、未下判语**(§13.7;第三轮所记「=过(`exports/chapter-001` 两件未动,§9.3)」只核了 exports 两件):(i) 成片 job 记录 `chapter:c75dfbed…` succeeded(10-31)**在**,但其 outputPath `outputs/chapters/chapter-001/current.mp4` 文件**不在**(目录 11-28 16:48 清空后一直空);证据 `evidence/chapters/chapter-001/current.json` 在(含 sha256/sizeBytes/streams,**无质检字段**——「质检结果可查」对旧记录未见落点);(ii) 成片登记 productionPlan「本地成片输出:…/exports/chapter-001/道劫_EP01_断剑夜访道口镇.mp4」原文**在**,但该路径文件盘上**不存在**(前五轮只核了原文在、未核文件);(iii) `exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4` 784,880,457B 与 `.srt` 4603B **在**、本役发车前后未动,但在本役发车前(12-01 22:17:58)**已被他会话重出**(前五轮所记 792,002,445B/.srt 4356B;与 f97d92c41「1201 实弹」同期,归属未定谳),路径与字节已记、未删。
  - [ ] 验收章的前置清单四项在开工前核实并记档。C17 §7-6 记本机无 H3 单镜 mp4:需先有三采成品,或改用「静图加配音」的现行章。——**已核实记档,数据面不全绿,不计过**(第一至三轮记档;第六轮同态,§13.7/§13.11):chapter-002(§6.④)与 chapter-001(§8.3/§9.7/§13.7)两章同态——存盘工程在(chapter-001 rev 27=83 clips)、章 manifest 在(rev 59,`sharedAudioBindings` 5 条)、hyperframes runtime 目录在(前几轮链内探针未达;第六轮:②③④ 渲染运行时前置因①不过未探,目录面 `.cache/hyperframes/{chrome,fonts}` 在、`Resources/remotion-bundle/manifest.json` 在[schemaVersion 2,templateVersion 1.0.0,remotionVersion 4.0.534]),但「可编译+全镜 slot 身份一致」不满足(evidence 字段 0/19 缺现行契约绑定、slot 输出 0/19);拒答抛点实读为 `main-chapter-projection.ts:198`(:196 读 `clip.source.evidence.outputVersion`,非正整数即拒;前两轮所引 :204-207 行号已漂,§9.4/§13.7)。

**P5 Remotion Studio 按钮与旧件退役(AC15 的腿)**
- 〔评修〕拆成两笔:**P5a 增量,P5b 退役**;P5b 受闸门约束。
- P5a 「Remotion Studio」按钮:
  - 白名单(闭合):`apps/backend/comfyui/my_nodes/web/stage-node.js`、`web/workbench-loader.js`、`web/stage-ui/` 下文件及测试;`apps/backend/comfyui/bridge_actions.py` 及测试;`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx` 及测试;`apps/frontend/lib/comfyui/comfy/comfy-bridge-action-consumer.ts` 及测试;`apps/frontend/components/panels/studio/index.tsx`、`apps/frontend/components/panels/studio/NativeRemotionStudioHost.tsx`(不删,承载逻辑迁到画布内那一层时仍以它为宿主侧的会话壳)。
  - 做法:按钮收进「更多」(C8)。点击 → 桥 → 宿主调既有 `window.remotionStudio.ensureSession` → 拿到会话地址 → 经 `webview.executeJavaScript` 把地址交给 loader,在壳里挂跨源 iframe(同 `open-shot-video` 的 `openShotVideoWorkflowIntoCanvas` 范式,`ComfyCanvasStudio.tsx:279-282`)。原 `NativeRemotionStudioHost` 的 `onEditingUpdated → rehydrate` 订阅(`NativeRemotionStudioHost.tsx:42-48`)迁到宿主侧常驻。
  - 装机版按 U2 的裁定呈现;未裁之前按钮在,点击给出与今天一致的明确提示(`remotion-studio-start-options.ts:134` 的文案),不静默半开。
  - 真机点验项(评审未验,如实记):Studio 代理不设帧限制头(`electron/rendering/plugins/remotion/studio/studio-auth-proxy.ts:285-293` 只透传),但 ComfyUI guest 里的跨源 iframe 能否加载、`Set-Cookie` 的 `SameSite=Strict`(`studio-auth-proxy.ts:162-166`)在这个嵌入语境下鉴权是否仍成立,都要实测。
- P5b 旧件退役——**闸门(全部满足才动)**:
  1. 下表每个区块都有可点的替代入口,并经真机点验;
  2. 并入版经用户验收(「替代跑通才删」);
  3. Windows 按 C23 清单验过:页面承载、素材地址、渲染桥、存盘;
  4. 外接盘在位;profile 实核份数并备份到外接盘之后才删。本会话只实核到新目录一份(`~/Library/Application Support/漫影工作室/video-shotcraft-profile`),旧目录 `~/Library/Application Support/MYStudio/` 顶层未见——与选型档 §8「新旧各一份」不一致,执行前重核。
- 逐区块对照(评审实读;「原详设有无安排」指归档稿与修订前的本档):

| 归档 `research/workbench-logic.md` §7 区块 | 旧页代码 | 去处表(已裁) | 今天画布侧有没有 | 原详设有无安排 | 原样照删的后果 |
|---|---|---|---|---|---|
| 1 单镜生产总览 | `WorkbenchTab.tsx:858-865` | 单镜视频生产节点的铺满视图(第三期 R6) | 没有;节点体只有徽章行(`stage-ui/shot-production.js:22-41`) | 没有 | 丢 |
| 2 人审 | `:866-872` | 第三期 R6(C11) | **没有**;全 App 唯一写入口,桥里没有审核 kind | 没有 | **产线死锁**:1125 硬门恒拦出视频 |
| 3 video-use 预览 | `:873-995` | C13 收进「高级」 | 没有 | 没有 | 丢(C13 裁的是收起,不是删) |
| 4 预看成片 | `:996-1001` | 第三期 R8 | 只有 `open-final-video`,是唤起本地播放器(`ComfyCanvasStudio.tsx:307-314`),不是画布内播放 | 没有 | 丢;video-use 的确认口也在这块面板里 |
| 5 章节音频 | `:1002-1327` | C24 放后期制作节点,详设第四期出 | 没有 | **没有** | 丢 BGM 与环境声导入、YuE2 四种生成、绑定与闪避参数 |
| 6 首镜预览 | `:1328-1377` | C13 收进「高级」 | 没有 | 没有 | 丢 |
| 7 分镜音频 | `:1377-1436` | C24 并入单镜详情音频区 | 只有混音下拉(`set-audio-mix`) | **没有** | 丢导入与生成音效、重试与取消 |
| 8 Studio 交接段 | `:1437-1479` | C14/C19 工作台,加按钮 | P2、P5a | 有 | — |

  另有三处非界面依赖要一并处置:「一键生成所有视频」跑完会自动切到旧页等 video-use 确认(`apps/frontend/components/panels/studio/useStudioViewModel.ts:277`、`useChapterAutoVideoActions.ts:619-621`);画布节点动作直接切到旧页签(`apps/frontend/components/panels/studio/index.tsx:266-267`、`useProductionPlanningActions.ts:600`);生产流模型从旧页转出 `buildWorkbenchAssetMediaMap`(`useProductionFlowModel.ts:17`)。
- P5b 做法:
  - 外部 `video-shotcraft` 插件:只摘登记项,不碰同文件里的 video-use 与 HyperFrames 登记(`apps/frontend/electron/ipc/studio/video-workflow-ipc.ts:184`、`electron/rendering/contracts/video-workflow-validators.ts:31`、`video-workflow-schema.ts:293`、`electron/rendering/plugins/video-workflow/video-workflow-runtime-manager.ts:70,442`、`video-workflow-runtime.ts` 的 profile 路径段、`components/panels/settings/RenderingSettingsTab.tsx:118`、`electron/rendering/runtime/renderer-router.ts` 的注释)。原稿「8 文件+3 测试」计数对不上:本会话 grep 命中 4 个测试件,以执行时 grep 现数为准。`vsc:*` 配方与 `ATTRIBUTION-vsc.md` 留仓。
  - 自制 `WorkbenchTab` 页及其独占件——非测试引用面只有这一页的:`useEditingWorkbenchActions`、`use-first-shot-preview-actions`、`useSceneSegmentExport` 与 `SceneSegmentExportDialog`、`VideoWorkflowReviewPanel`、`ShotProductionOverview`、`VisualContinuityReviewPanel`、`SfxGenerateDialog`、`use-bgm-origin`、`bgm-batch`、`bgm-score`、`bgm-cover`。**删不删按 U1 的裁定。**
  - 退役清单(文件级)动手前由 grep 现数生成并落任务档,不照抄本档。
- AC-P5=AC15 原文 + 退役清单逐件核对(装机面同查;没执行的退役项如实留空,不勾)。

**P6 真机验收与收官**
- 〔评修〕量面矩阵(原稿只写「AC13–AC15 真机读数」):

| 面 | 本任务验什么 | 备注 |
|---|---|---|
| Mac、本机引擎、装机版 | AC13、AC14 | 主量面 |
| Mac、本机引擎、开发版 | AC15(按 U2) | Studio 仅开发版可用(F2) |
| Windows,同一清单 | 页面承载、素材地址、渲染桥、存盘 | C23;验过之前节点显示「本机暂未开放」 |
| Mac、远端引擎 | 不承诺 | 页面源是局域网地址,要加载回环的 sidecar 与媒体桥,未验。`GET /comfy/bridge/storyboards` 403 一役已定谳闭环(根因=冒烟/诊断克隆漏拷令牌件,非产品缺陷;但真机远端态下未配 SSH、又没跑过 deploy-dual 时仍会 403,属既有自愈缺口)。开关置不可用,或如实标「未验」 |

- 真机读数落任务档 `research/`;装机核对(哈希与特征串);账面回写;错题集追加(如「从未跑通的门」教训)。
- 〔评修〕P6 前置:验收章的前置清单(P4)与「H3 单镜素材缺口」(C17 §7-6)先解决并记档。

### 里程碑与回退
- 每阶段独立提交;P5a 与 P5b、通道 b 与 C22 各自成笔。回退=按路径 `git revert` 单笔;不用 `git checkout .` 或 `reset --hard`。
- 〔评修〕原稿「P5 退役前的每一步都不影响在役路径(纯增量)」不成立,逐阶段如实:
  - P1:增量。回退后引擎家残留的 `web/workbench/` 不会被同步链清掉(`plugin_manager.py:1739`「运行位额外文件原样保留」),要手动清。
  - P2:新增入口是增量;C16 改名动了共享真源模板,回退时连同模板与布局不动点一并复核。
  - P3:代码可回退;**已写入的章节工程修订版与 manifest 修订不随代码回退**,保留为历史修订——这正是「追加不覆盖」的目的。
  - P4:新入队口是增量;已入队或已出片的任务不回退。
  - P5a:增量。P5b:删除类,回退=revert,再从外接盘备份恢复 profile 目录。
- 〔评修〕原稿预估「P1–P2 约一天;P3–P4 约两天;P5–P6 约一天」没有计入本修订新增的工作(上下文与暂存路由、保真翻译器、新入队口、脏数据守卫、平台开关、C16 改名),**不作数**,待 U1–U5 裁定后重估。

### 待用户过审点
- U1–U5(见上表)。
- 本详设整体(C6 门)。原稿的「产物入库还是打包前构建」已定为入库;「双通道默认顺序」已并为 U4。

## 附:方向节(归档档 design.md §8.9 头,指向原文)

### 8.9 R12 后期制作:并入 ShotCraft 动效工作台,只留「Remotion + ComfyUI」两套(第四期)

本地插件全量盘点与并入可行性的实物核对见 `research/post-production-plugins.md` §2–§5、§9;本节只定方向。**本节取代前两版**——「画布内自绘四区工作台」作废;「Remotion Studio 与 ShotCraft 工作台先验证再二选一」由用户 11-28 的收敛设计取代(原话见 PRD 背景)。

> §8.9.1–§8.9.6(目标结构、并入做法逐件、出片路线、顺序与回滚、待核实、班长对照件)全文在归档档 `design.md`,开工前读。

## 1201 P6 装机验收实况与候裁(主会话落档;读数真源=research/p6-installed-acceptance-1130.md §1–§13;本节各小节按时间顺序追加,处置以后文为准)

### 五轮真机验收定谳的六层接线缺陷(全部已修并推送)

| # | 缺陷 | 修复提交 | 装机确认 |
|---|---|---|---|
| 1 | preload 暴露面错位(宿主读 electronAPI.comfyWorkbench,正身在顶层) | 0bc9ead81 | 第二轮实读桥在 |
| 2 | 媒体桥从未装配(workbenchMedia 全仓无赋值点) | 4e5659f61 | 第三轮宿主侧 404→200 |
| 3 | loader 三处 bridgeFetch 相对路径落引擎 origin | b3f048e10 | 第四轮请求落 17595 |
| 4 | 官方 toast(9999)被工作台遮罩(99998)盖住,报错静默 | b8c1de97d | 第四轮像素实证可见 |
| 5 | 素材白名单 buildWorkbenchMediaWhitelist 零调用 | 26f95fc76 | 第五轮白名单填入 19 条 |
| 6 | 上下文投递无就绪握手(重开落监听前而丢) | 26f95fc76 | 第五轮探针两次重开均载入 83 clips |

共同根因=接线型改动的测试夹具按「我以为的接口」拼(TOOL-20);生产接线形态回归已钉(workbench-chapter.test.ts 三例)。

### 现状读数(第五轮,§12)

- **AC13 七条:6 过**(①②③④⑤⑥);⑦ 未过——遮罩闪屏 16–64ms(成因在 ComfyCanvasStudio.tsx:229,他会话在途件);⑥播放/⑦OffthreadVideo 在产品路径未量,探针态量得播放推进 422 帧、`<video>` readyState 4 无 error。
- **AC-P4 四条:2 过**(①②);③ 未过——断在 open 的媒体会话登记;④ 记档(0/19 证据字段)。

### 候裁 U-P6-1(阻断项,验收员 §9.7B/§11.9A/§12 三次点名):存盘工程引用的素材盘上缺失时,工作台怎么开?

- **事实**:chapter-001/002 存盘工程各 19 条 storyboardVideo 指向 `IP/MA/remotion/outputs/shots/<ch>/<slot>/current.mp4`,**19/19 盘上全无**(slot 目录结构在、文件 11-28 已清空);媒体桥 `assertServableFile` 对首条即 `fs.statSync` ENOENT(media-bridge-session.ts:29,fail-closed 是设计意图)。当前数据态下**凡有存盘工程的章都打不开**。
- **4K 源片 19 镜都在**(`IP/MA/workflow-images/chapter-001/videos-4k/s01…s19-h3-4k.mp4`);manifest 完整(19 shot、visualSource 指向源片、audioBindings 在、revision 59)。slot 输出由分镜渲染队列 `enqueueShot` 产出——重建=真渲染(hours 级 GPU 活),非轻量操作。
- **可选项**:
  - (a) **可读拒**:缺素材时 open 返回逐条可读清单(哪几镜、路径),不暂存、不开层——与 P3「fail-closed 可读提示」同构;数据面另修(跑分镜队列重建 slot,或改用有 slot 的章)。
  - (b) **降级开**:缺的片段以占位卡进工作台(可见「素材缺失」),其余可剪;导出前置清单仍会拒。
  - (c) 重建数据面:在产品里对 chapter-001 跑分镜渲染队列(19 job),补齐 slot 输出+证据字段——同时满足 AC-P4③ 前置清单①,但属 hours 级真渲染,须明示。
- **建议**:(a)+(c)。(a) 是任何方案都要有的报错面(现状裸 IPC 串不可读);(c) 是让 AC-P4③ 能走通的唯一数据路径,候用户明示后发车。

### 1201 续:U-P6-1(a) 已落;(c) 查出新裁定点 U-P6-2

- **(a) 可读拒已落**(d67f8a108):宿主 open 在附媒体会话前逐条 `fs.stat` 核素材存在,缺失返回 `{ok:false,message:逐条清单}`(镜头名+路径+处置建议,≤20 条其余计数),不附会话不暂存不开层;loader 检查回执 ok:false 即抛 message 走 toast(此前不检查回执→15s 超时误报「宿主未消费」)。契约例 2 条先红后绿(主进程 10/10、节点包 167/167)。**已装机验证**(1201 夜更正:第六轮 §13.2/§13.5 两次打开均拒在 `attachWorkbenchMediaSession` 之前,不留空会话、无媒体桥残留口)。**呈现层已落地=d5d8bf933**(可读拒逐条清单投进页面空态,不再只进 12px 右下 toast:拒答 message 经新协议消息 `open-failed` 走既有就绪握手投给页面,空态按纯文本多行渲染、保留换行、可选中、有说明时隐去「请从节点打开」句;页面桥行为例 P1–P4 先红后绿),随 P0 修订 49d5e9dc0(open 结果经上下文暂存回并对号 `openId`)一并进 12-01 21:00 包;第六轮实证:22 行/830 字清单进页面空态、宿主 toast=sidecar 暂存=页面 `pre` 三面逐字相同、点击→呈现 ≤3.9s、紧接重开旧拒答不被误读。此前所记「未装机验证、呈现层候令」就此销账。
- **(c) 跑分镜队列重建 slot——查实走不通,曝出产品缺陷 U-P6-2**:
  - 事实:chapter-001 的 19 个 shot job 记录(`IP/MA/remotion/jobs/shot/chapter-001/*/current.json`)全为 `succeeded`,创建于 **2026-10-31 08:33**(attempt 1,evidence 文件在),而其 `outputPath`(`outputs/shots/…/current.mp4`)**11-28 已被清空**——**job 记录与产物脱节**。
  - 队列幂等判定(`remotion-render-queue.ts:97-101`):同 jobId 已 succeeded → 返回 `already-succeeded`、不渲染;**不检查输出文件是否仍在**。故直接跑队列 19 个全部 already-succeeded,一个都不会重渲。
  - 重建只能:换 jobId(=新 run,等于重渲)或改 job 记录(禁手写数据)。
  - **U-P6-2(候裁→已落地 α;处置终态见本条末「处置终态」)**:job 记录 `succeeded` 但输出丢失时,队列该怎么判?可选:(α) enqueue 时核输出存在,缺则视同 stale 允许重渲(修产品,小改,同时修掉「记录说成功、产物没了」这个真缺陷);(β) 人工在产品 UI 里把 19 镜标 stale 后重跑(若有此入口);(γ) 不修,改用素材齐全的章做验收。**建议 α,但更正范围(1201 主会话查实后)**:α 不是「加一行 existsSync」——队列类(RemotionQueueOptions)不知道工作区根,job.outputPath 是相对路径(`outputs/shots/…`),解析在 executor 层;要核输出存在须给队列注入 `outputExists(relativePath)` 探针,改 options 契约 + 三处 already-succeeded 分支(shot/chapter/chapter-scene)+ IPC 装配 + 测试,且 1126 起有 already-succeeded 去重语义测试钉着。**属跨队列契约的功能改动,触及在役核心件——候裁至此为止,下文「1201 晚」记其落地**;此前主会话把它说成「小改」是未查清就下判断,已更正。
  - **处置终态(1201 夜记账):U-P6-2 α 已落地**=95ccce34a(`RemotionQueueOptions` 加可选探针 `outputExists(relativePath, job)`,探针缺席=原行为;三处 already-succeeded 分支[shot/chapter/chapter-scene]返回前核产物,探针对 succeeded 记录的 outputPath 明确返回 false→视同 stale 允许重渲;探针工厂 `createRemotionQueueOutputExistsProbe` 接 main.ts 装配)+评审修订 5436099fa(尺寸门撞 800 硬线→纯函数拆出;章 job 复活回填存量 plan/slots;复活中间态摘掉已不在盘的路径;补真探针闭环回归例),均过两轮独立评审;两笔记账未接探针的两处=`retry`/`duplicateEnqueue` 的 already-succeeded,依赖就绪判定仍只看 status。**装机确认仍欠**:第六轮终验(§13.7)该链未被触达——导出前置清单①不过即 return、不入队,队列探针无从严出;要验到它,须先解数据面(见下文「1201 夜」候裁 A)。
  - 代价提醒:α 落地后真跑 19 镜渲染仍是 GPU 实渲(hours 级量级,单镜耗时未实测——历史 job 的 createdAt=startedAt=completedAt 同毫秒,是写入回填非真实计时),须明示后发车。〔1201 夜记:第六轮前数据面重建员跑 19 镜 `succeeded:0`、零入队,卡在入队之前的人审硬门——真渲染未发生,§13.7〕

### 1201 晚:四项建议施工收车(工作流 dwfrun-e095379b)

| 项 | 提交 | 独立评审 |
|---|---|---|
| U-P6-2 α 队列核输出存在(RemotionQueueOptions.outputExists 探针,三处 already-succeeded 分支核产物仍在;尺寸门 833 行撞 800 硬线→纯函数拆出) | 95ccce34a + 5436099fa | 两轮,过 |
| U-P6-1(a) 呈现层(可读拒逐条清单进页面空态) | d5d8bf933 | 两轮,过 |
| 缺口 A 章共享音频接线(handleWorkbenchOpen 在 buildWorkbenchMediaWhitelist 前填 chapterAudio) | ebc517c08 | 两轮,过 |
| **P0 修订(评审抓出,此前五轮真机未定位)**:loader 把 open 动作的入队回执当宿主结果——真 sidecar `submit()` 回包是 `{id,kind,duplicate}` 无 ok/message,`d67f8a108` 加的 `if (!reply?.ok)` 真机上恒真→每次打开都抛「宿主拒绝」,比修前更糟;修=open 结果经上下文暂存回传并对号 openId(publishWorkbenchOpenFailure);音频缺件逐条降级;行为例 O1–O6、渲染例 R1、全链契约 E1/E2 | 49d5e9dc0 | 两轮,过 |

- 离线全链验证(页面修复员):真 `bridge_actions.py` 进程内 + 真 loader(缺省真桥)+ 真宿主 `handleWorkbenchBridgeAction` 经 HTTP 全链 2/2 过。教训入错题集 TOOL-27(接线夹具禁手写回执)。
- **机器门终态**:node --test my_nodes/web 174/174;vitest 门 63/63;tsc 0 错;产物契约 30/30;页面契约 11/11;build --check GREEN;eslint/design-lint 绿。
- **打包更正(1201 晚二次更正)**:工作流日志记「打包 exit=1」的真因=build-mac.sh 链首检测到**用户正在使用的漫影实例在运行**,按设计快速失败(守卫行为正确,非退出码传法问题——此前主会话的推断有误)。终验对象不受影响:装机 asar 21:00 由用户会话打包(构建日志 20261201130011,装机冒烟报告 21:04 通过),晚于全部六笔修复(末笔 49d5e9dc0=20:54);主会话按语义字面量逐项实核装机包含全部修复:publishWorkbenchOpenFailure×2(P0)、outputExists×3+「产物已不在盘」×2(α)、readWorkbenchChapterAudio×2(音频接线)、open-failed asar×3+loader×2(呈现层)。
- **候**(1201 晚记):数据面重建(19 镜分镜渲染,GPU 实渲)与第六轮装机终验——等用户离开机器的空闲窗(工作流脚本级轮询,≤4h)。**→ 1201 夜了结**:第六轮装机终验已跑(23:31–23:58,六修包 asar 353478db…;读数 §13,记账见下文「1201 夜」节)——呈现层与 P0 openId 对号**生效**;章共享音频接线**产品路径未量**;U-P6-2 α **未被触达**(装机确认仍欠)。数据面重建未成(19 镜 `succeeded:0`、零入队,卡在入队之前的人审硬门),产品路径工作台对 chapter-001 恒为可读拒空态(`openWithContext=false`),AC-P4③ 仍未过——两项仍候用户裁。

### 其余代码缺口(主会话白名单内,本轮修;处置 1201 夜按第六轮读数更新)

- 缺口 A:`refreshWorkbenchChapterAudio` 零调用——章共享音频(BGM/环境声)未接进工作台上下文。**已落地=ebc517c08**:`handleWorkbenchOpen` 在 `buildWorkbenchMediaWhitelist` 之前读章 manifest 的 `sharedAudioBindings` 填 `context.chapterAudio`(路径与结构校验同 `RemotionChapterManifestService`/`validateRemotionChapterManifestV2`,映射=纯函数 `lib/workbench-chapter/chapter-audio.ts`;fail-soft:缺 manifest/校验不过→空数组不抛,条目级跳过);契约例 4 条+映射行为例 9 条先红后绿,两轮独立评审过;后由 49d5e9dc0 补「音频缺件逐条降级不拒开」(`pruneMissingChapterAudio`)。**装机状态:代码面在,产品路径未量**——第六轮 asar 内 `readWorkbenchChapterAudio`×2 等特征在、位于素材核对之前;但拒答暂存 `chapterAudio=[]`/`mediaUrls=[]` 恒空(拒在音频降级之前返回),当前数据态下无成功打开可观测;探针态页面素材面板可见「背景音乐 1–5 音频」5 行,只证明页面能展示 kind=audio 的白名单条目,不证明宿主侧映射与 capability URL(§13.6)。要验到它,同 U-P6-2 α,须先解数据面。
- 缺口 B:`openContext` 只在下次 open 被覆盖、关层不清——重开先读到上一开的旧上下文(§11.4)。**症状已消**=26f95fc76(页面就绪握手:页面挂好监听才投)+49d5e9dc0(loader 只认本次 `openId` 的暂存;收到 `openFailed` 即投 `open-failed` 并停轮询)。第六轮实证(§13.2):紧接重开时前 7 次 `GET /comfy/bridge/workbench` 回的是上一开的旧拒答暂存[openId `wb-open-mx4vdley-1`],loader 按 `stash.openId === openId` 跳过,第 8 次回本次暂存才投递;§11.2「重开读到旧上下文」与 §12.2「旧拒答被首轮误读」两形态均不再现。形态注:暂存关层不清依旧,只是不再被误读(产品路径在本数据态下量到的是拒答暂存;成功上下文的同形态尚未在产品路径量到)。
- 缺口 C(他会话在途件,不碰):AC13⑦ 遮罩闪屏,ComfyCanvasStudio.tsx:229。**未修**——第六轮两次开帧级实证仍会闪(66ms/28ms,§13.3⑦);修复面=工作台打开期间忽略子帧 loading,或接受并记档(§13.11 B)。

### 1201 夜:第六轮终验读数与处置终态(收官记账;读数真源=research §13,本节只做账面归纳)

- **终验对象**:`/Applications/漫影工作室.app` 12-01 21:00 包(asar sha256 前 16 位 353478db5b366d5c),含 95ccce34a+5436099fa(U-P6-2 α)、d5d8bf933(U-P6-1(a) 呈现层)、ebc517c08(章共享音频接线)、49d5e9dc0(P0 修订)叠在前六修之上;最后一笔代码提交 20:54:53 早于包 21:00,终验对象正确(§13.0)。窗 23:31–23:58,章=chapter-001,实例 pid 20624、CDP 9777 仓内配方自起,收摊全收(§13.9)。验收役纪律:未作 git 提交、未删任何文件、未写 IP/MA、未手拷文件进引擎家。
- **结论**:`openWithContext=false`——数据面没重建(19 镜 slot 输出仍 0/19、存盘工程 video clip 0/19 带现行契约 evidence 字段),产品路径工作台对该章是**按设计的可读拒空态**(不再是接线缺陷)。本轮新包四项复核见下表。

| 项 | 提交(已落地) | 第六轮装机复核 |
|---|---|---|
| U-P6-1(a) 可读拒 + 呈现层 | d67f8a108 + d5d8bf933 | **生效**:两次打开均 22 行/830 字清单进页面空态(真实换行、22 行全部可见不需滚动、编辑面为零),宿主 toast=sidecar 暂存 `openFailed.message`=页面 `pre` 三面逐字相同,点击→呈现 ≤3.9s;无媒体桥残留口、主进程零异常(§13.5) |
| P0 修订 openId 对号 | 49d5e9dc0 | **生效**:紧接重开时旧拒答暂存被跳过、不误读(§13.2) |
| 缺口 A 章共享音频接线 | ebc517c08 | **产品路径未量**(拒答暂存 `chapterAudio=[]` 恒空,当前数据态下无成功打开可观测);代码面在;探针态素材面板 5 条音频行可见(§13.6) |
| U-P6-2 α 队列核输出存在 | 95ccce34a + 5436099fa | **未被触达**(前置清单①不过即 return,不入队;队列探针无从严出),**装机确认仍欠**(§13.7) |

- **勾选态(见上文 AC-P2 七条/AC-P4 四条,均按第六轮实况改)**:AC13/AC-P2 ①②③④⑤ 勾;⑥ 不勾(挂机探针过,「一次播放」子项产品路径未量);⑦ 不勾(点验项 1 会闪 66ms/28ms 未过;OffthreadVideo 产品路径未量)。AC-P4 ①② 勾;③ 不勾(产品路径断在第一跳;前置门本体经探针 C 可读拒、不入队、不落盘,逐字同前三轮;判属=数据面);④ 不勾(记档,数据面不全绿)。探针态读数(⑥ 播放 29 次采样单调 00:00.00→00:11.24、暂停 00:12.09;⑦ `<video>` readyState 4 无 error、10s 换镜;§13.4)不冲抵产品路径的「未量」。AC13/AC14/AC15 顶层三条仍不勾。
- **候用户裁(承 §13.11)**:
  - **A 数据面(仍未解,阻断项)**:数据面重建 19 镜 `succeeded:0`、零入队,卡在入队之前的人审硬门。数据面不恢复,工作台对该章恒可读拒空态、导出恒断第一跳,U-P6-2 α 与章共享音频接线也验不到。二选一:放开该门重跑 19 镜(GPU 实渲,hours 级量级,须明示),或改用素材齐全的章做 AC-P4③。
  - **B 遮罩闪(他会话在途件,不碰)**:`ComfyCanvasStudio.tsx:229`,第六轮复核仍未过。
  - **C 呈现(新)**:可读拒空态下壳栏「导出成片」仍可点,点了 15s 后才报「没有可导出的工程?」,与页面已写明的拒因不呼应——导出键宜禁用或即时回「本章工作台未打开」;另空态标题仍英文「No chapter loaded」、宿主 sonner toast 把 22 行整份再放一遍,与页面空态重复(§13.5 观察/§13.11 C)。
- **验收方法更正(记档,供下一轮)**:①diagnostics 对宿主 `openStageWorkflow` 不记名,AC13④ 的机器证据应取引擎日志 `[MY开单]`(前几轮拿 diagnostics 0 命中当证据不充分,§13.3④/§13.10);②IP/MA 在验收窗内存在他会话写者(第六轮窗内 `exports/chapter-001/单镜预览/S18-翻掌修复版-候选.mp4` 为他会话在途写入,非本役、未动),零写入比对须剔除外来件(§13.10);③发车前先只读 `test -s` 核 19 件 slot 输出,即可预知产品路径能否打开工作台,避免空转一轮(§13.11 E);④基线前 guest 整页重载一次(点「返回节点图」后 23:43:28,timeOrigin 1796139531839.8→1796139808308.5,同刻 app8.log 3 条 mojo WidgetHost rejected)——成因未定谳(视图切换重建 webview 还是探针,未追),在量测窗外、不计入 AC13(§13.0)。
- **原有成片记录新查出的事实(§13.7,如实记)**:成片 job 记录在而其 outputPath 文件不在;成片登记原文在而所指文件盘上不存在(前五轮只核了原文在);`exports/chapter-001` 4K 成片与 `.srt` 在、验收窗内未动,但发车前(22:17:58)已被他会话重出(字节 792,002,445→784,880,457),归属未定谳、未删。

## 1202 结案(建议乙口径;收官记账 1202 晚;读数真源=research §14,本节只做账面归纳)

### (乙)口径与依据

- **用户令**:1202「按建议做完」——采纳建议乙。**建议乙的原文不在本役可读件内**(记账员已搜 `.trellis/tasks/`、`.trellis/workspace/`、`.tmp/phase3-1202`、`.tmp/phase4-1202`,未见;下文按任务书转述落档),以主会话记录为准。
- **(乙)口径(任务书转述)**:第四期**按现况结案入档**,不在本任务内追补 AC14 的真机出片——
  1. AC13 顶层按实况勾(附 P2 七条六过;⑦ 遮罩闪屏未过,如实留注);
  2. AC14 顶层=AC-P4 按实况不勾(①② 过;③ 记「代码链路通、数据面候人审——chapter-001 19 镜 visualReview 全 pending,产品人审硬门拒入队;且存盘工程 rev 27 与任何新渲 slot 四重身份失配,属设计如此」;④ 记档);
  3. AC15 顶层按第六轮读数(第六轮未量→不勾);
  4. `task.json` status=completed、completedAt 与 commit 补齐、notes 写终态;research §14 入库。
- **依据**:(a) 上述用户令;(b) 1202 八项裁定第 3 项「3 第四期工作台 不用你管」=第四期工作台导出验收不在当日四问题排查役范围(`.trellis/tasks/12-02-installed-smoke-four-issues/prd.md` §4.1);(c) 既成读数(research §5–§14):承载面(AC13 ①–⑤)六轮一致过;出片段(AC14③)六轮未过,断点从六层接线缺陷一路换位到数据面,且**最近四轮前置门本体经探针 C 的回执逐字不变**(§9.4/§11.6/§12.7/§13.7)=代码面未再发现新缺陷,欠的是数据面;(d) 1202 装机重做过、装机包=dfb248178(research §14.0),装机面与仓库 HEAD 对齐。
- **结案≠全过(防误读)**:`completed` 表示「本任务按(乙)收档、不再在本任务内追补」,**不表示 AC13–AC15 全过**——AC14、AC15 两条顶层未勾,AC13 的 ⑦ 未过;欠账逐条见下「仍欠与移交」。

### 1202 当日落地与装机(时间序;机器门为各提交说明自记,记账员未复跑)

| 笔 | 提交 | 内容 | 装机/真机态 |
|---|---|---|---|
| U-P6-2 α 收尾 | 8976bbb98 | `retry()` 也接 `outputExists` 探针(三处 enqueue 之外的第四口;9 新例先红后绿 51/51) | 未被触达(§13.7),装机确认仍欠 |
| 收尾(a)(b) | e55018276 | 导出键随打开结果翻态+页面即时回绝;拒答态空态中文标题;页面产物重生 `index-oZLToRu2`→`index-nkwFycXs` | **1202 真机两处过**(research §14.1/§14.2) |
| P4/P5a 宿主半边入库 | 28674c075 | `workbench-export` 派发、`openRemotionStudioIntoCanvas`(U2=① 装机版点击给 dev-only 提示)等此前只在工作树的宿主件 | 随包入库(HEAD 祖先) |
| 收尾(c) | 7630814a6 | workbench-open 被拒时宿主 toast 只留一句「工作台未能打开:原因见工作台内说明」 | 装机 asar 内该句 ×1;**真机未复量**(research §14.3) |
| 装机重做 | — | dfb248178 包,asar sha256 前 16 位 7267be467230668b,`build-mac.sh` exit 0;装机冒烟与 Launch Services 启动验证过;签名/证书指纹一致 | research §14.0 |

### AC 顶层三条终态(结案时点)

| 顶层 | 态 | 一句话 |
|---|---|---|
| AC13(=AC-P2 七条) | **勾(乙)** | 七条六过(§13.3);⑦ 遮罩闪屏未过(66ms/28ms,`ComfyCanvasStudio.tsx:229`,未修);⑥ 播放子项与 ⑦ OffthreadVideo 产品路径未量(探针态量得) |
| AC14(=AC-P4 四条) | **不勾** | ①② 过;③ 未过——代码链路通、数据面候人审;存盘工程 rev 27 与任何新渲 slot 四重身份失配属设计如此;④ 记档 |
| AC15(=AC-P5) | **不勾** | 第六轮未量;AC15 按 U2=① 应在开发版量,至今未量;P5b 未执行 |

### 数据面现值(记账员 1202 20:5x 只读复核;全文=research §14.3;本役零写 IP/MA)

- 结案口径所记「chapter-001 19 镜 visualReview 全 pending,产品人审硬门拒入队」是主会话下判断时点的读数。记账员实读:三片分镜(mtime 12-02 20:10:06)`visualReview.status`=**approved ×19**(reviewer=human,分三批 13:12:59 / 16:59:05 / 19:27:25)——「全 pending」现已不成立。
- 但数据面**没有因此恢复**:slot 输出仍 0/19;`remotion/jobs` 44 件、12-02 零新增(今日无新渲染入队);`store/editing.json` sha16 bde91ef67440f800 未变(rev 27)。
- 所以 AC14③ 的欠账现在分两段:**(i) 重渲 19 镜补 slot 与证据字段**(GPU 实渲,hours 级量级,须用户明示);**(ii) 章节工程重建**——rev 27 的 19 条 video clip 与任何新渲 slot 的身份对不上是设计如此(fail-closed),须由产品路径产出与现行契约一致的新工程,工作台才能带工程打开、导出才过前置清单①。两段都不在本任务内做(用户令「3 第四期工作台 不用你管」)。

### 仍欠与移交(不随结案销账)

1. **AC14/AC-P4③ 出片段全链**:见上「数据面现值」(i)(ii);之后才量得到「成片入账/登记可查/质检可查」三项与 U-P6-2 α 的装机确认(队列探针在链上被触达)、章共享音频接线的产品路径(成功打开后 `chapterAudio` 5 条可观测)。
2. **AC13⑦ 遮罩闪屏**(第六轮缺口 B/C):`ComfyCanvasStudio.tsx:229` `did-start-loading` 即 `setWebviewLoading(true)`。记档更新:该件现已随 28674c075 / 620e16c5e / 8a8220793 / 7630814a6 / dfb248178 入库,**1202 20:5x `git status` 该件无未提交改动**——第六轮所记「他会话在途件,验收役只读不修」的阻碍已不存在,可另役修(修复面=工作台打开期间忽略子帧 loading,或接受并记档)。
3. **收尾(c)真机复核**:宿主 toast 不再重复 22 行清单(7630814a6),按 §13.5 同项在装机版复核一次。
4. **AC15**:开发版量 AC15(U2=①);P5b 退役清单逐件核对(闸门:第三期 T2 AC 过验并记档、并入版经用户验收、Windows 按 C23 验过、外接盘在位并备份 profile)。
5. **量面**:Windows(C23,节点开关维持「本机暂未开放」)、Mac 远端引擎——均未验。
6. **验收方法更正四条**(上文「1201 夜」节)与**原有成片记录事实**(成片 job 记录所指 outputPath 文件不在、成片登记所指文件不在、4K 成片归属未定谳)——留给下一轮验收与数据面处置,未动。
7. **GitNexus**:1202 各代码提交的图检查读数见各提交说明(多次 PARTIAL:索引落后、测试件/构建产物无符号映射);记账的两笔提交只动 `.trellis` 文档,提交前 `detect-changes --scope staged` 读数见提交说明。

### 账面(本笔)

- prd:AC13/AC14/AC15 顶层三条改态并留注(行 45–47);AC-P2/AC-P4/AC-P5 三条加 1202 结案指针;新增本节。附各阶段小节的第六轮勾选态(行 144–151/194–198)与「1201 夜」节一字未动。
- research:新增 §14(主代理读数照录+记账员只读复核),§0–§13 一字未动。
- task.json:status=completed、completedAt=2026-12-02、commit 补齐(本任务代码提交清单,分号分隔)、notes 追加终态。
