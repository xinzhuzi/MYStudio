from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import MagicMock, patch

import numpy as np
from engines.audio_engine.model_cache import find_cached_audio_model
from engines.sfx_engine.generate import SfxGenError, generate_sfx
from engines.sfx_engine.model_cache import find_cached_sfx_model


def make_snapshot(root: Path, *, complete: bool, auxiliary_only: bool = False) -> None:
    snapshot = root / "models--facebook--musicgen-small" / "snapshots" / "main"
    snapshot.mkdir(parents=True)
    if complete:
        (snapshot / "config.json").write_text("{}", encoding="utf-8")
        (snapshot / "preprocessor_config.json").write_text("{}", encoding="utf-8")
        (snapshot / "model.safetensors").write_bytes(b"weights")
    if auxiliary_only:
        (snapshot / "compression_state_dict.bin").write_bytes(b"auxiliary")


# 1216 Windows 实况:下载器写好 snapshots/main/ 之后,应用第一次加载时模型库联网写下
# refs/main,指向这个提交号;它的快照目录里只有 preprocessor_config.json 一个文件。
SPARSE_REVISION = "4c8334b02c6ec4e8664a91979669a501ec497792"


def make_sparse_revision_snapshot(root: Path, revision: str = SPARSE_REVISION) -> None:
    repo_cache = root / "models--facebook--musicgen-small"
    sparse = repo_cache / "snapshots" / revision
    sparse.mkdir(parents=True)
    (sparse / "preprocessor_config.json").write_text("{}", encoding="utf-8")
    refs = repo_cache / "refs"
    refs.mkdir(parents=True, exist_ok=True)
    (refs / "main").write_text(revision, encoding="utf-8")


def make_fake_transformers_and_torch() -> tuple[ModuleType, MagicMock]:
    """transformers/torch 替身:from_pretrained 只记录入参,generate 吐一小段够写 WAV 的波形。"""
    fake_transformers = ModuleType("transformers")
    fake_transformers.AutoProcessor = MagicMock()
    fake_transformers.MusicgenForConditionalGeneration = MagicMock()
    model = fake_transformers.MusicgenForConditionalGeneration.from_pretrained.return_value
    # generate_sfx 会写 model = model.to(device):照 nn.Module.to 的语义返回自身
    model.to.return_value = model
    model.config.audio_encoder.sampling_rate = 32000
    generated = model.generate.return_value
    # generate_sfx 取的是 audio_values[0, 0].cpu().numpy()
    generated.__getitem__.return_value = SimpleNamespace(
        cpu=lambda: SimpleNamespace(numpy=lambda: np.full(1600, 0.5, dtype=np.float32))
    )
    fake_torch = MagicMock()
    fake_torch.backends.mps.is_available.return_value = False
    fake_torch.cuda.is_available.return_value = False
    return fake_transformers, fake_torch


class AudioSfxModelCacheTests(unittest.TestCase):
    def test_auxiliary_file_is_not_a_runnable_model(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            make_snapshot(root, complete=False, auxiliary_only=True)
            with patch.dict("os.environ", {"MYSTUDIO_AUDIO_MODEL_DIR": str(root)}, clear=False):
                self.assertIsNone(find_cached_audio_model(("facebook/musicgen-small",)))
                self.assertIsNone(find_cached_sfx_model(("facebook/musicgen-small",)))

    def test_config_and_model_weight_are_required_for_both_routes(self):
        with tempfile.TemporaryDirectory() as audio_tmp, tempfile.TemporaryDirectory() as sfx_tmp:
            audio_root = Path(audio_tmp)
            sfx_root = Path(sfx_tmp)
            make_snapshot(audio_root, complete=True)
            make_snapshot(sfx_root, complete=True)
            with patch.dict(
                "os.environ",
                {
                    "MYSTUDIO_AUDIO_MODEL_DIR": str(audio_root),
                    "MYSTUDIO_SFX_MODEL_DIR": str(sfx_root),
                },
                clear=False,
            ):
                self.assertIsNotNone(find_cached_audio_model(("facebook/musicgen-small",)))
                self.assertIsNotNone(find_cached_sfx_model(("facebook/musicgen-small",)))

    def test_sfx_route_does_not_consume_audio_cache_env(self):
        with tempfile.TemporaryDirectory() as audio_tmp, tempfile.TemporaryDirectory() as sfx_tmp:
            audio_root = Path(audio_tmp)
            sfx_root = Path(sfx_tmp)
            make_snapshot(audio_root, complete=True)
            with patch.dict(
                "os.environ",
                {
                    "MYSTUDIO_AUDIO_MODEL_DIR": str(audio_root),
                    "MYSTUDIO_SFX_MODEL_DIR": str(sfx_root),
                    "HF_HUB_CACHE": str(sfx_root / "unused-hf"),
                },
                clear=False,
            ):
                self.assertIsNone(find_cached_sfx_model(("facebook/musicgen-small",)))

    def test_audio_route_does_not_consume_tts_cache_env(self):
        with tempfile.TemporaryDirectory() as tts_tmp:
            tts_root = Path(tts_tmp)
            make_snapshot(tts_root, complete=True)
            with patch.dict(
                "os.environ",
                {
                    "MANYING_TTS_MODELS_DIR": str(tts_root),
                    "VOICEBOX_MODELS_DIR": str(tts_root),
                },
                clear=True,
            ):
                self.assertIsNone(find_cached_audio_model(("facebook/musicgen-small",)))

    def test_sfx_route_uses_its_dedicated_cache_env(self):
        with tempfile.TemporaryDirectory() as audio_tmp, tempfile.TemporaryDirectory() as sfx_tmp:
            audio_root = Path(audio_tmp)
            sfx_root = Path(sfx_tmp)
            make_snapshot(audio_root, complete=True)
            make_snapshot(sfx_root, complete=True)
            with patch.dict(
                "os.environ",
                {
                    "MYSTUDIO_AUDIO_MODEL_DIR": str(audio_root),
                    "MYSTUDIO_SFX_MODEL_DIR": str(sfx_root),
                },
                clear=False,
            ):
                cached = find_cached_sfx_model(("facebook/musicgen-small",))
            self.assertIsNotNone(cached)
            self.assertEqual(Path(cached["cache_dir"]), sfx_root)

    def test_find_cached_sfx_model_returns_complete_snapshot_dir_beside_sparse_revision(self):
        with tempfile.TemporaryDirectory() as sfx_tmp:
            sfx_root = Path(sfx_tmp)
            make_snapshot(sfx_root, complete=True)
            make_sparse_revision_snapshot(sfx_root)
            with patch.dict("os.environ", {"MYSTUDIO_SFX_MODEL_DIR": str(sfx_root)}, clear=False):
                cached = find_cached_sfx_model(("facebook/musicgen-small",))
            self.assertIsNotNone(cached)
            repo_cache = sfx_root / "models--facebook--musicgen-small"
            # 新键只能是 snapshot_dir 一个:字符串路径,指向完整的 main 而不是索引指向的稀疏目录
            self.assertEqual(
                set(cached),
                {"repo_id", "cache_dir", "repo_cache_dir", "snapshot_dir", "size_mb"},
            )
            self.assertIsInstance(cached["snapshot_dir"], str)
            self.assertEqual(cached["snapshot_dir"], str(repo_cache / "snapshots" / "main"))
            # 其余键照旧
            self.assertEqual(cached["repo_id"], "facebook/musicgen-small")
            self.assertEqual(cached["cache_dir"], str(sfx_root))
            self.assertEqual(cached["repo_cache_dir"], str(repo_cache))
            self.assertIsInstance(cached["size_mb"], float)

    def test_generate_sfx_loads_from_snapshot_dir_instead_of_repo_id(self):
        with tempfile.TemporaryDirectory() as sfx_tmp, tempfile.TemporaryDirectory() as out_tmp:
            sfx_root = Path(sfx_tmp)
            make_snapshot(sfx_root, complete=True)
            make_sparse_revision_snapshot(sfx_root)
            snapshot_dir = str(
                sfx_root / "models--facebook--musicgen-small" / "snapshots" / "main"
            )
            fake_transformers, fake_torch = make_fake_transformers_and_torch()
            with (
                patch.dict("os.environ", {"MYSTUDIO_SFX_MODEL_DIR": str(sfx_root)}, clear=False),
                patch.dict("sys.modules", {"transformers": fake_transformers, "torch": fake_torch}),
            ):
                result = generate_sfx("whoosh", str(Path(out_tmp) / "out.wav"))
            self.assertEqual(result["status"], "accepted")
            for name in ("AutoProcessor", "MusicgenForConditionalGeneration"):
                with self.subTest(loader=name):
                    from_pretrained = getattr(fake_transformers, name).from_pretrained
                    self.assertEqual(from_pretrained.call_count, 1)
                    # 第一个位置参数是本地快照目录,不是仓库号 facebook/musicgen-small
                    self.assertEqual(from_pretrained.call_args.args, (snapshot_dir,))

    def test_generate_sfx_reports_model_not_downloaded_when_cache_is_empty(self):
        with tempfile.TemporaryDirectory() as sfx_tmp:
            sfx_root = Path(sfx_tmp)
            output = sfx_root / "out.wav"
            with (
                patch.dict("os.environ", {"MYSTUDIO_SFX_MODEL_DIR": str(sfx_root)}, clear=False),
                self.assertRaises(SfxGenError) as caught,
            ):
                generate_sfx("whoosh", str(output))
            self.assertEqual(caught.exception.code, "model-not-downloaded")
            self.assertFalse(output.exists())

    def test_generate_sfx_reports_model_not_downloaded_with_only_sparse_revision(self):
        with tempfile.TemporaryDirectory() as sfx_tmp:
            sfx_root = Path(sfx_tmp)
            make_sparse_revision_snapshot(sfx_root)
            with (
                patch.dict("os.environ", {"MYSTUDIO_SFX_MODEL_DIR": str(sfx_root)}, clear=False),
                self.assertRaises(SfxGenError) as caught,
            ):
                generate_sfx("whoosh", str(sfx_root / "out.wav"))
            self.assertEqual(caught.exception.code, "model-not-downloaded")


if __name__ == "__main__":
    unittest.main()
