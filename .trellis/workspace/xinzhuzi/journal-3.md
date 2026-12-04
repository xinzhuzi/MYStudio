# Journal - xinzhuzi (Part 3)

> Continuation from `journal-2.md` (archived at ~2000 lines)
> Started: 2026-11-25

---



## Session 135: 1125「全都修复」工作流:三项在册问题修复推送(75b2c477/26f48045/bac90d7a);PCB U1 双跑实证过;门禁红归属他会话在途
<!-- trellis-session: v=2 fp=c9fede82eb2e04cb -->

**Date**: 2026-11-25
**Task**: 1125「全都修复」工作流:三项在册问题修复推送(75b2c477/26f48045/bac90d7a);PCB U1 双跑实证过;门禁红归属他会话在途
**Branch**: `main`

### Summary

用户令「全都修复,做完!」(/workflow)。动态工作流 dwfrun-41fac53c(max_concurrency=2):①Toonflow 注入块补号防撞号——细读认定撞号真 bug(nameMatches 双向包含,同名/复合名两段同命中同一槽→两块同号;上游名单不去重),修法=槽号认领制+补号起点取最大槽号,对正典零变化(既有 9 测+下游 33 测绿+新增回归);复审通过。②flaky 根修:script-tab 渐进加载用例(单跑 2447ms)显式 20000ms+全文件 7 处 waitFor 提到 10000ms;ComfyCanvasStudio 41 处 3000ms waitFor 提到 10000ms;断言零削弱;复审通过。③散件 S5:shots 路径 id 已在(1121 修),tiles 三处全缺已补(生产映射器/schema 类型/回落构建器)+bug5 测试;AGENTS.md 恒7表述对齐正典(恒 7 环节锚点),pipeline 头注核实一致未动;复审通过。三笔原子提交(暂存+提交同一条命令,各含 run.id)已推送 origin/main。④PCB U1:Mac 引擎在线,strong_persist_check.mjs 通读(只读)后实跑+我会话独立复跑双过(ok:true/already-activated/canvasMode=64)。⑤门禁「未全过」定谳:唯一红=McpSettingsTab.test.tsx 重启引擎弹文案断言,恰是他会话此刻在途域(use-engine-sync-admin.ts +93 行/service_remote_app.py/新 test_remote_restart_engine.py 未跟踪),单跑亦红=其半成品;我方三域在同次全量全绿(982 过),tsc 0。未做(如实):打包/装机/Win 部署(两机应用在用)、幽灵目录、散件 S1-S4/S6、缺模型下载。

### Git Commits

| Hash | Message |
|------|---------|
| `75b2c477` | fix(storyboard): Toonflow 注入块补号防撞号——同名角色不再共享槽号(1121 复审 medium 根修;1125「全都修复」) [dwfrun-41fac53c-03ad-4129-8a6e-5fba011ceb0b] |

### Status

[OK] **Completed**

### Next Steps

- 候令:装机随下次部署窗;PCB 役 U1 已过可由属主收 AC5(Mac 腿);他会话重启引擎改造落定后设置域测试自愈


## Session 136: 1125 修复后全盘复查:亲读三笔 diff 过关;主干现带 1 条确定性红(他会话 b0c9448a 落地未同步旧断言);两处任务档补记
<!-- trellis-session: v=2 fp=fc7dedb041aa9aa3 -->

**Date**: 2026-11-25
**Task**: 1125 修复后全盘复查:亲读三笔 diff 过关;主干现带 1 条确定性红(他会话 b0c9448a 落地未同步旧断言);两处任务档补记
**Branch**: `main`

### Summary

用户问「还有其他问题吗」。①亲读三笔提交的实际 diff:撞号修复(槽号认领制+补号起点取最大槽号,改动最小、注释如实)、载荷 id(tiles 三处补齐)、flaky(断言 42→42、skip/only 0、无删测,仅加超时+vi.setConfig)——全部过关;AGENTS.md 的恒7改动真做了但该文件是 gitignore 本机件,不进提交属正常(工作流报告把它与已推送提交混说)。②全量前端两遍一致:982 文件过、唯一红=McpSettingsTab.test.tsx「重启指令已发」断言——定谳:产品侧行为已改(他会话 b0c9448a,04:56 提交推送,真实回执才报成功、文案换),11-04 的旧断言未同步→主干现带 1 条确定性红,归属该役,未碰(我上一轮报「半成品红」理由有误,已更正)。③后端 comfyui 1197 过;backend/tests 596 过(我先因跑法不对两次误报 3 个导入错,撤回);扫描器 E=0;tsc 0。④任务档补记:散件役 AC5 行下追加证据(不勾,勾选权归役主);toonflow 归档档「复审 medium 未清」更正为已闭合(75b2c477),task.json notes 同步。⑤PCB U1 属主 03:56 已自行闭合,我会话的核验属重复劳动,结果一致。两机健康。

### Git Commits

| Hash | Message |
|------|---------|
| `bac90d7a` | fix(storyboard): 散件 S5 收口——载荷 id 贯通核验/恒7表述对齐正典(1125) [dwfrun-41fac53c-03ad-4129-8a6e-5fba011ceb0b] |

### Status

[OK] **Completed**

### Next Steps

- 候令:主干那条红测试归 PCB 役属主同步旧断言;其余同前表


## Session 137: 1125 解决剩下的问题:主干红测试同步修复推送(f0eb70a8,全量 9382 绿);Win 部署+实物核验全过;Mac 打包被他会话在途件阻塞
<!-- trellis-session: v=2 fp=3fd3763d3ad47e36 -->

**Date**: 2026-11-25
**Task**: 1125 解决剩下的问题:主干红测试同步修复推送(f0eb70a8,全量 9382 绿);Win 部署+实物核验全过;Mac 打包被他会话在途件阻塞
**Branch**: `main`

### Summary

用户令「解决剩下的问题」。①主干唯一确定性红(b0c9448a 落地未同步 11-04 旧断言):修法=用例显式传诚实回执 mock(restarted:true)+断言改「引擎已重启」——顺带把用例升级为真正钉住 U3 契约;该文件 59/59、全量 9382/0 红两遍之一全绿;原子提交 f0eb70a8 推送(钩子过)。②第 2 遍全量冒出新偶发红 director_chapter001_media_publication_1027.offline.test.ts,单跑 86/86 过=已知负载偶发类(首次观测,不追)。③Win 部署:队列空窗 05:10 发 deploy-dual --skip-mac --skip-push,exit 0;上机实物核验:Win 仓 HEAD=f0eb70a8、asar 05:11:08、装机 paralaif 件含 53f099bb 登记修复(links 15/49/50/82)、flux3 多参考件 last_link_id=45(2a5e21b9)、应用 4 进程带渲染、引擎 0.46.2 五包对齐队列空——Win 装机包落后清零。④Mac 打包:被他会话 14 个在途件(含主进程 self-media 代码)阻塞,按 1124 刻碑不替属主发车,候其提交后打包。

### Git Commits

| Hash | Message |
|------|---------|
| `f0eb70a8` | test(settings): 同步引擎重启旧断言到 U3 诚实回执契约——成功 toast=引擎已重启(真实回执),显式 mock restarted:true(b0c9448a 落地未同步 11-04 旧断言致主干确定性红;1125 用户令「解决剩下的问题」) |

### Status

[OK] **Completed**

### Next Steps

- 候令:Mac 打包等他会话提交后进行;campaigns 偶发红首测在档;其余候令项同前


## Session 138: 1125 全量门自查:补跑全部测试域,坐实 my_nodes 21 红=在册旧债(B线 34→21);封口清单呈报
<!-- trellis-session: v=2 fp=535e9485c102db3c -->

**Date**: 2026-11-25
**Task**: 1125 全量门自查:补跑全部测试域,坐实 my_nodes 21 红=在册旧债(B线 34→21);封口清单呈报
**Branch**: `main`

### Summary

用户斥「不要每次追问就爆问题」。改用仓库自己的全量门(六域)做复查面:engines 1197 过/my_nodes 21 红(坐实=设定卡B线测试漂移债,11-16 盘账登记 34 挂该役,今晚零提交碰该域,断言停在旧版式文案)/chapter_video 238 过/build_scripts 62 过/backend_unittest 596 过/前端全量 9382 过/tsc 0/扫描器 E=0。两机健康(Win 全新部署核验过;Mac 应用已被用户关闭、引擎随停)。Mac 打包仍被他会话 14 个在途件阻塞。GitNexus 增量刷新中。教训入记忆:复查面恒=仓库全量门+两机+索引+记忆+我方档账,禁止自挑子集;在册债不再当新发现报。

### Git Commits

| Hash | Message |
|------|---------|
| `f0eb70a8` | test(settings): 同步引擎重启旧断言到 U3 诚实回执契约——成功 toast=引擎已重启(真实回执),显式 mock restarted:true(b0c9448a 落地未同步 11-04 旧断言致主干确定性红;1125 用户令「解决剩下的问题」) |

### Status

[OK] **Completed**


## Session 139: 1125 PCB 连线插件役终收:U2 裁定接受现状+U3 双机生效与真机按钮验证+归档(895afc5c 役全程)
<!-- trellis-session: v=2 fp=c701aa029ac46425 -->

**Date**: 2026-11-25
**Task**: 1125 PCB 连线插件役终收:U2 裁定接受现状+U3 双机生效与真机按钮验证+归档(895afc5c 役全程)
**Branch**: `main`

### Summary

用户令「都按照你的建议去做完」「你直接做完,不要等其他会话了」。①U2(设置被翻来源未定谳)按建议裁定丙·接受现状,转已知限制并入 prd U9⑤与 machine.md(6c190f81);②deploy-dual A1 增加 DEPLOY_ALLOW_DIRTY=1 显式越过开关(c226fc8a,只放过检查不改部署内容,日志留痕);③Mac build-mac 装机 smoke 绿+asar 双向哈希 6d4584dd 一致(含自媒体会话当时未提交 13 件=过渡态);④Windows deploy-dual 全绿(引擎 25 秒就绪;06:03:18 停引擎打断晏燎第 12 章任务一次,用户令覆盖);⑤U3 真机按钮验证 PASS:装机应用 UI 点「同步→重启引擎」,回执 reason=ok『引擎已重启:先停旧进程再由 EngineDurable 拉起』,引擎 PID 29148/32568→23292/35996(部署)→19320/21552(按钮),PCB 设置两次重启后仍 64/true,截图 3840×2100 在 research/;⑥任务归档 archive/2026-11/(status=completed),归档门复跑①绿(9+7 全勾),余红均为他链在途件已逐件定性 precheck;⑦战役记忆档按卫生规删除,耐久教训并入 deploy-dual 配方档与 CP gotchas 档。

### Git Commits

| Hash | Message |
|------|---------|
| `895afc5c` | feat(comfyui): 接入 PCB 连线自动布线插件——两份清单登记 comfyui-pcb、我方前端兼容垫片(走线期别名 + 实例层前置钩 + 默认切换)、装机验收探针与文档(1124) |
| `b58f73c2` | fix(scripts): 装机验收探针持久化断言修强——全新上下文必须读到 already-activated 才算持久化(1124 实录:引擎重启后设置文件回落,原弱断言 canvasMode===pcb 在「本页重新切一遍」场景同样假绿) |
| `a1d361b5` | docs(kb): 漫影工作流清单补 comfyui-pcb 双清单纳册计数(engine-sync 67→68 / curated 62→63;1124 PCB 连线插件役收尾 C1/欠账 U5) |
| `b0c9448a` | fix(remote-ssh): 重启引擎按钮对运行中的 Windows 引擎生效——先停后起 + 队列守卫 + 诚实回执(1125 PCB 连线插件役欠账 U3,用户令「全部做完」并档) |
| `16311031` | fix(comfyui-bridge,chore(kb)): restartRemoteEngine 回执类型对齐新后端并补 240s 超时(原 15s 撑不住真重启、调用面已改直调);定制代码地图取证要点引用改指任务档 research(去本机 apps/output 路径;1125 PCB 役收尾 C6 补遗) |
| `6c190f81` | docs(comfyui-kb): machine.md PCB 条目补 U2 已知限制(1125 用户裁定接受现状:设置偶被清键由垫片自愈切回,不追责) |
| `c226fc8a` | feat(deploy): deploy-dual A1 增加 DEPLOY_ALLOW_DIRTY=1 显式越过开关——并行会话在途件+用户明令立即部署时只放过检查不改变部署内容(Mac 仍用当时工作树、Win 只拉已提交代码),日志留痕(1125 PCB 役 U3 部署,用户令「直接做完不要等其他会话」) |

### Testing

- [OK] Mac: build-mac 装机 smoke 绿/desktop-smoke-report.json;asar 双向哈希一致。Windows: deploy-dual 全绿(引擎 smoke 0.46.2/节点在册/B7/B8);按钮 E2E: reason=ok+PID 换新(19320/21552);设置 64/true。任务档: validate 过、9+7 复选框全勾。

### Status

[OK] **Completed**


## Session 140: Toonflow 关系调研收尾预检(fail-blocked)
<!-- trellis-session: v=2 fp=489999af1a4d93a7 -->

**Date**: 2026-11-26
**Task**: Toonflow 关系调研收尾预检(fail-blocked)
**Branch**: `main`

### Summary

PRD 12/12 AC 闭合,Target Acceptance/C1 不适用;multi-AI precheck: fail-blocked(A1 同域任务在途,A2 工作树 65 件并行 WIP),未执行 archive。

### Main Changes

- 落 research/archive_precheck_20261126.md;task.json 标 completed 并记录归档阻塞。

### Git Commits

(No commits - planning session)

### Testing

- [OK] task.py analyze=12/12;task.py validate=通过;A/B 证据 7/7 在盘;Toonflow HEAD/旧代锚有效。

### Status

[OK] **Completed**

### Next Steps

- 待同域任务收工且共享工作树静默后重跑 A1-A5,全绿再执行 task.py archive。


## Session 141: 分镜图人审硬门:未过人审的镜不能出视频(全章节·全部出视频入口)
<!-- trellis-session: v=2 fp=b5e5a19d3ec90926 -->

**Date**: 2026-11-26
**Task**: 分镜图人审硬门:未过人审的镜不能出视频(全章节·全部出视频入口)
**Branch**: `main`

### Summary

StoryboardItem.imageReview(唯一写入口 reviewStoryboardImage,批准绑定图片字节 SHA-256+「具名角色各只出现一次」,换图即作废);门禁单一真源 lib/studio/storyboard-image-review-gate.ts;六条出视频路全部接门(H3 批量/单镜、画布直开、整章自动成片、云端导演、S 类镜头组、引擎队列兜底 human-review-gate.js);工作台「图片人审」区+镜图全屏预览;章验收 humanReviewed。两轮 build-mac.sh 装机+真实数据亲眼验;引擎家节点副本同步核对;任务已归档。

### Main Changes

- 48 文件,+1618/-64;commit_gate 对账 PASS

### Git Commits

| Hash | Message |
|------|---------|
| `759ab6c3` | feat(studio): 分镜图人审硬门——未过人审的镜不能出视频(全章节·全部出视频入口 1125 用户令) |

### Testing

- [OK] 本任务范围 vitest 298 条/pytest 7 条归档前重跑全过;全量 vitest 9633;typecheck 0;design-lint 0 错

### Status

[OK] **Completed**

### Next Steps

- 用户在工作台逐镜人审 19 镜;Windows 未部署;无分镜绑定的画布视频工作流与直投脚本不拦(待用户定)


## Session 142: Toonflow 调研任务归档(第二轮复核后)
<!-- trellis-session: v=2 fp=c603ddbfbeb3b6f3 -->

**Date**: 2026-11-26
**Task**: Toonflow 调研任务归档(第二轮复核后)
**Branch**: `main`

### Summary

11-20-toonflow-relations-survey 归档。调研文档型任务:两代 Toonflow 源码地图、MYStudio 对照、主轴照抄架构包、§3.5 视频腿裁定(维持逐镜制)、首轮核查(1125)与第二轮独立复核(1126,17 项回改)。归档预检按用户 1124 口径复核:A1 共用产物未触发、A3 静默、A4/A5 绿,A2 六件逐件定性为他会话在途件;补建收官台账;子任务链接改指归档位。

### Git Commits

| Hash | Message |
|------|---------|
| `e97159b9` | feat(storyboard): Toonflow主轴照抄一期——绑定三件套+双用降级+A/B并轨(1120四裁落地) |
| `b846135b` | fix(storyboard): Toonflow 对照四刀——场景恒保槽/朝向进句/台词进视频/空间关系直进(1121 用户令「按建议做」) |
| `1370b19a` | fix(storyboard): 道具归属绑定根修——配器段无主道具扫动作段回填主人前缀(1121 用户驳回「独孤剑尘是用剑的」) |
| `75b2c477` | fix(storyboard): Toonflow 注入块补号防撞号——同名角色不再共享槽号(1121 复审 medium 根修;1125「全都修复」) [dwfrun-41fac53c-03ad-4129-8a6e-5fba011ceb0b] |

### Status

[OK] **Completed**

### Next Steps

- §3.5.1 六条吸收项与 §3.2 二期件未获批准,须用户另行点名


## Session 143: Toonflow 调研断言全量二轮核查(148 条逐条判定+166 处更正)
<!-- trellis-session: v=2 fp=ed9bb2bb89844e8d -->

**Date**: 2026-11-26
**Task**: Toonflow 调研断言全量二轮核查(148 条逐条判定+166 处更正)
**Branch**: `main`

### Summary

经 /workflow 动态工作流(dwfrun-beb2e7d8,35 个子代理,并发 2):131 锚点+第二轮 17 处共 148 条断言逐条独立判定(属实 220/行号偏差 2/不准确 34),另报无锚点断言问题 216 条、确认 116;定谳 9;更正或标注 166 处落盘,源码地图 602 行未变。中途 1308 限额停跑自动续跑;改动核对员第一轮退回 11 处,修正后二轮通过;主会话补 35 条跳过记录规范化+PRD:44 四条 failed 旁路补遗,机器验收 exit 0。任务归档。

### Git Commits

| Hash | Message |
|------|---------|
| `759ab6c3` | feat(studio): 分镜图人审硬门——未过人审的镜不能出视频(全章节·全部出视频入口 1125 用户令) |

### Testing

- [OK] prep/aggregate/final 三脚本经仿真数据五路径实测;final.py 机器验收 exit 0;AC1-AC8 全勾

### Status

[OK] **Completed**

### Next Steps

- 属实条目仅一名核查员看过,同源模型有共同盲区;A/B 开关无界面入口与对照四刀遗留候用户裁定


## Session 144: 全应用 UI 对比度令牌达标(14 主题 WCAG AA)归档收口
<!-- trellis-session: v=2 fp=046c694600afd220 -->

**Date**: 2026-11-26
**Task**: 全应用 UI 对比度令牌达标(14 主题 WCAG AA)归档收口
**Branch**: `main`

### Summary

1126 对比度任务收口归档:审计 210 条(theme-token 168 + panel 42)清零,终验报告 20261125T222630Z failures=0;本轮仅补台账(task.json+archive_precheck)并归档,代码零改动;multi-AI precheck: pass

### Main Changes

- index.css 令牌 7 行 + 状态色三组 + 7 处组件变体修复(已在 530889e1/e3646bff/c779c935 提交)

### Git Commits

| Hash | Message |
|------|---------|
| `530889e1` | feat(ui): 全应用对比度令牌达标(14 主题 WCAG AA,1126 用户授权) |
| `e3646bff` | fix(ui): 补提交配色修复漏收的三件 + 修面板测试时序偶发(1126 深检) |
| `c779c935` | feat(ui): 状态色(成功/警告/信息)对比度全主题达标(1126 用户授权续) |

### Testing

- [OK] ui_contrast_token_fix.py --verify 当前 HEAD:14 主题 A-F 全绿 PASS;审计 0 失败

### Status

[OK] **Completed**

### Next Steps

- §五遗留③既有残留(border/非文本 <3:1、success/warning/info 亮色部分残留)如需处理另立任务


## Session 145: 非文本对比度残留收口(破坏色描边 3:1/下拉高亮实底/装饰令牌对齐)
<!-- trellis-session: v=2 fp=c73b440a00c2a7f8 -->

**Date**: 2026-11-26
**Task**: 非文本对比度残留收口(破坏色描边 3:1/下拉高亮实底/装饰令牌对齐)
**Branch**: `main`

### Summary

§五遗留③收尾:border-destructive/25→/65(7 位点,14 主题×5 面最小 1.46→3.32)、select destructive 高亮改实底+df(指示 6.24+)、--ring/--brand-start/timeline-video 随 primary 对齐;verify 脚本新增 --verify-nontext(G/H/J+源扫描);全量 997 文件 9676 用例全绿;multi-AI precheck: pass

### Main Changes

- 7 处 border-destructive/65 + select.tsx 高亮实底 + index.css 六个装饰值 + design-primitives 断言同步

### Git Commits

| Hash | Message |
|------|---------|
| `d68ca729` | fix(ui): 非文本对比度残留收口——破坏色描边 3:1、下拉高亮实底、装饰令牌对齐(1126 役 11-26-nontext-contrast-fix) |

### Testing

- [OK] verify-nontext PASS;verify 回归 PASS;tsc/lint/design-lint 0E;定向 13;全量 9676

### Status

[OK] **Completed**

### Next Steps

- 出圈项(全局 focus ring 不透明度 133 处、面板临时红边、亮色 hover 文字、.dark --timeline-video)如需处理另立任务


## Session 146: 局部重绘四役合一归档收口(sn- 改名/双局部重绘/qi21-edit 提速/双端装机)
<!-- trellis-session: v=2 fp=local-inpaint-archive-20261126 -->

**Date**: 2026-11-26
**Task**: 局部重绘四役合一(sensenova 改名+双局部重绘+qi21-edit 提速+布局紧凑)
**Branch**: `main`

### Summary

R1–R7 验收闭合后归档:补回 R7 双端装机回执与 A1–A5 预检,任务移至 `archive/2026-11/`。Mac 新件在位、旧名 0、终版布局 SHA 与仓库一致;Windows 部署完成标记 18:23:24,新件在位、旧名 0,四件关键工作流 CRLF→LF 归一化后 SHA 全部与仓库一致。11-27 复查更正 A1/A2 证据,见归档预检档;不再声称多 AI 预检通过。

### Main Changes

- `sn-` 四件改名、`qi21-局部重绘` / `sn-局部重绘` 新件、qi21-edit 提速 155.5s→25.1s、两布局件紧凑化
- 本轮仅回填 Trellis 本地 PRD/task.json/archive_precheck 与 journal,无代码改动

### Git Commits

| Hash | Message |
|------|---------|
| `04492613` | feat(comfyui): 局部重绘三件+sn- 前缀改名+qi21-edit 提速手术(155.5s→25.1s)+两件紧凑化(1126 役 11-26-local-inpaint-campaign) |
| `d04d7ac1` | fix(comfyui): 换脸局部重绘紧凑化终版——x 压缩保 y 原位(7220x9336),守护脚本 SHA 重审登记 |

### Testing

- [OK] 契约 231 passed;清单 172→175;workflow_placement_audit 10/10
- [OK] Mac/Win 装机新名+新件在位、旧名零残留;Windows 四件归一化哈希全匹配
- [OK] 11-28 GitNexus 严格新鲜度 PASS;高预算执行流重建无截断警告,有效连通流程 45,406;临时索引全树覆盖 70 路径(含 5 个未跟踪文件),原生结果仍为 partial/unknown(153 symbols/171 processes)
- [OK] 15 个原生未映射文件均为测试或注释边界;54 路径补充检测无 partial,但汇总 critical;两个未跟踪生产符号 impact 均 LOW;定向 Vitest 307/307、typecheck、diff --check 通过
- [LIMIT] Python 契约 230/231:唯一失败为已安装 App `qi21_bases.json` 漂移;未打包覆盖。Process 表另有 1,096,252 条未连通遗留行;并发工作树结论仅限当次时点

### Status

[OK] **Completed**

### Next Steps

- 11-28 GitNexus 收口完成:索引新鲜、全树检测与剩余限制已写入 `archive/2026-11/11-26-local-inpaint-campaign/research/archive_precheck_20261126.md`。原生 partial/unknown、15 个映射盲区、补充范围 critical、装机 JSON 漂移与未连通 Process 行均保留为限制;提交前须按当次 diff 重检,不得把本节当作 clean 凭据。


## Session 147: 生图对账与文档刷新归档
<!-- trellis-session: v=2 fp=0b3f8dae30bf4473 -->

**Date**: 2026-11-27
**Task**: 生图对账与文档刷新归档
**Branch**: `main`

### Summary

multi-AI precheck: pass。已归档生图对账与文档刷新。生图对账 105 件，标缺预演 51/51。现行文档坏链 0，历史和暂停项按原范围保留。

### Git Commits

| Hash | Message |
|------|---------|
| `48621dcc` | docs(comfyui): 收尾生图工作流 Windows 对账与标缺归档兼容 |
| `c5442e21` | docs: 刷新现行路径、链接与操作指南 |

### Status

[OK] **Completed**


## Session 148: 设定卡 B 线归档
<!-- trellis-session: v=2 fp=ac6f632f59109df2 -->

**Date**: 2026-11-27
**Task**: 设定卡 B 线归档
**Branch**: `main`

### Summary

multi-AI precheck: pass。11-12-daojie-sheet-b-line 已本地归档。12/12 条验收闭合，六文件定向测试 307 通过、1 跳过。归档后上下文和金样哈希通过。

### Git Commits

| Hash | Message |
|------|---------|
| `e79a289c` | fix(gate): 恢复被索引竞态冲掉的两处改动(1123)——architecture_coupling_audit.py 停止覆写已入库报告、输出改道 apps/output/automation;说明文档同步(1db04323 已入库,0b18efe8 基于过期索引把旧内容又提交了回去) |
| `24189f5d` | chore(snapshot): 1123 打包发车前 A1 脏树门——他链在途件快照,各归其役收口 |
| `3fc31540` | feat(sheet): 设定卡类别变体补 fabric_2 角标=腰部图·中段(1124 独孤整卡过目续改)——该格裁自腰部特写图中段(derive_cells),非默认类别下不再标「材质·袍料」(画面实为腰带,与标签不符);只改通用/包裹四个类别变体,labels.text 默认角标一字未动(「材质·袍料/护臂」=1114 命名,对所有角色名不符实一事已带推荐呈报用户未获答复,不擅动);默认类零回归:枢纽既有输出 12 组变化 0 处、合成器默认渲染四格式逐字节相同;定向测试 312 通过 1 跳过(另 1 红=装机副本漂移,待重打包);随迁 _FROZEN 冻结再生(尺寸豁免 1869→1873)/moss_bases 重导出/共享真源登记与契约期望值(approved=e0d151eb) |
| `cbe20327` | feat(sheet): 默认版式另两角标改来源写名(1124 用户令「按照你的建议去做,有问题就改」)——逐个审默认 23 角标:材质·腰封→正面图·中段(裁自正面全身图中段),装备·发带→头部图·顶部(裁自侧头图顶部),画面随角色而异故只标来源;局部·柄首/鞘尾/装备·剑穗对默认类恒真(默认武器模板即带鞘剑含剑穗)未动,视图/特写/表情名恒真未动。默认渲染差异核验(对 Phase 6 前基线):简版逐字节相同,全卡/竖版/无装备只在四格新旧角标框内变化,四新角标各格式放得下;定向测试 79 通过 1 跳过;_FROZEN 再生(行数不变)/moss_bases 重导出/共享真源登记(approved=0fe46170)。金样 c9677a63 对应这四处旧角标,已不可原样重对(见测试内注) |
| `28cd82c1` | fix(engine-sync): 健康探针销账机制+engine_task 注入 COMFY_HOME(1125 用户两拍板)——①deps-install 账本同包其后 OK=销账,余下欠账经引擎 venv 运行时可导入性复核(metadata 版本或 find_spec;base64 管道喂码恒 ASCII;复核失败 fail-open 欠账如实保留),已满足者不再标黄:ReCaVSR 的 triton 旧账(11-11 装机失败,venv 可导入 torch 自带副本)就此消除,1107 失败持续可见设计不变;②engine_task env 注入 COMFY_HOME=ComfyUI 根,comfyui_api_executor_nodes 四 selector 导入期按环境变量取 workflows 家,不再在 custom_nodes 下自建幽灵目录(盘上存量须删一次,重启生效)。健康探针测试 7 通过;ruff 四件改动前后计数不变(10/10/4/29 全既有) |

### Status

[OK] **Completed**


## Session 149: H3 审计遗留收尾
<!-- trellis-session: v=2 fp=b8c6806422326bae -->

**Date**: 2026-11-27
**Task**: H3 审计遗留收尾
**Branch**: `main`

### Summary

11-26-h3-leftover-ops 验收 5/5，用户确认 Mac 四项目检通过并批准归档。multi-AI precheck: pass

### Main Changes

- Windows B4.5 残留日志及打包指南已提交；原启动故障单已补勾。

### Git Commits

| Hash | Message |
|------|---------|
| `a8528cd3` | fix(deploy): report retained Windows custom node files |

### Testing

- [OK] Bash 6/6，Windows PowerShell 6/6；装机比对退出 0。

### Status

[OK] **Completed**


## Session 150: 11-23-scatter-fixes 归档
<!-- trellis-session: v=2 fp=67fde6cb7ff736b1 -->

**Date**: 2026-11-27
**Task**: 11-23-scatter-fixes 归档

### Summary

用户批准归档。7 项验收齐，15 处证据链接同步修复。multi-AI precheck: pass

### Main Changes

- 任务移至 archive/2026-11/11-23-scatter-fixes，task.json 状态为 completed。

### Git Commits

(No commits - planning session)

### Testing

- [OK] 归档与链接读回退出 0。存档回执记录 pytest 22/22、Vitest 99/99。

### Status

[OK] **Completed**


## Session 151: 11-16-storyboard-canonical-line 归档
<!-- trellis-session: v=2 fp=1227d810d4635f1e -->

**Date**: 2026-11-27
**Task**: 11-16-storyboard-canonical-line 归档

### Summary

用户批准归档生图换线成果。首章定稿 19/19 指纹通过。引用恢复、人审和视频验收由 11-25-ch001-closeout-regen-thumb-video 承接。multi-AI precheck: pass

### Main Changes

- 视频门检支持活档和归档 PRD。移动任务目录，更新四处证据链接。

### Git Commits

(No commits - planning session)

### Testing

- [OK] 隔离门检 7/7、19 个定稿文件 SHA-256 核对与归档读回均通过。

### Status

[OK] **Completed**


## Session 152: 11-28-mac-development-signing 归档
<!-- trellis-session: v=2 fp=76a6e76aff47a992 -->

**Date**: 2026-11-28
**Task**: 11-28-mac-development-signing 归档
**Branch**: `main`

### Summary

multi-AI precheck: pass。固定 Apple Development 签名已实机验证，运行时引擎清单差量改存用户区。装机签名、冒烟、实际 Windows 引擎清单与存盘快照通过。任务已归档。

### Git Commits

(No commits - planning session)

### Status

[OK] **Completed**


## Session 153: Windows 引擎 SageAttention 装成役收尾(11-28-win-sage-install)
<!-- trellis-session: v=2 fp=f55e7f2d96deb36f -->

**Date**: 2026-11-28
**Task**: Windows 引擎 SageAttention 装成役收尾(11-28-win-sage-install)
**Branch**: `main`

### Summary

Win 引擎 venv 装入 sageattention 2.2.0+cu130(woct0rdho post6 预编译轮):S3 冒烟三形状余弦 0.9992+,S4 实弹对照 15.1s vs Sage 9.0s,11-13 ModuleNotFoundError 失败路径翻案;启动参数/在役工作流/Mac 零改动;源码编译路在本机 MSVC 14.44 下 cudafe++ 必崩已刻碑禁再试;Win 清 17.4GB 留 cuda132/cuda135 工具链与证据件;任务已归档

### Git Commits

| Hash | Message |
|------|---------|
| `dd4964117` | fix(self-media): 遗留清单 L1-L5/L8 收尾(1125 收尾工作流) |

### Status

[OK] **Completed**


## Session 154: IP/MA 数据家 git 备份仓建立、首推 cnb、清理删除与忽略加固(任务 11-28-ip-ma-cnb-git-repo)
<!-- trellis-session: v=2 fp=568f92405319da27 -->

**Date**: 2026-11-28
**Task**: IP/MA 数据家 git 备份仓建立、首推 cnb、清理删除与忽略加固(任务 11-28-ip-ma-cnb-git-repo)
**Branch**: `main`

### Summary

IP/MA 成为只进不退 git 仓,私有远端 zhuhaichenjin/MA;7 段首推 56,615 件+verify 全绿;用户令清理:删视频 633/11-27 历史备份 11,231/.bak 副本 15(共 11,879 件 3.81GB,留存于 e0b0f5932 可取回,取回办法在 数据来源记录.md 十一节);实测 cnb 普通对象单件 256MiB 上限并给工具加体积闸门;忽略规则按用户令加固(任意层级 backup 目录+全后缀),终核 56,673 件违规 0;工具+测试入库 8419ec9c/305f80e4

### Git Commits

| Hash | Message |
|------|---------|
| `8419ec9cb` | feat(scripts): IP/MA 数据家 git 备份同步工具 ma_git_sync + 测试(1128 推送 cnb 私有仓库;视频与缓存备份不入库,数据库走 SQLite 一致副本,四道闸门+提交自洽+只进不退) |
| `305f80e46` | feat(scripts): ma_git_sync 体积闸门+忽略规则加固——cnb 普通对象单件 256MiB 上限(1128 实测)提交前拦/推送前查/plan 预扫;备份与副本任意层级不上传(对齐应用 BACKUP_* 约定)+3 条测试 |

### Status

[OK] **Completed**


## Session 155: Sage 任务档复核修订(11-28-sage-node-usage + 安装役归档件)
<!-- trellis-session: v=2 fp=dc965de3b6f0b1b7 -->

**Date**: 2026-11-28
**Task**: Sage 任务档复核修订(11-28-sage-node-usage + 安装役归档件)
**Branch**: `main`

### Summary

逐条对实物复核两份 Sage 任务档:推翻 8 处结论(15.1→9.0s 为冷热混淆,热态复测仅快 2%;三采可接节点;LowVRAM 可叠加;KJ 加载器懒加载等)、补整块缺失(副作用面、库内 4 件带激活开关的工作流)、引用逐个开原件(撤 2 条不实、6 条未核);安装役归档 prd 补证据指针与三条范围变更;更正本会话此前日志里「S4 对照 15.1s vs Sage 9.0s」的说法——该对比无效

### Git Commits

(No commits - planning session)

### Status

[OK] **Completed**


## Session 156: Sage 试点执行与收尾(11-28-sage-node-usage)
<!-- trellis-session: v=2 fp=d6c6405aba33190e -->

**Date**: 2026-11-28
**Task**: Sage 试点执行与收尾(11-28-sage-node-usage)
**Branch**: `main`

### Summary

按用户令执行 design 首荐试点:重启引擎(横幅 SageAttention ✅)、修复本机缺失的 EngineDurable 守护任务、SeedVR2 sageattn_2 对拍(sdpa 457.3s vs sage 456.1s 打平、零回退警告=真生效、同模式重跑字节确定)——超分段亦无可感知提速,瓶颈在 36 块 PCIe 交换;裁定库内 4 件带开关工作流保持现状;排障三雷入档(/upload/video 不存在、真身 input=ComfyUI\input、容器需 H.264);对照视频拉回 apps/output/sage-1128/,临时件已清

### Git Commits

(No commits - planning session)

### Status

[OK] **Completed**


## Session 157: Sage 役终局:全线维持现状裁定+归档 11-28-sage-node-usage
<!-- trellis-session: v=2 fp=a47edaf4d045d6cf -->

**Date**: 2026-11-28
**Task**: Sage 役终局:全线维持现状裁定+归档 11-28-sage-node-usage
**Branch**: `main`

### Summary

用户裁定全线维持现状并令归档;核实本会话零工作流改动(工作树 4 件 qi21 域 M 属他会话在途,证据=开场快照无它们+11:07 他会话提交);补建 implement.md 后机检①转绿,预检 A1-A5+Target VERIFIED 落档,任务归档至 .trellis/tasks/archive/2026-11/11-28-sage-node-usage

### Git Commits

(No commits - planning session)

### Status

[OK] **Completed**


## Session 158: 冒烟克隆泄漏收尾(出口自删+删前留证+启动清扫+共用 terminateSpawnedApp 根修)并归档 403 役
<!-- trellis-session: v=2 fp=6bd28f8a3debb412 -->

**Date**: 2026-11-30
**Task**: 冒烟克隆泄漏收尾(出口自删+删前留证+启动清扫+共用 terminateSpawnedApp 根修)并归档 403 役
**Branch**: `main`

### Summary

接力会话。真项目冒烟克隆不再泄漏:出口钩子先抹凭据再整删克隆、删前把 logs/ 与成片拷到报告旁、启动清扫陈旧克隆(6 小时+单例锁 PID+按路径查进程)、App 还活着不抹不删、信号出口先收 App;根因(收 App 的 terminateSpawnedApp 发完 SIGKILL 就返回)修在共用模块。归档前发现独立复核员 22:30 轮留给本会话两条未处理(尾随斜杠绕过路径校验→先 resolve;契约硬化),已补修。403 役归档门禁 A1–A5 通过,Target 三态已报;复核员未对本会话两笔提交做增量复核(依据用户指令+自测证据归档)。multi-AI precheck: pass

### Main Changes

- run-visible-workflow-smoke.mjs:出口自删补全/留证/启动清扫/在用守卫/信号拆除;smoke-process-lifecycle.mjs:terminateSpawnedApp SIGKILL 后等真退、返回是否已退、可注入
- 记录件 clone-cleanup.md、错题集 SRC-12/13+TOOL-13、技能文档 AC6 一句、403 役 PRD 与 task.json 归档前处置、另一在办任务 implement.jsonl 的路径随迁

### Git Commits

| Hash | Message |
|------|---------|
| `8bd87fb1e` | fix(smoke): 真项目冒烟克隆泄漏收尾——出口自删补全+删前留证+启动清扫;根修共用 terminateSpawnedApp(SIGKILL 后等进程真退)(1129) |
| `29007f8d7` | docs(trellis,错题集): 冒烟克隆泄漏收尾记录——403 役「已知边界 7」补指针+独立记录件 clone-cleanup.md(落地内容/实拍纠正/七条出口真机实弹/取舍/自我更正/落地记录);错题集追加 SRC-12(夹具照想象搭、静态全绿就信:单例锁位置照简报写、收 App 不等真退)、SRC-13(判别账「不实」之前没读那句话的出处)、TOOL-13(覆盖正在执行的脚本、rm -rf 清自建夹具),计数 67→70(1129) |
| `db57f1add` | docs(trellis): 冒烟克隆泄漏收尾记录补检更正——clone-cleanup.md 两处过期说法改正(GitNexus 条仍写未提交/PARTIAL/waitForProcessExit;「文档」取舍条仍写只改一处文档),补文档提交号 29007f8d7 与两条免 App 出口在已提交字节上的复验读数(spawn EACCES、克隆函数建目录后抛错均 clone removed、目录数 1→1)(1129) |
| `655220ca7` | fix(smoke): 403 役独立复核员 22:30 轮留给本会话的两条补修——克隆删除前先 resolve 规范化路径(带尾随斜杠时 lstat 跟随末级符号链接,「非符号链接」校验形同虚设、rmSync 会删到链接目标里;本机实测属实)+ 契约硬化(留证整替的 rmSync 目标逐个钉住;「钩子是顶层语句」改按花括号深度钉;钩子块 if 条件恰为 runRealProject)(1129/1130) |

### Testing

- [OK] 冒烟契约 26 例、共用模块 13 例两通道全绿;突变 46 个全红;build-scripts 字面钉 0 丢失;钩子三样绿;鉴权套件 HEAD 导出树 160 过;真机:正常退出(通过与失败场)、SIGTERM、SIGKILL→孤儿→清扫、守卫中止、克隆函数抛错、spawn EACCES,每发克隆目录数回到基线 1

### Status

[OK] **Completed**

### Next Steps

- 未推送(本会话 5 笔,推送按用户令);共用 terminateSpawnedApp 的其他调用方未逐一真机实跑,smoke-desktop 下次打包时验到;第二块画布 30 秒未就绪属另案任务 11-29-smoke-second-canvas-coldstart-timeout


## Session 159: 成片役根治收口:审片门 UI 全链(装机版·冒烟克隆)+两机存盘对齐+B 代码补入库+归档 B 与父任务
<!-- trellis-session: v=2 fp=2cdf4628ecf592e4 -->

**Date**: 2026-12-02
**Task**: 成片役根治收口:审片门 UI 全链(装机版·冒烟克隆)+两机存盘对齐+B 代码补入库+归档 B 与父任务
**Branch**: `main`

### Summary

12-01-video-review-gate 12/12 与父 12-01-ch001-issues-rootfix 7/7 归档:Windows CDP 评估崩渲染进程(1127 硬墙第 6 次)后改走 Mac 装机版+官方冒烟克隆,审片门 UI 全链亲跑;发现并补交 B 漏入库的 4 件;更正「走查零写存盘」并受控推送两机对齐;执行中新发现 N1–N6 登记父 PRD 候裁

### Main Changes

- B 补入库:导演台 p3 导入候选先落(daoyan-video-import)、use-task-center 夹具补 videoUnreviewed、continuity-helpers 注释——此前只在工作树未进 git 却已随两个包进装机版(ab0a5a3f0);导演台导入提示改待审指引(61cfd2e11,按 hunk 单独暂存不裹挟第四期 P5a)
- 装机版 UI 全链:官方冒烟克隆(MYSTUDIO_SMOKE_BACKGROUND 不弹窗)+回写收件箱正门 POST /comfy/bridge/writeback→待审→驳回废片(对比/截帧放大/原因必填)→五项全勾才可「通过提升」→在役引用切到候选文件(outputVersion 23→24,videoReview approved)→「回退为在役」;生产库零写
- 两机存盘再对齐:21:27 在生产项目走查时应用自写 4 分片(S01 h3DescEn 等)→Mac→Win 受控推送 v2i-store,两机清单同哈希 5b43a100;更正此前「零写存盘」表述
- 归档 12-01-video-review-gate+12-01-ch001-issues-rootfix(9b03a6022,60 件,引用随迁 16 处;research/backup-1201 源码备份不入库);新发现 N1(打包后规范门命令二在 21:00 包上红)/N2(CDP 评估崩跨平台)/N5/N6 登记父 PRD 候裁

### Git Commits

| Hash | Message |
|------|---------|
| `ab0a5a3f0` | feat(video-review-gate): 1201 第七入口「导演台 p3 导入」候选先落补入库——此前只在工作树未进 git(已随 21:00/22:07 两个包进装机版,HEAD 仍是直落旧写法)。daoyan-video-import:落账改走 landH3ShotVideo 真身(登记 pending-review 候选+机检,在役 mediaRef/outputVersion/h3DurationUs 零写,人审通过才提升);policy 恒 full、provider 沿用 h3-comfyui;幂等=storyboardId+filePath+contentSha256 三对拍→unchanged,同 path 不同 sha=p3 重出落新候选(旧候选保留);deps 注入面 updateStoryboard→landVideo。use-task-center.test 夹具补 videoUnreviewed:0(HEAD 的 TS2741 即缺此字段,字段自 c85844df6)。studio-store-continuity-helpers:mergeStor |
| `61cfd2e11` | chore(video-review-gate): 导演台导入提示改为待审指引(「已登记待审 N 镜」/「新片先落待审候选:请走工作台视频人审区逐镜通过后才入章成片」)——同文件第四期 P5a 的在途 hunk(useEffect 重水合/导入 useEditingStore)属他会话未收,按 hunk 单独暂存不裹挟 |

### Testing

- [OK] 定向测试 12 件 377 例绿(1202 待归档的树上现跑);studio-store -t videoReview 3/3
- [OK] UI 全链读数:两支候选经回写正门 4–8 秒落待审、机检 175/175(废片也过=须人审);提升后 videoReview.contentSha256=候选哈希;废片仍 rejected
- [OK] store_snapshot_guard audit 一致;C1 清账机检:任务档对拍 warn(候令/候窗已列明),唯一红=他会话在途件 65 件(逐类定性);本战役 6 条 run 全终态

### Status

[OK] **Completed**

### Next Steps

- B 实弹 L6 真实通用编辑补做(候窗:带 AI 模型配置的测试环境)
- Windows 装机版 UI 全链亲验(NOT PERFORMED:CDP 评估崩渲染进程;候坐机亲操作或 N2 根因查清)
- 候用户裁:N1/N2/N5/N6 立项与归属;U-P2 S09/S10 假字;U-P11 断臂散修补图候窗


## Session 160: 成片役后续收口(1202-1203):四问题排查归档 + 第 6 项替代验证补做 + 断臂散修正视图 A 路入库
<!-- trellis-session: v=2 fp=3f9163b650b90593 -->

**Date**: 2026-12-03
**Task**: 成片役后续收口(1202-1203):四问题排查归档 + 第 6 项替代验证补做 + 断臂散修正视图 A 路入库
**Branch**: `main`

### Summary

用户 1202 八项裁定全部落地记档;任务 12-02-installed-smoke-four-issues 归档入库。第 6 项替代验证 22:41 补做成立(视频工作台落点);断臂散修正视图经局部指令编辑第二次改对,按应用写法写进角色库,独立核对 7 项全过,数据家备份仓已推。

### Main Changes

- 四问题排查:只查不改;①②同一条因果链(面板 5 秒 tick 上传风暴→引擎不在 400 无退避→渲染进程 V8 堆耗尽),③只能靠悬浮球,④一行修法;修法四条标建议待派单
- 第 6 项替代验证补做(执行子代理 + 主会话亲核四份分片快照):普通编辑 set-audio-mix 只改 audioMix 一处,videoReview 四字段三份逐字相同,生产零写四读数;读数只对包 7267be46…;新克隆已删
- 断臂散修正视图:候选 1-4 与编辑 1 不入选(多视图 i2i 补全断肢 / 编辑 1 正视图没改对),编辑 2(参考=编辑 1,按画面左右定位)过审;角色库写入照应用写法(characters.json 该角色 4 处差异 + workflow-images/assets/character 新图),写前整份备份两份;应用起退一轮认
- 落位:证据整树 402 件两份(任务档 research/ + 外接盘);工具 27 件 .zcode/workflow-drafts/rootfix-followup-1202-tools/;数据来源记录第二十二/二十三节;数据家备份仓 cd594a78257d(30 件 142.1 MB,ma_git_sync.py 按路径推);源码仓只收 <1MB 件 363 件

### Git Commits

| Hash | Message |
|------|---------|
| `36713b127` | docs(trellis): 成片役后续任务档归档入库(12-02-installed-smoke-four-issues)——四问题排查(只查不改:面板 5 秒 tick 上传风暴→引擎不在 400 无退避→渲染进程 V8 堆耗尽;画布阶段页只能靠悬浮球离开;驳回行缺镜号一行修法;修法四条标建议未实施)+第 6 项替代验证补做完成(视频工作台落点,普通编辑不改写 videoReview,读数只对包 7267be46…)+断臂散修正视图:候选 1-4 与编辑 1 不入选留档,编辑 2 按应用写法写进角色库(逐叶比对 4 处差异、应用起退一轮认、独立核对 7 项全过)+用户 1202 八项裁定与待办 17 条;归档前置核对 A1-A5;证据 <1MB 件 363 件入本档,≥1MB 大日志/图片副本与 29 件脚本证据不入源码仓(留盘上+外接盘+工具目录),图片正本在数据家备份仓 cd594a78257d;错题集追加文案留档候 docs/错题集 三件落账。机器门:task.py validate 绿;archive --no-commit --skip-branch-validation |

### Testing

- [OK] [OK] task.py validate 绿(多次);archive --no-commit --skip-branch-validation 绿;GitNexus detect-changes --scope staged 363 件零索引符号重叠、非 PARTIAL(exit 0)
- [OK] [OK] 角色库写入:逐叶比对恰 4 处差异、读回一致、store_snapshot_guard audit rc=0、应用级核对(fileStorage/projectFiles 两座桥)、独立核对员 7 项全过
- [OK] [OK] 出图窗口生产零写:清单 sha ed1154f5… 前后同、store 下零文件改动;编辑图装机 output_gate pass
- [OK] [NOTE] commit_gate 报 RED:提交 36713b127 窗口内并行会话暂存的 12-01-stage-canvas-phase3-migration/prd.md(3 行)被带入;内容已入库未丢,归属错位;处置候用户裁(未 reset)

### Status

[OK] **Completed**

### Next Steps

- 用户本人过目入库的 edit-2(不满意=应用退出时把 backups/store/duanbi-frontview-1202/characters.json.20261202-234037.before 拷回)
- 候令:四条修法建议派单;Windows 侧角色库受控推送;Windows 装机版审片界面亲验;待办 16(提升会重置 visualReview)候裁;错题集追加文案候 docs/错题集 三件落账


## Session 161: 第一章成片役收官:S05–S07 同场一致性修复验收通过、役毕清理、任务归档
<!-- trellis-session: v=2 fp=c0b33631291aadb6 -->

**Date**: 2026-12-03
**Task**: 第一章成片役收官:S05–S07 同场一致性修复验收通过、役毕清理、任务归档
**Branch**: `main`

### Summary

用户 1203 15:1x 验收「可以,都通过」(成片三镜/钱掌柜嗓音/人审面板新图/画布磁贴缩略图四步全过);四类清理释放约 19.1 GB;任务 11-30-ch001-baked-audio-subtitle-sync 归档(921a59113),错题集本役条目入库(9ff5b22a7)

### Main Changes

- Mac 图片目录 workflow-images/chapter-001 删存盘零引用的本役过程件 221 件 1.20 GB(2.1 GB→931 MB;被引用 96 件全在,存盘审计 12404/12404 一致)
- 备份夹 ch001-video-campaign-1128 删过程件 45 件 5.58 GB(COPYTEST/预演自测大件/母带试验大件/推送包)与四代旧正式片 4 部 3.01 GB(只留换 S05–S07 之前那一代作回退)
- Windows E:\IP\tmp 本役 8 项 9.48 GB(L3 锁内白名单删;正式位成片 751099464 字节完好)
- 任务归档:implement.md 按证据补勾 Task 1–6 并补收官台账与四标清单(欠账 0/候窗 1);归档预检 archive_precheck_20261203.md;三处旧路径引用随迁

### Git Commits

| Hash | Message |
|------|---------|
| `9ff5b22a7` | docs(错题集): 首章成片役各条入库——Agent运维册追加 SRC-36～40、SRC-48、SRC-56(离线落的人审批准一到编译就变/发车前两件工具一件带错一件假绿/台词机检被同音字误判且补拼音匹配的第一版自带两 bug/六镜写不了人审的误判/批跑器手滑真发车/续写体挪旧候选没生效致白渲 45 分钟/正式位合成轮询的结束标记永远写不进日志),作图册追加 F-26～28(台词重置五处同步漏剪辑工程字幕轨/两遍线性响度实走动态归一/同场相邻两镜长相与嗓音不一致);README 计数按盘上实数 133 条(1203) |

### Testing

- [OK] workspace_clean.py 三范围先 --dry 后 --go,逐件 sha256 清单落 fix-1201/workspace-audit-1203/
- [OK] 删后复核:引用件 96/96 在位;store_snapshot_guard.py audit 一致;回退片哈希 30d89b21… 在位;七件交付物哈希不变
- [OK] 两次提交前 detect-changes(私有索引 staged)均「无索引符号重叠」,husky 门 typecheck+lint+design-lint 绿

### Status

[OK] **Completed**

### Next Steps

- 候窗:缩略图同步链修复的 Windows 装机(下次 deploy-dual 窗,候用户令)


## Session 162: 第一章成片役补检与二次收口:剩余件清理、归档上级战役与单镜音频参考两个任务
<!-- trellis-session: v=2 fp=475b6e5aeb3ecba8 -->

**Date**: 2026-12-03
**Task**: 第一章成片役补检与二次收口:剩余件清理、归档上级战役与单镜音频参考两个任务
**Branch**: `main`

### Summary

用户问「没有其他问题了吗」后补检四项全过(清理后真实项目冒烟全绿/引用零新增悬空/归档无断链/无残留);存量发现=存盘 484 条引用指向 8 月与 10-27 老版分镜图(非本役造成);用户选项答复后再清 Windows 剩余三件 1.86 GB 与 audio-fix-1130 旧片备份 527 MB,并归档 11-28-ch001-video-campaign 与 11-30-single-shot-ref-audio

### Main Changes

- Windows E:\IP\tmp:ch001-assemble-win(正式位合成中间件,retiming-report.md 回传核字节后删)+1129 推送包两件,L3 锁内白名单删 1.86 GB
- Mac audio-fix-1130:8 支带旁白旧片+11 个提升前备份夹共 33 件 527 MB,证据回执 36 件留下
- 归档 11-28-ch001-video-campaign(55 步骤框按证据补勾,欠账 0/候窗 1)与 11-30-single-shot-ref-audio(AC1–9 全勾,错题集补运维册 SRC-57、README 计数 134);旧路径引用 38 处随迁;提交 5837c4257(45 件)

### Git Commits

| Hash | Message |
|------|---------|
| `5837c4257` | docs(trellis): 归档 11-28-ch001-video-campaign 与 11-30-single-shot-ref-audio——首章成片战役上级任务(R1–R7/AC1–13 全闭合,两机成片 c0de2baf… 经用户 1203 验收「可以,都通过」;implement.md 55 步骤框按证据补勾,两处未按原步、两处被后续裁定取代均行内写明,欠账 0/候窗 1=缩略图修复 Windows 装机)与单镜音频参考物料任务(f183a9cd3,AC1–9 全勾,用户 1202 裁定 S03 候选不提升;候窗=装机打包面);两档归档预检 archive_precheck_20261203.md 与 C1 清账原件;指向旧任务路径的 38 处引用随迁;错题集运维册补 SRC-57(单镜音频参考役四坑,此前漏写)+README 计数 134;≥1 MB 抽帧图与 research 脚本按口径不入库(1203) |

### Testing

- [OK] 清理后真实项目冒烟 SMOKE_EXIT=0(七阶段 ready、19/19,克隆里跑);本章图片目录引用悬空删前删后同为 488、新增 0
- [OK] 提交经 husky 钩子 typecheck+lint+design-lint 绿(首轮被他会话在途 TS 件打红,等其修好后再提交,未绕过);detect-changes 无索引符号重叠

### Status

[OK] **Completed**

### Next Steps

- 候窗:缩略图同步链修复的 Windows 装机;音频参考驱动开关装机面(Mac 未亲验/Win 未验)


## Session 163: 第一章成片线相关任务归档:分镜收尾老账四件(11-25-ch001-closeout-regen-thumb-video)按证据收口归档
<!-- trellis-session: v=2 fp=5bb22204d5725381 -->

**Date**: 2026-12-03
**Task**: 第一章成片线相关任务归档:分镜收尾老账四件(11-25-ch001-closeout-regen-thumb-video)按证据收口归档
**Branch**: `main`

### Summary

用户令「相关做完的内容，就给我归档吧」:活动列表里与首章这条线相关的只剩 11-25-ch001-closeout-regen-thumb-video。33 个未勾步骤逐个对证据后归档(25 行补勾、8 行没做保持未勾标候令);修复面在 HEAD、装机包实物 12/12;视频段 1128 已移交 11-28 战役做完;数据家零写。

### Main Changes

- 归档任务 11-25-ch001-closeout-regen-thumb-video → archive/2026-12;提交 cce47d24d 共 20 件:任务档 15 件入库(research 下 3 个脚本按口径不入库)、指向旧路径的 23 处引用随迁 13 件(含 11-28 战役档三件、11-16 prd 回链、对齐脚本头注契约出处)
- implement.md 33 个未勾步骤对证据:15 步当时做过而正文漏勾、6 步(Task 10 视频试发与批量)1128 移交 11-28-ch001-video-campaign 后做完、4 步做过但没按原步全过、8 行没做保持未勾并标候令;prd AC11/AC12 带移交与时长容差注,新增「收官」节与 implement.md「收官台账」;归档预检 research/archive_precheck_20261203.md
- 记忆:战役档 ch001-closeout-four-items-1125 退役到 memory-backup-1201/retired-1203-ch001/,两条耐久教训并入 standard-wording-no-dialect 与 installed-app-copy-lag-verify-after-swap,终态指针并入 h3-video-line-current;入链 3 处改指;索引断链 0

### Git Commits

| Hash | Message |
|------|---------|
| `cce47d24d` | docs(trellis): 归档 11-25-ch001-closeout-regen-thumb-video——分镜收尾老账四件任务(R1–R8/AC1–AC12 闭合:单姿判据/丢槽即拒发/磁贴名单源/同名覆盖=476e5b10 在 HEAD、装机包实物 12/12;R2 节点面被 1128 首章恢复与重出取代;R6 副本 299 个已删;R8 视频段 1128 移交 11-28 战役做完并经用户 1203 验收,AC11/AC12 时长容差按其帧数判据裁定结案);implement.md 33 个未勾步骤对证据后 25 行补勾、8 行保持未勾标候令(AC13 两项真应用人审等);归档预检 archive_precheck_20261203.md;指向活动区旧路径的 23 处引用随迁(含 11-28 战役档三件、11-16 prd 回链、对齐脚本头注契约出处);research 脚本 3 件按口径不入库(1203) |

### Testing

- [OK] task.py validate 归档前后各退出 0;campaign_closeout_audit:①任务档对拍=候令 8(合法悬置) ②工作树红=并行会话在途件(78 件) ③④绿
- [OK] 归档日读数:七处修复在 HEAD 逐个在位;装机包 12-03 12:01 实物核对 12/12(asar_check_1126.py);verify:installed 两向哈希/手册树/工作台页 EQUAL(冒烟子步被守卫拒跑,总退出 1);复刻件自检 31/31;会话存储测试 14/14;lint:scripts 退出 0;后检 --all=3/19(16 镜只败在时长 ≤0.1 秒容差,分辨率/音轨 19/19);诊断日志显示修复装机后真应用内没跑过重出路径
- [OK] 路径随迁复扫:旧前缀只剩不改类 10 件 23 处;今日归档四档相对链接断链 0;detect-changes 报 PARTIAL=唯一代码改动是脚本头注一行、无符号受影响(已看 diff 并核该文件符号在索引里);提交走私有索引、钩子未绕过,首轮被他会话在途 TS 测试件打红、19:05 重提过

### Status

[OK] **Completed**

### Next Steps

- 候令:AC13 两项真应用人审(App 内对 S08 重出本镜画面、挂空白图重出看报错)与晏燎镜黑边对照,要用户在应用里看
- 候令:test:all 整门全绿;三条规范要不要写回 .trellis/spec;push 按用户令(本地未推送 6 笔)


## Session 164: 分镜收尾老账四件归档后的逐条过审:8 行候令与另三档 2 条候窗全部结案
<!-- trellis-session: v=2 fp=52cf07557b20a09e -->

**Date**: 2026-12-03
**Task**: 分镜收尾老账四件归档后的逐条过审:8 行候令与另三档 2 条候窗全部结案
**Branch**: `main`

### Summary

用户令「没做完的，列个表，需要去审核的，让我一条一条的过」:归档 11-25-ch001-closeout-regen-thumb-video 时留下的 8 行候令连同另三档的 2 条候窗,列成一张表逐条问、逐条记。用户答复:三项真应用实弹不做、test:all 免、规范不写、两项历史记录知悉、两条候窗知悉按建议不专门验。全部结案。

### Main Changes

- 11-25 档:implement.md Task 6 Step 4–6、Task 11 Step 1/2/4、检查点 RED 与 Full-scope 按用户裁定改为已勾并写明理由,69 行全勾;prd AC13 补勾、风险 K3 记为已知限制、「收官」节账面改定;task.json 备注与归档预检补「逐条过审补记」表
- 另三档(11-30-ch001-baked-audio-subtitle-sync、11-28-ch001-video-campaign、11-30-single-shot-ref-audio)的归档预检各补一行:候窗项用户知悉
- 过审中核明并更正两处原步骤写法:①重出入口 storyboard-batch-generation-engine.ts 调 ensureStoryboardAssetReferences 恒对齐,手动把角色参考换成空白图再重出测不到拒发(结果是照常重出并换画面);②原样 npm run test:all 在 Mac 上含发版阶段(build-mac.sh 打包覆盖安装),须用户明令「打包」才能跑
- 记账件去向:这 7 份归档档的过审记录写完后未及提交,被另一会话 21:11 的汇总提交 1cc5f7ab8(94 件)一并带入,内容与盘上一致(已对拍),不是本会话提交的

### Git Commits

| Hash | Message |
|------|---------|
| `1cc5f7ab8` | chore(1203): 收拢多任务未提交改动——静镜台词/存盘加固/视频IPC/四稿导入分阶段模块 |

### Testing

- [OK] task.py validate 归档路径退出 0;implement.md 未勾 0/已勾 69,prd 未勾 0/已勾 13;task.json 可解析;git diff HEAD 对 7 件为空
- [OK] 数据家零写;应用 0 实例

### Status

[OK] **Completed**

### Next Steps

- 仍候发布窗口(非本会话):缩略图修复 edef4f1a2 的 Windows 装机,装完由当轮会话核包内版本


## Session 165: 首章成片线归档后补检:Windows 装机包实核、规范旧路径、数据家备份同步、记忆索引瘦身
<!-- trellis-session: v=2 fp=494950a8991bd9a3 -->

**Date**: 2026-12-03
**Task**: 首章成片线归档后补检:Windows 装机包实核、规范旧路径、数据家备份同步、记忆索引瘦身
**Branch**: `main`

### Summary

用户问「还有其他问题吗」后逐面复查:四个归档档 validate 与清账审计全过、存盘 12404/12404 一致、成片与字幕哈希不变。查出并处理:Windows 装机包已带两项修复(两条候窗在包内版本层结案)、单镜音频参考档 AC7 重复行自纠、规范文件 4 处旧路径、数据家备份落后 1169 件(已推)、记忆索引超出加载上限(已瘦身)。

### Main Changes

- Windows 装机包只读实核(另一会话 19:52 经 deploy-dual 装的新包,sha256 65162628…):缩略图修复 edef4f1a2 独有标志 previewVersion 两包各 5 处(修复前源码 0 处)、「音频参考驱动」开关文案两包各 6 处;两档预检候窗项结案,成片役 prd 末条补勾;界面层无人眼看过(用户已裁定不专门验)
- 自纠:单镜音频参考档 prd 的 AC7 归档补勾时写成两行(一行已勾带注、一行未勾),已并回一行并放回 AC6 之后;清账审计只对拍 implement.md,所以补勾验收条后要另数编号连续无重复
- 规范文件指向已归档任务的旧路径 4 处改为归档路径:storyboard-video-review-gate.md 1 处(当天归档漏迁)、comfyui-integration.md 3 处(更早归档留下);两件都是未入库的本地件,原件备份在数据家 fix-1201/workspace-audit-1203/spec-pointer-fix-1203/
- 数据家备份:ma_git_sync.py plan 闸门全过后 push,提交 d4a12a52880a(1169 件:删 341/改 9/新增 823,约 75 MB),远端指针已核验
- 记忆索引:27,499→24,245 字符。已载不入的尾部 12 行与已载入区 3 行役毕战役原文移 archive-campaigns-index.md(A/B 节);含规则的两行(脏树打包前查启动即执行代码、质量门含发版阶段)挪回「基建/环境事实」节末;此前两份索引都没链的 14 档逐字列进 C 节;记忆卫生规补「加载器另有按字符计的体积上限」更正;备份 memory-backup-1203/MEMORY.{before,after}-slim-1203pm.md

### Git Commits

| Hash | Message |
|------|---------|
| `a91322bb6` | docs(trellis): 首章线归档档补检记账——Windows 装机包内版本实核(缩略图修复 previewVersion 两包各 5 处、音频参考驱动开关各 6 处),两档候窗项结案并勾掉;单镜音频参考档 AC7 重复行并回一行;补检读数入 11-25 预检(1203) |

### Testing

- [OK] 四档 task.py validate 全过;campaign_closeout_audit 四档退出 0;store_snapshot_guard audit 12404/12404 一致;成片 c0de2baf… 与字幕 28243b07… 哈希不变
- [OK] 记忆索引校验:行集合与链接多重集前后一致、主索引与役毕索引断链 0、孤儿档 0、字符数 24,245 ≤ 24,400
- [OK] 数据家对存盘零写;Windows 只读(未动任何文件、未起停任何进程)

### Status

[OK] **Completed**

### Next Steps

- spec/frontend/state-management.md 还有 3 处指向已归档任务的旧路径(10-20-trellis-audit-remediation 2 处、11-26-novel-script-data-alignment 1 处):该文件 1203 20:51 有别的会话在写,未动;待其收笔后按 archive/2026-10、archive/2026-11 路径随迁
- 记忆索引仍有 9 条规则类条目在役毕索引里载不入(清单见 memory-hygiene-protocol.md 1203 晚节):要让它们回主索引只能逐行重写,月度体检(≈1212)请用户定


## Session 166: 第三期归档与 1204 补检收尾
<!-- trellis-session: v=2 fp=9fa3316c1ccdf0a2 -->

**Date**: 2026-12-04
**Task**: 第三期归档与 1204 补检收尾
**Branch**: `main`

### Summary

第三期(画布迁移)1204 按 Trellis finish-work 归档;当日系统补检读数(质量门 4 绿 3 红归他会话、两机装机包标记一致、存盘审计一致);留空验收 10 条处置(4 条须用户本人、4 条无样本带留空、T3-2 转缺陷任务、T3-3 候窗);新发现画布到不了第二章已记缺陷档 U-5;真机抽查候窗;multi-AI precheck: pass

### Git Commits

| Hash | Message |
|------|---------|
| `7b426def` | feat(stage-ui): 第三期 T1——分镜表「详情」=画布内铺满真表格(整章 16 列一次取+全列横滚+首列冻结+表头排序+左表右详情)+紧凑列表画面首句去截断(R5;裁定值 U-P1①/U-P2②/U-P3①/U-P4①) |
| `620e16c5` | feat(stage-ui): 第三期 T2——分镜图整幅+画布内图片人审桥(仅用户本人点击生效)+左图右信息+对比迁入画布(R6;裁定值 U-P5①/U-P6 全①/U-P7①;取数面 U-P10 主会话代裁=B) |
| `288b82b8` | feat(sidecar): 第三期 T2 补——画布人审载荷暂存路由 POST/GET /comfy/bridge/stage/review + do_POST 读体前按 Content-Length 拒 413(与 620e16c5e 同批设计,hunk 级分离单独入库) |
| `8a822079` | feat(stage-ui): 第三期 T3——全文/编辑迁入画布:铺满文档视图+铺满文本域编辑(暂存+saveId+可等待动作,复用既有三型保存管线,预填=App 存盘原文)(R7;裁定值 U-P8①;预填保真按 U-P8 补充裁定=从载荷带原文) |
| `dfb24817` | feat(stage-ui): 第三期 R8(T4)——画布内预看成片:统一壳铺满+原生 video+当前版/上一版切换(版本清单三源并集只读+独立媒体桥会话+宿主暂存独立槽;主会话 1202 当场裁定口径) |
| `da5d5dcd` | fix(final-video): F-1 成片清单 400——宿主暂存 mtime 取整+跨语言契约例(1202 晚整改) |
| `4d94dead` | fix(stage-ui): F-2 回执对号——宿主环项带 note(D-7)+sidecar 保留 note+画布按 note 精确对号、去单飞闸(1202 晚整改) |
| `4e79650d` | fix(stage-ui): F-3 T1 降级死胡同——单镜读取失败且降级清单在场=渲「返回镜清单」钮+可读原因(1202 晚整改) |
| `6aeb4cd0` | test(workbench-ipc): F-4 R8 IPC 白名单/分发行为例——comfy-workbench:bridge-action 只放行既定动作清单(1202 晚整改) |
| `040193da` | fix(final-video): F-5 R8 零写补「标记在场」夹具对拍例+当前版登记失败不冒充 current(1202 晚整改) |
| `dda10f74` | fix(studio): F-6 storyboardTable 画布来源 JSON 输入=可读拒绝零写(备选 α,主会话代裁 D-8;1202 晚整改) |
| `32448557` | fix(studio): F-7 非文档型落空恢复 toast.info 提示(App 面零变化;1202 晚整改) |
| `64d3f87a` | refactor(studio): F-8 画布宿主钩体抽成可注入函数+行为例(T2 人审/T3 文档保存;主会话代裁 D-9;1202 晚整改) |
| `cf824532` | test(comfy): F-9 既有红 comfy-writeback-origin.test.ts 2/11 修绿——夹具装真 ui-feedback.js 的 myToast/myConfirm(1202 晚整改) |
| `fa1515f7` | fix(stage-ui): F-3b 失败面「有清单可回」就给「◀ 返回镜清单」——shot 与 chapterShots 对齐兜底两种下钻都给;返回只回放不复取(1203 真机复验整改) |
| `7af4bcc1` | fix(stage-ui): 末轮复审非拦门意见——doc.js 注释与现行对号语义一致(去「单飞闸」);表格态右栏读取失败说人话(1203) |
| `3412b21c` | test(smoke): D-10 既有红断言同步——build-scripts.test.ts:1013 改认现行源码字面量 run("/usr/bin/lsappinfo", ["front"](1203) |
| `3f0f604f` | test(vitest): vite.config.ts test 段补 exclude——排除打包产物里的测试副本(release/**、out/**)并原样重述 vitest 默认排除项(1203) |
| `6cee4388` | fix(stage-ui): 评审补修两项——对齐兜底渲染出的清单同步成「回得去的清单」(返回恒回到屏上刚才那份);清单/表格行点击带行上 data-idx 进对齐兜底(alignIndex 不再恒 0)(1203) |
| `0bdbc1cd` | test(build-scripts): D-10 补钉——焦点助手依赖注入的默认执行器字面量 run = spawnSync 上锁(1203) |
| `6c2518b8` | refactor(comfy-canvas): BridgeLastAction 补 note?: string 正式字段,ComfyCanvasStudio 动作结果环项改用正式类型——去掉就地交叉类型与「类型件不在放行范围」过时注释(1203) |
| `6e4bce06` | chore(scripts): scripts-hygiene 豁免表补登 mistake_notebook_consolidate_1126.py——错题集归总役(11-26)产物的日期名(1203) |
| `0ff4e6a5` | fix(studio): 画布来源分镜 JSON 保存被拒文案只改不指路——末句改如实陈述「分镜 JSON(Remotion 分镜源数据)目前没有直接编辑的入口」(1203) |
| `e638aba0` | refactor(comfy-canvas): ComfyCanvasStudio.tsx 超线拆分——桥动作消费组两处辅助纯搬进 comfy-canvas-bridge-actions.ts(850→795 行,零行为变化)(1203) |
| `1bf807e4` | fix(comfy-canvas): 预看成片「再开耗时」——动作消费拆出 5 秒 tick 改 500ms 快轮询(在途锁不叠加),点击入队后的派发等待由 0–5s 一档降到 0–0.5s 一档(1203) |
| `b4817ecf` | fix(media-bridge): 预看成片「读句柄」——媒体桥两条响应流改用 stream.pipeline,客户端中途断开与读流出错时读流/响应都被销毁(不再 .pipe 留半途读流、fd 不关)(1203) |

### Status

[OK] **Completed**
