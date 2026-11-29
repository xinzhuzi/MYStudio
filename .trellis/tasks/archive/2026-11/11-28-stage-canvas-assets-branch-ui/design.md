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

## 第四期详细设计:ShotCraft 工作台正式并入施工(1129 主会话稿,C6 过审件)

> 输入:§8.9 方向 + C17 验证报告(research/c17-report.md,五点过/导出需并入) + 班长交互参照(选型档 §10,GPL 只参照设计) + 用户全部裁定(C19–C22)。
> 目标:第四期做完后,后期制作默认在 ComfyUI 画布内的工作台上完成(AC13–AC15),外部 video-shotcraft 插件与 App 壳自制工作台页退役。

### P0 约束(全程有效)
- 三道数据铁律:存盘只经 App 写;IP/MA 主从;外接盘守卫。
- 白名单纪律;提交恒按路径;他会话暂存件绝不吸走;禁 push(候令)。
- 每阶段机器门:detail 契约 + typecheck + test:workflow + 布局不动点 + my_nodes 域(改动涉及时)。
- 同一思路两击停;真机步骤查空闲(≥120s)再动。

### 阶段划分(六阶段,每阶段独立提交、独立可回退)

**P1 源码落位与构建(纯增量)**
- 白名单:apps/backend/comfyui/my_nodes/workbench/(新目录,含 src 拷贝与构建脚本)、apps/package.json(如需脚本)、apps/build/scripts/(构建工具)。
- 做法:C17 沙盒已验的配置(对齐 Remotion 4.0.534、补 @remotion/google-fonts 与 @remotion/zod-types、剔除动效卡库)搬进仓内;构建脚本产静态包到 my_nodes/web/workbench/(gitignore 产物,打包前构建或入库二选一——**推荐入库**,装机链无构建步);产物特征串进 build-mac 冒烟核对。
- AC-P1:构建可重复(脚本两跑产物哈希一致);产物在 ComfyUI /extensions/my-nodes/workbench/ 可达(引擎家实测);contract 测试钉源码剔除项。

**P2 画布内打开(AC13 的腿)**
- 白名单:my_nodes/web/stage-node.js、my_nodes/web/workbench-loader.js(新)、stage-ui/*。
- 做法:「后期制作」节点详情/铺满视图内挂载 iframe(相对地址同源);不切工作流、不重载页面、打开不写文件;关闭即拆层。**iframe 宽锁同款防御**(installWidgetWidthGuard 范式已立,照抄)。
- AC-P2=AC13 原文(timeOrigin 不变/节点 id·pos 一致/视口不变/零文件写)。

**P3 素材喂入与章节工程双向翻译**
- 白名单:my_nodes/workbench/(页面侧 adapter)、App 侧新增翻译器模块(C17 探针 c17-translate-probe.mjs 已是原型,零差异验证过)。
- 做法:打开工作台时由桥取本章素材清单(单镜视频/配音/字幕/音乐),页面侧拼工作台工程(C17 §3 配方);存盘反向翻译回章节工程经 App 落库。
- AC-P3:一章真实素材往返翻译零字段差异(C17 §4 判据照抄成自动测试);铁律——非 App 进程零存盘写。

**P4 导出双通道(AC14 的腿,C21/C22)**
- 白名单:App 桥动作分发(workbench-export kind)、翻译器、渲染队列接线;页面侧 ExportButton 换 postAction(C17 §5 三步最小接法)。
- 通道 b(默认,已裁):桥→翻译回章节工程→现有渲染链;通道 C22(浏览器内):web-renderer 直接出片,成片交 App 落库登记(保留开关,实测画质/速度后再定转正)。
- AC-P4=AC14 原文(全程不进 Remotion Studio、不离开 ComfyUI;成片入账可查)。

**P5 Remotion Studio 按钮与旧件退役(AC15 的腿)**
- 「后期制作」节点「更多」内加「Remotion Studio」按钮(收进更多,C8 已裁);点击→桥→App 起会话→画布内 iframe 打开;NativeRemotionStudioHost 承载逻辑不随旧页删。
- 退役(按「替代跑通才删」):自制 WorkbenchTab 页→外部 video-shotcraft 插件(登记面 8 文件+3 测试;两份 profile 先备份再删,C20 已裁宣传片库不并入);`vsc:*` 配方与 ATTRIBUTION 留仓。
- AC-P5=AC15 原文 + 退役清单逐件核对(装机面同查)。

**P6 真机验收与收官**
- AC13–AC15 真机读数;装机核对(哈希+特征串);账面回写;错题集追加(如「从未跑通的门」教训)。

### 里程碑与回退
- 每阶段独立提交,回退=git revert 单笔;P5 退役前的每一步都不影响在役路径(纯增量)。
- 预估:P1–P2 约一天;P3–P4 约两天;P5–P6 约一天(C17 已把最大不确定项验掉)。

### 待用户过审点
- 本详设整体(C6 门);产物入库 vs 打包前构建(P1 内推荐入库);P4 双通道默认顺序(先 b 后 C22 开关)。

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

---

## 9. 第二期详细设计(R10+R4;2026-11-28 续做轮定稿,行号为本日工作树实读)

> 方向见 §8.2/§8.3;需求前后对照见 `prd.md` R4/R10 两节。本节为可执行级:文件白名单、TDD 步骤、可量 AC 均在此定死。前置输入均已到位:官方服务探针(`research/comfy-dialog-probe.md`,2026-11-28 13:41 真机)、第一期 R2/R3 已收官(AC5–AC8 全绿)——R10 的顺序约束「排在 R2 之后」已满足。

### 9.0 R4 取舍裁定(由探针结论定)

**裁定:文本类走 A(官方服务),富内容走 B(自绘统一壳)。** 依据探针 `research/comfy-dialog-probe.md`:

- 探针 ① **通**:`app.extensionManager.toast` 有 `add/addAlert/dismiss/dismissAll/error/info/loading/success/warning` 十法;`app.extensionManager.dialog` 有 `prompt({title,message,defaultValue})`、`confirm({title,message,type})`(方法名钉死,与盘点 §5 静态分析吻合;两处均**无** `show`)。
- 探针 ② **不通**:①`import("/scripts/vue.js")` 404;②`window.Vue`/`window.ComfyVue` 均 undefined;③`dialog.showExtensionDialog({title, render:()=>HTMLDivElement})` 调用不抛错但 600ms 截屏无窗——普通 DOM render 函数不被渲染,推断需 Vue 组件形态入参。
- 按 §8.3 回落规则「②不通 → 文本类仍走 A,富内容走 B」执行。**向用户说明的官方路径走不通原因**(汇报轮转述):本版前端(1.59.6)未把 Vue 暴露给扩展(运行时 Vue 在哈希命名的 vendor chunk 里,`/scripts/vue.js` 不存在),`showExtensionDialog` 对手工 DOM render 静默不渲染;要走官方富内容对话框须先把手工 DOM 包装成 Vue 组件(从 vendor chunk 再导出 `h()`/`defineComponent`,未验证、超第二期范围),故富内容回落自绘壳。

**口径交代(评审 11-28 轮追加;与裁定/PRD 的三处解释性偏差,汇报轮向用户点明)**:

1. **C5 字面 vs 分型默认态**:C5 裁定字面=「ComfyUI 画布内的弹层在第二期统一铺满规则」;本设计落的是「统一壳+分型默认态」——detail 四模式默认铺满(保 AC7 成果),picker/video/image-feed 窗口态起步、最大化钮一键铺满。UX 上「铺满可达」优于「一律铺满」(选图器/视频回看以中间态更常用),属对 C5 的解释性放宽;若用户坚持字面「一律铺满」,改默认参一行即可(§9.2.2 `maximized` 缺省)。
2. **PRD「进行中」态**:PRD R4 后栏要求状态文字含「进行中」;本设计动作反馈行只做 submitted/done/failed 三态(收件箱无结果态,§9.2.4 已核),**「进行中」由既有 5 秒保鲜状态行承担**——宿主执行中节点载荷 `statusText` 即 running 态(r2-readings 实测在案),反馈行不重复实现,避免两行状态打架。
3. **PRD「画布内提示气泡」**:落为提交成功 `myToast` info(「已提交·<动作中文名>」)、提交失败与终态失败 `myToast` error——成功也弹,满足「并有画布内提示气泡」字面,不只失败时。

### 9.1 R10 字号与可读性

#### 9.1.1 代币重排(`theme.js:49-63` 注入块)

字阶真源仍是 `--comfy-textarea-font-size`(默认 10px,随 ComfyUI 设置缩放)。在既有数字档**之后追加三个语义别名**(定义保留、消费迁移;数字档不删,防未迁移消费漂移):

```css
--my-fs-body: calc(var(--comfy-textarea-font-size, 10px) * 1.3);      /* 正文 13px */
--my-fs-secondary: calc(var(--comfy-textarea-font-size, 10px) * 1.2); /* 次要 12px */
--my-fs-minor: calc(var(--comfy-textarea-font-size, 10px) * 1.1);     /* 最小信息档 11px */
```

用法纪律(契约例钉死):信息性文字(正文/行/输入/按钮/描述/进度)一律 ≥`--my-fs-secondary`,阅读面用 `--my-fs-body`;徽章/磁贴标号/占位字/标签等最小信息档用 `--my-fs-minor`;`var(--my-fs-8-5)`、`var(--my-fs-9)`、`var(--my-fs-9-5)`、`var(--my-fs-10)`、`var(--my-fs-10-5)`、`var(--my-fs-11)`、`var(--my-fs-11-5)` 七个低档在 web/ 白名单四件中**消费清零**(定义行不含 `var(` 前缀,断言可区分);`--my-fs-12/-13/-14/-15` 保留(标题、折叠组等达标档)。

#### 9.1.2 `stage-node.js` 逐消费处改动表(29 处 var + 5 处写死像素;行号为 11-28 工作树)

| 行 | 选择器/语境 | 现档 | 新档 | 语义 |
|---|---|---|---|---|
| :49 | `.my-stage-body` 基准 `font:400 12px/1.65` | 写死 12px | `var(--my-fs-body)` | 面板基准 |
| :63 | `.ms-statusrow` 状态行 | `--my-fs-11-5` | `--my-fs-body` | 正文(节点状态是首要信息) |
| :67 | `.ms-export` 出口徽 | `--my-fs-10` | `--my-fs-secondary` | 次要 |
| :69 | `.ms-desc` 描述行 | `--my-fs-11` | `--my-fs-body` | 正文 |
| :71 | `.ms-chip` 指标芯片 | `--my-fs-10` | `--my-fs-secondary` | 次要 |
| :74 | `.ms-prog-row` 进度行 | `--my-fs-10-5` | `--my-fs-secondary` | 次要 |
| :80 | `.ms-skill` 技能胶囊(可点) | `--my-fs-10-5` | `--my-fs-secondary` | 次要 |
| :86 | `.ms-skill-detail` 技能详情 | `--my-fs-10` | `--my-fs-body` | 阅读面 |
| :99 | `.ms-empty` 空态 | `--my-fs-10-5` | `--my-fs-secondary` | 次要 |
| :101 | `.ms-lines` 正文行 | `--my-fs-11-5` | `--my-fs-body` | 正文(PRD 点名「正文 11–11.5px」) |
| :103 | `.ms-md` markdown 基准 | `--my-fs-11-5` | `--my-fs-body` | 正文 |
| :104 | `.ms-md h1` | `--my-fs-15` | 保留 | 标题 |
| :105 | `.ms-md h2` | `--my-fs-13` | `--my-fs-14` | 标题(须 > 正文 13) |
| :106 | `.ms-md h3` | `--my-fs-11-5` | `--my-fs-body` | 小节=正文,层级感由字重承担 |
| :115 | `.ms-md code` 行内代码 | `--my-fs-10-5` | `--my-fs-body` | 正文组成部分 |
| :119 | `.ms-md table` | `--my-fs-10-5` | `--my-fs-secondary` | 次要数据 |
| :129 | `.ms-tile .ph` 占位字 | `--my-fs-11` | `--my-fs-minor` | 最小信息档 |
| :132 | `.ms-tile .tt` 磁贴标号 | `--my-fs-8-5` | `--my-fs-minor` | 最小信息档(PRD 点名 8.5px) |
| :135 | `.ms-rows` 表行基准 | `--my-fs-11` | `--my-fs-body` | 正文 |
| :141 | `.ms-row .sub` 副行 | `--my-fs-10` | `--my-fs-secondary` | 次要 |
| :143 | `.ms-row .meta` 行尾读数 | `--my-fs-10-5` | `--my-fs-secondary` | 次要 |
| :150 | `.ms-badge` 徽章 | `--my-fs-9-5` | `--my-fs-minor` | 最小信息档(PRD 点名 9.5px) |
| :159 | `.ms-asset-group b` 资产组名 | `--my-fs-10` | `--my-fs-secondary` | 次要 |
| :161 | `.ms-asset-name` 资产名 | `--my-fs-10` | `--my-fs-secondary` | 次要 |
| :169 | `.ms-card .cv` 封面字形 | `--my-fs-15` | 保留 | 装饰 |
| :170 | `.ms-card .nm` 资产卡名 | `--my-fs-10-5` | `--my-fs-secondary` | 次要 |
| :172 | `.ms-card .nm small` | `--my-fs-9` | `--my-fs-minor` | 最小信息档 |
| :175 | `.ms-btn` 按钮 `font:600 11px/1` | 写死 11px | `var(--my-fs-secondary)` | 可操作文字 |
| :189 | `.ms-composer-title` | `--my-fs-10` | `--my-fs-secondary` | 次要 |
| :190 | `.ms-composer textarea` 输入域 `11.5px` | 写死 11.5px | `var(--my-fs-body)` | 输入正文 |
| :202 | `#my-canvas-hints` 速查卡基准 `11px` | 写死 11px | `var(--my-fs-secondary)` | 次要 |
| :205/:207 | 速查卡头/✕ | `--my-fs-12`/`--my-fs-15` | 保留 | 达标/装饰 |
| :219 | `#my-canvas-hints-fab`「?」钮 `14px` | 写死 14px | 保留 | 单字符装饰 |

#### 9.1.3 侧栏与其余消费处

- `theme.js` UI 消费:`.my-tree-badge`(:75,`--my-fs-10`→minor)、`sectionLabel`(:405,→secondary)、`statusBadge`(:419,→minor)、`progressBar` 标签(:437,→secondary)、折叠组 summary(:482,`--my-fs-14` 保留)与计数徽章(:489,→minor)、`actionButton`(:502,`--my-fs-12` 保留=达标)、`paneStatus`(:527,→secondary)。
- `sidebar.js` 7 处:chapterPill(:25,→secondary)、条目名(:141,`--my-fs-12` 保留)、badge(:335,→minor)、tag(:366,→minor)、树标签两级(:526/:588,→secondary)、条目主行(:674,→secondary)。
- `stage-ui/shot-production.js:36`(H3 徽:`--my-fs-11`→minor)。
- `stage-node.js:202` 速查卡基准写死 `font:400 11px/1.6` → `var(--my-fs-secondary)`(已在 §9.1.2 表;机器契约正则见 §9.4 步骤 1③/1④)。

**弹层/提示条写死字号逐处表(11-28 工作树实读;迁移随 R4 壳同步改,新档全部走 var 代币以随基准缩放)**:

| 件:行 | 选择器/语境 | 现值 | 新档 |
|---|---|---|---|
| `detail.js:228` | `.dt-panel` 基准 `font:400 12px/1.7` | 12px | 壳迁 `overlay.js`,基准=`var(--my-fs-body)` |
| `detail.js:232` | `.dt-title` | 14px | `--my-fs-14`(达标,代币化) |
| `detail.js:234` | `.dt-sub` 副题 | 10.5px | `--my-fs-secondary` |
| `detail.js:237` | `.dt-x` ✕ 钮 | 15px | 保留(装饰) |
| `detail.js:250` | `.dt-main small` 行副文 | 10.5px | `--my-fs-secondary` |
| `detail.js:252` | `.dt-meta` 行尾读数 | 10.5px | `--my-fs-secondary` |
| `detail.js:254` | `.dt-warn` 警示 | 11.5px | `--my-fs-secondary` |
| `detail.js:256` | `.dt-empty` 空态 | 11.5px | `--my-fs-secondary` |
| `detail.js:258` | `.dt-shot-head b` 镜号 | 15px | 保留(标题档) |
| `detail.js:259` | `.dt-shot-head code` | 10.5px | `--my-fs-secondary` |
| `detail.js:266` | `.dt-col dt` 列名 | 10.5px | `--my-fs-secondary` |
| `detail.js:270` | `.dt-btn` 动作钮 | 11.5px | `--my-fs-secondary` |
| `detail.js:275` | `.dt-act-row .dt-btn` | 10.5px | `--my-fs-secondary` |
| `detail.js:277` | `.dt-mix` 混音标签 | 10.5px | `--my-fs-secondary` |
| `detail.js:278` | `.dt-select` 混音下拉 | 10.5px | `--my-fs-secondary` |
| `detail.js:281` | `.dt-act-status` 动作状态行 | 10.5px | `--my-fs-secondary` |
| `detail.js:282` | `.dt-back` 返回钮 | 11px | `--my-fs-secondary` |
| `picker.js:21` | `.dy-picker-mask` 基准 12px/1.6 | 12px | 壳基准 `var(--my-fs-body)`(回落旧壳时旧壳同款代币化) |
| `picker.js:23` | `.dy-picker-head` | 12.5px | `--my-fs-13` |
| `picker.js:24` | `.dy-hint` | 10px | `--my-fs-minor` |
| `picker.js:25` | `.dy-close` ✕ | 14px | 保留(装饰) |
| `picker.js:28` | `.dy-pk-btn` | 10.5px | `--my-fs-secondary` |
| `picker.js:31` | `.dy-pk-notice` | 10px | `--my-fs-minor` |
| `picker.js:36` | `.dy-pk-item small` 文件名 | 9.5px | `--my-fs-minor` |
| `picker.js:37` | `.dy-pk-empty` | 11px | `--my-fs-secondary` |
| `video.js:33` | 标题行 `font:600 12px/1.6` | 12px | `var(--my-fs-secondary)` |
| `video.js:36` | ✕ 钮 | 15px | 保留(装饰) |
| `video.js:41` | 「点击空白处关闭」提示 | 10px | `var(--my-fs-minor)` |
| `image-feed-actions.js:311` | 自绘 toast(:305-314) | 12px | 退役(ui-feedback;回落壳代币化) |
| `image-feed-actions.js:331` | modal 面板基准(:321-340) | 12px | 壳基准 `var(--my-fs-body)` |
| `image-feed-actions.js:336` | modal 标题 | 14px | `--my-fs-14` |
| `image-feed-actions.js:366/:377/:391` | 列表项/按钮/输入 | 12px | `var(--my-fs-secondary)` |
| `save-prompt-panel.js:158` | 自绘 toast(:154-163) | 12px | 退役(ui-feedback) |
| `open-workflow.js:261` | myFreshnessToast(:255-271) | 12px | 退役主路(ui-feedback;回落壳代币化) |

机器契约钉:**上表写死字号串在迁移后于四件源码清零**——<11px 系(10.5/10/9.5px)钉在 §9.4 步骤 1④,达标写死系(12/12.5/11.5/11px)钉在步骤 4④(随壳迁移同轮红绿);正则锚带 font 前缀形态(`/font-size:10\.5px/`、`/font-size:10px/`、`/font-size:9\.5px/`、`/font:400 10px/`、`/font-size:12px/`、`/font:600 12px/`、`/font:400 12px/` 等),避免误伤注释与几何尺寸。

#### 9.1.4 对比度实测定值(先量后改,不猜数值)

现状嫌疑档:`--my-text-2`=`color-mix(fg 55%)`、`--my-text-dim`=`35%`(`theme.js:37-38`)及写死 `rgba(178,188,204,.68)`/`rgba(160,172,190,.62~.7)` 系(stage-node.js 多处)。流程:

1. 实施第一步=真机读数表(七类节点 × R4 后的全部弹层,逐消费处取 `getComputedStyle` 前景色与**实际合成背景色**——透明前景叠层要取等效合成值),按 WCAG 相对亮度公式算比值,落 `research/r10-contrast-readings.md`(基线表)。
2. 改法定值:正文/次要/最小信息档一律 ≥4.5:1,不足的档只动**透明度/色值**不改字号(如 `--my-text-2` 55%→按实测提到达标,具体数值以基线表反推为准);`--my-text-dim` 达不到 4.5:1 的,降级为**非信息装饰专用**(图标、分隔符),信息性文字禁用 dim——白名单四件中把 dim 消费处逐个改判(是信息→换 `--my-text-2` 或达标色;是装饰→保留)。
3. 定值结果回写本表与基线表(实施轮补),AC18 按终值验收。

### 9.2 R4 画布内弹层与反馈体系

#### 9.2.1 文本类走官方:新件 `web/ui-feedback.js`(薄包装+回落)

```js
// 双轨装载:ESM export + window.MyFeedback(IIFE 消费方读全局,缺席回落)
myToast(message, { kind = "info", durationMs })   // 主路 app.extensionManager.toast[kind]?.(message);缺席回落=现行右下角自绘条(样式随 R10 字阶)
myConfirm({ title, message })                      // 主路 dialog.confirm → Promise<boolean>;缺席回落 window.confirm;调用方一律 async 化
myPrompt({ title, message, defaultValue })         // 主路 dialog.prompt → Promise<string|null>;缺席回落 window.prompt
officialAvailable()                                 // 探测缓存:!!app.extensionManager?.toast?.add && !!dialog?.confirm
```

替换清单(五处原生框清零 + 三处自绘提示条退役):

| 现场点 | 现状 | 改法 |
|---|---|---|
| `theme.js:130`、`:201` | `window.confirm`(回写绑定确认 ×2) | `await myConfirm({title:"绑定回写项目", message:…})`;所在函数已 async/改 async |
| `theme.js:205` | `window.alert`(绑定异常) | `myToast(…, {kind:"error"})` |
| `bridge-action.js:48` | `window.alert`(未绑定项目/章) | `myToast(…, {kind:"warning"})` |
| `bridge-action.js:63` | `window.alert`(提交失败) | `myToast(…, {kind:"error"})` + 节点头区失败态(§9.2.4) |
| `image-feed-actions.js:305-314` toast | 自绘右下 | `myToast`(文件内 `toast()` 改转发,调用点零改) |
| `save-prompt-panel.js:154-163` toast | 自绘右下 | 同上 |
| `open-workflow.js:255-271` myFreshnessToast | 自绘底部居中(常驻可更新语义) | `myToast(…, {kind: warn?"warning":"success"})`;**保底纪律不变**:闸自身 try/except 全包,官方服务缺席回落自绘,绝不挡排队 |

注意:`dialog.confirm/prompt` 返回 Promise,`theme.js` 两处同步 `if (!window.confirm(...)) return` 流程改 async(调用链 `bindSelectedProject`/按钮回调本就在 async 上下文,无嵌套障碍)。

**返回形态是假设,实施首步先钉**(评审 11-28 轮):探针只枚举了 `Object.keys`(comfy-dialog-probe.md §①),**未实调** `confirm/prompt`——「`Promise<boolean>`/`Promise<string|null>`」按静态分析推测。实施第 0 步=真机各实调一次读返回值(是否 Promise、resolve 形态),把结论记入 `research/`(与探针同档);若实际为回调式或返回句柄,`ui-feedback.js` 内包一层适配(Promise 化),**消费方签名不变**(`myConfirm/myPrompt` 恒返 Promise)——适配成本封在薄包装内,AC22 按实调形态验收。

#### 9.2.2 富内容统一壳:新件 `web/stage-ui/overlay.js`(自绘,方案 B)

从 `detail.js` 浮层壳(`:220-293` OVERLAY_STYLES 的壳段 + `openDetail` 的挂载/Esc/关闭纪律)提取,零 ComfyUI import(node --test 可直跑):

- **API(纯数据进出)**:`open({ id, title, sub, content, maximizable = true, maximized = false, onClose }) → handle`(`maximized`=初始态:detail 四模式传 `true` 铺满起步,picker/video/image-feed 缺省 `false` 窗口态;C5 若按字面「一律铺满」收敛,改此缺省一行);`close(id)`;`closeTop()`;`state()` 快照(机器断言面)。双轨:文件尾挂 `window.MyStageOverlay`(IIFE 消费方读;**缺席回落消费方自持旧壳**,装载顺序不巧也不空窗,与 ui-feedback 同款回落纪律)。
- **壳规则**:遮罩 `position:fixed;inset:0;z-index:99998;background:rgba(3,6,12,.82);backdrop-filter:blur(10px);padding:0`(与 R3 定稿一致);面板常态=窗口式 `width:min(92vw,860px);max-height:84vh`,最大化态=铺满 `calc(100vw - 48px)`/`calc(100vh - 48px)`——**detail 四模式默认开在铺满态**(保持 AC7 成果),picker/video/image-feed 默认窗口态;标题栏(title+sub+最大化钮+✕)`flex:none` 恒可见;body `flex:1 1 auto;min-height:0` 滚动;字号基准 `font:400 var(--my-fs-body)/1.7 …`,内容类按 §9.1.3 升档。
- **焦点与键盘**:Esc 只关**栈顶**层(多层栈式,每层一个 root);Esc 监听挂 opened 层、随关注销(detail 现行纪律);关闭三途径(✕/Esc/点遮罩空白)与 `onRootClick` 判 `target===mask` 同款。

#### 9.2.3 五套弹层迁移表

| # | 现场件 | 现状(实读) | 迁移 |
|---|---|---|---|
| ① | `stage-ui/detail.js` | OVERLAY_STYLES 壳段(`:220-231` mask/panel/head)+ 内容段样式;单例 root/EscHandler(`:309-311`);写死 12px 基准 | 壳段删,`openDetail` 改调 `overlay.open({…, maximized:true})`;内容段样式保留并按 §9.1.3 升档;四模式行为(下钻/返回/换代警示/桥动作)零改 |
| ② | `image-feed-actions.js` `buildModal`(`:321-340`) | 内联 modal(z-index 99998,写死 12px;toast 在 `:305-314`) | 改调 `overlay.open` 窗口态;裁切/宫格交互逻辑零改 |
| ③ | `daoyan/picker.js`(`:20-38` CSS、z-index 99997) | IIFE 自持壳,写死 12px/9.5px | `open()` 内 `window.MyStageOverlay` 在场走统一壳(内容 HTML 沿用 `overlayHtml()`),缺席回落旧壳;字号升档 |
| ④ | `daoyan/video.js`(`:26-44` 全内联) | IIFE 视频浮层 z-index 99999,写死 12px/10px | 同上窗口态(视频本体 `max-height:76vh` 规则入壳内容) |
| ⑤ | 三处提示条(§9.2.1 表后三行)+ 五处原生框 | 各异 | 全部退役改 `ui-feedback` |

层级约定:统一壳内多层按开序递增 z-index(99998 起步,`+1/层`,99997 保给 ComfyUI 原生次层,不越 100000)。

#### 9.2.4 动作反馈进画布(三端数据面)

§8.3 的技术未知已核实:**收件箱只转运无结果态**——`bridge_actions.py:67-101` submit 返回 `{id,kind,duplicate}`,宿主 `comfy-bridge-action-consumer.ts` 派发即 ack(:150),执行结果现不回传。按 §8.3 预案走「storyboards 轮询端点附带」,三端各一处:

1. **sidecar** `bridge_sidepanel.py`:`update()` 接受可选 `lastActions`(清洗:每条 `{kind, ok, message, at, originProjectId, originEpisodeId}`,kind 白名单同 `bridge_actions.ALLOWED_KINDS`,message 截 200 字,环容 20 条 FIFO);`snapshot()` 原样带出。既有 `queue` 字段语义零改。
2. **App** `comfy-bridge-action-consumer.ts`:`ConsumeActionsOptions` 增 `onResult?: (item, ok, message) => void`;handler 执行包 try/catch(异常→`onResult(item,false,message)`,正常返回→`onResult(item,true,"")`);滞留/无处理器路径不发(滞留已有 onError toast)。`ComfyCanvasStudio.tsx` consume 调用处(:219)传 `onResult` 写入 useRef 环形缓冲;`pushBridgeStoryboards` 调用处(:304)把缓冲随推(新可选参 `lastActions`)。`comfy-sidecar-bridge.ts` `pushBridgeStoryboards`(:895)签名加可选参,失败静默纪律不变。
3. **画布** `stage-node.js` + `bridge-action.js`:
   - **`postAction` 增第 6 参 `originNode`**(可空;与 `button` 至少其一非空),三个发起口全接:
     - DOM 面板按钮(`stage-node.js:498`):`originNode` 缺省时按 `refreshBodyScroll` 同款查找法(`:541-549`,button→el→node 兜底);
     - **右键菜单「漫影 · *」动作族**(`stage-node.js:786` `act` helper、`:825` payload.actions callback):现两处 `postAction(kind, note, null, …)` 第三参恒 `null`,button 查找法无解——改 callback 闭包直取节点:两处钩子均在 `getExtraMenuOptions` 覆写内、`this`=被右键节点(末尾 `getExtraMenuOptions?.apply(this, …)` 可证),箭头 callback 捕获 `this` 作 `originNode` 传入;C8/R11 后续把更多按钮收进菜单「更多」,此路径为本反馈的主入口之一;
     - 画布动作矩形(`stage-canvas.js:474`):同 `null` button,该钩子内 `this.__myActionFlash` 在案=`this` 为节点,同款传 `this`。
   - 成功响应(`{id,kind,duplicate}`)后置 `node.__myActionNote={state:"submitted",kind,at}` 并即时更新头区 DOM 行 `.ms-action-note`(「已提交 HH:MM:SS」),同时 `myToast` info(「已提交·<动作中文名>」,§9.0 口径交代第 3 条);失败(catch 分支)置 `{state:"failed",message}` 红字 + `myToast` error。`renderDomBody` 重渲时重放该行(5 秒保鲜重建 DOM 后仍在;`__myStagePatch` 重渲同)。「进行中」不在此行实现——由既有 5 秒保鲜状态行的 running `statusText` 承担(§9.0 口径交代第 2 条)。
   - **轮询守卫放松**:`installQueuePoller` 现守卫 `if (!document.querySelector('.my-stage-body [data-live="queue"]')) return;`(`:601`)——`data-live="queue"` 仅 `stage-ui/shot-production.js:41` 渲染且需有 shots,单镜生产节点空态/缺席(或首注入前)时轮询**不发 fetch**,lastActions 永远读不到。改为:`data-live="queue"` **或** `.ms-action-note[data-state="submitted"]` 在场即放行(任一在案才 fetch;两者皆无维持空转省流量)。
   - 放行后同一 tick 读 `data.lastActions`:按 `originEpisodeId`===本图章 与 `kind` 匹配「`__myActionNote.kind===kind` 且 `state==="submitted"` 且 `__myActionNote.at <= 终条 at`」的节点,置 `{state: ok?"done":"failed", message}`;失败额外 `myToast` error。
   - **侧栏同 kind 覆盖语义(如实写明)**:侧栏(`sidebar.js:49` 直发 `postJson`,不走 postAction、无 originNode)发起的同 kind 动作,若某节点恰有同 kind `submitted` 残留,终态**会**推给该节点——这是**覆盖语义而非错写**:收件箱同 kind 去重(`bridge_actions.py:83-89`)意味着节点钮+侧栏同 kind 在队列里本就是同一条动作(最新意图胜出),执行结果对「该章该 kind」唯一,推给 submitted 节点=正确归因。不为区分来源加 origin 标记:收件箱条目无来源字段(`submit` 只收 kind/note/origin*),加标记须改条目结构与宿主消费端,超出第二期最小闭环;若后续需要,在第三期 R11「更多」菜单扩容时一并做。
   - 终态行不自动清除:被下一次同 kind 提交覆盖(与 5 秒状态行的保鲜语义互补,不冲突)。

### 9.3 文件白名单(22 件;非白名单件一律不碰)

**引擎 web/ 扩展(13)**:`my_nodes/web/theme.js`、`my_nodes/web/stage-node.js`、`my_nodes/web/sidebar.js`、`my_nodes/web/bridge-action.js`、`my_nodes/web/open-workflow.js`、`my_nodes/web/save-prompt-panel.js`、`my_nodes/web/image-feed-actions.js`、`my_nodes/web/ui-feedback.js`(新)、`my_nodes/web/stage-ui/overlay.js`(新)、`my_nodes/web/stage-ui/detail.js`、`my_nodes/web/stage-ui/shot-production.js`、`my_nodes/web/daoyan/picker.js`、`my_nodes/web/daoyan/video.js`

**测试(5)**:`my_nodes/web/ui-feedback.test.mjs`(新;node --test,行为测官方在场/缺席两路)、`my_nodes/web/stage-ui/detail.test.mjs`、`comfyui/tests/test_bridge_sidepanel.py`、`frontend/lib/comfyui/comfy/comfy-bridge-action-consumer.test.ts`、`frontend/lib/comfyui/comfy/comfy-sidecar-bridge.test.ts`

**sidecar/App(4)**:`comfyui/bridge_sidepanel.py`、`frontend/lib/comfyui/comfy/comfy-sidecar-bridge.ts`、`frontend/lib/comfyui/comfy/comfy-bridge-action-consumer.ts`、`frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx`

ComfyUI 前端包本体、引擎家 git、`docs/` 与布局规范零改(官方服务只调用不修改)。

### 9.4 TDD 步骤(先红后绿;测试落点=既有测试件+两个新测试件)

**第 0 步(前置取证,不改码)**:真机实调 `dialog.confirm`/`dialog.prompt` 各一次,钉返回形态(是否 Promise/resolve 形态),结论记 `research/`(§9.2.1;探针只枚举了 keys 未实调)。若形态与假设不符,`ui-feedback.js` 适配层消化,后续步骤签名不变。

**R10(先做——壳与反馈的字号基准依赖它):**

1. 红:`detail.test.mjs` 新增「R10 字阶契约」组——①`theme.js` 源码含 `--my-fs-body:`、`--my-fs-secondary:`、`--my-fs-minor:` 三定义;②节点面四件(`theme/stage-node/sidebar/shot-production`)源码零匹配 `/var\(--my-fs-(8-5|9|9-5|10|10-5|11|11-5)\)/`;③`stage-node.js` 源码零匹配 `/font:400 12px\/1\.65/`、`/font:600 11px\/1/`、`/11\.5px\/1\.5/`、`/font:400 11px\/1\.6/`(速查卡 :202);④弹层面四件(`detail/picker/video/image-feed-actions`)源码零匹配 **<11px 写死串** `/font-size:10\.5px/`、`/font-size:10px/`、`/font-size:9\.5px/`、`/font:400 10px/`(达标但写死的 12px/12.5px/11.5px/11px 系随壳迁移同轮清零,钉进步骤 4 红例,保证本步转绿后步骤 2 复跑即全绿)。跑 `node --test` → 红。
2. 绿:按 §9.1.1–§9.1.3 改节点面四件(弹层面写死字号随步骤 5 壳迁移同步清)→ 复跑全绿(既有 26 例同跑,防回归)。
3. 真机:七类节点+弹层逐消费处 `getComputedStyle().fontSize` 读数表 + 对比度基线表(§9.1.4 第 1 步)→ 定对比度终值 → 再一轮红绿钉色值契约(四件源码不含被退役的旧透明度串)。

**R4-弹层:**

4. 红:`detail.test.mjs` 新增「R4 统一壳契约」组——①`detail.js` 源码含 `from "./overlay.js"` 且不再含 `.dt-mask{` 壳段定义;②`overlay.js` 源码含 `maximizable`、`calc(100vw - 48px)`、`calc(100vh - 48px)`、Esc 栈顶语义串;③`daoyan/picker.js`、`daoyan/video.js`、`image-feed-actions.js` 源码各含 `MyStageOverlay` 回落引用;④弹层面四件零匹配 §9.1.3 表所列**达标但写死**的 `/font-size:12px/`、`/font:600 12px/`、`/font:400 12px/`、`/font-size:11\.5px/`、`/font-size:11px/`、`/font-size:12\.5px/`(随壳同轮代币化);⑤**同步更新既有 R3 壳例**(`detail.test.mjs:347-352`「1128 浮层壳样式契约」):迁壳后 `:349-350` 对 detail.js 的 `width/height:calc(…)` match 必红——该例断言面改为「detail.js 含 `from "./overlay.js"` + overlay.js 源码 match `width:calc\(100vw - 48px\)`/`height:calc\(100vh - 48px\)`、doesNotMatch `min\(720px,92vw\)`/`86vh`」;`max-width:72ch` 断言留在 detail.js(内容段 `.dt-col dd` 不迁)。→ 红。
5. 绿:新建 `overlay.js` → 迁 detail(铺满默认)→ 迁 picker/video/image-feed(窗口态)→ 复跑全绿(含步骤 1④ 弹层字号断言转绿);手验清单(浮层开合/遮罩关闭实点)记档。

**R4-反馈:**

6. 红(pytest):`test_bridge_sidepanel.py` 新增——update 带 `lastActions` 写入/snapshot 带出/超容 FIFO 截断/非法条目清洗/`queue` 语义不变。→ 红。
7. 绿:`bridge_sidepanel.py` 实现 → pytest 过(engines 域,见收官门)。
8. 红(vitest):`comfy-bridge-action-consumer.test.ts` 新增 onResult 成功/异常两例;`comfy-sidecar-bridge.test.ts` 新增 pushBridgeStoryboards 附 `lastActions` 请求体断言。→ 红。
9. 绿:两 ts + `ComfyCanvasStudio.tsx` 实现 → vitest 过。
10. 红(node):`detail.test.mjs` 新增「原生框清零+已提交反馈」组——白名单六件(theme/bridge-action/open-workflow/save-prompt-panel/image-feed-actions/stage-node)源码零匹配 `/window\.alert|window\.confirm|window\.prompt/`;toast 退役钉串两款:`image-feed-actions.js` 与 `save-prompt-panel.js` 零匹配 `/right:16px;bottom:16px/`,`open-workflow.js` 零匹配 `/left:50%;bottom:64px/`(myFreshnessToast 特征,:259);`bridge-action.js` 含 `myToast`、`__myActionNote`、`originNode`;`stage-node.js` 含 `ms-action-note`、`lastActions`、轮询守卫放松串(`data-live="queue"` 与 `ms-action-note` 双放行)。→ 红。
11. 绿:`ui-feedback.js` + `bridge-action.js` + `stage-node.js`(+`stage-canvas.js:474` 传 `this`、右键两口传 `this`)反馈腿 → 复跑全绿。
12. 红→绿(行为测):新建 `ui-feedback.test.mjs`(node --test;stub `window.app.extensionManager` 在场=官方 spy 被调;缺席=回落自绘/原生路径不炸、返回 Promise 形态稳定)。

**收官门(全量;三个入口分开跑,不混)**:
- node 腿:`cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs ui-feedback.test.mjs`(或目录扫描)全绿;
- pytest 腿:`npm run test:py -- --domain engines`——`test_bridge_sidepanel.py` 在 `backend/comfyui/tests/`,属 **engines 域**(`run-python-tests.mjs` buildDomains:engines=`pytest backend/comfyui/tests`;my_nodes 域只跑 `backend/comfyui/my_nodes/tests`,跑不到本件);
- vitest 腿:`npm run test:related -- apps/frontend/lib/comfyui/comfy/comfy-bridge-action-consumer.test.ts apps/frontend/lib/comfyui/comfy/comfy-sidecar-bridge.test.ts` + `npm run typecheck`(vitest 认不了 .mjs/.py,node/pytest 两腿已各跑)。
真机轮按 §9.5 AC 出读数与截图。

### 9.5 可量 AC 与不得变差(编号顺延 prd;AC16 起)

- [x] **AC16(R10·真机)** 默认基准(10px)下:七类节点正文类元素(`.ms-lines/.ms-md/.ms-rows/.ms-desc/.ms-statusrow/.ms-composer textarea`)计算样式 fontSize ≥13px(±0.5px);次要类(芯片/进度/按钮/资产名等)≥12px;最小信息类(徽章/磁贴标号/占位字)≥11px;节点与弹层内**不存在**计算字号 <11px 的信息性文字。**弹层侧逐处清单=§9.1.3 逐处表全列**(detail 17 处、picker 8 处、video 3 处、image-feed 5 处、两 toast 退役),逐行读数不许抽样。逐消费处读数表归 `research/r10-contrast-readings.md`。 〔1129 清欠终验:未过——节点面全绿(七类节点逐消费处 + `<11px` 全扫命中 0);弹层面 picker 统一壳分支不调 `ensureStyle()`(picker.js:248-263)→ 活文档无 `daoyan-picker-style` 样式块 → `.dy-pk-item small` 落 UA `smaller`=10.8333px(<11,160 处信息性文件名)、`.dy-pk-btn`=13(非 12 档);与 p2 附注 2 同根因,HEAD(ab7734372)未修;读数=research/p3-readings.md §1〕〔1129 未过收尾:根修三笔已入 HEAD——`168c47c95`(picker 统一壳分支补调 `ensureStyle()`,picker.js:252,消 160 处 10.8333px、`.dy-pk-btn` 回 12 档;vm 沙箱对拍:改前不注入/改后注入)、`d725ce042`(六处无效 `font:` 简写拆三句,600 字重落地;Playwright 计算值对拍旧 13px/400→新 12px/600)、`235b6e39a`(源码契约钉四则,detail.test.mjs 42/42、改前恰四红;收尾文书本轮亲跑复验 42/42);装机=11-29 10:07 新包,Resources seed 四件 md5==HEAD(收尾文书亲核)。**留未勾:装机面活复测未出读数**——复测轮未落 research/p4-readings.md、shots/ 无新件,弹层侧逐处复扫(§9.1.3 逐处表)与 `<11px` 全扫缺装机面读数;vm 沙箱/Playwright 对拍系提交内工程证据,不替代真机腿(缺口同记=r10-contrast-readings.md 头注「活复测留待下轮真机验收」)〕〔1129 最终复测:通过——装机面活测全绿,读数=research/p5-readings.md §1。①picker 统一壳:活文档 `style#daoyan-picker-style` 在场(2062 字)、`.dy-pk-item small`=11px×200 处全量同值、`.dy-pk-btn`=12px/600、picker 壳内 <11px=0;②七类节点+detail 双模+picker `<11px` 全扫均 0,节点面三档(13/12/11)与 p3 全绿一致无回退;③六处 font 拆句计算值:`.ms-btn` 12px/600×27 处、composer textarea 13px/400 显式落定、hints-fab 14px/600、detail 三处 12px/600。弹层逐处口径:本轮修复位(picker/detail)全活读,video/image-feed 非修复位维持 p3 读数(11px ✓/不可达,p5 附注 3)。装机=10:07 包(seed 四件 md5==仓库、修复特征串实查),复测实例=自起 9397〕
- [x] **AC17(R10·真机)** ComfyUI 字号设置基准改 12px 后:正文类计算字号同比放大(≥15.6px±0.5)——代币链路(`--comfy-textarea-font-size`→calc)活,非写死。 〔1129 清欠终验:通过——`app.extensionManager.setting` 基准 10→12:`--comfy-textarea-font-size` 10px→12px、正文类 13→15.6px(达标)、次要 12→14.4、最小 11→13.2;复原后三档 13/12/11 全还原;读数=research/p3-readings.md §2〕
- [x] **AC18(R10·真机)** 正文/次要/最小信息档文字前景对其实际合成背景的对比度(按读数表实测比值)≥4.5:1;`--my-text-dim` 仅出现在非信息装饰用途(逐处改判表在案)。 〔1129 清欠终验:未过——节点面 4 处 <4.5(`.ms-chip` 4.13/`.ms-row .sub` 4.25/`.ms-tile .ph` 3.49/`.ms-card .nm small` 4.16),全为 §9.1.4 点名的旧写死透明度系(stage-node.js:76/:134/:146/:177),设计定值轮「先量后改」未发生(`r10-contrast-readings.md` 不存在);dim 面两处信息性消费(theme.js:82 `.my-tree-badge`、:305 idle→「未生图」)逐处改判表不在案;弹层面全过(4.71–12.17);读数=research/p3-readings.md §4〕〔1129 未过收尾:定值轮已发生并落地——`r10-contrast-readings.md` 在案(§1 基线实测 4.13/4.25/3.49/4.16→§2 反推定 α:(178,188,204)系 .75、(160,172,190)系 .8→§3 改后同公式复算 4.72/5.37/5.26/4.99,公式与 p3 真机读数互证 ±0.03;§4 dim 逐处改判表:树计数徽章 theme.js:82+「未生图」:305 换 `--my-text-2`、theme.js 内 `var(--my-text-dim)` 消费清零、定义槽保留);修复=`5a1e7e3ae`、契约钉=`235b6e39a`(AC18 ①② 两则,42/42);装机=11-29 10:07 新包 seed md5==HEAD。**留未勾:改后比值为同公式复算非活机读数**——r10 头注自记「本轮未起装机实例:改后值为同公式复算(非活机 getComputedStyle 读数);活复测留待下轮真机验收」,装机面活复测(含 dim 面两处真机背景)未做、p4-readings.md 不存在〕〔1129 最终复测:通过——活机读数=r10-contrast-readings.md §6(本轮回写)。①四处活测 **4.69/5.39/5.24/5.00** 全 ≥4.5,合成背景与 p3 真机实测逐点相同([42,46,56]/[19,24,35]/[31,35,46]/[29,33,44])、与 §3 复算差 ≤1——活测/复算/改前三方互证闭合;②dim 面两处换档活证:活体解析色=color(srgb 1 1 1 / 0.55)=`--my-text-2`(非 dim 35%),探针比值 5.55/6.11 ≥4.5(宿主=画布层探针,侧栏本视图不渲染,带注记),`--my-text-dim` 定义槽在案。装机=10:07 包,复测实例=自起 9397;读数另见 research/p5-readings.md §2〕
- **AC19(R4·机器)** `node --test` 全绿:既有 26 例中**R3 壳例(:347-352)按步骤 4④ 更新断言对象**(改指 overlay.js,断言语义不减:几何 match+旧串 doesNotMatch 全保留),其余 25 例零改零败;R10/R4 新增契约例与 `ui-feedback.test.mjs` 全绿(detail.test.mjs 单文件跑 + 目录扫描跑)。
- **AC20(R4·机器)** web/ 白名单六件源码 0 处 `window.alert/confirm/prompt`;三处自绘提示条实现退役:`image-feed-actions.js` 与 `save-prompt-panel.js` 零匹配 `/right:16px;bottom:16px/`,`open-workflow.js` 零匹配 `/left:50%;bottom:64px/`(myFreshnessToast 特征,:259)。
- **AC21(R4·真机·行为断言)** 统一壳行为:①detail 四模式开在铺满态(AC7 读数复测不回退);②picker/video/image-feed 开窗口态,最大化钮可切铺满⇄窗口,再切回;③同开 detail+video 两层时 Esc 仅关顶层;④三途关闭(✕/Esc/点遮罩空白)逐层有效;⑤标题栏与关闭钮全程可见。
- **AC22(R4·真机+机器)** 官方服务在场(装机版)时:确认类弹官方 `dialog.confirm` 外观、提示走官方 toast(CDP 断言 `app.extensionManager.toast` 被调或行为截图),confirm/prompt 返回形态按第 0 步实调结论验收;官方缺席回落路径=**`ui-feedback.test.mjs` 行为测**(node --test:官方 spy 被调/回落不炸/Promise 形态稳定)+手验,不空窗。
- **AC23(R4·真机·行为断言)** 动作反馈:①点节点动作钮、**右键菜单「漫影 · *」动作、画布动作矩形**三发起口 → ≤500ms 该节点头区 `.ms-action-note` 出现「已提交」,并有画布内气泡(成功 info/失败 error);②桥断时头区红字失败原因+画布内 toast、无原生框;③宿主执行终态回写:**宿主 `onResult` 触发后 ≤10s** 内头区更新(推链:onResult→App 5s push tick `ComfyCanvasStudio.tsx:349`→画布 2s 轮询 `stage-node.js:615`;批量生图/视频执行本身以分钟计,不计入本时限);④「进行中」不由反馈行量——由既有 5 秒保鲜状态行 running `statusText` 承担(§9.0 口径交代第 2 条;验收看跑批节点状态行呈 running);⑤5 秒保鲜重渲后反馈行仍在;⑥单镜生产节点空态/缺席画布上动作终态也能回写(轮询守卫已放松,§9.2.4)。
- **AC24(不变差·真机)** R2 成果不回退:字号放大后复测 AC5 读数(七类节点×点击目标,pos/size 前后差 0、面板宽=节点宽−20±2px);AC6 展开/滚动读数复测。
- **AC25(不变差·机器)** `test_bridge_sidepanel.py` 既有例零改零败(**engines 域跑**:`npm run test:py -- --domain engines`,my_nodes 域跑不到该件);`comfy-bridge-action-consumer.test.ts` 既有例零改零败;人审硬门(`human-review-gate` 钩子)、回写绑定流程、open-workflow 新鲜度闸保底语义(官方服务缺席不挡排队)行为不变。
- [x] **弹层点验(R4·真机·组合项;1129 清欠终验的记账项,覆盖 AC20–AC23 的真机腿证据面)** 文本类提示/确认/输入走官方服务(toast/confirm/prompt 三触发实调,返回形态真机钉死=Promise\<boolean\>/Promise\<string\>);富内容统一壳(detail 四模式铺满 1872×1002@(24,24)、picker/video 窗口态);旧五套无残留;原生警告框清零(grep 六件 0+点验);自绘 toast 退役;动作反馈头区(点「停止生图」29ms 出「已提交」)+终态回写(≤15s 读得「宿主已执行」,App 面 lastActions 三端链活)。 〔1129 清欠终验:通过——两轮真机点验=research/p2-readings.md §3(旧包,web 面=HEAD)+research/p3-readings.md §3(11-29 07:22 新包,App 面含二期);AC19–AC25 未在本轮逐条单独复验,各腿机器门以二期执行轮在案结论为准〕

**不得变差项(汇总)**:浮层四模式全部交互(下钻/返回/换代警示/单镜动作钮/混音下拉);关闭三途径;R2 点击零变机制(`syncSize` 唯一写入点、`refreshBodyScroll` 不写外框);5 秒保鲜与队列徽章轮询;人审硬门;回写绑定确认语义(仅壳更换);`bridge_actions` 收件箱去重/收据/ack 语义;装机双读变量(`MY_*`/`MANYING_*`)与令牌自愈链;引擎家 git 恒 0 改动。

### 9.6 顺序、生效与回滚

- 顺序:R10 → R4-弹层 → R4-反馈(§9.4 编号即施工序);R4-反馈的 App/sidecar 腿与引擎腿可并行,AC23 之前两腿须齐。
- 生效:同 §6(仓库 → 引擎家同步 → 重启引擎 → 刷新 webview;装机定稿=热覆盖 Resources 种子或打包,仅用户明令)。
- 回滚:动手前 22 件原件拷 `backups/phase2/`(项目惯例);提交按 R10 / R4-弹层 / R4-反馈 分三笔、按路径圈定;提交后回滚=`git revert <提交号>`;三新件(`ui-feedback.js`/`overlay.js`/`ui-feedback.test.mjs`)纯新增,可整件撤回,回落路径保底意味着撤回后旧壳仍可用(迁移件未删旧壳定义前)。
