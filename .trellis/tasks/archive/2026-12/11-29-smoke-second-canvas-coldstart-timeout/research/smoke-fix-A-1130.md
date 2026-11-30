# 冒烟根修 A 施工记录(1130)

> 施工:工作流子代理「冒烟根修工」。真源:本目录 `observed-runs-1129.md` §7(§7.5 忙期读数、§7.10 候选与验红口径)。**用户 1130 裁定:只做修法 A;B/C/D 不做。**本件立此存照:落法、评审意见处置、红绿例读数、机器门读数与残留风险。
> 改动:`apps/backend/comfyui/my_nodes/web/stage-node.js`(两处)+ 新增 `apps/backend/comfyui/my_nodes/web/stage-ui/measure-sync.test.mjs`(契约测试)。`assets.js` 未动(B 不做)。

## 1. 落法(A 拆解;§7.10 原文是三件事打包,按评审拆开落)

| 子项 | 处置 | 落点 |
|---|---|---|
| A-a 量高挪出 configure/装载同步栈 | **采纳(纵深)** | `renderDomBody`:同步 `measureNatural`+`syncSize` 改为 rAF 回调内先量后 `syncSize`(次序钉:量先于 `syncSize` 读 `naturalH`;`syncSize` 自身双 rAF 照旧)。必办点一:调度前仅 `naturalH<=80`(首挂载地板)时按序列化尺寸垫高(`min(hardMax, node.size[1])-168`),防 1-3 帧塌底闪烁;热补丁重渲保留旧值不闪。必办点二:`cancelAnimationFrame(state.measureFrame)` 合并待跑帧——装载期节点创建钩子+图装载钩子+markdown 重渲多次进此函数不叠加后台量高(§7.5.4 实测 F1D8 两次调用其一 34.85s) |
| A-b 弃探针改量 live `.ms-body` | **剥离(评审意见,采纳其剥离建议)** | 与代码内两条实测注释正面冲突:stage-node.js 探针理由注释(视口外 widget `display:none`→live 量高恒 0;clone 继承 wrapper 拉伸态,两态漂移 0/1080)与「head/actions 高度必须从探针读」注释;改量 live 还会丢「高随内容收缩贴底」语义(:811-818 段)并需新视口观察机器。探针保留给阈值内节点,量法零变化 |
| A-c 正文超阈值直接回退高度 | **采纳(主修,对准验绿线)** | `measureNatural` 入口、建探针前:`el.innerHTML.length > 100000`(常量 `STAGE_MEASURE_HTML_LIMIT`)→ 早退:live `.ms-body` 照写 `maxHeight`(帽镜像现有公式,`STAGE_NODE_CHROME_FALLBACK` 代 fixedChrome)+`ms-scroll`(超限恒溢出),返回 `cap+168` 回退高度(syncSize 结果与真量出超高同档=760 帽)。**同治交互栈**:点技能胶囊/组稿器走 `refreshBodyScroll`→同一 `measureNatural`,今天 assets 节点上同样 35s 同步卡死,只挪 rAF 治不了这条路(评审意见,已验:契约五钉住该路由) |

阈值标定依据:仅两端实测读数(小节点 16ms;assets 节点 ≈2MB/34,230 胶囊 34.85s,§7.5.4),10 万字符(≈1,800 胶囊)远高于正常环节正文、远低于病理规模;中段未逐点标定(见 §4 残留)。

## 2. 红绿例读数(TDD;`node --test`)

- **红(改动前,真身)**:`stage-ui/measure-sync.test.mjs` 5 例中 **4 红**——A-a 三例(量高出栈/必办点一/必办点二)+ A-c 一例(超限早退);1 绿守卫(调用点白名单:现状即恰两处调用)。全套 `node --test apps/backend/comfyui/my_nodes/web/`=152 绿+上述 4 红。
- **绿(改动后,真身)**:同命令 **156 绿/0 红**(我方 5 例全绿+既有件全绿;含 P2 当日 14:26 落地的 `5c53ba22c` 新增 23+4 例)。
- 施工路径:真身改动前先在 `.tmp/smoke-fix-1130/` 副本施工并绿(5/5),P2 提交落地后按同一 diff 落真身,`cmp` 证真身=已验证副本(逐字节)。
- 过程修正两处(如实):①测试帮手 `fnSpan` 初版直接取 `{`,被 `measureNatural(node, el, { fitToNode = false } = {})` 签名内的解构花括号截断(55 字符)——改为先跳过参数表;既有 detail.test.mjs 的 fnBody 有同款隐患但其断言恰在签名上未暴露(非本役文件,未动)。②A-a 注释初稿含「onNodeCreated」字样,出现在 `getExtraMenuOptions` 之前,把 detail.test.mjs/workbench-loader.test.mjs 的位置切片切空——改用词「节点创建钩子」。

## 3. 机器门读数

| 门 | 命令 | 读数 |
|---|---|---|
| node --test | `node --test apps/backend/comfyui/my_nodes/web/` | 156 pass / 0 fail(见 §2) |
| test:workflow | `npm --prefix apps run test:workflow` | exit=1:**段3 layout 棘轮红,与改动前基线逐字一致**(`qi21-道劫-t2i.json` crossings 61>52、occlusion 13>12;`qi21-道劫-i2i.json` crossings 99>93)——qi21 会话域工作流在途态,本役未动任何工作流 JSON,generators/contract/placement 四段前后均绿;红非本役引入 |
| 提交钩子 | pre-commit(typecheck+eslint+design-lint) | 见提交(两笔均过钩子;eslint 忽略 `**/*.mjs`/`**/*.js`、design-lint 只扫 apps/frontend、tsc 只扫 ts/tsx——本役改面不在直扫域,钩子跑全仓通过) |
| gitnexus | impact×2(MCP,刷新前后两个指数代际各一次) | `measureNatural`:LOW/exact,d=1=renderDomBody+refreshBodyScroll;`renderDomBody`:LOW/exact,d=1=文件自身+beforeRegisterNodeDef+setup。无 HIGH/CRITICAL。与全仓文本搜索互证(源代码域引用只在 stage-node.js 与两件测试;apps/release/ 为打包产物) |

## 4. B 不做(用户裁定)与残留风险(在案)

- **B 不做**:assets.js:18-21 全量胶囊渲染原样保留(用户 1130 裁定)。布局**输入**未减:34,230 个资产名仍全量下发、全量拼进 DOM(renderDomBody 拼 0.27s+解析与 RSS 驻留照旧,§7.5.4)。
- **31s 布局成本的残留面**:A-c 早退把超限正文(>10 万字符)的探针布局整个绕开,但——①**阈值中段未标定**:10 万字符以下的正文仍走探针强制布局,其耗时只有两端读数(16ms 小节点 / 35s@2MB),数万字符级的耗时未量,若某类正文恰在阈值下且规模够大,秒级~十秒级布局仍可能发生(此时 A-a 保证它不卡图装载同步栈,但主线程仍会被后台长任务占住——「转异步后仍在」即此意);②超限节点改走回退高度+滚动态,量高精度(高随内容收缩)对该类节点不再成立;③`el.innerHTML` 读取本身对 2MB 正文有序列化成本(估数十 ms 级,未实测)。
- **验红依赖(未跑)**:§7.10 验红口径要求改动部署到**引擎侧**(Win 引擎 my-nodes 扩展目录)后,装载分镜工作流的画布 trace 里量高相关 self time <0.1s、`#comfy-ui` 后 evaluate 零超时,再加 AC-S3(`smoke:workflow:background:project` 连续两跑 ok=true)——本役只落仓内源码+测试,未部署引擎、未跑冒烟。
