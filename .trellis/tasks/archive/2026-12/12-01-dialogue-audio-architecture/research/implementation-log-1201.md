# 实施档:12-01-dialogue-audio-architecture(上段 Task 0-2)

## T0 读数(Task 0)

### Step 1 撞面复查(06:44-06:45)

- `git status --porcelain -- <五路径>`:两件脏件
  - `apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx`(mtime 05:53,+56 行)
  - `apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.test.tsx`(mtime 04:57,+132 行)
  - 两件属 11-30 任务画布手术在途改动(t3-canvas-surgery-1130),**不在本任务 File Map**(prd/design/implement grep "ComfyCanvasStudio" 零匹配)→ 非「要动的文件」。
- 11-30 任务档 mtime:`prd.md` 12-01 05:59(复查时刻 06:45,差 46 分钟>30)、`implement.md` 11-30 19:37、research 最新 05:50 → 无 30 分钟内新写。
- **判据口径注**:implement.md Step 1 字面 Expected「上述路径零脏件」,实际路径内有上述 2 脏件;按 ask 给的红判据(「要动的文件有他会话在途改动或在途任务 30 分钟内有新写」)不触发 escalate。两件与本任务要动件(comfy-canvas-open-workflow.ts/.test.ts)零交集,如实记录不绕过、不触碰。
- 本任务 File Map 要动文件逐件核对:全部零脏。

### Step 2 索引新鲜度(进行中→见文末补记)

- `python3 apps/build/scripts/gitnexus_freshness_check.py --strict` 首跑 **exit 1**:索引落后 20 文件(改 17/新增 3;脚本列表显示 5 件:`apps/backend/comfyui/bridge_actions.py`、`my_nodes/web/stage-node.js`、`workbench-loader.js`、`workbench-loader.test.mjs`、`tests/test_bridge_actions.py`,均为他会话在途件)。
- 按 implement.md 指示跑增量刷新(06:45,带 bigram/ATOMIC/--index-only 三参数):**未执行成**——gitnexus 自身锁检查报 `index-lock-timeout`:另一会话的 analyze(pid 89027,06:31 启动)正持锁刷新同一索引。禁杀他会话进程,挂后台守望(89027 退出→自动复跑 freshness→仍红则补跑增量)。
- **先行执行 Step 3 的依据**:目标 7 符号所在文件经 preflight mtime 核对**不在过期集**(h3-shot-prompt.ts 距今 22026min、chapter-voiceover.ts 46116min、storyboard-table/storyboard-frame-planner 等均远早于索引建立);过期 20 件全是 backend/bridge/画布 JS 在途件,不可能新增对 7 符号的调用。impact 读查询与写锁兼容(实测可用)。Step 2 exit 0 收口见文末补记。
- **续作补记(07:41-07:45,exit 0 收口)**:上一实例挂的后台守望已跑完(进程表仅剩 gitnexus mcp 常驻,无 analyze)。`python3 apps/build/scripts/gitnexus_freshness_check.py --strict` 复跑首检仍 **exit 1**:剩 3 件过期(全是他会话 P6 preload 域:`apps/frontend/electron/preload/preload.ts`、`preload-surface.test.ts`、`apps/frontend/types/electron.d.ts`);按 implement.md 指示跑增量刷新 `GITNEXUS_FTS_CJK_SEGMENTATION=bigram GITNEXUS_ATOMIC_INCREMENTAL=1 node .gitnexus/run.cjs analyze --embeddings 0 --index-only` → exit 0(194.7s,183,206 nodes/258,849 edges);`--strict` 复跑 **exit 0**(当时 HEAD 0bc9ead81)。HEAD 于 07:58:53 前移到 9eda9a199(3 笔纯 .trellis/docs 账面提交,零代码件)后 08:09 再跑 `--strict` 仍 exit 0(索引内容最新,提交号落后 3 笔、被收录文件未变)。

### Step 3 影响分析(7 符号,`node .gitnexus/run.cjs impact "<符号>" --direction upstream --repo .`)

| 符号 | risk(定谳) | 直调 | 关键读数 |
| --- | --- | --- | --- |
| parseStoryboardSpeech | LOW(epistemic exact) | 2 | 受影响 process=runStoryboardTtsGeneration(storyboard-tts-runner.ts) |
| splitDialogueLines | **HIGH**(歧义→`-f apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts` 消歧后 exact) | 5 | 直调全在本文件:`buildShotH3MultisegPrompt`/`dialogueAudioPolicy`/`externalNarratorSpokenText`/`extractPlannedDialogueTexts`/`renderDialogue`(h3-shot-prompt.ts);byDepth 1:5/2:4/3:5;模块 H3(11)/Studio(2)/Storyboard(1)。与 implement.md 规划期预跑读数(HIGH,直调 5、二层 4、三层 5)逐字一致。同名符号 `storyboard-frame-planner.ts:31` 是另一函数,本任务不动它 |
| landH3ShotVideo | LOW | 1 | — |
| compileRemotionShotPlan | LOW | 1 | — |
| buildStoryboardTableMessages | **UNKNOWN**(exact,直调 0) | 0 | 按 UNKNOWN 协议补文本检索:非测试消费=`useProductionPlanningActions.ts:445`(import :18);测试 4 件=workflow-stage-actions.test.tsx/storyboard-table.test.ts/daojie-generation-audit.test.ts/script-planning.test.ts。空调用集不作安全证据,消费面已列明 |
| runStoryboardH3ShotVideoStep | **CRITICAL**(exact) | 2 | 直调 2 点均在 `use-storyboard-h3-video-batch.ts`:`runStoryboardH3ShotVideo` 与 `start`;受影响 process 6(StudioView/power-save-ipc/tts-ipc/playVoice/OrbShell/RoleVoicePreviewButton),模块 5(Image-workflow 直 16) |
| openShotVideoWorkflowIntoCanvas | LOW | 1 | 模块 Comfy-canvas |

- 加检(计划枢纽符号):`dialogueAudioPolicy` 消费面文本检索与预跑读数一致,恰 8 处非测试消费:批量 3(use-storyboard-h3-video-batch.ts:500/543/555)、画布直开 2(comfy-canvas-open-workflow.ts:206/207)、落账交叉核对 2(h3-shot-landing.ts:152/153)、在途路由器 1(h3-shot-audio-material.ts:60)。其函数体不动(读 `.character.length`),语义经 character 收窄自动得新口径。
- 续作复跑(07:44,索引刷新后,HEAD 0bc9ead81):七符号读数与上表一致——parseStoryboardSpeech LOW(直调 2:assertStoryboardSpeech/buildStoryboardVoiceoverItem,impacted 7);splitDialogueLines 歧义 2 候选→`-f apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts` 消歧后 **HIGH**(impacted 15;depth1=6 比上表多 1 个=本任务新增的 `shotDialogueChannels`,其余 5 个同上表;depth2=4、depth3=5;模块 H3/Studio/Storyboard);landH3ShotVideo LOW(1:landFireArchiveH3Videos);compileRemotionShotPlan LOW(1:buildRemotionShotPlans);buildStoryboardTableMessages UNKNOWN(直调 0;文本检索同上,生产调用 `useProductionPlanningActions.ts:18/:445`);runStoryboardH3ShotVideoStep **CRITICAL**(直调 2:runStoryboardH3ShotVideo/start;impacted 27,processes 6/modules 5);openShotVideoWorkflowIntoCanvas LOW(1:ComfyCanvasStudio.tsx handlerFor)。

### Step 4 改动前基线(供 AC9 对拍;命令=`cd apps && npx vitest run --config frontend/config/vite.config.ts <6 件>`)

exit 0,6 文件 186 例全绿:

| 件 | 用例数 |
| --- | --- |
| frontend/lib/studio/chapter-voiceover.test.ts | 21 |
| frontend/lib/comfyui/h3/h3-shot-prompt.test.ts | 36 |
| frontend/lib/comfyui/h3/h3-shot-landing.test.ts | 14 |
| frontend/lib/studio/remotion/shot-plan.test.ts | 22 |
| frontend/lib/studio/storyboard-table.test.ts | 47 |
| frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx | 46 |

- 续作复跑(07:45,如实口径):同一命令在**当前工作树**(已含 Task 1/2 改动)跑得 exit 0、6 文件 **210** 例全绿:chapter-voiceover 39(21+18)、h3-shot-prompt 42(36+6)、h3-shot-landing 14、shot-plan 22、storyboard-table 47、use-storyboard-h3-video-batch 46。账目=186 基线+Task 1 增 18(切分 5+通道 11+5a 两例)+Task 2 增 6。改动前 186 的读数系上一实例 06:33/06:4x 所跑;续作接手时工作树已含改动,不回退文件就无法复现「改动前」态,故本次未重跑改动前基线。

### 改前规约

- preflight_gate(chapter-voiceover.ts/.test.ts + h3-shot-prompt.ts/.test.ts)= **GREEN**(06:47,exit 0,四件静默窗/脏态全 PASS)。
- 已知实现偏差(预记):design「通道判定规则·切分」第 1 步正则字面为 `(.+)`(冒号后须非空),但既有占位台词用例(`chapter-voiceover.test.ts:203-214`,`旁白：`+空 token 六例)依赖「冒号后允许空正文」的现行口径(`chapter-voiceover.ts:219` 现行正则即 `(.*)`)。实现采用 `(.*)$` 并在此记档:若照抄 `(.+)`,`旁白：`(空 token)会从「带标签空台词→buildNarration 兜底」变成「无标签整行→ttsSpokenText='旁白：'」,打破 AC3「既有用例零改动全绿」。其余四步(64 上限/尾部括注/core 句读/返回形状)逐字照 design。(续作补记:主代理 1201 裁定 A 案维持本偏差——曾试改 `(.+)`,实跑打红选声层既有 2 例占位钉子;H3 层对空正文判无标签,见 Task 2 读数。)

## Task 1 读数

- 红绿链:Step 1 切分 5 红(`TypeError: splitStoryboardSpeechLine is not a function`,21 既有绿)→Step 2 实现 26 绿;Step 3 通道 11 红(`classifyDialogueChannel is not a function`)→Step 4 实现 37 绿;Step 5 统一切分接线 + Step 5a 两例存量落库形态回归 → chapter-voiceover+storyboard-table 两件 86 绿;Step 6 typecheck exit 0。
- **既有断言改动=0 条**(AC3 预算 ≤3):「括注内含句读」新口径未碰任何既有断言。
- Step 5 中的一个插曲:5a 两例首跑红,原因是测试件漏 import `assertStoryboardSpeech`(`ReferenceError`),非目标行为缺失;补 import 后绿。属测试自身的笔误级红,不计数。
- `parseStoryboardSpeech` 统一后的行为差(照 design 兼容②):括注内含句读的行(S01/S07 形态)从「无标签旁白」变「带标签角色行」;续行/空台词判定/身份校验逐字未动(实现见 `chapter-voiceover.ts` parseStoryboardSpeech 函数体,现 :253-276 一带)。

- 续作复核(07:46):Step 5 命令复跑 `Test Files 2 passed (2)`、`Tests 86 passed (86)`、exit 0;通读现实现 `chapter-voiceover.ts:8-64`(三函数+`TRAILING_PAREN_RE`+`OFFSCREEN_MARKER_RE`)与 `:271-303`(`parseStoryboardSpeech`/`assertStoryboardSpeech` 两处内联正则收编)对照 design「接口契约」「通道判定规则」逐字吻合;`(.*)` 偏差在 `:20` 有注释指向本档预记。typecheck 在 Task 2 Step 4 同跑 exit 0。

## Task 2 读数

(续作段 07:37 接手,读数如下。

- **接手状态(07:37)**:上一实例在 Task 1 收口(07:05)后已写完三件——`h3-shot-prompt.test.ts`(mtime 07:06,+29 行=新 describe 6 例)、`h3-dialogue-regression.test.ts`(新建 07:07,内嵌 CORPUS 82 行)、`h3-shot-prompt.ts`(07:08,+41/−16)——但零验证、零记账即中断。续作先逐件核对:`git diff` 显示 `parseDialogueLines` 已改走 `splitStoryboardSpeechLine`+`classifyDialogueChannel`+`isNarratorVoicedLabel`(现 `h3-shot-prompt.ts:147-152`)、`splitDialogueLines` 返回三类(:67-78)、新增 `shotDialogueChannels`(:82-85);`renderDialogue`/`dialogueAudioPolicy`/`extractPlannedDialogueTexts`/`externalNarratorSpokenText` 四函数体零 diff。
- Step 1 命令(07:46):`Tests 42 passed (42)`(36 既有+6 新增),exit 0。
- Step 2 命令(07:46):`Tests 161 passed (161)`,exit 0(=82 通道例+79 镜组装例;82 行分布在 79 个 shotId,S03/S06/S15 各 2 行)。语料对账:`regression-corpus.json`=chapter001_all_lines 22+library_samples_by_notation 6 类(narrator_bare/on_camera/os/vs_prefix/vo_huawai/narrator_mood)×10=60,合计 82,与 CORPUS 82 条一致。
- Step 3 命令(07:46):`Test Files 3 passed (3)`、`Tests 288 passed (288)`(42+161+85),exit 0。**既有断言改动=0 条**(测试件 diff 只增行;无「角色名（画外音）期望角色行」类既有用例)。
- **红相回放(主代理批准,08:15;备份 `/tmp/red-replay-1201-081543/`)**:Step 1/2 的红读数此前没有任何会话跑过(上一实例测试与实现同写后中断)。按加严协议执行:备份三件并记 sha256(a5996630…/6df10fd0…/05a20bf5…)→`git diff --stat`/`git status --porcelain` 前拍→把 `h3-shot-prompt.ts` 临时换回 HEAD 版(sha256 c5773720…)→跑→`cp` 还原→三件 sha256 与备份逐一相等、`git diff --stat` 与 status 前后逐字一致(窗口内零其他写)。读数:**Step 1 命令 `Tests 6 failed | 36 passed (42)`**,恰为新增 6 例——`splitDialogueLines` 的 character 多出 OS 行、`dialogueAudioPolicy` 两例 `expected 'full' to be 'ambient'`、`externalNarratorSpokenText` `expected '' to be '全文'`、`shotDialogueChannels is not a function`、`<d>` 含画外正文「乙」;**Step 2 命令 `Tests 40 failed | 121 passed (161)`**,0 例通道判定失败,40 例全是「画外/旁白类行进了 `<d>`」(os/vs_prefix/vo_huawai/narrator_mood 各 10 镜),张嘴类全过。失败原因全为目标行为缺失,非语法/路径/环境错。
- **preflight 读数(08:07)**:`preflight_gate.py` 对 Task 2 三件(`h3-shot-prompt.ts`、`h3-shot-prompt.test.ts`、`h3-dialogue-regression.test.ts`)报 **RED**,红项只有「git 脏态」一件;存在性 PASS、静默窗 PASS(距今 59.5/61.3/59.9min,窗 30min)。脏的正是本任务上一实例未提交的自有改动(子代理禁提交所致),非他会话在途。按「到 GREEN 才动手、禁绕过门禁」,续作在裁定前**未写这三件**。主代理 1201 裁定按自有在途件放行(写入者/时间窗/内容吻合三项依据记 implement.md Task 2 与 pitfalls);`chapter-voiceover.ts` 的 preflight 同型(静默窗 PASS 71.7min),主代理②点名后只做过一次性 `(.+)` 实跑并已 sha256 还原,终态零改动。
- Step 4(07:47-07:48):`npm run typecheck` exit 0;`npm run test:related -- frontend/lib/comfyui/h3/h3-shot-prompt.ts` **exit 1**:`Test Files 1 failed | 34 passed (35)`、`Tests 1 failed | 886 passed (887)`。唯一红=`frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.test.tsx › pushes origin for explicit project binding even with no storyboards`:`AssertionError: expected "vi.fn()" to be called with arguments: [ [], 'episode-1', [], 'project-a' ]`,实收 5 参(多一个 `[]`)。
  - 归属=**HEAD 既有存量红,与本任务无关**:①调用面第 5 参 `lastActionsRef.current.slice(-20)` 由 11-28 23:50 提交 `7d21949f6` 引入(`git log -S`),HEAD 与工作树的该调用及 `lastActionsRef` 定义(`useRef<BridgeLastAction[]>([])`)逐字一致,他会话对该组件的在途 diff 只加 P5a Remotion Studio 段、不碰此调用;②该用例在 HEAD 已存在(工作树 :151-159,HEAD :138-146),断言 4 参;③测试件与组件均不 import 本任务任何符号(仅经 `ComfyCanvasStudio.tsx`→`comfy-canvas-open-workflow.ts`→`h3-shot-prompt.ts` 被 vitest related 传递拉入);④两个独立会话在 11-30(本任务首笔改动之前)已记录同指纹红:`.trellis/tasks/11-29-shotcraft-workbench-comfyui-merge/research/p1-source-and-build-1130.md:196-198`(「断言 4 个实参,实收 5 个(多一个 `[]`);组件与测试末次同在 7d21949f6 改动,工作树干净,HEAD 既有存量红」)与 `.trellis/tasks/archive/2026-12/11-30-single-shot-ref-audio/research/ui-touchpoints-1130.md:36`(hunk 级基线对照「在本役改动不存在时同样红」)。处置=按 implement.md Task 10 Step 2/AC9 既定口径记为既有红;该件不在本任务 File Map 且他会话在途,不碰、不改。主代理 1201 复核同意此处置。
- **Task 2 终态门(08:22)**:定向 5 件(h3-shot-prompt 43/h3-dialogue-regression 243/h3-shot-video-workflow 85/chapter-voiceover 39/storyboard-table 47)`Test Files 5 passed (5)`、`Tests 457 passed (457)`、exit 0;`npm run typecheck` exit 0;`npm run test:related -- frontend/lib/comfyui/h3/h3-shot-prompt.ts` exit 1、`Test Files 1 failed | 34 passed (35)`、`Tests 1 failed | 969 passed (970)`,唯一红仍为上述 HEAD 既有「pushes origin…」,其余全绿。
- **范围说明**:本 ask 的范围=Task 0-2;主代理两次裁定回文里写了「继续 Task 3」,但本 ask 合同只到 Task 2,且本角色为「上段」(恐有下段施工员接 Task 3+),为免撞面未越界——已在结果里注明,由工作流另派。
- **空正文守卫(审读发现①,主代理裁定 A 案,已修)**:发现=共享切分 `(.*)` 让 H3 层 `赵四：`空正文行从 HEAD 的「无标签旁白→ambient」变成「角色行空正文→full→空 `<d>`」(多张嘴方向,失败方向不安全)。过程:①主代理初裁「改共享切分为 `(.+)`」→TDD 实跑:守卫红 `1 failed | 42 passed (43)`(`{ label: '赵四', text: '' }`)→改 `(.+)` 后 H3 43 绿,但选声层 HEAD 既有 2 例翻红(`2 failed | 84 passed (86)`:`restores labelled placeholder  as grounded narration` 期望「雨落码头。」实得「旁白：」;`rejects mixed placeholder ` 不再抛错;工作树 chapter-voiceover.test.ts:276-287,HEAD :203/:211)→还原(sha256 相等,4 件 289 绿)→二次上报→裁定 A(主代理自认根因:规划时没读到这 2 例占位钉子)。②落地:共享切分保持 `(.*)`,`chapter-voiceover.ts` 终态零改动(sha256 3b165da7… 与备份相等);`parseDialogueLines` 对 `split.text === ""` 返回 `{ speaker: "", text: "", narrator: true, offscreen: false }`(h3-shot-prompt.ts 无标签分支之后,一处条件+注释);守卫测试 1 例(只留 H3 级断言:三类拆行/narrator 文本空串/政策 ambient/无 `<d>`/混合镜旁白拼接不含标签字样):红 `1 failed | 42 passed (43)`(character 多出空壳角色行)→绿 `43 passed`。**AC3 既有断言改动保持 0 条**;选声层零改动。③文档同步:design.md「通道判定规则·切分」第 1 步改为实落口径 `(.*)`+偏差原因一行、接口契约注释与「用例对照」表各补一处。④`parseDialogueLines` 影响分析(改后补跑,如实记):HIGH,impacted 11,直调仅 `splitDialogueLines`,二层即已列明六消费面,无新增调用点。
- **AC3 两层逐行对拍(审读发现②,已补;续作自主补,非主代理点名)**:`h3-dialogue-regression.test.ts` 新增 describe 82 例——每行断言提示词层 `splitDialogueLines` 恰落 1 条、桶=记法映射(on_camera→character、os/vo_huawai→offscreen、narrator_bare/narrator_mood/vs_prefix→narrator)、speaker/text=共享切分的 label/text,且选声层 `parseStoryboardSpeech` 对同一行给出相同正文与标签(无标签行选声层按惯例记「旁白」)。回归锁:两层已同调共享切分,落地即绿(161→243)。)

## Task 3-5 读数(续作二段 08:26-09:31;子代理 A 施工员·中段,ask=Task 3/4/5)

### 开工前置(08:26-08:27)

- preflight:`preflight_gate.py` 对 Task 3-5 要动的 7 件(types+两组装器+两批量件+画布入口+组装器测试)全 **GREEN**(exit 0,7 件静默窗/脏态/存在性全 PASS,读数 /tmp/preflight-task345-a.log)。
- 索引:`gitnexus_freshness_check.py --strict` **exit 0**(HEAD 9eda9a1998c3)。
- 撞面:五路径脏件=他会话 ComfyCanvasStudio 两件+本任务上段在途 5 件(与 T0 同判);11-30 任务档 mtime 05:59>30min;要动文件零他会话脏。

### Task 3 读数(08:28-08:38)

- Step 1 类型:`StoryboardH3DescEn` 五字段+`StoryboardItem.h3DescEn?`(紧跟 h3AudioPolicy)入 `studio-storyboard-types.ts`;typecheck exit 0。
- Step 2 红相:`h3-desc-en.test.ts` 14 例,`Error: Cannot find module './h3-desc-en'`(模块不存在),exit 1。
- Step 3 绿:14/14,exit 0。**实现要点(同步 SHA-256 裁定,记档)**:design 的 `resolveShotH3DescEn`/派发门是同步签名,而 canonical-json `sha256Text` 是 async crypto.subtle——同步路径无法复用;实现取「本文件内同步 SHA-256 纯函数(标准 FIPS 180-4)+`h3DescEnSourceSha256` 保持 design 的 async 签名」,测试以「对同一中文源两函数输出逐字相等」跨验算法一致性(真实 CJK 内容),sourceSha256 语义=design 的 `sha256Text(JSON.stringify({videoDesc,action}))` 值。此为本任务首处偏差:哈希计算器从「直接 import sha256Text」变为「同算法同步实现+跨验钉死」,接口契约零变。
- 其余要点:`h3DescEnSourceTexts` 与组装器中文兜底口径逐字同源(`videoDesc.trim()||prompt.trim()`;`semantics?.action || [actionIn,actionOut].filter(Boolean).join(" ")`);`ensureShotH3DescEn` 错误文案「英文画面描述翻译失败:/…写入失败:/…不合规」三型;Step 4 指纹例+跨验例同跑通过。

### Task 4 读数(08:39-09:12)

- Step 1/2:gate 5 红(模块不存在)→5 绿;文案逐字(含 `(N 行)` 取 on+offscreen 总行数,design 未定死 N 的语义,记档)。
- Step 3:runtime 件落 image-workflow;typecheck 首跑红=测试件 `@/types/studio` 未转出 StoryboardH3DescEn → 改 `@/types/studio-storyboard-types` 直引(chapter-voiceover.ts:1 先例)+shotSemantics 字面量 `as StoryboardItem["shotSemantics"]`(action 非类型字段,运行时经 ShotSemanticsForH3 超集)→ exit 0。
- Step 4 红相:批测 51 例 4 红(②translate 零调用;③④⑤门未接直落引擎桩)——①放行守卫例接线前即绿(它钉的是既有保持行为,无接线后独有观测点,记档说明);既有 46 例全保持(vi.mock 只加桩)。
- Step 5 绿:51/51;接线位置=内容对账(:478-479)之后、组装之前;组装/三采段B/i2v 直落三处全换 `withEn`(:506/:551/:563)。**位置偏差记档**:implement.md Step 5 字面「字节对账之后、读首帧之前」自相矛盾(verifyStoryboardImageBytes 需已读首帧字节),按强约束取「对账之后、组装之前」;design「图片人审门之后、读首帧之前」的「读首帧之前」未逐字满足——取舍理由:字节对账失败不应白烧一次翻译调用。
- Step 6:画布测试件新建 2 例;红 2(门未接)→绿 2;接线在内容对账后、上传前,组装用 `withEn`(:206/:207)。
- **`test:related` 撞墙(09:07,升级项)**:`npm run test:related -- frontend/components/panels/comfyui/comfy-canvas/comfy-canvas-open-workflow.ts` exit 1,`Tests 7 failed | 68 passed (75)`。7 红=1 既有「pushes origin…」(Task 2 记档)+**6 新红(本接线引入的设计性红)**:ComfyCanvasStudio.test.tsx 的 5 例「单镜视频入口:上传中切换=…」+1 例「单镜入口只在绑定章节解析目标 S01」走真实入口全链——其 jsdom 环境无 `electronAPI.textCompletion`(`ai-manager.ts:102` 快速返回 `{success:false,error:"当前环境不支持模型调用"}`)→门按 D7 拒派→toast 后 return→测试 `waitFor` 等「单镜视频打开脚本」10s 超时(错误「单镜视频打开脚本未注入」)。这不是既有红(不可按 AC9 记账),而是 design 强制行为(缺英译禁派发)与其测试环境(无模型、无 h3DescEn 夹具)的冲突;修复唯一途径=给该件补 `vi.mock("@/components/panels/studio/image-workflow/h3-desc-en-runtime")` 桩(同批测既有用例的补桩待遇)——但该件是他会话在途件(+132 行未提交,11-30 P5a),不在本任务 File Map,改它=提交时裹挟其 hunks,禁动。**已 escalate 候裁**。
- Step 7:typecheck exit 0(09:12,全部本任务改动在场)。

### Task 5 读数(09:13-09:31)

- Step 1 红相:`h3-shot-video-workflow.test.ts` 新 describe 4 例→3 红(i2v/Ref2VA/multiseg 仍用中文)+1 现状守卫例绿;86 既有全保持。
- Step 2 绿:两组装器(`buildShotWorkflowFromTemplate`/`buildShotRefWorkflowFromTemplate`)与 multiseg 组装器改取 `resolveShotH3DescEn(shot)`(缺/过期回落中文;MyShot 标签恒中文 description);`ShotH3WorkflowInput.shot` 的 Pick 增 `"h3DescEn"`;132/132(89+43)。
- Step 3:`h3-shot-video-workflow.test.ts` 89/89;typecheck 09:24 首跑被他会话半截件打断(exit 2,错误清单仅 `main-workbench-chapter-contract.test.ts(42,2) TS1128`,该件 09:22 刚写、mtime 2min、非 File Map 件不碰)→09:31 复跑 **exit 0**(他会话写完,干扰自然解除);`test:related` exit 1=`Test Files 1 failed | 16 passed (17)`、`Tests 7 failed | 359 passed (366)`——与 Task 4 Step 6 同源的 7 红,其余 359 全绿。
- 补例(AC5 过期重译):`h3-desc-en.test.ts` 增「物料过期→重译 1 次+persist 1 次+落新哈希」例;终态 15/15 绿。

### Task 3-5 终态门汇总

- 定向绿:h3-desc-en 15、h3-dispatch-gate 5、h3-shot-prompt 43、h3-dialogue-regression 243、h3-shot-video-workflow 89、use-storyboard-h3-video-batch 51、comfy-canvas-open-workflow 2、chapter-voiceover 39(上段)、storyboard-table 47(上段)。
- typecheck exit 0(09:31);test:related 两腿 exit 1=同一外部冲突(6 设计性红+1 既有红),详见 Task 4 Step 6 证据与 escalate。

## Task 6-9 读数(续作三段 09:36-10:15;子代理 A 施工员·下段,ask=Task 6/7/8/9+Task 10 加注)

### 开工前置(09:36-09:45)

- 撞面:五路径脏件=他会话 ComfyCanvasStudio 两件+本任务前两段自有在途件(Task 1-5);本段 7 件目标件(h3-shot-landing.ts/.test.ts、shot-plan.ts/.test.ts、storyboard-table.ts/.test.ts、h3-shot-audio-material.test.ts)逐件核对零脏。
- preflight:`preflight_gate.py` 对 7 件全 **GREEN**(exit 0,存在性/静默窗/脏态全 PASS,读数 /tmp/preflight-task6789-a.log)。
- 基线(改动前,09:35):`cd apps && npx vitest run --config frontend/config/vite.config.ts <5 测试件>` exit 0、`Tests 105 passed (105)`——h3-shot-landing 14、shot-plan 22、remotion-shot-plan-builder 17、storyboard-table 47、h3-shot-audio-material 5。
- 索引:strict 首检 exit 1(16 件过期=他会话与本任务前段在途件;本段 7 件目标件全不在过期集);增量刷新首跑 09:33 启动后 39 分钟滞留(CPU 0.08s、日志停在前段 staging 行)→杀自进程(exit 143)→带 `timeout 420` 重跑(同方法第二次,再挂即停)——结果见文末补记。
- 影响分析(4 符号,`node .gitnexus/run.cjs impact "<符号>" --direction upstream --repo .`,读数与 /tmp/impact-*.json 一致):`landH3ShotVideo` **LOW**(直调 1=landFireArchiveH3Videos 同文件,与 T0 一致);`compileRemotionShotPlan` **LOW**(直调 1=buildRemotionShotPlans,与 T0 一致);`projectStoryboardShotCompositionProps` **UNKNOWN**(直调 0)→补文本检索:生产 2=remotion-shot-renderer.ts:161、remotion-preview-service.ts:77,测试 2 件=shot-plan.test.ts、keyframe-projection.test.ts;`buildStoryboardTableMessages` **UNKNOWN**(与 T0 同)→文本检索同 T0 读数(生产 useProductionPlanningActions.ts:18/:445+测试 4 件)。UNKNOWN 空调用集不作安全证据,消费面已列明。

### Task 6 读数(09:45-09:50)

- Step 1 红:`Tests 6 failed | 14 passed (20)`,6 条全 `TypeError: resolveLandingAudioMix is not a function`(函数不存在)。
- Step 2 绿:`Tests 20 passed (20)`、exit 0。实现逐字照 design「落账与混音规则」(audioMix!==undefined→undefined;full→narrator>0?mixed:h3-baked;否则 narrator+offscreen>0?mixed:undefined),通道计数走 `shotDialogueChannels`(单一判定源);`landH3ShotVideo` 内联表达式替换为实现注:design 字面为同一纯函数两连调,实落改单次计算存 const(纯函数等价,记档)。**既有测试用例 diff=0 行**。
- Step 3:`Test Files 2 passed (2)`、`Tests 109 passed (109)`、exit 0。既有断言安全性预查(改前 grep):消费器 Q6 例 sb-a 无 lines→通道全零、`ambient+undefined→undefined` 不变;批量直落例=张嘴行→`full→h3-baked` 不变;landFireArchive 执行器例的 sb-2(旁白行+ambient)在新规则下落 mixed,但该件既有断言只查 h3AudioPolicy/h3DurationUs、不查其 audioMix,零波及。

### Task 7 读数(09:51-10:02)

- Step 1 红:`3 failed | 40 passed (43)`——mixed+full 音量仍 0.35、`dialogueBaked` 键不存在、校验未拒非布尔;ambient 守卫例接线前后均绿(钉现状);builder 17 例未动。
- Step 2 绿:`Tests 43 passed (43)`、exit 0。实现四处:`RemotionShotPlanV1.dialogueBaked?: boolean`;`compileRemotionShotPlan` 的 `planWithoutHash`+`hashInput` 双处 `...(dialogueBaked ? { dialogueBaked: true as const } : {})`(仅 video+`h3AudioPolicy==="full"`);`projectStoryboardShotCompositionProps` 音量 `audioMix === "mixed" ? (plan.dialogueBaked ? 1 : H3_MIX_VOLUME) : 1`;`validateRemotionShotPlan` 非布尔拒(`$.dialogueBaked`)+**expectedHash 重算同步含该键**(true→`{dialogueBaked:true}` 与 compile 逐字同构;false/undefined 不进哈希——此步 design 未明写,但不加则 true 计划必被哈希门误拒,属「校验接受该键」的必然内含,记档)。
- Step 3:`npm run typecheck` exit 0;`npm run test:related -- frontend/lib/studio/remotion/shot-plan.ts` **exit 0**——`Test Files 33 passed (33)`、`Tests 382 passed (382)`(UNKNOWN 消费面 remotion-shot-renderer/remotion-preview-service/keyframe-projection 全在场全绿;前段两腿的 7 红不在本段相关集)。

### Task 8 读数(10:03-10:09)

- Step 1 红:`3 failed | 47 passed (50)`(新增 3 例=新句不在场;既有 47 例含锚句断言零改动全绿)。
- Step 2 绿:`Tests 50 passed (50)`、exit 0。`:102` 整行替换+新行紧随(带 `1201 R8(b)` 注释),两句逐字照 design :155/:159;锚句 :101 与数组顺序不动。
- Step 3(AC8):`Test Files 7 passed (7)`、`Tests 312 passed (312)`、exit 0——零 `not.toContain` 断言被新句触发,零措辞改口。

### Task 9 读数(10:10-10:12)

- 增 1 例(OS 记法 `晏燎（OS、涩）：乙。`→audioRef undefined+sourceNote 含「画外镜回退」+依赖零调用),**首跑即绿**:`Tests 6 passed (6)`、exit 0(5 既有+1 新增;既有用例零改动)=Task 2 `dialogueAudioPolicy` 收窄生效的回归锁。

### 段尾收口(10:15)

- 段级 typecheck(全部 Task 6-9 改动在场):`cd apps && npm run typecheck` **exit 0**(注:10:51 首跑 exit 254 系 cwd 被带出 apps 致 npm enoent,非代码错;apps 下复跑 exit 0)。
- Task 10 未执行(ask 明令):标题行已加注「(由工作流统一执行,见 research/rootfix-execution-report-1201.md)」,勾选框保持未勾。
- AC6/AC7/AC8/AC11 已勾(证据行见 implement.md);AC7 的 Task 4 部分为前段既有证据,本段以 batch 51 例(Step 3 回归)与 gate 5 例保持绿背书。
- 本段零禁区触碰:未写 store/、未下载模型、未建 worktree、未 git 提交、未改 ComfyUI 本体与他会话在途件(ComfyCanvasStudio 两件零接触)。

### 索引刷新收尾状态(段尾如实记)

- 首跑增量刷新(09:33 启动)实为**父壳+子 worker 双进程**:父壳零日志被误杀(exit 143,坑清单已记),子 worker(pid 48809)持锁继续算(CPU 时间 22 分钟+仍在涨,flows 计算阶段远超上段 194.7s 量级);重跑实例自动排队等锁(「Still waiting for analyze pid 48809」,420s 超时自清)。同方法已两试,按纪律不再发第三次。
- 本段收口时索引=**过期但完好**(strict exit 1,23 件过期=他会话在途+本任务全部在途件;脚本未报损坏特征)。**改前影响分析可信度不受影响**:4 符号的 impact 查询跑在本段 7 件目标件入过期集之前(目标件当时内容与索引一致),读数已落「开工前置」节。
- 终验守望已挂:worker 退出后自动跑 `gitnexus_freshness_check.py --strict`,读数落 `/tmp/freshness-final-t6789.log`(本段提交时 worker 未退,终验读数未产生;主会话 Task 10 前可先看该文件或自行复跑 strict)。
- **终验读数(已落)**:worker 48809 退出后,`python3 /Users/zhengbingjin/Project/Github/MYStudio/apps/build/scripts/gitnexus_freshness_check.py --strict`(绝对路径)= **exit 1,过期集 23→7 件,恰=本段 7 个刚编辑件**(worker 快照之后本段才动的文件,预期残留;首轮守望脚本因 cwd 被重置跑成 `apps/apps/...` 报 exit 2=路径错,非索引判定,已用绝对路径复跑定谳)。他会话在途件与本任务前段件已全部刷入索引,索引完好无损坏特征;主会话 Task 10 前一轮 37s 增量即可清零残留。

## 下段复验读数(12:35-12:37;重复派发处置,读数均为本会话亲跑)

- 处置依据:pitfalls「中段复验」同型先例——ask 重复派发已完成段,不重做(重做=在已入库工作上二次改动)、转全量复验。本段上一实例(09:36-10:15)产物已随 `9861abda6`(10:29)入库;implement.md Task 6-9 勾选+证据行、Task 10 标题加注「(由工作流统一执行,见 research/rootfix-execution-report-1201.md)」与两勾选框留空态均已在位,本会话核对后零改动即满足 ask 字面要求。
- Task 6 Step 1/2 复跑(`npx vitest run … h3-shot-landing.test.ts`):`Tests 23 passed (23)`(记档 20;+3 例实核=B 役 `c85844df6` 在本役提交后接续改写该件 181 行,本役 `resolveLandingAudioMix` describe 6 例全数保持绿,文件当前 git 干净=HEAD 态)。
- Task 6 Step 3 复跑(writeback-consumer+batch):`Test Files 2 passed (2)`、`Tests 115 passed (115)`(记档 109;batch 51→55=B 役 `c85844df6` +151 行候选流程例,非读数漂移)。
- Task 7 Step 1/2 复跑(shot-plan+builder):`Tests 43 passed (43)`(与记档逐字一致)。
- Task 7 Step 3 复跑:`npm run typecheck` exit 0;`npm run test:related -- frontend/lib/studio/remotion/shot-plan.ts` exit 0——`Test Files 33 passed (33)`、`Tests 382 passed (382)`(与记档逐字一致)。
- Task 8 复跑:`storyboard-table.test.ts` `Tests 50 passed (50)`;七套契约 `Test Files 7 passed (7)`、`Tests 312 passed (312)`(均与记档逐字一致)。
- Task 9 复跑:`h3-shot-audio-material.test.ts` `Tests 6 passed (6)`(与记档一致)。
- 结论:Task 6-9 在 HEAD 的在库状态全绿;本会话未改任何生产/测试文件,仅落本节与 pitfalls 各一条。

## 独立评审修复(dwfrun-7b5a060b 评审①第 1 轮 ⑤/⑥;13:26-13:40,读数均为本会话亲跑)

- 发现来源=独立评审 dwfrun-7b5a060b 第 1 轮 ⑤(medium):`resolveLandingAudioMix` 对「无台词」镜未保持不动,违反 prd.md R6/AC6 与 design 分档表第 4 行。成因=占位行(`无台词/无对白/—/-/无`)与空正文「标签：」在提示词层归 narrator(h3-shot-prompt.ts:148/:153),`shotDialogueChannels` 按原始行数记 narrator≥1,原公式 `narrator + offscreen > 0 ? "mixed" : undefined` 判成 mixed;实现是逐字照 design.md:212 公式落的,矛盾在 design 内部(公式 vs 表第 4 行 vs R6),按 PRD 优先判缺陷。
- 探针(仓库外 `/tmp/lane-r1-probe/probe.ts`,import 真实模块,不入库;命令 `cd apps && npx vite-node -c frontend/config/vite.config.ts /tmp/lane-r1-probe/probe.ts` exit 0)。**修前**:上列 5 个占位词→`channels.narrator:1`、narratorTexts=[占位词]、policy=ambient、**landing="mixed"**;`赵四：`/`旁白：`→narratorTexts=[""]、**landing="mixed"**;`旁白：雨声压低。`→"mixed"(正确);`""`→undefined。**修后(13:38 同命令)**:7 种占位/空正文形态全部 **landing=undefined**;`旁白：雨声压低。` 仍 "mixed";`""` 仍 undefined;`shotDialogueChannels` 对占位行仍记 narrator:1(计数口径按裁定不动)。
- 裁定:fix 需改车道白名单外的 `chapter-voiceover.ts`,子代理停手 escalate;主代理裁定「允许,按 (A) 做」——车道白名单是防并行撞面的编排手段、非任务边界;该件在本任务 File Map 内(Task 1 件),此刻无他工人改,不在「他会话禁碰」清单;(B) 改 PRD 迁就实现=移动球门,不取。
- 修法(A,纯加法):①`chapter-voiceover.ts` 只新增 `export function isEmptySpeechPlaceholder(text)`(包既有 `EMPTY_SPEECH.has(trim)`;EMPTY_SPEECH 本体、既有导出与行为零改动);②`h3-shot-landing.ts` `resolveLandingAudioMix` 改用 `splitDialogueLines` 取正文,只把「正文非空且非占位」的 narrator/offscreen 行算作有台词(谓词=isEmptySpeechPlaceholder,H3 层不另立集合),policy 判定表其余各行不变;:38/:72 两处注释同步;③design.md:212 公式句同步。`shotDialogueChannels` 本体不动(派发门/人审清单消费面零波及)。
- 先红后绿:`h3-shot-landing.test.ts` 新增 describe「resolveLandingAudioMix(1201 评审⑤:无台词镜不写 audioMix)」——占位 7 行各两例(纯函数 ambient→undefined;落账路径:`landH3ShotVideo` 后在役 audioMix 原值 undefined、候选 `meta.landingAudioMix` undefined、`buildH3VideoPromotionUpdates` 不含 audioMix 键)+「张嘴+占位行+full→h3-baked」1 例+「真旁白/画外角色声 ambient 仍 mixed」守卫 1 例;既有 23 例零改动。**红(13:34,修前)**:`Tests 15 failed | 24 passed (39)`,15 红全为「落成了 mixed」——:203 与 :213 两组 `AssertionError: expected 'mixed' to be undefined`、:220 `expected 'mixed' to be 'h3-baked'`;守卫例修前即绿;无语法/路径错。`chapter-voiceover.test.ts` 新增谓词 1 例:红 `1 failed | 39 passed (40)`,`TypeError: isEmptySpeechPlaceholder is not a function`。**绿(13:35 修后;13:38 终跑同读数)**:两件 `Test Files 2 passed (2)`、`Tests 79 passed (79)`(40+39),exit 0。
- 其余自跑:`cd apps && npm run typecheck` exit 0(13:36 与 13:38 两次);`node apps/build/scripts/arch_layer_gate.mjs` exit 0——「越层边 现势 1/基线 1/新增 0;不可达 新增 0;结论:通过(新增 0)」,h3-shot-landing.ts 与 chapter-voiceover.ts 均不在不可达集,新 import 不越层;`npm run test:related -- frontend/lib/studio/chapter-voiceover.ts frontend/lib/comfyui/h3/h3-shot-landing.ts` **exit 1**——`Test Files 5 failed | 140 passed | 10 skipped (155)`、`Tests 104 failed | 2647 passed | 31 skipped (2782)`,红项全在本车道许可清单之外(4 件 `build/scripts/campaigns/director_chapter001_*.offline.test.ts` 共 103 红,根错 `production hydration differs from snapshot`@`director_chapter001_persist_1026.test.ts:46`,系 10-26/27 存盘发布战役的离线对拍件、经传递依赖被拉入;`ComfyCanvasStudio.test.tsx` 1 红=HEAD 既有「pushes origin…」同指纹),未修未碰、未做基线回放。
- 只读核对(主代理第 5 项,不扩改):`storyboardH3DispatchIssues`(h3-dispatch-gate.ts:21-26)只读 on/offscreen,占位行归 narrator→无同类误判;`storyboard-video-review-gate.ts:79` `.on===0` 把占位镜当画外镜给全量六键清单(含「台词对位」)——同根因的轻度过含,候宿主另案;`externalNarratorSpokenText`(h3-shot-prompt.ts:96-100)对 full 镜会把占位旁白行正文拼进外挂 TTS 文本(仅畸形混合镜触发;选声层对同形态抛「混合声音包含空白或占位台词」);另见内联占位正则副本成员集与 EMPTY_SPEECH 不一致:shot-plan.ts:688、storyboard-adapter.ts:602、production.ts:128、script-precheck.ts:29/:83。
- 评审⑥(low):`ffe73b77b`(12:45)对 `storyboard-table.test.ts` 的 2 行改动=他任务 `c85844df6`(12:07)给 slice 加 `videoCandidates` 后的夹具补字段,非本任务口径所致;已在 implement.md AC3 下补归属一行。
- 零禁区触碰:未 git commit、未起停引擎、未写 store/、未碰他会话在途件;车道外仅动 `chapter-voiceover.ts`+`chapter-voiceover.test.ts`,系主代理裁定放行。
