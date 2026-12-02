# 归档前置检查(1202 08:4x;B `12-01-video-review-gate` + 父 `12-01-ch001-issues-rootfix`)

> 依据:`trellis-finish-work` Step 2–2.7 与 `.trellis/spec/guides/multi-agent-task-archive-gate-guide.md`。
> 1201 的首轮检查见 `archive_precheck_1201.md`(当时「候补提交落地」一项已消:23:36–23:38 补提交 `ab0a5a3f0`/`61cfd2e11` 并推送)。

## 用户令

1202 用户原话「做完就归档」,在 1201 23:4x 的收尾汇报之后下达(汇报含 8 张截图链接、两处更正与未做事项说明)= **显式归档令**;AC3「用户亲眼」一环未提异议。

## A1–A5(1202 现场重核)

| 门 | 读数 | 结论 |
| --- | --- | --- |
| A1 同域在途且共享产物 | `task.py list` 在途 13 项均属他链;工作树脏件里与本役共享的只有 `components/panels/studio/index.tsx`(B 的三小处已提交,余下 hunk=第四期 P5a)与 `use-storyboard-h3-video-batch.ts` 所在域(该文件当前**无未提交改动**;`11-30-single-shot-ref-audio` 在途但与本役无重叠写入);B 核心 8 件(`h3-shot-landing`/`h3-video-machine-check`/`storyboard-video-review-gate`/`storyboard-slice`/`video-pending-review-section`/`shot-compare-dialogs`/`daoyan-video-import`/其测试)自 `61cfd2e11` 起零变化(`git diff --stat 61cfd2e11..HEAD` 为空)。**归档搬运会断的路径型引用**:`archive/2026-12/12-01-dialogue-audio-architecture/implement.jsonl:4` 指向父任务 `research/source-chain-1201.md`;两任务自身 jsonl 的自引用——搬迁后同批改指向归档路径(见文末) | 过 |
| A2 他链在途件 | 工作树 65 件(修改 38+未跟踪 27),逐类:引擎侧(`engine_manager.py`/`plugin_manager.py`/`daoyan_*`/`line_mode_server.py` 及测试/`windows_process_identity.py`)、第四期 P5a(`ComfyCanvasStudio.*`/`NativeRemotionStudioHost.tsx`/`studio/index.tsx` 的 useEffect 重水合 hunk)、分镜预览版本化(`storyboard-overview-comfy.*`/`storyboard-overview-sync.*`/`storyboard-pipeline-comfy.ts`/`stage-payload-map.*`/`workflow-node-model*`)、qi21 超分验收脚本 7 件、`smoke-focus.test.mjs`、`image-gen-runtime-controller.*`、错题集三件、`.trellis` 他任务档、**仓库根目录 11 个构建产物**(`index.cjs`/`remotion-*.cjs` 等,mtime 12-01 12:15:42–47,非本会话 21:00 的打包)——全部报告不动、不裹挟 | 过(零件属本役) |
| A3 任务档被他人写 | 两任务目录内无晚于 1201 23:50 的文件;`git ls-files`=0(未入库,只本会话写过) | 过 |
| A4 产物已提交 | B 主体 `c85844df6`;补入库 `ab0a5a3f0`+`61cfd2e11`;origin/main=`2a18cb972`(含上述两笔);本役未提交/未推送=0 | 过 |
| A5 验收矩阵 | B PRD 12/12 勾;父 PRD 7/7 勾;implement 未勾项=B 实弹节 L6(标注候窗)、父台账 U-P11(候窗)/U-P2/N1·N2·N5·N6(候令) | 过(未勾项逐条列明归属) |
| 现跑验证 | 待归档的树上 1202 08:41 定向测试 12 件 **377 passed (377)**(实施计划 Step 11 的 11 件+`daoyan-video-import.test.ts`);两任务 `task.py validate` 通过、`analyze` 结构健康(B 12/12、父 7/7) | 过 |

## Target Acceptance(Step 2.6)

- **Mac 装机版:VERIFIED**——`/Applications/漫影工作室.app` asar mtime 2026-12-01 21:00:40(286,465,513 B,1202 08:4x 复核未变);装机包本体三验(`build-mac.sh` exit 0/装机冒烟 ok=true/签名 valid/6 特征串)见 `ac10-installed-walkthrough-1201.md`;**UI 全链在该装机版上亲跑**(`live-fire-1201/README.md`)。
- **Windows 装机版:包内容 VERIFIED,UI 全链 NOT PERFORMED**——`E:\IP\manying-studio\resources\app.asar` mtime 2026-12-01 22:07:38(286,562,395 B,1202 08:5x 复核未变),1201 22:1x 在装机文件上实核本役特征串 10/5/9/6/1;UI 全链未在 Win 上亲验(CDP 评估触渲染进程原生崩,见 prd AC11 注)。**下一步许可**:坐 Windows 跟前的用户按 L1–L7 亲操作,或候新发现 N2 根因查清后远程复验——不阻塞归档。

## C1 战役清账(Step 2.7;证据 `archive_precheck_20261202_c1_*.json`)

| 查 | B | 父 | 定性 |
| --- | --- | --- | --- |
| ①任务档对拍 | warn:候窗 1(L6) | warn:候令 2·候窗 1 | 合法悬置,已在 implement.md 标注 |
| ②git 账面·工作树 | red:65 件未归账 | 同 | **全部他会话在途件**(A2 逐类),本役 0 件;按本仓既定口径(多会话并行役在途时此查恒不可绿,归属定性写明即非本任务阻塞)+用户显式归档令 → 不阻归档 |
| ②git 账面·未 push | green | green | — |
| ③易失证据回收 | green | green | 本轮 C1 输出已回收进本目录 |
| ④资源收摊 | green(引擎未运行、漫影 App 未运行) | 同 | 1201 23:0x 自起的克隆实例已退、克隆已删、Mac 引擎本役从未启动 |

两次 `campaign_closeout_audit.py` 退出码均为 2,**唯一红项=②工作树(他会话在途件)**。

**Run 终态核验**(`ListWorkflowRuns`,1202 08:4x):本战役 6 条 run(标签「台词通道与候选门·按建议施工」)全部终态——`cc8b2892` completed(接续链终点,12 阶段 49 步);`6a66f39a` stopped/provider(已被 `cc8b2892` 接续取代);`42d8c619`/`6b95ca76`/`de7cd5c4` stopped/model(1201 被平台复活的旧 run,均已由我停掉,其工作已由接续链完成,距今 >24h);`e6607f48` errored(初版脚本错,已改接)。全项目在飞 run 仅 1 条=`3293dffe` 道劫三件套量产(他会话)。

**notCovered 接力核对**(最后一条 run `cc8b2892` 的 notCovered 6 项):

| notCovered 原文 | 四标 | 着落 |
| --- | --- | --- |
| build:mac + smoke:desktop 未跑 | done | 1201 21:00 Mac 打包装机(exit 0/冒烟 ok/签名 valid);Win 22:07 装机包 |
| 聚合门 test:all 未能一次跑绿(他域既有红) | 归档于 B prd AC9 注 + A `research/quality-gate-1201.md` | 128 败零条来自本役,逐条归属在案;他域红不属本役 |
| 五支候选的用户耳朵/眼睛终验未做 | done | 1201 20:2x 用户看片裁定:a-s08-os 判废;a-s10/a-s12-v2 提升正式分镜 |
| 审片界面的用户亲眼走查未做 | done | 1201 21:1x 第一腿+22:4x–23:05 UI 全链(截图呈报);1202 用户令归档未提异议 |
| U-P11 断臂散修正视图补图(候另窗) | 候窗 | 父 implement.md 收官台账 |
| 归档未做(候用户令) | done | A 已归档(`1a93d0a12`);B+父按 1202 用户令归档 |

**四标清单**:B=`implement.md` 尾部;父=`implement.md` 收官台账。

## 归档搬迁的引用修正(同批提交)

- `archive/2026-12/12-01-dialogue-audio-architecture/implement.jsonl:4`:父任务 `research/source-chain-1201.md` 路径→归档路径。
- 两任务自身 jsonl 的自引用路径→归档路径;两任务 md 内指向自身目录的路径同步;B `prd.md` AC9 注里 `../archive/2026-12/12-01-dialogue-audio-architecture/…`→同目录相对写法。

## 入库范围说明

归档入库=`12-01-video-review-gate`(43 件)+`12-01-ch001-issues-rootfix`(16 件)+A 任务 `implement.jsonl` 路径修正 1 件。**`12-01-video-review-gate/research/backup-1201/`(16 件役前源码备份副本,392K)不入库**:git 历史已含役前版本;入库会让全仓检索出现重复符号(例:查 `landH3ShotVideo(` 调用点会命中副本里的旧直落代码),且 `.trellis` 下入库源码副本无先例。盘上保留(任务目录永不删)。其余研究脚本(`lines-scan/*.py`、`live-fire-1201/vg_cdp.mjs`、`vg_writeback.py`)按归档研究脚本的既有先例入库。

## 归档后仍开着的(不属本役欠项)

U-P2(候用户看片后裁);U-P11 补图(候窗);N1/N2/N5/N6 立项与归属(候用户裁);B 实弹 L6 真实通用编辑补做(候窗);Windows 装机版 UI 全链亲验(NOT PERFORMED,下一步见上)。
