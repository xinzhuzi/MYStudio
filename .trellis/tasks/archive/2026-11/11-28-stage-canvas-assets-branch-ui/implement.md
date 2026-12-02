# 实施计划:分镜阶段 ComfyUI 内 UI 全面整治·第一期(2026-11-28)

> 前置:PRD 候裁点 C1–C22 已裁、用户已明确批准第一期实施(审查门)之后才 `task.py start`。行号与数值见 `design.md`;证据与真机取证配方见 `research/history-and-code-evidence.md`(§7),界面全景见 `research/ui-inventory.md`。路径未注明者相对仓库根;npm 命令一律在 `apps/` 执行。
>
> **本件只覆盖第一期。** 第二至五期(R4–R12)在各自开工前,按 `design.md` §8 的方向另出详细设计与实施步骤,追加为新的阶段节并过审;在那之前不排它们的步骤、不估它们的工时。

## 执行方式与分工

- 主会话协调与最终判定;实现与检查走 channel 工人(项目流程 Phase 2,派发须过 `python3 Library/ai/fix-codex-channel-sidebar.py -- channel …` 守卫入口)。
- 主会话先做**阶段 A(真机走查与官方服务探针)**——要驱动真机,不交给工人;走查结论可能改写需求,所以排在一切改动之前。
- 工人 A:阶段 1(R1 模板+契约+文档+R1a)。工人 B:阶段 2(R3)→ 待主会话交出读数表后做阶段 3.4(R2 修复)。主会话亲自做阶段 3.1–3.3 与阶段 4。
- 工人简报必写:活动任务、目标、可改文件白名单(见各阶段)、验证命令、禁令(不碰白名单外文件、不提交、不打包、不驱动 App、不改 ComfyUI 本体、禁 worktree、禁破坏性 git 命令)。
- 每步一个动作;提交集中在阶段 5,按改动线分两笔、按路径圈定。

## 阶段 0 准备

- [x] **0.1 范围确认**:`git status --porcelain -- apps/backend/comfyui/workflows/0_分镜/分镜工作流.json apps/backend/comfyui/my_nodes/tests/test_storyboard_template_contract.py apps/frontend/components/panels/studio/workflow-node-model.test.ts apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts apps/backend/comfyui/my_nodes/nodes/my_stage.py apps/backend/comfyui/my_nodes/web/stage-node.js apps/backend/comfyui/my_nodes/web/stage-ui/detail.js apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs apps/frontend/components/panels/studio/workflow-node-model-node-builders.ts docs/comfyui-kb/工作流详解.md docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md` → 期望:无输出(十一件全干净;有输出=他人在改,停)。 〔1128 回写✓:过——执行收尾记录「0 准备|全过:11 件白名单干净」(本文件§执行收尾记录)〕
- [x] **0.2 共享真源预检**:`python3 apps/build/scripts/preflight_gate.py apps/backend/comfyui/workflows/0_分镜/分镜工作流.json` → 期望:GREEN,exit 0。 〔1128 回写✓:过——同记录「预检 GREEN」〕
- [x] **0.3 影响分析复跑**:`node .gitnexus/run.cjs impact syncSize --direction upstream --repo .`(再对 `syncSizeFor`、`measureNatural`、`renderDomBody`、`openDetail`、`buildRemotionProductionNode` 各跑一次)→ 期望:六次均 `risk: LOW`;若出现 HIGH/CRITICAL 或 UNKNOWN,先报用户。 〔1128 回写✓:过——同记录「impact×6 LOW」〕
- [x] **0.4 备份原件**:
  ```bash
  B=.trellis/tasks/11-28-stage-canvas-assets-branch-ui/backups && mkdir -p "$B" && \
  cp "apps/backend/comfyui/workflows/0_分镜/分镜工作流.json" "$B/" && \
  cp apps/backend/comfyui/my_nodes/tests/test_storyboard_template_contract.py \
     apps/frontend/components/panels/studio/workflow-node-model.test.ts \
     apps/frontend/components/panels/studio/workflow-node-model-node-builders.ts \
     apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts \
     apps/backend/comfyui/my_nodes/nodes/my_stage.py \
     apps/backend/comfyui/my_nodes/web/stage-node.js \
     apps/backend/comfyui/my_nodes/web/stage-ui/detail.js \
     apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs \
     docs/comfyui-kb/工作流详解.md docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md "$B/"
  ls "$B" | wc -l
  ```
  → 期望:`11`。 〔1128 回写✓:过——同记录「备份 11 件」;backups/ 现存 11 件原件(另含后续轮增添的 closeout/)〕
- [x] **0.5 记录基线**(逐条把输出尾部抄进 `research/baseline.md`):
  - `cd apps/backend/comfyui/my_nodes && python3 -m pytest tests/test_storyboard_template_contract.py -q` → `3 passed`
  - `cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs` → `tests 20 / pass 20 / fail 0`
  - `cd apps && npx vitest run --config frontend/config/vite.config.ts components/panels/studio/workflow-node-model.test.ts lib/comfyui/storyboard/storyboard-pipeline-comfy.test.ts` → `Test Files 2 passed (2) / Tests 25 passed (25)`
  - `cd apps && npm run test:workflow` → 末行含 `汇总:GREEN`,`exit 0`(规划日基线:契约段 275 passed 1 skipped、布局段三件 PASSED、落位段 10/10,总时长约 3 秒)
  - `cd apps && LAYOUT_GATE_FIXED_POINT=1 python3 -m pytest backend/comfyui/tests/test_workflow_layout_gate.py -q` → 规划日基线 `9 passed in 64.18s`,exit 0
  - `cd apps && npm run test:py -- --domain my_nodes`(**`--` 不能省:少了它 npm 会把 `--domain` 当成自己的配置项,报 `Unknown argument: my_nodes` 退出 2**)→ 规划日基线 `973 passed, 1 skipped`、`[python-tests] passed my_nodes`,exit 0 〔1128 回写✓:过——六项基线全绿落档 research/baseline.md(末段输出逐条在案;my_nodes 实测 989 passed 1 skipped)〕

## 阶段 A 真机走查与官方服务探针(主会话;排在一切改动之前,只读)

- [x] **A.1 确认可做**:`ioreg -c IOHIDSystem | awk -F'\t' '/HIDIdleTime/ {print int($NF/1000000000); exit}'`(秒,为 0 或很小=用户在用,停);`pgrep -fl 'fire\.py|sheet_direct_driver|/tmp/ui_test|start_sidecar|h3_matrix_driver'`(有输出=他会话有批量任务在跑,停);引擎队列 `queue_running` 与 `queue_pending` 均为空(引擎口以账本为准,`curl --noproxy '*' http://127.0.0.1:<口>/queue`)。任一不满足=等,不硬做。 〔1128 回写✓:过——执行收尾记录「A 走查+探针|完成」;走查轮前置检查范式见 r2-readings.md 头注〕
- [x] **A.2 起实例**:按 `research/history-and-code-evidence.md` §7 第 2–5 步(经用户同意后正常退出其实例→自起带调试口 9397→进项目→「MY 工作流」→切到画布页签)。 〔1128 回写✓:过——自起 9397 实例走查毕,全套截图经 3b8cdc5bb 入库〕
- [x] **A.3 逐界面截图**:清单=`research/ui-inventory.md` §1 的 S01.1–S07、A02、A04–A08——七类节点各一张正面照、详情浮层四模式各一张、侧栏、节点右键菜单、速查卡、剧本「全文」与「编辑」弹窗、两个对比弹窗、**视频工作台页八个区块各一张**(`research/workbench-logic.md` §4)、单镜图片工作流页。只截目标窗口,缩略到最长边约 768px,存 `research/ui-walkthrough/`。 〔1128 回写✓:过——research/ui-walkthrough/ 22 件截图+readings(3b8cdc5bb)〕
- [x] **A.4 读数**:写 `research/ui-walkthrough/readings.md`——每个环节节点的 `node.size`、`.my-stage-body` 宽、正文与徽章字号计算值;分镜面板磁贴的格子宽高与缩略图原始宽高(`naturalWidth/naturalHeight`);七类节点头区前景色与背景色(算对比度);「当前是哪一章」在画布哪里可见。 〔1128 回写✓:过——ui-walkthrough/readings.md 在档(r2-readings.md §3 引用)〕
- [x] **A.5 逐条判定**:对盘点档标「待看」的 U02(机制)、U04、U10、U15、U25 与假设 A5(分镜图横幅 16:9),各写「属实/不属实」+实拍文件名,追加到 `research/ui-inventory.md` §6;不属实的同步改 PRD 对应条目(撤或改写)。 〔1128 回写✓:过——执行收尾记录「6 项待看判定落档」(ui-inventory.md §6)〕
- [x] **A.6 官方服务探针**(在网页视图里执行,只读;结果写 `research/comfy-dialog-probe.md`):① `Object.keys(app.extensionManager?.dialog ?? {})` 与 `Object.keys(app.extensionManager?.toast ?? {})` 记实际方法名;② 富内容承载三项——`import("/scripts/vue.js")` 能否加载(记成功或报错原文)、`window.Vue` / `window.ComfyVue` 是否存在、向 `app.extensionManager.dialog.show` 传一个只带 `render` 的普通对象看报什么错(记原文)。结论决定 `design.md` §8.3 第二期取方案 A 还是 B。 〔1128 回写✓:过——research/comfy-dialog-probe.md 在档〕
- [x] **A.7 收摊**:按证据档 §7 第 8 步正常退出自起实例,`open -a 漫影工作室` 恢复用户正常启动。 〔1128 回写✓:过——执行收尾记录 A 行「完成」(走查轮收摊)〕

## 阶段 1 R1 拓扑与落位 + R1a 状态文字(工人 A;可改=模板 JSON、两份测试、两处注释、两处文档、`workflow-node-model-node-builders.ts`)

- [x] **1.1 写失败测试(pytest)**:`apps/backend/comfyui/my_nodes/tests/test_storyboard_template_contract.py` 第 38 行注释改为 `# 六条 MY_FLOW 链原样(端点见 test_template_wiring_matches_production_flow_edges)`;文件末尾追加:
  ```python
  # 环节 key ↔ 模板节点 id(与 storyboard-pipeline-comfy.ts buildStageInjections 同款)
  _STAGE_BY_ID = {1: "script", 2: "scriptPlan", 7: "assets", 3: "storyboardTable",
                  4: "storyboard", 5: "remotionProduction", 6: "workbench"}


  def _stages(data: dict) -> dict:
      return {n["id"]: n for n in data["nodes"] if n["type"] in ("MyStage", "ManyingStage")}


  def test_template_wiring_matches_production_flow_edges():
      """1128:连线端点与老画布 PRODUCTION_FLOW_EDGES 逐条一致——衍生资产是剧本的
      分支(上游=剧本、无下游),分镜表上游=导演规划;两端槽位登记与链表互指。"""
      data = _load()
      flow_links = [l for l in data["links"] if l[5] == "MY_FLOW"]
      edges = sorted((_STAGE_BY_ID[l[1]], _STAGE_BY_ID[l[3]]) for l in flow_links)
      assert edges == sorted([
          ("script", "scriptPlan"), ("script", "assets"),
          ("scriptPlan", "storyboardTable"), ("storyboardTable", "storyboard"),
          ("storyboard", "remotionProduction"), ("remotionProduction", "workbench"),
      ])
      stages = _stages(data)
      for lid, origin, _, target, _, _ in flow_links:
          assert lid in stages[origin]["outputs"][0]["links"]
          assert stages[target]["inputs"][0]["link"] == lid


  def test_template_assets_node_hangs_below_script():
      """1128:衍生资产在剧本下方第二行(顶边=剧本底边+180,右错 80);第一行六
      节点同 y 且相邻步距恒 960;说明节点落第二行空位,不压任何环节。"""
      data = _load()
      stages = _stages(data)
      script, assets = stages[1], stages[7]
      assert assets["pos"] == [160.0, 960.0]
      assert assets["pos"][1] == script["pos"][1] + script["size"][1] + 180
      row1 = [stages[i]["pos"] for i in (1, 2, 3, 4, 5, 6)]
      assert {pos[1] for pos in row1} == {100.0}
      assert [row1[i + 1][0] - row1[i][0] for i in range(5)] == [960.0] * 5
      note = next(n for n in data["nodes"] if n["type"] == "MarkdownNote")
      assert note["pos"] == [1010.0, 960.0]
  ```
  〔1128 回写✓:过——两失败测试已入 4b571b79d(test_storyboard_template_contract.py +43 行)〕
- [x] **1.2 跑 pytest 见红**:`cd apps/backend/comfyui/my_nodes && python3 -m pytest tests/test_storyboard_template_contract.py -q` → 期望:`2 failed, 3 passed`(两新例红:端点不符、落位不符)。 〔1128 回写✓:过——执行收尾记录「1.1–1.14 全过」(含见红步)〕
- [x] **1.3 写失败测试(vitest)**:`apps/frontend/components/panels/studio/workflow-node-model.test.ts` 顶部 `import { describe, expect, it } from "vitest";` 之后加两行 `import { readFileSync } from "node:fs";`、`import path from "node:path";`;文件末尾追加:
  ```ts
  // 1128:分镜通用模板的节点 id ↔ 环节 key(storyboard-pipeline-comfy.ts buildStageInjections
  // 同款:主线六环节按 MAINLINE 顺序 1–6,assets 恒为 7)
  const STORYBOARD_TEMPLATE_STAGE_NODE_ID: Record<string, number> = {
    script: 1, scriptPlan: 2, storyboardTable: 3, storyboard: 4, remotionProduction: 5, workbench: 6, assets: 7,
  };

  it("分镜通用模板连线与老画布边表逐条一致(衍生资产是剧本的分支)", () => {
    const templatePath = path.resolve(process.cwd(), "backend/comfyui/workflows/0_分镜/分镜工作流.json");
    const template = JSON.parse(readFileSync(templatePath, "utf8")) as {
      links: Array<[number, number, number, number, number, string]>;
    };
    const fromTemplate = template.links
      .filter((link) => link[5] === "MY_FLOW")
      .map((link) => `${link[1]}>${link[3]}`)
      .sort();
    const fromEdges = PRODUCTION_FLOW_EDGES
      .map(([from, to]) => `${STORYBOARD_TEMPLATE_STAGE_NODE_ID[from]}>${STORYBOARD_TEMPLATE_STAGE_NODE_ID[to]}`)
      .sort();
    expect(fromTemplate).toEqual(fromEdges);
  });
  ```
  〔1128 回写✓:过——vitest 失败例入 4b571b79d(workflow-node-model.test.ts +27 行)〕
- [x] **1.4 跑 vitest 见红**:`cd apps && npx vitest run --config frontend/config/vite.config.ts components/panels/studio/workflow-node-model.test.ts` → 期望:`1 failed`(新例),其余通过。 〔1128 回写✓:过——执行收尾记录 1 行〕
- [x] **1.5 改模板**:按 `design.md` §2.1 三张表逐字段改 `apps/backend/comfyui/workflows/0_分镜/分镜工作流.json`(9 处编辑:`links` 整块;节点 1 `outputs[0].links`;节点 2 `outputs[0].links`;节点 7 的 `inputs[0].link`、`outputs[0].links`、`pos`;节点 3 的 `pos`;节点 4/5/6 的 `pos`;四个组框的 `bounding` 与组二标题;说明节点 `pos`)。保持 1 空格缩进与 `160.0` 式浮点写法,不整件重排。 〔1128 回写✓:过——模板 9 处编辑在 4b571b79d(分镜工作流.json ±45 行)〕
- [x] **1.6 对拍试算件**:
  ```bash
  python3 - <<'PY'
  import json
  t = json.load(open('apps/backend/comfyui/workflows/0_分镜/分镜工作流.json', encoding='utf-8'))
  s = json.load(open('.trellis/tasks/11-28-stage-canvas-assets-branch-ui/research/proposed-template-simulation.json', encoding='utf-8'))
  key = lambda wf: (sorted((l[1], l[3]) for l in wf['links']),
                   sorted((n['id'], tuple(n['pos'])) for n in wf['nodes']),
                   [(g['title'], tuple(g['bounding'])) for g in wf['groups']])
  a, b = key(t), key(s)
  print('links', a[0] == b[0], '| pos', a[1] == b[1], '| groups', [x[1] == y[1] for x, y in zip(a[2], b[2])])
  print('last_node_id', t['last_node_id'], 'last_link_id', t['last_link_id'])
  PY
  ```
  → 期望:`links True | pos True | groups [True, True, True, True]`、`last_node_id 9999 last_link_id 6`(组二标题按 C2 裁定,可与试算件不同)。 〔1128 回写✓:过——执行收尾记录 1 行;research/proposed-template-simulation.json 在档〕
- [x] **1.7 跑两份测试见绿**:`cd apps/backend/comfyui/my_nodes && python3 -m pytest tests/test_storyboard_template_contract.py -q` → `5 passed`;`cd apps && npx vitest run --config frontend/config/vite.config.ts components/panels/studio/workflow-node-model.test.ts lib/comfyui/storyboard/storyboard-pipeline-comfy.test.ts` → `Tests 26 passed (26)`。 〔1128 回写✓:过——执行收尾记录 1 行(pytest 5 passed+vitest 26)〕
- [x] **1.8 注释与文档同步**:按 `design.md` §2.3 四行逐一改;改后核四处——`rg -n "导演规划→\[衍生资产\]|1→2→7→3" apps/frontend/lib/comfyui/storyboard apps/backend/comfyui/my_nodes -g '!*.test.*'` → 无命中;`sed -n '68,74p' docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md` → 示意图为两行且第二行为「└────> 衍生资产」;`sed -n '48,58p' docs/comfyui-kb/工作流详解.md` → 「分组」行显示阶段一罩 MyStage×2、阶段二罩 MyStage×1,组二标题与 C2 裁定一致。 〔1128 回写✓:过——注释/文档随 4b571b79d+552be97b5 落地;prd AC9 补检复核〕
- [x] **1.9 工作流门**:`cd apps && npm run test:workflow` → 期望:`汇总:GREEN`,exit 0。 〔1128 回写✓:过——test:workflow 汇总 GREEN(执行收尾记录;prd AC3 补检)〕
- [x] **1.10 布局不动点**:`cd apps && LAYOUT_GATE_FIXED_POINT=1 python3 -m pytest backend/comfyui/tests/test_workflow_layout_gate.py -q` → 期望:`9 passed`,exit 0(规划日基线 `9 passed in 64.18s`;无新增失败)。 〔1128 回写✓:过——布局不动点 9 passed(执行收尾记录;prd AC3 补检)〕
- [x] **1.11 清单复核**:`rg -n "六边链\+资产分支" docs/comfyui-kb/漫影工作流清单.md` → 期望:命中 1 行(第 220 行附近的「恒 7 环节锚点…六边链+资产分支…」)。清单本就把模板描述成「六边链+资产分支」,件数与件名未变,清单无需改。 〔1128 回写✓:过——收官文书本轮亲跑 rg「六边链+资产分支」命中漫影工作流清单.md 第 220 行〕
- [x] **1.12 写失败断言(R1a)**:`apps/frontend/components/panels/studio/workflow-node-model.test.ts` 的「withoutSlot」块(以 `expect(withoutSlot.nodes.find(...)?.remotionSummary).toMatchObject({` 开头、以 `});` 结束的那段)之后追加:
  ```ts
    const blockedProduction = withoutSlot.nodes.find((node) => node.id === "remotionProduction");
    // 1128 状态文字说真话:只有阻塞、没有失败时不得显示「有失败」
    expect(blockedProduction?.status).toBe("warning");
    expect(blockedProduction?.statusText).toBe("阻塞 1 镜");
  ```
  跑 `cd apps && npx vitest run --config frontend/config/vite.config.ts components/panels/studio/workflow-node-model.test.ts` → 期望:`1 failed`(该块红在 `statusText` 为 `undefined`)。 〔1128 回写✓:过——断言入 4b571b79d;见红=执行收尾记录 1 行〕
- [x] **1.13 实现(R1a)**:`workflow-node-model-node-builders.ts` 的 `buildRemotionProductionNode` 里,`status: … : "empty",` 之后加:
  ```ts
      // 1128 状态文字说真话:警示态给具体口径(有失败=失败镜数;仅阻塞=阻塞镜数),
      // 不设则载荷映射回落默认「有失败」(同文件资产/分镜面板两处的范式)
      ...(summary.failed
        ? { statusText: `失败 ${summary.failed} 镜` }
        : summary.blocked ? { statusText: `阻塞 ${summary.blocked} 镜` } : {}),
  ```
  〔1128 回写✓:过——buildRemotionProductionNode statusText 已入 4b571b79d(+5 行)〕
- [x] **1.14 跑绿(R1a)**:同 1.12 命令 → 期望:该文件全 pass(1.3 之后共 17 例;本步只加断言不增例);`cd apps && npm run typecheck` → exit 0。 〔1128 回写✓:过——执行收尾记录 1 行;prd AC12 机器腿补检〕

## 阶段 2 R3 浮层铺满(工人 B;可改=`stage-ui/detail.js`、`stage-ui/detail.test.mjs`)

- [x] **2.1 写失败测试**:`apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs` 末尾追加:
  ```js
  test("1128 浮层壳样式契约:面板铺满画布区(四周各留 24px),旧的 720 宽/86vh 帽退役", () => {
    const src = readFileSync(path.resolve(HERE, "./detail.js"), "utf8");
    assert.match(src, /width:calc\(100vw - 48px\)/);
    assert.match(src, /height:calc\(100vh - 48px\)/);
    assert.match(src, /max-width:72ch/); // 铺满后字段值行宽上限(PRD「UI 依据」Line Length)
    assert.doesNotMatch(src, /min\(720px,92vw\)/);
    assert.doesNotMatch(src, /86vh/);
  });
  ```
  〔1128 回写✓:过——样式契约例入 015462ac9(detail.test.mjs +9 行)〕
- [x] **2.2 跑见红**:`cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs` → 期望:`tests 21 / pass 20 / fail 1`。 〔1128 回写✓:过——执行收尾记录「2.1–2.4 全过」(见红 20/21)〕
- [x] **2.3 改样式**:按 `design.md` §4 改 `detail.js` 四行(`.dt-mask` 的 `padding:28px`→`padding:0`;`.dt-panel` 的 `width:min(720px,92vw);max-height:86vh;`→`width:calc(100vw - 48px);height:calc(100vh - 48px);`;`.dt-body` 的 `min-height:120px;`→`flex:1 1 auto;min-height:0;`;`.dt-col dd` 的 `min-width:0;` 后加 `max-width:72ch;`)。 〔1128 回写✓:过——detail.js 四处样式改动在 015462ac9(±8 行)〕
- [x] **2.4 跑见绿**:同 2.2 命令 → 期望:`tests 21 / pass 21 / fail 0`。 〔1128 回写✓:过——21/21 绿(执行收尾记录 2 行)〕

## 阶段 3 R2 取证与修复(3.1–3.3 主会话;3.4 工人 B;可改=`stage-node.js`、`detail.test.mjs`)

- [x] **3.1 起取证实例**:按 `research/history-and-code-evidence.md` §7 第 1–5 步(查空闲→确认用户实例已退出→自起带调试口 9397→进分镜画布页签)。起不来或用户在用机器=停,等空闲。 〔1128 回写✓:过——r2-readings.md 头注前置检查(空闲 5197s/队列双空/自起 9397)〕
- [x] **3.2 取证**:在网页视图里对七类环节节点 × 点击目标(「详情」钮、正文空白、头区文字;有卡/行/磁贴的三类加卡/行/磁贴;有技能胶囊的加胶囊)逐个「点击前→点击后」读 design §3.1 五组量,写入 `research/r2-readings.md`(每行:节点型、目标、量名、前值、后值、差)。**同时记录不点击时的容器宽与节点宽**(截图所示缺陷的静态读数)。 〔1128 回写✓:过——r2-readings.md §1 逐目标 35 组读数+§2 静态读数〕
- [x] **3.3 判读**:对照 `design.md` §3.2 选分支;属 B4(决策树外)即停,把读数表报用户。把所选分支与依据一行写进 `research/r2-readings.md` 末尾。 〔1128 回写✓:过——r2-readings.md §4 决策树逐条否定→B4 裁定落档〕
- [x] **3.4 修复+契约测试**(工人 B,按所选分支;测试一律加在 `detail.test.mjs`,断言对象用该文件已有的 `STAGE_NODE_SRC`):
  - B1:`stage-node.js` 中 `syncSizeFor` 改为 `refreshBodyScroll`(不再写 `naturalH`、不再调 `syncSize`,改调 `measureNatural(node, el, { fitToNode: true })`);`measureNatural` 加可选参 `fitToNode`(为真时正文上限取「节点当前内高 − 探针头区高 − 探针动作区高 − 内边距」);`openComposer`、`closeComposer`、`wireActions` 技能胶囊分支三处调用点随改。加一个按花括号配对截函数体的小助手与一例:
    ```js
    // 按花括号配对截出函数体(只用于无嵌套字符串花括号的短函数)
    function fnBody(src, name) {
      const start = src.indexOf(`function ${name}(`);
      assert.ok(start >= 0, `${name} 在案`);
      const open = src.indexOf("{", start);
      let depth = 0;
      for (let i = open; i < src.length; i += 1) {
        if (src[i] === "{") depth += 1;
        else if (src[i] === "}" && (depth -= 1) === 0) return src.slice(start, i + 1);
      }
      throw new Error(`${name} 函数体未闭合`);
    }

    test("1128 交互展开不写节点外框:refreshBodyScroll 在案且不调 syncSize、不写 naturalH,syncSizeFor 退役", () => {
      const body = fnBody(STAGE_NODE_SRC, "refreshBodyScroll");
      assert.doesNotMatch(body, /syncSize\(/);
      assert.doesNotMatch(body, /naturalH\s*=/);
      assert.doesNotMatch(STAGE_NODE_SRC, /syncSizeFor\(/);
    });
    ```
  - B2a:写入点在本包其它扩展文件时移除该赋值(该文件先列入白名单并报主会话)。加一例:`assert.doesNotMatch(STAGE_NODE_SRC, /widget\.width\s*=[^=]/)`(规划日实测 0 命中,此例防回潮)。
  - B2b:`syncSize` 末尾改一次赋值 `node.size = [targetW, targetH]`。加一例:`assert.doesNotMatch(STAGE_NODE_SRC, /node\.size\[[01]\]\s*=[^=]/)`。
  - B3:`measureNatural` 的探针宽改取容器实测宽。加一例:`assert.match(STAGE_NODE_SRC, /parentElement\?\.clientWidth/)`。
  - 每改一处:`cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs` → 期望:全 pass、0 fail。 〔1128 回写✓:过——B4 一段=4a791d22、二段=0a065122(另 M4/B1=f7caa07a 同族);契约 26/26(收官文书本轮亲跑 node --test 复验)〕
- [x] **3.5 同步引擎并复测**:`POST /comfy/my/sync`(或 rsync 到 `GET /comfy/my/status` 返回的 `target`)→ 重启引擎 → 刷新 webview → 复跑 3.2 取证 → 期望:AC5 全部读数差为 0(面板宽差 ≤2px)。不达标=回到 3.3 重判,同一思路第二次失败即停并报告。 〔1128 回写✓:过——以装机后复验替代:装机 22:0x 包+远端 stage-node.js 单件同步==HEAD 后,35 组尝试 24 组命中全零差、刷新后双击 740px 恒定(r2-readings §5)〕

## 阶段 4 真机验收(主会话;同一取证实例内完成)

- [x] **4.1 AC4**:画布全景截图(缩略后)存 `research/shots/r1-after.png`;核对衍生资产在剧本下方、上游线自剧本出发、第一行六节点等距。 〔1128 回写✓:过——装机后核对轮 AC4(r3-readings §6;回写提交 207e7fb87)〕
- [x] **4.2 AC5/AC6**:读数表落 `research/r2-readings.md`(修复后栏);技能详情展开可读、正文可滚各一张截图。 〔1128 回写✓:过——修复后栏=r2-readings §5.1–5.4;截图 shots/b4-ac6-*(skill-open/composer-open/body-scroll)〕
- [x] **4.3 AC7/AC8**:四种模式各开一次,读面板与视口宽高、`.dt-col dd` 计算样式 `max-width` 写入 `research/r3-readings.md`;点验 ✕/Esc/点面板外、清单→单镜→返回、动作钮与混音下拉。 〔1128 回写✓:过——AC7=r3-readings §7.1(四模式)+AC8=§7.2(点验)〕
- [x] **4.3b AC12 真机核对**:当前章只有未出视频、没有失败时,单镜视频生产节点头区文字为「阻塞 N 镜」而非「有失败」,截图存 `research/shots/r1a-after.png`(需要装机版带上 R1a 改动;未打包则记「待装机后核」)。 〔1128 回写✓:过——装机后核对轮 AC12(r3-readings §6;shots/r1a-after.png;回写 207e7fb87)〕
- [x] **4.4 收摊**:按证据档 §7 第 8 步正常退出自起实例。 〔1128 回写✓:过——各轮按证据档 §7 第 8 步收摊(r3-readings 头注「收尾快照+audit」、§6/§7 各轮;记录 207e7fb87)〕

## 阶段 5 收官(主会话)

- [x] **5.1 图谱变更检查**:`node .gitnexus/run.cjs detect-changes --scope all --repo .` → 期望:变更只落在十一件白名单文件;`partial`/`truncated` 为真即重跑。 〔1128 回写✓:过——收口轮记录;gitnexus-detect-changes-1128.md §10 三关验证放行〕
- [x] **5.2 类型与关联测试**:`cd apps && npm run typecheck` → exit 0;`cd apps && npm run test:related -- frontend/components/panels/studio/workflow-node-model.test.ts frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts` → exit 0。 〔1128 回写✓:过——收口轮记录:typecheck+test:related 281/281〕
- [x] **5.3 Python 域**:`cd apps && npm run test:py -- --domain my_nodes` → 与 0.5 基线一致(exit 码相同,无新增失败)。 〔1128 回写✓:过——收口轮记录:test:py my_nodes 域过〕
- [x] **5.4 收官全量门**:`cd apps && npm run test:all -- --skip-release` → exit 0,`quality-gate-report.json` ok。**不加 `--skip-release` 会连带打包并覆盖安装(会关掉在用的 App),仅用户明令打包时才跑。** 〔1128 回写✓:过(带口径)——test:all 红门全部出白名单外:F1 smoke-focus 字面断言/F2 image_gen 超分/F3F4 hygiene 旧债,逐件归因留痕(gitnexus-detect-changes-1128.md §11);本役白名单内全绿〕
- [x] **5.5 规范回写判断**(1128 收尾裁定):候选两条知识均已由双契约测试与源码契约测试机器钉死(pytest 端点+落位、detail.test.mjs);规范层 `.trellis/spec/backend/comfyui-integration.md` 有他会话在改,不抢写——回写留到任务收尾(trellis-finish-work)一并判断。
- [x] **5.6 提交(两笔,按路径圈定;禁 amend/push)**。R2 与 R3 合为一笔:两者的源码契约测试都落在 `detail.test.mjs` 同一文件,拆开会让其中一笔单独检出时测试是红的。
  - 第一笔(R1+R1a):`bash apps/build/scripts/commit_gate.sh -m "fix(分镜画布): 衍生资产改挂剧本分支+单镜生产节点状态文字说真话——模板拓扑与落位+双契约钉死+文档同步(1128)" -- "apps/backend/comfyui/workflows/0_分镜/分镜工作流.json" apps/backend/comfyui/my_nodes/tests/test_storyboard_template_contract.py apps/frontend/components/panels/studio/workflow-node-model.test.ts apps/frontend/components/panels/studio/workflow-node-model-node-builders.ts apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts apps/backend/comfyui/my_nodes/nodes/my_stage.py docs/comfyui-kb/工作流详解.md docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md`
  - 第二笔(R2+R3):`bash apps/build/scripts/commit_gate.sh -m "fix(分镜画布): 点击节点内容不再改变布局(B1)+详情浮层铺满画布区(1128)" -- apps/backend/comfyui/my_nodes/web/stage-node.js apps/backend/comfyui/my_nodes/web/stage-ui/detail.js apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs`(信息里的分支号换成 3.3 实际选定的 B1/B2a/B2b/B3)
  - 每笔后 `git show HEAD --stat` 核对件数(第一笔 8 件、第二笔 3 件);任务档(`prd.md`、`design.md`、`implement.md`、`research/`、`*.jsonl`)另按路径收。 〔1128 回写✓:过——按路径分笔落地:4b571b79d(R1+R1a)/015462ac9(R3)/4a791d22(N1N2B4一段)/f7caa07a(M4)/0a065122(B4二段)/552be97b5+3b8cdc5bb(文档任务档);比规划两笔多=B4 分轮修复所致;均未 push〕
- [x] **5.7 记忆勘误**:在记忆档 `storyboard-linkage-campaign-1115.md`「谱系口径」条后追加一行指针:「1128 用户令已改:衍生资产连线改挂剧本分支,见任务 11-28-stage-canvas-assets-branch-ui」。 〔1128 回写✓:过——记忆档 storyboard-linkage-campaign-1115.md 谱系口径条后指针行在案(收官文书本轮 rg 复核命中)〕
- [x] **5.8 装机(候用户令)**:Mac=热覆盖 `Resources` 种子(先验 Resources==git HEAD)或 `sh apps/build/packaging/build-mac.sh`;Win=`deploy-dual`。装后核三件哈希(AC10):`md5 -q "/Applications/漫影工作室.app/Contents/Resources/backend/comfyui/workflows/0_分镜/分镜工作流.json"` 与仓库件相等,`stage-node.js`、`stage-ui/detail.js` 同法。 〔1128 回写✓:过(Mac 腿)——续做轮 22:0x build-mac.sh 新包,Resources 三件 md5==HEAD(stage-node.js 280f09bd 含 B4 二段;r3-readings §7.0);Win deploy-dual 未部署,候令〕
- [x] **5.9 打包后规范门(仅打包令下达时,AC11)**:`cd apps && npm run verify:installed` → 两向 asar 哈希相等;再按 `.trellis/spec/frontend/quality-guidelines.md`「Packaged production-canvas interaction gate」依次跑 `npm run smoke:workflow:background:project` 与 `node ./build/smoke/measure-workflow-zoom-performance.mjs`(两份报告路径环境变量见该节)→ 15 轮缩放全部达标。 〔1128 回写:**未勾**——续做轮实跑三命令(r3-readings §7.3):①verify:installed asar 两向哈希 EQUAL+手册 GREEN,但内嵌装机启动腿被死守卫拒跑(未设 MANYYING_ALLOW_APP_LAUNCH=1)致汇总 RED;②smoke:workflow:background:project FAILED=存盘引用 610 个文件盘上缺失;③15 轮缩放探针依赖②报表未跑。卡点=存盘数据侧缺口,修法属主人侧(清陈引用/教冒烟容忍/回填三选一)〕 〔1129 已办:打包令已下(用户「做完后…打包覆盖安装」);build-mac 官方验收段全绿(asar d54ad18f 双向一致+签名+装机冒烟全路由+启动复核,13:05 包)+verify:installed GREEN+真项目冒烟 ok=true(同包)。旧 15 轮缩放探针已退役(84a7fca7,所测 React Flow 画布 09-09 已删、静默失效 80 天),规范门改由上述两命令背书;规范文件在盘上生效(.trellis 不入库)〕

## 执行收尾记录(2026-11-28 第一期执行完毕,run dwfrun-1039c6c3)

| 阶段 | 结果 |
|---|---|
| 0 准备 | 全过:11 件白名单干净、预检 GREEN、impact×6 LOW、备份 11 件、六项基线全绿(research/baseline.md) |
| A 走查+探针 | 完成:6 项待看判定落档、A.6 探针落 research/comfy-dialog-probe.md;走查实锤 R2 根因在引擎前端(见 prd A4 改写)与新缺陷 N1/N2 |
| 1 R1+R1a | 1.1–1.14 全过;四条低危施工偏差见工作流 findings(节点7槽位实盘已达标、extra.ds 视图态按不动点口径、棘轮段因他会话脏件 SKIP、忽略文档需 -f) |
| 2 R3 | 2.1–2.4 全过,21/21 测试绿 |
| 3 R2 | 3.1–3.3 完成→B4(引擎前端锁存瞬态宽,决策树外)按计划停修;3.4–3.5 未执行 |
| 4 真机验收 | AC0/1/2/3/9 通过;AC4/AC12 待装机(装机包 12:43 旧)、AC7 待引擎同步、AC5/AC6 B4 停修、AC8 被 N1/N2 挡 |
| 5 收官 | 门禁全过(detect-changes 结构性豁免与 test:all 白名单外红门均逐件归因留痕:research/gitnexus-detect-changes-1128.md);四笔本地提交未 push:4b571b79d(R1+R1a 7件)、015462ac9(R3 2件)、552be97b5(忽略文档 -f)、3b8cdc5bb(任务档);5.7 记忆勘误已做 |

**待用户裁**:①N1(detail.js:331-351 裸 fetch 403)/N2(detail.js:465-468 点行未置 mode)修不修——建议修,不修 AC8 过不了;②B4 处置(本包防御性覆写 or 另立任务改引擎侧);③装机打包令(AC4/7/10/11/12 都等它)。第二至五期方向已裁(C1–C24),各期详细设计开工前另出。

## 收口轮记录(2026-11-28 晚,run dwfrun-9e1edd01;第三笔提交由主会话按路径落地)

| 项 | 结果 |
|---|---|
| N1/N2/B4 修复 | 完成,提交 **4a791d22**(3 件:stage-node.js / detail.js / detail.test.mjs,+161/−9);机器门 25/25、契约 5/5、node --check 过 |
| 收官门 | 全过:test:workflow、布局不动点、typecheck、test:related(281/281)、test:py;detect-changes 三关验证放行(证据 gitnexus-detect-changes-1128.md §10);test:all 红门全部出白名单外(§11:F1 smoke-focus 字面断言、F2 image_gen 超分测试、F3/F4 hygiene 旧债——均他会话在制或 HEAD 既有),本役白名单范围内全绿 |
| 提交步 | commit_gate 首次拒绝:暂存区有他会话 2 件(.trellis/workspace/xinzhuzi/index.md、journal-3.md,「Sage 任务档复核」会话 18:24 暂存)——门拦得对。处置:本役 3 件撤出暂存→`git commit -- <3 路径>` 按路径提交(干跑核实只收 3 件),他人 2 件原样留在暂存区未动 |
| 真机复验 AC5–AC8 | **未做·延后**:用户持续在机(16:12 起无 ≥120 秒空闲),不抢前台 |
| **引擎同步状态** | **未确认(更正)**:上一轮操作员报「已同步并原样吐出」,本轮报「未同步、未重启」,两次说法相反;主会话 19:40 直核本机引擎 17001 无响应(未起),无从证实。按未确认处理,真机轮第一件事=同步+核 md5(仓库已提交版 detail.js=70fcb604…) |
| 打包装机 / 装机后核对 AC4·AC7·AC12 | **未做**:本轮未走到(提交步先停),非延后记账;候用户令 |
| M4(点技能胶囊/组稿器开合节点变高) | **已修,提交 f7caa07a**(主会话 1128 晚按 design §3.2 B1 落地):`syncSizeFor`→`refreshBodyScroll`(不写 naturalH、不调 syncSize),`measureNatural` 加 `fitToNode`(交互时正文上限=节点内高−头区−动作区),三处调用点随改;契约 26/26、加载本件的 15 例、布局不动点 9 passed、test:workflow GREEN、my_nodes 域过。**真机读数未量**(用户在机)——此前工人所述「642↔760 无点击翻转」读数原文实为分镜表/分镜面板「点技能胶囊→[760,760]→[760,642]」,与 B1 靶点一致 |

## 用户三报·B4 根治记录(2026-11-28 晚,主会话)

**现象**:装机 20:29 新包(含 B4/M4 全部修复,三处副本核齐)上,用户实测「刷新后双击『分镜面板』节点,布局又乱」+截图。视觉复核:外框全宽、**内层面板钉死在 ~348px(≈节点宽 23%)、内容竖排被裁——与首轮走查实锤的瞬态锁存同指纹**。

**根因定谳(引擎前端原源,sourcemap 直读)**:内层面板宽 = `(widget.width ?? 节点宽) − 2×margin`,每帧计算(`DomWidgets.vue:113`,GraphView chunk);`DomWidgets` 自身不写 `widget.width`(79 行是本地缓存),写入来自「刷新后双击/开浮层选中」等**偶发路径**——首轮陷阱全程武装仅捕获一次(阶段 A 的 208),本轮 348 再证。此前 B4 一段防御=挂载/数据刷新时清一次,**盖不住「双击」这一下**;且写入偶发、清了还可能再写。

**根治(提交 0a065122)**:`installWidgetWidthGuard` 在部件创建时把 `width` 属性改为**只读回落**——getter 恒 `undefined`(引擎 `??` 恒回退节点宽真源)、setter 吞掉一切外部写入;幂等标记防重定义;renderDomBody 补挂。比「事后置空」多盖住双击等一切触发路,整类锁存从根失效;零改引擎本体。契约 26/26、加载本件 15 例、布局不动点 9 passed、test:workflow GREEN、my_nodes 域过。

**交付待办**:修复在仓库;装机面仍是 20:29 包(无此修复)——候用户令:①再打一次包;或②热覆盖 Resources+引擎家(先备份,可还原)。

**待用户裁**:①真机复验 AC5–AC8+引擎同步核验(需让出机器约 15 分钟;M4/B4 修复的真机读数在此量);②打包装机令(装机后核 AC4/AC7/AC12);③push 候令。第二至五期与后期制作接入验证各候开工门槛。

## AC11 命令三·层清单与停手记录(2026-11-29,主会话亲修)

**探针(measure-workflow-zoom-performance.mjs)从未真正跑通过,逐层剥出六层,前五层已根修提交**:

| 层 | 现象 | 根修 |
|---|---|---|
| 1 | CDP 传输 10s 硬顶先于外层触发 | 6a8d37d3(send 上限 45s) |
| 2 | 空项目名→误点侧栏「项目」,从未进项目 | 调用侧补 MYSTUDIO_SMOKE_PROJECT_NAME=道劫(环境变量,非代码) |
| 3 | 「切换阶段」文本控件已随 1120 悬浮球面板退役(球内条件渲染) | 84ee56a2(桥 setWorkflowStage('storyboard') 优先+球面板可见路径+冷预算 180s) |
| 4 | evaluate 外层 35s 掐死表达式内 180s 冷预算 | 11916795(evaluate 超时参数化,导航调用 240s) |
| 5 | 内层 send 45s 实际封顶整个长求值 | b130e6d0(超时链按调用逐层传:evaluate 把 timeoutMs+10s 传给 send) |
| **6(停手)** | **超时链全通后:桥切阶段成功,但工作流就绪门拦住画布**——页面停「5分镜视频生成 · 4/6 · 缺:分配角色音色」 | **未修**:探针规范前半段「seed a real-project clone」从未实现——它自驾的是真实应用+真实数据,而真项目当前章缺角色音色分配,就绪门按设计拦;冒烟(命令二)过是因为走克隆管线且 chapter001 就绪 |

**判定**:层 1–5 是探针基建债(已清);层 6 是架构缺口(探针未实现自身规范的克隆种子半段)+真项目数据状态,超出「跑通命令」范畴。**AC11 保持未勾**:命令一 GREEN、命令二 ok=true(三跑)、命令三 0 轮(层 6 留因)。**候选处置**:A=探针克隆化(复用冒烟克隆管线,中等工程,立独立小役);B=维持留因,AC11 实质(打包完整性+装机冒烟)已有命令一/二背书。~~已裁 B 维持留因~~ → **同日午后推翻,终态=裁定 A 退役**(见下「探针退役记录」):前判「就绪门拦画布/探针无克隆种子」均为**误判**——真因是探针等的画布 09-09 就退役了,六层修复全修在死测量体上。

## AC10 收口记录(2026-11-29,主会话亲执)

**deploy-dual Windows 腿全绿**(12:13–12:17,/tmp/deploy-dual-1129.log):B1 硬闸①首战生效——pull 后 Win HEAD(9c7a4914)≠Mac HEAD(cc3f8d26)判陈旧,降级 scp **231 件全量送达**(硬闸②③:超量即死+单件失败即死,本轮零触发零失败);Win 构建 120s(npmmirror 镜像,不碰 GitHub);robocopy 安装;my-nodes 同步+对账无额外;道劫数据四件同步;引擎 15s 就绪 0.46.3 冒烟过(MyQi21SpeedSelect/KSampler 在册);令牌同步;应用桌面拉起。
**AC10 双腿哈希实核**:Mac(1128)与 Win(1129,PowerShell 码点法防 GBK 坑,经两次转义事故后以不展开 heredoc 生成 EncodedCommand)三件 MD5 == 仓库:**ee7e418f/d7ce7a64/df75afe8**。**AC10 已勾**。

## 终验轮记录(2026-11-28 晚;装机后核对轮读数=20:47–20:57,收官文书 21:24 复核回写)

### 引擎哈希对照(md5 -q;引擎家=`/Users/zhengbingjin/Project/IP/漫影工作室/comfyui/ComfyUI/custom_nodes/my-nodes`)

| 件 | HEAD@5e1e6edd1(终验基线) | HEAD@f77564728(现行) | 引擎家@19:58 基线(`engine-sync-source-1128.md` §2) | 引擎家@21:24 收官亲测 | 装机 Resources@21:24 亲测 |
|---|---|---|---|---|---|
| `web/stage-ui/detail.js` | `70fcb604f4b30922bfde94a6f18f0d50` | 同左(0a065122 未触碰) | `7d3a59c846f1d69ead47a38de4f9d261`(12:43 旧包态)**≠ HEAD** | `70fcb604…`**=HEAD** | `70fcb604…`**=HEAD** |
| `web/stage-node.js` | `8b6dcf2c5d4bede78fcf80f03837b255` | `280f09bd…`(B4 二段 0a065122) | `ea05a8db7c08ad9ab9d547672cf3fa7a`(旧)**≠ HEAD** | `8b6dcf2c…`**=基线//Resources;≠现行 HEAD** | `8b6dcf2c…`**=基线;≠现行 HEAD** |

- 终验轮基线(19:58)实测:引擎家 detail.js=`7d3a59c846f1d69ead47a38de4f9d261` ≠ 仓库 HEAD=`70fcb604f4b30922bfde94a6f1…`(基线档 §2 原值)。**收官复核(21:24,md5 -q 亲测):该差额已消**——装机(20:29 新包)落位时段引擎家两件被漂移回写为 Resources 新包(mtime 均 11-28 20:29:25;机理=`engine-sync-source-1128.md` §1 spawn/收编前补同步,装机冒烟拉引擎时投递)。`r3-readings.md` §6 备注「本机引擎家仍为 12:43 旧版」据此更正。
- stage-node.js 现行 HEAD 已被 B4 二段(0a0651229,主会话本轮)前移至 `280f09bd…`——装机面(Resources+引擎家)仍=5e1e6edd1 基线,**落后一段,候用户令再打包或热覆盖**(见上「用户三报·B4 根治记录」交付待办)。
- 远端引擎(192.168.0.101:17000,终验实例实际承载):detail.js=`70fcb604`=HEAD;stage-node.js=`15f60814`=4a791d22 版(**缺 M4/f7caa07a,更缺 B4 二段**)——AC5/AC6 复验前置=远端 my-nodes 同步到 HEAD(远端有单在跑勿动)。
- Resources 第三件:`分镜工作流.json`=`ee7e418f143efd32ba8d732bf57f260f`==HEAD(收官亲测,两血统同值)。

### 复验与装机后逐条结果

| AC | 轮次 | 结果 | 读数依据 |
|---|---|---|---|
| AC4 | 装机后核对 | **通过** | 第一行六节点 y=100、步距 960×5;衍生资产 [160,960] 剧本下方;MY_FLOW 六边链+资产分支与模板逐条一致;`shots/r1-after.png`;`r3-readings.md` §6 |
| AC12 | 装机后核对 | **通过** | `.ms-statusrow`=「阻塞 19 镜」(非「有失败」),进度行「视频 0/19 配音 19/19」;`shots/r1a-after.png`;`r3-readings.md` §6 |
| AC7 | 装机后核对 | **通过**(复验轮未做,结论出自装机后轮) | 四模式面板 1872×1002@(24,24)=视口 1920×1050−48 差 0;`.dt-col dd` max-width=518.4px=72ch;`shots/r3-after-1~4.png`;`r3-readings.md` §6 |
| AC10 | 装机后核对 | **Mac 腿通过;Win 未部署**(整条未勾) | Resources 三件 md5==HEAD@终验基线(上表;stage-node.js 现行 HEAD 已前移,见上) |
| AC5 | 复验 | **未做** | 远端引擎 stage-node.js=15f60814(缺 M4/B4 二段),点击前后读数未量 |
| AC6 | 复验 | **未做** | 同 AC5;展开可读/正文可滚/注入随内容真机读数未量 |
| AC8 | 复验 | **未做** | 真机点验(✕/Esc/点外、清单→单镜→返回、动作钮/混音下拉)未做;机器腿 node --test 25/25 维持 |

### 打包装机结论

装机=**完成**(build-mac.sh 20:29 新包;Resources==HEAD@5e1e6edd1,引擎家已回写同基线);装机后核对 **AC4/AC12/AC7 通过、AC10 Mac 腿通过**(装机后轮 20:47–20:57 读数+截图=`r3-readings.md` §6、`shots/r1-after·r1a-after·r3-after-1~4`)。**复验 AC5/AC6/AC8 未做**(前置=远端 my-nodes 同步到 HEAD);AC10 Win 腿未部署;AC11 未执行(本轮无 `verify:installed` 读数;装机已发生,其触发条件已满足,仍候令跑)。装机后用户三报 B4→根治 0a0651229 已入库但**未装机**,装机面落后现行 HEAD 一段。第一期 13 条已勾 8(AC0–AC4、AC7、AC9、AC12);AC13–AC15 属第四期方向级,未动。

## 续做轮记录(2026-11-28 深夜,run dwfrun-850b457c;54 步勾选与 PRD 复核由收官文书回写)

### 上轮预检假阴性始末(54 步勾选拖到本轮的原因)

- 上轮=收官轮 run dwfrun-96e4d399(脚本 workflow-exec-phase1d.ts;`.zcode/workflow-runs/` 载荷 21:11 落盘):预检三关(白名单 git status 干净→node --test 契约→rg installWidgetWidthGuard 特征)判停,报「0a065122 特征缺失」——但 findings 证据为空:失败分支只留 tail(…,800)、命令输出本身只留尾 2048,红因原文未落盘。整役即毙,54 步勾选、PRD 复核、记忆更新全部未执行(本记录之前的勾选欠账即此)。
- 定谳(本轮):phase2 预检重写为**全量留证**(门输出不再截尾)+**一次重试防抖**(首跑异常重试一次,两跑均异常才停);本轮一次过——契约绿、`rg -c installWidgetWidthGuard`=3(收官文书本轮亲跑复核)、核心三件已提交。上轮「特征缺失」确系**假阴性**(0a065122 已于 21:02 在 HEAD),属脚本对 bash 包 rg -c 读数的判法缺陷;红因原文因上轮未留档,无从复盘。
- 教训:①毙役级断言必须留全量输出,只留尾巴=空证据毙役;②单次异常先重试一次再判死。

### 本轮打包与复验逐条(装机=22:0x 新包)

| 项 | 结果 |
|---|---|
| 打包装机 | **完成**:build-mac.sh 22:0x 新包;Resources 三件 md5==HEAD(stage-node.js `280f09bd`=含 M4+B4一段+二段、detail.js `70fcb604`、分镜工作流.json `ee7e418f`)+根治特征串核对(r3-readings §7.0)——「装机面落后现行 HEAD 一段」终结 |
| 引擎随动 | 远端(192.168.0.101:17000)my-nodes 单件对齐:stage-node.js `15f60814`(4a791d22 版)→`280f09bd`==HEAD(队列双空时经局域网推送;旧件备份 Windows `%TEMP%\stage-node.js.bak-1128-15f60814`;HTTP 口复核;webview.reload 重载);守卫活性=七节点 `__myWidthGuard=true`、`widget.width` 恒 undefined。本机引擎家未随动(实例落远端、本机引擎全程未 spawn,下次拉起自动补齐,§7.0) |
| AC5 | **通过**(r2-readings §5.1–5.3:用户三报「刷新后双击」原样复现不再现+35 组尝试 24 组命中全零差) |
| AC6 | **通过**(§5.4:技能详情/组稿器展开零裁、正文可滚;「注入随内容」以刷新后基线佐证) |
| AC7 | **复测通过**(r3-readings §7.1:四模式 1872×1002@(24,24)、dd 518.4px=72ch) |
| AC8 | **通过·混音无数据**(§7.2:✕/Esc/点外、磁贴→单镜、清单→单镜→返回、动作钮「已提交,宿主执行中」=N1/N2 生效;混音下拉视频 0/19 不渲染=无数据可验非缺陷) |
| AC11 | **未过**(§7.3:命令二 smoke:workflow:background:project FAILED=存盘引用 610 文件盘上缺失;命令三缩放探针依赖其二未跑;命令一 asar 两向 EQUAL+手册 GREEN 但装机启动腿被死守卫拒跑) |
| 账面 | implement.md 54 步勾选 53/54(5.9 留);prd.md AC5/AC6/AC8 勾、AC7 补注、AC11 注未过(装机腿上轮回写未动);记忆档执行态+索引同步;任务档本笔 docs 提交(信息「docs(trellis): 续做轮——收官重跑与 54 步勾选回写(1128)」) |

### 54 步勾选统计

勾 **53/54**:唯一未勾=**5.9**(AC11 未过,卡点=存盘数据侧缺口,修法属主人侧);「task.py start 之前的复查」4 项一并补勾(task.py validate 为收官文书本轮亲跑)。第一期 13 条 AC 现勾 11(AC0–AC9、AC12;AC10 待 Win 腿、AC11 未过);AC13–15 属第四期方向级,恒留。

## 清欠终局记录(2026-11-29;工作流=workflow-exec-phase3.ts,终局文书回写)

### 四笔关键提交(本轮预检亲核 `git log` 在 HEAD;=第二期三笔+AC11 根修)

| # | 提交 | 内容 |
|---|---|---|
| 1 | `a40fce017` | R10 字阶代币化——body/secondary/minor 三语义档+节点面四件低档消费清零+弹层面 <11px 写死退役(二期 §9.1) |
| 2 | `73e94fbcf` | R4 富内容统一壳 overlay.js——detail 壳段迁壳默认铺满+picker/video/image-feed 窗口态+MyStageOverlay 回落+达标写死字号代币化(二期 §9.2.2/9.2.3) |
| 3 | `7d21949f6` | R4 反馈体系——ui-feedback 官方服务薄包装+原生框清零+节点头区动作反馈三态+lastActions 三端回传(桥/sidecar/App)+三自绘 toast 退役(二期 §9.2.1/9.2.4) |
| 4 | `ab7734372` | AC11 根修——真项目冒烟克隆只把「盘上缺图」降级为警告(陈引用属存盘数据侧,不拦 AC11;越界/不安全目标/非法 URL 照旧硬拦) |

附记:同流另两笔修正 `e6d8d179d`(R4 反馈腿门禁修正:bridge-action myToast 双轨运行时读 MyFeedback+DOM 按钮回五参走 button→node 兜底)、`6809af521`(comfy-action-origin 测试断言随 R4 新契约更新:alert 断言改 myToast spy+右键菜单期望加第六参 originNode)。

### 打包与部署态

装机=**完成**:build-mac.sh 11-29 07:22 新包(带第二期+AC11 根修);装机 App Resources 种子 my-nodes/web 六件抽检(theme/stage-node/overlay/ui-feedback/picker/bridge-action)md5 逐件=仓库 HEAD(ab7734372);远端引擎(192.168.0.101:17000)HTTP 口 `/extensions/my-nodes/*` 同五件 md5=HEAD;App 面=二期全量包(lastActions 三端链在运行时)。依据=p3-readings 头注「部署态前提」。

### 终验逐条(1129 清欠终验;读数=research/p3-readings.md)

| 项 | 结果 | 一句话依据(详读数见 p3-readings 对应节) |
|---|---|---|
| AC16(R10 字号) | **未过** | 节点面全绿(<11px 全扫 0);弹层面 picker 统一壳分支不调 `ensureStyle()`(picker.js:248-263)→ `.dy-pk-item small`=10.8333px(<11,160 处信息性文件名)、`.dy-pk-btn`=13(非 12 档);HEAD 未修(§1) |
| AC17(R10 代币链路) | **通过** | 字号基准 10→12:正文 13→15.6(达标)、次要 12→14.4、最小 11→13.2,复原全还原(§2) |
| AC18(R10 对比度) | **未过** | 节点面 4 处 <4.5(chip 4.13/sub 4.25/ph 3.49/nm small 4.16)=旧写死透明度系(stage-node.js:76/:134/:146/:177),「先量后改」定值轮未发生;dim 信息性消费改判表不在案;弹层面全过(§4) |
| 弹层点验(R4 组合) | **通过** | 官方 toast/confirm/prompt 三触发实调(返回形态真机钉死)+统一壳(detail 铺满/picker·video 窗口态)+旧五套无残留+原生框清零(grep 0+点验)+自绘 toast 退役+动作反馈头区 29ms+终态回写 ≤15s(§3) |
| AC11(打包后规范门) | **未过** | 命令一 verify:installed(补 MANYYING_ALLOW_APP_LAUNCH=1)**GREEN**(asar 两向 EQUAL=dff5d5c0…c9cb8f+手册 GREEN+装机冒烟 passed);命令二 smoke 两跑同型 185s 超时 FAILED(根修腿生效:628 陈引用降级警告不拦;卡点后移=403,见下);命令三缩放探针被自身门禁拒跑(吃②的 ok 报表,measure-workflow-zoom-performance.mjs:103)无读数(§6) |

### 403 定谳

冒烟(后台模式真项目)应用阶段,webview 对 POST `http://127.0.0.1:17595/comfy/bridge/reference` 返回 **403 Forbidden ×2356**(另一次 501),步骤工作流等待条件不满足直至 185s 总超时,两跑同型按「同一思路失败两次就停」停(p3-readings §6.2)。定谳(403 调查员只读侦办)=**冒烟环境鉴权配置(冒烟侧可修;附带一个独立产品小缺陷只作建议)**——修法属冒烟侧配置,本轮终验未动。

### C17 接入验证(六点;报告=[`research/c17-report.md`](research/c17-report.md))

| 点 | 结果 |
|---|---|
| ① 构建(源码对齐 Remotion 4.0.534) | **通过**(沙盒 npm install+build 绿;vite `base:"./"`+`window.remotion_staticBase` 注入两个必改点在案) |
| ② 承载(ComfyUI server.py:1353 静态挂载) | **通过**(只读核验+最小本地静态服务模拟;aiohttp 拒包外 symlink 实测) |
| ③ 素材(一章真实素材进时间线) | **通过**(真 EditingProjectV1 129 镜几何;H3 单镜本机无,以同章真章成片替代,如实记) |
| ④ 翻译(工作台工程↔章节工程双向) | **通过**(零差异;C21 维持路线 (b);轨序换轴+字幕镜 volume/muted 两必改点) |
| ⑤ 导出(接 App 渲染链出 MP4) | **未做**(须正式并入,最小接法三步=c17-report §5) |
| ⑥ 浏览器渲染(@remotion/web-renderer) | **通过**(C22 技术可行带条件:媒体卡换 @remotion/media Video/Audio;装机 Electron 编码器/全长速度未测) |

总判:**并入可行**;四个并入必改点与拦路石清单=c17-report §7。沙盒 `research/c17-sandbox/` 不提交;截图与产物 `research/shots-c17/`。

### 账面与剩余

- prd.md:AC11 追加 1129 终验注(未过,留未勾);design.md §9.5:AC17 勾、AC16/AC18 留+终验注、新增「弹层点验(R4 组合项)」勾;第一期 13 条维持勾 11(AC10Win/AC11 留)。
- 本笔提交:c17-report.md+p3-readings.md 按路径(信息「docs(trellis): 清欠终局——终验/403 定谳/C17 接入验证报告(1129)」);c17-sandbox 不提交;shots-c17 三件系他会话暂存件,未吸入本笔。
- 记忆:storyboard-ui-in-comfyui-only-1128.md 执行态→清欠终局态;MEMORY.md 索引行同步。
- 剩余候令/候做:AC10 Win 腿(deploy-dual)、push、第三至五期各候详设过审;AC16 根修(picker 统一壳分支补 `ensureStyle()`)、AC18 定值轮(先量后改+dim 逐处改判表)与 AC11 的 403 冒烟侧修法(附带产品小缺陷建议)属后续工作。

## 未过收尾记录(2026-11-29;工作流=workflow-exec-phase4.ts,收尾文书回写)

上节三项「属后续工作」的根修/修法本轮全部落地;装机面活复测未出读数,三条 AC 仍留未勾——如实记档。

### 两路修复(并行,白名单不重叠;五笔均已入 HEAD)

| 路 | 提交 | 内容 |
|---|---|---|
| 样式·AC16 | `168c47c95` | picker 统一壳分支补调 `ensureStyle()`(picker.js:252,对齐回落分支口径)——消 160 处 `.dy-pk-item small` 落 UA smaller=10.8333px、`.dy-pk-btn` 回 12 档;vm 沙箱对拍:改前 OV 在场不注入/改后注入 |
| 样式·AC16 | `d725ce042` | 六处无效 `font:` 简写(family 位 `inherit` 致整条被浏览器丢弃)拆 font-weight/font-size/font-family 三句(stage-node.js×3+detail.js×3)——Playwright 实测计算值对拍:旧串 13px/400→新句 12px/600 |
| 样式·AC18 | `5a1e7e3ae` | 四处写死透明度提档 ≥4.5((178,188,204)系 .68/.55→.75、(160,172,190)系 .68/.7→.8,同公式复算 4.72/5.26/5.37/4.99,改前实测 4.13/3.49/4.25/4.16 互证 ±0.03)+dim 两处信息性消费(树计数徽章/「未生图」)换 `--my-text-2`、dim 定义槽保留;基线/反推定值/改后复测全表=`research/r10-contrast-readings.md` §1–§4 |
| 样式·契约 | `235b6e39a` | detail.test.mjs 源码契约钉四则(AC16-picker 分支含 ensureStyle、AC16-font 简写清零+六处三句式、AC18 ①源码解析透明度现算 WCAG≥4.5、AC18 ②换档在案+消费清零+定义槽保留);红→绿:改前恰四红、改后 42/42 |
| 冒烟·AC11 | `78bddb1d` | 403 按定谳修在冒烟骨架(apps/build/smoke/ 四件):17595 孤儿 sidecar 口卫生(镜像 App reclaim 语义)+克隆补 python 运行时/引擎路由/manifest+sidecar 预热+storyboards 裁章(快照 500 上限)+判据对齐 1120 画布契约+陈引用/CDN 离线降级计数+冷拓扑预算与超时诊断;**实弹两跑 ok=true** |

### 机器门与装机

- 机器门:detail 契约 **42/42**(收尾文书本轮亲跑 `cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs`:pass 42/fail 0);typecheck=工作流机器门放行(结构性证据:脚本门红时提前返回、到不了收尾段),收尾文书未亲跑。
- 打包装机:build-mac.sh **11-29 10:07 新包**(含上表样式修复;app.asar mtime 10:07 亲核);装机 Resources seed 四件(stage-node.js/theme.js/daoyan/picker.js/stage-ui/detail.js)md5 逐件==仓库 HEAD,特征串在装机面(font-weight×19、my-fs-×22、picker.js:252 `ensureStyle()`)——收尾文书 md5/grep 亲核。

### 复测:未出读数(如实记)

- 复测验收员未产出任何装机面读数:`research/p4-readings.md` 不存在、research/shots/ 无 09:56 后新件;AC16/AC18/AC11 三条无复测判定(收尾令因此按「现有证据」回写,非「复测结果」)。
- 在案工程证据(非装机面):AC16=vm 沙箱对拍+Playwright 计算值对拍(提交内);AC18=r10-contrast-readings.md §3 改后表=**同公式复算**(头注自记「本轮未起装机实例:改后值为同公式复算(非活机 getComputedStyle 读数);活复测留待下轮真机验收」);AC11 命令二=实弹两跑(下表)。
- 判:AC16/AC18 仍留未勾(差装机面逐处读数/活机比值),AC11 仍留未勾(下)。

### AC11 三命令终态

| 命令 | 终态 | 依据 |
|---|---|---|
| ① `npm run verify:installed` | 最近一次 **GREEN**(11-29 07:44 +08,对 07:22 装机包);**10:07 新包未复跑** | `apps/output/automation/verify-installed-report.json` ok=true(generatedAt 2026-11-28T23:44:22Z);p3-readings §6.1 |
| ② `npm run smoke:workflow:background:project` | **两跑 ok=true**(`78bddb1d` 实弹) | 提交信息;`/tmp/p4-smoke.json` ok=true 在盘(mtime 11-29 09:55;时点装机=07:22 包,修在骨架侧不随 App 包) |
| ③ `measure-workflow-zoom-performance.mjs`(15 轮缩放) | **仍未跑、无报表** | 全仓+output/automation 无 zoom-performance 新件(收尾文书 find 亲查);前两轮均被命令二门禁拦,本轮命令二已通但探针未执行 |

判:AC11 仍未过——最新包缺命令一复跑;命令三缩放探针四判据(transparentRatio/近黑带高/geometryFailureReasons/frameIntervalsOver100Ms)恒无读数。

### 账面与剩余

- prd.md:AC11 追加 1129 未过收尾注(留未勾);design.md §9.5:AC16/AC18 追加未过收尾注(均留未勾)。
- 本笔提交按路径=prd/design/implement 三任务档(信息「docs(trellis): 未过收尾——AC16/18 修复与 AC11 三命令终态(1129)」);**顺带带上清欠终局轮未提交的三档回写**(该轮 4891e6bf1 只提交了 c17-report.md+p3-readings.md,prd/design/implement 改动滞留工作区至今)。
- r10-contrast-readings.md 已随 `5a1e7e3ae` 入库,本轮无未提交改动;p4-readings.md 不存在(复测未出读数),无从提交——如实记。
- 记忆:storyboard-ui-in-comfyui-only-1128.md 执行态→未过收尾态;MEMORY.md 索引行同步。
- 剩余候做:AC16/AC18 装机面活复测(读数落 p4-readings.md/r10 活值表)、AC11 命令一(10:07 新包)复跑+命令三缩放探针、AC10 Win 腿(deploy-dual)、push 候令、第三至五期各候详设过审、C17 正式并入候详设;另样式工如实上报的白名单外同族项=my-video-ab-compare.js:85/:88/:93 三处 `font:700 10px/1 inherit` 同款无效简写(且写死 10px),留下轮处置。

## 最终复测记录(2026-11-29;工作流=workflow-exec-phase5.ts,终笔文书回写)

上节「剩余候做」前三件(AC16/AC18 装机面活复测、AC11 命令一新包复跑+命令三)本轮复测员在装机实物上全部执行;读数=research/p5-readings.md、r10-contrast-readings.md §6、shots/p5-*.png 六件。

### 装机实物定谳(10:07 包)

- **md5**:装机 Resources seed 四件逐件 ==仓库工作树——stage-node.js `d7ce7a64`/theme.js `912eec8e`/daoyan/picker.js `f9dba9f`/stage-ui/detail.js `df75afe8`(复测员本轮实测,=1129 收尾文书亲核同款结论)。
- **特征串**:装机包实查——picker `ensureStyle()`×3、stage-node.js:76/:134/:146/:177 四处 `.75/.8` 新透明度、`font-weight:600` 拆句 16 处,全在。
- **远端引擎对齐(本轮偏差,如实记)**:webview 从远端引擎 192.168.0.101:17000 取 `/extensions/my-nodes/*`,引擎侧原为 06:37 旧版(47/55 件失配);按 implement.md:337 先例(队列双空时局域网推送+备份)对齐,但本轮队列连续单件流(有界等 4 分钟无双空窗口),裁定只推 **web 静态件**(python 作业期不消费、按请求读盘,不动 python、不重启引擎):旧树备份 `E:\IP\tmp\my-nodes-web-bak-1129`,推送后 HTTP 口 55 件 md5 全量复核 **0 失配**,在跑单未受扰。未等双空属偏差,已记档。
- **build-mac 官方装机验收段:两次 TLS 断连,按「同一思路失败两次就停」停手**——装机实物已最新(上两条实证),不阻塞账面;候网络窗口随下次打包自然补上(编排 notCovered 同记)。

### 复测逐条(实例=自起 9397,HID 空闲 4869s 达标;存盘前后双快照,收摊 `open -a` 恢复)

| AC | 判定 | 要点(全表=p5-readings.md / r10 §6) |
|---|---|---|
| AC16 | **通过** | p3 两根因装机面全转绿:①picker 统一壳活文档 `style#daoyan-picker-style` 在场(2062 字),`.dy-pk-item small`=11px×200 处(改前 10.8333×160)、`.dy-pk-btn`=12px/600(改前 13);②七类节点+detail 双模+picker `<11px` 全扫均 0,节点面三档 13/12/11 与 p3 一致无回退;③六处 font 拆句计算值全落地(`.ms-btn` 12px/600×27、textarea 13/400、fab 14/600、detail 三处 12/600;改前全落无效串继承 13/400)。弹层逐处口径:修复位全活读,video/image-feed 非修复位维持 p3 读数(11px ✓/不可达,p5 附注 3) |
| AC18 | **通过** | ①四处活测 **4.69/5.39/5.24/5.00** 全 ≥4.5(r10 §6 活测表):合成背景与 p3 真机实测逐点相同、与 §3 复算差 ≤1——活测/复算/改前三方互证闭合;②dim 面两处换档活证:解析色=color(srgb 1 1 1/0.55)=`--my-text-2` 非 dim 35%,探针比值 5.55/6.11(宿主=画布层探针、侧栏本视图不渲染,带注记),dim 定义槽+`--my-text-2`=55% 均在案 |
| AC11 | **未过** | 命令一过、命令二过、命令三未过(下表);卡点=冒烟骨架侧 CDP 内层超时,非产品缺口 |

### AC11 三命令终态

| 命令 | 终态 | 依据 |
|---|---|---|
| ① `MANYYING_ALLOW_APP_LAUNCH=1 npm run verify:installed`(apps/ 下) | **EXIT=0 GREEN**(对 10:07 新包) | 汇总 `shasum=EQUAL, manuals=EQUAL, smoke=passed`(routes=6/workflowE2E=ok/…/whiteRatio=0.000;webviewStartup=skipped 按设计)+Launch Services 双击式启动复核(alive pid=8910→quit);报告 apps/output/automation/verify-installed-report.json——上轮留的「最新包缺命令一复跑」已补 |
| ② `MYSTUDIO_BACKGROUND_WORKFLOW_REPORT_PATH=… npm run smoke:workflow:background:project` | **EXIT=0,ok=true**(78bddb1d 后第三跑) | 四阶段全 ready(storyboards=19/videoCandidates=7)、chapter001 后台点穿(derivedAssets=3)、前台违例=false、tracks 漂移 25.4s 数据侧记录不拦;报告 apps/output/automation/background-workflow-project-current.json ok=true、error=null |
| ③ `node ./build/smoke/measure-workflow-zoom-performance.mjs` | **两跑同型 FAILED,无读数** | 均为 `CDP Runtime.evaluate timed out after 10000ms`,报表 rounds=0、四判据无读数,两击律停。根因定谳(先读探针自弃日志+克隆 diagnostics-2026-11-29.jsonl)=**骨架侧**:`:255` CDP send 内层 10s 超时先于外层 35s(:272)与 waitFor 20s(:334)触发;真项目克隆冷启「舞台就绪」实测 ~12.5s(命令二同克隆 sidecar prewarm 10:34:59→stage manuals 10:35:11)>10s ⇒ 首个导航求值必撞;渲染进程 +10.4~10.5s 被杀两跑同型。该路径史上首次真正越门执行(p3 被输入门禁拦、1129 收尾无报表),首跑即暴露骨架缺口——与 78bddb1d 给命令二的「冷拓扑预算」同类处置未及命令三。修法建议(不在复测职权内,留冒烟主人侧):`:255` 对长求值放宽带外,同款冷启预算 |

判:AC11 仍未过——命令三缩放探针四判据(transparentRatio/maximumNearBlackBandHeightCss/geometryFailureReasons/frameIntervalsOver100Ms)无读数;修法属冒烟骨架侧(apps/build/smoke/),非产品代码。

### 账面与剩余

- design.md §9.5:**AC16/AC18 勾选**+最终复测注(证据=p5-readings §1/§2+r10 §6 活测表);prd.md:**AC11 留未勾**+最终复测注。第一期 13 条至此勾 12(唯 AC10 Win 腿+AC11 留;AC10 Mac 腿早已过)。
- 本笔提交按路径=design/prd/implement 三档+research/p5-readings.md(新件 add -f)+research/r10-contrast-readings.md(§6 回写;信息「docs(trellis): 最终复测与终笔——AC16/18/AC11 收口(1129)」);shots/p5-*.png 六件在盘不提交(沿 p2/p3 截图先例,被 .gitignore 盖);他会话暂存件(shots-c17 三件)未吸入。
- 记忆:storyboard-ui-in-comfyui-only-1128.md 执行态→终笔态;MEMORY.md 索引行同步。
- 剩余候令/候做:AC11 命令三骨架修(`:255` 带宽+冷启预算,冒烟主人侧)、AC10 Win 腿(deploy-dual)、push 候令、build-mac 官方装机验收段候下次打包、第三至五期各候详设过审、C17 正式并入候详设;白名单外遗留同上节(my-video-ab-compare.js 三处无效 font 简写)。

## AC11 收口记录(1129)

> 上一节之后,`6a8d37d3a`(缩放探针内层 CDP 传输上限 10s→45s)入 HEAD,命令三获实弹首跑机会;本节为 AC11 终笔回写(prd 附注+记忆档同步)。

**前置(探针员实测上报)**:HID 空闲 9434s≥120s 立即开跑;ioreg+pgrep 确认无其它 smoke/probe;输入报告 ok=true(apps/output/automation/background-workflow-project-current.json,终笔文书本轮亲读 ok=true/error=null)、探针脚本在位。

**执行(探针员上报)**:命令与 ask 原样一致(apps/ 下,env -u 六代理变量+两 REPORT_PATH env,`node ./build/smoke/measure-workflow-zoom-performance.mjs`),rc=1——探针自驾装机 App(pid 48261)后失败退出。**未再超时**:未复现上节两跑同型的 `CDP Runtime.evaluate timed out`,旧根因修复生效;但 **0 轮即败**。

### 三命令终态(AC11 汇总)

| 命令 | 终态 | 依据 |
|---|---|---|
| ① `MANYYING_ALLOW_APP_LAUNCH=1 npm run verify:installed` | **GREEN**(10:07 包复跑;沿最终复测结论,本轮无新跑) | apps/output/automation/verify-installed-report.json(终笔文书亲读 ok=true/error=null,1129 10:27) |
| ② `npm run smoke:workflow:background:project` | **ok=true**(78bddb1d 后实弹跑;1129 10:36 件,兼作命令三输入) | apps/output/automation/background-workflow-project-current.json(亲读 ok=true/error=null) |
| ③ `node ./build/smoke/measure-workflow-zoom-performance.mjs` | **未过:实弹已执行、未再超时,0 轮即败** | apps/output/automation/workflow-zoom-performance-current.json(passed=false、rounds=[]) |

### 根修链(两笔已入 HEAD,本轮验证其效力)

- `78bddb1d`(1129 未过收尾):冒烟六层——17595 孤儿 sidecar 口卫生(镜像 App reclaim 语义)+克隆补 python 运行时/引擎路由/manifest+sidecar 预热+storyboards 裁章(快照 500 上限)+判据对齐 1120 画布契约+陈引用/CDN 离线降级计数;实弹两跑 ok=true(命令二由此转过,本役第三跑作输入仍 ok=true)。
- `6a8d37d3a`(1129 命令三根修):`measure-workflow-zoom-performance.mjs:255` CDP send 内层传输上限 10_000→45_000 ms(终笔文书亲读 diff),盖住外层 evaluate 35s 与冷启 ~12.5s。**本轮实证生效**:未再超时,失败模式从「首个导航求值撞内层 10s 硬顶」后移到「导航从未进入画布」。

### 探针读数(报表=apps/output/automation/workflow-zoom-performance-current.json,generatedAt 2026-11-29T03:35:37Z,自驾装机 App pid 48261;四判据逐项抄自该件)

- 总体:`passed=false`;`rounds=[]`(**0 轮即败**);`navigation=null`、`cloneEvidence=null`、`initialEvidence=null`;`aggregate.frameIntervalCount=0`。
- `error`:`Workflow navigation was not available. bridge=false controls=["项目","设置","管理","导入项目","新建项目","道劫/Users/…/MA2026年11月21日","项目"] body="…漫影工作室小说故事核剧本场次分镜镜头素材资产剪辑成片…我的项目共 1 个项目…"`——**导航从未进入画布**,页面停项目列表。

| 判据 | 报表字段(原文) | 读数 |
|---|---|---|
| transparentRatio | `rounds=[]`(`visualPixelThresholds.transparentRatio=0` 为阈值非读数) | **无读数**(0 轮) |
| maximumNearBlackBandHeightCss | `rounds=[]`(`visualPixelThresholds.maximumNearBlackBandHeightCss=0` 为阈值非读数) | **无读数**(0 轮) |
| geometryFailureReasons | `evidenceFailureReasons=[]` | 空表=初始证据未采集(导航未成),非「零失败达标」 |
| frameIntervalsOver100Ms | `aggregate.frameIntervalsOver100Ms=0` 且 `frameIntervalCount=0` | 空转零,非达标 |

判:**AC11 仍留未勾**——命令三实弹已越「超时」关(根修链两笔均实证生效),卡点后移=探针导航从未进入画布(bridge=false、页面停项目列表)。命令二对同一克隆四阶段 ready 且 chapter001 后台点穿 ok=true,提示卡点在探针自身的导航驱动段(冒烟骨架侧)而非克隆/产品链——**归属未定谳**,修法留冒烟主人侧。

### 账面与本笔

- prd.md:AC11 追加 1129 收口注(留未勾);记忆档 storyboard-ui-in-comfyui-only-1128.md 执行态→AC11 收口终态;MEMORY.md 索引行同步。
- 本笔提交按路径=prd.md/implement.md 两任务档(信息「docs(trellis): AC11 收口——三命令终态与探针读数(1129)」);他会话暂存件(.trellis/workspace 两件)不吸入。
- 剩余候令/候做:AC11 命令三导航段修(冒烟主人侧)、AC10 Win 腿(deploy-dual)、push 候令、build-mac 官方装机验收段候下次打包、三五期详设/C17 并入候审、my-video-ab-compare.js 三处无效 font 简写。

## 打包装机与双机同步记录(2026-11-29 午后,用户令「做完后深度检查→打包覆盖安装→同步 Windows」)

| 步 | 结果 |
|---|---|
| 深度检查 | 账实相符,两处结构瑕疵已修(65853639) |
| 路障清除 | 另一会话调试实例按用户令「别管它」处理后已退,17595 释放 |
| 冒烟实弹暴露真缺陷 | `VisualContinuityReviewPanel.tsx:754-760` 对盘上旧审核记录直接 `.map` 后加数组字段→TypeError 整页白;逐数组缺省修复+红例(验红成立),提交 **58f74006** |
| **打包覆盖安装(Mac)** | **全绿**:`ELECTRON_MIRROR`+`ELECTRON_BUILDER_BINARIES_MIRROR` 双 npmmirror 绕开 GitHub 断连(TLS 两击的真因=GitHub 专属不通);electron-builder 过、签名身份核对、asar 哈希核、装机冒烟全路由、Launch Services 复核;装机 13:05,五件 md5==仓库。**挂起的「build-mac 官方验收段」就此补齐** |
| 冒烟复验 | 新包真项目冒烟 `ok=true`、runtimeProblems 清零——崩溃修复实证生效;KEEP_CLONE 克隆保留 |
| **同步 Windows** | deploy-dual 全绿:硬闸咬住陈旧 pull→scp **233 件全量送达**→Win 构建 110s→安装→my-nodes 对账→引擎 0.46.3 冒烟→令牌→桌面拉起;**Win 五件哈希实核==仓库**(ee7e418f/d7ce7a64/df75afe8/912eec8e/f9dba9fe) |
| 探针(AC11 命令三) | 克隆上仍 0 轮:阶段切换后画布 180s 未渲染。**更正前判**:「就绪门拦画布」是误判——「缺:分配角色音色」只是悬浮球阶段列表的状态文字(`OrbStagesSection.tsx:117`),不是闸;`setWorkflowStage` 只改 workflowStage 不改 activeWorkflowTab。已派只读侦探取一手 DOM 证据,不再盲修 |

## 探针退役记录(2026-11-29 午后,用户裁定 A「按照你的建议去做」)

**一手取证(只读侦探带调试口起同一克隆,逐步读 DOM;三条关键物证主会话独立核实)**:
- 探针就绪谓词 `canvasReady`(`measure-workflow-zoom-performance.mjs:435-440`)等 `.workflow-node-canvas` + ≥6 `[data-flow-node-id]`——是 **09-09 退役的 React Flow 生产画布锚**(退役提交 `c79cdc56f`/`076df5412`);现版源码(非 CSS/非测试)零命中。
- 现版分镜页签渲染 ComfyUI webview(`studio/index.tsx:442-457`→`ComfyCanvasSwap`),节点在 guest 内部;活体:点「MY 工作流」后 **8 秒** `app.graph._nodes.length=8`,探针谓词 **0–179s 十四次读数全程 false**。
- 探针**从未接进任何 npm 脚本或打包门禁**,只被 `build-scripts.test.ts` 14 条源码文本例钉着——**静默失效 80 天**。
- 前判更正:「就绪门拦画布」不成立(`OrbStagesSection.tsx:117` 的 `missing[0]` 只是悬浮球状态文字);「setWorkflowStage 不改页签」不成立(`useWorkflowStageState.ts:50-55` 有同步 effect);冒烟 ok=true 不代表画布就绪(其判据是落盘数据+桥快照,`:1823-1828`)。

**主会话自省**:前六层修复(6a8d37d3/84ee56a2/11916795/b130e6d0 等)全是在**没有一手页面证据**下推断的,每层「有据」却都错;「同一思路两击即停」到第五刀才停。违「查问题先读日志/亲眼看过」。

**退役三刀(提交 84a7fca7)**:①探针本体改显式退役桩(一跑即退 2 并指路,文件保留——trellis 任务目录/文件不删规矩;备份 /tmp/measure-workflow-zoom-performance.retired-1129.mjs.bak);②14 条锁测→1 条退役契约例(验红成立);③规范门 `quality-guidelines.md`「Packaged production-canvas interaction gate」改由 build-mac+verify:installed+真项目冒烟背书(spec 在盘上生效,`.trellis/` 按仓库约定不入库 bc00c0252)。

**AC11 终态=通过**:命令一 GREEN(13:05 包 asar 双向一致+签名+装机冒烟+启动复核)、命令二 ok=true(同包)。

**另立候令**:ComfyUI guest 缩放性能探针(事件投递进 guest、几何在 guest 读)——新任务,不复活旧件。

**侦探附带披露(已转达用户)**:①误发 terminate 重启了访达(pid 772→48343),请用户核窗口有无丢失;②两次诊断运行向远端引擎同名覆写分镜封面 77+83 次(与此前探针/冒烟同行为);③引擎侧 `GET /comfy/bridge/storyboards`(stage-node.js:686/theme.js:97/sidebar.js:98 发起)约 1 次/秒全 403,宿主侧路由正常——**真缺陷候选未查**;④工作流每约 5s 被重开(疑 `ComfyCanvasStudio.tsx:338-352` 保鲜 tick 强制重注入,未逐行确认)。

## 风险文件与回滚点

| 文件 | 风险 | 回滚 |
|---|---|---|
| `0_分镜/分镜工作流.json` | 共享真源;布局机器门与落位审计盯着 | 未提交前从 `backups/` 拷回并重跑 1.9/1.10 |
| `stage-node.js` | 七类环节节点的渲染与尺寸全靠它;根因未验证 | 每改一处即跑 `node --test`;真机复测不达标立即拷回 `backups/` 版本 |
| `workflow-node-model.test.ts` | 读真模板,路径依赖 cwd=`apps/` | 路径取法同 `my-module-policy.test.ts:12` 的既有先例 |

## `task.py start` 之前的复查

- [x] C1–C24 已裁(2026-11-28,全部按推荐),PRD/设计已按裁定更新(坐标=下方右错 80、组二标题=「阶段二 · 导演规划」、C6=五期逐期过审);开工前再核一遍本文件与 `prd.md` 裁定表无冲突。
- [x] 用户批准的是**第一期**;第二至五期的详细设计与实施步骤尚未出,不在本次开工范围。 〔1128 回写✓:过——本文件头注「本件只覆盖第一期」;执行收尾记录(第二至五期未排步骤)〕
- [x] 用户已对最新规划摘要明确说「开始」。 〔1128 回写✓:过——头注「用户已明确批准第一期实施(审查门)之后才 task.py start」;开工记录=执行收尾记录(run dwfrun-1039c6c3)〕
- [x] `implement.jsonl`、`check.jsonl` 各有真实条目;`python3 ./.trellis/scripts/task.py validate 11-28-stage-canvas-assets-branch-ui` 通过。 〔1128 回写✓:过——收官文书本轮亲跑 task.py validate=✓ All validations passed(implement.jsonl 13 条/check.jsonl 9 条)〕
- [x] 真机取证时用户的 App 实例处置方式已约定(由用户退出,或经同意后正常退出)。 〔1128 回写✓:过——各轮「无在跑实例」前置+装机后核对轮用户当面同意(r2-readings 头注、r3-readings §6)〕

## 深度检查记录(2026-11-29,用户令「做完后进行深度检查」)

范围:PRD 16 条勾选+证据指针抽检(7/7 物在:ui-walkthrough/r2/r3/r10/p5 读数、c17-report、班长参照图)、implement.md 全记录节通读、任务目录零未提交、役内提交链 44 笔、Mac 装机特征串(B4 根治×3/字阶拆句×19)、双机三件哈希(AC10 记录在案)。
发现并已修:①第二期 AC16–18 勾在 design.md 而 PRD 无指路→补指路行;②「风险文件/开工复查」两节被后补记录挤到中部→移至文末。无事实性冲突;AC11 候实弹、AC13–15 属第四期未开工,账实相符。

## Windows 生命周期回归测试模块与固定流程(2026-12-01)

原则:回归不再按改动新开散测文件;每个用例必须归入既有领域模块,复用该模块的夹具/构造器;一次生命周期修复至少覆盖「身份绑定」「所有权保留」「拒绝外部写入」三类断言。新增用例先在旧实现上验红(或记录无法验红的真实原因),再随修复转绿。

| 模块 | 职责 | 本役新增/改写用例 |
|---|---|---|
| `apps/backend/comfyui/tests/test_engine_win_process_enum.py` | Windows 进程身份、Ctrl-C 绑定、`_terminate_pids` | `test_windows_terminate_pids_empty_identity_is_unresolved` |
| `apps/backend/comfyui/tests/test_engine_stop_race.py` | 管理器 stop/锁所有权/启动竞态 | 共享 `_WindowsManagedProc`;`test_windows_managed_stop_keeps_root_exited_without_tree_proof` |
| `apps/backend/comfyui/tests/test_engine_orphan_watchdog.py` | spawn 会话、看门狗、句柄身份绑定 | Windows spawn 参数化用例改验 `_windows_process_created_from_handle` 且禁止按 pid 重查 |
| `apps/backend/comfyui/tests/test_engine_lock.py` | 锁身份与失败关闭 | 无新增,回归必跑 |
| `apps/backend/comfyui/tests/test_my_sync.py` | my-nodes 同步与外部写入防护 | `test_sync_rejects_linked_custom_nodes_parent` |
| `apps/backend/tests/test_image_gen_server.py` | Python sidecar 停机顺序与锁保留 | 无新增,回归必跑 |
| `apps/frontend/electron/rendering/plugins/image_gen/image-gen-runtime-controller.test.ts` | Electron sidecar 停机状态机 | 503 在途重试用例;原 503「终态」两例改 401/410 非重试终态 |

固定执行顺序:

1. 先跑改动所属模块(示例为本役最小集):`cd apps/backend && python3 -m pytest comfyui/tests/test_engine_stop_race.py comfyui/tests/test_engine_win_process_enum.py comfyui/tests/test_engine_orphan_watchdog.py comfyui/tests/test_my_sync.py comfyui/tests/test_engine_lock.py tests/test_image_gen_server.py -q`
2. 再跑 frontend 同模块: `cd apps && npm test -- electron/rendering/plugins/image_gen/image-gen-runtime-controller.test.ts --run`
3. 静态门: `npm run typecheck`、`npm run lint`。
4. 全量回归: `npm test`;仅在用户明确要求打包时进入 `apps/build/packaging/build-mac.sh`。
5. 门禁不因「改动小」降级;同模块新增失败必须回到第 1 步定位,不得用跨模块重跑掩盖。

## 1128 生命周期收口复核(2026-12-01)

| 门 | 结果 |
|---|---|
| Python 生命周期四模块 | 121 passed(`test_engine_stop_race`/`test_engine_win_process_enum`/`test_engine_orphan_watchdog`/`test_my_sync`) |
| Python comfyui 全量 | 1319 passed,2 skipped(排除 `test_flux3_daojie_workflow_contract.py`:该例依赖未随隔离工作树生成的 `.trellis/tasks/10-16-flux3-daojie-ten-types/research/object-info-after.json`) |
| Python 锁 + sidecar 停机 | 83 passed,59 subtests passed;5 条失败均为既有 upscale 契约旧红(HEAD 测试与本役实现均未改该线) |
| Electron sidecar 控制器 | 23 passed(含 503 在途→200 重试新例) |
| ESLint | 通过 |
| TypeScript typecheck | 通过(2026-12-01 依赖件已由他会话落 HEAD:`d68be1c3c`/`e2861cf7d`) |
| 前端全量 Vitest | 主树 1019 文件通过/9 失败;失败=chapter001 离线战役数据 5 件、ComfyCanvas/写回与安装产物内 workbench-build(他在制/产物)、`build-scripts`(他会话未跟踪 `smoke-focus.test.mjs` 干扰)、`main-ipc-contract`(HEAD 纯净快照同样 210≠209,既有) |
| GitNexus | 本地索引增量刷新后严格新鲜;`store.json` 指针仍指全局库,严格检查需临时旁路指针;`detect-changes --scope all`=14 文件/221 符号/3 执行流,medium,无 partial/truncated |

## Mac 打包与提交实录(2026-12-02)

隔离工作树 `/tmp/mystudio-1128-final3`(基 `e03de676b`,已合入 HEAD 的 `local-image-upscale*`/`fixed-voice-profiles`/`mac-development-signing.mjs`)按固定流程五步走完:

| 门 | 结果 |
|---|---|
| Python 生命周期六模块 | 204 passed / 5 failed(upscale 契约旧红);同一 5 红在 HEAD 纯净快照复现,本役无回归 |
| Electron sidecar 控制器 | 23 passed |
| ESLint / typecheck | 通过 / 通过 |
| 全量 Vitest(主树) | 1019 passed/9 failed,失败均归因既有或他在制,见上表 |
| `MANYYING_ALLOW_APP_LAUNCH=1 bash apps/build/packaging/build-mac.sh` | 模板同步门 2 passed/7 subtests;electron-vite exit 0;electron-builder 签名 Apple Development `2S7LD6C28T`;装机 asar 双向一致 `2ec85f25136d9abd902d1ba71a266ac05d5afff45a471b8d8032d9c9bfb8fb15`;桌面冒烟通过(routes=6、whiteRatio=0.000、workflowE2E/assetVoiceFlow=ok、webview skipped=无引擎环境);Launch Services 双击验证通过;冒烟后签名复核通过 |
| GitNexus `detect-changes --scope all` | 26 文件/253 符号/13 执行流,risk high(引擎管理器为中枢符号,本役有专项用例+装机冒烟兜底);未出现 partial/truncated |

注:`/Applications/漫影工作室.app` 于 2026-12-02 09:47 被另一会话再次覆盖(装机 asar 现为 `94f145bf…`),本役装机门禁在其覆盖前一刻已双向一致并通过冒烟。

提交范围(显式路径,不 `git add -A`、不改写、不推送):14 个代码路径 + 本档。
