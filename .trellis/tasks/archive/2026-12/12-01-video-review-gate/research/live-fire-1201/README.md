# B 役 UI 全链实弹(L1–L7;1201 22:3x–23:05;主会话亲操作;装机版)

> 前情:引擎侧两支候选 14:1x 已出并验(`../ac10-livefire.md`);UI 侧此前两次未能执行——
> ①Mac 装机版点「重生成视频(H3)」被引擎拒(Mac 引擎无 H3 VAE,既定分工);
> ②Win 装机版走 CDP 评估时渲染进程原生崩(22:15:56 `Renderer process gone reason=crashed exitCode=-2147483645`,
> 应用日志 `E:\IP\漫影工作室\logs\diagnostics\diagnostics-2026-12-01.jsonl` 亲读;=1127 已登记硬墙第 6 次)。
> 本次改走:**官方真项目冒烟克隆(测试项目)+ Mac 装机版后台模式 + 应用自己的回写收件箱正门**。

## 一、场地与隔离(为什么生产库零写)

| 项 | 实况 |
| --- | --- |
| 测试项目 | `smoke:workflow:background:project` + `MYSTUDIO_SMOKE_KEEP_CLONE=1` 留下的官方冒烟克隆(首章 47416→19 镜;克隆里 S08 行与生产逐字段相等=基线成立) |
| 隔离依据 | 克隆 userData 内**无** `project-locations.json`→主进程按 `<userData>/projects/_p/<pid>` 解析(`main-paths.ts`「外部位置项目→位置表;legacy→`_p/<pid>`」);项目实体 `location` 字段只是显示串 |
| 应用 | `/Applications/漫影工作室.app`(asar 21:00,含本役代码);`MYSTUDIO_SMOKE_BACKGROUND=1`+`--user-data-dir=<克隆>`+`--remote-debugging-port=9333`(`accessory` 策略、窗口不显示、页面不节流——用户正在用 Mac,全程零打扰) |
| 生产库保护 | 开工前快照 `20261201-222956-videogate-baseline`(外接盘);收尾 `store_snapshot_guard.py audit`=一致(登记 12404/盘上 12404/缺 0);生产清单 mtime 仍为 21:27:13(早于本场) |
| 驱动 | `vg_cdp.mjs`:全部点击=`Input.dispatchMouseEvent` 真鼠标事件、输入=`Input.insertText`;截图=`Page.captureScreenshot`(只截页面自身) |

## 二、两支候选怎么进应用的(与原文的唯一替换)

原文 L2/L3=「单镜重生成视频(H3)」出片。Mac 引擎无 H3 VAE 出不了 H3 片,故**把 14:1x 引擎侧已出的两支**(同引擎同配方,机检三门已验)经**应用自己的回写收件箱正门**送入:
`POST 127.0.0.1:17595/comfy/bridge/writeback`(=引擎回写节点调用的同一 HTTP 入口,`server.py:1023`)→
应用消费器 `consumeComfyBridgeWritebacks`(`ComfyCanvasStudio` 5 秒轮询)→`projectFiles.writeBinary` 落项目盘→
`probeMedia`→**`landH3ShotVideo`(候选先落正门)**→`runH3VideoCandidateMachineCheck`→ack。
**从「落账」起的每一步都是应用自己的代码路径,零旁路写 store。** 脚本:`vg_writeback.py`(载荷形状见文件头)。

## 三、逐步读数(L=implement.md 实弹节)

| 步 | 做了什么 | 读数(全部读自克隆存盘/界面,非推断) | 结果 |
| --- | --- | --- | --- |
| L1 | 记基线 | S08 `outputVersion=23`、`videoReview=null`、在役 `videos-4k/s08-h3-4k.mp4` sha256 `da4e53d3…`;S08 无候选(候选共 7 条皆非 S08) | 过 |
| L2 | 投正常支(b-s08-normal,sha `5e68b5c2…`)22:44:59 | 4 秒内消费+ack;候选 `h3-sb-chapter-001-008-2` `state=pending-review`;机检 `passed` 帧数 175/175、音轨有、可解码;`contentSha256=5e68b5c2…`=候选哈希;在役五字段零写;在役文件 sha 不变 | 过 |
| L3 | 投做废支(b-s08-broken,sha `804a7f0b…`)22:45:45 | 8 秒内消费;候选 `…-008-3` `pending-review`,机检**照样 passed 175/175**(=设计预期:机检拦不住构图漂移,须人审);旧候选保留;在役五字段与文件 sha 仍不变(`in-service-sha-after-landing.txt`) | 过 |
| 界面 | 工作台「视频待审」 | 计数 2;两行「S08 机检过 [审片]」绿徽标(`shots/01-pending-two-rows.png`),紧贴「图片人审」区上方 | 过 |
| L4 | 点开做废支审片弹窗 | 机检行「过 帧数 175/175 音轨有 可解码是」+「机检不含台词」提示;A/B 双视频均 readyState 4(3840×2220,7.32s);**截帧放大**:时刻 2s→`media/video-review-frames/review/h3-sb-chapter-001-008-3/…-2000ms.jpg`(1280×740),预览窗缩放 1280×740⇄2048×1184 可用;**驳回原因未填时「驳回」禁用**,填后可用;点驳回→弹窗关、待审 2→1、出现「已驳回 原因:构图漂移:主体被切在画面右缘、面部出画…」;存盘 `humanReview.status=rejected`+原因原文;在役不变 | 过 |
| L5 | 点开正常支,逐项真鼠标勾 5 项 | **「通过提升」勾 1–4 项时始终禁用,第 5 项勾上才亮**;点提升→待审 1→0,「已审历史(1)」折叠出现;存盘:S08 `mediaRef.path`→候选文件、`outputVersion 23→24`、`h3DurationUs 7323688`、`h3AudioPolicy full`、`audioMix mixed`(已显式设过,不覆写)、**`videoReview={status:approved, contentSha256:5e68b5c2…, candidateId, videoPath=新在役路径, checklist 五真一假}`**;候选 `-008-2`→`ready/approved`;废片仍 `rejected` | 过 |
| L6 | 通用编辑不改写 videoReview | **UI 实弹未做成**:克隆未带 AI 模型配置→「重生成视频(H3)」停在英译(toast「英文画面描述翻译失败:未配置可用模型…」=零写入零入队,文案带处置指引);画布外无其它通用编辑入口,画布路径须起引擎(见 §五冒烟红项)。**替代依据**:`storyboard-slice.ts:257` `updateStoryboard` 剥离 `videoReview`;`studio-store.test.ts -t videoReview` 3/3 绿(含「①updateStoryboard 直写 videoReview 被剥离」);应用重启后原样重写三个分镜(22:57:50),S08 记录逐字节不变;console 钩子(23:00 重启后才挂,只覆盖后一段会话)零 error/warn——前一段会话未挂 console 钩子,其克隆诊断日志随克隆删除,「无红错」对前一段**无直接证据**,只有界面行为正常这一间接证据 | **未执行(如实)** |
| L7 | 证据入档 | 本目录;快照守卫收尾审计一致 | 过 |
| 加验 | 「回退为在役」 | 守卫(候选 approved+ready+现测 sha 相符)通过→记录以原 humanReview 重建(`reviewedAt` 更新);因 mediaRef 未变,**`outputVersion` 不加一**(`mergeStoryboardReplacement` 仅 `freshWrite` 才 +1,符合设计) | 过 |

**提升的真实写形状(更正我此前的理解)**:提升=**把在役引用切到候选文件**,不覆盖旧在役件;旧件 `videos-4k/s08-h3-4k.mp4` 原样在盘(sha 仍 `da4e53d3…`)。这与应用直落时代逐字段同源(`buildH3VideoPromotionUpdates` 头注),也是「回退为在役」可行的前提。

## 四、证据件

| 件 | 内容 |
| --- | --- |
| `before-state.json` / `after-state.json` | L1 基线与终态(S08 行、S08 候选全字段、新旧在役文件 sha) |
| `in-service-sha-before.txt` / `in-service-sha-after-landing.txt` | 在役文件哈希:落两支候选前后均 `da4e53d3…` |
| `l3-store-readings.txt` | 两支候选落账后的存盘读数 |
| `l4-ui-after-reject.json` / `l4-store-after-reject.txt` | 驳回后界面与存盘 |
| `l5-ui-after-approve.json` / `l5-store-after-promote.txt` | 提升后界面与存盘 |
| `restore-ui.json` / `restore-store.txt` | 回退后界面与存盘 |
| `shots/01…08` | 待审两行/审片弹窗/截帧放大/驳回原因已填/驳回后/全勾/提升后/已审历史展开 |
| `vg_cdp.mjs` / `vg_writeback.py` | 驱动与回写脚本(可重放) |

截图里的勾选与驳回是**走查动作**,不是对生产素材的人审结论(克隆项目);「台词对位」一项本场未用人耳或转写工具独立核验。

## 四之二、B 代码入库补账(23:36)

归档前置检查时发现:B 的第七入口「导演台 p3 导入候选先落」(`daoyan-video-import.ts/.test.ts`)、`use-task-center.test.tsx` 夹具(补 `videoUnreviewed`,HEAD 的 TS2741 即缺它)、`studio-store-continuity-helpers.ts` 注释三件**只在工作树、从未进 git**——却随 21:00/22:07 两个包进了装机版,HEAD 里导演台导入仍是「直落覆盖在役」旧写法。处置:定向测试 67/67 绿→等共享树类型检查转绿→经提交门补提交 `ab0a5a3f0`(4 文件)+`61cfd2e11`(`studio/index.tsx` 的 B 三小处,同文件第四期 P5a 在途 hunk 未收),已推送。教训:「代码入库」要按 `git diff HEAD -- <本役文件>` 核,不能信任务档的「已提交」。注:Windows 仓副本因此落后 2 笔(Windows 装机版 22:07 asar 已含这些代码,无需重打包)。

## 五、同场发现(不在本役范围,已记父任务台账)

1. **打包后规范门命令二(真项目后台冒烟)红**:`EXIT=1`,245s 超时于「小说导入」阶段;画布装载期 `POST /comfy/bridge/reference` 400 ×21,155(约 86 次/秒);克隆应用渲染进程 22:35:32 `crashed exitCode=5`(SIGTRAP)。**非本役引入**:`9861abda6` 在该调用链上只改了「单镜视频画布直开」函数(加英译+派发门),不在冒烟场景的循环体里;`ComfyCanvasStudio.tsx` 有他会话未提交改动随 21:00 包进了装机版(嫌疑面)。报告:`apps/output/automation/background-workflow-project-report.json`。
2. **「CDP 评估→渲染进程原生崩」不是 Windows 独有**:Mac 克隆应用在冒烟脚本驱动下同晚同指纹崩(x86 `IMMEDIATE_CRASH` 序列:Windows 报 0x80000003、macOS 报 SIGTRAP)。
3. 画布阶段页(如 STAGE 05)在引擎未启动时只剩「启动 ComfyUI」,**没有任何返回入口**(侧栏/返回钮不渲染,`history.back()` 无效)。
4. 待审区「已驳回」行不带镜号(多镜同批驳回时分不清是哪镜)。
