# R2 真机取证读数表(2026-11-28 14:09–14:4x,implement 阶段 3.2;只读)

> 前置检查:空闲 5197s、无他会话批量任务/打包进程、无在跑实例、远端引擎(192.168.0.101:17000)队列双空;装机版 12:43 打包(模板 md5=仓库)。实例=自起 `--remote-debugging-port=9397`;项目=道劫;启动后存盘快照已落(post-launch-r2-evidence)。
> 五组量(design §3.1):G1 `node.pos/size/renderingSize`;G2 部件 `computedHeight/width/y`;G3 `.dom-widget` 容器 rect+内联 `width/height/transform/clip-path`+计算 clip-path;G4 `.my-stage-body` rect+`.ms-body` clientWidth/scrollWidth;G5 `canvas.ds.scale/offset`+`selectedItems`。缩放恒 1.0(内联宽=画布像素);点击全走 CDP 真鼠标。
> 开工前给七节点部件全装 `widget.width` setter 陷阱(带写入栈);对 `.dom-widget` 内联宽做清空去污染(相邻动作间复位,受污染行前值栏可见 177/1920 等,不影响前后差判读)。

## 1. 逐目标读数(35 组;「零差」=五组量全同)

| 节点 | 目标 | 前容器宽/内联 | 后容器宽/内联 | widget.width 前→后 | node.size 前→后 | 选中 前→后 | 判读 |
|---|---|---|---|---|---|---|---|
| 剧本 | none | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | []→[] | 零差 |
| 剧本 | body | 740/740px | 740/740px | None→None | [760, 642]→[760, 642] | []→[] | 零差 |
| 剧本 | header | 740/740px | 740/740px | None→None | [760, 642]→[760, 642] | []→[] | 零差 |
| 剧本 | detail | 740/740px | 740/740px | None→None | [760, 642]→[760, 642] | []→[] | 零差 |
| 导演规划 | none | 740/740px | 740/740px | None→None | [760, 642]→[760, 642] | []→[] | 零差 |
| 导演规划 | body | 740/740px | 740/740px | None→None | [760, 642]→[760, 642] | []→[] | 零差 |
| 导演规划 | header | 740/740px | 740/740px | None→None | [760, 642]→[760, 642] | []→[] | 零差 |
| 导演规划 | detail | 740/740px | 740/740px | None→None | [760, 642]→[760, 642] | []→[] | 零差 |
| 导演规划 | skill | 740/740px | 188/188px | None→None | [760, 642]→[760, 642] | []→[2] | 容器塌 |
| 衍生资产 | none | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [2]→[2] | 零差 |
| 衍生资产 | body | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [2]→[2] | 零差 |
| 衍生资产 | header | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [2]→[2] | 零差 |
| 衍生资产 | detail | 740/740px | 177/177px | None→None | [760, 760]→[760, 760] | [2]→[7] | 容器塌 |
| 衍生资产 | card | 177/177px | 177/177px | None→None | [760, 760]→[760, 760] | [7]→[7] | 零差 |
| 分镜表 | none | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [7]→[7] | 零差 |
| 分镜表 | body | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [7]→[7] | 零差 |
| 分镜表 | header | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [7]→[7] | 零差 |
| 分镜表 | detail | 740/740px | 177/177px | None→None | [760, 760]→[760, 760] | [7]→[3] | 容器塌 |
| 分镜表 | row | 1920/None | 1920/None | None→None | [760, 760]→[760, 760] | [3]→[3] | 零差 |
| 分镜表 | skill | 1920/None | 177/177px | None→None | [760, 760]→[760, 642] | [3]→[3] | 容器塌+节点尺寸变 |
| 分镜面板 | none | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [3]→[3] | 零差 |
| 分镜面板 | body | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [3]→[3] | 零差 |
| 分镜面板 | header | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [3]→[3] | 零差 |
| 分镜面板 | detail | 740/740px | 177/177px | None→None | [760, 760]→[760, 760] | [3]→[4] | 容器塌 |
| 分镜面板 | tile | 1920/None | 1920/None | None→None | [760, 760]→[760, 760] | [4]→[4] | 零差 |
| 分镜面板 | skill | 1920/None | 177/177px | None→None | [760, 760]→[760, 642] | [4]→[4] | 容器塌+节点尺寸变 |
| 衍生资产 | card | 177/177px | 177/177px | None→None | [760, 760]→[760, 760] | [4]→[7] | 其它(选中变) |
| 单镜视频生产 | none | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [7]→[7] | 零差 |
| 单镜视频生产 | body | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [7]→[7] | 零差 |
| 单镜视频生产 | header | 740/740px | 740/740px | None→None | [760, 760]→[760, 760] | [7]→[7] | 零差 |
| 单镜视频生产 | detail | 740/740px | 177/177px | None→None | [760, 760]→[760, 760] | [7]→[5] | 容器塌 |
| 视频工作台 | none | 740/740px | 740/740px | None→None | [760, 559]→[760, 559] | [5]→[5] | 零差 |
| 视频工作台 | body | 740/740px | 740/740px | None→None | [760, 559]→[760, 559] | [5]→[5] | 零差 |
| 视频工作台 | header | 740/740px | 740/740px | None→None | [760, 559]→[760, 559] | [5]→[5] | 零差 |
| 视频工作台 | detail | 740/740px | 188/188px | None→None | [760, 559]→[760, 559] | [5]→[6] | 容器塌 |

## 2. 静态读数(不点击;截图所示缺陷的静态面)

- 七节点 G1:`pos` 与模板一致(80/1040/2000/2960/3920/4880/5840,y=100);`size` 760×(642 或 760,视频工作台 559);`renderingSize`≡`size` 全程零滞后。
- G2:部件 `width` 全程 `null`;`computedHeight` 616(642 型)/734(760 型);`y`=26。
- G3:容器内联 `width:740px`(=760−2×10 边距,「容器宽=节点宽−20」静态成立);transform=`scale(1)`;clip-path 内联与计算值均 `none`。
- G4:面板 rect 740×(596/714)≤节点内高;`.ms-body` clientWidth 707。
- G5:ds.scale=1.0;offset 随居中变化但每组前后差内恒定;selectedItems 随交互。

## 3. 动态机制归纳

1. **「详情」钮**(开画布内浮层的五型:衍生资产/分镜表/分镜面板/单镜视频生产/视频工作台):容器内联宽 740→**177**(视频工作台→188),面板与 `.ms-body` 同步塌;node.size/pos/renderingSize 不变;选中集变化;widget.width 恒 null。走 App 弹窗的两型(剧本/导演规划,view-doc)**不塌**。
2. **技能胶囊**:导演规划=容器 740→188、node.size 不变;分镜表/分镜面板=**容器塌 177 且 node.size [760,760]→[760,642]**(computedHeight 734→616 随缩)——一次点击两效应并发。
3. **卡/行/磁贴**:本轮干净态重试一次仅选中变化+浮层开、未再现宽塌(另两次始于污染态不计);**阶段 A 曾在干净态实拍塌缩 836.2→212.4 且读到 `widget.width=208`**(见 `ui-walkthrough/readings.md` §4)——该写入本轮陷阱(全程武装)零捕获,未复现,判定为偶发路径。
4. **正文空白/头区文字**:一律零差(连选中都不变——穿透画布后未落在节点命中区)。
5. **widget.width 陷阱**:七节点全程武装零写入、值恒 null → 本轮全部塌缩不经 `widget.width` 属性。
6. 源码定位(引擎包 `comfyui_frontend_package/static/assets/GraphView-Dh85FLak.js`):容器内联宽来自 `useAbsolutePosition.computeStyle`(width=widgetState.size[0]);`widgetState.size` 由每帧 `DomWidgets.updateWidgets` 以 `(widget.width ?? node.width) − 2×margin` 锁存。塌缩值 177/188 反推该帧读到 ~197/208 的瞬态宽并锁死,其后不回锁 740。本自研包全量核查无 `widget.width=`/容器 `style.width=` 写入(measureNatural 用独立离屏探针,`stage-node.js:344-371`)。

## 4. 决策树比对(design §3.2)

| 分支 | 判据 | 本轮读数 | 命中 |
|---|---|---|---|
| B1 | 点胶囊后 node.size 变,**其余目标不变** | 胶囊点击 node.size 变 ✓;容器宽同时塌 ✗ | 否 |
| B2a | 容器宽≠节点宽−20 **且 widget.width 为数字** | 容器宽≠740 ✓;widget.width 恒 null ✗(阶段 A 单次 208 亦非本包所写) | 否 |
| B2b | 容器宽随 renderingSize[0] 落后于 size[0] | renderingSize≡size 全程零滞后 | 否 |
| B3 | 选中后容器 clip-path≠none 或面板高>节点内高 | clip-path 恒 none;面板高 596/714≤内高 616/734 | 否 |
| **B4** | 以上都不是 | **命中**:引擎前端每帧锁存器在「选中变化/画布内浮层开/胶囊展开」瞬间把 ~197–208 瞬态宽锁进容器,widget.width 与节点尺寸均无恙;写入者不在本包 | **是** |

**分支裁定(3.3):B4——按 design §3.2「停:把读数表与初步归因报给用户,补设计后再动」。** 依据:四条在树分支判据逐条被 35 组读数否定(§4 表);塌缩写入点在 ComfyUI 前端包(DomWidgets.updateWidgets/useAbsolutePosition 的 widgetState.size 锁存),非自研 `stage-node.js`、非本包任何扩展,亦非 B1/B2a/B2b/B3 四种自研侧修法可消解的形态(B1 修法止不住「详情」钮路径的容器塌缩;B2a 无本包写入可移除;B2b/B3 前提读数不存在)。阶段 A 单次 `widget.width=208` 写入同源包外(本轮陷阱零捕获=偶发),归并入 B4 归因。

## 5. B4 二段(0a0651229)+M4(f7caa07a)修复后复验(2026-11-28 22:0x–22:30,装机终验轮)

> **部署态**:装机 App=22:0x 新包(另一会话 dwfrun-850b457c 打包,Resources 三件 md5==HEAD:stage-node.js `280f09bd…`(含 M4+B4一段+B4二段)、detail.js `70fcb604…`、模板 `ee7e418f…`);实例=自起 9397,落**远端引擎**(192.168.0.101:17000,用户 remote-engine.json 设置,未动)。远端 my-nodes 原为 4a791d22 版(stage-node.js=`15f60814…`,缺 M4/B4二段)——本轮前置同步:单件推送 HEAD 版 stage-node.js 到 `E:\IP\漫影工作室\comfyui\ComfyUI\custom_nodes\my-nodes\web\`(远端队列双空;旧件备份 Windows `%TEMP%\stage-node.js.bak-1128-15f60814`),引擎 HTTP 口复核 `/extensions/my-nodes/stage-node.js`=280f09bd==HEAD,webview 经宿主 `webview.reload()` 重载。守卫活性证:七节点 `my-stage-body` 部件全带 `__myWidthGuard=true`、`widget.width` 读数恒 `undefined`。缩放 0.273(fit 态),点击全走 CDP 真鼠标(guest Input 域),启动后存盘快照 `20261128-215858-post-launch-b4-final-1128`(11642/11642 一致)。

### 5.1 用户三报原样复现(最重)

刷新(webview.reload)后对「分镜面板」双击——**正文区双击、标题栏双击各一遍**:

| 步 | pos | size | 容器内联宽 | 面板可见宽(.my-stage-body rect/scale) | widget.width |
|---|---|---|---|---|---|
| 基线(刷新后未点) | [2960,100] | [760,642] | 740px | 740 | undefined |
| 双击正文后 | [2960,100] | [760,642] | **740px** | 740 | undefined |
| 双击标题栏后 | [2960,100] | [760,642] | **740px** | 740 | undefined |
| 双击后再开「详情」浮层 | [2960,100] | [760,642] | **740px** | 740 | undefined |

→ **窄条钉死(旧缺陷 ~348px/177px)未再现**;面板可见宽=节点宽 760−20=740(差 0,容差 ±2 内)。截图 `shots/b4-ac5-after-dblclick.png`、`shots/b4-canvas-overview.png`。

### 5.2 七类节点 × 七目标矩阵(点击前后)

全 35 组尝试,命中目标 24 组(**全部零差**):pos/size/内联宽/内联高/面板可见宽/.ms-body clientWidth 点击前后逐一相同;`widget.width` 全程 undefined(B4 守卫 getter 恒空生效)。各节点 size:剧本/导演规划/衍生资产/分镜表/分镜面板/单镜视频生产=760×642,视频工作台=760×437;容器内联宽一律 740px=节点宽−20。

| 节点 | 命中目标 | 差 |
|---|---|---|
| 剧本 | detail/body/header/card | 全 0 |
| 导演规划 | detail/body/header/skill | 全 0 |
| 衍生资产 | detail/body/header/card | 全 0 |
| 分镜表 | detail/body/header/row/skill | 全 0 |
| 分镜面板 | detail/body/header/tile/skill | 全 0 |
| 单镜视频生产 | detail/body/header/row | 全 0 |
| 视频工作台 | detail/body/header/row | 全 0 |

(未命中=该节点无此目标,SKIP:如剧本无 row/tile/skill。)技能胶囊开合三节点(导演规划/分镜表/分镜面板)各做 开→合 一对:开合前后 size/容器宽全零差(M4 refreshBodyScroll 生效)。

### 5.3 判读

**AC5 通过**:①点击前后 pos/size/容器宽全部差 0;②面板可见宽=节点宽−20(740=760−20,差 0);③刷新后双击不再钉死窄条(740px 恒定,含双击后再开浮层)。旧 B4 指纹(177/188/348 锁存)零再现。

### 5.4 AC6(技能详情/组稿器展开不裁、正文可滚,同轮实测)

- **技能详情展开**(导演规划/分镜表/分镜面板三节点,胶囊开→合→再开各测):展开态 `.ms-skill-detail` 可见 690×96 图 px(缩放 0.273 下屏显 188.4×26.2),`scrollWidth 673 == clientWidth 673` → **横向零裁切**;内容超高走内部滚动(设计 max-height 96px)。开/合/再开三态节点 size 恒 [760,642]、容器内联宽恒 740px;展开时正文滚动区收缩(导演规划 .ms-body clientHeight 243→145)=M4 `refreshBodyScroll` 按节点内高重排,外框不动。截图 `shots/b4-ac6-skill-open.png`。
- **组稿器**(导演规划「重新生成导演规划 ⭐」付费钮触发):展开 `.ms-composer` textarea `scrollWidth 224 == clientWidth 224` →**零裁切**;节点 size 前后恒 [760,642]、容器宽恒 740px;「取消」收起后几何与展开前全同。截图 `shots/b4-ac6-composer-open.png`。
- **正文可滚**(剧本节点):`.ms-body` overflow-y=auto、scrollHeight 888 > clientHeight 424;CDP 真滚轮(deltaY 320)后 scrollTop 0→320,节点 size/容器宽零变。截图 `shots/b4-ac6-body-scroll.png`。