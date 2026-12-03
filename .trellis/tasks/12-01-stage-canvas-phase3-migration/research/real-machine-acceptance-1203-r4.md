# 第三期收尾后装机真机复验读数(1203-r4;复验员原文,未截断)

- 役:真机复验员(第三期收尾八笔落库并重装之后;派单清单 ①装机核对 ②回归 AC13①–⑤/AC-P4①②+F-3b ③桥动作 ④R8 预看成片 ⑤新文案 ⑥返回钮边界 ⑦收摊)。口径沿 r1–r3:装机版、自起实例带调试口、按自起 PID 优雅退出;不碰 Chrome for Testing 与别的会话的漫影实例;禁删文件;日志先 wc -l 再读全;令牌只报前 8 位;人审只能用户本人点击;同一思路两败停手;不硬凑,未量就写未量。每做一步界面操作前探 HIDIdleTime,≥120 秒才动手;空闲不足 120 秒=用户回机,立即收摊。
- 时间窗:2026-12-03 12:05:34(开工探查)→ 12:16:51(末次 audit);文中时刻为本地时(=UTC+8),带 Z 的为 UTC。
- **一句话结论:①装机核对过;②–⑥全部未量——起实例前(写前快照还在跑时)键鼠空闲从 9322 秒骤降到 0.2 秒并持续,物理鼠标 G502 X 在发事件、锁屏被解开、最前台从 loginwindow 换到 Google Chrome 再到 ZCode,即用户回机;按纪律立即收摊,实例从未启动,一项界面操作都没做。** 机器例与装机包内容核对(只读、无界面)照做了,标为旁证。
- 代码位:开工 HEAD=254f82efb(11:21:49,docs);本役期间另一会话提交一笔 0c75b8701(12:07:05,docs/错题集两件,`git diff --stat 254f82efb HEAD -- apps` 为空=apps/ 零改动),收摊 HEAD=0c75b8701。本轮代码提交最新一笔 df3eba053(10:39:35)早于 12:01 的构建;b4817ecf4、1bf807e4f 均为 HEAD 祖先(`git merge-base --is-ancestor`)。本役未改仓库任何源码;`git status --short` 开工 100 条、收摊 100 条,逐行相同(`git-status-start.txt` 对 `git-status-end.txt` / `git-status-final.txt` 三份 diff 为空)。

---

## A ① 装机与打包核对——**过**

1. **装机 asar 与构建产物 asar 同**:两者 sha256 均为 `11ac2d2011131113c07f075b59de88515f5fd3bc7c475334a86e91ef8e0dbfea`(**前 16 位 `11ac2d2011131113`**),`/Applications/漫影工作室.app/Contents/Resources/app.asar` 对 `apps/release/build/mac-arm64/mac-arm64/漫影工作室.app/Contents/Resources/app.asar`,`cmp` 逐字节同(CMP=SAME);286,521,993 B;两者 mtime 均为 2026-12-03 12:01:22。与 r3 装机 asar(c2b900f6…)不同——包确实换了。因哈希一致,派单的「哈希不同→再等静默窗重跑 build-mac.sh 一次」授权条件**未触发,未重跑**。证据 `install-check.txt`。
2. **包内时间链**:Info.plist 12:01:22(4042 B,CFBundleShortVersionString=0.0.3)→ 主程序二进制 12:02:54(53,008 B)→ zip 12:03:13(495,331,886 B)→ dmg 12:03:17(499,631,837 B)→ blockmap 12:03:31 / 12:03:35、latest-mac.yml 与 builder-debug.yml 12:03:35 → 装机冒烟报告 12:05:03。
3. **构建件日志(盘上有的)**:
   - `apps/release/build-logs/electron-vite-build-20261203040101708.log`(mtime 12:01:04;先 wc -l=2234 行,202,665 B;全量分类:2206 行是产物体积行,其余 28 行全部打出读毕,`vite-build-log-classify.txt`):main `✓ 1184 modules transformed` `✓ built in 469ms`、preload `✓ 56 modules` `✓ built in 16ms`、renderer `✓ 5176 modules` `✓ built in 1.51s`(末行 L2234);含 error/fail/warn 字样的非产物行只有 5 行 `[INEFFECTIVE_DYNAMIC_IMPORT]`(L19 / L21 / L23 / L25 / L2232,与 r2、r3 同类既有提示),**无 error 行**。对 r3 构建日志 `…20261202184211847.log` 做 diff:215 行差异,全是耗时与体积/哈希文件名(main index.cjs 9,905.85→9,907.95 kB;preload 322.29→322.11 kB;renderer 模块数 5174→5176;index css 728.90→728.94 kB 等)。
   - `apps/release/build-logs/electron-builder-20261203040101708.log`(mtime 12:03:17;wc -l=17 行,全文读毕):electron-builder 26.15.3,appOutDir=`release/build-staging-mac-arm64-20261203040101708/mac-arm64`,L12 `signing … identityName=Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T) identityHash=1CBD97974CA484ED534353BB1F651CFC8EC03973 provisioningProfile=none`,L13 notarization 显式关,zip / DMG / 两个 block map 均出。
   - 另见今天更早一次构建的同名对 `…20261203015745239.log`(vite 2234 行 09:57:49、builder 17 行 10:00:00)——不是本轮装机的那次,**未读**,不下结论。
4. **exit=0**:`build-mac.sh exit=0` 取自派单,**未经本役独立看到**——`apps/build/packaging/build-mac.sh` 自身无 tee / 重定向落盘(全文 grep 只命中 pgrep 行 L47–51、L84,`build-mac-log-search.txt`),本轮窗口内盘上新增的日志只有上述两件构建件日志;冒烟报告 generatedAt=2026-12-03T04:05:03.537Z 且 ok=true 在盘。
5. **签名与证书(三处同值)**:`codesign -dvv` → Identifier=com.my.manying-studio,Format=app bundle with Mach-O thin (arm64),Signature size=4801,Authority=Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T)(其下 Apple WWDR / Apple Root CA),TeamIdentifier=YP3DC9ZQ9W;`codesign --verify --deep --strict /Applications/漫影工作室.app` **exit 0**;钥匙串 `security find-identity -v -p codesigning` → `1) 1CBD97974CA484ED534353BB1F651CFC8EC03973 "Apple Development: …(2S7LD6C28T)"`、`1 valid identities found` == `defaults read com.my.manying-studio.build MacDevelopmentSigningCertificateSHA1` == electron-builder 日志 identityHash。证据 `codesign.txt`、`keychain-identity.txt`。
6. **装机冒烟报告** `apps/output/automation/desktop-smoke-report.json`(先 wc -l=1956 行;按「每个叶值一行」转储成 1412 行全文读过,`smoke-report-leaves.txt`):command=`npm run smoke:desktop`,appBin=装机二进制,userDataDir=隔离临时目录 `mystudio-installed-smoke-Fypecb`,debugPort 9363,mode background,**ok=true**,foregroundViolation=false(focusSamples ×4 前台均为「微信」pid 760),pageErrors=[],allowedPageErrors=[],`webviewStartup.consoleErrorSamples=[]`;workflowEndToEnd 各项 true(mainCanvasRetired / bridgeAvailable / hasCompletedExport / hasEditingProject / hasTimelineRenderRecord / hasCompleteTimelineEvidence / …;workflowParityReport 两条 warning=mediaTask.evidence.missing、evidence.seededOnly);assetVoiceFlow 各项 true(hasAssignSuccess=true、audioReadyState 4);`scriptAssetGenerationVoiceFlow.hasAutoAssignSuccess=false`(其余 true,与 r3 同,如实记,未判);`webviewStartup.skipped=true`,skipReason 同 r3(后台冒烟不拉 17595 sidecar,渲染占位面板)。顺带一条(冒烟报告自己的读数,不是我的真机读数):`workflowStages.stages[4].bodyTextSample` 以「返回\n\n正在确认引擎状态(本地服务未就绪,正在尝试拉起)…」开头——画布占位页上已有「返回」钮(0f2a10a74 所加)。
7. **装机内容对源码(只读)**:
   - `Resources/backend/` 逐件 sha16 对 `git show HEAD:` **全同**(`installed-vs-head.txt`):`comfyui/my_nodes/web/stage-ui/detail.js` 43c17f4c506328e0(≠r3 的 6f55447c960738a2=6cee43883 改过)、`doc.js` 449b2b7d6fa26edc(同 r3)、`detail.test.mjs` afdafcbca1164ede、`doc.test.mjs` 1190978224b46974(同 r3)、`comfyui/bridge_sidepanel.py` 52db762c2ec2bb16、`comfyui/bridge_actions.py` 092fd76e57c94937(同 r3)。
   - asar 布局(`asar_tool.py list`):顶层只有 `package.json / node_modules / out`,24,758 条;`out/main/index.cjs` 9,907,951 B(包内偏移 123403118)、`out/preload/index.cjs` 322,119 B、`out/renderer/assets/` 2191 件。`Resources/build/smoke/run-visible-workflow-smoke.mjs` 不在装机包内(df3eba053 改的是仓库侧冒烟脚本,由 npm 从仓库跑)。
   - **条目1(快轮询)在包**:装机 renderer 分片 `out/renderer/assets/ComfyCanvasStudio-Cipawnt8.js`(476,907 字符)里 `startSidebarActionPolling` 出现 2 处——定义 `function startSidebarActionPolling(consume, intervalMs) { let inFlight = false; let stopped = false; const tick = async () => { if (inFlight || stopped) return; … } … tick(); const timer = window.setInterval(() => void tick(), intervalMs); return () => { stopped = true; window.clearInterval(timer); }; }`(@443973)与调用点 `return startSidebarActionPolling(consumeSidebarActions, 500)`(@463529);同一分片里 5 秒 tick 原样:`const timer = window.setInterval(() => void tick(), 5e3);`,依赖表 `[client, hasBridge, consumeSidebarActions]`,其后紧跟新 effect `(0, import_react.useEffect)(() => { if (!hasBridge) return; return startSidebarActionPolling(consumeSidebarActions, 500); }, [hasBridge, consumeSidebarActions]);`。证据 `asar-renderer-polling.txt`。源码位对照:`comfy-canvas-bridge-actions.ts:95-131`(在途锁 :102、finally 释放 :119-123、挂载即首拍 :125、卸载清定时器 :127-130),`ComfyCanvasStudio.tsx:49`(import)/`:414`(5000 间隔)/`:421-425`(新 effect)。
   - **条目2(读句柄)在包**:装机 main 包 `out/main/index.cjs` 的媒体桥处理函数(定位串 `bytes */` 全包 ×1,@116948)里 206 分支为 `(0, node_stream.pipeline)(node_fs.default.createReadStream(absolutePath, { start: range.start, end: range.end }), res, () => {});`,200 分支为 `(0, node_stream.pipeline)(node_fs.default.createReadStream(absolutePath), res, () => {});`;全包 `.pipe(res` **0 处**,`.pipe(` 3 处全在别处(studio-proxy 升级管的 `upstreamSocket.pipe(socket)` / `socket.pipe(upstreamSocket)`、表单上传的 `formData.pipe(req)`)。证据 `asar-main-media-bridge-handler.txt`、`asar-main-media-bridge.txt`、全文抽取件 `main-index-cjs-extract.tmp`。源码位对照(工作树):`media-bridge-server.ts:4`(import pipeline)/`:226`(206 分支)/`:236`(200 分支)。
   - **新文案在包**:装机 renderer `out/renderer/assets/studio-CgjoZPMp.js`(2,340,791 字符)@1973011 整句 `if (source === "canvas") throw new Error("画布文本域只接受分镜表文本（与 App 工作台节点「编辑」浮层同一格式），不接受 JSON（Remotion 分镜源数据）：JSON 保存的是重新序列化后的分镜表，画布读回校验对它恒不一致。请粘贴分镜表文本保存；分镜 JSON（Remotion 分镜源数据）目前没有直接编辑的入口");` ×1;旧末句「分镜 JSON 不在画布改」在 `out/renderer` 全部 js/css/html **0 处**。证据 `asar-renderer-copy.txt`。源码位:`useWorkflowNodeEditor.ts:143-147`(`git show 0ff4e6a5c` 只改末句与注释,控制流未动)。
   - **装机包含工作树里一处未提交改动(如实记,非本轮八笔所致,不判)**:`git status` 里 ` M …/media-bridge/media-bridge-server.ts` 与 ` M …/media-bridge-server.test.ts`(开工快照 `git-status-start.txt` L36–37 已在);`git diff HEAD` 为——`parseRoute(req.url ?? "")` 外包一层 `try { … } catch (error) { if (!(error instanceof URIError)) throw error; res.writeHead(400).end(); return; }`(源文件 +8/−1,mtime 2026-12-03 07:12:33)与一条测试 `it("returns 400 when route decoding fails", …)`(测试件 +38 行,mtime 10:23:11)。装机 main 包的处理函数里**带着这段守卫**(`let route; try { route = parseRoute(req.url ?? ""); } catch (error) { if (!(error instanceof URIError)) throw error; res.writeHead(400).end(); return; }`,见 `asar-main-media-bridge-handler.txt` 首段之前的抽取件)——`build-mac.sh` 打的是工作树。b4817ecf4 本身只提交了 pipeline 那一笔(2 件 135 增/3 删)。证据 `media-bridge-uncommitted-diff.txt`。

## B 实例、审计与存盘纪律

- **起实例前 audit**(`python3 -I -B apps/build/scripts/store_snapshot_guard.py audit`):12:10:05 与 12:10:06 两次,均「一致 12404/12404,应用未在驾,exit 0」,对照快照=他会话 11:43 的 `20261203-114354-fix-1201-s05s07-r2-final`。证据 `guard-audit-pre-launch.log`。
- **外接盘**:在(`/Volumes/郑冰津/MA`,余 409 GB);动盘前 `iostat -d -w 2 -c 3` 见 disk6 后两拍 0.00 MB/s(空闲)。
- **写前快照**(三道锁):`snapshot --label p3-1203-r4-pre` → `/Volumes/郑冰津/MA/快照/20261203-121028-p3-1203-r4-pre`,方式 copy,文件 12409,登记 12404/盘上 12404/登记缺失 0,逐文件校验过,exit 0,12:10:28→12:12:46;按工具「只留一份」**替换了他会话的 `20261203-114354-fix-1201-s05s07-r2-final`**(内容等价:替换前 audit 一致)。`list` 现仅此一份(另有 11-30 的 `.incomplete-20261130-111412-…` 旧残目录,先于本役存在,未动)。证据 `guard-snap-pre.log`。
- **实例:从未启动**。`launch.txt`、`app.log` 均不存在(`post-quit-checks.txt`);`pgrep -x 漫影工作室` 计数 0(12:15 与 12:16 两次)。调试口原拟 9866(避开 9222/9333/9777/9888),未启用、未绑定。全程未碰 Chrome for Testing(pid 51242,9222)、pid 65304(18517)、pid 43487(55343)——收摊时 LISTEN 表里三者仍在、未动。
- **收摊后 audit**:12:15:34(对照 r4-pre)与 12:16:51(末次,机器例跑完后)两次,均「一致 12404/12404,应用未在驾,exit 0」。四次审计全部一致。证据 `guard-audit-wrapup.log`、`guard-audit-final.log`。
- **写后快照:未做**——应用没起、存盘零写入,写前那份就是现状(末次 audit 对照它一致)。
- **存盘写入记录**:本役未写 IP/MA 存盘,应用也没起过(启动时改写根层 6 件的行为本轮没有发生);无 chmod、无删除、无保存/人审/导出类操作;`store/studio-workflow/.storage-write-lock.json` 不存在,store 下无 *lock* 残留。本轮动过的盘只有两处:外接盘快照(上述)与证据目录 `evidence-r4-1203/`(31 件,9.7 MB,其中 9.9 MB 是装机 main 包全文抽取件)。
- **日志基线**:未取(没有实例)。

## C 停手判据:用户回机(本役全部界面项未量的唯一原因)

- 开工探查 12:05:45 / :47 / :49:HIDIdleTime 9322.098 / 9324.168 / 9326.246 秒(上次输入 ≈09:30:23),无漫影实例在驾。
- **12:12:10 读到 0.2 秒**(此时写前快照仍在跑)。连探:12:12:18–12:12:32 八探 0.07 / 0.10 / 0.17 / 0.60 / 0.25 / 0.14 / 0.18 / 0.21;12:13:37–12:13:43 三探 0.06 / 0.36 / 0.21;12:15:02–12:15:10 六探 0.22 / 0.13 / 0.47 / 0.14 / 0.38 / 0.03;12:16:51 一探 5.44——全程远低于 120 秒。
- **事件来源(只读取证)**:`pmset -g assertions` → `pid 433(WindowServer): […] 00:00:00 UserIsActive named: "com.apple.iohideventsystem.queue.tickle serviceID:100001131 service:AppleUserHIDEventService product:G502 X eventType:17"`;`ioreg -c IOHIDInterface` 里 `Product = G502 X`、`Transport = USB`——是一只**物理 USB 鼠标**在持续发事件,不是我自己的命令(我的命令不产生 HID 事件)。同一输出里 `pid 709(sharingd): 00:03:48 → 00:05:22 PreventUserIdleSystemSleep named: "Handoff"`(12:13:43 时断言年龄 3 分 48 秒 ≈ 12:09:55 起)。
- **最前台进程**:`System Events … frontmost is true` → 12:12:32 `loginwindow`(锁屏态)→ 12:15:10 `Google Chrome` → 12:16:51 `ZCode`。即:锁屏被解开、有人在一换一换地用应用。
- **处置**:按派单「用户回机(空闲不足 120 秒)立即收摊、把没量的写未量」执行——不再起实例、不做任何界面操作;让在跑的写前快照自然跑完(中断会留半份);其后只做只读核对与无界面的机器例。证据 `user-return-evidence.txt`。

## D 逐项结论

| 项 | 结论 | 说明 |
| --- | --- | --- |
| ① 装机核对 | **过** | A.1–A.7;asar 前 16 位 `11ac2d2011131113`;exit=0 取自派单未独立看到 |
| ② 回归 AC13①–⑤、AC-P4①② | **未量** | 实例未起(C);本轮无任何真机读数 |
| ② F-3b「清单→单镜→返回」 | **未量** | 同上;机器例里 F-3b 三例与评审①②五例绿(F.2),只是旁证 |
| ③ 桥动作仍通(开分镜详情 / 开全文编辑浮层耗时) | **未量** | 同上;另见 G.1 的码位说明(这两下点击本身不过宿主动作消费路径) |
| ④ R8 预看成片(首开 / 再开耗时、可播、零写对拍) | **未量** | 同上;「再开明显低于 5 秒」的预期没有任何真机读数 |
| ⑤ 新文案(真机面) | **未量** | 同上。只读核已做:新末句整句在装机 renderer 包 ×1、旧末句 0 处(A.7);控制流未变 |
| ⑥ 返回钮边界(浮层开着时引擎恢复→对齐兜底→返回) | **未量** | 实例未起;且 r3 J 所记的前提不可达(引擎死后 ≤5 秒 webview 即卸、引擎 ≥13 秒才回)本役未复测、只引前轮 |
| ⑦ 收摊 | **过** | 实例 0、端口未占、四次 audit 一致、无锁残留、工作树逐行未变(B) |

## E 机器例旁证(派单未列;无界面、不碰存盘;**不能替代真机量**)

跑在工作树(HEAD=0c75b8701 + 他会话在途改动)上,不是从装机 asar 里取。

1. `cd apps && npx vitest run --config frontend/config/vite.config.ts frontend/components/panels/comfyui/comfy-canvas/ComfyCanvasStudio.test.tsx frontend/components/panels/studio/useWorkflowNodeEditor.test.tsx frontend/electron/rendering/plugins/remotion/media-bridge/media-bridge-server.test.ts` → **exit 0;Test Files 3 passed (3),Tests 124 passed (124)**,2.69 s,12:16:06–12:16:09。逐件:`media-bridge-server.test.ts` 22 tests(37 ms)、`useWorkflowNodeEditor.test.tsx` 17 tests(25 ms)、`ComfyCanvasStudio.test.tsx` 85 tests(1139 ms)。日志 22 行全读(`test-vitest-r4-files.log`):一条 Vite configLoader 预告、一条 ComfyCanvasStudio 某例的 React `allowpopups` 非布尔属性 stderr 提示,均非失败。
   - 用例定位(本役 grep 实核,`test-case-locations.txt`):`ComfyCanvasStudio.test.tsx:1108`「1203 再开耗时:动作消费不等 5 秒 tick——挂载首轮回空、次轮回动作,推进 1000ms 即派发」、`:1133`「…handler 未结清=在途锁跳拍不叠加…」、`:1163`「…卸载后快轮询停…」、`:1835`「挂载即首拍;每拍现读项目/章身份传入;清理函数调后不再调」、`:1858`「在途未结清=跳拍不排 Promise…」——与施工员自报的五个行号逐一对上。`useWorkflowNodeEditor.test.tsx:534` F-6 例、`:557` `expect(reason).toContain("分镜 JSON（Remotion 分镜源数据）目前没有直接编辑的入口")`。
   - 口径说明:这只跑了三件,**不是** vitest 全量相关集。`ComfyCanvasStudio*`、`useWorkflowNodeEditor*` 两类文件 `git status` 干净=所测即 HEAD;**media-bridge 两件带着 A.7 末条那处未提交改动**,22 例里含未提交的 `returns 400 when route decoding fails`(工作树 :92;HEAD 版该件 `it(` 起始行 :79–:270 见 `test-case-locations-media-bridge.txt`),「只算 HEAD 的例数」本役未单独跑。`it.each` 展开的 ×2 例(响应中断 / 读流出错 / 真 socket 断开)我的 grep 没逐行定位,只以 vitest 计数为准。
2. `cd apps/backend/comfyui/my_nodes/web/stage-ui && node --test *.test.mjs` → **exit 0;tests 105 / pass 105 / fail 0 / cancelled 0 / skipped 0**,2141.5 ms。日志 115 行全读(`test-stage-ui.log`):含 F-3b 三例(L79–81)、评审①(行为例)×2(L82–83:「对齐兜底渲染出行数不同的清单 B→从 B 下钻进单镜→点返回回到 B,零复取」「…引擎再停→从 B 点行:失败面带返回钮→返回到 B」)、评审②(行为例·真点击链)×2 + 源码契约 ×1(L84–86:整页载荷清单点第 3 行 data-idx=3 进第 3 镜;表格态同一条对齐链)、F-2 七例、R8 七例;两行 `[my] markdown-it 装载失败,正文回落纯文本`(L5、L87,测试环境提示)。
3. 跑后 audit 仍一致(12:16:51),`git status` 与开工逐行相同。

## F 供下一轮记账的码位说明(本役读码所得,非真机读数)

1. **派单③的两个动作本身不过宿主桥动作消费路径**。`stage-node.js` 的 DOM 钮分派:`view-doc`(五型,标签「详情」)→ 本地 `openDetail({ kind: button.dataset.note, …detailContext(node) })`(`:665-671`),引擎直读 `/my_daoyan/shot_table` / `shot_detail`;`edit-doc`(三型,标签「编辑」)→ 本地 `openDocFor(node, note, "edit")`(`:679-685`);`open-final-video` → 本地 `openFinalVideoFor`(`:688-691`);`open-workbench` → 本地 `openWorkbenchFor`(`:659-662`)。过 `postAction` → `POST ${BRIDGE_URL}/comfy/bridge/actions`(`bridge-action.js:107-136`)入队、再由宿主 `consumeSidebarActions`(`ComfyCanvasStudio.tsx:236-337`)消费的,是其余动作,以及——浮层开起来**之后**的后续动作:预看成片的 `final-video-open`、工作台的 `workbench-open`(`:289-296` 走 `electronAPI.comfyWorkbench.bridgeAction`)、编辑浮层「保存」的 `stage-doc-save`(`:277`→`onStageDocSave`→`saveWorkflowNodeDocument`,`useWorkflowNodeEditor.ts:143-147` 的拒绝在任何落库之前)。所以:下一轮量「拆分后的消费路径」要对的是这三类后续动作的「点击→宿主派发」时延(诊断日志 `comfyAction.dispatch` 时刻对点击时刻,r3 的量法);③字面的「点详情 / 点编辑→出浮层」量到的是画布本地路径,耗时里不含 500 ms 轮询。
2. ⑥ 的前提「浮层开着时引擎恢复」:r3 H.1 / J 记的是宿主在引擎死后第一次 5 秒状态轮询即卸 webview(轮询 +4954…+4995 ms),引擎重挂要 13–15 秒。本役没有复测这两组数,也没找到不改编应用就能让浮层活过引擎恢复期的办法——未量就是未量,不替它找替代量法。
3. 装机包带着未提交的 media-bridge URIError 守卫(A.7 末条):入库时这笔要么补提交、要么回退,否则「装机 = HEAD」这句话对该文件不成立。

## G 未量 / 未做清单

| 项 | 态 | 原因 |
| --- | --- | --- |
| ② AC13①–⑤、AC-P4①② 真机复确认 | 未量 | 用户回机,实例未起(C) |
| ② F-3b 清单→单镜→返回(返回钮在 / 回到屏上那份 / 零复取) | 未量 | 同上 |
| ③ 开分镜详情、开全文编辑浮层的点击→出界面耗时 | 未量 | 同上 |
| ④ R8 首开耗时、关掉再开耗时(预期明显低于 5 秒)、可播、零写对拍、sidecar `POST /comfy/bridge/final-video` 无 400 | 未量 | 同上 |
| ④ 附带:媒体读句柄是否随请求中止释放(条目2 真机面) | 未量 | 同上;本役只核到包内是 pipeline(A.7) |
| ⑤ 真机面:画布来源编辑浮层粘 JSON 保存→被拒→状态行末句 | 未量 | 同上;只读核见 A.7,机器例见 E.1 |
| ⑥ 返回钮边界 | 未量 | 同上;前提在真机不可达一说本役未复测(F.2) |
| build-mac.sh exit=0 | 未独立看到 | 包装脚本自身不落日志;取派单所述;哈希判据为真 |
| vitest 全量相关集、收官门整条 | 未跑 | 派单未列(只单跑三件作旁证) |
| 引擎日志 / sidecar 日志 / 诊断日志全量分类 | 未做 | 没有实例,没有本轮日志 |
| 今天 09:57 那次构建的日志 | 未读 | 不是本轮装机的那次 |
| 「只算 HEAD」的 media-bridge 测试例数 | 未跑 | 工作树该件带未提交一例(E.1) |

## H 证据位置(均在 `.trellis/tasks/12-01-stage-canvas-phase3-migration/research/evidence-r4-1203/`,31 件 9.7 MB,未入 git)

- 装机核对:`install-check.txt`(哈希/时间链/版本/祖先核对)、`codesign.txt`、`keychain-identity.txt`、`vite-build-log-classify.txt`(vite 日志 2234 行全量分类+28 行非产物行全文)、`smoke-report-leaves.txt`(冒烟报告 1412 行叶值全文)、`installed-vs-head.txt`、`build-mac-log-search.txt`、`media-bridge-uncommitted-diff.txt`。
- 装机包内容:`asar_tool.py`(自持只读 asar 解析器)、`asar_scan.py`(按串扫描)、`asar-renderer-polling.txt`、`asar-renderer-copy.txt`、`asar-main-media-bridge.txt`、`asar-main-media-bridge-handler.txt`、`main-index-cjs-extract.tmp`(装机 `out/main/index.cjs` 全文抽取,9,907,951 B,留着供复核,未删)、`asar-stage-ui-list.txt`(72 B,只含一行 `# total_entries=24758 …`=我第一次用错前缀列目录的输出,无读数价值,未删)。
- 纪律与收摊:`guard-audit-pre-launch.log`(2 次)、`guard-snap-pre.log`、`guard-audit-wrapup.log`、`guard-audit-final.log`(含 `list`、写锁核查、末次 HID 探针与最前台进程)、`post-quit-checks.txt`(实例数、launch.txt / app.log 不存在、全机 LISTEN 表)、`user-return-evidence.txt`(HID 连探、断言来源、G502 X 设备)、`git-status-start.txt` / `-end.txt` / `-final.txt`(三份逐行相同)、`head.txt`、`start-time.txt`。
- 机器例:`test-vitest-r4-files.log`(22 行)、`test-stage-ui.log`(115 行)、`test-case-locations.txt`、`test-case-locations-media-bridge.txt`。
- 没有截图(未做界面操作)。
