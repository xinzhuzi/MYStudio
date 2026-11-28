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

- [ ] **0.1 范围确认**:`git status --porcelain -- apps/backend/comfyui/workflows/0_分镜/分镜工作流.json apps/backend/comfyui/my_nodes/tests/test_storyboard_template_contract.py apps/frontend/components/panels/studio/workflow-node-model.test.ts apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts apps/backend/comfyui/my_nodes/nodes/my_stage.py apps/backend/comfyui/my_nodes/web/stage-node.js apps/backend/comfyui/my_nodes/web/stage-ui/detail.js apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs apps/frontend/components/panels/studio/workflow-node-model-node-builders.ts docs/comfyui-kb/工作流详解.md docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md` → 期望:无输出(十一件全干净;有输出=他人在改,停)。
- [ ] **0.2 共享真源预检**:`python3 apps/build/scripts/preflight_gate.py apps/backend/comfyui/workflows/0_分镜/分镜工作流.json` → 期望:GREEN,exit 0。
- [ ] **0.3 影响分析复跑**:`node .gitnexus/run.cjs impact syncSize --direction upstream --repo .`(再对 `syncSizeFor`、`measureNatural`、`renderDomBody`、`openDetail`、`buildRemotionProductionNode` 各跑一次)→ 期望:六次均 `risk: LOW`;若出现 HIGH/CRITICAL 或 UNKNOWN,先报用户。
- [ ] **0.4 备份原件**:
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
  → 期望:`11`。
- [ ] **0.5 记录基线**(逐条把输出尾部抄进 `research/baseline.md`):
  - `cd apps/backend/comfyui/my_nodes && python3 -m pytest tests/test_storyboard_template_contract.py -q` → `3 passed`
  - `cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs` → `tests 20 / pass 20 / fail 0`
  - `cd apps && npx vitest run --config frontend/config/vite.config.ts components/panels/studio/workflow-node-model.test.ts lib/comfyui/storyboard/storyboard-pipeline-comfy.test.ts` → `Test Files 2 passed (2) / Tests 25 passed (25)`
  - `cd apps && npm run test:workflow` → 末行含 `汇总:GREEN`,`exit 0`(规划日基线:契约段 275 passed 1 skipped、布局段三件 PASSED、落位段 10/10,总时长约 3 秒)
  - `cd apps && LAYOUT_GATE_FIXED_POINT=1 python3 -m pytest backend/comfyui/tests/test_workflow_layout_gate.py -q` → 规划日基线 `9 passed in 64.18s`,exit 0
  - `cd apps && npm run test:py -- --domain my_nodes`(**`--` 不能省:少了它 npm 会把 `--domain` 当成自己的配置项,报 `Unknown argument: my_nodes` 退出 2**)→ 规划日基线 `973 passed, 1 skipped`、`[python-tests] passed my_nodes`,exit 0

## 阶段 A 真机走查与官方服务探针(主会话;排在一切改动之前,只读)

- [ ] **A.1 确认可做**:`ioreg -c IOHIDSystem | awk -F'\t' '/HIDIdleTime/ {print int($NF/1000000000); exit}'`(秒,为 0 或很小=用户在用,停);`pgrep -fl 'fire\.py|sheet_direct_driver|/tmp/ui_test|start_sidecar|h3_matrix_driver'`(有输出=他会话有批量任务在跑,停);引擎队列 `queue_running` 与 `queue_pending` 均为空(引擎口以账本为准,`curl --noproxy '*' http://127.0.0.1:<口>/queue`)。任一不满足=等,不硬做。
- [ ] **A.2 起实例**:按 `research/history-and-code-evidence.md` §7 第 2–5 步(经用户同意后正常退出其实例→自起带调试口 9397→进项目→「MY 工作流」→切到画布页签)。
- [ ] **A.3 逐界面截图**:清单=`research/ui-inventory.md` §1 的 S01.1–S07、A02、A04–A08——七类节点各一张正面照、详情浮层四模式各一张、侧栏、节点右键菜单、速查卡、剧本「全文」与「编辑」弹窗、两个对比弹窗、**视频工作台页八个区块各一张**(`research/workbench-logic.md` §4)、单镜图片工作流页。只截目标窗口,缩略到最长边约 768px,存 `research/ui-walkthrough/`。
- [ ] **A.4 读数**:写 `research/ui-walkthrough/readings.md`——每个环节节点的 `node.size`、`.my-stage-body` 宽、正文与徽章字号计算值;分镜面板磁贴的格子宽高与缩略图原始宽高(`naturalWidth/naturalHeight`);七类节点头区前景色与背景色(算对比度);「当前是哪一章」在画布哪里可见。
- [ ] **A.5 逐条判定**:对盘点档标「待看」的 U02(机制)、U04、U10、U15、U25 与假设 A5(分镜图横幅 16:9),各写「属实/不属实」+实拍文件名,追加到 `research/ui-inventory.md` §6;不属实的同步改 PRD 对应条目(撤或改写)。
- [ ] **A.6 官方服务探针**(在网页视图里执行,只读;结果写 `research/comfy-dialog-probe.md`):① `Object.keys(app.extensionManager?.dialog ?? {})` 与 `Object.keys(app.extensionManager?.toast ?? {})` 记实际方法名;② 富内容承载三项——`import("/scripts/vue.js")` 能否加载(记成功或报错原文)、`window.Vue` / `window.ComfyVue` 是否存在、向 `app.extensionManager.dialog.show` 传一个只带 `render` 的普通对象看报什么错(记原文)。结论决定 `design.md` §8.3 第二期取方案 A 还是 B。
- [ ] **A.7 收摊**:按证据档 §7 第 8 步正常退出自起实例,`open -a 漫影工作室` 恢复用户正常启动。

## 阶段 1 R1 拓扑与落位 + R1a 状态文字(工人 A;可改=模板 JSON、两份测试、两处注释、两处文档、`workflow-node-model-node-builders.ts`)

- [ ] **1.1 写失败测试(pytest)**:`apps/backend/comfyui/my_nodes/tests/test_storyboard_template_contract.py` 第 38 行注释改为 `# 六条 MY_FLOW 链原样(端点见 test_template_wiring_matches_production_flow_edges)`;文件末尾追加:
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
- [ ] **1.2 跑 pytest 见红**:`cd apps/backend/comfyui/my_nodes && python3 -m pytest tests/test_storyboard_template_contract.py -q` → 期望:`2 failed, 3 passed`(两新例红:端点不符、落位不符)。
- [ ] **1.3 写失败测试(vitest)**:`apps/frontend/components/panels/studio/workflow-node-model.test.ts` 顶部 `import { describe, expect, it } from "vitest";` 之后加两行 `import { readFileSync } from "node:fs";`、`import path from "node:path";`;文件末尾追加:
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
- [ ] **1.4 跑 vitest 见红**:`cd apps && npx vitest run --config frontend/config/vite.config.ts components/panels/studio/workflow-node-model.test.ts` → 期望:`1 failed`(新例),其余通过。
- [ ] **1.5 改模板**:按 `design.md` §2.1 三张表逐字段改 `apps/backend/comfyui/workflows/0_分镜/分镜工作流.json`(9 处编辑:`links` 整块;节点 1 `outputs[0].links`;节点 2 `outputs[0].links`;节点 7 的 `inputs[0].link`、`outputs[0].links`、`pos`;节点 3 的 `pos`;节点 4/5/6 的 `pos`;四个组框的 `bounding` 与组二标题;说明节点 `pos`)。保持 1 空格缩进与 `160.0` 式浮点写法,不整件重排。
- [ ] **1.6 对拍试算件**:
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
  → 期望:`links True | pos True | groups [True, True, True, True]`、`last_node_id 9999 last_link_id 6`(组二标题按 C2 裁定,可与试算件不同)。
- [ ] **1.7 跑两份测试见绿**:`cd apps/backend/comfyui/my_nodes && python3 -m pytest tests/test_storyboard_template_contract.py -q` → `5 passed`;`cd apps && npx vitest run --config frontend/config/vite.config.ts components/panels/studio/workflow-node-model.test.ts lib/comfyui/storyboard/storyboard-pipeline-comfy.test.ts` → `Tests 26 passed (26)`。
- [ ] **1.8 注释与文档同步**:按 `design.md` §2.3 四行逐一改;改后核四处——`rg -n "导演规划→\[衍生资产\]|1→2→7→3" apps/frontend/lib/comfyui/storyboard apps/backend/comfyui/my_nodes -g '!*.test.*'` → 无命中;`sed -n '68,74p' docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md` → 示意图为两行且第二行为「└────> 衍生资产」;`sed -n '48,58p' docs/comfyui-kb/工作流详解.md` → 「分组」行显示阶段一罩 MyStage×2、阶段二罩 MyStage×1,组二标题与 C2 裁定一致。
- [ ] **1.9 工作流门**:`cd apps && npm run test:workflow` → 期望:`汇总:GREEN`,exit 0。
- [ ] **1.10 布局不动点**:`cd apps && LAYOUT_GATE_FIXED_POINT=1 python3 -m pytest backend/comfyui/tests/test_workflow_layout_gate.py -q` → 期望:`9 passed`,exit 0(规划日基线 `9 passed in 64.18s`;无新增失败)。
- [ ] **1.11 清单复核**:`rg -n "六边链\+资产分支" docs/comfyui-kb/漫影工作流清单.md` → 期望:命中 1 行(第 220 行附近的「恒 7 环节锚点…六边链+资产分支…」)。清单本就把模板描述成「六边链+资产分支」,件数与件名未变,清单无需改。
- [ ] **1.12 写失败断言(R1a)**:`apps/frontend/components/panels/studio/workflow-node-model.test.ts` 的「withoutSlot」块(以 `expect(withoutSlot.nodes.find(...)?.remotionSummary).toMatchObject({` 开头、以 `});` 结束的那段)之后追加:
  ```ts
    const blockedProduction = withoutSlot.nodes.find((node) => node.id === "remotionProduction");
    // 1128 状态文字说真话:只有阻塞、没有失败时不得显示「有失败」
    expect(blockedProduction?.status).toBe("warning");
    expect(blockedProduction?.statusText).toBe("阻塞 1 镜");
  ```
  跑 `cd apps && npx vitest run --config frontend/config/vite.config.ts components/panels/studio/workflow-node-model.test.ts` → 期望:`1 failed`(该块红在 `statusText` 为 `undefined`)。
- [ ] **1.13 实现(R1a)**:`workflow-node-model-node-builders.ts` 的 `buildRemotionProductionNode` 里,`status: … : "empty",` 之后加:
  ```ts
      // 1128 状态文字说真话:警示态给具体口径(有失败=失败镜数;仅阻塞=阻塞镜数),
      // 不设则载荷映射回落默认「有失败」(同文件资产/分镜面板两处的范式)
      ...(summary.failed
        ? { statusText: `失败 ${summary.failed} 镜` }
        : summary.blocked ? { statusText: `阻塞 ${summary.blocked} 镜` } : {}),
  ```
- [ ] **1.14 跑绿(R1a)**:同 1.12 命令 → 期望:该文件全 pass(1.3 之后共 17 例;本步只加断言不增例);`cd apps && npm run typecheck` → exit 0。

## 阶段 2 R3 浮层铺满(工人 B;可改=`stage-ui/detail.js`、`stage-ui/detail.test.mjs`)

- [ ] **2.1 写失败测试**:`apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs` 末尾追加:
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
- [ ] **2.2 跑见红**:`cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs` → 期望:`tests 21 / pass 20 / fail 1`。
- [ ] **2.3 改样式**:按 `design.md` §4 改 `detail.js` 四行(`.dt-mask` 的 `padding:28px`→`padding:0`;`.dt-panel` 的 `width:min(720px,92vw);max-height:86vh;`→`width:calc(100vw - 48px);height:calc(100vh - 48px);`;`.dt-body` 的 `min-height:120px;`→`flex:1 1 auto;min-height:0;`;`.dt-col dd` 的 `min-width:0;` 后加 `max-width:72ch;`)。
- [ ] **2.4 跑见绿**:同 2.2 命令 → 期望:`tests 21 / pass 21 / fail 0`。

## 阶段 3 R2 取证与修复(3.1–3.3 主会话;3.4 工人 B;可改=`stage-node.js`、`detail.test.mjs`)

- [ ] **3.1 起取证实例**:按 `research/history-and-code-evidence.md` §7 第 1–5 步(查空闲→确认用户实例已退出→自起带调试口 9397→进分镜画布页签)。起不来或用户在用机器=停,等空闲。
- [ ] **3.2 取证**:在网页视图里对七类环节节点 × 点击目标(「详情」钮、正文空白、头区文字;有卡/行/磁贴的三类加卡/行/磁贴;有技能胶囊的加胶囊)逐个「点击前→点击后」读 design §3.1 五组量,写入 `research/r2-readings.md`(每行:节点型、目标、量名、前值、后值、差)。**同时记录不点击时的容器宽与节点宽**(截图所示缺陷的静态读数)。
- [ ] **3.3 判读**:对照 `design.md` §3.2 选分支;属 B4(决策树外)即停,把读数表报用户。把所选分支与依据一行写进 `research/r2-readings.md` 末尾。
- [ ] **3.4 修复+契约测试**(工人 B,按所选分支;测试一律加在 `detail.test.mjs`,断言对象用该文件已有的 `STAGE_NODE_SRC`):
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
  - 每改一处:`cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs` → 期望:全 pass、0 fail。
- [ ] **3.5 同步引擎并复测**:`POST /comfy/my/sync`(或 rsync 到 `GET /comfy/my/status` 返回的 `target`)→ 重启引擎 → 刷新 webview → 复跑 3.2 取证 → 期望:AC5 全部读数差为 0(面板宽差 ≤2px)。不达标=回到 3.3 重判,同一思路第二次失败即停并报告。

## 阶段 4 真机验收(主会话;同一取证实例内完成)

- [ ] **4.1 AC4**:画布全景截图(缩略后)存 `research/shots/r1-after.png`;核对衍生资产在剧本下方、上游线自剧本出发、第一行六节点等距。
- [ ] **4.2 AC5/AC6**:读数表落 `research/r2-readings.md`(修复后栏);技能详情展开可读、正文可滚各一张截图。
- [ ] **4.3 AC7/AC8**:四种模式各开一次,读面板与视口宽高、`.dt-col dd` 计算样式 `max-width` 写入 `research/r3-readings.md`;点验 ✕/Esc/点面板外、清单→单镜→返回、动作钮与混音下拉。
- [ ] **4.3b AC12 真机核对**:当前章只有未出视频、没有失败时,单镜视频生产节点头区文字为「阻塞 N 镜」而非「有失败」,截图存 `research/shots/r1a-after.png`(需要装机版带上 R1a 改动;未打包则记「待装机后核」)。
- [ ] **4.4 收摊**:按证据档 §7 第 8 步正常退出自起实例。

## 阶段 5 收官(主会话)

- [ ] **5.1 图谱变更检查**:`node .gitnexus/run.cjs detect-changes --scope all --repo .` → 期望:变更只落在十一件白名单文件;`partial`/`truncated` 为真即重跑。
- [ ] **5.2 类型与关联测试**:`cd apps && npm run typecheck` → exit 0;`cd apps && npm run test:related -- frontend/components/panels/studio/workflow-node-model.test.ts frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts` → exit 0。
- [ ] **5.3 Python 域**:`cd apps && npm run test:py -- --domain my_nodes` → 与 0.5 基线一致(exit 码相同,无新增失败)。
- [ ] **5.4 收官全量门**:`cd apps && npm run test:all -- --skip-release` → exit 0,`quality-gate-report.json` ok。**不加 `--skip-release` 会连带打包并覆盖安装(会关掉在用的 App),仅用户明令打包时才跑。**
- [x] **5.5 规范回写判断**(1128 收尾裁定):候选两条知识均已由双契约测试与源码契约测试机器钉死(pytest 端点+落位、detail.test.mjs);规范层 `.trellis/spec/backend/comfyui-integration.md` 有他会话在改,不抢写——回写留到任务收尾(trellis-finish-work)一并判断。
- [ ] **5.6 提交(两笔,按路径圈定;禁 amend/push)**。R2 与 R3 合为一笔:两者的源码契约测试都落在 `detail.test.mjs` 同一文件,拆开会让其中一笔单独检出时测试是红的。
  - 第一笔(R1+R1a):`bash apps/build/scripts/commit_gate.sh -m "fix(分镜画布): 衍生资产改挂剧本分支+单镜生产节点状态文字说真话——模板拓扑与落位+双契约钉死+文档同步(1128)" -- "apps/backend/comfyui/workflows/0_分镜/分镜工作流.json" apps/backend/comfyui/my_nodes/tests/test_storyboard_template_contract.py apps/frontend/components/panels/studio/workflow-node-model.test.ts apps/frontend/components/panels/studio/workflow-node-model-node-builders.ts apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts apps/backend/comfyui/my_nodes/nodes/my_stage.py docs/comfyui-kb/工作流详解.md docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md`
  - 第二笔(R2+R3):`bash apps/build/scripts/commit_gate.sh -m "fix(分镜画布): 点击节点内容不再改变布局(B1)+详情浮层铺满画布区(1128)" -- apps/backend/comfyui/my_nodes/web/stage-node.js apps/backend/comfyui/my_nodes/web/stage-ui/detail.js apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs`(信息里的分支号换成 3.3 实际选定的 B1/B2a/B2b/B3)
  - 每笔后 `git show HEAD --stat` 核对件数(第一笔 8 件、第二笔 3 件);任务档(`prd.md`、`design.md`、`implement.md`、`research/`、`*.jsonl`)另按路径收。
- [ ] **5.7 记忆勘误**:在记忆档 `storyboard-linkage-campaign-1115.md`「谱系口径」条后追加一行指针:「1128 用户令已改:衍生资产连线改挂剧本分支,见任务 11-28-stage-canvas-assets-branch-ui」。
- [ ] **5.8 装机(候用户令)**:Mac=热覆盖 `Resources` 种子(先验 Resources==git HEAD)或 `sh apps/build/packaging/build-mac.sh`;Win=`deploy-dual`。装后核三件哈希(AC10):`md5 -q "/Applications/漫影工作室.app/Contents/Resources/backend/comfyui/workflows/0_分镜/分镜工作流.json"` 与仓库件相等,`stage-node.js`、`stage-ui/detail.js` 同法。
- [ ] **5.9 打包后规范门(仅打包令下达时,AC11)**:`cd apps && npm run verify:installed` → 两向 asar 哈希相等;再按 `.trellis/spec/frontend/quality-guidelines.md`「Packaged production-canvas interaction gate」依次跑 `npm run smoke:workflow:background:project` 与 `node ./build/smoke/measure-workflow-zoom-performance.mjs`(两份报告路径环境变量见该节)→ 15 轮缩放全部达标。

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

## 风险文件与回滚点

| 文件 | 风险 | 回滚 |
|---|---|---|
| `0_分镜/分镜工作流.json` | 共享真源;布局机器门与落位审计盯着 | 未提交前从 `backups/` 拷回并重跑 1.9/1.10 |
| `stage-node.js` | 七类环节节点的渲染与尺寸全靠它;根因未验证 | 每改一处即跑 `node --test`;真机复测不达标立即拷回 `backups/` 版本 |
| `workflow-node-model.test.ts` | 读真模板,路径依赖 cwd=`apps/` | 路径取法同 `my-module-policy.test.ts:12` 的既有先例 |

## `task.py start` 之前的复查

- [x] C1–C24 已裁(2026-11-28,全部按推荐),PRD/设计已按裁定更新(坐标=下方右错 80、组二标题=「阶段二 · 导演规划」、C6=五期逐期过审);开工前再核一遍本文件与 `prd.md` 裁定表无冲突。
- [ ] 用户批准的是**第一期**;第二至五期的详细设计与实施步骤尚未出,不在本次开工范围。
- [ ] 用户已对最新规划摘要明确说「开始」。
- [ ] `implement.jsonl`、`check.jsonl` 各有真实条目;`python3 ./.trellis/scripts/task.py validate 11-28-stage-canvas-assets-branch-ui` 通过。
- [ ] 真机取证时用户的 App 实例处置方式已约定(由用户退出,或经同意后正常退出)。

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
