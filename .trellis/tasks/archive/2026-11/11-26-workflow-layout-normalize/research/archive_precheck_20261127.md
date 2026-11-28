# 11-26-workflow-layout-normalize 归档预检

`multi-AI precheck: fail-blocked`。这是目录移动前的判定。当时任务为 `in_progress`，AC8 与 AC9 开放。18:34 本地目录已归档，最新验收记录见本页「归档后复核」。

| 检查 | 证据与待办 |
| --- | --- |
| A1 在途写入与引用 | `task.py list` 退出 0，共 8 项开放。生图引擎对账已归档，小说数据对齐只在历史测试记录引用本任务，未依赖任务目录。SenseNova 模型由 GLM 处理，保留其配置变更。正式移动任务目录时，更新 `docs/comfyui-kb/画布布局规范.md` 第 46、65 行与 `.agents/skills/node-graph/OPTIMIZATION.md` 第 162 行引用的役档路径。 |
| A2 改动范围 | 本轮修订本任务的 Mac 安装记录和归档预检。依仓库 no-git 规则，以任务工件和可见文件核对范围。 |
| A3 工件写入 | 续做记录载明 `current_run=null`。本轮检查发现的最近写入与续做回执时间一致。实际归档前复核在途执行、认领及工件时间。 |
| A4 交付完整性 | 布局批次已有 [AC 回执](../ac-evidence.md) 记录。三份测试修订见[续做复核](closeout-verification-1127.md)，当前未做 Git 状态核对。归档使用 `--no-commit --skip-branch-validation`。 |
| A5 验收矩阵 | AC1–AC7、AC10 已登记。AC8 的 Python 总门仍红，节点域 969 通过、1 跳过、4 失败。AC9 缺 Windows 四件 H3 布局同步与应用内目检。 |

## 本轮核对

- **AC8**：`test_negative_token_format_1008.py` 检出 `qi21_bases.json` 中「分镜剧情图」的一条 12 字负向词。`test_qi21_charsheet_six_zone.py` 另有 3 条失败，根因是实体与透明设定卡的提示词版式不同。测试注释明确保留版式相同的契约，既有 `11-15-derived-asset-detail/fix-all-fire-plan.md` 也记录过这 3 条失败。处理提示词真源需要独立决定语义和版式，属于布局整治范围之外。蓝图与宿主的存量结构差异按设计作为 `pre_drift` 保留。SenseNova 模型与重导出验证由 GLM 接手。
- **Mac Target Acceptance**：`VERIFIED`（装机日志、包体指纹、文件布局）。`build-mac.log` 第 99 行记录已装机并启动，`verify-installed-report.json` 的 17:27 报告 `ok=true`。本轮使用 Python `Path.read_bytes()` 独立对拍 `qi21-道劫-t2i.json`、`qi21-edit.json`、`fasth3-单镜视频-i2v.json`，三件逐字节相等，退出 0。用户应用内布局目检待确认。
- **Windows Target Acceptance**：`FAILED`（装机文件的布局对拍）。[装机对拍](installed-layout-audit-1127.json) 与[四件同步前指纹](windows-layout-sync-plan-1127.json) 记录实际布局差异。按 [Step 8.13](../implement.md) 等明确部署指令。全包部署会拉取代码并停启应用和引擎，安排时需避开在途运行。部署后定点复核四件文件，再由用户确认应用内布局。

## 归档后复核

- 任务目录已移动至 `.trellis/tasks/archive/2026-11/11-26-workflow-layout-normalize/`，`task.json` 显示 `completed`，完成日期 2026-11-27。修复了布局规范、node-graph 优化记录及两个 JSONL 的 8 处旧目录路径。
- **Windows 装机布局已同步。** `apps/output/automation/layout-campaign/rework/deploy-dual.log` 第 1–52 行记录 18:29–18:32 的构建、覆盖安装、引擎 smoke 和桌面启动。随后经 SSH 只读核对在册 149 件的装机指纹，退出 0，11 件逐字节相等，138 件统一 CRLF/LF 后逐字节相等，0 缺件。对旧同步清单中的四件另读原始 JSON，比对主图坐标、组框与槽位均相同。旧同步清单保留为部署前对照。AC9 仍待应用内目检，PRD 原文的跨平台逐字节要求与 CRLF 差异一并留档。
- **布局专项复验**：`cd apps && PYTHONPATH=backend python3 -m pytest -p no:cacheprovider backend/comfyui/tests/test_workflow_layout_gate.py -q --tb=short` 退出 0，8 通过、1 跳过（默认关闭的不动点长测）。
- **AC8 独立复验**：同一环境执行 `python3 -m pytest -p no:cacheprovider backend/comfyui/my_nodes/tests/test_negative_token_format_1008.py backend/comfyui/my_nodes/tests/test_qi21_charsheet_six_zone.py -q --tb=short`，退出 1，20 通过、4 失败，仍为 1 条负向词格式与 3 条透明设定卡契约。生产提示词真源及 PE 规则需要独立验收，布局专项通过。
- **透明设定卡定位**：在内存里令透明版使用已在用的实体版布局，共享版式断言通过，`preserve-True` 和 `retry_repair-True` 仍失败。`my_qi21_api_pe.py` 的 `_strip_env_sentences` 与 `_self_check` 把「色卡」当作透明路径的元语言，但固定版式中「五枚圆形色卡」是实体排版要求。提示词配置与 PE 筛选须分别复核，原始测试与生产文件保留原样。
- **AC8 隔离修法与影响**：对 `qi21_bases.json` 使用进程内覆盖。设定卡保留三视图、六格特写与五枚圆形色样，实体和透明版共用布局，仅将两处容易被过滤的「色卡」改成「色样」；设定卡测试同步这一词面，仍检查原有各格位置与数量。将分镜剧情图的一条负向词缩为「凭空出现的招牌文字」，格式门随后查出人脸基准重复列出的「衣物」「衣领」，各仅保留首次。节点域完整复验退出 0，973 通过、1 跳过。扩大到 Qwen、道劫、Moss、Flux.3、模板同步及布局契约后，退出 1，1,247 通过、2 跳过、7 个子测试通过、3 失败。失败分别是 Qwen 的装机资产指纹、Moss 再生成对账与 Flux.3 的已批准源哈希。生产修订需把这些同步和批准锚一并纳入，当前生产文件和安装件均未写入。
- **AC8 影响对照**：撤掉进程内覆盖，原样复验上述六个引擎契约文件，退出 0，277 通过、1 跳过、7 个子测试通过。因此上述三处同步或哈希失败由改动方案触发。不得以隔离节点域通过认定生产回归已关闭。
- **AC8 可审补丁**：[隔离补丁](ac8-qwen-proposed-1127.patch) 仅包含 Qwen 的四个提示词字段、由现行 `build_moss_bases()` 重导出的派生库及设定卡测试的一处对应词面。Moss 的两次生成一致，派生差异为这四个字段及源文件指纹，GUI 和 API 工作流没有生成或写入。仓库根 `patch -C -g 0 -F 0 -p1 -i <补丁>` 检查通过。内存挂载补丁和生成物，并模拟装机文件为同一份 Qwen 源后，节点域与上述六个引擎契约共 1,249 通过、2 跳过、7 个子测试通过，退出 1。唯一失败为 Flux.3 对应源的批准哈希，现批准锚为 `0fe461701f1add203e50cbb58d42ac6234ec33e5f089793e7cb683b3fec1b668`，拟稿归一化后为 `190bf7d616ae42733c4d5991199a6403172620dd01971e97094a2188ee37bdbc`。改动需保留旧批准记录并另建新批准凭据。此次没有应用补丁、刷新批准锚、安装或发布。

## 2026-11-28 用户确认与回归

- **AC9 已验收。** 用户确认「批准 Flux.3 使用新的提示词源指纹,AC9 可以了」。AC9 以该确认及上节双机布局证据结项。以下提示词资源对拍属于 AC8 的新增源码修订。
- **AC8 源码修订已落盘。** 应用上节 Qwen/Moss 补丁并同步设定卡断言。Flux.3 按既有类型名归一规则验证新指纹 `190bf7d616ae42733c4d5991199a6403172620dd01971e97094a2188ee37bdbc`。契约用例同时校验旧批准、新批准及补丁指纹。[Flux.3 批准回执](../../../2026-10/10-16-flux3-daojie-ten-types/reports/bases-reapproval-1128-layout-closeout.json)
- **引擎与节点回归退出 1。** 2,181 通过、3 跳过、7 个子测试通过、1 失败。Flux.3、Moss 契约和原四条 Qwen 节点回归通过。唯一失败为 `test_qwen21_workflow_contract.py::test_prompt_source_single_truth`。仓库与 Mac 装机的 `qi21_bases.json` SHA-256 分别为 `43c0ad07d3eb14891e3d4ecce89d5ad73ba1b40d7bfbb52f8aeb2cf331250051` 和 `e447b8ddd6089989ec36898bb001f9e832a67a605e4b68fe3ce1e902e9a633d9`。单独只读对拍确认另外三个 Qwen 文件相等，装机的 `moss_bases.json` 也仍为旧版。
- **AC8 保持开放。** 待用户下达打包指令后，由 `apps/build/packaging/build-mac.sh` 覆盖安装并复核两份提示词资源及失败用例。此次未重跑全局 `test:workflow` 和 `hygiene`，入口会调用 Git，前次四段通过记录及卫生域外部失败见实施计划 Step 8.3、8.9。SenseNova 契约由 GLM 接手，Krea2 暂停，蓝图与宿主存量结构差异按设计保留为 `pre_drift`。

```bash
cd apps
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=backend python3 -m pytest -p no:cacheprovider -q --tb=short --ignore=backend/comfyui/tests/test_sensenova_daojie_workflow_contract.py backend/comfyui/tests backend/comfyui/my_nodes/tests
```

### AC8 只读补核

- 重新读取仓库及 /Applications 内的两份提示词资源。Qwen 和 Moss 的 SHA-256 均保持上次的两端差异。进程表未检出运行中的 `build-mac.sh` 或 Electron 打包器。本轮装机验收仍为 `FAILED`（提示词资源对拍），AC9 的布局验收沿用用户确认。
- 按 `workflow_layout_normalize_campaign.BLUEPRINT_HOSTS` 读取八组工作树 JSON，比对宿主字段（豁免 id 和蓝图独有字段），并运行 `_pre_drift_ok`。七组逐字段一致。第八组 `qi21-提示词类型优化子图-edit.json` 与宿主 `qi21-edit.json` 仍为 11 对 3 节点，`groups`、`inputs`、`links`、`nodes`、`outputs` 均不同，严格对拍退出 1。该组依设计 §6 和 Step 6.6 留作存量差异，蓝图及宿主均为只读。
- 调用现行 `workflow_gate.py` 的 `stage_generators()`，退出 0。活跃列表为空，唯一登记的退役生成器跳过。需要重导出的 SenseNova 项仍由 GLM 接手。另用该门的 `_layout_crossings()` 对三件当前工作树文件与盘上基线逐域对拍，13 个作用域的交叉、线遮计数全部相等，退出 0。本项仅覆盖工作树与盘上基线之间的数值对比。完整 `test:workflow` 还含 Git 静默门。
- 调用 `hygiene_gate.py` 的 `build_checks()` 取现行子命令。按 no-git 跳过会调用 `git check-ignore` 的 `scripts-hygiene`，对其余六项独立执行。台账核账、Qwen 工作流图 lint、文档引用审计、前端分层和文档版本五项各退出 0。`file-size` 退出 1，唯一硬失败为 `apps/frontend/components/panels/studio/VisualContinuityReviewPanel.tsx`（834 行，800 行硬门，实施计划 Step 8.3 已记为任务范围外）。
- 装机前复核使用 Mac 安装链实际调用的 `studio-manuals-tree.mjs::diffStudioManualsTrees`，按整包的过滤规则比对仓库与装机的全部 `studio-manuals`。退出 1，缺件 0、多余 0、内容不一致 2，且只有 `qi21_bases.json` 和 `moss_bases.json`。进程表未发现进行中的打包链或漫影主进程，未执行安装。
- Python 单域入口补检：在 `apps/` 执行 `PYTEST_ADDOPTS="-p no:cacheprovider" PYTHONDONTWRITEBYTECODE=1 npm run test:py -- --domain chapter_video`，退出 0，238 通过、2 个按入口策略排除、9 个子测试通过。
