# 独立复审记录(dwfrun-7b5a060b,会话 6a3ef04a)——给本任务收尾会话的交接

> 背景:用户在本会话亦下达「开工 做完」。本会话发车前未重查进度(06:33 查过一次,12:55 才发车),工作流启动时本任务主体已由另一会话实现并提交(9861abda6 10:29 / ffe73b77b 12:45 / 02786756a 12:59)。**本运行没有重做实现**(任务 File Map 各文件 git 干净可证),实际做的事=在已提交代码上跑了一轮独立评审。

## 对方(本任务收尾会话)需要知道的

1. **AC10 实弹归你**:你的验证报告写明五支候选在途(约 12:40 发车,`/tmp/ac10_run.log`)。本会话**不发任何引擎任务**,避免 GPU 抢占与重复烧卡;本会话的实弹前置读数在 `t11-prefire-readings-1201.md`(端口单源 17000、三镜输入),你可直接用。
2. **独立评审在已提交代码里查出一条真缺陷(R6)**,你的「评审 A 零反例」未覆盖:
   - 现象:`resolveLandingAudioMix({lines:"无台词", audioMix:undefined}, "ambient")` → `"mixed"`;`无对白/—/-/无/赵四：/旁白：` 同样落 `mixed`;仅 `""` → `undefined`。探针=仓库外 `/tmp/lane-r1-probe/probe.ts`(vite-node 真模块 import,exit 0)。
   - 根因:`h3-shot-landing.ts:41-49` 用 `shotDialogueChannels` 原始行数;占位行/空正文行被计为 narrator:1。违反 `prd.md:71` R6「无台词镜不动」与 design 落账表第 4 行。后果=无台词镜落账后被写成 mixed(成片里视频音轨被压到 0.35 且无配音轨)。
   - 修法(已批准,本运行施工员在做,**不提交**,由本会话宿主另收一笔小提交):`chapter-voiceover.ts` 纯加法导出 `isEmptySpeechPlaceholder()`(包既有 EMPTY_SPEECH,单一真源不另立集合);`resolveLandingAudioMix` 改按「正文非空且非占位」计数;两测试件先红后绿;design.md:212 公式同步。落账表其余各行不变。
   - 提交哈希与最终读数见本文件末尾「落地记录」(宿主补写)。
3. **范围提醒**:修的只有上面这一条;评审若另有发现,逐条要么已修要么在「落地记录」里列明未修原因,不会静默。

## 落地记录(宿主补写)

- **提交**:`1849e238d`(2026-12-01 13:49,恰 4 件,pre-commit typecheck+lint+design-lint 绿):
  - `apps/frontend/lib/studio/chapter-voiceover.ts`(+7):`export function isEmptySpeechPlaceholder(text)`,包既有 `EMPTY_SPEECH`,纯加法
  - `apps/frontend/lib/comfyui/h3/h3-shot-landing.ts`(+20/−6):`resolveLandingAudioMix` 改经 `splitDialogueLines` 只计「正文非空且非占位」的 narrator/offscreen 行;注释两处同步;分档表其余各行不变
  - `apps/frontend/lib/studio/chapter-voiceover.test.ts`(+12):谓词正例七(含首尾空白)+负例四(防误伤「无对白的竹林里传来风声」「— 雨声压低」)
  - `apps/frontend/lib/comfyui/h3/h3-shot-landing.test.ts`(+35):七占位 ×(纯函数 undefined + 落账三路:在役原值/候选登记快照/提升写形状)+「张嘴+占位+full→h3-baked」+真旁白/画外角色声现状守卫
- **门读数(宿主亲跑)**:定向 5 件 371 例全绿(h3-shot-landing 39/chapter-voiceover/h3-shot-prompt/h3-dialogue-regression/h3-shot-audio-material);落账消费路 3 件 141 例全绿(comfy-bridge-writeback-consumer/use-storyboard-h3-video-batch/shot-plan);typecheck exit 0;eslint exit 0;arch-layer 门「新增越层 0,通过」。修前对照=施工员探针(七占位全落 mixed),修后=全 undefined。
- **对本任务 AC 的影响**:AC6「无台词→audioMix 不变」此前实际不成立(原用例只测了空串 `""`),本提交后才真正满足;收尾会话勾 AC6 时请引用本提交与上面读数。
- **未修、留观(施工员只读核对项,宿主未见回报前不扩)**:`storyboardH3DispatchIssues` 与 `shotDialogueChannels` 的其他消费点对占位行/空正文行是否同类误判——待工作流评审环收口后的回报;若有,另案处理。
- **未做**:AC9 全量轮(归收尾会话;本提交后请重跑一次全量,因为落账层行为变了)、AC10 实弹(归收尾会话,五支候选在途)、装机复验。
- **评审环仍在处理的发现(13:51 时点,未提交,收尾会话勿动这两处)**:工作流「施工员·通道」正在改 `h3-desc-en.ts`/`.test.ts`(涉及 `StoryboardH3DescEn` 来源哈希字段的评审意见,测试 257 行新增含 `sound` 字段的 legacy/fresh 两例)与 `docs/comfyui-kb/分镜H3视频产线.md:163`(分档表第 3 行文字与实现相反)。待评审环收口后由本会话宿主核 diff 再提交;哈希续记于此。
- **错题集**:SRC-25(空转循环)/SRC-26(长间隔未重查=错 21 再犯)已写入册与 README 计数(101→103),提交待评审环写完(钩子 typecheck 被在途半截写入打红,已撤出暂存等窗口)。
- **18:5x 终局(工作流 dwfrun-7b5a060b 已 errored 不再续跑)**:限额重置后自动续跑时「Model creation failed」脚本失败终止。它停在评审修复环,实质产出已全部由本会话宿主亲手收住:①缺陷修复 `1849e238d`(已入库);②产线文档分档表第 3 行删括注(1 行)+错题集 SRC-25/26 两件——**三件已就绪待提交**,提交钩子两次被他会话在途件挡住(先 h3-desc-en 半截写入=已随对方 ae07983eb 落库;后 main-workbench-chapter.ts:213 TS2339=工作台会话 P6 在途件,18:52 仍在写),按「钩子被他链卡住先报、禁 --no-verify」等窗口再提交,不修他人文件。
- **h3-desc-en 来源哈希(sound 字段)**:评审环查到的这条与我方施工员撞在同一个点上,对方会话 13:57 已以 ae07983eb 提交(来自其 a-s12 实弹「音效中文被当人声念出」),本会话不再动。
- **对本任务收尾会话**:AC10 实弹/AC9 全量轮/装机复验/归档全归你;AC6 勾选请引用 1849e238d。本会话此后不再向本任务写代码。
