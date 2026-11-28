# 最小探针记录(2026-11-28)

> 铁律 0:命令与行为先实测再写进方案。全部在临时目录里做,数据家只读。本文件记录的输出都是实际跑出来的。

## 一、Git LFS 本地行为(临时仓库 + 本地裸仓当替身远端)

环境:`git version 2.54.0`、`git-lfs/3.8.1`。

| 探针 | 实测结果 |
|---|---|
| `git lfs install --local` | 输出 `Updated Git hooks. Git LFS initialized.`;只在仓库本地写了 4 个钩子(post-checkout / post-commit / post-merge / pre-push)与 `filter.lfs.*` 四项;**`~/.gitconfig` 的 SHA-256 前后相同**(不动全局配置) |
| 暂存区里的指针 | `git show :a.bin` 输出三行:`version https://git-lfs.github.com/spec/v1` / `oid sha256:<64 位十六进制>` / `size <字节数>`;oid 与本地文件的 SHA-256 相同 |
| `git lfs ls-files -l` | 每行 `<oid> * <路径>`(`*` 表示工作区文件与指针一致) |
| `git lfs push --dry-run origin main`(推送前) | 每个待传对象一行:`push <oid> => <路径>` |
| `git push origin main` | 钩子先传 LFS 对象(`Uploading LFS objects: 100% (2/2)`),再推提交 |
| `git lfs push --dry-run origin main`(推送后) | **输出为空** |
| 本地 `file://` 远端 | LFS 对象确实落进了裸仓的 `lfs/objects/` → 副本演练可以把 LFS 全链路在本地走通 |

待 cnb 实测(首推第一段验证):758 MB 单文件能否上传、上传速度、`--dry-run` 在 cnb 上的输出是否同样为空。

## 二、SQLite 备份接口(临时库 + 5 个真实库只读)

5 个真实库的 `PRAGMA journal_mode` 都是 **`delete`(普通回滚日志模式,不是 WAL)**,所以它们不会产生 `-wal` / `-shm`,只会在写入的一瞬间出现 `-journal`。

| 探针 | 实测结果 |
|---|---|
| 以只读方式(`file:…?mode=ro`)打开并做备份,数据家目录里有没有多出文件 | **没有**(`assets.db` 0.1 s、758 MB 的 `index.sqlite` 2.7 s,前后目录清单相同) |
| 备份副本与磁盘原文件是否逐字节相同 | **不同**(5 个真实库都不同)。同一个空闲库连续备份两次,两份副本彼此相同(合成库实测)→ 字节是稳定的,库不变就不会在历史里堆新版本 |
| 源库被别的连接锁住时 | Python 的 `Connection.backup()` **会无限重试**(我的探针因此卡住过一次,已结束该探针进程)。加 `progress` 回调按时间上限抛异常后,**3.2 s 准时中止** |
| 锁释放后再备份 | `quick_check = ok`,行数正确(3001) |
| 库里有没有密钥 | 5 个库逐表逐格查过:没有密钥类字段(唯一命中 `search_tokens` 是全文检索分词列),没有密钥形状的内容 |

由实测定下的做法(见 design D5):数据库一律用备份接口取一致副本入库,备份加 30 s 上限;因为副本与工作区文件字节不同,这 5 条索引项打 `skip-worktree` 标记,让 `git status` 不报「已修改」。

## 三、换行转换(会改变入库字节)

全局 `~/.gitconfig` 有 `core.autocrlf=input`:入库时把 CRLF 改成 LF。MA 的 55,416 个文本文件里有 **1 个含 CRLF**:`backups/store/ch001-rebuild-1128/win-push/pkg/ch001_push.ps1`(49 处)。照全局配置入库,这个文件在仓库里的字节就和原文件不一样。

由实测定下的做法:`.gitattributes` 第一行 `* -text`(全部文件不做换行转换),仓库本地配置 `core.autocrlf=false`。

## 四、本仓 Python 测试入口

- `apps/package.json:193`:`"test:py": "node ./build/scripts/run-python-tests.mjs"`。
- `apps/build/scripts/run-python-tests.mjs`:`--domain build_scripts` 用的是**显式文件清单** `BUILD_SCRIPT_TEST_FILES`(第 24–36 行),清单外的测试文件不会被跑到;第 46 行有各域耗时基线(`build_scripts: 2.25`)。
- 既有脚本测试的写法(`apps/build/scripts/test_campaign_closeout_audit.py` 开头):pytest;`SCRIPT = Path(__file__).parent / "<脚本名>"`,`sys.path.insert(0, str(SCRIPT.parent))` 后 `import <脚本名>`。
- 单跑一个文件:`cd apps && python3 -m pytest build/scripts/test_<名>.py -q`;跑整域:`cd apps && npm run test:py -- --domain build_scripts`。

## 五、存盘清单的读法(复用既有守卫)

`apps/build/scripts/store_snapshot_guard.py`:

- `is_live_shard(name)`(第 57–61 行):参与核对的分片 = 以 `.json` 结尾、不是 `manifest.json`、名字里不含 `.bak` / `.tmp`。
- `scan(base)`(第 85–94 行):清单里的 `manifest["shards"]` 是登记分片的相对路径列表(正斜杠);盘上分片 = 递归找 `**/*.json` 再按 `is_live_shard` 过滤。
- 退出码约定:0 一致 / 1 不一致或有丢失 / 3 环境错。

新工具直接 `import store_snapshot_guard` 复用 `is_live_shard`,不另写一套。

## 六、`store/` 顶层(定分段用)

| 项 | 体积 |
|---|---:|
| `assets/`(含 `assets.db` 19 MB 与 `files/` 8.82 GB) | 9,071.5 MB |
| `studio-workflow/` | 483.4 MB |
| `media/` | 268.2 MB |
| `extraction/` | 7.1 MB |
| `image-studio/` | 极小 |
| 根层 JSON:`_store-layout-v1.json`、`characters.json`、`director.json`、`editing.json`、`media.json`、`overview.json`、`props.json`、`props.json.bak-guiyuan-1126`、`scenes.json`、`sclass.json`、`self-media.json`、`tts.json` | 共约 3 MB |
| `.DS_Store` | 不入库 |
