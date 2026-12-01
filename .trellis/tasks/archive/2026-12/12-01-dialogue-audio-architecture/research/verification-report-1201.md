# VERIFICATION REPORT — 12-01-dialogue-audio-architecture(2026-12-01 收尾)

> 模板=`.trellis/spec/guides/verification-loop-guide.md`(六门+Overall+Target)。读数来源标注:【评审 A 实跑】=独立评审 A 的亲跑读数(逐行读码找反例+亲跑三道门,结论 READY、零反例);【收尾会话实跑】=本收尾会话(1201 收尾员)亲跑;未复跑的重门如实标注原因。文件名按收尾令落 `verification-report-1201.md`(implement.md Task 12 Step 4 原名 `verification-report.md`,以收尾令为准)。

```text
VERIFICATION REPORT
==================

Build/aggregate: FAIL(工作流统一全量门;红项与本役改动零交集,AC9 未闭合)
TypeCheck:       PASS(评审 A 亲跑 exit 0;定向 12 件 589 例全绿同窗)
Lint:            NOT RUN SEPARATELY(评审 A 未单独跑;归工作流全量门,全量门在案失败=focused-tests stage,lint 未在本轮报告单独在案)
Tests:           PASS(定向)/ PENDING(全量与实弹) — 定向 12 件 589 例全绿【评审 A 实跑】;AC8 六套 262 例全绿【评审 A 实跑】;Coverage N/A(本仓无覆盖率基线,runner 未产出);AC9 全量轮未闭合、AC10 实弹进行中
Security:        PASS(0 findings;范围=本役 File Map 所在 8 目录,收尾会话实跑 rg 三类字面量)
Diff:            PASS(File Map 逐件核;2 件测试件在途=漏收补账与邻役机械波及,已记档)

Overall:         READY for 收尾/候提交(A 评审结论 READY,prd AC1–AC8+AC11 逐条找反例零反例;AC9/AC10 计划内未勾,不因 READY 视为已勾)
Target:          NOT PERFORMED(装机包已随全量门 build:mac 更新,但逐 AC 装机复验未做)
Next permitted step: AC10 实弹收尾(候选落地后跑机器门+写 research/ac10-livefire.md)→ AC9 全量轮重跑 → 装机复验令;提交候令(commit 由主流程执行,本役子代理禁提交)

Issues to Fix:
1. AC9:全量门 quality-gate-report.json ok=false(generatedAt=2026-12-01T04:08:32Z,收尾会话亲读 apps/output/automation/quality-gate-report.json);在案失败 stage=focused-tests,其命令清单全部为 aitoearn/self-media 域测试件,与本役 File Map 零交集(逐件对照判定);AC9 勾选条件=红项与改动前基线逐字一致,待工作流全量轮重跑后对拍。
2. AC10:实弹五支候选在途(a-s12 段A 在跑,日志 /tmp/ac10_run.log;每支段A→/free→段B,约 15-20 分钟/支);机器门(抽帧目检+whisper asr.json)与 B 役三门未跑,两份 research/ac10-livefire.md 证据档未写——门未跑≠门不过,如实记 gatesPassed=false=「门未跑」。
3. 评审 A 三条低危发现已记 pitfalls-1201.md,候后续处置:①updateStoryboard 对 h3DescEn 无 store 级回归钉(现证=源码读证 storyboard-slice.ts:221-227 剥离清单不含该字段+typecheck);②dialogueAudioPolicy 收窄对 1115 存量配对工具 pairFireArchiveH3Videos 的 policyMismatch 连带(方向安全=宁缺勿错,勿当 bug 修工具);③工作树多会话在途件归属清单(ComfyCanvasStudio=11-30 在途、NativeRemotionStudioHost/index=第四期 P5a、qi21_*=他会话)。
```

## AC 对照(prd/implement 口径)

| AC | 状态 | 证据 |
| --- | --- | --- |
| AC1 通道判定用例全绿 | ✅ | 【评审 A 实跑】chapter-voiceover.test.ts 39 例含通道 11 例;implement.md Task 1 勾选附证 |
| AC2 回归语料 82 行全绿 | ✅ | 161 例=82 通道+79 镜组装;红相回放 40 败全为「画外/旁白行进 `<d>`」;243 例终态含 AC3 对拍 |
| AC3 两层同口径,既有断言改动=0 | ✅ | 【评审 A 实跑】测试件 diff 逐件核实,全部只增行、零既有断言改动 |
| AC4 物料过期判定与指纹不变 | ✅ | h3-desc-en.test.ts 15 例;指纹例逐字相同;updateStoryboard 不剥 h3DescEn=源码读证(storyboard-slice.ts:221-227) |
| AC5 派发门四例×两入口 | ✅ | 【评审 A 实跑】派发门在批量与画布两入口都位于一切引擎调用前(逐行读码+测试钉零 /comfy/execute 与零上传) |
| AC6 落账分档六例 | ✅ | h3-shot-landing.test.ts 20 例;全仓仅 landH3ShotVideo 一写点,只 audioMix===undefined 分档 |
| AC7 mixed 音量 1.0/拒绝例 | ✅ | 张嘴+旁白→mixed;mixed+full→dialogueBaked:true+音量 1(planWithoutHash+hashInput+校验重算三处同构【评审 A 实跑】);张嘴+画外=派发门「拆」 |
| AC8 硬约束与手册契约七套 | ✅ | 【评审 A 实跑】六套 262 例全绿(七套含 storyboard-table 50 例);锚句「分镜配音硬约束」原位未动、测试钉其在 manualContext 之后 |
| AC9 全量门 ok=true 或红项逐字对拍 | ⬜ | 全量门 ok=false(失败域与本役无关);对拍未闭合,归工作流统一轮 |
| AC10 实弹三支候选机器门 | ⬜ | 进行中:五支候选在途,发车前门已过(引擎 /queue 0/0、显存 2068MiB<4000、store manifest sha256 已记 before);机器门与证据档候候选落地 |
| AC11 在途任务路由回归 | ✅ | h3-shot-audio-material.test.ts 6 例;OS 记法例首跑即绿=政策收窄生效;AC11 在途路由 OS 回退例真实在案【评审 A 实跑】 |

## 判定源未分叉(评审 A 核心结论,引用)

两层只共用 `chapter-voiceover` 三函数(`splitStoryboardSpeechLine`/`classifyDialogueChannel`/`isNarratorVoicedLabel`),H3 层零自建标签正则;规范回写已落 `.trellis/spec/frontend/editing-audio-subtitles.md`(Unified narrator predicate 节补通道规则+六类记法表,收尾会话 grep classifyDialogueChannel=1)、`.agents/skills/h3-prompt-writing/SKILL.md`(Audio Policy 节,收尾会话 grep h3DescEn=2)、`docs/comfyui-kb/分镜H3视频产线.md` §四(落账自动分档表+缺英译禁派发,grep h3DescEn=1)。
