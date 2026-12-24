"""store_shard_trash_prune.py 的用例(1225):只清应用自建的过期时间戳夹,先归档后删,定计划之后盘上变了的不删。"""
from __future__ import annotations

import contextlib
import io
import importlib.util
import json
import os
import tarfile
import tempfile
import time
import types
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent / "store_shard_trash_prune.py"


def load():
    spec = importlib.util.spec_from_file_location("store_shard_trash_prune_peer", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def tree(path: Path) -> list[str]:
    """夹里全部条目(文件与目录)的相对路径:一件没少、一件没多的凭据。"""
    return sorted(p.relative_to(path).as_posix() + ("/" if p.is_dir() else "") for p in path.rglob("*")) if path.exists() else []


class StoreShardTrashPruneTest(unittest.TestCase):
    def setUp(self):
        self.mod = load()
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name).resolve()
        self.now = time.time()
        self.trash = self.root / "backups" / "store" / "shard-trash"
        self.old_a = self.folder("1795923537278", {"chapters/chapter-1/storyboards-001-a.json": "a"}, 12)
        self.old_b = self.folder("1796000000000", {"core-1.json": "b", "chapters/chapter-2/x.json": "c"}, 8)
        self.fresh = self.folder("1798141940918", {"chapters/chapter-1/y.json": "y"}, 1)
        self.campaign = self.folder("speakerfix5a-20261220", {"z.json": "z"}, 10)
        self.loose = self.trash / "notes.txt"
        self.loose.write_text("n", encoding="utf-8")
        self.before = {folder.name: tree(folder) for folder in (self.old_a, self.old_b, self.fresh, self.campaign)}

    def tearDown(self):
        self._tmp.cleanup()

    def folder(self, name: str, files: dict[str, str], age_days: float) -> Path:
        target = self.trash / name
        for rel, text in files.items():
            (target / rel).parent.mkdir(parents=True, exist_ok=True)
            (target / rel).write_text(text, encoding="utf-8")
        when = self.now - age_days * 86_400
        os.utime(target, (when, when))
        return target

    def run_prune(self, *args: str) -> tuple[int, dict]:
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            code = self.mod.main(["--root", str(self.root), *args])
        return code, json.loads(out.getvalue()) if out.getvalue().strip() else {}

    def run_refused(self, *args: str, root: Path | None = None) -> int:
        """按「应当拒绝」跑:抓 SystemExit,交回它的退出码;标准错误必须说明了是哪一条拒绝。"""
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()) as err:
            with self.assertRaises(SystemExit) as caught:
                self.mod.main(["--root", str(root or self.root), *args])
        self.assertTrue(err.getvalue().strip(), "拒绝必须在标准错误上说明原因")
        return caught.exception.code

    def assert_intact(self, *folders: Path) -> None:
        """一件没删、一件没动:夹在,夹里的条目与开跑前逐项相同。"""
        for folder in folders:
            self.assertEqual(tree(folder), self.before[folder.name], f"{folder.name} 应该原样还在")

    def archive_dir(self) -> str:
        return str(self.root / "elsewhere" / "archive")

    def test_dry_run_lists_only_expired_app_folders_and_deletes_nothing(self):
        code, summary = self.run_prune()
        self.assertEqual(code, 0)
        self.assertEqual([item["name"] for item in summary["remove"]], [self.old_a.name, self.old_b.name])
        self.assertEqual(summary["removeTotals"], {"folders": 2, "files": 3, "bytes": 3})
        # 「将留」按名字排序:最近 7 天的应用夹、别的名字的夹、散件都留着。
        self.assertEqual(summary["keep"], sorted([self.campaign.name, self.fresh.name, self.loose.name]))
        self.assert_intact(self.old_a, self.old_b, self.fresh, self.campaign)
        self.assertEqual(self.loose.read_text(encoding="utf-8"), "n")

    def test_keep_days_widens_or_closes_the_window(self):
        _, summary = self.run_prune("--keep-days", "30")
        self.assertEqual(summary["remove"], [])
        # 1 天前的那个夹还在窗口里:留;两个旧的照删。
        _, summary = self.run_prune("--keep-days", "2")
        self.assertEqual([item["name"] for item in summary["remove"]], [self.old_a.name, self.old_b.name])
        self.assertEqual(summary["keep"], sorted([self.campaign.name, self.fresh.name, self.loose.name]))

    def test_names_that_are_not_13_ascii_digits_are_kept(self):
        for name in ("179600000000", "17960000000000", "\uff11\uff17\uff19\uff16\uff10\uff10\uff10\uff10\uff10\uff10\uff10\uff10\uff10"):
            self.folder(name, {"k.json": "k"}, 20)
        _, summary = self.run_prune()
        self.assertEqual([item["name"] for item in summary["remove"]], [self.old_a.name, self.old_b.name])
        self.assertEqual(len(summary["keep"]), 6)

    def test_run_archives_then_removes_only_the_planned_folders(self):
        # 夹里的空子目录跟着夹一起走。
        (self.old_a / "empty" / "deeper").mkdir(parents=True)
        # 往夹里放东西会把夹的修改时间顶到现在;拨回去,这个夹才算「过期」。
        os.utime(self.old_a, (self.now - 12 * 86_400,) * 2)
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 0)
        self.assertEqual(tree(self.old_a), [])
        self.assertEqual(tree(self.old_b), [])
        self.assert_intact(self.fresh, self.campaign)
        self.assertEqual(self.loose.read_text(encoding="utf-8"), "n")
        self.assertTrue(summary["afterMatches"])
        self.assertEqual(summary["failed"], [])
        with tarfile.open(summary["archive"]["tar"]) as tar:
            members = {m.name: tar.extractfile(m).read().decode("utf-8") for m in tar if m.isfile()}
            empty_dirs = {m.name for m in tar if m.isdir()}
        self.assertEqual(members, {f"{self.old_a.name}/chapters/chapter-1/storyboards-001-a.json": "a",
                                   f"{self.old_b.name}/core-1.json": "b", f"{self.old_b.name}/chapters/chapter-2/x.json": "c"})
        self.assertEqual(empty_dirs, {self.old_a.name, f"{self.old_a.name}/chapters", f"{self.old_a.name}/chapters/chapter-1",
                                      f"{self.old_a.name}/empty", f"{self.old_a.name}/empty/deeper", self.old_b.name,
                                      f"{self.old_b.name}/chapters", f"{self.old_b.name}/chapters/chapter-2"})
        manifest = json.loads(Path(summary["archive"]["manifest"]).read_text(encoding="utf-8"))
        self.assertEqual(sorted(manifest["folders"]), [self.old_a.name, self.old_b.name])
        self.assertEqual(len(manifest["files"]), 3)

    def test_an_empty_expired_folder_is_archived_and_removed(self):
        empty = self.trash / "1795900000000"
        empty.mkdir()
        os.utime(empty, (self.now - 12 * 86_400,) * 2)
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 0)
        self.assertFalse(empty.exists())
        with tarfile.open(summary["archive"]["tar"]) as tar:
            self.assertIn(empty.name, {m.name for m in tar})

    def test_hard_linked_files_are_archived_whole_and_removed_with_their_folder(self):
        os.link(self.old_b / "core-1.json", self.root / "twin.json")
        code, _summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 0)
        self.assertEqual((self.root / "twin.json").read_text(encoding="utf-8"), "b")

    def test_run_without_an_archive_directory_refuses_and_deletes_nothing(self):
        self.assertEqual(self.run_refused("--run"), 3)
        self.assertEqual(self.run_refused("--run", "--keep-days", "30"), 3)
        self.assert_intact(self.old_a, self.old_b)

    def test_refusals_exit_with_3_and_delete_nothing(self):
        # 归档目录不能落在回收目录里面,也不能落在真存盘下面;保留天数至少 1。
        self.assertEqual(self.run_refused("--archive-to", str(self.trash / "archive"), "--run"), 3)
        self.assertEqual(self.run_refused("--archive-to", str(self.root / "store" / "archive"), "--run"), 3)
        self.assertEqual(self.run_refused("--archive-to", str(self.root / "elsewhere" / ".." / "store" / "x"), "--run"), 3)
        self.assertEqual(self.run_refused("--keep-days", "0"), 3)
        self.assert_intact(self.old_a, self.old_b)

    def test_a_project_without_a_recycle_directory_answers_absent(self):
        empty = Path(tempfile.mkdtemp()).resolve()
        try:
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                code = self.mod.main(["--root", str(empty)])
            self.assertEqual(code, 0)
            self.assertTrue(json.loads(out.getvalue())["absent"])
            # 目录不在,参数不对照样要报:不能拿「没事」盖过去。
            self.assertEqual(self.run_refused("--run", root=empty), 3)
            self.assertEqual(self.run_refused("--archive-to", str(empty / "store" / "archive"), "--run", root=empty), 3)
        finally:
            os.rmdir(empty)

    def test_something_else_in_the_recycle_directorys_place_refuses(self):
        other = Path(tempfile.mkdtemp()).resolve()
        try:
            (other / "backups" / "store").mkdir(parents=True)
            (other / "backups" / "store" / "shard-trash").write_text("not a directory", encoding="utf-8")
            self.assertEqual(self.run_refused(root=other), 3)
            self.assertEqual(self.run_refused("--archive-to", str(other / "archive"), "--run", root=other), 3)
        finally:
            (other / "backups" / "store" / "shard-trash").unlink()
            for path in sorted((p for p in other.rglob("*")), reverse=True):
                path.rmdir()
            other.rmdir()

    def test_a_link_anywhere_on_the_way_to_the_recycle_directory_refuses(self):
        # 中间一级是链接、回收目录自己是链接、链接悬空:都说不清指向哪里,一样不进去。
        for kind in ("中间一级", "回收目录自己", "悬空"):
            with self.subTest(kind):
                other = Path(tempfile.mkdtemp()).resolve()
                try:
                    project = other / "project"
                    (project / "backups").mkdir(parents=True)
                    (other / "real" / "shard-trash").mkdir(parents=True)
                    (other / "real" / "shard-trash" / "notes.txt").write_text("n", encoding="utf-8")
                    if kind == "中间一级":
                        os.symlink(other / "real", project / "backups" / "store")
                    elif kind == "回收目录自己":
                        (project / "backups" / "store").mkdir()
                        os.symlink(other / "real" / "shard-trash", project / "backups" / "store" / "shard-trash")
                    else:
                        (project / "backups" / "store").mkdir()
                        os.symlink(other / "nowhere", project / "backups" / "store" / "shard-trash")
                    self.assertEqual(self.run_refused(root=project), 3)
                    self.assertEqual(self.run_refused("--archive-to", str(other / "archive"), "--run", root=project), 3)
                    self.assertEqual((other / "real" / "shard-trash" / "notes.txt").read_text(encoding="utf-8"), "n")
                finally:
                    for path in sorted((p for p in other.rglob("*")), reverse=True):
                        os.unlink(path) if os.path.islink(path) or path.is_file() else path.rmdir()
                    other.rmdir()

    def test_classify_itself_refuses_a_recycle_directory_that_is_a_link(self):
        # classify 自己的规矩立得住,不靠 main 里那道「路径上有链接不进」
        real = self.root / "elsewhere"
        real.mkdir()
        link = self.root / "link-to-elsewhere"
        os.symlink(real, link)
        with self.assertRaises(SystemExit) as raised:
            self.mod.classify(link, 7, self.now)
        self.assertEqual(raised.exception.code, 3)
        self.assertEqual(tree(real), [])

    def test_an_archive_position_that_is_already_occupied_refuses(self):
        real_datetime = self.mod.datetime.datetime

        class FixedDatetime:
            now = staticmethod(lambda: real_datetime(2026, 1, 1))
            fromtimestamp = staticmethod(real_datetime.fromtimestamp)

        self.mod.datetime = types.SimpleNamespace(datetime=FixedDatetime)
        occupied = Path(self.archive_dir())
        occupied.mkdir(parents=True)
        (occupied / "shard-trash-prune-20260101T000000.tar").write_bytes(b"")
        self.assertEqual(self.run_refused("--archive-to", self.archive_dir(), "--run"), 3)
        self.assert_intact(self.old_a, self.old_b)

    def test_an_archive_directory_that_cannot_be_made_refuses(self):
        (self.root / "elsewhere").mkdir()
        (self.root / "elsewhere" / "archive").write_text("a file where the directory should be", encoding="utf-8")
        self.assertEqual(self.run_refused("--archive-to", self.archive_dir(), "--run"), 3)
        self.assert_intact(self.old_a, self.old_b)

    def tamper_manifest_on_disk(self, rewrite) -> None:
        """归档写完之后、校验之前改动盘上的清单;校验函数本身不替,让它自己去读盘。"""
        real_verify = self.mod.verify_archive

        def verify_after_tamper(archive_path, manifest_path):
            rewrite(Path(manifest_path))
            return real_verify(archive_path, manifest_path)

        self.mod.verify_archive = verify_after_tamper

    @staticmethod
    def edit_manifest(mutate):
        def rewrite(path: Path) -> None:
            document = json.loads(path.read_text(encoding="utf-8"))
            mutate(document)
            path.write_text(json.dumps(document), encoding="utf-8")
        return rewrite

    def test_archive_verification_rejects_an_on_disk_manifest_that_does_not_match_the_archive(self):
        def drop_one(document): document["files"].pop(next(iter(document["files"])))
        def add_one(document): document["files"][f"{self.old_a.name}/extra.json"] = "0" * 64
        def wrong_hash(document): document["files"][next(iter(document["files"]))] = "0" * 64
        def emptied(document): document.clear()
        def not_json(path: Path): path.write_text("this is not json", encoding="utf-8")
        def gone(path: Path): path.unlink()
        cases = (("少一件", self.edit_manifest(drop_one)), ("多一件", self.edit_manifest(add_one)),
                 ("哈希不同", self.edit_manifest(wrong_hash)), ("清单空了", self.edit_manifest(emptied)),
                 ("清单不成 JSON", not_json), ("清单没了", gone))
        for index, (label, rewrite) in enumerate(cases):
            with self.subTest(label):
                self._tmp.cleanup()
                self.setUp()
                self.tamper_manifest_on_disk(rewrite)
                self.assertEqual(self.run_refused("--archive-to", self.archive_dir() + str(index), "--run"), 3)
                self.assert_intact(self.old_a, self.old_b)

    def test_a_source_file_rewritten_between_the_plan_and_the_archive_stops_everything(self):
        # 清单不动、校验函数不替:归档里装进去的是改写后的内容,哈希对不上定计划时记的,真校验自己拦住。
        real_archive = self.mod.archive

        def archive_after_rewrite(plan, trash, archive_dir, stamp):
            (self.old_b / "core-1.json").write_text("B", encoding="utf-8")
            return real_archive(plan, trash, archive_dir, stamp)

        self.mod.archive = archive_after_rewrite
        self.assertEqual(self.run_refused("--archive-to", self.archive_dir(), "--run"), 3)
        self.assert_intact(self.old_a, self.old_b)
        self.assertEqual((self.old_b / "core-1.json").read_text(encoding="utf-8"), "B")

    def change_after_archiving(self, action) -> None:
        real_archive = self.mod.archive

        def archive_then_change(plan, trash, archive_dir, stamp):
            result = real_archive(plan, trash, archive_dir, stamp)
            action()
            return result

        self.mod.archive = archive_then_change

    def test_a_folder_whose_modification_time_moved_after_the_plan_is_left_whole(self):
        self.change_after_archiving(lambda: os.utime(self.old_b, None))
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 1)
        self.assertEqual(summary["failed"], [{"name": self.old_b.name, "why": ["定计划之后盘上变了,整个夹没删"]}])
        self.assert_intact(self.old_b)

    def test_a_folder_with_a_new_file_deep_inside_after_the_plan_is_left_whole(self):
        # 深层子目录里多了一件:顶层夹的修改时间没动,靠件数对不上认出来。
        self.change_after_archiving(lambda: (self.old_b / "chapters" / "chapter-2" / "deeper").mkdir() or
                                    (self.old_b / "chapters" / "chapter-2" / "deeper" / "new.json").write_text("new", encoding="utf-8"))
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 1)
        self.assertEqual([item["name"] for item in summary["failed"]], [self.old_b.name])
        # 件数对不上认出来的:计划里的原件一件没删,新添的也在。
        self.assertEqual((self.old_b / "core-1.json").read_text(encoding="utf-8"), "b")
        self.assertTrue((self.old_b / "chapters" / "chapter-2" / "deeper" / "new.json").is_file())

    def test_a_folder_that_changed_after_the_plan_is_left_whole(self):
        self.change_after_archiving(lambda: (self.old_b / "late.json").write_text("late", encoding="utf-8"))
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 1)
        self.assertFalse(self.old_a.exists())
        self.assert_intact(self.fresh, self.campaign)
        self.assertEqual([item["name"] for item in summary["failed"]], [self.old_b.name])
        self.assertTrue(summary["afterMatches"])
        # 变过的那一个夹是整个留着的:计划里的原件一件没删(不是删了一半),新添的也在。
        self.assertEqual(tree(self.old_b), sorted([*self.before[self.old_b.name], "late.json"]))

    def test_a_file_rewritten_with_the_same_length_after_the_plan_is_still_noticed(self):
        self.change_after_archiving(lambda: (self.old_b / "core-1.json").write_text("B", encoding="utf-8"))
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 1)
        self.assertEqual((self.old_b / "core-1.json").read_text(encoding="utf-8"), "B")
        # 靠哈希认出来的(大小没变):整个夹不碰,计划里的原件一件没删。
        self.assertEqual(summary["failed"], [{"name": self.old_b.name, "why": ["定计划之后盘上变了,整个夹没删"]}])
        self.assertTrue((self.old_b / "chapters" / "chapter-2" / "x.json").is_file())

    def test_a_file_that_changes_at_delete_time_is_left_and_reported(self):
        # 复核放行之后才变:删的那一刻再核哈希,变了的这一件留着,同夹其余照删(都在归档里)。
        self.mod.still_as_planned = lambda _folder, _item: True
        self.change_after_archiving(lambda: (self.old_b / "core-1.json").write_text("B", encoding="utf-8"))
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 1)
        self.assertEqual((self.old_b / "core-1.json").read_text(encoding="utf-8"), "B")
        self.assertFalse((self.old_b / "chapters" / "chapter-2" / "x.json").exists())
        self.assertTrue(any("内容变了" in why for why in summary["failed"][0]["why"]))

    def test_a_planned_file_swapped_for_a_link_at_delete_time_is_left_alone(self):
        self.mod.still_as_planned = lambda _folder, _item: True
        self.change_after_archiving(lambda: ((self.old_b / "core-1.json").unlink(),
                                             os.symlink(self.loose, self.old_b / "core-1.json")))
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 1)
        self.assertTrue((self.old_b / "core-1.json").is_symlink())
        self.assertEqual(self.loose.read_text(encoding="utf-8"), "n")
        self.assertTrue(any("不是常规文件" in why for why in summary["failed"][0]["why"]))

    def test_something_unexpected_in_the_folder_at_delete_time_is_left_and_the_folder_is_not_dismantled(self):
        self.mod.still_as_planned = lambda _folder, _item: True
        self.change_after_archiving(lambda: (self.old_b / "extra.txt").write_text("extra", encoding="utf-8"))
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 1)
        self.assertEqual((self.old_b / "extra.txt").read_text(encoding="utf-8"), "extra")
        self.assertFalse((self.old_b / "core-1.json").exists())
        self.assertTrue(any("清单外" in why for why in summary["failed"][0]["why"]))

    def test_the_after_check_reports_a_removed_folder_that_is_back(self):
        real_remove = self.mod.remove_folder

        def remove_then_recreate(folder, item, trash):
            problems = real_remove(folder, item, trash)
            folder.mkdir()
            return problems

        self.mod.remove_folder = remove_then_recreate
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 1)
        self.assertEqual(summary["failed"], [])
        self.assertFalse(summary["afterMatches"])
        self.assertTrue(self.old_a.exists())

    def test_the_after_check_ignores_a_folder_the_app_saves_meanwhile(self):
        # 跑的过程中应用新存了一个夹:不在计划里,不算对不上。
        real_archive = self.mod.archive

        def archive_then_new_save(plan, trash, archive_dir, stamp):
            result = real_archive(plan, trash, archive_dir, stamp)
            self.folder("1798143000000", {"core-9.json": "9"}, 0)
            return result

        self.mod.archive = archive_then_new_save
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 0)
        self.assertTrue(summary["afterMatches"])
        self.assertTrue((self.trash / "1798143000000").is_dir())

    def test_a_link_inside_an_expired_folder_stops_everything(self):
        for kind in ("文件链接", "目录链接", "悬空链接"):
            with self.subTest(kind):
                if kind == "文件链接":
                    os.symlink(self.loose, self.old_a / "link.json")
                elif kind == "目录链接":
                    os.symlink(self.old_b, self.old_a / "link-dir")
                else:
                    os.symlink(self.trash / "nowhere", self.old_a / "dangling.json")
                # 往夹里放东西会把夹的修改时间顶到现在;把它拨回去,这个夹才算「过期」。
                when = self.now - 12 * 86_400
                os.utime(self.old_a, (when, when))
                self.assertEqual(self.run_refused(), 3)
                self.assertEqual(self.run_refused("--archive-to", self.archive_dir(), "--run"), 3)
                os.unlink([p for p in self.old_a.iterdir() if p.is_symlink()][0])

        self.assert_intact(self.old_a, self.old_b)

    @unittest.skipUnless(os.name == "posix", "命名管道只有类 Unix 系统建得出来")
    def test_a_pipe_inside_an_expired_folder_stops_everything_instead_of_hanging(self):
        os.mkfifo(self.old_b / "pipe")
        # 建管道会把夹的修改时间顶到现在;拨回去,这个夹才算「过期」。
        when = self.now - 8 * 86_400
        os.utime(self.old_b, (when, when))
        self.assertEqual(self.run_refused(), 3)
        self.assertEqual(self.run_refused("--archive-to", self.archive_dir(), "--run"), 3)
        self.assertTrue((self.old_b / "core-1.json").is_file())

    def test_a_link_named_like_a_timestamp_at_the_top_level_is_kept_and_its_target_untouched(self):
        os.symlink(self.old_b, self.trash / "1795800000000")
        code, summary = self.run_prune("--archive-to", self.archive_dir(), "--run")
        self.assertEqual(code, 0)
        self.assertIn("1795800000000", summary["keep"])
        self.assertTrue((self.trash / "1795800000000").is_symlink())
        self.assertEqual(tree(self.old_b), [])

    def test_remove_folder_refuses_anything_but_an_app_folder_directly_under_the_recycle_directory(self):
        item = {"name": self.campaign.name, "mtime": 0, "files": {"z.json": {"size": 1, "sha256": "0" * 64}}}
        with self.assertRaises(RuntimeError):
            self.mod.remove_folder(self.campaign, item, self.trash)
        # 名字像时间戳、但不在回收目录直接下面,或自己是个链接:同样不删。
        with self.assertRaises(RuntimeError):
            self.mod.remove_folder(self.old_b / "1795800000000", {**item, "name": "1795800000000"}, self.trash)
        link = self.trash / "1795800000001"
        os.symlink(self.old_b, link)
        with self.assertRaises(RuntimeError):
            self.mod.remove_folder(link, {**item, "name": link.name}, self.trash)
        self.assert_intact(self.campaign, self.old_a, self.old_b)


if __name__ == "__main__":
    unittest.main()
