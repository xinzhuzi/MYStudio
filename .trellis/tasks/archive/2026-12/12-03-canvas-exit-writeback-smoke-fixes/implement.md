# 执行计划:画布返回入口 / 回写项退避 / 冒烟脚本 stderr

主会话统筹;三块都是小改动,主会话内联实现,完成后派独立评审(只审指定文件与验收标准)。全部在主树,不建 worktree。

## 步骤

| # | 做什么 | 落点 | 验证 |
| --- | --- | --- | --- |
| 0 | 每个要改的文件先过 `python3 apps/build/scripts/preflight_gate.py <paths>`;静默窗红先查写入者 | — | GREEN 才动手 |
| 1 | R1:新钩子 `useCanvasStageExit.ts` + 纯函数 + 单测;`ComfyCanvasSwap.tsx` 加 `onExitCanvas` 与返回钮;`studio/index.tsx` 两个挂载点接线 | `apps/frontend/components/panels/studio/workflow-stage/`(新建钩子与测试)、`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasSwap.tsx`、`apps/frontend/components/panels/studio/index.tsx` | `npx vitest run` 定向:`studio-banner-mount`、`ComfyCanvasSwap`、新钩子测试;`tsc --noEmit`;`file_size_gate`(ComfyCanvasStudio.tsx 零改动) |
| 2 | R2:消费器退避 + 提示去重 + 可注入时钟;新用例;既有用例拨表 | `apps/frontend/lib/comfyui/comfy/comfy-bridge-writeback-consumer.ts` 及其 `.test.ts` | 定向 vitest;新用例先红后绿 |
| 3 | R3:冒烟脚本 stdio 落文件 + 报告字段;契约断言 | `apps/build/smoke/run-visible-workflow-smoke.mjs`、`run-visible-workflow-smoke-clone-contract.test.mjs` | `node --test` 该契约测试 + `npm run test:py -- --domain build_scripts`;新断言先红后绿 |
| 4 | R4:定性结论回填本档与归档前档待办 16 | `.trellis/tasks/12-03-canvas-exit-writeback-smoke-fixes/prd.md`、归档前档 `prd.md` | 文档 |
| 5 | 独立评审(子代理,只审上述文件与 prd AC1/AC3/AC4) | — | 意见逐条核到 `file:line` 再处置;必改项修到过 |
| 6 | 六段门:typecheck → lint → 定向测试 → 改动面安全检索 → diff 评审;收官按需跑 `npm run test:all`(他会在途件若使其红,逐段定性归属) | — | VERIFICATION REPORT |
| 7 | 图检查 `node .gitnexus/run.cjs detect-changes --scope staged --repo .` 非 PARTIAL → 路径限定提交(`commit_gate.sh`,钩子被他人在途件拦住就报用户、不绕) | — | `git show --name-only HEAD` 件数=清单 |
| 8 | 装机验证(AC2/AC6):`build-mac.sh` 打包覆盖安装(唯一入口)→ 装机冒烟 → 克隆里亲眼看返回钮(引擎未起 / 起来后两种状态截图)→ 若问题①④/E2BIG 已提交,补做 R5 读数 | — | `npm run verify:installed`;截图;sidecar 日志计数 |
| 9 | 回写任务档、记忆;收尾清工作区;归档 | — | `task.py validate` / `analyze` |

## 回滚点

- 每步一个提交(路径限定);任一步出问题 `git revert` 对应提交,互不牵连。
- 装机前不覆盖任何在用件;`build-mac.sh` 自带装机冒烟,红了即停并报。

## 验收对照(与 prd AC 逐条对应)

- [x] AC1 (R1) 测试绿 + 新测试见过红
- [x] AC2 (R1) 真机亲眼:返回钮在/不被遮挡/点了回上一阶段;引擎运行后不在
- [x] AC3 (R2) 测试绿 + 新测试见过红
- [x] AC4 (R3) 契约测试绿 + 新断言见过红
- [x] AC5 (R4) 定性结论记档,代码零改动
- [x] AC6 (R5) 问题①/④/E2BIG 验证读数或未做成原因
- [x] AC7 六段门 + 独立评审 + detect-changes + 路径限定提交
- [x] AC8 界面改动亲眼核过;装机冒烟报告 `ok`
