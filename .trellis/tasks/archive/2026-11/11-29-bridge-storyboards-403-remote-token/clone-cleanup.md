# 冒烟克隆泄漏收尾（接力会话，2026-11-29 晚）

> 本件是 403 役「已知边界 7（临时区克隆残留）」的收尾记录，独立成件、不并入 `prd.md` 正文——`prd.md` 当时由主会话在复核中连续改写，本会话不抢写；PRD 侧只补一行指针（静默期满后）。
> 起点：主会话已提交的 `3292262f3`（出口自删雏形）。本件在其之上补缺并用真机实跑验证。用户令「按建议做完、做完提交」后提交，提交号见文末「落地记录」。

## 用户令（交接简报要点）

冒烟脚本 `apps/build/smoke/run-visible-workflow-smoke.mjs` 每跑把应用数据目录整体克隆一份到系统临时目录，从不删：11-29 当天 12 小时堆 28 个，数据盘可用从 141 GiB 掉到 117 GiB。要求：收摊时删除整个克隆（默认删；显式开关保留并打印路径；删前先抹令牌不回退；删前把 logs 复制到留底或报告位置）；覆盖全部出口（正常结束 / 克隆函数内抛错 / `stopExistingMYStudioInstances` 的 `process.exit(1)` / 主 try 前未捕获异常 / SIGINT·SIGTERM·SIGHUP）；SIGKILL 拦不到，启动时清扫陈旧克隆，且不得误删并发在跑的；删前确认报告、证据、媒体都落在克隆之外；核对同名目录的其他引用；验证只看实际输出（目录数与 `df -k /System/Volumes/Data`）。

## 落地内容（代码）

文件：`apps/build/smoke/run-visible-workflow-smoke.mjs`、`apps/build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs`、`apps/build/smoke/smoke-process-lifecycle.mjs`（共用模块，根修）、`apps/build/smoke/smoke-process-lifecycle.test.mjs`；另有 `.agents/skills/mystudio-workflow-integrity-testing/SKILL.md` 一句、错题集两条。

1. **出口自删**（沿用 `3292262f3` 的钩子结构）：非 `MYSTUDIO_SMOKE_KEEP_CLONE=1` 的跑，进程出口钩子先抹凭据（令牌件 + `Chromium/`）再整删克隆。路径校验收进 `smokeCloneDirRemovalRefusal`（系统临时目录的直接子目录 / 克隆名格式 / 是真目录且非符号链接），本跑收摊与启动清扫共用；删除前先 `resolve` 规范化路径再校验、再删（1130 补修 `655220ca7`：带尾随斜杠时 `lstat` 跟随末级符号链接，那道「非符号链接」校验会被绕过，本机实测属实）；另有「报告路径落在克隆里则拒删」。整删调用点全文只有 `deleteClonedUserDataDir` 里一处。
2. **删前留证**（成功失败都留，位置固定每跑覆盖）：`logs/` → `<报告>.logs/`；媒体腿成片（`media/studio-render`、`projects/_p/*/remotion/outputs`）→ `<报告>.media/`（照克隆内相对路径对位）。先拷到旁边的 `.tmp` 再换名，拷失败不删克隆。报告追加 `cloneCleanup` 块记去向（删没删 / 留证位置 / 退出码）。
3. **App 还活着就不抹不删**：出口钩子用 `clonedUserDataDirInUse` 判「本跑自起的 App 进程是否仍在」——可见模式跑通过后 App 被故意留开是 `build-scripts.test` 钉死的契约，抽走脚下的目录会把 App 弄坏。这样的克隆打印路径，交给下一跑的启动清扫。
4. **收 App 的共用函数保证进程真退（根修在共用模块）**：实测抓到 `terminateSpawnedApp` 的 SIGKILL 兜底发完信号就返回、不等进程真退，出口钩子把咽气中的 App 判成在用而留下克隆（见「实弹」A）。第一版在冒烟脚本里补了一层本地等待（`waitForProcessExit`）；用户令「按建议做完」后改为修根因：`smoke-process-lifecycle.mjs` 的 `terminateSpawnedApp` 在 SIGKILL 之后也按迭代数有界地等进程真退（每段上限 = 宽限 2.5 秒），返回「进程是否已不在」，进程探测与等待改成可注入（与同文件 `terminatePidsPrecisely` 同款），新增 3 例测试；冒烟脚本里的本地等待随之拆掉（不叠层）。改前 `preflight_gate` GREEN；`impact` = MEDIUM（7 个直接调用点，分布在冒烟脚本 / `smoke-desktop` / `self-media-ui-audit` / `video-workflow-smoke` / 缩放探针），改法对调用方向后兼容：只在 SIGKILL 兜底后多等一段，返回值是新增的（调用方都只 `await`）。
5. **信号出口先收 App 再退**：`SIGINT/SIGTERM/SIGHUP` → `handleExitSignal` → `teardownSmokeAppThenExit`（收本跑自起的 App + 精收其 sidecar）→ `process.exit(128+n)`。还没起过 App 时不碰 17595（那可能是用户自己实例的 sidecar）。拆除进行中再来信号=立即退出。
6. **启动清扫**（建本场克隆之前）：扫临时目录下的同名克隆，三条都满足才清——目录本身超过 6 小时没动；进程单例锁 `SingletonLock` 指向的 PID 已不存在；按路径查无进程在用（`ps` 命令行含目录路径，`/var` 与 `/private/var` 两种写法都查）。带 `.mystudio-smoke-keep-clone` 标记的（KEEP_CLONE 场，标记随克隆建立即落）不碰，只进汇总的 `kept`。每跑打一行汇总：`stale clone sweep (startup sweep): scanned= removed= kept= skipped= [...]`。

## 实拍纠正（与简报/既有账面不符处）

- **单例锁在克隆根下**：`<克隆>/SingletonLock -> 主机名-PID`（实拍 `zhengbingjindeMac-Studio.local-2213`，即 `--user-data-dir` 根）；`Chromium/` 下只有配置数据、没有锁。简报写的 `Chromium/SingletonLock` 在真机上读不到——第一版照简报写，判据恒空，实跑快照才纠正；现在两处都看、根下优先。
- **命令行路径写法两种都有**：App 主进程是 `/var/folders/…`（按传入原样），Helper 与 sidecar 的 python 是 `/private/var/folders/…`。只查一种会漏掉 sidecar。
- **（自我更正）这个冒烟与打包门的关系**：`build-mac.sh` 脚本本身不跑它（`build-mac.sh` → `install-and-smoke.mjs:342` 只跑 `npm run smoke:desktop`，`smoke-desktop.mjs` 也不派生本脚本）。本会话曾据此在汇报里把它说成「PRD 账面不实」——**是本会话读错了**：查前一役（`11-28-stage-canvas-assets-branch-ui`）AC11 原文，「打包后规范门」由命令一 + 命令二组成，1129 用户裁定 A 之后 = 命令一（build-mac 装机验收）+ 命令二（真项目冒烟 `smoke:workflow:background:project`），打包后手工跑。所以 PRD 说它是装机门在实质上成立，仅「build-mac.sh 装机冒烟门」这个措辞不精确（它不是该脚本执行的）。两份 PRD 原文未改。
- **媒体腿的成片落在克隆里**：自动成片 `<克隆>/media/studio-render/…mp4`、首镜预览 `<克隆>/projects/_p/<id>/remotion/outputs/shots/…/current.mp4`，报告引用的是克隆内绝对路径；技能文档 AC6 要求成片在盘。不拷出来，删克隆即毁验收证据。普通真项目跑没有这两个根（实查残留克隆 `0G3WQ7`：无 `media/`，`remotion/` 下只有克隆进来的配音 wav，无 `outputs/`）。

## 验证

### 静态

- 契约测试 `run-visible-workflow-smoke-clone-contract.test.mjs`：**26 例**（1130 补修后），`node --test` 与 vitest 两通道全绿（主会话 18 例的意图全部保留；另补 8 例：App 在用不抹、报告在克隆里拒删、普通跑只留 logs、拷失败不删、清扫全判据、进程表读不出不清、锁与进程表解析、登记路径带尾随斜杠且末级是符号链接则拒删；既有 4 例随行为更新：钩子契约、收尾契约、自删行为（含 App 在用不删与 KEEP+留开点明凭据没抹）、留证（成功失败都留 + 成片 + 配音输入不拷 + 报告记账）。
- 共用模块测试 `smoke-process-lifecycle.test.mjs`：**13 例**（原 10 例 + `terminateSpawnedApp` 3 例：宽限内退出零 KILL / 拖过宽限补 KILL 且等到真退才返回 / 杀不掉如实返回 false 且等待有界、无 pid 不发信号），两通道全绿。
- 突变验红（最终入库字节）：冒烟脚本 **40 个突变全红**（1130 补修新增 9 个：不先 resolve / 校验用未规范化的 dir / 删的是未规范化的 dir / 整替留证删到上一级 / 只删暂存件不清旧目标 / logs 留证目标不是报告旁 / 钩子包进不缩进的函数 / 自起 App 登记包进函数 / 钩子块加条件；原有：摘清扫调用 / 去掉年龄·锁 PID·进程表任一判据 / 清扫动保留克隆 / 抹除不看 App 在用 / 占用判据两种错法 / 信号直接退出 / 拆除不收 App / 没起过 App 也动 17595 / 收完 App 又叠回一层等待 / 只在失败场留证 / 不登记自起 App / 保留标记无条件落或不落 / 不拒报告在克隆里 / 多出第二处整删 / 去符号链接校验 / 不要求是目录 / 门槛改 1 小时 / 清扫也留证 / 删后不核验 / 绕开共用删除点 / 不拷成片 / 不记报告 / 按路径查进程不查真实路径写法 / 清扫去抹保留克隆 / 锁只认 `Chromium/`）；共用模块 **6 个突变全红**（KILL 之后不等真退＝根因本身 / 杀不掉假报已退 / 拖过宽限不补 KILL / 宽限内退出也补 KILL / 不 unref / 无 pid 假报没退）。原件全绿。
- `apps/frontend/config/build-scripts.test.ts` 的字面钉：提交版脚本能匹配的 3843 条字面量在改后一条没丢（冒烟脚本与共用模块各核一遍；含 `if (runPassed && !runInBackground) child.unref()`、`signalSpawnedApp(childProcess, "SIGKILL", detached)`）。
- vitest 四件（`build-scripts.test.ts` + `smoke-process-lifecycle.test.mjs` + `workflow-smoke-bridge.test.ts` + 冒烟契约，最终入库字节）：**151 过 1 败**。那 1 败不是本役引入：`build-scripts.test.ts:1013` 钉 `smoke-focus.mjs` 含 `spawnSync("/usr/bin/lsappinfo"`，而 `smoke-focus.mjs` 带着另一会话 11-29 12:23 的未提交改动（改成了注入的 `run(...)`，HEAD 里 2 处、工作树 0 处）；断言只读那一个文件。
- GitNexus：改前 `impact`（`cloneRealProjectUserData` / `scrubClonedRemoteToken` / `removeClonedUserDataDir` / `stopExistingMYStudioInstances`）全 LOW；新增/改动的 `sweepStaleClonedUserDataDirs` / `removeClonedUserDataDir` / `teardownSmokeAppThenExit` 全 LOW，直接调用点各 1–2 且都在本脚本内；共用模块 `terminateSpawnedApp` 为 **MEDIUM**（7 个直接调用点、5 个脚本，见落地内容第 4 条）。索引按最终字节增量刷新（rc.96，退出码 0，新鲜度检查过）。提交前 `detect_changes`（暂存范围）：代码那笔 = 5 文件 100 符号、受影响流程 0、风险 low，无 partial/truncated；文档那笔 = 4 文件 0 符号。（此前在未暂存范围上跑过一次，多会话脏树返回 PARTIAL，不能当作这两个文件的结论。）
- 实弹演练（不起 App，真 `ps`、真临时目录、只建自建 `Swp*` 夹具）：够老无锁清 / 死锁清 / 根下活锁不清 / `Chromium/` 下活锁不清 / `/var` 写法进程在用不清 / `/private/var` 写法进程在用不清 / 够新不清 / 保留标记不碰 / 别人的克隆扫前扫后一致，全过；夹具清零。

### 实弹（真机）

下表 A2 及之前的各发在「冒烟脚本自带本地等待」的那版字节上跑；A3 / B2 两发是根因迁到共用模块、本地等待拆掉之后的字节上的复验（收摊路径变了，必须重证）。1130 归档前又补修一笔（`655220ca7`，删除前先 `resolve`），**最终入库字节**再复验四发：`spawn EACCES`、克隆函数建目录后抛错、完整一跑的失败场（退出码 1，`ok=false`，属另案「第二块画布 30 秒未就绪」）、SIGTERM——均 `clone removed`，目录数 1→1；读数见 `research/archive_precheck_20261130.md` 与该笔提交说明。

| 场 | 结果 | 证据 |
|---|---|---|
| D3 克隆函数内抛错（建目录后） | 成立 | `copyInstalledPythonRuntime` 抛错 → 未捕获退出码 1 → 日志 `clone removed at exit (process exit)`；目录数 1→1 |
| D（建目录前抛错） | 成立 | 「项目库找不到」在 `mkdtemp` 之前抛，钩子无事可做；目录数不变 |
| E 主 try 前未捕获异常（`spawn EACCES`） | 成立 | 完整克隆建好 → 守卫通过 → `spawn … EACCES` 未捕获退出码 1 → 钩子先打 `remote-image-token.txt scrubbed` 再 `clone removed at exit`；目录数 1→1，零 App 进程，27 秒 |
| A 正常退出（第一版代码） | **抓到缺陷** | 六阶段后深查腿 245 s 超时、`ok=false`、退出码 1；`finally` 打了 `terminated smoke app` 但钩子判「App 仍在」→ 克隆 `RYTuh5` 未删、令牌件未抹；目录数 1→2。即落地内容第 4 条的由来 |
| 真实孤儿克隆被启动清扫清走 | 成立 | D 那一跑的汇总行 `scanned=2 removed=1 … removed=[…RYTuh5] skipped=[…0G3WQ7: recent]`；`RYTuh5` 是 A 留下的真孤儿（我把它拨成 7 小时前，并先抹了令牌与 `Chromium/`）；可用空间 +约 1.5 GiB |
| A2 正常退出（最终代码，完整一跑） | 成立 | 23:05:01–23:06:43。这一跑本身 `ok=true`（六阶段全过、`failedStages=0`、`runtimeProblems=0`），退出码 0；收摊日志依次 `terminated smoke app: pid=58745` / `remote-image-token.txt scrubbed` / `Chromium cache/storage scrubbed` / `clone removed at exit` / `clone evidence preserved: logs=…a2-normal.json.logs media=(none)`；报告 `cloneCleanup.removed=true, exitCode=0`；目录数 1→1，前后可用空间差 −35 MB（克隆建了又删，净零），零残留进程 |
| B SIGTERM（跑中发信号） | 成立 | 23:01:34 发 SIGTERM → 日志依次 `received SIGTERM; terminating the smoke app before exit` / `terminated smoke app: pid=51698` / `remote-image-token.txt scrubbed` / `Chromium cache/storage scrubbed` / `clone removed at exit` / `clone evidence preserved: logs=…b-sigterm.json.logs`；23:01:38 退出码 143；目录数 1→1；零残留进程、17595 空；留证目录内有 `diagnostics/*.jsonl` 与 `sidecars/image-gen-*.log` |
| K1 SIGKILL（脚本被杀） | 复现泄漏 | 23:02:51 `kill -KILL` 脚本 → 退出码 137、无出口钩子 → App（PID 55335，父进程变 1）与 sidecar（PID 55369，占 17595）成孤儿，克隆 `wDvKn8` 留在盘上；目录数 1→2，可用空间 −1.9 GiB |
| K2 下一跑的清扫 vs 活着的孤儿 | 成立 | 把 `wDvKn8` 拨成 7 小时前后另起一跑：汇总行 `scanned=2 removed=0 kept=0 skipped=2 skipped=[0G3WQ7: recent (20 min old) \| wDvKn8: in use (SingletonLock pid 55335 is alive)]`——**没删**；随后 `stopExistingMYStudioInstances` 守卫 `检测到漫影工作室实例正在运行,已中止` → `process.exit(1)` → 自己的克隆 `clone removed at exit`。孤儿与 17595 原样 |
| K3 收孤儿 | — | 对 55335 发 SIGTERM（先核其命令行带克隆目录名）→ App 退出并自己收掉 sidecar；17595 空；`wDvKn8` 根下的 `SingletonLock` 随正常退出消失 |
| A3 正常退出（最终字节，完整一跑） | 成立 | 23:26:39–23:28:34。这一跑 `ok=true`（`failedStages=0`、`runtimeProblems=0`），退出码 0；收摊日志 `terminated smoke app: pid=41232` / `remote-image-token.txt scrubbed` / `Chromium cache/storage scrubbed` / `clone removed at exit` / `clone evidence preserved: logs=…a3-normal.json.logs media=(none)`；报告 `cloneCleanup.removed=true, exitCode=0`；目录数 1→1，零残留进程 |
| B2 SIGTERM（最终字节，跑中发信号） | 成立 | 23:30:08 发 SIGTERM → `received SIGTERM; terminating the smoke app before exit` / `terminated smoke app: pid=45222` / 令牌与 `Chromium/` 抹除 / `clone removed at exit` / `clone evidence preserved: logs=…b2-sigterm.json.logs`；23:30:12 退出码 143；目录数 1→1，零残留进程、17595 空 |
| K5 再下一跑的清扫 vs 死掉的孤儿 | 成立 | 重新拨成 7 小时前：汇总行 `scanned=2 removed=1 … removed=[mystudio-project-workflow-run-wDvKn8] skipped=[0G3WQ7: recent (21 min old)]`；目录数 2→1，可用空间 +1.8 GiB；本场自己走到 `spawn EACCES` 出口，克隆照删 |

实弹读数口径：目录数 = `ls -d "$(node -e 'process.stdout.write(require("os").tmpdir())')"/mystudio-project-workflow-run-* | wc -l`；空间 = `df -k /System/Volumes/Data` 的 Available。全程基线 = 1（`0G3WQ7`），每一发结束后都回到 1。单个克隆的实占由 K1/K5 两发对出来：留下 −1.9 GiB、清走 +1.8 GiB。整段时间盘面可用量的净变化里混着别的会话的写入（同时段第一章成片合成在写盘），不作本役判据；本役看的是每一发紧挨着的前后差。

## 与简报 / 与 `3292262f3` 的差异（取舍）

- **开关名**沿用既有的 `MYSTUDIO_SMOKE_KEEP_CLONE=1`（简报写的是「如 KEEP_CLONE=1」）；保留时在任何出口都打印目录路径。
- **logs 无条件留**（`3292262f3` 只在失败场留）：简报写「删前把 logs/ 复制到留底或报告位置」没有限定失败场；13:10 那场通过跑的日志对「冒烟同型四败」恰恰有用。位置固定每跑覆盖，不累积。
- **留开 App 的那一场不抹凭据**（`3292262f3` 是出口一律抹）：可见模式通过后 App 故意留开，抹掉令牌会让留开的 App 远端桥 403、删掉 `Chromium/` 会毁它的配置目录。这一场改为克隆原样保留，App 退出后由启动清扫整删；`KEEP_CLONE` + 留开这一罕见组合凭据不会被抹，出口日志与报告 `cloneCleanup.appStillRunning` 点明。
- **启动清扫不动带保留标记的克隆**：下游契约（缩放探针只吃 `kept=true` 的种子）要求保留的克隆留得住。第一版我还让清扫对保留克隆抹凭据，属于加码，已收回。
- **6 小时**门槛：冒烟全程分钟级，远大于最长一跑。
- **根因修在共用模块**：`terminateSpawnedApp`「叫 terminate 却不保证进程已退」是根因，`self-media-ui-audit` 等调用方此前各自在调用后再等一遍才敢清目录。按用户令「按建议做完」修在共用模块，冒烟脚本里第一版的本地等待拆掉。其余调用方只多了一段有上限的等待（仅在 SIGKILL 兜底被用到时），未逐一真机实跑（见「边界与遗留」）。
- **文档**：简报约束「只改代码和必要的测试」。实际另改了文档——技能文档 AC6 那句补了「克隆出口会删、成片看 `<报告>.media/`」（否则该验收规则按字面不成立，随代码提交）；错题集三条、本记录、`prd.md` 一行指针随文档提交。

## 边界与遗留

- 可见模式通过后 App 留开的那场，克隆要等 App 退出**且**过了 6 小时后的下一跑才清；期间占约 1.3–2 GiB。
- 带保留标记的克隆永不自动清（含 `0G3WQ7`：另一任务留作「冒烟四败」取证，本会话给它落了标记，免得 02:51 后被清扫；不需要时删掉标记文件或直接删目录）。
- 共用模块 `terminateSpawnedApp` 的其余调用方（`smoke-desktop` / `self-media-ui-audit` / `video-workflow-smoke` / 缩放探针）没有逐一真机实跑：它们对改动的感受只是「SIGKILL 兜底被用到时多等一段（上限 2.5 秒）」，返回值都不取；`smoke-desktop` 属 `build-mac.sh` 装机冒烟，按仓规只能在打包时验。
- 第一跑 A 自身的 245 s 超时属「冒烟同型四败」一族（任务 `11-29-smoke-second-canvas-coldstart-timeout`），与本役无关；本役只看收摊后盘上剩什么。
- 实跑期间另一会话在跑第一章成片合成（ffmpeg 占 13 核以上，负载 30–80），起 App 的几发都等负载回落才发车。

## 文件清单（本会话改动）

- `apps/build/smoke/run-visible-workflow-smoke.mjs`
- `apps/build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs`
- `apps/build/smoke/smoke-process-lifecycle.mjs`、`apps/build/smoke/smoke-process-lifecycle.test.mjs`（根修 + 3 例）
- `.agents/skills/mystudio-workflow-integrity-testing/SKILL.md`（AC6 一句）
- `docs/错题集/Agent运维错题集.md`（SRC-12、SRC-13、TOOL-13）、`docs/错题集/README.md`（计数 67→70）
- `prd.md`「已知边界 7」末尾一句指针（该文件此前已静默 30 分钟并已提交，才加的这一行）
- 本件

盘上现状（实弹全部结束后）：`mystudio-project-workflow-run-*` 只剩 `0G3WQ7`（带保留标记）；本役自己产生的克隆（`RYTuh5`、`wDvKn8` 及各跑当场删掉的）全部不在；无 App / sidecar / 冒烟进程残留，17595 空。

工作区与证据（不入库）：`.tmp/smoke-clone-cleanup-1129/`（各发日志 `run-*.log`、前后读数 `run-*.meta`、在跑快照 `run-*.snapshot`、突变日志、演练日志）；报告与留证在 `apps/output/automation/clone-cleanup-1129-*.json*`（被 `.gitignore` 忽略）。

## 落地记录

- 代码 + 测试 + 技能文档一句：`8bd87fb1e`（5 件，+1097/−104）。提交前 `detect_changes`（暂存范围）= 5 文件 100 符号、受影响流程 0、风险 low，无 partial/truncated；`commit_gate.sh` 双向对账 PASS，pre-commit 三样（tsc / eslint / design-lint）绿。
- 文档：`29007f8d7`（本件、`prd.md`「已知边界 7」指针行、错题集 SRC-12 / SRC-13 / TOOL-13 与计数，4 件）。提交前 `detect_changes`（暂存范围）= 4 文件 0 符号。
- 补检更正（用户问「没其他问题了吧」后的复查）：本件 GitNexus 条与「文档」取舍条两处说法过期（仍写着未提交 / PARTIAL / `waitForProcessExit`），已改；并在已提交的字节上把两条免 App 出口再实弹一遍——`spawn EACCES` 与克隆函数建目录后抛错均 `clone removed at exit`、目录数 1→1。更正随其后的文档提交。
- 归档前补修：`655220ca7`（2 件，+179/−12；独立复核员 22:30 轮留给本会话的两条：路径校验先 `resolve`、契约硬化；提交前 `detect_changes`（暂存范围）= 2 文件 3 符号、受影响流程 0、风险 low）。
- 归档搬迁：`c6bfe9c24`（任务目录移入 `archive/2026-11/`，含证据件 `research/archive_precheck_20261130.md`；另一在办任务 `implement.jsonl` 里指向本任务的路径随迁）。
- 会话日志：`7220d57f7`。
- 记录读数同步：`d72cdf247`。
- 推送：1130 07:4x 用户令，本机直连 `git push origin main` 成功（`a4e15bf29..d72cdf247`，9 笔＝本会话 7 笔＋主会话 2 笔 `3292262f3` / `89cbfb435`；推前核：纯快进、17 个文件、最大对象 161 KB、`fsck` 通过、新增行无令牌/密钥字面量）；`git ls-remote origin refs/heads/main` 读数 = 本地 HEAD。本行所在的文档提交随后推送到同一远端。
