"""campaigns_repo_root_check.py 的用例(1217):按用法判定绑定深度,并把判错的改到正确深度。"""
from __future__ import annotations

import importlib.util
import py_compile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent / "campaigns_repo_root_check.py"


def load():
    spec = importlib.util.spec_from_file_location("campaigns_repo_root_check_peer", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class CampaignsRepoRootCheckTest(unittest.TestCase):
    def setUp(self):
        self.mod = load()
        self.repo_top, self.apps_children = self.mod.top_level_sets()
        self.assertIn("apps", self.repo_top)
        self.assertIn("backend", self.apps_children)

    def scan_text(self, text: str) -> dict:
        """在真实仓库的 apps/build/scripts/campaigns/ 之外判不了相对层数,所以用一个临时脚本占位:
        scan_file 只读文本与仓库顶层集合,不要求文件真在该目录。"""
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "sample_1201.py"
            p.write_text(text, encoding="utf-8")
            return self.mod.scan_file(p, self.repo_top, self.apps_children)

    def test_repo_root_binding_written_one_level_shallow_needs_fix(self):
        row = self.scan_text(
            'REPO = Path(__file__).resolve().parents[3]\n'
            'TASK = REPO / ".trellis/tasks/10-27-x/research"\n'
            'WF = REPO / "apps/backend/comfyui/workflows/1_图片/x.json"\n'
        )
        self.assertEqual((row["verdict"], row["kind"], row["target"], row["depth"]), ("needs_fix", "repo", 4, 3))

    def test_apps_binding_written_one_level_shallow_needs_fix_to_three(self):
        row = self.scan_text(
            'APPS = Path(__file__).resolve().parents[2]  # apps/\n'
            'OUT = APPS / "output/bili_h3/ch1.png"\n'
        )
        self.assertEqual((row["verdict"], row["kind"], row["target"]), ("needs_fix", "apps", 3))

    def test_correct_bindings_are_ok(self):
        row = self.scan_text('REPO = Path(__file__).resolve().parents[4]\nDOC = REPO / "docs/comfyui-kb/x.md"\n')
        self.assertEqual((row["verdict"], row["depth"], row["kind"]), ("ok", 4, "repo"))

    def test_nested_dirname_form_is_recognized_and_fixed_by_adding_a_layer(self):
        text = (
            "import os\n"
            "REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))\n"
            'SCRIPTS = REPO / "apps/build/scripts"\n'
        )
        row = self.scan_text(text)
        self.assertEqual((row["form"], row["depth"], row["verdict"], row["target"]), ("dirname", 3, "needs_fix", 4))
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "sample_1201.py"
            p.write_text(text, encoding="utf-8")
            self.mod.apply_fix(p, row)
            fixed = p.read_text(encoding="utf-8")
            self.assertEqual(fixed.count("dirname("), 5)
            py_compile.compile(str(p), doraise=True)
            again = self.mod.scan_file(p, self.repo_top, self.apps_children)
            self.assertEqual((again["verdict"], again["depth"]), ("ok", 4))

    def test_apply_fix_parents_form_changes_only_the_index_and_stays_compilable(self):
        import tempfile
        text = 'REPO = Path(__file__).resolve().parents[3]\nA = REPO / ".trellis/tasks/x"\n'
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "sample_1201.py"
            p.write_text(text, encoding="utf-8")
            row = self.mod.scan_file(p, self.repo_top, self.apps_children)
            self.mod.apply_fix(p, row)
            fixed = p.read_text(encoding="utf-8")
            self.assertEqual(fixed.splitlines()[0], "REPO = Path(__file__).resolve().parents[4]")
            self.assertEqual(fixed.splitlines()[1], 'A = REPO / ".trellis/tasks/x"')
            py_compile.compile(str(p), doraise=True)

    def test_indirect_usage_falls_back_to_path_like_literals(self):
        row = self.scan_text(
            "ROOT = Path(__file__).resolve().parents[3]\n"
            "PLANS = {'apps/backend/comfyui/workflows/x.json': {'dx': 1}}\n"
            "def plan_one(rel):\n    return ROOT / rel\n"
        )
        self.assertEqual((row["verdict"], row["inferred"], row["kind"]), ("needs_fix", True, "repo"))

    def test_no_path_evidence_is_left_for_manual_review(self):
        row = self.scan_text("ROOT = Path(__file__).resolve().parents[3]\ndef f(x):\n    return ROOT / x\n")
        self.assertEqual(row["verdict"], "manual")

    def test_real_campaigns_dir_has_no_wrong_depth_bindings(self):
        """守门:真目录里不许再有判错的绑定(修前实测 146 处红)。"""
        rows = [r for r in (self.mod.scan_file(f, self.repo_top, self.apps_children)
                            for f in sorted(self.mod.CAMPAIGNS.glob("*.py"))) if r]
        bad = [(r["file"], r["line"], r["verdict"]) for r in rows if r["verdict"] != "ok"]
        self.assertEqual(bad, [], "campaigns/ 下仍有仓库根层级判错的绑定: %s" % bad[:12])


if __name__ == "__main__":
    unittest.main()
