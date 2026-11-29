# 证据档:历史与代码取证(2026-11-28)

> 全部只读取证,未改任何产品代码。行号以本日仓库工作树与现行引擎包为准;「已验证」=亲眼读到原文或命令输出,「未验证」=推断,执行阶段必须先复现。

## 0. 取证口径与没做成的步骤

| 手段 | 范围 | 结果 |
|---|---|---|
| ZCode 会话输入表只读扫描(`session_input`,`kind=sendText`,9615 条) | 2026-08-18 → 11-28,本机 ZCode 全量输入 | 拓扑类命中 3 条、布局变化类 27 条、弹窗类 4 条(逐条人工复核,见 §2) |
| `trellis mem extract` 定点读会话 | `sess_391e2c31`(分镜工作流)、`sess_8acdb4a3`(小说内容)、`sess_109e40c`(资产与分镜的联系) | 成功 |
| Codex / Claude Code 原始日志扫描(`~/.codex/sessions` 1125 件、`~/.claude/projects` 55 件) | 用户角色文本 | 拓扑类 0 命中 |
| **没做成**:`trellis mem search` 搜 ZCode 库 | — | 进程内存崩溃(exit 134),技能文档已记的已知问题,未重试 |
| **没做成**:真机复现「点击后布局变化」 | 用户在用的 App 实例(PID 29781,10:20 启动) | 该实例无调试口;用户正在操作,未驱动、未另起实例 |
| 记忆目录、任务档(`.trellis/tasks/**`)、项目文档、git 史 | — | 已查,见 §1–§2 |

## 1. 现状事实(代码,均已验证)

### 1.1 拓扑:三处说法,两处是分支、一处是串链

| 位置 | 内容 | 性质 |
|---|---|---|
| `apps/frontend/components/panels/studio/workflow-node-model-schema.ts:239-249` `PRODUCTION_FLOW_EDGES` | `script→scriptPlan`、`script→assets`、`scriptPlan→storyboardTable`、`storyboardTable→storyboard`、`storyboard→remotionProduction`、`remotionProduction→workbench` | 老画布边表:衍生资产的上游是剧本,且是分支终点 |
| `docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md:70-72` | 文本示意图「剧本 → 导演规划」「剧本 → 衍生资产」 | 文档:分支 |
| `apps/backend/comfyui/workflows/0_分镜/分镜工作流.json:354-403` `links` | `(1,2) (2,7) (7,3) (3,4) (4,5) (5,6)` = 剧本→导演规划→**衍生资产**→分镜表→… | ComfyUI 通用模板:**串链**;衍生资产的上游是导演规划,分镜表的上游是衍生资产 |

- 模板节点落位(`分镜工作流.json:5-331`):七个环节节点全在 `y=100` 一行,`x` 依次 80/1040/2000/2960/3920/4880/5840,尺寸 760×680;衍生资产是 id=7,排在导演规划与分镜表之间。
- App 打开画布=克隆模板再注入(`apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts:476-492` `applyStageInjections`):只改 `title`/`widgets_values`/`properties`/`color`/`bgcolor`,**不碰连线与位置**。所以拓扑只由模板 JSON 决定。
- 同文件 `:370-378` `MAINLINE` 注释原文「主线顺序+分支位(照旧画布 mainline;assets 分支与导演规划同排)`,`:451-453` 把 assets 映射到 id=7;`:5-14` 头注释却写「七环节链(剧本→导演规划→[衍生资产]→分镜表→…)」——同一文件内两种说法。
- 连线无执行语义:`apps/backend/comfyui/my_nodes/nodes/my_stage.py:8-9`「MY_FLOW 链只作连线语义(Queue 空跑无害)」,`:26-33` `upstream` 为可选输入。全仓无代码按连线推断环节就绪或上游。
- 槽位标签逻辑 `apps/backend/comfyui/my_nodes/web/stage-node.js:812-834`:剧本(链头)摘除入槽,其余节点入槽标「上游环节」、出槽标「下游环节」。
- 契约测试 `apps/backend/comfyui/my_nodes/tests/test_storyboard_template_contract.py:34-40`:只断言 MY_FLOW 连线**数量**为 6,注释写「1→2→7→3→4→5→6 环节链零断」,不钉端点。

### 1.2 节点内容面板与尺寸同步(`stage-node.js`)

- `:373-398` `mountDomBody`:`node.addDOMWidget(..., { hideOnZoom: false, getHeight: () => state.naturalH, getMinHeight: () => 80 })`。
- `:344-371` `measureNatural`:离屏探针量内容自然高,探针宽=`节点宽 − 28`。
- `:679-710` `syncSize`:按 DOM 读数**改写节点尺寸**——`h = max(computeSize 高, naturalH + chrome)`,再按「高超过宽就把节点拉宽(上限 720)」`:696-698`,最后 `:702-705` 直接按下标写 `node.size[0]/[1]`。
- 触发 `syncSize` 的入口:`renderDomBody`(`:663-676`,节点创建、装载、宿主 5 秒保鲜注入、markdown 就绪都会走)、`syncSizeFor`(`:509-518`,技能胶囊开合 `:415-424`、付费组稿器开合 `:475-506`)。
- 点击分发 `wireActions`(`:412-473`):技能胶囊→展开详情并重算尺寸;资产卡/分镜行/磁贴(`data-act="asset-detail"|"shot-detail"`)→`openDetail`;其余按钮→`postAction` 过桥。
- 样式 `:48-54`:`.my-stage-body` 与 `.ms-body` `pointer-events:none`,带 `data-act` 的卡/行/磁贴与 `.ms-btn` 才可点(`:147`)——不可点区域的点击会穿透到画布。

### 1.3 引擎前端(ComfyUI 前端 1.59.6 / 内核 0.46.3)对 DOM 部件的处理

引擎家真身=`~/Project/IP/漫影工作室/comfyui`(前端包 `comfyui_frontend_package-1.59.6`,内核 `0.46.3`);`custom_nodes/my-nodes` 134 个源码文件与仓库逐字节一致(0 差异)。

- `GraphView-*.js` `DomWidgets.updateWidgets`(每帧前景回调):内容面板容器宽=`(widget.width ?? node.width) − 2×边距`,高=`(computedHeight ?? 50) − 2×边距`;`node.width` 即 `renderingSize[0]`(`treeUtil-*.js` `get width()`)。
- 同文件 `DomWidget` 组件:在部件元素上监听 `focus`/`click`(`selectOn` 缺省值),回调里执行 `canvas.selectNode(node)` 与 `canvas.bringToFront(node)`——**点击节点内容=选中该节点并置顶**。
- 同文件 `useDomClipping`:设置项 `Comfy.DOMClippingEnabled` 缺省开启;有选中节点时,其他节点的 DOM 部件与选中节点区域重叠的部分会被 `clip-path` 挖掉。
- `treeUtil-*.js` `_arrangeWidgets`:DOM 部件高度=节点正文剩余空间(下限取 `getMinHeight`=80);`app-*.js` `DOMWidgetImpl.computeLayoutSize` 只把 `getMinHeight()` 当最小高,`getHeight()` 不进布局。

### 1.4 详情浮层(`apps/backend/comfyui/my_nodes/web/stage-ui/detail.js`)

- `:220-293` `OVERLAY_STYLES`:`.dt-mask` 全屏固定遮罩(`:221`);`.dt-panel{width:min(720px,92vw);max-height:86vh}`(`:224`)。
- `:502-521` `openDetail`:根节点挂 `document.body`,四种模式(整章镜清单/单镜/资产/轨道概览,`:43-72` 分派)共用同一壳;关闭=✕/Esc/点遮罩(`:367-379`、`:450-457`)。
- 测试 `stage-ui/detail.test.mjs`:20 例(本日实跑 20 pass 0 fail,命令 `cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs`),均为纯函数与「源码契约」式断言(如 `:208`),无样式几何断言。

### 1.5 装机副本(已核对)

- `/Applications/漫影工作室.app`(2026-11-28 10:16 打包)内 `Resources/backend/comfyui/workflows/0_分镜/分镜工作流.json` md5=`3dccaf9a39311e57fe6c1dabf9954c0a`,与仓库一致——用户看到的就是仓库现状。

## 2. 历史:诉求出现过几次,每次怎么处置的

| 时间 | 来源 | 内容 | 处置 |
|---|---|---|---|
| 2026-09-14 | 提交 `8be747a12`/`e2bbb7821`(任务 `09-14-generic-storyboard-workflow`) | 通用模板诞生,连线即串链 `(1,2)(2,7)(7,3)…`;衍生资产落位 `[880,940]`(第二行) | 任务说明写「照旧画布『锚点+数据面板』模式」,但连线没有照老画布边表 |
| 2026-09-16 | 提交 `e309ef56a` | 衍生资产落位改 `[1800,100]`,并入第一行 | 自此视觉上也在主干 |
| 2026-09-16 15:30 | 会话 `sess_d371c8c3` 用户原话 | 「连线要从左向右,从上向下的格局去展开,一定要遵守这个规则规范,落实到记忆中」 | 通用布局规则 |
| 2026-09-19 | `docs/comfyui-kb/画布布局规范.md:10` | 「恒向右/横向排版(铁律:每链横向一行,link target.x > origin.x;左向线=冻结豁免项钉死)」 | 机器判据 `layout_check.py:395-415` 按字面执行:目标 x ≤ 起点 x 即计「左向」 |
| 2026-11-15 08:01 | 会话 `sess_391e2c31`「分镜工作流」用户原话 | 「在这个分镜里面,这个"衍生资产",不是剧本资产的下游吗?为什么变成了导演规划的下游?」 | 任务 `11-15-derived-asset-detail` 的 `prd.md:22-24` 记为「谱系口径(承前问,**已答**)」:血缘层=剧本资产之子;工序层=工单由导演规划⑦签发——「UI 按工序位排布≠改父子血缘」。**只给了解释,没有立改造项,无 AC、无实施步** |
| 2026-11-15 08:02 | 同会话 | 「这些衍生资产点击后都不能展示详情…让其可以弹出详情逻辑」 | 同役落地「详情入 ComfyUI」本地浮层(即 §1.4) |
| 2026-11-26/27 | 提交 `afd3a3759`(布局整治役) | 模板位置与组框整体重排(衍生资产 `[1800,100]`→`[2000,100]`) | 连线未动;该役 AC 不含拓扑 |
| 2026-11-26 18:26 | 会话 `sess_8acdb4a3`「小说内容」用户原话 | 「这个弹窗布局,要放到到窗口最大布局」 | 任务 `11-26-novel-script-data-alignment` 落为「D6 编辑弹窗最大化(用户令)」:`NovelEditDialog.tsx:44` 改 `h-[calc(100vh-48px)] w-[calc(100vw-48px)] max-w-none`(四周各留 24px) |
| 2026-11-28 10:14–10:15 | 本会话 | 三句原话(见 PRD「背景」) | 本任务 |

### 2.1 「为什么一直没改」的结论(证据支撑)

1. 偏差在模板诞生那天就有:09-14 写通用模板时把七节点连成一条串链,没有照老画布边表(`script→assets`)接线;09-16 又把衍生资产并进第一行。
2. 11-15 用户已明确指出,但当次会话用「工序位排布」解释,并在任务档里标成「已答」——问题被当成问答结案,没有转成需求。
3. 之后两轮动过这张模板的任务(11-15 详情入 ComfyUI、11-27 布局整治)范围都不含拓扑;契约测试只数连线条数不钉端点,机器上没有任何东西会发现「上游接错」。

## 3. 「点击里面的内容后,布局会变化」

**用户截图读数**(1024×1146):「衍生资产」节点约 870×770 屏幕像素、带选中描边;节点内内容卡片只占左侧约 212 像素,资产卡第三列被切断、露出竖向滚动条。即:**节点满宽,内容面板远窄于节点且右侧被裁**。按节点 760 画布像素折算,缩放约 1.13,内容面板可见宽约 190 画布像素。

**已验证的会改布局/层级的机制**(哪一个是用户看到的,未验证):

| 编号 | 机制 | 出处 |
|---|---|---|
| M1 | 点击内容面板里的可点元素=选中节点并置顶(z 序变化;其他节点 DOM 部件与选中区重叠部分被裁) | 引擎前端 `DomWidget` 组件 |
| M2 | 点不可点区域(头区文字、正文空白)会穿透到画布,由画布选中该节点 | `stage-node.js:48-54`、`:147` |
| M3 | 点技能胶囊/付费组稿器=重算并改写节点尺寸(高度随内容,内容高于宽时还会把节点拉宽) | `stage-node.js:415-424`、`:475-518`、`:679-710` |
| M4 | 任何一次重渲(宿主 5 秒保鲜注入新载荷)都重算节点尺寸 | `stage-node.js:526-562`、`:663-676` |

**未验证、执行第一步必须量的**:内容面板容器宽为什么没跟上节点宽(§1.3 公式里 `widget.width` 是否被赋值、`renderingSize` 是否滞后),以及 M1 的裁剪是否切到了本节点。

## 4. 「点开弹窗,要布局放到全局最大才行」的解读依据

同一用户两天前对另一个弹窗说过同型的话(§2 表 11-26 行),当次按**指令**落地为弹窗最大化,四周各留 24px。仓库同范式原件:`NovelEditDialog.tsx:44`、`AssetsBatchCard.tsx:255`、`VisualManualEditorDialog.tsx:206`。故本任务按「详情浮层打开即铺满」理解;该解读已由用户 2026-11-28 确认(裁定 C4)。

## 5. 候选布局试算(`layout_check.check_workflow`,内存试算,未写盘)

试算件:`research/proposed-template-simulation.json`。

| 方案 | 机器门读数 |
|---|---|
| 现行模板 | 全 0;图幅 6580×1630;第一行步距 960/**1920**/960/960/960;组框间距 140/140/140 |
| 衍生资产正下方(x 与剧本相同),纵距 180 | 其余全 0,**`leftward`=1**(垂直连线被判「左向」) |
| 衍生资产在剧本下方、向右错开 40 / 80 / 120 | **全 0** |
| 纵距 200 | `spacing_far`=1(目标纵距 ≤180) |
| 衍生资产不进任何组框、说明节点不挪 | `occlusion`=1、`est_overlap`=1(压住说明节点) |

细比(均右错 80、纵距 180,机器门全 0):

| 变体 | 图幅 | 第一行步距 | 组框间距 | 说明节点 |
|---|---|---|---|---|
| (i) **采用**:下游整体左移 960 补位,说明节点放第二行空位 | 5620×1630(面积比 0.855) | 全部 960 | 60/140/140 | `[1010, 960]` |
| (ii) 导演规划及下游右移 80 | 5700×1630 | 1040/960/960/960/960 | 140/140/140 | `[1090, 960]` |
| (i) 但说明节点挪到最底下 | 5620×2390 | 全部 960 | 60/140/140 | `[80, 1720]` |

采用 (i) 的理由:没有任何一段节点间距变长(现状主干上「导演规划→分镜表」1920 → 960),图幅反而缩小;代价仅是组一与组二两个框离得近一些(60)。试算件即 (i)。

## 6. 影响面清单

| 文件 | 本任务关系 | 当前 git 态 |
|---|---|---|
| `apps/backend/comfyui/workflows/0_分镜/分镜工作流.json` | R1 主改件(共享真源,动手前过 `preflight_gate`) | 干净 |
| `apps/backend/comfyui/my_nodes/tests/test_storyboard_template_contract.py` | R1 契约:改为钉端点与落位 | 干净 |
| `apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.test.ts` | R1 新增「模板连线 ≡ 老画布边表」断言 | 干净 |
| `apps/frontend/lib/comfyui/storyboard/storyboard-pipeline-comfy.ts` | 仅头注释与拓扑同步 | 干净 |
| `apps/backend/comfyui/my_nodes/nodes/my_stage.py` | 仅文档字符串与拓扑同步 | 干净 |
| `apps/backend/comfyui/my_nodes/web/stage-node.js` | R2 主改件 | 干净 |
| `apps/backend/comfyui/my_nodes/web/stage-ui/detail.js` | R3 主改件(样式串) | 干净 |
| `apps/backend/comfyui/my_nodes/web/stage-ui/detail.test.mjs` | R3 样式契约断言 | 干净 |
| `docs/comfyui-kb/工作流详解.md:48-58` | R1 文档同步(分组归属) | 干净 |
| `docs/workflow/WORKFLOW_FULL_VIDEO_PIPELINE.md:70-72` | R1 文档同步(示意图与边表对齐) | 干净 |
| `docs/comfyui-kb/画布布局规范.md`、`.agents/skills/node-graph/OPTIMIZATION.md` | **不改**(C1 已裁为右错 80,故确定不改) | 他会话在改(M) |

不受影响、已核对:`ComfyCanvasStudio.test.tsx` 用的是测试内置的假模板,不读真模板;`workflow_layout_far_baseline.json` 模板条目 `{"main": 0}`,新布局读数仍为 0,基线不用动。

## 7. 真机取证配方(R2 取证与 AC4–AC8 验收用;出处=用户记忆档「UI 验收=亲眼看过」1126 补、「画布空白诊断配方」1126)

前提:只自起带调试口的实例,**不驱动用户正在用的实例**;动手前先查用户是否在操作。

1. 查空闲:`ioreg -c IOHIDSystem | awk -F'\t' '/HIDIdleTime/ {print int($NF/1000000000); exit}'`(秒)。为 0 或很小=用户在用,停手等待。
2. 单实例:App 是单实例,自起前用户的实例必须已退出(请用户退出,或经其同意后 `osascript` 正常退出);不得强杀。
3. 自起(不带 `MYSTUDIO_REMOTE_DEBUG` 环境变量,否则它会去抢常被占用的 9222):
   `env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY nohup "/Applications/漫影工作室.app/Contents/MacOS/漫影工作室" --remote-debugging-port=9397 >/dev/null 2>&1 &`
   约 4 秒后 `curl --noproxy '*' http://127.0.0.1:9397/json/version` 就绪。
4. 识别目标:`curl --noproxy '*' http://127.0.0.1:9397/json/list`——宿主页 `type:page`,引擎网页视图 `type:webview`。`ws` 库取自 `apps/node_modules/ws`(`createRequire(apps/package.json)`)。
5. 进画布:首页点项目卡(`.dashboard-project-card`)→ 侧栏「MY 工作流」(`.studio-nav-button`)→ 画布在「返回节点图」按钮后面。**页签未激活时网页视图是 0×0,必须切到画布页签再量**。
6. 读数从网页视图 guest DOM 与 `window.app` 取;所有 CDP 调用带超时;禁止对已挂载的网页视图 `Page.reload`(会让 guest target 永久消失、画布空白)。
7. 截图:CDP `Page.captureScreenshot`(webview 激活后);只截目标窗口,截完缩略(最长边约 768px)再外发看图。
8. 收摊:`osascript -e 'quit app "漫影工作室"'` 正常退出自起实例;之后 `open -a 漫影工作室` 恢复用户正常启动。
9. 改了扩展要看效果:仓库 → 引擎家(`POST /comfy/my/sync` 或 rsync)→ 重启引擎 → 刷新 webview;引擎家真身路径以 `GET /comfy/my/status` 的 `target` 为准。
