# UI 触碰面存照(1130,独立评审第 1/2 轮修复)

> provenance:本役(T4 调度层与界面,1130 单镜音频参考物料)在**原始白名单(index.tsx 出视频控件区)之外**的实际触碰面,经评审 fix 指令授权落在出视频动作承载面。行号读数=2026-12-01 终局挂账时点实核(grep 实跑,非凭记忆)。

## 1. 逐件一句话(三件,非 index.tsx)

| 件 | 触碰内容(一句话) | 实核行号 |
|---|---|---|
| `apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasSwap.tsx` | sidebarActions 类型增 `onH3AudioRefDriveToggle?` 与顶层 prop `h3AudioRefDrive?`,透传 ComfyCanvasStudio(类型+prop 两处加法,零改既有行为) | :25(解构)/:66(类型字段)/:69(prop 声明)/:75(透传)——本轮实核 grep |
| `apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx` | 实体开关:sidebarActions 类型字段(:160)+props `h3AudioRefDrive`(:171 注释锚)+主 return 画布角落受控 checkbox(JSX :793-802,**:801 `checked={h3AudioRefDrive}` 受控**、:802 onChange 回传宿主;仅宿主传 handler 时渲染=大模型模块/旧宿主零扰动) | :160/:171/:793-802(本轮实核) |
| `apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.test.tsx` | 「ComfyCanvasStudio 音频参考驱动开关(1130 T4 评审①修)」describe 共 **4 例**(非两例,如实更正):①实体开关渲染缺省关+勾选回传 ②宿主值受控回填 ③两个画布挂载点同传源契约(评审第 2 轮 F2) ④宿主未传 handler=不渲染 | describe 于文件尾部(追加式) |

- 补充存照完整性:`apps/frontend/components/panels/studio/index.tsx` 在**原始白名单内**的本役触碰=T4 第 1-3 轮(开关 state :57、onH3Start 透传 audioRefDrive :309、两挂载点传值 :474/:483、onH3AudioRefDriveToggle 处理器)——非白名单外扩,列出只为审计链完整。

## 2. 与他会话同文件混编现状

`git status --porcelain`(本轮实跑)对四件读数:

- `ComfyCanvasStudio.tsx` = **MM**:staged=他会话(workbench-export/P5a 在途,hunk 在动作分发区 ~:274-280);unstaged=本役(开关三 hunk,互不重叠)。
- `ComfyCanvasStudio.test.tsx` = **MM**:staged=他会话(P5a 导出测试 +36 行,DBG-P5A 调试中);unstaged=本役(开关 describe 追加于文件尾)。
- `ComfyCanvasSwap.tsx` = ` M`(仅 unstaged=本役;他会话未 stage 此件)。
- `apps/frontend/components/panels/studio/index.tsx` = ` M`(仅 unstaged=本役;他会话另改过本文件其他区域,行号漂移 294→309 系其编辑所致)。

混编纪律执行:本役全部改动走追加/独立 hunk,未触碰他会话 hunks 本体;未 commit/push,未改其 staged 内容。

## 3. 各自门禁读数(本役会话实跑,2026-12-01)

| 门禁 | 命令(均 `cd apps &&` 前缀) | 读数 |
|---|---|---|
| t4hook | `npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-audio-material.test.ts frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx` | **51 passed (51)**(resolver 5+hook 46,含 AC9 第二例两例) |
| t4h3 | `npx vitest run --config frontend/config/vite.config.ts frontend/lib/comfyui/h3/h3-shot-video-workflow.test.ts` | **85 passed (85)**(82 存量+T2 audioRef 3 例) |
| 章自动视频(委托重构行为锁) | `npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio/useChapterAutoVideoActions.test.tsx frontend/lib/studio/chapter-auto-video.test.ts` | **48 passed (48)** |
| ComfyCanvasStudio 全套 | `npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.test.tsx` | **64 绿+2 红**;2 红均工作台域非本役(「pushes origin」=第 1 轮已 hunk 级基线的既有红;「P5a 导出」=他会话 staged 在途);本役开关 describe **4/4 绿** |
| tc | `npm run typecheck` | **exit=2**,两错全在 ComfyCanvasStudio.test.tsx:785/:804=他会话 DBG-P5A 调试行(行号逐轮漂移=其正编辑);本役全部文件零 type 错。与第 2 轮 tc 红同模式=他会话在途件瞬态 |

- 既有红证据:第 1 轮评审时做过 hunk 级基线对照(备份→仅反转本役三 hunk→单跑同红→还原复核),「pushes origin」在本役改动不存在时同样红。
