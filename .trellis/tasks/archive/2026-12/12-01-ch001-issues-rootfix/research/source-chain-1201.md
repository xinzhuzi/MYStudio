# 源头实查记录(1201;父任务 12-01-ch001-issues-rootfix)

> 目的:回答用户「分镜表是否是犯错的源头?你要实际查查」,并对交接清单〇节的结论做更正。
> 方法:读应用源码(一手)+ 只读扫描存量库(App 在用存盘 `IP/MA/store/studio-workflow/`,只读不写)+ 读剧本/分镜/决策档。所有 file:line 为 1201 06:00 工作树读数。

## 一、代码事实表(逐条读过源码)

| 事实 | 位置 | 读到什么 |
| --- | --- | --- |
| H3 提示词层的台词拆行 | `apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts:116-129` `parseDialogueLines` | 正则 `^([^：:]+)[：:](.+)$` 取冒号前整串当说话人;`narrator = speaker === "" || isNarratorSpeaker(speaker)`;其余=角色行 |
| 旁白判定真源 | `apps/frontend/lib/studio/chapter-voiceover.ts:5,106-108` | `NARRATOR_LABELS = {旁白, vo, 画外音, 解说}`;`isNarratorSpeaker` 是 trim+小写后的**精确集合匹配** |
| 选声层已有的画外记法 | `apps/frontend/lib/studio/chapter-voiceover.ts:92-104` | `VOICEOVER_SUFFIX_RE`(角色名后的 O.S./V.S./V.O./OS/VS/VO/画外音,含括号形态)只用于剥后缀找角色;`MOOD_ANNOTATION_RE`(角色名后 1–12 字括注=情绪注记)用于剥注记取纯名 |
| 逐镜音频政策 | `h3-shot-prompt.ts:68-70` `dialogueAudioPolicy` | 有角色行→`full`(台词进 `<d>` 块、驱口型),否则 `ambient`(「No dialogue…lips stay closed.」) |
| 提示词只注角色行 | `h3-shot-prompt.ts:131-148` `renderDialogue` | 只渲染 `splitDialogueLines().character`;说话人名取原始标签(含括注) |
| 描述直拼中文 | `h3-shot-prompt.ts:150-165` `formatDescription` | `parts = [...lead, input.videoDesc.trim(), input.action?.trim()]`;`shotSize`、`sound`、`voiceMood` 亦原样进提示词;只有运镜经 `mapH3CameraMove`(:98-114)映射成英文 |
| 自家规范要求英文 | `.agents/skills/h3-prompt-writing/SKILL.md:41` | 「Write rewrite sections in English; preserve dialogue, lyrics, and visible scene text in their original language.」 |
| 规范禁止第二个旁白集 | `.trellis/spec/frontend/editing-audio-subtitles.md`「Unified narrator predicate (2026-10-11)」 | 两层必须共用 `chapter-voiceover.isNarratorSpeaker` 这一个判定源;「Do not introduce a second, narrower narrator set」 |
| 组装器取字段 | `apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.ts:151-162,393-415` | `description = shot.videoDesc.trim() \|\| shot.prompt.trim()`;`action = semantics?.action \|\| [actionIn, actionOut].join(" ")`;`lines: shot.lines` |
| 文案逐字自检门 | `apps/frontend/lib/comfyui/h3/h3-workflow-shared.ts:64-72` | 清单=full 档的角色行正文(与 `renderDialogue` 同一解析源);缺席即抛错禁派发 |
| 派发链 | `apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts:446-567` `runStoryboardH3ShotVideoStep` | ①图片人审硬门(:464-468)②首帧字节对账(:477-479)③组装(`policy: dialogueAudioPolicy(shot.lines)`,:496-507)④执行⑤远端直落或收件箱回收 |
| 落账真身 | `apps/frontend/lib/comfyui/h3/h3-shot-landing.ts:36-74` `landH3ShotVideo` | 直接 `mediaRef = video`、`outputVersion+1`、`h3DurationUs`、`h3AudioPolicy`;`policy==="full" && audioMix===undefined` 时自动 `h3-baked`;`addVideoCandidate` 只是台账(`state:"ready"`) |
| 三档混音 | `apps/frontend/lib/studio/remotion/shot-plan.ts:56-57,100-101,319,324-325,385-390` | `h3-baked`=片内声全音量且排除全部外挂音频绑定;`tts-stack`=视频静音+配音轨(缺省);`mixed`=视频 `H3_MIX_VOLUME=0.35`+配音轨 |
| 在途任务的路由器依赖同一判定 | `apps/frontend/lib/comfyui/h3/h3-shot-audio-material.ts:60` | `dialogueAudioPolicy(shot.lines) !== "full"` → 画外镜回退;=full 才喂 AudioLock |
| 图片侧人审门(范式) | `apps/frontend/lib/studio/storyboard-image-review-gate.ts:17-83`;`.trellis/spec/frontend/storyboard-image-review-gate.md` | 单一判据真源+唯一写入口(`reviewStoryboardImage`)+「每个出视频入口都必须调」 |
| 分镜生成硬约束 | `apps/frontend/lib/studio/storyboard-table.ts:100-113` `voiceoverGuard` | 现行规则:「角色台词保留 `角色名：台词内容`；旁白/OS/VO 照剧本原文写 `旁白：内容`」;钉这条文案的测试=`storyboard-table.test.ts` |
| 分镜落库时定选声 | `storyboard-table.ts:269-349` `toStoryboardItems` | 经 `buildStoryboardVoiceoverItem` 定 `speakerId/speechUtterances`;未注册说话人按 `unknownSpeaker:"narrator"` 兜底 |
| 剧本手册的通道定义 | `apps/frontend/assets/studio-manuals/story_skills/Daojie_xianxia/script_narrative.md:42-46` | 「四、旁白腔与内心独白」:`V.S.（旁白）`、`OS（内心独白）` |
| 应用内辅助模型调用先例 | `apps/frontend/components/panels/studio/fixed-voice-profiles.ts:110-117` | `aiManager.text({ binding:{agent:"universalAi"}, messages, temperature })` |

## 二、存量库只读扫描(脚本与原始输出在 `lines-scan/`)

重跑命令(任一目录,零写入):

```bash
python3 -I .trellis/tasks/archive/2026-12/12-01-ch001-issues-rootfix/research/lines-scan/scan_lines2.py "/Users/zhengbingjin/Project/IP/MA/store/studio-workflow"
python3 -I .trellis/tasks/archive/2026-12/12-01-ch001-issues-rootfix/research/lines-scan/scan_tts_side.py
python3 -I .trellis/tasks/archive/2026-12/12-01-ch001-issues-rootfix/research/lines-scan/scan_label_split.py
```

分片结构:`chapters/chapter-NNN/storyboards-NNN-<hash>.json` → `{state:{storyboards:[…]}, version}`。`scan_lines.py/.out` 是首版(分类较粗,保留作对照),`scan_lines2.py/.out` 是定稿版。

### 读数(1201 06:0x)

- 分片 2,058 个;有台词的章 2,056;镜 47,416;台词行 47,419(带标签 47,408 + 无冒号 11);**全库只有首章 19 镜出过视频**(`h3-baked/full` 14、`mixed/full` 3、`undefined/ambient` 2)。
- 记法分类(全库 | 首章):

| 记法类 | 例 | 全库行数 | 首章 | 现行应用判成 |
| --- | --- | --- | --- | --- |
| `角色名[（情绪）]:`(张嘴) | `赵四（冷笑）：` | 34,385 | 18 | 角色张嘴(对) |
| `旁白:` | `旁白：` | 3,686 | 4 | 旁白(对) |
| `旁白（情绪）:` | `旁白（平叙沉郁）：` | 1,410 | 0 | **角色张嘴(错)** |
| `V.S.（角色、情绪）:` | `V.S.（老婆子、念叨）：` | 204 | 0 | **角色张嘴(错)** |
| `角色名（OS、情绪）`/`（…转OS）`/`OS（角色、情绪）` | `晏燎（OS、涩）：` | 7,478 | 0 | **角色张嘴(错)** |
| `角色名（画外…）`/V.O./内心 | `苦叶方丈（画外、苍老）：` | 245 | 0 | **角色张嘴(错)** |
| 无冒号整行 | — | 11 | 0 | 旁白 |

- **带画外/旁白记法却被判张嘴:9,337 镜(9,337/47,416=19.7%)**(`shots_cur_lips` 43,720 → `shots_new_lips` 34,383)。
- 每镜通道组合:仅张嘴 34,382;仅画外角色声 7,723;仅旁白 5,106;仅 V.S. 204;**张嘴+旁白同镜 1(首章 S15)**;张嘴+画外角色声同镜 0;无冒号续行紧跟有标签行 0。
- 两层「标签/正文」切分是否一致(`scan_label_split.py/.out`):47,419 行里 47,417 行两层一致;**只有 2 行分歧**——首章 S01 `赵四（凶横；音量不高却笃定，字字砸实）：`、S07 `钱掌柜（冷笑；音量不高，语速不加快，落“石”字后半拍停）：`,括注里带逗号,选声层正则(标签字符集排除句读)不中→整行判成无标签旁白(落库 `speakerId=narrator`、无 `speechUtterances`),提示词层当角色张嘴。
- 选声侧落库 `speakerId`(`scan_tts_side.out`):`旁白（情绪）` 1,410 镜=narrator;`(OS…)` 7,276 镜=角色本人、202 镜=narrator;`V.S.` 176 镜=narrator、28 镜=角色;带 `speechSpeakerFallback="narrator"` 兜底的占绝大多数。**选声侧分对了,提示词侧分错了。**

### 首章逐行现状(`scan_lines2.out` 末段)

22 行:18 行张嘴类 + 4 行 `旁白:`(S12、S15 第二行、S16、S19)。其中无通道标记但实为画外的 4 行:S04 `独孤剑尘（压抑）：`、S08 `独孤剑尘（低哑）：`、S17 `独孤剑尘（压抑）：`、S18 `太一宗弟子（轻狂）：`——与交接清单「22 行/4 行旁白标签」一致。

## 三、剧本层对照(标记在哪丢的)

| 件 | 读数 |
| --- | --- |
| 10-13 旧版剧本(战役研究档 `drama_chapter-001_1013.md`) | :23 `OS（独孤剑尘，隐忍）：不是每一鞭，都该他挡。`;:88-89 `OS（独孤剑尘，震动/隐痛）：…`;:94 人物表「宗门弟子二人，仅画外声」;:98-99 `宗门弟子（画外，酒酣）：…` → **标记齐全** |
| 10-13 导演计划(`directorPlan_1013_1828.md`) | :108「太一宗弟子轻狂懒洋洋（V.S.）；OS独孤剑尘低哑克制」;:125「宿命只藏在OS里」 → 标记齐全 |
| 10-27 转译稿 v2(`scriptDraft_v2_1027.md`) | :12「存量 OS 两处转轨……发声者改旁白」;:155 `~~V.S.（太一宗弟子，轻狂）：…~~`(划线退役) |
| 现行剧本文件 `IP/MA/novel/drama/chapter-001_漫剧.md`(11-30 09:06) | :28 `独孤剑尘（压抑）：十年了。…`;:50 `独孤剑尘（低哑）：这双手…`;:97 `独孤剑尘（压抑）：背囊里，归元又是一烫。`;:106 `太一宗弟子（轻狂）：这镇子灵矿产量又涨了…` → **无通道标记** |
| 剧本库抽样(4,125 章抽 60 章) | 前缀式 `OS（角色，情绪）：` 411 行;`角色名（画外…）` 6 行;`角色名（情绪）` 2,899 行 → 剧本层主流写法带标记 |

结论:首章这 4 行的通道标记是在 10-27 之后的剧本改版中丢的;分镜表按手册硬规则「剧本每一句台词逐句分配进台词列」(`director_storyboard_table_narrative.md:108-111`)逐字照录,继承了缺标记。库内其余 2,055 章分镜行普遍带标记,丢失点不在分镜表,而在应用装配层不认。

## 四、对交接清单〇节的更正

| 交接清单原话 | 实查 | 处置 |
| --- | --- | --- |
| 「lines 列 22 行里只有 4 行带旁白标签,内心独白格式上无法表达画外」 | 首章属实;但全库 9,337 镜用 `（OS、情绪）`/`旁白（情绪）`/`V.S.（…）`/`（画外…）` 表达了画外——**格式能表达,应用不认** | P1 的解法从「分镜表加通道标记」更正为「应用判定源认全既有记法」;首章 4 行改标单列为内容项(U-A2) |
| 「分镜表是三类源头之一(A 层)」 | 主源=应用装配层(判定只认一种写法);次源=首章剧本改版丢标记;分镜表只是逐字照录的载体 | 父 PRD「源头实查」节 |

## 五、P7 落点事实(供子任务 B 立案)

- 视频落账三条路都经 `landH3ShotVideo`:远端直落(`use-storyboard-h3-video-batch.ts:217`)、收件箱消费器(`apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts:108`)、存量配对挂载(`h3-shot-landing.ts:211`);新片一律直接覆盖在役 `mediaRef`。
- `VideoCandidate`(`apps/frontend/types/studio-production-types.ts:60-69`)是台账;`ShotVideoCompareDialog`(`apps/frontend/components/panels/studio/shot-compare-dialogs.tsx`)已有「当前版 vs 上一版」对比;`selectVideoCandidate`(`apps/frontend/stores/studio/production-slice.ts:40-46`)只改轨道的 `selectedVideoId`,不写分镜 `mediaRef`;`h3-orphan-importer.ts` 只入候选、「设为当前」明写不做。
- 图片门范式:判据真源 `storyboard-image-review-gate.ts`、唯一写入口 `reviewStoryboardImage`(`apps/frontend/stores/studio/storyboard-slice.ts:301-342`)、替换时作废逻辑 `mergeStoryboardReplacement`(`apps/frontend/stores/studio/studio-store-continuity-helpers.ts:47-109`)、人审面板 `VisualContinuityReviewPanel.tsx`。
- 应用内无语音识别能力(`whisper|asr` 在 `apps/frontend/lib`、`apps/frontend/electron`、`apps/backend` 只命中模型目录/字幕模型名,无转写管线)→ 台词转写门只能留在会话侧工具。

## 六、P9 线索(未取证完,只记落点)

`apps/frontend/lib/studio/editing/storyboard-adapter.ts:168-355` 在建剪辑工程时按分镜生成字幕夹(文本取 `subtitleText(storyboard)`,优先 `ttsSpokenText`);分镜有 `stale` 标记与 `allowStaleStoryboards` 策略。「台词/配音变更后既有剪辑工程的字幕是否标过期」未查,立案前先取证。

## 七、本次没做成/没查的

- 没有逐章核对 2,056 章分镜行与各自剧本行的标记一致性(只做了抽样与首章全量)。
- 没有验证「英文描述是否会被念出」的反向命题(战役只验证了「英译后旁白消失」12 镜);`shotSize/sound/voiceMood` 三段中文是否会被念,未单独验证——首章 12 镜英译后这三段仍是中文,whisper 未见念出,记为观察项。
- 没有读 Windows 侧存盘(两机主从:以 Mac 为准)。
