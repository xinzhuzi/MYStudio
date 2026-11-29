# 归档前门禁证据（2026-11-30，接力会话「冒烟脚本泄漏」）

> 执行方：ZCode 会话「冒烟脚本泄漏」（本役主会话是「分镜阶段-UI」，它 1129 22:38 在 `task.json` notes 里写明「待其提交后复核放行即归档」）。
> 用户令：2026-11-30 00:10「做完就归档吧」。按《多 AI 并行任务 · 归档门禁》，批准只授权「门禁全绿后归档」——本件是门禁逐项证据。
> 门禁开始时任务并未「做完」：独立复核员 22:30 轮有两条明确留给本会话、待其提交后处理的事项（提示 2、提示 3）尚未处理，先补修再归档。

## 一、复核员 22:30 轮留给本会话的事项（处置）

| # | 复核意见（prd.md 22:30 轮表原文摘要） | 处置 | 证据 |
|---|---|---|---|
| 阻断 1（代码） | 出口钩子在克隆 App 还活着时照样抹除、自删：可见模式跑通留开必现；信号处理器直接 `process.exit`；App 启动后的未捕获异常同理 | **已修 `8bd87fb1e`**：`clonedUserDataDirInUse` 守卫——本跑自起的 App 进程还活着就不抹不删（三路同一判据）；信号出口改 `handleExitSignal` → 先收 App 与 sidecar 再 `process.exit(128+n)`；根修共用 `terminateSpawnedApp`（返回时进程已真退），冒烟脚本不叠本地等待 | 契约例「App 还活着 → 登记的克隆不抹」「本跑 App 还活着不删并打印去向」（注入 `process.kill`，真跑 `isProcessAlive` 原文）；突变 M07 / M08 / M10 / M11 / M25 / M29 / M30 全红。**真机**：A 跑收 App 未等真退时守卫实际触发——日志 `clone kept: the smoke app (pid=2213) is still running on it`，克隆与令牌件都未动（正是复核员要求的行为）；B2 / B3（SIGTERM）先 `terminated smoke app` 再抹再删，退出码 143 |
| 提示 2（契约硬化） | ①自删函数里第一处 `rmSync`（清报告旁旧留证目录）没钉住目标；②「钩子是顶层语句」断言可被不缩进的函数包绕过 | **已修 `655220ca7`**：①`replaceDirWithCopy` 与 `preserveClonedUserDataDirEvidence` 里的 `rmSync` 目标逐个钉死（只许「报告旁留证目录及其 `.tmp` 暂存件」）；②新增跳过注释/字符串/模板串/正则字面量的花括号深度识别器，按深度 0 钉钩子注册的 `if` 与自起 App 登记，并自检全文件括号配平；③钩子块 `if` 条件须恰为 `runRealProject`、`if` 与 `process.on("exit")` 之间只许有注释 | 契约 26/26（`node --test` 与 vitest）；突变 M36 / M37 / M38 / M39 / M40 / M41 全红 |
| 提示 3（路径校验可绕过） | 登记路径带尾随斜杠且末级是指向别处的符号链接时，三道校验全放行、`rmSync` 删掉链接目标内的文件；应先 `resolve(dir)` 再查 | **已修 `655220ca7`**：`deleteClonedUserDataDir` 里 `const target = resolve(dir)`，校验、留证、`rmSync`、删后核验全用 `target` | 本机实测前提：`lstatSync(link + "/")` 判成「目录、非符号链接」，`path.resolve` 去掉尾斜杠；行为例「登记路径带尾随斜杠且末级是符号链接 → 拒删，链接目标里的文件原样」；突变 M33 / M34 / M35 全红 |
| 提示 6 | `0G3WQ7` 是按用户令留下的取证底座、没有标记，下次跑冒烟会被扫掉 | 已于 1129 22:42 给它落保留标记 `.mystudio-smoke-keep-clone`（28 B） | `ls -la` 实物；其后各跑的清扫汇总行均为 `skipped=[…0G3WQ7: recent …]`，未动 |

**独立复核员没有对 `8bd87fb1e` 与 `655220ca7` 做增量复核。** 本会话未派复核工人；上表「证据」一列全是本会话自测（单测 / 突变 / 真机）。prd.md 头部与 `task.json` notes 原定的放行条件是「复核员复核这一条，再归档」——本次归档依据的是用户 1130 00:10 的直接指令加上述自测证据，不是复核员的放行结论。如实记。

## 二、归档门禁 A1–A5

| # | 检查 | 结果 | 证据 |
|---|---|---|---|
| A1 | 在途写入与依赖 | **通过（处理了两处路径引用之后）** | `task.py list`：相关在办任务两件——`11-29-smoke-second-canvas-coldstart-timeout`（planning）、`11-29-shotcraft-workbench-comfyui-merge`（in_progress）。它们对本任务的引用：①前者 `implement.jsonl:2` 登记了本任务 `prd.md` 的**路径**——归档移动后会断，已在归档后改成归档路径；②`11-29-shotcraft-…/workflow-exec-two-tasks.ts` 与前者 `prd.md` 只引用任务**名**，移动不断；③`apps/build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs` 头注里的 `prd.md` 路径——已在 `655220ca7` 改成不依赖月份的写法。本任务无未交付的上游依赖（修法只在冒烟脚本与共用模块，产品令牌链零改动）。 |
| A2 | 脏 hunks 归属 | **通过** | `git status --porcelain` 共 88 行：本任务范围内的只有 `run-visible-workflow-smoke.mjs` 与其契约测试两件（即 `655220ca7`，提交后归零）；其余 86 行是其他会话的在途改动（后端 `comfyui/engine_manager.py` 等、前端 image-generator 系、`smoke-focus.mjs`、打包链三件、`.trellis/workspace/` 日志等），不属于本任务，原样保留、不裹挟。 |
| A3 | 工件 mtime | **通过** | 任务目录内近 30 分钟的写入全部是本会话（`clone-cleanup.md` 23:57、本件与 `prd.md` 的归档前处置 00:4x）；主会话最后一次写入是 1129 22:38（`task.json`）与 22:40 的提交 `89cbfb435`，此后无写入；`ps` 无复核/工人进程在跑。 |
| A4 | 提交完整性 | **通过** | 本任务产物已全部按路径提交：主会话 `a59849344` / `991c9ce3e` / `79f8dfd5b` / `3292262f3` / `89cbfb435`；接力会话 `8bd87fb1e` / `29007f8d7` / `db57f1add` / `655220ca7`。`git status --short -- <任务目录>` 为空。未推送 5+1 笔（推送按用户令，未令）。〔1130 07:4x 补记：用户令后已推送，`a4e15bf29..d72cdf247`，远端 `main` = 本地 HEAD。〕 |
| A5 | PRD 验收矩阵 | **通过** | AC-403-1 / AC-403-2 / AC-403-3 均已勾选并附证据（AC-403-2 侧栏口径经用户 1129 裁定接受）。逐条补检见下节。本会话的克隆泄漏收尾没有独立 AC，其要求逐条落实情况见 `clone-cleanup.md`。 |

### A5 的逐条补检（勾框 ≠ 做好，1130 复核）

- **AC-403-1（真机，远端 + 本机引擎态各 60 秒零 403）**：原证据是验收员 1129 的四场（修后 200×30 / 403×0）。1130 补一组旁证：本会话自己的真项目后台冒烟留下的 sidecar 日志里，`GET /comfy/bridge/storyboards` 在 a2 / a3 / a4 三跑各 200×2、403×0（远端引擎态；`.tmp/smoke-clone-logs` 对应件在 `apps/output/automation/clone-cleanup-1129-*.json.logs/sidecars/`）。**未重做** 60 秒 CDP 观察窗与本机引擎态那一腿（要起带调试口的实例并占 17595，未令不动机器）。
- **AC-403-2（侧栏与节点状态文字）**：原证据 + 用户裁定（接受「点刷新后得新值」口径）。**未重做**（要驱动界面）。
- **AC-403-3（机器：契约例验红成立；鉴权测试全绿）**：契约例现为 26/26（`node --test` 与 vitest 两通道），突变 46 个全红；鉴权套件 1130 在 **HEAD 导出树**上重跑 `tests/test_image_gen_server.py` + `test_remote_ssh_server_routes.py` + `test_server_upgrade_torch_route.py` + `test_engine_sync.py` → **160 passed, 82 subtests passed**（与 prd.md 记录一致）。

## 三、Target Acceptance

- **冒烟脚本 `run-visible-workflow-smoke.mjs`：VERIFIED**——本机 release 构建（`apps/release/build/mac-arm64/…`，11-29 13:05 包）上，最终提交字节实跑：`spawn EACCES` 与克隆函数建目录后抛错（均 `clone removed`）；完整一跑的失败场（`ok=false`，属另案「第二块画布 30 秒未就绪」，退出码 1）仍 `clone removed` 且日志留证；SIGTERM（退出码 143）`clone removed`。四发克隆目录数均 1→1，零残留进程。
- **共用模块 `terminateSpawnedApp` 的其余调用方：NOT PERFORMED**——`smoke-desktop` / `self-media-ui-audit` / `video-workflow-smoke` / 缩放探针没有逐一真机实跑；它们只在 SIGKILL 兜底被用到时多等一段（上限 2.5 秒），返回值均不取。下一步：`smoke-desktop` 属 `build-mac.sh` 装机冒烟，下次打包时自然验到；其余随各自脚本下次运行。
- **产品代码（装机版 / Windows）：NOT APPLICABLE**——修法只在冒烟脚本与共用模块，产品令牌链零改动，装机版无需重打包。

## 四、C1 战役清账（`campaign_closeout_audit.py --task`）

本任务不是按 dynamic-workflow 分阶段跑的战役型任务（没有 `implement.md`），C1 机检按战役口径对拍：①「任务档不存在」= 找不到 `implement.md` 阶段表，对非战役任务不适用；②工作树 88 件未归账 = A2 所列他链在途改动（非本任务产物）；未 push 5 笔候令（推送按用户令）；③易失证据回收 ✅（各跑日志与读数已留在仓库忽略目录 `.tmp/smoke-clone-cleanup-1129/`，读数全文抄录于 `clone-cleanup.md`）；④资源收摊 ✅（引擎 / App 均无自起残留）。

## 五、结论

A1–A5 全部通过（A1 的两处路径引用已处理）；Target 三态已如实报告；复核员留给本会话的事项已处置但**未经复核员增量复核**（见第一节末）。用户 1130 00:10 已令归档。**允许归档。**
