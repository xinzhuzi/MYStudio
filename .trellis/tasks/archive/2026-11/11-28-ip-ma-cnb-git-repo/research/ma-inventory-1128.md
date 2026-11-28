# IP/MA 数据家盘点(2026-11-28 只读实测)

> 时点证据,核账日 2026-11-28 约 10:10–10:30。全部只读扫描,未写入数据家。
> 扫描方式:`os.walk` + `lstat`(不跟随链接);密钥扫描只记录「文件、行号、变量名、值长度与形状」,从不记录值本身。

## 一、总量

- 路径:`/Users/zhengbingjin/Project/IP/MA/`,**不是 git 仓**(`git rev-parse` 报 not a git repository;向下 3 层内无 `.git`)。
- 16.13 GB,68,690 个文件,26,168 个目录,**0 个符号链接**。
- 应用当时在运行(`ps` 可见 `/Applications/漫影工作室.app/Contents/MacOS/漫影工作室` 与 `image_gen.main --port 17595`),数据家在被持续写入(例:根目录 `README.md` 两次查看间体积由 3,732 变为 3,767 字节,是应用自己写的)。
- 磁盘:Mac 数据卷剩 221 GiB / 926 GiB;外接盘 `郑冰津`(ExFAT)剩 412 GiB / 447 GiB。

## 二、按顶层目录

| 顶层 | 体积 | 文件数 | 性质(据根目录 README) |
|---|---:|---:|---|
| `store/` | 9.60 GB | 27,041 | 应用状态 + 资产库 |
| ├ `store/assets/files` | 8.82 GB | 15,194 | 资产文件库(创作内容,应用不可重建) |
| ├ `store/studio-workflow/chapters` | 0.46 GB | 11,635 | **应用在用存盘**(只读对待) |
| └ `store/media/ai-image` | 0.26 GB | 127 | 媒体 |
| `video-use/` | 1.99 GB | 1,905 | video-use 插件工作区(chapter-001 占 1.87 GB / 1,769 件) |
| `remotion/` | 1.66 GB | 333 | Remotion 插件工作区(`outputs/` 占 1.54 GB / 47 件,成片) |
| `novel/` | 1.16 GB | 12,212 | 正文 `chapters/` 4,125 件、剧本 `drama/` 4,126 件、`source-memory/` 0.97 GB / 18 件 |
| `workflow-images/` | 0.58 GB | 427 | 分镜图/资产图 |
| `backups/` | 0.51 GB | 11,509 | 项目备份统一目录(含 1128 首章恢复源) |
| `three-artifacts/` | 0.33 GB | 14,696 | 量产工装与各卷工位(含 `tools/`) |
| `continuity-bibles/` | 0.11 GB | 179 | 视觉连续性圣经 |
| `music/` | 0.07 GB | 8 | 片头/片尾曲 |
| `TTS/` | 0.06 GB | 250 | 含 `runtime/tts.sqlite` |
| `exports/` | 0.06 GB | 19 | 导出 |
| `skills/`、`hyperframes/`、`scripts/` | < 0.01 GB | 41 / 54 / 14 | 技能资料、HyperFrames 工件、项目侧维护脚本 |
| 根目录文件 | < 0.01 GB | 5 | 见第五节 |

## 三、按类型与体积分布

| 类型 | 体积 | 件数 | 归类 |
|---|---:|---:|---|
| `.png` | 9.36 GB | 8,409 | 二进制 |
| `.mp4` | 3.38 GB | 633 | 二进制 |
| `.json` | 1.21 GB | 40,317 | 文本 |
| `.sqlite` | 0.74 GB | 4 | 二进制(数据库) |
| `.wav` | 0.68 GB | 1,001 | 二进制 |
| `.md` | 0.33 GB | 17,862 | 文本 |
| `.jpg` | 0.13 GB | 74 | 二进制 |
| `.jsonl` | 0.11 GB | 4 | 文本 |
| `.tar` | 0.10 GB | 1 | 二进制 |
| `.db` | 0.02 GB | 1 | 二进制(数据库) |
| `.flac` `.mp3` `.ogg` | < 0.02 GB | 5 / 129 / 5 | 二进制 |
| 其余(`.py` `.ps1` `.sh` `.srt` `.txt` `.tsv` `.log` `.pyc` 及各类 `.bak-*`) | < 0.02 GB | 约 300 | 文本/缓存 |

合计:二进制约 14.4 GB,文本约 1.7 GB。

体积分档:100 MB–1 GB 共 10 件(2.52 GB);5–50 MB 175 件(2.29 GB);1–5 MB 2,990 件(7.78 GB);100 KB–1 MB 7,279 件(2.32 GB);< 100 KB 58,236 件(1.24 GB);**没有 ≥ 1 GB 的单文件**。

最大的 10 个文件:

| 体积 | 文件 |
|---:|---|
| 757.8 MB | `novel/source-memory/generations/830dc5be8e23-e4ee9bf18c34/index.sqlite` |
| 348.0 MB | `remotion/outputs/chapters/chapter-001/current.bgm5-1030.mp4` |
| 321.2 MB | `remotion/outputs/chapters/chapter-001/current.mp4` |
| 299.4 MB | `remotion/outputs/chapters/chapter-002/current.mp4` |
| 173.3 MB | `remotion/outputs/chapters/chapter-001/current.w1-backup-1030.mp4` |
| 173.0 MB | `remotion/outputs/chapters/chapter-001/h3_edition_v6.mp4` |
| 171.8 MB | `remotion/outputs/chapters/chapter-001/h3_edition_v7.mp4` |
| 116.7 MB | `novel/source-memory/generations/830dc5be8e23-e4ee9bf18c34/records.jsonl` |
| 112.3 MB | `novel/source-memory/staging/830dc5be8e23/plan.json` |
| 103.7 MB | `backups/store/novel-events-20261127-102423/novel-chapters-before.tar` |

## 四、数据库文件(共 5 个)

| 体积 | 最后修改 | 文件 |
|---:|---|---|
| 19,099,648 | 11-27 12:10 | `store/assets/assets.db`(资产库元数据) |
| 794,644,480 | 10-15 00:28 | `novel/source-memory/generations/830dc5be8e23-e4ee9bf18c34/index.sqlite` |
| 516,096 | 08-18 21:42 | `novel/source-memory/index.sqlite` |
| 401,408 | 08-19 10:47 | `novel/source-memory/generations/344ff5fcda46-1461ebd8d567/index.sqlite` |
| 360,448 | 10-30 08:20 | `TTS/runtime/tts.sqlite` |

核查时刻(应用在运行):5 个库**都没有被任何进程打开**(`lsof` 为空),旁边**没有** `-wal` / `-shm` / `-journal` 文件。应用是按需短时打开它们,所以推送时刻的状态需要现查。

补充(同日探针,详见 `probes-1128.md` §二):5 个库的日志模式都是 `delete`(不是 WAL);逐表逐格查过,没有密钥类字段,也没有密钥形状的内容;全部 `quick_check = ok`。SQLite 备份接口取出的副本与磁盘原文件不逐字节相同,所以数据库在方案里单独处理(design D5)。

## 五、根目录文件与杂项

- `README.md` —— **应用自管**(缺失或被改会自动用内置模板覆盖,`apps/frontend/electron/storage/studio-workflow-store-io.ts:211`),不得手改。
- `image-studio.json` —— 应用「图像工作台」画布状态,内含大量成人向提示词原文 → **隐私内容,仓库必须私有**。
- `数据来源记录.md`、`孤儿分片清单与说明-1127.md` —— 项目根下的人读记录。
- `.DS_Store` 共 27 个(198,764 字节);其他点文件仅 2 个:`TTS/runtime/.deps-hash`(依赖哈希)、`store/extraction/.probe-move`。
- 没有 `.env` 类文件,没有 `.tmp` / `.lock` / `.part` / `.swp` 类临时文件,`__pycache__` 有 6 个 `.pyc`。

## 六、路径名检查(9.4 万个名字)

- 含 `: ? * < > | " \` 或控制字符的名字:**0 个**;以空格或点结尾:**0 个**。
- 超过 240 字节的路径:**3 条**,都是 `store/assets/files/audio/` 下文件名很长的中文 `.mp3`。
- 中文名 27,668 个,全部是 NFC 规范形式(没有分解形式)。

## 七、密钥扫描(三轮,结论以第三轮为准)

**第一轮(漏报)**:正则只认 `api_key / token / password / secret` 这类带前缀的键名,58,400 个文本文件零命中。复核时发现漏了 `KEY='…'` 这种不带前缀的变量名。

**第二轮(过宽)**:放宽后 4,519 条候选 / 2,180 个文件,全是噪声。

**第三轮(规则收紧,结论)**:58,403 个文本文件(> 40 MB 的 2 个未扫:`novel/source-memory/staging/830dc5be8e23/plan.json`、`…/generations/830dc5be8e23-e4ee9bf18c34/records.jsonl`)。

- **真实密钥 1 处**:`three-artifacts/tools/probe_private4.sh:3` —— `KEY='<49 字符>'`,形状是智谱平台密钥,第 6 行以 `x-api-key` 头发给 `open.bigmodel.cn`。**不得入库。**
- 误报 5 处(都是普通标识符):`three-artifacts/tools/drive.py:53-55` 与 `three-artifacts/vol4_batch/drive4.py:47-49` 的 `"key"` 是业务域键名;`TTS/runtime/.deps-hash` 的 32 位十六进制是依赖哈希。
- 本机两个 cnb 令牌的值都不在数据家任何文件里。
- 候选清单落盘:`research/secret-scan-candidates-1128.tsv`(只有文件、行号、名字、长度、形状)。

待补:两个超 40 MB 的 JSON 文件尚未做密钥扫描(执行期补扫)。

## 八、对方案的直接输入

1. 不入库清单(按事实推出):`.DS_Store`、`__pycache__/` 与 `*.pyc`、数据库临时文件(`*-wal` / `*-shm` / `*-journal`)、`three-artifacts/tools/probe_private4.sh`。
2. 其余整库入库,包括 `backups/`(1128 恢复源)与 `three-artifacts/`(量产工装)。
3. 二进制约 14.4 GB,最大单文件 758 MB。
4. 5 个数据库需要「一致副本」处理(见 design)。
5. 数据家内有隐私与成人向内容 → 远端必须私有。
