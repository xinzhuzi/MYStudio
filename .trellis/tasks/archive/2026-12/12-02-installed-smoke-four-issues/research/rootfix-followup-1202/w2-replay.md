# W2 第 4a 重放读数(1202 rootfix-followup)

**状态:未执行(停手)。没拿到 400 应答原文。** 本段没起过应用、没发过 curl;`w2-replay-1.json`、`w2-replay-2.json` 不存在;克隆**没删**(重跑还要用,`.mystudio-smoke-keep-clone` 在)。

## 1. 为什么停(两条停手条件先后命中)

1. **停手条件 3(包指纹变了)。** 我 19:38:13 做前置时亲读装机包是 `3eb1eab8…`(W3 六格、L6 用的那个包);驱动 19:41:50 在「起应用前」那一步现读,已是 `7267be46…` → 驱动自己 STOP,没走到起应用那一步。
2. **停手条件 1(17001 有人听)+ 互斥规矩(17595 被占、生产应用在驾)。** 19:42:28 起有一个不是我的漫影实例(生产数据目录)在跑,19:42:33 它的 sidecar 占了 17595,19:44:01 生产引擎起来占了 17001。按规矩:17001 有人听就不起任何克隆应用;不杀别人的实例。

## 2. 时间线(全部现读;命令与输出见第 7 节)

| 时刻 | 读数 |
| --- | --- |
| 19:38:13–14 | 硬前置全过:17001 / 17595 / 9333 `lsof … -sTCP:LISTEN` 全 rc=1;漫影进程 0、`pgrep -fl '[C]omfyUI\|[c]omfyui'` 0 行;克隆目录在、标记在(28 字节,12:51);生产与克隆 `remote-engine.json` 都不存在;装机包 `app.asar` mtime **2026-12-02 13:04:38**、286472685 字节、sha256 **`3eb1eab85bbc5fa3fd44cfb874940e3ae83c3b3773cc4bf725b4d3615c2a6ac6`** |
| 19:39 | 在用输入目录(`/Users/zhengbingjin/Project/IP/漫影工作室/comfyui/input`,取自生产 manifest `inputDir`)mtime 基线 504 行(39 `my-shot-*` + 465 `my-asset-*`),与 13:53 的 `l6-engine-input-final.txt` 逐行相同 → `w2-replay/engine-input-before.txt`;生产清单哈希 A1 `1b5e7f78…`(mtime 12-01 23:43:28);`git status --porcelain` 17 行 |
| 19:38:16–18 | (旁证)`/Applications/漫影工作室.app/Contents` 目录 mtime 19:38:16、`Contents/MacOS/漫影工作室` mtime 19:38:18 → 换包发生在我亲读之后 2–4 秒。构建日志 `apps/release/build-logs/electron-vite-build-20261202113621792.log`(19:36)、`electron-builder-20261202113621792.log`(19:38)。18:56–18:59 还有一对构建日志(`…105654862`),但 19:38:13 装机包仍是 13:04 那个 |
| 19:41:49–51 | 驱动 `w2-replay/w2_replay.sh` 开跑(日志 `w2-replay/driver.log`)。19:41:50 现读装机包:mtime **2026-12-02 19:36:44**、286496683 字节、sha256 **`7267be467230668b70ae868fa93c7651f86a7fd140db0e669322d47ca257715a`** → 与开工亲读不同 → STOP。补做的收尾读数:输入目录 504 行与基线 diff 为空;17001 / 17595 / 9333 均无监听;漫影进程 0;带克隆路径的进程 0 |
| 19:42:28 | 别人的实例起:PID 33196 `/Applications/漫影工作室.app/Contents/MacOS/漫影工作室 --remote-debugging-port=9777`(父进程 1;Helper 带 `--user-data-dir=/Users/zhengbingjin/Library/Application Support/漫影工作室` = 生产数据目录)。谁起的没查 |
| 19:42:33 | 它的 sidecar PID 33256(`python3 -m image_gen.main --host 127.0.0.1 --port 17595`,cwd = 装机包 `Resources/backend`)监听 17595 |
| 19:44:01 | 生产引擎起:PID 34402(父 33256)`…/comfyui/venv/bin/python …/comfyUI/main.py --listen 127.0.0.1 --port 17001 … --input-directory /Users/zhengbingjin/…`(输出截断),监听 17001 |
| 19:45:26–27 | 收尾现读:17001 有监听(python 34402)、17595 有监听(python 33256)、9777 有监听(漫影 33196)、9333 无;漫影进程 4 个(都不是我的);带克隆路径的进程 0 个;装机包仍是 `7267be46…` |
| 19:47:02 | 再读一遍端口:同上,四个状态没变 |

## 3. audit(19:45:26 跑;本段没起过应用,这条只说明「此刻存盘什么样」)

命令:`python3 -I -B /Users/zhengbingjin/Project/Github/MYStudio/apps/build/scripts/store_snapshot_guard.py audit`

```
存盘: /Users/zhengbingjin/Project/IP/MA/store/studio-workflow | 应用在驾
对照快照: /Volumes/郑冰津/MA/快照/20261202-194143-p3-1202-r15-pre
清单登记 12404 | 盘上实际 12404 | 登记了但文件不在 0 | 盘上有但未登记 0
结论: 一致
```

**退出码 0。**「应用在驾」指上面那个别人的实例。

## 4. 在用输入目录 mtime 对拍(停手条件 1 后半句;如实报,没还原)

基线 19:39(504 行)对 19:45:26(505 行,`w2-replay/engine-input-after-stop.txt`):

- mtime 变了 **61 件**:`my-asset-*` 42 件(旧 12-01 23:38:51–52)、`my-shot-sb-chapter-001-001…019.jpg` 19 件(旧 10-27 13:00:07 ~ 11-29 20:26:42)。
- 新出现 1 件:`my-asset-ec6f57ae.jpg`;消失 0 件。
- 变化后的 mtime **全在 19:44:15–19:44:17**。那时本段驱动已退出两分半、本段没起过任何应用、没发过任何请求;在跑的是上面那个生产实例(应用 19:42:28 起、引擎 19:44:01 起)。这不是本段写的。
- 假名件 `w2-replay-probe.png` 不在该目录。
- 逐件清单:`w2-replay/engine-input-changed-at-stop.txt`。

## 5. 没做的(别记成做过)

起克隆应用、预热、取令牌、两条 curl、`w2-replay-1.json` / `w2-replay-2.json`、应答原文与服务端分支的实测对照、结束克隆主进程(没起过)、**删除克隆(没删)**。

## 6. 给重跑用的现成读数(只读核过,没跑)

- **新包里的服务端代码**:`/Applications/漫影工作室.app/Contents/Resources/backend/image_gen/server.py` sha256 `077aca87…` = 当前工作树 = 提交 `dfb248178` 的版本;`…/backend/comfyui/uploads.py` sha256 `4ad5d0ee…`,与旧包、工作树相同。
- **`/comfy/bridge/reference` 这段在两包之间没改**:`git diff 4bd7005ee dfb248178 -- apps/backend/image_gen/server.py` 里 grep `bridge/reference|bridge-reference-invalid|upload_reference|comfy-op-error|参考图上传` 零命中(旧包 13:04 的 server.py 内容 = 提交 `4bd7005ee` 的版本,sha256 `b3de1554…` 对上)。只是行号平移:旧包 1094–1107 / 1729,新包 `server.py:1108-1121` / `1802-1803`。run-0 那个包(11:58,`79e91091…`)到 `4bd7005ee` 之间有没有改这段,没核。
- **预期分支(新包行号,推的、没实测)**:
  - 带 name:参数齐(`server.py:1110-1117` 两个 400 岔口都不进)→ `uploads.upload_reference`(`server.py:1119`)→ 克隆 manifest `engine.port=17001`、`engine.version=v0.46.3` → `recorded_port()` 回 17001(`manifest.py:312-325`)→ 引擎地址 `http://127.0.0.1:17001`(`engines/image_engine/comfyui_bridge.py:173-190`)→ 无人听 → `urlopen` 抛错 → `EngineOpError("参考图上传失败(引擎不可达或拒收):…;请确认引擎在运行")`(`uploads.py:62-66`)→ 400 `comfy-op-error`(`server.py:1802-1803`)。
  - 不带 name:400 `bridge-reference-invalid`「参考图上传缺少 name/imageB64」(`server.py:1112-1113`)。
  - 令牌不对是 403 `invalid_local_token`(`server.py` 的 `do_POST` 开头,旧包 526-530 行),不是 400。
- **驱动可直接复用**:`w2-replay/w2_replay.sh`(`zsh -n` 过;探针图 64×64 纯红 PNG 132 字节、md5 `5537c1bd277668ccd7383c6a4c20c0da`,解压自校验 64 行;令牌只走内存和 curl 参数,日志只记长度;每次 CDP 调用外层 25 秒闹钟;起应用后 240 秒看门狗;中途 17001 有人听就自杀)。重跑前两条:① 现读指纹并用 `W2_ASAR_EXPECT=<现读 sha256>` 传进去(不传就仍按 `3eb1eab8…` 核,核不上就停);② 等别人的生产应用与引擎都退了(17001、17595 都空)再起。
- 停手后我改了驱动两处(停手那一跑用的是改前版本,行为只差下面两点):期望指纹改成可用 `W2_ASAR_EXPECT` 覆盖;`post()` 里 diagnostics 路径为空时不再报 `no such file`(`driver.log` 第 11–13 行那三行噪音就是这个造成的,无害)。

## 7. 本段跑过的命令(摘要)

- 前置与收尾:`lsof -nP -iTCP:<17001|17595|9333|9777> -sTCP:LISTEN`;`ps -axo pid=,ppid=,command= | awk …`(按可执行路径认漫影进程;按环境变量里的克隆路径查带路径的进程,命令行里不带路径字面量);`pgrep -fl '[C]omfyUI|[c]omfyui'`;`stat` + `shasum -a 256` 读 `app.asar`、装机包 `backend/image_gen/server.py`、`backend/comfyui/uploads.py`;`stat -f '%m %N' "$IN"/my-shot-* "$IN"/my-asset-* | sort` 取输入目录基线/后值;`git -C /Users/zhengbingjin/Project/Github/MYStudio status --porcelain`(17 行,停手前后逐行相同,HEAD `dfb248178`)。
- 驱动:`zsh /Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/w2-replay/w2_replay.sh > …/w2-replay/driver.log 2>&1`(后台;驱动自身退出码 1,`driver.log` 末行)。
- audit:见第 3 节。

## 8. 顺带读到的(别人的生产实例日志,只读,没深究;**不是本段读数**)

生产 sidecar 日志 `~/Library/Application Support/漫影工作室/logs/sidecars/image-gen-20261202-194233.log`(就是 PID 33256 那个实例的),19:46:01–18 读:

- `POST /comfy/engine/start` 在第 13 行;首条 `POST /comfy/bridge/reference HTTP/1.1" 400` 在第 17 行;**400 共 66 条,全落在第 17–84 行**;首条 200 在第 107 行;200 共 119 条(还在涨)。也就是新包 + 生产数据 + 引擎刚起的那一小段里,上传先连吃 66 个 400,引擎起来后转 200。
- 访问行不带时间戳(`log_message` 只印 `fmt % args`),只能按行序对。
- 应答体日志里没有(这正是 4a 要取的东西),所以这 66 条 400 是不是「上传失败(引擎不可达或拒收)」那条,仍然要靠重放或 4b 才能坐实。

## 9. 本段落下的文件(都在 `/Users/zhengbingjin/Project/Github/MYStudio/.tmp/rootfix-followup-1202/` 下)

`w2-replay.md`(本件);`w2-replay/w2_replay.sh`、`w2-replay/driver.log`、`w2-replay/engine-input-before.txt`(19:39 基线)、`w2-replay/engine-input-after.txt`(19:41:50 驱动补收尾时取,与基线相同)、`w2-replay/engine-input-after-stop.txt`(19:45:26)、`w2-replay/engine-input-changed-at-stop.txt`、`w2-replay/git-status-before.txt`、`w2-replay/git-status-after-abort.txt`。没写 `.tmp/rootfix-followup-1202/` 以外的任何文件。

---

## 10. 重跑记录(主会话 1202 21:27;本节由主会话续写,前文第 1–9 节是重放取证员 19:46 的停手记录)

生产应用与引擎在 21:26 全部让开后,主会话用同一份驱动重跑一次(只换了期望指纹):

- 命令:`W2_ASAR_EXPECT=7267be46… zsh w2-replay/w2_replay.sh > w2-replay/driver2.log 2>&1`;驱动退出码 0;全程 21:27:21–21:27:29。
- 重跑前做的两件保全:旧 `driver.log` 拷为 `driver.attempt1-stopped.log`,19:38 的输入目录基线拷为 `engine-input-before-1938.txt`,`engine-input-before.txt` 换成 21:27 现读(505 行;比 19:39 多的 1 件与 61 处 mtime 变化是 19:44 别的生产实例写的,见第 4 节)。
- 硬前置全过:17001 / 17595 / 9333 无监听;漫影进程 0;ComfyUI 进程 0;生产与克隆 `remote-engine.json` 都不存在;装机包指纹起前 / 起后 / 收尾三次相同(`7267be46…`,mtime 19:36:44)。
- 克隆应用 21:27:23 起(后台模式,只停首页:阶段属性 null、项目卡在、侧栏在),预热一次即 running(612 ms),令牌只经内存与 curl 参数(只记长度 36)。

**两条重放的应答原文(原件 `w2-replay-1.json`、`w2-replay-2.json`):**

| # | 请求 | HTTP | 应答体 |
| --- | --- | --- | --- |
| 1 | 带 `name=w2-replay-probe.png` + 64×64 纯色 PNG | 400 | `{"error": {"message": "参考图上传失败(引擎不可达或拒收):<urlopen error [Errno 61] Connection refused>;请确认引擎在运行", "code": "comfy-op-error"}, "status": 400}`(185 字节) |
| 2 | 对照,不带 `name` | 400 | `{"error": {"message": "参考图上传缺少 name/imageB64", "code": "bridge-reference-invalid"}, "status": 400}`(112 字节) |

**对应服务端代码路**(行号按 HEAD `dfb248178`,装机 `backend/` 与 HEAD 逐字相同):

- #1 走的是 `apps/backend/comfyui/uploads.py:62-66`(向 `http://127.0.0.1:17001/upload/image` 的 `urlopen` 抛连接拒绝)→ 抛 `EngineOpError("参考图上传失败(引擎不可达或拒收)…")` → `apps/backend/image_gen/server.py:1802-1803` 包成 400 `comfy-op-error`。**这正是 w2-mechanism.md §1 判为「最可能」的那一支,现已由应答原文坐实。**
- #2 走的是 `server.py:1112-1113`(`name` 缺失)→ 400 `bridge-reference-invalid`,与机制件预测一致。

**收尾读数:**在用输入目录 mtime 505 行与本段开工前 diff 为空;假名件 `w2-replay-probe.png` 没有落进在用输入目录;克隆应用主进程 21:27:27 已退,17595 / 9333 / 17001 全部无监听;命令行带克隆路径的进程 0 个;本段 diagnostics 新增 12 行、`Renderer process gone` 计数没有增加(仍为 7,都是此前各格的);本段 sidecar 日志 `image-gen-20261202-212725.log` 共 8 行,`/comfy/bridge/reference` 两条访问行都是 `400 -`(访问行不带应答体,印证机制件 §1「服务端不留错误日志」)。

**仍然没做的:**克隆这次也没删(留给主会话收尾时按路径断言删);「引擎在跑时同一请求回什么」没测(克隆里起不了引擎;生产实例在驾时不能往它的 sidecar 发探针——按 19:44 生产 sidecar 日志,引擎起来后同一路由回 200,见第 8 节)。
