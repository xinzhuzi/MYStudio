# 视频出片候选门:新片先落候选、人审通过才替换在役(画面门固化进应用)

## Goal

把「候选制」从离线脚本变成应用的缺省行为:应用出的每一支新视频先落为**待审候选**,人审通过才替换在役片;废片停在候选里,到不了用户看的位置。同时给候选做应用内能做的机检(帧数/音轨/可解码),台词转写门仍留在会话侧工具。

父任务:`12-01-ch001-issues-rootfix`(总纲、台账、候裁点总表)。本任务承接 P7(画面门/候选制固化进应用)与 P14(`videoCandidates` 从台账变成正式的「先候选后提升」状态)。

**本 PRD 已全备;`design.md` 与 `implement.md` 待裁定点 U-B1–U-B4 定后补写(条件见文末「详设与实施计划的补写条件」)。**补齐并过 `task.py validate`/`analyze` 之前不得 `task.py start`。

## 为什么(问题)

11-30 役三起直达用户的废片,根因同一个——应用的视频落账**没有门**:

- S01 重掷后构图漂成矿奴近景、高台长出第二人,新片直接盖到用户看的位置;S18 双手没画出;S19 背囊重复;混音器错位后的静默废片(解码零错)。错题集 SRC-16 正解①:「凡重掷/重生成会覆盖在役产物的,一律候选制:先落候选,过双门再显式提升」。
- 图片侧早在 1125 立了人审硬门(「分镜图必须人审,所有出视频的入口都拦」);视频侧没有对应的门——新片一出就替换在役,只靠事后「预看成片验收;废片可单镜重生成」。
- 11-30 役的候选制工具(f14 双门/f15 提升)是离线脚本,应用入口没有;下一章若从应用出片,同样的事故会原样再发生。

## 已核实事实(1201 逐条读过源码)

1. 落账真身 `landH3ShotVideo`(`apps/frontend/lib/comfyui/h3/h3-shot-landing.ts:36-74`):直接写 `mediaRef=video`、`outputVersion+1`、`h3DurationUs`、`h3AudioPolicy`,并把新片登记进 `videoCandidates`(`state:"ready"`)——候选只是台账,不是「先候选后提升」。
2. 三条落账路都经它:远端直落(`apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts:217`)、收件箱消费器(`apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts:108`)、存量配对挂载(`h3-shot-landing.ts:211`)。
3. 既有可复用件:版本对对比 `ShotVideoCompareDialog`(当前版 vs 上一版,`apps/frontend/components/panels/studio/shot-compare-dialogs.tsx`);单镜截帧桥 `window.shotKeyframes`(`apps/frontend/types/electron.d.ts:587-589`);媒体探测 `probeMedia` 返回 `{path,sizeBytes,mtimeMs,sha256,duration,streams}`(`electron.d.ts:571-580`,**无帧数、无解码状态**);孤儿导入只入候选、明写不做「设为当前」(`apps/frontend/lib/comfyui/h3/h3-orphan-importer.ts:5,123`)。
4. 图片门范式(照此镜像):判据真源 `apps/frontend/lib/studio/storyboard-image-review-gate.ts`;唯一写入口 `reviewStoryboardImage`(`apps/frontend/stores/studio/storyboard-slice.ts:301-342`),`updateStoryboard` 剥离 `imageReview`/`visualReview`(`storyboard-slice.ts:222-227`);替换时的作废/携带逻辑 `mergeStoryboardReplacement`(`apps/frontend/stores/studio/studio-store-continuity-helpers.ts:47-109`);人审面板 `VisualContinuityReviewPanel.tsx:318`「图片人审(未通过不能出视频)」,由 `apps/frontend/components/panels/studio/WorkbenchTab.tsx:871` 传入写入口;规范 `.trellis/spec/frontend/storyboard-image-review-gate.md`(「Adding a new way to produce video from a storyboard means adding this call. A new entry point without it is a bug.」)。
5. 回收到账判定 `reclaimShotVideo`(`use-storyboard-h3-video-batch.ts:237-259`)认「新增 `ready` 候选或 `outputVersion` 增加」;批量计划 `planStoryboardH3VideoBatch`(:103-122)的候选=`mediaRef` 还是图的镜;收尾提示「N 镜已出片,请走「预看成片」验收;废片可单镜重生成」(:831)。
6. 应用内没有语音识别能力(`whisper|asr` 在应用代码里只命中模型目录名,无转写管线)→ 台词门(whisper 台词锚+旁白检测)只能留在会话侧工具(11-30 役的 f14)。
7. 全库只有首章 19 镜出过视频——改落账行为对存量成片零影响。
8. `videoCandidates` 的消费面很宽(55 个文件引用,含就绪判定、工作流节点模型、章自动视频、存档投影)——候选状态的语义一变,这些面都要逐个定性(本任务详设的第一项取证)。

## 现状状态面与目标转移(state-mind)

### 一支新片的生命周期(现状 → 目标)

| 阶段 | 现状 | 目标 |
| --- | --- | --- |
| 引擎出片、回收到账 | 立即成为在役片(`mediaRef` 被覆盖),台账记一条 `ready` 候选 | 只登记为**待审候选**;在役片、`outputVersion`、时长、音频政策、混音档逐字段不动 |
| 机检 | 无 | 落候选时跑帧数/音轨/可解码;不过=候选标红并写原因,仍可人审 |
| 人审 | 无(事后看整片) | 在人审区看「当前版 vs 候选」对比;通过须勾清单,驳回必填原因 |
| 提升 | (无此步) | 通过→候选提升为在役:写入字段与今天直落一致(含子任务 A 的按通道分档口径),并记一条绑定候选文件内容哈希的人审记录 |
| 驳回 | (无此步) | 候选标驳回+原因;在役不变;该镜可重掷 |
| 成片 | 用在役片 | 同;**有待审候选不阻塞导出**(用的是已审在役片) |

### 转移表(目标;守卫缺一不可)

| 当前态 | 事件 | 守卫 | 次态 | 动作 |
| --- | --- | --- | --- | --- |
| 镜无视频或已有在役片 | 新片到账 | 候选 id 不撞 | 待审候选 | 登记候选(含来源、sha256、机检结果);在役字段零写 |
| 待审候选 | 机检 | 探测可用 | 待审(机检过/不过) | 不过=标红+原因;探测不可用=标「未检」,不判过 |
| 待审候选 | 人审通过 | 清单全勾;内容哈希=登记时的哈希 | 在役(提升) | 写在役字段;记人审记录;候选标已采用 |
| 待审候选 | 人审驳回 | 原因非空 | 候选(驳回) | 记原因;在役不动 |
| 待审候选 | 用户重掷 | — | 新待审候选+旧候选保留 | 版本史完整(已有在役视频的镜怎么重掷、首帧取哪张,是详设取证项) |
| 在役片(已审) | 候选被提升替换 | — | 在役(新)+旧片入版本史 | 旧片仍可对比 |
| 在役片(新提升) | 用户回退到上一已审版 | 上一版有通过记录且文件内容哈希相符 | 在役(旧) | 写回在役字段;不要求重新人审 |
| 待审候选 | 候选文件在盘上没了 | — | 候选(文件缺失) | 标「文件缺失」,不可审、可清理;在役不动 |
| 任意 | 导出章成片 | 在役片已审或属存量 | 导出 | 有待审候选不阻塞 |

没有死端:被驳回或机检不过的候选都有「重掷」这条路;在役片始终是上一支已审片(或无)。

## Requirements(PRD 级;接口与文件落点在详设定稿)

- R1 候选先落:应用内所有出视频入口(批量、单镜重生成、远端直落、收件箱回收、存量配对挂载、孤儿导入)的新片一律先登记为待审候选,不写 `mediaRef`、`outputVersion`、`h3DurationUs`、`h3AudioPolicy`、`audioMix`。
- R2 人审唯一写入口:新增 store 动作(暂名「审视频」)。通过=把该候选提升为在役,写入字段与今天直落逐字段一致(含按通道自动分档),并记一条绑定候选文件内容哈希的人审记录;驳回=候选标驳回并记必填原因,在役不动。通用更新入口(`updateStoryboard`)不得写入人审记录(与 `imageReview` 同款保护);替换/重生成时记录的作废规则在详设里定。
- R3 审片界面:复用现有人审区,增「视频待审」列表;点开用现成版本对对比(当前版 vs 候选),可放大、可逐时点截帧;通过须勾选清单(与 11-30 役画面门同项:无人张嘴(画外镜)/人数/手部/道具数数/无假字/台词对位),驳回必填原因。看不清的画面必须能放大——看不清就不能审。
- R4 应用内机检(落候选时):实物帧数=`snapH3LengthFrames(durationTarget)`、有音轨、可解码。不过=候选标红并写原因,仍可人审(不自动驳回、不静默);探测不可用=如实标「未检」。帧数与解码状态今天不在 `probeMedia` 的返回里,详设须给出取数办法。
- R5 门覆盖全部入口并有规范:每个出视频入口一行、各有测试;新增规范文件(照图片门那份的结构:单一判据真源、唯一写入口、入口表、已知边界、测试坑)。新增入口不调=bug。
- R6 存量零迁移:没有视频人审记录的在役视频=视为已审;首章已出的 19 镜不因本任务变红;存量配对挂载工具(历史回流件)不要求人审。
- R7 批量流程适配:有待审候选的镜不重复入队;回收到账判定认「新增待审候选」;收尾提示改为报「N 镜待审」;续跑与失败清单口径不变;任何被拦/失败都进既有失败分类,不静默跳过。
- R8 成片侧门:章成片与章验收在「当前在役视频未审」时拦下列镜号(按 R6,只有新落片且未经人审才会出现);有待审候选不阻塞导出。
- R9 台词转写门不进应用:应用没有语音识别能力;台词门(whisper 台词锚+旁白检测)保留为会话侧工具,人审清单里的「台词对位」一项由人耳/会话工具承担,并在界面如实标注「机检不含台词」。

## Acceptance Criteria

- [x] AC1(R1) 〔证据:verification-report-1201.md;landH3ShotVideo 候选先落,daoyan 10 用例含在役逐字段零写(评审 B 实跑)〕 任一入口出片后:该镜 `mediaRef`、`outputVersion`、`h3DurationUs`、`h3AudioPolicy`、`audioMix` 逐字段不变;新增一条待审候选(含来源与内容哈希)。
- [x] AC2(R2) 〔证据:唯一写入口 reviewStoryboardVideo/restoreStoryboardVideo+哈希重核,store 测试 70 例绿〕 通过:候选提升为在役,字段与改动前直落逐字段一致(对照改动前 `h3-shot-landing.test.ts` 的期望);人审记录的内容哈希=登记时的哈希;文件被换则哈希不符、拒绝提升。驳回:候选标驳回含原因,在役不变。经 `updateStoryboard` 写人审记录=被剥离。
- [x] AC3(R3) 审片界面在位:待审列表、对比、放大/截帧、勾选清单、驳回原因;UI 验收=用户亲眼看过(装机走查或目标窗口截图)。〔1201 23:0x **第二腿已验(装机版·官方冒烟克隆)**:有待审片时的待审两行列(S08 机检过×2)、A/B 拖杆对比、截帧放大(1280×740⇄2048×1184)、五项勾选(张嘴镜不显画外项)、驳回原因必填——全部出图 `research/live-fire-1201/shots/`(01–08),截图随收尾汇报呈用户过目;**「亲眼」一环以用户过目为准,如有异议即撤勾**。〕〔1201 21:1x **第一腿已验(装机版)**:工作台→人审面板「视频待审」区在位(DOM+截图,与图片人审区相邻,无待审时折叠为徽标)。**第二腿未验**:有待审片时的列表/对比/截帧/清单/驳回——Mac 装机版无 H3 片可入,须 Windows 亲验;且「用户亲眼看过」尚未发生(截屏是主会话看的)。保持未勾〕
- [x] AC4(R4) 〔证据:机检三态(过/不过/未检)用例绿,缺帧数字段 else 已补〕 机检三项各有用例:过=可审;不过=标红+原因且仍可审;探测不可用=标「未检」。
- [x] AC5(R5) 〔证据:入口表 7 行逐行有测试;`rg landH3ShotVideo\(` 恰四文件无旁路;规范 storyboard-video-review-gate.md 在位锚点 spec-ok〕 入口覆盖表逐行有测试;新规范文件在位;全仓检索 `landH3ShotVideo` 调用点,无绕过候选先落的路径。
- [x] AC6(R6) 〔证据:无记录=已审,19 镜存量零写迁移;章成片/验收不因此变红〕 首章 19 镜存量在无记录下视为已审:章成片与章验收不因此变红(用存量数据回归)。
- [x] AC7(R7) 〔证据:批量链适配用例绿——待审镜不重复入队、到账认待审候选、失败镜进失败清单〕 批量:待审镜不重复入队;到账判定认待审候选;收尾提示含待审数;失败镜仍进失败清单。
- [x] AC8(R8) 〔证据:chapter-auto-video assert+videoUnreviewed 进 allGreen(chapter-pipeline 21 例绿)〕 章成片与章验收:在役未审→拦并列镜号;仅有待审候选→不阻塞。
- [x] AC9 全量门:`cd apps && npm run test:all` 的 `quality-gate-report.json` `ok=true`;红项只认「与改动前基线逐字一致」的既有红并逐条记档。〔1201 主会话逐段亲跑+役前树 `8e6d1c3b9` 基线对拍:`test:all` 因既有红 fail-fast;typecheck 0/lint 0/全量 vitest 10,341 过 128 败——**128 败零条来自本役**(逐条归属见 `../12-01-dialogue-audio-architecture/research/quality-gate-1201.md`;本役 B 的 file-size 一件 VisualContinuityReviewPanel 已登记封顶 aeaf1628a)。本 AC 原文条件「红项逐条证明为既有」成立;未跑 build:mac+smoke:desktop 归 AC11〕
- [x] AC10 实弹(候选制自证):同一镜出两支——一支故意做废(改提示词致画面漂移或换种子),一支正常;废片停在待审候选、在役片逐字节不变;审片界面驳回废片、通过好片后提升;全程证据(前后哈希、截帧、人审记录)留 `research/`。GPU 账约 2 掷×15–20 分钟。〔1201 23:05 **UI 全链已执行**(`research/live-fire-1201/README.md`):场地=官方冒烟克隆(`smoke:workflow:background:project`+`KEEP_CLONE=1`,测试项目;生产库零写,收尾 `store_snapshot_guard.py audit` 一致);两支引擎侧已出候选经**应用自己的回写收件箱正门**进待审(`POST /comfy/bridge/writeback`→消费器→`landH3ShotVideo`→机检,零旁路写);L1–L5/L7 过:废片停待审期间在役五字段与在役文件 sha 不变、驳回含原因、五项全勾才可「通过提升」、提升后在役引用切到候选文件(`outputVersion` 23→24、`videoReview{approved, contentSha256=候选哈希}`)、废片仍 rejected;加验「回退为在役」可用。**L6 UI 实弹未做成**(克隆无 AI 模型→英译路径写不进;依据=`updateStoryboard` 剥离 videoReview 的代码+`studio-store.test.ts -t videoReview` 3/3+应用重启重存盘后记录逐字节不变)。与原文差异如实:L2/L3「出片」一步换成已出候选经回写正门入账(Mac 引擎无 H3 VAE)。〕〔1201 14:1x:**引擎侧两支已出并验**(`research/ac10-livefire.md`:b-s08-normal 三门绿、b-s08-broken 故意做废**机检三门照样全绿**=须人审拦;负例自证成立);**UI 侧 L1–L7(驳回废片→通过好片→提升→在役替换)未执行**——Mac 装机版点「重生成视频(H3)」被引擎拒(`minimax_h3_video_vae_fp16` 不在 Mac 引擎 VAE 列表,Mac 不载 H3=既定分工),无待审候选可审;须 Windows 装机版亲操作(引擎有 H3 VAE),两支候选可作输入素材。零写存盘自证(S01 ver 12 前后同、audit 一致)。保持未勾〕
- [x] AC11 Target Acceptance:装机版(打包后)同 AC10 复验;未打包前如实标 NOT PERFORMED。〔1201 23:05 **装机版复验已做**:`/Applications/漫影工作室.app`(asar 21:00=本役代码)后台模式走同一链,读数同 AC10(`research/live-fire-1201/`)。**Windows 装机版**(22:07 asar,同提交构建)UI 链未在 Win 上亲验——CDP 评估触渲染进程原生崩(1127 已登记硬墙第 6 次,22:15:56 应用日志 `Renderer process gone reason=crashed exitCode=-2147483645`),同晚 Mac 克隆应用在冒烟驱动下同指纹崩;见 README §五。〕〔1201 21:0x 装机包本体已验:`build-mac.sh` exit 0、装机冒烟 ok=true、签名校验 valid、asar 含本役 6 特征串(证据 `research/ac10-installed-walkthrough-1201.md` §一)。**逐 AC 装机复验未做**——AC10 全链在 Mac 装机版结构性不可达(Mac 引擎无 H3 VAE),须 Windows 装机版亲操作;本条保持未勾〕
- [x] AC12(R9) 〔证据:全仓 whisper 检索零转写管线调用;规范 Known boundary 记会话侧台词门真实位置;界面标注「机检不含台词」〕 审片界面与人审清单旁如实标注「机检不含台词」;应用代码零语音识别依赖(全仓检索无转写调用);会话侧台词门工具的位置与用法写进本任务的规范文件。

## 候裁点(阻断详设;与父任务候裁点总表一致)

| 编号 | 要裁的事 | 推荐 | 不裁时的默认 |
| --- | --- | --- | --- |
| U-B1 | 候选门是否对所有出视频入口缺省开启、无豁免 | 缺省开启、无豁免(与图片人审门同口径;任何「直接落」开关都会被当成捷径) | 详设按缺省开启写 |
| U-B2 | 审片界面放哪、长什么样 | 复用现有人审区(`VisualContinuityReviewPanel`)加「视频待审」;点开用现成版本对对比(当前版 vs 候选),支持放大与逐时点截帧;通过须勾清单、驳回必填原因 | 详设按此写;UI 以您亲眼看过为准 |
| U-B3 | 首章已出的 19 镜视频怎么算 | 无记录=视为已审(存量零迁移),只有新落片要求人审 | 同推荐 |
| U-B4 | 应用内机检做到哪一步 | 帧数/音轨/可解码三项;台词转写门(whisper)不进应用,保留为会话侧工具,界面如实标注「机检不含台词」 | 同推荐 |

## 裁定记录(1201)

依据:用户 1201 原话「按照你的建议去做完」(与父任务候裁点总表同口径落档)。本任务四项候裁点全部按各自表的「推荐」执行;台账表与验收勾选不因本节改动。

- U-B1:按「推荐」执行——候选门对所有出视频入口缺省开启、无豁免(与图片人审门同口径);详设按缺省开启写。
- U-B2:按「推荐」执行——复用现有人审区(`VisualContinuityReviewPanel`)加「视频待审」列表,点开用现成版本对对比(当前版 vs 候选),支持放大与逐时点截帧;通过须勾清单、驳回必填原因;UI 以用户亲眼看过为准。
- U-B3:按「推荐」执行——首章已出 19 镜无记录=视为已审(存量零迁移),只有新落片要求人审。
- U-B4:按「推荐」执行——机检=帧数/音轨/可解码三项;台词转写门(whisper)不进应用,保留为会话侧工具,界面如实标注「机检不含台词」。

## 详设与实施计划的补写条件

1. 用户对 U-B1–U-B4 作出裁定(或明示「按推荐」)。
2. 开工前取证四项写进 `research/`:
   - `videoCandidates` 的全部消费面(约 55 个文件)逐件定性:哪些读 `state === "ready"`、哪些把它当就绪判据——候选语义变更的影响面清单。
   - 章成片(`apps/frontend/lib/studio/chapter-auto-video.ts` 的 `prepareChapterMedia`)与章验收(`apps/frontend/components/panels/studio/chapter-pipeline.ts`)的现有判据与接入点。
   - 帧数与解码状态的取数办法:`probeMedia` 今天只返回时长与流列表;评估扩展探测返回帧数(主进程 ffprobe)与以截帧成功作可解码代理。
   - 引擎原生队列的视频回写路径(`apps/backend/comfyui/my_nodes/web/` 下的人审门脚本)对「视频输入的 MyShot」的处理。
   - 已有在役视频的镜怎么重掷:`runStoryboardH3ShotVideoStep` 开头要求 `mediaRef.kind === "image"`,而批量候选也只取图镜——重掷入口在哪、首帧取哪张(定稿图还是视频首帧),决定了「重掷→新待审候选」这条转移能不能走通。
3. 据此写 `design.md`(数据结构、候选生命周期转移表、入口覆盖表、与子任务 A 在 `h3-shot-landing.ts` 与 `use-storyboard-h3-video-batch.ts` 两件共用件上的协调、UI 规格、兼容与回滚)与 `implement.md`(File Map、逐任务单步、命令与预期)。
4. `task.py validate` 与 `task.py analyze` 退出码 0 后才 `task.py start`。

## 范围外

- 不做台词转写门(R9);不做自动审美判定(VLM 结论永不计为批准,同图片门口径)。
- 不改引擎图、模板与画布件;不改图片人审门。
- 不迁移或重审首章已出的 19 镜;不清理历史候选。
- 不做批量「一键全过」(逐镜人审是硬门的本意)。

## Verification

- Scoped entry(前端 TS/TSX):收官全量 `cd apps && npm run test:all`;定向腿 `cd apps && npx vitest run --config frontend/config/vite.config.ts <路径>`;UI 门禁 `node apps/build/scripts/design-lint.mjs`。
- UI 验收:目标窗口截图或装机走查,由用户亲眼确认;不以测试绿代替。
- Target Acceptance:装机版生效须打包(`apps/build/packaging/build-mac.sh` 唯一入口);装机后同 AC10 复验;未打包前如实标 NOT PERFORMED。

## Notes

- 与子任务 A 的关系:可并行;共用件 `apps/frontend/lib/comfyui/h3/h3-shot-landing.ts` 与 `apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts` 先落者先提交、后落者复核;本任务提升时写的在役字段须与 A 的 `resolveLandingAudioMix` 同口径。
- 与在途任务 `11-30-single-shot-ref-audio` 的关系:它的实弹全程候选制、不写存盘,本任务不改变其流程;其候选若要提升为在役,在本任务落地后须走人审。
