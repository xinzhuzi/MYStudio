#!/usr/bin/env python3
"""H3 提示词扩写器(Gemma4 PE)接入三件真源:在役单镜画布件、App 发车模板、App 界面图。

任务:.trellis/tasks/12-07-h3-gemma4-pe-graft(阶段二,用户 1207 令「扩写提示词这个必须要加,
单镜这个工作流,以及 api 等,都要加上」)。

做什么
  在三件里各加一段「提示词扩写」(6000 段,与两件测试夹同一段号),把提示词入口的三条连线
  (节点 21 → 2002 / 2001 / 3031 的 prompt 口)改接经「提示词选择」(6032):
    apps/backend/comfyui/workflows/2_视频/H3视频/1_漫影自研/单镜.json            画布件,96 → 124 节点
    apps/frontend/lib/comfyui/h3/templates/h3-single-shot-template.api.json  App 发车模板,91 → 116 节点
    apps/frontend/lib/comfyui/h3/templates/h3-single-shot-template.json      App 界面图,70 → 98 节点
  出片段一个节点不改;加速仍用机器上已有的底模和 LoRA,只多引用扩写器权重一件。
  (节点数含 1209 加的空稿回退四节点 6035–6038;此前 120 / 112 / 94。)

一段怎么工作(四个开关位组合,全靠接线自动跟随,用户只动两个开关)
  扩写开关 6031:假 = 节点 21 原文字直出(扩写器不运行);真 = 先扩写再出片。出厂真。
  形态开关 6008:假 = 扩写器只看主图(节点 1)一张;真 = 多图——首帧臂下再加尾帧(节点 31),
                参考图臂下再加参考图 2、3(节点 11、12)。出厂假。
  模式开关 1061(在役件原有):模板族随它自动选——画布件真 = 参考图族(Ref2VA 官方模板),
               假 = 首帧族(首帧推导件,或形态开关为真时的 FL2VA 官方模板)。
  扩写器看第 2、3 张图要同时满足「形态开关为真」与臂别,所以各用两级开关串联
  (6013 ← 6033;6014 ← 6034);条件不满足的那一支不接线,引擎按空图处理
  (execution.py:惰性输入未连线时取 None,TextGenerateV2 跳过 None 图)。

空稿回退(1209;扩写器偶发写崩成空稿,引擎照报成功)
  「扩写稿是否为空」6036:StringCompare,扩写稿(6022 出口 0)与空串比对(TextGenerateV2 的生成文本
                出口已去掉首尾空白,空稿就是空串)。
  「空稿回退」6035:ComfySwitchNode,switch ← 6036;真支 = 节点 21 原提示词(不经过 6002),假支 = 扩写稿。
  「提示词选择」6032 的真支改吃 6035。6035 / 6036 的分支是惰性输入,扩写开关 6031 为假时都不执行。
  「最终提示词是否等于原提示词」6037 + 预览「扩写状态」6038:留痕——6038 显示 True = 这一镜用的是
                原提示词(扩写关,或扩写稿为空已自动回退);正常出稿显示 False。6038 挂在 6032 下游,
                扩写关时不会反过来拉起扩写器,所以它进 API 面(App 从段A 回执的 texts 里读它)。

极性(三件不一致,是既有状态,本脚本只保证各自接对)
  画布件:1061 真 = 参考图臂(2011 真支 ← 2001)。
  App 两件:1061 真 = 首帧臂(2011 真支 ← 2002),组装器按 !r2v 置位。
  所以模板族选择 6011、图 2 来源 6033、图 3 闸 6014 的真假支在 App 两件里与画布件相反。

模板与节点形状的入库真源 = 两件测试夹画布件(1207 入库,由官方工作流逐节点抄录):
  7_测试/单镜-提示词扩写-首尾帧.json、7_测试/单镜-提示词扩写-参考图.json(按哈希锚定)。
五段模板文字另按 SHA256 钉死(官方三段 + 推导两段)。

App 发车模板与画布件的合法差异(同步门 test_workflow_template_sync 白名单口径)
  两个预览节点 6023/6024 与说明节点不进 API 面:这两个预览直接挂在扩写器与选择闸上,进了会在
  扩写关时强拉扩写器。「扩写状态」6038 同为 PreviewAny,但挂在 6032 下游,进 API 面(见「空稿回退」)。
  注意:API 模板出厂 6031 = 真(与画布件布尔默认谱一致),发车方必须显式置位——
  组装器在未要求扩写时把整段摘除;发车脚本的探针配置置假并摘掉四个选择闸。

版面(画布件;1207 用布局机器门逐点实测定稿,详见任务档 design §12)
  在役件有「全图连线恒向右」契约:节点 52 的 x 是 1080、1061 是 2570、2001/2002 是 3510,
  所以本段整体落在 x ∈ (1080, 3510),吃 1061 的三个开关(6011/6033/6014)落在 (2570, 3510)。
  (1209 空稿回退四节点并入后组框右缘到 x = 3550:那一带 y > 2882 没有在役节点与在役组框,恒向右只看连线两端。)
  组框放加载模型组与一采组下方的空带,底缘留在说明节点 9999 上方。段内远距 0。
  代价:在役节点新添远距 5 处(旁路参考图 16/17/18 各一处、1041 与 1072 各一处),
  全区扫描实测这是下限;间距棘轮基线由 67 登记为 72(1209 并入四节点后读数不变)。
  已知:整理器(layout_normalize)对这三件不是不动点——它会把右侧 48 个在役节点左移
  50–97 像素(交叉数 1710→1704),远距不变;本脚本不代做这次挪动,留给专门的布局整理。

规矩
  - 幂等:先剥离本段既往添加(节点号 + 组框标题,类型核对不符即拒),再整体重放;重跑字节稳定。
  - fail-closed:形状出处哈希不对退出码 2;终态断言不过退出码 1,且不写盘。
  - --check 只验不写:输入哈希、盘上三件与重新生成的结果逐字节相同、终态断言、画布布局门。

用法
  python3 apps/build/scripts/h3_pe_segment_build.py
  python3 apps/build/scripts/h3_pe_segment_build.py --check
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
H3_LIB = REPO / "apps/backend/comfyui/workflows/2_视频/H3视频"
TEMPLATES = REPO / "apps/frontend/lib/comfyui/h3/templates"
LAYOUT_TOOLS = REPO / ".agents/skills/node-graph/tools"

CANVAS = H3_LIB / "1_漫影自研/单镜.json"
API = TEMPLATES / "h3-single-shot-template.api.json"
TWIN = TEMPLATES / "h3-single-shot-template.json"
# 节点形状与模板文字的入库真源(两件测试夹画布件)。
SHAPE_FL = H3_LIB / "7_测试/单镜-提示词扩写-首尾帧.json"
SHAPE_RF = H3_LIB / "7_测试/单镜-提示词扩写-参考图.json"

# 输入锚定(SHA256)。对不上 = 有人改了两件测试夹,停。
# 1217 两槽对齐重钉(12-17-workflow-slot-consistency-audit):两件测试夹只把各控件的具名槽
# 写成与列表槽相同的值,列表槽(本生成器取的形状与文字)未动;原锚 FL e8bf83fb… / RF 0c9bcd32…。
ANCHORS = {
    SHAPE_FL: "bdb1ced9d11e2d7de08af685fabc9ddbf1cb5c1144182dd4e9941ff3b08be71f",
    SHAPE_RF: "f81ab259d44caea30b964802a50bcbbe15767424250667bba74d0a83dd8f7675",
}
# 五段模板文字的 SHA256(模板节点 widgets_values[0]):官方三段来自模型页原件,
# 推导两段由官方原文按其自带规则变换得到,出处见任务档 design §5。
TEXT_PINS = {
    6006: "38b2e17b5633ac0fe40e5fa9ef436060b88ec9452696ef5da259b1b55f781391",  # 首帧推导件(8171 字符)
    6007: "1f2cde55a12011f46cf12c890791f5db4d368f726e8201f2bd3fc2178ee32372",  # FL2VA 官方原文
    6010: "238709ab19a7c1ca4d4ef1ebd7bf16d04a5836b3e8c8ce08f1dd8d9a0577f8a7",  # Ref2VA 官方原文
    6025: "5b254af8ba199b42284d4ef62ed5d0066e76232558922e42a5abf2ba31af04e8",  # 单张引用块推导件(127 字符)
    6026: "abc4d71ce223d88480fb882e09f9a66e0f0a749f31e9f667d500dcf95fcc89b0",  # 三张引用块官方原文
}

PE_WEIGHT = "gemma4_12b_h3_pe_fp8_scaled.safetensors"
GROUP_TITLE = "提示词扩写(Gemma4 PE)"
PROMPT_TARGETS = (2002, 2001, 3031)
PE_PREVIEW = (6023, 6024)            # 两个预览:画布两件有,API 面没有(「扩写状态」6038 不是这一类,进 API 面)
PE_STATUS = 6038                    # 扩写状态预览:给 App 读空稿回退痕迹,进 API 面
PE_NOTE = 6041
# 接线会碰到连线登记的在役节点(远端 outputs[].links / prompt 口 inputs[].link)。
TOUCHED = {21, 53, 52, 1, 31, 11, 12, 1061, *PROMPT_TARGETS}
FAR_BEFORE_CANVAS = 67              # 画布件改前的远距读数(间距棘轮原登记值)
FAR_BASELINE_CANVAS = 72            # 改后登记值 = 原值 + 5;见模块说明「版面」
# 在役件既有的六条左向线(音频参考役冻结豁免),本段不得新增。
FROZEN_LEFTWARD = {774, 767, 608, 604, 889, 893}

# 新节点:号 → (形状出处件, 出处节点号)。出处 = 两件测试夹里的同一类节点。
SOURCES = {
    6002: ("fl", 6002), 6003: ("fl", 6003), 6004: ("fl", 6004), 6005: ("fl", 6005),
    6006: ("fl", 6006), 6007: ("fl", 6007),
    6010: ("rf", 6006),
    6025: ("rf", 6007), 6026: ("rf", 6010),
    6008: ("fl", 6008), 6009: ("fl", 6009), 6011: ("fl", 6009), 6012: ("fl", 6009),
    6013: ("fl", 6009), 6033: ("fl", 6009), 6014: ("fl", 6009), 6034: ("fl", 6009),
    6021: ("fl", 6021), 6022: ("fl", 6022),
    6023: ("fl", 6023), 6024: ("fl", 6024),
    6031: ("fl", 6031), 6032: ("fl", 6032),
    6035: ("fl", 6032),                                    # 空稿回退:形状照「提示词选择」
    6036: ("sc", 6036), 6037: ("sc", 6037),                # StringCompare:两件测试夹里没有,形状写死(见 string_compare_shape)
    PE_STATUS: ("fl", 6023),                               # 扩写状态:形状照「最终提示词」预览
    PE_NOTE: ("fl", PE_NOTE),
}
CANVAS_IDS = tuple(sorted(SOURCES))
API_IDS = tuple(nid for nid in CANVAS_IDS if nid not in (*PE_PREVIEW, PE_NOTE))
NODE_TYPES = {
    6002: "StringTrim", 6003: "ComfyMathExpression", 6004: "ComfyMathExpression",
    6005: "ComfyMathExpression", 6006: "StringFormat", 6007: "StringFormat",
    6010: "StringFormat", 6025: "StringFormat", 6026: "StringFormat",
    6008: "PrimitiveBoolean", 6031: "PrimitiveBoolean",
    6009: "ComfySwitchNode", 6011: "ComfySwitchNode", 6012: "ComfySwitchNode",
    6013: "ComfySwitchNode", 6033: "ComfySwitchNode", 6014: "ComfySwitchNode",
    6034: "ComfySwitchNode", 6032: "ComfySwitchNode", 6035: "ComfySwitchNode",
    6036: "StringCompare", 6037: "StringCompare",
    6021: "CLIPLoader", 6022: "TextGenerateV2",
    6023: "PreviewAny", 6024: "PreviewAny", PE_STATUS: "PreviewAny", PE_NOTE: "MarkdownNote",
}

TITLES = {
    6002: "扩写·去首尾空白", 6003: "扩写·画幅宽比", 6004: "扩写·画幅高比", 6005: "扩写·有效时长(秒)",
    6006: "扩写·模板·首帧(推导件)", 6007: "扩写·模板·首尾帧(官方原文)",
    6010: "扩写·模板·参考图(官方原文)",
    6025: "扩写·引用块·1 张(推导件)", 6026: "扩写·引用块·3 张(官方原文)",
    6008: "形态开关:False=只看主图 / True=多图(首尾帧或三张参考)",
    6009: "首帧族模板(假=首帧/真=首尾帧)",
    6012: "引用块选择(假=1 张/真=3 张)",
    6013: "图 2 闸(形态开关:真=放行)",
    6034: "图 3 闸(形态开关:真=放行)",
    6021: "扩写器 Gemma4 PE", 6022: "Gemma4 PE 扩写",
    6023: "最终提示词(开=扩写/关=原提示词)", 6024: "扩写·思考过程(默认不执行)",
    6031: "扩写开关:False=原提示词/True=扩写", 6032: "提示词选择",
    6036: "扩写稿是否为空", 6035: "空稿回退(True=原提示词)",
    6037: "最终提示词是否等于原提示词",
    PE_STATUS: "扩写状态(True=原提示词)",
    PE_NOTE: "使用说明",
}
# 极性相关的三个开关,标题随件写明真假支各是什么(用户看标题就知道)。
# 1209:引擎前端载入时按标题宽度把节点撑开,标题比版面宽就会压住右邻;所以这几个标题不写「模式开关」
# 前缀(哪个开关管哪个选择,写在说明节点里),长度以真实前端量出的最小宽度为准(见 FRONTEND_MIN_SIZE)。
POLAR_TITLES = {
    "canvas": {
        6011: "模板族选择(假=首帧/真=参考图)",
        6033: "图 2 来源(假=尾帧/真=参考图 2)",
        6014: "图 3 闸(模式开关:真=参考图族)",
    },
    "app": {
        6011: "模板族选择(假=参考图/真=首帧)",
        6033: "图 2 来源(真=尾帧/假=参考图 2)",
        6014: "图 3 闸(模式开关:假=参考图族)",
    },
}
# 参数:None = 照出处节点原样;其余逐位照此。
WIDGETS = {6008: [False], 6031: [True],          # 说明文字见 note_text()
           # StringCompare 控件序:string_a、string_b、mode、case_sensitive(与空串比、区分大小写)
           6036: ["", "", "Equal", True], 6037: ["", "", "Equal", True]}

# 说明节点的文字分三段:NOTE_COMMON(怎么用 + 要知道的事)→ NOTE_IMAGES(扩写器看哪些图)→ 出处。
# 顺序是给读的人排的:节点高 460、可视高度 438 像素,放不下全文(1209 在真实前端量过),
# 而组框底缘须留在原有说明节点 9999 上方(见下方「落位约束」③),加不高——所以操作上必须知道的六条
# 排在上半、不滚动就能看全;「扩写器看哪些图」的细节与出处留在滚动区里(改前就是如此)。
# 「哪个选择节点跟着哪个开关」一条不能删:节点的标题为了放得下缩短过(去掉「模式开关/形态开关」前缀),
# 哪个开关管哪个选择节点只在这里交代。改完文字要在真实前端量一次:要知道的事最后一条的底边 ≤ 438。
NOTE_COMMON = """# 提示词扩写(Gemma4 PE)·使用说明

本组先把「③ 提示词」交给扩写器,扩写成 H3 官方格式的完整提示词(镜头、动作、运镜、音效、配乐)再出片。出片段没有改动,加速仍用机器上已有的底模和 LoRA,只多一份扩写器权重 gemma4_12b_h3_pe_fp8_scaled.safetensors。

## 怎么用
1. 在「③ 提示词」里写清画面:主体、动作、运镜;要说的话原样写进去(用「」括住即可)。扩写器读的就是这一格。
2. 「扩写开关」保持 True:先扩写、再出片。「最终提示词」里显示的就是真正送去出片的那段文字。改成 False 就用原文字出片,扩写器不运行。
3. 其余操作与以前相同:选图、设时长和画幅、选模式、点 Queue。

## 要知道的事
- 扩写器偶尔会写崩成空稿(引擎照报成功,不报错):这时本组自动改用原提示词出片。「扩写状态」显示 True 表示这一单用的是原提示词——扩写开关是 False 时它本来就一直显示 True,不是出了问题;扩写开关是 True 时它显示 True,才说明空稿已自动回退。正常出稿显示 False。
- 引擎的 models/text_encoders 里没有这份权重时整单会被拒(扩写开关是 False 也一样:引擎提交时会检查每个连着的加载器)。把「扩写开关」改成 False,再把「扩写器 Gemma4 PE」和给它供料的各节点(各「扩写·…」与「图 2 闸」「图 3 闸」「图 2 来源」「模板族选择」「首帧族模板」「引用块选择」)设为 Never(右键 → Mode → Never,不执行的节点不会发给引擎)再发;「扩写开关」「提示词选择」「最终提示词」留着,四个回退节点留不留都行。
- 扩写器运行中报错(例如显存不足)时整单失败;把「扩写开关」改成 False 就回到原文字出片。
- 扩写器会把旁白写进提示词、让模型自己配画外音;本项目产线旁白走外部配音,不要把旁白写进提示词。
- 扩写器写的是英文描述;台词按原语言原样保留。
- 首次扩写要先把权重装进显卡:1207 在 Windows RTX PRO 4000(24 GB)上实测,第一单扩写节点 195 秒(含装权重),之后 70~180 秒(参考图模板长,更慢)。
"""
NOTE_IMAGES = """## 扩写器看哪些图(随开关自动选,不用手动接线)
- 模板随「模式」自动选:参考图臂用参考图模板,首帧臂用首帧模板。
- 哪个选择节点跟着哪个开关:「首帧族模板」「图 2 闸」「图 3 闸」「引用块选择」跟着「形态开关」;「模板族选择」「图 2 来源」跟着「模式」。标题里的「假=…/真=…」就是那个开关取 False / True 时各选哪一支。
- 「形态开关」= False(出厂):扩写器只看「① 参考图1·主图」这一张。
- 「形态开关」= True:首帧臂下要给「④ 尾帧」供图(用首尾帧模板);参考图臂下要给「② 参考图2」「② 参考图3」供图(用三张引用块,官方原文)。
- 选了 True 却没给够图,或给了图却没选 True:扩写器不知道画面有几张图,可能自己编一个结尾或漏看参考。画面不会替你拦截。
- 「④ 尾帧」「② 参考图2」「② 参考图3」出厂是旁路(Bypass,右键节点看 Mode 里勾的是 Bypass,不执行):要用时右键该节点 → Mode → Always 打开。
"""
NOTE_MODE_CANVAS = "- 「模式:√r2v多参考 / i2v首帧锚定」= True 走参考图臂,= False 走首帧臂(与在役件以前相同)。\n"
NOTE_MODE_APP = "- 「模式:√r2v多参考 / i2v首帧锚定」在这张图里 = True 走首帧臂,= False 走参考图臂(App 发车模板的既有口径,与仓库画布件相反)。\n"
NOTE_TAIL = """
## 出处
Wuli-art/Gemma4-for-MiniMax-H3-Prompt-Extend(Apache-2.0)。「扩写·模板·首尾帧」「扩写·模板·参考图」「扩写·引用块·3 张」是官方原文;「扩写·模板·首帧」「扩写·引用块·1 张」是按官方模板自带的规则改写的推导件。
"""


def note_text(polarity: str) -> str:
    mode = NOTE_MODE_CANVAS if polarity == "canvas" else NOTE_MODE_APP
    return NOTE_COMMON + NOTE_IMAGES + mode + NOTE_TAIL


# --- 接线 ----------------------------------------------------------------------------

# (起点, 起点口, 终点, 终点输入口)。两极共用的部分。
def _args(template: int) -> list:
    return [(6003, 1, template, "values.a"), (6004, 1, template, "values.b"),
            (6005, 0, template, "values.c"), (6002, 0, template, "values.d")]


COMMON_WIRING = [
    (21, 0, 6002, "string"),
    (53, 0, 6003, "values.a"), (53, 1, 6003, "values.b"),
    (53, 0, 6004, "values.a"), (53, 1, 6004, "values.b"),
    (52, 1, 6005, "values.a"),
    *_args(6006), *_args(6007), *_args(6010),
    (6008, 0, 6009, "switch"), (6006, 0, 6009, "on_false"), (6007, 0, 6009, "on_true"),
    (6008, 0, 6012, "switch"), (6025, 0, 6012, "on_false"), (6026, 0, 6012, "on_true"),
    (6012, 0, 6010, "values.e"),
    (1061, 0, 6011, "switch"),
    (6008, 0, 6013, "switch"),
    (1061, 0, 6033, "switch"),
    (1061, 0, 6014, "switch"),
    (6008, 0, 6034, "switch"), (12, 0, 6034, "on_true"),
    (6021, 0, 6022, "clip"), (6011, 0, 6022, "prompt"),
    (1, 0, 6022, "images.image1"), (6013, 0, 6022, "images.image2"), (6014, 0, 6022, "images.image3"),
    (6022, 1, 6024, "source"),
    (6031, 0, 6032, "switch"), (21, 0, 6032, "on_false"), (6035, 0, 6032, "on_true"),
    (6032, 0, 2002, "prompt"), (6032, 0, 2001, "prompt"), (6032, 0, 3031, "prompt"),
    (6032, 0, 6023, "source"),
    # 空稿回退(1209):6036 判扩写稿是否为空串;6035 真=节点 21 原文(不经过 6002)、假=扩写稿;
    # 6037 判最终提示词是否等于原文,6038 预览结果(True=用的是原提示词)
    (6022, 0, 6036, "string_a"), (6036, 0, 6035, "switch"),
    (21, 0, 6035, "on_true"), (6022, 0, 6035, "on_false"),
    (6032, 0, 6037, "string_a"), (21, 0, 6037, "string_b"), (6037, 0, PE_STATUS, "source"),
]
# 随极性翻转的三处:画布件 1061 真 = 参考图臂;App 两件真 = 首帧臂。
POLAR_WIRING = {
    "canvas": [(6009, 0, 6011, "on_false"), (6010, 0, 6011, "on_true"),
               (31, 0, 6033, "on_false"), (11, 0, 6033, "on_true"),
               (6033, 0, 6013, "on_true"),
               (6034, 0, 6014, "on_true")],
    "app": [(6009, 0, 6011, "on_true"), (6010, 0, 6011, "on_false"),
            (31, 0, 6033, "on_true"), (11, 0, 6033, "on_false"),
            (6033, 0, 6013, "on_true"),
            (6034, 0, 6014, "on_false")],
}


def wiring(polarity: str) -> list:
    return [*COMMON_WIRING, *POLAR_WIRING[polarity]]


# --- 文档工具 --------------------------------------------------------------------------

def _die(code: int, message: str) -> None:
    print(message, file=sys.stderr)
    raise SystemExit(code)


def _node(doc: dict, nid: int) -> dict:
    hits = [n for n in doc["nodes"] if n["id"] == nid]
    if len(hits) != 1:
        _die(1, f"节点 {nid} 在件里不是恰好一个(实得 {len(hits)})")
    return hits[0]


def _slot(node: dict, name: str) -> int:
    hits = [i for i, e in enumerate(node.get("inputs") or []) if e.get("name") == name]
    if len(hits) != 1:
        _die(1, f"节点 {node['id']} 的输入口 {name} 不是恰好一个(实得 {len(hits)})")
    return hits[0]


def _src(doc: dict, nid: int, name: str):
    """画布输入口的连线起点 (源号, 源口);未连线返回 None。"""
    entry = _node(doc, nid)["inputs"][_slot(_node(doc, nid), name)]
    if entry.get("link") is None:
        return None
    row = next(l for l in doc["links"] if l[0] == entry["link"])
    return row[1], row[2]


class _Links:
    """在文档上加线、拆线;两端节点的 link / links 与 links 表同步更新。"""

    def __init__(self, doc: dict):
        self.doc = doc
        self.next_id = max((l[0] for l in doc["links"]), default=0) + 1

    def drop(self, link_id: int) -> None:
        row = next((l for l in self.doc["links"] if l[0] == link_id), None)
        if row is None:
            _die(1, f"待拆连线 {link_id} 不在连线表里")
        _, src, sslot, dst, dslot, _ = row
        entry = _node(self.doc, dst)["inputs"][dslot]
        out = _node(self.doc, src)["outputs"][sslot]
        if entry.get("link") != link_id or link_id not in (out.get("links") or []):
            _die(1, f"待拆连线 {link_id} 两端节点的登记与连线表不一致")
        entry["link"] = None
        out["links"] = [x for x in out["links"] if x != link_id]
        self.doc["links"].remove(row)

    def add(self, src: int, sslot: int, dst: int, dst_input: str) -> int:
        lid, self.next_id = self.next_id, self.next_id + 1
        d = _node(self.doc, dst)
        idx = _slot(d, dst_input)
        if d["inputs"][idx].get("link") is not None:
            _die(1, f"节点 {dst} 的输入口 {dst_input} 已有连线,不能再接")
        d["inputs"][idx]["link"] = lid
        out = _node(self.doc, src)["outputs"][sslot]
        out["links"] = [*(out.get("links") or []), lid]
        self.doc["links"].append([lid, src, sslot, dst, idx, d["inputs"][idx]["type"]])
        return lid


def _spawn(template: dict, nid: int, title: str, box: tuple, origin: tuple, order: int,
           widgets: list, mode: int = 0) -> dict:
    """从出处节点复制形状;连线全部清空,接线只经 _Links.add。"""
    n = copy.deepcopy(template)
    n.update({"id": nid, "title": title, "pos": [origin[0] + box[0], origin[1] + box[1]],
              "size": [box[2], box[3]], "flags": {}, "order": order, "mode": mode,
              "widgets_values": copy.deepcopy(widgets)})
    n.pop("widgets_values_named", None)
    for e in n.get("inputs") or []:
        e["link"] = None
    for o in n.get("outputs") or []:
        o["links"] = []
    return n


def strip_canvas(doc: dict) -> dict:
    """剥离本段既往添加:节点、沾连线的连线登记、组框。母本即盘上件自身。"""
    ids = set(CANVAS_IDS)
    for n in list(doc["nodes"]):
        if n["id"] in ids:
            if n["type"] != NODE_TYPES[n["id"]]:
                _die(1, f"画布件节点 {n['id']} 已被他人占用为 {n['type']}(预期 {NODE_TYPES[n['id']]}),拒剥")
            doc["nodes"].remove(n)
    removed = {l[0] for l in doc["links"] if l[1] in ids or l[3] in ids}
    doc["links"] = [l for l in doc["links"] if l[0] not in removed]
    for n in doc["nodes"]:
        for sec in ("inputs", "outputs"):
            for slot in n.get(sec, []):
                if slot.get("link") in removed:
                    slot["link"] = None
                if isinstance(slot.get("links"), list):
                    slot["links"] = [x for x in slot["links"] if x not in removed]
    doc["groups"] = [g for g in doc.get("groups", []) if g.get("title") != GROUP_TITLE]
    links = _Links(doc)
    for target in PROMPT_TARGETS:      # 提示词入口的原直连线(21 → prompt)补回,剥离后拓扑与改前相同
        node = _node(doc, target)
        if node["inputs"][_slot(node, "prompt")].get("link") is None:
            links.add(21, 0, target, "prompt")
    doc["last_link_id"] = max((l[0] for l in doc["links"]), default=0)
    doc["last_node_id"] = max((n["id"] for n in doc["nodes"]), default=0)
    return doc


def group_box(nodes: list) -> list:
    """组框 = 成员节点外接矩形加标准内边距(左 30 / 上 50 / 右 30 / 下 30),与整理器同一算式。"""
    pad = (30, 50, 30, 30)
    x1 = min(n["pos"][0] for n in nodes) - pad[0]
    y1 = min(n["pos"][1] for n in nodes) - pad[1]
    x2 = max(n["pos"][0] + n["size"][0] for n in nodes) + pad[2]
    y2 = max(n["pos"][1] + n["size"][1] for n in nodes) + pad[3]
    return [x1, y1, x2 - x1, y2 - y1]


def build_canvas(doc: dict, shapes: dict, polarity: str, layout: dict, origin: tuple) -> dict:
    """剥离后的文档 + 扩写段;返回画布文档(未做终态断言)。"""
    for target in PROMPT_TARGETS:      # 提示词入口若还直连节点 21,拆掉,改经 6032
        node = _node(doc, target)
        entry = node["inputs"][_slot(node, "prompt")]
        if entry.get("link") is not None:
            row = next(l for l in doc["links"] if l[0] == entry["link"])
            if row[1] != 21:
                _die(1, f"节点 {target} 的 prompt 口接着连线 {row[0]},起点不是 21(实为 {row[1]}),拒改")
            _Links(doc).drop(row[0])
    links = _Links(doc)
    order = max((n.get("order") or 0) for n in doc["nodes"]) + 1
    made = {}
    for i, nid in enumerate(CANVAS_IDS):
        where, sid = SOURCES[nid]
        title = POLAR_TITLES[polarity].get(nid) or TITLES[nid]
        widgets = [note_text(polarity)] if nid == PE_NOTE else WIDGETS.get(nid)
        if widgets is None:
            widgets = list(_node(shapes[where], sid)["widgets_values"])
        made[nid] = _spawn(_node(shapes[where], sid), nid, title, layout[nid], origin, order + i,
                           widgets, mode=4 if nid == 6024 else 0)
    doc["nodes"].extend(made[nid] for nid in CANVAS_IDS)
    for row in wiring(polarity):
        links.add(*row)
    doc["last_link_id"] = links.next_id - 1
    doc["last_node_id"] = max(doc.get("last_node_id", 0), max(CANVAS_IDS))
    doc.setdefault("groups", []).append({
        "id": max((g.get("id", 0) for g in doc["groups"]), default=0) + 1, "title": GROUP_TITLE,
        "bounding": group_box(made.values()), "color": "#335588", "flags": {},
        "order": max((g.get("order", 0) for g in doc["groups"]), default=0) + 1})
    return doc


# --- 版面 ------------------------------------------------------------------------------

# 相对组框左上角偏移为 (30, 50) 的 (x, y, 宽, 高);实际坐标 = 原点 + 表内值。
# 硬约束来自在役件的「全图连线恒向右」契约(见模块说明「版面」)。三个模板节点与
# 扩写节点按估算高度留位(6021 高 178、6022 高 646、6024 高 348 是引擎前端给的估算值)。
CANVAS_LAYOUT = {
    6008: (60, 80, 600, 120), 6002: (60, 230, 280, 200), 6003: (60, 460, 300, 200),
    6004: (60, 690, 300, 200), 6005: (60, 920, 280, 200),
    6025: (60, 1150, 300, 180), 6026: (60, 1360, 300, 180),
    6012: (90, 1570, 260, 166),
    6006: (400, 286, 400, 440), 6007: (400, 766, 400, 440),
    6010: (400, 1246, 400, 520),
    6034: (840, 80, 270, 166),
    6009: (830, 286, 270, 166),
    6033: (1120, 286, 280, 166), 6014: (1120, 492, 260, 166),
    6011: (1120, 698, 290, 166), 6021: (1120, 904, 270, 178),
    6013: (1410, 80, 270, 166),
    6022: (1420, 286, 320, 646),
    6024: (1770, 80, 260, 348),
    6032: (1770, 608, 270, 166), 6037: (1780, 794, 270, 190), PE_STATUS: (1790, 1004, 270, 166),
    6023: (1780, 1194, 280, 260),
    6036: (1440, 972, 270, 190), 6035: (1460, 1198, 270, 166),
    6031: (1120, 1150, 300, 120),
    PE_NOTE: (830, 1294, 560, 460),
}
# 版面不得小于的尺寸(宽, 高)。引擎前端载入时把每个节点撑到「版面尺寸与它自身最小尺寸里较大的那个」,
# 最小尺寸由标题宽度与控件决定:版面比它小,真实画布上节点就变宽变高,压住右邻或伸出组框
# (1209 在 Windows 引擎 0.46.3 的真实前端里实测到:6038 标题过长被撑到 447 宽,盖住 6037;
#  1207 遗留的 6009、6011 也各压住右邻三四十像素)。另外,标题前的折叠箭头不计入最小宽度,
# 节点宽度正好等于最小宽度时标题会被截成「…」,所以宽度一律再留 24 像素(6023 在 280 宽时正好显示完整)。
# 数字:高是该前端对各节点(载入真实内容后)computeSize 的读数向上取整,宽是读数向上取整再加 24;
# 改标题或控件后要重新量(6011、6033、6014 三个标题在两件里不同,取两者较大的数)。读数会有零点几像素的
# 浮动(同一天两次量,6007、6008、6010 各差 0.2 左右),所以宽取多次实测里较大的那个。
FRONTEND_MIN_SIZE = {
    6002: (234, 112), 6003: (234, 128), 6004: (234, 128), 6005: (234, 128), 6006: (234, 168),
    6007: (237, 168), 6008: (427, 58), 6009: (266, 78), 6010: (237, 188), 6011: (266, 78),
    6012: (246, 78), 6013: (234, 78), 6014: (258, 78), 6021: (234, 106), 6022: (248, 516),
    6023: (280, 122), 6024: (234, 122), 6025: (234, 88), 6026: (235, 88), 6031: (297, 58),
    6032: (234, 78), 6033: (267, 78), 6034: (234, 78), 6035: (234, 78), 6036: (234, 190),
    6037: (246, 190), PE_STATUS: (234, 122), PE_NOTE: (234, 88),
}
# 1209 空稿回退四节点的落位约束(实测,改版面前先看):两件共用这张表,所以同时受两边约束——
#  ① 画布件在役节点 2032 的 x 跨相对 2170–2420,段内节点右缘一旦过 2170 就会多出一对远距(读数顶在 72,不能再涨);
#  ② 节点 6010(y 1246–1766)右侧 x > 800 的带内不能有别的可计节点,除非 x ≤ 1120 处有它的近邻——扩写开关 6031
#     放在 (1120, 1150) 正是当这个近邻(离 6010 右缘 320、离上方 6021 底 68),6035 才能落进那条带;
#     说明节点不计数(间距检查豁免 MarkdownNote),所以它能放在 6010 右下 (830, 1294);
#  ③ 组框底缘须留在说明节点 9999 上方(相对 y ≤ 1816),App 界面图右缘须让开「输入」组框(相对 x < 2275)。
#  照此落位后两件的远距读数都不变:画布件 72、App 界面图 43。
CANVAS_ORIGIN = (1460, 2890)
# App 界面图自成一套坐标(各组从 y=40 起横排),沿用同一相对版面,放在「加载模型」组下方的空带:
# 右缘让开「输入」组框(x 2395 起)。它不在「恒向右」契约与布局机器门的范围内;
# 远距 40 → 43(1012/1071/3045 三个在役节点各多一个远的下邻,该件版式下避开就会压进别的组框)。
TWIN_ORIGIN = (120, 2760)
TWIN_FAR_ALLOWANCE = 3


# --- API 面 ----------------------------------------------------------------------------

def _put(inputs: dict, key: str, value) -> None:
    """未连线的选择闸分支不进 API 面(可选输入,省略即空)。"""
    if value is not None:
        inputs[key] = value


def to_api_node(doc: dict, node: dict) -> dict:
    """画布扩写段节点 → 平铺 API 节点。键序照实弹验证过的发车配置。"""
    nid, wv = node["id"], node.get("widgets_values") or []

    def ln(name: str):
        src = _src(doc, nid, name)
        return None if src is None else [str(src[0]), src[1]]

    if node["type"] == "StringTrim":
        return {"class_type": node["type"], "inputs": {"string": ln("string"), "mode": wv[1]}}
    if node["type"] == "ComfyMathExpression":
        inputs = {"expression": wv[0]}
        for entry in node.get("inputs") or []:      # 只列该节点实有的口(时长节点只有 values.a)
            _put(inputs, entry["name"], ln(entry["name"]))
        return {"class_type": node["type"], "inputs": inputs}
    if node["type"] == "StringFormat":
        inputs = {}
        for entry in node.get("inputs") or []:
            _put(inputs, entry["name"], ln(entry["name"]))
        inputs["f_string"] = wv[0]
        return {"class_type": node["type"], "inputs": inputs}
    if node["type"] == "PrimitiveBoolean":
        return {"class_type": node["type"], "inputs": {"value": wv[0]}}
    if node["type"] == "ComfySwitchNode":
        inputs = {"switch": ln("switch")}
        _put(inputs, "on_false", ln("on_false"))
        _put(inputs, "on_true", ln("on_true"))
        return {"class_type": node["type"], "inputs": inputs}
    if node["type"] == "CLIPLoader":
        return {"class_type": node["type"],
                "inputs": {"clip_name": wv[0], "type": wv[1], "device": wv[2]}}
    if node["type"] == "TextGenerateV2":
        inputs = {"clip": ln("clip"), "prompt": ln("prompt")}
        for key, value in zip(("max_length", "sampling_mode"), wv[1:3]):
            inputs[key] = value
        for key, value in zip(("temperature", "top_k", "top_p", "min_p", "repetition_penalty",
                               "presence_penalty", "seed"), wv[3:10]):
            inputs[f"sampling_mode.{key}"] = value
        for entry in node.get("inputs") or []:
            if entry["name"].startswith("images."):
                _put(inputs, entry["name"], ln(entry["name"]))
        for key, value in zip(("thinking", "use_default_template", "mtp"), wv[10:13]):
            inputs[key] = value
        return {"class_type": node["type"], "inputs": inputs}
    if node["type"] == "PreviewAny":        # 「扩写状态」6038:挂在 6032 下游,进 API 面给 App 读痕迹
        return {"class_type": node["type"], "inputs": {"source": ln("source")}}
    if node["type"] == "StringCompare":     # 已转成插口的口用连线,没转的用控件值(6036 只转 string_a)
        inputs = {}
        for key, value in zip(("string_a", "string_b"), wv[:2]):
            linked = ln(key) if any(e.get("name") == key for e in node.get("inputs") or []) else None
            _put(inputs, key, value if linked is None else linked)
        return {"class_type": node["type"], "inputs": {**inputs, "mode": wv[2], "case_sensitive": wv[3]}}
    _die(1, f"节点 {nid} 的类型 {node['type']} 没有对应的 API 转换")


def strip_api(api: dict) -> dict:
    for nid in API_IDS:
        old = api.get(str(nid))
        if old is not None and old.get("class_type") != NODE_TYPES[nid]:
            _die(1, f"API 模板节点 {nid} 已被他人占用为 {old.get('class_type')},拒剥")
        api.pop(str(nid), None)
    for target in PROMPT_TARGETS:      # 三个 prompt 口回到原直连节点 21
        if api.get(str(target), {}).get("inputs", {}).get("prompt") == ["6032", 0]:
            api[str(target)]["inputs"]["prompt"] = ["21", 0]
    return api


def build_api(api: dict, canvas: dict) -> dict:
    """画布件(App 极性)的扩写段 → API 面;预览与说明不进。"""
    by_id = {n["id"]: n for n in canvas["nodes"]}
    for nid in API_IDS:
        api[str(nid)] = to_api_node(canvas, by_id[nid])
    for target in PROMPT_TARGETS:
        api[str(target)]["inputs"]["prompt"] = ["6032", 0]
    return api


def string_compare_shape(nid: int, converted: tuple) -> dict:
    """StringCompare 的画布形状(两件测试夹里没有,写死)。converted = 已转成插口的控件名,按控件序。

    读数出处:主会话 1209 从引擎真实前端取到——控件序 string_a、string_b、mode、case_sensitive,前端新建件
    widgets_values 形如 ["", "", "Starts With", True];出口的 name 与 type 都是 BOOLEAN;properties 照同类的
    StringTrim(Node name for S&R = StringCompare,cnr_id = comfy-core)。输入口照两件测试夹的既有写法:只列
    已转成插口的控件(条目带 widget 字段),localized_name 用控件名。6036 只转 string_a,6037 两个都转。
    (1209 施工时只读核对本机引擎源码 0.47.5 comfy_extras/nodes_string.py 的 StringCompare.define_schema:
    两个多行 String、mode 选项 Starts With / Ends With / Equal、case_sensitive 默认真、单出口 Boolean,同序。)"""
    return {
        "id": nid, "type": "StringCompare", "pos": [0, 0], "size": [270, 166], "flags": {}, "order": 0, "mode": 0,
        "inputs": [{"localized_name": key, "name": key, "type": "STRING", "widget": {"name": key}, "link": None}
                   for key in converted],
        "outputs": [{"localized_name": "BOOLEAN", "name": "BOOLEAN", "type": "BOOLEAN", "links": []}],
        "properties": {"Node name for S&R": "StringCompare", "cnr_id": "comfy-core"},
        "widgets_values": ["", "", "Equal", True],
    }


def load_shapes() -> dict:
    """读并锚定两件测试夹;哈希不对退出码 2。"""
    out = {}
    for path, want in ANCHORS.items():
        if not path.exists():
            _die(2, f"输入缺失: {path}")
        got = hashlib.sha256(path.read_bytes()).hexdigest()
        if got != want:
            _die(2, f"输入锚定哈希不对: {path}\n  盘上 {got}\n  锚定 {want}")
        out["fl" if path == SHAPE_FL else "rf"] = json.loads(path.read_text(encoding="utf-8"))
    out["sc"] = {"nodes": [string_compare_shape(6036, ("string_a",)), string_compare_shape(6037, ("string_a", "string_b"))]}
    return out


def serialize(doc: dict, trailing_newline: bool = False) -> bytes:
    """三件同一写法:缩进 2、不转义中文;App 界面图带末尾换行(沿用该件既有写法)。"""
    text = json.dumps(doc, ensure_ascii=False, indent=2)
    return (text + "\n" if trailing_newline else text).encode("utf-8")


# --- 终态断言 ----------------------------------------------------------------------------

def _fail(problems: list, message: str) -> None:
    problems.append(message)


def _link_table(doc: dict) -> dict:
    """连线号 → (起点, 起点口, 终点, 终点输入口名)。"""
    nodes = {n["id"]: n for n in doc["nodes"]}
    return {l[0]: (l[1], l[2], l[3], nodes[l[3]]["inputs"][l[4]]["name"]) for l in doc["links"]}


def _layout_tools():
    if str(LAYOUT_TOOLS) not in sys.path:
        sys.path.insert(0, str(LAYOUT_TOOLS))
    import layout_check as lc  # noqa: PLC0415  (技能工具,本地路径自举;布局门的同一个判据层)
    return lc


def _overlaps(a: dict, b: dict) -> bool:
    ax, ay = a["pos"]
    bx, by = b["pos"]
    return ax < bx + b["size"][0] and bx < ax + a["size"][0] and ay < by + b["size"][1] and by < ay + a["size"][1]


def _box_hits(a: list, b: list) -> bool:
    return a[0] < b[0] + b[2] and b[0] < a[0] + a[2] and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]


def _layout_readings(doc: dict) -> tuple:
    """(各作用域组框互遮之和, 主图远距, 主图出组框, 主图贴边)——布局机器门的同一判据层。"""
    reports = _layout_tools().check_workflow(doc, layout={}, checks=("group_overlap",))
    main = next((r for r in reports if r["name"] == "main"), None)
    lay = (main.get("layout") if main else None) or {}
    return (sum(r["counts"].get("group_overlap", 0) for r in reports),
            lay.get("spacing_far", 0), lay.get("node_out_of_group", 0), lay.get("edge_tight", 0))


def assert_canvas(doc: dict, stripped: dict, shapes: dict, polarity: str, require_rightward: bool,
                  far_allowance: int, label: str) -> list:
    """画布两件的终态断言;返回问题清单(空 = 通过)。
    stripped = 剥离本段后的同一件;far_allowance = 相对剥离件的远距增量上限(画布件登记为 +5)。"""
    problems, nodes, old = [], {n["id"]: n for n in doc["nodes"]}, {n["id"]: n for n in stripped["nodes"]}
    if doc.get("version") != 0.4:
        _fail(problems, f"{label}:画布格式版本不是 0.4")
    if len(nodes) != len(doc["nodes"]) or set(nodes) != set(old) | set(CANVAS_IDS):
        _fail(problems, f"{label}:节点集合不对(应 = 原节点 + 本段 {len(CANVAS_IDS)} 个)")
    for oid, o in old.items():       # 原节点除连线登记外一字不改
        n = copy.deepcopy(nodes[oid])
        if oid in TOUCHED:
            n["inputs"], n["outputs"] = copy.deepcopy(o["inputs"]), copy.deepcopy(o["outputs"])
        if n != o:
            _fail(problems, f"{label}:原节点 {oid} 被改动: {sorted(k for k in set(n) | set(o) if n.get(k) != o.get(k))}")
    # 连线按四元组(起点、起点口、终点、输入口)对拍,不按连线号:剥离时补回的三条提示词直连线
    # 会沿用本段让出的号段。提示词入口原直连线(21 → 2002/2001/3031 的 prompt)按设计改经 6032。
    table, old_rows = set(_link_table(doc).values()), set(_link_table(stripped).values())
    rewire = {row for row in old_rows if row[2] in PROMPT_TARGETS and row[3] == "prompt"}
    if len(rewire) != len(PROMPT_TARGETS):
        _fail(problems, f"{label}:剥离后应恰有 {len(PROMPT_TARGETS)} 条提示词入口直连线,实得 {len(rewire)}")
    if old_rows - rewire - table:
        _fail(problems, f"{label}:原连线被改动或丢失: {sorted(old_rows - rewire - table)}")
    have, want = sorted(table - old_rows), sorted(wiring(polarity))
    if have != want:
        _fail(problems, f"{label}:接线与接线表不一致: 多出 {sorted(set(have) - set(want))},缺少 {sorted(set(want) - set(have))}")
    if doc["last_link_id"] != max(l[0] for l in doc["links"]):
        _fail(problems, f"{label}:last_link_id 与最大连线号不符")

    def shape(x):
        return (x["type"], x.get("properties"), [(e.get("name"), e.get("type")) for e in x.get("inputs") or []],
                [(o.get("name"), o.get("type")) for o in x.get("outputs") or []])

    for nid in CANVAS_IDS:           # 形状、标题、参数、执行状态
        n, (where, sid) = nodes[nid], SOURCES[nid]
        source = _node(shapes[where], sid)
        if shape(n) != shape(source):
            _fail(problems, f"{label}:节点 {nid} 的形状与出处不一致")
        if n["title"] != (POLAR_TITLES[polarity].get(nid) or TITLES[nid]) or n["mode"] != (4 if nid == 6024 else 0):
            _fail(problems, f"{label}:节点 {nid} 的标题或执行状态不对")
        expect = [note_text(polarity)] if nid == PE_NOTE else WIDGETS.get(nid, source["widgets_values"])
        if n["widgets_values"] != expect:
            _fail(problems, f"{label}:节点 {nid} 的参数不对")
    for nid, pin in TEXT_PINS.items():
        digest = hashlib.sha256(nodes[nid]["widgets_values"][0].encode("utf-8")).hexdigest()
        if not digest.startswith(pin):
            _fail(problems, f"{label}:节点 {nid} 的模板文字与钉死的哈希不符({digest[:16]})")
    if nodes[6021]["widgets_values"][0] != PE_WEIGHT:
        _fail(problems, f"{label}:扩写器加载器引用的不是 {PE_WEIGHT}")
    for nid in CANVAS_IDS:           # 版面尺寸不得小于前端最小尺寸:小了,真实画布上节点被撑开,压住右邻或伸出组框
        (width, height), (min_w, min_h) = nodes[nid]["size"], FRONTEND_MIN_SIZE[nid]
        if width < min_w or height < min_h:
            _fail(problems, f"{label}:节点 {nid} 的版面 {width}×{height} 小于前端最小尺寸 {min_w}×{min_h}")
    # 极性:模板族选择、图 2 来源的真假支必须与本件 2011 的既有极性同向
    arm, family = _src(doc, 2011, "on_true"), _src(doc, 6011, "on_true")
    first_frame = "canvas" if polarity == "canvas" else "app"
    if (arm[0] == 2001) != (family[0] == 6010) or _src(doc, 6033, "on_true")[0] != (11 if polarity == "canvas" else 31):
        _fail(problems, f"{label}:模板族选择/图 2 来源与条件选择 2011 的极性不同向")
    for target in PROMPT_TARGETS:
        if _src(doc, target, "prompt") != (6032, 0):
            _fail(problems, f"{label}:节点 {target} 的 prompt 没有接提示词选择")
    # 版面:组框按标准算式;新节点不与原节点、原组框相压;硬门;远距;恒向右
    mine = [nodes[nid] for nid in CANVAS_IDS]
    group = [g for g in doc["groups"] if g.get("title") == GROUP_TITLE]
    if len(group) != 1 or group[0]["bounding"] != group_box(mine):
        _fail(problems, f"{label}:组框缺失或与标准算式不符")
    box = group[0]["bounding"] if group else [0, 0, 0, 0]
    for g in doc["groups"]:
        if box[2] and g is not group[0] and _box_hits(box, g["bounding"]):
            _fail(problems, f"{label}:新组框与组「{g.get('title')}」相交")
    for n in doc["nodes"]:
        if n["id"] in CANVAS_IDS:
            continue
        if box[2] and _box_hits(box, [*n["pos"], *n["size"]]):
            _fail(problems, f"{label}:原节点 {n['id']} 压进新组框")
        if any(_overlaps(n, m) for m in mine):
            _fail(problems, f"{label}:原节点 {n['id']} 与新节点框重叠")
    before, after = _layout_readings(stripped), _layout_readings(doc)
    if any(after[k] for k in (0, 2, 3)) and any(after[k] > before[k] for k in (0, 2, 3)):
        _fail(problems, f"{label}:布局硬门读数变差: 互遮/出组框/贴边 {before} → {after}")
    if after[1] > before[1] + far_allowance:
        _fail(problems, f"{label}:远距 {before[1]} → {after[1]},超出登记增量 {far_allowance}")
    if require_rightward:
        left = {l[0] for l in doc["links"] if nodes[l[3]]["pos"][0] <= nodes[l[1]]["pos"][0]}
        if left != FROZEN_LEFTWARD:
            _fail(problems, f"{label}:左向线集合漂移: {sorted(left)}(应恰为冻结的六条)")
    return problems


def assert_api(api: dict, stripped: dict, label: str) -> list:
    problems = []
    if set(api) != set(stripped) | {str(nid) for nid in API_IDS}:
        _fail(problems, f"{label}:API 节点集合不对")
    for key, node in stripped.items():   # 原节点除三个 prompt 口外一字不改
        want = copy.deepcopy(node)
        if key in {str(t) for t in PROMPT_TARGETS}:
            want["inputs"]["prompt"] = ["6032", 0]
        if api.get(key) != want:
            _fail(problems, f"{label}:原节点 {key} 被改动")
    for nid in API_IDS:
        node = api.get(str(nid))
        if node is None or node.get("class_type") != NODE_TYPES[nid]:
            _fail(problems, f"{label}:API 节点 {nid} 缺失或类型不对")
    for key, node in api.items():
        for slot, value in node["inputs"].items():
            if isinstance(value, list) and len(value) == 2 and str(value[0]) not in api:
                _fail(problems, f"{label}:悬空引用 {key}.{slot} → {value}")
    expect = {"6011": {"switch": ["1061", 0], "on_true": ["6009", 0], "on_false": ["6010", 0]},
              "6033": {"switch": ["1061", 0], "on_true": ["31", 0], "on_false": ["11", 0]},
              "6014": {"switch": ["1061", 0], "on_false": ["6034", 0]},
              "6013": {"switch": ["6008", 0], "on_true": ["6033", 0]},
              "6034": {"switch": ["6008", 0], "on_true": ["12", 0]},
              "6009": {"switch": ["6008", 0], "on_false": ["6006", 0], "on_true": ["6007", 0]},
              "6012": {"switch": ["6008", 0], "on_false": ["6025", 0], "on_true": ["6026", 0]},
              "6022": {"clip": ["6021", 0], "prompt": ["6011", 0], "images.image1": ["1", 0],
                       "images.image2": ["6013", 0], "images.image3": ["6014", 0]},
              "6032": {"switch": ["6031", 0], "on_false": ["21", 0], "on_true": ["6035", 0]},   # 真支改吃空稿回退(1209)
              "6035": {"switch": ["6036", 0], "on_true": ["21", 0], "on_false": ["6022", 0]},
              "6038": {"source": ["6037", 0]}}
    for key, want in expect.items():   # 只核这里列出的口(扩写节点的采样参数等另由形状断言覆盖)
        if {slot: api[key]["inputs"].get(slot) for slot in want} != want:
            _fail(problems, f"{label}:API 节点 {key} 的接线不对: {api[key]['inputs']}")
    if api["6021"]["inputs"] != {"clip_name": PE_WEIGHT, "type": "stable_diffusion", "device": "default"}:
        _fail(problems, f"{label}:API 扩写器加载器参数不对")
    if (api["6036"]["inputs"] != {"string_a": ["6022", 0], "string_b": "", "mode": "Equal", "case_sensitive": True}
            or api["6037"]["inputs"] != {"string_a": ["6032", 0], "string_b": ["21", 0], "mode": "Equal", "case_sensitive": True}):
        _fail(problems, f"{label}:API 空稿比对节点 6036/6037 的接线或参数不对")
    return problems


def render_all() -> dict:
    """由盘上三件重新生成三件(先剥后建)。"""
    shapes = load_shapes()
    canvas_stripped = strip_canvas(json.loads(CANVAS.read_text(encoding="utf-8")))
    twin_stripped = strip_canvas(json.loads(TWIN.read_text(encoding="utf-8")))
    api_stripped = strip_api(json.loads(API.read_text(encoding="utf-8")))
    canvas = build_canvas(copy.deepcopy(canvas_stripped), shapes, "canvas", CANVAS_LAYOUT, CANVAS_ORIGIN)
    twin = build_canvas(copy.deepcopy(twin_stripped), shapes, "app", CANVAS_LAYOUT, TWIN_ORIGIN)
    api = build_api(copy.deepcopy(api_stripped), twin)      # 与界面图同为 App 极性
    outputs = {CANVAS: serialize(canvas), API: serialize(api), TWIN: serialize(twin, trailing_newline=True)}
    return {"outputs": outputs, "canvas": canvas, "canvas_stripped": canvas_stripped, "api": api,
            "api_stripped": api_stripped, "twin": twin, "twin_stripped": twin_stripped, "shapes": shapes}


def main() -> int:
    parser = argparse.ArgumentParser(description="H3 提示词扩写器接入三件真源")
    parser.add_argument("--check", action="store_true", help="只验不写")
    args = parser.parse_args()
    state = render_all()
    problems = [*assert_canvas(state["canvas"], state["canvas_stripped"], state["shapes"], "canvas",
                                True, FAR_BASELINE_CANVAS - FAR_BEFORE_CANVAS, "画布件"),
                *assert_api(state["api"], state["api_stripped"], "API 模板"),
                *assert_canvas(state["twin"], state["twin_stripped"], state["shapes"], "app",
                               False, TWIN_FAR_ALLOWANCE, "App 界面图")]
    if args.check:
        for path, data in state["outputs"].items():
            if not path.exists() or path.read_bytes() != data:
                problems.append(f"盘上件与重新生成的结果不逐字节相同: {path.relative_to(REPO)}")
    if problems:
        print("[FAIL]", file=sys.stderr)
        for problem in problems:
            print("  - " + problem, file=sys.stderr)
        return 1
    if args.check:
        for path in state["outputs"]:
            print(f"OK    {path.relative_to(REPO)}")
        return 0
    for path, data in state["outputs"].items():
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)
            print(f"已写  {path.relative_to(REPO)}")
        else:
            print(f"未改动  {path.relative_to(REPO)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
