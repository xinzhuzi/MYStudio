# 阶段 A 真机走查读数(2026-11-28 13:05–13:45,只读)

> 执行:主会话子代理「真机操作员」。实例=装机版自起 `--remote-debugging-port=9397`(经用户批准让机);只截目标窗口(CDP 逐 target 截图,非全屏);产品代码零改动。截图缩略(最长边 768px)存本目录。
> 环境:项目=道劫(IP/MA);引擎=**远端 Windows 192.168.0.101:17000**(本机 17001 未起,画布走远端);装机版 `/Applications/漫影工作室.app` 12:43 打包(他会话),`0_分镜/分镜工作流.json` md5 与仓库一致(`3dccaf9a…`)。数据保护:启动后快照 ×3(130607/131402/134533,外接盘,只留一份)+ 收尾 audit「一致」。

## 1. 会话实录(供复核)

- **量测坑(配方修正)**:本机 `ioreg` 输出的 `HIDIdleTime` 行值前无制表符,任务档 A.1 的 `awk -F'\t' … int($NF/1e9)` 取到整串 `"HIDIdleTime" = N` → int() 恒 0(首检误报「空闲 0 秒」)。本机可用版:`ioreg -c IOHIDSystem | awk '/HIDIdleTime/ {gsub(/[^0-9]/,"",$NF); print int($NF/1000000000); exit}'`(首检时真实空闲≈1250s,上报用户后获准让机)。

- 13:05:50 实例①起,13:06:33 被他会话 verify:installed 前置退出带走;13:12:29 实例②起(稳定 90s 验活),13:29:23 被优雅退出;13:30:42 实例③起(稳定 90s),13:35:52 被优雅退出。两次无头案后经快照名「20261128-133701-pre-build-1128-isolated-final-after-graceful-quit」定位:**他会话 build-mac 链在打包前优雅退出在跑的 App**(两机共用一台装机目标的并行冲突,非神秘进程)。经用户裁决做一次 ≤5 分钟冲刺:13:39:10 实例④起,完成全部剩余项,13:44 正常退出并 `open -a` 恢复。
- 远端引擎队列:进场时 queue_running=1(进画布的 MY_FLOW 空跑,瞬时),随后双空复验;走查全程零生成动作。
- 冲刺前快查(用户令):装机版未在跑;无他会话 smoke/verify 环(仅 Lark Helper 参数串巧合含 "verify")。

## 2. 七类环节节点读数(A.4)

测法:webview 内 `getComputedStyle`+`getBoundingClientRect`;缩放两档(0.85 / 1.13)。离屏节点 DOM 不挂载(引擎行为,读数为 0)。

| 节点 | node.size(静观) | `.my-stage-body` 宽@0.85 | 字号:正文/徽章/芯片 | 头区状态文字色 | 按钮数 |
|---|---|---|---|---|---|
| 剧本 | [760, 642↔760] | 629 | 11.5px / — / 10px | rgb(52,211,153)(已完成) | 2(全文/编辑) |
| 导演规划 | [760, 642] | 629 | 11.5px / — / 10px | rgb(52,211,153) | 3(+付费生成) |
| 衍生资产 | [760, 642↔760] | 629(塌缩后 172@0.85 档、212.4@1.13 档) | 12px / — / 10px | rgb(248,113,113)(失败 13 项) | 2(详情/重新抽取资产) |
| 分镜表 | [760, 642] | 629 | 12px / — / 10px | rgb(52,211,153) | 3(+付费生成) |
| 分镜面板 | [760, 760] | 629 | 12px / — / 10px | rgb(248,113,113)(缺视频 19 镜) | 7 |
| 单镜视频生产 | [760, 760] | 629 | 12px / 9.5px / 10px | rgb(248,113,113)(有失败) | 8 |
| 视频工作台 | [760, 559] | 629 | 12px / 9.5px / 10px | rgb(148,163,184)(未开始/已导出成片) | 2 |

- **尺寸翻转(无点击)**:跨量测节点高在 642↔760 间变(剧本 642→760、衍生资产 760→642),单次 32 秒定点采样(2s×16)内零变化——翻转发生在 DOM 挂载/视图变更引发的渲染周期(M4 实证,见 §4)。
- **头区对比度(WCAG,保守合成:5% 白 headBg 叠纯黑底)**:状态文字 7.03–10.11:1(绿 10.11 / 红 7.03 / 灰 7.58),正文 12.24–21.0:1——**均 ≥4.5:1**(PRD R10「对比度未实测」项的首批实测值;真实底色略亮于纯黑,比值只会更高)。
- DOM 部件容器 `widget.width`:七节点全部 `null`(未赋值态),容器类 `dom-widget size-full`。

## 3. 分镜面板磁贴 + 当前章(A.4)

- 磁贴:19 个,6 列(grid 112.9px/列,gap 5px),格子 96×128 CSS px@0.85 → **宽高比 0.75=3:4 竖幅**;缩略图 `naturalWidth×naturalHeight`=**768×432=16:9 横幅**;`object-fit:cover` 下画面可见宽=0.75/1.7778=**42.2%**(每格只露中间约四成宽)。19 镜=4 行(6+6+6+1),与盘点推算一致。
- 占位字(U10):每贴 `.ph`(文本 S01…S19)`position:absolute;inset:0`、**背景 rgba(0,0,0,0) 全透明**,DOM 序在 `<img>` 之后=画在图上方;底部另有 `.tt` 标题条重复同一标题。768px 缩略图上 11px 半透明字不可辨(原分辨率下为 11px/55% 透明)。
- **当前章可见性**:画布节点上无任何章标识(全文扫描仅命中描述性「当前章节」字样);唯一可见处=引擎左侧栏「漫影:分镜/工作流」页签(aria-label 全串)→「分镜阶段」面板顶部徽章,文本 **`chapter-001`**(内部代号,非「第 1 章」式用户语言),坐标 x=100,y=109。App 侧 A04「全文」弹窗标题含「道劫 EP01:断剑为谁而鸣」。

## 4. U02 动态取证(衍生资产节点,缩放 1.13;点击前→后)

| 目标 | pos | size | scale/offset | 面板宽 bodyW | 选中 | 浮层 |
|---|---|---|---|---|---|---|
| 头区文字(.ms-statusrow) | 不变 | 不变 | 不变 | 不变(836.2) | false→false | 无 |
| 正文空白(.my-stage-body 尾部) | 不变 | 不变 | 不变 | 不变(836.2) | false→false | 无 |
| 资产卡(data-act=asset-detail) | 不变 | 不变 | 不变 | **836.2→212.4** | **false→true** | 资产详情开 |

- 212.4/858.8(节点可视宽)=**24.7%≈四分之一**——用户截图现象完整复现。
- 根因链:点卡后该节点 DOM 部件 `widget.width` 由 `null` 变 **208**(212.4=208+2×边距),面板宽从此按 208 画布像素渲染;**Esc 关浮层后仍 208(塌缩持续)**;把 width 置回 null 后下一帧面板即恢复 836.2。
- **写入者不在本包**:全包 `rg '\.width\s*='` 仅 `image-feed-actions.js:270`(HTMLCanvasElement,无关);同节点第二次点卡不再写(写入仅发生在该 DOM 部件挂载后的首次 openDetail)。→ 208 由引擎前端本体在选中/编排路径写入(具体行待阶段 3 定位)。
- 属性陷阱复核:对 `widget.width` 装 setter 陷阱后二次点卡 0 次写入,与上条一致。

## 5. 详情浮层几何(S03)

- 面板 `width:min(720px,92vw)`→实测 **720**(视口 1920);`max-height:86vh`→视口 1050 时帽 903,实测整章镜清单 903 / 单镜 811 / 轨道概览 520 / 资产(首拍)同壳。
- 四模式实拍:s03-1 资产、s03-2 整章镜清单、s03-3 单镜(磁贴直点进入;**清单行点击进不去**,见新发现 N2)、s03-4 轨道概览。

## 6. A.6 官方服务探针(详表见 `../comfy-dialog-probe.md`)

`app.extensionManager.dialog` **无 `show`**;实际方法 `showExtensionDialog/prompt/confirm/showErrorDialog…`;`toast`=`add/addAlert/dismiss/dismissAll/error/info/loading/success/warning`;`import("/scripts/vue.js")` 报 `Failed to fetch dynamically imported module: http://192.168.0.101:17000/scripts/vue.js`;`window.Vue/ComfyVue` 均 undefined;`showExtensionDialog({title,render:普通DOM函数})` 调用不抛错但**无可见弹窗**。

## 7. 未竟项(原因如实)

- **A06 对比两帧/上一版、A08 进入图工作流**:被新发现 N1(浮层桥动作 403)挡死——按钮在画布内、执行要过桥、过桥无令牌(见 §8 N1)。
- **A07 视频工作台页八区块**:入口「打开预看成片」在当前章无成片,宿主回 toast「暂无预看成片:请先运行『一键生成所有视频』合成」(a02-app-toast-fc-blocked.png 即此瞬间);只读走查不合成,未强行进入。工作台页另一入口(工作台节点「详情」过桥分支)被引擎本地浮层(S03-4)截胡,同样到不了 App 页。
- **U25 首帧回落**:图重载(serialize→loadGraphData)全程 131 采样@120ms 仅见 markdown 态,`ms-lines` 回落态 0 次——模块已缓存,回落只在冷加载窗口;本轮无法在不重载页面的禁令下复现(禁 Page.reload)。
- **S06 原生警告/确认框、图片动作浮层、导演台浮层**:触发条件均为生成/删除类动作或图工作流深径,只读走查不触发;A02 类气泡已由 a02-app-toast-fc-blocked.png 代证(App 窗口右下、画布外)。
- U02 之 M3(技能胶囊开合改尺寸)未单独实测(冲刺窗口未及);代码在案 `stage-node.js:415-424、:475-518`。

## 8. 新发现(不在盘点「待看」清单,真机实锤)

- **N1 浮层桥动作全 403**:`detail.js:331-351 submitBridgeAction` 用裸 `fetch(BRIDGE_URL 默认 127.0.0.1:17595)`——不带 `X-Manying-Image-Token`、不读 `/my_bridge/config` 的 `bridgeUrl/bridgeToken`(该口实测 200 且两项皆有)。实拍:单镜详情浮层点「对比两帧」→浮层动作状态行「提交失败([object Object])」;节点按钮走 `bridge-action.js postAction`(带令牌)不受影响。复现:在画布网页视图控制台 `fetch('http://127.0.0.1:17595/comfy/bridge/actions',{method:'POST'})` → 403。波及:对比两帧/对比上一版/进入图工作流/重出本镜/存为关键帧/自动抽帧/混音下拉=**AC8 的「单镜动作钮与混音下拉」点验会被它挡住**。
- **N2 清单行点击不进单镜**:`detail.js:465-468` 行点击分发 `showRequest({...current.request, kind:"", act:"shot-detail", shotId})` **未置 `mode:"shot"`**,current.request.mode 仍是 `chapterShots`→重拉清单重渲染。真机两次(合成点击+CDP 真鼠标)均停在「整章镜清单」;从分镜面板磁贴直点(走 `resolveDetailRequest`)可正常进单镜。
- **N3 引擎在远端**:本机引擎 17001 未监听,画布 webview=192.168.0.101:17000;远端 `my_nodes` 与仓库逐字节一致(CRLF 差异除外,`detail.js` 归一后 diff=0)。走查结论对远端/本地引擎均成立。
- **N4 侧栏页签名**:「漫影:分镜/工作流」页签的 aria-label 是说明句「漫影:分镜/工作流——按所在模块定默认页签」,轨上可见文本仅「漫影」。

## 9. 截图清单(本目录,均为 768px 缩略)

s01-0-canvas-overview / s01-1-script / s01-2-director-plan / s01-3-assets / s01-4-storyboard-table / s01-5-storyboard-panel / s01-6-shot-production / s01-7-workbench / s02-node-context-menu / s03-1-asset-detail / s03-2-chapter-shots / s03-3-shot-detail / s03-4-tracks-overview / s04-quickcard / s05-sidebar / s07-hints-note / a02-app-toast-fc-blocked / a04-doc-viewer / a05-editor / a6-official-dialog-probe / a06-1-compare-frames-noop(403 后空按快照,佐证 N1)。

> 原始全分辨率 PNG 在 `/tmp/stageA/shots/`(临时目录,收摊后随系统清理;如需留档请从速拷走)。
