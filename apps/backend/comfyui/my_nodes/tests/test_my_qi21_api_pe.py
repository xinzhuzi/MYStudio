# 1006 API版PE(MyQi21ApiPE)单测:形状对上游+容错透传+JSON剥壳+教材热读。
# 加载纪律:importlib.util.spec_from_file_location 直载 nodes/ 文件(不 import
# my_nodes 包,同 test_my_qi21_prompt_select 勿 import 化禁令)。
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

_NODE = Path(__file__).resolve().parents[1] / "nodes" / "my_qi21_api_pe.py"
_spec = importlib.util.spec_from_file_location("my_qi21_api_pe_uut", _NODE)
api_pe = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(api_pe)

# 1006 实测答文样例(27B 真身输出形:前后噪声+单行 JSON)
_SAMPLE = ('\n\n{"rewritten_prompt": "竖构图，写实东方仙侠插画风格画面中，一位筑基后期的'
           '年轻女修独自伫立在山门石阶最上一级", "negative_prompt": "模糊, 水印", '
           '"wh_ratio": "2:3"}')


def test_shape_matches_upstream_five_ports():
    """五口与上游 QwenImage21_T2IPromptRewrite 逐口同名(换 type 即接,出线零动)。"""
    node = api_pe.MyQi21ApiPE()
    # 1006 三轮:双口出(正向/负向;wh_ratio/thinking/parse_ok 退役)
    assert node.RETURN_TYPES == ("STRING", "STRING", "BOOLEAN", "INT", "INT")
    assert node.RETURN_NAMES == ("正向提示词", "负向提示词", "透明模式", "画幅宽", "画幅高")
    req = node.INPUT_TYPES()["required"]
    # 1006 七轮:装配内置——配置槽;1007 增 thinking_effort(尾插保旧工作流
    # widgets_values 位序不漂移);上下文/正负/型/画幅全在 optional
    assert list(req) == ["api_url", "model", "temperature", "max_tokens", "timeout_sec", "thinking_effort", "AI扩写开关"], \
        f"required 应恰七配置槽(1007 增思考档位;1016 增 AI扩写开关,尾插保旧工作流位序),得 {list(req)}"
    assert req["AI扩写开关"][0] == "BOOLEAN" and req["AI扩写开关"][1].get("default") is False, \
        "AI扩写开关=BOOLEAN 默认关，缺省直拼且不请求模型"
    opt_all = node.INPUT_TYPES()["optional"]
    assert opt_all["底座档位"][0] == ["并入", "裸测"] and opt_all["底座档位"][1].get("default") == "并入", \
        "底座档位住 optional(1016 实弹:required 槽 API 校验不吃签名默认值,旧工作流会整图拒收)"
    opt = node.INPUT_TYPES()["optional"]
    # 1006 批C 七路直连:九入序=系统提示词/色卡/美术风格底座/型底座/正向提示词/
    # 负向提示词/透明模式(与两 json [4013] inputs 槽序互锁;型底座←[4010].0/
    # 正向←边界 -10.0/负向←边界 -10.2 三外部原文参考路)
    assert list(opt) == ["系统提示词", "色卡", "美术风格底座-正向", "美术风格底座-负向", "正向提示词", "负向提示词", "类型句正向", "类型句负向", "画幅宽", "画幅高", "透明模式", "底座档位"], \
        f"optional 槽序漂移(1006 十轮十槽),得 {list(opt)}"
    for k in ("系统提示词", "色卡", "美术风格底座-正向", "美术风格底座-负向", "类型句正向", "正向提示词", "负向提示词", "类型句负向"):
        assert opt[k][0] == "STRING" and opt[k][1].get("forceInput") is True, \
            f"{k} 应 forceInput 纯槽(1006 六轮:带名连线点)"
    assert opt["透明模式"][0] == "BOOLEAN" and opt["透明模式"][1].get("forceInput") is True
    assert req["api_url"][1]["default"] == "http://192.168.0.101:1234"
    assert req["model"][1]["default"] == "qwen3.5-9b-uncensored-hauhaucs-aggressive"


def test_passthrough_when_service_unreachable():
    """LM Studio 不可达→透传 {ui, result}=PE关同效不炸产线(1006 四轮双载荷)。"""
    node = api_pe.MyQi21ApiPE()
    got = node.rewrite(正向提示词="测试主体句原样透传", 类型句正向="BASE层",
                       **{"美术风格底座-正向": None, "美术风格底座-负向": None}, 色卡=None, 类型句负向="模糊", api_url="http://127.0.0.1:9",
                       model="x", temperature=0.7, max_tokens=256, timeout_sec=10, AI扩写开关=True)
    pos, neg = got["result"][0], got["result"][1]
    assert pos.startswith("类型句:BASE层\n主体句:测试主体句原样透传"), \
        f"不可达应输出自装配正稿(恒有输出;1017 裁定:底座槽 None=两段不硬塞),得头40={pos[:40]!r}"
    # 1017 裁定随迁:负向同正立——美术风格底座-负向 槽缺席=底座负面离场,
    # 热读兜底废止(my_qi21_api_pe.py:1017 注)→降级负向=在场源(类型句负向)
    # 合并去重直出,恰为传入「模糊」;旧「热读兜底三源含水印」锚随裁定退役
    assert neg == "模糊", \
        f"降级负向=在场源合并(底座负面槽 None=离场不硬塞;1017),得 {neg[:60]!r}"
    assert got["ui"]["api_pe_pos"][0] == pos and got["ui"]["api_pe_neg"][0] == neg, \
        "ui 载荷须与 result 同文(JS 展示框回填源)"


@pytest.mark.parametrize('transparent', [False, True])
def test_default_switch_off_skips_llm_and_returns_direct_assembly(monkeypatch, transparent):
    """缺省 PE 关闭：零模型请求直拼三层装配直出。
    探活器一旦被调即红——缺省关闭必须在任何网络动作之前返回。"""
    node = api_pe.MyQi21ApiPE()
    calls = []
    def reject_http(*args, **kwargs):
        raise AssertionError('default-off PE must not construct/send a model request')
    monkeypatch.setattr(api_pe._LAN_OPENER, 'open', reject_http)
    orig_alive = api_pe._alive
    api_pe._alive = lambda u: calls.append(u) or True  # 探活被调=发了请求路径
    try:
        got = node.rewrite(正向提示词="玄衣少年立于山门", 类型句正向="国风少年底座句",
                           类型句负向="模糊", 画幅宽=832, 画幅高=1216,
                           api_url="http://127.0.0.1:9", 透明模式=transparent)
    finally:
        api_pe._alive = orig_alive
    assert calls == [], f"开关关闭不得触发任何探活/请求,实测 {calls}"
    pos, neg, tr, w, h = got["result"]
    assert pos == "类型句:国风少年底座句\n主体句:玄衣少年立于山门", \
        f"透明开关不改变装配顺序;底座槽未接线=两段,不得热读补入,得={pos!r}"
    assert "模糊" in neg, "负向仍三源程序合并(型负面必在;底座负面随真源,勿锚具体词——并行域)"
    assert (tr, w, h) == (transparent, 832, 1216), "透明/宽/高原样直出"
    assert got["ui"]["api_pe_status"] == ["关闭:直拼三层装配(未请求模型)"], \
        "ui 状态须明示关闭直拼(JS 展示框可见)"
    assert got["ui"]["api_pe_pos"][0] == pos, "ui 载荷与 result 同文"


def test_balanced_json_strips_noise():
    """答文剥壳:前后噪声里的单行 JSON 能取出;纯垃圾返 None。"""
    obj = api_pe._balanced_json(_SAMPLE)
    assert obj and obj["wh_ratio"] == "2:3" and "筑基后期" in obj["rewritten_prompt"]
    assert api_pe._balanced_json("完全不是JSON的答文") is None


def test_system_prompt_hotread_with_patches():
    """教材热读:真源在场时含中文教材标记。
    1007 起 /no_think 尾巴退役(五探实弹:文本软开关被 aggressive finetune 无视;
    思考控制改走顶层 reasoning_effort,接线见 thinking_effort 档位)。
    1008 S2 终裁:教材不再载负向职责——negative_prompt/负面清单引用彻底移除,
    输出契约收敛单键 rewritten_prompt(负向键存在则忽略)。"""
    text = api_pe._build_system(None, None)
    assert not text.rstrip().endswith("/no_think"), "/no_think 已退役(1007)"
    assert "八步工作法" in text and "rewritten_prompt" in text
    assert "negative_prompt" not in text, "教材不得再载负向职责/负面清单引用(1008 终裁)"
    assert "负面清单生成" not in text, "负面清单生成节已删(模型输入已无负面清单)"
    # 字数=软参考现行句(教材重写:旧「300-800字/软参考」句式入史,现行=第八步
    # 「篇幅随信息复杂度决定…不设最低字数,不为凑字数增添物件」——语义同=软参考非硬线)
    assert "篇幅随信息复杂度决定" in text and "不设最低字数" in text \
        and "不为凑字数增添物件" in text, "字数=软参考(篇幅随信息复杂度,非硬线)"
    assert "色卡选题" in text and "透明模式" in text and "冲突裁决" in text and "八步工作法" in text, \
        "合并教材=原文八步+色卡选题(必做)+透明+裁决序(旧「色卡全库」句随重写退役)"


def test_registered_in_node_mappings():
    """注册面:__init__.py NODE_CLASS_MAPPINGS/DISPLAY 双挂。"""
    root = Path(__file__).resolve().parents[1]
    src = (root / "__init__.py").read_text(encoding="utf-8")
    assert '"MyQi21ApiPE": MyQi21ApiPE' in src, "NODE_CLASS_MAPPINGS 缺注册"
    assert '"MyQi21ApiPE": "漫影 API扩写PE"' in src, "DISPLAY 缺注册"


def test_full_context_assembly_1006r2():
    """二轮全上下文:色卡/风格热读进系统提示与用户消息;禁复述铁律在场。"""
    node = api_pe.MyQi21ApiPE()
    text = api_pe._build_system(None, None)
    assert "色卡全库" in text and "透明模式" in text and "冲突裁决" in text and "八步" in text, \
        "十一轮教材=原文八步+42色+透明+裁决"
    assert "八步工作法" in text, "JSON 输出铁律必须在(结构化解析)"
    assert "色卡" in text, "色卡块必须进系统提示(词表+落点纪律)"
    style, colors = api_pe._context_materials()
    assert len(style) > 100 and "淡墨" in colors, "art_style_base(126字瘦身稿)与 color_lexicon 热读在场(slim_a_1017 重锚)"
    import inspect
    sig = inspect.signature(node.rewrite)
    for k in ("正向提示词", "负向提示词", "类型句正向", "类型句负向", "画幅宽", "画幅高",
              "透明模式", "系统提示词", "色卡"):
        assert k in sig.parameters, f"{k} 须进签名(七轮十入,装配内置)"
    # 1008 底座双槽(连字符键不能作形参)走 **kw 通路
    assert any(p.kind == p.VAR_KEYWORD for p in sig.parameters.values()), "底座双槽连字符键须 **kw 通路"


def test_chat_url_suffix_rules_1007():
    """1007 云端支持:端点拼接三态——LM Studio 补 /v1/、v4 系只补 /chat/、全 URL 原样。"""
    assert api_pe._chat_url("http://192.168.0.101:1234") == \
        "http://192.168.0.101:1234/v1/chat/completions"
    assert api_pe._chat_url("http://127.0.0.1:1234") == \
        "http://127.0.0.1:1234/v1/chat/completions"
    assert api_pe._chat_url("https://open.bigmodel.cn/api/paas/v4") == \
        "https://open.bigmodel.cn/api/paas/v4/chat/completions"
    assert api_pe._chat_url("https://x.example/v1") == \
        "https://x.example/v1/chat/completions"
    assert api_pe._chat_url("https://x.example/api/v4/chat/completions") == \
        "https://x.example/api/v4/chat/completions"


def test_cloud_key_env_priority_1007(monkeypatch):
    """1007 云端鉴权:env 优先于钥匙串;key 永不落工作流/文档(无控件承载)。"""
    monkeypatch.setenv("MYSTUDIO_QI21_PE_KEY", "env-key-123")
    api_pe._CLOUD_KEY_CACHE = None
    try:
        assert api_pe._cloud_key() == "env-key-123"
    finally:
        api_pe._CLOUD_KEY_CACHE = None
    # 无 env 时走钥匙串兜底(测机上真有一条,只验形态:非空 str 或空串皆合法)
    monkeypatch.delenv("MYSTUDIO_QI21_PE_KEY", raising=False)
    v = api_pe._cloud_key()
    assert isinstance(v, str)
    api_pe._CLOUD_KEY_CACHE = None
    # 控件面零新增:云端凭证不进 INPUT_TYPES(key 明文禁令)
    assert "api_key" not in node_required_keys()


def node_required_keys():
    return list(api_pe.MyQi21ApiPE.INPUT_TYPES()["required"])


def test_cloud_key_runtime_takes_priority_1007(monkeypatch):
    """1007 UI 控件通道:运行时 key(_RUNTIME_KEY,引擎内存)>env>钥匙串;
    控件值不进 INPUT_TYPES(key 永不落工作流),路由注册在无 server 环境静默跳过。"""
    monkeypatch.setattr(api_pe, "_RUNTIME_KEY", "runtime-key", raising=False)
    monkeypatch.setenv("MYSTUDIO_QI21_PE_KEY", "env-key")
    api_pe._CLOUD_KEY_CACHE = None
    try:
        assert api_pe._cloud_key() == "runtime-key"
    finally:
        api_pe._RUNTIME_KEY = None
        api_pe._CLOUD_KEY_CACHE = None
        monkeypatch.delenv("MYSTUDIO_QI21_PE_KEY", raising=False)
    # 路由注册函数在无 PromptServer 环境可安全调用(单测直载即此形态)
    api_pe._register_key_route()  # 不抛即过


def test_cloud_targets_builtin_local_guaranteed_1007night():
    """1007夜脏图役补强+用户令「不用本地接,用 Windows 的 LM Studio 接」:
    云端模式目标链=云端在前+api_url列表+内置兜底对(恒 Windows 9B)强制链尾
    去重——api_url 被填成云端地址(00011 实弹形态)时 9B 仍在链;
    Mac 本机 27B(127.0.0.1:1234)不进兜底。"""
    # 00011 形态:api_url 填了云端 anthropic 口,本地列表被挤掉
    urls, models = api_pe._cloud_targets(
        "https://open.bigmodel.cn/api/anthropic", "GLM-5.3")
    assert urls[0] == api_pe._CLOUD_URL.rstrip("/") and models[0] == api_pe._CLOUD_MODEL, \
        "云端永远打头"
    assert "http://192.168.0.101:1234" in urls, \
        f"内置 Windows 9B 必须兜底在场(00011 实弹:云端429+本地不在链=透传=脏图),得 {urls}"
    assert "http://127.0.0.1:1234" not in urls, \
        f"Mac 本机 27B 出局(1007夜用户令「不用本地接」),得 {urls}"
    i = urls.index("http://192.168.0.101:1234")
    assert models[i] == "qwen3.5-9b-uncensored-hauhaucs-aggressive", "内置对 URL/model 配对"
    assert urls[-1] == "http://192.168.0.101:1234", "内置兜底=Windows 9B 钉链尾"

    # api_url 留空:恰云端+Windows 9B 两条
    urls2, models2 = api_pe._cloud_targets(None, None)
    assert urls2 == [api_pe._CLOUD_URL.rstrip("/"), "http://192.168.0.101:1234"], \
        f"空 api_url 应恰云端+Windows 9B,得 {urls2}"
    assert models2 == [api_pe._CLOUD_MODEL, "qwen3.5-9b-uncensored-hauhaucs-aggressive"]

    # api_url 本来就含 Windows 9B:去重不双插
    urls3, _ = api_pe._cloud_targets("http://192.168.0.101:1234", "m1")
    assert urls3.count("http://192.168.0.101:1234") == 1, "内置对去重"
    assert len(urls3) == 2, f"应恰云端+Windows 9B,得 {urls3}"


def test_sanitize_negative_strips_dirty_words_1008():
    """1007 立「解决脏问题」/1008 S1 根修(负向解耦终裁):扩写自补的构图景深词
    (远处/背景等)按整词剥,其余负面词逐条保留不改写;全脏输入清洗后返回空串
    (旧=回传原文,脏词泄漏进负向编码器的缺陷就此根修);空串原样;中英文逗号同规。"""
    dirty = "模糊, 水印, 远处，背景, 写实油画, 远景, 景深"
    out = api_pe._sanitize_negative(dirty)
    for w in api_pe._NEG_DIRTY_WORDS:
        assert w not in out.split(", "), f"{w} 应被整词剥除"
    assert "模糊" in out and "水印" in out and "写实油画" in out
    # 全脏=空串,不回传原文(中英文逗号两式);合法词原样保留零改写
    assert api_pe._sanitize_negative("远处,背景") == ""
    assert api_pe._sanitize_negative("远处，背景") == ""
    assert api_pe._sanitize_negative("远景，近景，中景，景深") == ""
    assert api_pe._sanitize_negative("") == ""
    assert api_pe._sanitize_negative("模糊") == "模糊"


# ── 1016 用户令「真关掉底座」:PE 内置装配侧裸测档(t2i 直写链的三段拼装在本节点) ──
def test_bare_mode_direct_assembly_drops_style_layers():
    """裸测:正向=主体句+类型句两段(底座段离场),负向=型负面+外部负面(底座负面离场)。"""
    got = api_pe.MyQi21ApiPE().rewrite(
        正向提示词="崖顶青年", 类型句正向="人物型文", 类型句负向="脏污",
        负向提示词="多余手指", AI扩写开关=False, 底座档位="裸测")
    pos, neg = got["result"][0], got["result"][1]
    assert pos == "类型句:人物型文\n主体句:崖顶青年", f"裸测正向应两段,得={pos!r}"
    assert "工笔" not in pos
    assert "模糊" not in neg, "底座负面(热读首词=模糊)不应入场"
    assert "脏污" in neg and "多余手指" in neg


def test_bare_mode_empty_type_stays_subject_only():
    """裸测+类型句空:仅主体句一段——热读兜底『空槽回底座』语义在此档失效。"""
    got = api_pe.MyQi21ApiPE().rewrite(正向提示词="崖顶青年", AI扩写开关=False, 底座档位="裸测")
    assert got["result"][0] == "主体句:崖顶青年"


def test_bare_mode_registered_in_pe_choices():
    inputs = api_pe.MyQi21ApiPE.INPUT_TYPES()
    choices = inputs["optional"]["底座档位"][0]
    assert choices == ["并入", "裸测"] and inputs["optional"]["底座档位"][1]["default"] == "并入"


# ── 1017 用户裁定(怒斥定谳):[4032] 旁路=底座必须离场——热读兜底=硬塞,废除 ──
def test_bypassed_style_slot_means_no_base_layer():
    """美术风格底座-正向/-负向 槽缺席(旁路/未接线)=底座正负全离场,热读兜底废止。"""
    got = api_pe.MyQi21ApiPE().rewrite(
        正向提示词="aa", 类型句正向="美宣型文", 类型句负向="脏污",
        **{"美术风格底座-正向": None, "美术风格底座-负向": None},
        色卡=None, AI扩写开关=False)
    pos, neg = got["result"][0], got["result"][1]
    assert pos == "类型句:美宣型文\n主体句:aa", f"旁路底座应两段,得={pos!r}"
    assert "工笔" not in pos and "网文封面画风" not in neg, "底座正/负零残留"
    assert "脏污" in neg


@pytest.mark.parametrize("transparent", [False, True])
def test_wired_style_slot_still_wins(transparent):
    """槽有值(节点激活)=照用——旁路语义只改『缺席』分支,覆写路不动。"""
    got = api_pe.MyQi21ApiPE().rewrite(
        正向提示词="aa", 类型句正向="型文",
        **{"美术风格底座-正向": "自定义底座句", "美术风格底座-负向": "自定义负面"},
        色卡=None, AI扩写开关=False, 透明模式=transparent)
    assert got["result"][0].startswith("自定义底座句")
    assert "自定义负面" in got["result"][1]


@pytest.mark.parametrize("type_name", ["人脸基准", "设定卡"])
@pytest.mark.parametrize("transparent", [False, True])
@pytest.mark.parametrize("ai_enabled", [False, True])
def test_direct_and_fallback_keep_style_type_subject_order(monkeypatch, type_name, transparent, ai_enabled):
    """直出与失败回退均遵循三段顺序,设定卡只解析内容,不反转层序。"""
    entry = next(t for t in api_pe._load_bases_node()["types"] if t["zh"] == type_name)
    subject = "青年男修，光洁的头颅，玄色劲装。名号「玄刀客」。"
    style = "美术风格底座：国风二维动漫手绘插画。"
    monkeypatch.setattr(api_pe, "_RUNTIME_KEY", "")
    monkeypatch.setattr(api_pe, "_alive", lambda *args, **kwargs: False)
    out = api_pe.MyQi21ApiPE().rewrite(
        正向提示词=subject, 类型句正向=entry["positive_text"],
        透明模式=transparent, AI扩写开关=ai_enabled,
        **{"美术风格底座-正向": style},
    )
    type_text = api_pe.strip_rgba_decl(entry["positive_text"]).strip() if transparent else entry["positive_text"]
    if type_name == "设定卡":
        type_text = api_pe._resolve_card_conditionals(type_text, subject)
        # 当前固定版式没有旧名号条件句，主体内容不能重写标题带。
        assert type_text == entry["positive_text"]
        assert "标题带通栏：本带整带留空，通栏素净，无任何文字。" in type_text
    expected = f"{style}\n类型句:{type_text}\n主体句:{subject}"
    assert out["result"][0] == out["ui"]["api_pe_pos"][0] == expected



@pytest.mark.parametrize("transparent", [False, True])
def test_ai_request_context_keeps_style_type_subject_order(monkeypatch, transparent):
    """AI开启时发送的正文与上下文顺序一致，失败回退也保留同一正稿。"""
    import json

    subject = "青年男修立于山门。"
    style = "美术风格底座：国风二维动漫手绘插画。"
    type_text = "单一角色的正面头颈特写。"
    sent = []

    def capture_request(request, **kwargs):
        sent.append(json.loads(request.data.decode("utf-8")))
        raise ConnectionError("offline request capture")

    monkeypatch.setattr(api_pe, "_RUNTIME_KEY", "")
    monkeypatch.setattr(api_pe, "_alive", lambda *args, **kwargs: True)
    monkeypatch.setattr(api_pe._LAN_OPENER, "open", capture_request)
    out = api_pe.MyQi21ApiPE().rewrite(
        正向提示词=subject, 类型句正向=type_text,
        透明模式=transparent, AI扩写开关=True,
        **{"美术风格底座-正向": style},
    )
    expected = f"{style}\n类型句:{type_text}\n主体句:{subject}"
    assert len(sent) == 1
    message = sent[0]["messages"][-1]["content"]
    assert message.startswith(expected + "\n\n")
    assert "[正稿结构] 美术风格底座\n类型句\n主体句 三层(基底即上文)" in message
    assert "[正稿结构] 主体句\n型底座\n美术风格底座" not in message
    assert out["result"][0] == out["ui"]["api_pe_pos"][0] == expected


def test_resolve_card_conditionals_definite_output_and_canon_untouched():
    """1017 旧条件句兼容:用独立旧稿夹具，不要求当前固定版式含旧模板。

    四规则=名号内联/劲装落形/收鞘落态/能力区净空+无灵兽;原句缺席 fail-closed。
    """
    bases = api_pe._load_bases_node()
    canon = (
        "标题栏中央放置角色名号，主体明确提供名号时逐字使用，未提供时标题栏留白仅存细线边饰；\n"
        "服装袖型、衣长与裤裙形制服从主体，主体为劲装时呈束袖束腰上衣与分开的双腿裤装，武器长短和材质服从主体；\n"
        "武器的收鞘、出鞘或残损状态服从主体事实；完整武器两端均入画，局部图与完整图对应同一件武器；"
        "来源为收鞘态时，完整图与所有局部图均保持收鞘态。各特写只呈现实际存在的部件；"
        "主体未提供武器、鞘或配饰装备时，对应槽位保留净空，格面留白。\n"
        "底部第四区为能力资料：主体明确提供技能或术法时，上格展示一幅该能力的独立效果，下格展示其关键形态或作用部位；"
        "主体未提供时，该区保留净空，仅标注“能力未设定”。来源明确带有灵兽时，另用独立附板展示完整兽形与兽类细节，"
        "附板独立排布；来源未带灵兽时，本板保持人物设定板内容。"
    )
    subj = ("青年男性刀修，剑眉星目；玄色劲装束袖束腰配双腿裤装，乌黑长发高束马尾，"
            "左腰侧黑革刀带悬一柄短刀，刀身完整收在鞘中。名号「玄刀客」。")
    out = api_pe._resolve_card_conditionals(canon, subj)
    assert out != canon, "至少一条规则应命中"
    assert "标题栏中央逐字放置角色名号「玄刀客」" in out
    assert "主体明确提供名号时" not in out
    assert "服装呈束袖束腰上衣与分开的双腿裤装" in out
    assert "主体为劲装时" not in out
    assert "完整图与所有局部图均保持收鞘态" in out and "残损状态服从主体事实" not in out
    assert out.count("该区保留净空，仅标注“能力未设定”") >= 1
    assert "不生成灵兽" not in out and "来源没有灵兽" not in out
    assert "主体未提供技能或术法时" not in out and "灵兽时" not in out.replace("不生成灵兽", "")
    assert api_pe._resolve_card_conditionals(canon, "") == canon
    # canon 不被函数改动(纯函数)
    assert bases == api_pe._load_bases_node()
    # fail-closed:模板句漂移(缺一句)时其余规则照常,缺席句不炸
    drift = canon.replace("标题栏中央放置角色名号，主体明确提供名号时逐字使用，未提供时标题栏留白仅存细线边饰；", "X")
    out2 = api_pe._resolve_card_conditionals(drift, subj)
    assert "标题栏中央逐字放置" not in out2 and "服装呈束袖束腰上衣" in out2
