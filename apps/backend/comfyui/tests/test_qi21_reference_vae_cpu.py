"""Prevent the verified local reference-encoding VAE color regression."""
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[4]
COMFY = ROOT / 'apps/backend/comfyui'
NAMES = ('qi21-道劫-i2i.json', 'qi21-edit.json', 'qi21-道劫-img2img.json')
VAE = 'texture_fix_vae_for_qwen_image_2.1_bf16.safetensors'
# 参考编码 VAE 防彩偏基准(知识源 docs/comfyui-kb/qi21-vae-cpu-fp32.md):三件恒用
# texture_fix 件;device/dtype 默认 cpu/fp32。qi21-edit 一件经 1126 提速手术
# (commit 04492613「VAE 上 GPU:[3] cpu/fp32 → main_device/bf16,34s 对照发证明
# 可行,四发实弹 155.5s→25.1s」)切到 main_device/bf16——该役已重锚
# test_qwen21_workflow_contract.py 但漏改本守卫,此处按已提交现实补齐同笔重锚;
# 再改选型前先读 KB 页并核 live object_info。
EXPECTED_LOADER = {
    'qi21-道劫-i2i.json': ('cpu', 'fp32'),
    'qi21-edit.json': ('main_device', 'bf16'),
    'qi21-道劫-img2img.json': ('cpu', 'fp32'),
}
sys.path.insert(0, str(ROOT / 'apps/build/scripts'))
from qwen21_bridge_template_build import flatten_canvas

# flatten 的 i2i 路径(仅 qi21-道劫-i2i.json 一件走到)会连带导入 qi21_i2i_workflow_fire,后者导入期读本机引擎清单
# (机器本机数据);缺件的机器(如 CI runner)上这一参跳过,另两参照跑。
_HAS_ENGINE_MANIFEST = (Path.home() / "Library/Application Support/漫影工作室/comfyui/manifest.json").is_file()


@pytest.mark.parametrize('name', NAMES)
def test_reference_vae_is_pinned_with_matching_widgets(name):
    if name == 'qi21-道劫-i2i.json' and not _HAS_ENGINE_MANIFEST:
        pytest.skip("本机无引擎清单(flatten 的 i2i 路径连带导入 qi21_i2i_workflow_fire,导入期要读)")
    graph = json.loads(next((COMFY / 'workflows').rglob(name)).read_text())
    node = next(n for n in graph['nodes'] if n['id'] == 3)
    assert node['type'] == 'VAELoaderKJ'
    assert node['properties']['Node name for S&R'] == 'VAELoaderKJ'
    device, weight_dtype = EXPECTED_LOADER[name]
    assert node['widgets_values'] == [VAE, device, weight_dtype]
    assert node['widgets_values_named'] == dict(zip(('vae_name', 'device', 'weight_dtype'), node['widgets_values']))
    assert [slot['name'] for slot in node['inputs']] == ['vae_name', 'device', 'weight_dtype']
    assert all(slot['link'] is None and slot['widget']['name'] == slot['name'] for slot in node['inputs'])
    assert node['size'][1] >= 120
    edges = [edge for edge in graph['links'] if edge[1] == 3]
    assert sorted(edge[0] for edge in edges) == sorted(node['outputs'][0]['links'])
    nodes = {n['id']: n for n in graph['nodes']}
    schemas = json.loads((COMFY / 'tests/fixtures/qi21_object_info_snapshot.json').read_text())
    api = flatten_canvas(graph, schemas)
    consumers = {n['class_type'] for n in api.values() if n['inputs'].get('vae') == ['3', 0]}
    # 1025 my21fast:TE 并集判定(主裁采纳)——VAEDecode∈consumers 且两 TE 类之一
    # ∈consumers(术后两手术件 consumers=MyQi21FastEncode;存量官方件兼容)
    assert 'VAEDecode' in consumers and ({'TextEncodeQwenImage21', 'MyQi21FastEncode'} & consumers), \
        f'参考 VAE 消费面应含 VAEDecode+任一 TE 类,得 {sorted(consumers)}'
    assert all(nodes[e[3]]['inputs'][e[4]]['link'] == e[0] for e in edges)


def test_app_i2i_template_uses_identical_cpu_loader():
    graph = json.loads(next((COMFY / 'workflows').rglob('qwen21-道劫-i2i-api.json')).read_text())['graph']
    assert graph['3'] == {'class_type': 'VAELoaderKJ', 'inputs': {'vae_name': VAE, 'device': 'cpu', 'weight_dtype': 'fp32'}}
    consumers = [node['class_type'] for node in graph.values() if node['inputs'].get('vae') == ['3', 0]]
    # 1025 my21fast:TE 并集判定(api 件 1025 重生成后 TE=MyQi21FastEncode)
    assert 'VAEDecode' in consumers and ({'TextEncodeQwenImage21', 'MyQi21FastEncode'} & set(consumers)), \
        f'i2i api 件参考 VAE 消费面应含 VAEDecode+任一 TE 类,得 {sorted(set(consumers))}'
