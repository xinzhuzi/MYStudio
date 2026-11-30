# P1 源码落位与构建——命令、哈希表与实读发现(1130)

> 任务:`.trellis/tasks/11-29-shotcraft-workbench-comfyui-merge`(第四期)·阶段 P1。
> 本件承接 AC-P1 第 1 条「构建两跑,产物逐文件 sha256 一致;命令与哈希表落任务档 research/」,
> 并记录本役实读引擎查出的两件详设未预见的事实(§2、§3)。真机项一律未做,登记见 §7。
> 施工员未启动任何应用实例、未写引擎家与 IP/MA。

## 0. 环境(本机实读)

| 项 | 读数 |
| --- | --- |
| 系统 / 架构 | macOS 27.2.1 / arm64 |
| node / npm | v26.13.0 / 11.20.0 |
| 源码包工具链 | vite 8.3.2、@vitejs/plugin-react 6.1.1、typescript 6.0.3(= 仓库 `apps/` 已安装版) |
| 源码包运行时依赖 | remotion 4.0.534、@remotion/player 4.0.534(= 仓库钉版)、react / react-dom 19.3.0、zustand 5.0.15 |
| 安装来源 | `https://registry.npmjs.org/`(锁文件 `resolved` 全指官方源) |
| HEAD(施工起点) | 7220d57f7(施工中他会话推入 e4f6c3a5d 两笔 docs,与本役无交集) |

## 1. 构建可重复(AC-P1 第 1 条)

依赖安装(cwd=`apps/workbench-shotcraft`):

```
$ npm install --registry=https://registry.npmjs.org/ --no-audit --no-fund
added 26 packages in 12s
```

产物入库路径:`apps/backend/comfyui/my_nodes/web/workbench/`(`index.html` + `assets/`,入库不 gitignore)。

两跑(两次独立 `npm run build`,均发布;`shasum -a 256` 取盘上实物):

```
$ cd apps/workbench-shotcraft && npm run build      # 08:20:25
[workbench-build] GREEN 已发布 3 件 → backend/comfyui/my_nodes/web/workbench/
$ cd apps/workbench-shotcraft && npm run build      # 08:20:26
[workbench-build] GREEN 已发布 3 件 → backend/comfyui/my_nodes/web/workbench/
```

| 文件(相对 `my_nodes/web/workbench/`) | 字节 | sha256(两跑相同;1130 复核修订后现值,见 §11.2;首版三件 98e2662e…/75d8497b…/e72e09b5… 留档 §11.2) |
| --- | --- | --- |
| `assets/index-G7KkYb33.mjs` | 588289 | `edc1e5bb3879e88cdbbcef608512de8763fcd0b7f2bb7008dc687c2125ec511e` |
| `assets/index-HhyZ7X0b.css` | 9477 | `75d8497bee298bde30844ae2d49051519de1c51cf4b074640d82eefb4f1fa574` |
| `index.html` | 1182 | `51428019c42b26de59306e2fe3ab1f2465f992ae14404a4b7cd86c30a8512b88` |

两跑哈希表 `diff` 为空(IDENTICAL;修订后 `npm run build:repro`/`build:check` 复跑同绿,读数 §11.2)。另两条同口径命令:

- `npm run build:repro`(同进程内连建两遍比对)→ `GREEN 两遍构建逐文件 sha256 一致`(exit 0)。
- `npm run build:check`(只建不发布,入库产物对新鲜构建)→ `GREEN 入库产物 == 新鲜构建`(exit 0)。
  变异核:把源件 `index.html` 的标题改掉、不重建 → `build:check` exit 1「入库产物与新鲜构建不一致」(须红,实红)。

vite 读数:38 modules transformed;`index-*.mjs` 591.29 kB(gzip 185.22 kB)、`index-*.css` 9.47 kB、`index.html` 1.18 kB。
有一条「chunk 大于 500 kB」的提示:单入口不分包是有意的(分包件也必须是 `.mjs`,见 §3),不处理。

构建脚本 `scripts/build.mjs` 的断言面(均有变异核实红):

- 前置:`my_nodes/` 下零 `node_modules`;依赖装在源码包目录本处;remotion 系 / react 系 == 仓库钉版;锁文件与 package.json 同步。
- 后置(暂存产物):`index.html` + `assets/`,零 `.js`,资源相对引用且与实物一致,特征串在案,不含来源字样。
- 发布:只写新件、逐个 unlink 上一版已不再产出的件(不递归删);落点出现计划外的条目即中止。

## 2. 实读发现一:详设 AC-P1 第 2 条的地址多了一段 `web/`

详设原文(prd.md:48、P2 做法):产物在引擎 `/extensions/my-nodes/web/workbench/index.html` 可达。
**真实引擎不是这个地址**;正确地址是 **`/extensions/my-nodes/workbench/index.html`**。

证据(全部实读,未凭印象):

1. 引擎 `ComfyUI/server.py:1352-1354`:`self.app.add_routes([web.static('/extensions/' + name, dir)])`,
   `dir` 取自 `nodes.EXTENSION_WEB_DIRS.items()`。
2. 引擎 `ComfyUI/nodes.py:2299-2302`:`web_dir = os.path.abspath(os.path.join(module_dir, WEB_DIRECTORY))`,
   `EXTENSION_WEB_DIRS[module_name] = web_dir`——挂上去的就是 `WEB_DIRECTORY` 本身。
3. 本仓 `apps/backend/comfyui/my_nodes/__init__.py:208`:`WEB_DIRECTORY = "./web"`。
   ⇒ URL 根 = `my_nodes/web/`,目录名 `web` **不进 URL**。
4. 仓内真机读数同形:`apps/build/scripts/comfyui_pcb_link_acceptance_probe.mjs:53-54`
   `'/extensions/my-nodes/my_pcb_link_compat.js'`(实物在 `my_nodes/web/my_pcb_link_compat.js`);
   归档任务 `11-28-stage-canvas-assets-branch-ui/workflow-exec-phase1c.ts:113`
   「引擎 /extensions/my-nodes/stage-ui/detail.js」(实物在 `my_nodes/web/stage-ui/detail.js`)。
5. 本地模拟实弹(§4):`/extensions/my-nodes/workbench/index.html` → 200;`/extensions/my-nodes/web/workbench/index.html` → **404**。

错因:C17 沙盒的模拟服务(`research/c17-sandbox/c17-static-server.py`)把**节点包目录**(`custom_nodes/my-nodes/`,内含 `web/`)
挂到 `/extensions/my-nodes`,比引擎多出一层 `web/`;C17 报告 §2 的 curl 读数与评审批注「初稿漏了 `web/` 一段」
都沿用了这个模拟地址。归档原稿 `design.md:185` 写的 `/extensions/my-nodes/workbench/` 反而是对的。

**未改 prd.md**:AC 原文属真源,由主会话裁;此处只留证。P2 的 iframe 相对地址须用
`/extensions/my-nodes/workbench/index.html`。同步进装机核对:`verify-installed.mjs` 段①c 的落点常量是
`Contents/Resources/backend/comfyui/my_nodes/web/workbench`(文件系统路径,这一层有 `web/`,已核
`electron-builder.yml` extraResources `backend→backend`)。

## 3. 实读发现二:节点包网页目录下的 `.js` 会被 ComfyUI 前端自动 import

- 引擎 `ComfyUI/server.py:423-435`(`GET /extensions`):对每个 `EXTENSION_WEB_DIRS` 条目
  `glob.glob(os.path.join(glob.escape(dir), '**/*.js'), recursive=True)`,全部列入返回清单。
- 前端 1.59.6(`comfyui_frontend_package` 源码映射里的 `src/services/extensionLoader.ts`):
  `loadExtensions()` 对清单逐条 `importCustomExtension` → `import(url)`。
- 仓内真机旁证:归档任务 `11-23-h3-selfdev-workflow-fixes/research/d17-canvas-fidelity-1123.md:29`
  记有前端控制台 `[vite:preloadError] /extensions/my-nodes/stage-ui/detail.test.js` 动态导入失败——
  测试件当时后缀 `.js`,被前端当插件拉了;此后同目录惯例改为 `.test.mjs`。

后果:vite 缺省产物 `assets/index-<hash>.js` 会在**每次 ComfyUI 页面启动**时被动态 import 进宿主页执行
(591 kB,顶层代码在宿主文档里跑,`createRoot(null)` 抛错并报「Error loading extensions」)。
处置:产物脚本件后缀定为 `.mjs`(`vite.config.ts` 的 `entryFileNames`/`chunkFileNames`),不被该 glob 命中。
`.mjs` 可被引擎正确提供:`FileResponse` 用 aiohttp 自带的 `CONTENT_TYPES.guess_type`,引擎 venv
(Python 3.12.7 / aiohttp 3.14.3)实测 `('a.mjs') → ('text/javascript', None)`;§4 模拟实弹同证。

留给 Windows(C23 清单应加一条):Python 3.12 起 `mimetypes` 才认 `.mjs`;Windows 引擎若低于 3.12,
`.mjs` 会按 `application/octet-stream` 提供,浏览器拒作模块脚本——须在 Windows 侧实测。

## 4. 本地 aiohttp 模拟(不是 AC-P1 第 2 条的真机项)

做法:仓外临时目录拷一份 `my_nodes/web`,用**引擎 venv 的 python**(`-I -B`)起一次性服务,
照 `server.py` 两处口径复刻(`web.static('/extensions/my-nodes', <web 拷贝>)` 与 `GET /extensions` 的 glob),
绑 `127.0.0.1:17411`;curl 后按自起 PID `kill -TERM`,确认端口释放、进程退出,临时目录逐件删除。
不碰仓库、引擎家、IP/MA,不启动 App 与引擎。

| 请求 | 结果 |
| --- | --- |
| `GET /extensions/my-nodes/workbench/index.html` | `200`,`Content-Type: text/html`,`Content-Length: 1182`;响应体含特征串 `<meta name="manying-workbench" content="post-production" />` 1 处 |
| `GET /extensions/my-nodes/web/workbench/index.html`(详设写法) | `404` |
| `GET /extensions/my-nodes/workbench/assets/index-Cwj6X7Fe.mjs` | `200`,`Content-Type: text/javascript`,`Content-Length: 591295` |
| `GET /extensions/my-nodes/workbench/assets/index-HhyZ7X0b.css` | `200`,`Content-Type: text/css`,`Content-Length: 9477` |
| `GET /extensions` | 列 52 项;含 `workbench` 字样的只有既有件 `/extensions/my-nodes/stage-ui/workbench.js`,产物三件**均不在列** |
| 取回字节对仓库 | `bundle.mjs` = `98e2662e…`、`index.html` = `e72e09b5…`,与仓库逐字节一致 |

响应头 `Server: Python/3.12 aiohttp/3.14.3`。

## 5. 契约测试(AC-P1 第 3 条 + P0 三条铁律的 P1 部分)

三件,互补:

| 件 | runner | 例数 | 钉面 |
| --- | --- | --- | --- |
| `apps/backend/comfyui/my_nodes/web/workbench-build.test.mjs` | `node --test` / vitest 双 runner | 26 | A 保留卡闭集(3)·B 剔除项零残留(4,含 `cards/inkpress` 只剩字幕卡、无符号链接)·C 铁律一(5)·D 铁律二(3)·E 铁律三 P1 部分(1)·F 产物(6)·G `my_nodes/` 零 `node_modules`(1)·H 版本钉(3) |
| `apps/workbench-shotcraft/src/workbench.contract.test.tsx` | vitest + jsdom(Remotion Player 打桩) | 11 | A 闭集运行期(含原型继承名查不到卡)·D 初始空态 / 无上下文编辑全空操作 / App 渲染空态·E 闭集外建不出 clip、载入件含闭集外片段整件拒收且状态不变·G 编辑核·C 空态挂载卸载零存储写、载入并编辑后存储里只有 UI 偏好键、语言切换只写语言键 |
| `apps/build/packaging/workbench-page-installed.test.mjs` | 双 runner | 9 | 装机复核段①c:落点常量、特征串同源、一致→passed,缺产物 / 哈希不等 / 少件 / 多件 / 缺特征串→failed 且红因可读;编排接线;import 无副作用 |

TDD:静态件先写先跑。首版 25 条,源码包尚不存在时 16 败 / 9 空过(「零残留」类断言因无物可查而空过);
给它们加「源码包须在场且成形」前置后 24 败 / 1 过(过的那条 G1 查的是 `my_nodes/`,与源码包无关,本就该过)。
施工后加 C4 成 26 条,26/26。**1130 复核补正**:「24 败 1 过」那一跑盘上无日志留存(.tmp/p1-red-1130.log 只有
前一跑,记 16 败 9 过);行为例首跑 10/11(那条红是测试自身错,非实现红)、装机复核例 9 条无先红证据——
先红后绿的证据链不完整(评审非阻断项),判别力由复核员以 10 种变异独立验过(逐一转红);1130 修订的新钉
(D4/D5 过桥纪律)补齐了先红后绿:钉先落→跑红(2 败,日志 .tmp/p1rev-red-1130.log)→摘源→重构建→26+2 全绿
(.tmp/p1rev-green2-1130.log)。
行为例先跑 10/11(红的那条是测试自己的错:空态没有语言下拉),修正后 11/11。

变异核(备份到仓外临时目录→注入→跑→finally 恢复并按 sha256 核对恢复;全部命中):

- 静态:`store.ts` 写 localStorage→C1/C2 红;`App.tsx` 多一个存储键→C3;`store.ts` 出现演示工程名→B2/D1;
  注册表件出现闭集外卡名→B2;`initialVolume` 改或删→C4;语言存盘键改名→C3;remotion 版本漂移→H1;
  产物混进 `.js`→F1/F2/F4;`my_nodes/` 下出现 `node_modules`→G1;源码改了不重建→`build:check` 红。
- 行为:面板尺寸回到挂载即写→C1/C2/C3;store 初始态给占位工程→D1(首版没抓住——测试的 `beforeEach`
  自己把 store 置空,把「初始态」断言架空了;改为在模块装载那一刻取初始态后抓住);载入校验去掉→E2/E3;空态把关去掉→C1/D3。

保留卡闭集 = `video-clip`、`audio-clip`、`inkpress-caption`。文件对照与改动清单见源码包根
`apps/workbench-shotcraft/ATTRIBUTION-workbench.md`(1130 复核直核:原样 5 件=LICENSE+src/time.ts+playerRef.ts+vite-env.d.ts+cards/inkpress/caption-strip.tsx,修改 19 件含 index.html/tsconfig.json,新增 6 件=.gitignore/ATTRIBUTION/package.json/package-lock.json/scripts/build.mjs/vite.config.ts;合计 30;上游 19 件不带入)。

## 6. `my_nodes/` 零 `node_modules`(AC-P1 第 4 条)

- 仓库侧:契约 G1 实测 0;构建脚本前置断言同钉(变异核:临时建 `web/zz/node_modules` 即红)。
- 引擎家侧(`sync_my_nodes` 之后 `custom_nodes/my-nodes/` 下零 `node_modules`):**未做**——要引擎启动才同步,
  本役不启动实例;登记给验收员(§7)。

## 7. 真机点验项(1/2 已于 1130 复核补量,3/4 仍只登记)

1. ~~产物在引擎可达~~ → **1130 复核已量,读数见 §11.3**(引擎家自起实例 17001:200+特征串;.mjs=text/javascript)。
2. ~~引擎家零 `node_modules`~~ → **1130 复核已量:sync_my_nodes 后与引擎起停后 find=0(§11.3)**。
3. **装机面**:重新打包后 `npm run verify:installed -- --shasum-only`(只读)新段应转 GREEN;
   本役在现装机包(11-29 13:05,早于并入)上实跑为 RED「装机包缺工作台页面产物…需重新打包」——如实:
   那个包确实不带页面。现包另有一处既有红:studio-manuals 树 `changed=5`(五件手册是他会话在途未提交改动,
   `git status` 可见,非本役)。
4. **页面在 ComfyUI 画布内 iframe 的加载与渲染**、Remotion Player 在 Electron webview 的真实播放:
   P2/P3 才有入口,未验。

## 8. 机器门读数(全部本役实跑;日志在 `.tmp/p1-*-1130.log`)

| 门 | 命令(cwd=`apps/`) | 读数 | 归属 |
| --- | --- | --- | --- |
| 契约 node --test | `node --test …/my_nodes/web/*.test.mjs …/stage-ui/detail.test.mjs …/packaging/workbench-page-installed.test.mjs` | 133 过 / 0 败 | — |
| 契约 vitest | `vitest run --config frontend/config/vite.config.ts <三件>` | 46 过(26+11+9) | — |
| my_nodes 域 pytest | `PYTHONPATH=backend python3 -m pytest backend/comfyui/my_nodes/tests -q` | 995 过 / 1 跳过 | — |
| vitest 全量 | `npm test` | 1019 件:1003 过 / 3 败 / 13 跳;9959 例:9919 过 / 4 败 / 36 跳 | 4 败全非本役,见下 |
| typecheck | `tsc --noEmit -p frontend/config/tsconfig.json` | exit 0 | — |
| lint | `eslint . --max-warnings 0` | exit 0 | — |
| design-lint | `node build/scripts/design-lint.mjs` | error 0 / warn 13(与施工前基线同) | — |
| test:workflow | `npm run test:workflow` | GREEN:contract 275 过 1 跳;layout 显式 SKIP;placement 10/10 | — |
| remotion:versions | `npm run remotion:versions` | **exit 1**,见下 | HEAD 既有,非本役 |

施工前基线(同机同日 07:36,typecheck / eslint / design-lint)全绿。

vitest 全量的 4 败,逐条归属:

1. `frontend/config/build-scripts.test.ts` › runs desktop and workflow automation in background…:
   锁 `smoke-focus.mjs` 的字面量 `spawnSync("/usr/bin/lsappinfo", ["front"]`;工作树里该件被他会话改成了
   可注入的 `run(...)`(`git status`:` M apps/build/smoke/smoke-focus.mjs`)——**他会话在途件**。
2. 3. `frontend/lib/comfyui/comfy/comfy-writeback-origin.test.ts` › 两例:`ReferenceError: myToast is not defined`。
   该件把 `my_nodes/web/theme.js` 放进 vm 沙箱跑;`theme.js` 在提交 7d21949f6(11-28 23:50,R4 反馈体系)
   起引用 `myToast`,测试件(末次改动 11-26)的沙箱没给——两件工作树都干净,**HEAD 既有存量红**;单独跑同样红。
4. `frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.test.tsx` › pushes origin for explicit
   project binding…:断言 4 个实参,实收 5 个(多一个 `[]`);组件与测试末次同在 7d21949f6 改动,工作树干净,
   **HEAD 既有存量红**;单独跑同样红(约 10.8s 超时)。

本役三件契约在 vitest 全量里全过(日志行 1343 / 4132 / 4562)。

`npm run remotion:versions` exit 1 的红因不在 remotion 系:`verify-versions.mjs` 打印
「Remotion 4.0.534 / Mediabunny 1.56.1 版本一致」,CLI 列出的 @remotion/* 全在 4.0.534;
红在末尾「zod: installed 4.6.7, required 4.5.4」——仓库钉 `zod 4.6.7` 且 override `zod@4.5.4: 4.6.7`
(提交 e995276c9,10-29 安全整改),`@remotion/zod-types` 要 4.5.4。本役不依赖 zod,未动仓库依赖;
「remotion 系版本等于仓库钉版」成立,但「过 `npm run remotion:versions`」字面不过,报主会话裁。

## 9. 白名单在役件的处置

| 件 | 状态 | 处置 |
| --- | --- | --- |
| `apps/build/packaging/verify-installed.mjs` | 干净 | 已接段①c(工作台页面产物核对),配契约 9 例 |
| `apps/package.json`(脚本) | 他会话在途改动已随 9c20e3331 入库(现干净) | 未碰;workspace 接入/build:check 接线**候裁**(评审【需裁】,理由已失效但补做属设计决策:npm 独立锁 vs pnpm 成员) |
| `apps/pnpm-lock.yaml`、`apps/pnpm-workspace.yaml` | 同上,已入库(现干净) | 同上候裁 |
| `apps/build/packaging/build-mac.sh`、`install-and-smoke.mjs` | 同上,已入库(现干净) | 同上候裁;特征串核对仍未接进这两件 |

依赖管理因此是「源码包目录自带 `node_modules`」的独立 npm 锁:新机器要在 `apps/workbench-shotcraft` 跑一次
`npm ci` 才能构建(构建脚本前置断言会指路);未装时仓库根的 typecheck / vitest 仍能经上级目录的依赖树解析
(实测:把包内 `node_modules` 挪开后 typecheck exit 0、行为例与装机复核例全过)。待上述四件落定后,
可把源码包并入 workspace 并在 `build-mac.sh` 链首加 `npm run build:check`。

## 10. 留给后续阶段的口子

- 库内持久化:Remotion Player 缺省会读写 `localStorage["remotion.volumePreference"]`,已用 `<Player initialVolume={1}>` 关掉
  (契约 C4 钉);remotion 核心里另两处 Studio 专用存储代码(`remotion.time-all`、`remotion_inputPropsOverride`)
  在 `<Player>` 语境不可达,但代码会留在 bundle。工作台自身的浏览器存储写入点只有两处:界面语言(切换时写)、
  面板尺寸(拖分隔条时写);挂载不写。AC-P2 量程③若量 `Local Storage/`,请按此口径看。
- 顶栏「导出成片」仍指上游 dev server 的 `/api/export`(并入后不存在)、「导出 JSON」按钮仍在——归 P4。
- 属性面板的变换 / 透明度 / 变速 / 增删轨控件尚未按「可译编辑闭集」禁用;媒体卡仍 `staticFile(file)`;
  素材面板为空态——归 P3。
- 界面默认语言沿用上游(英文),是否随宿主语言待定。
- `Composition.tsx` 对未知 `cardId` 仍是静默不渲染(上游写法);并入版靠 `assertLoadable` 保证这种片段进不了工程,
  P3 做 fail-closed 时可一并把这处改成显式报错。

## 11. 1130 复核修订(阶段评审 issues 处置;本轮新读数)

### 11.1 阻断 B:承载地址更正(裁定落地)

评审以引擎源实读裁定 AC 地址错(引擎 `server.py:1354` 挂载 + `nodes.py:2299-2302` + 本仓 `WEB_DIRECTORY="./web"`
⇒ URL 根=`my_nodes/web/`,真实地址 `/extensions/my-nodes/workbench/index.html`,带 `web/` 必 404)。
已改四处:prd.md:48/:130/:140(带裁定标注)、`ATTRIBUTION-workbench.md:19-21`、`vite.config.ts:6`(注释;
不进 bundle,产物字节不受影响)。本档 §2 的发现与裁定一致;P2 施工(5c53ba22c)的 iframe 地址本就按更正地址落地
(`workbench-loader.js:38`,契约 B1/G3 钉死不得回退)。

### 11.2 阻断 D:P0 过桥纪律(裸 fetch 摘除)

评审查得入库页面源码带上游 dev-server 死路:`App.tsx` 3 处裸 fetch(`/api/export` 提交/轮询/reveal,工程体整份
外发)与「导出 JSON」浏览器下载。评审给出两途(摘除+契约钉 或 明文豁免到 P4);按前者执行(无豁免文):
- **先红**:契约新钉 D4(页面源码零 `fetch(`、零 `/api/export`、零浏览器下载出口)/D5(产物 bundle 零
  `/api/export`),落即跑红 2 败(`.tmp/p1rev-red-1130.log`)。
- **摘除**:`App.tsx` 删 ExportButton 组件(3 处 fetch)、`exportJson` 函数与「导出 JSON」按钮、闲置 `useRef`
  导入;`i18n.ts` 三语言表同步删 9 键(export.*×8+exportJson);`ATTRIBUTION-workbench.md` 显著改造第 7 条与
  「留给后续阶段」同步改写。
- **转绿**:重构建发布(`npm run build` exit 0)→ `build:repro`/`build:check` GREEN → 契约 28/28
  (`.tmp/p1rev-green2-1130.log`);产物 bundle `/api/export` 计数 0(bundle 内余 4 处 `fetch(` 皆为库内部
  ——vite preload 助手与 remotion media/webcodecs/streaming,非页面侧动作,D4 只钉页面源码);行为例 11/11。
- **新哈希(现值,§1 表已换)**:`index-G7KkYb33.mjs` 588289B `edc1e5bb3879e88cdbbcef608512de8763fcd0b7f2bb7008dc687c2125ec511e`;
  `index-HhyZ7X0b.css` 9477B `75d8497bee…`(未变);`index.html` 1182B `51428019c42b…`。
  首版三件(98e2662e…/75d8497b…/e72e09b5…)为历史留证,已作废。

### 11.3 阻断 A+C:AC-P1 ②④ 引擎家实测(补量,真机)

前置检查(全过):用户键鼠空闲 147s(≥120s 才动);漫影 App/引擎进程=none;17001 空闲。引擎家两路径
(`~/Library/Application Support/漫影工作室/comfyui` 与 `~/Project/IP/漫影工作室/comfyui`)inode 相同=同一目录
(stat 实读)。同步经 App 同款代码路径:`PYTHONPATH=backend MYSTUDIO_COMFYUI_HOME=<引擎家> python3 -c
"from comfyui.plugin_manager import sync_my_nodes; sync_my_nodes()"`(home 解析链 manifest.py:54-91/135-145
实读;home 参数=`~/Project/IP/漫影工作室/comfyui`)。日志:`.tmp/p1rev-engine-sync-1130.log`、
`.tmp/p1rev-engine-run-1130.log`。

| 读数 | 结果 |
| --- | --- |
| 同步前引擎家 my-nodes | mtime Nov 28 20:29:25,`web/workbench/` 不存在(ls → No such file or directory),文件 138 | 
| `sync_my_nodes` | `{"copied": 148, "removedLegacy": false}`;my-nodes 现含 `web/workbench/`(index.html+assets/) |
| **AC-P1④ 后半** | sync 后与引擎起停后 `find <引擎家>/custom_nodes/my-nodes -type d -name node_modules` = **0**(0 份,零) |
| 引擎自起 | cwd=`<引擎家>/ComfyUI`,`<venv>/bin/python main.py --listen 127.0.0.1 --port 17001` + manifest launchArgs(`--enable-manager --gpu-only --reserve-vram 16 --use-pytorch-cross-attention --enable-cors-header`,manifest.json 实读),env `MYSTUDIO_COMFYUI_HOME=<引擎家>`;~10s 起来(`/system_stats` 200);引擎日志 my-nodes 注册行在案(`0.1 seconds: …/custom_nodes/my-nodes`) |
| **AC-P1②** | `GET /extensions/my-nodes/workbench/index.html` → **HTTP 200**,`Content-Type: text/html`,Content-Length 1182,响应体特征串 `<meta name="manying-workbench" content="post-production" />` 计数 1 |
| ② 补 | `.mjs` → 200 `text/javascript`(588289B=0x8fa01);`.css` → 200;`GET /extensions`(913 条)含 workbench 字样的只有既有件 `workbench-loader.js` 与 `stage-ui/workbench.js`,产物三件**均不在列**(不被自动 import);取回字节 sha256 = 仓/引擎家逐字节一致(51428019…/edc1e5bb…) |
| 收摊 | `kill -TERM` 自起 PID → ~10s 退出(未升级 KILL);`PORT17001=released`;`pgrep ComfyUI/main.py` 无残留 |
| 写盘面 | 引擎家 my-nodes 同步换入(App 标准行为)+ 引擎自身运行写(log/temp);IP/MA 数据面零触碰;store 快照守卫不适用(无 studio-workflow 存盘写) |

### 11.4 本轮机器门(修订增量)

契约 node --test(workbench-build+workbench-page-installed)28+9 全过;行为例 11/11;包内 tsc/vite 构建绿
(repro/check GREEN);仓库根 typecheck/eslint/design-lint/test:workflow/my_nodes pytest 见提交记录与
`.tmp/p1rev-*1130.log`(读数随提交)。全量 vitest 与 test:workflow 的既有红项(评审台账①②)未变,仍归他会话/
HEAD 既有。remotion:versions 与白名单五件接线两项**候裁未动**(评审【需裁】);Windows `.mjs` MIME 风险
(Python<3.12)已按评审要求记录于本档 §3 与 deviations,待进 C23 清单(清单维护在 P6 详设,本阶段不动)。

## 12. P3 素材喂入与章节工程双向翻译(1130 P3 施工记录)

### 12.1 开工第一步结论(详设点名):runAutoEditingDraft 无付费无长耗时

`apps/frontend/lib/studio/editing/auto-editing-engine.ts:9-219` 全文实读:整条链是纯确定性计算
(快照哈希+adapter+arranger+validator);唯一外部钩是 `input.generateProposals`(AI 提案,
auto-editing-engine.ts:151-205,失败仅记 warning 不炸)——而 `buildChapterEditingProject`
(chapter-editing-pipeline.ts:45-85)不传该钩,即宿主内存初始稿构建**零付费、零长耗时**。
宿主内存初始稿因此不落盘、不触发付费;`storyboardBlocker` 前置(旧页 useEditingWorkbenchActions)
在宿主面等价于 adapter preflight 失败→fail-closed 可读报错。

### 12.2 落地面(三层)

- **翻译器** `apps/frontend/lib/studio/workbench-chapter/`(零外部依赖,页面/宿主/测试三方直引):
  forward(C17 探针口径补全:轨序换轴、字幕镜 volume/muted 保留名、storyboardImage/asset
  fail-closed 逐件点名、素材白名单映射缺失即拒)、forward-clip(单片段共用,杜绝打开/比对
  两份口径)、backward(基线为底重建:存活 id/evidence/transform/envelope/subtitle/stale/
  renderSettings/proposals 逐字取基线;us 未动字段取基线原值不因帧取整漂移;闭集外差异
  ——变速/变换/换卡/跨轨/增删轨/改轨名/字幕文本/fit——逐项 fail-closed 可读拒;转场/特效
  引用被删片段剔除并计数;失效提案窗口剔除计数;特效窗口随片段走 panZoom/speed 精确
  跟随);samples 两份(2026-07 契约合成回归样本——真样在 App 数据不拷入仓,键集已对真样
  逐一核对;现行契约样本 storyboardVideo+完整 Remotion evidence+转场+特效+提案)。
- **sidecar**:bridge_actions 两 kind(open/save,均豁免去重——save 的 note=不同 saveId,
  去重会吞存盘)+ 三路由(context 推/取=内存暂存;project POST≤2MiB 超限 413 绝不截断、
  原子落盘 bridge-inbox/workbench/<saveId>.json;GET project?saveId=取件即摘除=幂等)。
- **宿主** main-workbench-chapter.ts(+pure 零依赖面):open=存盘工程或内存初始稿
  +MediaBridgeServer 单会话(再次打开吊销上一会话)+ context 推 sidecar;save=sidecar GET
  取件(摘除)→身份一致校验→冲突判定(基线过期即拒、存盘当前值不动)→backward 回译→
  validateEditingProject→互斥锁追加修订(withFileStorageMutationLock,create/update 双
  分支,persistStudioEditingRevision 同纪律)→广播 editingUpdated→关闭 Studio 会话。
- **节点包/页面**:bridge-action.js 加 postActionAwaitable(既有 postAction 不变;
  BRIDGE_URL 的 window 取值加 typeof 守卫使 node --test 可直跑);workbench-loader
  消息协议加 CONTEXT/SAVE,open 动作→轮询上下文→postMessage 给页面,save 由页面
  SAVE 消息经 loader 走文件暂存+可等待动作提交(工程体绝不走 note);页面 bridge.ts
  (postMessage 面,零 fetch)、mediaSrc(绝对 http(s) 直用/相对走 staticFile)、
  LibraryPanel(本章素材白名单列表+点击上轨,可译闭集内新增)、App(上下文载入前向
  翻译+脏状态=撤销栈偏离保存基线+守卫存盘回执条)。

### 12.3 AC-P3 读数(全部机器例,日志 .tmp/p3-*.log)

- ①全字段往返零差异:两份样本 deepDiff 仅豁免 updatedAt/revision → 0 差异;非帧对齐 us
  零编辑往返逐 us 相等(不漂移);回译产物 validateEditingProject 过。
- ②编辑用例:移动/裁剪/删除/音量静音/白名单新增(视频+音频)各一例——回译后
  validateEditingProject 与 compileTimelineRenderPlan 双过;存活 clip 的 id/evidence 不变;
  转场引用一致(删 clip-02 → transition-1 剔除计数 1)。
- ③fail-closed:变速/不透明度/位移/字幕文本/fit/跨轨/新增轨/外来片段/白名单外素材/
  新增字幕卡/forward storyboardImage/未登记素材——逐例可读拒(机器例)。
- ④存盘竞争:基线过期(4≠3)拒且存盘不动(resolveWorkbenchSaveConflict + 宿主 save 前置
  判定,机器例 main-workbench-chapter-pure.test.ts 7 例);同 saveId 幂等(sidecar 取件即
  摘除 test_bridge_actions ReadConsumes + 宿主 404 空回执,双半边)。
- ⑤铁律:>2000 字工程体完整到达(4000 字 pad 往返字节相等,F4 回归例);节点包与
  sidecar 零存盘写——写入口唯一=persistWorkbenchEditingRevision 互斥锁段(loader E6
  改钉:不写存储+只经 bridgeFetch/postActionAwaitable);sidecar 暂存目录 monkeypatch
  到 tmp 隔离。

### 12.4 详设偏差(P3 如实)

- 详设白名单含 studio/index.tsx「sidebarActions 新钩」:实读接线发现 workbench-open/save
  动作的发起方是工作台页面自身(经 loader 动作队列),不经侧栏——动作在
  ComfyCanvasStudio.handlerFor 直派宿主件(等效收口、更短链路),index.tsx 未加钩。
- 详设 mediaUrls「关工作台即吊销」:P3 无 workbench-close kind(白名单闭合),落法=再次
  打开惰性吊销上一会话 + App 退出随 disposeHostedStudio 收口;显式关闭信号待 P5a。
- AC-P3「C17 的 2026-07 件」以同契约合成样本落地(真样=用户 App 数据,不拷入公开仓;
  键集核对记录在 samples.ts 头注)。
- proposals 逐字保留(F3)在「窗口仍有效」前提下成立:目标片段被删/被移出提案窗的
  失效提案剔除并计数(留无效提案=validateEditingProject 恒红)——F3 精神的落实口径,
  回执可见。
