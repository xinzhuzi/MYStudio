# 归档前置检查(任务 11-28-ip-ma-cnb-git-repo)

核账日:2026-11-28 16:xx · 核账人:本会话主代理(逐项实测,命令与输出见下)

## A1 在途写入冲突与依赖

| 查了什么 | 结果 |
|---|---|
| `task.py list` 里与本任务相关的任务 | 无父子关系、无共享交付物。开放看板上的其余 6 个任务(三件套量产家族、ch001 收尾、分镜 UI 整治、Win SageAttention、首章重建)均为**他链** |
| 本任务的交付物是否仍可访问 | 是:工具 `apps/build/scripts/ma_git_sync.py` 已入库(提交 8419ec9c);远端仓库 `zhuhaichenjin/MA` 在线且私有;在用存盘指南第九节已写 |
| 归档搬移会不会弄断活的引用 | 不会:没有任何代码或脚本引用本任务目录路径;`implement.jsonl`/`check.jsonl` 只指向 spec 与本任务 research(随档一起搬) |
| 与他会话在 IP/MA 上的写入 | 他链正在写 `store/assets/files/prompts/*.json`(资产提示词重写役,12 件)与 `novel/drama-repaired/*`;本任务对其**零写入** |

结论:**绿**。

## A2 脏块归属

`git status --porcelain` 共 75 件。逐件按内容核对:**没有一件含本任务改动**(`git diff` 逐件检索 `ma_git_sync|ip-ma-cnb` 零命中)。归属分布:

- `apps/frontend/**`、`apps/backend/**`(qi21 超分/工作流/image_gen 等)——他链在途
- `apps/build/scripts/volN_verify_*`、`campaigns/ch0*`——量产线与 ch001 战役(他链)
- `apps/build/packaging/*`、`smoke-focus*`——打包链(他链)
- `.claude/CLAUDE.md`、`.claude/commands/trellis/finish-work.md`、`.agents/skills/trellis-finish-work/SKILL.md`——规范修订(他链)
- `docs/**`、`apps/package.json`、`pnpm-lock.yaml`——他链

本任务自己的路径:`ma_git_sync.py`、`test_ma_git_sync.py`、`run-python-tests.mjs` 已提交,干净;任务档与指南被 `.gitignore:135` 忽略(本仓惯例:`.trellis` 仅归档件入 git,spec 跟踪件数实测为 0)。

结论:**绿**(全部归属清楚,不动他人件)。清账机检 ② 报红是「全仓脏树」口径,非本任务欠账。

## A3 工件近期是否被他 会话写过

本任务目录下文件的最后写入者均为本会话或本会话起的工作流 subagent。实测任务档 `mtime` 最近一次为 16:xx(本会话标 3.2/3.11)。

结论:**绿**。

## A4 提交完整性

| 产物 | 状态 |
|---|---|
| `apps/build/scripts/ma_git_sync.py`(新建,1094 行) | 已提交 8419ec9c |
| `apps/build/scripts/test_ma_git_sync.py`(新建,323 行) | 已提交 8419ec9c |
| `apps/build/scripts/run-python-tests.mjs`(改 2 处:清单 +1 行、基线 2.25→25.65) | 已提交 8419ec9c |
| `.trellis/spec/guides/live-store-no-direct-write-guide.md`(新增第九节) | 按惯例不入 git(本仓 spec 零跟踪);留本地 |
| 任务档(prd/design/implement/research/workflow-exec.ts) | 随归档入 git(`task.py archive`) |
| `IP/MA/数据来源记录.md` 第十节 | 已推上 cnb(`aaf4e173`) |

结论:**绿**。

## A5 验收矩阵

`task.py analyze`:**AC 22/22 已闭合;步骤 22 条,未完成 0;结构健康**(exit 0)。逐条证据见 `implement.md`「验收对照」行尾与「执行记录」。

两处「未按原样执行」已在行尾注明,不属欠账:
- 3.2(真库前清单):时点已过无法补做,以副本演练逐件对账零差异 + 存盘守卫四次审计作等价证据。
- 3.11(真库后清单):已补做(`evidence/real-after.tsv`,69,005 件;audit exit=0;HEAD 对工作区差异 12 件全为他链在途的 prompts)。

结论:**绿**。

## C1 战役清账门(铁律 8)

`campaign_closeout_audit.py --task 11-28-ip-ma-cnb-git-repo`:

| 项 | 结果 |
|---|---|
| ① 任务档对拍 | ✅ 65 项全勾 |
| ② git 账面·工作树 | 🔴 75 件未归账——**全部他链在途,已逐件核归属(见 A2),不归本任务清** |
| ② git 账面·未 push | 🟡 11 笔候令(push 按用户令;其中属于本任务的只有 8419ec9c 一笔) |
| ③ 易失证据回收 | ✅ |
| ④ 资源收摊·引擎 | ✅ |
| ④ 资源收摊·App | ✅(应用为用户/他会话所开,非本会话自起) |

- run 终态:本战役唯一 run `dwfrun-ddeb0b47-f965-4b31-a3c0-dd2e8bad5e40` = **completed**,无在飞步骤。
- notCovered 接力:工作流报告的三项——①「视频与缓存备份只排除未删除」→ **已接**:用户 11-28 令删除,正在执行(留存推送 `77ed5914` → 白名单删除 → 删后核验);②「两个 >40MB JSON 的密钥扫描由工具推送闸门覆盖,未单独出报告」→ **归档于此**:推送闸门在每次推送都扫暂存区,留存提交前主会话另扫 12,132 件暂存文本零命中;③「上行带宽未单独测量」→ **不做**:首推 12 GB 约 40 分钟已可作参考,无需专项测量。
- 四标清单:欠账 0;候令 0(删除已得令);候窗 0;其余 done。

四查②③④:git 账面 M 件全部归属他链、未 push 笔数属他链或候用户令;/tmp 易失证据——`/tmp/ma-del-*.json` 清单为删除执行用临时件,删除完成后即清;自起进程——本会话没有自起引擎或 App。

C1 的 ② 红项**不属本任务**,在归档说明里如实记录,不阻归档。

## Target Acceptance

交付面:**真实数据家 `/Users/zhengbingjin/Project/IP/MA` + cnb 远端仓库**(不是装机应用、不是 Windows)。

- 数据家:`git rev-parse --show-toplevel` = 数据家路径;分支 `main`;根下新增仅三项。
- 远端:`https://cnb.cool/zhuhaichenjin/MA`,`visibility_level: Private`,`access: Owner`(API 实测);`git ls-remote` 指针与本地 HEAD 一致;`git lfs push --dry-run` 输出为空。
- 恢复:浅克隆 + `git lfs fetch` 取回 758 MB 数据库对象,sha256 与指针 oid 一致(`REMOTE_OBJECT_MATCH=yes`)。
- 守卫:存盘守卫 `audit` 四次均「登记 11642 = 盘上 11642,一致」,exit=0。
- MYSSIA:远端地址与分支同步状态前后一致(主会话亲核)。

**Target Acceptance: VERIFIED**(证据来自目标环境本身:远端 API、`ls-remote`、浅克隆取回比对、守卫审计)。

## 结论

A1–A5 全绿;C1 唯一红项(全仓脏树)已逐件核为他链在途、不归本任务;Target = VERIFIED。**可以归档**——但须等用户下令的删除役收尾(留存推送完成 → 白名单删除 → 删后核验 → 删除记进历史)之后,再执行 `task.py archive`。


# 追记(2026-11-28 17:2x):清理役与加固(用户令「做完清理后进行提交…给我归档」「backups/ 下都不用上传」「好好搞一下忽略」)

## 清理役(用户 1128 令:删 .bak 副本、视频、成片、11-27 历史备份)

| 步 | 结果 |
|---|---|
| 留存 v1 | **失败**:cnb 普通对象单件 256 MiB 上限(实测,文档未载),348 MiB 成片致整次拒收;远端零接收;该提交从未离机,已撤回(仅移分支指针) |
| 留存 v2 | 视频改走 LFS,提交 `e0b0f5932`(11,879 件)推送成功;远端指针=本地,无待传 |
| 删除 | `cleanup_1128.py`:check 逐件证明「盘上==远端」(视频比 sha256、余比对象名)→ delete 11,879 件 3.81 GB;残留 0、出错 0、保留清单零缩水;执行脚本与逐件清单在任务档 research//evidence/ |
| 删除进历史 | `a4a1453b`(11,918 项);库里视频/backups/.bak 全 0;守卫审计删前删后均一致 |
| 垃圾回收 | reflog expire+gc+lfs prune:.git 16G→11G;fsck/lfs fsck/verify --full 全过;取回实证(348 MB 成片+最小审修片从 cnb 取回,哈希一致) |
| 记录 | `IP/MA/数据来源记录.md` 第十一节(删除清单、取回办法、保留清单、对剪辑台 38 处引用的影响、256 MiB 新知) |

## 加固(代码已提交 `305f80e4`,pre-commit 三门绿)

- 体积闸门 R22:提交前拦+推送前查未推提交+plan 预扫;3 条新用例,单文件 23 绿、build_scripts 域 109 绿。
- 忽略规则 R23:任意层级 backups//visual-continuity-backups//*backup*/、全部旧件后缀、系统缓存;对齐应用 `BACKUP_SUFFIX_RE`/`BACKUP_ROOT_DIRS` 并加宽;终核 56,673 件跟踪文件违规 0;混入的 584 修复备份已移出(两轮推送 `49049054`/`6a157854`,盘上未动)。

## 挂账(不阻归档,均候令/候窗)

1. 存盘内 2 件 `manifest.json.bak-*`(3.5 MB):候应用退出窗口删(先 snapshot)。
2. 远端**历史**里留存提交 `e0b0f5932` 含已删视频/备份(~3.9 GB):这是删除内容的唯一取回源;清除需强推改历史(违反只进不退),建议保留,候用户单独裁定。
3. 剪辑台 `store/editing.json` 38 处引用指向已删成片:应用侧会显示缺文件,属删除既定后果。
