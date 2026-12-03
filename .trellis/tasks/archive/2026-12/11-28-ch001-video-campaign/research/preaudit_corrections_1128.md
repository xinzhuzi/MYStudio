# 预检更正与补充取证(2026-11-28 晚,规划阶段只读;执行者=ZCode「第一章视频」会话)

本档更正 `preaudit_summary_1128.md` 与 prd 初稿里的几处事实,并补充规划需要的新事实。全部来自直接读数据家 `/Users/zhengbingjin/Project/IP/MA` 的存盘、产物与应用源码;读法逐条附后。执行时逐项重跑,不凭本档下结论。

分析脚本(只读)在数据家 `backups/store/ch001-campaign-plan-1128/scripts/`:shot_graph_survey_1128.py(定稿内嵌请求图)、audio_survey_1128.py、duration_survey_1128.py(配音与镜长)、asset_rows_survey_1128.py(资产行)、shot_object_dump_1128.py(镜对象字段)。

## 一、更正预检的三处

### 更正 1:配音不是「全章一个旁白声」;预检对 speakerId 的解读也不准
- 读法:`audio_survey_1128.py`,逐镜读 `speakerId`、`voiceStyle`;再读应用源码 `apps/frontend/lib/studio/chapter-voiceover.ts`(`resolveCanonicalSpeakerId` 110–135 行、`assertStoryboardSpeech` 232–283 行)与 `storyboard-tts-runner.ts`(245 行、475–483 行)。
- 事实:19 镜里 **15 镜的 `speakerId=narrator`**,**4 镜是角色通道**——S09、S14=管事(`character:char_1787327128050_yqmk07m`),S10、S11=独孤剑尘(`character:char_1780298212338_ld9bmar`)。后端全是 `qwen-coldstart-multi`,`requiresFixedVoice` 全为 true。
- `speakerId=narrator` 不等于「同一个嗓音」。应用注释原话(232–244 行):「narrator 代读形态(1029 存量主形态):镜 speaker 字段就是该角色、speakerId 走 narrator 通道(配音经 tts.json 档案而非 speakerId 选声)」。风格文本上,旁白通道的镜是「电影级中文旁白，<情绪>…」,角色通道的镜是「中文角色对白，<情绪>…」。
- 旁白通道内部是否按说话人分嗓音,取决于配音档案。`store/tts.json` 现在是空的(voiceProfiles、voiceLines、bindings 都是 0 条),规划阶段没有听音频核实,不能断定。
- 所以 S03、S06、S15 三镜(都是旁白通道)「两个人的话挂在一个人名下」的后果,能确定的是**归属错**(分镜表的说话人栏与台词前缀、两句之间没有换气停顿);是否还有嗓音错配,规划阶段没有证据。prd 初稿 F3「配音会按错的人声念」不成立。
- 多人一镜的写法与校验:`lines` 多行即多段话,须带 `speechUtterances`;角色名的话走旁白通道时必须同时带 `speechSpeakerFallback: "narrator"`,否则应用校验报「角色身份不能隐式归旁白」(269 行)。应用自己的派生函数在 `unknownSpeaker: "narrator"` 时会带上这个标记。

### 更正 2:语速全部达标
- 读法:`duration_survey_1128.py`,口播字数(去标点)÷ 配音文件实测时长(`shotAudioBindings[0].sourceDurationUs`)。
- 事实:19 镜语速 2.5–4.55 字/秒,最高 S05 4.55,没有一镜超过 4.6 的门。预检里「S05 5.1、S07 5.2、S16 5.2、S06 4.7」是按镜长粗算的,作废。

### 更正 3:「金水河·夜雾(客栈窗景)」的父场景是「金水河」不是「金水河码头」
- 读法:资产计划分片 `chapters/chapter-001/script-plans-001-e844822e.json`,`state.scriptPlans[0].derivedAssetPlan`。
- 事实:该条 `parentAssetId` 原文就是「金水河·夜雾（客栈窗景）」(状态「场景时间态（铁灰雾/对岸矿场灯点）」,原因「Sc5，与Sc1同河呼应」)。场景库里有「金水河」行(id `scene_1780296482374_koqmk1b`,行图是一张暮色泊船图),它才是父场景。应用一键衍生链对不上这条,是因为提取批次的场景名是「金水河码头」而不是「金水河」。

## 二、新查出的问题

### 新 1:6 镜配音被镜长截断,合计 14.06 秒
配音绑定区间按镜长截(`shotStartUs + durationUs` < 配音文件长度),多出来的话播不到:

| 镜 | 镜长(秒) | 配音文件(秒) | 绑定止(秒) | 被截(秒) |
|---|---|---|---|---|
| S06 | 12 | 12.94 | 11.36 | 1.58 |
| S07 | 7.5 | 11.04 | 6.96 | 4.08 |
| S09 | 9 | 10.60 | 9.00 | 1.61 |
| S10 | 11 | 11.88 | 10.01 | 1.88 |
| S16 | 9 | 10.68 | 8.61 | 2.06 |
| S18 | 10 | 12.42 | 9.58 | 2.85 |

- 成因(读源码):镜长由上游目标时长决定,不随配音走——`apps/frontend/lib/studio/chapter-voiceover.ts` 的 `resolveDurationTarget`(给了时长就用给定时长;没给才按口播字数÷4+0.4 估);`apps/frontend/lib/studio/storyboard-tts-runner.ts` 生成配音后不改镜长。10-28 台词改长后镜长没跟着调。
- 19 镜镜长合计 191.7 秒。

### 新 2:S09 也并了两个人的话
S09 `lines`=「管事：识字么？认得几个，行。吐纳呢，讲过几堂？也好。上去讲引气，半个时辰——粥，可不等人。」。剧本文件里是管事与独孤的三问三答,「认几个」是独孤的答话(「上去」是管事说的)。现行写法把答话并进了管事一句里,读起来也能当管事一人的话,属判断题,交用户裁。

### 新 3:S10、S11 的声线指向一个不存在的角色行
`speakerId=character:char_1780298212338_ld9bmar`,`store/characters.json` 里没有这个 id(独孤剑尘现行行是 `char_1780296482373_nh4qana`)。现有配音文件不受影响;这两镜若重配配音须先把声线改指现行行。

### 新 4:19 张定稿的参考图只带角色图,道具从没进过参考
读法:`shot_graph_survey_1128.py`,读每张定稿 PNG 的 tEXt「prompt」块。
- 每镜 1–3 张参考图,全是角色图;外加 S01–S04、S17 的旧版青盐鞭图(`青盐鞭_681a4c9a.png`)。灵矿、竹筹、凝血草、油布剑包、碎灵石在定稿里只靠提示词文字描述。
- 赵四:S01、S02 喂的参考图是资产库里文件名带「袍旧版」的那张(`role/赵四/监工赵四,赵四_袍旧版_2026年10月21日.png`),画面里赵四穿白袍(19 镜总览图上看到的);导演计划写的是「青灰短褐」。资产库里另有一张 `role/赵四/监工赵四,赵四_监工赵四_c3c92dfb_2026年10月21日.png`;角色库里带图的那行叫「监工赵四」(`char_1780296482373_lagh81z`),主图 `角色设定图/1791994913120_u3nof5.png`——这三张哪张是现行造型,规划阶段没看图定,**执行时看图比对后再定赵四参考图用哪张**。S17 画面里有一名浅袍男子,但该镜没喂赵四参考图,是文字生成的。
- 铁山:S05–S07 喂的是素材库图 `role/铁山/铁山_2e5e98fb.png`(8 月 22 日);角色行主图是四视图 `角色设定图/1792069602758_25j442ag1i.png`。
- 请求图结构:参考图经 `ImageScaleToTotalPixels`(节点 16/17/18)接 `[4015] MyQi21FastEncode` 的 `images.image_1/2/3`;采样器 `[7500]` 40 步 cfg4;Gem② 尾段(节点 504、8100–8124)。19 张定稿里**最多用到 3 张参考图**;分镜线上没有带第 4 张参考图的实弹记录,本役按「每镜不超过 3 张」设计。
- 道具行现状:12 件是 11-28 新图(`prop-chapter-001-1`…`12`);凝血草(`prop_1791824472475_knx52`)、碎灵石(`prop_1787327128051_kdqhm`)两件基础图仍是 10-15 的旧图。

### 新 5:镜对象的参考清单是旧一代,且刷新受「已批准场景版本」约束
- `orderedReferenceManifest` 是对象列表(每条带资产 id、版本 id、内容指纹、批准指纹)。S05–S11 的首条场景仍是「金水河码头」,S17–S19 是「金水塾馆」,与场景语义不符。
- 应用怎么生成它:`apps/frontend/lib/studio/image-workflow/continuity-landing.ts` 的 `buildStoryboardContinuityLanding`(158–264 行)是纯函数——输入镜对象、图工作流(连到成图节点的参考节点)、连续性版本表、全章分镜,输出参考清单+连续性状态;**解析不出场景版本就返回 null**。
- 版本表现状(`store/studio-workflow/assets-versions-2b96d2f1.json`,33 个版本、30 个资产):有已批准场景版本的是金水河码头、金水塾馆、悦来客栈、悦来客栈斗室、金水河;**当铺街与塾馆巷口两场没有已批准的场景版本**——顺风街当铺行(`scene_1780296482373_awn6v1j`)、道口镇当铺街行没有版本;「道口镇街巷」有一条但 `approved=false`;「塾馆巷口—长街」行(`scene_1791868560121_9z5gdlt`,关联第二章)没有版本。「客栈最里间」行(`scene_1791861111891_okm5357`)也没有版本,客栈场能靠「悦来客栈」行的版本解析。
- 落库工具 `e9-persist.py` 不碰指纹覆盖的字段,所以上一役重出的镜清单没刷新。

### 新 6:改剧本文件会牵动提取批次与资产计划的「剧本指纹」
- 提取批次(`entity-extractions-001-d32f20eb.json`)和资产计划都带 `scriptFingerprint`。应用在 `ScriptAssetGenerationTab.tsx`(184–190 行)、`storyboard-asset-binding.ts`(599–610 行)、`workflow-asset-derivation-model.ts`(184–185 行)拿它与现行剧本指纹比,不等就提示「提取落后于剧本」。
- 重跑提取会整体替换批次名单(上一役手工补进去的 10 个道具名会丢)。所以剧本文件一改,必须同时给批次和计划重新盖指纹——用应用自己的 `scriptPlanSourceFingerprint(episodeId, scriptText)` 算。
- 应用的「剧本」读的就是 `novel/drama/chapter-001_漫剧.md`(`entity-extraction-input.ts` 的 `dramaRelativePathForChapter`)。

### 新 7:镇街名称的小说依据
`novel/chapters/chapter-001.md`(9085 字):「道口镇」12 处(镇名),「顺风街」1 处(「镇北顺风街的铺面陆续卸门板」),「当铺街」0 处;当铺是「通天宝阁在此地的外门」。所以提取批次的「道口镇当铺街」与场景库的「顺风街当铺」是同一个地方的两个叫法,场景库里这两行都在(`scene_1792510150075_rxoyaxi` 关联第一章、`scene_1780296482373_awn6v1j` 关联第一章,两行都有图)。另:S17 的场景(塾馆巷口夜街)对应场景库「塾馆巷口—长街」行(关联第二章,有图,无已批准版本);盘上另有一张 `workflow-images/assets/scene/scene-1027-塾馆巷口夜街.png`,不属于任何行。

### 新 8:应用的台词格式支持一镜多人
`chapter-voiceover.ts` 的 `parseStoryboardSpeech`(213–229 行):`lines` 一行一句「角色（语气）：台词」,多行即多段话;`buildStoryboardVoiceoverItem`(53–88 行)据此派生 `speechUtterances`、`speaker`、`speakerId`(取首句)、`line`、`ttsSpokenText`、`voiceStyle`。现行 19 镜都没有 `speechUtterances` 字段(10-28 改写时并成了单人)。

### 新 9:应用对「离线改了源」的自愈行为
`apps/frontend/stores/studio/studio-store-continuity-helpers.ts` 的 `healStaleFingerprintDrift`(197–219 行):水合时存档指纹≠现算指纹且已有产出 ⇒ 标脏(`stale=true`)、画面审核回待审。`storyboardSourceFingerprint`(133–153 行)吃这些字段:episodeId/index/trackKey/duration/prompt/videoDesc/assetIds/shouldGenerateImage/orderedReferenceManifest/sourceEvidence.scene/shotSemantics/cinematic/continuityState(去 inputFingerprint)/lines/speakerId。**不含** promptOverride、mediaRef、参考节点。

### 新 10:落库与核对工具的复用边界
- `.zcode/workflow-drafts/e8-verify-regen.py` 的 `check`(73–137 行):成图须是 `_dugu-regen/sNN-regen<后缀>.png`、2048×1152、透明≤1%、>1MB;`_work/sNN-expected<后缀>.txt` 在场就逐字比对内嵌节点 400;内嵌图与 `_work/sNN-request-regen<后缀>.json` 逐节点相等;扫旧词表(OLD_WORDS,含「素净」「无纹样」「无配饰」等);首尾须是「绘制一张全新的单格剧情画面」「画面以全新构图呈现」。
- `e9-persist.py`(392 行):写入前三处一致、`stale is False`、来源指纹一致(271–275 行);参考图对账表 `KNOWN_REFS`(166–173 行)只认独孤海报/背面单格/晏燎正视图,补建的参考节点写死 `assetType: "character"`(208 行)。本役要带道具参考,须做战役变体。
- `q8-edit.py` 的裁切模式(129–142 行)支持任意尺寸的图:`--crop x0 y0 x1 y1 --scale N` 裁一块放大去改,`q9-crop-apply.py` 缩回原位羽化回贴,区域外像素逐位相同(断言)。可用于 1632×1632 的角色四视图。
- `q1-build-fire.py`(139–146 行)是参考槽的写法样板:槽位 (10,16)(11,17)(12,18),不用第 3 槽就物理缺席。

### 新 11:19 镜的图工作流对象不在存盘里(落库设计的前提被推翻)
- 读法:列出 `chapters/chapter-001/image-workflows-*.json` 里全部工作流的 id,再与 19 镜的 `imageWorkflowId` 逐一对照。
- 事实:两片图工作流共 19 张,全是 8 月的旧货(id 形如 `image-flow-1787…`、`image-flow-17880…`,各以 `target.id` 绑一个分镜);分镜行记的是 11 月那批(`image-flow-1794714106724-…` 到 `image-flow-1794714327695-…`),**19 镜的图工作流和成图节点在存盘里一个都对不上**。S01–S07、S15–S19 的 `imageWorkflowNodeId` 本来就是空的。
- 找过的地方都没有:章目录(含备份后缀文件)、`backups/` 全目录、`backups/store/shard-trash/`、外接盘现存的唯一一份快照、重建役 `ch001-rebuild-1128/` 的分析与各备份——搜 S05 的工作流 id `image-flow-1794714257560-fs031i`,只命中央视分镜行与重建役的覆盖层、分析文件。存盘规范第七节也记着「11 月那 19 个图工作流对象未找回」。
- 影响:上一役落库工具 e9-persist.py 靠「找到成图节点回写」才落得下去,现在没有节点可写;它的图工作流侧指纹断言也无处可查。本役落库只写分镜媒体引用(含首帧镜像)、素材库条目、手写提示词;参考清单用「按实投参考图临时拼的图」去算应用的 `buildStoryboardContinuityLanding`(纯函数,只读图对象的 target/nodes/edges)。
- 分镜行直接引用图片文件(`mediaRef.path`),不经图工作流。

### 新 12:S08 与 S05–S07 的场景语义 id 不是同一个
S08 的 `shotSemantics.sceneViewpointId` 是 `shunfeng-street-day-v1`,S05–S07 是 `shunfeng-street-pawnshop-day-v1`,画面都是白日当铺街。统一名称时一并对齐。

## 三、衍生资产候选的现状与应用的判定逻辑

**应用怎么判一条衍生资产「还要不要出图」**(`apps/frontend/components/panels/studio/collectDerivedAssetGenerationTasks.ts` 54–180 行):
- 先用解析器把计划的 `parentAssetId` 解析成一个实体;解析不到就记「未匹配」。
- 角色:在解析到的行上找名字等于计划状态文字的变体;变体不存在、或变体已有图 ⇒ 不出图(静默跳过)。
- 场景:找 `parentSceneId`=该行且 `viewpointName`=状态文字的视角变体行;已有图 ⇒ 不出图。
- 道具:找 `parentId`=该行且 `category`=状态文字的衍生行;已有图 ⇒ 不出图。
- 解析器(`derived-asset-sync.ts` 137–197 行):名字整名精确、或取首个「·」前段精确,等于批次里某个实体的名字或 id 才命中。

**提取批次里实体挂的行 id**(entity-extractions 分片,revision 3):不少实体挂的是 `char-chapter-001-N`、`scene-chapter-001-N` 这类占位 id,三个库里并没有这些行(如苦力、妇人甲、妇人乙、宗门弟子、道口镇当铺街、悦来客栈最里间、北境城墙下);「赵四」挂的行 `char_1792470597278_nbze83l` 存在但无图;带图的那行叫「监工赵四」。「铁山」实体挂的行 id `char_1793286000000_tieshan` 不存在;「断臂散修」实体挂的是现行行 `char_1789369182124_g41cy9n`(别名含「铁山」)。剧本资产页照样显示出图,是靠页面自己的名字匹配回退。这就是全量审计里说的「id 与名字不一致=别名映射,不算错」。

**三条没落地的对不上在哪**:计划第 4 条「铁山·断臂散修」按前段「铁山」命中的实体挂着不存在的行;第 6 条「金水河·夜雾（客栈窗景）」前段「金水河」不是批次场景名;第 11 条「灰白碎灵石」整名不等于批次道具名「碎灵石」。

- 碎灵石三态:候选 P1 可用(文生图,道具型,1:1)。
- 金水河·夜雾(客栈窗景):纯文字生图两轮四张(S1–S4)全不可用——模型自行加了大片红叶树、橙红山体、亮灯楼阁,与初春时令和「对岸矿场灯点」不符。同一思路失败两次,换法:拿已入库的码头场景图做单图指令编辑(`q8-edit.py`,改成夜雾+窗框)。
- 断臂散修·左断臂白布透发黑血浆:整图重画两张(C1、C2)全不可用——断口下悬着一段缠布的前臂和手。确定走局部修件:以基础四视图 `角色设定图/1792069602758_25j442ag1i.png`(1632×1632)为底,只改各视图的左断臂处。
- 应用给衍生图起路径的规则:`apps/frontend/lib/studio/chapter-paths.ts` 的 `assetImageRelativePath`(45–55 行)——`workflow-images/assets/<章号>/<资产类型>/<文件名>`。现成样板:晏燎基础造型变体图 `workflow-images/assets/chapter-001/character/var_1791852604542_kcjhd8u-晏燎-…-1791861705035.png`;衍生道具行样板 `prop-derived-chapter-001-guiyuan-half-drawn`(isDerivative/parentId/category);场景视角变体行样板 `scene-derived-chapter-001-yuelai-room-talk`(isViewpointVariant/parentSceneId/viewpointName)。

## 四、视频段的既定口径(来自 11-25 收尾役的契约,本役照用不改其脚本)

- 视频由用户在应用里点:单镜入口「分镜视频生成 → 单镜视频生产 → 该镜的 H3」;出片回库后该镜 `mediaRef.kind` 变成 video。先试 S08,用户认可后再发其余 18 镜。
- 门检 `apps/build/scripts/campaigns/ch001_video_gate_1125.py`:G1 首帧在盘 + 人审门(`imageReview` 已批准、「具名角色各只出现一次」已确认、内容指纹与盘上图片字节一致);G2 三查;G3 引擎与窗口(队列空);G4 回收路径。人审只能用户本人在应用「视频工作台」的「分镜视觉连续性人工审核」面板点。
- 后检 `ch001_video_postcheck_1125.py`:视频时长与 `durationTarget` 差 ≤0.1 秒、3840×2220、有音轨。
