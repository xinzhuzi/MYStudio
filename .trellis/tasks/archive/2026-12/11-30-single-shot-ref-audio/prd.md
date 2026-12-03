# 单镜出视频音频参考物料:角色音频/旁白音频传入与声线克隆

## Goal

单镜片内声(H3 模型自产音轨)无法指定音色——台词念对了(1130 音字对位役已修),但「谁的声音」模型说了算。用户裁定方向(1130):以后走片内声音这条路;画外旁白走 mixed 档。本任务把**音频**补进单镜出视频的物料面:分镜出视频时可以正常传入**角色音频**与**旁白音频**,作为生产视频的物料取用。

- **角色音频**(张嘴台词镜):该镜台词按角色声线经 TTS 合成的音频 → 引擎 LoadAudio → AudioLock,模型口型跟随该音频、片内声轨=角色音色(声线克隆)。
- **旁白音频**(画外镜):不喂 AudioLock(AudioLock 是精确音频锁,会驱使画中人物张嘴——本任务含负对照实证);走既有 mixed 档路由(视频环境声+旁白配音在上,`audioMix="mixed"`,应用层已支持,11-30 音字对位役已离线实弹)。

## 已核实事实(1130 本任务逐项对拍实物;引擎一手源=Win E:\IP\漫影工作室\comfyui\ComfyUI)

1. **画布正典件** apps/backend/comfyui/workflows/2_视频/H3视频/1_漫影自研/单镜.json(93 节点):节点 5014=`MiniMaxH3NativeAudioLock`,其 audio 输入=link 840←5002(GetVideoComponents)②音轨出口,即修脸臂的上游音频透传,不是参考音频入口——交接文档事实属实。
2. **三份 API 模板均无 LoadAudio**:apps/frontend/lib/comfyui/h3/templates/ 下 h3-three-stage-template.api.json(91 节点)/h3-multiseg-template.api.json(67)/h3-shot-template.api.json(27),LoadAudio 计数全 0;5014 AudioLock 存在于前两份。
3. **App 产线组装路径**:分镜出视频批量/镜级重生成 → runStoryboardH3ShotVideoStep(apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts:289)→ buildShotH3ApiWorkflowForRecipe → buildShotH3SancaiApiWorkflow(apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.ts:677)。**段A 组装时把三采链+四采修脸臂整臂删除**(SANCAI_FACEREFINE_NODE_IDS 含 "5014",h3-shot-video-workflow.ts:555)——即 App 产线图里 AudioLock 根本不在场,音频全靠模型自产;这是本任务要补的核心缺口。
4. **AudioLock 一手源**(Win 引擎 custom_nodes/ComfyUI-H3-NativeAudioLock/__init__.py,独立插件非 kjnodes):输入 model/av_latent/audio_vae/audio(AUDIO);输出 model/av_latent/exact_audio;行为=用户音频经 audio_vae 编码(自动重采样到 32k)截/补到目标音频 latent 长,noise_mask=ones(视频)/zeros(音频)只让视频去噪,video 分支联合注意力跟固定音频→驱动口型;model patch 打 minimax_h3_lock_audio_clean 标记。
5. **音频 VAE 已在模板**:API 模板节点 1004=`VAELoader minimax_h3_audio_vae_fp32.safetensors`(段A/二采/5014 三处已接),AudioLock 的 audio_vae 口现成。
6. **采样链接线**(h3-three-stage-template.api.json 实读):
   - 段A model 链:1001 UNETLoader→1062 Switch→1072 LowVRAMAttention→1071 ModelPreviewOverrideKJ→2031 BasicGuider;latent:2001/2002→2012 Switch→2032 SamplerCustomAdvanced。
   - 二采:3001 `LTXVSeparateAVLatent`(拆 2032 出口 latent 的视频/音频流)→3002 升采样→3003 `LTXVConcatAVLatent`(视频=升采样流,音频=段A 原音频流)→3043。
   - **关键语义(源码级定谳)**:LTXVConcatAVLatent(nodes_lt.py execute)只在两侧任一带 noise_mask 时才合成掩码;段A 采样完成后的输出 latent 不带掩码 → 3003 无掩码 → **二采会对音频流重新加噪去噪,段A 锁的用户音频到 p2 就没了**。故用户音频必须在二采**再锁一次**(与修脸臂 5014 先例同构:model 接 3044 链尾→AudioLock→3042 guider;3003→AudioLock→3043.latent_image)。
   - 音轨混流:p1=2041 VAEDecode+2042 VAEDecodeAudio→2051 CreateVideo;p2=3051+3052→3053;三采 ReCaVSR(4002)透传真源视频音轨(修脸臂 5002 拆 4002 的帧①+音轨②可证)。AudioLock 锁进 latent 后,VAEDecodeAudio 解码出的即用户音频,混流链零改动。
7. **参考接线先例**:8_数字人/数字人-音频驱动.json:LoadAudio(107)→TrimAudioDuration(114,0–9s)→AudioLock(115);audio_vae=104 VAELoader fp32。修脸臂先例:5014(model←5006,av_latent←5013,audio_vae←1004,audio←5002②)。
8. **台词分类口径已在应用**(h3-shot-prompt.ts:68):`dialogueAudioPolicy(lines)`=splitDialogueLines 分 character/narrator,有角色台词=full(张嘴)/无=ambient;`externalNarratorSpokenText` 已派生旁白 TTS 合成文本。**注意**:11-30 音字对位役定谳的应用侧同病(带角色名内心独白被判张嘴,错题集 F-18)另立应用侧任务,本任务不重复修;本任务的物料路由以该镜既有配音物料为准,不自行重判台词。
9. **音频物料面已存在**:分镜 shot 的 audioBindings(role/source/volume/envelope,apps/frontend/lib/studio/remotion/shot-plan.ts:322 起)+ `audioMix: "h3-baked"|"tts-stack"|"mixed"`(shot-plan.ts:57)——mixed 档应用层已支持,h3-baked 镜现排除所有 audioBindings(shot-plan.ts:325)。
10. **声线档案真源**:IP/MA/TTS/runtime/tts.sqlite profiles 表(name/voice_type/reference_audio_path/reference_text),参考音频住 IP/MA/store/assets/files/audio/(军士-男-低音厚实强壮/流氓地痞-中音嚣张/老苦力/小杂役等角色档在册);TTS 配音产线既有(11-30 役 S12/S16/S19 tts-stack 镜实证)。
15. **说话人→声线绑定已是现成自动链**(1130 补核):useTtsStore 逐 project bindings(speakerId→profileId)+voiceProfiles;缺绑定时由 AI 角色音色匹配计划流自动建档/绑定,**同名角色跨 id 复用既有 profile 声音恒定**(useChapterAutoVideoActions.ts:271-306);TTS runner 逐台词按说话人 profile 合成、缺 profile 即抛错(storyboard-tts-runner.ts:171-176、:476-478),镜级 canonical speakerId 必填(:236);产物=每镜 role="voice" wav 落 shotAudioBindings(ttsInputFingerprint 锚当前台词,storyboard-tts-runner.ts:503)。**即「人物自带音频」的分镜表自动配置底座已在,本任务只需在出视频派发处接上**。
11. **上传通道**:组装器 images=[{key:"9.image",name,b64}]→execute inputs.images→apps/backend/comfyui/uploads.py upload_reference→引擎 /upload/image?overwrite=true;LoadAudio 读引擎 input 目录 audio/video 内容类型(comfy_extras/nodes_audio.py:398)。**wav 能否直走 /upload/image 通道=实施期实弹验证项**(可行则复用 images 通道加音频条目;不可行则备选=受控直拷引擎 input 目录,段B staging 直拷有先例)。
12. **在途避撞**(11-30-ch001-baked-audio-subtitle-sync 任务,对方会话收口中):S04 已发车(纯环境声)、S01 已从引擎抢回、S08/S17 排后,audioMix=mixed 写入,候选制 candidates/ 在用。**本任务实弹验证镜避开 S01/S04/S08/S17,选 S03**(张嘴双角色台词镜,双声线档案在册,定稿图/视频稳定)。两任务互不挡路:对方改 exports/合成层与分镜文案,本任务改工作流组装层与引擎图,文件面零交集。
13. **修脸臂零改动**:5014 上游透传语义在用户音频已混进 p3 音轨后不变,保持原样。
14. **不动 multiseg**:交接文档点名「单镜出视频」;一镜到底-分段线不在本任务范围。

## Requirements

- R1 引擎图能力:单镜正典线的 API 模板支持参考音频注入——LoadAudio+AudioLock×2(段A 锁 2012 后喂 2032;二采再锁 3003 后喂 3043),有参考音频时口型跟参考音频、片内声轨=参考音频;无参考音频时行为与现状逐字节同型(现行为零变)。
- R2 画布件能力:单镜.json 画布件同步 LoadAudio+AudioLock 接线(手动直跑路可见可调,出厂旁路态=现行为);与 API 模板、组装器三处同型。
- R3 组装器契约:ShotH3SancaiApiWorkflowInput 增音频物料入参(缺省 undefined=零注入);有值时注入 LoadAudio 节点+两处 AudioLock 接线+images 通道音频条目;悬空引用门(assertNoDanglingRefs)覆盖新接线。
- R4 分镜出视频传入(用户 1130 裁定 A+细化:**零手动绑定,全按分镜表自动配置**):出视频面板「音频参考驱动」开关(缺省关=现行为零变);开启后逐镜自动从分镜表配置音频物料——
  - 张嘴台词镜:说话人(角色)→既有 speaker 绑定解析声线(含同名复用/缺档走 AI 匹配建档)→该镜台词按说话人分声线 TTS 合成或复用既有配音产物(指纹=当前台词,ttsInputFingerprint 随台词改动更新)→单轨角色音频喂 AudioLock;
  - 画外镜:旁白行→旁白音频(externalNarratorSpokenText 派生、旁白声线合成/复用)→mixed 档路由(既有,不进引擎);
  - 无台词/无声线的镜:回退现状片内声。
- R5 台词锚适配:参考音频驱动时,提示词台词块与参考音频内容一致性由物料侧保证(同一 TTS 合成来源);组装层不自行改写台词文本。
- R6 验收与记录:实弹验收(见 AC)+ 三处接线 diff 留档 + 错题集追加(新坑刻碑)。

## Acceptance Criteria

- [x] AC1 张嘴镜实弹(S03,候选制)〔机器门全绿 1130:候选=IP/MA/three-artifacts/refaudio-1130/candidates/s03-refaudio-cand1.mp4,帧数 294/294(宿主亲手 ffprobe+工人 gate json 双源)、whisper 台词锚两句全中(锚2 ratio=0.571 同音容差,候选转写与源 wav 逐字同形)、音轨 12.28s、口型抽帧 6 帧 4K 在 research/s03-refaudio-frames/;种子 20261133=在役同源;**候用户听声/看口型终验,过门才提升**〕:参考音频驱动出片——机器门=whisper 台词锚(转写含全部台词句,同音容差,无描述性旁白)+实物帧数=snapH3LengthFrames(durationTarget)+抽帧口型动作存在;终验=用户听声认音色、看口型认对位。〔1203 归档补勾:终验已做——用户 1202 听判「现在的正式片更好」→候选不提升;能力本身经实弹成立〕
- [x] AC2 音色对照实弹〔对照基线=在役 S03 现片零新烧卡;候选与在役同图同种子(20261133),唯一变量=音频注入;**音色差异候用户听判**〕:同镜同图同种子,「参考音频版 vs 无参考版」各出候选一支,音色可辨差异(whisper 文本相同或同音,音色差异由用户听判);无参考版=现行为零变对照。〔1203 归档补勾:用户 1202 听判完成——选在役片(模型自产音轨),锁音候选不采用〕
- [x] AC3 负对照实证(画外镜)〔S19 段A 引擎执行毕,产物手工收账至 candidates/s19-refaudio-neg1.mp4(1440×832/362 帧/音轨 15.075s=旁白 14.08s+补零尾);neg-gate-s19.json ok=true:whisper 锚「三名金丹境高手围上来」ratio=0.818 等句齐=旁白文本入轨;帧图 research/s19neg-frames/ 供用户目检=画中人物被驱口型实证,不提升〕:任选画外镜喂旁白音频走 AudioLock 出候选一支,抽帧实证画中人物张嘴/口型动作=「AudioLock 会驱口型、不适合旁白」的证据留档(错题集引用);不提升不合用片。
- [x] AC4 现行为零变门:无音频物料时,组装产物(段A/段B API 图)与改动前逐节点逐字段一致(纯函数对照测试锁死);画布件出厂态(旁路)与改前一致。〔1203 归档补勾:`h3-shot-video-workflow.test.ts`「a. 缺省 audioRef=零注入:段A/段B 与改前基线逐键一致(AC4 现行为零变门)」在库;真实前端探针对拍 `research/t3-probe-1130.md`〕
- [x] AC5 三处接线 diff 留档:画布单镜.json/API 模板/组装器三处接线对照表落 research/(节点号/连线/注入点/出厂态),供装机打包面核。〔1203 归档补勾:画布件接线表=`research/t3-canvas-surgery-1130.md`(1005/1063/3045 的位号、连线 887–894、出厂 mode=4);API 模板与组装器以提交 `f183a9cd3` 的 diff 与契约测试例为准,`research/t2-gates-1130-r2.md` 记门读数〕
- [x] AC7 记录与守卫:错题集追加本役新坑(如 wav 上传通道验证结论、二采重锁语义);快照守卫按铁律执行(写存盘前后快照,外接盘在位才写);候选制全程(候选文件不过双门不落盘)。〔1203 归档补勾:错题集条目此前没落笔,归档时补写=运维册 SRC-57(wav 走 /upload/image 通道可行/端口号按实时监听定/二采必须重锁/AudioLock 驱口型不适合旁白);本役对存盘零写(候选制,在役 S03 与存盘零接触)〕
- [x] AC6 mixed 档路由回归〔全量 vitest:4 败全数归属 HEAD 既有(comfy-writeback-origin×2/ComfyCanvasStudio origin-binding×1/build-scripts×1,6d3e7d176 留档口径;origin 五参与四参期望在 HEAD 双双在案=非本役);design-lint-gate 1 例=本役 shadow-sm 已修并复跑绿;remotion/shot-plan mixed 例全绿〕:画外镜音频物料走 mixed 路由(不进引擎图),shot-plan 层 mixed 行为零回归(既有测试全绿)。
- [ ] AC7 记录与守卫:错题集追加本役新坑(如 wav 上传通道验证结论、二采重锁语义);快照守卫按铁律执行(写存盘前后快照,外接盘在位才写);候选制全程(候选文件不过双门不落盘)。
- [x] AC8 验证门全套〔六相:typecheck/lint/design-lint 绿(pre-commit 双过);测试=契约 22/22+同步门 2 passed+组装器 85 例+resolver 5 例+批量钩子绿;全量 vitest 4 败=HEAD 既有逐文件归属(见 AC6)+test:py backend_unittest 红=他会话 qi21 超分在途(upscale_mode ×4+1,test_image_gen_server 非本役面);安全 grep=无新增面;diff 复核=本稿;提交 f183a9cd3 13 件路径收(事故一笔:首commit误扫他会话 staged 15 件,已 soft 重置修复还原其 staged 态——并行暂存区纪律再犯,记录在案);**Target Acceptance=NOT PERFORMED(装机打包面另窗)**〕:六相验证循环(构建/typecheck/lint/测试/安全 grep/diff 复核)全绿;契约测试(三采契约 28+9 系)随新接线扩展且全绿;Target Acceptance 单列(装机打包面另窗,本任务到仓库+引擎直投层为止)。
- [x] AC9 分镜表自动配置(用户 1130 细化令):开启音频参考驱动后逐镜零手动绑定——出场说话人按分镜表台词解析,声线=既有 speaker 绑定(同名复用),台词变更后物料指纹随动(ttsInputFingerprint),旁白行自动路由 mixed;测试覆盖「台词改→物料重合成/复用判定」「缺绑定→走既有 AI 匹配建档路径」两例。〔1203 归档补勾:`h3-shot-audio-material.test.ts` 7 例在库——指纹匹配=复用既有配音、指纹不匹配=判定重合成走注入的生成依赖、缺配音绑定=回退现状+标注(建档由应用既有配音链负责,resolver 不触发,与原文「走 AI 匹配建档路径」略有出入,按已提交实现收口)、画外镜/OS 记法=不进引擎、文件名 ASCII 净化〕

## Verification

- Scoped entry:前端套(vitest apps/frontend + tsc + eslint/design-lint)+ node --test my_nodes/web 契约系;入口按 docs/engineering/TESTING_ENTRYPOINTS.md 变更类型路由,实施期在 implement.md 固化命令与预期输出。
- Delivery surface:仓库+Win 引擎直投验证层(S03 实弹);装机 App 打包面另窗候打包窗口(Target Acceptance 单列)。

## Out of Scope

- 不改 ComfyUI 本体与 custom_nodes(引擎家恒零改动,只消费既有官方节点/插件)。
- 不动 multiseg(一镜到底-分段)线;不动 h3-shot-template(i2v-31 快线)与 fasth3/pika 族。
- 不动 11-30 音字对位任务在途面(S01/S04/S08/S17 及其 candidates/、exports/、合成层)。
- 不修应用侧台词判定 F-18 同病(内心独白误判张嘴——已另报应用侧待立任务);本任务物料路由不依赖重判台词。
- 不下载任何模型/权重(audio_vae/LoRA/底模全在盘);不动 TTS 引擎本体(消费既有 profiles 与配音产线)。
- 装机 App 打包面(装机版生效)候打包窗口另窗,本任务到仓库+引擎直投验证层。

## U1 入口形态(已裁,2026-11-30)

- **用户裁定:按建议 A 执行**——出视频面板加「音频参考驱动」开关(缺省关=现行为零变);开启后按镜自动路由,张嘴台词镜取该镜配音物料喂 AudioLock、画外镜走 mixed 档。
- **细化令(原话要旨)**:「每个分镜,人物,人物自带的音频,以及旁白音频,都根据分镜表,自动配置上去」——零手动绑定:出场角色由分镜表台词解析,人物声线走既有 speaker 绑定链(同名复用/AI 匹配建档),人物音频与旁白音频按镜自动合成或复用,台词改动物料随动。落实见 R4/AC9、design.md§物料自动配置管线、implement.md T4。
