# 归档前预检(2026-12-03 19:0x;任务 11-25-ch001-closeout-regen-thumb-video)

执行者:ZCode「第一章视频-继续」会话。用户令:1203「相关做完的内容，就给我归档吧」——活动列表里与首章成片这条线相关的只剩本任务(分镜收尾老账四件)。

## A1 活动写冲突与依赖

- 相关任务:`11-28-ch001-video-campaign`(视频段接手方,已归档 2026-12)、`11-28-ch001-storyboard-rebuild`(首章数据恢复与重出,已归档 2026-11)、`11-16-storyboard-canonical-line`(已归档 2026-11,prd 一处回链)。本任务的写面=源码(已提交)与首章存盘(已无待写);此刻 Mac 应用 0 实例,本会话不写存盘。任务目录在今日之前最后一次改动是 11-28 11:49,没有别的写者;`task.py current` 为空。
- 全目录检索(Python 遍历含未跟踪;本机 `grep -r` 包装漏报,首次扫出「任务目录外 0 件」是假结果,弃用):含任务名的 42 件,其中带活动区旧路径前缀 24 件 47 处,分三类:
  - 随迁并入库 11 件 21 处:本任务目录内 6 件 15 处;`archive/2026-12/11-28-ch001-video-campaign` 的 implement.md(1)、implement.jsonl(2)、check.jsonl(1);`archive/2026-11/11-16-storyboard-canonical-line/prd.md`(1,未入库件,按今日先例 `-f` 收);`apps/build/scripts/campaigns/ch001_refnode_align_1125.py` 头注的契约出处(1)。
  - 只改盘不入库 2 件 2 处:`archive/2026-11/11-01-script-director-storyboard-audit/research/` 下两个未入库脚本(`sys.path` 指向本任务 research 以导入复刻件)。
  - 不改 11 件 24 处:`.trellis/tasks/10-27-script-narrative-translation-cure/task.json` 及其 3 份 `task-json-before-*.json` 快照(在途任务的 notes 历史日志文本与历史快照,4 件 8 处);`.zcode/workflow-runs/*.mjs` 4 件(历史 run 脚本,10 处);`.zcode/workflow-drafts/*.dwf.ts` 2 件(草稿,5 处);`.trellis/.runtime/sessions/` 下他会话运行态 1 件(1 处)。
- 只按任务名提及、不带路径的 18 件无需改(含 `docs/错题集/作图错题集.md`、journal、各档 precheck)。
- 记忆目录 3 件含任务名:`ch001-closeout-four-items-1125.md`(本役战役档,退役)、`poller-four-leaks-1121.md`(相对链接,改指归档路径)、`asset-type-shot-headless-recipe-1128.md`(叙事提及,不改)。
- 结论:**过**。归档后复扫,旧路径前缀应只剩上面「不改」那一类。

## A2 脏面归属

- 本任务修复面 8 个文件(storyboard-slot-crop.ts、run-image-workflow-node-generation.ts、storyboard-canonical-context.ts、asset-image-kind.ts、storyboard-overview-comfy.ts、stage-payload-map.ts、uploads.py、test_uploads.py)工作树与 HEAD 一致。工作树其余脏件属并行会话在途件,不碰。**过**。

## A3 产物改动时间

- 任务目录 17 件:prd.md、implement.md、task.json 是本轮归档所写;其余 ≤11-28。**过**。

## A4 提交完整性

- 代码产出已在库且在 HEAD 祖先链:`476e5b10`(12 文件,+1807/−178,含四个运维脚本)、`606bbbf9`、`cca5200b`(L4)、`f38a4ed5`(门检 G1 补机检人审门)、`1908697d`(作图错题集);1128 的空白图判法随他会话 `9c20e3331` 入库。
- 任务目录此前从未入库,归档后 `-f` 收 15 件(原有 14 件 + 本预检;排除 research 下 3 个 `.py`;最大件 `ch001-19-first-frames_thumb.png` 638 KB——归档目录已有 93 张 png/jpg 在库,口径一致)。
- 随迁改动:已跟踪 4 件(11-28 战役档 implement.md、implement.jsonl、check.jsonl;`ch001_refnode_align_1125.py` 头注一行),未跟踪 1 件(11-16 prd)。不推送。
- **过**。

## A5 验收矩阵

- prd:AC1–AC12 已勾(AC11/AC12 带「移交 + 时长容差按字面未达」注);AC13 未勾,带候令注(三项里磁贴一项已由用户 1128、1203 验收;重出 S08、空白图拒发两项真应用人审未做)。
- implement.md:69 个步骤与检查点框,61 已勾、8 未勾;8 行都标了「候令」,无「欠账」字样。归档前原有 33 个未勾步骤的归类见文末「收官台账」:当时做过而漏勾 15 步、移交后由接手方做完 6 步、做过但没按原步全过 4 步、没做保持未勾 8 行。
- 四标清单(implement.md 文末收官台账):做完=R1、R3、R4、R5、R6、R7;移交=R8;未按原步=Task 6 Step 2、Task 11 Step 3;没做候令=8 行。
- **过(带 8 行候令)**。

## Target Acceptance

- **Mac:部分 VERIFIED**——装机包 12-03 12:01:22 实物核对 12 项里 12 项符合预期(`asar_check_1126.py`);两向 asar 哈希、手册树、工作台页面产物对账 EQUAL(`verify:installed`;其装机冒烟子步被守卫按规拒跑,总退出码 1);磁贴 19 格=用户 1128「重出绑定和画布缩略图 这个可以了」、1203 成片验收第 4 步。**NOT PERFORMED**=App 内对 S08 重出本镜画面(Task 6 Step 4)、晏燎镜重出看黑边(Step 5)、挂空白图重出看报错(Step 6)——诊断日志 11-04 起 30 个文件,`storyboard-slot-reconciliation` 246 条、`storyboard-slot-pose-crop-failed` 86 条,最后一条分别停在 11-21 与 11-19,修复装机后真应用内没再跑过重出路径。
- **Windows**:不属本任务验收条件(prd Verification:Windows 端 App 装机另令);引擎侧 R5 实弹(同名覆盖)1125 已 PASS(AC7);Windows App 的这版修复装机 NOT PERFORMED。

## C1 战役清账门

- 本任务有专属工作流 run 链,终态都已落定:`dwfrun-630479a7` 完成(因索引过期停在开工门)→ `dwfrun-87841e52` 被取代 → `dwfrun-c1168402` 完成(11-25 07:38,37 步全落、0 失败,交付物「ch-001 四件老账执行报告」)。没有可续跑的 run。
- 末次 run 的 notCovered 接力:打包(Task 6)→ 其后各轮打包已带上,装机实物 12/12;视频门与批量(Task 10)→ 1128 移交 11-28 战役做完;副本删除 → 1126 01:56 执行;git 提交 → 1126 落三笔;他链在途件 → 不属本任务;Task 5 Step 4b 抽样 → 正文已勾。
- ①任务档对拍与四查读数见文末「复跑记录」。②工作树红=并行会话在途件(A2 已定性),依用户显式归档令不阻。

## 归档日读数(供复核)

| 项 | 读数 |
|---|---|
| 修复面标志(HEAD `c013eed7b`) | 拒发文案 2 件、`isSinglePoseAssetImageName` 3 件、`shotPreviewNameForId` 2 件、`storyboard-slot-pose-crop-failed` 1 件、`storyboard-slot-reconciliation` 1 件、旧磁贴名拼镜号形态 0;四个运维脚本在 HEAD |
| 复刻件 `--selfcheck` | `自检 31/31 通过`,退出 0 |
| 会话存储测试(Task 9 Step 2) | `Test Files 2 passed (2)`、`Tests 14 passed (14)`,退出 0 |
| `lint:scripts` | 退出 0,顶层零日期名命中 |
| 后检 `ch001_video_postcheck_1125.py --all` | 媒体引用=视频 19/19、3840×2220 19/19、音轨 19/19;时长差 ≤0.1 秒 3/19(16 镜超差 +0.107 至 +0.682 秒);「3/19 通过,失败 16」,退出 1 |
| 对齐读回(Task 7 Step 4) | 独孤图库 8 条、末条=背面单格、图在盘(419,762 字节,sha256 `40c906a8900f4024`);现 19 个图工作流 140 个节点里指背面单格的 0 个 |
| `task.py validate` / `analyze` | validate 退出 0;analyze 退出 1,唯一原因=运行时产物 `apps/output/engine-input-cleanup-1125/numbered-copies.json` 已不在盘(今日清理回执零命中,备份夹无副本) |

另记两件事实,不属本任务待办:`ch001_refnode_align_1125.py` 的全量哈希常量仍是去杆前的 `82f38fd0…`,现役背面单格是 `40c906a8…`,今天重跑会在取图校验处退出码 2(防呆生效,不会误写);`storyboard-slot-crop.ts` 的判法在 1128 后多了「整图纯色即丢槽」一条,本任务 AC1 的复刻件读数以 1125 为准。

## 结论

过,带 8 行候令、11 件他档件按上表不改;按用户令归档。同晚逐条过审后 8 行候令全部结案,见文末「逐条过审补记」。

## 复跑记录

- 归档前:`task.py validate` 退出 0。`campaign_closeout_audit.py --task 11-25-ch001-closeout-regen-thumb-video --json` 退出 2——①任务档对拍 warn「候令 8(等用户令)」(合法悬置);②工作树 red「78 件未归账」=并行会话在途件(A2),未 push warn 5 笔(push 候令);③易失证据 green;④引擎 green、App green。
- 归档:先把整目录备份到数据家战役夹 `backups/store/ch001-video-campaign-1128/fix-1201/workspace-audit-1203/task-11-25-closeout-prearchive-1203/`(18 件、逐件 sha256 一致、917,251 字节),再 `task.py archive … --no-commit --skip-branch-validation` 退出 0;`task.json` 由工具置 `completed`、`completedAt 2026-12-03`。
- 路径随迁:13 件 23 处(Python 精确串替换,逐件断言命中数等于预期)。复扫旧路径前缀只剩不改类 10 件 23 处(10-27 四件 8 处、历史 run 脚本四件 10 处、草稿两件 5 处);`.trellis/.runtime/sessions/` 那件在两次扫描之间随其会话结束自行消失。
- 断链核查:搬动后本档 4 处相对链接断(prd 两处、接续记录一处、证据档一处),已改为新相对路径;复跑 13 条相对链接、断链 0。今日归档的另三档同法复跑:`11-30-single-shot-ref-audio` 报的 6 处是正文里 `](` 形态的非链接文本(误报),其余 0 断链。
- 归档后:`task.py validate <归档路径>` 退出 0;拟入库 15 件 886,497 字节(排除 research 下 3 个 `.py`)。

## 逐条过审补记(1203 晚,归档提交 `cce47d24d` 之后)

用户看过归档报告后令「没做完的，列个表，需要去审核的，让我一条一条的过」,把归档时留下的 8 行候令连同另三档的 2 条候窗逐条过完:

| 条 | 事项 | 用户答复 | 处置 |
|---|---|---|---|
| 1 | App 内对 S08 重出本镜画面 | A 不做 | 结案。要真重出就会换掉已验收的定稿图;依据=相关测试 78 条、隔离 Chromium 探针 8/8、装机包实物 12/12 |
| 2 | 带晏燎的镜重出看黑边 | A 不做 | 结案。「应用里重出带晏燎的镜可能有黑边」记为已知限制(风险 K3) |
| 3 | 挂空白图重出看报错 | A 不做 | 结案。过审时核明:原步骤写的做法测不到拒发——重出入口 `ensureStoryboardAssetReferences` 恒对齐,手动换成空白图的资产参考会被换回真图,结果是照常重出并换画面;要测须动正式资产库或另搭一次性测试 |
| 4 | `test:all` 整门 | A 免 | 结案。过审时核明:原样命令在 Mac 上含发版阶段(`build:mac`=`build-mac.sh`,打包并覆盖安装),须用户明令「打包」才能跑;现在补跑测的也是今天的整棵树 |
| 5 | 三条经验写不写 `.trellis/spec` | A 不写 | 结案。已在《作图错题集》G-04 与源码头注;后端 spec 文件已 65 KB,超过注入上限 32 KB |
| 6 | 主提交前图谱分析、Task 3/4 的 RED 证据 | 知悉 | 结案。历史无留档,补不了 |
| 7 | 缩略图修复的 Windows 装机(另两档的候窗) | 知悉,按建议 | 〔21:2x 已核包内版本〕Windows 装机包(12-03 19:52 新装,另一会话的第三期收官工作流经 deploy-dual 装的)含修复提交 `edef4f1a2` 独有的标志 `previewVersion` 5 处,与 Mac 装机包同数(修复前源码 0 处);界面不要求用户亲验 |
| 8 | 「音频参考驱动」开关装机面(单镜音频参考档的候窗) | 知悉,按建议 | 不专门验;〔21:2x 已核包内版本〕Mac、Windows 装机包各有开关文案「音频参考驱动」6 处;用户下次打开出视频面板顺手看到再告知 |

过审后:implement.md 69 行全勾、未勾 0;prd AC1–AC13 全勾。21:2x 补检(用户问「还有其他问题吗」)另核:四档归档档 validate 全过、清账审计退出 0;存盘审计 12404/12404 一致;两机正式成片与字幕哈希不变(`c0de2baf…`/`28243b07…`);数据家备份已同步(提交 `d4a12a52880a`,1169 件,远端已核验)。同次查出并修掉:规范文件里 4 处指向已归档任务的旧路径(`storyboard-video-review-gate.md` 1 处=本任务归档时漏迁,`comfyui-integration.md` 3 处=更早归档留下);`spec/frontend/state-management.md` 另有 3 处,当时因该文件 20:51 有别的会话在写没动;21:3x 该文件静默满 40 分钟后已随迁(原件同目录备份),规范目录复扫 0。
