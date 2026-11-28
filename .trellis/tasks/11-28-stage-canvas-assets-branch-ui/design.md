# 设计:分镜阶段 ComfyUI 内 UI 全面整治(第一期详细设计 + 第二至五期方向,2026-11-28)

> 需求与验收见 `prd.md`,证据见 `research/history-and-code-evidence.md` 与 `research/ui-inventory.md`,取舍过程见 `research/grill-log.md` 与 `research/grill-log-post-production.md`。行号为本日仓库工作树实读。C1–C24 已于 2026-11-28 全部按推荐裁定(用户「都按照你的推荐落实到trellis任务文档中吧」),本文即按裁定书写;裁定表见 `prd.md`「裁定记录」。**§2–§7 是第一期(可执行级);§8 是第二至五期(方向级,各期开工前另出详细设计并过审)。**

## 1. 边界与总览(第一期)

| 改动线 | 主改件 | 性质 | 依赖 |
|---|---|---|---|
| R1 拓扑与落位 | `apps/backend/comfyui/workflows/0_分镜/分镜工作流.json` + 两处契约测试 + 四处注释/文档 | 数据(模板 JSON)与测试,无运行代码逻辑变化 | C1、C2(已裁) |
| R2 点击不跳 | `apps/backend/comfyui/my_nodes/web/stage-node.js` + 源码契约测试 | 自研引擎前端扩展 | C3(已裁);**先真机取证** |
| R3 浮层铺满 | `apps/backend/comfyui/my_nodes/web/stage-ui/detail.js` + 源码契约测试 | 自研引擎前端扩展样式 | C4(已裁) |
| R1a 单镜生产节点状态文字 | `apps/frontend/components/panels/studio/workflow-node-model-node-builders.ts` + 一处 vitest 断言 | App 侧载荷构建(补一个字段) | 无(§7) |
| AC0 真机走查 + 官方服务探针 | 只读;产物落 `research/` | 取证 | 用户空闲窗口 |

各线的文件面互不重叠:R1 与 R3 可并行施工;R2 的取证需要真机,可与其他线并行准备。第一期**不改** ComfyUI 前端包、不改 App 的注入契约(`applyStageInjections`)、不改布局规范与 node-graph 技能工具。

波及面(GitNexus impact,2026-11-28 实跑):`syncSize`/`syncSizeFor`/`measureNatural`/`renderDomBody`(`stage-node.js`)、`openDetail`(`detail.js`)、`buildRemotionProductionNode`(`workflow-node-model-node-builders.ts`)均 `risk: LOW`,直接调用者 1–3 个、受影响执行流 ≤1。

## 2. R1 拓扑与落位

### 2.1 模板改动(`分镜工作流.json`,手改字段值,保持现有 1 空格缩进、键序与浮点写法)

**连线**(`links`,行 354–403;元素格式 `[id, 起点id, 起点槽, 终点id, 终点槽, 类型]`):

```json
[1, 1, 0, 2, 0, "MY_FLOW"], [2, 1, 0, 7, 0, "MY_FLOW"], [3, 2, 0, 3, 0, "MY_FLOW"],
[4, 3, 0, 4, 0, "MY_FLOW"], [5, 4, 0, 5, 0, "MY_FLOW"], [6, 5, 0, 6, 0, "MY_FLOW"]
```

即:链 2 由「导演规划→衍生资产」改为「剧本→衍生资产」;链 3 由「衍生资产→分镜表」改为「导演规划→分镜表」。连线 id 1–6 不变,`last_link_id` 仍为 6。

**槽位登记**(两端必须与链表互指):

| 节点 | `inputs[0].link` | `outputs[0].links` |
|---|---|---|
| 1 剧本 | 无入槽(现状) | `[1, 2]`(原 `[1]`) |
| 2 导演规划 | `1` | `[3]`(原 `[2]`) |
| 7 衍生资产 | `2`(原 `3`) | `[]`(原 `[3]`) |
| 3 分镜表 | `3`(原 `3`,起点已变) | `[4]` |
| 4 / 5 / 6 | `4` / `5` / `6`(不变) | `[5]` / `[6]` / `[]` |

**位置**(`pos`):

| 节点 | 现 | 新 |
|---|---|---|
| 7 衍生资产 | `[2000.0, 100.0]` | `[160.0, 960.0]` |
| 3 分镜表 | `[2960.0, 100.0]` | `[2000.0, 100.0]` |
| 4 分镜面板 | `[3920.0, 100.0]` | `[2960.0, 100.0]` |
| 5 单镜视频生产 | `[4880.0, 100.0]` | `[3920.0, 100.0]` |
| 6 视频工作台 | `[5840.0, 100.0]` | `[4880.0, 100.0]` |
| 9999 说明节点 | `[80.0, 960.0]` | `[1010.0, 960.0]`(第二行空位,与组二左缘、衍生资产顶边对齐) |

1 剧本 `[80.0, 100.0]`、2 导演规划 `[1040.0, 100.0]` 不动;七节点 `size` 仍为 `[760, 680]`。

**组框**(`groups`,行 404–457;`bounding = [x, y, 宽, 高]`,按留白 左30/上50/右30/下30 包住成员):

| 组框 | 现 | 新 |
|---|---|---|
| 阶段一 · 剧本创作与立意 | `[50, 50, 820, 760]` | `[50, 50, 900, 1620]`(成员:剧本、衍生资产) |
| 阶段二 · 导演规划 | `[1010, 50, 1780, 760]` | `[1010, 50, 820, 760]`(成员:导演规划) |
| 阶段三 · 分镜拆解与网格规划 | `[2930, 50, 1780, 760]` | `[1970, 50, 1780, 760]`(成员:分镜表、分镜面板) |
| 阶段四 · 视频生产与剪辑成片 | `[4850, 50, 1780, 760]` | `[3890, 50, 1780, 760]`(成员:单镜视频生产、视频工作台) |

**不变项**:`last_node_id` 9999、`extra.ds`(图幅与现状同高,默认视口够用;真机核对 AC4 时若显示不全再调)、`templates.note`、各节点 `order`/`color`/`bgcolor`/`title`(运行时被注入覆盖)。

试算件:`research/proposed-template-simulation.json`(机器门 11 项全 0;图幅 6580×1630 → 5620×1630)。

### 2.2 契约钉死(防再次接错)

- **pytest** `apps/backend/comfyui/my_nodes/tests/test_storyboard_template_contract.py`:保留「7 锚点、6 条 MY_FLOW」例并更正注释;新增两例——①连线端点集合(以环节 key 表达)且两端槽位登记与链表互指一致;②衍生资产落位 `[160.0, 960.0]`、第一行六节点同 y 且相邻 x 差恒 960、说明节点 `[1010.0, 960.0]`。
- **vitest** `apps/frontend/components/panels/studio/workflow-node-model.test.ts`:新增一例,读真模板(`path.resolve(process.cwd(), "backend/comfyui/workflows/0_分镜/分镜工作流.json")`,cwd=`apps/`,同 `my-module-policy.test.ts:12` 的取法),把 `PRODUCTION_FLOW_EDGES` 按注入 id 映射(script 1、scriptPlan 2、storyboardTable 3、storyboard 4、remotionProduction 5、workbench 6、assets 7,与 `storyboard-pipeline-comfy.ts:451-453` 同款)后,断言与模板 MY_FLOW 连线的(起点,终点)集合相等。放这个文件的原因:该文件已引用 `PRODUCTION_FLOW_EDGES`(`:3`、`:203`),且 lib 不反向依赖 components。

### 2.3 注释与文档同步(四处,均「与实物一致」的最小改动)

| 文件 | 改什么 |
|---|---|
| `apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts:5-14` | 头注释「七环节链(剧本→导演规划→[衍生资产]→分镜表→…)」改为:主线六环节顺序 + 衍生资产为剧本的分支 + 拓扑真源=模板连线(与 `PRODUCTION_FLOW_EDGES` 逐条一致) |
| `apps/backend/comfyui/my_nodes/nodes/my_stage.py:5-7` | 文档字符串里的串链写法同上改 |
| `docs/comfyui-kb/工作流详解.md:49-53` | 「功能」行的四阶段描述、「分组」三行的罩件数(阶段一 MyStage×2、阶段二 MyStage×1)与组二标题;手改该条目,不重跑 1119 战役生成器 |
| `docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md:70-72` | 示意图改为两行:第一行「剧本 ─> 导演规划 ─> 分镜表 ─> 分镜面板 ─> Remotion 视频生产 ─> 视频工作台」,第二行「 └────> 衍生资产」,明确衍生资产是分支终点 |

不改:11-15 已归档任务档(历史记录原样保留);记忆档 `storyboard-linkage-campaign-1115.md:20` 的过时口径在收尾阶段追加勘误指针。

### 2.4 兼容与生效

- 无数据迁移:分镜域零实体,画布不落盘,下次开图即新拓扑。
- `MyStage` 节点定义与 `stage-node.js:812-834` 槽位标签逻辑不变:剧本仍摘入槽;衍生资产有入槽「上游环节」、出槽「下游环节」空置(A1)。
- 装机生效(权威=`docs/comfyui-kb/定制代码地图.md` §四):模板随 App 的 `Resources/backend` 分发 → 热覆盖 Resources 种子(先验 Resources==git HEAD)或 `build-mac.sh` 打包(仅用户明令);Win 走 `deploy-dual`(仅用户明令)。

## 3. R2 尺寸同步与内容面板宽度

### 3.1 第一步:真机取证(只读,出读数表)

自起带调试口实例(配方见 `implement.md` Phase 3),对七类环节节点 × 点击目标逐个「点击前→点击后」读数,写入 `research/r2-readings.md`:

| 读数 | 取自 |
|---|---|
| 节点位置/尺寸 | `node.pos`、`node.size`、`node.renderingSize` |
| 部件几何 | `widget.computedHeight`、`widget.width`、`widget.y` |
| 内容面板容器 | `.dom-widget` 祖先的 `getBoundingClientRect()` 与内联 `width/height/transform/clip-path` |
| 内容面板本体 | `.my-stage-body` 的 `getBoundingClientRect()`、`.ms-body` 的 `clientWidth/scrollWidth` |
| 画布视口 | `canvas.ds.scale`、`canvas.ds.offset`、`canvas.selectedItems` |

**取证结果决定走哪条分支**;读不到(实例起不来、页面不就绪)即停并报告,不叠加猜测性修补。

### 3.2 决策树(每条分支=确定的修法+确定的测试)

| 读数特征 | 机制 | 修法(只动 `stage-node.js`) |
|---|---|---|
| **B1** 点技能胶囊/组稿器后 `node.size` 变,其余目标不变 | M3:交互触发 `syncSize` | ①`syncSizeFor(el)` 改名 `refreshBodyScroll(el)`:不再写 `naturalH`、不再调 `syncSize`,只调用 `measureNatural(node, el, { fitToNode: true })`;②`measureNatural` 新增可选参 `fitToNode`:为真时正文上限 = 节点当前内高 − 头区实测高 − 动作区实测高 − 内边距(为假时维持现行 `hardMax` 口径);③`wireActions` 技能胶囊分支、`openComposer`、`closeComposer` 三处调用点随改名替换。效果:头区/动作区长多少,正文滚动区就缩多少,面板总高恒等于节点内高 |
| **B2a** 任意时刻容器宽 ≠ 节点宽−20,且 `widget.width` 为数字 | 有代码给部件写了宽度。规划日实测 `stage-node.js` 内 0 处写入,故写入点只可能在 `web/` 其它扩展 | 写入点在本包其它扩展文件=移除并加例(该文件先列入白名单并报主会话);在 ComfyUI 前端包或第三方插件=按 B4 停 |
| **B2b** 容器宽随 `renderingSize[0]` 落后于 `size[0]` | `syncSize` 按下标写 `node.size[0]/[1]`(`:702-705`)绕过尺寸设置器 | 改为一次赋值 `node.size = [targetW, targetH]`,其后保留 `setDirtyCanvas(true,true)` 与 `graph.change()` |
| **B3** 选中本节点后容器 `clip-path` 非 `none`,或面板高 > 节点内高 | M1 裁剪/面板越界 | 修 `measureNatural` 的宽度来源(探针宽改取容器实测宽而非 `node.size[0]−28`),使量出的高度与在版布局一致 |
| **B4** 以上都不是(如选中置顶后他节点被裁、画布视口被拉动) | 新机制 | **停**:把读数表与初步归因报给用户,补设计后再动 |

对应测试(加在 `stage-ui/detail.test.mjs`,该文件已是 `stage-node.js` 源码契约的既定家,见其头注「D4/D5 源码契约钉」;`stage-node.js` 顶层 import `/scripts/app.js` 不能直跑,只能源码串断言):

- B1 落地后加一例:源码含 `function refreshBodyScroll(`,且该函数体不含 `syncSize(node)`;`openComposer`/`closeComposer`/技能胶囊分支不再出现 `syncSizeFor(`。
- B2a/B2b/B3 落地后各加一例,钉对应修法(如「`syncSize` 内不含 `node.size[0] =`」)。

### 3.3 设计原则

- 节点外框尺寸的**唯一写入点**仍是 `syncSize`,只在载荷数据变化(`renderDomBody`)时调用;交互性展开不写外框。
- 内容 naturalH 的唯一来源仍是 `node.__myDomBody.naturalH`;不新增第二份状态。
- 不改 ComfyUI 前端包。`addDOMWidget` 的 `selectOn` 缺省(点内容=选中节点)是 ComfyUI 原生行为,保留。

## 4. R3 浮层铺满

`stage-ui/detail.js` `OVERLAY_STYLES`(`:220-293`)四处改动,其余样式与全部逻辑不动:

```css
/* 前 */ .dt-mask{position:fixed;inset:0;z-index:99998;background:rgba(3,6,12,.82);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:28px;}
/* 后 */ .dt-mask{...同前...;padding:0;}
/* 前 */ .dt-panel{width:min(720px,92vw);max-height:86vh;display:flex;flex-direction:column; ...}
/* 后 */ .dt-panel{width:calc(100vw - 48px);height:calc(100vh - 48px);display:flex;flex-direction:column; ...}
/* 前 */ .dt-body{padding:14px 16px 16px;overflow-y:auto;min-height:120px;}
/* 后 */ .dt-body{padding:14px 16px 16px;overflow-y:auto;flex:1 1 auto;min-height:0;}
/* 前 */ .dt-col dd{flex:1;min-width:0;margin:0;color:rgba(226,232,242,.9);word-break:break-word;}
/* 后 */ .dt-col dd{flex:1;min-width:0;max-width:72ch;margin:0;color:rgba(226,232,242,.9);word-break:break-word;}
```

- 四周各留 24px 来自面板尺寸;`100vw/100vh` 相对网页视图(画布区),与 11-26 范式 `calc(100vh-48px) w-[calc(100vw-48px)]` 同值。
- `.dt-head` 保持 `flex:none`,标题与 ✕ 恒在顶部;`.dt-body` 占余下全部高度并滚动。
- `.dt-col dd` 加 `max-width:72ch`:铺满后字段值(如资产提示词)不整幅拉满,行宽可读(PRD「UI 依据」Line Length)。
- 关闭三途径不变:遮罩仍在面板四周 24px 环带可点(`onRootClick` 判 `target === mask`)、Esc、✕。
- 面板内文字字号与图片尺寸不放大(A2)。
- 测试:`detail.test.mjs` 新增一例「浮层壳样式契约」——源码匹配 `/width:calc\(100vw - 48px\)/`、`/height:calc\(100vh - 48px\)/`、`/max-width:72ch/`,且不匹配 `/min\(720px,92vw\)/`、`/86vh/`;既有 20 例不动。

## 5. 取舍记录

| 取舍 | 选 | 弃 | 理由 |
|---|---|---|---|
| 衍生资产水平位置 | 下方右错 80 | x 完全对齐 | 后者触碰 09-19 判据与两份他人在改的规范;ComfyUI 出口在右入口在左,垂直线本就要绕回,右错不损观感(C1 已裁) |
| 节点步距 vs 组框间距 | 步距全 960 | 组框间距全 140 | 用户反感「间距变长」;前者无一段变长,后者会让剧本→导演规划步距变 1040 |
| 说明节点位置 | 第二行空位 | 挪到最底下 | 图幅 1630 高 vs 2390 高 |
| 拓扑真源的机器钉法 | pytest 钉端点 + vitest 对老画布边表 | 只数条数(现状) | 数条数发现不了「上游接错」 |
| vitest 落点 | `workflow-node-model.test.ts` | lib 侧测试 | lib 不反向依赖 components |
| R2 展开内容 | 进正文滚动区,外框不变 | 维持节点变高 | 用户原话「点击后布局会变化」;C3 已裁 |
| 浮层尺寸 | `calc(100vw - 48px)` 响应式 | 固定像素宽 | 不依赖窗口大小 |

## 6. 回滚与运维

- 动手前把十个在改文件的原件拷到 `.trellis/tasks/11-28-stage-canvas-assets-branch-ui/backups/`(项目惯例);未提交前的回滚=拷回原件并重跑门禁。
- 提交按改动线分两笔、按路径圈定;提交后的回滚=`git revert <提交号>`。不使用 `git checkout .`/`git reset --hard`。
- 扩展生效(调试期):仓库 → 引擎家(`POST /comfy/my/sync` 或 rsync)→ 重启引擎 → 刷新 webview;装机定稿=热覆盖 Resources 种子或打包(仅用户明令)。

---

## 7. R1a 单镜视频生产节点状态文字(第一期顺带;盘点档 U07)

- **病根**:`apps/frontend/components/panels/studio/workflow-node-model-node-builders.ts:189-195` `buildRemotionProductionNode` 在 `summary.failed || summary.blocked` 时置 `status: "warning"` 但不给 `statusText`;载荷映射 `stage-payload-map.ts:119-120` 缺省回落 `STATUS_TEXT.warning` =「有失败」。于是只有阻塞(还没出)、并无失败时节点也是红字「有失败」。同文件 `:81-85`、`:153-155` 已为衍生资产、分镜面板给了具体口径,本节点是 1126 当时的遗留。
- **改法**(只动一处):在 `status` 之后按同一范式补 `statusText`——`summary.failed > 0` → `失败 N 镜`;否则 `summary.blocked > 0` → `阻塞 N 镜`;否则不设。`status` 判定、`metrics`、载荷映射都不动。
- **测试**:`workflow-node-model.test.ts` 既有「withoutSlot」块(约 `:134-150`,该块已构造出 `blocked: 1`、无失败的汇总)追加两条断言:`status` 为 `"warning"`、`statusText` 为 `"阻塞 1 镜"`。
- **波及面**:GitNexus impact `buildRemotionProductionNode` → `risk: LOW`(直接调用者 1,受影响执行流 1,模块 2)。

## 8. 第二至五期的方向(方向级;各期详细设计在其开工前补出并过审)

本节只定方向、候选方案与定稿前置条件,不含可执行步骤——那些在各期自己的 `design.md` 增补节里。

### 8.1 定稿前必须先拿到的三样输入

1. **真机走查结果**(第一期 AC0):盘点档里标「待看」的项逐条判属实与否;不属实的从需求里撤。
2. **官方服务探针**两项(各约 5 行,真机做):① `Object.keys(app.extensionManager.dialog)`、`Object.keys(app.extensionManager.toast)` 的实际方法名;② 官方 `showDialog` 能否承载手工 DOM 内容(本版前端未把 Vue 暴露给扩展,运行时在按哈希命名的 `vendor-vue-core-*.js` 里)。
3. ~~候裁 C6–C12 的裁定~~——已于 2026-11-28 全部裁定,不再是前置条件(留作记录)。

### 8.2 R10 字号与可读性(第二期首项)

- 目标态:`theme.js:52-62` 的字阶重定——正文 13px、次要 12px、最小 11px,基准仍随 ComfyUI 字号设置缩放;按用途重排代币后再核对 `stage-node.js` 各消费处。对比度:`--my-text-2`(前景 55%)、`--my-text-dim`(35%)等透明度叠加实测后定下限。
- 顺序约束:**必须排在 R2 之后**——字号一变,七类节点的内容高度全变,尺寸同步不稳就白改。
- 验证口径:走查时逐节点读 `getComputedStyle(...).fontSize` 与前景/背景色,出对照表。

### 8.3 R4 画布内弹层与反馈体系(第二期)

| 方案 | 做法 | 取舍 |
|---|---|---|
| A 官方服务(推荐) | 确认/提示/输入与提示气泡走 `app.extensionManager.dialog` / `.toast`;富内容(详情、分镜表、看图、全文编辑)走官方 `showDialog`,最大化钮为原生 | 与 ComfyUI 自己的界面同一套观感与层级;依赖探针结论 |
| B 统一自绘壳 | 新建一个浮层壳模块(遮罩+面板+标题栏+最大化+层级+焦点与 Esc),现有五套浮层全部改用它 | 不依赖 Vue 承载;观感与 ComfyUI 原生对话框是两套 |

取法:探针两项都通 → A;②不通 → 文本类仍走 A,富内容走 B,并向用户说明官方路径走不通的具体原因。

动作反馈进画布:点击瞬间在**触发按钮所在节点**的头区给「已提交」;结果与失败原因靠两条路——节点状态随 5 秒保鲜刷新(已有),以及让 5 秒轮询端点 `/comfy/bridge/storyboards` 附带「最近动作结果」(新增字段,宿主写入)。技术未知:宿主执行结果目前不回传画布,新增回传字段要在 App、sidecar 两端各加一处——第二期设计时核实现有收件箱语义后再定。

### 8.4 R5 分镜表(第三期)

| 方案 | 做法 | 取舍 |
|---|---|---|
| A 节点内真表格 | 放宽节点宽度上限,节点体内放多列表格 | 画布更挤、整图缩放后字更小;与 C7 推荐相反 |
| B 铺满表格视图(推荐) | 点「详情」=画布内铺满的表格:全部列横向滚动、首列冻结、可排序;左表右详情 | 节点保持紧凑;完整信息一步可达 |

数据面:`payload.tableRows` 已有 8 个字段;整章 16 列在引擎直读路由 `shot_detail`(详情浮层已在用)——表格视图一次取整章即可。节点内紧凑列表同时修掉单行截断(画面首句完整可见)。

### 8.5 R6 分镜图片(第三期)

- **磁贴**:`stage-node.js:124-127` 的 `repeat(6,1fr)` 与 `aspect-ratio:3/4` 改为按宽度自适应列数、横幅画幅;占位字只在无图时渲染。
- **看大图**:单镜详情改「左图右信息」,图占满可用高度、保持原画幅(`object-fit:contain`)。
- **人审**:新增桥动作(审核通过/驳回+原因)→ App 调既有审核函数;**只有用户本人点击生效**(1126 令:会话禁代点);磁贴与详情里显示人审态,未审的镜在画布上一眼可辨。
- **对比**:候选=复用自研对比节点(`MyImageABCompare`/`MyVideoABCompare`)的画布件,或在浮层内嵌;第三期设计时读两件源码后定。

### 8.6 R7 全文/编辑、R8 预看成片(第三期)

- 全文=画布内铺满的文档视图(markdown 渲染器已有);编辑=文本域+保存,保存走桥动作回 App 存储,保存后读回校验。
- 预看成片=画布内铺满播放器,当前版/上一版切换;片源读取路径(引擎 `/view` 或 sidecar 文件路由)与令牌在第三期设计时核实。

### 8.7 R11 控件取舍与文案(第五期)

- 底部按钮按盘点档 §3 的处置表收编;「更多」=一个按钮弹出画布内菜单(复用右键菜单已有的动作项)。
- 停止类按钮只在运行态出现——载荷需带各批量任务的运行态(目前「运行态不在载荷」),宿主注入时补。
- 命名对照表(单镜生产相关术语→用户语言)与空态提示文案在第四期设计时出全表,过审后一次改齐。

### 8.8 R9 单镜图片工作流入口(第三期;C10 已裁:保留页签切换)

- 现状:单镜详情的「进入图工作流」跳到 App 的 `imageWorkflow` 页签,那是另一套 ComfyUI 画布,靠「返回」回到分镜画布(`studio/index.tsx:325-337`、`:458-465`)。
- 保留页签切换(推荐)的理由:画布走「单实例打开协议」(`open-workflow.js`,同一画布换签),要在分镜画布里就地展开单镜图工作流,等于把分镜画布本身替走,「不离开画布」反而做不成;单镜图工作流本身就是 ComfyUI 画布,已满足「在 ComfyUI 内」。
- 若用户选「迁」:第三期设计时先核单实例协议能否支持一图双签并存,再定做法。

### 8.9 R12 后期制作:并入 ShotCraft 动效工作台,只留「Remotion + ComfyUI」两套(第四期)

本地插件全量盘点与并入可行性的实物核对见 `research/post-production-plugins.md` §2–§5、§9;本节只定方向。**本节取代前两版**——「画布内自绘四区工作台」作废;「Remotion Studio 与 ShotCraft 工作台先验证再二选一」由用户 11-28 的收敛设计取代(原话见 PRD 背景)。

#### 8.9.1 目标结构(两套)

| 套 | 管什么 | 动不动 |
|---|---|---|
| Remotion | 渲染引擎(4.0.534;持久队列、证据、质检)+ Remotion Studio(已接入) | 不动;**默认路线不经过 Remotion Studio**(C19 已裁,用户两次明确),节点上留按钮作可选入口。并入的工作台合成不加进合成入口——仅当 C21 回退路线 (a) 时才加 |
| ComfyUI | 分镜画布 + 「后期制作」节点 + 并入的 ShotCraft 工作台 | 新增:工作台源码、构建、页面承载、桥动作 |

并入版跑通之后退役两件:

1. **App 壳上的自制「视频工作台」页**(`WorkbenchTab.tsx` 及其面板)。独有逻辑迁走,不丢:配音/音效/背景音乐的绑定与参数、一键生成编排、人审——逐区块去处见工作台档 §7;生成类动作本来就跑 ComfyUI 工作流(背景音乐=库里的 YuE2 三件),改为节点化入口。承载 Studio 的组件 `NativeRemotionStudioHost`(起会话、收编辑事件)不随页退役,改由画布内那一层承载;主进程的 Studio 服务与回写不动。
2. **外部 `video-shotcraft` 插件**:登记面(插件登记、运行时管理、IPC、设置页,约 8 个源文件 + 3 个测试)与数据面(App 数据目录新旧两处各一份 profile)。`vsc:*` 镜头配方与 `ATTRIBUTION-vsc.md` 早已在仓库,保留。

#### 8.9.2 工作台怎么并(方向级;详细设计在 C17 验证后出、过审再开工)

| 件 | 做法 | 依据(本机实物) |
|---|---|---|
| 源码落位 | `content/workbench/src` 里与章节后期有关的部分并入 `apps/backend/comfyui/my_nodes/` 下的独立子目录:时间线、素材库、属性面板、原生媒体卡(视频/图片/音频)、文字卡、`Project → Track → Clip` 数据模型、工程导入。**不并**:动效卡库(216 张 demo)、宣传片模板卡(`cards/inkpress`)、画廊 | 本体 5065 行/39 件;`cards/demoCards.ts` 与 `scripts/gen-index.mjs` 依赖已断链的 `demosrc` |
| 构建 | 用本项目已装的 Vite 8.3.2 + `@vitejs/plugin-react` 打成静态包(HTML+JS+CSS),产物随节点包走;不引入它自己的 Vite 开发服务器 | `apps/package.json:143,161`;它原设计「永远跑在 dev server 上」(`main.tsx` 头注) |
| 同步 | 节点包进引擎家=整目录硬拷(只排除 `__pycache__`、`.pyc`、`tests`),不限文件类型;引擎启动前按内容比对漂移、自动补同步。打包产物随节点包走,两机同一代码路径 | `plugin_manager.py:1732-1756`(`sync_my_nodes`)、`:1768-1794`(`my_nodes_drifted`);引擎同步链对 `my-nodes` 恒跳过(`service.py:386-387`),它只归这条链管 |
| 页面承载 | 产物放节点包网页目录。ComfyUI 启动时把每个节点包的网页目录整体挂成静态目录,页面地址形如 `/extensions/<包名>/<子目录>/index.html`;「后期制作」节点 → 画布内铺满视图(内嵌网页,相对地址=与 ComfyUI 页面同源) | `server.py:1353-1354`(`web.static('/extensions/' + name, dir)`);App 的 ComfyUI 页面地址 `http://127.0.0.1:<port>/`(`ComfyCanvasStudio.tsx:10`)。**节点包自带页面在本项目是首例**(全目录无 html 件、无内嵌网页用法) |
| 导出 | 在工作台里「导出成片」一键完成,全程不进 Remotion Studio。**路线 (b)(C21 已裁)**:页面 → 现有桥(`bridge-action.js` 的 `postAction`)→ App 把工作台工程翻译回章节工程 → 现有章节合成经现有渲染链出片(持久队列、证据、质检不变)。**候选(C22,待验证)**:页面用 Remotion 官方的浏览器内渲染自己出片,成片文件交 App 落库并登记——不再经过 App 的 Remotion 渲染链 | 它原导出=`vite.config.ts:41` 中间件里 `spawn node_modules/.bin/remotion`(`:79-84`),依赖它自己那份 Remotion 4.0.484;本项目合成入口现登记 3 个合成(`entry.tsx:104-125`);浏览器内渲染=`@remotion/web-renderer` 4.0.534 的 `renderMediaOnWeb`(本机依赖仓嵌套包,非直接依赖,未跑过) |
| 打开方式 | 「后期制作」节点 → 当前 ComfyUI 页面内铺满视图载入工作台页面(与详情浮层同类的一层);**不切换工作流、不另开画布、不重载页面、打开时不写文件**;关闭即移除这一层,画布原样 | 现状对照:分镜画布页签常驻、切走只隐藏(`studio/index.tsx:443-444` `forceMount`);「单镜图片工作流」页签切入才挂载、切走即卸载(`:460`)——不走这条路;画布单实例打开协议见 §8.8 |
| Remotion Studio 入口 | 「后期制作」节点上一个按钮「Remotion Studio」:点击 → 桥动作 → App 按现有方式起本章 Studio 会话 → 返回会话地址 → 在画布内铺满视图里以 iframe 打开(与工作台同一种承载),不跳回 App 壳。按钮收进「更多」(C8 已裁:每节点常驻 ≤3 个主操作;它是备选路线,不占常驻位)。这条路按 Remotion 现状工作,本任务不改它的渲染与回写;它原有的前提里,video-use 预览与首镜预览收进「高级」、不再作为打开后续步骤的前提(C13 已裁) | 现状:`NativeRemotionStudioHost.tsx:46` 以 iframe 嵌会话地址,会话按项目/章/修订号启动;我方 Studio 代码里搜不到限制嵌入的响应头(`frame-ancestors`/`X-Frame-Options`),Studio 服务自身是否设置未核 → 并入时实测 |
| 素材 | 它从自己的 `public/` 取(`staticFile`,`media-cards.tsx:19/58/91`);并入后直接给章节素材地址(项目库经节点包路由或 App 能力地址——与第三期 R8 预看成片是同一个问题,一并定) | — |
| 存盘 | 时间线是章节数据:页面 → 桥 → App 写入存盘;节点包不直接写清单/分片 | 铁律 11(1128) |
| 依赖 | Remotion 系 4.0.484 → 4.0.534;补 `@remotion/google-fonts`、`@remotion/zod-types`(本项目未装);React 19.2.7 → 本项目 19.3.0 | `apps/node_modules` 逐包实查 |
| 许可 | Apache-2.0:可并入、可修改;保留许可证与出处声明 | `content/LICENSE`;同 `ATTRIBUTION-vsc.md` 先例 |

#### 8.9.3 出片路线(C21 已裁:路线 (b);C22 候验证)

现有章节成片由本项目自己的章节合成出片(对白时压低音乐、字幕、转场、运镜、质检都在里面);ShotCraft 工作台是另一套时间线模型(`Project → Track → Clip`)。

- **路线 (b)(已裁,用户 11-28「按建议」)**:工作台只做编辑;存盘时把工程翻译回章节工程,仍由现有章节合成出片。章节工程 → 工作台工程:走它自带的 `buildProjectFromManifest`(清单由章节数据生成);工作台工程 → 章节工程:新写一个翻译器(镜头顺序与起止、每镜用的视频、字幕时间、配音/音效/音乐的轨位与音量)。渲染、证据、质检全不动。以 C17 第 ④ 项的验证结果为准;翻译不成立则回路线 (a) 并报用户。
- 路线 (a)(未采纳):工作台的时间线直接出片——把工作台合成加进合成入口,由它出片;要把压低音乐、字幕、转场等补成它的卡片,现有质检链重新接。
- **用户 11-28 另一句**「如果在 ComfyUI 里面做了这个后期制作视频工作台,就不用渲染怎么回到 Remotion 了」——**同日第三句已澄清:指人走的路线**(「comfyui中默认不走这个 Remotion studio 了后期制作,要走这个comfyui自己的video-shotcraft…但是要有按钮,如果真想走 Remotion studio 也可以」)。处置:默认路线=并入的工作台,Remotion Studio 留按钮作可选入口(见 §8.9.2「Remotion Studio 入口」;验收 AC14、AC15);后台仍按路线 (b)。以下两条是澄清前的读法,留作记录:
  1. 指**人**不用再回到 Remotion 那一步——路线 (b) 已满足:出片是工作台里的一个按钮,全程不进 Remotion Studio(验收 AC14)。
  2. 指**后台**也不经过 App 的 Remotion 链路——路线 (b) 做不到(翻译回去以后仍由 Remotion 渲染链出片)。要做到只有两条:官方的浏览器内渲染(下条),或把时间线翻译成 ComfyUI 节点图由 ComfyUI 自己合成(等于另造一套渲染,与「用现成」相反,不取)。
- **官方浏览器内渲染(C22,待验证)**:本机依赖仓里有 `@remotion/web-renderer` 4.0.534(自述「Render videos in the browser」;它是 `@remotion/studio`、`@remotion/cli`、`@remotion/bundler` 的依赖,不是本项目直接依赖)。对外接口:`renderMediaOnWeb({composition, inputProps, container, videoCodec, audioCodec, bitrate, frameRange, scale, muted, sampleRate, onProgress, signal, hardwareAcceleration, outputTarget 或 outputWritable, …})` → `getBlob()`;`renderStillOnWeb`;`canRenderMediaOnWeb({width, height, container, videoCodec, audioCodec, scale, transparent, muted})` 能力探测(报 `webcodecs-unavailable`、`webgl-unsupported`、编码器不支持等)。若验证可行,导出改为页面自己出片,成片文件交 App 落库并登记为该章成片。未知:本机网页视图里的编码器能力、片长上限与内存、与节点渲染器的画质一致性、速度。
#### 8.9.4 顺序、量级与回滚

- **顺序**(用户规则:替代方案跑通前不删):C17 接入验证 → 正式并入(外部插件与自制页都还在,可对照)→ 用户验收并入版 → 退役自制工作台页 → 退役外部插件(两份 profile 目录先备份再删)。
- **量级**(验证前的粗估):接入验证约半天;正式并入 3–5 个工作日;退役两件另估。
- **回滚**:并入版全是新增(节点包子目录 + 新合成 + 新桥动作),不动在役路径,退役前随时可整件撤回;退役之后再回退=从备份恢复 profile 目录 + 撤销登记面改动。

#### 8.9.5 并入详细设计前要核实的

- **班长对照件**(选型档 §10,用户 1128 裁定「不推翻、作参考」):段操作词汇表、一采/二采/三采采级开关、成片监视器+波形轨、导出/推送双出口四组交互范式,进第四期工作台详细设计时对照取用;其代码 GPL-3.0 禁嫁接。

- 打包产物入库还是打包前构建,二选一(入库=仓库多一份构建产物;打包前构建=打包脚本多一步,漏跑则装机版缺页面)。同步机制已核,见 §8.9.2「同步」行。
- Windows 侧同一页面与渲染桥;装机包是否要带这些产物。

#### 8.9.6 生成类功能的去处(C24)与两机口径(C23)

- **生成类功能全部保留,入口放节点上(C24)**:并入的工作台只管时间线上的摆与剪,不管生成。章节背景音乐与环境声的导入、本地生成(库里的 YuE2 三件工作流)、绑定与闪避参数 → 放「后期制作」节点;每镜的配音与音效的导入、生成 → 放单镜详情的音频区。逐区块去处见工作台档 §7;详细设计在第四期出。
- **两机(C23)**:一套代码两机同发,不为 Windows 另做设计。先在 Mac 把接入验证与并入跑通,Windows 随后按同一清单验(页面承载、素材地址、渲染桥、存盘);Windows 未验通过前,宿主载荷带平台可用性开关,该节点在 Windows 上显示「本机暂未开放」且按钮不可点,不静默半开。
- 页面挂在子路径下时 Remotion `staticFile` 的根路径(改用绝对素材地址后应无关,验证确认)。
- 画布内铺满视图承载内嵌网页时,键盘快捷键的冲突(工作台有 S 分割、⌘D 复制等)与焦点进出。
- 「一键生成所有视频」与「章流水线」的编排逐行读清,再定哪些逻辑迁到节点载荷、哪些迁到桥动作。
- 浏览器内渲染在本项目网页视图里的能力探测(`canRenderMediaOnWeb`):编码器、WebGL、片长与内存、与节点渲染器的画质一致性、速度(C17 第 ⑥ 项)。
