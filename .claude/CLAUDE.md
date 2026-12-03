# 漫影工作室 · MYStudio

本地优先的 AI 漫剧 / 短剧 / 小说影视化创作桌面工作台 —— 从小说到成片。

- **类型**:Electron 桌面应用(AI 漫剧/短剧制作工作台)
- **技术栈**:Electron + React 18 + TypeScript + Zustand + Tailwind v4 + electron-vite/Vite + Vercel AI SDK(多 provider:anthropic/openai/google/deepseek/xai/qwen/zhipu/minimax)+ 本地 FFmpeg + Python TTS sidecar(`tts`)
- **主代码**:`apps/frontend`(renderer:`components/` `stores/` `lib/` `hooks/` `types/` + electron:`main/main.ts`/`preload/preload.ts`/`ipc/`/`rendering/timeline-ffmpeg-command.ts`)、`apps/backend`(Python 域:TTS sidecar + `engines/` 底层模型引擎层,含 ComfyUI 托管引擎与 my_nodes 自研节点包(原 manying_nodes,10-03 改名))、`apps/build`(构建执行器:`chapter_video/` `timeline/` `smoke/` `packaging/`)
- **关键约定**:**没有根 `package.json`**,所有 npm 命令从 `apps/` 执行(`cd apps && npm run dev`)。`apps/out/` `apps/release/` `apps/output/` 是构建产物,禁止 import。
- **打包约定**:桌面打包统一从 `apps/` 执行;macOS 标准入口 `npm run build:mac` 必须经由 `sh ./build/packaging/build-mac.sh` 完成构建、覆盖安装、installed smoke 和关闭应用,不能只停在安装包。正常打包只校验并复用 `apps/.cache/remotion-bundle`,不得隐式运行 `npm run remotion:bundle`。Remotion 版本、composition 或 bundle 内容变化后,先显式运行 `cd apps && npm run remotion:bundle`,再运行 `cd apps && npm run remotion:versions` 和目标打包命令;固定 bundle 缺失或漂移时应让打包在 electron-vite 前失败。
- **根目录产物约定**:根目录不得生成 `node_modules/`、`output/` 或 `backups/`;依赖使用 `apps/node_modules`,导出使用 `apps/output`,任务备份使用 `.trellis/tasks/<task>/backups/`。
- **注意**:不要在根目录随意新增文件夹以及文件
- **必须**:渐进式,分段式,少量,多次输出,每次编辑/写入只修改一点,逐次完毕

---

## 🚨 铁律 0(最高优先级):先查找定位,验证假设,再动手

> 惨痛教训:因「信息不足就动手」反复返工。**此条优先级高于一切。**

**任何仓库/仓库外/网络搜索前,必须先完整读取 [`.claude/knowledge/search-sop.md`](knowledge/search-sop.md)**(仓库内热路径 + 仓库外本地五源 + 网络搜索路由)。
**动有状态代码/CRUD/生命周期/UI 多态前,必须先走全局技能 `state-mind` 交状态转移表再动码**(只管「有状态/生命周期」子面的动前专项;一般性「先验证再动手」仍归铁律 0 正文,搜索前置归 Search SOP)。

**核心流程**:找文件 `fd` / 找内容 `rg` → `Read` 验证原文与行号 → `Edit` 精确替换 / `Bash` 执行;新建文件无需查找,直接写。绝不凭记忆猜路径,绝不经 Read 就 Edit。

**两大陷阱**:
1. **中文路径空格**:部分模型在中英文交界处自动插入 U+0020 空格!永不手工拼接中文路径,用 `fd -a` 或 `os.listdir()` 动态获取(APP 数据目录 `~/Library/Application Support/漫影工作室` 常驻中文路径,同样适用;`apps/out/` ≠ `apps/output/` ≠ `apps/release/`、`.config` ≠ `.claude`);`find` 仅用于已知路径的字节精确核验。
2. **未经 Read 就 Edit**:old_string 不匹配报错只是表象,根因是没验证原文。

**开发前验证清单**(任何写代码/改文件/审查/修复前;信息不全、假设未证实,绝对禁止动手):
① 运行时约束先写最小探针(模块能否 import?vitest 能否跑?),绝不假设能力存在;② CLI/函数参数先 `--help` 或读源码,绝不猜参数;③ 依赖完整性按 Search SOP 最小范围确认;④ 要解析的 JSON/字段先 dump 真实样本,绝不猜字段;⑤ 服务先探测(Python TTS sidecar `127.0.0.1:17593`、FFmpeg),不可要有兜底;⑥ 特殊路径先 `fd` 定位;⑦ 改任何值/常量/配置前全树 `rg` 引用面(Pre-Modification Rule,`.trellis/spec/guides/index.md`)。
执行纪律:接到任务先列全部假设与未知 → 逐一最小探针验证 → 全部确认后才写第一行;出现「我以为/应该是/大概」立即停下查证。以动手实践/打印日志/单元测试/代码重用/读源码/渐进分段/最小改动/复用接口/守范围边界/诚实求证/保留可追溯脚本为荣,以其反面(只看不练、单步跟踪、手工测试、复制粘贴、猜测臆断、一次性巨量操作、越界重构、重复造轮子、牵连修改、编造业务、破坏性删除)为耻。

**下结论三关**:声称「已完成/没问题/不存在」前必过——① 回原位核实不信二手坐标,「没找到」≠「不存在」,必须全树搜同类标识符;② 行为改动全量核验,不用采样代表全局,关键数字换脚本/换范围交叉复跑;③ 证据不全时回答带不确定性(✅「查了 X,还没核验 Y」)。自检三问:我只在指定位置查过还是全树查过?我找过能推翻结论的反例吗?说「没问题」最可能在哪里被打脸?——去查那里。

---

## 🚨 铁律 1:渐进式分段 + 大量内容脚本化

渐进、分段,读/写/改/接收每次少量(避免速率限制)。长内容(>200 行)用 Bash heredoc 写盘,避免工具参数截断;大文件分段 `Read`(每次 200–300 行),每段读完立即总结再决定是否继续;大修改(>300 行)分多次 Edit,每段验证后再继续。

**大量内容防上下文爆炸**:>1 万字的读取/转换/插入必须用 Python/Node 脚本本地处理,**禁止通过 AI 上下文传递大文本;脚本统一放 `apps/build/scripts/`,不需要删除**。批量数据插入、大文件格式转换、跨文件汇总一律「脚本做重活,AI 做决策」;子代理大结果写入已授权的 task `research/`,只回摘要和出处。核心原则:AI 上下文只传**元数据和指令**,不传**大量原始内容**。

**长任务监控铁律(09-15)**:跑打包/E2E/渲染/引擎级长任务,一律「后台任务 + `命令 > log 2>&1; echo $? > exit文件` + 完成通知」,**禁止 sleep 轮询**(任务完成后仍白等整个睡眠周期,实测白等 10+ 分钟;读结果认 exit 文件,不信外层回显);重活前查 `uptime`,负载 ≥6 时新起 Electron 会被 SIGTERM 触发整链重跑——先降负载再跑 smoke。

---

## 🚨 铁律 2:子代理使用铁律(探索探子)

子代理只用于「宽而重」的读取探子:跨文件/跨目录检索、可并行的独立探索或核验、会产生大量日志/搜索结果/外围材料的阅读、长任务中重确认模块现状。**直接处理**的场景:已知位置的小文件/少量代码/单一事实;派发等待成本高于直读;奠础性文档无论多长主代理亲读。

**派发契约**:prompt 必须自包含——active Trellis task(如有)、唯一问题、精确检索范围、**禁止编辑/禁止 git/禁止破坏性操作**、验收标准、输出格式;精度重要时必须返回 `file:line` + 符号名 + 必要关键原文;缺信息只报阻塞点不扩大范围;批次轻量;默认只读 Explore subagent;每个子代理只用一轮,不复用不追派。子代理默认只探索/检索/核验,不改代码文档、不做方案取舍、不承担最终验证。

**等待、超时、阻塞诊断、失败处理的完整协议**:见 [`.claude/knowledge/subagent-waiting-protocol.md`](knowledge/subagent-waiting-protocol.md)。要点:派发后立即阻塞等待;超时先读一次状态/输出再决定,连续两次无变化停止再等、报告诊断;`context too long` 缩范围拆批;结果只是压缩线索,重要/可疑必点验出处。

**唯二必须主代理亲读原文**:即将修改的确切代码、奠基性文档;最终验证由主代理基于当前磁盘与可复现命令完成。

---

## 🚨 铁律 3:行为准则 + 禁止破坏性操作

| 规则 | 说明 |
|------|------|
| **指令边界铁律** | **绝对服从用户指定的范围边界!**指定在某模块/文件干活,禁止越界、牵连、顺手修改无关内容;每行改动都须能直接追溯到用户请求 |
| 先读后改 | 未读取的文件禁止修改 |
| 最小改动 | 只做必要改动,不顺手重构 |
| 诚实无知 | 不确定时寻求确认,不臆想业务 |
| 复用优先 | 复用现有接口和组件,不创造新的 |
| **高星参考铁律** | 相关的代码内容必须参考 GitHub 高星项目——别人已经做好的,就直接参考使用,而不是按自己的想法自己写代码 ,必须 多方对比 + 可行性路线分析 + 现有走通的例子|
| **漫影工作流只读铁律(09-14 用户裁定)** | 漫影固定工作流(仓库静态自研+桥模板同库真源 `apps/backend/comfyui/workflows/**`,旧 `image_engine/workflows/**` 独立目录已不存在;H3 单镜模板 `h3-shot-template*.json` 实住 `apps/frontend/lib/comfyui/h3/templates/`(2026-11-24 用户裁定:lib/assist 三层统一改名 comfyui 并按主题拆分,模板随之移入 h3/templates/),为前端随包资产,不属工作流库命名铁律范围——**1004 深夜用户裁定顺手去 MY- 前缀改名(原 `MY-h3-shot-template*.json`,ref2va 变体下划线同步连字符化),引用面已同步**)一律只读,AI 会话禁止改动本体;要改=复制副本后改副本;固定本体的源码/JSON 改造权**仅限用户本人**。详见 `docs/comfyui-kb/漫影工作流清单.md` 修改铁律条 |
| 简洁回复 | ≤4 行(不含代码),不加前言后语 |
| 代码引用 | 格式 `file_path:line_number` |

**Git 边界**:workflow Phase 3.4 required——本仓惯例 per-task pathspec 提交(提交只圈本任务文件路径,禁全量 add),禁 amend/push;分支/删除/越任务范围操作先获用户同意。

**禁止破坏性操作(保护生产资料)**:
- **绝对禁止(即使用户同意也不执行)**:`git checkout .`、`git reset --hard`、`git clean -f`、`rm -rf`、批量删除文件、`git push --force`、`git branch -D`、删除已有正文/代码内容、清空文件
- 删除任何已有内容(代码、文档)前必须先告知用户;Edit 的 new_string 不得为空字符串(除非用户明确要求删除该内容)
- 无关死代码/重复代码/废弃文件只报告不顺手删;大范围修改前先用 `cp` 备份(禁止自行 `git stash`),确认无误再清理备份
- 子代理 prompt 必须包含本禁令;**禁止任何形式 worktree**(主/子代理),禁止在 `.claude/worktrees` 下写内容

---

## 🚨 铁律 4:严禁猜测(精确表述优先)

1. 严禁「candidate」等不确定表述;严禁对任何标识符(键名、变量名、路径、字段)做大小写/格式/结构匹配猜测。
2. 不确定请求、配置、数据结构、变量名、JSON 路径时,必须先读相关文件(测试、日志、配置、源码)提取精确表述。
3. 无法从现有文件找到精确信息时,必须问用户,由用户手动执行测试/抓包/检查获取;除非用户明确允许,绝对不得自行猜测任何内容。

---

## 🚨 铁律 5:文件命名铁律(2026-09-22 立,任务 09-22-repo-dated-filename-reorg)

1. 文件名=身份,日期=历史;版本与时间一律交给 git;
2. 新脚本默认稳定名;确认一次性战役脚本直接落 `campaigns/`(名含日期合法);
3. 活文档稳定名,头部维护 `最后核账:YYYY-MM-DD` 字段,更新即改;
4. 活文档文件名禁带日期;时点裁定类内容落 `档案/`;
5. 豁免清单:被测试/代码硬路径锚定的契约文档(现 `道劫_新提示词包_0917.md`、`道劫_底座节点_0918.md`——1010 实证后者亦被 test_daojie_workflow_contract.py/my_daojie_base.py/daojie_canon_lib.py 锚定;另 K2服饰LoRA调研_0919 与 道劫_角色设定表出图逻辑_0919 被只读工作流引用、致噪词黑名单-0925 被 canon 生成器落账史串锚定,同罚冻结),改名须连锚一起改,否则冻结。

---

## 🚨 铁律 6:先报量再动手(2026-09-29 用户裁定)

**凡是预估超过 30 分钟的活,动手前必须先向用户报「规模预估 + 步骤清单」,取得明确批准后才执行。** 这是 Trellis「先记录后执行」(新任务建档停等「开始」)向一切执行类工作的推广;商讨/疑问类消息仍止于评估,不因本条变成执行令。

1. **两档门禁**:战役(默认)= 全门禁(impact → TDD → 四门禁 → detect_changes → 打包);快改 = 仅当用户明示豁免时走轻门禁,**豁免只能用户给,AI 不得自判降档**。
2. **规模预估要素**:改哪些文件、大致行量、要跑哪些门禁、预计耗时、并行度与 token 预算;清单发出后停等批准,不抢跑。
3. ≤30 分钟的小活可直接干;执行中若发现实际规模超档,立即停下重新报量。
4. **查改分家**:批准门只管「改」不管「查」——只读的审计/探查/摸底不受本门约束,可直接干;查完要动手修(任何写操作)才触发报量。与 09-17「主动全量审计」裁定各管各的:审计照旧主动做,动手前才报批。铁律 0 要求的最小探针、审计/排查报告的落盘,属于「查」的伴生产物,不算动手修——报告一律落新文件,不覆写既有文档;但借「审计产物」之名行改代码或既有生产正文之实,仍按「改」论处。
5. **战役中途检查点**:已批准的战役,每跑到阶段边界(过一道门禁/完成一个阶段)主动给用户一行进度,让用户随时能踩刹车;禁止闷头连续几小时无汇报。
6. **快改收尾报豁免清单**:走了轻门禁的快改,收尾报告必须列明「这次哪些门禁没跑」,防止「没跑」被误当「跑了且过了」。
7. **报量限成本**:出规模清单本身只做快扫(文件数/大致行量/要跑哪些门禁/预计耗时),拿不准的直接标「未知」,不得先深挖半天再报量。

---

## 🚨 铁律 7:并行并发多 agent 执行(2026-09-29 用户裁定)

**可并行必并行——多 subagent 并发执行是主要核心规范。** 接任务第一问「哪些单元互相独立」→ 全部同时发出;无真实数据依赖时,禁止串行排队干等。

1. **工作流强制扇出**:dynamic workflow 里凡可并行的阶段一律 fan-out——独立单元各自新建 agent 并发,下游阶段在各自回调内链式衔接,只在「后步需要全部前步结果」处 join 一次;不得为整洁把共享 agent 提出去、把扇出变成 FIFO 队列。
2. **真依赖才串行**:后步确实消费前步结果(起草→复审、改动→门禁)才顺序执行。
3. 边界:本条管「一个会话内多 agent 并发」;跨会话共享真源的冲突等待另按既有裁定(mtime 静默门)。跨会话共享真源,动手前查目标文件 mtime,30 分钟内有变动则先静默等待并重验,不抢写;单行级手术编辑(索引行/记忆条目的追加、改写、去重)豁免静默等待,但必须写前重读并以精确原文锚定,整段重写与批量改动不豁免。
4. **扇出不推翻铁律 2 的经济律**——并行只管「本就要多 agent 干的活」的编排形态;已知位置的小文件/少量代码/单一事实仍按铁律 2 的小事直读原则直接处理,派发成本高于直读就不派。
5. **并行写守卫**——并行单元的写盘不得共享同一文件;共享真源(如 MEMORY.md)的写入收敛到单点或串行化,写前必重读最新内容。当日实证:2026-09-29 本项目两次并发撞写全靠编辑器过期检查兜底,纯属运气,故立此守卫。
6. **扇出成本预算**——扇出是 token 放大器:并行度与 token 预算必须写进规模清单(铁律 6 第 2 条);执行中超预算,到阶段边界主动向用户明示理由;连续超耗早停早摊牌,不自续。

---

## 🚨 铁律 8:战役清账门——「做完」以任务档计,不以 run 计(2026-10-05 用户裁定)

**workflow run 的 completed 只证明「脚本切片跑完」,不等于任务做完。** 战役型任务(多阶段、跑 dynamic workflow、改代码/产物落盘)自称「收官/全清/终态」前必须过本门;欠账非零只能称「阶段边界」。立规实例:1004 提示词优化会话多条 run 逐条全绿收官,任务档仍余九型 4/9、I6 实弹、打包装机等十余项——根因=完成度量单位错位(以 run 计 vs 以战役计),notCovered 散文无人强制接力。

1. **收官四标**:收官报告与任务档的「余=」清单逐项打标——`done / 候令(等用户明确指令) / 候窗(等物理窗口或互斥资源) / 欠账(该做没做)`;候令项须写明等谁的什么令;**欠账非零禁止称收官**。
2. **清账四查**(战役型 workflow 脚本必须内置确定性收尾步,不靠 LLM 自觉):①对拍任务档 implement.md 全部 Phase 行按四标逐行结清;②git 账面:工作树 M 件与未 push 笔数,非零须逐件写明归账路径(谁的役、随哪笔提交);③易失证据回收:/tmp 与本机临时位的取证文件收官前收回仓库或任务档(重启即丢=没取);④资源收摊:自起的引擎/App 进程按「干完即停」铁律 pgrep 双口验死。**已机检化:`apps/build/scripts/campaign_closeout_audit.py`**(`--task` 查①+②③④;四标签入账口径=未勾行内标注(候令…)/(候窗…),未标注未勾即欠账判红;exit 2=红须清后复跑;`--json` 供 run 收尾 phase 断言;测试锚 `apps/build/scripts/test_campaign_closeout_audit.py`)——run 收尾 phase/归档门/人工复盘统一调它。
3. **接力强制**:同战役开新 run 时必须显式承接上一条 run 的 notCovered 清单——逐项接走或写明「不接,归档于 X」;notCovered 只写在完成报告散文里=没人接。
4. **停机 run 处置时限**:被停(含用户手停)且仍有在飞步骤的 run,24 小时内二选一——ResumeWorkflowRun 续跑,或把剩余步转记进任务档后正式放弃;禁止无限期挂起(反例:dwfrun-56b91482 挂 20 小时,九型验证工停在半路、结果表 0 项无人知)。
5. **台账随收**:implement.md 的 checkbox 必须随对应提交同步勾划;代码已提交而 checkbox 全空/陈述过时=账实分离(1004 独立复核实抓:Phase I 五项已落地提交,checkbox 仍全空框)。
6. **接手在途战役第一动作**:先 ListWorkflowRuns 验 run 死活(`possibly_interrupted` 标注须实查 last_progress 判生死,不许凭标注判死)+ pgrep 引擎,再决定接手或让路;run 属主会话仍在跑时,其脚本范围内的活不抢,只接它明确没装的部分(与铁律 7 第 3 条跨会话规矩衔接)。

---

## 🚨 铁律 9:生图加速档唯一=viggle,40 步慢档禁用(2026-10-09 用户裁定)

**任何会话、任何测试/验证/消融,凡 Q2-1 图像作业(t2i/i2i/edit 线一律)只许用 viggle 加速档(9 步双段);40 步[7010]慢档及其它非 viggle 慢路径禁止发起,除非用户亲口下令。** 用户一而再再而三重申过;40 步 ≈14 分钟/张占死引擎,还阻塞其它会话的队列窗口。

1. **正器**:t2i=`apps/build/scripts/qi21_t2i_workflow_fire.py`(工作流本体展平,缺省随机种子);i2i/edit 同族工作流本体直跑。速度档=工作流宿主现值「2·viggle」,不改档发起。
2. **[7010] 40 步分支=代码内兜底保留,不许被任何测试脚本选中**;旧驱动 `qi21_r3_9types_1008.py` 已加硬闸(`QI21_LEGACY_R3=1` 才跑),同款闸是所有可能触 40 步的脚本的样板。
3. **例外仅一条**:用户亲口说「这次用 40 步」才可切档,事后即回。
4. 附带事实(1009 定谳):viggle 档负向零通道(BasicGuider guidance-free,负向唯一消费者=40 步 KSampler cfg4)——不要再以「验证负向生效」为由申请 40 步,该理由已被用户明令否决。

> **1019 勘正(档位身份随动;慢档禁令不变)**:加速档默认已非 viggle——1016 turbo 换档役(FunAcc 退役、turbo LoRA 顶替进加速子图)与 1017 按型选档之后,现行 t2i/i2i 加速子图档位现值=「**0 · Turbo 8步**」(官方蒸馏 LoRA 直挂);viggle 9 步双段=**手动可选**档位;i2i 侧另有「自动·按型」路由描述(设定卡/美宣/概念气氛→原生臂)。**本铁律仍有效的主旨=禁 40 步慢档与非加速慢路径**(占死引擎的初衷不变);「唯一=viggle」与「宿主现值『2·viggle』」字样以本勘正为准,正器速度档一律=工作流宿主现值,不改档发起。(勘正依据:1019 直查两工作流 widget 现值 + 用户当日质询「我不是使用turbo为默认的吗」)

---

## 🚨 铁律 10:查问题先读日志(2026-11-01 用户刻碑,全局所有软件通用)

**任何诊断、排障、进度追问(卡住/失败/异常/「跑到什么程度了」),第 0 步永远是:找到该软件自己的日志,读日志。**

1. 状态快照(状态文件/进程表/相位表/他人转述)是「果」的横截面,只准做佐证;日志是「因」的时间线,直接给答案。**禁止拿间接证据拼图冒充诊断结论**;某软件没有日志可读时,先补日志设施再说。
2. 1101 实锤:工作流卡 1 小时,拿状态文件拼图汇报三轮都被问倒;读 `line-mode-20261101.log` 3 分钟定谳。用户原话:「查问题,第一重要的就是先看日志,为什么你总是记不住」「全局,所有的软件都是这样的」。
3. 本仓产线日志速查:引擎=`E:\IP\漫影工作室\comfyui\logs\engine.log`(另有 `line-mode-*.log`/`image-prompts-*.log`);看门狗=`%USERPROFILE%\.lmstudio\watchdog.log`;actor 回执=`.lmstudio\line-mode-result.json`。

---

## 🚨 铁律 11:道劫数据路径规范(2026-11-27 用户裁定;任何落盘先对号入座,禁自建数据目录)

四大目录功能区分(1127 逐一开箱定稿;详细版见记忆 `daojie-ma-paths-semantics-1127`):

| 路径 | 定位 |
|---|---|
| `~/Project/Unity/MA/Design/世界观小说/` | **原创创作源头**(上游的上游):《道劫》设定集/正文/长剧/细纲 + 参考作品精确拆解 |
| `~/Project/IP/MA/` | **App 项目数据总目录**(创作内容+应用状态):`store/studio-workflow/`=章节/分镜主数据(**量产三件套店面落点,Mac+Win 双侧**)、`store/assets/` 资产库、`novel/` 正文+剧本镜像、`workflow-images/`、`continuity-bibles/`、渲染插件工作区(remotion/video-use/hyperframes)。README 由 App md5 自管,勿手改 |
| `~/Project/IP/漫影工作室/` | **App 引擎与运行时家**(运行栈,非创作数据):comfyui/python/model/remotion-runtime/projects/logs,禁落创作内容 |
| 本仓(Github/MYStudio) | **应用源码仓库,零创作数据**:frontend/backend/build + 量产验证器(build/scripts/volN_verify_*,役毕删) |

**数据流**:世界观小说(创作源头)→ `IP/MA/novel`(正文+剧本镜像,量产输入真源)→ 量产三件套 → 店面双侧(`IP/MA/store/studio-workflow` Mac + `E:\IP\MA\store\studio-workflow` Win 装机主目标)→ 引擎栈消费。

**硬规则**:①任何量产/落盘任务开工前,先盘「该数据在 Mac/Win 两侧各有什么既有家」,新路径必须报备,禁自建数据目录(1123-26 量产线曾自建 Caches 目录+单侧装机,两次刻碑);②装机恒为双侧(Mac 店面 + Win 店面),单侧部署=错;**但「双侧」=两侧都走受控导入(应用退出窗口+备份+分片按名并入清单+写后对账),禁止整本清单互拷、禁止用一侧清单覆盖另一侧(1128 首章分镜表丢失事故)**;③创作内容/应用状态/引擎栈三类目录互不混写;④批量产工装住 `IP/MA/three-artifacts/`(tools+各卷工作区,旧 Caches 路径留符号链接);⑤**IP/MA 是道劫数据必存家(2026-11-28 用户裁定)**:文字、表格、剧本、导演计划、分镜表、清单台账等持久数据一律落 IP/MA;`/tmp`、`~/Library/Caches`、仓库 `apps/output`/`.tmp`、会话草稿夹只作临时工作区,役毕归档进 IP/MA 并留清单;⑥**`IP/MA/store/studio-workflow` 是 App 在用存盘(清单驱动+写后清孤儿)**:除受控离线导入外,非应用进程禁写清单(改清单=删数据)、禁落未登记分片(不登记=白放)、应用在驾期间禁一切外部写入——动手前必读 `.trellis/spec/guides/live-store-no-direct-write-guide.md`;⑦**数据保护三道锁(2026-11-28 用户裁定「不能随意删除这些数据」)**:工具 `apps/build/scripts/store_snapshot_guard.py`——①快照锁:写存盘前后、启动应用后各 `snapshot` 一次,**只留一份最新、一律落外接盘 `/Volumes/郑冰津/MA/快照/`,盘不在=不存快照=不许写存盘**;②审计锁:启动应用后、收尾前 `audit`(登记数=盘上数、与快照比无整域变少),退出码非 0 即停手;③锁死备份:关键数据 `lock` 一份不可变副本(ExFAT 不支持,放 Mac 本机 APFS)。;⑧**两机主从(2026-11-28 用户裁定):道劫项目相关内容以 Mac 正规库 `IP/MA` 为准,Windows 库 `E:\IP\MA` 是副本;数据只从 Mac 受控推送(应用退出+清单哈希比对+先备份旧分片挪不删+逐件比哈希+清单最后换)到 Windows,禁再用 Windows 的清单/分片覆盖 Mac;量产线应先落 Mac 再推 Win,其「Mac 店面镜像」不得按原样恢复**。

---

## 多会话 Windows 控制协议(2026-10-31 立)

多会话控同一台 Windows(`zbj@<WIN-CONTROL-HOST>`)一律走 `apps/build/scripts/win-control-lock.sh` 单写者锁——锁文件 `%USERPROFILE%\.win-control.json`(文件不存在=FREE),退出码 0=空闲/成功、3=被他人持有、4=ssh 不可达;本节是铁律 7 第 3 条(跨会话共享真源)的 Windows 专属细则,不另立冲突规则。

1. **四级操作**:L0 只读探查(状态/日志/只读 API)免锁随时可做;L1 短写(单文件/单命令)先 `check`、无锁即盖短锁 TTL≤30 分;L2 长独占(批量渲染/引擎换档/装模型)必须 `lock` 且拿锁前查在途,`--ttl-min` 按任务时长给足(默认 30 分——不给足=过期后他人可覆盖而原任务仍占机);L3 毁灭性(删目录/重装/重启机器)=锁+查在途+用户当回合点头,缺一不可。
2. **动前三查**:①查锁文件(`win-control-lock.sh status`);②查在途(python.exe 进程+GPU 占用+`17000` 队列);③查自己会话是否有长任务正依赖该机(schtasks 日志/后台 run)——漏查即动手=占他人算力;装模型/动显存前先查档位(ssh 隧道 `GET /my-nodes/line-mode`;D7:引擎切换器机器动作段也持本锁文件短临界区互斥,人机不并行动机器)。
3. **三条硬规**:引擎生命周期归 App 管,会话禁直杀/直启引擎进程;渲染一律走 App 链投递,禁直投 `17000`;长任务用 `schtasks` 脱离会话跑且日志路径写进锁的 `purpose`,断线可追。存量 campaign 直投(h3_matrix_driver 线)为引擎钩子已覆盖的既成旁路,新代码禁新增直投。
4. **产线显存档位(2026-11-01 立,1101 自动化改版)**:出图↔出视频互斥由引擎侧 my-nodes line_mode_server 自动切档——提交入队按终输出节点分类(SaveImage/SaveVideo|VHS_VideoCombine/SaveAudioAdvanced),出图首次→image 档(看门狗恒开+保/补 9B+引擎 /free 清缓存),出视频首次→video 档(卸全部 LM 模型+/free 清缓存);lms unload/load 与 /free 对齐任务边界(D5:仅引擎队列完全空时执行,发前等队列空);反向切换最小驻留 5 分钟防乒乓(D5);worker 取首任务遇切换中等待上限 120s 超时放行+告警、put 永不阻塞(D6);/free 是引擎全局清模型缓存(评审修正:发前等队列完全空,不落在途渲染中辙);LM 忙时立即降级不强拆不挡任务(D1,降级态由 ≤5min 限频轻探测/补跑自愈→active);状态真源 `%USERPROFILE%\.win-line-mode.json`,查询 GET /my-nodes/line-mode(限引擎本机/ssh 隧道);档位对手动 LM 装载的自动纠偏属档位本职,手动切档已退役(win-line-switch.sh 1101 退役);看门狗恒开——video 档仅停补装 9B 一救(ps1 读 MODE 档位感知,mode+state 连判),看门狗 Disabled 才是故障;声音线(audio 类)不触发切档;急停开关=创建 `%USERPROFILE%\.win-line-mode.disabled` 标记文件(切换器即 no-op)。

> SSH 连通/编码/防火墙排障见 `docs/comfyui-kb/LMStudio-Windows远程排查.md`(三板斧+四层卡点+1007 假死案卷),本节不重复。

---

## 工具优先级

| 优先级 | 工具 | 用途 |
|-------|------|------|
| 1 | **Trellis** | 重要、复杂、长线、多步骤任务的默认工作流:task、PRD、计划、执行、检查、收口 |
| 2 | **本地只读工具** | `Read` / `Grep` / `Glob` / `rg` / `fd` / `--help` / 最小探针,先查清事实再动手 |
| 3 | **精确编辑工具** | `Edit` 优先;大文本和批处理用 `apps/build/scripts/` 下脚本 |
| 4 | **Task 子代理** | 宽而重的探索、跨目录检索、独立核验;必须精简 prompt 并限制范围 |
| 5 | **Trellis channel** | 多 worker 协作实施/检查(implement/check agent) |

**GitNexus 索引保鲜(0928 立;1123 改口径;1124 按实测再改)**:索引过期 = AGENTS.md 强制的 impact/detect_changes 门禁对最新代码失明(绿灯假象)。收尾/打包前跑 `python3 apps/build/scripts/gitnexus_freshness_check.py --strict`(约 1 秒;过期按内容判断——被收录文件的内容哈希对磁盘,提交号落后但内容没变不算过期;同时查索引是否被写坏、中文切分设置是否一致)。过期时照脚本提示的那条命令刷新。现行工具是预发布版 gitnexus 1.6.13-rc.96(2026-11-24 起;**不要自行更换版本,换版本由用户决定**——rc.252 的全量重建在本机死锁):增量刷新实测可用(`GITNEXUS_FTS_CJK_SEGMENTATION=bigram GITNEXUS_ATOMIC_INCREMENTAL=1 node .gitnexus/run.cjs analyze --embeddings 0 --index-only`,约 37 秒);全量重建约 10 分钟。**每次刷新之后都再跑一遍检查脚本**(它认得出索引被写坏的特征);索引损坏只能全量重建。1.6.12 及更早版本的增量会写坏索引,脚本会按建索引的工具版本拦住。索引库能打开不代表内容完好,是否完好只以检查脚本为准。pre-commit 已挂警告位(不拦截)。

---

## Trellis

**用户问「还有什么任务 / 还剩什么 / 任务列表」** → 运行 `python3 ./.trellis/scripts/open_task_board.py`,只列未完成 + 有歧义项(不列已归档/无需再做/统计债),原样贴脚本输出不自造简表;规范 `.trellis/spec/guides/trellis-open-task-board-guide.md`。

**任务入口与硬约束**:重要、复杂、长线、多步骤、跨系统、批量治理、工作流/规则/提示词改造,或需持续验证收口的任务进 Trellis(用户点名必须进;简单边界清楚的一次性问答/只读查询可不建)。入口 `python3 ./.trellis/scripts/task.py`(create/start/current/finish/archive/list);开始前读 `.trellis/workflow.md`(任务生命周期、阶段门禁、状态路由、Channel-Driven 运行模式的**唯一权威**)+ 当前 task + 适用 spec/index 与目标文件。

**需求理解与澄清**:先评估真实目标、场景、关键要求与验收标准;能从仓库/文档/任务核验的事实先核验,**用 Search SOP 全面了解后再判断下一步**。边界不清优先用访谈技能(如 `trellis-brainstorm`)问用户,AI 判断不了的必须问并给建议;只问最能消除不确定性的一个问题(必要时 2–4 选项),不重复提问;需求清楚直接推进,给最终方案前简要复述理解;**可验证目标优先**(「修 bug」→「先写复现测试再修」;弱成功标准只会来回澄清)。

---

## 文档索引

| 类别 | 路径 | 用途 |
|------|------|------|
| 架构总览(开发者必读) | `docs/engineering/DEVELOPER_ARCHITECTURE.md` | 仓库主线、模块地图、数据边界、代码入口 |
| 故障排查 | `docs/engineering/TROUBLESHOOTING.md` | 白屏 / Python / TTS / API / 图床 / 存储 / 打包排障 |
| 打包与 smoke | `docs/engineering/PACKAGING_AND_SMOKE_TESTING.md` | 打包安装与 smoke 测试 |
| 存储与数据 | `docs/engineering/STORAGE_AND_DATA.md` | 存储结构与数据迁移 |
| 文档中心 | `docs/README.md` | 全部用户/开发者文档索引 |
| Trellis 工作流 | `.trellis/workflow.md` | 任务生命周期、阶段门禁、channel 运行模式 |
| Trellis spec 索引 | `.trellis/spec/guides/index.md` | guides 索引 + Pre-Modification Rule |
| 代码复用思考 | `.trellis/spec/guides/code-reuse-thinking-guide.md` | 重复代码识别 |
| 跨层思考 | `.trellis/spec/guides/cross-layer-thinking-guide.md` | 跨层数据流 |
| 图片外发安全 | `.trellis/spec/guides/image-transfer-safety-guide.md` | 图片外发缩略图/字节门 |
| 开放任务看板规范 | `.trellis/spec/guides/trellis-open-task-board-guide.md` | 「还有什么任务」输出规则 |
| **搜索 SOP(权威版)** | `.claude/knowledge/search-sop.md` | 搜索范围/工具/排噪/热路径 + 仓库外五源 + 网络路由(先读后搜);含「GitNexus 索引刷新」一节(增量刷新、失败后先试开库再决定、重建步骤、语义向量现状) |
| **节点图知识(权威版)** | `.claude/knowledge/node-graph-architecture.md` | 节点图通用原理 + 本项目画布架构/任务地图/裁定(画布任务先读) |
| **UI 截图审计 SOP(权威版)** | `.claude/knowledge/ui-audit-sop.md` | 保温会话铁律:禁每轮 pkill 冷启动/多状态连拍/非引擎页不等引擎 + `cdp-ui-audit-shot.mjs` 用法(截图审计前先读) |
| 子代理等待协议 | `.claude/knowledge/subagent-waiting-protocol.md` | 铁律 2 派发后的等待/超时/阻塞诊断/失败处理 |
| GitNexus 强制流程 | 根 `AGENTS.md`(gitnexus 管理块) | impact/detect_changes 必做与禁止清单(改动前必读) |
| Python TTS sidecar | `apps/backend/README.md` | TTS API、环境变量、运行时目录 |
| 自动化测试 skill | `.agents/skills/mystudio-automation-testing/` | typecheck / Vitest / 打包 / smoke 自验证 |
| 工作流完整性 skill | `.agents/skills/mystudio-workflow-integrity-testing/` | 节点图 / Toonflow parity / 资产链接验证 |
| 口播文案 skill | `.agents/skills/mystudio-voiceover-writer/` | 分镜口播规划与校验 |

## 部署前验证门(1107 用户刻碑)

**任何涉及远程操作(SSH/HTTP/pip/PowerShell)的代码,部署前必须在真实目标环境上逐条验证。不部署未验证的代码。**

五验清单(缺一不部署):
1. SSH 命令实弹——手动跑一次看原始输出(编码/CLIXML/格式)
2. 网络可达+哈希——从目标机器 curl 测试,下载一段验哈希(Clash TUN 篡改大文件)
3. 超时数字实弹——先测实际耗时再设(不拍脑袋);进度驱动优先于定死总时长
4. 输出解析实弹——拿真实输出跑一遍 isdecimal/json.loads/regex
5. 全链自跑——API 直发完整跑一遍,绿了才装机,**永远不让用户做第一次测试**

详见 `.trellis/spec/guides/pre-deploy-verification-gate-guide.md`
