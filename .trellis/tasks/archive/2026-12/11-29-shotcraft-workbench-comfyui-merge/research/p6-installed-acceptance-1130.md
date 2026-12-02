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

---

## 12. 第五轮·终验(1201 13:00–13:24,五修包 asar aedc4749…;§1–§11 一字不动,本节为追加)

> 新包=`/Applications/漫影工作室.app/Contents/Resources/app.asar` 12-01 12:46:00,286,445,645B,sha256 前 16 位 **aedc47499ee0d65b**,含 26f95fc76(素材白名单接线 + 就绪握手)叠在前四修之上。读数员=第五轮验收役(独立会话);章=**chapter-001**(画布启动即在此章);驱动=CDP 9777 仓内配方自起,用完按 PID 优雅退出。读数件均在 `/tmp/p6-ac/`(本役前缀 `r13-`/`canvas-r13-`/`r13-snap-`/`app7.log`/逐帧目录 `r13-frames-{open1,open2,probe1,probe2}/`)。token 只报前 8 位 `e6b1d72a…`。本节未作 git 提交、未删任何文件、未写 IP/MA、未手拷文件进引擎家。
>
> **结论先行:产品路径仍不过,断点换了位置。** 两处修复本身都生效(白名单已填、握手经探针实证成立),但白名单一填,主进程附媒体会话时对首条素材 `fs.statSync` 即抛 ENOENT(19 个 slot 输出文件盘上全无),上下文在暂存**之前**就断。发车前「本轮页面应能带工程打开」的预期**未应验**:离线推演只跑了 `forwardProject`(纯路径→URL 映射),没跑 `attachWorkbenchMediaSession` 的逐条登记(内含 fail-closed 的文件 stat)。

### 12.0 发车前核对与实例

- 端口与进程(13:00):9777/17001/17595/17596/17600 全 0 listener;无漫影/引擎/sidecar 进程;`Chrome for Testing`(PID 51242,9222,fanqie-publisher)与 hermes python(PID 43421/43429/43487,11-29 起)**全程未动**;环境变量 `REMOTE_DEBUGGING*` 缺席。【来源:lsof;ps;启动脚本自检】
- 部署链(包内,逐点实读):①`Resources/backend/comfyui/my_nodes/web/workbench-loader.js` 12:46:00、33309B、sha16 `e89654434303e45a`=仓库工作区(cmp IDENTICAL),`deliverContextWhenReady` **×3**、`BRIDGE_URL}/comfy/bridge/workbench` ×3、相对路径 0、`top: true` 1;②页面产物 `index.html` 引 `assets/index-BZeo_2RH.mjs`+`index-BiHxIYHk.css`,mjs 593190B sha16 `5ed9f8a6aae1d85d`,ready 回声 ×1(`postMessage({source:…,type:\`ready\`},\`*\`)`),meta `manying-workbench`="post-production";③asar 字节搜索:`buildWorkbenchMediaWhitelist` ×2(定义+调用),调用处实文 `async function handleWorkbenchOpen(…) { const context = await buildWorkbenchChapterContext(…); context.mediaUrls = buildWorkbenchMediaWhitelist(context.chapterProject, context.chapterAudio); await attachWorkbenchMediaSession(context, options); const reply = await sidecarFetch("/comfy/bridge/workbench/context", …`,`comfyWorkbench` ×4、`new MediaBridgeServer` ×5。【来源:shasum/cmp/grep;python asar 字节搜索】
- 存盘三道锁:外接盘在位;发车前 `audit` 对照 `20261201-110748-p6-r3` →「登记 12404 | 盘上 12404 | 缺失 0 | 未登记 0 | 一致」(现有快照即当前态精确映像,沿 §11.0 先例**未另拷新快照替换**);`store/editing.json` sha16 `bde91ef67440f800`(315357B,chapter-001 rev 27=83 clips[19 storyboardVideo+64 text],chapter-002 rev 2)只读复制到 `/tmp/p6-ac/r13-backup-editing-pre-launch.json` 作行外安全副本。发车前数据面:remotion/jobs 44、`outputs/shots/chapter-001` 19 目录 **0 文件**、`exports/chapter-001` 两件(792,002,445B + .srt 4356B,11-30 21:28)、`bridge-inbox/workbench` 不存在。【来源:r13-guard-audit-pre.log;r13-store-pre-launch.json】
- 实例:pid=**43378**,13:01:16.878 起,仅 `--remote-debugging-port=9777`,stdout/stderr → `/tmp/p6-ac/app7.log`(全程 57 行)。进画布=宿主真实鼠标:项目卡「道劫」(13:01:56.949,命中 `DIV.dashboard-project-card`)→「进入工作流」(BUTTON 119×32@1464,138,命中测试过)→ 引擎 PID 43927@17001、sidecar PID 43433@17595/17600、主进程 17596+9777。如实记:第一次用脚本按文本上溯取到的点击点是滚动容器中心(960,545),没点中卡片,改按卡片坐标命中链确认后才生效。【来源:launch7.txt;r13-clickxy/r13-hostbtn 输出】
- 画布基线(13:03:22):7×MyStage+1×MarkdownNote,七节点 `myOriginEpisodeId=chapter-001`、`myOriginProjectId=49dce4c1…`;`performance.timeOrigin=1796101347290.7`;serialize sha16 `26b311735c499434`(raw=stripped,84728B);ds {scale 0.273, 19, 207};「打开工作台」已启用;调试键 `manying.workbench.debugOpen="1"` 启动首读已在(第三轮遗留,本役未写,收摊时移除,见 12.9);localStorage 键 25。【来源:canvas-r13-base.json】

### 12.1 A. 节点包同步 —— 过

- **发车前在服位仍为 12:11:32 旧版**(loader 32230B/sha16 `5bbe14a92cc5dd44`、握手 0、页面 `index-BZWeP0om.mjs`);**引擎启动后换新版**(13:02:39 实读):`custom_nodes/my-nodes/web/workbench-loader.js` mtime 12-01 12:46:00、33309B、sha16 `e89654434303e45a`=包内(cmp IDENTICAL),`deliverContextWhenReady`×3、前缀 3/相对 0/`top: true` 1;`ui-feedback.js` 12:46:00、5567B、`f9e82c7f04c69aed`=包内;页面 `index.html` 引 **`index-BZeo_2RH.mjs`**(sha16 `5ed9f8a6aae1d85d`=包内,593190B);运行位额外保留旧产物 3 件(`index-BZWeP0om.mjs`、`index-G7KkYb33.mjs`、`index-HhyZ7X0b.css`),在服位 72 件=包内 69+3;无 `.my-nodes.*` 残留。【来源:r13-A-sync.txt】
- 引擎 HTTP 腿(13:02:49):`GET /extensions/my-nodes/workbench-loader.js` → 200,Content-Length 33309,Last-Modified 04:46:01 GMT,sha 同包内;`ui-feedback.js` → 200 5567B 同;`workbench/index.html` → 200 1182B 引 BZeo_2RH;`assets/index-BZeo_2RH.mjs` → 200 593190。【来源:curl -D】
- guest 实际加载的字节:资源条目 `/extensions/my-nodes/workbench-loader.js` deliveryType 空(走网络)、transferSize 11382、decodedBodySize **33309**(旧版 32168);guest 内 `fetch`(no-store 与默认各一)两次 sha16 均 `e89654434303e45a`(=包内),默认缓存策略与 no-store 字节相同(缓存里不是旧件)。【来源:r13-served.json】
- 日志面同 §11.1:同步成功不打日志;sidecar 日志全程无「my-nodes 补同步失败」。

### 12.2 B. 工作台带上下文打开 —— **未过**(两处修复生效;新断点=媒体桥登记时素材文件 ENOENT)

**开#1**(点击 13:03:58.373,真实鼠标 23×7px 命中 `BUTTON.ms-btn`):
- guest 网络(实捕):`POST 127.0.0.1:17595/comfy/bridge/actions` 200 ×1;`GET 127.0.0.1:17595/comfy/bridge/workbench` → **404 ×25**(13:03:58.384→13:04:12.837,≈600ms 间隔),**从未 200**;引擎 origin(17001)0 次。【来源:r13-open1-log.json】
- sidecar 日志(无时间戳,按行序):L318 `OPTIONS /comfy/bridge/actions` 204 → L319 `POST /comfy/bridge/actions` 200 → L321–372 **`GET /comfy/bridge/workbench` 404 ×25**(其间夹 2 条 OPTIONS 204 与宿主轮询)→ L335 `GET /comfy/bridge/actions?cursor=0` 200 → L336 `POST /comfy/bridge/actions/ack` 200(宿主已取走并 ack);**全程无 `POST /comfy/bridge/workbench/context`**(上下文从未暂存)。【来源:image-gen-20261201-130121.log】
- 宿主:diagnostics L170 `comfyAction.dispatch {itemId:1, kind:"workbench-open", originEpisodeId:"chapter-001"}` @05:04:02.276Z;**宿主 error toast**(sonner,05:04:02.324Z)原文逐字:**「Error invoking remote method 'comfy-workbench:bridge-action': Error: ENOENT: no such file or directory, stat '/Users/zhengbingjin/Project/IP/MA/remotion/outputs/shots/chapter-001/sb-chapter-001-001/current.mp4'」**;「工作台上下文已就绪(revision 基线 N)」toast **未出现**。【来源:diagnostics-2026-12-01.jsonl;r13-open1-log.json host-toast】
- **主进程自己的栈**(app7.log,应用自身日志,四次打开各一条、逐字相同):
  ```
  Error occurred in handler for 'comfy-workbench:bridge-action': Error: ENOENT: no such file or directory, stat '…/sb-chapter-001-001/current.mp4'
      at assertServableFile (…/app.asar/out/main/index.cjs:2750:31)
      at MediaBridgeSession.register (…/app.asar/out/main/index.cjs:2772:3)
      at attachWorkbenchMediaSession (…/app.asar/out/main/index.cjs:160749:11)
      at async handleWorkbenchOpen (…/app.asar/out/main/index.cjs:160776:2)
    code: 'ENOENT', syscall: 'stat'
  ```
  【来源:app7.log 57 行读全】
- guest 自绘 toast t+15.1s(13:04:13.495)原文:**「工作台上下文就绪失败(工作台上下文暂存超时未就绪(宿主未消费 workbench-open?))」**——文案与实情不符(宿主消费了,是主进程 stat 失败)。【来源:r13-open1-log.json】
- 页面:iframe t+314ms complete → 到 t+26s 各检查点(1.5/5/10/16/25s)**恒空态「No chapter loaded …」**,hasTimeline=0、clip=0、`.btn-play` 无、媒体元素 0;**「不可译」未捕获异常 0 次**(Runtime.exceptionThrown 0)——前向翻译在产品路径上根本没被触达(上下文没送到),不是它过了。【来源:r13-open1-log.json】
- 桥面实读(经 guest 自己的 bridgeFetch,13:05):`GET /comfy/bridge/workbench` → 404 `{error,status}`;动作队列 `items: []`。主进程新增 LISTEN `127.0.0.1:50069`(工作台媒体桥;`GET /`→404、未知令牌→401),**打开失败后此口不收**。【来源:r13-bridge-open1.json;lsof;curl】
- **断点精确定位(文件:行+实读,HEAD=装机 asar,该目录工作区无未提交改动)**:
  1. `apps/frontend/electron/main/main-workbench-chapter.ts:270` `context.mediaUrls = buildWorkbenchMediaWhitelist(context.chapterProject, context.chapterAudio);` → 填入 19 条(path=`…/remotion/outputs/shots/chapter-001/sb-chapter-001-0NN/current.mp4`);`:271` `await attachWorkbenchMediaSession(context, options);`
  2. 同文件 `:217` `await workbenchMedia.listen();`(口 50069 即此起)→ `:218` `createSession()` → `:220-222` 循环 `session.register(assetId, entry.path)`;
  3. `apps/frontend/electron/rendering/plugins/remotion/media-bridge/media-bridge-session.ts:54-61` `register()` → `:61 assertServableFile(absolutePath)` → **`:29 const stat = fs.statSync(absolutePath);` 抛 ENOENT**(头注 :20-24「Throws on any violation so registration is fail-closed」);首条即 `sb-chapter-001-001/current.mp4`。
  4. 盘上事实:`remotion/outputs/shots/chapter-001/` 19 目录 **0 文件**(§8.3 所记 11-28 16:48 清空后一直如此);**两章存盘工程各 19 条素材路径盘上全无**(chapter-001 19/19、chapter-002 19/19,只读自发车前备份核)→ 当前数据态下**凡有存盘工程的章开工作台都会撞此断点**,不限于验收章。
  5. 后果链:`handleWorkbenchOpen` 在 `:272`(暂存)之前抛 → sidecar `GET` 恒 404 → loader 15s 超时 toast;宿主 toast 是裸 IPC 错误串;媒体桥口已 listen、空会话已建但既未登记也未吊销(每次失败打开再添一个空会话,随 App 退出才收)。diagnostics **无对应错误行**(只有派发行),失败只见于主进程 stderr 与宿主 toast。【来源:代码行;app7.log;r13-store-pre-launch.json;diagnostics】
- **与主会话离线推演的差异**:推演用「chapter-001 真实存盘副本 + 仓库真函数」跑 `buildWorkbenchMediaWhitelist`+`forwardProject` 得 success=true——这两步在本包产品路径上**确实不再拦**(见 12.3 探针态:19 条白名单前向 0 处不可译);拦在下一步 `attachWorkbenchMediaSession` 的 `statSync`,推演未覆盖。

### 12.3 C. 重开不丢 —— 产品路径**未过**;就绪握手机制经探针实证**成立**

- **产品路径重开#2**(关层后真实鼠标再点「打开工作台」,13:10:20.129):与开#1 同形——`GET …/workbench` 404 ×25、宿主 ENOENT toast @13:10:22.306(t+2.3s,逐字同上)、guest 超时 toast @13:10:35.237(t+15.2s)、页面恒空态到 t+26s。因为上下文从未暂存,loader 走不到 `deliverContextWhenReady`,**握手场景在产品路径上根本没被触发**,无从判其得失。【来源:r13-open2-log.json】
- **验收员探针 D「代暂存上下文」(非产品路径;只为回答「ENOENT 之后还压着什么」与握手是否成立;不计入产品项通过)**:
  - 做法:①自起只读「代用素材服务」(python,127.0.0.1:52772,PID 74975,CORS+Range,访问日志落盘;只读打开 IP/MA 现成两件 H.264 片子 `workflow-images/chapter-001/videos/s01-h3-final.mp4`[1344×768,10.12s] 与 `s08-h3-final.mp4`[7.29s],不拷不改);②按 `buildWorkbenchChapterContext`+`:270` 同一形态构造上下文(chapterProject=发车前备份里 chapter-001 rev 27 存盘工程本体,113958B,mediaUrls 19 条按 `buildWorkbenchMediaWhitelist` 同序、url 指向代用素材服务);③经 guest 自己的 `bridgeFetch` `POST /comfy/bridge/workbench/context`(与主进程同一端点,sidecar 内存暂存,零落盘):404 → 200 `{stashed:true}` → 回读 200(83 clips、19 mediaUrls、baseRevision 27);④随后走**产品打开路径**(真实鼠标点节点按钮)。
  - **探针开#1**(点击 13:15:37.614):`GET :17595/comfy/bridge/workbench → 200` **一次即中,t+100ms**(iframe 到 t+300ms 才 complete——上下文确在页面挂监听之前到达);页面 dt=300ms:`topbarName='道劫 chapter-001'`、**hasTimeline=1**、轨 `Captions`/`Shots`、**clip=83(19+64)**、时间码「00:00.00 / 03:13.03」、`▶`、素材面板 19 行;到 t+25s 稳定;**guest 异常 0、toast 0**(前向翻译 19 条白名单 0 处不可译)。代用素材服务日志:13:15:37.727 `GET /media/s01.mp4 range='bytes=0-' → 206` 9,955,463B(点击后约 200ms 页面即取流)。宿主 ENOENT toast 照常 @13:15:42.320(产品 open 仍断,与探针暂存互不覆盖:主进程在暂存之前抛,不会盖掉探针件)。【来源:r13-probe-stash-stash1.json;r13-probe1-log.json;r13-probe-media-server.log】
  - 关层(真实鼠标 ✕ 13:19:50.187,无脏数据追问条)→ **探针开#2**(点击 13:19:51.415):`GET → 200` 一次即中 **t+96ms**;页面 dt=291ms 起 clip=83、时间码同上;异常 0;13:19:51.466 页面再取 s01 206。【来源:r13-probe2-log.json】
  - **判定:就绪握手成立**——上下文先到(挂在 `pendingContext`)→ 页面回声 ready → 投递 → 页面带工程打开;连续两次重开均如此(第四轮 §11.2 断点 3「重开 t+10ms 即到落在监听之前而丢」的形态不再现)。但这是**探针态读数**:上下文是验收员代暂存的、素材 URL 不是产品媒体桥的 capability URL;产品路径因 12.2 的断点仍到不了这里。
  - 纪律:探针态下**未点「导出成片」**(那会把验收员构造的上下文经产品存盘管线写进 IP/MA 存盘);探针前后再核存盘面 sha 不变(12.7)。

### 12.4 D. AC13⑥ 播放子项 / ⑦ OffthreadVideo 同源 iframe 播放 —— 产品路径**未量**;探针态量得

- 产品路径:两次产品打开页面恒空态(clip=0、无播放键),播放无从执行。【来源:r13-open{1,2}-log.json】
- **探针态(探针开#1)**:
  - **⑥「一次播放」**:真实鼠标点 `.btn-play`(guest 视口 (328,692),命中元素=IFRAME)@13:16:58.735 → 34 次采样(405ms 间隔)时间码单调推进 **00:00.00 → 00:13.17**、播放键全程 `⏸`、播放头 left 140px→954px;暂停后读数 **「00:14.02 / 03:13.03」**(=422 帧@30fps),`▶`。走带≈实时(暂停点击约在播放点击后 14.4s 墙钟,彼时时间码 00:14.02;最后一次采样 t+13.87s 为 00:13.17)。【来源:r13-play-log.json】
  - **⑦ OffthreadVideo 在同源 iframe 内真实渲染**:Remotion `<Player>` 预览态把 OffthreadVideo 渲染为原生 `<video>`(不走 canvas 抽帧,页面 `canvas` 恒 0 属正常):播放前 `src=http://127.0.0.1:52772/media/s01.mp4#t=0,10`、readyState 4、1344×768、duration 10.13、`error` null、在 `.preview-stage` 内 rect [448,70,898,505];暂停后 `src=…/s08.mp4#t=0,9`(第 2 镜,时间线 10s 起)、readyState 4、currentTime 4.07(=14.07−10)、`error` null。取流:媒体请求 206 ×2(s01 5,204,624B;s08 4,864,489B);服务日志 13:16:58.986 `s01 range=4751360-`、13:17:09.023 `s08 range=0-`(播放起 10s 后=换镜点)。画面:预览台截图 5 张(+1.78/4.33/6.88/9.44s)相邻变化像素比 13.5%/21.0%/29.0%/40.4%,肉眼可见画面推进(全景→推近→特写),**无黑屏、无报错**;开层时视频区像素 100% 非黑(均 RGB 90.6)。整页截图 `r13-probe1-open-guest.png`:预览画面、走带条「⏮ ▶ 00:00.00 / 03:13.03 ☑Loop 1920×1080 · 30fps」、素材 19 行、时间线 Captions 64 + Shots 19(sb-001 10.0s/002 9.0s/003 12.0s…)。【来源:r13-wbdetail-probe1-open.json;r13-play-log.json;r13-play-sheet.png】
  - 未覆盖:音频(本章 `chapterAudio=[]`,32 个共享 AUDIO 标签均为静音占位,无音频片段可播);HEVC 4K 源片未用作代用素材(Chromium 可解性不确定,选了 H.264)。
  - **探针态读数不冲抵产品路径的「未量」**:素材是代用件、上下文是代暂存件;它证明的是「上下文送到、URL 可取流时,页面载入/播放/OffthreadVideo 渲染这一段在装机同源 iframe 内都通」。

### 12.5 E. AC13⑦ 点验项 1「iframe 载入会不会闪全屏『正在加载 ComfyUI 界面』遮罩」—— **未过(会闪;四次开实证)**

| 开次 | 点击 | 宿主 DOM 无间隔轮询命中窗 | 轮询次数/命中 | 逐帧(`Page.startScreencast`) |
| --- | --- | --- | --- | --- |
| 开#1 | 13:03:58.373 | t+90→+154ms(**64ms**) | 197910/390 | idx 11–15(+128→+162ms,连续 5 帧)整面遮罩文字可见;idx 16(+171)已是页面、遮罩淡出叠其上 |
| 重开#2 | 13:10:20.129 | t+96→+136(**40ms**) | 30981/8 | idx 10(+123)整面遮罩、idx 12(+158)遮罩文字叠在页面上 |
| 探针开#1 | 13:15:37.614 | t+89→+115(**26ms**) | 186016/132 | idx 9(+109)整面遮罩、idx 11(+124)转圈+「正在加载 ComfyUI 界面… / 连接引擎冷启动约 20-30 秒,界面就绪后自动进入」 |
| 探针开#2 | 13:19:51.415 | t+87→+103(**16ms**) | 183985/60 | idx 10(+113)遮罩文字可见 |

- 成因同 §9.2/§11.3,本包未改:`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx:229`(工作区有他会话未提交改动)`node.addEventListener("did-start-loading", () => setWebviewLoading(true));`,文案在 `:768`;同源 iframe 导航同样触发,`did-stop-loading` 后根节点探针就绪即撤(:230-249)。承载面不受影响(timeOrigin/epoch 恒定,见 12.8)。【来源:r13-open{1,2}-log.json;r13-probe{1,2}-log.json;r13-open1-mask-sheet.png;r13-mask-sheet-3opens.png】

### 12.6 F. toast 可见性 —— **过**(按第四轮建议改判「层级 + 截图像素」,不用 elementFromPoint)

- **guest 自绘条**(导出点击后,13:08:59.245→13:09:02.746,3.5s):`DIV[data-my-feedback-kind="error"]` rect 1619,1000 285×35、fixed、直挂 BODY、**z-index 100000**(层 `.ov-mask` 99998)、`pointer-events:none`、12px、色 rgb(242,193,198)。截图像素(3840×2100,对点击前基线):变化像素(>24)**10051,其中 9507(94.6%)落在条矩形内**,±30px 环带 544,别处 0;矩形内文字色像素 2985 vs 基线 0;裁片肉眼可读。观察:条压在「导出成片」按钮上。【来源:r13-export1-log.json;r13-export1-toast-crop-x2.png】
- **宿主 sonner error toast**(重开#2,并发专项观察器):`LI[data-sonner-toast][data-type=error]` rect 782,20 **356×151**(顶部正中)、absolute、opacity 1、色 rgb(255,158,161)/底 rgb(45,6,7)、13px/19.5px、scrollH=clientH=149(元素自身无裁切);容器 `OL[data-sonner-toaster]` fixed、**z-index 999999999**;`webview` rect [0,0,1920,1050]、static、z auto。全分辨率宿主截图(+1200ms)**六行完整可见,含完整路径**;对 toast 消失后基线做像素差:变化 26248,**25859(98.5%)在矩形内**,文字行 css y 41–151 全部画出;逐帧(开#1 idx 420→760,+4.2s→+7.6s)同样六行可见,t+10s 检查点已无(寿命≈4s)。【来源:r13-open2-hosttoast-log.json;r13-open2-hosttoast-3-1200ms-3.png;r13-open2-hosttoast-crop.png;r13-open1-frame580-toastcrop.png】
- 如实更正(本役中途判断):曾据「顶部带」裁片判宿主 toast「下半被层盖住」——复核发现是裁片只取到 css y<80(矩形到 y=171),**属裁片过短的误判,撤回**;宿主 toast 实为完整可见。
- 观察(不下结论):宿主 toast 是裸 IPC 错误串,不是面向用户的可读文案;guest 超时条「(宿主未消费 workbench-open?)」在本失败形态下与实情不符(见 12.2)。

### 12.7 G. 导出实弹 —— **未过**(产品路径仍断在第一跳;前置门本体经探针 C 复读=可读拒、逐字同前)

- **产品路径**(开#1 空态层内):13:08:44.198 真实鼠标点壳栏「导出成片」(`BUTTON.ov-wb-export` 74×30 命中)→ 页面无工程不回 SAVE → **t+15.0s guest 自绘条「工作台未响应导出存盘请求(没有可导出的工程?)」**;46s 窗内 sidecar 上下文恒 404、`exportStatus` 恒 null(点击前+16/30/44s 四点)、动作队列恒 `items: []`、sidecar 日志无 `POST /comfy/bridge/workbench/project`、diagnostics 无 workbench-export 派发(本实例只有 4 条 workbench-open)。**链未达前置门**;与 §11.6 同形——「链通到前置门,断点=数据面」本轮**不成立**。【来源:r13-export1-log.json;sidecar 日志全量分类;diagnostics】
- **探针 C**(验收员直调同一 IPC,非产品路径;13:21:01):发前只读核数据前置——chapter-001 存盘工程 19 条 storyboardVideo clip **0/19** 带 remotionJobId/remotionEvidenceSha256/remotionInputHash/outputVersion(evidence 键仅 sourceFingerprint/storyboardId/subtitleAuthority);宿主运行时 `window.electronAPI.comfyWorkbench={bridgeAction}` 在;回执 122ms 逐字:**`{"ok":false,"message":"前置清单 1/2 项未满足: ① 本章工程已存盘且可编译、全镜 current slot 身份一致(当前章节镜头不是 Remotion current StoryboardShot: video-use-sb-chapter-001-001-0)"}`**;sidecar `exportStatus` 随后 `{"state":"precheck-failed","progress":0,"message":同上}`。与 §9.4/§11.6 逐字相同(前置门本体未变)。【来源:r13-probe-c-log.json】
- **数据面零变化 / 无新 ChapterVideo job**:`store/editing.json` sha16 `bde91ef67440f800` 发车前=导出前=探针 C 后=收摊后(size 315357B;应用 13:01:57 进项目时原样重写一次,mtime 变、内容同);chapter-001 rev 27、chapter-002 rev 2;`remotion/jobs` 44=44 且无新文件;`outputs/shots/chapter-001` 0 文件=0;`exports/chapter-001` 两件(792,002,445B + .srt 4356B)未动;`bridge-inbox/workbench` 恒不存在;sidecar 日志 `POST …/workbench/project` 0 次。【来源:r13-store-{pre-launch,pre-export,post-probe-c,post-quit}.json】
- **原有成片记录子项**:同 §9/§11(未动)。

### 12.8 H. AC-P4 ①② 与 AC13 ①–⑥ 复确认 —— 过

- **AC-P4① 全程不进 Studio —— 过**:app7.log 57 行读全(DevTools listening;13:02:27 两条 mojo `blink.mojom.WidgetHost` rejected;其余为四条 ENOENT 处理器栈)——`Studio addJob`/`ensureSession`/`chapter-video` **0 命中**;diagnostics-2026-12-01.jsonl 170→178 行,本实例 22 行读全,`Studio addJob`/`ensureSession`/`chapter-video`/`remotion-studio`/`openStageWorkflow`/`openShotVideo`/`Renderer process gone` **各 0 命中**(全文件 Studio addJob/ensureSession 亦 0);LISTEN 多次快照:主进程 17596+9777(+工作台媒体桥 50069)、sidecar 17595/17600、引擎 17001,**无 Studio 代理口**;sidecar 日志 2328 行全量分类无 Traceback/500/502/503。【来源:app7.log;diagnostics;lsof;r13-sidecar-final.log】
- **AC-P4② 不离开 ComfyUI —— 过**:`performance.timeOrigin` 七点实读(13:03:12/13:03:22 基线/13:10:14 关后/13:21:21 层开态/13:21:27 拖后/13:21:28/13:22:11 关后)恒 **1796101347290.7**;宿主视图文本恒「音频参考驱动 5 分镜视频生成 · 4/6 · 缺:分配角色音色」;宿主 webview 元素 epoch 标记 `r13-1796101438265` 开前/四次开态/拖后/四次关后恒在。【来源:canvas-r13-*.json;readHost】
- **AC13①未重载 —— 过**(timeOrigin+epoch 同上);**②工作流同一份 —— 过**(serialize sha16 `26b311735c499434`、raw=stripped、84728B 在 base/closed1/probe2-open/probe2-drag/closed-final 五点相等;8 节点 id/key/pos/size/ep 逐一与基线相等);**③视口 —— 过**(ds {0.273,19,207} 五点相等);**④无另开/切换/重载 —— 过**(`openStageWorkflow`/`openShotVideo` 0 命中;serialize 恒定;引擎 `user/default/workflows` 面 0 条零差);**⑤打开零写入 —— 过(语义面)**:snap-before(13:03:52)vs snap-after(13:22:12),12 面 40308→40305 条,窗=四次开→导出点击→探针 C→探针 D(代暂存)→播放→拖动→四次关→调试键移除:**11 面零新增零修改零删除**(ipma.store 39162、ipma.remotion 523、引擎六面、bridge-inbox、App remotion-studio、Session Storage、IndexedDB);webview Local Storage 文件级 12 条差=leveldb 压实轮换(3 改/3 增/6 删),**键级 25→24,少的正是本役移除的调试键**,无工作台面板键、无 `shotcraft-workbench-project-v1`(探针态未拖分隔条、未切语言);**⑥挂机探针 —— 过**:层连续开着 13:03:58→13:10:13(6m15s)、13:15:37→13:19:50(4m13s,含播放)、13:19:51→13:22:10(2m19s),其间 13:21:27 真实鼠标拖动一次(8 步,(1765,640)→(1821,672),落点 `DIV.inspector` 空白处,避开片段/分隔条/预览台);拖后 timeOrigin/epoch/serialize/ds 全同、加载遮罩 false、页面 undo 仍禁用(未产生编辑)、guest 未被重建。播放子项产品路径未量(12.4)。【来源:canvas-r11→r13-*.json;r13-snap-{before,after}.json;r13-ls-keys-open-probe2.json;r13-drag-probe2.out】

### 12.9 I. 收摊 —— 过

- 调试键:13:21:59.431 读现值 `manying.workbench.debugOpen="1"`(键 25)记档 → `removeItem` → 13:21:59.654 回读 null(键 **24**);`keysRemoved=["manying.workbench.debugOpen"]`、`keysAdded=[]`。【来源:r13-debugkey-{pre,removed,post}.json】
- 层:13:22:10.292 真实鼠标 ✕ 关层(无脏数据追问条),iframeCount=0。
- 自起代用素材服务:PID 74975(口 52772)SIGTERM → 退出,口 0 listener;访问日志全程 7 行。【来源:r13-probe-media-server.log】
- 实例:13:22:26.221 `SIGTERM 43378` → 13:22:27.028 退出(+807ms);应用自身日志「sidecar image-gen 退出 code=null signal=SIGTERM」;sidecar 日志「收到退出信号,收摊:放端口 → 停引擎 → 释放锁」「shutdown complete」「[exit] code=null signal=SIGTERM」;实例树 9 个 PID 全收;**9777/17001/17595/17596/17600/50069/52772 全 0 listener**;漫影/引擎/sidecar 进程 0;Singleton 锁无;fanqie Chrome(51242)与 hermes python 未动。【来源:r13-quit.out;lsof;ps;diagnostics;sidecar 日志】
- 收尾 `store_snapshot_guard.py audit`:「登记 12404 | 盘上 12404 | 缺失 0 | 未登记 0 | 结论: 一致」(对照 110748-p6-r3;应用未在驾)。本轮存盘零内容变化(editing sha 恒 `bde91ef67440f800`),未另拷新快照。【来源:r13-guard-audit-post.log】
- 遗留:`/tmp/p6-ac/r13-*` 读数件留档;调试键已移除(下次实例节点按钮按装机默认回到「本机暂未开放」,C23 口径)。

### 12.10 旁证观察(不在清单内;如实记,未定谳)

- **sidecar 收到外来请求(非本役)**:sidecar 日志 L1075–L1128(夹在重开#2 的 ack[L1025,13:10:22]与本役代暂存[L1606–1607,13:15:23]之间)——`POST /comfy/bridge/actions → 403` ×18,外加把 JSON 当请求行发出的畸形请求 18 条(载荷 `{"kind":"workbench-open","originProjectId":"proj-01","originEpisodeId":"chapter-001"}` → 400 ×14 / 501 ×4)。`proj-01` 是 `workbench-loader.test.mjs` 的测试样例号,但该测试用 stub 桥、不发真网络请求;来源未定谳。影响面核过:全部被拒,动作 id 仍连续(itemId 1–4),各次队列实读 `items: []`,不影响本役读数。【来源:r13-sidecar-final.log;grep】
- 同 §11.8:`POST /comfy/bridge/reference → 400` ×47(画布装载期);启动与退出时 TTS `/health` `fetch failed` 各 ×2(127.0.0.1:17593)。
- diagnostics 对 open 失败**无错误行**(只有派发行);失败只在主进程 stderr(app7.log)与宿主 toast 两处——按铁律 10 查这类问题要读主进程 stdout/stderr,不是 diagnostics。

### 12.11 第五轮汇总与修复面清单(供修复役,均超出验收役权限)

- **两处修复(26f95fc76)复核**:
  - ⑤ 素材白名单接线 —— **生效**:asar 内调用在案;主进程已走到逐条登记(栈实读 `attachWorkbenchMediaSession → register → assertServableFile`),探针态 19 条白名单前向 0 处不可译。
  - ⑥ 就绪握手 —— **生效**(探针态两次重开实证:上下文 t+100/t+96ms 先到,挂起,页面 ready 后投递,页面 83 clips 载入)。产品路径因下一断点未被触达。
- **AC13/AC-P2(七条)**:**①②③④⑤⑥ 过(6 条)**——⑥ 的播放子项产品路径未量(探针态量得);**⑦ 未过**——点验项 1 会闪(四次开 16–64ms,帧级实证),OffthreadVideo 产品路径未量(探针态量得)。
- **AC-P4(四条)**:**①② 过(2 条)**;**③ 未过**(产品路径断在 open=页面空态,导出断第一跳);**④ 记档**(数据面不全绿:0/19 证据字段;前置门本体经探针 C 可读拒、不入队、不落盘,逐字同前两轮)。
- **断点精确定位**:`apps/frontend/electron/main/main-workbench-chapter.ts:271` → `:222 session.register` → `media-bridge-session.ts:61 assertServableFile` → **`:29 fs.statSync` 抛 ENOENT**(首条 `sb-chapter-001-001/current.mp4`;两章存盘工程 19/19 条素材路径盘上全无)→ `:272` 暂存不达 → sidecar 404 → loader 15s 超时。
- 修复面:
  - **A(新,代码+设计)** 缺失素材的可读处置:§9.7 B/§11.9 A 两次点名的「素材文件不在盘上时的可读拒需设计」仍未落。至少要做到:登记前先核白名单路径存在性,缺文件即以可读文案拒(点名缺失文件与条数),且不留副作用——现在 `listen()` 已执行、空会话已建(口 50069 开到 App 退出,每次失败再添一个空会话);loader/页面要能把这条可读拒因呈现出来,而不是 15s 后的「宿主未消费 workbench-open?」。走「缺素材降级开(占位)」还是「fail-closed 可读拒」是设计裁定,验收役不替定。
  - **B(承 §8.6 B/§9.7 F/§11.9 F,数据面)** 两章存盘工程的 video clip 全部指向已清空的 Remotion slot 输出(11-28 16:48 起盘上 0 文件):要么按现行契约重出逐镜 slot/证据(不得手写数据),要么由产品管线用仍在的 4K H3 源片(`workflow-images/chapter-001/videos-4k/s01–s19-h3-4k.mp4`,HEVC)重建工程。数据面不恢复,A 修好后产品路径仍开不了。
  - **C(承 §11.9 C,未修)** `apps/workbench-shotcraft/src/bridge.ts:59` 前向失败仍是监听器内无 catch 的 throw(本轮未触发)。
  - **D(承 §9.7 D/§11.9 D,未修)** 宿主加载遮罩闪(`ComfyCanvasStudio.tsx:229`,他会话在途件)。
  - **E(新,可观测性)** diagnostics 对 workbench-open 失败无错误行;宿主 toast 是裸 IPC 错误串;guest 超时文案「(宿主未消费 workbench-open?)」在「宿主已消费但失败」时误导。
  - **F(方法面)** 离线推演只覆盖到 `forwardProject`,漏了媒体桥登记这一层 fail-closed;建议离线推演直接跑完整 `handleWorkbenchOpen`(存盘副本作 dataRoot + 临时 MediaBridgeServer),否则装机仍是第一道能看见它的门。
  - **G(已修,本轮复核通过)** preload 别名、媒体桥装配、loader BRIDGE_URL 前缀、toast top 模式、素材白名单接线、就绪握手。
  - **已清** 第三轮遗留调试键 `manying.workbench.debugOpen` 已移除(12.9)。

---

## 13. 第六轮·终验(1201 23:31–23:58,六修包 asar 353478db…;§1–§12 一字不动,本节为追加)

> 新包=`/Applications/漫影工作室.app/Contents/Resources/app.asar` 12-01 **21:00**,286,465,513B,sha256 前 16 位 **353478db5b366d5c**,含 95ccce34a+5436099fa(U-P6-2 α 队列核输出存在)、d5d8bf933(U-P6-1(a) 呈现层)、ebc517c08(章共享音频接线)、49d5e9dc0(P0 修订:open 结果经暂存回并对号 openId)叠在前六修之上。读数员=第六轮验收役(独立会话);章=**chapter-001**;驱动=CDP 9777 仓内配方自起,用完按 PID 优雅退出。读数件均在 `/tmp/p6-ac/`(本役前缀 `r14-`/`canvas-r14-`/`app8.log`/逐帧目录 `r14-frames-open{1,2}/`)。token 只报前 8 位 `e6b1d72a…`(36 位)。本节未作 git 提交、未删任何文件、未写 IP/MA、未手拷文件进引擎家。
>
> **结论先行:数据面没重建,产品路径仍不出片;但本轮要验的四件事里三件应验。** ① 工作台**未带工程**(数据面 19 镜 slot 输出仍 0/19,按任务书:数据面重建员 19 镜渲染 `succeeded:0`,零入队);② 「素材缺失可读拒」**生效且进了页面空态**(22 行清单逐字可读,两次打开一致);③ 导出**未过**——产品路径仍断在第一跳(页面无工程),前置门本体经探针 C 实读=可读拒、逐字同前三轮,**判属=数据面**;④ AC13 **①②③④⑤⑥ 过、⑦ 未过(遮罩会闪)**,⑥ 播放/⑦ OffthreadVideo 产品路径未量、探针态量得。章共享音频接线:产品路径不可观测(拒答暂存 `chapterAudio=[]`),代码面在、探针态素材面板 5 条音频行可见。

### 13.0 发车前核对与实例

- 端口与进程(23:31):9777/17001/17595/17596/17600 全 0 listener;无漫影/引擎/sidecar 进程;`Chrome for Testing`(PID 51242,9222,fanqie-publisher)**全程未动**(另见 23:30 起 Playwright 自带的两条 Chrome for Testing 13534/13558,非本役、未动,收摊时已不在);环境变量 `REMOTE_DEBUGGING*` 缺席。【来源:lsof;ps;启动脚本自检】
- **装机包语义特征(asar 字节搜索)**:`publishWorkbenchOpenFailure`×2、`assertWorkbenchMediaPresent`×3、`readWorkbenchChapterAudio`×2、`pruneMissingChapterAudio`×2、`mapChapterAudioBindings`×3、`buildWorkbenchMediaWhitelist`×5、`normalizeOpenId`×2、`openFailed`×3、`createRemotionQueueOutputExistsProbe`×2、`outputExists`×3、`asOutputMissingStale`×5、`new MediaBridgeServer`×5、`comfyWorkbench`×4;asar 内 `async function handleWorkbenchOpen(…)` 全文实读与仓库 `apps/frontend/electron/main/main-workbench-chapter.ts:397-455` 逐句相同(:423 先 `readWorkbenchChapterAudio` → :426 `assertWorkbenchMediaPresent(buildWorkbenchMediaWhitelist(chapterProject, []))` → 缺件即 `publish` 拒答并 `return {ok:false}`);渲染层消费腿 `item.kind === "workbench-open" || … "workbench-save" || … "workbench-export"` ×1、`if (reply?.message) toast.info(reply.message)` ×1、`did-start-loading` ×1。最后一笔代码提交 20:54:53,早于包 21:00——**终验对象正确**。【来源:python asar 字节搜索】
- **包内节点文件=仓库工作区(cmp IDENTICAL)**:`workbench-loader.js` 38055B sha16 `16c1fa66ff7d29ca`(`deliverContextWhenReady`×2、`deliverOpenFailedWhenReady`×3、`BRIDGE_URL}/comfy/bridge/workbench`×3、`OPEN_FAILED`×2);`ui-feedback.js` 5567B `f9e82c7f04c69aed`;`bridge-action.js` `41c7ffa0eeed618d`;页面产物 `index.html` 引 `assets/index-oZLToRu2.mjs`(593926B sha16 `7cc269e531d456fa`,`empty-failure`×1、`open-failed`×1,=仓库)+ `index-BiHxIYHk.css`。【来源:shasum/cmp/grep -c】
- **在服位发车前已是新版**(与前三轮不同:数据面重建员 23:19–23:27 的实例已触发同步):引擎家 `custom_nodes/my-nodes/web/` 73 件=包内 69+运行位保留旧产物 4 件,包内 69 件逐件 cmp IDENTICAL;无 `.my-nodes.*` 残留;引擎 HTTP 腿(本实例起后实读)`GET /extensions/my-nodes/workbench-loader.js` → 200,Content-Length 38055,sha 同包内;`workbench/index.html` → 200 引 oZLToRu2;`assets/index-oZLToRu2.mjs` → 200,593926B sha 同包内。【来源:find/cmp;curl -D】
- 存盘三道锁:外接盘在位;发车前 `audit` 对照数据面重建员的快照 `20261201-232347-c001-rebuild-postlaunch` →「登记 12404 | 盘上 12404 | 缺失 0 | 未登记 0 | 一致」(现有快照即当前态映像,沿 §11.0/§12.0 先例**未另拷新快照替换**);`store/editing.json`(sha16 `bde91ef67440f800`,315357B,mtime 23:22:04)只读复制到 `/tmp/p6-ac/r14-backup-editing-pre-launch.json` 作行外安全副本。【来源:r14-guard-audit-pre.log;r14-store-pre-launch.json】
- **发车前数据面实读(23:35:21)**:chapter-001 存盘工程 rev 27=83 clips(19 storyboardVideo+64 text),19 条 video clip 的 `source.evidence` **0/19** 带 remotionJobId/remotionEvidenceSha256/remotionInputHash/outputVersion(键仅 sourceFingerprint/storyboardId/subtitleAuthority);`remotion/outputs/shots/chapter-001/sb-chapter-001-001…019/current.mp4` `test -s` **0/19**(19 个 slot 目录空,mtime 11-28 16:48);`remotion/jobs` 44 件(chapter-001 `current.json` 仍 `chapter:c75dfbed…` succeeded 10-31;19 个 shot job `succeeded` 10-31 08:33/08:34);`remotion/evidence/shots/chapter-001/*/current.json` 19 件在(10-31,1357B);`remotion/evidence/chapters/chapter-001/current.json` 在(10-31 09:48,1562B);`bridge-inbox/workbench` 不存在。【来源:r14-store-pre-launch.json;test -s;ls】
- 实例:pid=**20624**,23:36:24.907 起,仅 `--remote-debugging-port=9777`,stdout/stderr → `/tmp/p6-ac/app8.log`(全程 18 行,读全,见 13.8/13.10)。进画布=宿主真实鼠标:项目卡「道劫」(23:37:59.447,命中 `DIV.dashboard-project-card`;前两次按文本上溯/估坐标分别落在滚动容器中心与 hero 芯片,未生效,如实记)→「进入工作流」(BUTTON 119×32@1464,138,命中测试过)→ 引擎 PID 21655@17001、sidecar PID 20702@17595/17600、主进程 17596+9777 → guest 目标 23:38:51 出现。日志位(本役实测,供后续):`/Users/zhengbingjin/Project/IP/漫影工作室/logs/sidecars/image-gen-20261201-233629.log`、`…/logs/diagnostics/diagnostics-2026-12-01.jsonl`、引擎 `…/comfyui/logs/engine.log`。【来源:launch8.txt;r14-clickxy/r14-hostbtn 输出;lsof】
- **基线前的一次 guest 重载(量测窗外,如实记)**:进入「MY 工作流」后宿主停在「单镜生产总览」子视图(guest webview 在但 0×0);本役点「返回节点图」(23:43:15,命中 BUTTON 37,77 108×28)后 **guest 整页重载一次**:`performance.timeOrigin` 1796139531839.8(23:38:51)→ **1796139808308.5**(23:43:28.3),同刻 app8.log 三条 `mojo … blink.mojom.WidgetHost rejected`(23:43:28.367),引擎日志 `[MY开单] mode=named-temp-refreshed name=分镜工作流.json ts=15:43:30.415Z` → `kept-modified 15:43:32.472Z`,宿主 diagnostics 23:43:27 重跑一轮资产批量匹配。成因未定谳(视图切换重建 webview 还是探针,未追);发生在**基线之前**,不计入 AC13 量测窗。【来源:canvas-r14-base2.json vs canvas-r14-base.json;app8.log;engine.log;diagnostics】
- 画布基线前的两项处置(均在量测窗之前,沿第一轮 §4.3/4.4 配方):①视图适配——重载后 `canvas.ds` 回到 scale 1/offset [0,0],节点 6(后期制作)在屏外,本役用 ComfyUI 自带 `app.canvas.fitViewToSelectionAnimated(null,{animate:false})` 适配一次 → ds {scale 0.2553191489361702, offset [900,1071]},「打开工作台」按钮 rect [1482,432,22,7];②C23 调试键——guest localStorage 置 `manying.workbench.debugOpen="1`(键 24→25)后经 `window.__myStagePatch` 给节点 6 载荷加临时标记 `_r14marker` 强制一次 `renderDomBody`,再以原对象回写(标记即删:`markerLeft:false`、`sameRef:true`),按钮翻为 `disabled:false`/title「在画布内打开本章后期制作工作台」;节点 6 尺寸 760×630→760×474(可用性说明行随渲染同步,serialize sha16 7f537777…→8a4a1dea…,同 §5.②注,窗前发生)。【来源:r14-fitview.mjs/r14-debugopen.json】
- 画布基线(23:45:40.030):7×MyStage+1×MarkdownNote,七节点 `myOriginEpisodeId=chapter-001`、`myOriginProjectId=49dce4c1…`;`performance.timeOrigin=1796139808308.5`;serialize sha16 `8a4a1dea2fec44a0`(raw=stripped,84840B);ds {0.2553, 900, 1071};localStorage 键 25(含调试键);LISTEN:主进程 17596+9777、sidecar 17595/17600、引擎 17001(另见非本役 hermes python 43487@55343)。【来源:canvas-r14-base.json;r14-listen-before-open.txt】

### 13.1 A. 节点包同步与 guest 实际加载字节 —— 过

- 在服位与引擎 HTTP 腿见 13.0(发车前即新版,包内 69 件逐件相同)。
- guest 实际加载:两次打开的 guest 网络面无扩展脚本 404;打开#1 请求全部落 `127.0.0.1:17595`(sidecar),引擎 origin(17001)上 `/comfy/bridge/*` **0 次**;`r14-http-workbench-loader.js`(引擎腿取回)sha16 `16c1fa66ff7d29ca`=包内。【来源:r14-open{1,2}-log.json network-summary;curl】
- 日志面同 §11.1:同步成功不打日志;sidecar 日志全程无「my-nodes 补同步失败」。

### 13.2 B. 工作台打开(产品路径) —— **未带工程**(可读拒生效;数据面仍 0/19)

**开#1**(点击 23:46:34.298,真实鼠标 22×7px@25.5% 缩放命中 `BUTTON.ms-btn`):
- guest 网络(实捕):`POST 127.0.0.1:17595/comfy/bridge/actions` 200 ×1 → `GET …/comfy/bridge/workbench` **404 ×6**(34.315→37.0,≈600ms 间隔)→ **200 ×1**(38.0);引擎 origin 0 次。sidecar 日志按行序:L947 `OPTIONS actions` 204 → L948 `POST actions` 200 → L949 `OPTIONS workbench` 204 → L950–956 `GET workbench` 404 ×6 → L961 `GET actions?cursor=0` 200(宿主取走动作)→ **L962 `POST /comfy/bridge/workbench/context` 200**(宿主发布拒答暂存)→ L963 `POST actions/ack` 200 → **L965 `GET workbench` 200**(loader 取到本次 openId 的暂存,停轮询)。【来源:r14-open1-log.json;sidecar 日志】
- 宿主:diagnostics L288 `comfyAction.dispatch {itemId:1, kind:"workbench-open", originEpisodeId:"chapter-001"}` @15:46:37.470Z;宿主 sonner **info toast**(ComfyCanvasStudio.tsx:337 `toast.info(reply.message)`)@15:46:37.518Z,原文 **22 行/830 字**(逐字见 13.5;宿主逐帧 +3.9s 可见蓝底顶部正中,`r14-open1-frame380-x2.png`);「工作台上下文已就绪」toast 未出现(按设计:拒答)。**主进程日志零新增**(app8.log 恒 18 行——拒答是正常返回,不是异常);**无媒体桥 LISTEN 口**(全程 LISTEN 仅 17596+9777/17595+17600/17001;对照 §12.2 失败后口 50069 挂到退出——本轮拒在 `attachWorkbenchMediaSession` 之前,不留空会话)。【来源:diagnostics;r14-open1-log.json host-toast;app8.log;lsof】
- 上下文暂存(sidecar,经 guest 自己的 bridgeFetch 实读,23:48):`GET /comfy/bridge/workbench` → **200**,体 keys 9:`originProjectId/originEpisodeId/baseRevision/chapterProject/mediaUrls/chapterAudio/updatedAt/openId/openFailed`;`openId="wb-open-mx4vdley-1"`;`openFailed.message` 830 字/22 行,**与宿主 toast、页面 `pre` 文本三者逐字相同**;`mediaUrls=[]`(0)、`chapterAudio=[]`(0)、`baseRevision=0`(拒答暂存的占位值,`publishWorkbenchOpenFailure` 形态)、`chapterProject` 83 clips(19+64)rev 27;`exportStatus=null`;动作队列 `items: []`。【来源:r14-bridge-open1.json】
- 页面:iframe +324ms complete → 默认空态(bodyTextLen 214)→ **+3.9s 观察点已呈现 22 行拒答清单**(15:46:38.116Z 首次观察到 bodyTextLen 932;guest 自绘条 +3.65s 已出),到 t+26s 各检查点(1.5/5/10/16/25s)稳定:**hasTimeline=0、clip=0、`.btn-play` 无、媒体元素 0**;guest 未捕获异常 **0 次**(Runtime.exceptionThrown 0——前向翻译在产品路径没被触达);guest 自绘条 +4.6s「工作台未能打开:原因见工作台内说明」(`DIV[data-my-feedback-kind]` 225×35@1679,1000,fixed 直挂 BODY,z-index 100000,层 `.ov-mask` 99998;裁片 `r14-open1-toast-clip-1.png`)。【来源:r14-open1-log.json;r14-open1-reject-guest.png】
- **判定:页面不带工程**——时间线 0、片段 0;上下文 `mediaUrls` 0、`chapterAudio` 0(拒答暂存恒空)。断点不再是接线:是产品按设计对「素材盘上缺失」fail-closed 可读拒,拒因=数据面(19 条 slot 输出 0/19)。

**重开#2**(关层后真实鼠标再点,点击 23:51:33.830):
- `GET …/workbench` → **200 ×8**:前 7 次(33.838→37.462)回的是**开#1 的旧拒答暂存**(openId `wb-open-mx4vdley-1`),loader 按 `stash.openId === openId` 跳过继续轮;第 8 次(23:51:38.065)回新暂存 → 投递。sidecar 同序:`POST actions` 200 → `GET workbench` 200 ×7 → `POST workbench/context` 200 → `POST actions/ack` 200 → `GET workbench` 200;diagnostics L289 dispatch itemId:2 @15:51:37.471Z;宿主 info toast @15:51:37.533Z(22 行/830 字,逐字同开#1);guest 自绘条 @15:51:38.080;页面 bodyTextLen 214→932(+4.5s)稳定到 t+26s,异常 0。暂存实读:`openId="wb-open-mx4vk0jk-2"`(≠开#1),message 逐字同。【来源:r14-open2-log.json;r14-bridge-open2.json;r14-rejectdetail-open2.json】
- **openId 对号机制(49d5e9dc0 P0)实证成立**:紧接重开时旧拒答已在暂存,loader 首轮即 200 但不误读,直到本次 openId 的结果到达才投递。第四轮 §11.2「重开读到旧上下文」与第五轮 §12.2「旧拒答被首轮误读」两个形态均不再现。

### 13.3 C. AC13 七条读数(prd.md:144-151 口径;量测窗=23:45:41 基线 → 23:57:45 收窗)

- **① 页面未重载 —— 过**:`performance.timeOrigin` 五点实读(23:45:40 基线 / 23:51:13 开态拖后 / 23:51:23 关后 / 23:57:08 关后 / 23:57:44 收窗)恒 **1796139808308.5**;宿主 webview 元素 epoch 标记 `r14-1796139994187`(23:46:34 打前置)开态/拖后/两次关后/收窗恒在;`document.querySelectorAll('webview').length===1` 恒定。【来源:canvas-r14-{base,open1-drag,closed1,closed2,closed-final}.json】
- **② 工作流同一份 —— 过**:serialize sha16 **8a4a1dea2fec44a0**(raw=stripped,84840B)五点相等;8 节点 id/key/pos/size/ep/proj/`_` 标记逐一与基线相等。【同上】
- **③ 视口 canvas.ds 不变 —— 过**:ds {scale 0.2553191489361702, offset [900,1071]} 五点相等。【同上】
- **④ 全程无「另开画布/切换工作流/重载页面」—— 过(量测窗内)**:引擎日志 `[MY开单]`(宿主 openStageWorkflow 的真迹)末两条 15:43:30.415Z/15:43:32.472Z 都在基线之前,**基线之后 0 条**;serialize 恒定;引擎 `user/default/workflows` 面 0 条零差。如实更正:diagnostics 对该动作**不记名**(本实例全程 `openStageWorkflow` 0 命中,但引擎日志里它跑了 4 次)——前几轮拿 diagnostics 0 命中当 ④ 证据不充分,本条以引擎日志为准。【来源:engine.log grep;snap 对比】
- **⑤ 打开工作台零文件写入 —— 过(语义面)**:snap-before(23:45:41)vs snap-after(23:57:45),12 面 40311→40308 条,窗=两开→导出点击→拖动→探针态(代发上下文+播放)→两关→探针 C→调试键移除:**10 面零新增零修改零删除**(ipma.remotion 523、引擎六面含 bridge-inbox 0、App remotion-studio 2、Session Storage 10、IndexedDB 71);`ipma.store`(39163)仅 `.storage-write-lock.json` mtime 变(size 恒 64,存盘写互斥锁常规节拍),内容文件零差;webview Local Storage 文件级 3 增/6 删/3 改=leveldb 压实轮换,**键级 25→24,少的正是本役移除的调试键**,无新增键、无工作台面板键、无 `shotcraft-workbench-project-v1`(探针态未拖分隔条、未切语言)。【来源:r14-snap-{before,after}.json diff;r14-ls-keys-{base,after}.json】
- **⑥ 挂机探针不触发 —— 过**:层连续开 23:46:34→23:51:21(**4 分 47 秒**)、23:51:33→23:57:06(**5 分 33 秒**),合计 10 分 19 秒;其间 23:51:10 真实鼠标拖动一次(8 步,(1500,760)→(1556,792),iframe 内命中 `DIV.empty-state` 空白处)、23:54:43–23:54:57 探针态播放一次(13.4);拖后与播后 timeOrigin/epoch 标记/serialize/ds 全同、宿主加载遮罩 false、guest 未被重建。**「一次播放」子项:产品路径未量**(页面空态 clip=0、无播放键),探针态量得(13.4)。【来源:r14-drag2 输出;canvas-r14-open1-drag.json】
- **⑦ 点验项 1「iframe 载入会不会闪全屏『正在加载 ComfyUI 界面』遮罩」—— 未过(会闪;两次开帧级实证)**:

| 开次 | 点击 | 宿主 DOM 无间隔轮询命中窗 | 轮询次数/命中 | 逐帧(`Page.startScreencast`) |
| --- | --- | --- | --- | --- |
| 开#1 | 23:46:34.298 | t+93→+159ms(**66ms**) | 177721/365 | idx 8–9(+95/+117)层开仅压暗背板;idx 10(+120)遮罩文字浮出;**idx 11–14(+133→+162,连续 4 帧)整面遮罩可见**(转圈+「正在加载 ComfyUI 界面…」+「连接引擎冷启动约 20-30 秒,界面就绪后自动进入」);idx 15–16(+177/+185)遮罩文字叠在页面上淡出 |
| 重开#2 | 23:51:33.830 | t+87→+115ms(**28ms**) | 182407/173 | idx 8(+90)层开;idx 9–10(+110/+117)暗场;**idx 11(+124)整面遮罩文字可见**;idx 12–13(+131/+140)叠在页面上淡出;idx 14(+147)干净页面 |

  成因同 §9.2/§11.3/§12.5,本包未改:`apps/frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.tsx:229` `node.addEventListener("did-start-loading", () => setWebviewLoading(true));`(asar 字节 `did-start-loading` ×1 在),`did-stop-loading` 后根节点探针就绪即撤(:230-249);该文件工作区有他会话未提交改动(mtime 05:53,末次提交 6bca1706a),**他会话在途件,本役只读不修**。帧时间戳核对:帧 `metadata.timestamp` 与接收时刻差 1–10ms,上表时刻可信。承载面不受影响(①②③恒定)。【来源:r14-open{1,2}-log.json mask-summary/frames;r14-open{1,2}-mask-sheet.png】
- **⑦ 点验项 2 Remotion OffthreadVideo 同源 iframe 播放 —— 产品路径未量;探针态量得**(13.4)。

### 13.4 D. 探针态补量(非产品路径;不计入产品项通过)

- 做法:产品 open 在素材存在性核对处可读拒,页面无工程,⑥「一次播放」/⑦ OffthreadVideo 无从执行。本役自起只读「代用素材服务」(python,127.0.0.1:58836,PID 29885,CORS+Range,访问日志落盘;只读打开 IP/MA 现成两件 H.264 `workflow-images/chapter-001/videos/s01-h3-final.mp4`[9,955,463B]、`s08-h3-final.mp4`[4,863,974B] 与章 manifest 的 5 件 BGM flac,不拷不改;首个实例 PID 29666@58785 因音频路由查表漏项返回 404,改完按 PID 停掉重起,如实记),按 `buildWorkbenchChapterContext`+`handleWorkbenchOpen` 同一形态构造上下文(chapterProject=发车前备份 chapter-001 rev 27 存盘工程本体;mediaUrls 24 条=`buildWorkbenchMediaWhitelist` 同序 19 视频+5 音频,url 指向代用服务;chapterAudio 5 条按 `mapChapterAudioBindings` 形态),**按页面协议消息 `{source:"manying-workbench-host", type:"context", context}` 直接 postMessage 给工作台 iframe**(页面 `bridge.ts:76` 监听;不经 loader、不写 sidecar 暂存、零落盘——第五轮的「代暂存」做法在本包会被 openId 对号跳过,故改为直投)。纪律:探针态下**未点「导出成片」、未存盘**;探针前后存盘面 sha 不变(13.9)。
- **页面载入**(23:54:0x,开#2 层内):+300ms 起 clip=83、`topbarName='道劫 chapter-001'`、轨 `Captions` 64/`Shots` 19、时间码「00:00.00 / 03:13.03」、`▶`;guest 异常 0;**素材面板「Chapter assets」24 行=19 条「sb-chapter-001-0NN 视频 · 点击上轨」+5 条「背景音乐 1…5 音频 · 点击上轨」**。【来源:r14-probe-post-probe1.json;r14-wbdetail-probe1-open.json】
- **⑥「一次播放」**:真实鼠标点 `.btn-play`(guest 视口 (328,692),命中 IFRAME)@23:54:43.934 → 29 次采样(≈400ms)时间码单调推进 **00:00.00 → 00:11.24**(逐值 00:00.10 00:00.22 00:01.04 … 00:10.06 00:10.18 00:11.00 00:11.12 00:11.24),播放键全程 `⏸`,播放头 140px→848px;暂停后 **「00:12.09 / 03:13.03」**,`▶`。【来源:r14-play-log.json】
- **⑦ OffthreadVideo 在同源 iframe 内真实渲染**:`<Player>` 预览态 OffthreadVideo 渲染为原生 `<video>`(页面 canvas 恒 0 属正常):播放前 `src=http://127.0.0.1:58836/media/s01.mp4#t=0,10`、readyState 4、1344×768、duration 10.13、`error` null、在 `.preview-stage` 内 rect [448,70,898,505];暂停后 `src=…/s08.mp4#t=0,9`(第 2 镜,时间线 10s 起)、readyState 4、currentTime 2.3(时间线 12.09−10≈2.09,元素自身时钟略前 0.2s,同 §12.4 形态)、`error` null。取流:服务日志 23:54:10.563 `s01 range=0- → 206` 9,955,463B(页面载入即取)、23:54:43.969 `s01 range=7372800- → 206`(播放点击后 35ms)、23:54:54.001 `s08 range=0- → 206`(播放起 10.1s=换镜点)。画面:预览台截图 5 张(`r14-play-sheet.png`)相邻变化像素比 **15.4%/21.1%/30.7%/38.5%**,均亮 54.9–64.3(无黑屏、无报错),肉眼可见推进(全景→推近→特写→换镜)。**音频未覆盖**:5 条 BGM 只在素材面板(未上轨),服务日志零次 flac 取流;32 个共享 AUDIO 标签为静音占位。【来源:r14-play-log.json;r14-probe-media-server.log】
- **探针态读数不冲抵产品路径的「未量」**:上下文是验收员构造直投的、素材 URL 不是产品媒体桥 capability URL;它证明的是「新页面产物(oZLToRu2)在装机同源 iframe 内,上下文送到、URL 可取流时载入/播放/OffthreadVideo 渲染这一段都通」。

### 13.5 E. 素材缺失可读拒(呈现层) —— 过(清单进了页面空态、多行可读;两次打开一致)

- **页面空态说明面实读**(开#1 23:48:53 / 开#2 23:52:11,两次相同):`pre.empty-failure` 文本 **830 字/22 行**(真实换行),逐字:
  ```
  本章有 19/19 条素材盘上不存在或为空,工作台无法打开:
    · sb-chapter-001-001(video;盘上不存在)
    …(002–018 同形,共 19 行)
    · sb-chapter-001-019(video;盘上不存在)
  素材路径:/Users/zhengbingjin/Project/IP/MA/remotion/outputs/shots/chapter-001/…
  处置:在产品里重跑本章分镜渲染队列补齐 slot 输出,或改用素材齐全的章节。
  ```
  几何/样式:iframe 内 rect [555,62,760,498](iframe 1870×908),13px/21.45px,色 rgb(245,245,247)/底 rgb(29,29,32),`white-space: pre-wrap`、`overflow-wrap: anywhere`、`user-select: text`,`scrollH 496 = clientH 496`(**22 行全部可见,不需滚动**;上限 56vh=508px 未触顶);空态容器 `role="status"`;**编辑面为零**(topbar/timeline/clip/button/input/video/audio 均 0);空态标题仍为「No chapter loaded」,其下只剩 dim 说明「The workbench shows this chapter's assets only, never saves chapter data to the browser, and saves edits through the app.」,「请从节点打开」句已隐去(与 d5d8bf933 设计一致)。整页截图 `r14-open1-reject-guest.png`、裁片 `r14-open1-reject-pre-clip.png` 肉眼可读。【来源:r14-rejectdetail-open{1,2}.json】
- **三面逐字相同**:宿主 sonner info toast 文本 = sidecar 暂存 `openFailed.message` = 页面 `pre` 文本(三者均 830 字,程序比对相等)。拒答经 `publishWorkbenchOpenFailure` → `POST /comfy/bridge/workbench/context` 200 → loader `fetchContext` 对号 openId → `deliverOpenFailedWhenReady` → 页面 `onOpenFailed`,全程 ≤3.9s(点击→页面呈现)。
- 提示条只留一句「工作台未能打开:原因见工作台内说明」(自绘条 z 100000,截图可见),不再把 22 行塞进 12px 右下条。
- 观察(不下结论):①空态标题仍是英文「No chapter loaded」,与中文清单混排;②宿主侧仍把 22 行整份塞进 sonner toast(顶部正中,蓝底,换行成约 13 行),与页面空态重复一遍;③清单未列逐条路径,只给「素材路径:…/shots/chapter-001/…」目录形态(设计如此,`assertWorkbenchMediaPresent` :237-239)。

### 13.6 F. 章共享音频接线(ebc517c08) —— 产品路径**未量**;代码面在;探针态可见

- 产品路径:拒答暂存 `chapterAudio=[]`、`mediaUrls=[]`(`publishWorkbenchOpenFailure` 形态,恒空);宿主回执无「N 条章共享音频盘上缺失」后缀(拒在音频降级之前返回)。**接线是否生效在当前数据态下不可观测**——要观测到 5 条,须有一次素材齐全的成功打开。【来源:r14-bridge-open{1,2}.json】
- 代码面(只读):asar 内 `context.chapterAudio = await readWorkbenchChapterAudio(projectId, episodeId, options);` 位于素材核对之前(=源 :423),`readChapterManifestFile`/`mapChapterAudioBindings`/`pruneMissingChapterAudio` 均在;章 manifest `remotion/chapters/chapter-001.json` rev 59,`sharedAudioBindings` 5 条(bgm seg1/2/3/6/4,`remotion/audio/chapter-001/shared/bgm/*.flac`,盘上全在 2.15–5.04MB),结构同 `mapChapterAudioBindings` 读口。【来源:asar 字节;manifest 只读】
- 探针态:上下文带 5 条音频白名单(代用 URL)→ 页面素材面板出现「背景音乐 1–5 音频 · 点击上轨」5 行(13.4)。这只证明页面能展示 kind=audio 的白名单条目,不证明宿主侧映射与 capability URL。

### 13.7 G. 导出实弹 —— **未过**(产品路径断在第一跳;前置门本体经探针 C 实读=可读拒、逐字同前三轮;判属=数据面)

- **产品路径**(开#1 可读拒空态层内):23:50:01.222 真实鼠标点壳栏「导出成片」(`BUTTON.ov-wb-export` 74×30@1809,989,命中)→ 页面无工程,`onSaveRequested` 不回 SAVE → **t+15.0s(23:50:16.233)guest 自绘条「工作台未响应导出存盘请求(没有可导出的工程?)」**(285×35@1619,1000,z 100000,12px,色 rgb(242,193,198),在屏至 23:50:19.802);46s 窗内 sidecar 上下文 `exportStatus` 恒 null(点击前+16/30/44s 四点)、动作队列恒 `items: []`、sidecar 日志无 `POST /comfy/bridge/workbench/project`(窗内只有本役探针的 4 次 GET)、diagnostics 无 workbench-export 派发(本实例全程只有 2 条 workbench-open)。**链未达前置门,断在第一跳(页面无工程)**——与 §9.3/§11.6/§12.7 同形。【来源:r14-export1-log.json;sidecar 日志;diagnostics】
- **探针 C**(验收员直调同一 IPC,非产品路径;23:57:14.255,层已关;来源项目/章从节点属性 `myOriginProjectId/myOriginEpisodeId` 读,不手敲):宿主运行时 `window.electronAPI.comfyWorkbench={bridgeAction}` 在;回执 115ms **逐字**:`{"ok":false,"message":"前置清单 1/2 项未满足: ① 本章工程已存盘且可编译、全镜 current slot 身份一致(当前章节镜头不是 Remotion current StoryboardShot: video-use-sb-chapter-001-001-0)"}`;sidecar `exportStatus` 随后 `{"state":"precheck-failed","progress":0,"message":同上}`(sidecar 日志 `POST /comfy/bridge/workbench/export-status -> 200` ×1)。与 §9.4/§11.6/§12.7 探针 C **逐字相同**(四轮不变)。抛点 `apps/frontend/electron/main/main-chapter-projection.ts:198`(:196 读 `clip.source.evidence.outputVersion`,非正整数即拒)。前置门本体=可读拒、不入队、不落盘、无新 LISTEN 口、app8.log 零新增。【来源:r14-probe-c-log.json】
- **判属:数据面**。依据:①拒在首镜 `video-use-sb-chapter-001-001-0` 的 `outputVersion` 缺失——存盘工程 19 条 video clip 0/19 带现行契约 evidence 字段(13.0 实读,与 §8.3/§9.4/§11.6/§12.7 同态,数据面未变);②slot 输出 0/19、shot job 记录仍 10-31 旧件——任务书所记数据面重建 19 镜 `succeeded:0`、零入队,本役 23:35 与 23:58 两次实读一致;③前置门代码本身行为正确(可读拒、无副作用),U-P6-2 α(队列 already-succeeded 核产物)在本链**未被触达**——前置清单①不过即 return,不进 `runChapterVideoEnqueueChain`,队列探针无从严出;数据面重建被卡的人审硬门发生在入队之前(具体是哪道门本役未核,只据任务书转述)。**代码面未发现新缺陷**;产品路径另有一处形态问题:导出键在可读拒空态下仍可点,点了只会 15s 后报「没有可导出的工程?」,与页面已写明的拒因不呼应(观察,见 13.11)。
- **无新 ChapterVideo job / 无成片落盘**:`remotion/jobs` 44=44 且逐件相同;chapter-001 `current.json` 仍 `chapter:c75dfbed…` succeeded(10-31);`outputs/chapters/chapter-001/` 空;`bridge-inbox/workbench` 恒不存在;`remotion/` 下 23:36 后改动 0 件。**「output.mp4/result.json 落盘」「成片登记新增」「质检新增」三项本轮无对象,如实记为未发生。**【来源:r14-store-{pre-launch,post-quit}.json】
- **原有成片记录(子项,如实分列)**:(a)成片 job 记录 `chapter:c75dfbed…` succeeded(10-31,`outputPath outputs/chapters/chapter-001/current.mp4`)**在**,但该 outputPath 文件不在(目录 11-28 16:48 清空后一直空);证据 `evidence/chapters/chapter-001/current.json` **在**(10-31 09:48,含 sha256/sizeBytes/streams,**无质检字段**——「质检结果可查」对旧记录未见落点);(b)成片登记 `studio-workflow/chapters/chapter-001/agent-work-data-001-3b26d354.json` 内 productionPlan「本地成片输出: /Users/zhengbingjin/Project/IP/MA/exports/chapter-001/道劫_EP01_断剑夜访道口镇.mp4」原文**在**(1 条),但**该路径文件盘上不存在**(前五轮只核了原文在,未核文件);(c)`exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4` **784,880,457B**(sha16 `91df69726f46eb3a`,mtime **12-01 22:17:58**)与 `.srt` **4603B**(sha16 `0f18e7fb6161a743`,22:17:58)——**本役发车前→收摊后未动**(pre==post),但与前五轮所记(792,002,445B/.srt 4356B,11-30 21:28)不同:**在本役发车前已被他会话重出**(属主 wheel、22:17:58;与 f97d92c41「1201 实弹」同期,归属未定谳),非本役所为;路径与字节已记,**未删**。【来源:r14-store-*.json;grep;find;shasum】

### 13.8 H. AC-P4 ①② 与 AC13 ①–⑥ 复确认 —— 过

- **AC-P4① 全程不进 Studio —— 过**:app8.log 18 行读全(DevTools listening;「Failed to load project file: ENOENT … sb-chapter-001-001/current.mp4」带栈 1 条=单镜生产总览页 S01 播放器经应用文件协议取片,13.10;IMAGE_GEN 模型回落 warning;23:43:28 mojo ×3)——`Studio addJob`/`ensureSession`/`chapter-video` **0 命中**;diagnostics-2026-12-01.jsonl 本实例 L269–L294(26 行)读全:`Studio addJob`/`ensureSession`/`chapter-video`/`remotion-studio`/`workbench-export`/`workbench-save`/`Renderer process gone` **各 0 命中**(`comfyAction.dispatch` ×2 均 workbench-open);LISTEN 多次快照(发车前/开前/开后/探针 C 后/收摊前):主进程 17596+9777、sidecar 17595/17600、引擎 17001,**全程无 Studio 代理口、无工作台媒体桥口**(拒在附会话之前);sidecar 日志 2153 行全程状态码分类:200×1878 / 204×210 / 400×47(全是 `/comfy/bridge/reference`,画布装载期,同前几轮)/ 404×6(全是开#1 宿主发布前的 loader 轮询),**无 5xx、无 Traceback**、「补同步失败」0(23:39 一条 `Socket exception: Bad file descriptor (9)` 在开层前,与工作台无关)。【来源:app8.log;diagnostics;lsof;sidecar 日志】
- **AC-P4② 不离开 ComfyUI —— 过**:timeOrigin 五点恒定(13.3①);宿主视图文本恒「音频参考驱动 5 分镜视频生成 · 4/6 · 缺:分配角色音色」;宿主 webview epoch 标记恒在;两次关层后 iframeCount=0。【来源:canvas-r14-*.json;readHost】
- **AC13 ①–⑥**:见 13.3,六条过;⑥ 播放子项产品路径未量(探针态量得)。

### 13.9 I. 收摊 —— 过

- 调试键:23:57:44.317 读现值 `manying.workbench.debugOpen="1"`(键 25)记档 → `removeItem` → 23:57:44.424 回读 null(键 **24**);`keysRemoved=["manying.workbench.debugOpen"]`、`keysAdded=[]`。【来源:r14-debugkey-{pre-remove,removed}.json】
- 层:23:51:21.158 / 23:57:06.363 两次真实鼠标 ✕ 关层(命中 `BUTTON.ov-x` 27×19@1851,39;无脏数据追问条;探针态播过后 undo 仍禁用=未产生编辑),iframeCount=0。
- 自起代用素材服务:PID 29666(口 58785,路由修前实例)与 PID 29885(口 58836)均 SIGTERM 退出,两口 0 listener;访问日志全程 11 行。一个本役探针脚本进程(node r14-play.mjs,PID 30935)因脚本末尾缺 process.exit 在完成采样后挂住,按 PID SIGTERM 收走(非应用进程),如实记。【来源:r14-probe-media-server.log;ps】
- 实例:23:58:04.767 `SIGTERM 20624` → 23:58:05.370 退出(**+603ms**);应用自身日志「sidecar image-gen 退出 code=0 signal=null」;sidecar 日志「收到退出信号,收摊:放端口 → 停引擎 → 释放锁」「shutdown complete」;实例树 9 个 PID 全收;**9777/17001/17595/17596/17600/58785/58836 全 0 listener**;漫影/引擎/sidecar 进程 0;Singleton 锁无;fanqie Chrome(51242)与 hermes python(43487@55343)未动。【来源:r14-quit.out;lsof;ps;diagnostics;sidecar 日志】
- 收尾 `store_snapshot_guard.py audit`:「登记 12404 | 盘上 12404 | 缺失 0 | 未登记 0 | 结论: 一致」(对照 20261201-232347-c001-rebuild-postlaunch;应用未在驾)。本轮存盘内容零变化(editing sha16 恒 `bde91ef67440f800`;应用 23:38 进项目/进工作流时原样重写 store 顶层件与 studio-workflow 分片,mtime 变内容同,均在本役量测窗之前),未另拷新快照。【来源:r14-guard-audit-post.log;r14-store-{pre-launch,post-quit}.json】
- 遗留:`/tmp/p6-ac/r14-*` 读数件与 796+795 帧留档;调试键已移除(下次实例节点按钮按装机默认回到「本机暂未开放」,C23 口径);画布视图 ds 停在适配后的值(guest 内存态,随实例退出消失;未落引擎 workflows 面)。

### 13.10 旁证观察(不在清单内;如实记,未定谳)

- **窗内外来写入 1 件(非本役)**:`IP/MA/exports/chapter-001/单镜预览/S18-翻掌修复版-候选.mp4`(45,592,838B,mtime **23:56:06**)在本役量测窗内出现(发车前 23:35 `ls` 该目录尚无「单镜预览」子目录)。归属判据:本实例 sidecar 日志该时段只有 guest 队列轮询与 `POST /comfy/bridge/storyboards`(画布自带轮询),主进程日志/diagnostics 零相关行;本役探针态未点导出/存盘;同仓他会话在跑「首章三镜」实弹(`docs/错题集/证据/1201-首章三镜/09-s18-candidate-…jpg` 23:50 后新增)与 vol6 批产(`three-artifacts/vol6_batch/ch/chapter-2213|2214|2158`)。**判为他会话在途写入,本役未动;提醒:IP/MA 在验收窗内并非只有验收员一个写者,零写入比对要把这类件剔出去看。**【来源:find -newermt;sidecar 日志;diagnostics】
- `exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4` 与 `.srt` 在本役发车前(22:17:58)已被重出(13.7 原有成片记录(c))。
- 单镜生产总览页对 S01 缺片:主进程日志「Failed to load project file: ENOENT … sb-chapter-001-001/current.mp4」(应用文件协议 `respondWithFile`),页面播放器停在 0:00——同一数据面缺口在另一入口的表现。
- 同 §11.8/§12.10:`POST /comfy/bridge/reference → 400`(画布装载期);启动与退出时 TTS `/health` `fetch failed` 各 ×2;guest 控制台一条 `/api/freevideo/image-gen` 400(FreeVideo 扩展自带,开层前)。
- diagnostics 对宿主 openStageWorkflow 不记名(13.3④注);对 workbench-open 的可读拒只有派发行、无结果行(拒答文本只在宿主 toast/主进程/sidecar 暂存三处)。

### 13.11 第六轮汇总与修复面清单(供修复役,均超出验收役权限)

- **本轮新包四项复核**:
  - U-P6-1(a) 可读拒+呈现层(d67f8a108+d5d8bf933)—— **生效**:两次打开均 22 行清单进页面空态、三面逐字相同、≤3.9s 呈现、无媒体桥残留口、主进程零异常。
  - P0 修订 openId 对号(49d5e9dc0)—— **生效**:重开时旧拒答暂存被跳过,不误读。
  - 章共享音频接线(ebc517c08)—— **产品路径未量**(拒答暂存恒空,当前数据态下无成功打开可观测);代码面在。
  - U-P6-2 α 队列核输出存在(95ccce34a+5436099fa)—— **未被触达**(前置清单①不过即 return,不入队);装机确认仍欠。
- **AC13/AC-P2(七条)**:**①②③④⑤⑥ 过(6 条)**——⑥ 的播放子项产品路径未量(探针态量得 29 采样单调推进、暂停 00:12.09);**⑦ 未过**——点验项 1 会闪(两次开 66ms/28ms,帧级 4 帧/1 帧),OffthreadVideo 产品路径未量(探针态量得 `<video>` readyState 4 无 error、10s 换镜)。
- **AC-P4(四条)**:**①② 过(2 条)**;**③ 未过**(产品路径断在第一跳=页面可读拒空态;前置门本体经探针 C 可读拒、不入队、不落盘,逐字同前三轮;**判属=数据面**:0/19 evidence 字段、0/19 slot 输出、shot job 10-31 旧件);**④ 记档**(数据面不全绿;拒点 `main-chapter-projection.ts:198`;②③④ 渲染运行时前置因①不过未探,目录面:`.cache/hyperframes/{chrome,fonts}` 在、`Resources/remotion-bundle/manifest.json` 在[schemaVersion 2,templateVersion 1.0.0,remotionVersion 4.0.534,contentHash 1d83f90f…])。
- **修复面**:
  - **A(数据面,承 §8.6 B/§9.7 F/§11.9 F/§12.11 B,仍未解)** chapter-001 19 镜 slot 输出 0/19、存盘工程 video clip 0/19 带现行契约 evidence;数据面重建 19 镜 `succeeded:0`、零入队——卡在入队之前的人审硬门。数据面不恢复,工作台对该章恒可读拒空态、导出恒断第一跳,U-P6-2 α 也验不到。候用户裁:放开该门重跑 19 镜,或改用素材齐全的章做 AC-P4③。
  - **B(承 §9.7 D/§11.9 D/§12.11 D,未修,他会话在途件)** 宿主加载遮罩闪(`ComfyCanvasStudio.tsx:229`)。
  - **C(新,呈现)** 可读拒空态下壳栏「导出成片」仍可点,点了 15s 后才报「没有可导出的工程?」——页面已写明拒因,导出键宜禁用或即时回「本章工作台未打开」;另空态标题仍英文「No chapter loaded」、宿主 sonner toast 把 22 行整份再放一遍(顶部正中约 13 行),与页面空态重复。
  - **D(新,验收方法)** diagnostics 不记 openStageWorkflow,AC13④「无另开/切换」的机器证据应取引擎日志 `[MY开单]`;IP/MA 在验收窗内存在他会话写者(13.10),零写入比对须剔除外来件。
  - **E(方法面,承 §12.11 F)** 「数据面重建后应全绿」的预期未应验于数据面:发车前只读 `test -s` 19 件即可预知本轮产品路径仍开不了工作台——建议下次发车前先跑这一步,避免空转一轮。
  - **F(已修,本轮复核通过)** preload 别名、媒体桥装配、loader BRIDGE_URL 前缀、toast top 模式、素材白名单接线、就绪握手、U-P6-1(a) 可读拒+呈现层、openId 对号。

## 14. 1202 装机重做与呈现复核(第七轮;dfb248178 包 asar 7267be46…;§1–§13 一字不动,本节为追加)

> **来源与分工(先读)**:本节 14.0/14.1/14.2 的读数=**主代理 1202 晚回报,由收官记账员照录入库**(逐条标【照录】);记账员未参与量测、未做真机操作,只另做了只读复核并逐条标【记账员复核】(装机 asar 与构建产物的 sha256/cmp、asar 内五串字节计数、`codesign` 与 defaults 指纹、打包日志逐行)。§14.3 的数据面现值是记账员 20:5x 只读实读,不在主代理量测窗内。本节未作 git 提交以外的写操作、**未写 IP/MA、未删文件**。
>
> **结论先行**:①装机重做过(exit 0;装机 asar=构建产物,逐字节相同;装机冒烟与 Launch Services 启动验证过;签名与证书指纹一致);②第六轮 §13.11 C 的三处呈现问题——导出键(过)、空态标题(过)两处 1202 真机复核过,宿主 toast 重复清单一处已入库、装机 asar 特征在、真机未复量;③AC13 顶层按(乙)口径结案勾选(七条=六过,⑦ 遮罩闪屏未过如实留注),AC14 顶层不勾(③ 代码链路通、数据面候人审;④ 记档),AC15 顶层不勾(第六轮未量)。**本节没有重测 AC13 ①–⑦ 七条与 AC-P4 四条**:那两条的读数仍是第六轮 §13.3/§13.7/§13.8 的(包=353478db…),本节只证明 1202 包(dfb248178)装机链成立并复核呈现两处。

### 14.0 装机重做(打包链唯一入口 `apps/build/packaging/build-mac.sh`)—— 过(exit 0)

【照录】
- 缘起:原 13:04 包非 dfb248178,主代理授权重装。
- 执行时刻 2026-12-02 **19:36:21→19:40:25**;命令 `MANYYING_ALLOW_APP_LAUNCH=1 zsh apps/build/packaging/build-mac.sh`(仓库根)。
- 静默窗 19:35:17:HID 空闲 152s、连续两探无「漫影工作室」进程、无 build-desktop.mjs/install-and-smoke.mjs/electron-builder 链;未用手动拷贝/局部构建/冒烟预杀开关/绕过。
- **HEAD=dfb248178**(dfb2481781c646448525b1a12d8c94447a7a397c;20:34 复核未前进);**exit=0**。
- 装机 asar sha256 前 16 位 **7267be467230668b**(全值 7267be467230668b70ae868fa93c7651f86a7fd140db0e669322d47ca257715a,== `apps/release/build/mac-arm64/mac-arm64/漫影工作室.app/Contents/Resources/app.asar`,cmp 全同;286,496,683 B,mtime 19:36;20:39 复核仍同)。
- 冒烟结果:日志 L98「Desktop smoke passed … workflowE2E=ok, assetVoiceFlow=ok, scriptAssetGenerationVoiceFlow=ok, pluginSettings=ok, webviewStartup=skipped(no-engine env, …)」、L104「Installed app verified: smoke passed and app opens via Launch Services」、L9「packaged app matches the selected development signing identity」、L105「installed signature matches after smoke and Launch Services startup」。
- 签名复核:`codesign -dvv` Authority=Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T)、TeamIdentifier=YP3DC9ZQ9W,`codesign --verify --deep --strict` exit 0,defaults `com.my.manying-studio.build MacDevelopmentSigningCertificateSHA1`=1CBD97974CA484ED534353BB1F651CFC8EC03973 == electron-builder 日志 L12 identityHash。
- 五串在装机 asar 内字节计数「工作台未能打开:原因见工作台内说明」/stage-doc-save/final-video-open/comfy/bridge/stage/doc/comfy/bridge/final-video = **1/1/7/1/2**(首串=第四期收尾(c) 7630814a6 的宿主一句指引;后四串=第三期 T3/R8 特征,见第三期任务档)。
- 装机 Resources/backend 与构建产物 `diff -rq` 空。
- 日志路径 `.tmp/phase3-1202/logs/packaging-rerun-193621.log`(107 行,全文已读)。
- 装机前/后 audit 均一致 12404/12404。
- 偏差(如实记):①重建产物 asar 哈希与 18:57 件相同(同 HEAD 确定性重建,并非新哈希;与 13:04 旧包 3eb1eab85bbc5fa3 不同);②冒烟为无引擎环境,comfy webview 真启动一项 skipped(L97),由本役自起实例的真机读数补证;③日志 L51「Failed to process backups/README.md: SyntaxError … is not valid JSON」为非致命行(冒烟扫 backups 目录把 .md 当 JSON 解析),后续 exit 仍为 0;④装机前/后 audit 均一致 12404/12404。

【记账员复核】(2026-12-02 20:50–20:5x,只读)
- `shasum -a 256`:装机 asar 与构建产物两件均 = 7267be467230668b70ae868fa93c7651f86a7fd140db0e669322d47ca257715a;`cmp` 输出 identical;两件 286,496,683 B;装机件 mtime 19:36:44。
- 装机 asar 字节计数(python 只读 `bytes.count`):同五串 = 1/1/7/1/2。
- `apps/release/build-logs/electron-builder-20261202113621792.log` L12:identityHash=1CBD97974CA484ED534353BB1F651CFC8EC03973(identityName=Apple Development…,provisioningProfile=none);`defaults read com.my.manying-studio.build MacDevelopmentSigningCertificateSHA1` 同值。
- `codesign -dvv /Applications/漫影工作室.app`:Authority=Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T),TeamIdentifier=YP3DC9ZQ9W,Identifier=com.my.manying-studio;`codesign --verify --deep --strict` exit 0。
- `packaging-rerun-193621.log`:`wc -l`=107,全文读。L10/L19「No running MYStudio instance detected; proceeding without prekill」(=未用预杀);L9 同上;L12「Installed app.asar hash verified: 7267be46…257715a」;L51–58 backups/README.md 解析栈(非致命);L97 comfy webview check skipped(no-engine env);L98 Desktop smoke passed(webviewStartup=skipped(no-engine env, markers=none));L104 Installed app verified;L105 installed signature matches;**L107 `EXIT=0`**。
- **未复核(只照录)**:静默窗探针读数、`diff -rq`、audit 12404/12404、18:57 件与 13:04 旧包哈希——记账员未重跑。

### 14.1 第六轮 §13.11 C①:可读拒空态下「导出成片」键 —— 过(禁用+悬停提示,不再「点了 15 秒才报」)

【照录】缺素材章(chapter-001,19/19 video 盘上不存在)拒答态下 `button.ov-wb-export`「导出成片」**disabled=true**,title=「本章工作台未能打开,没有可导出的工程(原因见工作台内说明)」,opacity 0.45、cursor not-allowed,rect [1809,989,74,30];两次打开(19:46:11.130 / 19:48:45.868 真实点击「打开工作台」)读数逐字一致;对该键真实点击(19:47:46.433)后 16 秒窗内:宿主 toast 0、guest toast 0、无 `POST /comfy/bridge/workbench/project`(窗内 15 条桥请求全是 GET/OPTIONS workbench、actions、storyboards 轮询),sidecar ctx exportStatus=null、actions 队列=[]——禁用+悬停提示,不再「点了 15 秒才报」。
- 对应修复=e55018276(1202 11:13,第四期收尾(a):loader 导出键随打开结果翻态+页面即时回绝);第六轮对照读数=§13.7(旧包:键可点,t+15.0s 才报「工作台未响应导出存盘请求」)。

### 14.2 第六轮 §13.11 C②:拒答态空态标题 —— 过(中文可读标题)

【照录】拒答态空态标题=「本章工作台未能打开」(zh,17px,rgb(245,245,247),role=status),两次打开一致;其下 `pre.empty-failure` 830 字/22 行整份可见(scrollH 496=clientH 496,不需滚动),首行「本章有 19/19 条素材盘上不存在或为空,工作台无法打开:」,末两行给素材路径目录与处置。
- 对应修复=e55018276(收尾(b):空态标题在拒答态取中文可读标题,新键 empty.failedTitle 三语备齐);第六轮对照读数=§13.5(旧包:标题仍英文「No chapter loaded」,与中文清单混排)。

### 14.3 第六轮 §13.11 C③(宿主 toast 重复清单)与数据面现值

- **C③ 处置(账面,非量测)**:修复=7630814a6(1202 16:31,第四期收尾(c):workbench-open 被拒时宿主只 toast 与 loader 同句的「工作台未能打开:原因见工作台内说明」,存盘/导出回执照旧整句透出;TDD 新例先红后绿,整件 74→75)。装机 asar 内该句字节计数=1(14.0)。**真机未复量**——提交说明自记「未做真机点验,验收员按第六轮 §13.5 同项复核」;14.1 的 1202 读数只记「导出键点击窗内宿主 toast 0」,没有打开时刻宿主 toast 文本的读数,**C③ 记「已入库、装机特征在、真机待复核」**。
- **【主会话 1202 晚更正·C③ 真机已复量=过】** 验收员返回全文(主会话从运行库 `dwf_node.result_json` 取出;记账员拿到的是截断件,故上文写成「未复量」)原文:「③宿主 toast——过:恰 1 条,type=error,文本『工作台未能打开:原因见工作台内说明』(17 字、1 行),open#1 存活 11:46:15.815Z→11:46:19.934Z、open#2 11:48:50.809Z→11:48:54.946Z;22 行清单不再进 toast(清单只在工作台内);guest 自绘错误条同句(z 100000,12px)亦只此一句」。全文落第三期任务档 `12-01-stage-canvas-phase3-migration/research/real-machine-acceptance-1202.md`。同批读数另两条:C① 导出键过(禁用+悬停提示,点击后 16 秒窗内零 toast 零存盘请求)、C② 空态标题过;附带观察:打开后约 4.7s 探测期标题仍是英文「No chapter loaded」、pre 之外仍有 1 句英文 dim 说明(评审一轮已记)、宿主 loading 遮罩闪现 59ms/2ms(AC13⑦ 仍未过)。
- **数据面现值(记账员 20:5x 只读实读;不在主代理量测窗内;本役零写 IP/MA)**:
  - chapter-001 分镜三片(`store/studio-workflow/chapters/chapter-001/storyboards-00{1,2,3}-*.json`,mtime 均 **12-02 20:10:06**)19 镜:`visualReview.status` = **approved ×19**(reviewer=human;reviewedAt 分三批 **13:12:59**(10 镜)/**16:59:05**(7 镜)/**19:27:25**(2 镜));`imageReview.status` = approved ×19(11-29 12:13 至 12-02 02:55);`videoReview` 字段 19 镜均无。
  - slot 输出 `remotion/outputs/shots/chapter-001/sb-chapter-001-0NN/current.mp4` `test -s` **仍 0/19**;`remotion/jobs` **44 件、12-02 零新增**(今日无任何新渲染入队);`store/editing.json` sha16 **bde91ef67440f800**(=第六轮 §13.9 同值,存盘工程 rev 27 未变),mtime 19:43:29。
  - **如实记**:结案口径(主会话)写「chapter-001 19 镜 visualReview 全 pending,产品人审硬门拒入队」——那是主会话下判断时点的读数;记账员读到的是**今日 13:12–19:27 之间已由人审逐镜通过 19/19**,「全 pending」现已不成立。**但数据面并未因此恢复**:今日零入队、零重渲、slot 仍 0/19、工程仍是 rev 27。写者与所走入口未核(非本役所为;reviewer=human 与 1126 令「人审只有用户本人点击生效」相符,但记账员没有、也无权代点)。

### 14.4 第七轮汇总与 AC 态(结案口径=(乙),详见 prd.md「1202 结案」节)

| 项 | 态 | 依据 |
|---|---|---|
| 装机重做(dfb248178 包) | **过** | 14.0(exit 0;asar==构建产物;冒烟+Launch Services+签名) |
| C① 导出键 | **过** | 14.1(e55018276) |
| C② 空态标题 | **过** | 14.2(e55018276) |
| C③ 宿主 toast 重复 | **过**(真机 1202 19:46/19:48 两次打开复量:恰 1 条同句指引) | 14.3(7630814a6;主会话更正) |
| AC13(顶层) | **勾(乙)**:七条六过(§13.3);⑦ 遮罩闪屏未过(66ms/28ms,`ComfyCanvasStudio.tsx:229`,未修)、OffthreadVideo 产品路径未量;⑥「一次播放」子项产品路径未量 | 第六轮 §13.3;**1202 包未复测七条** |
| AC-P2 七条 | 维持第六轮勾选态(①–⑤ 勾;⑥⑦ 不勾) | §13.3 |
| AC14(顶层) | **不勾**:①② 过;③ 未过(代码链路通、数据面候人审;存盘工程 rev 27 与任何新渲 slot 四重身份失配=设计如此);④ 记档 | 第六轮 §13.7/§13.8;§14.3 现值 |
| AC-P4 四条 | 维持第六轮勾选态(①② 勾;③④ 不勾) | §13.7/§13.8 |
| AC15(顶层)/AC-P5 | **不勾**:第六轮未量(research 全文无 AC15/AC-P5 量测读数,仅 §11.8 来源面观察一条);AC15 按 U2=①在开发版量,P5a 入口已入库(04d6792a4/28674c075),P5b 退役闸门依赖第三期 T2 过验 | grep 全文;prd 附 P5 |
| 仍欠(移交,不随结案销账) | 遮罩闪屏(缺口 C/B);数据面重渲+章节工程重建后才能量 AC-P4③;U-P6-2 α 装机确认(8976bbb98 补 retry 口后仍未被触达);章共享音频接线产品路径未量;Windows/远端量面未验;P5b 未执行 | §13.11;prd「1202 结案」节 |
