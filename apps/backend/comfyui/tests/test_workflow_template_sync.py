#!/usr/bin/env python3
"""工作流模板同步门禁(1123 用户令:模板不许落后源件,漂移必须当场红+可定位)。

背景:App 发车模板(frontend/lib/comfyui/h3/templates/h3-*.api.json)是画布/UI 源件的
「适配形态」(四针适配:提示词占位/图名/前缀),不是裸转换——所以本门不做字节比对,
做**语义指纹比对**:类谱/lora 谱/调度器谱/布尔默认/关键接线。适配层合法差异(占位文本、
MyShot 锚摘除)走白名单逐条注明;任何结构漂移(少一段采/换 lora/改步数/换接线)当场红。

真源关系(1123 盘点):
  单镜.json(画布)            → h3-single-shot-template.api.json
  单镜.json + 上行 API + 界面图 h3-single-shot-template.json = 三件同一段「提示词扩写」,
      由 build/scripts/h3_pe_segment_build.py 生成(1207 提示词扩写役;test_single_shot_generator_fixed_point)
  一镜到底-分段.json(画布)    → h3-multiseg-template.api.json(另有 1118 生成器幂等重放)
  一镜到底-分段.json + 上行 API → h3-multiseg-template.json(记账界面图;1123 D17 另有界面图生成器幂等重放)
  h3-shot-template.json(UI)  → h3-shot-template.api.json(i2v31)
  pika-shot-template.json    → pika-shot-template.api.json
  pika-ref-shot-template.json→ pika-ref-shot-template.api.json
  fasth3-shot-template.json  → fasth3-shot-template.api.json
  h3-shot-template-ref2va.json = UI-only 无 API 面(不发车,免检)

跑法:cd apps && uv run pytest backend/comfyui/tests/test_workflow_template_sync.py -q
"""
import json
import unittest
from collections import Counter
from pathlib import Path

TESTS = Path(__file__).resolve().parent
FRONTEND = TESTS.parents[2] / "frontend/lib/comfyui/h3/templates"
WORKFLOWS = TESTS.parents[0] / "workflows"
UI_ONLY = {"Note", "MarkdownNote", "Reroute"}
# 命名口(开关分支/prompt):画布侧按输入口名回溯,不按槽类型筛(开关节点的分支槽类型随载荷变)
NAMED_SLOTS = ("on_true", "on_false", "switch", "prompt")
# 提示词扩写段(1207):6000 段里不进 API 面的件(两个预览 + 说明)。「扩写状态」预览 6038 不在此列:
# 它挂在 6032 下游,进 API 面给 App 读空稿回退痕迹(1209)。
PE_PREVIEW_IDS = {6023, 6024, 6107}
PE_NOTE_ID = 6041
# 1215 分段线图内扩写段的说明节点 6109 也不进 API 面(与单镜 6041 同口径)
PE_NOTE_IDS = {PE_NOTE_ID, 6109}
# 三个开关在画布件与 API 模板里真假支互换(两边模式开关 1061 的极性相反,是既有状态)
PE_POLAR_IDS = {6011, 6033, 6014}


def load_canvas(path: Path) -> dict:
    return json.loads(path.read_text())


def load_api(path: Path) -> dict:
    return json.loads(path.read_text())


def canvas_nodes(d: dict) -> list:
    """画布全节点(含子图递归——qi21 刻碑:恒递归 definitions.subgraphs)。"""
    ns = list(d.get("nodes", []))
    for sg in d.get("definitions", {}).get("subgraphs", []):
        ns += sg.get("nodes", [])
    return ns


def api_nodes(t: dict) -> list:
    return [{"id": k, "type": v["class_type"], "inputs": v["inputs"]} for k, v in t.items()]


def class_census(nodes: list) -> Counter:
    return Counter(n["type"] for n in nodes if n["type"] not in UI_ONLY)


def _canvas_widget_lora(n: dict):
    wv = n.get("widgets_values") or []
    name = wv[0] if wv else None
    strength = wv[1] if len(wv) > 1 and isinstance(wv[1], (int, float)) else None
    return (name, strength)


def _api_lora(inputs: dict):
    name = inputs.get("lora_name") or inputs.get("adapter_name")
    strength = inputs.get("strength_model", inputs.get("adapter_strength"))
    return (name, strength)


LORA_CLASSES = {"LoraLoaderModelOnly", "LoraLoader", "ViggleTurboLora", "Load LakonLab Adapter"}


def lora_census(nodes: list) -> Counter:
    out = Counter()
    for n in nodes:
        if n["type"] in LORA_CLASSES:
            out[_canvas_widget_lora(n) if "widgets_values" in n else _api_lora(n["inputs"])] += 1
    return out


def scheduler_census(nodes: list) -> Counter:
    """BasicScheduler(scheduler,steps,denoise) 谱——步数漂移的机器哨。"""
    out = Counter()
    for n in nodes:
        if n["type"] != "BasicScheduler":
            continue
        if "widgets_values" in n:
            wv = n["widgets_values"]
            out[(wv[0], wv[1], wv[2])] += 1
        else:
            i = n["inputs"]
            out[(i.get("scheduler"), i.get("steps"), i.get("denoise"))] += 1
    return out


def boolean_defaults(nodes: list) -> Counter:
    out = Counter()
    for n in nodes:
        if n["type"] == "PrimitiveBoolean":
            v = (n.get("widgets_values") or [None])[0] if "widgets_values" in n else n["inputs"].get("value")
            out[v] += 1
    return out


def canvas_src_of(d: dict, dst: int, slot_type: str | None, in_name: str | None = None):
    """画布侧某节点某输入口的源节点类型。slot_type=None 表示不按槽类型筛(命名口:开关分支/prompt)。"""
    nodes = {n["id"]: n for n in canvas_nodes(d)}
    for l in d.get("links", []):
        if l[3] != dst or (slot_type is not None and l[5] != slot_type):
            continue
        if in_name is not None:
            hit = next((i for i in nodes[dst].get("inputs", []) if i.get("link") == l[0] and i.get("name") == in_name), None)
            if hit is None:
                continue
        return nodes[l[1]]["type"]
    return None


def api_src_of(t: dict, dst: str, in_name: str):
    v = t.get(dst, {}).get("inputs", {}).get(in_name)
    if isinstance(v, list):
        return t.get(v[0], {}).get("class_type")
    return None


def diff_report(name: str, got: Counter, want: Counter, allowed: set, why: str) -> list:
    issues = []
    for key in sorted(set(got) | set(want), key=str):
        g, w = got.get(key, 0), want.get(key, 0)
        if g == w:
            continue
        if key in allowed:
            continue
        issues.append(f"[{name}] {key}: 源={w} 模板={g}(差异未在白名单;白名单依据:{why})")
    return issues


PAIRS = [
    {
        "name": "三采-单镜(单镜.json→h3-single-shot-template)",
        "canvas": WORKFLOWS / "2_视频/H3视频/1_漫影自研/单镜.json",
        "api": FRONTEND / "h3-single-shot-template.api.json",
        # 模板四针适配摘 MyShot 收件箱锚(3061),UI 回写锚不进 API 直投面——1113 双胎役设计;
        # LoadAudio/AudioLock=音频参考注入组装期动态面(组装器注入),画布旁路承载(mode=4)供手动直跑,
        # .api 母本零改动——1130 单镜参考音频役裁定(design.md;1130 宿主批准加法式扩类)
        # PreviewAny=扩写段的预览节点,画布给人看用;预览是输出节点,进了 API 面会在扩写关时强拉扩写器——1207 提示词扩写役
        # (逐节点同步另见 test_single_shot_prompt_extender_synced)。例外是「扩写状态」6038:它挂在「提示词选择」6032
        # 下游,不会反过来拉起扩写器,所以进 API 面(1209 空稿回退留痕,App 从段A 回执读它),见上方 PE_PREVIEW_IDS。
        "class_allowed": {"MyShot", "LoadAudio", "MiniMaxH3NativeAudioLock", "PreviewAny"},
        "class_why": "MyShot=UI收件箱锚,API 面摘除(四针适配);LoadAudio/MiniMaxH3NativeAudioLock=音频参考注入组装期动态面,画布旁路承载,.api 零改动(design.md 裁定);PreviewAny=扩写段预览节点,最终提示词/思考过程两个画布专属、不进 API 面(1207);「扩写状态」6038 例外,进 API 面给 App 读空稿回退痕迹(1209)",
        "edges": [("5002", "video", "ReCaVSRUpscale"), ("5100", "on_false", "ReCaVSRUpscale"),
                  # 提示词扩写段(1207):三个条件节点的 prompt 都改吃「提示词选择」;选择的假支=原文字(节点 21)、
                  # 真支=空稿回退(1209 起不再直连扩写节点);画布与 API 两侧同锚同查(极性相反的三个开关另测)
                  ("6032", "switch", "PrimitiveBoolean"), ("6032", "on_false", "PrimitiveStringMultiline"),
                  ("6032", "on_true", "ComfySwitchNode"),
                  # 空稿回退(1209):6035 的真支=原文字、假支=扩写稿,switch=「扩写稿是否为空」
                  ("6035", "switch", "StringCompare"), ("6035", "on_true", "PrimitiveStringMultiline"),
                  ("6035", "on_false", "TextGenerateV2"),
                  ("2002", "prompt", "ComfySwitchNode"), ("2001", "prompt", "ComfySwitchNode"),
                  ("3031", "prompt", "ComfySwitchNode")],
    },
    {
        "name": "multiseg(一镜到底-分段.json→h3-multiseg-template)",
        "canvas": WORKFLOWS / "2_视频/H3视频/1_漫影自研/一镜到底-分段.json",
        "api": FRONTEND / "h3-multiseg-template.api.json",
        # multiseg=1118 生成器适配面(画布↔模板结构非同构):策略=生成器幂等重放+前后字节对账
        # (1123 P2:原 git 对账在 D15 无提交工作树下恒误红;字节对账=真「落后生成器」信号)
        "mode": "generator",
        "regen": [["uv", "run", "python", "build/scripts/multiseg_inline_facerefine_build_1118.py"],
                  ["uv", "run", "python", "build/scripts/h3_pe_segment_build_multiseg.py"]],
        "outputs": ["backend/comfyui/workflows/2_视频/H3视频/1_漫影自研/一镜到底-分段.json",
                     "frontend/lib/comfyui/h3/templates/h3-multiseg-template.api.json"],
        "edges": [("5002", "video", "ReCaVSRUpscale"), ("5100", "on_false", "ReCaVSRUpscale"),
                  ("4002", "video", "CreateVideo")],
    },
    {
        # 1123 D17:multiseg 记账界面图(组装器运行时克隆的发车模板,也是台账/产物元数据里
        # 「这镜跑的是哪张图」的载体)= 上一对的两个产物(画布件+API 模板)+ App 专用三节点
        # + API 对齐覆写,由界面图生成器派生。同走生成器重放+字节对账:画布件/API 模板改了
        # 而界面图没跟上=回正+报红点名。
        "name": "multiseg-ui(一镜到底-分段.json+.api→h3-multiseg-template.json)",
        "mode": "generator",
        "regen": ["uv", "run", "python", "build/scripts/multiseg_ui_template_build.py"],
        "outputs": ["frontend/lib/comfyui/h3/templates/h3-multiseg-template.json"],
        "canvas": WORKFLOWS / "2_视频/H3视频/1_漫影自研/一镜到底-分段.json",
        "api": FRONTEND / "h3-multiseg-template.api.json",
        "edges": [],
    },
    {
        "name": "i2v31(h3-shot-template→.api)",
        "canvas": FRONTEND / "h3-shot-template.json",
        "api": FRONTEND / "h3-shot-template.api.json",
        "class_allowed": set(),
        "class_why": "UI→API 纯转换(仅 UI-only 豁免)",
        "edges": [],
    },
    {
        # 1123 D16/K7 转正:底模分歧已裁(1105 用户令 637ad539 换芯 Cobijada=模板真源),
        # 生成器已认 Cobijada(UNET 名+models url 三处覆写)并重放零改写=产物即生成器真身
        "name": "pika(pika-shot-template→.api)",
        "canvas": FRONTEND / "pika-shot-template.json",
        "api": FRONTEND / "pika-shot-template.api.json",
        "class_allowed": set(),
        "class_why": "UI→API 纯转换",
        "edges": [],
    },
    {
        # 1123 D16/K7 转正(同上);类谱白名单=1101 直投禁令适配面(生成器 docstring:
        # MyShot/占位节点不进 API 图——直投无 extraPngInfo;参考槽由组装器按 refs 实数
        # 动态注入;ResolutionSelector 档位件同属 UI 面):MyShot 1→0 / LoadImage 5→1
        # (9 号分镜帧留,110-113 参考卡由组装器注入)/ ResolutionSelector 1→0
        "name": "pika-ref(pika-ref-shot-template→.api)",
        "canvas": FRONTEND / "pika-ref-shot-template.json",
        "api": FRONTEND / "pika-ref-shot-template.api.json",
        "class_allowed": {"MyShot", "LoadImage", "ResolutionSelector"},
        "class_why": "1101 直投禁令:MyShot/参考占位/档位件不进 API 执行链(组装器动态注入)",
        "edges": [],
    },
    {
        "name": "fasth3(fasth3-shot-template→.api)",
        "canvas": FRONTEND / "fasth3-shot-template.json",
        "api": FRONTEND / "fasth3-shot-template.api.json",
        "class_allowed": set(),
        "class_why": "UI→API 纯转换",
        "edges": [],
    },
]


class TestWorkflowTemplateSync(unittest.TestCase):
    def _run_pair(self, pair: dict) -> None:
        if pair.get("pending"):
            self.skipTest(pair["pending"])
        if pair.get("mode") == "generator":
            # 1123 P2 修(11-23 施工会话):漂移判据=「重放改写字节」本身,替代原 git-status 对账——
            # 原判据在 D15 无提交工作树(1123 用户裁定:main 直改、禁 git 写)下恒误红(工作树≠HEAD
            # ≠落后生成器);字节前后对账同强度:任何手改/半改产物必被重放改回=红+可定位,
            # 重放零改写=产物即生成器真身(与提交状态无关,提交后同样成立)。
            import hashlib
            import shutil
            import subprocess
            import sys
            apps = TESTS.parents[2]

            def _snap():
                return {p: hashlib.sha256((apps / p).read_bytes()).hexdigest() for p in pair["outputs"]}

            before = _snap()
            # regen 可为一串命令(1215:分段线的修脸组生成器先剥离图内扩写段,
            # 再由 h3_pe_segment_build_multiseg.py 幂等注入;两步合起来才是产物真身)
            commands = pair["regen"] if pair["regen"] and isinstance(pair["regen"][0], list) else [pair["regen"]]
            # 重放命令写作 `uv run python …`;没装 uv 的机器(如 CI runner)退回当前解释器——
            # 三个生成器只依赖标准库,换解释器不改产物。
            uv_missing = shutil.which("uv") is None
            for command in commands:
                if uv_missing:
                    self.assertEqual(command[:3], ["uv", "run", "python"], command)
                    command = [sys.executable, *command[3:]]
                subprocess.run(command, cwd=apps, check=True, capture_output=True, timeout=600)
            drifted = [p for p, h in _snap().items() if before[p] != h]
            self.assertEqual(drifted, [],
                "生成器重放改写产物=画布/模板落后生成器(漂移件已按生成器回正,须回看改动): "
                + ", ".join(drifted))
        canvas = load_canvas(pair["canvas"])
        api = load_api(pair["api"])
        cnodes, anodes = canvas_nodes(canvas), api_nodes(api)
        issues = []
        if pair.get("mode") != "generator":
            # generator 模式:重放+git 对账已证明同步,画布↔模板结构非同构(适配面),
            # 同构指纹豁免;只保留下方接线哨(关键语义双查)
            issues += diff_report(f"{pair['name']}·类谱", class_census(anodes), class_census(cnodes),
                                  pair.get("class_allowed", set()), pair.get("class_why", ""))
            issues += diff_report(f"{pair['name']}·lora谱", lora_census(anodes), lora_census(cnodes),
                                  set(), "lora 挂载零豁免")
            issues += diff_report(f"{pair['name']}·调度器谱", scheduler_census(anodes), scheduler_census(cnodes),
                                  set(), "步数/调度零豁免")
            issues += diff_report(f"{pair['name']}·布尔默认", boolean_defaults(anodes), boolean_defaults(cnodes),
                                  set(), "开关出厂态零豁免")
        for dst, in_name, expect in pair["edges"]:
            # 接线以「源节点类型」为锚(画布与 API 的节点 id 同族一致,此处双查)
            a = api_src_of(api, dst, in_name)
            if a != expect:
                issues.append(f"[{pair['name']}·接线] api #{dst}.{in_name} ← {a}(期望 {expect})")
            c = canvas_src_of(canvas, int(dst), None if in_name in NAMED_SLOTS else
                              ("VIDEO" if in_name in ("video",) else "IMAGE"),
                              in_name if in_name in NAMED_SLOTS else None)
            if c is not None and c != expect:
                issues.append(f"[{pair['name']}·接线] 画布 #{dst}.{in_name} ← {c}(期望 {expect})")
        self.assertEqual(issues, [], "\n" + "\n".join(issues))

    def test_all_pairs_synced(self):
        for pair in PAIRS:
            with self.subTest(pair=pair["name"]):
                self._run_pair(pair)

    def test_union_fixture_covers_all_sources(self):
        """联合 object_info fixture 必须罩住全部源件类(缺类=转换/对账盲区)。"""
        fixture = json.loads((TESTS / "fixtures/template_sync_object_info_1123.json").read_text())
        missing = []
        for pair in PAIRS:
            for n in canvas_nodes(load_canvas(pair["canvas"])):
                if n["type"] not in UI_ONLY and n["type"] not in fixture:
                    missing.append(f"{pair['name']}: {n['type']}")
        self.assertEqual(missing, [], f"fixture 缺类: {sorted(set(missing))}")

    def test_single_shot_prompt_extender_synced(self):
        """提示词扩写段(1207)画布件 ↔ API 模板逐节点同步:类谱、接线、模板文字、加载器、出厂开关。
        画布件与 API 模板的模式开关极性相反(既有状态:画布 1061 真=参考图臂,API 真=首帧臂),
        所以模板族选择 6011、图 2 来源 6033、图 3 闸 6014 三个开关在两侧真假支互换,其余逐口相同。"""
        canvas = load_canvas(PAIRS[0]["canvas"])
        api = load_api(PAIRS[0]["api"])
        cnodes = {n["id"]: n for n in canvas_nodes(canvas)}
        link_src = {l[0]: l[1] for l in canvas["links"]}
        pe_ids = {nid for nid in cnodes if 6000 <= nid <= 6199}
        api_pe = {key for key in api if key.isdigit() and 6000 <= int(key) <= 6199}
        self.assertEqual(api_pe, {str(nid) for nid in pe_ids - PE_PREVIEW_IDS - PE_NOTE_IDS},
                         "API 面的扩写段节点集合应 = 画布扩写段 − 两个预览 − 说明")
        for key in sorted(api_pe, key=int):
            self.assertEqual(api[key]["class_type"], cnodes[int(key)]["type"], f"扩写节点 {key} 类谱漂移")
        for nid in sorted(pe_ids - PE_PREVIEW_IDS - PE_NOTE_IDS):
            canvas_in = {e["name"]: link_src[e["link"]] for e in cnodes[nid].get("inputs", [])
                         if e.get("link") is not None}
            api_in = {name: int(v[0]) for name, v in api[str(nid)]["inputs"].items()
                      if isinstance(v, list) and len(v) == 2 and isinstance(v[1], int)}
            if nid in PE_POLAR_IDS:
                canvas_in = {**{k: v for k, v in canvas_in.items() if k not in ("on_true", "on_false")},
                             **{branch: canvas_in[other]
                                for branch, other in (("on_true", "on_false"), ("on_false", "on_true"))
                                if other in canvas_in}}
            self.assertEqual(api_in, canvas_in, f"扩写节点 {nid} 接线画布↔API 不同步")
        src = lambda nid, name: int(api[str(nid)]["inputs"][name][0])  # noqa: E731
        # 接线锚(App 极性):原文字 → 去空白/提示词选择假支;扩写节点吃加载器、模板族、三张图
        self.assertEqual(src(6002, "string"), 21)
        self.assertEqual((src(6032, "switch"), src(6032, "on_false"), src(6032, "on_true")), (6031, 21, 6035))
        # 空稿回退(1209):6035 真支=原文、假支=扩写稿,switch=扩写稿是否为空;6036 只把 string_a 转成插口
        # (string_b 留作控件 = 空串),6037 两个都转;6038 预览 6037 的比对结果,进 API 面给 App 读痕迹
        self.assertEqual((src(6035, "switch"), src(6035, "on_true"), src(6035, "on_false")), (6036, 21, 6022))
        self.assertEqual(api["6036"]["inputs"], {"string_a": ["6022", 0], "string_b": "", "mode": "Equal", "case_sensitive": True})
        self.assertEqual(api["6037"]["inputs"], {"string_a": ["6032", 0], "string_b": ["21", 0], "mode": "Equal", "case_sensitive": True})
        self.assertEqual((api["6038"]["class_type"], src(6038, "source")), ("PreviewAny", 6037))
        self.assertEqual((cnodes[6038]["type"], cnodes[6038]["mode"], link_src[cnodes[6038]["inputs"][0]["link"]]),
                         ("PreviewAny", 0, 6037))
        self.assertEqual((src(6022, "clip"), src(6022, "prompt")), (6021, 6011))
        self.assertEqual((src(6022, "images.image1"), src(6022, "images.image2"), src(6022, "images.image3")),
                         (1, 6013, 6014))
        self.assertEqual((src(6009, "switch"), src(6009, "on_false"), src(6009, "on_true")), (6008, 6006, 6007))
        self.assertEqual((src(6012, "switch"), src(6012, "on_false"), src(6012, "on_true")), (6008, 6025, 6026))
        self.assertEqual((src(6013, "switch"), src(6013, "on_true")), (6008, 6033))
        self.assertEqual((src(6034, "switch"), src(6034, "on_true")), (6008, 12))
        # 极性互换后的落点:API 侧 1061 真=首帧臂(模板族走首帧、图 2 来源=尾帧、图 3 闸挂假支)
        self.assertEqual((src(6011, "switch"), src(6011, "on_true"), src(6011, "on_false")), (1061, 6009, 6010))
        self.assertEqual((src(6033, "switch"), src(6033, "on_true"), src(6033, "on_false")), (1061, 31, 11))
        self.assertEqual((src(6014, "switch"), src(6014, "on_false")), (1061, 6034))
        # 模板文字与加载器两侧同文;出厂:扩写开、只看主图
        for nid in (6006, 6007, 6010, 6025, 6026):
            self.assertEqual(api[str(nid)]["inputs"]["f_string"], cnodes[nid]["widgets_values"][0], f"模板 {nid} 两侧不同文")
        self.assertGreater(len(api["6010"]["inputs"]["f_string"]), 10000, "参考图模板应为官方原文全文")
        self.assertEqual(api["6021"]["inputs"], {"clip_name": cnodes[6021]["widgets_values"][0],
                                                  "type": "stable_diffusion", "device": "default"})
        self.assertEqual(api["6021"]["inputs"]["clip_name"], "gemma4_12b_h3_pe_fp8_scaled.safetensors")
        self.assertEqual((cnodes[6031]["widgets_values"], cnodes[6008]["widgets_values"]), ([True], [False]))
        self.assertEqual((api["6031"]["inputs"], api["6008"]["inputs"]), ({"value": True}, {"value": False}))
        # 预览只留在画布:最终提示词预览开着(吃提示词选择),思考过程预览出厂 Never;说明节点在组内
        self.assertEqual((cnodes[6023]["type"], cnodes[6023]["mode"], link_src[cnodes[6023]["inputs"][0]["link"]]),
                         ("PreviewAny", 0, 6032))
        self.assertEqual((cnodes[6024]["type"], cnodes[6024]["mode"]), ("PreviewAny", 4))
        self.assertEqual(cnodes[PE_NOTE_ID]["type"], "MarkdownNote")
        self.assertIn("提示词扩写", cnodes[PE_NOTE_ID]["widgets_values"][0])
        self.assertTrue(any(g.get("title") == "提示词扩写(Gemma4 PE)" for g in canvas["groups"]), "扩写段应自成一组")

    def test_single_shot_generator_fixed_point(self):
        """三件(画布件 / API 模板 / App 界面图)的提示词扩写段由 build/scripts/h3_pe_segment_build.py 产出:
        生成器 --check 不过 = 有人手改了产物,或生成器落后于产物(与 multiseg 对的「重放+字节对账」同口径)。"""
        import subprocess
        import sys
        run = subprocess.run([sys.executable, "build/scripts/h3_pe_segment_build.py", "--check"],
                             cwd=TESTS.parents[2], capture_output=True, text=True, timeout=300)
        self.assertEqual(run.returncode, 0, f"生成器自检未过:\n{run.stderr[-2000:]}")


if __name__ == "__main__":
    unittest.main()
