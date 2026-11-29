# 分镜画布侧栏/节点取镜清单全 403(bridge/storyboards 鉴权分叉)

> 来源:2026-11-29 分镜 UI 归档前只读侦探的活体取证附带发现(归档档 `research/archive_precheck_1129.md` 遗留③、`implement.md`「探针退役记录」侦探披露③)。
>
> **1129 已定谳、已修复;验收:AC-403-1、AC-403-3 已过,AC-403-2 实量已过、侧栏口径经用户裁定接受**(见「定谳」「修法与落地」「验收」三节)。未归档:等复核员增量复核结论,无阻断即归档。根因=冒烟/诊断**克隆**漏拷远端令牌文件 `remote-image-token.txt`,不是产品缺陷;修法只落冒烟脚本,产品令牌链零改动,装机版无需重打包。范围口径与遗留缺口见「已知边界」。
>
> **更正(1129 21:30)**:本档 21:05 版与提交 `e0dd50a6e` 的说明里写过「异常出口实弹(指定不存在的 App 可执行文件)」,经独立复核员抓出为不实——那一发其实是完整冒烟。详见「修法与落地」2 的「更正记录」。

## 现象(侦探实读,非推断)

- 克隆诊断会话里,引擎侧 `my_nodes/web` 发起的 `GET /comfy/bridge/storyboards` 约 **1 次/秒且全 403**(三次会话分别 178 / 190 / 50 次)。
- 发起处三处:`stage-node.js:686`(保鲜 tick)、`theme.js:97`(`fetchShots`)、`sidebar.js:98`(切章刷新)。
- 宿主(App 渲染层)发起的同路由**全 200**;节点渲染不受影响。
- 冒烟会话没有这条 403,只有克隆诊断会话有。**(1129 复核补注:冒烟正跑会话的 sidecar 日志里跨源预检 OPTIONS 恒 0——引擎侧这条 GET 在冒烟正跑里根本没发出,所以「冒烟没有 403」不代表冒烟克隆健康:修前的冒烟克隆同样缺令牌件,只是没走这条路。)**

## 用户可见影响

侧栏镜清单、节点状态文字(「已出图 N/19」「缺视频 N 镜」)依赖这条路由的 5 秒保鲜;403 时侧栏整栏停在「取不到分镜(HTTP 403);请确认漫影软件在运行」(验收员修前对照场实测,见 AC-403-2)。

## 已核事实(读码,1129)

| 事实 | 出处 |
|---|---|
| `stage-node.js`/`theme.js` 走 `bridgeFetch`:带 `X-Manying-Image-Token`,401/403 时作废令牌缓存重试一次 | `bridge-action.js:44-56` |
| 令牌主路径=引擎同源 `fetch("/my_bridge/config")` 的 `bridgeToken`;兜底 `window.MY_BRIDGE_TOKEN` | `bridge-action.js:18-31` |
| 引擎侧 `/my_bridge/config` 返回 `{bridgeUrl: settings.bridge_url(), bridgeToken: settings.bridge_token()}` | `bridge_settings_server.py:26-28` |
| `sidebar.js:13,98` 的 `fetchJson` 取自 `theme.js:278-280`,自 `05d9a22b5`(11-05)起走 `bridgeFetch` 带令牌(本档初稿写「走 `common.js` 的 `fetchJson`,是否带令牌未核」——出处写错,1129 更正) | `sidebar.js:13,98`、`theme.js:278-280` |
| 服务端 `_authorized()` 三道:①本机令牌未注入→全拒;②`Origin` 在场且非 null 须在 `_cors_origin()` 白名单;③`X-Manying-Image-Token` 或 Bearer == `local_token()`,或远端生效时 == 远端令牌(文件真源→env) | `image_gen/server.py:415-437`(工作树行号) |
| 远端令牌文件读取点:`(comfy_home() / REMOTE_TOKEN_FILE_NAME).read_text()`,常量 `REMOTE_TOKEN_FILE_NAME = "remote-image-token.txt"` | `server.py:191`、`:72` |
| `_cors_origin()`:`null` 回显放行(打包版 file:// 渲染层);其余须 loopback HTTP | `server.py:254-266` |
| 1108 修过同族:「远端引擎视图下侧栏令牌取自 /my_bridge/config=远端 sidecar 的 controlToken,与本机 token 恒不等=进门即 403」,当时补了远端令牌放行分支 | `server.py:428-434` 注释 |

## 假设与定谳(1129)

**H1 令牌分叉——成立,但落点与初稿设想不同。** 生效引擎为远端时,引擎侧 `/my_bridge/config` 发的是远端 sidecar 的 controlToken(`39440165…`),webview 的请求打向本机 `127.0.0.1:17595`,本机 `local_token()` 是另一个值(`e6b1d72a…`)。两套令牌确实互不相识——这正是 1108 远端放行分支要解决的态,**分支本身没问题**。403 的真因:放行分支读的 `(comfy_home() / "remote-image-token.txt")` 在**克隆**里不存在(冒烟克隆 `copyEngineRoutingConfig` 只拷 `remote-engine.json` 与 `manifest.json` 两件),读成空串、env 也空 → 无从匹配 → `invalid_local_token`。真源家有该文件(deploy-dual B7 / SSH 预取写入),真机不踩。

**H2 Origin 拒绝——不成立。** 取证窗内 OPTIONS 预检全 204,sidecar 日志 `invalid_origin` 0 条。

**H3 sidebar 裸请求——不成立。** `fetchJson` 自 11-05 起走 `bridgeFetch`(见上表),带令牌。

## 定谳证据(一手取证,验收员/取证员原始件在 `/tmp/ac403/*-result.json`、`/tmp/ev403-run/`;重启即失,读数已全文抄录于本档)

- **实际请求头**(CDP `Network.requestWillBeSentExtraInfo`,2026-11-29T09:50:58Z):`X-Manying-Image-Token=39440165…`(len 36)、`Origin=http://192.168.0.101:17000`;发起方=guest webview(location `http://192.168.0.101:17000/?myScope=workflow`),initiator `http://192.168.0.101:17000/extensions/my-nodes/bridge-action.js`;目标 `http://127.0.0.1:17595/comfy/bridge/storyboards`。
- **本机 sidecar 日志**(`<clone>/logs/sidecars/image-gen-20261129-175047.log`,观察窗 09:50:57.718Z→09:51:57.858Z 对应行 106–235):`OPTIONS … 204` 紧接 `GET … 403`,拒绝码 `invalid_local_token`;`invalid_origin` 0 条。
- **引擎同源 `/my_bridge/config` 实际返回**:`200 {"bridgeUrl": "http://127.0.0.1:17595", "bridgeToken": "39440165…(len=36)"}`。
- **本机 `local_token()` 真值**:sidecar 进程 env `MANYING_LOCAL_IMAGE_TOKEN=e6b1d72a…`(len 36),真源 `<clone>/python/profiles/image-gen/config.json`。
- **克隆缺件**:修前冒烟克隆 `alfrP5`、`AbVvKd` 的 `comfyui/` 均无 `remote-image-token.txt`(复核员实读)。
- 三家对上:页面带的是远端令牌 → 服务端只认本机令牌或「文件里的远端令牌」→ 文件缺 → 403。

## 修法与落地

**修法只在冒烟脚本的克隆种子,产品令牌链(`_authorized`、`bridge-action.js`)零改动。**

1. **`a59849344`(修复工)** — `apps/build/smoke/run-visible-workflow-smoke.mjs:524` `copyEngineRoutingConfig`:与 `remote-engine.json`/`manifest.json` 同源解析、同名落位,补拷 `remote-image-token.txt`(`:555`);缺件只警告不拦冒烟;`engineRouting.remoteTokenCopied`、`cloneSeed.engineRemoteTokenCopied` 两个加性旗标;发车日志加「remote token copied|missing」。新增 `apps/build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs`(源码契约式,把 `copyEngineRoutingConfig`/`buildCloneSeed` 原文切出在 `vm` 沙箱里跑),8 例。
2. **复核补钉(主会话,两笔;提交号见文末「落地记录」)** — 复核员三条意见的处置:
   - **契约盲区**:原第 ③ 条 pattern 只钉常量字面 `REMOTE_TOKEN_FILE_NAME = "…"`——「挪走读取路径」「删远端放行分支」两突变都不红(复核员树外实测两案 8/8 绿)。改钉产品侧读取点原文 `/\(\s*comfy_home\(\)\s*\/\s*REMOTE_TOKEN_FILE_NAME\s*\)\s*\.read_text\(/`(对 `server.py:191`)。验红:树外副本施加「挪读取路径」突变 → 11 过 1 红(8 例版时读数是 7 过 1 红)。「删远端放行分支」这一面由既有 pytest 把守:`tests/test_image_gen_server.py:84 test_remote_engine_view_token_federates_current_remote_token_1108`——HEAD 导出树施加「删分支」突变后该例红(文件腿、环境腿两个子例都红,`:101 AssertionError`),原件 2 例绿。第二轮复核指出:改钉读取点时把钉常量字面的那条**换掉了**——只改常量值(文件名)而读取点不动,克隆会拷错件、403 复现,契约仍绿。第二笔补回:新增一例钉 `REMOTE_TOKEN_FILE_NAME = "remote-image-token.txt"` 的值,并断言该值与冒烟的拷贝函数、抹除函数三处文件名字面逐字同。
   - **保留克隆带活凭据**:补拷后令牌随每次真项目冒烟进 `$TMPDIR` 克隆;而收摊**从不删克隆**(`:675 mkdtempSync`,全文无一处 rmSync 删它),`MYSTUDIO_SMOKE_KEEP_CLONE` 只管报不报去向——即**每一跑**都留一份明文令牌(盘上实测:27 个残留克隆里修后两跑各一份)。
     - 第一笔(现 `991c9ce3e`,原 `e0dd50a6e`):顶层 `scrubClonedRemoteToken()`(只 unlink 这一个文件,失败只警告不抛)+ `process.on("exit")` 钩子 + SIGINT/SIGTERM/SIGHUP 三信号处理器转入 `process.exit`,不限 KEEP_CLONE。
     - 第二轮复核指出:第一笔的钩子挂在 `cloneRealProjectUserData()` **返回之后**,而克隆函数内部令牌拷入(`:688`)到返回(`:825`)之间还有出口——资源克隆被拦的显式 `throw`(`:807`)、坏 JSON/sqlite 失败、信号——这段出口够不着。
     - 第二笔(主会话)改为:钩子**先于建克隆**挂(`if (runRealProject) {…}` 块,位于第一条顶层 await 之前);抹除目标目录由克隆函数在 `mkdtempSync` 的下一句登记(`clonedUserDataDirForScrub = clonedUserDataDir;`),抹除函数只读这个登记值、不读 `realProjectRun`(克隆函数没返回时它不存在)。
     - 为什么挂出口钩子而不写进主流程 `finally`:到不了 `finally` 的出口有三类——克隆函数内部抛错、`stopExistingMYStudioInstances` 的 `process.exit(1)`、`spawn` 在主 `try` 之外抛出的未捕获异常;信号出口 Node 默认不发 `exit` 事件(1129 实测:无处理器时钩子不跑、退出码 130)。SIGKILL 一类不可覆盖。
     - 契约例 13 条:原 8 条(三件齐拷)+ 源码契约 2(钩子先于建克隆挂、不以 KEEP_CLONE 为条件、克隆目录一建即登记且登记先于令牌拷入、信号转入 exit、只删这一个文件;常量字面值三处对齐)+ 行为 3(沙箱里真跑抹除函数原文:有令牌抹掉、无令牌/目录未登记返回 false、unlink 抛错只警告不抛)。树外副本突变 18 个:该红的 17 个全红(摘钩子/改回以 KEEP_CLONE 为条件/摘一路信号/改整目录删/改空转/失败改抛/路径挪出 comfy 家/信号不转入 exit/钩子下移到建克隆之后/撤目录登记×2 变体/登记挪到拷贝调用之后/改产品侧常量值/改抹除文件名/抹除改读 realProjectRun×2 变体/产品侧挪读取路径),唯一不红的「登记紧挨拷贝调用之前」本就安全(登记仍先于令牌拷入);原件全绿;`node --test` 与 vitest 两通道 13/13。
     - **实弹(日志全文读过)**:
       - **异常出口(真·不起 App)**:21:22:09–21:22:28,`MYSTUDIO_SMOKE_APP_BIN` 指向一个「存在但不可执行」的 0644 文件 → 克隆 `6aDmPa` 建好、令牌拷入 → `spawn … EACCES` 未捕获(`Unhandled 'error' event`,发生在主 `try` 之外)→ 钩子打出「clone: remote-image-token.txt scrubbed (live credential; process exit)」→ exit=1。全程无阶段行、无启动 App 行、无报告文件(不经主流程 catch),App 进程数 0;克隆 `comfyui/` 内 `manifest.json`/`remote-engine.json` 在、令牌不在。日志 `/tmp/smoke-abnormal2-1129.log`(31 行)。
       - **正常收摊(经 finally)**:20:48–20:51 完整真项目跑(克隆 `0G3WQ7`,exit=1,败因见「已知边界」6)→ 同一行抹除日志、令牌不在。
     - **更正记录**:主会话曾在第一版账面与 `e0dd50a6e` 提交说明里写「异常出口实弹(指定不存在的 App 可执行文件)」。那一发(20:4x,克隆 `17rZeC`)其实是**完整冒烟**:脚本取「第一个存在的候选可执行文件」(`run-visible-workflow-smoke.mjs:66-68`),指定的路径不存在即静默换回真构建;我只读了那份 614 行日志的头尾几行就下了结论,由独立复核员抓出。连带更正:当晚冒烟同型失败是 **4 跑**(修复工 18:19、18:27 + 主会话 20:4x、20:48),不是 3 跑;主会话当晚实际起了两跑 App(自以为只有一跑)。该提交说明里的不实表述已于 1129 21:50 按用户令改写(见「已知边界」8)。
   - **盘上残留**:修后留在盘上的三件令牌副本(`mystudio-project-workflow-run-RI5tUS`、`…-lyKhTR`、验收员克隆 `ac403-remote`,各 37B,与真源 sha256 前 12 位同为 `27a5bb77bc4e`)已逐件核「与真源逐字节相同」后 unlink,克隆其余文件原样;临时区(含 `/tmp`)再扫一遍零副本。未做备份:它们是真源令牌的逐字节副本,再备一份等于再造一份明文凭据;需要时从真源家重新拷贝即可恢复。

## 独立复核意见与处置(复核员原文七条,逐条)

| # | 复核意见 | 处置 |
|---|---|---|
| 1 | 阻断·验收未闭:AC-403-1 本机引擎态一腿没跑、AC-403-2 界面刷新零读数 | 真机验收员补跑四场(下表),两态各 60s 窗零 403;AC-403-2 有毫秒级时间线与修前/修后侧栏对照 |
| 2 | 阻断·账实不符:任务档未随修复更新 | 本档回写:`定谳`/`修法与落地`/`验收`三节重写;AC-403-1/3 勾选附证据,AC-403-2 实量已过但口径待裁、暂不勾;`task.json` 同步 |
| 3 | 应澄清:会话级 sidecar 日志各残留 1 条同路由 403,发起方未交代 | 是修复工观察脚本自己的 fail-closed 对照探针 C(无 Origin 无令牌,设计上就该 403),落在 60s 窗之后;验收员四场的 guest 全会话 `otherNon2xx` 均为空 |
| 4 | 应修·契约盲区(见上「修法与落地」2) | 已改钉读取点并验红;第二轮复核指出改钉时把常量字面的钉换掉了,第二笔补回(常量值与拷贝/抹除两处逐字对齐);远端分支行为由既有 pytest 把守(突变验红) |
| 5 | 提示·范围口径:真机上未配 SSH 又没跑过 deploy-dual 的机器在远端态照样 403,属既有缺口 | **属实,不在本任务修**;记入「已知边界」1,建议另立任务 |
| 6 | 提示·门禁不设防:冒烟正跑不经过引擎侧这条路由,「冒烟 ok」对本案零证据力;缺令牌件只警告不拦 | **属实**;记入「已知边界」2,回归防护=源码契约例,建议另立任务给冒烟补这条腿 |
| 7 | 提示·保留克隆带活凭据 | 已修(出口钩子抹除)+ 盘上三件已抹;第二轮复核再补「钩子先于建克隆挂」(见下表) |

### 第二轮独立复核(1129 21:20,同一复核员;裁决=不放行,下列逐条处置)

| # | 意见 | 处置 |
|---|---|---|
| B1 阻断 | 任务档、`task.json`、提交 `e0dd50a6e` 说明里的「异常出口实弹(指定不存在的 App 可执行文件)」没有发生过——那一发是完整冒烟(候选可执行文件回退到真构建);钩子存在的理由(到不了 finally 的出口)当时零实弹 | **属实,已更正**:账面全文改写(见「修法与落地」2「更正记录」);重做了一发**真**异常出口实弹(可执行文件指向「存在但不可执行」的文件,21:22,19 秒,零 App 进程,钩子打出抹除行,克隆无令牌)。提交说明的不实表述已按用户令改写(见「已知边界」8) |
| 提示 1 | 契约丢了文件名值的钉:只改常量值(文件名)、读取点不动,12/12 仍绿 | 已补:新增一例钉常量值并与拷贝/抹除两处逐字对齐(突变「改常量值」验红) |
| 提示 2 | 契约没钉钩子位置:钩子段下移到第一条顶层 await 之后仍绿 | 已补:断言钩子先于建克隆那一句(突变「钩子下移」验红) |
| 提示 3 | 「建克隆后立刻挂钩子」不准确:钩子在克隆函数返回后才挂,函数内部(:688 拷入令牌→:825 返回)的出口够不着 | **属实,已改代码**:钩子先于建克隆挂,克隆函数建目录的下一句登记抹除目标(突变「撤登记」「登记挪到拷贝调用之后」验红) |
| 提示 4 | AC-403-3 写「挪读取路径 7 过 1 红」是 8 例版读数 | 已改为 11 过 1 红 |
| 提示 5 | `task.json` 的 `commit` 只记一笔;`relatedFiles` 列了本役未改的 `server.py` | 已改:两笔都记;`relatedFiles` 只留本役改的两件,`server.py` 在 notes 里说明是契约所钉的产品侧读取点、未改动 |
| 需用户裁 | AC-403-2 侧栏一腿按「点刷新后得新值」量,与 AC 字面「随 5 秒保鲜刷新…≤10 秒反映」不同,却勾了 `[x]` | 先改为 `[ ]` 不勾并写明实量口径;**1129 用户裁定:接受「点刷新后得新值」口径**,已勾选 |
| 需用户裁 | AC 标题只写「(真机)」,宜补全免得读成真源数据 | 已在 AC-403-1/2 标题补「装机版+克隆 userData」 |
| 附注 | IP/MA 在验收窗内并非零写入:`three-artifacts/vol5_batch/…` 被另一个批处理持续写 | 已把「真源库零写入」限定为「App 存盘零写入」 |

## 验收

量法说明:三场主跑均为**装机版** `/Applications/漫影工作室.app`(11-29 13:05 包,asar sha256 前 16 位 `d54ad18fd1504a6f`)+ 克隆 userData + 调试口,20:13–20:31 发车;发车前键鼠空闲 40543–41529 秒、17595/17001 口空、无漫影实例在驾;引擎态由克隆 comfy 家的 `remote-engine.json` 决定(远端态 `source=settings`,本机态 `url:null` → `managed 127.0.0.1:17001`)。改数据只发生在克隆存盘内(`shardMtimeAdvancedByMutation=true` 指克隆分片)。**App 存盘零写入**的对拍(复核员建议把「真源库零写入」限定到 App 存盘:IP/MA 下 `three-artifacts/vol5_batch/…` 在窗内被他会话另一个批处理持续写,与本役无关):真源 `IP/MA/store/studio-workflow/chapters/chapter-001/` 三个分镜与 `workflow-images/` 的 mtime 在验收四场(20:13–20:31)与主会话两跑(最晚 20:51)期间未变(001=17:08、002=19:28、003=12:13);003 的下一次写入在 20:55:47,同秒 `workflow-images/chapter-001/videos-4k/s16-h3-4k.mp4` 落盘、分片内第 16 镜媒体改指它——即他会话 4K 批处理按其约 18 分钟一镜的节奏导入第 16 镜,与本役无关。

| 场 | 引擎态 | 窗 | guest `GET /comfy/bridge/storyboards` | OPTIONS | 宿主 POST | guest 所带令牌 / Origin |
|---|---|---|---|---|---|---|
| 修前对照(克隆无令牌件) | 远端 | 60004ms | **403×60,200×0** | 204×10 | 200×12 | `39440165…` / `http://192.168.0.101:17000` |
| 修后 | 远端 | 60003ms | **200×30,403×0** | 204×10 | 200×12 | 同上 |
| 修后 | 本机 | 60003ms | **200×30,403×0** | 204×10 | 200×12 | `e6b1d72a…` / `http://127.0.0.1:17001` |
| 修后补测(mark7) | 远端 | 20001ms | 200×10,403×0 | 204×3 | 200×4 | `39440165…` |

目标主机四场均为 `127.0.0.1:17595`(本机 sidecar)。guest 全会话(窗前+窗内+窗后)`otherNon2xx` 四场均空。

- [x] **AC-403-1(真机=装机版+克隆 userData,非真源数据)** 远端引擎态 + 本机引擎态各开一次分镜画布,CDP 观察 60 秒:`GET /comfy/bridge/storyboards` 零 403。— 证据:上表修后两场各 60.003s 窗 200×30/403×0,全会话零非 2xx;修前同法对照 403×60/200×0。
- [x] **AC-403-2(真机=装机版+克隆 userData,非真源数据)** 侧栏镜清单与七类节点状态文字随 5 秒保鲜刷新(改一章数据后 ≤10 秒画布反映)。— **实量已过;侧栏一腿的口径与 AC 字面不同,1129 用户裁定:接受「点刷新后得新值」口径。** 侧栏**没有**自动刷新(四场 `sidebarAutoRefreshWithin10s` 均三 false;按码它只在切章/点刷新时拉清单,`sidebar.js:98`,403 出现之前就如此),所以「侧栏…≤10 秒自动反映」在现版产品里本就不成立;这一腿按「点刷新后得新值」量。当时给用户两条路:(甲)接受该口径;(乙)要求侧栏自动刷新=新需求另立任务。用户选(甲)。证据:克隆存盘把第 19 镜标为有视频后,分镜面板节点状态文字「缺视频 8 镜→7 镜」「分镜视频 11/19→12/19」在 **2901ms**(远端态)/ **5001ms**(本机态)反映;补测场改第 18 镜,**1808ms** 反映;sidecar 快照 2395ms/4494ms/1304ms 先变。侧栏:修前对照场点刷新前后都是「取不到分镜(HTTP 403);请确认漫影软件在运行」、0 行;修后两态点刷新后「画面 8/19→7/19」、分组「已出视频11/待出视频8→12/7」、S19 行移入已出视频组。七类节点 DOM 体在补测场全程未重建(七键 `sameEl=7`,`markGone=false`)。**修前对照场节点文字也在 2229ms 变了**——与「宿主推送路径本就 200、节点不受影响」一致,403 伤的是侧栏整栏。
- [x] **AC-403-3(机器)** 源码契约例钉住修法(验红成立);既有鉴权测试全绿,`_authorized()` fail-closed 语义不变(无令牌仍全拒)。— 证据:契约例 13/13(`node --test` 与 `cd apps && npx vitest run --config frontend/config/vite.config.ts build/smoke/run-visible-workflow-smoke-clone-contract.test.mjs` 两通道);验红=撤补拷 0 过 8 红、撤补拷块 7 红(修复工)、挪读取路径 11 过 1 红、抹除与钩子相关突变 18 个里该红的 17 个全红(主会话树外副本)、删远端分支既有 pytest 红(HEAD 导出树)。鉴权套件:HEAD 导出树 `tests/test_image_gen_server.py`+`test_remote_ssh_server_routes.py`+`test_server_upgrade_torch_route.py`+`test_engine_sync.py` → 160 passed + 82 subtests passed(两轮复核员各跑一遍;只导出 `apps/backend` 时缺 `apps/frontend/…/__fixtures__/torch-job-route.json` 会 1 failed,补上即 160);工作树 `test_image_gen_server.py` 另有 5 例不过=他会话 qi21 放大线在途件(鉴权·令牌例全绿),非本任务。fail-closed 实弹:七探针 × 四场结果全同——无令牌 403/`invalid_local_token`、错令牌 403、无令牌+引擎 Origin 403、无令牌+攻击者 Origin 403、本机宿主令牌 200、OPTIONS 引擎 Origin 204、OPTIONS 攻击者 Origin 403/`invalid_origin`;修复工另三探针 × 两场同向。

## 已知边界(不在本任务修)

1. **真机自愈缺口(既有,非本任务引入)。** 真机上 `remote-image-token.txt` 只由 deploy-dual B7 / SSH 连上预取(`remote_ssh/service_connection.py`)/ 出站代理 403 自愈 / 手动刷新写入;`_authorized()` 对**入站**被拒不触发任何自愈。未配 SSH 又没跑过 deploy-dual 的机器在远端态照样恒 403(同族先例:`archive/2026-11/11-10-remote-token-selfheal-gap`)。建议另立任务。
2. **官方冒烟不经过这条路。** 冒烟正跑会话里引擎侧跨源 GET 压根没发(OPTIONS 恒 0),所以 `smoke:workflow:background:project` 对本案零证据力;缺令牌件也只警告不拦。回归防护只剩源码契约例。建议另立任务给冒烟补「远端态引擎侧取镜清单」一腿。
3. **侧栏无自动刷新**(按码现状,非 403 造成)。是否要加自动刷新属产品决策,本任务不碰。
4. 本机引擎态那场,宿主侧 `POST /comfy/bridge/reference` 在 T0 前有 400×38(非本任务路由,不进 guest 计数);成因未核,仅记录。
5. 实弹读数采集于含他会话在途改动的构建(复核员核:`apps/release/build/…/backend/image_gen/server.py` 与工作树逐字节相同)。
6. **冒烟同型四败(另案)。** 修复工 18:19、18:27 两跑与主会话 20:4x(克隆 `17rZeC`)、20:48(克隆 `0G3WQ7`)两跑,六阶段全过但 `storyboardImageWorkflowDetail.ready=false`——第二块 ComfyUI 画布停在「正在加载 ComfyUI 界面…」满 30 秒(18:27 那跑另有一次渲染进程崩溃 `exitCode:5`)。同一构建 13:10 通过。已读一手日志排除五条成因(远端引擎忙/探活延迟/参考图上传量/guest 解码 4K/CDN),未定谳;已立任务 `11-29-smoke-second-canvas-coldstart-timeout` 记录证据与下一步,不再在本任务排查。这条腿是 build-mac.sh 装机冒烟门,当前不过。
7. **临时区克隆残留(未清,候令)。** 真项目冒烟与验收/诊断克隆从不删:1129 21:22 盘上 `mystudio-project-workflow-run-*` 30 个(其中本役当晚新增 3 个),实占约 75 GB;验收员/取证员另建的 `ac403-*`、`/tmp/ev403*` 约 36 GB;数据盘 926 GB 已用 87%、余 119 GB。本役只抹了令牌副本,没有删任何克隆。
8. **提交说明不实表述(已按用户令改写)。** 原 `e0dd50a6e` 的提交说明末句「异常出口/完整真项目跑两发实弹抹除成立」不实(两发都是完整跑)。1129 21:50 用户令改写:用底层命令重建该提交及其后三笔(树、作者、时间不变,只改说明;下一笔说明里对它的引用同步换成新哈希),`main` 带旧值原子切换,工作树与暂存区未动。哈希变化:`e0dd50a6e`→`991c9ce3e`、`039e07478`→`79f8dfd5b`、`ce2e69dcc`→`e11614320`、`71139823e`→`e175420d7`;旧哈希只在 reflog。

## 范围外

- `POST /comfy/bridge/storyboards`(宿主推送,本就 200)。
- 侦探披露的另一疑点「工作流每约 5 秒被重开」(`ComfyCanvasStudio.tsx:338-352` 保鲜 tick 强制重注入)——另议,不在本任务。
- 真机自愈缺口(上「已知边界」1)。

## 关联

- 归档任务:`archive/2026-11/11-28-stage-canvas-assets-branch-ui`
- 1108 原修:`server.py:428-434` 注释;用户当时三报「取不到工作流(HTTP 403)」
- 1105 桥令牌陈旧根治:`05d9a22b5`

## 落地记录

- `a59849344` fix(smoke): 真项目冒烟克隆补拷 remote-image-token.txt(修复工,2026-11-29)
- 复核补钉第一笔:`991c9ce3e`(原 `e0dd50a6e`;主会话,2026-11-29 21:02;两件 +172/−2;提交前 impact 三符号全 LOW、detect-changes 暂存范围 2 文件 15 符号受影响流程 0 无 partial/truncated;pre-commit 钩子全绿)。提交说明末句曾不实,1129 21:50 按用户令改写(树不变)。
- 复核补钉第二笔:`79f8dfd5b`(原 `039e07478`;主会话,2026-11-29 21:27;两件 +72/−36;钩子先于建克隆挂、目录一建即登记、契约补常量值与钩子位置钉;提交前 impact `scrubClonedRemoteToken`/`cloneRealProjectUserData` 均 LOW、直接调用点各 1、受影响流程 0,detect-changes 暂存范围 2 文件 8 符号受影响流程 0 无 partial/truncated;pre-commit 钩子全绿;说明里写明对上一笔的更正)。
- 1129 21:50 提交说明改写带来的哈希变化见「已知边界」8;改写后 main 领先 origin/main 6 笔(`96758d94d`/`a59849344`/`991c9ce3e`/`79f8dfd5b`/`e11614320`/`e175420d7`),推送另记。
- 任务档:`.trellis/` 被 `.gitignore:135` 忽略;本役任务档已 `-f` 入库,归档时再做改名提交。
