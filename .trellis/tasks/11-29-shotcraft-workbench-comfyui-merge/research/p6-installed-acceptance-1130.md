# P6 装机版真机验收读数(1130→1201 实测)

> 任务:`.trellis/tasks/11-29-shotcraft-workbench-comfyui-merge`(第四期)·阶段 P6 主量面。
> 量面=prd.md:233-241 矩阵主行:**Mac、本机引擎(127.0.0.1:17001)、装机版**(/Applications/漫影工作室.app,2026-12-01 06:08 包)。
> 验收章=**现行章「静图加配音」= chapter-002「第2章:暮色灵猫结替身」**(§2 定章依据;§16.1 顺延口径落地,未自造三采)。
> 实测窗:2026-12-01 06:12–08:05(本机);驱动=CDP(9777,仓内配方自起,勿带 REMOTE_DEBUGGING env,用完优雅退出、端口全释放)。
> 读数员:第四期 P6 验收役(独立会话)。禁 git 提交/禁 push/禁删文件均遵守;成片产物只记不删。

## 0. 结论速览

| 项 | 判定 |
| --- | --- |
| A1 装机核对 | **过**(verify-installed --shasum-only GREEN;特征串在案;asar 含 P4 主进程代码) |
| A2 引擎侧可达 | **过**(/extensions/my-nodes/workbench/index.html 200 + 特征串;新包同步完成) |
| AC13/AC-P2(七条) | **①②③④⑤ 过;⑥ 过(播放子项未量);⑦ 遮罩项过、OffthreadVideo 未量** —— 合计 6 过 + 2 子项未量 |
| AC-P4(四条) | **①② 过;③ 未过(受阻);④ 记档=数据面不全绿(按设计会可读拒)** —— 合计 2 过 1 未过 1 记档不满足 |

**AC-P4 受阻根因(定谳,两条独立):**
1. **装机 preload 接线缺陷(阻断)**:宿主消费腿读 `electronAPI.comfyWorkbench`(ComfyCanvasStudio.tsx:330),而 preload 把桥暴露在独立命名空间 `window.comfyWorkbench`(preload-runtime.ts:331 `contextBridge.exposeInMainWorld('comfyWorkbench',…)`),`window.electronAPI`(preload.ts:207)不含它;且 electronAPI 属性 non-writable/non-configurable,渲染层无法补线。→ workbench-open/save/export 三种动作全部滞留 sidecar 队列不被消费(真机实据 §5.3)。
2. **验收章数据面不满足前置清单①(独立于 1)**:chapter-002 存盘工程(editing rev 2)的 19 条 storyboardVideo clip 的 `source.evidence` **缺 `remotionJobId`/`remotionEvidenceSha256`/`remotionInputHash`/`outputVersion`**(2026-08-30 旧契约件),且逐镜 current slot 输出文件已清空(remotion/outputs/shots/chapter-002/*/ 空,11-28 16:48)→ 即使接线修好,`main-chapter-projection.ts:204-207` 也按设计可读拒(「当前章节镜头不是可验证的 Remotion current shot」)。

---

## 1. 环境与操作纪律留痕

- 启动配方(仓内):直接 spawn `/Applications/漫影工作室.app/Contents/MacOS/漫影工作室 --remote-debugging-port=9777`,stdout/stderr 落 /tmp/p6-ac/app*.log,**未带 REMOTE_DEBUGGING 环境变量**(对照 apps/build/smoke/open-workflow-smoke-app.mjs:149-152 的 arg 形)。
- 实例生命周期:第一实例 pid=47051(06:12);因引擎模式切换重启,第二实例 pid=90968(06:35:27,diagnostics-2026-11-30.jsonl 末段时间戳);收尾 `osascript … quit` 优雅退出,**无残留进程,9777/17001/17595/17596/17600 全部 0 listener**(收尾实测)。
- 数据保护三道锁:启动应用前 `store_snapshot_guard.py snapshot` → `/Volumes/郑冰津/MA/快照/20261201-061903-snap`(12404 文件,应用未在驾);收尾 `audit` → 「清单登记 12406 | 盘上实际 12406 | 登记了但文件不在 0 | 盘上有但未登记 0 | 结论: 一致」(App 自写分片登记齐全,无孤儿)。外接盘全程在位。
- IP/MA 全程零外部写(本役只读;仅 App 自身经 UI 写,见 §4 环境调整 3)。
- 引擎家零手写:my_nodes 同步全部由应用启动同步(sync_my_nodes)完成。
- CDP 挂法:/tmp/ac403/cdp.mjs 同款思路(webview guest 目标 type=`webview`、URL `http://127.0.0.1:17001/...`;宿主=page 型 file:// 目标),零三方依赖。

## 2. 验收章定位(静图加配音)

- 候选实核:chapter-001 全 19 镜 mediaRef.kind=**video**(s01–s19-h3-4k.mp4)= H3 章,不符合;其余近期章(chapter-2085/2086/2087/2124/2125/2126)shots 全 idle。
- **chapter-002**:remotion/chapters/chapter-002.json rev 7,19/19 镜 `motion.kind="static"` + 每镜 voice audioBinding(remotion/audio/chapter-002/...wav)+ visualSource=workflow-images/chapter-002/storyboard-1027/sb-chapter-002-0NN.png(盘上文件在,sha256 与 manifest 逐镜相等,抽 sb-001 实算=420dc6144a922d59…4cba9a1b 相等);store storyboards rev 1 全 19 镜 kind=image/state=ready/audio 在;存盘工程 editing-…-chapter-002-1793362557975 rev 2 在(store/editing.json)。
- 判定:**chapter-002 即「静图加配音」现行章**,定为验收章。

## 3. A. 装机核对

### A1 装机包特征(过)

- `cd apps && node build/packaging/verify-installed.mjs --shasum-only`(只读段):
  - `packaged sha256 = 388fe5347b09d6fb6fa4966ccd64a10560fd4a7fa2f694cdf57e2cda269e4e5f`(apps/release/build/mac-arm64/mac-arm64/漫影工作室.app,与 /Applications 装机 asar 双向 EQUAL);
  - `工作台页面产物对账:repo == installed(3 件,特征串在案;P1 GREEN)`;
  - 产物三件(装机 Resources 种子,`Contents/Resources/backend/comfyui/my_nodes/web/workbench/`,2026-12-01 06:08):`assets/index-BZWeP0om.mjs`(593144B, sha 843699b26dfebfd8…)、`assets/index-BiHxIYHk.css`(10102B, sha 5186bbcde84799a6…)、`index.html`(1182B, sha 30b0facd579e5db9…)。
- 特征串直核(装机种子):`grep -o '<meta name="manying-workbench"[^/]*/' index.html` → `<meta name="manying-workbench" content="post-production" /`(P2 特征=workbench/index.html 存在且含此串)。注:页面产物经 electron-builder extraResources(backend→backend)随包、在 asar 之外——verify-installed 段①c 即其核对口。
- 装机 asar 内 P4 主进程代码在案:strings 计数 `workbench-export`×6、`handleWorkbenchExport` 经 `chunks/main-workbench-export-Du-jLcHU.cjs` 动态 require(asar 实文)。

### A2 引擎侧可达(过)

- 启动装机版后应用同步生效:引擎家 `~/Library/Application Support/漫影工作室/comfyui/ComfyUI/custom_nodes/my-nodes/web/workbench/` 从旧 P1 产物(index-G7KkYb33.mjs,11-30 17:41)更新为随包新产物(index-BZWeP0om.mjs/index-BiHxIYHk.css,12-01 06:08;旧三件按「运行位额外文件原样保留」仍在,与 plugin_manager 既有行为一致)。
- HTTP:`GET http://127.0.0.1:17001/extensions/my-nodes/workbench/index.html` → **200,1182 bytes,含 `<meta name="manying-workbench" content="post-production" />`**;`…/assets/index-BZWeP0om.mjs` → 200。(端口 17001=引擎家 manifest.json `engine.port` 实读。)

## 4. 环境调整留痕(验收前必需的非破坏性处置;供用户复原)

1. **引擎模式 远端→本机**:装机 `comfyui/remote-engine.json` 原为 `{"url":"http://192.168.0.101:17000"}`(11-21 写,本机 LAN=192.168.0.104,该地址是另一台机)。主量面要求本机引擎 → 经官方路由 `POST /comfy/engine/remote {"url":""}` 清空(engine_manager.set_remote_engine,settings 页保存同款),回读 `effective=http://127.0.0.1:17001, source=managed`,remote-engine.json 由应用自删。**复原:设置页「引擎地址」重填原值即可。** 注:直写路由后渲染层不感知(启动时缓存),经重启一次实例生效。
2. **验收章上画布(production chapter 归位)**:画布章号跟随「最新剧本草稿」(workflow-helpers.ts:128-146 resolveProductionEpisodeId=latestScriptDraftEntry 全局最新;且 switchChapter 的 G1 前章并入刻意保留前章草稿,studio-store.ts:216-232),仅切章选择器改不了。处置=在剧本生产阶段用页面自带「编辑 → 保存」**原文重存 chapter-002 草稿**(零内容变化,新增条目 id=work-1796079042917-m5hqkp,updatedAt=1796079042917,落 chapters/chapter-002/agent-work-data-002-713c21a3.json;此前该章最新 draft=1793356170738)。此后画布七节点 myOriginEpisodeId=chapter-002 实读确认。**残留=chapter-002 多一条同文草稿条目(追加式,chapter-001 数据零变化);如需清理由用户裁定,本役未删任何数据。**
3. **C23 调试开关**:装机登记表 `WORKBENCH_VERIFIED_CELLS` 为空集(storyboard-pipeline-comfy.ts:188「P6 真机验收之前为空」)→ 载荷 workbenchAvailable=false、节点按钮「本机暂未开放」。按详设既定路径(P2–P4 自验口,「该开关不进装机默认值」)以 localStorage 键 `manying.workbench.debugOpen=1`(guest 引擎 origin)放开;**该写入在零写入量测窗口之前完成、收尾已 removeItem 复原**(读数留痕:置 1 后与移除后 key 集均实读)。
4. **节点面重渲染补动**:按钮是 debug 键置 1 前渲染的(可用性在渲染时评估),经 `window.__myStagePatch` 载荷轻扰(_p6 标记)强制一次 renderDomBody 后按钮启用;标记即删,图 serialize 字节面复原(见 §5.2 注)。纯 guest 内存动作,不落盘。

## 5. B. AC13 / AC-P2 七条读数(prd.md:144-151;D 对齐=同一清单)

量测窗:基线(base3,06:51)→ 打开(06:55:19,点击节点「打开工作台」)→ 开态读数 → 71s 挂机含一次拖动 → 关闭(closed1)→ (shim 排障段)→ 再开/再关(loading 微探针)→ 终态(closed2)。**各检查点读数全部一致**;读数件 /tmp/p6-ac/canvas-{before,before2,base3,open,sojourn-start,closed1,closed2}.json。

### ① 页面未重载:performance.timeOrigin 三次相等 + webviewEpoch 不变 —— 过

- guest `performance.timeOrigin`:base3/open/sojourn 后/closed1/closed2 **全部 = 1796079068869.5**(canvas-read.mjs 每次实读)。
- webviewEpoch:宿主 webview 元素标记 `__p6epochMark` 在打开前/开态/挂机后/关闭后四次实读均在(元素未重建=epoch 未换);`document.querySelectorAll('webview').length===1` 恒定;crashed 监听路径未触发。

### ② 工作流同一份 —— 过

- `app.graph._nodes`:8 节点(7×MyStage+1×MarkdownNote)各检查点 **id/pos/size 逐一相等**(读数件 nodes 数组 diff 为空)。
- `app.graph.serialize()` 去时间戳后字节相等:各检查点 sha256 前 16 位 **= 912b8fc41c26b7e1**,且 raw 与去 `/_ts$|time|updatedAt|changed/i` 键后的 stripped **哈希相同**(图内无时间戳类字段,双口径相等)。
- 注(如实):节点 6(后期制作)size 760×630→760×596 的变化发生在量测窗**之前**,成因=§4.4 可用性文案翻转触发的应用自身重渲染同步尺寸,与打开/关闭动作无关;窗内 serialize 字节恒定。

### ③ 视口 canvas.ds 不变 —— 过

- `app.canvas.ds`:scale=1,offset=[0,0],各检查点相等(serialize 的 `extra.ds` 同值)。

### ④ 全程无「另开画布/切换工作流/重载页面」—— 过

- 宿主动作日志:diagnostics-2026-11-30.jsonl 自重启起 grep openStageWorkflow/openShotVideo/workflow/画布/canvas 类动作 = **0 命中**(打开/关闭/挂机全窗)。
- 佐证:serialize 字节恒定(若有另开工作流必变);引擎家 `user/default/workflows/` 快照零差(§5.⑤)。

### ⑤ 打开工作台零文件写入(三面快照)—— 过(语义面;文件级节拍已归属)

snap-before.json vs snap-after.json(12 面、40310 条目,相对路径+size+mtime;脚本 /tmp/p6-ac/snap.py):

- **零差面(9/12)**:引擎家 custom_nodes/my-nodes、user/default/workflows、input、output、temp、bridge-inbox;App remotion-studio;IP/MA remotion;webview Session Storage、IndexedDB —— **全部零新增零修改**。
- **webview Local Storage**:文件级 8 条差=leveldb 自身压实节拍(008585.log→008589.log+008588/008590.ldb+MANIFEST/LOG,mtime 聚在 06:54:33–06:55:27=首次打开窗;成因=§4.3 调试键写入的落盘/压实,键级语义如下)——**键级零新增**:打开前后 `Object.keys(localStorage)` 全集实读,iframe 与主帧键集相同,**无任何工作台新键、无 `shotcraft-workbench-project-v1`(P0 禁键)在**;页面源码面亦核:面板尺寸只在用户拖分隔条时写(App.tsx:20-32)、语言只在切换时写(i18n.ts:38)、store.ts 无 localStorage 写(未动拖分隔条/语言,故零写)。
- **IP/MA store**:`.storage-write-lock.json` 仅 mtime 变(size 恒 64)——App 存盘写互斥锁的常规节拍;打开工作台是本地动作(loader 不过桥不写文件,workbench-loader.js:12-13 契约),与该触碰无因果;**store 内容文件零差**。收尾 guard audit 0 缺失 0 未登记(§1)。
- 结论:按量程意图(「不写工程、工作流与存盘」)**过**;文件级节拍差如上逐条归属记档。

### ⑥ 自动复活探针不触发(F7 挂机 70s+)—— 过(「播放」子项未量)

- 打开态挂机 **71s**,其间一次 8 步真实鼠标拖动(iframe 内);期间与结束后 timeOrigin 恒 1796079068869.5、iframe 恒在、宿主 epoch 标记恒在、加载遮罩未出现 → 探针三轮未杀 guest,**webviewEpoch 不变,宿主无 guest 死亡计数**(宿主代码路径 guestDeadStreakRef 只在探针 3 连败时自增,探针未败)。
- 「一次播放」未量:工作台页为空态(上下文断链,§5.3/§6),无时间线可播——如实记,同根因归 AC-P4 阻断。

### ⑦ 点验项两件(如实记)

- **iframe 载入是否闪「正在加载 ComfyUI 界面」遮罩**:**不闪**——宿主 DOM 每 120ms 轮询 4s(覆盖打开动作全程),`did-start-loading` 遮罩文本 0 次出现;终态 reading loading=false、epoch 标记在。
- **Remotion OffthreadVideo 在同源 iframe 内播放**:**未量**——上下文断链(preload 接线缺陷)导致页面无素材无时间线,播放无从执行。待接线修复后随复测补量。

## 6. C. AC-P4 四条读数(prd.md:194-198;§16.1 顺延口径)

### ① 全程不进 Studio —— 过(实测窗=导出入口尝试全程;导出本体未发生)

- 主进程日志(/tmp/p6-ac/app2.log,735 行,本会话全程):`Studio addJob`/`ensureSession`/`chapter-video` **0 命中**;diagnostics jsonl 同 0。
- 端口面(实读 LISTEN):App 主进程=17596+9777;sidecar(.pid 91015)=17595(桥)+17600;引擎(pid 92668)=17001——**无 Studio 代理端口监听**。

### ② 不离开 ComfyUI —— 过

- 导出尝试前后 guest timeOrigin 恒 1796079068869.5(canvas-read 各点);宿主视图恒为画布(bodyText 恒「音频参考驱动/5/分镜视频生成…」),无页签切换;工作台始终画布内 iframe 承载。

### ③ 成片入账 —— **未过(受阻,断在宿主消费腿;两层根因见 §0)**

真机实据(全部实读,非关键词推断):

- 点击节点「打开工作台」→ iframe 挂载成功(06:55:19,`/extensions/my-nodes/workbench/index.html?project=49dce4c1…&episode=chapter-002`,readyState=complete),但页面 15s 后 toast:**「工作台上下文就绪失败(工作台上下文暂存超时未就绪(宿主未消费 workbench-open?))」**;sidecar `GET /comfy/bridge/workbench` 恒 404;动作队列 `GET /comfy/bridge/actions` 实读滞留 2 条未消费 workbench-open(id 1、2,originEpisodeId=chapter-002)。
- 根因定位:宿主 `handlerFor` 读 `window.electronAPI?.comfyWorkbench`(ComfyCanvasStudio.tsx:326-331)→ **undefined**(装机渲染层实读 `hasComfyWorkbench:false`);preload 实况:独立命名空间 `window.comfyWorkbench.bridgeAction` 在(preload-runtime.ts:331),`window.electronAPI`(preload.ts:207,10 键)无此键;`getOwnPropertyDescriptor(window,'electronAPI')` = writable:false,configurable:false,`Object.defineProperty` 实抛 TypeError。**补线两次失败按纪律停手**(赋值静默失败;合并对象替换亦不可写)—— hence 导出链「页面→宿主 IPC」第一跳即断。
- 「导出成片」实弹(壳栏 .ov-wb-export 点击 ×2):页面空态无工程,不回 SAVE → 15s 后 loader 可读报错 toast **「工作台未响应导出存盘请求(没有可导出的工程?)」**(toast 逐条实捕)。链未达前置清单、未入队。
- 队列/产物面零变化:`remotion/jobs/chapter/chapter-002/current.json` 仍为 08-30 旧 succeeded 作业(jobId chapter:45d90df7…),无新 ChapterVideo job;outputs/evidence 目录零差(快照面);**无成片登记**(chapter-002 productionPlan 实读 0 条)。
- **原有成片记录仍在(③ 的子项,过)**:chapter-001 productionPlan=`本地成片输出: /Users/zhengbingjin/Project/IP/MA/exports/chapter-001/道劫_EP01_断剑夜访道口镇.mp4` 原文在;`exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4`(792,002,445 bytes,11-30 21:28)与 .srt 未动;guard audit 一致。成片输出路径与大小已记,**未删**。

### ④ 验收章前置清单四项核实记档 —— 记档(数据面不全绿;按设计将可读拒,不静默)

以现行章 chapter-002 存盘态实核(main-workbench-export 前置清单的输入面;链内探针因 §6.③ 断链未达):

| 清单项(做法 4;§16.5 合并行) | 实核读数 |
| --- | --- |
| ① 存盘工程 | 在:`editing-…-chapter-002-1793362557975` rev 2(store/editing.json;78 clips=19 storyboardVideo+59 text,2 轨) |
| ①b 可编译+全镜 slot 身份一致 | **不满足**:19 条 video clip 的 `source.evidence` 仅 {sourceFingerprint, storyboardId, subtitleAuthority},**缺 remotionJobId/remotionEvidenceSha256/remotionInputHash/outputVersion** → `main-chapter-projection.ts:204-207` 将拒(「当前章节镜头不是可验证的 Remotion current shot」);且 `remotion/outputs/shots/chapter-002/sb-*/` 输出文件已清空(11-28 16:48;evidence/shots/…/current.json 在,jobId=shot:a4c0871a…,compositionId=StoryboardShot)——即使接线修好也按设计 fail-closed 可读拒 |
| ②③④ 渲染运行时(合并行) | 章 manifest 在:`remotion/chapters/chapter-002.json` rev 7,19 shots,每镜 voice audioBinding 齐,visualSource sha 与盘上文件逐镜相等(抽实算);Headless Shell 运行时目录在(hyperframes-profile/profile.json+node_modules)——**链内探针未达**(链断在消费腿),运行时健康态未实探 |
| 判定 | **前置清单全绿=否**。要出片需先:①修宿主消费接线(preload 暴露面);②本章证据链重建(按现行契约重出逐镜 slot/证据,不得手写数据)——两者都属修复面,不在验收役权限内,如实上报 |

## 7. 汇总

- **AC13/AC-P2:七条中 6 条过**(①未重载 ②工作流同一份 ③视口 ④无另开/切换/重载 ⑤零文件写入 ⑥探针不触发),**2 个子项未量**(⑥的「播放」、⑦的 OffthreadVideo)——同一根因:上下文断链使页面无时间线可播(承载与零写入面不受影响)。
- **AC-P4:四条中 2 条过**(①不进 Studio ②不离 ComfyUI),**③未过**(成片未入账;根因=装机 preload 暴露面错位,叠加验收章证据链缺绑定),**④记档=数据面不全绿**(按设计会逐项可读拒)。
- 定谳缺陷(供修复役):**`comfyWorkbench` 暴露命名空间与消费面错位**——electron.d.ts:640 已把 comfyWorkbench 声明在 electronAPI 形下、消费面照此读,而 preload-runtime.ts:331 暴露在顶层;一行错位使 P3/P4 全链在装机版不可达(开发/测试面被 electronAPI mock 掩盖——「从未跑通的门」类教训,错题集候选)。
- 环境残留与复原(§4):remote-engine.json 已清(原 192.168.0.101:17000,设置页可复原);chapter-002 多一条同文草稿条目;调试键已移除;实例/端口/引擎全收;guard 快照+audit 留痕。

---

## 8. 复量(1201 上午,新包装机后;§1–§7 一字不动,本节为追加)

> 新包=asar **2026-12-01 07:27**(286,392,361B),含别名修复(提交 0bc9ead81)。复量章=**chapter-001**(用户批按建议做,留否决权)。驱动同 §1 配方(9777,自起 PID 优雅退出)。token 只报前 8 位:第 4 段会话实读 `token=e6b1d72a…`。

### 8.0 新包装机核对与运行时别名(阻断 1 修复实证)

- `verify-installed.mjs --shasum-only`:installed sha256=**bfbde4844d09f4fca70a5a774f907d677f3abedc906cf322e34819c72a896a2b**,双向 EQUAL;manuals EQUAL;workbenchPage repo==installed 3 件特征串在案(汇总 GREEN)。
- asar 内 `comfyWorkbench` 计数 3→4(别名新增);**运行时实读**:宿主渲染层 `window.electronAPI.comfyWorkbench={bridgeAction}`(launch 后首查,即新包实证)——§6.③ 阻断 1(preload 暴露面错位)在新包已修。
- 引擎模式仍本机(remote-engine.json 缺席,本机 127.0.0.1:17001);启动前快照守卫 `20261201-085256-snap`(12406 文件,应用未在驾)。
- 章节归位(零数据写):画布章号随最新草稿(§4.2),本役经章选择器切到「第1章」即归位——G1 前章并入对 chapter-001 无前章、chapter-002 草稿被逐出,latestDraft 回到 chapter-001,画布七节点 `myOriginEpisodeId=chapter-001` 实读确认。**无需再重存草稿。**
- 实例:第一实例 pid=97159 于 09:02:30 **自退**(sidecar code=0 干净退、window-state.json 09:02 写、无更新器暂存、asar 未变、无崩溃记录——退出原因未定谳,如实记);第二实例 pid=42702 稳定跑完复量,收尾 `quit` 优雅退出,**9777/17001/17595/17596/17600 全 0 listener**,guard audit 见 §8.5。

### 8.1 AC13 ⑥⑦ 补量 —— 仍**未量**(根因更新:缺陷 2)

- 打开工作台(C23 调试键放开,窗前置位、收窗移除):iframe 挂载成功,页面**仍空态**——但本次不是 preload 断链:**workbench-open 已被消费**(sidecar `GET /comfy/bridge/actions` 实读 `items: []`),断点推进到主进程 open 分支(§8.2)。
- 宿主 toast 实捕(重开后 t+2s,sonner 逐条):`Error invoking remote method 'comfy-workbench:bridge-action': Error: main-workbench-chapter 媒体桥未装配`。
- 页面侧 15s 后恒「No chapter loaded…」;`GET /comfy/bridge/workbench` 恒 404。
- ⇒ ⑥「播放」子项与 ⑦ OffthreadVideo 播放**仍未量**(页面无时间线;根因=缺陷 2,替换 §6 的旧根因)。

### 8.2 AC-P4 ③ 复量 —— 仍**未过**(链推进一跳;新根因代码级定谳)

链路实况(逐层取证):

1. 页面 postActionAwaitable(workbench-open)→ sidecar 队列 → **宿主消费成功**(新包别名生效;`items: []` 实读)→ IPC `comfy-workbench:bridge-action` → main `handleWorkbenchOpen`(注册在 main.ts:363,装配在案)。
2. `buildWorkbenchChapterContext`(读存盘工程)成功 → `attachWorkbenchMediaSession` → **throw「main-workbench-chapter 媒体桥未装配」**(main-workbench-chapter.ts:212)——宿主 toast 原文即此(§8.1)。
3. 装配面实读(全仓 grep):`workbenchMedia` 仅 :78(测试清位 null)与 :211(`options.media ?? 现值`)两处;`handleWorkbenchBridgeAction` 的 open 分支(:344-346)调 `handleWorkbenchOpen(projectId, episodeId)` **不传 options.media**;main.ts:361-362 只 bind controlToken+广播窗;全仓 `new MediaBridgeServer()` 四处均属其它子系统(remotion-chapter-renderer:30、remotion-shot-renderer:98、remotion-preview-service:26、main-hosted-studio:49)。⇒ **workbench 媒体桥在装配链中无实例化、无注入点**——设计(F9「主进程给工作台单开 MediaBridgeServer 会话」)在落地面缺失,代码级定谳。
4. 上下文暂存未发生(stash 在 attach 之后,POST /comfy/bridge/workbench/context 未达)→ 页面空态;导出未入队(无新 ChapterVideo job;`remotion/jobs/chapter/*/current.json` 与 outputs/evidence 零差)。导出按钮未再实弹:链断在 open,页面无工程,导出第一跳(存盘管线)同断——§6.③ 的 15s 可读超时 toast 仍为该形态实录。
- **原有成片记录仍在(子项,过)**:chapter-001 productionPlan=`本地成片输出: /Users/zhengbingjin/Project/IP/MA/exports/chapter-001/道劫_EP01_断剑夜访道口镇.mp4` 原文在(agent-work-data 现分片实读);`exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4`(792,002,445B,11-30 21:28)与 .srt 未动;两章 editing 工程均在(store/editing.json 实读)。

### 8.3 AC-P4 ④ 前置清单四项(chapter-001 实核记档)

| 清单项 | 实核读数 |
| --- | --- |
| ① 存盘工程 | 在:`editing-…-chapter-001-1793054169095` rev 27(store/editing.json;83 clips,其中 19 条 storyboardVideo) |
| ①b 可编译+全镜 slot 身份一致 | **不满足**:19 条 video clip 的 evidence **0/19 带** remotionJobId/remotionEvidenceSha256/remotionInputHash(outputVersion=None,逐条实读)→ `main-chapter-projection.ts:204-207` 将拒;且 `remotion/outputs/shots/chapter-001/sb-*/` 目录在但输出文件已清空(11-28 16:48;`evidence/shots/chapter-001/sb-*/current.json` 在,jobId=shot:a4c0871a… 形) |
| ②③④ 渲染运行时(合并行) | 章 manifest 在:`remotion/chapters/chapter-001.json` rev 59,19 shots,sharedAudioBindings 5;4K 镜素材在(workflow-images/chapter-001/videos-4k/ s01–s19-h3-4k.mp4);hyperframes runtime 目录在——链内探针未达(链断在媒体桥装配) |
| 判定 | **chapter-001 与 chapter-002 数据面同态**(§6.④:两章存盘工程的 video clip 证据字段均缺现行契约绑定、slot 输出均已清空)——**换章解不开前置清单①**;两章都会被 fail-closed 可读拒(「当前章节镜头不是可验证的 Remotion current shot」) |

### 8.4 AC-P4 ①② 随链复核 —— 过

- ① 全程不进 Studio:app4.log(285 行,本会话全程)`Studio addJob`/`ensureSession` **0 命中**;diagnostics-2026-12-01.jsonl 0 命中;主进程 LISTEN 实读仅 17596+9777,**无 Studio 代理端口**。
- ② 不离开 ComfyUI:timeOrigin 三点实读恒 **1796087207185.3**(r8-base/r8-open/r8-closed);serialize sha 恒 d5a41b144237d579;宿主视图恒画布(无切页签)、epoch 标记在、加载遮罩 0 次。

### 8.5 §5 零写入窗复确认 + 收尾 audit

- snap8-before vs snap8-after(12 面,窗=打开→空态→关闭):引擎 6 面+App remotion-studio+IP/MA remotion+webview Session/IndexedDB **零差**;Local Storage=leveldb 压实节拍(ldb 轮换;**键级**:唯一 workbench 相关键=调试键——窗前置位、收窗后 removeItem,无 shotcraft-project 键);IP/MA store 仅锁文件 mtime(size 恒 64)。
- 收尾 `store_snapshot_guard.py audit`:store 自身一致(登记=盘上、0 缺失 0 未登记);**与 08:52 快照比少 2 分片**=App 写侧压实(chapter-001/production-tracks 2→1、chapter-002/agent-work-data 2→1),**内容保全实核**:chapter-002 现 1 分片含 11 条 scriptDraft(含 §4.2 重存件 work-1796079042917-m5hqkp)、chapter-001 productionPlan 原文、两章 editing 工程全在——非数据丢失,如实记档。

### 8.6 复量汇总

- **AC13/AC-P2**:§5 的 6 过维持;⑥⑦ 两子项仍**未量**(根因由「preload 断链」更新为「媒体桥未装配」)。
- **AC-P4**:①② 复核过;**③ 仍未过**——链推进一跳(消费腿已通),新根因=main `handleWorkbenchOpen` 媒体桥装配缺失(无实例化无注入点,代码级定谳);**④ 两章数据面均不全绿**(证据字段缺绑定+slot 输出清空,按设计可读拒)。
- **修复面清单(供修复役,均超出验收役权限,如实上报)**:
  - A. main-workbench-chapter 媒体桥装配:实例化 workbench 专用 MediaBridgeServer 并 bind/经 options 传入(或在 attach 内默认构造);open 分支需把 media 传到 attachWorkbenchMediaSession。
  - B. 验收章证据链重建:两章存盘工程 video clip 缺现行契约 evidence 绑定、slot 输出已清空——需按现行契约重出逐镜 slot/证据(不得手写数据),前置清单①才可能全绿。
  - C. (已修,复核通过)preload 别名 0bc9ead81——运行时 electronAPI.comfyWorkbench 实读在案。
  - D. 待查:本日上午第一实例 09:02:30 无因自退(干净退出;与复量链无关,第二次实例全程稳定)。

## 9. 第三轮(1201 11:03–11:44,双修包 asar 76d1ac3a…;§1–§8 与 §10 一字不动,本节为追加)

> 新包=`/Applications/漫影工作室.app/Contents/Resources/app.asar` sha256=**76d1ac3a876283b61a4c1a4d211bf27f620e1dede2c50e76f6e550600e3a38ea**(09:25,与 apps/release 构建产物同哈希),含 0bc9ead81(preload 别名)+ 4e5659f61(媒体桥装配)。
> 读数员=第三轮验收役(独立会话);章=**chapter-001**(画布启动即在此章,无需切章);驱动=CDP 9777 仓内配方自起,用完按 PID 优雅退出。
> 读数件均在 `/tmp/p6-ac/`(本役件前缀 `r9-`/`canvas-r9-`/`snap9-`/`app5.log`);本节未作 git 提交、未删任何文件。

### 9.0 发车前核对(步骤 0)

- 9777 空置:`lsof -nP -iTCP:9777 -sTCP:LISTEN` → 无输出(exit 1),11:03:02;`ps` 无漫影实例;上轮 9777 实例(PID 16378)已由主会话收走(§10)。`Chrome for Testing`(PID 51242,9222,`~/.fanqie-publisher`)按更正指令**未碰**。【来源:命令输出】
- 装机包实读:asar 主块内 `bindWorkbenchChapterRuntime({ getControlToken: () => imageGenRuntimeController.getControlToken(), media: new MediaBridgeServer() })`(打包形;`workbenchChapterMedia` 变量名已被内联,按名计数=0 属正常);导出分块 `app.asar.unpacked/out/main/chunks/main-workbench-export-Du-jLcHU.cjs`(09:25,237 行)含 `precheck-failed`/前置清单串。【来源:python 对 asar 字节搜索 + grep 分块】
- 数据三道锁:外接盘在位;启动前 `store_snapshot_guard.py snapshot --label p6-r3` → **`20261201-110748-p6-r3`**(copy,12409 文件逐件校验过,登记 12404=盘上 12404,应用未在驾;按「只留一份」工具自行替换了 `20261201-100758-snap`)。【来源:guard-snap9.log】
- 实例:pid=**18030**,11:12:18 起,仅 `--remote-debugging-port=9777`(启动脚本自检 `REMOTE_DEBUGGING*` 环境变量缺席才发车);stdout/stderr → `/tmp/p6-ac/app5.log`。token 前 8 位 `e6b1d72a…`(36 位;与 §8 所记前 8 位相同,未展开)。【来源:launch5.txt / r9-bridge-after-open.json】
- 进画布路径(宿主真实鼠标):项目卡「道劫」→「进入工作流」(11:14);引擎 11:14:47 起(PID 18852,父=sidecar 18067)。启动首读(11:17:33):7 个 MyStage 节点 `myOriginEpisodeId=chapter-001`、`myOriginProjectId=49dce4c1…`。【来源:canvas-r9-boot.json】

### 9.1 工作台打开形态(三次打开:11:21:41.652 / 11:33:32.921 / 11:35:58.591,均真实鼠标命中「打开工作台」23×7px@27% 缩放)

- **C23 调试键首读已在**:guest localStorage `manying.workbench.debugOpen`="1"(11:17:33,非本役写入;节点按钮渲染时即启用,本役**未做**节点面重渲染,图属性零触碰)。【来源:canvas-r9-boot.json;r9-open-log-real.json `patch.skipped`】
- **链推进实况(打开#1,11:21:41.652)**:
  - 宿主消费腿通:diagnostics 第 96 行 `comfyAction.dispatch {itemId:1, kind:"workbench-open", originEpisodeId:"chapter-001"}` @11:21:46.451;sidecar 日志 `POST /comfy/bridge/workbench/context -> 200` ×3、`POST /comfy/bridge/actions/ack -> 200` ×3;**§8.1 的「媒体桥未装配」toast 未再出现**;宿主 info toast 原文 **「工作台上下文已就绪(revision 基线 27)」** @11:21:46.462。【来源:diagnostics-2026-12-01.jsonl;sidecars/image-gen-20261201-111222.log;r9-open-log-real.json host-toast】
  - 媒体桥实例在驾(修复②生效):主进程新 LISTEN `127.0.0.1:65461`(11:28:25 实读,打开前无);重开后换口 `51716`(`revokeSession` 无会话即 close、再 `listen()` 取新临时口,media-bridge-server.ts:138-142/96;11:39 实测 `GET http://127.0.0.1:51716/` → 404=MediaBridgeServer 对未登记路径的口径 :169,旧口 65461 已关)。【来源:lsof LISTEN 快照;curl】
  - **sidecar 上下文端点已 200**:`GET http://127.0.0.1:17595/comfy/bridge/workbench` → **200**,体 keys 7(originProjectId/originEpisodeId/baseRevision/chapterProject/chapterAudio/mediaUrls/updatedAt):originEpisodeId=chapter-001、baseRevision=27、chapterProject 83 clips(19 storyboardVideo+64 text)/2 轨(主画面 19/字幕 64)/1920×1080@30、updatedAt=1796095306453(=11:21:46.453)、**mediaUrls=[](0)、chapterAudio=[]**、exportStatus=null。→ §6/§8 的「恒 404」在 **sidecar 侧**已翻为 200。【来源:r9-bridge-after-open.json】
  - **但 loader 取数落错 origin(新断点 A)**:`workbench-loader.js:310` 写的是 `bridgeFetch("/comfy/bridge/workbench")` **相对路径**,而 `bridge-action.js:46-58` 的 bridgeFetch 不补 BRIDGE_URL → 请求落引擎 origin `http://127.0.0.1:17001/comfy/bridge/workbench` → **404**。实捕:打开#1 自 t+16ms 起 15s 内 **25 次全 404**(11:21:41.668→11:21:56.161),打开#2 窗内 **25 次全 404**;sidecar 日志里 `GET /comfy/bridge/workbench` 无一条 404(其 GET 全 200,皆本役探针所发);本役直读引擎 origin 同路径亦 **404**(空体)。同文件其余消费者一律 `${BRIDGE_URL}/comfy/bridge/…` 绝对地址(theme.js:97、sidebar.js:49/98、stage-node.js:783、bridge-action.js:98/120、detail.js:371),路由只在 sidecar(image_gen/server.py:1125-1170)。**同病两处**:loader :318(存盘暂存 POST `/comfy/bridge/workbench/project`)、:347(导出状态轮询)同为相对路径(代码级,未实跑)。【来源:guest Log.entryAdded;r9-reopen-log.json n404;sidecar 日志全量分类;代码行】
  - 页面态:iframe 挂载(t+13ms loading → t+266ms complete),**三次打开均恒空态**「No chapter loaded …」(hasTimeline=0、clip=0、无 `.btn-play`、媒体元素 0);15s 后 loader 失败 toast 原文 **「工作台上下文就绪失败(工作台上下文暂存超时未就绪(宿主未消费 workbench-open?))」**(loader:546;打开#3 于 t+14.4s 实捕)。【来源:r9-open-log-real.json / r9-reopen-log.json / r9-reopen2-log.json】
  - **该失败 toast 用户看不见(新发现)**:toast 元素 `DIV.text-sm…`(270×60 @ 1585,269)在 `OL.z-toast`(fixed,**z-index 9999**)内,而工作台层 `.ov-mask` z-index=**99998**(overlay.js:36 `BASE_Z = 99998`、:151);实测 `elementFromPoint(toast 中心)` 命中 **`IFRAME.ov-embed`**(非 toast 自身),同刻 guest 截图 `r9-reopen2-toast-a.png` 无可见 toast;文本仅存于 `.sr-only` 读屏区。导出超时 toast 走同一 myToast(loader:504),同理被盖(推演,未单独量)。【来源:r9-reopen2-log.json toast-element;live z-index 实读;截图】
- **判定:页面不带工程上下文**——「15s 空态」再现(形态变了:宿主侧已就绪,loader 取错 origin);「工作台未响应导出存盘请求」toast 亦再现(见 9.3);时间线无内容。其下还压着第二层断点(9.4 探针 B)。

### 9.2 AC13 ⑥⑦ 子项读数

- **⑥「一次播放」子项:未量**——三次打开页面恒空态,无时间线(clip=0)、无播放键,播放无从执行。【来源:三份打开日志 wb-page 行】
- **⑦ Remotion OffthreadVideo 同源 iframe 播放:未量**——同因,页面媒体元素 0、无取流。【来源:同上 mediaCount=0】
- ⑥ 挂机探针(顺带复核):首次打开挂机 **11 分 41 秒**(11:21:41→11:33:22),其间真实鼠标拖动一次(8 步,(900,608)→(956,640));拖后 timeOrigin 恒 **1796094900363.8**、iframe 在、宿主 webview 元素 epoch 标记 `r9-1796095300615` 在、加载遮罩 false、serialize sha 恒 **3dd3795840b36722**、ds 恒 {scale 0.273, 19, 207}。【来源:r9-drag.mjs 输出;canvas-r9-open1-drag.json】
- **⑦ 点验项 1「iframe 载入会不会闪全屏『正在加载 ComfyUI 界面』遮罩」:会闪(更正 §5.⑦「不闪」)**——三次打开各捕到:打开#1 1 次命中(轮询≈147ms,11:21:41.697)、打开#2 1 次命中(≈70ms,11:33:32.914)、打开#3 无间隔连续轮询 2.9s 内 22039 次,**163 次命中、首末相距 34ms**(11:35:58.575→.609);文本实读「正在加载 ComfyUI 界面… 连接引擎冷启动约 20-30 秒,界面就绪后自动进入 音频参考驱动 5 分镜视频生成…」。成因=宿主 webview `did-start-loading` 即 `setWebviewLoading(true)`(ComfyCanvasStudio.tsx:229),同源 iframe 导航同样触发;`did-stop-loading` 后根节点探针就绪即撤(:230-249)。与 §5.⑦ 的差异归因于上轮 120ms 轮询粒度捕不到 34ms 的闪。承载面不受影响(timeOrigin/epoch 不变)。【来源:r9-open-log-real.json host-loading-mask;r9-reopen-log.json mask-summary;r9-reopen2-log.json mask-summary】

### 9.3 AC-P4 ③ 导出实弹(产品路径)

- 11:30:38.379 真实鼠标点壳栏「导出成片」(74×30px,命中):页面空态 `onSaveRequested` 无工程即回(App.tsx:105-108 `if (!project) return;`)→ 不回 SAVE → **t+15.3s guest toast 原文「工作台未响应导出存盘请求(没有可导出的工程?)」**(loader:504;与 §6.③/§8.2 同形——**「不应再现」的形态再现**)。45s 窗内:宿主 toast 0;sidecar 上下文 `exportStatus` 恒 null;动作队列恒 `items: []`;sidecar 日志无 `POST /comfy/bridge/workbench/project`、无 workbench-export 动作;diagnostics 无 export 派发行。→ **链未达前置门,断在第一跳(页面无工程)**。【来源:r9-export-log-real.json;sidecar 日志;diagnostics】
- 数据面零变化(应验「不应真出片」):editing.json(315357B,sha `bde91ef6…`,chapter-001 rev 27)前后相等;`remotion/jobs/chapter/chapter-001/current.json` 仍 `chapter:c75dfbed…` succeeded(10-31),jobs 文件 44=44;shots 输出 0=0;`exports/chapter-001` 两件(792,002,445B 11-30 21:28 + .srt 4356B)未动;`bridge-inbox/workbench` 恒不存在。→ **无新 ChapterVideo job**。【来源:r9-store-pre-export.json vs r9-store-post-probe-c.json vs r9-store-post-quit.json】

### 9.4 两个验收员探针(非产品路径;只为给修复役定位下一跳。均零落盘:前后 editing sha/jobs/exports 相等)

- **探针 B(代发上下文,11:37:51.090)**:按 loader 本应发出的同一协议消息 `{source:"manying-workbench-host", type:"context", context}`,把 sidecar 上的**真实上下文**(200,mediaUrls=0,83 clips,rev 27)代发给页面 → 页面自己的 forwardProject 实跑,**未捕获异常**原文:「Uncaught Error: 本章工程有 19 处工作台承载不了的内容,不可译(未做任何半开):」+ 19 行「片段「sb-chapter-001-0NN」(video-use-sb-chapter-001-0NN-K)的素材不在本章白名单内: /Users/zhengbingjin/Project/IP/MA/remotion/outputs/shots/chapter-001/sb-chapter-001-0NN/current.mp4」(抛自 `index-BZWeP0om.mjs:118:576`);页面仍空态。→ **第二层断点实锤(新断点 B)**:loader 取数修好后页面仍开不了——上下文 `mediaUrls` 恒空:`buildWorkbenchMediaWhitelist`(main-workbench-chapter.ts:182-202)**全仓无调用点**,`attachWorkbenchMediaSession` 只遍历本就是空数组的 `context.mediaUrls`(:220-226)→ 白名单零登记;forward 对 storyboardVideo/audio 缺映射 fail-closed(forward-clip.ts:39-43)。且这些 clip 路径盘上已无文件(shots/chapter-001 19 目录 0 文件,§8.3)——即便登记了也无可服务素材。另:该错误在 message 监听器内抛(bridge.ts:58-59 无 catch),bridge.ts 头注所称「由 App 呈现为空态与说明」的「说明」面并不存在,页面只有「No chapter loaded」。【来源:r9-probe-b-log.json;grep 调用点;代码行】
- **探针 C(直调同一 IPC,11:38:30.727,98ms)**:宿主渲染层运行时实读 `window.electronAPI.comfyWorkbench={bridgeAction}`(别名在)后直发 `{kind:"workbench-export", originProjectId, originEpisodeId:"chapter-001"}` → 回执原文:**`{"ok":false,"message":"前置清单 1/2 项未满足: ① 本章工程已存盘且可编译、全镜 current slot 身份一致(当前章节镜头不是 Remotion current StoryboardShot: video-use-sb-chapter-001-001-0)"}`**;sidecar 上下文 `exportStatus` 随后实读 `{"state":"precheck-failed","progress":0,"message":同上}`(sidecar 日志 `POST /comfy/bridge/workbench/export-status -> 200` ×1)。拒在首镜 `video-use-sb-chapter-001-001-0`,抛点是 main-chapter-projection.ts:198 的第一道(outputVersion 非正整数)而非前两轮推演的「可验证」句(:202;前文所引 :204-207 行号已漂)——**实读更正**。前置门本体=可读拒、不入队、不落盘(LISTEN 无新口)。注意:这只是前置门**本体**读数,产品 UI 路径并未到达它(9.3)。【来源:r9-probe-c-log.json;sidecar 日志】

### 9.5 AC-P4 ①② 随链复核 —— 过

- ① 全程不进 Studio:app5.log(2 行,读全:仅 DevTools listening)+ diagnostics-2026-12-01.jsonl(98 行读全,本会话 16 行)——`Studio addJob`/`ensureSession`/`chapter-video`/`remotion-studio` **各 0 命中**;sidecar 日志(3060 行全量分类)无 5xx/Traceback;LISTEN 全程五次快照:主进程 17596+9777(+媒体桥临时口 65461→51716)、sidecar 17595/17600、引擎 17001,**无 Studio 代理口**。【来源:三份日志;lsof 快照】
- ② 不离开 ComfyUI:timeOrigin 五点实读(11:17:33/11:28:25/11:33:22/11:39:16/11:39:17)恒 **1796094900363.8**;serialize sha 恒 **3dd3795840b36722**(raw=stripped);ds 恒;宿主视图文本恒「音频参考驱动 5 分镜视频生成 · 4/6 · 缺:分配角色音色」;epoch 标记恒在;关层后 iframeCount=0。【来源:canvas-r9-*.json;readHost 输出】

### 9.6 零写入窗与收尾

- snap9-before(11:21:32)vs snap9-after(11:39:33),12 面 40304 条,窗=三次开→导出点击→两探针→拖动→三次关:**11 面零新增零修改零删除**(含 ipma.store 39162 条=editing.json 未动、ipma.remotion 523、引擎六面、bridge-inbox、App remotion-studio、Session Storage、IndexedDB);webview Local Storage 文件级 **1 条差**=`leveldb/008614.log` 164→765B(11:36:11)——键级 25=25 且与 §5.⑤ 键集逐一相等(零新增零减少,无工作台面板键、无 P0 禁键),值内无窗口内时间戳;逐键写入者未归因(未解 leveldb 记录),如实记。【来源:snap9-before/after.json diff;r9-ls-keys-after.json vs ls-keys-open.json】
- 收摊:三次关层均 ✕ 真实鼠标、无脏数据追问条(末次 11:39:17.694);`kill -TERM 18030`(11:43:21.418)→ **11:43:21.822 退出(+404ms)**,实例树 9 个 PID 全收,**9777/17001/17595/17596/17600/65461/51716 全 0 listener**,漫影/引擎/sidecar 进程 0,Singleton* 软链已清;fanqie Chrome(9222)与 hermes python(55343,11-29 起)未动。收尾 `store_snapshot_guard.py audit`:登记 12404|盘上 12404|缺失 0|未登记 0|**结论一致**(对照 110748-p6-r3;应用未在驾)。【来源:r9-quit.mjs 输出;lsof;audit 输出】
- **遗留(非本役引入,未动)**:guest localStorage 调试键 `manying.workbench.debugOpen="1"` 启动首读已在(§10 所记 10:1x–10:32 被停摆那轮遗留的可能性大,未定谳);本役对该键零写入,收尾**未移除**(移除需再起一次实例进画布,超出本轮步骤 6 的范围,留主会话裁定)。

### 9.7 第三轮汇总与修复面清单(供修复役,均超出验收役权限)

- **AC13/AC-P2**:§5 六过维持;⑥ 播放子项、⑦ OffthreadVideo **仍未量**;⑦ 点验项 1 **更正为「会闪(34ms)」**。
- **AC-P4**:①② 复核过;**③ 仍未过**——链再推进一跳(主进程 open 全通、上下文到 sidecar 200),新断点两处(下 A、B);前置门**本体**经探针 C 实读=可读拒、不入队;④ 数据面记档不变(19 镜 0/19 证据字段;slot 输出 0 文件),拒答句实读为 projection :198。
- 修复面:
  - A. `workbench-loader.js:310/318/347` 的 `bridgeFetch("/comfy/bridge/workbench…")` 改 `${BRIDGE_URL}/comfy/bridge/workbench…`(与其余消费者同款)。
  - B. `handleWorkbenchOpen`/`attachWorkbenchMediaSession` 用 `buildWorkbenchMediaWhitelist(chapterProject, chapterAudio)` 填 `context.mediaUrls` 再登记 capability URL(现函数无调用点);素材文件不在盘上时的可读拒需设计。
  - C. 失败可见性:loader 的失败 toast 被工作台层盖住(9999 < 99998)——失败应呈现在层内(壳栏/页面),而非层下 toast;页面侧 forward 不可译的错误也需「说明」面(bridge.ts:59 现为未捕获异常)。
  - D. 宿主加载遮罩:同源 iframe 导航触发 `did-start-loading` 闪 34ms(ComfyCanvasStudio.tsx:229)——可在工作台打开期间忽略子帧 loading,或接受并记档。
  - E. (已修,本轮复核通过)preload 别名(运行时 `electronAPI.comfyWorkbench={bridgeAction}` 实读)、媒体桥装配(主进程媒体桥 LISTEN 实读、上下文暂存 200)。
  - F. 数据面:同 §8.6 B(证据链重建);另 chapter-001 存盘工程 video clip 指向的 slot 输出文件已清空。

## 10. 主会话补记(1201 11:1x,§8.6 上报项的处置)

- **首实例 09:02 自退=已取证,非产品缺陷**:应用自己的诊断日志(`logs/diagnostics/diagnostics-2026-12-01.jsonl`)时间线——09:00:05 首实例「Renderer finished loading」→**09:02:30「sidecar image-gen 退出 code=0 signal=null」**→09:04:45 第二实例启动。退出码 0、无信号、全日志无 `Renderer process gone` 崩溃记录=被外部按 PID 优雅收走的形态(验收操作痕迹:同一时段内有包装器/脚本按序收实例),不是崩溃。按铁律 10 以应用自身日志定谳,不再追。
- **「清第一轮 Chrome 残留」指令作废(主会话误判,已更正)**:那组 `Chrome for Testing` 进程实属 `~/.fanqie-publisher` 工具链(父进程链 51242 在、7 小时前起),与验收无关;收官工作流草稿里对应指令已改为「一律不碰」并重发运行(dwfrun-1549eb15)。教训:判「残留」先查父进程链与启动者,不凭进程名与时刻相近归属(同根并行错题集「按进程状态批量终止没核归属」)。
- **悬空实例已收**:验收员被额度停摆(10:32)后遗留的 9777 实例(PID 16378,父进程已为 launchd)主会话 11:0x 按 PID 优雅退出(1 秒退、端口释放、无残留漫影进程)。

---

## 11. 第四轮·终验(1201 12:17–12:35,四修包 asar 527f2614…;§1–§10 一字不动,本节为追加)

> 新包=`/Applications/漫影工作室.app/Contents/Resources/app.asar` sha256 前 16 位 **527f2614e09ecd1d**(12:11),含 0bc9ead81(preload 别名)+ 4e5659f61(媒体桥装配)+ **b3f048e10(loader BRIDGE_URL 前缀)+ b8c1de97d(toast 静默)**。读数员=第四轮验收役(独立会话);章=**chapter-001**(画布启动即在此章);驱动=CDP 9777 仓内配方自起,用完按 PID 优雅退出。读数件均在 `/tmp/p6-ac/`(本役前缀 `r11-`/`canvas-r11-`/`snap11-`/`app6.log`/逐帧目录 `r11-frames-open{1,2}/`)。token 只报前 8 位 `e6b1d72a…`。本节未作 git 提交、未删任何文件、未写 IP/MA、未手拷文件进引擎家。

### 11.0 发车前核对与实例

- 端口与进程:9777/17001/17595/17596/17600 全 0 listener;无漫影/引擎/sidecar 进程;`Chrome for Testing`(PID 51242,9222,fanqie-publisher)与 hermes python(PID 43487,55343,11-29 起)**全程未动**;环境变量 `REMOTE_DEBUGGING*` 缺席。【来源:lsof;ps;启动脚本自检】
- 部署链复核:包内源码位 `Resources/backend/comfyui/my_nodes/web/` 与仓库**逐字节相同**(loader sha16 `5bbe14a9…`、ui-feedback `f9e82c7f…`;git 工作区该两件无改动);特征计数(loader)`BRIDGE_URL}/comfy/bridge/workbench`=3、相对路径 `bridgeFetch("/comfy/bridge/workbench`=0、`top: true`=1;(ui-feedback)`top = false`=1。在服位发车前仍为 **06:08:55 旧版**(32168B/5271B;前缀 0、相对 3、top 0)。【来源:shasum/cmp/grep -c】
- 存盘三道锁:外接盘在位;`audit` 对照 `20261201-110748-p6-r3` →「登记 12404 | 盘上 12404 | 缺失 0 | 未登记 0 | 一致」(12:19:21)——现有快照即当前态的精确映像,**未另拷新快照去替换它**;另把 `store/editing.json`(sha16 `bde91ef6…`)只读复制到 `/tmp/p6-ac/r11-backup-editing-pre-launch.json` 作行外安全副本(不在存盘目录内)。【来源:r11-guard-audit-pre.log】
- 实例:pid=**42165**,12:21:15 起,仅 `--remote-debugging-port=9777`,stdout/stderr → `/tmp/p6-ac/app6.log`(全程 2 行:仅 DevTools listening)。进画布=宿主真实鼠标:项目卡「道劫」(12:22:00)→「进入工作流」(12:24:20;按钮 1464,138 119×32 命中)→ 引擎起(PID 43737@17001;sidecar 日志 `POST /comfy/engine/start -> 200` ×1)→ guest 目标 12:24:36 出现。如实记:第一次按截图估的坐标 (1585,161) 落在按钮间隙(命中元素=外层 `gap-2` 容器),未生效,改按 `<button>` 文本定位+命中测试后才命中。【来源:launch6.txt;r11-clickxy/r11-hostbtn 输出】
- 画布基线(12:25:26):7×MyStage+1×MarkdownNote,七节点 `myOriginEpisodeId=chapter-001`、`myOriginProjectId=49dce4c1…`;`performance.timeOrigin=1796099074893`;serialize sha16 `e7d6c31f08630ce6`(raw=stripped,84728B);ds {scale 0.273, 19, 207};「打开工作台」按钮已启用;调试键 `manying.workbench.debugOpen="1"` **启动首读已在(第三轮遗留,本役未写、收尾未移除)**;localStorage 键 25。【来源:canvas-r11-base.json】

### 11.1 A. 节点包同步 —— 过

- **在服位换新版**(磁盘):`custom_nodes/my-nodes/web/workbench-loader.js` mtime **12-01 12:11:32**(copytree 保留包内 mtime;发车前 06:08:55)、32230B、sha16 `5bbe14a9…`=包内(cmp IDENTICAL);`ui-feedback.js` 12:11:32、5567B、`f9e82c7f…`=包内。特征:loader 前缀 3/相对 0/`top: true` 1;ui-feedback `top = false` 1。无 `.my-nodes.tmp/previous` 残留。【来源:r11-A-sync.txt】
- **引擎 HTTP 腿对外服务的字节**:`GET http://127.0.0.1:17001/extensions/my-nodes/workbench-loader.js` → 200,Content-Length 32230,sha 同包内,`Cache-Control: no-cache`、ETag、Last-Modified 04:11:33 GMT;`ui-feedback.js` → 200,5567B 同。【来源:curl -D】
- **guest 实际加载的字节**:资源条目 `/extensions/my-nodes/workbench-loader.js` transferSize 11021(走网络非缓存)、decodedBodySize **32230**(旧版 32168);`ui-feedback.js` 2906/**5567**(旧版 5271);guest 内 `fetch`(no-store 与默认缓存策略各一)两次 sha 均=包内。【来源:r11-served.json】
- 件数:在服位 71 = 包内 69(含 9 个 `*.test.mjs` 随拷)+ 运行位额外保留 2 件(`workbench/assets/index-G7KkYb33.mjs`、`index-HhyZ7X0b.css` 旧产物)。
- 日志面:同步成功不打日志(代码:engine_manager.py:2081 `my_nodes_drifted()` 为真才 `sync_my_nodes()`,仅失败打「my-nodes 补同步失败」);sidecar 日志全程无该失败行。应用家与仓内均未找到名为 `engine-sync.log` 的文件,以磁盘位+HTTP 腿+guest 加载字节三面为证。

### 11.2 B. 工作台打开带上下文 —— **未过**(修复③过;页面断在第三轮断点 B;重开另有时序丢消息)

**开#1**(点击 12:25:37.412,真实鼠标 23×7px 命中 `BUTTON.ms-btn`):
- guest 网络(实捕):`POST http://127.0.0.1:17595/comfy/bridge/actions` 200(12:25:37.405);`GET http://127.0.0.1:17595/comfy/bridge/workbench` ×8——**前 7 次 404**(37.424→41.036,≈600ms 间隔)、**第 8 次 200**;引擎 origin(17001)**0 次**(上轮 25 次全 404 落 17001)。【来源:r11-open1-log.json guest-log ×7/Network 事件】
- sidecar 日志(无时间戳,按行序):L264 `POST /comfy/bridge/actions` 200 → L265 `OPTIONS /comfy/bridge/workbench` 204 → L266–275 **`GET /comfy/bridge/workbench` 404 ×7** → L280 `GET /comfy/bridge/actions` 200 → **L281 `POST /comfy/bridge/workbench/context` 200** → L282 `POST /comfy/bridge/actions/ack` 200 → **L283 `GET /comfy/bridge/workbench` 200**。【来源:image-gen-20261201-122118.log】
- 宿主:diagnostics L139 `comfyAction.dispatch {itemId:1, kind:"workbench-open", originEpisodeId:"chapter-001"}` @04:25:41.354Z;info toast 原文「工作台上下文已就绪(revision 基线 27)」@04:25:41.403Z;主进程新 LISTEN `127.0.0.1:59580`(工作台媒体桥;12:30:56 实读,开层前 12:24:37 快照无此口)。
- **「上下文就绪失败」toast 不再出现**(guest 自绘/官方 toast 0 条;上轮 15s 必现)。
- 上下文体(sidecar,经 guest 自己的 bridgeFetch 读):200、originEpisodeId=chapter-001、baseRevision=27、83 clips(19 storyboardVideo+64 text)/2 轨/1920×1080@30、**`mediaUrls=[]`(0)、`chapterAudio=[]`(0)**、exportStatus=null。【来源:r11-bridge-open1.json】
- **页面**:iframe t+319ms complete → **t+4.23s(04:25:41.640Z)guest 未捕获异常**,原文首行「Error: 本章工程有 19 处工作台承载不了的内容,不可译(未做任何半开):」+19 行「片段「sb-chapter-001-0NN」(video-use-sb-chapter-001-0NN-K)的素材不在本章白名单内: /Users/zhengbingjin/Project/IP/MA/remotion/outputs/shots/chapter-001/sb-chapter-001-0NN/current.mp4」,抛自 `index-BZWeP0om.mjs:118:576`;此后到 t+26s 各检查点(1.5/5/10/16/25s)**恒空态「No chapter loaded…」,hasTimeline=0、clip=0、`.btn-play` 无、媒体元素 0**;页面无任何说明文字(截图 r11-guest-open1-empty.png)。【来源:r11-open1-log.json】

**开#2**(关层后重开;点击 12:31:51.358):
- `GET :17595/comfy/bridge/workbench` → **200 一次即中(t+10ms,12:31:51.367;sidecar L494)**——读到的是**开#1 暂存的旧上下文**(宿主到 04:31:56.355Z 才派发 itemId:2,sidecar L927 `POST actions`/L937 `POST context` 都在其后);loader 随即 postMessage 给 iframe,而 iframe 到 t+304ms 才 complete → 本次**无异常、无 toast**(Runtime.exceptionThrown 0),页面恒空态到 t+26s。【来源:r11-open2-log.json;sidecar 日志】
- **探针 B**(验收员代发,非产品路径;页面载入后把同一协议消息补发一次,12:33:33.633):页面监听器正常处理并抛**逐字相同**的「不可译」异常(19 行,同抛点)→ 证明开#2 是**消息早于页面监听器挂上而丢失**,不是监听器坏。【来源:r11-probe-b-log.json】

**断点精确定位(文件:行+实读):**
1. **白名单恒空(=第三轮 §9.4 断点 B,本包未修)**:`apps/frontend/electron/main/main-workbench-chapter.ts:175-176` 上下文恒 `chapterAudio: [], mediaUrls: []`;`:182` `buildWorkbenchMediaWhitelist` **全仓无调用点**(`git grep` 仅定义一处;该文件自 4e5659f61 后无提交);`:266-268` `handleWorkbenchOpen` 直接暂存。实读=sidecar 上下文 `mediaUrlsLen 0`。
2. **页面侧错误无承接面**:`apps/workbench-shotcraft/src/bridge.ts:58-59`(`forwardProject` 失败即 `throw`,监听器内无 catch;`:84` 直接挂 `message`);拒在 `apps/frontend/lib/studio/workbench-chapter/forward-clip.ts:39-43`(`resolveMedia(path)` 缺映射即拒),文案在 `forward.ts:74`。头注 bridge.ts:46「由 App 呈现为空态与说明」——**说明面不存在**,用户只见「No chapter loaded」。
3. **新断点 C(时序,本包随修复③显露)**:页面在 React `useEffect` 内才挂监听(`apps/workbench-shotcraft/src/App.tsx:90-114`);loader 取到上下文即 `postMessage`(`workbench-loader.js:537-544`),不等 iframe 载入、无 ready 握手、无重发 → 上下文已暂存时(每次重开)必丢。(推演、未实测:首开若宿主算得快于 iframe 载入亦然。)
4. **附:上下文暂存关层不失效**——重开先读到上一开的旧上下文(sidecar L494 早于 L927/L937),与 3 叠加。

### 11.3 D. AC13⑦ 点验项 1「iframe 载入会不会闪全屏『正在加载 ComfyUI 界面』遮罩」—— **未过(会闪;两次开帧级实证)**

- 开#1:宿主 DOM 无间隔轮询 194873 次、命中 373 次,页面时钟 1796099137396→7462(**66ms**;点击 t0 .303 → +93ms~+159ms);`Page.startScreencast` 8.1s 共 811 帧(帧距 8–17ms):**idx 10(.421)层开、仅压暗背板;idx 11–15(.435→.470,连续 5 帧)整面遮罩可见**(转圈+「正在加载 ComfyUI 界面…」+「连接引擎冷启动约 20-30 秒,界面就绪后自动进入」);idx 16(.478)已是工作台页面。【来源:r11-frames-open1/;r11-open1-mask-sheet.png;013.jpg 全帧】
- 开#2:轮询 193466 次、命中 93 次,**28ms**(+91ms~+119ms);808 帧:**idx 10–11(.379→.389,连续 2 帧)遮罩可见**,idx 9(.375)层开无字、idx 12(.397)已是页面。【来源:r11-frames-open2/;r11-open2-mask-sheet-a/b.png】
- 成因同 §9.2:`ComfyCanvasStudio.tsx:229` `did-start-loading` 即 `setWebviewLoading(true)`(该文件末次提交 6bca1706a 12-01 06:07,本包未改)。承载面不受影响(见 11.7)。

### 11.4 C. AC13⑥ 播放子项 / ⑦ OffthreadVideo 同源 iframe 播放 —— **未量**

- 两次打开页面恒空态:hasTimeline=0、clip=0、`.btn-play` 无、媒体元素 0、无取流——播放无从执行;同根因 11.2。【来源:r11-open{1,2}-log.json wb-page/wb-checkpoint】

### 11.5 E. toast 可见性 —— **可见=过**(截图+层级+像素差);字面判据「elementFromPoint 命中自身」**不成立**(命中层底栏;成因=自绘条 `pointer-events:none`,不是被盖)

- 触发:12:29:12.057 真实鼠标点壳栏「导出成片」(`BUTTON.ov-wb-export` 74×30 命中)→ t+15.0s(04:29:27.081Z)guest **自绘报错条**原文「工作台未响应导出存盘请求(没有可导出的工程?)」;官方 toast(`.p-toast-message`)0 条(=top 模式跳过上游委托,修复④行为);宿主 toast 0。【来源:r11-export1-log.json】
- 元素实读:`DIV[data-my-feedback-kind="error"]`,rect 1619,1000 285×35(fixed,right/bottom 16),**z-index 100000**,直挂 `BODY`;`.ov-mask` z-index **99998**(fixed,直挂 BODY);**`pointer-events: none`**;color rgb(242,193,198);font-size 12px;在屏实见 04:29:27.081→30.612(3.5s;设计 3.6s 自移除),窗末元素 0。
- `document.elementFromPoint(中心)` = **`DIV.ov-wb-actions`**(工作台层底栏容器;非自身、也非 IFRAME——toast 压在层底栏上方,不在 iframe 区)。诊断(仅一处、非持久:把该瞬时元素 pointerEvents 瞬置 auto 测一次、随即复原,内联还原 `"none"`):命中**自身** → 栈序在最上,只是对命中测试透明。
- 截图:裁片×2(r11-export1-toast-clip-1.png)与全幅(r11-export1-toast-full-1.png)肉眼可见;像素差(对点击前基线 r11-export1-baseline.png):全幅变化像素(>24)10051,其中 **94.6% 落在 toast 矩形内**(矩形内 23.8% 像素变化=文字与描边),矩形外 ±30px 环带 0.8%。
- 观察(不下结论):自绘条字号 12px,在 1920×1050 窗内偏小。

### 11.6 F. 导出实弹 —— **未过**(产品路径断在第一跳;前置门本体经探针 C 实读=可读拒)

- **产品路径**:页面空态无工程 → 不回 SAVE → t+15.0s 上述超时 toast;46s 窗内 sidecar 上下文 `exportStatus` 恒 null(点击前+16/30/44s 四点)、动作队列恒 `items: []`、sidecar 日志无 `POST /comfy/bridge/workbench/project`、diagnostics 无 workbench-export 派发(仅 2 条 workbench-open)。**链未达前置门**;未产生拒答 toast。
- **探针 C**(验收员直调同一 IPC,非产品路径;12:30:56.834):发前先核数据前置——chapter-001 存盘工程 19 条 storyboardVideo clip **0/19** 带 remotionJobId/remotionEvidenceSha256/remotionInputHash/outputVersion(evidence 键仅 sourceFingerprint/storyboardId/subtitleAuthority)。宿主运行时 `window.electronAPI.comfyWorkbench={bridgeAction}` 在(别名复核过);回执 118ms **逐字**:`{"ok":false,"message":"前置清单 1/2 项未满足: ① 本章工程已存盘且可编译、全镜 current slot 身份一致(当前章节镜头不是 Remotion current StoryboardShot: video-use-sb-chapter-001-001-0)"}`;sidecar `exportStatus` 随后 `{"state":"precheck-failed","progress":0,"message":同上}`(sidecar L830 `POST /comfy/bridge/workbench/export-status` 200)。与 §9.4 探针 C 逐字相同。【来源:r11-probe-c-log.json】
- **无新 ChapterVideo job / 数据面零变化**:`store/editing.json` sha16 `bde91ef6…` 发车前=导出前=探针后=收摊后(应用 12:22:01 进画布时原样重写一次,mtime 变、内容同,size 315357B);chapter-001 rev 27、chapter-002 rev 2;`remotion/jobs` 44=44 且无 12:21 后新文件,chapter-001 `current.json` 仍 `chapter:c75dfbed…` succeeded(10-31);`exports/chapter-001` 两件(792,002,445B 11-30 21:28 + .srt 4356B)未动;`bridge-inbox/workbench` 恒不存在;LISTEN 探针前后一致(无 Studio 代理口)。【来源:r11-store-{pre-launch,pre-probe-c,post-probe-c,post-quit}.json】
- **原有成片记录子项**:同 §9(未动)。

### 11.7 G. AC-P4 ①② 与 AC13 ①–⑥ 复确认

- **AC-P4① 全程不进 Studio —— 过**:app6.log 2 行(仅 DevTools listening);diagnostics-2026-12-01.jsonl 140→145 行,本实例 L126–L140(15 行)+退出段 L141–L145 读全,`Studio addJob`/`ensureSession`/`chapter-video`/`remotion-studio` **全文件 0 命中**;LISTEN 多次快照(12:22:19/12:24:37/12:30:56/12:31:01):主进程 17596+9777(+工作台媒体桥 59580)、sidecar 17595/17600、引擎 17001,**无 Studio 代理口**;sidecar 日志 1196 行全量分类无 5xx/Traceback。
- **AC-P4② 不离开 ComfyUI —— 过**:timeOrigin 五点实读(12:25:26/12:28:58/12:31:40/12:31:49/12:33:48)恒 **1796099074893**;宿主视图文本恒「音频参考驱动 5 分镜视频生成 · 4/6 · 缺:分配角色音色」;宿主 webview 元素 epoch 标记 `r11-1796099137299` 开前/开态/拖后/两次关后恒在。
- **AC13①未重载 —— 过**(timeOrigin+epoch 同上);**②工作流同一份 —— 过**(serialize sha16 `e7d6c31f08630ce6`、raw=stripped、84728B 五点相等;8 节点 id/key/pos/size/ep/`_` 标记逐一与基线相等);**③视口 —— 过**(ds {0.273,19,207} 五点相等);**④无另开/切换/重载 —— 过**(`openStageWorkflow`/`openShotVideo` 全文件 0 命中;serialize 恒定;引擎 `user/default/workflows` 面零差);**⑤打开零写入 —— 过(语义面)**:snap11-before(12:25:27)vs snap11-after(12:33:49),12 面 40304→40306 条,窗=两开→拖动→导出点击→探针 C→探针 B→两关:**11 面零新增零修改零删除**(ipma.store 39162、ipma.remotion 523、引擎六面、bridge-inbox、App remotion-studio、Session Storage、IndexedDB);webview Local Storage 文件级 7 条差=leveldb 压实轮换(`008614.log`→`008620.ldb/008621.log/008622.ldb`+MANIFEST/LOG/目录 mtime),**键级 25=25 且与第三轮收窗后全键集逐一相等**,无工作台新键、无 `shotcraft-workbench-project-v1`;**⑥挂机探针 —— 过**:开#1 连续开 **6 分 11 秒**(12:25:37→12:31:48),其间 12:31:40 真实鼠标拖动一次(8 步,(900,608)→(956,640)),拖后 timeOrigin/epoch/serialize/ds 全同、加载遮罩 false、guest 未被重建。播放子项未量(11.4)。【来源:canvas-r11-*.json;snap11-*.json;r11-ls-keys-after.json vs r9-ls-keys-after.json;r11-drag.mjs 输出】

### 11.8 H. 收摊

- 12:34:29.914 `SIGTERM 42165` → 12:34:30.317 退出(+403ms);应用自身日志 L145「sidecar image-gen 退出 code=0 signal=null」;sidecar 日志「收到退出信号,收摊:放端口 → 停引擎 → 释放锁」「shutdown complete」「[exit] code=0」;实例树 9 个 PID 全收;**9777/17001/17595/17596/17600/59580 全 0 listener**;漫影/sidecar/引擎进程 0;Singleton 锁无;fanqie Chrome(51242)与 hermes python(43487)未动。【来源:r11-quit.out;lsof;ps】
- 收尾 `store_snapshot_guard.py audit`:「登记 12404 | 盘上 12404 | 缺失 0 | 未登记 0 | 结论: 一致」(对照 110748-p6-r3;应用未在驾)。本轮零存盘写,未另拷新快照(现有快照=当前态)。【来源:r11-guard-audit-post.log】
- **遗留(非本役引入,未动)**:guest localStorage 调试键 `manying.workbench.debugOpen="1"`(同 §9.6);`/tmp/p6-ac/r11-*` 读数件与 811+808 帧留档。
- 旁证观察(不在清单内,未深究):sidecar 日志 `POST /comfy/bridge/reference -> 400` ×41(画布装载期,与工作台无关);diagnostics 启动时 TTS 运行时 `/health` `fetch failed` ×2(127.0.0.1:17593)。
- 来源面观察(预读,未实测):装机 asar 渲染层宿主消费腿为 `item.kind === "workbench-open" || … "workbench-save" || … "workbench-export"`(asar 字节实读),而 **HEAD 版 ComfyCanvasStudio.tsx:282 无 `workbench-export`**——工作区该件有 05:53 的未提交改动(+53/−3,P5a `workbench-open-studio` 在途),即 **12:11 包=工作区态构建,非 HEAD**;包内 loader/ui-feedback 两件与 HEAD 一致(11.0)。

### 11.9 第四轮汇总与修复面清单(供修复役,均超出验收役权限)

- **四层修复复核**:①preload 别名=**过**(探针 C 运行时实读);②媒体桥装配=**过**(主进程 59580 在驾;`POST /comfy/bridge/workbench/context` 200 ×2);③loader BRIDGE_URL 前缀=**过**(请求落 17595;404×7 后 200;「上下文就绪失败」toast 消失);④toast 静默=**过**(top 模式自绘条 z 100000,截图可见;字面 `elementFromPoint` 判据因 `pointer-events:none` 不成立,如实记)。
- **AC13/AC-P2**:七条中 **6 条过**(①②③④⑤⑥,⑥ 的播放子项未量);**⑦ 未过**——点验项 1 **会闪**(两次开帧级实证 5 帧/2 帧),OffthreadVideo **未量**。
- **AC-P4**:四条中 **2 条过**(①②);**③ 未过**(产品路径断在第一跳=页面空态);④ 记档=数据面不全绿(0/19 证据字段;前置门本体经探针 C 可读拒、不入队、不落盘)。
- 修复面:
  - **A(承 §9.7 B,未修)** 上下文 `mediaUrls` 恒空:`handleWorkbenchOpen` 用 `buildWorkbenchMediaWhitelist(chapterProject, chapterAudio)` 填 `context.mediaUrls` 再登记 capability URL;素材文件不在盘上时(shots/chapter-001 19 目录 0 文件)的可读拒需设计。
  - **B(新)时序丢消息**:loader 应等页面 ready(页面挂好监听后回一条 ready)或等 iframe `load` 再 postMessage,并/或页面侧补「错过上下文即向宿主索取」;同时上下文暂存应在关层时吊销/重开时先清,避免先读到旧上下文。
  - **C(承 §9.7 C,未修)** 页面侧 forward 不可译的错误要有说明面(bridge.ts:59 现为未捕获异常,用户只见「No chapter loaded」)。
  - **D(承 §9.7 D,未修)** 宿主加载遮罩同源 iframe 导航即闪(28–66ms)。
  - **E(新,判据层面)** 自绘 toast 条 `pointer-events:none`:验收判据若坚持「elementFromPoint 命中自身」则永不成立,建议改判「层级+截图像素」或给自绘条开 pointer-events;另字号 12px 偏小。
  - **F(承 §8.6 B / §9.7 F)** 验收章证据链重建 + slot 输出文件已被清空(不得手写数据)。
  - **G(已修,复核通过)** preload 别名、媒体桥装配、loader BRIDGE_URL 前缀、toast top 模式。
