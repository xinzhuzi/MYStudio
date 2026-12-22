# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""漫影自研 ComfyUI 节点包(09-09 comfyui-frontend-swap 阶段1 第一梯队)。

源码位=comfyui/my_nodes(随 backend 平铺打包);运行位=
<comfyui-home>/ComfyUI/custom_nodes/my-nodes/(plugin_manager 硬拷,
design.md 2.1)。引擎库(torch/PIL/folder_paths)全懒加载——源码位可在
sidecar pytest 里验契约。业务语义层见 lib/studio/image-workflow。

09-14 manying→my 改名:注册面正名 My*;旧键 Manying* 以
DEPRECATED 别名保留——存量工作流(库 JSON/用户存档)按旧名照常加载执行,
object_info 标 deprecated=前端默认从菜单/搜索隐藏(Comfy.Node.ShowDeprecated
默认关),不会出现重复菜单项。显示名维持「漫影 …」用户裁定不变。
10-04 类目统一:My* 的 CATEGORY 由 "my" 改 "漫影"(右键菜单单分组,
用户裁定;MyDaojieRoute/MyModelBus 09-21 起即 "漫影/道劫" 子组不变)。
"""

from .nodes.my_prompt import MyPrompt
from .nodes.my_reference import MyReference
from .nodes.my_generated import MyGenerated
from .nodes.my_shot import MyShot
from .nodes.my_cloud_image import MyCloudImage
from .nodes.my_stage import MyStage
from .nodes.my_styles import MyStylesLibrary
from .nodes.my_daojie_base import MyDaojieBase
from .nodes.my_daojie_loras import MyDaojieLoras
from .nodes.my_daojie_lora_stack import MyDaojieLoraStack
from .nodes.my_daojie_route import MyDaojieRoute
from .nodes.my_qi21_base import MyQi21DaojieBase
from .nodes.my_moss_daojie_base import MyMossDaojieBase
from .nodes.my_qi21_speed_select import MyQi21SpeedSelect
from .nodes.my_qi21_upscale_gate import MyQi21UpscaleGate
from . import qi21_upscale_policy as _qi21_upscale_policy
from .nodes.my_qi21_rgba_select import MyQi21RgbaSelect
from .nodes.my_qi21_prompt_assembly import MyQi21PromptAssembly
from .nodes.my_qi21_prompt_select import MyQi21InstructionSelect, MyQi21PromptSelect
from .nodes.my_qi21_final_output import MyQi21FinalOutput
from .nodes.my_qi21_subject_select import MyQi21SubjectSelect
from .nodes.my_qi21_wh_suggest import MyQi21WhSuggest
from .nodes.my_sheet_card_composer import MySheetCardComposer
from .nodes.my_sheet_prompt_hub import MySheetPromptHub
from .nodes.my_qi21_chinese_pe import MyQi21ChinesePE
from .nodes.my_qi21_api_pe import MyQi21ApiPE
from .nodes.my_flux3_daojie_adapter import MyFlux3DaojieAdapter
from .nodes.my_qi21_bases_text import MyQi21BasesText, MyQi21系统提示词, MyQi21色卡, MyQi21美术风格底座
from .nodes.my_image_grid_split import MyImageGridSplit
from .nodes.my_video_frame_grab import MyVideoFrameGrab
from .nodes.my_image_ab_compare import MyImageABCompare
from .nodes.my_video_ab_compare import MyVideoABCompare
from .nodes.my_model_bus import MyModelBus
from .nodes.my_charsheet_labels import MyCharsheetLabels
from .nodes.my_image_save import MyImageSave
from .nodes.my_qi21_prompt_preview import MyQi21PromptPreview
from .nodes.my_qi21_bool_branch import MyQi21BoolBranch
from .nodes.my_qi21_pe_switch import MyQi21PESwitch
from .nodes.my_qi21_purpose_canvas import MyQi21PurposeCanvas
from .nodes.my_qi21_fast_encode import MyQi21FastEncode
from .nodes.my_qi21_latent_upscale import MyQi21LatentUpscale
from .nodes.my_qi21_color_anchor import MyQi21ColorAnchor
from .nodes.my_director_console import MyDirectorConsole  # 1113 导演台真复刻阶段1(11-13-director-console-remake)
from .nodes.my_h3_multiseg_prompt_mark import MyH3MultisegPromptMark  # 1215 分段线图内扩写:标签行→整镜原文+分段计划
from .nodes.my_h3_multiseg_prompt_rebuild import MyH3MultisegPromptRebuild  # 1215 分段线图内扩写:扩写稿切回标签行(失败回退)
from .nodes.director_pass_nodes import (MyDaoyanPass1, MyDaoyanPass2,
                                        MyDaoyanPass3)  # 1114 阶段3.5 三采调试薄壳(单源=director_executor 模块函数)
from .nodes.my_music_gen import MyMusicGen  # 1216 音乐/音效生成改走引擎:MusicGen 终输出节点(WAV 落 my-audio/)
from .nodes import my_music_gen as _my_music_gen
from . import cloud_takeover
from . import prompt_log_server as _prompt_log_server
from . import my_styles_server as _my_styles_server
from . import bridge_settings_server as _bridge_settings_server
from . import open_receipt_server as _open_receipt_server
from . import line_mode_server as _line_mode_server
from . import daoyan_server as _daoyan_server


class MyPromptLegacy(MyPrompt):
    """旧键 "ManyingPrompt" 兼容别名(仅存量工作流加载,菜单隐藏)。"""

    DEPRECATED = True


class MyReferenceLegacy(MyReference):
    """旧键 "ManyingReference" 兼容别名。"""

    DEPRECATED = True


class MyGeneratedLegacy(MyGenerated):
    """旧键 "ManyingGenerated" 兼容别名。"""

    DEPRECATED = True


class MyShotLegacy(MyShot):
    """旧键 "ManyingShot" 兼容别名。"""

    DEPRECATED = True


class MyCloudImageLegacy(MyCloudImage):
    """旧键 "ManyingCloudImage" 兼容别名。"""

    DEPRECATED = True


class MyStageLegacy(MyStage):
    """旧键 "ManyingStage" 兼容别名:连线类型钉回旧 MANYING_FLOW,
    使纯旧链(旧 JSON 里 links 两端都是旧类型)校验自洽。"""

    DEPRECATED = True
    RETURN_TYPES = ("MANYING_FLOW",)

    @classmethod
    def INPUT_TYPES(cls):
        spec = MyStage.INPUT_TYPES()
        spec["optional"]["upstream"] = ("MANYING_FLOW",)
        return spec


# 云端收编二轮(09-10 纠偏):云端节点全保留,凭据经补丁改道漫影网关
# (URL 侧由 engine_manager 叠官方 --comfy-api-base;上游漂移时静默回落)。
cloud_takeover.apply_cloud_takeover()

# 出图全参数日志(09-15 道劫风格调教令):队列入单即全量落日志;
# install 内部自守卫+全 try/except,失败静默绝不挡出图。
_prompt_log_server.install()
_qi21_upscale_policy.install()

# 风格画廊服务端(09-16 用户令:节点内瀑布流选风格):两条只读路由
# /my_styles/list、/my_styles/thumb;install 同款自守卫纪律。
_my_styles_server.install()

# bridge 配置下发(0924 令牌随机化配套):漫影侧栏 web JS 经同源
# /my_bridge/config 取装机随机令牌;install 同款自守卫纪律。
_bridge_settings_server.install()

# opener 收据通道(LF21 1015):画布 web JS 把 opener mode 结果 fire-and-
# forget POST 给同源 /my_bridge/open_receipt;双层落盘 <comfy-home>/logs
# JSONL + engine.log;install 同款自守卫纪律(失败绝不挡装载)。
_open_receipt_server.install()

# 产线显存档位自动切换(2026-11-01 立,1101 自动化改版):入队按终输出节点
# 分类(image/video/audio)自动切 LM 治理+引擎 /free;D1 忙时立即降级零等待;
# install 同款自守卫纪律(win32 only+急停标记文件,失败静默绝不挡装载出图)。
_line_mode_server.install()

# 导演台面板路由(1114 阶段3.5 可观测):三条只读 /my_daoyan/*
# (projects/chapters/logs);install 同款自守卫纪律(失败绝不挡装载出图)。
_daoyan_server.install()

# 音乐/音效就绪状态路由(1216 音乐/音效生成改走引擎):只读 /my-nodes/musicgen/status
# 回「这台引擎上 MusicGen 模型是否就绪」;install 同款自守卫纪律。
_my_music_gen.install_status_route()

NODE_CLASS_MAPPINGS = {
    "MyQi21UpscaleGate": MyQi21UpscaleGate,
    "MyQi21InstructionSelect": MyQi21InstructionSelect,
    "MyQi21PurposeCanvas": MyQi21PurposeCanvas,
    "MyQi21FastEncode": MyQi21FastEncode,
    "MyQi21LatentUpscale": MyQi21LatentUpscale,  # 1106 二采精修潜空间放大器
    "MyQi21ColorAnchor": MyQi21ColorAnchor,  # 1107 二采色彩锚(Lab 统计迁移,一采色权威)  # 1025 my21fast:单遍文本编码(正面单遍+负面直通正向,cfg=1 链专用;主裁C 类名终局)。v3 io 类(io.ComfyNode define_schema 形,官方 nodes_qwen.py 同款):引擎装载 V1 分支(NODE_CLASS_MAPPINGS 收集)把 v3 类原样落引擎同册,与 comfy_entrypoint V3 分支同一张 nodes.NODE_CLASS_MAPPINGS;执行/对象信息按 issubclass(_ComfyNodeInternal) 动态识别 v3 身份(autogrow 动态展开 images.image_N 由此来),与注册路径无关——本包含 NODE_CLASS_MAPPINGS 在册则 comfy_entrypoint 分支不达,dict 面即注册面
    "MyPrompt": MyPrompt,
    "MyReference": MyReference,
    "MyGenerated": MyGenerated,
    "MyShot": MyShot,
    "MyCloudImage": MyCloudImage,
    "MyStage": MyStage,
    "MyStylesLibrary": MyStylesLibrary,
    "MyDaojieBase": MyDaojieBase,
    "MyDaojieLoras": MyDaojieLoras,
    "MyDaojieLoraStack": MyDaojieLoraStack,
    "MyDaojieRoute": MyDaojieRoute,
    "MyQi21DaojieBase": MyQi21DaojieBase,  # 09-23 qi21 道劫九选一底座(仿 K2 MyDaojieBase)
    "MyMossDaojieBase": MyMossDaojieBase,  # 1108 MOSS 道劫十四选一(moss_bases.json,镜像母本)
    "MyQi21SpeedSelect": MyQi21SpeedSelect,  # 09-29 qi21 加速区并行化:三支路 LATENT 单点懒选择
    "MyQi21RgbaSelect": MyQi21RgbaSelect,  # 0929 D6 三态选择;1001 ① 文案轮:自动/true/false
    "MyQi21PromptAssembly": MyQi21PromptAssembly,  # 1001 S8 R7 集成(裁定A拆件):装配全文=主体句+BASE+美术风格底座,单口真源
    "MyQi21PromptSelect": MyQi21PromptSelect,  # 1001 S8 R7 集成(裁定A拆件):最终文本=pe开关选路+透明文本包裹(链下游,破 lazy 环);1005 ㊄ 起只服务 i2i/edit 老架构
    "MyQi21FinalOutput": MyQi21FinalOutput,  # 1005 ㊄ 拆双类:t2i 新管线专用最终输出(零PE槽,透明包裹+双口输出,RGBA三固定句JSON热读)
    "MyQi21SubjectSelect": MyQi21SubjectSelect,  # 1005 ㉜ 管线重序:主体句过PE后拼型/底座(pe开选PE扩写文;懒门兼负面透传)
    "MyQi21BoolBranch": MyQi21BoolBranch,  # 1005 用户令 true/false双线;㊄ 已退役=[4012]自带双出,留档=回滚杠杆(零工作流引用)
    "MyQi21PESwitch": MyQi21PESwitch,  # 1005 用户令:主体句+pe开关→PE路/直写路+true/false双BOOLEAN出(开关只在一处)
    "MyQi21PromptPreview": MyQi21PromptPreview,  # 1005 用户令:正负终稿合成一个预览节点(分区显示)
    "MyQi21WhSuggest": MyQi21WhSuggest,  # 1001 S8 R7 集成:画幅联动链 8合1(4.2MP·8倍数取整)
    "MySheetCardComposer": MySheetCardComposer,  # 1113 道劫正册化:设定卡格式一 v1 合成器(9图→4K 固定底框)
    "MySheetPromptHub": MySheetPromptHub,  # 1113 提示词枢纽:单点固化+背景类型/格式单源旋钮→14 出分发(1114 格式透传)
    "MyQi21ChinesePE": MyQi21ChinesePE,  # 1004 中文PE:drop-in替上游PE(系统指令内存patch中文规则+负向双出,磁盘零改)
    "MyQi21ApiPE": MyQi21ApiPE,  # 1006 API版PE:LM Studio本机大模型按真源教材扩写(服务不在=透传);三轮=六入全上下文+双口出
    "MyFlux3DaojieAdapter": MyFlux3DaojieAdapter,
    "MyQi21BasesText": MyQi21BasesText,
    "MyQi21系统提示词": MyQi21系统提示词,
    "MyQi21色卡": MyQi21色卡,
    "MyQi21美术风格底座": MyQi21美术风格底座,  # 1006 真源文本:qi21_bases.json三节只读出口(系统提示词/色卡/美术风格底座),全上下文节点化
    "MyImageGridSplit": MyImageGridSplit,  # 0929 TE-MAN 排查 B3:宫格切割回灌 input(A5 铁约束随档)
    "MyVideoFrameGrab": MyVideoFrameGrab,  # 0929 TE-MAN 排查 B1:视频截帧回灌 input(keyframes 最后一跳)
    "MyImageABCompare": MyImageABCompare,  # 0929 TE-MAN 排查 B2:图对比审片(canvas 滑帘+放大镜)
    "MyVideoABCompare": MyVideoABCompare,  # 0929 TE-MAN 排查 B2:视频对比审片(双 video 同步+帧对齐)
    "MyModelBus": MyModelBus,
    "MyCharsheetLabels": MyCharsheetLabels,
    "MyImageSave": MyImageSave,  # 1001 TE-MAN B7①:存图可追溯(核心存图子类+底部 prompt 面板,ui.myPrompt 回传)
    "MyDirectorConsole": MyDirectorConsole,  # 1113 导演台(阶段1 壳:四 loader 口+timeline_data 单通道+空转占位帧)
    "MyH3MultisegPromptMark": MyH3MultisegPromptMark,  # 1215 分段线图内扩写:标签行→扩写器整镜原文+分段计划
    "MyH3MultisegPromptRebuild": MyH3MultisegPromptRebuild,  # 1215 分段线图内扩写:扩写稿切回各段并重拼标签行
    "MyDaoyanPass1": MyDaoyanPass1,  # 1114 阶段3.5 导演台·一采单镜调试壳(单源 pass1)
    "MyDaoyanPass2": MyDaoyanPass2,  # 1114 阶段3.5 导演台·二采单镜调试壳(单源 pass2;不接 av_latent=确定性重采样)
    "MyDaoyanPass3": MyDaoyanPass3,  # 1114 阶段3.5 导演台·三采单镜调试壳(单源 pass3;p2_video 画布直喂)
    "MyMusicGen": MyMusicGen,  # 1216 音乐/音效生成改走引擎:MusicGen 终输出节点(ui.audio 与 SaveAudio 同形状)
    # 旧名别名(09-14 改名前存量工作流的节点 type 键)
    "ManyingPrompt": MyPromptLegacy,
    "ManyingReference": MyReferenceLegacy,
    "ManyingGenerated": MyGeneratedLegacy,
    "ManyingShot": MyShotLegacy,
    "ManyingCloudImage": MyCloudImageLegacy,
    "ManyingStage": MyStageLegacy,
}

# ComfyUI 前端扩展目录声明(无此=web/ 下 JS 不进 /extensions,不可见)
WEB_DIRECTORY = "./web"

NODE_DISPLAY_NAME_MAPPINGS = {
    "MyQi21UpscaleGate": "道劫·超分（自动／开启／关闭）",
    "MyQi21InstructionSelect": "道劫·qi21指令择文",
    "MyQi21PurposeCanvas": "道劫·用途画幅路由",
    "MyQi21FastEncode": "Qwen Image 2.1 文本编码·漫影单遍",  # 1025 my21fast(主裁C 显示名)
    "MyPrompt": "漫影 提示词",
    "MyReference": "漫影 参考图",
    "MyGenerated": "漫影 成图回写",
    "MyShot": "漫影",
    "MyCloudImage": "漫影 云端生图",
    "MyStage": "漫影 环节",
    "MyStylesLibrary": "漫影 风格库",
    "MyDaojieBase": "漫影 道劫底座",
    "MyDaojieLoras": "漫影 道劫按型LoRA",
    "MyDaojieLoraStack": "漫影 道劫LoRA栈",
    "MyDaojieRoute": "漫影 道劫按型线路路由",
    "MyQi21DaojieBase": "道劫·qi21底座九选一",
    "MyMossDaojieBase": "道劫·MOSS底座十四选一",
    "MyQi21LatentUpscale": "漫影 二采潜空间放大 2x [MyQi21LatentUpscale]",  # 1106(1107 Edit 定谳后留件退役)
    "MyQi21ColorAnchor": "漫影 二采色彩锚 [MyQi21ColorAnchor]",  # 1108(Lab 迁移,一采色权威)
    "MyQi21SpeedSelect": "Q2-1 加速档位(默认PrunaAI 6步)",  # ⑱ 1002 Fun-Acc;1016turbo;1101 档3混动;1108 档4 PrunaAI 升默认(用户令,六车道终评)
    "MyQi21RgbaSelect": "Q2-1 RGBA透明开关(三选一·默认自动)",
    "MyQi21PromptAssembly": "道劫·qi21装配全文件",
    "MyQi21PromptSelect": "道劫·qi21最终文本合成器",
    "MyQi21FinalOutput": "道劫·qi21最终输出",
    "MyQi21SubjectSelect": "道劫·qi21主体句选择件",
    "MyQi21BoolBranch": "道劫·布尔分支",
    "MyQi21PESwitch": "道劫·PE开关路由",
    "MyQi21PromptPreview": "道劫·正负双预览",
    "MyQi21WhSuggest": "道劫·qi21画幅联动建议器",
    "MySheetCardComposer": "道劫·设定卡合成器",
    "MySheetPromptHub": "道劫·设定卡提示词枢纽",
    "MyQi21ChinesePE": "漫影 中文扩写PE",
    "MyQi21ApiPE": "漫影 API扩写PE",
    "MyFlux3DaojieAdapter": "FLUX.3 道劫 RGB 适配",
    "MyQi21BasesText": "漫影 真源文本",
    "MyQi21系统提示词": "漫影 系统提示词",
    "MyQi21色卡": "漫影 色卡",
    "MyQi21美术风格底座": "漫影 美术风格底座",
    "MyImageGridSplit": "漫影 宫格切割回灌",
    "MyVideoFrameGrab": "漫影 视频截帧回灌",
    "MyImageABCompare": "漫影 图对比审片",
    "MyVideoABCompare": "漫影 视频对比审片",
    "MyModelBus": "漫影 道劫模型分线排",
    "MyCharsheetLabels": "漫影 设定表标注",
    "MyImageSave": "漫影 存图(可追溯)",
    "MyDirectorConsole": "导演台",
    "MyH3MultisegPromptMark": "漫影 分段扩写标记",  # 1215 分段线图内扩写
    "MyH3MultisegPromptRebuild": "漫影 分段扩写重建",  # 1215 分段线图内扩写
    "MyDaoyanPass1": "导演台·一采单镜",
    "MyDaoyanPass2": "导演台·二采单镜",
    "MyDaoyanPass3": "导演台·三采单镜",
    "MyMusicGen": "漫影 音乐/音效生成",  # 1216 音乐/音效生成改走引擎
    # 旧键同名显示(画布上旧工作流节点标题照旧渲染「漫影 …」)
    "ManyingPrompt": "漫影 提示词",
    "ManyingReference": "漫影 参考图",
    "ManyingGenerated": "漫影 成图回写",
    "ManyingShot": "漫影",
    "ManyingCloudImage": "漫影 云端生图",
    "ManyingStage": "漫影 环节",
}

# ── PNG 元数据脱敏闸(1007 晚泄密事故·乙案兜底)────────────────────────
# SaveImage 原生行为=把整张执行图逐字写进 PNG tEXt「prompt」块(复现用),
# 凡带密值的节点输入一旦进执行图即落盘明文(00010/00011 两张云端实弹图
# 实泄 MyQi21ApiPE.api_key)。甲案=JS 控件双闸不进执行图
# (web/my-qi21-prompt-preview.js,options.serialize=false,官方 core 同款);
# 本件=后端兜底,写盘前自研节点 inputs 的 api_key 一律 → "***"。
# 失败静默降级不挡出图(详见 prompt_meta_guard 模块注)。
from .prompt_meta_guard import install_saveimage_metadata_guard

install_saveimage_metadata_guard()

# 画布重挂 RSS 测量会话封口(1221 计划·切片 A):会话变量缺席=常规模式,空操作
# (不导入 server/execution);在场才把 PromptQueue.put 整体换成拒绝函数并挂只读
# /my-nodes/canvas-rss/seal。必须排在包内全部 install 之后——它替换类属性而不是
# 包在外面,先装的正文日志包装就此失效,被拒的提交不进正文日志;安装失败即
# SystemExit(装载器吞 Exception,拦不住监听)。
from . import canvas_rss_seal_session as _canvas_rss_seal_session

_canvas_rss_seal_session.install_if_requested()
