# T0 开工前置读数(1201,宿主实跑)

## 撞面复查(T0.1)

- File Map 五路径扫描:唯 `ComfyCanvasStudio{,.test}.tsx` 两件有未暂存 hunks = 他会话第四期 P5a(6bca1706a 分离提交时逐 hunk 归类确认其归属,内容=useEditingStore/P5a 注记;与本任务 File Map 零交集,不提交不裹挟)。
- `11-30-single-shot-ref-audio/prd.md` mtime=12-01 05:59(>30 分钟前),其任务已收口,无在途写手。
- 判定:放行;提交时按路径限定+cached 清单核对(刻碑纪律)。

## 索引新鲜度(T0.2)

- 首检 20 件过期→增量刷新一轮(经锁互斥:第二尝试被 index-lock 弹开=防写坏机制正常,第一刷 pid 89027 实跑 15.5 分钟完成,177,635 nodes)→复检残 5 件=刷新窗后新落件(他会话 P4/P5a 三笔+测试件);第二轮刷新后台在跑。
- 本任务 7 个目标符号的 impact 读数在刷新后采信;两个 UNKNOWN 按 implement.md 纪律以文本检索补齐(见下)。

## 影响分析(T0.3,7 符号)

| 符号 | risk | impacted | 处置 |
|---|---|---|---|
| parseStoryboardSpeech | LOW | 7 | 直接改;消费面=选声层 |
| splitDialogueLines(h3-shot-prompt.ts) | **MEDIUM** | 14(另一同名符号=storyboard-frame-planner.ts 的字符串版,LOW/2,不相干) | 只增 `offscreen` 键+`shotDialogueChannels`,签名与既有两键语义不动;14 调用面回归靠 AC2 82 行语料+既有套 |
| landH3ShotVideo | LOW | 1 | 直接改 |
| compileRemotionShotPlan | LOW | 1 | 直接改 |
| buildStoryboardTableMessages | UNKNOWN→文本检索 | 图谱 0,文本检索实锚 1 生产调用(useProductionPlanningActions.ts:445)+注释 1 | 单调用点,`voiceoverGuard` 改文案面=该函数内,风险可控 |
| runStoryboardH3ShotVideoStep | **CRITICAL** | 27(6 进程/5 模块) | 只做加法接线(派发门插在图片人审门后);零改名零挪签名;既有用例只加桩 |
| openShotVideoWorkflowIntoCanvas | LOW | 1 | 接线+新建测试件 |

- UNKNOWN 两例文本检索:`splitDialogueLines` 全仓两个同名导出(H3 版 MEDIUM/14、frame-planner 版 LOW/2);`buildStoryboardTableMessages` 生产调用 1 处。均已列明,按"零≠没人用"纪律不再当零。

## 改动前基线(T0.4)

- 六件基线套:chapter-voiceover.test.ts / h3-shot-prompt.test.ts / h3-shot-landing.test.ts / shot-plan.test.ts / storyboard-table.test.ts / use-storyboard-h3-video-batch.test.tsx → **6 files passed, 186 tests passed**(12-01 06:33 实跑)。AC9 对拍锚=此读数。
