# S03/S06/S15 重新配音走哪条路——定谳(1128,design 3.2 第 3 步,只读调研)

**结论:script(应用内不可用,走 10-27 役脚本路)。**

一句话:应用内重新配音在机械上能跑通(不会报「缺少固定 voice profile」),但它拿不到现行 19 镜实际用的那套声线——声线档案(store/tts.json)是空壳,应用会现场重新自动选角,把 1029 用户裁定过的赵四/小杂役/钱掌柜/管事声线换掉,与同说话人其他 16 镜不一致;而 10-27 役的整套声线档(定义+参考音频+服务端档案+逐段实发台账)完整活在盘上,脚本路全链可复用。

---

## 一、现行 19 镜配音实际用的声线来源

### 1.1 生成者与工作方式

生成者 = `apps/build/scripts/campaigns/storyboard_1027/tts_coldstart.ts`(427 行,C3 TTS 冷启动,行级多角色)。工作方式:

1. 读 `<MA>/store/tts.json` 的 `state.voiceProfiles`,按**档案全名精确匹配**解析说话人→档案;任一名命中数 ≠1 即硬失败(`tts_coldstart.ts:38-47` 声线映射表,`:132-133` 读 tts.json,`:140-141` `命中 ${matches.length} 条` 抛错)。
2. 与本地 TTS 服务双源核对,缺的档案按 tts.json 侧定义补推(POST /profiles,create_profile 幂等)(`:159-190`)。
3. 逐镜逐段:POST `/generate`(带 profile_id/engine/seed=`41001+n*100+idx`/input_fingerprint/reference_audio_sha256/emotion 白名单)→ 轮询 → `/audio/{id}` 取回;mock/假 backend 即重掷,上限 3 次(`:243-299`)。
4. 每镜 ffmpeg 拼接(段间垫 300ms,`:308-318`)→ `writeGeneratedShotAudio`(落 `remotion/audio/chapter-001/shots/<id>/voice/<sha>.wav`)→ `createStoryboardVoiceBinding`(真源函数,从 `@/lib/studio/storyboard-tts-runner` 导入,`:26-28`、`:345-347`)→ store 分片 CAS 写回(写前备份 storyboards 分片,`:356-397`)。
5. 台账 `WORK/tts_ledger.json` 续跑(`:192-199`)。役的前置门 `voice_preflight.py`(同目录)做错档审计:档案名必须在**服务端 sqlite** `{MA}/TTS/runtime/tts.sqlite` 命中且唯一(`voice_preflight.py:25`、`:55-64`)。

役的最终一轮实发在 2026-10-29(06:24–08:20 两批,含 1029 用户裁定的换档)。

### 1.2 声线档现在在哪(三层,一层活两层空)

| 层 | 位置 | 现状(1128 实测) |
|---|---|---|
| 应用侧档案 | `<MA>/store/tts.json` | **空壳**:254 字节,`voiceProfiles: {}`、`projects.<id>.voiceLines/bindings` 均 0(全文已读) |
| 服务端档案(现行真源) | `<MA>/TTS/runtime/tts.sqlite` | **62 条 profiles、441 条 generations 全在**,含役用全部 8 档(读法:`sqlite3 -readonly`) |
| 应用家旧库 | `~/Library/Application Support/漫影工作室/TTS/tts.sqlite` | 0 profiles / 0 generations(1016 迁移前的遗留空库;活库随项目走,见 2.4) |

服务端 sqlite 是 10-27 役实际用的库:electron 侧 `tts-runtime-paths.ts:40-45` `ttsRootDir=join(projectRoot,'TTS')`、`runtimeDataDir=<MA>/TTS/runtime`;spawn 参数 `--data-dir <runtimeDir>`(`tts-runtime.ts:335-343`);后端 `storage.py:18` `db_path=data_dir/"tts.sqlite"`、`server.py:301` 默认 `MANYING_TTS_DATA_DIR=./TTS/runtime`。app 家 `TTS/config.json`(机器级,1016 用户裁定拆位)持控制令牌 `controlToken=e74dbfea-76ae-4a20-9f29-3d7b0e77b0af`。

**现行三镜(及其他镜)最终音频用的档**(generations 表逐行取证,同文本取最晚一条 completed):

| 说话人 | profile_id(服务端) | 档案名 | 参考音频(`store/assets/files/audio/`,全部在盘) |
|---|---|---|---|
| 旁白 | `voice-profile-narrator-mucheng-calm-1786968307231` | 音色·旁白·木成·平静 | `voice-asset-mucheng-calm.wav` |
| 赵四 | `voice-profile-fae0c4bd-a90e-4be6-8a77-d7264c520097` | 音色·年轻苦力·男-极低沉很沙哑 老年嗓 | `男-极低沉很沙哑 老年嗓.wav` |
| 小杂役 | `voice-profile-bbe25a6f-393c-457d-906e-cfada08c9904` | 音色·小杂役·男-十二到十四岁的男孩 | `男-十二到十四岁的男孩.wav` |
| 钱掌柜 | `daojie-宗门弟子甲-voice-reference` | 男-清冷刻薄、傲慢自大 | `男-清冷刻薄、傲慢自大.wav` |
| 铁山 | `voice-profile-700c26cb-4917-4353-b5e1-0f6942a811b6` | 音色·铁山·中年男叫卖试听 | `中年男叫卖试听.wav` |
| 管事 | `voice-profile-16c259fa-d541-426a-a94c-b9c6a15c6545` | 音色·李先生·男-中音、心思深沉 | `男-中音、心思深沉.wav` |

三镜最终段实例:S03 赵四句 10-29 06:25:08、小杂役句 10-29 07:05:44;S06 钱掌柜句 10-29 08:18:07、铁山句 10-28 09:59:55(文本未变沿用);S15 管事句 10-29 08:19:51、旁白句 10-29 06:27:40。**同说话人在其他镜也是同一档**(S01/S02 赵四=年轻苦力档 10-29 06:24:44/56;S05/S07 铁山=铁山档、钱掌柜=刻薄档;S09/S13/S14 管事=李先生·心思深沉档;全部旁白句=木成·平静)。即:**现有音频是逐角色声线,不是「narrator 代读=全章木成一个嗓音」**——narrator 代读只是 store 里 speakerId 的标注形态,实际选声被脚本按说话人名旁路了。1029 用户裁定(赵四换粗厚劳累嗓、小杂役必须是孩子档)就钉在这套档上(`tts_coldstart.ts:40-41` 注释)。

未找到役的 `tts_ledger.json`(搜遍 `<MA>` 与 `.zcode/` 无命中),逐段 seed/代次以 generations 表为准重建。

### 1.3 应用家两个目录清单(问清单,非全文)

- `~/Library/Application Support/漫影工作室/profiles/`:只有 `vlm-review/`(download-progress.json + runs/1787972150454)——VLM 审图用,与配音无关。
- `~/Library/Application Support/漫影工作室/TTS/`:`config.json`(controlToken/pythonRuntimeDir/安装态)、`tts.sqlite`(0/0,旧库)、`runtime/audio/` 与 `audio/`(空)、`.DS_Store`。

参考音频本体 706 件在 `<MA>/store/assets/files/audio/`;木成家族 4 档(平静/悲伤/兴奋/愤怒)在资产库 `store/assets/assets.db` type=audio 在册(id `voice-asset-mucheng-*`,filePath `audio/voice-asset-mucheng-*.wav`,参考文本在 description),文件在盘(8 月 3 日,415K/419K/162K/219K)。

---

## 二、应用内重新配音的门槛(判:不可用)

### 2.1 机制(三文件 + 周边源码)

- 入口唯一:`runStoryboardTtsGeneration` 全仓只有一个调用方——章节自动成片 `useChapterAutoVideoActions.ts:328`;单镜入口是逐镜队列卡片按钮经 DOM 事件收窄到单镜(`useStudioViewModel.ts:290-295` `handleRunChapterAutoVideo({onlyStoryboardIds:[shotId]})`);整章入口 `components/panels/studio/index.tsx:222`。
- 声线解析(问的 334 行附近):`useChapterAutoVideoActions.ts:334-340` 逐段 `utteranceProfiles`:`profiles[part.speakerId]`,narrator 段再过 `resolveNarratorShotProfile`(木成家族内按情绪换片段);缺档抛 `speaker … 缺少固定 voice profile`(`:336`)。
- 档案从哪来:`ensureFixedVoiceProfiles`(`:185-304`)→ `planFixedRoleVoices`(role-audio-auto-assign.ts:186+)。**绑定和档案全空时不报错,而是现场自动选角**:narrator 走确定性家族分配(`:322-331`,基准=平静,`narrator-voice.ts:66-74`);角色走本地打分+AI 语义匹配(`useChapterAutoVideoActions.ts:250-269`),新建 profile+binding 写进 tts store(`:279-291`)。
- runner 门槛:`storyboard-tts-runner.ts:242-244` 要求 `requiresFixedVoice===true`(19 镜现值满足,prd F4);`:246-248` 有 `speechUtterances` 走逐段路 `runOrderedSpeech`;`:483` 逐段档不齐抛「缺少固定 voice profile」;参考音频逐段校验(`:489-498`)。
- tts store:persist 到项目域 `store/tts.json`(`tts-store.ts:483-490`,`createProjectScopedStorage("tts")`);水合时档案可被 `filterVoiceProfilesForProject` 按 bindings/voiceLines 引用过滤(`tts-store.ts:465-481`)——现在两者皆空,档案即使手工塞回也会被清成空。
- 运行时:TTS sidecar(mlx Qwen3-TTS)按需启动;模型在统一模型家 `~/…/漫影工作室/comfyui/models/TTS/`(12G,含 `mlx-community--Qwen3-TTS-12Hz-1.7B-Base-bf16`,model-dirs.ts:10-12);数据面即 1.2 的 `<MA>/TTS/runtime`。1128 晚实测端口 17593 无响应(curl 000)=服务未起,应用内触发生成时会自动拉起。

### 2.2 判定

**机械上能跑通,但结果不能用。** 具体两分支(取决于台词拆行后各段 speakerId 解析到哪个通道):

- **分支 A(段归 narrator 通道,design 3.2 现文如此写)**:所有段都用 narrator 档=木成,且 `resolveNarratorShotProfile` 会按情绪在木成家族内换片段(narrator-voice.ts:119-130)。赵四/小杂役/钱掌柜/铁山/管事的话全变木成嗓,与他们在 S01/S02/S05/S07/S09/S13/S14 的现行声线直接撞车。
- **分支 B(段解析成角色通道)**:五个名字在提取批次里都有实体(revision 3,12 个角色:赵四 `char_1792470597278_nbze83l`、小杂役 `char_1780296482373_ja3rc3v`、钱掌柜 `char_1780296482373_m22ju4b`、铁山 `char_1793286000000_tieshan`(悬空行)、管事 `char_1787327128050_yqmk07m`),`resolveCanonicalSpeakerId`(chapter-voiceover.ts:110-136)按名精确命中即归 `character:` 通道 → `planFixedRoleVoices` 走打分+AI 自动选角,从 706 件音频库里重挑——**1029 用户裁定正是纠这种自动选角的错**(赵四旧尖嗓→粗厚劳累、小杂役旧中年和蔼男→男孩,tts_coldstart.ts:40-41 注释「同名错档实录」),重跑等于把用户否过的错再掷一遍。
  - 顺带更正 design 3.2 一处:它写「speechUtterances 每段 speakerId:"narrator"(三镜都在旁白通道)」——按 `resolveCanonicalSpeakerId` + 现批次名单,这五个名字会解析成 character 通道,narrator 通道只在解析失败(名字不在批次)时经 `speechSpeakerFallback` 兜底(chapter-voiceover.ts:58-65、:263)。批次 1 派生时须实测落点;但**无论落哪个分支,结论不变**(应用内都拿不回 1029 档)。

**缺什么**:缺的不是「能不能跑」,是**声线档案不齐备**——design 3.2 甲路前提「声线档案齐备」不成立。现行音频的选角只存在于 `<MA>/TTS/runtime/tts.sqlite`(服务端)与脚本里的映射表,应用的选角输入(tts.json voiceProfiles/bindings)是空的,自动选角不看服务端档案。预测的报错「缺少固定 voice profile」(design 3.2 第 2 步)不会出现——`planFixedRoleVoices` 会自动建档——真实失败形态是**静默换嗓**,比报错更糟。

补充:曾考虑混合路(在写入窗口把 1029 档的 voiceProfiles+bindings 恢复进 `store/tts.json` 再走应用内),否掉——tts.json 属 store/写入面且不在批次 1 清单;恢复后角色段仍须走 character 通道才吃到绑定,分支 A 下角色段照样木成;比脚本路多两处写入面与一次设计更正,无收益。

---

## 三、脚本路复用清单(乙)

- **脚本底座**:`apps/build/scripts/campaigns/storyboard_1027/tts_coldstart.ts`(只读复用其做法;apps/ 禁改,战役变体落 `.zcode/workflow-drafts/ch001-campaign/`)。变体只需改声线解析源:原脚本读 `<MA>/store/tts.json`(现空,会在第一步硬失败 `tts_coldstart.ts:141`)→ 改为直接用服务端 `/profiles`(或 sqlite 只读)按**档案 id 钉死**上表六档。**必须按 id 而不是按名**:库内有同名多行(如「音色·小杂役·男-十二到十四岁的男孩」3 行、「音色·独孤剑尘·军士-…」3 行),名匹配会命中多条;实发档 id 以上表 generations 取证为准。
- **声线档真源**:`/Users/zhengbingjin/Project/IP/MA/TTS/runtime/tts.sqlite`(62 profiles/441 generations;只读用 `sqlite3 -readonly`)+ 参考音频 `store/assets/files/audio/` 上列六件(全在盘)。种子沿用 `41001+n*100+idx` 同族。
- **基础设施**:TTS 服务需在发车时在驾——控制令牌取 app 家 `TTS/config.json`(`e74dbfea-…`),基址 `http://127.0.0.1:17593`;现刻未起(1128 实测 000),由应用内生成动作拉起或按 `tts-runtime.ts:335-347` 同参(`python -m tts.main --data-dir <MA>/TTS/runtime`,env `MANYING_TTS_CONTROL_TOKEN`)带起;python 运行时 `<app家>/python/bin/python3` 在盘;ffmpeg `/opt/homebrew/bin/ffmpeg` 在盘;模型 12G 在统一模型家。
- **操作约束**:脚本直写 storyboards 分片(`:393`)⇒ 须写入窗口(应用退出)+ `store_snapshot_guard.py` 快照/备份规程(同批次 1/2);役内 CAS 拒并发写(`:357`)。台词拆行后的 `shots.json` 按 design 3.2 新 `lines` 现建(段=说话人+文本,情绪词进 emotion 白名单)。
- **一致性收益**:逐段按说话人发档=与同说话人其他 16 镜现行音频同档同参考音频;`createStoryboardVoiceBinding` 用应用真源函数,绑定指纹体系不动;三镜重配后照 design 3.2 复算镜长。

## 四、证据与未跑项

- 本文全部读数来自 1128 晚本会话实读/实查:源码逐文件带行号;sqlite 均 `sqlite3 -readonly`;盘上文件均 `ls` 验存在;端口探测 `curl -s --noproxy '*' -m 3 http://127.0.0.1:17593/health` → 000。
- **未跑**:未生成过任何音频、未启动/停止任何服务、未写任何 store 文件(本役只读);外接盘快照仅一份(20261128-215858-post-launch-b4-final-1128)且只含 `studio-workflow/`,无 tts.json;`backups/` 全目录与外接盘均无 tts.json 备份(grep `木成·平静` 零命中)。
- 嗓音事实全部来自 generations 台账与档案表,未听任何音频(无听感通道);画面/听感最终判定权在用户。
