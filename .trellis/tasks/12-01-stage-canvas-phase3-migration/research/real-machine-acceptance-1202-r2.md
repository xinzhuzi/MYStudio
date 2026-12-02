# 第三期整改后真机复验读数(1202-r2;复验员原文,未截断)

- **证据件位置(主会话 1203 01:46 补注)**:下文写的 `/tmp/p6-r16/` 是复验员的工作目录(重启即清);主会话已把整夹原样拷到 `.trellis/tasks/12-01-stage-canvas-phase3-migration/research/evidence-r2-1203/`(154 件、78,198,252 字节,两边逐字节总数一致;未入 git)。下文 `/tmp/p6-r16/<件>` 一律读作 `research/evidence-r2-1203/<件>`。

- 役:真机复验员(第三期整改 F-1…F-9 落库并装机之后)。口径沿 `real-machine-acceptance-1202.md`:装机版、自起实例带调试口、按自起 PID 优雅退出;不碰 Chrome for Testing 与别的会话的漫影实例;禁删文件;日志先 wc -l 再读全;令牌只报前 8 位;人审只能用户本人点击(1126 令),未代点。
- 时间窗:2026-12-03 00:39(起实例前 audit)→ 01:20(末次 audit);实例 00:44:03 起、01:11:37 退出。文中时刻为本地时(=UTC+8);带 Z 的为 UTC。
- 代码位:九笔整改提交逐笔在库(da5d5dcdf F-1 23:45 / 4d94dead8 F-2 / 4e79650d0 F-3 / 6aeb4cd02 F-4 / 040193daa F-5 / dda10f748 F-6 / 324485571 F-7 / 64d3f87a5 F-8 / cf824532a F-9 23:53,均为 12-02)。构建窗内 HEAD 由 cf824532a 走到 c6f4b8088(00:31:42 提交;`git diff --stat cf824532a c6f4b8088 -- apps` 空=apps/ 逐字同);开验时 HEAD=59fbc9f374f846289a4b48a4c0966067a3b196f1(00:37:42 提交;相对 c6f4b8088 在 apps/ 下 0 改动,26 件全在 .trellis research)。工作树里有他会话的未提交改动(收摊时比开工多 11 条,见 J),均非本役所为;本役未改仓库任何源码,只写本文件与 `/tmp/p6-r16/` 下的自用件。
- 结论速览(细节见各节):
  - **过**:装机核对;AC-R8-1 / R8-3 / R8-4 / R8-5;读不到成片时的可读失败态;F-1(sidecar `POST /comfy/bridge/final-video` 零 400);F-3 的「降级清单可用」「原因可读」;F-6 的画布 JSON 拒绝路径(零写);回归 AC13①–⑤、AC-P4①②;第四期三微瑕三条。
  - **未过**:F-3「有返回钮」(两跑均无返回钮;根因=生产载荷行不带 id,走对齐兜底,失败面不给返回);评审残留②坐实(引擎取到清单后引擎停 → 单镜失败面无返回钮)。
  - **未量**:AC-R8-2 切换可播的正向路径(本机仅一版);F-5「当前版登记失败不冒充」分支(真机不可达);F-2 真机连审两镜(本章 19/19 已审 + 人审禁代点);F-6 受理文本保存后的读回状态(未做保存,见 E)。
  - **未做**:F-6「改一字保存→复原」——会把 chapter-001 的 19 镜人审态翻回待审、复原不回来(码证见 E),不属于可逆量测,停手带码证上报。
  - **未独立看到**:build-mac.sh 的 exit=0(包装脚本自身日志盘上未找到;构建件日志、冒烟报告、asar 哈希判据都在)。

---

## A 装机与打包核对

1. **装机 asar 与构建产物 asar 同**:两者 sha256 均为 `03792a2f384ffdecc55d236c34f5bfb8f9173206ebb6ab4a899706a1c71c70d3`(`/Applications/漫影工作室.app/Contents/Resources/app.asar` 对 `apps/release/build/mac-arm64/mac-arm64/漫影工作室.app/Contents/Resources/app.asar`),`cmp` 逐字节同;286,509,220 B;装机 asar mtime 2026-12-03 00:32:41;主程序二进制 mtime 00:34:15;Info.plist mtime 00:32:41;版本 0.0.3。起实例时记下的 asar 哈希同值(`launch.txt`:`launched pid=17802 at=2026-12-02T16:44:03.368Z args=--remote-debugging-port=9888 envCheck=REMOTE_DEBUGGING*absent asarSha256=03792a2f…`)。
2. **exit 与哈希判据**:装机 asar == 构建产物 asar 为真;`build-mac.sh exit=0` 取自派单所述——**build-mac.sh 自身的包装日志(含 exit 码、覆盖安装与冒烟步骤)盘上未找到**,exit=0 未经我独立看到;故未触发「再等静默窗重跑 build-mac.sh」的授权条件。盘上有的本轮构建件(全文已读):`apps/release/build-logs/electron-vite-build-20261202163219484.log`(2234 行;main / preload / renderer 三趟均「✓ built in」,无 error 行,只有既有的 `[INEFFECTIVE_DYNAMIC_IMPORT]` 提示)与 `electron-builder-20261202163219484.log`(17 行;`signing … identityName=Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T) identityHash=1CBD97974CA484ED534353BB1F651CFC8EC03973`,notarization 显式关,zip / DMG / block map 均出)。产物时间链连续:构建日志 00:32:19 → asar 00:32:41 → 主程序 00:34:15 → dmg/zip 00:34(`manying-studio-0.0.3-arm64-mac.dmg` 499,613,353 B、`.zip` 495,317,955 B)→ blockmap 与 `latest-mac.yml` 00:35 → 装机冒烟报告 00:36。
3. **签名与证书**:`codesign -dvv` Identifier=com.my.manying-studio,Authority=Apple Development: zhuzibaijiasheidetianxia@gmail.com (2S7LD6C28T),TeamIdentifier=YP3DC9ZQ9W;`codesign --verify --deep --strict /Applications/漫影工作室.app` exit 0;钥匙串该身份 SHA1=`1CBD97974CA484ED534353BB1F651CFC8EC03973` == `defaults read com.my.manying-studio.build MacDevelopmentSigningCertificateSHA1`(同值)。01:18 复核仍同。
4. **装机内容对 HEAD**:`Resources/backend/comfyui/bridge_sidepanel.py`(sha16 52db762c2ec2bb16)与 `bridge_actions.py`(092fd76e57c94937)与 `git show HEAD:` 同;`Resources/backend/comfyui/my_nodes/web/` 非 vendor 件逐件与 HEAD 同(开验时核);装机 asar 内 `note: item.note` 串出现 12 处(宿主结果环项带 note,F-2/D-7 在包)。
5. **装机冒烟报告** `apps/output/automation/desktop-smoke-report.json`(1956 行,全文已读):generatedAt 2026-12-02T16:36:28.747Z,ok:true,debugPort 9363,pageErrors [],webviewStartup=skipped(no-engine)——comfy webview 真启动一项由本役自起实例补证(见 B、G)。

## B 实例、审计与存盘纪律

- **起实例前 audit**(`python3 -I -B apps/build/scripts/store_snapshot_guard.py audit`,00:39:07 / 00:41:5x 两次):一致 12404/12404,应用未在驾。
- **写前快照**(三道锁;外接盘在):`snapshot --label p3-1202-r16-pre` → `/Volumes/郑冰津/MA/快照/20261203-003932-p3-1202-r16-pre`,方式 copy,文件 12409,登记 12404/盘上 12404/缺失 0,逐文件校验过,00:39:32→00:41:47;按「只留一份」替换了 `20261202-202820-p3-1202-r15-post`。
- **实例**:自起装机版,pid 17802,`/Applications/漫影工作室.app/Contents/MacOS/漫影工作室 --remote-debugging-port=9888`(仅此一参;环境里无 REMOTE_DEBUGGING* 变量),起于 2026-12-03 00:44:03;sidecar `python -m image_gen.main --host 127.0.0.1 --port 17595` pid 17948;引擎为 sidecar 子进程(pid 18793 → 30888 → 31940 → 32885,后三次为 F-3 停引擎后的自动拉起)。实例口:9888(调试)、17595/17600(sidecar)、17596(宿主媒体桥)、17001(引擎)、R8 会话口逐开一新(63463 / 63853 / 64228 / 64371 / 65044)。全程未碰 Chrome for Testing(pid 51242,9222)与别的会话进程(pid 65304 `xingchi-bridge.py` 18517、pid 43487 55343)。
- **日志基线**(00:45:44,先 wc -l):sidecar `logs/sidecars/image-gen-20261203-004407.log` 223 行(收摊时 2987 行,全量分类读毕,见 J);`logs/diagnostics/diagnostics-2026-12-02.jsonl` 126 行(收摊时 140 行,新增 14 行全文已读);`comfyui/logs/engine.log` 380823 行(AC13 基线 381564 行;收摊时 381568 行);`/tmp/p6-r16/app.log` 8 行。`~/Library/Application Support/漫影工作室` 是指向 `/Users/zhengbingjin/Project/IP/漫影工作室` 的符号链接,两处日志同一文件。
- **存盘写入记录(如实)**:
  - 本役**未直接写** IP/MA 存盘;chapter-001 分片存盘 `store/studio-workflow` 全程 audit 一致(见 J,8 次),F-6 试存前后 chapter-001 的 29 个分片 sha 逐件同。
  - 我起的实例在**启动时由 App 自身改写**了两处(非我操作,属启动行为):① `IP/MA/store/` **根层** 6 件 `director.json / editing.json / overview.json / sclass.json / self-media.json / tts.json` 于 00:45:01 重写——大小逐件不变(1801 / 315357 / 32317 / 678 / 153 / 254 B),内容与 IP/MA git HEAD 逐件同(`git hash-object` == `HEAD:` 六件全 SAME;IP/MA HEAD=49135e3e1),只 mtime 变;这 6 件不在 studio-workflow 清单内,故 guard audit 不报。② 引擎家 `ComfyUI/custom_nodes/my-nodes` 与装机包 `Resources/backend/comfyui/my_nodes` 同步:165 条目 size 同、mtime 更新为包内 00:32:41;`diff -rq` 仅余 5 个旧哈希工作台资源件只存在于引擎家(`web/workbench/assets/index-BZWeP0om.mjs`、`index-BZeo_2RH.mjs`、`index-G7KkYb33.mjs`、`index-HhyZ7X0b.css`、`index-oZLToRu2.mjs`),其余逐件同。
  - F-6 试存经 App 管线在 sidecar 桥收件箱落过一个暂存件(`POST /comfy/bridge/stage/doc` 200 ×1),宿主取件即吊销,`bridge-inbox/stage/stage-doc-save/` 现为空目录。
  - 为量「读不到成片的失败态」,对成片件 `exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4` 做过一次 **chmod 000 → 复原 0o605**(00:54:08→00:54:14,约 66 秒):复原后 size 786663295、mtime_ns 1796211816966350342、sha256 `30d89b21c330cedb7a302c7a49910136de26e70c9b48db6b8c585a83786124c7` 与改前逐项同;**ctime 因 chmod 变了**(不可复原的元数据,如实记);收摊后复核 mode 仍 0o605。
- **写后快照**(收摊后,三道锁):`snapshot --label p3-1202-r16-post` → `/Volumes/郑冰津/MA/快照/20261203-011203-p3-1202-r16-post`,方式 copy,文件 12409,登记 12404/盘上 12404/缺失 0,逐文件校验过,01:12:02→01:14:19;按「只留一份」替换了本役的 pre 快照。`list` 现仅此一份(另有 11-30 的 `.incomplete-20261130-111412-…` 旧残目录,先于本役存在,未动)。

## C AC-R8 逐条(F-1 / F-5 的真机面)

量法:自起实例 → 宿主页真实点进道劫项目 → 画布 guest(`http://127.0.0.1:17001`)里真实鼠标点 remotionProduction 节点的 `button[data-kind="open-final-video"]`(命中坐标 1122.9,264.6)→ 观察 `.fv-*` 面与原生 video 的事件时序、guest 网络请求、LISTEN 口、宿主 toast。

| 开 | 点击时刻(UTC) | 「正在读取本章成片清单…」 | video 出现 | loadedmetadata / canplay | 宿主派发(诊断 comfyAction.dispatch) | 派发相对点击 | 媒体口 / 令牌前 8 位 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| #1 | 16:47:45.475Z | +116 ms | +1123.6 ms | +1140.7 / +1140.8 ms | item 1 @45.687Z | +0.21 s | 63463 / 83801db9… |
| #2 | 16:49:05.692Z | +101 ms | 版本条 +6123.1 ms;轮询 +6244 ms 见 video readyState 4 | 未单独捕到 | item 2 @49:10.703Z | +5.01 s | 63853 / ad3297d4… |
| #3 | 16:50:46.061Z | +99 ms | 版本条 +5116.4 ms;轮询 +5218 ms 见 video readyState 4 | 未单独捕到 | item 3 @50:50.693Z | +4.63 s | 64228 / 84f1b68f… |
| #4 | 16:51:31.340Z | +106 ms | +5122.6 ms | +5128 / +5128.1 ms | item 4 @51:35.690Z | +4.35 s | 64371 / a4108c97… |
| 失败开 | 16:54:09.284Z | +97.5 ms | 无 video;失败面 +2111.7 ms | — | item 5 @54:10.690Z | +1.41 s | 无新口(会话已吊销) |
| #5 | 16:54:31.479Z | +92.8 ms | +5111.5 ms | +5117.5 / +5117.5 ms | item 6 @54:35.690Z | +4.21 s | 65044 / c06ecd78… |

**AC-R8-1 真实成片可播——过**。开 #1:层 `my-stage-final-video` 标题「预看成片 · chapter-001」,面板 rect [24,24,1872,1002](=calc(100vw−48px)×calc(100vh−48px),视口 1920×1050);video `src=http://127.0.0.1:63463/83801db9…/fv-0-62f96493`,3840×2220,duration 210.791667 s,readyState 4,networkState 1,paused true,autoplay false,controls true,preload=metadata,currentTime 0,buffered [0,3.551],error null,rect [222,155,1476,853];版本条「当前版 道劫EP01-断剑为谁而鸣-4K.mp4 · 2026-12-02 19:43 · 750.2 MB」(aria-pressed=true)。媒体请求两条均 206(Content-Range `bytes 0-786663294/786663295`、`bytes 12582912-786663294/786663295`,Accept-Ranges bytes),随后 `net::ERR_ABORTED`=播放器缓冲够后自行取消续传,video.error 仍 null。**真实播放**:真实鼠标点原生播放钮 → currentTime 0→3.049(采样 14 行,3.3 s),截图时 ct 4.083 仍在播(buffered [0,18.157]);再真实点一下暂停于 ct 4.173。截图 `/tmp/p6-r16/r8-play1-02-playing.png`。宿主 toast 0。

**AC-R8-2 当前版/上一版切换——禁用态过 / 切换可播正向路径未量**。本机 chapter-001 盘上只有一个成片件,「上一版」钮 disabled=true,aria-pressed=false,小字与 title 均为「本章只有一个成片版本,没有上一版可切换」(rect [411,88,227,56]);对它真实点击后态不变(src 仍 `63853/ad3297d4…`,层未动)。**两版互换后可播未量**(无一版以上样本,未造第二版)。

**打开耗时**:首开 1.14 s;再开 #2 6.12 s、#3 5.12 s、#4 5.12 s(#3 关层后停 35 s 再开)、#5 5.11 s。成因读数:宿主只在 5 s tick 消费桥动作(`ComfyCanvasStudio.tsx:474` `setInterval(tick, 5000)`;派发时刻落在 …5.69 / …0.69 / …5.70 的 5 s 栅格上),点击到派发 0.21–5.01 s,派发到 video 出现 0.48–1.11 s;不是「连接未释放拖慢」。sidecar 侧 `GET /comfy/bridge/final-video?requestId=…` 在宿主暂存落地前回 404(全程 404 ×24、200 ×6)=页面按秒有界重试的「尚未就绪」,落地后 200。

**AC-R8-3 全程零写三样对拍——过**。13 面(size+mtime)快照 `pre-r8`(00:47:33,开 #1 前)对 `post-r8-all`(00:54:42,覆盖 5 次开 + 失败开 + 播放/暂停 + 6 次关层):IP/MA store(39162 条)、exports、remotion、引擎六面(my-nodes / user-workflows / input / output / temp / bridge-inbox)、IndexedDB、Session Storage **0 差异**;Local Storage 仅宿主源(file://)既有键 `mystudio-comfy-action-receipts-v1` 的值翻动(ids `[]`→`[4]`→`[]`)+ leveldb 压缩噪声,无新增键、无章数据;guest 源键数 24=24。

**AC-R8-4 再开一次旧 URL 失效——过**。开 #2 时媒体口换为 63853(令牌 ad3297d4…),LISTEN 仅 17596 / 63853 / 9888(63463 已不在听);在 guest 内对旧 URL `63463/83801db9…/fv-0-62f96493` 发 Range 取件 → `TypeError: Failed to fetch`,对新 URL → 206。其后每开换一新口(64228 / 64371 / 65044)。观察(不判):关层后该口仍听到下一次打开或退出为止(16:57 F-3 时 65044 仍在听);退出时全释放(见 J)。

**AC-R8-5 不再触外部播放器与「暂无成片」toast——过(外部播放器一项为粗读)**。6 次开 + 播放/暂停窗内宿主 toast 均为 0,无「暂无成片/暂无预览」类提示;旧「外部播放器打开」路径未被走到。外部播放器:探针按进程名粗计(QuickTime / IINA / VLC / mpv / Movist / Elmedia / Safari / 非 Testing 版 Chrome,排除漫影)六次读数为 93、93、96、93、93、93——该计数含其他应用的浏览器辅助进程,93↔96 的波动不能归因于本实例,**我没有逐一核对进程名**,故此项只到「未见新起播放器主进程」的粗读,不作为强证。

**读不到成片时的可读失败态——过**。把唯一成片件临时 chmod 000 后真实点击:loading +97.5 ms → +2111.7 ms 翻为失败面,原文:「本章尚无可播放的成片:请先在后期制作工作台「导出成片」(或运行「一键生成所有视频」)(另有 3 条登记/记录指向的文件已不在盘、为空或不可读)」;无 video、版本条为空、无新增 LISTEN 口(会话吊销,只剩 17596 / 9888)、宿主 toast 0;真实点 ✕ 关层。复原权限后再开(#5)恢复健康(5.11 s)。

**F-5「当前版登记失败不冒充当前版」分支——真机不可达,未量**。读码:版本登记与可服务判定同口径(`main-final-video.ts:180-185` statServable 先行,`:274` `next.register` 用同一 assertServableFile),当前版文件不可读时在登记前即被判空,走的是上面的失败态,到不了「有上一版顶替」分支;该分支只有机器例覆盖(vitest `main-final-video.test.ts`「上一版登记失败=只给当前版…不虚报上一版」绿,见 K)。

**F-1 sidecar 无 400——过**。sidecar 日志全程(2987 行)`POST /comfy/bridge/final-video` 200 ×6、**400 ×0**。

## D F-3(引擎停时降级清单不再死胡同)

量法:只对我自起实例的引擎进程(sidecar 17948 的子进程)发 SIGTERM,宿主随即自动拉起;两次独立跑 + 一次残留②复核。

1. **降级清单可用——过**(两跑读数一致)。杀引擎后立刻真实点 storyboardTable 节点「详情」(命中 `BUTTON.ms-btn`):+115/+121 ms 面板「整章分镜表」+「详情读取中…」→ +157/+164 ms 翻「整章镜清单」,**19 行载荷清单在场**,顶部原因原文:「整章 16 列表格暂不可读(引擎不可达(未启动或网络不通)),已降级为镜清单;镜清单路由亦不可读(引擎不可达(未启动或网络不通)),改用节点载荷清单」。
2. **原因可读——过**。失败面只有「引擎不可达(未启动或网络不通)」一句,无裸 `Failed to fetch`。
3. **有返回钮——未过**(两跑同)。真实点清单首行后 +256/+258 ms:标题仍「整章镜清单」,行数 0,原因行同上,`back-list`/「返回镜清单」钮 **0 个**,正文只剩那一句原因(截图 `/tmp/p6-r16/f3-s2-04-no-back-button.png`);宿主 toast 0。
   - **根因(读码)**:生产载荷的 `tableRows` 十字段不带 `id`(`stage-payload-map.ts:162-172`:index/scene/title/description/shotSize/cameraMove/duration/lines/action/sound/assets;实机取到的 19 行键同)→ `payloadListHTML` 渲出的 `data-shot-id` 为空串(`detail.js:386-395`)→ 点行经 `resolveDetailRequest` 走「旧行缺 id」的对齐兜底 `mode: "chapterShots", needAlign: true`(`detail.js:67-74`),不是 `mode: "shot"` → catch 分支 `const back = request.mode === "shot" && current?.degradeHTML ? "list" : ""`(`detail.js:1149-1150`)对它恒给空 → 失败面无返回钮。F-3 的机器例(`detail.test.mjs`「F-3 shotLoadFailureHTML(纯函数)」「F-3 showRequest catch 分支源码契约」)是纯函数 + 源码串契约,**没有「载荷行无 id」的行为例**,故机器例绿而真机未过。
4. **残留②(引擎取到清单后引擎停)——坐实**。引擎在时真实点 storyboard 节点「详情」(+161 ms,19 行、行带 shot id 如 `sb-chapter-001-001`),随后杀引擎、真实点首行 → +99 ms 面「单镜详情」+「引擎不可达(未启动或网络不通)」,**无返回钮**,19 行清单被顶掉(截图 `/tmp/p6-r16/f3-s1-02-failure-face.png`)。
5. 代价与副作用:三次 SIGTERM 引擎均被宿主自动拉起,webview 每次重挂(新 timeOrigin 1796229925693.6 → 1796230643747.6 → 1796230707728.9 → 1796230800695.6,分别在杀后 13.3 / 14.4 / 14.9 s),画布工作流随重挂重开(engine.log 在我的基线行之后多 9 条 `[MY开单]`:每轮「路由已挂载」+「named-temp-refreshed」+「kept-modified」各一,时刻 16:57:26–30Z / 16:58:30Z / 17:00:02–05Z);重挂后节点数 8、ds {0.273,19,207} 不变,序列化长度恒 125168 B 但四次实例的 sha 互异(7390b28d… / 56536403… / 5b1b67c5… / 05473f44…;差在哪些字段未比对,未量)。

## E F-6(storyboardTable 读回不再误报「尚未回注」)

**量前读码(装机 asar 与源码同)**:`useWorkflowNodeEditor.ts:141-145` 在 `kind === "storyboardTable"` 且文本被判为 JSON 时,`if (source === "canvas") throw new Error("画布文本域只接受分镜表文本…")`,位于 `saveAgentWorkData("storyboardTable", …)`(`:164`)与 `replaceStoryboardsForEpisode`(`:178`)之前;画布保存钩 `runCanvasStageDocSave` 传 `source: "canvas"`(`canvas-stage-hooks.ts:136-157`)。即:画布来的 JSON 在任何落库前被拒;受理的只有分镜表文本。

1. **画布粘 JSON 保存=可读拒绝且零写——过**。真实点 storyboardTable 节点「编辑」→ 编辑器「编辑分镜表 · chapter-001」,预填 23229 字,来源标注「预填=App 存盘原文」(取自 `GET /comfy/bridge/stage/doc` 200 ×1),未改前「保存」禁用;`textarea.select()` 后经真实 `Input.insertText` 输入 188 字探针 JSON(`[{"id":"sb-r16-probe-001","episodeId":"chapter-001","index":901,…,"state":"idle"}]`,值核对==探针)→ 真实点「保存」(输入完成于 17:02:27.142Z,点击约 17:02:27.24Z):状态「保存中…」(保存钮禁用)→ **+9134 ms**(17:02:36.375Z)状态翻 error 色(rgb(224,108,117)),原文:「保存被拒:画布文本域只接受分镜表文本(与 App 工作台节点「编辑」浮层同一格式),不接受 JSON(Remotion 分镜源数据):JSON 保存的是重新序列化后的分镜表,画布读回校验对它恒不一致。请粘贴分镜表文本保存;分镜 JSON 不在画布改」;宿主派发 item 7 @17:02:30.703Z(点击后 +3.5 s);宿主 toast 0;草稿留在文本域;截图 `/tmp/p6-r16/f6-02-after-save.png`。随后经「放弃修改并关闭」真实关层。
2. **零写对拍——过**。F-6 前后 audit 均一致(01:01 应用在驾 / 01:03 12404/12404);存盘只读探针:storyboardTable 条目 4→4、scriptDraft 10→10,chapter-001 的 29 个分片 sha 逐件同(`c001-sha-pre-f6.txt` 对 `c001-sha-post-f6.txt`,cmp 同);13 面快照 `pre-f6`(01:01:53)对 `post-f6`(01:03:04):store / exports / remotion / 引擎六面 / IDB / Session 0 差异,Local Storage 仅宿主 receipts 键翻动 + 压缩噪声;桥收件箱 `stage/stage-doc-save/` 0 文件。
3. **「改一字保存→读回状态→复原」——未做(停手,带码证上报)**。原因:受理的文本保存不是只写一条文档,`useWorkflowNodeEditor.ts:164-181` 会同时 `replaceStoryboardsForEpisode(episodeId, items)` 把本章分镜整批重落;`mergeStoryboardReplacement`(`studio-store-continuity-helpers.ts:68-136`)对「源指纹变了且该镜有产出」的镜(`:113`,chapter-001 的 19 镜均有图)一律 `markStale` + 人审态翻回 `pending`(原因文「分镜画面或连续性输入已变化，必须重新审核」,`:113-128`)。改一字保存 → 19 镜由 approved 变 stale/pending;把字改回再保存,源指纹又变一次,**仍是 stale/pending,复原不回 approved**——而人审只能用户本人点击(1126 令),我无法代为审回。这等于为一次量测把用户 19 镜已审态打掉且不可逆,超出「可逆量测」的范围,故未执行。派单里「只经 App 保存管线、前后 audit、记下写入」的前提是复原得回来,码证显示复原不回来。
4. **因此未量**:受理文本保存后的读回状态(「已保存，节点已回注一致」是否不再误报「尚未回注」)。读码面:文本保存落库的是文本域原文(`:164`),读回比对 `readBackState` 为 `currentDocText === savedText`(`doc.js:124-127`),逻辑上可一致,但真机未见。F-6 的机器例(`useWorkflowNodeEditor.test.tsx:534`「画布来源的 storyboardTable JSON 输入=可读拒绝、零写;App 的 JSON 模式照旧可存」、`:562`「画布来源的分镜表文本=原文逐字落库;读回基准 D-5 对被接受的输入恒精确」)绿,见 K。
5. 安全量法建议(供主会话定):在一个**无产出、无已审镜**的一次性测试章/项目上做;或由用户确认愿意承担 chapter-001 的 19 镜重审后再做。

## F F-2(T2/T3 回执对号)——只读核过 / 真机连审两镜未量

- **只读核(源码 + 装机包)——过**:
  - 宿主环项带 note:`ComfyCanvasStudio.tsx:287-292` `BridgeLastAction & { note?: string }` + `note: item.note`(D-7 放行的一行);装机 asar 内该串 12 处在包。
  - sidecar 保留 note:`bridge_sidepanel.py:68-93` `_clean_last_actions` 对非空串 note 截 200 保留、缺 note 的旧宿主环项形状不变;装机两件 py 与 HEAD 同(A.4)。
  - 画布按 note 精确对号:`waitForActionReceipt`(`detail.js:879-899`)——给了 note 只认同 note 的回执(`:892-893`),环项不带 note 不拿时刻冒认,没给 note 才按严格 `at ≥ 提交时刻`(`:894`,−1 s 余量退役);`submitWithReceipt`(`:988-1015`)同 kind 可并发在途、不拒点击;`clearUncertainSubmissions`(`:945-977`)只在「上一笔结局未知」时拦新提交(两次只读定结局)。人审 `:1022-1074`、文档保存 `doc.js:335-…` 都经该骨架。**零单飞闸**(代码无闸;`doc.js:37` 与 `:331-332` 的注释仍写「同 kind 单飞闸」=注释陈旧,不影响行为,顺带记)。
- **真机连审两镜——未量**:人审只能用户本人点击(不得代点),且 chapter-001 现无待审镜(只读核存盘:`storyboards-00{1,2,3}-*.json` 里 episodeId=chapter-001 共 19 条,visualReview.status 全为 `approved`)。

## G 回归:AC13①–⑤、AC-P4①② 快速复确认——过

量测窗 17:04:26→17:07:15Z(本地 01:04:26–01:07:15):两次真实点「打开工作台」、一次对导出键真实点击、两次真实点 ✕ 关层;**本轮未做节点拖拽**(上一轮有)。为让「打开工作台」钮可点,窗前在 guest localStorage 置了一个调试键 `manying.workbench.debugOpen=1`(经 `__myStagePatch` 令节点 6 重渲后钮启用;节点 6 尺寸 760×508→760×474),窗后摘除(键数 25→24,节点尺寸回 760×508,钮回禁用「本机暂未开放」);视口全程未动。AC13 基线取在置键之后。

- ① **不离开画布——过**:guest `performance.timeOrigin` 1796230800695.6 在 base2 / open1 / closed1 / closed2 / final 五点恒定;webviewCount 1;宿主 epoch 标记 `r16-1796231038658` 关层后仍在(宿主未重载)。
- ② **工作流同一份——过**:`graph.serialize` sha16 5287c972bcead40c(raw=stripped,125168 B)在窗内四点恒定。注:该值随节点 6 尺寸变(钮禁用/508 px 时为 05473f44b41234ad,置键前与摘键后同此值),差异来源只有调试键引起的钮态,窗内恒定。
- ③ **视口不动——过**:ds {scale 0.273, offset [19,207]} 全程(含 F-3 三次 webview 重挂前后)恒定。
- ④ **零切换——过**:engine.log 行数 381564→381564(AC13 基线对窗后),`[MY开单]` 788→788,画布章恒 chapter-001(宿主视图文案同下)。
- ⑤ **打开零写入——过**(带一条说明):13 面快照 `pre-ac13`(01:04:10)对 `post-ac13`(01:07:15):store / exports / remotion / 引擎六面 / IDB / Session 0 差异;Local Storage 仅 leveldb 压缩噪声 + 宿主 receipts 键 `mystudio-comfy-action-receipts-v1` 值翻动(ids `[8]`→`[]`→`[9]`);guest 源键 25=25(含我置的调试键)。收摊对 `post-quit`(01:14:58):仅 Local Storage 1 件(关机压缩)与 Session Storage 1 件(`000377.log` 30723→30986 B)变,其余 11 面 0 差异。
- **AC-P4①——过**:窗内 app.log 无新增(全程 8 行=1 空行 + DevTools listening + 6 行 mojo「Message rejected by interface blink.mojom.Widget / WidgetHost」,两组各 3 行落在 00:45:25 与 01:00:00 的 webview 挂载/重挂时刻);诊断自基线新增的 14 行全文已读:9 条 `comfyAction.dispatch`(item 1–6 final-video-open、7 stage-doc-save、8–9 workbench-open)+ 退出瞬间 4 行 TTS 健康探针(`127.0.0.1:17593 /health` fetch failed,2 条 debug「HTTP request started」+ 2 条 error「HTTP request errored」,17:11:37.372–.375Z,SIGTERM 竞态)+ 1 条「sidecar image-gen 退出 code=0 signal=null」;无 Studio 代理类条目。实例 LISTEN 口只有 9888 / 17596 / 65044 / 17595 / 17600 / 17001;别人的 55343 / 18517 未动。
- **AC-P4②——过**:宿主视图文案恒为「音频参考驱动 5 分镜视频生成 · 4/6 · 缺：分配角色音色」,宿主 `[role=dialog]` 0,宿主加载遮罩在关层时 0 命中。

## H 第四期呈现层三微瑕(装机确认)

- **① 空态下导出键——过**:拒答态下 guest 顶层 `button.ov-wb-export`「导出成片」disabled=true,title「本章工作台未能打开,没有可导出的工程(原因见工作台内说明)」,rect [1809,988.6,74,30.4],opacity 0.45,cursor not-allowed;两次打开读数逐字一致。对它真实点击(17:06:07.8Z)后 12.04 s 观察窗:宿主 toast 0、guest 自绘 toast 0、`POST /comfy/bridge/workbench/project` 0 次(窗内 9 条桥请求全是 storyboards / workbench / actions 的 GET/OPTIONS)。
- **② 空态标题——过**:工作台内空态标题为中文「本章工作台未能打开」(DIV,17px rgb(245,245,247),rect [859,32,153,24]),不再是英文「No chapter loaded」(英文态只在页面刚载入时出现:开 #1 +271 ms 可见、+4326 ms 翻中文;开 #2 +1321 ms 即中文)。清单 830 字 22 行全可见(`pre` clientH 496 = scrollH 496):首行「本章有 19/19 条素材盘上不存在或为空,工作台无法打开:」,末两行「素材路径:/Users/zhengbingjin/Project/IP/MA/remotion/outputs/shots/chapter-001/…」「处置:在产品里重跑本章分镜渲染队列补齐 slot 输出,或改用素材齐全的章节。」。
- **③ 宿主 toast——过,不再重复清单**:宿主 toast 恰 1 条,type=error,文本「工作台未能打开:原因见工作台内说明」(17 字、1 行;开 #1 17:04:30.707Z→17:04:34.808Z,开 #2 17:06:40.741Z→17:06:44.884Z);22 行清单只在工作台内,不进 toast。guest 自绘错误条同句(kind error,rect [1679,1000,225,35],z 100000,12px;开 #2 的 1500 / 4000 ms 检查点捕到;开 #1 的检查点没赶上其存活期,未直接读到),同样只有这一句。
- 顺带(与上一轮同,非本轮判项):宿主加载遮罩仍闪一下(开 #1 52 ms、开 #2 2 ms,两次关层 0 次);拒答态下工作台内仍有一行英文说明「The workbench shows this chapter's assets only, never saves chapter data to the browser, and saves edits through the app.」。

## I 顺带发现(不判,供记账)

1. **媒体读句柄不随请求中止释放**:`media-bridge-server.ts:218`(Range)与 `:228`(整件)用 `fs.createReadStream(...).pipe(res)`,无 close/abort 处理;同一实例内播放器每中止一次续传就多留一个读句柄——应用 pid 17802 对 4K 成片件的打开句柄 9 → 13(fd 69、94–105),应用退出后归 0。本机单会话不致害,长时间反复预看会累积。
2. `POST /comfy/bridge/reference` 400:集中在引擎启动窗(日志前 674 行内 400 ×66,其后 200 ×57、400 ×0),即已归档的「引擎不在 400 无退避」,非本轮判项。
3. 再开 R8 耗时落在 5 s tick 上(见 C),首开快是因为点击恰在 tick 前。
4. 引擎家 my-nodes 同步不清旧哈希工作台资源件(B 节 ②),5 个旧件滞留。
5. `doc.js:37`、`:331-332` 注释仍称「同 kind 单飞闸」,与 D-7「带 note 不走单飞闸」的现行实现不符(仅注释)。
6. F-7 提交 324485571 说明正文第 3 行「T3 抽共用保存管线(da10 前后)」的 `da10` 应为 `8a8220793`(已核:8a8220793 是 dda10f748 的祖先);仅提交说明,代码无碍。
7. App 启动会重写 `IP/MA/store` 根层 6 件(内容不变、mtime 变)——不在 guard 清单内,audit 不报;上一轮同一时刻现象应同样存在(这 6 件改前 mtime 为 12-02 19:43:29=上一轮实例启动后约 1 分钟)。

## J 收摊核对

- **实例退出**:01:11:37.370 本地(=17:11:37.370Z)对 pid 17802 发 SIGTERM,0.4 s 后退出(17:11:37.775Z);退出前实例树 pids=[17802,17807,17808,17835,17948,18596,32885,32886,33034],应用退出后**遗留子进程 0**(sidecar 自行收摊:日志末三行「收到退出信号,收摊:放端口 → 停引擎 → 释放锁」「shutdown complete」「[exit] code=0 signal=null」;诊断「sidecar image-gen 退出 code=0 signal=null」),无需补发信号。
- **端口**:9888 / 17001 / 17595 / 17596 / 17600 退出后 0 listener,65044(R8 会话口)同;全机 LISTEN 表里无任何漫影/sidecar/引擎口;漫影主进程 0。Chrome for Testing(pid 51242,9222)、pid 65304(18517)、pid 43487(55343)仍在、未动。
- **存盘写锁**:`store/studio-workflow/.storage-write-lock.json` 不存在,store 下无 *.lock* 残留。
- **审计**(共 8 次,全部「一致 12404/12404」):00:39:07(应用未在驾,起实例前);00:41:5x(写前快照后,起实例前);01:01(F-6 前,应用在驾);01:03(F-6 后,应用在驾);01:11:5x(退出后,对照 r16-pre);01:14:3x(写后快照后,对照 r16-post);01:17(pytest 跑完后);01:20:10(末次)。
- **成片件**:mode 0o605、size 786663295、mtime 2026-12-02 19:43:36,`exports/chapter-001/` 下无本役标记件;机器上无进程再持有它。
- **调试键**:guest localStorage `manying.workbench.debugOpen` 已摘(25→24);视口 ds 未动;节点 6 尺寸回 760×508。
- **删文件**:仅删过自建的 1 个临时标记 `/tmp/p6-r16/RESTORE-PENDING-chmod000.txt`(chmod 复原校验通过后由脚本自删);其余无删除。未动任何用户文件、快照残目录、他会话进程。
- **工作树**:`git status --short` 开工 71 条 → 收摊 82 条,新增 11 条均为他会话在驾改动(` M apps/backend/video_use/{adapter,adapter_edl,adapter_media_tools,alignment}.py`、` M apps/build/timeline/script-precheck.ts`、` M apps/frontend/lib/studio/script-precheck.ts`、` M …/useProductionPlanningActions{.ts,.test.tsx}`、`?? …/test_video_use_speech.py`、`?? …/script-precheck-speech.test.ts` ×2);HEAD 仍为 59fbc9f37。本役只新增本文件——它在 `.gitignore:135`(`.trellis`)的忽略范围内,`git status` 不显示,未 add 未提交;归档入库时需照上一份报告的做法 `git add -f`。
- **sidecar 日志全量分类**(2987 行:访问日志 2977 行 + 非访问 10 行全列):`POST /comfy/bridge/final-video` 200 ×6 / 400 ×0;`GET /comfy/bridge/final-video` 404 ×24 / 200 ×6;`POST /comfy/bridge/actions` 200 ×9、`/actions/ack` 200 ×9;`POST /comfy/bridge/stage/doc` 200 ×1、GET 200 ×1;`GET /comfy/bridge/workbench` 404 ×7 / 200 ×4、`POST /comfy/bridge/workbench/context` 200 ×2;`POST /comfy/engine/start` 200 ×3(F-3 三次自动拉起);非访问行只有启动 5 行、「comfy-engine: 检测到引擎退出,自动拉起」×2、收摊 3 行。

## K 机器例照跑(退出实例后,对工作树;所测文件 `git status` 干净)

1. `cd apps/backend/comfyui/my_nodes/web/stage-ui && node --test *.test.mjs` → **tests 96 / pass 96 / fail 0**(128 ms;日志 `/tmp/p6-r16/test-stage-ui.log` 106 行全读)。含 F-2 七例(detail 六:note 精确对号 / 无 note 不冒认 / 连审两镜各得各回执 / 结局未知两次只读 / 放旧占新 / 写路源码契约;doc 一)、F-3 两例、R8 七例。
2. `cd apps && npx vitest run --config frontend/config/vite.config.ts …` 10 件 → **Test Files 10 passed / Tests 221 passed**(9.45 s):`main-final-video-pure.test.ts` 12、`storyboard-image-review-gate.test.ts` 13、`studio-store-continuity-helpers.test.ts` 20、`comfy-bridge-action-consumer.test.ts` 18、`main-workbench-chapter-contract.test.ts` 24、`canvas-stage-hooks.test.ts` 10、`useWorkflowNodeEditor.test.tsx` 17、`ComfyCanvasStudio.test.tsx` 80、`media-bridge-server.test.ts` 11、`main-final-video.test.ts` 16(内含「再开一次=先吊销上一个会话」「dispose(App 退出)=吊销会话并关服」「上一版登记失败=只给当前版…不虚报上一版」)。
3. `PYTHONDONTWRITEBYTECODE=1 <引擎 venv python> -m pytest apps/backend/comfyui/tests/test_bridge_actions.py apps/backend/comfyui/tests/test_bridge_sidepanel.py -p no:cacheprovider -q` → **126 passed, 1 warning**(0.60 s;警告=关掉 cacheprovider 后 `cache_dir` 配置项无人认领,无害)。跑后 audit 仍一致,仓库无 `__pycache__` / `.pytest_cache` 落件。
- 口径说明:机器例跑在工作树(HEAD 59fbc9f37,apps/ 与装机包同源)上,不是从装机 asar 里取;所测文件无未提交改动。

## L 未量 / 未做清单

| 项 | 态 | 原因 |
| --- | --- | --- |
| AC-R8-2 两版互换后可播 | 未量 | 本机 chapter-001 仅一个成片件,未造第二版 |
| F-5 当前版登记失败不冒充 | 真机不可达,未量 | 文件不可读时在登记前即判空,走失败态;仅机器例覆盖 |
| F-6 受理文本保存后的读回状态 | 未量 | 未做保存(见下) |
| F-6 改一字保存→复原 | **未做** | 会把 19 镜人审态翻回待审且复原不回(E.3) |
| F-2 真机连审两镜 | 未量 | 人审禁代点;本章 19/19 已审无待审镜 |
| build-mac.sh exit=0 | 未独立看到 | 包装脚本自身日志(含 exit 码、覆盖安装、冒烟步骤)盘上未找到;取派单所述,哈希判据为真;构建件日志(vite / electron-builder)与冒烟报告在盘 |
| webview 重挂后序列化 sha 互异的字段 | 未量 | 只知长度恒 125168 B、节点数与视口不变 |

## M 证据位置(均在 `/tmp/p6-r16/`,临时目录,记账需要请自行留存)

探针脚本 `r8.mjs / r8-step.mjs / r8-play.mjs / r8-failtest.py / f3.mjs / f6.mjs / open.mjs / close.mjs / exportclick.mjs / canvas.mjs / debugopen.mjs / debugremove.mjs / snapfaces.py / snapdiff.py / store-probe.py / quit.mjs`;读数 `r8-open{1..5}-log.json`、`r8-play1-log.json`、`r8-fail1-log.json`、`r8-failtest.json`、`f3-s1-open-log.json`、`f3-s1-fire-log.json`、`f3-s2{A,B}-log.json`、`f6-do.out`、`f6-replace.out`、`ac13-open{1,2}-log.json`、`wbdetail-open{1,2}.json`、`exportbtn-open{1,2}.json`、`exportclick-log.json`、`canvas-r16-*.json`、`snap-faces-*.json`、`store-*.json`、`c001-sha-{pre,post}-f6.txt`、`debugopen.json`、`debugremove.json`、`quit-17802.log`、`sc-tail-summary.txt`、`guard-snap-{pre,post}.log`、`guard-audit-post-quit.log`、`test-stage-ui.log`、`test-vitest.log`、`test-pytest.log`、`git-status-{start,end}.txt`;截图 `r8-open1-01.png`、`r8-play1-02-playing.png`、`r8-fail1-01.png`、`f3-s1-01-list.png`、`f3-s1-02-failure-face.png`、`f3-s2-04-no-back-button.png`、`f6-01-editor.png`、`f6-02-after-save.png`、`ac13-open{1,2}-{guest,host}.png`。
