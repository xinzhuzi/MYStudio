# GitNexus detect-changes 收官门:结构性 partial 的定谳与豁免留痕(2026-11-28)

> 役:`11-28-stage-canvas-assets-branch-ui` 第一期收官门(implement.md 步 5.1)。
> 本文由收尾修理工(dwfrun-c41e9450)按 orchestrator 裁定(escalate 往返,见 §5)落档。
> 所有命令均为本日实跑,输出为原文摘录;行号引用为当日实读。

## 1. 门与第一轮修复(索引重建,裁定命令)

门命令(implement.md 5.1 原文指定):

```
node .gitnexus/run.cjs detect-changes --scope all --repo .
```

第一轮按项目裁定路径修复:

1. `python3 apps/build/scripts/gitnexus_freshness_check.py --strict`
   → 退出 1:索引落后 9 个文件(my_stage.py、test_storyboard_template_contract.py、detail.js、detail.test.mjs、0_分镜/分镜工作流.json 等)。
2. 刷新(增量,裁定命令原样):
   `GITNEXUS_FTS_CJK_SEGMENTATION=bigram GITNEXUS_ATOMIC_INCREMENTAL=1 node .gitnexus/run.cjs analyze --embeddings 0 --index-only`
   → EXIT=0(322.8s,incremental changed=9/added=0/deleted=0)。
3. 复查 freshness:`✅ GitNexus 索引新鲜(HEAD a57bcc98106a,embeddings 103851,建索引的工具 1.6.13-rc.96)`,退出 0。
4. 重跑门命令 → **仍退出 1**。unmapped 文件 16 → 15(workflow-node-model.test.ts 内容确曾落后于索引,重建后符号归位、命中 hunk 脱单);其余 15 件原样。

结论:索引重建这一处方对「内容落后型」unmapped 有效(1/16),对下述「形态型」unmapped 无效。

## 2. 根因定谳(读工具源码 + 图查询,非猜测)

退出 1 的唯一触发链(工具 1.6.13-rc.96 源码):

- `/opt/homebrew/lib/node_modules/gitnexus/dist/mcp/local/local-backend.js:5355-5362`
  —— `unmappedFiles`(=改动的源码语言文件中,所有 git diff hunk 与索引符号 `[startLine,endLine]` **零重叠**者)非空 ⇒ `queryDegraded=true`。
- 同文件 `:5454-5458` —— payload 带 `partial:true`。
- `/opt/homebrew/lib/node_modules/gitnexus/dist/cli/tool.js:307-309` —— `output()` 对 `partial` fail-closed,置进程退出码 1。CLI 无豁免旗标。

这 15 件**不是索引缺口**(cypher 实查:15 件全部在索引且有符号,如 my_stage.py 有 Class MyStage 17–42 行 + Method×2 + Variable×4;main.ts 有 Function×50 + Const×47),而是 hunk 全部落在**符号区间之外**:

- 纯模块 docstring 改动(my_stage.py、storyboard-pipeline-comfy.ts——符号分别从 17 行/更后才开始);
- 模块顶层语句(main.ts 新增 `if (app.isPackaged…)` 环境块;vol4–vol10 ×7 改在顶层 `for (const ch of CHAPTERS)` 循环内);
- 匿名测试回调(detail.test.mjs 新增顶层 `test()`;asset-prompt-reroll / asset-type-shot / image-generator / storyboard-canonical-context 四件改在 `it()`/`it.each()` 匿名回调体内——匿名回调不入符号,如 asset-type-shot.test.ts 仅 Function×2 且均不在 hunk 区)。

全量 `--force` 重建判定无增益未跑:15 件的当前内容已由同一 rc.96 解析入库(freshness 按内容校验为新鲜),tree-sitter 符号化对同内容确定性,不会为匿名回调/顶层语句生符号(增量重建已实证:除内容确曾落后的 workflow-node-model.test.ts 外零变化)。

## 3. 15 个 unmapped 文件两分类(白名单=implement.md 0.1 十一件)

### (a) 不在第一期 11 件白名单内 = 他会话在制 diff,共 12 件,不归本工作流管

| 文件 | 属主线索(diff 内容实读) |
| --- | --- |
| apps/build/scripts/vol4_verify_batch_1122.test.ts | 1126 裁定:语音行 ≥55 的章允许 27 镜(maxShots 三元) |
| apps/build/scripts/vol5_verify_batch_1123.test.ts | 同上 |
| apps/build/scripts/vol6_verify_batch_1123.test.ts | 同上 |
| apps/build/scripts/vol7_verify_batch_1123.test.ts | 同上 |
| apps/build/scripts/vol8_verify_batch_1123.test.ts | 同上 |
| apps/build/scripts/vol9_verify_batch_1123.test.ts | 同上 |
| apps/build/scripts/vol10_verify_batch_1123.test.ts | 同上 |
| apps/frontend/electron/main/main.ts | 打包线:`PYTHONDONTWRITEBYTECODE=1`(签名 Mac 包内防 pyc) |
| apps/frontend/lib/studio/asset-prompt-reroll.test.ts | 资产身份注入:extraParams 断言加 `asset_kind` |
| apps/frontend/lib/studio/asset-type-shot.test.ts | 同上(tool 轨 `asset_kind:"tool"`) |
| apps/frontend/lib/ai/image-generator.test.ts | 同上+道具三态选择(upscale_mode 默认「自动」) |
| apps/frontend/components/panels/studio/image-workflow/storyboard-canonical-context.test.ts | 裁槽:纯色参考图 `it.each` 丢槽用例 |

### (b) 在白名单内但 hunk 全部无符号,共 3 件——按构造对调用图零影响

| 文件 | hunk 形态 | 为何零影响 |
| --- | --- | --- |
| apps/backend/comfyui/my_nodes/nodes/my_stage.py | 仅模块 docstring 文字(七环节→主线六环节+衍生资产分支表述) | 首个符号 Class MyStage 在 17 行起,docstring 在其上;纯注释性改动 |
| apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts | 仅文件头 doc 注释(同上拓扑表述+PRODUCTION_FLOW_EDGES 对照) | 纯注释性改动 |
| apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs | 文末新增顶层 `test("1128 浮层壳样式契约…")`(对 detail.js 源做 regex 断言) | 匿名回调不入符号;该 hunk 为纯新增测试,不改任何被引用符号 |

## 4. 白名单内已映射符号的 impact 逐条核险(17/17)

门输出:64 files / 87 symbols / affected processes 0。白名单 11 件中实改 9 件(stage-node.js、WORKFLOW_FULL_VIDEO_PIPELINE.md 干净未改),已映射符号 17 个,逐条 `impact --direction upstream`(MCP target_uid 精确定位;buildRemotionProductionNode 另经 CLI 新进程复核一致,LOW):

| 符号 | 文件 | risk | 处置 |
| --- | --- | --- | --- |
| buildRemotionProductionNode(唯一生产代码符号) | workflow-node-model-node-builders.ts | **LOW**(impacted 3,process StudioView) | 放行 |
| test_template_keeps_seven_stage_anchors | test_storyboard_template_contract.py | UNKNOWN(0 callers) | 文本复核:仅本文件 ✅ |
| _STAGE_BY_ID | 同上 | UNKNOWN(0 callers) | 文本复核:仅本文件 ✅ |
| _stages | 同上 | UNKNOWN(0 callers) | 文本复核:仅本文件 ✅ |
| test_template_wiring_matches_production_flow_edges | 同上 | UNKNOWN(0 callers) | 文本复核:仅本文件 ✅ |
| test_template_assets_node_hangs_below_script | 同上 | UNKNOWN(0 callers) | 文本复核:仅本文件 ✅ |
| OVERLAY_STYLES | detail.js | UNKNOWN(0 callers) | 文本复核:仅 detail.js 文件内自读(220 定义/300 消费;release/ 下为同源构建产物) ✅ |
| Property×7(assets/remotionProduction/script/scriptPlan/storyboard/storyboardTable/workbench) | workflow-node-model.test.ts | UNKNOWN(0 callers) | 宿主 STORYBOARD_TEMPLATE_STAGE_NODE_ID 文本复核:仅本测试文件 ✅ |
| Section×3(逐件目录/0_分镜/分镜工作流.json) | docs/comfyui-kb/工作流详解.md | UNKNOWN(0 callers) | markdown 文档节,无代码引用语义 ✅ |

**无 HIGH/CRITICAL**;16 个 UNKNOWN 均按仓规以文本检索落实到「文件内局部」,与 impact 0 callers 相互印证。放行条件(裁定第 2 条)满足。

## 5. 裁定与豁免(orchestrator,2026-11-28 escalate 往返原文要点)

- 裁定叁:**验证过的结构性豁免**,非裸豁免:壹(重排/扭曲代码过门)、贰(提交/收编他会话在制 diff)、裸 compare 口径全部否决。
- 第一轮索引刷新到此为止,不再试第二轮变体。
- 本门按「绿(带已记录豁免)」放行,继续后续门;两笔提交落地后重跑同命令并**追加记录**(预期仍因他会话 diff 红——记录即可,不追不修)。
- finding(severity=medium):detect-changes 对本树结构性 partial、已逐件归因验证(本文 §2–§4 即依据)。

## 6. 门输出原文(重建后复跑,2026-11-28)

```
  GitNexus Detect Changes (1.6.13-rc.96)
PARTIAL RESULT: changed-symbol or process mapping is incomplete. Do not read this as a clean pre-commit check.
No symbols mapped for changed source files: apps/backend/comfyui/my_nodes/nodes/my_stage.py, apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs, apps/build/scripts/vol10_verify_batch_1123.test.ts, apps/build/scripts/vol4_verify_batch_1122.test.ts, apps/build/scripts/vol5_verify_batch_1123.test.ts, apps/build/scripts/vol6_verify_batch_1123.test.ts, apps/build/scripts/vol7_verify_batch_1123.test.ts, apps/build/scripts/vol8_verify_batch_1123.test.ts, apps/build/scripts/vol9_verify_batch_1123.test.ts, apps/frontend/components/panels/studio/image-workflow/storyboard-canonical-context.test.ts, apps/frontend/electron/main/main.ts, apps/frontend/lib/ai/image-generator.test.ts, apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts, apps/frontend/lib/studio/asset-prompt-reroll.test.ts, apps/frontend/lib/studio/asset-type-shot.test.ts. Rebuild the index and inspect the diff; retry alone may not resolve missing or out-of-range symbols.

Changes: 64 files, 87 symbols
Affected processes: 0
Risk level: unknown
```

(完整 changed_symbols 清单 87 条以 MCP 结构化返回为准;CLI 格式器固定只列前 15 条。)

## 7. 待办(非本会话职权)

- [ ] 两笔提交落地后:重跑 `node .gitnexus/run.cjs detect-changes --scope all --repo .`,把输出追加到本档 §6 之后(预期:白名单 9 件脱 diff;他会话 12 件若仍未提交则继续红,记录不追)。
  - 2026-11-28 复查轮备注:重跑已做(见 §8);但索引盖章之后落地的两笔提交(`f8eaa7a32` AC8 布局回归收口、`a57bcc981` review 修复)**均不含白名单 11 件任一件**(`git show --stat` 逐笔 grep 实证),故「白名单 9 件脱 diff」的预期未成立——第一期白名单改动此刻仍在工作区未提交,§7 勾销条件未满足,留待提交落地后再核。

## 8. 复查轮(2026-11-28 同日,收尾修理工 dwfrun 第二轮:三关裁定全过)

> 触发:门命令再次判 partial/退出非零,orchestrator 按 §5 裁定派「验证过的结构性豁免」三关复查。本轮零代码改动、未碰白名单外任何文件;唯一写入为本档追加。

### 8.1 关① 索引新鲜 —— 过

- `python3 apps/build/scripts/gitnexus_freshness_check.py --strict`
  → `✅ GitNexus 索引新鲜(HEAD a57bcc98106a,embeddings 103851,建索引的工具 1.6.13-rc.96)`,EXIT=0。无需刷新(裁定:落后才刷,本轮未触发)。
- 旁证核实:MCP `staleness` 报 `behind 2 commits`(索引 lastCommit=16faaf3cd,indexedAt 2026-11-28T01:57Z)系 HEAD 指针簿记差异——`git show --stat` 实查 `f8eaa7a32`/`a57bcc981` 两笔均不含白名单 11 件,且裁定仲裁器(freshness 脚本)按**文件内容**判鲜过,01:57Z 增量刷新捕获的磁盘内容即当前内容,符号映射不受影响。

### 8.2 门命令重跑

- `node .gitnexus/run.cjs detect-changes --scope all --repo .` → **EXIT=1**;64 files / 87 symbols / affected processes 0 / risk unknown;unmapped 15 件(与本档 §6 记录一致;派单快照里的 16 件/77 symbols 为更早时点,`workflow-node-model.test.ts` 现已映射归位)。MCP 结构化返回 87 符号全量核对无误。

### 8.3 关② unmapped 15 件两分类 —— 过(diff 本轮全部实读复核)

- **12 件不在白名单 = 他会话在制 diff,不碰**(与 §3(a) 逐件一致,本轮 diff 摘句再证):vol4–vol10 ×7(`const maxShots = voiceLinesN >= 55 ? 27 : 24`,1126 裁定)、`main.ts`(`process.env.PYTHONDONTWRITEBYTECODE = '1'` 打包线)、`asset-prompt-reroll.test.ts`/`asset-type-shot.test.ts`(`extraParams: { asset_kind: … }` 断言)、`image-generator.test.ts`(`upscale_mode` 默认「自动」道具三态)、`storyboard-canonical-context.test.ts`(`it.each` 纯色参考图丢槽)。
- **3 件在白名单,hunk 全部无符号**(与 §3(b) 一致,本轮 diff 实读再证):`my_stage.py`(模块 docstring「七环节→主线六环节+衍生资产是剧本的分支」表述)、`storyboard-pipeline-comfy.ts`(文件头 doc 注释同表述)、`detail.test.mjs`(文末新增顶层 `test("1128 浮层壳样式契约…")`,9 行纯新增,匿名回调不入符号)。

### 8.4 关③ 白名单 17 符号 impact —— 过(零 HIGH/CRITICAL)

MCP `impact --direction upstream --summaryOnly`,target_uid 逐条精确定位(非重跑上轮记录):

| 符号(件数) | risk | 文本复核(本轮实跑) |
| --- | --- | --- |
| buildRemotionProductionNode | **LOW**(impacted 3;process StudioView;modules Studio/Campaigns) | —— |
| test_storyboard_template_contract.py 5 符号(test_template_keeps_seven_stage_anchors/_STAGE_BY_ID/_stages/test_template_wiring_matches_production_flow_edges/test_template_assets_node_hangs_below_script) | UNKNOWN(0 callers,epistemic exact) | 仓内 grep 仅命中本文件 |
| OVERLAY_STYLES(detail.js) | UNKNOWN(0 callers) | detail.js 自读 2 处 + `apps/release/build/` 两份同源装机产物 |
| Property×7(assets/remotionProduction/script/scriptPlan/storyboard/storyboardTable/workbench) | UNKNOWN(0 callers) | 实读 `workflow-node-model.test.ts:1420-1421`:为文件内局部常量 `STORYBOARD_TEMPLATE_STAGE_NODE_ID` 的键;该测试文件无任何源码引用(grep 排除 node_modules 后零命中) |
| Section×3(工作流详解.md) | UNKNOWN(0 callers) | markdown 文档节,无代码引用语义 |

### 8.5 三关结论

①新鲜 ✅ ②两分类 ✅ ③无 HIGH/CRITICAL ✅ ⇒ 按 2026-11-28 裁定,outOfScopeOnly=**true**:门此刻的退出 1 完全归因于 12 件他会话在制 diff + 3 件白名单内已验证无符号 hunk 的结构性豁免;白名单内唯一生产代码符号 buildRemotionProductionNode 为 LOW。不修、不碰、只留证。
