# T2 门禁现状与三红归因(第 2 轮复核,1130 20:2x 实跑)

## 独立评审第 1 轮处置(2026-12-01 实跑存照)

**评审条 1(high,test_three_stage_contract.py 注入态断言扩展)——已落地,21/22 绿:**
- 断言扩展四处:`:232` src_of(3043,4) (3003,0)→(3045,1)(二采重锁改穿,docstring 同步);`:342` 2031.model 1071→1063(model 口)+`:344` 2032.latent_image(槽4) 2012→1063(av_latent 口),原直连语义由新函数双锁入线断言承载;`:399`/`:465` 节点数 93→96(消息与 docstring 注明 93+3 音频参考件 1130)。
- 新增 `test_audio_ref_lock_arm_1130`:1005 LoadAudio+1063/3045 AudioLock census(type+出厂 mode=4);双锁八条入线(1063: model←1071.0/av_latent←2012.0/audio_vae←1004.0/audio←1005.0;3045: model←3044.0/av_latent←3003.0/audio_vae←1004.0/audio←1005.0,按源节点+源槽断言不钉连线号,画布实锚 link 774/767/604 与评审一致);四连线改穿(2031.model←1063.0/2032.latent_image←1063.1/3042.model←3045.0/3043.latent_image←3045.1)。
- 实跑 `cd apps && python3 -m pytest backend/comfyui/tests/test_three_stage_contract.py -q` → **21 passed / 1 failed**。
- **唯一剩红=`test_no_negative_zone_and_no_leftward`(布局左向线),修法超出允许面**:画布 `单镜.json` 不在本工人允许文件面(只许改契约测试的注入态断言),放宽「恒向右」断言=造假不可取。实锚修位数据留给画布收口(T3 会话):左向/同列线 6 条——link 604 [3003]→[3045](3003.x=5023→3045.x=2100)、608 [3044]→[3045](5023→2100)、767 [2012]→[1063](3550→2100)、774 [1071]→[1063](2850→2100)、889/893 [1004]→[1063/3045](2570→2100);1063.pos=[2100,560]、3045.pos=[2100,800] 须挪至上游右侧(x>5023)或重排(T3 改 pos 即可,本测试不钉 pos)。5014 修脸臂零改动实证:5014.audio←(5002,1)/5014.av_latent←(5013,0),与 design 裁定一致。

**评审条 2(low,基线迁离任务工作区)——已落地:**
- 基线真源迁入 `apps/frontend/lib/comfyui/h3/__fixtures__/baseline-stage-a.json`(`__fixtures__` 为前端既有惯例:lib/artifacts、lib/product、electron/artifacts、components/panels/settings/comfy-engine 四处先例);`.test.ts` import 改 `./__fixtures__/baseline-stage-a.json`;生成脚本 `.zcode/workflow-drafts/t2-sancai-baseline-1130.ts` 写盘路径同步改指 fixtures(注释记迁移动因);`research/baseline-stage-a.json` 副本已删(fixtures 为唯一真源+脚本可复现,非唯一副本删除合规)。
- 复跑 `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts` → **exit 0,85 passed**。
- 顺带读数:`npm run typecheck` → **exit 0**(workbench 会话已修复其在途件,tc 门全绿)。



## 第 3 轮复核读数(1130 21:0x 实跑,追加)

- 本工人允许面:`cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts` → **exit 0,85 passed**——T3 会话 70 节点中间态 UI 母本(h3-three-stage-template.json mtime 20:27)下基线零变门仍逐键一致(API 母本 h3-three-stage-template.api.json git 干净 mtime 11-23,未被动;UI 档锚 widgets 值未变)。
- template_sync 2 failed 维持(归因同下节,T3 收口面)。
- contract 5 failed 维持(归因同下节,T3 收口面)。
- tc exit 2,**6→1 收窄**:余 1 条 `frontend/electron/main/main-workbench-export-pure.ts(51,7): TS6133 'TERMINAL_QUEUE_STATES' unused`——该文件=workbench 会话本会话期间新增的 `??` 未跟踪件(`main-workbench-export{,-pure}.ts`),属任务禁令明文的「workbench 系其他会话在途改动,禁碰」面;他们会话热修中(反馈快照 6 errors 两文件→现 1)。
- 结论:三轮门禁红全部稳定归因 T3 画布收口面(sync 白名单+fixture+契约断言 93→96)与 workbench 在途件,均不在 T2 允许面;T2 面零回退零新增红。



T2 四步(基线/三红例/实现/自跑门)已于第 1 轮落地,本件只记第 2 轮门禁复核读数与归因,供 T3 会话与收口役对账。

## 本工人允许面现状(全绿)

- `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts` → **exit 0,85 passed**(含三新例:a 缺省零注入=基线逐键一致 / b 注入态接线契约 / c 注入态 62 节点+防悬空双臂零抛)。
- 基线件 `research/baseline-stage-a.json`(段A=59/段B=5 节点)仍有效:例 a 零变门锁死。
- `npm run typecheck` → **exit 0**(本轮起转绿;上轮 3 errors 全在 `frontend/electron/main/main-native-bridge.ts`,该件系他会话在途,本轮已被其修复,与本役无关)。

## 门禁三红现状与归因(全部非 T2 引入、非 T2 允许面可修)

1. **t2 门·template_sync 2 红**(实跑 `cd apps && python3 -m pytest backend/comfyui/tests/test_workflow_template_sync.py -q` = 2 failed / 1 passed / 6 subtests):
   - `test_all_pairs_synced` SUBFAILED(pair=三采-单镜):类谱对账源=画布 `单镜.json`(96 节点,LoadAudio=1/AudioLock=3,T3 手术已在画布落地)、模板=**API 母本** `h3-three-stage-template.api.json`(91 节点,LoadAudio=0/AudioLock=1)——见 test_workflow_template_sync.py:136-142(PAIRS 三采条目 api=h3-three-stage-template.api.json)、:242(class_census 对账)。**此差=design 决策表有意为之的结构差**(API 模板零改动母本不动、动态注入在组装器层;画布物理预置 1005/1063/3045 mode=4),非 T3 bug。
   - `test_union_fixture_covers_all_sources`:联合 object_info fixture(`backend/comfyui/tests/fixtures/template_sync_object_info_1123.json`)缺 `LoadAudio` 类(实读:fixture 含 LoadAudio=False,含 MiniMaxH3NativeAudioLock=True)。
   - **收口路径(T3 会话)**:①test_workflow_template_sync.py 三采条目 `class_allowed` 增 `LoadAudio`(源=1 模板=0)与 `MiniMaxH3NativeAudioLock`(源=3 模板=1),`class_why` 记「注入态=画布物理预置+API 动态注入(design§三处接线表);AudioLock 差 2=1063/3045,LoadAudio 差 1=1005」;②fixture 补 LoadAudio 类(联合 object_info 实锚)。两文件均不在 T2 工人允许面,故不动。
   - 附带观察:T3 会话正在热改 GUI 档 `h3-three-stage-template.json`(mtime 20:27,70 节点中间态,LoadAudio=1/AudioLock=2)——其收口未到 sync 门,本役不碰。
2. **contract 5 红**(实跑 `cd apps && python3 -m pytest backend/comfyui/tests/test_three_stage_contract.py -q` = 5 failed / 16 passed):`test_facerefine_dual_mode_1119` 断言画布节点数 93 实得 96(93+3 音频节点)、布局左向线(`[3003]→[3045]` link 604)、stage2 latent wiring、fl2v mode、facerefine arm ×2——全属 T3 画布手术(96 节点新态)待其按新口径更新断言与布局。T2 允许面仅「注入态断言」;T3 的 93→96 等既有断言改账不属注入态,且与 T3 会话收口撞车,故不动。
3. **tc 红**:上轮 3 errors 已由他会话在 main-native-bridge.ts 内修复,本轮 exit 0。

## T2 边界备忘

- `buildShotH3ApiWorkflowForRecipe` 的 sancai Pick 已增 `audioRef` 转发(纯加法);`runStoryboardH3ShotVideoStep`(CRITICAL 27)零碰。
- 注入为 API 图-only(uiWorkflow/extraPngInfo 不动),与 refs(110-113)/videoRef(41) 先例同范式。
- 后端注入通道已核:`execute.py:313-333` 按 key=节点号.字段名写回、字段须预存在(`:326-327` 校验)、`inputs[field] = uploader(b64, name)`(`:331`);`_split_injection_key` `:293-297` 支持 `1005.audio`。
