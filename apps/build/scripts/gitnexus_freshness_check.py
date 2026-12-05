#!/usr/bin/env python3
"""GitNexus 索引新鲜度与完整性检查器(0928 立;1123 改口径;1124 按内容判断并改刷新方式;1127 meta 读点跟 store.json 指针走)。

1127 补记:rc.96 起索引库存 ~/.gitnexus/stores/<key>/checkouts/(store.json 的
checkoutSlot 指过去),项目内 .gitnexus/{meta.json,lbug} 停更成旧世代死物——
meta 读点改为先解析 store.json 指针、指针不可用回退项目内(旧架构兼容);
完整性 COUNT 查询走 gitnexus cypher -r 经注册表,本就到全局库,不动。

背景(为什么需要这个门):0928 勘案发现索引落后 HEAD 16 提交期间,AGENTS.md 强制的
impact()/detect_changes() 门禁对最新代码全部失明(新函数 resolve_bridge_token 查无此人)——不查不知道。

1123 勘正:旧口径把「增量 analyze 静默 exit 1 + 中断标记」归因为多会话并发墙,并建议
「重跑直至标记清除」。实测推翻:根因是 gitnexus 1.6.6 在增量写入段的原生崩溃,重跑只会再崩。
同日升级到 1.6.12,当时据「退出码 0、无崩溃」判断增量刷新安全——这个判断是错的。

1204/1205 更正(现行):慢的根源是索引里的语义向量(约 64 万条)。带着它,增量(逐行维护已有的向量索引)
1202–1204 多次实测 40–114 分钟未完,全量重建 12-04 实测 38 分钟未完;去掉后全量重建 54 秒。向量是工具的
可选项(默认关闭,另有 5 万节点的官方安全上限,`--embeddings 0` 解除的正是它;本仓约 12.6 万节点,按官方
默认本就不生成向量)。所以 12-05 起
本仓索引不带语义向量,日常刷新只有下面一条增量命令;但它只在「当前安装的工具在实测清单里」时才给
(VERIFIED_INCREMENTAL_VERSIONS——这道闸回答的是「增量写不写坏库」,1124 立;1205 精简时误撤过半天,同日恢复:
它防的是写坏库,与刷新快慢无关)。已知有问题的版本另记在 KNOWN_BAD_VERSIONS,命中时任何刷新命令都不给。
另:「过期」检查 1204 起不再挂提交钩子(每次提交都提示刷新,是刷新过频的来源之一);1205 起本机提交钩子改挂
只查真问题的 --health(用户令「每次提交自动检查索引」,见下)。「过期」也不等于「要刷新」,何时才刷新见 AGENTS.md「GitNexus 索引刷新更正」。

1124 经过(当时的几条口径,属历史记录;其中增量版本清单 1205 曾误撤,见上):
  * 00:41 在 gitnexus 1.6.12 上跑增量,索引被写坏:索引范围内无并发写入、被收文件全部是合法 UTF-8,
    File 表 6,648 行里 5,879 行的 id 与 filePath 变成空串,Const 表 4,661 行、Method 表 3,757 行同样,
    Function 表正文出现非法字符,全文索引两张表没建成。上游 #3421、#3958 是同一类问题。
    「新进程试开库退出码 0」只说明库能打开,不代表内容完好——所以有了下面的完整性检查。
  * 「过期」改按内容判断,不再只比提交号。索引收录的是磁盘上的文件,索引器在 meta.json 里
    记了每个被收录文件的内容哈希(SHA-256)。本机同时有二十来个会话在提交,只比提交号的话
    重建一结束就「落后」,而一次重建要 10–35 分钟,永远追不上;提交号落后但被收录的文件内容
    都没变,索引就是最新的。
  * 增量刷新只在「实测完好」的版本上用,版本逐个登记在 VERIFIED_INCREMENTAL_VERSIONS,不看版本号大小
    (预发布版之间代码差异可能很大)。2026-11-24 对 1.6.13-rc.96(数据库组件 0.21.1)实测完好:隔离副本
    五轮(改 1 / 增 2 删 3 / 改 39 增 10 删 20 / 空增量 / 带原子开关改 1)与真仓库一轮,每轮之后各表
    编号为空的行都是 0、全文索引无失败、语义向量不丢。证据只有六轮,所以:每次刷新之后都跑一遍
    --strict;检查报损坏时全量重建。
  * 没登记的版本:1.6.12 的增量会把索引写坏;1.6.6 的增量原生崩溃;1.6.13-rc.252(数据库组件 0.22.0,
    2026-11-24 04:50 由另一会话装到本机)的全量重建在本机死锁——两个仓库各复现一次,进程停在建库之后
    CPU 归零、不再结束,其增量刷新因此未能验证。要放行一个新版本:先在隔离副本里实测,通过后登记。
  * 本脚本会同时核对「建索引的工具」与「当前安装的工具」,两者都在清单里才提示增量。只看前者不够:
    工具被换掉之后,真正去写索引的是当前安装的那个。

检查(全部只读):
  1. 内容比对:meta.fileHashes 里的每个文件,逐个重算 SHA-256;文件没了算「删」,内容不同算「改」;
     索引之后新出现、应当被收录的文件算「新增」。
  2. 完整性(两次只读 COUNT 查询,约 1 秒):apps/ 下的文件节点数不应少于 git 跟踪的源码文件数;
     不应有 id 或路径为空的 File 行(1.6.12 写坏事故的直接特征)。查不了时明确报「完整性无法判断」,
     正常时把两个读数印出来(1205 改:此前两种情况都静默)。
  3. 中文切分设置是否一致:索引是用 GITNEXUS_FTS_CJK_SEGMENTATION=bigram 建的,刷新它的进程
     也必须带同一个设置,否则工具会先做一次全量重建把模式翻回去(11-24 实测 23 分钟)。
  4. 当前安装的工具版本(1124 立;1205 误撤半天后恢复):不在实测清单里(没实测过、读不出版本号、已知有问题)
     就不给任何刷新命令,只警告——先把工具换回清单里的版本。
  5. incrementalInProgress 标记:上次 analyze 没有收尾。
  6. lbug.wal 残留:提示性报告,非独立判据。
  7. 向量任务检查点(1205 加):元数据里有 embeddingCheckpoint 就报出来——下一次不带 --force /
     --drop-embeddings 的普通刷新会自动接着生成向量,刷新会回到几十分钟;严格模式下 exit 1。
  8. 索引里出现向量(1205 加):本仓索引不带向量,带着它时改动面大的刷新要把全部向量回填(约 12 分钟;
     再带 --embeddings 补向量是几十分钟起),报出来并给清掉的全量命令,严格模式下 exit 1。
  9. 建索引的工具与当前安装的不一致(1205 加):提示下一次刷新会自动做一次全量迁移(约 77 秒)。

用法:
  python3 apps/build/scripts/gitnexus_freshness_check.py
      警告模式(默认):只打印,恒 exit 0。「过期」检查 1204 起不再挂提交钩子(每次提交都提示刷新,是刷新过频的来源之一);
  python3 apps/build/scripts/gitnexus_freshness_check.py --strict
      严格模式:内容过期/索引损坏/设置不一致/中断/无索引/挂着向量任务检查点时 exit 1。
      exit 1 只说明「已变的文件不在索引里」,不等于要刷新——何时才刷新、用哪条命令见 AGENTS.md
      「GitNexus 索引刷新更正」。
  python3 apps/build/scripts/gitnexus_freshness_check.py --health
      提交钩子用的「只查真问题」模式(1205 立,用户令「每次提交自动检查索引」;由本机 .husky/pre-commit 调用):不看
      「过期」,只看四件必须修的事——索引里被塞回语义向量、挂着中断的向量任务、中文切分被翻掉、索引被写坏。
      有其中之一 exit 3(钩子据此拦下提交,并印出修复命令);没问题或只提醒 exit 0(工具版本有问题、完整性查不了、
      上次刷新没收尾都只提醒,不拦——拦了会让全机会话一起卡住);有刷新进程在跑时索引处于过渡状态,同样不拦。
      没建索引的仓库直接跳过。检查器自己出错时退出码不是 3,钩子照常放行:检查器坏了不能把全机提交卡死。

刷新命令(12-05 定稿;两条,各管一件事;全文见 AGENTS.md「GitNexus 索引刷新更正」):
  GITNEXUS_FTS_CJK_SEGMENTATION=bigram node .gitnexus/run.cjs analyze --index-only
      日常更新:增量,只处理改动/新增/删除的文件及其引用者,不重做全库。gitnexus 1.6.13-rc.260 隔离实测:
      无改动 1–27 秒;改 1 件 48 秒;增 2 删 3 50 秒;改动面达到全库约 5% 时工具自动改成整库重写
      (wipe + bulk COPY),不带向量 78 秒。所以日常刷新最坏也在 1 分半以内。
  GITNEXUS_FTS_CJK_SEGMENTATION=bigram node .gitnexus/run.cjs analyze --force --drop-embeddings --index-only
      全量重建,只用于修复(索引损坏、中文切分不对、挂着向量任务检查点、索引里又出现了向量):约 77–90 秒。
  不要带 --embeddings(任何值):本仓索引不带语义向量。带着它,小改动的增量 76 秒,可一旦改动面达到
  全库约 5% 触发整库重写,就要把全部向量回填(约 12 分钟;1205 实测整库重写含回填 704 秒)——1202–1204
  那几次 40–114 分钟就是这么来的(当时库里攒了约 64 万条,干净的一套约 11 万行,64 万应是历次增量攒下的
  陈旧条目,推断)。带 --embeddings 0 补向量更慢:1205 隔离副本两轮,一轮 921 秒后中断(rc=1,成因未查清),
  一轮跑到 12 分钟、应做的单元只完成 26%(按速度推算全程约 56 分钟),已手动停掉。仓库根的
  .gitnexusrc 已把 indexOnly/skipSkills/skipAgentsMd 设为默认:不带这些参数也不会重写说明与技能文件。
"""

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys

BIGRAM_ENV = "GITNEXUS_FTS_CJK_SEGMENTATION=bigram"
# 日常更新:增量,不重做全库(rc.260 隔离实测:无改动 1–27 秒,改 1 件 48 秒,增删文件 50 秒,
# 触发整库重写 78 秒)。口径全文在 AGENTS.md「GitNexus 索引刷新更正」。
INCR_CMD = f"{BIGRAM_ENV} node .gitnexus/run.cjs analyze --index-only"
# 全量重建:只用于修复——索引损坏、中文切分不对、挂着向量任务检查点、索引里又出现了向量。约 77–90 秒。
FULL_CMD = f"{BIGRAM_ENV} node .gitnexus/run.cjs analyze --force --drop-embeddings --index-only"
REFRESH_CMD = INCR_CMD
# 增量刷新只在实测完好的版本上用(1124 立;1205 精简时误撤,同日恢复):当前安装的工具在清单里,才给增量命令;
# 不在清单里的(没实测过,含读不出版本号)只警告、不给任何刷新命令。不看版本号大小——1.6.12 的增量会把库写坏,
# 而官方 npm 的 latest 标签正落在 1.6.12,照常规 `npm i -g gitnexus` 装到的就是它。
VERIFIED_INCREMENTAL_VERSIONS = {
    "1.6.13-rc.96": "1124:隔离副本五轮 + 真仓库一轮,增量后各表空编号 0",
    "1.6.13-rc.260": "1205:隔离副本六轮 + 真仓库三轮(33/53/45 秒),增量后各表空编号 0",
}
# 已知有问题的版本(实测)。当前安装的工具命中时,本脚本不给刷新命令,只给警告:
#   1.6.12 —— 增量刷新会把索引写坏(1124 00:41 本仓实录,见文件头)
#   1.6.6 —— 增量刷新原生崩溃
#   1.6.13-rc.252 —— 全量重建在本机死锁(2026-11-24,两个仓库各复现一次:进程停在建库之后 CPU 归零、不结束)
KNOWN_BAD_VERSIONS = {
    "1.6.12": "增量刷新会把索引写坏(1124 00:41 本仓实录:File 表 6,648 行里 5,879 行编号与路径变空;上游 #3421、#3958)",
    "1.6.6": "增量刷新原生崩溃",
    "1.6.13-rc.252": "全量重建在本机死锁(2026-11-24 两个仓库各复现一次,进程停在建库之后 CPU 归零、不结束)",
}
ENV_NOTE = (f"   刷新进程必须带 {BIGRAM_ENV}:索引是用这个设置建的(中文关键词检索),不带的话工具会先做一次"
            "全量重建把设置翻回去。")


def _indexer_version(meta):
    """建这个索引的工具版本号(原始字符串,如 '1.6.13-rc.252');没有记录时返回空串。"""
    return str((meta.get("runnerIdentity") or {}).get("cliVersion") or "").strip()


def _installed_version():
    """当前安装的 gitnexus 的版本号(真正去执行刷新的就是它);取不到返回空串。"""
    try:
        out = subprocess.run(["gitnexus", "--version"], capture_output=True, text=True, timeout=20).stdout
    except (subprocess.SubprocessError, OSError):
        return ""
    m = re.search(r"(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)", out)
    return m.group(1) if m else ""


MAX_FILE_BYTES = 512 * 1024  # 索引器跳过超过 512KB 的文件
# 点开头的目录、vendor、测试夹具等是索引器的默认排除,不参与「新增」判断
EXCLUDED_PARTS = {".git", ".gitnexus", "node_modules", "vendor", "fixtures", "__tests__", "__pycache__",
                  "dist", "out", "output", "release", "coverage", ".vite", "build", "target", ".next"}
SOURCE_EXTS = (".ts", ".tsx", ".py", ".mjs", ".cjs", ".js", ".jsx", ".sh", ".ps1", ".swift", ".rs",
               ".c", ".cpp", ".h", ".hpp", ".java", ".go", ".rb", ".sql", ".json", ".md", ".yaml",
               ".yml", ".toml", ".css", ".scss", ".html", ".txt", ".vue", ".svelte")


def _git(repo_root, *args, stdin=None):
    """跑一次 git,返回 stdout bytes;失败返回 None。"""
    try:
        out = subprocess.run(
            ["git", "-C", repo_root, *args],
            input=stdin, capture_output=True, timeout=60, check=True,
        )
        return out.stdout
    except (subprocess.SubprocessError, OSError):
        return None


def _git_text(repo_root, *args):
    out = _git(repo_root, *args)
    return out.decode("utf-8", "surrogateescape").strip() if out is not None else None


def _file_count(repo_root, where):
    """索引里满足条件的 File 节点数(一次只读 COUNT 查询)。取不到返回 None。

    查询里不要写 < 或 >:命令行入口会把带这两个符号的查询弄坏(多出一层引号)。
    """
    query = f"MATCH (f:File) WHERE {where} RETURN count(f)"
    try:
        proc = subprocess.run(
            ["gitnexus", "cypher", "-r", "MYStudio", query],
            capture_output=True, text=True, timeout=60, cwd=repo_root,
        )
    except (subprocess.SubprocessError, OSError):
        return None
    if proc.returncode != 0:
        return None
    out = proc.stdout
    # 1.6.12 起输出前面有一行标题;真正的 JSON 从 {"markdown" 那段开始
    i = out.find('{\n  "markdown"')
    if i < 0:
        i = out.find("{")
    j = out.rfind("}")
    try:
        cell = json.loads(out[i:j + 1])["markdown"].split("\n")[-1].strip().strip("| ").strip()
        return int(cell)
    except (ValueError, KeyError, IndexError):
        return None


def _indexable(rel):
    """路径是否属于索引器默认会考虑的范围(粗判,只用于「新增」候选)。"""
    parts = rel.split("/")
    if any(p in EXCLUDED_PARTS for p in parts[:-1]):
        # 名为 build 的目录默认被跳过,唯独 apps/build 由仓库根 .gitnexusignore 放开
        if not rel.startswith("apps/build/") or any(p in EXCLUDED_PARTS - {"build"} for p in parts[:-1]):
            return False
    if any(p.startswith(".") for p in parts[:-1]):
        return False
    return rel.lower().endswith(SOURCE_EXTS)


def _content_drift(repo_root, meta, last_commit, head):
    """返回 (改过的文件, 被删的文件, 新出现的文件)。取不到 fileHashes 时返回 None。"""
    hashes = meta.get("fileHashes")
    if not isinstance(hashes, dict) or not hashes:
        return None
    changed, deleted = [], []
    for rel, digest in hashes.items():
        try:
            with open(os.path.join(repo_root, rel), "rb") as f:
                data = f.read()
        except OSError:
            deleted.append(rel)
            continue
        if hashlib.sha256(data).hexdigest() != digest:
            changed.append(rel)
    # 新增:索引之后才出现的文件。两个来源——索引那次提交之后新增的已跟踪文件,和未跟踪、未被忽略的文件
    raw = _git(repo_root, "ls-files", "-z", "--others", "--exclude-standard", "--", "apps", "docs")
    candidates = set(p.decode("utf-8", "surrogateescape") for p in raw.split(b"\0") if p) if raw is not None else set()
    if last_commit and head and last_commit != head:
        raw = _git(repo_root, "diff", "--name-only", "-z", "--diff-filter=A", f"{last_commit}..{head}")
        if raw is not None:
            candidates.update(p.decode("utf-8", "surrogateescape") for p in raw.split(b"\0") if p)
    candidates = sorted(p for p in candidates if p not in hashes and _indexable(p))
    # apps/build/scripts/campaigns 被 .gitignore 忽略、却被索引器按类型收录,上面的「未忽略」取不到它,单独补上
    added = [p for p in candidates
             if os.path.isfile(os.path.join(repo_root, p))
             and os.path.getsize(os.path.join(repo_root, p)) <= MAX_FILE_BYTES]
    return changed, deleted, added


def _resolve_index_dir(repo_root):
    """索引库真身目录:优先 store.json 的 checkoutSlot(全局库架构),回退项目内 .gitnexus(旧架构)。

    1127 勘正:rc.96 把库存放到 ~/.gitnexus/stores/<key>/checkpoints 后,项目内
    .gitnexus/meta.json 停更成死物(本仓库现况=03:07 旧世代 vs 全局 19:30 新世代),
    硬编码读它把 6808 件新库误报成 250 件过期;分析器 436s「成功」写的是全局 checkout。
    完整性 COUNT 查询走 gitnexus cypher -r(经注册表到全局库)本就对;此处只把 meta/WAL
    两个读点对齐同一真身。
    """
    store = os.path.join(repo_root, ".gitnexus", "store.json")
    try:
        with open(store, encoding="utf-8") as f:
            slot = json.load(f).get("checkoutSlot")
        if slot and os.path.isfile(os.path.join(slot, "meta.json")):
            return slot
    except (OSError, ValueError):
        pass
    return os.path.join(repo_root, ".gitnexus")


def main():
    ap = argparse.ArgumentParser(description="GitNexus 索引新鲜度与完整性检查(警告、--strict 拦截或 --health 提交门)")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--strict", action="store_true",
                      help="内容过期/索引损坏/中断/无索引时 exit 1(默认仅警告 exit 0)")
    mode.add_argument("--health", action="store_true",
                      help="提交门模式:只查必须修的问题(向量/中断的向量任务/中文切分/库损坏),有则 exit 3,不查过期")
    ns = ap.parse_args()
    if ns.health:
        sys.exit(health_main())

    repo_root = _git_text(os.getcwd(), "rev-parse", "--show-toplevel")
    if repo_root is None:
        print("⚠️ GitNexus 检查跳过:当前不在 git 仓库内")
        sys.exit(0)

    index_dir = _resolve_index_dir(repo_root)
    meta_path = os.path.join(index_dir, "meta.json")
    if not os.path.isfile(meta_path):
        msg = "⚠️ GitNexus:本仓库未建索引(.gitnexus/meta.json 不存在)"
        print(msg + (f";门禁 impact/detect_changes 不可用 → {REFRESH_CMD}" if ns.strict else ""))
        sys.exit(1 if ns.strict else 0)

    try:
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
    except (json.JSONDecodeError, OSError):
        # meta.json 正在被并发 analyze 写半截也会走到这里——如实报,不猜
        print("⚠️ GitNexus:meta.json 读不出(可能正被 analyze 写入或损坏)→ 稍后重查:" + REFRESH_CMD)
        sys.exit(1 if ns.strict else 0)

    problems = []

    inprog = meta.get("incrementalInProgress")
    if isinstance(inprog, dict) and inprog.get("toWriteCount"):
        problems.append(
            f"存在中断的刷新标记 incrementalInProgress(待写 {inprog.get('toWriteCount')} 文件,上次 analyze 未收尾)"
        )

    head = _git_text(repo_root, "rev-parse", "HEAD")
    last = meta.get("lastCommit", "") or ""
    behind = None  # None = 提交号已对齐或无法判断
    if head and last:
        if head != last:
            behind = _git_text(repo_root, "rev-list", "--count", f"{last}..HEAD")
            if behind is None:
                # lastCommit 不在当前历史(rebase/改写) → 锚点失效,等同过期
                problems.append(f"索引锚点 {last[:12]} 不在当前历史(可能 rebase 过)→ 全量刷新")
    elif head:
        problems.append("meta.json 缺 lastCommit → 视为过期")

    drift = _content_drift(repo_root, meta, last, head) if not problems else None
    samples = []
    if drift is not None:
        changed, deleted, added = drift
        if changed or deleted or added:
            total = len(changed) + len(deleted) + len(added)
            problems.append(
                f"索引建立之后有 {total} 个文件变过(改 {len(changed)} / 删 {len(deleted)} / 新增 {len(added)}),"
                "这些改动不在索引里(按文件查不到或查到旧内容,改前影响分析会漏报)"
            )
            samples = (changed + deleted + added)[:5]

    wal = os.path.join(index_dir, "lbug.wal")
    wal_note = ""
    if os.path.isfile(wal):
        size = os.path.getsize(wal)
        if size > 1024 * 1024:
            wal_note = f"(注:lbug.wal {size // 1024}KB 残留;刷新成功后仍在 = 上次没有正常收尾,见 search-sop)"

    integrity, integrity_ok, integrity_status = _check_index_integrity(repo_root, _tracked_source_count(repo_root))
    emb_note = _embedding_checkpoint_note(meta, index_dir)
    emb = meta.get("stats", {}).get("embeddings", 0)
    indexed = str(meta.get("indexedAt") or "")[:19].replace("T", " ")
    indexer_version = _indexer_version(meta)
    installed_version = _installed_version()
    version_text = indexer_version or "读不出"
    bad_installed = KNOWN_BAD_VERSIONS.get(installed_version, "")
    # 版本闸(1124 立;1205 误撤半天后恢复):当前安装的工具不在实测清单里,也没登记为已知有问题 = 没在本机实测过;
    # 读不出版本号同样算没实测过。
    unverified_installed = (not bad_installed) and installed_version not in VERIFIED_INCREMENTAL_VERSIONS
    # 建索引的工具与当前安装的不一致:下一次刷新会被工具自动改成一次全量迁移(索引结构版本变了),如实提示
    # (这句话只对实测过的工具成立,所以没实测过时不提)
    migration_note = (
        f"   注:索引是 {indexer_version} 建的,当前安装的是 {installed_version}:下一次刷新会自动做一次"
        "全量迁移(不带向量实测 77 秒),之后恢复增量。"
        if indexer_version and installed_version and indexer_version != installed_version
        and not unverified_installed else "")

    # 索引不是用 bigram 建的 → 中文关键词检索不生效。这是索引本身的状态,任何时候都报。
    if meta.get("cjkSegmentation", "none") != "bigram":
        integrity.append(
            "⚠️ GitNexus:索引不是用中文切分(bigram)建的,中文关键词检索会返回 0 条。"
            + (f"带 {BIGRAM_ENV} 做一次全量重建即可开启:{FULL_CMD}" if not bad_installed
               else "需要一次全量重建才能开启,但当前安装的工具版本有已知问题,先看下方警告。")
        )
    if emb:
        # 本仓索引不带向量(1205 定稿):带着它,改动面大的刷新要把全部向量回填,一次约 12 分钟;
        # 再带 --embeddings 0 补向量是几十分钟起(1205 两轮实测:921 秒中断 / 12 分钟只完成 26%)
        integrity.append(
            f"⚠️ GitNexus:索引里有 {emb} 条语义向量——本仓索引不带向量:带着它,改动面大的刷新要把全部向量"
            f"回填(一次约 12 分钟);来源通常是旧命令里的 --embeddings 0。清掉用全量重建(约 77 秒): {FULL_CMD}")

    if problems:
        for p in problems:
            print(f"⚠️ GitNexus: {p}")
        for p in samples:
            print(f"      {p}")
        if any("incrementalInProgress" in p for p in problems):
            # 中断不等于「再跑一次就好」。库能打开也不代表内容完好:2026-11-24 实测
            # 试开库退出码 0,同时 File 表已有 5,879 行被写坏。先看下方完整性结果再决定怎么恢复。
            print("   上次刷新没有收尾。下方若报「编号或路径是空的」或 apps/ 下文件节点过少,索引已被写坏,只能全量重建;"
                  "若完整性正常,再跑一次刷新即可。")
        if bad_installed:
            # 工具本身有已知问题:给出的任何刷新命令都可能把人带进坑里,所以只警告
            print(f"⛔ 当前安装的 gitnexus {installed_version} 有已知问题:{bad_installed}。"
                  "现在不要刷新索引(全量重建与增量都不要跑)。"
                  "先把工具换回实测完好的版本,再按本脚本的提示刷新;"
                  "详见 .claude/knowledge/search-sop.md「GitNexus 索引刷新」。")
        elif unverified_installed:
            # 没在本机实测过的版本:增量会不会写坏库不知道,所以同样不给刷新命令
            print(f"⚠️ GitNexus:当前安装的 gitnexus {installed_version or '(读不出版本号)'} 没有在本机实测过:现在不要刷新索引"
                  "(全量重建与增量都不要跑)。先把工具换回实测过的版本"
                  f"({'、'.join(sorted(VERIFIED_INCREMENTAL_VERSIONS))}),或在隔离副本里实测通过后,把版本号登记进本脚本的"
                  " VERIFIED_INCREMENTAL_VERSIONS;详见 .claude/knowledge/search-sop.md「GitNexus 索引刷新」。")
        elif integrity:
            # 索引坏了、设置不对:只给全量重建
            print(f"   刷新(全量重建,实测 77–90 秒;期间查询不受影响): {FULL_CMD} {wal_note}".rstrip())
        else:
            # 只是过期(1204 降频口径):过期不是刷新理由。要不要刷新见 AGENTS.md「GitNexus 索引刷新更正」。
            print("   过期不等于要刷新:只有「要靠图做判断且目标文件就在上面的已变名单里」或「索引损坏」才刷新,"
                  "其余情形照常用现有索引(UNKNOWN 用文本检索闭环)。口径见 AGENTS.md「GitNexus 索引刷新更正」。")
            if migration_note:
                print(migration_note)
            print(f"   确需刷新时跑这条(增量,只处理改动的文件,不重做全库;实测改 1 件 48 秒,改动面大时工具自动"
                  f"整库重写也只要约 78 秒): {INCR_CMD} {wal_note}".rstrip())
            print("   跑完后再跑一遍本脚本确认完整性(它认得出索引被写坏的特征)。")
        if os.environ.get("GITNEXUS_FTS_CJK_SEGMENTATION", "").strip().lower() != "bigram":
            # 只在索引过期、需要刷新时提一句:检查进程(如提交钩子)本身不需要带这个变量,
            # 每次提交都报就成了噪音;而要拿上面那条命令去刷新时,变量已经在命令里。
            print(ENV_NOTE)
        for note in integrity:
            # 工具本身不可用(有问题/没实测)时,完整性提示里带的那条全量命令也不给——否则上一行的警告自相矛盾
            print(note.replace(FULL_CMD, "(先换回实测过的工具再刷新,见上方警告)")
                  if (bad_installed or unverified_installed) else note)
        if integrity_ok:
            print(f"   完整性正常:{integrity_ok}")
        if emb_note:
            print(emb_note)
        sys.exit(1 if ns.strict else 0)

    if bad_installed:
        print(f"⛔ 当前安装的 gitnexus {installed_version} 有已知问题:{bad_installed}。索引现在可用,但过期后先别刷新,"
              "先把工具换回实测完好的版本;详见 .claude/knowledge/search-sop.md「GitNexus 索引刷新」。")
    elif unverified_installed:
        print(f"⚠️ GitNexus:当前安装的 gitnexus {installed_version or '(读不出版本号)'} 没有在本机实测过:索引现在可用,"
              "但过期后先别刷新——先把工具换回实测过的版本"
              f"({'、'.join(sorted(VERIFIED_INCREMENTAL_VERSIONS))}),或在隔离副本里实测通过后,把版本号登记进本脚本的"
              " VERIFIED_INCREMENTAL_VERSIONS;详见 .claude/knowledge/search-sop.md「GitNexus 索引刷新」。")
    ok_text = f";完整性:{integrity_ok}" if integrity_ok else ""
    if migration_note:
        print(migration_note)
    if behind is not None:
        print(f"✅ GitNexus 索引内容是最新的(提交号落后 {behind} 笔,但被收录的文件在建立索引({indexed}Z)之后没有变过;"
              f"embeddings {emb}{ok_text}){wal_note}")
    else:
        print(f"✅ GitNexus 索引新鲜(HEAD {head[:12] if head else '?'},embeddings {emb},"
              f"建索引的工具 {version_text}{ok_text}){wal_note}")
    for note in integrity:
        print(note)
    if emb_note:
        print(emb_note)
    if integrity or emb_note:
        sys.exit(1 if ns.strict else 0)


def _refresh_pid(index_dir):
    """此刻占着索引锁的刷新进程号(进程还活着才算);没有返回 None。只探进程在不在,不发信号。"""
    try:
        with open(os.path.join(index_dir, "analyze.lock"), encoding="utf-8") as f:
            pid = int(json.load(f).get("pid"))
        os.kill(pid, 0)
    except (OSError, ValueError, TypeError, AttributeError):
        return None
    return pid


def _embedding_checkpoint_note(meta, index_dir):
    """索引里挂着没做完的向量任务时给出提示;没有则返回 None。

    1205 立:向量任务被中断会留下检查点(元数据的 embeddingCheckpoint),之后不带 --force /
    --drop-embeddings 的普通刷新会自动接着生成向量(工具源码 decideEmbeddingResume 的 resume 分支),
    刷新随之回到几十分钟。本仓索引不带语义向量,所以这种检查点一律报出来。
    """
    cp = meta.get("embeddingCheckpoint")
    if not isinstance(cp, dict):
        return None
    state = "没有刷新进程在跑,属中断残留"
    pid = _refresh_pid(index_dir)
    if pid is not None:
        state = f"此刻有刷新进程 {pid} 在跑;它正在生成向量,跑完后用全量命令清掉"
    return (f"⚠️ GitNexus:索引里挂着没做完的向量任务检查点(已处理 {cp.get('nodesProcessed')} / "
            f"{cp.get('totalNodes')} 个节点;{state})。下一次不带 --force / --drop-embeddings 的普通刷新会"
            f"自动接着生成向量,刷新会回到几十分钟;清掉它只用这条: {FULL_CMD}")


def _tracked_source_count(repo_root):
    """git 跟踪的、索引器应当收录的源码文件数(不含点开头目录、vendor、测试夹具)。"""
    out = _git_text(repo_root, "ls-files", "--", "apps")
    if out is None:
        return None
    code_ext = (".ts", ".tsx", ".py", ".mjs", ".cjs", ".js", ".jsx", ".sh", ".ps1")
    n = 0
    for path in out.split("\n"):
        if not path:
            continue
        if path.startswith(".") or "/vendor/" in path or "/fixtures/" in path or "/__tests__/" in path:
            continue
        if path.lower().endswith(code_ext):
            n += 1
    return n


def _check_index_integrity(repo_root, tracked):
    """索引「新鲜」只说明内容对得上,不代表库本身完好。返回 (提示文字列表, 正常时的读数摘要, 状态)。

    状态三种:ok(完好)/ unknown(查询跑不了,不知道)/ damaged(查出了损坏);--health 按它决定拦不拦。
    1204 改:此前「正常」与「查不了」都是静默返回空列表(1204 实测踩到:检查没报损坏,其实是查询
    失败)。现在查不了必须作为提示报出来,正常时把两个读数交给主流程照印——「没报损坏」不再能冒充完好。
    两次真实事故(索引自报新鲜或能正常打开):
      - 2026-11-23:apps/ 下的文件节点只剩 323 个(健康时 6,000 以上),按文件查全是空。
        这里拿「apps/ 下的文件节点数」和 git 跟踪的源码数比:健康时前者不小于后者。
        不能用「文件节点总数」判断:写坏的行也计在总数里,总数并不低。
      - 2026-11-24:增量刷新把 File 表 5,879 行的 id 与 filePath 写成空串。
    """
    notes = []
    apps_indexed = _file_count(repo_root, "f.filePath STARTS WITH 'apps/'")
    broken = _file_count(repo_root, "f.id = '' OR f.filePath = ''")
    if apps_indexed is None or broken is None:
        notes.append(
            "⚠️ GitNexus:完整性无法判断(只读 COUNT 查询失败,索引库可能打不开)。"
            "不要把「没报损坏」当作完好:稍后重查;仍失败按索引损坏处理。"
        )
        notes.append(f"   恢复办法只有全量重建(约 1 分钟;期间查询不受影响): {FULL_CMD}")
        notes.append(ENV_NOTE)
        return notes, "", "unknown"
    if tracked is not None and apps_indexed < tracked:
        notes.append(
            f"⚠️ GitNexus:索引里 apps/ 下的文件节点只有 {apps_indexed} 个,少于 git 跟踪的源码文件 {tracked} 个;"
            "索引不完整(按文件查会是空,改前影响分析会漏报)。"
        )
    if broken:
        notes.append(
            f"⚠️ GitNexus:索引里有 {broken} 个文件节点的编号或路径是空的(正常应为 0),索引已被写坏。"
        )
    if notes:
        notes.append(f"   恢复办法只有全量重建(约 1 分钟;期间查询不受影响): {FULL_CMD}")
        notes.append(ENV_NOTE)
        return notes, "", "damaged"
    compared = f"≥ 跟踪源码 {tracked}" if tracked is not None else "跟踪源码数读不出,未比对"
    return notes, f"apps/ 文件节点 {apps_indexed}({compared}),编号或路径为空 {broken}", "ok"


EXIT_HEALTH_PROBLEM = 3  # --health 专用:索引有必须修的问题(提交钩子据此拦下提交)


def evaluate_health(meta, integrity_status, installed_version, refresh_pid=None):
    """--health 的判定(纯函数,便于拿假数据测)。返回 (problems, warnings):problems 非空 = 该拦下提交。

    只看「必须修」的四件事,不看「过期」:索引里被塞回语义向量 / 挂着中断的向量任务 / 中文切分被翻掉 /
    索引被写坏。工具版本有问题、完整性查不了、上次刷新没收尾,只提醒不拦——它们不耽误提交,拦了会让全机
    会话一起卡住。有刷新进程在跑时索引处于过渡状态,四件事也降为提醒。
    """
    problems, warnings = [], []
    emb = (meta.get("stats") or {}).get("embeddings", 0)
    if emb:
        problems.append(f"索引里有 {emb} 条语义向量——带着它,改动面大的刷新要回填全部向量(一次约 12 分钟);"
                        "来源通常是旧命令里的 --embeddings 0")
    cp = meta.get("embeddingCheckpoint")
    if isinstance(cp, dict):
        problems.append(f"挂着没做完的向量任务检查点(已处理 {cp.get('nodesProcessed')} / {cp.get('totalNodes')} 个节点)"
                        "——下一次普通刷新会自动接着生成向量")
    if meta.get("cjkSegmentation", "none") != "bigram":
        problems.append("索引不是用中文切分(bigram)建的,中文关键词检索会返回 0 条")
    if integrity_status == "damaged":
        problems.append("索引已被写坏(完整性检查没过)")
    elif integrity_status == "unknown" and refresh_pid is None:
        warnings.append("完整性无法判断(只读 COUNT 查询失败,索引库可能打不开)——稍后手动跑一遍 --strict 复查,"
                        "连续多次出现按索引损坏处理")
    bad = KNOWN_BAD_VERSIONS.get(installed_version, "")
    if bad:
        warnings.append(f"当前安装的 gitnexus {installed_version} 有已知问题:{bad}。过期后先别刷新,先把工具换回实测过的版本")
    elif installed_version not in VERIFIED_INCREMENTAL_VERSIONS:
        warnings.append(f"当前安装的 gitnexus {installed_version or '(读不出版本号)'} 没有在本机实测过:过期后先别刷新,"
                        f"先把工具换回实测过的版本({'、'.join(sorted(VERIFIED_INCREMENTAL_VERSIONS))})或实测后登记")
    inprog = meta.get("incrementalInProgress")
    if isinstance(inprog, dict) and inprog.get("toWriteCount"):
        warnings.append(f"上次刷新没有收尾(待写 {inprog.get('toWriteCount')} 文件)——完整性正常的话再跑一次增量即可: {INCR_CMD}")
    if problems and refresh_pid is not None:
        warnings.insert(0, f"此刻有刷新进程 {refresh_pid} 在跑,下面这些可能只是过渡状态,本次不拦;跑完后下一次提交会复查:")
        warnings[1:1] = [f"(过渡){p}" for p in problems]
        problems = []
    return problems, warnings


def health_main():
    """--health:提交钩子用的「只查真问题」模式。返回退出码:0=没问题或只提醒;3=有必须修的问题。

    这个函数里任何一步出错都让它抛出去(退出码 1):钩子只在退出码正好是 3 时拦——检查器自己坏了不能把
    全机提交卡死。
    """
    repo_root = _git_text(os.getcwd(), "rev-parse", "--show-toplevel")
    if repo_root is None:
        return 0
    index_dir = _resolve_index_dir(repo_root)
    meta_path = os.path.join(index_dir, "meta.json")
    if not os.path.isfile(meta_path):
        return 0  # 没建索引的仓库,没有东西要保护
    try:
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
    except (json.JSONDecodeError, OSError):
        # 不在刷新中却读不出 = 可能损坏;但「读不出」不等于「确定坏了」,只提醒、不拦
        if _refresh_pid(index_dir) is None:
            print("⚠️ GitNexus 索引健康检查:meta.json 读不出(此刻没有刷新在跑,可能损坏)。"
                  "手动复查:python3 apps/build/scripts/gitnexus_freshness_check.py --strict")
        return 0
    refresh_pid = _refresh_pid(index_dir)
    if refresh_pid is not None:
        # 刷新在跑:库正处于过渡状态,完整性查询此刻不作数,也不该为它多花时间
        integrity_status = "skipped"
    else:
        _, _, integrity_status = _check_index_integrity(repo_root, _tracked_source_count(repo_root))
    installed_version = _installed_version()
    problems, warnings = evaluate_health(meta, integrity_status, installed_version, refresh_pid)
    for p in problems:
        print(f"⛔ GitNexus 索引健康检查:{p}")
    if problems:
        if installed_version in VERIFIED_INCREMENTAL_VERSIONS:
            print(f"   修复(全量重建,实测约 77 秒;期间查询不受影响): {FULL_CMD}")
        else:
            print("   当前安装的工具版本不可靠,先换回实测过的版本再刷新(见下方提醒)")
    for w in warnings:
        print(f"⚠️ GitNexus 索引健康检查:{w}")
    if not problems and not warnings:
        print("✅ GitNexus 索引健康(无向量、无中断的向量任务、中文切分在、库完好)")
    return EXIT_HEALTH_PROBLEM if problems else 0


if __name__ == "__main__":
    main()
