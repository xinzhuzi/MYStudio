# 第三期补修(F-3b 等)装机后真机复验读数(1203-r3;复验员原文,未截断)

- 役:真机复验员(第三期补修三笔 fa1515f71 / 7af4bcc1f / 3412b21cf 落库并重装之后)。口径沿 r1/r2:装机版、自起实例带调试口、按自起 PID 优雅退出;不碰 Chrome for Testing 与别的会话的漫影实例;禁删文件;日志先 wc -l 再读全;令牌只报前 8 位;人审只能用户本人点击(1126 令),未代点。
- 时间窗:2026-12-03 02:50:56(起实例前 audit)→ 03:09:51(末次 audit);实例 02:55:39 起、03:03:54 退出。文中时刻为本地时(=UTC+8);带 Z 的为 UTC。全程键鼠空闲 15839→16207 秒(用户不在机上)。
- 代码位:HEAD=8fc294d4e5b0a09417c8c6ed486eee5659a287da(02:23:41 提交,docs);三笔补修逐笔在库且为 HEAD 祖先——fa1515f71(02:18:42 F-3b)→ 7af4bcc1f(02:20:35 评审意见)→ 3412b21cf(02:22:23 D-10);`git diff --stat fa1515f71 HEAD -- apps` 只有 detail.test.mjs / doc.js / doc.test.mjs / build-scripts.test.ts 四件(即补修三笔本身)。本役未改仓库任何源码;证据与脚本直接落 `.trellis/tasks/12-01-stage-canvas-phase3-migration/research/evidence-r3-1203/`(未放 /tmp;`/tmp` 下只有 3 个中转件:git-status 起点副本、冒烟报告叶值转储、轮询探针,均已拷入证据目录)。工作树 `git status --short` 开工 90 条、收摊 90 条,逐行相同。
- 结论速览:
  - **过**:装机与打包核对;**①F-3b 返回钮两跑一致**;**②评审残留②两跑一致**;③回归 AC13①–⑤、AC-P4①②;④R8 抽查(可播、`/comfy/bridge/final-video` 无 400);⑤收摊。
  - **未量 / 未做**:见 J(本轮派单未列的 F-2 真机连审、F-6 改字保存、AC-R8-2 两版切换等一律未碰;build-mac.sh 的 exit=0 未独立看到)。
  - **对 r2 读数的一处更正**:见 K(r2 写的「钥匙串该身份 SHA1」实际只读自 defaults,钥匙串命令当时并不存在;本轮用正确命令实测,结论不变)。

---

## A 装机与打包核对

1. **装机 asar 与构建产物 asar 同**:两者 sha256 均为 `c2b900f65ccff24f00db631fd8a49dcba43c3d660a90c262bdbf4aa53a0dbf39`(`/Applications/漫影工作室.app/Contents/Resources/app.asar` 对 `apps/release/build/mac-arm64/mac-arm64/漫影工作室.app/Contents/Resources/app.asar`),`cmp` 逐字节同;286,510,139 B;装机 asar mtime 2026-12-03 02:42:31,主程序二进制 02:44:02,Info.plist 02:42:31,版本 0.0.3。与 r2 装机 asar(03792a2f…)不同——包确实换了。起实例时记下的 asar 哈希同值(`launch.txt`:`launched pid=18206 at=2026-12-02T18:55:39.844Z args=--remote-debugging-port=9888 envCheck=REMOTE_DEBUGGING*absent asarSha256=c2b900f6…`)。
2. **exit 与判据**:装机 asar == 构建产物 asar 为真。`build-mac.sh exit=0` 取自派单——**包装脚本自身日志(含 exit 码、覆盖安装、冒烟步骤)盘上未找到**,exit=0 未经本役独立看到。盘上有的本轮构建件:`apps/release/build-logs/electron-vite-build-20261202184211847.log`(2234 行,按行数与末行核过:main / preload / renderer 三趟均「✓ built in」,末行 `✓ built in 1.48s`,无 error 行;与 r2 构建日志逐行比对只差构建耗时与三个 chunk 的体积)与 `electron-builder-20261202184211847.log`(17 行全文已读:`signing … identityName=Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T) identityHash=1CBD97974CA484ED534353BB1F651CFC8EC03973`,notarization 显式关,zip / DMG / block map 均出)。产物时间链:构建日志 02:42:19 → asar 02:42:31 → 主程序 02:44:02 → dmg/zip/blockmap/latest-mac.yml 02:44(`manying-studio-0.0.3-arm64-mac.dmg` 499,660,228 B、`.zip` 495,326,679 B)→ 冒烟报告 02:46。另:`.tmp/phase3-1202/logs/gate3-hygiene.log`(908 行,02:39)是主会话的收官门日志,非本役清单,只读了头 80 行、未读全、不下结论。
3. **签名与证书**:`codesign -dvv` Identifier=com.my.manying-studio,Authority=Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T),TeamIdentifier=YP3DC9ZQ9W;`codesign --verify --deep --strict /Applications/漫影工作室.app` exit 0;钥匙串 `security find-identity -v -p codesigning` → `1) 1CBD97974CA484ED534353BB1F651CFC8EC03973 "Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T)"`、`1 valid identities found` == `defaults read com.my.manying-studio.build MacDevelopmentSigningCertificateSHA1`(1CBD9797…)== electron-builder 日志 identityHash。三处同值。
4. **装机内容对 HEAD**:`Resources/backend/comfyui/my_nodes/web/stage-ui/` 的 `detail.js`(sha16 6f55447c960738a2)、`doc.js`(449b2b7d6fa26edc)、`detail.test.mjs`(1b7535e6166d6f69)、`doc.test.mjs`(1190978224b46974)与 `git show HEAD:` 逐件同;`bridge_sidepanel.py`(52db762c2ec2bb16)、`bridge_actions.py`(092fd76e57c94937)同 HEAD。引擎家在服位 `~/Library/Application Support/漫影工作室/comfyui/ComfyUI/custom_nodes/my-nodes/web/stage-ui/{detail.js,doc.js}` 与装机件 sha16 同(6f55447c960738a2 / 449b2b7d6fa26edc)——**引擎实际下发的就是补修后的 detail.js**。
5. **装机冒烟报告** `apps/output/automation/desktop-smoke-report.json`(1956 行;按「每个叶值一行」转储成 1322 行全文读过,转储件 `smoke-report-leaves.txt`):generatedAt 2026-12-02T18:46:10.027Z,ok=true,debugPort 9363,foregroundViolation=false,pageErrors=[],consoleErrorSamples=[],allowedPageErrors=[];workflowEndToEnd 各项 true(mainCanvasRetired / bridgeAvailable / hasCompletedExport / hasEditingProject / hasTimelineRenderRecord / hasCompleteTimelineEvidence / …),assetVoiceFlow 各项 true(hasAssignSuccess=true 等);`scriptAssetGenerationVoiceFlow.hasAutoAssignSuccess=false`(其余 true;报告总 ok 仍为 true,如实记,未判);webviewStartup.skipped=true,skipReason「no <webview> mounted in comfy swap: engine structurally not running in this smoke environment (background packaged smoke does not pull the 17595 sidecar; placeholder panel rendered)」——comfy webview 真启动由本役自起实例补证(见 B、C、E、F)。
6. **装机包含他会话在途改动(如实记,非本轮补修所致)**:`build-mac.sh` 打的是工作树。r2 构建(00:32:41)到 r3 构建(02:42:31)之间,工作树里被改过、且处于未提交状态的非测试应用源文件有:`lib/comfyui/storyboard/storyboard-overview-sync.ts`(00:42:59)、`components/panels/studio/useProductionPlanningActions.ts`(00:47:46)、`electron/rendering/contracts/video-workflow-validators.ts`(00:47:46)、`lib/studio/script-precheck.ts`(00:47:46)、`electron/storage/studio-workflow-store-snapshot.ts`(01:30:15,新件)、`lib/studio/storyboard-table.ts`(01:55:29)、`lib/studio/chapter-generation-storyboards.ts`(02:08:34,新件),以及 `backend/video_use/*.py`、`build/timeline/*.ts`。这就是 asar 与 r2 不同的来源(F-3b 三笔只动 asar 之外的 stage-ui 与一个测试件)。可观察后果一条:画布 storyboardTable 节点载荷清单的台词列与 r2 读数不同——r2 为「「赵四（凶横；音量不高却笃定，字字砸实）：想活命？手脚都快点！误了太一宗的仙舟——你们这群贱皮子，统统填江眼！」 10s · ready」,r3 为「「赵四（凶横）：手脚麻利些。误了太一宗的仙舟，把你们这群贱皮子全填了江眼。」 10s · 大远景」;而存盘分镜表文本未变(storyboardTable 最新条 sha16 a1928a8b5ce2e718、23229 字,两轮同),引擎取数的整章镜清单台词也未变。成因未追(疑与 `storyboard-table.ts` 的在途改动有关,未核);载荷行仍无 `id` 字段(19 行、11 键,`storyboardTable-payload-rows.json`),不影响 F-3b 的路径判定。

## B 实例、审计与存盘纪律

- **起实例前 audit**(`python3 -I -B apps/build/scripts/store_snapshot_guard.py audit`,02:50:56 与 02:50:59 两次):一致 12404/12404,应用未在驾。
- **写前快照**(三道锁;外接盘在,余 409 GB):`snapshot --label p3-1203-r3-pre` → `/Volumes/郑冰津/MA/快照/20261203-025104-p3-1203-r3-pre`,方式 copy,文件 12409,登记 12404/盘上 12404/缺失 0,逐文件校验过,02:51:03→02:53:19;按「只留一份」替换了 `20261203-011203-p3-1202-r16-post`。
- **实例**:自起装机版,pid 18206,`/Applications/漫影工作室.app/Contents/MacOS/漫影工作室 --remote-debugging-port=9888`(仅此一参;环境里无 REMOTE_DEBUGGING* 变量),起于 2026-12-03 02:55:39;sidecar `python -m image_gen.main --host 127.0.0.1 --port 17595` pid 18303;引擎为 sidecar 子进程(pid 18881 → 21880 → 23735 → 24083 → 24415 → 24967,后五个是本役五次停引擎后的拉起)。实例口:9888(调试)、17595/17600(sidecar)、17596(宿主媒体桥)、17001(引擎)、R8 会话口 54733。进画布:宿主页真实点项目卡「道劫」(02:56:22.6)→ 真实点「进入工作流」(02:56:28.6)→ 直接落在 ComfyUI 画布视图 → 引擎起、webview 挂上(guest timeOrigin 1796237801487.5=18:56:41.487Z),8 节点、章 chapter-001、ds {scale 0.273, offset [19,207]}。全程未碰 Chrome for Testing(pid 51242,9222)与别的会话进程(pid 65304 `xingchi-bridge.py` 18517、pid 43487 55343)。
- **日志基线**(02:56:01,先 wc -l):sidecar `logs/sidecars/image-gen-20261203-025544.log` 7 行(收摊时 1049 行,全量分类读毕,见 I);`logs/diagnostics/diagnostics-2026-12-02.jsonl` 158 行(收摊时 172 行,新增 14 行全文已读);`comfyui/logs/engine.log` 381568 行(收摊时 383038 行);`app.log` 2 行(收摊时仍 2 行)。`~/Library/Application Support/漫影工作室` 是指向 `/Users/zhengbingjin/Project/IP/漫影工作室` 的符号链接。
- **存盘写入记录(如实)**:
  - 本役**未直接写** IP/MA 存盘;`store/studio-workflow` 全程 5 次 audit 均一致(见 I);chapter-001 条目未变(存盘只读探针:storyboardTable 4 条、最新 work-1793080128496-k635mm sha16 a1928a8b5ce2e718;scriptDraft 10 条、最新 work-1796213435777-gfl14t sha16 cbfe76b7d3fe428e——与 r2 收摊读数逐项同);本轮无任何保存、人审、导出类操作。
  - 我起的实例在**启动后约 40 秒由 App 自身重写**了 `IP/MA/store/` **根层** 6 件 `director.json / editing.json / overview.json / sclass.json / self-media.json / tts.json`(02:56:19;大小逐件不变 1801 / 315357 / 32317 / 678 / 153 / 254 B;`git hash-object` 与 IP/MA git HEAD(49135e3e1)逐件 SAME,IP/MA `git status` 该 6 件干净;只 mtime 变)——与 r2 同一启动行为,不在 guard 清单内,audit 不报。
  - 引擎家 my-nodes 与装机包同步(165 条目 size 同、mtime 更新);`diff -rq` 仍只剩 5 个旧哈希工作台资源件滞留引擎家(与 r2 同,`mynodes-diff.txt`)。
  - F-6/文档保存类暂存:本轮未做;`bridge-inbox` 三目录(`stage/`、`stage/stage-doc-save/`、`workbench/`)全程 mtime 未变。
  - 成片件 `exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4` 本轮只读未改(mode 0o605、size 786663295、mtime 2026-12-02 19:43:36 收摊后复核同);本轮**未做** chmod 失败态测试。
- **写后快照**(收摊后,三道锁):`snapshot --label p3-1203-r3-post` → `/Volumes/郑冰津/MA/快照/20261203-030413-p3-1203-r3-post`,方式 copy,文件 12409,登记 12404/盘上 12404/缺失 0,逐文件校验过,03:04:13→03:06:38;按「只留一份」替换了本役的 pre 快照。`list` 现仅此一份(另有 11-30 的 `.incomplete-20261130-111412-…` 旧残目录,先于本役存在,未动)。

## C ① F-3b 返回钮(两跑一致才算过)——**过**

量法:自起实例的画布里,把 SIGTERM 对齐在宿主刚发完一次 `GET /comfy/engine/status`(宿主会话 CDP `Network.responseReceived`)之后——宿主 5 s 一轮询(`useComfyEngineSettings.ts:89-95` module 级单 interval、`ComfyCanvasStudio.tsx:268` `statusPollIntervalMs: 5000`),轮询翻「未跑」即卸 webview,对齐后可得接近 5 s 的窗;窗内真实鼠标连点:storyboardTable 节点「详情」→ 降级清单 → 点首行 → 失败面 → 点「◀ 返回镜清单」;全程录 guest/host 网络请求(令牌打码)。截图为 JPEG(窗内 2.5 s 超时)。脚本 `evidence-r3-1203/f3b.mjs`(`deg-fire A|B`)。

| 读数(相对杀引擎 T0 的毫秒) | 跑 A(T0=19:00:17.472Z) | 跑 B(T0=19:01:17.432Z) |
| --- | --- | --- |
| 轮询对齐 | 等到回包 1 ms 即杀 | 等到回包 536 ms 即杀 |
| 点「详情」后 | +96「整章分镜表」+「详情读取中…」;guest `GET /my_daoyan/shot_table?…` +96、`GET /my_daoyan/shot_detail?project=…&chapter=…`(清单路由)+100,均 `net::ERR_CONNECTION_REFUSED` | +114「详情读取中…」;shot_table +114、shot_detail(清单路由)+123,均 CONNECTION_REFUSED |
| 降级清单在场 | +126「整章镜清单」19 行(行 `data-shot-id` 为空串),横幅原文「整章 16 列表格暂不可读(引擎不可达(未启动或网络不通)),已降级为镜清单;镜清单路由亦不可读(引擎不可达(未启动或网络不通)),改用节点载荷清单」;截图 1(+127,95 ms,500,855 B) | +149 同上 19 行、同句横幅;截图 1(+151,93 ms,500,850 B) |
| 点首行后 | +316「详情读取中…」;guest `GET /my_daoyan/shot_detail?project=…&chapter=chapter-001`(无 shot_id=对齐兜底)+316 CONNECTION_REFUSED | +340 同;shot_detail +340 CONNECTION_REFUSED |
| **失败面** | **+344**:标题仍「整章镜清单」,行数 0,原因「引擎不可达(未启动或网络不通)」,**返回钮 1 个:`data-act="back-list"`、文本「◀ 返回镜清单」、rect [57,102,1806,24]、12px rgb(158,197,254)、命中测试过**;截图 2(+345,69 ms,115,213 B) | **+368**:同,钮同(rect 同、文本同);截图 2(+369,68 ms,115,233 B) |
| 真实点返回后 | **+510**(点击后 98 ms)「整章镜清单」19 行回放、横幅同句、无返回钮;正文与点行前逐字相同(bodyText 1740 字,`replaySameAsList=true`);截图 3(+512,65 ms,494,005 B) | **+534**(99 ms)同,`replaySameAsList=true`;截图 3(+536,59 ms,493,967 B) |
| **返回一步是否复取** | 失败面到回放之间(+344→+510)**guest 零 `/my_daoyan` 请求**;下一次 shot_detail 请求在 +673(那是我点第二行) | +368→+534 **零 `/my_daoyan` 请求**;下一次 +689 |
| 回清单后再点另一行 | +673 请求(CONNECTION_REFUSED)→ **+701 失败面仍带返回钮**;截图 4(+701,54 ms,115,246 B) | +689 → **+716 仍带返回钮**;截图 4(+717,53 ms,115,229 B) |
| 宿主 | 窗内 webviewCount 1、toast 0 | 同 |
| 窗口尽头 | 宿主下一次 status 轮询 +4954 → `POST /comfy/engine/start` +4959 → **webview 卸载 +4997** | +4992 → 卸载 +5013 |

- 判定:两跑逐项一致——失败面带「◀ 返回镜清单」、原因可读(无裸 `Failed to fetch`)、真实点返回后清单回放(不复取)、回清单后再点另一行仍有返回钮。**①过**。
- 截图(均已打开看过):`f3b-deg-A-1-degrade-list.jpg`(横幅+#01–#15 行)、`f3b-deg-A-2-failure-face.jpg`(居中「◀ 返回镜清单」+「引擎不可达(未启动或网络不通)」横幅)、`f3b-deg-A-3-after-back.jpg`、`f3b-deg-A-4-failure-face-row2.jpg`;B 跑同名 `-B-` 四张。
- 重挂后(webview 卸载→引擎拉起→重挂):A 跑后 12.99 s 回来(timeOrigin 1796238030460.3,引擎 pid 21880),B 跑后 14.04 s(1796238091476.4,23735);每次重挂节点数 8、ds {0.273,19,207} 不变、序列化长度恒 125168 B 而 sha 互异(439af159… / 1d55cde6…;差在哪些字段未比对)。
- 码位对照(装机 detail.js 与 HEAD 同):失败面给钮的条件 `detail.js:1169`(mode 为 shot 或 needAlign 且 `listReturnHTML(current)` 非空),返回钮 HTML `:470-473`,回放 `returnToList` `:1259-1267`(只 render 不取数)。

## D ② 评审残留②——**过(两跑一致)**

量法:引擎在时真实点 storyboard 节点「详情」开整章镜清单(行带 id)→ 对齐轮询后杀引擎 → 真实点首行 → 失败面须带返回钮 → 真实点返回 → 清单须在。脚本 `f3b.mjs`(`res-open` → `res-fire A|B`)。

| 读数(相对 T0) | 跑 A(T0=19:01:47.435Z) | 跑 B(T0=19:02:07.430Z) |
| --- | --- | --- |
| 前置(引擎在) | 「整章镜清单」19 行,id `sb-chapter-001-001…`,`GET /my_daoyan/shot_detail?project&chapter` 200,开层 +160 ms | 同,200,+162 ms |
| 点首行 | +97 **「单镜详情」失败面**:原因「引擎不可达(未启动或网络不通)」,**返回钮「◀ 返回镜清单」在**(rect [57,102,1806,24]);guest `GET …/shot_detail?…&shot_id=sb…` +97 CONNECTION_REFUSED;截图 2(+101,51 ms) | +100「详情读取中…」→ **+127 失败面带返回钮**(同 rect);截图 2(+128,52 ms) |
| 真实点返回 | **+247**(点击后 98 ms)「整章镜清单」19 行带 id 回放、无返回钮;正文与下钻前逐字相同(bodyText 1661 字,`replaySameAsOriginalList=true`);**+97→+247 零 `/my_daoyan` 请求**;截图 3(+250,66 ms) | **+279**(102 ms)同,`replaySameAsOriginalList=true`;**+127→+279 零请求**;截图 3(+282,72 ms) |
| 回清单后再点另一行 | +411 请求(CONNECTION_REFUSED)→ **+439 失败面仍带返回钮**;截图 4 | +451 → **+477 仍带返回钮**;截图 4 |
| 宿主 / 窗口尽头 | toast 0;轮询 +4991 → 卸载 +5032 | toast 0;+4995 → 卸载 +5095 |

- 截图(已看过):`f3b-res-00-list-open.jpg`、`f3b-res-A-2-failure-face.jpg`(「单镜详情 chapter-001」+返回钮+原因)、`f3b-res-A-3-after-back.jpg`(19 行带 id 清单)、`f3b-res-A-4-…`;B 跑同名。
- 重挂后:A 跑后 15.00 s 回来(timeOrigin 1796238122439.2,引擎 24083),B 跑后 15.01 s(1796238142439.6,24415)。
- r2 D.4 坐实的「单镜失败面无返回钮、19 行清单被顶掉」在本包已不复现。

## E ③ 回归快确认:AC13①–⑤、AC-P4①②——**过**

量测窗 18:58:01→18:59:27Z(本地 02:58:01–02:59:27):两次真实点「打开工作台」、一次对导出键真实点击、两次真实点 ✕ 关层;**本轮未做节点拖拽**。窗前在 guest localStorage 置调试键 `manying.workbench.debugOpen=1`(经 `__myStagePatch` 令节点 6 重渲后钮启用;节点 6 尺寸 760×508→760×474;键 24→25),窗后摘除(键 25→24、尺寸回 760×508、钮回禁用「本机暂未开放」);视口全程未动。AC13 基线取在置键之后。

- ① **不离开画布——过**:guest `performance.timeOrigin` 1796237801487.5 在 base2 / open1 / closed1 / closed2 / final 五点恒定;webviewCount 1;宿主 epoch 标记 `r3-1796237822302` 关层后仍在(宿主未重载)。
- ② **工作流同一份——过**:`graph.serialize` sha16 c7980f3476797f1e(raw=stripped,125168 B)窗内四点恒定;摘键后回到置键前的 d95b130e52a4482a(与开机读数逐字同——整轮没改到工作流)。
- ③ **视口不动——过**:ds {scale 0.273, offset [19,207]} 全程(含五次 webview 重挂前后)恒定。
- ④ **零切换——过**:engine.log 行数 381813→381814(多 1 行是 `[FreeVideo] Private file cleanup: 0 files, 0.0 MB.` 周期维护行,非开单),`[MY开单]` 791→791;画布章恒 chapter-001。
- ⑤ **打开零写入——过**:13 面(size+mtime)快照 `pre-ac13`(02:58)对 `post-ac13`(02:59):IP/MA store(39162 条)/ exports / remotion / app.remotion-studio / 引擎六面 / IndexedDB / Session Storage **0 差异**;Local Storage 仅 leveldb 压缩换文件(008714.log → 008718.log+008719.ldb、LOG、MANIFEST);键级:宿主源 31=31 逐键值同(receipts 键 `mystudio-comfy-action-receipts-v1` 两次读均为 `{"queueId":"e95450aa…","ids":[]}`)、guest 源 25=25 逐键同。
- **AC-P4①——过**:app.log 窗内无新增(全程 2 行:1 空行 + DevTools listening;本轮五次 webview 挂载/重挂均无 r2 那种 mojo「Message rejected」行);诊断自基线新增 14 行全文已读——6 行「Asset batch-match started/completed」(role/scene/tool,进项目时 18:56:27Z,debug/info)+ 3 条 `comfyAction.dispatch`(item 1 final-video-open @18:57:07.436Z;item 2 workbench-open @18:58:02.430Z;item 3 workbench-open @18:58:57.431Z)+ 退出瞬间 4 行 TTS 健康探针(`127.0.0.1:17593 /health` fetch failed,19:03:54.067–.070Z,SIGTERM 竞态)+ 1 行「sidecar image-gen 退出 code=0 signal=null」;无 Studio 代理类条目。实例 LISTEN 口只有 9888 / 17596 / 54733 / 17595 / 17600 / 17001;别人的 55343 / 18517 未动。
- **AC-P4②——过**:宿主视图文案恒为「音频参考驱动 5 分镜视频生成 · 4/6 · 缺：分配角色音色」,宿主 `[role=dialog]` 0,两次关层加载遮罩 0 命中。
- 开层读数(供第四期对照,与 r2 同):开#1 点击 18:58:01.696Z → +123 ms iframe interactive → +273 ms 英文「No chapter loaded」→ **+1323 ms** 中文「本章工作台未能打开」;开#2 点击 18:58:55.879Z → +1921 ms 中文拒答态;宿主 toast 每开恰 1 条、type=error、文本「工作台未能打开:原因见工作台内说明」(17 字、1 行;18:58:02.478Z→18:58:06.626Z / 18:58:57.440Z→18:59:01.584Z),22 行清单只在工作台内(`pre` 830 字 22 行全可见,clientH 496 = scrollH 496);guest 自绘错误条同句(z 100000,12px);拒答态导出键 `button.ov-wb-export` disabled=true、title「本章工作台未能打开,没有可导出的工程(原因见工作台内说明)」、rect [1809,988.6,74,30.4]、opacity 0.45、cursor not-allowed,两次打开逐字同;对它真实点击(18:58:29.257Z)后 12.07 s 窗内宿主 toast 0、guest toast 0、`POST /comfy/bridge/workbench/project` 0 次;宿主加载遮罩仍闪(开#1 48 ms、开#2 2 ms,两次关层 0);拒答态工作台内仍有一行英文说明「The workbench shows this chapter's assets only, never saves chapter data to the browser, and saves edits through the app.」(D-6 只记录不修)。

## F ④ R8 抽查一次(包变了)——**过**

- 真实点 remotionProduction 节点「打开预看成片」(18:57:03.361Z):+114 ms「正在读取本章成片清单…」→ **+5133 ms** video 出现、+5150.3 ms loadedmetadata / canplay(等宿主 5 s tick,与 r2 再开同量级);层「预看成片 · chapter-001」,面板 [24,24,1872,1002];video `http://127.0.0.1:54733/c1a2e267…/fv-0-62f96493`,3840×2220,duration 210.791667 s,readyState 4,paused,autoplay false,controls,buffered [0,3.547],error null;版本条「当前版 道劫EP01-断剑为谁而鸣-4K.mp4 · 2026-12-02 19:43 · 750.2 MB」,「上一版」disabled(本机仅一版);媒体 GET 两条均 206(`bytes 0-786663294/786663295`、`bytes 12582912-786663294/786663295`,随后 ERR_ABORTED=播放器缓冲够后自取消);宿主 toast 0。
- **真实播放**:真实点原生播放钮 → currentTime 0→3.23(采样 14 行,3.286 s),截图时 ct 4.255 仍在播(buffered [0,18.157]),再真实点一下暂停于 ct 4.348;截图 `r8-play1-02-playing.png`。
- 真实点 ✕ 关层(18:57:30.013Z);零写:13 面快照 `pre-r8` 对 `post-r8`(覆盖开+播+暂停+关)**TOTAL_DIFF_ENTRIES=0**(连 Local Storage 文件级都无差异)。
- **sidecar 日志 `/comfy/bridge/final-video` 无 400**:全程(1049 行)`POST /comfy/bridge/final-video` 200 ×1、**400 ×0**;`GET /comfy/bridge/final-video?…requestId=…` 404 ×5(宿主暂存落地前的按秒重试)+200 ×1。

## G 附加点验(派单①–⑤之外,顺手量;不改变①–⑤判定)

1. **表格态右栏读取失败说人话**(评审意见③的真机对照)——过:引擎在时真实点 storyboardTable「详情」→「整章分镜表」19 行×16 列(表头:镜号/场次/画面描述/视频描述/时长/景别/运镜/动作/朝向/空间关系/情绪/台词/旁白/音效/关联资产/绑定参考;`GET /my_daoyan/shot_table` 200);对齐轮询后杀引擎(T0=19:03:17.433Z)→ 真实点表格首行 → **+104 ms 右栏 `[data-live="shot-pane"]` 显示「引擎不可达(未启动或网络不通)」**(不是裸 Failed to fetch),左表仍在 19 行、选中行 `sb-chapter-001-001`;右栏无返回钮(表格态设计如此:表没被顶掉,不存在死胡同);宿主 toast 0;webview 卸载 +5030。截图 `tbl-00-table-open.jpg`、`tbl-fire-A-pane.jpg`(已看过)。脚本 `tbl.mjs`。只跑一跑。
2. **机器例照跑**(退出实例后,对工作树;所测文件 `git status` 干净;不在派单清单内,只作旁证):
   - `cd apps/backend/comfyui/my_nodes/web/stage-ui && node --test *.test.mjs` → **tests 100 / pass 100 / fail 0**(131.6 ms;`test-stage-ui.log` 全读);含「F-3b 真机形态(行为例)」「F-3b 残留②(行为例)」「F-3b 边界(行为例)」「F-3/F-3b showRequest catch 分支源码契约」四例与 F-2 七例。
   - `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/config/build-scripts.test.ts` → **Test Files 1 passed / Tests 97 passed**(16.70 s;`test-vitest-build-scripts.log`)——只跑了 D-10 这一件,**不是** vitest 全量相关集(派单未列,未跑)。
   - 跑后 audit 仍一致、13 面对 `post-quit` 0 差异。

## H 顺带发现(不判,供记账)

1. **停引擎测试法的真实窗口**:宿主在引擎死后第一次 status 轮询即卸 webview(五次读数:轮询 +4954/+4992/+4991/+4995/+4992 ms,卸载紧随其后 +36…+100 ms);r2 记的「0.95–4.9 s 即卸」是没对齐轮询时的随机相位。对齐后窗≈5 s,足够连点并截 4 张图(全部读数在杀后 0.72 s 内完成)。
2. **sidecar 崩溃守卫被我连杀触发过一次**:第四次杀后 sidecar 打「comfy-engine: 崩溃守卫熔断(15 分钟内已拉起 3 次),停止自动重启」(日志 L822;`engine_manager.py:3107-3136`,15 分钟窗内限 3 次),但宿主的 `ensureServiceRunning` 显式 `POST /comfy/engine/start` 照样把引擎拉起(`restart()` 会清 `_restart_times`,`:3100`),所以第五次又是 sidecar「自动拉起」(L965)。守卫态只住 sidecar 进程内存,sidecar 已 code=0 退出,无残留。真实用户不会 3 秒内连杀引擎,不构成问题;记下以免下次读到这行误会。
3. 媒体读句柄:本轮 R8 只开一次(两次被中止的续传),应用 pid 18206 对 4K 成片件的读句柄退出前 3 个、退出后 0——与 r2「每中止一次续传多留一个读句柄」(`media-bridge-server.ts:218/:228`)的观察相符。
4. R8 会话口 54733 在关层后仍听到退出为止(与 r2 同)。
5. `POST /comfy/bridge/reference` 400 ×66 全在引擎启动窗(日志 L15–L84),其后 200 ×179、400 ×0——已归档的「引擎不在 400 无退避」,非本轮判项。
6. webview 每次重挂都让引擎重开一次工作流(engine.log `[MY开单]` 本轮 +17 行:六次挂载各「路由已挂载」+「named-temp-refreshed」,五次随后「kept-modified」),序列化 sha 每次重挂都变(差在哪些字段未比对,未量)。
7. 证据里的令牌:本轮 3 个读数件(`r8-old-src-last.json`、`r8-open1-log.json`、`r8-open1.stdout`)曾含 R8 媒体桥能力令牌全文,已就地打码为前 8 位(`c1a2e267…`);该会话随实例退出已失效。**上一轮 `evidence-r2-1203/` 里有 13 个件仍含 r2 媒体桥令牌全文**(`r8-url-old.txt`、`r8-url-new.txt`、`r8-newsrc.json`、`r8-old-src-open1..5.json`、`r8-open1-log.json`、`r8-open4-log.json`、`r8-open5-log.json`、`r8-open4.stdout`、`r8-open5.stdout`)——不是本役本轮的件,未动;它们尚未入 git(`git ls-files` 该目录 0 件),入库前建议打码(会话同样早已失效)。
8. A.6 所记:装机包含他会话在途改动,载荷清单台词列与 r2 不同。

## I 收摊核对

- **实例退出**:03:03:54.065 本地(19:03:54.065Z)对 pid 18206 发 SIGTERM,0.4 s 后退出(19:03:54.468Z);退出前实例树 pids=[18206,18218,18219,18244,18303,18544,24967,24968,25051],应用退出后**遗留子进程 0**(sidecar 自行收摊:日志末三行「收到退出信号,收摊:放端口 → 停引擎 → 释放锁」「shutdown complete」「[exit] code=0 signal=null」;诊断「sidecar image-gen 退出 code=0 signal=null」),无需补发信号。
- **端口**:9888 / 17001 / 17595 / 17596 / 17600 及 R8 会话口 54733 退出后 0 listener;全机 LISTEN 表里无任何漫影/sidecar/引擎口;漫影主进程 0(`post-quit-checks.txt`)。Chrome for Testing(pid 51242,9222)、pid 65304(18517)、pid 43487(55343)仍在、未动。
- **存盘写锁**:`store/studio-workflow/.storage-write-lock.json` 不存在,store 下无 *.lock* 残留。
- **审计**(共 5 次,全部「一致 12404/12404」):02:50:56 与 02:50:59(起实例前);03:04:12(退出后,对照 r3-pre);03:06:38(写后快照后,对照 r3-post);03:09:51(机器例跑完后,末次)。
- **成片件**:mode 0o605、size 786663295、mtime 2026-12-02 19:43:36(本轮未动);机器上无进程再持有它。
- **调试键**:guest localStorage `manying.workbench.debugOpen` 已摘(25→24);视口 ds 未动;节点 6 尺寸回 760×508;工作流 sha 回到开机值 d95b130e52a4482a。
- **删文件**:本轮未删任何文件(唯一接近的是把自己刚生成的 `__pycache__` 编译缓存目录清掉,属自建临时物)。未动任何用户文件、快照残目录、他会话进程。
- **工作树**:`git status --short` 开工 90 条 → 收摊 90 条,逐行相同;HEAD 仍 8fc294d4e。本役只新增本文件与证据目录内容(证据目录在 `.gitignore:135` 的 `.trellis` 忽略范围内,未 add 未提交)。
- **sidecar 日志全量分类**(1049 行:访问日志 1036 行逐行归入 method/path/status,非访问 13 行全列;`sc-summary.txt`):`GET /comfy/bridge/storyboards` 200 ×186、`POST /comfy/bridge/reference` 200 ×179 / 400 ×66、`GET /comfy/engine/status` 200 ×96、`/comfy/bridge/actions` 200 ×90、`/comfy/bridge/writebacks` 200 ×90、`POST /comfy/bridge/storyboards` 200 ×90、`GET /comfy/workflows/repo…json/content` 200 ×79、`OPTIONS /comfy/bridge/storyboards` 204 ×65、`GET /comfy/jobs/<5 个 job>` 200 ×56、`GET /comfy/bridge/final-video` 404 ×5 / 200 ×1、`GET /comfy/bridge/workbench` 200 ×5 / 404 ×2、`POST /comfy/engine/start` 200 ×5、`POST /comfy/bridge/actions` 200 ×3、`/actions/ack` 200 ×3、`POST /comfy/bridge/workbench/context` 200 ×2、`POST /comfy/bridge/final-video` **200 ×1 / 400 ×0**、`OPTIONS` 204 合计 9、`GET /comfy/engine/remote` 200 ×2、`/health` 200 ×2、`/comfy/plugins` 200 ×1;非 2xx 共 73 行=reference 400 ×66(启动窗 L15–L84)+ final-video GET 404 ×5(L232–L243)+ workbench GET 404 ×2(L337–L338);非访问行 13=启动 5 行 + 「检测到引擎退出,自动拉起」×4 + 「崩溃守卫熔断…」×1 + 收摊 3 行。
- **engine.log**:381568 → 383038 行(+1470,五次引擎重启的启动日志);`[MY开单]` 788 → 805(+17,全是 webview 挂载/重挂的开单回执,见 H.6),已逐条读过。

## J 未量 / 未做清单

| 项 | 态 | 原因 |
| --- | --- | --- |
| build-mac.sh exit=0 | 未独立看到 | 包装脚本自身日志盘上未找到;取派单所述;哈希判据为真 |
| vitest 全量相关集、F-10 收官门整条 | 未跑 | 派单未列(只单跑了 build-scripts.test.ts 一件作旁证) |
| AC-R8-2 两版切换、R8 再开旧 URL 失效、R8 失败态 | 未量 | 派单只要求 R8 抽查一次(开→播→关、无 400) |
| F-2 真机连审两镜 | 未量 | 派单未列;且人审禁代点、本章 19/19 已审 |
| F-6 改一字保存→复原 / 受理文本读回 | 未量 | 派单未列;r2 E.3 的码证(会把 19 镜翻回待审且复原不回)未变 |
| 评审所记「对齐兜底 alignIndex 恒 0」「行数不符回放到旧清单」两处边界 | 未量 | 派单未列;且前提是「浮层开着时引擎恢复」——本机 webview 在引擎死后 ≤5 s 即卸载,真机不可达 |
| 节点拖拽(AC13 上一轮有) | 未做 | 本轮回归只做开/关工作台与导出键点击 |
| webview 重挂后序列化 sha 互异的字段 | 未量 | 只知长度恒 125168 B、节点数与视口不变 |
| 载荷清单台词列与 r2 不同的成因 | 未核 | 只记现象与在途改动清单(A.6) |

## K 对 r2 读数的更正

r2 报告 A.3 写「钥匙串该身份 SHA1=1CBD… == defaults」,当时用的命令是 `security find-codesigning -c … -p`,**该子命令并不存在**(`security: unknown command "find-codesigning"`),stderr 被吞,实际打出来的那一行只是 `defaults read` 的值——r2 的钥匙串一项没有真正读到钥匙串。本轮用 `security find-identity -v -p codesigning` 实测,钥匙串里确有 `1CBD97974CA484ED534353BB1F651CFC8EC03973 "Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T)"`,与 defaults、electron-builder 日志 identityHash 三处同值——**r2 的结论不变,证据表述以此更正**。另:r2 的冒烟报告读数写「pageErrors []」与实件相符(本轮件同为 `pageErrors: []`);r2「外部播放器进程 93 条」的粗读本轮同值(93),仍未逐一核对进程名,不作强证。

## L 证据位置(均在 `.trellis/tasks/12-01-stage-canvas-phase3-migration/research/evidence-r3-1203/`,142 件 51 MB)

- 脚本:`f3b.mjs`(停引擎点验主探针)、`f3bsum.py`、`tbl.mjs`(表格态附加点验)、`r8.mjs / r8-step.mjs / r8-play.mjs / r8sum.py`、`open.mjs / close.mjs / exportclick.mjs`(AC13 与第四期对照)、`canvas.mjs`、`debugopen.mjs / debugremove.mjs`、`snapfaces.py / snapdiff.py / store-probe.py`(13 面快照/比对/存盘只读探针)、`host.mjs / g.mjs / targets.mjs / discover.mjs / pollcheck.mjs` 与 `js-*.js`、`launch.mjs / quit.mjs`、`lib.mjs / cdp.mjs`、`logsum.py`(均为 r16 件改路径与标签的自持副本,原件未动)。
- F-3b 读数与截图:`f3b-deg-fire-A-log.json`、`f3b-deg-fire-B-log.json`、`f3b-res-open-A-log.json`、`f3b-res-open-B-log.json`、`f3b-res-fire-A-log.json`、`f3b-res-fire-B-log.json`、`f3b-wait-back-final-log.json`(前四次 wait-back 的输出只在会话记录里,数值已抄进 C/D)、`f3b-deg-A-1..4-*.jpg`、`f3b-deg-B-1..4-*.jpg`、`f3b-res-00-list-open.jpg`、`f3b-res-A-2..4-*.jpg`、`f3b-res-B-2..4-*.jpg`;附加:`tbl-open-log.json`、`tbl-fire-A-log.json`、`tbl-00-table-open.jpg`、`tbl-fire-A-pane.jpg`。
- R8:`r8-open1-log.json`、`r8-play1-log.json`、`r8-old-src-last.json`(令牌已打码)、`r8-open1-01.png`、`r8-play1-01-controls.png`、`r8-play1-02-playing.png`。
- 回归:`ac13-open1-log.json`、`ac13-open2-log.json`、`ac13-open{1,2}-{guest,host}.png`、`exportbtn-open{1,2}.json`、`wbdetail-open1.json`、`exportclick-log.json`、`canvas-r3-*.json`(10 份)、`host-ls-{pre,post}-ac13.json`、`guest-ls-{pre,post}-ac13.json`、`engine-loglines-{pre,post}-ac13.txt`、`debugopen.json`、`debugremove.json`。
- 纪律与收摊:`guard-snap-pre.log`、`guard-snap-post.log`、`guard-audit-post-quit.log`、`guard-audit-post-snap.log`、`guard-audit-final.log`、`guard-list.txt`、`snap-faces-{pre-launch,pre-r8,post-r8,pre-ac13,post-ac13,post-all,post-quit,final}.json`(`post-quit` 无扩展名件是 `snap-faces-post-quit.json` 的同内容重复件,未删)、`store-{pre-launch,post-quit}.json`、`storyboardTable-payload-rows.json`、`launch.txt`、`quit-18206.log`、`post-quit-checks.txt`、`loglines-baseline.txt`、`loglines-final.txt`、`sc-summary.txt`、`app.log`、`git-status-{start,end}.txt`、`mynodes-diff.txt`、`smoke-report-leaves.txt`、`test-stage-ui.log`、`test-vitest-build-scripts.log`。
