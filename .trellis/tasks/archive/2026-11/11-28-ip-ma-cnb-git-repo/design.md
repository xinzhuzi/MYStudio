# 技术设计:IP/MA 数据家纳入 git 并推送 cnb

最后核账:2026-11-28 · 状态:规划稿(候审)

> **前提**:本设计按 PRD 候裁 1 的推荐写成——MYSSIA 与 MA 是两个独立仓库,MA 私有。若用户对该理解有异议,§3 的 D1、D2、D11 与 §4 的分段表要重写,其余不变。

## 1. 边界

**新增的东西**

| 在哪 | 是什么 |
|---|---|
| 数据家 `/Users/zhengbingjin/Project/IP/MA/` 根下 | `.git/`(约 12 GB)、`.gitignore`、`.gitattributes` —— 仅此三项 |
| 代码仓 `apps/build/scripts/` | `ma_git_sync.py`(工具)、`test_ma_git_sync.py`(单测);`run-python-tests.mjs` 的清单加一行、基线改一个数 |
| cnb | 组织 `zhuhaichenjin` 下一个私有仓库 |
| 文档 | `.trellis/spec/guides/live-store-no-direct-write-guide.md` 加一节;`IP/MA/数据来源记录.md` 追加一条 |

**不动的东西**:MA 现有文件、应用代码、MYSSIA、全局 git 配置、Windows 库。

## 2. 结构

```
漫影工作室应用 ──读写──▶ /Users/zhengbingjin/Project/IP/MA/   (数据家)
                              │  git 只读数据文件,只写 .git/ 与两个控制文件
                              ▼
                     ma_git_sync.py  ──四道闸门 + 提交自洽门──▶  本地仓库 .git/
                                                                   │ HTTPS + 令牌,LFS 逐文件上传
                                                                   ▼
                                                  https://cnb.cool/zhuhaichenjin/<仓库名> (私有)
```

## 3. 设计决定

| # | 决定 | 选择 | 为什么(依据) |
|---|---|---|---|
| D1 | 仓库形态 | 标准 git 仓,`.git` 放数据家内,分支 `main`,HTTPS 远端 | 与 MYSSIA 同款;应用不清理根目录下的隐藏文件夹(`research/app-root-handling-1128.md`) |
| D2 | 凭据与身份 | 只写新仓库的 `.git/config`;令牌与提交身份从 MYSSIA 的 `.git/config` 取(只读) | MYSSIA 现行做法;全局配置里的令牌属于另一个账号(`research/cnb-platform-facts-1128.md` §二) |
| D3 | 大文件 | 图片 / 音频 / sqlite / db / tar 走 Git LFS;其余普通 git;**视频与备份整体不入库**(R4,2026-11-28 用户裁定) | 剔除后二进制约 10.9 GB,逐文件上传可续;cnb 对 LFS 对象单独给 100 GiB |
| D4 | 逐字节入库 | `.gitattributes` 首行 `* -text`,本地 `core.autocrlf=false` | 全局 `autocrlf=input` 会改掉 1 个文件的换行(`research/probes-1128.md` §三) |
| D5 | 数据库 | SQLite 备份接口取一致副本(30 s 上限)入库;5 条索引项打 `skip-worktree` | 应用按需开库;备份接口是官方做法,不会在数据家产生临时文件(`research/probes-1128.md` §二) |
| D6 | 不入库 | `.DS_Store`、`__pycache__/`、`*.pyc`、数据库 `-journal` 等临时文件、`three-artifacts/tools/probe_private4.sh`、**全部视频文件**、**`backups/` 与散落备份后缀件**(后三类=2026-11-28 用户裁定) | `research/ma-inventory-1128.md` §七、§八;PRD R4 |
| D7 | 闸门 | 路径 → 控制文件 → 远端 → 密钥 → 数据库 → 提交自洽;推送前路径、远端、密钥、自洽重核 | 危险转移必须有守卫(PRD R13、R3、R6、R16、R17) |
| D8 | 只进不退 | 工具只允许白名单内的 git 子命令 | PRD R15 |
| D9 | 首推分段 | 6 段 + 1 次收尾,文字数据最先 | PRD R11 |
| D10 | 工具 | `apps/build/scripts/ma_git_sync.py`,子命令 `init / plan / push / verify`;路径不写死;`init` 幂等(数据家已初始化时核对配置一致即退出 0,不一致报差异退出 1) | PRD R9 |
| D11 | 建仓与核验 | `POST /{组织}/-/repos` 显式 `visibility=private`;建完与每次推送前用 `GET /user/repos?search=` 复核私有 | 接口缺省是 public;PRD R3 |
| D12 | 体积 | 每次运行报告 `.git/objects` 与 `.git/lfs/objects`,≥ 80 GiB 提醒 | 免费额度各 100 GiB |

### D2 的具体内容(全部是仓库本地配置)

```
user.name / user.email                       ← 从 MYSSIA 本地配置原样取
credential.https://cnb.cool/zhuhaichenjin.username = cnb
credential.https://cnb.cool/zhuhaichenjin.password = <令牌>
credential.https://cnb.cool.username = cnb
credential.https://cnb.cool.password = <同一个令牌>     ← 与 MYSSIA 的写法一致(两对都写)
core.autocrlf = false
core.precomposeunicode = true
core.quotepath = false
lfs.concurrenttransfers = 8
lfs.dialtimeout = 30
lfs.tlstimeout = 30
lfs.activitytimeout = 60
lfs.transfer.maxretries = 8
lfs.transfer.maxretrydelay = 10
ma-sync.canonical-root = <建仓时数据家的真实路径>
ma-sync.remote-url = https://cnb.cool/zhuhaichenjin/<仓库名>
```

LFS 这几项是仓库本地覆盖:全局配置把超时设成 3 秒、重试 1 次,对 16 GB 的上传太激进;本地覆盖不触碰全局配置。

### D3 + D4:`.gitattributes` 全文

```
* -text
*.[pP][nN][gG] filter=lfs diff=lfs merge=lfs -text
*.[jJ][pP][gG] filter=lfs diff=lfs merge=lfs -text
*.[jJ][pP][eE][gG] filter=lfs diff=lfs merge=lfs -text
*.[wW][eE][bB][pP] filter=lfs diff=lfs merge=lfs -text
*.[gG][iI][fF] filter=lfs diff=lfs merge=lfs -text
*.[wW][aA][vV] filter=lfs diff=lfs merge=lfs -text
*.[mM][pP]3 filter=lfs diff=lfs merge=lfs -text
*.[fF][lL][aA][cC] filter=lfs diff=lfs merge=lfs -text
*.[oO][gG][gG] filter=lfs diff=lfs merge=lfs -text
*.[mM]4[aA] filter=lfs diff=lfs merge=lfs -text
*.[aA][aA][cC] filter=lfs diff=lfs merge=lfs -text
*.[sS][qQ][lL][iI][tT][eE] filter=lfs diff=lfs merge=lfs -text
*.[dD][bB] filter=lfs diff=lfs merge=lfs -text
*.[tT][aA][rR] filter=lfs diff=lfs merge=lfs -text
```

后缀用字符类写法是为了大小写都命中。视频后缀(`.mp4`/`.mov`/`.webm` 等)不在此表——它们被 `.gitignore` 整体挡在库外(R4)。

### D6:`.gitignore` 全文

```
.DS_Store
__pycache__/
*.pyc
*.sqlite-journal
*.sqlite-wal
*.sqlite-shm
*.db-journal
*.db-wal
*.db-shm
# 视频不上传(2026-11-28 用户裁定:太大,不适合)
*.mp4
*.mov
*.webm
*.avi
*.mkv
# 缓存备份不上传,属待删除对象(2026-11-28 用户裁定);删除另行下令,不在本任务内
/backups/
*.bak
*.bak-*
*.pre-*
*.before-*
# 这一个脚本里写死了 API 密钥(2026-11-28 扫描),永不入库
three-artifacts/tools/probe_private4.sh
```

`*.bak*` 一族与存盘守卫 `is_live_shard` 的「名字含 .bak 即非在役分片」是同一条约定;`.gitignore` 只挡未跟踪新增,不影响盘上任何文件。

### D5:数据库怎么处理

发现规则:数据家里所有 `*.sqlite`、`*.db`(未被忽略的)。现在有 5 个,以后新增的自动适用。

每次推送,对每个数据库:

1. 以 `file:<路径>?mode=ro` 打开源库,**不写、不建临时文件**;用 `Connection.backup(pages=512, progress=<30 秒上限回调>, sleep=0.2)` 把一致副本写到 `.git/ma-sync/tmp/`。超时就报「数据库正被应用写入,稍后再推」,本次不推。
2. 算副本的 SHA-256,与仓库里该路径现有指针的 oid 比:相同 → 没变,跳过;不同 → 入库。
3. 入库:`git hash-object -w --path=<相对路径> --stdin < 副本`(走 LFS 过滤器,得到指针)→ `git update-index --add --cacheinfo 100644,<blob>,<相对路径>` → `git update-index --skip-worktree <相对路径>`。
4. 复核:对 `.git/lfs/objects/` 里刚写入的那个对象跑 `PRAGMA quick_check`,必须是 `ok`。

`skip-worktree` 的作用:告诉 git「工作区这个文件当它没变」,于是 `git status` 不会永远报 5 个数据库「已修改」,`git add -A` 也不会用工作区文件盖掉一致副本。

### D7:四道闸门与提交自洽门

| 闸门 | 查什么 | 不过时 |
|---|---|---|
| 路径 | `os.path.realpath(数据家)` == 配置里的 `ma-sync.canonical-root`,且 `git rev-parse --show-toplevel` 就是它 | 已拦截·路径,退出 1 |
| 控制文件 | `.gitignore`、`.gitattributes` 与工具内置全文逐字相同 | 自动恢复后继续;恢复不了才拦截 |
| 远端 | `origin` 地址 == `ma-sync.remote-url`,形如 `https://cnb.cool/zhuhaichenjin/<名>`;`GET /user/repos?search=<名>` 里该仓库 `visibility_level == "Private"` | 已拦截·远端,退出 1 |
| 密钥 | 读**暂存区**内容(`git cat-file --batch`),不读工作区;规则 = 第三轮扫描的规则(智谱密钥形状、`sk-`、JWT、HF、私钥块、名字含 key/token/secret/password 的字面量赋值)+ 本仓库自己的令牌 | 已拦截·密钥,报文件、行号、变量名(不报值),退出 1 |
| 数据库 | 见 D5 | 已拦截·数据库,退出 1 |
| 提交自洽 | `git show :store/studio-workflow/manifest.json` 的 `shards`(按 `is_live_shard` 过滤)与 `git ls-files --stage -- store/studio-workflow` 的分片集合相等;不等则等 2 秒 `git add -A -- store/studio-workflow` 重核,最多 5 次 | 已拦截·存盘,退出 1 |

密钥扫描只扫将要入库的文本类文件;LFS 文件是媒体与数据库(数据库已逐格查过无密钥),不做文本规则扫描。

### D8:工具允许的 git 子命令(白名单)

`init` `config` `lfs` `remote` `add` `status` `ls-files` `diff` `ls-remote` `rev-parse` `show` `cat-file` `hash-object` `update-index` `commit` `push` `log` `check-attr` `check-ignore` `count-objects`

永不允许:`checkout` `reset` `clean` `stash` `rebase` `merge` `pull` `rm` `mv` `branch -D` `push --force*`。工具里所有 git 调用都过一个 `run_git()` 包装,子命令不在白名单直接抛错;`push` 永远不带 `--force`、`--mirror`、`--delete`。

### D10:工具接口

```
python3 -I -B apps/build/scripts/ma_git_sync.py init   --root <数据家> --repo <仓库名> [--create-remote] [--credential-from <MYSSIA 路径>] [--remote-url <地址>]
python3 -I -B apps/build/scripts/ma_git_sync.py plan   [--root <数据家>] [--paths <路径规格>...]
python3 -I -B apps/build/scripts/ma_git_sync.py push   [--root <数据家>] [--paths <路径规格>...] [--message <说明>]
python3 -I -B apps/build/scripts/ma_git_sync.py verify [--root <数据家>] [--full]
```

- 数据家位置的解析顺序:`--root` → 环境变量 `MYSTUDIO_PROJECT_DIR` → 当前目录向上找 git 仓;都没有就报「请指定数据家位置」,退出 3。代码里没有写死的路径。
- `--credential-from` 缺省不填则读环境变量 `CNB_TOKEN`;两者都没有时 `init` 只建本地仓,不配远端凭据(副本演练用)。
- `--remote-url` 只用于副本演练指向本地替身裸仓(`file://`);凡是 `https://` 远端,地址必须正好是 `https://cnb.cool/zhuhaichenjin/<名>`,否则拒绝。
- 退出码沿用存盘守卫的约定:0 成功 / 1 被拦截或失败 / 3 环境错(找不到数据家、缺 git-lfs 等)。
- 同时只允许一个推送在跑:`.git/ma-sync/lock`(记录进程号),已有活动锁就退出 1。
- 日志与进度记录都写在 `.git/ma-sync/` 下,不落在数据家的可见部分。

### D11:建仓

1. `POST https://api.cnb.cool/zhuhaichenjin/-/repos`,请求头 `Authorization: Bearer <令牌>`,请求体 `{"name": "<仓库名>", "description": "漫影工作室·道劫项目数据家的 git 备份(只进不退)", "visibility": "private"}`。预期 HTTP 201。
2. 若返回「令牌权限不足」(现有令牌没有 `group-resource:rw`):工具打印让用户在网页建仓的步骤后退出 1 —— 登录 cnb.cool → 右上角「+」→ 创建仓库 → 所属组织选 `zhuhaichenjin` → 填仓库名 → 可见性选**私有** → 不要勾选初始化 README / .gitignore → 创建。
3. 不论谁建的仓,都执行第 4 步。
4. `GET https://api.cnb.cool/user/repos?search=<仓库名>&page_size=50`,找到 `path == "zhuhaichenjin/<仓库名>"` 且 `visibility_level == "Private"` 才继续。
5. 对可分支的失败,工具在输出里打固定标记行,供工作流分支:`MA-SYNC: remote-permission-missing`(令牌没有建仓权限,转用户网页建仓)与 `MA-SYNC: remote-not-private`(仓库不是私有,拒绝)。

## 4. 一次推送的流程与首推分段

### 流程(`push`)

1. 取锁;解析数据家位置;闸门「路径」。
2. 闸门「控制文件」:缺了或被改 → 写回内置全文。
3. 闸门「远端」:地址 + 私有。
4. 算变更集:`git add -A --dry-run` 作用于本次 `--paths`。
5. `git add -A -- <路径规格>`(普通文件;`skip-worktree` 的数据库项不受影响)。
6. 数据库处理(D5)。
7. 闸门「密钥」:扫暂存区里新增或变化的文本内容。
8. 闸门「提交自洽」(D7)。本次路径不含 `store/studio-workflow` 时,核对的是索引里已有的那一份,同样必须自洽。
9. 无变化 → 报「无变化」,退出 0。有变化 → `git commit -m "backup: <时间> <说明> — N 件, X MB"`。
10. 推送前重核「路径」「远端」;`git push origin main`(LFS 钩子先传大文件)。
11. 核验:`git ls-remote origin refs/heads/main` == `git rev-parse HEAD`;`git lfs push --dry-run origin main` 输出为空。不符 → 报「核验不符」,退出 1,不自动反复重推。
12. 写进度记录;报告 `.git` 体积。

`verify` 子命令单独可跑,逐项打印并给总结论:

| 项 | 怎么量 | 通过标准 |
|---|---|---|
| 推送到位 | `git ls-remote origin refs/heads/main` 对 `git rev-parse HEAD` | 相同 |
| 无待传大文件 | `git lfs push --dry-run origin main` | 输出为空 |
| 大文件完好 | `git lfs ls-files -l` 每行的 oid 对本地文件的 SHA-256;缺省抽 30 个并必含最大的,`--full` 全量 | 全部相同 |
| 数据库完好 | 每个数据库路径的指针 oid → `.git/lfs/objects/` 里那个对象 → `PRAGMA quick_check` | `ok` |
| 远端私有 | `GET /user/repos?search=<名>` | `visibility_level == "Private"` |
| 工作区干净 | `git status --porcelain` | 空(应用期间写过的话逐条列出) |
| 体积 | `du -sk .git/objects` 与 `.git/lfs/objects` | 报数字;任一 ≥ 80 GiB 给提醒 |

### 首推分段(每段 = 一次 `push --paths`,自成一次提交)

| 段 | 路径规格 | 约体积 | 目的 |
|---|---|---:|---|
| 1 | `store/studio-workflow` `store/*.json` `store/_store-layout-v1.json` `store/extraction` `store/image-studio` `README.md` `image-studio.json` `数据来源记录.md` `孤儿分片清单与说明-1127.md` `continuity-bibles` | 0.6 GB | **最重要的存盘与文字最先**;`continuity-bibles` 里的小图兼作 LFS 探针,实测 cnb 上 LFS 是否可用与上传速度 |
| 2 | `novel` 但排除 `novel/source-memory/generations` | 0.2 GB | 小说正文、剧本 |
| 3 | `three-artifacts` `scripts` `skills` `TTS` `exports` `hyperframes` `music` `novel/source-memory/generations` | 1.1 GB | 工装、小媒体、剩余数据库(`backups/` 已按裁定不入库) |
| 4 | `store/assets` | 9.1 GB | 资产库 |
| 5 | `workflow-images` `store/media` | 0.8 GB | 分镜图与生成图 |
| 6 | `remotion` `video-use` | ~0.2 GB | 只剩音频与非视频文件(视频已按裁定不入库) |
| 收尾 | 不带 `--paths` | 极小 | 兜住漏网的文件;之后 `git status --porcelain` 应为空 |

第 1 段推完必须先看三件事,再决定继续:LFS 对象是否传上去了、`--dry-run` 是否为空、按实测速度估计剩余时间并报告用户。任何一段失败,只重跑那一段。

## 5. 状态与转移

| 当前态 | 事件 | 守卫 | 次态 | 动作 |
|---|---|---|---|---|
| 未初始化 | `init` 成功 | 数据家存在且不是 git 仓 | 就绪 | 写 `.git`、两个控制文件、本地配置 |
| 任意 | 开始运行 | 无 | 检查中 | 取锁;解析位置 |
| 检查中 | 当前目录 ≠ 登记的正规路径 | 无 | 已拦截·路径(退出 1) | 什么都不写 |
| 检查中 | 控制文件缺失或被改 | 无 | 检查中(已恢复) | 写回内置全文 |
| 检查中 | 远端地址不符,或可见性不是私有 | 无 | 已拦截·远端(退出 1) | 不暂存、不推送 |
| 检查中 | 没有变化 | 无 | 已核验·无变化(退出 0) | 报体积 |
| 检查中 | 有变化 | 数据库一致副本已取得 | 已暂存 | 普通文件入库后处理数据库 |
| 已暂存 | 密钥命中 | 无 | 已拦截·密钥(退出 1) | 报文件、行号、变量名 |
| 已暂存 | 暂存清单 ≠ 暂存分片 | 重核 ≤ 5 次 | 已拦截·存盘(退出 1) 或 已提交未推 | 重新暂存重核 |
| 已提交未推 | 开始推送 | 路径、远端重核 | 推送中 | — |
| 推送中 | 成功 | 远端指针 = 本地提交,且无待传大文件 | 已核验 | 写进度记录 |
| 推送中 | 失败 | 无 | 已提交未推 | 提交留在本地,重跑即续 |
| 已核验 | — | — | 就绪 | 释放锁 |
| 核验不符 | — | 无 | 已提交未推(人工看过后重跑) | 不自动反复重推 |

- **部分成功是显式状态**:每段的结果写进 `.git/ma-sync/progress.json`(段名、提交号、成 / 未成)。
- **无死路**:每个「已拦截」都有出口(消除原因后重跑);「已提交未推」永远可续。
- **危险转移的守卫**:凡是推送,必过路径与远端两道;凡是暂存内容,必过密钥与提交自洽。

## 6. 与应用的相互影响

| 场景 | 影响 | 处置 |
|---|---|---|
| 工件清单扫描 | `.git/` 被跳过;`.gitignore`、`.gitattributes` 以「其他文件」进清单 | 已知现象,推送后看一眼并记录 |
| 项目搬迁 / 复制项目 | 整目录照搬,连 `.git`(约 12 GB)与里面的明文令牌 | 不改应用;路径闸门保证副本推不了 |
| 清孤儿 | 只管 `store/studio-workflow/` | 不涉及 |
| 根目录 README | 应用自管 | 不动;它在仓库里会随应用模板变化,正常 |
| 应用边写边提交 | 单次提交可能是混合时点 | 提交自洽门 |

## 7. 恢复怎么做

恢复只在**另一个目录**里克隆,不在数据家里做任何回写:

```bash
git clone https://cnb.cool/zhuhaichenjin/<仓库名> <目标目录>     # 用户名 cnb,密码 = 访问令牌
cd <目标目录> && git lfs pull                                      # 全量取回;或 --include="<路径规格>" 只取一部分
git log --oneline                                                  # 找到要回到的提交
```

要把某次提交的内容放回数据家:由人(或在应用退出窗口内的会话)按在用存盘指南的受控导入流程挑文件拷回,不在数据家里执行检出。

## 8. 回退与收尾

- 整件事的回退:删掉数据家根下的 `.git/`、`.gitignore`、`.gitattributes` 三项,远端仓库由用户在网页上删除。数据文件自始至终没动过。
- 副本演练用的副本,演练完由带路径断言的清理步骤删除(不用 `rm -rf`)。
- 收尾:`IP/MA/数据来源记录.md` 追加一条记录(时间、远端地址、首推提交号、入库文件数、体积);在用存盘指南新增一节「数据家的 git 仓库」。

## 9. 没选的做法

| 做法 | 没选的原因 |
|---|---|
| 整库纯 git、不用 LFS | 首推是一个 16 GB 的整包,断了全部重来;留作 LFS 在 cnb 走不通时的退路 |
| `.git` 放数据家外面 | 搬迁 / 复制后仓库与数据脱节;恢复时规则不随行 |
| 只传文字 | 资产图、成片没有异地副本,不满足用户原话 |
| 数据库直接 `git add` | 应用正在写时可能拿到半截库 |
| 用「先读文件再比两次哈希」判数据库空闲 | 经验规则;备份接口是官方做法且已实测够用 |
| 定时自动推送 | 用户没要求;要加 launchd(全局配置),另行同意 |
