# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""漫影 音乐/音效生成(MyMusicGen,1216 音乐/音效生成改走引擎)。

为什么在引擎里做:应用原来的音乐/音效生成是主进程在本机起 Python 进程跑
MusicGen——模型必须落在本机,Mac 上就得留一份 2.4 GB 的模型(1216 用户令:
Mac 不留音乐/音效模型,模型只放 Windows)。改成引擎节点后,生成经应用现成的
/comfy/execute 提交到「当前引擎」(设置页引擎地址决定),产物经 /view 取回;
引擎队列顺带把显卡使用串行化——不会和在跑的视频任务抢显存。

与应用既有引擎逐条对齐(engines/audio_engine/generate.py、
engines/sfx_engine/generate.py,改其一须同步另一):
  music:原提示词;max_new_tokens = int(51 × max(1, seconds))
  sfx :提示词包一层「a single short sound effect: … (no music, no melody,
        dry one-shot)」;max_new_tokens = max(64, int(51 × seconds));生成后裁掉
        -60 dB 以下的尾部静音并留 50 ms 余量
  输出 16-bit 单声道 PCM WAV(手写 RIFF,不引 scipy);同提示词+同种子+同设备=同文件。

模型查找(绝不下载):引擎实际在用的 models 根目录下依次找 audio、sfx、TTS 三个模型家
目录里的 models--facebook--musicgen-small/snapshots/<快照>,优先 main;快照须同时有
config.json、preprocessor_config.json 与权重文件,blobs 里有 .incomplete 不算数(与
sfx_engine.model_cache._has_complete_model_files 同口径)。根目录不是 folder_paths.models_dir
(那是 ComfyUI 自带的空夹),而是应用登记的各模型族路径的上一级(见 engine_models_roots;1216
Windows 实证:自带夹排在族路径清单最前,必须逐个找)。
找不到就报错,错误串带固定标记 MY-MUSICGEN-MODEL-MISSING,主进程据此映射成「模型未就绪」。

显存纪律:模型在进程内只留一份,平时留在内存;每次生成才搬上显卡,生成完搬回
内存并清显存缓存——两次调用之间不占显存,不挤在跑的视频任务。显卡放不下时请
引擎卸掉它自己登记的模型(comfy.model_management)后重试一次。

包纪律同其余节点:torch/transformers/numpy/folder_paths 只在函数体内懒加载,
sidecar 源码位(无引擎根层)可导入。真推理路径不单测,归实弹阶段在引擎里冒烟。
"""

from __future__ import annotations

import contextlib
import math
import os
import struct
from pathlib import Path
from typing import Any

NODE_CLASS = "MyMusicGen"
NODE_CATEGORY = "漫影/声音"
STATUS_ROUTE = "/my-nodes/musicgen/status"

REPO_DIR_NAME = "models--facebook--musicgen-small"
# 模型家目录(09-10 模型统一家:<comfy 家>/models/<family>/),依次找
MODEL_FAMILIES = ("audio", "sfx", "TTS")
CONFIG_FILES = ("config.json", "preprocessor_config.json")
# 与应用 common/model_cache_core.DEFAULT_WEIGHT_EXTENSIONS 同清单(MusicGen 实际只用到前两种)
WEIGHT_EXTENSIONS = (".safetensors", ".bin", ".pt", ".pth", ".npz", ".onnx")
WEIGHT_PREFIXES = ("model", "pytorch_model")

# MusicGen:51 个 token ≈ 32 kHz 下的 1 秒
TOKENS_PER_SECOND = 51
MUSIC_SECONDS = (0.5, 60.0)
# 与 backend/sfx_gen/worker.py 的钳制同参
SFX_SECONDS = (0.5, 5.0)
SFX_MIN_TOKENS = 64
SFX_TAIL_SILENCE_DB = -60.0
SFX_TAIL_PAD_S = 0.05

MODES = ("music", "sfx")
OUTPUT_SUBFOLDER = "my-audio"
MODEL_MISSING_MARKER = "MY-MUSICGEN-MODEL-MISSING"

# 进程内单份模型(常驻内存;键=快照目录)
_MODEL_CACHE: dict[str, Any] = {"key": None, "processor": None, "model": None}


# ── 纯函数(单测直测,零重依赖)──────────────────────────────────────────

def clamp(value: float, low: float, high: float) -> float:
    return min(high, max(low, value))


def clamp_seconds(mode: str, seconds: Any) -> float:
    """按时长档钳制:音乐 0.5–60 秒,音效 0.5–5 秒。"""
    low, high = SFX_SECONDS if mode == "sfx" else MUSIC_SECONDS
    try:
        value = float(seconds)
    except (TypeError, ValueError):
        return low
    if math.isnan(value):
        return low
    return clamp(value, low, high)


def tokens_for(mode: str, seconds: float) -> int:
    """时长换 token 数(两族公式各自与应用引擎同参)。"""
    if mode == "sfx":
        return max(SFX_MIN_TOKENS, int(TOKENS_PER_SECOND * seconds))
    return int(TOKENS_PER_SECOND * max(1.0, seconds))


def build_prompt(mode: str, prompt: str) -> str:
    """音效域提示词约束:引导模型产出短促干净的单次事件声而非乐曲。"""
    text = str(prompt or "").strip()
    if not text:
        raise ValueError("提示词不能为空")
    if mode == "sfx":
        return f"a single short sound effect: {text} (no music, no melody, dry one-shot)"
    return text


def _snapshot_is_complete(snapshot: Path) -> bool:
    if not all((snapshot / name).is_file() for name in CONFIG_FILES):
        return False
    return any(
        file.is_file()
        and file.suffix in WEIGHT_EXTENSIONS
        and file.name.startswith(WEIGHT_PREFIXES)
        for file in snapshot.rglob("*")
    )


def _find_in_repo_cache(cache: Path) -> str | None:
    """仓库缓存目录(models--…)下找通过完整性检查的快照;找不到返回 None。

    同仓库多个快照都过检时优先取下载器写的 main,其余按目录名排序——不随
    文件系统的遍历顺序变(1216 实测本机遍历顺序不是字母序)。
    """
    if not cache.exists():
        return None
    blobs_dir = cache / "blobs"
    if blobs_dir.exists() and any(blobs_dir.glob("*.incomplete")):
        return None
    snapshots_dir = cache / "snapshots"
    if not snapshots_dir.exists():
        return None
    snapshots = sorted(
        (path for path in snapshots_dir.iterdir() if path.is_dir()),
        key=lambda path: (path.name != "main", path.name),
    )
    for snapshot in snapshots:
        if _snapshot_is_complete(snapshot):
            return str(snapshot)
    return None


def _as_roots(models_roots: Any) -> list[str]:
    """根目录参数归一:单个路径或路径清单 → 去重保序的字符串清单。"""
    if models_roots is None:
        return []
    items = [models_roots] if isinstance(models_roots, (str, os.PathLike)) else list(models_roots)
    roots: list[str] = []
    for item in items:
        text = str(item) if item else ""
        if text and text not in roots:
            roots.append(text)
    return roots


def find_model_snapshot_in_roots(models_roots: Any) -> str | None:
    """依次在每个 models 根目录下找三个模型家目录;都找不到返回 None。"""
    for root in _as_roots(models_roots):
        for family in MODEL_FAMILIES:
            hit = _find_in_repo_cache(Path(root) / family / REPO_DIR_NAME)
            if hit is not None:
                return hit
    return None


def find_model_snapshot(models_dir: str | os.PathLike[str] | None) -> str | None:
    """单个 models 根目录下依次找三个模型家目录;找不到返回 None。"""
    return find_model_snapshot_in_roots([models_dir] if models_dir else None)


# 用来反推 models 根目录的模型族:引擎一定登记了其中至少一个
ROOT_HINT_FAMILIES = ("checkpoints", "text_encoders", "loras", "vae", "diffusion_models")


def engine_models_roots(folder_paths_module: Any) -> list[str]:
    """引擎可能放模型的根目录清单(按序去重)。

    应用把各模型族映射到 <数据家>/comfyui/models/<族>/(extra_model_paths.yaml)。1216 Windows
    实证:get_folder_paths 返回的清单里 ComfyUI 自带的 models 夹排在前面、应用映射的排在后面
    (checkpoints → [ComfyUI\\models\\checkpoints, …\\漫影工作室\\comfyui\\models\\checkpoints]),
    只看第一条就会在空的自带夹里扑空。所以把每个已登记模型族路径的上一级都收进来,
    再加上 folder_paths.models_dir,逐个找。
    """
    roots: list[str] = []

    def _add(value: Any) -> None:
        text = str(value) if value else ""
        if text and text not in roots:
            roots.append(text)

    for family in ROOT_HINT_FAMILIES:
        try:
            paths = folder_paths_module.get_folder_paths(family)
        except Exception:  # noqa: BLE001 — 拿不到就换下一族
            paths = []
        for candidate in paths or []:
            _add(Path(candidate).parent if candidate else None)
    _add(getattr(folder_paths_module, "models_dir", None))
    return roots


def resolve_model_snapshot(model_dir: str = "") -> str | None:
    """model_dir 非空=用户指定的快照目录或仓库缓存目录;空=引擎 models 根目录清单自动找。"""
    text = str(model_dir or "").strip()
    if text:
        path = Path(text)
        if _snapshot_is_complete(path):
            return str(path)
        return _find_in_repo_cache(path)
    try:
        import folder_paths
    except ImportError:
        return None
    return find_model_snapshot_in_roots(engine_models_roots(folder_paths))


def trim_tail_silence(waveform: Any, sampling_rate: int) -> Any:
    """去掉 -60 dB 以下的尾部静音(保住事件本体,留 50 ms 余量);全静音原样返回。"""
    import numpy as np

    peak = float(np.max(np.abs(waveform))) or 1.0
    threshold = peak * (10 ** (SFX_TAIL_SILENCE_DB / 20))
    nonzero = np.where(np.abs(waveform) > threshold)[0]
    if len(nonzero):
        tail = min(len(waveform), int(nonzero[-1]) + int(SFX_TAIL_PAD_S * sampling_rate))
        return waveform[:tail]
    return waveform


def wav_bytes(waveform: Any, sampling_rate: int) -> bytes:
    """16-bit 单声道 PCM WAV(手写 RIFF,不引 scipy)。"""
    scaled = (waveform * 32767).clip(-32768, 32767).astype("<i2")
    data = scaled.tobytes()
    return b"".join((
        b"RIFF", struct.pack("<I", 36 + len(data)), b"WAVE",
        b"fmt ", struct.pack("<IHHIIHH", 16, 1, 1, sampling_rate, sampling_rate * 2, 2, 16),
        b"data", struct.pack("<I", len(data)), data,
    ))


# Windows 设备保留名:拿它当文件名落盘会失败,主干撞上就加下划线前缀(带上标的 ¹²³ 也是保留名)
_RESERVED_STEMS = frozenset({
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{digit}" for digit in "123456789"),
    *(f"LPT{digit}" for digit in "123456789"),
    *(f"{base}{mark}" for base in ("COM", "LPT") for mark in ("¹", "²", "³")),
})
STEM_MAX_CHARS = 80
# 文件名按 UTF-8 字节算长度上限(80 个增补平面字符有 320 字节,Linux/Mac 引擎会报文件名过长)
STEM_MAX_BYTES = 240


def safe_stem(stem: Any, fallback: str) -> str:
    """输出文件名主干清洗:只留字母数字与 - _(含中文),其余一律换成 _;洗净为空用 fallback。

    引擎监听在局域网上,主干来自请求体;不清洗的话带 .. 或分隔符的主干能把文件写出
    输出目录之外——内容虽是生成的音频,路径不该由请求方定。
    """
    cleaned = "".join(char if (char.isalnum() or char in "_-") else "_" for char in str(stem or "").strip())
    cleaned = cleaned.encode("utf-8")[:STEM_MAX_BYTES].decode("utf-8", "ignore")[:STEM_MAX_CHARS].strip("_")
    if not cleaned:
        return fallback
    if cleaned.upper() in _RESERVED_STEMS:
        cleaned = f"_{cleaned}"
    return cleaned


def unique_output_path(output_dir: str, stem: str) -> tuple[str, str, str]:
    """在输出目录 my-audio/ 下给 stem 分配不撞名的 .wav;返回 (完整路径, 文件名, 子目录)。

    stem 须已过 safe_stem(不含分隔符与路径跳转)。子目录恒正斜杠口径(Windows 引擎
    normpath 会翻成反斜杠,消费端 /view 按正斜杠传)。
    """
    folder = Path(output_dir) / OUTPUT_SUBFOLDER
    folder.mkdir(parents=True, exist_ok=True)
    candidate = f"{stem}.wav"
    counter = 1
    while (folder / candidate).exists():
        candidate = f"{stem}_{counter}.wav"
        counter += 1
    return str(folder / candidate), candidate, OUTPUT_SUBFOLDER


def model_missing_message(model_dir: str = "") -> str:
    where = f"指定的目录 {model_dir}" if str(model_dir or "").strip() else "引擎 models 目录下的 audio / sfx / TTS"
    return (
        f"{MODEL_MISSING_MARKER}: 这台引擎的{where}里没有完整的 MusicGen 模型"
        f"({REPO_DIR_NAME})。模型只放在 Windows 引擎所在的机器上;"
        "请到 设置 → 本地配置 把引擎地址切到那台引擎,或在那台机器上用应用下载模型。"
    )


def pick_device() -> str:
    import torch

    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) is not None and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def _get_model(snapshot_dir: str) -> tuple[Any, Any]:
    """取进程内那一份模型(没有就加载);一律 local_files_only,不经过索引解析、不联网。"""
    from transformers import AutoProcessor, MusicgenForConditionalGeneration

    if _MODEL_CACHE["key"] != snapshot_dir:
        processor = AutoProcessor.from_pretrained(snapshot_dir, local_files_only=True)
        model = MusicgenForConditionalGeneration.from_pretrained(snapshot_dir, local_files_only=True)
        model.eval()
        _MODEL_CACHE.update(key=snapshot_dir, processor=processor, model=model)
    return _MODEL_CACHE["processor"], _MODEL_CACHE["model"]


def release_cached_model() -> None:
    """丢掉进程内缓存的模型(测试与显存排障用;平时不调)。"""
    _MODEL_CACHE.update(key=None, processor=None, model=None)


def _free_engine_models() -> None:
    """请引擎卸掉它自己登记的模型并清显存缓存(引擎根层;拿不到就静默,失败交给重试自己见分晓)。"""
    try:
        import comfy.model_management as mm
    except ImportError:
        return
    with contextlib.suppress(Exception):
        mm.unload_all_models()
        mm.soft_empty_cache()


def _generate_on_device(model: Any, processor: Any, text: str, tokens: int, seed: int, device: str) -> Any:
    import torch

    model = model.to(device)
    inputs = processor(text=[text], padding=True, return_tensors="pt").to(device)
    torch.manual_seed(seed)
    if device == "cuda":
        torch.cuda.manual_seed_all(seed)
    with torch.no_grad():
        return model.generate(**inputs, max_new_tokens=tokens, do_sample=True)


def _is_out_of_memory(error: BaseException) -> bool:
    text = str(error).lower()
    return "out of memory" in text or type(error).__name__ == "OutOfMemoryError"


def _release_device(model: Any, device: str) -> None:
    """显存纪律:用完即回内存并清显存缓存,两次调用之间不占显存(收尾失败不推翻已出的结果)。"""
    import torch

    with contextlib.suppress(Exception):
        model.to("cpu")
        if device == "cuda":
            torch.cuda.empty_cache()


# ── 节点 ────────────────────────────────────────────────────────────────

class MyMusicGen:
    """漫影 音乐/音效生成:MusicGen 提示词生 WAV,落引擎输出目录 my-audio/。"""

    CATEGORY = NODE_CATEGORY
    OUTPUT_NODE = True
    DESCRIPTION = ("MusicGen 按提示词生成音乐或短音效,WAV 落引擎输出目录 my-audio/;"
                   "模型只在引擎所在机器的 models 目录里找,绝不下载")

    @classmethod
    def INPUT_TYPES(cls) -> dict[str, Any]:
        return {
            "required": {
                "prompt": ("STRING", {"multiline": True, "default": "",
                                      "tooltip": "音乐描述,或音效描述(如:金属撞击声,清脆短促)"}),
                "seconds": ("FLOAT", {"default": 15.0, "min": MUSIC_SECONDS[0], "max": MUSIC_SECONDS[1],
                                      "step": 0.1, "tooltip": "时长(秒);音效模式自动钳到 0.5–5 秒"}),
                "mode": (list(MODES), {"default": "music",
                                       "tooltip": "music=音乐;sfx=短音效(提示词包一层约束+裁尾部静音)"}),
            },
            "optional": {
                "seed": ("INT", {"default": 0, "min": 0, "max": 4294967295,
                                 "tooltip": "同提示词+同种子+同设备=同文件"}),
                "filename_stem": ("STRING", {"default": "",
                                             "tooltip": "输出文件名主干(不含扩展名);留空按 模式_种子 取"}),
                "model_dir": ("STRING", {"default": "",
                                         "tooltip": "模型快照目录或仓库缓存目录;留空在引擎 models 目录下自动找"}),
            },
        }

    RETURN_TYPES = ()
    FUNCTION = "generate"

    def generate(self, prompt: str, seconds: Any = 15.0, mode: str = "music", seed: int = 0,
                 filename_stem: str = "", model_dir: str = "") -> dict[str, Any]:
        if mode not in MODES:
            raise ValueError(f"未知的生成模式: {mode}(可选 {' / '.join(MODES)})")
        text = build_prompt(mode, prompt)
        duration = clamp_seconds(mode, seconds)
        snapshot_dir = resolve_model_snapshot(model_dir)
        if snapshot_dir is None:
            raise RuntimeError(model_missing_message(model_dir))

        try:
            import folder_paths
        except ImportError as exc:  # pragma: no cover — 引擎外无输出目录
            raise RuntimeError("MyMusicGen 只能在 ComfyUI 引擎内运行(找不到 folder_paths)") from exc
        stem = safe_stem(filename_stem, f"{mode}_{int(seed)}")
        output_path, filename, subfolder = unique_output_path(folder_paths.get_output_directory(), stem)

        device = pick_device()
        processor, model = _get_model(snapshot_dir)
        try:
            try:
                audio_values = _generate_on_device(model, processor, text, tokens_for(mode, duration), int(seed), device)
            except Exception as error:  # 只对显存不足做一次卸载重试,其余原样上抛
                if device != "cuda" or not _is_out_of_memory(error):
                    raise
                _free_engine_models()
                audio_values = _generate_on_device(model, processor, text, tokens_for(mode, duration), int(seed), device)
        finally:
            _release_device(model, device)

        sampling_rate = int(model.config.audio_encoder.sampling_rate)
        waveform = audio_values[0, 0].cpu().numpy()
        if mode == "sfx":
            waveform = trim_tail_silence(waveform, sampling_rate)
        with open(output_path, "wb") as handle:
            handle.write(wav_bytes(waveform, sampling_rate))
        return {
            "ui": {
                "audio": [{"filename": filename, "subfolder": subfolder, "type": "output"}],
                "myAudioMeta": [{
                    "samplingRate": sampling_rate,
                    "durationS": round(len(waveform) / sampling_rate, 3),
                    "seed": int(seed),
                    "mode": mode,
                    "device": device,
                }],
            }
        }


# ── 就绪状态路由(供应用设置区显示「这台引擎上模型是否就绪」)─────────────

def status_payload(models_roots: Any = None, device: str = "unknown") -> dict[str, Any]:
    """纯函数:状态载荷,只回三项。modelDir=通过检查的那个快照目录(没有则 None)。

    不回找过的根目录清单:那是带系统用户名的绝对路径,引擎监听在局域网上,没有使用方就不外报。
    """
    snapshot = find_model_snapshot_in_roots(models_roots)
    return {
        "modelReady": snapshot is not None,
        "modelDir": snapshot,
        "device": device,
    }


def install_status_route() -> None:
    """挂 GET /my-nodes/musicgen/status(幂等守卫;失败静默打印,不影响节点与出图)。

    只读、只回布尔与路径,不含任何凭据;暴露面与引擎自带的 /system_stats、
    /object_info 同级。
    """
    installed = getattr(install_status_route, "_installed", False)
    if installed:
        return
    try:
        from aiohttp import web
        from server import PromptServer

        @PromptServer.instance.routes.get(STATUS_ROUTE)
        async def _musicgen_status(_request):
            try:
                import folder_paths

                payload = status_payload(engine_models_roots(folder_paths), pick_device())
            except Exception as error:  # noqa: BLE001 — 只读路由,回可读错误
                return web.json_response({"modelReady": False, "modelDir": None, "device": "unknown",
                                           "error": str(error)[:300]}, status=500)
            return web.json_response(payload, headers={"Cache-Control": "no-store"})

        install_status_route._installed = True  # type: ignore[attr-defined]
        print(f"[MYmusicgen] 路由已挂载:{STATUS_ROUTE}", flush=True)
    except Exception as error:  # noqa: BLE001 — 引擎侧任何失败不挡装载
        print(f"[MYmusicgen] 路由挂载失败(不影响节点与出图): {error}", flush=True)
