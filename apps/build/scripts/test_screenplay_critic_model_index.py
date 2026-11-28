#!/usr/bin/env python3
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import screenplay_critic


class ModelIndexRegressionTests(unittest.TestCase):
    def test_index_model_matches_json_and_markdown_model_id(self):
        report = "## 一句话判定\n合理\n\n## 总分\n90\n\n## 问题清单\n"

        def fake_call_api(_api_key, _model, _user_content, timeout):
            self.assertEqual(timeout, screenplay_critic.BATCH_TIMEOUT_S)
            return report, 0

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            drama_dir = root / "drama"
            out_root = root / "output"
            drama_dir.mkdir()
            (drama_dir / "chapter-001_漫剧.md").write_text("测试剧本", encoding="utf-8")

            with patch.object(screenplay_critic, "call_api", fake_call_api):
                result = screenplay_critic.run_batch(
                    str(drama_dir), 1, 1, "high", "glm-5.3", str(out_root), False, "test-key"
                )

            self.assertEqual(result, 0)
            payload = json.loads((out_root / "reports" / "chapter-001.json").read_text(encoding="utf-8"))
            self.assertEqual(payload["model"], "glm-5.3")
            markdown = (out_root / "reports" / "chapter-001.md").read_text(encoding="utf-8")
            self.assertIn("- 模型:`glm-5.3`", markdown)
            rows = screenplay_critic.load_index(str(out_root / "index.tsv"))
            self.assertEqual(rows[1][screenplay_critic.INDEX_HEADER.index("model")], "glm-5.3")


if __name__ == "__main__":
    unittest.main()
