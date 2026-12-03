# 技术设计:画布返回入口 / 回写项退避 / 冒烟脚本 stderr

承接 prd.md。行号以 HEAD `5b94f7939` 现读为准。

## R1 画布占位页的返回入口

### 落点与结构

```text
StudioView (studio/index.tsx)
  ├─ useCanvasStageExit(viewModel.activeWorkflowTab, viewModel.handleStageChange) → onExitCanvas   (新钩子)
  └─ <ComfyCanvasSwap … onExitCanvas={onExitCanvas}/>        (两个画布挂载点各加一个 prop)
        ├─ 返回钮:仅 onExitCanvas 存在 且 画布未运行 时渲染(absolute 左上,下移一行)
        └─ <ComfyCanvasStudio … onCanvasRunningChange={合并回调}/>   (既有透传;ComfyCanvasStudio.tsx 零改动)
```

- **为什么不改 `ComfyCanvasStudio.tsx`**:795 行,强制拆分线 800;且该文件今天刚被别的会话拆分过两轮。运行态它已经经 `onCanvasRunningChange` 上抛(`ComfyCanvasStudio.tsx:497-499`,`running` 每次变化都回调,挂载首拍也回调),槽位层拿这个信号就够。
- **为什么放槽位层 `ComfyCanvasSwap.tsx`**:它是「画布槽位」的既有一层包装(78 行,干净),只在 Studio 的画布挂载点使用;大模型模块直接挂 `ComfyCanvasStudio`,不经槽位、不传回调=零变化。

### `ComfyCanvasSwap` 改动

- 新增可选 prop `onExitCanvas?: () => void`。
- 内部态 `canvasRunning: boolean | null`(信号原值)与 `exitVisible`(返回钮实际显隐)。**防闪**(第二轮评审意见①):画布组件挂载时引擎状态还没取到,首拍信号就是 `false`,引擎其实在跑时下一拍才改口 `true`——所以 `false` 要**持续 `CANVAS_EXIT_SHOW_DELAY_MS`(400ms)** 才置 `exitVisible`;中途改口(变 `true` / `null`)或没传回调,立刻清掉并取消计时。引擎起来时钮即刻收,引擎停了先防闪再出。
- `onCanvasRunningChange` 合并:传了 `onExitCanvas` 就用内部回调(先 `setCanvasRunning`,再转调宿主原回调——走 ref 保新鲜);没传则原样透传(行为不变)。StudioView 现状不传宿主回调(1126 横幅退役),合并分支此刻只有内部 `setCanvasRunning` 在用。
- 按钮标记 `data-comfy-canvas-exit`(测试与冒烟定位);文案「返回」,`aria-label="返回上一阶段"`。
- 根节点加 `relative`,其余类名不变(`data-comfy-swap="comfy"` 保留)。

### `useCanvasStageExit(activeStage, handleStageChange)`

- **记录放模块级、按项目记**(第一轮评审必改①):`Map<项目 id, 阶段>`。不能用组件实例里的 ref——进出画布阶段时 `Layout.tsx:181-200` 与 `:202-247` 换分支(首个子节点一个是拖拽条、一个是 `TabBar`),StudioView 整棵卸载重挂,实例态跟着重建,去向恒为初值。按项目记:从首页换项目再进画布,不带着别的项目的停留记录。
- effect 依赖 `[activeProjectId, activeStage]`:阶段不是 `storyboard` / `imageWorkflow` 就记到当前项目名下(`useProjectStore` 选择器订阅活动项目)。
- 返回稳定回调(`useCallback`,依赖 `handleStageChange`):点击当时读活动项目与 `useStudioStore.getState().workflowConfig`,调纯函数 `resolveCanvasExitStage(记录 ?? "assets", workflowConfig)` 得去向,再 `handleStageChange(去向)`。
- 纯函数 `resolveCanvasExitStage`(可单测):门禁没过 → `"manuals"`;门禁已过 → 记录的阶段(若是画布阶段则 `"assets"`)。
- 已知边界(第二轮评审意见②,不改):记录效应不按水合门禁——项目 id 与阶段取自两个 store,StudioView 若恰在切换窗口里挂载,会把默认阶段或上一个项目的阶段记到当前项目名下。启动落首页、进项目先等 `switchProject` 完成,主路径踩不到;后果只是返回落到一个合法阶段。
- 已知边界(第二轮评审意见⑥):退避闸是模块级的,别的轮询面(如 H3 批量的回收窗)与画布拍共用;退避到封顶时回收窗可能整窗零尝试。
- 覆盖面:占位七态里「地址解析中」只在引擎运行中才可达,返回钮不覆盖(瞬态,接受)。

### 状态与边界(转移表)

| 当前 | 事件 | 守卫 | 次态 / 动作 |
| --- | --- | --- | --- |
| 画布未运行(`false`) | 点返回 | 回调存在,且已持续 400ms | 回上一个非画布阶段(门禁没过→风格与导演);钮随阶段页隐藏 |
| 画布未运行(`false`) | 持续满 400ms | 回调存在 | 返回钮出现 |
| 画布未运行 | 引擎起来 | — | 钮即刻收(不等延时);webview 在场 |
| 挂载首拍 `false` 后改口 `true`(引擎状态回来) | 400ms 内改口 | — | 钮不出现(防闪) |
| 画布运行中(`true`) | 引擎停 | — | 占位页回来,停稳 400ms 后钮重新出现 |
| 未知(`null`,首拍前) | 首拍回调 | — | 落到 `false` / `true` |
| 任意 | 未传回调 | — | 钮永不渲染(大模型模块) |
| 项目重开直达画布阶段 | 点返回 | 无历史记录 | 回「剧本资产管理」 |
| 从别的项目换过来进画布 | 点返回 | 该项目无记录 | 回「剧本资产管理」;原项目的记录不丢 |

- 阶段页隐藏(`forceMount` + CSS hidden)时钮随容器一起隐藏。
- `handleStageChange` 的门禁只放行 `"manuals"`;本设计在门禁没过时直接把去向设为 `"manuals"`,不会触发它的错误提示。
- 悬浮球(`AppOrb.tsx:107-119`)同一套门禁与写法,两条路语义一致。

### 测试

- `ComfyCanvasSwap.test.tsx`(既有,补):传 `onExitCanvas` 且 mock 的 `ComfyCanvasStudio` 回调 `false` → 钮在;回调 `true` → 钮不在;未回调(null)→ 不在;不传回调 → 不在;点击调用回调;宿主 `onCanvasRunningChange` 仍被转调。
- `useCanvasStageExit`(新测,连同纯函数):去向四例 + 门禁两例;记录熬过卸载重挂;按项目记;手册没选时接真 `handleStageChange` 落到风格与导演且零错误提示(同一门禁下直接切别的阶段照旧被拒);挂载点源码契约(只钉边界)。
- `ComfyCanvasStudio.running-signal.test.tsx`(新测,真身):引擎没跑首拍回调 `false` 且之后一直 `false`;在跑回调 `true`、停了下一拍回 `false`;远端生效未就绪回调 `false`。返回钮的显隐全押在这条信号上,原测试文件对它零引用,而那个文件当天正被别的会话拆分——独立成件钉住。
- `studio-banner-mount.test.tsx` 不改,保持绿。

## R2 回写消费器退避

### 状态(转移表)

| 当前态 | 事件 | 守卫 | 次态 / 动作 |
| --- | --- | --- | --- |
| OK | 本轮某项落账失败 | 失败时项目仍是当前项目 | FAILING:`delay=5s`,`notBefore=now+delay`,`attempts=1`,`lastDetail=detail`;提示一次 |
| OK | 本轮失败 | 失败时项目已切换 | OK(不退避;提示照旧)——切回原项目下一拍即处理 |
| FAILING | 轮询(同项目) | `now < notBefore` | 不取件(ack 重试照跑),不提示 |
| FAILING | 轮询(同项目) | `now ≥ notBefore` | 取件;再失败 → `delay=min(60s, delay×2)`,`attempts+1`;`detail` 变化 或 `attempts%5===0` 才提示 |
| FAILING | 一轮无失败 | — | OK(全部复位) |
| FAILING | 别的项目的轮询 | `retryProjectId ≠ projectId` | 不受影响,正常取件 |
| 别的项目落账失败 | 本项目名下第一次失败 | `retryProjectId ≠ projectId`(第一轮评审必改②) | 先复位再计数:首条必提示、首窗 5 秒——次数/文案/退避窗不跨项目继承 |
| 任意 | `resetComfyBridgeCursorForTests()` | — | OK |

### 代码

- 模块级:`let retryBackoffMs = 0; let retryNotBefore = 0; let retryAttempts = 0; let retryLastDetail = ""; let retryProjectId: string | null = null;`
- 常量 `RETRY_BACKOFF_BASE_MS = 5_000`、`RETRY_BACKOFF_MAX_MS = 60_000`、`RETRY_NOTIFY_EVERY = 5`。
- `ConsumeComfyBridgeWritebacksDeps` 加可选 `now?: () => number`(缺省 `Date.now`),并入 `resolved`。
- `consumeComfyBridgeWritebacksOnce`:ack 重试之后、取件之前插退避闸:`if (retryProjectId === projectId && now() < retryNotBefore) return { processed: 0, landed: 0 };`
- 循环 `catch`:把「提示」与「退避」拆开——项目仍当前才进退避;提示按上表去重。计数前若 `retryProjectId !== projectId` 先 `resetRetryBackoff()`。`break` 不变。
- 循环后:本轮无失败 → 复位(只清本项目名下那份:别的项目的成功一轮说明不了本项目的失败项)。
- 「项目已切换」类失败(`assertProjectCurrent`)维持现状:提示 + 停,不退避。
- 计时缺省用墙钟 `Date.now`(可注入):时钟回拨会把窗等量拉长,但窗封顶 60 秒、影响有界;不换单调时钟(macOS 上系统休眠期间不走时,是另一种偏差)。

### 测试

- 新增用例:退避闸、退避序列、成功清零、项目切换不退避、按项目隔离、提示去重(首次 1 次 / 每第 5 次 1 次 / 内容变化再提示)。
- 既有「下一轮立即重试」用例:注入 `now` 并在第二轮前拨过退避窗;断言不变。

## R3 冒烟脚本 stderr 落文件

- `run-visible-workflow-smoke.mjs` spawn 前:`mkdirSync(<userDataDir>/logs, {recursive:true})` → `openSync(<userDataDir>/logs/app-stdio.log, "a")`;`spawn(..., { stdio: ["ignore", fd, fd] })`;spawn 后 `closeSync(fd)`。
- 控制台一行 `[${runMode}-run] app stdio → <路径>`;报告带 `appStdioLog` 字段(路径字符串)——`baseReport` 有,抛错路径那份报告不带 `baseReport`、自己列(第一轮评审意见③)。
- 该文件是进程原始输出:不清洗、不轮转。令牌是否落入以真跑后的内容扫描为准。
- 不碰 `scrubClonedRemoteToken` / 克隆自删 / 留证拷贝;`logs/` 的留证拷贝自然带上该文件。
- 测试:在 `run-visible-workflow-smoke-clone-contract.test.mjs` 加源码契约断言(stdio 数组、路径常量、`closeSync`、开→起→关的顺序、每份报告带路径)+ 一条行为例(描述符交子进程、父进程关副本后子进程照写)。

## 风险与回退

- 三块互不依赖,各自可单独回退(`git revert` 单文件即可);R1 不传回调即完全恢复现状,R2 把退避初值置 0 即恢复,R3 把 stdio 改回 `"ignore"` 即恢复。
