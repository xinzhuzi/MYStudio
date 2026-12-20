# Copyright (c) 2026 MYStudio
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""ViggleTurboLora 键名适配(种子件 custom_node_seeds/viggle-turbo/viggle_turbo.py)。

1218 实锤:节点只认 `…lora_A.weight` 键;魔搭 MuseAI 系 PEFT 件(`…lora_A.default.weight`)
接上后 lora 表为空、前向钩子一件不挂——模型原样放行,静默空转。本文件锁三件事:
① PEFT 键与 diffusers 键同样成对入表(模块名归一、B 权重按强度缩放);
② 一件 A 键都认不出(kohya lora_down/lora_up 等)→ 加载即报错,不再静默空转;
③ 钩子真生效:y = Wx + (B×强度)Ax(真实 torch 小模块算数值,不依赖引擎)。
引擎库(comfy/folder_paths)以桩代;引擎侧实弹留部署环节(节点代码随引擎启动装载)。
"""
from __future__ import annotations

import importlib.util
import sys
import types
from pathlib import Path

import pytest

# 全例都要真 torch 小模块算数值;CI 轻量环境(build/requirements-ci.txt)不装 torch,缺件即跳过。
torch = pytest.importorskip("torch")

_SEED = Path(__file__).resolve().parents[1] / "custom_node_seeds" / "viggle-turbo" / "viggle_turbo.py"
_PEFT_KEYS = ("transformer_blocks.0.attn.to_q", "transformer_blocks.1.attn.to_k")
# diffusers 存盘键带 transformer. 前缀;入表后的模块名=去前缀
_DIFFUSERS_SD_KEYS = ("transformer.img_in", "transformer.transformer_blocks.0.attn.to_v")
_DIFFUSERS_KEYS = ("img_in", "transformer_blocks.0.attn.to_v")


def _tensor(seed: int, rows: int, cols: int) -> torch.Tensor:
    gen = torch.Generator().manual_seed(seed)
    return torch.randn(rows, cols, generator=gen)


def _sd(sd_keys, peft: bool) -> dict:
    """按键名风格造一份 LoRA 权重表(A: r×in,B: out×r,r=2)。"""
    rank, dim = 2, 8
    sd = {}
    for i, name in enumerate(sd_keys):
        a = f"{name}.lora_A.{'default.' if peft else ''}weight"
        sd[a] = _tensor(10 + i, rank, dim)
        sd[a.replace(".lora_A", ".lora_B", 1)] = _tensor(20 + i, dim, rank)
    return sd


class _Handle:
    def remove(self):
        pass


class _FakeDM:
    """executor.class_obj 替身:按名现造叶子件并登记挂上的钩子数。"""

    def __init__(self):
        self.leaves: dict[str, types.SimpleNamespace] = {}
        self.hooks = 0

    def get_submodule(self, name):
        if "." in name and name not in self.leaves:
            parent = self.get_submodule(name.rpartition(".")[0])
            parent.fused = False
        if name not in self.leaves:
            self.leaves[name] = types.SimpleNamespace(fused=False)
        return self.leaves[name]


def _load_module(monkeypatch, sd, meta=None, count_hooks=True):
    comfy = types.ModuleType("comfy")
    comfy_utils = types.ModuleType("comfy.utils")
    comfy_patch = types.ModuleType("comfy.patcher_extension")
    folder_paths = types.ModuleType("folder_paths")
    comfy_patch.WrappersMP = types.SimpleNamespace(DIFFUSION_MODEL="diffusion_model")
    comfy_utils.load_torch_file = lambda _path, return_metadata=False: (sd, meta)
    folder_paths.get_filename_list = lambda _kind: ["x.safetensors"]
    folder_paths.get_full_path_or_raise = lambda _kind, _name: "/models/loras/x.safetensors"
    comfy.utils = comfy_utils
    comfy.patcher_extension = comfy_patch
    for name, module in (("comfy", comfy), ("comfy.utils", comfy_utils),
                         ("comfy.patcher_extension", comfy_patch), ("folder_paths", folder_paths)):
        monkeypatch.setitem(sys.modules, name, module)
    spec = importlib.util.spec_from_file_location("viggle_turbo_under_test", _SEED)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    if not count_hooks:   # 数值验证用真钩子
        return module
    module._fake_dm = _FakeDM()
    module._fake_leaf_hook = 0

    def _add_hook(mod, ab):
        module._fake_leaf_hook += 1
        return _Handle()
    module.add_hook = _add_hook  # 钩子计数;数值验证另见 test_run_with_lora_adds_low_rank_update
    return module


class _FakeExecutor:
    def __init__(self, dm):
        self.class_obj = dm

    def __call__(self, *args, **kwargs):
        return None


class _FakeModel:
    def clone(self):
        return self

    def add_wrapper_with_key(self, key, name, wrapper):
        self.wrapper = wrapper


def _hooks_registered(module, strength=1.0) -> int:
    """走一遍 load→包装器→run_with_lora,返回挂上的前向钩子数。"""
    model = _FakeModel()
    module.ViggleTurboLora().load(model, "x.safetensors", strength)
    model.wrapper(_FakeExecutor(module._fake_dm), torch.zeros(1, 8))
    return module._fake_leaf_hook


@pytest.mark.parametrize("peft", [False, True], ids=["diffusers", "peft"])
def test_both_key_styles_register_one_hook_per_module(monkeypatch, peft):
    sd_keys, names = (_PEFT_KEYS, _PEFT_KEYS) if peft else (_DIFFUSERS_SD_KEYS, _DIFFUSERS_KEYS)
    module = _load_module(monkeypatch, _sd(sd_keys, peft))
    assert _hooks_registered(module) == len(names)
    assert set(names) <= set(module._fake_dm.leaves)


def test_strength_scales_b(monkeypatch):
    sd = _sd(_PEFT_KEYS, peft=True)
    module = _load_module(monkeypatch, sd, meta={"lora_adapter_metadata": '{"transformer.lora_alpha": 4, "transformer.r": 2}'})
    pairs = module.lora_pairs(sd, 0.5 * 4 / 2)
    b_key = next(k for k in sd if k.endswith("lora_B.default.weight"))
    assert torch.equal(pairs[_PEFT_KEYS[0]][1], sd[b_key] * 1.0)
    pairs_half = module.lora_pairs(sd, 0.5)
    assert torch.equal(pairs_half[_PEFT_KEYS[0]][1], sd[b_key] * 0.5)


def test_unknown_key_format_raises_instead_of_silent_noop(monkeypatch):
    kohya = {"diffusion_model.transformer_blocks.0.attn.to_q.lora_down.weight": _tensor(1, 2, 8),
             "diffusion_model.transformer_blocks.0.attn.to_q.lora_up.weight": _tensor(2, 8, 2)}
    module = _load_module(monkeypatch, kohya)
    with pytest.raises(ValueError, match="键名格式"):
        module.ViggleTurboLora().load(_FakeModel(), "x.safetensors", 1.0)


def test_missing_b_raises(monkeypatch):
    sd = _sd(_PEFT_KEYS[:1], peft=True)
    sd.pop(next(k for k in sd if "lora_B" in k))
    module = _load_module(monkeypatch, sd)
    with pytest.raises(ValueError, match="B 权重"):
        module.ViggleTurboLora().load(_FakeModel(), "x.safetensors", 1.0)


def test_run_with_lora_adds_low_rank_update(monkeypatch):
    """真实 torch 小模块:y = Wx + (B×强度)Ax;调用后钩子即摘除。"""
    module = _load_module(monkeypatch, {}, count_hooks=False)
    torch.manual_seed(0)
    dm = torch.nn.Module()
    block = torch.nn.Module()
    block.attn = torch.nn.Module()
    block.attn.to_q = torch.nn.Linear(8, 8, bias=False)
    dm.transformer_blocks = torch.nn.ModuleList([block])

    class _LinearExecutor(_FakeExecutor):  # 特殊方法按类查找,实例上赋值不生效
        def __call__(self, *args, **kwargs):
            return block.attn.to_q(args[0])

    executor = _LinearExecutor(dm)
    sd = _sd(_PEFT_KEYS[:1], peft=True)
    a, b = next(iter(sd.values())), [v for k, v in sd.items() if "lora_B" in k][0]
    for strength, expected_scale in ((1.0, 1.0), (0.5, 0.5)):
        lora = module.lora_pairs(sd, strength)
        x = torch.randn(3, 8)
        base = block.attn.to_q(x).detach().clone()
        y = module.run_with_lora(lora, executor, x)
        want = base + (x @ a.T) @ (b * expected_scale).T
        assert torch.allclose(y, want, atol=1e-5), strength
        assert not block.attn.to_q._forward_hooks, "钩子不得留在共享的扩散模型上"
        assert torch.allclose(block.attn.to_q(x), base)


def test_load_scales_b_through_metadata_and_strength(monkeypatch):
    """经 load → 包装器 → 前向的全链强度(评审建议补):生效比例 = strength × alpha / r;
    元数据缺省时按 1 计。直接测 lora_pairs 不覆盖 load 内的这步换算。"""
    sd = _sd(_PEFT_KEYS[:1], peft=True)
    a = sd[next(k for k in sd if "lora_A" in k)]
    b = sd[next(k for k in sd if "lora_B" in k)]
    meta = {"lora_adapter_metadata": '{"transformer.lora_alpha": 4, "transformer.r": 2}'}
    torch.manual_seed(0)
    dm = torch.nn.Module()
    block = torch.nn.Module()
    block.attn = torch.nn.Module()
    block.attn.to_q = torch.nn.Linear(8, 8, bias=False)
    dm.transformer_blocks = torch.nn.ModuleList([block])

    class _LinearExecutor(_FakeExecutor):
        def __call__(self, *args, **kwargs):
            return block.attn.to_q(args[0])

    x = torch.randn(3, 8)
    base = block.attn.to_q(x).detach().clone()
    for with_meta, strength, scale in ((True, 0.25, 0.5), (True, 0.5, 1.0), (True, 1.0, 2.0),
                                       (False, 0.5, 0.5)):
        module = _load_module(monkeypatch, sd, meta=meta if with_meta else None, count_hooks=False)
        model = _FakeModel()
        module.ViggleTurboLora().load(model, "x.safetensors", strength)
        y = model.wrapper(_LinearExecutor(dm), x)
        want = base + (x @ a.T) @ (b * scale).T
        assert torch.allclose(y, want, atol=1e-5), (with_meta, strength)
        assert not block.attn.to_q._forward_hooks
