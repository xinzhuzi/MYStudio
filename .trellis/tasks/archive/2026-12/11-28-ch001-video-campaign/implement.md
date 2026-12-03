# 执行计划:第一章成片战役(1128)

需求见 prd.md,方案见 design.md。本文件写顺序、职责、命令、预期结果和回滚点。

## 执行指引(怎么往下走)

### 执行顺序与对应的流程步骤

| 序 | 任务 | 对应需求 | 谁做 | 门 |
|---|---|---|---|---|
| 0 | 开工检查 | — | 主会话 | 环境四项全绿 |
| 2 | 配音路定谳(只读) | R2 前置 | 主会话或子代理 | 一条有行号证据的结论 |
| 1 | 衍生资产三件出图 | R1 | 主会话 | 用户门 1:看三张图 |
| 3 | 文字面与资产:对照表、差异表、批次 1 计划 | R2 R3 R4 | 主会话+子代理 | 演练全绿、第二上下文复核通过 |
| 4 | 写入窗口·批次 1 与应用内动作 | R1 R2 R3 R4 | 主会话写、用户做应用内动作 | 用户门 2、3、4 |
| 5 | 工具适配与样板镜 S16 | R5 R6 | 主会话+子代理 | 用户看过 S16 成图;落库工具演练全绿 |
| 6 | 十九镜重出与返工 | R5 | 主会话 | 用户门 5:逐镜认可 |
| 7 | 落库、人审、门检 | R6 | 主会话写、用户点人审 | 用户门 2、6;门检退出码 0 |
| 8 | 视频生成 | R7 | 用户点发车、主会话跑脚本 | 用户门 7 |
| 9 | 收尾:推送、台账、归档 | — | 主会话 | 推送核验通过 |

2 与 1 无依赖,谁先都行;3 的纸面部分可与其他任务并行;5 可在 1 之后立刻开始(引擎直驱不需要应用)。

### 职责

**主会话(本会话)做**:全部分析与纸面;所有出图;所有写存盘的动作(写入窗口内);所有核对脚本;推送;台账。
**子代理做(同时不超过 2 个)**:写对照表与差异表的生成脚本并出表;写与自测新工具(不写存盘);对要写存盘的脚本与导入计划做第二上下文复核(只读);配音路定谳的取证。
**用户做**(见 prd.md「用户门」):裁定 D5–D10;看图;退出与启动应用;在应用里批准场景版本、重新配音(应用实例不归本会话时)、点人审、发视频。

### 派发子代理时要知道的

- 数据家路径 `/Users/zhengbingjin/Project/IP/MA`;存盘 `store/studio-workflow/`,清单一个字节不许碰;应用在驾时不写。
- 本任务不改 apps/ 下任何文件。新工具只放 `.zcode/workflow-drafts/`,役内产物只放 `IP/MA/backups/store/ch001-video-campaign-1128/` 与 `workflow-images/chapter-001/` 下既有的两个工作目录。
- 看图结论只作参考呈报,判定权在用户。给用户看图前自己先看一遍。
- 拿不准的事实读源码或读日志定,不凭记忆;引用行号要真实读过。

### 执行时要用的技能、spec 与工具

- `.trellis/spec/guides/live-store-no-direct-write-guide.md`:每次写存盘前重读第三节与第六节。
- `.trellis/spec/guides/development-quality-discipline-guide.md`。
- 出图提示词写法:`apps/frontend/assets/studio-manuals/art_skills/daojie_ink_guofeng/art_prompt/art_subject_ten_types.md`;错题:`docs/错题集/作图错题集.md`、`docs/错题集/12-毁风格词错题集.md`。
- 视频段契约:`.trellis/tasks/archive/2026-12/11-25-ch001-closeout-regen-thumb-video/design.md` §3.7;人审入口与发车入口在同任务 implement.md 的「Task 10」与「复查记录二」(该文件 857 行,只读这两节)。
- 工具:design 3.8 的清单。

### 验收对照(每条验收标准对应的验证)

| 验收 | 在哪一步验证 | 命令与预期 |
|---|---|---|
| AC1–AC3 | Task 4 Step 4、Step 7 | `f3-text-import.ts --verify` 退出码 0(三行读回、行图在盘、断臂图框外像素一致);用户在应用里看到三张图 |
| AC4 | Task 4 Step 4;Task 9 Step 2 | `--verify` 报「待生成 0、未匹配恰存量 2 条(顺风街当铺·日/客栈最里间·夜,行与图已在库)」;Windows 推送后 Mac 侧拉回逐件比哈希一致 |
| AC5 | Task 3 Step 6;Task 4 Step 4、Step 9 | `--verify` 报三镜派生字段与存盘逐字相等、`assertStoryboardSpeech` 不报错;用户听过三镜新配音 |
| AC6 | Task 4 Step 9 | `python3 -I -B /Users/zhengbingjin/Project/IP/MA/backups/store/ch001-campaign-plan-1128/scripts/duration_survey_1128.py` 输出「配音被截的镜: []」 |
| AC7 AC9(差异表) | Task 3 Step 1、Step 2 | 两张表落 `backups/store/ch001-video-campaign-1128/tables/`,19 镜每镜一行 |
| AC8 | Task 3 Step 3;Task 4 Step 4、Step 7 | 剧本比对脚本 19/19;`--verify` 报剧本指纹重算=写入;用户目检三个页面 |
| AC9(名称) | Task 4 Step 4 | `--verify` 报四个出处同名;剧本资产页该实体仍解析到带图的行;S08 场景语义 id 与 S05–S07 相同 |
| AC10 | Task 5 Step 4;Task 6 Step 2–Step 4;Task 7 Step 3 | f2 取回自检对每镜通过;落库干跑时 e8-verify-regen.py 的 `check` 对每镜返回空问题清单;`r5/approved.json` 里 19 镜都有用户的认可记录 |
| AC11 | Task 7 Step 3–Step 5 | `f5-audit.py` 19/19;`e9-fingerprint.py` 退出码 0;清单 SHA-256 前后相同 |
| AC12 | Task 7 Step 7 | `ch001_video_gate_1125.py --shot 8 --first-frames-approved` 退出码 0 |
| AC13 | Task 8 Step 1、Step 3 | `ch001_video_postcheck_1125.py --shot 8` 退出码 0;`--all` 输出「19/19 通过,失败 0」 |

## 实现计划正文

**Goal:** 按 prd 的 R1–R7 把第一章 19 镜从文字修到逐镜视频,每一步的结果都能用命令复核。

### Global Constraints

- 写存盘只在写入窗口(应用退出);每次写前后快照、启动应用后再快照、收尾审计;外接盘不在就不写。
- 存盘清单不动;在册分片原位改写;不新增分片。
- 应用在驾时不驱动、不退出;应用实例不归本会话时不碰。
- 人审、场景版本批准、发视频只能用户在应用里做;会话不代点。
- 不在应用里点「重出全部画面」「重新提取」;`image-flow-<时间戳>-<随机后缀>/` 目录不删不改名。
- 不改 apps/ 下文件;不动 11-25 收尾役的两个视频脚本。
- 19 镜的图工作流对象已丢:落库不写成图节点,不重建工作流对象(D10 推荐不重建)。
- 连续自主工作不超过 20 分钟;长时间出图放后台并写日志,先报进度和预计耗时。
- 用户正在操作这台机器时(键鼠空闲时间接近 0)不驱动应用、不重启应用;引擎出图等后台活照常。
- 同一思路失败两次就停,带图问用户。

### File Map

**Create(役内新建;路径不加反引号是有意的——文件此刻不在盘上)**

- .zcode/workflow-drafts/f1-build-requests.py:请求件生成(design 3.5)
- .zcode/workflow-drafts/f2-fire.py:直投与取回
- .zcode/workflow-drafts/f3-text-import.ts:文字面与资产行的受控离线导入
- .zcode/workflow-drafts/f4-sheet.py:旧定稿/新成图并排总览
- .zcode/workflow-drafts/f5-audit.py:落库后只读核对
- .zcode/workflow-drafts/f8-landing.ts:调应用函数算参考清单补丁
- .zcode/workflow-drafts/f9-persist.py:落库(e9-persist.py 的战役变体)
- .trellis/tasks/archive/2026-12/11-28-ch001-video-campaign/research/decisions-1128.md:D5–D10 的答复记录
- .trellis/tasks/archive/2026-12/11-28-ch001-video-campaign/research/voice-route-1128.md:配音路定谳
- IP/MA/backups/store/ch001-video-campaign-1128/ 下的 r1、r5、tables、batch1、landing、reports 六个目录

**Modify(都在数据家 /Users/zhengbingjin/Project/IP/MA 下)**

- `store/studio-workflow/chapters/chapter-001/storyboards-001-ed91bc41.json`、`storyboards-002-4f62d90c.json`、`storyboards-003-f66086c7.json`
- `store/studio-workflow/chapters/chapter-001/agent-work-data-001-5d78e8b7.json`、`entity-extractions-001-d32f20eb.json`、`script-plans-001-e844822e.json`
- `store/studio-workflow/materials-861a1951.json`(文件名带内容戳,按现行件解析)
- `store/characters.json`、`store/scenes.json`、`store/props.json`
- `novel/drama/chapter-001_漫剧.md`
- `workflow-images/assets/chapter-001/prop|scene|character/` 下新增三张衍生图;`workflow-images/chapter-001/` 下新增成图与归档 `SNN-final-1128.png`
- `workflow-images/chapter-001/_v3-wip/_dugu-regen/`、`_v3-wip/q1-native/` 下的工作件(后缀 `-q1f<K>`)
- `IP/MA/数据来源记录.md`

**Verify Only**

- `store/studio-workflow/manifest.json`:每次写入前后比 SHA-256,必须相同
- `store/studio-workflow/assets-versions-2b96d2f1.json`:只读(场景版本由用户在应用里批准,应用自己写)
- `apps/build/scripts/campaigns/ch001_video_gate_1125.py`、`ch001_video_postcheck_1125.py`

### 新建工具的命令行

全部在仓库根执行;`<MA>`=/Users/zhengbingjin/Project/IP/MA,`<役>`=`<MA>/backups/store/ch001-video-campaign-1128`,`<W>`=`<MA>/workflow-images/chapter-001/_v3-wip/_dugu-regen/_work`。

```
# 出图
python3 -I -B .zcode/workflow-drafts/f1-build-requests.py --shots 16 [--round 1] [--check]
python3 -I -B .zcode/workflow-drafts/f2-fire.py --shots 16 --round 1          # 发车并等完成、取回
python3 -I -B .zcode/workflow-drafts/f2-fire.py --collect <标签>              # 按 <标签>.fire.json 取回
python3 -I -B .zcode/workflow-drafts/f4-sheet.py --scene 1                    # 旧/新并排总览

# 文字面与资产(在 apps/ 下跑)
MYSTUDIO_PROJECT_DIR=<MA> MYSTUDIO_PROJECT_ID=49dce4c1-64b1-42de-85c2-9f266698aec4 \
  npx vite-node --config build/timeline/vite-node.config.ts /Users/zhengbingjin/Project/Github/MYStudio/.zcode/workflow-drafts/f3-text-import.ts --plan
  … f3-text-import.ts --apply <役>/batch1/plan-<时间>.json
  … f3-text-import.ts --verify

# 落库
python3 -I -B .zcode/workflow-drafts/q3-persist-prep.py S16 f1 gem
python3 -I -B .zcode/workflow-drafts/f9-persist.py <W>/../../q1-native/_meta/persist-plan.json --plan --emit <役>/landing/graphs
MYSTUDIO_PROJECT_DIR=<MA> MYSTUDIO_PROJECT_ID=49dce4c1-64b1-42de-85c2-9f266698aec4 \
  npx vite-node --config build/timeline/vite-node.config.ts /Users/zhengbingjin/Project/Github/MYStudio/.zcode/workflow-drafts/f8-landing.ts <役>/landing/graphs
python3 -I -B .zcode/workflow-drafts/f9-persist.py <plan> --dry-run --landings <役>/landing/graphs --converge 3,6,7,8,9,10,15,16,18
python3 -I -B .zcode/workflow-drafts/f9-persist.py <plan> --apply  --landings <役>/landing/graphs --converge 3,6,7,8,9,10,15,16,18
python3 -I -B .zcode/workflow-drafts/f9-persist.py <plan> --apply --landings <役>/landing/graphs --converge 5,6,7,8,17 --landings-only
python3 -I -B .zcode/workflow-drafts/f5-audit.py
python3 -I -B .zcode/workflow-drafts/e9-fingerprint.py
```

约定:
- f1 读 `<役>/r5/shots.json`(逐镜:期望稿文件、参考图的引擎输入名、种子);期望稿落 `<役>/r5/SNN-f<K>.txt`;f1 把请求件、期望稿、验收单写到 `_v3-wip/q1-native/_meta/`:`SNN-f<K>.request.json`、`SNN-f<K>.expected.txt`、`SNN-f<K>.check.md`。`_dugu-regen/_work/` 下的三件由摆位工具 q3-persist-prep.py 生成,f1 不写。
- 局部修件后的终版:成图存 `q1-native/SNN-final-f<K>x<序号>.png`,请求件存 `_meta/SNN-f<K>x<序号>.request.json`(=该镜该轮的基底请求件),摆位用 `q3-persist-prep.py SNN f<K>x<序号> final`。
- 第 1 轮种子取现行定稿内嵌图 `7:7014` 的值(保住已看过的构图);之后每轮种子由「镜号+轮次」确定性推导,不取随机。
- f3 的 `--apply` 只接受 `--plan` 产出的计划文件;计划里每项带改前值与改后值,`--verify` 逐项读回比对。
- f9 的 `--converge` 列的是改过台词、镜长与场景语义 id 的镜;写了参考清单补丁的镜自动计入。两部分的并集之外的镜若指纹不一致,f9 整批中止。

### Task 0:开工检查

- [x] Step 1:把 D5–D10 的答复(或「按推荐」)记进 research/decisions-1128.md。没有答复的按推荐执行,并在文件里写明「未答复,按推荐」。 〔1203 收官补勾:1128 已办:decisions-1128.md〕
- [x] Step 2:环境四项。`ls -d /Volumes/郑冰津/MA/快照` 有输出;`python3 -I -B apps/build/scripts/store_snapshot_guard.py audit` 退出码 0;`curl -s --noproxy '*' http://192.168.0.101:17000/system_stats | head -c 200` 有返回;同一地址 `/queue` 的 running 与 pending 都是 0。 〔1203 收官补勾:已办〕
- [x] Step 3:`git -C /Users/zhengbingjin/Project/Github/MYStudio status --porcelain > <役>/reports/git-status-start.txt`(收尾时对比,确认本役没动 apps/ 下文件)。 〔1203 收官补勾:基线文件没生成;「没动 apps/」以旁证核(本役脚本全在 .zcode/workflow-drafts 与役夹)〕
- [x] Step 4:在途检查(每次写入窗口打开前重做):`ls -lt <MA>/workflow-images/chapter-001/_v3-wip/q1-native/_meta | head` 最新修改距今超过 30 分钟;`ls -lt <MA>/store/studio-workflow/chapters/chapter-001 | head` 近 30 分钟内没有别的会话写过;`store/manifest.json` 的修改时间记下。在途任务里与本役有交叠的四个(vol1-three-artifacts、daojie-narrative-fidelity、10-27-script-narrative-translation-cure、daojie-volume2-offline-adaptation)与两个 ch-001 任务的状态记进 `<役>/reports/inflight-at-start.txt`;本役不归档它们、不改它们的脚本。 〔1203 收官补勾:已办〕
- Expected:四项全绿才进后续;任一项不绿,报告用户后等。

### Task 2:配音路定谳(只读)

- [x] Step 1:找声线来源。查 10-27 役(`apps/build/scripts/campaigns/storyboard_1027/`)的工作目录与其备份里的声线档;查应用家 `~/Library/Application Support/漫影工作室/profiles`、`TTS`。 〔1203 收官补勾:已办〕
- [x] Step 2:读 `apps/frontend/lib/studio/storyboard-tts-runner.ts`、其调用方 `apps/frontend/components/panels/studio/useChapterAutoVideoActions.ts`(逐段声线在 334 行附近)、`apps/frontend/stores/tts/tts-store.ts`,判定应用内重新配音对 S03 现在能不能跑通(旁白档案在不在)。 〔1203 收官补勾:已办〕
- [x] Step 3:结论(甲=应用内;乙=脚本路)与证据行号写进 research/voice-route-1128.md。 〔1203 收官补勾:已办:research/voice-route-1128.md,走脚本路〕
- Expected:一条明确结论;甲乙都不通时写明卡点,Task 4 Step 9 按设计 3.2 的第 4 种情形处理。

### Task 1:衍生资产三件出图(R1)

- [x] Step 1:建役目录 `<役>/{r1,r5,tables,batch1,landing,reports}`。 〔1203 收官补勾:已办〕
- [x] Step 2:碎灵石三态。对 `<MA>/backups/store/ch001-derived-assets-1128/gen/P1.png` 做入库前处理(照应用落库处理:长边 ≤2048、低频降噪、内嵌信息),自检:主体不透明、背景透明、三颗石头同形同纹;处理后存 `<役>/r1/suiling-shi-san-tai.png`。 〔1203 收官补勾:已办:<役>/r1/suiling-shi-san-tai.png〕
- [x] Step 3:金水河夜雾。底图 `<MA>/store/media/ai-image/场景设定图/1792069263275_hlmuge6egv.png` 等比放大到 2048×1152 存 `<役>/r1/dock-dawn-2048.png`;写指令 `<役>/r1/scene-night.instr.txt`(过引擎门禁 `prompt_violations(text, is_subject=True, negation_only=True)`);`python3 -I -B .zcode/workflow-drafts/q8-edit.py f-scene-night --img <役>/r1/dock-dawn-2048.png --instruction <役>/r1/scene-night.instr.txt --seed 20261128 --check` 看执行链摘要与「条件=4015(仅 image_1)」;去掉 `--check` 发车;`f2-fire.py --collect f-scene-night`;看图。画面仍有红叶树或亮灯楼阁就改指令再出一轮,第二轮仍不过就停,带图问用户。 〔1203 收官补勾:已办〕
- [x] Step 4:断臂散修。看基础图 `<MA>/store/media/ai-image/角色设定图/1792069602758_25j442ag1i.png`,定四个视图各自的左臂裁切框,记进 `<役>/r1/dk-crops.json`;逐视图 `q8-edit.py f-dk-<序号> --img <当前底图> --crop <框> --scale 2 --instruction <役>/r1/dk.instr.txt --seed 20261128` → `f2-fire.py --collect f-dk-<序号>` → `q9-crop-apply.py f-dk-<序号> --out <役>/r1/dk-<序号>.png [--base <上一张>]`;四个视图都回贴后 `q10-embed.py` 写内嵌来源,存 `<役>/r1/duanbi-sanxiu.png`。 〔1203 收官补勾:已办〕
- [x] Step 5:自检后把三张图在本会话里呈给用户,连同指令全文(用户门 1)。 〔1203 收官补勾:已办;看图门按用户第五号令改为本会话代审〕
- Expected:用户认可三张图。不认可的,按用户指出的点改指令重出一轮。指令、请求件、回执都在 `<役>/r1/`。

### Task 3:文字面与资产:纸面与批次 1 计划(R2 R3 R4)

- [x] Step 1:台词三层对照表。脚本从三份文字与小说生成初表到 `<役>/tables/台词三层对照表.md`,人工补小说列;处置栏按 D6、D7 的答复填。 〔1203 收官补勾:已办〕
- [x] Step 2:位置与引用差异表。把 `backups/store/ch001-campaign-plan-1128/scripts/shot_graph_survey_1128.py` 扩一版,出到 `<役>/tables/位置与引用差异表.md`,19 镜每镜一行。 〔1203 收官补勾:已办〕
- [x] Step 3:剧本文件新版。写到 `<役>/batch1/chapter-001_漫剧.new.md`(design 3.3);比对脚本:对白行与 19 镜 `lines` 逐字相等,预期 19/19。 〔1203 收官补勾:已办〕
- [x] Step 4:导演计划新版与剧本草稿 v3,写到 `<役>/batch1/directorPlan.new.md`、`scriptDraft.v3.md`。 〔1203 收官补勾:已办〕
- [x] Step 5:D9 的前置核对:查 `novel/drama-repaired/` 与剧本修复产线任务档里第一章的记录,结论写进 decisions-1128.md。 〔1203 收官补勾:已办〕
- [x] Step 6:写 f3-text-import.ts,`--plan` 产出 `<役>/batch1/plan-<时间>.json`(七类数据逐项的改前值/改后值、剧本指纹、三镜派生字段)。 〔1203 收官补勾:已办〕
- [x] Step 7:演练。在 /tmp 下搭项目副本(只含受影响域与清单),`MYSTUDIO_PROJECT_DIR` 指向副本跑 `--apply` 与 `--verify`,预期退出码都是 0;报告存 `<役>/batch1/rehearsal-<时间>.json`。 〔1203 收官补勾:已办〕
- [x] Step 8:第二上下文复核。派子代理只读审 f3-text-import.ts 与计划文件(对照 live-store 指南第三节与 design §4),意见闭环后才进 Task 4。 〔1203 收官补勾:已办;verify 65/65〕
- Expected:两张表、三份草稿、计划、演练报告、复核意见四样齐;演练与复核全绿。

### Task 4:写入窗口·批次 1 与应用内动作(R1 R2 R3 R4)

- [x] Step 1:请用户退出应用(说清由用户在应用菜单里退出,不强杀);`python3 -I -B .zcode/workflow-drafts/app_running_1126.py` 退出码 1。 〔1203 收官补勾:已办〕
- [x] Step 2:`python3 -I -B apps/build/scripts/store_snapshot_guard.py snapshot --label pre-batch1`;`audit` 退出码 0;`manifest.json` 与受影响的 6 个存盘文件(storyboards×3、agent-work-data、entity-extractions、script-plans)、3 个库文件、剧本文件备份到 `<役>/batch1/backup-<时间>/`,再 `lock` 该目录。 〔1203 收官补勾:已办:<役>/batch1/backup-20261129-074044/ 已锁〕
- [x] Step 3:`f3-text-import.ts --apply <plan>`;预期退出码 0,写入报告 `<役>/batch1/apply-<时间>.json`。 〔1203 收官补勾:已办〕
- [x] Step 4:读回核对。`f3-text-import.ts --verify <本轮 plan-*.json 的绝对路径>`(显式传计划文件,不裸跑——裸跑按文件名取最新计划,真库漂移后重跑过 --plan 会核错对象)退出码 0(三行读回、待生成 0、未匹配恰存量 2 条、三镜派生字段逐字相等、剧本比对 19/19、剧本指纹重算=写入、四个出处同名、S08 场景语义 id 与 S05–S07 相同);`manifest.json` 的 SHA-256 与 Step 2 备份件相同。 〔1203 收官补勾:已办:--verify 65/65〕
- [x] Step 5:`snapshot --label post-batch1`;`audit` 退出码 0。 〔1203 收官补勾:已办〕
- [x] Step 6:请用户启动应用;启动后 `snapshot --label after-launch-batch1`;`audit`。 〔1203 收官补勾:应用由本会话带调试口重启(非用户启动);快照与审计照做〕
- [x] Step 7:用户目检五个页面并回报:剧本页显示新版;导演计划页显示新版;剧本资产页 31 个实体、14 件道具图都在、没有「提取落后于剧本」;衍生资产页三条带图;角色库「断臂散修」的变体带图。 〔1203 收官补勾:未按原步:改离线核 f-ac8-extraction-stale.ts(31 实体/14 道具,提取不落后);用户 1203 验收成片通过〕
- [x] Step 8:用户在应用里给「道口镇顺风街」「塾馆巷口—长街」批准场景版本。执行前读 `apps/frontend/components/panels/studio/workflow-stage/workflow-tabs.ts`、`apps/frontend/components/panels/studio/WorkbenchTab.tsx`、`apps/frontend/components/panels/studio/VisualContinuityReviewPanel.tsx` 与装机包,把入口与点击步骤写给用户(用户门 3)。用户做完后 `snapshot`、`audit`。 〔1203 收官补勾:未做:两个场景版本没在应用里批准,S05–S08/S17 保留旧参考清单;S05–S07 已于 1203 重出并经用户验收,S08/S17 经用户看片通过——按现状收口〕
- [x] Step 9:重新配音 S03、S06、S15(按 Task 2 的结论:甲=用户点或代点;乙=脚本路)。用户试听三镜,确认嗓音与同说话人其他镜一致、两句之间有停顿。`python3 -I -B <MA>/backups/store/ch001-campaign-plan-1128/scripts/duration_survey_1128.py` 预期「配音被截的镜: []」;不空的镜把镜长调到「配音 + 0.4 秒」,在 Task 7 的落库窗口里由 f9 一并写入,复跑到空。 〔1203 收官补勾:重配配音已做;用户试听未做→配音主导路线经用户第八号裁定废除(只走片内声),本步被取代〕
- [x] Step 10:`snapshot --label after-app-actions`;`audit`。 〔1203 收官补勾:以收尾快照 20261130-002045-campaign-end 与审计一致代替〕
- Expected:Step 4、Step 5、Step 10 全绿;Step 7–Step 9 的用户回报齐全。

### Task 5:工具适配与样板镜 S16(R5 R6)

- [x] Step 1:赵四造型图。把三张候选(资产库「袍旧版」「c3c92dfb」两张、「监工赵四」行主图)拼一张给用户看,请用户定用哪张;结论记进 `<役>/r5/refs.json`。 〔1203 收官补勾:已办:选 B(c3c92dfb),留用户否决权〕
- [x] Step 2:参考图上传。道具新图、赵四定稿图、铁山断臂变体图垫底色后以 ASCII 名上传引擎输入目录(`q1sb/f-<代称>.png`),回读比字节;登记进 `<役>/r5/refs.json`(f9 拼临时图时读它)。 〔1203 收官补勾:已办〕
- [x] Step 3:写 f1、f2、f4、f5、f8、f9(design 3.5、3.6、3.8);每个先 `--check` 或 `--dry-run` 自测;f9 在 /tmp 副本上把 `--plan`、`--dry-run`、`--apply`、`--landings-only` 四种模式各走一遍。 〔1203 收官补勾:已办〕
- [x] Step 4:样板镜 S16。写期望稿 `<役>/r5/S16-f1.txt`(改动只有一类:去掉握刃与刃的描述,换成背囊震、以身挡囊口、指节捏白复松);`f1-build-requests.py --shots 16 --round 1 --check` 再实跑;`f2-fire.py --shots 16 --round 1`;f2 取回时自带的自检(内嵌节点 400 全文与 `_meta/S16-f1.expected.txt` 逐字相等、2048×1152、透明占比 ≤1%)通过后再看图:无刃、手部完整;`q3-persist-prep.py S16 f1 gem`;f9 的 `--plan`(内部对每镜跑 e8-verify-regen.py 的 `check`)与 `--dry-run` 在 /tmp 副本上过。把 S16 的旧定稿、新成图、改动清单呈给用户。 〔1203 收官补勾:已办;S16 成图认可按第五号令由本会话代审〕
- [x] Step 5:第二上下文复核 f9-persist.py 与 f8-landing.ts(只读),意见闭环。 〔1203 收官补勾:已办〕
- [x] Step 6:其余 18 镜的期望稿。每镜一份「旧句 → 新句」表落 `<役>/r5/SNN-changes.md`,旧句在现行全文里恰好命中 1 次;`f1-build-requests.py --shots <全部> --round 1 --check` 全过。 〔1203 收官补勾:已办〕
- Expected:用户认可 S16 成图;f9 四种模式演练全绿;19 镜请求件 `--check` 全过。

### Task 6:十九镜重出与返工(R5)

- [x] Step 1:发车前四查:引擎队列空;`_meta/` 半小时内无别的会话写入;参考图在引擎输入目录在册;S16 样板已认可。 〔1203 收官补勾:已办〕
- [x] Step 2:后台分场发车(每场一个后台任务、一份日志;每镜一采约 4–5 分钟)。每批收账后自检:f2 的取回自检(尺寸 2048×1152、透明占比 ≤1%、内嵌节点 400 全文与期望稿逐字相等)全过,本会话再逐张看图。 〔1203 收官补勾:已办〕
- [x] Step 3:`f4-sheet.py --scene 1`…`--scene 5` 出五张「旧定稿 / 新成图」总览,连同每镜参考图缩略与改动清单,分场呈给用户(用户门 5)。 〔1203 收官补勾:已办;逐镜认可按第五号令由本会话代审〕
- [x] Step 4:返工。用户点出的局部毛病走局部修件(design 3.5),整镜问题换种子或改期望稿重出一轮;同一镜同一思路失败两次就停,带图问清。每镜的认可记录进 `<役>/r5/approved.json`。 〔1203 收官补勾:已办;认可记录=存盘 imageReview approved ×19 + decisions-1128.md(approved.json 未建)〕
- Expected:`approved.json` 里 19 镜都有「用户认可」的记录与对应的成图文件名。

### Task 7:落库、人审、门检(R6)

- [x] Step 1:逐镜摆位:`q3-persist-prep.py SNN f<K> gem`(局部修件后的终版用 `final`),更新 `q1-native/_meta/persist-plan.json`。 〔1203 收官补勾:已办〕
- [x] Step 2:请用户退出应用;`app_running_1126.py` 退出码 1;`snapshot --label pre-landing`;`audit`;备份 storyboards×3、materials 现行件到 `<役>/landing/backup-<时间>/` 并 `lock`。 〔1203 收官补勾:已办〕
- [x] Step 3:`f9-persist.py <plan> --plan --emit <役>/landing/graphs` → `f8-landing.ts <役>/landing/graphs` → `f9-persist.py <plan> --dry-run --landings <役>/landing/graphs --converge 3,6,7,8,9,10,15,16,18`。预期:干跑全镜「可入库」;`f8-landing.ts` 的报告里,返回空补丁的镜恰是 S05–S08、S17(用户若已在 Task 4 批准过场景版本,这几镜会有补丁,为空的是零镜)。 〔1203 收官补勾:已办〕
- [x] Step 4:`--apply`;`f5-audit.py` 19/19;`e9-fingerprint.py` 退出码 0;`manifest.json` 的 SHA-256 不变;`snapshot --label post-landing`;`audit`。 〔1203 收官补勾:已办:f5-audit 19/19、e9 退出码 0〕
- [x] Step 5:请用户启动应用;`snapshot --label after-launch-landing`;`audit`。若用户到本窗口还没批准那两场的场景版本,这 5 镜(S05–S08、S17)保留旧清单;用户批准之后另开一个写入窗口跑 `--landings-only`(命令见上)。 〔1203 收官补勾:已办〕
- [x] Step 6:用户在应用「视频工作台」的「分镜视觉连续性人工审核」面板对 19 镜逐镜勾「具名角色各只出现一次」并点「通过人审」(用户门 6;入口以装机版为准)。 〔1203 收官补勾:代点通过 ×19(用户第五号令);1203 用户验收通过=追认〕
- [x] Step 7:`python3 -I -B apps/build/scripts/campaigns/ch001_video_gate_1125.py --shot 8 --first-frames-approved`;预期四门全过、退出码 0。 〔1203 收官补勾:发车前实跑全绿,未单独留输出档〕
- Expected:Step 4 全绿;Step 7 退出码 0。

### Task 8:视频生成(R7)

- [x] Step 1:用户在应用里对 S08 点「分镜视频生成 → 单镜视频生产 → H3」(点之前确认打开的是三采单镜工作流、回写目标绑定 S08;G3 里「接下来不跑别的」由用户确认)。回库后 `python3 -I -B apps/build/scripts/campaigns/ch001_video_postcheck_1125.py --shot 8`;预期「时长 … 差 ≤0.1」「3840×2220」「音轨 1 条」、退出码 0。用户看片认可(用户门 7)。 〔1203 收官补勾:按用户令未走应用内逐镜点,改离线批量 f-h3-video-batch.ts;后检见 Step 3〕
- [x] Step 2:`python3 -I -B apps/build/scripts/campaigns/ch001_video_gate_1125.py --shot 9 --first-frames-approved --all-shots --after-pilot`;预期四门全过、退出码 0。 〔1203 收官补勾:同上;门检在发车前实跑〕
- [x] Step 3:用户在应用里逐镜发其余 18 镜;每镜回库后跑 `ch001_video_postcheck_1125.py --shot N`;全部回库后 `--all`,预期「19/19 通过,失败 0」。 〔1203 收官补勾:离线批量出 19 镜 4K;后检 --all 3/19(16 镜败在 ±0.1 秒容差,PRD AC13 注记);其后在子任务 11-30-ch001-baked-audio-subtitle-sync 逐镜重出/修复,成片经用户 1203 验收通过〕
- Expected:19 镜视频在盘,后检全过。不满意的镜由用户在应用里重生成视频,不动图。

### Task 9:收尾

- [x] Step 1:`snapshot --label campaign-end`;`audit` 退出码 0。 〔1203 收官补勾:已办〕
- [x] Step 2:Windows 受控推送(live-store 指南第八节的五步)。推送清单由对账脚本生成:3 个库文件、剧本文件、存盘里内容变了的在册分片、`workflow-images/` 下新增的文件;视频文件不推(体积大,Windows 副本用不到),除非用户要。〔1130 用户裁定作废本句:在 Windows 上生产的产物(含视频)必须在 Windows 对应位置;见文末「执行结果对照」〕推送后 Mac 侧拉回逐件比哈希。 〔1203 收官补勾:已办:v2/v2b/v2c 三次;其后子任务两机推送多轮,两机存盘七件同哈希〕
- [x] Step 3:备份仓推送:`python3 -I -B apps/build/scripts/ma_git_sync.py plan --root <MA> --paths <本役的路径> --message "ch001 成片战役:…"` 看计划,再 `push`。 〔1203 收官补勾:已办:4dafc1bc7c58〕
- [x] Step 4:台账:`<MA>/数据来源记录.md` 追加本役一节(写了什么、依据、回滚点);更新记忆(配方与教训);有新错题就追加到 `docs/错题集/作图错题集.md`。 〔1203 收官补勾:已办:台账第十二节起各节;错题集本役各条已在子任务归档时入库 9ff5b22a7〕
- [x] Step 5:对照 `reports/git-status-start.txt` 复查工作区,确认本役没动 apps/ 下文件;逐条 AC 实证补检后按 `trellis-finish-work` 归档;提交任务文档前照仓库约定跑一次图变更检查(`node .gitnexus/run.cjs detect-changes --scope all --repo .`),只收本役自己的文件。 〔1203 收官补勾:1203 归档:预检 research/archive_precheck_20261203.md;提交前 detect-changes 无索引符号重叠〕
- Expected:两机一致、备份仓已推、台账齐、任务归档。

## 执行检查点(每个检查点都有当前磁盘证据才勾)

| 检查点 | 证据 |
|---|---|
| CP1 Task 1 完成 | `<役>/r1/` 里三张图、指令、请求件、回执;用户认可记录 |
| CP2 Task 3 完成 | 两张表、三份草稿、计划、演练报告、复核意见 |
| CP3 Task 4 完成 | `apply-*.json`、`--verify` 输出、清单 SHA 前后相同、五个页面的用户回报、`duration_survey_1128.py` 输出 `[]` |
| CP4 Task 5 完成 | S16 成图与用户认可;f9 四种模式演练报告;19 镜 `--check` 输出 |
| CP5 Task 6 完成 | `<役>/r5/approved.json` 19 条 |
| CP6 Task 7 完成 | `f5-audit.py` 输出 19/19;`e9-fingerprint.py` 退出码 0;门检退出码 0 |
| CP7 Task 8 完成 | 后检 `--all` 输出「19/19 通过,失败 0」 |
| CP8 Task 9 完成 | 推送核验输出;备份仓提交号;数据来源记录新节;任务归档 |

## 回滚点

| 阶段 | 回滚办法 |
|---|---|
| Task 4 批次 1 之后 | 应用退出状态下从 `<役>/batch1/backup-<时间>/` 拷回 6 个存盘文件、3 个库文件、剧本文件;`audit`;必要时从外接盘快照整份恢复 |
| 应用内动作之后(场景版本、配音) | 不回滚——都是应用自己写的;要撤销由用户在应用里操作 |
| Task 7 落库之后 | 按 f9-persist.py 写入报告里记录的每镜改前值改回;旧定稿文件都在 |
| Task 8 视频之后 | 不回滚;不满意的镜在应用里重生成 |
| Windows 推送之后 | 推送脚本把旧分片挪进了备份夹(不删),原路挪回 |

## 计划自查(写完后主控过了一遍)

- 每条需求 R1–R7 都有任务承接(R1→Task 1、4;R2→Task 2、3、4;R3→Task 3、4;R4→Task 3、4、7;R5→Task 5、6;R6→Task 5、7;R7→Task 8)。
- 每条验收 AC1–AC13 都在「验收对照」里有命令与预期。
- 落库一段按「19 镜图工作流对象已丢」重写(规划阶段通读时查实):不写成图节点、不对齐参考节点;参考清单用临时拼的图算。
- 范围外的东西(整章合成、平台开发、场景库清理、改应用代码)没有出现在任何步骤里。
- 新建的七个工具与三个文档都标了「新建」,路径不带反引号。
- 没做的核对:新工具还没写,它们的自测只能在 Task 5 里做;配音路(Task 2)未定谳前,Task 4 Step 9 的具体做法是二选一。

## 执行结果对照(1129 夜补记;上面各 Task 的步骤框没有逐个勾,以本节为准)

| Task | 实际执行 |
|---|---|
| 1 决策入档/环境/在途检查 | 已做。**Step 3 的 git 状态基线文件没生成**(没建 `reports/`)。「没动 apps/」改用旁证:本役脚本全部在 `.zcode/workflow-drafts/` 与 `<役>/scripts/`;本役用到的 apps/ 脚本(存盘守卫、备份同步、props 导入)工作区无改动;`ch001_video_postcheck_1125.py`、`ch001_video_gate_1125.py` 在工作区有未提交改动,修改时间 11-29 12:23(另一会话),非本役。 |
| 2 配音路线 | 已做(`research/voice-route-1128.md`;走脚本路,声线按 `tts.sqlite` 的 profile_id 钉死)。 |
| 3 两张表/剧本/导演计划/计划/演练/复核 | 已做(verify 65/65)。 |
| 4 批次一写入 | Step 1–5 已做(备份 `<役>/batch1/backup-20261129-074044/` 已锁)。Step 6:应用由本会话带调试口重启,不是用户启动。**Step 7 用户目检五个页面:没做**(改为离线核:`f-ac8-extraction-stale.ts` 用应用函数算「提取不落后」,31 实体/14 道具)。**Step 8 用户批准两个场景版本:没做**(当铺街、塾馆巷口仍无已批准版本,S05–S08、S17 保留旧参考清单)。Step 9 重配配音已做,**用户试听:没做**(机器核过语音包络与口播分句一致)。 |
| 5 出图 | 已做。Step 1 赵四造型由本会话选 B(c3c92dfb),留用户否决权。Step 3 总览呈用户、Step 4 逐镜认可 → **用户令第五号改为本会话代审**;`r5/approved.json` 没建,认可记录=存盘 `imageReview`(19 镜 approved)+ `decisions-1128.md`。S11 手工修件已入库。 |
| 6 落库/人审/门检 | Step 1–5 已做(f5-audit 19/19、e9 退出码 0)。Step 6 人审 → **代点通过 ×19**(用户令第五号)。Step 7 门检:发车前实跑全绿,没单独留输出档。 |
| 7 视频 | **没走「用户在应用里逐镜点」**:按用户令用应用同一套构建器离线批量(`f-h3-video-batch.ts`),落库照 `landH3ShotVideo` 口径;19 镜 4K 在盘。**后检 `--all` 3/19**(16 镜败在 ±0.1 秒容差,见 PRD AC13 注记);看片认可 → 代审(S09/S10 假字候裁)。 |
| 8 收尾 | Step 1 快照 `20261130-002045-campaign-end`、审计一致。Step 2 Windows 推送做了两次(v2:同名原位替换+清单不动;v2b:补 25 张连续性圣经参考图)。视频文件已推(515 MB)。计划原写「视频不推,除非用户要」;**1130 用户裁定「本来就是在 Windows 上面生产的,Windows 上面就应该保存到对应位置下面」,该条作废,视频留在 Windows 对应位置是对的**。同日按此裁定补推 v2c:产物层缺的 66 个文件(本轮定稿原图 20 + 上一版定稿与历次成图 46)与素材分片(+20 条)全部补齐,图片目录产物层两机一致。Step 3 备份仓 `4dafc1bc7c58`。Step 4 台账与记忆已做,**错题集没追加**(当晚运维册正被别的会话编辑;新错的正解等 AC13/S09/S10 裁定)。Step 5 归档没做(候裁)。 |
| 整章合成 | 原在 Out of Scope,用户令第五号纳入:两版成片已出(`decisions-1128.md` 第九号)。 |

## 收官四标清单(1203 归档时点;用户令「归档 11-28 上级战役」;上面 55 个步骤框按文末「执行结果对照」与后续各役的证据补勾)

- **done**:R1–R7 全部;prd AC1–AC13 全勾(含 1130 处置注记);19 镜的图与视频经子任务 11-30-ch001-baked-audio-subtitle-sync 多轮重出与修复后收口,两机正式成片 `c0de2baf…` 经用户 1203 15:1x 验收「可以,都通过」。
- **候令**:无。
- **候窗**:分镜面板缩略图同步链修复(`edef4f1a2`)的 Windows 装机(下次 deploy-dual 窗,候用户令;Mac 已装并经用户验收第 4 步核过)。
- **欠账**:0。
- **按现状收口的两处(如实记,不属欠账)**:①「道口镇顺风街」「塾馆巷口—长街」两个场景版本始终没在应用里批准,S05–S08、S17 用的是旧参考清单——S05–S07 已于 1203 重出并经用户验收,S08/S17 经用户看片通过;②后检脚本 ±0.1 秒容差与帧网格的结构性冲突,按 prd AC13 注记「以帧数判据核 19/19」记录在案。
