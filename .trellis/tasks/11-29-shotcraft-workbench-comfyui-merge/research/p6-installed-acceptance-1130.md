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
