# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""MyMusicGen 契约测试(1216 音乐/音效生成改走引擎;源码位 sidecar 零引擎依赖,
纯逻辑直测;真推理路径不单测,归实弹阶段在 Windows 引擎里冒烟)。

锁:注册面(双表+子组类目+终输出节点)/输入面(prompt·seconds·mode 必填,
seed·filename_stem·model_dir 选填)/模型目录解析(三个模型家目录依次找、
同仓库多快照优先 main 且不随遍历顺序变、稀疏快照与 .incomplete 不算数、
显式目录两种形态)/与应用引擎同参(时长钳制、token 换算、音效提示词包装、
尾部静音裁剪、16-bit 单声道 WAV 头)/缺模型先报错不碰 torch(错误串带固定
标记供主进程映射)/输出文件不撞名/状态载荷/懒加载纪律(AST 静态锁)。
"""

from __future__ import annotations

import ast
import struct
import sys
import types
from pathlib import Path

import numpy as np
import pytest

from comfyui.my_nodes import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS
from comfyui.my_nodes.nodes import my_music_gen as music
from comfyui.my_nodes.nodes.my_music_gen import MyMusicGen

_MODULE = Path(__file__).resolve().parent.parent / "nodes" / "my_music_gen.py"

# 重依赖清单:这些库只准在函数体内 import(模块级出现即违约)
_HEAVY_ROOTS = {"torch", "transformers", "numpy", "folder_paths", "comfy"}


def _module_level_heavy_imports(path: Path) -> list[str]:
    """AST 静态检查:重依赖 import 是否全部位于函数体内部。"""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    offenders: list[str] = []
    for node in tree.body:  # 只看模块顶层
        if isinstance(node, ast.Import):
            offenders += [alias.name for alias in node.names if alias.name.split(".")[0] in _HEAVY_ROOTS]
        elif isinstance(node, ast.ImportFrom) and node.module and node.module.split(".")[0] in _HEAVY_ROOTS:
            offenders.append(node.module)
    return offenders


def _complete_snapshot(snapshot: Path, weight: str = "model.safetensors") -> Path:
    snapshot.mkdir(parents=True)
    (snapshot / "config.json").write_text("{}", encoding="utf-8")
    (snapshot / "preprocessor_config.json").write_text("{}", encoding="utf-8")
    (snapshot / weight).write_bytes(b"w" * 8)
    return snapshot


# ── 注册面与输入面 ────────────────────────────────────────────

def test_registry_lists_node_in_sound_subgroup():
    assert NODE_CLASS_MAPPINGS["MyMusicGen"] is MyMusicGen
    assert NODE_DISPLAY_NAME_MAPPINGS["MyMusicGen"] == "漫影 音乐/音效生成"
    assert MyMusicGen.CATEGORY == "漫影/声音"
    assert MyMusicGen.OUTPUT_NODE is True
    assert MyMusicGen.FUNCTION == "generate"
    assert MyMusicGen.RETURN_TYPES == ()


def test_input_surface_matches_the_client_graph():
    spec = MyMusicGen.INPUT_TYPES()
    assert set(spec["required"]) == {"prompt", "seconds", "mode"}
    assert set(spec["optional"]) == {"seed", "filename_stem", "model_dir"}
    assert tuple(spec["required"]["mode"][0]) == ("music", "sfx")
    seconds = spec["required"]["seconds"][1]
    assert (seconds["min"], seconds["max"]) == (0.5, 60.0)


def test_heavy_imports_stay_lazy():
    assert _module_level_heavy_imports(_MODULE) == []


# ── 模型目录解析 ──────────────────────────────────────────────

@pytest.mark.parametrize("order", [["main", "zzzz-complete-revision"], ["zzzz-complete-revision", "main"]])
def test_find_model_snapshot_prefers_main_whatever_the_directory_order(tmp_path: Path, order: list[str]):
    snapshots = tmp_path / "TTS" / music.REPO_DIR_NAME / "snapshots"
    for name in order:
        _complete_snapshot(snapshots / name)
    assert music.find_model_snapshot(tmp_path) == str(snapshots / "main")


def test_find_model_snapshot_skips_sparse_and_incomplete(tmp_path: Path):
    repo = tmp_path / "sfx" / music.REPO_DIR_NAME
    snapshots = repo / "snapshots"
    _complete_snapshot(snapshots / "rev-complete")
    sparse = snapshots / "rev-sparse"
    sparse.mkdir()
    (sparse / "config.json").write_text("{}", encoding="utf-8")
    assert music.find_model_snapshot(tmp_path) == str(snapshots / "rev-complete")

    # 下载中途:blobs 里有 .incomplete,整个仓库缓存不算数
    (repo / "blobs").mkdir()
    (repo / "blobs" / "abc.incomplete").write_bytes(b"")
    assert music.find_model_snapshot(tmp_path) is None


def test_find_model_snapshot_requires_weight_with_known_prefix(tmp_path: Path):
    snapshot = _complete_snapshot(tmp_path / "audio" / music.REPO_DIR_NAME / "snapshots" / "main", weight="compression_state_dict.bin")
    assert music.find_model_snapshot(tmp_path) is None
    (snapshot / "pytorch_model.bin").write_bytes(b"w" * 8)
    assert music.find_model_snapshot(tmp_path) == str(snapshot)


@pytest.mark.parametrize("weight", ["model.safetensors", "pytorch_model.bin", "model.pt", "model.pth", "model.npz", "model.onnx"])
def test_find_model_snapshot_accepts_every_app_weight_suffix(tmp_path: Path, weight: str):
    # 与应用 model_cache_core.DEFAULT_WEIGHT_EXTENSIONS 同清单:引擎与应用对「模型全不全」的判定不能一个过一个不过
    snapshot = _complete_snapshot(tmp_path / "sfx" / music.REPO_DIR_NAME / "snapshots" / "main", weight=weight)
    assert music.find_model_snapshot(tmp_path) == str(snapshot)


def test_find_model_snapshot_searches_families_in_order(tmp_path: Path):
    root = tmp_path
    tts_snapshot = _complete_snapshot(root / "TTS" / music.REPO_DIR_NAME / "snapshots" / "main")
    assert music.find_model_snapshot(root) == str(tts_snapshot)
    sfx_snapshot = _complete_snapshot(root / "sfx" / music.REPO_DIR_NAME / "snapshots" / "main")
    assert music.find_model_snapshot(root) == str(sfx_snapshot)
    audio_snapshot = _complete_snapshot(root / "audio" / music.REPO_DIR_NAME / "snapshots" / "main")
    assert music.find_model_snapshot(root) == str(audio_snapshot)


def test_resolve_model_snapshot_accepts_explicit_snapshot_and_repo_cache(tmp_path: Path):
    snapshot = _complete_snapshot(tmp_path / "somewhere" / "main")
    assert music.resolve_model_snapshot(str(snapshot)) == str(snapshot)
    repo = tmp_path / "cache" / music.REPO_DIR_NAME
    _complete_snapshot(repo / "snapshots" / "main")
    assert music.resolve_model_snapshot(str(repo)) == str(repo / "snapshots" / "main")
    assert music.resolve_model_snapshot(str(tmp_path / "missing")) is None


def test_resolve_model_snapshot_without_engine_reports_missing(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setitem(sys.modules, "folder_paths", None)  # import 即 ImportError(sidecar 源码位同款)
    monkeypatch.chdir(tmp_path)
    assert music.resolve_model_snapshot("") is None


class _FakeFolderPaths:
    """folder_paths 桩:get_folder_paths 按族给路径(应用 extra_model_paths.yaml 映射的形状)。"""

    def __init__(self, folders: dict[str, list[str]], models_dir: str):
        self._folders = folders
        self.models_dir = models_dir

    def get_folder_paths(self, family: str) -> list[str]:
        return self._folders.get(family, [])


def test_engine_models_roots_collect_every_registered_root_in_order(tmp_path: Path):
    real_root = tmp_path / "data" / "comfyui" / "models"
    builtin = tmp_path / "ComfyUI" / "models"
    # 1216 Windows 实证:族路径清单里 ComfyUI 自带的空夹排在前面、应用映射的排在后面
    fake = _FakeFolderPaths({"checkpoints": [str(builtin / "checkpoints"), str(real_root / "checkpoints")]}, str(builtin))
    assert music.engine_models_roots(fake) == [str(builtin), str(real_root)]
    assert music.engine_models_roots(_FakeFolderPaths({"text_encoders": [str(real_root / "text_encoders")]}, str(builtin))) == [
        str(real_root), str(builtin)]
    assert music.engine_models_roots(_FakeFolderPaths({}, str(builtin))) == [str(builtin)]


def test_resolve_model_snapshot_searches_every_root_not_only_the_first(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    real_root = tmp_path / "data" / "comfyui" / "models"
    builtin = tmp_path / "ComfyUI" / "models"  # 自带夹:空的,却排在族路径清单最前
    (builtin / "checkpoints").mkdir(parents=True)
    snapshot = _complete_snapshot(real_root / "TTS" / music.REPO_DIR_NAME / "snapshots" / "main")
    monkeypatch.setitem(
        sys.modules, "folder_paths",
        _FakeFolderPaths({"checkpoints": [str(builtin / "checkpoints"), str(real_root / "checkpoints")]}, str(builtin)),
    )

    assert music.resolve_model_snapshot("") == str(snapshot)
    payload = music.status_payload(music.engine_models_roots(sys.modules["folder_paths"]))
    assert payload["modelReady"] is True and payload["modelDir"] == str(snapshot)
    assert music.engine_models_roots(sys.modules["folder_paths"]) == [str(builtin), str(real_root)]


def test_generate_reports_missing_model_before_touching_torch(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    def _must_not_load(*_args, **_kwargs):
        raise AssertionError("缺模型时不得加载模型")

    monkeypatch.setattr(music, "_get_model", _must_not_load)
    torch_loaded_before = "torch" in sys.modules
    with pytest.raises(RuntimeError, match=music.MODEL_MISSING_MARKER) as caught:
        MyMusicGen().generate("钢琴曲", seconds=15, mode="music", model_dir=str(tmp_path / "nope"))
    assert "引擎地址" in str(caught.value)
    assert ("torch" in sys.modules) is torch_loaded_before


def test_generate_rejects_unknown_mode_and_empty_prompt(tmp_path: Path):
    node = MyMusicGen()
    with pytest.raises(ValueError, match="未知的生成模式"):
        node.generate("x", mode="song")
    with pytest.raises(ValueError, match="提示词不能为空"):
        node.generate("   ")


# ── 与应用引擎同参 ──────────────────────────────────────────────

def test_durations_clamp_per_family():
    assert music.clamp_seconds("music", 30) == 30
    assert music.clamp_seconds("music", 0.1) == 0.5
    assert music.clamp_seconds("music", 999) == 60.0
    assert music.clamp_seconds("sfx", 30) == 5.0
    assert music.clamp_seconds("sfx", 0.1) == 0.5
    assert music.clamp_seconds("sfx", float("nan")) == 0.5
    assert music.clamp_seconds("sfx", "abc") == 0.5


def test_tokens_match_the_app_engines():
    # music:int(51 × max(1, seconds))
    assert music.tokens_for("music", 15.0) == 765
    assert music.tokens_for("music", 0.5) == 51
    # sfx:max(64, int(51 × seconds))
    assert music.tokens_for("sfx", 2.0) == 102
    assert music.tokens_for("sfx", 0.5) == 64
    assert music.tokens_for("sfx", 5.0) == 255


def test_sfx_prompt_is_wrapped_and_music_prompt_is_untouched():
    assert music.build_prompt("music", "  calm piano  ") == "calm piano"
    assert music.build_prompt("sfx", "  金属撞击声 ") == (
        "a single short sound effect: 金属撞击声 (no music, no melody, dry one-shot)")


def test_tail_silence_is_trimmed_with_fifty_milliseconds_pad():
    rate = 1000
    waveform = np.concatenate([np.full(100, 0.5), np.full(400, 1e-6)])
    trimmed = music.trim_tail_silence(waveform, rate)
    assert len(trimmed) == 100 - 1 + 50
    silence = np.zeros(100)
    assert len(music.trim_tail_silence(silence, rate)) == 100


def test_wav_bytes_is_sixteen_bit_mono_pcm():
    rate = 32000
    samples = np.linspace(-1.0, 1.5, 100)
    blob = music.wav_bytes(samples, rate)
    assert blob[:4] == b"RIFF" and blob[8:12] == b"WAVE" and blob[12:16] == b"fmt " and blob[36:40] == b"data"
    assert struct.unpack("<I", blob[4:8])[0] == len(blob) - 8
    fmt_channels, fmt_rate, _byte_rate, _block_align, fmt_bits = struct.unpack("<HHIIH", blob[22:36])
    assert (fmt_channels, fmt_rate, fmt_bits) == (1, rate, 16)
    assert struct.unpack("<I", blob[40:44])[0] == 200
    decoded = np.frombuffer(blob[44:], dtype="<i2")
    assert decoded[-1] == 32767  # 越界钳到上限
    assert decoded[0] == -32767


def test_output_path_is_unique_under_my_audio(tmp_path: Path):
    first, name, subfolder = music.unique_output_path(str(tmp_path), "sfx_42")
    assert subfolder == "my-audio"
    assert name == "sfx_42.wav"
    assert first.replace("\\", "/").endswith("my-audio/sfx_42.wav")
    Path(first).write_bytes(b"")
    second, name2, _ = music.unique_output_path(str(tmp_path), "sfx_42")
    assert name2 == "sfx_42_1.wav" and second != first


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("sfx_1736_42", "sfx_1736_42"),
        ("我的音乐 01", "我的音乐_01"),
        ("../../escape", "escape"),
        ("..\\..\\escape", "escape"),
        ("a/b:c", "a_b_c"),
        ("", "fallback"),
        ("..", "fallback"),
        ("CON", "_CON"),
        ("com\u00b9", "_com\u00b9"),  # 带上标的设备名 Windows 同样保留
        ("x" * 100, "x" * music.STEM_MAX_CHARS),
        # 长度按 UTF-8 字节封顶:80 个增补平面字母有 320 字节,Linux/Mac 引擎会报文件名过长
        ("\U0001d400" * 100, "\U0001d400" * (music.STEM_MAX_BYTES // 4)),
    ],
)
def test_safe_stem_drops_path_characters(raw: str, expected: str):
    # 引擎监听在局域网上,主干来自请求体:路径跳转、分隔符、盘符一律洗掉
    assert music.safe_stem(raw, "fallback") == expected
    assert len(music.safe_stem(raw, "fallback").encode("utf-8")) <= music.STEM_MAX_BYTES


class _FakeTensor:
    """够用的张量桩:节点只做 [0, 0].cpu().numpy()。"""

    def __init__(self, array):
        self._array = array

    def __getitem__(self, item):
        return _FakeTensor(self._array[item])

    def cpu(self):
        return self

    def numpy(self):
        return self._array


def test_generate_keeps_the_output_inside_my_audio(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    output_root = tmp_path / "output"
    snapshot = _complete_snapshot(tmp_path / "TTS" / music.REPO_DIR_NAME / "snapshots" / "main")
    fake_model = types.SimpleNamespace(config=types.SimpleNamespace(audio_encoder=types.SimpleNamespace(sampling_rate=32000)))
    monkeypatch.setitem(
        sys.modules, "folder_paths",
        types.SimpleNamespace(get_output_directory=lambda: str(output_root)),
    )
    monkeypatch.setattr(music, "pick_device", lambda: "cpu")
    monkeypatch.setattr(music, "_get_model", lambda _dir: (object(), fake_model))
    monkeypatch.setattr(music, "_generate_on_device", lambda *_args: _FakeTensor(np.zeros((1, 1, 3200))))
    monkeypatch.setattr(music, "_release_device", lambda _model, _device: None)

    ui = MyMusicGen().generate("钢琴曲", seconds=5, mode="music", filename_stem="..\\..\\escape", model_dir=str(snapshot))["ui"]

    written = sorted(path.relative_to(output_root).as_posix() for path in output_root.rglob("*.wav"))
    assert written == ["my-audio/escape.wav"]
    assert ui["audio"] == [{"filename": "escape.wav", "subfolder": "my-audio", "type": "output"}]
    assert ui["myAudioMeta"][0]["samplingRate"] == 32000 and ui["myAudioMeta"][0]["mode"] == "music"


def test_status_payload_reports_model_presence(tmp_path: Path):
    # 只回三项:找过的根目录清单(带系统用户名的绝对路径)不外报
    assert music.status_payload(tmp_path, device="cuda") == {"modelReady": False, "modelDir": None, "device": "cuda"}
    snapshot = _complete_snapshot(tmp_path / "TTS" / music.REPO_DIR_NAME / "snapshots" / "main")
    assert music.status_payload(tmp_path, device="cuda") == {
        "modelReady": True, "modelDir": str(snapshot), "device": "cuda"}


def test_missing_model_message_tells_the_user_where_to_look():
    message = music.model_missing_message("")
    assert message.startswith(music.MODEL_MISSING_MARKER)
    assert "设置" in message and "引擎地址" in message
    assert "E:" not in message and "/Users/" not in message
