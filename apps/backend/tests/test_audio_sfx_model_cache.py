from __future__ import annotations

import os
import tempfile
import unittest
from contextlib import contextmanager
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest.mock import MagicMock, patch

import numpy as np
from engines.audio_engine.generate import AudioGenError, generate_music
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


# 1216 Windows 实况:缓存里出现了 refs/main,指向这个提交号;它的快照目录里只有 preprocessor_config.json
# 一个文件(索引是哪次调用写下的没查明)。
SPARSE_REVISION = "4c8334b02c6ec4e8664a91979669a501ec497792"


def make_sparse_revision_snapshot(root: Path, revision: str = SPARSE_REVISION) -> None:
    repo_cache = root / "models--facebook--musicgen-small"
    sparse = repo_cache / "snapshots" / revision
    sparse.mkdir(parents=True)
    (sparse / "preprocessor_config.json").write_text("{}", encoding="utf-8")
    refs = repo_cache / "refs"
    refs.mkdir(parents=True, exist_ok=True)
    (refs / "main").write_text(revision, encoding="utf-8")


def make_complete_revision_snapshot(root: Path, revision: str) -> None:
    """HF 原生布局那种提交号目录,里面也是一套齐全的文件。"""
    snapshot = root / "models--facebook--musicgen-small" / "snapshots" / revision
    snapshot.mkdir(parents=True)
    (snapshot / "config.json").write_text("{}", encoding="utf-8")
    (snapshot / "preprocessor_config.json").write_text("{}", encoding="utf-8")
    (snapshot / "pytorch_model.bin").write_bytes(b"weights")


@contextmanager
def isolated_caches(root: Path, **env: str):
    """把候选缓存目录全部指到临时夹里的空目录,只留调用方显式给的那几个:
    HF_HUB_CACHE、HF_HOME 走环境变量;用户主目录下的默认缓存目录改 Path.home。
    断言「未下载」的负向用例必须用它——否则在真缓存里有这个模型的机器上会误红。"""
    empty = root / "unused-caches"
    empty.mkdir(parents=True, exist_ok=True)
    values = {"HF_HUB_CACHE": str(empty), "HF_HOME": str(empty), **env}
    with patch.dict("os.environ", values, clear=False), patch.object(Path, "home", return_value=empty):
        # 调用方没给的那一族专用目录从环境里摘掉,不吃本机环境里可能设着的
        for family_env in ("MYSTUDIO_AUDIO_MODEL_DIR", "MYSTUDIO_SFX_MODEL_DIR"):
            if family_env not in env:
                os.environ.pop(family_env, None)
        yield


def snapshot_iterdir_in_order(snapshots_dir: Path, names: list[str]):
    """返回一个替换 Path.iterdir 的函数:只给快照目录指定遍历顺序(names 在前的先出),别的目录照原样。"""
    original_iterdir = Path.iterdir

    def ordered(self: Path):
        entries = list(original_iterdir(self))
        if self == snapshots_dir:
            return iter(sorted(entries, key=lambda path: names.index(path.name)))
        return iter(entries)

    return ordered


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
            with isolated_caches(root, MYSTUDIO_AUDIO_MODEL_DIR=str(root)):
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
            with isolated_caches(
                audio_root,
                MYSTUDIO_AUDIO_MODEL_DIR=str(audio_root),
                MYSTUDIO_SFX_MODEL_DIR=str(sfx_root),
            ):
                self.assertIsNone(find_cached_sfx_model(("facebook/musicgen-small",)))

    def test_audio_route_does_not_consume_tts_cache_env(self):
        with tempfile.TemporaryDirectory() as tts_tmp:
            tts_root = Path(tts_tmp)
            make_snapshot(tts_root, complete=True)
            with isolated_caches(
                tts_root,
                MANYING_TTS_MODELS_DIR=str(tts_root),
                VOICEBOX_MODELS_DIR=str(tts_root),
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
                    self.assertIs(from_pretrained.call_args.kwargs.get("local_files_only"), True)

    def test_find_cached_audio_model_returns_complete_snapshot_dir_beside_sparse_revision(self):
        with tempfile.TemporaryDirectory() as audio_tmp:
            audio_root = Path(audio_tmp)
            make_snapshot(audio_root, complete=True)
            make_sparse_revision_snapshot(audio_root)
            with patch.dict("os.environ", {"MYSTUDIO_AUDIO_MODEL_DIR": str(audio_root)}, clear=False):
                cached = find_cached_audio_model(("facebook/musicgen-small",))
            self.assertIsNotNone(cached)
            repo_cache = audio_root / "models--facebook--musicgen-small"
            self.assertEqual(
                set(cached),
                {"repo_id", "cache_dir", "repo_cache_dir", "snapshot_dir", "size_mb"},
            )
            self.assertEqual(cached["snapshot_dir"], str(repo_cache / "snapshots" / "main"))

    def test_generate_music_loads_from_snapshot_dir_instead_of_repo_id(self):
        with tempfile.TemporaryDirectory() as audio_tmp, tempfile.TemporaryDirectory() as out_tmp:
            audio_root = Path(audio_tmp)
            make_snapshot(audio_root, complete=True)
            make_sparse_revision_snapshot(audio_root)
            snapshot_dir = str(
                audio_root / "models--facebook--musicgen-small" / "snapshots" / "main"
            )
            fake_transformers, fake_torch = make_fake_transformers_and_torch()
            with (
                patch.dict("os.environ", {"MYSTUDIO_AUDIO_MODEL_DIR": str(audio_root)}, clear=False),
                patch.dict("sys.modules", {"transformers": fake_transformers, "torch": fake_torch}),
            ):
                result = generate_music("calm piano", str(Path(out_tmp) / "out.wav"), seconds=1.0)
            self.assertEqual(result["status"], "accepted")
            for name in ("AutoProcessor", "MusicgenForConditionalGeneration"):
                with self.subTest(loader=name):
                    from_pretrained = getattr(fake_transformers, name).from_pretrained
                    self.assertEqual(from_pretrained.call_count, 1)
                    self.assertEqual(from_pretrained.call_args.args, (snapshot_dir,))
                    self.assertIs(from_pretrained.call_args.kwargs.get("local_files_only"), True)

    def test_generate_music_reports_model_not_downloaded_with_only_sparse_revision(self):
        with tempfile.TemporaryDirectory() as audio_tmp:
            audio_root = Path(audio_tmp)
            make_sparse_revision_snapshot(audio_root)
            with (
                isolated_caches(audio_root, MYSTUDIO_AUDIO_MODEL_DIR=str(audio_root)),
                self.assertRaises(AudioGenError) as caught,
            ):
                generate_music("calm piano", str(audio_root / "out.wav"), seconds=1.0)
            self.assertEqual(caught.exception.code, "model-not-downloaded")
            self.assertFalse((audio_root / "out.wav").exists())

    def test_audio_route_vetoes_an_interrupted_blob_download(self):
        with tempfile.TemporaryDirectory() as audio_tmp:
            audio_root = Path(audio_tmp)
            make_snapshot(audio_root, complete=True)
            incomplete = audio_root / "models--facebook--musicgen-small" / "blobs" / "model.safetensors.incomplete"
            incomplete.parent.mkdir(parents=True)
            incomplete.write_bytes(b"partial")
            with isolated_caches(audio_root, MYSTUDIO_AUDIO_MODEL_DIR=str(audio_root)):
                self.assertIsNone(find_cached_audio_model(("facebook/musicgen-small",)))

    def test_prefers_the_downloader_written_main_snapshot_whatever_the_directory_order(self):
        # 同仓库两个快照都过检(下载器写的 main + 一个提交号目录):取 main。文件系统的遍历顺序各机器不同
        # (1216 实测本机是提交号目录在前),两种顺序都试。
        finders = {
            "audio": (find_cached_audio_model, "MYSTUDIO_AUDIO_MODEL_DIR"),
            "sfx": (find_cached_sfx_model, "MYSTUDIO_SFX_MODEL_DIR"),
        }
        names = ["zzzz-complete-revision", "main"]
        for family, (find_cached, env_name) in finders.items():
            for order in (names, list(reversed(names))):
                with self.subTest(family=family, order=order), tempfile.TemporaryDirectory() as tmp:
                    root = Path(tmp)
                    make_snapshot(root, complete=True)
                    make_complete_revision_snapshot(root, "zzzz-complete-revision")
                    snapshots_dir = root / "models--facebook--musicgen-small" / "snapshots"
                    with (
                        patch.object(Path, "iterdir", snapshot_iterdir_in_order(snapshots_dir, order)),
                        isolated_caches(root, **{env_name: str(root)}),
                    ):
                        cached = find_cached(("facebook/musicgen-small",))
                    self.assertEqual(cached["snapshot_dir"], str(snapshots_dir / "main"))

    def test_orders_the_other_snapshots_by_name_when_main_is_absent(self):
        # 没有 main 时,其余过检的快照按目录名排序取第一个,同样与遍历顺序无关。
        names = ["zzzz-complete-revision", "aaaa-complete-revision"]
        for order in (names, list(reversed(names))):
            with self.subTest(order=order), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                make_complete_revision_snapshot(root, "zzzz-complete-revision")
                make_complete_revision_snapshot(root, "aaaa-complete-revision")
                snapshots_dir = root / "models--facebook--musicgen-small" / "snapshots"
                with (
                    patch.object(Path, "iterdir", snapshot_iterdir_in_order(snapshots_dir, order)),
                    isolated_caches(root, MYSTUDIO_SFX_MODEL_DIR=str(root)),
                ):
                    cached = find_cached_sfx_model(("facebook/musicgen-small",))
                self.assertEqual(cached["snapshot_dir"], str(snapshots_dir / "aaaa-complete-revision"))

    def test_generate_sfx_reports_model_not_downloaded_when_cache_is_empty(self):
        with tempfile.TemporaryDirectory() as sfx_tmp:
            sfx_root = Path(sfx_tmp)
            output = sfx_root / "out.wav"
            with (
                isolated_caches(sfx_root, MYSTUDIO_SFX_MODEL_DIR=str(sfx_root)),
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
                isolated_caches(sfx_root, MYSTUDIO_SFX_MODEL_DIR=str(sfx_root)),
                self.assertRaises(SfxGenError) as caught,
            ):
                generate_sfx("whoosh", str(sfx_root / "out.wav"))
            self.assertEqual(caught.exception.code, "model-not-downloaded")


if __name__ == "__main__":
    unittest.main()
