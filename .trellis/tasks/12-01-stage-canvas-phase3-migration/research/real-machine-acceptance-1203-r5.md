# 第三期收尾后装机真机补验读数(1203-r5;补验员原文,未截断)

- 役:真机补验员(第二次尝试;第一次=r4,起实例前用户回机、实例未起)。派单清单:①装机核对 ②回归 AC13①–⑤/AC-P4①②+F-3b ③桥动作提速 ④R8 预看成片 ⑤新文案 ⑥快轮询代价 ⑦返回钮边界 ⑧收摊。口径沿 r2–r4:装机版、自起实例带调试口、按自起 PID 优雅退出;不碰 Chrome for Testing 与别的会话的漫影实例;禁删文件;日志先 wc -l 再读全;令牌只报前 8 位;人审只能用户本人点击(未代点);同一思路两败停手;不硬凑,未量就写未量。每做一步界面操作前探 HIDIdleTime,≥120 秒才动手;真项目里只开不存。
- 时间窗:2026-12-03 14:06:20(首探)→ 14:51:00(交卷前末次状态核对),本地时(=UTC+8);带 Z 的为 UTC。实例 pid 44569,14:10:37.209 起、14:36:38.797 退(在驾 26 分 01 秒)。
- 代码位:开工/收摊 HEAD 均为 4c10d0dee(13:53:41,docs);`git status --short` 开工 105 行、收摊 105 行,逐行相同(`git-status-cmp.txt`)。本役未改仓库任何源码、未提交、未打包;只新增本文件与 `evidence-r5-1203/`。装机 asar 即 r4 核过的那份(sha256 前 16 位 `11ac2d2011131113`),起实例时再核同值(`launch.txt`)。
- 键鼠空闲:首探 14:06:20 为 5579 秒,收摊末探 14:43:13 为 7792 秒、交卷前 14:48:07 为 8086 秒、14:51:00 为 8260 秒,期间 20 余探单调递增,末次输入同一刻 12:33:21;全程无一次低于 120 秒,用户始终不在机上。**一处过程瑕疵如实记**:发车前那一探在 `hid-probes.txt` 里显示「0 sec」,是我探针命令取错 awk 字段(值在 `$NF`,我取了 `$3`)造成的假读数,不是真实空闲;发车时刻 14:10:37 被前后两探夹住(14:10:17→5816 秒、14:10:58→5857 秒,同一末次输入时刻),实际空闲约 5835 秒。此后探针一律取 `$NF`,并已在 `hid-probes.txt` 就地记更正。
- **一句话结论:①过;②AC13①–⑤、AC-P4①②、F-3b 全过;③过(预看成片 7 次「点击→可播」1109–1136 毫秒,工作台 3 次「点击→终态」722–726 毫秒;11 条派发点击后 133–582 毫秒,全部落在 500 毫秒栅格同一相位上,mod 5 秒互不相同);④过(首开×3 1132–1136 毫秒、再开×4 1109–1112 毫秒,可播;读句柄:中止的续传不再留句柄,播放中的那 1 个在关层后要过几秒到几十秒才归零、不累积);⑤过(末句=新文案,零写);⑥量到无风暴无报错;⑦在模拟前提下过(真引擎死亡路径下该前提不可达);⑧过。**

---

## A ① 装机核对——**过**

1. **装机 asar 与构建产物 asar 同**:`shasum -a 256` 两者均为 `11ac2d2011131113c07f075b59de88515f5fd3bc7c475334a86e91ef8e0dbfea`(前 16 位 `11ac2d2011131113`),`/Applications/漫影工作室.app/Contents/Resources/app.asar` 对 `apps/release/build/mac-arm64/mac-arm64/漫影工作室.app/Contents/Resources/app.asar`;`cmp -s` 逐字节同(CMP=SAME);286,521,993 字节;两者 mtime 均为 2026-12-03 12:01:22;Info.plist 12:01:22(CFBundleShortVersionString 0.0.3)、主程序 12:02:54。核对时刻 14:06:40。证据 `install-check.txt`。
2. 起实例脚本自发再算一遍 asar sha256,同值记进 `launch.txt`。
3. 按派单「装机包没有变,不要重跑打包」:未重跑;签名证书三处同值是 r4 已核项,本役未重核。

## B 实例、审计与存盘纪律

- **起实例前 audit**(`python3 -I -B apps/build/scripts/store_snapshot_guard.py audit`):14:06:43 与 14:10:17 两次,均「一致 12404/12404,应用未在驾,exit 0」。证据 `guard-audit-pre-launch.log`。
- **外接盘**:在(`/Volumes/郑冰津/MA`,余 409 GB)。
- **写前快照**(三道锁):`snapshot --label p3-1203-r5-pre` → `/Volumes/郑冰津/MA/快照/20261203-140709-p3-1203-r5-pre`,方式 copy,文件 12409,登记 12404/盘上 12404/缺失 0,逐文件校验过,exit 0,14:07:09→14:09:27;按工具「只留一份」替换了 r4 的 `20261203-121028-p3-1203-r4-pre`(替换前 audit 对它一致)。证据 `guard-snap-pre.log`。
- **实例**:自起装机版,pid 44569,`/Applications/漫影工作室.app/Contents/MacOS/漫影工作室 --remote-debugging-port=9851`(仅此一参;环境无 REMOTE_DEBUGGING* 变量;9851 避开 9222/9333/9777/9888/9363),起于 2026-12-03 14:10:37.209。sidecar `python3 -m image_gen.main --host 127.0.0.1 --port 17595` pid 44630;引擎为 sidecar 子进程(pid 45136 → 59483 → 59940,后两个是 ⑥ 两次 SIGTERM 后的拉起)。实例口:9851(调试)、17595/17600(sidecar)、17596(宿主媒体桥)、17001(引擎)、R8 会话口逐开一新(63886 / 64183 / 64320 / 49631 / 49672 / 51472 / 51567)。进画布:宿主页真实点项目卡「道劫」(14:11:27.1)→ 真实点「进入工作流」(14:11:32.6)→ 落在 ComfyUI 画布视图,引擎起、webview 挂上(guest timeOrigin 1796278306395.8 = 06:11:46.396Z),8 节点、章 chapter-001、ds {scale 0.273, offset [19, 207]}。全程未碰 Chrome for Testing(pid 51242,9222)、pid 65304(18517)、pid 43487(55343),收摊后三者仍在(`post-quit-checks.txt`)。证据 `instance-tree-1.txt`、`launch.txt`、`discover-base.json`、`canvas-r5-base.json`。
- **日志基线**(14:10:19,先 wc -l):sidecar `logs/sidecars/image-gen-20261203-141041.log`(起实例后新建,14:11:38 时 41 行;收摊 5493 行);`logs/diagnostics/diagnostics-2026-12-03.jsonl` 22 行(收摊 51 行);`comfyui/logs/engine.log` 383038 行(收摊 383772 行);`app.log`(本役自起实例的 stdout/stderr)2 行(收摊 6 行)。证据 `loglines-baseline.txt`、`loglines-pre-quit.txt`。
- **存盘写入记录(如实)**:
  - 本役**未直接写** IP/MA 存盘;`store/studio-workflow` 全程 7 次 audit 均一致(见 J)。
  - 我起的实例在**启动后约 47 秒由 App 自身重写**了 `IP/MA/store/` 根层 6 件 `director.json / editing.json / overview.json / sclass.json / self-media.json / tts.json`(14:11:24;大小逐件不变 1801 / 315357 / 32317 / 678 / 153 / 254 字节;`git hash-object` 与 IP/MA git HEAD(49135e3e1)逐件 SAME,IP/MA `git status` 该 6 件干净;只 mtime 变)——与 r2/r3 同一启动行为,不在 guard 清单内。证据 `ipma-root6-vs-head.txt`。
  - 引擎家 my-nodes 与装机包同步(165 条目 mtime 更新、size 同);`diff -rq` 仍只剩 5 个旧哈希工作台资源件滞留引擎家(与 r2/r3 同,`mynodes-diff.txt`)。
  - ⑤ 的 JSON 试存经 App 管线在 sidecar 桥收件箱落过一个暂存件(`POST /comfy/bridge/stage/doc` 200 ×1),宿主取件即吊销,`bridge-inbox/stage/stage-doc-save/` 现为空目录(只目录 mtime 变)。
  - 成片件 `exports/chapter-001/道劫EP01-断剑为谁而鸣-4K.mp4`:现为 size 751,099,464、mtime 2026-12-03 13:11:13、mode 0o644,与 r2/r3 所记(786,663,295 / 12-02 19:43:36 / 0o605)不同——它在我起实例前已是这个状态(pre-launch 13 面快照里同值,整个会话 `ipma.exports` 33 件 0 差异),非本役所为,本轮只读未动。
  - 本役动过的盘:外接盘快照(上述)、证据目录 `evidence-r5-1203/`(213 件 121 MB,其中截图 35 张 PNG 均为 CDP 页面截图=目标窗口内容,无全屏截图)。
- **写后快照**(收摊后,三道锁):`snapshot --label p3-1203-r5-post` → `/Volumes/郑冰津/MA/快照/20261203-143710-p3-1203-r5-post`,方式 copy,文件 12409,登记 12404/盘上 12404/缺失 0,逐文件校验过,exit 0,14:37:10→14:39:32;按「只留一份」替换了本役的 pre 快照。`list` 现仅此一份(另有 11-30 的 `.incomplete-20261130-111412-…` 旧残目录,先于本役存在,未动)。证据 `guard-snap-post.log`、`final-state.txt`。

## C ③ 桥动作提速(本轮重点)——**过**

量法:自起实例画布里,真实鼠标点 remotionProduction 节点「打开预看成片」(命中坐标 1122.9,264.6)与 workbench 节点「打开工作台」(调试键放开后,1356.0,218.8);guest 侧页内 MutationObserver 记「点击→壳/读取中→video 出现→loadedmetadata/canplay」,guest Network 记入队与取件请求;派发时刻取当日诊断 jsonl 里 `comfyAction.dispatch` 的 `timestamp`(=主进程落盘时刻,比渲染进程里 `logEvent` 调用晚一个 IPC)。脚本 `fv.mjs`、`open.mjs`、`dispatchgrid.py`;汇总 `fv-table.txt`、`wb-table.txt`、`dispatch-grid.txt`。

### C.1 预看成片 7 次(③ 三次 + ④ 凑首开/再开;全部真实点击)

| 开 | 角色 | 点击(UTC) | 点击→壳+「正在读取本章成片清单…」 | 点击→入队 POST | 派发(UTC) | 点击→派发 | 点击→video 出现 | 点击→canplay |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| open1 | 首开(mount#1) | 06:14:22.572 | 94.9 ms | 108 ms | 06:14:22.886 | 314 ms | 1123.0 ms | 1136.4 ms |
| open2 | 再开 | 06:15:36.348 | 95.6 ms | 99 ms | 06:15:36.887 | 539 ms | 1107.8 ms | 1112.4 ms |
| open3 | 再开 | 06:16:07.525 | 93.7 ms | 97 ms | 06:16:07.886 | 361 ms | 1104.4 ms | 1109.5 ms |
| open4 | 首开(第二组) | 06:24:20.255 | 96.7 ms | 101 ms | 06:24:20.388 | 133 ms | 1125.2 ms | 1131.6 ms |
| open5 | 再开 | 06:24:36.727 | 95.1 ms | 98 ms | 06:24:36.889 | 162 ms | 1106.4 ms | 1111.2 ms |
| open6 | 首开(mount#2,引擎重启后) | 06:32:30.809 | 95.9 ms | 110 ms | 06:32:31.391 | 582 ms | 1122.8 ms | 1136.4 ms |
| open7 | 再开 | 06:32:57.463 | 93.5 ms | 97 ms | 06:32:57.891 | 428 ms | 1104.7 ms | 1110.0 ms |

- 「界面出现」两档:浮层壳与「正在读取本章成片清单…」是画布本地动作,7 次都在点击后 93.5–96.7 ms;真正的成片界面(video 出现)在 1104.4–1125.2 ms,canplay 在 1109.5–1136.4 ms。
- 每次开的请求序列一致:点击后约 100 ms `POST /comfy/bridge/actions` 200 → 紧跟首次 `GET /comfy/bridge/final-video?…` 404(宿主暂存未落地,+97…+118 ms)→ 派发 → 页面按秒重试,第二次 GET 在 +1103…+1123 ms 得 200 → 3–5 ms 后 video 出现并 canplay。即**现在的下限约 1.1 秒是画布侧「每秒一次」的有界重试定的**(派发在 +0.13…+0.54 s 就到了,取件要等下一拍)。
- 宿主 toast 7 次均 0;会话口逐开换新(见 B),上一次的口在下一次打开时已不听。

### C.2 后期工作台 3 次(真实点击;调试键窗内)

| 开 | 点击(UTC) | 点击→iframe 出现 | 点击→英文占位「No chapter loaded」 | 点击→中文终态「本章工作台未能打开」 | 点击→派发 |
| --- | --- | --- | --- | --- | --- |
| wb1 | 06:18:29.186 | 124 ms | 274 ms | 724 ms | 199 ms |
| wb2 | 06:19:17.520 | 121 ms | 121 ms | 722 ms | 366 ms |
| wb3 | 06:19:40.388 | 124 ms | 124 ms | 726 ms | 498 ms |

- 「界面出现」:iframe(统一壳)点击后约 121–124 ms 出现;工作台页面拿到宿主推进去的上下文后翻成终态在 722–726 ms(r3 同一动作是 +1323 / +1921 ms)。终态仍是 chapter-001 的既有数据面可读拒空态:正文 924 字,空态首行「本章工作台未能打开」「本章有 19/19 条素材盘上不存在或为空,工作台无法打开:」(逐镜列 `sb-chapter-001-001(video;盘上不存在)`…);与 r2/r3 同态,未判。
- 取件:wb1 `GET /comfy/bridge/workbench` 404 ×1 → 200 ×1;wb2/wb3 200 ×2,无 404。

### C.3 派发是否还在 5 秒栅格上——**不在**

当日 `diagnostics-2026-12-03.jsonl` 里 `comfyAction.dispatch` 共 11 条(基线 22 行里 0 条,全部出自我起的实例):

| item | kind | 派发(UTC) | 最近一次点击(UTC) | 点击→派发 | 相位 mod 500 ms | 相位 mod 5 s |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | final-video-open | 06:14:22.886 | 06:14:22.572 | 314 ms | 386.0 | 2886.0 |
| 2 | final-video-open | 06:15:36.887 | 06:15:36.348 | 539 ms | 387.0 | 1887.0 |
| 3 | final-video-open | 06:16:07.886 | 06:16:07.525 | 361 ms | 386.0 | 2886.0 |
| 4 | workbench-open | 06:18:29.385 | 06:18:29.186 | 199 ms | 385.0 | 4385.0 |
| 5 | workbench-open | 06:19:17.886 | 06:19:17.520 | 366 ms | 386.0 | 2886.0 |
| 6 | workbench-open | 06:19:40.886 | 06:19:40.388 | 498 ms | 386.0 | 886.0 |
| 7 | stage-doc-save | 06:22:54.388 | 06:22:54.018(近似:点击紧随 typed 记录) | ≈370 ms | 388.0 | 4388.0 |
| 8 | final-video-open | 06:24:20.388 | 06:24:20.255 | 133 ms | 388.0 | 388.0 |
| 9 | final-video-open | 06:24:36.889 | 06:24:36.727 | 162 ms | 389.0 | 1889.0 |
| 10 | final-video-open | 06:32:31.391 | 06:32:30.809 | 582 ms | 391.0 | 1391.0 |
| 11 | final-video-open | 06:32:57.891 | 06:32:57.463 | 428 ms | 391.0 | 2891.0 |

- 相邻派发间隔:74001 / 30999 / 141499 / 48501 / 23000 / 193502 / 86000 / 16501 / 474502 / 26500 ms;**mod 5 秒 = 4001 / 999 / 1499 / 3501 / 3000 / 3502 / 1000 / 1501 / 4502 / 1500 ms,互不相同**;mod 500 ms = 0–2 ms(时钟抖动)。
- 判读:11 条派发时刻 mod 500 ms 全落在 385–391 一个相位上(mount#1 为 .385–.389,webview 重挂后 .391,新 interval 起点),即派发钉在 **500 毫秒**的轮询栅格上;点击→派发 133–582 ms(10 条精确;item 7 近似)。修前勘察所记「全落在 5 秒栅格上」(r2:派发落在 …5.69 / …0.69 / …5.70,点击到派发 0.21–5.01 s;r3:三条派发 mod 5 秒同为 2.43)已不成立。

## D ④ R8 预看成片——**过**

- **首开 ×3**(open1 / open4 / open6):点击→canplay 1136.4 / 1131.6 / 1136.4 ms。**关掉再开 ×4**(open2 / open3 / open5 / open7):1112.4 / 1109.5 / 1111.2 / 1110.0 ms。预期「再开约 1.5 秒以内」成立;修前再开 5.1–6.1 秒(r2:6123 / 5116 / 5123 / 5112 ms;r3:5133 ms)。
- **可播**:open1 / open3 / open5 / open6 各真实点一次原生播放钮(270.7,952.3),currentTime 都从 0 走到约 3.22(采样 13 行、3.1 秒,buffered 推进到约 17.3 秒),再真实点一下暂停在 ct 4.17–4.20;截图 `fv-open{1,3,5,6}-03-playing.png`(已看 open1 那张:0:03 / 3:30,「当前版 道劫EP01-断剑为谁而鸣-4K.mp4 · 2026-12-03 13:11 · 716.3 MB」,「上一版」禁用「本章只有一个成片版本,没有上一版可切换」)。video:3840×2220,duration 210.791667 秒,readyState 4,paused,autoplay false,controls,error null;面板 [24,24,1872,1002]。
- **关预览**:7 次均真实点 ✕(1865.3,48.9),层即拆(overlays 空)。
- **读句柄**(`lsof -nP -p 44569` 里对成片件的句柄;主进程 lsof 总行数同期 159–169):
  - 未播放就关的开(open2 / open4 / open7):开前 0 → 开后 0 → 关后 +2.5 / +6 / +12 秒均 0。每次开有 2 条被播放器中止的续传(206 后 `net::ERR_ABORTED`),**没有再各留一个句柄**(r2 记的是每中止一次续传多留一个,9→13)。
  - 播放过再关的开(open1 / open3 / open5 / open6):开后 0 → 播放中 1(fd 93r / 95r / 84r)→ 暂停后 1 → 关前 1 → **关后 +2.5 秒仍 1**。之后归零的时刻:open5 与 open6 在 +8.1 秒仍为 1、**+12.15 秒为 0**;open3 在 +12.6 秒仍为 1(其间 +6 秒经 CDP 对 guest 做过一次强制 GC,无效),+37.3 秒时已为 0;open1 在 +2.8 秒仍为 1,+32.2 秒时已为 0(两次都是事后手动 `lsof` 读到的边界,未夹到更细)。
  - **不累积**:7 次开前读数都是 0;应用退出后 0(`post-quit-checks.txt`)。
- 旧会话失效(R8-4 同类读数,顺带):每次再开媒体桥换新口新令牌,上一次的口在下一次打开时已不在听;7 个会话口退出后 0 listener。
- sidecar 侧 `POST /comfy/bridge/final-video`:全程 200 ×7、**400 ×0**;`GET /comfy/bridge/final-video` 404 ×7(每开一次一条,落地前的那一拍)/ 200 ×7(r2 是 404 ×24 / 200 ×6)。
- 媒体令牌只报前 8 位:open1 `64151d73…`、open2 `fb140d39…`、open3 `e0bebb0a…`、open4 `44c30380…`、open5 `0d726a3c…`、open6 `a63db2be…`、open7 `9f7e2752…`;会话随实例退出已失效。证据里的媒体 URL 均已打码。

## E ② 回归——**过**

### E.1 AC13①–⑤(量测窗 06:17:25→06:20:11,覆盖工作台三开 + 导出键真实点击 + 三关)

窗前在 guest localStorage 置调试键 `manying.workbench.debugOpen=1`(经宿主自家的 `__myStagePatch` 令节点重渲后钮启用;键 24→25;节点 6 尺寸 760×508→760×474),窗后摘除(键 25→24、尺寸回 760×508、钮回禁用「本机暂未开放」);视口未动。本轮未做节点拖拽(与 r3 同)。

- ① **不离开画布——过**:guest `performance.timeOrigin` 1796278306395.8 在 base2 / open1 / closed1 / open2 / closed2 / open3 / closed3 / final 八点恒定;宿主 webview 数 1,宿主 epoch 标记 `r5-1796278365062` 每次关层后仍在。
- ② **工作流同一份——过**:`graph.serialize` sha16 35fdeb5def57d876(raw=stripped,125168 字节)窗内八点恒定。
- ③ **视口不动——过**:ds {scale 0.273, offset [19, 207]} 八点恒定。
- ④ **零切换——过**:engine.log 行数 383284→383284,`[MY开单]` 808→808;画布章恒 chapter-001。
- ⑤ **打开零写入——过**:13 面(size+mtime)快照 `snap-faces-pre-ac13.json` 对 `snap-faces-post-ac13.json`:IP/MA store(39162 条)/ exports / remotion / 引擎六面 / IndexedDB / Session Storage **0 差异**;Local Storage 仅 leveldb 压缩换文件;键级:宿主 31=31 逐键值同(receipts 键 `mystudio-comfy-action-receipts-v1` 两次均为 `{"queueId":"84470bb9…","ids":[]}`),guest 25=25 逐键值同。
- **AC-P4①——过**:app.log 窗内无新增(全程 6 行读全:1 空行 + DevTools listening + 2 行 mojo `Message 2 rejected by interface blink.mojom.Widget`(14:11:46 挂载、14:28:40 重挂各一)+ 2 行 `task_policy_set … invalid argument (4)`(14:28:40 重挂起新渲染进程时,base/process 的启动期噪声));诊断当日文件全文读毕,`Studio addJob` / `ensureSession` / `chapter-video` / `remotion-studio` / `openStageWorkflow` / `Renderer process gone` 全文件各 0 命中;LISTEN 快照夹住本窗(前 06:16:10、后 06:24:20)均只有 9851 / 17596 / 会话口 / 17595 / 17600 / 17001,无 Studio 代理口(窗内未单独快照,如实记)。
- **AC-P4②——过**:宿主视图文案恒为「音频参考驱动 5 分镜视频生成 · 4/6 · 缺：分配角色音色」,宿主 `[role=dialog]` 0,三次关层加载遮罩 0 命中(各 36 次采样);开层时遮罩仍闪(54 / 1 / 2 ms,r3 为 48 / 2 ms;AC13⑦ 旧留注,不判)。
- 开层细读(与 r2/r3 同态):宿主 toast 每开恰 1 条,type=error,「工作台未能打开:原因见工作台内说明」(17 字 1 行;06:18:29.429→06:18:33.576 / 06:19:17.939→06:19:22.087 / 06:19:40.932→06:19:45.073);guest 自绘错误条同句(rect [1679,1000,225,35],z 100000,12px);拒答态导出键 `button.ov-wb-export`「导出成片」disabled=true,title「本章工作台未能打开,没有可导出的工程(原因见工作台内说明)」,rect [1809,988.6,74,30.4],opacity 0.45,cursor not-allowed;对它真实点击(06:18:57.173)后 8.0 秒窗内宿主 toast 0、guest toast 0、`POST /comfy/bridge/workbench/project` 0 次。
- 证据 `ac13-wb{1,2,3}-log.json`、`ac13-wb{1,2,3}-{guest,host}.png`、`exportclick-log.json`、`canvas-r5-*.json`、`host-ls-{pre,post}-ac13.json`、`guest-ls-{pre,post}-ac13.json`、`loglines-{pre,post}-ac13.txt`、`snapdiff-pre-vs-post-ac13.txt`、`debugopen.json`、`debugremove.json`。

### E.2 F-3b「清单→单镜→返回」(引擎在,正常路径;真实点击)——**过**

- 真实点 storyboard 节点「详情」→ +138 ms「整章镜清单 chapter-001」,19 行,行 id `sb-chapter-001-001`…`sb-chapter-001-019`,无警示、无返回钮;guest `GET /my_daoyan/shot_detail?project=…&chapter=chapter-001` 200。
- 真实点第 1 行 → +127 ms「单镜详情 chapter-001」(#01 sb-chapter-001-001 ready v3),**返回钮在**:`data-act="back-list"`、文本「◀ 返回镜清单」、rect [41,88,1838,24]、命中测试过;`GET …shot_detail?…&shot_id=sb-chapter-001-001` 200、`chapter_image` 200。人审条读数「图片人审:已通过」,「通过」「驳回」两钮 disabled——**未点**。
- 真实点返回 → +106 ms「整章镜清单」19 行回放:正文(1661 字)与清单 HTML(5842 字)同下钻前**逐字相同**;返回点击到回放后 400 ms 内 guest **零 `/my_daoyan` 请求、零任何请求**。
- 回清单后再点第 2 行 → +133 ms「单镜详情」(#02),返回钮在;返回 → +104 ms 清单回放,逐字同、零请求。
- 真实点 ✕ 关层。宿主 toast 0。截图 `f3b-walk1-1-list.png`、`f3b-walk1-{A,B}-2-shot.png`、`f3b-walk1-{A,B}-3-after-back.png`(已看前两张)。脚本 `f3b-walk.mjs`,汇总 `f3b-walk-table.txt`。

## F ⑤ 新文案——**过(零写前提下真机复现)**

- 量前只读核:装机 asar(同一份 `11ac2d20…`)renderer 分片 `out/renderer/assets/studio-CgjoZPMp.js` 里,`if (kind === "storyboardTable") { const jsonResult = validateStoryboardJson(…); if (jsonResult.items) { if (source === "canvas") throw new Error("画布文本域只接受分镜表文本…分镜 JSON（Remotion 分镜源数据）目前没有直接编辑的入口"); saveAgentWorkData(…); …`——拒绝在两处 `saveAgentWorkData` 之前;新末句 ×1,旧末句「分镜 JSON 不在画布改」0 处(`asar-renderer-copy.txt`)。画布保存钩传 `source: "canvas"`(`canvas-stage-hooks.ts:148-156`,工作树该件干净)。
- 零写护栏(量前量后):audit 一致(14:22:22 与 14:23:40,应用在驾);chapter-001 的 30 个分片 sha256 逐件同(`c001-sha-cmp.txt`);13 面 `pre-f6` 对 `post-f6`:store / exports / remotion / 引擎面(除收件箱目录 mtime)/ IDB 0 差异,Local Storage 仅 leveldb 压缩;存盘只读探针前后逐项同(storyboardTable 4 条、最新 `work-1793080128496-k635mm` sha16 a1928a8b5ce2e718、23229 字;scriptDraft 10 条)。
- 复现(真实鼠标/输入事件):真实点 storyboardTable「编辑」→「编辑分镜表 · chapter-001」铺满层,文本域预填 23229 字、未改前「保存」禁用。
  - 第一次尝试**未点保存即停**:脚本用 Meta+A 全选没生效(选区落在第 49 字符处),`Input.insertText` 把探针插进了正文中间;脚本的保险(「文本域值逐字等于探针才点保存」)判不等 → ABORT,保存没点。
  - 第二次:程序选全(选区 0–23413)→ 真实 `Input.insertText` 换入 184 字探针 JSON(`[{"id":"sb-r5-probe-001","episodeId":"chapter-001","index":901,"trackKey":"r5-probe","trackId":"","duration":5,"prompt":"r5 probe","videoDesc":"r5 probe","assetIds":[],"state":"idle"}]`),核对文本域值逐字等于探针 → 真实点「保存」。
  - 状态行:+1 ms「保存中…」(保存钮禁用)→ **+3082 ms** 翻 error 色(rgb(224,108,117)),原文全文:「保存被拒：画布文本域只接受分镜表文本（与 App 工作台节点「编辑」浮层同一格式），不接受 JSON（Remotion 分镜源数据）：JSON 保存的是重新序列化后的分镜表，画布读回校验对它恒不一致。请粘贴分镜表文本保存；**分镜 JSON（Remotion 分镜源数据）目前没有直接编辑的入口**」——末句即新文案。宿主派发 item 7 @06:22:54.388Z(r2 是点击后 9134 ms 才翻、派发 +3.5 秒)。
  - 同句宿主 toast 1 条(type=error,140 字 1 行);r2 记的是「宿主 toast 0」,差异成因未核(r2 读数时刻在被拒后约 10 秒)。
  - 随后真实点「放弃修改并关闭」关层,层拆、草稿不留。
- sidecar 侧:`POST /comfy/bridge/stage/doc` 200 ×1(暂存)→ `GET /comfy/bridge/stage/doc?saveId=…` 200 ×1(宿主取件即吊销)。诊断对这次拒绝不记行(全文只有那条派发)。
- 截图 `f6-01-editor.png`、`f6-02-after-save.png`;日志 `f6-do.stdout`、`f6-replace.stdout`。受理文本保存后的读回状态本轮未做(禁做项)。

## G ⑥ 快轮询的代价(只读计数)——**量到:无风暴、无报错堆叠、渲染进程稳**

脚本 `poll.mjs`(参数 60 / 30 / 补杀一次),日志 `poll-log.json`、`poll-cdp-requests.json`,汇总 `poll-summary.txt`、`poll-analysis.txt`。

### G.1 画布页开着不动 60 秒(06:27:16.48→06:28:16.79,60307 ms;`document.visibilityState`=visible)

- sidecar 访问日志窗内 +213 行:`GET /comfy/bridge/actions` 200 ×**121**、`GET /comfy/bridge/storyboards` 200 ×30、`GET /comfy/engine/status` ×13、`POST /comfy/bridge/storyboards` ×13、`GET /comfy/bridge/writebacks` ×13、`GET /comfy/workflows/repo…json/content` ×13、`OPTIONS /comfy/bridge/storyboards` 204 ×10;非访问行 0、非 2xx 0。
- CDP 在宿主页侧逐条计时:`GET /comfy/bridge/actions` **120 次,1.99 次/秒**,相邻间隔 min 497 / p50 500 / p95 501 / max 502 ms——在途锁没有跳拍。全程 sidecar 日志里该端点共 3012 次(200),折算约 2.0 次/秒。
- 报错:窗内诊断新增 0 行、app.log 新增 0 行、engine.log 新增 0 行、CDP 异常 0。
- 宿主页 JS 堆:起 62.2 MB,每 10 秒采样 52.0 / 67.8 / 65.2 / 61.7 / 59.7 / 51.5 MB,止 52.9 MB(锯齿,无单调增长)。进程:宿主渲染进程 pid 44598 RSS 721.7→721.7 MB,guest 渲染进程 45289 797.7→799.8 MB,主进程 548.8→549.4 MB;60 秒内 CPU 时间主进程 +0.36 秒、宿主渲染 +8.5 秒、GPU 进程 +11.3 秒、guest 渲染 +2.0 秒(画布自身有三秒一次的 `/was/threejs/api/render` 在跑,无法把这部分归给快轮询,不归因)。

### G.2 引擎停约 30 秒(06:28:17.44 起,30812 ms)

- 做法:核对 17001 的监听进程 pid 45136 是本实例 sidecar(44630)的子进程、命令含 `ComfyUI/main.py` 后发 SIGTERM;12.0 秒后引擎刚回来监听(pid 59483)又补发一次 SIGTERM,凑「引擎不在」的时长。
- 时间线(相对 T0):杀#1 → +4186 ms 宿主状态轮询翻未跑、webview 卸载 → 同刻 `POST /comfy/engine/start` 200 → +12042 ms 引擎监听(pid 59483)→ +12044 ms 杀#2 → +21487 ms 引擎监听(pid 59940)→ +27878 ms webview 重挂(新 timeOrigin 1796279320463.7,8 节点)→ +30812 ms 窗末引擎在听。**引擎不在听共约 21.5 秒(0–12.0、12.04–21.49),webview 不在 23.7 秒。**
- sidecar 日志窗内 +202 行(约 6.5 行/秒;空闲窗是 3.5 行/秒):`POST /comfy/bridge/reference` 200 ×86(全在 +23.5…+27.9 秒,重挂时宿主重推分镜图引用;**400 ×0**)、`GET /comfy/bridge/actions` 200 ×62、`GET /comfy/jobs/737c7566aed7` ×20、`engine/status` ×8、`POST storyboards` ×6、`writebacks` ×6、`GET storyboards` ×4、`OPTIONS` ×2、workflows content ×2、`POST /comfy/engine/start` ×1、`GET /comfy/engine/remote` ×1;非 2xx 0、5xx/Traceback 0;非访问行 2:「comfy-engine: 检测到引擎退出,自动拉起」「comfy-engine: 守卫拉起失败: 引擎进程启动后立刻退出了,请查看日志:…engine.log」。
- 有没有请求风暴:**没有**。`GET /comfy/bridge/actions` 窗内 61 次(1.98 次/秒),webview 卸着的那 23.7 秒里宿主照常每 500 ms 拍一次(最大间隔 1431 ms);唯一的小突发的在重挂那一秒(第 27 秒 7 次),随即回到每秒 2 次。guest 侧请求在引擎不在时一律 `net::ERR_CONNECTION_REFUSED`(api/jobs ×3、threejs render ×3、progress ×2…),无重试堆叠。
- 渲染进程是否稳定:**稳**。宿主渲染进程 pid 44598 全程未换(无 `Renderer process gone`,诊断窗内新增 0 行,CDP 异常 0);guest 渲染进程因 webview 重挂换成 pid 60422(预期)。宿主页 JS 堆 57.2 MB → 重挂刚完成 166.6 MB(重挂时宿主页发出 62 个 `data:image/jpeg…` 图片请求,单个最大 6.24 兆字符)→ 20 秒后 67.2 MB。RSS:宿主渲染 721.7→975.8 MB、主进程 549.4→647.3 MB(窗末读数,其后是否回落未量)。
- 验完引擎已回:窗末 pid 59940 在听(本实例 sidecar 的子进程),全机只有这一个引擎进程(`engine-after-poll.txt`);重挂后 20 秒(C 段)sidecar +70 行、`GET /comfy/bridge/actions` 41 次(2.05 次/秒)、非 2xx 0、异常 0。
- 引擎日志窗内 +483 行(两次启动的启动日志);整个会话 engine.log 383038→383772,`[MY开单]` 805→812(+3 条「路由已挂载」+ 每次挂载「named-temp-refreshed」「kept-modified」各 1),无 `got prompt` / `Prompt executed`(没跑过工作流)。
- 引擎回来后的零写:`snap-faces-post-poll.json` 对 `snap-faces-post-f6.json`:store / exports / remotion / 引擎面 0 差异,只有 webview 存储的 leveldb 压缩换文件。

## H ⑦ 返回钮边界——**过(模拟前提;真实引擎死亡路径下该前提不可达)**

- 为什么真前提量不了:r3/r4 与本役 G.2 都量到引擎死后宿主 ≤5 秒即卸 webview(本役 +4.19 秒),引擎 ≥12 秒才回,浮层活不到「恢复」那一刻。
- 换法(不改应用、不写盘):对 guest 的 CDP 会话开网络离线模拟(`Network.emulateNetworkConditions offline=true`,只有 guest 取不到引擎,宿主状态轮询照常,webview 不卸)→ 开 storyboardTable「详情」得降级清单 → 关离线=「引擎恢复」→ 点行。脚本 `boundary.mjs`,汇总 `boundary-table.txt`。
- **A 段(不动数据,行数相符)**:离线开 → +450 ms「整章镜清单」19 行载荷清单(行 id 为空,idx 1…19),横幅原文「整章 16 列表格暂不可读(引擎不可达(未启动或网络不通)),已降级为镜清单;镜清单路由亦不可读(引擎不可达(未启动或网络不通)),改用节点载荷清单」(与 r3 引擎死亡时逐字同;`shot_table` / `shot_detail` 两请求 `net::ERR_INTERNET_DISCONNECTED`);恢复(探针 fetch 回 404=可达),宿主 webview 数 1、浮层仍开;真实点首行 → +490 ms 对得上镜,**直达「单镜详情」**(不是失败面),返回钮在;真实点返回 → +96 ms 回放屏上那份降级清单(HTML 5761 字、正文 1740 字逐字同),返回后零 `/my_daoyan` 请求。
- **B 段(仅 guest 内存:把 storyboardTable 载荷 `tableRows` 经 `__myStagePatch` 裁成 18 行;节点尺寸 760×642 不变)**:离线开 → +445 ms 降级清单 **18 行**;恢复;真实点首行 → +489 ms 引擎 19 镜 ≠ 18 行,**对不上 → 渲染出新清单**:「整章镜清单」19 行带 id,警示原文「表/分片换代不一致，请重开工作流（本清单按最新分片渲染，点击行按镜 id 直达）」(HTML 5842 字,与屏上那份 18 行清单不同);从新清单真实点第 3 行 → +489 ms「单镜详情」,返回钮在(`shot_detail?shot_id` 200;`chapter_image` 回 400,未追);真实点返回 → +99 ms **回到的是新清单**(HTML 与正文同下钻前逐字同,带那条警示),不是旧的 18 行载荷清单;返回后零 `/my_daoyan` 请求。
- 复原:以原载荷回写,行数回 19(JSON 长 60768),serialize sha 回到裁剪前的 ada40447f6d56655;guest 网络探针恢复(200/404 可达)。复原调用返回 patched=0(届时节点载荷已与原件等价,且不是我裁的那份对象——推断是其间宿主的保鲜把真载荷推了回来,未追),不影响判定——点行时用的是开层那一刻记下的 rowCount=18。
- 判读:评审① 所记「返回回到屏上从没显示过的旧清单」在装机包(引擎下发的 `detail.js` sha16 43c17f4c506328e0,与 HEAD 同)上不复现,返回恒回屏上这份。**前提是模拟的**:网络层断的是 guest 一侧,不是引擎进程死亡;真实用户在本机到不了这个状态。截图 `boundary-{A,B}-*.png`(已看 B 段降级清单与返回后新清单两张)。

## I 顺带发现(不判,供记账)

1. **关层后成片件的 1 个读句柄不是立刻放**:播放过再关,主进程对该 mp4 的读句柄关后 +2.5 秒仍在;归零落在关层后 +8.1…+12.2 秒之间(open5、open6)、+12.6…+37.3 秒之间(open3)、+2.8…+32.2 秒之间(open1);对 guest 做强制 GC 无效。不累积(每次开前都是 0),r2 那种「中止一次续传多留一个」已随 pipeline 修复消失。释放由什么触发未定谳。
2. **现在「点击→可播」的下限约 1.1 秒是画布侧定的**:派发 0.13–0.54 秒就到了,页面却要等下一拍(每秒一次)才去 `GET /comfy/bridge/final-video` 取件;每次开固定先吃一个 404。
3. `consumeComfyBridgeActions` 每拍无条件 `writeReceipts`(=一次 `localStorage.setItem`,内容相同;`comfy-bridge-action-consumer.ts:90`),现在每秒两次;落盘量未单独量(会话内 Local Storage leveldb 文件集体积基本不变,613 KB 的 ldb 换代后 613 KB)。
4. webview 一重挂,宿主页就为 62 个 `data:` 图片请求付出约 110 MB 的瞬时堆增长(单个 6.24 兆字符),20 秒后回落;宿主渲染进程 RSS +254 MB 是否回落未量。是既有挂载行为(每次引擎重启都有),非本轮改动所致。
5. 引擎停窗里 sidecar 打了一行「守卫拉起失败: 引擎进程启动后立刻退出了」——是我补杀那一刀正落在守卫拉起的进程刚监听 2 ms 时(`engine_manager.py:2906-2907` 的判据),守卫就此停手;之后 pid 59940 起来了,但日志里没有第二条「自动拉起」、也只有一条 `POST /comfy/engine/start`,由谁拉起未追。真实用户不会在引擎刚起 2 毫秒时杀它。
6. app.log 新见两行 `task_policy_set … invalid argument (4)`(base/process,重挂起新渲染进程时);mojo「Message rejected by blink.mojom.Widget」在挂载/重挂各一行(r3 没有、r2 有六行)。
7. ⑤ 的拒绝同时弹了一条宿主 error toast(r2 记 0);诊断不记这次拒绝。
8. 单镜 #03 的 `chapter_image` 请求回 400(#01/#02 回 200),未追。
9. F-3b 正常路径下,单镜详情开层时 guest 会发一次 `POST /my_bridge/open_receipt`(200),是应用自己的开层回执。
10. 成片件已被别的会话在今天 13:11 重出(751 MB),本章仍只有一版。

## J 收摊核对

- **实例退出**:14:36:38.191 本地(06:36:38.191Z)对 pid 44569 发 SIGTERM,0.6 秒后退出(06:36:38.797Z);退出前实例树 pids=[44569,44573,44574,44598,44630,45008,59940,59941,60422],应用退出后**遗留子进程 0**(sidecar 自行收摊:日志末三行「收到退出信号,收摊:放端口 → 停引擎 → 释放锁」「shutdown complete」「[exit] code=0 signal=null」;诊断「sidecar image-gen 退出 code=0 signal=null」)。证据 `quit-44569.log`。
- **端口**:9851 / 17001 / 17595 / 17596 / 17600 及 7 个 R8 会话口退出后 0 listener;全机 LISTEN 表里无任何漫影/sidecar/引擎口;漫影主进程 0(`post-quit-checks.txt`)。Chrome for Testing(pid 51242,9222)、pid 65304(18517)、pid 43487(55343)仍在、未动。
- **存盘写锁**:`store/studio-workflow/.storage-write-lock.json` 不存在,store 下无 *lock* 残留。
- **审计**(共 7 次,全部「一致 12404/12404」):14:06:43 与 14:10:17(起实例前,对照 r4-pre / r5-pre);14:22:22(⑤ 前,应用在驾)与 14:23:40(⑤ 后,应用在驾);14:36:27(退出前,应用在驾);14:37:05(退出后,对照 r5-pre);14:39:43(写后快照后,对照 r5-post)。
- **零写对拍(全程)**:`snap-faces-pre-launch.json` 对 `snap-faces-final.json`:IP/MA store(39162 条)只上述根层 6 件 mtime 变;exports 33 件、remotion 524 件 0 差异;引擎面 my-nodes 165 条 mtime 更新(启动同步,size 同),input / output / temp / user-workflows / remotion-studio 0 差异,bridge-inbox 只 `stage/stage-doc-save/` 目录 mtime;webview 三面是 leveldb 压缩噪声。存盘只读探针 pre-launch 与 final 逐项同(`store-pre-launch.json` / `store-final.json`);chapter-001 的 30 个分片 sha 收摊后与 ⑤ 前同。
- **调试键**:guest localStorage `manying.workbench.debugOpen` 已摘(25→24);视口 ds 全程未动;节点 6 尺寸回 760×508;B 段内存裁剪已复原。
- **删文件**:本轮未删任何文件。唯一接近的两处:①探针自己生成的两件超大输出(`poll-log.json`、`poll-cdp-requests.json` 各 129 MB,里头是宿主页 `data:` 图片请求的整条 URL)做了**就地改写压缩**(截断长串,文件名不变,现 57 KB / 142 KB),没有删;②外接盘快照的「旧换新」是快照工具自己的「只留一份」行为(pre 与 post 各一次)。
- **工作树**:`git status --short` 开工 105 条 → 收摊 105 条,逐行相同;HEAD 仍 4c10d0dee。本役只新增本文件与证据目录(在 `.gitignore:135` 的 `.trellis` 忽略范围内,未 add 未提交)。
- **sidecar 日志全量分类**(5493 行:访问日志 5483 行逐行归入 method/path/status,非访问 10 行全列;`sc-summary.txt`):`GET /comfy/bridge/actions` 200 ×3012、`GET /comfy/bridge/storyboards` 200 ×741、`GET /comfy/engine/status` 200 ×311、`GET /comfy/bridge/writebacks` 200 ×302、`POST /comfy/bridge/storyboards` 200 ×302、`GET /comfy/workflows/repo…json/content` 200 ×295、`OPTIONS /comfy/bridge/storyboards` 204 ×246、`POST /comfy/bridge/reference` 200 ×148(400 ×0)、`GET /comfy/jobs/<2 个 job>` 200 ×37、`POST /comfy/bridge/actions` 200 ×11 / `OPTIONS` ×11 / `/actions/ack` ×11、`GET /comfy/engine/remote` 200 ×8、`GET /comfy/bridge/final-video` 200 ×7 / 404 ×7、`POST /comfy/bridge/final-video` 200 ×7(400 ×0)、`GET /comfy/bridge/workbench` 200 ×5 / 404 ×1、`POST /comfy/bridge/workbench/context` 200 ×3、`/health` 200 ×2、`POST /comfy/engine/start` 200 ×2、`POST /comfy/bridge/stage/doc` 200 ×1 / GET ×1;非 2xx 共 8 行=final-video GET 404 ×7 + workbench GET 404 ×1;非访问 10=启动 5 + 「检测到引擎退出,自动拉起」×1 + 「守卫拉起失败…」×1 + 收摊 3。
- **诊断**(当日文件 22→51 行,新增 29 行全读,`diagnostics-full-read.txt`):启动 TTS 健康探针 4 行(127.0.0.1:17593 `/health` fetch failed,与历轮同)、Renderer finished loading、Startup maintenance ×2、Asset batch-match ×6、`comfyAction.dispatch` ×11、退出瞬间 TTS 探针 4 行(SIGTERM 竞态)、sidecar 退出 1 行;`comfyAction.deferred` 0、warn 0。
- **engine.log**:383038→383772(+734;三次引擎启动的启动日志 ×3 组、`[MY开单]` +7、Private file cleanup ×2、KJNodes `PatchTritonVAE requires triton` 的 Traceback ×3 组=既有启动噪声),无 `got prompt` / `Prompt executed`。注:第一版分类脚本用文本模式读、把进度条的 `\r` 也当换行,误报 52 万行;已改二进制读重出(`engine-delta-summary.txt`)。
- **成片件**:size 751099464、mtime 2026-12-03 13:11:13、mode 0o644,本轮未动;机器上无进程再持有它。
- **交卷前末次状态核对**(14:51:00,只读,`final-state-1451.txt`):按路径精确匹配装机主程序与助手(`ps … comm | grep -F '漫影工作室.app/'`)0 条、`pgrep -x 漫影工作室` 0 条;本役 5 个实例口与 7 个 R8 会话口 listener 0 条;键鼠空闲 8259.63 秒;HEAD 4c10d0dee、`git status` 105 行;快照清单仅 `20261203-143710-p3-1203-r5-post`(校验过、登记 12404 盘上 12404)。**一处读数瑕疵如实记**:14:50:37 那一次我用 `pgrep -fl '漫影工作室' | grep -v pgrep | wc -l` 模糊匹配数到 5 条——管道直接数了条数、没逐条看是什么(未核实),不能当成「有漫影实例」也不能当成「是别的会话的 shell」;此后两次精确匹配均为 0,本件以精确匹配为准。

## K 未量 / 未做清单

| 项 | 态 | 原因 |
| --- | --- | --- |
| ⑦ 真引擎死亡路径下的「浮层开着时引擎恢复」 | 未量(不可达) | webview 在引擎死后 ≤5 秒即卸(本役 +4.19 秒),引擎 ≥12 秒才回;只量了模拟前提(H) |
| 关层后读句柄释放的精确时刻与释放机制 | 未量 | 四次只夹出区间(+8.1…+12.2 / +12.6…+37.3 / +2.8…+32.2 秒);强制 GC 无效,由什么触发未定 |
| 宿主渲染进程重挂后 RSS +254 MB、主进程 +98 MB 是否回落 | 未量 | 实例随后即退 |
| 每拍 `writeReceipts` 的落盘量 | 未量 | 60 秒窗两侧没有只包住它的 13 面快照 |
| 60 秒空闲窗里的 CPU 时间归属 | 未量 | 画布自带三秒一次的渲染请求,分不开 |
| 工作台窗内的 LISTEN 快照 | 未做 | 只用窗前(06:16:10)、窗后(06:24:20)两张夹住 |
| 引擎停窗里 pid 59940 由谁拉起 | 未追 | 日志无第二条自动拉起、只一条 start |
| 单镜 #03 `chapter_image` 400、⑤ 宿主 toast 与 r2 读数之差、Meta+A 全选未生效的原因 | 未追 | 不在本轮判项 |
| 受理文本保存后的读回状态、F-6 改一字保存 | 未做 | 禁做项(会把已审镜翻回待审) |
| AC-R8-2 两版切换、节点拖拽 | 未做 | 本机仅一版;派单未列 |
| build-mac.sh exit=0、签名证书 | 未重核 | 派单明示装机包没变、不重打包;本役只核哈希一致 |
| vitest / 机器例 | 未跑 | 派单未列 |

## L 证据位置(均在 `.trellis/tasks/12-01-stage-canvas-phase3-migration/research/evidence-r5-1203/`,213 件 121 MB,未入 git)

- 脚本(均为 r3/r2/r4 件改路径与端口的自持副本或本役新写):`fv.mjs`(预看成片主探针,新写)、`poll.mjs`(⑥,新写)、`f3b-walk.mjs`(F-3b 正常路径,新写)、`boundary.mjs`(⑦,新写)、`f6.mjs`(r2 件,探针 id 改 r5)、`open.mjs / close.mjs / exportclick.mjs / debugopen.mjs / debugremove.mjs / canvas.mjs / discover.mjs / host.mjs / g.mjs / targets.mjs / pollcheck.mjs / launch.mjs / quit.mjs / lib.mjs / cdp.mjs`、`snapfaces.py / snapdiff.py / store-probe.py / logsum.py`、`c001sha.py(新)/ dispatchgrid.py(新)/ fvtable.py(新)/ pollsum.py(新)/ bsum.py(新)/ f3bwalksum.py(新)/ sumfv.py(新)`、`asar_tool.py / asar_scan.py`(r4 件)。
- ③④:`fv-open{1..7}-log.json`、`fv-open{1..7}.stdout`、`fv-table.txt`、`dispatch-grid.txt`、`wb-table.txt`、`ac13-wb{1,2,3}-log.json`、截图 `fv-open{1..7}-01-open.png`、`fv-open{1,3,5,6}-02-controls.png`、`fv-open{1,3,5,6}-03-playing.png`。
- ②:`canvas-r5-*.json`(15 份)、`exportclick-log.json`、`ac13-wb{1,2,3}-{guest,host}.png`、`host-ls-*.json`、`guest-ls-*.json`、`debugopen.json`、`debugremove.json`、`f3b-walk1-log.json`、`f3b-walk-table.txt`、`f3b-walk1-*.png`。
- ⑤:`asar-renderer-copy.txt`、`f6-do.stdout`、`f6-replace.stdout`、`f6-01-editor.png`、`f6-02-after-save.png`、`c001-sha-{pre-f6,post-f6,final}.txt`、`c001-sha-cmp.txt`、`store-{pre-f6,post-f6}.json`、`snapdiff-pre-vs-post-f6.txt`、`guard-audit-{pre,post}-f6.log`。
- ⑥:`poll-log.json`、`poll-cdp-requests.json`、`poll-summary.txt`、`poll-analysis.txt`、`snap-faces-post-poll.json`、`snapdiff-postf6-vs-postpoll.txt`、`engine-after-poll.txt`。
- ⑦:`boundary-{A,B}-log.json`、`boundary-{A,B}.stdout`、`boundary-table.txt`、`boundary-{A,B}-*.png`、`installed-detailjs.txt`、`netcheck-post-boundary.json`、`canvas-r5-post-boundary.json`。
- 纪律与收摊:`install-check.txt`、`launch.txt`、`instance-tree-1.txt`、`hid-probes.txt`、`guard-audit-{pre-launch,pre-f6,post-f6,pre-quit,post-quit,post-snap}.log`、`guard-snap-{pre,post}.log`、`snap-faces-{pre-launch,post-mount,pre-ac13,post-ac13,pre-f6,post-f6,post-poll,post-all,final}.json` 与 `snapdiff-*.txt`、`store-{pre-launch,pre-f6,post-f6,final}.json`、`ipma-root6-vs-head.txt`、`mynodes-diff.txt`、`quit-44569.log`、`post-quit-checks.txt`、`final-state.txt`、`final-state-1451.txt`、`git-status-{start,end}.txt`、`git-status-cmp.txt`、`head{,-end}.txt`、`loglines-*.txt`。
- 日志读全:`app.log`、`app-log-full.txt`、`sc-summary.txt`(sidecar 5493 行全量分类)、`diagnostics-full-read.txt`(当日 51 行全读)、`engine-delta-summary.txt`(+734 行分类)、`engine-log-lines-final.txt`。
- 没有全屏截图;媒体桥令牌只留前 8 位(证据里的媒体 URL 已打码,`token=` / `sig=` 类键值 0 处)。证据里出现的 32 位十六进制串是 sha256 摘要、git 对象号,以及 guest 的 ComfyUI `client_id`(页面客户端标识,不是令牌,未打码)。
- 证据里两处读数瑕疵如实记:`f3b-walk1-log.json` 等件里 `webviewCount` 一栏是我在 guest 文档里数的(恒 0,无意义),宿主 webview 数以 `readHost` 的读数(恒 1)为准;`exportclick-log.json` 里那条 `GET 127.0.0.1:17001/comfy/bridge/workbench -> 404` 是我探针自己发的上下文探测,不是应用请求。
