# 成片役后续修复:画布返回入口 / 回写项重取 / 冒烟脚本(承接 12-02-installed-smoke-four-issues)

## Goal

承接已归档任务 12-02-installed-smoke-four-issues(`.trellis/tasks/archive/2026-12/12-02-installed-smoke-four-issues/prd.md` §3 四条修法与 §4.2 待办)。用户 2026-12-03 07:5x 裁定「按照你的建议去做完,图片可以,都修复」:断臂散修正视图 edit-2 **用户本人认可**(保留,不回退);其余按主会话建议全部修。

本任务只做**无属主**的三块,外加一件查清不改:

| 块 | 对应前档 | 做什么 |
| --- | --- | --- |
| R1 | 问题③ | 画布阶段页在引擎未起等占位状态下没有返回入口 → 加返回钮 |
| R2 | 问题② 次级修法 | 回写项落账失败后每拍(5 秒)整包重取 + 每拍一条错误提示 → 消费端退避 + 提示去重 |
| R3 | 问题② 取证缺口 | 冒烟脚本丢掉应用 stderr(渲染进程 OOM 原文只在 stderr) → 落到 `<报告>.logs/` |
| R4 | 待办 16 | 「审片通过并提升」清回图片人审 → 查清定性(结论:规则使然,不改码) |

**不在本任务范围(分工已核,08:15 现读)**:

- 问题①(参考图上传 400 风暴)、问题④(驳回行镜号)、待办 12(a)(`assets:batch-match` E2BIG):修复已在工作树里(别的会话实施,未提交)。本任务不重复、不碰 `storyboard-overview-sync.ts`、`video-pending-review-section.tsx`、`assets-queries.ts`、`assets-sqlite.ts`、`comfy-sidecar-bridge.ts`;它们提交后由本任务做验证(R5)。
- 「轮询先要清单(`include_image=0`)再按需取载荷」(前档 ②-2 前半):要改桥接客户端,该文件此刻在途 → **本任务不做**,留待其干净后另派(R2 只做消费端退避,已能止住「每拍整包重取」)。
- 「留克隆模式别抹 `Chromium/`」(前档 ②-5 后半):**前提不成立,不做**——应用从未启动崩溃上报(全仓 `crashReporter` 零命中;本机生产数据目录 `Chromium/Crashpad` 不存在、转储 0 个),崩溃原文在 stderr(R3 已覆盖);且 11-29 用户令+复核钉死的凭据卫生契约(克隆里 guest 的 HTTP 缓存存着带令牌的应答,出口钩子整目录抹、不以 KEEP_CLONE 为条件)与之冲突。既有契约测试 `run-visible-workflow-smoke-clone-contract.test.mjs` 钉着这一条。
- 另案数据件(断臂散修多视图设定图悬空、提示词三处不一致):用户 1202 明确「本轮只补正视图,这张不做」;涉及内容判断,收尾时给方案候令,不在本任务改数据。
  - **1203 午间更正与裁定**:「断臂散修设定图悬空」经核不成立——按应用解析链(`storage-paths.ts` → `project-store-layout.ts` 白名单段进 `store/`,`workflow-images`/`continuity-bibles` 在项目根)清点全库 `IP/MA/store/characters.json`(1159 个角色 62 条图片引用),断臂散修 3 条全在盘;真正不在盘上的是 **9 条、6 个配角**(伙计/猎户/老裁缝缩略图和唯一视图各 2 条,管事/太一宗弟子/黑舌各 1 条),库内图片目录、`backups/`、数据家 git 备份仓历史里都没有,去向不明。**用户 1203 裁定:「不用重新出图,暂时先用着」**——不动数据、不清引用、不再列待办。此前两次报错(核对脚本拼错根目录、拿冒烟克隆日志当旁证)见错题集 SRC-54。提示词三处不一致一件仍原样未动。

## Requirements

### R1 画布占位页的返回入口

- 现状(读码,HEAD `5b94f7939`):`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx` 七个占位分支(`:604` 桥不可达、`:617` 远端未就绪、`:647` 安装中、`:669` 状态确认中、`:680` 未装/装一半、`:701` 已就绪未跑、`:725` 地址解析中)都没有离开按钮;阶段页走沉浸布局(`apps/frontend/components/Layout.tsx:178-195`,侧栏不渲染),离开只能靠悬浮球(09-10/09-11 裁定「悬浮球=唯一导航枢纽」)。用户报障「引擎未启动时没有返回入口」属实(前档格 O 实测悬浮球切得走,但用户没找到)。
- 要求:
  1. 画布**未运行**(上面七个占位态里的六个;「地址解析中」那一支只在引擎运行中才可达,不在返回钮覆盖面内——瞬态,接受)时,页面左上角有「返回」钮;点它回到**上一个非画布阶段**(novel/script/assets/workbench/manuals 里最近停留的那个);没有记录时回「剧本资产管理」。记录按项目记、不随 StudioView 重挂丢失(进出画布阶段时 `Layout.tsx:181-247` 换分支,StudioView 整棵卸载重挂)。
  2. 手册门禁没过(未同时选视觉风格与导演手册)时,回「风格与导演」——这是门禁唯一放行的阶段(`useWorkflowStageState.ts:25-31`),保证任何项目都出得去,不弹错误提示。
  3. 画布**运行中**(webview 在场)不显示该钮——「画布即全部」(09-10 裁定)不变。
  4. 只在 Studio 的两个画布挂载点生效(分镜视频生成 / 图像节点图);大模型模块的画布不传回调=零变化。
  5. `ComfyCanvasStudio.tsx` 现为 795 行,强制拆分线 800(`apps/build/scripts/file_size_gate.py`)**一行不改**;返回钮做进画布槽位 `ComfyCanvasSwap.tsx`,运行态经它已有的 `onCanvasRunningChange` 透传得知。
  6. 按钮样式沿用仓内既有返回钮(`apps/frontend/components/panels/studio/ShotProductionOverview.tsx:164-174`:`Button size="sm" variant="ghost"` + `ArrowLeft` + 文字);位置避开窗口交通灯(macOS 左上三钮、Windows 右上三钮)→ 左上角下移一行(`left-3 top-10`)。
  7. `apps/frontend/components/panels/studio/studio-banner-mount.test.tsx` 的源码契约(index.tsx 不出现 `canvasRunning` / `onCanvasRunningChange` 字样、仍含 `<ComfyCanvasSwap autoOpenOverview myScope="workflow"`)必须保持绿。

### R2 回写项落账失败后的退避与提示

- 现状(读码):`apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts` 落账失败 → `notify("error")` + `break` 不 ack(`:342-345`);画布 5 秒 tick 每拍调一次,每拍 `getBridgeWritebacks(0)` 把收件箱全部载荷(实测单条 46 MB)原样取回(`:228`)→ 每拍一次整包下载 + 一条错误 toast,无上限。前档分格量到落账那一两秒瞬时分配约 +430 MB。
- 要求:
  1. 落账失败后按 **5 秒 → 10 → 20 → 40 → 60 秒(封顶)** 退避:退避期内跳过取件(已落账项的 ack 重试照跑);一轮成功即清零。
  2. 退避按项目记:因「活动项目已切换」而失败的,不进入退避(切回原项目立即处理);别的项目的轮询不受影响。
  3. 提示去重:连续同一条失败,**首次必提示**;之后只在失败内容变化时、或每第 5 次连续失败时再提示一次(封顶 60 秒一轮时≈每 5 分钟一次)。
  4. 时钟可注入(`deps.now`,缺省 `Date.now`),测试里拨表验证;`resetComfyBridgeCursorForTests()` 一并复位退避态。
  5. 落账口径、ack 口径、`consuming` 重入锁、其余错误分支零变化。

### R3 冒烟脚本:应用 stdout/stderr 落文件

- 现状(读码):`apps/build/smoke/run-visible-workflow-smoke.mjs:3118-3127` 以 `stdio: "ignore"` 起 App,主进程 stderr 全丢;渲染进程 OOM 原文(`<--- Near heap limit --->`、`V8 javascript OOM (CALL_AND_RETRY_LAST)`,前档 `w3-cells.md` §1)只在 stderr 里,冒烟收摊后只剩诊断日志一行 `Renderer process gone`。
- 要求:
  1. App 的 stdout 与 stderr 写进 `<用户数据目录>/logs/app-stdio.log`(以追加方式;克隆的 `logs/` 在非留克隆场由 `preserveClonedUserDataDirEvidence` 整目录拷到 `<报告>.logs/`,`:1108-1114`,该文件随之留证;留克隆场留在克隆里)。
  2. 父进程 spawn 后即关自己的文件描述符副本,子进程用继承的描述符——不读管道、不存在背压与「父进程先退导致子进程 SIGPIPE」的风险。
  3. 报告与控制台各记一行该文件路径,便于排障定位(成、败两份报告都带)。
  4. 其余行为(克隆自删、令牌与 `Chromium/` 抹除、留证位置、启动清扫)零变化;既有契约测试全绿。
  5. 知悉项:该文件是进程原始输出、不清洗、不轮转(可见模式故意留开的应用会一直追加);令牌是否落入以真跑后的内容扫描为准(只报命中数,不打印)。

### R4 「审片通过并提升」清回图片人审——查清定性

- 事实链(读码 + 读规范 + 读正式库):提升写 `mediaRef: {kind:"video"}`(`h3-shot-landing.ts:64-85`)→ 通用合并 `mergeStoryboardReplacement` 判「mediaRef 变了」→ `imageReview` 作废、`visualReview` 回待审(`studio-store-continuity-helpers.ts:85-110`);规范原文「A changed `mediaRef` or image workflow id invalidates the record」(`.trellis/spec/frontend/storyboard-image-review-gate.md`);1202 更正后门按「分镜图源」判,视频镜的分镜图=`keyframes[0]`(新的定稿图)。正式库 chapter-001 现读 19 镜全部 `imageReview=approved`、`visualReview=approved`(都是视频镜,各带 1 个关键帧)。
- 结论:**不是缺陷**。视频提升后该镜的「分镜图」换成视频首帧(新的定稿图),按 1125 硬门「分镜图必须人审」须重新审一次这张首帧,旧批准作废是对的;代价是每提升一支片要再点一次图片人审、章节「人审 N/M」先退一步。「审片通过」是否顺带算首帧人审属产品取舍(规范明令「Never add a code path that writes it without a human action」)→ 本任务不改码,收尾时向用户说明。

### R5 他会话已实施项的验证(它们提交之后)

- 问题①:克隆里不起引擎,分镜阶段页挂 5 分钟,数 sidecar 日志里 `POST /comfy/bridge/reference` 的 400 条数——修前 5 分钟 5.4 万–5.7 万(前档格 A/B/O),修后应回到「一轮传完就停」量级(健康态一轮 81–84 条;克隆里引擎不在应≤一轮且不再增长),且渲染进程不崩。
- 问题④:待审区有驳回候选时,驳回行显示镜号。
- E2BIG:真项目克隆里触发一次资产批量匹配(一万多个名字),不再报 `spawn E2BIG`。
- 以上三项任一在打包时仍未提交,则装机验证里如实记「未含该修复」,不冒领。

## Acceptance Criteria

- [x] AC1 (R1):单元/组件测试绿——①画布未运行时返回钮渲染、运行后消失;②不传回调时零变化(大模型模块);③去向=上一个非画布阶段,无记录回「剧本资产管理」;④手册门禁没过时去「风格与导演」且不触发错误提示;⑤`studio-banner-mount.test.tsx` 全绿;⑥`ComfyCanvasStudio.tsx` 本任务零改动(对该文件的 `git diff` 为空;行数以别处的提交为准)。新测试见过红(去掉实现即红)。
- [x] AC2 (R1 真机):Mac 装机版(或其冒烟克隆)上,引擎未起的分镜阶段页亲眼看到左上角「返回」钮、不被交通灯遮挡,点击回到上一阶段;引擎运行后该钮不在。截图留证。
- [x] AC3 (R2):单元测试绿——①失败后下一拍不取件、退避期满才取;②退避序列 5/10/20/40/60/60;③成功一轮后清零;④项目切换导致的失败不进退避;⑤连续同一条失败的提示次数=首次 1 次、每第 5 次再 1 次;⑥既有消费器测试全绿(需要「下一轮立即重试」的既有用例改为拨表越过退避)。新测试见过红。
- [x] AC4 (R3):契约/行为测试绿——spawn 的 stdio 不再是全 ignore、stdout/stderr 指向 `logs/app-stdio.log`、父进程关自己的描述符副本;既有克隆契约测试全绿。新断言见过红(改回 `stdio: "ignore"` 即红)。
- [x] AC5 (R4):定性结论与证据链记入本档与归档前档待办 16;代码零改动。
- [x] AC6 (R5):问题①/④/E2BIG 的验证读数各记一条(做了=读数;没做成=原因),不冒领。
- [x] AC7(图变更检查:返回钮/退避两笔完整,冒烟日志那笔仅因测试回调不可映射而标 PARTIAL,已逐行人工检视;提交 `0f2a10a74`、`32ddd168d`、`df3eba053`,已推送):六段门(build/聚合 → typecheck → lint → tests → 改动面安全检索 → diff 评审)按 `docs/engineering/TESTING_ENTRYPOINTS.md` 路由的入口跑过并出 VERIFICATION REPORT;独立评审一轮;GitNexus `detect-changes` 非 PARTIAL;路径限定提交。
- [x] AC8:界面改动亲眼核过(AC2);装机冒烟报告 `ok` 字段为准。

## Verification

- Scoped entry for this change type (per docs/engineering/TESTING_ENTRYPOINTS.md) + expected output:前端改动 → 收官 `npm run test:all`(exit 0 + quality-gate-report.json);快反馈 `npm run test:related -- <改动文件>`(咨询性);冒烟脚本改动 → `npm run test:py`(build_scripts 域)+ 聚合里的 vitest;提交前 GitNexus detect-changes。
- Delivery surface beyond this working tree (installed app / second machine; drives finish-work Step 2.6 Target Acceptance):Mac 装机版(`apps/build/packaging/build-mac.sh` 唯一入口 + `npm run verify:installed`);Windows 装机版——修复含问题①(Windows 1201 也崩过),Mac 验过后按 deploy-dual 既有通道推送,Win 应用此刻不在驾。打包打的是工作树:若届时别的会话在途件不能编译,如实报阻塞、不带病打包。

## 候裁点(按建议先做,用户可随时改)

| # | 取舍 | 采用 | 理由 |
| --- | --- | --- | --- |
| D1 | 返回钮去向 | 上一个非画布阶段;无记录回「剧本资产管理」;门禁没过回「风格与导演」 | 「返回」的直觉=回来的地方;门禁只放行「风格与导演」,必须留一条不过门的退路(前档 ③ 修法建议) |
| D2 | 按钮位置与样子 | 左上角下移一行,`ghost` 小钮 + 左箭头 +「返回」 | 沿用既有返回钮样式;避开 macOS 左上三钮与 Windows 右上三钮 |
| D3 | 退避参数 | 5 秒起、翻倍、封顶 60 秒;提示首次必出、之后每第 5 次再出 | 与问题①修复(别的会话实施)同款退避参数;提示既可见又不刷屏 |
| D4 | 「审片通过」是否顺带算首帧人审 | 保持现状(不算) | 规范明令人审记录只能由对应的人审动作写入;属产品取舍,改则另立 |

## 评审记录

### 第一轮(1203 09:10 回报;独立评审,范围=本任务三块代码与 AC1/AC3/AC4)

必改 2 条,逐条核到 `file:line` 属实,均已修;意见 6 条处置如下。「见红」均有实测。

| # | 级别 | 位置 | 问题 | 处置 |
| --- | --- | --- | --- | --- |
| 1 | 必改 | `useCanvasStageExit.ts`(对照 `Layout.tsx:181-200` / `:202-247`) | 「上一个非画布阶段」记在组件实例的 ref 里;进出画布阶段 `Layout.tsx` 换分支,StudioView 整棵卸载重挂,ref 重建,去向恒为初值「剧本资产管理」 | 记录挪到模块级、按项目记(`Map<项目, 阶段>`)。新用例「卸载后以画布阶段重挂」「按项目记」修前红(`assets`≠`novel`)、修后绿 |
| 2 | 必改 | `comfy-bridge-writeback-consumer.ts` 循环 `catch` | 退避闸按项目判,但次数/文案/退避窗不分项目续用:A 到封顶后切 B,B 首窗 60 秒、同文案首条提示被吞 | `catch` 里项目不同先复位再计数。新用例「A 封顶后切 B:首条必提示、首窗 5 秒」在关掉修复时红、修复后绿 |
| 3 | 意见 | `run-visible-workflow-smoke.mjs` 抛错路径的报告 | 只带 `baseReport` 的报告有 `appStdioLog`,抛错路径那份没有 | 补上;契约改为「每份报告都带」(摊开 `baseReport` 或自己列),变异拷贝上验证会红 |
| 4 | 意见(未证实) | `app-stdio.log` 内容 | 原始输出不经清洗,静态扫没见打印令牌的语句,运行时内容没验 | 留到真机跑后做内容扫描(读克隆里的令牌文件、只在日志里数命中,不打印) |
| 5 | 意见 | prd R1.1 | 把「地址解析中」算进返回钮覆盖面,实际只在运行中可达 | 改措辞,接受不覆盖(本档 R1 要求 1) |
| 6 | 意见 | 三处测试 | (a) AC1④「不触发错误提示」无断言;(b) 真身 `onCanvasRunningChange` 零用例,且那个测试文件当天正被别的会话拆分;(c) 源码契约钉了变量名与排版 | (a) 补「接真 `handleStageChange`:落到风格与导演、`toast.error` 零次」,变异(去向改回默认)时红;(b) 另起 `ComfyCanvasStudio.running-signal.test.tsx` 三例,临时拷贝里抽掉上报行=三红;(c) 契约只钉「两处挂载各带 `onExitCanvas`」「每份报告带路径」,多行排版不再红 |
| 7 | 意见 | 退避计时用 `Date.now` | 时钟回拨会把退避窗拉长 | 不改:窗封顶 60 秒,影响有界;换单调时钟在 macOS 上系统休眠期间不走时,是另一种偏差,得不偿失 |
| 8 | 意见 | `app-stdio.log` 无上限 | 可见模式留开的应用持续追加 | 知悉,记入本档 R3 要求 5;不加上限(排障日志截断比体积更伤) |

评审另指出的覆盖缺口(未补,如实记):`<报告>.logs/` 留证用例只在 `logs/sidecars/` 放了文件,没在 `logs/` 顶层放文件断言(整目录拷贝,机制相同);Windows 上描述符继承未实测;行为例用的是 `node -e` 而非 Electron,渲染进程(孙进程)的 stderr 是否落文件要等真机。

### 第二轮(1203 09:5x 回报;只审第一轮之后的增量)

**无必改,意见 7 条。** 三个主场景经真实 `Layout.tsx` + 真实 `useWorkflowStageState` + 真实导航 store 的探针验证成立:从 novel/script/assets/workbench 进画布再返回、经首页换项目再进画布、项目重开直达画布阶段。

| # | 级别 | 位置 | 问题 | 处置 |
| --- | --- | --- | --- | --- |
| 1 | 意见(中低) | `ComfyCanvasSwap.tsx` 返回钮渲染条件 | 「运行态未知先不渲染」在生产不成立:画布组件挂载时引擎状态还没取到,首拍信号就是 `false`,引擎其实在跑时返回钮会先闪一下再消失;这个窗口里点一下会误跳阶段 | **已修**:「未运行」持续 400ms 才出钮,中途改口不出、引擎起来即刻收(`CANVAS_EXIT_SHOW_DELAY_MS`)。新用例「挂载首拍 false 随即改口 true → 不闪现」「差 1ms 还不出」在关掉延时时红、恢复后绿 |
| 2 | 意见(低,未证实) | `useCanvasStageExit.ts` 记录效应 | 不按水合门禁;项目 id 与阶段取自两个 store,StudioView 若在切换窗口里挂载,会把默认阶段或上一个项目的阶段记到当前项目名下 | 不改:启动落首页、进项目先等 `switchProject` 完成,主路径踩不到;后果只是返回落到一个合法阶段。已记为设计边界(design.md) |
| 3 | 意见(低) | 信号用例第 3 条 | `not.toHaveBeenCalledWith(true)` 靠桩件时序;远端配置异步解析,落地前本机引擎在跑会先报一拍 `true` | 只钉稳态(末次 `false`),注明中间一拍由防闪延时兜住 |
| 4 | 意见(低) | 信号用例第 1 条 | 两拍轮询在恒定桩下是装饰性断言 | 去掉;该条只钉「挂载首拍即 false」 |
| 5 | 意见(低) | 退避状态是单槽 | A、B 都有失败项时每次切回都清零重来,退避累积不起来 | 接受:没有刷屏、没有死锁,上限由切换频率决定 |
| 6 | 意见(低,未证实) | 退避闸模块级 | H3 批量的回收轮询(别的会话在途件)走同一个闸:退避到封顶时回收窗可能整窗零尝试,批量报「未到账」;条目随后仍由画布拍落账。毒项场景与改动前相同 | 记档;要不要让回收轮询绕闸属另一处的取舍,本任务不动别人的在途件 |
| 7 | 意见(低) | 契约测试 | 仍钉内部变量名与整句;行为例没覆盖「父进程先退也照写」 | 已改:契约全部改正则(变量改名不红,改名拷贝上验证过);补「父进程交出描述符后先退、孙进程晚写仍落文件」行为例 |
| — | 注释 | 消费器头注释 | 「5 秒起翻倍、封顶 60 秒」是名义值 | 注明按 5 秒拍点实际间隔约 9/14/23/41/64 秒,仍封顶 |

第二轮之后评审上限已用完;剩余未证实项(2、6)靠真机读数与时间检验。

## 装机验证读数(1203 10:02–10:15;用户令「打包覆盖安装,同步Windows」)

| 项 | 怎么量的 | 读数 | 证据 |
| --- | --- | --- | --- |
| Mac 打包链 | `npm run build:mac`(唯一入口) | 全绿:构建→签名→覆盖安装→装机冒烟过(`routes=6, workflowE2E=ok, assetVoiceFlow=ok, scriptAssetGenerationVoiceFlow=ok, pluginSettings=ok`);装机场 asar=包内 asar(`11ac2d20…`);签名有效,签名证书指纹=固定值,有效期到 2027-11-28;链尾零应用进程 | `.tmp/canvas-exit-fixes-1203/build-mac-095744.log`、`post-build-check-*.log` |
| 存盘 | 打包前后 `store_snapshot_guard.py audit` | 都是 12404 登记=12404 在盘,零差异(装机冒烟用隔离数据目录) | 同上 |
| 打包后规范门二 | `MYSTUDIO_SMOKE_KEEP_CLONE=1 … npm run smoke:workflow:background:project` | `ok=true`,六阶段全就绪,`failedStages=0`、`runtimeProblems=0`(此前因风暴超时是红) | `apps/output/automation/background-workflow-project-report.json` |
| AC2 返回钮 | 克隆里后台起装机版(DOM 域零求值 + 真鼠标 + 截图) | 引擎未起的分镜阶段页:`[data-comfy-canvas-exit]` 在,盒 x=24 y=40 宽 72 高 28(交通灯下方,不重叠),`aria-label=返回上一阶段`;真鼠标点击后阶段 `storyboard → assets`(回重挂前停留的「剧本资产管理」);停 5 分钟后钮仍在。**「引擎运行后钮不在」在克隆里看不到**(克隆里引擎起不来),由组件用例与真身信号用例把守 | `ev-100532/01-placeholder-with-exit.png`、`02-after-exit-click.png`、`verify.log` |
| R5-① 风暴 | 画布占位页停满 300 秒,数 sidecar 日志 `POST /comfy/bridge/reference` | **400×0、200×0**(修前同场景 5 分钟 5.4 万–5.7 万条 400);期间渲染进程存活(中途实查 1 个渲染进程 687 MB;唯一一条 `Renderer process gone` 是规范门二收 App 时留下的,早于本会话) | `ev-100532/sidecar-tail-hold.log`、`clone-logs-C21Muw/` |
| R5-④ 驳回行 | 往克隆项目库注入 1 条已驳回 + 1 条待审 h3 候选(S08),工作台页读 DOM | 驳回行 `<span>S08</span><span>已驳回</span><span>原因:…</span>`;待审计数 1 | `ev-rejected-101404/` |
| R5 E2BIG | 克隆 `logs/diagnostics` 里 `asset-batch-match` 起止与耗时 | 当日 16 轮(角色 11657 名、场景 20023 名、道具 2553 名)全部 started=completed,最长 99ms;克隆全部日志 `E2BIG` 零命中 | `clone-logs-C21Muw/diagnostics/` |
| R3 落文件 | 规范门二跑完看报告字段与文件 | 报告带 `appStdioLog` 路径;文件 21 KB(含 `Failed to load project file … ENOENT` 一类原文)。内容按模式扫描:无 `Bearer`/`x-manying`/`token=`/`controlToken` 字样;32 位以上长串逐类看过=UUID、系统临时目录名、一个 API 词。逐值比对做不了(克隆令牌件在冒烟退出时已抹) | `clone-logs-C21Muw/app-stdio.log` |

R5 三项的修复都是别的会话在工作树里的在途改动(未提交),本次 Mac 包=工作树,所以**含这三项修复**;Windows 包=已提交并推送的代码,见下。

## Risks

- R1 的落点 `ComfyCanvasStudio` 在图分析里是 HIGH 枢纽(StudioView 流程;`impact` 读数:直接调用方 2、受影响流程 1、模块 3)。缓解:主文件零改动,只动槽位包装与 Studio 视图两处挂载,新增逻辑放进独立钩子;可选回调,不传即现状。
- 多会话同树:动手前对每个要改的文件跑 `preflight_gate.py`,静默窗红先查写入者;提交只收本任务路径。
- 打包含他会话在途件(工作树即打包源):装机验证前核 `tsc` 与相关测试绿,否则报阻塞。
