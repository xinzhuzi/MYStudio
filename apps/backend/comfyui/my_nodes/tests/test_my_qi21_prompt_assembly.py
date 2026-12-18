# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. COMMERCIAL_LICENSE.md available.
"""MyQi21PromptAssembly(装配全文件)契约测试(1001 S8 R7 集成轮;**裁定 A 拆件
形态**:本件=装配链上游;1004 正负拆开轮起双出=装配全文(口0 真源)+负面词
(口1);**1005 案B Phase I 重锚**:新增 optional 连线槽「BASE负面」←[150]
MyQi21DaojieBase.负面词(第五出=型负面),负面词输出改=_merge_negative(
BASE负面, 美术风格底座负面 mtime 现读)——import 快照 _LOCK_A_NEG 退役(遗留债9)、
型负面出口接通(design §8.1 ②))。原一件式七例中②-⑦随 PE 路/透明路逻辑
迁 test_my_qi21_prompt_select.py,本件=裁定规格例+空串守卫例+案B 新锚例。

裁定 A 缘起在档:一件式三口形态「装配全文→[140].prompt」+「[140].positive_prompt
→PE出文」构成数据环,引擎验证层实测拒(lazy 边无豁免);拆件成链=本件(141)
→[140]→MyQi21PromptSelect(152),环变链。

加载纪律:importlib.util.spec_from_file_location 直接从 nodes/ 文件加载被测
模块(不 import my_nodes 包,与旧单测同款)。

锁:
①装配全文=主体句+换行+BASE+换行+美术风格底座 逐字拼接且口0 即此值(喂
[140].prompt 的唯一真源,Q1=B+)+主体句 default 迁移锚+美术风格底座 default 锚
(1004 集中地令后 default=qi21_bases.json art_style_base.positive_text 热读,
sha16 锚=现值钉;美术风格底座改值走 05 库 Q3 通道同批过账并更新锚)
②BASE 未接线(None)=主体句+换行+美术风格底座 两段降级拼**不炸**(裁定 A 规格②
optional 缺键语义;产线日志可查)
③接口面锁:RETURN_TYPES/RETURN_NAMES(双出)/INPUT_TYPES(optional 声明序
=BASE/BASE负面(两连线槽前置)/主体句/锁层A全文;1005 案B BASE负面槽在位)
④BASE 已接线但空串/纯空白=与 None 同款两段降级拼+中文警告(1001 S8 L-1
修补;判空家法=my_daojie_base (x or "").strip())
⑤自由型空 BASE=正常态两段拼+中性化双关警告(1001 用户测试批 P1;
「两段拼」断言=首行主体句+无空行)
⑥1005 案B:负面词=merge(BASE负面, 美术风格底座负面现读)——型负面 token 在前
美术风格底座在后、整 token 相等去重(my_styles._merge_negative 单源复用);BASE负面
缺键/空串=裸美术风格底座负面兜底;负面全角逗号清单=整段一 token,两段以半角", "
拼接(K2 侧同款现行为)
⑦1005 案B:美术风格底座负面 mtime 现读(遗留债9 回归锁)——同进程热改美术风格底座负面
即生效,不重启(import 快照回潮即红)。
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
from pathlib import Path

import pytest

# 1001 用户测试批 P1 例起 import 用包路径(历史例 importlib 直载并存,同目录
# test_my_qi21_base/wh_suggest 惯例;1005 案B:_LOCK_A_NEG 已退役,包路径只取类)
from comfyui.my_nodes.nodes.my_qi21_prompt_assembly import (
    MyQi21PromptAssembly as MyQi21PromptAssemblyPkg)

# 被测模块直载(禁 import my_nodes 包;__file__ 生效→路径解析同产线)
_NODE_FILE = (Path(__file__).resolve().parents[1] / "nodes"
              / "my_qi21_prompt_assembly.py")
_spec = importlib.util.spec_from_file_location(
    "my_qi21_prompt_assembly_under_test", _NODE_FILE)
assembly = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(assembly)
MyQi21PromptAssembly = assembly.MyQi21PromptAssembly

# 装配层结构体单源直载(1108:负面合并/序列化对拍真源,不走被测函数)
_layers_file = (Path(__file__).resolve().parents[1] / "nodes" / "_qi21_layers.py")
_lspec = importlib.util.spec_from_file_location("qi21_layers_peer_1108", _layers_file)
layers_mod = importlib.util.module_from_spec(_lspec)
_lspec.loader.exec_module(layers_mod)

# 主体句 default 迁移锚(SHA256 前16位;迁入时对拍 1001 t2i 工作流 [24] 现值)
# +美术风格底座 default 锚(1004 集中地令后 default=qi21_bases.json
# art_style_base.positive_text 热读现值钉;旧 eac9a808aa8f7232=工作流历史值,
# 与真源家正负拆开瘦身版(739 字)不同文,锚随真源迁)
_DEFAULT_ANCHORS = {
    "主体句": "5c49fe7575d6da50",       # 1218 例句同步重锚(观感锚「眉目秀美…下颌线条清秀，身形纤秀」;前值 f1cd45551c179130)  # 1019 持械握句 C32 终版全仓镜像清零重锚(右手握住剑鞘→虚握挂定+三分之一+五指环拢+重量归绦;前值 46e9ba0ab47b0d25)
    "锁层A全文": "af6cabba4d3a2244"  # qi21-refresh-1218重锚  # 1017 底座接手中式手绘前缀增量(用户令接管并行役:126→131 全链+锚+门禁+装机)重锚  # 1017 底座瘦身刀A(官方示例对拍定谳:砍画论零收益段,留色锚行为句+矿物质感句)重锚  # 1017 底座去类比句(用户令:模型不判如…般,只认直陈)重锚  # 1016 底座英文括注全退役(用户令)重锚  # 1016 底座工笔重彩合稿重锚,  # 1016底座工笔重彩定稿重锚  # 1016底座多彩定稿重锚  # 1016底座墨彩翻转重锚(铁线描→线条/墨色浓淡→色彩浓淡/补多色相并陈)    # 1009线描词去彩重锚(用户令「细彩线错误,不要有颜色,头发颜色由主体句出」:细彩线→细线/彩线描→线描/彩线带→线条带/彩线饱满→线条饱满/彩线与→线条与,色名落点=主体句+色卡)    # 1009固层无物化终轮重锚(用户令「山水之类的都要改,不能描绘具体的物」:DNA「山水构图与留白→构图与留白」;型文/冷存bg字段B句「铺陈山水空间：淡墨远山、青灰近石、青绿草木、赭黄土各成整块色面→以少量整块大色面铺陈」×6;人物山脊句「仅保留山脊轮廓与剪影→仅存最简轮廓层次」)    # 1009层冲突治理重锚(底座元语言/质量词清退:「第一眼是现代游戏,第二眼…第三眼…」三段→「线条、色彩、留白与构图可见中国传统绘画来源」;「成片质量：主体达到生产级细节清晰度,线描锐利自然」→「主体线描锐利自然」;ground「环境按空间距离递减细节密度。生产级资产质量…细节层级…」段→「视觉焦点区域线描清晰锐利」;前值 ac255c5b)    # qi21_bases.json art_style_base.positive_text(前值 815ef590=锁层无物化轮)
}


def _sha16(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def _lock_neg() -> str:
    """美术风格底座负面真值现读+粒状合并形(1108 随轮:_qi21_layers 单源切分,
    全角清单拆 token 半角", "拼接;旧「整段一 token 原文直出」形随收编退役)。"""
    raw = json.loads(assembly._BASES_FILE.read_text(encoding="utf-8")
                     )["art_style_base"]["negative_text"]
    return ", ".join(layers_mod.merge_negative_tokens(raw))


# ── ① 装配全文逐字拼接+双出真源+default 锚 ──────────────────────
def test_1_assembled_full_text_verbatim_single_output():
    node = MyQi21PromptAssembly()
    result = node.assemble(主体句="主体句例", BASE="底座例", 锁层A全文="美术风格底座例")
    expected = "美术风格底座例\n类型句:底座例\n主体句:主体句例"
    # 1005 案B:口1 负面词=merge(BASE负面, 美术风格底座负面现读);BASE负面 缺键
    # =裸美术风格底座负面(1108 起=粒状合并形,见 _lock_neg)
    assert result == (expected, _lock_neg()), \
        f"装配全文应=美术风格底座+换行+BASE+换行+主体句(1017 反序令) 逐字+负面词二元组,得 {result!r}"
    assert result[1] == _lock_neg(), \
        "缺键负面词应=裸美术风格底座负面(案B 口1 语义;1108 起为粒状合并形)"
    # 口0 即喂 [140].prompt 的真源(Q1=B+);口1=负面词双出
    assert node.RETURN_TYPES == ("STRING", "STRING") \
        and node.RETURN_NAMES == ("装配全文", "负面词")
    # default 锚(主体句=工作流迁入逐字;美术风格底座=真源家热读现值钉)
    inputs = node.INPUT_TYPES()
    assert _sha16(inputs["optional"]["主体句"][1]["default"]) == _DEFAULT_ANCHORS["主体句"]
    assert _sha16(inputs["optional"]["锁层A全文"][1]["default"]) == _DEFAULT_ANCHORS["锁层A全文"]
    assert inputs["optional"]["锁层A全文"][1]["default"] \
        == assembly._load_art_style_base()["positive"], \
        "美术风格底座 default 应=qi21_bases.json art_style_base.positive_text 现读(1004 集中地)"
    assert inputs["optional"]["主体句"][1]["multiline"] is True \
        and inputs["optional"]["锁层A全文"][1]["multiline"] is True, \
        "Q4:固定句/主体句参数应 multiline 大框"


# ── ② BASE 未接线=两段降级拼不炸(裁定 A 规格② optional 缺键语义)────
def test_2_base_unwired_degrades_to_two_segments():
    node = MyQi21PromptAssembly()
    result = node.assemble(主体句="主体句例", 锁层A全文="美术风格底座例")  # BASE 缺键
    assert result == ("美术风格底座例\n主体句:主体句例", _lock_neg()), \
        f"BASE 未接线应降级=美术风格底座+换行+主体句 两段拼(1017 反序令,缺键不炸),得 {result!r}"


# ── ③ 接口面锁:⑭ 连线槽前置/参数下沉+案B BASE负面槽 ────────────────
def test_3_interface_shape_upstream_single_output():
    node = MyQi21PromptAssembly()
    inputs = node.INPUT_TYPES()
    # 2002 ⑭:required 置空(连线槽前置需全槽住 optional——BASE 进 required 会被
    # 引擎验证层强拒「可不接」语义=breaking);1005 案B:BASE负面 第二连线槽
    # (BASE 与参数 widget 之间,连线槽相邻前置)
    assert inputs["required"] == {}, \
        f"required 应置空(2002 ⑭ 连线槽前置重排),得 {inputs['required']}"
    assert list(inputs["optional"]) == ["BASE", "BASE负面", "主体句", "主体句负面", "锁层A全文", "组装用途"], \
        f"optional 声明序应=BASE/BASE负面(两连线槽,⑭ 前置)/主体句/锁层A全文" \
        f"(参数下沉;1005 案B Phase I),得 {list(inputs['optional'])}"
    assert inputs["optional"]["BASE"][0] == "STRING"
    assert inputs["optional"]["BASE负面"][0] == "STRING", \
        "BASE负面 应 STRING 连线槽(接 [150].负面词 第五出)"
    assert node.FUNCTION == "assemble"


def test_tooltips_present_plain_language():
    """⑰(1002 用户测试批):全部控件 tooltip 在位(大白话一行);头句式样例锁
    prd ⑰ 给的口径文案关键词,防回退成技术腔/空串;BASE负面 tooltip 指路
    [150].负面词(1005 案B)。"""
    inputs = MyQi21PromptAssembly().INPUT_TYPES()
    tips = {name: spec[1].get("tooltip")
            for group in ("required", "optional") for name, spec in inputs[group].items()}
    for name, tip in tips.items():
        assert isinstance(tip, str) and tip.strip(), f"{name} 应有非空 tooltip(⑰),得 {tip!r}"
    assert "底座十选一" in tips["BASE"], "BASE tooltip 应大白话指向「底座十选一」件"
    assert "负面词" in tips["BASE负面"] and "底座十选一" in tips["BASE负面"], \
        "BASE负面 tooltip 应指路「底座十选一」件的 负面词 输出(案B)"
    assert "一般不用改" in tips["锁层A全文"]


# ── ④ BASE 已接线但空串/纯空白=与 None 同款两段降级拼+中文警告 ───────
# (1001 S8 L-1 修补:BASE 空即无底座层;此前空串走三段拼+零警告)
def test_4_base_empty_string_degrades_to_two_segments(capsys):
    node = MyQi21PromptAssembly()
    result = node.assemble(主体句="主体句例", BASE="", 锁层A全文="美术风格底座例")
    assert result == ("美术风格底座例\n主体句:主体句例", _lock_neg()), \
        f"BASE=''(接线但空串)应与 None 同款降级=美术风格底座+换行+主体句 两段拼(1017 反序)" \
        f"(BASE 空即无底座层),得 {result!r}"
    out = capsys.readouterr().out
    assert "[MyQi21PromptAssembly]" in out and "两段拼" in out, \
        f"BASE 空串路应发与 None 同款中文 print 警告(不再零警告),得 {out!r}"


def test_5_base_whitespace_string_degrades_to_two_segments(capsys):
    node = MyQi21PromptAssembly()
    result = node.assemble(主体句="主体句例", BASE="  ", 锁层A全文="美术风格底座例")
    assert result == ("美术风格底座例\n主体句:主体句例", _lock_neg()), \
        f"BASE='  '(纯空白)应与 None 同款降级=两段拼(1017 反序),得 {result!r}"
    out = capsys.readouterr().out
    assert "[MyQi21PromptAssembly]" in out and "两段拼" in out, \
        f"BASE 纯空白路应发同款中文 print 警告,得 {out!r}"


# ── ⑤ 自由型空 BASE=正常态两段拼+中性化双关警告(1001 用户测试批 P1, ──
# ── design §2.1/§2.2;import 用包路径,与存量直载并存测同一行为) ──────
def test_6_free_type_empty_base_two_segments_neutral_warning(capsys):
    """自由型 BASE 恒空串(qi21_bases.json 十档末位 base_text="")→装配器
    判空走两段降级拼=**正常态**;断言口径(implement.md 步骤5):首行主体句
    +全文无空行——「两段拼」≠「只有两行」,美术风格底座 内换行须原样保留(1005
    案B 注:真源家 art_style_base.positive_text 瘦身版 739 字无换行,换行守卫
    用合成多行值单独钉,逐字断言仍用真 default 零硬编码)。"""
    node = MyQi21PromptAssemblyPkg()
    lock_a = node.INPUT_TYPES()["optional"]["锁层A全文"][1]["default"]
    assert lock_a == assembly._load_art_style_base()["positive"], \
        "包路径/直载两形态 default 同源(真源家现读)"
    result = node.assemble(主体句="主体句例", BASE="", 锁层A全文=lock_a)
    out = result[0]
    assert result == (f"{lock_a}\n主体句:主体句例", _lock_neg()), \
        f"自由型空 BASE 应两段拼=美术风格底座+换行+主体句(1017 反序令,逐字),得 {out[:50]!r}…"
    # 换行守卫(合成多行美术风格底座):美术风格底座 内换行原样保留,禁空行分隔/禁压缩
    ml = "锁A行1\n锁A行2"
    out_ml = node.assemble(主体句="主体句例", BASE="", 锁层A全文=ml)[0]
    lines = out_ml.split("\n")
    assert lines[-1] == "主体句:主体句例"          # 尾行=主体句(1017 反序令)
    assert lines == ["锁A行1", "锁A行2", "主体句:主体句例"], \
        "美术风格底座 内换行应原样保留(两段拼≠两行;实现误用 \\n\\n 拼段即红)"
    assert out_ml.startswith(ml)           # 首段=美术风格底座 逐字
    # 中性化双关警告(design §2.2):自由型正常态+非自由型请检查连线
    warn = capsys.readouterr().out
    assert "[MyQi21PromptAssembly]" in warn and "两段拼" in warn
    assert "自由型" in warn and "正常态" in warn
    assert "非自由型" in warn and "检查连线" in warn


# ── ⑥ 1005 案B:负面词=merge(BASE负面, 美术风格底座负面)——型负面在前+去重 ──
def test_7_base_negative_merged_with_lock_negative():
    """案B 口1 真值锚(design §8.1 ②):负面词=_merge_negative(BASE负面,
    美术风格底座负面)——①型负面 token 在前、美术风格底座负面在后(K2 my_styles 单源复用);
    ②BASE负面=真源家人物海报型 negative_text(全角逗号清单)→1108 粒状拆 token
    在前、底座负面粒状在后,半角", "拼接;③整 token 相等才去重:
    BASE负面 传整段美术风格底座负面=去重裸输出;④半角逗号清单 token 归一并
    ("A,B"→"A, B",merge 保守重组纪律);⑤空串/纯空白=裸美术风格底座负面兜底
    (BASE负面 独立于 BASE 判空——BASE 空不妨碍型负面在场)。"""
    node = MyQi21PromptAssembly()
    lock = _lock_neg()
    data = json.loads(assembly._BASES_FILE.read_text(encoding="utf-8"))
    renwu_neg = next(e for e in data["types"] if e["zh"] == "人物海报")["negative_text"]
    # ①+②:型负面在前,美术风格底座在后
    got = node.assemble(主体句="S", BASE="B", BASE负面=renwu_neg,
                        锁层A全文="L")[1]
    assert got == ", ".join(layers_mod.merge_negative_tokens(renwu_neg, lock)), \
        f"merge 应=型负面粒状在前+美术风格底座粒状在后 半角\", \"拼接,得 {got[:60]!r}…"
    assert got == ", ".join(assembly.merge_negative_tokens(renwu_neg, lock)), \
        "装配器负面应与 _qi21_layers 单源同值(1108 收编,防两处实现漂移)"
    # ③:整 token 相等去重(粒状形下=逐 token 全消,裸输出不变)
    dup = node.assemble(主体句="S", BASE="B", BASE负面=lock, 锁层A全文="L")[1]
    assert dup == lock, "BASE负面=整段美术风格底座负面 应去重裸输出(整 token 相等才去重)"
    # ④:半角逗号清单 token 化归并
    tokens = node.assemble(主体句="S", BASE="B", BASE负面="甲,乙",
                           锁层A全文="L")[1]
    assert tokens == f"甲, 乙, {lock}", f"半角逗号 token 应归一重组(尾接粒状底座负面),得 {tokens[:40]!r}"
    # ⑤:空串/纯空白/缺键=裸美术风格底座负面兜底;BASE 空=两段拼不妨碍负面输出
    for empty in ("", "   "):
        got2 = node.assemble(主体句="S", BASE="", BASE负面=empty,
                             锁层A全文="L")[1]
        assert got2 == lock, f"BASE负面={empty!r} 应=裸美术风格底座负面兜底,得 {got2[:30]!r}"


# ── ⑦ 1005 案B:美术风格底座负面 mtime 现读(遗留债9 回归锁)──────────────────
def test_8_lock_negative_mtime_hot_read(tmp_path):
    """负面词=每次装配 mtime 现读(修前=_LOCK_A_NEG import 快照:热改美术风格底座
    负面须重启引擎才生效,违背全链热读纪律)——同进程换数据文件→mtime 变
    →下次 assemble 即新值;positive default 面不受影响(美术风格底座 widget default
    求值一次属 INPUT_TYPES default 家法,非负面输出面)。"""
    real_path, real_cache = assembly._BASES_FILE, assembly._lock_cache
    try:
        data = json.loads(real_path.read_text(encoding="utf-8"))
        data["art_style_base"]["negative_text"] = "热改底座负面甲，热改底座负面乙"
        fake = tmp_path / "qi21_bases_hot.json"
        fake.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        assembly._BASES_FILE = fake
        assembly._lock_cache.update(mtime=None, data=None)  # mtime 失效重扫
        got = MyQi21PromptAssembly().assemble(主体句="S", BASE="B",
                                              BASE负面="型负面", 锁层A全文="L")[1]
        assert got == "型负面, 热改底座负面甲, 热改底座负面乙", \
            f"热改美术风格底座负面应现读生效(遗留债9:import 快照回潮即红;1108 粒状形),得 {got!r}"
    finally:
        assembly._BASES_FILE = real_path
        assembly._lock_cache.update(mtime=None, data=None)
    # 还原后回真值(缓存失效重扫回真源)
    got2 = MyQi21PromptAssembly().assemble(主体句="S", BASE="B",
                                           锁层A全文="L")[1]
    assert got2 == _lock_neg()


@pytest.mark.parametrize("kind", ["人物海报", "人脸基准", "设定卡"])
def test_type_assembly_keeps_style_type_subject_order(kind):
    """普通、透明与设定卡直写路统一三层顺序，固定版式逐字保留。"""
    data = json.loads(assembly._BASES_FILE.read_text(encoding="utf-8"))
    entry = next(item for item in data["types"] if item["zh"] == kind)
    subject = "青年男性刀修，玄色劲装束袖束腰，短刀完整收在鞘中。名号「玄刀客」。"
    style = data["art_style_base"]["positive_text"]
    before_entry = json.dumps(entry, ensure_ascii=False, sort_keys=True)
    result, _ = MyQi21PromptAssembly().assemble(
        BASE=entry["positive_text"], 主体句=subject, 锁层A全文=style,
        组装用途="道劫美术类型",
    )
    style_part, type_marker, remainder = result.partition("\n类型句:")
    type_part, subject_marker, subject_part = remainder.rpartition("\n主体句:")
    assert style_part == style
    assert type_marker and subject_marker and subject_part == subject
    if kind == "设定卡":
        assert entry["subject_first"] is True
        assert type_part == entry["positive_text"]
        assert "标题带通栏：本带整带留空，通栏素净，无任何文字。" in type_part
        assert "三图同一件武器，状态服从主体句" in type_part
        assert "第四区「能力」两格整格净空留白，除角标外仅存空白。" in type_part
        assert "主体明确提供名号时" not in type_part
    else:
        expected_type = (assembly.strip_rgba_decl(entry["positive_text"])
                         if entry["rgba_default"] else entry["positive_text"])
        assert type_part == expected_type
    assert json.dumps(entry, ensure_ascii=False, sort_keys=True) == before_entry
