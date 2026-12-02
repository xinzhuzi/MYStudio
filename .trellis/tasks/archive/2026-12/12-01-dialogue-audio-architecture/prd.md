# 应用台词通道与音频架构改造:谁说话判定单一真源·描述英译·音频档位自动分流

## Goal

让应用自己出的每一支分镜视频都分得清「谁在说话」、不再把画面描述念出来、并按台词通道自动选对混音档——把 11-30 役只能靠离线脚本规避的三件事变成应用的缺省行为:

1. **谁说话(P1,用户定级重大)**:带画外/旁白记法的台词行一律不张嘴。全库 47,416 镜里有 9,337 镜(19.7%)带着明写的画外/旁白记法,应用今天仍把它们判成角色张嘴台词。
2. **不念描述(P3)**:画面描述与动作在派发前英译并存盘;缺英译的镜拒绝派发。首章 19 镜有 8 镜因中文描述被模型念成乱序旁白。
3. **自动分档(P4/P5/P13)**:仅张嘴=片内声;仅画外=环境声垫底+声线轨;张嘴与旁白同镜=片内台词全音量+旁白轨。
4. **规则同步**:分镜生成硬约束写明通道记法与「视频镜画面内不带字物件」(P2)。

父任务:`12-01-ch001-issues-rootfix`(总纲、15 条问题台账、候裁点总表)。本任务承接其中 P1、P2(规范文字)、P3、P4、P5、P13。

本任务是在途任务 `11-30-single-shot-ref-audio`(P6)的正确性前置:其路由器 `apps/frontend/lib/comfyui/h3/h3-shot-audio-material.ts:60` 用 `dialogueAudioPolicy` 判「张嘴镜」才喂 AudioLock;通道判定不改,内心独白镜会被驱口型。

## 已核实事实(1201 逐条读过源码/只读扫描;全文见父任务 `research/source-chain-1201.md`)

1. H3 提示词层的拆行 `parseDialogueLines`(`apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts:116-129`)只认精确旁白标签集 `{旁白,vo,画外音,解说}` 与无冒号行,其余一律当角色张嘴行进 `<d>` 块。
2. 选声层 `apps/frontend/lib/studio/chapter-voiceover.ts` 早有画外记法与情绪注记的剥离逻辑(:92-104),但只用于找角色定声线;`isNarratorSpeaker` 是精确匹配(:106-108),`旁白（平叙沉郁）` 不算旁白。
3. 存量库(2,056 章 47,416 镜)记法分布:`角色名（OS、情绪）` 7,478、`旁白（情绪）` 1,410、`V.S.（角色、情绪）` 204、画外/VO/内心 245、`旁白` 3,686、张嘴 34,385。选声侧落库 `speakerId`:`旁白（情绪）`=narrator、`(OS…)`=角色本人——选声侧分对了,提示词侧分错了。
4. 两层连「标签/正文怎么切」都是两套正则(H3 层 `h3-shot-prompt.ts:122`,选声层 `chapter-voiceover.ts:219`);全库只有首章 S01、S07 两行因括注里带逗号而分歧(选声层整行判成无标签旁白)。
5. 每镜通道组合:仅张嘴 34,382、仅画外角色声 7,723、仅旁白 5,106、张嘴+旁白同镜 **1**(首章 S15)、张嘴+画外角色声同镜 **0**。
6. 规范 `.trellis/spec/frontend/editing-audio-subtitles.md`「Unified narrator predicate (2026-10-11)」已规定两层共用 `chapter-voiceover.isNarratorSpeaker` 一个判定源、禁另立第二个旁白集——本任务是沿着这一条扩展,不是另起炉灶。
7. 描述直拼中文:`formatDescription`(`h3-shot-prompt.ts:150-165`)把 `videoDesc`、`action`、`shotSize`、`sound`、`voiceMood` 原样写进提示词;项目自己的规范 `.agents/skills/h3-prompt-writing/SKILL.md:41` 要求描述段用英文。战役验证过的有效做法=只英译「描述+动作」(12 镜 whisper 干净;`shotSize/sound/voiceMood` 仍是中文,未见被念出)。
8. 组装器取字段:`description = shot.videoDesc.trim() || shot.prompt.trim()`、`action = shotSemantics.action || [actionIn, actionOut].join(" ")`(`apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.ts:151-162,393-415`)。
9. 出视频入口有两个:批量/单镜 `runStoryboardH3ShotVideoStep`(`apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts:446-567`)与画布直开(`apps/frontend/components/panels/comfyui/comfy-canvas/comfy-canvas-open-workflow.ts:177-208`);两处都已挂图片人审门。
10. 落账真身 `landH3ShotVideo`(`apps/frontend/lib/comfyui/h3/h3-shot-landing.ts:36-74`):`policy==="full" && audioMix===undefined` 时自动 `h3-baked`,其余不动(缺省=`tts-stack`,视频静音)。
11. 三档混音(`apps/frontend/lib/studio/remotion/shot-plan.ts:319-325,385-390`):`h3-baked`=片内声全音量、排除全部外挂音频;`tts-stack`=视频静音+配音轨;`mixed`=视频 `H3_MIX_VOLUME=0.35`+配音轨。张嘴+旁白同镜时无论哪档都顾不全:`h3-baked` 丢旁白,`mixed` 把片内台词也压到 0.35。
12. 来源指纹 `storyboardSourceFingerprint`(`apps/frontend/stores/studio/studio-store-continuity-helpers.ts:133-153`)哈希 `lines`、`speakerId`、`videoDesc`、`shotSemantics` 等指定字段;新增顶层可选字段不进指纹、不标脏镜(放进 `shotSemantics` 则会)。`updateStoryboard` 只剥 `visualReview/imageReview`(`apps/frontend/stores/studio/storyboard-slice.ts:222-227`),其余字段可写。
13. 应用内辅助模型调用先例:`aiManager.text({ binding:{agent:"universalAi"}, messages, temperature })`(`apps/frontend/components/panels/studio/fixed-voice-profiles.ts:110-117`);文本哈希先例 `sha256Text`(`apps/frontend/lib/studio/remotion/canonical-json.ts:14`)。
14. 分镜生成硬约束清单 `voiceoverGuard`(`apps/frontend/lib/studio/storyboard-table.ts:100-113`);现行句「角色台词保留 `角色名：台词内容`；旁白/OS/VO 照剧本原文写 `旁白：内容`」;测试以「分镜配音硬约束」为锚句(`apps/frontend/lib/studio/storyboard-table.test.ts:128,140,165`)。
15. 全库只有首章 19 镜有图(且都已过图片人审)与 19 镜有视频;第二章 19 镜有图但未人审;其余 4,122 章只有文字——改装配层与落账规则对已产成片零影响;实弹只能借首章已审首帧、以离线候选方式进行。

## 现状状态面与目标转移(state-mind)

### 每行台词在应用里的归属(现状 → 目标)

| 记法(库内实存) | 例 | 选声层(现状) | 提示词层(现状) | 提示词层(目标) |
| --- | --- | --- | --- | --- |
| `角色名[（情绪）]:` | `赵四（冷笑）：` | 角色声线 | 张嘴 `<d>` | 张嘴 `<d>`(不变) |
| `旁白:` / `旁白（情绪）:` | `旁白（平叙沉郁）：` | 旁白声线 | 前者旁白;**后者张嘴** | 旁白(不张嘴) |
| `V.S.（角色、情绪）:` | `V.S.（老婆子、念叨）：` | 多为旁白声线 | **张嘴** | 旁白(不张嘴) |
| `角色名（OS、情绪）`/`（…转OS）`/`OS（角色、情绪）` | `晏燎（OS、涩）：` | 角色本人声线 | **张嘴** | 画外角色声(不张嘴,声线仍走选声层结果) |
| `角色名（画外…）`/V.O./VO | `苦叶方丈（画外、苍老）：` | 角色或旁白兜底 | **张嘴** | 画外角色声(不张嘴) |
| 无冒号整行 | — | 旁白 | 旁白 | 旁白(不变) |

### 派发与落账转移表(目标)

| 当前态 | 事件 | 守卫 | 次态 | 动作 |
| --- | --- | --- | --- | --- |
| 镜有张嘴行 | 派发 | 英译物料在位且未过期;无「张嘴+画外角色声」 | 引擎入队 | 提示词=英文描述+张嘴行 `<d>`;政策 `full` |
| 镜只有画外/旁白行 | 派发 | 同上 | 引擎入队 | 提示词=英文描述+「No dialogue…lips stay closed.」;政策 `ambient` |
| 镜同时有张嘴行与画外角色声行 | 派发 | — | **拒绝** | 报「请把画外句拆到单独一镜或改写为旁白」;零引擎入队 |
| 英译物料不在位/过期 | 派发前 | — | 自动翻译 | 一次调用、落字段、再过守卫 |
| 翻译不可用/失败/产出含中文 | 派发前 | — | **拒绝** | 报「缺英文画面描述」;不回落中文 |
| 翻译成功但写库失败 | 派发前 | — | **拒绝** | 报「英文画面描述写入失败」;零引擎调用 |
| 新片落账·镜只有张嘴行 | 落账 | `audioMix` 未被显式设过 | `h3-baked` | 不变 |
| 新片落账·镜只有画外/旁白行 | 落账 | 同上 | `mixed` | 视频环境声 0.35+声线轨 |
| 新片落账·镜有张嘴+旁白 | 落账 | 同上 | `mixed`(视频音量 1.0) | 片内台词不被压低,旁白走配音轨 |
| 新片落账·用户已设 `audioMix` | 落账 | `audioMix !== undefined` | 保持用户值 | 不覆写(不变) |

没有死端:被拒绝的两类都有明写的出路(拆镜/改写;配置文本模型或手填英译)。

## Requirements

- R1 单一通道判定源:在 `chapter-voiceover.ts` 新增纯函数,把一行台词的标签判为「张嘴」或「画外(无人张嘴)」,H3 提示词层的拆行只经它判定。须认全库内既有记法——精确旁白标签 `旁白/vo/画外音/解说` 及其带括注形态;标签任一位置含 `OS`、`O.S.`、`转OS`、`V.S.`、`V.O.`、`VO`、`VS`、`画外`、`画外音`、`内心`、`独白`(拉丁词须有词边界);无冒号整行=旁白(不变)。两层共用同一个「标签/正文」切分规则:首个冒号前的整串为标签(上限 64 字),允许尾部括注内含任意字符;括注外含句读(。！？；“”「」与逗号)的不算标签(判为无标签旁白)。
- R2 口型跟随通道:逐镜音频政策为 `full` 当且仅当该镜至少一行「张嘴」;只有张嘴行进 `<d>` 块(台词渲染、分段分配、文案逐字自检清单同源);只有画外/旁白行的镜为 `ambient`(既有「No dialogue in this clip; the characters' lips stay closed.」句)。画外角色声行不进提示词。
- R3 两层同口径可机器证明:对「每行台词在应用里的归属」表的六类记法与边界用例(拉丁词边界如 `BOSS`、括注内逗号、括注外逗号、超长标签、无冒号、`解说:`)写用例,断言通道判定结果,且选声层解析与提示词层拆行对同一行给出相同的标签与正文;`speakerId` 的产生逻辑零改动。
- R4 英译物料:`StoryboardItem` 新增可选顶层字段 `h3DescEn`(英文画面描述、英文动作、来源哈希、来源 `auto|manual`、更新时间);来源哈希绑定当前中文画面描述(为空回退 `prompt`)与动作文本,中文一改即视为过期;应用内经 `aiManager.text` 忠实翻译一次即存,可手改;写该字段不改来源指纹、不标脏镜。
- R5 缺英译禁派发:两个出视频入口(批量/单镜、画布直开)派发前调用同一判据函数。物料在位且未过期=用英文描述与动作组装提示词;不在位或过期=先自动翻译并落字段;翻译不可用、翻译失败、产出含中文或写入失败=拒绝派发并给大白话原因,不静默回落中文。文案逐字自检门口径不变(清单只含张嘴台词正文)。
- R6 落账按通道自动分档(仅当 `audioMix` 未被显式设过):镜只有张嘴行→`h3-baked`(不变);镜只有画外/旁白行且有台词→`mixed`;无台词镜不动;用户已设任意值不覆写(不变)。
- R7 张嘴与旁白同镜:落账自动 `mixed`,混音时该镜视频音量保持 1.0(片内台词不被压低),旁白行走配音轨。张嘴与画外角色声同镜:拒绝派发并提示拆镜(库内 0 镜)。
- R8 分镜生成硬约束同步(`storyboard-table.ts` 硬约束清单):(a) 写明通道记法的写法——张嘴=`角色名（情绪）：`、旁白=`旁白：`、内心独白=`角色名（OS、情绪）：`、画外人声=`角色名（画外音、情绪）：`,并禁止把 OS/画外行写成不带标记的 `角色名（情绪）：`;(b) 视频镜画面内文字载体规则——匾额/告示/招牌/幌子/黑板/书信/碑文等带字物件一律写「素面无字」或让其字面不入画,动作含书写时机位避开字面。保留锚句「分镜配音硬约束」与既有顺序。

## Acceptance Criteria

- [x] AC1(R1) 〔证据:implement.md AC 对照;`chapter-voiceover.test.ts` 89 例绿(独立评审 A 亲跑)〕 通道判定用例全绿:六类记法各至少一例(取库内实例)+边界用例(`BOSS（怒）：` 判张嘴;`赵四（凶横；音量不高，字字砸实）：` 标签=`赵四（凶横；音量不高，字字砸实）`;`风停了，他想：走吧` 判无标签旁白;65 字标签判无标签;`解说：` 判旁白)。
- [x] AC2(R2) 〔证据:implement.md AC 对照;`h3-dialogue-regression.test.ts` 243 例=82 行语料通道例+79 镜组装例+82 两层对拍,绿〕 用首章现行 22 行与库内各类抽样共不少于 60 行回归:画外/旁白类行不出现在提示词的 `<d>` 块;张嘴行逐字仍在提示词(文案逐字门通过);只有画外/旁白行的镜,提示词含「No dialogue in this clip; the characters' lips stay closed.」且政策为 `ambient`。
- [x] AC3(R3) 〔证据:既有断言改动=0 条(测试件 diff 只增行,评审 A 逐件核);两层逐行对拍 82 例绿〕 两层同口径用例全绿:`parseStoryboardSpeech` 与 `splitDialogueLines` 对每个用例给相同标签与正文;`chapter-voiceover.test.ts`、`storyboard-table.test.ts` 既有用例零改动全绿;因新口径必须改的既有断言逐条列明原因(预期不超过 3 条)。
- [x] AC4(R4) 〔证据:`h3-desc-en.test.ts` 20 例绿(含 sound 扩展 5 例);指纹不变例绿〕 物料与过期判定:中文描述改一字→来源哈希变→物料判过期;写入 `h3DescEn` 前后 `storyboardSourceFingerprint(shot)` 逐字相同;`updateStoryboard` 后字段仍在。
- [x] AC5(R5) 〔证据:批量五例+画布直开 2 例(`comfy-canvas-open-workflow.test.ts`)+runtime 3 例(`h3-desc-en-runtime.test.ts`,a20fbcae2),绿〕 派发门:批量入口五例(物料缺失→自动翻译一次、落字段、派发成功;物料过期→重译;模型失败/不可用→拒绝,错误文案含「英文画面描述」且零引擎调用;产出含中文→拒绝;写入失败→拒绝且零引擎调用),画布直开入口至少覆盖「模型失败」与「拆镜」两例;模型调用全部走注入桩。
- [x] AC6(R6) 〔证据:`h3-shot-landing.test.ts` 23 例绿(含另一会话评审⑤补「无台词行不写 audioMix」3 例,1849e238d)〕 落账分档:只有张嘴行→`h3-baked`;只有旁白行→`mixed`;只有画外角色声行→`mixed`;无台词→`audioMix` 不变;已设 `tts-stack`→不覆写。
- [x] AC7(R7) 〔证据:张嘴+旁白→mixed+音量 1.0(`shot-plan.test.ts` 43 例);张嘴+画外角色声拒绝(批量例④文案含「拆」)〕 张嘴+旁白同镜→落账 `mixed` 且混音视频音量 1.0、配音轨在场;张嘴+画外角色声同镜→派发被拒,错误文案含「拆」。
- [x] AC8(R8) 〔证据:`storyboard-table.test.ts` 50 例+手册契约六套 262 例绿(评审 A 亲跑)〕 生成硬约束:新规则两句在场;锚句「分镜配音硬约束」仍在且位于手册上下文之后;`manuals.test.ts`、`daojie-manual-contract.test.ts`、`manual-alignment-contract.test.ts`、`storyboard-table.test.ts`、`daojie-generation-audit.test.ts`、`daojie-writeback.test.tsx`、`useProductionPlanningActions.test.tsx` 全绿。
- [x] AC9 〔1201 主会话逐段亲跑+基线树对拍:`test:all` 因既有红 fail-fast;typecheck 0/lint 0/全量 vitest 10,341 过 128 败——**128 败零条来自本役**(役前树 `8e6d1c3b9` 跑同一批红文件役前同红同用例),逐条归属见 `research/quality-gate-1201.md`;本役认账的 file-size 三件已登记封顶 aeaf1628a。本 AC 原文条件「红项逐条证明为既有」成立〕 全量门:`cd apps && npm run test:all` 的 `quality-gate-report.json` `ok=true`;若有红项,逐条证明为改动前既有(与改动前基线逐字一致)并记入实施档,不得以「他会话在途」笼统带过。
- [x] AC10 〔1201 主会话亲发亲验(`research/ac10-livefire.md`):a-s08-os 175/175 闭口无人声;a-s10 311/311 张口只念台词;a-s12 277/277 闭口——首版念出 sound 字段→修 ae07983eb/a20fbcae2→v2 重掷转写仅「啊…啊~~~」、描述/动作/音效三组禁词零命中;store manifest sha256 前后相等=零碰在役。v2 画面长出冒火苗大碗=候裁 U-A6〕 实弹(候选制,零碰在役):借首章已过人审的首帧图(全库仅这 19 张过了图片人审),离线直投三支候选——①仅旁白镜(如 S12 的图+其台词行);②张嘴镜(如 S10);③画外角色声镜:借 S08 的图,台词行用测试专用的 OS 记法(`独孤剑尘（OS、低哑）：`+原句,只进离线 runner,不写存盘)。机器门=①③抽帧无人张嘴、②有口型动作,whisper 转写不含画面描述文字,实物帧数=`snapH3LengthFrames(durationTarget)`;候选落本任务目录,不落盘不提升,终验=用户看片。GPU 账约 3 掷×15–20 分钟。
- [x] AC11 〔证据:`h3-shot-audio-material.test.ts` 6 例绿(新增 OS 记法例 audioRef undefined)〕 在途任务路由回归:`h3-shot-audio-material.test.ts` 增一例——`角色名（OS、情绪）` 镜解析结果为回退(不产出 audioRef),全绿。

## 候裁点(与父任务候裁点总表一致;附推荐与不裁时的默认)

| 编号 | 要裁的事 | 推荐 | 不裁时的默认 |
| --- | --- | --- | --- |
| U-A0 | 解法方向:交接清单写的是「分镜表加通道标记」,实查后改为「应用认既有记法」——要不要认可这个更正 | 认可:只改应用装配层,存量 2,056 章分镜与剧本零迁移、来源指纹零扰动;改格式并迁移存量是一次性开门(数据迁移+指纹重盖+上游工具改) | 按推荐(本 PRD、设计、计划均已如此落档) |
| U-A1 | 内心独白(OS)用谁的声音:角色本人声线,还是一律旁白 | 角色本人声线、不张嘴(手册 `script_narrative.md:45` 把 OS 定义为内心独白;库内 7,276 镜选声已是角色本人)。您对 S04「应该是旁白声音」的裁定,通过把那一行写成 `旁白：` 实现(见 U-A2) | 两种写法并存:生成规则同时列 `角色名（OS、情绪）：` 与 `旁白：`,由文案决定;代码对两种都正确 |
| U-A2 | 首章 S04/S08/S17/S18 四行是否改标(改已批准文案与剧本文件,台词正文逐字不动,须走写入窗口;改 `lines` 会变来源指纹,四镜会被标脏并须重过连续性审核) | S04/S08/S17 改 `旁白：`;S18 改 `太一宗弟子（画外音、轻狂）：` | 不动;成片已对,存盘标注与成片声线不一致记为已知态 |
| U-A3 | 只有画外/旁白的视频镜,环境声垫不垫(落库默认 `mixed` 还是 `tts-stack`) | `mixed`(环境声 0.35 垫底) | 按 `mixed` 实现;终验靠您听(终版里 S04 是 mixed、S12 是 tts-stack,可对比) |
| U-A4 | 描述英译从哪来 | 应用内自动翻译一次即存、可手改、缺英译禁派发 | 按推荐实现 |

## 裁定记录(1201)

依据:用户 1201 原话「按照你的建议去做完」(与父任务候裁点总表同口径落档)。本任务五项候裁点全部按各自表的「推荐」执行;台账表与验收勾选不因本节改动。

- U-A0:按「推荐」执行——认可实查更正,只改应用装配层(应用认既有记法),存量 2,056 章分镜与剧本零迁移、来源指纹零扰动;本 PRD、设计、计划已按此落档。
- U-A1:按「推荐」执行——内心独白(OS)用角色本人声线、不张嘴;S04 要旁白声的出路=把那一行写成 `旁白：`(见 U-A2)。
- U-A2:按「推荐」执行——S04/S08/S17 改 `旁白：`、S18 改 `太一宗弟子（画外音、轻狂）：`;台词正文逐字不动,须走写入窗口(改 `lines` 会变来源指纹,四镜会被标脏并须重过连续性审核)。
- U-A3:按「推荐」执行——仅画外/旁白镜落库默认 `mixed`(环境声 0.35 垫底);听感终验归用户(终版里 S04 是 mixed、S12 是 tts-stack,可对比)。
- U-A4:按「推荐」执行——应用内自动翻译一次即存、可手改、缺英译禁派发。

## 候裁点追加(1201 13:5x;另一会话转来的用户裁定,待用户一句话定)

| 编号 | 要裁的事 | 现状 | 两种取值 | 改动面 |
| --- | --- | --- | --- | --- |
| U-A5 | **内心独白(OS 行)由谁配音**。用户 1201 在另一会话裁定「内心独白=旁白类型,只是音频不同」 | 已入库实现的**口型层**与此一致:OS 行=`offscreen` 类,不进 `<d>` 块、无人张嘴、走外挂配音轨(a-s08-os 实弹实证)。差别只在**选声层**:现行给 OS 行配**角色本人声线**(库内 7,276 镜存量 speakerId=角色;`OS（旁白、…）` 202 镜=narrator) | A=维持角色本人声线(手册 `script_narrative.md:45` 定义;U-A1 推荐已落);B=OS 行一律旁白声线(木成) | 选 B=`chapter-voiceover.ts` 的 `resolveCanonicalSpeakerId` 对 OS 记法归 narrator(1 处判定)+生成硬约束文案 1 句;**存量 7,276 镜 speakerId 不迁移**(下次重建口播时自然切换)。两边口型行为相同 |
| U-A6 | **音效英译的写法**:实弹 a-s12 v2 显示音效段由中改英后,前景长出首版没有的冒火苗大碗/灯盏(同种子 42、其余文本相同;推断=英文音效被模型「画」出来而非「念」出来,未做受控对拍) | A=译文写法收敛为「不具象」(只写声景类型与响度,不写物件,如 `quiet room tone, faint wick crackle`);B=维持忠实翻译(画面变化交给候选门+人审拦) | 推荐 A(翻译提示词加一句「音效只描述声音,不描述发声物件」;可逆,一处 prompt);不裁按 B |

## 裁定记录(1201 19:1x;用户原话「内心独白配音用旁白嗓子!其他的按照你的建议去做,音效这个没理解,怎么合适中国人怎么做吧」)

| 编号 | 裁定 | 落地 |
| --- | --- | --- |
| U-A5 | **内心独白配音用旁白嗓子** | OS 记法(`角色名（OS、情绪）`/`角色名OS`/`OS（角色、情绪）`)=内心独白→narrator 声线;`画外音/画外`记法=画外人声(另一角色在画外说话,如 S18 隔壁太一宗弟子)→**仍归角色本人**(用户裁定只说内心独白,画外人声不在其内)。口型行为不变(两桶都不进 `<d>`、不张嘴)。**存量不迁移**:校验器对存量 speakerId=角色本人兼容(全库 7,276 镜),下次重建口播自然切换。涟漪:张嘴+OS 同镜不再被拒(内心独白走 mixed 档,可兼顾)。 |
| U-A6 | **「怎么适合中国人怎么做」**→按推荐 A:音效译文只写声音、不写发声物件 | 翻译提示词追加约束(声景类型/远近/强弱/疏密;不得引入新的可见物件——画面有什么由画面描述决定)。依据:实弹 a-s12 v2 实证英文音效提到「a burning wick」→模型在前景画出冒火苗灯盏。 |
| 其余按建议 | U-A2 首章四行**不动**(成片已对,改标要走写入窗口);U-A3 mixed 默认**已落**;U-P2 S09/S10 假字**不动**(等看片);U-P10 悬空指针**不动**;U-P11 断臂散修正视图**补出候另窗** | 无代码动作 |

## 范围外

- 不改 ComfyUI 本体、custom_nodes、工作流模板与画布件;不改引擎图接线。
- 不改 `speakerId`/`speechUtterances` 的产生逻辑与 TTS 产线。
- 不翻译 `shotSize`、`sound`、`voiceMood`(战役验证英译描述+动作已消除旁白;这三段记为观察项,若 whisper 日后念出再扩)。
- 不做审片界面与候选落账(子任务 B);不做剪辑工程字幕随动(P9);不改首章存盘标签(U-A2 候裁,裁定后另走写入窗口)。
- 不改道劫手册正文(R8 只改代码侧硬约束清单;手册是否同步另议)。

## Verification

- Scoped entry(改动类型=前端 TS/TSX):收官全量 `cd apps && npm run test:all`(exit 0 + `quality-gate-report.json`);快反馈腿 `cd apps && npm run test:related -- <改动文件>`(必须带文件参数);定向腿 `cd apps && npx vitest run --config frontend/config/vite.config.ts <路径>`;类型 `cd apps && npm run typecheck`。
- 编辑共享真源前:`python3 apps/build/scripts/preflight_gate.py <paths>` GREEN 才动手。
- Target Acceptance:装机版生效须打包(`apps/build/packaging/build-mac.sh` 唯一入口);装机后同 AC10 三镜复验。未打包前如实标 NOT PERFORMED。

## 依赖与开工前置

1. 在途任务 `11-30-single-shot-ref-audio` 的在途件已提交(1201 05:57 `f183a9cd3`;本任务要动的文件工作树干净)。开工第一步复查 `git status --porcelain` 与该任务档 mtime,撞面即停。
2. 与子任务 B 的共用件 `apps/frontend/lib/comfyui/h3/h3-shot-landing.ts`、`use-storyboard-h3-video-batch.ts`:先落者先提交,后落者复核。
3. GitNexus:改每个函数前跑 `node .gitnexus/run.cjs impact "<符号>" --direction upstream --repo .`;`splitDialogueLines`、`dialogueAudioPolicy`、`externalNarratorSpokenText`、`landH3ShotVideo` 是多入口共用的枢纽,判 UNKNOWN 时另做文本检索确认。

## Notes

- 出视频从此硬依赖「已配置文本模型」(或在该镜 JSON 里手填 `h3DescEn`):这是 D7 有意的取舍——F-17 让首章 42% 的镜头带乱序旁白,拦住比静默出废片好;没有文本模型的环境出不了视频,界面要把出路说清(错误文案已写)。
- 首章 S04/S08/S17 三镜存盘 `h3AudioPolicy=full` 但片内实为纯环境声(11-30 役离线以空台词行出片)。按 R7 的音量规则,它们在应用合成里视频音量会是 1.0 而不是离线终版的 0.35(有配音闪避兜底);采纳 U-A2 改标后自然回到 0.35。
- 本任务的实弹一律候选制;门没建好、没自证会拦,不发车(SRC-16 正解②)。
