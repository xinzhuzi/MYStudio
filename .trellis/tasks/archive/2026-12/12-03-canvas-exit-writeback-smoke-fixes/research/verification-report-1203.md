# VERIFICATION REPORT:画布返回入口 / 回写项退避 / 冒烟脚本 stderr(1203)

任务:`.trellis/tasks/12-03-canvas-exit-writeback-smoke-fixes`。执行环境:macOS(darwin 27.2.0 arm64),主树,多会话共享工作树。
所有读数取自实际执行输出;最终一轮日志原件在本档同目录 `gates2-095104/`、`gates-092334/`(脚本域 Python 测试与行数门在这份)。

## 一段:改动面相关测试(第二轮评审处置之后复跑)

| 命令(在 `apps/` 下,另注明者除外) | 结果 |
| --- | --- |
| `npm run test:related -- <8 个改动文件>` | 退出码 0;19 个文件 / 397 个用例全过 |
| `npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/studio frontend/components/panels/comfyui frontend/lib/comfyui frontend/components/Layout.test.tsx` | 退出码 0;120 个文件 / 2017 个用例全过 |
| `node --test apps/build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs`(仓库根) | 29 过 0 败 |

## 二段:类型检查 / lint / 行数 / 脚本域

| 命令 | 结果 |
| --- | --- |
| `node_modules/.bin/tsc --noEmit -p frontend/config/tsconfig.json` | 退出码 0 |
| `npx eslint --max-warnings 0 <4 个非测试改动件>` | 退出码 0 |
| 钩子同款全仓:`node_modules/.bin/eslint . --max-warnings 0` | 退出码 0 |
| 钩子同款全仓:`node build/scripts/design-lint.mjs` | 退出码 0(error 0 / warn 既有) |
| `python3 apps/build/scripts/file_size_gate.py`(仓库根;09:24 读数) | 退出码 1:**本任务改动件无一进 WARN/HARD**;红的是别的会话的 3 件(`use-storyboard-h3-video-batch.ts` 925、`h3-shot-video-workflow.ts` 838、`shot-plan.ts` 830)。`ComfyCanvasStudio.tsx` 797 行(WARN;795→797 是别的会话的提交,本任务对它 git diff 为空) |
| `npm run test:py -- --domain build_scripts`(09:24 读数;之后冒烟脚本未再改) | 退出码 0;109 passed, 3 subtests passed |

## 三段:新测试「见过红」

| 测试 | 怎么见红 | 读数 |
| --- | --- | --- |
| `useCanvasStageExit.test.tsx`「卸载后以画布阶段重挂」「按项目记」 | 在旧实现(ref 记在组件实例)上跑 | 2 条红(`assets` ≠ `novel`),改实现后绿 |
| `useCanvasStageExit.test.tsx`「手册没选时点返回不弹拒绝提示」 | 变异:门禁没过的去向改回默认 | 红(`storyboard` ≠ `manuals`),还原后绿 |
| `useCanvasStageExit.test.tsx` 挂载点契约(只钉边界) | 变异拷贝上去掉任一处 `onExitCanvas` | 逻辑判假(红);多行排版判真 |
| `ComfyCanvasSwap.test.tsx`「未运行持续满防闪延时才出钮」「挂载首拍 false 随即改口 true → 不闪现」「引擎起停」 | 变异:去掉延时、立刻置可见 | 4 条红(「改口前的窗口里不得出钮」等),还原后 10 条绿 |
| `comfy-bridge-writeback-consumer.test.ts`「退避计数不跨项目继承」 | 关掉修复那一行 | 红(提示 2 条 ≠ 3 条),恢复后绿 |
| `ComfyCanvasStudio.running-signal.test.tsx` 三条真身信号用例 | 同目录临时拷贝里抽掉上报行(原件不动,脚本 `signal_mutation_check.py`) | 3 条红;原件 3 条绿 |
| 契约「每份报告带 appStdioLog」 | 变异拷贝上抹掉抛错路径那份的路径字段 | 第 4 处判假(红);变量整体改名后各断言仍真 |

## 四段:改动面安全检索

对「已跟踪件 diff 的新增行 + 新件全文」按令牌/密钥/命令执行/内联 HTML 等模式检索:命中 2 处,均 benign——契约测试行为例里的 `node:child_process` 导入(跑自己的 `process.execPath`,定参)、信号用例里的远端地址字面量(文档保留地址段 `192.0.2.10`)。无密钥、无令牌值、无绝对路径。

## 五段:diff 自查

逐行读过非测试源码 diff(`index.tsx` 3 处、`ComfyCanvasSwap.tsx`、`comfy-bridge-writeback-consumer.ts`、`run-visible-workflow-smoke.mjs`)。发现并处理:无遗留。

## 六段:独立评审

- 第一轮(09:10 回报):必改 2、意见 6,全部处置(见 prd.md「评审记录」)。
- 第二轮(09:5x 回报,只审增量):无必改、意见 7,处置见 prd.md;其中「返回钮闪现」已修(400ms 防闪)。评审上限用完。

## 七段:图变更检查与提交

索引增量刷新(`GITNEXUS_FTS_CJK_SEGMENTATION=bigram GITNEXUS_ATOMIC_INCREMENTAL=1 node .gitnexus/run.cjs analyze --embeddings 0 --index-only`):09:28→10:35,`Repository indexed successfully (4019.6s)`,`analyze rc=0`,224,895 节点 / 270,628 边。耗时几乎全在「给全部节点算语义向量」(`--embeddings 0` 关掉了 5 万节点上限),期间进程 80–93% CPU,不是死锁。刷新后完整性检查:索引未写坏,但有 6 个文件在建立之后改过(本任务 4 个 + 别的会话 1 个测试件等)。

detect-changes(`--scope staged`,私有索引只装本任务的件,按提交范围分三次):

| 提交范围 | 结果 |
| --- | --- |
| 返回钮 6 件 | 完整(非 PARTIAL):47 个符号、受影响流程 10 条(都经 StudioView 枢纽)、风险 high |
| 回写退避 2 件 | 完整(非 PARTIAL):36 个符号、受影响流程 0、风险 low |
| 冒烟日志 2 件 | PARTIAL:冒烟脚本本身 5 个符号已映射、受影响流程 0;**唯一映射不上的是契约测试文件里改动的那几段**——落在匿名 `test()` 回调里,不对应任何已索引符号,重建索引也改变不了;该文件的改动由本人逐行看过,只是新增测试 |

风险 high 的处置:动手前已对枢纽 `ComfyCanvasStudio` 报过 HIGH 并按「主文件零改动、回调可选、逻辑独立成钩子」设计;两轮独立评审;宽域 2017 用例;装机版真机亲眼核(见上表)。

提交(`commit_gate.sh`,husky 钩子三段全过,每笔件集==清单):

| 提交 | 内容 | 件数 |
| --- | --- | --- |
| `0f2a10a74` | fix(studio):画布占位页补「返回」钮 | 6 |
| `32ddd168d` | fix(comfy-bridge):回写落账失败后按 5→10→20→40→60 秒退避并给提示去重 | 2 |
| `df3eba053` | fix(smoke):工作流冒烟把应用 stdout/stderr 落到 `<用户数据目录>/logs/app-stdio.log` | 2 |

推送:`git push origin df3eba053:refs/main` → `5b94f7939..df3eba053`,`ls-remote` 定谳远端 main=`df3eba053`。本地分支上别的会话已提交未推送的 9 笔是这三笔的祖先,随之一并入远端。

## 八段:同步 Windows(用户令;`deploy-dual.sh --skip-mac --skip-push`,10:40:48–10:43:30)

| 阶段 | 结果 |
| --- | --- |
| 前置 | 远端 main==Mac HEAD;Windows 应用进程 0、引擎队列 0/0;那边仓库 HEAD `500c94d01`、脏件 1(未跟踪的构建产物) |
| B1 拉取 | `git pull` 后 Win HEAD==Mac HEAD(`df3eba053`) |
| B2 构建 | 成功(110s) |
| B3 停旧 | 引擎 PID 40872、43356 已停 |
| B4 装机 | robocopy `/MIR` 成功(exit=3);reseed 标记已落(files=878) |
| B4.5 节点 | my-nodes 已同步(exit=3);引擎侧多出 2 件是旧一轮带哈希名的 `web\\workbench\\assets\\index-*.{mjs,css}`,按「只增不删」保留 |
| B4.6 数据 | 道劫数据四件与种子一致,无需拷贝(SYNCED=0) |
| B5/B6 引擎 | 15 秒就绪,ComfyUI 0.46.3;`MyQi21SpeedSelect`、`KSampler` 在册 |
| B7 令牌 | Windows 侧令牌已同步到 Mac 的 comfyui 家(值不打印) |
| B8 拉起 | 应用已在桌面会话拉起(进程数 3) |
| 部署后核对 | Win HEAD==Mac HEAD;Windows 构建产物 `app.asar` SHA-256 == 安装目录 `app.asar`(`0F9D4956…`) |
| 收尾 | `E:\\IP\\tmp` 三件垫片已清;**Windows 构建日志没取回**(取回时 `tr` 遇到非法字节序列中断,0 行落盘后垫片仍被清掉)——构建成功以 deploy-dual 自己的轮询结论为准 |

**两机包内容口径不同**:Mac 包=打包时的工作树(含别的会话未提交的风暴/驳回行/E2BIG 三项修复);Windows 包=已提交并推送的代码,**不含**那三项未提交修复。

## 没跑的(如实)

- `npm run test:all`:末段含打包链与桌面冒烟(`build:mac` 已单独跑过),且共享树上别的会话在途件会让它红。以本报告一段、二段的定向与宽域读数代替。
- `npm run verify:installed`:它会整链重跑一遍覆盖安装+装机冒烟;改用直接的 asar 哈希对拍 + 签名/证书核验(结果见 prd.md 装机验证读数)。
- 返回钮「引擎运行后不出」的真机画面:克隆里引擎起不来,看不到;由组件用例与真身信号用例把守。
