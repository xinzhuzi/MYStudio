# 设计:单镜出视频音频参考物料(路径 A=AudioLock 声线克隆)

## 方案总览

单镜正典线(sancai 两段档)加**参考音频注入**能力:有音频物料时,段A/二采各插一只 AudioLock 把用户音频锁进 AV latent(noise_mask 只放行视频去噪),p1/p2 音轨=用户音频、口型由联合注意力驱动;三采 ReCaVSR 天然透传音轨;无音频物料时组装产物与现状逐字节同型(零变门)。

三处接线:

| 处 | 机制 | 出厂态 |
|---|---|---|
| ① 画布件 1_漫影自研/单镜.json | 物理预置 LoadAudio(1005)+AudioLock(1063/3045),model/latent 穿节点重布线,节点 mode=4 旁路 | 旁路=现行为(bypass passthrough 同型口直通) |
| ② API 模板 h3-three-stage-template.api.json | **零改动**(母本不动) | — |
| ③ 组装器 h3-shot-video-workflow.ts | audioRef 有值时**动态注入**三节点+重布线四连线(110-113 refs/41 videoRef 动态注入同范式) | 不注入=母本原样 |

## 关键决策与理由

- **API 路线选动态注入、不改 API 模板母本**:AC4 零变门在母本未动时天然成立;改母本会牵动模板同步门语义指纹与契约测试的宽爆炸半径,违背最小范围。前例=endFrame(31)/videoRef(41) 的「缺省摘除」与 refs(110-113) 的「按名注入」都是组装器层动态面。
- **画布件走物理预置+旁路出厂**:手动直跑路(交接文档 C 类)要可见可调;bypass passthrough 按口型直通(AudioLock outputs model(MODEL)/av_latent(LATENT)/exact_audio(AUDIO) 与 inputs model/av_latent/audio 一一同型,mode=4 时逐口透传),出厂态=现行为。改画布须过模板同步门(test_workflow_template_sync.py,pretest 钩子)+est 三零(布局落输入组/模型组空位,不重叠)。
- **二采必须再锁一次**(源码级定谳):段A 采样输出 latent 不带 noise_mask → 3003 LTXVConcatAVLatent(视频=升采样流,音频=段A 原音频流)无掩码 → 二采对音频流重新加噪去噪,段A 锁的用户音频到 p2 即失。故 3045 在二采重复 1063 的锁(model←3044→3045→3042;3003→3045→3043.latent_image)。这与修脸臂 5014「重采样前重锁上游音频」先例同构。
- **音频时长语义(不设 Trim 节点,最小实现)**:AudioLock 源码已处理截/补——音频 latent 长>目标则截尾,短则补零且**补零尾不掩码**(模型生成)。物料侧(候选制门)保证配音时长≤镜长;whisper 台词锚兜底验证内容。数字人件的 TrimAudioDuration 是单段固定 9s 场景,本产线镜长可变,交由 AudioLock 语义+物料门。
- **上传通道**:引擎 store_image_upload 源码无内容类型校验(server.py:468,按文件名落 input 目录),wav 走既有 /upload/image?overwrite=true 通道可行;LoadAudio 按 audio/video 内容类型认文件(nodes_audio.py:398)。T1 实弹复核后才接线,失败备选=受控直拷引擎 input(段B staging 先例)。
- **物料来源与路由(U1 已裁,2026-11-30 用户拍板 A+细化)**:出视频面板「音频参考驱动」开关缺省关;开启后**零手动绑定,全按分镜表自动配置**——张嘴台词镜(dialogueAudioPolicy=full)自动取该镜台词按说话人声线合成/复用的角色音频喂 AudioLock;画外镜不注入(旁白由既有 mixed 档在合成层取用);无台词/无声线的镜回退现状。物料自动配置管线见下节。

## 节点与接线契约(id 已核两处均空闲;锚点 2031/2032/3042/3043/1071/3044/1004/2012/3003 画布与 API 图同号)

| 节点 | class | 接线(注入态) |
|---|---|---|
| 1005 | LoadAudio | audio=音频文件名(组装器注入;画布=手动选) |
| 1063 | MiniMaxH3NativeAudioLock | model←1071,av_latent←2012,audio_vae←1004,audio←1005 |
| 3045 | MiniMaxH3NativeAudioLock | model←3044,av_latent←3003,audio_vae←1004,audio←1005 |

重布线(仅注入态):2031.model←1063(model 口)、2032.latent_image←1063(av_latent 口)、3042.model←3045(model 口)、3043.latent_image←3045(av_latent 口)。原直连(1071→2031/2012→2032/3044→3042/3003→3043)在 API 图仅注入时改写,母本不动;画布件则物理改为穿节点+出厂旁路。

## 物料自动配置管线(用户细化令:每个分镜的人物/人物自带音频/旁白音频全按分镜表自动配置,零手动绑定)

分镜表→音频物料的自动链,四段全部复用既有机制,本任务只新增第四段的派发处接线:

1. **说话人解析**:分镜表 lines→splitDialogueLines(character/narrator)——张嘴说话人=character 集合,旁白=narrator(dialogueAudioPolicy 既有口径,h3-shot-prompt.ts:68)。
2. **声线绑定(人物自带音频的档案)**:speakerId→useTtsStore 逐 project bindings(speakerId→profileId)→voiceProfiles;缺绑定时既有 AI 角色音色匹配计划流自动建档/绑定,**同名角色跨 id 复用既有 profile 声音恒定**(useChapterAutoVideoActions.ts:271-306);runner 逐台词按说话人 profile 合成、缺 profile 即抛错(storyboard-tts-runner.ts:171-176、:476-478)。
3. **每镜音频物料合成/复用**:storyboard-tts-runner 产物=每镜 role="voice" wav 落 shotAudioBindings,**ttsInputFingerprint 锚当前台词**(:503)——台词未变=复用既有 wav,台词改过=按新台词重合成(既有指纹判定,零新机制)。
4. **出视频派发处接线(本任务新增)**:audioRefDrive 开∧张嘴镜→取该镜 voice binding(指纹=当前台词;缺则触发该镜 TTS 产物生成,走既有 runner 依赖)→读 wav→audioRef{name,b64}→组装器注入 AudioLock。画外镜→旁白物料(externalNarratorSpokenText 派生旁白声线,既有产物复用/合成)不进引擎,合成层 mixed 档既有逻辑取用。旁白声线档案=旁白 speaker 绑定(同一 useTtsStore 机制)。

失败语义:说话人缺绑定且 AI 匹配流失败→该镜回退现状片内声并在批量报告标注(禁静默吞);TTS 合成失败→同回退+标注;物料时长>镜长→候选门拦(AC1 机器门)。



- 组装器入参:`ShotH3SancaiApiWorkflowInput.audioRef?: { name: string; b64: string }`(undefined=零注入)。注入逻辑=纯函数,产出经 assertNoDanglingRefs 自检;images 通道增 `{ key: "1005.audio", name, b64 }`(后端 uploads 通道同型转发,音频条目 key 语义与 9.image 一致)。
- 调度层:runStoryboardH3ShotVideoStep 增 audioRef 解析(管线§物料自动配置管线第 4 段:toggle 开∧张嘴镜→复用/触发生成该镜角色音频→audioRef;画外镜/缺声线→undefined 回退现状并标注);StoryboardH3VideoBatchStartOptions.audioRefDrive?: boolean 缺省 false;镜级 runStoryboardH3ShotVideo opts 同步。
- mixed 档路由:画外镜旁白音频不进引擎——合成层 shot-plan audioMix="mixed" 既有逻辑取 audioBindings,本任务零改动、只回归测试锁行为(AC6)。
- 提示词层:R5——组装层不改台词文本;buildShotH3Prompt 既有 full/ambient 措辞不动;台词与音频一致性由物料侧(同一 TTS 产物)保证,whisper 锚实弹验证。

## 兼容与回滚

- 无存盘迁移、无 schema 变更;audioRef 缺省 undefined 使全部既有调用方零波及(编译期必选参不破坏——新增可选参)。
- 回滚点:①组装器注入逻辑单文件可逆;②画布件改动由模板同步门+git 快照可逆;③实弹全程候选制,在役 S03 片与存盘零接触。
- 风险表:①wav 通道实弹失败→备选直拷(已列);②二采重锁后口型漂移→实弹抽帧验证,候选制兜底;③双角色镜单轨音频的声线切换点(独孤/赵四两段合一轨)→TTS 分行按声线合成后拼轨,whisper 锚验证台词齐全;④AudioLock 长音频截断→物料门(配音时长≤镜长)+AC1 帧网格门。

## 实弹方案(全部候选制,零碰在役)

- 主弹 S03(张嘴双角色,避开在途 S01/S04/S08/S17):台词 wav(优先复用 11-30 役配音产物,缺则 TTS 产线按角色声线档案合成)→组装器注入→Win 引擎直投(Win 引擎家直投路,不经 App 落库)→候选文件落 IP/MA 役目录→机器门(whisper 台词锚+帧数=snapH3LengthFrames+抽帧口型)→用户听声/看口型终验。
- 对照:无参考版基线=在役 S03 现片(同图同种子系,零新烧卡),音色差异用户听判。
- 负对照(AC3):画外镜一支喂旁白音频走 AudioLock,抽帧实证张嘴→证据留档错题集,不提升。
- GPU 账:2–4 掷候选 × ~15–20min ≈ 40–80 分钟(Win RTX PRO 4000 24G,镜长 5s 档);全部在候选目录,不落存盘,提升候用户令。
- 离线发车脚本:.zcode/workflow-drafts/ 新一次性 runner(复用 apps/frontend 组装器与 f-h3-video-batch.ts 范式),产物回收走引擎 /history+盘上输出,不写 store/。
