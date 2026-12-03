# S05–S07 人物长相与嗓音跨镜不一致:修复计划(1203,评审后修订版)

> 任务档:`.trellis/tasks/archive/2026-12/11-30-ch001-baked-audio-subtitle-sync/`;根因见 `docs/错题集/作图错题集.md:845-850`(F-28)。
> 本文只写计划,一步没执行。写作与修订时只跑了只读命令(读文件、rg、ls、ps、sha256、ffprobe、ffmpeg 解码到空输出、只读加载引擎门禁模块、curl GET 引擎的 /view、/queue、/system_stats);没发任何渲染、没起停任何进程、没写存盘、没连 Windows。
> 工具的命令形态都读过源码头注与参数校验(出处写在步骤里);没读到的写「待核实」。三份勘察(关键帧、声线、落库)和第一轮评审给的事实,凡我没亲自核过的,都注明出处。

## 结论与范围

**一句话结论:两个毛病要分开修,都是「重出 + 换入正式位」,没有只改几个字就能修好的路。换入正式位之后,打开应用能看到的是分镜图和工作台里的在役片;成片要在 Windows 上重合成一次。**

| 毛病 | 为什么会这样 | 怎么修 | 代价 |
|---|---|---|---|
| 长相对不上 | 三镜定稿图各画各的,参考图只有角色设定图,没有上一镜的定稿;提示词没把脸型、发髻、断臂左右写成三镜一样的句子(作图错题集:848) | 重出定稿图:后一镜把前一镜的新定稿接成参考图,提示词里写一段三镜逐字相同的「人物不变量」 | 每张图约 9 分钟,每镜出 2 张候选 |
| 嗓音对不上 | 片内声是视频模型逐镜自己合成的,没给任何声音参考;两镜唯一的差别是情绪词(冷酷对峙/绝望)(声线勘察一-3~5) | 重出视频,用应用的「精确锁音」把现成的配音 wav 灌进片内;先试最难的双人镜 S06,给用户听 | 每镜约 17–20 分钟 |

**范围:S05、S06、S07 三镜一起修,不只修用户点名的 S06、S07。** 理由有两条,都有出处:

1. 嗓音:铁山 S05 对 S06 的片内声中位基频是 186.3 对 247.0 赫兹,差 4.9 个半音,比钱掌柜 S06 对 S07 的 3.3 个半音还大(`fix-1201/evidence/s05-s07-voice-stats-1202.json`,任务书给的数)。只修 S06、S07,S05→S06 这个切点上铁山还是两个人在说话。
2. 长相:铁山的头发三镜三样(S05 大圆髻、S06 束起看不到髻、S07 高髻加白绫带);S06 左肩残端下面吊着一截发黑的血布筒;S07 抓碎银的那条手臂是完整的、有手。我自己打开了 `S07-final-1128.png`、`/tmp/ch001-s0607-plan/s07-tieshan-arm.png`、`c-s07-tieshan-head.png`、`s07-zhanggui-head-2x.png`、`s06-zhanggui-head-2x.png` 和 `evidence/s06-s07-character-consistency-1202.jpg` 看过,和关键帧勘察的描述一致。S07 那条手臂按人物朝向推断是他的左臂(设定是左臂断):关键帧勘察、评审员和我三方独立看图结论相同,但没有机器证据,仍请用户看图确认。

S05 要不要纳入最终由用户定(见「需要用户拍板的取舍」第 1 条);本计划按三镜写,只修两镜时把 S05 的步骤去掉即可(S07 依赖 S06,谁都不依赖 S05)。

**「放到正式链接、打开软件就能看到」在本计划里指什么:** 把三镜的**分镜图**和**在役片**换到应用真正读的那两个位置(存盘分片里的 `keyframes[0].mediaRef` 和 `mediaRef`,加上它们指向的盘上文件),再在 Windows 上把正式成片重合成一遍。每个界面会显示什么、哪两处不会显示新片,见「落库、可见性与两机同步」。

**现在的四处阻碍(动手前必须先解决):**

- **写盘和出片都要应用不在驾,而在驾的那个实例是别的会话的。** 写盘工具(提升、补哈希、人审批准)全部要求应用零实例;离线出视频的工具 `f-h3-video-batch-ff.ts:200-202` 连候选模式也在启动时查一次应用不在驾。写这份计划的 12-02 深夜,在驾的是另一个 ZCode 会话 22:49:32 带调试口拉起的实例;12-03 复核时已经不在驾。**执行当时要重新认**:完整命令行、父进程、是谁起的;只结束自己起的,或用户当场授权结束的,按进程号逐个,不连带杀别的进程(规程 `live-store-no-direct-write-guide.md:126`、`:145`)。出定稿图(f1/f2)不查应用。
- **引擎是串行的,而且是多会话共用的**:出图和出片都投 Windows 引擎 `http://192.168.0.101:17000`(12-02 深夜只读查询:队列 0 运行 0 排队,ComfyUI 0.46.3,RTX PRO 4000 Blackwell)。每个渲染批次之前要按多会话 Windows 控制协议查锁、查在途、拿 L2 锁(`.claude/CLAUDE.md:185-186`)。三镜串行约 2–2.5 小时显卡时间。
- **AudioLock 的口碑**:用户 12-02 听过 S03 的锁音候选后说「现在的正式片更好」(`.trellis/tasks/12-02-installed-smoke-four-issues/prd.md:349、353、368`,声线勘察给的出处),原因没记录;锁音候选在参考音频结束后有一段 400 赫兹纯音(我复量 S03 候选:第 8–11 秒主频 400 赫兹、380–420 赫兹带占能量 82.3–82.6%);它还会驱动画中人物张嘴(S19 负对照,`.trellis/tasks/archive/2026-12/11-30-single-shot-ref-audio/prd.md:8、48`,我读过)。所以**声音这条必须先试一镜、给用户听过再铺开**。
- **Windows 那头没核实**:应用是否在驾、清单现值,本次没连机。推送脚本遇到 Windows 应用在跑会直接中止(`scripts/push_v2.ps1.tpl:25-27`);若在驾,结束它要用户授权。

## 关键帧(画面)方案

### 现状(都是我读盘读出来的)

存盘分片 `store/studio-workflow/chapters/chapter-001/storyboards-001-bfd4ca7e.json`(镜 1–8;清单里登记的就是这个全名),现算 sha256 `f073c43b073a70e1a54b5ea4582b11fe3658e20f955b586bcbf813d698df7c27`;清单 version 11(落库勘察给的)。

| 镜 | 定稿图(keyframes[0]) | 图的哈希前缀 | 人审状态 | 分镜版本 | 镜长 |
|---|---|---|---|---|---|
| S05 | `S05-final-1128.png` | 22dbffa4d61b | 图像审核 approved、人工视觉审核 approved | 8 | 9.449 秒 |
| S06 | `S06-final-1128.png` | 72fb346f2167 | 同上 | 10 | 13.699 秒 |
| S07 | `S07-final-1128.png` | ae8f7536ac12 | 同上 | 11 | 11.574 秒 |

三镜都没有 videoReview 键(提升工具的门 4 不会被拦;视频门对没有记录的在役片按「存量已审」放行——`storyboard-video-review-gate.ts:28-81`,落库勘察给的出处),都还没有英译物料(h3DescEn 为空),三镜都是片内声(h3AudioPolicy=full、audioMix=h3-baked)。行上的 `lines` 是台词真源,视频工具取的就是它(`f-h3-video-batch-ff.ts` 把 `lines: sb.lines` 传进组装器);S07 旧字段 `line` 里多一句「你这草?灵气早跑光了…」,以 `lines` 为准,不动。

三张定稿图就是 Gem② 超分那张:我比过哈希,`SNN-final-1128.png` 与 `_v3-wip/q1-native/SNN-gem-f2.png` 相同(22dbffa4…/72fb346f…/ae8f7536…)。所以本轮定稿也取 `SNN-gem-fK.png`。

### 可选的做法

| 做法 | 怎么做 | 好处 | 坏处 |
|---|---|---|---|
| (a) 链式最小集(**建议**) | S05、S06 各自独立出;S07 的第 3 张参考图放 S06 的新定稿 | 直接对症(F-28 正解就是「后一镜的参考图加入前一镜定稿图」);不加额外图;用户抱怨的钱掌柜 S06→S07 正好被这条链管住 | S07 必须等 S06 定下来才能出;三槽里没有场景图(1128 这批本来也没喂场景图) |
| (b) 先出一张双人同框基准图,三镜都拿它当参考 | 基准图=[铁山图, 钱掌柜图],再多出 1 张 | 三镜互不依赖,可单独重掷 | 多 1 张图和一次人审;基准图一旦画偏,三镜一起偏;双人图可能串脸或出重复人物 |
| (c) 只做单图局部修件,不重出整图 | 用 q8-edit→q9-crop-apply→q10-embed 改脸和断臂 | 构图不变、改动面最小 | 换脸没有第二张身份参考(q8-edit 写死单参考),钱掌柜的脸靠文字约束改不动;S07 还涉及手抓碎银(手册把手部托举细物列为禁用类) |
| (d) 在应用里出图、出视频 | 工作台里换参考、贴新稿、出图、人审、出视频 | 完全走应用正路 | 双人镜的三个槽是主角+场景+次角色,接不进前帧图(关键帧勘察四-3);首章全是视频镜,人工视觉批准在人审面板里写不了,到头来还得用离线工具批(`数据来源记录.md:342`,落库勘察给的出处);本轮应用还被另一个会话占用 |

**建议:(a) 为主,(c) 只在收尾时补小毛病(某处血布、某只手)。** (a) 和 (c) 用同一套离线工具(f1 造请求、f2 发车取回,q8–q10 局部修件)。要说明一点:f1/f2 的**基底不是仓库里那份工作流文件**,而是现行定稿图 PNG 内嵌的请求图(`f1-build-requests.py:6-8、283-286`);它和 `apps/backend/comfyui/workflows/1_图片/QwenImage2.1/2_图生图/qi21-道劫-i2i.json` 是同一个底座,但 f1/f2 读的不是那个文件。

### 参考图怎么接(每镜最多 3 槽,顺序即槽位)

- S05:`[q1sb/f-tieshan-back.png, q1sb/f-ningxuecao.png]`(与 1128 相同;S05 只有铁山一人入画,不放带钱掌柜的图)
- S06:`[q1sb/f-tieshan-front.png, q1sb/f-zhanggui.png]`(与 1128 相同)
- S07:`[q1sb/f-tieshan-front.png, q1sb/f-zhanggui.png, q1sb/f-s06-final-1203.png]`(第 3 槽=S06 新定稿,需先上传到引擎)

四张 1128 的参考图 12-02 深夜只读核对过都还在引擎输入目录(`GET /view?filename=…&subfolder=q1sb&type=input` 四个都返回 200)。

### 两个角色的「设定真源」自己对不上,以哪边为准要用户定

这是评审指出来、我核过图和文字的。动手写提示词之前,用户得先选一个。

**钱掌柜——同一个角色有四种长相:**

| 来源 | 领子 | 腰带 | 发髻上的东西 | 出处 |
|---|---|---|---|---|
| 角色库文字 + 库里登记的四视图 `角色设定图/1791994913126_cp623i.png` | 圆领短袍 | 文字写栗褐革带,图上是灰布带 | 小发髻,看不到簪 | `characters.json` 的 visualTraits(我读过);图我打开看过 |
| 1128 实际喂给引擎的四视图 `store/assets/files/role/钱掌柜/掌柜_2026年10月13日.png` | 交领、白领边 | 栗褐革带(带金属扣) | 小发髻上一圈细环 | 图我打开看过;来源映射见关键帧勘察一-6 |
| 现成定稿 S06 / S07 | 交领、白领边(S06 有盘扣) | 栗褐革带 | S06 一根细黄绳;S07 一条浅色发带 | 裁图我看过 |
| 连续性圣经版本 | 散发灰袍的旧造型 | — | — | 任务档 `prd.md:214`(评审员给的出处) |

**铁山(角色库里叫「断臂散修」):**

| 来源 | 左臂 | 右臂 | 腰带 | 出处 |
|---|---|---|---|---|
| 角色库文字 | 自肩下齐断;左侧袖管空瘪垂落,断端白布 | 自然下垂 | 没提 | `characters.json` 的 visualTraits(我读过) |
| 四视图 `角色设定图/1792069602758_25j442ag1i.png`(库里登记的,也是 1128 喂的) | 左肩无袖裸露、白布残端;残端旁**悬空漂着一只带血的前臂和手**(瑕疵) | 前臂缠白布带血点 | 白布带 | 关键帧勘察与评审员看图;S06 的悬空血布筒与它同形 |

**我的建议(由用户定,见取舍第 2、3 条):** 两个角色都以「1128 实际喂给引擎的那张图 + 现成 S06 的画法」为准——用户嫌的是 S07 和 S06 不一样,说明在用户眼里 S06 那个是对的。铁山草稿跟图(左肩裸露、右前臂白布带血点、腰系布带),去掉悬空前臂;钱掌柜草稿写交领白领边、栗褐革带、小发髻,**发饰不写具体物件**(各来源互相矛盾:细环、黄绳、发带),盘扣也不写(库里登记的图和实际喂的图都没有)。角色库文字和库里登记的图跟实拍造型不一致这件事,另登记为后续整改,本轮不动角色库。

### 提示词必须怎么写

三稿全部重写,不能在 f2 稿上改。规则出处:十型手册 `apps/frontend/assets/studio-manuals/art_skills/daojie_ink_guofeng/art_prompt/art_subject_ten_types.md`(关键帧勘察四-6 给的行号)、`f1-build-requests.py:34-41` 的断言、应用正典组装器 `apps/frontend/lib/studio/storyboard-canonical-prompt.ts:435-468`。

1. 结构照应用正典:起句「绘制一张全新的单格剧情画面：」+ 槽位句(`:435`)→ 保真段「完整保留<imageN>中某某的面部身份，发型与服装配饰，且某某在全画面中仅出现一次」,前帧槽「完整承接<image3>的画面连续性，人物形象与光色氛围延续上一帧」(`:441-458`)→ 固定收束句(`:468`,原文见下)。现行 f2 三稿末尾都带着这句收束,我核过。
2. 身份段三镜逐字相同,只改机位和动作。
3. 全部用肯定句。f2 稿里的「袖口里是空的」「空无一物」「无字」要去掉。
4. **凡手入画必带手部三件套**(形态锚+数量锚+结构锚,手册 `:32`);持物的手用重锚「指节清晰分明，手腕与手背结构自然」,空垂手只用轻量锚「五指自然放松」(手册 `:64-67`);托举细物在禁用类里(手册 `:32` 的 L5)——S07 抓碎银写成「抓住、按住」,不写「托」「捧」「举到眼前」。三镜都有手入画(拍草、拨算盘、按柜面、抓碎银)。
5. 两张以上参考图用 `<image1>` `<image2>` `<image3>` 标签;比例和分辨率不写进正文;全角标点;单段成文不换行。
6. **提示词里不能出现这几个词**:「素净」「无配饰」「无纹样」等——它们是 f1 旧词扫描的禁词(`.zcode/workflow-drafts/e8-verify-regen.py:24-25`)。

**草稿如下(按上面「我的建议」那一版写;用户改了造型取舍就跟着改)。每一段我都只读加载引擎门禁模块跑过:两道门禁为空、旧词零命中。**

- 铁山身份段(三镜逐字相同):
  「铁山是中年男性散修，玄色长发及肩、半束一枚小髻，其余发丝自然散落；方正脸，浓直黑眉，窄长眼，眼底透暗红血色，肤色白皙偏风霜；身穿宣纸白素布交领长衫，腰系白色布带；左肩处衣袖断去、肩头裸露，左上臂止于一截白布缠裹的短残端，布上透暗红旧血渍，残端以下只有垂落的衣摆；右臂是长袖，右前臂缠白布带、布上带血点，右手五指齐全。」
- 钱掌柜身份段(S06、S07 逐字相同):
  「钱掌柜是中年男性商铺掌柜，体态肥胖、身形宽厚，圆胖脸、双下巴，浓黑眉，小眼，眼神精明带戒备，肤色白胖；墨黑头发束一枚小发髻；身穿深赭黄交领长袍，白领边，腰束栗褐革带；手持一把木算盘。」
- 手部句(凡手入画的那只手都带):「手部形态与画中人物一致，每只手恰好五根手指，五指数量准确，指节清晰分明，手腕与手背结构自然。」
- S07 动作句:「右手五指收拢，抓住柜面上的碎银。」
- 固定收束句(逐字,三镜相同):「各参考图仅取上述点名要素，画面中其他人物一律使用各自剧情设定的相貌与衣着，参考图的面孔与服装仅属被点名的角色本人，构图排布、背景与多视角形态均为全新呈现，画面中所有区域均为纯图像与绘画元素，文字留白，画面以全新构图呈现」(`storyboard-canonical-prompt.ts:468`)

还没定的:S05 里凝血草占一个参考槽,道具槽的保真句怎么写我只读了角色和前帧两种(`:441-458`),执行时照组装器原文补;光色叙事与色锚句(手册要求每镜必带)这里没起草,由写稿的人按手册补。整稿写完后仍要跑 `f1 --check` 做整段断言。

### 铁山设定图自身的毛病(本轮建议不动,登记后续)

四视图里悬空的前臂和手,是 S06 悬空血布筒的来源。把真源修掉最干净,但:`q8-edit.py` 的画幅写死 2048×1152(`q8-edit.py:13`),四视图是 1632×1632,不能直接用,要先裁单视图、改完再贴回;而且动的是角色库真源,引用这张图的镜都受影响。所以本轮靠「提示词写死 + S06 先出先审 + 残留用局部修件」来压,真源另开一轮修。

## 声音方案

### 事实(声线勘察给的,关键几条我核过盘上文件)

- 三镜在役片的音轨是模型自己合成的,出片时图里没有任何音频节点(`f-h3-video-batch-ff.ts:248-259` 没传 audioRef;`h3-shot-video-workflow.ts:831-832` 有 audioRef 才注入)。
- 写提示词描述音色这条路以前试过,无效(`h3-shot-prompt.ts:16-19` 注释「实弹证明 H3 无视音色指令即撤」)。
- 应用的锁音节点 `MiniMaxH3NativeAudioLock` 是**精确换音**:喂进去的 wav 原样成为片内音轨,模型只负责让嘴对着它动;模型自己合成的人声、环境声、音效都不再有。它会驱动画中人物张嘴(S19 负对照实证,`.trellis/tasks/archive/2026-12/11-30-single-shot-ref-audio/prd.md:8、48`)。
- 节点只有一个音频口,一镜只能一条音轨。S06 两个人,现有的 wav 本来就是两人各一句拼好的一条(评审员解码量过:0–9.5 秒与 10–12.9 秒是两个明显不同的音区)。
- 三支现成的 wav 我核过都在盘上、哈希等于绑定里的哈希,格式都是 pcm_s16le / 24000 赫兹 / 单声道:S05 8.800 秒、S06 12.940 秒、S07 6.960 秒。同角色跨镜基频差约 1 个半音(声线勘察量的),已经满足门。
- **响度现状**(我用 ffmpeg ebur128 量的):在役片 S03 −13.1、S05 −11.5、S06 −13.3、S07 −11.5、S09 −12.9 LUFS;三支 wav 是 −16.7、−17.3、−19.3 LUFS(真峰 −1.7、−0.9、−1.1 dBFS)。S03 锁音候选整段 −19.3 LUFS。也就是说,直接锁音的话三镜会比现在低 4–8 LU,比相邻台词镜小声;成片合成是整片两遍线性响度归一(`assemble_drama_v3_win_1201.py:599-603`),镜与镜之间的相对电平原样保留。
- 用户 11-30 裁定:「配音主导不行,对不上口型,以后走片内声音这条路」(`.trellis/tasks/archive/2026-12/11-30-ch001-baked-audio-subtitle-sync/prd.md:5`,声线勘察给的出处)。
- 锁音只能在 Windows 引擎上跑,Mac 引擎没装这个节点。

### 可选的做法

| 做法 | 结论 |
|---|---|
| (甲) 三采片内出片 + AudioLock 精确锁音,**先试一镜**(**建议**) | 现成 wav 直接用,跨镜一致有保证;风险是用户在 S03 上否过一次、400 赫兹纯音、环境声没了、非说话人可能被带着张嘴、电平偏低 |
| (乙) 改走应用配音混在上面(audioMix=mixed) | 与用户 11-30 裁定正面冲突,不建议 |
| (丙) 引擎原生的「参考音频」口(ref_audios) | 这才是真正的声线参考、能保住环境声,但应用从没接过,零实弹,要改组装器;建议另开实验,不进本轮 |
| (丁) 只改提示词写音色 | 已证实无效,不做 |
| (戊) 后期换声 | 应用没有声音转换接口,要新模型,本轮不做 |

### (甲) 的具体做法

1. **先把参考 wav 补到整段片长并对齐响度**:S05 8.80→9.449 秒,S06 12.94→13.699 秒,S07 6.96→11.574 秒。400 赫兹纯音的嫌疑是参考 wav 比片短、后面补零被解码成了纯音(声线勘察的推断,没验证;节点源码在 Windows 上,Mac 上没有)。补什么要先试:先补数字静音,试片里还出纯音就改成补室内底噪。补完再把电平抬到和相邻台词镜一样(目标约 −13 LUFS,按当时实测算增益,现在量到的差是 S05 +3.7、S06 +4.3、S07 +6.3 分贝),真峰用限幅器压在 −1 dBFS 以内(三支 wav 的真峰已经在 −1.7 到 −0.9,直接加增益会削波)。命令形态:
   `ffmpeg -i <原wav> -af "apad,volume=<增益>dB,alimiter=limit=0.891:level=false" -t <片长秒> -c:a pcm_s16le -ar 24000 -ac 1 <新wav>`
   产物另名放在 `fix-1201/s05-s07-consistency/wav/`,原 wav 不动。
2. **出片时把 wav 传进去**。现有离线工具不传 audioRef,要新写一个副本脚本(见「执行步骤」第 0 步),照 `ref-audio-1130/run-s03-refaudio.ts` 的写法:`audioRef: { name, b64 }`(`:172`)、wav 用 `audio/wav` 上传(`:58-75`)、组装完断言 1005/1063/3045 三个节点在(`:175`)。
3. **画面同时换成新定稿**(新视频从新关键帧出),所以声音步骤排在关键帧定稿之后。
4. audioMix 保持 h3-baked、政策 full,行上的配音绑定不动。片内声镜在应用编译时豁免外挂配音校验(`shot-plan.ts:268-272`)、成片发射时滤掉外挂配音绑定(`shot-plan.ts:347`),不需要重盖绑定。

### 试片顺序(评审后改的)

**先试 S06,不是 S07。** 理由:S06 是两人同框、一条音轨,「不说话的人会不会被带着张嘴」只有它能验;S07 是单人镜,过了也证明不了双人镜。S03 那支双人锁音候选从没过用户终验(`11-30-single-shot-ref-audio/prd.md:46`)。顺序:S06(试片,用户单独过门)→ S07(单独过门,重点听 4.6 秒没人说话的尾巴有没有怪声)→ S05。每一步用户说不行就停。

### 验收(声音)

- **同角色跨镜中位基频差**:钱掌柜 S06 对 S07、铁山 S05 对 S06。口径按 F-28 正文的「不超过 1.5 个半音」(`作图错题集.md:849`);`voice_stats.py:6` 的注释写的是 2 个半音,两个口径不一致,要用户定一条。锁音后音轨就是 wav,实测应接近 0。
- **台词锚**:whisper 转写逐句命中(`verify_candidate.py --mode voice`,两人对话两人的句子都要命中,`verify_candidate.py:10-11`)。它只查「台词在不在」,不查「是不是同一个人的嗓音」。
- **没有 400 赫兹纯音**(新写小脚本,量法定死):音轨转 16 千赫兹单声道,逐 1 秒汉宁窗做频谱;某一秒的「主频落在 400±3 赫兹」且「380–420 赫兹带能量占比 ≥40%」算命中;**连续命中 ≥2 秒判红**。自验:在役 S05/S06/S07 应全绿(我按这个量法复量:单秒最高占比 9.4%、5.6%、16.2%,且主频都不是 400 赫兹,连续命中 0 秒);S03 锁音候选应见红(第 8–11 秒连续 4 秒命中,占比 82.3–82.6%)。
- **逐镜响度门**(新写小脚本):新片整段积分响度(ebur128)在 −14.5 到 −11.5 LUFS 之间(相邻台词镜是 −13.1 和 −12.9),真峰不高于 0 dBFS。前提「锁音后片内电平≈喂进去的 wav 电平」没有实测(S03 那支候选 −19.3,和它喂的 wav 的电平我没量);试片时先量一次,对不上就按实测重定增益。
- **口型**:抽帧看是不是「谁说话谁张嘴」,另一个人有没有被带着动嘴(`verify_candidate.py --window a,b` 出逐帧条)。
- **用户亲耳听**。用户说不行就是不行,候选不提升。

## 落库、可见性与两机同步

### 一、要往存盘里写什么(离线工具照应用自己的口径写)

三镜同在一片 `storyboards-001-bfd4ca7e.json`。每镜改这些,全部由现成工具写,不手改:

| 字段 | 改成什么 | 谁写 |
|---|---|---|
| `keyframes[0].mediaRef.path` | 新图 `project-file://<项目id>/workflow-images/chapter-001/SNN-final-1203.png`(新文件另名,旧图不动) | `promote_fix.py --image` |
| `imageReview` | approved,`contentSha256`=新图哈希(工具代办;人眼结论是图旁的 verify.json) | `promote_fix.py --image` |
| `mediaRef.path` | 不变(`videos-4k/sNN-h3-4k.mp4`),盘上文件换成新片 | `promote_fix.py --video` |
| `outputVersion` | +1(S05 8→9,S06 10→11,S07 11→12) | `promote_fix.py --video` |
| `h3DurationUs`、`h3AudioPolicy`、`audioMix` | 实测片长、full、h3-baked | `promote_fix.py --video` |
| `stale` | false,清 staleReason/staleSince | `promote_fix.py --video` |
| `mediaRef.contentSha256`、`keyframes[0].mediaRef.contentSha256` | 盘上文件现算哈希 | `backfill_kf_sha.py`(提升工具写出的引用不带哈希,必须跟一遍) |
| `visualReview` | 先回 pending,最后由人工批准写 approved | `promote_fix.py` → `approve_visual_human.ts` |
| `h3DescEn` | 英译物料 | `promote_fix.py --desc-en` |

**不动的**:`videoReview`(不写,三镜现在也没有)、源指纹覆盖的字段(台词、prompt、videoDesc、参考清单、连续性状态、配音绑定、production-tracks)。动源指纹字段而不重算,应用重开水合时会把镜标 stale、人审回 pending(`studio-store-continuity-helpers.ts:136-156`,落库勘察给的出处)。清单 `manifest.json` 一个字节不动;分片原位改写、不改名(读路径只校验文件名形态,不核内容戳——`studio-workflow-shards.ts:294-308`,落库勘察给的出处)。

人工批准必须排在**所有媒体写入和补哈希之后**:批准记录里带输入指纹,指纹含 mediaRef、关键帧、分镜版本和两处哈希(`visual-continuity.ts:687-786`,落库勘察给的出处);先批后改哈希,到编译时指纹对不上。还有两条要明白:这批批准只含场景、相邻镜、水印三项检查,参考清单里没有角色版本,**它不构成「角色长相一致」的机检**;批准工具写进计划件的「授权原话」是写死的上一轮那句话(`approve_visual_human.ts:142`),本轮真正的用户授权要记在日志和台账里。间接佐证应用存盘不会动这几镜的关键帧:分片 12-02 20:10 被应用存过盘,三镜的 keyframes[0] 仍只有 mediaRef 一个键、visualReview 仍是 approved(评审员解析的)。

### 二、写盘窗口怎么拿

规程(`.trellis/spec/guides/live-store-no-direct-write-guide.md:38-72、87-149`):应用在驾期间禁止外部写存盘;写盘前后、以及启动应用之后各做一次快照,只留一份、落外接盘,盘不在=不许写;收尾前审计;受控离线导入六步=应用已退出→备份→干跑→写入→写后校验→失败整体回滚。

现状(落库勘察 12-02 23:04–23:14 查的):外接盘在位,唯一快照 `20261202-202820-p3-1202-r15-post`,守卫审计「一致」(登记 12404=盘上 12404),待改的清单与分片和快照逐字节相同。

拿窗口的两条路:

- **甲(建议):用户退出(或授权结束)应用,一次写完。** 写盘本身约 15–30 分钟。最干净。
- **乙:照 `real_chain_s16.sh` 按空档跑**(别的会话反复起实例时用)。要重写一份 S05–S07 版的链脚本并经另一个上下文读过才能用。

两条路都要求外接盘在位且空闲、**写盘之前紧挨着**做审计和写前快照(见第 8.0 步,不提前几个小时做)、每件写盘工具先干跑。视频候选发车那一刻也要应用不在驾。

### 三、打开应用以后,哪里能看到新图新片

| 界面 | 取的是什么 | 换完之后 | 出处 |
|---|---|---|---|
| 主视图 ComfyUI 画布的分镜磁贴缩略图 | 分镜图源(视频镜=关键帧首图) | 显示新图;版本戳由「图源路径+图像审核哈希」算,换了就重传。需要 Mac 引擎在跑、画布在场 | `storyboard-overview-comfy.ts:22-63`、`storyboard-overview-sync.ts:31-44、70-104`(落库勘察);`ComfyCanvasStudio.tsx:432-433`(我 rg 过) |
| 人审面板的图 | 同一个分镜图源(全仓非测试调用点只有这一处和 store 的一处) | 显示新图;人工批准后状态字「已通过」 | `VisualContinuityReviewPanel.tsx:179、182、274`、`storyboard-slice.ts:348`(我 rg 过) |
| 工作台轨卡里的媒体格 | 剪辑工程的画面源:视频镜取 `mediaRef` 在役片,出声 | 显示新片 | `storyboard-adapter.ts:526-537`、`WorkbenchTrackCard.tsx:73-77`(我读过) |
| 审片「视频对比上一版」弹窗 | 当前成片对**最近一条历史候选** | **不显示**:离线直写不登记候选,它没有对比对象就不渲染 | `shot-compare-dialogs.tsx:149、163-170、198、218-229`(我读过) |
| 工作台「单镜生产总览」的大播放器 | Remotion 镜槽/任务,按分镜版本匹配,**不取在役片** | **不显示这支新片**:会标「尚未生成单镜视频」或「旧版单镜视频(第 N 版产物)·当前内容已更新,需重渲」。今天提升的 S09、S16 也是这个样子 | `ShotProductionOverview.tsx:90-137、257、302-304、335`(88–138 我读过) |
| 正式成片 | `exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4` | 重合成之后才是新片 | 见第五小节 |

**还没查清的**:工作台的剪辑工程是打开时按分镜行现建、还是读存盘的 `store/editing.json`——那个文件里没有这三镜文件名的引用(我 rg 过,零命中),所以倾向现建,但没有读代码证实。用户说的「打开软件时就能看到」具体是哪一块界面,以用户打开应用后指认为准;上表是从源码查到的全部读 `keyframes[0]`/`mediaRef` 的显示位置(读 `mediaRef.kind === "video"` 的非测试文件共 16 个,其余是出片、绑定、素材库等逻辑,不是显示)。

不开窗口能证明的只有「数据进了正式引用位」:`app_compile_audit.ts --require-human`(整章编译含人审闸,通过线 19/19;它在内存里给缺哈希的引用补哈希,所以证明不了存盘里哈希已补,`app_compile_audit.ts:21-31`)、`audit_rows_appview.ts`(只打印政策/混音、版本/stale、通道数、源指纹漂移、关键帧哈希「有/无」、图像审核状态、配音版本——`audit_rows_appview.ts:38-47`),加上自己解析分片核对哈希值和人审状态。这三件都是只读;**本次没运行**(要 npx vite-node),计划里先跑一遍取基线。不建议对在驾实例附着调试口求值。

### 四、两机同步(Mac→Windows,受控推送)

主从裁定:以 Mac 库为准,Windows 库 `E:\IP\MA` 是副本,只 Mac→Windows 推,禁用 Windows 清单覆盖 Mac。

**时序建议:写盘收口之后、为验收打开应用之前先推。** 应用一存盘就可能把分片重切改名(12-02 20:10 另一会话的实例就把 7 个分片换了名,`数据来源记录.md:348`),改名之后就得走「清单连换」那条重路(`winpush_v2j_build.py`,断言恰好 7 新 7 旧,要改脚本)。不打开应用之前,分片名没变,只推 1 个存盘件。

本轮要推的件(件清单 `fix-1201/tools/winpush-s05s07-items.json`,形状照 `winpush-s09s16-items.json`):

- S(存盘分片同名原位替换):`chapters/chapter-001/storyboards-001-bfd4ca7e.json`
- V(已存在的件,备份后替换):`workflow-images/chapter-001/videos-4k/s05-h3-4k.mp4`、`s06-h3-4k.mp4`、`s07-h3-4k.mp4`
- C(新增):`workflow-images/chapter-001/S05-final-1203.png`、`S06-final-1203.png`、`S07-final-1203.png`

工具与锁:

- 打包:`python3 -I -B fix-1201/tools/winpush_build_items.py <items.json> <Windows 探测输出> <输出目录> <stage 目录名(纯ASCII)> <备份目录名(纯ASCII)>`(`winpush_build_items.py:3-12`)。输出目录必须是战役目录下名为 `winpush*` 的专用目录(:58);Windows 应用在驾则不打包(:55)。它生成 zip、`expand_verify_v2.ps1`、`push_v2.ps1`(:92-98)。
- 推送:`push_v2.ps1` 七道关口,任一不过在替换任何东西之前中止:Windows 应用在跑即止、清单哈希=基线、暂存件逐个核哈希、目标现值须等于探测时钉住的旧哈希、先备份(旧分片挪进 `old_shards\`、旧件拷进 `replaced_files\`,不删)、新件落位核哈希、清单最后换(`scripts/push_v2.ps1.tpl:3-12、25-27、40-88`,我读过)。先例输出 `fix-1201/logs/ma_push.out`(GATE1_OK…PUSH_OK)。
- Windows 控制锁(`apps/build/scripts/win-control-lock.sh`):推送是短写,用 L1——先 `check`,再 `lock --owner <ID> --purpose "…" --level L1 --ttl-min 30`,推完 `release`(`win-control-lock.sh:5-12`,我读过)。只读探查免锁。
- **Windows 应用若在驾**:先向用户说明并取得授权,再按进程号结束;不用 `taskkill /F /T`,不连带杀别的进程(规程 `:145`)。

**没查清的**:产出「Windows 探测输出」(每行 `REL <URL编码相对路径> <sha256|ABSENT> <bytes>`,外加 `MANIFEST <sha>` 和 `APPRUNNING <n>`,`winpush_build_items.py:12`)的脚本没找到——`rg -l APPRUNNING` 在 `fix-1201/tools`、战役 `scripts/`、`.zcode/workflow-drafts/ch001-fix-1201-tools` 只命中两个读取方。要新写一个只读探测脚本(见第 0 步)。

### 五、正式成片重合成(在 Windows 上做)

用户令是「在 Windows 上面进行合成」(`compose_film.py:8` 文件头注明;Mac 的 compose_film.py 只出预览)。12-02 S09/S16 的做法(`数据来源记录.md:353`,落库勘察第五节):

1. **预演**(只在 Windows 临时根 `E:\IP\tmp\ch001-compose-<stamp>` 里写,不碰 Windows 存盘、应用、引擎):打包(清单+在册第一章分镜+editing.json+指定在役视频+19 镜配音件+合成脚本)→ 驱动脚本(传包→核包哈希→暂存逐件核哈希→两机干跑计划逐行对拍→L2 锁→计划任务脱离跑→轮询→回传核哈希→删任务释锁;`wincompose_run.sh:1-6`)。实测:19:34:46 发起,19:42:33 合成 EXIT=0(约 8 分钟),19:43:57 回传核哈希完成(`wincompose-193313/run.log`)。
2. **正式位重合成**:直接在 Windows 真库上跑合成脚本原件。它会把正式成片直接替换掉(`os.replace`,`assemble_drama_v3_win_1201.py:654`;字幕直接覆写,`:647`),**没有自带备份**,所以旧片要先手动备份。12-02 是 21:02–21:09 做的(约 7 分钟,`数据来源记录.md:353`)。
3. **当晚正式位重合成的启动命令没有留档**:`rg -l Ch001Official` 在 `fix-1201/` 全夹、`.zcode/workflow-drafts`、`apps/build/scripts`、战役 `scripts/`、`.trellis/workspace`、`docs`、两处记忆目录都零命中,只有台账记了计划任务名 `Ch001Official_193313`(已删)。按留档能复原出来的只有下面第 10.3 步那套命令(标了「复原件」),**必须由另一个上下文读过、并先干跑对上预演计划才能执行**;补不出就按取舍第 12 条办:本轮不替换两机正式成片,报用户定。
4. **现有打包与驱动脚本要改三处才能用**:`wincompose_build.py` 把视频名和参数写死成 s09/s16(`:13、71`);它生成的 `stage.ps1` 也写死了这两镜(`tools/wincompose/stage.ps1` 的 `if ($n -eq 9 -or $n -eq 16) { continue }`);`wincompose_run.sh` 把计划任务日期写死成 2026/12/02、锁主写死成 `ch001-compose-1202`(`:71、:20`)——过了这天建 ONCE 任务会怎样没法在 Mac 上验证。打包脚本还断言第一章在册分片恰好 3 片、19 镜齐(`:58-66`),应用重切过分片之后会被这条断言拦下,这是设计如此。

正式成片现值:Mac `MA/exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4`,786,663,295 字节,sha256 前缀 30d89b21c330cedb7a30,12-02 19:43(落盘勘察 shasum 实测);上一版备份在 `fix-1201/exports-prev-20261202-212328-before-s09s16/`。Windows 正式位 `E:\IP\MA\exports\chapter-001\` 同名(合成脚本常量 `:48-55`),本次未连机核实。

### 六、记录

- 数据台账 `MA/数据来源记录.md`:按「## <序号>、<月-日> <时段> <标题>(执行者=…;任务 …;用户令「原话」)」续一节(最近三节在行 301/316/357);正文写清起因与用户原话、每个写入窗口的时间+应用零实例+写前/写后快照标签+清单未动+守卫审计数字、工具与门、备份目录、分片 sha 改前→改后、在役件哈希与字节数、用户验收原话与时间、查明不动清单、Windows 待推件、候裁事项。
- 任务档 `.trellis/tasks/archive/2026-12/11-30-ch001-baked-audio-subtitle-sync/prd.md`:末尾按「### 追加(<月-日> <时段>,用户令「原话」;<主题>)」续节(最后两节在行 221、230)。

## 执行步骤

约定:

- `$MA` = `/Users/zhengbingjin/Project/IP/MA`;`$F` = `$MA/backups/store/ch001-video-campaign-1128/fix-1201`;`$W` = `$F/s05-s07-consistency`(本轮新工作夹);`$REPO` = `/Users/zhengbingjin/Project/Github/MYStudio`;`$PY` = `/opt/homebrew/bin/python3 -I -B`;`vn` = `cd $REPO/apps && MYSTUDIO_PROJECT_DIR=$MA npx vite-node --config build/timeline/vite-node.config.ts`;`$LOCK` = `bash $REPO/apps/build/scripts/win-control-lock.sh`。
- 先例:`$F/tools/real_chain_s16.sh` 是 12-02 傍晚真库提升 S16 的完整链条。
- 超过 20 分钟的任务一律放后台跑并写日志(用户全局规矩第 2 条),日志落 `$W/logs/`,进度写进 `$W/logs/STATUS`;后台跑法用新写的 `run_batch.sh`(见第 0.2 步)。
- 每个渲染批次之前做「动前三查」并拿 L2 锁(`.claude/CLAUDE.md:185-186`):`$LOCK status`(查锁)→ 查在途(Windows 上 python.exe 进程、显卡占用、17000 队列)→ 查本会话有没有长任务正依赖那台机 → `$LOCK check`(须退出码 0)→ `$LOCK lock --owner s05s07-render --purpose "<批次说明>; log=<日志路径>" --level L2 --ttl-min <按批次时长给足>` → 跑 → `$LOCK release --owner s05s07-render`。引擎自己的队列检查(f2 发车前查 /queue 为空)留作第二道闸。
- 需要用户点头才做的步骤都标了「**用户点头**」。

### 第 0 步:准备(不写存盘、不发渲染、不做快照)

0.1 建工作夹:`mkdir -p $W/r5 $W/wav $W/cands $W/logs $W/approve`。

0.2 新写小件(都放 `$F/tools/`,配套的 `stage.ps1` 放 `$F/tools/wincompose/`;先例都在同一个目录;**每个新件上线前要由另一个上下文读一遍**——规程要求「整改/修复类脚本必须由另一个上下文读过再上线」):

| 文件 | 做什么 | 怎么验 |
|---|---|---|
| `engine_upload_ref.py` | 把本地 PNG 传到 Windows 引擎 `input/q1sb/`(POST `/upload/image`,subfolder=q1sb、type=input、overwrite 关;返回名必须等于送出名)。现有出图工具 f1/f2 只认「引擎输入名」、不上传 | 传完 GET `/view?filename=…&subfolder=q1sb&type=input` 取回,sha256 与本地相同 |
| `f-h3-video-batch-ff-audio.ts` | `f-h3-video-batch-ff.ts` 的副本,只多一个 `--audio-ref=<镜号>=<wav>`; wav 走 `audio/wav` 上传并回填 `1005.audio`;组装后断言 1005/1063/3045 在(原工具 `engineUpload` 写死 `image/png`,在 `:66`) | 先对 S03 的 wav 干跑一次:请求件里有三个音频节点、`1005.audio` 指向新 wav;再实弹 |
| `run_batch.sh` | 后台批跑器:按「镜:轮[:same]」清单逐条调 f2(一条一镜),每条写日志、更新 `STATUS`,任一条失败即停 | 拿 `--check` 当第一条命令试跑,`STATUS` 有记录、退出码对 |
| `pad_gain_wav.sh` | 「声音方案」第 1 条的 ffmpeg 命令(补片长+抬电平+限幅),参数=原 wav、片长秒、增益分贝、输出路径 | ffprobe 量输出时长=片长(误差 ≤0.01 秒)、格式 pcm_s16le/24000/单声道;ebur128 量电平在目标 ±0.5 LU、真峰 ≤−1 dBFS |
| `voice_track_check.py` | 两个声音门写死在一处:400 赫兹纯音(量法见「验收(声音)」)+ 整段响度与真峰 | 在役 s05/s06/s07 上应全绿;在 `three-artifacts/refaudio-1130/candidates/s03-refaudio-cand1.mp4` 上应见红(我按同量法手量过是绿的绿、红的红) |
| `audit_subtitle_sync.py` | 字幕对位复检:量法照任务档 `research/audit_baked.py:1-13`(逐镜取片内音轨语音包络,对每条字幕算头差、尾差;判红=头差>0.45 秒或尾差>0.7 秒或字幕窗内无语音),只把写死的成片路径和合成脚本路径改成参数 | 对现行正式成片跑,S05–S07 应全绿(任务档记的复检结果是 0/19 红,`prd.md:25`) |
| `winprobe_items.ps1`(只读) | 在 Windows 上对给定相对路径逐件打印 `REL <URL编码> <sha256\|ABSENT> <bytes>`,外加 `MANIFEST <sha>`、`APPRUNNING <n>` | 拿今天 `winpush-s09s16-ma-items.json` 里的件跑一次,和 Windows 现值人工抽查两件相符 |
| `wincompose_build_s0507.py` + 配套 `stage.ps1` | `wincompose_build.py` 的参数化副本:视频改成任意「镜=哈希」列表,`stage.ps1` 里写死的 9/16 改成按清单跳过 | 用今天 s09/s16 的哈希打一次包,`files.json` 与 `wincompose-193313/build_meta.json` 逐件相同(时间戳除外) |
| `wincompose_run_s0507.sh` | `wincompose_run.sh` 的副本:计划任务日期取当天、锁主与任务名换成本轮专用 | 由另一个上下文逐行对读原脚本,差异只有日期、锁主、任务名、包名 |

另:`voice_stats.py` 写死了视频路径(只认在役位)、镜号 5/6/7 和字幕窗表(`voice_stats.py:17-27、83`),量不了候选。复制一份改名 `voice_stats_cand.py`,加 `--video` 和 `--segs` 两个参数;验法:对在役片跑,要复现证据件里的 151.0/124.7 和 186.3/247.0。

**协议冲突,要用户点头**:`.claude/CLAUDE.md:187` 写着「渲染一律走 App 链投递,禁直投 17000;存量 campaign 直投为既成旁路,新代码禁新增直投」。上面 `engine_upload_ref.py` 和 `f-h3-video-batch-ff-audio.ts` 是新增的直投代码(都是既有战役工具加一个参数的副本)。见取舍第 10 条。

0.3 **取基线(只读,现在就能跑)**:三件审计工具各跑一遍存进 `$W/logs/baseline-*`,换完之后要和它对照(逐镜校验那件对片内声镜本来就不过,见 8.5):
```
vn $F/tools/app_compile_audit.ts --require-human
vn $F/tools/audit_rows_appview.ts
vn $F/tools/app_validate_shot.ts --shot 5    # 6、7 同
```

0.4 拿到写盘窗口时核对应用零实例(**用户点头**:自己退出,或授权结束当时在驾的实例):
```
ps -axo comm= | grep -cE '/Contents/MacOS/(漫影工作室|MYStudio)$'      # 须打印 0(先例 real_chain_s16.sh:20 的写法)
ps -axo pid=,ppid=,lstart=,command= | rg '/Contents/MacOS/(漫影工作室|MYStudio)( |$)'   # 须无输出;有输出就逐个认归属
```
不要用 `rg -c`:零匹配时它不打印任何东西、退出码 1,照字面验收会判不出窗口(我试过)。另:出片工具的在驾判据和写盘工具不是同一把尺——出片工具只数命令行以 `/Applications/漫影工作室.app/Contents/MacOS/` 开头、且不带 `--user-data-dir` 的实例(`f-h3-video-batch-ff.ts:200-202`);写盘工具按可执行路径结尾匹配(`promote_fix.py:73-78`)。以严的那把为准:任何应用实例都不在才算窗口。

0.5 外接盘在位且空闲:`ls -d "/Volumes/郑冰津/MA/快照/"`;`iostat -d -w 2 -c 3` 看它没被别的任务满速读(被占就等,不终止别人的进程)。

### 第 1 步:重写三镜提示词(人工,不碰机器)

1.1 **用户先定造型取舍**(取舍第 2、3 条),再按「关键帧方案·提示词必须怎么写」写三稿,落 `$W/r5/S05-f3.txt`、`S06-f3.txt`、`S07-f3.txt`(单段、无尾换行——f2 取回时拿它和成图内嵌节点 400 逐字比对)。

1.2 写规格 `$W/r5/shots.json`(形状照 `$MA/backups/store/ch001-video-campaign-1128/r5/shots.json` 我读到的三条):
```
{"shots":[
 {"shot":5,"expected":"S05-f3.txt","refs":["q1sb/f-tieshan-back.png","q1sb/f-ningxuecao.png"]},
 {"shot":6,"expected":"S06-f3.txt","refs":["q1sb/f-tieshan-front.png","q1sb/f-zhanggui.png"]},
 {"shot":7,"expected":"S07-f3.txt","refs":["q1sb/f-tieshan-front.png","q1sb/f-zhanggui.png","q1sb/f-s06-final-1203.png"]}]}
```
S07 这一条等 S06 定稿后再加,先只放 5、6。

1.3 预检(只读、不发请求):
```
cd $REPO
$PY .zcode/workflow-drafts/f1-build-requests.py --shots 5,6 --round 3 --campaign $W --check
$PY apps/build/scripts/daojie_subject_overlap.py --base 分镜剧情图 --subject "$(cat $W/r5/S06-f3.txt)"
```
第一条要过五道断言:参考槽数≤3 且槽位 (10,16)(11,17)(12,18)、节点 400 全文=期望稿、首尾起收句、Gem 尾段与采样器在场、引擎门禁两道为空(`f1-build-requests.py:34-41`);退出码 0 才算过,哪句被门禁拦了就改哪句。第二条是主体句与底座的重叠预检(参数见 `daojie_subject_overlap.py:112-118`,型名「分镜剧情图」是评审员从底座表里核出来的;手册 `:119-121` 要求发放前必跑):与底座出现 10 字以上公共子串会报重复块,报了就去重。

1.4 **给用户过目三稿整段**,用户点头才往下。

### 第 2 步:出 S05、S06 的新定稿候选(投 Windows 引擎,不写存盘,不查应用)

**f2 一次只能发一镜**:它的队列检查在逐镜循环里(`f2-fire.py:302-306`),一次给两镜,第二镜必被「队列非空」挡下并直接退出码 2,第一镜也不轮询不收账(:333-346 在循环之后);同一镜半小时内再发会被防撞车检查挡下(:307-311),除非带 `--same-session`(该开关的正当前提是「本会话自己的连发」,:261-263)。1128 就是一镜一发,每张约 9 分钟后发下一张(`_meta/S0N-fK.fire.json` 的 fired_at:08:03:33、08:12:28、08:21:05)。

2.1 造请求件并干跑:
```
cd $REPO
$PY .zcode/workflow-drafts/f1-build-requests.py --shots 5,6 --round 3 --campaign $W --check
$PY .zcode/workflow-drafts/f1-build-requests.py --shots 5,6 --round 3 --campaign $W
$PY .zcode/workflow-drafts/f2-fire.py --shots 5 --round 3 --check
```
产物落 `$MA/workflow-images/chapter-001/_v3-wip/q1-native/_meta/S05-f3.request.json`、`.expected.txt`、`.check.md`(S06 同名);f2 的 `--check` 不向引擎发请求(`f2-fire.py:17-18`)。

2.2 第一轮两张(动前三查 + L2 锁 TTL 45 分钟 → 后台批跑 → 释锁):
```
bash $F/tools/run_batch.sh $W/logs/kf-r3 5:3 6:3        # 后台跑;日志与 STATUS 在 $W/logs/kf-r3/
```
批跑器对每一镜做的事等于:`$PY .zcode/workflow-drafts/f2-fire.py --shots <镜> --round 3`,发车前引擎队列须空(否则退出码 2,不抢别人的活),单镜上限 15 分钟,取回自检 2048×1152 且节点 400 与期望稿逐字相等(`f2-fire.py:15-27`)。产物:`q1-native/S05-first-f3.png`、`S05-gem-f3.png`(S06 同名)。验收:`STATUS` 两条都 rc=0,两张 `SNN-gem-f3.png` 在盘。某镜超时:查引擎 /queue 和日志,确认还在跑就用 `f2-fire.py --collect SNN-f3` 补收,不重复投。

2.3 量候选的头面部并排图:用 `sips` 裁头脸,再照 `evidence/s06-s07-character-consistency-1202.jpg` 的做法拼并排图落 `$W/cands/keyframes-sheet-1203.jpg`。

2.4 **用户看图定稿**:逐镜对下面这张清单,并和选定的造型基准并排比。

验收清单(铁山):方正脸无须;浓直黑眉、窄长眼、眼底暗红;玄色长发及肩、半束一枚小髻;宣纸白交领长衫;**左肩处衣袖断去、上臂止于白布残端、残端下面只有衣摆**;右臂长袖、右前臂白布带血点、右手五指。
验收清单(钱掌柜):圆胖脸、双下巴;浓黑眉、小眼;墨黑小发髻;深赭黄白领边长袍、栗褐革带;手持木算盘。
硬约束:S05 只有铁山入画(背面);S06、S07 两人各只出现一次;断臂侧别三镜恒为左断右全。
(「素净」「无配饰」只能当看图标准,不能写进稿子——它们是提示词禁用旧词。)

- 第一轮里有一张全过:定它,进第 3 步。
- 有一张只差一处(比如血布位置):进第 2.6 步局部修件。
- 第一轮不合格:出第二轮(第 2.5 步);第二轮仍不合格:再出第三轮(`--round 5`,同样带 `same`);**三轮三张仍不过就停,如实告诉用户这一镜没修好**,不硬上。

2.5 第二轮(同上,动前三查 + L2 锁;同镜半小时内连发要带 `--same-session`):
```
cd $REPO
$PY .zcode/workflow-drafts/f1-build-requests.py --shots 5,6 --round 4 --campaign $W --check
$PY .zcode/workflow-drafts/f1-build-requests.py --shots 5,6 --round 4 --campaign $W
bash $F/tools/run_batch.sh $W/logs/kf-r4 5:4:same 6:4:same     # 批跑器对带 same 的条目加 --same-session
```
两个轮次种子不同(`f1-build-requests.py:24-25`)。别的会话正在办这几镜时禁用 `--same-session`。

2.6 (可选)局部修件收尾,三件套用法照头注:
```
cd $REPO/.zcode/workflow-drafts
/opt/homebrew/bin/python3 -I -B q8-edit.py S06-f3x1 --img <MA>/workflow-images/chapter-001/_v3-wip/q1-native/S06-gem-f3.png --instruction $W/r5/S06-f3x1.instr.txt --crop x0 y0 x1 y1 --scale 2 --check
```
去掉 `--check` 发车;一轮只改一个逻辑编辑,指令=操作+保留句(「保持画中构图、人物姿态、其余全部不变」)。回贴:`q9-crop-apply.py S06-f3x1 --out <MA>/workflow-images/chapter-001/_v3-wip/q1-native/S06-gem-f3x1.png`(区域外像素与底图逐位相同,自带断言,`q9-crop-apply.py:3`);内嵌:`q10-embed.py <成图png> <_meta/S06-f3x1.request.json> <provenance.json>`。q8 的 `--crop/--scale` 参数我读到了取值处(`q8-edit.py:129-130`),坐标格式以 `--check` 的报错为准。

### 第 3 步:S07 接 S06 新定稿出候选

3.1 把选中的 S06 新图传到引擎:`$PY $F/tools/engine_upload_ref.py <本地S06成图> q1sb/f-s06-final-1203.png`,验收按第 0.2 步。

3.2 在 `$W/r5/shots.json` 里加上 S07 一条,重跑第 1.3 步的预检(只查 S7)。

3.3 照第 2.1–2.2 步出 S07 第一轮(`run_batch.sh … 7:3`),用户看图;不过再照第 2.5 步出第二轮(`7:4:same`)。验收同第 2.4 步,另加一条:钱掌柜的脸和 S06 新定稿并排看是同一个人。

### 第 4 步:给选中的新图写人眼复核结论(不写存盘)

每镜选中的那张旁边要有 `<图名>.verify.json`,内容 `{"shot":6,"visual_pass":true,"sha256":"<现字节的 sha256>"}`(提升工具的门 0,`promote_fix.py:213-221`;没有生成工具,手写)。这张件按第 2.4 步用户的结论写,sha256 用 `shasum -a 256 <图>` 现算。**用户点头的那一张才能写。**

### 第 5 步:补英译物料(零写入,随时跑)

```
vn $F/tools/prepare-desc-en.ts $W/logs/desc-en-s05-07.json $W/logs/desc-en-material-s05-07.json
```
(`prepare-desc-en.ts:3` 的用法)。输入件 `$W/logs/desc-en-s05-07.json` 是按镜号分键的英文画面描述,照 12-02 的实例 `$F/logs/desc-en-s09-s16.json` 的形状写;三镜的图换了,描述要按新图重写。派发门要求有英译,没有应用会拒出片(`h3-dispatch-gate.ts:22-31`,声线勘察给的出处)。同一份英译也是第 6 步出片时 `--en-desc` 的输入(防止模型把中文描述念出来,`f-h3-video-batch-ff.ts:169-172`)。

### 第 6 步:声音试片——先做双人镜 S06(投 Windows 引擎,不写存盘;发车那一刻应用零实例)

6.1 补长并对齐响度:
```
bash $F/tools/pad_gain_wav.sh <MA>/remotion/audio/chapter-001/shots/sb-chapter-001-006/voice/8f21a357….wav 13.699 4.3 $W/wav/s06-pad.wav
```
增益 4.3 分贝是按 12-03 实测(−17.3→−13.0)算的,执行时以当时实测为准;验收按第 0.2 步。

6.2 发车(动前三查 + L2 锁 TTL 90 分钟;后台跑、写日志;约 20 分钟,引擎冷启动再加最多约 30 分钟——S19 实录冷装 29:52,`f-h3-video-batch-ff.ts:5`):
```
cd $REPO/apps
NODE_OPTIONS=--max-old-space-size=12288 MYSTUDIO_PROJECT_DIR=$MA npx vite-node --config build/timeline/vite-node.config.ts \
  $F/tools/f-h3-video-batch-ff-audio.ts --shots=6 --candidate --first-frame=6=<MA>/workflow-images/chapter-001/<选中的S06新图> \
  --en-desc=$W/logs/desc-en-s05-07.json --reroll-seed=20261203 --audio-ref=6=$W/wav/s06-pad.wav > $W/logs/h3-s06-audio.log 2>&1
```
参数依据 `f-h3-video-batch-ff.ts:14-17、164-193`:`--candidate` 不写存盘(候选分支在写分片之前就 `continue`,`:356-366`);`--first-frame=<镜号>=<本地PNG>` 指定首帧;`--reroll-seed` 决定候选文件名,候选落 `$MA/workflow-images/chapter-001/videos-4k/candidates/s06-cand-20261209.mp4`(`:356-358`,种子基数 20261203+6;该目录现有候选里没有 s05–s07 的文件)。发车之后应用能不能重开,代码上候选模式不写存盘,但没有先例——保守做法是出片期间不重开。

6.3 机检:
```
$PY $F/tools/verify_candidate.py <MA>/workflow-images/chapter-001/videos-4k/candidates/s06-cand-20261209.mp4 --shot 6 --mode voice --window 0,13
$PY $F/tools/voice_track_check.py <同一文件>
$PY $F/tools/voice_stats_cand.py --video <同一文件> --segs $W/logs/segs-s06.json
```
`verify_candidate.py` 查规格 3840×2220、24fps、帧数=应用公式、台词逐句命中,并抽帧成表(`verify_candidate.py:6-14`);产物 `$F/evidence/s06-cand-20261209.json`(提升工具门 0 绑定它)。`segs` 是字幕窗表(说话人、起、止、台词),按新片的转写结果手填——现有表来自合成脚本分句的结果(`voice_stats.py:21-27`),新片要重新对位。四门全过才给用户。

6.4 **用户看抽帧、亲耳听**。四个问题都要用户答:钱掌柜说话时铁山的嘴有没有跟着动、反过来呢(逐帧条对着看)?口型对不对?有没有怪声(参考音频结束后)?环境声没了能不能接受?

- 通过:人眼结论回填 `$PY $F/tools/verify_candidate.py <候选> --visual-pass --note "<结论>"`,然后进第 7 步。
- 有 400 赫兹纯音:把补法从数字静音换成补室内底噪,重发一次(同一思路的第二个变体;再不行就停,不试第三种)。
- 电平不对:按实测重定增益,重发一次。
- 用户说不如现在的正式片:**停**,如实记下原因,声音这条转取舍第 5 条另选路。

### 第 7 步:另两镜出片(做法同第 6 步,一镜一发)

- S07(第二个过门,重点听 6.96 秒之后约 4.6 秒的尾巴):`--shots=7 --first-frame=7=<选中的S07新图> --audio-ref=7=<补长对齐的wav>`(增益按实测,现量差 6.3 分贝)
- S05:`--shots=5 … --audio-ref=5=<补长对齐的wav>`(现量差 3.7 分贝)

每镜约 17–20 分钟。验收同第 6.3–6.4 步,另加跨镜那条:钱掌柜 S06 对 S07、铁山 S05 对 S06 的基频差不超过用户定的门口径。

### 第 8 步:换入正式位(写存盘;应用零实例;一次写完)

三镜同一片分片,**逐镜串着做,前一镜的写后哈希是后一镜的期望哈希**。两个工具的期望哈希写法不一样:`promote_fix.py` 只收**裸的 64 位哈希**(`promote_fix.py:167` 单个字符串,`:283-284` 整串与分片哈希比较);`backfill_kf_sha.py` 收**清单全名=哈希**,可多次给(`backfill_kf_sha.py:85` 追加列表,`:95` 按「=」切,`:154-156` 用全名取)。

8.0 **写前审计与快照(紧挨着真写做,不提前)**:
```
cd $REPO
$PY apps/build/scripts/store_snapshot_guard.py audit
$PY apps/build/scripts/store_snapshot_guard.py snapshot --label fix-1201-s05s07-pre
```
审计结论应为「一致」;不一致(别的会话写过)就先把现状弄清楚再快照。快照退出码 0。此后各写盘工具用 `--no-snapshot`(保留它们自带的审计),链条末尾做终快照。审计只比数量不比字节,另比一次待改分片的哈希(现为 f073c43b…)。

8.1 以 S06 为例(S05、S07 换镜号和文件名;期望哈希=上一镜写后的分片哈希,S05 用 8.0 时现算的)。先干跑(缺省不写):
```
cd $REPO
$PY $F/tools/promote_fix.py --shot 6 --image <MA>/workflow-images/chapter-001/_v3-wip/q1-native/S06-gem-f3.png --image-name S06-final-1203.png \
  --video <MA>/workflow-images/chapter-001/videos-4k/candidates/s06-cand-20261209.mp4 --mix h3-baked --policy full \
  --desc-en $W/logs/desc-en-material-s05-07.json --expect-shard-sha <64位分片哈希> --no-snapshot
```
图和视频可以在同一次调用里换(工具分别处理,`promote_fix.py:302-335`)。看干跑打印的要改字段是不是「落库」第一节表里那些。

8.2 真写:同一条命令加 `--apply`。要点(`promote_fix.py:3-34、156-240`):图名必须形如 `S06-xxx.png`,目标 `$MA/workflow-images/chapter-001/S06-final-1203.png` 已存在就拒(旧图 `S06-final-1128.png` 原样留着);验证件 `F/evidence/<候选标签>.json` 须 machine_pass 与 visual_pass 都 true 且绑定的就是这份字节;应用零实例(开头、首写前、分片替换前各查一次);备份落 `$F/promote-backup-<时间>-s06/`(旧分片、清单、旧在役片、promote-record.json);`--video` 不与 `--voice-binding` 同用(本轮不用后者)。

验收:命令打 `PROMOTE_OK`;`shasum -a 256` 现算三样——新图、在役片 `videos-4k/s06-h3-4k.mp4`(=候选的哈希)、分片——并与命令输出里的写后哈希逐个对上;记下分片写后哈希,给下一镜的 `--expect-shard-sha`。下一镜之前再确认一次应用零实例。

失败怎么办:被「应用在驾」拦=不产生半截写,等空档重发(照 `real_chain_s16.sh:34-44` 的 gap_step 写法);其它原因失败即停,查 `$W/logs/` 里的输出,工具段内失败会自己回滚(旧片原子拷回、新图移除,`promote_fix.py:24-26`)。

8.3 补哈希(三镜一次;关键帧哈希必须等于该镜 `imageReview.contentSha256`,不等即停,`backfill_kf_sha.py:8-9`):
```
$PY $F/tools/backfill_kf_sha.py --shots 5,6,7 --expect-shard-sha chapters/chapter-001/storyboards-001-bfd4ca7e.json=<第 8.2 步最后一镜的写后哈希> --no-snapshot
$PY $F/tools/backfill_kf_sha.py --shots 5,6,7 --expect-shard-sha chapters/chapter-001/storyboards-001-bfd4ca7e.json=<同上> --no-snapshot --apply
```
验收:输出里的「写后分片 sha256 …」等于 `shasum -a 256` 现算(`real_chain_s16.sh:73-75` 的同款核对);用 `$PY` 解析分片,三镜的 `mediaRef.contentSha256` 和 `keyframes[0].mediaRef.contentSha256` 都在,且都等于盘上文件现算。注意这个工具的期望哈希只认被它改动的分片:干跑若报「将补哈希的项」为空(提升已带哈希),就不要带 `--expect-shard-sha` 去 apply(`backfill_kf_sha.py:154-156`)。

8.4 人工视觉批准(用户看过三镜新图新片之后;必须排在 8.3 之后):
```
vn $REPO/.zcode/workflow-drafts/approve_visual_human.ts --plan 5,6,7 --work $W/approve
# 从输出里取 "planPath",把计划件给用户看;计划件里的 authorization 字段是工具写死的上一轮原话,本轮授权另记在日志和台账
vn $REPO/.zcode/workflow-drafts/approve_visual_human.ts --apply <plan.json> --real-store
vn $REPO/.zcode/workflow-drafts/approve_visual_human.ts --verify <plan.json>
```
(`approve_visual_human.ts:16-19`;先例 `real_chain_s16.sh:88-93`。它用应用自己的 `createHumanVisualReview`,自检不过即抛;只处理非 stale、有连续性状态与场景版本的镜。)

8.5 只读审计,对照第 0.3 步的基线:
```
vn $F/tools/app_compile_audit.ts --require-human
vn $F/tools/audit_rows_appview.ts
vn $F/tools/app_validate_shot.ts --shot 5    # 6、7 同
$PY - <<'EOF'
import json,hashlib,urllib.parse
MA="/Users/zhengbingjin/Project/IP/MA"
d=json.load(open(MA+"/store/studio-workflow/chapters/chapter-001/storyboards-001-bfd4ca7e.json",encoding="utf-8"))
for sb in d["state"]["storyboards"]:
    if sb["index"] in (5,6,7):
        for ref in (sb["mediaRef"], sb["keyframes"][0]["mediaRef"]):
            p=MA+"/"+urllib.parse.unquote(ref["path"].split("/",3)[-1])
            print(sb["index"], ref["path"][-28:], ref.get("contentSha256","")[:12], hashlib.sha256(open(p,"rb").read()).hexdigest()[:12])
        print("   visualReview=",sb["visualReview"]["status"], sb["visualReview"]["reviewer"], "| imageReview=", sb["imageReview"]["status"], "| outVer=", sb["outputVersion"], "| stale=", sb["stale"])
EOF
```
验收:审计输出 19 行「SNN 过」(`real_chain_s16.sh:96-98` 的同款判法;它证明人审闸过,但证明不了存盘里哈希已补);行审计里 S05–S07 三行是「关键帧哈希=有」「imageReview=approved」「outVer=9/11/12」「stale=-」「源指纹=一致」;内联脚本里每镜两处哈希的两个 12 位前缀两两相同,人审是 approved/human。**逐镜校验不要期待通过**:它的第二道闸对 12 个片内声镜(含 S05–S07)本来就不过,是存量状态,应用编译不拦、成片不用这些配音件(`数据来源记录.md:345`、`prd.md:225`,我读过这两处)——只要求和基线比没有新增别的失败项。

8.6 锁死写前备份、终快照与审计:
```
cd $REPO
$PY apps/build/scripts/store_snapshot_guard.py lock "$F/promote-backup-<时间>-s05"
$PY apps/build/scripts/store_snapshot_guard.py lock "$F/promote-backup-<时间>-s06"
$PY apps/build/scripts/store_snapshot_guard.py lock "$F/promote-backup-<时间>-s07"
$PY apps/build/scripts/store_snapshot_guard.py snapshot --label fix-1201-s05s07-final
$PY apps/build/scripts/store_snapshot_guard.py audit
```
为什么先锁:终快照会把写前快照删掉(新快照校验通过后删旧的,`store_snapshot_guard.py:266-270`),此后写前态只剩这三个备份目录;`lock` 给目录 recursively 加不可变标记(APFS 卷有效,`:314-331`)。验收:三条 lock 都「全部成功」;两条快照/审计退出码都是 0,`list` 只剩一份最新快照。

(若只能按空档跑:把 8.0–8.6 照 `real_chain_s16.sh` 写成 `real_chain_s0507.sh`,分片名换成本片,由另一个上下文读过再用。)

### 第 9 步:推 Windows(写盘收口后、打开应用之前)

9.1 只读探测(免锁):`ssh zbj@192.168.0.101` 跑 `winprobe_items.ps1`,得到探测输出。`APPRUNNING` 不为 0 就停——**用户点头**后按进程号结束 Windows 应用实例(不用 `/F /T`,不连带),再探。

9.2 写件清单 `$F/tools/winpush-s05s07-items.json`(内容见「落库」第四节),打包:
```
cd $REPO
$PY $F/tools/winpush_build_items.py $F/tools/winpush-s05s07-items.json <探测输出> $F/winpush-s05s07-<HHMMSS> ch001_s05s07_<HHMMSS> ch001-video-campaign-1128-fix-1201-push-backup-s05s07
```
(stage 名、备份名须纯 ASCII;输出目录名须以 `winpush` 开头。)验收:打印的 7 件里,S 和 V 的 Windows 现值是 DIFF(=旧分片、旧片)、C 是 ABSENT(=新图);哪一件对不上就停,先查清 Windows 现值。两机清单哈希本来就可以不同——只差机型自有的 core-* 分片名(`winpush_build_items.py:102`);推送脚本第二道关口核的是 Windows 清单=探测时记下的基线。

9.3 取锁、传包、核验、推送、释放(**下面的命令行是按两个脚本模板和规程第八节复原的,没有先例命令行留档;执行前要由另一个上下文读过**):
```
STAMP=<HHMMSS>; STAGE=ch001_s05s07_$STAMP; OUT=$F/winpush-s05s07-$STAMP
SSH="ssh -o BatchMode=yes -o ConnectTimeout=10"; SCP="scp -o BatchMode=yes -o ConnectTimeout=10"
bash $REPO/apps/build/scripts/win-control-lock.sh check
bash $REPO/apps/build/scripts/win-control-lock.sh lock --owner s05s07-push --purpose "push s05-s07 store shard+3 videos+3 images; log=$OUT" --level L1 --ttl-min 30
# zip 放 E:\IP\tmp\ 根(expand 脚本按 zip 名在这里找);暂存位 E:\IP\tmp\<STAGE> 不能预先建(expand 脚本见它已存在就中止)
$SCP "$OUT/winpush-s05s07-$STAMP.zip" zbj@192.168.0.101:E:/IP/tmp/
$SSH zbj@192.168.0.101 "cmd /c mkdir E:\\IP\\tmp\\$STAGE-scripts"
$SCP "$OUT/expand_verify_v2.ps1" "$OUT/push_v2.ps1" zbj@192.168.0.101:E:/IP/tmp/$STAGE-scripts/
$SSH zbj@192.168.0.101 "powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File E:\\IP\\tmp\\$STAGE-scripts\\expand_verify_v2.ps1" | tr -d '\r' | tee "$OUT/expand.out"
$SSH zbj@192.168.0.101 "powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File E:\\IP\\tmp\\$STAGE-scripts\\push_v2.ps1" | tr -d '\r' | tee "$OUT/push.out"
bash $REPO/apps/build/scripts/win-control-lock.sh release --owner s05s07-push
```
依据:`expand_verify_v2.ps1.tpl:5-22`(zip 位置、暂存位不得已存在、核 zip 大小与哈希后解包);`push_v2.ps1.tpl:13-27`(暂存位、备份位、第一道关口)。逐件核验那段的输出行名我只读了模板前 30 行,以脚本原文为准。验收:`expand.out` 有 `ZIP_OK`,退出码 0;`push.out` 是 `GATE1_OK`…`PUSH_OK`,`POST manifest_sha256` 与推送前相同、`targets_not_at_new_sha=0`(先例 `ma_push.out` 的十行)。失败:脚本在替换任何东西之前就中止;替换了一半则用 Windows 备份目录 `E:\IP\MA\backups\store\ch001-video-campaign-1128-fix-1201-push-backup-s05s07\` 还原(`old_shards\`、`replaced_files\`)。

9.4 Mac 侧独立核验(规程 `:149`):拉回 Windows 的清单,与推送前探测记下的 `MANIFEST` 哈希相同(清单本次不动);对 7 个目标逐件在 Windows 上算哈希(`Get-FileHash`),与 Mac 侧 `shasum -a 256` 相同。任一不同即停并报告。

### 第 10 步:成片重合成(Windows)

10.1 打包预演包(分片没被应用重切之前做):
```
$PY $F/tools/wincompose_build_s0507.py --stamp <HHMMSS> --video s05-h3-4k.mp4=<sha256> --video s06-h3-4k.mp4=<sha256> --video s07-h3-4k.mp4=<sha256>
bash $F/tools/wincompose_run_s0507.sh <HHMMSS>
```
验收:`run.log` 末尾 `WINCOMPOSE_OK`,两机干跑计划逐行相同,回传成片哈希两机一致;约 9 分钟(12-02 实测,`wincompose-193313/run.log`)。驱动脚本自己拿 L2 锁(TTL 60 分钟,`wincompose_run.sh:67`),进之前照做动前三查。

10.2 回传的预演成片先核三样,再**给用户看整片里 S05–S07 这一段**:
- 响度:`$PY $F/tools/verify_film_audio.py <预演成片> <MA/exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4> --shot 5 [--tol 0.3]`(6、7 同;用法照头注 `verify_film_audio.py:1-8`,`--shot` 收不收列表我没核)——只有被改动的镜响度应该不同。
- 字幕对位:`$PY $F/tools/audit_subtitle_sync.py <预演成片> --shots 5,6,7`,S05–S07 全绿(阈值同任务档 AC3,`prd.md:25`)。换片内音轨后这三镜的字幕时间会被合成脚本按新音轨重推(`assemble_drama_v3_win_1201.py:9、419-464`,评审员给的出处;S07 的语音从覆盖 0.29–11.15 秒变成只有前 6.96 秒,变化最大)。
- 整片机检同任务档 AC5(`prd.md:27`):时长/帧数不变(5059 帧/210.79 秒)、解码零错、响度 −14 LUFS 左右。

10.3 正式位重合成(**复原件,未见当晚命令留档;由另一个上下文读过、且干跑计划与预演逐行相同才能跑;动的是 Windows 正式成片唯一现役副本,用户点头**)。复原依据:Windows 合成脚本原件的路径常量就是真库和正式位(`assemble_drama_v3_win_1201.py:48-55`),预演包装件只是把这些常量改到临时根(`tools/wincompose/compose_win_copy.py:28-37`);留档 `wincompose-193313/dryrun-win-realroot.txt` 开头列的正是真库的在册分片名。
```
# ① 真库干跑(只读),与预演计划逐行比对
$SSH zbj@192.168.0.101 "D:\\Python312\\python.exe -I -B E:\\IP\\tmp\\ch001-compose-<stamp>\\pkg\\assemble_win.py --dry-run" | tr -d '\r' > $F/wincompose-<stamp>/dryrun-win-realroot.txt
diff <(grep -v '^\s*$' $F/wincompose-<stamp>/dryrun-win-realroot.txt) <(grep -v '^\s*$' $F/wincompose-<stamp>/plan-win.txt) && echo PLAN_SAME
# ② 备份 Windows 旧正式片和字幕(脚本不自带备份:字幕直接覆写 :647,成片 os.replace :654):在 Windows 上新建备份目录(建议 E:\IP\MA\backups\store\ch001-video-campaign-1128\fix-1201\exports-prev-<时间>-before-s05s07\,执行前先核实 12-02 那次 Windows 备份放在哪),把 E:\IP\MA\exports\chapter-001\ 下的 .mp4 和 .srt 两个文件拷进去并核哈希;这一条由另一个上下文写成确切命令并读过再执行
# ③ Windows 应用须不在驾;动前三查 + L2 锁(TTL 60);计划任务脱离跑(任务名 Ch001Official_<stamp>,入口同 run.bat 但直接跑 assemble_win.py、不带 --dry-run)
# ④ 轮询日志出现 EXIT=0 → 删任务、释锁 → 两机核哈希:成品须与预演逐字节相同(12-02 先例如此,数据来源记录.md:353)
```
第 ③ 步的计划任务命令行要照 `wincompose_run_s0507.sh` 里建任务那一段写(日期取当天),**这里不替它编**。

10.4 两机替换正式成片:Windows 侧由 10.3 直接写到正式位;Mac 侧拉回成品和字幕,先核哈希等于预演,再把 Mac 旧片和字幕拷进 `$F/exports-prev-<时间>-before-s05s07/`(照 `exports-prev-20261202-212328-before-s09s16/` 的先例),然后放新片,再跑 10.2 的三项核验。成片和字幕不入 git(任务档 AC10 口径,`prd.md:47`)。

10.5 清 Windows 临时目录(**用户点头**;删目录属 L3=锁+查在途+当回合点头,`.claude/CLAUDE.md:185`):推送暂存位 `E:\IP\tmp\<STAGE>\`、`E:\IP\tmp\<STAGE>-scripts\`、zip `E:\IP\tmp\winpush-s05s07-<STAMP>.zip`;预演根 `E:\IP\tmp\ch001-compose-<stamp>\`(驱动脚本收尾只删计划任务、释锁,不删目录,`wincompose_run.sh:91-93`;里面还拷了其余 16 镜在役片)。逐个路径核对了再删,删完在台账记一笔。

### 第 11 步:打开应用验收 + 收尾

11.1 **用户自己打开应用**(或授权操作者打开)。只看不点生成类按钮。请用户确认:分镜磁贴/人审面板显示的是新图;工作台轨卡里这三镜播的是新片。**提前告诉用户两处不会显示新片**:审片「视频对比上一版」弹窗(离线直写不登记候选,它不渲染)和工作台「单镜生产总览」的大播放器(取 Remotion 镜槽,不取在役片)——后者今天的 S09、S16 也一样。

11.2 应用打开之后再做一次快照与审计(三道锁之一;应用一存盘就可能重切分片、改清单):
```
$PY apps/build/scripts/store_snapshot_guard.py snapshot --label fix-1201-s05s07-post-app
$PY apps/build/scripts/store_snapshot_guard.py audit
```
若应用把分片重切改名了(比对 `store/studio-workflow/chapters/chapter-001/` 的分片名),Windows 副本和 Mac 的分片名就不同了,属已知形态;要不要再同步一次走「清单连换」由**用户定**。

11.3 记账:按「落库」第六小节在 `MA/数据来源记录.md` 和任务档 `prd.md` 各续一节;写明本轮没修好的镜(若有)和原因;本轮用户对三镜新图、新片的授权原话与时间。

## 耗时与成本

依据都是任务工作夹里的实测数,不是估的:

| 项目 | 单位耗时 | 依据 |
|---|---|---|
| 出一张定稿图(Windows 引擎) | 509–551 秒,约 9 分钟 | 1128 那批 `_meta/S0N-fK-history.json` 的时间戳(关键帧勘察五-8) |
| 出一镜视频(Windows 引擎,热机) | 段A 909–1029 秒 + 段B 129 秒,约 17–20 分钟 | 12-02 `fix-1201/logs/h3-s09-s16-164135.log`:S9 段A 1029 秒、段B 129 秒;S16 段A 909 秒、段B 129 秒 |
| 引擎冷启动 | 最多约 30 分钟(只在很久没跑之后) | `f-h3-video-batch-ff.ts:5` 记的 S19 实录冷装 29:52 |
| 局部修件一张 | 没量到 | 本役没找到计时记录 |
| 写盘链条(第 8 步) | 约 15–30 分钟(三镜逐镜干跑+真写+补哈希+批准+审计+锁备份) | 估算;12-02 S16 一镜的提升链被在驾闸拦了三次,实际 19:19–19:32(`数据来源记录.md:344`),本轮按一次写完估 |
| 推 Windows | 没量到;包很小(3 支片约 30 MB 一支+3 张图+1 片分片) | 无计时记录 |
| 成片预演(Windows 临时根) | 19:34:46 发起→19:42:33 合成完成,约 8 分钟;回传核哈希到 19:43:57,共约 9 分钟 | `wincompose-193313/run.log` |
| 正式位重合成(Windows) | 21:02–21:09,约 7 分钟 | `数据来源记录.md:353` |
| 响度、纯音、字幕对位三道核验 | 每次几分钟 | 未计时(ffmpeg 解码量级) |

合计(显卡串行时间):

- 定稿图:S05、S06 各 2 张(两轮),S07 2 张,共 6 张 ≈ 54 分钟;每镜再出第三轮每张加 9 分钟;局部修件每处另算。
- 视频:试片 S06 + S07 + S05 ≈ 55–60 分钟;试片因纯音或电平重发一次再加 20 分钟;遇冷启动加最多 30 分钟。
- **显卡合计约 2–2.5 小时**,全在 Windows 引擎上串行,期间引擎被占;每个批次前后的查锁、拿锁、释锁各不到 1 分钟。

写盘、推送、合成:约 15–30 + 10(估)+ 9 + 7 ≈ **40–60 分钟**,其中 Mac 应用要退出的是写盘那一段;推送和成片重合成那几段要 Windows 应用不在驾。

人工(用户):定造型取舍 5 分钟;过目三稿 5 分钟;看 6 张定稿候选并定稿 10–15 分钟;试片 S06 看抽帧加听 5–10 分钟;S07、S05 各听 5 分钟;看预演成片里这一段 5 分钟;写盘前后两次点头;Windows 相关三次点头;最后打开应用核对 5–10 分钟。**合计约 50–65 分钟**,分成六七个停顿点。另加写盘窗口的协调(退出应用)和 Windows 应用实例的授权。

## 风险与回退

| 风险 | 可能性依据 | 对策 |
|---|---|---|
| 链式出图把参考图的构图也抄过来,或身份串脸 | 没有本役实测数据;代码注释里反复记着这个风险(关键帧勘察四-3) | 每镜两轮两张(最多三轮三张);正典收束句里有「参考图的面孔与服装仅属被点名的角色本人」「构图排布…全新呈现」两句防线 |
| 断臂还是画错(模型对「断臂」有两种理解,左右会反) | f1→f2 改了 29/33 处仍没压住(作图错题集:848);设定图自带悬空前臂 | S06 先出先审,过了才出 S07;身份段逐字写死左右;残留走局部修件;三轮不过就停 |
| 造型取舍没定就出图,出来还是和用户想的不一样 | 钱掌柜有四种长相、铁山文字和图相反(评审指出,我核过) | 第 1.1 步把取舍摆给用户,定了才写稿 |
| 锁音时非说话人被带着张嘴(双人镜) | S19 负对照实证它会驱口型;S03 双人候选没过用户终验 | 先试 S06;逐帧条对着看两个人的嘴;不行就停 |
| 锁音候选出现 400 赫兹纯音 | S03、S19 候选实测都有 | 先补到片长;量法定死的纯音门;不行换底噪;再不行停 |
| 锁音后三镜比相邻镜小声 4–8 LU | 三支 wav −16.7/−17.3/−19.3,在役片 −11.5 到 −13.3(我量的) | 补长的同时抬电平并限幅;逐镜响度门;前提未实测,试片先量 |
| 用户不接受锁音的听感(口型、没有环境声) | 12-02 在 S03 上已否过一次,原因不明 | 先试一镜;否了就不铺开,转取舍第 5 条 |
| S07 约 4.6 秒没人说话,锁音后这段几乎没有环境声 | 现有 wav 6.96 秒,片长 11.57 秒 | S07 单独过门,专门听这一段 |
| 换片内音轨后字幕时间漂移 | 合成脚本按音轨重推字幕;S07 语音只剩前 6.96 秒 | 10.2 字幕对位复检(AC3 阈值),不过不替换正式片 |
| 候选淘汰浪费显卡时间 | 成功率无实测 | 每镜上限 2 张(+1 轮),不无限重掷 |
| 写盘窗口拿不到 | 应用实例属另一会话 | 请用户退出或授权结束;否则只能按空档跑,链脚本要另写、另审 |
| 写盘时应用被点开 | 12-02 S16 链被拦三次 | 每件写盘工具自带在驾闸(开头/首写前/分片替换前),被拦不产生半截写 |
| 写前快照做早了,到真写时已不是写前态;终快照又把它删掉 | 评审指出 | 快照挪到第 8.0 步紧挨着真写;终快照前先锁死三个备份目录 |
| 人工批准的指纹对不上(批准后又改了哈希) | 批准记录含输入指纹 | 批准排在所有媒体写入与补哈希之后(8.4 在 8.3 之后) |
| 两处界面不显示新片,用户以为没换上 | 「视频对比上一版」弹窗和总览大播放器的取数逻辑(见「落库」第三节) | 提前告诉用户;要看总览那一处只能由用户在应用里对该镜重渲(生成类操作,不在本计划内) |
| 新写脚本有错 | 九个小件都是新的 | 每个都有「先见红/先干跑」的验法;另一个上下文读过再上线 |
| 新增直投引擎的代码违反 Windows 控制协议 | `.claude/CLAUDE.md:187` 明文禁止新代码直投 | 列进取舍第 10 条,用户点头才写 |
| 渲染批次和别的会话抢 Windows 引擎 | 引擎多会话共用 | 每批次动前三查 + L2 锁,TTL 给足;引擎队列检查作第二道闸 |
| 应用重开后重切分片,两机分片名不同 | 12-02 20:10 发生过 | 推送排在打开应用之前(只推 1 个存盘件);之后再同步走清单连换,由用户定 |
| Windows 应用在驾,推送中止 | 本次未连机核实 | 推送脚本第一道关口就止,不产生半截写;结束实例要用户点头 |
| 正式位重合成的命令是复原的 | 当晚命令零留档 | 另一个上下文读过 + 真库干跑对上预演计划才跑;先备份旧片;补不出就本轮不替换正式片 |
| 预演驱动脚本写死了日期和锁主 | `wincompose_run.sh:71、20` | 用参数化副本,另一个上下文逐行对读 |
| Windows 临时目录占盘 | 预演根含 17 镜在役片拷贝 | 10.5 清理(L3,用户点头) |

**回退(不删除任何现有可用件,只备份和替换):**

- 旧定稿图 `S05/S06/S07-final-1128.png` 全程不动,新图另名(`SNN-final-1203.png`)落盘;要退回旧图,把分片里该镜 `keyframes[0].mediaRef.path` 改回旧图即可,旧图的哈希仍是 `imageReview` 里记的那个(22dbffa4…/72fb346f…/ae8f7536…)。
- 旧在役片:提升时进 `$F/promote-backup-<时间>-sNN/in-service-old.mp4`,当前三支在役片的哈希前缀是 89dd754042e1 / bc6a2e0f3b9e / 3cdfdaac1cfc(我现算,与存盘行一致)。把旧片拷回 `videos-4k/sNN-h3-4k.mp4` 这一步任何时候都能做(它是库层文件,不涉及分片名);但分片里若已指向新片,拷回旧片后行与文件就不一致,要和下一条一起做。
- 存盘分片回退,**前提是应用没有重开、分片名没变**(应用零实例,先 `store_snapshot_guard.py snapshot --label fix-1201-s05s07-rollback`):`shasum -a 256` 核对备份目录里的 `promote-record.json`;把本轮第一镜的 `promote-backup-*/storyboards-001-bfd4ca7e.json`(写前态,已加不可变标记)拷回 `$MA/store/studio-workflow/chapters/chapter-001/`;把各镜 `in-service-old.mp4` 拷回;最后 `store_snapshot_guard.py audit`。
- **应用重开并重切分片之后的回退不是拷回文件**:旧名分片拷回去就是未登记分片,会被应用清掉或挪走(规程第二节「不登记=白放」)。那时候要走两条路之一,都要应用零实例、先快照:整份恢复到开应用前的那份快照(`fix-1201-s05s07-final`)的 `studio-workflow/`;或在新窗口里用另一个上下文读过的脚本,把备份分片里这三行的内容写回现行分片。两条路都没有现成工具(没查清),到时候单独立项,不临场发挥。
- Windows 副本回退:推送脚本把被替换的旧分片、旧片留在 `E:\IP\MA\backups\store\ch001-video-campaign-1128-fix-1201-push-backup-s05s07\`(不删),Windows 应用不在驾时原样拷回。
- 正式成片:两机的旧片都在 `exports-prev-<时间>-before-s05s07`(Mac 在 `fix-1201/` 下),拷回正式位并核哈希。
- 候选件、工作夹、日志都在 `$W`、`videos-4k/candidates/`、`_v3-wip/q1-native/` 里,不提升就等于没发生。

## 需要用户拍板的取舍

1. **S05 纳不纳入**:建议纳入(铁山 S05→S06 嗓音差 4.9 个半音、头发三镜三样);只修两镜也可以,步骤不受影响。
2. **钱掌柜的造型以哪边为准**:角色库文字和登记图(圆领、无簪)、1128 实际喂的图(交领白领边、栗褐革带)、现成 S06/S07 的画法、圣经旧造型,四种不一样。建议以「1128 实际喂的图 + 现成 S06 的画法」为准,发饰不写具体物件。
3. **铁山的造型以哪边为准**:角色库文字(左袖管空瘪垂落、右臂自然下垂)和四视图(左肩裸露、右前臂白布带血点、腰系布带)不一致。建议跟图(去掉悬空前臂)。
4. **画面走哪条路**:建议 (a) 链式最小集 + 残留局部修件;(b) 基准图、(c) 只局部修件、(d) 应用内出图出视频各有利弊,见「关键帧方案」。
5. **声音走哪条路**:建议 AudioLock 先试双人镜 S06;用户如果已经不想要锁音,只剩两条——另开实验试引擎原生参考音频(零实弹),或接受现状。
6. **锁音后模型自带的算盘声、拍柜台声等环境声与音效消失**(S07 还有约 4.6 秒没人说话),能不能接受;参考音频不足的部分补数字静音还是补室内底噪。
7. **基频门的口径**:F-28 正文写 1.5 个半音,`voice_stats.py:6` 注释写 2 个半音,定一个。
8. **每镜最多出几张候选就停**:一轮出一张;建议两轮两张,最多三轮三张;修不好就如实写,不硬上。
9. **铁山设定图真源修不修**:建议本轮不动,登记下一轮。
10. **两个新增的直投引擎脚本要不要放行**:协议明文「新代码禁新增直投」(`.claude/CLAUDE.md:187`);它们是既有战役工具加一个参数的副本(`engine_upload_ref.py`、`f-h3-video-batch-ff-audio.ts`)。不放行的话,声音这条路走不了,参考图也传不上引擎。
11. **写盘窗口怎么拿**:建议用户退出或授权结束当时在驾的实例,一次写完;否则只能按空档跑,要多写多审一个链脚本。
12. **正式成片替换**:正式位重合成的命令没有留档,只有复原件。选项:(甲) 复原件经另一个上下文读过、真库干跑对上预演之后照做;(乙) 本轮只出预演成片放 Mac 的「单镜预览」夹,两机正式成片不动,等查清当晚命令再说。不临场发挥。
13. **时间窗口**:约 2–2.5 小时占用 Windows 引擎;视频发车和写盘需要 Mac 应用不在驾;Windows 推送、合成、清临时目录需要 Windows 应用不在驾(结束它要用户点头)。
14. **两机同步的时序**:建议打开应用验收之前先推(只推 1 个存盘件+3 支片+3 张图);应用重切分片之后要不要再同步一次走清单连换。
15. **可见性怎么验收**:由用户自己打开应用看(建议);「视频对比上一版」弹窗和「单镜生产总览」的大播放器不会显示这支新片,要不要由用户在应用里对这三镜重渲。
16. **出片期间 Mac 应用能否重开**(候选模式不写存盘是代码推导,没有先例);保守做法是不重开。
17. **三稿提示词整段**过目后才开始出图。

## 关键假设

计划成立靠下面这些事实;每条带出处,评审时重点核对。

1. 存盘里三镜的定稿图都挂在 `keyframes[0].mediaRef`,视频挂在 `mediaRef`;三镜图像审核与人工视觉审核都是 approved,分镜版本 8/10/11,没有 videoReview,没有英译物料;清单登记的分片全名是 `chapters/chapter-001/storyboards-001-bfd4ca7e.json`。——本次 `$PY` 解析分片与清单的输出。
2. 三镜在役片与配音 wav 都在盘上,哈希与存盘行一致;wav 时长 8.800/12.940/6.960 秒、格式都是 pcm_s16le/24000/单声道,片长 9.449/13.699/11.574 秒;三张定稿图等于 Gem② 那张。——本次 shasum、ffprobe 的输出。
3. 响度:在役片 S03 −13.1、S05 −11.5、S06 −13.3、S07 −11.5、S09 −12.9 LUFS;三支 wav −16.7/−17.3/−19.3 LUFS;成片合成是整片两遍线性响度归一(`assemble_drama_v3_win_1201.py:599-603`)。——本次 ffmpeg ebur128 的输出;脚本行我读过。
4. 纯音量法能分开好坏:在役三镜单秒最高占比 9.4/5.6/16.2% 且连续命中 0 秒;S03 锁音候选第 8–11 秒连续 4 秒命中、占比 82.3–82.6%。——本次按「验收(声音)」里定死的量法复量。
5. 应用取分镜图与在役片的单源规则;剪辑工程视频镜取 mediaRef 在役片;「视频对比上一版」弹窗要有历史候选才渲染;总览大播放器取 Remotion 镜槽。——`storyboard-image-review-gate.ts:22-30`(落库勘察)、`storyboard-adapter.ts:526-537`、`shot-compare-dialogs.tsx:149-229`、`ShotProductionOverview.tsx:90-137`(这三处我读过)。
6. 离线原位改写在册分片、不动清单是安全的;应用在驾时写的分片会被当孤儿挪走。——`studio-workflow-shards.ts:294-308`、`storage-project-sharded.ts:476-486`(落库勘察);规程 `:38-43`。
7. 人工批准含输入指纹(mediaRef、关键帧、分镜版本、哈希),必须排在媒体写入与补哈希之后。——`visual-continuity.ts:687-786`(落库勘察给的出处)。
8. 片内声镜在编译与成片发射时不校验、不发射外挂配音绑定,锁音后不必重盖绑定。——`shot-plan.ts:268-272、347`(我读过这两段)。
9. 逐镜校验第二道闸对片内声镜本来就不过。——`数据来源记录.md:345`、`prd.md:225`(我读过)。
10. AudioLock 是精确换音、只有一个音频口、会驱动画中人物张嘴。——Windows 引擎节点目录(声线勘察)、`h3-shot-video-workflow.ts:589-608`、`.trellis/tasks/archive/2026-12/11-30-single-shot-ref-audio/prd.md:8、48`(后两行我读过)。
11. 现有三支 wav 同角色跨镜基频差约 1 个半音,音色档案固定;S06 的 wav 是两人各一句拼成的。——声线勘察二、三;评审员解码量过 S06。
12. 组装器给了 audioRef 就会注入 1005/1063/3045;S03 双人镜实弹过一次,台词入轨,但没有过用户终验。——`h3-shot-video-workflow.ts:831-832`、`.trellis/tasks/archive/2026-12/11-30-single-shot-ref-audio/prd.md:46`。
13. f1 对视频镜能取到基底(走 `keyframes[0].mediaRef`),基底是定稿图内嵌的请求图;f2 一镜一发、同镜半小时内连发要 `--same-session`。——`f1-build-requests.py:271-279、283-286`;`f2-fire.py:302-311`;1128 的 `fire.json` 时间戳。
14. 四张 1128 参考图仍在 Windows 引擎输入目录;引擎在线、队列空闲。——12-02 深夜 curl GET `/view`(四个 200)、`/queue`(0/0)、`/system_stats`。
15. 提升工具的门与写序、备份位置、图和视频可同一次调用、期望哈希收裸哈希;补哈希工具收「清单全名=哈希」;人审批准工具用法。——`promote_fix.py:3-34、156-240、283-284、302-335`;`backfill_kf_sha.py:3-17、85-95、154-156`;`approve_visual_human.ts:1-22`;`real_chain_s16.sh:62-107`。
16. 提示词各段能过引擎两道门禁和旧词扫描。——本次只读加载 `_gongbi_gate.py` 对草稿六段实跑,全部为空、旧词零命中。
17. 推送工具件清单格式与七道关口;Windows 控制锁四级定义与动前三查。——`winpush_build_items.py:3-12、35-58`;`push_v2.ps1.tpl:3-27、40-88`;`expand_verify_v2.ps1.tpl:5-22`;`win-control-lock.sh:5-12`;`.claude/CLAUDE.md:185-187`(都读过)。
18. 合成预演与正式重合成的耗时;Windows 合成脚本直接写正式位、不带备份。——`wincompose-193313/run.log`(我读过);`数据来源记录.md:353`;`assemble_drama_v3_win_1201.py:48-55、647、654`。
19. 存盘现状:外接盘在位、唯一快照 `20261202-202820-p3-1202-r15-post`、审计一致、待改分片与快照逐字节相同。——落库勘察 12-02 23:04–23:14 的只读检查;评审员复核;我复核了外接盘快照目录在。
20. 用户 11-30 裁定「以后走片内声音」;12-02 在 S03 上否过锁音候选;成片在 Windows 合成。——`.trellis/tasks/archive/2026-12/11-30-ch001-baked-audio-subtitle-sync/prd.md:5`、`.trellis/tasks/12-02-installed-smoke-four-issues/prd.md:349/353/368`(声线勘察给的出处);`compose_film.py:8`。

**没查清的事(每条附核实办法):**

- 用户说的「打开软件时就能看到」具体指哪块界面;工作台剪辑工程是现建还是读 `store/editing.json`。核实:用户打开应用后指认;读剪辑工程装载代码。
- 1128 那批参考图当时是怎么传到引擎的。核实:rg `upload` 于 `.zcode/workflow-drafts/q1-*.py`。
- `q8-edit.py --crop` 的坐标写法。核实:跑一次 `--check` 看报错。
- 产出 Windows 探测输出的脚本;12-02 推送时实际的传输与执行命令行。核实:问当天执行的会话,或让另一个上下文读第 9.3 步的复原命令。
- 正式位重合成的启动命令(计划任务 `Ch001Official_193313` 怎么起的);12-02 Windows 上一版备份的完整路径。核实:同上;留档 `wincompose-193313/dryrun-win-realroot.txt`、`plan-win-realroot.txt`。
- Windows 侧现状(应用是否在驾、清单现值、正式成片与备份路径)。核实:第 9.1 步的只读探测。
- 「锁音后片内电平≈喂进去的 wav 电平」「补到片长能消掉 400 赫兹纯音」都是推断(节点源码在 Windows 上)。核实:试片实测。
- 三件只读审计工具本次未运行,当前基线没有实测值。核实:第 0.3 步先跑。
- `verify_candidate.py` 依赖的 whisper 模型在不在盘;`f20-h3-preflight.ts`、`prepare-desc-en.ts`、q8/q9/q10 的前置条件。核实:发车前各跑一次干跑。
- `verify_film_audio.py --shot` 收不收镜号列表;`expand_verify_v2.ps1` 后半段的输出行名。核实:读这两个脚本的后半部分。
- `docs/prompts/Qwen-Image-2.1/09-图生图指令写作规范.md` 没读,草稿只对了十型手册。核实:写稿的人读一遍。
- 出片期间应用能否重开(候选模式不写存盘是代码推导,没有先例)。核实:保守做法是不重开。
