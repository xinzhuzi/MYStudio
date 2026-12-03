# 实施计划:单镜出视频音频参考物料

前置约束:本档所有步骤按序执行;每步验证命令须实际跑并读完整输出(禁 tail 量 exit);并行会话共享 git index,提交走 Phase 3.4 路径收集,禁逐步提交。开工前跑 T0 撞面复查,任何一项红即停手上报。

## T0 撞面与影响面复查(只读)

1. 复查在途任务:`git status --porcelain | head -30` + `ls -la .trellis/tasks/archive/2026-12/11-30-ch001-baked-audio-subtitle-sync/`(看 prd.md/research mtime;对方收口中,S01/S04/S08/S17 及 candidates/、exports/ 禁碰)。
2. GitNexus impact(编辑前必跑):
   `node .gitnexus/run.cjs impact "buildShotH3SancaiApiWorkflow" --direction upstream --repo .`
   `node .gitnexus/run.cjs impact "runStoryboardH3ShotVideoStep" --direction upstream --repo .`
   预期:调用面集中在 use-storyboard-h3-video-batch.ts 与 h3-shot-video-workflow.test.ts;HIGH/CRITICAL 即停手上报;UNKNOWN 按"零≠没人用"另行文本确认。
3. 索引新鲜度:`python3 apps/build/scripts/gitnexus_freshness_check.py --strict`(过期先按仓库口径刷新再查)。
4. 索引刷新命令(如需):`GITNEXUS_FTS_CJK_SEGMENTATION=bigram GITNEXUS_ATOMIC_INCREMENTAL=1 node .gitnexus/run.cjs analyze --embeddings 0 --index-only`。

## T1 上传通道实弹验证(Win 引擎)

1. 造一支 ≥1s 的静音/语音 wav(Mac 侧 ffmpeg -f lavfi -i anullsrc 或复用既有配音 wav)。
2. 取引擎地址与令牌(env=MANYING_LOCAL_IMAGE_TOKEN;引擎探针先 `curl 17001 /system_info` 确认活)。
3. 实弹:`curl -s -F "image=@s03-line.wav;type=audio/wav" -F "overwrite=true" -F "type=input" "http://<engine>:17001/upload/image"` — 预期 exit 0 + JSON 含 name/subfolder;FAIL(4xx)=按 design 备选:scp 受控直拷 `E:\IP\漫影工作室\comfyui\ComfyUI\input\`(ASCII 名)。
4. 验证 LoadAudio 认得:引擎 /object_info 查 LoadAudio 注册 + 该文件出现在 input 清单(`curl /object_info/LoadAudio` + 拉一遍 input 目录列表接口或 node 执行探针)。
5. 结论(通道复用 or 直拷)记入 research/,错题集引用。

## T2 组装器注入逻辑(红→绿)

1. 先写红测试:apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts 增三例——
   a. 无 audioRef:buildShotH3SancaiApiWorkflow 产物与改动前基线快照逐键一致(JSON.stringify 对比,基线=改前实跑序列化落 research/baseline-stage-a.json);
   b. 有 audioRef:apiGraph 增 1005/1063/3045 且 2031.model=["1063",0]/2032.latent_image=["1063",1]/3042.model=["3045",0]/3043.latent_image=["3045",1];1004→两只 AudioLock 的 audio_vae;images 数组含 {key:"1005.audio"};
   c. assertNoDanglingRefs 两段图(段A/段B)零抛错。
   跑:`cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts` — 预期 b/c 红 a 绿(改动前)。
2. 实现:h3-shot-video-workflow.ts 增 audioRef 入参与注入纯函数(锚点/接线照 design 表);基线零变门(a 例)全程绿。
3. 复跑同命令转绿;typecheck:`cd apps && npm run typecheck` exit 0。

## T3 画布件手术(三步同步)

1. 手术单镜.json:增 1005(LoadAudio,mode=4)/1063/3045(AudioLock,mode=4);2031.model 改穿 1063、2032.latent_image 改穿 1063、3042.model 改穿 3045、3043.latent_image 改穿 3045;布局落输入组/加载模型组空位,est 三零(用 node-graph 技能 est 公式核:节点重叠 0/组间重叠 0/负区 0)。
2. 同步门:`cd apps && python3 -m pytest backend/comfyui/tests/test_workflow_template_sync.py -q` exit 0(画布↔GUI 模板语义指纹;若门红,按其重放对账修 GUI 档 h3-three-stage-template.json 同型同步——GUI 档与画布件语义必须一致)。
3. 画布档行为:出厂态(全 mode=4)bypass 直通语义在 UI 探针核(multiseg_ui_canvas_probe.mjs 同款真实前端加载对拍,改模板/画布后必跑):`node apps/build/scripts/multiseg_ui_canvas_probe.mjs` 按其参数说明指定单镜件;预期零新红。
4. 工作流门:`cd apps && npm run test:workflow` 红项与改动前基线逐字一致(既有 qi21 棘轮红≠本役)。

## T4 调度层与 UI 开关(物料自动配置管线,AC9)

1. 物料 resolver(新纯函数,apps/frontend/lib/comfyui/h3/ 下):输入=shot(lines/shotAudioBindings/speakerId)+bindings+voiceProfiles+toggle 态;输出=audioRef{name,b64}|undefined+标注。规则=管线§第 4 段:张嘴镜→复用 voice binding(ttsInputFingerprint=当前台词指纹)→读 wav b64;缺 binding→走既有 TTS runner 依赖触发生成后取用;画外镜/缺声线→undefined(回退现状)+报告标注(禁静默吞)。
2. use-storyboard-h3-video-batch.ts:StoryboardH3VideoBatchStartOptions/镜级 opts 增 audioRefDrive(缺省 false);runStoryboardH3ShotVideoStep 经 resolver 注入 audioRef;批量报告列新增物料来源标注(复用/新合成/回退)。
3. UI:分镜出视频面板加「音频参考驱动」开关(缺省关,标注缺省=现状);零提示/非按钮标注纪律照 UI 铁律;disabled 态与 recipeId/tier 控件同款。
4. 测试:vitest 定向(resolver 例:台词未变=复用既有 binding wav/台词改=指纹不匹配走重合成/缺绑定=既有 AI 匹配建档路径被调/画外镜=undefined+标注;batch hook 例:toggle 关=零变/toggle 开+张嘴镜=audioRef 注入);`cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx frontend/lib/comfyui/h3/` exit 0。
5. mixed 回归(AC6):`cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/remotion/` 既有 shot-plan mixed 例全绿零改。

## T5 实弹验证(Win 引擎,候选制,零碰在役)

1. S03 台词 wav 定位:优先 11-30 役配音产物(IP/MA 役目录配音文件,双角色声线档案:音色·独孤剑尘·军士/音色·监工赵四·流氓地痞);分行按声线合成缺档时经 TTS 产线补;拼成单轨;落 .zcode/workflow-drafts/ref-audio-1130/(工作区,禁入 IP/MA store)。
2. 离线 runner(.zcode/workflow-drafts/,f-h3-video-batch.ts 范式):import buildShotH3SancaiApiWorkflow + audioRef 注入 → 段A→/free→段B 直投 Win 引擎(HTTP,App 同款 argv 语义不适用,走引擎 HTTP 即可)→产物落候选目录 IP/MA/道劫/ch001-refaudio-1130/candidates/(不写 store/)。
3. 机器门:f14/f15 范式双门——whisper 台词锚(转写含全部台词句,同音容差,无描述性旁白;whisper 本机已有模型,零下载)+帧数=实物帧数对 snapH3LengthFrames(durationTarget)+抽帧口型动作存在(张嘴帧与非张嘴帧差分)。
4. 负对照(AC3):画外镜一支(S12 或 S19 系画外镜,避开在途面)喂旁白 wav 走 AudioLock,抽帧存证画中人物张嘴→留档 research/,不提升。
5. 证据落 research/:候选文件清单+门读数+抽帧图;GPU 账记录(掷数×时长)。
6. 提升禁令:候选一律不覆盖在役文件、不写存盘分片;用户听声认可后的提升另令另做。

## T6 收口门(六相验证循环)

1. 全量:`cd apps && npm run test:all`(fail-fast,报告 quality-gate-report.json 的 ok 字段判读;含 pretest 模板同步门/typecheck/lint/python-tests/hygiene/全量 vitest)。
2. 契约:`cd apps && python3 -m pytest backend/comfyui/tests/test_three_stage_contract.py backend/comfyui/tests/test_workflow_template_sync.py -q` exit 0。
3. diff 复核:git diff 全量自查+错题集追加(docs/错题集/ 作图册与运维册,新坑=T1 通道结论/T5 实弹坑);三处接线对照表落 research/(AC5)。
4. VERIFICATION REPORT 六门+Overall+Target(Target=装机打包面另窗,本任务到仓库+引擎直投层)。

## 验证命令汇总(预期输出)

| 命令 | 过 | 挂 |
|---|---|---|
| cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts | 全绿 | 注入例红 |
| cd apps && npm run typecheck | exit 0 | tsc 报错 |
| cd apps && python3 -m pytest backend/comfyui/tests/test_workflow_template_sync.py -q | exit 0(指纹一致) | 重放对账红 |
| node apps/build/scripts/multiseg_ui_canvas_probe.mjs(单镜件参数) | 零新红 | 画布加载/对拍红 |
| cd apps && npm run test:workflow | 红项=改前基线(qi21 棘轮) | 新红 |
| cd apps && npm run test:all | quality-gate-report.json ok=true | 任一门红 |
| curl /upload/image(wav) | exit 0+JSON name | 4xx→备选直拷 |

## 收官台账(1203 归档时点;用户令「归档 11-28 上级战役与 11-30 单镜音频参考两个任务」)

执行通道=动态工作流 `dwfrun-89d45281`(1130 20:10–1201 05:42,completed,86 步 0 失败);代码提交 `f183a9cd3`(13 件)。

- [x] T0 撞面与影响面复查 〔已做;见工作流日志与 prd「已核实事实」14 条对拍〕
- [x] T1 上传通道实弹验证 〔wav 走 /upload/image 200、LoadAudio 即时收录;`research/t1-upload-channel-1130.md`〕
- [x] T2 组装器注入逻辑(红→绿) 〔`injectSancaiAudioRef`;零变门测试例 a 在库;`research/t2-gates-1130-r2.md`〕
- [x] T3 画布件手术(三步同步) 〔93→96 节点、1005/1063/3045 出厂 mode=4;`research/t3-canvas-surgery-1130.md`;真实前端探针 `research/t3-probe-1130.md`〕
- [x] T4 调度层与 UI 开关 〔`h3-shot-audio-material.ts` resolver 7 例;`use-storyboard-h3-video-batch.ts` audioRefDrive;UI 触碰面 `research/ui-touchpoints-1130.md`〕
- [x] T5 实弹验证(候选制) 〔S03 候选机器门全绿(帧数 294/294、台词锚两句全中、口型抽帧 6 帧);S19 负对照抽帧实证 AudioLock 驱口型;`research/t5-s03-gates-1130.md`、`gate-s03-refaudio.json`、`neg-gate-s19.json`〕
- [x] T6 收口门(六相) 〔typecheck/lint/design-lint 绿;契约 22/22+同步门 2 passed+组装器 85 例+resolver 例;全量 vitest 4 败=HEAD 既有逐文件归属(AC6/AC8 注);错题集条目归档时补写=运维册 SRC-57〕
- [x] 用户终验 〔1202 用户听判「现在的正式片更好」→S03 候选不提升;在役片与存盘零接触〕
- [x] 归档 〔预检 `research/archive_precheck_20261203.md`;用户令「现在归档」〕

**收官四标清单**

- **done**:T0–T6 全部;AC1–AC9 全勾;用户终验已做(结论=不提升)。
- **候令**:无。
- **候窗**:装机打包面——Mac 装机版已含 `f183a9cd3`(1203 12:01 的包在其提交之后),「音频参考驱动」开关在装机版里没亲验过;Windows 装机版未验。下次 deploy-dual 窗顺带看一眼(候用户令)。
- **欠账**:0。
- **范围外(记档不移交)**:批量多镜全链验证(multiseg 线不在范围);mixed 档实际成片合成(应用层既有逻辑,本役只回归)。
