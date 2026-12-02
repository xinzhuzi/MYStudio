# 影响面核对记录(1201,Task 0)

## landH3ShotVideo

- 命令:`node .gitnexus/run.cjs impact "landH3ShotVideo" --direction upstream --repo .` → 退出码 0。
- 图谱结果:direct=1,唯一直接 caller=`Function:apps/frontend/lib/comfyui/h3/h3-shot-landing.ts:landFireArchiveH3Videos`(CALLS,confidence 0.85)。索引落后 HEAD 1 commit(indexedAt 2026-12-01T02:17:18Z,commitsBehind 1)。
- 风险=UNKNOWN(零 caller 不等于无 caller;图谱未记录的引用类要文本检索补),按规文本检索补全:
  - `rg -n "landH3ShotVideo\(" apps --glob '!*.test.*'` 命中三处(与 design §4 预期完全一致):
    - `apps/frontend/lib/comfyui/h3/h3-shot-landing.ts:53`(定义)、`:230`(landFireArchiveH3Videos 回填调用)
    - `apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts:108`(收件箱消费器)
    - `apps/frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.ts:220`(远端直落)
  - 三处调用面=本任务改造点,无 HIGH/CRITICAL 标注(直接影响面=1,模块 Studio)。

## updateStoryboard

- 命令:`node .gitnexus/run.cjs impact "updateStoryboard" --direction upstream --repo .` → 退出码 0,ambiguous(14 候选);用 MCP impact(file_path=storyboard-slice.ts, kind=Function)消歧到 `createStoryboardSliceActions.updateStoryboard@221:4`。
- 图谱结果:direct=0,risk=UNKNOWN,epistemic=lower-bound,causes.receiverTyping=32(32 个调用点在索引期因接收方类型未定被丢,本结果不含它们)。
- 预期 caller 确认(文本检索):`rg -n "updateStoryboard" apps/frontend/lib/comfyui/h3/h3-shot-landing.ts` → 命中 `:61`(直落)——本任务 Task 4 把该调用从落账真身移除,属预期变化,记录不阻塞。
- 32 个 receiverTyping 调用点均为 `get().updateStoryboard(...)` / `store.updateStoryboard(...)` 形状的 store action 调用,本任务只改 storyboard-slice.ts 内的剥离 destructure 与新增 action,不动 updateStoryboard 签名——调用面语义零变,UNKNOWN 风险经文本确认不升级。

## 结论

无 HIGH/CRITICAL 风险标注;两符号的图谱零/小 caller 均为 receiverTyping 丢边的已知形态,文本检索补齐与 design §4 预期一致,继续。
