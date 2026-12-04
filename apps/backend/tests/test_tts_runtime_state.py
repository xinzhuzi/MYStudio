from __future__ import annotations

import unittest

from tts.runtime_state import RuntimeState


class _NullStore:
    """活跃任务表与 RuntimeStore 无关;此处只需占位。"""


class TtsRuntimeStateTest(unittest.TestCase):
    def setUp(self):
        self.state = RuntimeState(_NullStore())  # type: ignore[arg-type]
        self.addCleanup(self._stop_worker)

    def _stop_worker(self):
        self.state.inference_queue.put(None)
        self.state._inference_thread.join(timeout=5)

    def test_failed_generation_leaves_active_table_and_releases_text(self):
        # 一整章台词级别的正文;失败后不得继续驻留内存。
        long_text = "逐镜对白" * 20000
        self.state.start_generation("g-failed", "profile-1", long_text)
        self.assertTrue(self.state.is_generation_active("g-failed"))

        self.state.finish_generation("g-failed", "provider timeout")

        self.assertEqual(self.state.active_generations(), [])
        self.assertFalse(self.state.is_generation_active("g-failed"))
        self.assertNotIn("g-failed", self.state.generations)

    def test_completed_generation_leaves_active_table(self):
        self.state.start_generation("g-ok", "profile-1", "逐镜对白")

        self.state.finish_generation("g-ok")

        self.assertEqual(self.state.active_generations(), [])
        self.assertFalse(self.state.is_generation_active("g-ok"))

    def test_active_generations_reports_only_running_tasks(self):
        self.state.start_generation("g-running", "profile-1", "逐镜对白")
        self.state.start_generation("g-done", "profile-1", "逐镜对白")
        self.state.finish_generation("g-done")

        active = self.state.active_generations()

        self.assertEqual([task["task_id"] for task in active], ["g-running"])
        self.assertTrue(all(task["status"] == "generating" for task in active))

    def test_failed_generation_can_be_started_again(self):
        self.state.start_generation("g-retry", "profile-1", "逐镜对白")
        self.state.finish_generation("g-retry", "provider timeout")

        self.state.start_generation("g-retry", "profile-1", "逐镜对白")

        self.assertTrue(self.state.is_generation_active("g-retry"))
        self.assertEqual(len(self.state.active_generations()), 1)

    def test_finishing_unknown_generation_is_a_noop(self):
        self.state.finish_generation("g-missing", "late failure")

        self.assertEqual(self.state.active_generations(), [])


if __name__ == "__main__":
    unittest.main()
