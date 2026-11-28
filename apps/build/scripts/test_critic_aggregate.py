#!/usr/bin/env python3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import critic_aggregate


class DiseaseCountsTests(unittest.TestCase):
    def test_counts_all_matches_but_keeps_three_distinct_examples(self):
        with tempfile.TemporaryDirectory() as tmp:
            reports = Path(tmp)
            chapter_lines = {
                "001": ["- [P0] 节奏问题"] * 5,
                "002": ["- [P1] 节奏问题"],
                "003": ["- [P2] 节奏问题"],
                "004": ["- [P1] 节奏问题"],
                "005": ["- [P1] 节奏与镜头问题"],
            }
            for ep, lines in chapter_lines.items():
                (reports / f"chapter-{ep}.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

            counts, totals = critic_aggregate.disease_counts(str(reports))

        self.assertEqual(counts["节奏"][0], 8)
        self.assertEqual(counts["节奏"][1], ["001", "002", "003"])
        self.assertEqual(counts["镜头"][0], 1)
        self.assertEqual(counts["镜头"][1], ["005"])
        self.assertEqual(totals, {"P0": 5, "P1": 3, "P2": 1})

    def test_first_keyword_still_owns_overlap_after_example_cap(self):
        with tempfile.TemporaryDirectory() as tmp:
            reports = Path(tmp)
            chapter_lines = {
                "001": ["- [P1] 镜头问题"],
                "002": ["- [P1] 镜头问题"],
                "003": ["- [P1] 镜头问题"],
                "004": ["- [P1] 镜头问题"],
                "005": ["- [P1] 镜头与拆镜问题"],
            }
            for ep, lines in chapter_lines.items():
                (reports / f"chapter-{ep}.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

            counts, totals = critic_aggregate.disease_counts(str(reports))

        self.assertEqual(counts["镜头"][0], 5)
        self.assertEqual(counts["镜头"][1], ["001", "002", "003"])
        self.assertEqual(counts["拆镜"][0], 0)
        self.assertEqual(counts["拆镜"][1], [])
        self.assertEqual(totals, {"P0": 0, "P1": 5, "P2": 0})

    def test_failure_loader_skips_header_and_deduplicates_episode_numbers(self):
        with tempfile.TemporaryDirectory() as tmp:
            failures = Path(tmp) / "failures.tsv"
            failures.write_text(
                "ep\tfile\terror\ttimestamp\n"
                "1\tchapter-001_漫剧.md\tfirst\t2026-01-01\n"
                "3391\tchapter-3391_漫剧.md\tblocked\t2026-01-02\n"
                "3391\tchapter-3391_漫剧.md\tblocked again\t2026-01-03\n",
                encoding="utf-8",
            )
            rows, episodes = critic_aggregate.load_failure_rows(str(failures))

        self.assertEqual(len(rows), 3)
        self.assertEqual(episodes, ["001", "3391"])
        self.assertEqual(rows[0].split("\t", 1)[0], "1")


class AggregateCliTests(unittest.TestCase):
    def run_cli(self, out_root):
        return subprocess.run(
            [sys.executable, "-B", str(SCRIPT_DIR / "critic_aggregate.py"), "--out-root", str(out_root)],
            check=False,
            capture_output=True,
            text=True,
        )

    def write_index(self, out_root):
        (out_root / "index.tsv").write_text(
            "ep\tverdict\tverdict_raw\tscore\tp0\tp1\tp2\tciteRate\tsecs\tmodel\tretries\n"
            "1\t合理\t合理\t10\t0\t0\t0\t100\t1\thigh\t0\n"
            "12\t合理\t合理\t20\t0\t0\t0\t100\t1\thigh\t0\n"
            "1000\t合理\t合理\t30\t0\t0\t0\t100\t1\thigh\t0\n",
            encoding="utf-8",
        )

    def write_index_rows(self, out_root, rows):
        (out_root / "index.tsv").write_text(
            "ep\tverdict\tverdict_raw\tscore\tp0\tp1\tp2\tciteRate\tsecs\tmodel\tretries\n"
            + "".join(f"{ep}\t合理\t合理\t{score}\t0\t0\t0\t100\t1\thigh\t0\n" for ep, score in rows),
            encoding="utf-8",
        )

    def test_top20_uses_existing_zero_padded_markdown_links_and_explicit_missing_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_root = Path(tmp)
            reports = out_root / "reports"
            reports.mkdir()
            self.write_index(out_root)
            (reports / "chapter-001.md").write_text("", encoding="utf-8")
            (reports / "chapter-1000.md").write_text("", encoding="utf-8")

            result = self.run_cli(out_root)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = (out_root / "00-总报告.md").read_text(encoding="utf-8")

        self.assertIn("[chapter-001.md](reports/chapter-001.md)", report)
        self.assertIn("报告缺失: chapter-012.md", report)
        self.assertIn("[chapter-1000.md](reports/chapter-1000.md)", report)
        self.assertNotIn("reports/chapter-012.md)", report)

    def test_citation_rate_average_includes_zero_rate_chapters(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_root = Path(tmp)
            (out_root / "reports").mkdir()
            (out_root / "index.tsv").write_text(
                "ep\tverdict\tverdict_raw\tscore\tp0\tp1\tp2\tciteRate\tsecs\tmodel\tretries\n"
                "1\t合理\t合理\t10\t0\t0\t0\t100\t1\thigh\t0\n"
                "2\t合理\t合理\t20\t0\t0\t0\t0\t1\thigh\t0\n",
                encoding="utf-8",
            )

            result = self.run_cli(out_root)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = (out_root / "00-总报告.md").read_text(encoding="utf-8")

        self.assertIn("引文真实率均值:50.0%(全部2章)", report)

    def test_citation_rate_average_excludes_unverified_chapters(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_root = Path(tmp)
            (out_root / "reports").mkdir()
            (out_root / "index.tsv").write_text(
                "ep\tverdict\tverdict_raw\tscore\tp0\tp1\tp2\tciteRate\tsecs\tmodel\tretries\n"
                "1\t合理\t合理\t10\t0\t0\t0\t100\t1\thigh\t0\n"
                "2\t合理\t合理\t20\t0\t0\t0\t\t1\thigh\t0\n"
                "3\t合理\t合理\t30\t0\t0\t0\tnot-checked\t1\thigh\t0\n",
                encoding="utf-8",
            )

            result = self.run_cli(out_root)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = (out_root / "00-总报告.md").read_text(encoding="utf-8")

        self.assertIn("引文真实率均值:100.0%(已核验1/3章)", report)
        self.assertIn("| 2 | 合理 | 20 | 0 | 0 | 0 | 未核验 |", report)
        self.assertIn("| 3 | 合理 | 30 | 0 | 0 | 0 | 未核验 |", report)

    def test_citation_rate_rejects_non_finite_and_out_of_range_values(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_root = Path(tmp)
            (out_root / "reports").mkdir()
            (out_root / "index.tsv").write_text(
                "ep\tverdict\tverdict_raw\tscore\tp0\tp1\tp2\tciteRate\tsecs\tmodel\tretries\n"
                "1\t合理\t合理\t10\t0\t0\t0\t75\t1\thigh\t0\n"
                "2\t合理\t合理\t20\t0\t0\t0\tNaN\t1\thigh\t0\n"
                "3\t合理\t合理\t30\t0\t0\t0\tInfinity\t1\thigh\t0\n"
                "4\t合理\t合理\t40\t0\t0\t0\t-Infinity\t1\thigh\t0\n"
                "5\t合理\t合理\t50\t0\t0\t0\t-0.1\t1\thigh\t0\n"
                "6\t合理\t合理\t60\t0\t0\t0\t100.1\t1\thigh\t0\n",
                encoding="utf-8",
            )

            result = self.run_cli(out_root)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = (out_root / "00-总报告.md").read_text(encoding="utf-8")

        self.assertIn("引文真实率均值:75.0%(已核验1/6章)", report)
        for ep, score in ((2, 20), (3, 30), (4, 40), (5, 50), (6, 60)):
            self.assertIn(f"| {ep} | 合理 | {score} | 0 | 0 | 0 | 未核验 |", report)
        self.assertNotIn("nan%", report.lower())
        self.assertNotIn("inf%", report.lower())

    def test_citation_rate_reports_unavailable_when_all_chapters_are_unverified(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_root = Path(tmp)
            (out_root / "reports").mkdir()
            (out_root / "index.tsv").write_text(
                "ep\tverdict\tverdict_raw\tscore\tp0\tp1\tp2\tciteRate\tsecs\tmodel\tretries\n"
                "1\t合理\t合理\t10\t0\t0\t0\t\t1\thigh\t0\n",
                encoding="utf-8",
            )

            result = self.run_cli(out_root)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = (out_root / "00-总报告.md").read_text(encoding="utf-8")

        self.assertIn("引文率:暂无", report)
        self.assertNotIn("引文真实率均值:0.0%", report)
        self.assertIn("| 1 | 合理 | 10 | 0 | 0 | 0 | 未核验 |", report)

    def run_with_failures(self, count):
        tmp = tempfile.TemporaryDirectory()
        out_root = Path(tmp.name)
        reports = out_root / "reports"
        reports.mkdir()
        self.write_index(out_root)
        (reports / "chapter-001.md").write_text("", encoding="utf-8")
        (out_root / "failures.tsv").write_text("".join(f"{i}\tfailed\n" for i in range(count)), encoding="utf-8")
        result = self.run_cli(out_root)
        self.assertEqual(result.returncode, 0, result.stderr)
        report = (out_root / "00-总报告.md").read_text(encoding="utf-8")
        return tmp, report

    def test_failures_at_fifty_closes_code_fence_without_omission(self):
        tmp, report = self.run_with_failures(50)
        try:
            section = report.split("## 失败章附录", 1)[1]
            self.assertIn("\n49\tfailed\n```\n", section)
            self.assertNotIn("仅示前50", section)
        finally:
            tmp.cleanup()

    def test_failures_over_fifty_closes_code_fence_before_omission_note(self):
        tmp, report = self.run_with_failures(51)
        try:
            section = report.split("## 失败章附录", 1)[1]
            self.assertIn("\n49\tfailed\n```\n…(仅示前50,全量见 failures.tsv)", section)
        finally:
            tmp.cleanup()

    def test_failure_summary_distinguishes_events_distinct_eps_and_missing_reports(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_root = Path(tmp)
            reports = out_root / "reports"
            reports.mkdir()
            self.write_index(out_root)
            (reports / "chapter-001.md").write_text("", encoding="utf-8")
            (out_root / "failures.tsv").write_text(
                "ep\tfile\terror\ttimestamp\n"
                "1\tchapter-001_漫剧.md\tfirst\t2026-01-01\n"
                "3391\tchapter-3391_漫剧.md\tblocked\t2026-01-02\n"
                "3391\tchapter-3391_漫剧.md\tblocked again\t2026-01-03\n",
                encoding="utf-8",
            )
            result = self.run_cli(out_root)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = (out_root / "00-总报告.md").read_text(encoding="utf-8")

        self.assertIn("共 3 条失败事件，涉及 2 个不同 EP；有报告 1 章，缺报告 1 章", report)
        self.assertIn("有报告: chapter-001.md", report)
        self.assertIn("缺报告: chapter-3391.md", report)
        self.assertNotIn("ep\tfile\terror\ttimestamp", report)
        self.assertIn("3391\tchapter-3391_漫剧.md\tblocked", report)

    def test_one_sentence_conclusion_lists_all_fourteen_tied_lowest_chapters(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_root = Path(tmp)
            (out_root / "reports").mkdir()
            tied = [(ep, 78) for ep in range(584, 598)]
            self.write_index_rows(out_root, tied + [(700, 80)])
            result = self.run_cli(out_root)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = (out_root / "00-总报告.md").read_text(encoding="utf-8")

        self.assertIn("最低分 78 分（并列 14 章：", report)
        for ep in range(584, 598):
            self.assertIn(str(ep), report.split("## 一句话结论", 1)[1].split("## 判定分布", 1)[0])


if __name__ == "__main__":
    unittest.main()
