"""video_use.adapter_shared._run_helper 失败分支:stderr 末尾进错误信息(限行、限字节、字符边界、令牌打码)。"""

import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from video_use.adapter_shared import (
    _HELPER_STDERR_TAIL_BYTES,
    _HELPER_STDERR_TAIL_LINES,
    VideoUseAdapterError,
    _run_helper,
    _stderr_tail,
)


class RunHelperFailureTailTest(unittest.TestCase):
    def _run_failing_helper(self, stderr: str, returncode: int = 1) -> VideoUseAdapterError:
        with tempfile.TemporaryDirectory() as tmp:
            helper = Path(tmp) / "render.py"
            helper.write_text("# helper\n", encoding="utf-8")
            failed = subprocess.CalledProcessError(returncode, ["python", str(helper)], output="", stderr=stderr)
            with patch("video_use.adapter_shared.subprocess.run", side_effect=failed):
                with self.assertRaises(VideoUseAdapterError) as raised:
                    _run_helper(helper, ["edl.json"], cwd=Path(tmp), env={})
        return raised.exception

    def test_helper_failure_carries_the_last_lines_of_its_stderr(self):
        lines = [f"line {index:02d}" for index in range(30)]
        error = self._run_failing_helper("\n".join(lines) + "\n")
        self.assertEqual(error.code, "upstream-helper-failed")
        message = str(error)
        self.assertTrue(message.startswith("helper 执行失败: render.py (exit=1)\n"))
        # 只带末尾 20 行,顺序不变。
        self.assertEqual(message.split("\n", 1)[1].splitlines(), lines[-_HELPER_STDERR_TAIL_LINES:])

    def test_helper_failure_tail_is_byte_limited_on_character_boundaries(self):
        # 每行 101 个汉字(303 字节),10 行远超 1500 字节:截断后须 ≤1500 字节、仍是原文的后缀(不切在汉字中间)。
        text = "\n".join("甲" * 100 + "乙" for _ in range(10))
        error = self._run_failing_helper(text)
        tail = str(error).split("\n", 1)[1]
        encoded = tail.encode("utf-8")
        self.assertLessEqual(len(encoded), _HELPER_STDERR_TAIL_BYTES)
        self.assertGreaterEqual(len(encoded), _HELPER_STDERR_TAIL_BYTES - 2)
        self.assertTrue(text.endswith(tail))
        self.assertEqual(set(tail) - {"甲", "乙", "\n"}, set())

    def test_helper_failure_tail_redacts_tokens_and_keys(self):
        stderr = (
            "Traceback (most recent call last):\n"
            "Authorization: Bearer abc123def456\n"
            "api_key=sk-ABCDEFGHIJKLMNOPQRSTUVWXYZ\n"
            "token: hunter2\n"
            "subprocess.CalledProcessError: Command '['ffmpeg']' returned non-zero exit status 234."
        )
        message = str(self._run_failing_helper(stderr))
        for secret in ("abc123def456", "sk-ABCDEFGHIJKLMNOPQRSTUVWXYZ", "hunter2"):
            self.assertNotIn(secret, message)
        self.assertIn("Authorization: Bearer [已隐藏]", message)
        self.assertIn("api_key=[已隐藏]", message)
        self.assertIn("token: [已隐藏]", message)
        self.assertIn("returned non-zero exit status 234.", message)

    def test_helper_failure_without_stderr_keeps_the_plain_message(self):
        error = self._run_failing_helper("")
        self.assertEqual(str(error), "helper 执行失败: render.py (exit=1)")
        error_none = self._run_failing_helper(None)  # type: ignore[arg-type]
        self.assertEqual(str(error_none), "helper 执行失败: render.py (exit=1)")

    def test_helper_failure_tail_redacts_prefixed_quoted_and_json_secrets(self):
        # 评审建议项(0101):下划线前缀的键名、键值带引号的 JSON/字典写法,以前全漏。
        secrets = [
            "abc123DEF456ghi789", "a1b2c3.d4e5f6g7h8", "zzzzzzzzzzzz", "AIzaSyA-xxxxxxxxxxxxxxxxxxx",
            "qwertyuiop12345", "abcdef123456", "abcdefgh1234", "AKIAIOSFODNN7EXAMPLE",
        ]
        stderr = "\n".join([
            "OPENAI_API_KEY=abc123DEF456ghi789",
            "ZHIPU_API_KEY: a1b2c3.d4e5f6g7h8",
            "MY_TOKEN=zzzzzzzzzzzz",
            "GEMINI_API_KEY=AIzaSyA-xxxxxxxxxxxxxxxxxxx",
            '{"api_key": "qwertyuiop12345", "Authorization": "Bearer abcdef123456"}',
            '{"token": "abcdefgh1234"}',
            "'xi-api-key': 'AKIAIOSFODNN7EXAMPLE'",
        ])
        message = str(self._run_failing_helper(stderr))
        for secret in secrets:
            self.assertNotIn(secret, message)
        self.assertEqual(
            message.split("\n", 1)[1].splitlines(),
            [
                "OPENAI_API_KEY=[已隐藏]",
                "ZHIPU_API_KEY: [已隐藏]",
                "MY_TOKEN=[已隐藏]",
                "GEMINI_API_KEY=[已隐藏]",
                '{"api_key": [已隐藏], "Authorization": [已隐藏]}',
                '{"token": [已隐藏]}',
                "'xi-api-key': [已隐藏]",
            ],
        )

    def test_helper_failure_tail_redacts_more_key_names_and_spaced_quoted_values(self):
        # 二轮评审建议项(0101):SECRET_KEY / AWS_SECRET_ACCESS_KEY / SigningSecret / private_key / sessionid / jwt
        # 以前漏网;password="p@ss w0rd" 只打掉前半。
        secrets = [
            "s3cr3t-value-123456", "wJalrXUtnFEMI/K7MDENG/bPxRfiCY", "signing-secret-xyz789",
            "BEGIN_PRIVATE_KEY_BODY", "abcdefghijklmnopqrst", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9", "p@ss w0rd",
        ]
        stderr = "\n".join([
            "SECRET_KEY=s3cr3t-value-123456",
            "AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCY",
            "SigningSecret=signing-secret-xyz789",
            "private_key=BEGIN_PRIVATE_KEY_BODY",
            "sessionid=abcdefghijklmnopqrst",
            "jwt=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9",
            'password="p@ss w0rd"',
            "--token=cli-style-token-value",
        ])
        message = str(self._run_failing_helper(stderr))
        for secret in secrets:
            self.assertNotIn(secret, message)
        self.assertEqual(
            message.split("\n", 1)[1].splitlines(),
            [
                "SECRET_KEY=[已隐藏]",
                "AWS_SECRET_ACCESS_KEY=[已隐藏]",
                "SigningSecret=[已隐藏]",
                "private_key=[已隐藏]",
                "sessionid=[已隐藏]",
                "jwt=[已隐藏]",
                "password=[已隐藏]",
                "--token=[已隐藏]",
            ],
        )

    def test_helper_failure_redaction_stays_linear_on_pathological_input(self):
        # 二轮评审建议项(0101):前缀放开时 "a_a_a_…" 40KB 要跑 12 秒以上;前缀限长限次后应是毫秒级。
        for filler in ("a_" * 20000, "a_" * 20000 + "=x", "token-x-" * 5000):
            started = time.perf_counter()
            tail = _stderr_tail(filler + "\nOPENAI_API_KEY=abc123DEF456")
            elapsed = time.perf_counter() - started
            self.assertLess(elapsed, 2.0, f"{filler[:12]}… took {elapsed:.2f}s")
            self.assertTrue(tail.endswith("OPENAI_API_KEY=[已隐藏]"))

    def test_helper_failure_tail_leaves_non_secrets_alone(self):
        stderr = "tokenizer=/cache/tokenizers/x.json max_tokens=512 KeyError: 'token'"
        self.assertEqual(str(self._run_failing_helper(stderr)).split("\n", 1)[1], stderr)

    def test_helper_failure_tail_is_capped_after_redaction(self):
        # 先打码再截:每条 `token=<1 字节>` 打码后变成 11 字节的 [已隐藏],先截后打码会把 1455 字节的输入撑到 3000 多。
        secrets = " ".join(f"token={chr(97 + index % 26)}" for index in range(40))
        stderr = secrets + " " + "x" * (1455 - len(secrets) - 1)
        self.assertEqual(len(stderr.encode("utf-8")), 1455)
        tail = str(self._run_failing_helper(stderr)).split("\n", 1)[1]
        self.assertLessEqual(len(tail.encode("utf-8")), _HELPER_STDERR_TAIL_BYTES)
        self.assertNotRegex(tail, r"token=[a-z]\b")
        self.assertIn("[已隐藏]", tail)

    def test_run_helper_decodes_leniently_so_one_bad_byte_cannot_drop_the_tail(self):
        # 中文 Windows(cp936)下 helper stderr 混进一个非 GBK 字节,strict 解码会在 communicate 里抛 UnicodeDecodeError。
        seen: dict[str, object] = {}

        def fake_run(*_args, **kwargs):
            seen.update(kwargs)
            raise subprocess.CalledProcessError(1, ["python", "render.py"], output="", stderr="CalledProcessError: exit status 234.")

        with tempfile.TemporaryDirectory() as tmp:
            helper = Path(tmp) / "render.py"
            helper.write_text("# helper\n", encoding="utf-8")
            with patch("video_use.adapter_shared.subprocess.run", side_effect=fake_run):
                with self.assertRaises(VideoUseAdapterError) as raised:
                    _run_helper(helper, ["edl.json"], cwd=Path(tmp), env={})
        self.assertEqual(seen.get("errors"), "replace")
        self.assertTrue(seen.get("text"))
        self.assertIn("exit status 234.", str(raised.exception))


if __name__ == "__main__":
    unittest.main()
