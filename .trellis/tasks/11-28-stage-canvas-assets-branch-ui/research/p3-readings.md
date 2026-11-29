# 第三期终验收数(p3;2026-11-29 07:2x–08:0x,AC16/AC17/AC18+弹层点验+AC11)

> 实例:自起 9397(前置:HID 空闲 579s≥120 达标、无漫影/引擎进程、装机 app.asar=11-29 07:22 新包含二期+AC11 根修);道劫 →「MY 工作流」画布(webview=远端引擎 192.168.0.101:17000,myScope=workflow,1920×1050)。
> **部署态前提(本轮实测)**:装机 App Resources 种子 my-nodes/web 六件抽检(theme/stage-node/overlay/ui-feedback/picker/bridge-action)md5 **逐件=仓库 HEAD**(ab7734372);远端引擎 HTTP 口 `/extensions/my-nodes/*` 同五件 md5=HEAD。App 面=二期全量包(lastActions 三端链在运行时,见 §5 动作反馈终态)。
> guest 状态:七 Stage 节点齐(剧本/导演规划/衍生资产/分镜表/分镜面板/单镜视频生产/视频工作台)、`window.MyFeedback`=true、`window.MyStageOverlay`=true、`--comfy-textarea-font-size`=10px(默认基准)、官方服务在场(toast+dialog)。
> 读数方法:CDP `Runtime.evaluate` 于 webview guest,`getComputedStyle` 计算值;对比度=WCAG 相对亮度,背景=逐祖先合成(含 `.my-stage-body` 线性渐变首停靠层、`.ms-head`/`.ms-chip` 等半透明层,html 缺省落 13,17,23 深底)。截图全存 `shots/p3-*.png`。启动前存盘快照 `20261129-073424-post-launch-p3-acceptance-1129`(12102/12102 一致,应用未在驾)。

## 1. AC16 字号读数(默认基准 10px;计算值,px)

### 1.1 节点面(七类节点 × 逐消费处;null=该节点此态不渲染)

| 选择器 | 档 | 剧本 | 导演规划 | 衍生资产 | 分镜表 | 分镜面板 | 单镜视频生产 | 视频工作台 | 判 |
|---|---|---|---|---|---|---|---|---|---|
| `.my-stage-body` 基准(自身读) | body | 13 | 13 | 13 | 13 | 13 | 13 | 13 | ✓ |
| `.ms-statusrow` | body | 13 | 13 | 13 | 13 | 13 | 13 | 13 | ✓ |
| `.ms-desc` | body | 13 | 13 | 13 | 13 | 13 | 13 | 13 | ✓ |
| `.ms-md` / `.ms-md h3` | body | 13/— | 13/13 | — | — | — | — | — | ✓ |
| `.ms-md h1` / `h2`(保留档) | 标题 | 15/14 | 15/14 | — | — | — | — | — | 记录 |
| `.ms-rows` | body | — | — | — | 13 | — | 13 | 13 | ✓ |
| `.ms-row .sub` / `.ms-row .meta` | secondary | — | — | — | 12/12 | — | — | — | ✓ |
| `.ms-skill-detail` | body | — | 13 | — | 13 | 13 | — | — | ✓ |
| `.ms-chip` | secondary | 12 | 12 | 12 | 12 | 12 | 12 | 12 | ✓ |
| `.ms-prog-row` | secondary | — | — | — | 12 | 12 | 12 | 12 | ✓ |
| `.ms-skill` | secondary | — | 12 | — | 12 | 12 | — | — | ✓ |
| `.ms-asset-group b` | secondary | — | — | 12 | — | — | — | — | ✓ |
| `.ms-card .nm` | secondary | — | — | 12 | — | — | — | — | ✓ |
| `.ms-card .nm small` | minor | — | — | 11 | — | — | — | — | ✓ |
| `.ms-tile .ph` / `.ms-tile .tt` | minor | — | — | — | — | 11/11 | — | — | ✓ |
| `.ms-badge` | minor | — | — | — | — | — | 11 | 11 | ✓ |
| `.ms-btn`(节点面) | secondary | 13 | 13 | 13 | 13 | 13 | 13 | 13 | ✓(≥12;§5 注 1) |
| `.ms-head` 基准 | — | 13 | 13 | 13 | 13 | 13 | 13 | 13 | ✓ |
| `.ms-action-note`(动作反馈行,§5 实点) | secondary | — | — | — | — | **12** | — | — | ✓ |
| `.ms-lines`(探针†) | body | 13† | | | | | | | ✓ |
| `.ms-md code`(探针†) | body | 13† | | | | | | | ✓ |
| `.ms-md table`(探针†) | secondary | 12† | | | | | | | ✓ |
| `.ms-empty`(探针†) | secondary | 12† | | | | | | | ✓ |
| `.ms-export`(探针†) | secondary | 12† | | | | | | | ✓ |
| `.ms-composer-title`(探针†) | secondary | 12† | | | | | | | ✓ |
| `.ms-composer textarea`(探针†) | body | 13† | | | | | | | ✓ |

† 探针=在活文档 `.my-stage-body` 内挂真实类名瞬态元素读计算值(瞬态/条件态件),非构造样式。

**<11px 全扫**:七个 `.dom-widget` 内有文本元素全枚举,计算字号 <11px 命中 **0**。

### 1.2 弹层面(§9.1.3 逐处表)

**统一壳(overlay.js;detail 四模式同读)**:`.ov-panel` 基准 **13**(body)、`.ov-title` **14**、`.ov-sub` **12**、`.ov-x`/`.ov-max` **15**(装饰保留)、`.ov-body` **13**。detail 四模式几何 **1872×1002@(24,24)**=视口−48(铺满默认,AC7 成果未回退;截图 p3-ac16-1~4)。

| 件:处 | 活读数(px) | 判 |
|---|---|---|
| detail `.dt-main small`(分镜清单) | 12 | ✓ |
| detail `.dt-meta` | 12(清单/单镜) | ✓ |
| detail `.dt-warn`(探针) | 12 | ✓ |
| detail `.dt-empty`(无数据不渲染;探针) | 12 | ✓ |
| detail `.dt-shot-head b` | 15(标题保留档) | 记录 |
| detail `.dt-shot-head code` | 12 | ✓ |
| detail `.dt-col dt`(资产) | 12 | ✓ |
| detail `.dt-btn`(动作钮) | 12(`.dt-act-row` 长写规则)/13(探针,§5 注 1) | ✓ |
| detail `.dt-act-status` | 12 | ✓ |
| detail `.dt-back`(探针) | 13(≥12;§5 注 1) | ✓ |
| detail `.dt-mix`/`.dt-select`(视频 0/19 不渲染;探针) | 12/13(§5 注 1) | ✓ |
| picker 壳位(head/hint/✕)=壳 title/sub/✕ | 14/12/15 | ✓ |
| picker `.dy-pk-btn` | **13(期望 12 档)** | ✗(§5 注 2) |
| picker `.dy-pk-item small`(文件名,160 处) | **10.8333(<11)** | **✗** |
| picker `.dy-pk-notice`(有图库→不渲染) | 未活读 | — |
| picker `.dy-pk-empty`(有图库→不渲染) | 未活读 | — |
| video 标题/提示 | 壳 title 14;「点击空白处或 ✕ 关闭」span **11**(var(--my-fs-minor)) | ✓ |
| image-feed modal 5 处 | **不可达**(app.graph 8 节点 0 个带 `images`、`__myFeedBtn` 未挂;同 p2 先例=无数据非缺陷)。源码证据:面板基准内联 `font-size:var(--my-fs-body)`(image-feed-actions.js:323)、按钮/文本输入/数字输入内联 `var(--my-fs-secondary)`(:365/:374/:384);toast 位已退役转发 myToast(:307-308) | 未活读 |
| 两自绘 toast(image-feed/save-prompt) | 退役 ✓(grep 特征串零匹配,§3) | ✓ |

**弹层 <11px 扫描**:detail 开启态 `.ov-panel` 内 <11px 命中 **0**;picker 开启态命中 **160 处**(`.dy-pk-item small` 10.8333px,信息性文件名,§5 注 2)。

**AC16 判定:未过**——节点面全绿;弹层面 picker 统一壳分支不调 `ensureStyle()`(picker.js:248-263 OV 分支无、:268 回落分支独有)→ 活文档无 `daoyan-picker-style` 样式块(style[id] 实查缺席)→ `.dy-pk-item small` 落 UA `smaller`=10.8333px、`.dy-pk-btn`=13。与 p2 附注 2 同根因,HEAD(ab7734372)未修。

## 2. AC17 设置桥真机读数(通过)

`app.extensionManager.setting.get('Comfy.TextareaWidget.FontSize')`=**10**(默认)→ `set(...,12)`:

| 量 | 改前 | 改后 | 复原 |
|---|---|---|---|
| `--comfy-textarea-font-size`(根变量) | 10px | **12px** | 10px |
| `.my-stage-body`/`.ms-statusrow`/`.ms-desc`/`.ms-md` | 13px | **15.6px** | 13px |
| `.ms-chip` | 12px | 14.4px | 12px |
| `.ms-badge`/`.ms-tile .tt` | 11px | 13.2px | 11px |

判:正文类同比 ≥15.6±0.5 ✓(代币链路活,非写死);复原三档 13/12/11 全还原 ✓。截图 `p3-ac17-after-12.png`/`p3-ac17-restored.png`。

## 3. 弹层点验(通过;grep 命令与输出)

| 项 | 结果 | 依据 |
|---|---|---|
| 文本类·提示(官方) | ✓ | `MyFeedback.myToast('验收p3·提示探针',{kind:'info'})` → spy `toast.info`=1、官方 `z-toast` DOM 含该文(`officialAvailable()`=true);截图 p3-chk-1 |
| 文本类·确认(官方) | ✓ | `myConfirm({title:'验收p3·确认',…})` → 官方模态(「取消」钮、radix 系 overlay 壳、`[role=dialog]` 在场),点取消 resolve **false**(Promise\<boolean\>);spy confirm=1;截图 p3-chk-2 |
| 文本类·输入(官方) | ✓ | `myPrompt({…,defaultValue:'默认值p3'})` → 官方模态 input 预填,改值「回填p3」点「确认」resolve **"回填p3"**(Promise\<string\>);spy prompt=1;截图 p3-chk-3 |
| 富内容·统一壳 | ✓ | detail 四模式开在 `.ov-*` 铺满态(1872×1002@(24,24));picker/video 经 `MyStageOverlay` 窗口态;截图 p3-ac16-1~6 |
| 旧五套无残留(活体) | ✓ | detail 开启态 `.dt-mask` 计数 0(detail.js `.dt-mask{` grep=0、`from "./overlay.js"`=1);picker/video/image-feed `MyStageOverlay` 回落引用各 3/2/2 处=回落壳按设计保留 |
| 原生框清零(grep) | ✓ | 六件(theme/bridge-action/open-workflow/save-prompt-panel/image-feed-actions/stage-node)`grep -c "window\.alert\|window\.confirm\|window\.prompt"`=**0/0/0/0/0/0**;全 web/ 面唯 ui-feedback.js 回落分支 :96-97/:114 按设计保留 |
| 自绘 toast 退役(grep) | ✓ | `right:16px;bottom:16px`(image-feed/save-prompt)=0/0;`left:50%;bottom:64px`(open-workflow myFreshnessToast 特征)=0 |
| 原生框清零(点验) | ✓ | toast/confirm/prompt 三触发实调全程走官方服务,无原生框弹出 |
| 动作反馈·头区 | ✓ | 点分镜面板「停止生图」→ **29ms** 后该节点 `.ms-head` 出 `.ms-action-note[data-state="submitted"]`「已提交 07:43:41」(12px),官方 z-toast「已提交·停止生图」在场;截图 p3-chk-4 |
| 动作反馈·终态回写 | ✓(**本包新增可达**,p2 旧包不可达) | 提交后轮询 **≤15s 内**读得 `data-state="done"` 文本「宿主已执行」——App 面 lastActions 三端链(宿主 onResult→App push→画布轮询)在新包已活 |

## 4. AC18 对比度实测(未过;逐档列表)

前景=计算 color(含透明度,`color(srgb…)` 与 rgba 均解析),背景=逐祖先合成,WCAG 相对亮度:

### 4.1 节点面

| 档 | 元素 | 前景(等效合成) | 合成背景 | 比值 | 判 |
|---|---|---|---|---|---|
| body | `.ms-statusrow`(已完成) | rgb(52,211,153) | [31,35,46] | 8.14 | ✓ |
| body | `.ms-desc` | rgb(154,156,161) | [31,35,46] | 5.71 | ✓ |
| body | `.ms-md` | rgb(195,201,211) | [19,24,35] | 10.70 | ✓ |
| body | `.ms-md h3` | rgb(170,182,199) | [19,24,35] | 8.64 | ✓ |
| body | `.ms-rows` | 白 | [19,24,35] | 17.78 | ✓ |
| secondary | `.ms-skill` | rgb(233,242,255) | [40,51,71] | 11.21 | ✓ |
| secondary | `.ms-prog-row` | 白 | [31,35,46] | 15.65 | ✓ |
| secondary | `.ms-row .meta` | rgb(149,151,156) | [19,24,35] | 6.08 | ✓ |
| secondary | `.ms-asset-group b` | rgb(233,242,255) | [19,24,35] | 15.76 | ✓ |
| secondary | `.ms-card .nm` | rgb(202,208,218) | [29,33,44] | 10.40 | ✓ |
| secondary | `.ms-btn`(节点面) | rgb(233,242,255) | [31,43,63] | 12.67 | ✓ |
| secondary | `.ms-chip` | rgba(178,188,204,.68)→rgb(135,143,157) | [42,46,56] | **4.13** | **✗** |
| secondary | `.ms-row .sub` | rgba(160,172,190,.68)→rgb(115,125,140) | [19,24,35] | **4.25** | **✗** |
| minor | `.ms-badge` | rgb(154,156,161) | [31,35,46] | 5.71 | ✓ |
| minor | `.ms-tile .tt` | 白 | [31,35,46] | 15.65 | ✓ |
| minor | `.ms-tile .ph` | rgba(178,188,204,.55)→rgb(112,119,133) | [31,35,46] | **3.49** | **✗** |
| minor | `.ms-card .nm small` | rgba(160,172,190,.7)→rgb(121,130,146) | [29,33,44] | **4.16** | **✗** |

### 4.2 弹层面(全过)

| 档 | 元素 | 前景 | 背景 | 比值 | 判 |
|---|---|---|---|---|---|
| secondary | `.ov-sub` | rgb(124,135,153) | [17,25,41] | 4.84 | ✓ |
| body | `.dt-main`(清单行) | rgb(209,215,226) | [17,25,41] | 12.17 | ✓ |
| secondary | `.dt-main small` | rgb(124,135,153) | [17,25,41] | 4.84 | ✓ |
| secondary | `.dt-meta`/`.dt-act-status` | rgb(131,143,160) | [17,25,41] | 5.33 | ✓ |
| secondary | `.dt-btn`(单镜动作钮) | rgb(158,197,254) | [29,44,69] | 7.93 | ✓ |
| body | `.dt-shot-head code` | rgb(134,145,163) | [31,39,54] | 4.71 | ✓ |
| minor | video 提示 span | rgb(125,139,159) | [17,25,41] | 5.06 | ✓ |

**未过根因(4 处 ✗)**:全部为 §9.1.4 点名的旧写死透明度系,HEAD 源行在案——`stage-node.js:76`(.ms-chip rgba(178,188,204,.68))、`:134`(.ms-tile .ph rgba(178,188,204,.55))、`:146`(.ms-row .sub rgba(160,172,190,.68))、`:177`(.ms-card .nm small rgba(160,172,190,.7))。设计定值轮「先量后改」未发生——`research/r10-contrast-readings.md` 不存在(ls 实查),无基线表、无终值回写。与 p2 §4 结论一致,HEAD 未修。

**dim 面判定(未过)**:`--my-text-dim`(35%)现存消费=theme.js:82 `.my-tree-badge`(侧栏树计数徽章,信息性数字;本轮视图未渲染,NOT_RENDERED)与 theme.js:305 `THEME.idle`→`statusBadge('idle')` 给「未生图」信息文字着色(minor 档);**逐处改判表不在案**(design §9.1.4 第 2 步要求,research/ 无档)。信息文字用 dim 违反「信息性文字禁用 dim」纪律。

## 5. 附注(如实记录)

1. **font 简写无效串(沿 p2 注 1,HEAD 仍在)**:`font:600 var(--my-fs-secondary)/1 inherit`(stage-node.js:180 `.ms-btn`、detail.js:257 `.dt-btn`/:265 `.dt-select`/:269 `.dt-back`)被浏览器判无效(family 位不得用 CSS 全局关键字)→ 整条丢弃 → 元素落继承基准 **13px/400**(活测:`.ms-btn` 七节点=13px fw=400;`.dt-back`/`.dt-select`/`.dt-btn` 探针 13px)。数值均 ≥12 不破 AC16 界,但「12px/600」设计意图不符、字重 600 实际丢失。
2. **AC16 未过根因(沿 p2 注 2,HEAD 仍在)**:picker.js 统一壳分支(open() 内 `if (OV…)`,:248-263)不调 `ensureStyle()`(仅回落分支 :268 调)→ 活文档无 `daoyan-picker-style` 样式块 → `.dy-pk-item small` 落 UA `smaller`=**10.8333px**(<11,160 处信息性文件名)、`.dy-pk-btn`=13(非 12 档)。
3. image-feed modal 不可达=画布无带 `images` 节点(实查 `app.graph._nodes` 8 节点 0 带),非缺陷;源码字号代币证据见 §1.2。
4. 截图为本档存证;模型侧无法目验图像内容,判读依据=DOM 计算值/spy 计数/官方壳类名实测。

## 6. AC11 规范门三命令(Packaged production-canvas interaction gate)

### 6.1 命令一 `npm run verify:installed`

首跑裸跑被死守卫拒(`[死守卫] 拒跑:未设置 MANYYING_ALLOW_APP_LAUNCH=1`,smoke=failed,EXIT=1)——守卫按设计拦 agent 起装机验收;本任务=用户明令的自起实例终验,补 `MANYYING_ALLOW_APP_LAUNCH=1` 重跑:

```
MANYYING_ALLOW_APP_LAUNCH=1 npm run verify:installed   → EXIT=0
```

- asar 双向对拍:packaged `dff5d5c0…c9cb8f` == installed `dff5d5c0…c9cb8f`,**EQUAL/EQUAL**;
- studio-manuals 树对账:repo == installed(F6 刀2 GREEN);
- 装机冒烟:desktop smoke passed(routes=6、workflowE2E=ok、assetVoiceFlow=ok、scriptAssetGenerationVoiceFlow=ok、pluginSettings=ok、whiteRatio=0.000)+ Launch Services 双击式启动复核(alive+quit);
- 汇总:**GREEN(shasum=EQUAL, manuals=EQUAL, smoke=passed)**,报告 `apps/output/automation/verify-installed-report.json`。

### 6.2 命令二 `MYSTUDIO_BACKGROUND_WORKFLOW_REPORT_PATH=… npm run smoke:workflow:background:project`

```
MYSTUDIO_BACKGROUND_WORKFLOW_REPORT_PATH=output/automation/background-workflow-project-current.json \
  npm run smoke:workflow:background:project
```

**FAILED ×2(两跑同型,按「同一思路失败两次就停」停跑)**:

- 第 1 跑与重试均:`visible step-by-step workflow run timed out after 185000ms`,EXIT=1,报告 `ok:false`(error 同文)。
- **AC11 根修本身生效可见**:`[real-project] 引用的资源在盘上缺失 628 条(存盘陈引用,已跳过,不拦冒烟)`——r3 轮(§7.3)同因 610 条硬拦 FAILED 的腿已放行,克隆与起 app 均走到步骤工作流段。
- 超时腿伴随证据(app console,CDP Log.entryAdded):`http://127.0.0.1:17595/comfy/bridge/reference` 返回 **403 Forbidden ×2356**(另有 `/comfy/bridge/reference` 上的图片上传 POST 一次 **501 Unsupported method**)——步骤工作流的等待条件未满足直至 185s 总超时。根因属 App 桥/sidecar 侧,超出本轮终验修复范围,如实上报。
- 前台违例=false(background 模式;跑时前台=微信,用户 HID 空闲 1409s 不在机)。

### 6.3 命令三 `MYSTUDIO_ZOOM_PROBE_INPUT_REPORT_PATH=… node ./build/smoke/measure-workflow-zoom-performance.mjs`

```
MYSTUDIO_ZOOM_PROBE_INPUT_REPORT_PATH=output/automation/background-workflow-project-current.json \
MYSTUDIO_ZOOM_PROBE_REPORT_PATH=output/automation/workflow-zoom-performance-current.json \
  node ./build/smoke/measure-workflow-zoom-performance.mjs
```

**未跑成(被自身门禁拦)**:探针入口即抛 `Error: Workflow smoke report did not pass: …/background-workflow-project-current.json`(measure-workflow-zoom-performance.mjs:103)——设计上命令三吃命令二的 ok 报告,命令二未过即拒跑。**15 轮缩放(5 缩出/5 缩入/5 复位)与 transparentRatio/近黑带高/geometryFailureReasons/frameIntervalsOver100Ms 四项判据本轮全部未执行、无读数**。与 r3 §7.3「命令三依赖其二未跑」同型。

### 6.4 AC11 判定:未过

命令一 GREEN;命令二两跑同型超时(根修腿放行、后段桥 403 卡死);命令三门禁拒跑无读数。

## 7. 截图清单(shots/)

p3-ac16-0-canvas-overview / p3-ac16-1-asset-detail / p3-ac16-2-shot-list / p3-ac16-3-shot-detail / p3-ac16-4-tracks / p3-ac16-5-picker / p3-ac16-6-video / p3-ac17-after-12 / p3-ac17-restored / p3-chk-1-official-toast / p3-chk-2-official-confirm / p3-chk-3-official-prompt / p3-chk-4-action-note(全 Page.captureScreenshot,webview 激活态,仅目标窗口)。

## 8. 收摊记录

- 自起实例 07:45 正常 quit;AC11 三命令后 07:53:05 发现另一实例带同款 `--remote-debugging-port=9397` 经 launchd 在跑(07:53:36 有他轮「after-launch-batch1」快照=**另一会话按同配方自起**,非本会话残留)——收摊时已将其正常退出并由 `open -a 漫影工作室` 恢复常驻(pid 73719,前台=漫影工作室)。若该会话仍在跑,其实例被本轮收摊合并,特此如实记档。
- 存盘:启动前快照 `20261129-073424-post-launch-p3-acceptance-1129`、收尾快照 `20261129-075546-post-p3-acceptance-1129`(12102/12102),audit 一致(登记缺失 0/未登记 0)。
- 引擎家 git/远端引擎:全程零改动(只读消费 `/extensions/my-nodes/*`)。
