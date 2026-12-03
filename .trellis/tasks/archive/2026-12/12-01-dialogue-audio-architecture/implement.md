# 应用台词通道与音频架构改造 Implementation Plan

**Goal:** 让应用出视频时按通道判定谁张嘴、用英译描述组装提示词、按通道自动分混音档;缺英译或通道冲突的镜在派发前被拦。

**Architecture:** 通道判定与切分规则只有一处(`chapter-voiceover.ts`),H3 提示词层只消费;英译物料是分镜行上的存盘字段,来源哈希绑定中文源;两个出视频入口共用一个判据函数(派发门)与一个运行时依赖(翻译+落字段);落账按通道分档,混音计划用 `dialogueBaked` 决定 `mixed` 档视频音量。不碰引擎图、模板、TTS 产线。

**Tech Stack:** TypeScript(前端 `apps/frontend`)、Vitest(`apps/frontend/config/vite.config.ts`)、Zustand store、`aiManager.text`(应用内文本模型)、GitNexus CLI(影响分析)。环境:macOS、Node 按 `apps/package.json`。

## Global Constraints

- 零改 ComfyUI 本体、custom_nodes、工作流模板与画布件;不改 `speakerId`/`speechUtterances` 产生逻辑与 TTS 产线;台词正文逐字不动。
- 两层只共用 `chapter-voiceover` 一个判定源,禁在 H3 层另立旁白集(`.trellis/spec/frontend/editing-audio-subtitles.md`)。
- 改任何函数前跑 `node .gitnexus/run.cjs impact "<符号>" --direction upstream --repo .`(仓库根);HIGH/CRITICAL 先在实施档记下调用面再动手;UNKNOWN 另做文本检索。
- 编辑共享真源前 `python3 apps/build/scripts/preflight_gate.py <paths>` GREEN 才动手。
- 提交按路径收自己的账:`bash apps/build/scripts/commit_gate.sh -m "<信息>" -- <pathspec>`;不开 worktree;不 `--no-verify`;并行会话的脏件不裹挟。
- 实弹一律候选制:候选不覆盖在役、不写存盘;门没建好、没自证会拦,不发车。
- **规划期预跑读数(1201,索引落后 HEAD 6 个提交,开工 T0 刷新后重跑)**:`splitDialogueLines` 风险 **HIGH**(直接调用 5、二层 4、三层 5;模块 H3/Studio/Storyboard)——返回形状保持 `character`/`narrator` 两键、只新增 `offscreen`,签名不变;`landH3ShotVideo` 图谱 LOW 但文本检索有 3 个调用点+测试;`dialogueAudioPolicy` 图谱只报 1 个直接调用,文本检索有 8 处消费(批量 3、画布直开 2、落账配对 2、音频物料路由 1)——按 UNKNOWN 对待,逐处回归。

## File Map

### Create

- `apps/frontend/lib/comfyui/h3/` 下的 `h3-desc-en.ts`:英译物料的纯函数(源文本、来源哈希、有效性、产出校验、`ensureShotH3DescEn` 依赖注入版)。
- `apps/frontend/lib/comfyui/h3/` 下的 `h3-desc-en.test.ts`:上件的用例。
- `apps/frontend/lib/comfyui/h3/` 下的 `h3-dispatch-gate.ts`:派发门判据 `storyboardH3DispatchIssues`。
- `apps/frontend/lib/comfyui/h3/` 下的 `h3-dispatch-gate.test.ts`:上件的用例。
- `apps/frontend/lib/comfyui/h3/` 下的 `h3-dialogue-regression.test.ts`:82 行回归语料用例(语料由 `research/regression-corpus.json` 转成内嵌常量)。
- `apps/frontend/components/panels/studio/image-workflow/` 下的 `h3-desc-en-runtime.ts`:生产依赖 `defaultEnsureDeps`(`aiManager.text` + `updateStoryboard`),两入口共用。
- `apps/frontend/components/panels/comfyui/comfy-canvas/` 下的 `comfy-canvas-open-workflow.test.ts`:画布直开入口的派发门用例(该入口此前无测试)。

### Modify

- `apps/frontend/lib/studio/chapter-voiceover.ts`:新增切分与通道纯函数;`parseStoryboardSpeech` 改用统一切分。
- `apps/frontend/lib/studio/chapter-voiceover.test.ts`:切分/通道用例。
- `apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts`:`splitDialogueLines` 增 `offscreen`;新增 `shotDialogueChannels`。
- `apps/frontend/lib/comfyui/h3/h3-shot-prompt.test.ts`:三类拆行用例。
- `apps/frontend/types/studio-storyboard-types.ts`:`StoryboardH3DescEn` 与 `StoryboardItem.h3DescEn?`。
- `apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.ts`:`ShotH3WorkflowInput.shot` 的 `Pick` 增 `h3DescEn`;两处提示词输入取英译。
- `apps/frontend/lib/comfyui/h3/h3-multiseg-video-workflow.ts`:同上(分段组装器的 `videoDesc`)。
- `apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts`:Task 5 Step 1 的英译组装用例(1201 评审②补登:役内漏登记,致 `9861abda6` 按路径收账时漏收,`02786756a` 补收)。
- `apps/frontend/lib/comfyui/h3/h3-shot-landing.ts`:新增 `resolveLandingAudioMix`;`landH3ShotVideo` 改用它。
- `apps/frontend/lib/comfyui/h3/h3-shot-landing.test.ts`:分档用例。
- `apps/frontend/lib/comfyui/h3/h3-shot-audio-material.test.ts`:增 1 例(画外角色声镜回退)。
- `apps/frontend/lib/studio/remotion/shot-plan.ts`:计划增 `dialogueBaked`;mixed 音量规则;校验。
- `apps/frontend/lib/studio/remotion/shot-plan.test.ts`:音量与哈希用例。
- `apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts`:派发门接线。
- `apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx`:门用例(运行时依赖走 `vi.mock`)。
- `apps/frontend/components/panels/comfyui/comfy-canvas/comfy-canvas-open-workflow.ts`:派发门接线。
- `apps/frontend/lib/studio/storyboard-table.ts`:硬约束两句。
- `apps/frontend/lib/studio/storyboard-table.test.ts`:新句断言。
- `.trellis/spec/frontend/editing-audio-subtitles.md`:「Unified narrator predicate」节补通道规则。
- `.agents/skills/h3-prompt-writing/SKILL.md`:Manying Pipeline Audio Policy 节(:50-54)同步。
- `docs/comfyui-kb/分镜H3视频产线.md`:§四补「落账自动分档」与英译门。

### Verify Only

- `apps/frontend/lib/comfyui/h3/h3-workflow-shared.ts`(逐字自检门口径不变)
- `apps/frontend/lib/comfyui/h3/h3-shot-audio-material.ts`(在途任务的路由器,经 `dialogueAudioPolicy` 自动得新口径)
- `apps/frontend/lib/studio/storyboard-tts-runner.ts`、`apps/frontend/lib/studio/chapter-auto-video.ts`、`apps/frontend/lib/studio/editing/storyboard-adapter.ts`、`apps/frontend/components/panels/studio/fixed-voice-profiles.ts`(`externalNarratorSpokenText` 消费面,签名语义不变)
- `apps/frontend/stores/studio/studio-store-continuity-helpers.ts`(来源指纹不含新字段)
- `apps/frontend/stores/studio/storyboard-slice.ts`(`updateStoryboard` 不剥新字段)
- `apps/frontend/lib/ai/ai-manager.ts`、`apps/frontend/lib/studio/remotion/canonical-json.ts`(依赖真源)

## 分层决定

`required`(父/子两级)已在父任务落定;本子任务内部不再拆——各件共同实现「派发前的装配与落账分档」这一个行为,共享同一验证周期。

---

### Task 0: 开工前置复查(只读)

**Files:** Verify: `apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts`、`apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts`

**Interfaces:** Consumes: 无。Produces: 实施档「T0 读数」一节。

- [x] Step 1: 撞面复查。(06:45 复查:两脏件 ComfyCanvasStudio.tsx/.test.tsx 属 11-30 在途、不在本任务 File Map、>30 分钟未动;11-30 prd.md mtime 05:59 差 46 分钟>30;要动文件零脏(07:40/08:02 续作复跑同判:五路径脏件=他会话 ComfyCanvasStudio 两件+本任务自有在途 5 件——上一实例 Task 1/2 的未提交改动,静默窗>30min;会话间 HEAD 前移 3 笔纯账面提交、与本任务零交集,11-30 任务档 mtime 未变)——详见实施档 T0/Step 1)
  - Run: `git status --porcelain -- apps/frontend/lib/comfyui/h3 apps/frontend/lib/studio apps/frontend/components/panels/studio/image-workflow apps/frontend/components/panels/comfyui/comfy-canvas apps/frontend/types && ls -la .trellis/tasks/archive/2026-12/11-30-single-shot-ref-audio/`
  - Expected: 上述路径零脏件;若 `11-30-single-shot-ref-audio` 的 `prd.md`/`implement.md` mtime 在 30 分钟内或有脏件,停手上报,不动。
- [x] Step 2: 索引新鲜度。(续作 07:41-07:45:`--strict` 首检 exit 1 残 3 件他会话 preload 域→按指示增量刷新 194.7s exit 0→`--strict` exit 0;HEAD 前移后 08:09 复跑仍 exit 0——实施档 T0/Step 2 续作补记)
  - Run: `python3 apps/build/scripts/gitnexus_freshness_check.py --strict`
  - Expected: exit 0;若 exit 1,按脚本提示跑增量刷新 `GITNEXUS_FTS_CJK_SEGMENTATION=bigram GITNEXUS_ATOMIC_INCREMENTAL=1 node .gitnexus/run.cjs analyze --embeddings 0 --index-only` 后复跑至 exit 0。
- [x] Step 3: 影响分析(每个要改的既有函数一条),读数记入实施档。(7 符号全跑:splitDialogueLines 消歧后 HIGH 直调 5、runStoryboardH3ShotVideoStep CRITICAL 直调 2、buildStoryboardTableMessages UNKNOWN 已补文本检索(07:44 索引刷新后复跑七符号读数一致;splitDialogueLines 消歧后 HIGH、直调 6=多本任务新增的 shotDialogueChannels),其余 LOW——逐条见实施档 T0/Step 3)
  - Run: `node .gitnexus/run.cjs impact "parseStoryboardSpeech" --direction upstream --repo . && node .gitnexus/run.cjs impact "splitDialogueLines" --direction upstream --repo . && node .gitnexus/run.cjs impact "landH3ShotVideo" --direction upstream --repo . && node .gitnexus/run.cjs impact "compileRemotionShotPlan" --direction upstream --repo . && node .gitnexus/run.cjs impact "buildStoryboardTableMessages" --direction upstream --repo . && node .gitnexus/run.cjs impact "runStoryboardH3ShotVideoStep" --direction upstream --repo . && node .gitnexus/run.cjs impact "openShotVideoWorkflowIntoCanvas" --direction upstream --repo .`
  - Expected: 每条有 `risk` 字段;HIGH/CRITICAL 的符号在实施档列出直接调用点;UNKNOWN 的用 `grep -rn --include='*.ts' --include='*.tsx' "<符号名>" apps/frontend --exclude-dir=node_modules` 补文本检索并记录。
- [x] Step 4: 改动前基线(供 AC9 对拍)。(exit 0 全绿 186 例:chapter-voiceover 21/h3-shot-prompt 36/h3-shot-landing 14/shot-plan 22/storyboard-table 47/use-storyboard-h3-video-batch 46;07:45 当前工作树复跑 6 件 210 例绿=186+Task 1 增 18+Task 2 增 6,改动前态未回退复现——实施档 T0/Step 4)
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/chapter-voiceover.test.ts frontend/lib/comfyui/h3/h3-shot-prompt.test.ts frontend/lib/comfyui/h3/h3-shot-landing.test.ts frontend/lib/studio/remotion/shot-plan.test.ts frontend/lib/studio/storyboard-table.test.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx`
  - Expected: exit 0、全绿;读完整输出,记下各文件用例数(实施档「T0 基线」)。

### Task 1: 统一切分与通道判定(纯函数)

**Files:** Modify: `apps/frontend/lib/studio/chapter-voiceover.ts`、`apps/frontend/lib/studio/chapter-voiceover.test.ts`

**Interfaces:** Produces: `splitStoryboardSpeechLine(line): { label?: string; text: string }`、`classifyDialogueChannel(label): "on" | "off"`、`isNarratorVoicedLabel(label): boolean`、`type DialogueChannel`(签名与规则见 design「接口契约」「通道判定规则」)。全仓三处标签解析位点(`apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts:122` 由 Task 2 收、`apps/frontend/lib/studio/chapter-voiceover.ts:219` 与 `:237` 由本任务收)都改用同一函数。

- [x] Step 1: 写失败测试(切分):`splitStoryboardSpeechLine("旁白：雨声压低")`→`{label:"旁白",text:"雨声压低"}`;`"赵四（凶横；音量不高却笃定，字字砸实）：想活命？"`→标签=冒号前整串;`"风停了，他想：走吧"`→`{text:整行}`;65 字标签→`{text:整行}`;`"风停了"`→`{text:"风停了"}`。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/chapter-voiceover.test.ts`
  - Expected: 新增 5 条失败,原因=函数不存在(或 `undefined is not a function`),不是语法/路径错。
  - 证据(07:03):`Tests 5 failed | 21 passed (26)`,5 条全为 `TypeError: splitStoryboardSpeechLine is not a function`(函数不存在,非语法/路径错)。
- [x] Step 2: 实现 `splitStoryboardSpeechLine`(规则见 design「通道判定规则·切分」四步;唯一偏差=冒号后允许空正文 `(.*)`,保「旁白：」占位兜底,见实施档预记)。
  - Run: 同 Step 1
  - Expected: 新增 5 条通过,其余不变。
  - 证据(07:03):`Tests 26 passed (26)`。
- [x] Step 3: 写失败测试(通道):`classifyDialogueChannel` 对 `旁白`/`旁白（平缓、贴画面）`/`V.S.（老婆子、念叨）`/`晏燎（OS、涩）`/`巫千面（震撼、转OS）`/`OS（晏燎，空洞）`/`灰役（画外、失真）`/`解说`→`"off"`;对 `赵四（冷笑）`/`郁澄心`/`BOSS（怒）`→`"on"`。
  - Run: 同 Step 1
  - Expected: 新增 11 条失败,原因=函数不存在。
  - 证据(07:04):`Tests 11 failed | 26 passed (37)`,11 条全为 `TypeError: classifyDialogueChannel is not a function`。
- [x] Step 4: 实现 `classifyDialogueChannel`。
  - Run: 同 Step 1
  - Expected: 全部通过。
  - 证据(07:04):`Tests 37 passed (37)`。
- [x] Step 5: `parseStoryboardSpeech`(:219)与 `assertStoryboardSpeech` 的内联标签正则(:237)都改用 `splitStoryboardSpeechLine`(续行、空台词判定与身份校验一字不动);同时实现 `isNarratorVoicedLabel`(design「接口契约」)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/chapter-voiceover.test.ts frontend/lib/studio/storyboard-table.test.ts`
  - Expected: 全绿;若有既有断言因「括注内含句读」口径变化而红,逐条在实施档记下原断言与新口径,只改该断言的输入(不改期望语义)。
  - 证据(07:05):`Test Files 2 passed (2)`、`Tests 86 passed (86)`;**既有断言改动=0 条**(预算 ≤3,AC3 记账)。
- [x] Step 5a: 回归校验路径:`assertStoryboardSpeech` 对「`旁白（平缓、贴画面）` 行 + `speakerId:"narrator"` + `speechSpeakerFallback:"narrator"`」不抛错(库内 1,410 镜的形态);对「`晏燎（OS、涩）` 行 + `speakerId:"character:…"`」不抛错。各写一例。
  - Run: 同 Step 5
  - Expected: 通过。
  - 证据:两例在同跑 86 例内通过。
- [x] Step 6: 类型检查。
  - Run: `cd apps && npm run typecheck`
  - Expected: exit 0。
  - 证据(07:05):`tsc --noEmit -p frontend/config/tsconfig.json` exit 0。

### Task 2: 提示词层三类拆行与政策

**Files:** Modify: `apps/frontend/lib/comfyui/h3/h3-shot-prompt.ts`、`apps/frontend/lib/comfyui/h3/h3-shot-prompt.test.ts`;Create: `apps/frontend/lib/comfyui/h3/` 下的 `h3-dialogue-regression.test.ts`

**Interfaces:** Consumes: Task 1 两函数。Produces: `SplitDialogueLines { character, offscreen, narrator }`、`shotDialogueChannels(lines)`。

- 放行依据(主代理 1201 裁定,续作段;preflight 脏态 RED 判为自有在途件放行,禁 `--force`):①写入者=本任务上一实例(Task 1/2 施工员),非他会话;②时间窗=三件 mtime 07:06-07:08,早于续作接手 07:37,静默窗 PASS(08:07 跑时距今 59.5/61.3/59.9min,窗 30min);③内容=`git diff` 与 design「接口契约」「通道判定规则」逐字吻合(实施档 Task 2「接手状态」)。

- [x] Step 1: 写失败测试:`splitDialogueLines("旁白：甲\n晏燎（OS、涩）：乙\n赵四（冷笑）：丙")`→`character=[赵四:丙]`、`offscreen=[晏燎（OS、涩）:乙]`、`narrator=[旁白:甲]`;`dialogueAudioPolicy("晏燎（OS、涩）：乙")`→`"ambient"`;`dialogueAudioPolicy("旁白（平叙沉郁）：乙")`→`"ambient"`;`externalNarratorSpokenText` 对 full 镜仍只取 `narrator` 行;`shotDialogueChannels` 三个计数正确。
  - 证据(08:15 红相回放,主代理批准;测试件系上一实例 07:06 所写、红相此前无人跑过):把 `h3-shot-prompt.ts` 临时换回 HEAD 版跑本命令 → `Tests 6 failed | 36 passed (42)`,6 条全为新增例,原因=character 多出 OS 行、`dialogueAudioPolicy` 两例 `expected 'full' to be 'ambient'`、`externalNarratorSpokenText` `expected '' to be '全文'`、`shotDialogueChannels is not a function`、`<d>` 含画外正文「乙」(全为目标行为缺失);还原后三件 sha256 与备份相等、`git diff --stat` 前后一致。绿态:07:46 `42 passed`;另加空正文守卫 1 例(红 `1 failed | 42 passed`→绿),终态 08:22 `43 passed`。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-prompt.test.ts`
  - Expected: 新增 6 条失败,原因=`offscreen` 键不存在 / 政策返回 `full`。
- [x] Step 2: 把语料转成内嵌常量(一次性,脚本落 `/tmp`,不入库):读 `.trellis/tasks/12-01-dialogue-audio-architecture/research/regression-corpus.json`,输出 `apps/frontend/lib/comfyui/h3/` 下的 `h3-dialogue-regression.test.ts`,内容=`export const CORPUS = [...] as const;`(82 行,字段 notation/label/text)+ 一个 `describe`,对每行断言:通道=`notation === "on_camera" ? "on" : "off"`;并且对每个 `shotId` 组装的镜,若 `notation !== "on_camera"` 则该行正文不出现在 `buildShotH3Prompt` 产物的 `<d>` 块里。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-dialogue-regression.test.ts`
  - Expected: 82 行中画外/旁白类行失败(原因=`offscreen` 不存在或政策仍 full),张嘴类通过。
  - 证据(08:15 红相回放):HEAD 版实现下 `Tests 40 failed | 121 passed (161)`——0 例通道判定失败,40 例全是「画外/旁白类行进了 `<d>`」(os/vs_prefix/vo_huawai/narrator_mood 各 10 镜),张嘴类全过;语料对账 `regression-corpus.json` 22+60=82 行=内嵌 CORPUS 82 条。绿态:07:46 `161 passed`(82 通道例+79 镜组装例);08:21 加 AC3 两层逐行对拍 82 例后 `243 passed`。
- [x] Step 3: 实现:`parseDialogueLines` 改用 `splitStoryboardSpeechLine`+`classifyDialogueChannel`;`splitDialogueLines` 返回三类;新增 `shotDialogueChannels`。`renderDialogue`、`dialogueAudioPolicy`、`extractPlannedDialogueTexts`、`externalNarratorSpokenText` 函数体不动。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-prompt.test.ts frontend/lib/comfyui/h3/h3-dialogue-regression.test.ts frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts`
  - Expected: 全部通过(分段组装器的用例在前两件里)。若 `h3-shot-prompt.test.ts` 里有既有用例以 `角色名（画外音）` 之类标签期望「角色行」,逐条记入实施档并改期望(这是本任务的修复目标),总数不超过 3 条(AC3)。
  - 证据:07:46 本命令 `3 files passed`、`Tests 288 passed (288)`(42+161+85);**既有断言改动=0 条**(测试件 diff 只增行,无「角色名（画外音）期望角色行」类既有用例)。续作补一处实现:`parseDialogueLines` 对空正文「标签：」判无标签(主代理裁定 A 案,narrator 文本取空串、政策 ambient;共享切分保持 `(.*)`,选声层零改动),守卫 1 例红→绿;`renderDialogue`/`dialogueAudioPolicy`/`extractPlannedDialogueTexts`/`externalNarratorSpokenText` 四函数体零 diff。08:22 终态定向 5 件(含 chapter-voiceover 39/storyboard-table 47)`457 passed (457)`。design.md 切分第 1 步已同步为实落口径。
- [x] Step 4: 类型检查与相关测试。(证据行见下;`test:related` exit 1 的唯一红为 HEAD 既有存量红,主代理 1201 同意按 AC9 口径记档勾选,不碰该件)
  - Run: `cd apps && npm run typecheck && npm run test:related -- frontend/lib/comfyui/h3/h3-shot-prompt.ts`
  - Expected: 均 exit 0;`test:related` 列出的相关测试全绿。
  - 证据(08:22,命令 `cd apps && npm run typecheck && npm run test:related -- frontend/lib/comfyui/h3/h3-shot-prompt.ts`):`npm run typecheck` **exit 0**;`npm run test:related -- frontend/lib/comfyui/h3/h3-shot-prompt.ts` **exit 1**,`Test Files 1 failed | 34 passed (35)`、`Tests 1 failed | 969 passed (970)`。唯一红=`frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.test.tsx › pushes origin for explicit project binding even with no storyboards`,指纹=`AssertionError: expected "vi.fn()" to be called with arguments: [ [], 'episode-1', [], 'project-a' ]`(断言 4 参、实收 5 参,多一个 `[]`);引入提交=`7d21949f6`(11-28 23:50,给 push 加第 5 参 `lastActionsRef.current.slice(-20)`,已提交用例未同步)。归属=HEAD 既有存量红、与本任务无关:该件不在本任务 File Map、不 import 本任务任何符号(仅经 `comfy-canvas-open-workflow.ts`→`h3-shot-prompt.ts` 被 vitest related 传递拉入);本任务首笔改动前已有两档同指纹记录(`.trellis/tasks/11-29-shotcraft-workbench-comfyui-merge/research/p1-source-and-build-1130.md:196-198`、`.trellis/tasks/archive/2026-12/11-30-single-shot-ref-audio/research/ui-touchpoints-1130.md:36`)。其余 969 例全绿。

### Task 3: 英译物料类型与纯函数

**Files:** Modify: `apps/frontend/types/studio-storyboard-types.ts`;Create: `apps/frontend/lib/comfyui/h3/` 下的 `h3-desc-en.ts`、`h3-desc-en.test.ts`

**Interfaces:** Produces: `StoryboardH3DescEn`、`StoryboardItem.h3DescEn?`、`h3DescEnSourceTexts`、`h3DescEnSourceSha256`、`resolveShotH3DescEn`、`hasCjk`、`H3_DESC_EN_SYSTEM_PROMPT`、`parseH3DescEnOutput`、`EnsureShotH3DescEnDeps`、`ensureShotH3DescEn`。

- [x] Step 1: 类型定义(见 design「接口契约·类型」)。
  - Run: `cd apps && npm run typecheck`
  - Expected: exit 0。
  - 证据(08:33):`tsc --noEmit -p frontend/config/tsconfig.json` exit 0;`StoryboardH3DescEn` 五字段+`StoryboardItem.h3DescEn?`(紧跟 h3AudioPolicy 之后)落 `studio-storyboard-types.ts`。
- [x] Step 2: 写失败测试:`h3-desc-en.test.ts`——①`resolveShotH3DescEn`:哈希匹配→返回物料;中文改一字→`undefined`;`h3DescEn` 缺→`undefined`。②`parseH3DescEnOutput`:合法 JSON→对象;非 JSON/`videoDesc` 空/含中文→抛错且文案含「英文画面描述翻译产出不合规」。③`ensureShotH3DescEn`:有效物料→不调 `translate`;缺失→`translate` 调 1 次、`persist` 调 1 次、返回带 `h3DescEn` 且 `origin:"auto"`;`translate` 抛错→向上抛且 `persist` 零调用。④`videoDesc` 为空时源回退 `prompt`;`shotSemantics.action` 为空时 `action = [actionIn, actionOut].join(" ")`,两者皆空=空串。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-desc-en.test.ts`
  - Expected: 新增用例失败,原因=模块不存在。
  - 证据(08:36):exit 1,`Error: Cannot find module './h3-desc-en'`(模块不存在,非语法/路径错)。
- [x] Step 3: 实现 `h3-desc-en.ts`(签名与提示词逐字见 design;`sha256Text` 取自 `apps/frontend/lib/studio/remotion/canonical-json.ts`)。
  - Run: 同 Step 2
  - Expected: 全部通过。
  - 证据(08:38):`Test Files 1 passed (1)`、`Tests 14 passed (14)`、exit 0。
- [x] Step 4: 指纹不变的证明用例(写进同文件):构造带 `lines/videoDesc/shotSemantics` 的分镜,算 `storyboardSourceFingerprint`,再 `{...shot, h3DescEn}` 再算,两次相等。
  - Run: 同 Step 2
  - Expected: 通过(AC4)。
  - 证据:AC4 指纹例在同跑 14 例内通过;另加「sync SHA-256 与 canonical-json `sha256Text` 对同一中文源逐字相等」跨验例(SHA-256 算法一致性侧证)。

### Task 4: 派发门与两入口接线

**Files:** Create: `apps/frontend/lib/comfyui/h3/` 下的 `h3-dispatch-gate.ts`、`h3-dispatch-gate.test.ts`;`apps/frontend/components/panels/studio/image-workflow/` 下的 `h3-desc-en-runtime.ts`;Modify: `apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts`、`use-storyboard-h3-video-batch.test.tsx`、`apps/frontend/components/panels/comfyui/comfy-canvas/comfy-canvas-open-workflow.ts`

**Interfaces:** Consumes: Task 2 `shotDialogueChannels`、Task 3 `ensureShotH3DescEn`/`resolveShotH3DescEn`。Produces: `storyboardH3DispatchIssues(shot): string[]`、`defaultEnsureDeps(): EnsureShotH3DescEnDeps`。

- [x] Step 1: 写失败测试(`h3-dispatch-gate.test.ts`):张嘴+画外角色声→issue 含「拆」;只有张嘴+旁白→无 issue;物料缺失→issue 含「英文画面描述」;物料过期→issue;物料有效→空数组。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-dispatch-gate.test.ts`
  - Expected: 失败,原因=模块不存在。
  - 证据(08:44):exit 1,`Error: Cannot find module './h3-dispatch-gate'`(模块不存在)。
- [x] Step 2: 实现 `h3-dispatch-gate.ts`(两条判据、错误文案逐字见 design)。
  - Run: 同 Step 1
  - Expected: 全部通过。
  - 证据(08:46):`Test Files 1 passed (1)`、`Tests 5 passed (5)`、exit 0。
- [x] Step 3: 写运行时依赖文件 `h3-desc-en-runtime.ts`:`defaultEnsureDeps()` 返回 `{ translate, persist }`(`translate` 走 `aiManager.text`,`!result.success || !result.text` 抛 `英文画面描述翻译失败:<result.error 或空响应>`;`persist` 走 `useStudioStore.getState().updateStoryboard`)。
  - Run: `cd apps && npm run typecheck`
  - Expected: exit 0。
  - 证据(08:55):exit 0(首跑 08:52 exit 2=测试件 import 路径误用 `@/types/studio` 未转出新接口,改 `@/types/studio-storyboard-types`(chapter-voiceover.ts:1 同款先例)+测试件 shotSemantics 字面量加断言转换后绿)。
- [x] Step 4: 写失败测试(批量入口,`vi.mock("@/components/panels/studio/image-workflow/h3-desc-en-runtime")` 注入桩):①物料有效→`persist` 零调用、`/comfy/execute` 被调(提示词是否已用英文由 Task 5 的组装器用例验,此处不断言提示词文本);②物料缺失且桩 `translate` 成功→`persist` 调 1 次后派发;③桩 `translate` 抛错→`/comfy/execute` 零调用、错误文案含「英文画面描述」;④张嘴+画外角色声镜→零引擎调用、文案含「拆」;⑤桩 `persist` 抛错→`/comfy/execute` 零调用、文案含「英文画面描述写入失败」。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx`
  - Expected: 新增 5 条失败,原因=模块不存在/门未接。
  - 证据(08:59):`51 tests | 4 failed`——②③④⑤红(②=translate 零调用,③④⑤=门未接流程直落引擎桩 `Cannot destructure property 'jobId'`);①放行守卫例接线前即绿(它钉的是「有效物料不拦」的既有保持行为,无接线后独有观测点);既有 46 例全保持。
- [x] Step 5: 接线 `runStoryboardH3ShotVideoStep`(位置:图片人审门与首帧字节对账之后、读首帧之前;后续组装与直落 `policy` 用 `withEn`)。
  - Run: 同 Step 4
  - Expected: 全部通过(既有用例需补 `vi.mock` 桩,使物料恒有效——只加桩,不改既有断言)。
  - 证据(09:01):`Test Files 1 passed (1)`、`Tests 51 passed (51)`、exit 0(46 既有+5 新)。接线位置:内容对账(use-storyboard-h3-video-batch.ts:478-479)之后、组装之前;组装 :506、三采段B 直落 :551、i2v 直落 :563 全用 `withEn`。位置注记:implement.md 字面「字节对账之后、读首帧之前」自相矛盾(对账需已读首帧字节),按强约束取「对账之后、组装之前」;design 的「读首帧之前」未逐字满足,已在实施档记偏差。
- [x] Step 6: 画布直开入口今天没有测试(全仓检索 `openShotVideoWorkflowIntoCanvas` 零测试件)——新建 `apps/frontend/components/panels/comfyui/comfy-canvas/` 下的 `comfy-canvas-open-workflow.test.ts`:先写失败测试(物料缺失且运行时桩抛错→`toast.error` 文案含「英文画面描述」、`uploadBridgeReference` 零调用;张嘴+画外角色声镜→文案含「拆」),再接线(同位置;issue 非空走既有 `toast.error(issue); return;`;组装用 `withEn`)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/comfyui/comfy-canvas/comfy-canvas-open-workflow.test.ts && npm run test:related -- frontend/components/panels/comfyui/comfy-canvas/comfy-canvas-open-workflow.ts`
  - Expected: 接线前新增 2 条失败(原因=门未接,上传被调用);接线后全部通过,`test:related` exit 0。
  - 证据:红(09:05)2 条失败(`toast.error` 未被以「英文画面描述」/「拆」调用=门未接);接线后(09:07)`Tests 2 passed (2)`、exit 0。**`test:related` exit 1**:`Test Files 1 failed | 5 passed (6)`、`Tests 7 failed | 68 passed (75)`——其中 1 红=HEAD 既有「pushes origin…」(Task 2 已记档);**另 6 红为本接线引入的设计性红**(主代理 1201 裁定 B+ 记账放行):ComfyCanvasStudio.test.tsx(他会话在途件,不在 File Map)5 例「单镜视频入口:上传中切换=…」+1 例「单镜入口只在绑定章节解析目标 S01」走真实入口全链,其 jsdom 环境无 electronAPI.textCompletion(ai-manager.ts:102 快速返回 success:false)→门按 D7 拒派→toast 后 return→测试等「单镜视频打开脚本」10s 超时;修复=测试补桩 `vi.mock("@/components/panels/studio/image-workflow/h3-desc-en-runtime")`,由主会话在全量质量门前处置,本役禁改该件、禁列提交清单、禁削 D7;两腿除这 7 例外其余全绿,AC9 对拍时 6 例逐条列「本役引入」清单、不混「既有红」。
- [x] Step 7: 类型检查。
  - Run: `cd apps && npm run typecheck`
  - Expected: exit 0。
  - 证据(09:12):exit 0(全部本任务改动在场的时点)。

### Task 5: 组装器读取英译

**Files:** Modify: `apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.ts`、`apps/frontend/lib/comfyui/h3/h3-multiseg-video-workflow.ts`、`apps/frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts`(Task 5 Step 1 用例;1201 评审②补登)

**Interfaces:** Consumes: `resolveShotH3DescEn`。Produces: 提示词描述段取 `h3DescEn`(有效时)。

- [x] Step 1: 写失败测试(`h3-shot-video-workflow.test.ts`):同一镜两次组装——`h3DescEn` 缺→提示词含中文 `videoDesc`;`h3DescEn` 有效→提示词含英文、不含该中文描述;`MyShot` 的 `description` 两次都是中文。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts`
  - Expected: 新增用例失败,原因=仍用中文。
  - 证据(09:17):`Tests 3 failed | 86 passed (89)`——3 例红(i2v/Ref2VA/multiseg 提示词 `expected … to contain 'A stone bridge in the rainy night'`,multiseg 实得「段1:5.167秒\n[Shot 1] 雨夜中的石桥 …」=仍用中文);缺物料现状例绿(守卫)。
- [x] Step 2: 两处组装(`buildShotWorkflowFromTemplate`、`buildShotRefWorkflowFromTemplate`)与 multiseg 组装器改取英译(design「组装器」条)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts frontend/lib/comfyui/h3/h3-shot-prompt.test.ts`
  - Expected: 全部通过。
  - 证据(09:20):`Test Files 2 passed (2)`、`Tests 132 passed (132)`(89+43)、exit 0。
- [x] Step 3: 类型检查与相关测试。
  - Run: `cd apps && npm run typecheck && npm run test:related -- frontend/lib/comfyui/h3/h3-shot-video-workflow.ts`
  - Expected: exit 0。
  - 证据:`npx vitest run …h3-shot-video-workflow.test.ts` 复跑 `Tests 89 passed (89)`、exit 0(helper 类型修复后)。`npm run typecheck`:09:24 首跑曾被他会话半截件打断(exit 2,错误清单仅 `main-workbench-chapter-contract.test.ts(42,2) TS1128`,他会话 09:22 刚写、非 File Map 件不碰);09:31 复跑 **exit 0**(干扰解除,全部本任务改动在场)。**`test:related` exit 1**:`Test Files 1 failed | 16 passed (17)`、`Tests 7 failed | 359 passed (366)`——7 红与 Task 4 Step 6 同源(1 既有「pushes origin…」+6 设计性红,主代理裁定 B+ 记账、补桩由主会话全量门前处置,详见该步证据),其余 359 全绿。

### Task 6: 落账按通道分档

**Files:** Modify: `apps/frontend/lib/comfyui/h3/h3-shot-landing.ts`、`apps/frontend/lib/comfyui/h3/h3-shot-landing.test.ts`

**Interfaces:** Consumes: Task 2 `shotDialogueChannels`。Produces: `resolveLandingAudioMix(storyboard, policy)`。

- [x] Step 1: 写失败测试:只有张嘴行+full→`h3-baked`;只有旁白行+ambient→`mixed`;只有画外角色声行+ambient→`mixed`;张嘴+旁白+full→`mixed`;无台词+ambient→`undefined`;已设 `tts-stack`→`undefined` 且落账后仍为 `tts-stack`。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-landing.test.ts`
  - Expected: 新增 6 条失败(原因=函数不存在或落账后 `audioMix` 仍 undefined)。
  - 证据(09:47):`20 tests | 6 failed`,6 条全为 `TypeError: resolveLandingAudioMix is not a function`(函数不存在,目标行为缺失);既有 14 例全绿。
- [x] Step 2: 实现 `resolveLandingAudioMix` 并替换 `landH3ShotVideo` 的自动 `h3-baked` 表达式。
  - Run: 同 Step 1
  - Expected: 全部通过;既有 `h3-shot-landing.test.ts` 用例不改。
  - 证据(09:49):`Test Files 1 passed (1)`、`Tests 20 passed (20)`、exit 0。实现按 design 逐字(audioMix!==undefined→undefined;full→narrator>0?mixed:h3-baked;否则 narrator+offscreen>0?mixed:undefined),通道计数走 `shotDialogueChannels`(单一判定源);`landH3ShotVideo` 的内联表达式换成 `resolveLandingAudioMix(storyboard, input.policy)` 单次计算(设计字面为两连调,纯函数等价,记档);**既有测试用例 diff=0 行**(只新增 describe)。
- [x] Step 3: 三条落账路的回归。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.test.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx`
  - Expected: 全绿。
  - 证据(09:50):`Test Files 2 passed (2)`、`Tests 109 passed (109)`、exit 0(消费器 Q6 三例含 `ambient+undefined→undefined` 与批量直落 `full→h3-baked` 既有断言全保持——夹具 sb-a 无 lines/张嘴行,通道计数全零或纯张嘴,新规则下语义不变)。

### Task 7: 混音计划 dialogueBaked

**Files:** Modify: `apps/frontend/lib/studio/remotion/shot-plan.ts`、`apps/frontend/lib/studio/remotion/shot-plan.test.ts`

**Interfaces:** Produces: `RemotionShotPlanV1.dialogueBaked?: boolean`。

- [x] Step 1: 写失败测试:视频镜 `audioMix:"mixed"` 且分镜 `h3AudioPolicy:"full"`→投影的视频音量 1、`muted:false`、voice 音频夹在场;`h3AudioPolicy:"ambient"`→音量 `H3_MIX_VOLUME`;`compileRemotionShotPlan` 仅在 video+full 时写 `dialogueBaked:true`;校验接受该键。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/remotion/shot-plan.test.ts frontend/lib/studio/remotion/remotion-shot-plan-builder.test.ts`
  - Expected: 新增用例失败,原因=音量仍 0.35 / 键不存在。
  - 证据(09:57):`3 failed | 40 passed (43)`——①mixed+full 音量仍 0.35(`expected {…} to match object { muted: false, volume: 1 }` 实得 0.35);②`dialogueBaked` 键不存在(`expected undefined to be true`);③校验未拒非布尔(`expected true to be false`);全为目标行为缺失。第 4 例(ambient→H3_MIX_VOLUME)为现状守卫,接线前后均绿;builder 17 例未动。
- [x] Step 2: 实现(写键、进 `hashInput`、音量规则、校验)。
  - Run: 同 Step 1
  - Expected: 全部通过。
  - 证据(10:00):`Test Files 2 passed (2)`、`Tests 43 passed (43)`、exit 0。实现四处:`RemotionShotPlanV1.dialogueBaked?: boolean`(:60-62 注释);`compileRemotionShotPlan` 的 `planWithoutHash`+`hashInput` 双处写 `...(dialogueBaked ? { dialogueBaked: true as const } : {})`(键只进哈希输入,`chapterRevision`/`sourceSnapshotHash` 本就不进哈希,口径不变);`projectStoryboardShotCompositionProps` 音量 `audioMix === "mixed" ? (plan.dialogueBaked ? 1 : H3_MIX_VOLUME) : 1`;`validateRemotionShotPlan` 非布尔拒(`$.dialogueBaked`)+expectedHash 重算含该键(true→`{dialogueBaked:true}` 与 compile 逐字同构;false/undefined 不进哈希)。既有 39 例零改动。
- [x] Step 3: 类型检查与相关测试。
  - Run: `cd apps && npm run typecheck && npm run test:related -- frontend/lib/studio/remotion/shot-plan.ts`
  - Expected: exit 0。
  - 证据(10:02):`npm run typecheck` **exit 0**;`npm run test:related -- frontend/lib/studio/remotion/shot-plan.ts` **exit 0**——`Test Files 33 passed (33)`、`Tests 382 passed (382)`(UNKNOWN 消费面 remotion-shot-renderer/remotion-preview-service/keyframe-projection 全在场全绿)。

### Task 8: 分镜生成硬约束

**Files:** Modify: `apps/frontend/lib/studio/storyboard-table.ts`、`apps/frontend/lib/studio/storyboard-table.test.ts`

**Interfaces:** Produces: `voiceoverGuard` 新文案两句(逐字见 design「分镜生成硬约束」)。

- [x] Step 1: 写失败测试:`messages.system` 含「通道记法照剧本原文逐字照录」与「禁止把 OS/画外行写成不带标记」与「画面文字铁律(1201)」;锚句「分镜配音硬约束」仍在且位于 `manualContext` 之后(既有断言不动)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/storyboard-table.test.ts`
  - Expected: 新增 3 条失败,原因=新句不在场。
  - 证据(10:06):`3 failed | 47 passed (50)`——新增 3 例全红(新句不在场),既有 47 例含锚句断言全绿(零改动)。
- [x] Step 2: 替换 `storyboard-table.ts:102` 并新增一行。
  - Run: 同 Step 1
  - Expected: 全部通过。
  - 证据(10:07):`Test Files 1 passed (1)`、`Tests 50 passed (50)`、exit 0。两句逐字照 design(:155/:159);锚句 :101 与其余各行未动,数组顺序=原句替换+新句紧随(新增行带 `1201 R8(b)` 注释)。
- [x] Step 3: 手册与契约七套(AC8)。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/studio/manuals.test.ts frontend/lib/studio/daojie-manual-contract.test.ts frontend/lib/studio/manual-alignment-contract.test.ts frontend/lib/studio/storyboard-table.test.ts frontend/lib/studio/daojie-generation-audit.test.ts frontend/components/panels/studio/daojie-writeback.test.tsx frontend/components/panels/studio/useProductionPlanningActions.test.tsx`
  - Expected: 全绿;若有 `not.toContain` 类断言因新句触发,逐条记入实施档并按手册契约指南处置(改新句措辞,不删断言)。
  - 证据(10:09):`Test Files 7 passed (7)`、`Tests 312 passed (312)`、exit 0——零 `not.toContain` 断言被新句触发,零措辞改口。

### Task 9: 在途任务路由回归

**Files:** Modify: `apps/frontend/lib/comfyui/h3/h3-shot-audio-material.test.ts`(只增用例)

- [x] Step 1: 增一例:`lines="晏燎（OS、涩）：乙"` 的镜→`resolveShotAudioRefMaterial` 返回 `audioRef` 为 undefined、`sourceNote` 含「画外镜回退」。
  - Run: `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-audio-material.test.ts`
  - Expected: 通过(AC11);若失败,说明 Task 2 的 `dialogueAudioPolicy` 未收窄,回 Task 2。
  - 证据(10:12):`Test Files 1 passed (1)`、`Tests 6 passed (6)`、exit 0(5 既有+1 新增 OS 记法例)——首跑即绿,`dialogueAudioPolicy` 对 OS 记法已收窄(ambient→画外镜回退),指纹/读档依赖零调用断言同过;**既有用例零改动**(只增 it 块)。

### Task 10: 全量门(由工作流统一执行,见 research/rootfix-execution-report-1201.md)

- [ ] Step 1: 卫生与类型。
  - Run: `cd apps && npm run typecheck && npm run lint`
  - Expected: 均 exit 0。
- [ ] Step 2: 全量。
  - Run: `cd apps && npm run test:all; echo "exit=$?"`
  - Expected: `exit=0` 且 `apps/output/automation/quality-gate-report.json` 的 `ok` 为 `true`。若有红项:逐条用 `git stash` 外的只读方式对拍改动前基线(Task 0 Step 4 与各 Task 的定向跑),只认「与改动前逐字一致」的既有红,逐条写入实施档;不满足即回对应 Task 修。

### Task 11: 实弹(候选制,零碰在役)

**Files:** Verify only;产物落 `IP/MA/three-artifacts/` 下本任务目录(不写 `store/`)。

- [ ] Step 1: 定三支的输入(design「实弹方案」):S12 图+S12 台词行(仅旁白)、S10 图+S10 台词行(张嘴)、S08 图+测试专用台词行(`独孤剑尘（OS、低哑）：`+S08 原句,只在 runner 内存对象里,不写存盘)。
  - Run: 只读查询(脚本落 `/tmp`):从存盘分片读三镜的 `mediaRef.path`、`imageReview.status`、`lines`、`videoDesc`、`shotSemantics`、`durationTarget`,打印。
  - Expected: 三镜 `imageReview.status` 均为 `approved`;S12 行以 `旁白：` 开头;S10 行为张嘴记法。
- [ ] Step 2: 写一次性离线 runner(落 `.zcode/workflow-drafts/`,复用 f-h3-video-batch 范式;输入=Step 1 的三镜只读数据+第三支的测试台词行;经 `ensureShotH3DescEn` 真模型翻译一次(runner 注入的 `persist`=写文件,不走 `updateStoryboard`),译文落 `IP/MA/three-artifacts/` 下本任务目录的 `h3-desc-en.json`,**不写存盘**;输出=三份最终提示词全文到同目录 `prompts/S12.txt`、`prompts/S10.txt`、`prompts/S08-os.txt`)。
  - Run: runner 的组装段(不发车),然后 `ls` 上述目录。
  - Expected: 三份提示词文件在盘;S12/S08-os 两份含「No dialogue in this clip; the characters' lips stay closed.」且无 `<d>`;S10 一份含 `<d>[Chinese]`;三份描述段无中文(人名拼音除外);`store/studio-workflow/` 的 `manifest.json` 哈希前后相同。
- [ ] Step 3: 引擎直投(先读引擎家 `manifest.json`/`bridge_url` 定端口,禁按记忆端口探——SRC-18),段A→`/free`→段B,种子 42,候选落本任务目录。
  - Run: runner 发车+守望(守望盯的日志=本轮产物——SRC-17③)。
  - Expected: 三支候选在盘,实物帧数=`snapH3LengthFrames(durationTarget)`(ffprobe 读 `nb_frames`)。
- [ ] Step 4: 机器门(一次性门脚本落本任务目录,f14 范式):每支候选按时长的 8%/24%/40%/56%/72%/90% 六个时点各抽 1 帧(缩到宽 960 存 `frames/`);①③十二帧逐帧核无人张嘴,②六帧至少两帧有口型动作;whisper(本机已有模型,零下载)转写三支,结果落 `asr.json`,逐支核不含各自中文描述的原词。
  - Run: 门脚本,读完整输出。
  - Expected: 三支全过并打印逐项读数;任一不过=留候选、记录、不提升。
- [ ] Step 5: 证据落 `research/ac10-livefire.md`:三镜信息、提示词全文、帧数、抽帧图路径、转写结果、GPU 账。
  - Expected: 档在;候选未覆盖任何在役文件(`git status` 不含 `apps/` 改动以外的存盘路径;`store/` 零写入)。

### Task 12: 规范回写与收尾

**Files:** Modify: `.trellis/spec/frontend/editing-audio-subtitles.md`、`.agents/skills/h3-prompt-writing/SKILL.md`、`docs/comfyui-kb/分镜H3视频产线.md`

- [ ] Step 1: spec「Unified narrator predicate」节追加一段:通道判定源=`classifyDialogueChannel`,口型只跟通道、声线仍归选声层;列六类记法表。
  - Run: `grep -c "classifyDialogueChannel" .trellis/spec/frontend/editing-audio-subtitles.md`
  - Expected: ≥1。
- [ ] Step 2: SKILL 的 Manying Pipeline Audio Policy 节(:50-54)同步新口径(三类拆行、英译物料、派发门);产线文档 §四补「落账自动分档表」与「缺英译禁派发」。
  - Run: `grep -c "h3DescEn" .agents/skills/h3-prompt-writing/SKILL.md docs/comfyui-kb/分镜H3视频产线.md`
  - Expected: 两文件各 ≥1。
- [ ] Step 3: 错题集:若实施中踩新坑,按四要素追加到 `docs/错题集/`;无新坑则在实施档写「无新增」。
- [ ] Step 4: VERIFICATION REPORT(六门+Overall+Target)落 `research/verification-report.md`;Target Acceptance=装机打包后同三镜复验,未打包前写 NOT PERFORMED。
- [ ] Step 5: 提交(路径限定,一步完成暂存与提交)。
  - Run: `bash apps/build/scripts/commit_gate.sh -m "feat(台词通道与音频架构): 通道判定单一真源+描述英译落字段+落账按通道分档(12-01-dialogue-audio-architecture)" -- <本任务 File Map 的 Modify/Create 逐件路径>`
  - Expected: 双向对账绿;`git show HEAD --stat` 件数=File Map 件数,无他会话文件。

## Acceptance Criteria 对照(实施时逐条勾选;证据写行尾)

- [x] AC1 通道判定用例全绿(Task 1 Step 3/4;`chapter-voiceover.test.ts`)(证据:07:46 复跑 `chapter-voiceover.test.ts`+`storyboard-table.test.ts` `86 passed`,其中 chapter-voiceover 39 例含通道 11 例;08:22 终态 39 绿)
- [x] AC2 回归语料 82 行全绿(Task 2 Step 2/3;`h3-dialogue-regression.test.ts`)(证据:07:46 `161 passed`=82 通道例+79 镜组装例,语料 22+60=82 行对账一致;红相回放 08:15 `40 failed | 121 passed`,40 败全为画外/旁白行进 `<d>`;08:22 终态 `243 passed`,含 AC3 对拍 82 例)
- [x] AC3 两层同口径;改动过的既有断言逐条列明(Task 1 Step 5、Task 2 Step 3;预期≤3 条)(证据:**既有断言改动=0 条**——两测试件 diff 只增行;两层逐行对拍 82 例补在 `h3-dialogue-regression.test.ts`,断言 `splitDialogueLines` 与 `parseStoryboardSpeech` 对同一行给相同标签与正文;空正文守卫落地时主代理原指示「改共享切分 `(.+)`」实跑会打红选声层既有 2 例,经二次上报裁定 A 案保留 `(.*)`,故 0 条得以保住)
  - 归属补记(1201 评审①⑥):`ffe73b77b`(12:45,复用本役 feat 标题)对 `storyboard-table.test.ts` 的 2 行改动(:707/:721 两处 state 夹具字面量各补 `videoCandidates: []`)系他任务 `c85844df6`(video-review-gate,12:07 给 slice 加 `videoCandidates` 状态并在 action 内读取 `get().videoCandidates`)引发的 store 形状变化补字段,非本任务通道口径所致;改的是夹具不是断言,「既有断言改动=0 条」仍成立。
- [x] AC4 物料过期判定与指纹不变(Task 3 Step 2/4)(证据:h3-desc-en.test.ts 15 例绿——中文改一字→resolve undefined;动作文本改→undefined;AC4 指纹例「写入前后 storyboardSourceFingerprint 逐字相同」绿;ensure 落字段后 resolve 命中=updateStoryboard 不剥、指纹白名单不含字段)
- [x] AC5 派发门四例×两入口(Task 4 Step 4–6)(证据:批量五例 ②缺失→translate/persist 各 1 次后派发、③translate 抛错→零引擎调用文案含「英文画面描述」、④拆镜→零引擎调用文案含「拆」、⑤persist 抛错→文案含「英文画面描述写入失败」、①有效守卫;过期→重译例在 h3-desc-en.test.ts(重译 1 次+落新哈希);产出含中文→拒绝例在 h3-desc-en.test.ts(parseH3DescEnOutput 五例+ensure 不合规例 persist 零调用);画布直开两例(模型失败→toast 含「英文画面描述」+上传零调用、拆镜→toast 含「拆」+上传零调用);模型调用全部走 vi.mock 注入桩)
- [x] AC6 落账分档六例(Task 6 Step 1/2)(证据:h3-shot-landing.test.ts 20 绿——张嘴+full→h3-baked;旁白+ambient→mixed;OS 画外角色声+ambient→mixed;张嘴+旁白+full→mixed;无台词+ambient→undefined(空串与缺 lines 双形态);已设 tts-stack→resolve undefined 且落账后仍 tts-stack;既有 14 例零改动)
- [x] AC7 混合镜:`mixed`+音量 1.0;张嘴+画外角色声拒绝(Task 6、Task 7、Task 4)(证据:张嘴+旁白→落账 mixed(Task 6 例4);mixed+`h3AudioPolicy:"full"`→计划 `dialogueBaked:true`+投影视频音量 1/muted:false/voice 夹在场,mixed+ambient→H3_MIX_VOLUME=0.35(Task 7 shot-plan.test.ts 4 例,compile 仅 video+full 写键+校验非布尔拒+哈希重算一致);张嘴+画外同镜拒绝=Task 4 既有证据(派发门「拆」文案,batch 测试④+画布直开例+gate 5 例)本段回归保持——use-storyboard-h3-video-batch.test.tsx 51 例与 h3-dispatch-gate 5 例在 Task 6 Step 3/段尾定向跑全绿)
- [x] AC8 生成硬约束与手册契约七套全绿(Task 8 Step 3)(证据:storyboard-table.test.ts 50 绿=47 既有+3 新(通道记法逐字照录/禁剥 OS 画外标记/画面文字铁律(1201)+锚句位置自证);七套 manuals/daojie-manual-contract/manual-alignment-contract/storyboard-table/daojie-generation-audit/daojie-writeback/useProductionPlanningActions=`Test Files 7 passed (7)`、`Tests 312 passed (312)`、exit 0,零 not.toContain 触发)
- [ ] AC9 全量门 `ok=true` 或红项逐条证明既有(Task 10)
- [ ] AC10 实弹三支候选机器门全过、零碰在役(Task 11;`research/ac10-livefire.md`)
- [x] AC11 在途任务路由回归(Task 9)(证据:h3-shot-audio-material.test.ts 6 绿=5 既有+1 新增 `晏燎（OS、涩）` 例——audioRef undefined、sourceNote 含「画外镜回退」、指纹/读档依赖零调用;首跑即绿=Task 2 政策收窄生效;既有用例零改动)

## 检查点矩阵

| 检查点 | 证据 | 何时可推进 |
| --- | --- | --- |
| Pre-change | Task 0 读数落档;HIGH 风险符号的调用面列明 | 用户审阅本计划并说开工 |
| RED | 各 Task Step「写失败测试」的失败原因=目标行为缺失 | 失败不是语法/路径/环境错 |
| GREEN | 各 Task 实现后定向测试通过、typecheck exit 0 | 当前 Task 证据闭合 |
| Per-task review | 每个 Task 末尾定向跑全绿;改过的既有断言有记录 | Critical/Important 已修 |
| Full-scope | Task 10 `ok=true`(或既有红逐条对拍)+ Task 11 实弹 | 证据覆盖全部 File Map |
| Human review | VERIFICATION REPORT + 候选片供看片 | 用户明确批准后才归档/记日志 |

## 回滚点

- 每个 Task 独立提交;Task 4(派发门)与 Task 3(英译)是新增文件,摘除两入口的接线即回到旧行为。
- Task 7 改计划哈希:回滚该文件即恢复旧哈希。
- Task 11 不产生外部状态变化(候选落本任务目录);提升在役须用户另令。
