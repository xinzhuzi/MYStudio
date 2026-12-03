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
