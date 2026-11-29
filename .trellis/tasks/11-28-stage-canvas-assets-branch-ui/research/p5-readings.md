# P5 终复测读数(2026-11-29 10:23–11:3x,装机 10:07 包;AC16/AC18 装机面活测 + AC11 三命令终态)

> 实例=自起 9397(前置:HID 空闲 4869s≥120 达标、无漫影进程、外接快照盘在);道劫 →「MY 工作流」画布(webview=远端引擎 192.168.0.101:17000,myScope=workflow,`--comfy-textarea-font-size`=10px 默认基准,guest 七 Stage 节点齐、graph 8 节点)。
> **部署前提(本轮实测)**:装机 Resources seed 四件 md5==仓库工作树(stage-node `d7ce7a64`/theme `912eec8e`/daoyan-picker `f9dba9f`/stage-ui-detail `df75afe8`,逐件 EQUAL);修复特征串在装机包实查(picker `ensureStyle()`×3、stage-node :76/:134/:146/:177 四处 `.75/.8` 新透明度、`font-weight:600` 拆句 16 处)。
> **远端引擎对齐**:webview 从远端引擎 `/extensions/my-nodes/*` 取 JS;引擎侧原为 06:37 旧版(47/55 件失配)。按 implement.md:337 先例(队列双空时局域网推送+备份)对齐——本轮队列连续单件流(有界等 4 分钟无双空窗口),裁定推送 **web 静态件**(引擎 python 进程作业期不消费、按请求读盘,不动 python、不重启引擎):tar 暂存 `E:\IP\tmp\my-nodes-web-new` → robocopy 覆盖,旧树备份 `E:\IP\tmp\my-nodes-web-bak-1129`;推送后 HTTP 口 55 件 md5 全量复核 **0 失配**;在跑单未受扰。偏差(未等双空)如实记档。
> 存盘:启动前快照 `20261129-102340-post-launch-p5-acceptance-1129`(12165 件/登记缺失 0/应用未在驾)。

## 1. AC16 装机面活测(通过)

### 1.1 ① picker 统一壳样式注入(p3 未过根因)

| 量 | p3 改前 | 本轮活测 | 判 |
|---|---|---|---|
| 活文档 `style#daoyan-picker-style` | 缺席 | **在场(textContent 2062 字)** | ✓ |
| `.dy-pk-item small` 计算字号 | 10.8333px ×160 处 | **11px ×200 处(全量同值)** | ✓ ≥11 |
| `.dy-pk-btn` 计算字号/字重 | 13px | **12px/600** | ✓ |
| picker 弹层内 <11px 有文本元素 | 160 处 | **0** | ✓ |
| 壳位 `.ov-panel/.ov-title/.ov-sub/.ov-x` | 13/14/12/15 | 13/14/12/15(未回退) | ✓ |

开启方式=`window.DaoyanPicker.open({zone:'own'})`(cards.js:677 同款真入口,统一壳分支 MyStageOverlay 在场)。

### 1.2 ② 七类节点+弹层面 <11px 全扫

| 扫描域 | 命中 | 判 |
|---|---|---|
| 七个 `.dom-widget` 内有文本元素计算字号 <11 | **0** | ✓ |
| detail 资产模式 `.ov-panel` 内 <11 | **0** | ✓ |
| detail 单镜模式 `.ov-panel` 内 <11 | **0** | ✓ |
| picker 开启态壳内 <11 | **0**(见 §1.1) | ✓ |

节点面逐消费处计算值(默认基准):body 档 13(`.ms-statusrow/.ms-desc/.ms-md/.ms-rows/.ms-skill-detail/.ms-head`)、secondary 档 12(`.ms-chip/.ms-prog-row/.ms-skill/.ms-row .sub/.ms-row .meta/.ms-asset-group b/.ms-card .nm/.ms-btn`)、minor 档 11(`.ms-card .nm small/.ms-tile .ph/.ms-tile .tt/.ms-badge`)——与 p3 §1.1 节点面全绿一致,无回退。`.ms-action-note` 本轮未渲染(无动作提交,p3 实点 12px 不涉修复位)。video 提示 span/image-feed 同 p3 口径未开(非本轮修复位;p3 读数 11px/不可达)。

### 1.3 ③ 六处 font 拆句后计算值(p3 时全部落无效串继承 13/400)

| 处 | p3 改前(活/探针) | 本轮活测 | 源写定意图 | 判 |
|---|---|---|---|---|
| `.ms-btn`(stage-node.js:180) | 13px/400 | **12px/600 ×27 处全量** | secondary/600 | ✓ |
| `.ms-composer textarea`(:195,探针) | 13px/400 | **13px/400**(显式落定) | body/400 | ✓ |
| `#my-canvas-hints-fab`(:224,探针) | 13px/400 | **14px/600** | 14px/600 | ✓ |
| `.dt-btn`(detail.js:257,单镜模式活读) | 13px/400 | **12px/600 ×4 处** | secondary/600 | ✓ |
| `.dt-select`(detail.js:265,探针) | 13px/400 | **12px/600** | secondary/600 | ✓ |
| `.dt-back`(detail.js:269,探针) | 13px/400 | **12px/600** | secondary/600 | ✓ |

**AC16 判定:通过**——p3 两根因(picker 统一壳缺 ensureStyle、六处无效 font 简写)装机面活测全部转绿,节点面无回退。

## 2. AC18 装机面活测(通过)

四处与 dim 面活测全表见 `r10-contrast-readings.md` §6(本轮回写)。要点:

- 四处活测 **4.69 / 5.39 / 5.24 / 5.00** 全 ≥4.5;背景与 p3 真机实测逐点相同([42,46,56]/[19,24,35]/[31,35,46]/[29,33,44]),前景与 r10 §3 公式复算差 ≤1——活测/复算/改前三方互证闭合。
- dim 面两处换档**活体解析色=color(srgb 1 1 1 / 0.55)(=--my-text-2,非 dim 35%)**;探针比值 5.55/6.11 ≥4.5(宿主=画布层,侧栏本视图不渲染,同 p3;带注记)。`--my-text-dim` 槽在案、`--my-text-2`=55% 在案。

**AC18 判定:通过**(①四处全过;②换档活证+槽位在案)。

## 3. AC11 三命令(命令一过、命令二过、命令三未过)

### 3.1 命令一 `MANYYING_ALLOW_APP_LAUNCH=1 npm run verify:installed`(apps/ 下)→ **EXIT=0 GREEN**

汇总行:`[verify-installed] 汇总:GREEN(shasum=EQUAL, manuals=EQUAL, smoke=passed)`;装机冒烟 passed(routes=6、workflowE2E=ok、assetVoiceFlow=ok、scriptAssetGenerationVoiceFlow=ok、pluginSettings=ok、whiteRatio=0.000;webviewStartup=skipped-background-pkg-无引擎环境,按设计)+ Launch Services 双击式启动复核(alive pid=8910→quit);报告 `apps/output/automation/verify-installed-report.json`。对 10:07 新包(含 AC16/18 样式修复)——1129 未过收尾留的「最新包缺命令一复跑」已补。

### 3.2 命令二 `MYSTUDIO_BACKGROUND_WORKFLOW_REPORT_PATH=output/automation/background-workflow-project-current.json npm run smoke:workflow:background:project` → **EXIT=0,报告 ok=true**

四阶段全 ready(script/assets/storyboard/workbench,storyboards=19、videoCandidates=7);ChapterVideo chapter001 后台点穿(derivedAssets=3、derivedImageWorkflows=3/3);前台违例=false;tracks 时长漂移 25.4s 数据侧记录不拦(骨架按 78bddb1d 设计)。报告 `apps/output/automation/background-workflow-project-current.json` ok=true、error=null——78bddb1d 后第三跑 ok=true(1129 收尾两跑+本轮一跑)。

### 3.3 命令三 `MYSTUDIO_ZOOM_PROBE_INPUT_REPORT_PATH=… MYSTUDIO_ZOOM_PROBE_REPORT_PATH=… node ./build/smoke/measure-workflow-zoom-performance.mjs` → **两跑同型 FAILED(未过)**

- 两跑均:`CDP Runtime.evaluate timed out after 10000ms`,报表 `output/automation/workflow-zoom-performance-current.json`(passed=false、rounds=**0**、四判据 transparentRatio/maximumNearBlackBandHeightCss/geometryFailureReasons/frameIntervalsOver100Ms **无读数**)。按「同一思路失败两次就停」停跑。
- **根因定谳(冒烟骨架侧,先读日志后下结论)**:`createCdpClient.send()` 内层传输超时 **10_000ms**(`measure-workflow-zoom-performance.mjs:255`)先于 `evaluate()` 外层 35s(:272)与导航表达式内部 waitFor 默认 20s(:334)触发;真项目克隆冷启「舞台就绪」实测 ~12.5s(clone 侧诊断日志:命令二同克隆 Run A `sidecar prewarm ready` 10:34:59.291 → `stage manuals start` 10:35:11.758,间隔 12.47s)>10s ⇒ 首个导航求值必撞内层超时。命令三轮 = 该路径**史上首次真正越门执行**(p3 被输入门禁拦、1129 收尾无报表),首跑即暴露骨架缺口——与 78bddb1d 修的命令二「冷拓扑预算与超时诊断」同类,但命令三骨架未获同款处置。诊断依据:探针自弃日志 + 克隆 userData `logs/diagnostics/diagnostics-2026-11-29.jsonl`(10:36:34.674 Renderer finished loading → 10:36:45.178 Renderer process gone killed=+10.5s;10:37:24.167→10:37:34.592=+10.4s,两跑同型)。
- 修法建议(不在本轮复测职权内,留冒烟主人侧):`:255` 的 CDP 单调用超时对长求值放宽带外(或 evaluate 通道独立于 send 包装),与命令二同款冷启预算。

### 3.4 AC11 判定:未过(①②过、③探针自身超时缺口无读数)

## 4. 截图清单(shots/,全 CDP Page.captureScreenshot=webview 激活态,仅目标窗口)

p5-ac16-0-canvas-overview / p5-ac16-1-picker / p5-ac16-2-detail-asset / p5-ac16-3-detail-shot / p5-ac18-1-sidebar / p5-ac18-2-dim-probe

## 5. 附注(如实记录)

1. 本轮误点核处:侧栏探针首次筛选误中 ComfyUI 核心「创建空白工作流」钮(hash 变更、标题带 `*`);引擎 userdata `user/default/workflows` 全树 **今日零新件**(dir /T:W 实查,最新 2026/11/15)——无落盘产物,纯本实例内存态,收摊 quit 不保存即无痕。
2. webview 读数全程未对挂载 webview `Page.reload`(配方纪律);picker/detail/探针元素用毕即除。
3. AC16 弹层面「逐处表」口径:本轮修复位(picker 8 处中壳位+btn+item small)与 detail 壳位/按钮位全活读;video 提示 span 与 image-feed modal 维持 p3 读数(11px ✓/不可达无数据),非修复位未重开。
4. 命令三报表与诊断日志路径:apps/output/automation/workflow-zoom-performance-current.json、/var/folders/…/mystudio-project-workflow-run-Lq7DCp/logs/diagnostics/(克隆随系统清理)。

## 6. 收摊记录

- 自起 9397 实例 11:4x 经 `osascript quit` 正常退出(进程清空实查);`open -a 漫影工作室` 恢复常驻(pid 99666)。
- 存盘:收尾快照 `20261129-105042-post-p5-acceptance-1129`(12165 件,与启动前 102340 快照同数=本轮存盘零变化)+ audit 一致(登记缺失 0/未登记 0)。
- 引擎家/远端引擎:python 零改动、引擎未重启;远端 web 件留 对齐态(=装机种子=仓库工作树,Mac→Windows 受控方向),旧树备份 `E:\IP\tmp\my-nodes-web-bak-1129`、暂存包 `E:\IP\tmp\my-nodes-web-1129.tgz`+`my-nodes-web-new`。
- 仓库:仅落本档与 r10 §6 回写+shots/ 六截图;产品代码零改动(只读);驱动脚本住 /tmp/p5(会话外)。
