# 第三期收尾记账(1203 上午·主会话建议、用户令「按照你的建议去做完」)

> **记账说明**(记账员=任务档收口员,派单 1203 13:06;工作流 run `dwfrun-c9f3eb90-ab2e-49d7-9dcf-82cf325ebebd`「第三期收尾:按建议做完」):本件只记过程与读数;结论与指针在 `prd.md` 文末「1203 上午·按建议收尾」。读数来源逐处标明——
> - **〔施工〕**=各施工役的提交说明(`git show -s --format=%B` 原文,九笔记账员逐笔读完)与施工员返回;**〔评审〕**=评审/复审役返回;**〔勘察〕**=预看成片勘察员返回;**〔分诊〕**=收官门分诊员返回;
> - **〔脚本〕**=工作流脚本节点的返回(本机工作流运行库 `dwf_node.result_json`,记账员只读打开;这类节点盘上没有独立日志文件);
> - **〔r4〕**=`research/real-machine-acceptance-1203-r4.md`(复验员原文 100 行;记账员只读核对、一字未改,随本笔入库);**〔克隆〕**=`research/clone-chapter-ac-t3-2-1203.md`(同上,36 行);
> - **记账员实跑**只见 §11;机器门、打包、真机一律未复跑。
>
> 施工/评审/勘察/分诊的完整返回取自运行库同节点(节点号随文注)——派单通知里这些返回有多处被截断,全文以运行库为准。同一 run 里另有一个与本单无关的节点(#546122,别的役的探测),记账员映射节点时只扫到其首行,未读全文、未采用其内容。

## 0 一览

| 块 | 提交(时间) | 结论 | 评审终态 | 进度板 |
|---|---|---|---|---|
| 仓库卫生五项 | `3f0f604ff`(07:37:08)`0bdbc1cd6`(07:39:52)`6e4bce061`(07:41:26) | 项1/2/3 落库;**项4 IPC 契约红未闭合**(修法在他会话未提交在途改动里,HEAD 仍红);项5 根目录 13 件已删(无代码可提交) | approved、必改 0、意见 9 | 施工=通过;评审=通过;命令核对=通过 |
| 画布收尾五项 | `6cee43883`(07:38:09)`6c2518b81`(07:40:53)`0ff4e6a5c`(07:43:15)`e638aba04`(07:48:15) | 五项全落库(项1+项2 合一笔) | approved、必改 0、意见 11 | 施工=通过;评审=通过 |
| 预看成片两条 | `1bf807e4f`(08:58:28)`b4817ecf4`(10:31:16) | 再开耗时、读句柄均已修;**两条真机读数均未量** | 一轮**不通过、必改 2** → 二轮修到 → 复审 approved、必改 0、意见 11 | 两条遗留=通过 |
| 收官门 `test:all --skip-release` | — | **exit=1**:focused-tests/typecheck/lint/python-tests 四段过,hygiene 段红(file-size、arch-layer-gate),其后 test/smoke 两段未跑 | 分诊:逐件落他会话未提交在途件,无一归本轮 | 分诊=通过;**收官门与全量测试=待用户** |
| 全量测试 `npm test` | — | 2 failed / 1025 passed / 13 skipped(1040 件);6 failed / 11186 passed / 36 skipped(11228 例) | 同上 | 同上 |
| 冒烟 `smoke:aitoearn-upgrade` | — | exit=0 | — | — |
| 打包与装机 | — | 静默门 12:01:01 → `build-mac.sh` exit 0 → 装机 asar `11ac2d2011131113…` 与构建产物逐字节同 | — | 打包装机=通过 |
| 真机复验 r4 | — | 装机核对过;②–⑥ **全部未量**(用户回机,实例从未启动) | — | 真机复验=通过(仅①装机核对) |
| 一次性测试章量法(AC-T3-2) | — | **未量**(前置「用户仍离开机器」不满足) | — | **跳过** |
| prd.md 瘦身搬家(第一步) | `f3a9d9e9f` | 过程记录 299 行搬入三件;prd.md 204,802→111,099 B,仍超 32,768 B 注入线 | 脚本核对 missing=0(口径见 §9) | — |

九笔区间 `3f0f604ff^..b4817ecf4` 恰为这九笔,`git diff --shortstat` = 13 files changed, 681 insertions(+), 80 deletions(-);九笔均为 HEAD 祖先、均在 `origin/main`(记账员 `git merge-base --is-ancestor` 与 `git branch -r --contains` 逐笔核)。进度板状态取自运行库 report 节点(「收尾事项进度」板的卡片态)。

## 1 仓库卫生五项

### 1.1 项1 打包产物里的测试副本不再被扫——`3f0f604ff`(1 件 +16:`apps/frontend/config/vite.config.ts:56-71`)

- **做法〔施工〕**:`test.exclude` = 派单五项默认重述 + `release/**` + `out/**`。
- **先红后绿〔施工;记账员抽读在盘日志汇总行同数〕**:改前 `cd apps && npx vitest run --config frontend/config/vite.config.ts release/build`(07:28:56,HEAD `5b94f7939`)→ Test Files 1 failed / 21 passed(22)、Tests 23 failed / 301 passed(324)、exit=1,23 败全在 `release/build/mac-arm64/…/workbench-build.test.mjs` 副本(`r4-1-before-release-build-run.log`);改后同一命令 → 「No test files found, exiting with code 1」(vitest 对零测试文件的默认口径;`r4-1-after-release-build-run.log`)。`vitest list --filesOnly` 1060 → 1038 件,差集 22 件全在 `release/build/**`(mac-arm64 12 / win-arm64 6 / win-x64 4),新增 0;`apps/build/` 下 78 件同数;`build-scripts.test.ts` 97/97。
- **与派单预估不符〔施工〕**:派单预估 1059→1058(减 1),实测减 22;施工员改前基线 1060 与派单 07:02 的 1059 差 1 未能对上。
- **口径偏离〔施工〕**:装机 vitest 4.1.11 的默认排除只有 `**/node_modules/**` 与 `**/.git/**`,派单所列后四项是 ≤3.x 时代的默认;照派单字面全写(对现有 1060 件零命中),来历写进注释与提交说明,是否精简由主会话裁。
- **impact〔照录提交说明〕**:`impact --uid File:apps/frontend/config/vite.config.ts --direction upstream` = risk LOW、impactedCount 9(全是文档引用)、epistemic exact、非 PARTIAL;文件内无函数/类/方法符号(仅 2 个 const + File 节点),本次未改任何可调用体。
- **detect_changes〔照录提交说明〕**:提交说明末行原文=「detect-changes 读数解析失败(见原始日志)」;真实读数〔施工回报与在盘日志 `r4-1-detect-changes-staged.log`〕= exit 1、PARTIAL RESULT: … No symbols mapped for changed source files: apps/frontend/config/vite.config.ts(配置件对象字面量,索引内无对应符号)。禁 amend,提交说明未改写。

### 1.2 项2 D-10 少的一枚钉补上——`0bdbc1cd6`(1 件 +1:`apps/frontend/config/build-scripts.test.ts:1014`)

- **来由**:补修复审指出 D-10(`3412b21cf`)只同步了调用点字面量,没锁依赖注入后的真默认值(`apps/build/smoke/smoke-focus.mjs:5` `run = spawnSync`)。
- **先红后绿〔施工;记账员抽读日志同数〕**:红=先加钉,再临时把 `smoke-focus.mjs:5` 的 `run = spawnSync` 改成 `run = execSync` → AssertionError: expected … to contain 'run = spawnSync',落点 `build-scripts.test.ts:1014:25`,Tests 1 failed / 96 skipped(97),同一改动下 :1013 旧钉不报(`r4-2-red-focus-helper-mutated.log`);随即复原(该件 sha256 与改前及 HEAD 同值,`git status --porcelain` 为空);绿=复原后整件 97 passed(97)、exit 0(`r4-2-green-build-scripts-test.log`)。`apps/build/smoke/` 下源码零改动。
- **impact〔照录提交说明〕**:改动落在 it(...) 匿名回调内,索引内无对应符号(该文件只索引 4 个具名助手函数);`impact --uid File:apps/frontend/config/build-scripts.test.ts --direction upstream` = risk UNKNOWN、impactedCount 0;文字补证:`git grep` 只有技能文档与任务档的运行命令引用,无代码 import。
- **detect_changes〔照录提交说明〕**:exit 1,旗标横幅原文「PARTIAL RESULT: changed-symbol or process mapping is incomplete. Do not read this as a clean pre-commit check. / No symbols mapped for changed source files: apps/frontend/config/build-scripts.test.ts. Rebuild the index and inspect the diff; retry alone may not resolve missing or out-of-range symbols.」(测试件落在 unmapped 的已知形态)。

### 1.3 项3 scripts-hygiene 既有红走豁免通道——`6e4bce061`(1 件 +2/−1:`apps/build/scripts/scripts-hygiene-exemptions.json:217`)

- **来由〔照录〕**:`python3 apps/build/scripts/scripts_hygiene.py --json` 红——hits=[{file: mistake_notebook_consolidate_1126.py, pattern: MMDD}]、exempt_count=213、exit 1;收官门 hygiene 段因此带红。定性=既有红(11-26 错题集归总役产物,11-27 入库 `2e4297b03`,`docs/错题集/README.md:36` 按路径引用);按单不改名、不搬,走既有豁免通道。
- **先红后绿〔施工;记账员抽读日志同数〕**:改前 ok=false、hits 1、exempt_count=213、exit 1(`r4-3-before-scripts-hygiene.json.log`)→ 改后 ok=true、hits=[]、exempt_count=214、exit 0(`r4-3-after-scripts-hygiene.json.log`);`--selftest` 0 failure;`npm run lint:scripts` 绿。〔脚本〕08:06:28 命令核对同数(ok true、exempt_count 214、exit 0;节点 #545534)。
- **未证实项〔照录〕**:派单称「别的会话的看护脚本按路径调用它」——全工作树与 .tmp/.claude/.agents/.codex/Library 搜到的引用只有本件自引用(:191)与 README:36,没有看护脚本调用方;处置(登记豁免)不受影响。
- **impact〔照录〕**:纯数据件(JSON 表加一行),不涉函数/类/方法,无 impact 符号目标。
- **detect_changes〔照录提交说明〕**:提交说明末行为「GitNexus detect-changes --scope staged: exit 0, 无 JSON,旗标横幅原文:」后接空行;真实读数〔施工回报与 `r4-3-detect-changes-staged.log`〕= exit 0,「Diff touched 1 file(s) but no indexed symbols overlap those hunks — not a clean tree.」
- **提交纪律〔施工〕**:动手时暂存区有他会话 2 件预暂存,到 add 时对方已提交走,未进本笔(`r4-3-commit.log`)。

### 1.4 项4 IPC 契约红——未改代码,未闭合(无提交)

- **查明〔施工〕**:缺的不是处理器映射,是 preload 暴露面把 `comfy-workbench:bridge-action` 重复 invoke 了两次(`apps/frontend/electron/preload/preload.ts:214` 镜像别名 + `preload-runtime.ts:333` 正身);引入提交=`0bc9ead81`(12-01 07:26 fix(preload) P6 装机验收定谳缺陷修复;逐 ref 导出实跑:`e03de676b` 与 `0bc9ead81^` 均 2/2 绿,`0bc9ead81` 起 1 failed);主进程处理器只有一处(`main-workbench-chapter.ts:596`)。
- **读数〔施工;记账员抽读日志同数〕**:HEAD(`6c2518b81`)干净导出跑 `main-ipc-contract.test.ts` → 1 failed:「keeps every preload invoke mapped to a registered channel」expected […(209)] to have a length of 209 but got 210(`r4-4-head-export-ipc-contract.log`);工作树同命令 → 2 passed(07:41 与 07:47 两次)——绿来自他会话未提交在途改动(别名改为引用 preload-runtime 导出的同一对象;`r4-4-worktree-ipc-contract.log`)。〔脚本〕08:06:30 工作树同命令 2 passed(节点 #545542),进度板「卫生命令核对」记「IPC 契约=true」——**该 true 是工作树读数,不是 HEAD 读数**。
- **为何不修〔施工〕**:正位修复面(preload.ts / preload-runtime.ts 及配套 preload-surface.test.ts)与测试件本身都带他会话未提交在途改动,且在途改动里已是正确修法;按纪律不碰;没有改测试迁就缺口,也没有另起只改 preload.ts 的提交(同一行就是对方的在途改动)。
- **评审〔评审 #545487〕**:approved,但列为「项4·未闭合,须主会话接手」——HEAD(`e638aba04`)干净导出仍 1 failed / 1 passed;修法确在 preload 侧(把在途的 comfyWorkbench dedupe hunk 单独打到干净导出、不带 MCP 改动即 2/2 绿),须主会话催其落库;**验收=落库后干净导出该件 2/2 绿;在途改动若被丢弃则红留存**;在途改动的作者归属评审无法直接证实(仅 mtime 07:29:05 / 07:29:45)。
- **记账员现态核(13:3x 只读)**:preload.ts、preload-runtime.ts、preload-surface.test.ts、main-ipc-contract.test.ts 四件仍 ` M` 未提交;`git show HEAD:` 的 preload.ts 与 preload-runtime.ts 各含 `comfy-workbench:bridge-action` 1 处——**截至记账时 HEAD 仍红**(记账员未复跑该测试件)。

### 1.5 项5 仓库根 13 件垃圾——已删,无代码可提交

详见 §8。

### 1.6 卫生评审与其余意见〔评审 #545487〕

- **结论**:approved、必改 0、意见 9。核对记录:三笔各只动 1 件且与自报一致;项1 评审复跑 `vitest list`=1038 件、零误伤;项2 在临时导出里改 `execSync` 即 :1014 红;项3 内存里摘掉豁免即复现红(213/MMDD)。
- **非拦门意见(均未处置,交主会话)**:(a) 项1 `test.exclude` 没有字面量锁,建议在 `build-scripts.test.ts` 补 `toContain` 锁 `release/**`、`out/**`;(b) `release/**`、`out/**` 相对 vitest root=cwd 生效,现行三入口都锚定 `apps/`,从仓库根裸跑会退回扫包;花括号项会吞掉日后 `vite.config.test.ts` 式命名的测试;(c) 项5 备份只此一份且在 gitignore 的 .tmp 下,要长期留底宜再挪一份;(d) 提交 `3f0f604ff`、`0bdbc1cd6` 的 detect-changes 为 PARTIAL,索引未刷新;(e) 范围外顺带发现(非本次引入):`main-ipc-contract.test.ts:305` 缩进错位、`:316-320` 残留调试 `console.log('DIFF …')`;`build-scripts.test.ts:98` 无条件读 `.trellis/spec/frontend/quality-guidelines.md`,干净检出即 ENOENT。
- **评审未复跑(如实)**:全量测试、项1「改前红 23 败」(只核了施工员日志)、detect-changes(已无暂存)、13 件的 lsof(只读自清单)。
- **卫生组 GitNexus 新鲜度〔施工〕**:`gitnexus_freshness_check.py --strict` exit 1(索引后 20 件变过:改 17 / 新增 3,落后 HEAD 3 笔),按单未刷新。

## 2 画布收尾五项

### 2.1 项1+项2 返回钮边界残留、点行没传行下标——`6cee43883`(2 件 +199/−4:`stage-ui/detail.js`、`detail.test.mjs`)

- **做法〔施工〕**:项1=`showRequest` 的 chapterShots 对齐兜底分支对不上镜渲染清单时,同步 `current.degradeHTML`=这份已渲染 HTML(`detail.js:1134-1139`),返回恒回到屏上刚才那份;项2=`onRootClick` 的 shot-detail 分支把行上 `data-idx` 带进 `resolveDetailRequest`(`detail.js:1300-1306`),表格态与整页清单态同一分支;新增测试面 `handleRootClickForTests`(`detail.js:1351`,零 DOM)。
- **先红后绿〔施工;记账员抽读日志同数〕**:基线 100/100(`r4-stage-ui-baseline.log`);红=加 5 个新例未修 105 例 100 pass / 5 fail(`r4-item1-item2-red.log`:评审①两例「返回=屏上刚才那份 B」实得 A;评审②两例 2s 超时;评审②契约 1 例);项1 单修后 102 pass / 3 fail(`r4-item1-green.log`);两项都修 105/105(`r4-item1-item2-green.log`;复原后与收尾复跑同,`r4-final-stage-ui.log`)。变异复核:注掉 `detail.js:1138` 的 degradeHTML 同步行 → 103 pass / 2 fail 恰评审①两例(`r4-item1-mutation-red.log`);去掉 idx 行 → 102 / 3 恰评审②三例(`r4-item2-mutation-red.log`);均已复原。扫 stage-ui 源码的 web 级例 73/73。
- **impact〔照录提交说明〕**:showRequest LOW(6 件)/ resolveDetailRequest LOW(5)/ chapterListHTML LOW(9)/ onRootClick@detail UNKNOWN(索引只记到 addEventListener 的引用,文字搜索确认挂载仅 detail.js 一处)。
- **detect_changes〔照录提交说明〕**:「PARTIAL RESULT: changed-symbol or process mapping is incomplete. Do not read this as a clean pre-commit check. / No symbols mapped for changed source files: apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs. Rebuild the index and inspect the diff; retry alone may not resolve missing or out-of-range symbols. / Changes: 2 files, 4 symbols / Affected processes: 0 / Risk level: unknown(测试件落在 unmapped 属已知形态)」;strict 新鲜度检查红:索引后 20 件变过(17 改 3 新),逐件核过全是他会话在途件,本笔两件内容与索引一致;索引未刷新。

### 2.2 项3 `BridgeLastAction` 补 `note?: string`——`6c2518b81`(2 件 +5/−3:`comfy-sidecar-bridge.ts`、`ComfyCanvasStudio.tsx`)

- **做法〔照录〕**:类型补 `note?: string` 并带用途注释(`comfy-sidecar-bridge.ts:637-639`);组件去掉就地交叉类型与「该类型件不在放行范围」过时注释,改用正式类型。纯类型面改动,零运行时变化。
- **读数〔照录〕**:4 files 133 passed;`npm run typecheck` exit 0;`npm run lint` exit 0。评审交叉类型去干净(全 frontend 搜 `BridgeLastAction &` / `& { note` 零命中)。
- **impact〔照录〕**:BridgeLastAction UNKNOWN(类型别名,图上零调用方;文字搜索=仅 comfy-sidecar-bridge.ts 与 ComfyCanvasStudio.tsx 引用,补可选字段=向后兼容放宽);**ComfyCanvasStudio HIGH**(上游 ComfyWorkspace / ComfyCanvasSwap / StudioView,组件挂载面;本笔只改类型注解,不动运行时)。
- **detect_changes〔照录〕**:「Changes: 2 files, 6 symbols / Affected processes: 0 / Risk level: low」(非 PARTIAL);strict 新鲜度检查红,索引未刷新。

### 2.3 项4 画布来源 JSON 被拒文案只改不指路(D-12)——`0ff4e6a5c`(2 件 +14/−3:`useWorkflowNodeEditor.ts`、`.test.tsx`)

- **做法〔照录〕**:`saveWorkflowNodeDocument` 的 canvas 来源 storyboardTable JSON 拒绝文案,末句「分镜 JSON 不在画布改」改为「分镜 JSON(Remotion 分镜源数据)目前没有直接编辑的入口」(源码 `useWorkflowNodeEditor.ts:146`,括号为全角);前两句与「请粘贴分镜表文本保存」原样保留;控制流零变化(仍抛 Error、零写)。测试改为捕拒绝原因逐句钉(前两句在、新末句在、旧句不在;`.test.tsx:553-558`)。
- **先红后绿〔照录〕**:红=1 failed / 16 passed(实得旧末句;`r4-item4-red.log`)→ 改文案后相关件 6 files 139 passed(`r4-item4-green.log`);`npm run typecheck` exit 0;`npm run lint` exit 0。
- **impact〔照录〕**:**saveWorkflowNodeDocument HIGH**(上游 runCanvasStageDocSave / saveWorkflowNodeEdit / StudioView.onStageDocSave / useWorkflowNodeEditor / useWorkflowViewModel——保存管线主入口;本笔只动一句拒绝文案与注释,不动控制流)。
- **detect_changes〔照录〕**:「PARTIAL RESULT: … No symbols mapped for changed source files: apps/frontend/components/panels/studio/useWorkflowNodeEditor.test.tsx. … / Changes: 2 files, 1 symbols / Affected processes: 2 / Risk level: unknown」。
- **HIGH 风险〔施工,未豁免〕**:ComfyCanvasStudio 与 saveWorkflowNodeDocument 两个符号 impact=HIGH,均已先报;本役对前者是类型注解与纯搬运、对后者只动一句拒绝文案与注释,均不改控制流。

### 2.4 项5 `ComfyCanvasStudio.tsx` 拆到硬线以下(D-13)——`e638aba04`(2 件 +86/−60:`ComfyCanvasStudio.tsx`、新件 `comfy-canvas-bridge-actions.ts`)

- **做法〔照录〕**:850→795 行。新模块 `comfy-canvas-bridge-actions.ts`(81 行)= `openRemotionStudioIntoCanvas` 文档+函数体逐字搬入 + `consumeSidebarActions` 的 onResult 体搬成 `pushBridgeActionResult`;组件只改 import / 转发导出 / onResult 一行,并删去随之失去用途的 `useEditingStore` import;`useCallback`/`useEffect` 依赖数组与 hooks 调用顺序零改动;既有测试件零改动。
- **为何只搬两处〔施工〕**:`handlerFor` 动作映射与工作台通道被 `ComfyCanvasStudio.test.tsx` 三处源码契约钉在组件件源文本上,整组搬走必红(改绿要改断言,单据不许);没选纯类型件是因为 `arch_layer_gate` 把只经 `import type` 可达的生产文件记为「新增不可达」并 exit 1。
- **读数〔照录〕**:8 files 124 passed(测试件零改动;收尾复跑 11 files 200 passed);`npm run typecheck` exit 0;`npm run lint` exit 0;`design-lint` 1599 文件 error 0 / warn 13(拆分前 1598 / 0 / 13)。`file_size_gate.py --json`:HARD 3 件全是既有超线件(use-storyboard-h3-video-batch 925、h3-shot-video-workflow 838 均[豁免超封顶]、shot-plan 830;工作树里带他会话在途改动,本役未碰),`ComfyCanvasStudio.tsx` 795 降为 WARN。`arch_layer_gate.mjs`:exit 1=新增不可达 3 件全是他会话在途未跟踪新件;越层边新增 0;新模块经组件运行时 import 可达。搬运核对:脚本比对搬出函数(文档+体)与提交前原文逐字相同、onResult 十条核心语句逐句相同。〔脚本〕08:06:28 命令核对 `file_size_gate.py` 同数(节点 #545536:exit 1,HARD 3 件,`ComfyCanvasStudio.tsx` 795 WARN)。
- **impact〔照录〕**:ComfyCanvasStudio HIGH(上游 ComfyWorkspace / ComfyCanvasSwap / StudioView;本笔纯搬运)、consumeSidebarActions LOW(5)、openRemotionStudioIntoCanvas LOW(1)。流程瑕疵〔施工自报〕:项5 两个内部符号的 impact 是改后补跑的;外层组件的 HIGH 是改前跑的。
- **detect_changes〔照录〕**:「PARTIAL RESULT: … No symbols mapped for changed source files: apps/frontend/components/panels/comfyui/comfy-canvas/comfy-canvas-bridge-actions.ts. … / Changes: 2 files, 3 symbols / Affected processes: 0 / Risk level: unknown(新模块未入索引,属已知形态)」。

### 2.5 画布收尾评审核对记录与意见〔评审 #545482〕

- **结论**:approved、必改 0、意见 11。四笔逐笔 `git show` 读完,受评 7 件工作树=HEAD;评审复跑 `node --test …/stage-ui/`=105 pass / 0 fail,临时副本注掉 `detail.js:1138`=103 过 / 2 败恰评审①两例,去掉 `detail.js:1306` idx 行=102 / 3 恰评审②三例(均已复原);两条入口都带行上 `data-idx`(`detail.js:357`、`:388`);`npm run typecheck` exit 0;14 files 232 passed;`design-lint` 1599 文件 error 0 warn 13;web 级 7 件 `node --test` 130/130;行数 795<硬线 800。
- **非拦门意见(均未处置,交主会话)**:(③)**注释失实**——`comfy-sidecar-bridge.ts:637-638` 的 `note` 用途注释写「以及画布来源的拒绝原因等附注」,与代码不符(拒绝原因走 `message` 不走 `note`:comfy-bridge-action-consumer.ts:147 → comfy-canvas-bridge-actions.ts:31/33 → doc.js:387),建议改成「对号键=动作 note(人审/文档保存=暂存 saveId);拒绝原因经 message 回显」,免得后人往 note 里塞原因冲掉 saveId 对号(F-2 回归);(⑤)小疵——`comfy-canvas-bridge-actions.ts:14` 的 `BridgeAction` 类型别名与 `comfy-bridge-action-consumer.ts:4` 逐字重复,`comfy-sidecar-bridge.ts:644-646` 注释是旧役口径;(①)表格态残留=既有行为、非本轮引入,生产同源数据下不可达(只有测试夹具到得了);GitNexus 索引落后(45 件变过、behind 10 commits),四笔中三笔 detect-changes 为 PARTIAL,建议刷新索引后对 `6cee43883^..e638aba04` 补跑 compare;备案 `stage-ui/detail.js` 1381→1395 行(+14,不在 file-size 门扫描范围)。
- **评审未跑(如实)**:真实页面(引擎+App)未点验——①②④ 是用户看得见的浮层改动,施工员自报亦只有机器例;④ 回显链只做读码核对;`npm run lint` 全量未跑;全量测试、detect-changes 复跑、python 域均未跑。
- **施工员候裁项**:项4 措辞取舍——只替换了末句里暗示去别处改的分句,保留了「请粘贴分镜表文本保存；」(指在本文本域怎么做,不指向别处);若要整句只留如实陈述,删该前缀即可。
- **记账员现态核(13:3x 只读)**:HEAD 的 `comfy-sidecar-bridge.ts:637-639` 注释仍是原文(未改);该件工作树现为 ` M`(他会话在途改动,记账员未碰)。

## 3 预看成片两条(r2 顺带发现的「再开耗时」「读句柄」;D-14)

### 3.1 勘察〔勘察 #545545〕

- **再开耗时根因**:宿主只在 `ComfyCanvasStudio` 5 秒 tick 的最后一腿消费桥动作(`setInterval(tick, 5000)`;每拍先推 storyboards、走保鲜、消费回写,`consumeSidebarActions` 排在末尾)——点击入队后要等下一拍才派发(0–5s)。日志证据:1202 诊断日志的 comfyAction.dispatch 时间戳全落在 5 秒栅格上;r2 读数「再开 #2–#5 用 5.11–6.12s」;「首开快」只是那一下点击恰在 tick 前 0.21s,再开没有另外的慢因。
- **不选的路**:这个 tick 的间隔不能缩(1201 定谳的上传风暴就在同一 tick 的保鲜腿),只能把动作消费拆出去;画布→宿主现只有 sidecar HTTP 一条路,即时通知无现成通道,长轮询要同时改 sidecar 路由+客户端+消费器,不属小改。
- **读句柄根因**:HEAD 版 `media-bridge-server.ts:218/:228` 用 `fs.createReadStream(...).pipe(res)` 且不在响应中断时销毁读流——客户端中断后 pipe 只 unpipe,读流停在半途的暂停态、fd 不关;画布 `<video>` 每次打开发两条 Range、缓冲够后自行中止,于是每中止一条多留一个读句柄,到进程退出才释放。**派单说的「退出预览归 0」在两份真机记录里查无此读数**(记录写的是应用退出后归 0)。
- **三实验(10 行 node 脚本经 -e 传入,不落仓库;临时 64MB 零文件跑完即删)**:实验 1——服务端 `.pipe` 后客户端收到首块即 destroy → fd 增量 +1、src.destroyed=false、close 不触发;`pipeline` → fd 增量 +0、src.destroyed=true(系统 node v26.13.0 与 Electron 44.5.1 内置 node v24.21.0 结果一致)。实验 2——在途暂停响应下 `server.close()` 等了 1503ms(恰为客户端 1500ms 后断开的时刻),先调 `closeAllConnections()` 则 1ms。实验 3(PassThrough 桩)——拟议的「响应提前关闭→读流销毁」用例在 `.pipe` 下会红、`pipeline` 下会绿。
- **现状基线**:`media-bridge-server.test.ts` 14 passed;`ComfyCanvasStudio.tsx` 795 行 WARN。勘察时工作区已有另一会话未提交改动(07:12)把两处换成 `pipeline`,归属未查到。
- **未做**:没起应用实例,没在真机量改后的耗时与句柄。

### 3.2 修补一轮〔施工 #545568〕——条目1 落地 `1bf807e4f`(3 件 +227/−10:`ComfyCanvasStudio.tsx`、`comfy-canvas-bridge-actions.ts`、`ComfyCanvasStudio.test.tsx`);条目2 未施工

- **条目1 做法〔照录〕**:删 5 秒 tick 里的 `await consumeSidebarActions(...)`(4 行),另起 effect(hasBridge 时启动)→ `startSidebarActionPolling(consumeSidebarActions, 500)`;tick 其余职责与 5000 间隔原样不动,保鲜腿未碰;改后 `ComfyCanvasStudio.tsx` 797 行(<800,门禁 WARN);轮询本体=在途锁 `if (inFlight || stopped) return` + finally 释放(上一拍没结清就跳过本拍、不排 Promise;1201 定谳的硬约束)、每拍现读项目/章身份、订阅闩住不派发、卸载置 stopped+清定时器。不改任何接口契约;人审/文档保存仍只经用户本人点击的桥动作触达。
- **先红后绿〔照录;记账员抽读在盘日志同数〕**:基线 80 passed;红(改前跑新例)=3 failed / 82 passed——「挂载首轮回空、次轮回动作,推进 1000ms 即派发」红=generate 0 次;调度器两例红=`startSidebarActionPolling is not a function`;绿=85 passed,连跑 5 次 85/85。变异验红(均已复原并 sha256 核对):去在途锁 → 2 例红;去卸载清理 → 5 例红(含既有「卸载后返回不派发」「ack 重试不重复派发」被连累);去项目闩 → 3 例红;5 秒 tick 留旧腿 → 新三例红。旧例按新节拍复核:时序余量由 5s 缩到 500ms,临时注入 600ms 慢机延迟复现 3 例红;修夹具后带同一延迟 3 passed,去延迟后全绿。
- **机器检查〔照录〕**:4 files 97 passed;`npm run typecheck` exit 0;eslint 两源文件 exit 0、`eslint . --max-warnings 0` exit 0;`design-lint` error 0(warn 13 同前);`file_size_gate.py --json` exit 1——HARD 3 件全是他会话在途件,本役未碰。
- **impact〔照录〕**(改前):ComfyCanvasStudio LOW(3;直接上游 ComfyWorkspace / ComfyCanvasSwap)、consumeSidebarActions LOW(5)、consumeComfyBridgeActions UNKNOWN(0 调用方入索引;文字搜索补证=非测试调用方只有 `ComfyCanvasStudio.tsx` 的 consumeSidebarActions 一处,本笔未改其函数体)。无 HIGH/CRITICAL。
- **detect_changes〔照录〕**:「PARTIAL RESULT: … No symbols mapped for changed source files: apps/frontend/components/panels/comfyui/comfy-canvas/comfy-canvas-bridge-actions.ts. … / Changes: 3 files, 22 symbols / Affected processes: 0 / Risk level: unknown / Changed symbols: … (符号清单原文见 `git show -s --format=%B 1bf807e4f`,此处从略)」。
- **条目2 为何未施工〔施工〕**:`media-bridge-server.ts` 与 `media-bridge-server.test.ts` 开工时 `git status --porcelain` 均为 ` M`(他人未提交改动,mtime 07:12 / 07:25),按纪律不碰;改用 .tmp 下 scratch 副本取证:HEAD 版(.pipe)2 红、工作区版(pipeline)3 绿(`r4-preview-fix-handle-probe.log`,连跑 4 次一致)。
- **施工员候裁项**:条目1 除新例外还动了测试件里 3 处既有点(captureActionPolls 签名、「制作动作通道」夹具、「ack 重试」的截拍)——不改则慢机器上这三例会偶发红;若认为不该动旧例可单独回退这三处,新 5 例与源码不依赖它们。`fixPlan`④ 的可选加固(`close()` 里加 `server.closeAllConnections()`)没做;scratch 计时探针里 `server.close()` 偶发等 ~4000ms(12 次 close 中 3 次)。

### 3.3 一轮评审〔评审 #545733〕——**不通过(approved=false),必改 2**

- **必改①**:条目2(读句柄)未落地,HEAD 仍漏——评审用 HEAD 版副本跑真 socket 探针:客户端读到首块后断开 1.5s,服务端读流仍开着(200 与 206 两条路径都漏),读流出错时客户端 1.5s 内无结局;验收标准=修复提交后,客户端中途断开与读流出错两条路径上读流和响应都被销毁,HEAD 请求保持不建读流,完整 GET(多块)与 Range 206 响应体逐字节一致。
- **必改②**:条目2 缺仓库内钉住用例——「响应中断→读流销毁」一例仍只在 .tmp 的 scratch 副本里;验收标准=该例(或等价例)进仓库测试件并随修复一并提交,对 .pipe 版跑变红、对修复版跑变绿。
- **条目1 审读与证据复核(均与自报一致)**:85 passed 连跑 5 次 85/85;4 files 97 passed;另跑其余挂载该组件或引用其源码的 8 个测试件=86+78 passed;变异验红 12 档,另以两源文件回退父提交=3 红(与施工员「改前红」同三例)作对照(在系统临时目录用 vite transform 钩子加载时改坏源码,仓库文件零改动)。
- **非拦门意见(未处置,交主会话/用户)**:(a)**付费动作防连点窗口由 ≤5s 缩到 ≤0.5s**——sidecar 只对未 ack 的同类动作去重,generate-director-plan / generate-storyboard-table 两个付费钩不回传 promise,非道劫手册下 handleDirectorPlan / handleStoryboardTable 无在途锁;首次提交后 0.5–5s 内再提交会再起一次付费生成(按代码推演、未真机复现;画布侧付费动作须先过组稿器再点执行,误触概率不高);建议给非 strict 也加在途锁,或明示接受并留痕;(b)时序变化——改前每拍先消费回写再消费动作,现在动作最快 0.5s 派发而回写仍 5s 一拍,依赖回写落账状态的动作可能读到未落账状态,是否有实害未判定;(c)「再开」路径上另有一处潜在停顿(未验证):`handleFinalVideoOpen` 先 await 吊销上一会话再 listen,末会话吊销即 `server.close()`,对在途未读完的响应 1.5s 不返回;(d)用户可见再开耗时现有 ~1s 下限(浮层取件重试间隔 1000ms);(e)访问日志成本未实测——`GET /comfy/bridge/actions` 每 500ms 向 sidecar stdout 打一行,长开画布一天约 17 万行,去向未查到;(f)出错路径的 toast 频率随节拍 ×10(5s 一次变 500ms 一次),建议限频;(g)GitNexus 闸口未 clean(PARTIAL/risk unknown;`impact startSidebarActionPolling` = Target not found/UNKNOWN;freshness --strict exit 1,58 件变过),建议刷新索引后补跑 detect-changes(compare `1bf807e4f^`);(h)同目录有他会话未跟踪测试件(`__mc1203.ComfyCanvasStudio.tsx`、`ComfyCanvasStudio.running-signal.test.tsx`、`__mc1203.running-signal.test.tsx`),全量若红先排除它们。
- **评审未跑**:真机连开三次、全量测试、`eslint .` 全树、提交前 detect-changes(staged)。

### 3.4 修补二轮〔施工 #545766〕——条目2 落地 `b4817ecf4`(2 件 +135/−3:`media-bridge-server.ts`、`media-bridge-server.test.ts`)

- **做法〔照录〕**:源码件 3 行——`import { pipeline } from "node:stream"`;206 分支与 200 分支各改为 `pipeline(fs.createReadStream(...), res, () => {})`;HEAD 两分支(不建读流)与路由/接口零改动;HEAD 上已无 `.pipe(res)`。所有 `MediaBridgeServer` 实例同享(工作台、预看成片、hosted-studio、渲染器与预览服务)。
- **仓库内钉住用例(8 例)**:响应中断→读流销毁 ×2、读流出错→响应销毁 ×2、真 socket+真文件客户端读到首块即断开→真读流 close ×2、HEAD 不建读流 ×1、多块文件(3 MiB+123 字节)整文件 GET 与 Range 206 响应体逐字节一致 ×1。
- **先红后绿〔照录;记账员抽读在盘日志同数〕**:两件工作区副本带他会话未提交改动,红/绿都在 .tmp 的 scratch 副本上跑(候选内容=HEAD+本笔,另用 scratch tsconfig 单独过了 tsc)——红=HEAD 源码(.pipe)+候选测试件 → 6 failed / 13 passed(中断 ×2、出错 ×2、真 socket 断开 ×2,全是 expected 'open' to be 'closed';`r4-preview-fix-round2-red-head-source.log`);绿=候选源码+候选测试件 → 19 passed,连跑 15 次 15/15(`r4-preview-fix-round2-green-candidate.log`、`…-green-stability-15runs.log`)。守卫例变异验红 3 档:HEAD 分支放行 → 「HEAD 不建读流」红;整文件少 1 字节 → 「多块字节一致」红(超时);Range 窗口挪 1 字节 → 「多块字节一致」红。HEAD 导出复跑 19 passed;相关件 6 files 72 passed;`npm run typecheck` exit 0;`design-lint` error 0(warn 13 同前)。〔脚本〕11:12:08 媒体桥与画布两目录 10 files 161 passed(节点 #545919)。
- **impact〔照录〕**(改前):`MediaBridgeServer.handle#2` → LOW(上游 1=构造器里的请求监听);**MediaBridgeServer(类)→ HIGH(impacted 18**:RemotionPreviewService / RemotionChapterRenderer / RemotionShotRenderer / main-final-video 三函数 / main.ts / 工作台章宿主 / 队列契约等)——本笔只改 handle 内两行流接法,数据面有逐字节比对守卫。
- **detect_changes〔照录〕**:「PARTIAL RESULT: … No symbols mapped for changed source files: apps/frontend/electron/rendering/plugins/remotion/media-bridge/media-bridge-server.test.ts. … / Changes: 2 files, 2 symbols / Affected processes: 0 / Risk level: unknown / Changed symbols: Class MediaBridgeServer → …media-bridge-server.ts;Method handle → …media-bridge-server.ts」。
- **提交方式(施工员自报偏离,请主会话知悉)**:两件目标文件带着另一会话的未提交改动(源码件另有 URIError→400 一段;测试件另有「route decoding 失败→400」「closes only the failed response」两例),走不了 `git add`+带路径提交;施工员在 scratch 构建「HEAD+本笔」候选,经 `git hash-object`/`update-index` 直入索引后用**不带路径参数的 `git commit -F`** 提交;工作区源码件一个字节没动,**工作区测试件追加了本轮 8 例**——这一步字面上违反纪律①,依据是评审判「该例进仓库测试件并随修复一并提交」为必改,且不追加的话属主下次整件提交会把这 8 例从 HEAD 抹掉;追加是纯增量(他人两例 0 行被改,diff 可核)。复审核过 `git show --name-status` 恰 2 件、提交后暂存区为空、两件 HEAD blob 的 sha256 与候选一致。
- **未跑(如实)**:真机 lsof 读句柄回落(需启动 App 驾真片)。

### 3.5 复审〔评审 #545870〕——approved、必改 0、意见 11

- **必改处置**:必改① 已修到通过——评审用 `git show HEAD` 版在系统临时目录跑独立真 socket 探针 8 例全过(断开后读流 0–2ms 内 destroyed / fd=null;读流出错客户端收到 ECONNRESET 且下一请求照常;HEAD 两分支不建读流;3MB 多块与 Range 逐字节一致),同一组探针对父提交 .pipe 版 4 例红作对照;必改② 已修到通过——已提交测试×已提交源码 = 19 passed,×.pipe 版 = 6 failed / 13 passed。钉住力度复核:只回退 206 分支 → 3 红、只回退 200 分支 → 3 红、两种「只修一半」的错误修法各 2 红 / 1 红;守卫例变异三档复现。
- **额外收获(提交说明未提,记录在案)**:旧 .pipe 写法不给读流挂 error 监听,读流出错是未捕获异常;本笔顺带堵掉了这条主进程异常路径。
- **仍开放(非必改,交主会话)**:(a)畸形 URL 在 HEAD 上仍会从 handle 抛 `URIError`(media-bridge-server.ts:36 的 `decodeURIComponent`);修法(URIError→400)与两例测试仍是他会话未提交改动,建议催其属主尽快提交,属主的「closes only the failed response」与本笔「读流出错→响应销毁」近乎重复,入库时可择一;(b)`server.close()` 会等非空闲/在途连接,而「再开」先 await 它——加固(`close()` 紧跟 `closeAllConnections()`)在已提交基线上实测 5 次连跑 19 passed 且每次 ~0.2s,基线不加时偶发单例 ~4s;生产上 Chromium 是否还握着在途连接无法判断,缺真机「上一条还在缓冲时点再开」的实测;(c)测试耗时说明(不是失败):已提交的 `media-bridge-server.test.ts` 偶发一例 ~4s(默认 keep-alive agent,afterEach 的 `server.close()` 等到对端 keep-alive 超时),上述加固可一并消掉;(d)GitNexus 仍未 clean:detect-changes --scope staged = PARTIAL,freshness --strict exit 1,`detect-changes --scope compare --base-ref b4817ecf4^` 也是 PARTIAL(172 件,混入他会话 4 笔)。
- **记账员现态核(13:3x 只读)**:`media-bridge-server.ts`、`media-bridge-server.test.ts` 仍 ` M`(他会话 URIError→400 一段与其两例未落库);HEAD 的 `media-bridge-server.ts` 含 `.pipe(res` 0 处。

### 3.6 两条的真机读数

**均未量**:r4 复验④「R8 首开/再开耗时、可播、零写对拍、final-video 无 400」与「媒体读句柄是否随请求中止释放」因用户回机未量(见 §6);「派发等待 0–5s→0–0.5s」目前只是设计推论+假时钟用例。只读核已做:装机 renderer 包内快轮询的新 effect 与 5 秒 tick 并存、装机 main 包内媒体桥两分支走 pipeline(〔r4〕readings 6–7)。

## 4 收官门与全量测试(既有红逐件定性)

### 4.1 收官门〔脚本 #545924;报告读数取自节点 #545926,盘上同名报告会被后续重跑覆盖〕

- 命令:`cd apps && npm run test:all -- --skip-release` → **exitCode 1**。报告 generatedAt `2026-12-03T03:14:50.217Z`(11:14:50)、ok=false、releaseSkipped=true;分段:focused-tests passed(17.8s)/ typecheck passed(16.7s)/ lint passed(8.3s)/ python-tests passed(107.4s;stderr 尾「Ran 636 tests in 23.459s OK (skipped=3)」)/ **hygiene failed(exit 1)**;hygiene 之后的两段(test、smoke)未跑。
- hygiene 段输出尾(记账员读运行库节点):`[hygiene] FAILED file-size (exit=1, 454ms)` → workflow-graph-lint PASSED → docs-current-audit PASSED → `arch-layer-gate` 不可达现势 241 / 基线 238 / 新增 3(`electron/storage/studio-workflow-store-snapshot.ts`、`lib/studio/chapter-generation-script-plan.ts`、`lib/studio/chapter-generation-storyboards.ts`),结论不通过 → docs-version PASSED → **「汇总:RED file-size,arch-layer-gate(子件 7 件,失败 2)」**。
- 与 r4 前对比:盘上 `quality-gate-report.before-r4.json`(08:08:48)同为前四段过、hygiene 红——段级读数相同;子件级净减见 §4.4。

### 4.2 全量测试〔脚本 #545928〕

- 命令:`cd apps && npm run test` → **exitCode 1**;pretest = pytest `backend/comfyui/tests/test_workflow_template_sync.py`(2 passed, 7 subtests passed)。
- 汇总行(记账员读运行库节点输出):**Test Files 2 failed / 1025 passed / 13 skipped(1040);Tests 6 failed / 11186 passed / 36 skipped(11228);Start at 11:14:50;Duration 44.14s**。
- 6 例红:`build/scripts/arch_layer_gate.test.mjs › 对真实仓库跑一次冒烟 exit=0` ×1;`frontend/components/panels/studio/image-workflow/use-storyboard-h3-video-batch.test.tsx` ×5(:983 / :1030 / :1060 / :1101 / :1141)。

### 4.3 冒烟〔脚本 #545930〕

`cd apps && npm run smoke:aitoearn-upgrade` → exitCode 0;mode=mocked-adapter-no-publish,networkRequests 0,externalPublishAttempts 0,passed=true,failedCases=[]。

### 4.4 分诊〔分诊 #545932〕

- **ours=[](无一归本轮)**;unresolvedOurs=[]。
- **others 四条**:
  1. hygiene/file-size RED——分诊员实跑(11:58)FAILED file-size(exit=1),HARD 3 件:`use-storyboard-h3-video-batch.ts` 925 行(豁免超封顶 cap 923)、`h3-shot-video-workflow.ts` 838 行(cap 836)、`shot-plan.ts` 830 行;归属=他会话在途件兼既有红:三件 `git status` 均 ` M`、不在本运行清单,未提交 diff +2/+2/+40 行(mtime 12-02 23:44 / 23:53 / 23:30,早于本运行 r4 首笔 07:37);HEAD 版 923/836/790 行均不超线;干净 HEAD 导出树实跑 file_size_gate.py=HARD(0)、exit 0。
  2. hygiene/arch-layer-gate RED——越层边新增 0、不可达现势 241 / 基线 238 / 新增 3;归属=他会话未跟踪新件三件(`??`,mtime 12-03 01:30 / 05:08 / 02:08,件名在 `.trellis/tasks/12-03-chapter-generation-import/` 的档内有记载);其中两件在 r4 首笔之前已红,第三件 05:08 出现亦早于 r4 首笔;干净 HEAD 导出树实跑 arch_layer_gate.mjs=新增 0、通过;本运行唯一新增件 `comfy-canvas-bridge-actions.ts` 可达、不在新增清单;基线文件本运行未动。
  3. 全量测试 `arch_layer_gate.test.mjs › 对真实仓库跑一次冒烟 exit=0`——**确定性红**,与上一条同一根因(该例跑的就是 arch-layer-gate,期望 exit 0 实得 1);分诊员按门内同命令复跑 9 次(11:34–11:56)次次仅此 1 例红(Test Files 1 failed / 1026 passed / 13 skipped;Tests 1 failed / 11191 passed / 36 skipped)。
  4. 全量测试 `use-storyboard-h3-video-batch.test.tsx` 5 例——**他会话在途件+时序偶发,不复现**:同命令全量复跑 9 次该件 0 败、单跑 9 次 64/64 绿(另降速 2 次仍 64/64);失败形态读码对号=模块级锁 `liveH3BatchRunning` 在前例失败后泄漏,后续 `start()` 静默返回;首例为何在 120s 假时钟内没走完没钉死(链路有一处真异步 WebCrypto,疑负载下迟到,拿不准);测试件与 hook 均 ` M` 未提交,静态导入闭包含在途件 17 件全属他会话;本运行 9 笔对该闭包运行时触碰=0。
- **分诊小结(照录要点)**:收官门红在 hygiene 段加全量测试 2 件 6 例,逐件落到他会话未提交在途件、无一归本运行(干净 HEAD 导出树上 file-size / scripts-hygiene / arch-layer 三子件实跑全绿),不比基线更红;子件级净减:scripts-hygiene 既有红 1 件已由本运行 `6e4bce061` 转绿、file-size HARD 4→3(本运行拆分 `ComfyCanvasStudio.tsx` 851→797 消掉 1 件,现 797 行在 WARN 档未红),arch-layer 新增 2→3 系他会话 05:08 新增未跟踪件;测试段改前无留档基线可比(仅 vite.config.ts:57 注记 07:02 全量 25 败中 23 败来自 release 副本,余 2 败为何无日志可查)。
- 进度板:「收官门分诊」=通过;「**收官门与全量测试」=待用户**(同一段说明文字)。

### 4.5 记账员读盘(13:3x,只读)

- `apps/output/automation/quality-gate-report.json` 现为 **13:31:34** 一次重跑的产物(generatedAt `2026-12-03T05:31:34.207Z`;前四段 passed、hygiene failed)——r4 那次(11:14:50)的报告读数只在运行库节点 #545926 里;`before-r4`(08:08:48)同形态。
- 机器门记账员未复跑。

## 5 打包与装机核对

- **静默门〔脚本 #546034〕**:exit 0,「quiet at 12:01:01」(键鼠空闲 ≥120s 且连续两探;最长等 6 小时)。**记账员核脚本文本(实跑)**:其「无漫影实例」检查用的名字面量是「漫影工作宧」(末字 U+5BA7「宧」,与「室」形近不同字)≠ 装机名「漫影工作室」(末字 U+5BA4),`apps()` 恒为 0——**这一半检查仍空转,与上轮记载的字面量笔误同类(上轮记「漫影工作客」),本轮脚本未修**。旁证:打包脚本自报「No running MYStudio instance detected; proceeding without prekill」;记账员 13:3x `ps -axo comm=` 含 `/MacOS/漫影工作室` 0 行(只说明当时)。
- **打包〔脚本 #546041〕**:`/usr/bin/env MANYYING_ALLOW_APP_LAUNCH=1 zsh apps/build/packaging/build-mac.sh` → **exitCode 0**(12:01:01 起)。stdout:链首 pytest「2 passed, 7 subtests passed in 0.11s」→ `[electron-vite-build] 完成(exit 0…)` → `[electron-builder] 完成(exit 0…)` → `[install-smoke] packaged app matches the selected development signing identity` → skills reseed 标记落盘(files=878)→ `Installed app.asar hash verified: 11ac2d20…` → `Installed studio-manuals tree verified` → `Desktop smoke passed: … routes=6, workflowE2E=ok, assetVoiceFlow=ok, scriptAssetGenerationVoiceFlow=ok, pluginSettings=ok, webviewStartup=skipped(no-engine env, markers=none)` → `[open-verify] … Installed app verified: smoke passed and app opens via Launch Services` → `installed signature matches after smoke and Launch Services startup`。stderr 44 行(记账员数):ProjectStorage Routing mismatch 4、资产库旧根缺库提示 1、`Failed to process backups/README.md: SyntaxError` 连同其 7 行调用栈共 8、`No decoder found for …` 31——均为非致命行,同类行上一轮重打包的记账行(`research/process-1202-evening.md:103`)亦有。
- **装机一致〔脚本 #546048〕**:installed=`11ac2d20…dbfea` packaged=`11ac2d20…dbfea`,exit 0;进度板「打包装机」=通过。
- **〔r4〕装机核对(A.1–A.7,复验员)**:装机 asar 与构建产物 asar sha256 一致(前 16 位 `11ac2d2011131113`,286,521,993 B,mtime 均 12:01:22,cmp 逐字节同)——授权重跑条件(哈希不同)未触发,未重跑;签名与证书三处同值;`electron-vite-build-20261203040101708.log` 2234 行=2206 行产物体积行+28 行非产物行,三趟 built,无 error 行;`electron-builder-20261203040101708.log` 17 行全读;装机冒烟报告 1956 行→1412 叶值全读(ok=true);装机 backend 六件 sha16 与 `git show HEAD` 同;**本轮三处改动逐处在装机包内核到**(自持只读 asar 解析器):快轮询的新 effect 与 5 秒 tick 并存、媒体桥两分支走 pipeline(全包 `.pipe(res` 0 处)、新拒绝文案整句 ×1 / 旧末句 0 处。
- **如实记**:r4 件写「build-mac.sh exit=0 取自派单、本役未独立看到」(该脚本自身不落日志)——记账员在运行库读到该节点 exitCode=0 与输出全文(同 r2/r3 的补注做法),r4 件原文未改。**装机包=工作树,含他会话未提交改动**(media-bridge-server.ts 的 parseRoute URIError→400 守卫与其测试一例;〔r4〕install 8),非本轮九笔所致。
- **记账员实跑复核(13:33,只读;日志 `.tmp/phase3-1202/logs/r4-closeout-bookkeeper-recheck-1203.log`)**:装机 asar sha256 `11ac2d20…dbfea`、286,521,993 B、mtime 12:01:22、cmp SAME;装机 backend 六件(detail.js / doc.js / detail.test.mjs / doc.test.mjs / bridge_sidepanel.py / bridge_actions.py)sha16 与 HEAD 逐件 SAME;`codesign --verify --deep --strict` exit 0,Identifier=com.my.manying-studio,TeamIdentifier=YP3DC9ZQ9W;钥匙串 Apple Development SHA1(前 8 位 `1CBD9797`)== defaults `MacDevelopmentSigningCertificateSHA1` == electron-builder 日志 identityHash;装机冒烟报告 generatedAt `2026-12-03T04:05:03.537Z`、ok=True、foregroundViolation=False、pageErrors=[]、webviewStartup.skipped=True。
- **Windows 端**:归档档 `.trellis/tasks/archive/2026-12/12-03-canvas-exit-writeback-smoke-fixes/research/verification-report-1203.md:74-91` 记 10:40:48–10:43:30「同步 Windows(`deploy-dual.sh --skip-mac --skip-push`)」——Win HEAD==Mac HEAD(`df3eba053`,10:39:35)、构建成功、装机成功、部署后核对过;**两机包内容口径不同**:Mac 包=打包时的工作树,Windows 包=已提交并推送的代码(不含他会话未提交修复)。记账员核(实跑):`b4817ecf4` 是 `df3eba053` 的祖先 → **Windows 该次同步的代码已含本轮九笔**;`git diff --stat df3eba053 HEAD -- apps` 为空(其后五笔均 docs)。其后是否再同步未见记载。

## 6 真机复验 r4(复验员写、记账员只读核对并入库)

- **件**:`research/real-machine-acceptance-1203-r4.md`(100 行;入库 sha256 前 16 位 `8ce9b02c4c5fa448`)。进度板「真机复验」=通过。
- **一句话结论(〔r4〕regression)**:过|①装机核对;**未量|②回归 AC13①–⑤、AC-P4①②;②F-3b「清单→单镜→返回」;③桥动作仍通;④R8 预看成片(首开/再开耗时、可播、零写对拍、final-video 无 400)与媒体读句柄;⑤新文案真机面;⑥返回钮边界**;过|⑦收摊。
- **未量原因**:用户回机——开工 12:05:45–:49 键鼠空闲 9322–9326 秒;12:12:10 起 18 探全部 0.03–0.60 秒(来源=物理 USB 鼠标 G502 X);实例从未启动(launch.txt / app.log 不存在),零界面操作、存盘零写入。
- **数据保护(〔r4〕readings 10–12)**:起实例前 audit 两次一致 12404/12404;写前快照 `/Volumes/郑冰津/MA/快照/20261203-121028-p3-1203-r4-pre`(替换了他会话 11:43 的一份,按工具「只留一份」);收摊 audit 两次一致,四次审计全一致、无写锁残留。
- **机器例旁证(〔r4〕E)**:vitest 3 files 124 passed(22+17+85;非全量相关集,media-bridge 件含未提交一例);stage-ui 105/105。
- **记账员只读核对(实跑)**:(1)令牌扫描——全文 64 位十六进制串仅 1 处=装机 asar sha256(文件哈希),另 2 处 40 位十六进制串=证书 SHA1 指纹,无令牌类串;(2)承重读数复核见 §5 末条,逐项同值;(3)代码位——`b4817ecf4`、`1bf807e4f` 均为 HEAD 祖先,`git diff --stat 254f82efb HEAD -- apps` 为空(r4 件所记「apps/ 零改动」现态仍成立)。
- **证据夹**:`research/evidence-r4-1203/` **未入 git**(在 .gitignore 的 .trellis 范围内);记账员现数 32 件 10,120,426 B(复验员自记 31 件 9.7 MB,第 32 件=克隆量法役后补的 `clone-chapter-ac-t3-2-1203-precondition.txt`);≥1 MiB 的 1 件=装机 main 包全文抽取件 `main-index-cjs-extract.tmp`(9,907,951 B),其余 31 件 <1 MiB。令牌形态扫描(记账员实跑,只报件数与语境):32 件中 3 件含 64 位十六进制串——`main-index-cjs-extract.tmp`(pnpm sha512、文件内容哈希、npm 包 SHA-256 比对常量等打包件自带串)、`install-check.txt`(装机 asar sha256 ×2)、`smoke-report-leaves.txt`(冒烟报告里的占位哈希值 ×8)——逐行看均为哈希语境,无令牌类串。

## 7 一次性测试章量法结论(AC-T3-2)

- **件**:`research/clone-chapter-ac-t3-2-1203.md`(36 行;入库 sha256 前 16 位 `497911876399822b`;令中只写「以…为准」、未写入库,记账员按与 r4 件同口径随本笔入库,见 §11)。
- **结论(〔克隆〕#546082)**:**measured=false**。前置「用户仍离开机器」不满足,按令「空闲不足 120 秒立即收摊」停手:约 12:20:16–12:32:24 共 48 次 `ioreg -c IOHIDSystem` 的 HIDIdleTime 采样全在 0.031–9.110 秒,从未到 120 秒;活跃源是实体键鼠(G502 X 鼠标、USB 键盘),不是该役。AC-T3-2 全链(留克隆冒烟→起装机版后台实例→进克隆项目改一字→保存→读状态行→复原→再保存→读状态行→真存盘清单 sha256 与 audit 前后对拍→退实例删克隆)一步没走;未起实例、未建克隆、Mac 存盘零写入;audit 只跑基线两次(12:24:29、12:25,均一致 12404/12404)。进度板「一次性测试章量法」=跳过。
- **对 AC-T3-2 的处置**:留空,尾注原因;本轮无任何可翻转读数。

## 8 根目录 13 件垃圾的清理(卫生项5)

- **清单入库**:`research/root-junk-manifest-1203.json`——自 `.tmp/phase3-1202/logs/r4-root-junk-manifest-1203.json` 原样拷入(记账员实做:`cp -p` 后 `cmp` 同;312 行 12,470 B;sha256 前 16 位 `e1c4c8f73dd52f9f`;JSON 可解析,`files` 13 条,`deleted` removed 13 / kept 0)。
- **13 件(〔施工〕)**:index.cjs、index.html、hyperframes-worker.cjs、main-workbench-export-Ct_YzqDe.cjs、remotion-browser-worker-service-BKxlgizq.cjs、remotion-browser-worker.cjs、remotion-render-output-DDhvFnKP.cjs、remotion-render-worker.cjs、timing-CwrcyBho.cjs、transition-policy-DeC5rYSU.cjs、uncaught-exception-guard-CYsp40vI.cjs、video-workflow-CNJXjO6d.cjs、`-`。
- **核对读数(〔施工〕)**:`git ls-files` 0 行、porcelain 13 件均 `??`、`git log --all` 各 0 笔(从未入库);12 件 .cjs 为 rolldown/electron-vite 主进程构建产物(件间 require 指向仓库根不存在的 `./chunks/`,在根位置加载不了),index.html(178 B)为 vite-plugin-electron 1.1.2 占位页模板,`-` 为 17 字节文本 `garbage-not-a-wav`;代码零引用;lsof 13 件零句柄(07:44:40);ps 命令行 0 条。
- **删除**:清单生成 07:46:19(HEAD `0ff4e6a5c`)→ `r4_root_junk_delete.py`(07:46:35)逐件断言(父目录==仓库根、名在 13 件白名单内、非符号链接、普通文件、git 未入库、porcelain 为 `??`、sha256/字节数==清单)后删 → removed=13 kept=0(清单 `deleted.at` 07:46:36)。〔脚本〕08:06:30 核 13 件 `os.path.lexists` 全空(节点 #545540:「remaining: []」)。
- **备份(〔施工〕)**:删除前备份 `.tmp/phase3-1202/logs/r4-root-junk-backup-1203.tar`(10,547,200 B,sha256 前 8 位 `bc6221d7`,13 件回读比对一致;gitignore 内),确认无误后可清;评审意见=只此一份且在 .tmp 下,要长期留底宜再挪一份。
- **评审意见(未处置,交主会话)**:(a)仓库根**另有白名单外 11 个 02:11:34 由错引号 mkdir 类命令生成的空目录树**(`SIM_BAK=ABORT\`、`SIM_CORRUPT_UPLOAD=1`、`SIM_DRYRUN=`、`SIM_EXIT_PAD=1`、`SIM_OFFHASH=`、`SIM_RUNRC=1`、`already\`、`backup\`、`dir\`、`exists`、`main`;空目录不进 git status),建议续派「先清单后删」,并追查 02:11 那条命令与 01:34:18 生成 `-` 件的命令(源头都不在仓库代码里,可能再长);(b)已入库的 0 字节 `engine_task_remote.py`、1 字节 `r16cw.pid` 与被忽略的 `v2.pid` 是否清理候裁;(c)清单与备份齐全自洽、无误删。**记账员现态核(13:3x 只读)**:上述目录仍在仓库根(`find . -maxdepth 1 -type d -empty` 得 9 个,另 2 个含空子目录链)——**未清,候主会话裁**。

## 9 prd.md 瘦身搬家(第一步;`f3a9d9e9f`)

- **做法**:过程记录 299 行(98,615 B)按轮次原文剪入 `research/process-1202-construction.md`(15,057 B)、`process-1202-evening.md`(48,255 B)、`process-1203-am.md`(39,879 B),原位留 11 条带标记的指针行;基准副本 `.tmp/phase3-1202/prd-before-slim-1203.md`(204,802 B);4 files changed, 367 insertions(+), 299 deletions(-)。
- **核对(第一步自跑)**:字节级重建相等(26 项全 PASS)、勾选框 42 条同态([x] 17 / [ ] 25)、突变自检 13 条全检出;`task.py validate` exit 0。
- **尺寸(如实)**:prd.md 111,099 B / 360 行,超 32,768 B(也超 65,536 B 工件线);只靠搬过程记录到不了,下一步怎么压候裁。
- **脚本核对读数(节点 #546175,13:06:22)**:`old_nonempty=521 new_nonempty=4098 missing=0`,prd.md 现尺寸 111099(节点 #546177)。记账员读其脚本并复算(实跑):old=基准副本非空行 521;new=prd.md ×2(287×2)+ 三过程件(54+126+90)+ 基准副本(521)+ 五份 r4-slim-prd 日志(1622+798+190+58+65)=4098,口径对上。**但 new 侧并入了基准副本本身,故 `missing=0` 对「搬入行是否保真」不具鉴别力(差集恒空)**——保真凭据仍是第一步核对脚本的字节级重建相等。

## 10 本轮未闭合与候裁清单(记账落档)

### 10.1 须主会话接手/催办

1. **IPC 契约红落库**(卫生项4):`main-ipc-contract.test.ts:325` 在 HEAD 仍红;修法在他会话未提交在途改动里(preload 侧 dedupe hunk);验收=落库后干净导出该件 2/2 绿。
2. **media-bridge URIError→400 两件落库**(他会话未提交;复审仍开放项):`media-bridge-server.ts` +9/−1 与测试两例;属主的「closes only the failed response」与本轮「读流出错→响应销毁」近乎重复,入库时可择一。**装机包已含这段未提交改动**。
3. **GitNexus 索引刷新后补跑 detect-changes**:本轮九笔中七笔为 PARTIAL(未映射测试件 / 新模块未入索引 / 配置件对象字面量),`gitnexus_freshness_check.py --strict` 全天 exit 1(记账员 13:31 读:索引后 7 件变过——改 4 / 新增 3,列出的 5 件均为他会话在途代码/配置件);索引未刷新(按令由主会话统一做)。
4. **静默门脚本实例名字面量**(「漫影工作宧」≠「漫影工作室」,实例检查空转;见 §5)——修脚本前该门这一半读数不可信。
5. **条目2 的落地方式请知悉**(§3.4):向带他人未提交改动的测试件追加 8 例、经索引直入提交(不带路径参数)——施工员自报字面违反纪律①,复审 approved。

### 10.2 候主会话裁(评审与施工员的非拦门意见,均未处置)

- **仓库卫生**:根目录 11 个空目录树与 3 个已入库杂件是否清理、追查源头命令;`test.exclude` 补字面量锁;是否精简 ≤3.x 时代的默认排除项;根目录垃圾备份是否再挪一份长期留底;范围外顺带发现(`main-ipc-contract.test.ts:305` 缩进错位与 `:316-320` 残留调试输出、`build-scripts.test.ts:98` 干净检出 ENOENT);`my_pcb_link_compat.test.mjs:13` 注释自 `3f0f604ff` 起过时。
- **画布收尾**:`comfy-sidecar-bridge.ts:637-638` 的 `note` 用途注释失实(③);`BridgeAction` 类型别名重复与 `:644-646` 旧役注释(⑤);项4 措辞取舍(是否删「请粘贴分镜表文本保存；」);`ComfyCanvasStudio.tsx` 现 797 行、距硬线 800 只剩 3 行(下次再加东西即超线);表格态残留=既有行为(生产同源数据不可达),勿当真机形态。
- **预看成片**:**付费动作防连点窗口由 ≤5s 缩到 ≤0.5s**(一轮评审 (a);建议非 strict 也加在途锁,或由主会话/用户明示接受并留痕);回写仍 5s 一拍、动作最快 0.5s 派发的时序依赖是否有实害未判;`MediaBridgeServer.close()` 等 keep-alive 超时(`closeAllConnections()` 加固未落地,scratch 原型等待归 0 且 19 例全绿;真机「上一条还在缓冲时点再开」未量);访问日志约 10 倍未实测(长开画布一天约 17 万行,去向未查到);出错路径 toast 频率 ×10 建议限频;用户可见再开耗时 ~1s 下限(取件重试间隔 1000ms),设预期用;条目1 动了 3 处既有测试点(可单独回退);多挂载成本未实测(每个挂载的画布各一条 500ms 轮询)。
- **装机口径**:Mac 包=工作树(含他会话未提交改动),Windows 包=已提交代码——两机包内容不同,是否等他会话在途件落库后重打重发,候裁。

### 10.3 候用户裁(现态)

1. **须用户本人点击人审的未量项**:AC-T2-3 落库、AC-T2-4 同指纹、AC-T2-5 翻转、AC-T2-7 发车(D-11:须用户本人点击人审;AC-T2-5 另须先备待审样本章)。
2. **收官/归档**:status 仍 `in_progress`;收官门在 HEAD 不可能 exit 0(红全在他会话在途件)。
3. **第五期是否立项**(prd 范围外「第五期控件收编(R11)」)。
4. **Windows 端部署**:本轮九笔已随 10:40 的同步在 Windows(代码位 `df3eba053`),是否再同步候裁(见 10.2 末条)。
5. 另:**三个证据夹入库口径**(`evidence-r2-1203/` 前轮记 13 件含令牌全文,入库前须打码;`evidence-r3-1203/`;`evidence-r4-1203/` 32 件、记账员扫描未见令牌类串);**D-1…D-6 追认口径**(用户 1203 令「按照你的建议去做完」在记账单里只对 D-7…D-11 写了「视为追认,仍可否决」,D-1…D-6 令中未提,记账员不代判);**AC-R8-3 勾选态两处不一致**(总表 [x]、阶段划分 T4 子项 [ ] 而尾注写「→勾」,既有,本轮未量未改)。

## 11 记账员实跑清单与未做(本笔)

**实跑(只读为主)**:九笔提交说明全文与逐笔件数/增删(`git show`)、九笔 HEAD 祖先与 origin/main 归属(`git merge-base --is-ancestor` / `git branch -r --contains`)、区间 shortstat;运行库 run `dwfrun-c9f3eb90…` 全部节点只读打开并逐个读完(节点号随文注;#546122 未读未用);静默门脚本文本逐字核码位;装机/签名/冒烟承重读数复核(§5 末条,有日志);证据夹件数、字节数与令牌形态扫描(三夹:r2 25 件 / r3 11 件 / r4 3 件含 64 位十六进制串——r4 逐行看过均为哈希语境,r2/r3 未逐件分类);IPC 四件与 media-bridge 两件工作树状态、HEAD 版重复 invoke 与 `.pipe(res` 计数;`comfy-sidecar-bridge.ts:635-640` HEAD 原文;仓库根空目录现态;盘上门报告现态;freshness --strict;清单件拷贝与 cmp/sha256;搬家核对读数复算;Windows 同步记载(归档档)与代码位祖先核。

**未做/未跑**:机器门、全量测试、打包、真机、一次性测试章量法——均未复跑(按令由脚本与各役负责);r2/r3 证据夹未逐件做令牌分类;13 件的 lsof/ps 读数只引施工与清单;IPC 契约测试件未复跑(只核 HEAD 源码仍重复 invoke);GitNexus 索引未刷新;未 push。

## 12 补验(第二个静默窗;复验员 r5 与量法员第二次尝试写,补验记账员 1203 15:2x 只读核对并入库)

> **记账说明**(补验记账员,派单 1203 15:17):本节只记过程与读数;结论与指针在 `prd.md` 文末「1203 上午·按建议收尾」的 r5 各条。读数来源逐处标明——
> - **〔r5〕**=`research/real-machine-acceptance-1203-r5.md`(复验员原文 223 行、43,449 B;记账员只读核对、一字未改,随本笔入库;入库 sha256 前 16 位 `cf53d68538d2ed92`);
> - **〔克隆2〕**=`research/clone-chapter-ac-t3-2-1203.md`「第二次尝试」一节(量法员原文;该件 36→117 行、只增 81 行,第一次尝试一节原文未动;同上;入库 sha256 前 16 位 `ae1d151b679e83c1`);
> - **记账员实跑**只见 §12.13(日志 `.tmp/phase3-1202/logs/r5-closeout-bookkeeper-recheck-1203.log`,gitignore 内);机器门、真机、冒烟、打包一律未复跑。
> - 派单通知里两役的结构化返回在「一次性测试章」一处被截断,全文以两份源件为准。静默窗=末次输入 12:33:21 起至约 14:58(14:57:38 一探仍 8,657 s,14:58:41 已 0.25 s)。

### 12.1 一览

| 项 | 结论 | 读数位置 |
|---|---|---|
| ① 装机核对〔r5〕 | **过** | §12.2 |
| ② 回归 AC13①–⑤、AC-P4①②、F-3b〔r5〕 | **全过** | §12.5 |
| ③ 桥动作提速〔r5〕 | **过** | §12.3 |
| ④ R8 预看成片(首开/再开耗时、可播、零写、final-video 无 400、读句柄)〔r5〕 | **过**;读句柄=不累积,播放过的那 1 个关层后数秒至数十秒才归零 | §12.4 |
| ⑤ 新文案〔r5〕 | **过**(零写前提下真机复现) | §12.6 |
| ⑥ 快轮询代价〔r5〕 | **量到:无风暴、无报错堆叠、渲染进程稳** | §12.7 |
| ⑦ 返回钮边界〔r5〕 | **模拟前提下过**;真引擎死亡路径下该前提不可达 | §12.8 |
| ⑧ 收摊〔r5〕 | **过** | §12.10 |
| 一次性测试章量法(AC-T3-2)〔克隆2〕 | **未量**:步骤 0 四项全过、步骤 1 冒烟跑完留了克隆,发车前最后一探键鼠空闲 0.25 s=用户已回机,步骤 2–4 一步没走 | §12.9 |

### 12.2 时间窗、实例、代码位与装机核对〔r5〕

- **键鼠空闲**:首探 14:06:20 为 5579 秒,收摊末探 14:43:13 为 7792 秒、交卷前 14:48:07 为 8086 秒、14:51:00 为 8260 秒,期间 20 余探单调递增,末次输入同一刻 12:33:21,全程无一次低于 120 秒。**一处过程瑕疵〔r5 自记〕**:发车前那一探在 `hid-probes.txt` 里显示「0 sec」,是探针命令取错 awk 字段造成的假读数;发车时刻 14:10:37 被前后两探夹住(14:10:17→5816 秒、14:10:58→5857 秒),实际空闲约 5835 秒;已在该件就地记更正(记账员对盘:更正行在)。
- **实例**:自起装机版 pid 44569,`--remote-debugging-port=9851`(仅此一参),14:10:37.209 起、14:36:38.797 退(在驾 26 分 01 秒);进画布=宿主页真实点项目卡「道劫」→「进入工作流」,引擎起、webview 挂上。全程未碰 Chrome for Testing 与别的会话进程。
- **代码位**:开工/收摊 HEAD 均为 `4c10d0dee`;`git status --short` 105 行逐行相同(`git-status-cmp.txt`)。
- **装机**:装机 asar 与构建产物 asar sha256 同为 `11ac2d20…dbfea`、286,521,993 字节、mtime 均 12:01:22、cmp 逐字节同(14:06:40,`install-check.txt`);起实例脚本再算同值(`launch.txt`)。**记账员 15:22:33 复算:两者同值、cmp SAME。**未重跑打包(派单明示装机包没变);签名证书三处同值是 r4 已核项,本役未重核;`build-mac.sh` exit=0 未独立看到。
- **「本轮提交均在装机包内」的凭据**:r5 只核到 asar 哈希与 r4 同一份包;九笔三处改动逐处在包内核到是 r4 做的(§5)。记账员核:`1bf807e4f`、`b4817ecf4`、`6cee43883`、`0ff4e6a5c` 均为 HEAD 祖先,`git diff --stat df3eba053 HEAD -- apps` 为空(打包前最后一件触及 apps/ 的提交即 `df3eba053` 10:39:35,其后到 HEAD 无 apps/ 改动)——**仍属「未逐提交对包内文件」**,与 r5 口径同。

### 12.3 ③ 桥动作提速——过〔r5;记账员对 `fv-table.txt`、`wb-table.txt`、`dispatch-grid.txt`、诊断读全件逐数同值〕

量法〔r5〕:自起实例画布里真实鼠标点 remotionProduction 节点「打开预看成片」与 workbench 节点「打开工作台」(调试键放开后);guest 侧页内 MutationObserver 记「点击→壳/读取中→video 出现→canplay」;派发时刻取当日诊断 jsonl 里 `comfyAction.dispatch` 的落盘时间戳。

| 开 | 角色 | 点击(UTC) | 点击→壳+「正在读取本章成片清单…」 | 点击→入队 POST | 点击→派发 | 点击→video 出现 | 点击→canplay |
|---|---|---|---|---|---|---|---|
| open1 | 首开(mount#1) | 06:14:22.572 | 94.9 ms | 108 ms | 314 ms | 1123.0 ms | 1136.4 ms |
| open2 | 再开 | 06:15:36.348 | 95.6 ms | 99 ms | 539 ms | 1107.8 ms | 1112.4 ms |
| open3 | 再开 | 06:16:07.525 | 93.7 ms | 97 ms | 361 ms | 1104.4 ms | 1109.5 ms |
| open4 | 首开(第二组) | 06:24:20.255 | 96.7 ms | 101 ms | 133 ms | 1125.2 ms | 1131.6 ms |
| open5 | 再开 | 06:24:36.727 | 95.1 ms | 98 ms | 162 ms | 1106.4 ms | 1111.2 ms |
| open6 | 首开(mount#2,引擎重启后) | 06:32:30.809 | 95.9 ms | 110 ms | 582 ms | 1122.8 ms | 1136.4 ms |
| open7 | 再开 | 06:32:57.463 | 93.5 ms | 97 ms | 428 ms | 1104.7 ms | 1110.0 ms |

- 「界面出现」两档:浮层壳与「正在读取」是画布本地动作,7 次都在点击后 93.5–96.7 ms;真正的成片界面(video 出现)1104.4–1125.2 ms,canplay 1109.5–1136.4 ms。宿主 toast 7 次均 0。
- **每次开的请求序列一致**:点击后约 100 ms `POST /comfy/bridge/actions` 200 → 紧跟首次 `GET /comfy/bridge/final-video` 404(宿主暂存未落地)→ 派发 → 页面按秒重试,第二次 GET 在 +1103…+1123 ms 得 200 → 3–5 ms 后 video 出现并 canplay。即**现在「点击→可播」的下限约 1.1 秒是画布侧「每秒一次」的有界重试定的**——派发在 +0.13…+0.54 s 就到了,取件要等下一拍。
- **后期工作台 3 次(真实点击)**:iframe(统一壳)点击后 121–124 ms 出现;页面拿到宿主推进去的上下文后翻成终态 722–726 ms(r3 同一动作是 1323/1921 ms);点击→派发 199/366/498 ms。终态仍是 chapter-001 的既有数据面可读拒空态(「本章工作台未能打开」「本章有 19/19 条素材盘上不存在或为空…」),与 r2/r3 同态,未判。
- **派发栅格——不在 5 秒栅格上**:当日诊断 jsonl 里 `comfyAction.dispatch` 共 11 条(基线 22 行里 0 条)=7 final-video-open、3 workbench-open、1 stage-doc-save(item 7 的点击时刻取 typed 记录为近似),各在点击后 133–582 ms;**11 条派发时刻 mod 500 ms 全落在 385–391 一个相位上**(mount#1 为 .385–.389,webview 重挂后 .391),即钉在 **500 毫秒**轮询栅格;mod 5 秒=2886/1887/2886/4385/2886/886/4388/388/1889/1391/2891 ms,相邻间隔 mod 5 秒=4001/999/1499/3501/3000/3502/1000/1501/4502/1500 ms,**互不相同**;`comfyAction.deferred` 0。修前勘察所记「全落在 5 秒栅格上」(r2:派发落在 …5.69/…0.69/…5.70,点击到派发 0.21–5.01 s;r3:三条派发 mod 5 秒同为 2.43)已不成立。

### 12.4 ④ R8 预看成片——过〔r5;记账员对 `fv-table.txt`、`post-quit-checks.txt`、`sc-summary.txt` 同值〕

- **首开 ×3 / 再开 ×4**:首开(open1/4/6)点击→canplay 1136.4/1131.6/1136.4 ms;关掉再开(open2/3/5/7)1112.4/1109.5/1111.2/1110.0 ms。预期「再开约 1.5 秒以内」成立;修前再开 5.1–6.1 秒(r2:6123/5116/5123/5112 ms;r3:5133 ms)。
- **可播**:open1/3/5/6 各真实点一次原生播放钮,currentTime 从 0 走到约 3.22(采样 13 行、3.1 秒),再真实点暂停在 4.17–4.20;video 3840×2220、duration 210.791667 秒、readyState 4、paused、autoplay false、controls、error null;面板 [24,24,1872,1002];版本条「当前版 道劫EP01-断剑为谁而鸣-4K.mp4 · 2026-12-03 13:11 · 716.3 MB」,「上一版」禁用(本章只有一版)。
- **关预览**:7 次均真实点 ✕,层即拆(overlays 空)。
- **读句柄**(`lsof -nP -p 44569` 里对成片件的句柄):
  - 未播放就关的开(open2/4/7):开前 0 → 开后 0 → 关后 +2.5/+6/+12 秒均 0。每次开有 2 条被播放器中止的续传(206 后 `net::ERR_ABORTED`),**没有再各留一个句柄**(r2 记的是每中止一次续传多留一个,9→13)。
  - 播放过再关的开(open1/3/5/6):开前 0 → 开后 0 → 播放中 1 → 暂停后 1 → 关前 1 → **关层后 +2.5 秒仍 1**。之后归零的时刻:open5 与 open6 在 +8.1 秒仍为 1、**+12.15 秒为 0**;open3 在 +12.6 秒仍为 1(其间 +6 秒经 CDP 对 guest 做过一次强制 GC,无效)、+37.3 秒时已为 0;open1 在 +2.8 秒仍为 1、+32.2 秒时已为 0(后两组是事后手动 `lsof` 读到的边界,未夹到更细)。**释放由什么触发未定谳。**
  - **不累积**:7 次开前读数都是 0;应用退出后 0(`post-quit-checks.txt` mp4 holders 0)。
- **旧会话失效(R8-4 同类读数,顺带)**:每次再开媒体桥换新口新令牌,上一次的口在下一次打开时已不在听;7 个会话口(63886/64183/64320/49631/49672/51472/51567)退出后 0 listener。本轮未再做「旧 URL 取件被拒」的 fetch。
- **sidecar**:全程 `POST /comfy/bridge/final-video` 200×7、**400×0**;`GET /comfy/bridge/final-video` 404×7(每开一次一条,落地前那一拍)/200×7(r2 是 404×24/200×6)。
- **零写对拍(全程)**〔r5;记账员对 audit 日志同值〕:`snap-faces-pre-launch` 对 `snap-faces-final`——IP/MA store(39162 条)只根层 6 件 mtime 变(见 §12.10);exports 33 件、remotion 524 件 0 差异;引擎面 my-nodes 165 条 mtime 更新(启动同步,size 同),其余 0 差异;webview 三面是 leveldb 压缩噪声;存盘只读探针 pre-launch 与 final 逐项同。audit 7 次全一致 12404/12404。

### 12.5 ② 回归——过〔r5;记账员对 engine 行数、13 面对拍、`canvas-r5-*.json`、audit 日志、F-3b 与边界汇总表同值〕

量测窗 06:17:25→06:20:11(覆盖工作台三开+导出键真实点击+三关);窗前在 guest localStorage 置调试键 `manying.workbench.debugOpen=1`(键 24→25),窗后摘除(键 25→24);视口未动;本轮未做节点拖拽(与 r3 同)。

- **AC13① 不离开画布——过**:guest `performance.timeOrigin` 1796278306395.8 在 base2/open1/closed1/open2/closed2/open3/closed3/final 八点恒定〔r5;盘上可直接读到其中 7 点,见 §12.13(a)〕;宿主 webview 数 1。
- **AC13② 工作流同一份——过**:`graph.serialize` sha16 35fdeb5def57d876(raw=stripped,125168 字节)窗内恒定。
- **AC13③ 视口不动——过**:ds {scale 0.273, offset [19, 207]} 恒定。
- **AC13④ 零切换——过**:engine.log 行数 383284→383284,`[MY开单]` 808→808;画布章恒 chapter-001;整个会话无 `got prompt` / `Prompt executed`(没跑过工作流)。
- **AC13⑤ 打开零写入——过**:13 面(size+mtime)快照 pre-vs-post:IP/MA store(39162 条)/ exports / remotion / 引擎六面 / IndexedDB / Session Storage **0 差异**;Local Storage 仅 leveldb 压缩换文件(差异 6 条全在 leveldb 簿记件);键级宿主 31=31、guest 25=25 逐键值同。
- **AC-P4①——过**:app.log 窗内无新增(全程 6 行);诊断当日文件全文读毕,Studio 类关键词(`Studio addJob` / `ensureSession` / `chapter-video` / `remotion-studio` / `openStageWorkflow` / `Renderer process gone`)全文件各 0 命中;LISTEN 快照夹住本窗(前 06:16:10、后 06:24:20)无 Studio 代理口(窗内未单独快照,如实记)。
- **AC-P4②——过**:宿主视图文案恒定,宿主 `[role=dialog]` 0,三次关层加载遮罩 0 命中;开层时遮罩仍闪(54/1/2 ms,r3 为 48/2 ms;AC13⑦ 旧留注,不判)。
- **F-3b「清单→单镜→返回」(引擎在,正常路径,真实点击)——过,两跑**:开清单 +138 ms「整章镜清单」19 行 → 点第 1 行 +127 ms「单镜详情」带返回钮(`data-act="back-list"`、文本「◀ 返回镜清单」)→ 真实点返回 +106 ms 清单回放,正文(1661 字)与清单 HTML(5842 字)同下钻前**逐字相同**,返回后 400 ms 内 guest 零 `/my_daoyan` 请求、零任何请求;第二跑(第 2 行)+133/+104 ms 同。人审条「通过」「驳回」两钮 disabled——**未点**。宿主 toast 0。**施工员点验④「引擎在时『清单→单镜→返回』改回放」(r3 未量)至此真机量到过。**
- 工作台窗内细读(与 r2/r3 同态):宿主 toast 每开恰 1 条 type=error「工作台未能打开:原因见工作台内说明」;拒答态导出键 disabled、title 可读;对它真实点击后 8.0 秒窗内宿主 toast 0、guest toast 0、`POST /comfy/bridge/workbench/project` 0 次。

### 12.6 ⑤ 新文案(D-12)——过〔r5;记账员对 `asar-renderer-copy.txt`、`f6-replace` 记录、分片 sha 比对同值〕

- **量前只读核**:装机 asar renderer 分片 `out/renderer/assets/studio-CgjoZPMp.js` 里画布来源 storyboardTable 的拒绝在两处 `saveAgentWorkData` 之前;新末句「分镜 JSON（Remotion 分镜源数据）目前没有直接编辑的入口」×1,旧末句「分镜 JSON 不在画布改」0 处。
- **零写护栏**:audit 两次一致(14:22:22 与 14:23:40,应用在驾);chapter-001 的 30 个分片 sha256 逐件同;13 面 pre-f6 对 post-f6:store / exports / remotion / 引擎面(除收件箱目录 mtime)/ IDB 0 差异;存盘只读探针前后逐项同。
- **复现(真实鼠标/输入事件)**:真实点 storyboardTable「编辑」→「编辑分镜表 · chapter-001」铺满层,文本域预填 23229 字、未改前「保存」禁用。第一次尝试**未点保存即停**(脚本 Meta+A 全选没生效,探针插进了正文中间,保险「文本域值逐字等于探针才点保存」判不等→ABORT);第二次换入 184 字探针 JSON、核对逐字相等后真实点「保存」→ +1 ms「保存中…」→ **+3082 ms** 状态行翻 error 色,原文全文「保存被拒:画布文本域只接受分镜表文本（与 App 工作台节点「编辑」浮层同一格式），不接受 JSON（Remotion 分镜源数据）：JSON 保存的是重新序列化后的分镜表，画布读回校验对它恒不一致。请粘贴分镜表文本保存；**分镜 JSON（Remotion 分镜源数据）目前没有直接编辑的入口**」——末句即新文案(r2 是点击后 9134 ms 才翻、派发 +3.5 秒)。宿主派发 item 7 @06:22:54.388Z。随后真实点「放弃修改并关闭」。
- **与 r2 读数的一处差异(未追)**:本次同句宿主 error toast 1 条(140 字 1 行),r2 记「宿主 toast 0」;成因未核。
- sidecar:`POST /comfy/bridge/stage/doc` 200×1(暂存)→ `GET …?saveId=` 200×1(宿主取件即吊销),`bridge-inbox/stage/stage-doc-save/` 现为空目录;诊断对这次拒绝不记行。受理文本保存后的读回状态本轮未做(禁做项)。

### 12.7 ⑥ 快轮询的代价——量到:无风暴、无报错堆叠、渲染进程稳〔r5;记账员对 `poll-summary.txt`、`poll-analysis.txt` 同值〕

- **A 窗·画布页开着不动 60 秒**(06:27:16.48→06:28:16.79,60307 ms,`visibilityState`=visible):sidecar 访问日志 +213 行(`GET /comfy/bridge/actions` 200×121、`GET /comfy/bridge/storyboards` ×30、其余为 5 秒 tick 的既有请求),非 2xx 0、非访问行 0;CDP 在宿主页侧逐条计时 `GET /comfy/bridge/actions` **120 次、1.99 次/秒**,相邻间隔 min 497 / p50 500 / p95 501 / max 502 ms——**在途锁没有跳拍**;窗内诊断新增 0 行、app.log 0 行、engine.log 0 行、CDP 异常 0。宿主页 JS 堆:起 62.2 MB,每 10 秒采样 52.0/67.8/65.2/61.7/59.7/51.5 MB,止 52.9 MB(锯齿,无单调增长)。60 秒内 CPU 时间:主进程 +0.36 秒、宿主渲染 +8.5 秒、GPU +11.3 秒、guest 渲染 +2.0 秒(画布自带三秒一次的 `/was/threejs/api/render`,**无法把这部分归给快轮询,不归因**)。
- **B 窗·引擎停约 30 秒**(06:28:17.44 起,30812 ms;对本实例 sidecar 的引擎子进程发两次 SIGTERM 凑「引擎不在」时长):时间线(相对 T0)=杀#1 → +4186 ms 宿主状态轮询翻未跑、webview 卸载,同刻 `POST /comfy/engine/start` 200 → +12042 ms 引擎监听(pid 59483)→ +12044 ms 杀#2 → +21487 ms 引擎监听(pid 59940)→ +27878 ms webview 重挂(新 timeOrigin,8 节点)。**引擎不在听共约 21.5 秒,webview 不在 23.7 秒。**sidecar +202 行:`POST /comfy/bridge/reference` 200×86(全在 +23.5…+27.9 秒,重挂时宿主重推分镜图引用;**400×0**)、`GET /comfy/bridge/actions` ×62;非 2xx 0、5xx/Traceback 0;非访问行 2(「检测到引擎退出,自动拉起」「守卫拉起失败: 引擎进程启动后立刻退出了」)。
- **有没有请求风暴——没有**:webview 卸着的那 23.7 秒里宿主照常每 500 ms 拍一次(CDP 计 61 次、1.98 次/秒,最大间隔 1431 ms);唯一的小突发在重挂那一秒(第 27 秒 7 次),随即回到每秒 2 次;guest 侧请求在引擎不在时一律 `net::ERR_CONNECTION_REFUSED`,无重试堆叠。
- **渲染进程是否稳定——稳**:宿主渲染进程 pid 44598 全程未换(无 `Renderer process gone`,诊断窗内新增 0 行,CDP 异常 0);guest 渲染进程因 webview 重挂换成 pid 60422(预期)。宿主页 JS 堆 57.2 MB → 重挂刚完成 166.6 MB(重挂时宿主页发出 62 个 `data:image/jpeg…` 图片请求,单个最大 6.24 兆字符)→ 20 秒后 67.2 MB;RSS 宿主渲染 721.7→975.8 MB、主进程 549.4→647.3 MB(窗末读数,**其后是否回落未量**)。
- **引擎回来后 20 秒(C 段)**:sidecar +70 行、`GET /comfy/bridge/actions` 41 次(2.05 次/秒)、非 2xx 0、异常 0;引擎 pid 59940 在听,全机只有这一个引擎进程;引擎日志窗内 +483 行(两次启动的启动日志)。
- **全程口径**〔记账员对 `sc-summary.txt` 同值〕:整个会话 sidecar 日志 5493 行里 `GET /comfy/bridge/actions` 200×3012(会话约 26 分钟,折算约 2 次/秒;一轮评审估的「长开画布一天约 17 万行」量级成立)。
- **未量〔r5 K〕**:每拍 `writeReceipts`(每秒两次 `localStorage.setItem`,内容相同)的落盘量;60 秒空闲窗里的 CPU 时间归属;重挂后 RSS +254 MB / 主进程 +98 MB 是否回落。

### 12.8 ⑦ 返回钮边界——过(模拟前提)〔r5;记账员对 `boundary-table.txt` 同值〕

- **真前提为什么量不了**:r3/r4 与本役 B 窗都量到引擎死后宿主 ≤5 秒即卸 webview(本役 +4.19 秒),引擎 ≥12 秒才回,浮层活不到「恢复」那一刻。
- **换法(不改应用、不写盘)**:对 guest 的 CDP 会话开网络离线模拟(只有 guest 取不到引擎,宿主状态轮询照常,webview 不卸)→ 开 storyboardTable「详情」得降级清单 → 关离线=「引擎恢复」→ 点行。
- **A 段(不动数据,行数相符)**:离线开 +450 ms「整章镜清单」19 行载荷清单(横幅原文与 r3 引擎死亡时逐字同)→ 恢复后真实点首行 +490 ms **对得上镜,直达「单镜详情」**,返回钮在 → 真实点返回 +96 ms **回放屏上那份降级清单**(HTML 5761 字、正文 1740 字逐字同),返回后零 `/my_daoyan` 请求。
- **B 段(仅 guest 内存:把 storyboardTable 载荷 `tableRows` 裁成 18 行)**:离线开 +445 ms 降级清单 **18 行** → 恢复 → 真实点首行 +489 ms 引擎 19 镜 ≠ 18 行,**对不上 → 渲染出新清单**:「整章镜清单」19 行带 id,带警示「表/分片换代不一致，请重开工作流（本清单按最新分片渲染，点击行按镜 id 直达）」→ 从新清单真实点第 3 行 +489 ms「单镜详情」带返回钮 → 真实点返回 +99 ms **回到的是新清单**(与下钻前逐字同),**不是旧的 18 行载荷清单**;返回后零 `/my_daoyan` 请求。
- **复原**:以原载荷回写,行数回 19,serialize sha 回到裁剪前的 ada40447f6d56655;guest 网络探针恢复。
- **判读**:评审①所记「返回回到屏上从没显示过的旧清单」在装机包(引擎下发的 `detail.js` sha16 43c17f4c506328e0,与 HEAD 同)上**不复现,返回恒回屏上这份**。**前提是模拟的**——网络层断的是 guest 一侧,不是引擎进程死亡;真实用户在本机到不了这个状态。

### 12.9 一次性测试章量法第二次尝试(AC-T3-2)——未量〔克隆2;记账员对前置、冒烟日志、HID 采样、存盘指纹、删除断言件逐数同值〕

- **时间与结论**:14:53:17 → 15:10:14;**AC-T3-2「分镜表改一字保存→读回状态→复原」仍未量**(measured=false)。做到:步骤 0(前置四项)、步骤 1(留克隆冒烟,`EXIT=0`、`ok=true`)、收摊;没做:步骤 2(起实例/起引擎)、步骤 3(进项目→工作台→分镜表「编辑」浮层→改一字→保存→读状态行→复原→再保存→读状态行)、步骤 4(保存前后对拍)。零界面操作、零保存、本役未起任何实例。
- **偏差(量法员之过,源件自记)**:发车命令里那探空闲(14:58:41,`HIDIdleTime` = 254,508,625 ns = **0.25 秒**)**已经读到用户回机,却没做成闸**——命令写的是「打印读数后照常发车」。冒烟在用户在机期间跑了 1 分 57 秒(14:58:41→15:00:38);冒烟报告自记 `windowVisibility="visible"`、`foregroundViolation=false`、`documentHasFocus=false`;15 个前台采样=ZCode×11、Google Chrome×4——冒烟窗口没抢前台、但是可见态;**有没有打扰到用户,本役量不了**。读到 0.25 秒之后没再做任何界面操作。
- **步骤 0 前置(全过)**:外接盘在位;audit 基线一致 12404/12404(对照快照 `20261203-143710-p3-1203-r5-post`,`AUDIT_EXIT=0`);Mac 引擎队列空闲(17001 无监听、17000–17999 段无监听、无 image_gen 进程=引擎未起);用户仍离开机器(14:53:17 = 8,396 s;14:54:27 = 8,465 s;14:57:38 = 8,657 s)。
- **步骤 1 留克隆冒烟**:命令比派单多带 `MYSTUDIO_SMOKE_DEBUG_PORT=9517`(脚本缺省随机 9400–9799 含禁用的 9777);14:58:41 → 15:00:38 `EXIT=0`;报告 `ok=true`、`runtimeProblems=[]`、六阶段全 ready、storyboards=19/19;克隆 `mystudio-project-workflow-run-e6uNQ6`(3.8G,73,278 文件)已留;源引擎家 `remote-engine.json` 不存在(克隆里也没有);`remote-image-token.txt` 拷过、冒烟退出时脚本已抹(Chromium 缓存同时抹除)。
- **冒烟会话走过的路(对 AC-T3-2 零证据力)**:sidecar 访问日志 301 条全 200;`POST /comfy/bridge/stage/doc` **0**、`/comfy/bridge/writeback` **0**、`/comfy/bridge/reference` 0;`POST /comfy/engine/start` 3 次;`comfyAction.dispatch` 1(`open-shot-image`)——**冒烟没碰任何保存路径**。克隆里引擎起没起来:未量(15:03:03 核时 17001/17595/9517 均无监听)。
- **收摊**:删克隆前把克隆 `logs/` 拷进证据夹(3 件,`diff -r` 逐字节同;拷前按内容扫令牌 0 命中)→ 15:07:59 `clone-delete.py`(路径经环境变量传入)五道断言全过(系统临时目录的直接子目录、名字合 `mystudio-project-workflow-run-******`、真目录非符号链接、带 keep-clone 标记、无进程在用)→ 删前 73,278 文件、`removed=true` → 15:08:40 复核目录不存在、`$TMPDIR` 下无任何克隆。**audit 三次一致 12404/12404**(14:54:03 / 15:02:50 / 15:08:43);**真存盘清单指纹三次全同**(`clone-store-sha.py`:12411 件 / 592,840,836 B / 聚合 sha256 `f367b88f…ae41` / manifest sha256 `ed1154f5…a19e7`,逐件清单 `diff` 空)。**Mac 存盘零写入**;未建快照(只跑 audit),外接盘快照目录只有 r5 的 `…r5-post` 一份。
- **量法员重派提示(照录要点)**:①空闲探针要写成闸(每步发车/界面操作前探一次,<120000000000 ns 不发车);②**克隆的引擎从哪来,动手前先定**——克隆的 comfy 家没有引擎源码与 venv,`comfy_home()` 缺省又落 `<userData>/comfyui`(`apps/backend/comfyui/manifest.py:89-93`);看得到的路只有 `MYSTUDIO_COMFYUI_HOME` 指回真引擎家,但那会让克隆实例往真引擎家写(input/logs/自定义节点部署),与「写只许发生在克隆内」冲突,**须主会话或用户裁;裁不下来=这项在克隆里量不成**(读码推断,未实测);③起实例前重拷 `remote-image-token.txt`、收摊删;调试口显式给;④现成可复用 `clone-store-sha.py`、`clone-delete.py`(均在证据夹);⑤读码得到的落点(节点钮 `data-kind="edit-doc"` `stage-node.js:339`、状态行 `[data-live="doc-status"]` `doc.js:317-329`、保存钮 `[data-act="doc-save"]` `doc.js:116-119`)——**没对装机包内核对**。

### 12.10 数据保护与收摊〔r5;记账员对快照日志、audit 七次、退出后核对同值〕

- **写前快照**(三道锁):`snapshot --label p3-1203-r5-pre` → `/Volumes/郑冰津/MA/快照/20261203-140709-p3-1203-r5-pre`,方式 copy,文件 12409,登记 12404/盘上 12404/缺失 0,逐文件校验过,exit 0;按「只留一份」替换了 r4 的 `…r4-pre`。**写后快照**:`…/20261203-143710-p3-1203-r5-post`(同口径,exit 0)替换了本役的 pre;`list` 现仅此一份(另有 11-30 的 `.incomplete-…` 旧残目录,先于本役存在,未动)。
- **audit 七次**(14:06:43、14:10:17、14:22:22、14:23:40、14:36:27、14:37:05、14:39:43)全部「一致 12404/12404」。
- **存盘写入记录(如实)**:本役未直接写 IP/MA 存盘;所起实例在启动后约 47 秒由 App 自身重写了 `IP/MA/store/` 根层 6 件(大小逐件不变、`git hash-object` 与 IP/MA git HEAD 逐件 SAME,只 mtime 变——与 r2/r3 同一启动行为,不在 guard 清单内);引擎家 my-nodes 与装机包同步(165 条目 mtime 更新、size 同);⑤ 的 JSON 试存在桥收件箱落过一个暂存件,宿主取件即吊销。成片件现为 751,099,464 字节、mtime 13:11:13、mode 0o644,在起实例前已是这个状态(别的会话重出),非本役所为,本轮只读未动。
- **实例退出**:14:36:38.191 对 pid 44569 发 SIGTERM,0.6 秒后退出;应用退出后遗留子进程 0;9851 / 17001 / 17595 / 17596 / 17600 及 7 个 R8 会话口退出后 0 listener;漫影主进程 0;存盘写锁不存在。Chrome for Testing(pid 51242,9222)等别的会话进程仍在、未动。
- **删文件**:本役未删任何文件(两件超大探针输出 `poll-log.json`、`poll-cdp-requests.json` 做了就地改写压缩,文件名不变)。
- **两处读数瑕疵〔r5 自记〕**:发车前探针假读数(§12.2);14:50:37 一次模糊匹配数到 5 条进程(管道直接数了条数、没逐条看是什么),此后两次精确匹配均为 0,以精确匹配为准。
- **收摊后日志面**:sidecar 5493 行全量分类(访问日志 5483 行逐行归入 method/path/status,非 2xx 共 8 行=final-video GET 404×7 + workbench GET 404×1);诊断当日文件 22→51 行、新增 29 行全读(`comfyAction.deferred` 0、warn 0);engine.log 383038→383772(+734,三次引擎启动日志;`[MY开单]` 805→812),无 `got prompt` / `Prompt executed`。

### 12.11 顺带发现〔r5 I;不判,供记账〕

1. 关层后成片件的 1 个读句柄不是立刻放:播放过再关,关后 +2.5 秒仍在,归零落在关层后数秒至数十秒之间;强制 GC 无效;不累积;释放由什么触发未定谳。
2. 「点击→可播」下限约 1.1 秒是画布侧定的:派发 0.13–0.54 秒就到了,页面却要等下一拍(每秒一次)才去取件;每次开固定先吃一个 404。
3. `consumeComfyBridgeActions` 每拍无条件 `writeReceipts`(=一次 `localStorage.setItem`,内容相同;`comfy-bridge-action-consumer.ts:90`),现在每秒两次;落盘量未单独量(会话内 Local Storage leveldb 文件集体积基本不变)。
4. webview 一重挂,宿主页就为 62 个 `data:` 图片请求付出约 110 MB 的瞬时堆增长,20 秒后回落;宿主渲染进程 RSS +254 MB 是否回落未量。是既有挂载行为(每次引擎重启都有),非本轮改动所致。
5. 引擎停窗里 sidecar 打了一行「守卫拉起失败: 引擎进程启动后立刻退出了」——是补杀那一刀正落在守卫拉起的进程刚监听 2 ms 时(`engine_manager.py:2906-2907` 的判据),守卫就此停手;之后 pid 59940 起来了,但日志里没有第二条「自动拉起」、也只有一条 `POST /comfy/engine/start`,由谁拉起未追。真实用户不会在引擎刚起 2 毫秒时杀它。
6. app.log 新见两行 `task_policy_set … invalid argument (4)`(重挂起新渲染进程时);mojo「Message rejected by blink.mojom.Widget」在挂载/重挂各一行(r2 有六行)。
7. ⑤ 的拒绝同时弹了一条宿主 error toast(r2 记 0);诊断不记这次拒绝。
8. 单镜 #03 的 `chapter_image` 请求回 400(#01/#02 回 200),未追。
9. F-3b 正常路径下,单镜详情开层时 guest 会发一次 `POST /my_bridge/open_receipt`(200),是应用自己的开层回执。
10. 成片件已被别的会话在今天 13:11 重出(751 MB),本章仍只有一版。

### 12.12 r5 未量 / 未做清单〔r5 K〕

⑦ 真引擎死亡路径下的「浮层开着时引擎恢复」(不可达);关层后读句柄释放的精确时刻与释放机制(只夹出区间);宿主渲染进程重挂后 RSS +254 MB、主进程 +98 MB 是否回落;每拍 `writeReceipts` 的落盘量;60 秒空闲窗里的 CPU 时间归属;工作台窗内的 LISTEN 快照(只用窗前窗后两张夹住);引擎停窗里 pid 59940 由谁拉起;单镜 #03 `chapter_image` 400、⑤ 宿主 toast 与 r2 读数之差、Meta+A 全选未生效的原因(未追);受理文本保存后的读回状态、F-6 改一字保存(禁做项);AC-R8-2 两版切换、节点拖拽(本机仅一版;派单未列);`build-mac.sh` exit=0、签名证书(未重核);vitest / 机器例(未跑,派单未列)。

### 12.13 记账员只读核对(实跑;日志 `.tmp/phase3-1202/logs/r5-closeout-bookkeeper-recheck-1203.log`)

- **承重读数逐数对盘同值**:装机 asar sha256(记账员 15:22:33 复算,CMP=SAME);预看成片 7 次与工作台 3 次各列(`fv-table.txt`、`wb-table.txt`);派发栅格 11 条及 mod 值(`dispatch-grid.txt`;诊断读全件 dispatch 11 / deferred 0 / parsed 51);读句柄各开采样列与退出后 0(`fv-table.txt`、`post-quit-checks.txt`);sidecar 全量分类(`sc-summary.txt`:5493 行、final-video POST 200×7、400×0、GET 404×7/200×7、actions GET 3012、非 2xx 8、非访问 10);快轮询 A/B/C 三窗计数(`poll-summary.txt`、`poll-analysis.txt`);回归面(engine 行数 383284→383284、`[MY开单]` 808→808、13 面对拍差异 6 条全在 leveldb 簿记件、audit 七次一致、快照两份、F-3b 与边界汇总表);⑤(包内扫描新末句 1 / 旧末句 0、状态行翻转 dt 3082、分片 sha 比对 SAME);克隆第二次尝试(冒烟 EXIT=0、发车前单探 254,508,625 ns、HID 采样 91 行无一条到 120 秒、存盘指纹三次同值、`diff_exit=0`×2、`AUDIT_EXIT=0`×2、删除断言五道 ok 且 fileCountBefore 73278)。
- **代码位**:`1bf807e4f`、`b4817ecf4`、`6cee43883`、`0ff4e6a5c`、`df3eba053` 均为 HEAD(`4c10d0dee`)祖先;`git diff --stat df3eba053 HEAD -- apps` 为空。
- **令牌形态扫描**(只报件数与语境类别):两份源件与证据夹共 231 件中 JWT 形态 0、`token=`/`Bearer`/`sig=`/`api_key` 后带值 0;源引擎家远端图像令牌值在位,在这 231 件中命中 0(值全程未打印)。≥32 位十六进制串落在 41 件(64 位 38,862 处=分片与文件 sha256、快照里以 sha256 命名的音频文件名;40 位 15 处=git 对象号与提交号;32 位 46 处=CDP 请求号、ComfyUI `client_id`、回执 `queueId`、工作流路径键;43/45 位 4 处在 3 张 PNG 的二进制里)——逐类看过均为哈希或标识语境,无令牌类串。
- **源件与盘面的小出入(不影响结论;源件原文未改)**:(a)〔r5〕§L 记 `canvas-r5-*.json` 15 份,盘上 12 份;§E.1 记 AC13 八点恒定,窗内盘上可直接读到 7 点(base2/open1/closed1/open2/closed2/open3/final),closed3 一点无独立件;(b)〔r5〕§G.1 记宿主渲染进程 RSS 721.7→721.7 MB,`poll-summary.txt` 原值为起 721,232 KB、止 721,712 KB(同口径起值应为 721.2);(c)〔r5〕自记证据 213 件 121 MB、交卷前核源件 222 行 42,623 B——现数为量法员补 16 件后 229 件、源件定稿 223 行 43,449 B(14:51:28)。

### 12.14 对 §10 的增量(未闭合与候裁)

**本窗销账/推进**:
- §3.6「两条的真机读数均未量」→ **已量**(D-14 ①②),读数见 §12.3、§12.4。
- §10.2「访问日志约 10 倍未实测」→ **已量**(约 2 次/秒,整个会话 3012 行;无风暴);「真机『上一条还在缓冲时点再开』未量」→ r5 四次关掉再开 1109.5–1112.4 ms 未见停顿,但该特定场景**未单独构造**,仍候;「多挂载成本未实测」→ 仍未量(本轮单挂载);「出错路径 toast 频率 ×10 建议限频」→ 仍未量(本轮未构造出错路径)。
- 「1203 凌晨补修」留下的施工员点验④(引擎在时「清单→单镜→返回」改回放)→ **r5 真机两跑量到过**(§12.5);F-3b 边界残留(评审①「返回回到从没显示过的旧清单」)→ **模拟前提下不复现**(§12.8),真前提不可达。
- §10.1 第 1–5 条与 §10.2 其余条(IPC 契约红落库、media-bridge URIError→400 两件落库、索引刷新、静默门实例名字面量、付费动作防连点窗口 ≤0.5s、`note` 用途注释失实等)r5 **未触**,仍候。
- 留空 10 条 AC 的未量原因未变:r5 未碰人审(AC-T2-3/4/5/7)、样本面(AC-T1-2、AC-T2-1)、对比正向渲染(AC-T2-6)、App 面编辑浮层回归(AC-T3-3)、两版切换(AC-R8-2)。

**新增候裁**:
- **候用户裁**:①AC-T3-2 一次性测试章量法是否再派(两次未量;第三次须先裁克隆引擎来源)或就此留空收官;②「点击→可播」约 1.1 秒下限(画布侧每秒一次取件重试)是否要压,还是设预期用;③r5 夹入库口径并入既有「证据夹入库口径」(现四个夹)。
- **交主会话裁**:①量法员偏差(发车探针没做成闸,冒烟在用户在机期间跑了 1 分 57 秒)是否需向用户说明;②关层后读句柄数秒至数十秒才释放的触发机制是否追;③§12.11 第 3–9 条是否立案;④GitNexus 索引仍未刷新(本笔 detect-changes 读数见提交说明)。

### 12.15 证据夹

`research/evidence-r5-1203/` **未入 git**(在 .gitignore 的 .trellis 范围内;记账员 `git check-ignore -v` 核得 `.gitignore:135`)。记账员现数:**229 件、131,343,291 字节(125.3 MiB)**——顶层 226 件 + `clone-logs/` 3 件;≥1 MiB 的 34 件(13 面快照 JSON 9 件、PNG 22 件、真存盘逐件清单 3 件,合计 115.2 MiB),其余 195 件 <1 MiB;PNG 共 35 张(均为 CDP 页面截图=目标窗口内容,无全屏截图;最大 4.5 MiB)。复验员自记「213 件 121 MB」是其交卷时数,其后量法员补 `clone-*` 13 件 + `clone-logs/` 3 件=16 件,213+16=229 对上。令牌形态扫描见 §12.13。

## 13 1203 傍晚·收尾(Windows 部署/杂项清理/立项)

> **记账说明**(傍晚记账员,派单 1203 20:31;同一 run `dwfrun-6ca25a51-ea6e-4461-8a7a-b0d8a18418b3`「第三期收官:第二章量法、Windows 部署、立项与归档」;run 脚本头注记用户 1203 裁定六件——改一字保存在第二章量、做 Windows 部署、查清剩余问题没有就归档、第五期立项、杂项清理、评审意见另立小任务;三路并行,本节记其中三段——Windows 部署、杂项清理、立项;「第二章改一字保存量法」排在本笔之后,结果随后另记):本节只记过程与读数;结论与指针在 `prd.md` 文末「1203 上午·按建议收尾」的傍晚各条。读数来源逐处标明——
> - **〔前核〕**=「Windows 部署前核对员」四轮返回(节点 #546464、#546544、#551226、#551258);**〔脚本〕**=工作流脚本节点返回(#551275 推送、#551277 部署首轮、#551388 与 #551396 清理核对、#551390 与 #551398 立项核对;看板 report 节点随文注);
> - **〔诊断〕**=「Windows 装机核验员」修复前那一轮(#551279,ok=false);**〔修复〕**=「Windows 部署修复员」(#551298);**〔核验〕**=同一核验员修复后那一轮(#551352,ok=true);
> - **〔盘点〕**=杂项清理员两轮清单(#546465、#551191);**〔清理核对〕**=清理核对员两轮(#546533、#551219);**〔清理〕**=执行返回(#551230);**〔补做〕**=杂项清理补做员(#551392);
> - **〔立项5〕**/**〔评审5〕**=第五期立项员两轮(#546466、#551195)与需求评审员两轮(#546542、#551234);**〔立项CB〕**/**〔评审CB〕**=收尾小任务立项员两轮(#551256、#551336)与评审两轮(#551307、#551356);
> - **记账员实跑**只见 §13.6;部署、构建、冒烟、清理、立项一律未复跑,Windows 只做过一次只读探测。
>
> 派单里贴给记账员的读数有截断(核验员 readings 止于第 4 条开头、清理员 done 第 6 条中途、立项员 evidence 第 2 条中途;诊断、修复、推送与部署两节脚本输出、清理的两轮盘点与两轮核对、小任务四轮返回均未贴),全文取自运行库同节点(记账员只读打开、上列节点逐个读完)。标「原文」的条目由程序从运行库逐字取出、不改写(唯一例外:修复员 deviations 里 `<masked>` 一个字样加了反引号,防渲染时被当成 HTML 标签吞掉)。

### 13.1 一览

| 项 | 结论 | 看板(report 节点) | 读数位置 |
|---|---|---|---|
| Windows 部署前核对 | 四轮:前三轮未过(他会话在目标机活动、未跟踪件多一件、`E:\IP\tmp` 新写入),第四轮(19:07–19:13)通过 | 「Windows 部署前核对」=未过 ×3 → 通过(#546510、#551199、#551241、#551274) | §13.2.1 |
| Windows 部署 | 首轮 `deploy-dual.sh --skip-mac --skip-push` **exit=1**(B1 同步段 die,未构建);修复员以 git bundle 把 Windows 仓快进到 `9a2d096eb` 后重跑 **rc=0**(修复员自报;核验员与记账员都没有直接观测到该退出码,凭据=捕获日志末行「🎉 双机部署完成」与盘上实物);装机核验 **ok=true**——Windows 端已部署到 `9a2d096eb` | 「Windows 部署」=**通过**(注「deploy-dual exit=1;核验=true」,#551402) | §13.2.2–§13.2.5 |
| 杂项清理 | 判可删 22 件(A 类 8 件别的会话先删、B 类 3 件、C 类 11 件)全部不在,已入库两件走提交 `12c2ae246`;**1 件(删除前备份 tar)核对员否决、未删** → 脚本 GONE 核对 exit=1 | 「杂项清理」=**未过**(注「12c2ae246」,#551400;未过原因只此一件,属预期) | §13.3 |
| 立项·第五期 | 已立项 `04c2d4da5`(7 件)+`f99ae649c`(评审修订 4 件);评审一轮不通过必改 5 → 二轮 approved;13 个候裁点 | 「立项(第五期+小任务)」=**通过**(#551401) | §13.4.1 |
| 立项·收尾小任务 | 已立项 `5c2dc3423`(7 件)+`b32eac417`(评审修订 3 件);评审一轮不通过必改 2 → 二轮 approved;13 个候裁点(修订轮返回另报 2 条未编号) | 同上 | §13.4.2 |

### 13.2 Windows 部署

#### 13.2.1 部署前核对(四轮;脚本每轮不通过即等 900 秒再探——〔脚本〕#546511、#551200、#551242 三个 `time.sleep(900)` 节点)

- **第 1 轮〔前核 #546464〕**(15:56:08–17:47:11;读数取于 16:02–17:45,16:10–17:32 该员未探测)**未过**(facts 16 条)。blocker 原文:
  - **[01]** ④『无别的会话在途作业』未能确认:目标机桌面会话上有一个 WorkBuddy/CodeBuddy 代理会话正在活动(bypassPermissions,PID 2900,17:36:12 起,17:40:27 仍在派生 shell 跑 git ls-files 等命令,17:44:35 进程仍在),工作目录未能确定;且最近 30 分钟内有非本员的执行者在部署目标仓 E:\IP\MYStudio 跑过 git(.git\index 17:14:13、.git 目录项 17:38:22)。四项指定信号(tmp 新写入、作业进程、部署残留、计划任务)在采样时刻均为空,漫影应用与引擎也无人占用(②③ 成立,强杀不会打断人),但无法排除该会话正在目标仓里作业、与部署的 git pull 加构建相撞;另有 3 个短命进程(17:32:23)未能定性。需会话主人确认该 WorkBuddy 会话在做什么或等它结束后,再复核放行。
- **第 2 轮〔前核 #546544〕**(18:02:11–18:23:22;读数取于 18:05–18:22)**未过**(facts 15 条)。blocker 原文:
  - **[01]** ⑤ 不满足:Windows 仓现在有 2 个未跟踪件——已知的那件之外多了 .workbuddy/memory/2026-12-03.md(17:48:08 由已结束的 WorkBuddy/CodeBuddy「项目排查(MYStudio)」会话写在仓根),口径只允许已知的 1 个。无已跟踪改动,该文件也不会挡 git pull(上游不含该路径),但按口径仍判不满足;需会话主人处置(删掉或明确放行)后复核。
  - 该轮新读到的〔前核〕:上轮那个 CodeBuddy 会话已结束(18:08:24 起三次查无 codebuddy 进程,其 traces 最后写入 17:48:30),它的工作目录就是部署目标仓——在仓根留下 `.workbuddy\memory\2026-12-03.md`(1984 字节,17:48:02–17:48:08,标题「项目排查(MYStudio)」),跑过 vite/vitest 与 `git status`(`.git\index` 写于 17:47:39);`E:\IP\tmp\ch001-assemble-win`(约 97 项)18:08:26 被别的执行者删掉(条目总数 134,826→134,729,执行者没抓到);GitHub `ls-remote` 5 次 4 成 1 败(败那次 `schannel: server closed abruptly (missing close_notify)`);Windows HEAD(`df3eba05`)落后 GitHub main(`d8cf1b5b4`)12 个提交、148 个文件。
- **第 3 轮〔前核 #551226〕**(18:38:22–18:52:25;读数取于 18:41–18:51)**未过**(facts 14 条)。blockers 原文:
  - **[01]** ④ 不满足:近 30 分钟内 E:\IP\tmp 有新写入——18:37:32–33 新建 E:\IP\tmp\audit-release-win-rollback-9f78b4386ecd4db29edab0cffd3a5079(装机目录 E:\IP\manying-studio 的整份副本,4,223 件 0.84 GB,时间戳保留),另有执行者在 18:31:57 于 E:\IP\MYStudio 跑过 git。执行者未能识别(不是本员;WorkBuddy 审计日志里没有这类命令;Mac 仓库脚本里搜不到这个名字);复制进程已结束,18:48:27–18:49:39 轮询零新进程,18:51 复查无后续写入。若这是部署发起方自己做的回滚快照,请确认后再放行;否则属别的会话在部署目标上的在途作业。
  - **[02]** ⑤ 不满足:Windows 仓仍是 2 个未跟踪件(.workbuddy/memory/2026-12-03.md 未处置 + 已知那件),口径只允许已知的 1 个;无已跟踪改动,该文件不会挡 git pull(上游不含该路径),需会话主人删掉或明确放行。
  - 该轮新读到的〔前核〕:`audit-release-win-rollback-9f78b438…` 的内容=装机目录 `E:\IP\manying-studio` 的整份副本(4,223 个文件、0.84 GB,文件时间戳保留在 10:41);执行者线索——Mac 仓库与记忆目录搜不到 audit-release / win-rollback 字样,WorkBuddy 审计日志末 400 行里没有 robocopy 或 audit-release 类命令;GitHub `ls-remote` 8 次 2 成 6 败(18:42:28–18:45:22 连续失败,`schannel: failed to receive handshake / server closed abruptly`),约 3 分钟整段不通。
- **第 4 轮〔前核 #551258〕**(19:07:25–19:13:58)**通过**(ok=true、blockers 空)。15 条读数逐条照录(即派单所贴「pre」数组;记账员把派单与运行库逐条对过,未见出入):
  - **[01]** ① SSH:命令 ssh -n -o BatchMode=yes -o ConnectTimeout=10 zbj@192.168.0.101 "echo SSH_OK & hostname & ver" 回 SSH_OK / ZBJ / 10.0.26200.9711,exit 0(19:08:07);本轮读数取于 19:08–19:13。
  - **[02]** ② 应用未在跑:Get-CimInstance Win32_Process 按 Name/ExecutablePath/CommandLine 匹配 manying|MYStudio|manying-studio|image_gen 得 0 个进程(19:08:07 与收尾前即时复查 19:13:18),Get-Process 名匹配 0 个,辅助口 17595/17596 无监听;计划任务 StartMYStudio State=Ready。
  - **[03]** ③ 引擎队列:Windows 本机 curl.exe -s --max-time 10 http://127.0.0.1:17000/queue 回 {"queue_running": [], "queue_pending": []}、HTTP 200,即 0/0(19:08:07 与即时复查 19:13:18)。
  - **[04]** ④ E:\IP\tmp 新写入:两次递归(139,715 项)中 LastWriteTime 或 CreationTime 落在近 30 分钟内的条目都是 0(窗口 18:38:56–19:08:56、18:43:18–19:13:18);根目录 mtime 与最新条目写入时间都停在 18:37:32(最新创建 18:37:33),距即时复查已 36 分钟。
  - **[05]** ④ 留存物:E:\IP\tmp\audit-release-win-rollback-9f78b4386ecd4db29edab0cffd3a5079(装机目录的整份副本,4,223 件 0.84 GB,18:37:32–33 由未能识别的执行者建立)仍在,此后无任何后续动作;它不是 deploy-dual 垫片,本员未动。
  - **[06]** ④ 作业进程、残留与计划任务:命令行或进程名匹配 ffmpeg|ffprobe|compose|remotion|whisper|assembl|transcode|build-desktop|electron-builder|deploy-dual|robocopy|vitest|playwright|codebuddy 的进程 = 0(19:08:07、19:13:29);deploy-dual-build.bat、.log、.done 均 EXISTS=False;非微软任务 111 个,State=Running 的只有 \MYIAatResponder(同居产品常驻应答器,非本项目),EngineDurable、StartMYStudio 都是 Ready。
  - **[07]** ④ 他人活动:19:09:39–19:10:50 每 5 秒轮询,新出现的非系统进程 0 个;近 30 分钟内启动的非系统进程只有本员自己的 cmd/powershell(19:09:08);无 codebuddy 进程,WorkBuddy 的 sessions/traces 最新仍是 17:48:14/17:48:30;E:\IP\MYStudio\.git 与 .git\index 的 mtime 仍是 18:31:57,仓内此后无 git 动作。
  - **[08]** ⑤ Windows 仓:git -C E:\IP\MYStudio --no-optional-locks status --porcelain=v1 --untracked-files=all 回 2 行,全是未跟踪件、无已跟踪改动(19:09:07、19:13:29)。
  - **[09]** ⑤ 未跟踪件之一:.workbuddy/memory/2026-12-03.md,1984 字节,创建与写入都是 2026-12-03 17:48:08——由一个 WorkBuddy/CodeBuddy「项目排查(MYStudio)」会话写在仓根,该会话 17:48:30 已结束。
  - **[10]** ⑤ 未跟踪件之二:apps/backend/comfyui/my_nodes/web/workbench/assets/index-oZLToRu2.mjs,594,043 字节,创建与写入都是 2026-12-01 21:43:54——今晨 09:59 起就在册的已知件。
  - **[11]** ⑤ 判定依据:上一轮把它按「只允许已知的 1 个」判不满足;本轮经 escalate 请示,主代理答复把第一件算作已知、放行、不删不动,口径改为「无已跟踪改动,且未跟踪件只有这两件」——按此满足。
  - **[12]** ⑤ HEAD 与磁盘:HEAD df3eba053735c0dfd05a1fbcac4dfe89bb3b3f2d,分支 main;E 盘可用 607.36 GB / 1863.01 GB,现有 win-unpacked 与装机目录各 0.84 GB——余量够。
  - **[13]** ⑥ GitHub:Windows 上 cd /d E:\IP\MYStudio && git ls-remote origin refs/heads/main 本轮 5 次全部成功(19:08:10、19:08:14、19:08:18、19:12:35 各 1 秒,19:13:00 用了 23 秒),均回 d8cf1b5b44b7551b93e3bb02770398018723aa9c refs/heads/main;curl https://github.com 回 200(19:08:19);remote 为 https://github.com/xinzhuzi/MYStudio.git,git 未配代理,系统代理 127.0.0.1:7897 启用。提醒:上一轮 18:42:28–18:45:22 曾连续 6 次失败(schannel 握手被掐),连接有过不稳。
  - **[14]** 附带读数(不属①–⑥):GitHub main(d8cf1b5b4)比 Windows HEAD(df3eba05)多 12 个提交、148 个文件;Mac 本地 HEAD 9a2d096eb(19:07:51 提交)比 origin/main 多 7 个未推送提交——deploy-dual.sh:115-122 在 pull 后比对 Win HEAD 与 Mac HEAD,不等会降级 scp 差集(122-158 行),发车前要先推送;Mac 侧无进程与 192.168.0.101 保持连接,无 ssh/scp/rsync 进程,无 deploy-dual 进程。
  - **[15]** ④ 环境读数:query user 显示 zbj 的 console 会话 State=Active、IDLE TIME=none(19:08:07、19:13:29)。
- **看板〔report #546510、#551199、#551241、#551274〕**:「Windows 部署前核对」=未过、未过、未过、通过(注「可以部署」)。

#### 13.2.2 脚本命令与 exit〔脚本〕

- **部署前推送(#551275;19:13:58–19:14:06)**:`/usr/bin/env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u ALL_PROXY git push origin main`(超时 180 秒)→ **exitCode 0**。脚本注释原话:「部署脚本在本机领先远端时会改走 scp 推文件,Windows 树会变脏;先推齐,让 Windows 只从 GitHub 拉」。输出原文:

```text
--- stderr ---
To https://github.com/xinzhuzi/MYStudio.git
   d8cf1b5b4..9a2d096eb  main -> main
```

- **部署首轮(#551277;19:14:06–19:14:12)**:`bash apps/build/packaging/deploy-dual.sh --skip-mac --skip-push`(超时 3,600,000 ms)→ **exitCode 1**(=派单所写 `deployExit: 1`)。输出原文:

```text
[deploy-dual 19:14:06] 双机打包覆盖安装流水线启动
[deploy-dual 19:14:06] ⏭️  跳过 Mac (--skip-mac)
[deploy-dual 19:14:06] ════ Phase B: Windows 远程构建+安装+smoke ════
[deploy-dual 19:14:06] Pulling latest on Windows...
fatal: unable to access 'https://github.com/xinzhuzi/MYStudio.git/': schannel: failed to receive handshake, SSL/TLS connection failed
[deploy-dual 19:14:12] ⚠️  pull 后 Win HEAD(df3eba053735c0dfd05a1fbcac4dfe89bb3b3f2d)≠Mac HEAD(9a2d096eb666cae87891df2ca747ed20ce5be9d7)——origin 陈旧或网络失败,降级 scp 推变更文件...
[deploy-dual 19:14:12]  Windows HEAD=df3eba053735c0dfd05a1fbcac4dfe89bb3b3f2d(差集基准)
--- stderr ---
[deploy-dual ERROR] 差集 213 件超上限 200(静默截断=半套);确认后 DEPLOY_SCP_MAX_FILES=<n> 重跑
```

- **死在哪(记账员读码;`apps/build/packaging/deploy-dual.sh` 在 `9a2d096eb` 的文本,该件 HEAD=工作树)**:B1 段 `:116` 取 Mac HEAD → `:117` 在 Windows 上 `git pull origin main` → `:118` 读 Win HEAD → `:119-120` 相等即过;`:122` 不等 → 降级 scp 差集(差集基准=Windows 实际 HEAD,`:127-129`)→ `:138-139` 差集件数超过 `DEPLOY_SCP_MAX_FILES`(缺省 200)即 `die`。本轮:Windows 上 `git pull` 到 github.com 的 TLS 握手失败(`schannel: failed to receive handshake`)→ Win HEAD 仍停在 `df3eba053` ≠ Mac HEAD `9a2d096eb` → 差集 213 件(记账员复核:`git diff --name-only df3eba05 9a2d096e | wc -l` = 213,`git rev-list --count df3eba05..9a2d096e` = 19)→ 超 200 → die。die 在 B2 构建、B4 安装、B4.5 my-nodes 同步、B5 引擎重启、B6 冒烟、B8 拉起之前——这一轮 Windows 没构建、没装、没冒烟、没拉应用。

#### 13.2.3 首轮核验〔诊断 #551279;19:14:12–19:34:38;探查窗口 19:15–19:33,全部经 `ssh zbj@192.168.0.101` 只读实读〕——**ok=false**

- **读数 23 条,记账员读完,此处只摘要点**:①Windows HEAD 仍是 `df3eba053735c0dfd05a1fbcac4dfe89bb3b3f2d`,装机仍是早上 10:41 的包(装机 asar=构建产物 asar=`0f9d49567a77aa41…`,286,606,458 B,mtime 10:41:43),落后 main 19 个提交/213 件、纯落后未分叉;②③过——引擎在听、队列 0/0,是早上 10:43 拉起的同一实例(pid 35672,本轮未重启);④应用进程 0,StartMYStudio 上次运行停在 10:43:20;⑤装机 155 件在引擎侧全部存在且 sha 相同;与 Mac 仓同名 154 件原始 sha 只 17 件相等,其余 137 件只差换行(Windows 仓 `core.autocrlf=true`),CRLF→LF 后 154 件全等;⑥本轮脚本日志三件不存在(死在 B1,没走到写垫片的 B2);⑦三个点名特征串(500 毫秒快轮询、新拒绝文案、媒体桥两条响应流走 pipeline)在包里都命中,但它们在 `df3eba05` 就已存在、证明不了本轮改动在包内——真正能区分的标记(媒体桥 URIError→400 守卫,提交 `cac66780e`)在包内是旧代码形态。
- **problems 6 条原文**(脚本把它们贴给了修复员):
  - **[01]** ① Windows 仓 HEAD 与 GitHub main 不是同一提交:Win df3eba053735c0dfd05a1fbcac4dfe89bb3b3f2d ≠ main 9a2d096eb666cae87891df2ca747ed20ce5be9d7,落后 19 提交/213 件。原因链(实读+脚本输出):Windows 到 github.com TLS 握手失败致 git pull 失败 → 降级 scp 差集 213 件 > 上限 200 → 脚本 die。
  - **[02]** ④ 应用进程不在:manying-studio.exe 进程数 0(19:15、19:20 两次实读),StartMYStudio 任务上次运行停在 10:43:20。本轮脚本在 B1 就退出,没到 B8,所以没有东西把它拉起;我没有启停任何东西。
  - **[03]** ⑥ 本轮没有构建也没有冒烟:脚本 exit=1 止于 deploy-dual.sh:139;E:/IP/tmp/deploy-dual-build.log/.done/.bat 三件都不存在,日志尾部读不到(本轮未生成,非读取失败)。Windows 侧最后一份构建日志是 10:41–10:42 的 electron-vite-build/electron-builder-20261203024057857.log。
  - **[04]** ⑦ 三个点名特征串在包里都命中,但它们在 df3eba05 就已存在,不能作为「本轮改动在包内」的证据;真正能区分 main 与装机包的标记(media-bridge 的 URIError→400 守卫)在包内是旧代码形态——本轮/今日 10:39 之后的代码改动不在 Windows 装机里。装机目前 = 早上 10:41 那轮的 df3eba05。
  - **[05]** ⑤ 读数限定:装机与 Mac 仓同名件的原始 sha 只有 17/154 相等,其余 137 件因 Windows 仓 core.autocrlf=true 带了 CRLF,须 CRLF→LF 后才全等;若验收口径要求原始 sha 相等则不成立。另:Windows 工作树有未跟踪旧资源 index-oZLToRu2.mjs 随包进了装机与引擎(惰性),引擎侧另多 2 个旧哈希名资源(/E 只增不删的常态)。
  - **[06]** 旁注(不属四项硬指标):Windows 工作树有 2 个未跟踪项(`.workbuddy/`、上述 mjs),后续要走 pull/git bundle 时值得先看一眼;E:\IP 下另有一个名字多一个字的目录「漫影工作作室」(2026-11-25),未展开核查。
- **收尾声明原文**:「Windows 上零写入零改动(全部只读探查走 PowerShell -EncodedCommand 与 node stdin 内存执行,没有在 E:/IP/tmp 建临时目录,没启停进程、没 fetch/pull、没改配置、没传文件);Mac 上只建过 /tmp/winverify-1203 本地脚本与输出夹,已整夹删除,仓库未动,原先就在的 /tmp/deploy-dual-build.bat 没碰。」

#### 13.2.4 修复〔修复 #551298;19:34:38–20:01:50〕——**有修复**(commits 空、files 空:工作区内无文件改动、无提交)

- **done 11 条原文**:
  - **[01]** 根因定位(①④⑥⑦同源):19:14 那轮死在 apps/build/packaging/deploy-dual.sh:117-140 的 B1——Windows 上 git 到 github.com 的 TLS 握手失败(http.sslBackend=schannel、git 未配代理、系统代理 127.0.0.1:7897 开着),git pull 失败后降级 scp 差集 213 件 > 上限 200,在 deploy-dual.sh:139 die;B2–B8 根本没跑,所以没构建、没冒烟、没拉应用,装机仍是 10:41 的 df3eba05 包。
  - **[02]** 排除工作树挡路:Windows 仓跟踪文件脏数 0,只有 2 个未跟踪项(.workbuddy/ 与 index-oZLToRu2.mjs),19 个提交都不碰这两条路径,不是快进的卡点。
  - **[03]** 修 ①:git pull 正路在 Windows 上第二次同错后(同一思路两次即停)改走 git bundle——Mac 侧 `git bundle create … refs/remotes/origin/main ^df3eba05`(9.0MB,sha256 ecfe3761…)→ scp 到 E:/IP/tmp/mystudio-main-9a2d096.bundle → Windows 上 bundle verify rc=0、fetch、`git merge --ff-only` rc=0(Fast-forward df3eba05..9a2d096,19 提交);全程只快进、无 reset、无 clean。
  - **[04]** Windows 仓 HEAD 现在 = GitHub main = 9a2d096eb666cae87891df2ca747ed20ce5be9d7(HEAD tree dd87af402a44d7de3aa9385f95f2bc052788f7db 与 Mac 上 9a2d096^{tree} 一致,跟踪文件脏数 0,未跟踪项仍是原来那 2 条)。
  - **[05]** 重跑前复核(19:49:48):manying-studio 进程数 0、引擎队列 running/pending=0/0、无任何进程引用 E:\IP\MYStudio、无构建类进程;旧装机 asar 里「URIError→400 守卫」特征 hits=0(旧代码形态基线)。
  - **[06]** 判定并重跑 Windows 段:`cd 仓根 && bash apps/build/packaging/deploy-dual.sh --skip-mac --skip-push`,19:50:54–19:54:35,rc=0——B1 这次 git pull 通了(df3eba053..9a2d096 main -> origin/main,Already up to date),但 Win HEAD≠Mac HEAD 又走了 scp 降级送 7 件;B2 构建 180s 成功(deploy-dual.sh:202 WMI 域拉起);B3 按 PID 结束旧引擎 26016/35672(deploy-dual.sh:237-252,无 /T);B4 robocopy exit=3(deploy-dual.sh:265);B4.5 my-nodes exit=2(deploy-dual.sh:296);B4.6 DAOJIE_DATA_SYNCED=0;B5 经计划任务 EngineDurable 拉起引擎 15s 就绪(deploy-dual.sh:399);B6 冒烟三项绿;B7 令牌同步;B8 经计划任务 StartMYStudio 桌面拉起应用(deploy-dual.sh:476-488)。
  - **[07]** 装机 asar = 构建产物 asar:E:\IP\manying-studio\resources\app.asar 与 E:\IP\MYStudio\apps\release\build\win-x64\win-unpacked\resources\app.asar 的 SHA-256 同为 651626281fa866a31f9632daa4688c5ce761011ec011d21ed2e5f0d9cde5b318(286,652,386 字节,mtime 19:52:50);旧装机 asar 为 0F9D4956…,确已换包。
  - **[08]** ⑦ 的区分标记已翻新:正则 `instanceof URIError[\s\S]{0,80}?writeHead\(400\)` 在旧装机 asar 命中 0、新装机 asar 命中 1,上下文为新代码形态(catch (error) { if (!(error instanceof URIError)) throw error; res.writeHead(400).end(); return; })。
  - **[09]** 引擎在听且队列空:引擎进程对 8320/42420 于 19:54:15 起,0.0.0.0:17000 监听(pid 42420),本机 /queue 0/0、/system_stats HTTP 200(comfyui 0.46.3)、MyQi21SpeedSelect 与 KSampler 在册;从 Mac 直连 http://192.168.0.101:17000/queue 同为空队列。
  - **[10]** 应用经计划任务能起:StartMYStudio lastRun 19:54:35、state=Running;manying-studio 4 进程全在 session 1(main 10728 / renderer 31492 / gpu 39432 / utility 41764),主实例数 1;监听 127.0.0.1:17596(应用)与 127.0.0.1:17595(image_gen sidecar pid 45972,新日志 image-gen-20261203-195524.log);诊断日志 19:55:21「Renderer finished loading」、19:55:22「Startup maintenance finished」;19:59:02 复查 4 进程仍在。
  - **[11]** 收尾清理:B1 scp 降级送进 Windows 仓的 7 件 .trellis 文档(被 .gitignore:135 忽略)已按「sha256=5c2dc34 已提交内容 + 创建时间落在 19:50:55–19:51:00」双闸精准删除,Windows `git status --short` 回到只剩原来 2 条未跟踪项;我在 E:\IP\tmp 下的脚手架(winfixed-*.ps1、bundle)已全部删除。
- **deviations 11 条原文**:
  - **[01]** 重跑判定属我的解读:本单写「确属构建或安装失败才重跑」,而 19:14 那轮直接失败的是 B1 同步段,B2/B4 自身并未报错;但 B2–B8 一次都没跑,装机停在 df3eba05(即核验⑥⑦),我把「本轮构建/安装没有发生」当作符合重跑条件。若本意是「只要不是构建器或 robocopy 自己失败就别重跑」,那次重跑就超出了最小动作——代价是引擎在 19:54:07–19:54:33 重启了一次(当时队列为空、应用未在驾),现已恢复。
  - **[02]** git pull 正路没有修通:Windows 到 github.com 的 TLS 握手是间歇性的(19:43:57 仍失败,19:50:55 脚本内的 pull 又通了一次,同机 curl github.com 两次里一次超时),根因在 Windows 的网络/代理侧,修它要动系统代理、Clash 或 git 配置,属全局配置,没动;HEAD 对齐是靠 bundle 完成的,下次 Windows 断网时 B1 仍会掉进 scp 降级。
  - **[03]** Mac 本地 HEAD(5c2dc3423,别的会话未推送的 7 件 docs 提交)≠ GitHub main(9a2d096):我没有推送它(无推送授权、本单带 --skip-push)。后果是 deploy-dual.sh:116-122 拿 Mac HEAD 做基准,只要两者不等,--skip-push 的每一轮都会走 scp 降级送工作树版本;这次送的恰好只有已提交的 docs(逐件 sha 对过 5c2dc34),且已从 Windows 树清掉。
  - **[04]** 核验⑤的 CRLF 口径没改:Windows 仓 core.autocrlf=true 是既有配置(改它属配置变更,没动),所以 Windows 工作树文件的原始字节 sha 与 Mac 仍不等;内容一致性现在靠 HEAD 提交号相等、tree 号相等(dd87af40…)和跟踪文件脏数 0 来证明,不是靠原始 sha。
  - **[05]** 不是我的、没删也没动,需要有人拍板:(a) Windows 仓未跟踪旧资源 apps/backend/comfyui/my_nodes/web/workbench/assets/index-oZLToRu2.mjs(594,043 字节,2026-12-01),这次构建仍把它带进了装机和引擎(惰性,没人引用);(b) 未跟踪的 .workbuddy/(今天 17:48:02 由另一个 agent 工具建的,内含 1 个文件);(c) 引擎侧 my-nodes 多出的 2 个旧哈希名资源 index-Cwj6X7Fe.mjs、index-HhyZ7X0b.css(deploy-dual.sh:296 的 /E 只增不删);(d) Windows 仓里另有两个被 .gitignore:135 忽略的遗留目录 .trellis/tasks/11-28-stage-canvas-assets-branch-ui/ 与 .trellis/tasks/11-29-shotcraft-workbench-comfyui-merge/(被忽略,不会挡 pull)。
  - **[06]** 旁注核查结果(只读):E:\IP\漫影工作作室(名字多一个「作」)是 2026-11-25 14:39:44 建的空壳——0 个文件、7 个空目录(comfyui\ComfyUI\workflows\{text-image-to-image,text-image-to-video,text-to-image,text-to-video});没删,建议属主删掉,并查一下是哪个脚本把路径名拼错。
  - **[07]** 有意留下的三件:E:\IP\tmp\deploy-dual-build.{bat,log,done}(19:50:59/19:53:54)是这次重跑的构建垫片,因为核验⑥会到这个位置读它们,所以没按惯例清掉;要清的话就这三个文件。
  - **[08]** 存盘三道锁没做:没有跑 apps/build/scripts/store_snapshot_guard.py 的 snapshot 或 audit——本单没有写 IP/MA 的动作,拉起的是 Windows 应用,而该工具只快照 Mac 存盘且「只留一份」,贸然跑会顶掉现有那份快照。
  - **[09]** 观察(既有行为,非本次回归):Windows 应用启动时诊断日志记 2 条 tts-runtime「HTTP request errored」(level=error),与今天 10:43 那次启动完全同形;渲染器加载与启动维护均正常完成。
  - **[10]** 被点名的那条命令自带的 Mac 侧副作用:B7(deploy-dual.sh:455-469)把 Windows controlToken 覆写进了 Mac 的 ~/Library/Application Support/漫影工作室/comfyui/remote-image-token.txt(值未打印、未写入本结果);另重新生成了 /tmp/deploy-dual-build.bat。工作区内没有任何文件改动,没有提交。
  - **[11]** 本机留档里有一处打码:第一次探针(probe1)回显了 Windows 上各 agent 类进程的命令行,其中带另一个应用(WorkBuddy)sidecar 的 token,我随即在 /tmp/winfixed-1203/data/probe1.out 里替换为 `<masked>`,后续探针不再打印那类命令行;该值没有写进本结果。
- **evidence 15 条(记账员读完),承重三条照录**:
  - **[08]** `cd /Users/zhengbingjin/Project/Github/MYStudio && bash apps/build/packaging/deploy-dual.sh --skip-mac --skip-push > /tmp/winfixed-1203/data/deploy-dual.log 2>&1` → rc=0,START 19:50:54 END 19:54:35;日志关键行:`df3eba053..9a2d096eb main -> origin/main / Already up to date`、`⚠️ pull 后 Win HEAD(9a2d096eb…)≠Mac HEAD(5c2dc3423…)…降级 scp`、`scp 推送 7 个变更文件`、`✅ scp 降级完成(7 件全量送达)`、`✅ Windows 构建成功(180s)`、`killed PID 26016 / 35672`、`✅ robocopy 安装成功(exit=3)`、`MARKER_OK files=878`、`✅ my-nodes 已同步(exit=2)`+`额外文件数:2`(web\workbench\assets\index-Cwj6X7Fe.mjs、index-HhyZ7X0b.css)、`DAOJIE_DATA_SYNCED=0`、`✅ 引擎已就绪(15s)`、`引擎在跑 comfyui_version 0.46.3`、`MyQi21SpeedSelect 节点在册`、`KSampler 节点在册`、`✅ Windows 侧令牌已同步`(未回显令牌)、`✅ MYStudio 已桌面会话拉起`、`🎉 双机部署完成`;状态板 Windows 行=9a2d096eb。
  - **[09]** Windows 构建日志(已取回 /tmp/winfixed-1203/data/win-build.log,3740 字节):`[19:50:59] build start` → `pnpm install… Packages: +10 -4 … - ws 8.21.0 / + ws 8.23.0 … Done in 1m 2s`(期间 3 次 ECONNRESET 重试均成功)→ `[electron-vite-build] 完成(exit 0,日志 …build-logs\electron-vite-build-20261203115202219.log)` → `[electron-builder] 完成(exit 0,日志 …build-logs\electron-builder-20261203115202219.log)` → `[19:53:54] build end`。
  - **[10]** `verify.ps1`(19:55:54,只读):HEAD=9a2d096eb… EQUALS_GITHUB_MAIN=True、ORIGIN_MAIN_REF=9a2d096eb…、STATUS_LINES=2、TRACKED_DIRTY=0;装机 asar sha256=651626281fa866a31f9632daa4688c5ce761011ec011d21ed2e5f0d9cde5b318 bytes=286652386 mtime=19:52:50,构建产物 asar 同值同字节同 mtime;装机 exe mtime 19:52:52 version 0.0.3.0;APP_PROC_COUNT=4(main#10728 renderer#31492 gpu-process#39432 utility#41764,均 session 1)、APP_MAIN_INSTANCES=1、APP_LISTEN 127.0.0.1:17596;StartMYStudio state=Running lastRun=19:54:35 lastResult=267009;IMAGE_GEN_SIDECAR_PROCS=1(pid 45972);ENGINE_PROC_COUNT=2(pid 8320/42420,start 19:54:15)、ENGINE_LISTEN 0.0.0.0:17000 pid=42420、QUEUE_RUNNING=0 QUEUE_PENDING=0、STATS_HTTP=200、MyQi21SpeedSelect/KSampler present=True、EngineDurable lastRun=19:54:12 lastResult=0;NEW_INSTALLED GUARD_PATTERN_hits=1,CTX=`route = parseRoute(req.url ?? ""); } catch (error) { if (!(error instanceof URIError)) throw error; res.writeHead(400).end(); return; }`。
  - 其余:probe1–4 四次只读探针与 apply1(bundle 校验、fetch、`git merge --ff-only` rc=0)的读数与上列 done 第 3–6 条一致;Mac 侧 `git ls-remote` 六次读数一致;未跑的检查见 evidence 第 14 条、证据留档位置见第 15 条(修复员自记在 Mac 本机工作区之外:`/tmp/winfixed-1203/data/` 与 `/tmp/winfixed-1203/scripts/`)。

#### 13.2.5 修复后核验〔核验 #551352;20:01:50–20:22:13;窗口 20:04–20:20〕——**ok=true**

readings 23 条逐条照录(=派单所贴「check」,派单里止于第 4 条开头):
- **[01]** 【窗口】2026-12-03 20:04–20:20(+08:00),全部经 `ssh zbj@192.168.0.101` 实读;任务里贴的修复员 evidence 数组在第一条开头就被截断,以下读数均来自我自己的探测与修复员留在 Mac 的捕获日志。
- **[02]** 【①通过·Windows 侧】`cd /d E:\IP\MYStudio && git rev-parse HEAD` → 9a2d096eb666cae87891df2ca747ed20ce5be9d7(分支 main;`git rev-parse HEAD^^{tree}` → dd87af402a44d7de3aa9385f95f2bc052788f7db;Windows 本地 `git rev-parse origin/main` 同为 9a2d096e…);`git status --porcelain`(20:20:22 复读)只有 `?? .workbuddy/` 与 `?? apps/backend/comfyui/my_nodes/web/workbench/assets/index-oZLToRu2.mjs` 两行,已跟踪改动 0。
- **[03]** 【①·GitHub 侧】Mac 上 `git ls-remote https://github.com/xinzhuzi/MYStudio.git main`(默认环境与 unset 代理各一次,20:04:00;20:20:26 再读)与 `gh api repos/xinzhuzi/MYStudio/branches/main --jq .commit.sha` → 四次全是 9a2d096eb666cae87891df2ca747ed20ce5be9d7;Mac `git rev-parse 9a2d096e^{tree}` = dd87af40…,与 Windows HEAD 的 tree 相同。两侧同一提交。
- **[04]** 【①·背景】Mac 本地 HEAD = b32eac41714e2eebd49d95bb1a49e4cf4ce3c1ef,比 9a2d096 多 2 个提交(5c2dc3423 19:33:58、b32eac417 19:58:47),Mac origin/main 仍指 9a2d096(未推);`git diff --name-status 9a2d096 HEAD` = 7 个新增文件,全在 .trellis/tasks/12-03-canvas-bridge-followups/ 下,纯文档无代码。
- **[05]** 【②通过】Windows `Get-FileHash -Algorithm SHA256`:装机 `E:\IP\manying-studio\resources\app.asar` = 651626281fa866a31f9632daa4688c5ce761011ec011d21ed2e5f0d9cde5b318,286,652,386 B,mtime 2026-12-03 19:52:50;构建产物 `E:\IP\MYStudio\apps\release\build\win-x64\win-unpacked\resources\app.asar` 同 sha、同大小、同 mtime。`manying-studio.exe` 两侧同为 6ffb4b2f9454964463c4726befdcbbe835d858e8c28b1d4ee49959abdc9c7851(246,059,520 B,19:52:52)。上一轮旧 asar 是 0f9d4956…,包确已更换。
- **[06]** 【②·构建新鲜度】Windows `dir` apps\release\build\win-x64:win-unpacked 19:52:50、manying-studio-0.0.3-setup.exe 19:53:37、latest.yml/builder-debug.yml 19:53:53;build-logs 最新两件 = electron-vite-build-20261203115202219.log(19:52:05)与 electron-builder-20261203115202219.log(19:53:37)。
- **[07]** 【③通过】Mac(unset 全部代理)于 20:05:53、20:12:46、20:20:2x 三次 `curl -m 8 http://192.168.0.101:17000/system_stats` → HTTP=200(comfyui_version 0.46.3,python 3.12.3,pytorch 2.14.1+cu132,argv0=…/comfyui/ComfyUI/main.py);`/queue` 三次均 HTTP=200 `{"queue_running": [], "queue_pending": []}`。
- **[08]** 【③·实例归属】`Get-NetTCPConnection -State Listen` → 0.0.0.0:17000 属 pid 42420(python.exe,启动 19:54:15),其父 pid 8320(`…\comfyui\venv\Scripts\python.exe …ComfyUI/main.py --listen 0.0.0.0 --port 17000 --enable-manager --use-pytorch-cross-attention --output-directory …/output`,同刻启动)= 同一只引擎的 venv 父子对;计划任务 EngineDurable state=Ready、lastRun 19:54:12、lastResult=0。
- **[09]** 【④通过】Windows `tasklist /FI "IMAGENAME eq manying-studio.exe"`(20:20:22)→ 4 个进程,Session 全为 1:10728、39432、41764、31492;CIM 读数:exe 全是 `E:\IP\manying-studio\manying-studio.exe`,main(pid 10728)/gpu-process(39432)/utility(41764)启动于 19:54:35,renderer(31492)19:55:21;计划任务 StartMYStudio state=Running、lastRun 19:54:35。20:05:49、20:18:01、20:19:46、20:20:22 四次复读同为这 4 个 PID。进程启动晚于 asar 构建时间(19:52:50),加载的是新包。
- **[10]** 【④·功能性旁证】监听:`127.0.0.1:17596` 属 pid 10728(应用),`127.0.0.1:17595` 属 python.exe pid 45972(启动 19:55:24);应用自己的诊断日志 `C:\Users\ZBJ\AppData\Roaming\漫影工作室\logs\diagnostics\diagnostics-2026-12-03.jsonl`(mtime 19:55:22)末两条:`2026-12-03T11:55:21.666Z … "Renderer finished loading" {"url":"file:///E:/IP/manying-studio/resources/app.asar/out/renderer/renderer/index.html"}`、`11:55:22.058Z "[App] Startup maintenance finished"`,与修复员所报一致。
- **[11]** 【⑤·装机 vs 引擎】PowerShell 逐件 SHA256(排除 __pycache__ 目录与 .pyc):装机 `resources\backend\comfyui\my_nodes` 156 件→计 155 件;引擎 `E:\IP\漫影工作室\comfyui\ComfyUI\custom_nodes\my-nodes` 225 件→计 157 件。装机 155 件在引擎侧全部存在且原始 sha 相同:缺 0、不同 0。引擎侧多 2 件旧哈希名资源:`web/workbench/assets/index-Cwj6X7Fe.mjs`(591,295 B)、`index-HhyZ7X0b.css`(9,477 B),正是部署日志 19:54:12 报的那 2 件。
- **[12]** 【⑤·装机 vs Mac 仓】Mac `apps/backend/comfyui/my_nodes` 211 件(含 CRLF 的 0 件,`git status` 该目录干净);与装机同名 154 件:原始 sha 相等 17 件,其余 137 件只差换行——Windows 侧内存里 CRLF→LF 后重算,154 件的 sha256 与大小全等于 Mac 仓(剩余差异 0);成因=Windows 仓 core.autocrlf=true(上一轮实读)。即原始字节 sha 不等、规范化后内容相等。
- **[13]** 【⑤·点名件】`web/stage-ui/` 装机 20 件:与引擎原始 sha 全同,与 Mac 仓(原始或 CRLF→LF 后)全同;`bridge_*.py` 两侧只有 `bridge_settings_server.py` 一件:装机=引擎原始 sha 83908ecf6a35…(CRLF),Mac 为 3dd9a8a5d03e…(LF),规范化后相等。装机里有 1 件 Mac 仓没有:`web/workbench/assets/index-oZLToRu2.mjs`(594,043 B,Windows 工作树的未跟踪旧资源);Mac 仓独有 57 件(tests/ 56 + logs/line-mode-20261109.log)未随包。
- **[14]** 【⑥·Windows 构建日志】`E:\IP\tmp\deploy-dual-build.log` 存在(3,740 B,19:53:54),`deploy-dual-build.done` = BUILD_OK。首部:`[2026/12/03 周四 19:50:59.94] build start`、`Lockfile is up to date, resolution step is skipped`、`Packages: +10 -4`(ws 8.21.0→8.23.0,期间多次 registry ECONNRESET 重试)、`Done in 1m 2s using pnpm v10.26.2`、`building...`;尾部:`[electron-vite-build] 完成(exit 0,日志:…\electron-vite-build-20261203115202219.log)`、`[electron-builder] 完成(exit 0,日志:…\electron-builder-20261203115202219.log)`、`Build artifacts available at E:\IP\MYStudio\apps\release\build\win-x64`、`[周四 2026/12/03 19:53:54.06] build end`。
- **[15]** 【⑥·脚本输出(读了修复员留在 Mac 的捕获件 /tmp/winfixed-1203/data/deploy-dual.log,56 行)】19:50:54 启动 → `df3eba053..9a2d096eb main -> origin/main` / `Already up to date.` → `⚠️ pull 后 Win HEAD(9a2d096…)≠Mac HEAD(5c2dc3423b9e0a4bd78af5c1be684336ee2cfe62)…降级 scp 推变更文件`、`scp 推送 7 个变更文件`、`✅ scp 降级完成(7 件全量送达)` → 19:54:04 `✅ Windows 构建成功(180s)` → `killed PID 26016`、`killed PID 35672` → 19:54:10 `✅ robocopy 安装成功(exit=3)` → `✅ my-nodes 已同步到引擎 custom_nodes(exit=2)`、`⚠️ my-nodes 引擎侧残留：额外文件数：2` → `✅ 道劫数据四件已同步…(DAOJIE_DATA_SYNCED=0)` → 19:54:33 `✅ 引擎已就绪(15s)` → `✅ 引擎在跑 "comfyui_version": "0.46.3"`、`✅ MyQi21SpeedSelect 节点在册`、`✅ KSampler 节点在册` → `✅ Windows 侧令牌已同步…` → 19:54:35 `✅ MYStudio 已桌面会话拉起` → 末行 `🎉 双机部署完成`。
- **[16]** 【⑥·我自己的同口径只读探测(不是脚本冒烟)】Mac 直打引擎:`/object_info/MyQi21SpeedSelect` → HTTP=200、1,357 B、键含 MyQi21SpeedSelect;`/object_info/KSampler` → HTTP=200、3,040 B、键含 KSampler(20:12:46)。
- **[17]** 【⑦·方法】Windows 上 `node -`(stdin 脚本)require `E:/IP/MYStudio/apps/node_modules/.pnpm/@electron+asar@3.4.1/node_modules/@electron/asar`,对构建产物 app.asar `listPackage`(27,504 条)+ `extractFile` 纯内存读取 17,620 个 JS 件(成功 17,618,读不了的 2 件是 node_modules/ipaddr.js、punycode.js 两个链接项)。按此法无需落盘,E:/IP/tmp 下没建也就没删任何临时目录。
- **[18]** 【⑦·点名特征 1 命中】renderer 分片 `/out/renderer/assets/ComfyCanvasStudio-CR_aE4n0.js`:`function startSidebarActionPolling(consume, intervalMs) {…}` 定义,且原文 `return startSidebarActionPolling(consumeSidebarActions, 500); }, [hasBridge, consumeSidebarActions]);` 精确命中 1 处。
- **[19]** 【⑦·点名特征 2 命中】renderer 分片 `/out/renderer/assets/studio-DpShawCO.js` 原文 UTF-8 命中 1 处:`请粘贴分镜表文本保存;分镜 JSON(Remotion 分镜源数据)目前没有直接编辑的入口"); saveAgentWorkData("storyboardTable", …`。
- **[20]** 【⑦·点名特征 3 命中】main 包 `/out/main/index.cjs`(media-bridge-server.ts 段)两条响应流:`(0, node_stream.pipeline)(node_fs.default.createReadStream(absolutePath, { start: range.start, end: range.end }), res, () => {});` 与 `(0, node_stream.pipeline)(node_fs.default.createReadStream(absolutePath), res, () => {});`。打包形态是 `(0, node_stream.pipeline)(…)`,不是字面的 `stream.pipeline`。
- **[21]** 【⑦·本轮新增代码确在包内(区分标记)】Mac 上 `git grep` 核过三个串在 df3eba05 为 0 处、在 9a2d096 各 1 处;asar 内 `/out/main/index.cjs` 实读:① `let route; try { route = parseRoute(req.url ?? ""); } catch (error) { if (!(error instanceof URIError)) throw error; res.writeHead(400).end(); return; } if (!route) { res.writeHead(404).end(); return; }`(上一轮包里的旧形态 `const route = parseRoute(req.url ?? "");` 本轮 0 命中);② `var mcpIpc = registerMcpIpcHandlers({ getWindow: getWin });`;③ `stdin ? ["-bail", ...args] : [...args, query]`。
- **[22]** 【⑦·asar 之外的后端件】装机 `E:\IP\manying-studio\resources\backend\remote_ssh\service.py` 与 Windows 仓工作树同件(原始 sha e979203a…,33,195 B,732 处 CRLF);CRLF→LF 后 sha = 33110a98f9a23bd35e1d702e990b8b06faadf616c0920f5ca4b56a0dbd39c792,等于 Mac `git show 9a2d096e:apps/backend/remote_ssh/service.py` 的 sha(df3eba05 版是 cba50c5c…,不同)。
- **[23]** 【修复员收尾声明的核对】Windows 上 `.trellis\tasks\12-03-canvas-bridge-followups` 目录不存在(scp 送进去的 7 件文档已删,与 git status 只剩原 2 条未跟踪项一致);`E:\IP\tmp` 里没有 `winfixed*`、`mystudio-main*` 或本轮新增的 .bundle。
- **problems 7 条原文**(该员自标非阻断/偏差声明):
  - **[01]** 非阻断·rc 未直接读到:任务贴出的修复员 evidence 被截断,部署进程退出码 rc=0 我没有直接观测,依据是捕获日志末行「🎉 双机部署完成」加 Windows 侧实物(新 asar、BUILD_OK、任务与应用启动时间)。
  - **[02]** 非阻断·⑦有一个标记无效:mcp-ipc.ts:1 的新行注释「MCP probes from the application window」在包内 0 命中(行注释不进 bundle),不能当证据;区分结论靠上面三个代码形态标记。
  - **[03]** 非阻断·下次部署的隐患:Mac 本地 HEAD 比 GitHub main 多 2 个未推送的文档提交(b32eac4)。这轮 B1 因 Win HEAD≠Mac HEAD 又走了 scp 降级,把 Mac 工作树版的 7 件 .trellis 文档送进了 Windows 仓(构建期间在场,事后已删)。该降级路径送的是工作树版本,可能夹带未提交改动;重跑前先推送或对齐 HEAD。
  - **[04]** 非阻断·⑤口径:装机与 Mac 仓同名件原始 sha 只有 17/154 相等,其余 137 件因 Windows 仓 autocrlf=true 带 CRLF,须 CRLF→LF 后才全等;Windows 工作树的未跟踪旧资源 index-oZLToRu2.mjs 仍随包进了装机与引擎(惰性),引擎侧另多 2 个旧哈希名资源。
  - **[05]** 非阻断·构建日志备注:pnpm install 改动了 node_modules(Packages: +10 -4,ws 8.21.0→8.23.0),期间多次 registry.npmjs.org ECONNRESET 重试,并提示 `Ignored build scripts: electron-winstaller@5.4.0, esbuild@0.28.1, sharp@0.34.5`;构建仍 exit 0。
  - **[06]** 非阻断·不是我留下的残件:E:\IP\tmp 里本轮部署的三件垫片 deploy-dual-build.bat/.log/.done(19:50–19:53)还在;另有两个旧 bundle(mystudio-1128-final.bundle 627,739,089 B,12-02;mystudio-56-1129.bundle 16,267,873 B,11-29);Mac 上 /tmp/winfixed-1203(修复员脚手架,含 9 MB bundle)与 /tmp/mystudio-1128-final.bundle 等旧件也在。均未动。
  - **[07]** 偏差声明·我在 Windows 上执行过一次结束进程:我自己的一个只读探针脚本出 bug(PowerShell 函数名 H 撞了内置别名 h=Get-History),错误输出暴涨到本地 146 MB,超时后我停了本地任务,但远端我自己的 powershell.exe(pid 36492,启动 20:08:46)成了孤儿并持续占满约一个核(20:18:59 实测 4 秒内耗 CPU 3.69 秒)。核对身份(进程名、启动时刻、命令行长度 4879 且含 EncodedCommand 三项全中)后用 `Stop-Process -Id 36492 -Force` 结束了它;其父 cmd.exe(35520)已自行退出。前后复读应用 4 进程、引擎 pid 42420 均不受影响。这偏离了「不 kill」的字面,针对的只是我自己起的探针进程。
- **cleanup 原文**:「Windows 上没有留下文件、没改任何配置、没 fetch/pull、没传文件,也没建临时目录(全部探针走 PowerShell -EncodedCommand 与 node stdin 内存执行);唯一的改动是结束了我自己残留的探针进程 powershell.exe pid 36492(20:08:46 起,因我脚本 bug 成孤儿并占 CPU,身份三项核对后按精确 PID 结束),应用与引擎未受影响。Mac 上只建过 /tmp/winverify2-1203 本地脚本与输出夹,已整夹删除,仓库未动,修复员的 /tmp/winfixed-1203 只读未改。」
- **看板〔report #551402〕**:「Windows 部署」=**通过**,注「deploy-dual exit=1;核验=true」。

### 13.3 杂项清理

#### 13.3.1 盘点两轮〔盘点 #546465(15:56:08–17:51:21)→ #551191(18:17:41–18:28:56)〕

- 两轮都是 34 项,判定面相同:判可删(`safe=true`)22 件、不列(`safe=false`)12 件。第二轮是按清理核对员第一轮意见修订的清单(改正两件提交号、写入「A 类只核 lexists、不按名搜删」「tar 不就地删」)。
- **要紧的一条〔盘点 notes 原文〕**:「【要紧】A类8件在盘点期间已被别的会话删掉,非本役所为:本役开场实读11件均在(同生于12-03 02:11:34,树内0文件),17:45:27与17:49:22两次复核均已不存在;仓库根目录mtime=17:37:04。本役全程只读、未删仓库内任何东西(只清了本役自己写在/tmp的6个输出暂存件)。未找到删除方留痕(与17:35:33的合并提交d8cf1b5b4时间相近,未证实)。A类无需再处理。」
- **清单(34 项;路径与判取自第二轮清单,备注是记账员按两轮 evidence 归纳)**:

| # | 路径 | 类与备注 | 判 |
|---|---|---|---|
| 1 | `SIM_DRYRUN=` | A 类·空目录树(生于 12-03 02:11:34) | 可删;**盘点期间已被别的会话删掉** |
| 2 | `exists` | A 类·空目录树 | 可删;**盘点期间已被别的会话删掉** |
| 3 | `SIM_RUNRC=1` | A 类·空目录树 | 可删;**盘点期间已被别的会话删掉** |
| 4 | `SIM_BAK=ABORT\` | A 类·空目录树(名末一个反斜杠) | 可删;**盘点期间已被别的会话删掉** |
| 5 | `SIM_OFFHASH=` | A 类·空目录树 | 可删;**盘点期间已被别的会话删掉** |
| 6 | `main` | A 类·空目录树(通用名,只认根锚定字面路径) | 可删;**盘点期间已被别的会话删掉** |
| 7 | `SIM_CORRUPT_UPLOAD=1` | A 类·空目录树 | 可删;**盘点期间已被别的会话删掉** |
| 8 | `SIM_EXIT_PAD=1` | A 类·空目录树 | 可删;**盘点期间已被别的会话删掉** |
| 9 | `engine_task_remote.py` | B 类·已入库文件(0 字节;`64558aa99` 入库) | **可删** |
| 10 | `r16cw.pid` | B 类·已入库文件(仅一个换行;`7794f8c28` 入库) | **可删** |
| 11 | `v2.pid` | B 类·未入库文件(仅一个换行;`.git/info/exclude:22` 忽略) | **可删** |
| 12 | `.tmp/phase3-1202/prd-before-slim-1203.md` | C 类·有引用不列(本件 §9、提交 `f3a9d9e9f` 说明、另一工作流草稿的 PRD_BACKUP;内容与 git blob 4ef19222 逐字节相同) | 不列 |
| 13 | `.tmp/phase3-1202/r4-commit.py` | C 类·零引用但唯一副本,不列 | 不列 |
| 14 | `.tmp/phase3-1202/r4_commit_helper.py` | C 类·零引用但唯一副本,不列 | 不列 |
| 15 | `.tmp/phase3-1202/r4_commit_helper_indexed.py` | C 类·零引用但唯一副本,不列 | 不列 |
| 16 | `.tmp/phase3-1202/r4-msg-item12.txt` | C 类·提交说明草稿(与 `6cee43883` 说明只差 1 行占位符) | **可删** |
| 17 | `.tmp/phase3-1202/r4-msg-item12.txt.final` | C 类·提交说明定稿(与 `6cee43883` 说明逐字相同) | **可删** |
| 18 | `.tmp/phase3-1202/r4-msg-item3.txt` | C 类·提交说明草稿(与 `6c2518b81` 说明只差 1 行占位符) | **可删** |
| 19 | `.tmp/phase3-1202/r4-msg-item3.txt.final` | C 类·提交说明定稿(与 `6c2518b81` 说明逐字相同) | **可删** |
| 20 | `.tmp/phase3-1202/r4-msg-item4.txt` | C 类·提交说明草稿(与 `0ff4e6a5c` 说明只差 1 行占位符) | **可删** |
| 21 | `.tmp/phase3-1202/r4-msg-item4.txt.final` | C 类·提交说明定稿(与 `0ff4e6a5c` 说明逐字相同) | **可删** |
| 22 | `.tmp/phase3-1202/r4-msg-item5.txt` | C 类·提交说明草稿(与 `e638aba04` 说明只差 1 行占位符) | **可删** |
| 23 | `.tmp/phase3-1202/r4-msg-item5.txt.final` | C 类·提交说明定稿(与 `e638aba04` 说明逐字相同) | **可删** |
| 24 | `.tmp/phase3-1202/r4-msg-preview-fix-handle.txt` | C 类·提交说明草稿(与 `b4817ecf4` 说明只差 1 行占位符) | **可删** |
| 25 | `.tmp/phase3-1202/r4-msg-preview-fix-reopen.txt` | C 类·提交说明草稿(与 `1bf807e4f` 说明只差 1 行占位符) | **可删** |
| 26 | `.tmp/phase3-1202/r4_ipc_dup_probe.mjs` | C 类·零引用但唯一副本,不列 | 不列 |
| 27 | `.tmp/phase3-1202/r4_ipc_export_run.sh` | C 类·零引用但唯一副本,不列 | 不列 |
| 28 | `.tmp/phase3-1202/r4_root_junk_delete.py` | C 类·有引用不列(本件 §8 以其为 13 件删除脚本的留痕;亦唯一副本) | 不列 |
| 29 | `.tmp/phase3-1202/r4_root_junk_manifest.py` | C 类·零引用但唯一副本,不列 | 不列 |
| 30 | `.tmp/phase3-1202/r5_closeout_selfcheck.py` | C 类·有引用不列(提交 `86ab18f31` 说明点名其为自检工具;亦唯一副本) | 不列 |
| 31 | `.tmp/phase3-1202/r4-preview-fix-golden` | C 类·3 件可从 git 找回(两份源件与 `1bf807e4f` 及 HEAD 的 blob 逐字节相同,第 3 件是 2 行 sha256 记录) | **可删** |
| 32 | `.tmp/phase3-1202/r4-preview-fix-handle-probe` | C 类·有引用不列(本件 §3.2 引同名 .log,logs 内 37 件日志以其子路径为取证跑位;96 件无第二份) | 不列 |
| 33 | `.tmp/phase3-1202/r4-probe-exclude-semantics` | C 类·有引用不列(提交 `3f0f604ff` 说明点名其为语义探针证据位;7 件无第二份) | 不列 |
| 34 | `.tmp/phase3-1202/logs/r4-root-junk-backup-1203.tar` | C 类·删除前备份(13 件已删垃圾的唯一一份)——**核对员否决项**,见 §13.3 末 | **不删**(核对员否决) |

#### 13.3.2 核对两轮〔清理核对 #546533(17:51:21–18:17:41)、#551219(18:28:56–18:40:05)〕

- 两轮均 `approved=false`;**否决清单(`unsafe`)两轮同为一件**——`.tmp/phase3-1202/logs/r4-root-junk-backup-1203.tar`。第二轮 unsafe 原文(=派单所贴「核对员否决项」):
  - **[01]** .tmp/phase3-1202/logs/r4-root-junk-backup-1203.tar——不该就地删(与修订清单的 safe=false 一致;GONE 核对 dwf.ts:331 会因它报未清,属预期,勿为过核对而清):它是 13 件从未入库文件的唯一一份,且被两处账面引用。本轮重核:10,547,200 B、sha256 bc6221d7…8e23 与 root-junk-manifest-1203.json:14-15 相同;tar 13 个成员全为普通文件,逐件 名+字节+sha256 与 manifest files 13 条全同、0 不符;按名找第二份仍无(mdfind 0 行;find -maxdepth 7 于 /Volumes/郑冰津 0 命中;~/Downloads、~/Desktop、~/Documents 本轮未重查,上一轮 -maxdepth 4 无)。引用:closeout-1203-am.md:230、root-junk-manifest-1203.json:13(backup.path),删后两处成悬空指针。规则相抵未解:用户全局规则3「永不删除唯一副本,删除前先备份」、CLEANER_SYS「能从 git 历史或别处找回的才算杂物」、CLEAN_PLAN_ASK「有引用的不列入删除」都拦它;COMMIT_RULES(dwf.ts:158)「互相矛盾,直接上报说明,不硬凑」。放行条件:先拷或挪一份到仓外留底位(位置由主会话或用户定)再删原位,或用户明示放弃留底;删后由记账员补注上述两处引用。内容本身低值(12 件 electron-vite/rolldown 构建产物、178 B 占位页、17 B 文本),不拦「留底后删」。
- 其余意见要点:两轮都判「34 项的判定面相同,safe=true 22 件逐件复核属实、可删,safe=false 12 件同意不列」;**派单把 B 类两件的提交号写反**(工作流草稿 dwf.ts:174),实测 `engine_task_remote.py`←`64558aa99`(2026-11-09 03:28:27,blob e69de29,0 B)、`r16cw.pid`←`7794f8c28`(2026-11-09 21:24:33,blob 8b13789,内容仅 0a)——记账用实测值;A 类 8 件到场已删(17:51:49 实测 8 个路径均已不在,仓库根 mtime=17:37:04),「树内 0 文件」核对员未能亲数,删除方未找到留痕(并行的另一条 run `dwfrun-4fad09d0` 的 rmdir 只对 `/tmp/three_artifacts_gate_slots`);给执行员的操作要点——`exists`、`main` 是通用名,只认根锚定字面路径,不得按名模式搜删;两件已入库件须 `git rm -- <路径>` 后路径限定提交;第二轮自注:「approved 标志在本工作流里只有 dwf.ts:292 一处使用(触发修订轮),第二轮之后不再被读;下游只用 unsafe」。
- 第一轮 unsafe 与第二轮同指 tar,措辞略异(第一轮原文:「.tmp/phase3-1202/logs/r4-root-junk-backup-1203.tar——不该就地删(与清单标的 safe=false 一致;GONE 核对 dwf.ts:331 点名要它不在,也不要因此清):它是 13 件从未入库文件的唯一一份,且被两处账面引用。实测:tar -tvf 得 13 个成员全为普通文件(无目录/链接),逐件 名+字节+sha256 与 .trellis/tasks/12-01-stage-canvas-phase3-migration/research/root-junk-manifest-1203.json 的 files 13 条全同、0 不符;tar 本身 10,547,200 B、sha256 bc6221d7…8e23 与 manifest:14-15 相同。第二份按名没找到(mdfind -name r4-root-junk-backup 0 行;find -maxdepth 7 于 /Volumes/郑冰津、-maxdepth 4 于 ~/Downloads ~/Desktop ~/Documents 均无;更深处与 Spotlight 未索引处未查)。引用:closeout-1203-am.md:230、root-junk-manifest-1203.json:13(backup.path),删后两处成悬空指针。规则相抵:用户全局规则3「永不删除唯一副本,删除前先备份」、CLEANER_SYS「能从 git 历史或别处找回的才算杂物」、CLEAN_PLAN_ASK「有引用的不列入删除」都拦它;COMMIT_RULES(dwf.ts:158)明写「互相矛盾,直接上报说明,不硬凑」。建议:先拷或挪一份到仓外留底位(位置由主会话或用户定)再删原位,或由用户明示放弃留底后再删;删后由记账员补注上述两处引用。内容本身确属低值(12 件 electron-vite/rolldown 构建产物、178 B 占位页、17 B 文本),不拦「留底后删」。」)。

#### 13.3.3 执行〔清理 #551230;18:40:05–18:52:16〕——提交 `12c2ae246`

- **done 6 条原文**(派单所贴 exec.done 在第 6 条中途截断):
  - **[01]** A类 8 个空目录树(仓库根 SIM_DRYRUN=、exists、SIM_RUNRC=1、SIM_BAK=ABORT\、SIM_OFFHASH=、main、SIM_CORRUPT_UPLOAD=1、SIM_EXIT_PAD=1):不是本役删的,执行前已不在;本步用 Python os.path.lexists 对 8 个根锚定字面路径复核,18:43:57 与 18:49:50 两次全为 False,记「已清」,未按名搜删。
  - **[02]** 已入库件 engine_task_remote.py:`git rm -- engine_task_remote.py r16cw.pid`(18:44:52 rc=0)后路径限定提交 12c2ae246,`git show --stat` 恰 2 件;来历(64558aa99,0 字节)与零引用依据写进提交说明;18:49:50 `git ls-files -- engine_task_remote.py r16cw.pid` 为空。
  - **[03]** 已入库件 r16cw.pid:同一笔 12c2ae246 删去入库记录(来历 7794f8c28,内容仅一个换行)。
  - **[04]** 未入库件 v2.pid:18:49:29 Python os.remove,删前断言父目录==仓库根 realpath、普通文件非符号链接、内容==b'\n'、git 未跟踪。
  - **[05]** C类 10 份提交说明草稿/定稿(.tmp/phase3-1202/r4-msg-item12.txt、r4-msg-item12.txt.final、r4-msg-item3.txt、r4-msg-item3.txt.final、r4-msg-item4.txt、r4-msg-item4.txt.final、r4-msg-item5.txt、r4-msg-item5.txt.final、r4-msg-preview-fix-handle.txt、r4-msg-preview-fix-reopen.txt):18:49:29 逐件 os.remove,断言父目录==.tmp/phase3-1202、普通文件、字节数与 sha256 前缀同 18:18 盘点值。
  - **[06]** C类目录 .tmp/phase3-1202/r4-preview-fix-golden/(内含 3 件,不是空目录树):先核目录项恰为白名单 3 件、两份源件与 HEAD 同路径 blob 逐字节相同,18:49:29 逐件 os.remove(ComfyCanvasStudio.impl.sha256、ComfyCanvasStudio.impl.tsx、comfy-canvas-bridge-actions.impl.ts)后 os.rmdir;全程未用 rm/rmtree。
- **commits**:`12c2ae246`——`git show --stat`:2 files changed, 1 deletion(-),恰 `engine_task_remote.py`、`r16cw.pid` 两件(记账员核,§13.6);files 14 条=B 类 3 件、C 类 10 份消息件与 golden 目录(A 类 8 件不是本役删的,不在其列)。
- **evidence 10 条,承重几条原文**:
  - **[02]** `git rm -- engine_task_remote.py r16cw.pid` rc=0;随后 `git diff --cached --name-status` = ['D\tengine_task_remote.py', 'D\tr16cw.pid'],恰两件。
  - **[03]** `python3 apps/build/scripts/gitnexus_freshness_check.py --strict` exit 1:索引建立后有 10 个文件变过(改 5/删 2/新增 3,列出的是他会话在途件,如 apps/backend/remote_ssh/service.py);未刷新共享索引。
  - **[04]** `node .gitnexus/run.cjs detect-changes --scope staged --repo .` 跑两遍(18:44:57、18:45:23)同值,exit 1,旗标原文「PARTIAL RESULT: changed-symbol or process mapping is incomplete. Do not read this as a clean pre-commit check.」「No symbols mapped for changed source files: engine_task_remote.py」——不是干净读数;对应改动 `git diff --cached --numstat` = '0\t0\tengine_task_remote.py' 与 '0\t1\tr16cw.pid'。
  - **[05]** `git commit -F <临时信息文件> -- engine_task_remote.py r16cw.pid`(18:46:23 起,31.7 秒)rc=0,输出「[main 12c2ae246] … 2 files changed, 1 deletion(-)」;预提交钩子原文「✅ Pre-commit passed: typecheck + lint + design-lint green」(design-lint:1603 文件 | error 0 | warn 13)。
  - **[08]** 18:49:50 事后复核(Python):A 8、B 3、C 11 共 22 个路径 lexists 全 False;`git ls-files -- engine_task_remote.py r16cw.pid` 为空;`git status --porcelain --ignored -- engine_task_remote.py r16cw.pid v2.pid` 为空;12 件 held 件(含 tar)字节数与 sha256 前缀同 18:18 盘点值;logs/ 仍 462 件;仓库根 33 项无杂物名。
- **deviations 7 条原文**:
  - **[01]** 没删(核对员否决,清单 safe=false):.tmp/phase3-1202/logs/r4-root-junk-backup-1203.tar——13 件从未入库文件的唯一一份,两处账面引用(.trellis/tasks/12-01-stage-canvas-phase3-migration/research/closeout-1203-am.md:230、同目录 root-junk-manifest-1203.json:13);放行条件=先拷或挪一份到仓外留底位(位置由主会话或用户定)再删原位,或用户明示放弃留底;删后需记账员补注两处引用。工作流脚本的 GONE 核对会因它报未清,属预期。18:49:50 复核仍在(10,547,200 B,sha256 前缀 bc6221d74235)。
  - **[02]** A类 8 件不是本役删的:盘点期间(仓库根 mtime=17:37:04)已被别的会话删掉,删除方未留痕;本步只复核不在。「树内 0 文件」是删除前盘点员的读数,核对员与本步都未能亲数。
  - **[03]** 提交前的 GitNexus 图分析不是干净读数:detect-changes --scope staged 两遍均 PARTIAL(exit 1),成因推断为空 .py 件无符号可映射,已改为逐行看 diff 加全仓文字搜索补证并照实写进提交说明;freshness --strict 报索引落后 10 件(他会话在途改动),未刷新共享索引。
  - **[04]** held 的另 11 件(safe=false,未删,均在 .tmp/phase3-1202/):prd-before-slim-1203.md、r4_root_junk_delete.py、r4-preview-fix-handle-probe、r4-probe-exclude-semantics、r5_closeout_selfcheck.py——被任务档、提交说明或另一工作流草稿引用(第三期收尾按建议做完.dwf.ts:128 的 PRD_BACKUP);r4-commit.py、r4_commit_helper.py、r4_commit_helper_indexed.py、r4_ipc_dup_probe.mjs、r4_ipc_export_run.sh、r4_root_junk_manifest.py——零引用但全文不在 git、属唯一副本。两类都候主会话裁定。
  - **[05]** v2.pid 删后 .git/info/exclude:22 的 `v2.pid` 成死规则,未改(未获指令);无害,去留由主会话定。
  - **[06]** 未查与未做:Windows 机上的检出与该机计划任务未查(只搜了仓内 Windows 侧脚本与 win-engine 配置);未 push(按令由主会话推);仓库根被别的会话顺带删掉的 node_modules/、logs/ 与 already\、backup\、dir\ 不在本单范围,未处理。
  - **[07]** 本单原文把两件提交号写反(.zcode/workflow-drafts/第三期收官第二章量法Windows-部署立项与归档.dwf.ts:174);提交说明与记账用实测值:engine_task_remote.py←64558aa99、r16cw.pid←7794f8c28。

#### 13.3.4 脚本核对、补做与看板

- **脚本 GONE 核对〔脚本 #551388(20:22:13)、#551396(20:31:00)〕**:`python3 -I -c <GONE_CODE> . <8 个 A 路径> <tar>`(对 9 个路径做 `os.path.lexists`,并查两件已入库件是否仍被 `git ls-files` 列出),两轮同值 **exitCode 1**,stdout 原文:「left: ['.tmp/phase3-1202/logs/r4-root-junk-backup-1203.tar'] still_tracked: []」——8 个 A 路径与两件已入库件已不在,只剩 tar 一件。
- **补做〔补做 #551392;20:22:14–20:31:00〕**(脚本把 GONE 未过与上一轮清理员自报贴给它):复跑同一条核对命令(20:25:57)同值 exit=1;核 tar 完整性(普通文件、10,547,200 B、sha256 `bc6221d7423589f8…`,13 个成员逐件 sha256 与字节数同清单);核来历(13 件原件在仓库根均不在、全历史各 0 笔);核唯一副本(全仓工作树按「字节数相同→比 sha256」扫 211,632 件,并对 8 个 app.asar 做整件字节子串查找——13 件里 5 件在别处有逐字节相同副本,其余 8 件 0 份);核引用(任务档 2 处=本件 §8 的 `closeout-1203-am.md:230` 与 `root-junk-manifest-1203.json:13`);**判定:这一件不删、原样保留**;本会话未改未删任何文件,无提交。
- **补做员 deviations 4 条原文**:
  - **[01]** 没清的一件:.tmp/phase3-1202/logs/r4-root-junk-backup-1203.tar——不删。它是已删 13 件根目录垃圾的删除前备份,其中 8 件(index.cjs 等 7 个构建产物+17 字节的 `-`)的字节在 git 历史、git 对象库、全仓工作树、8 个 app.asar 里都找不到第二份,属唯一副本,按本角色规矩(永不删除唯一副本,.zcode/workflow-runs/dwfrun-6ca25a51-….mjs:9)不算可清杂物。
  - **[02]** 同一件另两条不删的理由:①盘点派单自己的判据是「文件名在任务档与提交说明里零引用才列删,有引用的不列入删除」(同文件 :9),而本 tar 在任务档被引用 2 处(closeout-1203-am.md:230;入库的 root-junk-manifest-1203.json:13 以 `backup.path` 指向它);②要不要长期留底,任务档明写「候主会话裁」(closeout-1203-am.md:250-252),评审意见是「只此一份…宜再挪一份」(:70、:230),未见主会话知情后的裁定,而删除不可逆。
  - **[03]** 这一件不是漏做:派单所附上一轮清理员自报把它列在「12 件 held 件(含 tar)」里;上一轮核对员是否否决过它、理由是什么,我看不到——自报在 3000 字处截断(deviations 段没传到),.zcode/workflow-runs 下只有脚本本体,先前 actor#4/#5 的 bash 输出目录为空;以上判定只凭本轮自查证据。
  - **[04]** 与脚本期望不一致:GONE_NAMES 把本 tar 算作应消失件,所以第二轮命令核对仍会因它 exit=1、看板「杂项清理」记未过;这是如实结果。建议主会话裁一句——不留底:由主会话用带路径断言的 Python 删(断言父目录 realpath==.tmp/phase3-1202/logs、普通文件非符号链接、10,547,200 B、sha256 bc6221d7…、git 未跟踪),并在 root-junk-manifest-1203.json:13 与 closeout-1203-am.md:230 补记「备份已清」;要留底:先挪一份到长期位置再删。内容上 12 件是 12-01 12:15 那次构建的陈旧产物、`-` 是文本 garbage-not-a-wav,任务档 :231 已记「无误删」,我倾向可删,但这条规则不授权我删唯一副本。
- **看板〔report #551400〕**:「杂项清理」=**未过**,注「12c2ae246」。

#### 13.3.5 核对员否决项(只此一件,候主会话/用户)

- **件**:`.tmp/phase3-1202/logs/r4-root-junk-backup-1203.tar`——已删 13 件根目录垃圾的删除前备份(本件 §8)。**为什么不删**:它是 13 件从未入库文件里 8 件(index.cjs 等 7 个构建产物与 17 字节的 `-`)的唯一一份;被两处账面引用(本件 §8、`research/root-junk-manifest-1203.json` 的 `backup.path`);要不要长期留底,本件 §10.2 写的是「候主会话裁」;规则相抵(永不删除唯一副本 / 有引用的不列入删除 / 脚本 GONE 点名要它不在)未解。
- **放行条件(核对员与补做员同口径)**:不留底——由主会话用带路径断言的方式删(断言父目录 realpath==`.tmp/phase3-1202/logs`、普通文件非符号链接、10,547,200 B、sha256 `bc6221d7…`、git 未跟踪),并在 `root-junk-manifest-1203.json:13` 与本件 §8 补记「备份已清」;要留底——先挪一份到长期位置再删原位(位置由主会话或用户定)。内容本身低值(12 件 electron-vite/rolldown 构建产物、178 B 占位页、17 B 文本),两员都不拦「留底后删」。
- **记账员现态核(20:39,只读)**:tar 仍在,普通文件、10,547,200 B、sha256 同清单登记值,git 未跟踪;详见 §13.6。

### 13.4 立项(两个新任务;只立档不开工)

#### 13.4.1 第五期:画布控件收编与「更多」菜单化

- **目录**:`.trellis/tasks/12-03-stage-canvas-phase5-controls/`(7 件:`prd.md`、`task.json`、`check.jsonl`、`implement.jsonl`、`research/` 三件);`task.json` `status=planning`、P2;未 `task.py start`、无 design.md/implement.md。
- **提交**:`04c2d4da5`(17:51:58;立项 7 件 +639)、`f99ae649c`(18:49:29;评审修订 4 件 +76/−26;未 amend 原提交)。
- **评审**:一轮〔评审5 #546542〕**不通过、必改 5、意见 19**;二轮〔评审5 #551234〕**approved、必改 0、意见 21**(本轮新增 3、上轮遗留 17、核验记录 1;均未处置)。
- **一句话**:承接已归档二期档的 R11——每节点常驻主操作 ≤3、其余进「更多」或右键,停止键只在运行时出现,行内 H3 小钮并入行点击,侧栏去重,速查卡不自动弹,一名一物与去内部词,空态指路说真话,画布外「音频参考驱动」勾选框迁进节点,C24 生成类入口放节点,并钉死不回退第三/四期已迁入画布的成果;22 条验收,量法与原文出处见该档 `prd.md` 与 `research/` 三件。
- **候裁点 13 条(指针与一句话;推荐项均候用户裁,理由与出处见该档 prd.md「候用户裁点」表)**:
  - U-P5-1 单镜视频生产的常驻出片入口留哪个——推荐留「H3 出片」(两枚并成一枚,档位点开再选),「一键生成所有视频」进「更多」。
  - U-P5-2 「更多」占不占 3 个常驻名额——推荐不占(常驻=≤3 主操作+至多一个「更多」,没有收纳项时不出现)。
  - U-P5-3 运行中停止键怎么出现、右键和「更多」里的停止项闲时藏不藏、运行信号没送到节点时怎么办(评审后扩大了范围)——推荐原位替换,右键和「更多」闲时同样不列停止项,信号缺席时停止项只放在「更多」和右键里、不占常驻位。
  - U-P5-4 右键菜单里的付费动作要不要也先出补充要求框——推荐要(这是改现有行为,请用户定)。
  - U-P5-5 命名对照表 N01–N27 怎么定、「H3」算不算内部词——推荐整表按候选,H3/Remotion/导演台保留,只改「Remotion renderer」「等待 ChapterVideo」「存量回流」这类。
  - U-P5-6 App 页签「后期制作」与画布节点「后期制作」同名不同物——推荐页签改名「视频工作台(旧)」、旧页不撤。
  - U-P5-7 画布兜底自绘面的按钮行怎么处理——推荐撤(动作只走右键菜单);前提=详设第一步先核实兜底态下右键菜单能弹出,核不过改成「与主面同序同义」。
  - U-P5-8 「音频参考驱动」开关迁到哪——推荐单镜视频生产节点「更多」里的开关项。
  - U-P5-9 C24 生成类入口放节点怎么装(评审后理由更正)——推荐需求留在本档(AC-21/22),开工前立为子任务单独立档、单独出详设,以第四期已落的接线 `ebc517c08` 为前提。
  - U-P5-10 第三期盘面还是「进行中」,第五期要不要等它收官——推荐不等,「不回退」以第三期已勾的 8 条为回归清单。
  - U-P5-11 动作发出时 App 右下角的「侧栏指令/环节指令/节点指令」提示气泡去留——推荐撤「已提交」这一类、出错类保留。
  - U-P5-12 人审拦截报错里「请在漫影工作台「图片人审」区…」改不改——推荐等第三期 T2 人审落库真机过验后再改,现在不动。
  - U-P5-13 并入的工作台页面自带「界面语言」中英俄切换值不值得摆——推荐只留中文入口。
- **与本任务档的关系**:该档按盘面如实写第三期仍是进行中、未归档、18 条验收勾 8 留空 10(立项派单里「第三期已结案」的说法与盘面不符,未照抄);依赖第三期真机验收的两处=U-P5-12 的指路文案、旧页退役闸门里的「人审落地」;二轮评审未处置意见里有三条直接指到第三期——R-E/AC-12 把 9999 说明节点一句已失真的提示(「全文=文档弹窗」,第三期起全文在画布内铺满)钉死;U-P5-10 的回归清单与 AC-19 对不上(AC-19 含第三期留空项 AC-T1-2/AC-T2-1,又漏了已勾的 AC-T1-3/R8-3/R8-4/R8-5);U-P5-4 的「付费动作」范围没逐项点名。

#### 13.4.2 画布桥动作与预看成片收尾小任务(=「评审意见另立小任务」)

- **目录**:`.trellis/tasks/12-03-canvas-bridge-followups/`(7 件:`prd.md`、`task.json`、`check.jsonl`、`implement.jsonl`、`research/` 三件——`source-excerpts-1203.md` 真源原文照录、`code-locations-1203.md` 现码落点、`r5-findings-triage.md` 遗留项逐条归类);`task.json` `status=planning`、P2;未 `task.py start`、无 design.md/implement.md。
- **提交**:`5c2dc3423`(19:33:58;立项 7 件 +661)、`b32eac417`(19:58:47;评审修订 3 件 +17/−13;未 amend)。
- **评审**:一轮〔评审CB #551307〕**不通过、必改 2、意见 10**;二轮〔评审CB #551356〕**approved、必改 0、意见 12**(本轮新增 2、上轮遗留 9、核验记录 1;均未处置)。
- **一句话**:把本件 §10、§12.11、§12.12、§12.14 里的评审意见与残余时延立成十条需求(R-A 防连点、R-B 媒体桥关服、R-C 点击→可播的残余等待、R-D 关层后读句柄、R-E 重挂内存、R-F 500 毫秒快轮询的代价、R-G 注释与类型别名、R-H 测试排除项、R-I `ComfyCanvasStudio.tsx` 再拆一块、R-J r5 顺带发现);17 条验收。
- **候裁点 13 条(指针与一句话;表在该档 prd.md「候用户裁点」)**:
  - U-CB-1 防连点怎么做——推荐非道劫档也加「上一笔没完就拦」的锁,拦下时按失败结局回执、消息写明未执行。
  - U-CB-2 预看成片约 1.1 秒下限压不压——推荐压(头 1 秒 100 毫秒取一次、之后每秒一次、上限 10 秒不变);备选不压、把「约 1 秒」写成预期。
  - U-CB-3 媒体桥关服加固——推荐关服后紧跟「立即断开全部连接」(影响面 HIGH,改前先做影响分析)。
  - U-CB-4 关层后读句柄追不追——推荐先定谳;若只是画布关层时没让播放器暂停卸源,顺手修到 5 秒内归零;若要新增宿主通道,只留结论。
  - U-CB-5 访问日志降噪口径——推荐只停「取动作」成功的行,非 2xx 照记、其它端点不动。
  - U-CB-6 出错提示限频口径——推荐同一句提示 30 秒内不重复弹,失败另留一条诊断。
  - U-CB-7 重挂内存回落阈值——推荐重挂后 5 分钟内回落到重挂前 +50 MB 以内、连续 3 次不逐次抬高,达不到立缺陷单不在本任务修。
  - U-CB-8 提交 `1bf807e4f` 动过的 3 处既有测试点——推荐保留。
  - U-CB-9 测试排除名单精简与否——推荐精简四项旧默认值并同时加字面量锁(以 `vitest list` 前后文件数相同为闸);备选只加锁、名单不动。
  - U-CB-10 两条范围外顺带发现(另一测试件的缩进与调试输出;一个测试读没入库的规范件)并进本任务吗——推荐不并,交主会话。
  - U-CB-11 `ComfyCanvasStudio.tsx` 拆哪块、与第五期谁先——推荐拆「六种占位画面+加载遮罩」(`:606-752`,约 147 行);谁先动谁先拆,本任务先做。
  - U-CB-12 防连点要不要真机复现——推荐不做,以机器例为准并留痕(真机复现会真的发起付费生成)。
  - U-CB-13 r5 顺带发现第 5/6/8 条追多深——推荐只定性不追修。
  - 修订轮返回另报两条未编号的候裁:AC-10「任一实例的快照推送都带终态回执」的前提是「回执环改为所有挂载共用一份」——推荐改;道劫档现有锁拦下时回执记成「已执行」——推荐详设时一并改成失败结局回执(该档 prd 只把前者写成 AC-10 的前提,未列进候裁表)。
- **与本任务档的关系**(该档 `research/r5-findings-triage.md` 把本件 §10.1/§10.2/§10.3/§12.11/§12.12/§12.14 逐条归了类,记账员读过全表):进了小任务的=§10.2 的 13 行、§12.11 的 8 条、§12.12 的 6 项、§12.14 的 2 条候裁(评审两轮都指出小结计数与表不符——按表数是 31 条不是 29 条,未改);已在主线修好的=§10.1 第 1、2 条;交主会话的=§10.1 第 3、4 条、§10.2 第 1、4、5、6、21 条、§12.14 的两条;其余归第三/四/五期。两条交主会话的事:§10.1 第 1 条(IPC 契约例)与第 2 条(媒体桥畸形地址回 400)已在主线修好(提交 `cac66780e`,两员各自实跑 2 files 24 passed;记账员 20:40 复跑同值,§13.6)——可在本件销账;第五期档「与『画布桥动作收尾小任务』的分工边界」一节仍写「按名字找不到这个任务的档」(小任务已立档,名字多「与预看成片」五字),按其文义「小任务立档后以它的需求档为准」可不改,但两边边界须对一次——未做。
- **脚本立项核对〔脚本 #551390(20:22:13)、#551398(20:31:00)〕**:两目录 `task.json` 的 status 均为 `planning`、`prd.md` 均 >500 B(27,990 / 29,578 B),两轮 **exitCode 0**。看板〔report #551401〕「立项(第五期+小任务)」=**通过**,注「.trellis/tasks/12-03-stage-canvas-phase5-controls;.trellis/tasks/12-03-canvas-bridge-followups」。

### 13.5 对 §10、§12.14 的增量(未闭合与候裁)

**销账/推进(证据位置随条)**:
- §10.3 第 3 条「第五期是否立项」→ **已立项**(§13.4.1);候裁点转到第五期档 U-P5-1…13。
- §10.3 第 4 条、§10.2 末条「Windows 端部署/装机口径」→ **Windows 端已部署到 `9a2d096eb`**(=GitHub main,已提交代码;§13.2)。Mac 包仍是 12:01 的工作树包(装机 asar sha256 `11ac2d20…dbfea`,记账员 20:56 复算同值;§13.6),两机包现在不是同一份——Mac 端是否重打,仍候。
- §10.2 第 1 条「根目录 11 个空目录树与 3 个已入库杂件是否清理」→ **已清**:A 类 8 件与范围外的 `already\`、`backup\`、`dir\` 均已被别的会话删掉(删除方未留痕;仓库根 `node_modules/`、`logs/` 也在盘点期间被别的会话删掉,不在本单范围);B 类 3 件=提交 `12c2ae246` 两件 + `v2.pid` 已删(§13.3)。**源头命令仍未查明**(02:11 那条,可能再长)。
- §12.14 候用户裁②「点击→可播约 1.1 秒下限是否要压」、交主会话裁②「关层后读句柄释放机制是否追」、交主会话裁③「§12.11 第 3–9 条是否立案」→ **已并入小任务**(U-CB-2、U-CB-4;第 3–8 条立案 R-E/R-F/R-J、第 9 条定性为正常;§13.4.2)。
- §12.14 候用户裁①「AC-T3-2 一次性测试章量法是否再派」→ 用户 1203 裁定改在真项目第二章量(run 脚本头注);量法排在本笔之后,**结果随后再记**。
- §10.1 第 1、2 条(IPC 契约红落库、media-bridge URIError→400 两件落库)→ **已在主线修好**(`cac66780e`,记账员实跑 2 files 24 passed;§13.6)——建议销账,由主会话定。

**不变,仍候**:§10.3 第 1 条(须用户本人点击人审的未量项)、第 2 条(收官/归档)、第 5 条(证据夹入库口径、D-1…D-6 追认口径、AC-R8-3 勾选态两处不一致);§12.14 交主会话裁①(量法员偏差是否需向用户说明)、④(GitNexus 索引);§10.1 第 3 条(索引刷新后补跑 detect-changes)、第 4 条(静默门脚本实例名字面量——小任务立项员查:脚本不在仓库里,全仓只在收尾件出现)、第 5 条(知识项)。

**新增候裁(本笔带出)**:
- **交主会话/候用户**:
  1. 删除前备份 tar 留不留底(§13.3.5)。
  2. 盘点员列的 held 12 件(含 tar)里另 11 件的去留——5 件有引用(`prd-before-slim-1203.md` 内容与 git blob 相同、删之无损;`r4_root_junk_delete.py`;`r4-preview-fix-handle-probe`;`r4-probe-exclude-semantics`;`r5_closeout_selfcheck.py`)、6 件零引用但唯一副本(`r4-commit.py`、`r4_commit_helper.py`、`r4_commit_helper_indexed.py`、`r4_ipc_dup_probe.mjs`、`r4_ipc_export_run.sh`、`r4_root_junk_manifest.py`)。
  3. Windows 侧不是本轮留下、需要有人拍板的(〔修复〕deviations 原文 4、5、6;〔核验〕problems 原文 6):Windows 仓两件未跟踪件(`.workbuddy/`、旧资源 `index-oZLToRu2.mjs`——这次构建仍把它带进装机与引擎);引擎侧 my-nodes 多出的 2 个旧哈希资源;Windows 仓里两个被 `.gitignore:135` 忽略的遗留任务目录;`E:\IP\漫影工作作室`(名字多一个「作」的空壳目录);`E:\IP\tmp` 里本轮部署的三件垫片 `deploy-dual-build.{bat,log,done}` 与两个旧 bundle;`E:\IP\tmp\audit-release-win-rollback-9f78b438…`(执行者未识别,仍在)。
  4. Windows 到 github.com 的 TLS 握手间歇失败没有修(根因在 Windows 网络/代理侧,修它要动全局配置)——下次 Windows 断网时部署脚本 B1 仍会掉进 scp 降级;Mac 本地 HEAD 只要领先 GitHub main,`--skip-push` 的每一轮都会走 scp 降级送工作树版本(可能夹带未提交改动)——重跑前先推送或对齐 HEAD。
  5. `v2.pid` 删后 `.git/info/exclude:22` 成死规则(无害,去留由主会话定)。

### 13.6 记账员只读核对(实跑;20:38–20:56;脚手架在仓外 `/tmp/p3-clerk-1203pm/`)

- **Windows(经 `ssh -n -o BatchMode=yes -o ConnectTimeout=10 zbj@192.168.0.101`,一次 git 只读探测 + 一次哈希读取,零写入)**:(20:38:49)`cd /d E:\IP\MYStudio && git --no-optional-locks rev-parse HEAD` → `9a2d096eb666cae87891df2ca747ed20ce5be9d7`;`git rev-parse origin/main` 同值;`git --no-optional-locks status --porcelain=v1 --untracked-files=all` 回 2 行(`?? .workbuddy/memory/2026-12-03.md`、`?? apps/backend/comfyui/my_nodes/web/workbench/assets/index-oZLToRu2.mjs`),无已跟踪改动。(20:39:01)`certutil -hashfile … SHA256`:装机 `E:\IP\manying-studio\resources\app.asar` = `651626281fa866a31f9632daa4688c5ce761011ec011d21ed2e5f0d9cde5b318`,`dir` 回 2026/12/03 19:52、286,652,386;构建产物 `…\win-unpacked\resources\app.asar` 同哈希——**与〔核验〕读数 2、5 逐值相同**(记账员 20:38–20:39 读)。
- **GitHub main**:(20:39:18,Mac 上 unset 六个代理变量)`git ls-remote https://github.com/xinzhuzi/MYStudio.git main` → `9a2d096eb…`,`exit 0`。**三处同一提交**:Windows HEAD = GitHub main = Mac `9a2d096e^{tree}`(`dd87af402a44d7de3aa9385f95f2bc052788f7db`,与〔核验〕读数 2、3 同值)。
- **Mac git**:HEAD `b32eac417…`,`origin/main` `9a2d096e…`,`git rev-list --count origin/main..HEAD` = 2(未推的两笔=小任务立项与修订,纯文档);`d8cf1b5b4..HEAD` first-parent 9 笔=全部 9 笔(线性);`git merge-base --is-ancestor` 逐对——第三期九笔(`3f0f604ff`/`0bdbc1cd6`/`6e4bce061`/`6cee43883`/`6c2518b81`/`0ff4e6a5c`/`e638aba04`/`1bf807e4f`/`b4817ecf4`)、`cac66780e`、`df3eba053`、`12c2ae246`、`04c2d4da5`、`f99ae649c` 均为 `9a2d096eb` 的祖先(即**都在 Windows 这次部署的代码位里**);`git rev-list --count df3eba05..9a2d096e` = 19;`git diff --name-only df3eba05 9a2d096e | wc -l` = 213;`git diff --name-status 9a2d096e HEAD` = 7 个 A,全在 `.trellis/tasks/12-03-canvas-bridge-followups/` 下;`git diff --stat 9a2d096e HEAD -- apps` 为空;五笔提交件数(`git show --stat`):`12c2ae246` 2 件、`04c2d4da5` 7 件、`f99ae649c` 4 件、`5c2dc3423` 7 件、`b32eac417` 3 件——与各员自报同。
- **清理现态(20:39)**:22 个 `safe=true` 路径 `os.path.lexists` 全 False;`git ls-files -- engine_task_remote.py r16cw.pid` 为空;12 个 held 件都在;tar=普通文件、非符号链接、10,547,200 B、sha256 `bc6221d7423589f8a82360b94781214608dbf35a54e73e629aa3c03f35358e23`(同 `root-junk-manifest-1203.json` 的 `backup.sha256`;该清单入库副本 sha256 前 16 位 `e1c4c8f73dd52f9f`,与 §8 所记同),git 未跟踪;仓库根三个文件不在,`find . -maxdepth 1 -type d -empty` 0 行;暂存区 0 件、无 index.lock。
- **两个新任务档**:`task.json` 均 `status=planning`、P2;各 7 件已入库、工作树干净;`prd.md` 27,990 B / 29,578 B(与〔脚本〕#551398 同值);两档 prd.md「候用户裁点」表各 13 行(U-P5-1…13、U-CB-1…13);小任务档 `research/r5-findings-triage.md`(108 行)全读。
- **捕获件**:只读打开〔修复〕留在 Mac 的 `/tmp/winfixed-1203/data/deploy-dual.log`(4,121 B、59 行):首行「[deploy-dual 19:50:54] 双机打包覆盖安装流水线启动」,末行「[deploy-dual 19:54:35] 🎉 双机部署完成」;`19:50:56` 降级 scp 7 件、`19:54:04` 构建成功(180s)、`killed PID 26016`/`35672`、`19:54:10` robocopy exit=3、my-nodes exit=2 + 额外文件数 2、`19:54:33` 引擎就绪(15s)、冒烟三项、令牌同步(未回显)、`19:54:35` 桌面会话拉起——与〔修复〕evidence 第 8 条、〔核验〕读数 15 一致(两行计划任务中文回显是 GBK 乱码,不影响)。**rc=0 记账员同样没有直接观测**,依据同〔核验〕problems 原文第 1 条。
- **Mac 装机包**:(20:56:17)`/Applications/漫影工作室.app/Contents/Resources/app.asar` sha256 = `11ac2d2011131113c07f075b59de88515f5fd3bc7c475334a86e91ef8e0dbfea`、286,521,993 B、mtime 12-03 12:01——仍是 §5/§12 所记 12:01 那份(记账员 15:22 与本笔两次复算同值),本日没有重打。
- **deploy-dual.sh**:`:108-159` 在 `9a2d096eb` 的文本读过;`git status`/`git diff 9a2d096eb HEAD --` 该件均空。
- **§10.1 第 1、2 条**:(20:40:37–20:40:51,`apps/` 下,工作树=HEAD+他会话在途改动)`npx vitest run frontend/electron/main/main-ipc-contract.test.ts frontend/electron/rendering/plugins/remotion/media-bridge/media-bridge-server.test.ts` → **2 files、24 passed**(IPC 契约 2 例、媒体桥 22 例),exit 0;`git log -S'error instanceof URIError' -- …/media-bridge-server.ts` → `cac66780e`(2026-12-03 16:03:25),该提交改到 `preload.ts`、`main-ipc-contract.test.ts`、`media-bridge-server.ts` 与其测试件。
- **运行库**:记账员 20:33 查时本 run 共 40 个节点(含记账员自己在跑的 #551403),全部只读打开;§13 引用到的节点逐个读完。

**未做/未跑**:部署、构建、冒烟、清理、立项一律未复跑;未在 Windows 桌面目视应用;未重算 my_nodes 逐件 sha(〔诊断〕〔核验〕⑤ 的 CRLF 之说只引原文);未打开 `/tmp/winfixed-1203/` 下 `deploy-dual.log` 以外的捕获件(核验员的 `/tmp/winverify2-1203/` 其自记已整夹删除);未起应用;未 push;GitNexus 索引未刷新;归档未做(候「改一字保存量法」结果与用户裁)。

### 13.7 入库说明(记账员 21:15–21:20 补记)

- **本笔账面怎么进的库**:§13 全节(本小节除外)、prd 傍晚各条与三处补注(D-14 行尾、候用户裁清单、交主会话裁条尾注)、task.json notes 一段——在记账员做路径限定提交之前,已被**另一会话的跨任务合并提交 `1cc5f7ab8`**(2026-12-03 21:11:18;94 件 +6928/−403;提交说明自述「用户 1203 明确授权全部提交含文档」——记账员只见其说明文本,授权本身未核)整体带入主线。记账员 21:15 前执行 `git add -f -- <三件>` 后 `git diff --cached --name-only` 为空、`git diff --quiet HEAD -- <三件>` 通过(三件与 HEAD 逐字节同),故**本笔没有独立的记账提交**;`git diff --numstat b32eac417 1cc5f7ab8 -- <任务目录>` = prd.md 8/3、closeout-1203-am.md 336/0、task.json 1/1,与本笔改动逐一相同(closeout sha256 前 16 位 `743fcf8521b4ab12`,追加当时与 21:16 两次同值)。本小节与 prd、task.json 各两处补注是本笔唯一的独立提交(路径限定)。
- **连带现态(记账员 21:16–21:17 只读)**:该提交并已推送——GitHub main = `1cc5f7ab8`;Mac HEAD = `9d6fff090`(journal Session 164,21:14:26,领先 origin/main 1 笔)。GitHub main 自 `9a2d096eb` 起又进 3 笔(小任务立项两笔 + `1cc5f7ab8`,后者含大量代码),**Windows 端仍停在 `9a2d096eb`**:21:17:24 复读 Windows HEAD 与其本地 origin/main 同为 `9a2d096eb666cae87891df2ca747ed20ce5be9d7`、装机 asar 哈希仍为 `651626281fa866a31f9632daa4688c5ce761011ec011d21ed2e5f0d9cde5b318`——两机代码位再次拉开;这只记现态,「Windows 端已部署到哪个提交」的答案不变,再同步与否不属本任务候裁。
