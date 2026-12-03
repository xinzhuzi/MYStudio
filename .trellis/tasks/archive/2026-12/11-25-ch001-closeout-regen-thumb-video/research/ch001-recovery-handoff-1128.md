# 11-28 首章数据对齐与重出接续

ZCode「数据对齐」对应 [`11-28-ch001-storyboard-rebuild`](../../../2026-11/11-28-ch001-storyboard-rebuild/prd.md)。沿用用户裁定，先审首章材料，视频暂缓，配音原样保留。

| 核查 | 11-28 实测 | 状态 |
| --- | --- | --- |
| Mac 正式库及外接盘快照 | `store_snapshot_guard.py audit --root /Users/zhengbingjin/Project/IP/MA` 退出 0。对照 `20261128-083422-repaired`，清单与磁盘均为 11,642 片，缺失、未登记均为 0 | 恢复后盘面一致 |
| 小说正文与索引 | `novel_text_audit.py --project /Users/zhengbingjin/Project/IP/MA` 退出 0，4,125/4,125，无重复正文分片或元数据差异。通过 SSH 只读对比 Windows 实际清单，两机章节索引逐条相等，共享分片名 11,636 | 正文已对齐 |
| 两机首章分镜 | 两机各 11,642 片，独有的各 6 片分别是首章分镜 3、第一及第二章正文各 1、机器自己的 core 1。Windows 的 `E:/IP/MA` 未找到 Mac 版 `mediaRef.path` 所指的全部 19 个首帧相对路径 | Windows 仍是旧分镜。若同步首章，图文件与有效工作流绑定须随分镜逐项复核 |
| Mac 首章定稿 | S01–S19 连续唯一，总 191.7 秒。当前首帧与恢复清单 SHA-256 19/19 相同，PNG 内嵌实发提示词与 `promptOverride` 19/19 相同，无 `stale=true`。项目配置 16:9、修仙玄幻、简介 1,292 字、角色外形锁定 12 条 | 可以审核前序材料。`imageReview` 0/19 |
| App 存盘复核 | 本轮最后一次磁盘读回，manifest mtime 是 08:25:19（恢复落库）；诊断日志显示 App 于 08:25:55 启动。`ch001_heal_simulation_check_1128.ts` 退出 0，传入 19 行，自愈模拟改动 0 | 等用户打开第一章及应用实际存盘，随后再读日志和清单 |
| 图工作流绑定 | 按 `target.id` 每镜能找到一个旧工作流，只有 S11 的 `imageWorkflowId` 相符。登记成图节点可解析 0/19，节点结果等于当前首帧 0/19，工作流来源指纹与当前镜相符 0/19 | 原 AC3 的历史执行证据保留，事故恢复后的生产状态须重验 |

审核材料已经在正式项目目录。打开 [首帧总览](/Users/zhengbingjin/Project/IP/MA/workflow-images/chapter-001/_review-1128/首帧总览-19镜-1128.png) 和 [分镜表对照](/Users/zhengbingjin/Project/IP/MA/workflow-images/chapter-001/_review-1128/分镜表对照-19镜-1128.md)。

## 重出与缩略图

- 画布缩略图上传读取分镜 `mediaRef.path`，和对应成图节点的旧绑定可以独立验收。App 打开首章后先看画布 19 格当前图。源码见 `storyboard-overview-sync.ts:60–89` 和 `stage-payload-map.ts:162`。
- App 以目标与来源指纹选工作流。找不到同代图时会重新建图，选到同代图也会用资产解析器结果重对齐参考。见 `image-workflow-graph-utils.ts:203–249` 和 `storyboard-batch-generation-engine.ts:330–389`。补五个节点的旧脚本要求原成图节点和资产状态仍在，当前不满足；直接改旧流的指纹会把过期输入标成当前输入。
- S09、S12–S15 的定稿实际使用独孤背面单格。只读取回 Windows 引擎现用同名文件，和 Mac 资产库里的图逐字节一致（465×1145 RGB，419,762 字节，SHA-256 `40c906a8900f4024674be624985fd9e78d77b9f938a4ca76a949fbcbdd434e9d`）。11-25 对齐回执记过另一摘要 `82f38fd0510f3b77c2101de0a7d9adc58a715d3d44d3869a278d58a8d9fbc0da`，只确认了两机当前版一致。S11–S15 的晏燎继续按原裁定用未垫底正视图。
- 离线演练使用现有 `buildStoryboardItemOpenContext`、`createOpenImageWorkflowGraph`、`findStoryboardWorkflowForContext` 和 `buildStoryboardImageWorkflowPatch`，读真实 19 行，只在内存生成绑定，19/19 均保留当前首帧路径并回指新成图节点。把 11-25 回执中五处背面参考挂入对应镜，模拟解析器回传同资产正面图，`ensureStoryboardAssetReferences` 在五镜全部替换掉背面参考。这一步复现了单改节点字段的不持久问题，未发请求或改存盘；完整参考组、槽位和 App 出图仍待验。重建须在重出入口验证背面参考经过自动对齐后仍保留。
- 相关代码回归用 `cd apps && npm test -- image-workflow-graph-utils run-image-workflow-node-generation stage-payload-map storyboard-overview-comfy use-storyboard-batch-generation`，退出 0，前置契约 2 条和 7 个子测试、前端 5 文件 125 条通过。AC13 的 App 19 格目检、S08 重出参考和空白参考拒发仍待应用实测；S08 重出会把生成结果写回分镜，先保留当前定稿供用户审核。

## 08:44 之后的验收补记

- 用户确认正式库「重出绑定和画布缩略图」通过，已登记到 PRD。空白参考拒发的 App 实测仍待确认。
- Mac 应用已于 08:44:14 存盘。存盘后 `store_snapshot_guard.py audit` 退出 0（登记与实盘各 11,642，差异为 0）；应用自愈模拟退出 0（19 镜、零变更）；独立读回 19/19 首帧路径、SHA-256、提示词及过期状态和 4/4 项目配置均过。此条补足 `11-28-ch001-storyboard-rebuild` 的 AC12 存盘后机器复核证据。

## 08:44 前的接续顺序

1. 用户在 Mac App 打开道劫第一章，核对 19 镜、台词、定稿图和磁贴。应用实际存盘后再查清单、快照和 19 镜自愈结果。
2. 在副本上用当前分镜、定稿图和已核实版本的参考资产重建图工作流。校验 `target.id`、工作流号、成图节点、结果路径、SHA-256 和五个背身镜的参考图；保留定稿图、提示词、台词和配音。上线走应用入口，或按项目指南在交接确认、应用退出后受控导入。
3. 如要把 Mac 版首章放到 Windows，应先具备 19 个有效媒体文件和图工作流，再用 Windows 自己的清单生成首章逐项导入计划。AC10–12 按用户要求等待首帧审核，视频段尚未发车。
