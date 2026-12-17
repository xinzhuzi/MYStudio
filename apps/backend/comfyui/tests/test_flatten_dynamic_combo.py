"""flatten_canvas 对 COMFY_DYNAMICCOMBO_V3 的展开(12-17-workflow-slot-consistency-audit 收尾)。

动态下拉在存盘里占「选中项」一格,选中项声明的子输入各占后续格;旧实现按位置 zip 跳过
动态下拉,导致它之后的每个控件前移一格(实弹表现为 start_percent 收到 "sol-attn")。
本契约钉住:展开正确、顺序不乱、具名槽优先、缺省值补齐,并用库里的真件做回归。
"""
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[4]
COMFY = ROOT / 'apps/backend/comfyui'
sys.path.insert(0, str(ROOT / 'apps/build/scripts'))
from qwen21_bridge_template_build import flatten_canvas


def _oi(*, selection_options, extra=None):
    """最小的 object_info:一个带动态下拉的节点类。"""

    def dyn(options):
        return ['COMFY_DYNAMICCOMBO_V3', {'options': [
            {'key': key, 'inputs': {'required': sub}} for key, sub in options]}]

    required = {
        'model': ['MODEL'],
        'selection': dyn(selection_options),
        'start_percent': ['FLOAT', {'default': 0.2}],
        'end_percent': ['FLOAT', {'default': 1.0}],
        'extra_tokens': ['INT', {'default': 256}],
    }
    required.update(extra or {})
    return {'Probe': {'input': {'required': required}, 'output': ['MODEL'], 'output_node': True}}


def _wf(node):
    node = {'id': 1, 'type': 'Probe', 'mode': 0, 'inputs': [{'name': 'model', 'type': 'MODEL', 'link': None}],
            'outputs': [], 'properties': {}, **node}
    return {'nodes': [node], 'links': [], 'definitions': {'subgraphs': []}}


def _flatten(node, info):
    return flatten_canvas(_wf(node), info)['1']['inputs']


@pytest.mark.parametrize('sub_key', ['tau', 'keep_percent'])
def test_dynamic_selection_expands_and_following_widgets_do_not_shift(sub_key):
    info = _oi(selection_options=[('sol-attn', {'tau': ['FLOAT', {'default': 1.3}]}),
                                  ('sla', {'keep_percent': ['FLOAT', {'default': 10.0}]})])
    value = 1.3 if sub_key == 'tau' else 10.0
    inputs = _flatten({'widgets_values': ['sol-attn' if sub_key == 'tau' else 'sla', value, 0.4, 0.9, 128]}, info)
    assert inputs['selection'] == ('sol-attn' if sub_key == 'tau' else 'sla')
    assert inputs[f'selection.{sub_key}'] == value
    # 关键:动态下拉之后的控件不因它多占一格而前移
    assert (inputs['start_percent'], inputs['end_percent'], inputs['extra_tokens']) == (0.4, 0.9, 128)


def test_named_selection_wins_and_drives_which_sub_inputs_expand():
    info = _oi(selection_options=[('sol-attn', {'tau': ['FLOAT', {'default': 1.3}]}),
                                  ('sla', {'keep_percent': ['FLOAT', {'default': 10.0}]})])
    inputs = _flatten({'widgets_values': ['sol-attn', 1.3, 0.4, 0.9, 128],
                       'widgets_values_named': {'selection': 'sla', 'selection.keep_percent': 7.5}}, info)
    assert inputs['selection'] == 'sla'
    assert inputs['selection.keep_percent'] == 7.5
    assert 'selection.tau' not in inputs
    assert inputs['start_percent'] == 0.4


def test_nested_dynamic_combo_expands_recursively():
    """SaveVideo 的真实形状:format 的选中项里还有一个动态下拉 codec,顶层另有 codec。"""
    info = {'Probe': {'input': {'required': {
        'video': ['VIDEO'],
        'filename_prefix': ['STRING', {'default': 'video/ComfyUI'}],
        'format': ['COMFY_DYNAMICCOMBO_V3', {'options': [
            {'key': 'auto', 'inputs': {'required': {'codec': ['COMFY_DYNAMICCOMBO_V3', {'options': [
                {'key': 'auto', 'inputs': {'required': {}}}, {'key': 'h264', 'inputs': {'required': {}}}]}]}}},
            {'key': 'mkv', 'inputs': {'required': {}}}]}],
        'codec': ['COMFY_DYNAMICCOMBO_V3', {'options': [
            {'key': 'auto', 'inputs': {'required': {}}}, {'key': 'av1', 'inputs': {'required': {}}}]}],
    }}, 'output': [], 'output_node': True}}
    inputs = _flatten({'widgets_values': ['video/x', 'auto', 'auto', 'av1']}, info)
    assert inputs == {'filename_prefix': 'video/x', 'format': 'auto', 'format.codec': 'auto', 'codec': 'av1'}


def test_missing_tail_falls_back_to_defaults_after_expansion():
    info = _oi(selection_options=[('sol-attn', {'tau': ['FLOAT', {'default': 1.3}]})])
    inputs = _flatten({'widgets_values': ['sol-attn']}, info)
    assert inputs['selection'] == 'sol-attn'
    assert inputs['selection.tau'] == 1.3          # 子输入缺省
    assert inputs['start_percent'] == 0.2 and inputs['extra_tokens'] == 256


def test_library_bsa_and_save_video_flatten_correctly():
    """回归:在役单镜件的 BSA/SaveVideo 展开读数(与 Windows 实弹成功的一致)。"""
    wf = json.loads((COMFY / 'workflows/2_视频/H3视频/1_漫影自研/单镜.json').read_text())
    info = json.loads((COMFY / 'tests/fixtures/template_sync_object_info_1123.json').read_text())
    graph = flatten_canvas(wf, info)
    bsa = next(n['inputs'] for n in graph.values() if n['class_type'] == 'BlockSparseAttention')
    assert bsa['selection'] == 'sol-attn' and bsa['selection.tau'] == 1.3
    assert (bsa['start_percent'], bsa['end_percent'], bsa['dense_blocks']) == (0, 1, '')
    assert (bsa['min_tokens'], bsa['extra_tokens']) == (12288, 256)
    save = next(n['inputs'] for n in graph.values() if n['class_type'] == 'SaveVideo')
    assert (save['format'], save['format.codec'], save['codec']) == ('auto', 'auto', 'auto')
    assert save['filename_prefix'].startswith('video/漫影/')


def test_custom_widget_type_marked_in_node_inputs_is_mapped():
    """自定义控件类型(BDGROUP 等)不在基础类型表里,靠节点 inputs 的 widget 标记认出,否则后续控件错位。"""
    info = {'Probe': {'input': {'required': {
        'model': ['MODEL'],
        'group': ['BDGROUP', {'default': 'G'}],
        'steps': ['INT', {'default': 25}],
    }}, 'output': ['MODEL'], 'output_node': True}}
    wf = {'nodes': [{'id': 1, 'type': 'Probe', 'mode': 0, 'outputs': [], 'properties': {},
                     'inputs': [{'name': 'model', 'type': 'MODEL', 'link': None},
                                {'name': 'group', 'type': 'BDGROUP', 'link': None, 'widget': {'name': 'group'}},
                                {'name': 'steps', 'type': 'INT', 'link': None, 'widget': {'name': 'steps'}}],
                     'widgets_values': ['G1', 30]}],
          'links': [], 'definitions': {'subgraphs': []}}
    inputs = flatten_canvas(wf, info)['1']['inputs']
    assert inputs['group'] == 'G1'
    assert inputs['steps'] == 30
