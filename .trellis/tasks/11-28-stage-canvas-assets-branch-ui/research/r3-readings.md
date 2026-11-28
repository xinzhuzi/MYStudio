# R3 验收读数(2026-11-28 14:33–14:45,implement 阶段 4.3/4.3b;只读)

> **部署态前提(决定本轮结论口径)**:仓库已带 R1(模板新拓扑,节点 7 pos=[160,960]、端点 (1,7) 分支)、R1a(`workflow-node-model-node-builders.ts:200` 阻塞 N 镜)、R3(`detail.js:224` calc(100vw−48px)、`:267` max-width:72ch);但**装机 App 仍为 12:43 包**(Resources 模板 md5=3dccaf9a≠仓库 ee7e418f,detail.js=7d3a59c8≠仓库 78236a27)、**远端引擎(192.168.0.101:17000)的 my-nodes 也未同步**(其 detail.js 归一 CRLF 后=7d3a59c8=旧版)。即 R1/R1a/R3 三项改动**均不在运行时**——AC4/AC7 按未部署记「未做+基线」,AC12 按装机未带记「待装机后核」,AC5/AC6 因 R2 停修(B4)记未做。
> 实例:自起 9397(前置检查:空闲 6683s、无他会话批量任务、无在跑实例、引擎队列双空);启动后快照 post-launch-stage4-acceptance 已落,收尾快照+audit 见任务日志。

## 1. AC4(现状基线,非 R1 后状态)

- 实测图节点位:剧本[80,100] 导演规划[1040,100] **衍生资产[2000,100](仍在第一行)** 分镜表[2960,100] 分镜面板[3920,100] 单镜视频生产[4880,100] 视频工作台[5840,100];说明节点 9999 [80,960]。
- 实测 MY_FLOW 连线(serialize):剧本>导演规划、**导演规划>衍生资产、衍生资产>分镜表**(旧串链),分镜表>分镜面板>单镜视频生产>视频工作台。
- 截图:`shots/ac4-current-stale.png`(全景,fitScale 0.2874)。→ R1 目标态(衍生资产在剧本下方 [160,960]、上游线自剧本出发)未在运行时,待装机后核。

## 2. AC7(四模式几何基线,非 R3 后状态)

| 模式 | 面板 W×H | 视口 | `.dt-col dd` max-width | 计算样式 |
|---|---|---|---|---|
| 资产详情(shots/r3-1-asset.png) | 720 × 903 | 1920×1050 | —(无 dd) | width:720px;max-height:903px |
| 整章镜清单(shots/r3-2-list.png) | 720 × 903 | 1920×1050 | —(无 dd) | 同上 |
| 单镜详情(shots/r3-3-shot.png) | 720 × 810.7 | 1920×1050 | **none** | 同上(max-height 903=86vh) |
| 轨道概览(shots/r3-4-tracks.png) | 720 × 520.2 | 1920×1050 | —(无 dd) | 同上 |

→ 全部为旧行为 `min(720px,92vw)/86vh`;R3 目标(宽=1920−48=1872、高=1050−48=1002、dd max-width=72ch)未在运行时,待引擎同步(阶段 3.5)后核。

## 3. AC8

- 机器面(参考,仓库侧):`cd apps/backend/comfyui/my_nodes/web && node --test stage-ui/detail.test.mjs` → **tests 21 / pass 21 / fail 0**(含 R3 样式契约例)。
- 真机点验(在未同步 R3 的引擎浮层上):
  - ✕ 关闭:✓(`.dt-x` 点击后浮层移除);Esc 关闭:✓;点面板外(遮罩):✓。
  - 磁贴→单镜详情:✓(单镜详情浮层开);「◀ 返回镜清单」钮:进入路径依赖 fromList(清单缓存),而**清单行→单镜被 N2 挡死**(`detail.js:465-468` 未置 mode:"shot",点行停留在清单),故返回钮本轮不可达,未验证到。
  - 动作钮:点「对比两帧」→ 浮层动作状态行 **「提交失败([object Object])」**(N1:`detail.js:331-351` 裸 fetch 无 X-Manying-Image-Token → 403;阶段 A 已实锤,本轮复现)。
  - 混音下拉:不在场(当前镜无单镜视频,`select[data-act="audio-mix"]` 与「单镜视频」钮均不渲染;视频 0/19)——无数据可验,非缺陷判定。

## 4. AC12(R1a)

- 实测:单镜视频生产节点头区状态文字=**「有失败」**,进度行「视频 0/19」(全章未出视频、无失败)= 旧码行为;R1a 目标文字「阻塞 19 镜」在装机 asar(12:43 包,早于工人改动)中不存在。截图:`shots/ac12-current-stale.png`。→ **待装机后核**。

## 5. AC5/AC6(R2)

- R2 已按阶段 3.3 裁 **B4 停修**(读数表 `r2-readings.md`,决策树外机制=引擎前端锁存瞬态宽),AC5(点击前后读数差 0 等)/AC6(展开可读/正文可滚/注入随内容)的目标行为未实现,本轮不做修复后复测;现状矩阵已在 `r2-readings.md` 35 组读数中全覆盖。

## 6. 装机后复验(2026-11-28 20:47–20:57,装机版核对轮;用户当面同意「现在跑完」)

> 部署态:装机 App=20:29 新包(AC10 已核 Resources 三件 md5==仓库 HEAD:模板 ee7e418f…/stage-node.js 8b6dcf2c…/detail.js 70fcb604…)。实例=自起 9397;进项目→概览→阶段 5「分镜视频生成」进入阶段卡;**本实例落在远端引擎**(webview URL=http://192.168.0.101:17000/?myScope=workflow,本机引擎 17001 未起)。远端引擎扩展实测(HTTP 直读 md5):`/extensions/my-nodes/stage-ui/detail.js`=70fcb604…(**=仓库 HEAD**);`/extensions/my-nodes/stage-node.js`=15f60814…(**=提交 4a791d22 版,缺 M4/f7caa07a**)——远端缺 M4 只影响 AC5/AC6 轮,本轮 AC4/AC12(App 侧注入)与 AC7(detail.js)不受影响。远端队列 running=1/pending=0(他路在跑一张分镜图,全程未动)。读数全走 CDP `window.app`/guest DOM,缩略图已存 `shots/`。

### AC4(R1 后状态,通过)

- 实测 MyStage 节点位:剧本[80,100] 导演规划[1040,100] 分镜表[2000,100] 分镜面板[2960,100] 单镜视频生产[3920,100] 视频工作台[4880,100]——第一行六节点 y 恒 100、相邻步距 960×5(等距);**衍生资产 [160,960](剧本下方第二行)**;size 760×(642/760,工作台 559)。
- 实测 MY_FLOW 连线(serialize):剧本>导演规划、**剧本>衍生资产(上游线自剧本出发)**、导演规划>分镜表、分镜表>分镜面板、分镜面板>单镜视频生产、单镜视频生产>视频工作台——六边链+资产分支与模板逐条一致。
- 全景截图:`shots/r1-after.png`(fitScale 0.3177,bbox 80–5640×100–1602)。

### AC12(R1a 后状态,通过)

- 单镜视频生产节点 `.ms-statusrow`=**「阻塞 19 镜」**(非「有失败」);进度行「视频 0/19 配音 19/19 Remotion renderer 0/19」;镜列表 #01 起 待出/配音✓。截图:`shots/r1a-after.png`。

### AC7(R3 后状态,通过)

| 模式 | 面板 W×H | 视口 | 期望(视口−48) | `.dt-col dd` max-width | 截图 |
|---|---|---|---|---|---|
| 资产详情 | 1872 × 1002 @ (24,24) | 1920×1050 | 1872×1002(差 0) | —(无 dd,43 行清单) | r3-after-1-asset.png |
| 整章镜清单 | 1872 × 1002 @ (24,24) | 1920×1050 | 1872×1002(差 0) | —(无 dd,19 行) | r3-after-2-list.png |
| 单镜详情 | 1872 × 1002 @ (24,24) | 1920×1050 | 1872×1002(差 0) | **518.4px=72ch**(同字体上下文 72ch 探针=518.4px,等值) | r3-after-3-shot.png |
| 轨道概览 | 1872 × 1002 @ (24,24) | 1920×1050 | 1872×1002(差 0) | —(无 dd,8 行) | r3-after-4-tracks.png |

- 计算样式 `width:1872px / height:1002px`(旧 min(720px,92vw)/86vh 退役);`.dt-mask` padding=0px;四模式差值全 0(容差 ±1px 内)。72ch 证明:同上下文探针 `max-width:72ch` 计算值 518.4px==dd 计算值 518.4px。

### 备注(下轮 AC5/AC6 前置)

- 远端引擎 stage-node.js 仍为 4a791d22 版(缺 M4 refreshBodyScroll);AC5/AC6 真机复验前须先把远端 my-nodes 同步到 HEAD(远端有单在跑时勿动)。
- 本机引擎(17001)本轮未启动,其引擎家仍为 12:43 旧版(7d3a59c8/ea05a8db)——按 engine_manager spawn 前漂移回写,下次本机引擎拉起会自动投递新包(届时引擎家应=Resources=HEAD,对照判据见 research/engine-sync-source-1128.md §2)。

## 7. 终验轮:AC5–AC8 复验+引擎随动+AC11 规范门(2026-11-28 21:55–22:50,装机 22:0x 新包)

> **部署态**:装机 App=22:0x 新包(他会话 dwfrun-850b457c build-mac 产物;Resources 三件 md5==HEAD:stage-node.js `280f09bd…`、detail.js `70fcb604…`、分镜工作流.json `ee7e418f…`)。实例=自起 9397(前置:空闲 415s、无他会话批量任务、用户 App 未在跑;启动后存盘快照 `20261128-215858-post-launch-b4-final-1128`,11642/11642 一致)。实例落**远端引擎**(192.168.0.101:17000,用户 remote-engine.json 设置,未改动);进道劫→「进入工作流」→画布页签。远端 my-nodes 前置同步见 §7.0。

### 7.0 引擎家 my-nodes 随动 md5 核验(④)

| 位置 | stage-node.js | detail.js | 结论 |
|---|---|---|---|
| 装机 Resources(22:0x 包) | `280f09bd…`=HEAD | `70fcb604…`=HEAD | **随动 ✓** |
| 本机引擎家(IP/漫影工作室/…/my-nodes) | `8b6dcf2c…`(=5e1e6edd1 基线,缺 M4/B4二段) | `70fcb604…`=HEAD | **未随动——本机引擎全程未 spawn**(实例落远端,engine_manager 无拉起动作);下次本机引擎 spawn 前漂移回写会自动补齐(机理=research/engine-sync-source-1128.md §1) |
| 远端引擎家(E:\IP\漫影工作室\comfyui\ComfyUI\custom_nodes\my-nodes) | 原 `15f60814…`(4a791d22 版)→**本轮单件推送 `280f09bd…`=HEAD** | `70fcb604…`=HEAD(前轮已是) | **本轮手工对齐**——远端队列双空时经局域网 HTTP(Mac 192.168.0.104:18099→Windows WebClient 下载)推送单件,引擎 HTTP 口复核 `/extensions/my-nodes/stage-node.js`=280f09bd;旧件备份 Windows `%TEMP%\stage-node.js.bak-1128-15f60814`;推送后 webview 经宿主 `webview.reload()` 重载(未用 CDP Page.reload),guest target 未丢 |

> 注:my-nodes 归 deploy-dual 管(engine-sync 清单恒 skip,remote_ssh/service.py:387);本次为终验前置的单件对齐(内容=Mac Resources 同字节),非 deploy-dual 替代。守卫活性证:重载后七节点 `my-stage-body` 部件全带 `__myWidthGuard=true`、`widget.width` 读数恒 undefined。

### 7.1 AC7(四模式铺满,R3 后状态,通过)

| 模式(入口) | 面板 W×H@位置 | 视口 | 期望(视口−48) | `.dt-col dd` max-width | 截图 |
|---|---|---|---|---|---|
| 资产详情(衍生资产「详情」钮) | 1872×1002 @(24,24) | 1920×1050 | 1872×1002(差 0) | —(无 dd) | b4-ac7-1-asset.png |
| 整章镜清单(分镜面板「详情」钮) | 1872×1002 @(24,24) | 1920×1050 | 1872×1002(差 0) | —(无 dd,清单行 19) | b4-ac7-2-list.png |
| 单镜详情(磁贴 data-act=shot-detail) | 1872×1002 @(24,24) | 1920×1050 | 1872×1002(差 0) | **518.4px=72ch**(同上下文 72ch 探针=518.4px) | b4-ac7-3-shot.png |
| 轨道概览(单镜视频生产「详情」钮) | 1872×1002 @(24,24) | 1920×1050 | 1872×1002(差 0) | —(无 dd) | b4-ac7-4-tracks.png |

- 计算样式 `width:1872px / height:1002px`;`.dt-mask` padding=0px。分镜表「详情」钮同样开整章镜清单、视频工作台「详情」钮未开浮层(该节点无详情钮浮层入口,点验跳过)。

### 7.2 AC8(点验,通过·混音无数据)

| 项 | 结果 | 依据 |
|---|---|---|
| ✕ 关闭 | ✓ | 点 `.dt-x`(整章镜清单)→浮层移除 |
| Esc 关闭 | ✓ | keyDown Escape →浮层移除(全程反复用) |
| 点面板外 | ✓ | 点遮罩角落 (8,8) →浮层移除 |
| 磁贴→单镜 | ✓ | 分镜面板 `.ms-tile[data-act=shot-detail]` 点击→「单镜详情」浮层开 |
| 清单→单镜→返回 | ✓ | 清单 `.dt-row[data-act=shot-detail]`(#01)点击→「单镜详情」(N2 修复生效);「◀ 返回镜清单」→回「整章镜清单」19 行 |
| 浮层动作钮(带令牌) | ✓ | 单镜详情点「对比两帧」→状态行 **「已提交,宿主执行中」**(N1 修复生效;旧行为=「提交失败([object Object])」/403) |
| 混音下拉 | **无数据可验** | 当前章视频 0/19:浮层内无 `select[data-act="audio-mix"]`、无「单镜视频」钮(不渲染),非缺陷判定 |

### 7.3 AC11 规范门(.trellis/spec/frontend/quality-guidelines.md「Packaged production-canvas interaction gate」,三命令依次)

1. `cd apps && npm run verify:installed` → **asar 两向哈希 EQUAL**(packaged sha256=installed sha256=`ee3af582…f9583b3a`,双向对拍 EQUAL×2)、studio-manuals 树对账 repo==installed GREEN;**内嵌 smoke:installed 腿被「死守卫」拒跑**(原文:`[死守卫] 拒跑:未设置 MANYYING_ALLOW_APP_LAUNCH=1,禁止关闭/启动 漫影App 做装机验收。解锁用法:用户亲口要打包时前台执行 MANYYING_ALLOW_APP_LAUNCH=1 bash apps/build/packaging/build-mac.sh`)——按守卫设计不越权解锁;汇总行因该腿标 RED(报告 apps/output/automation/verify-installed-report.json)。
2. `cd apps && MYSTUDIO_BACKGROUND_WORKFLOW_REPORT_PATH=output/automation/background-workflow-project-current.json npm run smoke:workflow:background:project` → **FAILED**,原文:`Error: Real-project resource clone blocked: source-missing, source-missing, …`(×610)。**根因(诊断探针定谳,非路径可修)**:真项目资源克隆把工作流存盘引用的文件逐一拷贝,当前存盘引用了 **610 个盘上不存在的文件**——①599 条 `project-file://…/workflow-images/chapter-001/image-flow-*/…png`(被引 image-flow 目录 229 个,盘上只剩 19 个,系 11 月生成史输出被清);②11 条 `asset-file://…`(role/scene 缩略图,如 `role/妇人乙/妇人乙_1787967939266.png`,盘上只有 `妇人乙_2026年08月29日.png` 命名版)。首轮按缺省存储根跑=628 条 source-missing(资产库已迁 IP/MA/store/assets、App 家 assets/files=0 件,冒烟不认 asset-home.json 间接层——用 `MYSTUDIO_STORAGE_BASE_PATH=/tmp/b4stage`(projects/assets 两符号链接指向真身)修好根分家后才现出上述真缺口 610)。
3. `node ./build/smoke/measure-workflow-zoom-performance.mjs`(输入=命令二报表)→ **未跑**(命令二未产出报表;15 轮缩放无从量起)。

**AC11 判定:未过**——命令二被存盘数据侧缺口挡死(610 条被引文件不在盘),命令三依赖其二;命令一 asar/手册两腿通过、装机启动腿按守卫留待用户打包令。修法属主人侧:清存盘陈引用、或教冒烟容忍缺失的可选引用、或自备份回填文件,三选一后再跑本门。
