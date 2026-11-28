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

## 9. 第三轮复查(2026-11-28 晚,收官门卫:白名单缩为 3 件后的新时点,三关全过)

> 触发:门命令又判 partial/退出非零(派单时点:67 files / 134 symbols / unmapped 14 件)。本时点第一期 11 件白名单已随两笔提交落地,工作区剩余白名单 **3 件**:detail.js、stage-node.js、detail.test.mjs。本轮零代码改动;唯一写入为本档追加。

### 9.1 关① 索引新鲜 —— 过(经一次裁定命令增量刷新)

- `python3 apps/build/scripts/gitnexus_freshness_check.py --strict` 首轮 → EXIT=1:索引落后 10 文件(改 10,engine_manager.py、line_mode_server.py、test_line_mode_server.py、test_engine_orphan_watchdog.py、test_engine_stop_race.py 等——全部引擎管理线他会话在制件,mtime 实查均在 17:13–17:30,早于刷新、非竞态写入)。
- 按裁定命令原样增量刷新:`GITNEXUS_FTS_CJK_SEGMENTATION=bigram GITNEXUS_ATOMIC_INCREMENTAL=1 node .gitnexus/run.cjs analyze --embeddings 0 --index-only` → EXIT=0(实际约 6 分 39 秒,较上轮 322.8s 偏慢;parse-cache 于 18:52–18:58 有实质写入)。
- 收尾瞬间复查一次仍报旧态——撞 meta.json 写入收尾窗口(该文件 18:58:58 才落盘);实查 checkoutSlot 的 fileHashes:engine_manager.py / test_engine_orphan_watchdog.py / stage-node.js / detail.js 四件 **in-index=True 且与磁盘 sha256 全 match**。
- settled 后复跑 `--strict` → `✅ GitNexus 索引新鲜(HEAD fae86c86480e,embeddings 103935,建索引的工具 1.6.13-rc.96)`,EXIT=0。以此为准。
- 旁证:MCP impact 返回的 `staleness.behind 8 commits(lastCommit a57bcc981)` 与 meta.json 实载 lastCommit=fae86c864 不一致,系 §8.1 同款 HEAD 指针簿记差异;impact 能按 target_uid 解析本轮新增符号(clearWidgetWidthLatch 等,旧索引无此符号)即证明查询读的是刷新后索引。

### 9.2 门命令重跑(刷新后)

- `node .gitnexus/run.cjs detect-changes --scope all --repo .` → **EXIT=1**;67 files / **155 symbols** / affected processes 0 / risk unknown;unmapped **14 → 12**。
- 脱离 unmapped 的两件:`test_engine_orphan_watchdog.py`、`test_engine_win_process_enum.py` ——索引落后型(上轮 workflow-node-model.test.ts 同机理):引擎管理线新增测试函数/类(_FakeKernel32、test_windows_* 等)刷新后符号归位。
- MCP 结构化返回核对:155 符号全量一致(CLI 格式器固定只列前 15);partial:true;affected_processes 0。

### 9.3 关② unmapped 12 件两分类 —— 过(diff 本轮逐件实读)

- **12 件全部不在白名单 3 件内 = 他会话在制 diff,不碰**(与 §3(a)/§8.3 同款,本轮 diff 摘句再证):
  - vol4–vol10 ×7:`const maxShots = voiceLinesN >= 55 ? 27 : 24`(1126 裁定;vol5–vol10 逐件 grep maxShots 各 2 处命中,与 vol4 同款);
  - `main.ts`:打包线 `process.env.PYTHONDONTWRITEBYTECODE = '1'`(签名 Mac 包防 pyc);
  - `asset-prompt-reroll.test.ts` / `asset-type-shot.test.ts`:extraParams 断言加 `asset_kind`(tool 轨 `"tool"`);
  - `image-generator.test.ts`:道具三态选择 `it.each`(localImageUpscaleMode 默认「自动」);
  - `storyboard-canonical-context.test.ts`:纯色参考图丢槽 `it.each` 用例。
- **白名单 3 件全部映射成功,无一在 unmapped**(优于派单预期):
  - stage-node.js ×3:Function clearWidgetWidthLatch(新增)/ mountDomBody / renderDomBody(各加入一行清锁存调用);
  - detail.js ×10:Const bridgeConfigPromise、Function bridgeConfig、Property bridgeUrl/bridgeToken、Function invalidateBridgeConfig、Function bridgePost(含嵌套 doFetch)、Function readableBridgeError、Function submitBridgeAction、Function onRootClick(N1 桥现取+N2 单源分派改动全落在符号区间);
  - detail.test.mjs ×5:Function fnBody、Const DETAIL_SRC、Property chapter/payload/projectId ——派单预期其为「无符号测试 hunk」,实际新增 hunk 内含模块顶层声明(`function fnBody`、`const DETAIL_SRC`),tree-sitter 符号化成功,连 unmapped 都不构成;其余 `test()` 匿名回调部分随符号区间重叠一并覆盖。

### 9.4 关③ 白名单符号 impact —— 过(零 HIGH/CRITICAL)

MCP `impact --direction upstream --summaryOnly`,target_uid 逐条精确定位(9 个函数符号实跑):

| 符号 | risk | impacted | 文本复核(本轮实跑) |
| --- | --- | --- | --- |
| clearWidgetWidthLatch(stage-node.js) | **LOW**(epistemic exact) | 5(d1=2) | —— |
| mountDomBody | **LOW**(exact) | 1 | —— |
| renderDomBody | **LOW**(exact) | 3 | —— |
| bridgeConfig(detail.js) | **LOW**(exact) | 5(d1=2) | —— |
| bridgePost | **LOW**(exact) | 3 | —— |
| readableBridgeError | **LOW**(exact) | 3 | —— |
| submitBridgeAction | **LOW**(exact) | 2 | —— |
| invalidateBridgeConfig | **LOW**(exact) | 4 | —— |
| onRootClick | **UNKNOWN**(0 callers,riskNote 在案) | 0 | grep 仓内:仅 detail.js 本文件(503 定义/568 addEventListener 挂载)+ detail.test.mjs:401 测试正则断言 + `apps/release/build/` 两份同源装机产物(win-x64/mac-arm64,§4 OVERLAY_STYLES 同款)——文件内局部 ✅ |

其余映射符号为函数体内局部结构,文本检索落实(未单独跑 impact,理由:嵌套/Property/Const 非独立调用面):
- detail.js 的 bridgeConfigPromise / doFetch / bridgeUrl / bridgeToken:grep 仅 detail.js(320/329/330/338/343/345/354/385 行)+ detail.test.mjs:383 断言;
- detail.test.mjs 的 fnBody / DETAIL_SRC / Property×3:grep 仅本测试文件。

### 9.5 三关结论

①新鲜 ✅(刷新后 EXIT=0)②unmapped 12 件全为白名单外他会话在制 ✅ ③白名单 9 函数 8 LOW + 1 UNKNOWN 已文本落实、局部符号文本落实,零 HIGH/CRITICAL ✅ ⇒ 按 2026-11-28 裁定,outOfScopeOnly=**true**:门此刻退出 1 完全归因于 12 件他会话在制 diff;白名单 3 件全部符号映射成功且核险通过。不修、不碰、只留证。

## 10. 第四轮复查(2026-11-28 19:12–19:18,收官门卫:白名单 3 件时点,三关全过)

> 触发:门命令又判 partial/退出非零(派单快照:68 files / 155 symbols / unmapped 12 件)。白名单仍为 3 件:detail.js、stage-node.js、detail.test.mjs。本轮零产品代码改动、未碰白名单外任何文件;唯一写入为本档追加。
> 派单预期与实测有一处出入(方向利于放行,见 §10.3 末):预期 detail.test.mjs 为「无符号测试 hunk」(应列 unmapped),实测它不在 unmapped——该 hunk 内含模块顶层声明被符号化,文件整体判为已映射。

### 10.1 关① 索引新鲜 —— 过(未触发刷新)

- `python3 apps/build/scripts/gitnexus_freshness_check.py --strict` 19:12:08 → `✅ GitNexus 索引新鲜(HEAD fae86c86480e,embeddings 103935,建索引的工具 1.6.13-rc.96)`,EXIT=0;收尾 19:17:54 复跑同文同码 EXIT=0。两次均新鲜,按裁定不刷新。
- 索引真身实读(`.gitnexus/store.json` 的 checkoutSlot → `~/.gitnexus/stores/MYStudio-0c5b22d24bae/checkouts/MYStudio-0c5b22d24bae/meta.json`,mtime 18:58:58):lastCommit=fae86c864(=HEAD)、indexedAt=2026-11-28T10:58:57Z、cliVersion=1.6.13-rc.96、cjkSegmentation=bigram、incrementalInProgress=None、fileHashes 6831 件。白名单 3 件 + unmapped 12 件共 15 件逐一重算 sha256,与 fileHashes **15/15 MATCH**。
- MCP 各工具返回的 `staleness`(behind 8,lastCommit a57bcc981,indexedAt 06:48:30Z)与 meta.json 不符,系 §8.1/§9.1 同款指针簿记滞后。查询读的是刷新后索引,两条实证:(a) `bridgeConfig`/`bridgePost`/`readableBridgeError`/`invalidateBridgeConfig`/`clearWidgetWidthLatch`/`fnBody`/`DETAIL_SRC` 在 HEAD 版本(`git show HEAD:<file> | grep -c`)均为 0 处、工作区才有,impact 按 target_uid 全部解析成功;(b) 索引行号(0 起)+1 与磁盘现行行号逐点吻合(stage-node.js 378/385/676;detail.js 320/322/343/345/346/362/379/503;detail.test.mjs 359/371/408)。

### 10.2 门命令重跑

- `node .gitnexus/run.cjs detect-changes --scope all --repo .` 19:12:19 → **EXIT=1**;19:17:55 复跑 → **EXIT=1**,输出逐字相同:68 files / 155 symbols / affected processes 0 / risk unknown / unmapped 12 件(与派单快照、§9.3 逐件一致)。白名单 3 件 sha256 前后不变(899fd4e1… / 0ab1830d… / 1fffeecc…),HEAD 不变(fae86c864)。
- MCP 结构化返回(与 CLI 并行实跑):changed_count 155、changed_files 68、affected_count 0、partial:true、无 truncated;白名单符号 18 个 = stage-node.js ×3 + detail.js ×10 + detail.test.mjs ×5(与 §9.3 同)。
- 对账:68 = `git diff HEAD --name-only | wc -l`(已跟踪改动路径全量,含 2 件删除:docs/comfyui-kb/错题集/作图错题集.md、docs/prompts/Qwen-Image-2.1/12-毁风格词错题集.md)。较 §9.2 的 67 多 1 件 = **本档自身**:§9 追加 55 行于 19:02:02 落盘,晚于 §9 的门命令;本档上次提交为 3b8cdc5bb(15:27:17,148 行),`.trellis/` 点目录不入索引,零符号。即 §9 门命令之后**无任何源码文件新增改动**。
- 盲区留证:未跟踪新文件 16 件(`git ls-files --others --exclude-standard`)不在 `git diff` 内,detect-changes 不覆盖;16 件全部白名单外(文件名含 qi21_upscale 的 12 件、local-image-upscale 2 件、mac-development-signing.mjs、smoke-focus.test.mjs)。

### 10.3 关② unmapped 12 件两分类 —— 过(12 件 diff 本轮逐件实读)

工具判据复读(`/opt/homebrew/lib/node_modules/gitnexus/dist/mcp/local/local-backend.js:5328-5362`):某路径只要有 ≥1 个索引符号与 ≥1 个 hunk 重叠即入 `mappedPaths`;`unmappedFiles` = 不在其中的源码改动文件——**按文件裁决**。故「已映射」文件内仍可能夹带符号区间外的 hunk,白名单 3 件的每个 hunk 本轮逐个人工对账(见下 (b))。

**(a) 12 件全部不在白名单 3 件内 = 他会话在制 diff,不碰:**

| 文件(mtime) | hunk(新侧行) | diff 摘句 / 形态 | 索引实况(cypher) |
| --- | --- | --- | --- |
| vol4_verify_batch_1122.test.ts(10:24:53) | +50–52、54 | 顶层 `for (const ch of CHAPTERS)` 体内 `const maxShots = voiceLinesN >= 55 ? 27 : 24;`(注释自述 1126 裁定) | 有 10 符号(0 起 12–24),hunk 在其后 |
| vol5–vol10_verify_batch_1123.test.ts ×7(10:24:53) | +46–48、50 | 同上,逐件同文 | 各 10 符号(0 起 8–20),hunk 在其后 |
| electron/main/main.ts(09:49:38) | +105–109 | 顶层 `if (app.isPackaged && process.platform === 'darwin') { process.env.PYTHONDONTWRITEBYTECODE = '1' }`(签名 Mac 包防 pyc) | 118 符号,首个在 0 起 113,hunk 在全部符号之前 |
| storyboard-canonical-context.test.ts(11:46:49) | +151–161 | `describe("cropSlotReferenceToSinglePose")` 匿名回调内 `it.each`「纯色参考图 … 丢槽」 | 34 符号;hunk ±15 行窗口内零符号(cypher 返回空) |
| image-generator.test.ts(11:52:10) | +814–829 | `describe` 匿名回调内 `it.each([undefined,"自动","开启","关闭"])("道具请求保留三态选择 …")`(`localImageUpscaleMode`/`upscale_mode`/`asset_kind`) | 77 符号;窗口内零符号 |
| asset-prompt-reroll.test.ts(11:48:36) | 62、76、92 三处单行替换 | `extraParams: { asset_kind: "role", … }` 断言 | 10 符号(0 起 20–47),hunk 在其后 |
| asset-type-shot.test.ts(11:48:30) | 238/267/277/283/347 五处单行替换 + 512(文件末补换行) | `asset_kind: "role"/"tool"` 断言 | 20 符号;两处窗口内零符号 |

12 件全部在索引且有符号、哈希与磁盘一致 ⇒ 与 §2 定谳同款**形态型** unmapped(hunk 落在顶层语句/匿名回调),非索引缺口。属主线索:12 件 mtime(09:49–11:52)均早于白名单 3 件(16:08–16:09);main.ts 打包线对应归档任务 `11-28-mac-development-signing`(档内提及 PYTHONDONTWRITEBYTECODE,同线在制件 build-mac.sh / install-and-smoke.mjs / mac-development-signing.mjs 亦未提交);vol4_verify_batch 在多个归档任务档有提及。**未寻获属主任务档的如实记**:关键词 `maxShots`、`localImageUpscaleMode` 在现行与归档全部任务档零命中——vol 线 maxShots 改动与本地超分/asset_kind 测试线的任务档未能定位。此缺口不改变分类(不在白名单即不碰),分类依据是路径、diff 内容与 mtime。

**(b) 白名单内 unmapped:0 件。**3 件 hunk 逐个人工对账(索引行号为 0 起,下列为磁盘 1 起行号):

- stage-node.js(+14,3 hunk):+373–384 → `clearWidgetWidthLatch`(378–383;373–377 为其 doc 注释);+401 → `mountDomBody`(385–411);+679 → `renderDomBody`(676–690)。三 hunk 全在符号区间内。
- detail.js(+68/−9,5 hunk):+314–366(− 旧 314–318)→ `bridgeConfigPromise`(320)、`bridgeConfig`(322–339;`bridgeUrl` 325、`bridgeToken` 326)、`invalidateBridgeConfig`(343)、`bridgePost`(345–358;`doFetch` 346–351)、`readableBridgeError`(362–366),hunk 内其余行仅为注释/空行;+383–385 → `submitBridgeAction`(379–404);+396–399、+402 → `submitBridgeAction`;+519–524、+526(525 为未改动的上下文行)→ `onRootClick`(503–545)。五 hunk 全在符号区间内。
  - 删除符号盲区:首个 hunk 删掉了模块私有 `const BRIDGE_URL`(旧 316–318),被删符号不会出现在 changed_symbols。文本落实:detail.js 内已无裸引用(仅 319 行注释、325 行 `window.MY_BRIDGE_URL || window.MANYING_BRIDGE_URL` 全局);detail.js 的 9 个 export 全部在 hunk 之外且 BRIDGE_URL 从未导出;引用 detail.js 的只有 stage-node.js:15(`openDetail`)与 detail.test.mjs:37(7 个纯函数),均不引 BRIDGE_URL;my_nodes 内其余 `BRIDGE_URL` 命中属 bridge-action.js:2 导出、theme.js:84、sidebar.js 各自的常量。
  - 新增下游依赖:`fetch("/my_bridge/config")` 的路由提供方为 `apps/backend/comfyui/my_nodes/bridge_settings_server.py:40`(已跟踪、工作区干净),白名单改动不依赖白名单外的未提交代码。
- detail.test.mjs(+79,1 hunk +355–433):`fnBody`(359–369)、`DETAIL_SRC`(371)、Property×3 chapter/payload/projectId(408 行 `const ctx = { projectId: "p1", chapter: "chapter-001", payload: {} };`)。hunk 其余部分 = 四个顶层 `test("1128 …", () => {…})` 匿名回调,即派单所说的「无符号测试 hunk」——因同一 hunk 内含两个模块顶层声明被符号化,文件整体判为已映射,故不列 unmapped。回调只调用本文件 `fnBody` 与未改动的导出函数 `resolveDetailRequest`,并读源码文本,对调用图零影响。
- 3 件暂存区均为空(`git diff --cached --stat` 无输出),改动全在工作区对 HEAD。

### 10.4 关③ 白名单符号 impact —— 过(18/18 本轮实跑,零 HIGH/CRITICAL)

MCP `impact --direction upstream --summaryOnly`,target_uid 逐条精确定位;18 条 epistemic 均为 exact、affected_processes 均为空:10 LOW + 8 UNKNOWN(0 callers,带 riskNote)。

| 符号 | risk | impacted | d=1 调用方 / UNKNOWN 的文本落实 |
| --- | --- | --- | --- |
| clearWidgetWidthLatch | **LOW** | 5(d1=2,d2=3) | renderDomBody、mountDomBody |
| mountDomBody | **LOW** | 1 | beforeRegisterNodeDef |
| renderDomBody | **LOW** | 3 | stage-node.js 模块级、beforeRegisterNodeDef、setup |
| bridgeConfig | **LOW** | 5(d1=2,d2=3) | submitBridgeAction、doFetch |
| invalidateBridgeConfig | **LOW** | 4(d1=1,d2=1,d3=2) | bridgePost |
| bridgePost | **LOW** | 3(d1=1,d2=2) | submitBridgeAction |
| doFetch | **LOW** | 4(d1=1,d2=1,d3=2) | bridgePost |
| readableBridgeError | **LOW** | 3(d1=1,d2=2) | submitBridgeAction |
| submitBridgeAction | **LOW** | 2(d1=2) | onRootChange、onRootClick |
| bridgeConfigPromise(Const) | UNKNOWN | 0 | 仓内 grep 5 处全在 detail.js(320/329/330/338/343)✅ |
| bridgeUrl(Property) | UNKNOWN | 0 | bridgeConfig 内对象字面量键(325/333),仅 383 行 `submitBridgeAction` 解构消费 ✅ |
| bridgeToken(Property) | UNKNOWN | 0 | 同上(326/334),仅 347 行 `doFetch` 解构消费 ✅ |
| onRootClick | UNKNOWN | 0 | detail.js 503 定义 / 568 `root.addEventListener("click", onRootClick)`(值注册,非 CALLS 边)+ detail.test.mjs 398/401 文本断言 + `apps/release/build/` 两份装机产物(win-x64、mac-arm64 的 detail.js 各 2 处;`.gitignore:19 release/` 忽略的旧构建物)✅ |
| fnBody | UNKNOWN | 0 | 仅 detail.test.mjs(6 处)✅ |
| DETAIL_SRC | UNKNOWN | 0 | 仅 detail.test.mjs(14 处)✅ |
| chapter / payload / projectId(Property ×3) | UNKNOWN | 0 | detail.test.mjs:408 `ctx` 对象字面量键,409 行展开、415–416 行断言,测试内局部 ✅ |

调用方闭包另以 cypher 复核(11 个函数符号的 CALLS 上游 1–3 跳):39 行,调用方文件全部落在 stage-node.js / detail.js / detail.test.mjs 三件之内,波及面不出生白名单。

### 10.5 三关结论

①新鲜 ✅(19:12 与 19:17 两次 EXIT=0,未刷新)②unmapped 12 件全为白名单外他会话在制、白名单 3 件 hunk 逐个对账无遗漏 ✅ ③白名单 18 符号 10 LOW + 8 UNKNOWN 已文本落实,零 HIGH/CRITICAL ✅ ⇒ 按 2026-11-28 裁定,outOfScopeOnly=**true**:门此刻退出 1 完全归因于 12 件他会话在制 diff;白名单 3 件全部符号映射成功且核险通过。不修、不碰、只留证。

### 10.6 留证附注(非本会话职权,供提交步参考)

- **暂存区已有他会话暂存件**:`git diff --cached --name-only` 现为 `.trellis/workspace/xinzhuzi/index.md`、`.trellis/workspace/xinzhuzi/journal-3.md` 两件(mtime 18:24)。提交白名单 3 件时,裸 `git commit` 会带走这两件,`git add -A`/`git add .` 会收编白名单外 65 件已跟踪改动与 16 件未跟踪文件——均触裁定贰。须按路径精确提交(如 `git commit -- <3 件路径>`),提交后以 `git show --stat` 核对仅 3 件。
- detect-changes 不覆盖 16 件未跟踪新文件(全在白名单外);§5 的 finding(severity=medium,本树结构性 partial)维持。

## 11. test:all 收官门(2026-11-28 19:24–19:30,收官门卫:白名单 3 件时点,失败全出白名单外)

> 触发:orchestrator 报 test:all 未过(19:22 那轮:focused-tests `1 failed | 30 passed`)。白名单 3 件同 §10。本轮零代码改动、未代修任何失败、未碰白名单外任何文件;唯一写入为本档追加。落档位置依 implement.md 执行收尾记录的指针(detect-changes 与 test:all 两门归因同记本档)。

### 11.1 门结构与具名命令实跑

- 门的定义:`apps/package.json` `test:all = node ./build/scripts/run-quality-gate.mjs`,九阶段串行、**首败即停**(`apps/build/scripts/run-quality-gate.mjs:147` `if (status === "failed") break;`),报告落 `apps/output/automation/quality-gate-report.json`。本任务口径(implement.md 5.4、prd.md:236):`cd apps && npm run test:all -- --skip-release`——不带 `--skip-release` 会连带 `build:mac`/`smoke:desktop` 打包并覆盖安装(implement.md:226),本轮未跑这两阶段。
- 具名命令实跑:`cd apps && npm run test:all -- --skip-release` 19:24:25–19:24:43 → **EXIT=1**。只有第一阶段 `focused-tests` 执行:`Test Files 1 failed | 30 passed (31)`、`Tests 1 failed | 326 passed (327)`;quality-gate-report.json ok=false、仅记 1 个阶段(后 6 阶段因首败未执行)。派单那轮的报告(11:22:49Z,本轮回跑前实读)同为 releaseSkipped=true、仅 focused-tests 一阶段。
- 为看清被掩蔽的阶段,另把第 2–7 阶段的**原命令逐条单跑**(不停在首败)。这是单阶段补跑,不等于 test:all,分列于 §11.3。

### 11.2 门实跑观测到的失败(1 件)—— 白名单外

| # | 失败 | 归因证据 |
| --- | --- | --- |
| F1 | `frontend/config/build-scripts.test.ts > desktop build scripts > runs desktop and workflow automation in background without accessibility focus control`:`expect(focusHelper).toContain('spawnSync("/usr/bin/lsappinfo", ["front"]')`(build-scripts.test.ts:1265) | `focusHelper = readBuildFile("build/smoke/smoke-focus.mjs")`(build-scripts.test.ts:1220),读的是工作区源文件。`apps/build/smoke/smoke-focus.mjs` 为他会话在制(` M`,mtime 2026-11-28 12:18:17;上次提交 c4071af2e 2026-08-14):diff 把 `spawnSync("/usr/bin/lsappinfo", ["front"]` 改成可注入的 `run("/usr/bin/lsappinfo", ["front"]` 并加 win32 分支;HEAD 版含该字面 1 处、工作区 0 处。测试文件自身干净(mtime 2026-11-23 08:28:16,无工作区改动)。同线未跟踪新件 `apps/build/smoke/smoke-focus.test.mjs`(`??`,mtime 12:18:09)。 |

即派单所称「build-scripts.test.ts 对 smoke-focus.mjs 的字面断言」:实现在制改动先行、字面断言未随动。不碰、不代修。

### 11.3 被首败掩蔽的第 2–7 阶段:原命令逐条单跑(19:25:07–19:29:23)

| 阶段 | 命令(cwd=apps/) | 结果 |
| --- | --- | --- |
| typecheck | `npm run typecheck` | EXIT=0 |
| lint | `npm run lint` | EXIT=0(但不覆盖白名单 3 件,见 §11.4) |
| python-tests | `npm run test:py -- --json` | **EXIT=1**:engines 1257 passed/2 skipped、my_nodes 994 passed/1 skipped、chapter_video 238 passed/2 deselected、build_scripts 109 passed;**backend_unittest FAILED(failures=1, errors=4, skipped=3;Ran 607)**;trellis 域被 fail-fast 挡下 |
| hygiene | `npm run hygiene` | **EXIT=1**:子件 7,RED 2(scripts-hygiene、file-size),其余 5 过 |
| test | `npm run test`(pretest pytest 2 passed + vitest 全量) | **EXIT=1**:`Test Files 1 failed | 999 passed | 13 skipped (1013)`;`Tests 1 failed | 9798 passed | 36 skipped (9835)`;唯一失败即 F1 |
| smoke:aitoearn-upgrade | `npm run smoke:aitoearn-upgrade` | EXIT=0(passed: true,failedCases: []) |
| build:mac / smoke:desktop | —— | 未跑(--skip-release) |
| (补)python-tests 的 trellis 域 | `npm run test:py -- --domain trellis` | EXIT=0(22 passed) |

逐件归因:

| # | 失败 | 归因证据 |
| --- | --- | --- |
| F2 | backend_unittest:`test_image_gen_server.ImageGenerateRouteTests.test_upscale_intent_and_asset_kind_are_forwarded` ×4 subTest(mode=None/自动/开启/关闭,`KeyError: 'upscale_mode'`,test_image_gen_server.py:374)+ `test_invalid_upscale_mode_returns_bad_request`(`500 != 400`,:381) | 两个用例在 HEAD 版不存在(`git show HEAD:apps/backend/tests/test_image_gen_server.py` 中两用例名与 `upscale_mode` 均 0 处),系该测试文件未提交 diff 新增(` M`,mtime 17:22:17);被测实现 `apps/backend/image_gen/server.py`(` M`,mtime 18:01:17)、`apps/backend/image_gen/pipeline.py`(` M`,mtime 11:47:54)同为他会话在制——qi21 超分/asset_kind 线,测试与实现均在飞。 |
| F3 | hygiene › scripts-hygiene:命中 `mistake_notebook_consolidate_1126.py`(pattern `MMDD`) | `apps/build/scripts/mistake_notebook_consolidate_1126.py` 已跟踪且干净(mtime 2026-11-26 18:03:11)——**HEAD 既有旧债**,非工作区改动所致;门自身脚本与豁免清单(scripts_hygiene.py、scripts-hygiene-exemptions.json、hygiene_gate.py)均干净。 |
| F4 | hygiene › file-size HARD ×2 | (a)`apps/backend/comfyui/my_nodes/line_mode_server.py` 997 行 > 登记封顶 984(file-size-gate-exemptions.json caps;HEAD 版 984 行=封顶)——他会话未提交 diff 多出 13 行(` M`,mtime 17:25:52,引擎管理线)所致;(b)`apps/frontend/components/panels/studio/VisualContinuityReviewPanel.tsx` 834 行 ≥ HARD 线 800(file_size_gate.py:19),非豁免件,HEAD 版同为 834 行(759ab6c3e,2026-11-26)——**HEAD 既有旧债**。门自身脚本与豁免清单(file_size_gate.py、file-size-gate-exemptions.json)均干净。 |

整份 hygiene 日志中白名单 3 件零出现。

### 11.4 白名单 3 件自身的核验

- `cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs`(implement.md 3.4 口径)→ tests 25 / pass 25 / fail 0,EXIT=0(Node v26.13.0),含本轮新增的 1128 N1×2/N2/B4 四例。
- vitest 全量(test 阶段)内:`backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs (25 tests)` ✓;加载 stage-node.js 的 `frontend/lib/comfyui/comfy/comfy-action-origin.test.ts (15 tests)` ✓。
- python-tests my_nodes 域(含引用 stage-node.js 的 test_storyboard_template_contract.py)994 passed ✓。
- **lint 不覆盖白名单**:对 3 件显式跑 eslint,均报 `File ignored because of a matching ignore pattern`;lint 阶段的 EXIT=0 不构成对白名单的核验。另以 `node --check` 单件补核 3 件语法,均 EXIT=0(非门内检查,如实分列)。typecheck 同理不覆盖 backend 下的 .js。
- 白名单 3 件 sha256 自 §10 起未变(899fd4e1… / 0ab1830d… / 1fffeecc…)。

### 11.5 结论

门实跑观测失败 1 件 + 掩蔽阶段单跑失败 3 件(F2、F3、F4),**4 件全部出在本轮 3 件白名单之外**,白名单内零失败 ⇒ outOfScopeOnly=**true**,留证放行,不代修、不碰。按性质分两类:他会话在制 diff 所致 = F1、F2、F4(a);HEAD 既有旧债(与任何工作区改动无关)= F3、F4(b)。

如实附注:

- test:all 此刻**不可能靠白名单内工作转绿**:F3、F4(b) 在 HEAD 上即红,F1、F2、F4(a) 取决于他会话在制件;implement.md 5.4 的「exit 0」在本时点不可达,只能按带记录豁免放行。
- 门是首败即停:具名门本轮只执行了第一阶段;第 2–7 阶段的结论来自原命令逐条单跑,不是 test:all 的运行结果;release 两阶段未跑。
- F1、F2、F4(a) 的属主任务档未明确寻获(`smoke-focus` 仅在归档任务 11-28-ip-ma-cnb-git-repo 的预检档里有 1 处「打包链(他链)」提及;qi21 超分线同 §10.3 未寻获)。归因依据是路径、diff、HEAD 对照与 mtime。
- 暂存区仍有他会话暂存件 2 件(同 §10.6),提交白名单 3 件须按路径精确提交。
- 完整日志在本机临时位 `/tmp/mystudio-testall-gate.aagVGx/`(易失,重启即丢);本节所引命令、退出码、汇总行与失败摘录均为其原文。
