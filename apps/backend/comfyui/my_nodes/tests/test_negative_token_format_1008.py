# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""负向 token 格式回归锁(1008 终审token化修正立)。

用户终审质询「禁止电影级主光/填充/轮廓光三点布光在负向里面是这么写可以吗」定谳:
负向通道本身即禁止,清单=逗号分隔的裸视觉 token,一词一概念。四条硬规:
①零指令词开头(禁止/不得/不要/避免/严禁/防止/没有——元语言不入画面词汇);
②零斜杠复合(斜杠焊长串削弱 token 压制力;一词一概念拆立——「扇贝状/破损/分叉的裙摆或袍摆」案);
③单 token <12 字(句子碎片按词拆,12 字=现行最长合法 token「男性超大号通用工靴」9 字留余量);
④同列表零重复(重复=挤占负向预算)。
覆盖=art_style_base.negative_text + types[].negative_text 全十型;改词违规格即红。
"""

from __future__ import annotations

import json
import re

import pytest

from comfyui.my_nodes.nodes import my_daojie_base

_DIRECTIVE = re.compile(r"^(禁止|不得|不要|避免|严禁|防止|没有)")


def _tokens(text: str) -> list[str]:
    # 1108 起真源及装配输出均允许中英文逗号与换行，不在格式门中去重。
    return [t.strip() for t in re.split(r"[,，\n]", text) if t.strip()]


def _assert_clean(name: str, text: str) -> None:
    toks = _tokens(text)
    assert toks, f"{name}: 负向清单不应为空"
    for t in toks:
        assert not _DIRECTIVE.search(t), \
            f"{name}: 指令词开头 token={t!r}(元语言不入负向——1008 终审)"
        assert "/" not in t, \
            f"{name}: 斜杠复合 token={t!r}(一词一概念拆立——1008 终审)"
        assert len(t) < 12, \
            f"{name}: 超长 token={t!r}({len(t)} 字,按词拆分)"
    dup = sorted({t for t in toks if toks.count(t) > 1})
    assert not dup, f"{name}: 同列表重复 token={dup}"


def test_negative_token_format_baseline_1008():
    """锁层+十型负向全量格式门:违规格即红,防 1004 拆开轮式「整句搬入」回潮。"""
    data = json.loads(my_daojie_base._BASES_JSON.read_text(encoding="utf-8"))
    _assert_clean("art_style_base", data["art_style_base"]["negative_text"])
    for ty in data["types"]:
        _assert_clean(f"types[{ty.get('zh')}]", ty.get("negative_text", ""))


def test_negative_token_format_mixed_separators():
    text = "模糊, 水印，印章\n乱码文字"
    assert _tokens(text) == ["模糊", "水印", "印章", "乱码文字"]
    _assert_clean("mixed", text)


@pytest.mark.parametrize("invalid", [
    "禁止水印", "衣摆/裙摆", "甲" * 12, "水印",
])
def test_negative_token_format_rejects_invalid_tokens_after_ascii_comma(invalid):
    with pytest.raises(AssertionError):
        _assert_clean("invalid", f"水印, {invalid}")


def test_type_positive_no_branching_menu_1008():
    """型正向分支菜单门(1008 双态菜单清退立):

    用户终审定谳:「有头发时…/光头时…均可」=让生成模型做选择题——条件分支两态
    词汇都被编码器激活(光头词给每个有发角色每发注入),「均可」=发型决定权让渡
    给骰子。发型/光头唯一落点=主体句身份段(07宪法§三);型层只许无条件画法锁。
    """
    data = json.loads(my_daojie_base._BASES_JSON.read_text(encoding="utf-8"))
    for ty in data["types"]:
        pos = ty.get("positive_text", "")
        for marker in ("均可", "皆可", "时："):
            assert marker not in pos, \
                f"types[{ty.get('zh')}] 正向含分支/菜单标记 {marker!r}" \
                "(状态选择归主体句,型层禁菜单——1008 双态菜单清退)"
